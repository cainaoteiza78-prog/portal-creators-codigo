-- Influencer NUNCA vê dados de vendas (pedidos, faturamento, métricas). Só o que tem a receber, posts e pagamentos.
-- A trava fica no banco: mesmo chamando a API direto, o influencer não lê pedidos.

-- pedidos: além do ADM, só o EMBAIXADOR dono do cupom
drop policy orders_select on public.orders;
create policy orders_select on public.orders for select to authenticated using (
  (select public.is_admin()) or exists (
    select 1 from public.coupon_links l
    join public.profiles p on p.id = l.creator_id
    where l.creator_id = (select auth.uid()) and p.role = 'embaixador' and l.code = orders.coupon
      and l.valid_from <= orders.order_date and (l.valid_to is null or orders.order_date <= l.valid_to)
  ));

-- relatório de vendas: influencer recebe erro de permissão (inclusive sobre si mesmo)
create or replace function public.creator_sales(p_creator uuid,p_from date,p_to date,p_limit int default 50,p_offset int default 0) returns jsonb
language plpgsql stable security invoker set search_path = public as $$
declare result jsonb;
begin
  perform require_access(p_creator);
  if not public.is_admin() and exists (select 1 from profiles where id = auth.uid() and role = 'influencer') then
    raise exception 'Você não tem permissão para essa operação' using errcode = '42501';
  end if;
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
