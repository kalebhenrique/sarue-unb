import React, { useEffect, useMemo, useState } from "react";
import { ArrowRight, Calendar as CalendarIcon, Info } from "lucide-react";
import {
  BottomSheet,
  Button,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui";
import { getCalendarEventColors } from "@/components/calendar/calendar-colors";
import { useContainer } from "@/context/ContainerContext";
import { getLocalTodayIso, useCalendar } from "@/hooks/useCalendar";
import type { AcademicCalendar, UnifiedCalendarEvent } from "@/core";
import { navigateToTab } from "@/lib/utils";

function addDaysIso(baseIso: string, deltaDays: number): string {
  const [y, m, d] = baseIso.split("-").map(Number);
  const dt = new Date(y, m - 1, d + deltaDays);
  return getLocalTodayIso(dt);
}

function formatShortDate(
  iso: string,
  todayIso: string,
  tomorrowIso: string,
): string {
  if (iso <= todayIso) return "Hoje";
  if (iso === tomorrowIso) return "Amanhã";
  const parts = iso.split("-");
  if (parts.length === 3) return `${parts[2]}/${parts[1]}`;
  return iso;
}

function getEffectiveEventDate(
  evt: UnifiedCalendarEvent,
  todayIso: string,
): string {
  if (evt.date < todayIso && evt.endDate && evt.endDate >= todayIso) {
    return todayIso;
  }
  return evt.date;
}

function diffCalendarDays(fromIso: string, toIso: string): number {
  const [fy, fm, fd] = fromIso.split("-").map(Number);
  const [ty, tm, td] = toIso.split("-").map(Number);
  const fromDate = new Date(fy, fm - 1, fd);
  const toDate = new Date(ty, tm - 1, td);
  return Math.round((toDate.getTime() - fromDate.getTime()) / 86_400_000);
}

export interface SemesterCountdownInfo {
  mode: "ending" | "starting";
  days: number;
  calendar: AcademicCalendar;
}

export function resolveSemesterCountdown(
  calendars: AcademicCalendar[],
  fallbackCalendar: AcademicCalendar | null,
  todayIso: string,
): SemesterCountdownInfo | null {
  const list =
    calendars.length > 0
      ? calendars
      : fallbackCalendar
        ? [fallbackCalendar]
        : [];
  if (list.length === 0) return null;

  // 1. Semestre em andamento: contagem regressiva para acabar o semestre
  const activeMatches = list.filter((cal) => {
    const start = cal.periodoAulas?.inicio ?? cal.periodoLetivo?.inicio;
    const end = cal.periodoLetivo?.fim ?? cal.periodoAulas?.fim;
    if (!end || todayIso > end) return false;
    return !start || todayIso >= start;
  });

  if (activeMatches.length > 0) {
    const chosen = activeMatches.find((c) => c.isCurrent) ?? activeMatches[0];
    const end = (chosen.periodoLetivo?.fim ?? chosen.periodoAulas?.fim)!;
    return {
      mode: "ending",
      days: Math.max(0, diffCalendarDays(todayIso, end)),
      calendar: chosen,
    };
  }

  // 2. Semestre encerrado / recesso: contagem regressiva para iniciar o próximo semestre
  const upcomingMatches = list
    .map((cal) => ({
      cal,
      start: cal.periodoAulas?.inicio ?? cal.periodoLetivo?.inicio ?? null,
    }))
    .filter(
      (item): item is { cal: AcademicCalendar; start: string } =>
        Boolean(item.start) && item.start! > todayIso,
    )
    .sort((a, b) => a.start.localeCompare(b.start));

  if (upcomingMatches.length > 0) {
    const next = upcomingMatches[0];
    return {
      mode: "starting",
      days: Math.max(1, diffCalendarDays(todayIso, next.start)),
      calendar: next.cal,
    };
  }

  return null;
}

export function isDecemberRecessCountdown(
  countdown: SemesterCountdownInfo | null,
  todayIso: string,
): boolean {
  return countdown?.mode === "starting" && todayIso.slice(5, 7) === "12";
}

export function getCountdownTodayIso(): string {
  // shortcut: data mockada temporariamente para preview do recesso de dezembro, reverter para getLocalTodayIso()
  return "2026-12-20";
}

export function useIsDecemberRecess(): boolean {
  const { useCases } = useContainer();
  const [calendars, setCalendars] = useState<AcademicCalendar[]>([]);

  useEffect(() => {
    let active = true;
    void useCases.getAcademicCalendar.execute().then((list) => {
      if (active) setCalendars(list);
    });
    return () => {
      active = false;
    };
  }, [useCases.getAcademicCalendar]);

  const todayIso = getCountdownTodayIso();
  return useMemo(
    () =>
      isDecemberRecessCountdown(
        resolveSemesterCountdown(calendars, null, todayIso),
        todayIso,
      ),
    [calendars, todayIso],
  );
}

const FESTIVE_BULBS = [
  { x: 20, color: "#ff6b6b", group: "a" },
  { x: 60, color: "#ffe600", group: "b" },
  { x: 100, color: "#46e297", group: "a" },
  { x: 140, color: "#468afb", group: "b" },
  { x: 180, color: "#ff6b6b", group: "a" },
  { x: 220, color: "#c084fc", group: "b" },
  { x: 260, color: "#46e297", group: "a" },
  { x: 300, color: "#ffe600", group: "b" },
  { x: 340, color: "#468afb", group: "a" },
] as const;

const FestiveLightsGarland: React.FC = () => (
  <svg
    viewBox="0 0 360 24"
    preserveAspectRatio="xMidYMin slice"
    aria-hidden="true"
    className="w-full h-6 block pointer-events-none select-none"
  >
    <path
      d="M0,1 Q20,9 40,1 Q60,9 80,1 Q100,9 120,1 Q140,9 160,1 Q180,9 200,1 Q220,9 240,1 Q260,9 280,1 Q300,9 320,1 Q340,9 360,1"
      fill="none"
      stroke="#000000"
      strokeWidth="2"
    />
    {FESTIVE_BULBS.map((bulb) => (
      <g
        key={bulb.x}
        className={
          bulb.group === "a" ? "animate-festive-bulb-a" : "animate-festive-bulb-b"
        }
      >
        <rect x={bulb.x - 2.5} y={5} width="5" height="3.5" rx="1" fill="#000000" />
        <ellipse
          cx={bulb.x}
          cy={14}
          rx="4.4"
          ry="5.8"
          fill={bulb.color}
          stroke="#000000"
          strokeWidth="1.75"
        />
        <circle cx={bulb.x - 1.3} cy={12} r="1" fill="#ffffff" opacity="0.9" />
      </g>
    ))}
  </svg>
);

const FestiveHolidaySticker: React.FC<{ className?: string }> = ({
  className = "",
}) => (
  <div
    className={`inline-flex items-center gap-1.5 w-fit rounded-md border-2 border-ink bg-pastel-red px-2 py-0.5 shadow-neo-xs -rotate-1 ${className}`}
  >
    <svg
      viewBox="0 0 12 12"
      aria-hidden="true"
      className="w-3 h-3 shrink-0 animate-festive-blink"
    >
      <path
        d="M6 0.5 L7.4 4.6 L11.5 6 L7.4 7.4 L6 11.5 L4.6 7.4 L0.5 6 L4.6 4.6 Z"
        className="fill-neo-coral dark:fill-ink-error"
        stroke="#000000"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
    </svg>
    <span className="text-[11px] font-black uppercase tracking-wide text-ink-error animate-festive-blink leading-none">
      Boas festas!
    </span>
  </div>
);

function hasAcademicDeadlines(cal: AcademicCalendar | null): boolean {
  if (!cal) return false;
  return Boolean(
    cal.periodoAulas ||
    cal.periodoMatriculaExtraordinaria ||
    cal.periodoRetirada ||
    cal.periodoTrancamentoParcial ||
    cal.periodoTrancamentoGeral,
  );
}

export const SemesterOverviewCard: React.FC = () => {
  const { events, academicCalendar, academicCalendars, isLoading } =
    useCalendar();
  const [deadlinesSheetOpen, setDeadlinesSheetOpen] = useState(false);

  const todayIso = getCountdownTodayIso();
  const tomorrowIso = useMemo(() => addDaysIso(todayIso, 1), [todayIso]);

  const countdown = useMemo(
    () =>
      resolveSemesterCountdown(academicCalendars, academicCalendar, todayIso),
    [academicCalendars, academicCalendar, todayIso],
  );

  const upcomingEvents = useMemo(() => {
    const filtered = events.filter((evt) => {
      if (evt.isCompleted) return false;
      const effectiveEnd =
        evt.endDate && evt.endDate > evt.date ? evt.endDate : evt.date;
      return effectiveEnd >= todayIso;
    });

    filtered.sort((a, b) => {
      const aDate = getEffectiveEventDate(a, todayIso);
      const bDate = getEffectiveEventDate(b, todayIso);
      if (aDate !== bDate) return aDate.localeCompare(bDate);
      const aTime = a.startTime ?? "99:99";
      const bTime = b.startTime ?? "99:99";
      if (aTime !== bTime) return aTime.localeCompare(bTime);
      return a.title.localeCompare(b.title);
    });

    return filtered;
  }, [events, todayIso]);

  const activeCalendar = countdown?.calendar ?? academicCalendar;
  const hasCountdown = countdown !== null;
  const showHolidaysGreeting = isDecemberRecessCountdown(countdown, todayIso);
  const showDeadlines = hasAcademicDeadlines(activeCalendar);
  const desktopEvents = upcomingEvents.slice(0, 3);
  const mobileEvents = upcomingEvents.slice(0, 2);

  // Não renderiza nada se ainda não carregou nenhum dado ou se não há nem countdown nem eventos futuros
  if (isLoading && !hasCountdown && upcomingEvents.length === 0) {
    return null;
  }
  if (!hasCountdown && upcomingEvents.length === 0) {
    return null;
  }

  const semesterLabel = activeCalendar?.semester ?? "";
  const countdownUnitLabel = !countdown
    ? ""
    : countdown.mode === "ending"
      ? countdown.days === 0
        ? "último dia do semestre"
        : countdown.days === 1
          ? "dia para acabar o semestre"
          : "dias para acabar o semestre"
      : countdown.days === 1
        ? "dia para começar o semestre"
        : "dias para começar o semestre";

  const renderDeadlinesList = () => (
    <ul className="list-disc pl-4 space-y-1 text-xs font-medium text-neutral-700">
      {activeCalendar?.periodoAulas ? (
        <li>Aulas: {activeCalendar.periodoAulas.raw}</li>
      ) : null}
      {activeCalendar?.periodoMatriculaExtraordinaria ? (
        <li>
          Matrícula extraordinária:{" "}
          {activeCalendar.periodoMatriculaExtraordinaria.raw}
        </li>
      ) : null}
      {activeCalendar?.periodoRetirada ? (
        <li>Retirada: {activeCalendar.periodoRetirada.raw}</li>
      ) : null}
      {activeCalendar?.periodoTrancamentoParcial ? (
        <li>
          Trancamento parcial: {activeCalendar.periodoTrancamentoParcial.raw}
        </li>
      ) : null}
      {activeCalendar?.periodoTrancamentoGeral ? (
        <li>Trancamento geral: {activeCalendar.periodoTrancamentoGeral.raw}</li>
      ) : null}
    </ul>
  );

  const handleOpenCalendar = () => {
    navigateToTab("calendar");
  };

  return (
    <>
      <section
        aria-label="Resumo do semestre e próximos eventos"
        className="bg-paper border-2 border-ink rounded-lg shadow-(--neo-card-shadow-sm) md:shadow-(--neo-card-shadow) overflow-hidden"
      >
        <div className="flex flex-col md:flex-row">
          {/* Polo 1: Countdown do Semestre */}
          {countdown ? (
            <div className="relative bg-pastel-yellow dark:bg-cream neo-card-highlight border-b-2 md:border-b-0 md:border-r-2 border-ink md:w-[228px] lg:w-[248px] shrink-0">
              {showHolidaysGreeting ? (
                <div className="absolute inset-x-0 top-0 pointer-events-none select-none">
                  <FestiveLightsGarland />
                </div>
              ) : null}

              {/* Mobile: countdown grande horizontal com destaque real */}
              <div
                className={`flex md:hidden items-center justify-between gap-3 px-3.5 ${showHolidaysGreeting ? "pt-6 pb-3" : "py-3"}`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="text-4xl font-black tracking-tight leading-none text-black dark:text-neo-yellow tabular-nums shrink-0">
                    {countdown.days}
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-extrabold text-black leading-tight">
                      {countdownUnitLabel}
                    </p>
                    {showHolidaysGreeting ? (
                      <FestiveHolidaySticker className="mt-1.5" />
                    ) : null}
                  </div>
                </div>

                {showDeadlines ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() => setDeadlinesSheetOpen(true)}
                    aria-label={`Ver prazos acadêmicos de ${semesterLabel}`}
                    className="shrink-0 text-neutral-700 hover:text-black"
                  >
                    <Info className="w-4 h-4 stroke-[2.5]" />
                  </Button>
                ) : null}
              </div>

              {/* Desktop: bloco vertical centralizado com Tooltip de prazos */}
              <div
                className={`hidden md:flex flex-col justify-center h-full px-5 relative ${showHolidaysGreeting ? "pt-7 pb-4" : "py-4"}`}
              >
                {showDeadlines ? (
                  <div
                    className={`absolute right-2.5 ${showHolidaysGreeting ? "top-6" : "top-2.5"}`}
                  >
                    <Tooltip>
                      <TooltipTrigger
                        aria-label={`Prazos acadêmicos de ${semesterLabel}`}
                        className="inline-flex h-7 w-7 items-center justify-center cursor-help rounded-lg text-neutral-700 hover:bg-black/10 hover:text-black transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-neo-blue focus-visible:ring-offset-1"
                      >
                        <Info className="w-4 h-4 stroke-[2.5]" />
                      </TooltipTrigger>
                      <TooltipContent
                        side="bottom"
                        align="start"
                        className="max-w-[300px] text-left space-y-1.5"
                      >
                        <p className="font-black text-xs text-black">
                          Prazos acadêmicos • {semesterLabel}
                        </p>
                        {renderDeadlinesList()}
                      </TooltipContent>
                    </Tooltip>
                  </div>
                ) : null}

                <span className="text-5xl font-black tracking-tight leading-none text-black dark:text-neo-yellow tabular-nums">
                  {countdown.days}
                </span>
                <p className="text-xs font-extrabold text-black leading-snug mt-2 pr-4">
                  {countdownUnitLabel}
                </p>
                {showHolidaysGreeting ? (
                  <FestiveHolidaySticker className="mt-2.5" />
                ) : null}
              </div>
            </div>
          ) : null}

          {/* Polo 2: Próximos Eventos (enxuto, cores do Calendário) */}
          <div className="flex-1 min-w-0 bg-paper px-3 py-2.5 md:px-4 md:py-3 flex flex-col justify-center">
            <div className="flex items-center justify-between gap-2 mb-2">
              <h2 className="text-xs font-black uppercase tracking-wider text-neutral-600 flex items-center gap-1.5">
                <CalendarIcon className="w-3.5 h-3.5 stroke-[2.5] text-blue-ink shrink-0" />
                <span>Próximos eventos</span>
              </h2>
              <button
                type="button"
                onClick={handleOpenCalendar}
                className="cursor-pointer inline-flex items-center gap-1.5 text-sm md:text-xs font-extrabold text-blue-ink hover:underline active:opacity-75 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-neo-blue rounded-lg py-1.5 px-2.5 -mr-2 md:py-0.5 md:px-1 md:-mr-1 md:gap-1"
              >
                <span className="md:hidden">Calendário</span>
                <span className="hidden md:inline">Ver calendário</span>
                <ArrowRight className="w-4 h-4 md:w-3.5 md:h-3.5 stroke-[2.5]" />
              </button>
            </div>

            {upcomingEvents.length === 0 ? (
              <button
                type="button"
                onClick={handleOpenCalendar}
                className="cursor-pointer w-full text-left px-3 py-2 rounded-lg border-2 border-dashed border-black/20 bg-canvas/50 hover:bg-canvas transition-colors text-xs font-bold text-neutral-600 flex items-center justify-between gap-2"
              >
                <span>Nenhum evento próximo no calendário</span>
                <span className="text-blue-ink font-extrabold shrink-0">
                  Abrir
                </span>
              </button>
            ) : (
              <>
                {/* Mobile: no máximo 2 linhas super enxutas */}
                <div className="md:hidden space-y-1.5">
                  {mobileEvents.map((evt) => {
                    const color = getCalendarEventColors(evt);
                    const effectiveDate = getEffectiveEventDate(evt, todayIso);
                    const dateLabel = formatShortDate(
                      effectiveDate,
                      todayIso,
                      tomorrowIso,
                    );
                    return (
                      <button
                        key={evt.id}
                        type="button"
                        onClick={handleOpenCalendar}
                        className={`cursor-pointer w-full text-left flex items-center gap-2 px-2.5 py-1.5 rounded-lg border-2 ${color.border} ${color.bg} transition-opacity active:opacity-80 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-neo-blue`}
                      >
                        <span
                          className={`text-xs font-black tabular-nums shrink-0 ${color.accentText}`}
                        >
                          {dateLabel}
                        </span>
                        <span className="text-xs font-extrabold text-black truncate flex-1 min-w-0">
                          {evt.title}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* Desktop: até 3 linhas compactas com badge de fonte e disciplina */}
                <div className="hidden md:block space-y-1.5">
                  {desktopEvents.map((evt) => {
                    const color = getCalendarEventColors(evt);
                    const effectiveDate = getEffectiveEventDate(evt, todayIso);
                    const dateLabel = formatShortDate(
                      effectiveDate,
                      todayIso,
                      tomorrowIso,
                    );
                    const courseDisplay = evt.courseName || evt.courseCode;

                    return (
                      <button
                        key={evt.id}
                        type="button"
                        onClick={handleOpenCalendar}
                        className={`cursor-pointer w-full text-left flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg border-2 ${color.border} ${color.bg} hover:brightness-[0.97] dark:hover:brightness-110 transition-all focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-neo-blue`}
                      >
                        <span
                          className={`text-xs font-black tabular-nums shrink-0 min-w-[48px] ${color.accentText}`}
                        >
                          {dateLabel}
                        </span>
                        <span className="text-xs font-extrabold text-black truncate min-w-0 flex-1">
                          {evt.title}
                        </span>
                        {courseDisplay ? (
                          <span
                            className="hidden md:inline text-xs font-bold text-neutral-700 truncate max-w-[50%] shrink text-right"
                            title={courseDisplay}
                          >
                            {courseDisplay}
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        </div>
      </section>

      {/* Bottom Sheet de Prazos Acadêmicos no mobile */}
      {showDeadlines ? (
        <BottomSheet
          open={deadlinesSheetOpen}
          onClose={() => setDeadlinesSheetOpen(false)}
          aria-label="Prazos acadêmicos"
        >
          <div className="px-4 max-h-[calc(85dvh-2rem)] overflow-y-auto overflow-x-hidden pb-[calc(1.25rem+env(safe-area-inset-bottom))] space-y-3">
            <div className="flex items-center gap-2 pb-2 border-b-2 border-black/10">
              <Info className="w-5 h-5 text-blue-ink stroke-[2.5] shrink-0" />
              <h2 className="text-base font-black text-black">
                Prazos acadêmicos • {semesterLabel}
              </h2>
            </div>
            {countdown ? (
              <p className="text-xs font-semibold text-neutral-700">
                {countdown.mode === "ending"
                  ? countdown.days === 0
                    ? "Hoje é o último dia letivo do semestre."
                    : `Restam ${countdown.days} ${countdown.days === 1 ? "dia" : "dias"} para o fim do semestre.`
                  : countdown.days === 1
                    ? "Falta 1 dia para o início do próximo semestre."
                    : `Faltam ${countdown.days} dias para o início do próximo semestre.`}
              </p>
            ) : null}
            {renderDeadlinesList()}
          </div>
        </BottomSheet>
      ) : null}
    </>
  );
};
