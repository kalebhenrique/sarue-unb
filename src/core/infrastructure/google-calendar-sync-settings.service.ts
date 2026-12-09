import {
  DEFAULT_GOOGLE_CALENDAR_SYNC_PREFS,
  type GoogleCalendarSyncPreferences,
} from '../domain/entities/google-calendar-sync';
import { STORAGE_KEYS } from '@/lib/storage-keys';

export interface GoogleCalendarSyncMeta {
  lastSyncedAt?: string;
  lastError?: string | null;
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
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(
        STORAGE_KEYS.GOOGLE_CALENDAR_SYNC_PREFS,
        JSON.stringify(prefs),
      );
    } catch {
      // ignora erro de quota
    }
  }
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
  try {
    const current = getGoogleCalendarSyncMeta();
    const merged: GoogleCalendarSyncMeta = {
      lastSyncedAt: meta.lastSyncedAt !== undefined ? meta.lastSyncedAt : current.lastSyncedAt,
      lastError: meta.lastError !== undefined ? meta.lastError : current.lastError,
    };
    window.localStorage.setItem(STORAGE_KEYS.GOOGLE_CALENDAR_SYNC_META, JSON.stringify(merged));
  } catch {
    // ignora erro de quota
  }
}

export function clearGoogleCalendarSyncMeta(): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.removeItem(STORAGE_KEYS.GOOGLE_CALENDAR_SYNC_META);
  } catch {
    // ignora erro de quota
  }
}
