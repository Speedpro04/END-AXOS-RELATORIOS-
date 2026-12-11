import React, { useEffect, useState } from 'react'
import { ArrowLeft, Home, List, Plus, Edit2, Flag } from 'lucide-react'
import { useAuth } from '../contexts/AuthContext'
import { useObra } from '../contexts/ObraContext'
import { ObraResumoAvanco } from '../components/obra/ObraResumoAvanco'
import { ObraEscopoPage } from './ObraEscopoPage'
import { FinalizacaoObra } from '../components/obra/FinalizacaoObra'
import { db } from '../services/dbDexie'
import { METHOD_LABELS, type ENDMethod, type InspectionReport, type ReportStatus } from '../types/inspection'
import { t } from '../i18n'
import { termo } from '../termos'

const FONT = 'Arial, Helvetica, sans-serif'

interface ObraContextoPageProps {
  onBack: () => void
  /** Abre o laudo novo do método, já ligado a esta obra */
  onNovoLaudo: (metodo: ENDMethod) => void
  onAbrirLaudo: (laudo: InspectionReport) => void
}

const SITUACAO: Record<ReportStatus, string> = {
  rascunho: t('Rascunho', 'Draft', 'Borrador'),
  enviado: t('Em revisão', 'Under review', 'En revisión'),
  aprovado: t('Aprovado', 'Approved', 'Aprobado'),
  reprovado: t('Reprovado', 'Rejected', 'Rechazado'),
  issued: t('Emitido', 'Issued', 'Emitido'),
  devolvido: t('Devolvido', 'Returned', 'Devuelto'),
  substituido: t('Substituído', 'Replaced', 'Sustituido'),
  cancelado: t('Cancelado', 'Canceled', 'Cancelado'),
}

const METODOS = Object.keys(METHOD_LABELS) as ENDMethod[]
const VOLTAR_PARA_LAUDOS = 'axos-voltar-para-laudos'

interface MenuItem {
  id: string
  label: string
  icon: React.ReactNode
  adminOnly?: boolean
}

export const ObraContextoPage: React.FC<ObraContextoPageProps> = ({ onBack, onNovoLaudo, onAbrirLaudo }) => {
  const { profile } = useAuth()
  const { obraAtual, selecionarObra } = useObra()
  // Quem abriu um laudo pela lista volta para a lista, e não para o resumo
  const [painelAtivo, setPainelAtivo] = useState(() => {
    const voltar = sessionStorage.getItem(VOLTAR_PARA_LAUDOS)
    sessionStorage.removeItem(VOLTAR_PARA_LAUDOS)
    return voltar && voltar === obraAtual?.id ? 'laudos' : 'resumo'
  })

  const [nomeContratante, setNomeContratante] = useState('—')
  useEffect(() => {
    if (!obraAtual?.client_id) return
    db.clients.get(obraAtual.client_id).then((c) => setNomeContratante(c?.legal_name ?? '—')).catch(() => undefined)
  }, [obraAtual?.client_id])

  // Laudos desta obra guardados no aparelho (os do servidor chegam pela sincronização)
  const [laudos, setLaudos] = useState<InspectionReport[] | null>(null)
  useEffect(() => {
    if (painelAtivo !== 'laudos' || !obraAtual) return
    let ativo = true
    setLaudos(null)
    ;(async () => {
      const ordens = new Set((await db.workOrders.filter((w) => w.site_id === obraAtual.id).toArray()).map((w) => w.id))
      const daObra = (await db.reports.toArray()).filter((r) => r.workOrderId && ordens.has(r.workOrderId)).map((r) => r.data)
      daObra.sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''))
      if (ativo) setLaudos(daObra)
    })().catch(() => { if (ativo) setLaudos([]) })
    return () => { ativo = false }
  }, [painelAtivo, obraAtual])

  const itensMenu: MenuItem[] = [
    { id: 'resumo', label: t('Resumo e avanço', 'Summary and progress', 'Resumen y avance'), icon: <Home size={16} strokeWidth={1.75} /> },
    { id: 'laudos', label: t('Laudos', 'Reports', 'Informes'), icon: <List size={16} strokeWidth={1.75} /> },
    { id: 'novolaudo', label: t('Novo laudo', 'New report', 'Nuevo informe'), icon: <Plus size={16} strokeWidth={1.75} /> },
    { id: 'escopo', label: t('Escopo', 'Scope', 'Alcance'), icon: <Edit2 size={16} strokeWidth={1.75} />, adminOnly: true },
    { id: 'finalizacao', label: t('Finalização da obra', 'Project closing', 'Cierre de la obra'), icon: <Flag size={16} strokeWidth={1.75} />, adminOnly: true },
  ]

  const podeVerItem = (item: MenuItem) => {
    if (item.adminOnly && profile?.role !== 'admin' && profile?.role !== 'supervisor') return false
    return true
  }

  if (!obraAtual) {
    return (
      <div style={{ maxWidth: '1280px', margin: '0 auto', padding: '24px 32px', minHeight: 'calc(100vh - 200px)', background: 'var(--bg-base)', color: 'var(--text-primary)', fontFamily: FONT }}>
        <div style={{ padding: '60px 24px', textAlign: 'center', color: 'var(--text-muted)' }}>
          <h2 style={{ fontSize: '18px', fontWeight: 600, marginBottom: '8px' }}>{t('Nenhuma obra selecionada', 'No project selected', 'Ninguna obra seleccionada')}</h2>
          <p style={{ fontSize: '14px' }}>{t('Selecione uma obra na lista de Obras para visualizar seus detalhes.', 'Select a project from the Projects list to see its details.', 'Seleccione una obra de la lista de Obras para ver sus detalles.')}</p>
          <button
            type="button"
            onClick={onBack}
            style={{
              marginTop: '16px', padding: '8px 16px', borderRadius: '5px', border: '1px solid var(--border)',
              background: 'var(--bg-surface)', color: 'var(--text-primary)', fontSize: '14px', fontWeight: 500, cursor: 'pointer',
            }}
          >
            {t('Voltar às Obras', 'Back to Projects', 'Volver a las Obras')}
          </button>
        </div>
      </div>
    )
  }

  return (
    <div style={{ maxWidth: '1280px', margin: '0 auto', padding: '24px 32px', minHeight: 'calc(100vh - 200px)', background: 'var(--bg-base)', color: 'var(--text-primary)', fontFamily: FONT }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '24px' }}>
        <button
          type="button"
          onClick={onBack}
          style={{
            display: 'inline-flex', alignItems: 'center', gap: '6px',
            padding: '8px 16px', borderRadius: '5px', border: '1px solid var(--border)',
            background: 'var(--bg-surface)', color: 'var(--text-primary)',
            fontSize: '14px', fontWeight: 500, cursor: 'pointer',
          }}
        >
          <ArrowLeft size={16} strokeWidth={1.75} /> {t('Voltar às Obras', 'Back to Projects', 'Volver a las Obras')}
        </button>
        <h1 style={{ fontSize: '22px', fontWeight: 600, margin: 0, color: 'var(--text-primary)', letterSpacing: '-0.01em' }}>
          {obraAtual.name}
        </h1>
      </div>

      <div style={{ background: 'var(--bg-surface)', border: '1px solid var(--border)', borderRadius: '5px', padding: '16px 20px', marginBottom: '24px', display: 'flex', alignItems: 'center', gap: '20px' }}>
        <div style={{ width: '48px', height: '48px', borderRadius: '50%', background: 'var(--card-met-azul, #2FB8D6)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#06222B', fontWeight: 700, fontFamily: FONT }}>
          {obraAtual.name.charAt(0)}
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <h2 style={{ fontSize: '16px', fontWeight: 600, color: 'var(--text-primary)', margin: '0 0 4px' }}>{obraAtual.name}</h2>
          <p style={{ fontSize: '13px', color: 'var(--text-muted)', margin: 0 }}>Contratante: {nomeContratante}</p>
        </div>
        <button
          type="button"
          onClick={() => selecionarObra(null)}
          style={{
            padding: '8px 16px', borderRadius: '5px', border: '1px solid var(--border)',
            background: 'transparent', color: 'var(--text-muted)', fontSize: '13px', fontWeight: 500, cursor: 'pointer',
          }}
        >
          {t('Trocar obra', 'Change project', 'Cambiar obra')}
        </button>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginBottom: '24px' }}>
        {itensMenu.filter((item) => podeVerItem(item)).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setPainelAtivo(item.id)}
            style={{
              display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0, whiteSpace: 'nowrap',
              padding: '8px 14px', borderRadius: '5px', border: `1px solid ${painelAtivo === item.id ? 'var(--card-met-azul, #2FB8D6)' : 'var(--border)'}`,
              background: painelAtivo === item.id ? 'var(--card-met-azul, #2FB8D6)' : 'var(--bg-surface)',
              color: painelAtivo === item.id ? '#FFFFFF' : 'var(--text-primary)',
              fontSize: '14px', fontWeight: 600, cursor: 'pointer',
            }}
          >
            <span style={{ fontSize: '14px' }}>{item.icon}</span>
            <span>{item.label}</span>
          </button>
        ))}
      </div>

      <div style={{ minHeight: '400px' }}>
        {painelAtivo === 'resumo' && (
          <div>
            <h3 style={{ fontSize: '16px', fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '16px' }}>
              {t('Resumo e avanço da obra', 'Project summary and progress', 'Resumen y avance de la obra')}
            </h3>
            <ObraResumoAvanco siteId={obraAtual.id} />
          </div>
        )}
        {painelAtivo === 'laudos' && (
          <div>
            <h3 style={{ fontSize: '16px', fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '16px' }}>
              {t('Laudos da Obra', 'Project Reports', 'Informes de la Obra')}
            </h3>
            <div style={{ background: 'var(--bg-surface)', border: '1px solid var(--border)', borderRadius: '5px', overflow: 'hidden' }}>
              {laudos === null && <p style={{ color: 'var(--text-muted)', fontSize: '14px', padding: '24px', margin: 0 }}>{t('Carregando...', 'Loading...', 'Cargando...')}</p>}
              {laudos?.length === 0 && (
                <p style={{ color: 'var(--text-muted)', fontSize: '14px', padding: '24px', margin: 0 }}>{t('Nenhum laudo nesta obra ainda. Use "Novo laudo" para começar.', 'No reports in this project yet. Use "New report" to start.', 'Todavía no hay informes en esta obra. Use "Nuevo informe" para empezar.')}</p>
              )}
              {laudos?.map((laudo) => (
                <button
                  key={laudo.id}
                  type="button"
                  onClick={() => { if (obraAtual) sessionStorage.setItem(VOLTAR_PARA_LAUDOS, obraAtual.id); onAbrirLaudo(laudo) }}
                  style={{
                    display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px 16px', width: '100%', textAlign: 'left',
                    padding: '14px 20px', border: 'none', borderBottom: '1px solid var(--border)', background: 'transparent',
                    color: 'var(--text-primary)', fontFamily: FONT, fontSize: '14px', cursor: 'pointer',
                  }}
                >
                  <strong style={{ minWidth: '48px' }}>{METHOD_LABELS[laudo.method]?.label ?? laudo.method}</strong>
                  <span style={{ flex: '1 1 180px', minWidth: 0 }}>{laudo.equipmentTag || t('Sem TAG', 'No tag', 'Sin TAG')}</span>
                  <span style={{ color: 'var(--text-muted)' }}>{laudo.date ? laudo.date.split('-').reverse().join('/') : ''}</span>
                  {/* Emitido em azul e negrito: é a situação final, a que se procura na lista */}
                  <span style={laudo.status === 'issued'
                    ? { color: 'var(--accent)', fontWeight: 700, minWidth: '90px' }
                    : { color: 'var(--text-muted)', minWidth: '90px' }}>{SITUACAO[laudo.status] ?? laudo.status}</span>
                </button>
              ))}
            </div>
          </div>
        )}
        {painelAtivo === 'novolaudo' && (
          <div>
            <h3 style={{ fontSize: '16px', fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '16px' }}>
              {t('Novo Laudo', 'New Report', 'Nuevo Informe')}
            </h3>
            <p style={{ color: 'var(--text-muted)', fontSize: '14px', margin: '0 0 16px' }}>
              {t('Escolha o método. O laudo já sai ligado a esta obra, com o contratante preenchido.', 'Choose the method. The report is already linked to this project, with the client filled in.', 'Elija el método. El informe ya sale vinculado a esta obra, con el contratante completado.')}
            </p>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: '8px' }}>
              {METODOS.map((metodo) => (
                <button
                  key={metodo}
                  type="button"
                  onClick={() => onNovoLaudo(metodo)}
                  style={{
                    display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: '4px', textAlign: 'left',
                    padding: '14px 16px', borderRadius: '5px', border: '1px solid var(--border)', background: 'var(--bg-surface)',
                    color: 'var(--text-primary)', fontFamily: FONT, cursor: 'pointer',
                  }}
                >
                  <strong style={{ fontSize: '15px' }}>{termo(METHOD_LABELS[metodo].label)}</strong>
                  <span style={{ fontSize: '13px', color: 'var(--text-muted)' }}>{termo(METHOD_LABELS[metodo].full)}</span>
                </button>
              ))}
            </div>
          </div>
        )}
        {painelAtivo === 'escopo' && <ObraEscopoPage />}
        {painelAtivo === 'finalizacao' && podeVerItem(itensMenu[itensMenu.length - 1]) && <FinalizacaoObra siteId={obraAtual.id} />}
      </div>
    </div>
  )
}
