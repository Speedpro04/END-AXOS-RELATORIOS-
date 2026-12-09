-- =====================================================================
-- Axos Relatórios | migração 0016: Fase 2b da Portaria Inmetro 62/2026
--
-- Liga aparelho e procedimento ao laudo e confere tudo no envio:
--   - procedimento obrigatório em todos os métodos, do mesmo método do laudo;
--   - aparelho obrigatório, menos em VT, PT, LT e LT_VACUO;
--   - cada aparelho com calibração válida na data do ensaio e não marcado
--     como não confiável;
--   - exame de vista do inspetor válido na data do ensaio.
-- Na emissão, o retrato do laudo guarda patrimônio, fabricante, modelo,
-- laboratório e data da calibração usada, e o procedimento com a revisão.
-- Roda depois da 0015.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Procedimento do laudo
-- ---------------------------------------------------------------------
alter table public.reports add column if not exists procedure_id uuid;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'reports_procedure_fk') then
    alter table public.reports add constraint reports_procedure_fk
      foreign key (procedure_id, tenant_id) references public.procedures (id, tenant_id);
  end if;
end $$;
create index if not exists reports_procedure_idx on public.reports (procedure_id);
create index if not exists report_instruments_instrument_idx on public.report_instruments (instrument_id);

-- ---------------------------------------------------------------------
-- 2. Hash do laudo: inclui o procedimento quando houver.
--    Sem procedimento o resultado é igual ao da 0014.
-- ---------------------------------------------------------------------
create or replace function private.report_hash(r public.reports)
returns text language sql stable security definer set search_path = '' as $$
  select encode(
    extensions.digest(
      convert_to(
        (jsonb_build_object(
          'document_id',      r.document_id,
          'revision',         r.revision,
          'template_id',      r.template_id,
          'equipment_tag',    r.equipment_tag,
          'inspection_date',  r.inspection_date,
          'inspection_site',  r.inspection_site,
          'qualification_id', r.qualification_id,
          'technical',        r.technical_data,
          'croqui',           r.croqui,
          'administrative',   r.administrative_data,
          'client_snapshot',  r.client_snapshot,
          'header_snapshot',  r.header_snapshot,
          'attachments', (
            select coalesce(jsonb_agg(a.sha256 order by a.sha256), '[]'::jsonb)
              from public.report_attachments a where a.report_id = r.id)
        ) || jsonb_strip_nulls(jsonb_build_object(
          'revision_type',    r.revision_type,
          'revision_reason',  r.revision_reason,
          'revision_changes', r.revision_changes,
          'procedure_id',     r.procedure_id
        )))::text,
        'UTF8'),
      'sha256'),
    'hex')
$$;

-- ---------------------------------------------------------------------
-- 3. Regras da Portaria 62 no laudo. Roda depois de reports_bu
--    (gatilhos da mesma tabela rodam em ordem alfabética), que já
--    conferiu quem pode mudar o quê e montou o retrato da emissão.
-- ---------------------------------------------------------------------
create or replace function private.reports_portaria62()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_uid    uuid := auth.uid();
  v_method public.end_method;
begin
  -- Emitido, substituído e cancelado já foram tratados por reports_bu
  if old.status in ('issued', 'superseded', 'cancelled') then
    return new;
  end if;

  -- Procedimento é dado técnico: só o inspetor, em rascunho ou devolvido
  if new.procedure_id is distinct from old.procedure_id
     and not (v_uid is not null and old.inspector_id = v_uid and old.status in ('draft', 'returned')) then
    raise exception 'TECHNICAL_FIELDS_LOCKED'
      using hint = 'Só o inspetor responsável altera dados técnicos, em rascunho ou devolvido.';
  end if;

  select t.method into v_method from public.report_templates t where t.id = new.template_id;

  -- Envio para revisão
  if old.status in ('draft', 'returned') and new.status = 'submitted' then
    if new.procedure_id is null or not exists (
      select 1 from public.procedures p
       where p.id = new.procedure_id and p.method = v_method
    ) then
      raise exception 'PROCEDURE_REQUIRED'
        using hint = 'Escolha o procedimento do ensaio, do mesmo método do laudo.';
    end if;

    if v_method not in ('VT', 'PT', 'LT', 'LT_VACUO') and not exists (
      select 1 from public.report_instruments ri where ri.report_id = new.id
    ) then
      raise exception 'INSTRUMENT_REQUIRED'
        using hint = 'Escolha o aparelho usado no ensaio.';
    end if;

    if exists (
      select 1
        from public.report_instruments ri
        join public.instruments i on i.id = ri.instrument_id
       where ri.report_id = new.id
         and cardinality(i.methods) > 0
         and not (v_method = any (i.methods))
    ) then
      raise exception 'INSTRUMENT_WRONG_METHOD'
        using hint = 'Há aparelho que não é usado neste método.';
    end if;

    if exists (
      select 1
        from public.report_instruments ri
        join public.instruments i on i.id = ri.instrument_id
       where ri.report_id = new.id and i.situacao = 'nao_confiavel'
    ) then
      raise exception 'INSTRUMENT_NOT_RELIABLE'
        using hint = 'Há aparelho marcado como não confiável. Troque o aparelho.';
    end if;

    if exists (
      select 1
        from public.report_instruments ri
       where ri.report_id = new.id
         and not exists (
           select 1 from public.instrument_calibrations c
            where c.instrument_id = ri.instrument_id
              and c.calibrated_on <= new.inspection_date
              and c.valid_until   >= new.inspection_date)
    ) then
      raise exception 'INSTRUMENT_CALIBRATION_EXPIRED'
        using hint = 'Há aparelho sem calibração válida na data do ensaio.';
    end if;

    if not exists (
      select 1 from public.vision_exams v
       where v.user_id = new.inspector_id
         and v.exam_date   <= new.inspection_date
         and v.valid_until >= new.inspection_date
    ) then
      raise exception 'VISION_EXAM_INVALID'
        using hint = 'O exame de vista do inspetor não vale na data do ensaio.';
    end if;

  -- Emissão: o retrato guarda o aparelho, a calibração usada e o procedimento
  elsif old.status = 'approved' and new.status = 'issued' then
    new.client_snapshot := new.client_snapshot || jsonb_build_object(
      'instruments', (
        select coalesce(jsonb_agg(jsonb_build_object(
                 'name', i.name, 'kind', i.kind, 'patrimonio', i.patrimonio,
                 'manufacturer', i.manufacturer, 'model', i.model,
                 'serial_number', i.serial_number,
                 'calibration_certificate', c.certificate_number,
                 'calibration_valid_until', c.valid_until,
                 'laboratorio', c.laboratorio,
                 'calibrated_on', c.calibrated_on) order by i.name),
               '[]'::jsonb)
          from public.report_instruments ri
          join public.instruments i on i.id = ri.instrument_id
          left join lateral (
            select ic.certificate_number, ic.valid_until, ic.laboratorio, ic.calibrated_on
              from public.instrument_calibrations ic
             where ic.instrument_id = i.id
               and ic.calibrated_on <= new.inspection_date
               and ic.valid_until   >= new.inspection_date
             order by ic.calibrated_on desc, ic.created_at desc
             limit 1) c on true
         where ri.report_id = new.id),
      'procedure', (
        select jsonb_build_object('code', p.code, 'title', p.title, 'revision', p.revision)
          from public.procedures p where p.id = new.procedure_id)
    );
    new.data_hash := private.report_hash(new);
  end if;

  return new;
end $$;

drop trigger if exists reports_bu_portaria62 on public.reports;
create trigger reports_bu_portaria62 before update on public.reports
  for each row execute function private.reports_portaria62();

-- ---------------------------------------------------------------------
-- 4. Nova revisão: igual à 0014, levando também o procedimento
-- ---------------------------------------------------------------------
create or replace function public.create_report_revision(p_report_id uuid, p_type text, p_reason text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_uid  uuid := auth.uid();
  v_src  public.reports%rowtype;
  v_insp uuid;
  v_new  uuid := gen_random_uuid();
begin
  if v_uid is null then
    raise exception 'FORBIDDEN';
  end if;

  select * into v_src from public.reports where id = p_report_id;
  if not found or v_src.tenant_id is distinct from private.my_tenant_id() then
    raise exception 'REPORT_NOT_FOUND';
  end if;
  if v_src.status <> 'issued' then
    raise exception 'ONLY_ISSUED_CAN_BE_REVISED';
  end if;
  if not (private.is_reviewer() or v_src.inspector_id = v_uid) then
    raise exception 'ONLY_REVIEWER_OR_INSPECTOR_CAN_REVISE'
      using hint = 'Só administrador, supervisor ou o inspetor do laudo pedem revisão.';
  end if;
  if exists (
    select 1 from public.reports r
     where r.document_id = v_src.document_id
       and r.status in ('draft', 'submitted', 'returned', 'approved')
  ) then
    raise exception 'REVISION_ALREADY_OPEN'
      using hint = 'Já existe uma revisão em andamento deste laudo.';
  end if;

  -- O inspetor original corrige o próprio laudo. Se ele saiu da empresa,
  -- a revisão fica com quem pediu, desde que essa pessoa faça inspeção.
  select p.id into v_insp from public.profiles p
   where p.id = v_src.inspector_id and p.tenant_id = v_src.tenant_id and p.active
     and (p.role = 'inspector' or p.can_inspect);
  if v_insp is null then
    if private.can_inspect() then
      v_insp := v_uid;
    else
      raise exception 'ORIGINAL_INSPECTOR_UNAVAILABLE'
        using hint = 'O inspetor do laudo não está mais ativo. Peça a revisão com um usuário que faça inspeção.';
    end if;
  end if;

  insert into public.reports
    (id, tenant_id, work_order_id, template_id, document_id, revision, inspector_id,
     equipment_tag, inspection_date, inspection_site, qualification_id, procedure_id,
     technical_data, croqui, administrative_data, revision_type, revision_reason)
  values
    (v_new, v_src.tenant_id, v_src.work_order_id, v_src.template_id, v_src.document_id,
     v_src.revision + 1, v_insp,
     v_src.equipment_tag, v_src.inspection_date, v_src.inspection_site, v_src.qualification_id,
     v_src.procedure_id,
     v_src.technical_data, v_src.croqui, v_src.administrative_data, p_type, p_reason);

  insert into public.report_instruments (report_id, instrument_id, tenant_id)
    select v_new, ri.instrument_id, ri.tenant_id
      from public.report_instruments ri where ri.report_id = p_report_id;

  insert into public.report_attachments (tenant_id, report_id, kind, storage_path, sha256, caption, taken_at, created_by)
    select a.tenant_id, v_new, a.kind, a.storage_path, a.sha256, a.caption, a.taken_at, a.created_by
      from public.report_attachments a where a.report_id = p_report_id;

  return v_new;
end $$;

revoke all on function public.create_report_revision(uuid, text, text) from public, anon;
grant execute on function public.create_report_revision(uuid, text, text) to authenticated;
