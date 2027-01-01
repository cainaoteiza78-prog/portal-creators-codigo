-- Embaixador pode postar no dia que quiser (está no contrato): ele mesmo lança o post que fez por conta própria.
-- O post é de um dia, formato livre, e só tem a entrega dele: a regra de leitura de posts (ADM ou quem tem entrega)
-- já garante que só ele e os gestores enxergam. O envio do conteúdo segue o caminho normal (submit_delivery).
alter table public.posts add column if not exists own boolean not null default false;

create or replace function public.create_own_post(p_input jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_title text := nullif(trim(coalesce(p_input->>'title','')),'');
  v_raw text := p_input->>'day';
  v_day date;
begin
  if not public.is_active() then raise exception 'Acesso inativo' using errcode='42501'; end if;
  if not exists(select 1 from profiles where id = auth.uid() and role = 'embaixador') then
    raise exception 'Só embaixador lança post por conta própria' using errcode='42501';
  end if;
  if coalesce(v_raw,'') !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'Escolha o dia do post' using errcode='P0001'; end if;
  begin
    v_day := v_raw::date;
  exception when invalid_datetime_format or datetime_field_overflow then
    raise exception 'Escolha o dia do post' using errcode='P0001';
  end;
  insert into posts(title,type_id,starts_at,starts_on,ends_on,audience,description,created_by,own)
    values(coalesce(v_title,'Post por conta própria'),'livre',v_day::timestamp at time zone 'America/Sao_Paulo',v_day,v_day,
      'embaixador',coalesce(trim(p_input->>'description'),''),auth.uid(),true)
    returning id into v_id;
  insert into deliveries(post_id,creator_id) values(v_id,auth.uid());
  return v_id;
end $$;

-- desfaz o lançamento quando o envio do conteúdo falha (só o próprio post, ainda sem nada enviado)
create or replace function public.discard_own_post(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from posts p where p.id = p_id and p.own and p.created_by = auth.uid()
    and exists(select 1 from deliveries d where d.post_id = p.id and d.creator_id = auth.uid() and d.status = 'pendente');
end $$;

revoke all on function public.create_own_post(jsonb) from public, anon;
grant execute on function public.create_own_post(jsonb) to authenticated;
alter function public.create_own_post(jsonb) set search_path = pg_catalog, public;
revoke all on function public.discard_own_post(uuid) from public, anon;
grant execute on function public.discard_own_post(uuid) to authenticated;
alter function public.discard_own_post(uuid) set search_path = pg_catalog, public;
