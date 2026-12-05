import {
  type BackupCategoryKey,
  type UserBackupPayload,
} from './user-backup';

export const VAULT_SCHEMA_VERSION = 1 as const;

/**
 * Arquivo único do Vault dentro da subpasta `Sarue Vault`.
 * Usa a mesma estrutura de `UserBackupPayload`, sendo também compatível
 * diretamente com o fluxo de "Importar Backup" manual.
 */
export const VAULT_FILENAME = 'sarue-vault.json' as const;

export type VaultPlatform = 'desktop' | 'android' | 'web';

export interface VaultFilePayload extends UserBackupPayload {
  deviceId: string;
  /** Timestamp ISO da última atualização conhecida de cada categoria */
  categoryUpdatedAt?: Partial<Record<BackupCategoryKey, string>>;
}

export interface VaultConfig {
  /** Caminho absoluto no Desktop ou content:// treeUri no Android */
  location: string;
  /** Nome amigável da pasta exibido na UI */
  displayName: string;
  platform: VaultPlatform;
  /** Quando true, sincroniza preferências portáteis (tema, campus RU, notificações...) */
  syncSettings: boolean;
  /** Identificador estável deste dispositivo para rastrear autoria */
  deviceId: string;
  connectedAt: string;
}

export interface VaultSyncState {
  lastSyncedAt?: string;
  /** Hash canônico de cada categoria no último sync bem-sucedido (base do 3-way) */
  lastSyncedHashes: Partial<Record<BackupCategoryKey, string>>;
  lastError?: string;
}

export type VaultFirstLinkStrategy = 'merge' | 'use-vault' | 'use-local';

export interface VaultInspectionResult {
  hasExistingData: boolean;
  existingCategories: BackupCategoryKey[];
  updatedAt: string | null;
  appVersion: string | null;
}

export interface VaultSyncResult {
  pulledCategories: BackupCategoryKey[];
  pushedCategories: BackupCategoryKey[];
  mergedCategories: BackupCategoryKey[];
  skippedCategories: BackupCategoryKey[];
  syncedAt: string;
}
