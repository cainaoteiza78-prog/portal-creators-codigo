import { PGlite } from '@electric-sql/pglite'
import { readFileSync,readdirSync } from 'node:fs'

export const ADMIN='00000000-0000-0000-0000-000000000001'
export const A='00000000-0000-0000-0000-000000000002'
export const B='00000000-0000-0000-0000-000000000003'
export const LIMITED='00000000-0000-0000-0000-000000000004'
export const FIXED='00000000-0000-0000-0000-000000000005'

export async function database(options: { legacyPost?: boolean } = {}) {
  const db = new PGlite()
  await db.exec(`create schema auth;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as
      $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
    create role anon; create role authenticated; create role service_role bypassrls;
    grant usage on schema auth to anon,authenticated,service_role;
    grant execute on function auth.uid() to anon,authenticated,service_role;`)
  // o schema storage não existe no PGlite: a migração do bucket é só do Supabase
  for (const name of readdirSync('supabase/migrations').filter(f => f.endsWith('.sql') && !f.endsWith('_storage_entregas.sql')).sort()) {
    if (options.legacyPost && name.endsWith('_post_periods.sql')) {
      await db.exec(`insert into posts(title,type_id,starts_at,audience)
        values('Post legado','story','2026-09-01T02:30:00Z','influencer')`)
    }
    await db.exec(readFileSync(`supabase/migrations/${name}`,'utf8'))
  }
  await db.exec(`insert into auth.users values ('${ADMIN}'),('${A}'),('${B}'),('${LIMITED}'),('${FIXED}');
    insert into profiles(id,name,email,role,permissions,partner_since,pays_commission,pays_fixed,needs_approval,product_rule,quota_stories,quota_reels) values
    ('${ADMIN}','Admin','admin@example.test','adm',array['gerir_admins','gerir_creators','calendario','relatorios','pagamentos'],'2026-08-01',false,false,false,'manual',0,0),
    ('${A}','Creator A','a@example.test','embaixador','{}','2026-08-01',true,false,false,'cota',4,1),
    ('${B}','Creator B','b@example.test','embaixador','{}','2026-08-01',true,false,false,'cota',4,1),
    ('${LIMITED}','Limitado','limited@example.test','adm',array['gerir_admins','gerir_creators'],'2026-08-01',false,false,false,'manual',0,0),
    ('${FIXED}','Influencer','fixed@example.test','influencer','{}','2026-08-01',false,true,true,'sempre',0,0);
    insert into rates(creator_id,kind,value,valid_from) values
    ('${A}','pct',10,'2026-08-01'),('${A}','pct',12,'2026-09-01'),
    ('${B}','pct',10,'2026-08-01'),('${FIXED}','fixed',500,'2026-08-01');
    insert into coupon_links(code,creator_id,valid_from) values ('A10','${A}','2026-08-01'),('B10','${B}','2026-08-01');`)
  return db
}

export async function asUser<T>(db:PGlite,id:string|null,sql:string,params:unknown[] = [],role='authenticated') {
  return db.transaction(async tx => {
    await tx.exec(`set local role ${role}`)
    await tx.query("select set_config('request.jwt.claim.sub',$1,true)",[id ?? ''])
    return (await tx.query<T>(sql,params)).rows
  })
}
export function order(id:number,date:string,status='pago',products=100,coupon='A10',updated='2026-09-01T12:00:00Z') {
  return { id,number:51000+id,created_at:`${date}T12:00:00Z`,order_date:date,status,coupon,
    products,discount:0,shipping:6,total:products+6,source_updated_at:updated,status_changed_at:updated }
}
export async function save(db:PGlite,rows:ReturnType<typeof order>[]) {
  return asUser<{ n:number }>(db,null,'select upsert_orders($1::jsonb) as n',[JSON.stringify(rows)],'service_role')
}
