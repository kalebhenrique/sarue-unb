import React, { useRef } from "react";
import {
  Card,
  Button,
  Badge,
  SegmentedControl,
  Skeleton,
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
} from "lucide-react";
import type { Department, ScrapedDiscipline, ScrapedClass } from "@/core";
import { classHitsBlockedSlots } from "@/core";
import type { CatalogTab } from "@/hooks/useGrade";
import { DepartmentSelect } from "./DepartmentSelect";

export interface DisciplineCatalogProps {
  filteredDisciplines: ScrapedDiscipline[];
  selectedClasses: ScrapedClass[];
  expandedDisciplines: Record<string, boolean>;
  onToggleExpand: (code: string) => void;
  onToggleClass: (cls: ScrapedClass) => void;
  catalogTab: CatalogTab;
  onCatalogTabChange: (tab: CatalogTab) => void;
  mandatoryCount: number;
  electiveCount: number;
  hasCourseProfile: boolean;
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
      <div
        key={i}
        className="p-3.5 border-b-2 border-black/10 last:border-b-0"
      >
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
  return (
    <div className="transition-colors">
      <button
        type="button"
        onClick={() => onToggleExpand(discipline.code)}
        aria-expanded={isExpanded}
        className="cursor-pointer w-full text-left p-3.5 flex items-start justify-between gap-3 hover:bg-neutral-50 transition-colors"
      >
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 mb-1 flex-wrap">
            <span className="text-[11px] font-bold text-neutral-600">
              {discipline.classes.length}{" "}
              {discipline.classes.length === 1 ? "turma" : "turmas"}
            </span>
            {isDisciplineSelected ? (
              <Badge variant="success" size="sm">
                Na Grade
              </Badge>
            ) : null}
            {deptShort ? (
              <span
                className="text-[11px] font-bold text-neutral-600 uppercase tracking-wider truncate max-w-[200px]"
                title={deptName}
              >
                • {deptShort}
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
          {discipline.classes.map((cls) => {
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
          ? "border-ink bg-pastel-green shadow-[2px_2px_0px_0px_var(--neo-shadow)]"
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
  mandatoryCount,
  electiveCount,
  hasCourseProfile,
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

  const selectedClassIds = React.useMemo(
    () => new Set(selectedClasses.map((c) => c.id)),
    [selectedClasses],
  );

  const selectedSlotOwners = React.useMemo(() => {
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

  const searchPlaceholder =
    "Filtrar disciplinas por código, nome ou sigla...";

  const showNoProfileState =
    !hasCourseProfile &&
    (catalogTab === "mandatory" || catalogTab === "elective");

  return (
    <Card className="overflow-hidden p-0">
      {/* Cabeçalho + Segmented Control (Obrigatórias | Optativas | Toda a UnB) + Busca */}
      <div className="p-3.5 sm:p-4 bg-paper border-b-2 border-black/10 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-extrabold tracking-tight text-black">
            Catálogo de disciplinas
          </h3>
          <span
            className="text-xs font-bold text-neutral-600 tabular-nums shrink-0"
            aria-live="polite"
          >
            {filteredDisciplines.length}{" "}
            {filteredDisciplines.length === 1 ? "disciplina" : "disciplinas"}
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
              label: (
                <span className="whitespace-nowrap">Toda a UnB</span>
              ),
            },
          ]}
        />

        {/* Campo de busca compacto */}
        <div className="relative">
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
              className="cursor-pointer absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-md text-neutral-400 hover:text-black focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-neo-blue"
            >
              <X className="w-3.5 h-3.5 stroke-[2.5]" />
            </button>
          ) : null}
        </div>

        {/* Select de departamento exibido exclusivamente na aba "Toda a UnB" */}
        {catalogTab === "all" ? (
          <DepartmentSelect
            departments={departments}
            value={selectedDeptId}
            onChange={onSelectDeptId}
          />
        ) : null}
      </div>

      {/* Dica discreta na aba Toda a UnB sem termo e sem departamento */}
      {catalogTab === "all" &&
      selectedDeptId === "ALL" &&
      !searchQuery.trim() &&
      filteredDisciplines.length > 0 ? (
        <div className="px-4 py-2 bg-pastel-blue border-b-2 border-black/10 text-[11px] font-semibold text-neutral-700">
          Mostrando as primeiras {filteredDisciplines.length} disciplinas da UnB.
          Use a busca ou o departamento acima para filtrar.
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
              listar suas {catalogTab === "mandatory" ? "obrigatórias" : "optativas"}{" "}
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
      ) : filteredDisciplines.length === 0 && isScraping ? (
        <CatalogSkeleton />
      ) : filteredDisciplines.length === 0 && catalogError ? (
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
      ) : filteredDisciplines.length === 0 ? (
        <div className="p-8 text-center bg-paper space-y-2">
          <div className="w-10 h-10 mx-auto bg-pastel-blue border-2 border-ink rounded-xl flex items-center justify-center">
            <Search className="w-4 h-4 stroke-[2.5] text-blue-ink" />
          </div>
          <p className="text-xs font-extrabold text-black">
            Nenhuma disciplina encontrada
          </p>
          <p className="text-[11px] font-semibold text-neutral-600 max-w-xs mx-auto">
            {searchQuery.trim()
              ? `Nenhuma disciplina corresponde a "${searchQuery}". Tente outro nome, código ou busque em Toda a UnB.`
              : catalogTab === "mandatory"
                ? "Nenhuma obrigatória pendente ofertada neste semestre."
                : catalogTab === "elective"
                  ? "Nenhuma optativa pendente da sua matriz ofertada neste semestre."
                  : "Nenhuma turma encontrada para os filtros selecionados."}
          </p>
          {catalogTab !== "all" ? (
            <div className="pt-1 flex justify-center">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onCatalogTabChange("all")}
              >
                Buscar em Toda a UnB
              </Button>
            </div>
          ) : null}
        </div>
      ) : (
        <div className="max-h-[640px] lg:max-h-[70vh] overflow-y-auto divide-y-2 divide-black/10 bg-paper">
          {filteredDisciplines.map((discipline) => (
            <DisciplineRow
              key={discipline.code}
              discipline={discipline}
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
          ))}
        </div>
      )}
    </Card>
  );
};
