import React, { useMemo, useState } from "react";
import { Sparkles, Check, Info } from "lucide-react";
import {
  Button,
  Card,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  NumberInput,
  Switch,
} from "@/components/ui";
import {
  countSelectedDayShifts,
  suggestSchedules,
  type DayShiftSelection,
  type ScrapedClass,
  type ScrapedDiscipline,
  type ShiftLetter,
  type SuggestedSchedule,
} from "@/core";
import type { CurriculumDisciplineMeta } from "@/hooks/useGrade";
import { DayShiftMatrix } from "./DayShiftMatrix";

export interface ScheduleSuggestDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  allDisciplines: ScrapedDiscipline[];
  selectedClasses: ScrapedClass[];
  blockedSlots: ReadonlySet<string>;
  selectedShifts: readonly ShiftLetter[];
  curriculumMetaByCode: Map<string, CurriculumDisciplineMeta>;
  hasCourseProfile: boolean;
  onApplySuggestion: (
    nextClasses: ScrapedClass[],
    addedCount: number,
    suggestionNumber: number,
  ) => void;
}

function buildInitialMatrix(shifts: readonly ShiftLetter[]): DayShiftSelection {
  const base: ShiftLetter[] = shifts.length > 0 ? [...shifts] : ["M", "T"];
  return {
    2: [...base],
    3: [...base],
    4: [...base],
    5: [...base],
    6: [...base],
    7: [],
  };
}

function summarizeClassSchedule(cls: ScrapedClass): string {
  if (cls.scheduleDescription) return cls.scheduleDescription;
  return cls.scheduleCode;
}

export const ScheduleSuggestDialog: React.FC<ScheduleSuggestDialogProps> = ({
  open,
  onOpenChange,
  allDisciplines,
  selectedClasses,
  blockedSlots,
  selectedShifts,
  curriculumMetaByCode,
  hasCourseProfile,
  onApplySuggestion,
}) => {
  const [dayShifts, setDayShifts] = useState<DayShiftSelection>(() =>
    buildInitialMatrix(selectedShifts),
  );
  const [includeMandatory, setIncludeMandatory] = useState(true);
  const [includeElective, setIncludeElective] = useState(true);
  const [maxNewDisciplines, setMaxNewDisciplines] = useState(4);
  const [pendingApply, setPendingApply] = useState<{
    suggestion: SuggestedSchedule;
    number: number;
  } | null>(null);

  const [wasOpen, setWasOpen] = useState(open);
  if (open && !wasOpen) {
    setWasOpen(true);
    setDayShifts(buildInitialMatrix(selectedShifts));
    setPendingApply(null);
  } else if (!open && wasOpen) {
    setWasOpen(false);
    setPendingApply(null);
  }

  const activeCellsCount = countSelectedDayShifts(dayShifts);

  const suggestions = useMemo<SuggestedSchedule[]>(() => {
    if (!open || activeCellsCount === 0) return [];
    return suggestSchedules({
      disciplines: allDisciplines,
      existingClasses: [],
      blockedSlots,
      allowedDayShifts: dayShifts,
      includeMandatory: hasCourseProfile ? includeMandatory : true,
      includeElective: hasCourseProfile ? includeElective : true,
      maxNewDisciplines,
      metaByCode: curriculumMetaByCode,
      maxSuggestions: 5,
    });
  }, [
    open,
    activeCellsCount,
    allDisciplines,
    blockedSlots,
    dayShifts,
    includeMandatory,
    includeElective,
    maxNewDisciplines,
    curriculumMetaByCode,
    hasCourseProfile,
  ]);

  const emptyReason = useMemo(() => {
    if (activeCellsCount === 0) {
      return "Marque pelo menos um turno livre acima para gerar sugestões.";
    }
    if (hasCourseProfile && !includeMandatory && !includeElective) {
      return "Ative Obrigatórias ou Optativas para buscar disciplinas.";
    }
    if (allDisciplines.length === 0) {
      return "Aguarde o catálogo de turmas carregar para gerar sugestões.";
    }
    return "Nenhuma disciplina liberada coube nos turnos marcados sem choque com os horários bloqueados.";
  }, [
    activeCellsCount,
    hasCourseProfile,
    includeMandatory,
    includeElective,
    allDisciplines.length,
  ]);

  const commitApply = (suggestion: SuggestedSchedule, suggestionNumber: number) => {
    onApplySuggestion(
      suggestion.addedClasses,
      suggestion.addedClasses.length,
      suggestionNumber,
    );
    setPendingApply(null);
    onOpenChange(false);
  };

  const handleApply = (suggestion: SuggestedSchedule, index: number) => {
    const number = index + 1;
    if (selectedClasses.length > 0) {
      setPendingApply({ suggestion, number });
      return;
    }
    commitApply(suggestion, number);
  };

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent mobileFullscreen className="md:max-w-2xl md:flex md:flex-col">
          <DialogHeader className="shrink-0">
            <DialogTitle className="flex items-center gap-2">
              <Sparkles className="w-5 h-5 stroke-[2.5] text-blue-ink shrink-0" />
              <span>Sugerir grade</span>
            </DialogTitle>
            <DialogDescription>
              {blockedSlots.size > 0
                ? "Marque os turnos livres para montar uma nova grade respeitando os horários bloqueados."
                : "Marque os turnos livres para montar uma grade automaticamente com matérias que você pode cursar."}
            </DialogDescription>
          </DialogHeader>

        <div className="flex-1 min-h-0 overflow-y-auto space-y-4 pr-0.5 pb-6 md:pb-1">
          <div className="p-3.5 rounded-xl border-2 border-ink bg-paper space-y-3.5">
            <DayShiftMatrix
              value={dayShifts}
              onChange={setDayShifts}
              label="Turnos livres"
            />

            <div className="pt-3 border-t border-black/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              {hasCourseProfile ? (
                <div className="flex items-center gap-4 flex-wrap">
                  <label className="cursor-pointer inline-flex items-center gap-2 text-xs font-bold text-black select-none">
                    <Switch
                      checked={includeMandatory}
                      onCheckedChange={setIncludeMandatory}
                    />
                    <span>Obrigatórias</span>
                  </label>
                  <label className="cursor-pointer inline-flex items-center gap-2 text-xs font-bold text-black select-none">
                    <Switch
                      checked={includeElective}
                      onCheckedChange={setIncludeElective}
                    />
                    <span>Optativas</span>
                  </label>
                </div>
              ) : (
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-neutral-600">
                  <Info className="w-3.5 h-3.5 text-blue-ink shrink-0" />
                  <span>
                    Sem curso definido — sugerindo a partir do catálogo geral.
                  </span>
                </div>
              )}

              <div className="flex items-center gap-2 shrink-0">
                <span className="text-xs font-bold text-black whitespace-nowrap">
                  Até
                </span>
                <div className="w-[104px]">
                  <NumberInput
                    controls="sides"
                    min={1}
                    max={6}
                    step={1}
                    value={maxNewDisciplines}
                    onValueChange={(val) => {
                      if (val !== null && Number.isFinite(val)) {
                        setMaxNewDisciplines(Math.max(1, Math.min(6, Math.round(val))));
                      }
                    }}
                    aria-label="Número máximo de matérias"
                  />
                </div>
                <span className="text-xs font-bold text-black whitespace-nowrap">
                  {maxNewDisciplines === 1 ? "matéria" : "matérias"}
                </span>
              </div>
            </div>
          </div>

          <div className="space-y-2.5" aria-live="polite">
            <div className="flex items-center justify-between gap-2 px-0.5">
              <span className="text-xs font-extrabold text-black">
                {suggestions.length > 0
                  ? `${suggestions.length} ${suggestions.length === 1 ? "sugestão encontrada" : "sugestões encontradas"}`
                  : "Sugestões"}
              </span>
            </div>

            {suggestions.length === 0 ? (
              <div className="p-6 rounded-xl border-2 border-dashed border-black/20 bg-paper text-center text-xs font-semibold text-neutral-600">
                {emptyReason}
              </div>
            ) : (
              suggestions.map((suggestion, idx) => (
                <Card
                  key={suggestion.id}
                  className="p-3.5 shadow-none! border-2 border-ink bg-paper space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-black text-black leading-tight">
                        Sugestão {idx + 1}
                      </p>
                      <p className="text-[11px] font-bold text-neutral-600 tabular-nums mt-0.5">
                        {suggestion.addedClasses.length}{" "}
                        {suggestion.addedClasses.length === 1 ? "matéria" : "matérias"} •{" "}
                        {suggestion.addedHours}h • {suggestion.addedCredits} créd.
                      </p>
                    </div>

                    <Button
                      type="button"
                      variant={idx === 0 ? "primary" : "outline"}
                      size="sm"
                      onClick={() => handleApply(suggestion, idx)}
                      className="h-8 px-3 text-xs shrink-0"
                    >
                      <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                      <span>Aplicar</span>
                    </Button>
                  </div>

                  <div className="divide-y divide-black/10 border-t border-black/10">
                    {suggestion.addedClasses.map((cls) => {
                      const meta = curriculumMetaByCode.get(
                        cls.disciplineCode.toUpperCase(),
                      );
                      const hours =
                        meta?.workloadHours && meta.workloadHours > 0
                          ? meta.workloadHours
                          : Math.max(30, cls.scheduleSlots.length * 15);
                      const natureLabel = meta
                        ? meta.isElective
                          ? "Optativa"
                          : meta.semester < 99
                            ? `Obrig. • ${meta.semester}º sem`
                            : "Obrig."
                        : "Catálogo";
                      return (
                        <div
                          key={cls.id}
                          className="py-2 flex items-start justify-between gap-3 text-[11px]"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="font-black text-black leading-snug truncate">
                              {cls.disciplineCode} — {cls.disciplineName}
                            </p>
                            <p className="font-semibold text-neutral-600 mt-0.5 truncate">
                              {natureLabel} • Turma {cls.classCode} •{" "}
                              {summarizeClassSchedule(cls)}
                            </p>
                          </div>
                          <span className="font-bold text-neutral-700 tabular-nums shrink-0 mt-0.5">
                            {hours}h
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </Card>
              ))
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>

    <Dialog
      open={Boolean(pendingApply)}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) setPendingApply(null);
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Substituir grade atual?</DialogTitle>
          <DialogDescription>
            {pendingApply
              ? `Sua grade tem ${selectedClasses.length} ${selectedClasses.length === 1 ? "turma" : "turmas"}. Aplicar a Sugestão ${pendingApply.number} vai substituí-la por ${pendingApply.suggestion.addedClasses.length} ${pendingApply.suggestion.addedClasses.length === 1 ? "matéria" : "matérias"}.`
              : ""}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => setPendingApply(null)}
          >
            Cancelar
          </Button>
          <Button
            type="button"
            variant="primary"
            onClick={() => {
              if (!pendingApply) return;
              commitApply(pendingApply.suggestion, pendingApply.number);
            }}
          >
            Substituir grade
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </>
  );
};
