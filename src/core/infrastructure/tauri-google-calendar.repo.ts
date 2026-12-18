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
import {
  formatCalendarEventDescription,
  formatCalendarEventSummary,
} from "../domain/utils/icalendar";
import {
  clearGoogleCalendarSyncMeta,
  getGoogleCalendarSyncMeta,
  saveGoogleCalendarSyncMeta,
} from "./google-calendar-sync-settings.service";
import { getDatabase } from "./sqlite-feed.repo";
import type { StrongholdCredentialsRepository } from "./stronghold-credentials.repo";

async function getCommands() {
  const { commands } = await import("./bindings");
  return commands;
}

const GOOGLE_VAULT_KEYS = [
  "google_cal_refresh_token",
  "google_cal_access_token",
  "google_cal_expires_at",
  "google_cal_calendar_id",
  "google_cal_calendar_name",
] as const;

interface GoogleTokensSnapshot {
  refreshToken: string | null;
  accessToken: string | null;
  expiresAt: string | null;
  calendarId: string | null;
  calendarName: string | null;
}

interface SqliteMappingRow {
  local_event_id: string;
  google_event_id: string;
  content_hash: string;
  updated_at: string;
}

export class TauriGoogleCalendarRepository implements IGoogleCalendarRepository {
  private tableInitialized = false;
  private tokenCache: GoogleTokensSnapshot | null = null;

  constructor(
    private readonly strongholdRepo: StrongholdCredentialsRepository,
  ) {}

  private async readTokens(bypassCache = false): Promise<GoogleTokensSnapshot> {
    if (!bypassCache && this.tokenCache) {
      return this.tokenCache;
    }
    const values =
      await this.strongholdRepo.readSecretValues(GOOGLE_VAULT_KEYS);
    const snapshot: GoogleTokensSnapshot = {
      refreshToken: values.google_cal_refresh_token ?? null,
      accessToken: values.google_cal_access_token ?? null,
      expiresAt: values.google_cal_expires_at ?? null,
      calendarId: values.google_cal_calendar_id ?? null,
      calendarName: values.google_cal_calendar_name ?? null,
    };
    this.tokenCache = snapshot;
    return snapshot;
  }

  private async ensureTable(): Promise<void> {
    if (this.tableInitialized) return;
    const db = await getDatabase();
    if (!db) return;
    await db.execute(
      `CREATE TABLE IF NOT EXISTS google_calendar_event_map (
        local_event_id TEXT PRIMARY KEY,
        google_event_id TEXT NOT NULL,
        content_hash TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
    );
    this.tableInitialized = true;
  }

  private isTokenExpiringSoon(expiresAt: string | null): boolean {
    if (!expiresAt) return true;
    const ms = Date.parse(expiresAt);
    if (Number.isNaN(ms)) return true;
    // Renova com 2 minutos de folga antes de expirar
    return ms - Date.now() < 120_000;
  }

  private async getValidAccessToken(forceRefresh = false): Promise<{
    accessToken: string;
    snapshot: GoogleTokensSnapshot;
  }> {
    const snapshot = await this.readTokens();
    if (!snapshot.refreshToken && !snapshot.accessToken) {
      throw new Error("Google Agenda não conectado.");
    }

    if (
      !forceRefresh &&
      snapshot.accessToken &&
      !this.isTokenExpiringSoon(snapshot.expiresAt)
    ) {
      return { accessToken: snapshot.accessToken, snapshot };
    }

    if (!snapshot.refreshToken) {
      throw new Error(
        "GOOGLE_TOKEN_REVOKED: Sessão expirada. Conecte o Google Agenda novamente.",
      );
    }

    const commands = await getCommands();
    const res = await commands.googleCalendarRefreshToken(
      snapshot.refreshToken,
    );
    if (res.status === "error") {
      if (res.error.includes("GOOGLE_TOKEN_REVOKED")) {
        this.tokenCache = null;
        await this.strongholdRepo.removeSecretValues(GOOGLE_VAULT_KEYS);
      }
      throw new Error(res.error);
    }

    const nextAccessToken = res.data.accessToken;
    const updated: GoogleTokensSnapshot = {
      ...snapshot,
      accessToken: nextAccessToken,
      refreshToken: res.data.refreshToken ?? snapshot.refreshToken,
      expiresAt: res.data.expiresAt,
    };

    await this.strongholdRepo.writeSecretValues({
      google_cal_access_token: nextAccessToken,
      google_cal_refresh_token: updated.refreshToken,
      google_cal_expires_at: updated.expiresAt,
    });
    this.tokenCache = updated;

    return { accessToken: nextAccessToken, snapshot: updated };
  }

  async getConnectionState(): Promise<GoogleCalendarConnectionState> {
    const tokens = await this.readTokens();
    const meta = getGoogleCalendarSyncMeta();
    const isConnected = Boolean(tokens.refreshToken || tokens.accessToken);
    if (!isConnected) {
      return { isConnected: false };
    }

    return {
      isConnected: true,
      calendarId: tokens.calendarId ?? undefined,
      calendarName: tokens.calendarName ?? "Saruê UnB",
      lastSyncedAt: meta.lastSyncedAt,
      lastError: meta.lastError ?? undefined,
    };
  }

  async connect(): Promise<GoogleCalendarConnectionState> {
    const commands = await getCommands();
    const oauthRes = await commands.googleCalendarOauthStart();
    if (oauthRes.status === "error") {
      throw new Error(oauthRes.error);
    }

    const existing = await this.readTokens();
    const accessToken = oauthRes.data.accessToken;
    const refreshToken = oauthRes.data.refreshToken ?? existing.refreshToken;

    const calRes = await commands.googleCalendarEnsureCalendar(
      accessToken,
      existing.calendarId,
    );
    if (calRes.status === "error") {
      throw new Error(calRes.error);
    }

    await this.strongholdRepo.writeSecretValues({
      google_cal_access_token: accessToken,
      google_cal_refresh_token: refreshToken,
      google_cal_expires_at: oauthRes.data.expiresAt,
      google_cal_calendar_id: calRes.data.calendarId,
      google_cal_calendar_name: calRes.data.summary,
    });
    this.tokenCache = {
      accessToken,
      refreshToken,
      expiresAt: oauthRes.data.expiresAt,
      calendarId: calRes.data.calendarId,
      calendarName: calRes.data.summary,
    };

    saveGoogleCalendarSyncMeta({ lastError: null });

    return {
      isConnected: true,
      calendarId: calRes.data.calendarId,
      calendarName: calRes.data.summary,
      lastSyncedAt: getGoogleCalendarSyncMeta().lastSyncedAt,
    };
  }

  async disconnect(options?: GoogleCalendarDisconnectOptions): Promise<void> {
    const commands = await getCommands();
    const tokens = await this.readTokens();

    if (options?.deleteRemoteCalendar && tokens.calendarId) {
      try {
        const { accessToken } = await this.getValidAccessToken();
        await commands.googleCalendarDeleteCalendar(
          accessToken,
          tokens.calendarId,
        );
      } catch {
        // segue com a desconexão local mesmo se o dispositivo estiver offline
      }
    }

    const tokenToRevoke = tokens.refreshToken ?? tokens.accessToken;
    if (tokenToRevoke) {
      await commands.googleCalendarRevokeToken(tokenToRevoke).catch(() => {});
    }

    this.tokenCache = null;
    await this.strongholdRepo.removeSecretValues(GOOGLE_VAULT_KEYS);
    await this.clearMappings();
    clearGoogleCalendarSyncMeta();
  }

  async ensureCalendar(): Promise<string> {
    const commands = await getCommands();
    const { accessToken, snapshot } = await this.getValidAccessToken();
    const res = await commands.googleCalendarEnsureCalendar(
      accessToken,
      snapshot.calendarId,
    );
    if (res.status === "error") {
      if (res.error.includes("GOOGLE_UNAUTHORIZED")) {
        const refreshed = await this.getValidAccessToken(true);
        const retry = await commands.googleCalendarEnsureCalendar(
          refreshed.accessToken,
          refreshed.snapshot.calendarId,
        );
        if (retry.status === "error") throw new Error(retry.error);
        await this.strongholdRepo.writeSecretValues({
          google_cal_calendar_id: retry.data.calendarId,
          google_cal_calendar_name: retry.data.summary,
        });
        this.tokenCache = {
          ...refreshed.snapshot,
          calendarId: retry.data.calendarId,
          calendarName: retry.data.summary,
        };
        return retry.data.calendarId;
      }
      throw new Error(res.error);
    }

    if (res.data.calendarId !== snapshot.calendarId) {
      await this.strongholdRepo.writeSecretValues({
        google_cal_calendar_id: res.data.calendarId,
        google_cal_calendar_name: res.data.summary,
      });
      this.tokenCache = {
        ...snapshot,
        calendarId: res.data.calendarId,
        calendarName: res.data.summary,
      };
    }
    return res.data.calendarId;
  }

  async updateLastSyncMetadata(meta: {
    lastSyncedAt?: string;
    lastError?: string | null;
  }): Promise<void> {
    saveGoogleCalendarSyncMeta(meta);
  }

  async listMappings(): Promise<GoogleCalendarEventMapping[]> {
    await this.ensureTable();
    const db = await getDatabase();
    if (!db) return [];
    const rows = await db.select<SqliteMappingRow[]>(
      "SELECT local_event_id, google_event_id, content_hash, updated_at FROM google_calendar_event_map",
    );
    return rows.map((r) => ({
      localEventId: r.local_event_id,
      googleEventId: r.google_event_id,
      contentHash: r.content_hash,
      updatedAt: r.updated_at,
    }));
  }

  async listRemoteEvents(
    calendarId: string,
  ): Promise<RemoteGoogleCalendarEvent[]> {
    const commands = await getCommands();
    const { accessToken } = await this.getValidAccessToken();
    const res = await commands.googleCalendarListEvents(
      accessToken,
      calendarId,
    );
    if (res.status === "error") {
      if (res.error.includes("GOOGLE_UNAUTHORIZED")) {
        const refreshed = await this.getValidAccessToken(true);
        const retry = await commands.googleCalendarListEvents(
          refreshed.accessToken,
          calendarId,
        );
        if (retry.status === "error") throw new Error(retry.error);
        return retry.data;
      }
      throw new Error(res.error);
    }
    return res.data;
  }

  async upsertEvent(
    calendarId: string,
    event: UnifiedCalendarEvent,
    existingGoogleEventId?: string,
  ): Promise<UpsertGoogleCalendarEventResult> {
    const commands = await getCommands();
    const { accessToken } = await this.getValidAccessToken();
    const payload = {
      localEventId: event.id,
      summary: formatCalendarEventSummary(event),
      description: formatCalendarEventDescription(event),
      location: event.location ?? null,
      date: event.date,
      endDate: event.endDate ?? null,
      startTime: event.startTime ?? null,
      endTime: event.endTime ?? null,
      allDay: event.allDay,
    };

    const res = await commands.googleCalendarUpsertEvent(
      accessToken,
      calendarId,
      payload,
      existingGoogleEventId ?? null,
    );
    if (res.status === "error") {
      if (res.error.includes("GOOGLE_UNAUTHORIZED")) {
        const refreshed = await this.getValidAccessToken(true);
        const retry = await commands.googleCalendarUpsertEvent(
          refreshed.accessToken,
          calendarId,
          payload,
          existingGoogleEventId ?? null,
        );
        if (retry.status === "error") throw new Error(retry.error);
        return { googleEventId: retry.data.googleEventId };
      }
      throw new Error(res.error);
    }

    return { googleEventId: res.data.googleEventId };
  }

  async deleteEvent(calendarId: string, googleEventId: string): Promise<void> {
    const commands = await getCommands();
    const { accessToken } = await this.getValidAccessToken();
    const res = await commands.googleCalendarDeleteEvent(
      accessToken,
      calendarId,
      googleEventId,
    );
    if (res.status === "error") {
      if (res.error.includes("GOOGLE_UNAUTHORIZED")) {
        const refreshed = await this.getValidAccessToken(true);
        const retry = await commands.googleCalendarDeleteEvent(
          refreshed.accessToken,
          calendarId,
          googleEventId,
        );
        if (retry.status === "error") throw new Error(retry.error);
        return;
      }
      throw new Error(res.error);
    }
  }

  async saveMapping(mapping: GoogleCalendarEventMapping): Promise<void> {
    await this.ensureTable();
    const db = await getDatabase();
    if (!db) return;
    await db.execute(
      `INSERT INTO google_calendar_event_map (local_event_id, google_event_id, content_hash, updated_at)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT(local_event_id) DO UPDATE SET
         google_event_id = excluded.google_event_id,
         content_hash = excluded.content_hash,
         updated_at = excluded.updated_at`,
      [
        mapping.localEventId,
        mapping.googleEventId,
        mapping.contentHash,
        mapping.updatedAt,
      ],
    );
  }

  async deleteMapping(localEventId: string): Promise<void> {
    await this.ensureTable();
    const db = await getDatabase();
    if (!db) return;
    await db.execute(
      "DELETE FROM google_calendar_event_map WHERE local_event_id = $1",
      [localEventId],
    );
  }

  async clearMappings(): Promise<void> {
    await this.ensureTable();
    const db = await getDatabase();
    if (!db) return;
    await db.execute("DELETE FROM google_calendar_event_map");
  }
}
