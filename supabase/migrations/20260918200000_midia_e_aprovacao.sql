-- Entrega de conteúdo por ARQUIVO (foto ou vídeo) no lugar do link, e aprovação antes de publicar.
-- Fluxo de quem tem aprovação (needs_approval):
--   pendente → (creator manda o arquivo) enviado → (ADM) aprovado → (creator publica) publicado
--                                                 ↘ devolvido → creator manda de novo
-- Quem não tem aprovação: pendente → (creator registra o que postou) publicado.

alter type public.delivery_status add value if not exists 'publicado';

-- arquivos de uma entrega (o arquivo em si fica no Storage, bucket "entregas")
create table if not exists public.delivery_files (
  id bigint generated always as identity primary key,
  post_id uuid not null,
  creator_id uuid not null,
  /** caminho no bucket: <creator_id>/<post_id>/<arquivo> */
  path text not null unique,
  mime text not null,
  bytes bigint not null check (bytes > 0),
  created_at timestamptz not null default now(),
  foreign key (post_id, creator_id) references public.deliveries (post_id, creator_id) on delete cascade
);
create index if not exists delivery_files_entrega on public.delivery_files (post_id, creator_id);

alter table public.delivery_files enable row level security;
drop policy if exists delivery_files_select on public.delivery_files;
create policy delivery_files_select on public.delivery_files for select to authenticated
  using (creator_id = (select auth.uid()) or (select public.is_admin()));
drop policy if exists delivery_files_insert on public.delivery_files;
create policy delivery_files_insert on public.delivery_files for insert to authenticated
  with check (creator_id = (select auth.uid()));
drop policy if exists delivery_files_delete on public.delivery_files;
create policy delivery_files_delete on public.delivery_files for delete to authenticated
  using (creator_id = (select auth.uid()) or (select public.is_admin()));
drop policy if exists active_access on public.delivery_files;
create policy active_access on public.delivery_files as restrictive for all to authenticated
  using ((select public.is_active())) with check ((select public.is_active()));

revoke all on public.delivery_files from anon, authenticated;
grant select, insert, delete on public.delivery_files to authenticated;
grant all on public.delivery_files to service_role;
grant usage, select on sequence public.delivery_files_id_seq to authenticated;

-- o creator manda o conteúdo: vai para aprovação, ou já fica publicado se ele não passa por aprovação
-- security definer como o antigo mark_posted: quem escreve na entrega é a função, não o creator
create or replace function public.submit_delivery(p_post uuid, p_files jsonb) returns text
language plpgsql security definer set search_path = public as $$
declare v_needs boolean; v_status delivery_status; f jsonb;
begin
  if not public.is_active() then raise exception 'Acesso inativo' using errcode='42501'; end if;
  if p_files is null or jsonb_typeof(p_files) <> 'array' or jsonb_array_length(p_files) = 0 then
    raise exception 'Anexe pelo menos um arquivo' using errcode='P0001';
  end if;
  select needs_approval into v_needs from profiles where id = auth.uid();
  v_status := case when v_needs then 'enviado' else 'publicado' end::delivery_status;

  update deliveries set status = v_status, sent_at = now(), review_comment = null
  where post_id = p_post and creator_id = auth.uid() and status in ('pendente','devolvido');
  if not found then raise exception 'Entrega não encontrada ou já enviada' using errcode='P0001'; end if;

  -- reenvio depois de devolvido: os arquivos antigos saem da lista
  delete from delivery_files where post_id = p_post and creator_id = auth.uid();
  for f in select * from jsonb_array_elements(p_files) loop
    insert into delivery_files (post_id, creator_id, path, mime, bytes)
    values (p_post, auth.uid(), f->>'path', f->>'mime', (f->>'bytes')::bigint);
  end loop;
  return v_status::text;
end $$;

-- ADM aprova ou devolve com comentário
create or replace function public.review_delivery(p_post uuid, p_creator uuid, p_ok boolean, p_comment text default null) returns void
language plpgsql security invoker set search_path = public as $$
begin
  perform require_access(null,'calendario');
  if not p_ok and coalesce(trim(p_comment),'') = '' then
    raise exception 'Escreva o que precisa mudar' using errcode='P0001';
  end if;
  update deliveries set status = (case when p_ok then 'aprovado' else 'devolvido' end)::delivery_status,
    review_comment = nullif(trim(p_comment),''), reviewed_by = auth.uid()
  where post_id = p_post and creator_id = p_creator and status = 'enviado';
  if not found then raise exception 'Entrega não está aguardando aprovação' using errcode='P0001'; end if;
end $$;

-- creator avisa que publicou (link é opcional)
create or replace function public.mark_published(p_post uuid, p_link text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_active() then raise exception 'Acesso inativo' using errcode='42501'; end if;
  update deliveries set status = 'publicado'::delivery_status, link = nullif(trim(p_link),'')
  where post_id = p_post and creator_id = auth.uid() and status = 'aprovado';
  if not found then raise exception 'Essa entrega ainda não foi aprovada' using errcode='P0001'; end if;
end $$;

revoke all on function public.submit_delivery(uuid,jsonb) from public, anon;
revoke all on function public.review_delivery(uuid,uuid,boolean,text) from public, anon;
revoke all on function public.mark_published(uuid,text) from public, anon;
grant execute on function public.submit_delivery(uuid,jsonb) to authenticated;
grant execute on function public.review_delivery(uuid,uuid,boolean,text) to authenticated;
grant execute on function public.mark_published(uuid,text) to authenticated;
alter function public.submit_delivery(uuid,jsonb) set search_path = pg_catalog, public;
alter function public.review_delivery(uuid,uuid,boolean,text) set search_path = pg_catalog, public;
alter function public.mark_published(uuid,text) set search_path = pg_catalog, public;
