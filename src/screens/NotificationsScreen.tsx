import * as React from 'react';
import {
  Bell,
  BellOff,
  ChevronRight,
  ClipboardCheck,
  Download,
  FileText,
  Loader2,
} from 'lucide-react';
import { Badge, Card, Checkbox, PageContainer, PageHeader } from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { NotificationsSkeleton } from '@/components/notifications/NotificationsSkeleton';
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
import { useCredentials } from '@/hooks/useCredentials';
import {
  dismissWhatsNewNotification,
  useUpdateAvailable,
  useWhatsNewVersion,
} from '@/hooks/useAppUpdater';
import { humanizeError } from '@/lib/error-messages';
import {
  buildOpenFileToastProps,
  downloadAndSaveCourseDocument,
  formatIsoDateBr,
  getEvaluationDaysLeft,
  type CourseDocumentNotification,
} from '@/core';

export const NotificationsScreen: React.FC<{
  onOpenChangelog?: () => void;
}> = ({ onOpenChangelog }) => {
  const {
    entries,
    documentNotifications,
    absenceNotifications,
    disciplines,
    isLoading,
    hasLoadedOnce,
    refresh,
    dismissDocumentNotification,
    dismissAbsenceNotification,
  } = useDeadlines();
  const { pendingEvaluations, openEvaluation } = useInstitutionalEvaluation();
  const { lastSyncedAt } = useSync();
  const { useCases } = useContainer();
  const { allCredentials } = useCredentials();
  const hasUpdateAvailable = useUpdateAvailable();
  const whatsNewVersion = useWhatsNewVersion();
  const [updateDialogOpen, setUpdateDialogOpen] = React.useState(false);
  const totalCount =
    entries.length +
    pendingEvaluations.length +
    documentNotifications.length +
    absenceNotifications.length +
    (hasUpdateAvailable ? 1 : 0) +
    (whatsNewVersion ? 1 : 0);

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

  const pendingDoneRef = React.useRef(pendingDone);
  const pendingDismissedDocsRef = React.useRef(pendingDismissedDocs);
  const pendingDismissedAbsencesRef = React.useRef(pendingDismissedAbsences);
  const pendingDismissedWhatsNewRef = React.useRef(pendingDismissedWhatsNew);
  pendingDoneRef.current = pendingDone;
  pendingDismissedDocsRef.current = pendingDismissedDocs;
  pendingDismissedAbsencesRef.current = pendingDismissedAbsences;
  pendingDismissedWhatsNewRef.current = pendingDismissedWhatsNew;

  const actionsRef = React.useRef({
    useCases,
    dismissDocumentNotification,
    dismissAbsenceNotification,
    refresh,
  });
  actionsRef.current = {
    useCases,
    dismissDocumentNotification,
    dismissAbsenceNotification,
    refresh,
  };

  React.useEffect(() => {
    return () => {
      const doneIds = Array.from(pendingDoneRef.current);
      const docIds = Array.from(pendingDismissedDocsRef.current);
      const absenceIds = Array.from(pendingDismissedAbsencesRef.current);
      const dismissWhatsNew = pendingDismissedWhatsNewRef.current;
      if (
        doneIds.length === 0 &&
        docIds.length === 0 &&
        absenceIds.length === 0 &&
        !dismissWhatsNew
      ) {
        return;
      }

      if (dismissWhatsNew) {
        dismissWhatsNewNotification();
      }

      const {
        useCases: uc,
        dismissDocumentNotification: dismissDoc,
        dismissAbsenceNotification: dismissAbsence,
        refresh: refreshDeadlines,
      } = actionsRef.current;

      for (const id of absenceIds) {
        dismissAbsence(id);
      }

      void Promise.all([
        ...doneIds.map((id) => uc.getFeed.markAsCompleted(id, true)),
        ...docIds.map((id) => dismissDoc(id)),
      ]).then(() => {
        if (doneIds.length > 0) {
          void refreshDeadlines();
        }
      });
    };
  }, []);

  const [downloadingDocId, setDownloadingDocId] = React.useState<string | null>(
    null,
  );
  const [downloadingDocStep, setDownloadingDocStep] = React.useState<
    string | null
  >(null);
  const [downloadingDocPercent, setDownloadingDocPercent] =
    React.useState<number>(0);

  const isInitialLoad = isLoading && !hasLoadedOnce;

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

  const handleDownloadCourseDocument = async (
    notif: CourseDocumentNotification,
  ) => {
    if (downloadingDocId !== null) return;
    const sigaa = allCredentials.sigaa;
    if (!sigaa?.matricula?.trim() || !sigaa?.senha) {
      toast.add({
        title: 'Conta do SIGAA necessária',
        description: 'Conecte sua conta do SIGAA para baixar arquivos.',
        type: 'error',
      });
      return;
    }

    setDownloadingDocId(notif.id);
    setDownloadingDocStep('Conectando ao SIGAA...');
    setDownloadingDocPercent(15);
    try {
      const { exportResult, filename } = await downloadAndSaveCourseDocument({
        turmaId: notif.turmaId,
        courseName: notif.courseName,
        sigaaId: notif.sigaaId,
        title: notif.documentTitle,
        matricula: sigaa.matricula.trim(),
        senha: sigaa.senha,
        onProgress: (step, percent) => {
          setDownloadingDocStep(step);
          setDownloadingDocPercent(percent);
        },
      });
      await dismissDocumentNotification(notif.id);
      if (exportResult.outcome === 'saved') {
        toast.add({
          title: 'Arquivo salvo',
          description: filename,
          type: 'success',
          ...buildOpenFileToastProps(exportResult.uri),
        });
      }
    } catch (err) {
      toast.add({
        title: 'Erro ao baixar arquivo',
        description: humanizeError(
          err,
          'Não foi possível baixar o arquivo do SIGAA.',
        ),
        type: 'error',
      });
    } finally {
      setDownloadingDocId(null);
      setDownloadingDocStep(null);
      setDownloadingDocPercent(0);
    }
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
    entries: entries.filter((e) => e.urgency === section.urgency),
  }));

  return (
    <PageContainer>
      <PageHeader
        icon={Bell}
        title="Notificações"
        count={hasLoadedOnce && totalCount > 0 ? totalCount : null}
        subtitle={
          hasLoadedOnce && totalCount > 0
            ? `(${totalCount} pendência${totalCount > 1 ? "s" : ""})`
            : null
        }
      />

      {isInitialLoad ? (
        <NotificationsSkeleton />
      ) : (
      <Card className="p-0 overflow-hidden">
        {totalCount === 0 ? (
          <div className="px-6 py-12 text-center space-y-3">
            <div className="w-12 h-12 mx-auto bg-paper border-2 border-ink rounded-lg flex items-center justify-center">
              <BellOff className="size-6 stroke-[2.5] text-blue-ink" />
            </div>
            <h2 className="text-base font-extrabold text-black">
              Nada vencendo
            </h2>
            <p className="text-xs font-medium text-neutral-600 leading-relaxed max-w-[260px] mx-auto">
              {lastSyncedAt
                ? 'Você está em dia com as entregas dos próximos dias.'
                : 'Sincronize suas plataformas para trazer tarefas e prazos.'}
            </p>
          </div>
        ) : (
          <div className="divide-y-2 divide-black/15">
            <AppUpdatedNotificationSection
              isChecked={pendingDismissedWhatsNew}
              onToggle={setPendingDismissedWhatsNew}
              onOpenChangelog={() => onOpenChangelog?.()}
            />
            <AppUpdateNotificationSection
              onOpenUpdate={() => setUpdateDialogOpen(true)}
            />
            {absenceNotifications.length > 0 && (
              <NotificationSection
                title="Faltas"
                count={absenceNotifications.length}
              >
                {absenceNotifications.map((notif) => {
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
                  const daysLeft = getEvaluationDaysLeft(evaluation.responseEndsOn);
                  return (
                    <NotificationItem
                      key={evaluation.sigaaId}
                      title={evaluation.title}
                      onClick={() => openEvaluation(evaluation.sigaaId)}
                      leading={
                        <ClipboardCheck className="mt-0.5 w-4 h-4 shrink-0 stroke-[2.5] text-blue-ink" />
                      }
                      meta={
                        <>
                          <Badge variant="sigaa" size="sm">Sigaa</Badge>
                          <Badge variant="neutral" size="sm">{evaluation.semester}</Badge>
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
            {documentNotifications.length > 0 && (
              <NotificationSection
                title="Novos arquivos"
                count={documentNotifications.length}
              >
                {documentNotifications.map((notif) => {
                  const disciplineLabel =
                    disciplineNames.get(notif.courseName) ||
                    notif.courseName ||
                    notif.courseCode;
                  const isDownloading = downloadingDocId === notif.id;
                  const isChecked = pendingDismissedDocs.has(notif.id);
                  return (
                    <NotificationItem
                      key={notif.id}
                      isDone={isChecked}
                      isBusy={isDownloading}
                      title={notif.documentTitle}
                      subtitle={
                        isDownloading && downloadingDocStep ? (
                          <span className="font-bold text-blue-ink">
                            {downloadingDocStep}
                          </span>
                        ) : undefined
                      }
                      progressPercent={
                        isDownloading ? downloadingDocPercent : undefined
                      }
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
                        isDownloading && downloadingDocStep ? undefined : (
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
                        )
                      }
                      trailing={
                        <button
                          type="button"
                          disabled={downloadingDocId !== null}
                          onClick={() => void handleDownloadCourseDocument(notif)}
                          title="Baixar arquivo do SIGAA"
                          aria-label={`Baixar ${notif.documentTitle}`}
                          className="shrink-0 p-1.5 rounded-lg text-neutral-500 hover:text-black hover:bg-black/5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed transition-colors duration-150 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-neo-blue"
                        >
                          {isDownloading ? (
                            <Loader2 className="w-4 h-4 animate-spin stroke-[2.5]" />
                          ) : (
                            <Download className="w-4 h-4 stroke-[2.5]" />
                          )}
                        </button>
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
      </Card>
      )}
      <AppUpdateDialog
        open={updateDialogOpen}
        onOpenChange={setUpdateDialogOpen}
      />
    </PageContainer>
  );
};
