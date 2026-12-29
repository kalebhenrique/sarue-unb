import React, { useState } from 'react';
import {
  AlertTriangle,
  CalendarSync,
  CheckCircle2,
  Download,
  ExternalLink,
  RefreshCw,
  ShieldCheck,
  Unlink,
} from 'lucide-react';
import {
  Alert,
  Badge,
  BottomSheet,
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  SegmentedControl,
  Switch,
  type SegmentedOption,
} from '@/components/ui';
import { useAppUpdater } from '@/hooks/useAppUpdater';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { isMobileDevice } from '@/lib/platform';
import type {
  CalendarExportFilter,
  GoogleCalendarConnectionState,
  GoogleCalendarSyncPreferences,
} from '@/core';

type SyncTab = 'google' | 'ics';

interface CalendarSyncDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  connectionState: GoogleCalendarConnectionState;
  isOAuthConfigured: boolean;
  prefs: GoogleCalendarSyncPreferences;
  onUpdatePrefs: (patch: Partial<GoogleCalendarSyncPreferences>) => void;
  isConnecting: boolean;
  isSyncing: boolean;
  isDisconnecting: boolean;
  isExportingIcs: boolean;
  onConnectGoogle: () => Promise<void>;
  onSyncGoogleNow: () => Promise<unknown>;
  onDisconnectGoogle: (deleteRemoteCalendar: boolean) => Promise<void>;
  onExportIcs: (filter?: CalendarExportFilter) => Promise<void>;
}

const TAB_OPTIONS: ReadonlyArray<SegmentedOption<SyncTab>> = [
  {
    value: 'google',
    label: 'Google Agenda',
    title: 'Sincronização automática com Google Calendar',
  },
  {
    value: 'ics',
    label: 'Arquivo .ics',
    title: 'Exportar para Apple Calendar, Outlook ou Notion',
  },
];

function formatLastSynced(iso?: string): string {
  if (!iso) return 'Nunca sincronizado';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Nunca sincronizado';
  return date.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const CalendarSyncDialog: React.FC<CalendarSyncDialogProps> = ({
  open,
  onOpenChange,
  connectionState,
  isOAuthConfigured,
  prefs,
  onUpdatePrefs,
  isConnecting,
  isSyncing,
  isDisconnecting,
  isExportingIcs,
  onConnectGoogle,
  onSyncGoogleNow,
  onDisconnectGoogle,
  onExportIcs,
}) => {
  const [activeTab, setActiveTab] = useState<SyncTab>('google');
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const [deleteRemoteCalendar, setDeleteRemoteCalendar] = useState(false);
  const { isFlatpakBuild } = useAppUpdater();
  const isNarrowViewport = useMediaQuery('(max-width: 767px)');
  const useMobileSheet = isNarrowViewport || isMobileDevice();
  const isFlatpakWithoutGoogle = isFlatpakBuild && !isOAuthConfigured;
  const effectiveTab: SyncTab = isFlatpakWithoutGoogle ? 'ics' : activeTab;

  const handleClose = (nextOpen: boolean) => {
    if (!nextOpen) {
      setConfirmDisconnect(false);
      setDeleteRemoteCalendar(false);
    }
    onOpenChange(nextOpen);
  };

  const renderSourceCheckboxes = () => {
    const completedDisabled = !prefs.includeFeedTasks;

    return (
      <div className="space-y-2.5">
        <label className="cursor-pointer flex items-center gap-2.5 text-sm font-bold text-black select-none">
          <Checkbox
            checked={prefs.includeFeedTasks}
            onCheckedChange={(checked) =>
              onUpdatePrefs({ includeFeedTasks: Boolean(checked) })
            }
            className="data-checked:bg-neo-yellow data-checked:text-ink"
          />
          <span>Tarefas e prazos do Feed</span>
        </label>

        <label
          className={`flex items-center gap-2.5 pl-6 text-xs font-semibold text-neutral-600 select-none transition-opacity ${
            completedDisabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
          }`}
        >
          <Checkbox
            checked={prefs.includeCompletedTasks}
            disabled={completedDisabled}
            onCheckedChange={(checked) =>
              onUpdatePrefs({ includeCompletedTasks: Boolean(checked) })
            }
          />
          <span>Incluir tarefas concluídas</span>
        </label>

        <label className="cursor-pointer flex items-center gap-2.5 text-sm font-bold text-black select-none">
          <Checkbox
            checked={prefs.includeManual}
            onCheckedChange={(checked) => onUpdatePrefs({ includeManual: Boolean(checked) })}
            className="data-checked:bg-neo-green data-checked:text-ink"
          />
          <span>Meus eventos manuais</span>
        </label>

        <label className="cursor-pointer flex items-center gap-2.5 text-sm font-bold text-black select-none">
          <Checkbox
            checked={prefs.includeAcademic}
            onCheckedChange={(checked) => onUpdatePrefs({ includeAcademic: Boolean(checked) })}
            className="data-checked:bg-[#468AFB] data-checked:text-white"
          />
          <span>Calendário Acadêmico da UnB</span>
        </label>
      </div>
    );
  };

  const bodyContent = (
    <div className="space-y-4">
      {!isFlatpakWithoutGoogle ? (
        <SegmentedControl<SyncTab>
          options={TAB_OPTIONS}
          value={effectiveTab}
          onValueChange={setActiveTab}
          ariaLabel="Método de sincronização da agenda"
          size="sm"
          className="w-full"
        />
      ) : null}

          {effectiveTab === 'google' ? (
            <div className="space-y-4">
              {!isOAuthConfigured && !connectionState.isConnected ? (
                <Alert
                  variant="yellow"
                  title="Credenciais OAuth não configuradas"
                  icon={AlertTriangle}
                >
                  Defina <code className="font-mono">SARUE_GOOGLE_*</code> no{' '}
                  <code className="font-mono">.env</code> ou use a aba{' '}
                  <strong>Arquivo .ics</strong>.
                </Alert>
              ) : null}

              {connectionState.isConnected ? (
                <>
                  {connectionState.lastError ? (
                    <Alert
                      variant="destructive"
                      title="Falha na última sincronização"
                      icon={AlertTriangle}
                    >
                      <span className="break-words">{connectionState.lastError}</span>
                    </Alert>
                  ) : null}

                  {/* Folha única opaca com divisores finos (sem caixas aninhadas) */}
                  <div className="rounded-xl border-2 border-ink bg-paper divide-y divide-neutral-200">
                    {/* Status da agenda conectada */}
                    <div className="flex items-center justify-between gap-3 p-4">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <CheckCircle2 className="w-4 h-4 text-ink-success shrink-0 stroke-[2.5]" />
                        <div className="min-w-0">
                          <p className="text-sm font-black text-black truncate">
                            {connectionState.calendarName ?? 'Saruê UnB'}
                          </p>
                          <p className="text-xs font-medium text-neutral-600">
                            Última sync: {formatLastSynced(connectionState.lastSyncedAt)}
                          </p>
                        </div>
                      </div>
                      <Badge variant="success" className="shrink-0">
                        Conectado
                      </Badge>
                    </div>

                    {/* Toggle de sincronização automática */}
                    <div className="flex items-center justify-between gap-4 p-4">
                      <div className="min-w-0">
                        <span className="text-sm font-extrabold text-black block">
                          Sincronização automática
                        </span>
                        <span className="text-xs text-neutral-600 block">
                          Atualiza ao sincronizar o Feed ou editar eventos.
                        </span>
                      </div>
                      <Switch
                        checked={prefs.autoSync}
                        onCheckedChange={(checked) =>
                          onUpdatePrefs({ autoSync: Boolean(checked) })
                        }
                        aria-label="Ativar sincronização automática com Google Agenda"
                      />
                    </div>

                    {/* Fontes incluídas */}
                    <div className="p-4">{renderSourceCheckboxes()}</div>
                  </div>

                  {confirmDisconnect ? (
                    <div className="rounded-xl border-2 border-ink bg-pastel-red p-3.5 space-y-3">
                      <p className="text-xs font-bold text-black">
                        Desconectar sua conta do Google Agenda?
                      </p>
                      <label className="cursor-pointer flex items-center gap-2 text-xs font-semibold text-neutral-700 select-none">
                        <Checkbox
                          checked={deleteRemoteCalendar}
                          onCheckedChange={(checked) =>
                            setDeleteRemoteCalendar(Boolean(checked))
                          }
                        />
                        <span>Também apagar a agenda “Saruê UnB” no Google</span>
                      </label>
                      <div className="flex items-center justify-end gap-2">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            setConfirmDisconnect(false);
                            setDeleteRemoteCalendar(false);
                          }}
                          disabled={isDisconnecting}
                        >
                          Cancelar
                        </Button>
                        <Button
                          type="button"
                          variant="destructive"
                          size="sm"
                          disabled={isDisconnecting}
                          onClick={async () => {
                            await onDisconnectGoogle(deleteRemoteCalendar);
                            setConfirmDisconnect(false);
                            setDeleteRemoteCalendar(false);
                          }}
                        >
                          {isDisconnecting ? 'Desconectando...' : 'Desconectar'}
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pt-1">
                      <Button
                        type="button"
                        variant="ghost"
                        onClick={() => setConfirmDisconnect(true)}
                        disabled={isSyncing || isDisconnecting}
                        className="order-2 sm:order-1 w-full sm:w-auto text-ink-error hover:text-ink-error"
                      >
                        <Unlink className="w-4 h-4 stroke-[2.5]" />
                        Desconectar
                      </Button>

                      <Button
                        type="button"
                        variant="primary"
                        onClick={() => void onSyncGoogleNow()}
                        disabled={isSyncing || isDisconnecting}
                        className="order-1 sm:order-2 w-full sm:w-auto"
                      >
                        <RefreshCw
                          className={`w-4 h-4 stroke-[2.5] ${isSyncing ? 'animate-spin' : ''}`}
                        />
                        {isSyncing ? 'Sincronizando...' : 'Sincronizar agora'}
                      </Button>
                    </div>
                  )}
                </>
              ) : (
                <>
                  <div className="rounded-xl border-2 border-ink bg-paper divide-y divide-neutral-200">
                    <div className="flex items-start gap-2.5 p-4">
                      <ShieldCheck className="w-4 h-4 text-blue-ink shrink-0 mt-0.5 stroke-[2.5]" />
                      <p className="text-xs text-neutral-600 leading-relaxed">
                        Cria a agenda <strong className="text-black">“Saruê UnB”</strong> direto do
                        seu dispositivo, sem acessar sua agenda pessoal.
                      </p>
                    </div>
                    <div className="p-4">{renderSourceCheckboxes()}</div>
                  </div>

                  <Button
                    type="button"
                    variant="primary"
                    className="w-full"
                    disabled={isConnecting || !isOAuthConfigured}
                    onClick={() => void onConnectGoogle()}
                  >
                    <ExternalLink className="w-4 h-4 stroke-[2.5]" />
                    {isConnecting
                      ? 'Aguardando autorização no navegador...'
                      : 'Conectar com Google'}
                  </Button>
                </>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              {isFlatpakWithoutGoogle ? (
                <Alert
                  variant="yellow"
                  title="Google Agenda indisponível no Flatpak"
                  icon={AlertTriangle}
                >
                  A versão do Flathub é compilada da fonte sem credenciais OAuth do Google. Exporte o
                  arquivo <strong>.ics</strong> abaixo para importar sua agenda no Google Agenda ou
                  em outro calendário.
                </Alert>
              ) : null}
              <div className="rounded-xl border-2 border-ink bg-paper divide-y divide-neutral-200">
                <p className="p-4 text-xs font-medium text-neutral-600 leading-relaxed">
                  Importe no <strong className="text-black">Google Agenda</strong>,{' '}
                  <strong className="text-black">Apple Calendar</strong>,{' '}
                  <strong className="text-black">Outlook</strong> ou{' '}
                  <strong className="text-black">Notion</strong>. Reimportar atualiza os eventos sem
                  duplicar.
                </p>
                <div className="p-4">{renderSourceCheckboxes()}</div>
              </div>

              <Button
                type="button"
                variant="primary"
                className="w-full"
                disabled={isExportingIcs}
                onClick={() => void onExportIcs(prefs)}
              >
                <Download className="w-4 h-4 stroke-[2.5]" />
                {isExportingIcs ? 'Gerando arquivo...' : 'Exportar .ics'}
              </Button>
            </div>
          )}
    </div>
  );

  if (useMobileSheet) {
    return (
      <BottomSheet
        open={open}
        onClose={() => handleClose(false)}
        aria-modal="true"
        aria-label="Sincronizar agenda"
      >
        <div className="px-4 max-h-[calc(85dvh-2rem)] overflow-y-auto overflow-x-hidden pb-[calc(1.25rem+env(safe-area-inset-bottom))] space-y-4">
          <div className="flex items-center justify-between gap-2 pb-2 border-b-2 border-black/10">
            <h2 className="flex items-center gap-2 text-base font-black text-black">
              <CalendarSync className="w-5 h-5 stroke-[2.5] text-blue-ink shrink-0" />
              Sincronizar agenda
            </h2>
          </div>
          {bodyContent}
        </div>
      </BottomSheet>
    );
  }

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="sm:max-w-[440px]">
        <DialogHeader className="pr-8">
          <DialogTitle className="flex items-center gap-2 text-black">
            <CalendarSync className="w-5 h-5 stroke-[2.5] text-blue-ink shrink-0" />
            Sincronizar agenda
          </DialogTitle>
        </DialogHeader>

        {bodyContent}
      </DialogContent>
    </Dialog>
  );
};
