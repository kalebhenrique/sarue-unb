import * as React from 'react';
import {
  Bell,
  BellOff,
  ChevronRight,
  ClipboardCheck,
  Download,
  ExternalLink,
  FileText,
  Loader2,
} from 'lucide-react';
import { Badge, Card, Checkbox, PageContainer, PageHeader } from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { NotificationsSkeleton } from '@/components/notifications/NotificationsSkeleton';
import { useDeadlines } from '@/context/DeadlineContext';
import { useInstitutionalEvaluation } from '@/context/InstitutionalEvaluationContext';
import { useSync } from '@/context/SyncContext';
import { useContainer } from '@/context/ContainerContext';
import { useCredentials } from '@/hooks/useCredentials';
import { humanizeError } from '@/lib/error-messages';
import { cn, openExternalUrl } from '@/lib/utils';
import {
  downloadAndSaveCourseDocument,
  formatIsoDateBr,
  getEvaluationDaysLeft,
  type CourseDocumentNotification,
  type DeadlineEntry,
} from '@/core';

const PLATFORM_LABELS: Record<string, string> = {
  aprender3: 'Aprender 3',
  sigaa: 'Sigaa',
  teams: 'Teams',
};

const formatDate = (dateStr: string) => {
  const date = new Date(dateStr);
  if (Number.isNaN(date.getTime())) return dateStr;
  return date.toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const SECTIONS: {
  urgency: DeadlineEntry['urgency'];
  label: string;
  labelClass: string;
}[] = [
  { urgency: 'overdue', label: 'Atrasadas', labelClass: 'text-ink-error' },
  { urgency: 'today', label: 'Vence hoje', labelClass: 'text-ink-error' },
  { urgency: 'tomorrow', label: 'Amanhã', labelClass: 'text-neutral-500' },
  { urgency: 'week', label: 'Próximos dias', labelClass: 'text-neutral-500' },
];

const NotificationRow: React.FC<{
  entry: DeadlineEntry;
  disciplineLabel?: string;
  isDone?: boolean;
  onComplete: (id: string) => void;
}> = ({ entry, disciplineLabel, isDone, onComplete }) => {
  const item = entry.item;
  const isOverdue = entry.urgency === 'overdue';

  return (
    <li
      className={cn(
        'flex items-start gap-3 px-4 py-3.5 transition-colors duration-150',
        isOverdue
          ? 'bg-pastel-red hover:bg-red-100'
          : 'hover:bg-neutral-200/60',
      )}
    >
      <Checkbox
        checked={isDone}
        onCheckedChange={(checked) => {
          if (checked && !isDone) {
            onComplete(item.id);
          }
        }}
        title={isDone ? 'Concluído' : 'Marcar como concluído'}
        aria-label={isDone ? `Concluído: ${item.title}` : `Concluir: ${item.title}`}
        className="mt-0.5 data-checked:bg-neo-green data-checked:text-ink hover:bg-neutral-100"
      />

      <div className="min-w-0 flex-1">
        <span
          title={item.title}
          className={cn(
            'block truncate text-sm font-bold',
            isDone ? 'text-neutral-600 line-through' : 'text-black',
          )}
        >
          {item.title}
        </span>

        <div className="mt-1 flex flex-wrap items-center gap-1.5 min-w-0 text-[11px] font-semibold text-neutral-500">
          <Badge variant={item.platform} size="sm" className="shrink-0">
            {PLATFORM_LABELS[item.platform] ?? item.platform}
          </Badge>
          {disciplineLabel ? (
            <Badge
              variant="neutral"
              size="sm"
              className="min-w-0 max-w-[160px]"
              title={item.courseName}
            >
              <span className="min-w-0 truncate">
                {disciplineLabel}
                {item.courseCode ? ` · ${item.courseCode}` : ''}
              </span>
            </Badge>
          ) : null}
          <span
            className={cn(
              'shrink-0 whitespace-nowrap',
              isOverdue ? 'text-ink-error' : 'text-neutral-500',
            )}
          >
            {isOverdue ? 'Encerrou em' : 'Entrega'} {formatDate(item.dueDate!)}
          </span>
        </div>
      </div>

      {item.externalUrl ? (
        <button
          type="button"
          onClick={() => openExternalUrl(item.externalUrl!)}
          title={`Abrir no ${PLATFORM_LABELS[item.platform] ?? item.platform}`}
          aria-label={`Abrir no ${PLATFORM_LABELS[item.platform] ?? item.platform}: ${item.title}`}
          className="shrink-0 p-1.5 rounded-lg text-neutral-500 hover:text-black hover:bg-black/5 cursor-pointer transition-colors duration-150 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-neo-blue"
        >
          <ExternalLink className="w-4 h-4 stroke-[2.5]" />
        </button>
      ) : null}
    </li>
  );
};

export const NotificationsScreen: React.FC = () => {
  const {
    entries,
    documentNotifications,
    disciplines,
    isLoading,
    hasLoadedOnce,
    refresh,
    dismissDocumentNotification,
  } = useDeadlines();
  const { pendingEvaluations, openEvaluation } = useInstitutionalEvaluation();
  const { lastSyncedAt } = useSync();
  const { useCases } = useContainer();
  const { allCredentials } = useCredentials();
  const totalCount =
    entries.length + pendingEvaluations.length + documentNotifications.length;

  const [pendingDone, setPendingDone] = React.useState<ReadonlySet<string>>(
    new Set(),
  );
  const [downloadingDocId, setDownloadingDocId] = React.useState<string | null>(
    null,
  );
  const [downloadingDocStep, setDownloadingDocStep] = React.useState<
    string | null
  >(null);
  const [downloadingDocPercent, setDownloadingDocPercent] =
    React.useState<number>(0);

  const isInitialLoad = isLoading && !hasLoadedOnce;

  const handleComplete = async (id: string) => {
    setPendingDone((prev) => new Set(prev).add(id));
    await useCases.getFeed.markAsCompleted(id, true);
    void refresh();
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

  const grouped = SECTIONS.map((section) => ({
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
            {pendingEvaluations.length > 0 && (
              <section>
                <p className="px-4 pt-3.5 pb-1.5 text-[11px] font-black uppercase tracking-wider text-neutral-500">
                  Avaliação Institucional ({pendingEvaluations.length})
                </p>
                <ul role="list" className="divide-y-2 divide-black/15">
                  {pendingEvaluations.map((evaluation) => {
                    const daysLeft = getEvaluationDaysLeft(evaluation.responseEndsOn);
                    return (
                      <li key={evaluation.sigaaId}>
                        <button
                          type="button"
                          onClick={() => openEvaluation(evaluation.sigaaId)}
                          className="w-full text-left flex items-center gap-3 px-4 py-3.5 hover:bg-neutral-200/60 transition-colors duration-150 cursor-pointer focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-neo-blue"
                        >
                          <ClipboardCheck className="w-4 h-4 shrink-0 stroke-[2.5] text-blue-ink" />
                          <div className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-bold text-black">
                              {evaluation.title}
                            </span>
                            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] font-semibold text-neutral-500">
                              <Badge variant="sigaa" size="sm">Sigaa</Badge>
                              <Badge variant="neutral" size="sm">{evaluation.semester}</Badge>
                              <span className="tabular-nums">
                                Responda até {formatIsoDateBr(evaluation.responseEndsOn)}
                              </span>
                              {daysLeft <= 2 && (
                                <Badge variant="urgent" size="sm">
                                  {daysLeft === 0
                                    ? 'Último dia hoje'
                                    : daysLeft === 1
                                      ? 'Resta 1 dia'
                                      : `Restam ${daysLeft} dias`}
                                </Badge>
                              )}
                            </div>
                          </div>
                          <ChevronRight className="w-4 h-4 shrink-0 text-neutral-500 stroke-[2.5]" />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}
            {documentNotifications.length > 0 && (
              <section>
                <p className="px-4 pt-3.5 pb-1.5 text-[11px] font-black uppercase tracking-wider text-blue-ink">
                  Novos arquivos ({documentNotifications.length})
                </p>
                <ul role="list" className="divide-y-2 divide-black/15">
                  {documentNotifications.map((notif) => {
                    const disciplineLabel =
                      disciplineNames.get(notif.courseName) ||
                      notif.courseName ||
                      notif.courseCode;
                    const isDownloading = downloadingDocId === notif.id;
                    return (
                      <li
                        key={notif.id}
                        aria-busy={isDownloading}
                        className="relative overflow-hidden flex items-start gap-3 px-4 py-3.5 hover:bg-neutral-200/60 transition-colors duration-150"
                      >
                        <Checkbox
                          checked={false}
                          onCheckedChange={(checked) => {
                            if (checked) {
                              void dismissDocumentNotification(notif.id);
                            }
                          }}
                          title="Marcar como visto"
                          aria-label={`Marcar como visto: ${notif.documentTitle}`}
                          className="mt-0.5 data-checked:bg-neo-green data-checked:text-ink hover:bg-neutral-100"
                        />
                        <div className="min-w-0 flex-1">
                          <span
                            title={notif.documentTitle}
                            className="block truncate text-sm font-bold text-black"
                          >
                            {notif.documentTitle}
                          </span>
                          {isDownloading && downloadingDocStep ? (
                            <span className="mt-0.5 block truncate text-xs font-bold text-blue-ink">
                              {downloadingDocStep}
                            </span>
                          ) : (
                            <div className="mt-1 flex flex-wrap items-center gap-1.5 min-w-0 text-[11px] font-semibold text-neutral-500">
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
                            </div>
                          )}
                        </div>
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
                        {isDownloading ? (
                          <span
                            aria-hidden="true"
                            className="absolute inset-x-0 bottom-0 h-1 bg-black/10 dark:bg-white/10"
                          >
                            <span
                              className="block h-full bg-neo-blue transition-[width] duration-300 ease-out"
                              style={{ width: `${Math.max(10, downloadingDocPercent)}%` }}
                            />
                          </span>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}
            {grouped.map(
              (section) =>
                section.entries.length > 0 && (
                  <section key={section.urgency}>
                    <p
                      className={cn(
                        'px-4 pt-3.5 pb-1.5 text-[11px] font-black uppercase tracking-wider',
                        section.labelClass,
                      )}
                    >
                      {section.label} ({section.entries.length})
                    </p>
                    <ul role="list" className="divide-y-2 divide-black/15">
                      {section.entries.map((entry) => (
                        <NotificationRow
                          key={entry.item.id}
                          entry={entry}
                          disciplineLabel={
                            disciplineNames.get(entry.item.courseName) ||
                            entry.item.courseName ||
                            entry.item.courseCode ||
                            undefined
                          }
                          isDone={pendingDone.has(entry.item.id)}
                          onComplete={handleComplete}
                        />
                      ))}
                    </ul>
                  </section>
                ),
            )}
          </div>
        )}
      </Card>
      )}
    </PageContainer>
  );
};
