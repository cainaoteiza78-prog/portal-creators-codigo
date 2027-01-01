-- Post de embaixador é sempre de UM dia: a loja escolhe o dia e ele aparece no calendário só nesse dia.
-- Período (de/até) continua existindo só para influencer.
-- Os posts de embaixador que foram gravados como período passam a valer no primeiro dia.
update public.posts set ends_on = starts_on where audience = 'embaixador' and ends_on <> starts_on;

alter table public.posts drop constraint if exists posts_embaixador_um_dia;
alter table public.posts add constraint posts_embaixador_um_dia check (audience <> 'embaixador' or ends_on = starts_on);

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
  -- embaixador: um dia só
  if p_input->>'audience' = 'embaixador' then end_date:=start_date; end if;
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

create or replace function public.update_post(p_id uuid, p_input jsonb) returns void
language plpgsql security invoker set search_path = public as $$
declare
  v_audience text;
  v_title text := trim(coalesce(p_input->>'title',''));
  start_raw text := p_input->>'startsOn';
  end_raw text := p_input->>'endsOn';
  start_date date;
  end_date date;
  type_value text := nullif(trim(p_input->>'typeId'),'');
  ids uuid[];
  creator uuid;
  v_name text;
begin
  perform require_access(null,'calendario');
  select audience::text into v_audience from posts where id = p_id for update;
  if v_audience is null then raise exception 'Post não encontrado' using errcode='P0001'; end if;
  if p_input ? 'audience' and p_input->>'audience' <> v_audience then
    raise exception 'O público do post não pode mudar' using errcode='P0001';
  end if;
  if v_title = '' then raise exception 'Dê um título ao post' using errcode='P0001'; end if;
  if coalesce(start_raw,'') !~ '^\d{4}-\d{2}-\d{2}$'
     or coalesce(end_raw,'') !~ '^\d{4}-\d{2}-\d{2}$' then
    raise exception 'Escolha a data do post' using errcode='P0001';
  end if;
  begin
    start_date := start_raw::date;
    end_date := end_raw::date;
  exception when invalid_datetime_format or datetime_field_overflow then
    raise exception 'Escolha a data do post' using errcode='P0001';
  end;
  if end_date < start_date then
    raise exception 'O fim do período não pode ser antes do início' using errcode='P0001';
  end if;
  -- embaixador: um dia só
  if v_audience = 'embaixador' then end_date := start_date; end if;
  if type_value is null or not exists(select 1 from content_types where id = type_value) then
    raise exception 'Escolha o tipo do post' using errcode='P0001';
  end if;

  update posts set title = v_title, type_id = type_value,
    starts_at = start_date::timestamp at time zone 'America/Sao_Paulo', starts_on = start_date, ends_on = end_date,
    description = coalesce(p_input->>'description','')
  where id = p_id;

  select coalesce(array_agg(distinct value::uuid),'{}') into ids
  from jsonb_array_elements_text(coalesce(p_input->'creatorIds','[]'::jsonb));

  -- só sai quem ainda não mandou nada: entrega enviada é comprovação e conta na cota
  select p.name into v_name from deliveries d join profiles p on p.id = d.creator_id
  where d.post_id = p_id and not (d.creator_id = any(ids)) and d.status <> 'pendente'
  order by p.name limit 1;
  if v_name is not null then
    raise exception '% já enviou conteúdo neste post e não pode ser retirado', v_name using errcode='P0001';
  end if;
  delete from deliveries where post_id = p_id and not (creator_id = any(ids));

  -- quem já estava continua como está (mesmo com o acesso desativado depois); só o novo é conferido
  for creator in select unnest(ids) except select creator_id from deliveries where post_id = p_id loop
    if not exists(select 1 from profiles where id = creator and active and role::text = v_audience) then
      raise exception 'Creator inválido para esse público' using errcode='P0001';
    end if;
    insert into deliveries(post_id,creator_id) values(p_id,creator);
  end loop;
end $$;
