import React, { useEffect, useState } from 'react'
import { ArrowLeft, Home, List, Plus, Edit2, Flag } from 'lucide-react'
import { useAuth } from '../contexts/AuthContext'
import { useObra } from '../contexts/ObraContext'
import { ObraResumoAvanco } from '../components/obra/ObraResumoAvanco'
import { ObraEscopoPage } from './ObraEscopoPage'
import { FinalizacaoObra } from '../components/obra/FinalizacaoObra'
import { db } from '../services/dbDexie'
import { METHOD_LABELS, type ENDMethod, type InspectionReport, type ReportStatus } from '../types/inspection'

const FONT = 'Arial, Helvetica, sans-serif'

interface ObraContextoPageProps {
  onBack: () => void
  /** Abre o laudo novo do método, já ligado a esta obra */
  onNovoLaudo: (metodo: ENDMethod) => void
  onAbrirLaudo: (laudo: InspectionReport) => void
}

const SITUACAO: Record<ReportStatus, string> = {
  rascunho: 'Rascunho',
  enviado: 'Em revisão',
  aprovado: 'Aprovado',
  reprovado: 'Reprovado',
  issued: 'Emitido',
  devolvido: 'Devolvido',
  substituido: 'Substituído',
  cancelado: 'Cancelado',
}

const METODOS = Object.keys(METHOD_LABELS) as ENDMethod[]

interface MenuItem {
  id: string
  label: string
  icon: React.ReactNode
  adminOnly?: boolean
}

export const ObraContextoPage: React.FC<ObraContextoPageProps> = ({ onBack, onNovoLaudo, onAbrirLaudo }) => {
  const { profile } = useAuth()
  const { obraAtual, selecionarObra } = useObra()
  const [painelAtivo, setPainelAtivo] = useState('resumo')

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
    { id: 'resumo', label: 'Resumo e avanço', icon: <Home size={16} strokeWidth={1.75} /> },
    { id: 'laudos', label: 'Laudos', icon: <List size={16} strokeWidth={1.75} /> },
    { id: 'novolaudo', label: 'Novo laudo', icon: <Plus size={16} strokeWidth={1.75} /> },
    { id: 'escopo', label: 'Escopo', icon: <Edit2 size={16} strokeWidth={1.75} />, adminOnly: true },
    { id: 'finalizacao', label: 'Finalização da obra', icon: <Flag size={16} strokeWidth={1.75} />, adminOnly: true },
  ]

  const podeVerItem = (item: MenuItem) => {
    if (item.adminOnly && profile?.role !== 'admin' && profile?.role !== 'supervisor') return false
    return true
  }

  if (!obraAtual) {
    return (
      <div style={{ maxWidth: '1280px', margin: '0 auto', padding: '24px 32px', minHeight: 'calc(100vh - 200px)', background: 'var(--bg-base)', color: 'var(--text-primary)', fontFamily: FONT }}>
        <div style={{ padding: '60px 24px', textAlign: 'center', color: 'var(--text-muted)' }}>
          <h2 style={{ fontSize: '18px', fontWeight: 600, marginBottom: '8px' }}>Nenhuma obra selecionada</h2>
          <p style={{ fontSize: '14px' }}>Selecione uma obra na lista de Obras para visualizar seus detalhes.</p>
          <button
            type="button"
            onClick={onBack}
            style={{
              marginTop: '16px', padding: '8px 16px', borderRadius: '5px', border: '1px solid var(--border)',
              background: 'var(--bg-surface)', color: 'var(--text-primary)', fontSize: '14px', fontWeight: 500, cursor: 'pointer',
            }}
          >
            Voltar às Obras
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
          <ArrowLeft size={16} strokeWidth={1.75} /> Voltar às Obras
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
          Trocar obra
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
              Resumo e avanço da obra
            </h3>
            <ObraResumoAvanco siteId={obraAtual.id} />
          </div>
        )}
        {painelAtivo === 'laudos' && (
          <div>
            <h3 style={{ fontSize: '16px', fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '16px' }}>
              Laudos da Obra
            </h3>
            <div style={{ background: 'var(--bg-surface)', border: '1px solid var(--border)', borderRadius: '5px', overflow: 'hidden' }}>
              {laudos === null && <p style={{ color: 'var(--text-muted)', fontSize: '14px', padding: '24px', margin: 0 }}>Carregando...</p>}
              {laudos?.length === 0 && (
                <p style={{ color: 'var(--text-muted)', fontSize: '14px', padding: '24px', margin: 0 }}>Nenhum laudo nesta obra ainda. Use "Novo laudo" para começar.</p>
              )}
              {laudos?.map((laudo) => (
                <button
                  key={laudo.id}
                  type="button"
                  onClick={() => onAbrirLaudo(laudo)}
                  style={{
                    display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px 16px', width: '100%', textAlign: 'left',
                    padding: '14px 20px', border: 'none', borderBottom: '1px solid var(--border)', background: 'transparent',
                    color: 'var(--text-primary)', fontFamily: FONT, fontSize: '14px', cursor: 'pointer',
                  }}
                >
                  <strong style={{ minWidth: '48px' }}>{METHOD_LABELS[laudo.method]?.label ?? laudo.method}</strong>
                  <span style={{ flex: '1 1 180px', minWidth: 0 }}>{laudo.equipmentTag || 'Sem TAG'}</span>
                  <span style={{ color: 'var(--text-muted)' }}>{laudo.date ? laudo.date.split('-').reverse().join('/') : ''}</span>
                  <span style={{ color: 'var(--text-muted)', minWidth: '90px' }}>{SITUACAO[laudo.status] ?? laudo.status}</span>
                </button>
              ))}
            </div>
          </div>
        )}
        {painelAtivo === 'novolaudo' && (
          <div>
            <h3 style={{ fontSize: '16px', fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '16px' }}>
              Novo Laudo
            </h3>
            <p style={{ color: 'var(--text-muted)', fontSize: '14px', margin: '0 0 16px' }}>
              Escolha o método. O laudo já sai ligado a esta obra, com o contratante preenchido.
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
                  <strong style={{ fontSize: '15px' }}>{METHOD_LABELS[metodo].label}</strong>
                  <span style={{ fontSize: '13px', color: 'var(--text-muted)' }}>{METHOD_LABELS[metodo].full}</span>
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
