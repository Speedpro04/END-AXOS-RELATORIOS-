import React, { useCallback, useEffect, useState } from 'react'
import { termo } from '../termos'
import { AlertTriangle, FileText, Gauge, Plus } from 'lucide-react'
import { useAuth } from '../contexts/AuthContext'
import { AreaTexto, Campo, CampoArquivo, Secao, Selecao } from '../components/laudo/CamposLaudo'
import { METHOD_LABELS, type ENDMethod } from '../types/inspection'
import {
  ACEITA_ARQUIVO, NOME_SITUACAO, abrirAnalise, abrirArquivo, alterarSituacao, analisesDoAparelho, cadastrarAparelho,
  cadastrarCalibracao, dataDoDia, decidirLaudo, laudosDaAnalise, laudosDoAparelho, listarAparelhos, listarCalibracoes,
  mensagemArquivo, mensagemCadastro, situacaoValidade,
  type AnaliseImpacto, type Aparelho, type Calibracao, type LaudoDaAnalise, type SituacaoAparelho,
} from '../services/cadastrosTecnicos'
import { t } from '../i18n'

const TIPOS = [t('Aparelho de ultrassom', 'Ultrasonic instrument', 'Equipo de ultrasonido'), t('Cabeçote', 'Probe', 'Palpador'), t('Bloco padrão', 'Reference block', 'Bloque patrón'), t('Medidor de espessura', 'Thickness gauge', 'Medidor de espesor'), t('Yoke', 'Yoke', 'Yugo'), t('Fonte de radiação', 'Radiation source', 'Fuente de radiación'), t('Aparelho de correntes parasitas', 'Eddy current instrument', 'Equipo de corrientes inducidas'), t('Termômetro', 'Thermometer', 'Termómetro'), t('Luxímetro', 'Light meter', 'Luxómetro'), t('Manômetro', 'Pressure gauge', 'Manómetro')]
const METODOS = Object.keys(METHOD_LABELS) as ENDMethod[]
const APARELHO_VAZIO = { name: '', kind: '', patrimonio: '', manufacturer: '', model: '', serial_number: '', methods: [] as ENDMethod[] }
const CALIBRACAO_VAZIA = { laboratorio: '', certificate_number: '', calibrated_on: '', valid_until: '' }
// "Não confiável" só pela análise de impacto (botão próprio)
const SITUACOES_ESCOLHA: SituacaoAparelho[] = ['em_uso', 'em_calibracao', 'fora_de_uso']
const NOME_STATUS: Record<string, string> = {
  draft: 'rascunho', submitted: t('em revisão', 'under review', 'en revisión'), returned: 'devolvido', approved: 'aprovado',
  issued: 'emitido', superseded: 'substituído', cancelled: 'cancelado',
}
type LaudoDoAparelho = Awaited<ReturnType<typeof laudosDoAparelho>>[number]
const hoje = () => new Date().toLocaleDateString('sv-SE') // AAAA-MM-DD no fuso do aparelho
const ANALISE_VAZIA = { reason: '', period_start: '', period_end: '' }
type Decisao = { decision: 'sem_impacto' | 'revisar' | ''; justification: string }

export const AparelhosPage: React.FC = () => {
  const { profile } = useAuth()
  const podeCadastrar = profile?.role === 'admin' || profile?.role === 'supervisor'
  const [aparelhos, setAparelhos] = useState<Aparelho[]>([])
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [novo, setNovo] = useState(APARELHO_VAZIO)
  const [salvando, setSalvando] = useState(false)
  const [aberto, setAberto] = useState<string | null>(null)
  const [calibracoes, setCalibracoes] = useState<Calibracao[]>([])
  const [laudos, setLaudos] = useState<LaudoDoAparelho[] | null>(null)
  const [novaCal, setNovaCal] = useState(CALIBRACAO_VAZIA)
  const [arquivoCal, setArquivoCal] = useState<File | null>(null)
  const [formCal, setFormCal] = useState(0)
  const [analise, setAnalise] = useState<AnaliseImpacto | null>(null)
  const [laudosAnalise, setLaudosAnalise] = useState<LaudoDaAnalise[]>([])
  const [marcando, setMarcando] = useState(false)
  const [novaAnalise, setNovaAnalise] = useState(ANALISE_VAZIA)
  const [decisoes, setDecisoes] = useState<Record<string, Decisao>>({})

  const carregar = useCallback(async () => {
    try {
      setAparelhos(await listarAparelhos())
    } catch {
      setErro(t('Não foi possível carregar os aparelhos. Confira a conexão e tente novamente.', 'Could not load the instruments. Check the connection and try again.', 'No fue posible cargar los equipos. Revise la conexión e intente de nuevo.'))
    } finally {
      setCarregando(false)
    }
  }, [])

  useEffect(() => { void carregar() }, [carregar])

  const salvarAparelho = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!profile?.tenant_id) return
    setErro(null); setAviso(null); setSalvando(true)
    try {
      const limpo = (s: string) => s.trim() || null
      await cadastrarAparelho(profile.tenant_id, {
        name: novo.name.trim(), kind: limpo(novo.kind), patrimonio: limpo(novo.patrimonio), manufacturer: limpo(novo.manufacturer),
        model: limpo(novo.model), serial_number: limpo(novo.serial_number), methods: novo.methods,
      })
      setNovo(APARELHO_VAZIO)
      setAviso(t('Aparelho cadastrado. Agora cadastre a calibração dele.', 'Instrument registered. Now register its calibration.', 'Equipo registrado. Ahora registre su calibración.'))
      await carregar()
    } catch (err) {
      setErro(mensagemCadastro(err, t('Não foi possível cadastrar o aparelho. Confira os dados e tente novamente.', 'Could not register the instrument. Check the data and try again.', 'No fue posible registrar el equipo. Revise los datos e intente de nuevo.')))
    } finally {
      setSalvando(false)
    }
  }

  const abrir = async (id: string) => {
    setErro(null); setAviso(null)
    if (aberto === id) return setAberto(null)
    setAberto(id); setCalibracoes([]); setLaudos(null); setNovaCal(CALIBRACAO_VAZIA); setArquivoCal(null); setFormCal((n) => n + 1)
    setAnalise(null); setLaudosAnalise([]); setMarcando(false); setDecisoes({})
    try {
      const [cals, usados] = await Promise.all([listarCalibracoes(id), laudosDoAparelho(id)])
      setCalibracoes(cals); setLaudos(usados)
      if (podeCadastrar) await carregarAnalise(id)
    } catch {
      setErro(t('Não foi possível carregar as calibrações. Tente novamente.', 'Could not load calibrations. Please try again.', 'No fue posible cargar las calibraciones. Intente de nuevo.'))
    }
  }

  const salvarCalibracao = async (e: React.FormEvent, a: Aparelho) => {
    e.preventDefault()
    if (!profile?.tenant_id) return
    setErro(null); setAviso(null)
    if (novaCal.valid_until < novaCal.calibrated_on) return setErro(t('A validade não pode ser antes da data da calibração.', 'Validity cannot be before the calibration date.', 'La validez no puede ser anterior a la fecha de calibración.'))
    setSalvando(true)
    try {
      await cadastrarCalibracao(profile.tenant_id, { instrument_id: a.id, ...novaCal, laboratorio: novaCal.laboratorio.trim(), certificate_number: novaCal.certificate_number.trim() }, arquivoCal)
      setNovaCal(CALIBRACAO_VAZIA); setArquivoCal(null); setFormCal((n) => n + 1)
      setAviso(t('Calibração registrada.', 'Calibration recorded.', 'Calibración registrada.'))
      setCalibracoes(await listarCalibracoes(a.id))
      await carregar()
    } catch (err) {
      setErro(mensagemArquivo(err) ?? mensagemCadastro(err, t('Não foi possível registrar a calibração. Tente novamente.', 'Could not record the calibration. Please try again.', 'No fue posible registrar la calibración. Intente de nuevo.')))
    } finally {
      setSalvando(false)
    }
  }

  const carregarAnalise = async (instrumentId: string) => {
    const ultima = (await analisesDoAparelho(instrumentId))[0] ?? null
    setAnalise(ultima)
    setLaudosAnalise(ultima ? await laudosDaAnalise(ultima.id) : [])
  }

  const iniciarMarcacao = () => {
    // Período padrão: da última calibração feita até hoje
    const ultima = calibracoes.find((c) => c.calibrated_on <= hoje())
    setNovaAnalise({ reason: '', period_start: ultima?.calibrated_on ?? '', period_end: hoje() })
    setMarcando(true); setErro(null); setAviso(null)
  }

  const salvarAnalise = async (e: React.FormEvent, a: Aparelho) => {
    e.preventDefault()
    if (!profile?.tenant_id) return
    setErro(null); setAviso(null)
    if (novaAnalise.period_end < novaAnalise.period_start) return setErro(t('O fim do período não pode ser antes do início.', 'The end of the period cannot be before the start.', 'El fin del período no puede ser anterior al inicio.'))
    setSalvando(true)
    try {
      await abrirAnalise(profile.tenant_id, { instrument_id: a.id, ...novaAnalise, reason: novaAnalise.reason.trim() })
      setMarcando(false)
      setAviso(t('Aparelho marcado como não confiável. Registre a decisão de cada laudo da análise.', 'Instrument marked as unreliable. Record the decision for each report in the analysis.', 'Equipo marcado como no confiable. Registre la decisión de cada informe del análisis.'))
      await carregar()
      await carregarAnalise(a.id)
    } catch (err) {
      setErro(mensagemCadastro(err, t('Não foi possível abrir a análise. Tente novamente.', 'Could not open the analysis. Please try again.', 'No fue posible abrir el análisis. Intente de nuevo.')))
    } finally {
      setSalvando(false)
    }
  }

  const registrarDecisao = async (l: LaudoDaAnalise) => {
    const d = decisoes[l.report_id]
    if (!profile?.tenant_id || !analise || !d?.decision) return
    setErro(null); setAviso(null)
    if (d.justification.trim().length < 10) return setErro(t('Escreva a justificativa com pelo menos 10 letras.', 'Write the justification with at least 10 letters.', 'Escriba la justificación con al menos 10 letras.'))
    setSalvando(true)
    try {
      await decidirLaudo(profile.tenant_id, analise.id, l.report_id, d.decision, d.justification.trim())
      setAviso(d.decision === 'revisar'
        ? t('Decisão registrada. A revisão do laudo foi aberta para o inspetor, do tipo "Aparelho não confiável".', 'Decision recorded. A report revision of type "Unreliable instrument" was opened for the inspector.', 'Decisión registrada. Se abrió la revisión del informe para el inspector, del tipo "Equipo no confiable".')
        : t('Decisão registrada.', 'Decision recorded.', 'Decisión registrada.'))
      await carregarAnalise(analise.instrument_id)
    } catch (err) {
      setErro(mensagemCadastro(err, t('Não foi possível registrar a decisão. Tente novamente.', 'Could not record the decision. Please try again.', 'No fue posible registrar la decisión. Intente de nuevo.')))
    } finally {
      setSalvando(false)
    }
  }

  const mudarSituacao = async (a: Aparelho, situacao: SituacaoAparelho) => {
    setErro(null); setAviso(null)
    try {
      await alterarSituacao(a.id, situacao)
      await carregar()
    } catch (err) {
      setErro(mensagemCadastro(err, t('Não foi possível alterar a situação. Tente novamente.', 'Could not change the status. Please try again.', 'No fue posible cambiar la situación. Intente de nuevo.')))
    }
  }

  const verArquivo = async (caminho: string) => {
    try { await abrirArquivo(caminho) } catch { setErro(t('Não foi possível abrir o arquivo. Tente novamente.', 'Could not open the file. Please try again.', 'No fue posible abrir el archivo. Intente de nuevo.')) }
  }

  const alternarMetodo = (m: ENDMethod) =>
    setNovo((n) => ({ ...n, methods: n.methods.includes(m) ? n.methods.filter((x) => x !== m) : [...n.methods, m] }))

  return (
    <div className="lf-pagina">
      <h1 className="lf-titulo">{t('Aparelhos', 'Instruments', 'Equipos')}</h1>
      <div className="lf-coluna-secoes" style={{ maxWidth: '860px' }}>
        {erro && <p className="lf-alerta" role="alert">{erro}</p>}
        {aviso && <p className="lf-descricao" role="status"><strong>{aviso}</strong></p>}

        {podeCadastrar && (
          <Secao titulo={t('Cadastrar aparelho', 'Register instrument', 'Registrar equipo')} descricao={t('Aparelhos, cabeçotes e padrões usados nos ensaios. O laudo vai mostrar o aparelho com a calibração válida na data do ensaio.', 'Instruments, probes and reference standards used in tests. The report will show the instrument with the calibration valid on the test date.', 'Equipos, palpadores y patrones usados en los ensayos. El informe mostrará el equipo con la calibración válida en la fecha del ensayo.')}>
            <form onSubmit={salvarAparelho} className="lf-coluna">
              <div className="lf-grade">
                <Campo rotulo={t('Descrição', 'Description', 'Descripción')} obrigatorio placeholder={t('Ex: Aparelho de ultrassom 1', 'E.g.: Ultrasonic instrument 1', 'Ej.: Equipo de ultrasonido 1')} valor={novo.name} aoMudar={(v) => setNovo((n) => ({ ...n, name: v }))} />
                <Campo rotulo={t('Tipo', 'Type', 'Tipo')} sugestoes={TIPOS} valor={novo.kind} aoMudar={(v) => setNovo((n) => ({ ...n, kind: v }))} />
                <Campo rotulo={t('Patrimônio', 'Asset number', 'Número de activo')} valor={novo.patrimonio} aoMudar={(v) => setNovo((n) => ({ ...n, patrimonio: v }))} />
                <Campo rotulo={t('Fabricante', 'Manufacturer', 'Fabricante')} valor={novo.manufacturer} aoMudar={(v) => setNovo((n) => ({ ...n, manufacturer: v }))} />
                <Campo rotulo={t('Modelo', 'Model', 'Modelo')} valor={novo.model} aoMudar={(v) => setNovo((n) => ({ ...n, model: v }))} />
                <Campo rotulo={t('Número de série', 'Serial number', 'Número de serie')} valor={novo.serial_number} aoMudar={(v) => setNovo((n) => ({ ...n, serial_number: v }))} />
              </div>
              <fieldset className="lf-fieldset lf-coluna" style={{ gap: '8px' }}>
                <legend className="lf-descricao" style={{ marginBottom: '8px' }}>{t('Métodos em que é usado', 'Methods where it is used', 'Métodos en que se usa')}</legend>
                <div className="lf-linha-botoes">
                  {METODOS.map((m) => (
                    <label key={m} className="lf-etiqueta" style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', minHeight: '32px', cursor: 'pointer' }}>
                      <input type="checkbox" aria-label={`${termo(METHOD_LABELS[m].label)}, ${termo(METHOD_LABELS[m].full)}`} checked={novo.methods.includes(m)} onChange={() => alternarMetodo(m)} style={{ width: '18px', height: '18px' }} />
                      {termo(METHOD_LABELS[m].label)}
                    </label>
                  ))}
                </div>
              </fieldset>
              <button type="submit" className="lf-botao lf-botao-primario" disabled={salvando || !novo.name.trim()}>
                <Plus size={16} strokeWidth={1.75} /> {salvando ? t('Salvando...', 'Saving...', 'Guardando...') : t('Cadastrar aparelho', 'Register instrument', 'Registrar equipo')}
              </button>
            </form>
          </Secao>
        )}

        <Secao titulo={t('Aparelhos da empresa', 'Company instruments', 'Equipos de la empresa')}>
          {carregando ? <p className="lf-descricao">{t('Carregando...', 'Loading...', 'Cargando...')}</p> : aparelhos.length === 0 ? (
            <p className="lf-descricao">{t('Nenhum aparelho cadastrado.', 'No instruments registered.', 'Ningún equipo registrado.')}</p>
          ) : (
            <ul className="lf-lista">
              {aparelhos.map((a) => {
                const cal = situacaoValidade(a.calibration_valid_until)
                const detalhes = [a.kind, a.patrimonio && t(`patrimônio ${a.patrimonio}`, `asset ${a.patrimonio}`, `activo ${a.patrimonio}`), [a.manufacturer, a.model].filter(Boolean).join(' '), a.serial_number && t(`série ${a.serial_number}`, `serial ${a.serial_number}`, `serie ${a.serial_number}`)].filter(Boolean).join(', ')
                return (
                  <li key={a.id} style={{ flexDirection: 'column', alignItems: 'stretch' }}>
                    <div className="lf-linha-topo" style={{ flexDirection: 'row', alignItems: 'center', gap: '8px 16px' }}>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', minWidth: 0, flex: '1 1 240px' }}>
                        <strong>{a.name}</strong>
                        {detalhes && <span className="lf-descricao">{detalhes}</span>}
                        {a.methods.length > 0 && <span className="lf-descricao">Métodos: {a.methods.map((m) => METHOD_LABELS[m]?.label ?? m).join(', ')}</span>}
                        <span className="lf-descricao">Situação: {NOME_SITUACAO[a.situacao]}</span>
                        {cal.vencida || !a.calibration_valid_until
                          ? <span className="lf-alerta" role="status">{a.calibration_valid_until ? t(`Calibração vencida em ${dataDoDia(a.calibration_valid_until)}`, `Calibration expired on ${dataDoDia(a.calibration_valid_until)}`, `Calibración vencida el ${dataDoDia(a.calibration_valid_until)}`) : t('Sem calibração cadastrada', 'No calibration registered', 'Sin calibración registrada')}</span>
                          : <span className="lf-descricao">{cal.perto ? <strong>Calibração: {cal.texto.toLowerCase()}</strong> : `${t('Calibração', 'Calibration', 'Calibración')} ${a.calibration_certificate ?? ''}: ${cal.texto.toLowerCase()}`}</span>}
                      </div>
                      <button type="button" className="lf-botao" aria-expanded={aberto === a.id} onClick={() => void abrir(a.id)}>
                        <Gauge size={16} strokeWidth={1.75} /> {aberto === a.id ? t('Fechar', 'Close', 'Cerrar') : t('Calibrações', 'Calibrations', 'Calibraciones')}
                      </button>
                    </div>

                    {aberto === a.id && (
                      <div className="lf-linha">
                        {podeCadastrar && (
                          <Selecao rotulo={t('Situação do aparelho', 'Instrument status', 'Situación del equipo')} valor={a.situacao} aoMudar={(v) => void mudarSituacao(a, v as SituacaoAparelho)}
                            opcoes={[...(a.situacao === 'nao_confiavel' ? ['nao_confiavel' as const] : []), ...SITUACOES_ESCOLHA].map((s) => ({ valor: s, rotulo: NOME_SITUACAO[s] }))} />
                        )}
                        {podeCadastrar && a.situacao !== 'nao_confiavel' && !marcando && (
                          <button type="button" className="lf-botao" onClick={iniciarMarcacao}>
                            <AlertTriangle size={16} strokeWidth={1.75} /> {t('Marcar como não confiável', 'Mark as unreliable', 'Marcar como no confiable')}
                          </button>
                        )}
                        {podeCadastrar && marcando && (
                          <form onSubmit={(e) => void salvarAnalise(e, a)} className="lf-coluna">
                            <strong>{t('Marcar como não confiável', 'Mark as unreliable', 'Marcar como no confiable')}</strong>
                            <p className="lf-descricao">{t('Abre a análise de impacto: os laudos emitidos com este aparelho no período entram na lista para você decidir um por um. Depois de registrada, a análise não pode ser alterada.', 'Opens the impact analysis: reports issued with this instrument in the period go on a list for you to decide one by one. Once recorded, the analysis cannot be changed.', 'Abre el análisis de impacto: los informes emitidos con este equipo en el período entran en la lista para que usted decida uno por uno. Una vez registrado, el análisis no puede modificarse.')}</p>
                            <AreaTexto rotulo={t('Motivo (obrigatório)', 'Reason (required)', 'Motivo (obligatorio)')} linhas={2} placeholder={t('Ex: aparelho caiu na obra; padrão fora da tolerância na verificação', 'E.g.: instrument fell on site; standard out of tolerance at verification', 'Ej.: el equipo cayó en la obra; patrón fuera de tolerancia en la verificación')} valor={novaAnalise.reason} aoMudar={(v) => setNovaAnalise((n) => ({ ...n, reason: v }))} />
                            <div className="lf-grade">
                              <Campo rotulo={t('Período: de', 'Period: from', 'Período: de')} tipo="date" obrigatorio valor={novaAnalise.period_start} aoMudar={(v) => setNovaAnalise((n) => ({ ...n, period_start: v }))} />
                              <Campo rotulo={t('Até', 'To', 'Hasta')} tipo="date" obrigatorio valor={novaAnalise.period_end} aoMudar={(v) => setNovaAnalise((n) => ({ ...n, period_end: v }))} />
                            </div>
                            <p className="lf-descricao">{t('O período já vem da última calibração até hoje. Ajuste se souber quando o problema começou.', 'The period defaults from the last calibration until today. Adjust it if you know when the problem started.', 'El período ya viene de la última calibración hasta hoy. Ajústelo si sabe cuándo empezó el problema.')}</p>
                            <div className="lf-linha-botoes">
                              <button type="button" className="lf-botao" onClick={() => setMarcando(false)}>{t('Cancelar', 'Cancel', 'Cancelar')}</button>
                              <button type="submit" className="lf-botao lf-botao-primario" disabled={salvando || novaAnalise.reason.trim().length < 10}>
                                {salvando ? t('Salvando...', 'Saving...', 'Guardando...') : t('Marcar e abrir análise', 'Mark and open analysis', 'Marcar y abrir análisis')}
                              </button>
                            </div>
                          </form>
                        )}

                        {podeCadastrar && analise && (
                          <div className="lf-coluna" style={{ gap: '8px', marginBottom: '16px' }}>
                            <strong>Análise de impacto{a.situacao === 'nao_confiavel' ? '' : ' (última)'}</strong>
                            <span className="lf-descricao">Motivo: {analise.reason}</span>
                            <span className="lf-descricao">Período: {dataDoDia(analise.period_start)} a {dataDoDia(analise.period_end)}, aberta em {dataDoDia(analise.created_at.slice(0, 10))}</span>
                            {laudosAnalise.length === 0 ? <p className="lf-descricao">{t('Nenhum laudo emitido com este aparelho no período.', 'No reports issued with this instrument in the period.', 'Ningún informe emitido con este equipo en el período.')}</p> : (
                              <>
                                {laudosAnalise.some((l) => !l.decision)
                                  ? <p className="lf-alerta" role="status">Falta decidir {laudosAnalise.filter((l) => !l.decision).length} de {laudosAnalise.length} {laudosAnalise.length === 1 ? 'laudo' : 'laudos'}. O aparelho só muda de situação depois de todos decididos.</p>
                                  : <p className="lf-descricao">{t('Todos os laudos da análise têm decisão.', 'All reports in the analysis have a decision.', 'Todos los informes del análisis tienen decisión.')}</p>}
                                <ul className="lf-lista">
                                  {laudosAnalise.map((l) => {
                                    const d = decisoes[l.report_id] ?? { decision: '', justification: '' }
                                    const mudar = (p: Partial<Decisao>) => setDecisoes((x) => ({ ...x, [l.report_id]: { ...d, ...p } }))
                                    return (
                                      <li key={l.report_id} style={{ flexDirection: 'column', alignItems: 'stretch' }}>
                                        <div>
                                          <strong>{l.report_number ? `${l.report_number} rev. ${l.revision}` : t('Laudo sem número', 'Report without number', 'Informe sin número')}{l.equipment_tag ? `, ${l.equipment_tag}` : ''}</strong>
                                          <span className="lf-descricao">Ensaio em {dataDoDia(l.inspection_date)}</span>
                                          {l.decision && (
                                            <span className="lf-descricao">
                                              <strong>{l.decision === 'revisar' ? t('Revisar: revisão aberta para o inspetor', 'Review: revision opened for the inspector', 'Revisar: revisión abierta para el inspector') : t('Sem impacto', 'No impact', 'Sin impacto')}</strong>. {l.justification}
                                            </span>
                                          )}
                                        </div>
                                        {!l.decision && (
                                          <div className="lf-coluna" style={{ gap: '8px' }}>
                                            <Selecao rotulo={t('Decisão', 'Decision', 'Decisión')} valor={d.decision} vazio="Escolha" aoMudar={(v) => mudar({ decision: v as Decisao['decision'] })}
                                              opcoes={[{ valor: 'sem_impacto', rotulo: t('Sem impacto', 'No impact', 'Sin impacto') }, { valor: 'revisar', rotulo: t('Revisar (abre revisão do laudo)', 'Review (opens report revision)', 'Revisar (abre revisión del informe)') }]} />
                                            <AreaTexto rotulo={t('Justificativa (obrigatória)', 'Justification (required)', 'Justificación (obligatoria)')} linhas={2} valor={d.justification} aoMudar={(v) => mudar({ justification: v })}
                                              placeholder={d.decision === 'revisar' ? t('Vira o motivo da revisão do laudo', 'Becomes the reason for the report revision', 'Se convierte en el motivo de la revisión del informe') : t('Ex: espessuras conferidas com outro aparelho calibrado', 'E.g.: thicknesses checked with another calibrated instrument', 'Ej.: espesores verificados con otro equipo calibrado')} />
                                            <button type="button" className="lf-botao lf-botao-primario" disabled={salvando || !d.decision || d.justification.trim().length < 10} onClick={() => void registrarDecisao(l)}>
                                              {salvando ? t('Salvando...', 'Saving...', 'Guardando...') : t('Registrar decisão', 'Record decision', 'Registrar decisión')}
                                            </button>
                                          </div>
                                        )}
                                      </li>
                                    )
                                  })}
                                </ul>
                              </>
                            )}
                          </div>
                        )}

                        <strong>{t('Histórico de calibrações', 'Calibration history', 'Historial de calibraciones')}</strong>
                        {calibracoes.length === 0 ? <p className="lf-descricao">{t('Nenhuma calibração registrada.', 'No calibrations recorded.', 'Ninguna calibración registrada.')}</p> : (
                          <ul className="lf-lista">
                            {calibracoes.map((c, i) => (
                              <li key={c.id}>
                                <div>
                                  <strong>Certificado {c.certificate_number}{i === 0 ? ' (vigente)' : ''}</strong>
                                  <span className="lf-descricao">{c.laboratorio}, calibrado em {dataDoDia(c.calibrated_on)}, válido até {dataDoDia(c.valid_until)}</span>
                                </div>
                                {c.file_path && (
                                  <button type="button" className="lf-botao" onClick={() => void verArquivo(c.file_path!)} aria-label={`Ver certificado ${c.certificate_number}`}>
                                    <FileText size={16} strokeWidth={1.75} /> {t('Ver certificado', 'View certificate', 'Ver certificado')}
                                  </button>
                                )}
                              </li>
                            ))}
                          </ul>
                        )}

                        <strong>{t('Laudos feitos com este aparelho', 'Reports made with this instrument', 'Informes hechos con este equipo')}</strong>
                        {laudos === null ? <p className="lf-descricao">{t('Carregando...', 'Loading...', 'Cargando...')}</p> : laudos.length === 0 ? (
                          <p className="lf-descricao">{t('Nenhum laudo enviado com este aparelho.', 'No reports submitted with this instrument.', 'Ningún informe enviado con este equipo.')}</p>
                        ) : (
                          <ul className="lf-lista">
                            {laudos.map((l) => (
                              <li key={l.id}>
                                <div>
                                  <strong>{l.report_number ? `${l.report_number} rev. ${l.revision}` : t('Laudo sem número', 'Report without number', 'Informe sin número')}{l.equipment_tag ? `, ${l.equipment_tag}` : ''}</strong>
                                  <span className="lf-descricao">Ensaio em {l.inspection_date ? dataDoDia(l.inspection_date) : t('data não informada', 'date not provided', 'fecha no informada')}, {NOME_STATUS[l.status] ?? l.status}</span>
                                </div>
                              </li>
                            ))}
                          </ul>
                        )}

                        {podeCadastrar && (
                          <form key={formCal} onSubmit={(e) => void salvarCalibracao(e, a)} className="lf-coluna">
                            <strong>{t('Nova calibração', 'New calibration', 'Nueva calibración')}</strong>
                            <div className="lf-grade">
                              <Campo rotulo={t('Laboratório', 'Laboratory', 'Laboratorio')} obrigatorio valor={novaCal.laboratorio} aoMudar={(v) => setNovaCal((c) => ({ ...c, laboratorio: v }))} />
                              <Campo rotulo={t('Nº do certificado', 'Certificate no.', 'N.º del certificado')} obrigatorio valor={novaCal.certificate_number} aoMudar={(v) => setNovaCal((c) => ({ ...c, certificate_number: v }))} />
                              <Campo rotulo={t('Data da calibração', 'Calibration date', 'Fecha de calibración')} tipo="date" obrigatorio valor={novaCal.calibrated_on} aoMudar={(v) => setNovaCal((c) => ({ ...c, calibrated_on: v }))} />
                              <Campo rotulo={t('Válida até', 'Valid until', 'Válida hasta')} tipo="date" obrigatorio valor={novaCal.valid_until} aoMudar={(v) => setNovaCal((c) => ({ ...c, valid_until: v }))} />
                              <CampoArquivo rotulo={t('Certificado (PDF ou foto, opcional)', 'Certificate (PDF or photo, optional)', 'Certificado (PDF o foto, opcional)')} aceita={ACEITA_ARQUIVO} arquivo={arquivoCal} aoMudar={setArquivoCal} />
                            </div>
                            <p className="lf-descricao">{t('Depois de registrada, a calibração não pode ser alterada nem apagada.', 'Once recorded, the calibration cannot be changed or deleted.', 'Una vez registrada, la calibración no puede modificarse ni borrarse.')}</p>
                            <button type="submit" className="lf-botao lf-botao-primario" disabled={salvando}>
                              <Plus size={16} strokeWidth={1.75} /> {salvando ? t('Salvando...', 'Saving...', 'Guardando...') : t('Registrar calibração', 'Record calibration', 'Registrar calibración')}
                            </button>
                          </form>
                        )}
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
        </Secao>
      </div>
    </div>
  )
}
