import React, { useEffect, useMemo, useState } from "react";
import { Save, Shuffle, Sparkles, Trash2 } from "lucide-react";
import { Badge, Button, SegmentedControl } from "@/components/ui";
import { FilterSelect } from "@/components/ui/filter-select";
import type { SemesterOption } from "@/core";
import type { GradeViewMode } from "@/hooks/useGrade";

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
  selectedCount: number;
  isDirty: boolean;
  isSolving: boolean;
  isSaving: boolean;
  onOpenSuggest: () => void;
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
  selectedCount,
  isDirty,
  isSolving,
  isSaving,
  onOpenSuggest,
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

  return (
    <div className="bg-paper border-2 border-ink rounded-lg p-2.5 md:p-4 shadow-(--neo-card-shadow-sm) md:shadow-(--neo-card-shadow) space-y-2.5 md:space-y-4">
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

      {/* Linha 2 (Montar Grade): Sugerir Grade no lugar dos turnos; ações completas no desktop (Salvar e Limpar apenas com ícones) */}
      {activeMode === "plan" ? (
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5 md:gap-3 pt-1">
          <Button
            type="button"
            variant="primary"
            size="sm"
            onClick={onOpenSuggest}
            className="h-9 px-3.5 text-xs w-full md:w-auto shrink-0"
          >
            <Sparkles className="w-3.5 h-3.5 stroke-[2.5]" />
            <span>Sugerir Grade</span>
          </Button>

          <div className="hidden md:flex flex-wrap items-center gap-2 shrink-0">
            <Button
              type="button"
              variant="outline"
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
              variant="outline"
              size="icon"
              onClick={onSaveGrade}
              disabled={isSaving || !isDirty}
              isLoading={isSaving}
              aria-label={
                isDirty ? "Salvar grade" : "Sem alterações para salvar"
              }
              title={isDirty ? "Salvar grade" : "Sem alterações para salvar"}
              className="h-9 w-9 p-0"
            >
              {!isSaving ? <Save className="w-4 h-4 stroke-[2.5]" /> : null}
            </Button>

            <Button
              type="button"
              variant={effectiveConfirmingClear ? "destructive" : "outline"}
              size="icon"
              onClick={handleClearClick}
              disabled={selectedCount === 0}
              aria-label={
                effectiveConfirmingClear
                  ? "Confirmar limpeza da grade"
                  : "Limpar turmas da grade"
              }
              title={
                effectiveConfirmingClear
                  ? "Clique novamente para limpar"
                  : "Limpar turmas da grade"
              }
              className="h-9 w-9 p-0"
            >
              <Trash2 className="w-4 h-4 stroke-[2.5]" />
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
};
