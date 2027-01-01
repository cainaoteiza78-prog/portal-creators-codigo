-- Contas reais: senha definida no primeiro acesso, dono do portal e remoção de pessoas.

-- ------------------------------------------------------------------ perfis
alter table public.profiles add column is_owner boolean not null default false;
alter table public.profiles add column password_set boolean not null default false;
alter table public.profiles add column username text;
alter table public.profiles add constraint profiles_username_format check (username is null or username ~ '^[a-z0-9._-]{3,30}$');
create unique index profiles_username_key on public.profiles (username) where username is not null;
-- um dono só, e ele é ADM
create unique index profiles_one_owner on public.profiles ((true)) where is_owner;
alter table public.profiles add constraint profiles_owner_is_adm check (not is_owner or role = 'adm');

-- O dono nunca é desativado, rebaixado, removido nem perde permissões.
-- Só o servidor (sem auth.uid()) marca/desmarca o dono.
create or replace function public.guard_profiles() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_mine text[];
begin
  perform pg_advisory_xact_lock(hashtext('guard_profiles'));
  if tg_op in ('UPDATE', 'DELETE') and old.is_owner then
    if tg_op = 'DELETE' then
      raise exception 'O dono do portal não pode ser removido' using errcode = 'P0001';
    end if;
    if not new.active or new.role <> 'adm'
       or not (new.permissions @> array['gerir_admins','gerir_creators','calendario','relatorios','pagamentos']::text[]) then
      raise exception 'O dono do portal sempre tem acesso total' using errcode = 'P0001';
    end if;
  end if;
  if tg_op in ('INSERT', 'UPDATE') and auth.uid() is not null
     and new.is_owner is distinct from (case when tg_op = 'UPDATE' then old.is_owner else false end) then
    raise exception 'Só o servidor define o dono do portal' using errcode = '42501';
  end if;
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

-- ------------------------------------------- remover pessoa sem quebrar histórico
-- quem pagou / criou / revisou vira "ninguém"; o registro continua.
alter table public.closures drop constraint closures_paid_by_fkey,
  add constraint closures_paid_by_fkey foreign key (paid_by) references public.profiles (id) on delete set null;
alter table public.fixed_payments drop constraint fixed_payments_paid_by_fkey,
  add constraint fixed_payments_paid_by_fkey foreign key (paid_by) references public.profiles (id) on delete set null;
alter table public.posts drop constraint posts_created_by_fkey,
  add constraint posts_created_by_fkey foreign key (created_by) references public.profiles (id) on delete set null;
alter table public.deliveries drop constraint deliveries_reviewed_by_fkey,
  add constraint deliveries_reviewed_by_fkey foreign key (reviewed_by) references public.profiles (id) on delete set null;

-- ------------------------------------------------ tentativas de login (só servidor)
create table public.login_attempts (
  key text primary key,
  failures int not null default 0,
  locked_until timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.login_attempts enable row level security;
revoke all on public.login_attempts from anon, authenticated;
-- ninguém do navegador lê ou grava; a service role ignora RLS
create policy login_attempts_none on public.login_attempts for select to authenticated using (false);
