-- Quem não passa por aprovação comprova o post com o ARQUIVO ou com o LINK: pelo menos um dos dois.
-- Antes o arquivo era obrigatório e o link opcional.
-- Quem passa por aprovação continua mandando o arquivo (é ele que o ADM confere antes de publicar).
create or replace function public.submit_delivery(p_post uuid, p_files jsonb, p_type text default null, p_link text default null) returns text
language plpgsql security definer set search_path = public as $$
declare v_needs boolean; v_status delivery_status; v_post_type text; v_type text; v_link text; v_files jsonb; f jsonb;
begin
  if not public.is_active() then raise exception 'Acesso inativo' using errcode='42501'; end if;
  select needs_approval into v_needs from profiles where id = auth.uid();

  v_files := case when p_files is not null and jsonb_typeof(p_files) = 'array' then p_files else '[]'::jsonb end;
  -- o link só faz sentido para quem já postou; quem manda para aprovação informa depois
  v_link := nullif(trim(coalesce(p_link,'')),'');
  if v_link is not null and v_link !~* '^https://[^/\s]+\.[^/\s]+' then
    raise exception 'O link tem que começar com https://.' using errcode='P0001';
  end if;
  if v_needs then
    if jsonb_array_length(v_files) = 0 then raise exception 'Anexe pelo menos um arquivo' using errcode='P0001'; end if;
  elsif jsonb_array_length(v_files) = 0 and v_link is null then
    raise exception 'Anexe o arquivo ou informe o link do post' using errcode='P0001';
  end if;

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
  update deliveries set status = v_status, sent_at = now(), review_comment = null, posted_type_id = v_type,
    link = case when v_needs then link else v_link end
  where post_id = p_post and creator_id = auth.uid() and status in ('pendente','devolvido');
  if not found then raise exception 'Entrega não encontrada ou já enviada' using errcode='P0001'; end if;

  delete from delivery_files where post_id = p_post and creator_id = auth.uid();
  for f in select * from jsonb_array_elements(v_files) loop
    insert into delivery_files (post_id, creator_id, path, mime, bytes)
    values (p_post, auth.uid(), f->>'path', f->>'mime', (f->>'bytes')::bigint);
  end loop;
  return v_status::text;
end $$;

revoke all on function public.submit_delivery(uuid,jsonb,text,text) from public, anon;
grant execute on function public.submit_delivery(uuid,jsonb,text,text) to authenticated;
alter function public.submit_delivery(uuid,jsonb,text,text) set search_path = pg_catalog, public;
