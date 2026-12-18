import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useContainer } from "./ContainerContext";
import { subscribeToFeedUpdates } from "../hooks/useFeed";
import { subscribeToSyncComplete } from "./SyncContext";
import {
  evaluateAbsenceNotifications,
  getAbsenceCourseKey,
  getDisciplineAbsenceOverride,
  type AbsenceNotification,
  type CourseDocumentNotification,
  type DeadlineEntry,
  type Discipline,
} from "@/core";

const DISMISSED_ABSENCE_NOTIFICATIONS_KEY =
  "sarue:dismissed_absence_notifications";

function readDismissedAbsenceIds(): Set<string> {
  try {
    const raw = localStorage.getItem(DISMISSED_ABSENCE_NOTIFICATIONS_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return new Set(parsed.filter((v): v is string => typeof v === "string"));
    }
  } catch {}
  return new Set();
}

function persistDismissedAbsenceId(id: string): void {
  try {
    const current = readDismissedAbsenceIds();
    current.add(id);
    localStorage.setItem(
      DISMISSED_ABSENCE_NOTIFICATIONS_KEY,
      JSON.stringify(Array.from(current)),
    );
  } catch {}
}

/**
 * Reabilita as notificações de faltas de uma disciplina: remove os ids
 * dispensados (`absence:${courseKey}:{critical,exceeded}`) para que um aviso
 * dispensado durante um teste de ajuste manual não silencie para sempre o
 * aviso real, quando a situação de verdade chegar ao limite.
 */
function clearDismissedAbsenceIds(courseKey: string): boolean {
  try {
    const current = readDismissedAbsenceIds();
    const criticalId = `absence:${courseKey}:critical`;
    const exceededId = `absence:${courseKey}:exceeded`;
    const next = Array.from(current).filter(
      (id) => id !== criticalId && id !== exceededId,
    );
    if (next.length === current.size) return false;
    localStorage.setItem(
      DISMISSED_ABSENCE_NOTIFICATIONS_KEY,
      JSON.stringify(next),
    );
    return true;
  } catch {
    return false;
  }
}

interface DeadlineContextValue {
  entries: DeadlineEntry[];
  documentNotifications: CourseDocumentNotification[];
  absenceNotifications: AbsenceNotification[];
  badgeCount: number;
  disciplines: Discipline[];
  isLoading: boolean;
  hasLoadedOnce: boolean;
  refresh: () => Promise<void>;
  dismissDocumentNotification: (id: string) => Promise<void>;
  dismissAbsenceNotification: (id: string) => void;
  /**
   * Reabilita os avisos de faltas da disciplina (remove ids dispensados e
   * reavalia). Usada ao restaurar o valor oficial do SIGAA depois de um
   * ajuste manual de teste.
   */
  resetAbsenceNotifications: (discipline: Discipline) => void;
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
  const [absenceNotifications, setAbsenceNotifications] = useState<
    AbsenceNotification[]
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
      const nextDisciplines = disciplinesResult?.disciplines ?? [];
      const nextAbsenceNotifications = evaluateAbsenceNotifications(
        nextDisciplines,
        getDisciplineAbsenceOverride,
        readDismissedAbsenceIds(),
      );
      setEntries(result.entries);
      setDocumentNotifications(docNotifications);
      setAbsenceNotifications(nextAbsenceNotifications);
      setBadgeCount(
        result.badgeCount +
          docNotifications.length +
          nextAbsenceNotifications.length,
      );
      if (disciplinesResult) {
        setDisciplines(disciplinesResult.disciplines);
      }
    } catch (err) {
      console.error("Erro ao avaliar prazos:", err);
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
        setBadgeCount((count) =>
          Math.max(0, count - (prev.length - next.length)),
        );
        return next;
      });
      await repos.feedRepo.dismissDocumentNotification?.(id);
    },
    [repos],
  );

  const dismissAbsenceNotification = useCallback((id: string) => {
    persistDismissedAbsenceId(id);
    setAbsenceNotifications((prev) => {
      const next = prev.filter((item) => item.id !== id);
      const removed = prev.length - next.length;
      if (removed > 0) {
        setBadgeCount((count) => Math.max(0, count - removed));
      }
      return next;
    });
  }, []);

  /**
   * Restaurar o valor oficial do SIGAA também reabilita os avisos de faltas
   * da disciplina: um check dado durante o teste do ajuste manual não deve
   * silenciar para sempre a notificação da situação real.
   */
  const resetAbsenceNotifications = useCallback(
    (discipline: Discipline) => {
      clearDismissedAbsenceIds(getAbsenceCourseKey(discipline));
      // Reavalia imediatamente: se o valor oficial também estiver no limite,
      // o aviso volta a aparecer; badge é recalculado junto.
      void refresh();
    },
    [refresh],
  );

  useEffect(() => {
    let active = true;
    let refreshScheduled = false;
    const scheduleRefresh = () => {
      if (!active || refreshScheduled) return;
      refreshScheduled = true;
      void Promise.resolve().then(() => {
        refreshScheduled = false;
        if (active) void refresh();
      });
    };

    scheduleRefresh();

    const unsubscribeFeed = subscribeToFeedUpdates(scheduleRefresh);
    const unsubscribeSync = subscribeToSyncComplete(scheduleRefresh);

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
      absenceNotifications,
      badgeCount,
      disciplines,
      isLoading,
      hasLoadedOnce,
      refresh,
      dismissDocumentNotification,
      dismissAbsenceNotification,
      resetAbsenceNotifications,
    }),
    [
      entries,
      documentNotifications,
      absenceNotifications,
      badgeCount,
      disciplines,
      isLoading,
      hasLoadedOnce,
      refresh,
      dismissDocumentNotification,
      dismissAbsenceNotification,
      resetAbsenceNotifications,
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
      "useDeadlines deve ser utilizado dentro de um DeadlineProvider",
    );
  }
  return context;
}
