import React, { useMemo, useRef, useState } from "react";
import {
  Award,
  BookOpenCheck,
  History,
  RotateCcw,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
  Badge,
  BottomSheet,
  Button,
  Card,
  EmptyState,
  FilterSelect,
  HeaderIconButton,
  Skeleton,
  type BadgeTypeVariant,
} from "@/components/ui";
import {
  IRA_MENTIONS,
  buildAcademicHistoryReport,
  filterSemesterHistory,
  type AcademicHistoryReport,
  type CurriculumStructure,
  type HistorySituationCategory,
  type IraMention,
  type SemesterHistoryDiscipline,
  type SemesterPerformanceSummary,
  type StudentAcademicProfile,
} from "@/core";
import { MentionsDonutChart } from "./MentionsDonutChart";
import { SemesterPerformanceChart } from "./SemesterPerformanceChart";

export interface PastSemestersViewProps {
  profile: StudentAcademicProfile | null;
  curriculum: CurriculumStructure | null;
  disciplineNames?: Map<string, string> | Record<string, string>;
  isLoading: boolean;
  /** Relatório pré-calculado opcional para evitar recomputação quando o pai já precisa do resumo. */
  report?: AcademicHistoryReport;
}

function formatIndex(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "—";
  return value.toFixed(2).replace(".", ",");
}

function getMentionBadgeVariant(mention: IraMention | null): BadgeTypeVariant {
  switch (mention) {
    case "SS":
      return "success";
    case "MS":
      return "primary";
    case "MM":
      return "yellow";
    case "MI":
    case "II":
    case "SR":
      return "urgent";
    default:
      return "neutral";
  }
}

function getSituationLabel(d: SemesterHistoryDiscipline): {
  text: string;
  variant: BadgeTypeVariant;
} {
  if (d.situationCategory === "withdrawn") {
    return { text: "Trancada", variant: "neutral" };
  }
  if (d.situationCategory === "failed") {
    return { text: d.situation || "REP", variant: "urgent" };
  }
  if (d.situation === "DISP" || d.situation === "CUMP") {
    return { text: d.situation, variant: "purple" };
  }
  if (d.situationCategory === "approved") {
    return { text: "APR", variant: "success" };
  }
  return { text: d.situation || "-", variant: "neutral" };
}

function formatHours(hours: number): string {
  return `${Math.round(hours).toLocaleString("pt-BR")}h`;
}

function formatSemesterMetadata(semester: SemesterPerformanceSummary): string {
  const parts: string[] = [];
  if (semester.semesterIra !== null) {
    parts.push(`Média ${formatIndex(semester.semesterIra)}`);
  }
  if (semester.cumulativeIra !== null) {
    parts.push(`IRA ${formatIndex(semester.cumulativeIra)}`);
  }
  if (semester.approvedHours > 0) {
    parts.push(formatHours(semester.approvedHours));
  }
  if (semester.withdrawnCount > 0) {
    parts.push(`${semester.withdrawnCount} tranc.`);
  }
  return parts.join(" • ");
}

const SITUATION_OPTIONS_DESKTOP = [
  { value: "all", label: "Todas" },
  { value: "approved", label: "Aprovada" },
  { value: "failed", label: "Reprovada" },
  { value: "withdrawn", label: "Trancada" },
];

export const PastSemestersView: React.FC<PastSemestersViewProps> = ({
  profile,
  curriculum,
  disciplineNames,
  isLoading,
  report: externalReport,
}) => {
  const [searchQuery, setSearchQuery] = useState("");
  const [mentionFilter, setMentionFilter] = useState<IraMention | "all">("all");
  const [situationFilter, setSituationFilter] = useState<
    HistorySituationCategory | "all"
  >("all");
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);
  const [openSemesters, setOpenSemesters] = useState<string[] | null>(null);

  const desktopSearchRef = useRef<HTMLInputElement>(null);
  const mobileSearchRef = useRef<HTMLInputElement>(null);

  const computedReport = useMemo(
    () =>
      externalReport ??
      buildAcademicHistoryReport(profile, curriculum, disciplineNames),
    [externalReport, profile, curriculum, disciplineNames],
  );
  const report = computedReport;

  const hasSheetFilters =
    mentionFilter !== "all" || situationFilter !== "all";
  const hasActiveFilters = searchQuery.trim().length > 0 || hasSheetFilters;

  const mentionOptions = useMemo(() => {
    const present = IRA_MENTIONS.filter(
      (m) => (report.totals.mentionDistribution[m] || 0) > 0,
    );
    const list = present.length > 0 ? present : IRA_MENTIONS;
    return [
      { value: "all", label: "Todas" },
      ...list.map((m) => ({ value: m, label: m })),
    ];
  }, [report.totals.mentionDistribution]);

  const { semesters: visibleSemesters, matchedCount } = useMemo(
    () =>
      filterSemesterHistory(report.semesters, {
        searchQuery,
        mention: mentionFilter,
        situation: situationFilter,
      }),
    [report.semesters, searchQuery, mentionFilter, situationFilter],
  );

  const clearAllFilters = () => {
    setSearchQuery("");
    setMentionFilter("all");
    setSituationFilter("all");
  };

  const clearSheetFilters = () => {
    setMentionFilter("all");
    setSituationFilter("all");
  };

  if (isLoading && !profile) {
    return (
      <div className="space-y-4" role="status" aria-busy="true">
        <span className="sr-only">Carregando histórico de semestres...</span>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {[1, 2, 3].map((i) => (
            <Card key={i} className="p-4 space-y-2">
              <Skeleton className="h-3.5 w-24 rounded-md" />
              <Skeleton className="h-7 w-16 rounded-md" />
              <Skeleton className="h-3 w-28 rounded-md" />
            </Card>
          ))}
        </div>
        <Card className="p-5 space-y-3">
          <Skeleton className="h-5 w-44 rounded-md" />
          <Skeleton className="h-44 w-full rounded-lg" />
        </Card>
      </div>
    );
  }

  if (!profile || report.totals.totalDisciplines === 0) {
    return (
      <EmptyState
        title="Nenhum semestre anterior encontrado"
        description="Sincronize sua conta do SIGAA ou importe seu histórico escolar em Meu Curso para visualizar seus semestres anteriores e a evolução do seu desempenho."
      />
    );
  }

  const { totals } = report;
  const displayIra = totals.officialIra ?? totals.computedIra;

  const defaultOpenValues = visibleSemesters.slice(0, 3).map((s) => s.id);
  const accordionValue = hasActiveFilters
    ? visibleSemesters.map((s) => s.id)
    : (openSemesters ?? defaultOpenValues);

  const handleAccordionChange = (next: unknown) => {
    if (hasActiveFilters) return;
    setOpenSemesters(Array.isArray(next) ? next.map(String) : []);
  };

  const handleJumpToSemester = (semesterId: string) => {
    const isCurrentlyVisible = visibleSemesters.some(
      (s) => s.id === semesterId,
    );
    if (!isCurrentlyVisible && hasActiveFilters) {
      clearAllFilters();
    }

    setOpenSemesters((prev) => {
      const base = prev ?? defaultOpenValues;
      return base.includes(semesterId) ? base : [...base, semesterId];
    });

    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        const el = document.getElementById(`semester-history-${semesterId}`);
        el?.scrollIntoView({ behavior: "smooth", block: "center" });
      });
    });
  };

  return (
    <div className="space-y-4">
      {/* KPIs no padrão de Meu Curso (FlowchartStats) com badge quadrada neo-brutalista */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        <div className="bg-paper border-2 border-ink rounded-xl p-3 md:p-3.5 shadow-neo-sm md:shadow-neo flex flex-col justify-between gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-black uppercase tracking-wider text-neutral-600">
              IRA
            </span>
            <div className="w-7 h-7 rounded-lg bg-sticker-blue border-2 border-ink flex items-center justify-center text-ink shrink-0">
              <Award className="w-3.5 h-3.5 stroke-[2.5]" aria-hidden="true" />
            </div>
          </div>
          <div className="text-xl md:text-2xl font-black text-black tabular-nums leading-none">
            {formatIndex(displayIra)}
          </div>
          <p className="text-xs font-semibold text-neutral-600 truncate tabular-nums">
            {totals.peakCumulativeIra ? (
              <>
                <span className="sm:hidden">
                  Maior: {formatIndex(totals.peakCumulativeIra.cumulativeIra)}
                </span>
                <span className="hidden sm:inline">
                  Pico de IRA: {totals.peakCumulativeIra.period} (
                  {formatIndex(totals.peakCumulativeIra.cumulativeIra)})
                </span>
              </>
            ) : (
              `${totals.semestersCount} ${totals.semestersCount === 1 ? "semestre" : "semestres"}`
            )}
          </p>
        </div>

        <div className="bg-paper border-2 border-ink rounded-xl p-3 md:p-3.5 shadow-neo-sm md:shadow-neo flex flex-col justify-between gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-black uppercase tracking-wider text-neutral-600">
              Aprovação
            </span>
            <div className="w-7 h-7 rounded-lg bg-neo-green border-2 border-ink flex items-center justify-center text-ink shrink-0">
              <BookOpenCheck
                className="w-3.5 h-3.5 stroke-[2.5]"
                aria-hidden="true"
              />
            </div>
          </div>
          <div className="text-xl md:text-2xl font-black text-black tabular-nums leading-none">
            {totals.approvalRate !== null ? `${totals.approvalRate}%` : "—"}
          </div>
          <p className="text-xs font-semibold text-neutral-600 truncate tabular-nums">
            <span className="sm:hidden">{totals.approvedCount} aprov.</span>
            <span className="hidden sm:inline">
              {totals.approvedCount} aprov.
              {totals.failedCount > 0 ? ` • ${totals.failedCount} reprov.` : ""}
              {totals.withdrawnCount > 0
                ? ` • ${totals.withdrawnCount} tranc.`
                : ""}
            </span>
          </p>
        </div>

        <div className="col-span-2 sm:col-span-1 bg-paper border-2 border-ink rounded-xl p-3 md:p-3.5 shadow-neo-sm md:shadow-neo flex flex-col justify-between gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-black uppercase tracking-wider text-neutral-600">
              Horas Aprovadas
            </span>
            <div className="w-7 h-7 rounded-lg bg-neo-yellow border-2 border-ink flex items-center justify-center text-ink shrink-0">
              <History className="w-3.5 h-3.5 stroke-[2.5]" aria-hidden="true" />
            </div>
          </div>
          <div className="text-xl md:text-2xl font-black text-black tabular-nums leading-none">
            {formatHours(totals.approvedHours)}
          </div>
          <p className="text-xs font-semibold text-neutral-600 truncate tabular-nums">
            {totals.approvedCredits} créditos em {totals.semestersCount}{" "}
            {totals.semestersCount === 1 ? "período" : "períodos"}
          </p>
        </div>
      </div>

      {/* Gráficos lado a lado: Evolução (Linhas) + Menções (Donut) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        <div className="lg:col-span-7 flex flex-col [&>*]:flex-1">
          <SemesterPerformanceChart
            semesters={report.chronologicalSemesters}
            onSelectSemester={handleJumpToSemester}
          />
        </div>
        <div className="lg:col-span-5 flex flex-col [&>*]:flex-1">
          <MentionsDonutChart
            distribution={totals.mentionDistribution}
            selectedMention={mentionFilter}
            onSelectMention={setMentionFilter}
          />
        </div>
      </div>

      {/* Mobile: busca solta + botão quadrado de filtro (padrão FeedToolbar) */}
      <div className="md:hidden space-y-2">
        <div className="min-h-[42px] flex items-center gap-2">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-neutral-500 stroke-[2.5]" />
            <input
              ref={mobileSearchRef}
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar matéria, código ou semestre..."
              aria-label="Buscar disciplinas de semestres anteriores"
              className={`w-full h-10 pl-9 text-sm font-medium text-black border-2 border-ink rounded-xl focus:outline-hidden focus:ring-2 focus:ring-neo-blue transition-[background-color,border-color] placeholder:text-neutral-500 shadow-neo-sm ${
                searchQuery.trim() ? "bg-pastel-blue pr-9" : "bg-paper pr-3"
              }`}
            />
            {searchQuery.trim() ? (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery("");
                  mobileSearchRef.current?.focus();
                }}
                aria-label="Limpar busca"
                className="cursor-pointer absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-md text-neutral-500 hover:text-black focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-neo-blue"
              >
                <X className="w-4 h-4 stroke-[2.5]" />
              </button>
            ) : null}
          </div>

          <HeaderIconButton
            aria-label="Filtros"
            hasActiveIndicator={hasSheetFilters}
            active={filterSheetOpen || hasSheetFilters}
            onClick={() => setFilterSheetOpen(true)}
          >
            <SlidersHorizontal className="w-4 h-4 stroke-[2.5]" />
          </HeaderIconButton>
        </div>

        {hasActiveFilters ? (
          <div className="flex items-center justify-between gap-2 px-0.5">
            <p className="text-xs font-bold text-neutral-600 tabular-nums">
              Exibindo {matchedCount} de {totals.totalDisciplines}{" "}
              {matchedCount === 1 ? "disciplina" : "disciplinas"} em{" "}
              {visibleSemesters.length}{" "}
              {visibleSemesters.length === 1 ? "semestre" : "semestres"}
            </p>
            <button
              type="button"
              onClick={clearAllFilters}
              className="cursor-pointer shrink-0 rounded-xs px-1 text-xs font-bold text-neutral-500 hover:text-black underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-neo-blue focus-visible:ring-offset-2"
            >
              Limpar filtros
            </button>
          </div>
        ) : null}
      </div>

      {/* Bottom Sheet de filtros no mobile (idêntico ao FeedToolbar) */}
      <BottomSheet
        open={filterSheetOpen}
        onClose={() => setFilterSheetOpen(false)}
        role="dialog"
        aria-label="Filtros de semestres anteriores"
        backdrop
        backdropClassName="z-40 md:hidden"
        className="fixed inset-x-0 bottom-0 w-full z-50 md:hidden"
        portal
        dragOnlyOnHandle
      >
        <div className="px-4 max-h-[calc(85dvh-2rem)] overflow-y-auto overflow-x-hidden pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
          <div className="flex items-center justify-between gap-2 pb-3 border-b-2 border-ink/10">
            <h2 className="text-base font-extrabold tracking-tight text-black">
              Filtros
            </h2>
            {hasSheetFilters ? (
              <button
                type="button"
                onClick={clearSheetFilters}
                className="cursor-pointer text-xs font-bold text-neutral-600 underline hover:text-black"
              >
                Limpar filtros
              </button>
            ) : null}
          </div>

          <div className="space-y-4 pt-3 pb-2">
            <div className="space-y-2">
              <span className="text-xs font-extrabold uppercase tracking-wide text-neutral-600">
                Menção
              </span>
              <div className="flex flex-wrap gap-2">
                {mentionOptions.map((opt) => {
                  const selected = mentionFilter === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      aria-pressed={selected}
                      onClick={() =>
                        setMentionFilter(opt.value as IraMention | "all")
                      }
                      className={`cursor-pointer px-3 py-2 text-xs font-bold rounded-lg border-2 border-ink transition-colors ${
                        selected
                          ? "bg-neo-blue text-white"
                          : "bg-paper text-black hover:bg-neutral-100"
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2">
              <span className="text-xs font-extrabold uppercase tracking-wide text-neutral-600">
                Situação
              </span>
              <div className="flex flex-wrap gap-2">
                {SITUATION_OPTIONS_DESKTOP.map((opt) => {
                  const selected = situationFilter === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      aria-pressed={selected}
                      onClick={() =>
                        setSituationFilter(
                          opt.value as HistorySituationCategory | "all",
                        )
                      }
                      className={`cursor-pointer px-3 py-2 text-xs font-bold rounded-lg border-2 border-ink transition-colors ${
                        selected
                          ? "bg-neo-blue text-white"
                          : "bg-paper text-black hover:bg-neutral-100"
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </BottomSheet>

      {/* Desktop: input padrão do projeto + selects Menção e Situação na mesma linha */}
      <div className="hidden md:block bg-paper border-2 border-ink rounded-lg shadow-(--neo-card-shadow) p-4 space-y-2.5">
        <div className="flex items-center gap-2.5">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-neutral-500 stroke-[2.5]" />
            <input
              ref={desktopSearchRef}
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar por matéria, código ou semestre (ex.: 2024.1)..."
              aria-label="Buscar disciplinas de semestres anteriores"
              className={`w-full pl-10 py-2 text-sm font-medium text-black border-2 border-ink rounded-xl focus:outline-hidden focus:ring-2 focus:ring-neo-blue transition-[transform,box-shadow,background-color,border-color] placeholder:text-neutral-500 shadow-none ${
                searchQuery.trim() ? "bg-pastel-blue pr-10" : "bg-paper pr-4"
              }`}
            />
            {searchQuery.trim() ? (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery("");
                  desktopSearchRef.current?.focus();
                }}
                aria-label="Limpar busca"
                className="cursor-pointer absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-neutral-500 hover:text-black hover:bg-black/5 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-neo-blue transition-colors duration-150"
              >
                <X className="w-4 h-4 stroke-[2.5]" />
              </button>
            ) : null}
          </div>

          <FilterSelect
            label="Menção:"
            value={mentionFilter}
            options={mentionOptions}
            onChange={(val) => setMentionFilter(val as IraMention | "all")}
            active={mentionFilter !== "all"}
          />

          <FilterSelect
            label="Situação:"
            value={situationFilter}
            options={SITUATION_OPTIONS_DESKTOP}
            onChange={(val) =>
              setSituationFilter(val as HistorySituationCategory | "all")
            }
            active={situationFilter !== "all"}
          />
        </div>

        {hasActiveFilters ? (
          <div className="flex items-center justify-between gap-2 px-0.5">
            <p className="text-xs font-bold text-neutral-600 tabular-nums">
              Exibindo {matchedCount} de {totals.totalDisciplines}{" "}
              {matchedCount === 1 ? "disciplina" : "disciplinas"} em{" "}
              {visibleSemesters.length}{" "}
              {visibleSemesters.length === 1 ? "semestre" : "semestres"}
            </p>
            <button
              type="button"
              onClick={clearAllFilters}
              className="cursor-pointer shrink-0 rounded-xs px-1 text-xs font-bold text-neutral-500 hover:text-black underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-neo-blue focus-visible:ring-offset-2"
            >
              Limpar filtros
            </button>
          </div>
        ) : null}
      </div>

      {/* Lista de semestres unificada em um único card container (padrão FlowchartList) */}
      {visibleSemesters.length === 0 ? (
        <EmptyState
          title="Nenhuma disciplina corresponde aos filtros"
          description="Tente ajustar a busca, a menção ou a situação selecionada."
          action={
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={clearAllFilters}
            >
              <RotateCcw className="w-3.5 h-3.5 stroke-[2.5]" />
              Limpar filtros
            </Button>
          }
        />
      ) : (
        <div className="bg-paper border-2 border-ink rounded-lg shadow-(--neo-card-shadow-sm) md:shadow-(--neo-card-shadow) overflow-hidden">
          <Accordion
            multiple
            value={accordionValue}
            onValueChange={handleAccordionChange}
          >
            {visibleSemesters.map((semester) => (
              <AccordionItem
                key={semester.id}
                id={`semester-history-${semester.id}`}
                value={semester.id}
                className="border-0 border-t-2 border-ink first:border-t-0 scroll-mt-4"
              >
                <AccordionTrigger className="px-4 py-2.5 hover:bg-neutral-50 rounded-none">
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-0.5 sm:gap-3 flex-1 min-w-0 mr-2 text-left">
                    <span className="text-[11px] font-black uppercase tracking-wider text-black tabular-nums truncate">
                      {semester.semesterOrder
                        ? `${semester.semesterOrder}º Semestre • ${semester.label}`
                        : semester.label}
                    </span>
                    <span className="text-[11px] font-bold text-neutral-600 normal-case tracking-normal tabular-nums truncate">
                      {formatSemesterMetadata(semester)}
                    </span>
                  </div>
                </AccordionTrigger>

                <AccordionContent className="p-0 bg-paper border-t-2 border-ink">
                  <div className="divide-y divide-black/10">
                    {semester.disciplines.map((d) => {
                      const sitInfo = getSituationLabel(d);
                      const subtitleParts = [
                        d.code || null,
                        d.workloadHours > 0 ? `${d.workloadHours}h` : null,
                      ]
                        .filter(Boolean)
                        .join(" • ");

                      return (
                        <div
                          key={d.id}
                          className="flex items-center justify-between gap-3 px-4 py-2.5 bg-paper hover:bg-neutral-50 transition-colors duration-150"
                        >
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <p
                              className="text-sm font-semibold leading-snug text-black line-clamp-2"
                              title={d.code ? `${d.code} - ${d.name}` : d.name}
                            >
                              {d.name}
                            </p>
                            {subtitleParts ? (
                              <span className="block text-xs font-medium text-neutral-600 truncate">
                                {subtitleParts}
                              </span>
                            ) : null}
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <Badge
                              variant={sitInfo.variant}
                              size="sm"
                              className="font-extrabold"
                            >
                              {sitInfo.text}
                            </Badge>
                            {d.mention ? (
                              <Badge
                                variant={getMentionBadgeVariant(d.mention)}
                                size="sm"
                                className="min-w-[36px] justify-center font-black tabular-nums"
                              >
                                {d.mention}
                              </Badge>
                            ) : null}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        </div>
      )}
    </div>
  );
};
