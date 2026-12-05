import React, { useEffect, useMemo, useState } from "react";
import { Save, Shuffle, Trash2 } from "lucide-react";
import { Badge, Button, Checkbox, SegmentedControl } from "@/components/ui";
import { FilterSelect } from "@/components/ui/filter-select";
import type { SemesterOption } from "@/core";
import type { GradeViewMode } from "@/hooks/useGrade";
import { SHIFT_OPTIONS, type ShiftCode } from "./types";

export interface GradeToolbarProps {
  activeMode: GradeViewMode;
  onModeChange: (mode: GradeViewMode) => void;
  currentSemesterLabel: string;
  currentEnrolledCount: number;
  currentEnrolledTotalHours: number;
  semesters: SemesterOption[];
  year: string;
  period: string;
  onSelectSemester: (year: string, period: string) => void;
  selectedShifts: readonly ShiftCode[];
  onToggleShift: (shift: ShiftCode) => void;
  selectedCount: number;
  isDirty: boolean;
  isSolving: boolean;
  isSaving: boolean;
  onGenerateCombinations: () => void;
  onSaveGrade: () => void;
  onClearGrade: () => void;
}

export const GradeToolbar: React.FC<GradeToolbarProps> = ({
  activeMode,
  onModeChange,
  currentSemesterLabel,
  currentEnrolledCount,
  currentEnrolledTotalHours,
  semesters,
  year,
  period,
  onSelectSemester,
  selectedShifts,
  onToggleShift,
  selectedCount,
  isDirty,
  isSolving,
  isSaving,
  onGenerateCombinations,
  onSaveGrade,
  onClearGrade,
}) => {
  const [confirmingClear, setConfirmingClear] = useState(false);
  const effectiveConfirmingClear =
    confirmingClear && selectedCount > 0 && activeMode === "plan";

  useEffect(() => {
    if (!effectiveConfirmingClear) return;
    const timer = window.setTimeout(() => setConfirmingClear(false), 3500);
    return () => window.clearTimeout(timer);
  }, [effectiveConfirmingClear]);

  const handleClearClick = () => {
    if (selectedCount === 0) return;
    if (!effectiveConfirmingClear) {
      setConfirmingClear(true);
      return;
    }
    setConfirmingClear(false);
    onClearGrade();
  };

  const semesterOptions = useMemo(
    () =>
      semesters.map((s) => ({
        value: `${s.year}-${s.period}`,
        label: `${s.year}.${s.period}`,
      })),
    [semesters],
  );

  const activeShiftSet = useMemo(
    () => new Set<ShiftCode>(selectedShifts),
    [selectedShifts],
  );

  return (
    <div className="bg-paper border-2 border-ink rounded-xl p-2.5 md:p-4 shadow-neo-sm md:shadow-[4px_4px_0px_0px_var(--neo-shadow)] space-y-2.5 md:space-y-4">
      {/* Linha 1: Contexto do semestre à esquerda | Segmented Control [ Grade Atual | Montar Grade ] à direita */}
      <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3">
        <div className="flex items-center gap-2 min-w-0 flex-wrap">
          {activeMode === "current" ? (
            <div className="inline-flex items-center h-9 px-1 text-xs sm:text-sm font-black text-black min-w-0">
              <span className="truncate">
                {currentSemesterLabel} • {currentEnrolledCount}{" "}
                {currentEnrolledCount === 1 ? "disciplina" : "disciplinas"}
                {currentEnrolledTotalHours > 0
                  ? ` (${currentEnrolledTotalHours}h)`
                  : ""}
              </span>
            </div>
          ) : (
            <>
              {semesterOptions.length > 1 ? (
                <FilterSelect
                  label="Semestre:"
                  inlineLabel
                  value={`${year}-${period}`}
                  options={semesterOptions}
                  align="start"
                  triggerClassName="h-9"
                  onChange={(val) => {
                    const [y, p] = val.split("-");
                    onSelectSemester(y, p);
                  }}
                />
              ) : (
                <div className="inline-flex items-center h-9 px-1 text-xs sm:text-sm font-black text-black">
                  <span>
                    Semestre: {year}.{period}
                  </span>
                </div>
              )}

              {isDirty ? (
                <Badge variant="yellow" size="sm">
                  Não salva
                </Badge>
              ) : null}
            </>
          )}
        </div>

        <SegmentedControl<GradeViewMode>
          ariaLabel="Modo de visualização da grade"
          size="sm"
          value={activeMode}
          onValueChange={(mode) => {
            if (mode !== "plan") setConfirmingClear(false);
            onModeChange(mode);
          }}
          className="w-full sm:w-auto shrink-0 [&>button]:whitespace-nowrap sm:[&>button]:px-3.5"
          options={[
            {
              value: "current",
              label: <span>Grade Atual</span>,
            },
            {
              value: "plan",
              label: (
                <>
                  <span>Montar Grade</span>
                  {selectedCount > 0 ? (
                    <span
                      className={`px-1.5 py-0.5 rounded-md text-[10px] font-black tabular-nums leading-none ${
                        activeMode === "plan"
                          ? "bg-white/20 text-white"
                          : "bg-neutral-200 dark:bg-neutral-300 text-black"
                      }`}
                    >
                      {selectedCount}
                    </span>
                  ) : null}
                </>
              ),
            },
          ]}
        />
      </div>

      {/* Linha 2 (Montar Grade): Turnos visíveis no mobile e desktop; ações completas no desktop (no mobile ficam no Bottom Sheet da grade) */}
      {activeMode === "plan" ? (
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5 md:gap-3 pt-1">
          <div
            role="group"
            aria-label="Turnos exibidos na grade"
            className="flex items-center gap-4 flex-wrap min-h-[32px] md:min-h-[36px]"
          >
            {SHIFT_OPTIONS.map((opt) => {
              const checked = activeShiftSet.has(opt.value);
              return (
                <label
                  key={opt.value}
                  className="cursor-pointer inline-flex items-center gap-2 text-xs font-bold text-black select-none"
                >
                  <Checkbox
                    checked={checked}
                    onCheckedChange={() => onToggleShift(opt.value)}
                    className="data-checked:bg-neo-blue data-checked:text-white hover:bg-neutral-100"
                  />
                  <span>{opt.label}</span>
                </label>
              );
            })}
          </div>

          <div className="hidden md:flex flex-wrap items-center gap-2 shrink-0">
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={onGenerateCombinations}
              disabled={selectedCount === 0 || isSolving}
              isLoading={isSolving}
              className="h-9 px-3.5 text-xs"
            >
              {!isSolving ? (
                <Shuffle className="w-3.5 h-3.5 stroke-[2.5]" />
              ) : null}
              <span>Gerar combinações</span>
            </Button>

            <Button
              type="button"
              variant="accent"
              size="sm"
              onClick={onSaveGrade}
              disabled={isSaving}
              isLoading={isSaving}
              className="h-9 px-3.5 text-xs"
            >
              {!isSaving ? <Save className="w-3.5 h-3.5 stroke-[2.5]" /> : null}
              <span>Salvar</span>
            </Button>

            <Button
              type="button"
              variant={effectiveConfirmingClear ? "destructive" : "outline"}
              size="sm"
              onClick={handleClearClick}
              disabled={selectedCount === 0}
              aria-label={
                effectiveConfirmingClear
                  ? "Confirmar limpeza da grade"
                  : "Limpar turmas da grade"
              }
              className="h-9 px-3 text-xs"
            >
              <Trash2 className="w-3.5 h-3.5 stroke-[2.5]" />
              <span>Limpar</span>
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
};
