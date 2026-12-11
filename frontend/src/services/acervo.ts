import { supabase } from '../lib/supabase'
import { API_BASE_URL } from '../config'
import { enviarArquivo, mensagemArquivo } from './cadastrosTecnicos'
import { t } from '../i18n'

// Portaria 62, Fases 3 a 5: pacotes, exportação do acervo, conferência de integridade
// e validação do cliente (PLH) registrada pela empresa de END.

export type Resposta = { ok: true; mensagem: string; concluido?: boolean } | { ok: false; mensagem: string }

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
  selo_faltando: t('falta um selo na corrente', 'a seal is missing in the chain', 'falta un sello en la cadena'),
  corrente_quebrada: 'corrente quebrada',
  selo_alterado: 'selo alterado',
  conteudo_alterado: t('conteúdo do laudo diferente do registrado na emissão', 'report content differs from what was recorded at issue', 'contenido del informe distinto del registrado en la emisión'),
  pdf_alterado: t('registro do PDF diferente do selo', 'PDF record differs from the seal', 'registro del PDF distinto del sello'),
  sem_selo: t('PDF oficial sem selo', 'official PDF without a seal', 'PDF oficial sin sello'),
  arquivo_pdf_alterado: t('arquivo do PDF oficial diferente do original', 'official PDF file differs from the original', 'archivo del PDF oficial distinto del original'),
  arquivo_pdf_ausente: t('arquivo do PDF oficial não encontrado', 'official PDF file not found', 'archivo del PDF oficial no encontrado'),
}

/** Baixa um arquivo gerado pela API (o nome vem do servidor). */
async function baixarDaApi(caminho: string, nomePadrao: string): Promise<Resposta> {
  if (!navigator.onLine) return { ok: false, mensagem: t('Sem internet. Conecte e tente de novo.', 'No internet. Connect and try again.', 'Sin internet. Conéctese e intente de nuevo.') }
  const { data: sessao } = await supabase.auth.getSession()
  const token = sessao.session?.access_token
  if (!token) return { ok: false, mensagem: t('Sua sessão expirou. Entre de novo.', 'Your session expired. Sign in again.', 'Su sesión venció. Ingrese de nuevo.') }
  try {
    const resposta = await fetch(`${API_BASE_URL}${caminho}`, { headers: { Authorization: `Bearer ${token}` } })
    if (!resposta.ok) {
      const corpo = await resposta.json().catch(() => ({}))
      return { ok: false, mensagem: String(corpo.detail ?? t('Não foi possível gerar o arquivo. Tente de novo.', 'Could not generate the file. Please try again.', 'No fue posible generar el archivo. Intente de nuevo.')) }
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
    return { ok: true, concluido: true, mensagem: `${t('Download concluído', 'Download complete', 'Descarga completada')}: ${nome}` }
  } catch {
    return { ok: false, mensagem: t('Sem conexão com o servidor. Tente de novo.', 'No connection to the server. Please try again.', 'Sin conexión con el servidor. Intente de nuevo.') }
  }
}

export const baixarPacoteDoLaudo = (id: string) => baixarDaApi(`/api/acervo/laudo/${id}/pacote`, 'pacote-auditoria.zip')
export const baixarPacoteDoFornecedor = () => baixarDaApi('/api/acervo/fornecedor', 'pacote-do-fornecedor.zip')
export const exportarAcervo = () => baixarDaApi('/api/acervo/exportar', 'acervo-axos.zip')

/** Confere agora os códigos, a corrente e os arquivos dos PDFs (administrador). */
export async function conferirAgora(): Promise<Resposta> {
  if (!navigator.onLine) return { ok: false, mensagem: t('Sem internet. Conecte e tente de novo.', 'No internet. Connect and try again.', 'Sin internet. Conéctese e intente de nuevo.') }
  const { data: sessao } = await supabase.auth.getSession()
  const token = sessao.session?.access_token
  if (!token) return { ok: false, mensagem: t('Sua sessão expirou. Entre de novo.', 'Your session expired. Sign in again.', 'Su sesión venció. Ingrese de nuevo.') }
  try {
    const resposta = await fetch(`${API_BASE_URL}/api/acervo/conferir`, { method: 'POST', headers: { Authorization: `Bearer ${token}` } })
    const corpo = await resposta.json().catch(() => ({}))
    if (!resposta.ok) return { ok: false, mensagem: String(corpo.detail ?? t('Não foi possível conferir agora. Tente de novo.', 'Could not check now. Please try again.', 'No fue posible verificar ahora. Intente de nuevo.')) }
    return corpo.ok
      ? { ok: true, mensagem: t('Conferência concluída: tudo confere.', 'Check completed: everything matches.', 'Verificación concluida: todo coincide.') }
      : { ok: false, mensagem: t('Conferência concluída com problemas. Veja a lista abaixo e fale com o suporte.', 'Check completed with problems. See the list below and contact support.', 'Verificación concluida con problemas. Vea la lista abajo y hable con soporte.') }
  } catch {
    return { ok: false, mensagem: t('Sem conexão com o servidor. Tente de novo.', 'No connection to the server. Please try again.', 'Sin conexión con el servidor. Intente de nuevo.') }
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
  if (nome.trim().length < 3) return { ok: false, mensagem: t('Escreva o nome do engenheiro do contratante.', 'Write the client engineer’s name.', 'Escriba el nombre del ingeniero del contratante.') }
  if (!data) return { ok: false, mensagem: t('Informe a data da validação.', 'Enter the validation date.', 'Informe la fecha de la validación.') }
  if (!arquivo) return { ok: false, mensagem: t('Anexe a evidência (o e-mail ou o documento do contratante, em PDF, JPG ou PNG).', 'Attach the evidence (the client’s email or document, as PDF, JPG or PNG).', 'Adjunte la evidencia (el correo o el documento del contratante, en PDF, JPG o PNG).') }
  if (!navigator.onLine) return { ok: false, mensagem: t('Sem internet. Conecte e tente de novo.', 'No internet. Connect and try again.', 'Sin internet. Conéctese e intente de nuevo.') }
  try {
    const enviado = await enviarArquivo(tenantId, 'validacoes', arquivo)
    const { error } = await supabase.from('report_client_validations').insert({
      tenant_id: tenantId, report_id: reportId, plh_name: nome.trim(), validated_on: data,
      evidence_path: enviado.file_path, evidence_sha256: enviado.file_sha256,
    })
    if (error) throw error
    return { ok: true, mensagem: t('Validação do contratante registrada.', 'Client validation recorded.', 'Validación del contratante registrada.') }
  } catch (err) {
    const m = (err as { message?: string })?.message ?? ''
    if (m.includes('CLIENT_VALIDATION_DATE')) return { ok: false, mensagem: t('A data da validação fica entre a emissão do laudo e hoje.', 'The validation date must be between the report issue date and today.', 'La fecha de la validación queda entre la emisión del informe y hoy.') }
    if (m.includes('CLIENT_VALIDATION_NOT_ISSUED')) return { ok: false, mensagem: t('Só laudo emitido recebe a validação do contratante.', 'Only an issued report can receive client validation.', 'Solo un informe emitido recibe la validación del contratante.') }
    if (m.includes('row-level security')) return { ok: false, mensagem: t('Só o supervisor e o administrador registram a validação.', 'Only the supervisor and administrator record the validation.', 'Solo el supervisor y el administrador registran la validación.') }
    return { ok: false, mensagem: mensagemArquivo(err) ?? t('Não foi possível registrar a validação. Tente de novo.', 'Could not record the validation. Please try again.', 'No fue posible registrar la validación. Intente de nuevo.') }
  }
}

// Data book da obra (migração 0020): prévia a pedido; o oficial é gerado no encerramento e guardado.
export interface VersaoDataBook {
  version: number
  concluded_at: string
  language: 'pt' | 'en' | 'es'
  sha256: string
  reports_count: number
  generated_at: string
}

export const baixarPreviaDataBook = (siteId: string, idioma: string) =>
  baixarDaApi(`/api/acervo/obra/${siteId}/databook/previa?idioma=${idioma}`, 'data-book-previa.zip')
export const baixarDataBook = (siteId: string, versao: number) =>
  baixarDaApi(`/api/acervo/obra/${siteId}/databook/${versao}`, `data-book-v${versao}.zip`)

export async function versoesDataBook(siteId: string): Promise<VersaoDataBook[]> {
  const { data, error } = await supabase.from('site_databooks')
    .select('version, concluded_at, language, sha256, reports_count, generated_at')
    .eq('site_id', siteId).order('version', { ascending: false })
  if (error) throw error
  return (data ?? []) as VersaoDataBook[]
}

/** Gera e guarda o data book oficial da obra concluída (repetir devolve o já guardado). */
export async function gerarDataBookOficial(siteId: string, idioma: string): Promise<Resposta> {
  if (!navigator.onLine) return { ok: false, mensagem: t('Sem internet. Conecte e tente de novo.', 'No internet. Connect and try again.', 'Sin internet. Conéctese e intente de nuevo.') }
  const { data: sessao } = await supabase.auth.getSession()
  const token = sessao.session?.access_token
  if (!token) return { ok: false, mensagem: t('Sua sessão expirou. Entre de novo.', 'Your session expired. Sign in again.', 'Su sesión venció. Ingrese de nuevo.') }
  try {
    const resposta = await fetch(`${API_BASE_URL}/api/acervo/obra/${siteId}/databook?idioma=${idioma}`, { method: 'POST', headers: { Authorization: `Bearer ${token}` } })
    const corpo = await resposta.json().catch(() => ({}))
    if (!resposta.ok) return { ok: false, mensagem: String(corpo.detail ?? t('Não foi possível gerar o data book. Tente de novo.', 'Could not generate the data book. Please try again.', 'No fue posible generar el data book. Intente de nuevo.')) }
    return { ok: true, mensagem: t(`Data book oficial guardado (versão ${corpo.version}).`, `Official data book stored (version ${corpo.version}).`, `Data book oficial guardado (versión ${corpo.version}).`) }
  } catch {
    return { ok: false, mensagem: t('Sem conexão com o servidor. Tente de novo.', 'No connection to the server. Please try again.', 'Sin conexión con el servidor. Intente de nuevo.') }
  }
}
