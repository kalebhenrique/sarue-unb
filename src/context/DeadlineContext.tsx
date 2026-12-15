import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useContainer } from './ContainerContext';
import { subscribeToFeedUpdates } from '../hooks/useFeed';
import { subscribeToSyncComplete } from './SyncContext';
import type {
  CourseDocumentNotification,
  DeadlineEntry,
  Discipline,
} from '@/core';

interface DeadlineContextValue {
  entries: DeadlineEntry[];
  documentNotifications: CourseDocumentNotification[];
  badgeCount: number;
  disciplines: Discipline[];
  isLoading: boolean;
  hasLoadedOnce: boolean;
  refresh: () => Promise<void>;
  dismissDocumentNotification: (id: string) => Promise<void>;
}

const DeadlineContext = createContext<DeadlineContextValue | null>(null);

/**
 * Avalia prazos (abertura do app, pós-sync e mudanças no feed) e publica o
 * buffer curto de prazos para o sino e o painel. Sem processo em fundo:
 * a checagem vive nesses três gatilhos.
 */
export const DeadlineProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const { useCases, repos } = useContainer();
  const [entries, setEntries] = useState<DeadlineEntry[]>([]);
  const [documentNotifications, setDocumentNotifications] = useState<
    CourseDocumentNotification[]
  >([]);
  const [badgeCount, setBadgeCount] = useState<number>(0);
  const [disciplines, setDisciplines] = useState<Discipline[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [hasLoadedOnce, setHasLoadedOnce] = useState<boolean>(false);
  const hasLoadedOnceRef = useRef(false);
  const mountedRef = useRef(true);
  const requestIdRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const refresh = useCallback(async () => {
    const requestId = ++requestIdRef.current;
    try {
      const [result, disciplinesResult, docNotifications] = await Promise.all([
        useCases.evaluateDeadlines.execute(),
        useCases.getCourses.getDisciplines().catch(() => null),
        repos.feedRepo.getUnreadDocumentNotifications?.().catch(() => []) ??
          Promise.resolve([]),
      ]);
      if (!mountedRef.current || requestId !== requestIdRef.current) return;
      setEntries(result.entries);
      setDocumentNotifications(docNotifications);
      setBadgeCount(result.badgeCount + docNotifications.length);
      if (disciplinesResult) {
        setDisciplines(disciplinesResult.disciplines);
      }
    } catch (err) {
      console.error('Erro ao avaliar prazos:', err);
    } finally {
      if (mountedRef.current && requestId === requestIdRef.current) {
        hasLoadedOnceRef.current = true;
        setHasLoadedOnce(true);
        setIsLoading(false);
      }
    }
  }, [useCases, repos]);

  const dismissDocumentNotification = useCallback(
    async (id: string) => {
      setDocumentNotifications((prev) => {
        const next = prev.filter((item) => item.id !== id);
        setBadgeCount((count) => Math.max(0, count - (prev.length - next.length)));
        return next;
      });
      await repos.feedRepo.dismissDocumentNotification?.(id);
    },
    [repos],
  );

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void refresh();
    });

    const unsubscribeFeed = subscribeToFeedUpdates(() => {
      void refresh();
    });
    const unsubscribeSync = subscribeToSyncComplete(() => {
      void refresh();
    });

    return () => {
      active = false;
      unsubscribeFeed();
      unsubscribeSync();
    };
  }, [refresh]);

  const value = useMemo(
    () => ({
      entries,
      documentNotifications,
      badgeCount,
      disciplines,
      isLoading,
      hasLoadedOnce,
      refresh,
      dismissDocumentNotification,
    }),
    [
      entries,
      documentNotifications,
      badgeCount,
      disciplines,
      isLoading,
      hasLoadedOnce,
      refresh,
      dismissDocumentNotification,
    ],
  );

  return (
    <DeadlineContext.Provider value={value}>
      {children}
    </DeadlineContext.Provider>
  );
};

export function useDeadlines(): DeadlineContextValue {
  const context = useContext(DeadlineContext);
  if (!context) {
    throw new Error(
      'useDeadlines deve ser utilizado dentro de um DeadlineProvider',
    );
  }
  return context;
}
