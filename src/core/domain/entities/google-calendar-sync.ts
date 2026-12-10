import type { UnifiedCalendarEvent } from './user-calendar-event';

export interface CalendarExportFilter {
  includeFeedTasks: boolean;
  includeManual: boolean;
  includeAcademic: boolean;
  includeCompletedTasks: boolean;
}

export interface GoogleCalendarSyncPreferences extends CalendarExportFilter {
  autoSync: boolean;
}

export const DEFAULT_GOOGLE_CALENDAR_SYNC_PREFS: GoogleCalendarSyncPreferences = {
  autoSync: true,
  includeFeedTasks: true,
  includeManual: true,
  includeAcademic: true,
  includeCompletedTasks: true,
};

export interface GoogleCalendarConnectionState {
  isConnected: boolean;
  email?: string;
  calendarId?: string;
  calendarName?: string;
  lastSyncedAt?: string;
  lastError?: string;
}

export interface GoogleCalendarEventMapping {
  localEventId: string;
  googleEventId: string;
  contentHash: string;
  updatedAt: string;
}

export interface GoogleCalendarSyncSummary {
  created: number;
  updated: number;
  deleted: number;
  unchanged: number;
  syncedAt: string;
  calendarId: string;
}

/**
 * Filtra eventos unificados de acordo com as preferências de exportação/sincronização.
 */
export function filterEventsForExternalCalendar(
  events: UnifiedCalendarEvent[],
  filter: CalendarExportFilter,
): UnifiedCalendarEvent[] {
  return events.filter((evt) => {
    if (evt.type === 'feed_task' && !filter.includeFeedTasks) return false;
    if (evt.type === 'manual' && !filter.includeManual) return false;
    if (evt.type === 'academic' && !filter.includeAcademic) return false;
    if (!filter.includeCompletedTasks && evt.isCompleted) return false;
    return /^\d{4}-\d{2}-\d{2}$/.test(evt.date);
  });
}

/**
 * Hash determinístico (FNV-1a 64-bit em hex) dos campos sincronizados com o Google Calendar.
 * Usado para evitar chamadas PATCH desnecessárias quando o evento não sofreu alteração.
 */
export function computeCalendarEventHash(event: UnifiedCalendarEvent): string {
  const canonical = JSON.stringify({
    title: event.title,
    description: event.description ?? '',
    date: event.date,
    endDate: event.endDate ?? '',
    startTime: event.startTime ?? '',
    endTime: event.endTime ?? '',
    allDay: event.allDay,
    location: event.location ?? '',
    courseCode: event.courseCode ?? '',
    courseName: event.courseName ?? '',
    categoryLabel: event.categoryLabel,
    externalUrl: event.externalUrl ?? '',
    isCompleted: Boolean(event.isCompleted),
  });

  // FNV-1a 32-bit duplo (duas sementes) para 64 bits de entropia sem dependências externas
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < canonical.length; i++) {
    const c = canonical.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c ^ (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }

  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}
