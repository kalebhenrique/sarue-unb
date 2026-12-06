import { isMobileDevice } from '@/lib/platform';
import { STORAGE_KEYS } from '@/lib/storage-keys';
import type { AcademicCalendar } from '../domain/entities/academic-calendar';
import {
  getBrasiliaTodayIso,
  type RawRuDailyMenu,
  type RuCampus,
} from '../domain/utils/ru-menu-formatter';
import {
  RU_NOTIFICATION_ID_MAX,
  RU_NOTIFICATION_ID_MIN,
  findDueRuMealsForTimestamp,
  getRuNotificationId,
  planMobileRuSchedules,
  ruMealNotificationKey,
} from '../domain/utils/ru-menu-notification';
import {
  getNotificationSettings,
  loadNotifiedRuMealKeys,
  markRuMealNotified,
  saveNotificationSettings,
} from './notification-settings.service';
import {
  fetchAndCacheRuMenus,
  getSavedRuCampus,
  loadCachedRuMenus,
} from './ru-wallet.service';
import {
  ANDROID_NOTIFICATION_COLOR,
  ANDROID_NOTIFICATION_ICON,
  isOnboardingNotificationsBlocked,
} from './tauri-os-notifier';

const RU_NOTIFICATION_CHANNEL_ID = 'ru-menu';
const RU_STALE_FETCH_COOLDOWN_MS = 30 * 60 * 1000;

let channelInitialized = false;
let syncInProgress = false;
let pendingResyncOptions: SyncRuNotificationOptions | null = null;
let lastStaleFetchAttemptMs = 0;

function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

function readStoredScheduledIds(): number[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEYS.RU_SCHEDULED_NOTIF_IDS);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((id): id is number => typeof id === 'number')
      : [];
  } catch {
    return [];
  }
}

function writeStoredScheduledIds(ids: number[]): void {
  if (typeof window === 'undefined') return;
  try {
    if (ids.length === 0) {
      window.localStorage.removeItem(STORAGE_KEYS.RU_SCHEDULED_NOTIF_IDS);
    } else {
      window.localStorage.setItem(
        STORAGE_KEYS.RU_SCHEDULED_NOTIF_IDS,
        JSON.stringify(ids),
      );
    }
  } catch {}
}

function readScheduledMealFireTimes(): Record<string, string> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(
      STORAGE_KEYS.RU_SCHEDULED_MEAL_TIMES,
    );
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, string>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeScheduledMealFireTimes(map: Record<string, string>): void {
  if (typeof window === 'undefined') return;
  try {
    if (Object.keys(map).length === 0) {
      window.localStorage.removeItem(STORAGE_KEYS.RU_SCHEDULED_MEAL_TIMES);
    } else {
      window.localStorage.setItem(
        STORAGE_KEYS.RU_SCHEDULED_MEAL_TIMES,
        JSON.stringify(map),
      );
    }
  } catch {}
}

/**
 * Reconcilia refeições agendadas via `Schedule.at` no SO mobile cujo horário de disparo
 * já passou (ex.: agendado para 10:45 e o app foi aberto às 10:57), marcando-as como
 * já notificadas para evitar um segundo disparo imediato duplicado.
 */
export function reconcileFiredMobileRuSchedules(now: Date = new Date()): void {
  const scheduled = readScheduledMealFireTimes();
  const entries = Object.entries(scheduled);
  if (entries.length === 0) return;

  const nowMs = now.getTime();
  const remaining: Record<string, string> = {};
  let changed = false;

  for (const [dedupeKey, fireAtIso] of entries) {
    const fireMs = new Date(fireAtIso).getTime();
    if (!Number.isNaN(fireMs) && fireMs <= nowMs) {
      markRuMealNotified(dedupeKey);
      changed = true;
    } else if (!Number.isNaN(fireMs)) {
      remaining[dedupeKey] = fireAtIso;
    } else {
      changed = true;
    }
  }

  if (changed) {
    writeScheduledMealFireTimes(remaining);
  }
}

async function ensureRuChannel(): Promise<void> {
  if (channelInitialized || !isTauriRuntime() || !isMobileDevice()) return;
  try {
    const { createChannel, Importance, Visibility } = await import(
      '@tauri-apps/plugin-notification'
    );
    await createChannel({
      id: RU_NOTIFICATION_CHANNEL_ID,
      name: 'Cardápio do RU',
      description: 'Avisos com as refeições do Restaurante Universitário da UnB',
      importance: Importance.Default,
      visibility: Visibility.Public,
      vibration: true,
    });
    channelInitialized = true;
  } catch {
    // Canal pode não ser suportado no iOS/desktop — ignora com segurança.
  }
}

async function cancelPendingMobileRuNotifications(): Promise<void> {
  if (!isTauriRuntime() || !isMobileDevice()) {
    writeStoredScheduledIds([]);
    return;
  }

  try {
    const { cancel, pending } = await import('@tauri-apps/plugin-notification');
    const idsToCancel = new Set<number>(readStoredScheduledIds());
    try {
      const pendingList = await pending();
      for (const item of pendingList) {
        if (
          item.id >= RU_NOTIFICATION_ID_MIN &&
          item.id <= RU_NOTIFICATION_ID_MAX
        ) {
          idsToCancel.add(item.id);
        }
      }
    } catch {}

    if (idsToCancel.size > 0) {
      await cancel(Array.from(idsToCancel));
    }
  } catch (err) {
    console.warn(
      '[ru-notification] Falha ao cancelar notificações pendentes do RU:',
      err,
    );
  } finally {
    writeStoredScheduledIds([]);
  }
}

async function notifyDueRuMealsNow(
  menus: readonly RawRuDailyMenu[],
  campus: RuCampus,
): Promise<void> {
  if (!isTauriRuntime() || isOnboardingNotificationsBlocked()) return;
  const settings = getNotificationSettings().ruMenu;
  if (!settings.enabled || settings.weekdays.length === 0) return;

  if (isMobileDevice()) {
    reconcileFiredMobileRuSchedules();
  }

  const due = findDueRuMealsForTimestamp(
    menus,
    settings,
    campus,
    loadNotifiedRuMealKeys(),
  );
  if (due.length === 0) return;

  try {
    const { isPermissionGranted, sendNotification } = await import(
      '@tauri-apps/plugin-notification'
    );
    if (!(await isPermissionGranted())) return;

    await ensureRuChannel();
    const isMobile = isMobileDevice();

    for (const item of due) {
      markRuMealNotified(item.dedupeKey);
      sendNotification({
        id: getRuNotificationId(item.dateIso, item.meal),
        title: item.payload.title,
        body: item.payload.body,
        ...(isMobile
          ? {
              channelId: RU_NOTIFICATION_CHANNEL_ID,
              icon: ANDROID_NOTIFICATION_ICON,
              iconColor: ANDROID_NOTIFICATION_COLOR,
              largeBody: item.payload.largeBody,
              autoCancel: true,
            }
          : {}),
      });
    }
  } catch (err) {
    console.warn('[ru-notification] Falha ao enviar notificação do RU:', err);
  }
}

export interface SyncRuNotificationOptions {
  campus?: RuCampus;
  fetchIfMissing?: boolean;
  requestPermission?: boolean;
}

/**
 * Sincroniza as notificações do cardápio do RU:
 * - Em mobile (Android/iOS), cancela agendamentos anteriores do RU e agenda via
 *   `Schedule.at(...)` todos os cardápios futuros em cache para os dias e
 *   refeições escolhidos pelo usuário.
 * - Também avalia se alguma refeição de hoje já entrou na janela de aviso.
 */
export async function syncRuMenuNotifications(
  options: SyncRuNotificationOptions = {},
): Promise<void> {
  if (isOnboardingNotificationsBlocked()) return;
  if (syncInProgress) {
    pendingResyncOptions = {
      campus: options.campus ?? pendingResyncOptions?.campus,
      fetchIfMissing:
        options.fetchIfMissing || pendingResyncOptions?.fetchIfMissing,
      requestPermission:
        options.requestPermission || pendingResyncOptions?.requestPermission,
    };
    return;
  }
  syncInProgress = true;

  try {
    let currentOptions: SyncRuNotificationOptions | null = options;

    while (currentOptions) {
      const opts = currentOptions;
      currentOptions = null;

      try {
        const settings = getNotificationSettings().ruMenu;
        const campus = opts.campus ?? getSavedRuCampus();

        if (isMobileDevice()) {
          reconcileFiredMobileRuSchedules();
        }

        await cancelPendingMobileRuNotifications();

        if (!settings.enabled || settings.weekdays.length === 0) {
          writeScheduledMealFireTimes({});
          continue;
        }

        if (!isTauriRuntime()) continue;

        const {
          isPermissionGranted,
          requestPermission,
          Schedule,
          sendNotification,
        } = await import('@tauri-apps/plugin-notification');

        let granted = await isPermissionGranted();
        if (!granted && opts.requestPermission) {
          granted = (await requestPermission()) === 'granted';
        }
        if (!granted) continue;

        let { menus } = await loadCachedRuMenus(campus);
        const todayIso = getBrasiliaTodayIso();
        const hasCurrentOrFuture = menus.some((m) => m.date >= todayIso);

        if (
          (menus.length === 0 || !hasCurrentOrFuture) &&
          opts.fetchIfMissing
        ) {
          try {
            const fresh = await fetchAndCacheRuMenus(campus);
            menus = fresh.menus;
          } catch {
            // Offline — prossegue com o que houver em cache.
          }
        }

        if (menus.length === 0) continue;

        // Dispara aviso da refeição atual se estivermos dentro da janela do dia
        await notifyDueRuMealsNow(menus, campus);

        // Em mobile, agenda no sistema operacional todas as futuras refeições em cache
        if (isMobileDevice()) {
          await ensureRuChannel();
          const planned = planMobileRuSchedules(menus, settings, campus);
          const scheduledIds: number[] = [];
          const scheduledTimes: Record<string, string> = {};

          if (planned.length > 0) {
            const batchPayload = planned.map((item) => {
              const normalizedFireAt = new Date(item.fireAt.getTime());
              normalizedFireAt.setMilliseconds(0);
              return {
                id: item.id,
                channelId: RU_NOTIFICATION_CHANNEL_ID,
                icon: ANDROID_NOTIFICATION_ICON,
                iconColor: ANDROID_NOTIFICATION_COLOR,
                title: item.payload.title,
                body: item.payload.body,
                largeBody: item.payload.largeBody,
                autoCancel: true,
                schedule: {
                  at: {
                    date: normalizedFireAt.toISOString(),
                    repeating: false,
                    allowWhileIdle: true,
                  },
                },
              };
            });

            let scheduledViaBatch = false;
            try {
              const { invoke } = await import('@tauri-apps/api/core');
              await invoke('plugin:notification|batch', {
                notifications: batchPayload,
              });
              scheduledViaBatch = true;
            } catch (batchErr) {
              console.warn(
                '[ru-notification] Falha no agendamento via batch, tentando fallback individual:',
                batchErr,
              );
            }

            if (scheduledViaBatch) {
              for (const item of planned) {
                scheduledIds.push(item.id);
                scheduledTimes[
                  ruMealNotificationKey(campus, item.dateIso, item.meal)
                ] = item.fireAt.toISOString();
              }
            } else {
              for (const item of planned) {
                try {
                  const normalizedFireAt = new Date(item.fireAt.getTime());
                  normalizedFireAt.setMilliseconds(0);
                  sendNotification({
                    id: item.id,
                    channelId: RU_NOTIFICATION_CHANNEL_ID,
                    icon: ANDROID_NOTIFICATION_ICON,
                    iconColor: ANDROID_NOTIFICATION_COLOR,
                    title: item.payload.title,
                    body: item.payload.body,
                    largeBody: item.payload.largeBody,
                    autoCancel: true,
                    schedule: Schedule.at(normalizedFireAt, false, true),
                  });
                  scheduledIds.push(item.id);
                  scheduledTimes[
                    ruMealNotificationKey(campus, item.dateIso, item.meal)
                  ] = normalizedFireAt.toISOString();
                } catch (sendErr) {
                  console.warn(
                    '[ru-notification] Falha ao agendar refeição individual:',
                    item.dateIso,
                    item.meal,
                    sendErr,
                  );
                }
              }
            }
          }

          writeStoredScheduledIds(scheduledIds);
          writeScheduledMealFireTimes(scheduledTimes);
        }
      } catch (err) {
        console.warn(
          '[ru-notification] Erro ao sincronizar notificações do cardápio:',
          err,
        );
      }

      if (pendingResyncOptions) {
        currentOptions = pendingResyncOptions;
        pendingResyncOptions = null;
      }
    }
  } finally {
    pendingResyncOptions = null;
    syncInProgress = false;
  }
}

/** Verifica rapidamente o cache local do campus atual (atualizando se expirado) e notifica refeição devida. */
export async function checkDueRuMenuNotification(): Promise<void> {
  if (!isTauriRuntime() || isOnboardingNotificationsBlocked()) return;
  const settings = getNotificationSettings().ruMenu;
  if (!settings.enabled || settings.weekdays.length === 0) return;
  const campus = getSavedRuCampus();
  let { menus } = await loadCachedRuMenus(campus);
  const todayIso = getBrasiliaTodayIso();
  const hasCurrentOrFuture = menus.some((m) => m.date >= todayIso);
  if (menus.length === 0 || !hasCurrentOrFuture) {
    const nowMs = Date.now();
    if (nowMs - lastStaleFetchAttemptMs >= RU_STALE_FETCH_COOLDOWN_MS) {
      lastStaleFetchAttemptMs = nowMs;
      try {
        const fresh = await fetchAndCacheRuMenus(campus);
        menus = fresh.menus;
      } catch {
        // Offline — segue com o que houver em cache (próxima tentativa após cooldown)
      }
    }
  }
  if (menus.length === 0) return;
  await notifyDueRuMealsNow(menus, campus);
}

export function getRuSemesterEndStorageKey(semester: string): string {
  return `sarue_ru_semester_end_disabled_${semester}`;
}

/**
 * Avalia se o período de aulas do semestre atual (`periodoAulas.fim`, com fallback para
 * `periodoLetivo.fim`) já encerrou. Caso tenha encerrado e os alertas do RU estejam ativos,
 * desativa-os uma única vez para o semestre (permitindo que o estudante reative manualmente
 * nas Configurações durante as férias) e envia uma notificação informativa.
 */
export async function checkAndDisableRuNotificationsOnSemesterEnd(
  calendar: AcademicCalendar | null,
  now: Date = new Date(),
): Promise<boolean> {
  if (!calendar || isOnboardingNotificationsBlocked()) return false;
  const endDateIso =
    calendar.periodoAulas?.fim || calendar.periodoLetivo?.fim || null;
  if (!endDateIso) return false;

  const todayIso = getBrasiliaTodayIso(now);
  if (todayIso <= endDateIso) return false;

  const flagKey = getRuSemesterEndStorageKey(calendar.semester);
  if (typeof window !== 'undefined') {
    try {
      if (window.localStorage.getItem(flagKey) === 'true') {
        return false;
      }
    } catch {}
  }

  const currentSettings = getNotificationSettings();
  if (!currentSettings.ruMenu.enabled) {
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(flagKey, 'true');
      } catch {}
    }
    return false;
  }

  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(flagKey, 'true');
    } catch {}
  }

  await saveNotificationSettings({
    ...currentSettings,
    ruMenu: {
      ...currentSettings.ruMenu,
      enabled: false,
    },
  });

  await cancelPendingMobileRuNotifications();
  writeScheduledMealFireTimes({});

  if (isTauriRuntime()) {
    try {
      const { isPermissionGranted, sendNotification } = await import(
        '@tauri-apps/plugin-notification'
      );
      if (await isPermissionGranted()) {
        await ensureRuChannel();
        const isMobile = isMobileDevice();
        const title = 'Período de aulas encerrado · Alertas do RU pausados';
        const body = `O período de aulas de ${calendar.semester} terminou e as notificações do cardápio do RU foram desativadas. Você pode reativá-las nas Configurações se continuar indo ao RU nas férias.`;
        sendNotification({
          title,
          body,
          ...(isMobile
            ? {
                channelId: RU_NOTIFICATION_CHANNEL_ID,
                icon: ANDROID_NOTIFICATION_ICON,
                iconColor: ANDROID_NOTIFICATION_COLOR,
                largeBody: body,
                autoCancel: true,
              }
            : {}),
        });
      }
    } catch (err) {
      console.warn(
        '[ru-notification] Falha ao notificar encerramento do período letivo:',
        err,
      );
    }
  }

  return true;
}
