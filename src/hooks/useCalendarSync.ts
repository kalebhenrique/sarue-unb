import { useCallback, useEffect, useRef, useState } from 'react';
import { useContainer } from '@/context/ContainerContext';
import {
  deliverIcsFile,
  getGoogleCalendarSyncPrefs,
  hydrateGoogleCalendarSettingsFromDb,
  isGoogleCalendarOAuthConfigured,
  saveGoogleCalendarSyncPrefs,
  type CalendarExportFilter,
  type GoogleCalendarConnectionState,
  type GoogleCalendarSyncPreferences,
} from '@/core';
import { toast } from '@/components/ui';

type CalendarSyncListener = () => void;
const calendarSyncListeners = new Set<CalendarSyncListener>();

function subscribeCalendarSyncUpdates(listener: CalendarSyncListener): () => void {
  calendarSyncListeners.add(listener);
  return () => {
    calendarSyncListeners.delete(listener);
  };
}

function notifyCalendarSyncListeners(): void {
  calendarSyncListeners.forEach((fn) => fn());
}

export function useCalendarSync() {
  const { useCases } = useContainer();

  const [connectionState, setConnectionState] = useState<GoogleCalendarConnectionState>({
    isConnected: false,
  });
  const [isOAuthConfigured, setIsOAuthConfigured] = useState(true);
  const [prefs, setPrefs] = useState<GoogleCalendarSyncPreferences>(() =>
    getGoogleCalendarSyncPrefs(),
  );
  const [isConnecting, setIsConnecting] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isDisconnecting, setIsDisconnecting] = useState(false);
  const [isExportingIcs, setIsExportingIcs] = useState(false);

  const mountedRef = useRef(true);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
    };
  }, []);

  const refreshStatus = useCallback(async () => {
    try {
      await hydrateGoogleCalendarSettingsFromDb();
      const [status, configured] = await Promise.all([
        useCases.syncGoogleCalendar.getStatus(),
        isGoogleCalendarOAuthConfigured(),
      ]);
      if (!mountedRef.current) return;
      setPrefs(getGoogleCalendarSyncPrefs());
      setConnectionState(status);
      setIsOAuthConfigured(configured);
    } catch {
      // mantém estado atual em caso de erro silencioso
    }
  }, [useCases.syncGoogleCalendar]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void refreshStatus();
    });
    const unsubscribe = subscribeCalendarSyncUpdates(() => {
      if (!active) return;
      setPrefs(getGoogleCalendarSyncPrefs());
      void refreshStatus();
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [refreshStatus]);

  const updatePrefs = useCallback((patch: Partial<GoogleCalendarSyncPreferences>) => {
    setPrefs((prev) => {
      const next = saveGoogleCalendarSyncPrefs({ ...prev, ...patch });
      return next;
    });
    notifyCalendarSyncListeners();
  }, []);

  const syncGoogleNow = useCallback(
    async (options?: { silent?: boolean; overridePrefs?: GoogleCalendarSyncPreferences }) => {
      const effectivePrefs = options?.overridePrefs ?? getGoogleCalendarSyncPrefs();
      setIsSyncing(true);
      try {
        const summary = await useCases.syncGoogleCalendar.syncNow(effectivePrefs);
        if (!mountedRef.current) return summary;
        await refreshStatus();
        notifyCalendarSyncListeners();

        if (!options?.silent && summary) {
          const totalChanged = summary.created + summary.updated + summary.deleted;
          if (totalChanged === 0) {
            toast.add({
              title: 'Google Agenda atualizado',
              description: 'Todos os eventos já estavam sincronizados.',
              type: 'success',
            });
          } else {
            const parts: string[] = [];
            if (summary.created > 0) parts.push(`${summary.created} adicionado(s)`);
            if (summary.updated > 0) parts.push(`${summary.updated} atualizado(s)`);
            if (summary.deleted > 0) parts.push(`${summary.deleted} removido(s)`);
            toast.add({
              title: 'Google Agenda sincronizado',
              description: parts.join(', ') + '.',
              type: 'success',
            });
          }
        }
        return summary;
      } catch (err) {
        if (!mountedRef.current) return null;
        await refreshStatus();
        if (!options?.silent) {
          const message =
            err instanceof Error ? err.message : 'Não foi possível sincronizar com o Google Agenda.';
          toast.add({
            title: 'Erro ao sincronizar Google Agenda',
            description: message,
            type: 'error',
          });
        }
        return null;
      } finally {
        if (mountedRef.current) {
          setIsSyncing(false);
        }
      }
    },
    [refreshStatus, useCases.syncGoogleCalendar],
  );

  const connectGoogle = useCallback(async () => {
    setIsConnecting(true);
    try {
      const state = await useCases.syncGoogleCalendar.connect();
      if (!mountedRef.current) return;
      setConnectionState(state);
      notifyCalendarSyncListeners();

      toast.add({
        title: 'Google Agenda conectado',
        description: `Agenda "${state.calendarName ?? 'Saruê UnB'}" pronta. Sincronizando eventos...`,
        type: 'success',
      });

      await syncGoogleNow({ silent: false });
    } catch (err) {
      if (!mountedRef.current) return;
      const message =
        err instanceof Error ? err.message : 'Não foi possível conectar ao Google Agenda.';
      toast.add({
        title: 'Conexão não concluída',
        description: message,
        type: 'error',
      });
    } finally {
      if (mountedRef.current) {
        setIsConnecting(false);
      }
    }
  }, [syncGoogleNow, useCases.syncGoogleCalendar]);

  const disconnectGoogle = useCallback(
    async (deleteRemoteCalendar = false) => {
      setIsDisconnecting(true);
      try {
        await useCases.syncGoogleCalendar.disconnect({ deleteRemoteCalendar });
        if (!mountedRef.current) return;
        setConnectionState({ isConnected: false });
        notifyCalendarSyncListeners();
        toast.add({
          title: 'Google Agenda desconectado',
          description: deleteRemoteCalendar
            ? 'A conexão e a agenda "Saruê UnB" foram removidas.'
            : 'Seus tokens locais foram apagados com segurança.',
          type: 'success',
        });
      } catch (err) {
        if (!mountedRef.current) return;
        const message =
          err instanceof Error ? err.message : 'Não foi possível desconectar do Google Agenda.';
        toast.add({
          title: 'Erro ao desconectar',
          description: message,
          type: 'error',
        });
      } finally {
        if (mountedRef.current) {
          setIsDisconnecting(false);
        }
      }
    },
    [useCases.syncGoogleCalendar],
  );

  const triggerAutoSyncDebounced = useCallback(() => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }
    debounceTimerRef.current = setTimeout(() => {
      const currentPrefs = getGoogleCalendarSyncPrefs();
      if (!currentPrefs.autoSync) return;
      void useCases.syncGoogleCalendar
        .getStatus()
        .then((status) => {
          if (!status.isConnected) return;
          return syncGoogleNow({ silent: true, overridePrefs: currentPrefs });
        })
        .catch(() => {});
    }, 1500);
  }, [syncGoogleNow, useCases.syncGoogleCalendar]);

  const exportIcs = useCallback(
    async (filter?: CalendarExportFilter) => {
      const effectiveFilter: CalendarExportFilter = filter ?? prefs;
      setIsExportingIcs(true);
      try {
        const result = await useCases.exportCalendarIcs.execute(effectiveFilter);
        if (result.eventCount === 0) {
          toast.add({
            title: 'Nenhum evento selecionado',
            description: 'Marque ao menos uma fonte com eventos para exportar.',
            type: 'warning',
          });
          return;
        }

        const delivery = await deliverIcsFile(result.content, result.filename);
        if (!mountedRef.current || delivery.outcome === 'cancelled') return;

        toast.add({
          title: 'Arquivo .ics exportado',
          description: `${result.eventCount} evento(s) incluído(s) em ${result.filename}.`,
          type: 'success',
        });
      } catch (err) {
        if (!mountedRef.current) return;
        const message =
          err instanceof Error ? err.message : 'Não foi possível exportar o arquivo .ics.';
        toast.add({
          title: 'Erro ao exportar .ics',
          description: message,
          type: 'error',
        });
      } finally {
        if (mountedRef.current) {
          setIsExportingIcs(false);
        }
      }
    },
    [prefs, useCases.exportCalendarIcs],
  );

  return {
    connectionState,
    isOAuthConfigured,
    prefs,
    updatePrefs,
    isConnecting,
    isSyncing,
    isDisconnecting,
    isExportingIcs,
    refreshStatus,
    connectGoogle,
    syncGoogleNow,
    disconnectGoogle,
    triggerAutoSyncDebounced,
    exportIcs,
  };
}
