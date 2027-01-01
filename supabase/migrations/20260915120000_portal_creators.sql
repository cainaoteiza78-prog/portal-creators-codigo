-- =============================================================================
-- Estrutura inicial do portal de criadores.
--
-- Supabase PRÓPRIO, separado do estoque. Aqui não entra dado de cliente:
-- de cada pedido só número, data, status, cupom e valores.
--
-- Regras que moram no banco (e por isso valem para qualquer tela ou script):
--   · cada creator enxerga só as próprias linhas (RLS)
--   · não dá para desativar o último ADM; ninguém concede permissão que não tem
--   · um cupom ativo por creator; o mesmo código não fica com duas pessoas ao mesmo tempo
--   · comissão do embaixador fecha no 3º dia útil do mês seguinte e não muda depois;
--     o que mudar em mês fechado vira ajuste no próximo fechamento
-- =============================================================================

-- ---------------------------------------------------------------------- tipos
create type public.user_role as enum ('adm', 'influencer', 'embaixador');
create type public.order_status as enum ('pendente', 'pago', 'cancelado', 'reembolsado');
create type public.delivery_status as enum ('pendente', 'enviado', 'aprovado', 'devolvido');
create type public.audience as enum ('influencer', 'embaixador');

-- ------------------------------------------------------------------- tabelas
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  email text not null unique,
  role public.user_role not null,
  active boolean not null default true,
  handle text,
  permissions text[] not null default '{}'
    check (permissions <@ array['gerir_admins', 'gerir_creators', 'calendario', 'relatorios', 'pagamentos']::text[]),
  -- início da parceria: a partir deste mês a comissão é fechada
  partner_since date not null default current_date,
  created_at timestamptz not null default now()
);

-- Valores com vigência: mudar hoje não reescreve meses anteriores.
create table public.rates (
  id bigint generated always as identity primary key,
  creator_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('pct', 'fixed')),
  value numeric(12, 2) not null check (value >= 0 and (kind <> 'pct' or value <= 100)),
  valid_from date not null,
  created_at timestamptz not null default now(),
  unique (creator_id, kind, valid_from)
);

-- Cada creator tem o próprio cupom. As vendas com ele são as vendas do creator.
create table public.coupon_links (
  id bigint generated always as identity primary key,
  code text not null check (length(code) > 0 and code = upper(code)),
  creator_id uuid not null references public.profiles (id) on delete cascade,
  valid_from date not null,
  valid_to date,
  check (valid_to is null or valid_to >= valid_from)
);
create unique index coupon_links_one_active_per_creator on public.coupon_links (creator_id) where valid_to is null;
create unique index coupon_links_one_active_per_code on public.coupon_links (code) where valid_to is null;

-- Pedido mínimo (sem cliente). id = id do pedido na Nuvemshop.
create table public.orders (
  id bigint primary key,
  number bigint not null,
  created_at timestamptz not null,
  order_date date not null,                 -- data em horário de Brasília
  status public.order_status not null,
  status_changed_at timestamptz,
  coupon text check (coupon is null or coupon = upper(coupon)),
  products numeric(12, 2) not null,         -- valor dos produtos
  discount numeric(12, 2) not null,         -- descontos (cupom, promoção, Pix)
  shipping numeric(12, 2) not null,         -- frete cobrado (fica fora da comissão)
  total numeric(12, 2) not null,            -- total pago pelo cliente
  source_updated_at timestamptz,
  synced_at timestamptz not null default now()
);
create index orders_coupon_date on public.orders (coupon, order_date);

-- Fechamento da comissão do embaixador (congelado).
create table public.closures (
  id bigint generated always as identity primary key,
  creator_id uuid not null references public.profiles (id) on delete cascade,
  month date not null check (extract(day from month) = 1),
  closed_at date not null,
  base numeric(12, 2) not null default 0,
  adjustments numeric(12, 2) not null default 0,
  total numeric(12, 2) not null default 0,
  paid_at date,
  paid_by uuid references public.profiles (id),
  unique (creator_id, month)
);

create table public.closure_lines (
  closure_id bigint not null references public.closures (id) on delete cascade,
  order_id bigint not null references public.orders (id),
  kind text not null check (kind in ('venda', 'ajuste')),
  value numeric(12, 2) not null,            -- venda: comissão do pedido · ajuste: diferença
  accounted numeric(12, 2) not null,        -- comissão já contabilizada do pedido após este fechamento
  reason text,
  primary key (closure_id, order_id)
);

-- Fixo do influencer: sem fechamento, o ADM só marca como pago.
create table public.fixed_payments (
  creator_id uuid not null references public.profiles (id) on delete cascade,
  month date not null check (extract(day from month) = 1),
  value numeric(12, 2) not null,
  paid_at date not null,
  paid_by uuid references public.profiles (id),
  primary key (creator_id, month)
);

create table public.content_types (
  id text primary key,
  name text not null
);
insert into public.content_types (id, name) values
  ('story', 'Story'), ('reels', 'Reels'), ('feed', 'Feed'), ('tiktok', 'TikTok');

create table public.posts (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(trim(title)) > 0),
  type_id text not null references public.content_types (id),
  starts_at timestamptz not null,
  audience public.audience not null,
  description text not null default '',
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now()
);

create table public.deliveries (
  post_id uuid not null references public.posts (id) on delete cascade,
  creator_id uuid not null references public.profiles (id) on delete cascade,
  status public.delivery_status not null default 'pendente',
  link text,
  sent_at timestamptz,
  review_comment text,
  reviewed_by uuid references public.profiles (id),
  primary key (post_id, creator_id)
);

create table public.audit_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor_id uuid,
  action text not null,
  detail jsonb
);

-- Estado das sincronizações (só servidor).
create table public.sync_state (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

-- ------------------------------------------------------------ datas e feriados
create function public.easter_date(y int) returns date
language plpgsql immutable as $$
declare
  a int := y % 19;  b int := y / 100;  c int := y % 100;
  d int := b / 4;   e int := b % 4;    f int := (b + 8) / 25;
  g int := (b - f + 1) / 3;            h int := (19 * a + b - d - g + 15) % 30;
  i int := c / 4;   k int := c % 4;    l int := (32 + 2 * e + 2 * i - h - k) % 7;
  m int := (a + 11 * h + 22 * l) / 451;
begin
  return make_date(y, (h + l - 7 * m + 114) / 31, ((h + l - 7 * m + 114) % 31) + 1);
end $$;

-- Feriados nacionais (lei): fixos + Sexta-feira Santa. Carnaval e Corpus Christi são ponto facultativo.
create function public.is_holiday(d date) returns boolean
language sql immutable as $$
  select (extract(month from d)::int, extract(day from d)::int) in
           ((1, 1), (4, 21), (5, 1), (9, 7), (10, 12), (11, 2), (11, 15), (11, 20), (12, 25))
      or d = public.easter_date(extract(year from d)::int) - 2
$$;

create function public.is_business_day(d date) returns boolean
language sql immutable as $$
  select extract(isodow from d) < 6 and not public.is_holiday(d)
$$;

-- Dia em que o mês fecha: 3º dia útil do mês seguinte.
create function public.closing_date(p_month date, p_nth int default 3) returns date
language plpgsql immutable as $$
declare
  d date := (make_date(extract(year from p_month)::int, extract(month from p_month)::int, 1) + interval '1 month')::date;
  n int := 0;
begin
  if p_nth < 1 or p_nth > 31 then
    raise exception 'Dia útil inválido' using errcode = 'P0001';
  end if;
  loop
    if public.is_business_day(d) then
      n := n + 1;
      if n = p_nth then return d; end if;
    end if;
    d := d + 1;
  end loop;
end $$;

create function public.today_br() returns date
language sql stable as $$ select (now() at time zone 'America/Sao_Paulo')::date $$;

-- -------------------------------------------------------------- acesso (helpers)
create function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'adm' and active)
$$;

create function public.has_perm(p text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'adm' and active and p = any (permissions)
  )
$$;

-- ------------------------------------------------------------------- cálculo
create function public.rate_at(p_creator uuid, p_kind text, p_date date) returns numeric
language sql stable security definer set search_path = public as $$
  select r.value from public.rates r
  where r.creator_id = p_creator and r.kind = p_kind and r.valid_from <= p_date
  order by r.valid_from desc limit 1
$$;

-- Dono do cupom na data do pedido.
create function public.coupon_owner(p_code text, p_date date) returns uuid
language sql stable security definer set search_path = public as $$
  select l.creator_id from public.coupon_links l
  where l.code = upper(p_code) and l.valid_from <= p_date and (l.valid_to is null or p_date <= l.valid_to)
  limit 1
$$;

-- Comissão = (produtos − descontos) × % vigente na data do pedido. Só pedido pago conta.
create function public.order_commission(o public.orders, p_creator uuid) returns numeric
language sql stable security definer set search_path = public as $$
  select case when o.status = 'pago'
    then round((o.products - o.discount) * coalesce(public.rate_at(p_creator, 'pct', o.order_date), 0) / 100, 2)
    else 0 end
$$;

-- Linhas de um fechamento: vendas do mês + ajustes de meses já fechados.
create function public.compute_closing_lines(p_creator uuid, p_month date)
returns table (order_id bigint, kind text, value numeric, accounted numeric, reason text)
language sql stable security definer set search_path = public as $$
  with first_month as (
    select coalesce(min(k.month), p_month) as m from public.closures k where k.creator_id = p_creator
  ),
  owned as (
    select o.*, public.order_commission(o, p_creator) as cur
    from public.orders o
    where o.coupon is not null
      and public.coupon_owner(o.coupon, o.order_date) = p_creator
      and o.order_date >= (select m from first_month)
      and o.order_date < (p_month + interval '1 month')::date
  )
  select w.id, 'venda'::text, w.cur, w.cur, null::text
  from owned w
  where w.order_date >= p_month
  union all
  select w.id, 'ajuste'::text, w.cur - coalesce(prev.accounted, 0), w.cur,
    case
      when w.status in ('cancelado', 'reembolsado') then 'pedido ' || w.status::text
      when w.status = 'pendente' then 'pagamento pendente'
      when prev.accounted is null then 'venda registrada depois do fechamento'
      when prev.accounted = 0 then 'pagamento confirmado depois do fechamento'
      else 'mudança de %'
    end
  from owned w
  left join lateral (
    select l.accounted
    from public.closure_lines l
    join public.closures k on k.id = l.closure_id
    where k.creator_id = p_creator and l.order_id = w.id and k.month < p_month
    order by k.month desc
    limit 1
  ) prev on true
  where w.order_date < p_month
    and w.cur <> coalesce(prev.accounted, 0)
$$;

-- Fecha todo mês cujo 3º dia útil já chegou. Idempotente: rodar de novo não duplica.
create function public.run_closings(p_today date default null) returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_today date := coalesce(p_today, public.today_br());
  c record;
  v_month date;
  v_closure bigint;
  n int := 0;
begin
  perform pg_advisory_xact_lock(hashtext('run_closings'));
  for c in select id, partner_since from public.profiles where role = 'embaixador' order by id loop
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

-- Prévia de um mês (aberto ou fechado) para a tela. Creator só vê o próprio.
create function public.month_preview(p_creator uuid, p_month date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  k public.closures;
  v jsonb;
begin
  if not exists (select 1 from public.profiles where id=auth.uid() and active)
     or not (p_creator = auth.uid() or public.is_admin()) then
    raise exception 'Sem acesso a esse creator' using errcode = '42501';
  end if;
  select * into k from public.closures where creator_id = p_creator and month = p_month;
  if found then
    select jsonb_build_object(
      'month', k.month, 'closes_at', k.closed_at, 'closed', true, 'paid_at', k.paid_at,
      'base', k.base, 'adjustments', k.adjustments, 'total', k.total,
      'lines', coalesce(jsonb_agg(to_jsonb(l) - 'closure_id'), '[]'::jsonb))
    into v from public.closure_lines l where l.closure_id = k.id;
    return v;
  end if;
  select jsonb_build_object(
    'month', p_month, 'closes_at', public.closing_date(p_month), 'closed', false, 'paid_at', null,
    'base', coalesce(sum(x.value) filter (where x.kind = 'venda'), 0),
    'adjustments', coalesce(sum(x.value) filter (where x.kind = 'ajuste'), 0),
    'total', coalesce(sum(x.value), 0),
    'lines', coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb))
  into v from public.compute_closing_lines(p_creator, p_month) x;
  return v;
end $$;

-- ------------------------------------------------------------ gravação (servidor)
-- Upsert vindo do webhook/conferência. Estado mais antigo nunca sobrescreve o mais novo.
create function public.upsert_orders(p_orders jsonb) returns integer
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  insert into public.orders as o (
    id, number, created_at, order_date, status, status_changed_at, coupon,
    products, discount, shipping, total, source_updated_at, synced_at)
  select (x ->> 'id')::bigint, (x ->> 'number')::bigint, (x ->> 'created_at')::timestamptz,
         (x ->> 'order_date')::date, (x ->> 'status')::public.order_status,
         nullif(x ->> 'status_changed_at', '')::timestamptz, nullif(upper(x ->> 'coupon'), ''),
         (x ->> 'products')::numeric, (x ->> 'discount')::numeric, (x ->> 'shipping')::numeric,
         (x ->> 'total')::numeric, nullif(x ->> 'source_updated_at', '')::timestamptz, now()
  from jsonb_array_elements(p_orders) x
  where length(trim(coalesce(x->>'coupon',''))) > 0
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

-- ------------------------------------------------------------ ações de tela
create function public.mark_posted(p_post uuid, p_link text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.profiles where id = auth.uid() and active and role <> 'adm') then
    raise exception 'Sem acesso a essa entrega' using errcode = '42501';
  end if;
  if trim(coalesce(p_link, '')) !~ '^https://[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?\.[A-Za-z]{2,}(:[0-9]{1,5})?([/?#][^[:space:]]*)?$' then
    raise exception 'Cole o link completo do post (começando com https://)' using errcode = 'P0001';
  end if;
  update public.deliveries set status = 'enviado', link = trim(p_link), sent_at = now(), review_comment = null
  where post_id = p_post and creator_id = auth.uid() and status in ('pendente', 'devolvido');
  if not found then
    raise exception 'Entrega não encontrada ou já enviada' using errcode = 'P0001';
  end if;
end $$;

create function public.mark_closure_paid(p_closure bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.has_perm('pagamentos') then
    raise exception 'Você não tem permissão para marcar pagamentos' using errcode = '42501';
  end if;
  update public.closures set paid_at = public.today_br(), paid_by = auth.uid()
  where id = p_closure and paid_at is null;
  if not found then
    raise exception 'Fechamento não encontrado ou já pago' using errcode = 'P0001';
  end if;
end $$;

create function public.mark_fixed_paid(p_creator uuid, p_month date) returns void
language plpgsql security definer set search_path = public as $$
declare v numeric;
begin
  if not public.has_perm('pagamentos') then
    raise exception 'Você não tem permissão para marcar pagamentos' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles where id = p_creator and role = 'influencer') then
    raise exception 'Só influencer tem valor fixo' using errcode = 'P0001';
  end if;
  if extract(day from p_month) <> 1 then
    raise exception 'Mês inválido' using errcode = 'P0001';
  end if;
  v := coalesce(public.rate_at(p_creator, 'fixed', (p_month + interval '1 month' - interval '1 day')::date), 0);
  insert into public.fixed_payments (creator_id, month, value, paid_at, paid_by)
  values (p_creator, p_month, v, public.today_br(), auth.uid())
  on conflict (creator_id, month) do nothing;
end $$;

-- ------------------------------------------------------------------ travas
create function public.guard_profiles() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_mine text[];
begin
  perform pg_advisory_xact_lock(hashtext('guard_profiles'));
  if tg_op in ('UPDATE', 'DELETE') and old.role = 'adm' and old.active then
    if (tg_op = 'DELETE' or not new.active or new.role <> 'adm')
       and not exists (select 1 from public.profiles where role = 'adm' and active and id <> old.id) then
      raise exception 'Não dá para desativar o último ADM' using errcode = 'P0001';
    end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;

  if new.role <> 'adm' then
    new.permissions := '{}';
  elsif auth.uid() is not null then
    select permissions into v_mine from public.profiles where id = auth.uid();
    if exists (
      select unnest(new.permissions)
      except select unnest(case when tg_op = 'UPDATE' then old.permissions else '{}'::text[] end)
      except select unnest(coalesce(v_mine, '{}'::text[]))
    ) then
      raise exception 'Você não pode conceder uma permissão que não tem' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;

create trigger profiles_guard before insert or update or delete on public.profiles
for each row execute function public.guard_profiles();

create function public.guard_coupon_links() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform pg_advisory_xact_lock(hashtext('guard_coupon_links'));
  if not exists (select 1 from public.profiles where id = new.creator_id and role <> 'adm') then
    raise exception 'Cupom só pode ser vinculado a creator' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from public.coupon_links l
    where l.code = new.code and l.id <> new.id
      and l.valid_from <= coalesce(new.valid_to, 'infinity'::date)
      and new.valid_from <= coalesce(l.valid_to, 'infinity'::date)
  ) then
    raise exception 'O cupom % já está vinculado a outra pessoa nesse período', new.code using errcode = 'P0001';
  end if;
  return new;
end $$;

create trigger coupon_links_guard before insert or update on public.coupon_links
for each row execute function public.guard_coupon_links();

create function public.audit_row() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.audit_log (actor_id, action, detail)
  values (auth.uid(), tg_table_name || '.' || lower(tg_op),
          case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end);
  return coalesce(new, old);
end $$;

create trigger profiles_audit after insert or update or delete on public.profiles
for each row execute function public.audit_row();
create trigger rates_audit after insert or update or delete on public.rates
for each row execute function public.audit_row();
create trigger coupon_links_audit after insert or update or delete on public.coupon_links
for each row execute function public.audit_row();
create trigger closures_paid_audit after update on public.closures
for each row when (old.paid_at is distinct from new.paid_at) execute function public.audit_row();
create trigger fixed_payments_audit after insert on public.fixed_payments
for each row execute function public.audit_row();

-- --------------------------------------------------------------------- RLS
alter table public.profiles enable row level security;
alter table public.rates enable row level security;
alter table public.coupon_links enable row level security;
alter table public.orders enable row level security;
alter table public.closures enable row level security;
alter table public.closure_lines enable row level security;
alter table public.fixed_payments enable row level security;
alter table public.content_types enable row level security;
alter table public.posts enable row level security;
alter table public.deliveries enable row level security;
alter table public.audit_log enable row level security;
alter table public.sync_state enable row level security;

create policy profiles_select on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_admin());
create policy profiles_update on public.profiles for update to authenticated
  using ((role = 'adm' and public.has_perm('gerir_admins')) or (role <> 'adm' and public.has_perm('gerir_creators')))
  with check ((role = 'adm' and public.has_perm('gerir_admins')) or (role <> 'adm' and public.has_perm('gerir_creators')));

create policy rates_select on public.rates for select to authenticated
  using (creator_id = auth.uid() or public.is_admin());
create policy rates_write on public.rates for all to authenticated
  using (public.has_perm('gerir_creators')) with check (public.has_perm('gerir_creators'));

create policy coupon_links_select on public.coupon_links for select to authenticated
  using (creator_id = auth.uid() or public.is_admin());
create policy coupon_links_write on public.coupon_links for all to authenticated
  using (public.has_perm('gerir_creators')) with check (public.has_perm('gerir_creators'));

create policy orders_select on public.orders for select to authenticated
  using (
    public.is_admin()
    or exists (
      select 1 from public.coupon_links l
      where l.creator_id = auth.uid() and l.code = orders.coupon
        and l.valid_from <= orders.order_date and (l.valid_to is null or orders.order_date <= l.valid_to)
    )
  );

create policy closures_select on public.closures for select to authenticated
  using (creator_id = auth.uid() or public.is_admin());
create policy closure_lines_select on public.closure_lines for select to authenticated
  using (exists (select 1 from public.closures k where k.id = closure_id and (k.creator_id = auth.uid() or public.is_admin())));
create policy fixed_payments_select on public.fixed_payments for select to authenticated
  using (creator_id = auth.uid() or public.is_admin());

create policy content_types_select on public.content_types for select to authenticated using (true);
create policy content_types_write on public.content_types for all to authenticated
  using (public.has_perm('calendario')) with check (public.has_perm('calendario'));

create policy posts_select on public.posts for select to authenticated
  using (public.is_admin() or exists (select 1 from public.deliveries d where d.post_id = posts.id and d.creator_id = auth.uid()));
create policy posts_write on public.posts for all to authenticated
  using (public.has_perm('calendario')) with check (public.has_perm('calendario'));

create policy deliveries_select on public.deliveries for select to authenticated
  using (creator_id = auth.uid() or public.is_admin());
create policy deliveries_write on public.deliveries for all to authenticated
  using (public.has_perm('calendario')) with check (public.has_perm('calendario'));

create policy audit_log_select on public.audit_log for select to authenticated using (public.is_admin());
-- sync_state: sem policy = só o servidor (service role)

-- ------------------------------------------------------------------ grants
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;
revoke execute on all functions in schema public from public, anon, authenticated;

grant execute on function
  public.is_admin(), public.has_perm(text), public.easter_date(int), public.is_holiday(date),
  public.is_business_day(date), public.closing_date(date, int), public.today_br(),
  public.month_preview(uuid, date), public.mark_posted(uuid, text),
  public.mark_closure_paid(bigint), public.mark_fixed_paid(uuid, date)
to authenticated;

grant execute on all functions in schema public to service_role;
