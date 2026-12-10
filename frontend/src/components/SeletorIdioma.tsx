import React from 'react'
import { IDIOMA, IDIOMAS, t, trocarIdioma } from '../i18n'

/** Três botões PT, EN e ES. O idioma escolhido fica salvo neste aparelho. */
export const SeletorIdioma: React.FC<{ corTexto: string; corBorda: string; corAtivo: string; fundo: string }> = ({
  corTexto, corBorda, corAtivo, fundo,
}) => (
  <div role="group" aria-label={t('Idioma', 'Language', 'Idioma')} style={{ display: 'inline-flex', border: `1px solid ${corBorda}`, borderRadius: '8px', overflow: 'hidden', backgroundColor: fundo }}>
    {IDIOMAS.map((i, n) => {
      const ativo = i.codigo === IDIOMA
      return (
        <button
          key={i.codigo}
          type="button"
          lang={i.codigo}
          title={i.nome}
          aria-label={i.nome}
          aria-pressed={ativo}
          onClick={() => trocarIdioma(i.codigo)}
          style={{
            minWidth: '44px', minHeight: '44px', padding: '0 8px', border: 'none',
            borderLeft: n ? `1px solid ${corBorda}` : 'none',
            background: ativo ? corAtivo : 'transparent',
            color: ativo ? '#06222B' : corTexto,
            fontSize: '13px', fontWeight: 700, cursor: ativo ? 'default' : 'pointer',
          }}
        >
          {i.sigla}
        </button>
      )
    })}
  </div>
)
