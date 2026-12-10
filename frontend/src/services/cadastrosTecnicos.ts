// Cadastros técnicos da empresa (Portaria Inmetro 62/2026, Fase 2a):
// aparelhos com histórico de calibrações, procedimentos com revisão e
// exame de vista anual dos inspetores. Registro de evidência não é alterado
// nem apagado: o banco recusa (migração 0015).
import { supabase } from '../lib/supabase'
import { arquivoJaExiste, calcularSha256 } from './anexos'
import { db } from './dbDexie'
import type { ENDMethod } from '../types/inspection'
import { LOCALE, t } from '../i18n'

const BUCKET = 'documentos-empresa'

export type SituacaoAparelho = 'em_uso' | 'em_calibracao' | 'nao_confiavel' | 'fora_de_uso'

export const NOME_SITUACAO: Record<SituacaoAparelho, string> = {
  em_uso: t('Em uso', 'In use', 'En uso'),
  em_calibracao: t('Em calibração', 'Under calibration', 'En calibración'),
  nao_confiavel: t('Não confiável', 'Unreliable', 'No confiable'),
  fora_de_uso: t('Fora de uso', 'Out of use', 'Fuera de uso'),
}

export interface Aparelho {
  id: string
  name: string
  kind: string | null
  patrimonio: string | null
  manufacturer: string | null
  model: string | null
  serial_number: string | null
  methods: ENDMethod[]
  situacao: SituacaoAparelho
  calibration_valid_until: string | null
  calibration_certificate: string | null
}

export interface Calibracao {
  id: string
  instrument_id: string
  laboratorio: string
  certificate_number: string
  calibrated_on: string
  valid_until: string
  file_path: string | null
  created_at: string
}

export interface Procedimento {
  id: string
  code: string
  title: string
  method: ENDMethod
  revision: string
  file_path: string | null
  active: boolean
  previous_id: string | null
  created_at: string
}

export interface ExameVista {
  id: string
  user_id: string
  exam_date: string
  valid_until: string
  attested_by: string
}

const COLUNAS_APARELHO = 'id, name, kind, patrimonio, manufacturer, model, serial_number, methods, situacao, calibration_valid_until, calibration_certificate'

/** Texto do erro do banco em português simples. */
export function mensagemCadastro(err: unknown, padrao: string): string {
  const e = err as { message?: string; code?: string }
  const m = e?.message ?? ''
  if (e?.code === '23505') return t('Já existe um cadastro com esses dados (patrimônio, ou código e revisão).', 'A record with this data already exists (asset number, or code and revision).', 'Ya existe un registro con esos datos (número de activo, o código y revisión).')
  if (e?.code === '23503') return t('Este registro já foi usado e fica guardado no histórico.', 'This record was already used and is kept in the history.', 'Este registro ya fue usado y queda guardado en el historial.')
  if (m.includes('RECORD_IMMUTABLE')) return t('Este registro é evidência e não pode ser alterado nem apagado. Cadastre um novo.', 'This record is evidence and cannot be changed or deleted. Register a new one.', 'Este registro es evidencia y no puede modificarse ni borrarse. Registre uno nuevo.')
  if (m.includes('CALIBRATION_FROM_HISTORY')) return t('A calibração muda só cadastrando uma nova calibração.', 'A calibration only changes by registering a new calibration.', 'La calibración solo cambia registrando una nueva calibración.')
  if (m.includes('PROCEDURE_PREVIOUS_INVALID')) return t('A revisão nova precisa ter o mesmo código e o mesmo método da anterior.', 'The new revision must have the same code and method as the previous one.', 'La nueva revisión debe tener el mismo código y el mismo método que la anterior.')
  if (m.includes('QUALIFICATION_RENEWAL_INVALID')) return t('A renovação precisa ser da mesma pessoa e do mesmo método.', 'The renewal must be for the same person and method.', 'La renovación debe ser de la misma persona y del mismo método.')
  if (m.includes('VISION_EXAM_FUTURE')) return t('A data do exame não pode ser futura.', 'The exam date cannot be in the future.', 'La fecha del examen no puede ser futura.')
  if (m.includes('IMPACT_ANALYSIS_REQUIRED')) return t('Para marcar como não confiável, use "Marcar como não confiável" e preencha a análise de impacto.', 'To mark as unreliable, use "Mark as unreliable" and fill in the impact analysis.', 'Para marcar como no confiable, use "Marcar como no confiable" y complete el análisis de impacto.')
  if (m.includes('IMPACT_ANALYSIS_PENDING')) return t('Ainda há laudo da análise de impacto sem decisão. Decida todos antes de mudar a situação do aparelho.', 'There are still reports in the impact analysis without a decision. Decide all of them before changing the instrument status.', 'Todavía hay informes del análisis de impacto sin decisión. Decida todos antes de cambiar la situación del equipo.')
  if (m.includes('IMPACT_ANALYSIS_OPEN')) return t('Este aparelho já está marcado como não confiável.', 'This instrument is already marked as unreliable.', 'Este equipo ya está marcado como no confiable.')
  if (m.includes('IMPACT_PERIOD_INVALID')) return t('O período não pode terminar depois de hoje.', 'The period cannot end after today.', 'El período no puede terminar después de hoy.')
  if (m.includes('IMPACT_REPORT_INVALID')) return t('Este laudo já tem decisão ou não está mais na análise. Atualize a tela.', 'This report already has a decision or is no longer in the analysis. Refresh the screen.', 'Este informe ya tiene decisión o ya no está en el análisis. Actualice la pantalla.')
  if (m.includes('REVISION_ALREADY_OPEN')) return t('Este laudo já tem uma revisão em andamento. Conclua a revisão e registre a decisão depois.', 'This report already has a revision in progress. Finish the revision and record the decision afterwards.', 'Este informe ya tiene una revisión en curso. Concluya la revisión y registre la decisión después.')
  if (e?.code === '23514') return t('Escreva pelo menos 10 letras no motivo ou na justificativa, e confira as datas.', 'Write at least 10 letters in the reason or justification, and check the dates.', 'Escriba al menos 10 letras en el motivo o la justificación, y revise las fechas.')
  if (m.includes('row-level security')) return t('Só o administrador e o supervisor fazem este cadastro.', 'Only the administrator and supervisor can register this.', 'Solo el administrador y el supervisor hacen este registro.')
  return padrao
}

// ── Arquivos (PDF ou imagem do certificado de calibração e do procedimento) ──

const TIPOS_ARQUIVO: Record<string, string> = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png' }
export const ACEITA_ARQUIVO = Object.keys(TIPOS_ARQUIVO).join(',')
const LIMITE_ARQUIVO = 15 * 1024 * 1024

/** Envia o arquivo com o SHA-256 no nome: nunca sobrescreve outro. */
export async function enviarArquivo(tenantId: string, pasta: 'calibracoes' | 'procedimentos' | 'validacoes', arquivo: File) {
  const extensao = TIPOS_ARQUIVO[arquivo.type]
  if (!extensao) throw new Error('ARQUIVO_TIPO')
  if (arquivo.size > LIMITE_ARQUIVO) throw new Error('ARQUIVO_GRANDE')
  const sha = await calcularSha256(await arquivo.arrayBuffer())
  const caminho = `${tenantId}/${pasta}/${sha}.${extensao}`
  const { error } = await supabase.storage.from(BUCKET).upload(caminho, arquivo, { contentType: arquivo.type, upsert: false })
  if (error && !arquivoJaExiste(error)) throw error
  return { file_path: caminho, file_sha256: sha }
}

export function mensagemArquivo(err: unknown): string | null {
  const m = (err as { message?: string })?.message
  if (m === 'ARQUIVO_TIPO') return t('Envie o arquivo em PDF, JPG ou PNG.', 'Upload the file as PDF, JPG or PNG.', 'Envíe el archivo en PDF, JPG o PNG.')
  if (m === 'ARQUIVO_GRANDE') return t('O arquivo passa de 15 MB.', 'The file exceeds 15 MB.', 'El archivo supera los 15 MB.')
  return null
}

/** Abre o arquivo guardado numa aba nova (link temporário). */
export async function abrirArquivo(caminho: string): Promise<void> {
  const aba = window.open('', '_blank')
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(caminho, 300)
  if (error || !data?.signedUrl) {
    aba?.close()
    throw error ?? new Error('ARQUIVO_INDISPONIVEL')
  }
  if (aba) aba.location.href = data.signedUrl
  else window.location.assign(data.signedUrl)
}

// ── Aparelhos ──

export async function listarAparelhos(): Promise<Aparelho[]> {
  const { data, error } = await supabase.from('instruments').select(COLUNAS_APARELHO).order('name')
  if (error) throw error
  return (data ?? []) as Aparelho[]
}

export async function cadastrarAparelho(tenantId: string, a: Omit<Aparelho, 'id' | 'situacao' | 'calibration_valid_until' | 'calibration_certificate'>): Promise<void> {
  const { error } = await supabase.from('instruments').insert({ ...a, tenant_id: tenantId })
  if (error) throw error
}

export async function alterarSituacao(id: string, situacao: SituacaoAparelho): Promise<void> {
  const { error } = await supabase.from('instruments').update({ situacao }).eq('id', id)
  if (error) throw error
}

export async function listarCalibracoes(instrumentId: string): Promise<Calibracao[]> {
  const { data, error } = await supabase.from('instrument_calibrations')
    .select('id, instrument_id, laboratorio, certificate_number, calibrated_on, valid_until, file_path, created_at')
    .eq('instrument_id', instrumentId)
    .order('calibrated_on', { ascending: false })
  if (error) throw error
  return (data ?? []) as Calibracao[]
}

export async function cadastrarCalibracao(
  tenantId: string,
  c: Pick<Calibracao, 'instrument_id' | 'laboratorio' | 'certificate_number' | 'calibrated_on' | 'valid_until'>,
  arquivo: File | null,
): Promise<void> {
  const anexo = arquivo ? await enviarArquivo(tenantId, 'calibracoes', arquivo) : {}
  const { error } = await supabase.from('instrument_calibrations').insert({ ...c, ...anexo, tenant_id: tenantId })
  if (error) throw error
}

// ── Procedimentos ──

export async function listarProcedimentos(): Promise<Procedimento[]> {
  const { data, error } = await supabase.from('procedures')
    .select('id, code, title, method, revision, file_path, active, previous_id, created_at')
    .order('code').order('created_at', { ascending: false })
  if (error) throw error
  return (data ?? []) as Procedimento[]
}

export async function cadastrarProcedimento(
  tenantId: string,
  p: Pick<Procedimento, 'code' | 'title' | 'method' | 'revision' | 'previous_id'>,
  arquivo: File | null,
): Promise<void> {
  const anexo = arquivo ? await enviarArquivo(tenantId, 'procedimentos', arquivo) : {}
  const { error } = await supabase.from('procedures').insert({ ...p, ...anexo, tenant_id: tenantId })
  if (error) throw error
}

export async function ativarProcedimento(id: string, ativo: boolean): Promise<void> {
  const { error } = await supabase.from('procedures').update({ active: ativo }).eq('id', id)
  if (error) throw error
}

/** Só sai se nunca foi usado em laudo (o banco recusa se já foi). */
export async function removerProcedimento(id: string): Promise<void> {
  const { error } = await supabase.from('procedures').delete().eq('id', id)
  if (error) throw error
}

// ── Exame de vista (dado de saúde: só data, validade e quem atestou) ──

export async function examesDeVista(): Promise<ExameVista[]> {
  const { data, error } = await supabase.from('vision_exams')
    .select('id, user_id, exam_date, valid_until, attested_by')
    .order('exam_date', { ascending: false })
  if (error) throw error
  return (data ?? []) as ExameVista[]
}

export async function cadastrarExameVista(tenantId: string, e: Pick<ExameVista, 'user_id' | 'exam_date' | 'attested_by'>): Promise<void> {
  const { error } = await supabase.from('vision_exams').insert({ ...e, tenant_id: tenantId })
  if (error) throw error
}

// ── Para o laudo (sem internet, usa a cópia guardada no aparelho) ──

export interface CadastrosDoLaudo {
  aparelhos: Aparelho[]
  calibracoes: Calibracao[]
  procedimentos: Procedimento[]
  examesDeVista: ExameVista[]
}

/** Métodos que dispensam aparelho no laudo (o banco segue a mesma lista). */
export const METODOS_SEM_APARELHO: ENDMethod[] = ['VT', 'PT', 'LT', 'LT_VACUO']

/** Aparelhos, calibrações, procedimentos e os exames de vista do próprio usuário. */
export async function cadastrosParaLaudo(tenantId: string, userId: string): Promise<CadastrosDoLaudo> {
  try {
    const [aparelhos, calibracoes, procedimentos, exames] = await Promise.all([
      supabase.from('instruments').select(COLUNAS_APARELHO).order('name'),
      supabase.from('instrument_calibrations')
        .select('id, instrument_id, laboratorio, certificate_number, calibrated_on, valid_until, file_path, created_at'),
      supabase.from('procedures')
        .select('id, code, title, method, revision, file_path, active, previous_id, created_at').order('code'),
      supabase.from('vision_exams').select('id, user_id, exam_date, valid_until, attested_by').eq('user_id', userId),
    ])
    const erro = aparelhos.error ?? calibracoes.error ?? procedimentos.error ?? exames.error
    if (erro) throw erro
    const dados: CadastrosDoLaudo = {
      aparelhos: (aparelhos.data ?? []) as Aparelho[],
      calibracoes: (calibracoes.data ?? []) as Calibracao[],
      procedimentos: (procedimentos.data ?? []) as Procedimento[],
      examesDeVista: (exames.data ?? []) as ExameVista[],
    }
    const comEmpresa = <T,>(lista: T[]) => lista.map((x) => ({ ...x, tenantId }))
    await db.transaction('rw', [db.instruments, db.calibrations, db.procedures, db.visionExams], async () => {
      await Promise.all([db.instruments.clear(), db.calibrations.clear(), db.procedures.clear(), db.visionExams.clear()])
      await db.instruments.bulkPut(comEmpresa(dados.aparelhos))
      await db.calibrations.bulkPut(comEmpresa(dados.calibracoes))
      await db.procedures.bulkPut(comEmpresa(dados.procedimentos))
      await db.visionExams.bulkPut(comEmpresa(dados.examesDeVista))
    })
    return dados
  } catch {
    const [aparelhos, calibracoes, procedimentos, examesDeVista] = await Promise.all([
      db.instruments.where('tenantId').equals(tenantId).toArray(),
      db.calibrations.where('tenantId').equals(tenantId).toArray(),
      db.procedures.where('tenantId').equals(tenantId).toArray(),
      db.visionExams.where('user_id').equals(userId).toArray(),
    ])
    return {
      aparelhos: (aparelhos as Aparelho[]).sort((a, b) => a.name.localeCompare(b.name)),
      calibracoes: calibracoes as Calibracao[],
      procedimentos: procedimentos as Procedimento[],
      examesDeVista: (examesDeVista as Array<ExameVista & { tenantId: string }>).filter((e) => e.tenantId === tenantId),
    }
  }
}

/** Calibração que vale na data do ensaio (a mais recente feita até essa data). */
export function calibracaoNaData(calibracoes: Calibracao[], aparelhoId: string, data: string): Calibracao | null {
  return calibracoes
    .filter((c) => c.instrument_id === aparelhoId && c.calibrated_on <= data && c.valid_until >= data)
    .sort((a, b) => b.calibrated_on.localeCompare(a.calibrated_on))[0] ?? null
}

/** Exame de vista que vale na data do ensaio. */
export const exameNaData = (exames: ExameVista[], data: string) =>
  exames.find((e) => e.exam_date <= data && e.valid_until >= data) ?? null

/** Laudos em que o aparelho foi usado (para a análise de impacto). */
export async function laudosDoAparelho(instrumentId: string): Promise<Array<{ id: string; report_number: string | null; equipment_tag: string | null; inspection_date: string | null; status: string; revision: number }>> {
  const { data, error } = await supabase.from('report_instruments')
    .select('reports(id, report_number, equipment_tag, inspection_date, status, revision)')
    .eq('instrument_id', instrumentId)
  if (error) throw error
  return ((data ?? []) as unknown as Array<{ reports: any }>)
    .map((r) => r.reports).filter(Boolean)
    .sort((a, b) => (b.inspection_date ?? '').localeCompare(a.inspection_date ?? ''))
}

// ── Aparelho não confiável: análise de impacto (migração 0017) ──

export interface AnaliseImpacto {
  id: string
  instrument_id: string
  reason: string
  period_start: string
  period_end: string
  created_at: string
}

export interface LaudoDaAnalise {
  report_id: string
  report_number: string | null
  revision: number
  equipment_tag: string | null
  inspection_date: string
  decision: 'sem_impacto' | 'revisar' | null
  justification: string | null
  revision_id: string | null
}

export async function analisesDoAparelho(instrumentId: string): Promise<AnaliseImpacto[]> {
  const { data, error } = await supabase.from('instrument_impact_analyses')
    .select('id, instrument_id, reason, period_start, period_end, created_at')
    .eq('instrument_id', instrumentId)
    .order('created_at', { ascending: false })
  if (error) throw error
  return (data ?? []) as AnaliseImpacto[]
}

/** Abre a análise; o banco marca o aparelho como não confiável. */
export async function abrirAnalise(tenantId: string, a: Pick<AnaliseImpacto, 'instrument_id' | 'reason' | 'period_start' | 'period_end'>): Promise<void> {
  const { error } = await supabase.from('instrument_impact_analyses').insert({ ...a, tenant_id: tenantId })
  if (error) throw error
}

export async function laudosDaAnalise(analysisId: string): Promise<LaudoDaAnalise[]> {
  const { data, error } = await supabase.rpc('laudos_da_analise', { p_analysis: analysisId })
  if (error) throw error
  return (data ?? []) as LaudoDaAnalise[]
}

/** "Revisar" abre no banco a revisão do tipo "Aparelho não confiável". */
export async function decidirLaudo(tenantId: string, analysisId: string, reportId: string, decision: 'sem_impacto' | 'revisar', justification: string): Promise<void> {
  const { error } = await supabase.from('instrument_impact_decisions')
    .insert({ tenant_id: tenantId, analysis_id: analysisId, report_id: reportId, decision, justification })
  if (error) throw error
}

// ── Datas ──

export const dataDoDia = (aaaammdd: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(aaaammdd) ? new Date(`${aaaammdd}T00:00:00Z`).toLocaleDateString(LOCALE, { timeZone: 'UTC' }) : aaaammdd
/** Dias corridos de hoje (no fuso do aparelho) até a data: 0 = hoje, negativo = já passou. */
export const diasAte = (aaaammdd: string) =>
  Math.round((Date.parse(`${aaaammdd}T00:00:00Z`) - Date.parse(`${new Date().toLocaleDateString('sv-SE')}T00:00:00Z`)) / 86_400_000)

/** "Vale até 10/03/2027", "Venceu em ...", "Vence em 12 dias (...)". */
export function situacaoValidade(aaaammdd: string | null): { texto: string; vencida: boolean; perto: boolean } {
  if (!aaaammdd) return { texto: t('Sem registro', 'Not recorded', 'Sin registro'), vencida: true, perto: false }
  const dias = diasAte(aaaammdd)
  if (dias < 0) return { texto: t(`Venceu em ${dataDoDia(aaaammdd)}`, `Expired on ${dataDoDia(aaaammdd)}`, `Venció el ${dataDoDia(aaaammdd)}`), vencida: true, perto: false }
  if (dias <= 30) return { texto: (dias === 1 ? t(`Vence em 1 dia (${dataDoDia(aaaammdd)})`, `Expires in 1 day (${dataDoDia(aaaammdd)})`, `Vence en 1 día (${dataDoDia(aaaammdd)})`) : t(`Vence em ${dias} dias (${dataDoDia(aaaammdd)})`, `Expires in ${dias} days (${dataDoDia(aaaammdd)})`, `Vence en ${dias} días (${dataDoDia(aaaammdd)})`)), vencida: false, perto: true }
  return { texto: t(`Vale até ${dataDoDia(aaaammdd)}`, `Valid until ${dataDoDia(aaaammdd)}`, `Vale hasta ${dataDoDia(aaaammdd)}`), vencida: false, perto: false }
}
