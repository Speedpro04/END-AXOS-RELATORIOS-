import React, { useMemo, useState } from 'react'
import { campoNoIdioma, termo } from '../termos'
import { Plus, Trash2 } from 'lucide-react'
import { METHOD_LABELS, type ENDMethod, type InspectionReport } from '../types/inspection'
import {
  TIPOS_DEFEITO,
  paraNumero,
  resumirMedicoes,
  separarMedicoes,
  type AparelhoEnsaio,
  type DadosPaut,
  type IdentificacaoEnsaio,
  type IndicacaoPaut,
} from '../types/laudoEnsaio'
import { useAuth } from '../contexts/AuthContext'
import { ObraEscopoVinculo } from '../components/laudo/ObraEscopoVinculo'
import { FluxoLaudo } from '../components/laudo/FluxoLaudo'
import {
  AreaTexto,
  BlocoConclusao,
  BlocoFotos,
  BlocoIdentificacao,
  BlocoResponsavel,
  EscolhaAparelhos,
  CabecalhoLaudo,
  Campo,
  Linhas,
  Secao,
  Selecao,
  baseInicial,
  identificacaoInicial,
  usePreencherDaObra,
  useCadastrosDoLaudo,
  useFotos,
} from '../components/laudo/CamposLaudo'
import { t } from '../i18n'

const METHOD: ENDMethod = 'PAUT'

interface LaudoPageProps {
  onBack: () => void
  onSave: (report: Partial<InspectionReport>) => Promise<void>
  initialReport?: InspectionReport | null
  siteId?: string | null
}

const novaIndicacao = (): IndicacaoPaut => ({
  id: crypto.randomUUID(), identificacao: '', posicao: '', comprimento: '', profundidade: '', tipoDefeito: '', resultado: '',
})

const formatar = (n: number | null) => (n === null ? '—' : `${n.toFixed(2).replace('.', ',')} mm`)

type Especifico = Omit<DadosPaut, 'esquema' | 'fotos' | keyof IdentificacaoEnsaio | keyof AparelhoEnsaio>

export const PAUTPage: React.FC<LaudoPageProps> = ({ onBack, onSave, initialReport, siteId }) => {
  const { profile } = useAuth()
  const salvo = initialReport?.technicalData as Partial<DadosPaut> | undefined
  const [base, setBase] = useState(() => baseInicial(METHOD, initialReport, profile?.full_name))
  const [ident, setIdent] = useState(() => identificacaoInicial(salvo))
  usePreencherDaObra(!initialReport, siteId, setIdent)
  const [aparelho, setAparelho] = useState<AparelhoEnsaio>({
    aparelhoFabricante: salvo?.aparelhoFabricante ?? '',
    aparelhoModelo: salvo?.aparelhoModelo ?? '',
    aparelhoSerie: salvo?.aparelhoSerie ?? '',
  })
  const [dados, setDados] = useState<Especifico>({
    modo: salvo?.modo ?? 'solda',
    sonda: salvo?.sonda ?? '',
    cunha: salvo?.cunha ?? '',
    ganhoPrimario: salvo?.ganhoPrimario ?? '',
    ganhoVarredura: salvo?.ganhoVarredura ?? '',
    ganhoAvaliacao: salvo?.ganhoAvaliacao ?? '',
    tipoJunta: salvo?.tipoJunta ?? '',
    diametroExterno: salvo?.diametroExterno ?? '',
    espessura: salvo?.espessura ?? '',
    indicacoes: salvo?.indicacoes ?? [],
    tubo: salvo?.tubo ?? '',
    espessuraNominal: salvo?.espessuraNominal ?? '',
    comprimentoVarredura: salvo?.comprimentoVarredura ?? '',
    espessuraMinima: salvo?.espessuraMinima ?? '',
    medicoes: salvo?.medicoes ?? [],
  })
  const fotos = useFotos(salvo?.fotos)
  const cadastros = useCadastrosDoLaudo()
  const [colagem, setColagem] = useState('')
  const [salvando, setSalvando] = useState(false)
  const [bloqueado, setBloqueado] = useState(false)
  const [erro, setErro] = useState<string | null>(null)

  const mudarBase = (parcial: Partial<typeof base>) => setBase((b) => ({ ...b, ...parcial }))
  const mudar = (parcial: Partial<Especifico>) => setDados((d) => ({ ...d, ...parcial }))
  const emSolda = dados.modo === 'solda'
  const resumo = useMemo(() => resumirMedicoes(dados.medicoes, dados.espessuraMinima), [dados.medicoes, dados.espessuraMinima])
  const abaixo = useMemo(() => new Set(resumo.abaixoDoLimite), [resumo.abaixoDoLimite])
  const temReprovada = emSolda ? dados.indicacoes.some((i) => i.resultado === 'R') : resumo.abaixoDoLimite.length > 0

  const incluirColagem = () => {
    const valores = separarMedicoes(colagem)
    if (valores.length === 0) return
    mudar({ medicoes: [...dados.medicoes, ...valores] })
    setColagem('')
  }

  const salvar = async (e: React.FormEvent) => {
    e.preventDefault()
    setSalvando(true)
    setErro(null)
    try {
      const fotosSalvas = await fotos.persistir(base.id)
      const tecnico: DadosPaut & { observacoes: string; conclusao: string } = {
        ...salvo,
        esquema: 'paut-v1',
        ...ident,
        ...aparelho,
        ...dados,
        observacoes: base.observacoes,
        conclusao: base.veredito,
        fotos: fotosSalvas,
      }
      await onSave({
        id: base.id,
        method: METHOD,
        title: `${termo(METHOD_LABELS[METHOD].full)} ${emSolda ? t('em solda', 'on weld', 'en soldadura') : t('de espessura', 'for thickness', 'de espesor')}: ${base.equipmentTag}`,
        equipmentTag: base.equipmentTag.toUpperCase(),
        unitArea: base.local,
        inspectorName: base.inspetor,
        inspectorSNQC: base.snqc,
        qualificationId: base.qualificacaoId,
        procedureId: base.procedimentoId,
        instrumentIds: base.aparelhoIds,
        normProcedure: base.norma,
        acceptanceCriteria: base.criterio,
        status: base.veredito,
        findingsCount: emSolda ? dados.indicacoes.length : resumo.abaixoDoLimite.length,
        summary: base.parecer,
        date: base.data,
        technicalData: tecnico,
        linhaId: base.linhaId,
        quantidadeInspecionada: base.quantidadeInspecionada,
        quantidadeAprovada: base.quantidadeAprovada,
        quantidadeReprovada: base.quantidadeReprovada,
        pdfLanguage: base.idiomaPdf,
      })
      onBack()
    } catch {
      setErro(t('Não foi possível registrar o laudo. Confira o espaço do aparelho e tente novamente.', 'Could not save the report. Check the device storage and try again.', 'No fue posible registrar el informe. Revise el espacio del dispositivo e intente de nuevo.'))
    } finally {
      setSalvando(false)
    }
  }

  return (
    <div className="lf-pagina">
      <CabecalhoLaudo metodo={METHOD} titulo={`${initialReport ? t('Laudo', 'Report', 'Informe') : t('Novo laudo', 'New report', 'Nuevo informe')}: ${termo(METHOD_LABELS[METHOD].full)}`} aoVoltar={onBack} />
      <FluxoLaudo laudoId={base.id} onBloqueio={setBloqueado} />
      <form onSubmit={salvar}>
        <fieldset className="laudo-grid lf-fieldset" disabled={bloqueado}>
        <div className="lf-coluna-secoes">
          <Secao titulo={t('Tipo de ensaio', 'Test type', 'Tipo de ensayo')}>
            <div className="lf-grade">
              <Selecao
                rotulo={t('O que está sendo ensaiado', 'What is being tested', 'Lo que se está ensayando')}
                valor={dados.modo}
                aoMudar={(v) => mudar({ modo: v as DadosPaut['modo'] })}
                opcoes={[
                  { valor: 'solda', rotulo: t('Solda', 'Weld', 'Soldadura') },
                  { valor: 'espessura', rotulo: t('Espessura (B-scan)', 'Thickness (B-scan)', 'Espesor (B-scan)') },
                ]}
              />
            </div>
          </Secao>

          <BlocoIdentificacao base={base} aoMudarBase={mudarBase} ident={ident} aoMudarIdent={(p) => setIdent((i) => ({ ...i, ...p }))} metodo={METHOD} cadastros={cadastros} />

          <Secao titulo={t('Aparelho e calibração', 'Instrument and calibration', 'Equipo y calibración')}>
            <EscolhaAparelhos metodo={METHOD} cadastros={cadastros} base={base} aoMudarBase={mudarBase} aoPreencher={(d) => setAparelho((a) => ({ ...a, ...d }))} />
            <div className="lf-grade">
              <Campo rotulo={t('Fabricante do aparelho', 'Instrument manufacturer', 'Fabricante del equipo')} valor={aparelho.aparelhoFabricante} aoMudar={(v) => setAparelho((a) => ({ ...a, aparelhoFabricante: v }))} />
              <Campo rotulo={t('Modelo do aparelho', 'Instrument model', 'Modelo del equipo')} valor={aparelho.aparelhoModelo} aoMudar={(v) => setAparelho((a) => ({ ...a, aparelhoModelo: v }))} />
              <Campo rotulo={t('Número de série', 'Serial number', 'Número de serie')} valor={aparelho.aparelhoSerie} aoMudar={(v) => setAparelho((a) => ({ ...a, aparelhoSerie: v }))} />
              <Campo rotulo={t('Sonda', 'Probe', 'Sonda')} valor={dados.sonda} aoMudar={(v) => mudar({ sonda: v })} />
              <Campo rotulo={t('Cunha', 'Wedge', 'Zapata')} valor={dados.cunha} aoMudar={(v) => mudar({ cunha: v })} />
              <Campo rotulo={t('Ganho primário (dB)', 'Primary gain (dB)', 'Ganancia primaria (dB)')} numerico valor={dados.ganhoPrimario} aoMudar={(v) => mudar({ ganhoPrimario: v })} />
              <Campo rotulo={t('Ganho de varredura (dB)', 'Scanning gain (dB)', 'Ganancia de barrido (dB)')} numerico valor={dados.ganhoVarredura} aoMudar={(v) => mudar({ ganhoVarredura: v })} />
              <Campo rotulo={t('Ganho de avaliação (dB)', 'Evaluation gain (dB)', 'Ganancia de evaluación (dB)')} numerico valor={dados.ganhoAvaliacao} aoMudar={(v) => mudar({ ganhoAvaliacao: v })} />
            </div>
          </Secao>

          {emSolda ? (
            <>
              <Secao titulo={t('Junta', 'Joint', 'Junta')}>
                <div className="lf-grade">
                  <Selecao
                    rotulo={t('Tipo de junta', 'Joint type', 'Tipo de junta')}
                    valor={dados.tipoJunta}
                    vazio={t('Não informado', 'Not provided', 'No informado')}
                    aoMudar={(v) => mudar({ tipoJunta: v as DadosPaut['tipoJunta'] })}
                    opcoes={[
                      { valor: 'longitudinal', rotulo: t('Longitudinal', 'Longitudinal', 'Longitudinal') },
                      { valor: 'circunferencial', rotulo: t('Circunferencial', 'Circumferential', 'Circunferencial') },
                    ]}
                  />
                  <Campo rotulo={t('Diâmetro externo (mm)', 'Outside diameter (mm)', 'Diámetro exterior (mm)')} numerico valor={dados.diametroExterno} aoMudar={(v) => mudar({ diametroExterno: v })} />
                  <Campo rotulo={t('Espessura (mm)', 'Thickness (mm)', 'Espesor (mm)')} numerico valor={dados.espessura} aoMudar={(v) => mudar({ espessura: v })} />
                </div>
              </Secao>
              <Secao titulo={t('Registro dos resultados', 'Results record', 'Registro de los resultados')} descricao={t('Se não houver descontinuidade, deixe em branco.', 'If there is no discontinuity, leave it blank.', 'Si no hay discontinuidad, déjelo en blanco.')}>
                <Linhas
                  rotuloLinha={t('Indicação', 'Indication', 'Indicación')}
                  textoAdicionar={t('Adicionar indicação', 'Add indication', 'Agregar indicación')}
                  textoVazio={t('Nenhuma descontinuidade registrada.', 'No discontinuities recorded.', 'Ninguna discontinuidad registrada.')}
                  linhas={dados.indicacoes}
                  aoMudar={(indicacoes) => mudar({ indicacoes })}
                  nova={novaIndicacao}
                  campos={(i, alterar) => (
                    <>
                      <Campo rotulo={t('Junta', 'Joint', 'Junta')} valor={i.identificacao} aoMudar={(v) => alterar({ identificacao: v })} />
                      <Campo rotulo={t('Posição', 'Position', 'Posición')} valor={i.posicao} sugestoes={['SK 90', 'SK 270']} aoMudar={(v) => alterar({ posicao: v })} />
                      <Campo rotulo={t('Comprimento (mm)', 'Length (mm)', 'Longitud (mm)')} numerico valor={i.comprimento} aoMudar={(v) => alterar({ comprimento: v })} />
                      <Campo rotulo={t('Profundidade (mm)', 'Depth (mm)', 'Profundidad (mm)')} numerico valor={i.profundidade} aoMudar={(v) => alterar({ profundidade: v })} />
                      <Selecao rotulo={t('Tipo de defeito', 'Defect type', 'Tipo de defecto')} valor={i.tipoDefeito} vazio={t('Não informado', 'Not provided', 'No informado')} opcoes={TIPOS_DEFEITO.map(campoNoIdioma)} aoMudar={(v) => alterar({ tipoDefeito: v as IndicacaoPaut['tipoDefeito'] })} />
                      <Selecao rotulo={t('Resultado', 'Result', 'Resultado')} valor={i.resultado} vazio={t('Não informado', 'Not provided', 'No informado')} opcoes={[{ valor: 'A', rotulo: t('Aprovada', 'Accepted', 'Aprobada') }, { valor: 'R', rotulo: t('Reprovada', 'Rejected', 'Rechazada') }]} aoMudar={(v) => alterar({ resultado: v as IndicacaoPaut['resultado'] })} />
                    </>
                  )}
                />
              </Secao>
            </>
          ) : (
            <>
              <Secao titulo={t('Peça', 'Part', 'Pieza')}>
                <div className="lf-grade">
                  <Campo rotulo={t('Tubo ou diâmetro', 'Pipe or diameter', 'Tubo o diámetro')} valor={dados.tubo} placeholder={t('Ex: 3"', 'E.g.: 3"', 'Ej.: 3"')} aoMudar={(v) => mudar({ tubo: v })} />
                  <Campo rotulo={t('Espessura nominal (mm)', 'Nominal thickness (mm)', 'Espesor nominal (mm)')} numerico valor={dados.espessuraNominal} aoMudar={(v) => mudar({ espessuraNominal: v })} />
                  <Campo rotulo={t('Comprimento de varredura (mm)', 'Scan length (mm)', 'Longitud de barrido (mm)')} numerico valor={dados.comprimentoVarredura} aoMudar={(v) => mudar({ comprimentoVarredura: v })} />
                  <Campo rotulo={t('Espessura mínima aceita (mm)', 'Minimum accepted thickness (mm)', 'Espesor mínimo aceptado (mm)')} numerico valor={dados.espessuraMinima} aoMudar={(v) => mudar({ espessuraMinima: v })} />
                </div>
              </Secao>
              <Secao titulo={t('Medições de espessura', 'Thickness measurements', 'Mediciones de espesor')} descricao={t('Digite ponto a ponto ou cole a lista de uma vez.', 'Type point by point or paste the whole list at once.', 'Escriba punto por punto o pegue la lista de una vez.')}>
                <div className="lf-resumo" aria-live="polite">
                  <div><span>{t('Pontos', 'Points', 'Puntos')}</span><strong>{resumo.total}</strong></div>
                  <div><span>{t('Mínima', 'Minimum', 'Mínima')}</span><strong>{formatar(resumo.minimo)}</strong></div>
                  <div><span>{t('Máxima', 'Maximum', 'Máxima')}</span><strong>{formatar(resumo.maximo)}</strong></div>
                  <div><span>{t('Média', 'Average', 'Promedio')}</span><strong>{formatar(resumo.media)}</strong></div>
                </div>
                {paraNumero(dados.espessuraMinima) === null && resumo.total > 0 && (
                  <p className="lf-descricao">{t('Informe a espessura mínima aceita para o sistema destacar os pontos abaixo dela.', 'Enter the minimum accepted thickness so the system highlights the points below it.', 'Informe el espesor mínimo aceptado para que el sistema destaque los puntos por debajo.')}</p>
                )}
                {resumo.abaixoDoLimite.length > 0 && (
                  <p className="lf-alerta" role="alert">
                    {resumo.abaixoDoLimite.length === 1 ? '1 ponto abaixo' : `${resumo.abaixoDoLimite.length} pontos abaixo`} da espessura mínima: {resumo.abaixoDoLimite.join(', ')}.
                  </p>
                )}
                <div className="lf-medicoes">
                  {dados.medicoes.map((m, i) => (
                    <div className={`lf-medicao${abaixo.has(i + 1) ? ' lf-medicao-baixa' : ''}`} key={i}>
                      <label htmlFor={`medicao-${i}`}>{i + 1}</label>
                      <input
                        id={`medicao-${i}`}
                        inputMode="decimal"
                        value={m}
                        aria-label={`${t('Ponto', 'Point', 'Punto')} ${i + 1}, ${t('espessura em milímetros', 'thickness in millimeters', 'espesor en milímetros')}${abaixo.has(i + 1) ? t(', abaixo da mínima', ', below minimum', ', por debajo del mínimo') : ''}`}
                        onChange={(e) => mudar({ medicoes: dados.medicoes.map((v, j) => (j === i ? e.target.value : v)) })}
                      />
                      <button type="button" aria-label={`Remover ponto ${i + 1}`} onClick={() => mudar({ medicoes: dados.medicoes.filter((_, j) => j !== i) })}>
                        <Trash2 size={16} strokeWidth={1.75} />
                      </button>
                    </div>
                  ))}
                </div>
                <div className="lf-linha-botoes">
                  <button type="button" className="lf-botao" onClick={() => mudar({ medicoes: [...dados.medicoes, ''] })}>
                    <Plus size={16} strokeWidth={1.75} /> {t('Adicionar ponto', 'Add point', 'Agregar punto')}
                  </button>
                </div>
                <AreaTexto rotulo={t('Colar lista de medições', 'Paste measurement list', 'Pegar lista de mediciones')} linhas={3} placeholder={t('Ex: 4,9 4,8 4,9 4,5', 'E.g.: 4.9 4.8 4.9 4.5', 'Ej.: 4,9 4,8 4,9 4,5')} valor={colagem} aoMudar={setColagem} />
                <div className="lf-linha-botoes">
                  <button type="button" className="lf-botao" disabled={!colagem.trim()} onClick={incluirColagem}>{t('Incluir lista', 'Add list', 'Incluir lista')}</button>
                </div>
              </Secao>
            </>
          )}

          <BlocoFotos
            descricao={emSolda ? t('Croqui da peça e telas do aparelho, cada um com legenda.', 'Part sketch and instrument screens, each with a caption.', 'Croquis de la pieza y pantallas del equipo, cada uno con leyenda.') : t('Desenho técnico com o mapa dos pontos e tela do aparelho, cada um com legenda.', 'Technical drawing with the point map and instrument screen, each with a caption.', 'Dibujo técnico con el mapa de puntos y la pantalla del equipo, cada uno con leyenda.')}
            laudoId={base.id}
            controle={fotos}
            sugestoes={emSolda ? [t('Croqui', 'Sketch', 'Croquis'), 'SK 90', 'SK 270'] : [t('Desenho técnico', 'Technical drawing', 'Dibujo técnico'), t('Imagem do B-scan', 'B-scan image', 'Imagen del B-scan')]}
          />
        </div>

        <div className="lf-coluna-secoes">
          <BlocoResponsavel base={base} aoMudar={mudarBase} metodo={METHOD} exemploSnqc={t('Ex: ISO 9712 nº 00000 N2 (SNQC/Abendi)', 'E.g.: ISO 9712 no. 00000 L2 (SNQC/Abendi)', 'Ej.: ISO 9712 n.º 00000 N2 (SNQC/Abendi)')} cadastros={cadastros} somenteLeitura={bloqueado} />
          {siteId && (
            <Secao titulo={t('Medição da obra', 'Project measurement', 'Medición de la obra')}>
              <ObraEscopoVinculo
                linhaId={base.linhaId}
                quantidadeInspecionada={base.quantidadeInspecionada}
                quantidadeAprovada={base.quantidadeAprovada}
                quantidadeReprovada={base.quantidadeReprovada}
                onChange={mudarBase}
                siteId={siteId}
              />
            </Secao>
          )}
          <BlocoConclusao base={base} aoMudar={mudarBase} temReprovada={temReprovada} aviso={emSolda ? undefined : t('Atenção: há ponto abaixo da espessura mínima, mas o laudo está como aprovado.', 'Warning: there is a point below the minimum thickness, but the report is marked approved.', 'Atención: hay un punto por debajo del espesor mínimo, pero el informe está como aprobado.')} erro={erro} salvando={salvando} aoCancelar={onBack} />
        </div>
        </fieldset>
      </form>
    </div>
  )
}
