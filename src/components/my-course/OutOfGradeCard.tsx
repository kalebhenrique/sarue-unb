import React, { useState } from "react";
import { BookOpen, ChevronDown } from "lucide-react";
import { Badge } from "@/components/ui";
import type {
  ElectiveCategory,
  ElectiveCompletedDiscipline,
} from "@/core";

const OUT_OF_GRADE_GROUPS: {
  category: ElectiveCategory;
  label: string;
}[] = [
  {
    category: "optativa",
    label: "Optativas",
  },
  {
    category: "modulo_livre",
    label: "Módulo Livre",
  },
];

/** Estado aberto/fechado persiste por sessão do app (localStorage do WebView). */
const EXPANDED_STORAGE_KEY = "sarue:out_of_grade:expanded";

/**
 * Componentes cursados fora da grade obrigatória, separados em optativas e
 * módulo livre. Seção colapsável: o estado fica salvo entre visitas.
 */
export const OutOfGradeCard: React.FC<{
  disciplines: ElectiveCompletedDiscipline[];
}> = ({ disciplines }) => {
  const contentId = "out-of-grade-content";

  const [isExpanded, setIsExpanded] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(EXPANDED_STORAGE_KEY);
      return saved !== null ? saved === "true" : true;
    } catch {
      return true;
    }
  });

  const toggleExpanded = () => {
    setIsExpanded((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(EXPANDED_STORAGE_KEY, String(next));
      } catch {
        // segue sem persistir
      }
      return next;
    });
  };

  const groups = OUT_OF_GRADE_GROUPS.map((g) => ({
    ...g,
    items: disciplines
      .filter((d) => d.category === g.category)
      .sort((a, b) => a.name.localeCompare(b.name, "pt-BR")),
  })).filter((g) => g.items.length > 0);

  return (
    <div className="mt-8 bg-paper border-2 border-ink rounded-xl shadow-neo-sm md:shadow-neo">
      <div
        onClick={toggleExpanded}
        className="flex items-center justify-between gap-3 px-5 py-4 cursor-pointer select-none group"
        role="button"
        tabIndex={0}
        aria-expanded={isExpanded}
        aria-controls={contentId}
        aria-label={
          isExpanded
            ? "Recolher componentes fora da grade"
            : "Expandir componentes fora da grade"
        }
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            toggleExpanded();
          }
        }}
      >
        <div className="flex items-center gap-2">
          <BookOpen className="w-4 h-4 text-black stroke-[2.5]" />
          <h3 className="font-black text-sm text-black group-hover:text-blue-ink transition-colors">
            Fora da Grade Obrigatória ({disciplines.length})
          </h3>
        </div>

        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border-2 border-ink bg-cream dark:bg-btn-raise text-black shadow-neo-xs group-hover:bg-neutral-100 dark:group-hover:bg-neutral-200 transition-colors">
          <ChevronDown
            className={`h-4 w-4 stroke-[2.5] transition-transform duration-200 ${
              isExpanded ? "rotate-180" : ""
            }`}
            aria-hidden="true"
          />
        </span>
      </div>

      {/* Conteúdo colapsável com animação suave (0fr -> 1fr) */}
      <div
        id={contentId}
        className={`grid transition-[grid-template-rows] duration-150 ease-out ${
          isExpanded ? "grid-rows-[1fr]" : "grid-rows-[0fr]"
        }`}
        aria-hidden={!isExpanded}
        inert={!isExpanded}
      >
        <div className="min-h-0 overflow-hidden">
          <div className="px-5 pb-5">
            {groups.map((g, i) => (
              <section
                key={g.category}
                aria-labelledby={`out-of-grade-${g.category}`}
                className={i > 0 ? "mt-5 pt-5 border-t-2 border-black/10" : ""}
              >
                <div className="mb-3">
                  <h4
                    id={`out-of-grade-${g.category}`}
                    className="text-[11px] font-black uppercase tracking-wider text-black"
                  >
                    {g.label} ({g.items.length})
                  </h4>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {g.items.map((d) => (
                    <div
                      key={d.code}
                      className="bg-neutral-50 border-2 border-ink rounded-lg p-2.5 flex items-center justify-between"
                    >
                      <div className="min-w-0 pr-2 space-y-0.5">
                        <p
                          className="text-sm font-medium leading-snug line-clamp-2 text-black"
                          title={d.name}
                        >
                          {d.name}
                        </p>
                        <span className="text-xs font-medium text-neutral-600 block truncate">
                          {d.code}
                          {d.workloadHours ? ` • ${d.workloadHours}h` : ""}
                        </span>
                      </div>

                      <Badge
                        variant="success"
                        size="sm"
                        className="w-9 shrink-0 justify-center"
                      >
                        {d.grade || "AP"}
                      </Badge>
                    </div>
                  ))}
                </div>
              </section>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
