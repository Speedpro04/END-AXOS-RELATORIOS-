import { supabase } from '../lib/supabase'
import { db } from './dbDexie'
import type { Site } from '../types/os'

// Finalização de Obra em duas etapas (migração 0018). Precisa de internet:
// cada passo é conferido e registrado pelo servidor.

export type CamposFinalizacao = Pick<Site,
  'situation' | 'finalization_requested_by' | 'finalization_requested_at' | 'finalization_reason' | 'concluded_by' | 'concluded_at'>

export interface EventoFinalizacao {
  id: string
  event: 'pedido' | 'pedido_desfeito' | 'confirmada' | 'reativada'
  reason: string | null
  created_by: string
  created_at: string
}

export interface LaudoEmAndamento {
  report_id: string
  report_number: string | null
  revision: number
  equipment_tag: string | null
  status: string
}

export interface EstadoFinalizacao {
  obra: CamposFinalizacao
  eventos: EventoFinalizacao[]
  laudos: LaudoEmAndamento[]
  pessoas: Record<string, { nome: string; papel: string; ativo: boolean }>
}

const CAMPOS = 'situation, finalization_requested_by, finalization_requested_at, finalization_reason, concluded_by, concluded_at'

const MENSAGENS: Record<string, string> = {
  SITE_FINALIZATION_FORBIDDEN: 'Só supervisor ou administrador pede ou desfaz a finalização da obra.',
  SITE_FINALIZATION_ADMIN_ONLY: 'Só o administrador confirma a finalização ou reativa uma obra concluída.',
  SITE_FINALIZATION_ALREADY_REQUESTED: 'A finalização desta obra já foi pedida.',
  SITE_FINALIZATION_NOT_REQUESTED: 'Primeiro é preciso pedir a finalização (etapa 1).',
  SITE_FINALIZATION_SAME_PERSON: 'Quem pediu a finalização não pode confirmar. Outro administrador confirma.',
  SITE_HAS_OPEN_REPORTS: 'Há laudo em rascunho, em revisão ou aguardando emissão nesta obra. Termine ou apague esses laudos antes.',
  SITE_REASON_REQUIRED: 'Escreva o motivo com pelo menos 10 letras.',
  SITE_NOT_ACTIVE: 'A obra não está ativa.',
  SITE_NOT_CONCLUDED: 'A obra não está concluída.',
  SITE_NOT_FOUND: 'Obra não encontrada. Ela pode ainda não ter subido para o servidor: confira a conexão.',
}

export function mensagemFinalizacao(err: unknown): string {
  const texto = String((err as { message?: string })?.message ?? err ?? '')
  const codigo = Object.keys(MENSAGENS).find((c) => texto.includes(c))
  if (codigo) return MENSAGENS[codigo]
  if (/fetch|network|Failed/i.test(texto)) return 'Sem internet. A finalização da obra precisa de conexão.'
  return 'Não foi possível concluir a ação. Tente novamente.'
}

/** Estado atual no servidor; também atualiza a cópia da obra neste aparelho. */
export async function estadoDaFinalizacao(siteId: string): Promise<EstadoFinalizacao> {
  const [obra, eventos, laudos, perfis] = await Promise.all([
    supabase.from('sites').select(CAMPOS).eq('id', siteId).maybeSingle(),
    supabase.from('site_finalization_events').select('id, event, reason, created_by, created_at')
      .eq('site_id', siteId).order('created_at', { ascending: false }).limit(10),
    supabase.rpc('laudos_em_andamento_da_obra', { p_site: siteId }),
    supabase.from('profiles').select('id, full_name, role, active'),
  ])
  for (const r of [obra, eventos, laudos, perfis]) if (r.error) throw r.error
  if (!obra.data) throw new Error('SITE_NOT_FOUND')
  await db.sites.update(siteId, obra.data as CamposFinalizacao).catch(() => undefined)
  const pessoas: EstadoFinalizacao['pessoas'] = {}
  for (const p of (perfis.data ?? []) as { id: string; full_name: string; role: string; active: boolean }[]) {
    pessoas[p.id] = { nome: p.full_name, papel: p.role, ativo: p.active }
  }
  return {
    obra: obra.data as CamposFinalizacao,
    eventos: (eventos.data ?? []) as EventoFinalizacao[],
    laudos: (laudos.data ?? []) as LaudoEmAndamento[],
    pessoas,
  }
}

async function chamar(funcao: string, args: Record<string, unknown>) {
  const { error } = await supabase.rpc(funcao, args)
  if (error) throw error
}

export const pedirFinalizacao = (siteId: string, motivo: string) => chamar('pedir_finalizacao_obra', { p_site: siteId, p_motivo: motivo })
export const desfazerPedido = (siteId: string) => chamar('desfazer_pedido_finalizacao', { p_site: siteId })
export const confirmarFinalizacao = (siteId: string) => chamar('confirmar_finalizacao_obra', { p_site: siteId })
export const reativarObra = (siteId: string, motivo: string) => chamar('reativar_obra', { p_site: siteId, p_motivo: motivo })
