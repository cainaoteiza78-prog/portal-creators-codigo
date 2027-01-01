-- Cupons da loja acompanhados pelo portal.
-- Só os cupons desta lista (escolhidos pelo dono) têm pedidos guardados e métricas.
-- A partir de um cupom da lista o ADM cria o creator já vinculado a ele.

create table public.store_coupons (
  code text primary key check (code = upper(code) and length(trim(code)) between 1 and 60),
  nuvemshop_id bigint unique,
  discount_type text not null default 'percentage' check (discount_type in ('percentage', 'absolute', 'shipping')),
  discount_value numeric(12, 2) not null default 0 check (discount_value >= 0),
  active boolean not null default true,
  added_at timestamptz not null default now(),
  synced_at timestamptz
);

alter table public.store_coupons enable row level security;
create policy store_coupons_select on public.store_coupons for select to authenticated using ((select public.is_admin()));
create policy active_access on public.store_coupons as restrictive for all to authenticated
  using ((select public.is_active())) with check ((select public.is_active()));
revoke all on public.store_coupons from anon, authenticated;
grant select on public.store_coupons to authenticated;

-- Todo cupom vinculado a um creator entra na lista (mesmo se vinculado à mão).
create function public.track_linked_coupon() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.store_coupons (code) values (new.code) on conflict (code) do nothing;
  return new;
end $$;
create trigger coupon_links_track after insert or update of code on public.coupon_links
for each row execute function public.track_linked_coupon();
insert into public.store_coupons (code) select distinct code from public.coupon_links on conflict do nothing;

-- Pedidos: só guarda os que usam um cupom da lista (pedido já gravado continua sendo atualizado).
create or replace function public.upsert_orders(p_orders jsonb) returns integer
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  insert into public.orders as o (
    id, number, created_at, order_date, status, status_changed_at, coupon,
    products, discount, shipping, total, source_updated_at, synced_at)
  select (x ->> 'id')::bigint, (x ->> 'number')::bigint, (x ->> 'created_at')::timestamptz,
         (x ->> 'order_date')::date, (x ->> 'status')::public.order_status,
         nullif(x ->> 'status_changed_at', '')::timestamptz, nullif(upper(trim(x ->> 'coupon')), ''),
         (x ->> 'products')::numeric, (x ->> 'discount')::numeric, (x ->> 'shipping')::numeric,
         (x ->> 'total')::numeric, nullif(x ->> 'source_updated_at', '')::timestamptz, now()
  from jsonb_array_elements(p_orders) x
  where length(trim(coalesce(x->>'coupon',''))) > 0
    and (exists (select 1 from public.store_coupons c where c.code = upper(trim(x ->> 'coupon')))
         or exists (select 1 from public.orders e where e.id = (x ->> 'id')::bigint))
  on conflict (id) do update set
    number = excluded.number,
    created_at = excluded.created_at,
    order_date = excluded.order_date,
    status = excluded.status,
    status_changed_at = case when o.status = excluded.status then o.status_changed_at
                             else coalesce(excluded.status_changed_at, now()) end,
    coupon = excluded.coupon,
    products = excluded.products,
    discount = excluded.discount,
    shipping = excluded.shipping,
    total = excluded.total,
    source_updated_at = excluded.source_updated_at,
    synced_at = now()
  where o.source_updated_at is null
     or excluded.source_updated_at >= o.source_updated_at;
  get diagnostics n = row_count;
  return n;
end $$;

-- Cupons da lista com o creator atual e as vendas do período.
-- p_audience: 'todos' | 'influencer' | 'embaixador' (só cupons vinculados a esse tipo) | 'livres' (sem creator)
create function public.coupon_sales(p_from date, p_to date, p_audience text default 'todos') returns jsonb
language plpgsql stable security invoker set search_path = public as $$
begin
  perform require_access(null, 'relatorios');
  if p_to < p_from or p_audience not in ('todos', 'influencer', 'embaixador', 'livres') then
    raise exception 'Filtro inválido' using errcode = 'P0001';
  end if;
  return (
    with atual as (
      select distinct on (l.code) l.code, p.id, p.name, p.role
      from coupon_links l join profiles p on p.id = l.creator_id
      where l.valid_from <= today_br() and (l.valid_to is null or l.valid_to >= today_br())
      order by l.code, l.valid_from desc
    ), vendas as (
      select o.coupon,
        count(*) filter (where o.status = 'pago') as orders,
        coalesce(sum(o.products) filter (where o.status = 'pago'), 0) as gross,
        coalesce(sum(o.discount) filter (where o.status = 'pago'), 0) as discounts,
        coalesce(sum(o.total) filter (where o.status in ('cancelado', 'reembolsado')), 0) as cancelled,
        coalesce(sum(o.products - o.discount) filter (where o.status = 'pago'), 0) as net,
        coalesce(sum(o.shipping) filter (where o.status = 'pago'), 0) as shipping,
        min(o.order_date) filter (where o.status = 'pago') as first_sale,
        max(o.order_date) filter (where o.status = 'pago') as last_sale
      from orders o
      where o.order_date between p_from and p_to
      group by o.coupon
    )
    select coalesce(jsonb_agg(jsonb_build_object(
      'code', c.code,
      'discountType', c.discount_type,
      'discountValue', c.discount_value,
      'activeInStore', c.active,
      'creator', case when a.id is null then null else jsonb_build_object('id', a.id, 'name', a.name, 'role', a.role) end,
      'orders', coalesce(v.orders, 0),
      'gross', coalesce(v.gross, 0),
      'discounts', coalesce(v.discounts, 0),
      'cancelled', coalesce(v.cancelled, 0),
      'net', coalesce(v.net, 0),
      'shipping', coalesce(v.shipping, 0),
      'total', coalesce(v.net, 0) + coalesce(v.shipping, 0),
      'firstSale', v.first_sale,
      'lastSale', v.last_sale
    ) order by coalesce(v.net, 0) + coalesce(v.shipping, 0) desc, c.code), '[]'::jsonb)
    from store_coupons c
    left join atual a on a.code = c.code
    left join vendas v on v.coupon = c.code
    where p_audience = 'todos'
       or (p_audience = 'livres' and a.id is null)
       or a.role::text = p_audience
  );
end $$;

-- Desde quando o histórico de um cupom pode ir para um creator novo:
-- a primeira venda paga, mas nunca antes do fim do último vínculo desse cupom.
create function public.coupon_history_start(p_code text) returns date
language sql stable security definer set search_path = public as $$
  select greatest(
    (select min(order_date) from orders where coupon = upper(trim(p_code)) and status = 'pago'),
    (select max(valid_to) + 1 from coupon_links where code = upper(trim(p_code)))
  )
$$;
revoke all on function public.coupon_history_start(text) from public, anon, authenticated;
grant execute on function public.coupon_history_start(text) to service_role;

revoke all on function public.coupon_sales(date, date, text) from public, anon;
grant execute on function public.coupon_sales(date, date, text) to authenticated;
revoke all on function public.track_linked_coupon() from public, anon, authenticated;
