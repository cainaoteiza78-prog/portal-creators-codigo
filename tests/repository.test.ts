import test from 'node:test'
import assert from 'node:assert/strict'
import { createClient } from '@supabase/supabase-js'
import { createSupabaseRepository,shownStatus } from '../src/data/supabase-repo'
import { friendlyDbError } from '../src/data/supabase'
import { RuleError,type Repository } from '../src/data/contract'

test('contrato completo e adaptador: RPCs, mapeamento, convites JWT e login sem cadastro',async () => {
  const id='00000000-0000-0000-0000-000000000002'
  const p={ id,name:'Creator',email:'creator@example.test',role:'embaixador',active:true,handle:'@creator',permissions:[],partner_since:'2026-08-01',created_at:'2026-08-01T12:00:00Z',is_owner:false,password_set:true,username:null }
  const calls:{ path:string;body:Record<string,unknown>;authorization:string|null }[]=[]
  let token=''
  let fail=false
  const fake:typeof fetch=async (input,init) => {
    const request=new Request(typeof input==='string' && input.startsWith('/') ? `https://offline.test${input}` : input,init)
    const path=new URL(request.url).pathname
    const body=request.method==='GET' ? {} : JSON.parse(await request.text() || '{}')
    calls.push({ path,body,authorization:request.headers.get('Authorization') })
    if (path==='/auth/v1/user') return Response.json({ id,email:p.email,aud:'authenticated' })
    if (path.startsWith('/auth/')) return Response.json({})
    if (path==='/api/admin/convidar') return Response.json({ ok:true,id:'new-id',link:'https://portal.test/#/primeiro-acesso?t=x' },{ status:201 })
    if (path==='/api/admin/link') return Response.json({ ok:true,link:'https://portal.test/#/primeiro-acesso?t=y' })
    if (path==='/api/admin/remover' || path==='/api/auth/senha') return Response.json({ ok:true })
    if (path==='/api/auth/entrar') return body.password==='1234' ? Response.json({ ok:true,access_token:token,refresh_token:'dummy' }) : Response.json({ ok:false,error:'Usuário ou senha incorretos' },{ status:401 })
    if (fail) return Response.json({ code:'P0001',message:'Não dá para desativar o último ADM' },{ status:400 })
    if (path.endsWith('/rpc/list_creators')) return Response.json([{ profile:p,coupon:'A10',currentPct:10,currentFixed:null,month:{ revenue:0,orders:0,ticket:0,net:0,commission:0 } }])
    if (path.endsWith('/rpc/export_orders')) return Response.json([])
    if (path.endsWith('/rpc/create_post')) return Response.json('post-id')
    if (path.endsWith('/profiles')) return Response.json(new URL(request.url).searchParams.get('role')==='eq.adm' ? [{ ...p,role:'adm' }] : p)
    if (path.endsWith('/rates')) return Response.json([{ id:1,kind:'pct',value:10,valid_from:'2026-08-01' }])
    if (path.endsWith('/coupon_links')) return Response.json([{ id:1,code:'A10',creator_id:id,valid_from:'2026-08-01',valid_to:null }])
    if (path.endsWith('/closures')) return Response.json({ id:1 })
    if (path.endsWith('/content_types')) return Response.json([{ id:'story',name:'Story' }])
    if (path.endsWith('/posts')) return Response.json([{ id:'post-id',title:'Post',type_id:'livre',starts_on:'2026-08-31',ends_on:'2026-09-02',audience:'embaixador',description:'' }])
    if (path.endsWith('/deliveries')) return Response.json([])
    if (path.endsWith('/audit_log')) return Response.json([])
    return Response.json({})
  }
  const sb=createClient('https://offline.test','anon-dummy',{ global:{ fetch:fake },auth:{ persistSession:false,autoRefreshToken:false } })
  token=`${Buffer.from(JSON.stringify({ alg:'HS256',typ:'JWT' })).toString('base64url')}.${Buffer.from(JSON.stringify({ sub:id,exp:Math.floor(Date.now()/1000)+3600 })).toString('base64url')}.${Buffer.from('dummy').toString('base64url')}`
  const sessionResult=await sb.auth.setSession({ access_token:token,refresh_token:'dummy' })
  assert.equal(sessionResult.error,null)
  // Esta atribuição é também a verificação de tipos exigida pelo contrato.
  const repo:Repository=createSupabaseRepository(sb)
  assert.equal(repo.mode,'supabase')
  // Separação de casos do teste.
  const session=await repo.getSession()
  assert.equal(session?.partnerSince,'2026-08-01')
  assert.equal(session?.passwordSet,true); assert.equal(session?.isOwner,false)
  const period={ from:'2026-08-01',to:'2026-08-31' }
  await repo.getDashboard(period,'todos')
  assert.deepEqual(calls.find(c => c.path.endsWith('/rpc/dashboard'))?.body,{ p_from:period.from,p_to:period.to,p_audience:'todos' })
  assert.equal((await repo.listCreators('embaixador','2026-08'))[0].profile.partnerSince,'2026-08-01')
  const detail=await repo.getCreator(id)
  assert.equal(detail.rates[0].id,'1'); assert.equal(detail.coupons[0].creatorId,id)
  const original=globalThis.fetch
  globalThis.fetch=fake
  try {
    assert.deepEqual(await repo.inviteCreator({ role:'embaixador',name:'Novo',email:'novo@example.test' }),{ id:'new-id',link:'https://portal.test/#/primeiro-acesso?t=x' })
    assert.equal((await repo.inviteAdmin({ name:'Admin',email:'adm@example.test' })).id,'new-id')
    await repo.signIn("fixture-owner-01",'1234')
    assert.deepEqual(calls.find(c => c.path==='/api/auth/entrar')?.body,{ login:"fixture-owner-01",password:'1234' })
    assert.equal(calls.find(c => c.path==='/api/auth/entrar')?.authorization,null)
    await assert.rejects(repo.signIn("fixture-owner-01",'0000'),e => e instanceof RuleError && /incorretos/.test(e.message))
    await repo.setPassword('4321')
    assert.equal(calls.find(c => c.path==='/api/auth/senha')?.authorization,`Bearer ${token}`)
    assert.match(await repo.accessLink(id),/t=y$/)
    await repo.removeUser(id)
    assert.deepEqual(calls.find(c => c.path==='/api/admin/remover')?.body,{ id })
    assert.equal(calls.find(c => c.path==='/api/admin/convidar')?.authorization,`Bearer ${token}`)
    assert.equal(calls.filter(c => c.path==='/api/admin/convidar')[1].body.role,'adm')
  } finally { globalThis.fetch=original }
  await repo.setActive(id,false);await repo.setPermissions(id,[])
  await repo.addRate(id,'pct',12,'2026-09-01');await repo.linkCoupon(id,'a10','2026-08-01');await repo.endCoupon('1','2026-09-01')
  await repo.getSales(id,period,{ limit:25,offset:50 });await repo.getMonthPayments('2026-08');await repo.getPaymentHistory(id)
  await repo.markPaid(id,'2026-08');await repo.listContentTypes();await repo.listPosts('2026-09','embaixador');await repo.myDeliveries()
  assert.equal(await repo.createPost({ title:'Post',typeId:'livre',startsOn:'2026-09-01',endsOn:'2026-09-01',audience:'embaixador',description:'',creatorIds:[id] }),'post-id')
  const edicao={ title:'Post 2',typeId:'reels',startsOn:'2026-09-02',endsOn:'2026-09-03',audience:'embaixador' as const,description:'x',creatorIds:[id] }
  await repo.updatePost('post-id',edicao)
  assert.deepEqual(calls.find(c => c.path.endsWith('/rpc/update_post'))?.body,{ p_id:'post-id',p_input:edicao })
  await repo.deletePost('post-id')
  // quem não passa por aprovação: arquivo OU link (aqui só o link); sem nenhum dos dois nem chama o servidor
  await repo.submitDelivery('post-id',[],'story'," https://instagram.com/p/DemoPost4 ")
  assert.deepEqual(calls.find(c => c.path.endsWith('/rpc/submit_delivery'))?.body,{ p_post:'post-id',p_files:[],p_type:'story',p_link:"https://instagram.com/p/DemoPost4" })
  await assert.rejects(repo.submitDelivery('post-id',[],'story'),e => e instanceof RuleError && /arquivo ou informe o link/.test(e.message))
  await assert.rejects(repo.submitDelivery('post-id',[],'story','instagram.com/p/9'),e => e instanceof RuleError && /https/.test(e.message))
  assert.equal(calls.filter(c => c.path.endsWith('/rpc/submit_delivery')).length,1)
  await repo.reviewDelivery('post-id',id,true);await repo.markPublished('post-id',"https://instagram.com/p/DemoPost5")
  await repo.markPublished('post-id')
  await repo.exportOrders(period,'todos');await repo.listAudit();await repo.listAdmins()
  fail=true
  await assert.rejects(repo.setActive(id,false),e => e instanceof RuleError && /último ADM/.test(e.message))
  fail=false
  await assert.rejects(repo.markPublished('post-id','http://example.com'),RuleError)
  let callback=false
  const unsubscribe=repo.onSessionChange(() => { callback=true })
  await new Promise(resolve => setTimeout(resolve,50))
  assert.equal(callback,true);unsubscribe()
  await repo.signOut()
})
test('atrasado só aparece depois de endsOn em Brasília e erros são RuleError em português',() => {
  assert.equal(shownStatus('pendente','2026-09-02',new Date('2026-09-03T02:59:59Z')),'pendente')
  assert.equal(shownStatus('pendente','2026-09-02',new Date('2026-09-03T03:00:00Z')),'atrasado')
  assert.equal(shownStatus('devolvido','2026-09-01',new Date('2026-09-03T12:00:00Z')),'devolvido')
  assert.match(friendlyDbError({ code:'42501',message:'permission denied for table profiles' }).message,/permissão/)
  assert.match(friendlyDbError({ code:'23505',message:'coupon_links_one_active_per_creator' }).message,/cupom/)
})
