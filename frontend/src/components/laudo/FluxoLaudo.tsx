import React, { useCallback, useEffect, useState } from 'react'
import { Ban, CheckCircle2, Clock, CornerUpLeft, Download, FileArchive, FilePlus2, FileCog, History, Send, Stamp } from 'lucide-react'
import { useAuth } from '../../contexts/AuthContext'
import { db } from '../../services/dbDexie'
import {
  LIMITE_RELOGIO_S, MOTIVO_MINIMO, TIPOS_REVISAO,
  aprovar, baixarPdfOficial, cancelar, devolver, emitir, enviarParaRevisao, gerarPdfOficial, historicoRevisoes, lerSituacao,
  novaRevisao, ultimoComentario,
  type MudancaRevisao, type Resultado, type RevisaoHistorico, type SituacaoLaudo, type StatusServidor, type TipoRevisao,
} from '../../services/fluxoLaudo'
import { AreaTexto, Secao, Selecao } from './CamposLaudo'
import { ValidacaoCliente } from './ValidacaoCliente'
import { baixarPacoteDoLaudo } from '../../services/acervo'
import { LOCALE, t } from '../../i18n'

// Situação do laudo no servidor e as ações de cada etapa, conforme quem está usando.
// Em revisão, aprovado, emitido ou cancelado, o formulário fica só para leitura (onBloqueio).
// Laudo emitido nunca é alterado: correção só por nova revisão (com tipo e motivo) e,
// se foi emitido por engano, cancelamento com motivo. Nada é apagado.

const TRAVADOS: StatusServidor[] = ['submitted', 'approved', 'issued', 'superseded', 'cancelled']
const COM_PDF: StatusServidor[] = ['issued', 'superseded', 'cancelled']
const SERVIDOR_DO_LOCAL: Record<string, StatusServidor> = {
  rascunho: 'draft', enviado: 'submitted', returned: 'returned', aprovado: 'approved', issued: 'issued', superseded: 'superseded', cancelado: 'cancelled',
}
const NOME_SITUACAO: Record<StatusServidor, string> = {
  draft: t('Rascunho', 'Draft', 'Borrador'), submitted: t('Em revisão', 'Under review', 'En revisión'), returned: t('Devolvido', 'Returned', 'Devuelto'), approved: t('Aprovado', 'Approved', 'Aprobado'),
  issued: t('Emitido, em vigor', 'Issued, in force', 'Emitido, vigente'), superseded: t('Substituído', 'Replaced', 'Sustituido'), cancelled: t('Cancelado', 'Canceled', 'Cancelado'),
}
const dataHora = (iso: string | null) => (iso ? new Date(iso).toLocaleString(LOCALE, { dateStyle: 'short', timeStyle: 'short' }) : '')
const tipoRevisao = (tipo: string | null) => (tipo ? TIPOS_REVISAO[tipo as TipoRevisao]?.rotulo ?? tipo : '')

/** "12 minutos adiantado", "3 horas atrasado". */
function descreverRelogio(segundos: number): string {
  const minutos = Math.round(Math.abs(segundos) / 60)
  const quanto = minutos < 120 ? `${minutos} ${t('minutos', 'minutes', 'minutos')}` : `${Math.round(minutos / 60)} ${t('horas', 'hours', 'horas')}`
  return `${quanto} ${segundos > 0 ? t('adiantado', 'ahead', 'adelantado') : t('atrasado', 'behind', 'atrasado')}`
}

// Nomes legíveis dos campos que o servidor compara entre revisões
const CAMPOS_FIXOS: Record<string, string> = {
  equipment_tag: t('TAG do equipamento', 'Equipment tag', 'TAG del equipo'), inspection_date: t('Data do ensaio', 'Test date', 'Fecha del ensayo'), inspection_site: t('Local do ensaio', 'Test location', 'Lugar del ensayo'),
  qualification: t('Qualificação do inspetor', 'Inspector qualification', 'Calificación del inspector'), croqui: t('Croqui', 'Sketch', 'Croquis'), anexos: t('Fotos e anexos (quantidade)', 'Photos and attachments (count)', 'Fotos y adjuntos (cantidad)'),
  'laudo.title': t('Título', 'Title', 'Título'), 'laudo.unitArea': t('Unidade ou área', 'Unit or area', 'Unidad o área'), 'laudo.inspectorName': t('Nome do inspetor', 'Inspector name', 'Nombre del inspector'),
  'laudo.inspectorSNQC': t('Certificado do inspetor', 'Inspector certificate', 'Certificado del inspector'), 'laudo.normProcedure': t('Norma ou procedimento', 'Standard or procedure', 'Norma o procedimiento'),
  'laudo.acceptanceCriteria': t('Critério de aceitação', 'Acceptance criteria', 'Criterio de aceptación'), 'laudo.summary': t('Parecer técnico', 'Technical opinion', 'Dictamen técnico'),
  'laudo.pdfLanguage': t('Idioma do PDF oficial', 'Official PDF language', 'Idioma del PDF oficial'),
  'laudo.findingsCount': t('Quantidade de indicações', 'Number of indications', 'Cantidad de indicaciones'), 'laudo.method': t('Método', 'Method', 'Método'),
  'technical.veredito': t('Veredito do inspetor', 'Inspector verdict', 'Veredicto del inspector'), 'technical.conclusao': t('Conclusão', 'Conclusion', 'Conclusión'),
  'technical.indicacoes': t('Indicações', 'Indications', 'Indicaciones'), 'technical.medicoes': t('Medições', 'Measurements', 'Mediciones'), 'technical.fotos': t('Fotos', 'Photos', 'Fotos'),
  'technical.observacoes': t('Observações', 'Remarks', 'Observaciones'), 'technical.procedimento': t('Procedimento', 'Procedure', 'Procedimiento'),
  'technical.revisaoProcedimento': t('Revisão do procedimento', 'Procedure revision', 'Revisión del procedimiento'), 'technical.cabecotes': t('Cabeçotes', 'Probes', 'Palpadores'),
}
function nomeCampo(campo: string): string {
  if (CAMPOS_FIXOS[campo]) return CAMPOS_FIXOS[campo]
  const chave = campo.replace(/^(technical|laudo|administrativo)\./, '')
  const texto = chave.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/_/g, ' ').toLowerCase()
  return texto.charAt(0).toUpperCase() + texto.slice(1)
}
function valorCampo(valor: unknown): string {
  if (valor === null || valor === undefined || valor === '') return t('(vazio)', '(empty)', '(vacío)')
  if (Array.isArray(valor)) return (valor.length === 1 ? t('lista com 1 item', 'list with 1 item', 'lista con 1 elemento') : t(`lista com ${valor.length} itens`, `list with ${valor.length} items`, `lista con ${valor.length} elementos`))
  if (typeof valor === 'object') return t('conjunto de dados', 'data set', 'conjunto de datos')
  if (typeof valor === 'boolean') return valor ? t('sim', 'yes', 'sí') : t('não', 'no', 'no')
  const data = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(valor))
  return data ? new Date(`${data[0]}T00:00:00Z`).toLocaleDateString(LOCALE, { timeZone: 'UTC' }) : String(valor)
}
function textoMudanca(m: MudancaRevisao): string {
  const composto = (v: unknown) => v !== null && typeof v === 'object'
  if (composto(m.anterior) && composto(m.novo)) return `${nomeCampo(m.campo)}: ${t('conteúdo alterado', 'content changed', 'contenido modificado')}`
  return t(`${nomeCampo(m.campo)}: de "${valorCampo(m.anterior)}" para "${valorCampo(m.novo)}"`, `${nomeCampo(m.campo)}: from "${valorCampo(m.anterior)}" to "${valorCampo(m.novo)}"`, `${nomeCampo(m.campo)}: de "${valorCampo(m.anterior)}" a "${valorCampo(m.novo)}"`)
}

type Formulario = null | 'devolver' | 'revisao' | 'cancelar'

export const FluxoLaudo: React.FC<{ laudoId: string; onBloqueio: (bloqueado: boolean) => void }> = ({ laudoId, onBloqueio }) => {
  const { user, profile } = useAuth()
  const revisor = profile?.role === 'admin' || profile?.role === 'supervisor'
  const [situacao, setSituacao] = useState<SituacaoLaudo | null | 'sem-conexao'>(null)
  const [statusLocal, setStatusLocal] = useState<StatusServidor | null>(null)
  const [numeroLocal, setNumeroLocal] = useState<string | null>(null)
  const [foraDeObra, setForaDeObra] = useState(false)
  const [registrado, setRegistrado] = useState(false)
  const [motivo, setMotivo] = useState<string | null>(null)
  const [historico, setHistorico] = useState<RevisaoHistorico[] | null>(null)
  const [formulario, setFormulario] = useState<Formulario>(null)
  const [texto, setTexto] = useState('')
  const [tipo, setTipo] = useState<TipoRevisao | ''>('')
  const [ocupado, setOcupado] = useState(false)
  const [baixando, setBaixando] = useState<'pdf' | 'pacote' | null>(null)
  const [resultado, setResultado] = useState<Resultado | null>(null)
  const [semPdf, setSemPdf] = useState(false)

  const carregar = useCallback(async () => {
    const local = await db.reports.get(laudoId)
    setRegistrado(!!local)
    setForaDeObra(!!local && !local.workOrderId)
    const doLocal = local?.serverStatus ? SERVIDOR_DO_LOCAL[local.serverStatus] ?? null : null
    setStatusLocal(doLocal)
    setNumeroLocal(local?.reportNumber ?? null)
    const remota = await lerSituacao(laudoId)
    setSituacao(remota)
    const status = remota && remota !== 'sem-conexao' ? remota.status : doLocal
    onBloqueio(!!status && TRAVADOS.includes(status))
    setMotivo(status === 'returned' && remota !== 'sem-conexao' ? await ultimoComentario(laudoId) : null)
    // Histórico só interessa quando o documento já teve emissão ou é uma revisão
    const temHistorico = remota && remota !== 'sem-conexao' && (remota.revision > 0 || COM_PDF.includes(remota.status))
    setHistorico(temHistorico ? await historicoRevisoes(remota.document_id) : null)
  }, [laudoId, onBloqueio])

  useEffect(() => { void carregar() }, [carregar])

  const fecharFormulario = () => { setFormulario(null); setTexto(''); setTipo('') }

  const executar = async (acao: () => Promise<Resultado & { semPdf?: boolean }>) => {
    setOcupado(true)
    setResultado(null)
    const r = await acao()
    setResultado(r)
    setSemPdf(!r.ok && !!r.semPdf)
    setOcupado(false)
    if (r.ok) {
      fecharFormulario()
      await carregar()
    }
  }

  const remota = situacao && situacao !== 'sem-conexao' ? situacao : null
  const status: StatusServidor | null = remota?.status ?? statusLocal
  const dono = !remota || remota.inspector_id === user?.id

  let descricao: string
  if (!registrado) descricao = t('Laudo novo. Registre para salvar. Depois, se ele estiver numa obra, envie para revisão.', 'New report. Save it to keep it. Then, if it is in a project, submit it for review.', 'Informe nuevo. Regístrelo para guardarlo. Después, si está en una obra, envíelo a revisión.')
  else if (foraDeObra) descricao = t('Rascunho guardado só neste aparelho: o laudo foi feito fora de uma obra e não vai para o servidor.', 'Draft stored only on this device: the report was made outside a project and does not go to the server.', 'Borrador guardado solo en este dispositivo: el informe se hizo fuera de una obra y no va al servidor.')
  else if (!status) descricao = situacao === 'sem-conexao' ? t('Rascunho. Sem conexão para consultar o servidor agora.', 'Draft. No connection to check the server now.', 'Borrador. Sin conexión para consultar el servidor ahora.') : t('Rascunho, ainda subindo para o servidor.', 'Draft, still uploading to the server.', 'Borrador, todavía subiendo al servidor.')
  else {
    descricao = {
      draft: t('Rascunho no servidor.', 'Draft on the server.', 'Borrador en el servidor.'),
      submitted: `${t('Em revisão', 'Under review', 'En revisión')}${remota?.submitted_at ? ` ${t('desde', 'since', 'desde')} ${dataHora(remota.submitted_at)}` : ''}. ${t('O laudo não pode ser alterado.', 'The report cannot be changed.', 'El informe no puede modificarse.')}`,
      returned: t('Devolvido pelo revisor para correção.', 'Returned by the reviewer for correction.', 'Devuelto por el revisor para corrección.'),
      approved: t('Aprovado. Aguardando emissão.', 'Approved. Awaiting issue.', 'Aprobado. Esperando emisión.'),
      issued: `${t('Emitido', 'Issued', 'Emitido')}${(remota?.report_number ?? numeroLocal) ? `: ${t('nº', 'no.', 'n.º')} ${remota?.report_number ?? numeroLocal}` : ''}${remota ? `, ${t('revisão', 'revision', 'revisión')} ${remota.revision}` : ''}${remota?.issued_at ? `, ${t('em', 'on', 'el')} ${dataHora(remota.issued_at)}` : ''}. ${t('Laudo travado: correções só por nova revisão.', 'Report locked: corrections only through a new revision.', 'Informe bloqueado: correcciones solo con una nueva revisión.')}`,
      superseded: t('Substituído por uma revisão mais nova. Vale a revisão mais recente.', 'Replaced by a newer revision. The most recent revision is valid.', 'Sustituido por una revisión más nueva. Vale la revisión más reciente.'),
      cancelled: `${t('Cancelado', 'Canceled', 'Cancelado')}${remota?.cancelled_at ? ` ${t('em', 'on', 'el')} ${dataHora(remota.cancelled_at)}` : ''}. ${t('O laudo não tem mais valor, mas fica guardado com o PDF original.', 'The report is no longer valid, but it is kept with the original PDF.', 'El informe ya no tiene validez, pero queda guardado con el PDF original.')}`,
    }[status]
  }

  const podeEnviar = registrado && !foraDeObra && dono && (status === null || status === 'draft' || status === 'returned')
  const podeRevisar = status === 'issued' && (revisor || dono)
  const podeCancelar = status === 'issued' && revisor
  const relogio = remota?.device_clock_offset_s
  const relogioFora = typeof relogio === 'number' && Math.abs(relogio) > LIMITE_RELOGIO_S
  const revisaoAberta = remota && remota.revision > 0 && remota.revision_reason && !COM_PDF.includes(remota.status)
  const motivoCurto = texto.trim().length < MOTIVO_MINIMO

  return (
    <div className="lf-fluxo">
    <Secao titulo={t('Situação do laudo', 'Report status', 'Situación del informe')}>
      <p className="lf-descricao" role="status"><strong>{descricao}</strong></p>
      {status === 'returned' && motivo && <p className="lf-alerta">Motivo da devolução: {motivo}</p>}
      {status === 'cancelled' && remota?.cancel_reason && <p className="lf-alerta">Motivo do cancelamento: {remota.cancel_reason}</p>}
      {revisaoAberta && (
        <p className="lf-descricao">
          {t('Esta é a revisão', 'This is revision', 'Esta es la revisión')} {remota.revision} ({tipoRevisao(remota.revision_type)}). {t('Motivo', 'Reason', 'Motivo')}: {remota.revision_reason}
        </p>
      )}
      {relogioFora && (
        <p className="lf-alerta" role="alert">
          <Clock size={14} strokeWidth={1.75} aria-hidden="true" /> {t('O relógio do aparelho que enviou este laudo estava', 'The clock of the device that submitted this report was', 'El reloj del dispositivo que envió este informe estaba')} {descreverRelogio(relogio)} {t('em relação ao servidor.', 'compared to the server.', 'respecto al servidor.')}
          {t('Confira a data e a hora do ensaio antes de aprovar', 'Check the test date and time before approving', 'Revise la fecha y la hora del ensayo antes de aprobar')}{dono ? t(', e acerte o relógio do aparelho', ', and fix the device clock', ', y ajuste el reloj del dispositivo') : ''}.
        </p>
      )}

      <div className="lf-linha-botoes">
        {podeEnviar && (
          <button type="button" className="lf-botao lf-botao-primario" disabled={ocupado} onClick={() => void executar(() => enviarParaRevisao(laudoId))}>
            <Send size={16} strokeWidth={1.75} /> {ocupado ? t('Enviando...', 'Sending...', 'Enviando...') : t('Enviar para revisão', 'Submit for review', 'Enviar a revisión')}
          </button>
        )}
        {revisor && status === 'submitted' && !formulario && (
          <>
            <button type="button" className="lf-botao lf-botao-primario" disabled={ocupado} onClick={() => void executar(() => aprovar(laudoId))}>
              <CheckCircle2 size={16} strokeWidth={1.75} /> {t('Aprovar', 'Approve', 'Aprobar')}
            </button>
            <button type="button" className="lf-botao" disabled={ocupado} onClick={() => setFormulario('devolver')}>
              <CornerUpLeft size={16} strokeWidth={1.75} /> {t('Devolver', 'Return', 'Devolver')}
            </button>
          </>
        )}
        {revisor && status === 'approved' && (
          <button type="button" className="lf-botao lf-botao-primario" disabled={ocupado} onClick={() => void executar(() => emitir(laudoId))}>
            <Stamp size={16} strokeWidth={1.75} /> {ocupado ? t('Emitindo...', 'Issuing...', 'Emitiendo...') : t('Emitir laudo', 'Issue report', 'Emitir informe')}
          </button>
        )}
        {status && COM_PDF.includes(status) && (
          <button type="button" className="lf-botao lf-botao-primario" disabled={ocupado} onClick={() => { setBaixando('pdf'); void executar(() => baixarPdfOficial(laudoId)).finally(() => setBaixando(null)) }}>
            <Download size={16} strokeWidth={1.75} /> {baixando === 'pdf' ? t('Baixando...', 'Downloading...', 'Descargando...') : t('Baixar PDF oficial', 'Download official PDF', 'Descargar PDF oficial')}
          </button>
        )}
        {revisor && remota && COM_PDF.includes(remota.status) && (
          <button type="button" className="lf-botao" disabled={ocupado} onClick={() => { setBaixando('pacote'); void executar(() => baixarPacoteDoLaudo(laudoId)).finally(() => setBaixando(null)) }}>
            <FileArchive size={16} strokeWidth={1.75} /> {baixando === 'pacote' ? t('Montando...', 'Building...', 'Armando...') : t('Pacote de auditoria', 'Audit package', 'Paquete de auditoría')}
          </button>
        )}
        {revisor && semPdf && status && COM_PDF.includes(status) && status !== 'cancelled' && (
          <button type="button" className="lf-botao" disabled={ocupado} onClick={() => void executar(() => gerarPdfOficial(laudoId))}>
            <FileCog size={16} strokeWidth={1.75} /> {t('Gerar PDF oficial', 'Generate official PDF', 'Generar PDF oficial')}
          </button>
        )}
        {podeRevisar && !formulario && (
          <button type="button" className="lf-botao" disabled={ocupado} onClick={() => setFormulario('revisao')}>
            <FilePlus2 size={16} strokeWidth={1.75} /> {t('Nova revisão', 'New revision', 'Nueva revisión')}
          </button>
        )}
        {podeCancelar && !formulario && (
          <button type="button" className="lf-botao" disabled={ocupado} onClick={() => setFormulario('cancelar')}>
            <Ban size={16} strokeWidth={1.75} /> {t('Cancelar laudo', 'Cancel report', 'Cancelar informe')}
          </button>
        )}
      </div>

      {podeEnviar && <p className="lf-descricao">{t('Envia a última versão registrada. Se mudou algo, clique em Registrar laudo antes.', 'Submits the last saved version. If you changed something, click Save report first.', 'Envía la última versión registrada. Si cambió algo, haga clic en Registrar informe antes.')}</p>}

      {formulario === 'devolver' && (
        <div className="lf-coluna">
          <AreaTexto rotulo={t('Motivo da devolução (o inspetor vê este texto)', 'Return reason (the inspector sees this text)', 'Motivo de la devolución (el inspector ve este texto)')} valor={texto} aoMudar={setTexto} linhas={3} />
          <div className="lf-linha-botoes">
            <button type="button" className="lf-botao lf-botao-primario" disabled={ocupado || !texto.trim()}
              onClick={() => profile?.tenant_id && void executar(() => devolver(laudoId, profile.tenant_id, texto))}>
              <CornerUpLeft size={16} strokeWidth={1.75} /> {t('Confirmar devolução', 'Confirm return', 'Confirmar devolución')}
            </button>
            <button type="button" className="lf-botao" disabled={ocupado} onClick={fecharFormulario}>{t('Voltar', 'Back', 'Volver')}</button>
          </div>
        </div>
      )}

      {formulario === 'revisao' && (
        <div className="lf-coluna">
          <p className="lf-descricao">
            A revisão nasce como rascunho no nome do inspetor do laudo, que corrige e envia de novo. Ela passa pela aprovação e,
            ao ser emitida, substitui esta. O tipo e o motivo saem no PDF da revisão e ficam no histórico.
          </p>
          <Selecao rotulo={t('Tipo da revisão', 'Revision type', 'Tipo de revisión')} valor={tipo} aoMudar={(v) => setTipo(v as TipoRevisao | '')} vazio={t('Escolha o tipo', 'Choose the type', 'Elija el tipo')}
            opcoes={Object.entries(TIPOS_REVISAO).map(([valor, t]) => ({ valor, rotulo: t.rotulo }))} />
          {tipo && <p className="lf-descricao">{TIPOS_REVISAO[tipo].ajuda}</p>}
          <AreaTexto rotulo={t('Motivo da revisão (sai no PDF)', 'Revision reason (shown on the PDF)', 'Motivo de la revisión (sale en el PDF)')} valor={texto} aoMudar={setTexto} linhas={3}
            placeholder={t('Ex.: espessura do ponto 3 lida errada; o correto é 12,4 mm.', 'E.g.: thickness at point 3 misread; the correct value is 12.4 mm.', 'Ej.: espesor del punto 3 mal leído; lo correcto es 12,4 mm.')} />
          <div className="lf-linha-botoes">
            <button type="button" className="lf-botao lf-botao-primario" disabled={ocupado || !tipo || motivoCurto}
              onClick={() => void executar(() => novaRevisao(laudoId, tipo, texto))}>
              <FilePlus2 size={16} strokeWidth={1.75} /> {ocupado ? t('Criando...', 'Creating...', 'Creando...') : t('Criar revisão', 'Create revision', 'Crear revisión')}
            </button>
            <button type="button" className="lf-botao" disabled={ocupado} onClick={fecharFormulario}>{t('Voltar', 'Back', 'Volver')}</button>
          </div>
        </div>
      )}

      {formulario === 'cancelar' && (
        <div className="lf-coluna">
          <p className="lf-alerta">
            {t('Use só para laudo emitido por engano. O cancelamento não pode ser desfeito: o laudo deixa de valer e o código QR passa a mostrar "cancelado". Nada é apagado: o PDF original e o motivo ficam guardados. Para corrigir um erro, use Nova revisão.',
              'Use only for a report issued by mistake. Cancellation cannot be undone: the report stops being valid and the QR code starts showing "canceled". Nothing is deleted: the original PDF and the reason are kept. To correct an error, use New revision.',
              'Úselo solo para un informe emitido por error. La cancelación no puede deshacerse: el informe deja de valer y el código QR pasa a mostrar "cancelado". Nada se borra: el PDF original y el motivo quedan guardados. Para corregir un error, use Nueva revisión.')}
          </p>
          <AreaTexto rotulo={t('Motivo do cancelamento (fica no histórico, não aparece para quem abre o QR)', 'Cancellation reason (kept in the history, not shown to whoever opens the QR)', 'Motivo de la cancelación (queda en el historial, no aparece para quien abre el QR)')} valor={texto} aoMudar={setTexto} linhas={3} />
          <div className="lf-linha-botoes">
            <button type="button" className="lf-botao lf-botao-perigo" disabled={ocupado || motivoCurto}
              onClick={() => void executar(() => cancelar(laudoId, texto))}>
              <Ban size={16} strokeWidth={1.75} /> {ocupado ? t('Cancelando...', 'Canceling...', 'Cancelando...') : t('Confirmar cancelamento', 'Confirm cancellation', 'Confirmar cancelación')}
            </button>
            <button type="button" className="lf-botao" disabled={ocupado} onClick={fecharFormulario}>{t('Voltar', 'Back', 'Volver')}</button>
          </div>
        </div>
      )}

      {resultado && <p className={resultado.ok ? (resultado.concluido ? 'lf-concluido' : 'lf-descricao') : 'lf-alerta'} role={resultado.ok ? 'status' : 'alert'}>{resultado.mensagem}</p>}
    </Secao>

    {remota && COM_PDF.includes(remota.status) && (
      <ValidacaoCliente laudoId={laudoId} tenantId={profile?.tenant_id}
        podeRegistrar={revisor && (remota.status === 'issued' || remota.status === 'superseded')} />
    )}

    {historico && historico.length > 0 && (
      <Secao titulo={t('Histórico de revisões', 'Revision history', 'Historial de revisiones')} descricao={t('Todas as revisões deste laudo. Nenhuma é apagada.', 'All revisions of this report. None is deleted.', 'Todas las revisiones de este informe. Ninguna se borra.')}>
        <ol className="lf-historico">
          {historico.map((h) => (
            <li key={h.id} className={h.id === laudoId ? 'lf-historico-atual' : undefined}>
              <p>
                <History size={14} strokeWidth={1.75} aria-hidden="true" />{' '}
                <strong>{t('Revisão', 'Revision', 'Revisión')} {h.revision}</strong> · {NOME_SITUACAO[h.status]}{h.id === laudoId ? t(' (esta)', ' (this one)', ' (esta)') : ''}
              </p>
              {h.revision > 0 && (
                <p>
                  {tipoRevisao(h.revision_type) || t('Tipo não informado', 'Type not provided', 'Tipo no informado')}: {h.revision_reason || t('motivo não informado (revisão anterior a esta regra)', 'reason not provided (revision before this rule)', 'motivo no informado (revisión anterior a esta regla)')}
                  {h.pedido_por && <> · {t('pedida por', 'requested by', 'pedida por')} {h.pedido_por}{h.revision_requested_at ? ` ${t('em', 'on', 'el')} ${dataHora(h.revision_requested_at)}` : ''}</>}
                </p>
              )}
              {(h.aprovado_por || h.emitido_por) && (
                <p>
                  {h.aprovado_por && <>{t('Aprovada por', 'Approved by', 'Aprobada por')} {h.aprovado_por} {t('em', 'on', 'el')} {dataHora(h.approved_at)}</>}
                  {h.aprovado_por && h.emitido_por && ' · '}
                  {h.emitido_por && <>{t('Emitida por', 'Issued by', 'Emitida por')} {h.emitido_por} {t('em', 'on', 'el')} {dataHora(h.issued_at)}</>}
                </p>
              )}
              {h.revision_changes && h.revision_changes.length > 0 && (
                <ul>
                  {h.revision_changes.map((m) => <li key={m.campo}>{textoMudanca(m)}</li>)}
                </ul>
              )}
              {h.revision > 0 && h.revision_changes && h.revision_changes.length === 0 && <p>{t('Nenhum campo alterado em relação à revisão anterior.', 'No field changed from the previous revision.', 'Ningún campo modificado respecto a la revisión anterior.')}</p>}
              {h.status === 'cancelled' && (
                <p className="lf-alerta">{t('Cancelada', 'Canceled', 'Cancelada')}{h.cancelado_por ? ` ${t('por', 'by', 'por')} ${h.cancelado_por}` : ''} {t('em', 'on', 'el')} {dataHora(h.cancelled_at)}. {t('Motivo', 'Reason', 'Motivo')}: {h.cancel_reason}</p>
              )}
            </li>
          ))}
        </ol>
      </Secao>
    )}
    </div>
  )
}
