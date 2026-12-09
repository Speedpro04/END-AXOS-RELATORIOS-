// src/services/dbDexie.ts
import Dexie, { type Table } from 'dexie';
import type { AnexoMeta } from './anexos';
import type { LocalReport, OutboxItem, TenantConfig } from '../types/sync';
import type { Client, Site, WorkOrder } from '../types/os';
import type { ObraEscopoLinha, ObraEscopoRevisao } from '../types/obra';
import type { TenantInfo, UserProfile } from '../contexts/AuthContext';

/** Registro completo armazenado no IndexedDB para anexos */
export interface AnexoRecord {
  meta: AnexoMeta;
  blob: Blob;
}

/** Foto esperando ir para o servidor, ou ser apagada de lá. */
export interface FotoNaFila {
  anexoId: string;
  laudoId: string;
  acao: 'enviar' | 'remover';
}

/** Última resposta do servidor sobre a conta: só serve para abrir o app sem internet. */
export interface CopiaDaConta {
  chave: 'atual';
  profile: UserProfile;
  tenant: TenantInfo;
  unidades: string[];
}

/**
 * Classe Dexie que representa o banco de dados local (offline-first).
 * Nome: "axos" (único banco para todas as stores).
 * Versão 1: anexos, reports, outbox, clients, sites, workOrders, qualifications, instruments, tenantConfig.
 *
 * Estratégia de migração do localStorage:
 * - Na primeira abertura da versão 2, dados em axos_reports_list e axos_reports
 *   são lidos e gravados na tabela reports.
 * - Depois, as chaves antigas são removidas.
 */
export class AxosDB extends Dexie {
  /** Stores tipadas */
  anexos!: Table<AnexoRecord, string>;
  reports!: Table<LocalReport, string>;
  outbox!: Table<OutboxItem, string>;
  clients!: Table<Client, string>;
  sites!: Table<Site, string>;
  workOrders!: Table<WorkOrder, string>;
  qualifications!: Table<any, string>;
  instruments!: Table<any, string>;
  tenantConfig!: Table<TenantConfig, string>;
  obraEscopoLinhas!: Table<ObraEscopoLinha, string>;
  obraEscopoRevisoes!: Table<ObraEscopoRevisao, string>;
  fotosFila!: Table<FotoNaFila, string>;
  contaLocal!: Table<CopiaDaConta, string>;
  /** Cópias para escolher procedimento e aparelho no laudo sem internet (Portaria 62) */
  procedures!: Table<any, string>;
  calibrations!: Table<any, string>;
  visionExams!: Table<any, string>;

  constructor() {
    super('axos');
    this.version(1).stores({
      anexos: 'meta.id, meta.laudoId',
      reports: 'id, tenantId, localStatus, serverStatus, updatedAt',
      outbox: 'id, entity, entityId, createdAt, attempts',
      clients: 'id, tenantId, active, needs_review',
      sites: 'id, tenantId, clientId, situation',
      workOrders: 'id, tenantId, clientId, siteId, code',
      qualifications: 'id, tenantId, userId',
      instruments: 'id, tenantId, calibrationValidUntil',
      tenantConfig: 'id',
      obraEscopoLinhas: 'id, tenantId, siteId, method, ativo',
      obraEscopoRevisoes: 'id, tenantId, linhaId, createdAt',
    });
    // Fotos que já estavam no aparelho entram na fila de envio
    this.version(2).stores({ fotosFila: 'anexoId, acao' }).upgrade(async (tx) => {
      const fila: FotoNaFila[] = [];
      await tx.table<AnexoRecord, string>('anexos').each((r) => {
        if (r.meta.tipo === 'foto') fila.push({ anexoId: r.meta.id, laudoId: r.meta.laudoId, acao: 'enviar' });
      });
      await tx.table<FotoNaFila, string>('fotosFila').bulkPut(fila);
    });
    this.version(3).stores({ contaLocal: 'chave' });
    this.version(4).stores({
      procedures: 'id, tenantId',
      calibrations: 'id, tenantId, instrument_id',
      visionExams: 'id, tenantId, user_id',
    });
  }

  /**
   * Cópia da conta deste usuário. Sem perfil ativo e sem a empresa dele não vale:
   * o bloqueio do teste depende dos dados da empresa.
   */
  async lerCopiaDaConta(userId: string): Promise<CopiaDaConta | null> {
    try {
      const copia = await this.contaLocal.get('atual');
      const valida = copia && copia.profile.id === userId && copia.profile.active && copia.tenant.id === copia.profile.tenant_id;
      return valida ? copia : null;
    } catch (err) {
      console.warn('[Dexie] Não foi possível ler a cópia da conta:', err);
      return null;
    }
  }

  async guardarCopiaDaConta(profile: UserProfile, tenant: TenantInfo, unidades?: string[]): Promise<void> {
    try {
      const anteriores = (await this.lerCopiaDaConta(profile.id))?.unidades ?? [];
      await this.contaLocal.put({ chave: 'atual', profile, tenant, unidades: unidades ?? anteriores });
    } catch (err) {
      console.warn('[Dexie] Não foi possível guardar a cópia da conta:', err);
    }
  }

  async apagarCopiaDaConta(): Promise<void> {
    try {
      await this.contaLocal.clear();
    } catch (err) {
      console.warn('[Dexie] Não foi possível apagar a cópia da conta:', err);
    }
  }

  /** Migração única de dados do localStorage para Dexie */
  async migrateFromLocalStorage(): Promise<void> {
    const reportsKey = 'axos_reports_list';
    const anexosKey = 'axos_reports';

    const saved = localStorage.getItem(reportsKey);
    if (!saved) return;

    try {
      const reports: LocalReport[] = JSON.parse(saved);
      if (!Array.isArray(reports) || reports.length === 0) return;

      // Converte formato antigo (InspectionReport flat) para LocalReport
      const toInsert: LocalReport[] = reports.map((r: any) => ({
        id: r.id,
        tenantId: r.tenantId || '',
        method: r.method || '',
        workOrderId: r.workOrderId || null,
        data: r,
        verdict: r.verdict || null,
        localStatus: 'rascunho',
        serverStatus: r.serverStatus || null,
        clientRevision: r.clientRevision || 0,
        serverRevision: r.serverRevision || null,
        reportNumber: r.reportNumber || null,
        updatedAt: r.updatedAt || new Date().toISOString(),
        lastSyncAt: null,
        lastError: null,
      }));

      await this.transaction('rw', this.reports, async () => {
        await this.reports.bulkPut(toInsert);
      });

      // Remove chaves antigas do localStorage após confirmação de gravação
      localStorage.removeItem(reportsKey);
      localStorage.removeItem(anexosKey);
    } catch (err) {
      console.error('[Dexie] Falha na migração do localStorage:', err);
      throw err;
    }
  }
}

/** Instância única a ser importada pelos serviços */
export const db = new AxosDB();