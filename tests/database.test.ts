import test from 'node:test'
import assert from 'node:assert/strict'
import { closingDate } from '../src/data/closing'
import { database,asUser,order,save,ADMIN,A,B,LIMITED,FIXED } from './db'

const OWNER='00000000-0000-0000-0000-000000000010'

test('SQL: datas, fechamento, RLS, travas, pagamentos e calendário',async t => {
  const db=await database({ legacyPost:true })
  try {
    await t.test('closing_date coincide com TS de 2026 a 2028 e exemplos conferidos',async () => {
      for (let y=2026;y<=2028;y++) for (let m=1;m<=12;m++) {
        const month=`${y}-${String(m).padStart(2,'0')}`
        const rows=await db.query<{ date:string }>('select closing_date($1::date)::text as date',[`${month}-01`])
        assert.equal(rows.rows[0].date,closingDate(month))
      }
      for (const [month,expected] of Object.entries({ '2026-08':'2026-09-03','2026-09':'2026-10-05','2026-03':'2026-04-06','2026-12':'2027-01-06' })) {
        assert.equal(closingDate(month),expected)
      }
      await assert.rejects(db.query("select closing_date('2026-08-01',0)"))
    })
    await t.test('agosto congela; setembro inclui reembolso, pagamento e venda tardia',async () => {
      await save(db,[order(1,'2026-08-10','pago',168.05),order(2,'2026-08-15','pendente',200),order(3,'2026-09-10','pago',100),order(4,'2026-08-12','pago',50,'B10')])
      const run=() => asUser<{ n:number }>(db,null,"select run_closings('2026-09-03') as n",[],'service_role')
      assert.equal((await run())[0].n,2)
      assert.equal((await run())[0].n,0)
      let rows=await asUser<{ base:string;total:string }>(db,A,"select base,total from closures where month='2026-08-01'")
      assert.equal(Number(rows[0].base),16.81)
      await save(db,[order(1,'2026-08-10','reembolsado',168.05,'A10','2026-09-15T12:00:00Z'),
        order(2,'2026-08-15','pago',200,'A10','2026-09-15T12:00:00Z'),order(5,'2026-08-31','pago',300,'A10','2026-09-15T12:00:00Z')])
      rows=await asUser(db,A,"select base,total from closures where month='2026-08-01'")
      assert.equal(Number(rows[0].total),16.81)
      await asUser(db,null,"select run_closings('2026-10-05')",[],'service_role')
      const september=await asUser<{ base:string;adjustments:string;total:string }>(db,A,"select base,adjustments,total from closures where month='2026-09-01'")
      assert.equal(Number(september[0].base),12)
      assert.equal(Number(september[0].adjustments),33.19)
      assert.equal(Number(september[0].total),45.19)
      const lines=await asUser<{ order_id:number;reason:string;value:string }>(db,A,"select l.* from closure_lines l join closures c on c.id=l.closure_id where c.month='2026-09-01' and kind='ajuste' order by order_id")
      assert.deepEqual(lines.map(l => [Number(l.order_id),l.reason,Number(l.value)]),[
        [1,'pedido reembolsado',-16.81],[2,'pagamento confirmado depois do fechamento',20],[5,'venda registrada depois do fechamento',30]])
      const payment=await asUser<{ p:{ total:number;adjustments:unknown[] } }>(db,A,"select payment_row($1,'2026-09-01') as p",[A])
      assert.equal(payment[0].p.total,45.19)
      assert.equal(payment[0].p.adjustments.length,3)
    })
    await t.test('novembro traz cancelamento, pendência e mudança retroativa de percentual',async () => {
      await save(db,[order(2,'2026-08-15','cancelado',200,'A10','2026-10-10T12:00:00Z'),
        order(3,'2026-09-10','pendente',100,'A10','2026-10-10T12:00:00Z')])
      await asUser(db,ADMIN,"update rates set value=11 where creator_id=$1 and valid_from='2026-08-01'",[A])
      await asUser(db,null,"select run_closings('2026-11-05')",[],'service_role')
      const lines=await asUser<{ order_id:number;reason:string;value:string }>(db,A,
        "select l.* from closure_lines l join closures c on c.id=l.closure_id where c.month='2026-10-01' order by order_id")
      assert.deepEqual(lines.map(l => [Number(l.order_id),l.reason,Number(l.value)]),[
        [2,'pedido cancelado',-20],[3,'pagamento pendente',-12],[5,'mudança de %',3]])
      // Restaura os dados vivos para os outros testes; os fechamentos antigos ficam congelados.
      await save(db,[order(2,'2026-08-15','pago',200,'A10','2026-11-06T12:00:00Z'),
        order(3,'2026-09-10','pago',100,'A10','2026-11-06T12:00:00Z')])
      await asUser(db,ADMIN,"update rates set value=10 where creator_id=$1 and valid_from='2026-08-01'",[A])
      const september=(await db.query<{ total:string }>("select total from closures where creator_id=$1 and month='2026-09-01'",[A])).rows[0]
      assert.equal(Number(september.total),45.19)
    })
    await t.test('RLS impede acesso cruzado, anon e RPCs do servidor',async () => {
      for (const sql of ["select * from orders where coupon='B10'",`select * from closures where creator_id='${B}'`,
        `select * from sales_lines where creator_id='${B}'`,`select * from rates where creator_id='${B}'`]) assert.equal((await asUser(db,A,sql)).length,0)
      for (const table of ['profiles','orders','closures','sales_lines','posts','content_types','audit_log']) {
        await assert.rejects(asUser(db,null,`select * from ${table}`,[],'anon'))
      }
      await assert.rejects(asUser(db,A,"select creator_sales($1,'2026-08-01','2026-09-30')",[B]))
      await assert.rejects(asUser(db,A,"select month_preview($1,'2026-08-01')",[B]))
      await assert.rejects(asUser(db,A,'select payment_history($1)',[B]))
      await assert.rejects(asUser(db,A,'select run_closings()'))
      await assert.rejects(asUser(db,A,"select upsert_orders('[]')"))
      await assert.rejects(asUser(db,A,"select dashboard('2026-08-01','2026-09-30','todos')"))
      const mine=await asUser<{ p:{ rows:{ creatorId:string }[] } }>(db,A,"select month_payments('2026-09-01') as p")
      assert.deepEqual(mine[0].p.rows.map(r => r.creatorId),[A])
      await asUser(db,ADMIN,'select set_profile_access($1,false)',[A])
      assert.equal((await asUser(db,A,'select * from orders')).length,0)
      await assert.rejects(asUser(db,A,'select payment_history($1)',[A]))
      await asUser(db,ADMIN,'select set_profile_access($1,true)',[A])
      // influencer nunca vê vendas, nem as do próprio cupom
      await db.exec(`insert into coupon_links(code,creator_id,valid_from,valid_to) values ('F10','${FIXED}','2026-08-01','2099-12-31')`)
      await save(db,[order(900,'2026-09-12','pago',80,'F10')])
      assert.equal((await asUser(db,ADMIN,"select * from orders where coupon='F10'")).length,1)
      for (const sql of ['select * from orders','select * from sales_lines']) assert.equal((await asUser(db,FIXED,sql)).length,0)
      await assert.rejects(asUser(db,FIXED,"select creator_sales($1,'2026-08-01','2026-09-30')",[FIXED]))
      assert.equal((await asUser<{ r:{ totalOrders:number } }>(db,ADMIN,"select creator_sales($1,'2026-08-01','2026-09-30') as r",[FIXED]))[0].r.totalOrders,1)
      assert.ok((await asUser(db,A,'select * from orders')).length>0)
    })
    await t.test('travas de ADM, permissões, cupons e valores',async () => {
      await asUser(db,ADMIN,'select set_profile_access($1,false)',[LIMITED])
      await assert.rejects(asUser(db,ADMIN,'select set_profile_access($1,false)',[ADMIN]),/último ADM/)
      await asUser(db,ADMIN,'select set_profile_access($1,true)',[LIMITED])
      await assert.rejects(asUser(db,LIMITED,"select set_profile_access($1,null,array['gerir_admins','pagamentos'])",[LIMITED]),/permissão que não tem/)
      assert.equal((await asUser(db,A,"update profiles set permissions=array['pagamentos'] where id=$1 returning id",[A])).length,0)
      await assert.rejects(asUser(db,LIMITED,"update profiles set role='adm' where id=$1",[A]))
      await assert.rejects(asUser(db,ADMIN,"insert into coupon_links(code,creator_id,valid_from) values('A10',$1,'2026-08-15')",[B]),/cupom/)
      await assert.rejects(asUser(db,ADMIN,"insert into coupon_links(code,creator_id,valid_from) values('OUTRO',$1,'2026-08-15')",[A]),/coupon_links_one_active_per_creator/)
      await asUser(db,ADMIN,"update coupon_links set valid_to='2026-09-30' where creator_id=$1",[B])
      await assert.rejects(asUser(db,ADMIN,"insert into coupon_links(code,creator_id,valid_from,valid_to) values('B10',$1,'2026-08-15','2026-08-20')",[FIXED]),/cupom/)
      await asUser(db,ADMIN,"insert into coupon_links(code,creator_id,valid_from) values('B10',$1,'2026-10-01')",[FIXED])
      assert.equal((await asUser<{ creator_id:string }>(db,ADMIN,'select creator_id from sales_lines where id=4'))[0].creator_id,B)
      await assert.rejects(asUser(db,ADMIN,"insert into rates(creator_id,kind,value,valid_from) values($1,'fixed',20,'2026-10-01')",[A]))
      // Verifica a exclusão independente do trigger amigável (a constraint cobre concorrência).
      await db.exec('alter table coupon_links disable trigger coupon_links_guard')
      try {
        await assert.rejects(db.query("insert into coupon_links(code,creator_id,valid_from,valid_to) values('B10',$1,'2026-09-01','2026-09-05')",[A]),/coupon_links_no_overlap/)
      } finally { await db.exec('alter table coupon_links enable trigger coupon_links_guard') }
    })
    await t.test('upsert não regride estado nem muda status_changed_at sem transição',async () => {
      await save(db,[order(20,'2026-09-10','pago',100,'A10','2026-09-15T12:00:00Z')])
      await save(db,[order(20,'2026-09-10','pendente',100,'A10','2026-09-14T12:00:00Z')])
      await save(db,[order(20,'2026-09-10','pendente',100,'A10','')])
      await save(db,[order(20,'2026-09-10','pago',101,'A10','2026-09-16T12:00:00Z')])
      const r=(await db.query<{ status:string;at:string }>('select status,status_changed_at::text as at from orders where id=20')).rows[0]
      assert.equal(r.status,'pago'); assert.match(r.at,/2026-09-15/)
      await save(db,[order(20,'2026-09-10','reembolsado',101,'A10','2026-09-17T12:00:00Z')])
      assert.match((await db.query<{ at:string }>('select status_changed_at::text as at from orders where id=20')).rows[0].at,/2026-09-17/)
      await save(db,[order(20,'2026-09-10','cancelado',101,'A10','2026-09-17T12:00:00Z')])
      assert.equal((await db.query<{ status:string }>('select status from orders where id=20')).rows[0].status,'cancelado')
    })
    await t.test('pagamentos exigem permissão e fixo é integral/congelado ao pagar',async () => {
      const k=(await db.query<{ id:number }>("select id from closures where creator_id=$1 and month='2026-08-01'",[A])).rows[0].id
      await assert.rejects(asUser(db,LIMITED,'select mark_closure_paid($1)',[k]),/permissão/)
      await assert.rejects(asUser(db,LIMITED,"select mark_fixed_paid($1,'2026-08-01')",[FIXED]),/permissão/)
      await asUser(db,ADMIN,'select mark_closure_paid($1)',[k])
      await asUser(db,ADMIN,"select mark_fixed_paid($1,'2026-08-01')",[FIXED])
      await asUser(db,ADMIN,"update rates set value=700 where creator_id=$1",[FIXED])
      const p=await asUser<{ p:{ base:number;total:number;state:string } }>(db,FIXED,"select payment_row($1,'2026-08-01') as p",[FIXED])
      assert.deepEqual([p[0].p.base,p[0].p.total,p[0].p.state],[500,500,'pago'])
      assert.equal((await db.query('select * from closures where creator_id=$1',[FIXED])).rows.length,0)
      assert.ok((await asUser(db,ADMIN,'select * from audit_log')).length>0)
    })
    await t.test('calendário cria dia/período, tipo livre e preserva backfill em Brasília',async () => {
      const columns=await db.query<{ column_name:string }>("select column_name from information_schema.columns where table_schema='public' and table_name='posts'")
      assert.equal(columns.rows.some(c => c.column_name==='starts_at'),true)
      const legacy=await db.query<{ starts_on:string;ends_on:string }>("select starts_on::text,ends_on::text from posts where title='Post legado'")
      assert.deepEqual(legacy.rows[0],{ starts_on:'2026-08-31',ends_on:'2026-08-31' })
      assert.deepEqual((await db.query<{ id:string;name:string }>("select id,name from content_types where id='livre'")).rows,[{ id:'livre',name:'Post livre' }])

      const input={ title:'Post de A',typeId:'livre',startsOn:'2026-09-10',endsOn:'2026-09-10',audience:'embaixador',description:'',creatorIds:[A] }
      const p=(await asUser<{ id:string }>(db,ADMIN,'select create_post($1) as id',[JSON.stringify(input)]))[0].id
      const pB=(await asUser<{ id:string }>(db,ADMIN,'select create_post($1) as id',[JSON.stringify({ ...input,title:'Post B',creatorIds:[B] })]))[0].id
      // período vale para influencer e para embaixador, na criação e na edição
      await asUser(db,ADMIN,'select create_post($1)',[JSON.stringify({ ...input,title:'Virada do mês',audience:'influencer',creatorIds:[FIXED],startsOn:'2026-08-31',endsOn:'2026-09-02' })])
      const periodo=(await asUser<{ id:string }>(db,ADMIN,'select create_post($1) as id',[JSON.stringify({ ...input,title:'Embaixador período',startsOn:'2026-09-05',endsOn:'2026-09-27' })]))[0].id
      const datas=async () => (await asUser<{ starts_on:string;ends_on:string }>(db,ADMIN,'select starts_on::text,ends_on::text from posts where id=$1',[periodo]))[0]
      assert.deepEqual(await datas(),{ starts_on:'2026-09-05',ends_on:'2026-09-27' })
      await asUser(db,ADMIN,'select update_post($1,$2::jsonb)',[periodo,JSON.stringify({ ...input,title:'Embaixador período',startsOn:'2026-09-07',endsOn:'2026-09-20' })])
      assert.deepEqual(await datas(),{ starts_on:'2026-09-07',ends_on:'2026-09-20' })
      await asUser(db,ADMIN,'select delete_post($1)',[periodo])
      const august=await asUser<{ title:string }>(db,ADMIN,"select title from posts where starts_on<='2026-08-31' and ends_on>='2026-08-01'")
      const september=await asUser<{ title:string }>(db,ADMIN,"select title from posts where starts_on<='2026-09-30' and ends_on>='2026-09-01'")
      assert.ok(august.some(r => r.title==='Virada do mês'))
      assert.ok(september.some(r => r.title==='Virada do mês'))
      await assert.rejects(asUser(db,ADMIN,'select create_post($1)',[JSON.stringify({ ...input,startsOn:'2026-09-11',endsOn:'2026-09-10' })]),/fim do período/)
      await assert.rejects(asUser(db,ADMIN,'select create_post($1)',[JSON.stringify({ ...input,startsOn:'2026-02-31',endsOn:'2026-03-01' })]),/data do post/)
      await assert.rejects(asUser(db,ADMIN,'select create_post($1)',[JSON.stringify({ ...input,typeId:'inexistente' })]),/tipo do post/)
      assert.equal((await asUser(db,A,'select * from posts where id=$1',[pB])).length,0)
      assert.equal((await asUser(db,A,'select * from deliveries where creator_id=$1',[B])).length,0)
      for (const url of ["http://instagram.com/DemoPost001",'https://','https://example.com/a b',"https://fixture-user:fixture-password@example.invalid/a"]) {
        await assert.rejects(asUser(db,A,'select mark_posted($1,$2)',[p,url]))
      }
      await asUser(db,A,'select mark_posted($1,$2)',[p,"https://instagram.com/p/900000002"])
      await assert.rejects(asUser(db,A,'select mark_posted($1,$2)',[p,"https://instagram.com/p/900000002"]))
      await asUser(db,ADMIN,"update deliveries set status='devolvido' where post_id=$1",[p])
      await asUser(db,A,'select mark_posted($1,$2)',[p,"https://instagram.com/p/900000003"])
      await assert.rejects(asUser(db,ADMIN,'select create_post($1)',[JSON.stringify({ ...input,creatorIds:[FIXED] })]))
    })
    await t.test('entrega por arquivo: aprovação antes de publicar e reenvio do devolvido',async () => {
      const post=async (audience:string,creator:string) => (await asUser<{ id:string }>(db,ADMIN,'select create_post($1::jsonb) as id',
        [JSON.stringify({ title:'Conteúdo',typeId:'livre',startsOn:'2026-09-20',endsOn:'2026-09-20',audience,description:'',creatorIds:[creator] })]))[0].id
      const arquivos=(c:string,p:string,n='a.jpg') => JSON.stringify([{ path:`${c}/${p}/${n}`,mime:'image/jpeg',bytes:2048 }])
      // post livre: quem envia diz o formato (ver teste da cota)

      // influencer: manda o arquivo, o ADM devolve, ele manda de novo, o ADM aprova, ele publica
      const p1=await post('influencer',FIXED)
      assert.equal((await asUser<{ s:string }>(db,FIXED,'select submit_delivery($1,$2::jsonb,$3) as s',[p1,arquivos(FIXED,p1),'story']))[0].s,'enviado')
      await assert.rejects(asUser(db,ADMIN,'select review_delivery($1,$2,false,null)',[p1,FIXED]),/precisa mudar/)
      await asUser(db,ADMIN,'select review_delivery($1,$2,false,$3)',[p1,FIXED,'Trocar a legenda'])
      let d=await asUser<{ status:string;review_comment:string|null;link:string|null }>(db,ADMIN,'select status,review_comment,link from deliveries where post_id=$1',[p1])
      assert.deepEqual([d[0].status,d[0].review_comment],['devolvido','Trocar a legenda'])
      await assert.rejects(asUser(db,FIXED,'select mark_published($1,null)',[p1]),/não foi aprovada/)
      assert.equal((await asUser<{ s:string }>(db,FIXED,'select submit_delivery($1,$2::jsonb,$3) as s',[p1,arquivos(FIXED,p1,'b.jpg'),'story']))[0].s,'enviado')
      // o reenvio troca os arquivos e limpa o comentário
      assert.deepEqual((await asUser<{ path:string }>(db,ADMIN,'select path from delivery_files where post_id=$1',[p1])).map(r => r.path.split('/').pop()),['b.jpg'])
      await asUser(db,ADMIN,'select review_delivery($1,$2,true,null)',[p1,FIXED])
      await asUser(db,FIXED,'select mark_published($1,$2)',[p1," https://instagram.com/p/DemoPost004 "])
      d=await asUser<{ status:string;review_comment:string|null;link:string|null }>(db,FIXED,'select status,review_comment,link from deliveries where post_id=$1',[p1])
      assert.deepEqual([d[0].status,d[0].link],['publicado',"https://instagram.com/p/DemoPost004"])

      // embaixador não passa por aprovação: já fica publicado, com o link do post que ele registrou
      const p2=await post('embaixador',A)
      assert.equal((await asUser<{ s:string }>(db,A,'select submit_delivery($1,$2::jsonb,$3,$4) as s',
        [p2,arquivos(A,p2),'reels'," https://instagram.com/p/DemoPost005 "]))[0].s,'publicado')
      assert.equal((await asUser<{ link:string|null }>(db,A,'select link from deliveries where post_id=$1',[p2]))[0].link,"https://instagram.com/p/DemoPost005")
      // link torto não passa, sem arquivo E sem link não envia, e um creator não mexe na entrega do outro
      const p3=await post('embaixador',B)
      await assert.rejects(asUser(db,B,'select submit_delivery($1,$2::jsonb,$3,$4)',[p3,arquivos(B,p3),'reels','instagram.com/p/y']),/https/)
      await assert.rejects(asUser(db,B,"select submit_delivery($1,'[]'::jsonb,'story')",[p3]),/arquivo ou informe o link/)
      await assert.rejects(asUser(db,B,"select submit_delivery($1,'[]'::jsonb,'story','   ')",[p3]),/arquivo ou informe o link/)
      await assert.rejects(asUser(db,B,"select submit_delivery($1,null,'story',null)",[p3]),/arquivo ou informe o link/)
      await assert.rejects(asUser(db,B,"select submit_delivery($1,'[]'::jsonb,'story','instagram.com/p/z')",[p3]),/https/)
      await assert.rejects(asUser(db,A,'select submit_delivery($1,$2::jsonb,$3)',[p3,arquivos(A,p3),'story']),/não encontrada/)
      await assert.rejects(asUser(db,A,'select review_delivery($1,$2,true,null)',[p3,B]))
      // quem não passa por aprovação comprova só com o link (sem arquivo) ou só com o arquivo (sem link)
      assert.equal((await asUser<{ s:string }>(db,B,"select submit_delivery($1,'[]'::jsonb,'story',$2) as s",[p3,"https://instagram.com/p/DemoPost006"]))[0].s,'publicado')
      const soLink=await asUser<{ status:string;link:string|null;posted_type_id:string }>(db,ADMIN,'select status,link,posted_type_id from deliveries where post_id=$1',[p3])
      assert.deepEqual(soLink[0],{ status:'publicado',link:"https://instagram.com/p/DemoPost006",posted_type_id:'story' })
      assert.equal((await asUser(db,ADMIN,'select * from delivery_files where post_id=$1',[p3])).length,0)
      const p5=await post('embaixador',B)
      assert.equal((await asUser<{ s:string }>(db,B,'select submit_delivery($1,$2::jsonb,$3) as s',[p5,arquivos(B,p5),'story']))[0].s,'publicado')
      assert.equal((await asUser<{ link:string|null }>(db,ADMIN,'select link from deliveries where post_id=$1',[p5]))[0].link,null)
      await asUser(db,ADMIN,'select delete_post($1)',[p5])
      // quem passa por aprovação continua tendo que mandar o arquivo: o link sozinho não vale
      const p4=await post('influencer',FIXED)
      await assert.rejects(asUser(db,FIXED,"select submit_delivery($1,'[]'::jsonb,'story','https://instagram.com/p/DemoPost007')",[p4]),/pelo menos um arquivo/)
      assert.equal((await asUser<{ status:string }>(db,ADMIN,'select status from deliveries where post_id=$1',[p4]))[0].status,'pendente')
      await asUser(db,ADMIN,'select delete_post($1)',[p4])
      // o creator só vê os arquivos dele
      assert.equal((await asUser(db,B,'select * from delivery_files')).length,0)
      assert.equal((await asUser(db,FIXED,'select * from delivery_files')).length,1)
    })
    await t.test('editar post: muda os dados, atribui creator novo e só tira quem não enviou',async () => {
      const base={ title:'Original',typeId:'livre',startsOn:'2026-09-21',endsOn:'2026-09-21',audience:'influencer',description:'antes',creatorIds:[] as string[] }
      const id=(await asUser<{ id:string }>(db,ADMIN,'select create_post($1::jsonb) as id',[JSON.stringify(base)]))[0].id
      const editar=(input:object,quem:string|null=ADMIN,role='authenticated') => asUser(db,quem,'select update_post($1,$2::jsonb)',[id,JSON.stringify(input)],role)
      const lido=async () => (await asUser<Record<string,string>>(db,ADMIN,
        "select title,type_id,starts_on::text,ends_on::text,description,(starts_at at time zone 'America/Sao_Paulo')::date::text as dia from posts where id=$1",[id]))[0]
      const quem=async () => (await asUser<{ creator_id:string;status:string }>(db,ADMIN,'select creator_id,status from deliveries where post_id=$1 order by creator_id',[id])).map(d => [d.creator_id,d.status])
      // post criado sem ninguém: o creator só passa a ver depois de atribuído
      assert.equal((await asUser(db,FIXED,'select * from posts where id=$1',[id])).length,0)
      await editar({ ...base,title:' Editado ',typeId:'reels',startsOn:'2026-09-22',endsOn:'2026-09-25',description:'depois',creatorIds:[FIXED,FIXED] })
      assert.deepEqual(await lido(),{ title:'Editado',type_id:'reels',starts_on:'2026-09-22',ends_on:'2026-09-25',description:'depois',dia:'2026-09-22' })
      assert.deepEqual(await quem(),[[FIXED,'pendente']])
      assert.equal((await asUser(db,FIXED,'select * from posts where id=$1',[id])).length,1)
      // quem ainda não enviou pode sair e voltar
      await editar({ ...base,title:'Editado',creatorIds:[] })
      assert.deepEqual(await quem(),[])
      await editar({ ...base,title:'Editado',creatorIds:[FIXED] })
      // depois de enviar conteúdo não sai mais, e a edição recusada não muda nada
      await asUser(db,FIXED,'select submit_delivery($1,$2::jsonb,$3)',[id,JSON.stringify([{ path:`${FIXED}/${id}/e.jpg`,mime:'image/jpeg',bytes:10 }]),'reels'])
      await assert.rejects(editar({ ...base,title:'Outro',creatorIds:[] }),/Influencer já enviou conteúdo/)
      assert.equal((await lido()).title,'Editado')
      await editar({ ...base,title:'Final',creatorIds:[FIXED] })
      assert.deepEqual(await quem(),[[FIXED,'enviado']])
      assert.equal((await asUser(db,ADMIN,'select * from delivery_files where post_id=$1',[id])).length,1)
      // validações e permissão
      await assert.rejects(editar({ ...base,title:'  ' }),/título/)
      await assert.rejects(editar({ ...base,audience:'embaixador',creatorIds:[FIXED] }),/público/)
      await assert.rejects(editar({ ...base,creatorIds:[FIXED,A] }),/Creator inválido/)
      await assert.rejects(editar({ ...base,startsOn:'2026-09-25',endsOn:'2026-09-24',creatorIds:[FIXED] }),/fim do período/)
      await assert.rejects(editar({ ...base,startsOn:'2026-02-31',endsOn:'2026-03-01',creatorIds:[FIXED] }),/data do post/)
      await assert.rejects(editar({ ...base,typeId:'nada',creatorIds:[FIXED] }),/tipo do post/)
      await assert.rejects(asUser(db,ADMIN,'select update_post($1,$2::jsonb)',['00000000-0000-0000-0000-0000000000ff',JSON.stringify(base)]),/não encontrado/)
      await assert.rejects(editar({ ...base,creatorIds:[FIXED] },FIXED))
      await assert.rejects(editar({ ...base,creatorIds:[FIXED] },LIMITED),/permissão/)
      await assert.rejects(editar({ ...base,creatorIds:[FIXED] },null,'anon'))
      assert.equal((await lido()).title,'Final')
    })
    await t.test('consultas agregadas somam só pagos e séries usam dias/meses',async () => {
      const d=await asUser<{ d:{ totals:{ orders:number;net:number;commission:number };series:{ label:string }[] } }>(db,ADMIN,"select dashboard('2026-08-01','2026-08-31','embaixador') as d")
      assert.equal(d[0].d.totals.orders,3)
      assert.equal(d[0].d.totals.net,550)
      assert.equal(d[0].d.totals.commission,55)
      assert.equal(d[0].d.series[0].label,'01')
      const s=await asUser<{ s:{ label:string }[] }>(db,A,"select sales_series('2026-08-01','2026-10-31',$1) as s",[A])
      assert.deepEqual(s[0].s.map(p => p.label),['ago','set','out'])
      const report=await asUser<{ r:{ totalOrders:number;orders:unknown[] } }>(db,A,"select creator_sales($1,'2026-08-01','2026-09-30',1,0) as r",[A])
      assert.equal(report[0].r.orders.length,1)
      assert.ok(report[0].r.totalOrders>1)
      const creators=await asUser<{ c:{ profile:{ id:string };month:{ commission:number } }[] }>(db,ADMIN,"select list_creators('embaixador','2026-08-01') as c")
      assert.equal(creators[0].c.find(c => c.profile.id===A)?.month.commission,50)
    })
    await t.test('cota de conteúdo do mês manda no produto do mês seguinte',async () => {
      const Q='00000000-0000-0000-0000-000000000030'
      await db.exec(`insert into auth.users values ('${Q}');
        insert into profiles(id,name,email,role,permissions,partner_since,pays_commission,product_rule,quota_stories,quota_reels)
        values ('${Q}','Cota','cota@example.test','embaixador','{}','2026-08-01',true,'cota',2,1);
        insert into rates(creator_id,kind,value,valid_from) values ('${Q}','pct',10,'2026-08-01');`)
      const mes=(await asUser<{ d:string }>(db,ADMIN,"select to_char(today_br(),'YYYY-MM-01') as d"))[0].d
      const post=async () => (await asUser<{ id:string }>(db,ADMIN,'select create_post($1::jsonb) as id',
        [JSON.stringify({ title:'Livre',typeId:'livre',startsOn:mes,endsOn:mes,audience:'embaixador',description:'',creatorIds:[Q] })]))[0].id
      const enviar=async (p:string,tipo:string|null) => asUser(db,Q,'select submit_delivery($1,$2::jsonb,$3) as s',
        [p,JSON.stringify([{ path:`${Q}/${p}/${tipo ?? 'x'}.jpg`,mime:'image/jpeg',bytes:10 }]),tipo])

      // post livre exige dizer o que foi postado
      const p1=await post()
      await assert.rejects(enviar(p1,null),/Escolha o que você postou/)
      await assert.rejects(enviar(p1,'livre'),/Formato inválido/)
      await enviar(p1,'story')
      const p2=await post(); await enviar(p2,'story')
      let q=(await asUser<{ q:{ stories:number;reels:number;met:boolean } }>(db,Q,'select quota_status($1,$2::date) as q',[Q,mes]))[0].q
      assert.deepEqual([q.stories,q.reels,q.met],[2,0,false])
      const p3=await post(); await enviar(p3,'reels')
      q=(await asUser<{ q:{ stories:number;reels:number;met:boolean } }>(db,Q,'select quota_status($1,$2::date) as q',[Q,mes]))[0].q
      assert.deepEqual([q.stories,q.reels,q.met],[2,1,true])

      // o mês seguinte só libera produto porque a cota deste mês fechou
      const proximo=(await asUser<{ d:string }>(db,ADMIN,"select to_char(date_trunc('month',$1::date)+interval '1 month','YYYY-MM-DD') as d",[mes]))[0].d
      type Linha={ creator:{ id:string };entitled:boolean;releasedAt:string|null;previous:{ met:boolean }|null }
      const linhas=async (m:string) => (await asUser<{ s:Linha[] }>(db,ADMIN,'select month_shipments($1::date) as s',[m]))[0].s
      const dele=(ls:Linha[]) => ls.find(l => l.creator.id===Q)!
      assert.equal(dele(await linhas(proximo)).entitled,true)
      assert.equal(dele(await linhas(mes)).entitled,false)
      // ADM libera e desfaz; o creator não libera nada
      await asUser(db,ADMIN,'select set_shipment($1,$2::date,true)',[Q,proximo])
      assert.ok(dele(await linhas(proximo)).releasedAt)
      await assert.rejects(asUser(db,Q,'select set_shipment($1,$2::date,true)',[Q,proximo]))
      await assert.rejects(asUser(db,Q,'select month_shipments($1::date)',[proximo]))
      await asUser(db,ADMIN,'select set_shipment($1,$2::date,false)',[Q,proximo])
      assert.equal(dele(await linhas(proximo)).releasedAt,null)
      // influencer recebe todo mês, sem cota
      const inf=dele.bind(null)
      const linhasInf=(await linhas(mes)).find(l => l.creator.id===FIXED)!
      assert.equal(linhasInf.entitled,true)
      assert.equal(linhasInf.previous,null)
      assert.ok(inf)
    })
    await t.test('cupons da loja: só guarda pedido de cupom acompanhado e soma por cupom',async () => {
      await db.exec("insert into store_coupons(code,discount_type,discount_value) values ('LIVRE7','percentage',7)")
      await save(db,[order(900,'2026-07-01','pago',100,'LIVRE7'),order(901,'2026-07-02','cancelado',50,'LIVRE7'),order(902,'2026-07-03','pago',80,'NAOACOMPANHA')])
      assert.equal((await db.query('select 1 from orders where id=902')).rows.length,0)
      const all=await asUser<{ c:{ code:string;orders:number;gross:number;cancelled:number;net:number;shipping:number;total:number;creator:{ id:string }|null }[] }>(db,ADMIN,"select coupon_sales('2026-07-01','2026-07-31','todos') as c")
      const livre=all[0].c.find(c => c.code==='LIVRE7')!
      assert.deepEqual([livre.orders,Number(livre.gross),Number(livre.cancelled),Number(livre.net),Number(livre.shipping),Number(livre.total),livre.creator],[1,100,56,100,6,106,null])
      assert.equal(all[0].c.find(c => c.code==='A10')?.creator?.id,A)
      const livres=await asUser<{ c:{ code:string }[] }>(db,ADMIN,"select coupon_sales('2026-07-01','2026-07-31','livres') as c")
      assert.deepEqual(livres[0].c.map(c => c.code),['LIVRE7'])
      const emb=await asUser<{ c:{ code:string }[] }>(db,ADMIN,"select coupon_sales('2026-07-01','2026-07-31','embaixador') as c")
      assert.ok(emb[0].c.every(c => c.code!=='LIVRE7'))
      await assert.rejects(asUser(db,A,"select coupon_sales('2026-07-01','2026-07-31','todos')"))
      assert.equal((await asUser(db,A,'select * from store_coupons')).length,0)
      await assert.rejects(asUser(db,ADMIN,"insert into store_coupons(code) values('X')"))
      // vincular à mão um cupom novo coloca ele na lista
      await asUser(db,ADMIN,"insert into coupon_links(code,creator_id,valid_from,valid_to) values('NOVO5',$1,'2026-01-01','2026-01-31')",[FIXED])
      assert.equal((await db.query("select 1 from store_coupons where code='NOVO5'")).rows.length,1)
      // pedido já gravado continua sendo atualizado mesmo se o cupom sair da lista
      await db.exec("delete from store_coupons where code='LIVRE7'")
      await save(db,[order(900,'2026-07-01','reembolsado',100,'LIVRE7','2026-09-20T12:00:00Z')])
      assert.equal((await db.query<{ status:string }>('select status from orders where id=900')).rows[0].status,'reembolsado')
      await db.exec("insert into store_coupons(code) values ('LIVRE7')")
      // início do histórico: 1ª venda paga, mas nunca antes do fim do dono anterior
      assert.equal((await db.query<{ d:string|null }>("select coupon_history_start('novo5')::text as d")).rows[0].d,'2026-02-01')
      await save(db,[order(903,'2026-01-10','pago',100,'NOVO5'),order(904,'2026-03-10','pago',100,'NOVO5')])
      assert.equal((await db.query<{ d:string|null }>("select coupon_history_start('NOVO5')::text as d")).rows[0].d,'2026-02-01')
      await save(db,[order(905,'2026-07-10','pago',100,'LIVRE7')])
      assert.equal((await db.query<{ d:string|null }>("select coupon_history_start('LIVRE7')::text as d")).rows[0].d,'2026-07-10')
      await assert.rejects(asUser(db,ADMIN,"select coupon_history_start('NOVO5')"))
      // vínculo que só começa no futuro não é o dono atual
      await db.query("insert into coupon_links(code,creator_id,valid_from,valid_to) values('LIVRE7',$1,'2099-01-01','2099-12-31')",[B])
      const futuro=await asUser<{ c:{ code:string }[] }>(db,ADMIN,"select coupon_sales('2026-07-01','2026-07-31','livres') as c")
      assert.ok(futuro[0].c.some(c => c.code==='LIVRE7'))
    })
    await t.test('condições por creator: sem comissão, primeiras vendas de graça e valor incompatível',async () => {
      // creator próprio, para a conta não depender das vendas dos outros testes
      const C='00000000-0000-0000-0000-000000000020'
      await db.exec(`insert into auth.users values ('${C}');
        insert into profiles(id,name,email,role,permissions,partner_since,pays_commission,free_sales)
        values ('${C}','Contrato Antigo','antigo@example.test','embaixador','{}','2026-10-01',true,2);
        insert into rates(creator_id,kind,value,valid_from) values ('${C}','pct',10,'2026-10-01');
        insert into coupon_links(code,creator_id,valid_from) values ('C10','${C}','2026-10-01');`)
      await save(db,[order(801,'2026-10-01','pago',100,'C10'),order(802,'2026-10-02','cancelado',100,'C10'),
        order(803,'2026-10-03','pago',100,'C10'),order(804,'2026-10-04','pago',100,'C10')])
      // as 2 primeiras vendas PAGAS não contam (cancelada não ocupa vaga); da 3ª em diante conta
      const linhas=await asUser<{ id:number;commission:string }>(db,ADMIN,'select id,commission from sales_lines where creator_id=$1 order by id',[C])
      assert.deepEqual(linhas.map(l => [l.id,Number(l.commission)]),[[801,0],[802,0],[803,0],[804,10]])
      // sem comissão: zera a conta e o % deixa de aparecer
      await asUser(db,ADMIN,'select set_creator_terms($1,$2::jsonb)',[C,JSON.stringify({ paysCommission:false })])
      const zerado=await asUser<{ c:string;pct:string }>(db,ADMIN,'select coalesce(sum(commission),0) as c,max(pct) as pct from sales_lines where creator_id=$1',[C])
      assert.equal(Number(zerado[0].c),0)
      assert.equal(Number(zerado[0].pct),0)
      // valor precisa combinar com as condições, e o creator não mexe nas próprias
      await assert.rejects(asUser(db,ADMIN,"insert into rates(creator_id,kind,value,valid_from) values($1,'pct',10,'2026-11-01')",[C]),/condições/)
      await assert.rejects(asUser(db,C,'select set_creator_terms($1,$2::jsonb)',[C,JSON.stringify({ freeSales:0 })]))
      await assert.rejects(asUser(db,ADMIN,'select set_creator_terms($1,$2::jsonb)',[ADMIN,JSON.stringify({ freeSales:0 })]),/ADM/)
      // fechamento só existe para quem recebe comissão
      await asUser(db,ADMIN,'select set_creator_terms($1,$2::jsonb)',[C,JSON.stringify({ paysCommission:true })])
      assert.equal(Number((await asUser<{ n:number }>(db,null,"select run_closings('2026-12-05') as n",[],'service_role'))[0].n)>0,true)
      assert.equal((await asUser(db,ADMIN,'select * from closures where creator_id=$1',[C])).length>0,true)
    })
    await t.test('dono: acesso total, não sai, não perde permissão; remover pessoa preserva histórico',async () => {
      await db.exec(`insert into auth.users values ('${OWNER}');
        insert into profiles(id,name,email,role,permissions,is_owner,username,password_set) values
        ('${OWNER}','fixture-owner-01','fixture-test-01@example.invalid','adm',array['gerir_admins','gerir_creators','calendario','relatorios','pagamentos'],true,'fixture-owner-01',true)`)
      await assert.rejects(asUser(db,ADMIN,'select set_profile_access($1,false)',[OWNER]),/dono do portal/)
      await assert.rejects(asUser(db,ADMIN,"select set_profile_access($1,null,array['calendario'])",[OWNER]),/dono do portal/)
      await assert.rejects(db.query('delete from profiles where id=$1',[OWNER]),/não pode ser removido/)
      await assert.rejects(db.query('delete from auth.users where id=$1',[OWNER]),/não pode ser removido/)
      await assert.rejects(asUser(db,ADMIN,'update profiles set is_owner=true where id=$1',[LIMITED]))
      await assert.rejects(db.query("insert into auth.users values ('00000000-0000-0000-0000-000000000099');insert into profiles(id,name,email,role,is_owner) values('00000000-0000-0000-0000-000000000099','X','x@example.test','adm',true)"))
      await assert.rejects(db.query("update profiles set username='fixture-owner-01' where id=$1",[OWNER]),/profiles_username_format/)
      // ADM que pagou/criou algo pode ser removido; o registro fica sem autor
      await db.query("insert into posts(title,type_id,starts_at,starts_on,ends_on,audience,created_by) values('Autor sai','livre',now(),'2026-09-01','2026-09-01','influencer',$1)",[LIMITED])
      await db.query('delete from auth.users where id=$1',[LIMITED])
      assert.equal((await db.query<{ created_by:string|null }>("select created_by from posts where title='Autor sai'")).rows[0].created_by,null)
      assert.equal((await db.query('select 1 from login_attempts')).rows.length,0)
      await assert.rejects(asUser(db,OWNER,'select * from login_attempts'))
    })
  } finally { await db.close() }
})
