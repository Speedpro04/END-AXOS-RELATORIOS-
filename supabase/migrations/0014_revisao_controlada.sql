-- =====================================================================
-- Axos Relatórios | migração 0014: revisão controlada, cancelamento
-- e hora do aparelho
--
-- Fase 1 da preparação para o que a Portaria Inmetro 62/2026 faz os
-- clientes cobrarem (itens 8.1, 8.2 q e 8.3; plano em
-- docs/conformidade/portaria-62-plano.md):
--   1. nova revisão exige tipo e motivo; quem pediu e quando ficam gravados;
--   2. a revisão fica no nome do inspetor original (ele corrige e reenvia);
--   3. na emissão, o servidor grava sozinho o que mudou em relação à
--      revisão anterior (valor anterior e novo);
--   4. laudo emitido pode ser CANCELADO (nunca apagado), com motivo,
--      só por administrador ou supervisor;
--   5. hora em que o aparelho salvou o laudo e diferença do relógio do
--      aparelho em relação ao servidor (preenchidas pela sincronização).
--
-- Precisa da 0013 já aplicada. Pode ser rodada de novo sem erro.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Colunas novas
-- ---------------------------------------------------------------------
alter table public.reports
  add column if not exists revision_type         text,
  add column if not exists revision_reason       text,
  add column if not exists revision_requested_by uuid references public.profiles (id),
  add column if not exists revision_requested_at timestamptz,
  add column if not exists revision_changes      jsonb,
  add column if not exists cancel_reason         text,
  add column if not exists cancelled_at          timestamptz,
  add column if not exists cancelled_by          uuid references public.profiles (id),
  add column if not exists device_saved_at       timestamptz,
  add column if not exists device_clock_offset_s integer;

comment on column public.reports.revision_type is
  'Tipo da revisão: erro_formal, erro_tecnico, devolvido_cliente, aparelho_nao_confiavel, substituicao_total';
comment on column public.reports.revision_changes is
  'Campos alterados em relação à revisão anterior [{campo, anterior, novo}], calculados pelo servidor na emissão';
comment on column public.reports.device_clock_offset_s is
  'Relógio do aparelho menos relógio do servidor, em segundos, na última sincronização';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'reports_revision_type_check') then
    alter table public.reports add constraint reports_revision_type_check
      check (revision_type is null or revision_type in
        ('erro_formal', 'erro_tecnico', 'devolvido_cliente', 'aparelho_nao_confiavel', 'substituicao_total'));
  end if;
end $$;

create index if not exists reports_revision_requested_by_idx on public.reports (revision_requested_by);
create index if not exists reports_cancelled_by_idx on public.reports (cancelled_by);

-- ---------------------------------------------------------------------
-- 2. O que mudou entre duas revisões (só leitura, usada na emissão)
-- ---------------------------------------------------------------------
create or replace function private.jsonb_keys(j jsonb)
returns setof text language sql immutable set search_path = '' as $$
  select k from jsonb_object_keys(case when jsonb_typeof(j) = 'object' then j else '{}'::jsonb end) as k
$$;

create or replace function private.report_revision_changes(r public.reports, p public.reports)
returns jsonb language sql stable security definer set search_path = '' as $$
  with campos(campo, anterior, novo) as (
    select 'equipment_tag', to_jsonb(p.equipment_tag), to_jsonb(r.equipment_tag)
    union all
    select 'inspection_date', to_jsonb(p.inspection_date), to_jsonb(r.inspection_date)
    union all
    select 'inspection_site', to_jsonb(p.inspection_site), to_jsonb(r.inspection_site)
    union all
    select 'qualification',
      (select to_jsonb(q.cert_number || ' (nível ' || q.level || ')') from public.qualifications q where q.id = p.qualification_id),
      (select to_jsonb(q.cert_number || ' (nível ' || q.level || ')') from public.qualifications q where q.id = r.qualification_id)
    union all
    select 'croqui',
      case when p.croqui is distinct from r.croqui then to_jsonb('desenho anterior'::text) end,
      case when p.croqui is distinct from r.croqui then to_jsonb('desenho alterado'::text) end
    union all
    select 'technical.' || k, p.technical_data -> k, r.technical_data -> k
      from (select private.jsonb_keys(p.technical_data) union select private.jsonb_keys(r.technical_data)) as t(k)
    union all
    select 'laudo.' || k, p.administrative_data -> 'laudo' -> k, r.administrative_data -> 'laudo' -> k
      from (select private.jsonb_keys(p.administrative_data -> 'laudo')
            union select private.jsonb_keys(r.administrative_data -> 'laudo')) as l(k)
     where k not in ('id', 'code', 'status', 'createdAt', 'updatedAt', 'technicalData', 'equipmentTag', 'date', 'qualificationId')
    union all
    select 'administrativo.' || k, p.administrative_data -> k, r.administrative_data -> k
      from (select private.jsonb_keys(p.administrative_data) union select private.jsonb_keys(r.administrative_data)) as a(k)
     where k <> 'laudo'
    union all
    select 'anexos',
      to_jsonb((select count(*) from public.report_attachments a where a.report_id = p.id)),
      to_jsonb((select count(*) from public.report_attachments a where a.report_id = r.id))
     where (select coalesce(jsonb_agg(a.sha256 order by a.sha256), '[]'::jsonb) from public.report_attachments a where a.report_id = p.id)
        is distinct from
           (select coalesce(jsonb_agg(a.sha256 order by a.sha256), '[]'::jsonb) from public.report_attachments a where a.report_id = r.id)
  )
  select coalesce(jsonb_agg(jsonb_build_object('campo', campo, 'anterior', anterior, 'novo', novo) order by campo), '[]'::jsonb)
    from campos
   where anterior is distinct from novo
$$;

-- ---------------------------------------------------------------------
-- 3. Hash do laudo: inclui tipo, motivo e mudanças da revisão.
--    Na revisão 0 esses campos são nulos e o resultado é igual ao de antes.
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
          'revision_changes', r.revision_changes
        )))::text,
        'UTF8'),
      'sha256'),
    'hex')
$$;

-- ---------------------------------------------------------------------
-- 4. Inserção: revisão exige tipo e motivo; carimbos sempre do servidor
-- ---------------------------------------------------------------------
create or replace function private.reports_before_insert()
returns trigger language plpgsql set search_path = '' as $$
declare
  v_tpl         public.report_templates%rowtype;
  v_prev_status public.report_status;
begin
  if new.status <> 'draft' then
    raise exception 'NEW_REPORT_MUST_BE_DRAFT';
  end if;

  new.submitted_at := null;  new.approved_at := null;  new.approved_by := null;
  new.issued_at := null;     new.issued_by := null;
  new.data_hash := null;     new.client_snapshot := null;
  new.header_snapshot := null;
  new.report_number := null;
  new.revision_changes := null;
  new.cancel_reason := null; new.cancelled_at := null; new.cancelled_by := null;

  select * into v_tpl from public.report_templates t
   where t.id = new.template_id and t.published;
  if not found or (v_tpl.tenant_id is not null and v_tpl.tenant_id <> new.tenant_id) then
    raise exception 'TEMPLATE_NOT_AVAILABLE';
  end if;

  if new.revision > 0 then
    select r.status into v_prev_status from public.reports r
     where r.document_id = new.document_id
       and r.revision = new.revision - 1
       and r.tenant_id = new.tenant_id;
    if v_prev_status is distinct from 'issued' then
      raise exception 'REVISION_BASE_NOT_ISSUED'
        using hint = 'Só é possível criar revisão a partir de um laudo emitido.';
    end if;
    if new.revision_type is null then
      raise exception 'REVISION_TYPE_REQUIRED'
        using hint = 'Informe o tipo da revisão.';
    end if;
    if length(btrim(coalesce(new.revision_reason, ''))) < 10 then
      raise exception 'REVISION_REASON_REQUIRED'
        using hint = 'Escreva o motivo da revisão (pelo menos 10 letras).';
    end if;
    new.revision_reason       := btrim(new.revision_reason);
    new.revision_requested_by := auth.uid();
    new.revision_requested_at := now();
  else
    new.revision_type := null;  new.revision_reason := null;
    new.revision_requested_by := null;  new.revision_requested_at := null;
  end if;

  return new;
end $$;

-- ---------------------------------------------------------------------
-- 5. Atualização: igual à 0001, mais cancelamento, campos da revisão
--    e hora do aparelho
-- ---------------------------------------------------------------------
create or replace function private.reports_before_update()
returns trigger language plpgsql set search_path = '' as $$
declare
  v_uid           uuid := auth.uid();
  v_owner         boolean;
  v_reviewer      boolean;
  v_tech_changed  boolean;
  v_admin_changed boolean;
  v_prev          public.reports%rowtype;
  v_cancel_cols   text[] := array['status', 'updated_at', 'cancel_reason', 'cancelled_at', 'cancelled_by'];
begin
  -- (1) campos que nunca mudam
  if new.id            is distinct from old.id
     or new.tenant_id     is distinct from old.tenant_id
     or new.work_order_id is distinct from old.work_order_id
     or new.template_id   is distinct from old.template_id
     or new.document_id   is distinct from old.document_id
     or new.revision      is distinct from old.revision
     or new.inspector_id  is distinct from old.inspector_id
     or new.created_at    is distinct from old.created_at
     or new.header_snapshot is distinct from old.header_snapshot
     or new.revision_type   is distinct from old.revision_type
     or new.revision_reason is distinct from old.revision_reason
     or new.revision_requested_by is distinct from old.revision_requested_by
     or new.revision_requested_at is distinct from old.revision_requested_at then
    raise exception 'FIELD_IMMUTABLE';
  end if;

  -- (2) emitido, substituído e cancelado são imutáveis. Exceções:
  --     a) emitido -> substituído, feito pela emissão da revisão seguinte (gatilho aninhado);
  --     b) emitido -> cancelado, por revisor, com motivo, sem mudar mais nada.
  if old.status in ('issued', 'superseded', 'cancelled') then
    if old.status = 'issued'
       and new.status = 'superseded'
       and pg_trigger_depth() > 1
       and (to_jsonb(new) - 'status' - 'updated_at') = (to_jsonb(old) - 'status' - 'updated_at') then
      new.updated_at := now();
      return new;
    end if;

    if old.status = 'issued' and new.status = 'cancelled' then
      if v_uid is null or not (select private.is_reviewer()) then
        raise exception 'ONLY_REVIEWER_CAN_CANCEL'
          using hint = 'Só administrador ou supervisor pode cancelar um laudo.';
      end if;
      if length(btrim(coalesce(new.cancel_reason, ''))) < 10 then
        raise exception 'CANCEL_REQUIRES_REASON'
          using hint = 'Escreva o motivo do cancelamento (pelo menos 10 letras).';
      end if;
      if (to_jsonb(new) - v_cancel_cols) is distinct from (to_jsonb(old) - v_cancel_cols) then
        raise exception 'REPORT_IMMUTABLE'
          using hint = 'Ao cancelar, nada além da situação e do motivo pode mudar.';
      end if;
      if exists (
        select 1 from public.reports r
         where r.document_id = old.document_id
           and r.revision > old.revision
           and r.status in ('draft', 'submitted', 'returned', 'approved')
      ) then
        raise exception 'OPEN_REVISION_EXISTS'
          using hint = 'Há uma revisão em andamento deste laudo. Conclua ou apague a revisão antes de cancelar.';
      end if;
      new.cancel_reason := btrim(new.cancel_reason);
      new.cancelled_at  := now();
      new.cancelled_by  := v_uid;
      new.updated_at    := now();
      return new;
    end if;

    raise exception 'REPORT_IMMUTABLE'
      using hint = 'Laudo emitido não pode ser alterado. Crie uma nova revisão.';
  end if;

  new.updated_at := now();

  -- (3) campos controlados pelo servidor nunca vêm do cliente/chamador
  new.submitted_at     := old.submitted_at;
  new.approved_at      := old.approved_at;
  new.approved_by      := old.approved_by;
  new.issued_at        := old.issued_at;
  new.issued_by        := old.issued_by;
  new.data_hash        := old.data_hash;
  new.client_snapshot  := old.client_snapshot;
  new.header_snapshot  := old.header_snapshot;
  new.report_number    := old.report_number;
  new.revision_changes := old.revision_changes;
  new.cancel_reason    := old.cancel_reason;
  new.cancelled_at     := old.cancelled_at;
  new.cancelled_by     := old.cancelled_by;

  v_tech_changed :=
    (new.equipment_tag, new.inspection_date, new.inspection_site,
     new.qualification_id, new.technical_data, new.croqui,
     new.device_saved_at, new.device_clock_offset_s)
    is distinct from
    (old.equipment_tag, old.inspection_date, old.inspection_site,
     old.qualification_id, old.technical_data, old.croqui,
     old.device_saved_at, old.device_clock_offset_s);

  v_admin_changed := new.administrative_data is distinct from old.administrative_data;

  v_owner    := (v_uid is not null and old.inspector_id = v_uid);
  v_reviewer := (v_uid is not null and (select private.is_reviewer()));

  -- (4) quem pode editar o quê
  if v_tech_changed and not (v_owner and old.status in ('draft', 'returned')) then
    raise exception 'TECHNICAL_FIELDS_LOCKED'
      using hint = 'Só o inspetor responsável altera dados técnicos, em rascunho ou devolvido.';
  end if;

  if v_admin_changed and not (
       (v_owner    and old.status in ('draft', 'returned'))
    or (v_reviewer and old.status in ('submitted', 'approved'))
  ) then
    raise exception 'ADMIN_FIELDS_LOCKED';
  end if;

  -- (6) transições de estado
  if new.status is distinct from old.status then

    if old.status in ('draft', 'returned') and new.status = 'submitted' then
      if not v_owner then
        raise exception 'ONLY_OWNER_CAN_SUBMIT';
      end if;
      if coalesce(btrim(new.equipment_tag), '') = ''
         or new.inspection_date is null
         or new.qualification_id is null then
        raise exception 'REPORT_INCOMPLETE'
          using hint = 'Informe TAG do equipamento, data da inspeção e qualificação do inspetor.';
      end if;
      if not exists (
        select 1
          from public.qualifications q
          join public.report_templates t on t.id = new.template_id
         where q.id = new.qualification_id
           and q.user_id = new.inspector_id
           and q.method = t.method
           and q.valid_until >= new.inspection_date
      ) then
        raise exception 'QUALIFICATION_INVALID'
          using hint = 'Qualificação ausente, de outro método ou vencida na data da inspeção.';
      end if;
      if exists (
        select 1
          from public.report_instruments ri
          join public.instruments i on i.id = ri.instrument_id
         where ri.report_id = new.id
           and i.calibration_valid_until < new.inspection_date
      ) then
        raise exception 'INSTRUMENT_CALIBRATION_EXPIRED'
          using hint = 'Há instrumento com calibração vencida na data da inspeção.';
      end if;
      new.submitted_at := now();
      new.data_hash    := private.report_hash(new);

    elsif old.status = 'submitted' and new.status = 'returned' then
      if not v_reviewer then
        raise exception 'ONLY_REVIEWER_CAN_RETURN';
      end if;
      if not exists (
        select 1 from public.report_comments c
         where c.report_id = old.id and c.created_at >= old.submitted_at
      ) then
        raise exception 'RETURN_REQUIRES_COMMENT'
          using hint = 'Registre ao menos um comentário explicando a devolução.';
      end if;

    elsif old.status = 'submitted' and new.status = 'approved' then
      if not v_reviewer then
        raise exception 'ONLY_REVIEWER_CAN_APPROVE';
      end if;
      if old.inspector_id = v_uid
         and (select t.require_second_reviewer from public.tenants t where t.id = old.tenant_id) then
        raise exception 'SELF_APPROVAL_NOT_ALLOWED'
          using hint = 'Outro revisor precisa aprovar o laudo que você inspecionou.';
      end if;
      new.approved_at := now();
      new.approved_by := v_uid;

    elsif old.status = 'approved' and new.status = 'issued' then
      if not v_reviewer then
        raise exception 'ONLY_REVIEWER_CAN_ISSUE';
      end if;

      new.client_snapshot := jsonb_build_object(
        'issuer', (
          select jsonb_build_object('legal_name', t.legal_name, 'cnpj', t.cnpj)
            from public.tenants t where t.id = new.tenant_id),
        'client', (
          select jsonb_build_object('legal_name', c.legal_name, 'cnpj', c.cnpj, 'address', c.address)
            from public.work_orders w
            join public.clients c on c.id = w.client_id
           where w.id = new.work_order_id),
        'inspector', (
          select jsonb_build_object('full_name', p.full_name)
            from public.profiles p where p.id = new.inspector_id),
        'qualification', (
          select jsonb_build_object(
                   'method', q.method, 'level', q.level, 'cert_number', q.cert_number,
                   'issuer', q.issuer, 'valid_until', q.valid_until)
            from public.qualifications q where q.id = new.qualification_id),
        'instruments', (
          select coalesce(jsonb_agg(jsonb_build_object(
                   'name', i.name, 'serial_number', i.serial_number,
                   'calibration_certificate', i.calibration_certificate,
                   'calibration_valid_until', i.calibration_valid_until) order by i.name),
                 '[]'::jsonb)
            from public.report_instruments ri
            join public.instruments i on i.id = ri.instrument_id
           where ri.report_id = new.id),
        'captured_at', now()
      );
      new.header_snapshot := jsonb_build_object(
        'legal_name', (select legal_name from public.tenants where id = new.tenant_id),
        'trade_name', (select trade_name from public.tenants where id = new.tenant_id),
        'cnpj', (select cnpj from public.tenants where id = new.tenant_id),
        'address_street', (select address_street from public.tenants where id = new.tenant_id),
        'address_number', (select address_number from public.tenants where id = new.tenant_id),
        'address_complement', (select address_complement from public.tenants where id = new.tenant_id),
        'address_neighborhood', (select address_neighborhood from public.tenants where id = new.tenant_id),
        'address_city', (select address_city from public.tenants where id = new.tenant_id),
        'address_uf', (select address_uf from public.tenants where id = new.tenant_id),
        'address_cep', (select address_cep from public.tenants where id = new.tenant_id),
        'phone', (select phone from public.tenants where id = new.tenant_id),
        'email', (select email from public.tenants where id = new.tenant_id),
        'responsible_name', (select responsible_name from public.tenants where id = new.tenant_id),
        'responsible_register', (select responsible_register from public.tenants where id = new.tenant_id),
        'logo_path', (select logo_path from public.tenants where id = new.tenant_id),
        'logo_sha256', (select logo_sha256 from public.tenants where id = new.tenant_id),
        'report_prefix', (select report_prefix from public.tenants where id = new.tenant_id),
        'client_name', (select c.legal_name from public.work_orders w join public.clients c on c.id = w.client_id where w.id = new.work_order_id),
        'site_name', (select s.name from public.work_orders w left join public.sites s on s.id = w.site_id where w.id = new.work_order_id),
        'site_address', (select s.address from public.work_orders w left join public.sites s on s.id = w.site_id where w.id = new.work_order_id),
        'contract_ref', (select s.contract_ref from public.work_orders w left join public.sites s on s.id = w.site_id where w.id = new.work_order_id),
        'work_order_code', (select w.code from public.work_orders w where w.id = new.work_order_id)
      );

      if new.revision > 0 then
        select * into v_prev from public.reports r
         where r.document_id = new.document_id and r.revision = new.revision - 1;
        if v_prev.status is distinct from 'issued' then
          raise exception 'REVISION_BASE_NOT_ISSUED'
            using hint = 'A revisão anterior não está mais emitida (foi cancelada ou substituída).';
        end if;
        new.report_number    := v_prev.report_number;
        new.revision_changes := private.report_revision_changes(new, v_prev);
      else
        new.report_number := public.next_report_number(
          new.tenant_id,
          (select t.method::text from public.report_templates t where t.id = new.template_id),
          extract(year from now())::int);
      end if;

      new.issued_at := now();
      new.issued_by := v_uid;
      new.data_hash := private.report_hash(new);

      if new.revision > 0 then
        update public.reports
           set status = 'superseded'
         where document_id = new.document_id
           and revision = new.revision - 1
           and status = 'issued';
      end if;

    else
      raise exception 'INVALID_TRANSITION'
        using hint = format('Transição %s -> %s não é permitida.', old.status, new.status);
    end if;
  end if;

  return new;
end $$;

-- ---------------------------------------------------------------------
-- 6. Nova revisão: exige tipo e motivo; fica no nome do inspetor original
--    (roda como dono para poder gravar em nome dele; confere tudo antes)
-- ---------------------------------------------------------------------
drop function if exists public.create_report_revision(uuid);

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
     equipment_tag, inspection_date, inspection_site, qualification_id,
     technical_data, croqui, administrative_data, revision_type, revision_reason)
  values
    (v_new, v_src.tenant_id, v_src.work_order_id, v_src.template_id, v_src.document_id,
     v_src.revision + 1, v_insp,
     v_src.equipment_tag, v_src.inspection_date, v_src.inspection_site, v_src.qualification_id,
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

-- ---------------------------------------------------------------------
-- 7. Trilha de auditoria do laudo: grava tipo e motivo da revisão e do
--    cancelamento
-- ---------------------------------------------------------------------
create or replace function private.audit_report()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_action  text;
  v_details jsonb;
  v_changed jsonb;
begin
  if tg_op = 'INSERT' then
    v_action  := 'report_created';
    v_details := jsonb_strip_nulls(jsonb_build_object(
      'document_id', new.document_id, 'revision', new.revision,
      'revision_type', new.revision_type, 'revision_reason', new.revision_reason));

  elsif new.status is distinct from old.status then
    v_action  := 'report_' || new.status::text;
    v_details := jsonb_strip_nulls(jsonb_build_object(
      'from', old.status, 'to', new.status,
      'revision', new.revision, 'data_hash', new.data_hash,
      'cancel_reason', case when new.status = 'cancelled' then new.cancel_reason end));

  elsif new.status in ('draft', 'returned') then
    return null;   -- autosave de rascunho não polui a trilha

  else
    v_action := 'report_edited';
    select coalesce(jsonb_agg(n.key), '[]'::jsonb) into v_changed
      from jsonb_each(to_jsonb(new)) as n(key, value)
      join jsonb_each(to_jsonb(old)) as o(key, value) on o.key = n.key
     where n.value is distinct from o.value
       and n.key <> 'updated_at';
    v_details := jsonb_build_object('changed_columns', v_changed);
    if new.administrative_data is distinct from old.administrative_data then
      v_details := v_details || jsonb_build_object(
        'administrative_before', old.administrative_data,
        'administrative_after',  new.administrative_data);
    end if;
  end if;

  insert into public.audit_log (tenant_id, actor_id, actor_role, action, entity, entity_id, details)
  values (new.tenant_id, auth.uid(), private.my_role()::text, v_action, 'reports', new.id, v_details);
  return null;
end $$;
