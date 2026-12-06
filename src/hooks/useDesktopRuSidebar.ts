import { useCallback, useSyncExternalStore } from 'react';
import { STORAGE_KEYS } from '@/lib/storage-keys';

const listeners = new Set<() => void>();

export function isRuHiddenInDesktopSidebar(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.HIDE_RU_DESKTOP_SIDEBAR);
    if (raw === null) return true;
    return raw === 'true';
  } catch {
    return true;
  }
}

export function setRuHiddenInDesktopSidebar(hidden: boolean): void {
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(STORAGE_KEYS.HIDE_RU_DESKTOP_SIDEBAR, String(hidden));
    } catch {}
  }
  listeners.forEach((fn) => fn());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useDesktopRuSidebar() {
  const isHidden = useSyncExternalStore(
    subscribe,
    isRuHiddenInDesktopSidebar,
    () => true,
  );

  const setHidden = useCallback((next: boolean) => {
    setRuHiddenInDesktopSidebar(next);
  }, []);

  return {
    isHidden,
    setHidden,
  };
}
