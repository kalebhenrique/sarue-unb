import { useEffect, useRef } from 'react';
import { useContainer } from '@/context/ContainerContext';
import { resetGradeCache } from '@/hooks/useGrade';
import { resetMyCourseCache } from '@/hooks/useMyCourse';
import {
  getVaultConfig,
  hydrateVaultStateFromDb,
  isDemoModeActive,
  subscribeVaultDirty,
  subscribeVaultRemoteApplied,
  syncVault,
} from '@/core';
import pkg from '../../package.json';

const FOCUS_COOLDOWN_MS = 10_000;
const DIRTY_DEBOUNCE_MS = 3_000;
const PERIODIC_SYNC_MS = 60_000;

/**
 * Gerencia o ciclo de vida de sincronização automática com o Vault local:
 * - Executa pull/push silencioso ao abrir o app (fora do modo demo);
 * - Sincroniza ao recuperar o foco da janela / voltar do background (cooldown 10s);
 * - Faz push com debounce (3s) após alterações locais sinalizadas por `notifyVaultDirty`;
 * - Checagem leve a cada 60s enquanto a janela está visível para captar alterações
 *   externas (Syncthing/Drive/OneDrive/iCloud) e mutações locais sem acoplar cada tela.
 */
export function useVaultSync(enabled: boolean): void {
  const { repos } = useContainer();
  const lastRunRef = useRef<number>(0);

  useEffect(() => {
    const unsubscribeRemote = subscribeVaultRemoteApplied(({ categories }) => {
      if (categories.includes('curriculum')) {
        resetMyCourseCache();
      }
      if (categories.includes('savedGrades')) {
        resetGradeCache();
      }
    });

    return () => {
      unsubscribeRemote();
    };
  }, []);

  useEffect(() => {
    if (!enabled || isDemoModeActive()) return;
    if (!repos.vaultStorage.isSupported()) return;

    const runSync = async (force = false) => {
      if (isDemoModeActive()) return;
      if (!getVaultConfig()) return;

      const now = Date.now();
      if (!force && now - lastRunRef.current < FOCUS_COOLDOWN_MS) {
        return;
      }
      lastRunRef.current = now;

      try {
        await syncVault({
          repos,
          vaultStorage: repos.vaultStorage,
          appVersion: pkg.version,
        });
      } catch (err) {
        console.warn('[useVaultSync] Falha na sincronização automática:', err);
      }
    };

    let cancelled = false;
    void (async () => {
      await hydrateVaultStateFromDb();
      if (!cancelled) {
        await runSync(true);
      }
    })();

    // Debounce para mutações locais
    let dirtyTimer: number | null = null;
    const unsubscribeDirty = subscribeVaultDirty(() => {
      if (!getVaultConfig()) return;
      if (dirtyTimer !== null) {
        window.clearTimeout(dirtyTimer);
      }
      dirtyTimer = window.setTimeout(() => {
        dirtyTimer = null;
        void runSync(true);
      }, DIRTY_DEBOUNCE_MS);
    });

    const handleFocus = () => {
      void runSync(false);
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void runSync(false);
      }
    };

    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', handleVisibility);

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void runSync(false);
      }
    }, PERIODIC_SYNC_MS);

    return () => {
      cancelled = true;
      unsubscribeDirty();
      if (dirtyTimer !== null) {
        window.clearTimeout(dirtyTimer);
      }
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.clearInterval(intervalId);
    };
  }, [enabled, repos]);
}
