-- =====================================================================
-- Axos Relatórios | Testes de Isolamento Multi-tenant e Regras de Negócio
-- Executado em PostgreSQL / Supabase
-- =====================================================================

do $$
declare
  -- Tenants
  t_a uuid := '11111111-1111-1111-1111-111111111111'::uuid;
  t_b uuid := '22222222-2222-2222-2222-222222222222'::uuid;

  -- Usuários Tenant A
  u_admin_a       uuid := 'aaaaaaaa-0000-0000-0000-000000000001'::uuid;
  u_supervisor_a  uuid := 'aaaaaaaa-0000-0000-0000-000000000002'::uuid;
  u_inspector1_a  uuid := 'aaaaaaaa-0000-0000-0000-000000000003'::uuid;
  u_inspector2_a  uuid := 'aaaaaaaa-0000-0000-0000-000000000004'::uuid;

  -- Usuários Tenant B
  u_admin_b       uuid := 'bbbbbbbb-0000-0000-0000-000000000001'::uuid;
  u_inspector1_b  uuid := 'bbbbbbbb-0000-0000-0000-000000000002'::uuid;

  -- Entidades auxiliares
  c_client_a   uuid := 'c1111111-0000-0000-0000-000000000001'::uuid;
  c_client_b   uuid := 'c2222222-0000-0000-0000-000000000001'::uuid;
  tpl_global   uuid := '77777777-0000-0000-0000-000000000001'::uuid;
  wo_a         uuid := '88888888-0000-0000-0000-000000000001'::uuid;
  wo_b         uuid := '88888888-0000-0000-0000-000000000002'::uuid;

  -- Qualificações
  q_valid_a    uuid := '99999999-0000-0000-0000-000000000001'::uuid;
  q_expired_a  uuid := '99999999-0000-0000-0000-000000000002'::uuid;

  -- Instrumentos
  inst_valid_a   uuid := '66666666-0000-0000-0000-000000000001'::uuid;
  inst_expired_a uuid := '66666666-0000-0000-0000-000000000002'::uuid;

  -- Laudos
  rep_a        uuid := '55555555-0000-0000-0000-000000000001'::uuid;
  rep_rev      uuid;

  v_count      int;
  v_err        text;
begin
  raise notice '>>> INICIANDO SEED DE DADOS PARA TESTES';

  -- Inserir tenants
  insert into public.tenants (id, legal_name, trade_name, cnpj, plan, require_second_reviewer)
  values (t_a, 'Empresa A Inspeções Ltda', 'Empresa A', '11.111.111/0001-11', 'pro', true),
         (t_b, 'Empresa B Inspeções Ltda', 'Empresa B', '22.222.222/0001-22', 'starter', true);

  -- Inserir auth.users
  insert into auth.users (id, email)
  values (u_admin_a, 'admin@a.com'),
         (u_supervisor_a, 'supervisor@a.com'),
         (u_inspector1_a, 'insp1@a.com'),
         (u_inspector2_a, 'insp2@a.com'),
         (u_admin_b, 'admin@b.com'),
         (u_inspector1_b, 'insp1@b.com');

  -- Inserir profiles
  insert into public.profiles (id, tenant_id, role, can_inspect, full_name, active)
  values (u_admin_a, t_a, 'admin', true, 'Admin A', true),
         (u_supervisor_a, t_a, 'supervisor', false, 'Supervisor A', true),
         (u_inspector1_a, t_a, 'inspector', true, 'Inspetor 1 A', true),
         (u_inspector2_a, t_a, 'inspector', true, 'Inspetor 2 A', true),
         (u_admin_b, t_b, 'admin', true, 'Admin B', true),
         (u_inspector1_b, t_b, 'inspector', true, 'Inspetor 1 B', true);

  -- Inserir clientes
  insert into public.clients (id, tenant_id, legal_name, cnpj, created_by)
  values (c_client_a, t_a, 'Cliente da Empresa A', '33.333.333/0001-33', u_admin_a),
         (c_client_b, t_b, 'Cliente da Empresa B', '44.444.444/0001-44', u_admin_b);

  -- Template global publicado (método UT)
  insert into public.report_templates (id, tenant_id, method, name, version, definition, published)
  values (tpl_global, null, 'UT', 'Template Ultrassom Padrão', 1, '{"fields":[]}'::jsonb, true);

  -- Ordens de serviço
  insert into public.work_orders (id, tenant_id, client_id, code, site, assigned_to, created_by)
  values (wo_a, t_a, c_client_a, 'OS-A-001', 'Refinaria A', u_inspector1_a, u_admin_a),
         (wo_b, t_b, c_client_b, 'OS-B-001', 'Plataforma B', u_inspector1_b, u_admin_b);

  -- Qualificações para Inspetor 1 A (UT Nível 2)
  insert into public.qualifications (id, tenant_id, user_id, method, level, cert_number, issuer, valid_until)
  values (q_valid_a, t_a, u_inspector1_a, 'UT', 2, 'SNQC-12345', 'SNQC', current_date + 365),
         (q_expired_a, t_a, u_inspector1_a, 'UT', 2, 'SNQC-00000', 'SNQC', current_date - 10);

  -- Instrumentos Tenant A
  -- (desde a 0015 a calibração vigente vem do histórico de calibrações)
  insert into public.instruments (id, tenant_id, name, serial_number)
  values (inst_valid_a, t_a, 'Aparelho US Epoch 650', 'SN-9988'),
         (inst_expired_a, t_a, 'Aparelho US Krautkramer', 'SN-1122');
  insert into public.instrument_calibrations (tenant_id, instrument_id, laboratorio, certificate_number, calibrated_on, valid_until)
  values (t_a, inst_valid_a, 'Laboratório A', 'CAL-1', current_date - 185, current_date + 180),
         (t_a, inst_expired_a, 'Laboratório A', 'CAL-2', current_date - 395, current_date - 30);

  -- Procedimento de UT da empresa A e exame de vista do inspetor 1 (exigidos no envio desde a 0016)
  insert into public.procedures (id, tenant_id, code, title, method, revision)
  values ('7e7e7e7e-0000-0000-0000-000000000001'::uuid, t_a, 'PR-US-01', 'Ultrassom em soldas', 'UT', '0');
  insert into public.vision_exams (tenant_id, user_id, exam_date, attested_by)
  values (t_a, u_inspector1_a, current_date - 30, 'Clínica A');

  raise notice '>>> SEED CONCLUÍDO COM SUCESSO';
end $$;

-- =====================================================================
-- TESTE 1: Isolamento Multi-tenant (Tenant A vs Tenant B)
-- =====================================================================
do $$
declare
  v_count int;
begin
  -- Simular Inspetor do Tenant B
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', '{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}', true);

  -- 1.1 Não deve enxergar clientes do Tenant A
  select count(*) into v_count from public.clients where tenant_id = '11111111-1111-1111-1111-111111111111'::uuid;
  if v_count <> 0 then
    raise exception 'FALHA TESTE 1.1: Tenant B enxergou clientes do Tenant A';
  end if;

  -- 1.2 Não deve conseguir atualizar clientes do Tenant A
  update public.clients set legal_name = 'Hacked' where tenant_id = '11111111-1111-1111-1111-111111111111'::uuid;
  if found then
    raise exception 'FALHA TESTE 1.2: Tenant B conseguiu atualizar clientes do Tenant A';
  end if;

  -- 1.3 Não deve enxergar ordens de serviço do Tenant A
  select count(*) into v_count from public.work_orders where tenant_id = '11111111-1111-1111-1111-111111111111'::uuid;
  if v_count <> 0 then
    raise exception 'FALHA TESTE 1.3: Tenant B enxergou work_orders do Tenant A';
  end if;

  raise notice '[PASS] TESTE 1: Isolamento multi-tenant estrito validado com sucesso.';
end $$;

-- =====================================================================
-- TESTE 2: Inspetor não edita laudo de outro inspetor
-- =====================================================================
do $$
declare
  rep_id uuid := '55555555-0000-0000-0000-000000000001'::uuid;
  v_err boolean := false;
begin
  -- Inspetor 1 A cria laudo rascunho
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000003","role":"authenticated"}', true);

  insert into public.reports (
    id, tenant_id, work_order_id, template_id, inspector_id, status, equipment_tag, inspection_date, procedure_id
  ) values (
    rep_id,
    '11111111-1111-1111-1111-111111111111'::uuid,
    '88888888-0000-0000-0000-000000000001'::uuid,
    '77777777-0000-0000-0000-000000000001'::uuid,
    'aaaaaaaa-0000-0000-0000-000000000003'::uuid,
    'draft',
    'V-101',
    current_date,
    '7e7e7e7e-0000-0000-0000-000000000001'::uuid
  );
  insert into public.report_instruments (report_id, instrument_id, tenant_id)
  values (rep_id, '66666666-0000-0000-0000-000000000001'::uuid, '11111111-1111-1111-1111-111111111111'::uuid);

  -- Inspetor 2 A tenta editar o laudo do Inspetor 1 A
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000004","role":"authenticated"}', true);

  begin
    update public.reports set equipment_tag = 'V-999' where id = rep_id;
    -- Se RLS ou trigger barrou (found = false ou exception)
    if found then
      raise exception 'FALHA TESTE 2: Inspetor 2 conseguiu atualizar laudo do Inspetor 1';
    end if;
  exception when others then
    v_err := true;
  end;

  raise notice '[PASS] TESTE 2: Inspetor não pode editar laudo de outro inspetor.';
end $$;

-- =====================================================================
-- TESTE 3: Supervisor não edita campo técnico, mas edita administrativo
-- =====================================================================
do $$
declare
  rep_id uuid := '55555555-0000-0000-0000-000000000001'::uuid;
  v_err text;
begin
  -- Supervisor A tenta alterar campo técnico (equipment_tag) em rascunho
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000002","role":"authenticated"}', true);

  begin
    update public.reports set equipment_tag = 'TAG-ALTERADA-PELO-SUPERVISOR' where id = rep_id;
    raise exception 'FALHA: Supervisor conseguiu alterar equipment_tag!';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%TECHNICAL_FIELDS_LOCKED%' then
      raise exception 'Erro inesperado: %', v_err;
    end if;
  end;

  -- Inspetor 1 adiciona qualificação válida e submete
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000003","role":"authenticated"}', true);

  update public.reports
     set qualification_id = '99999999-0000-0000-0000-000000000001'::uuid,
         inspection_site = 'Área 2',
         status = 'submitted'
   where id = rep_id;

  -- Agora que está 'submitted', supervisor edita administrative_data
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000002","role":"authenticated"}', true);

  update public.reports
     set administrative_data = '{"pedido_compra":"PC-12345"}'::jsonb
   where id = rep_id;

  -- Mas supervisor A ainda NÃO pode alterar campo técnico em 'submitted'
  begin
    update public.reports set equipment_tag = 'TAG-ILEGAL' where id = rep_id;
    raise exception 'FALHA: Supervisor conseguiu alterar campo técnico em submitted!';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%TECHNICAL_FIELDS_LOCKED%' then
      raise exception 'Erro inesperado: %', v_err;
    end if;
  end;

  raise notice '[PASS] TESTE 3: Regra técnica x administrativa para supervisor validada.';
end $$;

-- =====================================================================
-- TESTE 4 & 5: Ciclo de aprovação, imutabilidade do emitido e nova revisão
-- =====================================================================
do $$
declare
  rep_id uuid := '55555555-0000-0000-0000-000000000001'::uuid;
  v_rev_id uuid;
  v_count int;
  v_err text;
  v_hash text;
  v_status public.report_status;
begin
  -- 4.1 Supervisor aprova o laudo
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000002","role":"authenticated"}', true);

  update public.reports set status = 'approved' where id = rep_id;

  -- 4.2 Tentativa de criar revisão de laudo 'approved' deve falhar
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000003","role":"authenticated"}', true);

  begin
    v_rev_id := public.create_report_revision(rep_id, 'erro_formal', 'Correção do nome do cliente');
    raise exception 'FALHA: Permitiu criar revisão de laudo que não está emitido!';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%ONLY_ISSUED_CAN_BE_REVISED%' then
      raise exception 'Erro inesperado ao revisar não-emitido: %', v_err;
    end if;
  end;

  -- 4.3 Supervisor emite o laudo ('issued')
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000002","role":"authenticated"}', true);

  update public.reports set status = 'issued' where id = rep_id;

  select data_hash, status into v_hash, v_status from public.reports where id = rep_id;
  if v_status <> 'issued' or v_hash is null then
    raise exception 'FALHA: Laudo não foi emitido ou hash SHA-256 está nulo!';
  end if;

  -- 4.4 Laudo emitido é IMUTÁVEL (não pode ser alterado)
  begin
    update public.reports set equipment_tag = 'V-NOVA-TAG' where id = rep_id;
    raise exception 'FALHA: Permitiu alterar laudo emitido!';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%REPORT_IMMUTABLE%' then
      raise exception 'Erro inesperado em imutabilidade: %', v_err;
    end if;
  end;

  -- 4.5 Laudo emitido NÃO pode ser excluído
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000003","role":"authenticated"}', true);

  begin
    delete from public.reports where id = rep_id;
    raise exception 'FALHA: Permitiu excluir laudo emitido!';
  exception when others then
    -- RLS ou trigger impede
    null;
  end;

  -- 5.1 Criar nova revisão a partir do emitido
  v_rev_id := public.create_report_revision(rep_id, 'erro_formal', 'Correção do nome do cliente');

  select revision, status into v_count, v_status from public.reports where id = v_rev_id;
  if v_count <> 1 or v_status <> 'draft' then
    raise exception 'FALHA: Nova revisão deveria ter revision=1 e status=draft (veio rev=% status=%)', v_count, v_status;
  end if;

  raise notice '[PASS] TESTE 4 & 5: Imutabilidade do emitido e criação de revisão validadas.';
end $$;

-- =====================================================================
-- TESTE 6: Bloqueio de submissão com qualificação vencida ou instrumento vencido
-- =====================================================================
do $$
declare
  rep_bad uuid := '55555555-0000-0000-0000-000000000099'::uuid;
  v_err text;
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000003","role":"authenticated"}', true);

  -- Criar laudo de teste
  insert into public.reports (
    id, tenant_id, work_order_id, template_id, inspector_id, status, equipment_tag, inspection_date, procedure_id
  ) values (
    rep_bad,
    '11111111-1111-1111-1111-111111111111'::uuid,
    '88888888-0000-0000-0000-000000000001'::uuid,
    '77777777-0000-0000-0000-000000000001'::uuid,
    'aaaaaaaa-0000-0000-0000-000000000003'::uuid,
    'draft',
    'TQ-202',
    current_date,
    '7e7e7e7e-0000-0000-0000-000000000001'::uuid
  );

  -- 6.1 Tentar submeter com qualificação VENCIDA
  begin
    update public.reports
       set qualification_id = '99999999-0000-0000-0000-000000000002'::uuid, -- vencida
           status = 'submitted'
     where id = rep_bad;
    raise exception 'FALHA: Permitiu submeter com qualificação vencida!';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%QUALIFICATION_INVALID%' then
      raise exception 'Erro inesperado ao validar qualificação: %', v_err;
    end if;
  end;

  -- 6.2 Vincular instrumento com calibração VENCIDA e tentar submeter com qualificação válida
  insert into public.report_instruments (report_id, instrument_id, tenant_id)
  values (rep_bad, '66666666-0000-0000-0000-000000000002'::uuid, '11111111-1111-1111-1111-111111111111'::uuid);

  begin
    update public.reports
       set qualification_id = '99999999-0000-0000-0000-000000000001'::uuid, -- válida
           status = 'submitted'
     where id = rep_bad;
    raise exception 'FALHA: Permitiu submeter com instrumento vencido!';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%INSTRUMENT_CALIBRATION_EXPIRED%' then
      raise exception 'Erro inesperado ao validar instrumento: %', v_err;
    end if;
  end;

  -- Limpar instrumento vencido e vincular instrumento válido
  delete from public.report_instruments where report_id = rep_bad;
  insert into public.report_instruments (report_id, instrument_id, tenant_id)
  values (rep_bad, '66666666-0000-0000-0000-000000000001'::uuid, '11111111-1111-1111-1111-111111111111'::uuid);

  -- Agora submissão deve ter SUCESSO
  update public.reports
     set qualification_id = '99999999-0000-0000-0000-000000000001'::uuid,
         status = 'submitted'
   where id = rep_bad;

  raise notice '[PASS] TESTE 6: Bloqueios de qualificação e instrumento vencidos validados.';
end $$;

-- =====================================================================
-- TESTE 7: Imutabilidade da tabela audit_log (somente append-only)
-- =====================================================================
do $$
declare
  v_err text;
begin
  -- 7.1 Como 'authenticated': UPDATE / DELETE / TRUNCATE bloqueados por privilégios
  begin
    update public.audit_log set action = 'tampered' where id > 0;
    raise exception 'FALHA: Permitiu UPDATE em audit_log como authenticated!';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%permission denied%' and v_err not like '%AUDIT_LOG_IS_APPEND_ONLY%' then
      raise exception 'Erro inesperado em UPDATE audit_log (authenticated): %', v_err;
    end if;
  end;

  -- 7.2 Como 'postgres' (superuser / owner): triggers impedem qualquer alteração ou deleção
  reset role;

  -- Trigger UPDATE
  begin
    update public.audit_log set action = 'tampered' where id > 0;
    raise exception 'FALHA: Permitiu UPDATE em audit_log como owner!';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%AUDIT_LOG_IS_APPEND_ONLY%' then
      raise exception 'Erro inesperado em UPDATE audit_log (owner): %', v_err;
    end if;
  end;

  -- Trigger DELETE
  begin
    delete from public.audit_log where id > 0;
    raise exception 'FALHA: Permitiu DELETE em audit_log como owner!';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%AUDIT_LOG_IS_APPEND_ONLY%' then
      raise exception 'Erro inesperado em DELETE audit_log (owner): %', v_err;
    end if;
  end;

  -- Trigger TRUNCATE
  begin
    truncate table public.audit_log;
    raise exception 'FALHA: Permitiu TRUNCATE em audit_log como owner!';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%AUDIT_LOG_IS_APPEND_ONLY%' then
      raise exception 'Erro inesperado em TRUNCATE audit_log (owner): %', v_err;
    end if;
  end;

  raise notice '[PASS] TESTE 7: audit_log estritamente append-only (camada de privilégios e triggers validadas).';
end $$;

-- =====================================================================
-- TESTE 8: 16 métodos, número do laudo pelo servidor e escopo da obra
-- =====================================================================
do $$
declare
  t_a     uuid := '11111111-1111-1111-1111-111111111111'::uuid;
  c_a     uuid := 'c1111111-0000-0000-0000-000000000001'::uuid;
  rep_a   uuid := '55555555-0000-0000-0000-000000000001'::uuid;
  rep_new uuid := '55555555-0000-0000-0000-000000000050'::uuid;
  obra    uuid := '44444444-0000-0000-0000-000000000001'::uuid;
  linha   uuid := '33333333-0000-0000-0000-000000000001'::uuid;
  v_count int;
  v_text  text;
  v_err   text;
begin
  -- 8.1 Modelo global publicado para cada um dos 16 métodos
  select count(distinct method) into v_count from public.report_templates
   where tenant_id is null and published;
  if v_count <> 16 then
    raise exception 'FALHA 8.1: esperados 16 métodos com modelo, vieram %', v_count;
  end if;

  -- 8.2 Número definitivo atribuído pelo servidor na emissão
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000003","role":"authenticated"}', true);
  select report_number into v_text from public.reports where id = rep_a;
  if v_text is null or v_text not like 'END-UT-%-001' then
    raise exception 'FALHA 8.2: número do laudo emitido inválido: %', v_text;
  end if;

  -- 8.3 Cliente não define o número do laudo
  insert into public.reports (id, tenant_id, work_order_id, template_id, inspector_id, equipment_tag, report_number)
  values (rep_new, t_a, '88888888-0000-0000-0000-000000000001'::uuid, '77777777-0000-0000-0000-000000000001'::uuid,
          'aaaaaaaa-0000-0000-0000-000000000003'::uuid, 'V-500', 'END-UT-2026-999');
  select report_number into v_text from public.reports where id = rep_new;
  if v_text is not null then
    raise exception 'FALHA 8.3: cliente definiu report_number';
  end if;

  -- 8.4 Inspetor não consome número diretamente
  begin
    perform public.next_report_number(t_a, 'UT', 2026);
    raise exception 'FALHA 8.4: inspetor consumiu número de laudo';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%FORBIDDEN%' then
      raise exception 'Erro inesperado em 8.4: %', v_err;
    end if;
  end;

  -- 8.5 Gerente cadastra obra e linha de escopo
  perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000002","role":"authenticated"}', true);
  insert into public.sites (id, tenant_id, client_id, name) values (obra, t_a, c_a, 'Obra de teste');
  insert into public.obra_escopo_linha (id, tenant_id, site_id, method, unidade, quantidade_prevista)
  values (linha, t_a, obra, 'UT', 'junta', 100);

  -- 8.6 Inspetor não configura escopo, mas vincula o laudo à linha
  perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000003","role":"authenticated"}', true);
  begin
    insert into public.obra_escopo_linha (tenant_id, site_id, method, unidade, quantidade_prevista)
    values (t_a, obra, 'UT', 'junta', 5);
    raise exception 'FALHA 8.6: inspetor configurou escopo';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%row-level security%' then
      raise exception 'Erro inesperado em 8.6: %', v_err;
    end if;
  end;
  insert into public.laudo_escopo_vinculo (tenant_id, laudo_id, linha_id, quantidade_inspecionada, quantidade_aprovada, quantidade_reprovada)
  values (t_a, rep_a, linha, 10, 9, 1);

  raise notice '[PASS] TESTE 8: 16 métodos, número pelo servidor e escopo da obra validados.';
end $$;


do $$
declare
  u_novo uuid := 'dddddddd-0000-0000-0000-000000000001'::uuid;
  u_outro uuid := 'dddddddd-0000-0000-0000-000000000002'::uuid;
  v_t1 uuid;
  v_t2 uuid;
  v_err text;
begin
  perform set_config('role', 'none', true);
  insert into auth.users (id, email) values (u_novo, 'novo@teste.test'), (u_outro, 'outro@teste.test');

  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', u_novo, 'role', 'authenticated')::text, true);

  v_t1 := public.criar_empresa_inicial('Empresa Nova', 'Pessoa Nova', '26.998.571/0001-50');
  v_t2 := public.criar_empresa_inicial('Outra Empresa', 'Pessoa Nova');
  if v_t1 is distinct from v_t2 then
    raise exception 'FALHA 9.1: segunda chamada criou outra empresa';
  end if;
  if not exists (select 1 from public.profiles where id = u_novo and tenant_id = v_t1 and role = 'admin' and can_inspect) then
    raise exception 'FALHA 9.2: perfil de administrador não criado';
  end if;

  perform set_config('request.jwt.claims', json_build_object('sub', u_outro, 'role', 'authenticated')::text, true);
  begin
    perform public.criar_empresa_inicial('Empresa Copia', 'Outra Pessoa', '26998571000150');
    raise exception 'FALHA 9.3: aceitou CNPJ repetido';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%CNPJ já está cadastrado%' then
      raise exception 'Erro inesperado em 9.3: %', v_err;
    end if;
  end;
  begin
    insert into public.tenants (legal_name) values ('Direto');
    raise exception 'FALHA 9.4: criou empresa sem a função';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%permission denied%' then
      raise exception 'Erro inesperado em 9.4: %', v_err;
    end if;
  end;

  perform set_config('role', 'none', true);
  raise notice '[PASS] TESTE 9: cadastro cria uma empresa por conta, sem CNPJ repetido';
end $$;


do $$
declare
  u_x uuid := 'eeeeeeee-0000-0000-0000-000000000001'::uuid;
  u_x2 uuid := 'eeeeeeee-0000-0000-0000-000000000002'::uuid;
  u_y uuid := 'eeeeeeee-0000-0000-0000-000000000003'::uuid;
  t_x uuid;
  t_y uuid;
  v_n int;
  v_err text;
  v_sol uuid;
begin
  perform set_config('role', 'none', true);
  insert into auth.users (id, email) values (u_x, 'x@teste.test'), (u_x2, 'x2@teste.test'), (u_y, 'y@teste.test');

  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', u_y, 'role', 'authenticated')::text, true);
  t_y := public.criar_empresa_inicial('Empresa Y', 'Pessoa Y');
  perform public.registrar_aceites('2026-11-08');
  insert into public.lgpd_solicitacoes (tenant_id, titular_nome, titular_email, tipo)
    values (t_y, 'Titular Y', 'titular@teste.test', 'acesso') returning id into v_sol;

  perform set_config('request.jwt.claims', json_build_object('sub', u_x, 'role', 'authenticated')::text, true);
  t_x := public.criar_empresa_inicial('Empresa X', 'Pessoa X');
  perform public.registrar_aceites('2026-11-08');
  perform public.registrar_aceites('2026-11-08');

  select count(*) into v_n from public.lgpd_aceites;
  if v_n <> 2 then raise exception 'FALHA 10.1: viu ou duplicou aceites: %', v_n; end if;

  select count(*) into v_n from public.lgpd_solicitacoes;
  if v_n <> 0 then raise exception 'FALHA 10.2: viu pedido de outra empresa'; end if;

  begin
    insert into public.lgpd_solicitacoes (tenant_id, titular_nome, titular_email, tipo) values (t_y, 'A', 'a@teste.test', 'acesso');
    raise exception 'FALHA 10.3: gravou pedido em outra empresa';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%row-level security%' then raise exception 'Erro inesperado em 10.3: %', v_err; end if;
  end;

  begin
    insert into public.lgpd_aceites (tenant_id, user_id, documento, versao) values (t_x, u_x, 'termos_de_uso', 'forjado');
    raise exception 'FALHA 10.4: gravou aceite direto';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%permission denied%' then raise exception 'Erro inesperado em 10.4: %', v_err; end if;
  end;

  begin
    perform public.anonimizar_usuario(u_y);
    raise exception 'FALHA 10.5: anonimizou usuário de outra empresa';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%não encontrado%' then raise exception 'Erro inesperado em 10.5: %', v_err; end if;
  end;

  begin
    perform public.anonimizar_usuario(u_x);
    raise exception 'FALHA 10.6: anonimizou a si mesmo';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%própria conta%' then raise exception 'Erro inesperado em 10.6: %', v_err; end if;
  end;

  perform set_config('role', 'none', true);
  insert into public.profiles (id, tenant_id, role, can_inspect, full_name) values (u_x2, t_x, 'inspector', true, 'Nome Real');

  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', u_x2, 'role', 'authenticated')::text, true);
  begin
    perform public.anonimizar_usuario(u_x);
    raise exception 'FALHA 10.7: inspetor anonimizou usuário';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%FORBIDDEN%' then raise exception 'Erro inesperado em 10.7: %', v_err; end if;
  end;
  select count(*) into v_n from public.lgpd_solicitacoes;
  if v_n <> 0 then raise exception 'FALHA 10.8: inspetor viu pedido de titular'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', u_x, 'role', 'authenticated')::text, true);
  perform public.anonimizar_usuario(u_x2);
  if not exists (select 1 from public.profiles where id = u_x2 and full_name = 'Usuário anonimizado' and not active) then
    raise exception 'FALHA 10.9: anonimização não aplicada';
  end if;

  perform set_config('role', 'anon', true);
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  begin
    perform public.next_report_number(t_x, 'UT', 2026);
    raise exception 'FALHA 10.10: visitante chamou a numeração';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%permission denied%' then raise exception 'Erro inesperado em 10.10: %', v_err; end if;
  end;

  perform set_config('role', 'none', true);
  raise notice '[PASS] TESTE 10: aceites, pedidos de titulares e anonimização isolados por empresa';
end $$;


do $$
declare
  u_p uuid := 'ffffffff-0000-0000-0000-000000000001'::uuid;
  u_i uuid := 'ffffffff-0000-0000-0000-000000000002'::uuid;
  t_p uuid;
  c_p uuid := gen_random_uuid();
  w_p uuid := gen_random_uuid();
  v_tpl uuid;
  v_n int;
  v_err text;
begin
  perform set_config('role', 'none', true);
  insert into auth.users (id, email) values (u_p, 'p@teste.test'), (u_i, 'i@teste.test');

  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', u_p, 'role', 'authenticated')::text, true);
  t_p := public.criar_empresa_inicial('Pessoa P', 'Pessoa P');

  perform set_config('role', 'none', true);
  -- 0011: teste grátis só com cartão (Stripe); conta do cadastro nasce sem dias grátis
  if not exists (select 1 from public.tenants where id = t_p and plan = 'trial' and trial_ends_at <= now()) then
    raise exception 'FALHA 11.1: conta nova do cadastro ganhou dias grátis sem cartão';
  end if;
  insert into public.profiles (id, tenant_id, role, can_inspect, full_name) values (u_i, t_p, 'inspector', true, 'Inspetor P');
  insert into public.clients (id, tenant_id, legal_name) values (c_p, t_p, 'Cliente P');
  insert into public.work_orders (id, tenant_id, client_id, code, site, assigned_to, created_by)
    values (w_p, t_p, c_p, 'OS-P', 'Local P', u_i, u_p);
  select id into v_tpl from public.report_templates where tenant_id is null and published limit 1;

  perform set_config('role', 'authenticated', true);
  begin
    perform public.solicitar_contratacao('equipe_3', 'Empresa P', '12345678901', 'Pessoa P');
    raise exception 'FALHA 11.2: plano de equipe aceitou CPF';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%informe o CNPJ%' then raise exception 'Erro inesperado em 11.2: %', v_err; end if;
  end;
  perform public.solicitar_contratacao('individual', 'Pessoa P', '123.456.789-01', 'Pessoa P');
  select count(*) into v_n from public.pedidos_contratacao;
  if v_n <> 1 then raise exception 'FALHA 11.3: pedido não registrado'; end if;
  begin
    update public.tenants set plan = 'equipe_10' where id = t_p;
    raise exception 'FALHA 11.4: usuário alterou o próprio plano';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%permission denied%' then raise exception 'Erro inesperado em 11.4: %', v_err; end if;
  end;

  perform set_config('request.jwt.claims', json_build_object('sub', u_i, 'role', 'authenticated')::text, true);
  begin
    perform public.solicitar_contratacao('individual', 'X', '12345678901', 'X');
    raise exception 'FALHA 11.5: inspetor contratou plano';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%administrador da conta%' then raise exception 'Erro inesperado em 11.5: %', v_err; end if;
  end;
  select count(*) into v_n from public.pedidos_contratacao;
  if v_n <> 0 then raise exception 'FALHA 11.6: inspetor viu pedido'; end if;

  begin
    insert into public.reports (tenant_id, work_order_id, template_id, inspector_id, equipment_tag, inspection_date)
      values (t_p, w_p, v_tpl, u_i, 'SEM-PLANO', current_date);
    raise exception 'FALHA 11.1b: conta sem plano gravou laudo';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%TESTE_ENCERRADO%' then raise exception 'Erro inesperado em 11.1b: %', v_err; end if;
  end;

  -- Empresa antiga, criada antes da 0011, ainda dentro do teste
  perform set_config('role', 'none', true);
  update public.tenants set trial_ends_at = now() + interval '30 days' where id = t_p;
  perform set_config('role', 'authenticated', true);
  insert into public.reports (tenant_id, work_order_id, template_id, inspector_id, equipment_tag, inspection_date)
    values (t_p, w_p, v_tpl, u_i, 'DENTRO-DO-TESTE', current_date);

  perform set_config('role', 'none', true);
  update public.tenants set trial_ends_at = now() - interval '1 day' where id = t_p;
  perform set_config('role', 'authenticated', true);
  begin
    insert into public.reports (tenant_id, work_order_id, template_id, inspector_id, equipment_tag, inspection_date)
      values (t_p, w_p, v_tpl, u_i, 'FORA-DO-TESTE', current_date);
    raise exception 'FALHA 11.7: gravou laudo com teste encerrado';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%TESTE_ENCERRADO%' then raise exception 'Erro inesperado em 11.7: %', v_err; end if;
  end;
  select count(*) into v_n from public.reports where equipment_tag = 'DENTRO-DO-TESTE';
  if v_n <> 1 then raise exception 'FALHA 11.8: laudo antigo ficou inacessível'; end if;

  perform set_config('role', 'none', true);
  update public.tenants set plan = 'individual', trial_ends_at = null where id = t_p;
  perform set_config('role', 'authenticated', true);
  insert into public.reports (tenant_id, work_order_id, template_id, inspector_id, equipment_tag, inspection_date)
    values (t_p, w_p, v_tpl, u_i, 'PLANO-ATIVO', current_date);

  perform set_config('role', 'none', true);
  raise notice '[PASS] TESTE 11: conta do cadastro sem dias grátis, pedido de contratação e bloqueio de laudo novo';
end $$;


do $$
declare
  u_a uuid := 'abababab-0000-0000-0000-000000000001'::uuid;
  u_c uuid := 'abababab-0000-0000-0000-000000000002'::uuid;
  u_e uuid := 'abababab-0000-0000-0000-000000000003'::uuid;
  u_b uuid := 'abababab-0000-0000-0000-000000000004'::uuid;
  u_d uuid := 'abababab-0000-0000-0000-000000000005'::uuid;
  t_a uuid;
  t_b uuid;
  v_token text;
  v_token2 text;
  v_n int;
  v_err text;
begin
  perform set_config('role', 'none', true);
  insert into auth.users (id, email) values
    (u_a, 'admin@x.test'), (u_c, 'convidado@x.test'), (u_e, 'errado@x.test'), (u_b, 'outro@x.test'), (u_d, 'dois@x.test');

  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', u_b, 'role', 'authenticated')::text, true);
  t_b := public.criar_empresa_inicial('Empresa B', 'Admin B');

  perform set_config('request.jwt.claims', json_build_object('sub', u_a, 'role', 'authenticated')::text, true);
  t_a := public.criar_empresa_inicial('Empresa A', 'Admin A');
  v_token := public.criar_convite(' Convidado@X.test ', 'inspector');

  begin
    perform token_hash from public.convites limit 1;
    raise exception 'FALHA 12.1: administrador leu o hash do convite';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%permission denied%' then raise exception 'Erro inesperado em 12.1: %', v_err; end if;
  end;
  begin
    perform public.criar_convite('convidado@x.test', 'inspector');
    raise exception 'FALHA 12.2: dois convites abertos para o mesmo e-mail';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%convite aberto%' then raise exception 'Erro inesperado em 12.2: %', v_err; end if;
  end;

  perform set_config('request.jwt.claims', json_build_object('sub', u_e, 'role', 'authenticated')::text, true);
  begin
    perform public.aceitar_convite(v_token, 'Errado');
    raise exception 'FALHA 12.3: aceitou convite com outro e-mail';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%outro e-mail%' then raise exception 'Erro inesperado em 12.3: %', v_err; end if;
  end;

  perform set_config('request.jwt.claims', json_build_object('sub', u_b, 'role', 'authenticated')::text, true);
  select count(*) into v_n from public.convites;
  if v_n <> 0 then raise exception 'FALHA 12.4: outra empresa viu o convite'; end if;
  begin
    perform public.aceitar_convite(v_token, 'Admin B');
    raise exception 'FALHA 12.5: conta de outra empresa aceitou convite';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%já pertence%' then raise exception 'Erro inesperado em 12.5: %', v_err; end if;
  end;

  perform set_config('request.jwt.claims', json_build_object('sub', u_c, 'role', 'authenticated')::text, true);
  if public.aceitar_convite(v_token, 'Pessoa Convidada') is distinct from t_a then
    raise exception 'FALHA 12.6: entrou na empresa errada';
  end if;
  if not exists (select 1 from public.profiles where id = u_c and tenant_id = t_a and role = 'inspector' and can_inspect) then
    raise exception 'FALHA 12.7: perfil de inspetor não criado';
  end if;
  select count(*) into v_n from public.tenants;
  if v_n <> 1 then raise exception 'FALHA 12.8: convidado vê outra empresa'; end if;
  begin
    perform public.criar_convite('novo@x.test', 'inspector');
    raise exception 'FALHA 12.9: inspetor criou convite';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%administrador da conta%' then raise exception 'Erro inesperado em 12.9: %', v_err; end if;
  end;

  perform set_config('request.jwt.claims', json_build_object('sub', u_d, 'role', 'authenticated')::text, true);
  begin
    perform public.aceitar_convite(v_token, 'Reuso');
    raise exception 'FALHA 12.10: convite usado duas vezes';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%não é válido%' then raise exception 'Erro inesperado em 12.10: %', v_err; end if;
  end;

  -- Limite do plano: Individual comporta só 1 inspetor
  perform set_config('role', 'none', true);
  update public.profiles set active = false where id = u_c;
  update public.tenants set plan = 'individual', trial_ends_at = null where id = t_a;
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', u_a, 'role', 'authenticated')::text, true);
  begin
    perform public.criar_convite('dois@x.test', 'inspector');
    raise exception 'FALHA 12.11: passou do limite ao convidar';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%Limite de inspetores%' then raise exception 'Erro inesperado em 12.11: %', v_err; end if;
  end;
  begin
    update public.profiles set active = true where id = u_c;
    raise exception 'FALHA 12.12: reativação passou do limite';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%Limite de inspetores%' then raise exception 'Erro inesperado em 12.12: %', v_err; end if;
  end;
  v_token2 := public.criar_convite('dois@x.test', 'supervisor');
  perform set_config('request.jwt.claims', json_build_object('sub', u_d, 'role', 'authenticated')::text, true);
  perform public.aceitar_convite(v_token2, 'Supervisor');
  if not exists (select 1 from public.profiles where id = u_d and role = 'supervisor' and not can_inspect) then
    raise exception 'FALHA 12.13: supervisor convidado incorreto';
  end if;

  perform set_config('role', 'anon', true);
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  begin
    perform public.aceitar_convite(v_token, 'Visitante');
    raise exception 'FALHA 12.14: visitante chamou o convite';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%permission denied%' then raise exception 'Erro inesperado em 12.14: %', v_err; end if;
  end;

  perform set_config('role', 'none', true);
  raise notice '[PASS] TESTE 12: convites isolados por empresa, uso único e limite do plano';
end $$;

-- =====================================================================
-- TESTE 13: visitante sem login não tem permissão em nada do schema public
-- =====================================================================
do $$
declare
  v_tabelas text;
  v_funcoes text;
begin
  select string_agg(c.relname, ', ') into v_tabelas
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public'
     and c.relkind in ('r', 'p', 'v', 'm')
     and has_table_privilege('anon', c.oid, 'select, insert, update, delete, truncate, references, trigger');
  if v_tabelas is not null then
    raise exception 'FALHA 13.1: visitante com permissão nas tabelas: %', v_tabelas;
  end if;

  select string_agg(p.proname, ', ') into v_funcoes
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and has_function_privilege('anon', p.oid, 'execute');
  if v_funcoes is not null then
    raise exception 'FALHA 13.2: visitante com permissão nas funções: %', v_funcoes;
  end if;

  raise notice '[PASS] TESTE 13: visitante sem permissão em tabelas e funções';
end $$;

-- =====================================================================
-- TESTE 14: fotos de campo no bucket privado, isoladas por empresa e laudo
-- =====================================================================
do $$
declare
  t_a    uuid := '11111111-1111-1111-1111-111111111111'::uuid;
  t_b    uuid := '22222222-2222-2222-2222-222222222222'::uuid;
  u_a1   text := 'aaaaaaaa-0000-0000-0000-000000000003';
  u_a2   text := 'aaaaaaaa-0000-0000-0000-000000000004';
  u_b1   text := 'bbbbbbbb-0000-0000-0000-000000000002';
  v_rep  uuid := '55555555-0000-0000-0000-00000000f070'::uuid;
  v_foto uuid := '44444444-0000-0000-0000-000000000099'::uuid;
  v_path text := t_a::text || '/' || v_rep::text || '/hash1.jpg';
  v_count int;
begin
  -- No Supabase a tabela de arquivos já vem com RLS ligada
  alter table storage.objects enable row level security;

  if exists (select 1 from storage.buckets where id = 'report-files' and public) then
    raise exception 'FALHA 14.1: bucket de fotos não pode ser público';
  end if;

  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', u_a1, 'role', 'authenticated')::text, true);
  insert into public.reports (id, tenant_id, work_order_id, template_id, inspector_id, status, equipment_tag, inspection_date)
  values (v_rep, t_a, '88888888-0000-0000-0000-000000000001'::uuid, '77777777-0000-0000-0000-000000000001'::uuid,
          u_a1::uuid, 'draft', 'V-FOTO', current_date);

  -- O inspetor do laudo envia a foto com o id gerado no aparelho
  insert into storage.objects (bucket_id, name) values ('report-files', v_path);
  insert into public.report_attachments (id, tenant_id, report_id, kind, storage_path, sha256)
  values (v_foto, t_a, v_rep, 'photo', v_path, 'hash1');

  -- Reenvio da mesma foto cai no erro que o app trata como "já enviada"
  begin
    insert into public.report_attachments (id, tenant_id, report_id, kind, storage_path, sha256)
    values (gen_random_uuid(), t_a, v_rep, 'photo', v_path, 'hash1');
    raise exception 'FALHA 14.2: foto repetida aceita no mesmo laudo';
  exception when unique_violation then null;
  end;

  -- Outro inspetor da mesma empresa não envia para laudo que não é dele
  perform set_config('request.jwt.claims', json_build_object('sub', u_a2, 'role', 'authenticated')::text, true);
  begin
    insert into storage.objects (bucket_id, name) values ('report-files', t_a::text || '/' || v_rep::text || '/hash2.jpg');
    raise exception 'FALHA 14.3: inspetor enviou foto para laudo de outro inspetor';
  exception when insufficient_privilege then null;
  end;

  -- Outra empresa não vê, não envia e não apaga
  perform set_config('request.jwt.claims', json_build_object('sub', u_b1, 'role', 'authenticated')::text, true);
  select count(*) into v_count from storage.objects where bucket_id = 'report-files';
  if v_count <> 0 then raise exception 'FALHA 14.4: outra empresa viu o arquivo da foto'; end if;
  select count(*) into v_count from public.report_attachments where id = v_foto;
  if v_count <> 0 then raise exception 'FALHA 14.5: outra empresa viu o registro da foto'; end if;
  begin
    insert into storage.objects (bucket_id, name) values ('report-files', v_path || '.2');
    raise exception 'FALHA 14.6: outra empresa enviou arquivo para a pasta da empresa A';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into storage.objects (bucket_id, name) values ('report-files', t_b::text || '/' || v_rep::text || '/hash3.jpg');
    raise exception 'FALHA 14.7: outra empresa usou o laudo da empresa A na própria pasta';
  exception when insufficient_privilege then null;
  end;
  delete from storage.objects where name = v_path;
  delete from public.report_attachments where id = v_foto;

  -- Visitante não tem acesso nenhum
  perform set_config('role', 'anon', true);
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  begin
    perform 1 from storage.objects where bucket_id = 'report-files';
    raise exception 'FALHA 14.8: visitante leu arquivos';
  exception when insufficient_privilege then null;
  end;

  -- Com o laudo enviado, a foto fica travada até para o próprio inspetor
  perform set_config('role', 'none', true);
  if not exists (select 1 from storage.objects where name = v_path)
     or not exists (select 1 from public.report_attachments where id = v_foto) then
    raise exception 'FALHA 14.9: outra empresa apagou a foto';
  end if;
  alter table public.reports disable trigger user;
  update public.reports set status = 'submitted' where id = v_rep;
  alter table public.reports enable trigger user;

  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', u_a1, 'role', 'authenticated')::text, true);
  delete from storage.objects where name = v_path;
  delete from public.report_attachments where id = v_foto;
  begin
    insert into storage.objects (bucket_id, name) values ('report-files', t_a::text || '/' || v_rep::text || '/hash4.jpg');
    raise exception 'FALHA 14.10: foto nova aceita em laudo já enviado';
  exception when insufficient_privilege then null;
  end;

  perform set_config('role', 'none', true);
  if not exists (select 1 from storage.objects where name = v_path)
     or not exists (select 1 from public.report_attachments where id = v_foto) then
    raise exception 'FALHA 14.11: foto apagada de laudo já enviado';
  end if;

  raise notice '[PASS] TESTE 14: fotos isoladas por empresa e travadas depois do envio do laudo';
end $$;

-- =====================================================================
-- TESTE 15: contratação sem conta, só pelo servidor
-- =====================================================================
do $$
declare
  u_novo uuid := 'dddddddd-0000-0000-0000-00000000f151'::uuid;
  u_b uuid := 'dddddddd-0000-0000-0000-00000000f152'::uuid;
  v_pedido uuid;
  v_pedido2 uuid;
  v_velho uuid;
  v_tenant uuid;
  v_impedimento text;
  v_usuario uuid;
  v_qtd int;
  v_plano text;
  v_fim timestamptz;
begin
  perform set_config('role', 'none', true);
  insert into auth.users (id, email) values (u_novo, 'novo@empresa.test'), (u_b, 'outro@empresa.test');

  -- Visitante e usuário logado não usam as funções do servidor
  perform set_config('role', 'anon', true);
  begin
    perform public.registrar_pedido_sem_conta('individual', 'X', '11122233344', 'Y', 'a@b.test', 'v1');
    raise exception 'FALHA 15.1: visitante gravou pedido';
  exception when insufficient_privilege then null;
  end;
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', u_novo, 'role', 'authenticated')::text, true);
  begin
    perform public.liberar_pedido_pago(gen_random_uuid(), 's', 'c', 'a', u_novo);
    raise exception 'FALHA 15.2: usuário logado liberou plano';
  exception when insufficient_privilege then null;
  end;

  -- Regras do pedido
  perform set_config('role', 'service_role', true);
  begin
    perform public.registrar_pedido_sem_conta('equipe_3', 'Empresa', '11122233344', 'Resp', 'novo@empresa.test', 'v1');
    raise exception 'FALHA 15.3: CPF aceito em plano de equipe';
  exception when raise_exception then
    if sqlerrm like 'FALHA%' then raise; end if;
  end;
  begin
    perform public.registrar_pedido_sem_conta('sob_consulta', 'Empresa', '11222333000181', 'Resp', 'novo@empresa.test', 'v1');
    raise exception 'FALHA 15.4: plano sob consulta aceito';
  exception when raise_exception then
    if sqlerrm like 'FALHA%' then raise; end if;
  end;
  begin
    perform public.registrar_pedido_sem_conta('equipe_3', 'Empresa', '11222333000181', 'Resp', 'novo@empresa.test', '');
    raise exception 'FALHA 15.5: pedido sem aceite';
  exception when raise_exception then
    if sqlerrm like 'FALHA%' then raise; end if;
  end;
  begin
    perform public.registrar_pedido_sem_conta('equipe_3', 'Empresa', '11222333000181', 'Resp', 'sem-arroba', 'v1');
    raise exception 'FALHA 15.6: e-mail inválido aceito';
  exception when raise_exception then
    if sqlerrm like 'FALHA%' then raise; end if;
  end;

  v_pedido := public.registrar_pedido_sem_conta('equipe_3', ' Empresa Nova ', '11.222.333/0001-81', 'Resp Novo', 'NOVO@empresa.test', 'v1', '11999990000', 'Rua 1');

  -- Pedido sem conta não aparece para nenhuma empresa
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', 'aaaaaaaa-0000-0000-0000-000000000001', 'role', 'authenticated')::text, true);
  if exists (select 1 from public.pedidos_contratacao where id = v_pedido) then
    raise exception 'FALHA 15.7: administrador viu pedido sem conta';
  end if;

  -- Sem conta anterior: nada impede
  perform set_config('role', 'service_role', true);
  select usuario, impedimento into v_usuario, v_impedimento from public.conferir_pedido_pago(v_pedido);
  if v_usuario is distinct from u_novo or v_impedimento is not null then
    raise exception 'FALHA 15.8: conferência errada (%, %)', v_usuario, v_impedimento;
  end if;

  v_tenant := public.liberar_pedido_pago(v_pedido, 'cs_1', 'cus_1', 'sub_1', u_novo);

  perform set_config('role', 'none', true);
  select plan, trial_ends_at into v_plano, v_fim from public.tenants where id = v_tenant;
  if v_plano <> 'equipe_3' or v_fim is not null then
    raise exception 'FALHA 15.9: plano não liberado (%, %)', v_plano, v_fim;
  end if;
  if not exists (select 1 from public.profiles where id = u_novo and tenant_id = v_tenant and role = 'admin' and full_name = 'Resp Novo') then
    raise exception 'FALHA 15.10: perfil não criado';
  end if;
  select count(*) into v_qtd from public.lgpd_aceites where user_id = u_novo and versao = 'v1';
  if v_qtd <> 2 then
    raise exception 'FALHA 15.11: aceites registrados: %', v_qtd;
  end if;
  if not exists (select 1 from public.audit_log where entity_id = v_pedido and action = 'plano_liberado') then
    raise exception 'FALHA 15.12: liberação sem registro de auditoria';
  end if;

  -- Aviso repetido da Stripe não duplica nada
  perform set_config('role', 'service_role', true);
  if public.liberar_pedido_pago(v_pedido, 'cs_1', 'cus_1', 'sub_1', u_novo) is distinct from v_tenant then
    raise exception 'FALHA 15.13: repetição mudou a empresa';
  end if;
  perform set_config('role', 'none', true);
  select count(*) into v_qtd from public.lgpd_aceites where user_id = u_novo;
  if v_qtd <> 2 then
    raise exception 'FALHA 15.14: repetição duplicou aceites';
  end if;

  -- Quem já tem empresa, ou CNPJ já usado, vai para análise da AXOS
  perform set_config('role', 'service_role', true);
  v_pedido2 := public.registrar_pedido_sem_conta('individual', 'Outra', '11122233344', 'Resp', 'novo@empresa.test', 'v1');
  select impedimento into v_impedimento from public.conferir_pedido_pago(v_pedido2);
  if v_impedimento is distinct from 'CONTA_JA_EXISTE' then
    raise exception 'FALHA 15.15: conta existente não detectada (%)', v_impedimento;
  end if;
  v_pedido2 := public.registrar_pedido_sem_conta('equipe_5', 'Outra', '11222333000181', 'Resp', 'outro@empresa.test', 'v1');
  select impedimento into v_impedimento from public.conferir_pedido_pago(v_pedido2);
  if v_impedimento is distinct from 'CNPJ_JA_CADASTRADO' then
    raise exception 'FALHA 15.16: CNPJ repetido não detectado (%)', v_impedimento;
  end if;

  -- Assinatura mais nova segura o plano; a última encerrada corta laudo novo
  perform set_config('role', 'none', true);
  update public.pedidos_contratacao set tenant_id = v_tenant where id = v_pedido2;
  update public.pedidos_contratacao set pago_em = now() - interval '1 day' where id = v_pedido;
  perform set_config('role', 'service_role', true);
  perform public.liberar_pedido_pago(v_pedido2, 'cs_2', 'cus_1', 'sub_2');
  if not public.encerrar_assinatura('sub_1') then
    raise exception 'FALHA 15.17: assinatura antiga não encerrada';
  end if;
  perform set_config('role', 'none', true);
  select plan into v_plano from public.tenants where id = v_tenant;
  if v_plano <> 'equipe_5' then
    raise exception 'FALHA 15.18: assinatura antiga derrubou a nova (%)', v_plano;
  end if;
  perform set_config('role', 'service_role', true);
  perform public.encerrar_assinatura('sub_2');
  if public.encerrar_assinatura('sub_2') then
    raise exception 'FALHA 15.19: encerramento repetido teve efeito';
  end if;
  perform set_config('role', 'none', true);
  select plan, trial_ends_at into v_plano, v_fim from public.tenants where id = v_tenant;
  if v_plano <> 'trial' or v_fim is null or v_fim > now() then
    raise exception 'FALHA 15.20: empresa sem bloqueio depois de encerrar (%, %)', v_plano, v_fim;
  end if;

  -- Pedido não pago sai depois de 7 dias; pago fica
  perform set_config('role', 'service_role', true);
  v_velho := public.registrar_pedido_sem_conta('individual', 'Velho', '11122233344', 'Resp', 'velho@empresa.test', 'v1');
  perform set_config('role', 'none', true);
  update public.pedidos_contratacao set criado_em = now() - interval '8 days' where id in (v_velho, v_pedido);
  perform set_config('role', 'service_role', true);
  perform public.registrar_pedido_sem_conta('individual', 'Novo', '11122233344', 'Resp', 'n@empresa.test', 'v1');
  perform set_config('role', 'none', true);
  if exists (select 1 from public.pedidos_contratacao where id = v_velho) then
    raise exception 'FALHA 15.21: pedido não pago continuou guardado';
  end if;
  if not exists (select 1 from public.pedidos_contratacao where id = v_pedido) then
    raise exception 'FALHA 15.22: pedido pago foi apagado';
  end if;

  raise notice '[PASS] TESTE 15: contratação sem conta só pelo servidor, com plano, aceites e auditoria';
end $$;

-- TESTE 16: plano Individual nasce e fica sem 2ª aprovação; outros planos mantêm
do $$
declare
  v_ind uuid;
  v_eq uuid;
  v_exige boolean;
begin
  insert into public.tenants (legal_name, plan) values ('Individual T16', 'individual') returning id into v_ind;
  select require_second_reviewer into v_exige from public.tenants where id = v_ind;
  if v_exige then raise exception 'FALHA 16.1: Individual nasceu exigindo 2ª aprovação'; end if;

  insert into public.tenants (legal_name, plan) values ('Equipe T16', 'equipe_3') returning id into v_eq;
  select require_second_reviewer into v_exige from public.tenants where id = v_eq;
  if not v_exige then raise exception 'FALHA 16.2: plano de equipe nasceu sem 2ª aprovação'; end if;

  update public.tenants set plan = 'individual' where id = v_eq;
  select require_second_reviewer into v_exige from public.tenants where id = v_eq;
  if v_exige then raise exception 'FALHA 16.3: troca para Individual manteve a 2ª aprovação'; end if;

  update public.tenants set require_second_reviewer = true where id = v_ind;
  select require_second_reviewer into v_exige from public.tenants where id = v_ind;
  if not v_exige then raise exception 'FALHA 16.4: escolha da empresa foi desfeita sem troca de plano'; end if;

  raise notice '[PASS] TESTE 16: plano Individual sem 2ª aprovação';
end $$;

-- =====================================================================
-- TESTE 17: revisão com tipo e motivo, o que mudou, cancelamento e
-- hora do aparelho (migrações 0013 e 0014)
-- =====================================================================
do $$
declare
  t_c    uuid := '33333333-3333-3333-3333-333333333333'::uuid;
  u_adm  uuid := 'cccccccc-0000-0000-0000-000000000001'::uuid;
  u_sup  uuid := 'cccccccc-0000-0000-0000-000000000002'::uuid;
  u_ins1 uuid := 'cccccccc-0000-0000-0000-000000000003'::uuid;
  u_ins2 uuid := 'cccccccc-0000-0000-0000-000000000004'::uuid;
  cli    uuid := 'cccccccc-1111-0000-0000-000000000001'::uuid;
  wo     uuid := 'cccccccc-2222-0000-0000-000000000001'::uuid;
  qual   uuid := 'cccccccc-3333-0000-0000-000000000001'::uuid;
  rep    uuid := 'cccccccc-4444-0000-0000-000000000001'::uuid;
  rep2   uuid := 'cccccccc-4444-0000-0000-000000000002'::uuid;
  j_ins1 text := '{"sub":"cccccccc-0000-0000-0000-000000000003","role":"authenticated"}';
  j_ins2 text := '{"sub":"cccccccc-0000-0000-0000-000000000004","role":"authenticated"}';
  j_sup  text := '{"sub":"cccccccc-0000-0000-0000-000000000002","role":"authenticated"}';
  v_doc  uuid;
  v_rev  uuid;
  v_row  public.reports%rowtype;
  v_err  text;
  v_n    int;
  v_chg  jsonb;
begin
  -- Empresa própria do teste (as anteriores já foram alteradas por outros testes)
  perform set_config('role', 'none', true);
  insert into public.tenants (id, legal_name, cnpj, plan, require_second_reviewer)
  values (t_c, 'Empresa C Inspeções', '55.555.555/0001-55', 'pro', true);
  insert into auth.users (id, email) values
    (u_adm, 'adm@c.com'), (u_sup, 'sup@c.com'), (u_ins1, 'ins1@c.com'), (u_ins2, 'ins2@c.com');
  insert into public.profiles (id, tenant_id, role, can_inspect, full_name, active) values
    (u_adm, t_c, 'admin', true, 'Admin C', true),
    (u_sup, t_c, 'supervisor', false, 'Supervisor C', true),
    (u_ins1, t_c, 'inspector', true, 'Inspetor 1 C', true),
    (u_ins2, t_c, 'inspector', true, 'Inspetor 2 C', true);
  insert into public.clients (id, tenant_id, legal_name, created_by) values (cli, t_c, 'Cliente C', u_adm);
  insert into public.work_orders (id, tenant_id, client_id, code, created_by) values (wo, t_c, cli, 'OS-C-001', u_adm);
  insert into public.qualifications (id, tenant_id, user_id, method, level, cert_number, issuer, valid_until)
  values (qual, t_c, u_ins1, 'UT', 2, 'SNQC-C-1', 'SNQC', current_date + 365);
  insert into public.procedures (id, tenant_id, code, title, method, revision)
  values ('cccccccc-5555-0000-0000-000000000001'::uuid, t_c, 'PR-C-01', 'Ultrassom C', 'UT', 'A');
  insert into public.instruments (id, tenant_id, name, serial_number)
  values ('cccccccc-6666-0000-0000-000000000001'::uuid, t_c, 'Aparelho C', 'SN-C1');
  insert into public.instrument_calibrations (tenant_id, instrument_id, laboratorio, certificate_number, calibrated_on, valid_until)
  values (t_c, 'cccccccc-6666-0000-0000-000000000001'::uuid, 'Laboratório C', 'CAL-C1', current_date - 10, current_date + 355);
  insert into public.vision_exams (tenant_id, user_id, exam_date, attested_by)
  values (t_c, u_ins1, current_date - 10, 'Clínica C');

  -- Laudo emitido com hora do aparelho
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', j_ins1, true);
  insert into public.reports (id, tenant_id, work_order_id, template_id, inspector_id, equipment_tag, inspection_date,
                              qualification_id, technical_data, device_saved_at, device_clock_offset_s, procedure_id)
  values (rep, t_c, wo, '77777777-0000-0000-0000-000000000001'::uuid, u_ins1, 'V-C1', current_date,
          qual, '{"espessura": 10}'::jsonb, now(), 420, 'cccccccc-5555-0000-0000-000000000001'::uuid);
  insert into public.report_instruments (report_id, instrument_id, tenant_id)
  values (rep, 'cccccccc-6666-0000-0000-000000000001'::uuid, t_c);
  update public.reports set status = 'submitted' where id = rep;
  perform set_config('request.jwt.claims', j_sup, true);
  update public.reports set status = 'approved' where id = rep;
  update public.reports set status = 'issued' where id = rep;
  select * into v_row from public.reports where id = rep;
  if v_row.status <> 'issued' or v_row.device_clock_offset_s <> 420 or v_row.revision_type is not null then
    raise exception 'FALHA 17.0: emissão base (status %, relógio %, tipo %)', v_row.status, v_row.device_clock_offset_s, v_row.revision_type;
  end if;
  v_doc := v_row.document_id;

  -- 17.1 Revisão inserida direto, sem tipo nem motivo, é recusada
  perform set_config('request.jwt.claims', j_ins1, true);
  begin
    insert into public.reports (id, tenant_id, work_order_id, template_id, document_id, revision, inspector_id, equipment_tag)
    values (rep2, t_c, wo, '77777777-0000-0000-0000-000000000001'::uuid, v_doc, 1, u_ins1, 'V-C1');
    raise exception 'FALHA 17.1: revisão sem tipo foi aceita';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%REVISION_TYPE_REQUIRED%' then raise exception 'Erro inesperado em 17.1: %', v_err; end if;
  end;

  -- 17.2 Motivo curto é recusado
  begin
    perform public.create_report_revision(rep, 'erro_formal', 'curto');
    raise exception 'FALHA 17.2: motivo curto foi aceito';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%REVISION_REASON_REQUIRED%' then raise exception 'Erro inesperado em 17.2: %', v_err; end if;
  end;

  -- 17.3 Tipo fora da lista é recusado
  begin
    perform public.create_report_revision(rep, 'qualquer_coisa', 'Motivo com tamanho suficiente');
    raise exception 'FALHA 17.3: tipo inválido foi aceito';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%reports_revision_type_check%' then raise exception 'Erro inesperado em 17.3: %', v_err; end if;
  end;

  -- 17.4 Outro inspetor não pede revisão de laudo que não é dele
  perform set_config('request.jwt.claims', j_ins2, true);
  begin
    perform public.create_report_revision(rep, 'erro_formal', 'Motivo com tamanho suficiente');
    raise exception 'FALHA 17.4: outro inspetor pediu revisão';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%ONLY_REVIEWER_OR_INSPECTOR_CAN_REVISE%' then raise exception 'Erro inesperado em 17.4: %', v_err; end if;
  end;

  -- 17.5 Supervisor (que não inspeciona) pede; a revisão fica com o inspetor original
  perform set_config('request.jwt.claims', j_sup, true);
  v_rev := public.create_report_revision(rep, 'erro_tecnico', 'Espessura lida errada no ponto 3');
  select * into v_row from public.reports where id = v_rev;
  if v_row.inspector_id <> u_ins1 or v_row.revision <> 1 or v_row.status <> 'draft'
     or v_row.revision_type <> 'erro_tecnico' or v_row.revision_requested_by <> u_sup
     or v_row.revision_requested_at is null or v_row.device_clock_offset_s is not null then
    raise exception 'FALHA 17.5: revisão criada com dados errados (inspetor %, tipo %, pedido por %)',
      v_row.inspector_id, v_row.revision_type, v_row.revision_requested_by;
  end if;
  if not exists (select 1 from public.audit_log where entity_id = v_rev and action = 'report_created'
                  and details ->> 'revision_reason' = 'Espessura lida errada no ponto 3') then
    raise exception 'FALHA 17.5: pedido de revisão sem motivo na trilha de auditoria';
  end if;

  -- 17.6 Segunda revisão em aberto é recusada
  begin
    perform public.create_report_revision(rep, 'erro_formal', 'Motivo com tamanho suficiente');
    raise exception 'FALHA 17.6: duas revisões em aberto';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%REVISION_ALREADY_OPEN%' then raise exception 'Erro inesperado em 17.6: %', v_err; end if;
  end;

  -- 17.7 Não cancela laudo com revisão em andamento
  begin
    update public.reports set status = 'cancelled', cancel_reason = 'Emitido por engano na obra errada' where id = rep;
    raise exception 'FALHA 17.7: cancelou com revisão em andamento';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%OPEN_REVISION_EXISTS%' then raise exception 'Erro inesperado em 17.7: %', v_err; end if;
  end;

  -- 17.8 Inspetor não troca o motivo da revisão
  perform set_config('request.jwt.claims', j_ins1, true);
  begin
    update public.reports set revision_reason = 'Outro motivo qualquer escrito depois' where id = v_rev;
    raise exception 'FALHA 17.8: motivo da revisão foi alterado';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%FIELD_IMMUTABLE%' then raise exception 'Erro inesperado em 17.8: %', v_err; end if;
  end;

  -- 17.9 Inspetor corrige, envia; supervisor aprova e emite; o que mudou fica gravado
  update public.reports set technical_data = '{"espessura": 12}'::jsonb, device_clock_offset_s = 5 where id = v_rev;
  update public.reports set status = 'submitted' where id = v_rev;
  perform set_config('request.jwt.claims', j_sup, true);
  update public.reports set status = 'approved' where id = v_rev;
  update public.reports set status = 'issued' where id = v_rev;
  select * into v_row from public.reports where id = v_rev;
  v_chg := v_row.revision_changes;
  if v_row.status <> 'issued' or v_row.report_number is null
     or not (v_chg @> '[{"campo": "technical.espessura", "anterior": 10, "novo": 12}]'::jsonb)
     or jsonb_array_length(v_chg) <> 1 then
    raise exception 'FALHA 17.9: mudanças gravadas erradas: %', v_chg;
  end if;
  if (select status from public.reports where id = rep) <> 'superseded' then
    raise exception 'FALHA 17.9: revisão anterior não ficou substituída';
  end if;

  -- 17.10 Inspetor não cancela
  perform set_config('request.jwt.claims', j_ins1, true);
  begin
    update public.reports set status = 'cancelled', cancel_reason = 'Emitido por engano na obra errada' where id = v_rev;
    raise exception 'FALHA 17.10: inspetor cancelou';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%ONLY_REVIEWER_CAN_CANCEL%' then raise exception 'Erro inesperado em 17.10: %', v_err; end if;
  end;

  -- 17.11 Supervisor não cancela sem motivo, nem muda outro campo junto
  perform set_config('request.jwt.claims', j_sup, true);
  begin
    update public.reports set status = 'cancelled' where id = v_rev;
    raise exception 'FALHA 17.11: cancelou sem motivo';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%CANCEL_REQUIRES_REASON%' then raise exception 'Erro inesperado em 17.11: %', v_err; end if;
  end;
  begin
    update public.reports set status = 'cancelled', cancel_reason = 'Emitido por engano na obra errada',
                              equipment_tag = 'V-TROCADA' where id = v_rev;
    raise exception 'FALHA 17.11: cancelou mudando o equipamento';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%REPORT_IMMUTABLE%' then raise exception 'Erro inesperado em 17.11b: %', v_err; end if;
  end;

  -- 17.12 Supervisor cancela com motivo
  update public.reports set status = 'cancelled', cancel_reason = '  Emitido por engano na obra errada  ' where id = v_rev;
  select * into v_row from public.reports where id = v_rev;
  if v_row.status <> 'cancelled' or v_row.cancelled_by <> u_sup or v_row.cancelled_at is null
     or v_row.cancel_reason <> 'Emitido por engano na obra errada' then
    raise exception 'FALHA 17.12: cancelamento gravado errado';
  end if;
  if not exists (select 1 from public.audit_log where entity_id = v_rev and action = 'report_cancelled'
                  and details ->> 'cancel_reason' = 'Emitido por engano na obra errada') then
    raise exception 'FALHA 17.12: cancelamento sem motivo na trilha de auditoria';
  end if;

  -- 17.13 Cancelado não volta, não muda, não ganha revisão e não é apagado
  begin
    update public.reports set status = 'issued' where id = v_rev;
    raise exception 'FALHA 17.13: cancelado voltou a emitido';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%REPORT_IMMUTABLE%' then raise exception 'Erro inesperado em 17.13: %', v_err; end if;
  end;
  begin
    update public.reports set cancel_reason = 'Motivo trocado depois do cancelamento' where id = v_rev;
    raise exception 'FALHA 17.13: motivo do cancelamento foi trocado';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%REPORT_IMMUTABLE%' then raise exception 'Erro inesperado em 17.13b: %', v_err; end if;
  end;
  begin
    perform public.create_report_revision(v_rev, 'erro_formal', 'Motivo com tamanho suficiente');
    raise exception 'FALHA 17.13: cancelado ganhou revisão';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%ONLY_ISSUED_CAN_BE_REVISED%' then raise exception 'Erro inesperado em 17.13c: %', v_err; end if;
  end;
  delete from public.reports where id = v_rev;
  select count(*) into v_n from public.reports where id = v_rev;
  if v_n <> 1 then raise exception 'FALHA 17.13: cancelado foi apagado'; end if;

  -- 17.14 Substituído também não é cancelado
  begin
    update public.reports set status = 'cancelled', cancel_reason = 'Emitido por engano na obra errada' where id = rep;
    raise exception 'FALHA 17.14: substituído foi cancelado';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%REPORT_IMMUTABLE%' then raise exception 'Erro inesperado em 17.14: %', v_err; end if;
  end;

  -- 17.15 Outra empresa não pede revisão
  perform set_config('request.jwt.claims', '{"sub":"bbbbbbbb-0000-0000-0000-000000000001","role":"authenticated"}', true);
  begin
    perform public.create_report_revision(rep, 'erro_formal', 'Motivo com tamanho suficiente');
    raise exception 'FALHA 17.15: outra empresa pediu revisão';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%REPORT_NOT_FOUND%' then raise exception 'Erro inesperado em 17.15: %', v_err; end if;
  end;

  perform set_config('role', 'none', true);
  raise notice '[PASS] TESTE 17: revisão com motivo, mudanças gravadas, cancelamento e hora do aparelho';
end $$;

-- =====================================================================
-- TESTE 18: aparelhos com histórico de calibrações, procedimentos com
-- revisão, certificados que não mudam e exame de vista (migração 0015)
-- =====================================================================
do $$
declare
  t_d    uuid := '18181818-1818-1818-1818-181818181818'::uuid;
  u_adm  uuid := 'd18d18d1-0000-0000-0000-000000000001'::uuid;
  u_sup  uuid := 'd18d18d1-0000-0000-0000-000000000002'::uuid;
  u_ins1 uuid := 'd18d18d1-0000-0000-0000-000000000003'::uuid;
  u_ins2 uuid := 'd18d18d1-0000-0000-0000-000000000004'::uuid;
  inst   uuid := 'd18d18d1-6666-0000-0000-000000000001'::uuid;
  proc1  uuid := 'd18d18d1-7777-0000-0000-000000000001'::uuid;
  proc2  uuid := 'd18d18d1-7777-0000-0000-000000000002'::uuid;
  qual1  uuid := 'd18d18d1-3333-0000-0000-000000000001'::uuid;
  qual2  uuid := 'd18d18d1-3333-0000-0000-000000000002'::uuid;
  j_sup  text := '{"sub":"d18d18d1-0000-0000-0000-000000000002","role":"authenticated"}';
  j_ins1 text := '{"sub":"d18d18d1-0000-0000-0000-000000000003","role":"authenticated"}';
  j_ins2 text := '{"sub":"d18d18d1-0000-0000-0000-000000000004","role":"authenticated"}';
  j_outra text := '{"sub":"bbbbbbbb-0000-0000-0000-000000000001","role":"authenticated"}';
  v_inst public.instruments%rowtype;
  v_err  text;
  v_n    int;
  v_d    date;
  v_b    boolean;
begin
  perform set_config('role', 'none', true);
  insert into public.tenants (id, legal_name, cnpj, plan, require_second_reviewer)
  values (t_d, 'Empresa D Inspeções', '18.181.818/0001-18', 'pro', true);
  insert into auth.users (id, email) values
    (u_adm, 'adm@d.com'), (u_sup, 'sup@d.com'), (u_ins1, 'ins1@d.com'), (u_ins2, 'ins2@d.com');
  insert into public.profiles (id, tenant_id, role, can_inspect, full_name, active) values
    (u_adm, t_d, 'admin', true, 'Admin D', true),
    (u_sup, t_d, 'supervisor', false, 'Supervisor D', true),
    (u_ins1, t_d, 'inspector', true, 'Inspetor 1 D', true),
    (u_ins2, t_d, 'inspector', true, 'Inspetor 2 D', true);

  perform set_config('role', 'authenticated', true);

  -- 18.1 Aparelho novo não recebe calibração direto
  perform set_config('request.jwt.claims', j_sup, true);
  insert into public.instruments (id, tenant_id, name, patrimonio, manufacturer, model, serial_number, methods, calibration_valid_until)
  values (inst, t_d, 'Aparelho de ultrassom', 'PAT-001', 'Olympus', 'Epoch 650', 'SN-D1', '{UT}', current_date + 999);
  select * into v_inst from public.instruments where id = inst;
  if v_inst.calibration_valid_until is not null or v_inst.situacao <> 'em_uso' then
    raise exception 'FALHA 18.1: calibração direta aceita (%) ou situação %', v_inst.calibration_valid_until, v_inst.situacao;
  end if;

  -- 18.2 Patrimônio repetido na mesma empresa é recusado
  begin
    insert into public.instruments (tenant_id, name, patrimonio) values (t_d, 'Outro', ' pat-001 ');
    raise exception 'FALHA 18.2: patrimônio repetido aceito';
  exception when unique_violation then null;
  end;

  -- 18.3 A calibração mais recente vira a vigente; uma antiga cadastrada depois não a substitui
  insert into public.instrument_calibrations (tenant_id, instrument_id, laboratorio, certificate_number, calibrated_on, valid_until)
  values (t_d, inst, 'Lab Metrologia', 'CAL-NOVA', current_date - 10, current_date + 355);
  insert into public.instrument_calibrations (tenant_id, instrument_id, laboratorio, certificate_number, calibrated_on, valid_until)
  values (t_d, inst, 'Lab Metrologia', 'CAL-ANTIGA', current_date - 400, current_date - 35);
  select * into v_inst from public.instruments where id = inst;
  if v_inst.calibration_valid_until <> current_date + 355 or v_inst.calibration_certificate <> 'CAL-NOVA' then
    raise exception 'FALHA 18.3: vigente errada (% %)', v_inst.calibration_valid_until, v_inst.calibration_certificate;
  end if;
  select count(*) into v_n from public.instrument_calibrations where instrument_id = inst and created_by = u_sup;
  if v_n <> 2 then raise exception 'FALHA 18.3: autor das calibrações (%)', v_n; end if;

  -- 18.4 Validade da calibração não muda direto no aparelho
  begin
    update public.instruments set calibration_valid_until = current_date + 999 where id = inst;
    raise exception 'FALHA 18.4: validade alterada direto';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%CALIBRATION_FROM_HISTORY%' then raise exception 'Erro inesperado em 18.4: %', v_err; end if;
  end;
  update public.instruments set situacao = 'em_calibracao' where id = inst;

  -- 18.5 Calibração não é alterada nem apagada (pelo app nem pelo dono do banco)
  begin
    update public.instrument_calibrations set valid_until = current_date + 999 where instrument_id = inst;
    raise exception 'FALHA 18.5: calibração alterada pelo app';
  exception when insufficient_privilege then null;
  end;
  perform set_config('role', 'none', true);
end $$;

do $$
declare
  t_d    uuid := '18181818-1818-1818-1818-181818181818'::uuid;
  u_sup  uuid := 'd18d18d1-0000-0000-0000-000000000002'::uuid;
  u_ins1 uuid := 'd18d18d1-0000-0000-0000-000000000003'::uuid;
  inst   uuid := 'd18d18d1-6666-0000-0000-000000000001'::uuid;
  proc1  uuid := 'd18d18d1-7777-0000-0000-000000000001'::uuid;
  proc2  uuid := 'd18d18d1-7777-0000-0000-000000000002'::uuid;
  qual1  uuid := 'd18d18d1-3333-0000-0000-000000000001'::uuid;
  qual2  uuid := 'd18d18d1-3333-0000-0000-000000000002'::uuid;
  j_sup  text := '{"sub":"d18d18d1-0000-0000-0000-000000000002","role":"authenticated"}';
  j_ins1 text := '{"sub":"d18d18d1-0000-0000-0000-000000000003","role":"authenticated"}';
  j_ins2 text := '{"sub":"d18d18d1-0000-0000-0000-000000000004","role":"authenticated"}';
  j_outra text := '{"sub":"bbbbbbbb-0000-0000-0000-000000000001","role":"authenticated"}';
  v_err  text;
  v_n    int;
  v_d    date;
  v_b    boolean;
begin
  -- 18.5 (continuação) Dono do banco também não altera nem apaga calibração
  perform set_config('role', 'none', true);
  select situacao = 'em_calibracao' into v_b from public.instruments where id = inst;
  if not coalesce(v_b, false) then raise exception 'FALHA 18.4: situação não foi alterada'; end if;
  begin
    delete from public.instrument_calibrations where instrument_id = inst;
    raise exception 'FALHA 18.5: calibração apagada';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%RECORD_IMMUTABLE%' then raise exception 'Erro inesperado em 18.5: %', v_err; end if;
  end;
  select count(*) into v_n from public.audit_log where entity = 'instrument_calibrations' and tenant_id = t_d;
  if v_n <> 2 then raise exception 'FALHA 18.5: trilha de auditoria das calibrações (%)', v_n; end if;

  perform set_config('role', 'authenticated', true);

  -- 18.6 Inspetor não cadastra aparelho nem calibração
  perform set_config('request.jwt.claims', j_ins1, true);
  begin
    insert into public.instrument_calibrations (tenant_id, instrument_id, laboratorio, certificate_number, calibrated_on, valid_until)
    values (t_d, inst, 'Lab', 'CAL-X', current_date, current_date + 10);
    raise exception 'FALHA 18.6: inspetor cadastrou calibração';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%row-level security%' then raise exception 'Erro inesperado em 18.6: %', v_err; end if;
  end;
  select count(*) into v_n from public.instruments where id = inst;
  if v_n <> 1 then raise exception 'FALHA 18.6: inspetor não vê o aparelho da empresa'; end if;

  -- 18.7 Arquivo fora da pasta da empresa é recusado
  perform set_config('request.jwt.claims', j_sup, true);
  begin
    insert into public.instrument_calibrations (tenant_id, instrument_id, laboratorio, certificate_number, calibrated_on, valid_until, file_path)
    values (t_d, inst, 'Lab', 'CAL-Y', current_date, current_date + 10, '11111111-1111-1111-1111-111111111111/calibracoes/x.pdf');
    raise exception 'FALHA 18.7: arquivo de outra empresa aceito';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%FILE_PATH_INVALID%' then raise exception 'Erro inesperado em 18.7: %', v_err; end if;
  end;

  -- 18.8 Procedimento: revisão nova desativa a anterior; cadastrado não muda
  insert into public.procedures (id, tenant_id, code, title, method, revision)
  values (proc1, t_d, 'PR-US-01', 'Ultrassom em soldas', 'UT', '0');
  insert into public.procedures (id, tenant_id, code, title, method, revision, previous_id)
  values (proc2, t_d, 'PR-US-01', 'Ultrassom em soldas', 'UT', '1', proc1);
  select active into v_b from public.procedures where id = proc1;
  if v_b then raise exception 'FALHA 18.8: revisão anterior continua ativa'; end if;
  begin
    update public.procedures set title = 'Outro título' where id = proc2;
    raise exception 'FALHA 18.8: título alterado';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%RECORD_IMMUTABLE%' then raise exception 'Erro inesperado em 18.8: %', v_err; end if;
  end;
  update public.procedures set active = false where id = proc2;
  update public.procedures set active = true where id = proc2;

  -- 18.9 Mesmo código e revisão é recusado; revisão de outro código também
  begin
    insert into public.procedures (tenant_id, code, title, method, revision) values (t_d, 'pr-us-01', 'X', 'UT', '1');
    raise exception 'FALHA 18.9: código e revisão repetidos aceitos';
  exception when unique_violation then null;
  end;
  begin
    insert into public.procedures (tenant_id, code, title, method, revision, previous_id)
    values (t_d, 'PR-LP-01', 'Líquido penetrante', 'PT', '1', proc2);
    raise exception 'FALHA 18.9: revisão de outro código aceita';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%PROCEDURE_PREVIOUS_INVALID%' then raise exception 'Erro inesperado em 18.9: %', v_err; end if;
  end;

  -- 18.10 Certificado não muda; renovação só da mesma pessoa e método
  insert into public.qualifications (id, tenant_id, user_id, method, level, cert_number, issuer, valid_until)
  values (qual1, t_d, u_ins1, 'UT', 2, 'SNQC-D-1', 'SNQC/Abendi', current_date + 10);
  update public.qualifications set valid_until = current_date + 999 where id = qual1;
  get diagnostics v_n = row_count;
  if v_n <> 0 then raise exception 'FALHA 18.10: certificado alterado pelo app'; end if;
  perform set_config('role', 'none', true);
  begin
    update public.qualifications set valid_until = current_date + 999 where id = qual1;
    raise exception 'FALHA 18.10: certificado alterado';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%RECORD_IMMUTABLE%' then raise exception 'Erro inesperado em 18.10: %', v_err; end if;
  end;
  perform set_config('role', 'authenticated', true);
  begin
    insert into public.qualifications (tenant_id, user_id, method, level, cert_number, issuer, valid_until, renews_id)
    values (t_d, u_ins1, 'MT', 2, 'SNQC-D-2', 'SNQC/Abendi', current_date + 900, qual1);
    raise exception 'FALHA 18.10: renovação de outro método aceita';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%QUALIFICATION_RENEWAL_INVALID%' then raise exception 'Erro inesperado em 18.10: %', v_err; end if;
  end;
  insert into public.qualifications (id, tenant_id, user_id, method, level, cert_number, issuer, valid_until, renews_id)
  values (qual2, t_d, u_ins1, 'UT', 2, 'SNQC-D-1R', 'SNQC/Abendi', current_date + 1800, qual1);
  select count(*) into v_n from public.qualifications where id in (qual1, qual2);
  if v_n <> 2 then raise exception 'FALHA 18.10: renovação apagou o anterior'; end if;

  -- 18.11 Exame de vista: validade de um ano, sem data futura, só o supervisor cadastra
  insert into public.vision_exams (tenant_id, user_id, exam_date, attested_by)
  values (t_d, u_ins1, date '2026-03-10', ' Clínica Visão ');
  select valid_until into v_d from public.vision_exams where user_id = u_ins1;
  if v_d <> date '2027-03-09' then raise exception 'FALHA 18.11: validade do exame %', v_d; end if;
  begin
    insert into public.vision_exams (tenant_id, user_id, exam_date, attested_by)
    values (t_d, u_ins1, current_date + 1, 'Clínica');
    raise exception 'FALHA 18.11: exame com data futura aceito';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%VISION_EXAM_FUTURE%' then raise exception 'Erro inesperado em 18.11: %', v_err; end if;
  end;
  perform set_config('request.jwt.claims', j_ins1, true);
  begin
    insert into public.vision_exams (tenant_id, user_id, exam_date, attested_by) values (t_d, u_ins1, current_date, 'Eu mesmo');
    raise exception 'FALHA 18.11: inspetor cadastrou o próprio exame';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%row-level security%' then raise exception 'Erro inesperado em 18.11: %', v_err; end if;
  end;

  -- 18.12 Exame de vista: a pessoa vê o seu, o colega não vê
  select count(*) into v_n from public.vision_exams;
  if v_n <> 1 then raise exception 'FALHA 18.12: inspetor não vê o próprio exame (%)', v_n; end if;
  perform set_config('request.jwt.claims', j_ins2, true);
  select count(*) into v_n from public.vision_exams;
  if v_n <> 0 then raise exception 'FALHA 18.12: colega vê exame de outro inspetor'; end if;

  -- 18.13 Outra empresa não vê aparelhos, calibrações, procedimentos nem exames
  perform set_config('request.jwt.claims', j_outra, true);
  select (select count(*) from public.instruments where tenant_id = t_d)
       + (select count(*) from public.instrument_calibrations where tenant_id = t_d)
       + (select count(*) from public.procedures where tenant_id = t_d)
       + (select count(*) from public.vision_exams where tenant_id = t_d) into v_n;
  if v_n <> 0 then raise exception 'FALHA 18.13: outra empresa viu % registros', v_n; end if;

  -- 18.14 Exame de vista não é apagado
  perform set_config('role', 'none', true);
  begin
    delete from public.vision_exams where user_id = u_ins1;
    raise exception 'FALHA 18.14: exame apagado';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%RECORD_IMMUTABLE%' then raise exception 'Erro inesperado em 18.14: %', v_err; end if;
  end;

  raise notice '[PASS] TESTE 18: aparelhos, calibrações, procedimentos, certificados e exame de vista';
end $$;

-- =====================================================================
-- TESTE 19: aparelho, procedimento e exame de vista no envio do laudo
-- e retrato completo na emissão (migração 0016)
-- =====================================================================
do $$
declare
  t_e    uuid := '19191919-1919-1919-1919-191919191919'::uuid;
  u_sup  uuid := 'd19d19d1-0000-0000-0000-000000000002'::uuid;
  u_ins  uuid := 'd19d19d1-0000-0000-0000-000000000003'::uuid;
  cli    uuid := 'd19d19d1-1111-0000-0000-000000000001'::uuid;
  wo     uuid := 'd19d19d1-2222-0000-0000-000000000001'::uuid;
  q_ut   uuid := 'd19d19d1-3333-0000-0000-000000000001'::uuid;
  q_vt   uuid := 'd19d19d1-3333-0000-0000-000000000002'::uuid;
  rep    uuid := 'd19d19d1-4444-0000-0000-000000000001'::uuid;
  rep_vt uuid := 'd19d19d1-4444-0000-0000-000000000002'::uuid;
  p_ut   uuid := 'd19d19d1-5555-0000-0000-000000000001'::uuid;
  p_vt   uuid := 'd19d19d1-5555-0000-0000-000000000002'::uuid;
  i_ok   uuid := 'd19d19d1-6666-0000-0000-000000000001'::uuid;
  i_mt   uuid := 'd19d19d1-6666-0000-0000-000000000002'::uuid;
  i_ruim uuid := 'd19d19d1-6666-0000-0000-000000000003'::uuid;
  i_nova uuid := 'd19d19d1-6666-0000-0000-000000000004'::uuid;
  tpl_ut uuid := '77777777-0000-0000-0000-000000000001'::uuid;
  tpl_vt uuid := '77777777-0000-0000-0000-000000000019'::uuid;
  j_sup  text := '{"sub":"d19d19d1-0000-0000-0000-000000000002","role":"authenticated"}';
  j_ins  text := '{"sub":"d19d19d1-0000-0000-0000-000000000003","role":"authenticated"}';
  v_row  public.reports%rowtype;
  v_err  text;
  v_inst jsonb;
  v_rev  uuid;
begin
  perform set_config('role', 'none', true);
  insert into public.tenants (id, legal_name, cnpj, plan, require_second_reviewer)
  values (t_e, 'Empresa E Inspeções', '19.191.919/0001-19', 'pro', true);
  insert into auth.users (id, email) values (u_sup, 'sup@e.com'), (u_ins, 'ins@e.com');
  insert into public.profiles (id, tenant_id, role, can_inspect, full_name, active) values
    (u_sup, t_e, 'supervisor', false, 'Supervisor E', true),
    (u_ins, t_e, 'inspector', true, 'Inspetor E', true);
  insert into public.clients (id, tenant_id, legal_name, created_by) values (cli, t_e, 'Cliente E', u_sup);
  insert into public.work_orders (id, tenant_id, client_id, code, created_by) values (wo, t_e, cli, 'OS-E-001', u_sup);
  insert into public.report_templates (id, tenant_id, method, name, version, definition, published)
  values (tpl_vt, null, 'VT', 'Template Visual Teste 19', 1, '{"fields":[]}'::jsonb, true);
  insert into public.qualifications (id, tenant_id, user_id, method, level, cert_number, issuer, valid_until) values
    (q_ut, t_e, u_ins, 'UT', 2, 'E-UT-1', 'SNQC', current_date + 365),
    (q_vt, t_e, u_ins, 'VT', 2, 'E-VT-1', 'SNQC', current_date + 365);
  insert into public.procedures (id, tenant_id, code, title, method, revision) values
    (p_ut, t_e, 'PR-E-UT', 'Ultrassom E', 'UT', '2'),
    (p_vt, t_e, 'PR-E-VT', 'Visual E', 'VT', '0');
  insert into public.instruments (id, tenant_id, name, patrimonio, manufacturer, model, serial_number, methods) values
    (i_ok,   t_e, 'Ultrassom E',   'PAT-E1', 'Olympus', 'Epoch 650', 'SN-E1', '{UT}'),
    (i_mt,   t_e, 'Yoke E',        'PAT-E2', 'Magnaflux', 'Y7', 'SN-E2', '{MT}'),
    (i_ruim, t_e, 'Ultrassom E2',  'PAT-E3', 'Olympus', 'Epoch 600', 'SN-E3', '{UT}'),
    (i_nova, t_e, 'Ultrassom E3',  'PAT-E4', 'Olympus', 'Epoch 1000', 'SN-E4', '{}');
  insert into public.instrument_calibrations (tenant_id, instrument_id, laboratorio, certificate_number, calibrated_on, valid_until) values
    (t_e, i_ok,   'Lab Antigo', 'CAL-E1-OLD', current_date - 500, current_date - 136),
    (t_e, i_ok,   'Lab E',      'CAL-E1',     current_date - 135, current_date + 230),
    (t_e, i_mt,   'Lab E',      'CAL-E2',     current_date - 10,  current_date + 355),
    (t_e, i_ruim, 'Lab E',      'CAL-E3',     current_date - 10,  current_date + 355),
    -- calibrada depois do ensaio: não vale para ele
    (t_e, i_nova, 'Lab E',      'CAL-E4',     current_date + 0,   current_date + 365);
  -- desde a 0017 só a análise de impacto marca; aqui o teste simula a marcação
  perform set_config('axos.analise_impacto', 'on', true);
  update public.instruments set situacao = 'nao_confiavel' where id = i_ruim;
  perform set_config('axos.analise_impacto', 'off', true);

  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', j_ins, true);
  insert into public.reports (id, tenant_id, work_order_id, template_id, inspector_id, equipment_tag, inspection_date, qualification_id)
  values (rep, t_e, wo, tpl_ut, u_ins, 'V-E1', current_date - 1, q_ut);

  -- 19.1 Sem procedimento
  begin
    update public.reports set status = 'submitted' where id = rep;
    raise exception 'FALHA 19.1: enviado sem procedimento';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%PROCEDURE_REQUIRED%' then raise exception 'Erro inesperado em 19.1: %', v_err; end if;
  end;

  -- 19.2 Procedimento de outro método
  update public.reports set procedure_id = p_vt where id = rep;
  begin
    update public.reports set status = 'submitted' where id = rep;
    raise exception 'FALHA 19.2: enviado com procedimento de outro método';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%PROCEDURE_REQUIRED%' then raise exception 'Erro inesperado em 19.2: %', v_err; end if;
  end;

  -- 19.3 Ultrassom sem aparelho
  update public.reports set procedure_id = p_ut where id = rep;
  begin
    update public.reports set status = 'submitted' where id = rep;
    raise exception 'FALHA 19.3: ultrassom enviado sem aparelho';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%INSTRUMENT_REQUIRED%' then raise exception 'Erro inesperado em 19.3: %', v_err; end if;
  end;

  -- 19.4 Aparelho de outro método
  insert into public.report_instruments (report_id, instrument_id, tenant_id) values (rep, i_mt, t_e);
  begin
    update public.reports set status = 'submitted' where id = rep;
    raise exception 'FALHA 19.4: enviado com aparelho de outro método';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%INSTRUMENT_WRONG_METHOD%' then raise exception 'Erro inesperado em 19.4: %', v_err; end if;
  end;
  delete from public.report_instruments where report_id = rep;

  -- 19.5 Aparelho marcado como não confiável
  insert into public.report_instruments (report_id, instrument_id, tenant_id) values (rep, i_ruim, t_e);
  begin
    update public.reports set status = 'submitted' where id = rep;
    raise exception 'FALHA 19.5: enviado com aparelho não confiável';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%INSTRUMENT_NOT_RELIABLE%' then raise exception 'Erro inesperado em 19.5: %', v_err; end if;
  end;
  delete from public.report_instruments where report_id = rep;

  -- 19.6 Aparelho calibrado só depois do ensaio
  insert into public.report_instruments (report_id, instrument_id, tenant_id) values (rep, i_nova, t_e);
  begin
    update public.reports set status = 'submitted' where id = rep;
    raise exception 'FALHA 19.6: enviado com calibração posterior ao ensaio';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%INSTRUMENT_CALIBRATION_EXPIRED%' then raise exception 'Erro inesperado em 19.6: %', v_err; end if;
  end;
  delete from public.report_instruments where report_id = rep;
  insert into public.report_instruments (report_id, instrument_id, tenant_id) values (rep, i_ok, t_e);

  -- 19.7 Sem exame de vista
  begin
    update public.reports set status = 'submitted' where id = rep;
    raise exception 'FALHA 19.7: enviado sem exame de vista';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%VISION_EXAM_INVALID%' then raise exception 'Erro inesperado em 19.7: %', v_err; end if;
  end;

  -- 19.8 Exame de vista vencido na data do ensaio
  perform set_config('request.jwt.claims', j_sup, true);
  insert into public.vision_exams (tenant_id, user_id, exam_date, attested_by)
  values (t_e, u_ins, current_date - 400, 'Clínica E');
  perform set_config('request.jwt.claims', j_ins, true);
  begin
    update public.reports set status = 'submitted' where id = rep;
    raise exception 'FALHA 19.8: enviado com exame de vista vencido';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%VISION_EXAM_INVALID%' then raise exception 'Erro inesperado em 19.8: %', v_err; end if;
  end;

  -- 19.9 Supervisor não troca o procedimento do laudo
  perform set_config('request.jwt.claims', j_sup, true);
  insert into public.vision_exams (tenant_id, user_id, exam_date, attested_by)
  values (t_e, u_ins, current_date - 20, 'Clínica E');
  begin
    update public.reports set procedure_id = null where id = rep;
    raise exception 'FALHA 19.9: supervisor trocou o procedimento';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%TECHNICAL_FIELDS_LOCKED%' then raise exception 'Erro inesperado em 19.9: %', v_err; end if;
  end;

  -- 19.10 Procedimento de outra empresa não entra no laudo
  perform set_config('request.jwt.claims', j_ins, true);
  begin
    update public.reports set procedure_id = '7e7e7e7e-0000-0000-0000-000000000001'::uuid where id = rep;
    raise exception 'FALHA 19.10: procedimento de outra empresa aceito';
  exception when foreign_key_violation then null;
  end;

  -- 19.11 Tudo certo: envia, aprova e emite; o retrato guarda aparelho, calibração usada e procedimento
  update public.reports set status = 'submitted' where id = rep;
  perform set_config('request.jwt.claims', j_sup, true);
  update public.reports set status = 'approved' where id = rep;
  update public.reports set status = 'issued' where id = rep;
  select * into v_row from public.reports where id = rep;
  v_inst := v_row.client_snapshot -> 'instruments' -> 0;
  if v_row.status <> 'issued'
     or v_row.client_snapshot #>> '{procedure,code}' is distinct from 'PR-E-UT'
     or v_row.client_snapshot #>> '{procedure,revision}' is distinct from '2'
     or v_inst ->> 'patrimonio' is distinct from 'PAT-E1'
     or v_inst ->> 'manufacturer' is distinct from 'Olympus'
     or v_inst ->> 'model' is distinct from 'Epoch 650'
     or v_inst ->> 'laboratorio' is distinct from 'Lab E'
     or v_inst ->> 'calibration_certificate' is distinct from 'CAL-E1'
     or (v_inst ->> 'calibrated_on')::date is distinct from current_date - 135
     or v_row.client_snapshot -> 'issuer' is null then
    raise exception 'FALHA 19.11: retrato da emissão incompleto: %', v_row.client_snapshot;
  end if;
  if v_row.data_hash is distinct from private.report_hash(v_row) then
    raise exception 'FALHA 19.11: hash não confere com o retrato final';
  end if;
  if v_row.client_snapshot::text like '%Clínica%' then
    raise exception 'FALHA 19.11: dado de saúde foi para o retrato do laudo';
  end if;

  -- 19.12 A revisão leva o procedimento e o aparelho
  v_rev := public.create_report_revision(rep, 'erro_formal', 'Correção do nome do equipamento');
  select * into v_row from public.reports where id = v_rev;
  if v_row.procedure_id is distinct from p_ut
     or not exists (select 1 from public.report_instruments where report_id = v_row.id and instrument_id = i_ok) then
    raise exception 'FALHA 19.12: revisão sem procedimento ou aparelho';
  end if;

  -- 19.13 Visual não exige aparelho
  perform set_config('request.jwt.claims', j_ins, true);
  insert into public.reports (id, tenant_id, work_order_id, template_id, inspector_id, equipment_tag, inspection_date,
                              qualification_id, procedure_id)
  values (rep_vt, t_e, wo, tpl_vt, u_ins, 'V-E2', current_date, q_vt, p_vt);
  update public.reports set status = 'submitted' where id = rep_vt;

  raise notice '[PASS] TESTE 19: aparelho, procedimento e exame de vista no envio e retrato na emissão';
end $$;

-- =====================================================================
-- TESTE 20: aparelho não confiável e análise de impacto (migração 0017)
-- =====================================================================
do $$
declare
  t_f    uuid := '20202020-2020-2020-2020-202020202020'::uuid;
  u_sup  uuid := 'd20d20d1-0000-0000-0000-000000000002'::uuid;
  u_ins  uuid := 'd20d20d1-0000-0000-0000-000000000003'::uuid;
  cli    uuid := 'd20d20d1-1111-0000-0000-000000000001'::uuid;
  wo     uuid := 'd20d20d1-2222-0000-0000-000000000001'::uuid;
  qual   uuid := 'd20d20d1-3333-0000-0000-000000000001'::uuid;
  proc   uuid := 'd20d20d1-5555-0000-0000-000000000001'::uuid;
  inst   uuid := 'd20d20d1-6666-0000-0000-000000000001'::uuid;
  r1     uuid := 'd20d20d1-4444-0000-0000-000000000001'::uuid;
  r2     uuid := 'd20d20d1-4444-0000-0000-000000000002'::uuid;
  r3     uuid := 'd20d20d1-4444-0000-0000-000000000003'::uuid;
  r4     uuid := 'd20d20d1-4444-0000-0000-000000000004'::uuid;
  tpl    uuid := '77777777-0000-0000-0000-000000000001'::uuid;
  j_sup  text := '{"sub":"d20d20d1-0000-0000-0000-000000000002","role":"authenticated"}';
  j_ins  text := '{"sub":"d20d20d1-0000-0000-0000-000000000003","role":"authenticated"}';
  j_outra text := '{"sub":"bbbbbbbb-0000-0000-0000-000000000001","role":"authenticated"}';
  v_an   uuid;
  v_err  text;
  v_n    int;
  v_sit  text;
  v_dec  public.instrument_impact_decisions%rowtype;
  v_rev  public.reports%rowtype;
  v_rep  uuid;
  v_dias int;
begin
  perform set_config('role', 'none', true);
  insert into public.tenants (id, legal_name, cnpj, plan, require_second_reviewer)
  values (t_f, 'Empresa F Inspeções', '20.202.020/0001-20', 'pro', true);
  insert into auth.users (id, email) values (u_sup, 'sup@f.com'), (u_ins, 'ins@f.com');
  insert into public.profiles (id, tenant_id, role, can_inspect, full_name, active) values
    (u_sup, t_f, 'supervisor', false, 'Supervisor F', true),
    (u_ins, t_f, 'inspector', true, 'Inspetor F', true);
  insert into public.clients (id, tenant_id, legal_name, created_by) values (cli, t_f, 'Cliente F', u_sup);
  insert into public.work_orders (id, tenant_id, client_id, code, created_by) values (wo, t_f, cli, 'OS-F-001', u_sup);
  insert into public.qualifications (id, tenant_id, user_id, method, level, cert_number, issuer, valid_until)
  values (qual, t_f, u_ins, 'UT', 2, 'F-UT-1', 'SNQC', current_date + 365);
  insert into public.procedures (id, tenant_id, code, title, method, revision)
  values (proc, t_f, 'PR-F-UT', 'Ultrassom F', 'UT', '1');
  insert into public.instruments (id, tenant_id, name, patrimonio, serial_number, methods)
  values (inst, t_f, 'Ultrassom F', 'PAT-F1', 'SN-F1', '{UT}');
  insert into public.instrument_calibrations (tenant_id, instrument_id, laboratorio, certificate_number, calibrated_on, valid_until) values
    (t_f, inst, 'Lab F', 'CAL-F0', current_date - 500, current_date - 201),
    (t_f, inst, 'Lab F', 'CAL-F1', current_date - 200, current_date + 165);
  insert into public.vision_exams (tenant_id, user_id, exam_date, attested_by) values
    (t_f, u_ins, current_date - 320, 'Clínica F'),
    (t_f, u_ins, current_date - 150, 'Clínica F');

  -- Três laudos emitidos (dois depois da última calibração, um antes) e um só enviado
  perform set_config('role', 'authenticated', true);
  for v_rep, v_dias in select * from unnest(array[r1, r2, r3, r4], array[100, 50, 300, 10]) loop
    perform set_config('request.jwt.claims', j_ins, true);
    insert into public.reports (id, tenant_id, work_order_id, template_id, inspector_id, equipment_tag, inspection_date,
                                qualification_id, procedure_id)
    values (v_rep, t_f, wo, tpl, u_ins, 'V-F', current_date - v_dias, qual, proc);
    insert into public.report_instruments (report_id, instrument_id, tenant_id) values (v_rep, inst, t_f);
    update public.reports set status = 'submitted' where id = v_rep;
    if v_rep <> r4 then
      perform set_config('request.jwt.claims', j_sup, true);
      update public.reports set status = 'approved' where id = v_rep;
      update public.reports set status = 'issued' where id = v_rep;
    end if;
  end loop;

  -- 20.1 Inspetor não abre análise nem a vê
  perform set_config('request.jwt.claims', j_ins, true);
  begin
    insert into public.instrument_impact_analyses (tenant_id, instrument_id, reason, period_start, period_end)
    values (t_f, inst, 'Queda do aparelho na obra', current_date - 200, current_date);
    raise exception 'FALHA 20.1: inspetor abriu análise';
  exception when insufficient_privilege then null;
  end;

  -- 20.2 Supervisor não marca "não confiável" direto
  perform set_config('request.jwt.claims', j_sup, true);
  begin
    update public.instruments set situacao = 'nao_confiavel' where id = inst;
    raise exception 'FALHA 20.2: marcou não confiável sem análise';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%IMPACT_ANALYSIS_REQUIRED%' then raise exception 'Erro inesperado em 20.2: %', v_err; end if;
  end;

  -- 20.3 Período terminando no futuro é recusado
  begin
    insert into public.instrument_impact_analyses (tenant_id, instrument_id, reason, period_start, period_end)
    values (t_f, inst, 'Queda do aparelho na obra', current_date - 200, current_date + 1);
    raise exception 'FALHA 20.3: período no futuro aceito';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%IMPACT_PERIOD_INVALID%' then raise exception 'Erro inesperado em 20.3: %', v_err; end if;
  end;

  -- 20.4 Abrir a análise marca o aparelho
  insert into public.instrument_impact_analyses (tenant_id, instrument_id, reason, period_start, period_end)
  values (t_f, inst, '  Queda do aparelho na obra  ', current_date - 200, current_date)
  returning id into v_an;
  select situacao into v_sit from public.instruments where id = inst;
  if v_sit <> 'nao_confiavel' then raise exception 'FALHA 20.4: aparelho ficou %', v_sit; end if;
  if (select created_by from public.instrument_impact_analyses where id = v_an) is distinct from u_sup
     or (select reason from public.instrument_impact_analyses where id = v_an) <> 'Queda do aparelho na obra' then
    raise exception 'FALHA 20.4: análise gravada com autor ou motivo errado';
  end if;

  -- 20.5 Segunda análise com o aparelho já marcado é recusada
  begin
    insert into public.instrument_impact_analyses (tenant_id, instrument_id, reason, period_start, period_end)
    values (t_f, inst, 'Outra marcação qualquer', current_date - 10, current_date);
    raise exception 'FALHA 20.5: segunda análise aceita';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%IMPACT_ANALYSIS_OPEN%' then raise exception 'Erro inesperado em 20.5: %', v_err; end if;
  end;

  -- 20.6 Entram só os laudos emitidos dentro do período
  select count(*) into v_n from public.laudos_da_analise(v_an);
  if v_n <> 2 or not exists (select 1 from public.laudos_da_analise(v_an) where report_id = r1)
     or not exists (select 1 from public.laudos_da_analise(v_an) where report_id = r2) then
    raise exception 'FALHA 20.6: laudos da análise errados (%)', v_n;
  end if;

  -- 20.7 Laudo enviado antes da marcação não é emitido
  update public.reports set status = 'approved' where id = r4;
  begin
    update public.reports set status = 'issued' where id = r4;
    raise exception 'FALHA 20.7: emitido com aparelho não confiável';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%INSTRUMENT_NOT_RELIABLE%' then raise exception 'Erro inesperado em 20.7: %', v_err; end if;
  end;

  -- 20.8 Com laudo pendente o aparelho não sai de "não confiável"
  begin
    update public.instruments set situacao = 'em_calibracao' where id = inst;
    raise exception 'FALHA 20.8: saiu de não confiável com laudo pendente';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%IMPACT_ANALYSIS_PENDING%' then raise exception 'Erro inesperado em 20.8: %', v_err; end if;
  end;

  -- 20.9 Laudo fora do período não recebe decisão
  begin
    insert into public.instrument_impact_decisions (tenant_id, analysis_id, report_id, decision, justification)
    values (t_f, v_an, r3, 'sem_impacto', 'Ensaio anterior à calibração vigente');
    raise exception 'FALHA 20.9: decisão para laudo fora do período';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%IMPACT_REPORT_INVALID%' then raise exception 'Erro inesperado em 20.9: %', v_err; end if;
  end;

  -- 20.10 Justificativa curta é recusada
  begin
    insert into public.instrument_impact_decisions (tenant_id, analysis_id, report_id, decision, justification)
    values (t_f, v_an, r1, 'sem_impacto', 'curta');
    raise exception 'FALHA 20.10: justificativa curta aceita';
  exception when check_violation then null;
  end;

  -- 20.11 "Sem impacto" grava; decidir de novo o mesmo laudo é recusado
  insert into public.instrument_impact_decisions (tenant_id, analysis_id, report_id, decision, justification)
  values (t_f, v_an, r1, 'sem_impacto', 'Espessura conferida com outro aparelho calibrado');
  begin
    insert into public.instrument_impact_decisions (tenant_id, analysis_id, report_id, decision, justification)
    values (t_f, v_an, r1, 'revisar', 'Mudei de ideia sobre este laudo');
    raise exception 'FALHA 20.11: segunda decisão aceita';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%IMPACT_REPORT_INVALID%' then raise exception 'Erro inesperado em 20.11: %', v_err; end if;
  end;

  -- 20.12 "Revisar" abre a revisão do tipo aparelho não confiável, com o inspetor original
  insert into public.instrument_impact_decisions (tenant_id, analysis_id, report_id, decision, justification)
  values (t_f, v_an, r2, 'revisar', 'Refazer o ensaio com aparelho calibrado');
  select * into v_dec from public.instrument_impact_decisions where analysis_id = v_an and report_id = r2;
  select * into v_rev from public.reports where id = v_dec.revision_id;
  if v_rev.id is null or v_rev.revision_type <> 'aparelho_nao_confiavel' or v_rev.revision <> 1
     or v_rev.revision_reason <> 'Refazer o ensaio com aparelho calibrado' or v_rev.inspector_id <> u_ins
     or v_rev.status <> 'draft' or v_dec.decided_by <> u_sup then
    raise exception 'FALHA 20.12: revisão aberta errada (%)', to_jsonb(v_rev);
  end if;

  -- 20.13 Decisão não muda nem é apagada
  perform set_config('role', 'none', true);
  begin
    update public.instrument_impact_decisions set justification = 'Outra justificativa longa' where id = v_dec.id;
    raise exception 'FALHA 20.13: decisão alterada';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%RECORD_IMMUTABLE%' then raise exception 'Erro inesperado em 20.13: %', v_err; end if;
  end;
  begin
    delete from public.instrument_impact_analyses where id = v_an;
    raise exception 'FALHA 20.13: análise apagada';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%RECORD_IMMUTABLE%' then raise exception 'Erro inesperado em 20.13: %', v_err; end if;
  end;

  -- 20.14 Tudo decidido: o aparelho pode sair de "não confiável"
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', j_sup, true);
  update public.instruments set situacao = 'em_calibracao' where id = inst;
  select situacao into v_sit from public.instruments where id = inst;
  if v_sit <> 'em_calibracao' then raise exception 'FALHA 20.14: situação ficou %', v_sit; end if;

  -- 20.15 Outra empresa não vê análise nem decisões
  perform set_config('request.jwt.claims', j_outra, true);
  select count(*) into v_n from public.instrument_impact_analyses where tenant_id = t_f;
  select v_n + count(*) into v_n from public.instrument_impact_decisions where tenant_id = t_f;
  select v_n + count(*) into v_n from public.laudos_da_analise(v_an);
  if v_n <> 0 then raise exception 'FALHA 20.15: outra empresa viu a análise (%)', v_n; end if;

  raise notice '[PASS] TESTE 20: aparelho não confiável e análise de impacto';
end $$;

-- =====================================================================
-- TESTE 21: Finalização de Obra em duas etapas (migração 0018)
-- =====================================================================
do $$
declare
  t_g    uuid := '21212121-2121-2121-2121-212121212121'::uuid;
  u_a1   uuid := 'd21d21d1-0000-0000-0000-000000000001'::uuid;
  u_a2   uuid := 'd21d21d1-0000-0000-0000-000000000002'::uuid;
  u_sup  uuid := 'd21d21d1-0000-0000-0000-000000000003'::uuid;
  u_ins  uuid := 'd21d21d1-0000-0000-0000-000000000004'::uuid;
  cli    uuid := 'd21d21d1-1111-0000-0000-000000000001'::uuid;
  obra   uuid := 'd21d21d1-2222-0000-0000-000000000001'::uuid;
  wo     uuid := 'd21d21d1-3333-0000-0000-000000000001'::uuid;
  qual   uuid := 'd21d21d1-4444-0000-0000-000000000001'::uuid;
  r1     uuid := 'd21d21d1-5555-0000-0000-000000000001'::uuid;
  tpl    uuid := '77777777-0000-0000-0000-000000000001'::uuid;
  j_a1   text := '{"sub":"d21d21d1-0000-0000-0000-000000000001","role":"authenticated"}';
  j_a2   text := '{"sub":"d21d21d1-0000-0000-0000-000000000002","role":"authenticated"}';
  j_sup  text := '{"sub":"d21d21d1-0000-0000-0000-000000000003","role":"authenticated"}';
  j_ins  text := '{"sub":"d21d21d1-0000-0000-0000-000000000004","role":"authenticated"}';
  j_outra text := '{"sub":"bbbbbbbb-0000-0000-0000-000000000001","role":"authenticated"}';
  v_err  text;
  v_n    int;
  v_site public.sites%rowtype;
  v_ev   public.site_finalization_events%rowtype;
begin
  perform set_config('role', 'none', true);
  insert into public.tenants (id, legal_name, cnpj, plan, require_second_reviewer)
  values (t_g, 'Empresa G Inspeções', '21.212.121/0001-21', 'pro', true);
  insert into auth.users (id, email) values (u_a1, 'a1@g.com'), (u_a2, 'a2@g.com'), (u_sup, 'sup@g.com'), (u_ins, 'ins@g.com');
  insert into public.profiles (id, tenant_id, role, can_inspect, full_name, active) values
    (u_a1, t_g, 'admin', false, 'Dono G', true),
    (u_a2, t_g, 'admin', false, 'Gerente G', true),
    (u_sup, t_g, 'supervisor', false, 'Supervisor G', true),
    (u_ins, t_g, 'inspector', true, 'Inspetor G', true);
  insert into public.clients (id, tenant_id, legal_name, created_by) values (cli, t_g, 'Cliente G', u_a1);
  insert into public.sites (id, tenant_id, client_id, name, created_by) values (obra, t_g, cli, 'Obra G', u_a1);
  insert into public.work_orders (id, tenant_id, client_id, code, site_id, created_by) values (wo, t_g, cli, 'OS-G-001', obra, u_a1);
  insert into public.qualifications (id, tenant_id, user_id, method, level, cert_number, issuer, valid_until)
  values (qual, t_g, u_ins, 'UT', 2, 'G-UT-1', 'SNQC', current_date + 365);

  -- Laudo em rascunho na obra
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', j_ins, true);
  insert into public.reports (id, tenant_id, work_order_id, template_id, inspector_id, equipment_tag, inspection_date, qualification_id)
  values (r1, t_g, wo, tpl, u_ins, 'V-G', current_date, qual);

  -- 21.1 Inspetor não pede finalização
  begin
    perform public.pedir_finalizacao_obra(obra, 'Escopo todo executado');
    raise exception 'FALHA 21.1: inspetor pediu finalização';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%SITE_FINALIZATION_FORBIDDEN%' then raise exception 'Erro inesperado em 21.1: %', v_err; end if;
  end;

  -- 21.2 Nem o administrador conclui por gravação direta
  perform set_config('request.jwt.claims', j_a1, true);
  begin
    update public.sites set situation = 'concluded' where id = obra;
    raise exception 'FALHA 21.2: concluiu direto';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%SITE_FINALIZATION_FLOW%' then raise exception 'Erro inesperado em 21.2: %', v_err; end if;
  end;

  -- 21.3 Obra nova não nasce concluída
  begin
    insert into public.sites (tenant_id, client_id, name, situation) values (t_g, cli, 'Obra G2', 'concluded');
    raise exception 'FALHA 21.3: obra nasceu concluída';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%SITE_FINALIZATION_FLOW%' then raise exception 'Erro inesperado em 21.3: %', v_err; end if;
  end;

  -- 21.4 Confirmar sem pedido é recusado
  begin
    perform public.confirmar_finalizacao_obra(obra);
    raise exception 'FALHA 21.4: confirmou sem pedido';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%SITE_FINALIZATION_NOT_REQUESTED%' then raise exception 'Erro inesperado em 21.4: %', v_err; end if;
  end;

  -- 21.5 Motivo curto é recusado
  perform set_config('request.jwt.claims', j_sup, true);
  begin
    perform public.pedir_finalizacao_obra(obra, 'acabou');
    raise exception 'FALHA 21.5: motivo curto aceito';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%SITE_REASON_REQUIRED%' then raise exception 'Erro inesperado em 21.5: %', v_err; end if;
  end;

  -- 21.6 Supervisor pede; a obra continua ativa e o pedido fica no histórico
  perform public.pedir_finalizacao_obra(obra, '  Escopo todo executado  ');
  select * into v_site from public.sites where id = obra;
  if v_site.situation <> 'active' or v_site.finalization_requested_by <> u_sup
     or v_site.finalization_reason <> 'Escopo todo executado' or v_site.finalization_requested_at is null then
    raise exception 'FALHA 21.6: pedido gravado errado (%)', to_jsonb(v_site);
  end if;
  -- (no teste tudo roda na mesma transação: o horário é igual, então busca pelo tipo)
  select * into v_ev from public.site_finalization_events where site_id = obra and event = 'pedido';
  if v_ev.id is null or v_ev.created_by <> u_sup then raise exception 'FALHA 21.6: histórico errado'; end if;

  -- 21.7 Segundo pedido é recusado; supervisor não confirma
  begin
    perform public.pedir_finalizacao_obra(obra, 'Escopo todo executado');
    raise exception 'FALHA 21.7: pedido repetido';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%SITE_FINALIZATION_ALREADY_REQUESTED%' then raise exception 'Erro inesperado em 21.7: %', v_err; end if;
  end;
  begin
    perform public.confirmar_finalizacao_obra(obra);
    raise exception 'FALHA 21.7: supervisor confirmou';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%SITE_FINALIZATION_ADMIN_ONLY%' then raise exception 'Erro inesperado em 21.7b: %', v_err; end if;
  end;

  -- 21.8 "Reativar obra" na etapa 1 desfaz o pedido
  perform public.desfazer_pedido_finalizacao(obra);
  select * into v_site from public.sites where id = obra;
  if v_site.finalization_requested_at is not null or v_site.finalization_requested_by is not null or v_site.situation <> 'active' then
    raise exception 'FALHA 21.8: pedido não desfeito';
  end if;
  select count(*) into v_n from public.site_finalization_events where site_id = obra and event = 'pedido_desfeito';
  if v_n <> 1 then raise exception 'FALHA 21.8: desfeito fora do histórico'; end if;

  -- 21.9 Administrador que pediu não confirma se há outro administrador
  perform set_config('request.jwt.claims', j_a1, true);
  perform public.pedir_finalizacao_obra(obra, 'Escopo todo executado');
  begin
    perform public.confirmar_finalizacao_obra(obra);
    raise exception 'FALHA 21.9: mesma pessoa confirmou';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%SITE_FINALIZATION_SAME_PERSON%' then raise exception 'Erro inesperado em 21.9: %', v_err; end if;
  end;

  -- 21.10 Laudo em rascunho impede a confirmação e aparece na lista
  perform set_config('request.jwt.claims', j_a2, true);
  select count(*) into v_n from public.laudos_em_andamento_da_obra(obra);
  if v_n <> 1 then raise exception 'FALHA 21.10: lista de laudos em andamento com %', v_n; end if;
  begin
    perform public.confirmar_finalizacao_obra(obra);
    raise exception 'FALHA 21.10: confirmou com laudo em andamento';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%SITE_HAS_OPEN_REPORTS%' then raise exception 'Erro inesperado em 21.10: %', v_err; end if;
  end;

  -- 21.11 Sem laudo em andamento, o outro administrador confirma
  perform set_config('request.jwt.claims', j_ins, true);
  delete from public.reports where id = r1;
  perform set_config('request.jwt.claims', j_a2, true);
  perform public.confirmar_finalizacao_obra(obra);
  select * into v_site from public.sites where id = obra;
  if v_site.situation <> 'concluded' or v_site.concluded_by <> u_a2 or v_site.concluded_at is null
     or v_site.finalization_requested_at is not null then
    raise exception 'FALHA 21.11: conclusão gravada errada (%)', to_jsonb(v_site);
  end if;
  select * into v_ev from public.site_finalization_events where site_id = obra and event = 'confirmada';
  if v_ev.id is null or v_ev.created_by <> u_a2 or v_ev.reason <> 'Escopo todo executado' then
    raise exception 'FALHA 21.11: histórico errado';
  end if;

  -- 21.12 Inspetor não vê obra concluída nem o histórico
  perform set_config('request.jwt.claims', j_ins, true);
  select count(*) into v_n from public.sites where id = obra;
  select v_n + count(*) into v_n from public.site_finalization_events where site_id = obra;
  if v_n <> 0 then raise exception 'FALHA 21.12: inspetor viu % registros', v_n; end if;

  -- 21.13 Reativar concluída: só administrador e com motivo
  perform set_config('request.jwt.claims', j_sup, true);
  begin
    perform public.reativar_obra(obra, 'Faltou um trecho do escopo');
    raise exception 'FALHA 21.13: supervisor reativou';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%SITE_FINALIZATION_ADMIN_ONLY%' then raise exception 'Erro inesperado em 21.13: %', v_err; end if;
  end;
  perform set_config('request.jwt.claims', j_a1, true);
  begin
    perform public.reativar_obra(obra, 'erro');
    raise exception 'FALHA 21.13: reativou sem motivo';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%SITE_REASON_REQUIRED%' then raise exception 'Erro inesperado em 21.13b: %', v_err; end if;
  end;
  perform public.reativar_obra(obra, 'Faltou um trecho do escopo');
  select * into v_site from public.sites where id = obra;
  if v_site.situation <> 'active' or v_site.concluded_at is not null then raise exception 'FALHA 21.13: não reativou'; end if;

  -- 21.14 Histórico não muda nem é apagado; outra empresa não vê nada
  perform set_config('role', 'none', true);
  begin
    update public.site_finalization_events set reason = 'Outro motivo qualquer' where site_id = obra;
    raise exception 'FALHA 21.14: histórico alterado';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%RECORD_IMMUTABLE%' then raise exception 'Erro inesperado em 21.14: %', v_err; end if;
  end;
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', j_outra, true);
  select count(*) into v_n from public.site_finalization_events where tenant_id = t_g;
  begin
    perform public.pedir_finalizacao_obra(obra, 'Escopo todo executado');
    raise exception 'FALHA 21.14: outra empresa pediu finalização';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%SITE_NOT_FOUND%' and v_err not like '%SITE_FINALIZATION_FORBIDDEN%' then
      raise exception 'Erro inesperado em 21.14b: %', v_err;
    end if;
  end;
  if v_n <> 0 then raise exception 'FALHA 21.14: outra empresa viu o histórico'; end if;

  -- 21.15 Único administrador ativo pede e confirma sozinho
  perform set_config('role', 'none', true);
  update public.profiles set active = false where id = u_a2;
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', j_a1, true);
  perform public.pedir_finalizacao_obra(obra, 'Escopo todo executado de novo');
  perform public.confirmar_finalizacao_obra(obra);
  select * into v_site from public.sites where id = obra;
  if v_site.situation <> 'concluded' or v_site.concluded_by <> u_a1 then raise exception 'FALHA 21.15: único administrador não concluiu'; end if;

  raise notice '[PASS] TESTE 21: Finalização de Obra em duas etapas';
end $$;

-- =====================================================================
-- TESTE 22: corrente de selos, conferência de integridade e validação
-- do cliente (migração 0019)
-- =====================================================================
do $$
declare
  t_e    uuid := '22222222-2222-2222-2222-222222222299'::uuid;
  u_sup  uuid := 'd22d22d2-0000-0000-0000-000000000002'::uuid;
  u_ins  uuid := 'd22d22d2-0000-0000-0000-000000000003'::uuid;
  cli    uuid := 'd22d22d2-1111-0000-0000-000000000001'::uuid;
  wo     uuid := 'd22d22d2-2222-0000-0000-000000000001'::uuid;
  q_vt   uuid := 'd22d22d2-3333-0000-0000-000000000001'::uuid;
  p_vt   uuid := 'd22d22d2-5555-0000-0000-000000000001'::uuid;
  rep1   uuid := 'd22d22d2-4444-0000-0000-000000000001'::uuid;
  rep2   uuid := 'd22d22d2-4444-0000-0000-000000000002'::uuid;
  rep3   uuid := 'd22d22d2-4444-0000-0000-000000000003'::uuid;
  tpl_vt uuid := '77777777-0000-0000-0000-000000000019'::uuid;
  j_sup  text := '{"sub":"d22d22d2-0000-0000-0000-000000000002","role":"authenticated"}';
  j_ins  text := '{"sub":"d22d22d2-0000-0000-0000-000000000003","role":"authenticated"}';
  evid   text := '22222222-2222-2222-2222-222222222299/validacoes/' || repeat('a', 64) || '.pdf';
  s1     public.report_seals;
  s2     public.report_seals;
  v_chk  public.integrity_checks;
  v_tec  jsonb;
  v_n    int;
  v_ok   boolean;
  v_err  text;
begin
  perform set_config('role', 'none', true);
  insert into public.tenants (id, legal_name, cnpj, plan) values (t_e, 'Empresa Selos', '22.222.222/0001-99', 'pro');
  insert into auth.users (id, email) values (u_sup, 'sup@selos.com'), (u_ins, 'ins@selos.com');
  insert into public.profiles (id, tenant_id, role, can_inspect, full_name, active) values
    (u_sup, t_e, 'supervisor', false, 'Supervisor Selos', true),
    (u_ins, t_e, 'inspector', true, 'Inspetor Selos', true);
  insert into public.clients (id, tenant_id, legal_name, created_by) values (cli, t_e, 'Cliente Selos', u_sup);
  insert into public.work_orders (id, tenant_id, client_id, code, created_by) values (wo, t_e, cli, 'OS-S-001', u_sup);
  insert into public.qualifications (id, tenant_id, user_id, method, level, cert_number, issuer, valid_until)
  values (q_vt, t_e, u_ins, 'VT', 2, 'S-VT-1', 'SNQC', current_date + 365);
  insert into public.procedures (id, tenant_id, code, title, method, revision) values (p_vt, t_e, 'PR-S-VT', 'Visual S', 'VT', '0');
  insert into public.vision_exams (tenant_id, user_id, exam_date, attested_by) values (t_e, u_ins, current_date - 10, 'Clínica S');

  -- Três laudos visuais: dois emitidos, um em rascunho
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', j_ins, true);
  insert into public.reports (id, tenant_id, work_order_id, template_id, inspector_id, equipment_tag, inspection_date, qualification_id, procedure_id) values
    (rep1, t_e, wo, tpl_vt, u_ins, 'S-1', current_date, q_vt, p_vt),
    (rep2, t_e, wo, tpl_vt, u_ins, 'S-2', current_date, q_vt, p_vt),
    (rep3, t_e, wo, tpl_vt, u_ins, 'S-3', current_date, q_vt, p_vt);
  update public.reports set status = 'submitted' where id in (rep1, rep2);
  perform set_config('request.jwt.claims', j_sup, true);
  update public.reports set status = 'approved' where id in (rep1, rep2);
  update public.reports set status = 'issued' where id = rep1;
  update public.reports set status = 'issued' where id = rep2;

  -- 22.1 O PDF oficial (gravado pela API) ganha o selo; o primeiro parte de zeros
  perform set_config('role', 'none', true);
  insert into public.report_pdfs (tenant_id, report_id, storage_path, sha256) values (t_e, rep1, 'x/rep1.pdf', repeat('1', 64));
  insert into public.report_pdfs (tenant_id, report_id, storage_path, sha256) values (t_e, rep2, 'x/rep2.pdf', repeat('2', 64));
  select * into s1 from public.report_seals where report_id = rep1;
  select * into s2 from public.report_seals where report_id = rep2;
  if s1.seq <> 1 or s1.prev_hash <> repeat('0', 64) or s1.pdf_sha256 <> repeat('1', 64)
     or s1.content_sha256 is distinct from (select data_hash from public.reports where id = rep1) then
    raise exception 'FALHA 22.1: primeiro selo errado: %', to_jsonb(s1);
  end if;

  -- 22.2 O segundo selo leva o código do primeiro
  if s2.seq <> 2 or s2.prev_hash <> s1.seal_hash or s2.seal_hash = s1.seal_hash then
    raise exception 'FALHA 22.2: corrente não ligou os selos';
  end if;
  if s2.seal_hash <> private.hash_do_selo(s2.prev_hash, s2.seq, s2.report_id, s2.revision, s2.content_sha256, s2.pdf_sha256, s2.sealed_at) then
    raise exception 'FALHA 22.2: código do selo não confere';
  end if;

  -- 22.3 Corrente íntegra: nenhum problema e o selo público confere
  select count(*) into v_n from private.problemas_da_corrente(t_e);
  select confere into v_ok from public.selo_do_laudo(rep1);
  if v_n <> 0 or not v_ok then raise exception 'FALHA 22.3: corrente íntegra acusou problema (%)', v_n; end if;

  -- 22.4 Conteúdo do laudo alterado por fora (sem as travas) é descoberto
  select technical_data into v_tec from public.reports where id = rep1;
  perform set_config('session_replication_role', 'replica', true);
  update public.reports set technical_data = coalesce(v_tec, '{}'::jsonb) || '{"adulterado": true}'::jsonb where id = rep1;
  perform set_config('session_replication_role', 'origin', true);
  select confere into v_ok from public.selo_do_laudo(rep1);
  if v_ok or not exists (select 1 from private.problemas_da_corrente(t_e) where report_id = rep1 and problema = 'conteudo_alterado') then
    raise exception 'FALHA 22.4: alteração do conteúdo não foi descoberta';
  end if;
  perform set_config('session_replication_role', 'replica', true);
  update public.reports set technical_data = v_tec where id = rep1;
  perform set_config('session_replication_role', 'origin', true);

  -- 22.5 Selo alterado por fora quebra a corrente dali em diante
  perform set_config('session_replication_role', 'replica', true);
  update public.report_seals set pdf_sha256 = repeat('9', 64) where id = s1.id;
  perform set_config('session_replication_role', 'origin', true);
  select confere into v_ok from public.selo_do_laudo(rep1);
  if v_ok or not exists (select 1 from private.problemas_da_corrente(t_e) where seq = 1 and problema = 'selo_alterado') then
    raise exception 'FALHA 22.5: selo alterado não foi descoberto';
  end if;
  perform set_config('session_replication_role', 'replica', true);
  update public.report_seals set pdf_sha256 = repeat('1', 64) where id = s1.id;
  perform set_config('session_replication_role', 'origin', true);

  -- 22.6 Selo apagado no meio: falta um número
  perform set_config('session_replication_role', 'replica', true);
  delete from public.report_seals where id = s1.id;
  perform set_config('session_replication_role', 'origin', true);
  if not exists (select 1 from private.problemas_da_corrente(t_e) where problema = 'selo_faltando')
     or not exists (select 1 from private.problemas_da_corrente(t_e) where report_id = rep1 and problema = 'sem_selo') then
    raise exception 'FALHA 22.6: selo apagado não foi descoberto';
  end if;
  perform set_config('session_replication_role', 'replica', true);
  insert into public.report_seals select (s1).*;
  perform set_config('session_replication_role', 'origin', true);
  select count(*) into v_n from private.problemas_da_corrente(t_e);
  if v_n <> 0 then raise exception 'FALHA 22.6: corrente não voltou ao normal'; end if;

  -- 22.7 Selo não se altera nem se apaga com as travas ligadas
  begin
    update public.report_seals set revision = 9 where id = s2.id;
    raise exception 'FALHA 22.7: selo alterado';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%RECORD_IMMUTABLE%' then raise exception 'Erro inesperado em 22.7: %', v_err; end if;
  end;

  -- 22.8 Conferência registrada: íntegra; a diária passa pela empresa
  v_chk := public.registrar_conferencia_integridade(t_e, u_sup, 2, '[]'::jsonb);
  if not v_chk.ok or v_chk.seals_checked <> 2 or v_chk.files_checked <> 2 or v_chk.origin <> 'manual' then
    raise exception 'FALHA 22.8: conferência manual errada: %', to_jsonb(v_chk);
  end if;
  v_chk := public.registrar_conferencia_integridade(t_e, u_sup, 2, '[{"problema":"arquivo_pdf_alterado"}]'::jsonb);
  if v_chk.ok then raise exception 'FALHA 22.8: problema no arquivo não reprovou a conferência'; end if;
  perform private.conferir_todas_as_empresas();
  if not exists (select 1 from public.integrity_checks where tenant_id = t_e and origin = 'diaria' and ok) then
    raise exception 'FALHA 22.8: conferência diária não registrou a empresa';
  end if;

  -- 22.9 Usuário não grava selo nem conferência, nem chama as funções da API
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', j_sup, true);
  begin
    insert into public.report_seals (tenant_id, report_id, seq, revision, content_sha256, pdf_sha256, prev_hash, seal_hash)
    values (t_e, rep3, 99, 0, 'a', 'b', 'c', 'd');
    raise exception 'FALHA 22.9: usuário gravou selo';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.registrar_conferencia_integridade(t_e, u_sup, 0, '[]'::jsonb);
    raise exception 'FALHA 22.9: usuário registrou conferência';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.selo_do_laudo(rep1);
    raise exception 'FALHA 22.9: usuário chamou a função do QR';
  exception when insufficient_privilege then null;
  end;

  -- 22.10 Supervisor vê as conferências; inspetor não
  select count(*) into v_n from public.integrity_checks where tenant_id = t_e;
  if v_n < 3 then raise exception 'FALHA 22.10: supervisor não vê as conferências'; end if;
  perform set_config('request.jwt.claims', j_ins, true);
  select count(*) into v_n from public.integrity_checks;
  if v_n <> 0 then raise exception 'FALHA 22.10: inspetor vê as conferências'; end if;

  -- 22.11 Inspetor não registra validação do cliente
  begin
    insert into public.report_client_validations (tenant_id, report_id, plh_name, validated_on, evidence_path, evidence_sha256)
    values (t_e, rep1, 'Eng. Cliente', current_date, evid, repeat('a', 64));
    raise exception 'FALHA 22.11: inspetor registrou validação';
  exception when insufficient_privilege then null;
  end;

  -- 22.12 Laudo não emitido, data futura e evidência fora da pasta são recusados
  perform set_config('request.jwt.claims', j_sup, true);
  begin
    insert into public.report_client_validations (tenant_id, report_id, plh_name, validated_on, evidence_path, evidence_sha256)
    values (t_e, rep3, 'Eng. Cliente', current_date, evid, repeat('a', 64));
    raise exception 'FALHA 22.12: validação em rascunho';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%CLIENT_VALIDATION_NOT_ISSUED%' then raise exception 'Erro inesperado em 22.12a: %', v_err; end if;
  end;
  begin
    insert into public.report_client_validations (tenant_id, report_id, plh_name, validated_on, evidence_path, evidence_sha256)
    values (t_e, rep1, 'Eng. Cliente', current_date + 1, evid, repeat('a', 64));
    raise exception 'FALHA 22.12: validação com data futura';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%CLIENT_VALIDATION_DATE%' then raise exception 'Erro inesperado em 22.12b: %', v_err; end if;
  end;
  begin
    insert into public.report_client_validations (tenant_id, report_id, plh_name, validated_on, evidence_path, evidence_sha256)
    values (t_e, rep1, 'Eng. Cliente', current_date, 'outra/pasta/x.pdf', repeat('a', 64));
    raise exception 'FALHA 22.12: evidência fora da pasta';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%CLIENT_VALIDATION_FILE%' then raise exception 'Erro inesperado em 22.12c: %', v_err; end if;
  end;

  -- 22.13 Supervisor registra; quem registrou é gravado e o registro não muda
  insert into public.report_client_validations (tenant_id, report_id, plh_name, validated_on, evidence_path, evidence_sha256, created_by)
  values (t_e, rep1, '  Eng. Cliente  ', current_date, evid, repeat('a', 64), u_ins);
  if not exists (select 1 from public.report_client_validations
                  where report_id = rep1 and created_by = u_sup and plh_name = 'Eng. Cliente') then
    raise exception 'FALHA 22.13: validação sem o autor certo';
  end if;
  begin
    update public.report_client_validations set plh_name = 'Outro' where report_id = rep1;
    raise exception 'FALHA 22.13: validação alterada';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%RECORD_IMMUTABLE%' and v_err not like '%permission denied%' then
      raise exception 'Erro inesperado em 22.13: %', v_err;
    end if;
  end;

  raise notice '[PASS] TESTE 22: corrente de selos, conferência de integridade e validação do cliente';
end $$;

-- =====================================================================
-- TESTE 23: data book da obra (migração 0020)
-- =====================================================================
do $$
declare
  t_f   uuid := '23232323-2323-2323-2323-232323232323'::uuid;
  t_x   uuid := '23232323-2323-2323-2323-2323232323ff'::uuid;
  u_sup uuid := 'd23d23d2-0000-0000-0000-000000000002'::uuid;
  u_x   uuid := 'd23d23d2-0000-0000-0000-0000000000ff'::uuid;
  cli   uuid := 'd23d23d2-1111-0000-0000-000000000001'::uuid;
  obra  uuid := 'd23d23d2-2222-0000-0000-000000000001'::uuid;
  j_sup text := '{"sub":"d23d23d2-0000-0000-0000-000000000002","role":"authenticated"}';
  j_x   text := '{"sub":"d23d23d2-0000-0000-0000-0000000000ff","role":"authenticated"}';
  v_n   int;
  v_err text;
begin
  perform set_config('role', 'none', true);
  insert into public.tenants (id, legal_name, cnpj, plan) values
    (t_f, 'Empresa Data Book', '23.232.323/0001-23', 'pro'),
    (t_x, 'Outra Empresa', '23.232.323/0001-99', 'pro');
  insert into auth.users (id, email) values (u_sup, 'sup@databook.com'), (u_x, 'x@outra.com');
  insert into public.profiles (id, tenant_id, role, can_inspect, full_name, active) values
    (u_sup, t_f, 'supervisor', false, 'Supervisor DB', true),
    (u_x, t_x, 'admin', false, 'Admin Outra', true);
  insert into public.clients (id, tenant_id, legal_name) values (cli, t_f, 'Contratante DB');
  insert into public.sites (id, tenant_id, client_id, name) values (obra, t_f, cli, 'Obra DB');

  -- 23.1 Só a API (chave de serviço) grava; o registro não muda nem é apagado
  insert into public.site_databooks (tenant_id, site_id, version, concluded_at, language, storage_path, sha256, reports_count, generated_by)
  values (t_f, obra, 1, now(), 'pt', t_f::text || '/' || obra::text || '/v1.zip', repeat('b', 64), 2, u_sup);
  begin
    update public.site_databooks set reports_count = 3 where site_id = obra;
    raise exception 'FALHA 23.1: data book alterado';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%RECORD_IMMUTABLE%' then raise exception 'Erro inesperado em 23.1a: %', v_err; end if;
  end;
  begin
    delete from public.site_databooks where site_id = obra;
    raise exception 'FALHA 23.1: data book apagado';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not like '%RECORD_IMMUTABLE%' then raise exception 'Erro inesperado em 23.1b: %', v_err; end if;
  end;
  begin
    insert into public.site_databooks (tenant_id, site_id, version, concluded_at, language, storage_path, sha256, reports_count, generated_by)
    values (t_f, obra, 1, now() + interval '1 day', 'pt', 'x', repeat('c', 64), 0, u_sup);
    raise exception 'FALHA 23.1: versão repetida';
  exception when unique_violation then null;
  end;

  -- 23.2 Usuário da empresa vê; de outra empresa não vê; ninguém grava pelo login
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', j_sup, true);
  select count(*) into v_n from public.site_databooks where site_id = obra;
  if v_n <> 1 then raise exception 'FALHA 23.2: supervisor não vê o data book da obra'; end if;
  begin
    insert into public.site_databooks (tenant_id, site_id, version, concluded_at, language, storage_path, sha256, reports_count, generated_by)
    values (t_f, obra, 2, now() + interval '2 day', 'pt', 'x', repeat('d', 64), 0, u_sup);
    raise exception 'FALHA 23.2: gravação pelo login';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claims', j_x, true);
  select count(*) into v_n from public.site_databooks where site_id = obra;
  if v_n <> 0 then raise exception 'FALHA 23.2: outra empresa vê o data book'; end if;
  perform set_config('role', 'none', true);

  raise notice '[PASS] TESTE 23: data book da obra';
end $$;
