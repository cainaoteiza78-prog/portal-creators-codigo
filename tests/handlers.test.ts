import test from 'node:test'
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { handleOrderWebhook,handleDaily,handleInvite,type InviteDeps,type DailyDeps } from '../api/_lib/handlers'
import type { NsOrder } from '../api/_lib/nuvemshop'
import { GET } from '../api/cron/diario'
import { POST } from '../api/nuvemshop/pedidos'
import { POST as inviteRoute } from '../api/admin/convidar'

const sample:NsOrder={ id:1,number:1,created_at:'2026-08-31T12:00:00Z',payment_status:'paid',subtotal:'100',discount:'0',total:'106',shipping_cost_customer:'6',coupon:[{ code:'A10' }] }
const webhook=(event='order/paid',signature=true,store_id='3804568') => {
  const raw=JSON.stringify({ id:1,event,store_id })
  return new Request('https://portal.test',{ method:'POST',body:raw,headers:{ 'x-linkedstore-hmac-sha256':signature ? createHmac('sha256','dummy').update(raw).digest('hex') : 'bad' } })
}
test('webhook: autenticação, evento, cupom, API e reenvio',async () => {
  let fetched=0,saved=0
  const deps={ secret:'dummy',storeId:'3804568',fetchOrder:async () => { fetched++;return sample },saveOrders:async () => ++saved }
  assert.equal((await handleOrderWebhook(webhook('order/paid',false),deps)).status,401)
  assert.equal((await handleOrderWebhook(webhook('customer/created'),deps)).status,200)
  assert.equal(fetched,0)
  assert.equal((await handleOrderWebhook(webhook('order/paid',true,'wrong'),deps)).status,403)
  assert.equal((await handleOrderWebhook(webhook(),{ ...deps,fetchOrder:async () => ({ ...sample,coupon:[] }) })).status,200)
  assert.equal(saved,0)
  assert.equal((await handleOrderWebhook(webhook(),{ ...deps,fetchOrder:async () => { throw new Error('falha simulada') } })).status,500)
  assert.equal((await handleOrderWebhook(webhook(),deps)).status,200)
  assert.equal(saved,1)
})
test('diário: conciliação precisa ter sucesso completo antes de fechar',async () => {
  const steps:string[]=[]
  const deps:DailyDeps={ cronSecret:'dummy',now:() => new Date('2026-09-03T02:00:00Z'),
    listOrdersUpdatedSince:async iso => { assert.equal(iso,'2026-08-24T02:00:00.000Z');steps.push('fetch');return [sample,{ ...sample,coupon:[] }] },
    saveOrders:async rows => { assert.equal(rows.length,1);steps.push('save');return 1 },
    runClosings:async today => { assert.equal(today,'2026-09-02');steps.push('close');return 0 },saveState:async () => {} }
  const request=() => new Request('https://portal.test',{ headers:{ Authorization:'Bearer dummy' } })
  assert.equal((await handleDaily(new Request('https://portal.test'),deps)).status,401)
  assert.equal((await handleDaily(request(),deps)).status,200)
  assert.deepEqual(steps,['fetch','save','close']); steps.length=0
  assert.equal((await handleDaily(request(),{ ...deps,listOrdersUpdatedSince:async () => { throw new Error('API indisponível') } })).status,500)
  assert.equal(steps.includes('close'),false)
  assert.equal((await handleDaily(request(),{ ...deps,listOrdersUpdatedSince:async () => [{ ...sample,created_at:'inválida' }] })).status,500)
  assert.equal(steps.includes('close'),false)
  assert.equal((await handleDaily(request(),{ ...deps,saveOrders:async () => { throw new Error('banco indisponível') } })).status,500)
  assert.equal(steps.includes('close'),false)
})
test('rotas rejeitam chamadas não autenticadas sem precisar de banco ou token da loja',async () => {
  assert.equal((await GET(new Request('https://portal.test'))).status,401)
  assert.equal((await POST(new Request('https://portal.test',{ method:'POST',body:'{}' }))).status,401)
  assert.equal((await inviteRoute(new Request('https://portal.test',{ method:'POST',body:'{}' }))).status,403)
})
test('convites: permissões, validação, gravação e rollback em cada etapa',async () => {
  const calls:string[]=[]
  const profiles:{ permissions:string[]; contract_end:string|null }[]=[]
  const coupons:{ valid_from:string }[]=[]
  const deps:InviteDeps={ today:() => '2026-09-15',getCaller:async () => ({ id:'admin',role:'adm',active:true,permissions:['gerir_admins','gerir_creators'] }),
    inviteUser:async () => { calls.push('invite');return 'new-user' },deleteUser:async () => { calls.push('delete') },
    magicToken:async () => { calls.push('link');return 'tok' },linkUrl:t => `https://portal.test/#/primeiro-acesso?t=${t}`,
    insertProfile:async p => { calls.push('profile');profiles.push(p) },insertRate:async () => { calls.push('rate') },
    insertCoupon:async c => { calls.push('coupon');coupons.push(c) },couponHistoryStart:async () => '2025-03-10',audit:async () => { calls.push('audit') } }
  const request=(body:unknown) => new Request('https://portal.test',{ method:'POST',headers:{ Authorization:'Bearer dummy','content-type':'application/json' },body:JSON.stringify(body) })
  const input={ role:'embaixador',name:'Creator',email:'creator@example.test',coupon:'A10' }
  assert.equal((await handleInvite(request(input),{ ...deps,getCaller:async () => null })).status,403)
  assert.equal((await handleInvite(request(input),{ ...deps,getCaller:async () => ({ id:'x',role:'adm',active:true,permissions:[] }) })).status,403)
  // novo ADM herda as permissões de quem cria; o que vier no corpo é ignorado
  const adm=await handleInvite(request({ ...input,coupon:undefined,role:'adm',permissions:['pagamentos'] }),deps)
  assert.equal(adm.status,201)
  assert.deepEqual(profiles.at(-1)?.permissions,['gerir_admins','gerir_creators'])
  calls.length=0
  assert.equal((await handleInvite(request({ ...input,partnerSince:'2026-02-31' }),deps)).status,400)
  assert.equal((await handleInvite(request({ ...input,partnerSince:'2026-09-01' }),deps)).status,201)
  assert.equal(coupons.at(-1)?.valid_from,'2026-09-01')
  assert.equal((await handleInvite(request({ ...input,partnerSince:'2026-09-01',couponHistory:true }),deps)).status,201)
  assert.equal(coupons.at(-1)?.valid_from,'2025-03-10')
  assert.equal((await handleInvite(request({ ...input,partnerSince:'2026-09-01',couponHistory:true }),{ ...deps,couponHistoryStart:async () => '2026-09-05' })).status,201)
  assert.equal(coupons.at(-1)?.valid_from,'2026-09-01')
  // fim do contrato: opcional, data válida e não antes do início
  assert.equal(profiles.at(-1)?.contract_end,null)
  assert.equal((await handleInvite(request({ ...input,partnerSince:'2026-09-01',contractEnd:'2026-02-31' }),deps)).status,400)
  assert.equal((await handleInvite(request({ ...input,partnerSince:'2026-09-01',contractEnd:'2026-08-31' }),deps)).status,400)
  assert.equal((await handleInvite(request({ ...input,partnerSince:'2026-09-01',contractEnd:'2027-08-31' }),deps)).status,201)
  assert.equal(profiles.at(-1)?.contract_end,'2027-08-31')
  calls.length=0
  assert.equal((await handleInvite(request(null),deps)).status,400)
  const created=await handleInvite(request(input),deps)
  assert.equal(created.status,201)
  assert.equal((await created.json()).link,'https://portal.test/#/primeiro-acesso?t=tok')
  assert.deepEqual(calls,['invite','profile','rate','coupon','link','audit'])
  for (const step of ['insertProfile','insertRate','insertCoupon','magicToken','audit'] as const) {
    calls.length=0
    assert.equal((await handleInvite(request(input),{ ...deps,[step]:async () => { throw new Error('falha simulada') } })).status,409)
    assert.equal(calls.at(-1),'delete')
  }
  assert.equal((await handleInvite(request(input),{ ...deps,insertProfile:async () => { throw new Error('falha') },deleteUser:async () => { throw new Error('falha rollback') } })).status,500)
})
