-- Storage do conteúdo enviado. Arquivo separado porque só existe no Supabase
-- (o banco de teste roda sem o schema storage e pula esta migração).

-- bucket privado do conteúdo enviado (100 MB por arquivo)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('entregas','entregas',false,104857600,
  array['image/jpeg','image/png','image/webp','image/heic','image/heif','video/mp4','video/quicktime','video/webm'])
on conflict (id) do update set public = false, file_size_limit = 104857600,
  allowed_mime_types = excluded.allowed_mime_types;

-- o creator só escreve dentro da pasta dele; ADM lê tudo
drop policy if exists entregas_insert on storage.objects;
create policy entregas_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'entregas' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists entregas_select on storage.objects;
create policy entregas_select on storage.objects for select to authenticated
  using (bucket_id = 'entregas' and ((storage.foldername(name))[1] = (select auth.uid())::text or (select public.is_admin())));
drop policy if exists entregas_delete on storage.objects;
create policy entregas_delete on storage.objects for delete to authenticated
  using (bucket_id = 'entregas' and ((storage.foldername(name))[1] = (select auth.uid())::text or (select public.is_admin())));

