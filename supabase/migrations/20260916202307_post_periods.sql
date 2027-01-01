insert into public.content_types (id,name) values ('livre','Post livre')
on conflict (id) do update set name=excluded.name;

alter table public.posts add column starts_on date;
alter table public.posts add column ends_on date;

update public.posts
set starts_on=(starts_at at time zone 'America/Sao_Paulo')::date,
    ends_on=(starts_at at time zone 'America/Sao_Paulo')::date;

alter table public.posts alter column starts_on set not null;
alter table public.posts alter column ends_on set not null;
alter table public.posts add constraint posts_period_valid check (ends_on >= starts_on);

create index posts_audience_period on public.posts (audience,starts_on,ends_on);

create or replace function public.create_post(p_input jsonb) returns uuid
language plpgsql security invoker set search_path=public as $$
declare
  post_id uuid;
  creator uuid;
  start_raw text:=p_input->>'startsOn';
  end_raw text:=p_input->>'endsOn';
  start_date date;
  end_date date;
  type_value text:=nullif(trim(p_input->>'typeId'),'');
begin
  perform require_access(null,'calendario');
  if coalesce(start_raw,'') !~ '^\d{4}-\d{2}-\d{2}$'
     or coalesce(end_raw,'') !~ '^\d{4}-\d{2}-\d{2}$' then
    raise exception 'Escolha a data do post' using errcode='P0001';
  end if;
  begin
    start_date:=start_raw::date;
    end_date:=end_raw::date;
  exception when invalid_datetime_format or datetime_field_overflow then
    raise exception 'Escolha a data do post' using errcode='P0001';
  end;
  if end_date < start_date then
    raise exception 'O fim do período não pode ser antes do início' using errcode='P0001';
  end if;
  if type_value is null or not exists(select 1 from public.content_types where id=type_value) then
    raise exception 'Escolha o tipo do post' using errcode='P0001';
  end if;
  insert into public.posts(title,type_id,starts_at,starts_on,ends_on,audience,description,created_by)
    values(p_input->>'title',type_value,start_date::timestamp at time zone 'America/Sao_Paulo',start_date,end_date,(p_input->>'audience')::audience,
      coalesce(p_input->>'description',''),auth.uid()) returning id into post_id;
  for creator in select distinct value::uuid from jsonb_array_elements_text(p_input->'creatorIds') loop
    if not exists(select 1 from public.profiles where id=creator and active and role::text=p_input->>'audience') then
      raise exception 'Creator inválido para esse público' using errcode='P0001';
    end if;
    insert into public.deliveries(post_id,creator_id) values(post_id,creator);
  end loop;
  return post_id;
end $$;
