import {
  computeCalendarEventHash,
  filterEventsForExternalCalendar,
  type GoogleCalendarConnectionState,
  type GoogleCalendarEventMapping,
  type GoogleCalendarSyncPreferences,
  type GoogleCalendarSyncSummary,
} from "../domain/entities/google-calendar-sync";
import type {
  GoogleCalendarDisconnectOptions,
  IGoogleCalendarRepository,
} from "../domain/interfaces/google-calendar-repo.interface";
import type { GetUnifiedCalendarEventsUseCase } from "./get-unified-calendar-events.use-case";

const SYNC_CONCURRENCY = 4;
const RATE_LIMIT_MAX_ATTEMPTS = 4;
const RATE_LIMIT_BASE_DELAY_MS = 1000;

function isCalendarNotFoundError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes("CALENDAR_NOT_FOUND") || msg.includes("GOOGLE_CALENDAR_404")
  );
}

function isRateLimitError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  const isQuotaStatus = /HTTP (403|429|500|503)\b/.test(msg);
  const isQuotaBody =
    /rateLimitExceeded|userRateLimitExceeded|quotaExceeded|backendError/i.test(
      msg,
    );
  return isQuotaStatus && isQuotaBody;
}

async function withRateLimitRetry<T>(fn: () => Promise<T>): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < RATE_LIMIT_MAX_ATTEMPTS; attempt++) {
    if (attempt > 0) {
      const delay =
        RATE_LIMIT_BASE_DELAY_MS * 2 ** (attempt - 1) + Math.random() * 500;
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (!isRateLimitError(err)) throw err;
    }
  }
  throw lastErr;
}

async function runWithConcurrency<T>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<void>,
): Promise<void> {
  if (items.length === 0) return;
  let index = 0;
  const runners = Array.from(
    { length: Math.min(limit, items.length) },
    async () => {
      while (index < items.length) {
        const current = items[index++];
        await worker(current);
      }
    },
  );
  await Promise.all(runners);
}

export class SyncGoogleCalendarUseCase {
  private inFlightSync: Promise<GoogleCalendarSyncSummary | null> | null = null;

  constructor(
    private readonly googleCalendarRepo: IGoogleCalendarRepository,
    private readonly getUnifiedCalendarEvents: GetUnifiedCalendarEventsUseCase,
  ) {}

  async getStatus(): Promise<GoogleCalendarConnectionState> {
    return this.googleCalendarRepo.getConnectionState();
  }

  async connect(): Promise<GoogleCalendarConnectionState> {
    return this.googleCalendarRepo.connect();
  }

  async disconnect(options?: GoogleCalendarDisconnectOptions): Promise<void> {
    await this.googleCalendarRepo.disconnect(options);
  }

  async syncNow(
    prefs: GoogleCalendarSyncPreferences,
    now: Date = new Date(),
  ): Promise<GoogleCalendarSyncSummary | null> {
    if (this.inFlightSync) {
      return this.inFlightSync;
    }

    const promise = this.executeSync(prefs, now).finally(() => {
      this.inFlightSync = null;
    });
    this.inFlightSync = promise;
    return promise;
  }

  private async executeSync(
    prefs: GoogleCalendarSyncPreferences,
    now: Date,
  ): Promise<GoogleCalendarSyncSummary | null> {
    const status = await this.googleCalendarRepo.getConnectionState();
    if (!status.isConnected) {
      return null;
    }

    try {
      return await this.performDiffSync(prefs, now, true);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      await this.googleCalendarRepo.updateLastSyncMetadata({
        lastError: message,
      });
      throw err;
    }
  }

  private async performDiffSync(
    prefs: GoogleCalendarSyncPreferences,
    now: Date,
    allowCalendarRecovery: boolean,
  ): Promise<GoogleCalendarSyncSummary> {
    const calendarId = await this.googleCalendarRepo.ensureCalendar();

    const allEvents = await this.getUnifiedCalendarEvents.execute({
      includeAcademic: prefs.includeAcademic,
      includeManual: prefs.includeManual,
      includeFeedTasks: prefs.includeFeedTasks,
    });
    const desiredEvents = filterEventsForExternalCalendar(allEvents, prefs);
    const existingMappings = await this.googleCalendarRepo.listMappings();

    const mappingByLocalId = new Map<string, GoogleCalendarEventMapping>();
    for (const m of existingMappings) {
      mappingByLocalId.set(m.localEventId, m);
    }

    const desiredIds = new Set<string>();
    let created = 0;
    let updated = 0;
    let unchanged = 0;
    let deleted = 0;

    const nowIso = now.toISOString();

    type UpsertTask = {
      event: (typeof desiredEvents)[number];
      hash: string;
      existing?: GoogleCalendarEventMapping;
    };
    const upsertTasks: UpsertTask[] = [];

    for (const event of desiredEvents) {
      desiredIds.add(event.id);
      const hash = computeCalendarEventHash(event);
      const existing = mappingByLocalId.get(event.id);
      if (existing && existing.contentHash === hash) {
        unchanged++;
        continue;
      }
      upsertTasks.push({ event, hash, existing });
    }

    const deleteTasks = existingMappings.filter(
      (m) => !desiredIds.has(m.localEventId),
    );

    if (existingMappings.length === 0 && upsertTasks.length > 0) {
      try {
        const remoteEvents =
          await this.googleCalendarRepo.listRemoteEvents(calendarId);
        const adoptedByLocalId = new Map<string, string>();
        for (const remote of remoteEvents) {
          // Ignora eventos sem sarueEventId (criados manualmente) e duplicatas
          // de syncs anteriores: mantém o primeiro googleEventId visto.
          if (
            remote.sarueEventId &&
            !adoptedByLocalId.has(remote.sarueEventId)
          ) {
            adoptedByLocalId.set(remote.sarueEventId, remote.googleEventId);
          }
        }
        for (const task of upsertTasks) {
          const googleEventId = adoptedByLocalId.get(task.event.id);
          if (!googleEventId) continue;
          task.existing = {
            localEventId: task.event.id,
            googleEventId,
            contentHash: "",
            updatedAt: nowIso,
          };
          await this.googleCalendarRepo.saveMapping(task.existing);
        }
      } catch {
        // Falha ao inspecionar eventos remotos: segue o fluxo normal de criação.
      }
    }

    try {
      await runWithConcurrency(
        upsertTasks,
        SYNC_CONCURRENCY,
        async ({ event, hash, existing }) => {
          const result = await withRateLimitRetry(() =>
            this.googleCalendarRepo.upsertEvent(
              calendarId,
              event,
              existing?.googleEventId,
            ),
          );
          await this.googleCalendarRepo.saveMapping({
            localEventId: event.id,
            googleEventId: result.googleEventId,
            contentHash: hash,
            updatedAt: nowIso,
          });
          if (existing) {
            updated++;
          } else {
            created++;
          }
        },
      );

      await runWithConcurrency(
        deleteTasks,
        SYNC_CONCURRENCY,
        async (mapping) => {
          await withRateLimitRetry(() =>
            this.googleCalendarRepo.deleteEvent(
              calendarId,
              mapping.googleEventId,
            ),
          );
          await this.googleCalendarRepo.deleteMapping(mapping.localEventId);
          deleted++;
        },
      );
    } catch (err) {
      if (allowCalendarRecovery && isCalendarNotFoundError(err)) {
        // Agenda remota "Saruê UnB" foi apagada manualmente no Google Calendar:
        // limpa mapeamentos locais, recria a agenda e refaz o envio do zero.
        await this.googleCalendarRepo.clearMappings();
        return this.performDiffSync(prefs, now, false);
      }
      throw err;
    }

    await this.googleCalendarRepo.updateLastSyncMetadata({
      lastSyncedAt: nowIso,
      lastError: null,
    });

    return {
      created,
      updated,
      deleted,
      unchanged,
      syncedAt: nowIso,
      calendarId,
    };
  }
}
