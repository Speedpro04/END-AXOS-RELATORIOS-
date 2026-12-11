import React, { useState } from 'react'
import { campoNoIdioma, termo } from '../termos'
import { METHOD_LABELS, type ENDMethod, type InspectionReport } from '../types/inspection'
import {
  TIPOS_DEFEITO,
  type AparelhoEnsaio,
  type Cabecote,
  type DadosUt,
  type IdentificacaoEnsaio,
  type IndicacaoUt,
} from '../types/laudoEnsaio'
import { useAuth } from '../contexts/AuthContext'
import { ObraEscopoVinculo } from '../components/laudo/ObraEscopoVinculo'
import { FluxoLaudo } from '../components/laudo/FluxoLaudo'
import {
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

const METHOD: ENDMethod = 'UT'

interface LaudoPageProps {
  onBack: () => void
  onSave: (report: Partial<InspectionReport>) => Promise<void>
  initialReport?: InspectionReport | null
  siteId?: string | null
}

const novoCabecote = (): Cabecote => ({
  id: crypto.randomUUID(), fabricante: '', modelo: '', serie: '', dimensoes: '', angulo: '', frequencia: '',
  espessuraPeca: '', espessuraBloco: '', ganhoReferencia: '', ganhoAuxiliar: '', ganhoCorrigido: '', ganhoVarredura: '', superficie: '',
})

const novaIndicacao = (): IndicacaoUt => ({
  id: crypto.randomUUID(), identificacao: '', tipoProvavel: '', comprimento: '', profundidade: '', percursoSonico: '',
  distanciaBorda: '', localizacao: '', superficie: '', nivelIndicacao: '', nivelReferencia: '', fatorAtenuacao: '',
  nivelDescontinuidade: '', cabecote: '', soldadorRaiz: '', soldadorEnchimento: '', tipoDefeito: '', resultado: '',
})

type Especifico = Omit<DadosUt, 'esquema' | 'fotos' | keyof IdentificacaoEnsaio | keyof AparelhoEnsaio>

export const UTPage: React.FC<LaudoPageProps> = ({ onBack, onSave, initialReport, siteId }) => {
  const { profile } = useAuth()
  const salvo = initialReport?.technicalData as Partial<DadosUt> | undefined
  const [base, setBase] = useState(() => baseInicial(METHOD, initialReport, profile?.full_name))
  const [ident, setIdent] = useState(() => identificacaoInicial(salvo))
  usePreencherDaObra(!initialReport, siteId, setIdent)
  const [aparelho, setAparelho] = useState<AparelhoEnsaio>({
    aparelhoFabricante: salvo?.aparelhoFabricante ?? '',
    aparelhoModelo: salvo?.aparelhoModelo ?? '',
    aparelhoSerie: salvo?.aparelhoSerie ?? '',
  })
  const [dados, setDados] = useState<Especifico>({
    temperatura: salvo?.temperatura ?? '',
    condicaoSuperficie: salvo?.condicaoSuperficie ?? '',
    acoplante: salvo?.acoplante ?? '',
    tecnica: salvo?.tecnica ?? '',
    blocoPadrao: salvo?.blocoPadrao ?? '',
    blocoReferencia: salvo?.blocoReferencia ?? '',
    tipoJunta: salvo?.tipoJunta ?? '',
    tratamentoTermico: salvo?.tratamentoTermico ?? '',
    cabecotes: salvo?.cabecotes ?? [],
    indicacoes: salvo?.indicacoes ?? [],
    recomendacao: salvo?.recomendacao ?? '',
    sit: salvo?.sit ?? '',
    rnc: salvo?.rnc ?? '',
  })
  const fotos = useFotos(salvo?.fotos)
  const cadastros = useCadastrosDoLaudo()
  const [salvando, setSalvando] = useState(false)
  const [bloqueado, setBloqueado] = useState(false)
  const [erro, setErro] = useState<string | null>(null)

  const mudarBase = (parcial: Partial<typeof base>) => setBase((b) => ({ ...b, ...parcial }))
  const mudar = (parcial: Partial<Especifico>) => setDados((d) => ({ ...d, ...parcial }))
  const temReprovada = dados.indicacoes.some((i) => i.resultado === 'R')

  const salvar = async (e: React.FormEvent) => {
    e.preventDefault()
    setSalvando(true)
    setErro(null)
    try {
      const fotosSalvas = await fotos.persistir(base.id)
      const tecnico: DadosUt & { observacoes: string; conclusao: string } = {
        ...salvo,
        esquema: 'ut-solda-v1',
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
        title: `${termo(METHOD_LABELS[METHOD].full)} ${t('em', 'on', 'en')} ${base.equipmentTag}`,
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
        findingsCount: dados.indicacoes.length,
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
          <BlocoIdentificacao base={base} aoMudarBase={mudarBase} ident={ident} aoMudarIdent={(p) => setIdent((i) => ({ ...i, ...p }))} metodo={METHOD} cadastros={cadastros} />

          <Secao titulo={t('Condições do ensaio', 'Test conditions', 'Condiciones del ensayo')}>
            <div className="lf-grade">
              <Campo rotulo={t('Temperatura da superfície (°C)', 'Surface temperature (°C)', 'Temperatura de la superficie (°C)')} numerico valor={dados.temperatura} aoMudar={(v) => mudar({ temperatura: v })} />
              <Campo rotulo={t('Condição da superfície', 'Surface condition', 'Condición de la superficie')} valor={dados.condicaoSuperficie} sugestoes={[t('Escovada', 'Brushed', 'Cepillada'), t('Esmerilhada', 'Ground', 'Esmerilada'), t('Pintada', 'Painted', 'Pintada'), t('Como soldada', 'As welded', 'Como soldada')]} aoMudar={(v) => mudar({ condicaoSuperficie: v })} />
              <Campo rotulo={t('Acoplante', 'Couplant', 'Acoplante')} valor={dados.acoplante} aoMudar={(v) => mudar({ acoplante: v })} />
              <Campo rotulo={t('Técnica', 'Technique', 'Técnica')} valor={dados.tecnica} placeholder={t('Ex: GC = GP ± PT', 'E.g.: GC = GP ± PT', 'Ej.: GC = GP ± PT')} aoMudar={(v) => mudar({ tecnica: v })} />
              <Campo rotulo={t('Bloco padrão', 'Reference block', 'Bloque patrón')} valor={dados.blocoPadrao} aoMudar={(v) => mudar({ blocoPadrao: v })} />
              <Campo rotulo={t('Bloco de referência', 'Reference block', 'Bloque de referencia')} valor={dados.blocoReferencia} aoMudar={(v) => mudar({ blocoReferencia: v })} />
              <Campo rotulo={t('Tipo de junta', 'Joint type', 'Tipo de junta')} valor={dados.tipoJunta} aoMudar={(v) => mudar({ tipoJunta: v })} />
              <Selecao
                rotulo={t('Tratamento térmico', 'Heat treatment', 'Tratamiento térmico')}
                valor={dados.tratamentoTermico}
                vazio={t('Não informado', 'Not provided', 'No informado')}
                aoMudar={(v) => mudar({ tratamentoTermico: v as DadosUt['tratamentoTermico'] })}
                opcoes={[
                  { valor: 'antes', rotulo: t('Antes do tratamento', 'Before treatment', 'Antes del tratamiento') },
                  { valor: 'depois', rotulo: t('Depois do tratamento', 'After treatment', 'Después del tratamiento') },
                  { valor: 'nao_houve', rotulo: t('Não houve', 'None', 'No hubo') },
                ]}
              />
            </div>
          </Secao>

          <Secao titulo={t('Aparelho', 'Instrument', 'Equipo')}>
            <EscolhaAparelhos metodo={METHOD} cadastros={cadastros} base={base} aoMudarBase={mudarBase} aoPreencher={(d) => setAparelho((a) => ({ ...a, ...d }))} />
            <div className="lf-grade">
              <Campo rotulo={t('Fabricante', 'Manufacturer', 'Fabricante')} valor={aparelho.aparelhoFabricante} aoMudar={(v) => setAparelho((a) => ({ ...a, aparelhoFabricante: v }))} />
              <Campo rotulo={t('Modelo', 'Model', 'Modelo')} valor={aparelho.aparelhoModelo} aoMudar={(v) => setAparelho((a) => ({ ...a, aparelhoModelo: v }))} />
              <Campo rotulo={t('Número de série', 'Serial number', 'Número de serie')} valor={aparelho.aparelhoSerie} aoMudar={(v) => setAparelho((a) => ({ ...a, aparelhoSerie: v }))} />
            </div>
          </Secao>

          <Secao titulo={t('Cabeçotes e calibração', 'Probes and calibration', 'Palpadores y calibración')}>
            <Linhas
              rotuloLinha={t('Cabeçote', 'Probe', 'Palpador')}
              textoAdicionar={t('Adicionar cabeçote', 'Add probe', 'Agregar palpador')}
              textoVazio={t('Nenhum cabeçote registrado.', 'No probes recorded.', 'Ningún palpador registrado.')}
              linhas={dados.cabecotes}
              aoMudar={(cabecotes) => mudar({ cabecotes })}
              nova={novoCabecote}
              campos={(c, alterar) => (
                <>
                  <Campo rotulo={t('Fabricante', 'Manufacturer', 'Fabricante')} valor={c.fabricante} aoMudar={(v) => alterar({ fabricante: v })} />
                  <Campo rotulo={t('Modelo', 'Model', 'Modelo')} valor={c.modelo} aoMudar={(v) => alterar({ modelo: v })} />
                  <Campo rotulo={t('Número de série', 'Serial number', 'Número de serie')} valor={c.serie} aoMudar={(v) => alterar({ serie: v })} />
                  <Campo rotulo={t('Dimensões', 'Dimensions', 'Dimensiones')} valor={c.dimensoes} placeholder={t('Ex: 8 x 9 mm', 'E.g.: 8 x 9 mm', 'Ej.: 8 x 9 mm')} aoMudar={(v) => alterar({ dimensoes: v })} />
                  <Campo rotulo={t('Ângulo real (°)', 'Actual angle (°)', 'Ángulo real (°)')} numerico valor={c.angulo} aoMudar={(v) => alterar({ angulo: v })} />
                  <Campo rotulo={t('Frequência (MHz)', 'Frequency (MHz)', 'Frecuencia (MHz)')} numerico valor={c.frequencia} aoMudar={(v) => alterar({ frequencia: v })} />
                  <Campo rotulo={t('Espessura da peça (mm)', 'Part thickness (mm)', 'Espesor de la pieza (mm)')} numerico valor={c.espessuraPeca} aoMudar={(v) => alterar({ espessuraPeca: v })} />
                  <Campo rotulo={t('Espessura do bloco (mm)', 'Block thickness (mm)', 'Espesor del bloque (mm)')} numerico valor={c.espessuraBloco} aoMudar={(v) => alterar({ espessuraBloco: v })} />
                  <Campo rotulo={t('Ganho de referência (dB)', 'Reference gain (dB)', 'Ganancia de referencia (dB)')} numerico valor={c.ganhoReferencia} aoMudar={(v) => alterar({ ganhoReferencia: v })} />
                  <Campo rotulo={t('Ganho auxiliar (dB)', 'Auxiliary gain (dB)', 'Ganancia auxiliar (dB)')} numerico valor={c.ganhoAuxiliar} aoMudar={(v) => alterar({ ganhoAuxiliar: v })} />
                  <Campo rotulo={t('Ganho corrigido (dB)', 'Corrected gain (dB)', 'Ganancia corregida (dB)')} numerico valor={c.ganhoCorrigido} aoMudar={(v) => alterar({ ganhoCorrigido: v })} />
                  <Campo rotulo={t('Ganho de varredura (dB)', 'Scanning gain (dB)', 'Ganancia de barrido (dB)')} numerico valor={c.ganhoVarredura} aoMudar={(v) => alterar({ ganhoVarredura: v })} />
                  <Campo rotulo={t('Superfície', 'Surface', 'Superficie')} valor={c.superficie} aoMudar={(v) => alterar({ superficie: v })} />
                </>
              )}
            />
          </Secao>

          <Secao titulo={t('Registro dos resultados', 'Results record', 'Registro de los resultados')} descricao={t('Registre uma indicação por vez.', 'Record one indication at a time.', 'Registre una indicación por vez.')}>
            <Linhas
              rotuloLinha={t('Indicação', 'Indication', 'Indicación')}
              textoAdicionar={t('Adicionar indicação', 'Add indication', 'Agregar indicación')}
              textoVazio={t('Nenhuma indicação registrada.', 'No indications recorded.', 'Ninguna indicación registrada.')}
              linhas={dados.indicacoes}
              aoMudar={(indicacoes) => mudar({ indicacoes })}
              nova={novaIndicacao}
              campos={(i, alterar) => (
                <>
                  <Campo rotulo={t('Peça ou junta', 'Part or joint', 'Pieza o junta')} valor={i.identificacao} aoMudar={(v) => alterar({ identificacao: v })} />
                  <Campo rotulo={t('Tipo provável', 'Probable type', 'Tipo probable')} valor={i.tipoProvavel} aoMudar={(v) => alterar({ tipoProvavel: v })} />
                  <Campo rotulo={t('Comprimento (mm)', 'Length (mm)', 'Longitud (mm)')} numerico valor={i.comprimento} aoMudar={(v) => alterar({ comprimento: v })} />
                  <Campo rotulo={t('Profundidade (mm)', 'Depth (mm)', 'Profundidad (mm)')} numerico valor={i.profundidade} aoMudar={(v) => alterar({ profundidade: v })} />
                  <Campo rotulo={t('Percurso sônico (mm)', 'Sound path (mm)', 'Recorrido sónico (mm)')} numerico valor={i.percursoSonico} aoMudar={(v) => alterar({ percursoSonico: v })} />
                  <Campo rotulo={t('Distância da borda da solda (mm)', 'Distance from weld edge (mm)', 'Distancia del borde de la soldadura (mm)')} numerico valor={i.distanciaBorda} aoMudar={(v) => alterar({ distanciaBorda: v })} />
                  <Campo rotulo={t('Localização a partir do ponto zero (mm)', 'Location from datum point (mm)', 'Ubicación desde el punto cero (mm)')} numerico valor={i.localizacao} aoMudar={(v) => alterar({ localizacao: v })} />
                  <Campo rotulo={t('Superfície de inspeção', 'Inspection surface', 'Superficie de inspección')} valor={i.superficie} aoMudar={(v) => alterar({ superficie: v })} />
                  <Campo rotulo={t('Nível da indicação, A (dB)', 'Indication level, A (dB)', 'Nivel de la indicación, A (dB)')} numerico valor={i.nivelIndicacao} aoMudar={(v) => alterar({ nivelIndicacao: v })} />
                  <Campo rotulo={t('Nível de referência, B (dB)', 'Reference level, B (dB)', 'Nivel de referencia, B (dB)')} numerico valor={i.nivelReferencia} aoMudar={(v) => alterar({ nivelReferencia: v })} />
                  <Campo rotulo={t('Fator de atenuação, C (dB)', 'Attenuation factor, C (dB)', 'Factor de atenuación, C (dB)')} numerico valor={i.fatorAtenuacao} aoMudar={(v) => alterar({ fatorAtenuacao: v })} />
                  <Campo rotulo={t('Nível da descontinuidade, D', 'Discontinuity level, D', 'Nivel de la discontinuidad, D')} valor={i.nivelDescontinuidade} aoMudar={(v) => alterar({ nivelDescontinuidade: v })} />
                  <Campo rotulo={t('Cabeçote', 'Probe', 'Palpador')} valor={i.cabecote} aoMudar={(v) => alterar({ cabecote: v })} />
                  <Campo rotulo={t('Soldador da raiz', 'Root welder', 'Soldador de raíz')} valor={i.soldadorRaiz} aoMudar={(v) => alterar({ soldadorRaiz: v })} />
                  <Campo rotulo={t('Soldador do enchimento', 'Fill welder', 'Soldador de relleno')} valor={i.soldadorEnchimento} aoMudar={(v) => alterar({ soldadorEnchimento: v })} />
                  <Selecao rotulo={t('Tipo de defeito', 'Defect type', 'Tipo de defecto')} valor={i.tipoDefeito} vazio={t('Não informado', 'Not provided', 'No informado')} opcoes={TIPOS_DEFEITO.map(campoNoIdioma)} aoMudar={(v) => alterar({ tipoDefeito: v as IndicacaoUt['tipoDefeito'] })} />
                  <Selecao rotulo={t('Resultado', 'Result', 'Resultado')} valor={i.resultado} vazio={t('Não informado', 'Not provided', 'No informado')} opcoes={[{ valor: 'A', rotulo: t('Aprovada', 'Accepted', 'Aprobada') }, { valor: 'R', rotulo: t('Reprovada', 'Rejected', 'Rechazada') }]} aoMudar={(v) => alterar({ resultado: v as IndicacaoUt['resultado'] })} />
                </>
              )}
            />
          </Secao>

          <BlocoFotos
            descricao={t('Fotos da peça, tela do aparelho e croqui da junta, cada uma com legenda.', 'Part photos, instrument screen and joint sketch, each with a caption.', 'Fotos de la pieza, pantalla del equipo y croquis de la junta, cada una con leyenda.')}
            laudoId={base.id}
            controle={fotos}
            sugestoes={[t('Croqui da junta', 'Joint sketch', 'Croquis de la junta'), t('Foto da junta', 'Joint photo', 'Foto de la junta'), t('Tela do aparelho', 'Instrument screen', 'Pantalla del equipo')]}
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
          <BlocoConclusao base={base} aoMudar={mudarBase} temReprovada={temReprovada} erro={erro} salvando={salvando} aoCancelar={onBack}>
            <Campo rotulo={t('Recomendação de ensaio complementar', 'Complementary test recommendation', 'Recomendación de ensayo complementario')} valor={dados.recomendacao} aoMudar={(v) => mudar({ recomendacao: v })} />
            <Campo rotulo={t('SIT nº', 'ITP no.', 'PIE n.º')} valor={dados.sit} aoMudar={(v) => mudar({ sit: v })} />
            <Campo rotulo={t('RNC nº', 'NCR no.', 'RNC n.º')} valor={dados.rnc} aoMudar={(v) => mudar({ rnc: v })} />
          </BlocoConclusao>
        </div>
        </fieldset>
      </form>
    </div>
  )
}
