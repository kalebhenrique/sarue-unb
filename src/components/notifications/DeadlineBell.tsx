import * as React from 'react';
import { Popover as PopoverPrimitive } from '@base-ui/react/popover';
import {
  Bell,
  BellOff,
  ChevronRight,
  ClipboardCheck,
  FileText,
} from 'lucide-react';
import { Badge, Button, Checkbox } from '@/components/ui';
import {
  AppUpdatedNotificationSection,
  AppUpdateNotificationSection,
  DEADLINE_SECTIONS,
  DeadlineNotificationRow,
  NotificationItem,
  NotificationSection,
} from '@/components/notifications/NotificationItem';
import { AppUpdateDialog } from '@/components/settings/AppUpdaterCard';
import { useDeadlines } from '@/context/DeadlineContext';
import { useInstitutionalEvaluation } from '@/context/InstitutionalEvaluationContext';
import { useSync } from '@/context/SyncContext';
import { useContainer } from '@/context/ContainerContext';
import {
  dismissWhatsNewNotification,
  useUpdateAvailable,
  useWhatsNewVersion,
} from '@/hooks/useAppUpdater';
import { cn } from '@/lib/utils';
import {
  formatIsoDateBr,
  getEvaluationDaysLeft,
  type AbsenceNotification,
  type CourseDocumentNotification,
  type DeadlineEntry,
} from '@/core';

/**
 * Sino de prazos no header de conteúdo: badge com as pendências e painel-inbox
 * ancorado seguindo estritamente o mesmo wrapper padrão de NotificationsScreen.
 */
export const DeadlineBell: React.FC<{
  className?: string;
  onOpenChangelog?: () => void;
}> = ({ className, onOpenChangelog }) => {
  const {
    entries,
    documentNotifications,
    absenceNotifications,
    disciplines,
    badgeCount,
    refresh,
    dismissDocumentNotification,
    dismissAbsenceNotification,
  } = useDeadlines();
  const { pendingEvaluations, openEvaluation } = useInstitutionalEvaluation();
  const { lastSyncedAt } = useSync();
  const { useCases } = useContainer();
  const hasUpdateAvailable = useUpdateAvailable();
  const whatsNewVersion = useWhatsNewVersion();
  const totalBadgeCount =
    badgeCount +
    pendingEvaluations.length +
    (hasUpdateAvailable ? 1 : 0) +
    (whatsNewVersion ? 1 : 0);

  const [open, setOpen] = React.useState(false);
  const [updateDialogOpen, setUpdateDialogOpen] = React.useState(false);
  const [snapshot, setSnapshot] = React.useState<DeadlineEntry[]>([]);
  const [docSnapshot, setDocSnapshot] = React.useState<
    CourseDocumentNotification[]
  >([]);
  const [absenceSnapshot, setAbsenceSnapshot] = React.useState<
    AbsenceNotification[]
  >([]);
  const [whatsNewSnapshot, setWhatsNewSnapshot] = React.useState<string | null>(
    null,
  );
  const [pendingDone, setPendingDone] = React.useState<ReadonlySet<string>>(
    new Set(),
  );
  const [pendingDismissedDocs, setPendingDismissedDocs] = React.useState<
    ReadonlySet<string>
  >(new Set());
  const [pendingDismissedAbsences, setPendingDismissedAbsences] =
    React.useState<ReadonlySet<string>>(new Set());
  const [pendingDismissedWhatsNew, setPendingDismissedWhatsNew] =
    React.useState(false);

  const commitPendingChanges = React.useCallback(
    (
      doneSet: ReadonlySet<string>,
      docSet: ReadonlySet<string>,
      absenceSet: ReadonlySet<string>,
      dismissWhatsNew: boolean,
    ) => {
      const doneIds = Array.from(doneSet);
      const docIds = Array.from(docSet);
      const absenceIds = Array.from(absenceSet);

      if (dismissWhatsNew) {
        dismissWhatsNewNotification();
      }

      for (const id of absenceIds) {
        dismissAbsenceNotification(id);
      }

      if (doneIds.length === 0 && docIds.length === 0) {
        return;
      }

      void Promise.all([
        ...doneIds.map((id) => useCases.getFeed.markAsCompleted(id, true)),
        ...docIds.map((id) => dismissDocumentNotification(id)),
      ]).then(() => {
        if (doneIds.length > 0) {
          void refresh();
        }
      });
    },
    [
      dismissAbsenceNotification,
      dismissDocumentNotification,
      refresh,
      useCases,
    ],
  );

  const pendingRefs = React.useRef({
    pendingDone,
    pendingDismissedDocs,
    pendingDismissedAbsences,
    pendingDismissedWhatsNew,
    commitPendingChanges,
  });
  pendingRefs.current = {
    pendingDone,
    pendingDismissedDocs,
    pendingDismissedAbsences,
    pendingDismissedWhatsNew,
    commitPendingChanges,
  };

  React.useEffect(() => {
    return () => {
      const {
        pendingDone: d,
        pendingDismissedDocs: docs,
        pendingDismissedAbsences: abs,
        pendingDismissedWhatsNew: whatsNew,
        commitPendingChanges: commit,
      } = pendingRefs.current;
      commit(d, docs, abs, whatsNew);
    };
  }, []);

  const toggleSetItem = (
    setter: React.Dispatch<React.SetStateAction<ReadonlySet<string>>>,
    id: string,
    checked: boolean,
  ) => {
    setter((prev) => {
      const next = new Set(prev);
      if (checked) {
        next.add(id);
      } else {
        next.delete(id);
      }
      return next;
    });
  };

  const handleOpenChange = (nextOpen: boolean) => {
    if (nextOpen) {
      setSnapshot(entries);
      setDocSnapshot(documentNotifications);
      setAbsenceSnapshot(absenceNotifications);
      setWhatsNewSnapshot(whatsNewVersion);
      setPendingDone(new Set());
      setPendingDismissedDocs(new Set());
      setPendingDismissedAbsences(new Set());
      setPendingDismissedWhatsNew(false);
    } else {
      commitPendingChanges(
        pendingDone,
        pendingDismissedDocs,
        pendingDismissedAbsences,
        pendingDismissedWhatsNew,
      );
      setPendingDone(new Set());
      setPendingDismissedDocs(new Set());
      setPendingDismissedAbsences(new Set());
      setPendingDismissedWhatsNew(false);
    }
    setOpen(nextOpen);
  };

  const disciplineNames = React.useMemo(() => {
    const map = new Map<string, string>();
    for (const d of disciplines) {
      if (d.sigaaCourse) map.set(d.sigaaCourse.name, d.name);
      map.set(d.name, d.name);
      for (const ac of d.aprenderCourses) map.set(ac.name, d.name);
      for (const tc of d.teamsCourses ?? []) map.set(tc.name, d.name);
    }
    return map;
  }, [disciplines]);

  const grouped = DEADLINE_SECTIONS.map((section) => ({
    ...section,
    entries: snapshot.filter((e) => e.urgency === section.urgency),
  }));

  const snapshotTotal =
    snapshot.length +
    docSnapshot.length +
    absenceSnapshot.length +
    pendingEvaluations.length +
    (hasUpdateAvailable ? 1 : 0) +
    (whatsNewSnapshot ? 1 : 0);

  return (
    <>
    <PopoverPrimitive.Root open={open} onOpenChange={handleOpenChange}>
      <PopoverPrimitive.Trigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={
              totalBadgeCount > 0
                ? `Notificações: ${totalBadgeCount} pendência(s)`
                : 'Notificações'
            }
            className={cn('relative h-10 w-10 rounded-xl', className)}
          />
        }
      >
        <Bell className="size-5 stroke-[2.5]" />
        {totalBadgeCount > 0 ? (
          <span
            className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 inline-flex items-center justify-center text-[11px] leading-none font-bold text-white bg-neo-danger border-2 border-ink rounded-full"
            aria-hidden
          >
            {totalBadgeCount > 9 ? '9+' : totalBadgeCount}
          </span>
        ) : null}
      </PopoverPrimitive.Trigger>

      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Positioner
          side="bottom"
          align="end"
          sideOffset={8}
          className="z-50"
        >
          <PopoverPrimitive.Popup
            aria-label="Notificações"
            className="w-[min(420px,calc(100vw-2rem))] max-h-[min(28rem,var(--available-height))] flex flex-col overflow-hidden rounded-lg border-2 border-ink bg-canvas outline-none focus-visible:ring-2 focus-visible:ring-neo-blue origin-[var(--transform-origin)] transition-[opacity,transform] duration-150 ease-out data-[starting-style]:scale-95 data-[starting-style]:opacity-0 data-[ending-style]:scale-95 data-[ending-style]:opacity-0"
          >
            {/* Cabeçalho do painel */}
            <div className="flex items-center justify-between px-4 py-3 border-b-2 border-ink/15 shrink-0">
              <div className="flex items-center gap-2">
                <Bell className="size-4 stroke-[2.5] text-blue-ink" />
                <h3 className="text-sm font-extrabold tracking-tight text-black">
                  Notificações
                </h3>
              </div>
              {snapshotTotal > 0 ? (
                <Badge variant="neutral" size="sm">
                  {snapshotTotal} pendência{snapshotTotal > 1 ? 's' : ''}
                </Badge>
              ) : lastSyncedAt ? (
                <Badge variant="neutral" size="sm">Em dia</Badge>
              ) : null}
            </div>

            {/* Lista padronizada */}
            <div className="overflow-y-auto overflow-x-hidden overscroll-contain">
              {snapshotTotal === 0 ? (
                <div className="px-6 py-10 text-center space-y-3">
                  <div className="w-12 h-12 mx-auto bg-paper border-2 border-ink rounded-lg flex items-center justify-center">
                    <BellOff className="size-6 stroke-[2.5] text-blue-ink" />
                  </div>
                  <h4 className="text-base font-bold text-black">Nada vencendo</h4>
                  <p className="text-xs font-medium text-neutral-600 leading-relaxed max-w-[260px] mx-auto">
                    {lastSyncedAt
                      ? 'Você está em dia com as entregas dos próximos dias.'
                      : 'Sincronize suas plataformas na barra lateral para trazer tarefas e prazos.'}
                  </p>
                </div>
              ) : (
                <div className="divide-y-2 divide-black/15">
                  <AppUpdatedNotificationSection
                    version={whatsNewSnapshot}
                    isChecked={pendingDismissedWhatsNew}
                    onToggle={setPendingDismissedWhatsNew}
                    onOpenChangelog={() => {
                      setOpen(false);
                      onOpenChangelog?.();
                    }}
                  />
                  <AppUpdateNotificationSection
                    onOpenUpdate={() => {
                      setOpen(false);
                      setUpdateDialogOpen(true);
                    }}
                  />
                  {absenceSnapshot.length > 0 && (
                    <NotificationSection
                      title="Faltas"
                      count={absenceSnapshot.length}
                    >
                      {absenceSnapshot.map((notif) => {
                        const isExceeded = notif.stage === 'exceeded';
                        const isChecked = pendingDismissedAbsences.has(notif.id);
                        return (
                          <NotificationItem
                            key={notif.id}
                            isDone={isChecked}
                            truncateTitle={false}
                            title={
                              isExceeded
                                ? `Limite de faltas ultrapassado em ${notif.disciplineName}`
                                : `Limite de faltas próximo em ${notif.disciplineName}`
                            }
                            subtitle={
                              isExceeded
                                ? `Você atingiu ${notif.absences} de ${notif.maxAbsences} faltas permitidas. Confira se os registros no SIGAA estão certos e converse com o professor para avaliar suas opções.`
                                : `Resta apenas 1 aula (${notif.hoursPerClass}h) antes de ultrapassar o limite de faltas (${notif.absences}/${notif.maxAbsences}). Se precisar faltar ou tiver justificativa, vale conversar com o professor.`
                            }
                            leading={
                              <Checkbox
                                checked={isChecked}
                                onCheckedChange={(checked) => {
                                  toggleSetItem(
                                    setPendingDismissedAbsences,
                                    notif.id,
                                    Boolean(checked),
                                  );
                                }}
                                title={isChecked ? 'Desmarcar' : 'Marcar como ciente'}
                                aria-label={`Marcar como ciente: ${notif.disciplineName}`}
                                className="mt-0.5 data-checked:bg-neo-green data-checked:text-ink hover:bg-neutral-100"
                              />
                            }
                            meta={
                              <>
                                <Badge variant="sigaa" size="sm" className="shrink-0">
                                  Sigaa
                                </Badge>
                                {notif.courseCode ? (
                                  <Badge variant="neutral" size="sm" className="shrink-0">
                                    {notif.courseCode}
                                  </Badge>
                                ) : null}
                                <Badge
                                  variant="neutral"
                                  size="sm"
                                  className="shrink-0 tabular-nums"
                                >
                                  {notif.absences}/{notif.maxAbsences} faltas
                                </Badge>
                              </>
                            }
                          />
                        );
                      })}
                    </NotificationSection>
                  )}
                  {pendingEvaluations.length > 0 && (
                    <NotificationSection
                      title="Avaliação Institucional"
                      count={pendingEvaluations.length}
                    >
                      {pendingEvaluations.map((evaluation) => {
                        const daysLeft = getEvaluationDaysLeft(
                          evaluation.responseEndsOn,
                        );
                        return (
                          <NotificationItem
                            key={evaluation.sigaaId}
                            title={evaluation.title}
                            onClick={() => {
                              setOpen(false);
                              openEvaluation(evaluation.sigaaId);
                            }}
                            leading={
                              <ClipboardCheck className="mt-0.5 w-4 h-4 shrink-0 stroke-[2.5] text-blue-ink" />
                            }
                            meta={
                              <>
                                <Badge variant="sigaa" size="sm">Sigaa</Badge>
                                <Badge variant="neutral" size="sm">
                                  {evaluation.semester}
                                </Badge>
                                <span className="tabular-nums">
                                  Responda até {formatIsoDateBr(evaluation.responseEndsOn)}
                                </span>
                                {daysLeft <= 2 && (
                                  <Badge variant="neutral" size="sm">
                                    {daysLeft === 0
                                      ? 'Último dia hoje'
                                      : daysLeft === 1
                                        ? 'Resta 1 dia'
                                        : `Restam ${daysLeft} dias`}
                                  </Badge>
                                )}
                              </>
                            }
                            trailing={
                              <ChevronRight className="mt-0.5 w-4 h-4 shrink-0 text-neutral-500 stroke-[2.5]" />
                            }
                          />
                        );
                      })}
                    </NotificationSection>
                  )}
                  {docSnapshot.length > 0 && (
                    <NotificationSection
                      title="Novos arquivos"
                      count={docSnapshot.length}
                    >
                      {docSnapshot.map((notif) => {
                        const disciplineLabel =
                          disciplineNames.get(notif.courseName) ||
                          notif.courseName ||
                          notif.courseCode;
                        const isChecked = pendingDismissedDocs.has(notif.id);
                        return (
                          <NotificationItem
                            key={notif.id}
                            isDone={isChecked}
                            title={notif.documentTitle}
                            leading={
                              <Checkbox
                                checked={isChecked}
                                onCheckedChange={(checked) => {
                                  toggleSetItem(
                                    setPendingDismissedDocs,
                                    notif.id,
                                    Boolean(checked),
                                  );
                                }}
                                title={isChecked ? 'Desmarcar' : 'Marcar como visto'}
                                aria-label={`Marcar como visto: ${notif.documentTitle}`}
                                className="mt-0.5 data-checked:bg-neo-green data-checked:text-ink hover:bg-neutral-100"
                              />
                            }
                            meta={
                              <>
                                <Badge variant="sigaa" size="sm" className="shrink-0">
                                  Sigaa
                                </Badge>
                                {disciplineLabel ? (
                                  <Badge
                                    variant="neutral"
                                    size="sm"
                                    className="min-w-0 max-w-[180px]"
                                    title={notif.courseName}
                                  >
                                    <span className="min-w-0 truncate">
                                      {disciplineLabel}
                                      {notif.courseCode ? ` · ${notif.courseCode}` : ''}
                                    </span>
                                  </Badge>
                                ) : null}
                                {notif.topicTitle ? (
                                  <span className="inline-flex items-center gap-1 min-w-0 truncate text-neutral-500">
                                    <FileText className="w-3 h-3 shrink-0 stroke-[2.5]" />
                                    <span className="truncate">{notif.topicTitle}</span>
                                  </span>
                                ) : null}
                              </>
                            }
                          />
                        );
                      })}
                    </NotificationSection>
                  )}
                  {grouped.map(
                    (section) =>
                      section.entries.length > 0 && (
                        <NotificationSection
                          key={section.urgency}
                          title={section.label}
                          count={section.entries.length}
                        >
                          {section.entries.map((entry) => (
                            <DeadlineNotificationRow
                              key={entry.item.id}
                              entry={entry}
                              disciplineLabel={
                                disciplineNames.get(entry.item.courseName) ||
                                entry.item.courseName ||
                                entry.item.courseCode ||
                                undefined
                              }
                              isDone={pendingDone.has(entry.item.id)}
                              onToggle={(id, checked) =>
                                toggleSetItem(setPendingDone, id, checked)
                              }
                            />
                          ))}
                        </NotificationSection>
                      ),
                  )}
                </div>
              )}
            </div>
          </PopoverPrimitive.Popup>
        </PopoverPrimitive.Positioner>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
    <AppUpdateDialog
      open={updateDialogOpen}
      onOpenChange={setUpdateDialogOpen}
    />
    </>
  );
};
