import { brDate, mapOrder, verifyHmac, type NsOrder, type OrderRow } from './nuvemshop.js'

// Lógica das rotas, sem dependência de rede/banco: os arquivos em api/ só ligam as peças.
// Assim dá para testar tudo com dublês (tests/servidor.test.ts).

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8' } })

const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e))

// ------------------------------------------------------------ webhook de pedidos

export interface WebhookDeps {
  secret: string | undefined
  storeId: string
  fetchOrder(id: number): Promise<NsOrder | null>
  saveOrders(rows: OrderRow[]): Promise<number>
}

export async function handleOrderWebhook(request: Request, deps: WebhookDeps): Promise<Response> {
  if (request.method !== 'POST') return json({ ok: false, error: 'use POST' }, 405)
  const raw = await request.text()
  if (!verifyHmac(raw, request.headers.get('x-linkedstore-hmac-sha256'), deps.secret)) {
    return json({ ok: false, error: 'assinatura inválida' }, 401)
  }
  let payload: { id?: unknown; event?: unknown; store_id?: unknown }
  try {
    payload = JSON.parse(raw)
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new Error('json inválido')
  } catch {
    return json({ ok: false, error: 'json inválido' }, 400)
  }
  const event = String(payload.event ?? '')
  if (!['order/created','order/updated','order/paid','order/cancelled'].includes(event)) return json({ ok: true, ignored: event })
  if (String(payload.store_id) !== deps.storeId) {
    return json({ ok: false, error: 'loja diferente' }, 403)
  }
  const id = Number(payload.id)
  if (!Number.isSafeInteger(id) || id <= 0) return json({ ok: false, error: 'pedido sem id' }, 400)

  try {
    // o aviso só traz o id: o estado do pedido vem sempre da API (nunca do corpo)
    const order = await deps.fetchOrder(id)
    if (!order) return json({ ok: true, event, id, skipped: 'pedido não encontrado' })
    const row = mapOrder(order)
    if (!row.coupon) return json({ ok: true, event, id, skipped: 'sem cupom' })
    await deps.saveOrders([row])
    return json({ ok: true, event, id, status: row.status, coupon: row.coupon })
  } catch (e) {
    // 500 faz a Nuvemshop tentar de novo; a conferência diária cobre se não vier
    console.error('[webhook pedidos]', id, errMsg(e))
    return json({ ok: false, error: errMsg(e) }, 500)
  }
}

// ------------------------------------------------ conferência diária + fechamento

export interface DailyDeps {
  cronSecret: string | undefined
  now(): Date
  listOrdersUpdatedSince(iso: string): Promise<NsOrder[]>
  saveOrders(rows: OrderRow[]): Promise<number>
  runClosings(today: string): Promise<number>
  saveState(key: string, value: unknown): Promise<void>
}

export const RECONCILE_DAYS = 10

export async function handleDaily(request: Request, deps: DailyDeps): Promise<Response> {
  if (request.method !== 'GET') return json({ ok: false, error: 'use GET' }, 405)
  if (!deps.cronSecret || request.headers.get('authorization') !== `Bearer ${deps.cronSecret}`) {
    return json({ ok: false, error: 'não autorizado' }, 401)
  }
  const now = deps.now()
  const since = new Date(now.getTime() - RECONCILE_DAYS * 864e5).toISOString()
  try {
    // 1) conferir pedidos alterados nos últimos dias (cobre aviso perdido)
    const orders = await deps.listOrdersUpdatedSince(since)
    const rows: OrderRow[] = []
    const invalid: number[] = []
    for (const o of orders) {
      try {
        const r = mapOrder(o)
        if (r.coupon) rows.push(r)
      } catch {
        invalid.push(o.id)
      }
    }
    if (invalid.length) throw new Error(`Conciliação incompleta: ${invalid.length} pedidos inválidos`)
    const saved = rows.length ? await deps.saveOrders(rows) : 0
    // 2) só depois da conferência, fechar o que venceu (3º dia útil)
    const today = brDate(now.toISOString())
    const closuresCreated = await deps.runClosings(today)
    const summary = { ok: true, at: now.toISOString(), since, fetched: orders.length, withCoupon: rows.length, saved, invalid, today, closuresCreated }
    await deps.saveState('daily', summary)
    return json(summary)
  } catch (e) {
    // falhou a conferência: NÃO fecha nada hoje; amanhã roda de novo
    console.error('[diario]', errMsg(e))
    await deps.saveState('daily_error', { at: now.toISOString(), error: errMsg(e) }).catch(() => {})
    return json({ ok: false, error: errMsg(e) }, 500)
  }
}

// ------------------------------------------------------------------ convites

export const PERMISSIONS = ['gerir_admins', 'gerir_creators', 'calendario', 'relatorios', 'pagamentos'] as const
export type Role = 'adm' | 'influencer' | 'embaixador'

export interface Caller {
  id: string
  role: Role
  active: boolean
  permissions: string[]
  isOwner?: boolean
}

export interface InviteDeps {
  today(): string
  getCaller(jwt: string): Promise<Caller | null>
  /** cria o usuário no Auth (sem senha, e-mail confirmado) e devolve o id */
  inviteUser(email: string): Promise<string>
  /** token do link de primeiro acesso */
  magicToken(email: string): Promise<string>
  linkUrl(token: string): string
  deleteUser(id: string): Promise<void>
  insertProfile(p: { id: string; name: string; email: string; role: Role; handle: string | null; permissions: string[]; partner_since: string; contract_end: string | null } & CreatorTermsRow): Promise<void>
  insertRate(r: { creator_id: string; kind: 'pct' | 'fixed'; value: number; valid_from: string }): Promise<void>
  insertCoupon(c: { code: string; creator_id: string; valid_from: string }): Promise<void>
  /** 1ª data possível do histórico do cupom (ou null se não houver vendas) */
  couponHistoryStart(code: string): Promise<string | null>
  audit(actorId: string, action: string, detail: Record<string, unknown>): Promise<void>
  friendly?(message: string): string
}

/** condições de contrato, como ficam na tabela */
export interface CreatorTermsRow {
  pays_commission: boolean
  pays_fixed: boolean
  needs_approval: boolean
  product_rule: 'sempre' | 'cota' | 'manual'
  quota_stories: number
  quota_reels: number
  free_sales: number
}

/** ADM não tem contrato: nada marcado. */
const TERMS_NONE: CreatorTermsRow = { pays_commission: false, pays_fixed: false, needs_approval: false, product_rule: 'manual', quota_stories: 0, quota_reels: 0, free_sales: 0 }

const TERMS_DEFAULT: Record<'influencer' | 'embaixador', CreatorTermsRow> = {
  influencer: { pays_commission: false, pays_fixed: true, needs_approval: true, product_rule: 'sempre', quota_stories: 0, quota_reels: 0, free_sales: 0 },
  embaixador: { pays_commission: true, pays_fixed: false, needs_approval: false, product_rule: 'cota', quota_stories: 4, quota_reels: 1, free_sales: 0 },
}

/** Lê as condições do corpo do convite: o que não vier usa o padrão do tipo. RuleError = mensagem pronta. */
export function termsFromBody(role: 'influencer' | 'embaixador', body: unknown): CreatorTermsRow {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>
  const bool = (v: unknown, def: boolean) => (typeof v === 'boolean' ? v : def)
  const int = (v: unknown, def: number, max: number) => {
    if (v == null) return def
    const n = Number(v)
    if (!Number.isInteger(n) || n < 0 || n > max) throw new Error(`Valor inválido em condições: ${String(v)}`)
    return n
  }
  const d = TERMS_DEFAULT[role]
  const rule = b.productRule == null ? d.product_rule : String(b.productRule)
  if (!['sempre', 'cota', 'manual'].includes(rule)) throw new Error('Regra de produtos inválida')
  return {
    pays_commission: bool(b.paysCommission, d.pays_commission),
    pays_fixed: bool(b.paysFixed, d.pays_fixed),
    needs_approval: bool(b.needsApproval, d.needs_approval),
    product_rule: rule as CreatorTermsRow['product_rule'],
    quota_stories: int(b.quotaStories, d.quota_stories, 100),
    quota_reels: int(b.quotaReels, d.quota_reels, 100),
    free_sales: int(b.freeSales, d.free_sales, 1000),
  }
}

export async function handleInvite(request: Request, deps: InviteDeps): Promise<Response> {
  if (request.method !== 'POST') return json({ ok: false, error: 'use POST' }, 405)
  const jwt = (request.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '')
  let caller: Caller|null
  try { caller = jwt ? await deps.getCaller(jwt) : null }
  catch { return json({ ok:false,error:'Não foi possível verificar seu acesso. Tente novamente.' },500) }
  if (!caller || caller.role !== 'adm' || !caller.active) return json({ ok: false, error: 'Só ADM pode convidar' }, 403)

  let b: Record<string, unknown>
  try {
    b = (await request.json()) as Record<string, unknown>
    if (!b || typeof b !== 'object' || Array.isArray(b)) throw new Error('json inválido')
  } catch {
    return json({ ok: false, error: 'json inválido' }, 400)
  }

  const role = b.role as Role
  if (!['adm', 'influencer', 'embaixador'].includes(role)) return json({ ok: false, error: 'Tipo inválido' }, 400)
  const name = String(b.name ?? '').trim()
  const email = String(b.email ?? '').trim().toLowerCase()
  if (!name || !/^\S+@\S+\.\S+$/.test(email)) return json({ ok: false, error: 'Preencha nome e um e-mail válido' }, 400)

  const need = role === 'adm' ? 'gerir_admins' : 'gerir_creators'
  if (!caller.permissions.includes(need)) {
    return json({ ok: false, error: role === 'adm' ? 'Você não tem permissão para criar admins' : 'Você não tem permissão para criar creators' }, 403)
  }

  // novo ADM recebe as mesmas permissões de quem cria
  const permissions = role === 'adm' ? caller.permissions.filter((p) => (PERMISSIONS as readonly string[]).includes(p)) : []

  const since = b.partnerSince == null ? deps.today() : String(b.partnerSince)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(since) || !Number.isFinite(Date.parse(since)) || new Date(since).toISOString().slice(0,10) !== since) {
    return json({ ok: false, error: 'Data de início inválida' }, 400)
  }
  const contractEnd = role === 'adm' || b.contractEnd == null || b.contractEnd === '' ? null : String(b.contractEnd)
  if (contractEnd !== null) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(contractEnd) || !Number.isFinite(Date.parse(contractEnd)) || new Date(contractEnd).toISOString().slice(0,10) !== contractEnd) {
      return json({ ok: false, error: 'Data de fim do contrato inválida' }, 400)
    }
    if (contractEnd < since) return json({ ok: false, error: 'O fim do contrato não pode ser antes do início da parceria' }, 400)
  }
  const coupon = role !== 'adm' && b.coupon ? String(b.coupon).trim().toUpperCase() : null

  let terms: CreatorTermsRow | null = null
  if (role !== 'adm') {
    try { terms = termsFromBody(role, b.terms) }
    catch (e) { return json({ ok: false, error: errMsg(e) }, 400) }
  }

  const rates: { kind: 'pct' | 'fixed'; value: number }[] = []
  if (terms?.pays_commission) {
    const v = Number(b.pct ?? 10)
    if (!(v >= 0 && v <= 100)) return json({ ok: false, error: 'Comissão deve ficar entre 0 e 100%' }, 400)
    rates.push({ kind: 'pct', value: v })
  }
  if (terms?.pays_fixed) {
    const v = Number(b.fixed ?? 0)
    if (!Number.isFinite(v) || !(v >= 0 && v < 1e10)) return json({ ok: false, error: 'Valor fixo inválido' }, 400)
    rates.push({ kind: 'fixed', value: v })
  }

  let userId: string | null = null
  try {
    // cupom que já vendia antes do portal: o creator vê o histórico (sem pagamento retroativo)
    let couponSince = since
    if (coupon && b.couponHistory === true) {
      const start = await deps.couponHistoryStart(coupon)
      if (start && start < since) couponSince = start
    }
    userId = await deps.inviteUser(email)
    await deps.insertProfile({ id: userId, name, email, role, handle: b.handle ? String(b.handle).trim() : null,
      permissions, partner_since: since, contract_end: contractEnd, ...(terms ?? TERMS_NONE) })
    for (const rate of rates) await deps.insertRate({ creator_id: userId, ...rate, valid_from: since })
    if (coupon) await deps.insertCoupon({ code: coupon, creator_id: userId, valid_from: couponSince })
    const link = deps.linkUrl(await deps.magicToken(email))
    await deps.audit(caller.id, role === 'adm' ? 'Admin convidado' : 'Creator convidado', { id: userId, name, role, coupon })
    return json({ ok: true, id: userId, link }, 201)
  } catch (e) {
    // desfaz o convite: não fica usuário pela metade
    if (userId) {
      try { await deps.deleteUser(userId) }
      catch { return json({ ok: false, error: 'Falha ao desfazer convite. Contate o administrador antes de tentar novamente.' }, 500) }
    }
    const msg = errMsg(e)
    return json({ ok: false, error: deps.friendly ? deps.friendly(msg) : msg }, 409)
  }
}
