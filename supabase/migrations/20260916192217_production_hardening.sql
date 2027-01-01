-- Hardening após os advisors do primeiro deploy real.

-- Evita resolver objetos por um search_path controlado pela sessão.
alter function public.today_br() set search_path = pg_catalog, public;
alter function public.easter_date(int) set search_path = pg_catalog, public;
alter function public.is_holiday(date) set search_path = pg_catalog, public;
alter function public.is_business_day(date) set search_path = pg_catalog, public;
alter function public.closing_date(date,int) set search_path = pg_catalog, public;
alter function public.metrics(jsonb) set search_path = pg_catalog, public;
alter function public.order_json(public.sales_lines) set search_path = pg_catalog, public;

-- Policies FOR ALL também são policies de SELECT. Separar ações evita avaliações duplicadas.
drop policy rates_write on public.rates;
create policy rates_insert on public.rates for insert to authenticated with check ((select public.has_perm('gerir_creators')));
create policy rates_update on public.rates for update to authenticated using ((select public.has_perm('gerir_creators'))) with check ((select public.has_perm('gerir_creators')));
create policy rates_delete on public.rates for delete to authenticated using ((select public.has_perm('gerir_creators')));

drop policy coupon_links_write on public.coupon_links;
create policy coupon_links_insert on public.coupon_links for insert to authenticated with check ((select public.has_perm('gerir_creators')));
create policy coupon_links_update on public.coupon_links for update to authenticated using ((select public.has_perm('gerir_creators'))) with check ((select public.has_perm('gerir_creators')));
create policy coupon_links_delete on public.coupon_links for delete to authenticated using ((select public.has_perm('gerir_creators')));

drop policy content_types_write on public.content_types;
create policy content_types_insert on public.content_types for insert to authenticated with check ((select public.has_perm('calendario')));
create policy content_types_update on public.content_types for update to authenticated using ((select public.has_perm('calendario'))) with check ((select public.has_perm('calendario')));
create policy content_types_delete on public.content_types for delete to authenticated using ((select public.has_perm('calendario')));

drop policy posts_write on public.posts;
create policy posts_insert on public.posts for insert to authenticated with check ((select public.has_perm('calendario')));
create policy posts_update on public.posts for update to authenticated using ((select public.has_perm('calendario'))) with check ((select public.has_perm('calendario')));
create policy posts_delete on public.posts for delete to authenticated using ((select public.has_perm('calendario')));

drop policy deliveries_write on public.deliveries;
create policy deliveries_insert on public.deliveries for insert to authenticated with check ((select public.has_perm('calendario')));
create policy deliveries_update on public.deliveries for update to authenticated using ((select public.has_perm('calendario'))) with check ((select public.has_perm('calendario')));
create policy deliveries_delete on public.deliveries for delete to authenticated using ((select public.has_perm('calendario')));

-- auth.uid() como init plan: calculado uma vez por consulta, não uma vez por linha.
drop policy profiles_select on public.profiles;
create policy profiles_select on public.profiles for select to authenticated
  using (id = (select auth.uid()) or (select public.is_admin()));

drop policy rates_select on public.rates;
create policy rates_select on public.rates for select to authenticated
  using (creator_id = (select auth.uid()) or (select public.is_admin()));

drop policy coupon_links_select on public.coupon_links;
create policy coupon_links_select on public.coupon_links for select to authenticated
  using (creator_id = (select auth.uid()) or (select public.is_admin()));

drop policy orders_select on public.orders;
create policy orders_select on public.orders for select to authenticated using (
  (select public.is_admin()) or exists (
    select 1 from public.coupon_links l
    where l.creator_id = (select auth.uid()) and l.code = orders.coupon
      and l.valid_from <= orders.order_date and (l.valid_to is null or orders.order_date <= l.valid_to)
  ));

drop policy closures_select on public.closures;
create policy closures_select on public.closures for select to authenticated
  using (creator_id = (select auth.uid()) or (select public.is_admin()));

drop policy closure_lines_select on public.closure_lines;
create policy closure_lines_select on public.closure_lines for select to authenticated using (
  exists (select 1 from public.closures k where k.id = closure_id
    and (k.creator_id = (select auth.uid()) or (select public.is_admin()))));

drop policy fixed_payments_select on public.fixed_payments;
create policy fixed_payments_select on public.fixed_payments for select to authenticated
  using (creator_id = (select auth.uid()) or (select public.is_admin()));

drop policy posts_select on public.posts;
create policy posts_select on public.posts for select to authenticated using (
  (select public.is_admin()) or exists (
    select 1 from public.deliveries d where d.post_id = posts.id and d.creator_id = (select auth.uid())));

drop policy deliveries_select on public.deliveries;
create policy deliveries_select on public.deliveries for select to authenticated
  using (creator_id = (select auth.uid()) or (select public.is_admin()));

-- Deixa explícito que sync_state é exclusivo do servidor.
create policy sync_state_service_only on public.sync_state for all to service_role
  using (true) with check (true);

-- Índices das FKs apontadas pelo advisor.
create index closures_paid_by on public.closures (paid_by) where paid_by is not null;
create index deliveries_reviewed_by on public.deliveries (reviewed_by) where reviewed_by is not null;
create index fixed_payments_paid_by on public.fixed_payments (paid_by) where paid_by is not null;
create index posts_created_by on public.posts (created_by) where created_by is not null;
create index posts_type on public.posts (type_id);
