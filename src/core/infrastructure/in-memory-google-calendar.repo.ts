import type {
  GoogleCalendarConnectionState,
  GoogleCalendarEventMapping,
} from "../domain/entities/google-calendar-sync";
import type { UnifiedCalendarEvent } from "../domain/entities/user-calendar-event";
import type {
  GoogleCalendarDisconnectOptions,
  IGoogleCalendarRepository,
  RemoteGoogleCalendarEvent,
  UpsertGoogleCalendarEventResult,
} from "../domain/interfaces/google-calendar-repo.interface";

export class InMemoryGoogleCalendarRepository implements IGoogleCalendarRepository {
  private connection: GoogleCalendarConnectionState = { isConnected: false };
  private mappings = new Map<string, GoogleCalendarEventMapping>();
  private remoteEvents = new Map<string, UnifiedCalendarEvent>();
  private nextEventSeq = 1;
  private calendarSeq = 1;

  // Hooks úteis para testes unitários
  public upsertCalls = 0;
  public deleteCalls = 0;
  public simulateCalendarDeletedOnce = false;

  async getConnectionState(): Promise<GoogleCalendarConnectionState> {
    return { ...this.connection };
  }

  async connect(): Promise<GoogleCalendarConnectionState> {
    const calendarId =
      this.connection.calendarId ?? `sarue-cal-${this.calendarSeq++}`;
    this.connection = {
      isConnected: true,
      calendarId,
      calendarName: "Saruê UnB",
      lastSyncedAt: this.connection.lastSyncedAt,
      lastError: undefined,
    };
    return { ...this.connection };
  }

  async disconnect(options?: GoogleCalendarDisconnectOptions): Promise<void> {
    if (options?.deleteRemoteCalendar) {
      this.remoteEvents.clear();
    }
    this.mappings.clear();
    this.connection = { isConnected: false };
  }

  async ensureCalendar(): Promise<string> {
    if (!this.connection.isConnected) {
      throw new Error("Google Agenda não conectado.");
    }
    if (!this.connection.calendarId) {
      this.connection.calendarId = `sarue-cal-${this.calendarSeq++}`;
      this.connection.calendarName = "Saruê UnB";
      this.remoteEvents.clear();
    }
    return this.connection.calendarId;
  }

  async updateLastSyncMetadata(meta: {
    lastSyncedAt?: string;
    lastError?: string | null;
  }): Promise<void> {
    if (meta.lastSyncedAt !== undefined) {
      this.connection.lastSyncedAt = meta.lastSyncedAt;
    }
    if (meta.lastError !== undefined) {
      this.connection.lastError = meta.lastError ?? undefined;
    }
  }

  async listMappings(): Promise<GoogleCalendarEventMapping[]> {
    return Array.from(this.mappings.values()).map((m) => ({ ...m }));
  }

  async listRemoteEvents(
    calendarId: string,
  ): Promise<RemoteGoogleCalendarEvent[]> {
    if (
      !this.connection.isConnected ||
      this.connection.calendarId !== calendarId
    ) {
      return [];
    }
    return Array.from(this.remoteEvents.entries()).map(
      ([googleEventId, ev]) => ({
        googleEventId,
        sarueEventId: ev.id,
      }),
    );
  }

  async upsertEvent(
    _calendarId: string,
    event: UnifiedCalendarEvent,
    existingGoogleEventId?: string,
  ): Promise<UpsertGoogleCalendarEventResult> {
    if (this.simulateCalendarDeletedOnce) {
      this.simulateCalendarDeletedOnce = false;
      this.connection.calendarId = undefined;
      this.remoteEvents.clear();
      throw new Error("CALENDAR_NOT_FOUND: Agenda remota foi removida.");
    }

    this.upsertCalls++;
    const googleEventId =
      existingGoogleEventId ?? `gcal_evt_${this.nextEventSeq++}`;
    this.remoteEvents.set(googleEventId, { ...event });
    return { googleEventId };
  }

  async deleteEvent(_calendarId: string, googleEventId: string): Promise<void> {
    this.deleteCalls++;
    this.remoteEvents.delete(googleEventId);
  }

  async saveMapping(mapping: GoogleCalendarEventMapping): Promise<void> {
    this.mappings.set(mapping.localEventId, { ...mapping });
  }

  async deleteMapping(localEventId: string): Promise<void> {
    this.mappings.delete(localEventId);
  }

  async clearMappings(): Promise<void> {
    this.mappings.clear();
  }

  getRemoteEventCount(): number {
    return this.remoteEvents.size;
  }
}
