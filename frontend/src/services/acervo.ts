import { supabase } from '../lib/supabase'
import { API_BASE_URL } from '../config'
import { enviarArquivo, mensagemArquivo } from './cadastrosTecnicos'

// Portaria 62, Fases 3 a 5: pacotes, exportação do acervo, conferência de integridade
// e validação do cliente (PLH) registrada pela empresa de END.

export type Resposta = { ok: true; mensagem: string } | { ok: false; mensagem: string }

export interface Conferencia {
  id: string
  origin: 'diaria' | 'manual'
  seals_checked: number
  files_checked: number | null
  problems: Array<{ seq?: number | null; report_id?: string; problema: string }>
  ok: boolean
  created_at: string
}

export interface ValidacaoCliente {
  id: string
  report_id: string
  plh_name: string
  validated_on: string
  evidence_path: string
  created_at: string
}

export const PROBLEMAS: Record<string, string> = {
  selo_faltando: 'falta um selo na corrente',
  corrente_quebrada: 'corrente quebrada',
  selo_alterado: 'selo alterado',
  conteudo_alterado: 'conteúdo do laudo diferente do registrado na emissão',
  pdf_alterado: 'registro do PDF diferente do selo',
  sem_selo: 'PDF oficial sem selo',
  arquivo_pdf_alterado: 'arquivo do PDF oficial diferente do original',
  arquivo_pdf_ausente: 'arquivo do PDF oficial não encontrado',
}

/** Baixa um arquivo gerado pela API (o nome vem do servidor). */
async function baixarDaApi(caminho: string, nomePadrao: string): Promise<Resposta> {
  if (!navigator.onLine) return { ok: false, mensagem: 'Sem internet. Conecte e tente de novo.' }
  const { data: sessao } = await supabase.auth.getSession()
  const token = sessao.session?.access_token
  if (!token) return { ok: false, mensagem: 'Sua sessão expirou. Entre de novo.' }
  try {
    const resposta = await fetch(`${API_BASE_URL}${caminho}`, { headers: { Authorization: `Bearer ${token}` } })
    if (!resposta.ok) {
      const corpo = await resposta.json().catch(() => ({}))
      return { ok: false, mensagem: String(corpo.detail ?? 'Não foi possível gerar o arquivo. Tente de novo.') }
    }
    const nome = /filename="?([^";]+)"?/.exec(resposta.headers.get('Content-Disposition') ?? '')?.[1] ?? nomePadrao
    const url = URL.createObjectURL(await resposta.blob())
    const link = document.createElement('a')
    link.href = url
    link.download = nome
    document.body.appendChild(link)
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
    return { ok: true, mensagem: `Arquivo baixado: ${nome}.` }
  } catch {
    return { ok: false, mensagem: 'Sem conexão com o servidor. Tente de novo.' }
  }
}

export const baixarPacoteDoLaudo = (id: string) => baixarDaApi(`/api/acervo/laudo/${id}/pacote`, 'pacote-auditoria.zip')
export const baixarPacoteDoFornecedor = () => baixarDaApi('/api/acervo/fornecedor', 'pacote-do-fornecedor.zip')
export const exportarAcervo = () => baixarDaApi('/api/acervo/exportar', 'acervo-axos.zip')

/** Confere agora os códigos, a corrente e os arquivos dos PDFs (administrador). */
export async function conferirAgora(): Promise<Resposta> {
  if (!navigator.onLine) return { ok: false, mensagem: 'Sem internet. Conecte e tente de novo.' }
  const { data: sessao } = await supabase.auth.getSession()
  const token = sessao.session?.access_token
  if (!token) return { ok: false, mensagem: 'Sua sessão expirou. Entre de novo.' }
  try {
    const resposta = await fetch(`${API_BASE_URL}/api/acervo/conferir`, { method: 'POST', headers: { Authorization: `Bearer ${token}` } })
    const corpo = await resposta.json().catch(() => ({}))
    if (!resposta.ok) return { ok: false, mensagem: String(corpo.detail ?? 'Não foi possível conferir agora. Tente de novo.') }
    return corpo.ok
      ? { ok: true, mensagem: 'Conferência concluída: tudo confere.' }
      : { ok: false, mensagem: 'Conferência concluída com problemas. Veja a lista abaixo e fale com o suporte.' }
  } catch {
    return { ok: false, mensagem: 'Sem conexão com o servidor. Tente de novo.' }
  }
}

export async function ultimasConferencias(): Promise<Conferencia[]> {
  const { data, error } = await supabase.from('integrity_checks')
    .select('id, origin, seals_checked, files_checked, problems, ok, created_at')
    .order('created_at', { ascending: false }).limit(10)
  if (error) throw error
  return (data ?? []) as Conferencia[]
}

export async function validacoesDoLaudo(reportIds: string[]): Promise<ValidacaoCliente[]> {
  if (reportIds.length === 0) return []
  const { data, error } = await supabase.from('report_client_validations')
    .select('id, report_id, plh_name, validated_on, evidence_path, created_at')
    .in('report_id', reportIds).order('created_at')
  if (error) throw error
  return (data ?? []) as ValidacaoCliente[]
}

export async function registrarValidacao(tenantId: string, reportId: string, nome: string, data: string, arquivo: File | null): Promise<Resposta> {
  if (nome.trim().length < 3) return { ok: false, mensagem: 'Escreva o nome do engenheiro do cliente.' }
  if (!data) return { ok: false, mensagem: 'Informe a data da validação.' }
  if (!arquivo) return { ok: false, mensagem: 'Anexe a evidência (o e-mail ou o documento do cliente, em PDF, JPG ou PNG).' }
  if (!navigator.onLine) return { ok: false, mensagem: 'Sem internet. Conecte e tente de novo.' }
  try {
    const enviado = await enviarArquivo(tenantId, 'validacoes', arquivo)
    const { error } = await supabase.from('report_client_validations').insert({
      tenant_id: tenantId, report_id: reportId, plh_name: nome.trim(), validated_on: data,
      evidence_path: enviado.file_path, evidence_sha256: enviado.file_sha256,
    })
    if (error) throw error
    return { ok: true, mensagem: 'Validação do cliente registrada.' }
  } catch (err) {
    const m = (err as { message?: string })?.message ?? ''
    if (m.includes('CLIENT_VALIDATION_DATE')) return { ok: false, mensagem: 'A data da validação fica entre a emissão do laudo e hoje.' }
    if (m.includes('CLIENT_VALIDATION_NOT_ISSUED')) return { ok: false, mensagem: 'Só laudo emitido recebe a validação do cliente.' }
    if (m.includes('row-level security')) return { ok: false, mensagem: 'Só o supervisor e o administrador registram a validação.' }
    return { ok: false, mensagem: mensagemArquivo(err) ?? 'Não foi possível registrar a validação. Tente de novo.' }
  }
}
