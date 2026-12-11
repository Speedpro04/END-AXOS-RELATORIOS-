import React, { useCallback, useEffect, useState } from 'react'
import { Secao, Selecao } from '../laudo/CamposLaudo'
import {
  baixarDataBook, baixarPreviaDataBook, gerarDataBookOficial, versoesDataBook, type Resposta, type VersaoDataBook,
} from '../../services/acervo'
import { IDIOMA, IDIOMAS, LOCALE, t } from '../../i18n'

// Data book da obra (migração 0020): capa, índice e os PDFs oficiais dos laudos emitidos.
// A prévia sai a pedido e não é guardada; o oficial nasce no encerramento e fica guardado.

const quando = (iso: string) => new Date(iso).toLocaleString(LOCALE, { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })

export const DataBookObra: React.FC<{ siteId: string; concluida: boolean; concludedAt: string | null; atualizar: number }> = ({ siteId, concluida, concludedAt, atualizar }) => {
  const [idioma, setIdioma] = useState<string>(IDIOMA)
  const [versoes, setVersoes] = useState<VersaoDataBook[]>([])
  const [resposta, setResposta] = useState<Resposta | null>(null)
  const [ocupado, setOcupado] = useState<string | null>(null)

  const carregar = useCallback(async () => {
    try { setVersoes(await versoesDataBook(siteId)) } catch { /* sem internet: a lista volta depois */ }
  }, [siteId])

  useEffect(() => { void carregar() }, [carregar, atualizar])

  const fazer = async (qual: string, acao: () => Promise<Resposta>) => {
    setOcupado(qual); setResposta(null)
    setResposta(await acao())
    await carregar()
    setOcupado(null)
  }

  const desteEncerramento = !!concludedAt && versoes.some((v) => new Date(v.concluded_at).getTime() === new Date(concludedAt).getTime())
  const nomeIdioma = (codigo: string) => IDIOMAS.find((i) => i.codigo === codigo)?.nome ?? codigo

  return (
    <Secao
      titulo={t('Data book da obra', 'Project data book', 'Data book de la obra')}
      descricao={t('Um arquivo ZIP com um PDF único (capa, índice e os laudos emitidos, cada um com seu QR Code e selo) e os PDFs oficiais originais. A prévia sai a qualquer momento e não vale como oficial. O oficial é gerado e guardado quando a obra é concluída.', 'A ZIP file with a single PDF (cover, index and the issued reports, each with its QR Code and seal) and the original official PDFs. The preview can be made at any time and is not official. The official one is generated and stored when the project is completed.', 'Un archivo ZIP con un PDF único (portada, índice y los informes emitidos, cada uno con su código QR y sello) y los PDF oficiales originales. La vista previa sale en cualquier momento y no vale como oficial. El oficial se genera y se guarda cuando la obra se concluye.')}
    >
      {resposta && <p className={resposta.ok ? (resposta.concluido ? 'lf-concluido' : 'lf-descricao') : 'lf-alerta'} role={resposta.ok ? 'status' : 'alert'}>{resposta.ok ? <strong>{resposta.mensagem}</strong> : resposta.mensagem}</p>}

      <Selecao rotulo={t('Idioma da capa e do índice', 'Language of the cover and index', 'Idioma de la portada y del índice')}
        valor={idioma} aoMudar={setIdioma} opcoes={IDIOMAS.map((i) => ({ valor: i.codigo, rotulo: i.nome }))} />
      <p className="lf-descricao">{t('Cada laudo continua no idioma em que foi emitido.', 'Each report stays in the language it was issued in.', 'Cada informe sigue en el idioma en que fue emitido.')}</p>

      <div className="lf-acoes" style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
        <button type="button" className="lf-botao" disabled={!!ocupado}
          onClick={() => void fazer('previa', () => baixarPreviaDataBook(siteId, idioma))}>
          {ocupado === 'previa' ? t('Gerando...', 'Generating...', 'Generando...') : t('Baixar prévia do data book', 'Download data book preview', 'Descargar vista previa del data book')}
        </button>
        {concluida && !desteEncerramento && (
          <button type="button" className="lf-botao lf-botao-primario" disabled={!!ocupado}
            onClick={() => void fazer('oficial', () => gerarDataBookOficial(siteId, idioma))}>
            {ocupado === 'oficial' ? t('Gerando...', 'Generating...', 'Generando...') : t('Gerar data book oficial', 'Generate official data book', 'Generar data book oficial')}
          </button>
        )}
      </div>

      {versoes.length > 0 && (
        <div className="lf-coluna" style={{ gap: '8px' }}>
          <strong>{t('Data books oficiais guardados', 'Stored official data books', 'Data books oficiales guardados')}</strong>
          <ul className="lf-historico">
            {versoes.map((v) => (
              <li key={v.version}>
                <span>
                  <strong>{t('Versão', 'Version', 'Versión')} {v.version}</strong>{' '}
                  {t('do encerramento de', 'from the closing of', 'del cierre del')} {quando(v.concluded_at)}, {v.reports_count} {t('laudos', 'reports', 'informes')}, {nomeIdioma(v.language)}
                </span>
                <span className="lf-descricao" style={{ wordBreak: 'break-all' }}>SHA-256: {v.sha256}</span>
                <button type="button" className="lf-botao" disabled={!!ocupado} style={{ alignSelf: 'flex-start' }}
                  onClick={() => void fazer(`v${v.version}`, () => baixarDataBook(siteId, v.version))}>
                  {ocupado === `v${v.version}` ? t('Baixando...', 'Downloading...', 'Descargando...') : t('Baixar', 'Download', 'Descargar')}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Secao>
  )
}
