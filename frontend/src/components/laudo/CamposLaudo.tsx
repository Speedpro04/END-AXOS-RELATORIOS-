import React, { useEffect, useId, useRef, useState } from 'react'
import { ArrowLeft, ImagePlus, PenLine, Plus, Trash2 } from 'lucide-react'
import { DesenhoCroqui } from './DesenhoCroqui'
import { METHOD_LABELS, type ENDMethod, type InspectionReport } from '../../types/inspection'
import type { AparelhoEnsaio, FotoLaudo, IdentificacaoEnsaio } from '../../types/laudoEnsaio'
import { hashDaFoto, imagemUsadaEmOutroLaudo, lerAnexo, removerAnexo, salvarAnexo } from '../../services/anexos'
import { descreverQualificacao, minhasQualificacoes, qualificacaoValida, type Qualificacao } from '../../services/qualificacoes'
import { useAuth } from '../../contexts/AuthContext'
import {
  METODOS_SEM_APARELHO,
  NOME_SITUACAO,
  cadastrosParaLaudo,
  calibracaoNaData,
  dataDoDia,
  exameNaData,
  type CadastrosDoLaudo,
} from '../../services/cadastrosTecnicos'
import { db } from '../../services/dbDexie'
import { IDIOMA, t } from '../../i18n'
import { termo } from '../../termos'

// ── Campos ──

interface CampoProps {
  rotulo: string
  valor: string
  aoMudar: (valor: string) => void
  placeholder?: string
  obrigatorio?: boolean
  numerico?: boolean
  tipo?: 'text' | 'date' | 'email'
  sugestoes?: string[]
}

export const Campo: React.FC<CampoProps> = ({ rotulo, valor, aoMudar, placeholder, obrigatorio, numerico, tipo = 'text', sugestoes }) => {
  const id = useId()
  return (
    <div className="lf-campo">
      <label htmlFor={id}>{rotulo}{obrigatorio ? t(' (obrigatório)', ' (required)', ' (obligatorio)') : ''}</label>
      <input
        id={id}
        type={tipo}
        inputMode={numerico ? 'decimal' : undefined}
        required={obrigatorio}
        placeholder={placeholder}
        value={valor}
        list={sugestoes ? `${id}-lista` : undefined}
        onChange={(e) => aoMudar(e.target.value)}
      />
      {sugestoes && (
        <datalist id={`${id}-lista`}>
          {sugestoes.map((s) => <option key={s} value={s} />)}
        </datalist>
      )}
    </div>
  )
}

interface SelecaoProps {
  rotulo: string
  valor: string
  aoMudar: (valor: string) => void
  opcoes: Array<{ valor: string; rotulo: string }>
  vazio?: string
}

export const Selecao: React.FC<SelecaoProps> = ({ rotulo, valor, aoMudar, opcoes, vazio }) => {
  const id = useId()
  return (
    <div className="lf-campo">
      <label htmlFor={id}>{rotulo}</label>
      <select id={id} value={valor} onChange={(e) => aoMudar(e.target.value)}>
        {vazio !== undefined && <option value="">{vazio}</option>}
        {opcoes.map((o) => <option key={o.valor} value={o.valor}>{o.rotulo}</option>)}
      </select>
    </div>
  )
}

export const AreaTexto: React.FC<{ rotulo: string; valor: string; aoMudar: (valor: string) => void; placeholder?: string; linhas?: number }> = ({ rotulo, valor, aoMudar, placeholder, linhas = 4 }) => {
  const id = useId()
  return (
    <div className="lf-campo lf-campo-largo">
      <label htmlFor={id}>{rotulo}</label>
      <textarea id={id} rows={linhas} placeholder={placeholder} value={valor} onChange={(e) => aoMudar(e.target.value)} />
    </div>
  )
}

export const CampoArquivo: React.FC<{ rotulo: string; aceita: string; arquivo: File | null; aoMudar: (f: File | null) => void }> = ({ rotulo, aceita, arquivo, aoMudar }) => {
  const id = useId()
  return (
    <div className="lf-campo">
      <label htmlFor={id}>{rotulo}</label>
      <input id={id} type="file" accept={aceita} onChange={(e) => aoMudar(e.target.files?.[0] ?? null)} />
      {arquivo && <span className="lf-descricao">{arquivo.name}</span>}
    </div>
  )
}

export const Secao: React.FC<{ titulo: string; descricao?: string; children: React.ReactNode }> = ({ titulo, descricao, children }) => (
  <section className="lf-secao">
    <h2>{titulo}</h2>
    {descricao && <p className="lf-descricao">{descricao}</p>}
    {children}
  </section>
)

// ── Linhas repetidas (cabeçotes e indicações) ──

interface LinhasProps<T extends { id: string }> {
  rotuloLinha: string
  textoAdicionar: string
  textoVazio: string
  linhas: T[]
  aoMudar: (linhas: T[]) => void
  nova: () => T
  campos: (linha: T, alterar: (parcial: Partial<T>) => void, indice: number) => React.ReactNode
}

export function Linhas<T extends { id: string }>({ rotuloLinha, textoAdicionar, textoVazio, linhas, aoMudar, nova, campos }: LinhasProps<T>) {
  return (
    <div className="lf-linhas">
      {linhas.length === 0 && <p className="lf-descricao">{textoVazio}</p>}
      {linhas.map((linha, i) => (
        <div className="lf-linha" key={linha.id}>
          <div className="lf-linha-topo">
            <strong>{rotuloLinha} {i + 1}</strong>
            <button type="button" className="lf-botao" aria-label={`Remover ${rotuloLinha.toLowerCase()} ${i + 1}`} onClick={() => aoMudar(linhas.filter((l) => l.id !== linha.id))}>
              <Trash2 size={16} strokeWidth={1.75} /> {t('Remover', 'Remove', 'Quitar')}
            </button>
          </div>
          <div className="lf-grade">
            {campos(linha, (parcial) => aoMudar(linhas.map((l) => (l.id === linha.id ? { ...l, ...parcial } : l))), i)}
          </div>
        </div>
      ))}
      <button type="button" className="lf-botao" onClick={() => aoMudar([...linhas, nova()])}>
        <Plus size={16} strokeWidth={1.75} /> {textoAdicionar}
      </button>
    </div>
  )
}

// ── Base comum do laudo ──

export interface BaseLaudo {
  id: string
  equipmentTag: string
  local: string
  norma: string
  criterio: string
  data: string
  inspetor: string
  snqc: string
  qualificacaoId: string | null
  procedimentoId: string | null
  aparelhoIds: string[]
  veredito: 'rascunho' | 'aprovado' | 'reprovado'
  parecer: string
  observacoes: string
  linhaId: string | null
  quantidadeInspecionada: number
  quantidadeAprovada: number
  quantidadeReprovada: number
  idiomaPdf: 'pt' | 'en' | 'es'
}

export function baseInicial(metodo: ENDMethod, inicial: InspectionReport | null | undefined, nomeUsuario?: string | null): BaseLaudo {
  // O status do laudo é do servidor; a conclusão do inspetor fica nos dados técnicos
  const status = (inicial?.technicalData?.conclusao as string | undefined) ?? inicial?.status
  return {
    id: inicial?.id ?? crypto.randomUUID(),
    equipmentTag: inicial?.equipmentTag && inicial.equipmentTag !== 'TAG-PENDENTE' ? inicial.equipmentTag : '',
    local: inicial?.unitArea ?? '',
    norma: inicial?.normProcedure ?? METHOD_LABELS[metodo].code,
    criterio: inicial?.acceptanceCriteria ?? '',
    data: inicial?.date ?? new Date().toISOString().slice(0, 10),
    inspetor: inicial?.inspectorName ?? nomeUsuario ?? '',
    snqc: inicial?.inspectorSNQC ?? '',
    qualificacaoId: inicial?.qualificationId ?? null,
    procedimentoId: inicial?.procedureId ?? null,
    aparelhoIds: inicial?.instrumentIds ?? [],
    veredito: status === 'aprovado' || status === 'reprovado' ? status : 'rascunho',
    parecer: inicial?.summary ?? '',
    observacoes: (inicial?.technicalData?.observacoes as string) ?? '',
    linhaId: inicial?.linhaId ?? null,
    quantidadeInspecionada: inicial?.quantidadeInspecionada ?? 0,
    quantidadeAprovada: inicial?.quantidadeAprovada ?? 0,
    quantidadeReprovada: inicial?.quantidadeReprovada ?? 0,
    idiomaPdf: inicial ? inicial.pdfLanguage ?? 'pt' : IDIOMA,
  }
}

export function identificacaoInicial(tech: Partial<IdentificacaoEnsaio> | undefined): IdentificacaoEnsaio {
  return {
    cliente: tech?.cliente ?? '',
    obra: tech?.obra ?? '',
    desenho: tech?.desenho ?? '',
    itemEnsaiado: tech?.itemEnsaiado ?? '',
    material: tech?.material ?? '',
    procedimento: tech?.procedimento ?? '',
    revisaoProcedimento: tech?.revisaoProcedimento ?? '',
    planoInspecao: tech?.planoInspecao ?? '',
  }
}

/** Laudo novo aberto numa obra: já vem com o contratante e o nome da obra. */
export function usePreencherDaObra(
  novo: boolean,
  siteId: string | null | undefined,
  setIdent: React.Dispatch<React.SetStateAction<IdentificacaoEnsaio>>,
) {
  useEffect(() => {
    if (!novo || !siteId) return
    let ativo = true
    db.sites.get(siteId).then(async (obra) => {
      if (!obra || !ativo) return
      const cliente = (await db.clients.get(obra.client_id))?.legal_name ?? ''
      if (!ativo) return
      setIdent((i) => ({ ...i, cliente: i.cliente || cliente, obra: i.obra || obra.name }))
    }).catch(() => undefined)
    return () => { ativo = false }
  }, [novo, siteId, setIdent])
}

export const CabecalhoLaudo: React.FC<{ metodo?: ENDMethod; titulo: string; aoVoltar: () => void }> = ({ metodo, titulo, aoVoltar }) => (
  <>
    <div className="lf-topo">
      <button type="button" className="lf-botao" onClick={aoVoltar}>
        <ArrowLeft size={16} strokeWidth={1.75} /> {metodo ? t('Voltar ao catálogo', 'Back to catalog', 'Volver al catálogo') : t('Voltar', 'Back', 'Volver')}
      </button>
      {metodo && <span className="lf-etiqueta">{METHOD_LABELS[metodo].label}</span>}
    </div>
    <h1 className="lf-titulo">{titulo}</h1>
  </>
)

// ── Procedimento, aparelho e exame de vista cadastrados (Portaria 62) ──

/** Cadastros da empresa para o laudo; sem internet, a cópia guardada no aparelho. */
export function useCadastrosDoLaudo(): CadastrosDoLaudo | null {
  const { user, profile } = useAuth()
  const [cadastros, setCadastros] = useState<CadastrosDoLaudo | null>(null)
  useEffect(() => {
    if (!user?.id || !profile?.tenant_id) return
    let ativo = true
    void cadastrosParaLaudo(profile.tenant_id, user.id).then((c) => { if (ativo) setCadastros(c) })
    return () => { ativo = false }
  }, [user?.id, profile?.tenant_id])
  return cadastros
}

const EscolhaProcedimento: React.FC<{
  metodo: ENDMethod
  cadastros: CadastrosDoLaudo
  base: BaseLaudo
  aoMudarBase: (parcial: Partial<BaseLaudo>) => void
  aoMudarIdent: (parcial: Partial<IdentificacaoEnsaio>) => void
}> = ({ metodo, cadastros, base, aoMudarBase, aoMudarIdent }) => {
  const opcoes = cadastros.procedimentos.filter((p) => p.method === metodo && (p.active || p.id === base.procedimentoId))
  if (opcoes.length === 0) {
    return <p className="lf-descricao" style={{ gridColumn: '1 / -1' }}>{t(`Não há procedimento de ${termo(METHOD_LABELS[metodo].label)} cadastrado. Peça ao administrador para cadastrar em Procedimentos; sem ele o laudo não pode ser enviado para revisão.`, `There is no ${termo(METHOD_LABELS[metodo].label)} procedure registered. Ask the administrator to register it under Procedures; without it the report cannot be submitted for review.`, `No hay procedimiento de ${termo(METHOD_LABELS[metodo].label)} registrado. Pida al administrador que lo registre en Procedimientos; sin él el informe no puede enviarse a revisión.`)}</p>
  }
  const escolhido = opcoes.find((p) => p.id === base.procedimentoId)
  return (
    <div className="lf-coluna" style={{ gap: '6px', gridColumn: '1 / -1' }}>
      <Selecao
        rotulo={t('Procedimento usado neste laudo (obrigatório)', 'Procedure used in this report (required)', 'Procedimiento usado en este informe (obligatorio)')}
        valor={base.procedimentoId ?? ''}
        vazio={t('Escolha o procedimento', 'Choose the procedure', 'Elija el procedimiento')}
        opcoes={opcoes.map((p) => ({ valor: p.id, rotulo: `${p.code} rev. ${p.revision}: ${p.title}${p.active ? '' : t(' (substituído)', ' (replaced)', ' (sustituido)')}` }))}
        aoMudar={(id) => {
          const p = opcoes.find((x) => x.id === id)
          aoMudarBase({ procedimentoId: id || null })
          if (p) aoMudarIdent({ procedimento: p.code, revisaoProcedimento: p.revision })
        }}
      />
      {escolhido && !escolhido.active && <p className="lf-alerta" role="alert">{t('Este procedimento já tem revisão mais nova. Confira se o ensaio foi feito por esta revisão.', 'This procedure already has a newer revision. Check whether the test followed this revision.', 'Este procedimiento ya tiene una revisión más nueva. Verifique si el ensayo se hizo con esta revisión.')}</p>}
    </div>
  )
}

export const EscolhaAparelhos: React.FC<{
  metodo: ENDMethod
  cadastros: CadastrosDoLaudo | null
  base: BaseLaudo
  aoMudarBase: (parcial: Partial<BaseLaudo>) => void
  aoPreencher: (dados: AparelhoEnsaio) => void
}> = ({ metodo, cadastros, base, aoMudarBase, aoPreencher }) => {
  if (!cadastros) return null
  const dispensa = METODOS_SEM_APARELHO.includes(metodo)
  const lista = cadastros.aparelhos.filter((a) =>
    base.aparelhoIds.includes(a.id) || ((a.methods.length === 0 || a.methods.includes(metodo)) && a.situacao !== 'fora_de_uso'))
  const alternar = (id: string) => {
    const marcado = base.aparelhoIds.includes(id)
    const aparelhoIds = marcado ? base.aparelhoIds.filter((x) => x !== id) : [...base.aparelhoIds, id]
    aoMudarBase({ aparelhoIds })
    const a = cadastros.aparelhos.find((x) => x.id === id)
    if (!marcado && base.aparelhoIds.length === 0 && a) {
      aoPreencher({ aparelhoFabricante: a.manufacturer ?? '', aparelhoModelo: a.model ?? '', aparelhoSerie: a.serial_number ?? '' })
    }
  }
  return (
    <div className="lf-coluna" style={{ gap: '8px', marginBottom: '12px' }}>
      <p className="lf-descricao">
        {dispensa ? t('Aparelho cadastrado usado no ensaio (opcional neste método).', 'Registered instrument used in the test (optional for this method).', 'Equipo registrado usado en el ensayo (opcional en este método).') : t('Marque o aparelho cadastrado usado no ensaio (obrigatório para enviar à revisão).', 'Select the registered instrument used in the test (required to submit for review).', 'Marque el equipo registrado usado en el ensayo (obligatorio para enviar a revisión).')}
      </p>
      {lista.length === 0 && (
        <p className="lf-descricao">{t(`Não há aparelho de ${termo(METHOD_LABELS[metodo].label)} cadastrado. Peça ao administrador para cadastrar em Aparelhos.`, `There is no ${termo(METHOD_LABELS[metodo].label)} instrument registered. Ask the administrator to register it under Instruments.`, `No hay equipo de ${termo(METHOD_LABELS[metodo].label)} registrado. Pida al administrador que lo registre en Equipos.`)}</p>
      )}
      {lista.map((a) => {
        const marcado = base.aparelhoIds.includes(a.id)
        const calibracao = calibracaoNaData(cadastros.calibracoes, a.id, base.data)
        const ruim = a.situacao === 'nao_confiavel'
        const detalhes = [a.patrimonio && `${t('Patrimônio', 'Asset', 'Activo')} ${a.patrimonio}`, a.serial_number && `${t('Série', 'Serial', 'Serie')} ${a.serial_number}`].filter(Boolean).join(' · ')
        return (
          <div key={a.id} className="lf-linha" style={{ padding: '8px 12px' }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: '10px', cursor: 'pointer', minHeight: '32px' }}>
              <input type="checkbox" aria-label={`${a.name}${a.patrimonio ? `, patrimônio ${a.patrimonio}` : ''}`} checked={marcado} disabled={ruim && !marcado} onChange={() => alternar(a.id)} style={{ width: '18px', height: '18px', flexShrink: 0 }} />
              <span>
                <strong>{a.name}</strong>
                {detalhes && <span className="lf-descricao" style={{ display: 'block' }}>{detalhes}</span>}
                <span className="lf-descricao" style={{ display: 'block' }}>
                  {calibracao ? t(`Calibração ${calibracao.certificate_number} vale até ${dataDoDia(calibracao.valid_until)}`, `Calibration ${calibracao.certificate_number} valid until ${dataDoDia(calibracao.valid_until)}`, `Calibración ${calibracao.certificate_number} vale hasta ${dataDoDia(calibracao.valid_until)}`) : t('Sem calibração válida na data do ensaio', 'No valid calibration on the test date', 'Sin calibración válida en la fecha del ensayo')}
                  {a.situacao !== 'em_uso' ? ` · ${NOME_SITUACAO[a.situacao]}` : ''}
                </span>
              </span>
            </label>
            {marcado && ruim && <p className="lf-alerta" role="alert">{t('Aparelho marcado como não confiável. Troque o aparelho: o laudo não pode ser enviado com ele.', 'Instrument marked as unreliable. Change it: the report cannot be submitted with it.', 'Equipo marcado como no confiable. Cambie el equipo: el informe no puede enviarse con él.')}</p>}
            {marcado && !calibracao && <p className="lf-alerta" role="alert">{t('Este aparelho não tem calibração válida na data do ensaio. O laudo não pode ser enviado com ele.', 'This instrument has no valid calibration on the test date. The report cannot be submitted with it.', 'Este equipo no tiene calibración válida en la fecha del ensayo. El informe no puede enviarse con él.')}</p>}
          </div>
        )
      })}
    </div>
  )
}

export const BlocoIdentificacao: React.FC<{
  base: BaseLaudo
  aoMudarBase: (parcial: Partial<BaseLaudo>) => void
  ident: IdentificacaoEnsaio
  aoMudarIdent: (parcial: Partial<IdentificacaoEnsaio>) => void
  metodo?: ENDMethod
  cadastros?: CadastrosDoLaudo | null
}> = ({ base, aoMudarBase, ident, aoMudarIdent, metodo, cadastros }) => (
  <Secao titulo={t('Identificação', 'Identification', 'Identificación')}>
    <div className="lf-grade">
      {metodo && cadastros && <EscolhaProcedimento metodo={metodo} cadastros={cadastros} base={base} aoMudarBase={aoMudarBase} aoMudarIdent={aoMudarIdent} />}
      <Campo rotulo={t('Cliente', 'Client', 'Cliente')} valor={ident.cliente} aoMudar={(v) => aoMudarIdent({ cliente: v })} />
      <Campo rotulo={t('Obra ou fabricante', 'Project or manufacturer', 'Obra o fabricante')} valor={ident.obra} aoMudar={(v) => aoMudarIdent({ obra: v })} />
      <Campo rotulo={t('Equipamento ou tubulação', 'Equipment or piping', 'Equipo o tubería')} obrigatorio placeholder={t('Ex: V-2104', 'E.g.: V-2104', 'Ej.: V-2104')} valor={base.equipmentTag} aoMudar={(v) => aoMudarBase({ equipmentTag: v })} />
      <Campo rotulo={t('Item ensaiado', 'Tested item', 'Ítem ensayado')} valor={ident.itemEnsaiado} aoMudar={(v) => aoMudarIdent({ itemEnsaiado: v })} />
      <Campo rotulo={t('Local do ensaio', 'Test location', 'Lugar del ensayo')} valor={base.local} aoMudar={(v) => aoMudarBase({ local: v })} />
      <Campo rotulo={t('Desenho de referência', 'Reference drawing', 'Dibujo de referencia')} valor={ident.desenho} aoMudar={(v) => aoMudarIdent({ desenho: v })} />
      <Campo rotulo={t('Material', 'Material', 'Material')} valor={ident.material} aoMudar={(v) => aoMudarIdent({ material: v })} />
      <Campo rotulo={t('Data do ensaio', 'Test date', 'Fecha del ensayo')} tipo="date" valor={base.data} aoMudar={(v) => aoMudarBase({ data: v })} />
      <Campo rotulo={t('Procedimento', 'Procedure', 'Procedimiento')} valor={ident.procedimento} aoMudar={(v) => aoMudarIdent({ procedimento: v })} />
      <Campo rotulo={t('Revisão do procedimento', 'Procedure revision', 'Revisión del procedimiento')} valor={ident.revisaoProcedimento} aoMudar={(v) => aoMudarIdent({ revisaoProcedimento: v })} />
      <Campo rotulo={t('Norma de referência', 'Reference standard', 'Norma de referencia')} valor={base.norma} aoMudar={(v) => aoMudarBase({ norma: v })} />
      <Campo rotulo={t('Critério de aceitação', 'Acceptance criteria', 'Criterio de aceptación')} valor={base.criterio} aoMudar={(v) => aoMudarBase({ criterio: v })} />
      <Campo rotulo={t('Plano de inspeção e teste', 'Inspection and test plan', 'Plan de inspección y ensayo')} valor={ident.planoInspecao} aoMudar={(v) => aoMudarIdent({ planoInspecao: v })} />
      <Selecao
        rotulo={t('Idioma do PDF oficial', 'Official PDF language', 'Idioma del PDF oficial')}
        valor={base.idiomaPdf}
        opcoes={[{ valor: 'pt', rotulo: 'Português' }, { valor: 'en', rotulo: 'English' }, { valor: 'es', rotulo: 'Español' }]}
        aoMudar={(v) => aoMudarBase({ idiomaPdf: v as BaseLaudo['idiomaPdf'] })}
      />
    </div>
  </Secao>
)

// somenteLeitura: laudo travado (em revisão ou emitido). Os avisos olham os cadastros de quem está
// na tela, que aí é o revisor e não o inspetor do laudo; o servidor já conferiu tudo no envio.
export const BlocoResponsavel: React.FC<{ base: BaseLaudo; aoMudar: (parcial: Partial<BaseLaudo>) => void; exemploSnqc: string; metodo: ENDMethod; cadastros?: CadastrosDoLaudo | null; somenteLeitura?: boolean }> = ({ base, aoMudar, exemploSnqc, metodo, cadastros, somenteLeitura }) => {
  const { user } = useAuth()
  const [qualificacoes, setQualificacoes] = useState<Qualificacao[] | null>(null)

  useEffect(() => {
    if (!user?.id) return
    let ativo = true
    void minhasQualificacoes(user.id).then((lista) => { if (ativo) setQualificacoes(lista.filter((q) => q.method === metodo)) })
    return () => { ativo = false }
  }, [user?.id, metodo])

  const escolhida = qualificacoes?.find((q) => q.id === base.qualificacaoId)
  const vencida = !somenteLeitura && escolhida && !qualificacaoValida(escolhida, base.data)
  const semExame = !somenteLeitura && cadastros && !exameNaData(cadastros.examesDeVista, base.data)

  return (
    <Secao titulo={t('Responsável técnico', 'Responsible engineer', 'Responsable técnico')}>
      <div className="lf-coluna">
        <Campo rotulo={t('Inspetor', 'Inspector', 'Inspector')} obrigatorio valor={base.inspetor} aoMudar={(v) => aoMudar({ inspetor: v })} />
        {qualificacoes && qualificacoes.length > 0 && (
          <Selecao
            rotulo={t('Certificado usado neste laudo', 'Certificate used in this report', 'Certificado usado en este informe')}
            valor={base.qualificacaoId ?? ''}
            vazio={t('Escolha o certificado', 'Choose the certificate', 'Elija el certificado')}
            opcoes={qualificacoes.map((q) => ({
              valor: q.id,
              rotulo: `${descreverQualificacao(q)}, ${t('válida até', 'valid until', 'válida hasta')} ${dataDoDia(q.valid_until)}${qualificacaoValida(q, base.data) ? '' : t(' (vencida)', ' (expired)', ' (vencida)')}`,
            }))}
            aoMudar={(id) => {
              const q = qualificacoes.find((x) => x.id === id)
              aoMudar({ qualificacaoId: id || null, ...(q ? { snqc: descreverQualificacao(q) } : {}) })
            }}
          />
        )}
        {vencida && <p className="lf-alerta" role="alert">{t('Este certificado está vencido na data do ensaio. O laudo não poderá ser enviado para revisão com ele.', 'This certificate is expired on the test date. The report cannot be submitted for review with it.', 'Este certificado está vencido en la fecha del ensayo. El informe no podrá enviarse a revisión con él.')}</p>}
        {!somenteLeitura && qualificacoes && qualificacoes.length === 0 && (
          <p className="lf-descricao">{t(`Você não tem certificado ISO 9712 de ${termo(METHOD_LABELS[metodo].label)} cadastrado. Peça ao administrador para cadastrar em Equipe; sem ele o laudo não pode ser enviado para revisão.`, `You have no ISO 9712 ${termo(METHOD_LABELS[metodo].label)} certificate registered. Ask the administrator to register it under Team; without it the report cannot be submitted for review.`, `No tiene certificado ISO 9712 de ${termo(METHOD_LABELS[metodo].label)} registrado. Pida al administrador que lo registre en Equipo; sin él el informe no puede enviarse a revisión.`)}</p>
        )}
        <Campo rotulo={t('Certificado ISO 9712', 'ISO 9712 Certificate', 'Certificado ISO 9712')} obrigatorio placeholder={exemploSnqc} valor={base.snqc} aoMudar={(v) => aoMudar({ snqc: v })} />
        {semExame && <p className="lf-alerta" role="alert">{t('Seu exame de vista não está registrado ou não vale na data do ensaio. Peça ao administrador para registrar em Equipe; sem ele o laudo não pode ser enviado para revisão.', 'Your vision exam is not recorded or not valid on the test date. Ask the administrator to record it under Team; without it the report cannot be submitted for review.', 'Su examen de vista no está registrado o no vale en la fecha del ensayo. Pida al administrador que lo registre en Equipo; sin él el informe no puede enviarse a revisión.')}</p>}
      </div>
    </Secao>
  )
}

export const BlocoConclusao: React.FC<{
  base: BaseLaudo
  aoMudar: (parcial: Partial<BaseLaudo>) => void
  temReprovada: boolean
  aviso?: string
  erro: string | null
  salvando: boolean
  aoCancelar: () => void
  children?: React.ReactNode
}> = ({ base, aoMudar, temReprovada, aviso = "Atenção: há indicação reprovada, mas o laudo está como aprovado.", erro, salvando, aoCancelar, children }) => (
  <>
    <Secao titulo={t('Conclusão', 'Conclusion', 'Conclusión')}>
      <div className="lf-coluna">
        <Selecao
          rotulo={t('Laudo', 'Report', 'Informe')}
          valor={base.veredito}
          aoMudar={(v) => aoMudar({ veredito: v as BaseLaudo['veredito'] })}
          opcoes={[
            { valor: 'rascunho', rotulo: t('Em preenchimento', 'In progress', 'En preparación') },
            { valor: 'aprovado', rotulo: t('Aprovado', 'Approved', 'Aprobado') },
            { valor: 'reprovado', rotulo: t('Reprovado', 'Rejected', 'Rechazado') },
          ]}
        />
        {temReprovada && base.veredito === 'aprovado' && (
          <p className="lf-alerta" role="alert">{aviso}</p>
        )}
        {children}
        <AreaTexto rotulo={t('Parecer técnico', 'Technical opinion', 'Dictamen técnico')} valor={base.parecer} aoMudar={(v) => aoMudar({ parecer: v })} />
        <AreaTexto rotulo={t('Observações', 'Remarks', 'Observaciones')} valor={base.observacoes} aoMudar={(v) => aoMudar({ observacoes: v })} />
      </div>
    </Secao>
    <section className="lf-secao">
      {erro && <p className="lf-alerta" role="alert">{erro}</p>}
      <div className="lf-acoes">
        <button type="button" className="lf-botao" onClick={aoCancelar}>{t('Cancelar', 'Cancel', 'Cancelar')}</button>
        <button type="submit" className="lf-botao lf-botao-primario" disabled={salvando}>
          {salvando ? t('Salvando...', 'Saving...', 'Guardando...') : t('Registrar laudo', 'Save report', 'Registrar informe')}
        </button>
      </div>
    </section>
  </>
)

// ── Fotos e telas do aparelho ──

export interface FotoRascunho {
  id: string
  anexoId?: string
  arquivo?: File
  url: string
  legenda: string
  repetida?: boolean
}

export function useFotos(salvas: FotoLaudo[] | undefined) {
  const [fotos, setFotos] = useState<FotoRascunho[]>([])
  const removidas = useRef<string[]>([])
  const urls = useRef<string[]>([])

  useEffect(() => {
    let ativo = true
    ;(async () => {
      const carregadas: FotoRascunho[] = []
      for (const f of salvas ?? []) {
        try {
          const arquivo = await lerAnexo(f.anexoId)
          const url = URL.createObjectURL(arquivo)
          urls.current.push(url)
          carregadas.push({ id: f.anexoId, anexoId: f.anexoId, url, legenda: f.legenda })
        } catch {
          // Veio de outro aparelho e ainda não foi possível baixar, ou ainda não subiu de lá
          carregadas.push({ id: f.anexoId, anexoId: f.anexoId, url: '', legenda: f.legenda })
        }
      }
      if (ativo) setFotos(carregadas)
    })()
    const criadas = urls.current
    return () => {
      ativo = false
      criadas.forEach((u) => URL.revokeObjectURL(u))
    }
    // Carrega só ao abrir o formulário
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const adicionar = async (arquivos: FileList | File[] | null, laudoId: string, legenda = '') => {
    for (const arquivo of Array.from(arquivos ?? [])) {
      const url = URL.createObjectURL(arquivo)
      urls.current.push(url)
      const id = crypto.randomUUID()
      setFotos((atual) => [...atual, { id, arquivo, url, legenda }])
      try {
        const repetida = await imagemUsadaEmOutroLaudo(await hashDaFoto(arquivo), laudoId)
        if (repetida) setFotos((atual) => atual.map((f) => (f.id === id ? { ...f, repetida: true } : f)))
      } catch {
        // A verificação é só um aviso: não impede registrar a foto
      }
    }
  }

  const remover = (id: string) => {
    setFotos((atual) => {
      const alvo = atual.find((f) => f.id === id)
      if (alvo?.anexoId) removidas.current.push(alvo.anexoId)
      return atual.filter((f) => f.id !== id)
    })
  }

  const alterarLegenda = (id: string, legenda: string) => {
    setFotos((atual) => atual.map((f) => (f.id === id ? { ...f, legenda } : f)))
  }

  /** Grava as fotos novas no aparelho e devolve a lista para guardar no laudo. */
  const persistir = async (laudoId: string): Promise<FotoLaudo[]> => {
    const resultado: FotoLaudo[] = []
    for (const f of fotos) {
      if (f.anexoId) {
        resultado.push({ anexoId: f.anexoId, legenda: f.legenda })
      } else if (f.arquivo) {
        const meta = await salvarAnexo({ laudoId, tipo: 'foto', arquivo: f.arquivo })
        if (!resultado.some((r) => r.anexoId === meta.id)) resultado.push({ anexoId: meta.id, legenda: f.legenda })
      }
    }
    for (const id of removidas.current) {
      if (!resultado.some((r) => r.anexoId === id)) await removerAnexo(id, laudoId).catch(() => undefined)
    }
    return resultado
  }

  return { fotos, adicionar, remover, alterarLegenda, persistir }
}

export const BlocoFotos: React.FC<{
  titulo?: string
  descricao: string
  laudoId: string
  controle: ReturnType<typeof useFotos>
  sugestoes: string[]
}> = ({ titulo = t('Evidências', 'Evidence', 'Evidencias'), descricao, laudoId, controle, sugestoes }) => {
  const entrada = useRef<HTMLInputElement>(null)
  const [desenhando, setDesenhando] = useState(false)
  return (
    <Secao titulo={titulo} descricao={descricao}>
      <div className="lf-fotos">
        {controle.fotos.map((f, i) => (
          <div className="lf-foto" key={f.id}>
            {f.url
              ? <img src={f.url} alt={f.legenda || `${t('Evidência', 'Evidence', 'Evidencia')} ${i + 1}`} />
              : <p className="lf-descricao">{t('Imagem indisponível agora. Ela pode ainda não ter sido enviada pelo aparelho de origem. Confira a internet e abra o laudo de novo.', 'Image unavailable now. It may not have been uploaded yet by the source device. Check the internet and open the report again.', 'Imagen no disponible ahora. Puede que aún no la haya enviado el dispositivo de origen. Revise internet y abra el informe de nuevo.')}</p>}
            <Campo rotulo={`${t('Legenda da imagem', 'Image caption', 'Leyenda de la imagen')} ${i + 1}`} valor={f.legenda} sugestoes={sugestoes} aoMudar={(v) => controle.alterarLegenda(f.id, v)} />
            {f.repetida && <p className="lf-alerta" role="alert">{t('Atenção: esta mesma imagem já está em outro laudo.', 'Warning: this same image is already in another report.', 'Atención: esta misma imagen ya está en otro informe.')}</p>}
            <button type="button" className="lf-botao" onClick={() => controle.remover(f.id)}>
              <Trash2 size={16} strokeWidth={1.75} /> {t('Remover imagem', 'Remove image', 'Quitar imagen')}
            </button>
          </div>
        ))}
      </div>
      <input
        ref={entrada}
        type="file"
        accept="image/*"
        multiple
        hidden
        aria-label={t('Escolher imagens', 'Choose images', 'Elegir imágenes')}
        onChange={(e) => {
          void controle.adicionar(e.target.files, laudoId)
          e.target.value = ''
        }}
      />
      <div className="lf-fotos-botoes">
        <button type="button" className="lf-botao" onClick={() => entrada.current?.click()}>
          <ImagePlus size={16} strokeWidth={1.75} /> {t('Adicionar imagem', 'Add image', 'Agregar imagen')}
        </button>
        <button type="button" className="lf-botao" onClick={() => setDesenhando(true)}>
          <PenLine size={16} strokeWidth={1.75} /> {t('Desenhar croqui', 'Draw sketch', 'Dibujar croquis')}
        </button>
      </div>
      {desenhando && (
        <DesenhoCroqui
          aoFechar={() => setDesenhando(false)}
          aoSalvar={(arquivo) => {
            setDesenhando(false)
            void controle.adicionar([arquivo], laudoId, sugestoes.find((s) => /croqui|desenho/i.test(s)) ?? t('Croqui', 'Sketch', 'Croquis'))
          }}
        />
      )}
    </Secao>
  )
}
