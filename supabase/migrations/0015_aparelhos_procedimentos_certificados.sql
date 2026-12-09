-- =====================================================================
-- Axos Relatórios | migração 0015: Fase 2a da Portaria Inmetro 62/2026
--
-- Cadastros que o cliente cobra na auditoria:
--   - aparelhos com patrimônio, situação e histórico de calibrações;
--   - procedimentos com revisão;
--   - certificados ISO 9712 que não são alterados (renovação é registro novo);
--   - exame de vista anual do inspetor (exigência da ISO 9712).
-- Nada disso é apagado depois de registrado, salvo o que nunca foi usado.
-- A ligação com o laudo e as regras de envio ficam na Fase 2b.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Aparelhos
-- ---------------------------------------------------------------------
alter table public.instruments
  add column if not exists patrimonio   text,
  add column if not exists manufacturer text,
  add column if not exists model        text,
  add column if not exists methods      public.end_method[] not null default '{}',
  add column if not exists situacao     text not null default 'em_uso';

-- A calibração vigente passa a vir do histórico (instrument_calibrations)
alter table public.instruments alter column calibration_valid_until drop not null;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'instruments_situacao_check') then
    alter table public.instruments add constraint instruments_situacao_check
      check (situacao in ('em_uso', 'em_calibracao', 'nao_confiavel', 'fora_de_uso'));
  end if;
end $$;

create unique index if not exists instruments_patrimonio_unico
  on public.instruments (tenant_id, lower(btrim(patrimonio)))
  where patrimonio is not null and btrim(patrimonio) <> '';

comment on column public.instruments.calibration_valid_until is
  'Validade da calibração mais recente; mantida pelo banco a partir de instrument_calibrations';

-- Histórico de calibrações: só inserção
create table if not exists public.instrument_calibrations (
  id                 uuid primary key default gen_random_uuid(),
  tenant_id          uuid not null references public.tenants (id) on delete restrict,
  instrument_id      uuid not null,
  laboratorio        text not null check (btrim(laboratorio) <> ''),
  certificate_number text not null check (btrim(certificate_number) <> ''),
  calibrated_on      date not null,
  valid_until        date not null,
  file_path          text,
  file_sha256        text check (file_sha256 is null or file_sha256 ~ '^[0-9a-f]{64}$'),
  created_by         uuid,
  created_at         timestamptz not null default now(),
  check (valid_until >= calibrated_on),
  foreign key (instrument_id, tenant_id) references public.instruments (id, tenant_id)
);
create index if not exists instrument_calibrations_instrument_idx
  on public.instrument_calibrations (instrument_id, calibrated_on desc);
create index if not exists instrument_calibrations_tenant_idx on public.instrument_calibrations (tenant_id);

-- Quem cadastra é sempre o usuário da sessão; o arquivo fica na pasta da empresa
create or replace function private.calibration_before_insert()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.created_by := auth.uid();
  new.created_at := now();
  new.laboratorio := btrim(new.laboratorio);
  new.certificate_number := btrim(new.certificate_number);
  if new.file_path is not null
     and new.file_path not like new.tenant_id::text || '/calibracoes/%' then
    raise exception 'FILE_PATH_INVALID';
  end if;
  return new;
end $$;

-- A calibração mais recente vira a vigente do aparelho
create or replace function private.calibration_after_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform set_config('axos.calibracao_interna', 'on', true);
  update public.instruments i
     set calibration_valid_until = c.valid_until,
         calibration_certificate = c.certificate_number
    from (select ic.valid_until, ic.certificate_number
            from public.instrument_calibrations ic
           where ic.instrument_id = new.instrument_id
           order by ic.calibrated_on desc, ic.created_at desc
           limit 1) c
   where i.id = new.instrument_id;
  perform set_config('axos.calibracao_interna', 'off', true);
  return null;
end $$;

create or replace function private.registro_imutavel()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'RECORD_IMMUTABLE'
    using hint = 'Registro de evidência: não pode ser alterado nem apagado. Cadastre um novo.';
end $$;

drop trigger if exists instrument_calibrations_before_insert on public.instrument_calibrations;
create trigger instrument_calibrations_before_insert before insert on public.instrument_calibrations
  for each row execute function private.calibration_before_insert();
drop trigger if exists instrument_calibrations_after_insert on public.instrument_calibrations;
create trigger instrument_calibrations_after_insert after insert on public.instrument_calibrations
  for each row execute function private.calibration_after_insert();
drop trigger if exists instrument_calibrations_imutavel on public.instrument_calibrations;
create trigger instrument_calibrations_imutavel before update or delete on public.instrument_calibrations
  for each row execute function private.registro_imutavel();
drop trigger if exists instrument_calibrations_audit on public.instrument_calibrations;
create trigger instrument_calibrations_audit after insert on public.instrument_calibrations
  for each row execute function private.audit_row();

-- A calibração vigente do aparelho só muda pelo histórico
create or replace function private.instruments_calibracao_controlada()
returns trigger language plpgsql set search_path = '' as $$
begin
  if coalesce(current_setting('axos.calibracao_interna', true), 'off') = 'on' then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.calibration_valid_until := null;
    new.calibration_certificate := null;
  elsif new.calibration_valid_until is distinct from old.calibration_valid_until
     or new.calibration_certificate is distinct from old.calibration_certificate then
    raise exception 'CALIBRATION_FROM_HISTORY'
      using hint = 'Cadastre uma nova calibração; a vigente é a mais recente.';
  end if;
  return new;
end $$;

drop trigger if exists instruments_calibracao_controlada on public.instruments;
create trigger instruments_calibracao_controlada before insert or update on public.instruments
  for each row execute function private.instruments_calibracao_controlada();

-- ---------------------------------------------------------------------
-- 2. Procedimentos (cada revisão é um registro; a anterior fica inativa)
-- ---------------------------------------------------------------------
create table if not exists public.procedures (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants (id) on delete restrict,
  code        text not null check (btrim(code) <> ''),
  title       text not null check (btrim(title) <> ''),
  method      public.end_method not null,
  revision    text not null check (btrim(revision) <> ''),
  file_path   text,
  file_sha256 text check (file_sha256 is null or file_sha256 ~ '^[0-9a-f]{64}$'),
  active      boolean not null default true,
  previous_id uuid,
  created_by  uuid,
  created_at  timestamptz not null default now(),
  unique (id, tenant_id),
  foreign key (previous_id, tenant_id) references public.procedures (id, tenant_id)
);
create unique index if not exists procedures_codigo_revisao_unico
  on public.procedures (tenant_id, lower(btrim(code)), lower(btrim(revision)));
create index if not exists procedures_tenant_idx on public.procedures (tenant_id, method) where active;
create index if not exists procedures_previous_idx on public.procedures (previous_id);

create or replace function private.procedures_before_write()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
    new.created_at := now();
    new.active := true;
    new.code := btrim(new.code);
    new.title := btrim(new.title);
    new.revision := btrim(new.revision);
    if new.file_path is not null
       and new.file_path not like new.tenant_id::text || '/procedimentos/%' then
      raise exception 'FILE_PATH_INVALID';
    end if;
    if new.previous_id is not null and not exists (
      select 1 from public.procedures p
       where p.id = new.previous_id and lower(p.code) = lower(new.code) and p.method = new.method
    ) then
      raise exception 'PROCEDURE_PREVIOUS_INVALID'
        using hint = 'A revisão nova precisa ter o mesmo código e o mesmo método da anterior.';
    end if;
    return new;
  end if;
  -- Depois de cadastrado, só se ativa ou desativa
  if (to_jsonb(new) - 'active') is distinct from (to_jsonb(old) - 'active') then
    raise exception 'RECORD_IMMUTABLE'
      using hint = 'Procedimento cadastrado não muda. Para corrigir, cadastre uma nova revisão.';
  end if;
  return new;
end $$;

create or replace function private.procedures_after_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.previous_id is not null then
    update public.procedures set active = false where id = new.previous_id and active;
  end if;
  return null;
end $$;

drop trigger if exists procedures_before_write on public.procedures;
create trigger procedures_before_write before insert or update on public.procedures
  for each row execute function private.procedures_before_write();
drop trigger if exists procedures_after_insert on public.procedures;
create trigger procedures_after_insert after insert on public.procedures
  for each row execute function private.procedures_after_insert();
drop trigger if exists procedures_audit on public.procedures;
create trigger procedures_audit after insert or update or delete on public.procedures
  for each row execute function private.audit_row();

-- ---------------------------------------------------------------------
-- 3. Certificados ISO 9712: não mudam; renovação é registro novo
-- ---------------------------------------------------------------------
alter table public.qualifications add column if not exists renews_id uuid;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'qualifications_renews_fk') then
    alter table public.qualifications add constraint qualifications_renews_fk
      foreign key (renews_id, tenant_id) references public.qualifications (id, tenant_id);
  end if;
end $$;
create index if not exists qualifications_renews_idx on public.qualifications (renews_id);

create or replace function private.qualifications_before_insert()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.cert_number := btrim(new.cert_number);
  new.issuer := btrim(new.issuer);
  if new.renews_id is not null and not exists (
    select 1 from public.qualifications q
     where q.id = new.renews_id and q.user_id = new.user_id and q.method = new.method
  ) then
    raise exception 'QUALIFICATION_RENEWAL_INVALID'
      using hint = 'A renovação precisa ser da mesma pessoa e do mesmo método.';
  end if;
  return new;
end $$;

drop trigger if exists qualifications_before_insert on public.qualifications;
create trigger qualifications_before_insert before insert on public.qualifications
  for each row execute function private.qualifications_before_insert();
drop trigger if exists qualifications_imutavel on public.qualifications;
create trigger qualifications_imutavel before update on public.qualifications
  for each row execute function private.registro_imutavel();
drop policy if exists qualifications_update on public.qualifications;

-- ---------------------------------------------------------------------
-- 4. Exame de vista anual do inspetor
-- LGPD: dado de saúde. Guarda só a data, a validade e quem atestou;
-- sem resultado e sem arquivo. Quem não está apto não tem exame registrado.
-- ---------------------------------------------------------------------
create table if not exists public.vision_exams (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants (id) on delete restrict,
  user_id     uuid not null,
  exam_date   date not null,
  valid_until date generated always as ((exam_date + interval '1 year' - interval '1 day')::date) stored,
  attested_by text not null check (btrim(attested_by) <> ''),
  created_by  uuid,
  created_at  timestamptz not null default now(),
  foreign key (user_id, tenant_id) references public.profiles (id, tenant_id)
);
create index if not exists vision_exams_user_idx on public.vision_exams (user_id, exam_date desc);
create index if not exists vision_exams_tenant_idx on public.vision_exams (tenant_id);
comment on table public.vision_exams is
  'LGPD: dado de saúde do inspetor (exame de vista anual exigido pela ISO 9712); só data, validade e quem atestou';

create or replace function private.vision_exams_before_insert()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.created_by := auth.uid();
  new.created_at := now();
  new.attested_by := btrim(new.attested_by);
  if new.exam_date > current_date then
    raise exception 'VISION_EXAM_FUTURE' using hint = 'A data do exame não pode ser futura.';
  end if;
  return new;
end $$;

drop trigger if exists vision_exams_before_insert on public.vision_exams;
create trigger vision_exams_before_insert before insert on public.vision_exams
  for each row execute function private.vision_exams_before_insert();
drop trigger if exists vision_exams_imutavel on public.vision_exams;
create trigger vision_exams_imutavel before update or delete on public.vision_exams
  for each row execute function private.registro_imutavel();
drop trigger if exists vision_exams_audit on public.vision_exams;
create trigger vision_exams_audit after insert on public.vision_exams
  for each row execute function private.audit_row();

-- ---------------------------------------------------------------------
-- 5. Permissões
-- Cadastrar: administrador e supervisor. Ver: toda a empresa, menos
-- exame de vista (a própria pessoa, administrador e supervisor).
-- ---------------------------------------------------------------------
alter table public.instrument_calibrations enable row level security;
alter table public.procedures             enable row level security;
alter table public.vision_exams           enable row level security;

drop policy if exists instrument_calibrations_select on public.instrument_calibrations;
create policy instrument_calibrations_select on public.instrument_calibrations for select to authenticated
  using (tenant_id = (select private.my_tenant_id()));
drop policy if exists instrument_calibrations_insert on public.instrument_calibrations;
create policy instrument_calibrations_insert on public.instrument_calibrations for insert to authenticated
  with check (tenant_id = (select private.my_tenant_id()) and (select private.is_reviewer()));

drop policy if exists procedures_select on public.procedures;
create policy procedures_select on public.procedures for select to authenticated
  using (tenant_id = (select private.my_tenant_id()));
drop policy if exists procedures_insert on public.procedures;
create policy procedures_insert on public.procedures for insert to authenticated
  with check (tenant_id = (select private.my_tenant_id()) and (select private.is_reviewer()));
drop policy if exists procedures_update on public.procedures;
create policy procedures_update on public.procedures for update to authenticated
  using (tenant_id = (select private.my_tenant_id()) and (select private.is_reviewer()))
  with check (tenant_id = (select private.my_tenant_id()));
drop policy if exists procedures_delete on public.procedures;
create policy procedures_delete on public.procedures for delete to authenticated
  using (tenant_id = (select private.my_tenant_id()) and (select private.is_reviewer()));

drop policy if exists vision_exams_select on public.vision_exams;
create policy vision_exams_select on public.vision_exams for select to authenticated
  using (tenant_id = (select private.my_tenant_id())
         and (user_id = (select auth.uid()) or (select private.is_reviewer())));
drop policy if exists vision_exams_insert on public.vision_exams;
create policy vision_exams_insert on public.vision_exams for insert to authenticated
  with check (tenant_id = (select private.my_tenant_id()) and (select private.is_reviewer()));

revoke all on public.instrument_calibrations, public.procedures, public.vision_exams from anon;
revoke update, delete, truncate on public.instrument_calibrations, public.vision_exams from authenticated;
revoke truncate on public.procedures from authenticated;

-- ---------------------------------------------------------------------
-- 6. Arquivos (certificado de calibração e procedimento)
-- Caminho {tenant_id}/calibracoes/... ou {tenant_id}/procedimentos/...
-- Nunca sobrescrito nem apagado.
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('documentos-empresa', 'documentos-empresa', false, 15728640,
        array['application/pdf', 'image/jpeg', 'image/png'])
on conflict (id) do nothing;

drop policy if exists documentos_empresa_select on storage.objects;
create policy documentos_empresa_select on storage.objects for select to authenticated
  using (
    bucket_id = 'documentos-empresa'
    and (storage.foldername(name))[1] = ((select private.my_tenant_id())::text)
  );
drop policy if exists documentos_empresa_insert on storage.objects;
create policy documentos_empresa_insert on storage.objects for insert to authenticated
  with check (
    bucket_id = 'documentos-empresa'
    and (storage.foldername(name))[1] = ((select private.my_tenant_id())::text)
    and (storage.foldername(name))[2] in ('calibracoes', 'procedimentos')
    and (select private.is_reviewer())
  );
