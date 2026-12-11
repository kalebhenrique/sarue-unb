import type {
  GoogleCalendarConnectionState,
  GoogleCalendarEventMapping,
} from "../entities/google-calendar-sync";
import type { UnifiedCalendarEvent } from "../entities/user-calendar-event";

export interface GoogleCalendarDisconnectOptions {
  deleteRemoteCalendar?: boolean;
}

export interface UpsertGoogleCalendarEventResult {
  googleEventId: string;
}

export interface RemoteGoogleCalendarEvent {
  googleEventId: string;
  sarueEventId: string | null;
}

export interface IGoogleCalendarRepository {
  getConnectionState(): Promise<GoogleCalendarConnectionState>;
  connect(): Promise<GoogleCalendarConnectionState>;
  disconnect(options?: GoogleCalendarDisconnectOptions): Promise<void>;
  ensureCalendar(): Promise<string>;
  updateLastSyncMetadata(meta: {
    lastSyncedAt?: string;
    lastError?: string | null;
  }): Promise<void>;
  listMappings(): Promise<GoogleCalendarEventMapping[]>;
  listRemoteEvents(calendarId: string): Promise<RemoteGoogleCalendarEvent[]>;
  upsertEvent(
    calendarId: string,
    event: UnifiedCalendarEvent,
    existingGoogleEventId?: string,
  ): Promise<UpsertGoogleCalendarEventResult>;
  deleteEvent(calendarId: string, googleEventId: string): Promise<void>;
  saveMapping(mapping: GoogleCalendarEventMapping): Promise<void>;
  deleteMapping(localEventId: string): Promise<void>;
  clearMappings(): Promise<void>;
}
