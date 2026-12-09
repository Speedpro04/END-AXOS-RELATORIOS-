import React, { useCallback, useEffect, useState } from 'react'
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

const TIPOS = ['Aparelho de ultrassom', 'Cabeçote', 'Bloco padrão', 'Medidor de espessura', 'Yoke', 'Fonte de radiação', 'Aparelho de correntes parasitas', 'Termômetro', 'Luxímetro', 'Manômetro']
const METODOS = Object.keys(METHOD_LABELS) as ENDMethod[]
const APARELHO_VAZIO = { name: '', kind: '', patrimonio: '', manufacturer: '', model: '', serial_number: '', methods: [] as ENDMethod[] }
const CALIBRACAO_VAZIA = { laboratorio: '', certificate_number: '', calibrated_on: '', valid_until: '' }
// "Não confiável" só pela análise de impacto (botão próprio)
const SITUACOES_ESCOLHA: SituacaoAparelho[] = ['em_uso', 'em_calibracao', 'fora_de_uso']
const NOME_STATUS: Record<string, string> = {
  draft: 'rascunho', submitted: 'em revisão', returned: 'devolvido', approved: 'aprovado',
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
      setErro('Não foi possível carregar os aparelhos. Confira a conexão e tente novamente.')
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
      setAviso('Aparelho cadastrado. Agora cadastre a calibração dele.')
      await carregar()
    } catch (err) {
      setErro(mensagemCadastro(err, 'Não foi possível cadastrar o aparelho. Confira os dados e tente novamente.'))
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
      setErro('Não foi possível carregar as calibrações. Tente novamente.')
    }
  }

  const salvarCalibracao = async (e: React.FormEvent, a: Aparelho) => {
    e.preventDefault()
    if (!profile?.tenant_id) return
    setErro(null); setAviso(null)
    if (novaCal.valid_until < novaCal.calibrated_on) return setErro('A validade não pode ser antes da data da calibração.')
    setSalvando(true)
    try {
      await cadastrarCalibracao(profile.tenant_id, { instrument_id: a.id, ...novaCal, laboratorio: novaCal.laboratorio.trim(), certificate_number: novaCal.certificate_number.trim() }, arquivoCal)
      setNovaCal(CALIBRACAO_VAZIA); setArquivoCal(null); setFormCal((n) => n + 1)
      setAviso('Calibração registrada.')
      setCalibracoes(await listarCalibracoes(a.id))
      await carregar()
    } catch (err) {
      setErro(mensagemArquivo(err) ?? mensagemCadastro(err, 'Não foi possível registrar a calibração. Tente novamente.'))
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
    if (novaAnalise.period_end < novaAnalise.period_start) return setErro('O fim do período não pode ser antes do início.')
    setSalvando(true)
    try {
      await abrirAnalise(profile.tenant_id, { instrument_id: a.id, ...novaAnalise, reason: novaAnalise.reason.trim() })
      setMarcando(false)
      setAviso('Aparelho marcado como não confiável. Registre a decisão de cada laudo da análise.')
      await carregar()
      await carregarAnalise(a.id)
    } catch (err) {
      setErro(mensagemCadastro(err, 'Não foi possível abrir a análise. Tente novamente.'))
    } finally {
      setSalvando(false)
    }
  }

  const registrarDecisao = async (l: LaudoDaAnalise) => {
    const d = decisoes[l.report_id]
    if (!profile?.tenant_id || !analise || !d?.decision) return
    setErro(null); setAviso(null)
    if (d.justification.trim().length < 10) return setErro('Escreva a justificativa com pelo menos 10 letras.')
    setSalvando(true)
    try {
      await decidirLaudo(profile.tenant_id, analise.id, l.report_id, d.decision, d.justification.trim())
      setAviso(d.decision === 'revisar'
        ? 'Decisão registrada. A revisão do laudo foi aberta para o inspetor, do tipo "Aparelho não confiável".'
        : 'Decisão registrada.')
      await carregarAnalise(analise.instrument_id)
    } catch (err) {
      setErro(mensagemCadastro(err, 'Não foi possível registrar a decisão. Tente novamente.'))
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
      setErro(mensagemCadastro(err, 'Não foi possível alterar a situação. Tente novamente.'))
    }
  }

  const verArquivo = async (caminho: string) => {
    try { await abrirArquivo(caminho) } catch { setErro('Não foi possível abrir o arquivo. Tente novamente.') }
  }

  const alternarMetodo = (m: ENDMethod) =>
    setNovo((n) => ({ ...n, methods: n.methods.includes(m) ? n.methods.filter((x) => x !== m) : [...n.methods, m] }))

  return (
    <div className="lf-pagina">
      <h1 className="lf-titulo">Aparelhos</h1>
      <div className="lf-coluna-secoes" style={{ maxWidth: '860px' }}>
        {erro && <p className="lf-alerta" role="alert">{erro}</p>}
        {aviso && <p className="lf-descricao" role="status"><strong>{aviso}</strong></p>}

        {podeCadastrar && (
          <Secao titulo="Cadastrar aparelho" descricao="Aparelhos, cabeçotes e padrões usados nos ensaios. O laudo vai mostrar o aparelho com a calibração válida na data do ensaio.">
            <form onSubmit={salvarAparelho} className="lf-coluna">
              <div className="lf-grade">
                <Campo rotulo="Descrição" obrigatorio placeholder="Ex: Aparelho de ultrassom 1" valor={novo.name} aoMudar={(v) => setNovo((n) => ({ ...n, name: v }))} />
                <Campo rotulo="Tipo" sugestoes={TIPOS} valor={novo.kind} aoMudar={(v) => setNovo((n) => ({ ...n, kind: v }))} />
                <Campo rotulo="Patrimônio" valor={novo.patrimonio} aoMudar={(v) => setNovo((n) => ({ ...n, patrimonio: v }))} />
                <Campo rotulo="Fabricante" valor={novo.manufacturer} aoMudar={(v) => setNovo((n) => ({ ...n, manufacturer: v }))} />
                <Campo rotulo="Modelo" valor={novo.model} aoMudar={(v) => setNovo((n) => ({ ...n, model: v }))} />
                <Campo rotulo="Número de série" valor={novo.serial_number} aoMudar={(v) => setNovo((n) => ({ ...n, serial_number: v }))} />
              </div>
              <fieldset className="lf-fieldset lf-coluna" style={{ gap: '8px' }}>
                <legend className="lf-descricao" style={{ marginBottom: '8px' }}>Métodos em que é usado</legend>
                <div className="lf-linha-botoes">
                  {METODOS.map((m) => (
                    <label key={m} className="lf-etiqueta" style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', minHeight: '32px', cursor: 'pointer' }}>
                      <input type="checkbox" aria-label={`${METHOD_LABELS[m].label}, ${METHOD_LABELS[m].full}`} checked={novo.methods.includes(m)} onChange={() => alternarMetodo(m)} style={{ width: '18px', height: '18px' }} />
                      {METHOD_LABELS[m].label}
                    </label>
                  ))}
                </div>
              </fieldset>
              <button type="submit" className="lf-botao lf-botao-primario" disabled={salvando || !novo.name.trim()}>
                <Plus size={16} strokeWidth={1.75} /> {salvando ? 'Salvando...' : 'Cadastrar aparelho'}
              </button>
            </form>
          </Secao>
        )}

        <Secao titulo="Aparelhos da empresa">
          {carregando ? <p className="lf-descricao">Carregando...</p> : aparelhos.length === 0 ? (
            <p className="lf-descricao">Nenhum aparelho cadastrado.</p>
          ) : (
            <ul className="lf-lista">
              {aparelhos.map((a) => {
                const cal = situacaoValidade(a.calibration_valid_until)
                const detalhes = [a.kind, a.patrimonio && `patrimônio ${a.patrimonio}`, [a.manufacturer, a.model].filter(Boolean).join(' '), a.serial_number && `série ${a.serial_number}`].filter(Boolean).join(', ')
                return (
                  <li key={a.id} style={{ flexDirection: 'column', alignItems: 'stretch' }}>
                    <div className="lf-linha-topo" style={{ flexDirection: 'row', alignItems: 'center', gap: '8px 16px' }}>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', minWidth: 0, flex: '1 1 240px' }}>
                        <strong>{a.name}</strong>
                        {detalhes && <span className="lf-descricao">{detalhes}</span>}
                        {a.methods.length > 0 && <span className="lf-descricao">Métodos: {a.methods.map((m) => METHOD_LABELS[m]?.label ?? m).join(', ')}</span>}
                        <span className="lf-descricao">Situação: {NOME_SITUACAO[a.situacao]}</span>
                        {cal.vencida || !a.calibration_valid_until
                          ? <span className="lf-alerta" role="status">{a.calibration_valid_until ? `Calibração vencida em ${dataDoDia(a.calibration_valid_until)}` : 'Sem calibração cadastrada'}</span>
                          : <span className="lf-descricao">{cal.perto ? <strong>Calibração: {cal.texto.toLowerCase()}</strong> : `Calibração ${a.calibration_certificate ?? ''}: ${cal.texto.toLowerCase()}`}</span>}
                      </div>
                      <button type="button" className="lf-botao" aria-expanded={aberto === a.id} onClick={() => void abrir(a.id)}>
                        <Gauge size={16} strokeWidth={1.75} /> {aberto === a.id ? 'Fechar' : 'Calibrações'}
                      </button>
                    </div>

                    {aberto === a.id && (
                      <div className="lf-linha">
                        {podeCadastrar && (
                          <Selecao rotulo="Situação do aparelho" valor={a.situacao} aoMudar={(v) => void mudarSituacao(a, v as SituacaoAparelho)}
                            opcoes={[...(a.situacao === 'nao_confiavel' ? ['nao_confiavel' as const] : []), ...SITUACOES_ESCOLHA].map((s) => ({ valor: s, rotulo: NOME_SITUACAO[s] }))} />
                        )}
                        {podeCadastrar && a.situacao !== 'nao_confiavel' && !marcando && (
                          <button type="button" className="lf-botao" onClick={iniciarMarcacao}>
                            <AlertTriangle size={16} strokeWidth={1.75} /> Marcar como não confiável
                          </button>
                        )}
                        {podeCadastrar && marcando && (
                          <form onSubmit={(e) => void salvarAnalise(e, a)} className="lf-coluna">
                            <strong>Marcar como não confiável</strong>
                            <p className="lf-descricao">Abre a análise de impacto: os laudos emitidos com este aparelho no período entram na lista para você decidir um por um. Depois de registrada, a análise não pode ser alterada.</p>
                            <AreaTexto rotulo="Motivo (obrigatório)" linhas={2} placeholder="Ex: aparelho caiu na obra; padrão fora da tolerância na verificação" valor={novaAnalise.reason} aoMudar={(v) => setNovaAnalise((n) => ({ ...n, reason: v }))} />
                            <div className="lf-grade">
                              <Campo rotulo="Período: de" tipo="date" obrigatorio valor={novaAnalise.period_start} aoMudar={(v) => setNovaAnalise((n) => ({ ...n, period_start: v }))} />
                              <Campo rotulo="Até" tipo="date" obrigatorio valor={novaAnalise.period_end} aoMudar={(v) => setNovaAnalise((n) => ({ ...n, period_end: v }))} />
                            </div>
                            <p className="lf-descricao">O período já vem da última calibração até hoje. Ajuste se souber quando o problema começou.</p>
                            <div className="lf-linha-botoes">
                              <button type="button" className="lf-botao" onClick={() => setMarcando(false)}>Cancelar</button>
                              <button type="submit" className="lf-botao lf-botao-primario" disabled={salvando || novaAnalise.reason.trim().length < 10}>
                                {salvando ? 'Salvando...' : 'Marcar e abrir análise'}
                              </button>
                            </div>
                          </form>
                        )}

                        {podeCadastrar && analise && (
                          <div className="lf-coluna" style={{ gap: '8px', marginBottom: '16px' }}>
                            <strong>Análise de impacto{a.situacao === 'nao_confiavel' ? '' : ' (última)'}</strong>
                            <span className="lf-descricao">Motivo: {analise.reason}</span>
                            <span className="lf-descricao">Período: {dataDoDia(analise.period_start)} a {dataDoDia(analise.period_end)}, aberta em {dataDoDia(analise.created_at.slice(0, 10))}</span>
                            {laudosAnalise.length === 0 ? <p className="lf-descricao">Nenhum laudo emitido com este aparelho no período.</p> : (
                              <>
                                {laudosAnalise.some((l) => !l.decision)
                                  ? <p className="lf-alerta" role="status">Falta decidir {laudosAnalise.filter((l) => !l.decision).length} de {laudosAnalise.length} {laudosAnalise.length === 1 ? 'laudo' : 'laudos'}. O aparelho só muda de situação depois de todos decididos.</p>
                                  : <p className="lf-descricao">Todos os laudos da análise têm decisão.</p>}
                                <ul className="lf-lista">
                                  {laudosAnalise.map((l) => {
                                    const d = decisoes[l.report_id] ?? { decision: '', justification: '' }
                                    const mudar = (p: Partial<Decisao>) => setDecisoes((x) => ({ ...x, [l.report_id]: { ...d, ...p } }))
                                    return (
                                      <li key={l.report_id} style={{ flexDirection: 'column', alignItems: 'stretch' }}>
                                        <div>
                                          <strong>{l.report_number ? `${l.report_number} rev. ${l.revision}` : 'Laudo sem número'}{l.equipment_tag ? `, ${l.equipment_tag}` : ''}</strong>
                                          <span className="lf-descricao">Ensaio em {dataDoDia(l.inspection_date)}</span>
                                          {l.decision && (
                                            <span className="lf-descricao">
                                              <strong>{l.decision === 'revisar' ? 'Revisar: revisão aberta para o inspetor' : 'Sem impacto'}</strong>. {l.justification}
                                            </span>
                                          )}
                                        </div>
                                        {!l.decision && (
                                          <div className="lf-coluna" style={{ gap: '8px' }}>
                                            <Selecao rotulo="Decisão" valor={d.decision} vazio="Escolha" aoMudar={(v) => mudar({ decision: v as Decisao['decision'] })}
                                              opcoes={[{ valor: 'sem_impacto', rotulo: 'Sem impacto' }, { valor: 'revisar', rotulo: 'Revisar (abre revisão do laudo)' }]} />
                                            <AreaTexto rotulo="Justificativa (obrigatória)" linhas={2} valor={d.justification} aoMudar={(v) => mudar({ justification: v })}
                                              placeholder={d.decision === 'revisar' ? 'Vira o motivo da revisão do laudo' : 'Ex: espessuras conferidas com outro aparelho calibrado'} />
                                            <button type="button" className="lf-botao lf-botao-primario" disabled={salvando || !d.decision || d.justification.trim().length < 10} onClick={() => void registrarDecisao(l)}>
                                              {salvando ? 'Salvando...' : 'Registrar decisão'}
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

                        <strong>Histórico de calibrações</strong>
                        {calibracoes.length === 0 ? <p className="lf-descricao">Nenhuma calibração registrada.</p> : (
                          <ul className="lf-lista">
                            {calibracoes.map((c, i) => (
                              <li key={c.id}>
                                <div>
                                  <strong>Certificado {c.certificate_number}{i === 0 ? ' (vigente)' : ''}</strong>
                                  <span className="lf-descricao">{c.laboratorio}, calibrado em {dataDoDia(c.calibrated_on)}, válido até {dataDoDia(c.valid_until)}</span>
                                </div>
                                {c.file_path && (
                                  <button type="button" className="lf-botao" onClick={() => void verArquivo(c.file_path!)} aria-label={`Ver certificado ${c.certificate_number}`}>
                                    <FileText size={16} strokeWidth={1.75} /> Ver certificado
                                  </button>
                                )}
                              </li>
                            ))}
                          </ul>
                        )}

                        <strong>Laudos feitos com este aparelho</strong>
                        {laudos === null ? <p className="lf-descricao">Carregando...</p> : laudos.length === 0 ? (
                          <p className="lf-descricao">Nenhum laudo enviado com este aparelho.</p>
                        ) : (
                          <ul className="lf-lista">
                            {laudos.map((l) => (
                              <li key={l.id}>
                                <div>
                                  <strong>{l.report_number ? `${l.report_number} rev. ${l.revision}` : 'Laudo sem número'}{l.equipment_tag ? `, ${l.equipment_tag}` : ''}</strong>
                                  <span className="lf-descricao">Ensaio em {l.inspection_date ? dataDoDia(l.inspection_date) : 'data não informada'}, {NOME_STATUS[l.status] ?? l.status}</span>
                                </div>
                              </li>
                            ))}
                          </ul>
                        )}

                        {podeCadastrar && (
                          <form key={formCal} onSubmit={(e) => void salvarCalibracao(e, a)} className="lf-coluna">
                            <strong>Nova calibração</strong>
                            <div className="lf-grade">
                              <Campo rotulo="Laboratório" obrigatorio valor={novaCal.laboratorio} aoMudar={(v) => setNovaCal((c) => ({ ...c, laboratorio: v }))} />
                              <Campo rotulo="Nº do certificado" obrigatorio valor={novaCal.certificate_number} aoMudar={(v) => setNovaCal((c) => ({ ...c, certificate_number: v }))} />
                              <Campo rotulo="Data da calibração" tipo="date" obrigatorio valor={novaCal.calibrated_on} aoMudar={(v) => setNovaCal((c) => ({ ...c, calibrated_on: v }))} />
                              <Campo rotulo="Válida até" tipo="date" obrigatorio valor={novaCal.valid_until} aoMudar={(v) => setNovaCal((c) => ({ ...c, valid_until: v }))} />
                              <CampoArquivo rotulo="Certificado (PDF ou foto, opcional)" aceita={ACEITA_ARQUIVO} arquivo={arquivoCal} aoMudar={setArquivoCal} />
                            </div>
                            <p className="lf-descricao">Depois de registrada, a calibração não pode ser alterada nem apagada.</p>
                            <button type="submit" className="lf-botao lf-botao-primario" disabled={salvando}>
                              <Plus size={16} strokeWidth={1.75} /> {salvando ? 'Salvando...' : 'Registrar calibração'}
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
