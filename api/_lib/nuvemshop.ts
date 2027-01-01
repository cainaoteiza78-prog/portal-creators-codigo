import { createHmac, timingSafeEqual } from 'node:crypto'

// Leitura de pedidos da Nuvemshop + conversão para o pedido mínimo do portal.
// Do pedido só saem número, data, status, cupom e valores: nada do cliente.

export const NS_API = 'https://api.tiendanube.com/v1'
const USER_AGENT = (() => { const override = process.env.NUVEMSHOP_USER_AGENT; if (override && /[\u0000-\u001f\u007f]/.test(override)) throw new Error('User-Agent inválido'); return override?.trim() || 'Creators Demo (portfolio-demo@example.invalid)'; })()

/** `fields` enxuga a resposta; a API cobra por pedido processado, não por payload. */
export const ORDER_FIELDS =
  'id,number,status,payment_status,created_at,updated_at,paid_at,cancelled_at,subtotal,discount,shipping_cost_customer,total,coupon'

export const ORDER_EVENTS = ['order/created', 'order/updated', 'order/paid', 'order/cancelled'] as const

const PER_PAGE = 50

export interface NsOrder {
  id: number
  number: number
  status?: string | null
  payment_status?: string | null
  created_at: string
  updated_at?: string | null
  paid_at?: string | null
  cancelled_at?: string | null
  subtotal?: string | number | null
  discount?: string | number | null
  shipping_cost_customer?: string | number | null
  total?: string | number | null
  coupon?: Array<{ code?: string | null } | null> | null
}

export type OrderStatus = 'pendente' | 'pago' | 'cancelado' | 'reembolsado'

/** Linha da tabela `orders` do portal. */
export interface OrderRow {
  id: number
  number: number
  created_at: string
  order_date: string
  status: OrderStatus
  status_changed_at: string | null
  coupon: string | null
  products: number
  discount: number
  shipping: number
  total: number
  source_updated_at: string | null
}

const round2 = (n: number) => Math.round(n * 100) / 100

const num = (v: unknown) => {
  const n = typeof v === 'number' ? v : Number(String(v ?? '0'))
  if (!Number.isFinite(n) || n < 0) throw new Error('Valor monetário inválido no pedido')
  return n
}

/** "2026-09-15T14:03:22+0000" (formato da Nuvemshop) → ISO. */
export function isoTime(s: string | null | undefined): string | null {
  if (!s) return null
  const fixed = s.trim().replace(' ', 'T').replace(/([+-]\d{2})(\d{2})$/, '$1:$2')
  const d = new Date(fixed)
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}

/** Data (AAAA-MM-DD) em horário de Brasília. */
export const brDate = (iso: string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(
    new Date(iso),
  )

export function mapStatus(o: Pick<NsOrder, 'status' | 'payment_status'>): OrderStatus {
  const payment = (o.payment_status ?? '').toLowerCase()
  const status = (o.status ?? '').toLowerCase()
  if (payment === 'refunded') return 'reembolsado'
  if (status === 'cancelled' || payment === 'voided') return 'cancelado'
  if (payment === 'paid') return 'pago'
  return 'pendente'
}

export function couponCode(o: Pick<NsOrder, 'coupon'>): string | null {
  const c = Array.isArray(o.coupon) ? o.coupon.find((x) => x?.code) : null
  return c?.code ? String(c.code).trim().toUpperCase() : null
}

export function mapOrder(o: NsOrder): OrderRow {
  if (!Number.isSafeInteger(o.id) || o.id <= 0 || !Number.isSafeInteger(o.number) || o.number <= 0) {
    throw new Error('Identificador inválido no pedido')
  }
  const created = isoTime(o.created_at)
  if (!created) throw new Error(`pedido ${o.id} sem created_at válido`)
  if (o.total == null) throw new Error(`pedido ${o.id} sem total`)
  const shipping = round2(num(o.shipping_cost_customer))
  const total = round2(num(o.total))
  // o que o cliente pagou pelos produtos, já com todos os descontos
  const productsPaid = round2(total - shipping)
  const products = o.subtotal != null ? round2(num(o.subtotal)) : round2(productsPaid + num(o.discount))
  const discount = round2(num(o.discount))
  const status = mapStatus(o)
  const updated = isoTime(o.updated_at)
  if (o.updated_at && !updated) throw new Error(`pedido ${o.id} com updated_at inválido`)
  const status_changed_at =
    status === 'pago' ? isoTime(o.paid_at) : status === 'cancelado' ? (isoTime(o.cancelled_at) ?? updated) : status === 'reembolsado' ? updated : null
  return {
    id: Number(o.id),
    number: Number(o.number),
    created_at: created,
    order_date: brDate(created),
    status,
    status_changed_at,
    coupon: couponCode(o),
    products,
    discount,
    shipping,
    total,
    source_updated_at: updated,
  }
}

/** Assinatura do webhook: HMAC-SHA256 do corpo cru com o client_secret do app, em hex. */
export function verifyHmac(raw: string, header: string | null, secret: string | undefined) {
  if (!header || !secret) return false
  const expected = createHmac('sha256', secret).update(raw, 'utf8').digest('hex')
  const a = Buffer.from(header.trim().toLowerCase())
  const b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}

// ------------------------------------------------------------------ cliente

export interface NsConfig {
  storeId: string
  token: string
}

export function nsConfigFromEnv(env: NodeJS.ProcessEnv = process.env): NsConfig {
  const storeId = env.NUVEMSHOP_STORE_ID
  const token = env.NUVEMSHOP_ACCESS_TOKEN
  if (!storeId || !token) throw new Error('NUVEMSHOP_STORE_ID e NUVEMSHOP_ACCESS_TOKEN são obrigatórios')
  return { storeId, token }
}

export class NsError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message)
  }
}

type FetchLike = typeof fetch

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

export async function nsFetch(cfg: NsConfig, path: string, init: RequestInit = {}, fetchImpl: FetchLike = fetch) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetchImpl(`${NS_API}/${cfg.storeId}/${path}`, {
      ...init,
      headers: {
        // é "Authentication", não "Authorization" — peculiaridade da Nuvemshop
        Authentication: `bearer ${cfg.token}`,
        'User-Agent': USER_AGENT,
        'Content-Type': 'application/json',
        ...(init.headers as Record<string, string> | undefined),
      },
    })
    if (res.status === 429 && attempt < 4) {
      await sleep(1000 * 2 ** attempt)
      continue
    }
    return res
  }
}

async function failure(res: Response, what: string) {
  return new NsError(res.status, `Nuvemshop ${what}: HTTP ${res.status}`)
}

export async function fetchOrder(cfg: NsConfig, id: number, fetchImpl: FetchLike = fetch): Promise<NsOrder | null> {
  const res = await nsFetch(cfg, `orders/${id}?fields=${ORDER_FIELDS}`, {}, fetchImpl)
  if (res.status === 404) return null
  if (!res.ok) throw await failure(res, `GET orders/${id}`)
  return (await res.json()) as NsOrder
}

/** Todas as páginas de /orders com os filtros dados (created_at_min, updated_at_min…). */
export async function listOrders(cfg: NsConfig, params: Record<string, string>, fetchImpl: FetchLike = fetch): Promise<NsOrder[]> {
  const all: NsOrder[] = []
  for (let page = 1; ; page += 4) {
    const batches = await Promise.all(Array.from({ length: 4 }, async (_, i) => {
      const q = new URLSearchParams({ ...params, page: String(page+i), per_page: String(PER_PAGE), fields: ORDER_FIELDS })
      const res = await nsFetch(cfg, `orders?${q}`, {}, fetchImpl)
      if (res.status === 404) return []
      if (!res.ok) throw await failure(res, 'GET orders')
      const batch: unknown = await res.json()
      if (!Array.isArray(batch)) throw new Error('Resposta inválida ao conciliar pedidos')
      return batch as NsOrder[]
    }))
    for (const batch of batches) all.push(...batch)
    if (batches.some(batch => batch.length < PER_PAGE)) break
  }
  return all
}

export interface NsWebhook {
  id: number
  event: string
  url: string
}

export async function listWebhooks(cfg: NsConfig, fetchImpl: FetchLike = fetch): Promise<NsWebhook[]> {
  const res = await nsFetch(cfg, 'webhooks', {}, fetchImpl)
  if (!res.ok) throw await failure(res, 'GET webhooks')
  return (await res.json()) as NsWebhook[]
}

export async function createWebhook(cfg: NsConfig, event: string, url: string, fetchImpl: FetchLike = fetch): Promise<NsWebhook> {
  const res = await nsFetch(cfg, 'webhooks', { method: 'POST', body: JSON.stringify({ event, url }) }, fetchImpl)
  if (!res.ok) throw await failure(res, `POST webhooks (${event})`)
  return (await res.json()) as NsWebhook
}

/**
 * Pedidos criados entre duas datas de Brasília (inclusive), lendo as páginas em paralelo.
 * A 1ª página diz o total (x-total-count); as demais vão em lotes de `parallel`.
 */
export async function listOrdersBetween(cfg: NsConfig, from: string, to: string, parallel = 6, fetchImpl: FetchLike = fetch): Promise<NsOrder[]> {
  const next = new Date(`${to}T12:00:00Z`)
  next.setUTCDate(next.getUTCDate() + 1)
  const base = { created_at_min: `${from}T00:00:00-03:00`, created_at_max: `${next.toISOString().slice(0, 10)}T00:00:00-03:00`, per_page: '200', fields: ORDER_FIELDS }
  const page = async (n: number) => {
    const res = await nsFetch(cfg, `orders?${new URLSearchParams({ ...base, page: String(n) })}`, {}, fetchImpl)
    if (res.status === 404) return { rows: [] as NsOrder[], total: 0 }
    if (!res.ok) throw await failure(res, 'GET orders')
    const rows: unknown = await res.json()
    if (!Array.isArray(rows)) throw new Error('Resposta inválida ao ler pedidos')
    return { rows: rows as NsOrder[], total: Number(res.headers.get('x-total-count') ?? rows.length) }
  }
  const first = await page(1)
  const pages = Math.ceil(first.total / 200)
  const all = [...first.rows]
  for (let n = 2; n <= pages; n += parallel) {
    const lote = await Promise.all(Array.from({ length: Math.min(parallel, pages - n + 1) }, (_, i) => page(n + i)))
    for (const l of lote) all.push(...l.rows)
  }
  return [...new Map(all.map((o) => [o.id, o])).values()]
}

export async function findCouponByCode(cfg: NsConfig, code: string, fetchImpl: FetchLike = fetch) {
  const res = await nsFetch(cfg, `coupons?${new URLSearchParams({ q: code, per_page: '50' })}`, {}, fetchImpl)
  if (res.status === 404) return null
  if (!res.ok) throw await failure(res, 'GET coupons')
  const list = (await res.json()) as { id: number; code: string; type: string; value: string | null; valid: boolean; is_deleted?: boolean; end_date?: string | null }[]
  const exact = list.filter((c) => c.code.trim().toUpperCase() === code)
  // o mesmo código pode existir apagado e ativo: fica o ativo
  return exact.find((c) => !c.is_deleted) ?? exact[0] ?? null
}
