import test from 'node:test'
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { mapOrder,mapStatus,verifyHmac,listOrders,fetchOrder,ORDER_FIELDS,type NsOrder } from '../api/_lib/nuvemshop'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

export const sample: NsOrder={ id:51245,number:51245,created_at:'2026-09-01T02:30:00+0000',updated_at:'2026-09-01T12:00:00+0000',
  status:'open',payment_status:'paid',subtotal:'180.70',discount:'12.65',shipping_cost_customer:'6.00',total:'174.05',coupon:[{ code:"fixture-owner-0110" }] }

test('mapOrder preserva valores, Brasília, status e não inclui dados de cliente',() => {
  const row=mapOrder({ ...sample,customer:{ email:'cliente@example.test' } } as NsOrder)
  assert.equal(row.order_date,'2026-08-31'); assert.equal(row.coupon,"FIXTURE-OWNER-0110")
  assert.equal(row.products,180.70); assert.equal(row.discount,12.65)
  assert.equal(row.total,174.05); assert.equal(row.shipping,6)
  assert.equal(Math.round((row.products-row.discount)*100)/100,168.05)
  const net=Math.round((row.products-row.discount)*100)/100
  assert.equal(Math.round(net*10)/100,16.81)
  assert.equal('customer' in row,false)
  assert.deepEqual(Object.keys(row).sort(),['id','number','created_at','order_date','status','status_changed_at','coupon','products','discount','shipping','total','source_updated_at'].sort())
  assert.equal(mapStatus({ status:'cancelled',payment_status:'paid' }),'cancelado')
  assert.equal(mapStatus({ payment_status:'refunded' }),'reembolsado')
  assert.equal(mapStatus({ payment_status:'voided' }),'cancelado')
  assert.equal(mapStatus({ payment_status:'pending' }),'pendente')
  assert.equal(mapOrder({ ...sample,coupon:[] }).coupon,null)
  assert.throws(() => mapOrder({ ...sample,total:'NaN' }))
  assert.throws(() => mapOrder({ ...sample,created_at:'inválida' }))
  // A regra é subtotal-desconto; o total nunca substitui o desconto informado.
  assert.equal(mapOrder({ ...sample,discount:'10.00' }).discount,10)
})
test('HMAC valida o corpo cru e rejeita assinatura ausente ou alterada',() => {
  const raw='{"id":1}'; const sig=createHmac('sha256','secret').update(raw).digest('hex')
  assert.equal(verifyHmac(raw,sig,'secret'),true)
  assert.equal(verifyHmac(`${raw} `,sig,'secret'),false)
  assert.equal(verifyHmac(raw,null,'secret'),false)
  assert.equal(verifyHmac(raw,'x','secret'),false)
})
test('cliente usa Authentication, fields e páginas de 50 em paralelo; 404 encerra',async () => {
  const calls:number[]=[]
  const fake:typeof fetch=async (input,init) => {
    const url=new URL(String(input)); const page=Number(url.searchParams.get('page')); calls.push(page)
    assert.equal((init?.headers as Record<string,string>).Authentication,'bearer dummy')
    assert.equal(url.searchParams.get('fields'),ORDER_FIELDS)
    assert.equal(url.searchParams.get('per_page'),'50')
    assert.equal(url.searchParams.get('updated_at_min'),'2026-09-01')
    return page===1 ? Response.json(Array.from({ length:50 },(_,i) => ({ ...sample,id:i+1 }))) : new Response('',{ status:404 })
  }
  assert.equal((await listOrders({ storeId:'3804568',token:'dummy' },{ updated_at_min:'2026-09-01' },fake)).length,50)
  assert.deepEqual(calls,[1,2,3,4])
  await assert.rejects(listOrders({ storeId:'3804568',token:'dummy' },{},async () => new Response('private',{ status:403 })),/HTTP 403/)
  assert.equal(await fetchOrder({ storeId:'3804568',token:'dummy' },1,async () => new Response('',{ status:404 })),null)
})
test('comando carga --seco funciona sem variáveis do banco e sem rede real',async () => {
  const { stdout }=await promisify(execFile)(process.execPath,['--import','tsx','--import','./tests/ns-fixture.ts',
    'scripts/carga-historico.ts','--desde=2026-08','--ate=2026-08','--seco'],{
    env:{ ...process.env,NUVEMSHOP_STORE_ID:'3804568',NUVEMSHOP_ACCESS_TOKEN:'dummy',SUPABASE_URL:'',VITE_SUPABASE_URL:'',SUPABASE_SERVICE_ROLE_KEY:'',DATABASE_URL:'' },
  })
  assert.match(stdout,/1 com cupom/)
  assert.match(stdout,/faturamento R\$ 174.05/)
  assert.match(stdout,/líquida R\$ 168.05/)
})
