-- =====================================================================
-- Axos Relatórios | migração 0019: corrente de selos, validação do cliente e conferência diária
--
-- 1. Corrente de selos: cada PDF oficial gravado ganha um selo numerado
--    que leva o código do selo anterior da mesma empresa. Mexer num laudo
--    ou num selo antigo quebra a corrente dali em diante.
-- 2. Validação do cliente: a empresa de END registra que o engenheiro do
--    cliente (PLH) validou o laudo, com a evidência anexada.
-- 3. Conferência de integridade: todo dia o banco refaz os códigos dos
--    laudos e da corrente e guarda o resultado; o administrador também
--    confere na hora (a API confere ainda os arquivos dos PDFs).
-- Roda depois da 0018.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Corrente de selos
-- ---------------------------------------------------------------------
create table if not exists public.report_seals (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references public.tenants (id) on delete restrict,
  report_id      uuid not null,
  seq            bigint not null check (seq > 0),
  revision       int not null,
  content_sha256 text not null,
  pdf_sha256     text not null,
  prev_hash      text not null,
  seal_hash      text not null,
  sealed_at      timestamptz not null default now(),
  unique (tenant_id, seq),
  unique (report_id),
  foreign key (report_id, tenant_id) references public.reports (id, tenant_id)
);
create index if not exists report_seals_tenant_idx on public.report_seals (tenant_id, seq desc);

alter table public.report_seals enable row level security;
drop policy if exists report_seals_select on public.report_seals;
create policy report_seals_select on public.report_seals for select to authenticated
  using (tenant_id = (select private.my_tenant_id()));
-- Sem política de inserção: só o gatilho do PDF oficial grava
revoke all on public.report_seals from anon;
revoke insert, update, delete, truncate on public.report_seals from authenticated;

drop trigger if exists report_seals_imutavel on public.report_seals;
create trigger report_seals_imutavel before update or delete on public.report_seals
  for each row execute function private.registro_imutavel();
drop trigger if exists report_seals_audit on public.report_seals;
create trigger report_seals_audit after insert on public.report_seals
  for each row execute function private.audit_row();

-- Código do selo. A mesma conta é refeita fora do sistema (exportação do acervo):
-- SHA-256 de "anterior|numero|laudo|revisao|conteudo|pdf|data UTC com microssegundos"
create or replace function private.hash_do_selo(
  p_prev text, p_seq bigint, p_report uuid, p_revision int, p_conteudo text, p_pdf text, p_em timestamptz)
returns text language sql immutable set search_path = '' as $$
  select encode(extensions.digest(convert_to(concat_ws('|',
    p_prev, p_seq::text, p_report::text, p_revision::text, p_conteudo, p_pdf,
    to_char(p_em at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')), 'UTF8'), 'sha256'), 'hex')
$$;

create or replace function private.selar_laudo(p_tenant uuid, p_report uuid, p_pdf text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_rep  public.reports;
  v_seq  bigint;
  v_prev text;
  v_em   timestamptz := now();
begin
  select * into v_rep from public.reports where id = p_report and tenant_id = p_tenant;
  if v_rep.data_hash is null then
    raise exception 'SEAL_WITHOUT_CONTENT_HASH' using hint = 'Laudo sem código de conteúdo: não pode ser selado.';
  end if;
  -- Um selo por vez em cada empresa
  perform pg_advisory_xact_lock(hashtextextended('axos.selo.' || p_tenant::text, 0));
  select s.seq, s.seal_hash into v_seq, v_prev
    from public.report_seals s where s.tenant_id = p_tenant order by s.seq desc limit 1;
  v_seq  := coalesce(v_seq, 0) + 1;
  v_prev := coalesce(v_prev, repeat('0', 64));
  insert into public.report_seals (tenant_id, report_id, seq, revision, content_sha256, pdf_sha256, prev_hash, seal_hash, sealed_at)
  values (p_tenant, p_report, v_seq, v_rep.revision, v_rep.data_hash, p_pdf, v_prev,
          private.hash_do_selo(v_prev, v_seq, p_report, v_rep.revision, v_rep.data_hash, p_pdf, v_em), v_em);
end $$;

create or replace function private.report_pdfs_selar()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform private.selar_laudo(new.tenant_id, new.report_id, new.sha256);
  return null;
end $$;

drop trigger if exists report_pdfs_selar on public.report_pdfs;
create trigger report_pdfs_selar after insert on public.report_pdfs
  for each row execute function private.report_pdfs_selar();

-- PDFs oficiais que já existiam entram na corrente na ordem em que foram gerados
do $$
declare
  r record;
begin
  for r in
    select p.tenant_id, p.report_id, p.sha256 from public.report_pdfs p
     where not exists (select 1 from public.report_seals s where s.report_id = p.report_id)
     order by p.generated_at, p.id
  loop
    perform private.selar_laudo(r.tenant_id, r.report_id, r.sha256);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- 2. Conferência da corrente e dos códigos dos laudos
-- ---------------------------------------------------------------------
create or replace function private.problemas_da_corrente(p_tenant uuid)
returns table (seq bigint, report_id uuid, problema text)
language plpgsql stable security definer set search_path = '' as $$
declare
  s          record;
  v_prev     text := repeat('0', 64);
  v_esperado bigint := 1;
begin
  for s in
    select x.*, r.data_hash, private.report_hash(r) as hash_atual, p.sha256 as pdf_atual
      from public.report_seals x
      left join public.reports r on r.id = x.report_id
      left join public.report_pdfs p on p.report_id = x.report_id
     where x.tenant_id = p_tenant
     order by x.seq
  loop
    seq := s.seq; report_id := s.report_id;
    if s.seq <> v_esperado then problema := 'selo_faltando'; return next; end if;
    if s.prev_hash <> v_prev then problema := 'corrente_quebrada'; return next; end if;
    if s.seal_hash <> private.hash_do_selo(s.prev_hash, s.seq, s.report_id, s.revision, s.content_sha256, s.pdf_sha256, s.sealed_at) then
      problema := 'selo_alterado'; return next;
    end if;
    if s.data_hash is distinct from s.content_sha256 or s.hash_atual is distinct from s.content_sha256 then
      problema := 'conteudo_alterado'; return next;
    end if;
    if s.pdf_atual is distinct from s.pdf_sha256 then problema := 'pdf_alterado'; return next; end if;
    v_prev := s.seal_hash;
    v_esperado := s.seq + 1;
  end loop;
  -- PDF oficial que ficou sem selo
  for s in
    select p.report_id from public.report_pdfs p
     where p.tenant_id = p_tenant
       and not exists (select 1 from public.report_seals x where x.report_id = p.report_id)
  loop
    seq := null; report_id := s.report_id; problema := 'sem_selo'; return next;
  end loop;
end $$;

-- Selo de um laudo para a página pública do QR (só a API chama)
create or replace function public.selo_do_laudo(p_report uuid)
returns table (seq bigint, confere boolean)
language sql stable security definer set search_path = '' as $$
  select x.seq,
         x.seal_hash = private.hash_do_selo(x.prev_hash, x.seq, x.report_id, x.revision, x.content_sha256, x.pdf_sha256, x.sealed_at)
     and x.prev_hash = coalesce(
           (select y.seal_hash from public.report_seals y where y.tenant_id = x.tenant_id and y.seq = x.seq - 1),
           case when x.seq = 1 then repeat('0', 64) end)
     and not exists (select 1 from public.report_seals z
                      where z.tenant_id = x.tenant_id and z.seq = x.seq + 1 and z.prev_hash <> x.seal_hash)
     and coalesce(r.data_hash = x.content_sha256 and private.report_hash(r) = x.content_sha256, false)
     and coalesce(p.sha256 = x.pdf_sha256, false)
    from public.report_seals x
    left join public.reports r on r.id = x.report_id
    left join public.report_pdfs p on p.report_id = x.report_id
   where x.report_id = p_report
$$;
revoke all on function public.selo_do_laudo(uuid) from public, anon, authenticated;
grant execute on function public.selo_do_laudo(uuid) to service_role;

-- ---------------------------------------------------------------------
-- 3. Resultado de cada conferência (só inserção)
-- ---------------------------------------------------------------------
create table if not exists public.integrity_checks (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references public.tenants (id) on delete restrict,
  origin        text not null check (origin in ('diaria', 'manual')),
  seals_checked int not null,
  files_checked int,            -- PDFs baixados e conferidos (só na conferência manual)
  problems      jsonb not null default '[]'::jsonb,
  ok            boolean not null,
  created_by    uuid,
  created_at    timestamptz not null default now()
);
create index if not exists integrity_checks_tenant_idx on public.integrity_checks (tenant_id, created_at desc);

alter table public.integrity_checks enable row level security;
drop policy if exists integrity_checks_select on public.integrity_checks;
create policy integrity_checks_select on public.integrity_checks for select to authenticated
  using (tenant_id = (select private.my_tenant_id()) and (select private.is_reviewer()));
revoke all on public.integrity_checks from anon;
revoke insert, update, delete, truncate on public.integrity_checks from authenticated;

drop trigger if exists integrity_checks_imutavel on public.integrity_checks;
create trigger integrity_checks_imutavel before update or delete on public.integrity_checks
  for each row execute function private.registro_imutavel();

create or replace function private.registrar_conferencia(
  p_tenant uuid, p_origem text, p_usuario uuid, p_arquivos int, p_problemas_arquivos jsonb)
returns public.integrity_checks language plpgsql security definer set search_path = '' as $$
declare
  v_problemas jsonb;
  v_linha     public.integrity_checks;
begin
  select coalesce(jsonb_agg(jsonb_build_object('seq', c.seq, 'report_id', c.report_id, 'problema', c.problema)), '[]'::jsonb)
    into v_problemas from private.problemas_da_corrente(p_tenant) c;
  v_problemas := v_problemas || coalesce(p_problemas_arquivos, '[]'::jsonb);
  insert into public.integrity_checks (tenant_id, origin, seals_checked, files_checked, problems, ok, created_by)
  values (p_tenant, p_origem, (select count(*) from public.report_seals s where s.tenant_id = p_tenant),
          p_arquivos, v_problemas, jsonb_array_length(v_problemas) = 0, p_usuario)
  returning * into v_linha;
  return v_linha;
end $$;

-- Conferência manual: a API confere os arquivos dos PDFs e grava tudo por aqui
create or replace function public.registrar_conferencia_integridade(
  p_tenant uuid, p_usuario uuid, p_arquivos int, p_problemas_arquivos jsonb)
returns public.integrity_checks language sql security definer set search_path = '' as $$
  select private.registrar_conferencia(p_tenant, 'manual', p_usuario, p_arquivos, p_problemas_arquivos)
$$;
revoke all on function public.registrar_conferencia_integridade(uuid, uuid, int, jsonb) from public, anon, authenticated;
grant execute on function public.registrar_conferencia_integridade(uuid, uuid, int, jsonb) to service_role;

-- Conferência diária: todas as empresas que já têm laudo selado
create or replace function private.conferir_todas_as_empresas()
returns int language plpgsql security definer set search_path = '' as $$
declare
  v_tenant uuid;
  v_total  int := 0;
begin
  for v_tenant in select distinct s.tenant_id from public.report_seals s loop
    perform private.registrar_conferencia(v_tenant, 'diaria', null, null, null);
    v_total := v_total + 1;
  end loop;
  return v_total;
end $$;
revoke all on function private.conferir_todas_as_empresas() from public, anon, authenticated;

-- Agenda a conferência diária às 03:00 de Brasília (06:00 UTC), onde houver pg_cron
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.unschedule(j.jobid) from cron.job j where j.jobname = 'axos-conferencia-diaria';
    perform cron.schedule('axos-conferencia-diaria', '0 6 * * *', 'select private.conferir_todas_as_empresas()');
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 4. Validação do cliente (PLH), registrada pela empresa de END
-- LGPD: guarda só o nome do engenheiro, a data e a evidência.
-- ---------------------------------------------------------------------
create table if not exists public.report_client_validations (
  id              uuid primary key default gen_random_uuid(),
  tenant_id       uuid not null references public.tenants (id) on delete restrict,
  report_id       uuid not null,
  plh_name        text not null check (length(btrim(plh_name)) >= 3),
  validated_on    date not null,
  evidence_path   text not null,
  evidence_sha256 text not null check (evidence_sha256 ~ '^[0-9a-f]{64}$'),
  created_by      uuid,
  created_at      timestamptz not null default now(),
  foreign key (report_id, tenant_id) references public.reports (id, tenant_id)
);
create index if not exists report_client_validations_report_idx on public.report_client_validations (report_id);
create index if not exists report_client_validations_tenant_idx on public.report_client_validations (tenant_id);
comment on table public.report_client_validations is
  'LGPD: nome do engenheiro do cliente (PLH) que validou o laudo; só nome, data e evidência';

create or replace function private.client_validation_before_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_status    text;
  v_emitido   date;
begin
  new.created_by := auth.uid();
  new.created_at := now();
  new.plh_name := btrim(new.plh_name);
  select r.status::text, (r.issued_at at time zone 'America/Sao_Paulo')::date into v_status, v_emitido
    from public.reports r where r.id = new.report_id and r.tenant_id = new.tenant_id;
  if v_status is null or v_status not in ('issued', 'superseded') then
    raise exception 'CLIENT_VALIDATION_NOT_ISSUED' using hint = 'Só laudo emitido recebe a validação do cliente.';
  end if;
  if new.validated_on > current_date or (v_emitido is not null and new.validated_on < v_emitido) then
    raise exception 'CLIENT_VALIDATION_DATE' using hint = 'A data da validação fica entre a emissão do laudo e hoje.';
  end if;
  if new.evidence_path not like new.tenant_id::text || '/validacoes/%' then
    raise exception 'CLIENT_VALIDATION_FILE' using hint = 'A evidência precisa estar nos documentos da empresa.';
  end if;
  return new;
end $$;

drop trigger if exists report_client_validations_before_insert on public.report_client_validations;
create trigger report_client_validations_before_insert before insert on public.report_client_validations
  for each row execute function private.client_validation_before_insert();
drop trigger if exists report_client_validations_imutavel on public.report_client_validations;
create trigger report_client_validations_imutavel before update or delete on public.report_client_validations
  for each row execute function private.registro_imutavel();
drop trigger if exists report_client_validations_audit on public.report_client_validations;
create trigger report_client_validations_audit after insert on public.report_client_validations
  for each row execute function private.audit_row();

alter table public.report_client_validations enable row level security;
drop policy if exists report_client_validations_select on public.report_client_validations;
create policy report_client_validations_select on public.report_client_validations for select to authenticated
  using (tenant_id = (select private.my_tenant_id()));
drop policy if exists report_client_validations_insert on public.report_client_validations;
create policy report_client_validations_insert on public.report_client_validations for insert to authenticated
  with check (tenant_id = (select private.my_tenant_id()) and (select private.is_reviewer()));
revoke all on public.report_client_validations from anon;
revoke update, delete, truncate on public.report_client_validations from authenticated;
grant select, insert on public.report_client_validations to authenticated;

-- A evidência vai para os documentos da empresa, na pasta validacoes
drop policy if exists documentos_empresa_insert on storage.objects;
create policy documentos_empresa_insert on storage.objects for insert to authenticated
  with check (
    bucket_id = 'documentos-empresa'
    and (storage.foldername(name))[1] = ((select private.my_tenant_id())::text)
    and (storage.foldername(name))[2] in ('calibracoes', 'procedimentos', 'validacoes')
    and (select private.is_reviewer())
  );
