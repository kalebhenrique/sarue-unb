import { useSyncExternalStore } from "react";
import {
  check,
  type Update,
  type DownloadEvent,
} from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";
import { getVersion } from "@tauri-apps/api/app";
import { isMobileDevice } from "@/lib/platform";
import { humanizeError } from "@/lib/error-messages";

export type UpdaterStatus =
  | "idle"
  | "checking"
  | "available"
  | "up-to-date"
  | "downloading"
  | "ready-to-restart"
  | "error";

export interface UpdateInfo {
  version: string;
  currentVersion: string;
  date?: string;
  body?: string;
  apkDownloadUrl?: string;
  releasePageUrl?: string;
}

export interface DownloadProgress {
  downloaded: number;
  total: number;
  percent: number;
}

interface UpdaterStore {
  status: UpdaterStatus;
  updateInfo: UpdateInfo | null;
  progress: DownloadProgress | null;
  errorMessage: string | null;
  currentVersion: string;
  whatsNewVersion: string | null;
  isPlayStoreBuild: boolean;
  isFlatpakBuild: boolean;
}

const LAST_SEEN_VERSION_KEY = "sarue:last_seen_app_version";
const TARGET_STORE = import.meta.env.VITE_TARGET_STORE;
const IS_MICROSOFT_STORE_TARGET = TARGET_STORE === "microsoft";
const IS_PLAY_STORE_TARGET =
  TARGET_STORE === "playstore" || TARGET_STORE === "google";

let store: UpdaterStore = {
  status: "idle",
  updateInfo: null,
  progress: null,
  errorMessage: null,
  currentVersion: "0.8.2",
  whatsNewVersion: null,
  isPlayStoreBuild: IS_PLAY_STORE_TARGET,
  isFlatpakBuild: false,
};

let pendingUpdate: Update | null = null;
const listeners = new Set<() => void>();

function setStore(patch: Partial<UpdaterStore>) {
  store = { ...store, ...patch };
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): UpdaterStore {
  return store;
}

function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export function isStoreManagedBuild(
  isPlayStoreBuild: boolean,
  isFlatpakBuild = false,
): boolean {
  return (
    isPlayStoreBuild ||
    isFlatpakBuild ||
    IS_MICROSOFT_STORE_TARGET ||
    IS_PLAY_STORE_TARGET
  );
}

let versionLoading = false;
let versionLoaded = false;
let playStoreCheckLoaded = false;
let playStoreCheckPromise: Promise<boolean> | null = null;
let flatpakCheckLoaded = false;
let flatpakCheckPromise: Promise<boolean> | null = null;
let inFlightCheck: Promise<Update | null> | null = null;

export async function detectFlatpakInstall(): Promise<boolean> {
  if (isMobileDevice()) return false;
  if (flatpakCheckLoaded) return store.isFlatpakBuild;
  if (flatpakCheckPromise) return flatpakCheckPromise;

  if (isTauriRuntime()) {
    flatpakCheckPromise = (async () => {
      try {
        const { commands } = await import("../core/infrastructure/bindings");
        if (typeof commands.isFlatpakInstall === "function") {
          const isFlatpak = Boolean(await commands.isFlatpakInstall());
          flatpakCheckLoaded = true;
          setStore({ isFlatpakBuild: isFlatpak });
          return isFlatpak;
        }
      } catch {
      } finally {
        flatpakCheckPromise = null;
      }
      return store.isFlatpakBuild;
    })();
    return flatpakCheckPromise;
  }
  return store.isFlatpakBuild;
}

export async function detectPlayStoreInstall(): Promise<boolean> {
  if (IS_PLAY_STORE_TARGET) {
    if (!store.isPlayStoreBuild) {
      setStore({ isPlayStoreBuild: true });
    }
    return true;
  }

  if (!isMobileDevice()) return false;
  if (playStoreCheckLoaded) return store.isPlayStoreBuild;
  if (playStoreCheckPromise) return playStoreCheckPromise;

  if (isTauriRuntime()) {
    playStoreCheckPromise = (async () => {
      try {
        const { commands } = await import("../core/infrastructure/bindings");
        if (typeof commands.isPlayStoreInstall === "function") {
          const res = await commands.isPlayStoreInstall();
          playStoreCheckLoaded = true;
          const isPlay = res.status === "ok" && Boolean(res.data);
          setStore({ isPlayStoreBuild: isPlay });
          return isPlay;
        }
      } catch {
      } finally {
        playStoreCheckPromise = null;
      }
      return store.isPlayStoreBuild;
    })();
    return playStoreCheckPromise;
  }
  return store.isPlayStoreBuild;
}

export function evaluateWhatsNewVersion(
  installedVersion: string,
): string | null {
  try {
    if (typeof localStorage === "undefined") return null;
    const lastSeen = localStorage.getItem(LAST_SEEN_VERSION_KEY);
    if (lastSeen === null) {
      if (localStorage.length === 0) {
        localStorage.setItem(LAST_SEEN_VERSION_KEY, installedVersion);
        return null;
      }
      return installedVersion;
    }
    return lastSeen !== installedVersion ? installedVersion : null;
  } catch {
    return null;
  }
}

export function dismissWhatsNewNotification(): void {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(LAST_SEEN_VERSION_KEY, store.currentVersion);
    }
  } catch {}
  if (store.whatsNewVersion !== null) {
    setStore({ whatsNewVersion: null });
  }
}

export async function loadAppVersion(): Promise<string> {
  if (versionLoaded || versionLoading) return store.currentVersion;

  if (isTauriRuntime()) {
    versionLoading = true;
    try {
      const v = await getVersion();
      versionLoaded = true;
      setStore({
        currentVersion: v,
        whatsNewVersion: evaluateWhatsNewVersion(v),
      });
      return v;
    } catch (err) {
      console.warn("Não foi possível ler a versão do app:", err);
    } finally {
      versionLoading = false;
    }
  }
  return store.currentVersion;
}

if (isTauriRuntime()) {
  void loadAppVersion();
  void detectPlayStoreInstall();
  void detectFlatpakInstall();
}

export async function openApkDownload(): Promise<void> {
  const targetUrl =
    store.updateInfo?.apkDownloadUrl ||
    store.updateInfo?.releasePageUrl ||
    "https://github.com/kalebhenrique/sarue-unb/releases/latest";

  if (isTauriRuntime()) {
    try {
      const { commands } = await import("../core/infrastructure/bindings");
      await commands.openExternalUrl(targetUrl);
      return;
    } catch (err) {
      console.warn("Falha ao abrir link do APK via Tauri:", err);
    }
  }

  if (typeof window !== "undefined") {
    window.open(targetUrl, "_blank", "noopener,noreferrer");
  }
}

function finishNoUpdate(silent: boolean): void {
  const nextStatus = silent
    ? store.status === "available"
      ? "idle"
      : store.status
    : "up-to-date";
  setStore({
    status: nextStatus,
    updateInfo: null,
    errorMessage: null,
  });
}

function handleCheckError(err: unknown, silent: boolean, label: string): void {
  const msg = humanizeError(err, "Não foi possível verificar atualizações.");
  if (!silent) {
    console.error(`Falha ao verificar atualizações (${label}):`, err);
    setStore({ status: "error", errorMessage: msg });
  } else {
    console.warn(
      `[${label}] Verificação silenciosa em segundo plano falhou:`,
      err,
    );
  }
}

export async function checkForUpdates(silent = false): Promise<Update | null> {
  if (IS_MICROSOFT_STORE_TARGET || IS_PLAY_STORE_TARGET) {
    return null;
  }

  if (!isTauriRuntime()) {
    return null;
  }

  if (store.status === "downloading" || store.status === "ready-to-restart") {
    return pendingUpdate;
  }

  if (inFlightCheck) {
    return inFlightCheck;
  }

  const runCheck = async (): Promise<Update | null> => {
    // Fluxo Android (.apk): verifica se não é instalação da Play Store (.aab)
    if (isMobileDevice()) {
      const isPlayStore = await detectPlayStoreInstall();
      if (isPlayStore) {
        return null;
      }

      if (!silent) {
        setStore({ status: "checking", errorMessage: null });
      }

      try {
        const { commands } = await import("../core/infrastructure/bindings");
        if (typeof commands.checkApkReleaseUpdate !== "function") {
          return null;
        }
        const res = await commands.checkApkReleaseUpdate();
        if (res.status === "error") {
          throw new Error(res.error);
        }
        if (res.data) {
          setStore({
            status: "available",
            updateInfo: {
              version: res.data.version,
              currentVersion: res.data.currentVersion,
              date: res.data.date ?? undefined,
              body: res.data.body ?? undefined,
              apkDownloadUrl: res.data.apkDownloadUrl,
              releasePageUrl: res.data.releasePageUrl,
            },
            errorMessage: null,
          });
        } else {
          finishNoUpdate(silent);
        }
      } catch (err) {
        handleCheckError(err, silent, "Updater APK");
      }
      return null;
    }

    const isFlatpak = await detectFlatpakInstall();
    if (isFlatpak) {
      return null;
    }

    if (!silent) {
      setStore({ status: "checking", errorMessage: null });
    }

    try {
      const update = await check();
      if (update?.available) {
        pendingUpdate = update;
        setStore({
          status: "available",
          updateInfo: {
            version: update.version,
            currentVersion: update.currentVersion,
            date: update.date,
            body: update.body,
          },
          errorMessage: null,
        });
        return update;
      }
      pendingUpdate = null;
      finishNoUpdate(silent);
      return null;
    } catch (err) {
      handleCheckError(err, silent, "Updater");
      return null;
    }
  };

  inFlightCheck = runCheck().finally(() => {
    inFlightCheck = null;
  });
  return inFlightCheck;
}

export async function downloadUpdate(): Promise<void> {
  if (store.status === "downloading") return;
  const update = pendingUpdate;
  if (!update) {
    setStore({
      status: "error",
      errorMessage: "Nenhuma atualização pronta para download.",
    });
    return;
  }

  try {
    setStore({
      status: "downloading",
      errorMessage: null,
      progress: { downloaded: 0, total: 0, percent: 0 },
    });

    let downloadedBytes = 0;
    let totalBytes = 0;
    let lastPercent = -1;

    const handleProgress = (event: DownloadEvent) => {
      switch (event.event) {
        case "Started":
          totalBytes = event.data.contentLength ?? 0;
          lastPercent = -1;
          setStore({
            progress: { downloaded: 0, total: totalBytes, percent: 0 },
          });
          break;
        case "Progress": {
          downloadedBytes += event.data.chunkLength;
          const pct =
            totalBytes > 0
              ? Math.min(100, Math.round((downloadedBytes / totalBytes) * 100))
              : 0;
          if (pct !== lastPercent) {
            lastPercent = pct;
            setStore({
              progress: {
                downloaded: downloadedBytes,
                total: totalBytes,
                percent: pct,
              },
            });
          }
          break;
        }
        case "Finished":
          setStore({
            progress: {
              downloaded: totalBytes,
              total: totalBytes,
              percent: 100,
            },
          });
          break;
      }
    };

    await update.download(handleProgress);
    setStore({ status: "ready-to-restart" });
  } catch (err) {
    console.error("Falha no download da atualização:", err);
    const msg = humanizeError(err, "Não foi possível baixar a atualização.");
    setStore({ status: "error", errorMessage: msg });
  }
}

export const downloadAndInstall = downloadUpdate;

export async function relaunchApp(): Promise<void> {
  const update = pendingUpdate;
  try {
    if (isTauriRuntime()) {
      try {
        const { commands } = await import("../core/infrastructure/bindings");
        await commands.prepareForUpdate();
      } catch (err) {
        console.warn("Não foi possível sinalizar prepareForUpdate:", err);
      }
    }

    if (update && "install" in update && typeof update.install === "function") {
      await update.install();
    }

    await relaunch();
  } catch (err) {
    console.error("Falha ao reiniciar o aplicativo:", err);
    if (isTauriRuntime()) {
      try {
        const { commands } = await import("../core/infrastructure/bindings");
        await commands.cancelPrepareForUpdate();
      } catch (cancelErr) {
        console.warn(
          "Não foi possível restaurar estado via cancelPrepareForUpdate:",
          cancelErr,
        );
      }
    }
    const msg = humanizeError(err, "Não foi possível aplicar a atualização.");
    setStore({ status: "error", errorMessage: msg });
  }
}

function hasPendingUpdateSnapshot(s: UpdaterStore): boolean {
  return (
    !isStoreManagedBuild(s.isPlayStoreBuild, s.isFlatpakBuild) &&
    (s.status === "available" ||
      s.status === "downloading" ||
      s.status === "ready-to-restart" ||
      Boolean(s.updateInfo))
  );
}

export function useUpdateAvailable(): boolean {
  return useSyncExternalStore(subscribe, () => hasPendingUpdateSnapshot(store));
}

export function useAppVersion(): string {
  return useSyncExternalStore(subscribe, () => store.currentVersion);
}

export function useWhatsNewVersion(): string | null {
  return useSyncExternalStore(subscribe, () => store.whatsNewVersion);
}

export function useAppUpdater() {
  const state = useSyncExternalStore(subscribe, getSnapshot);
  const isStoreBuild = isStoreManagedBuild(
    state.isPlayStoreBuild,
    state.isFlatpakBuild,
  );

  return {
    ...state,
    isStoreBuild,
    isMicrosoftStoreBuild: IS_MICROSOFT_STORE_TARGET,
    hasUpdateAvailable: hasPendingUpdateSnapshot(state),
    isApkUpdaterSupported:
      isMobileDevice() && !state.isPlayStoreBuild && !IS_PLAY_STORE_TARGET,
    checkForUpdates,
    downloadUpdate,
    downloadAndInstall,
    relaunchApp,
    openApkDownload,
  };
}

/**
 * Utilitário interno para testes unitários resetarem ou injetarem estado do updater.
 */
export function __setUpdaterStoreForTesting(
  patch: Partial<UpdaterStore>,
  mockPendingUpdate?: Update | null,
) {
  if (mockPendingUpdate !== undefined) {
    pendingUpdate = mockPendingUpdate;
  }
  playStoreCheckLoaded = true;
  flatpakCheckLoaded = true;
  setStore(patch);
}

export function __getUpdaterStoreForTesting(): UpdaterStore {
  return store;
}
