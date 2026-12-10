import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  clearAllInstitutionalEvaluationData,
  clearCachedQuestionnaire,
  fetchSigaaInstitutionalEvaluations,
  fetchSigaaInstitutionalQuestionnaire,
  getAvailableEvaluations,
  getEvaluationDaysLeft,
  incrementAppOpenCount,
  isDemoModeActive,
  isEvaluationsCacheFresh,
  readCachedEvaluations,
  readCachedQuestionnaire,
  readEvaluationReminderState,
  shouldShowEvaluationReminderModal,
  writeCachedEvaluations,
  writeCachedQuestionnaire,
  writeEvaluationReminderState,
  type InstitutionalEvaluation,
} from '@/core';
import { useContainer } from './ContainerContext';
import { subscribeToSyncComplete } from './SyncContext';
import { NAVIGATE_EVENT } from '@/lib/utils';

interface InstitutionalEvaluationContextValue {
  evaluations: InstitutionalEvaluation[];
  pendingEvaluations: InstitutionalEvaluation[];
  primaryPending: InstitutionalEvaluation | null;
  activeEvaluationId: number | null;
  isLoading: boolean;
  appOpenCount: number;
  shouldShowReminderModal: boolean;
  refresh: (force?: boolean) => Promise<void>;
  openEvaluation: (sigaaId: number) => void;
  dismissReminder: (sigaaId: number) => void;
  markAnswered: (sigaaId: number) => void;
}

const InstitutionalEvaluationContext =
  createContext<InstitutionalEvaluationContextValue | null>(null);

export const InstitutionalEvaluationProvider: React.FC<{
  children: React.ReactNode;
}> = ({ children }) => {
  const { useCases } = useContainer();
  const [evaluations, setEvaluations] = useState<InstitutionalEvaluation[]>(
    () => readCachedEvaluations()?.items ?? [],
  );
  const [activeEvaluationId, setActiveEvaluationId] = useState<number | null>(
    null,
  );
  const [isLoading, setIsLoading] = useState(false);
  const [hasCheckedRemoteThisSession, setHasCheckedRemoteThisSession] =
    useState(false);
  const [reminderVersion, setReminderVersion] = useState(0);
  const [sessionDismissedIds, setSessionDismissedIds] = useState<Set<number>>(
    () => new Set(),
  );
  const appOpenCountRef = useRef<number | null>(null);
  if (appOpenCountRef.current === null) {
    appOpenCountRef.current = incrementAppOpenCount();
  }
  const appOpenCount = appOpenCountRef.current;

  const mountedRef = useRef(true);
  const prefetchedIdsRef = useRef<Set<number>>(new Set());

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const prefetchQuestionnaire = useCallback(
    async (sigaaId: number, matricula: string, senha: string) => {
      if (prefetchedIdsRef.current.has(sigaaId)) return;
      prefetchedIdsRef.current.add(sigaaId);
      try {
        const questionnaire = await fetchSigaaInstitutionalQuestionnaire(
          matricula,
          senha,
          sigaaId,
        );
        writeCachedQuestionnaire(questionnaire);
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        if (msg.startsWith('ALREADY_ANSWERED:') && mountedRef.current) {
          clearCachedQuestionnaire(sigaaId);
          setEvaluations((prev) => {
            const next = prev.map((item) =>
              item.sigaaId === sigaaId ? { ...item, answered: true } : item,
            );
            writeCachedEvaluations(next, matricula);
            return next;
          });
        } else {
          // Permite tentar novamente em outro momento se falhou por rede
          prefetchedIdsRef.current.delete(sigaaId);
        }
      }
    },
    [],
  );

  const refresh = useCallback(
    async (force = false) => {
      if (isDemoModeActive()) {
        if (mountedRef.current) {
          setEvaluations([]);
          setActiveEvaluationId(null);
          setHasCheckedRemoteThisSession(true);
        }
        return;
      }

      const sigaa = await useCases.getCredentials.getSigaa();
      if (!sigaa?.matricula || !sigaa?.senha) {
        clearAllInstitutionalEvaluationData(false);
        prefetchedIdsRef.current.clear();
        if (mountedRef.current) {
          setEvaluations([]);
          setActiveEvaluationId(null);
          setHasCheckedRemoteThisSession(true);
        }
        return;
      }

      const rawCache = readCachedEvaluations();
      const cacheMatchesOwner = rawCache?.owner === sigaa.matricula;
      if (rawCache && !cacheMatchesOwner) {
        clearAllInstitutionalEvaluationData(false);
        prefetchedIdsRef.current.clear();
        if (mountedRef.current) {
          setEvaluations([]);
          setActiveEvaluationId(null);
        }
      }
      const cache = cacheMatchesOwner ? rawCache : null;
      const cachedPending = cache ? getAvailableEvaluations(cache.items) : [];
      // Se há avaliação pendente no cache, revalida no SIGAA mesmo dentro do TTL de 4h
      // para detectar imediatamente caso o aluno tenha respondido pelo site do SIGAA.
      const shouldSkipNetwork =
        !force && isEvaluationsCacheFresh(cache) && cachedPending.length === 0;

      if (shouldSkipNetwork) {
        if (mountedRef.current && cache) {
          setEvaluations(cache.items);
          setHasCheckedRemoteThisSession(true);
        }
        return;
      }

      setIsLoading(true);
      try {
        const fetched = await fetchSigaaInstitutionalEvaluations(
          sigaa.matricula,
          sigaa.senha,
        );
        if (!mountedRef.current) return;
        setEvaluations(fetched);
        writeCachedEvaluations(fetched, sigaa.matricula);

        // Pré-carrega o questionário da avaliação pendente em segundo plano
        // para abertura instantânea da tela.
        const firstOpen = getAvailableEvaluations(fetched)[0];
        if (firstOpen && !readCachedQuestionnaire(firstOpen.sigaaId)) {
          void prefetchQuestionnaire(
            firstOpen.sigaaId,
            sigaa.matricula,
            sigaa.senha,
          );
        }
      } catch (err) {
        console.warn('[InstitutionalEvaluation] Falha ao consultar avaliações:', err);
      } finally {
        if (mountedRef.current) {
          setIsLoading(false);
          setHasCheckedRemoteThisSession(true);
        }
      }
    },
    [prefetchQuestionnaire, useCases.getCredentials],
  );

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void refresh(false);
    });
    const unsubSync = subscribeToSyncComplete(() => {
      void refresh(true);
    });
    return () => {
      active = false;
      unsubSync();
    };
  }, [refresh]);

  const pendingEvaluations = useMemo(
    () => getAvailableEvaluations(evaluations),
    [evaluations],
  );

  const primaryPending = pendingEvaluations[0] ?? null;

  const shouldShowReminderModal = useMemo(() => {
    void reminderVersion;
    // Aguarda a checagem de boot terminar antes de exibir a modal para evitar
    // mostrar lembrete de uma avaliação já respondida no site do SIGAA.
    if (!hasCheckedRemoteThisSession) return false;
    if (!primaryPending) return false;
    if (sessionDismissedIds.has(primaryPending.sigaaId)) return false;
    const reminderState = readEvaluationReminderState(primaryPending.sigaaId);
    return shouldShowEvaluationReminderModal({
      evaluation: primaryPending,
      appOpenCount,
      reminderState,
    });
  }, [
    hasCheckedRemoteThisSession,
    primaryPending,
    appOpenCount,
    reminderVersion,
    sessionDismissedIds,
  ]);

  const dismissReminder = useCallback(
    (sigaaId: number) => {
      const target = evaluations.find((e) => e.sigaaId === sigaaId);
      const prev = readEvaluationReminderState(sigaaId);
      const daysLeft = target
        ? getEvaluationDaysLeft(target.responseEndsOn)
        : -1;
      writeEvaluationReminderState(sigaaId, {
        dismissed: true,
        lastDayDismissed: prev.lastDayDismissed || daysLeft === 0,
      });
      setSessionDismissedIds((curr) => new Set(curr).add(sigaaId));
      setReminderVersion((v) => v + 1);
    },
    [evaluations],
  );

  const markAnswered = useCallback((sigaaId: number) => {
    clearCachedQuestionnaire(sigaaId);
    const owner = readCachedEvaluations()?.owner;
    setEvaluations((prev) => {
      const next = prev.map((item) =>
        item.sigaaId === sigaaId ? { ...item, answered: true } : item,
      );
      writeCachedEvaluations(next, owner);
      return next;
    });
  }, []);

  const openEvaluation = useCallback((sigaaId: number) => {
    setActiveEvaluationId(sigaaId);
    setSessionDismissedIds((curr) => new Set(curr).add(sigaaId));
    window.dispatchEvent(
      new CustomEvent(NAVIGATE_EVENT, {
        detail: { tab: 'institutional-evaluation' },
      }),
    );
  }, []);

  const value = useMemo<InstitutionalEvaluationContextValue>(
    () => ({
      evaluations,
      pendingEvaluations,
      primaryPending,
      activeEvaluationId: activeEvaluationId ?? primaryPending?.sigaaId ?? null,
      isLoading,
      appOpenCount,
      shouldShowReminderModal,
      refresh,
      openEvaluation,
      dismissReminder,
      markAnswered,
    }),
    [
      evaluations,
      pendingEvaluations,
      primaryPending,
      activeEvaluationId,
      isLoading,
      appOpenCount,
      shouldShowReminderModal,
      refresh,
      openEvaluation,
      dismissReminder,
      markAnswered,
    ],
  );

  return (
    <InstitutionalEvaluationContext.Provider value={value}>
      {children}
    </InstitutionalEvaluationContext.Provider>
  );
};

export function useInstitutionalEvaluation(): InstitutionalEvaluationContextValue {
  const ctx = useContext(InstitutionalEvaluationContext);
  if (!ctx) {
    throw new Error(
      'useInstitutionalEvaluation deve ser utilizado dentro de InstitutionalEvaluationProvider',
    );
  }
  return ctx;
}
