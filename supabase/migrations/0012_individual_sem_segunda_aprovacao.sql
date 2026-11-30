-- =====================================================================
-- Axos Relatórios | migração 0012: plano Individual sem 2ª aprovação
--
-- Achado no teste de 30/11/2026: toda empresa nasce com
-- require_second_reviewer = true (quem inspecionou não aprova o próprio
-- laudo). No plano Individual só existe 1 pessoa, então o laudo nunca
-- podia ser aprovado nem emitido.
--
-- Regra nova: empresa que entra no plano Individual (ao nascer ou ao
-- trocar de plano) fica sem a exigência. Nos outros planos nada muda.
-- A aprovação continua registrada no laudo (approved_by) e no audit_log.
--
-- Pode ser rodado de novo sem erro.
-- =====================================================================

create or replace function private.individual_sem_segunda_aprovacao()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.plan = 'individual'
     and (tg_op = 'INSERT' or old.plan is distinct from new.plan) then
    new.require_second_reviewer := false;
  end if;
  return new;
end;
$$;

drop trigger if exists tenants_individual_sem_segunda_aprovacao on public.tenants;
create trigger tenants_individual_sem_segunda_aprovacao
  before insert or update of plan on public.tenants
  for each row execute function private.individual_sem_segunda_aprovacao();

-- Empresas que já estão no plano Individual
update public.tenants
   set require_second_reviewer = false
 where plan = 'individual' and require_second_reviewer;
