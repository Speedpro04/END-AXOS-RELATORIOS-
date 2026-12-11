// Fluxo do laudo no servidor: rascunho → revisão → (devolvido) → aprovado → emitido → nova revisão.
// As regras ficam no banco (gatilho de reports); aqui só pedimos a mudança e traduzimos a recusa.
import { supabase } from '../lib/supabase'
import { API_BASE_URL } from '../config'
import { db } from './dbDexie'
import { SCREEN_STATUS, SERVER_STATUS, syncManager } from './sync'
import { t } from '../i18n'

export type StatusServidor = 'draft' | 'submitted' | 'returned' | 'approved' | 'issued' | 'superseded' | 'cancelled'

export type TipoRevisao = 'erro_formal' | 'erro_tecnico' | 'devolvido_cliente' | 'aparelho_nao_confiavel' | 'substituicao_total'

/** Tipos de revisão aceitos pelo banco (migração 0014), com a explicação mostrada na tela. */
export const TIPOS_REVISAO: Record<TipoRevisao, { rotulo: string; ajuda: string }> = {
  erro_formal: { rotulo: t('Erro formal', 'Formal error', 'Error formal'), ajuda: t('Nome, numeração, digitação ou formatação. O resultado não muda.', 'Name, numbering, typing or formatting. The result does not change.', 'Nombre, numeración, tipeo o formato. El resultado no cambia.') },
  erro_tecnico: { rotulo: t('Erro técnico', 'Technical error', 'Error técnico'), ajuda: t('Leitura, extensão, resultado ou conclusão do ensaio.', 'Reading, extent, result or conclusion of the test.', 'Lectura, extensión, resultado o conclusión del ensayo.') },
  devolvido_cliente: { rotulo: t('Devolvido pelo contratante', 'Returned by the client', 'Devuelto por el contratante'), ajuda: t('O engenheiro do contratante (PLH) devolveu o laudo para correção.', 'The client’s engineer returned the report for correction.', 'El ingeniero del contratante devolvió el informe para corrección.') },
  aparelho_nao_confiavel: { rotulo: t('Aparelho não confiável', 'Unreliable instrument', 'Equipo no confiable'), ajuda: t('O aparelho usado no ensaio falhou ou perdeu a calibração.', 'The instrument used in the test failed or lost its calibration.', 'El equipo usado en el ensayo falló o perdió la calibración.') },
  substituicao_total: { rotulo: t('Substituição total', 'Full replacement', 'Sustitución total'), ajuda: t('O laudo é refeito por inteiro e substitui a revisão anterior.', 'The report is fully redone and replaces the previous revision.', 'El informe se rehace por completo y sustituye la revisión anterior.') },
}

/** Diferença do relógio do aparelho, em segundos, a partir da qual o revisor é avisado. */
export const LIMITE_RELOGIO_S = 5 * 60

/** Tamanho mínimo do motivo (o banco recusa menos que isso). */
export const MOTIVO_MINIMO = 10

export interface SituacaoLaudo {
  status: StatusServidor
  report_number: string | null
  revision: number
  document_id: string
  inspector_id: string
  submitted_at: string | null
  issued_at: string | null
  data_hash: string | null
  revision_type: TipoRevisao | null
  revision_reason: string | null
  cancel_reason: string | null
  cancelled_at: string | null
  device_clock_offset_s: number | null
}

export interface MudancaRevisao {
  campo: string
  anterior: unknown
  novo: unknown
}

export interface RevisaoHistorico {
  id: string
  revision: number
  status: StatusServidor
  report_number: string | null
  revision_type: TipoRevisao | null
  revision_reason: string | null
  revision_requested_at: string | null
  revision_changes: MudancaRevisao[] | null
  approved_at: string | null
  issued_at: string | null
  cancel_reason: string | null
  cancelled_at: string | null
  pedido_por: string | null
  aprovado_por: string | null
  emitido_por: string | null
  cancelado_por: string | null
}

export type Resultado = { ok: true; mensagem?: string; novoId?: string; concluido?: boolean } | { ok: false; mensagem: string }

const MENSAGENS: Record<string, string> = {
  REPORT_INCOMPLETE: t('Faltam dados obrigatórios: equipamento, data do ensaio e qualificação do inspetor.', 'Required data missing: equipment, test date and inspector qualification.', 'Faltan datos obligatorios: equipo, fecha del ensayo y calificación del inspector.'),
  QUALIFICATION_INVALID: t('A qualificação escolhida não vale para este laudo: precisa ser sua, do mesmo método e válida na data do ensaio.', 'The chosen qualification is not valid for this report: it must be yours, for the same method and valid on the test date.', 'La calificación elegida no vale para este informe: debe ser suya, del mismo método y válida en la fecha del ensayo.'),
  INSTRUMENT_CALIBRATION_EXPIRED: t('Há aparelho sem calibração válida na data do ensaio. Troque o aparelho ou peça a nova calibração ao administrador.', 'An instrument has no valid calibration on the test date. Change the instrument or ask the administrator for the new calibration.', 'Hay un equipo sin calibración válida en la fecha del ensayo. Cambie el equipo o pida la nueva calibración al administrador.'),
  PROCEDURE_REQUIRED: t('Escolha o procedimento do ensaio (quadro Identificação), do mesmo método do laudo, e clique em Registrar laudo.', 'Choose the test procedure (Identification box), for the same method as the report, and click Save report.', 'Elija el procedimiento del ensayo (cuadro Identificación), del mismo método del informe, y haga clic en Registrar informe.'),
  INSTRUMENT_REQUIRED: t('Escolha o aparelho usado no ensaio (quadro Aparelho) e clique em Registrar laudo.', 'Choose the instrument used in the test (Instrument box) and click Save report.', 'Elija el equipo usado en el ensayo (cuadro Equipo) y haga clic en Registrar informe.'),
  INSTRUMENT_WRONG_METHOD: t('Há aparelho que não é usado neste método. Troque o aparelho.', 'An instrument is not used for this method. Change the instrument.', 'Hay un equipo que no se usa en este método. Cambie el equipo.'),
  INSTRUMENT_NOT_RELIABLE: t('Há aparelho marcado como não confiável. O inspetor precisa trocar o aparelho; se o laudo já foi enviado, devolva para ele.', 'An instrument is marked as unreliable. The inspector must change it; if the report was already submitted, return it to them.', 'Hay un equipo marcado como no confiable. El inspector debe cambiar el equipo; si el informe ya fue enviado, devuélvaselo.'),
  VISION_EXAM_INVALID: t('Seu exame de vista não vale na data do ensaio. Peça ao administrador para registrar o exame em Equipe.', 'Your vision exam is not valid on the test date. Ask the administrator to record the exam under Team.', 'Su examen de vista no vale en la fecha del ensayo. Pida al administrador que registre el examen en Equipo.'),
  ONLY_OWNER_CAN_SUBMIT: t('Só o inspetor que fez o laudo pode enviá-lo para revisão.', 'Only the inspector who made the report can submit it for review.', 'Solo el inspector que hizo el informe puede enviarlo a revisión.'),
  ONLY_REVIEWER_CAN_RETURN: t('Só administrador ou supervisor pode devolver o laudo.', 'Only an administrator or supervisor can return the report.', 'Solo el administrador o el supervisor puede devolver el informe.'),
  ONLY_REVIEWER_CAN_APPROVE: t('Só administrador ou supervisor pode aprovar o laudo.', 'Only an administrator or supervisor can approve the report.', 'Solo el administrador o el supervisor puede aprobar el informe.'),
  ONLY_REVIEWER_CAN_ISSUE: t('Só administrador ou supervisor pode emitir o laudo.', 'Only an administrator or supervisor can issue the report.', 'Solo el administrador o el supervisor puede emitir el informe.'),
  RETURN_REQUIRES_COMMENT: t('Para devolver, escreva o motivo.', 'To return it, write the reason.', 'Para devolver, escriba el motivo.'),
  SELF_APPROVAL_NOT_ALLOWED: t('Sua empresa exige que outra pessoa aprove: você não pode aprovar o próprio laudo.', 'Your company requires another person to approve: you cannot approve your own report.', 'Su empresa exige que otra persona apruebe: usted no puede aprobar su propio informe.'),
  ONLY_ISSUED_CAN_BE_REVISED: t('Só laudo emitido pode ganhar nova revisão.', 'Only an issued report can get a new revision.', 'Solo un informe emitido puede tener una nueva revisión.'),
  REVISION_TYPE_REQUIRED: t('Escolha o tipo da revisão.', 'Choose the revision type.', 'Elija el tipo de revisión.'),
  REVISION_REASON_REQUIRED: t(`Escreva o motivo da revisão (pelo menos ${MOTIVO_MINIMO} letras).`, `Write the revision reason (at least ${MOTIVO_MINIMO} letters).`, `Escriba el motivo de la revisión (al menos ${MOTIVO_MINIMO} letras).`),
  reports_revision_type_check: t('Tipo de revisão inválido.', 'Invalid revision type.', 'Tipo de revisión no válido.'),
  REVISION_ALREADY_OPEN: t('Já existe uma revisão em andamento deste laudo. Abra a lista de laudos para continuar nela.', 'A revision of this report is already in progress. Open the report list to continue it.', 'Ya existe una revisión en curso de este informe. Abra la lista de informes para continuarla.'),
  ONLY_REVIEWER_OR_INSPECTOR_CAN_REVISE: t('Só administrador, supervisor ou o inspetor do laudo podem pedir revisão.', 'Only an administrator, supervisor or the report’s inspector can request a revision.', 'Solo el administrador, el supervisor o el inspector del informe pueden pedir revisión.'),
  ORIGINAL_INSPECTOR_UNAVAILABLE: t('O inspetor deste laudo não está mais ativo. Peça a revisão com um usuário que faça inspeção.', 'This report’s inspector is no longer active. Request the revision with a user who performs inspections.', 'El inspector de este informe ya no está activo. Pida la revisión con un usuario que haga inspecciones.'),
  ONLY_REVIEWER_CAN_CANCEL: t('Só administrador ou supervisor pode cancelar um laudo.', 'Only an administrator or supervisor can cancel a report.', 'Solo el administrador o el supervisor puede cancelar un informe.'),
  CANCEL_REQUIRES_REASON: t(`Escreva o motivo do cancelamento (pelo menos ${MOTIVO_MINIMO} letras).`, `Write the cancellation reason (at least ${MOTIVO_MINIMO} letters).`, `Escriba el motivo de la cancelación (al menos ${MOTIVO_MINIMO} letras).`),
  OPEN_REVISION_EXISTS: t('Há uma revisão em andamento deste laudo. Conclua ou apague a revisão antes de cancelar.', 'A revision of this report is in progress. Finish or delete it before canceling.', 'Hay una revisión en curso de este informe. Concluya o borre la revisión antes de cancelar.'),
}

function traduzir(err: unknown, padrao: string): string {
  const texto = `${(err as { message?: string })?.message ?? ''} ${(err as { details?: string })?.details ?? ''}`
  const codigo = Object.keys(MENSAGENS).find((c) => texto.includes(c))
  if (codigo) return MENSAGENS[codigo]
  if (/failed to fetch|network/i.test(texto)) return t('Sem conexão com o servidor. Confira a internet e tente de novo.', 'No connection to the server. Check the internet and try again.', 'Sin conexión con el servidor. Revise internet e intente de nuevo.')
  return padrao
}

const semInternet = (): Resultado | null =>
  navigator.onLine ? null : { ok: false, mensagem: t('Sem internet. Esta ação precisa de conexão com o servidor.', 'No internet. This action needs a connection to the server.', 'Sin internet. Esta acción necesita conexión con el servidor.') }

/** Situação do laudo no servidor; null se ainda não chegou lá; 'sem-conexao' se não deu para perguntar. */
export async function lerSituacao(id: string): Promise<SituacaoLaudo | null | 'sem-conexao'> {
  if (!navigator.onLine) return 'sem-conexao'
  const { data, error } = await supabase
    .from('reports')
    .select('status, report_number, revision, document_id, inspector_id, submitted_at, issued_at, data_hash, revision_type, revision_reason, cancel_reason, cancelled_at, device_clock_offset_s')
    .eq('id', id)
    .maybeSingle()
  if (error) return 'sem-conexao'
  return (data as SituacaoLaudo | null) ?? null
}

/** Motivo da última devolução (comentário do revisor). */
export async function ultimoComentario(id: string): Promise<string | null> {
  const { data } = await supabase
    .from('report_comments')
    .select('body, created_at')
    .eq('report_id', id)
    .order('created_at', { ascending: false })
    .limit(1)
  return (data?.[0] as { body?: string } | undefined)?.body ?? null
}

/** Grava a situação nova no aparelho e puxa o resto do servidor (a lista se atualiza sozinha). */
async function atualizarLocal(id: string, status: StatusServidor, numero?: string | null): Promise<void> {
  const local = await db.reports.get(id)
  if (local) {
    const reportNumber = numero ?? local.reportNumber
    await db.reports.update(id, {
      serverStatus: SERVER_STATUS[status],
      reportNumber,
      data: { ...local.data, status: SCREEN_STATUS[status], code: reportNumber ?? local.data.code },
    })
  }
  await syncManager.syncNow()
}

export async function enviarParaRevisao(id: string): Promise<Resultado> {
  const offline = semInternet()
  if (offline) return offline
  const local = await db.reports.get(id)
  if (!local) return { ok: false, mensagem: t('Registre o laudo antes de enviar para revisão.', 'Save the report before submitting it for review.', 'Registre el informe antes de enviarlo a revisión.') }
  if (!local.workOrderId) {
    return { ok: false, mensagem: t('Este laudo foi feito fora de uma obra e fica só no aparelho. Só laudos de obra vão para o servidor e podem ser revisados.', 'This report was made outside a project and stays only on the device. Only project reports go to the server and can be reviewed.', 'Este informe se hizo fuera de una obra y queda solo en el dispositivo. Solo los informes de obra van al servidor y pueden revisarse.') }
  }
  if (!local.data.qualificationId) {
    return { ok: false, mensagem: t('Escolha a qualificação usada neste laudo (quadro Responsável técnico) e clique em Registrar laudo.', 'Choose the qualification used in this report (Responsible engineer box) and click Save report.', 'Elija la calificación usada en este informe (cuadro Responsable técnico) y haga clic en Registrar informe.') }
  }
  if (!local.data.procedureId) {
    return { ok: false, mensagem: MENSAGENS.PROCEDURE_REQUIRED }
  }

  // O laudo e as fotos precisam estar no servidor antes: em revisão, o banco recusa foto nova
  await syncManager.syncNow()
  const naFila = await db.outbox.where('entityId').equals(id).count()
  const fotosNaFila = (await db.fotosFila.toArray()).filter((f: { laudoId?: string }) => f.laudoId === id).length
  if (naFila > 0 || fotosNaFila > 0) {
    return { ok: false, mensagem: t('O laudo ou as fotos ainda estão subindo para o servidor. Aguarde alguns segundos e tente de novo.', 'The report or photos are still uploading to the server. Wait a few seconds and try again.', 'El informe o las fotos todavía están subiendo al servidor. Espere unos segundos e intente de nuevo.') }
  }

  const { data, error } = await supabase
    .from('reports')
    .update({ status: 'submitted' })
    .eq('id', id)
    .in('status', ['draft', 'returned'])
    .select('id')
  if (error) return { ok: false, mensagem: traduzir(error, t('Não foi possível enviar para revisão. Tente de novo.', 'Could not submit for review. Please try again.', 'No fue posible enviar a revisión. Intente de nuevo.')) }
  if (!data?.length) return { ok: false, mensagem: t('O laudo não está em rascunho nem devolvido.', 'The report is neither a draft nor returned.', 'El informe no está en borrador ni devuelto.') }
  await atualizarLocal(id, 'submitted')
  return { ok: true, mensagem: t('Laudo enviado para revisão.', 'Report submitted for review.', 'Informe enviado a revisión.') }
}

export async function aprovar(id: string): Promise<Resultado> {
  const offline = semInternet()
  if (offline) return offline
  const { data, error } = await supabase.from('reports').update({ status: 'approved' }).eq('id', id).eq('status', 'submitted').select('id')
  if (error) return { ok: false, mensagem: traduzir(error, t('Não foi possível aprovar. Tente de novo.', 'Could not approve. Please try again.', 'No fue posible aprobar. Intente de nuevo.')) }
  if (!data?.length) return { ok: false, mensagem: t('O laudo não está em revisão.', 'The report is not under review.', 'El informe no está en revisión.') }
  await atualizarLocal(id, 'approved')
  return { ok: true, mensagem: t('Laudo aprovado. Agora ele pode ser emitido.', 'Report approved. It can now be issued.', 'Informe aprobado. Ahora puede emitirse.') }
}

export async function devolver(id: string, tenantId: string, motivo: string): Promise<Resultado> {
  const offline = semInternet()
  if (offline) return offline
  if (!motivo.trim()) return { ok: false, mensagem: MENSAGENS.RETURN_REQUIRES_COMMENT }
  const comentario = await supabase.from('report_comments').insert({ tenant_id: tenantId, report_id: id, body: motivo.trim() })
  if (comentario.error) return { ok: false, mensagem: traduzir(comentario.error, t('Não foi possível registrar o motivo. Tente de novo.', 'Could not record the reason. Please try again.', 'No fue posible registrar el motivo. Intente de nuevo.')) }
  const { data, error } = await supabase.from('reports').update({ status: 'returned' }).eq('id', id).eq('status', 'submitted').select('id')
  if (error) return { ok: false, mensagem: traduzir(error, t('Não foi possível devolver. Tente de novo.', 'Could not return it. Please try again.', 'No fue posible devolver. Intente de nuevo.')) }
  if (!data?.length) return { ok: false, mensagem: t('O laudo não está em revisão.', 'The report is not under review.', 'El informe no está en revisión.') }
  await atualizarLocal(id, 'returned')
  return { ok: true, mensagem: t('Laudo devolvido ao inspetor com o motivo.', 'Report returned to the inspector with the reason.', 'Informe devuelto al inspector con el motivo.') }
}

export async function emitir(id: string): Promise<Resultado> {
  const offline = semInternet()
  if (offline) return offline
  const { data: sessao } = await supabase.auth.getSession()
  const token = sessao.session?.access_token
  if (!token) return { ok: false, mensagem: t('Sua sessão expirou. Entre de novo para emitir.', 'Your session expired. Sign in again to issue.', 'Su sesión venció. Ingrese de nuevo para emitir.') }
  try {
    const resposta = await fetch(`${API_BASE_URL}/api/sync/emitir/${id}`, { method: 'POST', headers: { Authorization: `Bearer ${token}` } })
    const corpo = await resposta.json().catch(() => ({}))
    if (!resposta.ok) return { ok: false, mensagem: traduzir({ message: String(corpo.detail ?? '') }, String(corpo.detail ?? t('Não foi possível emitir. Tente de novo.', 'Could not issue. Please try again.', 'No fue posible emitir. Intente de nuevo.'))) }
    await atualizarLocal(id, 'issued', corpo.report_number ?? null)
    return { ok: true, mensagem: t(`Laudo emitido com o número ${corpo.report_number ?? ''}.`, `Report issued with number ${corpo.report_number ?? ''}.`, `Informe emitido con el número ${corpo.report_number ?? ''}.`).replace(' .', '.') }
  } catch (err) {
    return { ok: false, mensagem: traduzir(err, t('Não foi possível emitir. Tente de novo.', 'Could not issue. Please try again.', 'No fue posible emitir. Intente de nuevo.')) }
  }
}

async function chamarApi(caminho: string, metodo: 'GET' | 'POST'): Promise<Response | Resultado> {
  const offline = semInternet()
  if (offline) return offline
  const { data: sessao } = await supabase.auth.getSession()
  const token = sessao.session?.access_token
  if (!token) return { ok: false, mensagem: t('Sua sessão expirou. Entre de novo.', 'Your session expired. Sign in again.', 'Su sesión venció. Ingrese de nuevo.') }
  try {
    return await fetch(`${API_BASE_URL}${caminho}`, { method: metodo, headers: { Authorization: `Bearer ${token}` } })
  } catch (err) {
    return { ok: false, mensagem: traduzir(err, t('Sem conexão com o servidor. Tente de novo.', 'No connection to the server. Please try again.', 'Sin conexión con el servidor. Intente de nuevo.')) }
  }
}

/** Baixa o PDF oficial guardado no servidor (o servidor confere o SHA-256 antes de entregar). */
export async function baixarPdfOficial(id: string): Promise<Resultado & { semPdf?: boolean }> {
  const resposta = await chamarApi(`/api/sync/pdf/${id}`, 'GET')
  if (!(resposta instanceof Response)) return resposta
  if (!resposta.ok) {
    const corpo = await resposta.json().catch(() => ({}))
    return { ok: false, semPdf: resposta.status === 404, mensagem: String(corpo.detail ?? t('Não foi possível baixar o PDF oficial.', 'Could not download the official PDF.', 'No fue posible descargar el PDF oficial.')) }
  }
  const nome = /filename="([^"]+)"/.exec(resposta.headers.get('Content-Disposition') ?? '')?.[1] ?? 'laudo.pdf'
  const url = URL.createObjectURL(await resposta.blob())
  const link = document.createElement('a')
  link.href = url
  link.download = nome
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
  return { ok: true, concluido: true, mensagem: `${t('Download concluído', 'Download complete', 'Descarga completada')}: ${nome}` }
}

/** Gera o PDF oficial de um laudo emitido que ficou sem PDF (revisor). */
export async function gerarPdfOficial(id: string): Promise<Resultado> {
  const resposta = await chamarApi(`/api/sync/pdf/${id}/gerar`, 'POST')
  if (!(resposta instanceof Response)) return resposta
  const corpo = await resposta.json().catch(() => ({}))
  if (!resposta.ok) return { ok: false, mensagem: String(corpo.detail ?? t('Não foi possível gerar o PDF oficial.', 'Could not generate the official PDF.', 'No fue posible generar el PDF oficial.')) }
  return { ok: true, mensagem: t('PDF oficial gerado. Agora é só baixar.', 'Official PDF generated. Now just download it.', 'PDF oficial generado. Ahora solo descárguelo.') }
}

export async function novaRevisao(id: string, tipo: TipoRevisao | '', motivo: string): Promise<Resultado> {
  const offline = semInternet()
  if (offline) return offline
  if (!tipo) return { ok: false, mensagem: MENSAGENS.REVISION_TYPE_REQUIRED }
  if (motivo.trim().length < MOTIVO_MINIMO) return { ok: false, mensagem: MENSAGENS.REVISION_REASON_REQUIRED }
  const { data, error } = await supabase.rpc('create_report_revision', { p_report_id: id, p_type: tipo, p_reason: motivo.trim() })
  if (error) return { ok: false, mensagem: traduzir(error, t('Não foi possível criar a nova revisão. Tente de novo.', 'Could not create the new revision. Please try again.', 'No fue posible crear la nueva revisión. Intente de nuevo.')) }
  await syncManager.syncNow()
  return { ok: true, novoId: data as string, mensagem: t('Nova revisão criada como rascunho, no nome do inspetor do laudo. Ela aparece na lista de laudos.', 'New revision created as a draft, under the report’s inspector. It appears in the report list.', 'Nueva revisión creada como borrador, a nombre del inspector del informe. Aparece en la lista de informes.') }
}

/** Cancela um laudo emitido (não apaga: o PDF original e o motivo ficam guardados). */
export async function cancelar(id: string, motivo: string): Promise<Resultado> {
  const offline = semInternet()
  if (offline) return offline
  if (motivo.trim().length < MOTIVO_MINIMO) return { ok: false, mensagem: MENSAGENS.CANCEL_REQUIRES_REASON }
  const { data, error } = await supabase
    .from('reports')
    .update({ status: 'cancelled', cancel_reason: motivo.trim() })
    .eq('id', id)
    .eq('status', 'issued')
    .select('id')
  if (error) return { ok: false, mensagem: traduzir(error, t('Não foi possível cancelar. Tente de novo.', 'Could not cancel. Please try again.', 'No fue posible cancelar. Intente de nuevo.')) }
  if (!data?.length) return { ok: false, mensagem: t('Só o laudo emitido em vigor pode ser cancelado.', 'Only an issued report in force can be canceled.', 'Solo el informe emitido vigente puede cancelarse.') }
  await atualizarLocal(id, 'cancelled')
  return { ok: true, mensagem: t('Laudo cancelado. O PDF original e o motivo ficam guardados.', 'Report canceled. The original PDF and the reason are kept.', 'Informe cancelado. El PDF original y el motivo quedan guardados.') }
}

/** Todas as revisões do documento, da mais nova para a mais antiga, com os nomes de quem agiu. */
export async function historicoRevisoes(documentId: string): Promise<RevisaoHistorico[] | null> {
  if (!navigator.onLine) return null
  const { data, error } = await supabase
    .from('reports')
    .select('id, revision, status, report_number, revision_type, revision_reason, revision_requested_at, revision_requested_by, revision_changes, approved_at, approved_by, issued_at, issued_by, cancel_reason, cancelled_at, cancelled_by')
    .eq('document_id', documentId)
    .order('revision', { ascending: false })
  if (error || !data) return null
  type Linha = Omit<RevisaoHistorico, 'pedido_por' | 'aprovado_por' | 'emitido_por' | 'cancelado_por'> & {
    revision_requested_by: string | null; approved_by: string | null; issued_by: string | null; cancelled_by: string | null
  }
  const linhas = data as Linha[]
  const ids = [...new Set(linhas.flatMap((l) => [l.revision_requested_by, l.approved_by, l.issued_by, l.cancelled_by]).filter((x): x is string => !!x))]
  const nomes = new Map<string, string>()
  if (ids.length) {
    const { data: perfis } = await supabase.from('profiles').select('id, full_name').in('id', ids)
    for (const p of (perfis ?? []) as { id: string; full_name: string | null }[]) nomes.set(p.id, p.full_name ?? '')
  }
  const nome = (id: string | null) => (id ? nomes.get(id) || t('usuário da empresa', 'company user', 'usuario de la empresa') : null)
  return linhas.map(({ revision_requested_by, approved_by, issued_by, cancelled_by, ...l }) => ({
    ...l,
    pedido_por: nome(revision_requested_by),
    aprovado_por: nome(approved_by),
    emitido_por: nome(issued_by),
    cancelado_por: nome(cancelled_by),
  }))
}
