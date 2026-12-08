-- =====================================================================
-- Axos Relatórios | migração 0013: situação "cancelado" do laudo
--
-- Fase 1 da preparação para o que a Portaria Inmetro 62/2026 faz os
-- clientes cobrarem (docs/conformidade/portaria-62-plano.md).
-- Laudo emitido por engano é CANCELADO, nunca apagado: o PDF original
-- fica guardado e o motivo fica registrado (regras na migração 0014).
--
-- Fica sozinha neste arquivo porque o Postgres não deixa usar um valor
-- novo de enum na mesma transação em que ele foi criado.
-- Pode ser rodada de novo sem erro.
-- =====================================================================

alter type public.report_status add value if not exists 'cancelled';
