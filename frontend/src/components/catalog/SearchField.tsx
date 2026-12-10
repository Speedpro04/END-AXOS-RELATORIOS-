import { t } from '../../i18n'
interface SearchFieldProps {
  value: string
  onChange: (value: string) => void
  onClear: () => void
  resultCount: number
  onFocusFirstResult: () => void
  style?: React.CSSProperties
}

export const SearchField: React.FC<SearchFieldProps> = ({
  value,
  onChange,
  onClear,
  resultCount,
  onFocusFirstResult,
  style,
}) => {
  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === '/') {
      e.preventDefault()
      ;(e.target as HTMLInputElement).focus()
    }
    if (e.key === 'Escape') {
      onClear()
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      onFocusFirstResult()
    }
  }

  return (
    <div style={{ position: 'relative', width: '100%', ...style }}>
      <input
        id='catalogo-busca'
        type='text'
        aria-label={t(t('Buscar por método, sigla ou norma', 'Search by method, acronym or standard', 'Buscar por método, sigla o norma'), 'Search by method, acronym or standard', 'Buscar por método, sigla o norma')}
        placeholder={t(t('Buscar por método, sigla ou norma', 'Search by method, acronym or standard', 'Buscar por método, sigla o norma'), 'Search by method, acronym or standard', 'Buscar por método, sigla o norma')}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={handleKeyDown}
        autoComplete='off'
        spellCheck={false}
        style={{
          width: '100%',
          height: '48px',
          boxSizing: 'border-box',
          padding: '0 48px 0 40px',
          borderRadius: '5px',
          border: '1px solid var(--border)',
          background: 'var(--bg-surface)',
          color: 'var(--text-primary)',
          fontSize: '15px',
          fontFamily: 'Arial, Helvetica, sans-serif',
          outline: 'none',
          transition: 'border-color 0.12s ease-out, box-shadow 0.12s ease-out',
        }}
        onFocus={(e) => {
          e.currentTarget.style.borderColor = 'var(--accent)'
          e.currentTarget.style.boxShadow = '0 0 0 3px var(--input-focus-ring)'
        }}
        onBlur={(e) => {
          e.currentTarget.style.borderColor = 'var(--border)'
          e.currentTarget.style.boxShadow = 'none'
        }}
      />
      <span
        style={{
          position: 'absolute',
          left: '14px',
          top: '50%',
          transform: 'translateY(-50%)',
          color: 'var(--text-muted)',
          pointerEvents: 'none',
          userSelect: 'none',
        }}
        aria-hidden='true'
      >
        <svg width='16' height='16' viewBox='0 0 24 24' fill='none' stroke='currentColor' strokeWidth='1.75' strokeLinecap='round' strokeLinejoin='round'>
          <circle cx='11' cy='11' r='8' />
          <line x1='21' y1='21' x2='16.65' y2='16.65' />
        </svg>
      </span>
      <span
        style={{
          position: 'absolute',
          right: '40px',
          top: '50%',
          transform: 'translateY(-50%)',
          color: 'var(--text-muted)',
          pointerEvents: 'none',
          userSelect: 'none',
          fontSize: '11px',
          fontWeight: 500,
        }}
        aria-hidden='true'
      >
        /
      </span>
      {value.length > 0 && (
        <button
          type='button'
          onClick={onClear}
          style={{
            position: 'absolute',
            right: '10px',
            top: '50%',
            transform: 'translateY(-50%)',
            background: 'none',
            border: 'none',
            color: 'var(--text-muted)',
            cursor: 'pointer',
            padding: '4px',
            fontSize: '16px',
          }}
        >
          ×
        </button>
      )}
      <span
        role='status'
        aria-live='polite'
        aria-atomic='true'
        style={{
          position: 'absolute',
          left: '-9999px',
          width: '1px',
          height: '1px',
          overflow: 'hidden',
        }}
      >
        {resultCount === 0 ? t('Nenhum resultado encontrado', 'No results found', 'Ningún resultado encontrado') : `${resultCount} resultado(s) encontrado(s)`}
      </span>
    </div>
  )
}
