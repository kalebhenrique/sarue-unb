import { forwardRef, memo, useEffect, useMemo, useState } from "react";
import {
  Badge,
  Card,
  Button,
  Tooltip,
  TooltipTrigger,
  TooltipContent,
} from "@/components/ui";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import {
  Download,
  FileText,
  Share2,
  AlertTriangle,
  Lock,
  LockOpen,
  Shuffle,
  Save,
  Trash2,
  X,
} from "lucide-react";
import type { ScrapedClass } from "@/core";
import { slotKey } from "@/core";
import {
  DAYS_HEADER,
  TIME_ROWS,
  DISCIPLINE_COLORS,
  type DisciplineColor,
  type ShiftCode,
} from "./types";

export interface ScheduleTimetableProps {
  conflicts: string[];
  selectedClasses: ScrapedClass[];
  slotOccupancy: Map<string, ScrapedClass[]>;
  disciplineColorMap: Map<string, DisciplineColor>;
  year: string;
  period: string;
  titleOverride?: string;
  pendingClassIds?: ReadonlySet<string>;
  onDownloadPng: () => void;
  isExportingPng: boolean;
  onDownloadReceipt?: () => void;
  isDownloadingReceipt?: boolean;
  /** Quando renderizado dentro de um BottomSheet mobile, suprime sombras de elevação. */
  inSheet?: boolean;
  /** Habilita edição direta (bloqueio de células, remoção na legenda e ações mobile no BottomSheet). */
  editable?: boolean;
  blockedSlots?: ReadonlySet<string>;
  onToggleBlockedSlot?: (day: number, globalSlotIndex: number) => void;
  onToggleBlockedDay?: (day: number) => void;
  onToggleBlockedTimeRow?: (globalSlotIndex: number) => void;
  lockedClassIds?: ReadonlySet<string>;
  onToggleLockedClass?: (classId: string) => void;
  selectedShifts?: readonly ShiftCode[];
  onGenerateCombinations?: () => void;
  isSolving?: boolean;
  onSaveGrade?: () => void;
  isSaving?: boolean;
  isDirty?: boolean;
  onClearGrade?: () => void;
  onRemoveClass?: (classId: string) => void;
}

const DEFAULT_SHIFTS: readonly ShiftCode[] = ["M", "T", "N"];

const BLOCKED_CELL_STRIPE_STYLE = {
  backgroundImage:
    "repeating-linear-gradient(-45deg, transparent, transparent 5px, rgba(128, 128, 128, 0.14) 5px, rgba(128, 128, 128, 0.14) 10px)",
} as const;

const semesterLabel = (year: string, period: string) => {
  if (period === "1") return `1º semestre de ${year}`;
  if (period === "4") return `Férias de Verão de ${year}`;
  return `2º semestre de ${year}`;
};

export const ScheduleTimetable = memo(
  forwardRef<HTMLDivElement, ScheduleTimetableProps>(
    (
      {
        conflicts,
        selectedClasses,
        slotOccupancy,
        disciplineColorMap,
        year,
        period,
        titleOverride,
        pendingClassIds,
        onDownloadPng,
        isExportingPng,
        onDownloadReceipt,
        isDownloadingReceipt = false,
        inSheet = false,
        editable = false,
        blockedSlots,
        onToggleBlockedSlot,
        onToggleBlockedDay,
        onToggleBlockedTimeRow,
        lockedClassIds,
        onToggleLockedClass,
        selectedShifts = DEFAULT_SHIFTS,
        onGenerateCombinations,
        isSolving = false,
        onSaveGrade,
        isSaving = false,
        isDirty = false,
        onClearGrade,
        onRemoveClass,
      },
      ref,
    ) => {
      const disableTooltips = useMediaQuery("(max-width: 767px), (hover: none)");
      const [confirmingClear, setConfirmingClear] = useState(false);
      const effectiveConfirmingClear =
        confirmingClear && selectedClasses.length > 0;

      useEffect(() => {
        if (!effectiveConfirmingClear) return;
        const timer = window.setTimeout(() => setConfirmingClear(false), 3500);
        return () => window.clearTimeout(timer);
      }, [effectiveConfirmingClear]);

      const handleClearClick = () => {
        if (selectedClasses.length === 0 || !onClearGrade) return;
        if (!effectiveConfirmingClear) {
          setConfirmingClear(true);
          return;
        }
        setConfirmingClear(false);
        onClearGrade();
      };

      const activeShiftSet = useMemo(
        () => new Set<ShiftCode>(selectedShifts.length > 0 ? selectedShifts : DEFAULT_SHIFTS),
        [selectedShifts],
      );

      const activeSlots = useMemo(
        () =>
          new Set(
            selectedClasses.flatMap((c) =>
              c.scheduleSlots.map((slot) => slot.globalSlotIndex),
            ),
          ),
        [selectedClasses],
      );

      const hasSaturdayActivity = useMemo(
        () =>
          selectedClasses.some((c) =>
            c.scheduleSlots.some((slot) => slot.day === 7),
          ),
        [selectedClasses],
      );

      const visibleDays = useMemo(
        () =>
          hasSaturdayActivity
            ? DAYS_HEADER
            : DAYS_HEADER.filter((d) => d.id !== 7),
        [hasSaturdayActivity],
      );

      const blockedSlotRowIndices = useMemo(() => {
        const set = new Set<number>();
        if (!blockedSlots || blockedSlots.size === 0) return set;
        const dayIds = new Set(visibleDays.map((d) => d.id));
        for (const key of blockedSlots) {
          const [dayStr, slotStr] = key.split("-");
          const day = Number(dayStr);
          const slotIndex = Number(slotStr);
          if (dayIds.has(day) && Number.isInteger(slotIndex)) {
            set.add(slotIndex);
          }
        }
        return set;
      }, [blockedSlots, visibleDays]);

      const visibleTimeRows = useMemo(() => {
        if (editable) {
          if (activeSlots.size > 0 || blockedSlotRowIndices.size > 0) {
            return TIME_ROWS.filter(
              (row) =>
                activeSlots.has(row.globalIndex) ||
                blockedSlotRowIndices.has(row.globalIndex),
            );
          }
          return TIME_ROWS.filter((row) =>
            activeShiftSet.has(row.shift as ShiftCode),
          );
        }
        if (selectedClasses.length > 0) {
          return TIME_ROWS.filter((row) => activeSlots.has(row.globalIndex));
        }
        return TIME_ROWS;
      }, [
        editable,
        activeShiftSet,
        activeSlots,
        blockedSlotRowIndices,
        selectedClasses.length,
      ]);

      const gridColsClass =
        visibleDays.length === 5
          ? "grid-cols-[66px_repeat(5,minmax(78px,1fr))] sm:grid-cols-[88px_repeat(5,minmax(0,1fr))]"
          : "grid-cols-[66px_repeat(6,minmax(78px,1fr))] sm:grid-cols-[88px_repeat(6,minmax(0,1fr))]";

      const conflictIndicator =
        conflicts.length > 0 && selectedClasses.length > 0 ? (
          <Tooltip open={disableTooltips ? false : undefined}>
            <TooltipTrigger
              aria-label={`Conflito de horário (${conflicts.length})`}
              className="flex h-7 w-7 items-center justify-center cursor-help rounded-md shrink-0 text-ink-error focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-neo-blue"
            >
              <AlertTriangle className="w-3.5 h-3.5 stroke-[2.5]" />
            </TooltipTrigger>
            <TooltipContent className="max-w-[260px] text-left space-y-1">
              <p className="text-xs font-extrabold text-black">
                Conflito de horário ({conflicts.length})
              </p>
              <ul className="list-disc pl-3.5 space-y-0.5">
                {conflicts.slice(0, 5).map((conf, i) => (
                  <li key={i}>{conf}</li>
                ))}
              </ul>
              {conflicts.length > 5 ? (
                <p>+ {conflicts.length - 5} outros</p>
              ) : null}
              <p>
                Remova uma das turmas conflitantes ou clique em &quot;Gerar
                combinações&quot;.
              </p>
            </TooltipContent>
          </Tooltip>
        ) : null;

      return (
        <Card
          className={`p-3 sm:p-4 space-y-3 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-neo-blue ${
            inSheet ? "shadow-none!" : ""
          }`}
          role="region"
          aria-label="Grade horária semanal"
          tabIndex={0}
          ref={ref}
        >
          {/* Cabeçalho Desktop (também usado na exportação PNG via .export-only-block) */}
          <div className="hidden md:block export-only-block">
            <div className="flex items-center justify-between gap-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <img
                  src="/sarue-logo.png"
                  alt=""
                  aria-hidden="true"
                  className="w-9 h-9 rounded-xl border-2 border-ink shrink-0 object-cover select-none pointer-events-none shadow-none"
                />
                <div className="min-w-0">
                  <h3 className="text-sm font-black uppercase text-blue-ink tracking-tight truncate">
                    Universidade de Brasília
                  </h3>
                  <p className="text-[11px] font-bold text-black mt-0.5 truncate">
                    {titleOverride ?? (editable ? "Planejamento" : "Grade Atual")} •{" "}
                    {semesterLabel(year, period)}
                    {selectedClasses.length > 0
                      ? ` • ${selectedClasses.length} ${
                          selectedClasses.length === 1
                            ? "disciplina"
                            : "disciplinas"
                        }`
                      : ""}
                  </p>
                </div>
              </div>

              <div className="no-export flex items-center gap-2 shrink-0">
                {conflictIndicator}

                {onDownloadReceipt ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={onDownloadReceipt}
                    disabled={isDownloadingReceipt}
                    isLoading={isDownloadingReceipt}
                    title={
                      disableTooltips
                        ? undefined
                        : "Baixar comprovante de matrícula em PDF"
                    }
                    aria-label="Baixar comprovante de matrícula em PDF"
                    className={`h-8 px-3 text-xs rounded-xl ${
                      inSheet ? "shadow-none!" : ""
                    }`}
                  >
                    {!isDownloadingReceipt ? (
                      <FileText className="w-3.5 h-3.5 stroke-[2.5]" />
                    ) : null}
                    <span>Comprovante</span>
                  </Button>
                ) : null}

                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={onDownloadPng}
                  disabled={selectedClasses.length === 0 || isExportingPng}
                  isLoading={isExportingPng}
                  title={disableTooltips ? undefined : "Baixar grade em PNG"}
                  aria-label="Baixar grade em PNG"
                  className={`h-8 px-3 text-xs rounded-xl ${
                    inSheet ? "shadow-none!" : ""
                  }`}
                >
                  {!isExportingPng ? (
                    <Download className="w-3.5 h-3.5 stroke-[2.5]" />
                  ) : null}
                  <span>Baixar PNG</span>
                </Button>
              </div>

              <span className="hidden export-only text-xs font-black text-blue-ink tracking-tight shrink-0">
                sarue.app.br
              </span>
            </div>
          </div>

          {/* Cabeçalho Mobile (< md) */}
          <div className="md:hidden no-export space-y-2.5">
            {/* Linha 1: Título + semestre à esquerda | Compartilhar + Limpar à direita */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <h3 className="text-sm font-black text-black leading-none whitespace-nowrap">
                  {titleOverride ?? (editable ? "Planejamento" : "Grade Atual")}
                </h3>
                <span
                  aria-hidden="true"
                  className="text-xs font-black text-neutral-400 leading-none select-none"
                >
                  •
                </span>
                <span className="text-sm font-black text-blue-ink tabular-nums leading-none shrink-0">
                  {year}.{period}
                </span>
                {conflictIndicator}
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {onDownloadReceipt ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    onClick={onDownloadReceipt}
                    disabled={isDownloadingReceipt}
                    isLoading={isDownloadingReceipt}
                    aria-label="Baixar comprovante de matrícula em PDF"
                    title={
                      disableTooltips
                        ? undefined
                        : "Baixar comprovante de matrícula em PDF"
                    }
                    className="h-8 w-8 p-0 rounded-xl"
                  >
                    {!isDownloadingReceipt ? (
                      <FileText className="w-3.5 h-3.5 stroke-[2.5]" />
                    ) : null}
                  </Button>
                ) : null}

                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  onClick={onDownloadPng}
                  disabled={selectedClasses.length === 0 || isExportingPng}
                  isLoading={isExportingPng}
                  aria-label="Compartilhar grade em PNG"
                  title={disableTooltips ? undefined : "Compartilhar grade em PNG"}
                  className="h-8 w-8 p-0 rounded-xl"
                >
                  {!isExportingPng ? (
                    <Share2 className="w-3.5 h-3.5 stroke-[2.5]" />
                  ) : null}
                </Button>

                {editable && onClearGrade ? (
                  <Button
                    type="button"
                    variant={effectiveConfirmingClear ? "destructive" : "outline"}
                    size="icon"
                    onClick={handleClearClick}
                    disabled={selectedClasses.length === 0}
                    aria-label={
                      effectiveConfirmingClear
                        ? "Confirmar limpeza da grade"
                        : "Limpar grade"
                    }
                    title={
                      disableTooltips
                        ? undefined
                        : effectiveConfirmingClear
                          ? "Clique novamente para limpar"
                          : "Limpar grade"
                    }
                    className="h-8 w-8 p-0 rounded-xl"
                  >
                    <Trash2 className="w-3.5 h-3.5 stroke-[2.5]" />
                  </Button>
                ) : null}
              </div>
            </div>

            {/* Linha 2 (apenas modo Montar Grade dentro do Bottom Sheet): Gerar e Salvar */}
            {editable ? (
              <div className="flex items-center gap-2">
                {onGenerateCombinations ? (
                  <Button
                    type="button"
                    variant="primary"
                    onClick={onGenerateCombinations}
                    disabled={selectedClasses.length === 0 || isSolving}
                    isLoading={isSolving}
                    className="h-9 flex-1 min-w-0 px-2.5 text-xs rounded-xl"
                  >
                    {!isSolving ? (
                      <Shuffle className="w-3.5 h-3.5 stroke-[2.5] shrink-0" />
                    ) : null}
                    <span>Gerar</span>
                  </Button>
                ) : null}

                {onSaveGrade ? (
                  <Button
                    type="button"
                    variant="accent"
                    onClick={onSaveGrade}
                    disabled={isSaving || !isDirty}
                    isLoading={isSaving}
                    className="h-9 flex-1 min-w-0 px-2.5 text-xs rounded-xl"
                  >
                    {!isSaving ? (
                      <Save className="w-3.5 h-3.5 stroke-[2.5] shrink-0" />
                    ) : null}
                    <span>Salvar</span>
                  </Button>
                ) : null}
              </div>
            ) : null}
          </div>

          {/* Grade rolável apenas na tabela de horários, mantendo coluna de Horário fixa */}
          <div className="overflow-x-auto -mx-1 px-1 pb-1">
            <div
              data-timetable-grid="true"
              data-days={visibleDays.length}
              className="min-w-fit"
            >
              {/* Cabeçalho dos Dias da Semana */}
              <div
                className={`grid ${gridColsClass} gap-1 sm:gap-1.5 pb-2 border-b-2 border-black/15 text-center text-xs font-black uppercase text-black`}
              >
                <div className="sticky left-0 z-10 bg-paper p-1.5 text-[11px] font-black uppercase tracking-wider text-neutral-600 flex items-center justify-center">
                  Horário
                </div>
                {visibleDays.map((day) =>
                  editable && onToggleBlockedDay ? (
                    <button
                      key={day.id}
                      type="button"
                      onClick={() => onToggleBlockedDay(day.id)}
                      title={
                        disableTooltips
                          ? undefined
                          : `Bloquear ou desbloquear toda ${day.label}`
                      }
                      aria-label={`Bloquear ou desbloquear toda ${day.label}`}
                      className="cursor-pointer p-1.5 bg-neutral-100 hover:bg-neutral-200 border-2 border-ink rounded-lg transition-colors flex items-center justify-center"
                    >
                      <span>{day.short}</span>
                    </button>
                  ) : (
                    <div
                      key={day.id}
                      className="p-1.5 bg-neutral-100 border-2 border-ink rounded-lg"
                    >
                      <span>{day.short}</span>
                    </div>
                  ),
                )}
              </div>

              {/* Linhas de Horários */}
              <div className="divide-y-2 divide-black/10 mt-1">
                {visibleTimeRows.map((timeRow, idx) => {
                  const isShiftStart =
                    idx > 0 && visibleTimeRows[idx - 1].shift !== timeRow.shift;
                  const hasActiveClass = activeSlots.has(timeRow.globalIndex);

                  return (
                    <div
                      key={`${timeRow.shift}-${timeRow.period}`}
                      data-timetable-row="true"
                      data-shift={timeRow.shift}
                      data-has-class={hasActiveClass ? "true" : "false"}
                      className={`grid ${gridColsClass} gap-1 sm:gap-1.5 py-1 items-stretch ${
                        isShiftStart
                          ? "mt-1.5 pt-1.5 border-t-2 border-black/20"
                          : ""
                      }`}
                    >
                      {/* Faixa horária fixa na esquerda durante scroll horizontal */}
                      <div className="sticky left-0 z-10 bg-paper pr-0.5 flex">
                        {editable && onToggleBlockedTimeRow ? (
                          <button
                            type="button"
                            onClick={() =>
                              onToggleBlockedTimeRow(timeRow.globalIndex)
                            }
                            title={
                              disableTooltips
                                ? undefined
                                : `Bloquear ou desbloquear ${timeRow.shift}${timeRow.period} em toda a semana`
                            }
                            aria-label={`Bloquear ou desbloquear ${timeRow.shift}${timeRow.period} em toda a semana`}
                            className="cursor-pointer w-full flex flex-col justify-center items-center text-[10px] sm:text-[11px] font-mono font-bold text-neutral-600 bg-neutral-50 hover:bg-neutral-200 rounded border border-black/15 px-1 sm:px-2 py-1 transition-colors"
                          >
                            <span className="font-black text-black">
                              {timeRow.shift}
                              {timeRow.period}
                            </span>
                            <span className="text-[10px] sm:text-[11px] tracking-tight whitespace-nowrap">
                              {timeRow.range}
                            </span>
                          </button>
                        ) : (
                          <div className="w-full flex flex-col justify-center items-center text-[10px] sm:text-[11px] font-mono font-bold text-neutral-600 bg-neutral-50 rounded border border-black/15 px-1 sm:px-2 py-1">
                            <span className="font-black text-black">
                              {timeRow.shift}
                              {timeRow.period}
                            </span>
                            <span className="text-[10px] sm:text-[11px] tracking-tight whitespace-nowrap">
                              {timeRow.range}
                            </span>
                          </div>
                        )}
                      </div>

                      {/* Células dos dias */}
                      {visibleDays.map((day) => {
                        const cellKey = slotKey(day.id, timeRow.globalIndex);
                        const classesInSlot = slotOccupancy.get(cellKey) || [];
                        const isConflictSlot = classesInSlot.length > 1;
                        const isBlocked = Boolean(blockedSlots?.has(cellKey));

                        if (classesInSlot.length === 0) {
                          if (editable && onToggleBlockedSlot) {
                            return (
                              <button
                                key={day.id}
                                type="button"
                                aria-pressed={isBlocked}
                                aria-label={
                                  isBlocked
                                    ? `Desbloquear ${day.label} ${timeRow.shift}${timeRow.period} (${timeRow.range})`
                                    : `Bloquear ${day.label} ${timeRow.shift}${timeRow.period} (${timeRow.range})`
                                }
                                title={
                                  disableTooltips
                                    ? undefined
                                    : isBlocked
                                      ? "Horário bloqueado (clique para liberar)"
                                      : "Clique para bloquear este horário"
                                }
                                onClick={() =>
                                  onToggleBlockedSlot(
                                    day.id,
                                    timeRow.globalIndex,
                                  )
                                }
                                style={isBlocked ? BLOCKED_CELL_STRIPE_STYLE : undefined}
                                className={`group/cell relative min-h-[46px] rounded-lg border transition-colors cursor-pointer flex items-center justify-center focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-neo-blue ${
                                  isBlocked
                                    ? "border-2 border-neutral-400 dark:border-neutral-500 bg-neutral-200/80 hover:bg-neutral-200"
                                    : "border-dashed border-black/15 bg-neutral-50 hover:border-ink/40 hover:bg-neutral-100"
                                }`}
                              >
                                {isBlocked ? (
                                  <Lock className="no-export w-3.5 h-3.5 stroke-[2.5] text-neutral-500" />
                                ) : (
                                  <LockOpen className="no-export w-3.5 h-3.5 stroke-[2.5] text-neutral-400 opacity-0 group-hover/cell:opacity-100 transition-opacity" />
                                )}
                              </button>
                            );
                          }
                          return (
                            <div
                              key={day.id}
                              className="min-h-[46px] rounded-lg border border-dashed border-black/15 bg-neutral-50"
                            />
                          );
                        }

                        if (isConflictSlot) {
                          return (
                            <div
                              key={day.id}
                              className={`min-h-[46px] p-1 rounded-lg border-2 border-neo-danger bg-pastel-red text-ink-error flex flex-col justify-center items-center text-center focus:outline-hidden focus-visible:ring-2 focus-visible:ring-neo-danger ${
                                inSheet
                                  ? "shadow-none"
                                  : "shadow-[1px_1px_0px_0px_var(--neo-shadow)]"
                              }`}
                              role="img"
                              aria-label={`Conflito entre ${classesInSlot.map((c) => c.disciplineCode).join(" e ")}`}
                              tabIndex={0}
                              title={
                                disableTooltips
                                  ? undefined
                                  : `Conflito: ${classesInSlot.map((c) => c.disciplineCode).join(" vs ")}`
                              }
                            >
                              <span className="text-[11px] font-black uppercase">
                                Conflito!
                              </span>
                              <span className="text-[11px] font-bold truncate max-w-full">
                                {classesInSlot
                                  .map((c) => c.disciplineCode)
                                  .join("/")}
                              </span>
                            </div>
                          );
                        }

                        const c = classesInSlot[0];
                        const color =
                          disciplineColorMap.get(c.disciplineCode) ||
                          DISCIPLINE_COLORS[0];
                        const isClassLocked = Boolean(lockedClassIds?.has(c.id));

                        if (editable && onToggleLockedClass) {
                          return (
                            <button
                              key={day.id}
                              type="button"
                              aria-pressed={isClassLocked}
                              onClick={() => onToggleLockedClass(c.id)}
                              aria-label={`${c.disciplineCode}, Turma ${c.classCode}, ${c.disciplineName}, Sala ${c.classroom}${isClassLocked ? " • Turma fixada nas combinações (clique para liberar)" : " (clique para fixar esta turma nas combinações)"}${isBlocked ? " • Horário bloqueado" : ""}`}
                              title={
                                disableTooltips
                                  ? undefined
                                  : `${c.disciplineCode} - ${c.disciplineName} (Turma ${c.classCode}) - Sala: ${c.classroom}${isClassLocked ? " • Turma fixada (clique para destravar)" : " • Clique para fixar esta turma"}`
                              }
                              className={`group/class relative min-h-[46px] p-1 sm:p-1.5 rounded-lg border-2 ${color.border} ${color.bg} flex flex-col justify-between text-left overflow-hidden cursor-pointer transition-[box-shadow,filter] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-neo-blue ${
                                isClassLocked
                                  ? "ring-1 ring-inset ring-ink/35"
                                  : "hover:brightness-95"
                              }`}
                            >
                              {isBlocked && !isClassLocked ? (
                                <span
                                  aria-hidden="true"
                                  className="no-export absolute bottom-0.5 right-0.5 w-4 h-4 rounded-sm bg-neutral-200 text-neutral-700 border border-ink flex items-center justify-center"
                                >
                                  <Lock className="w-2.5 h-2.5 stroke-[2.5]" />
                                </span>
                              ) : null}
                              <div className="flex items-center justify-between gap-1 text-[11px] font-black leading-none w-full">
                                <span className={`${color.text} truncate`}>
                                  {c.disciplineCode}
                                </span>
                                <span className="inline-flex items-center gap-0.5 text-black shrink-0 text-[10px] sm:text-[11px]">
                                  {isClassLocked ? (
                                    <Lock className="no-export w-2.5 h-2.5 stroke-[2.75] text-black shrink-0" />
                                  ) : (
                                    <LockOpen className="no-export w-2.5 h-2.5 stroke-[2.5] text-neutral-500 opacity-0 group-hover/class:opacity-100 transition-opacity shrink-0" />
                                  )}
                                  <span>T{c.classCode}</span>
                                </span>
                              </div>
                              <span className="text-[10px] sm:text-[11px] font-semibold text-neutral-800 truncate w-full">
                                {c.classroom}
                              </span>
                            </button>
                          );
                        }

                        const isPendingClass = Boolean(pendingClassIds?.has(c.id));

                        return (
                          <div
                            key={day.id}
                            className={`relative min-h-[46px] p-1 sm:p-1.5 rounded-lg border-2 ${color.border} ${color.bg} flex flex-col justify-between overflow-hidden focus:outline-hidden focus-visible:ring-2 focus-visible:ring-neo-blue ${
                              isPendingClass ? "border-dashed opacity-85" : ""
                            }`}
                            tabIndex={0}
                            role="img"
                            aria-label={`${c.disciplineCode}, Turma ${c.classCode}, ${c.disciplineName}, Sala ${c.classroom}${isPendingClass ? " • Em processamento" : ""}`}
                            title={
                              disableTooltips
                                ? undefined
                                : `${c.disciplineCode} - ${c.disciplineName} (Turma ${c.classCode}) - Sala: ${c.classroom}${isPendingClass ? " • Em processamento" : ""}`
                            }
                          >
                            <div className="flex items-center justify-between gap-1 text-[11px] font-black leading-none">
                              <span className={`${color.text} truncate`}>
                                {c.disciplineCode}
                              </span>
                              <span className="text-black shrink-0 text-[10px] sm:text-[11px]">
                                T{c.classCode}
                              </span>
                            </div>
                            <span className="text-[10px] sm:text-[11px] font-semibold text-neutral-800 truncate">
                              {isPendingClass ? "Em processamento" : c.classroom}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Legenda das Disciplinas (com botão discreto de remoção no modo editável) */}
          {selectedClasses.length > 0 ? (
            <div className="pt-3 border-t-2 border-black/15">
              <span className="text-[11px] font-black uppercase text-black block mb-1.5">
                Legenda das disciplinas
              </span>
              <div
                data-timetable-legend="true"
                className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 sm:gap-2"
              >
                {selectedClasses.map((cls) => {
                  const color =
                    disciplineColorMap.get(cls.disciplineCode) ||
                    DISCIPLINE_COLORS[0];
                  return (
                    <div
                      key={cls.id}
                      className="flex items-center gap-2 p-1.5 sm:px-2.5 bg-neutral-50 border border-black/20 rounded-lg text-[11px]"
                    >
                      <span
                        className="w-3 h-3 rounded-full border border-ink shrink-0"
                        style={{ backgroundColor: color.hex }}
                      />
                      <div className="min-w-0 flex-1 leading-snug">
                        <span className="font-black text-black">
                          {cls.disciplineCode} – {cls.disciplineName} (T
                          {cls.classCode})
                        </span>
                        {pendingClassIds?.has(cls.id) ? (
                          <Badge variant="yellow" size="sm" className="ml-1.5 align-middle">
                            Em processamento
                          </Badge>
                        ) : null}
                        {cls.teachers.length > 0 || cls.classroom ? (
                          <span className="text-neutral-600 font-semibold">
                            {cls.teachers.length > 0
                              ? ` • ${cls.teachers.join(", ")}`
                              : ""}
                            {cls.classroom ? ` • ${cls.classroom}` : ""}
                          </span>
                        ) : null}
                      </div>
                      {editable && onToggleLockedClass ? (
                        <button
                          type="button"
                          aria-pressed={Boolean(lockedClassIds?.has(cls.id))}
                          onClick={() => onToggleLockedClass(cls.id)}
                          aria-label={
                            lockedClassIds?.has(cls.id)
                              ? `Desafixar ${cls.disciplineCode} (T${cls.classCode})`
                              : `Fixar ${cls.disciplineCode} (T${cls.classCode}) ao gerar combinações`
                          }
                          title={
                            disableTooltips
                              ? undefined
                              : lockedClassIds?.has(cls.id)
                                ? "Turma fixada (clique para destravar)"
                                : "Fixar esta turma ao gerar combinações"
                          }
                          className={`no-export cursor-pointer p-1.5 rounded-md transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-neo-blue shrink-0 ${
                            lockedClassIds?.has(cls.id)
                              ? "text-black bg-neutral-200 border border-black/25 hover:bg-neutral-300"
                              : "text-neutral-500 hover:text-black hover:bg-neutral-200/70"
                          }`}
                        >
                          {lockedClassIds?.has(cls.id) ? (
                            <Lock className="w-3.5 h-3.5 stroke-[2.5]" />
                          ) : (
                            <LockOpen className="w-3.5 h-3.5 stroke-[2.5]" />
                          )}
                        </button>
                      ) : null}
                      {editable && onRemoveClass ? (
                        <button
                          type="button"
                          onClick={() => onRemoveClass(cls.id)}
                          aria-label={`Remover ${cls.disciplineCode} (T${cls.classCode})`}
                          title={
                            disableTooltips
                              ? undefined
                              : `Remover ${cls.disciplineCode}`
                          }
                          className="no-export cursor-pointer p-1.5 -mr-0.5 rounded-md text-neutral-500 hover:text-ink-error hover:bg-pastel-red/70 transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-neo-blue shrink-0"
                        >
                          <X className="w-3.5 h-3.5 stroke-[2.5]" />
                        </button>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </div>
          ) : null}
        </Card>
      );
    },
  ),
);

ScheduleTimetable.displayName = "ScheduleTimetable";
