-- =====================================================================
-- Axos Relatórios | migração 0020: data book da obra
--
-- Ao concluir a obra, a API gera o data book oficial (capa, índice e os
-- PDFs oficiais dos laudos emitidos) e guarda aqui o registro: versão,
-- código SHA-256 do arquivo, idioma, quem gerou e quando. O registro não
-- muda nem é apagado. Reativar e concluir de novo gera a versão seguinte.
-- A prévia, gerada a pedido antes do encerramento, não é guardada.
-- Roda depois da 0019.
-- =====================================================================

create table if not exists public.site_databooks (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references public.tenants (id) on delete restrict,
  site_id       uuid not null,
  version       int not null check (version > 0),
  concluded_at  timestamptz not null,           -- encerramento que este data book documenta
  language      text not null check (language in ('pt', 'en', 'es')),
  storage_path  text not null,                  -- databooks/{tenant_id}/{site_id}/v{versão}.zip
  sha256        text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  reports_count int not null check (reports_count >= 0),
  generated_by  uuid not null,
  generated_at  timestamptz not null default now(),
  unique (site_id, version),
  unique (site_id, concluded_at),
  foreign key (site_id, tenant_id) references public.sites (id, tenant_id)
);
create index if not exists site_databooks_tenant_idx on public.site_databooks (tenant_id, site_id);

alter table public.site_databooks enable row level security;
drop policy if exists site_databooks_select on public.site_databooks;
create policy site_databooks_select on public.site_databooks for select to authenticated
  using (tenant_id = (select private.my_tenant_id()));
-- Sem política de inserção: só a API grava, depois de conferir a obra concluída
revoke all on public.site_databooks from anon;
revoke insert, update, delete, truncate on public.site_databooks from authenticated;

drop trigger if exists site_databooks_imutavel on public.site_databooks;
create trigger site_databooks_imutavel before update or delete on public.site_databooks
  for each row execute function private.registro_imutavel();
drop trigger if exists site_databooks_audit on public.site_databooks;
create trigger site_databooks_audit after insert on public.site_databooks
  for each row execute function private.audit_row();

-- Pasta privada: sem política para usuários; o download passa pela API
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('databooks', 'databooks', false, 209715200, array['application/zip'])
on conflict (id) do nothing;
