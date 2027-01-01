-- Consultas agregadas usam RLS do chamador, inclusive em views (Postgres 15+).
create function public.is_active() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and active)
$$;

-- Uma policy restritiva impede que usuários desativados continuem usando um JWT válido.
do $$ declare t text; begin
  foreach t in array array['profiles','rates','coupon_links','orders','closures','closure_lines',
    'fixed_payments','content_types','posts','deliveries','audit_log'] loop
    execute format('create policy active_access on public.%I as restrictive for all to authenticated using (public.is_active()) with check (public.is_active())', t);
  end loop;
end $$;

create function public.require_access(p_creator uuid default null, p_permission text default null) returns void
language plpgsql stable security invoker set search_path = public as $$
begin
  if not public.is_active() or
    (p_creator is not null and p_creator <> auth.uid() and not public.is_admin()) or
    (p_permission is not null and not public.has_perm(p_permission)) then
    raise exception 'Você não tem permissão para essa operação' using errcode = '42501';
  end if;
end $$;

create function public.guard_rates() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.profiles where id = new.creator_id and
    ((role = 'embaixador' and new.kind = 'pct') or (role = 'influencer' and new.kind = 'fixed'))) then
    raise exception 'Tipo de valor incompatível com o creator' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger rates_guard before insert or update on public.rates for each row execute function public.guard_rates();

create index rates_creator_date on public.rates (creator_id, kind, valid_from desc);
create index coupon_links_creator_date on public.coupon_links (creator_id, valid_from);
create index closure_lines_order on public.closure_lines (order_id);
create index posts_starts_at on public.posts (starts_at);
create index deliveries_creator on public.deliveries (creator_id, post_id);
create index audit_at on public.audit_log (at desc);

-- Intervalos unitários de texto permitem exclusão GiST sem depender de btree_gist.
-- A constraint também protege inserções concorrentes e transações com snapshot antigo.
create type public.coupon_code_range as range (subtype = text, collation = "C");
alter table public.coupon_links add constraint coupon_links_no_overlap exclude using gist
  ((public.coupon_code_range(code,code,'[]')) with &&, (daterange(valid_from,valid_to,'[]')) with &&);

create view public.sales_lines with (security_invoker = true) as
select o.id, o.number, o.created_at, o.order_date, o.status, o.status_changed_at,
  o.coupon, o.products, o.discount, o.shipping, o.total,
  o.products - o.discount as net, p.id as creator_id, p.name as creator_name, p.role, p.handle,
  case when p.role = 'embaixador' then coalesce(r.value,0) else 0 end as pct,
  case when o.status = 'pago' and p.role = 'embaixador'
    then round((o.products-o.discount)*coalesce(r.value,0)/100,2) else 0 end as commission
from public.orders o
join public.coupon_links l on l.code = o.coupon and l.valid_from <= o.order_date
  and (l.valid_to is null or o.order_date <= l.valid_to)
join public.profiles p on p.id = l.creator_id
left join lateral (select value from public.rates where creator_id = p.id and kind = 'pct'
  and valid_from <= o.order_date order by valid_from desc limit 1) r on true;

create function public.metrics(p_lines jsonb) returns jsonb
language sql immutable as $$
  select jsonb_build_object('revenue',coalesce(sum(total),0),'orders',count(*),
    'ticket',coalesce(round(avg(total),2),0),'net',coalesce(sum(net),0),
    'commission',coalesce(sum(commission),0))
  from jsonb_to_recordset(p_lines) as x(status text,total numeric,net numeric,commission numeric)
  where status = 'pago'
$$;

create function public.sales_series(p_from date,p_to date,p_creator uuid default null,p_audience text default 'todos') returns jsonb
language sql stable security invoker set search_path = public as $$
  with buckets as (
    select d::date as d from generate_series(
      case when p_to-p_from+1 <= 62 then p_from else date_trunc('month',p_from)::date end,
      p_to,case when p_to-p_from+1 <= 62 then interval '1 day' else interval '1 month' end) d
  ), sums as (
    select case when p_to-p_from+1 <= 62 then order_date else date_trunc('month',order_date)::date end as d,
      sum(total) as value from sales_lines where order_date between p_from and p_to and status = 'pago'
      and (p_creator is null or creator_id = p_creator) and (p_audience = 'todos' or role::text = p_audience) group by 1
  )
  select coalesce(jsonb_agg(jsonb_build_object('label',case when p_to-p_from+1 <= 62 then to_char(b.d,'DD')
    else (array['jan','fev','mar','abr','mai','jun','jul','ago','set','out','nov','dez'])[extract(month from b.d)::int] end,
    'value',coalesce(s.value,0)) order by b.d),'[]') from buckets b left join sums s using(d)
$$;

create function public.order_json(s public.sales_lines) returns jsonb
language sql immutable as $$
  select jsonb_build_object('id',s.id,'number',s.number,'createdAt',s.created_at,'date',s.order_date,
    'status',s.status,'statusChangedAt',s.status_changed_at,'coupon',s.coupon,'products',s.products,
    'discount',s.discount,'shipping',s.shipping,'total',s.total,'net',s.net,'pct',s.pct,'commission',s.commission)
$$;

create function public.creator_sales(p_creator uuid,p_from date,p_to date,p_limit int default 50,p_offset int default 0) returns jsonb
language plpgsql stable security invoker set search_path = public as $$
declare result jsonb;
begin
  perform require_access(p_creator);
  if p_to < p_from or p_to-p_from > 36525 or p_limit not between 1 and 500 or p_offset < 0 then
    raise exception 'Período ou paginação inválidos' using errcode = 'P0001';
  end if;
  select jsonb_build_object('metrics',metrics(coalesce(jsonb_agg(to_jsonb(s)),'[]')),'totalOrders',count(*)) into result
    from sales_lines s where creator_id = p_creator and order_date between p_from and p_to;
  return result || jsonb_build_object('series',sales_series(p_from,p_to,p_creator),
    'orders',(select coalesce(jsonb_agg(order_json(s) order by s.created_at desc,s.id desc),'[]') from
      (select * from sales_lines where creator_id = p_creator and order_date between p_from and p_to
       order by created_at desc,id desc limit p_limit offset p_offset) s));
end $$;

create function public.dashboard(p_from date,p_to date,p_audience text default 'todos') returns jsonb
language plpgsql stable security invoker set search_path = public as $$
declare ranking jsonb; totals jsonb;
begin
  perform require_access(null,'relatorios');
  if p_to < p_from or p_to-p_from > 36525 or p_audience not in ('todos','influencer','embaixador') then
    raise exception 'Período ou público inválidos' using errcode = 'P0001';
  end if;
  select metrics(coalesce(jsonb_agg(to_jsonb(s)),'[]')) into totals from sales_lines s
    where order_date between p_from and p_to and (p_audience = 'todos' or role::text = p_audience);
  with rows as (
    select p.id,p.name,p.role,p.handle,
      coalesce((select jsonb_agg(distinct l.code) from coupon_links l where l.creator_id=p.id
        and l.valid_from<=p_to and (l.valid_to is null or l.valid_to>=p_from)),'[]') as coupons,
      (select metrics(coalesce(jsonb_agg(to_jsonb(s)),'[]')) from sales_lines s
        where s.creator_id=p.id and s.order_date between p_from and p_to) as m,
      case when p.role='influencer' then coalesce((select sum(coalesce(r.value,0))
        from generate_series(date_trunc('month',greatest(p_from,p.partner_since)),p_to,interval '1 month') g
        left join lateral (select value from rates where creator_id=p.id and kind='fixed'
          and valid_from<=(g+interval '1 month'-interval '1 day')::date order by valid_from desc limit 1) r on true),0)
      else (select coalesce(sum(commission),0) from sales_lines where creator_id=p.id and order_date between p_from and p_to) end as pay
    from profiles p where p.role<>'adm' and p.partner_since<=p_to and (p_audience='todos' or p.role::text=p_audience)
  ) select coalesce(jsonb_agg(jsonb_build_object('creator',jsonb_build_object('id',id,'name',name,'role',role,'handle',handle),
    'coupons',coupons,'metrics',m,'pay',pay) order by (m->>'revenue')::numeric desc,name),'[]') into ranking from rows;
  return jsonb_build_object('period',jsonb_build_object('from',p_from,'to',p_to),'totals',totals,
    'partnershipCost',(select coalesce(sum((r->>'pay')::numeric),0) from jsonb_array_elements(ranking) r),
    'series',sales_series(p_from,p_to,null,p_audience),'ranking',ranking);
end $$;

create function public.list_creators(p_role text,p_month date) returns jsonb
language plpgsql stable security invoker set search_path = public as $$
begin
  perform require_access(null,'gerir_creators');
  return (select coalesce(jsonb_agg(jsonb_build_object('profile',to_jsonb(p),'coupon',
    (select code from coupon_links where creator_id=p.id and valid_to is null),
    'currentPct',(select value from rates where creator_id=p.id and kind='pct' and valid_from<=today_br() order by valid_from desc limit 1),
    'currentFixed',(select value from rates where creator_id=p.id and kind='fixed' and valid_from<=today_br() order by valid_from desc limit 1),
    'month',(select metrics(coalesce(jsonb_agg(to_jsonb(s)),'[]')) from sales_lines s where creator_id=p.id
      and order_date>=p_month and order_date<(p_month+interval '1 month')::date)) order by name),'[]')
    from profiles p where role::text=p_role);
end $$;

create function public.payment_row(p_creator uuid,p_month date) returns jsonb
language plpgsql stable security invoker set search_path = public as $$
declare p profiles; k closures; f fixed_payments; preview jsonb; base numeric; adjustments jsonb;
begin
  perform require_access(p_creator);
  if extract(day from p_month)<>1 then raise exception 'Mês inválido' using errcode='P0001'; end if;
  select * into strict p from profiles where id=p_creator and role<>'adm';
  if p.role='influencer' then
    select * into f from fixed_payments where creator_id=p_creator and month=p_month;
    base:=coalesce(f.value,(select value from rates where creator_id=p_creator and kind='fixed'
      and valid_from<=(p_month+interval '1 month'-interval '1 day')::date order by valid_from desc limit 1),0);
    return jsonb_build_object('creatorId',p_creator,'month',to_char(p_month,'YYYY-MM'),'base',base,'adjustments','[]'::jsonb,
      'total',base,'closesAt',null,'paidAt',f.paid_at,'state',case when f.paid_at is not null then 'pago'
        when p_month<date_trunc('month',today_br()) then 'a receber' else 'aberto' end);
  end if;
  select * into k from closures where creator_id=p_creator and month=p_month;
  preview:=month_preview(p_creator,p_month);
  select coalesce(jsonb_agg(jsonb_build_object('orderId',o.id,'orderNumber',o.number,
    'orderMonth',to_char(o.order_date,'YYYY-MM'),'value',(l->>'value')::numeric,'reason',l->>'reason') order by o.id),'[]')
    into adjustments from jsonb_array_elements(preview->'lines') l join orders o on o.id=(l->>'order_id')::bigint
    where l->>'kind'='ajuste';
  return jsonb_build_object('creatorId',p_creator,'month',to_char(p_month,'YYYY-MM'),'base',preview->'base',
    'adjustments',adjustments,'total',preview->'total','closesAt',preview->'closes_at','paidAt',k.paid_at,
    'state',case when k.paid_at is not null then 'pago' when k.id is not null then 'a receber' else 'aberto' end);
end $$;

create function public.month_payments(p_month date) returns jsonb
language plpgsql stable security invoker set search_path = public as $$
begin
  perform require_access();
  return jsonb_build_object('month',to_char(p_month,'YYYY-MM'),'closesAt',closing_date(p_month),
    'rows',(select coalesce(jsonb_agg(payment_row(p.id,p_month)||jsonb_build_object('creator',
      jsonb_build_object('id',p.id,'name',p.name,'role',p.role)) order by p.name),'[]')
      from profiles p where p.role<>'adm' and date_trunc('month',p.partner_since)<=p_month));
end $$;

create function public.payment_history(p_creator uuid) returns jsonb
language plpgsql stable security invoker set search_path = public as $$
begin
  perform require_access(p_creator);
  return (select coalesce(jsonb_agg(payment_row(p_creator,g::date) order by g desc),'[]') from profiles p,
    lateral generate_series(date_trunc('month',p.partner_since),date_trunc('month',today_br()),interval '1 month') g
    where p.id=p_creator and p.role<>'adm');
end $$;

create function public.create_post(p_input jsonb) returns uuid
language plpgsql security invoker set search_path = public as $$
declare post_id uuid; creator uuid;
begin
  perform require_access(null,'calendario');
  insert into posts(title,type_id,starts_at,audience,description,created_by)
    values(p_input->>'title',p_input->>'typeId',(p_input->>'startsAt')::timestamptz,
      (p_input->>'audience')::audience,coalesce(p_input->>'description',''),auth.uid()) returning id into post_id;
  for creator in select distinct value::uuid from jsonb_array_elements_text(p_input->'creatorIds') loop
    if not exists(select 1 from profiles where id=creator and active and role::text=p_input->>'audience') then
      raise exception 'Creator inválido para esse público' using errcode='P0001';
    end if;
    insert into deliveries(post_id,creator_id) values(post_id,creator);
  end loop;
  return post_id;
end $$;

create function public.export_orders(p_from date,p_to date,p_audience text default 'todos',p_offset int default 0) returns jsonb
language plpgsql stable security invoker set search_path = public as $$
begin
  perform require_access(null,'relatorios');
  if p_to<p_from or p_audience not in ('todos','influencer','embaixador') or p_offset<0 then
    raise exception 'Filtro inválido' using errcode='P0001';
  end if;
  return (select coalesce(jsonb_agg(order_json(s)||jsonb_build_object('creatorName',s.creator_name)
    order by s.created_at desc,s.id desc),'[]') from (select * from sales_lines
    where order_date between p_from and p_to and (p_audience='todos' or role::text=p_audience)
    order by created_at desc,id desc limit 500 offset p_offset) s);
end $$;

create function public.set_profile_access(p_id uuid,p_active boolean default null,p_permissions text[] default null) returns void
language plpgsql security invoker set search_path = public as $$
declare r user_role;
begin
  select role into r from profiles where id=p_id;
  perform require_access(null,case when r='adm' then 'gerir_admins' else 'gerir_creators' end);
  update profiles set active=coalesce(p_active,active),permissions=coalesce(p_permissions,permissions) where id=p_id;
  if not found then raise exception 'Pessoa não encontrada' using errcode='P0001'; end if;
end $$;

create function public.end_coupon(p_id bigint,p_to date) returns void
language plpgsql security invoker set search_path = public as $$
begin
  perform require_access(null,'gerir_creators');
  if p_to is null then raise exception 'Data inválida' using errcode='P0001'; end if;
  update coupon_links set valid_to=p_to where id=p_id and valid_to is null;
  if not found then raise exception 'Cupom não encontrado ou já encerrado' using errcode='P0001'; end if;
end $$;

create function public.delete_post(p_id uuid) returns void
language plpgsql security invoker set search_path = public as $$
begin
  perform require_access(null,'calendario');
  delete from posts where id=p_id;
  if not found then raise exception 'Post não encontrado' using errcode='P0001'; end if;
end $$;

-- Leitura de todos os dados necessários, escrita somente nas colunas usadas pelo contrato.
grant usage on schema public to authenticated,service_role;
grant select on all tables in schema public to authenticated;
revoke all on public.sync_state from authenticated;
revoke insert,update,delete on public.profiles,public.orders,public.closures,public.closure_lines,public.fixed_payments,public.audit_log from authenticated;
grant update(active,permissions) on public.profiles to authenticated;
grant insert,update,delete on public.rates,public.coupon_links,public.content_types,public.posts,public.deliveries to authenticated;
grant usage,select on all sequences in schema public to authenticated;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
revoke execute on all functions in schema public from public,anon,authenticated;
grant execute on function public.is_active(),public.is_admin(),public.has_perm(text),public.require_access(uuid,text),
  public.coupon_code_range(text,text,text),public.coupon_code_range(text,text),
  public.today_br(),public.easter_date(int),public.is_holiday(date),public.is_business_day(date),public.closing_date(date,int),
  public.metrics(jsonb),public.sales_series(date,date,uuid,text),public.order_json(public.sales_lines),
  public.creator_sales(uuid,date,date,int,int),public.dashboard(date,date,text),public.list_creators(text,date),
  public.month_preview(uuid,date),public.payment_row(uuid,date),public.month_payments(date),public.payment_history(uuid),
  public.mark_posted(uuid,text),public.mark_closure_paid(bigint),public.mark_fixed_paid(uuid,date),public.create_post(jsonb),
  public.export_orders(date,date,text,int),public.set_profile_access(uuid,boolean,text[]),public.end_coupon(bigint,date),public.delete_post(uuid)
to authenticated;
grant execute on all functions in schema public to service_role;
