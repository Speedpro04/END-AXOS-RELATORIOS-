// Monta as seções técnicas do laudo para a impressão em PDF.
import type { InspectionReport } from '../types/inspection'
import {
  CAMPOS_POR_METODO,
  colunasIndicacao,
  TIPOS_DEFEITO,
  resumirMedicoes,
  type AparelhoEnsaio,
  type DadosPadrao,
  type DadosPaut,
  type DadosUt,
  type FotoLaudo,
  type IdentificacaoEnsaio,
} from '../types/laudoEnsaio'
import { lerAnexo } from '../services/anexos'
import { campoNoIdioma, termo } from '../termos'
import { LOCALE, t as tx } from '../i18n'

type Esc = (texto: string | null | undefined) => string

export const ESTILO_TECNICO = `
h2 { font-size: 12px; margin: 16px 0 4px; }
.colunas td { width: 25%; }
.rotulo { display: block; color: #555; font-size: 9px; }
.medicoes { display: grid; grid-template-columns: repeat(8, 1fr); gap: 2px 8px; font-size: 10px; margin-top: 6px; }
.baixa { font-weight: bold; text-decoration: underline; }
.fotos { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-top: 6px; }
.fotos figure { margin: 0; break-inside: avoid; }
.fotos img { width: 100%; max-height: 260px; object-fit: contain; border: 1px solid #ccc; }
.fotos figcaption { font-size: 10px; margin-top: 2px; }
.assinaturas td { height: 60px; vertical-align: top; width: 33%; }
.larga { table-layout: fixed; }
.larga th, .larga td { font-size: 8px; padding: 2px 3px; overflow-wrap: anywhere; }
tr, .medicoes { break-inside: avoid; }
`

const paraDataUrl = (arquivo: Blob) =>
  new Promise<string>((resolve, reject) => {
    const leitor = new FileReader()
    leitor.onload = () => resolve(String(leitor.result))
    leitor.onerror = () => reject(leitor.error)
    leitor.readAsDataURL(arquivo)
  })

function grade(pares: Array<[string, string | undefined]>, esc: Esc): string {
  const preenchidos = pares.filter(([, v]) => v && v.trim())
  if (preenchidos.length === 0) return ''
  const linhas: string[] = []
  for (let i = 0; i < preenchidos.length; i += 4) {
    const celulas = preenchidos.slice(i, i + 4).map(([r, v]) => `<td><span class="rotulo">${esc(r)}</span>${esc(v)}</td>`)
    while (celulas.length < 4) celulas.push('<td></td>')
    linhas.push(`<tr>${celulas.join('')}</tr>`)
  }
  return `<table class="colunas">${linhas.join('')}</table>`
}

function tabela(cabecalho: string[], linhas: Array<Array<string | undefined>>, esc: Esc): string {
  const topo = cabecalho.map((c) => `<th>${esc(c)}</th>`).join('')
  const corpo = linhas.map((l) => `<tr>${l.map((v) => `<td>${esc(v) || '—'}</td>`).join('')}</tr>`).join('')
  return `<table class="larga"><thead><tr>${topo}</tr></thead><tbody>${corpo}</tbody></table>`
}

const defeito = (codigo: string) => termo(TIPOS_DEFEITO.find((d) => d.valor === codigo)?.rotulo ?? '')
const resultado = (r: string) => (r === 'A' ? tx('Aprovada', 'Accepted', 'Aprobada') : r === 'R' ? tx('Reprovada', 'Rejected', 'Rechazada') : '')

function identificacao(t: Partial<IdentificacaoEnsaio & AparelhoEnsaio>, esc: Esc): string {
  return grade([
    [tx('Contratante', 'Client', 'Contratante'), t.cliente],
    [tx('Obra ou fabricante', 'Project or manufacturer', 'Obra o fabricante'), t.obra],
    [tx('Item ensaiado', 'Tested item', 'Ítem ensayado'), t.itemEnsaiado],
    [tx('Desenho de referência', 'Reference drawing', 'Dibujo de referencia'), t.desenho],
    [tx('Material', 'Material', 'Material'), t.material],
    [tx('Procedimento', 'Procedure', 'Procedimiento'), [t.procedimento, t.revisaoProcedimento && `rev. ${t.revisaoProcedimento}`].filter(Boolean).join(' ')],
    [tx('Plano de inspeção e teste', 'Inspection and test plan', 'Plan de inspección y ensayo'), t.planoInspecao],
    [tx('Aparelho', 'Instrument', 'Equipo'), [t.aparelhoFabricante, t.aparelhoModelo].filter(Boolean).join(' ')],
    [tx('Número de série do aparelho', 'Instrument serial number', 'Número de serie del equipo'), t.aparelhoSerie],
  ], esc)
}

function secoesUt(t: Partial<DadosUt>, esc: Esc): string {
  const termico = { antes: tx('Antes do tratamento', 'Before treatment', 'Antes del tratamiento'), depois: tx('Depois do tratamento', 'After treatment', 'Después del tratamiento'), nao_houve: tx('Não houve', 'None', 'No hubo'), '': '' }[t.tratamentoTermico ?? '']
  let html = `<h2>${tx('Condições do ensaio', 'Test conditions', 'Condiciones del ensayo')}</h2>` + grade([
    [tx('Temperatura da superfície', 'Surface temperature', 'Temperatura de la superficie'), t.temperatura && `${t.temperatura} °C`],
    [tx('Condição da superfície', 'Surface condition', 'Condición de la superficie'), t.condicaoSuperficie],
    [tx('Acoplante', 'Couplant', 'Acoplante'), t.acoplante],
    [tx('Técnica', 'Technique', 'Técnica'), t.tecnica],
    [tx('Bloco padrão', 'Reference block', 'Bloque patrón'), t.blocoPadrao],
    [tx('Bloco de referência', 'Reference block', 'Bloque de referencia'), t.blocoReferencia],
    [tx('Tipo de junta', 'Joint type', 'Tipo de junta'), t.tipoJunta],
    [tx('Tratamento térmico', 'Heat treatment', 'Tratamiento térmico'), termico],
  ], esc)
  if (t.cabecotes?.length) {
    html += `<h2>${tx('Cabeçotes e calibração', 'Probes and calibration', 'Palpadores y calibración')}</h2>` + tabela(
      [tx('Fabricante', 'Manufacturer', 'Fabricante'), tx('Modelo', 'Model', 'Modelo'), tx('Série', 'Serial', 'Serie'), tx('Dimensões', 'Dimensions', 'Dimensiones'), tx('Ângulo', 'Angle', 'Ángulo'), tx('Freq.', 'Freq.', 'Frec.'), tx('Esp. peça', 'Part thk.', 'Esp. pieza'), tx('Esp. bloco', 'Block thk.', 'Esp. bloque'), 'GR', 'GA', 'GC', 'GV', tx('Superfície', 'Surface', 'Superficie')],
      t.cabecotes.map((c) => [c.fabricante, c.modelo, c.serie, c.dimensoes, c.angulo, c.frequencia, c.espessuraPeca, c.espessuraBloco, c.ganhoReferencia, c.ganhoAuxiliar, c.ganhoCorrigido, c.ganhoVarredura, c.superficie]),
      esc,
    )
  }
  html += `<h2>${tx('Registro dos resultados', 'Results record', 'Registro de los resultados')}</h2>`
  html += t.indicacoes?.length
    ? tabela(
        [tx('Item', 'Item', 'Ítem'), tx('Peça ou junta', 'Part or joint', 'Pieza o junta'), tx('Tipo provável', 'Probable type', 'Tipo probable'), tx('Compr.', 'Length', 'Long.'), tx('Prof.', 'Depth', 'Prof.'), tx('Percurso', 'Path', 'Recorrido'), tx('Dist. borda', 'Edge dist.', 'Dist. borde'), tx('Local.', 'Loc.', 'Ubic.'), tx('Sup.', 'Surf.', 'Sup.'), 'A', 'B', 'C', 'D', tx('Cabeçote', 'Probe', 'Palpador'), tx('Raiz', 'Root', 'Raíz'), tx('Ench.', 'Fill', 'Relleno'), tx('Defeito', 'Defect', 'Defecto'), tx('Resultado', 'Result', 'Resultado')],
        t.indicacoes.map((i, n) => [String(n + 1), i.identificacao, i.tipoProvavel, i.comprimento, i.profundidade, i.percursoSonico, i.distanciaBorda, i.localizacao, i.superficie, i.nivelIndicacao, i.nivelReferencia, i.fatorAtenuacao, i.nivelDescontinuidade, i.cabecote, i.soldadorRaiz, i.soldadorEnchimento, i.tipoDefeito, resultado(i.resultado)]),
        esc,
      )
    : `<p>${tx('Nenhuma indicação registrada.', 'No indications recorded.', 'Ninguna indicación registrada.')}</p>`
  html += grade([
    [tx('Recomendação de ensaio complementar', 'Complementary test recommendation', 'Recomendación de ensayo complementario'), t.recomendacao],
    [tx('SIT nº', 'ITP no.', 'PIE n.º'), t.sit],
    [tx('RNC nº', 'NCR no.', 'RNC n.º'), t.rnc],
  ], esc)
  return html
}

function secoesPaut(t: Partial<DadosPaut>, esc: Esc): string {
  let html = `<h2>${tx('Calibração', 'Calibration', 'Calibración')}</h2>` + grade([
    [tx('Sonda', 'Probe', 'Sonda'), t.sonda],
    [tx('Cunha', 'Wedge', 'Zapata'), t.cunha],
    [tx('Ganho primário', 'Primary gain', 'Ganancia primaria'), t.ganhoPrimario && `${t.ganhoPrimario} dB`],
    [tx('Ganho de varredura', 'Scanning gain', 'Ganancia de barrido'), t.ganhoVarredura && `${t.ganhoVarredura} dB`],
    [tx('Ganho de avaliação', 'Evaluation gain', 'Ganancia de evaluación'), t.ganhoAvaliacao && `${t.ganhoAvaliacao} dB`],
  ], esc)
  if (t.modo === 'espessura') {
    const medicoes = t.medicoes ?? []
    const resumo = resumirMedicoes(medicoes, t.espessuraMinima ?? '')
    const baixos = new Set(resumo.abaixoDoLimite)
    const num = (n: number | null) => (n === null ? '' : `${n.toLocaleString(LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} mm`)
    html += `<h2>${tx('Peça', 'Part', 'Pieza')}</h2>` + grade([
      [tx('Tubo ou diâmetro', 'Pipe or diameter', 'Tubo o diámetro'), t.tubo],
      [tx('Espessura nominal', 'Nominal thickness', 'Espesor nominal'), t.espessuraNominal && `${t.espessuraNominal} mm`],
      [tx('Comprimento de varredura', 'Scan length', 'Longitud de barrido'), t.comprimentoVarredura && `${t.comprimentoVarredura} mm`],
      [tx('Espessura mínima aceita', 'Minimum accepted thickness', 'Espesor mínimo aceptado'), t.espessuraMinima && `${t.espessuraMinima} mm`],
    ], esc)
    html += `<h2>${tx('Medições de espessura', 'Thickness measurements', 'Mediciones de espesor')}</h2>` + grade([
      [tx('Pontos', 'Points', 'Puntos'), String(resumo.total)],
      [tx('Mínima', 'Minimum', 'Mínima'), num(resumo.minimo)],
      [tx('Máxima', 'Maximum', 'Máxima'), num(resumo.maximo)],
      [tx('Média', 'Average', 'Promedio'), num(resumo.media)],
    ], esc)
    if (baixos.size > 0) html += `<p><strong>${tx('Pontos abaixo da espessura mínima:', 'Points below minimum thickness:', 'Puntos por debajo del espesor mínimo:')}</strong> ${[...baixos].join(', ')}.</p>`
    html += `<div class="medicoes">${medicoes.map((m, i) => `<span class="${baixos.has(i + 1) ? 'baixa' : ''}">${i + 1} - ${esc(m)} mm</span>`).join('')}</div>`
  } else {
    const junta = t.tipoJunta === 'longitudinal' ? tx('Longitudinal', 'Longitudinal', 'Longitudinal') : t.tipoJunta === 'circunferencial' ? tx('Circunferencial', 'Circumferential', 'Circunferencial') : ''
    html += `<h2>${tx('Junta', 'Joint', 'Junta')}</h2>` + grade([
      [tx('Tipo de junta', 'Joint type', 'Tipo de junta'), junta],
      [tx('Diâmetro externo', 'Outside diameter', 'Diámetro exterior'), t.diametroExterno && `${t.diametroExterno} mm`],
      [tx('Espessura', 'Thickness', 'Espesor'), t.espessura && `${t.espessura} mm`],
    ], esc)
    html += `<h2>${tx('Registro dos resultados', 'Results record', 'Registro de los resultados')}</h2>`
    html += t.indicacoes?.length
      ? tabela(
          [tx('Item', 'Item', 'Ítem'), tx('Junta', 'Joint', 'Junta'), tx('Posição', 'Position', 'Posición'), tx('Compr.', 'Length', 'Long.'), tx('Prof.', 'Depth', 'Prof.'), tx('Defeito', 'Defect', 'Defecto'), tx('Resultado', 'Result', 'Resultado')],
          t.indicacoes.map((i, n) => [String(n + 1), i.identificacao, i.posicao, i.comprimento, i.profundidade, defeito(i.tipoDefeito), resultado(i.resultado)]),
          esc,
        )
      : `<p>${tx('Nenhuma descontinuidade registrada.', 'No discontinuities recorded.', 'Ninguna discontinuidad registrada.')}</p>`
  }
  return html
}

function secoesPadrao(t: Partial<DadosPadrao> & Record<string, unknown>, metodo: InspectionReport['method'], esc: Esc): string {
  const extras = (CAMPOS_POR_METODO[metodo] ?? []).map(campoNoIdioma).map(({ chave, rotulo, opcoes }): [string, string | undefined] => {
    const valor = typeof t[chave] === 'string' ? (t[chave] as string) : ''
    return [rotulo, opcoes?.find((o) => o.valor === valor)?.rotulo ?? valor]
  })
  let html = `<h2>${tx('Condições do ensaio', 'Test conditions', 'Condiciones del ensayo')}</h2>` + grade([
    [tx('Temperatura da superfície', 'Surface temperature', 'Temperatura de la superficie'), t.temperatura && `${t.temperatura} °C`],
    [tx('Condição da superfície', 'Surface condition', 'Condición de la superficie'), t.condicaoSuperficie],
    [tx('Técnica', 'Technique', 'Técnica'), t.tecnica],
    ...extras,
  ], esc)
  html += `<h2>${tx('Registro dos resultados', 'Results record', 'Registro de los resultados')}</h2>`
  const colunas = colunasIndicacao(metodo).map(campoNoIdioma)
  html += t.indicacoes?.length
    ? tabela(
        [tx('Item', 'Item', 'Ítem'), tx('Peça ou junta', 'Part or joint', 'Pieza o junta'), ...colunas.map((c) => c.rotulo), tx('Tipo de indicação', 'Indication type', 'Tipo de indicación'), tx('Resultado', 'Result', 'Resultado')],
        t.indicacoes.map((i, n) => [String(n + 1), i.identificacao, ...colunas.map((c) => i[c.chave]), i.tipo, resultado(i.resultado)]),
        esc,
      )
    : `<p>${tx('Nenhuma indicação registrada.', 'No indications recorded.', 'Ninguna indicación registrada.')}</p>`
  html += grade([
    [tx('Recomendação de ensaio complementar', 'Complementary test recommendation', 'Recomendación de ensayo complementario'), t.recomendacao],
    [tx('SIT nº', 'ITP no.', 'PIE n.º'), t.sit],
    [tx('RNC nº', 'NCR no.', 'RNC n.º'), t.rnc],
  ], esc)
  return html
}

async function secaoFotos(fotos: FotoLaudo[] | undefined, esc: Esc): Promise<string> {
  if (!fotos?.length) return ''
  const itens: string[] = []
  for (const f of fotos) {
    try {
      const url = await paraDataUrl(await lerAnexo(f.anexoId))
      itens.push(`<figure><img src="${url}" alt="${esc(f.legenda)}"><figcaption>${esc(f.legenda)}</figcaption></figure>`)
    } catch {
      itens.push(`<figure><figcaption>${esc(f.legenda)} ${tx('(imagem indisponível)', '(image unavailable)', '(imagen no disponible)')}</figcaption></figure>`)
    }
  }
  return `<h2>${tx('Evidências', 'Evidence', 'Evidencias')}</h2><div class="fotos">${itens.join('')}</div>`
}

const LEGENDA = tx('AP: aprovado. RP: reprovado. FP: falta de penetração. FF: falta de fusão. PO: poro ou porosidade. TL: trinca longitudinal. TT: trinca transversal. IE: inclusão de escória. GR: ganho de referência. GA: ganho auxiliar. GC: ganho corrigido. GV: ganho de varredura.', 'AP: accepted. RP: rejected. FP: incomplete penetration. FF: lack of fusion. PO: pore or porosity. TL: longitudinal crack. TT: transverse crack. IE: slag inclusion. GR: reference gain. GA: auxiliary gain. GC: corrected gain. GV: scanning gain.', 'AP: aprobado. RP: rechazado. FP: falta de penetración. FF: falta de fusión. PO: poro o porosidad. TL: grieta longitudinal. TT: grieta transversal. IE: inclusión de escoria. GR: ganancia de referencia. GA: ganancia auxiliar. GC: ganancia corregida. GV: ganancia de barrido.')

/** Seções técnicas do laudo: UT e PAUT com formulário próprio, os demais no formulário padrão. */
export async function htmlTecnico(report: InspectionReport, esc: Esc): Promise<string> {
  const t = report.technicalData ?? {}
  if (t.esquema !== 'ut-solda-v1' && t.esquema !== 'paut-v1' && t.esquema !== 'padrao-v1') return ''
  const especifico =
    t.esquema === 'ut-solda-v1' ? secoesUt(t as DadosUt, esc)
      : t.esquema === 'paut-v1' ? secoesPaut(t as DadosPaut, esc)
        : secoesPadrao(t as Partial<DadosPadrao> & Record<string, unknown>, report.method, esc)
  const observacoes = t.observacoes ? `<h2>${tx('Observações', 'Remarks', 'Observaciones')}</h2><p>${esc(t.observacoes as string)}</p>` : ''
  return `
    <h2>${tx('Identificação do ensaio', 'Test identification', 'Identificación del ensayo')}</h2>
    ${identificacao(t as DadosUt, esc)}
    ${t.conclusao === 'aprovado' || t.conclusao === 'reprovado' ? `<p><strong>${tx('Laudo:', 'Report:', 'Informe:')}</strong> ${t.conclusao === 'aprovado' ? tx('Aprovado', 'Approved', 'Aprobado') : tx('Reprovado', 'Rejected', 'Rechazado')}</p>` : ''}
    ${especifico}
    ${observacoes}
    ${await secaoFotos(t.fotos as FotoLaudo[] | undefined, esc)}
    ${t.esquema === 'padrao-v1' ? '' : `<p style="font-size:9px;color:#555;margin-top:10px">${LEGENDA}</p>`}
    <table class="assinaturas" style="margin-top:12px">
      <tr>
        <td><span class="rotulo">${tx('Inspetor', 'Inspector', 'Inspector')}</span>${esc(report.inspectorName)}<br>${esc(report.inspectorSNQC)}</td>
        <td><span class="rotulo">${tx('Controle da qualidade', 'Quality control', 'Control de calidad')}</span></td>
        <td><span class="rotulo">${tx('Fiscalização', 'Client inspection', 'Fiscalización')}</span></td>
      </tr>
    </table>
  `
}
