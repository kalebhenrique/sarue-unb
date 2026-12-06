import { useState, useEffect, useCallback, useRef } from 'react';
import {
  CAMPUS_STORAGE_KEY,
  getNotificationSettings,
  getSavedRuCampus,
  getBrasiliaTodayIso,
  loadCachedRuMenus,
  fetchAndCacheRuMenus,
  subscribeToRuWalletUpdates,
  syncRuMenuNotifications,
  type RuCampus,
  type RawRuDailyMenu,
} from '@/core';

const cachedRuSession = new Map<
  RuCampus,
  { menus: RawRuDailyMenu[]; lastUpdatedAt: string | null }
>();

export function useRuMenu() {
  const [campus, setCampusState] = useState<RuCampus>(() => getSavedRuCampus());
  const [menus, setMenus] = useState<RawRuDailyMenu[]>(
    () => cachedRuSession.get(campus)?.menus ?? [],
  );
  const [lastUpdatedAt, setLastUpdatedAt] = useState<string | null>(
    () => cachedRuSession.get(campus)?.lastUpdatedAt ?? null,
  );
  const [isLoading, setIsLoading] = useState<boolean>(
    () => !cachedRuSession.has(campus),
  );
  const [error, setError] = useState<string | null>(null);

  const setCampus = useCallback((next: RuCampus) => {
    setCampusState(next);
    try {
      window.localStorage.setItem(CAMPUS_STORAGE_KEY, next);
    } catch {}
    if (getNotificationSettings().ruMenu.enabled) {
      void syncRuMenuNotifications({ campus: next, fetchIfMissing: true });
    }
  }, []);

  const mountedRef = useRef(true);
  const requestIdRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadForCampus = useCallback(async (targetCampus: RuCampus) => {
    const requestId = ++requestIdRef.current;
    const isCurrent = () => mountedRef.current && requestId === requestIdRef.current;

    const cached = await loadCachedRuMenus(targetCampus);
    if (!isCurrent()) return;
    const todayIso = getBrasiliaTodayIso();
    const hasCurrentOrFutureMenu = cached.menus.some((m) => m.date >= todayIso);

    if (cached.menus.length > 0) {
      cachedRuSession.set(targetCampus, {
        menus: cached.menus,
        lastUpdatedAt: cached.lastUpdatedAt,
      });
      setMenus(cached.menus);
      setLastUpdatedAt(cached.lastUpdatedAt);
      setIsLoading(false);
      setError(null);
      if (!hasCurrentOrFutureMenu) {
        try {
          const fresh = await fetchAndCacheRuMenus(targetCampus);
          cachedRuSession.set(targetCampus, {
            menus: fresh.menus,
            lastUpdatedAt: fresh.updatedAt,
          });
          if (isCurrent()) {
            setMenus(fresh.menus);
            setLastUpdatedAt(fresh.updatedAt);
          }
          if (getNotificationSettings().ruMenu.enabled) {
            void syncRuMenuNotifications({ campus: targetCampus });
          }
        } catch {
          // Mantém o cache offline silenciosamente se estiver sem rede
        }
      }
      return;
    }

    setIsLoading(true);
    setError(null);
    try {
      const fresh = await fetchAndCacheRuMenus(targetCampus);
      cachedRuSession.set(targetCampus, {
        menus: fresh.menus,
        lastUpdatedAt: fresh.updatedAt,
      });
      if (!isCurrent()) return;
      setMenus(fresh.menus);
      setLastUpdatedAt(fresh.updatedAt);
      if (getNotificationSettings().ruMenu.enabled) {
        void syncRuMenuNotifications({ campus: targetCampus });
      }
    } catch (e) {
      if (!isCurrent()) return;
      const msg = e instanceof Error ? e.message : String(e);
      setError(msg || 'Cardápio indisponível offline. Sincronize quando estiver conectado.');
    } finally {
      if (isCurrent()) {
        setIsLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void loadForCampus(campus);
    });
    const unsubscribe = subscribeToRuWalletUpdates(() => {
      void loadCachedRuMenus(campus).then((cached) => {
        if (!active) return;
        if (cached.menus.length > 0) {
          setMenus(cached.menus);
          setLastUpdatedAt(cached.lastUpdatedAt);
          setError(null);
        }
      });
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [campus, loadForCampus]);

  return {
    campus,
    setCampus,
    menus,
    lastUpdatedAt,
    isLoading,
    error,
  };
}
