-- =====================================================================
-- Axos Relatórios | migração 0017: Fase 2c da Portaria Inmetro 62/2026
--
-- Aparelho não confiável e análise de impacto:
--   - marcar o aparelho como não confiável é abrir uma análise, com motivo
--     e período (padrão: da última calibração até hoje, ajustável);
--   - para cada laudo emitido com o aparelho no período, o administrador ou
--     supervisor registra "sem impacto" (com justificativa) ou "revisar",
--     que abre a revisão do tipo aparelho_nao_confiavel;
--   - o aparelho só sai de "não confiável" depois de todos os laudos decididos;
--   - laudo ainda não emitido com aparelho não confiável não é emitido.
-- Análise e decisões só aceitam inserção. Roda depois da 0016.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Análise de impacto (uma por marcação do aparelho) e decisão por laudo
-- ---------------------------------------------------------------------
create table if not exists public.instrument_impact_analyses (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references public.tenants (id) on delete restrict,
  instrument_id uuid not null,
  reason        text not null check (length(btrim(reason)) >= 10),
  period_start  date not null,
  period_end    date not null,
  created_by    uuid,
  created_at    timestamptz not null default now(),
  check (period_end >= period_start),
  unique (id, tenant_id),
  foreign key (instrument_id, tenant_id) references public.instruments (id, tenant_id)
);
create index if not exists impact_analyses_instrument_idx on public.instrument_impact_analyses (instrument_id, created_at desc);
create index if not exists impact_analyses_tenant_idx on public.instrument_impact_analyses (tenant_id);

create table if not exists public.instrument_impact_decisions (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null,
  analysis_id   uuid not null,
  report_id     uuid not null,
  decision      text not null check (decision in ('sem_impacto', 'revisar')),
  justification text not null check (length(btrim(justification)) >= 10),
  revision_id   uuid,
  decided_by    uuid,
  decided_at    timestamptz not null default now(),
  unique (analysis_id, report_id),
  foreign key (analysis_id, tenant_id) references public.instrument_impact_analyses (id, tenant_id),
  foreign key (report_id, tenant_id) references public.reports (id, tenant_id),
  foreign key (revision_id, tenant_id) references public.reports (id, tenant_id)
);
create index if not exists impact_decisions_report_idx on public.instrument_impact_decisions (report_id);
create index if not exists impact_decisions_revision_idx on public.instrument_impact_decisions (revision_id);
create index if not exists impact_decisions_tenant_idx on public.instrument_impact_decisions (tenant_id);

-- Laudos emitidos com o aparelho dentro do período, com a decisão (se houver).
-- Roda com as permissões de quem chama: só administrador e supervisor veem a análise.
create or replace function public.laudos_da_analise(p_analysis uuid)
returns table (report_id uuid, report_number text, revision int, equipment_tag text,
               inspection_date date, decision text, justification text, revision_id uuid,
               decided_at timestamptz)
language sql stable set search_path = '' as $$
  select r.id, r.report_number, r.revision, r.equipment_tag, r.inspection_date,
         d.decision, d.justification, d.revision_id, d.decided_at
    from public.instrument_impact_analyses a
    join public.report_instruments ri on ri.instrument_id = a.instrument_id
    join public.reports r on r.id = ri.report_id
    left join public.instrument_impact_decisions d on d.analysis_id = a.id and d.report_id = r.id
   where a.id = p_analysis
     and r.inspection_date between a.period_start and a.period_end
     and (r.status = 'issued' or d.id is not null)
   order by r.inspection_date, r.report_number
$$;
revoke all on function public.laudos_da_analise(uuid) from public, anon;
grant execute on function public.laudos_da_analise(uuid) to authenticated;

-- Há laudo emitido ainda sem decisão em alguma análise do aparelho?
create or replace function private.aparelho_com_pendencia(p_instrument uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
      from public.instrument_impact_analyses a
      join public.report_instruments ri on ri.instrument_id = a.instrument_id
      join public.reports r on r.id = ri.report_id
     where a.instrument_id = p_instrument
       and r.status = 'issued'
       and r.inspection_date between a.period_start and a.period_end
       and not exists (select 1 from public.instrument_impact_decisions d
                        where d.analysis_id = a.id and d.report_id = r.id))
$$;

-- ---------------------------------------------------------------------
-- 2. Abrir a análise marca o aparelho como não confiável
-- ---------------------------------------------------------------------
create or replace function private.impact_analysis_before_insert()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.created_by := auth.uid();
  new.created_at := now();
  new.reason := btrim(new.reason);
  if new.period_end > current_date then
    raise exception 'IMPACT_PERIOD_INVALID' using hint = 'O período não pode terminar depois de hoje.';
  end if;
  if exists (select 1 from public.instruments i where i.id = new.instrument_id and i.situacao = 'nao_confiavel') then
    raise exception 'IMPACT_ANALYSIS_OPEN' using hint = 'Este aparelho já está marcado como não confiável.';
  end if;
  return new;
end $$;

create or replace function private.impact_analysis_after_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform set_config('axos.analise_impacto', 'on', true);
  update public.instruments set situacao = 'nao_confiavel' where id = new.instrument_id;
  perform set_config('axos.analise_impacto', 'off', true);
  return null;
end $$;

drop trigger if exists impact_analyses_before_insert on public.instrument_impact_analyses;
create trigger impact_analyses_before_insert before insert on public.instrument_impact_analyses
  for each row execute function private.impact_analysis_before_insert();
drop trigger if exists impact_analyses_after_insert on public.instrument_impact_analyses;
create trigger impact_analyses_after_insert after insert on public.instrument_impact_analyses
  for each row execute function private.impact_analysis_after_insert();
drop trigger if exists impact_analyses_imutavel on public.instrument_impact_analyses;
create trigger impact_analyses_imutavel before update or delete on public.instrument_impact_analyses
  for each row execute function private.registro_imutavel();
drop trigger if exists impact_analyses_audit on public.instrument_impact_analyses;
create trigger impact_analyses_audit after insert on public.instrument_impact_analyses
  for each row execute function private.audit_row();

-- "Não confiável" só pela análise; só sai dela sem laudo pendente
create or replace function private.instruments_situacao_controlada()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.situacao is not distinct from old.situacao
     or coalesce(current_setting('axos.analise_impacto', true), 'off') = 'on' then
    return new;
  end if;
  if new.situacao = 'nao_confiavel' then
    raise exception 'IMPACT_ANALYSIS_REQUIRED'
      using hint = 'Para marcar como não confiável, abra a análise de impacto do aparelho.';
  end if;
  if old.situacao = 'nao_confiavel' and private.aparelho_com_pendencia(new.id) then
    raise exception 'IMPACT_ANALYSIS_PENDING'
      using hint = 'Registre a decisão de todos os laudos da análise de impacto antes de mudar a situação do aparelho.';
  end if;
  return new;
end $$;

drop trigger if exists instruments_situacao_controlada on public.instruments;
create trigger instruments_situacao_controlada before update on public.instruments
  for each row execute function private.instruments_situacao_controlada();

-- ---------------------------------------------------------------------
-- 3. Decisão por laudo; "revisar" abre a revisão aparelho_nao_confiavel
-- ---------------------------------------------------------------------
create or replace function private.impact_decision_before_insert()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.decided_by := auth.uid();
  new.decided_at := now();
  new.justification := btrim(new.justification);
  new.revision_id := null;
  if not exists (
    select 1 from public.laudos_da_analise(new.analysis_id) l
     where l.report_id = new.report_id and l.decision is null
  ) then
    raise exception 'IMPACT_REPORT_INVALID'
      using hint = 'O laudo não é um laudo emitido com este aparelho dentro do período da análise.';
  end if;
  if new.decision = 'revisar' then
    new.revision_id := public.create_report_revision(new.report_id, 'aparelho_nao_confiavel', new.justification);
  end if;
  return new;
end $$;

drop trigger if exists impact_decisions_before_insert on public.instrument_impact_decisions;
create trigger impact_decisions_before_insert before insert on public.instrument_impact_decisions
  for each row execute function private.impact_decision_before_insert();
drop trigger if exists impact_decisions_imutavel on public.instrument_impact_decisions;
create trigger impact_decisions_imutavel before update or delete on public.instrument_impact_decisions
  for each row execute function private.registro_imutavel();
drop trigger if exists impact_decisions_audit on public.instrument_impact_decisions;
create trigger impact_decisions_audit after insert on public.instrument_impact_decisions
  for each row execute function private.audit_row();

-- ---------------------------------------------------------------------
-- 4. Permissões: só administrador e supervisor veem e registram
-- ---------------------------------------------------------------------
alter table public.instrument_impact_analyses enable row level security;
alter table public.instrument_impact_decisions enable row level security;

drop policy if exists impact_analyses_select on public.instrument_impact_analyses;
create policy impact_analyses_select on public.instrument_impact_analyses for select to authenticated
  using (tenant_id = (select private.my_tenant_id()) and (select private.is_reviewer()));
drop policy if exists impact_analyses_insert on public.instrument_impact_analyses;
create policy impact_analyses_insert on public.instrument_impact_analyses for insert to authenticated
  with check (tenant_id = (select private.my_tenant_id()) and (select private.is_reviewer()));

drop policy if exists impact_decisions_select on public.instrument_impact_decisions;
create policy impact_decisions_select on public.instrument_impact_decisions for select to authenticated
  using (tenant_id = (select private.my_tenant_id()) and (select private.is_reviewer()));
drop policy if exists impact_decisions_insert on public.instrument_impact_decisions;
create policy impact_decisions_insert on public.instrument_impact_decisions for insert to authenticated
  with check (tenant_id = (select private.my_tenant_id()) and (select private.is_reviewer()));

revoke all on public.instrument_impact_analyses, public.instrument_impact_decisions from anon;
revoke update, delete, truncate on public.instrument_impact_analyses, public.instrument_impact_decisions from authenticated;

-- ---------------------------------------------------------------------
-- 5. Regras do laudo: igual à 0016, mais o bloqueio na emissão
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
    -- Aparelho marcado como não confiável depois do envio: não emite (0017)
    if exists (
      select 1
        from public.report_instruments ri
        join public.instruments i on i.id = ri.instrument_id
       where ri.report_id = new.id and i.situacao = 'nao_confiavel'
    ) then
      raise exception 'INSTRUMENT_NOT_RELIABLE'
        using hint = 'Há aparelho marcado como não confiável. Devolva o laudo ao inspetor para trocar o aparelho.';
    end if;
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
