import test from 'node:test'
import assert from 'node:assert/strict'
import { handleCouponSync, syncWindows, type CouponSyncDeps } from '../api/_lib/coupon-sync'
import type { NsOrder } from '../api/_lib/nuvemshop'
import type { Caller } from '../api/_lib/handlers'

const post = (body: unknown, jwt = 'adm') =>
  new Request('https://portal.test', { method: 'POST', headers: { 'content-type': 'application/json', Authorization: `Bearer ${jwt}` }, body: JSON.stringify(body) })

const pedido = (id: number, code: string | null, payment = 'paid'): NsOrder => ({
  id,
  number: 60000 + id,
  created_at: '2026-06-02T15:00:00+0000',
  payment_status: payment,
  subtotal: '100',
  discount: '5',
  total: '107',
  shipping_cost_customer: '12',
  coupon: code ? [{ code }] : [],
})

test('janelas semanais desde o início do histórico, sem passar de hoje', () => {
  const w = syncWindows('2026-05-16')
  assert.deepEqual(w, [
    { from: '2026-05-01', to: '2026-05-07' },
    { from: '2026-05-08', to: '2026-05-14' },
    { from: '2026-05-15', to: '2026-05-16' },
  ])
  assert.equal(syncWindows('2026-09-17').at(-1)?.to, '2026-09-17')
})

test('sincronizar cupom: só ADM com permissão, confere na loja e grava só os pedidos do cupom', async () => {
  const callers: Record<string, Caller> = {
    adm: { id: 'a', role: 'adm', active: true, permissions: ['gerir_creators'] },
    semperm: { id: 'b', role: 'adm', active: true, permissions: ['calendario'] },
    dono: { id: 'c', role: 'adm', active: true, permissions: [], isOwner: true },
    creator: { id: 'd', role: 'embaixador', active: true, permissions: [] },
  }
  const salvos: { code: string; active: boolean }[] = []
  const gravados: string[] = []
  const tracked = new Set<string>()
  const deps: CouponSyncDeps = {
    today: () => '2026-06-10',
    getCaller: async (jwt) => callers[jwt] ?? null,
    findCoupon: async (code) =>
      code === 'NOVO5' ? { id: 9, code: 'novo5', type: 'percentage', value: '5.00', valid: true } : code === 'VELHO5' ? { id: 8, code: 'VELHO5', type: 'percentage', value: '5', valid: true, end_date: '2026-06-01' } : null,
    saveCoupon: async (c) => {
      salvos.push(c)
      tracked.add(c.code)
    },
    isTracked: async (code) => tracked.has(code),
    listOrders: async () => [pedido(1, 'novo5'), pedido(2, 'OUTRO'), pedido(3, null), pedido(4, 'NOVO5', 'pending')],
    saveOrders: async (rows) => {
      gravados.push(...rows.map((r) => `${r.id}:${r.status}`))
      return rows.length
    },
    audit: async () => {},
  }

  assert.equal((await handleCouponSync(post({ code: 'NOVO5', step: 'start' }, 'creator'), deps)).status, 403)
  assert.equal((await handleCouponSync(post({ code: 'NOVO5', step: 'start' }, 'semperm'), deps)).status, 403)
  assert.equal((await handleCouponSync(post({ code: 'NOVO5', step: 'start' }, 'ninguem'), deps)).status, 403)
  assert.equal((await handleCouponSync(post({ code: 'a b', step: 'start' }), deps)).status, 400)
  assert.equal((await handleCouponSync(post({ code: 'NAOEXISTE', step: 'start' }), deps)).status, 404)
  // janela antes de adicionar o cupom
  assert.equal((await handleCouponSync(post({ code: 'NOVO5', step: 'window', from: '2026-06-01', to: '2026-06-07' }), deps)).status, 409)

  const start = await handleCouponSync(post({ code: ' novo5 ', step: 'start' }), deps)
  assert.equal(start.status, 200)
  const s = (await start.json()) as { code: string; windows: unknown[] }
  assert.equal(s.code, 'NOVO5')
  assert.equal(s.windows.length, 6)
  assert.deepEqual(salvos[0], { ...salvos[0], code: 'NOVO5', nuvemshop_id: 9, discount_type: 'percentage', discount_value: 5, active: true })
  assert.equal((await handleCouponSync(post({ code: 'VELHO5', step: 'start' }, 'dono'), deps)).status, 200)
  assert.equal(salvos.at(-1)?.active, false)

  const w = await handleCouponSync(post({ code: 'NOVO5', step: 'window', from: '2026-06-01', to: '2026-06-07' }), deps)
  assert.deepEqual(await w.json(), { ok: true, read: 4, matched: 2, paid: 1, saved: 2, invalid: 0 })
  assert.deepEqual(gravados, ['1:pago', '4:pendente'])

  for (const bad of [
    { from: '2026-04-20', to: '2026-04-26' },
    { from: '2026-06-08', to: '2026-06-11' },
    { from: '2026-06-07', to: '2026-06-01' },
    { from: '2026-05-01', to: '2026-06-09' },
    { from: '2026-02-31', to: '2026-03-01' },
  ]) {
    assert.equal((await handleCouponSync(post({ code: 'NOVO5', step: 'window', ...bad }), deps)).status, 400, JSON.stringify(bad))
  }
  assert.equal((await handleCouponSync(post({ code: 'NOVO5', step: 'x' }), deps)).status, 400)
})
