import * as React from 'react';
import { ChevronRight, Download, ExternalLink } from 'lucide-react';
import { Badge, Checkbox } from '@/components/ui';
import {
  dismissWhatsNewNotification,
  useAppUpdater,
  useWhatsNewVersion,
} from '@/hooks/useAppUpdater';
import { isMobileDevice } from '@/lib/platform';
import { cn, openExternalUrl } from '@/lib/utils';
import type { DeadlineEntry } from '@/core';

export const NOTIFICATION_PLATFORM_LABELS: Record<string, string> = {
  aprender3: 'Aprender 3',
  sigaa: 'Sigaa',
  teams: 'Teams',
};

export const formatNotificationDate = (dateStr: string) => {
  const date = new Date(dateStr);
  if (Number.isNaN(date.getTime())) return dateStr;
  return date.toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
};

export const DEADLINE_SECTIONS: {
  urgency: DeadlineEntry['urgency'];
  label: string;
}[] = [
  { urgency: 'overdue', label: 'Atrasadas' },
  { urgency: 'today', label: 'Vence hoje' },
  { urgency: 'tomorrow', label: 'Amanhã' },
  { urgency: 'week', label: 'Próximos dias' },
];

export const NotificationSection: React.FC<{
  title: string;
  count: number;
  children: React.ReactNode;
}> = ({ title, count, children }) => (
  <section>
    <p className="px-4 pt-3.5 pb-1.5 text-[11px] font-black uppercase tracking-wider text-neutral-500">
      {title} ({count})
    </p>
    <ul role="list" className="divide-y-2 divide-black/15">
      {children}
    </ul>
  </section>
);

export interface NotificationItemProps {
  title: string;
  titleTooltip?: string;
  truncateTitle?: boolean;
  subtitle?: React.ReactNode;
  meta?: React.ReactNode;
  leading: React.ReactNode;
  trailing?: React.ReactNode;
  isDone?: boolean;
  isBusy?: boolean;
  progressPercent?: number;
  onClick?: () => void;
}

export const NotificationItem: React.FC<NotificationItemProps> = ({
  title,
  titleTooltip,
  truncateTitle = true,
  subtitle,
  meta,
  leading,
  trailing,
  isDone,
  isBusy,
  progressPercent,
  onClick,
}) => {
  const content = (
    <>
      {leading}
      <div className="min-w-0 flex-1">
        <span
          title={titleTooltip ?? title}
          className={cn(
            'block text-sm font-bold',
            truncateTitle && 'truncate',
            isDone ? 'text-neutral-600 line-through' : 'text-black',
          )}
        >
          {title}
        </span>
        {subtitle ? (
          <p className="mt-0.5 text-xs font-medium text-neutral-600 leading-relaxed">
            {subtitle}
          </p>
        ) : null}
        {meta ? (
          <div className="mt-1 flex flex-wrap items-center gap-1.5 min-w-0 text-[11px] font-semibold text-neutral-500">
            {meta}
          </div>
        ) : null}
      </div>
      {trailing}
      {typeof progressPercent === 'number' ? (
        <span
          aria-hidden="true"
          className="absolute inset-x-0 bottom-0 h-1 bg-black/10 dark:bg-white/10"
        >
          <span
            className="block h-full bg-neo-blue transition-[width] duration-300 ease-out"
            style={{ width: `${Math.max(10, progressPercent)}%` }}
          />
        </span>
      ) : null}
    </>
  );

  if (onClick) {
    return (
      <li aria-busy={isBusy}>
        <button
          type="button"
          onClick={onClick}
          className="relative overflow-hidden w-full text-left flex items-start gap-3 px-4 py-3.5 hover:bg-neutral-200/60 transition-colors duration-150 cursor-pointer focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-neo-blue"
        >
          {content}
        </button>
      </li>
    );
  }

  return (
    <li
      aria-busy={isBusy}
      className="relative overflow-hidden flex items-start gap-3 px-4 py-3.5 hover:bg-neutral-200/60 transition-colors duration-150"
    >
      {content}
    </li>
  );
};

export const DeadlineNotificationRow: React.FC<{
  entry: DeadlineEntry;
  disciplineLabel?: string;
  isDone?: boolean;
  onToggle: (id: string, checked: boolean) => void;
}> = ({ entry, disciplineLabel, isDone, onToggle }) => {
  const item = entry.item;
  const isOverdue = entry.urgency === 'overdue';

  return (
    <NotificationItem
      title={item.title}
      isDone={isDone}
      leading={
        <Checkbox
          checked={Boolean(isDone)}
          onCheckedChange={(checked) => {
            onToggle(item.id, Boolean(checked));
          }}
          title={isDone ? 'Desmarcar' : 'Marcar como concluído'}
          aria-label={isDone ? `Concluído: ${item.title}` : `Concluir: ${item.title}`}
          className="mt-0.5 data-checked:bg-neo-green data-checked:text-ink hover:bg-neutral-100"
        />
      }
      meta={
        <>
          <Badge variant={item.platform} size="sm" className="shrink-0">
            {NOTIFICATION_PLATFORM_LABELS[item.platform] ?? item.platform}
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
          <span className="shrink-0 whitespace-nowrap text-neutral-500">
            {isOverdue ? 'Encerrou em' : 'Entrega'} {formatNotificationDate(item.dueDate!)}
          </span>
        </>
      }
      trailing={
        item.externalUrl ? (
          <button
            type="button"
            onClick={() => openExternalUrl(item.externalUrl!)}
            title={`Abrir no ${NOTIFICATION_PLATFORM_LABELS[item.platform] ?? item.platform}`}
            aria-label={`Abrir no ${NOTIFICATION_PLATFORM_LABELS[item.platform] ?? item.platform}: ${item.title}`}
            className="shrink-0 p-1.5 rounded-lg text-neutral-500 hover:text-black hover:bg-black/5 cursor-pointer transition-colors duration-150 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-neo-blue"
          >
            <ExternalLink className="w-4 h-4 stroke-[2.5]" />
          </button>
        ) : undefined
      }
    />
  );
};

export const AppUpdateNotificationSection: React.FC<{
  onOpenUpdate: () => void;
}> = ({ onOpenUpdate }) => {
  const { hasUpdateAvailable, updateInfo, currentVersion, status, progress } =
    useAppUpdater();

  if (!hasUpdateAvailable) return null;

  const isDownloading = status === 'downloading';
  const downloadPct = progress?.percent ?? 0;

  const subtitle =
    status === 'ready-to-restart'
      ? 'Download concluído. Toque para reiniciar e aplicar.'
      : isDownloading
        ? `Baixando atualização (${downloadPct}%)...`
        : isMobileDevice()
          ? 'Toque para baixar a nova versão.'
          : 'Toque para baixar e instalar a nova versão.';

  return (
    <NotificationSection title="Atualização" count={1}>
      <NotificationItem
        truncateTitle={false}
        title={
          updateInfo?.version
            ? `Nova versão ${updateInfo.version} disponível`
            : 'Nova atualização disponível'
        }
        subtitle={subtitle}
        isBusy={isDownloading}
        progressPercent={isDownloading ? downloadPct : undefined}
        onClick={onOpenUpdate}
        leading={
          <Download className="mt-0.5 w-4 h-4 shrink-0 stroke-[2.5] text-blue-ink" />
        }
        meta={
          <>
            <Badge variant="neutral" size="sm">
              Atual {currentVersion}
            </Badge>
            {updateInfo?.version ? (
              <Badge variant="neutral" size="sm">
                Nova {updateInfo.version}
              </Badge>
            ) : null}
          </>
        }
        trailing={
          <ChevronRight className="mt-0.5 w-4 h-4 shrink-0 text-neutral-500 stroke-[2.5]" />
        }
      />
    </NotificationSection>
  );
};

export const AppUpdatedNotificationSection: React.FC<{
  version?: string | null;
  isChecked: boolean;
  onToggle: (checked: boolean) => void;
  onOpenChangelog: () => void;
}> = ({ version: propVersion, isChecked, onToggle, onOpenChangelog }) => {
  const hookVersion = useWhatsNewVersion();
  const version = propVersion !== undefined ? propVersion : hookVersion;
  if (!version) return null;

  return (
    <NotificationSection title="Novidades" count={1}>
      <NotificationItem
        truncateTitle={false}
        isDone={isChecked}
        title={`Nova versão v${version} instalada`}
        subtitle="Confira o que mudou no registro de alterações."
        leading={
          <Checkbox
            checked={isChecked}
            onCheckedChange={(checked) => onToggle(Boolean(checked))}
            title={isChecked ? 'Desmarcar' : 'Marcar como visto'}
            aria-label={`Marcar como visto: Nova versão v${version} instalada`}
            className="mt-0.5 data-checked:bg-neo-green data-checked:text-ink hover:bg-neutral-100"
          />
        }
        meta={
          <Badge variant="neutral" size="sm">
            v{version}
          </Badge>
        }
        trailing={
          <button
            type="button"
            onClick={() => {
              dismissWhatsNewNotification();
              onOpenChangelog();
            }}
            title="Ver registro de alterações"
            aria-label="Ver registro de alterações"
            className="shrink-0 p-1.5 rounded-lg text-neutral-500 hover:text-black hover:bg-black/5 cursor-pointer transition-colors duration-150 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-neo-blue"
          >
            <ChevronRight className="w-4 h-4 stroke-[2.5]" />
          </button>
        }
      />
    </NotificationSection>
  );
};
