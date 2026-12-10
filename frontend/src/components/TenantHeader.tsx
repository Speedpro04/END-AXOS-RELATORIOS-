import React, { useState, useEffect } from 'react'
import type { TenantProfile } from '../types/tenant'
import { useTheme } from '../contexts/ThemeContext'
import { supabase } from '../lib/supabase'
import { LOCALE } from '../i18n'
import { SeletorIdioma } from './SeletorIdioma'
import { t } from '../i18n'

interface TenantHeaderProps {
  tenant: TenantProfile
  onUpdateTenant: (updated: TenantProfile) => void
  isOnline: boolean
  offlineQueueCount: number
  onLogout?: () => void
  userRole?: string
  userName?: string
}

export const TenantHeader: React.FC<TenantHeaderProps> = ({
  tenant,
  onUpdateTenant,
  isOnline,
  offlineQueueCount,
  onLogout,
  userRole,
  userName,
}) => {
  const { theme, toggleTheme } = useTheme()
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [formData, setFormData] = useState<TenantProfile>(tenant)
  const [salvando, setSalvando] = useState(false)
  const [erroSalvar, setErroSalvar] = useState<string | null>(null)
  const [currentTime, setCurrentTime] = useState(new Date())

  useEffect(() => {
    const tick = setInterval(() => setCurrentTime(new Date()), 1000)
    return () => clearInterval(tick)
  }, [])

  const timeStr = currentTime.toLocaleTimeString(LOCALE, { hour: '2-digit', minute: '2-digit', second: '2-digit' })
  const dateStr = currentTime.toLocaleDateString(LOCALE, { day: '2-digit', month: '2-digit', year: 'numeric' })

  const resizeImage = (file: File, maxWidth: number, maxHeight: number): Promise<string> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.readAsDataURL(file)
      reader.onload = (event) => {
        const img = new Image()
        img.src = event.target?.result as string
        img.onload = () => {
          const canvas = document.createElement('canvas')
          let width = img.width
          let height = img.height
          if (width > maxWidth) {
            height = Math.round((height * maxWidth) / width)
            width = maxWidth
          }
          if (height > maxHeight) {
            width = Math.round((width * maxHeight) / height)
            height = maxHeight
          }
          canvas.width = width
          canvas.height = height
          const ctx = canvas.getContext('2d')
          if (!ctx) {
            reject(new Error(t('Não foi possível processar a imagem', 'Could not process the image', 'No fue posible procesar la imagen')))
            return
          }
          ctx.drawImage(img, 0, 0, width, height)
          resolve(canvas.toDataURL('image/png'))
        }
        img.onerror = () => reject(new Error(t('Imagem inválida', 'Invalid image', 'Imagen no válida')))
      }
      reader.onerror = () => reject(new Error(t('Erro ao ler o arquivo', 'Error reading the file', 'Error al leer el archivo')))
    })
  }

  const sha256FromDataUrl = async (dataUrl: string): Promise<string> => {
    const base64 = dataUrl.split(',')[1]
    const binary = atob(base64)
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i)
    }
    const hash = await crypto.subtle.digest('SHA-256', bytes)
    const hex = Array.from(new Uint8Array(hash))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
    return hex
  }

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return

    // Validação de tipo e tamanho
    if (!file.type.startsWith('image/')) {
      alert(t('Selecione um arquivo de imagem.', 'Select an image file.', 'Seleccione un archivo de imagen.'))
      return
    }
    if (!['image/png', 'image/jpeg', 'image/jpg'].includes(file.type)) {
      alert(t('Apenas PNG ou JPG são permitidos.', 'Only PNG or JPG are allowed.', 'Solo se permiten PNG o JPG.'))
      return
    }
    if (file.size > 1024 * 1024) {
      alert(t('A logo deve ter no máximo 1 MB.', 'The logo must be at most 1 MB.', 'El logo debe tener como máximo 1 MB.'))
      return
    }

    try {
      const resized = await resizeImage(file, 400, 160)
      const sha256 = await sha256FromDataUrl(resized)
      setFormData((prev) => ({
        ...prev,
        logoUrl: resized,
        logoPath: sha256,
        logoSha256: sha256,
      }))
    } catch (err) {
      alert(err instanceof Error ? err.message : t('Erro ao processar a logo', 'Error processing the logo', 'Error al procesar el logo'))
    }
  }

  const maskCnpj = (value: string): string => {
    const v = value.replace(/\D/g, '')
    if (v.length <= 2) return v
    if (v.length <= 5) return `${v.slice(0, 2)}.${v.slice(2)}`
    if (v.length <= 8) return `${v.slice(0, 2)}.${v.slice(2, 5)}.${v.slice(5)}`
    if (v.length <= 12) return `${v.slice(0, 2)}.${v.slice(2, 5)}.${v.slice(5, 8)}/${v.slice(8)}`
    return `${v.slice(0, 2)}.${v.slice(2, 5)}.${v.slice(5, 8)}/${v.slice(8, 12)}-${v.slice(12, 14)}`
  }

  const maskCep = (value: string): string => {
    const v = value.replace(/\D/g, '')
    if (v.length <= 5) return v
    return `${v.slice(0, 5)}-${v.slice(5, 8)}`
  }

  const maskPhone = (value: string): string => {
    const v = value.replace(/\D/g, '')
    if (v.length <= 2) return `(${v}`
    if (v.length <= 7) return `(${v.slice(0, 2)}) ${v.slice(2)}`
    return `(${v.slice(0, 2)}) ${v.slice(2, 7)}-${v.slice(7, 11)}`
  }

  const validateCnpj = (cnpj: string): boolean => {
    const digits = cnpj.replace(/\D/g, '')
    if (digits.length !== 14) return false
    if (/^(\d)\1{13}$/.test(digits)) return false
    // Regra da Receita: pesos 5 a 2 e 9 a 2 (1º dígito), 6 a 2 e 9 a 2 (2º dígito)
    const calc = (numbers: string, pesos: number[]): number => {
      const sum = pesos.reduce((total, peso, j) => total + parseInt(numbers.charAt(j), 10) * peso, 0)
      const rest = sum % 11
      return rest < 2 ? 0 : 11 - rest
    }
    const first = calc(digits, [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2])
    const second = calc(digits, [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2])
    return parseInt(digits.charAt(12), 10) === first && parseInt(digits.charAt(13), 10) === second
  }

  // Grava no servidor: é daqui que a emissão congela o cabeçalho do laudo (logo, endereço, responsável)
  const gravarNoServidor = async (dados: TenantProfile) => {
    let logoPath = dados.logoUrl ? (dados.logoPath || null) : null
    let logoSha256 = dados.logoUrl ? (dados.logoSha256 || null) : null
    if (dados.logoUrl?.startsWith('data:') && dados.logoSha256 && dados.logoUrl !== tenant.logoUrl) {
      const arquivo = await (await fetch(dados.logoUrl)).blob()
      logoPath = `${dados.id}/logo-${dados.logoSha256}.png`
      logoSha256 = dados.logoSha256
      // O nome leva o SHA-256: se o arquivo já existe, é a mesma imagem
      const { error } = await supabase.storage.from('tenant-assets').upload(logoPath, arquivo, { contentType: 'image/png' })
      if (error && !/exist|duplicate/i.test(error.message)) throw new Error(t('Não foi possível enviar a logo.', 'Could not upload the logo.', 'No fue posible enviar el logo.'))
    }
    const vazio = (v?: string) => (v && v.trim() ? v.trim() : null)
    const { error } = await supabase.from('tenants').update({
      legal_name: dados.name.trim() || tenant.name,
      trade_name: vazio(dados.tradeName),
      cnpj: vazio(dados.cnpj?.replace(/\D/g, '')),
      email: vazio(dados.contactEmail),
      phone: vazio(dados.contactPhone),
      address_street: vazio(dados.addressStreet),
      address_number: vazio(dados.addressNumber),
      address_complement: vazio(dados.addressComplement),
      address_neighborhood: vazio(dados.addressNeighborhood),
      address_city: vazio(dados.addressCity),
      address_uf: vazio(dados.addressUf),
      address_cep: vazio(dados.addressCep),
      responsible_name: vazio(dados.responsibleName),
      responsible_register: vazio(dados.responsibleRegister),
      report_prefix: vazio(dados.reportPrefix) ?? 'END',
      ocultar_producao_colegas: dados.ocultarProducaoColegas ?? false,
      logo_path: logoPath,
      logo_sha256: logoSha256,
    }).eq('id', dados.id)
    if (error) throw new Error(t('Não foi possível salvar os dados da empresa. Só o administrador pode alterar.', 'Could not save the company data. Only the administrator can change it.', 'No fue posible guardar los datos de la empresa. Solo el administrador puede modificarlos.'))
    return { ...dados, logoPath: logoPath ?? '', logoSha256: logoSha256 ?? '' }
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()

    // Validação de CNPJ
    if (formData.cnpj) {
      const digits = formData.cnpj.replace(/\D/g, '')
      if (digits.length !== 14 || !validateCnpj(digits)) {
        alert(t('CNPJ inválido.', 'Invalid CNPJ (Brazilian company number).', 'CNPJ no válido (número de empresa brasileño).'))
        return
      }
    }

    // UF com 2 letras quando preenchido
    if (formData.addressUf && !/^[A-Z]{2}$/.test(formData.addressUf)) {
      alert(t('UF deve ter 2 letras maiúsculas.', 'State (UF) must have 2 capital letters.', 'El estado (UF) debe tener 2 letras mayúsculas.'))
      return
    }

    // Prefixo: 2 a 6 caracteres alfanuméricos
    if (formData.reportPrefix && !/^[A-Z0-9]{2,6}$/.test(formData.reportPrefix)) {
      alert(t('Prefixo do relatório deve ter 2 a 6 caracteres (A-Z, 0-9).', 'Report prefix must have 2 to 6 characters (A-Z, 0-9).', 'El prefijo del informe debe tener de 2 a 6 caracteres (A-Z, 0-9).'))
      return
    }

    setSalvando(true)
    setErroSalvar(null)
    try {
      onUpdateTenant(await gravarNoServidor(formData))
      setIsModalOpen(false)
    } catch (err) {
      setErroSalvar(err instanceof Error ? err.message : t('Não foi possível salvar.', 'Could not save.', 'No fue posible guardar.'))
    } finally {
      setSalvando(false)
    }
  }

  const logoScale = tenant.logoScale || 100
  const scaleRatio = logoScale / 100

  return (
    <header className="tenant-header w-full select-none sticky top-0 z-40" style={{ fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', 'Inter', sans-serif" }}>

      {/* ── STATUS BAR FINA ── */}
      <div style={{ background: 'var(--topbar-bg)', padding: '6px 0', transition: 'background 0.2s ease' }}>
        <div className="tenant-barra" style={{ maxWidth: '1280px', margin: '0 auto', padding: '0 32px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span style={{ fontFamily: "'DM Mono', monospace", fontSize: '14px', fontWeight: 600, letterSpacing: '0.08em', color: 'var(--topbar-brand)', textTransform: 'uppercase' }}>
            AXOS&nbsp;RELATÓRIOS&nbsp;·&nbsp;v2.4
          </span>
          <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span className="animate-pulse-dot" style={{ display: 'inline-block', width: '6px', height: '6px', borderRadius: '50%', background: isOnline ? '#10b981' : '#f59e0b' }} />
              <span style={{ fontFamily: "'DM Mono', monospace", fontSize: '14px', color: isOnline ? '#34d399' : '#fbbf24', fontWeight: 500, transition: 'color 0.2s ease' }}>
                {!isOnline
                  ? `Offline [${offlineQueueCount}]`
                  : offlineQueueCount > 0
                    ? `Online · ${offlineQueueCount} ${offlineQueueCount > 1 ? t('pendentes', 'pending', 'pendientes') : t('pendente', 'pending', 'pendiente')}`
                    : 'Online'}
              </span>
            </div>
            <span style={{ color: 'var(--topbar-divider)' }}>·</span>
            <span style={{ fontFamily: "'DM Mono', monospace", fontSize: '14px', color: 'var(--topbar-muted)' }}>
              {dateStr}&nbsp;<span style={{ color: 'var(--topbar-time)', fontWeight: 600 }}>{timeStr}</span>
            </span>
          </div>
        </div>
      </div>

      {/* ── BARRA PRINCIPAL DA EMPRESA ── */}
      <div style={{ background: 'var(--bg-surface)', borderBottom: '1px solid var(--border)', boxShadow: '0 2px 8px rgba(15,23,42,0.06)', transition: 'background 0.2s ease, border-color 0.2s ease' }}>
        <div className="tenant-principal" style={{ maxWidth: '1280px', margin: '0 auto', padding: '14px 32px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '24px' }}>

          {/* Esquerda: Logo + Identidade */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '18px', minWidth: 0 }}>
            
            {/* Logo ou sigla com Escala Dinâmica - Card Quadrado (Aspect Ratio 1:1) */}
            {tenant.logoUrl ? (
              <div
                style={{
                  flexShrink: 0,
                  width: `${Math.round(48 * scaleRatio)}px`,
                  height: `${Math.round(48 * scaleRatio)}px`,
                  minWidth: '42px',
                  minHeight: '42px',
                  aspectRatio: '1 / 1',
                  background: 'var(--bg-surface-alt)',
                  border: '1px solid var(--border)',
                  borderRadius: '5px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  overflow: 'hidden',
                  padding: '4px',
                  boxSizing: 'border-box',
                  transition: 'all 0.2s ease',
                }}
              >
                <img
                  src={tenant.logoUrl}
                  alt={tenant.tradeName}
                  style={{
                    maxHeight: '100%',
                    maxWidth: '100%',
                    objectFit: 'contain',
                    transition: 'all 0.15s ease',
                  }}
                />
              </div>
            ) : (
              <div
                style={{
                  flexShrink: 0,
                  width: `${Math.round(48 * scaleRatio)}px`,
                  height: `${Math.round(48 * scaleRatio)}px`,
                  minWidth: '42px',
                  minHeight: '42px',
                  aspectRatio: '1 / 1',
                  background: 'var(--btn-pri-bg)',
                  borderRadius: '5px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontFamily: 'Arial, Helvetica, sans-serif',
                  fontSize: `${Math.round(20 * scaleRatio)}px`,
                  fontWeight: 600,
                  color: '#ffffff',
                  letterSpacing: '-0.02em',
                  transition: 'all 0.2s ease',
                }}
              >
                {tenant.tradeName.split(' ').slice(0, 2).map(w => w[0]).join('')}
              </div>
            )}

            {/* Separador vertical */}
            <div style={{ width: '1px', height: '40px', background: 'var(--border)', flexShrink: 0 }} />

            {/* Nome e metadados */}
            <div style={{ minWidth: 0 }}>
              <h1 style={{ fontFamily: 'Arial, Helvetica, sans-serif', fontSize: '20px', fontWeight: 600, color: 'var(--text-primary)', margin: '0 0 3px 0', letterSpacing: '-0.01em', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {tenant.tradeName}
              </h1>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                {[
                  tenant.operationalUnit && <span key="unidade" style={{ fontSize: '14px', color: 'var(--text-muted)' }}>{tenant.operationalUnit}</span>,
                  tenant.cnpj && <span key="cnpj" style={{ fontFamily: "'DM Mono', monospace", fontSize: '13px', color: 'var(--text-faint)' }}>{maskCnpj(tenant.cnpj)}</span>,
                ].filter(Boolean).flatMap((item, i) => (i === 0 ? [item] : [<span key={`sep-${i}`} style={{ color: 'var(--border)' }}>·</span>, item]))}
              </div>
            </div>
          </div>

          {/* Direita: Ações */}
          <div className="tenant-acoes" style={{ display: 'flex', alignItems: 'center', gap: '12px', flexShrink: 0 }}>
            {/* Usuário e papel autenticado (fonte: profiles.role) */}
            {userName && (
              <div className="tenant-usuario" style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', marginRight: '4px' }}>
                <span style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)', lineHeight: 1.2 }}>
                  {userName}
                </span>
                <span style={{
                  fontSize: '10px',
                  textTransform: 'uppercase',
                  letterSpacing: '0.08em',
                  padding: '2px 6px',
                  borderRadius: '5px',
                  backgroundColor: 'rgba(12, 74, 110, 0.9)',
                  color: '#E0F2FE',
                  fontWeight: 600,
                  fontFamily: "'DM Mono', monospace",
                  marginTop: '2px',
                }}>
                  {userRole === 'admin' ? t('Administrador', 'Administrator', 'Administrador') : userRole === 'supervisor' ? t('Supervisor', 'Supervisor', 'Supervisor') : t('Inspetor', 'Inspector', 'Inspector')}
                </span>
              </div>
            )}

            <SeletorIdioma corTexto="var(--text-muted)" corBorda="var(--border)" corAtivo="#2FB8D6" fundo="var(--bg-surface-alt)" />

            {/* Botão de Toggle Dark/Light */}
            <button
              type="button"
              onClick={toggleTheme}
              title={theme === 'dark' ? t('Modo Claro', 'Light Mode', 'Modo Claro') : t('Modo Escuro', 'Dark Mode', 'Modo Oscuro')}
              style={{
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                width: '40px', height: '40px',
                background: 'var(--bg-surface-alt)',
                border: '1px solid var(--border)',
                borderRadius: '5px',
                cursor: 'pointer',
                transition: 'all 0.15s ease',
                color: 'var(--text-muted)',
                fontSize: '18px',
              }}
              onMouseEnter={(e) => { e.currentTarget.style.borderColor = 'var(--border-strong)'; e.currentTarget.style.color = 'var(--text-primary)' }}
              onMouseLeave={(e) => { e.currentTarget.style.borderColor = 'var(--border)'; e.currentTarget.style.color = 'var(--text-muted)' }}
            >
              {theme === 'dark' ? (
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="5"/>
                  <line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/>
                  <line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/>
                  <line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/>
                  <line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/>
                </svg>
              ) : (
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>
                </svg>
              )}
            </button>

            <button
              type="button"
              onClick={() => { setFormData({ ...tenant, logoScale: tenant.logoScale ?? 100 }); setErroSalvar(null); setIsModalOpen(true) }}
              style={{ display: 'flex', alignItems: 'center', gap: '7px', padding: '8px 16px', background: 'var(--bg-surface-alt)', border: '1px solid var(--border)', borderRadius: '5px', fontFamily: 'Arial, Helvetica, sans-serif', fontSize: '14px', fontWeight: 500, color: 'var(--text-secondary)', cursor: 'pointer', transition: 'all 0.15s', whiteSpace: 'nowrap' }}
              onMouseEnter={(e) => { e.currentTarget.style.borderColor = 'var(--border-strong)'; e.currentTarget.style.color = 'var(--text-primary)' }}
              onMouseLeave={(e) => { e.currentTarget.style.borderColor = 'var(--border)'; e.currentTarget.style.color = 'var(--text-secondary)' }}
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
              {t('Configurações', 'Settings', 'Configuración')}
            </button>

            {onLogout && (
              <button
                type="button"
                onClick={onLogout}
                style={{ padding: '8px 16px', background: 'rgba(239, 68, 68, 0.08)', border: '1px solid rgba(239, 68, 68, 0.25)', borderRadius: '5px', fontFamily: 'Arial, Helvetica, sans-serif', fontSize: '14px', fontWeight: 500, color: '#ef4444', cursor: 'pointer', transition: 'all 0.15s', whiteSpace: 'nowrap' }}
                onMouseEnter={(e) => { e.currentTarget.style.background = 'rgba(239, 68, 68, 0.14)'; e.currentTarget.style.borderColor = 'rgba(239, 68, 68, 0.4)' }}
                onMouseLeave={(e) => { e.currentTarget.style.background = 'rgba(239, 68, 68, 0.08)'; e.currentTarget.style.borderColor = 'rgba(239, 68, 68, 0.25)' }}
              >
                {t('Sair', 'Sign out', 'Salir')}
              </button>
            )}
          </div>

        </div>
      </div>



      {/* ── MODAL DE CONFIGURAÇÃO (Clean White) ── */}
      {isModalOpen && (
        <div style={{
          position: 'fixed', inset: 0, zIndex: 50,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          background: 'var(--modal-overlay)',
          backdropFilter: 'blur(4px)',
          padding: '16px',
        }}>
          <div
            className="animate-slide-up"
            style={{
              background: 'var(--modal-bg)',
              border: '1px solid var(--border)',
              borderRadius: '5px',
              width: '100%',
              maxWidth: '580px',
              boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.1), 0 8px 10px -6px rgba(0, 0, 0, 0.1)',
              overflow: 'hidden',
              maxHeight: '90vh',
              display: 'flex',
              flexDirection: 'column',
            }}
          >
            {/* Header do modal */}
            <div style={{
              background: 'var(--modal-header-bg)',
              borderBottom: '1px solid var(--border)',
              padding: '16px 24px',
              display: 'flex', alignItems: 'center', justifyContent: 'space-between',
              flexShrink: 0,
            }}>
              <div>
                <h3 style={{ fontSize: '18px', fontWeight: 600, color: 'var(--text-primary)', margin: 0 }}>
                  {t('Dados Oficiais da Empresa', 'Official Company Data', 'Datos Oficiales de la Empresa')}
                </h3>
                <p style={{ margin: '2px 0 0 0', fontSize: '14px', color: 'var(--text-muted)' }}>
                  {t('Esses dados aparecem no cabeçalho e nos laudos emitidos', 'This data appears in the header and on issued reports', 'Estos datos aparecen en el encabezado y en los informes emitidos')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                style={{
                  background: 'transparent', border: 'none', cursor: 'pointer',
                  color: 'var(--text-muted)', fontSize: '18px', lineHeight: 1, padding: '4px',
                }}
              >
                ✕
              </button>
            </div>

            {/* Conteúdo do modal */}
            <form onSubmit={handleSave} style={{ padding: '24px', display: 'flex', flexDirection: 'column', gap: '16px', overflowY: 'auto' }}>

              {/* Upload de Logo + Dispositivo de Zoom */}
              <div style={{ padding: '16px', background: 'var(--bg-surface-alt)', border: '1px solid var(--border)', borderRadius: '5px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, textTransform: 'uppercase', color: 'var(--text-secondary)' }}>
                    {t('Logotipo da Empresa', 'Company Logo', 'Logotipo de la Empresa')}
                  </label>
                  {formData.logoUrl && (
                    <button
                      type="button"
                      onClick={() => setFormData((p) => ({ ...p, logoUrl: '' }))}
                      style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#dc2626', fontSize: '12px', fontWeight: 600 }}
                    >
                      {t('Remover Imagem', 'Remove Image', 'Quitar Imagen')}
                    </button>
                  )}
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
                  {/* Caixa de Visualização da Logo com Escala Aplicada - Card Quadrado */}
                  <div style={{
                    width: '64px', height: '64px', minWidth: '64px', minHeight: '64px',
                    aspectRatio: '1 / 1',
                    background: 'var(--bg-surface)', border: '1px solid var(--border-strong)', borderRadius: '5px',
                    display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', padding: '6px',
                    boxSizing: 'border-box',
                  }}>
                    {formData.logoUrl ? (
                      <img
                        src={formData.logoUrl}
                        alt={t('Prévia da logo', 'Logo preview', 'Vista previa del logo')}
                        style={{
                          maxHeight: '100%',
                          maxWidth: '100%',
                          objectFit: 'contain',
                          transform: `scale(${((formData.logoScale ?? 100) / 100)})`,
                          transition: 'transform 0.15s ease',
                        }}
                      />
                    ) : (
                      <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--text-faint)' }}>{t('SEM LOGO', 'NO LOGO', 'SIN LOGO')}</span>
                    )}
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    <label className="btn-industrial" style={{ padding: '8px 14px', borderRadius: '5px', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '13px' }}>
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
                      {formData.logoUrl ? t('Substituir Imagem', 'Replace Image', 'Reemplazar Imagen') : t('Carregar Imagem', 'Upload Image', 'Cargar Imagen')}
                      <input type="file" accept="image/*" onChange={handleLogoUpload} style={{ display: 'none' }} />
                    </label>
                    <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{t('Formatos: PNG, SVG ou JPG (fundo transparente recomendado)', 'Formats: PNG, SVG or JPG (transparent background recommended)', 'Formatos: PNG, SVG o JPG (fondo transparente recomendado)')}</span>
                  </div>
                </div>

                {/* ── DISPOSITIVO DE AUMENTAR E DIMINUIR A LOGO (ZOOM & ESCALA) ── */}
                <div style={{
                  paddingTop: '12px',
                  borderTop: '1px solid var(--border)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '10px',
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ color: 'var(--accent)' }}>
                        <circle cx="11" cy="11" r="8"></circle>
                        <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
                        <line x1="11" y1="8" x2="11" y2="14"></line>
                        <line x1="8" y1="11" x2="14" y2="11"></line>
                      </svg>
                      <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>
                        Dispositivo de Escala da Logo (Zoom)
                      </span>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <span style={{
                        fontFamily: "'DM Mono', monospace",
                        fontSize: '13px',
                        fontWeight: 700,
                        color: 'var(--accent)',
                        background: 'var(--bg-surface)',
                        border: '1px solid var(--border)',
                        padding: '2px 8px',
                        borderRadius: '5px',
                      }}>
                        {formData.logoScale ?? 100}%
                      </span>
                      <button
                        type="button"
                        onClick={() => setFormData((p) => ({ ...p, logoScale: 100 }))}
                        title={t('Redefinir escala para 100%', 'Reset scale to 100%', 'Restablecer escala a 100%')}
                        style={{
                          fontSize: '11px',
                          fontWeight: 600,
                          color: 'var(--text-muted)',
                          background: 'none',
                          border: 'none',
                          cursor: 'pointer',
                          textDecoration: 'underline',
                        }}
                      >
                        {t('Padrão', 'Default', 'Estándar')}
                      </button>
                    </div>
                  </div>

                  {/* Barra de Controle: Botão [-], Slider, Botão [+] */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <button
                      type="button"
                      onClick={() => setFormData((p) => ({ ...p, logoScale: Math.max(50, (p.logoScale ?? 100) - 10) }))}
                      title={t('Diminuir tamanho da logo (-10%)', 'Decrease logo size (-10%)', 'Reducir tamaño del logo (-10%)')}
                      className="btn-industrial"
                      style={{
                        width: '32px',
                        height: '32px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: '18px',
                        fontWeight: 700,
                        padding: 0,
                        borderRadius: '5px',
                        cursor: 'pointer',
                      }}
                    >
                      −
                    </button>

                    <input
                      type="range"
                      min="50"
                      max="200"
                      step="5"
                      value={formData.logoScale ?? 100}
                      onChange={(e) => setFormData((p) => ({ ...p, logoScale: Number(e.target.value) }))}
                      style={{
                        flex: 1,
                        accentColor: 'var(--accent)',
                        cursor: 'pointer',
                        height: '6px',
                      }}
                    />

                    <button
                      type="button"
                      onClick={() => setFormData((p) => ({ ...p, logoScale: Math.min(200, (p.logoScale ?? 100) + 10) }))}
                      title={t('Aumentar tamanho da logo (+10%)', 'Increase logo size (+10%)', 'Aumentar tamaño del logo (+10%)')}
                      className="btn-industrial"
                      style={{
                        width: '32px',
                        height: '32px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: '18px',
                        fontWeight: 700,
                        padding: 0,
                        borderRadius: '5px',
                        cursor: 'pointer',
                      }}
                    >
                      +
                    </button>
                  </div>

                  {/* Atalhos Rápidos de Zoom */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                    <span style={{ fontSize: '11px', color: 'var(--text-faint)' }}>{t('Predefinições:', 'Presets:', 'Predefinidos:')}</span>
                    {[
                      { label: t('70% Compacto', '70% Compact', '70% Compacto'), val: 70 },
                      { label: t('100% Padrão', '100% Default', '100% Estándar'), val: 100 },
                      { label: t('130% Médio', '130% Medium', '130% Mediano'), val: 130 },
                      { label: t('160% Grande', '160% Large', '160% Grande'), val: 160 },
                      { label: t('200% Máximo', '200% Maximum', '200% Máximo'), val: 200 },
                    ].map((preset) => (
                      <button
                        key={preset.val}
                        type="button"
                        onClick={() => setFormData((p) => ({ ...p, logoScale: preset.val }))}
                        style={{
                          padding: '2px 8px',
                          fontSize: '11px',
                          fontFamily: "'DM Mono', monospace",
                          fontWeight: (formData.logoScale ?? 100) === preset.val ? 700 : 500,
                          background: (formData.logoScale ?? 100) === preset.val ? 'var(--accent)' : 'var(--bg-surface)',
                          color: (formData.logoScale ?? 100) === preset.val ? '#ffffff' : 'var(--text-secondary)',
                          border: '1px solid var(--border)',
                          borderRadius: '5px',
                          cursor: 'pointer',
                          transition: 'all 0.15s ease',
                        }}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Grade de campos */}
              <div className="campos-2">
                {[
                  { label: t('Nome Fantasia', 'Trade Name', 'Nombre Comercial'), key: 'tradeName', fullWidth: false, mono: false },
                  { label: 'CNPJ', key: 'cnpj', fullWidth: false, mono: true },
                  { label: t('Razão Social', 'Legal Name', 'Razón Social'), key: 'name', fullWidth: true, mono: false },
                  { label: t('Telefone de Contato', 'Contact Phone', 'Teléfono de Contacto'), key: 'contactPhone', fullWidth: false, mono: true },
                  { label: t('E-mail Comercial', 'Business Email', 'Correo Comercial'), key: 'contactEmail', fullWidth: false, mono: false },
                  { label: t('Logradouro', 'Street', 'Calle'), key: 'addressStreet', fullWidth: false, mono: false },
                  { label: t('Número', 'Number', 'Número'), key: 'addressNumber', fullWidth: false, mono: false },
                  { label: t('Complemento', 'Complement', 'Complemento'), key: 'addressComplement', fullWidth: false, mono: false },
                  { label: t('Bairro', 'District', 'Barrio'), key: 'addressNeighborhood', fullWidth: false, mono: false },
                  { label: t('Cidade', 'City', 'Ciudad'), key: 'addressCity', fullWidth: false, mono: false },
                  { label: t('UF', 'State (UF)', 'Estado (UF)'), key: 'addressUf', fullWidth: false, mono: true },
                  { label: t('CEP', 'Postal Code (CEP)', 'Código Postal (CEP)'), key: 'addressCep', fullWidth: false, mono: true },
                  { label: t('Responsável Técnico (nome)', 'Responsible Engineer (name)', 'Responsable Técnico (nombre)'), key: 'responsibleName', fullWidth: false, mono: false },
                  { label: t('Responsável Técnico (registro)', 'Responsible Engineer (registration)', 'Responsable Técnico (registro)'), key: 'responsibleRegister', fullWidth: false, mono: false },
                  { label: t('Prefixo do Relatório', 'Report Prefix', 'Prefijo del Informe'), key: 'reportPrefix', fullWidth: false, mono: true },
                ].map((field) => (
                  <div key={field.key} style={{ gridColumn: field.fullWidth ? 'span 2' : undefined }}>
                    <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '4px' }}>
                      {field.label}
                    </label>
                    <input
                      type={field.key === 'contactEmail' ? 'email' : 'text'}
                      required={['tradeName', 'cnpj', 'name'].includes(field.key)}
                      value={(formData as unknown as Record<string, string>)[field.key] || ''}
                      onChange={(e) => {
                        let val = e.target.value
                        if (field.key === 'cnpj') val = maskCnpj(val)
                        else if (field.key === 'addressCep') val = maskCep(val)
                        else if (field.key === 'contactPhone') val = maskPhone(val)
                        else if (field.key === 'addressUf') val = val.toUpperCase()
                        else if (field.key === 'reportPrefix') val = val.toUpperCase().replace(/[^A-Z0-9]/g, '')
                        setFormData({ ...formData, [field.key]: val })
                      }}
                      className="input-clean"
                      style={{
                        width: '100%',
                        fontSize: '13px',
                        fontFamily: field.mono ? "'DM Mono', monospace" : "Arial, Helvetica, sans-serif",
                      }}
                    />
                  </div>
                ))}
              </div>

              {/* Visibilidade da produção (somente administrador) */}
              {userRole === 'admin' && (
                <div style={{ padding: '16px', background: 'var(--bg-surface-alt)', border: '1px solid var(--border)', borderRadius: '5px', display: 'flex', alignItems: 'flex-start', gap: '12px' }}>
                  <input
                    type="checkbox"
                    id="ocultar-producao-colegas"
                    checked={formData.ocultarProducaoColegas ?? false}
                    onChange={(e) => setFormData((p) => ({ ...p, ocultarProducaoColegas: e.target.checked }))}
                    style={{ width: '16px', height: '16px', marginTop: '2px', cursor: 'pointer', accentColor: 'var(--accent)' }}
                  />
                  <label htmlFor="ocultar-producao-colegas" style={{ cursor: 'pointer', fontFamily: 'Arial, Helvetica, sans-serif' }}>
                    <span style={{ display: 'block', fontSize: '13px', fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', marginBottom: '4px' }}>
                      {t('Ocultar produção dos colegas', 'Hide colleagues’ production', 'Ocultar la producción de los colegas')}
                    </span>
                    <span style={{ display: 'block', fontSize: '12px', color: 'var(--text-muted)' }}>
                      {t('Quando ativado, inspetores veem apenas a própria produção no painel de avanço. Gerentes e administradores continuam vendo tudo.', 'When enabled, inspectors see only their own production on the progress panel. Managers and administrators still see everything.', 'Cuando está activado, los inspectores ven solo su propia producción en el panel de avance. Gerentes y administradores siguen viendo todo.')}
                    </span>
                  </label>
                </div>
              )}

              {erroSalvar && <p role="alert" style={{ color: 'var(--danger, #dc2626)', fontSize: '14px', margin: 0 }}>{erroSalvar}</p>}

              {/* Ações */}
              <div style={{ borderTop: '1px solid var(--border)', paddingTop: '16px', display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="btn-industrial"
                >
                  {t('Cancelar', 'Cancel', 'Cancelar')}
                </button>
                <button
                  type="submit"
                  className="btn-primary-action"
                  disabled={salvando}
                >
                  {salvando ? t('Salvando...', 'Saving...', 'Guardando...') : t('Salvar Alterações', 'Save Changes', 'Guardar Cambios')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </header>
  )
}
