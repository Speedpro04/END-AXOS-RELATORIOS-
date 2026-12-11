import React, { useState } from 'react'
import { campoNoIdioma, termo } from '../termos'
import { METHOD_LABELS, type ENDMethod, type InspectionReport } from '../types/inspection'
import {
  CAMPOS_POR_METODO,
  TIPOS_INDICACAO,
  colunasIndicacao,
  type AparelhoEnsaio,
  type DadosPadrao,
  type IdentificacaoEnsaio,
  type IndicacaoPadrao,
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

// Formulário padrão dos métodos que ainda não têm formulário detalhado (todos menos UT e PAUT).
// Mesma base do UT e PAUT: identificação, aparelho, resultados, fotos e croqui, responsável, obra e conclusão.

interface LaudoPadraoProps {
  metodo: ENDMethod
  onBack: () => void
  onSave: (report: Partial<InspectionReport>) => Promise<void>
  initialReport?: InspectionReport | null
  siteId?: string | null
}

const novaIndicacao = (): IndicacaoPadrao => ({
  id: crypto.randomUUID(), identificacao: '', localizacao: '', tipo: '', dimensoes: '', resultado: '',
})

type Especifico = Omit<DadosPadrao, 'esquema' | 'fotos' | keyof IdentificacaoEnsaio | keyof AparelhoEnsaio>

export const LaudoPadraoPage: React.FC<LaudoPadraoProps> = ({ metodo, onBack, onSave, initialReport, siteId }) => {
  const { profile } = useAuth()
  const salvo = initialReport?.technicalData as (Partial<DadosPadrao> & Record<string, unknown>) | undefined
  const camposMetodo = (CAMPOS_POR_METODO[metodo] ?? []).map(campoNoIdioma)
  const [base, setBase] = useState(() => baseInicial(metodo, initialReport, profile?.full_name))
  const [ident, setIdent] = useState(() => identificacaoInicial(salvo))
  usePreencherDaObra(!initialReport, siteId, setIdent)
  const [aparelho, setAparelho] = useState<AparelhoEnsaio>({
    aparelhoFabricante: salvo?.aparelhoFabricante ?? '',
    aparelhoModelo: salvo?.aparelhoModelo ?? '',
    aparelhoSerie: salvo?.aparelhoSerie ?? '',
  })
  const [dados, setDados] = useState<Especifico>({
    // Laudos antigos de PT guardavam a temperatura em surfaceTemp
    temperatura: salvo?.temperatura ?? (typeof salvo?.surfaceTemp === 'string' ? salvo.surfaceTemp : ''),
    condicaoSuperficie: salvo?.condicaoSuperficie ?? '',
    tecnica: salvo?.tecnica ?? '',
    indicacoes: salvo?.indicacoes ?? [],
    recomendacao: salvo?.recomendacao ?? '',
    sit: salvo?.sit ?? '',
    rnc: salvo?.rnc ?? '',
  })
  const [extras, setExtras] = useState<Record<string, string>>(() =>
    Object.fromEntries(camposMetodo.map((c) => [c.chave, typeof salvo?.[c.chave] === 'string' ? (salvo[c.chave] as string) : ''])),
  )
  const fotos = useFotos(salvo?.fotos)
  const cadastros = useCadastrosDoLaudo()
  const [salvando, setSalvando] = useState(false)
  const [bloqueado, setBloqueado] = useState(false)
  const [erro, setErro] = useState<string | null>(null)

  const rotulo = METHOD_LABELS[metodo]
  const mudarBase = (parcial: Partial<typeof base>) => setBase((b) => ({ ...b, ...parcial }))
  const mudar = (parcial: Partial<Especifico>) => setDados((d) => ({ ...d, ...parcial }))
  const temReprovada = dados.indicacoes.some((i) => i.resultado === 'R')

  const salvar = async (e: React.FormEvent) => {
    e.preventDefault()
    setSalvando(true)
    setErro(null)
    try {
      const fotosSalvas = await fotos.persistir(base.id)
      // Os formulários antigos gravavam "metodo: Visual" em todos os métodos; não levar adiante
      const { metodo: _legado, ...anterior } = salvo ?? {}
      const tecnico: DadosPadrao & Record<string, unknown> = {
        ...anterior,
        esquema: 'padrao-v1',
        ...ident,
        ...aparelho,
        ...dados,
        ...extras,
        observacoes: base.observacoes,
        conclusao: base.veredito,
        fotos: fotosSalvas,
      }
      // Laudo antigo sem lista de indicações: mantém a contagem que já tinha
      const legado = salvo?.esquema !== 'padrao-v1'
      await onSave({
        id: base.id,
        method: metodo,
        title: `${termo(rotulo.full)} ${t('em', 'on', 'en')} ${base.equipmentTag}`,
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
        findingsCount: dados.indicacoes.length || (legado ? initialReport?.findingsCount ?? 0 : 0),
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
      <CabecalhoLaudo metodo={metodo} titulo={`${initialReport ? t('Laudo', 'Report', 'Informe') : t('Novo laudo', 'New report', 'Nuevo informe')}: ${termo(rotulo.full)}`} aoVoltar={onBack} />
      <FluxoLaudo laudoId={base.id} onBloqueio={setBloqueado} />
      <form onSubmit={salvar}>
        <fieldset className="laudo-grid lf-fieldset" disabled={bloqueado}>
        <div className="lf-coluna-secoes">
          <BlocoIdentificacao base={base} aoMudarBase={mudarBase} ident={ident} aoMudarIdent={(p) => setIdent((i) => ({ ...i, ...p }))} metodo={metodo} cadastros={cadastros} />

          <Secao titulo={t('Condições do ensaio', 'Test conditions', 'Condiciones del ensayo')}>
            <div className="lf-grade">
              <Campo rotulo={t('Temperatura da superfície (°C)', 'Surface temperature (°C)', 'Temperatura de la superficie (°C)')} numerico valor={dados.temperatura} aoMudar={(v) => mudar({ temperatura: v })} />
              <Campo rotulo={t('Condição da superfície', 'Surface condition', 'Condición de la superficie')} valor={dados.condicaoSuperficie} sugestoes={[t('Escovada', 'Brushed', 'Cepillada'), t('Esmerilhada', 'Ground', 'Esmerilada'), t('Pintada', 'Painted', 'Pintada'), t('Como soldada', 'As welded', 'Como soldada')]} aoMudar={(v) => mudar({ condicaoSuperficie: v })} />
              <Campo rotulo={t('Técnica', 'Technique', 'Técnica')} valor={dados.tecnica} aoMudar={(v) => mudar({ tecnica: v })} />
              {camposMetodo.map((c) =>
                c.opcoes ? (
                  <Selecao key={c.chave} rotulo={c.rotulo} valor={extras[c.chave]} vazio={t('Não informado', 'Not provided', 'No informado')} opcoes={c.opcoes} aoMudar={(v) => setExtras((x) => ({ ...x, [c.chave]: v }))} />
                ) : (
                  <Campo key={c.chave} rotulo={c.rotulo} placeholder={c.placeholder} numerico={c.numerico} valor={extras[c.chave]} aoMudar={(v) => setExtras((x) => ({ ...x, [c.chave]: v }))} />
                ),
              )}
            </div>
          </Secao>

          <Secao titulo={t('Aparelho', 'Instrument', 'Equipo')}>
            <EscolhaAparelhos metodo={metodo} cadastros={cadastros} base={base} aoMudarBase={mudarBase} aoPreencher={(d) => setAparelho((a) => ({ ...a, ...d }))} />
            <div className="lf-grade">
              <Campo rotulo={t('Fabricante', 'Manufacturer', 'Fabricante')} valor={aparelho.aparelhoFabricante} aoMudar={(v) => setAparelho((a) => ({ ...a, aparelhoFabricante: v }))} />
              <Campo rotulo={t('Modelo', 'Model', 'Modelo')} valor={aparelho.aparelhoModelo} aoMudar={(v) => setAparelho((a) => ({ ...a, aparelhoModelo: v }))} />
              <Campo rotulo={t('Número de série', 'Serial number', 'Número de serie')} valor={aparelho.aparelhoSerie} aoMudar={(v) => setAparelho((a) => ({ ...a, aparelhoSerie: v }))} />
            </div>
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
                  {colunasIndicacao(metodo).map(campoNoIdioma).map((c) => (
                    <Campo key={c.chave} rotulo={c.rotulo} placeholder={c.placeholder} numerico={c.numerico} valor={i[c.chave] ?? ''} aoMudar={(v) => alterar({ [c.chave]: v })} />
                  ))}
                  <Campo rotulo={t('Tipo de indicação', 'Indication type', 'Tipo de indicación')} valor={i.tipo} sugestoes={TIPOS_INDICACAO[metodo]?.map(termo)} aoMudar={(v) => alterar({ tipo: v })} />
                  <Selecao rotulo={t('Resultado', 'Result', 'Resultado')} valor={i.resultado} vazio={t('Não informado', 'Not provided', 'No informado')} opcoes={[{ valor: 'A', rotulo: t('Aprovada', 'Accepted', 'Aprobada') }, { valor: 'R', rotulo: t('Reprovada', 'Rejected', 'Rechazada') }]} aoMudar={(v) => alterar({ resultado: v as IndicacaoPadrao['resultado'] })} />
                </>
              )}
            />
          </Secao>

          <BlocoFotos
            descricao={t('Fotos da peça, croqui ou esboço e tela do aparelho, cada um com legenda.', 'Part photos, sketch and instrument screen, each with a caption.', 'Fotos de la pieza, croquis o bosquejo y pantalla del equipo, cada uno con leyenda.')}
            laudoId={base.id}
            controle={fotos}
            sugestoes={[t('Croqui', 'Sketch', 'Croquis'), t('Esboço', 'Sketch', 'Bosquejo'), t('Foto da peça', 'Part photo', 'Foto de la pieza'), t('Foto da indicação', 'Indication photo', 'Foto de la indicación'), t('Tela do aparelho', 'Instrument screen', 'Pantalla del equipo')]}
          />
        </div>

        <div className="lf-coluna-secoes">
          <BlocoResponsavel base={base} aoMudar={mudarBase} metodo={metodo} exemploSnqc={t('Ex: ISO 9712 nº 00000 N2 (SNQC/Abendi)', 'E.g.: ISO 9712 no. 00000 L2 (SNQC/Abendi)', 'Ej.: ISO 9712 n.º 00000 N2 (SNQC/Abendi)')} cadastros={cadastros} somenteLeitura={bloqueado} />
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
