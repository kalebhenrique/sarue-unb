import React, { useMemo, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  Card,
  Button,
  Badge,
  BottomSheet,
  SegmentedControl,
  Skeleton,
  Switch,
  Tooltip,
  TooltipTrigger,
  TooltipContent,
} from "@/components/ui";
import {
  ChevronDown,
  ChevronUp,
  User,
  MapPin,
  Clock,
  Calendar,
  Search,
  RefreshCw,
  X,
  Lock,
  AlertTriangle,
  SlidersHorizontal,
  HelpCircle,
} from "lucide-react";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import type {
  Department,
  ScrapedDiscipline,
  ScrapedClass,
  DayShiftSelection,
} from "@/core";
import {
  buildOccupiedSlotKeys,
  classFitsCurrentGrade,
  classHitsBlockedSlots,
  classMatchesSlotFilter,
  formatSlotKeysSummary,
  parseScheduleFilterSlots,
  slotKeysFromDayShifts,
} from "@/core";
import type { CatalogTab, CurriculumDisciplineMeta } from "@/hooks/useGrade";
import { DepartmentSelect } from "./DepartmentSelect";
import { DayShiftMatrix } from "./DayShiftMatrix";

export interface DisciplineCatalogProps {
  filteredDisciplines: ScrapedDiscipline[];
  selectedClasses: ScrapedClass[];
  expandedDisciplines: Record<string, boolean>;
  onToggleExpand: (code: string) => void;
  onToggleClass: (cls: ScrapedClass) => void;
  catalogTab: CatalogTab;
  onCatalogTabChange: (tab: CatalogTab) => void;
  showCompleted: boolean;
  onShowCompletedChange: (value: boolean) => void;
  mandatoryCount: number;
  electiveCount: number;
  hasCourseProfile: boolean;
  curriculumMetaByCode?: Map<string, CurriculumDisciplineMeta>;
  searchQuery: string;
  onSearchQueryChange: (query: string) => void;
  departments: Department[];
  selectedDeptId: string;
  onSelectDeptId: (id: string) => void;
  departmentsMap?: Map<string, string>;
  blockedSlots?: ReadonlySet<string>;
  isScraping?: boolean;
  catalogError?: string | null;
  onRetryCatalog?: () => void;
}

type ScheduleFilterInputMode = "matrix" | "code";

const MOBILE_MEDIA_QUERY = "(max-width: 767px)";

const SCHEDULE_CODE_SHIFTS = [
  { code: "M", label: "Manhã", detail: "aulas 1 a 5 (08:00–12:55)" },
  { code: "T", label: "Tarde", detail: "aulas 1 a 6 (12:55–18:55)" },
  { code: "N", label: "Noite", detail: "aulas 1 a 4 (19:00–22:30)" },
];

const SCHEDULE_CODE_EXAMPLES = [
  { code: "2M12", description: "Seg, manhã, 08:00–09:50" },
  { code: "35T23", description: "Ter e Qui, tarde, 14:00–15:50" },
  { code: "6M1234", description: "Sex, manhã, 08:00–11:50" },
];

const ScheduleCodeHelpContent: React.FC = () => (
  <div className="space-y-2.5 text-xs leading-snug text-neutral-700">
    <p>
      Junte <strong className="text-black">dias + turno + aulas</strong>.
    </p>

    <div className="space-y-1">
      <p>
        <strong className="text-black">Dias:</strong> 2 Seg, 3 Ter, 4 Qua, 5
        Qui, 6 Sex, 7 Sáb.
      </p>
      <ul className="space-y-0.5">
        {SCHEDULE_CODE_SHIFTS.map((shift) => (
          <li key={shift.code}>
            <strong className="text-black">
              {shift.code} ({shift.label}):
            </strong>{" "}
            {shift.detail}
          </li>
        ))}
      </ul>
    </div>

    <div className="space-y-1 pt-2 border-t border-black/10">
      <p className="font-bold text-black">Exemplos</p>
      <ul className="space-y-0.5">
        {SCHEDULE_CODE_EXAMPLES.map((example) => (
          <li key={example.code}>
            <strong className="text-black">{example.code}</strong> —{" "}
            {example.description}
          </li>
        ))}
      </ul>
    </div>

    <p className="text-[11px] text-neutral-600">
      Separe vários códigos com espaço (ex.:{" "}
      <strong className="text-black">2M12 4M12</strong>).
    </p>
  </div>
);

const getDeptLabel = (name?: string) => {
  if (!name) return "";
  const cleaned = name.replace(/ - BRASÍLIA$/i, "").trim();
  if (cleaned.includes("CAMPUS UNB GAMA")) return "FGA";
  if (cleaned.includes("CAMPUS UNB CEILÂNDIA")) return "FCE";
  if (cleaned.includes("CAMPUS UNB PLANALTINA")) return "FUP";
  return cleaned
    .replace(/^DEPTO\s+/i, "")
    .replace(/^DEPARTAMENTO DE\s+/i, "")
    .replace(/^FACULDADE DE\s+/i, "")
    .replace(/^INSTITUTO DE\s+/i, "");
};

const CATALOG_PAGE_SIZE = 20;

const CATALOG_SKELETON_ROWS = [
  { pill: "w-14", name: "w-3/4", meta: "w-1/3" },
  { pill: "w-16", name: "w-2/3", meta: "w-1/4" },
  { pill: "w-12", name: "w-4/5", meta: "w-2/5" },
  { pill: "w-16", name: "w-3/5", meta: "w-1/3" },
  { pill: "w-14", name: "w-2/3", meta: "w-1/4" },
];

const CatalogSkeleton = () => (
  <div className="p-3 space-y-1 bg-paper" aria-hidden="true">
    {CATALOG_SKELETON_ROWS.map((row, i) => (
      <div key={i} className="p-3.5 border-b-2 border-black/10 last:border-b-0">
        <div className="flex items-center gap-2 mb-2">
          <Skeleton className={`h-5 ${row.pill} rounded-full`} />
          <Skeleton className="h-3.5 w-16 rounded-full" />
        </div>
        <Skeleton className={`h-3.5 ${row.name}`} />
        <Skeleton className={`mt-2 h-3 ${row.meta}`} />
      </div>
    ))}
  </div>
);

interface DisciplineRowProps {
  discipline: ScrapedDiscipline;
  meta?: CurriculumDisciplineMeta;
  visibleClasses: ScrapedClass[];
  hiddenClassesCount: number;
  showAllClasses: boolean;
  onToggleShowAllClasses: (code: string) => void;
  isExpanded: boolean;
  isDisciplineSelected: boolean;
  selectedClassIds: Set<string>;
  selectedSlotOwners: Map<string, Set<string>>;
  blockedSlots?: ReadonlySet<string>;
  deptName?: string;
  onToggleExpand: (code: string) => void;
  onToggleClass: (cls: ScrapedClass) => void;
}

const DisciplineRow = React.memo<DisciplineRowProps>(function DisciplineRow({
  discipline,
  meta,
  visibleClasses,
  hiddenClassesCount,
  showAllClasses,
  onToggleShowAllClasses,
  isExpanded,
  isDisciplineSelected,
  selectedClassIds,
  selectedSlotOwners,
  blockedSlots,
  deptName,
  onToggleExpand,
  onToggleClass,
}) {
  const deptShort = getDeptLabel(deptName);
  const isLocked = meta?.status === "locked";
  const isInProgress = meta?.status === "in_progress";
  const isCompleted = meta?.status === "completed";
  const hasPrereqWarning =
    isLocked && (meta?.missingPrerequisites.length ?? 0) > 0;

  const metaParts: string[] = [];
  if (meta && !meta.isElective && meta.semester < 99) {
    metaParts.push(`${meta.semester}º sem`);
  }
  if (meta?.workloadHours && meta.workloadHours > 0) {
    metaParts.push(`${meta.workloadHours}h`);
  }
  metaParts.push(
    `${discipline.classes.length} ${discipline.classes.length === 1 ? "turma" : "turmas"}`,
  );
  if (deptShort) {
    metaParts.push(deptShort);
  }

  return (
    <div className="transition-colors">
      <button
        type="button"
        onClick={() => onToggleExpand(discipline.code)}
        aria-expanded={isExpanded}
        className="cursor-pointer w-full text-left p-3.5 flex items-start justify-between gap-3 hover:bg-neutral-50 transition-colors"
      >
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-x-2 gap-y-1 mb-1 flex-wrap">
            <span className="text-[11px] font-bold text-neutral-600 tabular-nums">
              {metaParts.join(" • ")}
            </span>
            {isDisciplineSelected ? (
              <Badge variant="success" size="sm">
                Na Grade
              </Badge>
            ) : null}
            {isInProgress ? (
              <span className="text-[11px] font-bold text-blue-ink">
                • Cursando
              </span>
            ) : null}
            {isCompleted ? (
              <span className="text-[11px] font-bold text-ink-success">
                • Cursada
              </span>
            ) : null}
            {isLocked ? (
              <span
                className="inline-flex items-center gap-1 text-[11px] font-bold text-neutral-600"
                title={
                  hasPrereqWarning
                    ? `Pré-requisito pendente: ${meta?.missingPrerequisites.join(", ")}`
                    : "Pré-requisito pendente"
                }
              >
                <Lock className="w-3 h-3 stroke-[2.5] shrink-0" />
                <span>Falta pré-req.</span>
              </span>
            ) : null}
          </div>
          <h4 className="text-xs font-black text-black leading-snug">
            {discipline.code} - {discipline.name}
          </h4>
        </div>

        <div className="p-1 rounded-lg hover:bg-neutral-200/60 shrink-0 mt-0.5">
          {isExpanded ? (
            <ChevronUp className="w-4 h-4 stroke-[2.5]" />
          ) : (
            <ChevronDown className="w-4 h-4 stroke-[2.5]" />
          )}
        </div>
      </button>

      {isExpanded ? (
        <div className="p-3 bg-neutral-50 border-t-2 border-black/10 space-y-2.5">
          {hasPrereqWarning ? (
            <div className="flex items-start gap-2.5 p-3 rounded-lg border-2 border-ink bg-pastel-yellow text-black dark:bg-paper dark:border-l-[6px] dark:border-l-neo-yellow">
              <div className="p-1.5 border-2 border-ink rounded-lg bg-paper text-black dark:bg-neo-yellow dark:text-ink shrink-0">
                <Lock className="w-3.5 h-3.5 stroke-[2.5]" />
              </div>
              <div className="min-w-0 text-[11px] leading-snug">
                <p className="font-extrabold text-black">
                  Pré-requisito pendente
                </p>
                <p className="font-bold text-neutral-800 mt-0.5">
                  {meta!.missingPrerequisites.join(", ")}
                </p>
                <p className="font-medium text-neutral-700 mt-0.5">
                  Você ainda pode adicionar se tiver quebra ou equivalência.
                </p>
              </div>
            </div>
          ) : null}

          {visibleClasses.map((cls) => {
            const isSelected = selectedClassIds.has(cls.id);
            const isBlocked =
              !isSelected &&
              Boolean(
                blockedSlots &&
                blockedSlots.size > 0 &&
                classHitsBlockedSlots(cls, blockedSlots),
              );
            const conflictSet = new Set<string>();
            if (!isSelected) {
              for (const slot of cls.scheduleSlots) {
                const owners = selectedSlotOwners.get(
                  `${slot.day}-${slot.globalSlotIndex}`,
                );
                if (!owners) continue;
                for (const owner of owners) {
                  if (owner !== cls.disciplineCode) {
                    conflictSet.add(owner);
                  }
                }
              }
            }
            const conflictCodes = Array.from(conflictSet);
            return (
              <ClassCard
                key={cls.id}
                cls={cls}
                isSelected={isSelected}
                isBlocked={isBlocked}
                conflictCodes={conflictCodes}
                onToggle={() => onToggleClass(cls)}
              />
            );
          })}

          {hiddenClassesCount > 0 ? (
            <button
              type="button"
              onClick={() => onToggleShowAllClasses(discipline.code)}
              className="cursor-pointer w-full py-1.5 text-[11px] font-bold text-blue-ink hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-neo-blue rounded-lg"
            >
              {showAllClasses
                ? "Ocultar turmas fora do filtro"
                : `Mostrar ${hiddenClassesCount} ${hiddenClassesCount === 1 ? "turma fora do filtro" : "turmas fora do filtro"}`}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
});

interface ClassCardProps {
  cls: ScrapedClass;
  isSelected: boolean;
  isBlocked: boolean;
  conflictCodes: string[];
  onToggle: () => void;
}

const ClassCard = React.memo<ClassCardProps>(function ClassCard({
  cls,
  isSelected,
  isBlocked,
  conflictCodes,
  onToggle,
}) {
  const hasConflict = !isSelected && conflictCodes.length > 0;
  const isUnavailable = !isSelected && (isBlocked || hasConflict);

  return (
    <div
      className={`p-3 rounded-lg border-2 transition-[transform,box-shadow,background-color,border-color,opacity] ${
        isSelected
          ? "border-ink bg-pastel-green"
          : isUnavailable
            ? "border-black/20 bg-neutral-100 opacity-60"
            : "border-black/25 bg-paper"
      }`}
    >
      <div className="flex items-center justify-between gap-2 mb-1.5">
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="text-xs font-black text-black">
            Turma {cls.classCode}
          </span>
          {hasConflict ? (
            <Badge variant="urgent" size="sm" className="gap-1">
              <AlertTriangle className="w-2.5 h-2.5 stroke-[2.5] shrink-0" />
              Conflito • {conflictCodes.join(", ")}
            </Badge>
          ) : null}
          {isBlocked ? (
            <Badge variant="neutral" size="sm" className="gap-1">
              <Lock className="w-2.5 h-2.5 stroke-[2.5] shrink-0" />
              Horário bloqueado
            </Badge>
          ) : null}
          {cls.dateRange ? (
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-neutral-600 bg-neutral-100 px-2 py-0.5 rounded-md border border-black/20">
              <Calendar className="w-2.5 h-2.5 text-neutral-500 shrink-0" />
              {cls.dateRange}
            </span>
          ) : null}
        </div>
        <Badge variant="neutral" size="sm" className="font-mono text-xs">
          {cls.scheduleCode}
        </Badge>
      </div>

      <div className="space-y-1 text-[11px] font-medium text-neutral-700">
        <div className="flex items-center gap-1.5 truncate">
          <User className="w-3 h-3 text-neutral-500 shrink-0" />
          <span className="truncate">{cls.teachers.join(", ")}</span>
        </div>
        <div className="flex items-center gap-1.5 truncate">
          <MapPin className="w-3 h-3 text-neutral-500 shrink-0" />
          <span className="truncate">{cls.classroom}</span>
        </div>
        {cls.scheduleDescription ? (
          <div className="flex items-center gap-1.5 text-neutral-700 font-medium">
            <Clock className="w-3 h-3 text-neutral-500 shrink-0" />
            <span className="truncate text-[11px]">
              {cls.scheduleDescription}
            </span>
          </div>
        ) : null}
      </div>

      <div className="pt-2 mt-2 border-t border-black/10 flex items-center justify-between">
        {(() => {
          const rawOcc = cls.occupied ?? 0;
          const rawVac = cls.vacancies ?? 0;
          const hasRealVac = rawVac > 0;
          const occupied = hasRealVac ? rawOcc : 0;
          const vacancies = hasRealVac ? rawVac : rawOcc;

          return (
            <span className="text-[11px] font-bold text-neutral-600">
              {hasRealVac
                ? `Vagas: ${occupied}/${vacancies}`
                : vacancies > 0
                  ? `Vagas: ${vacancies} ofertadas`
                  : "Vagas a definir"}
            </span>
          );
        })()}

        <Button
          type="button"
          variant={isSelected ? "destructive" : "primary"}
          size="sm"
          disabled={isUnavailable}
          onClick={onToggle}
          aria-pressed={isSelected}
          title={
            hasConflict
              ? `Conflito de horário com ${conflictCodes.join(", ")}`
              : isBlocked
                ? "Esta turma possui horário bloqueado na grade"
                : undefined
          }
          className="h-7 px-3 text-[11px] rounded-lg"
        >
          {isSelected ? "Remover" : "Adicionar"}
        </Button>
      </div>
    </div>
  );
});

export const DisciplineCatalog: React.FC<DisciplineCatalogProps> = ({
  filteredDisciplines,
  selectedClasses,
  expandedDisciplines,
  onToggleExpand,
  onToggleClass,
  catalogTab,
  onCatalogTabChange,
  showCompleted,
  onShowCompletedChange,
  mandatoryCount,
  electiveCount,
  hasCourseProfile,
  curriculumMetaByCode,
  searchQuery,
  onSearchQueryChange,
  departments,
  selectedDeptId,
  onSelectDeptId,
  departmentsMap,
  blockedSlots,
  isScraping = false,
  catalogError = null,
  onRetryCatalog,
}) => {
  const searchInputRef = useRef<HTMLInputElement>(null);
  const shouldReduceMotion = useReducedMotion();
  const isMobile = useMediaQuery(MOBILE_MEDIA_QUERY);

  const [filtersOpen, setFiltersOpen] = useState(false);
  const [scheduleHelpOpen, setScheduleHelpOpen] = useState(false);
  const [onlyEligible, setOnlyEligible] = useState(false);
  const [onlyNoConflict, setOnlyNoConflict] = useState(false);
  const [scheduleInputMode, setScheduleInputMode] =
    useState<ScheduleFilterInputMode>("matrix");
  const [dayShiftFilter, setDayShiftFilter] = useState<DayShiftSelection>({});
  const [scheduleCodeInput, setScheduleCodeInput] = useState("");
  const [showAllClassesMap, setShowAllClassesMap] = useState<
    Record<string, boolean>
  >({});
  const [pagination, setPagination] = useState<{
    key: string;
    count: number;
  }>({ key: "", count: CATALOG_PAGE_SIZE });

  const selectedClassIds = useMemo(
    () => new Set(selectedClasses.map((c) => c.id)),
    [selectedClasses],
  );

  const selectedSlotOwners = useMemo(() => {
    const map = new Map<string, Set<string>>();
    for (const cls of selectedClasses) {
      for (const slot of cls.scheduleSlots) {
        const key = `${slot.day}-${slot.globalSlotIndex}`;
        let owners = map.get(key);
        if (!owners) {
          owners = new Set<string>();
          map.set(key, owners);
        }
        owners.add(cls.disciplineCode);
      }
    }
    return map;
  }, [selectedClasses]);

  const occupiedSlotKeys = useMemo(
    () => buildOccupiedSlotKeys(selectedClasses),
    [selectedClasses],
  );

  const parsedCodeFilter = useMemo(
    () => parseScheduleFilterSlots(scheduleCodeInput),
    [scheduleCodeInput],
  );

  const matrixSlotKeys = useMemo(
    () => slotKeysFromDayShifts(dayShiftFilter),
    [dayShiftFilter],
  );

  const activeSlotKeys =
    scheduleInputMode === "matrix" ? matrixSlotKeys : parsedCodeFilter.slotKeys;
  const hasScheduleFilter = activeSlotKeys.size > 0;
  const hasCodeFilter = scheduleCodeInput.trim().length > 0;
  const hasClassLevelFilter = onlyNoConflict || hasScheduleFilter;

  const activeFilterCount =
    (hasCourseProfile && onlyEligible ? 1 : 0) +
    (hasCourseProfile && showCompleted ? 1 : 0) +
    (onlyNoConflict ? 1 : 0) +
    (hasScheduleFilter ? 1 : 0);

  const hasAnyCatalogFilter = activeFilterCount > 0;

  const clearAllFilters = () => {
    setOnlyEligible(false);
    setOnlyNoConflict(false);
    onShowCompletedChange(false);
    setDayShiftFilter({});
    setScheduleCodeInput("");
    setShowAllClassesMap({});
  };

  const toggleShowAllClasses = (code: string) => {
    setShowAllClassesMap((prev) => ({ ...prev, [code]: !prev[code] }));
  };

  const displayItems = useMemo(() => {
    const items: {
      discipline: ScrapedDiscipline;
      meta?: CurriculumDisciplineMeta;
      matchingClasses: ScrapedClass[];
      hiddenCount: number;
    }[] = [];

    for (const disc of filteredDisciplines) {
      const meta = curriculumMetaByCode?.get(disc.code.toUpperCase());

      if (hasCourseProfile && !showCompleted && meta?.status === "completed") {
        continue;
      }

      if (hasCourseProfile && onlyEligible) {
        if (catalogTab === "all") {
          if (
            meta &&
            (meta.status === "locked" || meta.status === "completed")
          ) {
            continue;
          }
        } else if (!meta || meta.status !== "available") {
          continue;
        }
      }

      if (!hasClassLevelFilter) {
        items.push({
          discipline: disc,
          meta,
          matchingClasses: disc.classes,
          hiddenCount: 0,
        });
        continue;
      }

      const matching = disc.classes.filter((cls) => {
        if (selectedClassIds.has(cls.id)) return true;
        if (
          hasScheduleFilter &&
          !classMatchesSlotFilter(cls, activeSlotKeys, "all")
        ) {
          return false;
        }
        if (
          onlyNoConflict &&
          !classFitsCurrentGrade(cls, occupiedSlotKeys, blockedSlots)
        ) {
          return false;
        }
        return true;
      });

      if (matching.length === 0) continue;

      items.push({
        discipline: disc,
        meta,
        matchingClasses: matching,
        hiddenCount: Math.max(0, disc.classes.length - matching.length),
      });
    }

    return items;
  }, [
    filteredDisciplines,
    curriculumMetaByCode,
    hasCourseProfile,
    showCompleted,
    onlyEligible,
    catalogTab,
    hasClassLevelFilter,
    hasScheduleFilter,
    activeSlotKeys,
    onlyNoConflict,
    occupiedSlotKeys,
    blockedSlots,
    selectedClassIds,
  ]);

  const filterKey = useMemo(() => {
    const codes = filteredDisciplines.map((d) => d.code).join(",");
    const matrixSlots = Array.from(matrixSlotKeys).sort().join(",");
    return `${catalogTab}|${selectedDeptId}|${onlyEligible}|${onlyNoConflict}|${showCompleted}|${scheduleInputMode}|${scheduleCodeInput}|${matrixSlots}|${codes}`;
  }, [
    catalogTab,
    selectedDeptId,
    onlyEligible,
    onlyNoConflict,
    showCompleted,
    scheduleInputMode,
    scheduleCodeInput,
    matrixSlotKeys,
    filteredDisciplines,
  ]);

  const visibleCount =
    pagination.key === filterKey ? pagination.count : CATALOG_PAGE_SIZE;
  const visibleItems = displayItems.slice(0, visibleCount);
  const remainingCount = Math.max(0, displayItems.length - visibleItems.length);
  const nextBatchCount = Math.min(CATALOG_PAGE_SIZE, remainingCount);

  const scheduleSummary = useMemo(
    () => formatSlotKeysSummary(parsedCodeFilter.slotKeys),
    [parsedCodeFilter.slotKeys],
  );

  const searchPlaceholder = "Filtrar disciplinas por código, nome ou sigla...";

  const showNoProfileState =
    !hasCourseProfile &&
    (catalogTab === "mandatory" || catalogTab === "elective");

  return (
    <Card className="overflow-hidden p-0">
      {/* Cabeçalho + Segmented Control (Obrigatórias | Optativas | Toda a UnB) + Busca + Filtros */}
      <div className="p-3.5 sm:p-4 border-b-2 border-black/10 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-extrabold tracking-tight text-black">
            Catálogo de disciplinas
          </h3>
          <span
            className="text-xs font-bold text-neutral-600 tabular-nums shrink-0"
            aria-live="polite"
          >
            {hasAnyCatalogFilter && filteredDisciplines.length > 0
              ? `${displayItems.length} de ${filteredDisciplines.length}`
              : `${displayItems.length} ${displayItems.length === 1 ? "disciplina" : "disciplinas"}`}
          </span>
        </div>

        <SegmentedControl
          size="sm"
          ariaLabel="Escopo do catálogo de disciplinas"
          value={catalogTab}
          onValueChange={(val) => onCatalogTabChange(val as CatalogTab)}
          className="[&>button]:px-1.5 sm:[&>button]:px-3 [&>button]:gap-1"
          options={[
            {
              value: "mandatory",
              label: (
                <span className="whitespace-nowrap">
                  Obrigatórias
                  {hasCourseProfile && mandatoryCount > 0 ? (
                    <span className="hidden sm:inline ml-1 opacity-75 tabular-nums">
                      ({mandatoryCount})
                    </span>
                  ) : null}
                </span>
              ),
            },
            {
              value: "elective",
              label: (
                <span className="whitespace-nowrap">
                  Optativas
                  {hasCourseProfile && electiveCount > 0 ? (
                    <span className="hidden sm:inline ml-1 opacity-75 tabular-nums">
                      ({electiveCount})
                    </span>
                  ) : null}
                </span>
              ),
            },
            {
              value: "all",
              label: <span className="whitespace-nowrap">Toda a UnB</span>,
            },
          ]}
        />

        {/* Campo de busca + gatilho de filtros avançados */}
        <div className="flex items-center gap-2">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400 stroke-[2.5] pointer-events-none" />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => onSearchQueryChange(e.target.value)}
              placeholder={searchPlaceholder}
              aria-label="Buscar disciplina por código, nome ou sigla"
              className={`w-full h-10 md:h-11 md:py-2.5 pl-9 text-sm font-semibold text-black rounded-xl border-2 border-ink focus:outline-hidden focus:ring-2 focus:ring-neo-blue transition-[background-color,border-color] placeholder:text-neutral-500 ${
                searchQuery.trim() ? "bg-pastel-blue pr-9" : "bg-paper pr-3"
              }`}
            />
            {searchQuery ? (
              <button
                type="button"
                onClick={() => {
                  onSearchQueryChange("");
                  searchInputRef.current?.focus();
                }}
                aria-label="Limpar busca"
                className="cursor-pointer absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded-md text-neutral-500 hover:text-black focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-neo-blue"
              >
                <X className="w-3.5 h-3.5 stroke-[2.5]" />
              </button>
            ) : null}
          </div>

          <button
            type="button"
            onClick={() => setFiltersOpen((prev) => !prev)}
            aria-expanded={filtersOpen}
            aria-label={
              activeFilterCount > 0
                ? `Filtros do catálogo (${activeFilterCount} ${activeFilterCount === 1 ? "ativo" : "ativos"})`
                : "Filtros do catálogo"
            }
            className={`relative cursor-pointer shrink-0 h-10 w-10 md:h-11 md:w-11 rounded-xl border-2 border-ink flex items-center justify-center transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-neo-blue ${
              filtersOpen || activeFilterCount > 0
                ? "bg-neo-blue text-white"
                : "bg-paper text-black hover:bg-neutral-100"
            }`}
          >
            <SlidersHorizontal className="w-4 h-4 stroke-[2.5]" />
            {activeFilterCount > 0 ? (
              <span
                aria-hidden="true"
                className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-neo-yellow text-ink border-2 border-ink text-[10px] font-black flex items-center justify-center tabular-nums leading-none"
              >
                {activeFilterCount}
              </span>
            ) : null}
          </button>
        </div>

        {/* Painel expansível de filtros (progressive disclosure) */}
        <AnimatePresence initial={false}>
          {filtersOpen ? (
            <motion.div
              key="catalog-filters"
              initial={
                shouldReduceMotion ? { opacity: 0 } : { height: 0, opacity: 0 }
              }
              animate={
                shouldReduceMotion
                  ? { opacity: 1 }
                  : { height: "auto", opacity: 1 }
              }
              exit={
                shouldReduceMotion ? { opacity: 0 } : { height: 0, opacity: 0 }
              }
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
              className="overflow-hidden"
            >
              <div className="p-3 rounded-xl border-2 border-ink bg-neutral-50 space-y-3 mt-1">
                <div className="space-y-2.5">
                  {hasCourseProfile ? (
                    <label className="cursor-pointer flex items-center justify-between gap-3 text-xs font-bold text-black select-none min-h-[28px]">
                      <span>Pré-requisitos cumpridos</span>
                      <Switch
                        checked={onlyEligible}
                        onCheckedChange={setOnlyEligible}
                      />
                    </label>
                  ) : null}

                  <label className="cursor-pointer flex items-center justify-between gap-3 text-xs font-bold text-black select-none min-h-[28px]">
                    <span>Sem choque na grade</span>
                    <Switch
                      checked={onlyNoConflict}
                      onCheckedChange={setOnlyNoConflict}
                    />
                  </label>

                  {hasCourseProfile ? (
                    <label className="cursor-pointer flex items-center justify-between gap-3 text-xs font-bold text-black select-none min-h-[28px]">
                      <span>Mostrar disciplinas cursadas</span>
                      <Switch
                        checked={showCompleted}
                        onCheckedChange={onShowCompletedChange}
                      />
                    </label>
                  ) : null}
                </div>

                <div className="pt-2.5 border-t border-black/10 space-y-2.5">
                  <div className="flex items-center gap-0.5 md:gap-1 -my-2 md:my-0">
                    <span className="text-[11px] font-black uppercase tracking-wide text-neutral-600">
                      Buscar por horário
                    </span>
                    {isMobile ? (
                      <button
                        type="button"
                        onClick={() => setScheduleHelpOpen(true)}
                        aria-label="Como funciona o código de horário SIGAA"
                        className="cursor-pointer h-12 w-12 shrink-0 flex items-center justify-start pl-1.5 rounded-lg text-neutral-500 hover:text-black transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-neo-blue"
                      >
                        <HelpCircle className="w-4 h-4 stroke-[2.25]" />
                      </button>
                    ) : (
                      <Tooltip>
                        <TooltipTrigger
                          aria-label="Como funciona o código de horário SIGAA"
                          className="cursor-help h-6 w-6 shrink-0 flex items-center justify-center rounded-full text-neutral-500 hover:text-black transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-neo-blue"
                        >
                          <HelpCircle className="w-3.5 h-3.5 stroke-[2.5]" />
                        </TooltipTrigger>
                        <TooltipContent
                          side="top"
                          align="start"
                          className="max-w-[290px] p-3 text-left"
                        >
                          <p className="text-xs font-extrabold text-black mb-1.5">
                            Código de horário SIGAA
                          </p>
                          <ScheduleCodeHelpContent />
                        </TooltipContent>
                      </Tooltip>
                    )}
                  </div>

                  <SegmentedControl<ScheduleFilterInputMode>
                    size="sm"
                    ariaLabel="Forma de filtrar por horário"
                    value={scheduleInputMode}
                    onValueChange={setScheduleInputMode}
                    options={[
                      { value: "matrix", label: "Dia e turno" },
                      { value: "code", label: "Código Horário" },
                    ]}
                  />

                  {scheduleInputMode === "matrix" ? (
                    <DayShiftMatrix
                      compact
                      showClearAction={false}
                      value={dayShiftFilter}
                      onChange={setDayShiftFilter}
                      label="Dias e turnos"
                    />
                  ) : (
                    <div className="space-y-1.5">
                      <input
                        type="text"
                        value={scheduleCodeInput}
                        onChange={(e) => setScheduleCodeInput(e.target.value)}
                        placeholder="Ex.: 2M12 35T23 6M1234"
                        aria-label="Códigos de horário SIGAA"
                        className={`w-full h-9 px-3 text-xs font-mono font-bold uppercase text-black rounded-lg border-2 border-ink focus:outline-hidden focus:ring-2 focus:ring-neo-blue placeholder:font-sans placeholder:normal-case placeholder:font-semibold placeholder:text-neutral-500 ${
                          hasCodeFilter ? "bg-pastel-blue" : "bg-paper"
                        }`}
                      />
                      {parsedCodeFilter.invalidTokens.length > 0 ? (
                        <p className="text-[11px] font-bold text-ink-error">
                          Código inválido:{" "}
                          {parsedCodeFilter.invalidTokens.join(", ")}
                        </p>
                      ) : scheduleSummary ? (
                        <p className="text-[11px] font-semibold text-neutral-600">
                          {scheduleSummary}
                        </p>
                      ) : null}
                    </div>
                  )}

                  {hasScheduleFilter ? (
                    <p className="text-[11px] font-medium text-neutral-600 leading-snug">
                      Mostrando apenas turmas que cabem inteiras nos horários
                      marcados.
                    </p>
                  ) : null}
                </div>

                {hasAnyCatalogFilter ? (
                  <div className="pt-2 border-t border-black/10 flex justify-end">
                    <button
                      type="button"
                      onClick={clearAllFilters}
                      className="cursor-pointer text-[11px] font-bold text-blue-ink hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-neo-blue rounded px-1"
                    >
                      Limpar filtros
                    </button>
                  </div>
                ) : null}
              </div>
            </motion.div>
          ) : null}
        </AnimatePresence>

        {/* Select de departamento exibido exclusivamente na aba "Toda a UnB" */}
        {catalogTab === "all" ? (
          <DepartmentSelect
            departments={departments}
            value={selectedDeptId}
            onChange={onSelectDeptId}
          />
        ) : null}
      </div>

      {/* Dica discreta na aba Toda a UnB sem termo, sem filtro e sem departamento */}
      {catalogTab === "all" &&
      selectedDeptId === "ALL" &&
      !searchQuery.trim() &&
      !hasAnyCatalogFilter &&
      displayItems.length > 0 ? (
        <div className="px-4 py-2 bg-pastel-blue border-b-2 border-black/10 text-[11px] font-semibold text-neutral-700">
          Mostrando as primeiras {displayItems.length} disciplinas da UnB. Use a
          busca, os filtros ou o departamento acima para refinar.
        </div>
      ) : null}

      {/* Lista ou estados vazios */}
      {showNoProfileState ? (
        <div className="p-8 text-center bg-paper space-y-3">
          <div className="w-10 h-10 mx-auto bg-pastel-blue border-2 border-ink rounded-xl flex items-center justify-center">
            <Search className="w-4 h-4 stroke-[2.5] text-blue-ink" />
          </div>
          <div className="space-y-1">
            <p className="text-xs font-extrabold text-black">
              Curso ainda não identificado
            </p>
            <p className="text-[11px] font-semibold text-neutral-600 max-w-xs mx-auto">
              Importe seu histórico ou selecione seu curso em Meu Curso para
              listar suas{" "}
              {catalogTab === "mandatory" ? "obrigatórias" : "optativas"}{" "}
              automaticamente.
            </p>
          </div>
          <div className="flex justify-center">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onCatalogTabChange("all")}
            >
              Explorar Toda a UnB
            </Button>
          </div>
        </div>
      ) : displayItems.length === 0 && isScraping ? (
        <CatalogSkeleton />
      ) : displayItems.length === 0 && catalogError ? (
        <div className="p-8 text-center bg-paper space-y-2">
          <img
            src="/sarue-doubt.png"
            alt=""
            aria-hidden="true"
            className="w-16 h-16 object-contain mx-auto select-none pointer-events-none"
          />
          <p className="text-xs font-extrabold text-black">
            Não conseguimos carregar as turmas
          </p>
          <p className="text-[11px] font-semibold text-neutral-600 max-w-xs mx-auto">
            Ocorreu um problema ao buscar o catálogo da UnB. Verifique sua
            conexão e tente de novo.
          </p>
          <div className="pt-2 flex justify-center">
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={onRetryCatalog}
            >
              <RefreshCw className="w-3.5 h-3.5 stroke-[2.5]" />
              Tentar novamente
            </Button>
          </div>
        </div>
      ) : displayItems.length === 0 ? (
        <div className="p-8 text-center bg-paper space-y-2">
          <div className="w-10 h-10 mx-auto bg-pastel-blue border-2 border-ink rounded-xl flex items-center justify-center">
            <Search className="w-4 h-4 stroke-[2.5] text-blue-ink" />
          </div>
          <p className="text-xs font-extrabold text-black">
            Nenhuma disciplina encontrada
          </p>
          <p className="text-[11px] font-semibold text-neutral-600 max-w-xs mx-auto">
            {hasAnyCatalogFilter
              ? "Nenhuma disciplina atende aos filtros selecionados. Ajuste os horários ou limpe os filtros."
              : searchQuery.trim()
                ? `Nenhuma disciplina corresponde a "${searchQuery}". Tente outro nome, código ou busque em Toda a UnB.`
                : catalogTab === "mandatory"
                  ? "Nenhuma obrigatória pendente ofertada neste semestre."
                  : catalogTab === "elective"
                    ? "Nenhuma optativa pendente da sua matriz ofertada neste semestre."
                    : "Nenhuma turma encontrada para os filtros selecionados."}
          </p>
          <div className="pt-1 flex flex-wrap justify-center gap-2">
            {hasAnyCatalogFilter ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={clearAllFilters}
              >
                Limpar filtros
              </Button>
            ) : null}
            {catalogTab !== "all" ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onCatalogTabChange("all")}
              >
                Buscar em Toda a UnB
              </Button>
            ) : null}
          </div>
        </div>
      ) : (
        <div className="lg:max-h-[70vh] lg:overflow-y-auto divide-y-2 divide-black/10 bg-paper">
          {visibleItems.map(
            ({ discipline, meta, matchingClasses, hiddenCount }) => {
              const showAll = Boolean(showAllClassesMap[discipline.code]);
              return (
                <DisciplineRow
                  key={discipline.code}
                  discipline={discipline}
                  meta={meta}
                  visibleClasses={
                    showAll ? discipline.classes : matchingClasses
                  }
                  hiddenClassesCount={hiddenCount}
                  showAllClasses={showAll}
                  onToggleShowAllClasses={toggleShowAllClasses}
                  isExpanded={expandedDisciplines[discipline.code] ?? false}
                  isDisciplineSelected={selectedClasses.some(
                    (c) => c.disciplineCode === discipline.code,
                  )}
                  selectedClassIds={selectedClassIds}
                  selectedSlotOwners={selectedSlotOwners}
                  blockedSlots={blockedSlots}
                  deptName={departmentsMap?.get(discipline.departmentId)}
                  onToggleExpand={onToggleExpand}
                  onToggleClass={onToggleClass}
                />
              );
            },
          )}

          {remainingCount > 0 ? (
            <div className="p-3.5 bg-neutral-50 flex flex-col items-center gap-2">
              <p className="text-[11px] font-semibold text-neutral-600 tabular-nums">
                Mostrando {visibleItems.length} de {displayItems.length}{" "}
                disciplinas
              </p>
              <Button
                type="button"
                variant="outline"
                size="md"
                onClick={() =>
                  setPagination({
                    key: filterKey,
                    count: visibleCount + CATALOG_PAGE_SIZE,
                  })
                }
                className="w-full sm:w-auto"
              >
                Mostrar mais {nextBatchCount}
              </Button>
            </div>
          ) : null}
        </div>
      )}
      <BottomSheet
        open={isMobile && scheduleHelpOpen}
        onClose={() => setScheduleHelpOpen(false)}
        aria-label="Como funciona o código de horário SIGAA"
      >
        <div className="px-4 max-h-[calc(85dvh-2rem)] overflow-y-auto overflow-x-hidden pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
          <div className="flex items-center justify-between gap-2 pb-3 border-b-2 border-black/10">
            <h2 className="text-base font-extrabold tracking-tight text-black">
              Código de horário SIGAA
            </h2>
          </div>
          <div className="pt-3 pb-1">
            <ScheduleCodeHelpContent />
          </div>
        </div>
      </BottomSheet>
    </Card>
  );
};
