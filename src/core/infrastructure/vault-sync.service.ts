import { STORAGE_KEYS } from '@/lib/storage-keys';
import { isMobileDevice } from '@/lib/platform';
import {
  BACKUP_APP_ID,
  BACKUP_CATEGORY_ORDER,
  BACKUP_SCHEMA_VERSION,
  type BackupCategoryKey,
  type BackupDisciplineUserDataMap,
  type ParsedUserBackup,
  type UserBackupCourseAssociation,
  type UserBackupCurriculumOverrides,
  type UserBackupData,
  type UserBackupFeedItemState,
  type UserBackupSettings,
} from '../domain/entities/user-backup';
import type { SavedGrade } from '../domain/entities/grade';
import type { UserCalendarEvent } from '../domain/entities/user-calendar-event';
import {
  VAULT_FILENAME,
  VAULT_SCHEMA_VERSION,
  type VaultConfig,
  type VaultFilePayload,
  type VaultFirstLinkStrategy,
  type VaultInspectionResult,
  type VaultPlatform,
  type VaultSyncResult,
  type VaultSyncState,
} from '../domain/entities/vault';
import type { IVaultStoragePort } from '../domain/interfaces/vault-storage.interface';
import {
  applyUserBackup,
  collectUserBackup,
  filterPortableBackupSettings,
  sanitizeBackupCategoryData,
  type BackupServiceDeps,
} from './user-backup.service';
import { getDatabase } from './sqlite-feed.repo';

const VAULT_CONFIG_SQLITE_KEY = 'vault_config';
const VAULT_SYNC_STATE_SQLITE_KEY = 'vault_sync_state';

function persistVaultSettingInSqlite(key: string, value: string | null): void {
  void (async () => {
    try {
      const db = await getDatabase();
      if (!db) return;
      if (value === null) {
        await db.execute('DELETE FROM app_settings WHERE key = $1;', [key]);
      } else {
        await db.execute(
          'INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES ($1, $2, $3);',
          [key, value, new Date().toISOString()],
        );
      }
    } catch {
      // ignora falha secundária de persistência no SQLite
    }
  })();
}

export async function hydrateVaultStateFromDb(): Promise<void> {
  if (typeof window === 'undefined' || !window.localStorage) return;
  let restored = false;
  try {
    const db = await getDatabase();
    if (!db) return;
    const rows = await db.select<Array<{ key: string; value: string }>>(
      'SELECT key, value FROM app_settings WHERE key IN ($1, $2);',
      [VAULT_CONFIG_SQLITE_KEY, VAULT_SYNC_STATE_SQLITE_KEY],
    );
    for (const row of rows ?? []) {
      if (!row?.value) continue;
      if (
        row.key === VAULT_CONFIG_SQLITE_KEY &&
        !window.localStorage.getItem(STORAGE_KEYS.VAULT_CONFIG)
      ) {
        window.localStorage.setItem(STORAGE_KEYS.VAULT_CONFIG, row.value);
        restored = true;
      } else if (
        row.key === VAULT_SYNC_STATE_SQLITE_KEY &&
        !window.localStorage.getItem(STORAGE_KEYS.VAULT_SYNC_STATE)
      ) {
        window.localStorage.setItem(STORAGE_KEYS.VAULT_SYNC_STATE, row.value);
        restored = true;
      }
    }
  } catch {
    // ignora falha ao hidratar do SQLite
  }
  if (restored) emitStateChanged();
}

export interface VaultSyncDeps extends BackupServiceDeps {
  vaultStorage: IVaultStoragePort;
}

type DirtyListener = (category?: BackupCategoryKey) => void;
type StateListener = () => void;
type RemoteAppliedListener = (event: {
  categories: BackupCategoryKey[];
  appliedSettings?: UserBackupSettings;
}) => void;

const dirtyListeners = new Set<DirtyListener>();
const stateListeners = new Set<StateListener>();
const remoteAppliedListeners = new Set<RemoteAppliedListener>();

interface CachedRemoteVaultEntry {
  location: string;
  fingerprint: string;
  payload: VaultFilePayload;
  normalized: Partial<Record<BackupCategoryKey, unknown>>;
  hashes: Partial<Record<BackupCategoryKey, string>>;
}

let isApplyingRemoteData = false;
let activeSyncPromise: Promise<VaultSyncResult | null> | null = null;
let cachedRemoteVault: CachedRemoteVaultEntry | null = null;

function emitStateChanged(): void {
  for (const listener of stateListeners) {
    try {
      listener();
    } catch {
      // ignora erro de listener isolado
    }
  }
}

function emitRemoteApplied(
  categories: BackupCategoryKey[],
  appliedSettings?: UserBackupSettings,
): void {
  if (categories.length === 0) return;
  for (const listener of remoteAppliedListeners) {
    try {
      listener({ categories, appliedSettings });
    } catch {
      // ignora erro de listener isolado
    }
  }
}

/**
 * Notifica o motor do Vault que dados locais foram alterados, agendando push com debounce.
 * Ignorado automaticamente enquanto alterações remotas estão sendo aplicadas.
 */
export function notifyVaultDirty(category?: BackupCategoryKey): void {
  if (isApplyingRemoteData) return;
  for (const listener of dirtyListeners) {
    try {
      listener(category);
    } catch {
      // ignora erro de listener isolado
    }
  }
}

export function subscribeVaultDirty(listener: DirtyListener): () => void {
  dirtyListeners.add(listener);
  return () => {
    dirtyListeners.delete(listener);
  };
}

export function subscribeVaultStateChange(listener: StateListener): () => void {
  stateListeners.add(listener);
  return () => {
    stateListeners.delete(listener);
  };
}

export function subscribeVaultRemoteApplied(
  listener: RemoteAppliedListener,
): () => void {
  remoteAppliedListeners.add(listener);
  return () => {
    remoteAppliedListeners.delete(listener);
  };
}

function generateDeviceId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `dev-${crypto.randomUUID().slice(0, 12)}`;
  }
  return `dev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function detectVaultPlatform(): VaultPlatform {
  if (typeof window === 'undefined' || !('__TAURI_INTERNALS__' in window)) {
    return 'web';
  }
  return isMobileDevice() ? 'android' : 'desktop';
}

export function getVaultConfig(): VaultConfig | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEYS.VAULT_CONFIG);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<VaultConfig>;
    if (!parsed || typeof parsed.location !== 'string' || !parsed.location.trim()) {
      return null;
    }
    return {
      location: parsed.location,
      displayName:
        typeof parsed.displayName === 'string' && parsed.displayName.trim()
          ? parsed.displayName
          : parsed.location,
      platform:
        parsed.platform === 'desktop' ||
        parsed.platform === 'android' ||
        parsed.platform === 'web'
          ? parsed.platform
          : detectVaultPlatform(),
      syncSettings: parsed.syncSettings !== false,
      deviceId:
        typeof parsed.deviceId === 'string' && parsed.deviceId.trim()
          ? parsed.deviceId
          : generateDeviceId(),
      connectedAt:
        typeof parsed.connectedAt === 'string'
          ? parsed.connectedAt
          : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function saveVaultConfig(config: VaultConfig): void {
  const serialized = JSON.stringify(config);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STORAGE_KEYS.VAULT_CONFIG, serialized);
    } catch {
      // ignora erro de quota/storage
    }
  }
  persistVaultSettingInSqlite(VAULT_CONFIG_SQLITE_KEY, serialized);
  emitStateChanged();
}

export function updateVaultConfig(
  patch: Partial<Pick<VaultConfig, 'syncSettings' | 'displayName'>>,
): VaultConfig | null {
  const current = getVaultConfig();
  if (!current) return null;
  const next: VaultConfig = { ...current, ...patch };
  saveVaultConfig(next);
  return next;
}

export function getVaultSyncState(): VaultSyncState {
  if (typeof window === 'undefined') {
    return { lastSyncedHashes: {} };
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEYS.VAULT_SYNC_STATE);
    if (!raw) return { lastSyncedHashes: {} };
    const parsed = JSON.parse(raw) as Partial<VaultSyncState>;
    return {
      lastSyncedAt:
        typeof parsed.lastSyncedAt === 'string' ? parsed.lastSyncedAt : undefined,
      lastSyncedHashes:
        parsed.lastSyncedHashes && typeof parsed.lastSyncedHashes === 'object'
          ? parsed.lastSyncedHashes
          : {},
      lastError: typeof parsed.lastError === 'string' ? parsed.lastError : undefined,
    };
  } catch {
    return { lastSyncedHashes: {} };
  }
}

export function saveVaultSyncState(state: VaultSyncState): void {
  const serialized = JSON.stringify(state);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(
        STORAGE_KEYS.VAULT_SYNC_STATE,
        serialized,
      );
    } catch {
      // ignora erro de quota/storage
    }
  }
  persistVaultSettingInSqlite(VAULT_SYNC_STATE_SQLITE_KEY, serialized);
  emitStateChanged();
}

export function disconnectVault(): void {
  cachedRemoteVault = null;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(STORAGE_KEYS.VAULT_CONFIG);
      window.localStorage.removeItem(STORAGE_KEYS.VAULT_SYNC_STATE);
    } catch {
      // ignora erro de storage
    }
  }
  persistVaultSettingInSqlite(VAULT_CONFIG_SQLITE_KEY, null);
  persistVaultSettingInSqlite(VAULT_SYNC_STATE_SQLITE_KEY, null);
  emitStateChanged();
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(',')}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort();
  return `{${keys
    .map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`)
    .join(',')}}`;
}

/**
 * Hash FNV-1a duplo (64 bits em hex) rápido e determinístico, sem dependências externas.
 */
export function computeCanonicalHash(value: unknown): string {
  const str = stableStringify(value);
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= code ^ (i & 0xff);
    h2 = Math.imul(h2, 0x01000193);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0)
    .toString(16)
    .padStart(8, '0')}`;
}

function normalizeCategoryValue<K extends BackupCategoryKey>(
  category: K,
  value: UserBackupData[K] | undefined,
): unknown {
  switch (category) {
    case 'curriculum': {
      const c = value as UserBackupCurriculumOverrides | null | undefined;
      if (!c) {
        return { manualCompletedCodes: [], manualUncompletedCodes: [] };
      }
      return {
        ...(c.userSelectedCourseName
          ? { userSelectedCourseName: c.userSelectedCourseName }
          : {}),
        ...(c.userSelectedCurriculumId
          ? { userSelectedCurriculumId: c.userSelectedCurriculumId }
          : {}),
        ...(c.userSelectedCurriculumCode
          ? { userSelectedCurriculumCode: c.userSelectedCurriculumCode }
          : {}),
        ...(c.customCurriculum ? { customCurriculum: c.customCurriculum } : {}),
        manualCompletedCodes: [...(c.manualCompletedCodes ?? [])].sort(),
        manualUncompletedCodes: [...(c.manualUncompletedCodes ?? [])].sort(),
      };
    }
    case 'disciplineGrades':
      return (value as BackupDisciplineUserDataMap | undefined) ?? {};
    case 'calendarEvents':
      return [...((value as UserCalendarEvent[] | undefined) ?? [])].sort((a, b) =>
        a.id.localeCompare(b.id),
      );
    case 'savedGrades':
      return [...((value as SavedGrade[] | undefined) ?? [])].sort((a, b) =>
        a.id.localeCompare(b.id),
      );
    case 'iraScenario':
      return value ?? null;
    case 'courseAssociations':
      return [...((value as UserBackupCourseAssociation[] | undefined) ?? [])].sort(
        (a, b) => a.aprenderCourseId.localeCompare(b.aprenderCourseId),
      );
    case 'feedStates':
      return [...((value as UserBackupFeedItemState[] | undefined) ?? [])].sort(
        (a, b) => a.id.localeCompare(b.id),
      );
    case 'settings':
      return (
        filterPortableBackupSettings(value as UserBackupSettings | undefined) ?? {}
      );
  }
}

function parseVaultFile(raw: string): VaultFilePayload | null {
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null;
    }
    if (parsed.app !== BACKUP_APP_ID) {
      return null;
    }
    const schemaVersion = Number(parsed.schemaVersion);
    if (
      !Number.isInteger(schemaVersion) ||
      schemaVersion < 1 ||
      schemaVersion > VAULT_SCHEMA_VERSION
    ) {
      return null;
    }
    if (!parsed.data || typeof parsed.data !== 'object' || Array.isArray(parsed.data)) {
      return null;
    }

    const rawData = parsed.data as Record<string, unknown>;
    const sanitizedData: UserBackupData = {};
    for (const category of BACKUP_CATEGORY_ORDER) {
      if (category in rawData) {
        (sanitizedData as Record<string, unknown>)[category] =
          sanitizeBackupCategoryData(category, rawData[category]);
      }
    }

    const rawCategoryUpdatedAt =
      parsed.categoryUpdatedAt &&
      typeof parsed.categoryUpdatedAt === 'object' &&
      !Array.isArray(parsed.categoryUpdatedAt)
        ? (parsed.categoryUpdatedAt as Record<string, unknown>)
        : {};

    const categoryUpdatedAt: Partial<Record<BackupCategoryKey, string>> = {};
    for (const category of BACKUP_CATEGORY_ORDER) {
      const ts = rawCategoryUpdatedAt[category];
      if (typeof ts === 'string' && ts.trim()) {
        categoryUpdatedAt[category] = ts;
      }
    }

    return {
      app: BACKUP_APP_ID,
      schemaVersion,
      appVersion:
        typeof parsed.appVersion === 'string' ? parsed.appVersion : 'desconhecida',
      exportedAt:
        typeof parsed.exportedAt === 'string'
          ? parsed.exportedAt
          : new Date(0).toISOString(),
      deviceId:
        typeof parsed.deviceId === 'string' ? parsed.deviceId : 'desconhecido',
      categoryUpdatedAt,
      data: sanitizedData,
    };
  } catch {
    return null;
  }
}

function parseTimestampMs(iso: string | undefined): number {
  if (!iso) return 0;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

function mergeCategoryConflict<K extends BackupCategoryKey>(
  category: K,
  localVal: UserBackupData[K] | undefined,
  remoteVal: UserBackupData[K] | undefined,
  remoteUpdatedAt: string,
  localUpdatedAt: string,
): UserBackupData[K] {
  const remoteIsNewer =
    parseTimestampMs(remoteUpdatedAt) >= parseTimestampMs(localUpdatedAt);

  switch (category) {
    case 'calendarEvents': {
      const localList = (localVal as UserCalendarEvent[] | undefined) ?? [];
      const remoteList = (remoteVal as UserCalendarEvent[] | undefined) ?? [];
      const byId = new Map<string, UserCalendarEvent>();
      for (const ev of localList) byId.set(ev.id, ev);
      for (const ev of remoteList) {
        const existing = byId.get(ev.id);
        if (
          !existing ||
          parseTimestampMs(ev.updatedAt) >= parseTimestampMs(existing.updatedAt)
        ) {
          byId.set(ev.id, ev);
        }
      }
      return Array.from(byId.values()) as UserBackupData[K];
    }

    case 'savedGrades': {
      const localList = (localVal as SavedGrade[] | undefined) ?? [];
      const remoteList = (remoteVal as SavedGrade[] | undefined) ?? [];
      const byId = new Map<string, SavedGrade>();
      for (const g of localList) byId.set(g.id, g);
      for (const g of remoteList) {
        const existing = byId.get(g.id);
        if (
          !existing ||
          parseTimestampMs(g.updatedAt) >= parseTimestampMs(existing.updatedAt)
        ) {
          byId.set(g.id, g);
        }
      }
      return Array.from(byId.values()) as UserBackupData[K];
    }

    case 'disciplineGrades': {
      const localMap = (localVal as BackupDisciplineUserDataMap | undefined) ?? {};
      const remoteMap = (remoteVal as BackupDisciplineUserDataMap | undefined) ?? {};
      const merged: BackupDisciplineUserDataMap = { ...localMap };
      for (const [key, entry] of Object.entries(remoteMap)) {
        const existing = merged[key];
        if (
          !existing ||
          parseTimestampMs(entry.updatedAt) >=
            parseTimestampMs(existing.updatedAt)
        ) {
          merged[key] = entry;
        }
      }
      return merged as UserBackupData[K];
    }

    case 'curriculum': {
      const localCur = localVal as UserBackupCurriculumOverrides | null | undefined;
      const remoteCur = remoteVal as UserBackupCurriculumOverrides | null | undefined;
      if (!localCur) return (remoteCur ?? null) as UserBackupData[K];
      if (!remoteCur) return localCur as UserBackupData[K];
      const primary = remoteIsNewer ? remoteCur : localCur;
      const secondary = remoteIsNewer ? localCur : remoteCur;
      return {
        userSelectedCourseName:
          primary.userSelectedCourseName ?? secondary.userSelectedCourseName,
        userSelectedCurriculumId:
          primary.userSelectedCurriculumId ?? secondary.userSelectedCurriculumId,
        userSelectedCurriculumCode:
          primary.userSelectedCurriculumCode ??
          secondary.userSelectedCurriculumCode,
        customCurriculum: primary.customCurriculum ?? secondary.customCurriculum,
        manualCompletedCodes: Array.from(
          new Set([
            ...localCur.manualCompletedCodes,
            ...remoteCur.manualCompletedCodes,
          ]),
        ),
        manualUncompletedCodes: Array.from(
          new Set([
            ...localCur.manualUncompletedCodes,
            ...remoteCur.manualUncompletedCodes,
          ]),
        ),
      } as UserBackupData[K];
    }

    case 'courseAssociations': {
      const localList = (localVal as UserBackupCourseAssociation[] | undefined) ?? [];
      const remoteList =
        (remoteVal as UserBackupCourseAssociation[] | undefined) ?? [];
      const byId = new Map<string, UserBackupCourseAssociation>();
      const first = remoteIsNewer ? localList : remoteList;
      const second = remoteIsNewer ? remoteList : localList;
      for (const a of first) byId.set(a.aprenderCourseId, a);
      for (const a of second) byId.set(a.aprenderCourseId, a);
      return Array.from(byId.values()) as UserBackupData[K];
    }

    case 'feedStates': {
      const localList = (localVal as UserBackupFeedItemState[] | undefined) ?? [];
      const remoteList = (remoteVal as UserBackupFeedItemState[] | undefined) ?? [];
      const byId = new Map<string, UserBackupFeedItemState>();
      for (const s of localList) byId.set(s.id, { ...s });
      for (const s of remoteList) {
        const existing = byId.get(s.id);
        if (!existing) {
          byId.set(s.id, { ...s });
        } else {
          byId.set(s.id, {
            id: s.id,
            isCompleted: existing.isCompleted || s.isCompleted,
            isArchived: existing.isArchived || s.isArchived,
          });
        }
      }
      return Array.from(byId.values()) as UserBackupData[K];
    }

    case 'iraScenario':
      return (remoteIsNewer ? remoteVal : localVal) as UserBackupData[K];

    case 'settings': {
      const localS = filterPortableBackupSettings(
        localVal as UserBackupSettings | undefined,
      );
      const remoteS = filterPortableBackupSettings(
        remoteVal as UserBackupSettings | undefined,
      );
      if (!localS) return remoteS as UserBackupData[K];
      if (!remoteS) return localS as UserBackupData[K];
      return (
        remoteIsNewer ? { ...localS, ...remoteS } : { ...remoteS, ...localS }
      ) as UserBackupData[K];
    }
  }
}

function buildParsedBackupForApply(
  data: UserBackupData,
  appVersion: string,
  nowIso: string,
): ParsedUserBackup {
  const categories = {} as ParsedUserBackup['categories'];
  const availableCategories: BackupCategoryKey[] = [];
  for (const key of BACKUP_CATEGORY_ORDER) {
    const hasData = data[key] !== undefined;
    categories[key] = {
      key,
      hasData,
      count: hasData ? 1 : 0,
      detail: '',
    };
    if (hasData) availableCategories.push(key);
  }
  return {
    payload: {
      app: BACKUP_APP_ID,
      schemaVersion: BACKUP_SCHEMA_VERSION,
      appVersion,
      exportedAt: nowIso,
      data,
    },
    categories,
    availableCategories,
  };
}

async function readVaultPayload(
  vaultStorage: IVaultStoragePort,
  location: string,
): Promise<VaultFilePayload | null> {
  const files = await vaultStorage.readFiles(location, [VAULT_FILENAME]);
  const entry = files.find((f) => f.filename === VAULT_FILENAME);
  return entry ? parseVaultFile(entry.content) : null;
}

function buildCachedRemoteEntry(
  location: string,
  fingerprint: string,
  payload: VaultFilePayload,
): CachedRemoteVaultEntry {
  const normalized: Partial<Record<BackupCategoryKey, unknown>> = {};
  const hashes: Partial<Record<BackupCategoryKey, string>> = {};
  for (const category of BACKUP_CATEGORY_ORDER) {
    if (payload.data[category] !== undefined) {
      const norm = normalizeCategoryValue(category, payload.data[category]);
      normalized[category] = norm;
      hashes[category] = computeCanonicalHash(norm);
    }
  }
  return { location, fingerprint, payload, normalized, hashes };
}

async function writeVaultPayload(
  vaultStorage: IVaultStoragePort,
  config: VaultConfig,
  data: UserBackupData,
  categoryUpdatedAt: Partial<Record<BackupCategoryKey, string>>,
  appVersion: string,
  nowIso: string,
): Promise<VaultFilePayload> {
  const payload: VaultFilePayload = {
    app: BACKUP_APP_ID,
    schemaVersion: VAULT_SCHEMA_VERSION,
    appVersion: appVersion || '0.0.0',
    exportedAt: nowIso,
    deviceId: config.deviceId,
    categoryUpdatedAt,
    data,
  };
  await vaultStorage.writeFile(
    config.location,
    VAULT_FILENAME,
    JSON.stringify(payload, null, 2),
  );
  if (vaultStorage.statFile) {
    try {
      const stat = await vaultStorage.statFile(config.location, VAULT_FILENAME);
      if (stat?.exists && stat.fingerprint) {
        cachedRemoteVault = buildCachedRemoteEntry(
          config.location,
          stat.fingerprint,
          payload,
        );
      } else {
        cachedRemoteVault = null;
      }
    } catch {
      cachedRemoteVault = null;
    }
  }
  return payload;
}

/**
 * Inspeciona uma pasta candidata antes de vinculá-la para saber se já contém
 * um `sarue-vault.json` válido de outro dispositivo.
 */
export async function inspectVaultDirectory(
  vaultStorage: IVaultStoragePort,
  location: string,
): Promise<VaultInspectionResult> {
  const remote = await readVaultPayload(vaultStorage, location);
  if (!remote) {
    return {
      hasExistingData: false,
      existingCategories: [],
      updatedAt: null,
      appVersion: null,
    };
  }

  const existingCategories = BACKUP_CATEGORY_ORDER.filter(
    (category) => remote.data[category] !== undefined,
  );

  return {
    hasExistingData: existingCategories.length > 0,
    existingCategories,
    updatedAt: remote.exportedAt,
    appVersion: remote.appVersion,
  };
}

/**
 * Vincula uma pasta local como Vault do Saruê e realiza a sincronização inicial
 * gravando/lendo o arquivo único `sarue-vault.json`.
 */
export async function linkVaultDirectory(
  picked: { location: string; displayName: string },
  strategy: VaultFirstLinkStrategy,
  deps: VaultSyncDeps,
  options?: { syncSettings?: boolean },
): Promise<{ config: VaultConfig; result: VaultSyncResult }> {
  cachedRemoteVault = null;
  const validation = await deps.vaultStorage.validateDirectory(picked.location);
  if (!validation.valid) {
    throw new Error(
      validation.reason ?? 'A pasta selecionada não pode ser usada como Vault.',
    );
  }

  const nowIso = new Date().toISOString();
  const config: VaultConfig = {
    location: picked.location,
    displayName: picked.displayName,
    platform: detectVaultPlatform(),
    syncSettings: options?.syncSettings ?? true,
    deviceId: generateDeviceId(),
    connectedAt: nowIso,
  };

  const localPayload = await collectUserBackup({
    repos: deps.repos,
    appVersion: deps.appVersion,
  });
  const localData: UserBackupData = {
    ...localPayload.data,
    settings: filterPortableBackupSettings(localPayload.data.settings),
  };

  const remote = await readVaultPayload(deps.vaultStorage, config.location);

  const pulledCategories: BackupCategoryKey[] = [];
  const pushedCategories: BackupCategoryKey[] = [];
  const mergedCategories: BackupCategoryKey[] = [];
  const skippedCategories: BackupCategoryKey[] = [];
  const nextHashes: Partial<Record<BackupCategoryKey, string>> = {};
  const nextVaultData: UserBackupData = {};
  const nextCategoryUpdatedAt: Partial<Record<BackupCategoryKey, string>> = {
    ...(remote?.categoryUpdatedAt ?? {}),
  };
  const dataToApply: UserBackupData = {};
  const categoriesToApply: BackupCategoryKey[] = [];

  for (const category of BACKUP_CATEGORY_ORDER) {
    if (category === 'settings' && !config.syncSettings) {
      if (remote?.data.settings !== undefined) {
        nextVaultData.settings = remote.data.settings;
      }
      skippedCategories.push(category);
      continue;
    }

    const hasRemoteCategory = Boolean(remote && remote.data[category] !== undefined);
    const remoteVal = remote?.data[category];
    const remoteTs =
      remote?.categoryUpdatedAt?.[category] ?? remote?.exportedAt ?? nowIso;

    if (strategy === 'use-local' || !hasRemoteCategory) {
      const normalizedLocal = normalizeCategoryValue(
        category,
        localData[category],
      );
      (nextVaultData as Record<string, unknown>)[category] = normalizedLocal;
      nextCategoryUpdatedAt[category] = nowIso;
      nextHashes[category] = computeCanonicalHash(normalizedLocal);
      pushedCategories.push(category);
      continue;
    }

    if (strategy === 'use-vault') {
      const normalizedRemote = normalizeCategoryValue(category, remoteVal);
      (nextVaultData as Record<string, unknown>)[category] = normalizedRemote;
      (dataToApply as Record<string, unknown>)[category] = normalizedRemote;
      categoriesToApply.push(category);
      nextHashes[category] = computeCanonicalHash(normalizedRemote);
      pulledCategories.push(category);
      continue;
    }

    // strategy === 'merge'
    const mergedValue = mergeCategoryConflict(
      category,
      localData[category],
      remoteVal,
      remoteTs,
      nowIso,
    );
    const normalizedMerged = normalizeCategoryValue(category, mergedValue);
    (nextVaultData as Record<string, unknown>)[category] = normalizedMerged;
    (dataToApply as Record<string, unknown>)[category] = normalizedMerged;
    categoriesToApply.push(category);
    nextCategoryUpdatedAt[category] = nowIso;
    nextHashes[category] = computeCanonicalHash(normalizedMerged);
    mergedCategories.push(category);
  }

  let appliedSettings: UserBackupSettings | undefined;
  if (categoriesToApply.length > 0) {
    isApplyingRemoteData = true;
    try {
      const parsed = buildParsedBackupForApply(
        dataToApply,
        deps.appVersion,
        nowIso,
      );
      const applied = await applyUserBackup(
        parsed,
        { mode: 'replace', categories: categoriesToApply },
        { repos: deps.repos },
      );
      appliedSettings = applied.appliedSettings;
    } finally {
      isApplyingRemoteData = false;
    }
  }

  if (strategy !== 'use-vault' || !remote) {
    await writeVaultPayload(
      deps.vaultStorage,
      config,
      nextVaultData,
      nextCategoryUpdatedAt,
      deps.appVersion,
      nowIso,
    );
  }

  saveVaultConfig(config);
  saveVaultSyncState({
    lastSyncedAt: nowIso,
    lastSyncedHashes: nextHashes,
    lastError: undefined,
  });

  emitRemoteApplied(categoriesToApply, appliedSettings);

  return {
    config,
    result: {
      pulledCategories,
      pushedCategories,
      mergedCategories,
      skippedCategories,
      syncedAt: nowIso,
    },
  };
}

/**
 * Executa um ciclo completo de sincronização 3-way (pull / push / merge) com o
 * arquivo único `sarue-vault.json`.
 */
export async function syncVault(
  deps: VaultSyncDeps,
): Promise<VaultSyncResult | null> {
  if (activeSyncPromise) {
    return activeSyncPromise;
  }

  const run = async (): Promise<VaultSyncResult | null> => {
    const config = getVaultConfig();
    if (!config) return null;

    const prevState = getVaultSyncState();
    let remote: VaultFilePayload | null = null;
    let cachedRemote: CachedRemoteVaultEntry | null = null;

    const stat = deps.vaultStorage.statFile
      ? await deps.vaultStorage.statFile(config.location, VAULT_FILENAME)
      : null;

    if (stat) {
      if (!stat.dirExists) {
        const reason = 'A pasta do Vault não existe mais neste caminho.';
        cachedRemoteVault = null;
        saveVaultSyncState({ ...prevState, lastError: reason });
        throw new Error(reason);
      }
      if (stat.exists) {
        if (
          stat.fingerprint &&
          cachedRemoteVault &&
          cachedRemoteVault.location === config.location &&
          cachedRemoteVault.fingerprint === stat.fingerprint
        ) {
          cachedRemote = cachedRemoteVault;
          remote = cachedRemote.payload;
        } else {
          remote = await readVaultPayload(deps.vaultStorage, config.location);
          if (remote && stat.fingerprint) {
            cachedRemote = buildCachedRemoteEntry(
              config.location,
              stat.fingerprint,
              remote,
            );
            cachedRemoteVault = cachedRemote;
          } else {
            cachedRemoteVault = null;
          }
        }
      } else {
        cachedRemoteVault = null;
      }
    } else {
      const validation = await deps.vaultStorage.validateDirectory(config.location);
      if (!validation.valid) {
        const reason =
          validation.reason ?? 'A pasta do Vault não está acessível.';
        cachedRemoteVault = null;
        saveVaultSyncState({ ...prevState, lastError: reason });
        throw new Error(reason);
      }
      remote = await readVaultPayload(deps.vaultStorage, config.location);
    }

    const nowIso = new Date().toISOString();
    const localPayload = await collectUserBackup({
      repos: deps.repos,
      appVersion: deps.appVersion,
    });
    const localData: UserBackupData = {
      ...localPayload.data,
      settings: filterPortableBackupSettings(localPayload.data.settings),
    };

    const pulledCategories: BackupCategoryKey[] = [];
    const pushedCategories: BackupCategoryKey[] = [];
    const mergedCategories: BackupCategoryKey[] = [];
    const skippedCategories: BackupCategoryKey[] = [];
    const nextHashes: Partial<Record<BackupCategoryKey, string>> = {
      ...prevState.lastSyncedHashes,
    };
    const nextVaultData: UserBackupData = {};
    const nextCategoryUpdatedAt: Partial<Record<BackupCategoryKey, string>> = {
      ...(remote?.categoryUpdatedAt ?? {}),
    };
    const dataToApply: UserBackupData = {};
    const categoriesToApply: BackupCategoryKey[] = [];
    let shouldWriteVault = !remote;

    for (const category of BACKUP_CATEGORY_ORDER) {
      if (category === 'settings' && !config.syncSettings) {
        if (remote?.data.settings !== undefined) {
          nextVaultData.settings = remote.data.settings;
        }
        skippedCategories.push(category);
        continue;
      }

      const normalizedLocal = normalizeCategoryValue(
        category,
        localData[category],
      );
      const localHash = computeCanonicalHash(normalizedLocal);
      const baseHash = prevState.lastSyncedHashes[category];

      const hasRemoteCategory = Boolean(
        remote && remote.data[category] !== undefined,
      );
      const remoteVal = remote?.data[category];
      const normalizedRemote = hasRemoteCategory
        ? cachedRemote && category in cachedRemote.normalized
          ? cachedRemote.normalized[category]
          : normalizeCategoryValue(category, remoteVal)
        : null;
      const remoteHash = hasRemoteCategory
        ? cachedRemote?.hashes[category] ?? computeCanonicalHash(normalizedRemote)
        : null;
      const remoteTs =
        remote?.categoryUpdatedAt?.[category] ??
        remote?.exportedAt ??
        new Date(0).toISOString();

      // Caso 1: categoria ainda não existe no arquivo remoto → Push
      if (!hasRemoteCategory || remoteHash === null) {
        (nextVaultData as Record<string, unknown>)[category] = normalizedLocal;
        nextCategoryUpdatedAt[category] = nowIso;
        nextHashes[category] = localHash;
        pushedCategories.push(category);
        shouldWriteVault = true;
        continue;
      }

      // Caso 2: já idênticos → No-op
      if (localHash === remoteHash) {
        (nextVaultData as Record<string, unknown>)[category] = normalizedRemote;
        nextHashes[category] = localHash;
        skippedCategories.push(category);
        continue;
      }

      // Caso 3: apenas o remoto mudou desde o último sync → Pull (propaga deleções!)
      if (baseHash && localHash === baseHash && remoteHash !== baseHash) {
        (nextVaultData as Record<string, unknown>)[category] = normalizedRemote;
        (dataToApply as Record<string, unknown>)[category] = normalizedRemote;
        categoriesToApply.push(category);
        nextHashes[category] = remoteHash;
        pulledCategories.push(category);
        continue;
      }

      // Caso 4: apenas o local mudou desde o último sync → Push
      if (baseHash && remoteHash === baseHash && localHash !== baseHash) {
        (nextVaultData as Record<string, unknown>)[category] = normalizedLocal;
        nextCategoryUpdatedAt[category] = nowIso;
        nextHashes[category] = localHash;
        pushedCategories.push(category);
        shouldWriteVault = true;
        continue;
      }

      // Caso 5: ambos mudaram (ou sem baseHash) → Merge inteligente
      const mergedValue = mergeCategoryConflict(
        category,
        localData[category],
        remoteVal,
        remoteTs,
        prevState.lastSyncedAt ?? nowIso,
      );
      const normalizedMerged = normalizeCategoryValue(category, mergedValue);
      const mergedHash = computeCanonicalHash(normalizedMerged);

      (nextVaultData as Record<string, unknown>)[category] = normalizedMerged;
      if (mergedHash !== localHash) {
        (dataToApply as Record<string, unknown>)[category] = normalizedMerged;
        categoriesToApply.push(category);
      }
      if (mergedHash !== remoteHash) {
        nextCategoryUpdatedAt[category] = nowIso;
        shouldWriteVault = true;
      }
      nextHashes[category] = mergedHash;
      mergedCategories.push(category);
    }

    let appliedSettings: UserBackupSettings | undefined;
    if (categoriesToApply.length > 0) {
      isApplyingRemoteData = true;
      try {
        const parsed = buildParsedBackupForApply(
          dataToApply,
          deps.appVersion,
          nowIso,
        );
        const applied = await applyUserBackup(
          parsed,
          { mode: 'replace', categories: categoriesToApply },
          { repos: deps.repos },
        );
        appliedSettings = applied.appliedSettings;
      } finally {
        isApplyingRemoteData = false;
      }
    }

    if (shouldWriteVault) {
      try {
        await writeVaultPayload(
          deps.vaultStorage,
          config,
          nextVaultData,
          nextCategoryUpdatedAt,
          deps.appVersion,
          nowIso,
        );
      } catch (err) {
        const reason =
          err instanceof Error ? err.message : 'Falha ao gravar arquivo no Vault.';
        saveVaultSyncState({ ...prevState, lastError: reason });
        throw err;
      }
    }

    const hasChanges =
      pulledCategories.length > 0 ||
      pushedCategories.length > 0 ||
      mergedCategories.length > 0 ||
      shouldWriteVault;
    if (hasChanges || prevState.lastError || !prevState.lastSyncedAt) {
      saveVaultSyncState({
        lastSyncedAt: nowIso,
        lastSyncedHashes: nextHashes,
        lastError: undefined,
      });
    }

    emitRemoteApplied(categoriesToApply, appliedSettings);

    return {
      pulledCategories,
      pushedCategories,
      mergedCategories,
      skippedCategories,
      syncedAt: nowIso,
    };
  };

  activeSyncPromise = run().finally(() => {
    activeSyncPromise = null;
  });

  return activeSyncPromise;
}
