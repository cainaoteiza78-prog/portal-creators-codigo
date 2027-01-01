-- Cota de conteúdo do mês e envio de produto.
--   · o creator diz QUAL formato postou (quando o post é "livre", ele escolhe)
--   · a cota do mês (ex.: 4 stories + 1 reels) decide o produto do mês SEGUINTE
--   · o 1º mês de parceria é garantido (não teve mês anterior para cumprir)

alter table public.deliveries add column if not exists posted_type_id text references public.content_types (id);

-- envio liberado pelo ADM, um por creator e mês
create table if not exists public.product_shipments (
  creator_id uuid not null references public.profiles (id) on delete cascade,
  month date not null check (extract(day from month) = 1),
  released_at date not null default public.today_br(),
  released_by uuid references public.profiles (id),
  primary key (creator_id, month)
);

alter table public.product_shipments enable row level security;
drop policy if exists product_shipments_select on public.product_shipments;
create policy product_shipments_select on public.product_shipments for select to authenticated
  using (creator_id = (select auth.uid()) or (select public.is_admin()));
drop policy if exists active_access on public.product_shipments;
create policy active_access on public.product_shipments as restrictive for all to authenticated
  using ((select public.is_active())) with check ((select public.is_active()));
revoke all on public.product_shipments from anon, authenticated;
grant select on public.product_shipments to authenticated;
grant all on public.product_shipments to service_role;

-- o creator registra o formato junto com o arquivo (a versão sem formato sai de cena)
drop function if exists public.submit_delivery(uuid,jsonb);
create or replace function public.submit_delivery(p_post uuid, p_files jsonb, p_type text default null) returns text
language plpgsql security definer set search_path = public as $$
declare v_needs boolean; v_status delivery_status; v_post_type text; v_type text; f jsonb;
begin
  if not public.is_active() then raise exception 'Acesso inativo' using errcode='42501'; end if;
  if p_files is null or jsonb_typeof(p_files) <> 'array' or jsonb_array_length(p_files) = 0 then
    raise exception 'Anexe pelo menos um arquivo' using errcode='P0001';
  end if;
  select needs_approval into v_needs from profiles where id = auth.uid();

  select type_id into v_post_type from posts where id = p_post;
  if v_post_type is null then raise exception 'Post não encontrado' using errcode='P0001'; end if;
  -- post livre: quem posta escolhe o formato; post com formato definido: vale o do post
  if v_post_type = 'livre' then
    v_type := nullif(trim(coalesce(p_type,'')),'');
    if v_type is null then raise exception 'Escolha o que você postou (story, reels…)' using errcode='P0001'; end if;
    if v_type = 'livre' or not exists (select 1 from content_types where id = v_type) then
      raise exception 'Formato inválido' using errcode='P0001';
    end if;
  else
    v_type := v_post_type;
  end if;

  v_status := case when v_needs then 'enviado' else 'publicado' end::delivery_status;
  update deliveries set status = v_status, sent_at = now(), review_comment = null, posted_type_id = v_type
  where post_id = p_post and creator_id = auth.uid() and status in ('pendente','devolvido');
  if not found then raise exception 'Entrega não encontrada ou já enviada' using errcode='P0001'; end if;

  delete from delivery_files where post_id = p_post and creator_id = auth.uid();
  for f in select * from jsonb_array_elements(p_files) loop
    insert into delivery_files (post_id, creator_id, path, mime, bytes)
    values (p_post, auth.uid(), f->>'path', f->>'mime', (f->>'bytes')::bigint);
  end loop;
  return v_status::text;
end $$;

-- Quanto o creator já postou no mês. Conta o que está publicado (ou aprovado esperando publicar),
-- pelo mês em que a entrega foi registrada, em horário de Brasília.
create or replace function public.content_counts(p_creator uuid, p_month date) returns jsonb
language sql stable security invoker set search_path = public as $$
  select coalesce(jsonb_object_agg(t, n), '{}'::jsonb) from (
    select coalesce(d.posted_type_id, p.type_id) as t, count(*) as n
    from deliveries d join posts p on p.id = d.post_id
    where d.creator_id = p_creator and d.status in ('publicado','aprovado')
      and d.sent_at is not null
      and date_trunc('month', (d.sent_at at time zone 'America/Sao_Paulo')::date) = p_month
    group by 1
  ) x
$$;

/** Situação da cota de um creator num mês: o que postou, o que precisa e se bateu. */
create or replace function public.quota_status(p_creator uuid, p_month date) returns jsonb
language plpgsql stable security invoker set search_path = public as $$
declare p profiles; c jsonb; s int; r int;
begin
  perform require_access(p_creator);
  if extract(day from p_month) <> 1 then raise exception 'Mês inválido' using errcode='P0001'; end if;
  select * into strict p from profiles where id = p_creator and role <> 'adm';
  c := content_counts(p_creator, p_month);
  s := coalesce((c->>'story')::int, 0);
  r := coalesce((c->>'reels')::int, 0);
  return jsonb_build_object('month', to_char(p_month,'YYYY-MM'), 'counts', c,
    'quotaStories', p.quota_stories, 'quotaReels', p.quota_reels, 'stories', s, 'reels', r,
    'met', s >= p.quota_stories and r >= p.quota_reels);
end $$;

-- Envio de produto do mês: quem tem direito, por quê, e se o ADM já liberou.
create or replace function public.month_shipments(p_month date) returns jsonb
language plpgsql stable security invoker set search_path = public as $$
declare anterior date;
begin
  perform require_access(null,'gerir_creators');
  if extract(day from p_month) <> 1 then raise exception 'Mês inválido' using errcode='P0001'; end if;
  anterior := (p_month - interval '1 month')::date;
  return (select coalesce(jsonb_agg(linha order by nome), '[]'::jsonb) from (
    select p.name as nome, jsonb_build_object(
      'creator', jsonb_build_object('id',p.id,'name',p.name,'role',p.role),
      'rule', p.product_rule,
      'previous', case when p.product_rule = 'cota' then jsonb_build_object('month', to_char(anterior,'YYYY-MM'),
          'counts', content_counts(p.id, anterior),
          'quotaStories', p.quota_stories, 'quotaReels', p.quota_reels,
          'stories', coalesce((content_counts(p.id,anterior)->>'story')::int,0),
          'reels', coalesce((content_counts(p.id,anterior)->>'reels')::int,0),
          'met', coalesce((content_counts(p.id,anterior)->>'story')::int,0) >= p.quota_stories
             and coalesce((content_counts(p.id,anterior)->>'reels')::int,0) >= p.quota_reels)
        end,
      'primeiroMes', date_trunc('month',p.partner_since) = p_month,
      'entitled', case p.product_rule
        when 'sempre' then true
        when 'manual' then false
        else date_trunc('month',p.partner_since) = p_month
          or (coalesce((content_counts(p.id,anterior)->>'story')::int,0) >= p.quota_stories
              and coalesce((content_counts(p.id,anterior)->>'reels')::int,0) >= p.quota_reels) end,
      'releasedAt', (select released_at from product_shipments s where s.creator_id = p.id and s.month = p_month)
    ) as linha
    from profiles p
    where p.role <> 'adm' and p.active and date_trunc('month',p.partner_since) <= p_month
  ) x);
end $$;

-- ADM libera (ou desfaz) o envio do mês
create or replace function public.set_shipment(p_creator uuid, p_month date, p_released boolean) returns void
language plpgsql security invoker set search_path = public as $$
begin
  perform require_access(null,'gerir_creators');
  if extract(day from p_month) <> 1 then raise exception 'Mês inválido' using errcode='P0001'; end if;
  if p_released then
    insert into product_shipments (creator_id, month, released_by) values (p_creator, p_month, auth.uid())
    on conflict (creator_id, month) do nothing;
  else
    delete from product_shipments where creator_id = p_creator and month = p_month;
  end if;
end $$;

grant insert, delete on public.product_shipments to authenticated;
drop policy if exists product_shipments_write on public.product_shipments;
create policy product_shipments_write on public.product_shipments for all to authenticated
  using ((select public.has_perm('gerir_creators'))) with check ((select public.has_perm('gerir_creators')));

revoke all on function public.content_counts(uuid,date) from public, anon;
revoke all on function public.quota_status(uuid,date) from public, anon;
revoke all on function public.month_shipments(date) from public, anon;
revoke all on function public.set_shipment(uuid,date,boolean) from public, anon;
grant execute on function public.content_counts(uuid,date) to authenticated;
grant execute on function public.quota_status(uuid,date) to authenticated;
grant execute on function public.month_shipments(date) to authenticated;
grant execute on function public.set_shipment(uuid,date,boolean) to authenticated;
alter function public.content_counts(uuid,date) set search_path = pg_catalog, public;
alter function public.quota_status(uuid,date) set search_path = pg_catalog, public;
alter function public.month_shipments(date) set search_path = pg_catalog, public;
alter function public.set_shipment(uuid,date,boolean) set search_path = pg_catalog, public;
