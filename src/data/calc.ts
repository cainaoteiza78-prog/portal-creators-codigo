import { DEFAULT_TERMS, type CreatorTerms } from './contract'
import type { CouponLink, DB, Order, User, Vigencia } from './types'

const localISO = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

export const addDays = (date: string, n: number) => {
  const d = new Date(date.slice(0, 10) + 'T12:00:00')
  d.setDate(d.getDate() + n)
  return localISO(d)
}

export const TODAY = localISO(new Date())
export const THIS_MONTH = TODAY.slice(0, 7)

export const brl = (n: number) =>
  n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 2 })

/** "R$ 2,7 mil" — para cartões estreitos no celular. */
export const brlShort = (n: number) =>
  n >= 1000 ? n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', notation: 'compact', maximumFractionDigits: 1 }) : brl(n)

export const round2 =(n: number) => Math.round(n * 100) / 100

/** Valor vigente numa data (o registro mais recente com from <= data). */
export function valueAt<T>(vig: Vigencia<T>[] | undefined, date: string): T | undefined {
  if (!vig?.length) return undefined
  const sorted = [...vig].sort((a, b) => a.from.localeCompare(b.from))
  let cur: T | undefined
  for (const v of sorted) if (v.from <= date.slice(0, 10)) cur = v.value
  return cur
}

/** Dono do cupom na data do pedido — vendas antigas continuam com quem vendeu. */
export function couponOwner(links: CouponLink[], code: string, date: string): string | undefined {
  const d = date.slice(0, 10)
  return links.find(
    (l) => l.code.toUpperCase() === code.toUpperCase() && l.from <= d && (l.to === null || d <= l.to),
  )?.creatorId
}

/** Receita líquida = produtos − descontos (frete fica fora). */
export const netRevenue = (o: Order) => round2(o.products - o.discount)

export const counts = (o: Order) => o.status === 'pago'

export interface Period {
  from: string
  to: string
}

export function monthPeriod(ym: string): Period {
  const [y, m] = ym.split('-').map(Number)
  const last = new Date(y, m, 0).getDate()
  return { from: `${ym}-01`, to: `${ym}-${String(last).padStart(2, '0')}` }
}

/** Meses (AAAA-MM) que o período toca. */
export function monthsIn(p: Period): string[] {
  const out: string[] = []
  let [y, m] = p.from.slice(0, 7).split('-').map(Number)
  const end = p.to.slice(0, 7)
  for (;;) {
    const ym = `${y}-${String(m).padStart(2, '0')}`
    if (ym > end) break
    out.push(ym)
    m++
    if (m > 12) {
      m = 1
      y++
    }
  }
  return out
}

export const addMonths = (ym: string, n: number) => {
  const [y, m] = ym.split('-').map(Number)
  const d = new Date(y, m - 1 + n, 15)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

export const monthLabel = (ym: string) => {
  const s = new Date(ym + '-15T12:00:00').toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })
  return s.charAt(0).toUpperCase() + s.slice(1)
}

/** Opções do seletor: meses (do mais recente) + atalhos. */
export function periodOptions(firstMonth = '2026-05') {
  const opts: { value: string; label: string }[] = []
  for (let ym = THIS_MONTH; ym >= firstMonth; ym = addMonths(ym, -1)) opts.push({ value: ym, label: monthLabel(ym) })
  return [...opts, { value: 'ult6', label: 'Últimos 6 meses' }, { value: 'ult12', label: 'Últimos 12 meses' }, { value: 'tudo', label: 'Desde o início' }]
}

export function toPeriod(v: string): Period {
  if (v === 'ult6') return { from: monthPeriod(addMonths(THIS_MONTH, -5)).from, to: TODAY }
  if (v === 'ult12') return { from: monthPeriod(addMonths(THIS_MONTH, -11)).from, to: TODAY }
  if (v === 'tudo') return { from: '2000-01-01', to: TODAY }
  return monthPeriod(v)
}

export const inPeriod =(date: string, p: Period) => date.slice(0, 10) >= p.from && date.slice(0, 10) <= p.to

export interface OrderLine extends Order {
  net: number
  pct: number
  commission: number
}

/** Pedidos atribuídos a um creator no período (inclui cancelados, marcados). */
export const termsOf = (u: User | undefined): CreatorTerms => ({
  ...(u && u.role !== 'adm' ? DEFAULT_TERMS[u.role] : DEFAULT_TERMS.influencer),
  ...(u?.terms ?? {}),
})

export function creatorOrders(db: DB, creatorId: string, p: Period): OrderLine[] {
  const user = db.users.find((u) => u.id === creatorId)
  const terms = termsOf(user)
  const meus = db.orders.filter((o) => o.coupon && couponOwner(db.coupons, o.coupon, o.date) === creatorId)
  // as primeiras vendas pagas da parceria não entram na comissão (contrato antigo)
  const semComissao = new Set(
    terms.freeSales
      ? meus
          .filter(counts)
          .sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id)
          .slice(0, terms.freeSales)
          .map((o) => o.id)
      : [],
  )
  return meus
    .filter((o) => inPeriod(o.date, p))
    .map((o) => {
      const net = netRevenue(o)
      const pct = terms.paysCommission ? (valueAt(user?.pct, o.date) ?? 0) : 0
      return { ...o, net, pct, commission: counts(o) && !semComissao.has(o.id) ? round2((net * pct) / 100) : 0 }
    })
    .sort((a, b) => b.date.localeCompare(a.date))
}

export interface Metrics {
  revenue: number
  orders: number
  ticket: number
  net: number
  commission: number
}

export function metricsOf(lines: OrderLine[]): Metrics {
  const valid = lines.filter(counts)
  const revenue = round2(valid.reduce((s, o) => s + o.total, 0))
  return {
    revenue,
    orders: valid.length,
    ticket: valid.length ? round2(revenue / valid.length) : 0,
    net: round2(valid.reduce((s, o) => s + o.net, 0)),
    commission: round2(valid.reduce((s, o) => s + o.commission, 0)),
  }
}

/** Série diária/mensal para o gráfico. */
export function seriesOf(lines: OrderLine[], p: Period) {
  const days = (Date.parse(p.to) - Date.parse(p.from)) / 864e5
  const byMonth = days > 62
  const map = new Map<string, number>()
  const cursor = new Date(p.from + 'T12:00:00')
  const end = new Date(p.to + 'T12:00:00')
  while (cursor <= end) {
    const iso = cursor.toISOString().slice(0, 10)
    map.set(byMonth ? iso.slice(0, 7) : iso, 0)
    if (byMonth) cursor.setMonth(cursor.getMonth() + 1, 1)
    else cursor.setDate(cursor.getDate() + 1)
  }
  for (const o of lines.filter(counts)) {
    const k = byMonth ? o.date.slice(0, 7) : o.date.slice(0, 10)
    if (map.has(k)) map.set(k, round2(map.get(k)! + o.total))
  }
  return [...map.entries()].map(([k, v]) => ({
    label: byMonth
      ? new Date(k + '-15').toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '')
      : k.slice(8, 10),
    value: v,
  }))
}

export const fmtDate = (iso: string, opts: Intl.DateTimeFormatOptions = { day: '2-digit', month: 'short' }) =>
  new Date(iso.length === 10 ? iso + 'T12:00:00' : iso).toLocaleDateString('pt-BR', opts).replace('.', '')

export const fmtTime = (iso: string) => iso.slice(11, 16)

export const uid = () => Math.random().toString(36).slice(2, 10)
