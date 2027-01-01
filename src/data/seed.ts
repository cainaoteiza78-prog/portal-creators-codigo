import { addDays, addMonths, round2, THIS_MONTH, TODAY } from './calc'
import { closingDate, runClosings } from './closing'
import type { DB, Order } from './types'

// Dados de DEMONSTRAÇÃO. Pessoas, cupons e pedidos são fictícios.

// mulberry32: pseudo-aleatório determinístico (mesma demo em qualquer navegador)
function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const COUPON_WEIGHT: Record<string, number> = {
  DEMO_CREATOR_COUPON_01_10: 5,
  DEMO_CREATOR_COUPON_02_10: 3,
  DEMO_CREATOR_COUPON_03_10: 4,
  DEMO_CREATOR_COUPON_04_15: 2,
  DEMO_CREATOR_COUPON_05_10: 3,
}

function makeOrders(): Order[] {
  const r = rng(51245)
  const orders: Order[] = []
  let id = 900000002
  const start = new Date('2026-03-01T09:00:00')
  const end = new Date(TODAY+'T20:00:00')
  const bag = Object.entries(COUPON_WEIGHT).flatMap(([c, w]) => Array(w).fill(c) as string[])
  for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
    const n = 2 + Math.floor(r() * 5)
    for (let i = 0; i < n; i++) {
      const hour = 8 + Math.floor(r() * 15)
      const min = Math.floor(r() * 60)
      const date = `${d.toISOString().slice(0, 10)}T${String(hour).padStart(2, '0')}:${String(min).padStart(2, '0')}`
      const coupon = r() < 0.72 ? bag[Math.floor(r() * bag.length)] : null
      const products = round2(89 + r() * 320)
      const discount = round2(coupon ? products * (coupon.endsWith('15') ? 0.15 : 0.1) * (r() < 0.3 ? 0.7 : 1) : r() < 0.2 ? products * 0.05 : 0)
      const shipping = [0, 0, 6, 12.9, 18.5][Math.floor(r() * 5)]
      const roll = r()
      const status = roll < 0.93 ? 'pago' : roll < 0.97 ? 'cancelado' : 'reembolsado'
      orders.push({
        id: id++,
        date,
        status,
        statusAt: status === 'pago' ? undefined : `${addDays(date, 1 + (Math.floor(roll * 1000) % 5))}T10:00`,
        coupon,
        products,
        discount,
        shipping,
        total: round2(products - discount + shipping),
      })
    }
  }
  // cupons da loja ainda sem creator (dá para criar o creator a partir deles)
  for (const o of orders) if (!o.coupon && o.id % 4 === 0) o.coupon = o.id % 3 === 0 ? 'DEMO_CREATOR_COUPON_07_10' : 'DEMO_CREATOR_COUPON_06_10'
  // reembolso DEPOIS do fechamento de agosto: vira ajuste no fechamento seguinte
  const late = orders.find((o) => o.coupon === 'DEMO_CREATOR_COUPON_03_10' && o.status === 'pago' && o.date.startsWith('2026-08-2'))
  if (late) {
    late.status = 'reembolsado'
    late.statusAt = '2026-09-10T15:00'
  }
  const firstCoupon = Object.keys(COUPON_WEIGHT)[0] ?? null
  orders.push({id:id++,date: TODAY+"T12:00",status:"pago",coupon:firstCoupon,products:125,discount:10,shipping:0,total:115})
  return orders
}

export function seedDB(): DB {
  const base: DB = {
    closures: [],
    fixedPayments: [],
    users: [
      {
        id: 'DEMO_USER_01',
        name: 'Administrador fictício',
        email: 'creator-01@example.invalid',
        role: 'adm',
        active: true,
        permissions: ['gerir_admins', 'gerir_creators', 'calendario', 'relatorios', 'pagamentos'],
        createdAt: '2026-09-01',
        owner: true,
      },
      {
        id: 'DEMO_USER_02',
        name: 'Criador fictício 02',
        handle: '@demo_creator_02',
        email: 'creator-02@example.invalid',
        role: 'influencer',
        active: true,
        fixed: [{ from: '2026-03-01', value: 1000 }],
        createdAt: '2026-03-01',
      },
      {
        id: 'DEMO_USER_03',
        name: 'Criador fictício 03',
        handle: '@demo_creator_03',
        email: 'creator-03@example.invalid',
        role: 'influencer',
        active: true,
        fixed: [
          { from: '2026-03-01', value: 600 },
          { from: '2026-08-01', value: 800 },
        ],
        createdAt: '2026-03-01',
      },
      {
        id: 'DEMO_USER_04',
        name: 'Criador fictício 04',
        handle: '@demo_creator_04',
        email: 'creator-04@example.invalid',
        role: 'embaixador',
        active: true,
        pct: [{ from: '2026-03-01', value: 10 }],
        createdAt: '2026-03-01',
      },
      {
        id: 'DEMO_USER_05',
        name: 'Criador fictício 05',
        handle: '@demo_creator_05',
        email: 'creator-05@example.invalid',
        role: 'embaixador',
        active: true,
        pct: [
          { from: '2026-03-01', value: 10 },
          { from: '2026-08-01', value: 12 },
        ],
        createdAt: '2026-03-01',
      },
      {
        id: 'DEMO_USER_06',
        name: 'Criador fictício 06',
        handle: '@demo_creator_06',
        email: 'creator-06@example.invalid',
        role: 'embaixador',
        active: true,
        pct: [{ from: '2026-03-01', value: 10 }],
        createdAt: '2026-03-01',
      },
    ],
    coupons: [
      { id: 'DEMO_COUPON_ID_01', code: 'DEMO_CREATOR_COUPON_01_10', creatorId: 'DEMO_USER_02', from: '2026-03-01', to: null },
      { id: 'DEMO_COUPON_ID_02', code: 'DEMO_CREATOR_COUPON_02_10', creatorId: 'DEMO_USER_03', from: '2026-03-01', to: null },
      { id: 'DEMO_COUPON_ID_03', code: 'DEMO_CREATOR_COUPON_03_10', creatorId: 'DEMO_USER_04', from: '2026-03-01', to: null },
      { id: 'DEMO_COUPON_ID_04', code: 'DEMO_CREATOR_COUPON_04_15', creatorId: 'DEMO_USER_05', from: '2026-03-01', to: null },
      { id: 'DEMO_COUPON_ID_05', code: 'DEMO_CREATOR_COUPON_05_10', creatorId: 'DEMO_USER_06', from: '2026-03-01', to: null },
    ],
    contentTypes: [
      { id: 'DEMO_TYPE_01', name: 'Post livre' },
      { id: 'DEMO_TYPE_02', name: 'Story' },
      { id: 'DEMO_TYPE_03', name: 'Reels' },
      { id: 'DEMO_TYPE_04', name: 'Feed' },
      { id: 'DEMO_TYPE_05', name: 'TikTok' },
    ],
    posts: [
      {
        id: 'DEMO_POST_01',
        title: 'Demonstração de apresentação de produto',
        typeId: 'DEMO_TYPE_02',
        startsOn: '2026-09-08',
        endsOn: '2026-09-10',
        audience: 'influencer',
        description:
          'Apresentar um item fictício e destacar suas características em vídeo.',
        creatorIds: ['DEMO_USER_02', 'DEMO_USER_03'],
        createdBy: 'DEMO_USER_01',
      },
      {
        id: 'DEMO_POST_02',
        title: 'Demonstração de vídeo tutorial',
        typeId: 'DEMO_TYPE_03',
        startsOn: '2026-09-18',
        endsOn: '2026-09-18',
        audience: 'influencer',
        description: 'Explicar em etapas como utilizar um produto de exemplo.',
        creatorIds: ['DEMO_USER_02'],
        createdBy: 'DEMO_USER_01',
      },
      {
        id: 'DEMO_POST_03',
        title: 'Demonstração de campanha temática',
        typeId: 'DEMO_TYPE_01',
        startsOn: '2026-09-15',
        endsOn: '2026-09-15',
        audience: 'embaixador',
        description: 'Criar conteúdo temático sobre um catálogo inteiramente fictício.',
        creatorIds: ['DEMO_USER_04', 'DEMO_USER_05', 'DEMO_USER_06'],
        createdBy: 'DEMO_USER_01',
      },
      {
        id: 'DEMO_POST_04',
        title: 'Demonstração de conteúdo comparativo',
        typeId: 'DEMO_TYPE_01',
        startsOn: '2026-09-24',
        endsOn: '2026-09-24',
        audience: 'embaixador',
        description: 'Comparar duas opções ilustrativas sem marcas reais.',
        creatorIds: ['DEMO_USER_04', 'DEMO_USER_06'],
        createdBy: 'DEMO_USER_01',
      },
      {
        id: 'DEMO_POST_05',
        title: 'Demonstração de avaliação de produto',
        typeId: 'DEMO_TYPE_02',
        startsOn: '2026-09-01',
        endsOn: '2026-09-05',
        audience: 'influencer',
        description: 'Registrar uma avaliação fictícia e enviar o link demonstrativo.',
        creatorIds: ['DEMO_USER_02', 'DEMO_USER_03'],
        createdBy: 'DEMO_USER_01',
      },
    ],
    deliveries: [
      { postId: 'DEMO_POST_01', creatorId: 'DEMO_USER_02', status: 'aprovado', link: 'https://example.invalid/demo', sentAt: '2026-09-09T19:20' },
      { postId: 'DEMO_POST_01', creatorId: 'DEMO_USER_03', status: 'pendente' },
      { postId: 'DEMO_POST_02', creatorId: 'DEMO_USER_02', status: 'pendente' },
      { postId: 'DEMO_POST_03', creatorId: 'DEMO_USER_04', status: 'enviado', link: 'https://example.invalid/demo', sentAt: '2026-09-15T18:05' },
      { postId: 'DEMO_POST_03', creatorId: 'DEMO_USER_05', status: 'pendente' },
      { postId: 'DEMO_POST_03', creatorId: 'DEMO_USER_06', status: 'pendente' },
      { postId: 'DEMO_POST_04', creatorId: 'DEMO_USER_04', status: 'pendente' },
      { postId: 'DEMO_POST_04', creatorId: 'DEMO_USER_06', status: 'pendente' },
      { postId: 'DEMO_POST_05', creatorId: 'DEMO_USER_02', status: 'aprovado', link: 'https://example.invalid/demo', sentAt: '2026-09-03T20:40' },
      { postId: 'DEMO_POST_05', creatorId: 'DEMO_USER_03', status: 'enviado', link: 'https://example.invalid/demo', sentAt: '2026-09-04T09:10' },
    ],
    orders: makeOrders(),
    storeCoupons: [
      { code: 'DEMO_CREATOR_COUPON_01_10', type: 'percentage', value: 10, active: true },
      { code: 'DEMO_CREATOR_COUPON_02_10', type: 'percentage', value: 10, active: true },
      { code: 'DEMO_CREATOR_COUPON_03_10', type: 'percentage', value: 10, active: true },
      { code: 'DEMO_CREATOR_COUPON_04_15', type: 'percentage', value: 15, active: true },
      { code: 'DEMO_CREATOR_COUPON_05_10', type: 'percentage', value: 10, active: true },
      { code: 'DEMO_CREATOR_COUPON_06_10', type: 'percentage', value: 7, active: true },
      { code: 'DEMO_CREATOR_COUPON_07_10', type: 'percentage', value: 7, active: true },
      { code: 'DEMO_CREATOR_COUPON_08_10', type: 'percentage', value: 5, active: true },
    ],
    audit: [
      { id: 'DEMO_AUDIT_01', at: '2026-09-01T10:00', actorId: 'DEMO_USER_01', action: 'Sistema criado', detail: 'Registro inicial fictício da demonstração' },
    ],
  }

  // meses anteriores ao último já pagos; o último fechado fica "a receber"
  const lastMonth = addMonths(THIS_MONTH, -1)
  const db = runClosings(base)
  db.closures = db.closures.map((c) => (c.month < lastMonth ? { ...c, paidAt: addDays(c.closedAt, 2) } : c))
  for (const u of db.users.filter((x) => x.role === 'influencer')) {
    for (let m = u.createdAt.slice(0, 7); m < lastMonth; m = addMonths(m, 1)) {
      db.fixedPayments.push({ creatorId: u.id, month: m, value: [...(u.fixed ?? [])].reverse().find((f) => f.from <= `${m}-31`)?.value ?? 0, paidAt: closingDate(m) })
    }
  }
  return db
}
