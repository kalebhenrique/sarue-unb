import { BACKUP_APP_ID, type BackupCategoryKey } from './user-backup';

export const VAULT_SCHEMA_VERSION = 1 as const;
export const VAULT_META_FILENAME = 'sarue-meta.json' as const;

/**
 * Whitelist fechada de arquivos JSON gerenciados dentro da pasta do Vault.
 * Um arquivo por categoria reduz conflitos quando o usuário edita áreas
 * diferentes no PC e no celular.
 */
export const VAULT_CATEGORY_FILES: Readonly<Record<BackupCategoryKey, string>> = {
  curriculum: 'curriculum.json',
  disciplineGrades: 'discipline-grades.json',
  calendarEvents: 'calendar-events.json',
  savedGrades: 'saved-grades.json',
  iraScenario: 'ira-scenario.json',
  courseAssociations: 'course-associations.json',
  feedStates: 'feed-states.json',
  settings: 'settings.json',
} as const;

export const VAULT_ALL_FILENAMES: readonly string[] = [
  VAULT_META_FILENAME,
  ...Object.values(VAULT_CATEGORY_FILES),
];

export type VaultPlatform = 'desktop' | 'android' | 'web';

export interface VaultMetaFile {
  app: typeof BACKUP_APP_ID;
  schemaVersion: number;
  appVersion: string;
  updatedAt: string;
  deviceId: string;
}

export interface VaultCategoryEnvelope<T = unknown> {
  app: typeof BACKUP_APP_ID;
  schemaVersion: number;
  category: BackupCategoryKey;
  updatedAt: string;
  deviceId: string;
  data: T;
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
  meta: VaultMetaFile | null;
}

export interface VaultSyncResult {
  pulledCategories: BackupCategoryKey[];
  pushedCategories: BackupCategoryKey[];
  mergedCategories: BackupCategoryKey[];
  skippedCategories: BackupCategoryKey[];
  syncedAt: string;
}
