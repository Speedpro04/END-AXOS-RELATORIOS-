import { useState, useEffect, useRef, useCallback } from 'react'
import { TenantHeader } from './components/TenantHeader'
import { TenantFooter } from './components/TenantFooter'
import { DEFAULT_TENANT, type TenantProfile } from './types/tenant'
import { METHOD_LABELS, type ENDMethod, type InspectionReport } from './types/inspection'
import { buildReportCode } from './utils/buildReportCode'
import { AuthProvider, useAuth } from './contexts/AuthContext'
import { ObraProvider, useObra } from './contexts/ObraContext'
import { db } from './services/dbDexie'
import { supabase } from './lib/supabase'
import { removerAnexo } from './services/anexos'
import { enqueueSync, ensureObraWorkOrder, syncManager } from './services/sync'
import type { FotoLaudo } from './types/laudoEnsaio'
import type { LocalReport } from './types/sync'

// Páginas Dedicadas
import { HubPage } from './pages/HubPage'
import { UTPage } from './pages/UTPage'
import { PAUTPage } from './pages/PAUTPage'
import { LaudoPadraoPage } from './pages/LaudoPadraoPage'
import { LoginPage } from './pages/LoginPage'
import { ContratarPage, diasDeTeste, lembrarPlanoDaUrl } from './pages/ContratarPage'
import { EquipePage } from './pages/EquipePage'
import { AparelhosPage } from './pages/AparelhosPage'
import { ProcedimentosPage } from './pages/ProcedimentosPage'
import { VencimentosPage } from './pages/VencimentosPage'
import { AcervoPage } from './pages/AcervoPage'

// UT e PAUT têm formulário próprio; os demais métodos usam o formulário padrão
const METODOS_PADRAO: ENDMethod[] = (Object.keys(METHOD_LABELS) as ENDMethod[]).filter((m) => m !== 'UT' && m !== 'PAUT')

// Plano escolhido nos cards da página inicial
lembrarPlanoDaUrl()
import { ObraEscopoPage } from './pages/ObraEscopoPage'
import { ObrasPage } from './pages/ObrasPage'
import { NovaObraPage } from './pages/NovaObraPage'
import { EnviosRecusados } from './components/EnviosRecusados'
import { ObraContextoPage } from './pages/ObraContextoPage'
import { t } from './i18n'

// Relatório inicial padrão (apenas se não houver nada no Dexie)
// Tamanho da logo no topo: preferência deste aparelho
const CHAVE_ESCALA_LOGO = 'axos_escala_logo'

const DEFAULT_REPORT: Omit<LocalReport, 'id' | 'tenantId' | 'method' | 'data' | 'updatedAt'> = {
  verdict: null,
  localStatus: 'rascunho',
  serverStatus: null,
  clientRevision: 0,
  serverRevision: null,
  reportNumber: null,
  lastSyncAt: null,
  lastError: null,
}

function AppContent() {
  const { user, profile, tenant: authTenant, selectedUnit, isLoading, verificandoSessao, signOut, emRecuperacao } = useAuth()
  const { obraAtual: obraSelecionada, selecionarObra } = useObra()

  const [tenant, setTenant] = useState<TenantProfile>(() => ({
    ...DEFAULT_TENANT,
    logoScale: Number(localStorage.getItem(CHAVE_ESCALA_LOGO)) || 100,
  }))

  // O perfil da empresa vem do servidor: é o mesmo que vai para o cabeçalho do laudo
  useEffect(() => {
    if (!authTenant) return
    setTenant((prev) => ({
      ...prev,
      id: authTenant.id,
      name: authTenant.legal_name ?? '',
      tradeName: authTenant.trade_name || authTenant.legal_name || '',
      cnpj: authTenant.cnpj ?? '',
      operationalUnit: selectedUnit,
      contractRef: '',
      reportPrefix: authTenant.report_prefix || 'END',
      contactEmail: authTenant.email ?? '',
      contactPhone: authTenant.phone ?? '',
      addressStreet: authTenant.address_street ?? '',
      addressNumber: authTenant.address_number ?? '',
      addressComplement: authTenant.address_complement ?? '',
      addressNeighborhood: authTenant.address_neighborhood ?? '',
      addressCity: authTenant.address_city ?? '',
      addressUf: authTenant.address_uf ?? '',
      addressCep: authTenant.address_cep ?? '',
      responsibleName: authTenant.responsible_name ?? '',
      responsibleRegister: authTenant.responsible_register ?? '',
      ocultarProducaoColegas: authTenant.ocultar_producao_colegas ?? false,
      logoPath: authTenant.logo_path ?? '',
      logoSha256: authTenant.logo_sha256 ?? '',
      logoUrl: authTenant.logo_path === prev.logoPath ? prev.logoUrl : '',
    }))
  }, [authTenant, selectedUnit])

  // Logotipo guardado no servidor (pasta da empresa)
  useEffect(() => {
    const caminho = authTenant?.logo_path
    if (!caminho) return
    let ativo = true
    supabase.storage.from('tenant-assets').download(caminho).then(({ data }) => {
      if (!data || !ativo) return
      const leitor = new FileReader()
      leitor.onload = () => {
        if (ativo) setTenant((prev) => (prev.logoPath === caminho ? { ...prev, logoUrl: String(leitor.result) } : prev))
      }
      leitor.readAsDataURL(data)
    })
    return () => { ativo = false }
  }, [authTenant?.logo_path])

  const [reports, setReports] = useState<InspectionReport[]>([])
  const [reportsLoaded, setReportsLoaded] = useState(false)
  const [offlineQueueCount, setOfflineQueueCount] = useState<number>(0)

  const tenantId = profile?.tenant_id ?? ''

  const loadReports = useCallback(async () => {
    if (!tenantId) return
    try {
      await db.migrateFromLocalStorage()
      // Laudos antigos do aparelho (sem empresa definida) continuam visíveis
      const all = (await db.reports.toArray()).filter(
        (r) => r.tenantId === tenantId || r.tenantId === '' || r.tenantId === DEFAULT_TENANT.id
      )
      if (all.length === 0 && import.meta.env.DEV) {
        // Dados de exemplo só em desenvolvimento
        const defaultReports: LocalReport[] = [
          {
            id: '1',
            tenantId,
            method: 'VT',
            data: {
              id: '1',
              code: 'END-VT-2026-001',
              method: 'VT',
              title: 'Ensaio Visual no Spool SP-2101 / Junta J-01',
              equipmentTag: 'SP-2101-J01',
              unitArea: 'Unidade U-2100 (Processamento Primário)',
              inspectorName: 'Carlos Eduardo Silva',
              inspectorSNQC: 'SNQC 14892 (N2-VT)',
              normProcedure: 'ASME V Art. 9',
              acceptanceCriteria: 'ASME Sec. VIII Div. 1 Apêndice 8',
              date: '2026-10-21',
              status: 'aprovado',
              findingsCount: 0,
              summary: 'Ensaio Visual realizado 100% na junta de solda. Aprovado sem descontinuidades.',
              technicalData: { metodo: 'Visual direta', iluminacao: '500 lux' },
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            },
            verdict: 'A',
            localStatus: 'sincronizado',
            serverStatus: 'aprovado',
            clientRevision: 0,
            serverRevision: 0,
            reportNumber: 'END-VT-2026-001',
            updatedAt: new Date().toISOString(),
            lastSyncAt: new Date().toISOString(),
            lastError: null,
          },
        ]
        await db.reports.bulkPut(defaultReports)
        setReports(defaultReports.map((r) => r.data))
      } else {
        setReports(all.map((r) => r.data))
      }
    } catch (err) {
      console.error('[Dexie] Falha ao carregar reports:', err)
    } finally {
      setReportsLoaded(true)
    }
  }, [tenantId])

  useEffect(() => {
    loadReports()
  }, [loadReports])

  // Sincroniza ao entrar e recarrega a lista quando chegam dados do servidor
  useEffect(() => {
    // A fila só envia e só conta o que é da empresa de quem está dentro
    syncManager.definirConta(tenantId || null)
    if (!tenantId) return
    let lastSyncAt = syncManager.getState().lastSyncAt
    const unsubscribe = syncManager.subscribe((state) => {
      setOfflineQueueCount(state.pendingCount)
      if (state.lastSyncAt !== lastSyncAt) {
        lastSyncAt = state.lastSyncAt
        loadReports()
      }
    })
    syncManager.refreshPendingCount()
    syncManager.syncNow()
    return unsubscribe
  }, [tenantId, loadReports])

  // Navegação entre páginas de modelos
  // 'HUB' | 'LP' | 'ME' | 'EVS' | 'NR13' | 'PM' | 'US' | 'PINTURA'
  // Veio de um card de plano da página inicial: abre direto a contratação
  const [veioDoCard] = useState(() => new URLSearchParams(window.location.search).has('plano'))
  const [currentPage, setCurrentPage] = useState<string>(veioDoCard ? 'CONTRATAR' : 'OBRAS')
  // Obra aberta para corrigir na tela de cadastro (nula: obra nova)
  const [obraEditando, setObraEditando] = useState<string | null>(null)

  // Botão Entrar da página inicial: mostra o login mesmo com sessão guardada
  const [pedirLogin, setPedirLogin] = useState(() => new URLSearchParams(window.location.search).has('entrar'))
  const concluirLogin = () => {
    setPedirLogin(false)
    window.history.replaceState(null, '', '/app')
  }

  // Já logado, o plano sai do endereço: recarregar a página não reabre a contratação
  useEffect(() => {
    if (user && new URLSearchParams(window.location.search).has('plano')) window.history.replaceState(null, '', '/app')
  }, [user])

  const [isOnline, setIsOnline] = useState<boolean>(navigator.onLine)

  const [editingReport, setEditingReport] = useState<InspectionReport | null>(null)

  const handleLogout = async () => {
    await signOut()
  }

  useEffect(() => {
    const handleOnline = () => setIsOnline(true)
    const handleOffline = () => setIsOnline(false)
    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)
    return () => {
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
    }
  }, [])

  // Navega para a tela Nova Obra quando disparado da tela de Obras
  useEffect(() => {
    const handlerNovaObra = () => { setObraEditando(null); setCurrentPage('OBRA_NOVO') }
    window.addEventListener('nova-obra', handlerNovaObra as EventListener)
    return () => window.removeEventListener('nova-obra', handlerNovaObra as EventListener)
  }, [])

  const handleUpdateTenant = (updated: TenantProfile) => {
    setTenant(updated)
    localStorage.setItem(CHAVE_ESCALA_LOGO, String(updated.logoScale ?? 100))
  }

  // Saiu do formulário sem salvar: o próximo laudo não pode herdar a edição
  useEffect(() => {
    if (editingReport && editingReport.method !== currentPage) setEditingReport(null)
  }, [currentPage, editingReport])

  const diasRestantes = diasDeTeste(authTenant?.plan, authTenant?.trial_ends_at)
  const testeEncerrado = diasRestantes !== null && diasRestantes <= 0

  // Teste encerrado: consulta continua liberada, laudo novo pede plano
  useEffect(() => {
    if (testeEncerrado && !['HUB', 'OBRAS', 'OBRA_NOVO', 'OBRA_CONTEXTO', 'CONTRATAR', 'EQUIPE', 'APARELHOS', 'PROCEDIMENTOS', 'VENCIMENTOS', 'ACERVO'].includes(currentPage)) setCurrentPage('CONTRATAR')
  }, [testeEncerrado, currentPage])

  // Laudo aberto de dentro da obra volta para a obra; os demais voltam ao painel
  const voltarPara = useRef('HUB')
  const voltarDoFormulario = () => {
    setEditingReport(null)
    setCurrentPage(voltarPara.current)
    voltarPara.current = 'HUB'
  }

  const handleSaveReport = async (reportData: Partial<InspectionReport>) => {
    const agora = new Date().toISOString()
    // Veredito é do inspetor; o status de workflow é só do servidor
    const { status: veredito, ...campos } = reportData
    const existing = editingReport ? await db.reports.get(editingReport.id) : undefined

    const data: InspectionReport = editingReport
      ? { ...editingReport, ...campos, updatedAt: agora }
      : {
          id: reportData.id || crypto.randomUUID(),
          code: 'RASCUNHO', // número definitivo atribuído pelo servidor na emissão
          method: reportData.method || 'VT',
          title: reportData.title || t('Laudo Técnico END', 'Non-Destructive Testing Report', 'Informe Técnico END'),
          equipmentTag: reportData.equipmentTag || '',
          unitArea: reportData.unitArea || '',
          inspectorName: reportData.inspectorName || '',
          inspectorSNQC: reportData.inspectorSNQC || '',
          qualificationId: reportData.qualificationId ?? null,
          procedureId: reportData.procedureId ?? null,
          instrumentIds: reportData.instrumentIds ?? [],
          normProcedure: reportData.normProcedure || '',
          acceptanceCriteria: reportData.acceptanceCriteria || '',
          date: reportData.date || agora.split('T')[0],
          status: 'rascunho',
          findingsCount: reportData.findingsCount || 0,
          summary: reportData.summary || '',
          technicalData: reportData.technicalData || {},
          createdAt: agora,
          updatedAt: agora,
          linhaId: reportData.linhaId || null,
          quantidadeInspecionada: reportData.quantidadeInspecionada || 0,
          quantidadeAprovada: reportData.quantidadeAprovada || 0,
          quantidadeReprovada: reportData.quantidadeReprovada || 0,
          pdfLanguage: reportData.pdfLanguage ?? 'pt',
        }

    const workOrderId =
      existing?.workOrderId ?? (obraSelecionada && user ? await ensureObraWorkOrder(obraSelecionada, user.id) : null)
    const verdict = veredito === 'aprovado' ? 'A' : veredito === 'reprovado' ? 'R' : existing?.verdict ?? null

    await db.reports.put({
      id: data.id,
      tenantId,
      method: data.method,
      workOrderId,
      data,
      verdict,
      localStatus: 'rascunho',
      serverStatus: existing?.serverStatus ?? null,
      clientRevision: (existing?.clientRevision ?? 0) + 1,
      serverRevision: existing?.serverRevision ?? null,
      reportNumber: existing?.reportNumber ?? null,
      updatedAt: agora,
      lastSyncAt: existing?.lastSyncAt ?? null,
      lastError: null,
    })
    setReports(editingReport ? reports.map((r) => (r.id === data.id ? data : r)) : [data, ...reports])
    setEditingReport(null)
    // Sem obra o laudo fica guardado no aparelho: no servidor todo laudo pertence a uma OS
    if (workOrderId) await enqueueSync('report', data.id)
  }

  const handleDeleteReport = async (id: string) => {
    const existing = await db.reports.get(id)
    setReports(reports.filter((r) => r.id !== id))
    const fotos = (existing?.data.technicalData as { fotos?: FotoLaudo[] } | undefined)?.fotos ?? []
    for (const foto of fotos) await removerAnexo(foto.anexoId, id).catch(() => undefined)
    await db.reports.delete(id)
    if (existing?.lastSyncAt) {
      await enqueueSync('report', id, 'delete') // o servidor só aceita apagar rascunho
    } else {
      await db.outbox.where('entityId').equals(id).delete()
      await syncManager.refreshPendingCount()
    }
  }

  // Lista de Abas de Modelos Técnicos — Convencional (8)
  const todasAsAbas = [
    { id: 'HUB', label: t('Catálogo Geral', 'General Catalog', 'Catálogo General'), tag: 'HUB' },
    { id: 'VT', label: t('Ensaio Visual (VT)', 'Visual Testing (VT)', 'Inspección Visual (VT)'), tag: 'VT' },
    { id: 'PT', label: t('Líquidos Penetrantes (PT)', 'Liquid Penetrant (PT)', 'Líquidos Penetrantes (PT)'), tag: 'PT' },
    { id: 'MT', label: t('Partículas Magnéticas (MT)', 'Magnetic Particle (MT)', 'Partículas Magnéticas (MT)'), tag: 'MT' },
    { id: 'UT', label: t('Ultrassom Convencional (UT)', 'Conventional Ultrasonic (UT)', 'Ultrasonido Convencional (UT)'), tag: 'UT' },
    { id: 'RT', label: t('Radiografia Industrial (RT)', 'Industrial Radiography (RT)', 'Radiografía Industrial (RT)'), tag: 'RT' },
    { id: 'ET', label: t('Correntes Parasitas (ET)', 'Eddy Current (ET)', 'Corrientes Inducidas (ET)'), tag: 'ET' },
    { id: 'LT', label: t('Estanqueidade (LT)', 'Leak Testing (LT)', 'Estanqueidad (LT)'), tag: 'LT' },
    { id: 'LT_VACUO', label: t('Estanqueidade Vácuo (LT)', 'Vacuum Box Leak (LT)', 'Estanqueidad Vacío (LT)'), tag: 'LV' },
    // Avançado (8)
    { id: 'PAUT', label: t('Ultrassom Phased Array (PAUT)', 'Phased Array Ultrasonic (PAUT)', 'Ultrasonido Phased Array (PAUT)'), tag: 'PAUT' },
    { id: 'TOFD', label: 'ToFD', tag: 'TOFD' },
    { id: 'CRDR', label: t('Radiografia Digital (CR/DR)', 'Digital Radiography (CR/DR)', 'Radiografía Digital (CR/DR)'), tag: 'CR/DR' },
    { id: 'ECA', label: 'Eddy Current Array (ECA)', tag: 'ECA' },
    { id: 'EA', label: t('Emissão Acústica (EA)', 'Acoustic Emission (AE)', 'Emisión Acústica (EA)'), tag: 'EA' },
    { id: 'IRT', label: t('Termografia (IRT)', 'Thermography (IRT)', 'Termografía (IRT)'), tag: 'IRT' },
    { id: 'ACFM', label: 'ACFM', tag: 'ACFM' },
    { id: 'TFM', label: 'TFM / FMC', tag: 'TFM' },
    // Módulo de Obras (Plano Empresas) - acessível apenas dentro de uma obra selecionada
    { id: 'OBRA_CONTEXTO', label: t('Obra Atual', 'Current Project', 'Obra Actual'), tag: 'OBR' },
    ...(profile?.role === 'admin' ? [{ id: 'EQUIPE', label: t('Equipe', 'Team', 'Equipo'), tag: 'EQP' }] : []),
    ...(profile?.role === 'admin' || profile?.role === 'supervisor' ? [
      { id: 'APARELHOS', label: t('Aparelhos', 'Instruments', 'Equipos'), tag: 'APA' },
      { id: 'PROCEDIMENTOS', label: t('Procedimentos', 'Procedures', 'Procedimientos'), tag: 'PRO' },
      { id: 'VENCIMENTOS', label: t('Vencimentos', 'Expiry Dates', 'Vencimientos'), tag: 'VEN' },
      { id: 'ACERVO', label: t('Acervo e auditoria', 'Archive and audit', 'Archivo y auditoría'), tag: 'ACV' },
    ] : []),
  ]
  // Na tela Obras (porta de entrada) não aparecem os métodos: eles ficam no painel da obra
  const ABAS_DA_EMPRESA = ['EQUIPE', 'APARELHOS', 'PROCEDIMENTOS', 'VENCIMENTOS', 'ACERVO']
  const navItems = ['OBRAS', 'OBRA_NOVO'].includes(currentPage)
    ? todasAsAbas.filter((item) => ABAS_DA_EMPRESA.includes(item.id))
    : todasAsAbas

  const navRef = useRef<HTMLElement>(null)

  const handleNavScroll = (dir: 'left' | 'right') => {
    if (navRef.current) {
      navRef.current.scrollBy({ left: dir === 'left' ? -240 : 240, behavior: 'smooth' })
    }
  }

  if (verificandoSessao && !emRecuperacao) {
    return (
      <div role="status" style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--bg-base)', color: 'var(--text-muted)', fontSize: '16px' }}>
        {t('Carregando...', 'Loading...', 'Cargando...')}
      </div>
    )
  }

  // Card de plano sem login: a conta só nasce depois do pagamento
  if (!user && !pedirLogin && !emRecuperacao && new URLSearchParams(window.location.search).has('plano')) {
    const voltarParaLp = () => window.location.assign('/')
    return (
      <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', background: 'var(--bg-base)', color: 'var(--text-primary)' }}>
        <main className="app-main" style={{ flex: 1, maxWidth: '1280px', width: '100%', margin: '0 auto', padding: '28px 32px' }}>
          <ContratarPage aoVoltar={voltarParaLp} aoIrAoSistema={voltarParaLp} encerrado={false} />
        </main>
        <TenantFooter />
      </div>
    )
  }

  if (emRecuperacao || !user || !profile || pedirLogin) {
    return <LoginPage aoEntrar={concluirLogin} />
  }

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', background: 'var(--bg-base)', color: 'var(--text-primary)', position: 'relative', transition: 'background 0.2s ease, color 0.2s ease' }}>
      {/* A contratação abre só com o formulário e o rodapé */}
      {currentPage !== 'CONTRATAR' && (<>
      {/* HEADER: 100% White-Label da Empresa Contratante */}
      <TenantHeader
        tenant={tenant}
        onUpdateTenant={handleUpdateTenant}
        isOnline={isOnline}
        offlineQueueCount={offlineQueueCount}
        onLogout={handleLogout}
        userRole={profile.role}
        userName={profile.full_name}
      />

      {/* BARRA DE NAVEGAÇÃO DE MODELOS TÉCNICOS COM ROLAGEM SUAVE E DEGRADÊ */}
      {navItems.length > 0 && (
      <div style={{
        background: 'var(--bg-surface)',
        borderBottom: '1px solid var(--border)',
        position: 'sticky',
        top: 0,
        zIndex: 30,
        boxShadow: '0 1px 3px rgba(15, 23, 42, 0.03)',
        transition: 'background 0.2s ease, border-color 0.2s ease',
      }}>
        <div className="app-abas" style={{ maxWidth: '1280px', margin: '0 auto', padding: '0 24px', position: 'relative', display: 'flex', alignItems: 'center' }}>
          
          {/* Botão de Rolar para Esquerda */}
          <button
            type="button"
            onClick={() => handleNavScroll('left')}
            title={t('Rolar abas para a esquerda', 'Scroll tabs left', 'Desplazar pestañas a la izquierda')}
            style={{
              flexShrink: 0,
              width: '28px',
              height: '28px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              background: 'var(--bg-surface-alt)',
              border: '1px solid var(--border)',
              borderRadius: '3px',
              color: 'var(--text-muted)',
              cursor: 'pointer',
              marginRight: '8px',
              zIndex: 2,
            }}
          >
            ‹
          </button>

          <nav
            ref={navRef}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              overflowX: 'auto',
              padding: '10px 0',
              scrollBehavior: 'smooth',
              scrollbarWidth: 'none',
              flex: 1,
            }}
          >
            {navItems.map((item) => {
              const isActive = currentPage === item.id
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setCurrentPage(item.id)}
                  className={`nav-tab ${isActive ? 'active' : ''}`}
                  style={{
                    display: 'inline-flex', alignItems: 'center', gap: '8px',
                    padding: '8px 14px',
                    whiteSpace: 'nowrap',
                    borderRadius: '3px',
                    fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', 'Inter', sans-serif",
                  }}
                >
                  <span
                    style={{
                      fontFamily: "'DM Mono', monospace",
                      fontSize: '13px',
                      fontWeight: 600,
                      padding: '2px 7px',
                      borderRadius: '3px',
                      letterSpacing: '0.04em',
                      background: isActive ? 'var(--nav-active-bg)' : 'var(--nav-tag-bg)',
                      border: isActive ? '1px solid var(--nav-active-border)' : '1px solid var(--nav-tag-border)',
                      color: isActive ? 'var(--nav-active-color)' : 'var(--nav-tag-color)',
                    }}
                  >
                    {item.tag}
                  </span>
                  <span style={{ fontSize: '15px', fontWeight: 600, color: isActive ? 'var(--nav-active-color)' : 'var(--text-secondary)' }}>
                    {item.label}
                  </span>
                </button>
              )
            })}
          </nav>

          {/* Sombra de Degradê suave no canto direito indicando rolagem */}
          <div style={{
            position: 'absolute',
            right: '48px',
            top: 0,
            bottom: 0,
            width: '40px',
            background: 'linear-gradient(to right, transparent, var(--bg-surface))',
            pointerEvents: 'none',
            zIndex: 1,
          }} />

          {/* Botão de Rolar para Direita */}
          <button
            type="button"
            onClick={() => handleNavScroll('right')}
            title={t('Rolar abas para a direita', 'Scroll tabs right', 'Desplazar pestañas a la derecha')}
            style={{
              flexShrink: 0,
              width: '28px',
              height: '28px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              background: 'var(--bg-surface-alt)',
              border: '1px solid var(--border)',
              borderRadius: '3px',
              color: 'var(--text-muted)',
              cursor: 'pointer',
              marginLeft: '8px',
              zIndex: 2,
            }}
          >
            ›
          </button>
        </div>
      </div>
      )}
      </>)}

      {/* ÁREA PRINCIPAL DO APP */}
      {diasRestantes !== null && currentPage !== 'CONTRATAR' && (
        <div className="teste-aviso" role={testeEncerrado ? 'alert' : 'status'}>
          <span>{testeEncerrado ? t('Sua conta está sem plano ativo. Seus dados continuam guardados.', 'Your account has no active plan. Your data remains stored.', 'Su cuenta no tiene un plan activo. Sus datos siguen guardados.') : diasRestantes === 1 ? t('Teste grátis: falta 1 dia.', 'Free trial: 1 day left.', 'Prueba gratis: falta 1 día.') : t(`Teste grátis: faltam ${diasRestantes} dias.`, `Free trial: ${diasRestantes} days left.`, `Prueba gratis: faltan ${diasRestantes} días.`)}</span>
          <button type="button" className="lf-botao" onClick={() => setCurrentPage('CONTRATAR')}>{t('Contratar plano', 'Subscribe to a plan', 'Contratar plan')}</button>
        </div>
      )}

      <main className="app-main" style={{ flex: 1, maxWidth: '1280px', width: '100%', margin: '0 auto', padding: '28px 32px', position: 'relative', zIndex: 1 }}>
        {currentPage !== 'CONTRATAR' && <EnviosRecusados onCorrigir={(obraId) => { setObraEditando(obraId); setCurrentPage('OBRA_NOVO') }} />}
        {currentPage === 'EQUIPE' && <EquipePage />}
        {currentPage === 'APARELHOS' && <AparelhosPage />}
        {currentPage === 'PROCEDIMENTOS' && <ProcedimentosPage />}
        {currentPage === 'VENCIMENTOS' && <VencimentosPage />}
        {currentPage === 'ACERVO' && <AcervoPage />}

        {currentPage === 'CONTRATAR' && (
          <ContratarPage
            aoVoltar={() => (veioDoCard ? window.location.assign('/') : setCurrentPage('HUB'))}
            aoIrAoSistema={() => setCurrentPage('HUB')}
            encerrado={testeEncerrado}
          />
        )}

        {currentPage === 'HUB' && (
          <HubPage
            reports={reports}
            onVoltarObras={() => setCurrentPage('OBRAS')}
            onSelectModel={(modelId) => {
              if (testeEncerrado) return setCurrentPage('CONTRATAR')
              setEditingReport(null)
              setCurrentPage(modelId)
            }}
            onNewReport={() => {
              if (testeEncerrado) return setCurrentPage('CONTRATAR')
              // Novo laudo começa pela escolha do método no catálogo
              document.getElementById('catalogo-modelos')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
            }}
            onEditReport={(report) => {
              setEditingReport(report)
              setCurrentPage(report.method)
            }}
            onDeleteReport={handleDeleteReport}
          />
        )}

        {currentPage === 'OBRAS' && (
          <ObrasPage onLaudoSemObra={() => setCurrentPage('HUB')} onAbrirPainel={() => setCurrentPage('OBRA_CONTEXTO')} onEditar={(id) => { setObraEditando(id); setCurrentPage('OBRA_NOVO') }} />
        )}

        {currentPage === 'OBRA_NOVO' && (
          <NovaObraPage key={obraEditando ?? 'nova'} obraId={obraEditando} onBack={() => setCurrentPage('OBRAS')} />
        )}

        {currentPage === 'OBRA_CONTEXTO' && (
          <ObraContextoPage
            onBack={() => setCurrentPage('OBRAS')}
            onNovoLaudo={(metodo) => {
              if (testeEncerrado) return setCurrentPage('CONTRATAR')
              voltarPara.current = 'OBRA_CONTEXTO'
              setEditingReport(null)
              setCurrentPage(metodo)
            }}
            onAbrirLaudo={(laudo) => {
              voltarPara.current = 'OBRA_CONTEXTO'
              setEditingReport(laudo)
              setCurrentPage(laudo.method)
            }}
          />
        )}

        {currentPage === 'UT' && (
          <UTPage key={editingReport?.id ?? 'novo'} initialReport={editingReport} siteId={obraSelecionada?.id} onBack={voltarDoFormulario} onSave={handleSaveReport} />
        )}
        {currentPage === 'PAUT' && (
          <PAUTPage key={editingReport?.id ?? 'novo'} initialReport={editingReport} siteId={obraSelecionada?.id} onBack={voltarDoFormulario} onSave={handleSaveReport} />
        )}
        {METODOS_PADRAO.includes(currentPage as ENDMethod) && (
          <LaudoPadraoPage
            key={`${currentPage}-${editingReport?.id ?? 'novo'}`}
            metodo={currentPage as ENDMethod}
            initialReport={editingReport}
            siteId={obraSelecionada?.id}
            onBack={voltarDoFormulario}
            onSave={handleSaveReport}
          />
        )}
      </main>


      {/* FOOTER DISCRETO DA AXOS */}
      <TenantFooter />
    </div>
  )
}

export function App() {
  return (
    <AuthProvider>
      <ObraProvider>
        <AppContent />
      </ObraProvider>
    </AuthProvider>
  )
}

export default App
