// Termos técnicos dos ensaios em inglês e espanhol, buscados pelo texto em português.
// Servem às telas e ao PDF oficial do laudo (npm run gerar:campos-pdf leva esta lista para a API).
// Antes de ir para laudo de cliente, cada termo deve ser conferido por alguém da área.
// Termo sem tradução aparece em português.
import { IDIOMA } from './i18n'
import { TERMOS } from './termosDados.ts'

export { TERMOS }

/** Termo técnico no idioma escolhido. */
export function termo(pt: string): string {
  if (IDIOMA === 'pt') return pt
  const tr = TERMOS[pt]
  if (tr) return tr[IDIOMA === 'en' ? 0 : 1]
  // Exemplo só com números e unidades: troca o "Ex:" e a vírgula decimal no inglês
  if (pt.startsWith('Ex: ')) {
    const resto = pt.slice(4)
    return IDIOMA === 'en' ? `E.g.: ${resto.replace(/(\d),(\d)/g, '$1.$2').replace(/ a /g, ' to ')}` : `Ej.: ${resto}`
  }
  return pt
}

/** Campo técnico do método com rótulo, exemplo e opções no idioma escolhido. */
export function campoNoIdioma<C extends { rotulo: string; placeholder?: string; opcoes?: Array<{ valor: string; rotulo: string }> }>(c: C): C {
  if (IDIOMA === 'pt') return c
  return {
    ...c,
    rotulo: termo(c.rotulo),
    placeholder: c.placeholder ? termo(c.placeholder) : c.placeholder,
    opcoes: c.opcoes?.map((o) => ({ ...o, rotulo: termo(o.rotulo) })),
  }
}
