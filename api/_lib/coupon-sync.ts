import type { Caller } from './handlers.js'
import type { NsOrder, OrderRow } from './nuvemshop.js'
import { mapOrder } from './nuvemshop.js'

// Sincronizar um cupom da loja pelo app (só ADM).
// A leitura da loja é lenta (~8 s por página de 200 pedidos), então o app pede
// uma janela (semana) por vez; cada chamada cabe folgada no limite da função.

/** histórico que o portal guarda: desde o início dos creators */
export const HISTORY_START = '2026-05-01'
export const WINDOW_DAYS = 7

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } })

export interface NsCouponInfo {
  id: number
  code: string
  type: string
  value: string | null
  valid: boolean
  is_deleted?: boolean
  end_date?: string | null
}

export interface CouponSyncDeps {
  today(): string
  getCaller(jwt: string): Promise<Caller | null>
  /** busca exata na loja (a API aceita ?q=) */
  findCoupon(code: string): Promise<NsCouponInfo | null>
  saveCoupon(c: { code: string; nuvemshop_id: number; discount_type: string; discount_value: number; active: boolean; synced_at: string }): Promise<void>
  isTracked(code: string): Promise<boolean>
  /** pedidos criados na janela [from, to] (datas de Brasília), todas as páginas */
  listOrders(from: string, to: string): Promise<NsOrder[]>
  saveOrders(rows: OrderRow[]): Promise<number>
  audit(actorId: string, action: string, detail: Record<string, unknown>): Promise<void>
}

export const normalizeCode = (v: unknown) => (typeof v === 'string' ? v.trim().toUpperCase() : '')
const validCode = (c: string) => /^[A-Z0-9_-]{2,60}$/.test(c)
const validDate = (d: unknown): d is string => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && new Date(d).toISOString().slice(0, 10) === d

const addDays = (d: string, n: number) => {
  const x = new Date(`${d}T12:00:00Z`)
  x.setUTCDate(x.getUTCDate() + n)
  return x.toISOString().slice(0, 10)
}

/** semanas de HISTORY_START até hoje */
export function syncWindows(today: string, start = HISTORY_START) {
  const out: { from: string; to: string }[] = []
  for (let from = start; from <= today; from = addDays(from, WINDOW_DAYS)) {
    const to = addDays(from, WINDOW_DAYS - 1)
    out.push({ from, to: to > today ? today : to })
  }
  return out
}

export async function handleCouponSync(request: Request, deps: CouponSyncDeps): Promise<Response> {
  if (request.method !== 'POST') return json({ ok: false, error: 'use POST' }, 405)
  const jwt = (request.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '')
  const caller = jwt ? await deps.getCaller(jwt).catch(() => null) : null
  if (!caller || caller.role !== 'adm' || !caller.active) return json({ ok: false, error: 'Só ADM pode sincronizar cupons' }, 403)
  if (!caller.isOwner && !caller.permissions.includes('gerir_creators')) return json({ ok: false, error: 'Você não tem permissão para isso' }, 403)

  let b: Record<string, unknown>
  try {
    b = (await request.json()) as Record<string, unknown>
    if (!b || typeof b !== 'object' || Array.isArray(b)) throw new Error()
  } catch {
    return json({ ok: false, error: 'json inválido' }, 400)
  }
  const code = normalizeCode(b.code)
  if (!validCode(code)) return json({ ok: false, error: 'Digite o código do cupom (letras e números)' }, 400)
  const today = deps.today()

  // 1) confere na loja, grava o cupom e devolve as janelas a sincronizar
  if (b.step === 'start') {
    const c = await deps.findCoupon(code)
    if (!c) return json({ ok: false, error: `O cupom ${code} não existe na Nuvemshop` }, 404)
    const active = c.valid && !c.is_deleted && (!c.end_date || c.end_date >= today)
    await deps.saveCoupon({
      code,
      nuvemshop_id: c.id,
      discount_type: c.type === 'absolute' ? 'absolute' : c.type === 'shipping' ? 'shipping' : 'percentage',
      discount_value: Number(c.value) || 0,
      active,
      synced_at: new Date().toISOString(),
    })
    await deps.audit(caller.id, 'Cupom sincronizado', { code, active })
    return json({ ok: true, code, active, windows: syncWindows(today) })
  }

  // 2) uma janela por chamada
  if (b.step === 'window') {
    if (!validDate(b.from) || !validDate(b.to) || b.from > b.to || b.from < HISTORY_START || b.to > today) {
      return json({ ok: false, error: 'Janela inválida' }, 400)
    }
    if (Math.round((Date.parse(b.to) - Date.parse(b.from)) / 864e5) >= 31) return json({ ok: false, error: 'Janela grande demais' }, 400)
    if (!(await deps.isTracked(code))) return json({ ok: false, error: 'Adicione o cupom antes de sincronizar' }, 409)
    const orders = await deps.listOrders(b.from, b.to)
    const rows: OrderRow[] = []
    let invalid = 0
    for (const o of orders) {
      try {
        const r = mapOrder(o)
        if (r.coupon === code) rows.push(r)
      } catch {
        invalid++
      }
    }
    const saved = rows.length ? await deps.saveOrders(rows) : 0
    return json({ ok: true, read: orders.length, matched: rows.length, paid: rows.filter((r) => r.status === 'pago').length, saved, invalid })
  }

  return json({ ok: false, error: 'Passo inválido' }, 400)
}
