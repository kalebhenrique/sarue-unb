import React from "react";
import { ArrowLeft, ChevronLeft, ChevronRight } from "lucide-react";
import { Button, PageHeader } from "@/components/ui";

export interface FlowchartFullscreenHeaderProps {
  semesterCount: number;
  activeSemesterIdx: number;
  currentSemesterLabel: string;
  onExit: () => void;
  onSelectSemester: (idx: number) => void;
}

export const FlowchartFullscreenHeader: React.FC<
  FlowchartFullscreenHeaderProps
> = ({
  semesterCount,
  activeSemesterIdx,
  currentSemesterLabel,
  onExit,
  onSelectSemester,
}) => (
  <header className="shrink-0 bg-paper border-b-2 border-ink px-4 md:px-6 py-3 space-y-2.5 md:space-y-0">
    <PageHeader
      title="Fluxograma Interativo"
      onBack={onExit}
      backLabel="Voltar para Meu Curso"
      actions={
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onExit}
          title="Voltar (Esc)"
        >
          <ArrowLeft className="w-3.5 h-3.5 stroke-[2.5]" />
          <span>Voltar</span>
        </Button>
      }
    />
    {semesterCount > 0 && (
      <div className="md:hidden flex items-center w-full border-2 border-ink rounded-xl bg-canvas overflow-hidden shadow-[2px_2px_0px_0px_var(--neo-shadow)]">
        <button
          type="button"
          onClick={() => onSelectSemester(activeSemesterIdx - 1)}
          disabled={activeSemesterIdx <= 0}
          title="Semestre anterior"
          aria-label="Semestre anterior"
          className="h-10 w-11 shrink-0 flex items-center justify-center hover:bg-neutral-200 dark:hover:bg-neutral-300 transition-colors text-black active:translate-y-px cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <ChevronLeft className="w-4 h-4 stroke-[2.5]" />
        </button>
        <button
          type="button"
          onClick={() => onSelectSemester(activeSemesterIdx)}
          title="Ir para o início e topo do semestre atual"
          aria-label={`Ir para o topo de ${currentSemesterLabel || "Semestre"}`}
          className="cursor-pointer flex-1 min-w-0 h-10 px-3 border-x-2 border-ink flex items-center justify-center text-center bg-paper hover:bg-neutral-100 dark:hover:bg-neutral-200 transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-neo-blue"
        >
          <span className="font-black text-sm tracking-tight text-black block truncate">
            {currentSemesterLabel}
          </span>
        </button>
        <button
          type="button"
          onClick={() => onSelectSemester(activeSemesterIdx + 1)}
          disabled={activeSemesterIdx >= semesterCount - 1}
          title="Próximo semestre"
          aria-label="Próximo semestre"
          className="h-10 w-11 shrink-0 flex items-center justify-center hover:bg-neutral-200 dark:hover:bg-neutral-300 transition-colors text-black active:translate-y-px cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <ChevronRight className="w-4 h-4 stroke-[2.5]" />
        </button>
      </div>
    )}
  </header>
);
