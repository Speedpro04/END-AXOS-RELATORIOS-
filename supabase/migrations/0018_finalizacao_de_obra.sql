-- =====================================================================
-- Axos Relatórios | migração 0018: Finalização de Obra em duas etapas
--
-- A obra só é concluída em duas etapas, pela gestão da empresa:
--   1. supervisor ou administrador pede a finalização, com motivo; a obra
--      continua ativa e o pedido pode ser desfeito ("Reativar obra");
--   2. o administrador confirma. Tem de ser outra pessoa, a não ser que
--      quem pediu seja o único administrador ativo (plano Individual ou
--      empresa com um só administrador). Laudo em rascunho, enviado,
--      devolvido ou aprovado impede a confirmação.
-- Obra concluída volta a ativa só pelo administrador, com motivo.
-- Cada passo fica no histórico site_finalization_events (só inserção).
-- A situação da obra não muda mais por gravação direta. Roda depois da 0017.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Pedido e conclusão na própria obra
-- ---------------------------------------------------------------------
alter table public.sites
  add column if not exists finalization_requested_by uuid,
  add column if not exists finalization_requested_at timestamptz,
  add column if not exists finalization_reason       text,
  add column if not exists concluded_by              uuid,
  add column if not exists concluded_at              timestamptz;

-- ---------------------------------------------------------------------
-- 2. Histórico de cada passo (evidência para auditoria)
-- ---------------------------------------------------------------------
create table if not exists public.site_finalization_events (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null,
  site_id    uuid not null,
  event      text not null check (event in ('pedido', 'pedido_desfeito', 'confirmada', 'reativada')),
  reason     text,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  foreign key (site_id, tenant_id) references public.sites (id, tenant_id)
);
create index if not exists site_finalization_events_site_idx on public.site_finalization_events (site_id, created_at desc);
create index if not exists site_finalization_events_tenant_idx on public.site_finalization_events (tenant_id);

alter table public.site_finalization_events enable row level security;
drop policy if exists site_finalization_events_select on public.site_finalization_events;
create policy site_finalization_events_select on public.site_finalization_events for select to authenticated
  using (tenant_id = (select private.my_tenant_id()) and (select private.is_reviewer()));
-- Sem política de inserção: só as funções abaixo gravam
revoke all on public.site_finalization_events from anon;
revoke insert, update, delete, truncate on public.site_finalization_events from authenticated;

drop trigger if exists site_finalization_events_imutavel on public.site_finalization_events;
create trigger site_finalization_events_imutavel before update or delete on public.site_finalization_events
  for each row execute function private.registro_imutavel();
drop trigger if exists site_finalization_events_audit on public.site_finalization_events;
create trigger site_finalization_events_audit after insert on public.site_finalization_events
  for each row execute function private.audit_row();

-- ---------------------------------------------------------------------
-- 3. A situação da obra só muda pelas funções da finalização
-- ---------------------------------------------------------------------
create or replace function private.sites_finalizacao_controlada()
returns trigger language plpgsql set search_path = '' as $$
begin
  if coalesce(current_setting('axos.finalizacao', true), 'off') = 'on' then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.situation <> 'active' or new.finalization_requested_at is not null or new.concluded_at is not null then
      raise exception 'SITE_FINALIZATION_FLOW'
        using hint = 'Obra nova nasce ativa. A conclusão é feita pela Finalização de Obra em duas etapas.';
    end if;
    return new;
  end if;
  if new.situation is distinct from old.situation
     or new.finalization_requested_by is distinct from old.finalization_requested_by
     or new.finalization_requested_at is distinct from old.finalization_requested_at
     or new.finalization_reason       is distinct from old.finalization_reason
     or new.concluded_by              is distinct from old.concluded_by
     or new.concluded_at              is distinct from old.concluded_at then
    raise exception 'SITE_FINALIZATION_FLOW'
      using hint = 'A situação da obra só muda pela Finalização de Obra em duas etapas.';
  end if;
  return new;
end $$;

drop trigger if exists sites_finalizacao_controlada on public.sites;
create trigger sites_finalizacao_controlada before insert or update on public.sites
  for each row execute function private.sites_finalizacao_controlada();

-- ---------------------------------------------------------------------
-- 4. Laudos que impedem a finalização
-- ---------------------------------------------------------------------
create or replace function public.laudos_em_andamento_da_obra(p_site uuid)
returns table (report_id uuid, report_number text, revision int, equipment_tag text, status text)
language sql stable security definer set search_path = '' as $$
  select r.id, r.report_number, r.revision, r.equipment_tag, r.status::text
    from public.reports r
    join public.work_orders w on w.id = r.work_order_id
   where w.site_id = p_site
     and r.tenant_id = (select private.my_tenant_id())
     and (select private.is_reviewer())
     and r.status in ('draft', 'submitted', 'returned', 'approved')
   order by r.created_at
$$;
revoke all on function public.laudos_em_andamento_da_obra(uuid) from public, anon;
grant execute on function public.laudos_em_andamento_da_obra(uuid) to authenticated;

-- Obra do usuário, travada para a mudança
create or replace function private.obra_para_finalizar(p_site uuid)
returns public.sites language plpgsql security definer set search_path = '' as $$
declare
  v_site public.sites;
begin
  select * into v_site from public.sites s
   where s.id = p_site and s.tenant_id = (select private.my_tenant_id())
   for update;
  if not found then
    raise exception 'SITE_NOT_FOUND' using hint = 'Obra não encontrada.';
  end if;
  return v_site;
end $$;

-- ---------------------------------------------------------------------
-- 5. Etapa 1: pedir a finalização (supervisor ou administrador)
-- ---------------------------------------------------------------------
create or replace function public.pedir_finalizacao_obra(p_site uuid, p_motivo text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_site public.sites;
begin
  if not (select private.is_reviewer()) then
    raise exception 'SITE_FINALIZATION_FORBIDDEN' using hint = 'Só supervisor ou administrador pede a finalização da obra.';
  end if;
  v_site := private.obra_para_finalizar(p_site);
  if v_site.situation <> 'active' then
    raise exception 'SITE_NOT_ACTIVE' using hint = 'A obra não está ativa.';
  end if;
  if v_site.finalization_requested_at is not null then
    raise exception 'SITE_FINALIZATION_ALREADY_REQUESTED' using hint = 'A finalização desta obra já foi pedida.';
  end if;
  if length(btrim(coalesce(p_motivo, ''))) < 10 then
    raise exception 'SITE_REASON_REQUIRED' using hint = 'Escreva o motivo com pelo menos 10 letras.';
  end if;

  perform set_config('axos.finalizacao', 'on', true);
  update public.sites
     set finalization_requested_by = auth.uid(), finalization_requested_at = now(),
         finalization_reason = btrim(p_motivo), updated_at = now()
   where id = v_site.id;
  perform set_config('axos.finalizacao', 'off', true);
  insert into public.site_finalization_events (tenant_id, site_id, event, reason, created_by)
  values (v_site.tenant_id, v_site.id, 'pedido', btrim(p_motivo), auth.uid());
end $$;

-- "Reativar obra" na etapa 1: desfaz o pedido
create or replace function public.desfazer_pedido_finalizacao(p_site uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_site public.sites;
begin
  if not (select private.is_reviewer()) then
    raise exception 'SITE_FINALIZATION_FORBIDDEN' using hint = 'Só supervisor ou administrador desfaz o pedido de finalização.';
  end if;
  v_site := private.obra_para_finalizar(p_site);
  if v_site.situation <> 'active' or v_site.finalization_requested_at is null then
    raise exception 'SITE_FINALIZATION_NOT_REQUESTED' using hint = 'Não há pedido de finalização aberto nesta obra.';
  end if;

  perform set_config('axos.finalizacao', 'on', true);
  update public.sites
     set finalization_requested_by = null, finalization_requested_at = null,
         finalization_reason = null, updated_at = now()
   where id = v_site.id;
  perform set_config('axos.finalizacao', 'off', true);
  insert into public.site_finalization_events (tenant_id, site_id, event, created_by)
  values (v_site.tenant_id, v_site.id, 'pedido_desfeito', auth.uid());
end $$;

-- ---------------------------------------------------------------------
-- 6. Etapa 2: confirmar a finalização (só administrador)
-- ---------------------------------------------------------------------
create or replace function public.confirmar_finalizacao_obra(p_site uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_site public.sites;
begin
  if (select private.my_role()) is distinct from 'admin' then
    raise exception 'SITE_FINALIZATION_ADMIN_ONLY' using hint = 'Só o administrador confirma a finalização da obra.';
  end if;
  v_site := private.obra_para_finalizar(p_site);
  if v_site.situation <> 'active' or v_site.finalization_requested_at is null then
    raise exception 'SITE_FINALIZATION_NOT_REQUESTED' using hint = 'Primeiro é preciso pedir a finalização (etapa 1).';
  end if;
  -- Outra pessoa confirma, a não ser que quem pediu seja o único administrador ativo
  if v_site.finalization_requested_by = auth.uid() and exists (
    select 1 from public.profiles p
     where p.tenant_id = v_site.tenant_id and p.role = 'admin' and p.active and p.id <> auth.uid()
  ) then
    raise exception 'SITE_FINALIZATION_SAME_PERSON' using hint = 'Quem pediu a finalização não pode confirmar. Outro administrador confirma.';
  end if;
  if exists (select 1 from public.laudos_em_andamento_da_obra(v_site.id)) then
    raise exception 'SITE_HAS_OPEN_REPORTS' using hint = 'Há laudo em rascunho, em revisão ou aguardando emissão nesta obra.';
  end if;

  perform set_config('axos.finalizacao', 'on', true);
  update public.sites
     set situation = 'concluded', concluded_by = auth.uid(), concluded_at = now(),
         finalization_requested_by = null, finalization_requested_at = null,
         finalization_reason = null, updated_at = now()
   where id = v_site.id;
  perform set_config('axos.finalizacao', 'off', true);
  insert into public.site_finalization_events (tenant_id, site_id, event, reason, created_by)
  values (v_site.tenant_id, v_site.id, 'confirmada', v_site.finalization_reason, auth.uid());
end $$;

-- Obra concluída volta a ativa: só administrador, com motivo
create or replace function public.reativar_obra(p_site uuid, p_motivo text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_site public.sites;
begin
  if (select private.my_role()) is distinct from 'admin' then
    raise exception 'SITE_FINALIZATION_ADMIN_ONLY' using hint = 'Só o administrador reativa uma obra concluída.';
  end if;
  v_site := private.obra_para_finalizar(p_site);
  if v_site.situation <> 'concluded' then
    raise exception 'SITE_NOT_CONCLUDED' using hint = 'A obra não está concluída.';
  end if;
  if length(btrim(coalesce(p_motivo, ''))) < 10 then
    raise exception 'SITE_REASON_REQUIRED' using hint = 'Escreva o motivo com pelo menos 10 letras.';
  end if;

  perform set_config('axos.finalizacao', 'on', true);
  update public.sites
     set situation = 'active', concluded_by = null, concluded_at = null, updated_at = now()
   where id = v_site.id;
  perform set_config('axos.finalizacao', 'off', true);
  insert into public.site_finalization_events (tenant_id, site_id, event, reason, created_by)
  values (v_site.tenant_id, v_site.id, 'reativada', btrim(p_motivo), auth.uid());
end $$;

revoke all on function private.obra_para_finalizar(uuid) from public, anon, authenticated;
revoke all on function public.pedir_finalizacao_obra(uuid, text) from public, anon;
revoke all on function public.desfazer_pedido_finalizacao(uuid) from public, anon;
revoke all on function public.confirmar_finalizacao_obra(uuid) from public, anon;
revoke all on function public.reativar_obra(uuid, text) from public, anon;
grant execute on function public.pedir_finalizacao_obra(uuid, text) to authenticated;
grant execute on function public.desfazer_pedido_finalizacao(uuid) to authenticated;
grant execute on function public.confirmar_finalizacao_obra(uuid) to authenticated;
grant execute on function public.reativar_obra(uuid, text) to authenticated;
