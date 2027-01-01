-- Fim do contrato do creator (opcional, informativo: não desativa o acesso nem os pagamentos).
alter table public.profiles add column if not exists contract_end date;
alter table public.profiles drop constraint if exists profiles_contract_end_check;
alter table public.profiles add constraint profiles_contract_end_check
  check (contract_end is null or contract_end >= partner_since);
