// Modelo de dados do portal. Espelha as tabelas que irão para o Supabase próprio
// (hoje roda com dados de demonstração guardados no navegador).

import type { CreatorTerms } from './contract'

export type Role = 'adm' | 'influencer' | 'embaixador'

/** Valor com vigência: vale a partir de `from` (AAAA-MM-DD) até o próximo registro. */
export interface Vigencia<T> {
  from: string
  value: T
}

export type Permission = 'gerir_admins' | 'gerir_creators' | 'calendario' | 'relatorios' | 'pagamentos'

export interface User {
  id: string
  name: string
  email: string
  role: Role
  active: boolean
  handle?: string
  /** só ADM */
  permissions?: Permission[]
  /** influencer: valor fixo mensal */
  fixed?: Vigencia<number>[]
  /** embaixador: % sobre a receita líquida */
  pct?: Vigencia<number>[]
  createdAt: string
  /** fim do contrato (AAAA-MM-DD) */
  contractEnd?: string
  /** condições de contrato; o que faltar usa o padrão do tipo */
  terms?: Partial<CreatorTerms>
  /** dono do portal */
  owner?: boolean
  /** convidado que ainda não abriu o link de primeiro acesso */
  pendingAccess?: boolean
}

/** Vínculo de um cupom com um creator, com início e fim. */
export interface CouponLink {
  id: string
  code: string
  creatorId: string
  from: string
  to: string | null
}

export interface ContentType {
  id: string
  name: string
}

export type Audience = 'influencer' | 'embaixador'

export interface Post {
  id: string
  title: string
  typeId: string
  /** AAAA-MM-DD */
  startsOn: string
  /** AAAA-MM-DD, inclusive (igual a startsOn = um dia só) */
  endsOn: string
  audience: Audience
  description: string
  creatorIds: string[]
  createdBy: string
  /** post por conta própria do embaixador */
  own?: boolean
}

export type DeliveryStatus = 'pendente' | 'enviado' | 'aprovado' | 'devolvido' | 'publicado'

export interface Delivery {
  postId: string
  creatorId: string
  status: DeliveryStatus
  link?: string
  sentAt?: string
  /** o que o ADM escreveu ao devolver */
  reviewComment?: string
  /** arquivos enviados; no modo demonstração guardamos só os dados, não o arquivo */
  files?: { id: string; path: string; mime: string; bytes: number; at: string }[]
  /** o que o creator disse que postou (quando o post é livre) */
  postedTypeId?: string
}

/** Produto liberado para um creator num mês (AAAA-MM). */
export interface Shipment {
  creatorId: string
  month: string
  releasedAt: string
}

export type OrderStatus = 'pago' | 'cancelado' | 'reembolsado'

/** Só o necessário do pedido: nada de dados do cliente. */
export interface Order {
  id: number
  date: string
  status: OrderStatus
  /** quando virou cancelado/reembolsado (antes disso estava pago) */
  statusAt?: string
  coupon: string | null
  products: number
  discount: number
  shipping: number
  total: number
}

export interface AuditEntry {
  id: string
  at: string
  actorId: string
  action: string
  detail: string
}

/** Diferença numa venda de mês já fechado (ex.: reembolso depois do fechamento). */
export interface Adjustment {
  orderId: number
  orderMonth: string
  value: number
  reason: string
}

/** Comissão do embaixador congelada no 3º dia útil do mês seguinte. */
export interface Closure {
  id: string
  creatorId: string
  /** AAAA-MM */
  month: string
  closedAt: string
  base: number
  adjustments: Adjustment[]
  total: number
  /** comissão contabilizada por pedido neste fechamento */
  orderValues: Record<string, number>
  paidAt?: string
}

/** Fixo do influencer marcado como pago (sem fechamento). */
export interface FixedPayment {
  creatorId: string
  month: string
  value: number
  paidAt: string
}

export interface StoreCouponRow {
  code: string
  type: 'percentage' | 'absolute' | 'shipping'
  value: number
  active: boolean
}

export interface DB {
  storeCoupons: StoreCouponRow[]
  closures: Closure[]
  fixedPayments: FixedPayment[]
  users: User[]
  coupons: CouponLink[]
  contentTypes: ContentType[]
  posts: Post[]
  deliveries: Delivery[]
  orders: Order[]
  audit: AuditEntry[]
  /** envios de produto liberados pelo ADM */
  shipments?: Shipment[]
}
