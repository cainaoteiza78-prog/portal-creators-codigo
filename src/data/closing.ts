import { addMonths, couponOwner, inPeriod, monthPeriod, netRevenue, round2, THIS_MONTH, TODAY, termsOf, valueAt } from './calc'
import type { Adjustment, Closure, DB, Order, User } from './types'

// Fechamento automático da comissão do EMBAIXADOR: 3º dia útil do mês seguinte.
// Dia útil = segunda a sexta, fora feriados nacionais.
// Em produção roda num agendador diário no servidor; na demonstração roda ao abrir o app.
// Influencer (fixo) não fecha: o ADM só marca o mês como pago.

const pad = (n: number) => String(n).padStart(2, '0')
const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

function easter(y: number): Date {
  const a = y % 19
  const b = Math.floor(y / 100)
  const c = y % 100
  const d = Math.floor(b / 4)
  const e = b % 4
  const f = Math.floor((b + 8) / 25)
  const g = Math.floor((b - f + 1) / 3)
  const h = (19 * a + b - d - g + 15) % 30
  const i = Math.floor(c / 4)
  const k = c % 4
  const l = (32 + 2 * e + 2 * i - h - k) % 7
  const m = Math.floor((a + 11 * h + 22 * l) / 451)
  const month = Math.floor((h + l - 7 * m + 114) / 31)
  const day = ((h + l - 7 * m + 114) % 31) + 1
  return new Date(y, month - 1, day, 12)
}

/** Feriados nacionais (lei): fixos + Sexta-feira Santa. Carnaval e Corpus Christi são ponto facultativo. */
const FIXED_HOLIDAYS = ['01-01', '04-21', '05-01', '09-07', '10-12', '11-02', '11-15', '11-20', '12-25']

export function isHoliday(date: string) {
  if (FIXED_HOLIDAYS.includes(date.slice(5))) return true
  const gf = easter(Number(date.slice(0, 4)))
  gf.setDate(gf.getDate() - 2)
  return iso(gf) === date
}

export function isBusinessDay(date: string) {
  const wd = new Date(date + 'T12:00:00').getDay()
  return wd !== 0 && wd !== 6 && !isHoliday(date)
}

/** Data em que o mês `month` fecha: 3º dia útil do mês seguinte. */
export function closingDate(month: string, nth = 3) {
  const d = new Date(addMonths(month, 1) + '-01T12:00:00')
  let count = 0
  for (;;) {
    const s = iso(d)
    if (isBusinessDay(s) && ++count === nth) return s
    d.setDate(d.getDate() + 1)
  }
}

/** Status do pedido como estava numa data (cancelamento posterior ainda não tinha acontecido). */
export const statusAsOf = (o: Order, date: string) =>
  o.status !== 'pago' && o.statusAt && o.statusAt.slice(0, 10) > date ? 'pago' : o.status

function commissionAsOf(u: User, o: Order, date: string) {
  if (statusAsOf(o, date) !== 'pago') return 0
  return round2((netRevenue(o) * (valueAt(u.pct, o.date) ?? 0)) / 100)
}

const ownedOrders = (db: DB, u: User) =>
  db.orders.filter((o) => o.coupon && couponOwner(db.coupons, o.coupon, o.date) === u.id)

function accountedMap(closures: Closure[]) {
  const m = new Map<number, number>()
  for (const c of [...closures].sort((a, b) => a.month.localeCompare(b.month)))
    for (const [id, v] of Object.entries(c.orderValues)) m.set(Number(id), v)
  return m
}

function compute(db: DB, u: User, month: string, at: string, accounted: Map<number, number>) {
  const orders = ownedOrders(db, u)
  const p = monthPeriod(month)
  const values: Record<string, number> = {}
  let base = 0
  for (const o of orders) {
    if (!inPeriod(o.date, p) || o.date.slice(0, 10) > at) continue
    const v = commissionAsOf(u, o, at)
    base += v
    values[o.id] = v
  }
  // meses já fechados: o que mudou desde então vira ajuste
  const adjustments: Adjustment[] = []
  for (const o of orders) {
    if (o.date.slice(0, 7) >= month) continue
    const prev = accounted.get(o.id)
    if (prev === undefined) continue
    const v = commissionAsOf(u, o, at)
    const diff = round2(v - prev)
    if (diff === 0) continue
    const st = statusAsOf(o, at)
    adjustments.push({ orderId: o.id, orderMonth: o.date.slice(0, 7), value: diff, reason: st !== 'pago' ? `pedido ${st}` : 'mudança de %' })
    values[o.id] = v
  }
  const adj = round2(adjustments.reduce((s, a) => s + a.value, 0))
  return { base: round2(base), adjustments, adjustmentsTotal: adj, total: round2(base + adj), values }
}

/** Fecha todos os meses cujo 3º dia útil já passou. Idempotente. */
export function runClosings(db: DB, today = TODAY): DB {
  let closures = db.closures
  let changed = false
  for (const u of db.users.filter((x) => termsOf(x).paysCommission)) {
    const mine = closures.filter((c) => c.creatorId === u.id)
    const accounted = accountedMap(mine)
    const last = mine.map((c) => c.month).sort().at(-1)
    let month = last ? addMonths(last, 1) : u.createdAt.slice(0, 7)
    while (closingDate(month) <= today) {
      const at = closingDate(month)
      const r = compute(db, u, month, at, accounted)
      for (const [id, v] of Object.entries(r.values)) accounted.set(Number(id), v)
      closures = [
        ...closures,
        { id: `${u.id}:${month}`, creatorId: u.id, month, closedAt: at, base: r.base, adjustments: r.adjustments, total: r.total, orderValues: r.values },
      ]
      changed = true
      month = addMonths(month, 1)
    }
  }
  return changed ? { ...db, closures } : db
}

export type PayState = 'aberto' | 'a receber' | 'pago'

export interface PaymentRow {
  month: string
  base: number
  adjustments: Adjustment[]
  total: number
  /** embaixador: data do fechamento (passada ou prevista) */
  closesAt?: string
  paidAt?: string
  state: PayState
}

/** Histórico de pagamentos do creator, do mês mais recente para o mais antigo. */
export function paymentHistory(db: DB, u: User): PaymentRow[] {
  const rows: PaymentRow[] = []
  const terms = termsOf(u)
  const first = u.createdAt.slice(0, 7)
  if (terms.paysCommission) {
    const mine = db.closures.filter((c) => c.creatorId === u.id)
    for (const c of mine)
      rows.push({ month: c.month, base: c.base, adjustments: c.adjustments, total: c.total, closesAt: c.closedAt, paidAt: c.paidAt, state: c.paidAt ? 'pago' : 'a receber' })
    const accounted = accountedMap(mine)
    const last = mine.map((c) => c.month).sort().at(-1)
    for (let m = last ? addMonths(last, 1) : first; m <= THIS_MONTH; m = addMonths(m, 1)) {
      const r = compute(db, u, m, TODAY, accounted)
      rows.push({ month: m, base: r.base, adjustments: r.adjustments, total: r.total, closesAt: closingDate(m), state: 'aberto' })
    }
  } else {
    for (let m = first; m <= THIS_MONTH; m = addMonths(m, 1)) {
      const value = terms.paysFixed ? (valueAt(u.fixed, monthPeriod(m).to) ?? 0) : 0
      const pay = db.fixedPayments.find((f) => f.creatorId === u.id && f.month === m)
      rows.push({ month: m, base: value, adjustments: [], total: pay?.value ?? value, paidAt: pay?.paidAt, state: pay ? 'pago' : m < THIS_MONTH ? 'a receber' : 'aberto' })
    }
  }
  return rows.sort((a, b) => b.month.localeCompare(a.month))
}

export function paymentSummary(db: DB, u: User) {
  const rows = paymentHistory(db, u)
  return {
    rows,
    aReceber: round2(rows.filter((r) => r.state === 'a receber').reduce((s, r) => s + r.total, 0)),
    ultimoPago: rows.find((r) => r.state === 'pago'),
    atual: rows.find((r) => r.month === THIS_MONTH),
  }
}
