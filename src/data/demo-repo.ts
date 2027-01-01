import {
  DEFAULT_TERMS,
  MEDIA,
  RuleError,
  type AdminInput,
  type AuditEntry,
  type ContentType,
  type CouponLink,
  type CreatorInput,
  type CreatorSummary,
  type CreatorTerms,
  type QuotaStatus,
  FREE_POST_TYPE,
  type DeliveryStatus,
  type Invite,
  type Delivery,
  type Metrics,
  type MonthPayments,
  type OrderLine,
  type PaymentRow,
  type Period,
  type Permission,
  type Post,
  type PostInput,
  type PostWithDeliveries,
  type Profile,
  type RankingRow,
  type RateEntry,
  type Repository,
  type SalesReport,
  type StoreCoupon,
} from './contract'
import { addMonths, brl, creatorOrders, inPeriod, metricsOf, monthPeriod, monthsIn, round2, seriesOf, THIS_MONTH, TODAY, uid, valueAt } from './calc'
import { closingDate, paymentHistory } from './closing'
import { resumoCondicoes } from './terms'
import { shownStatus } from './deliveries'
import { seedDB } from './seed'
import { guardaDaSessao } from './aba'
import type { DB, User } from './types'

// Implementação de DEMONSTRAÇÃO do contrato: dados fictícios no navegador.
// O Codex escreve a gêmea real em supabase-repo.ts. As telas não sabem qual está rodando.

const KEY = "portfolio-creators-original-fixture-r4"
const SESSION = "portfolio-creators-original-session-r4"

function read(): DB {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as DB
      if (Array.isArray(parsed.closures) && Array.isArray(parsed.fixedPayments) && Array.isArray(parsed.storeCoupons)) return parsed
    }
  } catch {
    /* sem storage: só em memória */
  }
  return seedDB()
}

// ------------------------------------------------------------------ conversões

const toProfile = (u: User): Profile => ({
  id: u.id,
  name: u.name,
  email: u.email,
  role: u.role,
  active: u.active,
  handle: u.handle ?? null,
  permissions: (u.permissions ?? []) as Permission[],
  partnerSince: u.createdAt,
  contractEnd: u.contractEnd ?? null,
  createdAt: u.createdAt,
  isOwner: !!u.owner,
  passwordSet: !u.pendingAccess,
  username: u.owner ? "fixture-owner-01" : null,
  terms: termsOf(u),
})

/** condições do creator: o que estiver gravado, o resto é o padrão do tipo */
const termsOf = (u: User): CreatorTerms => ({
  ...(u.role === 'adm' ? DEFAULT_TERMS.influencer : DEFAULT_TERMS[u.role]),
  ...(u.terms ?? {}),
})

const PERM_TEXT: Record<Permission, string> = { gerir_admins: 'admins', gerir_creators: 'creators', calendario: 'calendário', relatorios: 'relatórios', pagamentos: 'pagamentos' }
/** arquivos da demonstração: só nesta aba, some ao recarregar */
const ARQUIVOS_DEMO = new Map<string, string>()

/** Cota do mês: conta o que já está publicado (ou aprovado esperando publicar). */
function quotaOf(db: DB, u: User, month: string): QuotaStatus {
  const t = termsOf(u)
  const counts: Record<string, number> = {}
  for (const d of db.deliveries) {
    if (d.creatorId !== u.id || (d.status !== 'publicado' && d.status !== 'aprovado')) continue
    if (!d.sentAt || d.sentAt.slice(0, 7) !== month) continue
    const tipo = d.postedTypeId ?? db.posts.find((p) => p.id === d.postId)?.typeId
    if (tipo) counts[tipo] = (counts[tipo] ?? 0) + 1
  }
  const stories = counts.story ?? 0
  const reels = counts.reels ?? 0
  return { month, counts, quotaStories: t.quotaStories, quotaReels: t.quotaReels, stories, reels, met: stories >= t.quotaStories && reels >= t.quotaReels }
}

const DEMO_LINK = '#/primeiro-acesso?t=demonstracao'
const ALL_PERMISSIONS: Permission[] = ['gerir_admins', 'gerir_creators', 'calendario', 'relatorios', 'pagamentos']

/** "2026-09-15T19:00" (Brasília) → ISO com fuso */
const toIso = (local: string) => new Date(`${local.length === 10 ? `${local}T12:00` : local}:00-03:00`).toISOString()

const toCoupon = (c: { id: string; code: string; creatorId: string; from: string; to: string | null }): CouponLink => ({
  id: c.id,
  code: c.code,
  creatorId: c.creatorId,
  validFrom: c.from,
  validTo: c.to,
})

const toRates = (u: User): RateEntry[] =>
  [
    ...(u.pct ?? []).map((v) => ({ id: `pct-${v.from}`, kind: 'pct' as const, value: v.value, validFrom: v.from })),
    ...(u.fixed ?? []).map((v) => ({ id: `fixed-${v.from}`, kind: 'fixed' as const, value: v.value, validFrom: v.from })),
  ].sort((a, b) => b.validFrom.localeCompare(a.validFrom))

const toOrderLine = (o: ReturnType<typeof creatorOrders>[number]): OrderLine => ({
  id: o.id,
  number: o.id,
  createdAt: toIso(o.date),
  date: o.date.slice(0, 10),
  status: o.status,
  statusChangedAt: o.statusAt ? toIso(o.statusAt) : null,
  coupon: o.coupon ?? '',
  products: o.products,
  discount: o.discount,
  shipping: o.shipping,
  total: o.total,
  net: o.net,
  pct: o.pct,
  commission: o.commission,
})

const toPost = (p: DB['posts'][number]): Post => ({
  id: p.id,
  title: p.title,
  typeId: p.typeId,
  startsOn: p.startsOn,
  endsOn: p.endsOn,
  audience: p.audience,
  description: p.description,
  own: p.own ?? false,
})

const emptyMetrics = (): Metrics => ({ revenue: 0, orders: 0, ticket: 0, net: 0, commission: 0 })

// -------------------------------------------------------------------- store

export function createDemoRepository(): Repository {
  let db = read()
  const listeners = new Set<(p: Profile | null) => void>()
  let sessionId: string | null = (() => {
    try {
      return guardaDaSessao().getItem(SESSION)
    } catch {
      return null
    }
  })()

  const save = () => {
    try {
      localStorage.setItem(KEY, JSON.stringify(db))
    } catch {
      /* ignora */
    }
  }

  const me = () => db.users.find((u) => u.id === sessionId && u.active) ?? null
  const meProfile = () => {
    const u = me()
    return u ? toProfile(u) : null
  }
  const notify = () => listeners.forEach((l) => l(meProfile()))

  const requireMe = () => {
    const u = me()
    if (!u) throw new RuleError('Sessão encerrada. Entre de novo.')
    return u
  }
  const requirePerm = (p: Permission) => {
    const u = requireMe()
    if (u.role !== 'adm' || !u.permissions?.includes(p)) throw new RuleError('Você não tem permissão para isso')
    return u
  }
  const userById = (id: string) => {
    const u = db.users.find((x) => x.id === id)
    if (!u) throw new RuleError('Pessoa não encontrada')
    return u
  }
  const audit = (action: string, detail: string) => {
    db = { ...db, audit: [{ id: uid(), at: `${TODAY}T${new Date().toTimeString().slice(0, 5)}`, actorId: sessionId ?? '?', action, detail }, ...db.audit] }
  }
  const commit = () => {
    save()
    notify()
  }

  const metricsOfCreator = (id: string, period: Period): Metrics => metricsOf(creatorOrders(db, id, period))

  const activeCoupon = (id: string) => db.coupons.find((c) => c.creatorId === id && c.to === null)?.code ?? null

  const payRows = (u: User): PaymentRow[] =>
    paymentHistory(db, u).map((r) => ({
      creatorId: u.id,
      month: r.month,
      base: r.base,
      adjustments: r.adjustments.map((a) => ({ orderId: a.orderId, orderNumber: a.orderId, orderMonth: a.orderMonth, value: a.value, reason: a.reason })),
      total: r.total,
      closesAt: r.closesAt ?? null,
      paidAt: r.paidAt ?? null,
      state: r.state,
    }))

  const deliveriesOfPost = (post: DB['posts'][number]): Delivery[] =>
    db.deliveries
      .filter((d) => d.postId === post.id)
      .map((d) => ({
        postId: d.postId,
        creatorId: d.creatorId,
        creatorName: db.users.find((u) => u.id === d.creatorId)?.name ?? '—',
        status: d.status,
        shownStatus: shownStatus(d, post),
        link: d.link ?? null,
        sentAt: d.sentAt ? toIso(d.sentAt) : null,
        reviewComment: d.reviewComment ?? null,
        files: (d.files ?? []).map((f) => ({ id: f.id, path: f.path, mime: f.mime, bytes: f.bytes, createdAt: toIso(f.at) })),
      }))

  const repo: Repository = {
    mode: 'demo',

    // ---------------------------------------------------------------- sessão
    async getSession() {
      return meProfile()
    },
    async signIn() {
      throw new RuleError('No modo demonstração, escolha uma pessoa na lista abaixo.')
    },
    async redeemAccessLink() {
      throw new RuleError('No modo demonstração o link de acesso não funciona. Escolha uma pessoa na lista de entrada.')
    },
    async setPassword(password) {
      const u = requireMe()
      if (password.length < 4) throw new RuleError('A senha precisa ter pelo menos 4 caracteres')
      db = { ...db, users: db.users.map((x) => (x.id === u.id ? { ...x, pendingAccess: false } : x)) }
      commit()
    },
    async signOut() {
      sessionId = null
      try {
        guardaDaSessao().removeItem(SESSION)
      } catch {
        /* ignora */
      }
      notify()
    },
    onSessionChange(cb) {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    async demoPeople() {
      return db.users.filter((u) => u.active).map(toProfile)
    },
    async demoLogin(id) {
      sessionId = id
      try {
        guardaDaSessao().setItem(SESSION, id)
      } catch {
        /* ignora */
      }
      notify()
    },
    async demoReset() {
      db = seedDB()
      commit()
    },

    // ----------------------------------------------------------------- painel
    async getDashboard(period, audience) {
      const months = monthsIn(period)
      const ranking: RankingRow[] = db.users
        .filter((u) => u.role !== 'adm' && (audience === 'todos' || u.role === audience))
        .map((u) => {
          const lines = creatorOrders(db, u.id, period)
          const m = metricsOf(lines)
          const t = termsOf(u)
          const pay = round2(
            (t.paysFixed ? months.filter((ym) => ym >= u.createdAt.slice(0, 7)).reduce((s, ym) => s + (valueAt(u.fixed, monthPeriod(ym).to) ?? 0), 0) : 0) +
              (t.paysCommission ? m.commission : 0),
          )
          return {
            creator: { id: u.id, name: u.name, role: u.role, handle: u.handle ?? null },
            coupons: [...new Set(lines.map((l) => l.coupon!))],
            metrics: m,
            pay,
          }
        })
        .sort((a, b) => b.metrics.revenue - a.metrics.revenue)

      const allLines = db.users
        .filter((u) => u.role !== 'adm' && (audience === 'todos' || u.role === audience))
        .flatMap((u) => creatorOrders(db, u.id, period))

      return {
        period,
        totals: metricsOf(allLines),
        partnershipCost: round2(ranking.reduce((s, r) => s + r.pay, 0)),
        series: seriesOf(allLines, period),
        ranking,
      }
    },

    async exportOrders(period, audience) {
      return db.users
        .filter((u) => u.role !== 'adm' && (audience === 'todos' || u.role === audience))
        .flatMap((u) => creatorOrders(db, u.id, period).map((o) => ({ ...toOrderLine(o), creatorName: u.name })))
        .sort((a, b) => b.date.localeCompare(a.date))
    },

    // ---------------------------------------------------------------- pessoas
    async listCreators(role, month) {
      const period = monthPeriod(month)
      return db.users
        .filter((u) => u.role === role)
        .map<CreatorSummary>((u) => ({
          profile: toProfile(u),
          coupon: activeCoupon(u.id),
          currentPct: termsOf(u).paysCommission ? (valueAt(u.pct, TODAY) ?? 0) : null,
          currentFixed: termsOf(u).paysFixed ? (valueAt(u.fixed, TODAY) ?? 0) : null,
          month: metricsOfCreator(u.id, period),
        }))
        .sort((a, b) => b.month.revenue - a.month.revenue)
    },

    async getCreator(id) {
      const u = userById(id)
      return {
        profile: toProfile(u),
        rates: toRates(u),
        coupons: db.coupons.filter((c) => c.creatorId === id).sort((a, b) => b.from.localeCompare(a.from)).map(toCoupon),
      }
    },

    async inviteCreator(input: CreatorInput) {
      requirePerm('gerir_creators')
      const email = input.email.trim().toLowerCase()
      if (!input.name.trim() || !/^\S+@\S+\.\S+$/.test(email)) throw new RuleError('Preencha nome e um e-mail válido')
      if (db.users.some((u) => u.email.toLowerCase() === email)) throw new RuleError('Já existe alguém com esse e-mail')
      const code = input.coupon?.trim().toUpperCase()
      if (code && db.coupons.some((c) => c.code === code && c.to === null)) throw new RuleError(`O cupom ${code} já está ativo com outra pessoa`)
      const since = input.partnerSince ?? TODAY
      const termsNovo = { ...DEFAULT_TERMS[input.role], ...(input.terms ?? {}) }
      if (input.contractEnd && input.contractEnd < since) throw new RuleError('O fim do contrato não pode ser antes do início da parceria')
      const id = `u-${uid()}`
      const user: User = {
        id,
        name: input.name.trim(),
        email,
        handle: input.handle?.trim() || undefined,
        role: input.role,
        active: true,
        createdAt: since,
        contractEnd: input.contractEnd || undefined,
        terms: termsNovo,
        pendingAccess: true,
        ...(termsNovo.paysFixed ? { fixed: [{ from: since, value: Number(input.fixed ?? 0) }] } : {}),
        ...(termsNovo.paysCommission ? { pct: [{ from: since, value: Number(input.pct ?? 10) }] } : {}),
      }
      db = { ...db, users: [...db.users, user] }
      const firstSale = code ? db.orders.filter((o) => o.coupon === code && o.status === 'pago').map((o) => o.date.slice(0, 10)).sort()[0] : undefined
      const lastEnd = code ? db.coupons.filter((l) => l.code === code && l.to).map((l) => l.to as string).sort().at(-1) : undefined
      const start = [firstSale, lastEnd].filter((d): d is string => !!d).sort().at(-1)
      const couponSince = input.couponHistory && start && start < since ? start : since
      if (code) {
        db = { ...db, coupons: [...db.coupons, { id: uid(), code, creatorId: id, from: couponSince, to: null }] }
        if (!db.storeCoupons.some((c) => c.code === code)) db = { ...db, storeCoupons: [...db.storeCoupons, { code, type: 'percentage', value: 0, active: true }] }
      }
      audit('Creator convidado', `${user.name} (${user.role})${code ? ` · cupom ${code}` : ''}`)
      commit()
      return { id, link: DEMO_LINK }
    },

    async inviteAdmin(input: AdminInput): Promise<Invite> {
      const caller = requirePerm('gerir_admins')
      const email = input.email.trim().toLowerCase()
      if (!input.name.trim() || !/^\S+@\S+\.\S+$/.test(email)) throw new RuleError('Preencha nome e um e-mail válido')
      if (db.users.some((u) => u.email.toLowerCase() === email)) throw new RuleError('Já existe alguém com esse e-mail')
      const id = `u-${uid()}`
      const permissions = [...(caller.permissions ?? [])]
      db = { ...db, users: [...db.users, { id, name: input.name.trim(), email, role: 'adm', active: true, permissions, createdAt: TODAY, pendingAccess: true }] }
      audit('Admin convidado', input.name.trim())
      commit()
      return { id, link: DEMO_LINK }
    },

    async accessLink(id) {
      const caller = requireMe()
      const target = userById(id)
      if (target.owner && caller.id !== id) throw new RuleError('Só o dono do portal gera o próprio link')
      if (caller.id !== id && !caller.owner) requirePerm(target.role === 'adm' ? 'gerir_admins' : 'gerir_creators')
      audit('Link de acesso gerado', target.name)
      commit()
      return DEMO_LINK
    },

    async removeUser(id) {
      const caller = requireMe()
      if (!caller.owner) throw new RuleError('Só o dono do portal remove pessoas')
      const target = userById(id)
      if (target.owner) throw new RuleError('O dono do portal não pode ser removido')
      db = {
        ...db,
        users: db.users.filter((u) => u.id !== id),
        coupons: db.coupons.filter((c) => c.creatorId !== id),
        deliveries: db.deliveries.filter((d) => d.creatorId !== id),
        closures: db.closures.filter((c) => c.creatorId !== id),
        fixedPayments: db.fixedPayments.filter((f) => f.creatorId !== id),
      }
      audit('Pessoa removida', target.name)
      commit()
    },

    async setActive(id, active) {
      const target = userById(id)
      requirePerm(target.role === 'adm' ? 'gerir_admins' : 'gerir_creators')
      if (target.owner) throw new RuleError('O dono do portal sempre tem acesso total')
      if (!active && target.role === 'adm' && db.users.filter((u) => u.role === 'adm' && u.active && u.id !== id).length === 0) {
        throw new RuleError('Não dá para desativar o último ADM')
      }
      db = { ...db, users: db.users.map((u) => (u.id === id ? { ...u, active } : u)) }
      audit(active ? 'Acesso reativado' : 'Acesso desativado', target.name)
      commit()
    },

    async setPermissions(id, permissions) {
      const caller = requirePerm('gerir_admins')
      const target = userById(id)
      if (target.owner && ALL_PERMISSIONS.some((p) => !permissions.includes(p))) throw new RuleError('O dono do portal sempre tem acesso total')
      const added = permissions.filter((p) => !(target.permissions ?? []).includes(p))
      const missing = added.filter((p) => !caller.permissions?.includes(p))
      if (missing.length) throw new RuleError(`Você não pode conceder uma permissão que não tem: ${missing.join(', ')}`)
      db = { ...db, users: db.users.map((u) => (u.id === id ? { ...u, permissions } : u)) }
      audit('Permissões alteradas', `${target.name}: ${permissions.map((p) => PERM_TEXT[p]).join(', ') || 'nenhuma'}`)
      commit()
    },

    async setTerms(creatorId, terms) {
      requirePerm('gerir_creators')
      const u = userById(creatorId)
      if (u.role === 'adm') throw new RuleError('ADM não tem condições de contrato')
      const novo = { ...termsOf(u), ...terms }
      db = { ...db, users: db.users.map((x) => (x.id === creatorId ? { ...x, terms: novo } : x)) }
      audit('Condições alteradas', `${u.name}: ${resumoCondicoes(novo)}`)
      commit()
    },

    async addRate(creatorId, kind, value, validFrom) {
      requirePerm('gerir_creators')
      const u = userById(creatorId)
      if (!(value >= 0) || (kind === 'pct' && value > 100)) throw new RuleError('Valor inválido')
      const list = [...((kind === 'pct' ? u.pct : u.fixed) ?? []).filter((v) => v.from !== validFrom), { from: validFrom, value }]
      db = { ...db, users: db.users.map((x) => (x.id === creatorId ? { ...x, ...(kind === 'pct' ? { pct: list } : { fixed: list }) } : x)) }
      audit('Remuneração alterada', `${u.name}: ${kind === 'pct' ? `${value}%` : brl(value)} a partir de ${validFrom}`)
      commit()
    },

    async linkCoupon(creatorId, code, validFrom) {
      requirePerm('gerir_creators')
      const u = userById(creatorId)
      const upper = code.trim().toUpperCase()
      if (!upper) throw new RuleError('Informe o código do cupom')
      if (db.coupons.some((c) => c.creatorId === creatorId && c.to === null)) {
        throw new RuleError('Cada creator tem um cupom. Encerre o cupom atual antes de vincular outro.')
      }
      if (db.coupons.some((c) => c.code === upper && c.to === null)) throw new RuleError(`O cupom ${upper} já está ativo com outra pessoa`)
      db = { ...db, coupons: [...db.coupons, { id: uid(), code: upper, creatorId, from: validFrom, to: null }] }
      audit('Cupom vinculado', `${upper} → ${u.name} desde ${validFrom}`)
      commit()
    },

    async endCoupon(linkId, validTo) {
      requirePerm('gerir_creators')
      const link = db.coupons.find((c) => c.id === linkId)
      if (!link) throw new RuleError('Vínculo não encontrado')
      db = { ...db, coupons: db.coupons.map((c) => (c.id === linkId ? { ...c, to: validTo } : c)) }
      audit('Vínculo de cupom encerrado', `${link.code} até ${validTo}`)
      commit()
    },

    async listAdmins() {
      return db.users.filter((u) => u.role === 'adm').map(toProfile)
    },

    async listAudit(limit = 50) {
      return db.audit.slice(0, limit).map<AuditEntry>((e) => ({
        id: e.id,
        at: toIso(e.at),
        actorName: db.users.find((u) => u.id === e.actorId)?.name ?? null,
        action: e.action,
        detail: e.detail,
      }))
    },

    // ----------------------------------------------------------------- vendas
    async getSales(creatorId, period, opts): Promise<SalesReport> {
      const eu = requireMe()
      if (eu.role === 'influencer' || (eu.role !== 'adm' && eu.id !== creatorId)) throw new RuleError('Você não tem permissão para isso')
      const u = db.users.find((x) => x.id === creatorId)
      if (!u) return { metrics: emptyMetrics(), series: [], orders: [], totalOrders: 0 }
      const lines = creatorOrders(db, creatorId, period)
      const offset = opts?.offset ?? 0
      const limit = opts?.limit ?? 50
      return {
        metrics: metricsOf(lines),
        series: seriesOf(lines, period),
        orders: lines.slice(offset, offset + limit).map(toOrderLine),
        totalOrders: lines.length,
      }
    },

    // --------------------------------------------------------- cupons da loja
    async syncStoreCoupon(code, onProgress) {
      requirePerm('gerir_creators')
      const c = code.trim().toUpperCase()
      if (!/^[A-Z0-9_-]{2,60}$/.test(c)) throw new RuleError('Digite o código do cupom (letras e números)')
      const total = 6
      for (let i = 0; i <= total; i++) {
        onProgress?.(i, total)
        if (i < total) await new Promise((r) => setTimeout(r, 250))
      }
      if (!db.storeCoupons.some((x) => x.code === c)) {
        db = { ...db, storeCoupons: [...db.storeCoupons, { code: c, type: 'percentage', value: 5, active: true }] }
        audit('Cupom sincronizado', c)
        commit()
      }
      const os = db.orders.filter((o) => o.coupon === c)
      return { code: c, active: true, orders: os.length, paid: os.filter((o) => o.status === 'pago').length }
    },

    async listStoreCoupons(period, filter): Promise<StoreCoupon[]> {
      requirePerm('relatorios')
      const rows = db.storeCoupons.map((c): StoreCoupon => {
        const link = db.coupons.filter((l) => l.code === c.code && (l.to === null || l.to >= TODAY)).sort((a, b) => b.from.localeCompare(a.from))[0]
        const u = link ? db.users.find((x) => x.id === link.creatorId) : undefined
        const os = db.orders.filter((o) => o.coupon === c.code && inPeriod(o.date, period))
        const pagos = os.filter((o) => o.status === 'pago')
        const sum = (f: (o: (typeof os)[number]) => number, list = pagos) => round2(list.reduce((s, o) => s + f(o), 0))
        const datas = pagos.map((o) => o.date.slice(0, 10)).sort()
        const net = sum((o) => o.products - o.discount)
        const shipping = sum((o) => o.shipping)
        return {
          code: c.code,
          discountType: c.type,
          discountValue: c.value,
          activeInStore: c.active,
          creator: u ? { id: u.id, name: u.name, role: u.role } : null,
          orders: pagos.length,
          gross: sum((o) => o.products),
          discounts: sum((o) => o.discount),
          cancelled: sum((o) => o.total, os.filter((o) => o.status === 'cancelado' || o.status === 'reembolsado')),
          net,
          shipping,
          total: round2(net + shipping),
          firstSale: datas[0] ?? null,
          lastSale: datas.at(-1) ?? null,
        }
      })
      return rows
        .filter((r) => filter === 'todos' || (filter === 'livres' ? !r.creator : r.creator?.role === filter))
        .sort((a, b) => b.total - a.total || a.code.localeCompare(b.code))
    },

    // ------------------------------------------------------------- pagamentos
    async getMonthPayments(month): Promise<MonthPayments> {
      const rows = db.users
        .filter((u) => u.role !== 'adm' && u.createdAt.slice(0, 7) <= month)
        .map((u) => {
          const row = payRows(u).find((r) => r.month === month)
          const t = termsOf(u)
          return row ? { ...row, creator: { id: u.id, name: u.name, role: u.role, paysCommission: t.paysCommission, paysFixed: t.paysFixed } } : null
        })
        .filter((r): r is MonthPayments['rows'][number] => r !== null)
      return { month, closesAt: closingDate(month), rows }
    },

    async getPaymentHistory(creatorId) {
      return payRows(userById(creatorId))
    },

    async markPaid(creatorId, month) {
      requirePerm('pagamentos')
      const u = userById(creatorId)
      if (termsOf(u).paysCommission) {
        const c = db.closures.find((x) => x.creatorId === creatorId && x.month === month)
        if (!c) throw new RuleError('Esse mês ainda não fechou. A comissão fecha sozinha no 3º dia útil do mês seguinte.')
        if (c.paidAt) return
        db = { ...db, closures: db.closures.map((x) => (x.id === c.id ? { ...x, paidAt: TODAY } : x)) }
        audit('Pagamento marcado', `${u.name} · comissão de ${month} · ${brl(c.total)}`)
      } else {
        if (db.fixedPayments.some((f) => f.creatorId === creatorId && f.month === month)) return
        const value = valueAt(u.fixed, monthPeriod(month).to) ?? 0
        db = { ...db, fixedPayments: [...db.fixedPayments, { creatorId, month, value, paidAt: TODAY }] }
        audit('Pagamento marcado', `${u.name} · fixo de ${month} · ${brl(value)}`)
      }
      commit()
    },

    // ------------------------------------------------------------- calendário
    async listContentTypes(): Promise<ContentType[]> {
      return db.contentTypes
    },

    async listPosts(month, audience): Promise<PostWithDeliveries[]> {
      return db.posts
        .filter((p) => p.audience === audience && p.startsOn.slice(0, 7) <= month && p.endsOn.slice(0, 7) >= month)
        .sort((a, b) => a.startsOn.localeCompare(b.startsOn) || a.endsOn.localeCompare(b.endsOn))
        .map((p) => ({ ...toPost(p), deliveries: deliveriesOfPost(p) }))
    },

    async listContractEnds(month) {
      return db.users
        .filter((u) => u.role !== 'adm' && u.contractEnd?.slice(0, 7) === month)
        .sort((a, b) => (a.contractEnd ?? '').localeCompare(b.contractEnd ?? ''))
        .map((u) => ({
          creator: { id: u.id, name: u.name, role: u.role, handle: u.handle ?? null },
          contractEnd: u.contractEnd as string,
          partnerSince: u.createdAt,
          coupon: db.coupons.find((c) => c.creatorId === u.id && c.to === null)?.code ?? null,
          active: u.active,
        }))
    },

    async createPost(input: PostInput) {
      requirePerm('calendario')
      if (!input.title.trim()) throw new RuleError('Dê um título ao post')
      if (!input.creatorIds.length) throw new RuleError('Escolha pelo menos um creator')
      const id = `p-${uid()}`
      const dia = /^\d{4}-\d{2}-\d{2}$/
      if (!dia.test(input.startsOn) || !dia.test(input.endsOn)) throw new RuleError('Escolha a data do post')
      if (input.endsOn < input.startsOn) throw new RuleError('O fim do período não pode ser antes do início')
      if (!db.contentTypes.some((t) => t.id === input.typeId)) throw new RuleError('Escolha o tipo do post')
      db = {
        ...db,
        posts: [
          ...db.posts,
          {
            id,
            title: input.title.trim(),
            typeId: input.typeId,
            startsOn: input.startsOn,
            endsOn: input.endsOn,
            audience: input.audience,
            description: input.description.trim(),
            creatorIds: input.creatorIds,
            createdBy: sessionId ?? '?',
          },
        ],
        deliveries: [...db.deliveries, ...input.creatorIds.map((creatorId) => ({ postId: id, creatorId, status: 'pendente' as const }))],
      }
      commit()
      return id
    },

    async updatePost(id, input: PostInput) {
      requirePerm('calendario')
      const atual = db.posts.find((p) => p.id === id)
      if (!atual) throw new RuleError('Post não encontrado')
      if (input.audience !== atual.audience) throw new RuleError('O público do post não pode mudar')
      if (!input.title.trim()) throw new RuleError('Dê um título ao post')
      const dia = /^\d{4}-\d{2}-\d{2}$/
      if (!dia.test(input.startsOn) || !dia.test(input.endsOn)) throw new RuleError('Escolha a data do post')
      if (input.endsOn < input.startsOn) throw new RuleError('O fim do período não pode ser antes do início')
      if (!db.contentTypes.some((t) => t.id === input.typeId)) throw new RuleError('Escolha o tipo do post')
      const ids = [...new Set(input.creatorIds)]
      const entregas = db.deliveries.filter((d) => d.postId === id)
      // só sai quem ainda não mandou nada: entrega enviada é comprovação e conta na cota
      const preso = entregas.find((d) => !ids.includes(d.creatorId) && d.status !== 'pendente')
      if (preso) throw new RuleError(`${db.users.find((u) => u.id === preso.creatorId)?.name ?? 'Esse creator'} já enviou conteúdo neste post e não pode ser retirado`)
      const novos = ids.filter((c) => !entregas.some((d) => d.creatorId === c))
      if (novos.some((c) => !db.users.some((u) => u.id === c && u.active && u.role === atual.audience))) throw new RuleError('Creator inválido para esse público')
      db = {
        ...db,
        posts: db.posts.map((p) =>
          p.id === id
            ? {
                ...p,
                title: input.title.trim(),
                typeId: input.typeId,
                startsOn: input.startsOn,
                endsOn: input.endsOn,
                description: input.description.trim(),
                creatorIds: ids,
              }
            : p,
        ),
        deliveries: [
          ...db.deliveries.filter((d) => d.postId !== id || ids.includes(d.creatorId)),
          ...novos.map((creatorId) => ({ postId: id, creatorId, status: 'pendente' as const })),
        ],
      }
      commit()
    },

    async deletePost(id) {
      requirePerm('calendario')
      db = { ...db, posts: db.posts.filter((p) => p.id !== id), deliveries: db.deliveries.filter((d) => d.postId !== id) }
      commit()
    },

    async myDeliveries() {
      const u = requireMe()
      return db.deliveries
        .filter((d) => d.creatorId === u.id)
        .map((d) => {
          const post = db.posts.find((p) => p.id === d.postId)
          return post ? { post: toPost(post), delivery: deliveriesOfPost(post).find((x) => x.creatorId === u.id)! } : null
        })
        .filter((x): x is { post: Post; delivery: Delivery } => x !== null)
        .sort((a, b) => a.post.startsOn.localeCompare(b.post.startsOn) || a.post.endsOn.localeCompare(b.post.endsOn))
    },

    async launchOwnPost(input, files, typeId, link) {
      const u = requireMe()
      if (u.role !== 'embaixador') throw new RuleError('Só embaixador lança post por conta própria.')
      if (!/^\d{4}-\d{2}-\d{2}$/.test(input.day)) throw new RuleError('Escolha o dia do post')
      const id = `p-${uid()}`
      const antes = db
      db = {
        ...db,
        posts: [
          ...db.posts,
          {
            id,
            title: input.title.trim() || 'Post por conta própria',
            typeId: FREE_POST_TYPE,
            startsOn: input.day,
            endsOn: input.day,
            audience: 'embaixador',
            description: input.description.trim(),
            creatorIds: [u.id],
            createdBy: u.id,
            own: true,
          },
        ],
        deliveries: [...db.deliveries, { postId: id, creatorId: u.id, status: 'pendente' as const }],
      }
      try {
        return await repo.submitDelivery(id, files, typeId, link)
      } catch (e) {
        // envio recusado: o post não fica criado
        db = antes
        throw e
      }
    },

    async submitDelivery(postId, files, typeId, link) {
      const u = requireMe()
      const url = link?.trim() || undefined
      if (url && !/^https:\/\/[^/\s]+\.[^/\s]+/i.test(url)) throw new RuleError('O link tem que começar com https://.')
      if (termsOf(u).needsApproval) {
        if (!files.length) throw new RuleError('Anexe pelo menos um arquivo.')
      } else if (!files.length && !url) throw new RuleError('Anexe o arquivo ou informe o link do post.')
      for (const f of files) {
        if (!(MEDIA.types as readonly string[]).includes(f.type)) throw new RuleError(`${f.name}: só foto (JPG, PNG, HEIC) ou vídeo (MP4, MOV).`)
        if (f.size > MEDIA.maxBytes) throw new RuleError(`${f.name} tem mais de 100 MB. Mande um arquivo menor.`)
      }
      const d = db.deliveries.find((x) => x.postId === postId && x.creatorId === u.id)
      if (!d || (d.status !== 'pendente' && d.status !== 'devolvido')) throw new RuleError('Entrega não encontrada ou já enviada')
      const post = db.posts.find((p) => p.id === postId)
      // post livre: quem posta diz o formato; post com formato definido usa o do post
      const tipo = post?.typeId === FREE_POST_TYPE ? typeId : post?.typeId
      if (post?.typeId === FREE_POST_TYPE && (!tipo || tipo === FREE_POST_TYPE)) throw new RuleError('Escolha o que você postou (story, reels…)')
      const status: DeliveryStatus = termsOf(u).needsApproval ? 'enviado' : 'publicado'
      const guardados = files.map((f) => {
        const path = `${u.id}/${postId}/${uid()}-${f.name}`
        // no navegador dá para ver o arquivo enquanto a aba está aberta; nada é salvo de verdade
        ARQUIVOS_DEMO.set(path, URL.createObjectURL(f))
        return { id: uid(), path, mime: f.type, bytes: f.size, at: `${TODAY}T${new Date().toTimeString().slice(0, 5)}` }
      })
      db = {
        ...db,
        deliveries: db.deliveries.map((x) =>
          x.postId === postId && x.creatorId === u.id
            ? {
                ...x,
                status,
                files: guardados,
                postedTypeId: tipo,
                reviewComment: undefined,
                // link só existe para quem registra o que já postou; quem passa por aprovação manda depois
                link: status === 'publicado' ? url : x.link,
                sentAt: `${TODAY}T${new Date().toTimeString().slice(0, 5)}`,
              }
            : x,
        ),
      }
      commit()
      return status
    },

    async reviewDelivery(postId, creatorId, ok, comment) {
      requirePerm('calendario')
      if (!ok && !comment?.trim()) throw new RuleError('Escreva o que precisa mudar')
      const d = db.deliveries.find((x) => x.postId === postId && x.creatorId === creatorId)
      if (!d || d.status !== 'enviado') throw new RuleError('Entrega não está aguardando aprovação')
      db = {
        ...db,
        deliveries: db.deliveries.map((x) =>
          x.postId === postId && x.creatorId === creatorId ? { ...x, status: ok ? 'aprovado' : 'devolvido', reviewComment: comment?.trim() || undefined } : x,
        ),
      }
      const quem = db.users.find((u) => u.id === creatorId)?.name ?? '—'
      audit(ok ? 'Conteúdo aprovado' : 'Conteúdo devolvido', `${quem}${comment?.trim() ? ` · ${comment.trim()}` : ''}`)
      commit()
    },

    async markPublished(postId, link) {
      const u = requireMe()
      const d = db.deliveries.find((x) => x.postId === postId && x.creatorId === u.id)
      if (!d || d.status !== 'aprovado') throw new RuleError('Essa entrega ainda não foi aprovada')
      db = {
        ...db,
        deliveries: db.deliveries.map((x) => (x.postId === postId && x.creatorId === u.id ? { ...x, status: 'publicado', link: link?.trim() || undefined } : x)),
      }
      commit()
    },

    async getQuota(creatorId, month) {
      const u = userById(creatorId)
      return quotaOf(db, u, month)
    },

    async listShipments(month) {
      requirePerm('gerir_creators')
      const anterior = addMonths(month, -1)
      return db.users
        .filter((u) => u.role !== 'adm' && u.active && u.createdAt.slice(0, 7) <= month)
        .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
        .map((u) => {
          const t = termsOf(u)
          const previous = t.productRule === 'cota' ? quotaOf(db, u, anterior) : null
          const primeiroMes = u.createdAt.slice(0, 7) === month
          const entitled = t.productRule === 'sempre' ? true : t.productRule === 'manual' ? false : primeiroMes || !!previous?.met
          return {
            creator: { id: u.id, name: u.name, role: u.role },
            rule: t.productRule,
            previous,
            primeiroMes,
            entitled,
            releasedAt: db.shipments?.find((s) => s.creatorId === u.id && s.month === month)?.releasedAt ?? null,
          }
        })
    },

    async setShipment(creatorId, month, released) {
      requirePerm('gerir_creators')
      const atuais = db.shipments ?? []
      db = {
        ...db,
        shipments: released
          ? atuais.some((s) => s.creatorId === creatorId && s.month === month)
            ? atuais
            : [...atuais, { creatorId, month, releasedAt: TODAY }]
          : atuais.filter((s) => !(s.creatorId === creatorId && s.month === month)),
      }
      commit()
    },

    async mediaUrl(path) {
      return ARQUIVOS_DEMO.get(path) ?? ''
    },
  }
  return repo
}

export { THIS_MONTH }

