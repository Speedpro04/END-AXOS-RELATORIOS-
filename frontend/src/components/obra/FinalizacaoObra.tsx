import React, { useCallback, useEffect, useState } from 'react'
import { AlertTriangle } from 'lucide-react'
import { useAuth } from '../../contexts/AuthContext'
import { useObra } from '../../contexts/ObraContext'
import { AreaTexto, Secao } from '../laudo/CamposLaudo'
import {
  confirmarFinalizacao, desfazerPedido, estadoDaFinalizacao, mensagemFinalizacao, pedirFinalizacao, reativarObra,
  type EstadoFinalizacao,
} from '../../services/finalizacaoObra'
import { gerarDataBookOficial } from '../../services/acervo'
import { DataBookObra } from './DataBookObra'
import { IDIOMA, LOCALE, t } from '../../i18n'

// Finalização de Obra em duas etapas (migração 0018): o supervisor ou o
// administrador pede; o administrador confirma. Só a gestão vê este bloco.

const STATUS_LAUDO: Record<string, string> = {
  draft: t('rascunho', 'draft', 'borrador'), submitted: t('em revisão', 'under review', 'en revisión'), returned: t('devolvido ao inspetor', 'returned to the inspector', 'devuelto al inspector'), approved: t('aprovado, aguardando emissão', 'approved, awaiting issue', 'aprobado, esperando emisión'),
}
const NOME_EVENTO: Record<string, string> = {
  pedido: t('Finalização pedida', 'Closing requested', 'Cierre solicitado'), pedido_desfeito: t('Pedido desfeito', 'Request undone', 'Solicitud deshecha'), confirmada: t('Finalização confirmada', 'Closing confirmed', 'Cierre confirmado'), reativada: t('Obra concluída reativada', 'Completed project reactivated', 'Obra concluida reactivada'),
}
const quando = (iso: string) => new Date(iso).toLocaleString(LOCALE, { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })

export const FinalizacaoObra: React.FC<{ siteId: string }> = ({ siteId }) => {
  const { profile } = useAuth()
  const { obraAtual, selecionarObra } = useObra()
  const [estado, setEstado] = useState<EstadoFinalizacao | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [salvando, setSalvando] = useState(false)
  const [motivoPedido, setMotivoPedido] = useState('')
  const [motivoReativar, setMotivoReativar] = useState('')
  const [atualizarDataBook, setAtualizarDataBook] = useState(0)

  const eAdmin = profile?.role === 'admin'
  const nome = (id: string | null | undefined) => (id && estado?.pessoas[id]?.nome) || t('pessoa da equipe', 'team member', 'persona del equipo')

  const carregar = useCallback(async () => {
    try {
      const novo = await estadoDaFinalizacao(siteId)
      setEstado(novo)
      // Mantém a obra escolhida em dia com o servidor
      if (obraAtual?.id === siteId) selecionarObra({ ...obraAtual, ...novo.obra })
    } catch (err) {
      setErro(mensagemFinalizacao(err))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [siteId])

  useEffect(() => { void carregar() }, [carregar])

  const executar = async (acao: () => Promise<void>, sucesso: string) => {
    setErro(null); setAviso(null); setSalvando(true)
    try {
      await acao()
      setAviso(sucesso)
      setMotivoPedido(''); setMotivoReativar('')
    } catch (err) {
      setErro(mensagemFinalizacao(err))
    } finally {
      await carregar()
      setSalvando(false)
    }
  }

  if (!estado) {
    return (
      <Secao titulo={t('Finalização de Obra em duas etapas', 'Two-step Project Closing', 'Cierre de Obra en dos etapas')}>
        {erro ? <p className="lf-alerta" role="alert">{erro}</p> : <p className="lf-descricao">{t('Carregando...', 'Loading...', 'Cargando...')}</p>}
      </Secao>
    )
  }

  const { obra, eventos, laudos, pessoas } = estado
  const concluida = obra.situation === 'concluded'
  const pedida = !concluida && !!obra.finalization_requested_at
  const outroAdmin = Object.entries(pessoas).some(([id, p]) => id !== profile?.id && p.papel === 'admin' && p.ativo)
  const mesmaPessoa = pedida && obra.finalization_requested_by === profile?.id && outroAdmin
  const podeConfirmar = pedida && eAdmin && !mesmaPessoa && laudos.length === 0

  let motivoBloqueio: string | null = null
  if (!pedida) motivoBloqueio = t('Primeiro peça a finalização (etapa 1).', 'First request the closing (step 1).', 'Primero solicite el cierre (etapa 1).')
  else if (!eAdmin) motivoBloqueio = t('Só o administrador confirma a finalização.', 'Only the administrator confirms the closing.', 'Solo el administrador confirma el cierre.')
  else if (mesmaPessoa) motivoBloqueio = t('Você pediu a finalização: outro administrador confirma.', 'You requested the closing: another administrator confirms.', 'Usted solicitó el cierre: otro administrador confirma.')
  else if (laudos.length > 0) motivoBloqueio = t('Há laudo em andamento nesta obra (lista acima).', 'There are reports in progress in this project (list above).', 'Hay informes en curso en esta obra (lista arriba).')

  return (
    <>
    <Secao
      titulo={t('Finalização de Obra em duas etapas', 'Two-step Project Closing', 'Cierre de Obra en dos etapas')}
      descricao={t('Para evitar erros, a obra só é concluída em duas etapas, por duas pessoas da gestão: o supervisor ou o administrador pede, e o administrador (dono ou gerente) confirma.', 'To avoid mistakes, a project is completed only in two steps, by two people from management: the supervisor or administrator requests it, and the administrator (owner or manager) confirms.', 'Para evitar errores, la obra solo se concluye en dos etapas, por dos personas de la gestión: el supervisor o el administrador solicita, y el administrador (dueño o gerente) confirma.')}
    >
      {erro && <p className="lf-alerta" role="alert">{erro}</p>}
      {aviso && <p className="lf-descricao" role="status"><strong>{aviso}</strong></p>}

      {/* Como funciona: os 4 passos, com o passo atual em destaque */}
      <ol style={{ margin: 0, padding: 0, listStyle: 'none', display: 'grid', gap: '6px' }} aria-label={t('Como funciona', 'How it works', 'Cómo funciona')}>
        {[
          { atual: !concluida && !pedida, titulo: t('① Pedir finalização', '① Request closing', '① Solicitar cierre'), texto: t('grava o motivo, e a obra continua aberta.', 'records the reason; the project stays open.', 'registra el motivo, y la obra sigue abierta.') },
          { atual: false, titulo: t('② Desfazer pedido', '② Undo request', '② Deshacer solicitud'), texto: t('cancela o pedido, e a obra segue ativa.', 'cancels the request; the project stays active.', 'cancela la solicitud, y la obra sigue activa.') },
          { atual: pedida, titulo: t('③ Confirmar finalização', '③ Confirm closing', '③ Confirmar cierre'), texto: t('conclui a obra e gera o data book oficial.', 'completes the project and generates the official data book.', 'concluye la obra y genera el data book oficial.') },
          { atual: concluida, titulo: t('④ Reativar obra', '④ Reactivate project', '④ Reactivar obra'), texto: t('reabre uma obra concluída, com motivo.', 'reopens a completed project, with a reason.', 'reabre una obra concluida, con motivo.') },
        ].map((p) => (
          <li key={p.titulo} aria-current={p.atual ? 'step' : undefined}
            style={{ padding: '8px 12px', borderRadius: '5px', fontSize: '14px', border: `1px solid ${p.atual ? 'var(--accent)' : 'var(--border-color, rgba(128,128,128,0.25))'}`, color: p.atual ? 'var(--text-primary)' : 'var(--text-muted)' }}>
            <strong style={{ color: p.atual ? 'var(--accent)' : undefined }}>{p.titulo}</strong>: {p.texto}
            {p.atual && <strong style={{ color: 'var(--accent)' }}> {t('(você está aqui)', '(you are here)', '(usted está aquí)')}</strong>}
          </li>
        ))}
      </ol>

      {concluida ? (
        <div className="lf-linha">
          <strong>{t('Obra concluída', 'Project completed', 'Obra concluida')}</strong>
          <p className="lf-descricao">
            {obra.concluded_at ? t(`Concluída em ${quando(obra.concluded_at)} por`, `Completed on ${quando(obra.concluded_at)} by`, `Concluida el ${quando(obra.concluded_at)} por`) : t('Concluída por', 'Completed by', 'Concluida por')} {nome(obra.concluded_by)}. {t('Os inspetores não veem mais esta obra.', 'Inspectors no longer see this project.', 'Los inspectores ya no ven esta obra.')}
          </p>
          {eAdmin ? (
            <>
              <AreaTexto rotulo={t('Motivo para reativar (obrigatório)', 'Reason to reactivate (required)', 'Motivo para reactivar (obligatorio)')} linhas={2} valor={motivoReativar} aoMudar={setMotivoReativar}
                placeholder={t('Ex: faltou executar um trecho do escopo', 'E.g.: part of the scope was not performed', 'Ej.: faltó ejecutar una parte del alcance')} />
              <button type="button" className="lf-botao" disabled={salvando || motivoReativar.trim().length < 10}
                onClick={() => void executar(() => reativarObra(siteId, motivoReativar.trim()), t('Obra reativada. Os inspetores voltam a vê-la.', 'Project reactivated. Inspectors can see it again.', 'Obra reactivada. Los inspectores vuelven a verla.'))}>
                {salvando ? t('Salvando...', 'Saving...', 'Guardando...') : t('Reativar obra concluída', 'Reactivate completed project', 'Reactivar obra concluida')}
              </button>
            </>
          ) : <p className="lf-descricao">{t('Só o administrador reativa uma obra concluída.', 'Only the administrator reactivates a completed project.', 'Solo el administrador reactiva una obra concluida.')}</p>}
        </div>
      ) : (
        <>
          <div className="lf-linha">
            <strong>{t('Etapa 1: Pedir finalização', 'Step 1: Request closing', 'Etapa 1: Solicitar cierre')}</strong>
            {pedida ? (
              <>
                <p className="lf-descricao">
                  Pedida por <strong>{nome(obra.finalization_requested_by)}</strong> em {quando(obra.finalization_requested_at!)}.
                  Motivo: {obra.finalization_reason}
                </p>
                <p className="lf-descricao">{t('A obra continua ativa e o trabalho segue normal até a confirmação. Se o pedido foi um engano, clique em "Desfazer pedido".', 'The project stays active and work continues normally until confirmation. If the request was a mistake, click "Undo request".', 'La obra sigue activa y el trabajo continúa normalmente hasta la confirmación. Si la solicitud fue un error, haga clic en "Deshacer solicitud".')}</p>
                <button type="button" className="lf-botao" disabled={salvando}
                  onClick={() => void executar(() => desfazerPedido(siteId), t('Pedido desfeito. A obra segue ativa, como antes.', 'Request undone. The project stays active, as before.', 'Solicitud deshecha. La obra sigue activa, como antes.'))}>
                  {salvando ? t('Salvando...', 'Saving...', 'Guardando...') : t('Desfazer pedido', 'Undo request', 'Deshacer solicitud')}
                </button>
              </>
            ) : (
              <>
                <p className="lf-descricao">{t('A obra continua ativa depois do pedido. Até a confirmação, dá para desfazer com "Desfazer pedido".', 'The project stays active after the request. Until confirmation, you can undo it with "Undo request".', 'La obra sigue activa después de la solicitud. Hasta la confirmación, se puede deshacer con "Deshacer solicitud".')}</p>
                <AreaTexto rotulo={t('Motivo (obrigatório)', 'Reason (required)', 'Motivo (obligatorio)')} linhas={2} valor={motivoPedido} aoMudar={setMotivoPedido}
                  placeholder={t('Ex: escopo todo executado e laudos emitidos', 'E.g.: whole scope performed and reports issued', 'Ej.: todo el alcance ejecutado e informes emitidos')} />
                <button type="button" className="lf-botao lf-botao-primario" disabled={salvando || motivoPedido.trim().length < 10}
                  onClick={() => void executar(() => pedirFinalizacao(siteId, motivoPedido.trim()), t('Finalização pedida. Agora o administrador confirma na etapa 2.', 'Closing requested. Now the administrator confirms in step 2.', 'Cierre solicitado. Ahora el administrador confirma en la etapa 2.'))}>
                  {salvando ? t('Salvando...', 'Saving...', 'Guardando...') : t('Pedir finalização', 'Request closing', 'Solicitar cierre')}
                </button>
              </>
            )}
          </div>

          <div className="lf-linha" style={{ opacity: pedida ? 1 : 0.6 }}>
            <strong>{t('Etapa 2: Confirmar finalização', 'Step 2: Confirm closing', 'Etapa 2: Confirmar cierre')}</strong>
            {pedida && laudos.length > 0 && (
              <div className="lf-coluna" style={{ gap: '8px' }}>
                <p className="lf-alerta" role="status">
                  {laudos.length === 1 ? t('Há 1 laudo em andamento nesta obra. Termine ou apague antes de confirmar:', 'There is 1 report in progress in this project. Finish or delete it before confirming:', 'Hay 1 informe en curso en esta obra. Termine o borre antes de confirmar:') : t(`Há ${laudos.length} laudos em andamento nesta obra. Termine ou apague antes de confirmar:`, `There are ${laudos.length} reports in progress in this project. Finish or delete them before confirming:`, `Hay ${laudos.length} informes en curso en esta obra. Termine o borre antes de confirmar:`)}
                </p>
                <ul className="lf-historico">
                  {laudos.map((l) => (
                    <li key={l.report_id}>
                      <span><strong>{l.report_number ? `${l.report_number} rev. ${l.revision}` : t('Laudo sem número', 'Report without number', 'Informe sin número')}</strong>{l.equipment_tag ? `, ${l.equipment_tag}` : ''}</span>
                      <span className="lf-descricao">{t('Situação:', 'Status:', 'Situación:')} {STATUS_LAUDO[l.status] ?? l.status}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <button type="button" className="lf-botao lf-botao-perigo" disabled={salvando || !podeConfirmar}
              onClick={() => void executar(async () => {
                await confirmarFinalizacao(siteId)
                // O data book oficial nasce no encerramento; se falhar, o botão abaixo tenta de novo
                const db = await gerarDataBookOficial(siteId, IDIOMA)
                if (!db.ok) setErro(t(`Obra concluída, mas o data book oficial não foi gerado: ${db.mensagem} Use "Gerar data book oficial" abaixo.`, `Project completed, but the official data book was not generated: ${db.mensagem} Use "Generate official data book" below.`, `Obra concluida, pero el data book oficial no se generó: ${db.mensagem} Use "Generar data book oficial" abajo.`))
                setAtualizarDataBook((n) => n + 1)
              }, t('Finalização confirmada. A obra está concluída.', 'Closing confirmed. The project is completed.', 'Cierre confirmado. La obra está concluida.'))}>
              {salvando ? t('Salvando...', 'Saving...', 'Guardando...') : t('Confirmar finalização', 'Confirm closing', 'Confirmar cierre')}
            </button>
            {motivoBloqueio && <p className="lf-descricao">{motivoBloqueio}</p>}
            <p className="lf-alerta" role="note">
              <AlertTriangle size={16} strokeWidth={1.75} aria-hidden="true" /> <strong>{t('Atenção:', 'Attention:', 'Atención:')}</strong> {t('ao confirmar, a obra é concluída e os inspetores deixam de vê-la. Laudos em rascunho, em revisão ou aguardando emissão impedem a finalização. Confira antes de confirmar.', 'when you confirm, the project is completed and inspectors no longer see it. Reports in draft, under review or awaiting issue block the closing. Check before confirming.', 'al confirmar, la obra se concluye y los inspectores dejan de verla. Los informes en borrador, en revisión o esperando emisión impiden el cierre. Revise antes de confirmar.')}
            </p>
          </div>
        </>
      )}

      {eventos.length > 0 && (
        <div className="lf-coluna" style={{ gap: '8px' }}>
          <strong>{t('Histórico da finalização', 'Closing history', 'Historial del cierre')}</strong>
          <ul className="lf-historico">
            {eventos.map((e) => (
              <li key={e.id}>
                <span><strong>{NOME_EVENTO[e.event]}</strong> {t('por', 'by', 'por')} {nome(e.created_by)} {t('em', 'on', 'el')} {quando(e.created_at)}</span>
                {e.reason && <span className="lf-descricao">{t('Motivo:', 'Reason:', 'Motivo:')} {e.reason}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </Secao>
    <DataBookObra siteId={siteId} concluida={concluida} concludedAt={obra.concluded_at ?? null} atualizar={atualizarDataBook} />
    </>
  )
}
