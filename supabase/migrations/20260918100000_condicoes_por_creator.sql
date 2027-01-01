-- Condições de contrato POR PESSOA. O tipo (influencer/embaixador) passa a ser só o padrão
-- que preenche as condições; o que vale é o que está gravado em cada creator.
--   · pays_commission / pays_fixed: o que ele recebe em dinheiro (pode ser nenhum dos dois)
--   · needs_approval: o conteúdo passa por aprovação antes de publicar
--   · product_rule: 'sempre' (todo mês) · 'cota' (bateu a cota do mês → recebe no mês seguinte) · 'manual'
--   · quota_stories / quota_reels: cota mensal de conteúdo (0 = sem cota)
--   · free_sales: primeiras vendas pagas da parceria que NÃO entram na comissão (contrato antigo: 5)

alter table public.profiles
  add column if not exists pays_commission boolean not null default false,
  add column if not exists pays_fixed boolean not null default false,
  add column if not exists needs_approval boolean not null default false,
  add column if not exists product_rule text not null default 'manual',
  add column if not exists quota_stories int not null default 0,
  add column if not exists quota_reels int not null default 0,
  add column if not exists free_sales int not null default 0;

alter table public.profiles drop constraint if exists profiles_terms_check;
alter table public.profiles add constraint profiles_terms_check check (
  product_rule in ('sempre','cota','manual')
  and quota_stories between 0 and 100 and quota_reels between 0 and 100
  and free_sales between 0 and 1000
);

-- quem já está cadastrado recebe o padrão do seu tipo
update public.profiles set pays_fixed = true, needs_approval = true, product_rule = 'sempre'
  where role = 'influencer' and not pays_fixed and not pays_commission;
update public.profiles set pays_commission = true, product_rule = 'cota', quota_stories = 4, quota_reels = 1
  where role = 'embaixador' and not pays_fixed and not pays_commission;

-- o valor gravado tem que combinar com o que a pessoa recebe (antes era o tipo que mandava)
create or replace function public.guard_rates() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.profiles where id = new.creator_id and
    ((pays_commission and new.kind = 'pct') or (pays_fixed and new.kind = 'fixed'))) then
    raise exception 'Tipo de valor incompatível com as condições do creator' using errcode = 'P0001';
  end if;
  return new;
end $$;

-- Comissão = (produtos − descontos) × % vigente, só para quem recebe comissão e
-- só depois das `free_sales` primeiras vendas pagas da parceria (a 6ª venda é a 1ª que conta).
create or replace function public.order_commission(o public.orders, p_creator uuid) returns numeric
language sql stable security definer set search_path = public as $$
  select case
    when o.status = 'pago' and p.pays_commission and (p.free_sales = 0 or (
      select count(*) from public.orders x
      join public.coupon_links l on l.code = x.coupon and l.creator_id = p_creator
        and l.valid_from <= x.order_date and (l.valid_to is null or x.order_date <= l.valid_to)
      where x.status = 'pago' and (x.order_date, x.id) <= (o.order_date, o.id)) > p.free_sales)
    then round((o.products - o.discount) * coalesce(public.rate_at(p_creator, 'pct', o.order_date), 0) / 100, 2)
    else 0 end
  from public.profiles p where p.id = p_creator
$$;

-- a view aplica a regra das primeiras vendas e só mostra % de quem recebe comissão
create or replace view public.sales_lines with (security_invoker = true) as
select o.id, o.number, o.created_at, o.order_date, o.status, o.status_changed_at,
  o.coupon, o.products, o.discount, o.shipping, o.total,
  o.products - o.discount as net, p.id as creator_id, p.name as creator_name, p.role, p.handle,
  case when p.pays_commission then coalesce(r.value,0) else 0 end as pct,
  -- mesma regra da função order_commission, escrita aqui porque a view roda com o acesso de quem consulta
  case when o.status = 'pago' and p.pays_commission and (p.free_sales = 0 or (
      select count(*) from public.orders x
      join public.coupon_links l2 on l2.code = x.coupon and l2.creator_id = p.id
        and l2.valid_from <= x.order_date and (l2.valid_to is null or x.order_date <= l2.valid_to)
      where x.status = 'pago' and (x.order_date, x.id) <= (o.order_date, o.id)) > p.free_sales)
    then round((o.products - o.discount) * coalesce(r.value,0) / 100, 2) else 0 end as commission
from public.orders o
join public.coupon_links l on l.code = o.coupon and l.valid_from <= o.order_date
  and (l.valid_to is null or o.order_date <= l.valid_to)
join public.profiles p on p.id = l.creator_id
left join lateral (select value from public.rates where creator_id = p.id and kind = 'pct'
  and valid_from <= o.order_date order by valid_from desc limit 1) r on true;

-- fechamento mensal: quem recebe comissão, não "quem é embaixador"
create or replace function public.run_closings(p_today date default null) returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_today date := coalesce(p_today, public.today_br());
  c record;
  v_month date;
  v_closure bigint;
  n int := 0;
begin
  perform pg_advisory_xact_lock(hashtext('run_closings'));
  for c in select id, partner_since from public.profiles where pays_commission order by id loop
    select (max(month) + interval '1 month')::date into v_month from public.closures where creator_id = c.id;
    v_month := coalesce(v_month, make_date(extract(year from c.partner_since)::int, extract(month from c.partner_since)::int, 1));
    while public.closing_date(v_month) <= v_today loop
      insert into public.closures (creator_id, month, closed_at)
      values (c.id, v_month, public.closing_date(v_month))
      returning id into v_closure;

      insert into public.closure_lines (closure_id, order_id, kind, value, accounted, reason)
      select v_closure, x.order_id, x.kind, x.value, x.accounted, x.reason
      from public.compute_closing_lines(c.id, v_month) x;

      update public.closures k set
        base = s.base, adjustments = s.adj, total = s.base + s.adj
      from (
        select coalesce(sum(value) filter (where kind = 'venda'), 0) as base,
               coalesce(sum(value) filter (where kind = 'ajuste'), 0) as adj
        from public.closure_lines where closure_id = v_closure
      ) s
      where k.id = v_closure;

      n := n + 1;
      v_month := (v_month + interval '1 month')::date;
    end loop;
  end loop;
  return n;
end $$;

-- pagamento do mês: comissão fecha; quem não recebe comissão tem valor fixo (ou nada)
create or replace function public.payment_row(p_creator uuid,p_month date) returns jsonb
language plpgsql stable security invoker set search_path = public as $$
declare p profiles; k closures; f fixed_payments; preview jsonb; base numeric; adjustments jsonb;
begin
  perform require_access(p_creator);
  if extract(day from p_month)<>1 then raise exception 'Mês inválido' using errcode='P0001'; end if;
  select * into strict p from profiles where id=p_creator and role<>'adm';
  if not p.pays_commission then
    select * into f from fixed_payments where creator_id=p_creator and month=p_month;
    base:=coalesce(f.value,case when p.pays_fixed then (select value from rates where creator_id=p_creator and kind='fixed'
      and valid_from<=(p_month+interval '1 month'-interval '1 day')::date order by valid_from desc limit 1) end,0);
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

-- custo da parceria no painel: soma o que cada um recebe de fato
create or replace function public.dashboard(p_from date,p_to date,p_audience text default 'todos') returns jsonb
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
      case when p.pays_fixed then coalesce((select sum(coalesce(r.value,0))
        from generate_series(date_trunc('month',greatest(p_from,p.partner_since)),p_to,interval '1 month') g
        left join lateral (select value from rates where creator_id=p.id and kind='fixed'
          and valid_from<=(g+interval '1 month'-interval '1 day')::date order by valid_from desc limit 1) r on true),0)
      else 0 end
      + case when p.pays_commission then (select coalesce(sum(commission),0) from sales_lines
        where creator_id=p.id and order_date between p_from and p_to) else 0 end as pay
    from profiles p where p.role<>'adm' and p.partner_since<=p_to and (p_audience='todos' or p.role::text=p_audience)
  ) select coalesce(jsonb_agg(jsonb_build_object('creator',jsonb_build_object('id',id,'name',name,'role',role,'handle',handle),
    'coupons',coupons,'metrics',m,'pay',pay) order by (m->>'revenue')::numeric desc,name),'[]') into ranking from rows;
  return jsonb_build_object('period',jsonb_build_object('from',p_from,'to',p_to),'totals',totals,
    'partnershipCost',(select coalesce(sum((r->>'pay')::numeric),0) from jsonb_array_elements(ranking) r),
    'series',sales_series(p_from,p_to,null,p_audience),'ranking',ranking);
end $$;

-- ADM muda as condições de um creator
create function public.set_creator_terms(p_id uuid,p_terms jsonb) returns void
language plpgsql security invoker set search_path = public as $$
declare r user_role;
begin
  perform require_access(null,'gerir_creators');
  select role into r from profiles where id=p_id;
  if r is null then raise exception 'Creator não encontrado' using errcode='P0001'; end if;
  if r='adm' then raise exception 'ADM não tem condições de contrato' using errcode='P0001'; end if;
  update profiles set
    pays_commission=coalesce((p_terms->>'paysCommission')::boolean,pays_commission),
    pays_fixed=coalesce((p_terms->>'paysFixed')::boolean,pays_fixed),
    needs_approval=coalesce((p_terms->>'needsApproval')::boolean,needs_approval),
    product_rule=coalesce(p_terms->>'productRule',product_rule),
    quota_stories=coalesce((p_terms->>'quotaStories')::int,quota_stories),
    quota_reels=coalesce((p_terms->>'quotaReels')::int,quota_reels),
    free_sales=coalesce((p_terms->>'freeSales')::int,free_sales)
  where id=p_id;
end $$;

-- a política profiles_update já exige gerir_creators; aqui liberamos só estas colunas
grant update(pays_commission,pays_fixed,needs_approval,product_rule,quota_stories,quota_reels,free_sales)
  on public.profiles to authenticated;

revoke all on function public.set_creator_terms(uuid,jsonb) from public, anon;
grant execute on function public.set_creator_terms(uuid,jsonb) to authenticated;
alter function public.set_creator_terms(uuid,jsonb) set search_path = pg_catalog, public;
alter function public.order_commission(public.orders,uuid) set search_path = pg_catalog, public;

-- a lista de pagamentos precisa saber quem recebe comissão (o fechamento) e quem recebe fixo
create or replace function public.month_payments(p_month date) returns jsonb
language plpgsql stable security invoker set search_path = public as $$
begin
  perform require_access();
  return jsonb_build_object('month',to_char(p_month,'YYYY-MM'),'closesAt',closing_date(p_month),
    'rows',(select coalesce(jsonb_agg(payment_row(p.id,p_month)||jsonb_build_object('creator',
      jsonb_build_object('id',p.id,'name',p.name,'role',p.role,'paysCommission',p.pays_commission,'paysFixed',p.pays_fixed)) order by p.name),'[]')
      from profiles p where p.role<>'adm' and date_trunc('month',p.partner_since)<=p_month));
end $$;
