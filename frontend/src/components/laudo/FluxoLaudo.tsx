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
  draft: 'Rascunho', submitted: 'Em revisão', returned: 'Devolvido', approved: 'Aprovado',
  issued: 'Emitido, em vigor', superseded: 'Substituído', cancelled: 'Cancelado',
}
const dataHora = (iso: string | null) => (iso ? new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '')
const tipoRevisao = (tipo: string | null) => (tipo ? TIPOS_REVISAO[tipo as TipoRevisao]?.rotulo ?? tipo : '')

/** "12 minutos adiantado", "3 horas atrasado". */
function descreverRelogio(segundos: number): string {
  const minutos = Math.round(Math.abs(segundos) / 60)
  const quanto = minutos < 120 ? `${minutos} minutos` : `${Math.round(minutos / 60)} horas`
  return `${quanto} ${segundos > 0 ? 'adiantado' : 'atrasado'}`
}

// Nomes legíveis dos campos que o servidor compara entre revisões
const CAMPOS_FIXOS: Record<string, string> = {
  equipment_tag: 'TAG do equipamento', inspection_date: 'Data do ensaio', inspection_site: 'Local do ensaio',
  qualification: 'Qualificação do inspetor', croqui: 'Croqui', anexos: 'Fotos e anexos (quantidade)',
  'laudo.title': 'Título', 'laudo.unitArea': 'Unidade ou área', 'laudo.inspectorName': 'Nome do inspetor',
  'laudo.inspectorSNQC': 'Certificado do inspetor', 'laudo.normProcedure': 'Norma ou procedimento',
  'laudo.acceptanceCriteria': 'Critério de aceitação', 'laudo.summary': 'Parecer técnico',
  'laudo.findingsCount': 'Quantidade de indicações', 'laudo.method': 'Método',
  'technical.veredito': 'Veredito do inspetor', 'technical.conclusao': 'Conclusão',
  'technical.indicacoes': 'Indicações', 'technical.medicoes': 'Medições', 'technical.fotos': 'Fotos',
  'technical.observacoes': 'Observações', 'technical.procedimento': 'Procedimento',
  'technical.revisaoProcedimento': 'Revisão do procedimento', 'technical.cabecotes': 'Cabeçotes',
}
function nomeCampo(campo: string): string {
  if (CAMPOS_FIXOS[campo]) return CAMPOS_FIXOS[campo]
  const chave = campo.replace(/^(technical|laudo|administrativo)\./, '')
  const texto = chave.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/_/g, ' ').toLowerCase()
  return texto.charAt(0).toUpperCase() + texto.slice(1)
}
function valorCampo(valor: unknown): string {
  if (valor === null || valor === undefined || valor === '') return '(vazio)'
  if (Array.isArray(valor)) return `lista com ${valor.length} ${valor.length === 1 ? 'item' : 'itens'}`
  if (typeof valor === 'object') return 'conjunto de dados'
  if (typeof valor === 'boolean') return valor ? 'sim' : 'não'
  const data = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(valor))
  return data ? `${data[3]}/${data[2]}/${data[1]}` : String(valor)
}
function textoMudanca(m: MudancaRevisao): string {
  const composto = (v: unknown) => v !== null && typeof v === 'object'
  if (composto(m.anterior) && composto(m.novo)) return `${nomeCampo(m.campo)}: conteúdo alterado`
  return `${nomeCampo(m.campo)}: de "${valorCampo(m.anterior)}" para "${valorCampo(m.novo)}"`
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
  if (!registrado) descricao = 'Laudo novo. Registre para salvar. Depois, se ele estiver numa obra, envie para revisão.'
  else if (foraDeObra) descricao = 'Rascunho guardado só neste aparelho: o laudo foi feito fora de uma obra e não vai para o servidor.'
  else if (!status) descricao = situacao === 'sem-conexao' ? 'Rascunho. Sem conexão para consultar o servidor agora.' : 'Rascunho, ainda subindo para o servidor.'
  else {
    descricao = {
      draft: 'Rascunho no servidor.',
      submitted: `Em revisão${remota?.submitted_at ? ` desde ${dataHora(remota.submitted_at)}` : ''}. O laudo não pode ser alterado.`,
      returned: 'Devolvido pelo revisor para correção.',
      approved: 'Aprovado. Aguardando emissão.',
      issued: `Emitido${(remota?.report_number ?? numeroLocal) ? `: nº ${remota?.report_number ?? numeroLocal}` : ''}${remota ? `, revisão ${remota.revision}` : ''}${remota?.issued_at ? `, em ${dataHora(remota.issued_at)}` : ''}. Laudo travado: correções só por nova revisão.`,
      superseded: 'Substituído por uma revisão mais nova. Vale a revisão mais recente.',
      cancelled: `Cancelado${remota?.cancelled_at ? ` em ${dataHora(remota.cancelled_at)}` : ''}. O laudo não tem mais valor, mas fica guardado com o PDF original.`,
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
    <Secao titulo="Situação do laudo">
      <p className="lf-descricao" role="status"><strong>{descricao}</strong></p>
      {status === 'returned' && motivo && <p className="lf-alerta">Motivo da devolução: {motivo}</p>}
      {status === 'cancelled' && remota?.cancel_reason && <p className="lf-alerta">Motivo do cancelamento: {remota.cancel_reason}</p>}
      {revisaoAberta && (
        <p className="lf-descricao">
          Esta é a revisão {remota.revision} ({tipoRevisao(remota.revision_type)}). Motivo: {remota.revision_reason}
        </p>
      )}
      {relogioFora && (
        <p className="lf-alerta" role="alert">
          <Clock size={14} strokeWidth={1.75} aria-hidden="true" /> O relógio do aparelho que enviou este laudo estava {descreverRelogio(relogio)} em relação ao servidor.
          Confira a data e a hora do ensaio antes de aprovar{dono ? ', e acerte o relógio do aparelho' : ''}.
        </p>
      )}

      <div className="lf-linha-botoes">
        {podeEnviar && (
          <button type="button" className="lf-botao lf-botao-primario" disabled={ocupado} onClick={() => void executar(() => enviarParaRevisao(laudoId))}>
            <Send size={16} strokeWidth={1.75} /> {ocupado ? 'Enviando...' : 'Enviar para revisão'}
          </button>
        )}
        {revisor && status === 'submitted' && !formulario && (
          <>
            <button type="button" className="lf-botao lf-botao-primario" disabled={ocupado} onClick={() => void executar(() => aprovar(laudoId))}>
              <CheckCircle2 size={16} strokeWidth={1.75} /> Aprovar
            </button>
            <button type="button" className="lf-botao" disabled={ocupado} onClick={() => setFormulario('devolver')}>
              <CornerUpLeft size={16} strokeWidth={1.75} /> Devolver
            </button>
          </>
        )}
        {revisor && status === 'approved' && (
          <button type="button" className="lf-botao lf-botao-primario" disabled={ocupado} onClick={() => void executar(() => emitir(laudoId))}>
            <Stamp size={16} strokeWidth={1.75} /> {ocupado ? 'Emitindo...' : 'Emitir laudo'}
          </button>
        )}
        {status && COM_PDF.includes(status) && (
          <button type="button" className="lf-botao lf-botao-primario" disabled={ocupado} onClick={() => void executar(() => baixarPdfOficial(laudoId))}>
            <Download size={16} strokeWidth={1.75} /> Baixar PDF oficial
          </button>
        )}
        {revisor && remota && COM_PDF.includes(remota.status) && (
          <button type="button" className="lf-botao" disabled={ocupado} onClick={() => void executar(() => baixarPacoteDoLaudo(laudoId))}>
            <FileArchive size={16} strokeWidth={1.75} /> {ocupado ? 'Montando...' : 'Pacote de auditoria'}
          </button>
        )}
        {revisor && semPdf && status && COM_PDF.includes(status) && status !== 'cancelled' && (
          <button type="button" className="lf-botao" disabled={ocupado} onClick={() => void executar(() => gerarPdfOficial(laudoId))}>
            <FileCog size={16} strokeWidth={1.75} /> Gerar PDF oficial
          </button>
        )}
        {podeRevisar && !formulario && (
          <button type="button" className="lf-botao" disabled={ocupado} onClick={() => setFormulario('revisao')}>
            <FilePlus2 size={16} strokeWidth={1.75} /> Nova revisão
          </button>
        )}
        {podeCancelar && !formulario && (
          <button type="button" className="lf-botao" disabled={ocupado} onClick={() => setFormulario('cancelar')}>
            <Ban size={16} strokeWidth={1.75} /> Cancelar laudo
          </button>
        )}
      </div>

      {podeEnviar && <p className="lf-descricao">Envia a última versão registrada. Se mudou algo, clique em Registrar laudo antes.</p>}

      {formulario === 'devolver' && (
        <div className="lf-coluna">
          <AreaTexto rotulo="Motivo da devolução (o inspetor vê este texto)" valor={texto} aoMudar={setTexto} linhas={3} />
          <div className="lf-linha-botoes">
            <button type="button" className="lf-botao lf-botao-primario" disabled={ocupado || !texto.trim()}
              onClick={() => profile?.tenant_id && void executar(() => devolver(laudoId, profile.tenant_id, texto))}>
              <CornerUpLeft size={16} strokeWidth={1.75} /> Confirmar devolução
            </button>
            <button type="button" className="lf-botao" disabled={ocupado} onClick={fecharFormulario}>Voltar</button>
          </div>
        </div>
      )}

      {formulario === 'revisao' && (
        <div className="lf-coluna">
          <p className="lf-descricao">
            A revisão nasce como rascunho no nome do inspetor do laudo, que corrige e envia de novo. Ela passa pela aprovação e,
            ao ser emitida, substitui esta. O tipo e o motivo saem no PDF da revisão e ficam no histórico.
          </p>
          <Selecao rotulo="Tipo da revisão" valor={tipo} aoMudar={(v) => setTipo(v as TipoRevisao | '')} vazio="Escolha o tipo"
            opcoes={Object.entries(TIPOS_REVISAO).map(([valor, t]) => ({ valor, rotulo: t.rotulo }))} />
          {tipo && <p className="lf-descricao">{TIPOS_REVISAO[tipo].ajuda}</p>}
          <AreaTexto rotulo="Motivo da revisão (sai no PDF)" valor={texto} aoMudar={setTexto} linhas={3}
            placeholder="Ex.: espessura do ponto 3 lida errada; o correto é 12,4 mm." />
          <div className="lf-linha-botoes">
            <button type="button" className="lf-botao lf-botao-primario" disabled={ocupado || !tipo || motivoCurto}
              onClick={() => void executar(() => novaRevisao(laudoId, tipo, texto))}>
              <FilePlus2 size={16} strokeWidth={1.75} /> {ocupado ? 'Criando...' : 'Criar revisão'}
            </button>
            <button type="button" className="lf-botao" disabled={ocupado} onClick={fecharFormulario}>Voltar</button>
          </div>
        </div>
      )}

      {formulario === 'cancelar' && (
        <div className="lf-coluna">
          <p className="lf-alerta">
            Use só para laudo emitido por engano. O cancelamento não pode ser desfeito: o laudo deixa de valer e o código QR passa a
            mostrar "cancelado". Nada é apagado: o PDF original e o motivo ficam guardados. Para corrigir um erro, use Nova revisão.
          </p>
          <AreaTexto rotulo="Motivo do cancelamento (fica no histórico, não aparece para quem abre o QR)" valor={texto} aoMudar={setTexto} linhas={3} />
          <div className="lf-linha-botoes">
            <button type="button" className="lf-botao lf-botao-perigo" disabled={ocupado || motivoCurto}
              onClick={() => void executar(() => cancelar(laudoId, texto))}>
              <Ban size={16} strokeWidth={1.75} /> {ocupado ? 'Cancelando...' : 'Confirmar cancelamento'}
            </button>
            <button type="button" className="lf-botao" disabled={ocupado} onClick={fecharFormulario}>Voltar</button>
          </div>
        </div>
      )}

      {resultado && <p className={resultado.ok ? 'lf-descricao' : 'lf-alerta'} role={resultado.ok ? 'status' : 'alert'}>{resultado.mensagem}</p>}
    </Secao>

    {remota && COM_PDF.includes(remota.status) && (
      <ValidacaoCliente laudoId={laudoId} tenantId={profile?.tenant_id}
        podeRegistrar={revisor && (remota.status === 'issued' || remota.status === 'superseded')} />
    )}

    {historico && historico.length > 0 && (
      <Secao titulo="Histórico de revisões" descricao="Todas as revisões deste laudo. Nenhuma é apagada.">
        <ol className="lf-historico">
          {historico.map((h) => (
            <li key={h.id} className={h.id === laudoId ? 'lf-historico-atual' : undefined}>
              <p>
                <History size={14} strokeWidth={1.75} aria-hidden="true" />{' '}
                <strong>Revisão {h.revision}</strong> · {NOME_SITUACAO[h.status]}{h.id === laudoId ? ' (esta)' : ''}
              </p>
              {h.revision > 0 && (
                <p>
                  {tipoRevisao(h.revision_type) || 'Tipo não informado'}: {h.revision_reason || 'motivo não informado (revisão anterior a esta regra)'}
                  {h.pedido_por && <> · pedida por {h.pedido_por}{h.revision_requested_at ? ` em ${dataHora(h.revision_requested_at)}` : ''}</>}
                </p>
              )}
              {(h.aprovado_por || h.emitido_por) && (
                <p>
                  {h.aprovado_por && <>Aprovada por {h.aprovado_por} em {dataHora(h.approved_at)}</>}
                  {h.aprovado_por && h.emitido_por && ' · '}
                  {h.emitido_por && <>Emitida por {h.emitido_por} em {dataHora(h.issued_at)}</>}
                </p>
              )}
              {h.revision_changes && h.revision_changes.length > 0 && (
                <ul>
                  {h.revision_changes.map((m) => <li key={m.campo}>{textoMudanca(m)}</li>)}
                </ul>
              )}
              {h.revision > 0 && h.revision_changes && h.revision_changes.length === 0 && <p>Nenhum campo alterado em relação à revisão anterior.</p>}
              {h.status === 'cancelled' && (
                <p className="lf-alerta">Cancelada{h.cancelado_por ? ` por ${h.cancelado_por}` : ''} em {dataHora(h.cancelled_at)}. Motivo: {h.cancel_reason}</p>
              )}
            </li>
          ))}
        </ol>
      </Secao>
    )}
    </div>
  )
}
