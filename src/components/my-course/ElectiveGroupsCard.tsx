import React, { useMemo, useState } from "react";
import { ChevronDown, Layers } from "lucide-react";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
  Badge,
} from "@/components/ui";
import type { FlowchartElectiveGroup } from "@/core";
import { DisciplineRow } from "./FlowchartList";
import {
  formatElectiveGroupName,
  getElectiveGroupColor,
} from "./elective-group-colors";

export { formatElectiveGroupName } from "./elective-group-colors";

export type ElectiveGroupFilter =
  "all" | "pending_mandatory" | "completed" | "in_progress" | "available";

export interface ElectiveGroupsCardProps {
  groups: FlowchartElectiveGroup[];
  searchQuery: string;
  activeFilter: ElectiveGroupFilter;
  disciplineNames?: Map<string, string>;
  onToggle: (code: string, isEffectivelyCompleted: boolean) => void;
  onSendToGrade?: (code: string, name: string) => void;
}

const EXPANDED_STORAGE_KEY = "sarue:elective_groups:expanded";

function normalizeText(value: string): string {
  return value
    .toUpperCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
}

function formatHours(value: number): string {
  return `${Math.round(value).toLocaleString("pt-BR")}h`;
}

export const ElectiveGroupsCard: React.FC<ElectiveGroupsCardProps> = ({
  groups,
  searchQuery,
  activeFilter,
  disciplineNames,
  onToggle,
  onSendToGrade,
}) => {
  const contentId = "elective-groups-content";
  const [isExpanded, setIsExpanded] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(EXPANDED_STORAGE_KEY);
      return saved !== null ? saved === "true" : false;
    } catch {
      return false;
    }
  });
  const [userOpenValues, setUserOpenValues] = useState<string[] | null>(null);
  const [mobileSelectedCode, setMobileSelectedCode] = useState<string | null>(
    null,
  );

  const normalizedQuery = normalizeText(searchQuery);
  const isFiltering = normalizedQuery.length > 0 || activeFilter !== "all";

  const filteredGroups = useMemo(() => {
    return groups
      .map((group, idx) => {
        const displayName = formatElectiveGroupName(group.name);
        const matchesGroupName =
          normalizedQuery.length > 0 &&
          (normalizeText(displayName).includes(normalizedQuery) ||
            normalizeText(group.name).includes(normalizedQuery));

        const visibleDisciplines = group.disciplines.filter((d) => {
          const matchSearch =
            normalizedQuery === "" ||
            matchesGroupName ||
            normalizeText(d.code).includes(normalizedQuery) ||
            normalizeText(d.name).includes(normalizedQuery);

          const matchFilter =
            activeFilter === "all" ||
            (activeFilter === "pending_mandatory"
              ? !group.isCompleted && d.status !== "completed"
              : d.status === activeFilter);

          return matchSearch && matchFilter;
        });

        return {
          key: `${idx}:${group.name}`,
          groupIndex: idx,
          group,
          displayName,
          visibleDisciplines,
        };
      })
      .filter((entry) => entry.visibleDisciplines.length > 0);
  }, [groups, normalizedQuery, activeFilter]);

  const effectiveExpanded =
    isExpanded || (normalizedQuery.length > 0 && filteredGroups.length > 0);

  const toggleExpanded = () => {
    setIsExpanded((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(EXPANDED_STORAGE_KEY, String(next));
      } catch {}
      return next;
    });
  };

  const completedGroupsCount = groups.filter((g) => g.isCompleted).length;

  const defaultOpenValues = useMemo(
    () =>
      filteredGroups
        .filter((entry) => !entry.group.isCompleted)
        .map((entry) => entry.key),
    [filteredGroups],
  );

  const effectiveOpenValues = isFiltering
    ? filteredGroups.map((entry) => entry.key)
    : (userOpenValues ?? defaultOpenValues);

  const handleOpenChange = (next: unknown) => {
    if (isFiltering) return;
    setUserOpenValues(Array.isArray(next) ? next.map(String) : []);
  };

  const handleToggleMobileExpand = (code: string) => {
    setMobileSelectedCode((prev) => (prev === code ? null : code));
  };

  return (
    <section
      className="mt-8 bg-paper border-2 border-ink rounded-xl shadow-neo-sm md:shadow-neo overflow-hidden"
      aria-label="Cadeias seletivas"
    >
      <div
        onClick={toggleExpanded}
        className="flex items-center justify-between gap-3 px-5 py-4 cursor-pointer select-none group"
        role="button"
        tabIndex={0}
        aria-expanded={effectiveExpanded}
        aria-controls={contentId}
        aria-label={
          effectiveExpanded
            ? "Recolher cadeias seletivas"
            : "Expandir cadeias seletivas"
        }
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            toggleExpanded();
          }
        }}
      >
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            <Layers
              className="w-4 h-4 text-black stroke-[2.5] shrink-0"
              aria-hidden
            />
            <h3 className="font-black text-sm text-black group-hover:text-blue-ink transition-colors">
              Cadeias Seletivas
            </h3>
          </div>
          <span className="text-xs font-bold text-neutral-600 tabular-nums">
            {completedGroupsCount}/{groups.length}{" "}
            {groups.length === 1 ? "concluída" : "concluídas"}
          </span>
        </div>

        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border-2 border-ink bg-cream dark:bg-btn-raise text-black shadow-neo-xs group-hover:bg-neutral-100 dark:group-hover:bg-neutral-200 transition-colors">
          <ChevronDown
            className={`h-4 w-4 stroke-[2.5] transition-transform duration-200 ${
              effectiveExpanded ? "rotate-180" : ""
            }`}
            aria-hidden="true"
          />
        </span>
      </div>

      <div
        id={contentId}
        className={`grid transition-[grid-template-rows] duration-200 ease-out ${
          effectiveExpanded ? "grid-rows-[1fr]" : "grid-rows-[0fr]"
        }`}
        aria-hidden={!effectiveExpanded}
        inert={!effectiveExpanded}
      >
        <div className="min-h-0 overflow-hidden">
          <div className="border-t-2 border-ink">
            {filteredGroups.length === 0 ? (
              <div className="px-5 py-6 text-center">
                <p className="text-xs font-bold text-neutral-600">
                  Nenhuma disciplina encontrada nas cadeias seletivas para o
                  filtro atual.
                </p>
              </div>
            ) : (
              <Accordion
                multiple
                value={effectiveOpenValues}
                onValueChange={handleOpenChange}
              >
                {filteredGroups.map(
                  ({
                    key,
                    groupIndex,
                    group,
                    displayName,
                    visibleDisciplines,
                  }) => {
                    const hasMin = group.minHours > 0;
                    const completedCount = group.disciplines.filter(
                      (d) => d.status === "completed",
                    ).length;
                    const markerColor = getElectiveGroupColor(groupIndex);

                    return (
                      <AccordionItem
                        key={key}
                        value={key}
                        className="border-0 border-t-2 border-ink first:border-t-0"
                      >
                        <AccordionTrigger className="px-4 py-2.5 bg-paper hover:bg-neutral-50 rounded-none">
                          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 flex-1 min-w-0 pr-2">
                            <div className="flex flex-wrap items-center gap-2 min-w-0">
                              <span
                                aria-hidden
                                className="w-2.5 h-2.5 rounded-full border-[1.5px] border-ink shrink-0"
                                style={{ backgroundColor: markerColor }}
                              />
                              <span className="font-black text-[11px] uppercase tracking-wider text-black text-left break-words">
                                {displayName}
                              </span>
                              {group.isCompleted ? (
                                <Badge variant="success" size="sm">
                                  Concluída
                                </Badge>
                              ) : null}
                            </div>

                            <span className="text-[11px] font-bold text-neutral-600 normal-case tracking-normal tabular-nums shrink-0">
                              {hasMin
                                ? `${formatHours(group.completedHours)} / ${formatHours(group.minHours)} mínimas`
                                : `${completedCount}/${group.disciplines.length} concluídas`}
                              {group.inProgressHours > 0 ? (
                                <span className="ml-1.5 text-blue-ink font-extrabold">
                                  +{formatHours(group.inProgressHours)} cursando
                                </span>
                              ) : null}
                            </span>
                          </div>
                        </AccordionTrigger>

                        <AccordionContent className="p-0 bg-paper border-t-2 border-ink">
                          <div className="divide-y divide-black/10">
                            {visibleDisciplines.map((d) => (
                              <DisciplineRow
                                key={d.code}
                                d={d}
                                onToggle={onToggle}
                                disciplineNames={disciplineNames}
                                onSendToGrade={onSendToGrade}
                                isMobileExpanded={
                                  mobileSelectedCode === `${key}:${d.code}`
                                }
                                onToggleMobileExpand={(code) =>
                                  handleToggleMobileExpand(`${key}:${code}`)
                                }
                              />
                            ))}
                          </div>
                        </AccordionContent>
                      </AccordionItem>
                    );
                  },
                )}
              </Accordion>
            )}
          </div>
        </div>
      </div>
    </section>
  );
};
