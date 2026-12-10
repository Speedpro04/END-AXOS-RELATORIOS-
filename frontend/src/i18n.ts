// Idioma do aplicativo: português, inglês ou espanhol.
// Cada texto da tela é escrito nas três línguas lado a lado: t('Entrar', 'Sign in', 'Ingresar').
// Os termos técnicos dos ensaios ficam em termos.ts, que também vai para o PDF.
// Trocar o idioma recarrega a página: os rascunhos ficam salvos no aparelho.

export type Idioma = 'pt' | 'en' | 'es'

export const IDIOMAS: { codigo: Idioma; sigla: string; nome: string }[] = [
  { codigo: 'pt', sigla: 'PT', nome: 'Português' },
  { codigo: 'en', sigla: 'EN', nome: 'English' },
  { codigo: 'es', sigla: 'ES', nome: 'Español' },
]

const CHAVE = 'axos_idioma'

function idiomaInicial(): Idioma {
  if (typeof window === 'undefined') return 'pt'
  const salvo = localStorage.getItem(CHAVE)
  if (salvo === 'pt' || salvo === 'en' || salvo === 'es') return salvo
  // Primeira visita: segue o idioma do navegador; o padrão é português
  const navegador = (navigator.language || 'pt').slice(0, 2)
  return navegador === 'en' || navegador === 'es' ? navegador : 'pt'
}

export const IDIOMA: Idioma = idiomaInicial()

/** Formato de data, hora e ordem alfabética do idioma escolhido. */
export const LOCALE = { pt: 'pt-BR', en: 'en-US', es: 'es' }[IDIOMA]

if (typeof document !== 'undefined') document.documentElement.lang = { pt: 'pt-BR', en: 'en', es: 'es' }[IDIOMA]

/** Texto no idioma escolhido. */
export function t(pt: string, en: string, es: string): string {
  return IDIOMA === 'en' ? en : IDIOMA === 'es' ? es : pt
}

export function trocarIdioma(novo: Idioma) {
  if (novo === IDIOMA) return
  localStorage.setItem(CHAVE, novo)
  window.location.reload()
}
