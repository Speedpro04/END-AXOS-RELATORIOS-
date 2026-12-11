import React, { useEffect, useState } from 'react'
import { AlertTriangle } from 'lucide-react'
import { db } from '../services/dbDexie'
import { syncManager, type EnvioRecusado } from '../services/sync'
import { t } from '../i18n'

interface EnviosRecusadosProps {
  /** Abre a obra para corrigir; nula abre o cadastro, onde o contratante pode ser corrigido */
  onCorrigir: (obraId: string | null) => void
}

const TIPO: Record<EnvioRecusado['entity'], () => string> = {
  client: () => t('Contratante', 'Client', 'Contratante'),
  site: () => t('Obra', 'Project', 'Obra'),
  work_order: () => t('Ordem de serviço', 'Work order', 'Orden de servicio'),
  escopo_linha: () => t('Escopo da obra', 'Project scope', 'Alcance de la obra'),
  escopo_revisao: () => t('Revisão do escopo', 'Scope revision', 'Revisión del alcance'),
  report: () => t('Laudo', 'Report', 'Informe'),
}

/** Motivo que o servidor gravou ("CÓDIGO: mensagem"), dito no idioma da tela. */
function motivo(texto: string): string {
  const [codigo, ...resto] = texto.split(': ')
  const mensagem = resto.join(': ')
  if (codigo === 'VALIDATION_ERROR' && mensagem.includes('CNPJ')) return t('CNPJ inválido: confira os 14 números.', 'Invalid CNPJ: check the 14 digits.', 'CNPJ inválido: revise los 14 números.')
  if (codigo === 'FORBIDDEN') return t('Sem permissão para gravar este cadastro.', 'No permission to save this record.', 'Sin permiso para guardar este registro.')
  if (codigo === 'DUPLICATE_NUMBER') return t('Já existe um cadastro com esse número ou CNPJ.', 'A record with this number or CNPJ already exists.', 'Ya existe un registro con ese número o CNPJ.')
  return mensagem || texto
}

/**
 * Aviso dos envios que o servidor recusou. Sem ele o registro ficava só no aparelho,
 * contado como "pendente", e ninguém sabia que precisava corrigir.
 */
export const EnviosRecusados: React.FC<EnviosRecusadosProps> = ({ onCorrigir }) => {
  const [recusados, setRecusados] = useState<EnvioRecusado[]>([])

  useEffect(() => {
    let ativo = true
    const carregar = () => syncManager.enviosRecusados().then((lista) => { if (ativo) setRecusados(lista) })
    carregar()
    const sair = syncManager.subscribe(carregar)
    return () => { ativo = false; sair() }
  }, [])

  if (recusados.length === 0) return null

  const corrigir = async (item: EnvioRecusado) => {
    if (item.entity === 'site') return onCorrigir(item.entityId)
    const obra = (await db.sites.toArray()).find((s) => s.client_id === item.entityId)
    onCorrigir(obra?.id ?? null)
  }

  return (
    <section
      role="alert"
      style={{ margin: '0 0 20px', padding: '14px 16px', border: '1px solid var(--danger)', borderRadius: '5px', background: 'var(--bg-surface)', color: 'var(--text-primary)', fontSize: '14px' }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 600 }}>
        <AlertTriangle size={18} strokeWidth={1.75} color="var(--danger)" aria-hidden="true" />
        {t('O servidor recusou envios deste aparelho', 'The server refused uploads from this device', 'El servidor rechazó envíos de este equipo')}
      </div>
      <p style={{ margin: '6px 0 10px', color: 'var(--text-secondary)', fontSize: '13px' }}>
        {t('Estes cadastros estão só neste aparelho e não chegam ao servidor até serem corrigidos.', 'These records exist only on this device and will not reach the server until corrected.', 'Estos registros están solo en este equipo y no llegan al servidor hasta ser corregidos.')}
      </p>
      <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: '8px' }}>
        {recusados.map((item) => (
          <li key={item.entityId} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px 12px' }}>
            <span style={{ flex: '1 1 240px' }}>
              <strong>{TIPO[item.entity]()}{item.nome ? ` ${item.nome}` : ''}</strong>: {motivo(item.motivo)}
            </span>
            {(item.entity === 'client' || item.entity === 'site') && (
              <button
                type="button"
                onClick={() => corrigir(item)}
                style={{ padding: '6px 12px', borderRadius: '5px', border: '1px solid var(--danger)', background: 'var(--bg-surface)', color: 'var(--text-primary)', fontSize: '12px', fontWeight: 600, cursor: 'pointer' }}
              >
                {t('Corrigir', 'Correct', 'Corregir')}
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}
