// =============================================================================
// CONTRATO entre o front (Claude) e o back-end (Codex).
//
// As telas só conversam com `Repository`. Existem duas implementações:
//   · src/data/demo-repo.ts      (Claude)  dados fictícios no navegador
//   · src/data/supabase-repo.ts  (Codex)   Supabase real + RLS + RPCs
//
// Regras deste arquivo:
//   · nenhum lado muda assinatura sozinho; mudança proposta vai para docs/CONTRATO-MUDANCAS.md
//   · datas "AAAA-MM-DD" são datas de calendário em horário de Brasília
//   · instantes são ISO 8601 com fuso (ex.: "2026-09-15T14:03:22.000Z")
//   · dinheiro em reais (number), já arredondado a 2 casas
//   · erro de regra de negócio = `RuleError` com mensagem pronta para mostrar ao usuário
// =============================================================================

export type Role = 'adm' | 'influencer' | 'embaixador'
export type CreatorRole = Exclude<Role, 'adm'>
export type Permission = 'gerir_admins' | 'gerir_creators' | 'calendario' | 'relatorios' | 'pagamentos'
export type OrderStatus = 'pendente' | 'pago' | 'cancelado' | 'reembolsado'
/** `enviado` = esperando aprovação · `publicado` = já está no ar (fim do caminho) */
export type DeliveryStatus = 'pendente' | 'enviado' | 'aprovado' | 'devolvido' | 'publicado'
/** `atrasado` = pendente depois do último dia do post (`endsOn`) (derivado, não gravado). */
export type ShownDeliveryStatus = DeliveryStatus | 'atrasado'
/** aberto = mês corrente/não fechado · a receber = fechado (embaixador) ou mês encerrado (influencer) sem pagamento · pago */
export type PayState = 'aberto' | 'a receber' | 'pago'

export const PERMISSIONS: readonly Permission[] = ['gerir_admins', 'gerir_creators', 'calendario', 'relatorios', 'pagamentos']

/** Mensagem de regra de negócio (ex.: "Não dá para desativar o último ADM"). */
export class RuleError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'RuleError'
  }
}

/** Intervalo fechado de datas (inclui `from` e `to`). */
export interface Period {
  from: string
  to: string
}

// ------------------------------------------------------------------ pessoas

/**
 * Condições de contrato de UM creator. O tipo (influencer/embaixador) só escolhe o padrão
 * na hora do cadastro; depois vale o que está aqui, inclusive para os contratos antigos.
 */
export interface CreatorTerms {
  /** recebe % das vendas do cupom */
  paysCommission: boolean
  /** recebe valor fixo mensal */
  paysFixed: boolean
  /** manda o conteúdo para o ADM aprovar ANTES de publicar */
  needsApproval: boolean
  /** produtos: todo mês · pela cota de conteúdo do mês (recebe no mês seguinte) · o ADM decide */
  productRule: 'sempre' | 'cota' | 'manual'
  /** cota mensal de stories (0 = sem cota) */
  quotaStories: number
  /** cota mensal de reels (0 = sem cota) */
  quotaReels: number
  /** primeiras vendas pagas da parceria que não entram na comissão (contrato antigo: 5) */
  freeSales: number
}

/** Condições padrão de cada tipo, usadas no cadastro e na demonstração. */
export const DEFAULT_TERMS: Record<CreatorRole, CreatorTerms> = {
  influencer: { paysCommission: false, paysFixed: true, needsApproval: true, productRule: 'sempre', quotaStories: 0, quotaReels: 0, freeSales: 0 },
  embaixador: { paysCommission: true, paysFixed: false, needsApproval: false, productRule: 'cota', quotaStories: 4, quotaReels: 1, freeSales: 0 },
}

export interface Profile {
  id: string
  name: string
  email: string
  role: Role
  active: boolean
  handle: string | null
  /** vazio para quem não é ADM */
  permissions: Permission[]
  /** início da parceria (AAAA-MM-DD): a comissão fecha a partir deste mês */
  partnerSince: string
  /** fim do contrato (AAAA-MM-DD, inclusive) · null = sem data definida. Só informativo: não desativa o acesso. */
  contractEnd: string | null
  createdAt: string
  /** dono do portal (o titular fictício): nunca perde permissões, não pode ser desativado nem removido */
  isOwner: boolean
  /** já definiu a senha no primeiro acesso */
  passwordSet: boolean
  /** login por nome de usuário (só quem não usa e-mail para entrar, ex.: "fixture-owner-01") */
  username: string | null
  /** condições de contrato (para ADM vem o padrão e não é usado) */
  terms: CreatorTerms
}

export interface RateEntry {
  id: string
  kind: 'pct' | 'fixed'
  value: number
  /** vale a partir desta data até o próximo registro */
  validFrom: string
}

export interface CouponLink {
  id: string
  code: string
  creatorId: string
  validFrom: string
  /** null = ativo. Cada creator tem no máximo UM cupom ativo. */
  validTo: string | null
}

/** Vendas pagas de um conjunto de pedidos. Cancelado, reembolsado e pendente ficam fora. */
export interface Metrics {
  /** soma do total pago pelo cliente */
  revenue: number
  orders: number
  /** revenue / orders (0 se não houver pedidos) */
  ticket: number
  /** receita líquida = produtos − descontos (frete fora) */
  net: number
  /** embaixador: Σ comissão por pedido com o % vigente na data do pedido · influencer: 0 */
  commission: number
}

export interface CreatorSummary {
  profile: Profile
  /** cupom ativo (ou null) */
  coupon: string | null
  /** % vigente hoje (embaixador) */
  currentPct: number | null
  /** fixo vigente hoje (influencer) */
  currentFixed: number | null
  /** métricas do mês pedido em listCreators */
  month: Metrics
}

export interface CreatorDetail {
  profile: Profile
  rates: RateEntry[]
  coupons: CouponLink[]
}

export interface CreatorInput {
  role: CreatorRole
  name: string
  email: string
  handle?: string
  coupon?: string
  /** embaixador (0–100). Padrão 10. */
  pct?: number
  /** influencer (≥ 0) */
  fixed?: number
  /** padrão: hoje. Pagamentos (fixo/comissão) contam a partir deste mês. */
  partnerSince?: string
  /** opcional; se vier, ≥ partnerSince */
  contractEnd?: string
  /** o que não vier usa DEFAULT_TERMS[role] */
  terms?: Partial<CreatorTerms>
  /** true: o creator vê as vendas do cupom de antes da parceria (desde a 1ª venda, ou do fim do dono anterior).
   * A data é calculada no servidor. Não gera pagamento retroativo. */
  couponHistory?: boolean
}

/** Novo ADM recebe as mesmas permissões de quem cria. */
export interface AdminInput {
  name: string
  email: string
}

/** Cadastro feito: o link de primeiro acesso vai para a pessoa (WhatsApp, e-mail…). */
export interface Invite {
  id: string
  /** link de uso único; quem abre define a senha e entra */
  link: string
}

export interface AuditEntry {
  id: string
  at: string
  actorName: string | null
  action: string
  detail: string
}

// ------------------------------------------------------------------- vendas

export interface OrderLine {
  id: number
  /** número visível na Nuvemshop (#51245) */
  number: number
  createdAt: string
  /** data do pedido (Brasília) */
  date: string
  status: OrderStatus
  statusChangedAt: string | null
  coupon: string
  products: number
  discount: number
  shipping: number
  total: number
  /** products − discount */
  net: number
  /** % aplicado (embaixador) ou 0 */
  pct: number
  /** comissão do pedido; 0 se não for pago */
  commission: number
}

export interface SeriesPoint {
  /** "01".."31" (dia) quando o período tem até 62 dias; senão "jan".."dez" (mês) */
  label: string
  value: number
}

export interface SalesReport {
  metrics: Metrics
  series: SeriesPoint[]
  /** mais recentes primeiro, incluindo os que não contam (marcados pelo status) */
  orders: OrderLine[]
  totalOrders: number
}

export interface RankingRow {
  creator: Pick<Profile, 'id' | 'name' | 'role' | 'handle'>
  coupons: string[]
  metrics: Metrics
  /** fixo(s) do período (influencer) ou comissão (embaixador) */
  pay: number
}

export interface Dashboard {
  period: Period
  totals: Metrics
  /** Σ pay do ranking */
  partnershipCost: number
  series: SeriesPoint[]
  ranking: RankingRow[]
}

// ---------------------------------------------------------- cupons da loja

/** Cupom da loja acompanhado pelo portal, com as vendas do período. Só pedidos pagos entram nas somas. */
export interface StoreCoupon {
  code: string
  discountType: 'percentage' | 'absolute' | 'shipping'
  discountValue: number
  /** ainda vale na Nuvemshop */
  activeInStore: boolean
  /** creator com o cupom ativo hoje (null = cupom livre, dá para criar o creator a partir dele) */
  creator: Pick<Profile, 'id' | 'name' | 'role'> | null
  orders: number
  /** valor dos produtos */
  gross: number
  discounts: number
  /** total dos pedidos cancelados ou reembolsados */
  cancelled: number
  /** gross − discounts */
  net: number
  shipping: number
  /** net + shipping */
  total: number
  firstSale: string | null
  lastSale: string | null
}

export type CouponFilter = CreatorRole | 'todos' | 'livres'

export interface CouponSyncResult {
  code: string
  /** ainda vale na Nuvemshop */
  active: boolean
  /** pedidos do cupom encontrados (desde o início do histórico) */
  orders: number
  paid: number
}

// --------------------------------------------------------------- pagamentos

export interface Adjustment {
  orderId: number
  orderNumber: number
  /** AAAA-MM do pedido que mudou */
  orderMonth: string
  /** diferença (negativa = desconto) */
  value: number
  /** ex.: "pedido reembolsado", "venda registrada depois do fechamento" */
  reason: string
}

export interface PaymentRow {
  creatorId: string
  /** AAAA-MM */
  month: string
  /** comissão das vendas do mês (embaixador) ou fixo do mês (influencer) */
  base: number
  adjustments: Adjustment[]
  /** base + Σ ajustes */
  total: number
  /** embaixador: 3º dia útil do mês seguinte (passado ou previsto) · influencer: null */
  closesAt: string | null
  paidAt: string | null
  state: PayState
}

export interface MonthPayments {
  month: string
  closesAt: string
  rows: (PaymentRow & { creator: Pick<Profile, 'id' | 'name' | 'role'> & Pick<CreatorTerms, 'paysCommission' | 'paysFixed'> })[]
}

// --------------------------------------------------------------- calendário

export interface ContentType {
  id: string
  name: string
}

/** Tipo "Post livre": o creator escolhe o formato (padrão do embaixador). */
export const FREE_POST_TYPE = 'livre'

/**
 * Post sem horário. Um dia só = `startsOn` igual a `endsOn`; senão é um período
 * (ex.: enquanto a promoção estiver no ar) em que o creator posta quando quiser.
 * No calendário do ADM, o post de embaixador em período ocupa o período inteiro; clicar num dia mostra quem postou nele.
 */
export interface Post {
  id: string
  title: string
  typeId: string
  /** primeiro dia (AAAA-MM-DD) */
  startsOn: string
  /** último dia, inclusive (AAAA-MM-DD, ≥ startsOn) */
  endsOn: string
  audience: CreatorRole
  description: string
  /** lançado pelo próprio embaixador (post por conta própria): só ele e os gestores veem */
  own: boolean
}

/** Arquivo enviado pelo creator (o arquivo fica no Storage; `path` é o caminho lá). */
export interface DeliveryFile {
  id: string
  path: string
  mime: string
  bytes: number
  createdAt: string
}

export interface Delivery {
  postId: string
  creatorId: string
  creatorName: string
  status: DeliveryStatus
  shownStatus: ShownDeliveryStatus
  /** link do post publicado (quem não passa por aprovação pode comprovar só com ele) */
  link: string | null
  sentAt: string | null
  reviewComment: string | null
  files: DeliveryFile[]
}

/** Limites do que o creator pode enviar. O Storage recusa o resto. */
export const MEDIA = {
  maxBytes: 100 * 1024 * 1024,
  types: ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'video/mp4', 'video/quicktime', 'video/webm'],
} as const

export interface PostWithDeliveries extends Post {
  deliveries: Delivery[]
}

/** Quanto o creator postou num mês e se bateu a cota. */
export interface QuotaStatus {
  /** AAAA-MM */
  month: string
  /** quantos posts por tipo ("story": 4) */
  counts: Record<string, number>
  quotaStories: number
  quotaReels: number
  stories: number
  reels: number
  met: boolean
}

/** Contrato que termina numa data: aparece no calendário do ADM. */
export interface ContractEnd {
  creator: Pick<Profile, 'id' | 'name' | 'role' | 'handle'>
  /** AAAA-MM-DD */
  contractEnd: string
  partnerSince: string
  /** cupom ativo, se tiver */
  coupon: string | null
  active: boolean
}

/** Uma linha do envio de produtos do mês. */
export interface ShipmentRow {
  creator: Pick<Profile, 'id' | 'name' | 'role'>
  rule: CreatorTerms['productRule']
  /** cota do mês anterior (só para quem recebe pela cota) */
  previous: QuotaStatus | null
  /** 1º mês de parceria: produto garantido */
  primeiroMes: boolean
  /** tem direito ao produto neste mês */
  entitled: boolean
  /** null = o ADM ainda não liberou */
  releasedAt: string | null
}

export interface PostInput {
  title: string
  typeId: string
  startsOn: string
  endsOn: string
  audience: CreatorRole
  description: string
  creatorIds: string[]
}

/** Post que o embaixador fez por conta própria (o contrato deixa postar no dia que quiser). */
export interface OwnPostInput {
  /** dia do post (AAAA-MM-DD) */
  day: string
  /** vazio = "Post por conta própria" */
  title: string
  description: string
}

// ---------------------------------------------------------------- contrato

export interface Repository {
  /** "demo" mostra a faixa de demonstração no topo */
  readonly mode: 'demo' | 'supabase'

  // sessão ---------------------------------------------------------------
  getSession(): Promise<Profile | null>
  /** entrar com e-mail (ou nome de usuário) e senha */
  signIn(login: string, password: string): Promise<void>
  /** abre a sessão a partir do link de primeiro acesso (token do link) */
  redeemAccessLink(token: string): Promise<void>
  /** pessoa logada define/troca a própria senha (mínimo 4 caracteres) */
  setPassword(password: string): Promise<void>
  signOut(): Promise<void>
  onSessionChange(cb: (profile: Profile | null) => void): () => void
  /** só no modo demo: entrar direto como uma pessoa */
  demoPeople?(): Promise<Profile[]>
  demoLogin?(id: string): Promise<void>
  demoReset?(): Promise<void>

  // ADM · painel ---------------------------------------------------------
  getDashboard(period: Period, audience: CreatorRole | 'todos'): Promise<Dashboard>
  /** linhas para a planilha .xlsx do painel */
  exportOrders(period: Period, audience: CreatorRole | 'todos'): Promise<(OrderLine & { creatorName: string })[]>

  // ADM · pessoas --------------------------------------------------------
  listCreators(role: CreatorRole, month: string): Promise<CreatorSummary[]>
  getCreator(id: string): Promise<CreatorDetail>
  inviteCreator(input: CreatorInput): Promise<Invite>
  inviteAdmin(input: AdminInput): Promise<Invite>
  /** novo link de acesso (primeiro acesso ou senha esquecida); o anterior deixa de valer */
  accessLink(userId: string): Promise<string>
  /** só o dono: apaga a pessoa (e os dados ligados a ela). O dono não pode ser removido. */
  removeUser(userId: string): Promise<void>
  setActive(id: string, active: boolean): Promise<void>
  setPermissions(id: string, permissions: Permission[]): Promise<void>
  /** mesmo validFrom de um registro existente = substitui o valor */
  /** muda as condições de contrato de um creator (só o que vier no objeto) */
  setTerms(creatorId: string, terms: Partial<CreatorTerms>): Promise<void>
  addRate(creatorId: string, kind: 'pct' | 'fixed', value: number, validFrom: string): Promise<void>
  linkCoupon(creatorId: string, code: string, validFrom: string): Promise<void>
  endCoupon(linkId: string, validTo: string): Promise<void>
  listAdmins(): Promise<Profile[]>
  listAudit(limit?: number): Promise<AuditEntry[]>

  // vendas (ADM vê qualquer creator; creator só a si mesmo) ---------------
  getSales(creatorId: string, period: Period, opts?: { limit?: number; offset?: number }): Promise<SalesReport>

  // cupons da loja (ADM) ----------------------------------------------------
  listStoreCoupons(period: Period, filter: CouponFilter): Promise<StoreCoupon[]>
  /** ADM: confere o cupom na Nuvemshop, coloca na lista e traz as vendas desde o início do histórico.
   * Demora (minutos): `onProgress` recebe partes feitas / total. Rodar de novo só atualiza. */
  syncStoreCoupon(code: string, onProgress?: (done: number, total: number) => void): Promise<CouponSyncResult>

  // pagamentos ------------------------------------------------------------
  getMonthPayments(month: string): Promise<MonthPayments>
  getPaymentHistory(creatorId: string): Promise<PaymentRow[]>
  /** embaixador: só mês já fechado · influencer: qualquer mês */
  markPaid(creatorId: string, month: string): Promise<void>

  // calendário ------------------------------------------------------------
  listContentTypes(): Promise<ContentType[]>
  /** ADM: posts cujo período toca o mês (AAAA-MM), para o público */
  listPosts(month: string, audience: CreatorRole): Promise<PostWithDeliveries[]>
  /** ADM: contratos que terminam no mês (AAAA-MM), para programar renovação */
  listContractEnds(month: string): Promise<ContractEnd[]>
  createPost(input: PostInput): Promise<string>
  /** ADM muda um post já programado: título, tipo, datas, descrição e quem participa.
   * Creator novo entra com a entrega pendente; só sai quem ainda não enviou nada. O público do post não muda. */
  updatePost(id: string, input: PostInput): Promise<void>
  deletePost(id: string): Promise<void>
  /** creator logado: suas entregas com o post */
  myDeliveries(): Promise<{ post: Post; delivery: Delivery }[]>
  /** creator manda o conteúdo: vai para aprovação, ou já fica publicado se ele não passa por aprovação.
   * `typeId` só é exigido quando o post é "livre" (o creator diz o que postou).
   * Quem passa por aprovação manda pelo menos um arquivo (o link vem depois, em `markPublished`).
   * Quem não passa comprova com arquivo OU `link`: pelo menos um dos dois (pode mandar os dois). */
  submitDelivery(postId: string, files: File[], typeId?: string, link?: string): Promise<DeliveryStatus>
  /** embaixador lança um post que fez por conta própria e já manda o conteúdo (mesmas regras de `submitDelivery`) */
  launchOwnPost(input: OwnPostInput, files: File[], typeId: string, link?: string): Promise<DeliveryStatus>
  /** ADM aprova ou devolve (devolver exige comentário) */
  reviewDelivery(postId: string, creatorId: string, ok: boolean, comment?: string): Promise<void>
  /** creator avisa que publicou (link opcional), depois de aprovado */
  markPublished(postId: string, link?: string): Promise<void>
  /** endereço temporário para ver/baixar um arquivo enviado */
  mediaUrl(path: string): Promise<string>

  // produtos ---------------------------------------------------------------
  /** cota de conteúdo de um creator num mês (AAAA-MM) */
  getQuota(creatorId: string, month: string): Promise<QuotaStatus>
  /** ADM: quem recebe produto no mês e quem já foi liberado */
  listShipments(month: string): Promise<ShipmentRow[]>
  setShipment(creatorId: string, month: string, released: boolean): Promise<void>
}
