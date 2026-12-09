import React, { useCallback, useEffect, useState } from 'react'
import { AlertTriangle } from 'lucide-react'
import { useAuth } from '../../contexts/AuthContext'
import { useObra } from '../../contexts/ObraContext'
import { AreaTexto, Secao } from '../laudo/CamposLaudo'
import {
  confirmarFinalizacao, desfazerPedido, estadoDaFinalizacao, mensagemFinalizacao, pedirFinalizacao, reativarObra,
  type EstadoFinalizacao,
} from '../../services/finalizacaoObra'

// Finalização de Obra em duas etapas (migração 0018): o supervisor ou o
// administrador pede; o administrador confirma. Só a gestão vê este bloco.

const STATUS_LAUDO: Record<string, string> = {
  draft: 'rascunho', submitted: 'em revisão', returned: 'devolvido ao inspetor', approved: 'aprovado, aguardando emissão',
}
const NOME_EVENTO: Record<string, string> = {
  pedido: 'Finalização pedida', pedido_desfeito: 'Pedido desfeito (obra reativada)', confirmada: 'Finalização confirmada', reativada: 'Obra concluída reativada',
}
const quando = (iso: string) => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })

export const FinalizacaoObra: React.FC<{ siteId: string }> = ({ siteId }) => {
  const { profile } = useAuth()
  const { obraAtual, selecionarObra } = useObra()
  const [estado, setEstado] = useState<EstadoFinalizacao | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [salvando, setSalvando] = useState(false)
  const [motivoPedido, setMotivoPedido] = useState('')
  const [motivoReativar, setMotivoReativar] = useState('')

  const eAdmin = profile?.role === 'admin'
  const nome = (id: string | null | undefined) => (id && estado?.pessoas[id]?.nome) || 'pessoa da equipe'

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
      <Secao titulo="Finalização de Obra em duas etapas">
        {erro ? <p className="lf-alerta" role="alert">{erro}</p> : <p className="lf-descricao">Carregando...</p>}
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
  if (!pedida) motivoBloqueio = 'Primeiro peça a finalização (etapa 1).'
  else if (!eAdmin) motivoBloqueio = 'Só o administrador confirma a finalização.'
  else if (mesmaPessoa) motivoBloqueio = 'Você pediu a finalização: outro administrador confirma.'
  else if (laudos.length > 0) motivoBloqueio = 'Há laudo em andamento nesta obra (lista acima).'

  return (
    <Secao
      titulo="Finalização de Obra em duas etapas"
      descricao="Para evitar erros, a obra só é concluída em duas etapas, por duas pessoas da gestão: o supervisor ou o administrador pede, e o administrador (dono ou gerente) confirma."
    >
      {erro && <p className="lf-alerta" role="alert">{erro}</p>}
      {aviso && <p className="lf-descricao" role="status"><strong>{aviso}</strong></p>}

      {concluida ? (
        <div className="lf-linha">
          <strong>Obra concluída</strong>
          <p className="lf-descricao">
            Concluída {obra.concluded_at ? `em ${quando(obra.concluded_at)} ` : ''}por {nome(obra.concluded_by)}. Os inspetores não veem mais esta obra.
          </p>
          {eAdmin ? (
            <>
              <AreaTexto rotulo="Motivo para reativar (obrigatório)" linhas={2} valor={motivoReativar} aoMudar={setMotivoReativar}
                placeholder="Ex: faltou executar um trecho do escopo" />
              <button type="button" className="lf-botao" disabled={salvando || motivoReativar.trim().length < 10}
                onClick={() => void executar(() => reativarObra(siteId, motivoReativar.trim()), 'Obra reativada. Os inspetores voltam a vê-la.')}>
                {salvando ? 'Salvando...' : 'Reativar obra concluída'}
              </button>
            </>
          ) : <p className="lf-descricao">Só o administrador reativa uma obra concluída.</p>}
        </div>
      ) : (
        <>
          <div className="lf-linha">
            <strong>Etapa 1: Pedir finalização</strong>
            {pedida ? (
              <>
                <p className="lf-descricao">
                  Pedida por <strong>{nome(obra.finalization_requested_by)}</strong> em {quando(obra.finalization_requested_at!)}.
                  Motivo: {obra.finalization_reason}
                </p>
                <p className="lf-descricao">A obra continua ativa e o trabalho segue normal até a confirmação. Se o pedido foi um engano, reative a obra.</p>
                <button type="button" className="lf-botao" disabled={salvando}
                  onClick={() => void executar(() => desfazerPedido(siteId), 'Pedido desfeito. A obra segue ativa, como antes.')}>
                  {salvando ? 'Salvando...' : 'Reativar obra'}
                </button>
              </>
            ) : (
              <>
                <p className="lf-descricao">A obra continua ativa depois do pedido. Até a confirmação, dá para desfazer com "Reativar obra".</p>
                <AreaTexto rotulo="Motivo (obrigatório)" linhas={2} valor={motivoPedido} aoMudar={setMotivoPedido}
                  placeholder="Ex: escopo todo executado e laudos emitidos" />
                <button type="button" className="lf-botao lf-botao-primario" disabled={salvando || motivoPedido.trim().length < 10}
                  onClick={() => void executar(() => pedirFinalizacao(siteId, motivoPedido.trim()), 'Finalização pedida. Agora o administrador confirma na etapa 2.')}>
                  {salvando ? 'Salvando...' : 'Pedir finalização'}
                </button>
              </>
            )}
          </div>

          <div className="lf-linha" style={{ opacity: pedida ? 1 : 0.6 }}>
            <strong>Etapa 2: Confirmar finalização</strong>
            {pedida && laudos.length > 0 && (
              <div className="lf-coluna" style={{ gap: '8px' }}>
                <p className="lf-alerta" role="status">
                  {laudos.length === 1 ? 'Há 1 laudo' : `Há ${laudos.length} laudos`} em andamento nesta obra. Termine ou apague antes de confirmar:
                </p>
                <ul className="lf-historico">
                  {laudos.map((l) => (
                    <li key={l.report_id}>
                      <span><strong>{l.report_number ? `${l.report_number} rev. ${l.revision}` : 'Laudo sem número'}</strong>{l.equipment_tag ? `, ${l.equipment_tag}` : ''}</span>
                      <span className="lf-descricao">Situação: {STATUS_LAUDO[l.status] ?? l.status}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <button type="button" className="lf-botao lf-botao-perigo" disabled={salvando || !podeConfirmar}
              onClick={() => void executar(() => confirmarFinalizacao(siteId), 'Finalização confirmada. A obra está concluída.')}>
              {salvando ? 'Salvando...' : 'Confirmar finalização'}
            </button>
            {motivoBloqueio && <p className="lf-descricao">{motivoBloqueio}</p>}
            <p className="lf-alerta" role="note">
              <AlertTriangle size={16} strokeWidth={1.75} aria-hidden="true" /> <strong>Atenção:</strong> ao confirmar, a obra é concluída e os inspetores deixam de vê-la.
              Laudos em rascunho, em revisão ou aguardando emissão impedem a finalização. Confira antes de confirmar.
            </p>
          </div>
        </>
      )}

      {eventos.length > 0 && (
        <div className="lf-coluna" style={{ gap: '8px' }}>
          <strong>Histórico da finalização</strong>
          <ul className="lf-historico">
            {eventos.map((e) => (
              <li key={e.id}>
                <span><strong>{NOME_EVENTO[e.event]}</strong> por {nome(e.created_by)} em {quando(e.created_at)}</span>
                {e.reason && <span className="lf-descricao">Motivo: {e.reason}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </Secao>
  )
}
