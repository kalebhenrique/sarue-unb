import {
  DEFAULT_GOOGLE_CALENDAR_SYNC_PREFS,
  type GoogleCalendarSyncPreferences,
} from '../domain/entities/google-calendar-sync';
import { STORAGE_KEYS } from '@/lib/storage-keys';
import { getDatabase } from './sqlite-feed.repo';

export interface GoogleCalendarSyncMeta {
  lastSyncedAt?: string;
  lastError?: string | null;
}

const PREFS_SQLITE_KEY = 'google_calendar_sync_prefs';
const META_SQLITE_KEY = 'google_calendar_sync_meta';

function persistSettingInSqlite(key: string, value: string | null): void {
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
      // ignora erro de persistência secundária no SQLite
    }
  })();
}

export async function hydrateGoogleCalendarSettingsFromDb(): Promise<void> {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const db = await getDatabase();
    if (!db) return;
    const rows = await db.select<Array<{ key: string; value: string }>>(
      'SELECT key, value FROM app_settings WHERE key IN ($1, $2);',
      [PREFS_SQLITE_KEY, META_SQLITE_KEY],
    );
    for (const row of rows ?? []) {
      if (!row?.value) continue;
      if (
        row.key === PREFS_SQLITE_KEY &&
        !window.localStorage.getItem(STORAGE_KEYS.GOOGLE_CALENDAR_SYNC_PREFS)
      ) {
        window.localStorage.setItem(STORAGE_KEYS.GOOGLE_CALENDAR_SYNC_PREFS, row.value);
      } else if (
        row.key === META_SQLITE_KEY &&
        !window.localStorage.getItem(STORAGE_KEYS.GOOGLE_CALENDAR_SYNC_META)
      ) {
        window.localStorage.setItem(STORAGE_KEYS.GOOGLE_CALENDAR_SYNC_META, row.value);
      }
    }
  } catch {
    // ignora falha ao hidratar do SQLite
  }
}

export function getGoogleCalendarSyncPrefs(): GoogleCalendarSyncPreferences {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { ...DEFAULT_GOOGLE_CALENDAR_SYNC_PREFS };
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEYS.GOOGLE_CALENDAR_SYNC_PREFS);
    if (!raw) return { ...DEFAULT_GOOGLE_CALENDAR_SYNC_PREFS };
    const parsed = JSON.parse(raw) as Partial<GoogleCalendarSyncPreferences>;
    return {
      autoSync: parsed.autoSync ?? DEFAULT_GOOGLE_CALENDAR_SYNC_PREFS.autoSync,
      includeFeedTasks:
        parsed.includeFeedTasks ?? DEFAULT_GOOGLE_CALENDAR_SYNC_PREFS.includeFeedTasks,
      includeManual: parsed.includeManual ?? DEFAULT_GOOGLE_CALENDAR_SYNC_PREFS.includeManual,
      includeAcademic:
        parsed.includeAcademic ?? DEFAULT_GOOGLE_CALENDAR_SYNC_PREFS.includeAcademic,
      includeCompletedTasks:
        parsed.includeCompletedTasks ?? DEFAULT_GOOGLE_CALENDAR_SYNC_PREFS.includeCompletedTasks,
    };
  } catch {
    return { ...DEFAULT_GOOGLE_CALENDAR_SYNC_PREFS };
  }
}

export function saveGoogleCalendarSyncPrefs(
  prefs: GoogleCalendarSyncPreferences,
): GoogleCalendarSyncPreferences {
  const serialized = JSON.stringify(prefs);
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(
        STORAGE_KEYS.GOOGLE_CALENDAR_SYNC_PREFS,
        serialized,
      );
    } catch {
      // ignora erro de quota
    }
  }
  persistSettingInSqlite(PREFS_SQLITE_KEY, serialized);
  return prefs;
}

export function getGoogleCalendarSyncMeta(): GoogleCalendarSyncMeta {
  if (typeof window === 'undefined' || !window.localStorage) {
    return {};
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEYS.GOOGLE_CALENDAR_SYNC_META);
    if (!raw) return {};
    return JSON.parse(raw) as GoogleCalendarSyncMeta;
  } catch {
    return {};
  }
}

export function saveGoogleCalendarSyncMeta(meta: GoogleCalendarSyncMeta): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  const current = getGoogleCalendarSyncMeta();
  const merged: GoogleCalendarSyncMeta = {
    lastSyncedAt: meta.lastSyncedAt !== undefined ? meta.lastSyncedAt : current.lastSyncedAt,
    lastError: meta.lastError !== undefined ? meta.lastError : current.lastError,
  };
  const serialized = JSON.stringify(merged);
  try {
    window.localStorage.setItem(STORAGE_KEYS.GOOGLE_CALENDAR_SYNC_META, serialized);
  } catch {
    // ignora erro de quota
  }
  persistSettingInSqlite(META_SQLITE_KEY, serialized);
}

export function clearGoogleCalendarSyncMeta(): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.removeItem(STORAGE_KEYS.GOOGLE_CALENDAR_SYNC_META);
  } catch {
    // ignora erro de quota
  }
  persistSettingInSqlite(META_SQLITE_KEY, null);
}
