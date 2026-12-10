export interface TenantProfile {
  id: string
  name: string
  tradeName: string
  cnpj: string
  creaRegister: string
  operationalUnit: string
  contractRef: string
  reportPrefix: string
  contactEmail: string
  contactPhone: string
  logoUrl?: string
  logoPath?: string
  logoSha256?: string
  logoScale?: number
  primaryColor?: string
  // Endereço
  addressStreet?: string
  addressNumber?: string
  addressComplement?: string
  addressNeighborhood?: string
  addressCity?: string
  addressUf?: string
  addressCep?: string
  // Responsável técnico
  responsibleName?: string
  responsibleRegister?: string
  // Oculta a produção de colegas para inspetores (somente administrador altera)
  ocultarProducaoColegas?: boolean
}

// Perfil vazio até chegar o da empresa: nada de dados de exemplo na tela
export const DEFAULT_TENANT: TenantProfile = {
  id: 'tenant-uuid-5678',
  name: '',
  tradeName: '',
  cnpj: '',
  creaRegister: '',
  operationalUnit: '',
  contractRef: '',
  reportPrefix: 'END',
  contactEmail: '',
  contactPhone: '',
  logoUrl: '',
  logoPath: '',
  logoSha256: '',
  logoScale: 100,
}
