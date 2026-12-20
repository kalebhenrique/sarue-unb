import React, { useMemo, useState } from "react";
import {
  Archive,
  ArrowLeft,
  Calculator,
  CalendarX,
  CheckSquare,
  GraduationCap,
  Info,
  MoreVertical,
} from "lucide-react";
import {
  Badge,
  BottomSheet,
  Button,
  Card,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  EmptyState,
  HeaderIconButton,
  PageContainer,
  PageHeader,
  Pagination,
  SegmentedControl,
  toast,
} from "@/components/ui";
import { FeedList } from "@/components/feed/FeedList";
import { FeedToolbar } from "@/components/feed/FeedToolbar";
import { ScrollToTopFab } from "@/components/evaluations";
import { useFeedSelection } from "@/hooks/useFeedSelection";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import {
  calculateAbsenceRisk,
  DEFAULT_GRADE_FORMULA,
  getDefaultAcademicSemester,
  getDisciplineGradeData,
} from "@/core";
import type {
  Discipline,
  FeedItem,
  FeedItemType,
  PlatformType,
} from "@/core";
import { AbsenceSection, readAbsenceOverride } from "./AbsenceSection";
import { CourseDocumentsSection } from "./CourseDocumentsSection";
import { getEffectiveAbsences } from "./DisciplineCard";
import {
  GradeFormulaSection,
  renderGradeSummaryBadge,
} from "./GradeFormulaSection";
import { hasTeachingPlanData, TeachingPlanSection } from "./TeachingPlanSection";

const PLATFORM_LABELS: Record<PlatformType, string> = {
  sigaa: "Sigaa",
  aprender3: "Aprender 3",
  teams: "Teams",
};

const DRILL_PAGE_SIZE = 25;

interface DisciplineDetailViewProps {
  discipline: Discipline;
  disciplines: Discipline[];
  items: FeedItem[];
  showArchived: boolean;
  setShowArchived: (next: boolean) => void;
  toggleTaskCompleted: (id: string) => void;
  archiveFeedItem: (id: string, archive: boolean) => Promise<void>;
  completeTasksBatch: (ids: string[]) => Promise<void>;
  archiveItemsBatch: (ids: string[], archive: boolean) => Promise<void>;
  absenceOverridesVersion: number;
  absenceOverride: number | null;
  onAbsenceOverrideChange: (value: number | null) => void;
  unreadDocumentIds: ReadonlySet<string>;
  onDocumentOpened: (docId: string) => void;
  onBack: () => void;
}

export const DisciplineDetailView: React.FC<DisciplineDetailViewProps> = ({
  discipline,
  disciplines,
  items,
  showArchived,
  setShowArchived,
  toggleTaskCompleted,
  archiveFeedItem,
  completeTasksBatch,
  archiveItemsBatch,
  absenceOverridesVersion,
  absenceOverride,
  onAbsenceOverrideChange,
  unreadDocumentIds,
  onDocumentOpened,
  onBack,
}) => {
  const isMobile = useMediaQuery("(max-width: 767px)");

  const [gradeSheetOpen, setGradeSheetOpen] = useState(false);
  const [absenceSheetOpen, setAbsenceSheetOpen] = useState(false);
  const [detailsSheetOpen, setDetailsSheetOpen] = useState(false);
  const [liveGradeDraft, setLiveGradeDraft] = useState<{
    disciplineId: string;
    formula: string;
    grades: Record<string, number | null>;
  } | null>(null);
  const [drillSearchQuery, setDrillSearchQuery] = useState("");
  const [drillCategory, setDrillCategory] = useState<FeedItemType | "all">(
    "all",
  );
  const [drillPlatform, setDrillPlatform] = useState<PlatformType | "all">(
    "all",
  );
  const [drillPage, setDrillPage] = useState(1);
  const [detailTab, setDetailTab] = useState<
    "feed" | "teaching-plan" | "documents"
  >("feed");

  const updateDrillSearchQuery = (q: string) => {
    setDrillSearchQuery(q);
    setDrillPage(1);
  };

  const updateDrillCategory = (cat: FeedItemType | "all") => {
    setDrillCategory(cat);
    setDrillPage(1);
  };

  const updateDrillPlatform = (plat: PlatformType | "all") => {
    setDrillPlatform(plat);
    setDrillPage(1);
  };

  const toggleShowArchived = () => {
    setShowArchived(!showArchived);
    setDrillPage(1);
  };

  const gradeSummaryBadge = useMemo(() => {
    if (liveGradeDraft && liveGradeDraft.disciplineId === discipline.id) {
      return renderGradeSummaryBadge(
        liveGradeDraft.formula,
        liveGradeDraft.grades,
      );
    }
    void absenceOverridesVersion;
    const stored = getDisciplineGradeData(discipline);
    return renderGradeSummaryBadge(
      stored.formula || DEFAULT_GRADE_FORMULA,
      stored.values,
    );
  }, [discipline, liveGradeDraft, absenceOverridesVersion]);

  const drillPlatforms = useMemo(() => {
    const platforms: PlatformType[] = [];
    if (discipline.sigaaCourse) platforms.push("sigaa");
    if (discipline.aprenderCourses.length > 0) platforms.push("aprender3");
    if (discipline.teamsCourses && discipline.teamsCourses.length > 0) {
      platforms.push("teams");
    }
    return platforms;
  }, [discipline]);

  const drillPlatformOptions = useMemo(
    () => [
      { value: "all" as PlatformType | "all", label: "Todas" },
      ...drillPlatforms.map((platform) => ({
        value: platform,
        label: PLATFORM_LABELS[platform],
      })),
    ],
    [drillPlatforms],
  );

  const disciplineAllItems = useMemo(() => {
    return items.filter((item) => {
      return (
        item.courseName === discipline.name ||
        (discipline.code && item.courseCode === discipline.code) ||
        discipline.aprenderCourses.some(
          (ac) =>
            ac.name === item.courseName ||
            (ac.code && item.courseCode === ac.code),
        ) ||
        (discipline.teamsCourses &&
          discipline.teamsCourses.some(
            (tc) =>
              tc.name === item.courseName ||
              (tc.code && item.courseCode === tc.code),
          ))
      );
    });
  }, [items, discipline]);

  const disciplineFeedItems = useMemo(() => {
    return disciplineAllItems.filter((item) => {
      if (drillPlatform !== "all" && item.platform !== drillPlatform) {
        return false;
      }
      if (drillCategory !== "all" && item.itemType !== drillCategory) {
        return false;
      }
      if (drillSearchQuery.trim().length > 0) {
        const q = drillSearchQuery.trim().toLowerCase();
        const matchTitle = item.title.toLowerCase().includes(q);
        const matchContent = item.content.toLowerCase().includes(q);
        const matchAuthor = item.author?.toLowerCase().includes(q) ?? false;
        if (!matchTitle && !matchContent && !matchAuthor) {
          return false;
        }
      }
      return true;
    });
  }, [disciplineAllItems, drillPlatform, drillCategory, drillSearchQuery]);

  const drillPageCount = Math.max(
    1,
    Math.ceil(disciplineFeedItems.length / DRILL_PAGE_SIZE),
  );
  const safeDrillPage = Math.min(drillPage, drillPageCount);
  const drillPageItems = disciplineFeedItems.slice(
    (safeDrillPage - 1) * DRILL_PAGE_SIZE,
    safeDrillPage * DRILL_PAGE_SIZE,
  );

  const drillPageIds = useMemo(
    () => drillPageItems.map((i) => i.id),
    [drillPageItems],
  );
  const selection = useFeedSelection(
    drillPageIds,
    `${discipline.id}|${drillSearchQuery}|${drillCategory}|${drillPlatform}|${showArchived}|${safeDrillPage}`,
  );
  const { isSelecting, selectedIds } = selection;
  const selectedItems = useMemo(
    () => drillPageItems.filter((i) => selectedIds.has(i.id)),
    [drillPageItems, selectedIds],
  );
  const selectedCount = selectedItems.length;
  const selectedTaskCount = selectedItems.filter(
    (i) => i.itemType === "assignment",
  ).length;
  const allSelected =
    drillPageItems.length > 0 &&
    drillPageItems.every((i) => selectedIds.has(i.id));

  const handleBatchComplete = async () => {
    const ids = selectedItems
      .filter((i) => i.itemType === "assignment")
      .map((i) => i.id);
    if (ids.length === 0) return;
    await completeTasksBatch(ids);
    const n = ids.length;
    toast.add({
      title: n === 1 ? "Tarefa concluída" : `${n} tarefas concluídas`,
      description:
        n === 1
          ? "A tarefa foi marcada como concluída."
          : "As tarefas foram marcadas como concluídas.",
      type: "success",
      timeout: 4000,
    });
  };

  const handleBatchArchive = async () => {
    const ids = selectedItems.map((i) => i.id);
    if (ids.length === 0) return;
    await archiveItemsBatch(ids, true);
    const n = ids.length;
    toast.add({
      title: n === 1 ? "Item arquivado" : `${n} itens arquivados`,
      description:
        n === 1
          ? "O item foi movido para os Arquivados."
          : "Os itens foram movidos para os Arquivados.",
      type: "info",
      timeout: 5000,
    });
    selection.clear();
  };

  const handleBatchRestore = async () => {
    const ids = selectedItems.map((i) => i.id);
    if (ids.length === 0) return;
    await archiveItemsBatch(ids, false);
    const n = ids.length;
    toast.add({
      title: n === 1 ? "Item desarquivado" : `${n} itens desarquivados`,
      description:
        n === 1
          ? "O item retornou ao feed ativo da disciplina."
          : "Os itens retornaram ao feed ativo da disciplina.",
      type: "success",
      timeout: 4000,
    });
    selection.clear();
  };

  const handleArchive = async (id: string) => {
    await archiveFeedItem(id, true);
    toast.add({
      title: "Item arquivado",
      description: "O item foi movido para os Arquivados.",
      type: "info",
      timeout: 5000,
    });
  };

  const handleRestore = async (id: string) => {
    await archiveFeedItem(id, false);
    toast.add({
      title: "Item desarquivado",
      description: "O item retornou ao feed ativo da disciplina.",
      type: "success",
      timeout: 4000,
    });
  };

  const absencesCount = getEffectiveAbsences(discipline);
  const hasManualAbsenceOverride = readAbsenceOverride(discipline.id) !== null;
  const maxAbsences =
    discipline.maxAbsences ?? discipline.sigaaCourse?.maxAbsences;

  const drillAbsenceStatus =
    absencesCount !== undefined || discipline.sigaaCourse
      ? calculateAbsenceRisk({
          absences: absencesCount,
          maxAbsences,
          schedule: discipline.schedule || discipline.sigaaCourse?.schedule,
        })
      : null;

  const hasTeachingPlan = hasTeachingPlanData(discipline.teachingPlan);
  const courseDocuments =
    discipline.documents ?? discipline.sigaaCourse?.documents ?? [];
  const hasDocumentsTab = courseDocuments.length > 0;

  const detailTabs: {
    value: "feed" | "teaching-plan" | "documents";
    label: string;
  }[] = [{ value: "feed", label: "Mural" }];
  if (hasTeachingPlan) {
    detailTabs.push({ value: "teaching-plan", label: "Ementa" });
  }
  if (hasDocumentsTab) {
    detailTabs.push({ value: "documents", label: "Documentos" });
  }

  const effectiveDetailTab = detailTabs.some((t) => t.value === detailTab)
    ? detailTab
    : "feed";
  const handleDetailTabChange = (nextTab: string) => {
    const normalized =
      nextTab === "teaching-plan" || nextTab === "documents" ? nextTab : "feed";
    if (normalized !== "feed" && isSelecting) {
      selection.exit();
    }
    setDetailTab(normalized);
  };

  const metaItems = [
    discipline.turma || null,
    discipline.professor ? `Prof. ${discipline.professor}` : null,
    discipline.classroom ? `Sala ${discipline.classroom}` : null,
    discipline.schedule || null,
    discipline.semester || null,
  ].filter((part): part is string => Boolean(part));

  const hasAbsencesData =
    drillAbsenceStatus && getEffectiveAbsences(discipline) !== undefined;
  const isAbsenceDanger = Boolean(
    drillAbsenceStatus &&
      (drillAbsenceStatus.isExceeded || drillAbsenceStatus.isCritical),
  );
  const isAbsenceWarn = Boolean(
    drillAbsenceStatus && drillAbsenceStatus.isAtRisk && !isAbsenceDanger,
  );

  return (
    <PageContainer>
      <PageHeader
        icon={GraduationCap}
        title={discipline.name}
        count={disciplineAllItems.length}
        subtitle={`(${disciplineAllItems.length} ${disciplineAllItems.length === 1 ? "resultado" : "resultados"})`}
        onBack={onBack}
        backLabel="Voltar para disciplinas"
        mobileActions={
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <HeaderIconButton
                  aria-label="Mais ações da disciplina"
                  hasActiveIndicator={showArchived || isSelecting}
                >
                  <MoreVertical className="w-4 h-4 stroke-[2.5]" />
                </HeaderIconButton>
              }
            />
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={toggleShowArchived}>
                <Archive className="w-4 h-4 stroke-[2.5]" />
                {showArchived ? "Ver itens ativos" : "Ver Arquivados"}
              </DropdownMenuItem>
              {disciplineFeedItems.length > 0 ? (
                <DropdownMenuItem
                  onClick={isSelecting ? selection.exit : selection.enter}
                >
                  <CheckSquare className="w-4 h-4 stroke-[2.5]" />
                  {isSelecting ? "Sair da seleção" : "Selecionar"}
                </DropdownMenuItem>
              ) : null}
              <DropdownMenuItem onClick={() => setDetailsSheetOpen(true)}>
                <Info className="w-4 h-4 stroke-[2.5]" />
                Detalhes da turma
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        }
        actions={
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onBack}
            className="cursor-pointer flex items-center gap-1.5 font-bold"
          >
            <ArrowLeft className="w-3.5 h-3.5 stroke-[2.5]" />
            <span>Voltar</span>
          </Button>
        }
      />

      {isMobile ? (
        <>
          <Card className="p-3 space-y-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              {discipline.sigaaCourse ? (
                <Badge variant="sigaa" size="sm">
                  SIGAA
                </Badge>
              ) : null}
              {discipline.aprenderCourses.length > 0 ? (
                <Badge variant="aprender3" size="sm">
                  Aprender 3
                </Badge>
              ) : null}
              {discipline.teamsCourses && discipline.teamsCourses.length > 0 ? (
                <Badge variant="teams" size="sm">
                  Teams
                </Badge>
              ) : null}
              {gradeSummaryBadge}
            </div>

            {discipline.professor || discipline.classroom ? (
              <p className="text-xs font-semibold text-neutral-700 truncate">
                {[
                  discipline.professor ? `Prof. ${discipline.professor}` : null,
                  discipline.classroom ? `Sala ${discipline.classroom}` : null,
                  discipline.schedule || null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            ) : null}

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setGradeSheetOpen(true)}
                className="cursor-pointer flex items-center justify-center gap-2 min-h-[44px] px-2.5 py-2 rounded-lg border-2 border-ink bg-cream dark:bg-btn-raise text-black font-extrabold text-xs shadow-neo-sm hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-neo-xs active:translate-x-[2px] active:translate-y-[2px] active:shadow-none hover:bg-pastel-blue transition-[transform,box-shadow,background-color]"
              >
                <Calculator className="w-4 h-4 shrink-0 text-blue-ink stroke-[2.5]" />
                <span className="truncate">Calc. de Nota</span>
              </button>

              <button
                type="button"
                onClick={() => setAbsenceSheetOpen(true)}
                className={`cursor-pointer flex items-center justify-center gap-2 min-h-[44px] px-2.5 py-2 rounded-lg border-2 border-ink font-extrabold text-xs shadow-neo-sm hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-neo-xs active:translate-x-[2px] active:translate-y-[2px] active:shadow-none transition-[transform,box-shadow,background-color] ${
                  isAbsenceDanger
                    ? "bg-pastel-red text-black"
                    : isAbsenceWarn
                      ? "bg-pastel-yellow text-black"
                      : "bg-cream dark:bg-btn-raise text-black hover:bg-pastel-blue"
                }`}
              >
                <CalendarX
                  className={`w-4 h-4 shrink-0 stroke-[2.5] ${
                    isAbsenceDanger ? "text-neo-coral" : "text-blue-ink"
                  }`}
                />
                <span className="truncate">
                  {hasAbsencesData && drillAbsenceStatus
                    ? `Faltas (${drillAbsenceStatus.absences}/${drillAbsenceStatus.maxAbsences})`
                    : "Controle de Faltas"}
                </span>
              </button>
            </div>

            {detailTabs.length > 1 ? (
              <div className="pt-2.5 border-t-2 border-black/10">
                <SegmentedControl
                  size="sm"
                  value={effectiveDetailTab}
                  onValueChange={handleDetailTabChange}
                  ariaLabel="Seções da disciplina"
                  className={`w-full grid ${
                    detailTabs.length === 3 ? "grid-cols-3" : "grid-cols-2"
                  }`}
                  options={detailTabs}
                />
              </div>
            ) : null}
          </Card>

          <BottomSheet
            open={gradeSheetOpen}
            onClose={() => setGradeSheetOpen(false)}
            aria-label="Calculadora de Nota"
          >
            <div className="px-4 h-[82dvh] overflow-y-auto overflow-x-hidden pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
              <div className="flex items-center gap-2.5 pb-3 mb-2 border-b-2 border-black/10">
                <div className="w-8 h-8 rounded-lg bg-sticker-blue border-2 border-ink flex items-center justify-center text-ink shrink-0">
                  <Calculator className="w-4 h-4 stroke-[2.5]" />
                </div>
                <h2 className="text-base font-black text-black">
                  Calculadora de Nota
                </h2>
              </div>
              <GradeFormulaSection
                key={`mobile-grade-${discipline.id}`}
                discipline={discipline}
                embedded
                forceExpanded
                hideHeader
                onDraftChange={(draft) =>
                  setLiveGradeDraft({
                    disciplineId: discipline.id,
                    ...draft,
                  })
                }
              />
            </div>
          </BottomSheet>

          <BottomSheet
            open={absenceSheetOpen}
            onClose={() => setAbsenceSheetOpen(false)}
            aria-label="Controle de Faltas"
          >
            <div className="px-4 max-h-[calc(85dvh-2rem)] overflow-y-auto overflow-x-hidden pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
              <div className="flex items-center gap-2.5 pb-3 mb-2 border-b-2 border-black/10">
                <div className="w-8 h-8 rounded-lg bg-neo-yellow border-2 border-ink flex items-center justify-center text-ink shrink-0">
                  <CalendarX className="w-4 h-4 stroke-[2.5]" />
                </div>
                <h2 className="text-base font-black text-black">
                  Controle de Faltas
                </h2>
              </div>
              <AbsenceSection
                key={`mobile-absence-${discipline.id}`}
                discipline={discipline}
                override={absenceOverride}
                onOverrideChange={onAbsenceOverrideChange}
                embedded
                forceExpanded
                hideHeader
              />
            </div>
          </BottomSheet>

          <BottomSheet
            open={detailsSheetOpen}
            onClose={() => setDetailsSheetOpen(false)}
            aria-label="Detalhes da turma"
          >
            <div className="px-4 max-h-[calc(85dvh-2rem)] overflow-y-auto overflow-x-hidden pb-[calc(1.25rem+env(safe-area-inset-bottom))] space-y-3">
              <h2 className="text-base font-black text-black pb-2 border-b-2 border-black/10">
                Detalhes da turma
              </h2>
              <div className="space-y-2 text-xs font-semibold text-neutral-700">
                <div>
                  <span className="font-extrabold text-black">Disciplina:</span>{" "}
                  {discipline.name}
                </div>
                {discipline.code ? (
                  <div>
                    <span className="font-extrabold text-black">Código:</span>{" "}
                    {discipline.code}
                  </div>
                ) : null}
                {discipline.turma ? (
                  <div>
                    <span className="font-extrabold text-black">Turma:</span>{" "}
                    {discipline.turma}
                  </div>
                ) : null}
                {discipline.professor ? (
                  <div>
                    <span className="font-extrabold text-black">Docente:</span>{" "}
                    {discipline.professor}
                  </div>
                ) : null}
                {discipline.classroom ? (
                  <div>
                    <span className="font-extrabold text-black">Local:</span>{" "}
                    {discipline.classroom}
                  </div>
                ) : null}
                {discipline.schedule ? (
                  <div>
                    <span className="font-extrabold text-black">Horário:</span>{" "}
                    {discipline.schedule}
                  </div>
                ) : null}
                {discipline.semester ? (
                  <div>
                    <span className="font-extrabold text-black">Semestre:</span>{" "}
                    {discipline.semester}
                  </div>
                ) : null}
              </div>
            </div>
          </BottomSheet>
        </>
      ) : (
        <Card className="p-4 sm:p-5 space-y-3 pb-5">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
            <div className="flex flex-wrap items-center gap-1.5">
              {discipline.sigaaCourse ? (
                <Badge variant="sigaa" size="sm">
                  SIGAA
                </Badge>
              ) : null}
              {discipline.aprenderCourses.length > 0 ? (
                <Badge variant="aprender3" size="sm">
                  Aprender 3
                </Badge>
              ) : null}
              {discipline.teamsCourses && discipline.teamsCourses.length > 0 ? (
                <Badge variant="teams" size="sm">
                  Teams
                </Badge>
              ) : null}
              {hasAbsencesData && drillAbsenceStatus ? (
                <Badge
                  variant={
                    drillAbsenceStatus.absences === 0
                      ? "success"
                      : drillAbsenceStatus.isExceeded ||
                          drillAbsenceStatus.isCritical
                        ? "urgent"
                        : drillAbsenceStatus.isAtRisk
                          ? "yellow"
                          : "success"
                  }
                  size="sm"
                  title={
                    drillAbsenceStatus.warningMessage ||
                    `Faltas registradas${hasManualAbsenceOverride ? " (ajustado manualmente)" : ""}: ${drillAbsenceStatus.absences} de ${drillAbsenceStatus.maxAbsences} aulas permitidas (limite de 25% da carga horária na UnB).`
                  }
                  className="font-black"
                >
                  {drillAbsenceStatus.absences}/{drillAbsenceStatus.maxAbsences}{" "}
                  faltas
                </Badge>
              ) : discipline.sigaaCourse ? (
                <Badge variant="neutral" size="sm" className="font-bold">
                  Sem registro no SIGAA
                </Badge>
              ) : null}
              {gradeSummaryBadge}
            </div>

            {metaItems.length > 0 ? (
              <>
                <span
                  className="hidden h-4 w-px bg-black/15 sm:block"
                  aria-hidden
                />
                <span className="text-xs font-semibold text-neutral-600">
                  {metaItems.join(" · ")}
                </span>
              </>
            ) : null}
          </div>

          <GradeFormulaSection
            key={discipline.id}
            discipline={discipline}
            embedded
            onDraftChange={(draft) =>
              setLiveGradeDraft({
                disciplineId: discipline.id,
                ...draft,
              })
            }
          />

          <AbsenceSection
            key={`absence-${discipline.id}`}
            discipline={discipline}
            override={absenceOverride}
            onOverrideChange={onAbsenceOverrideChange}
            embedded
          />

          {detailTabs.length > 1 ? (
            <div className="pt-3 border-t-2 border-black/10 flex justify-end">
              <SegmentedControl
                size="sm"
                value={effectiveDetailTab}
                onValueChange={handleDetailTabChange}
                ariaLabel="Seções da disciplina"
                options={detailTabs}
              />
            </div>
          ) : null}
        </Card>
      )}

      {effectiveDetailTab === "teaching-plan" && discipline.teachingPlan ? (
        <TeachingPlanSection plan={discipline.teachingPlan} />
      ) : effectiveDetailTab === "documents" ? (
        <CourseDocumentsSection
          courseName={discipline.name}
          turmaId={discipline.sigaaCourse?.id}
          documents={courseDocuments}
          feedItems={disciplineAllItems}
          unreadDocumentIds={unreadDocumentIds}
          onDocumentOpened={onDocumentOpened}
        />
      ) : (
        <>
          <FeedToolbar
            searchQuery={drillSearchQuery}
            onSearchChange={updateDrillSearchQuery}
            searchPlaceholder="Buscar por título da tarefa, aviso ou conteúdo..."
            searchAriaLabel="Buscar no feed da disciplina"
            showPlatformFilter={drillPlatforms.length > 1}
            platformValue={drillPlatform}
            onPlatformChange={updateDrillPlatform}
            platformOptions={drillPlatformOptions}
            categoryValue={drillCategory}
            onCategoryChange={updateDrillCategory}
            hasActiveFilters={
              Boolean(drillSearchQuery) ||
              drillCategory !== "all" ||
              drillPlatform !== "all"
            }
            onClearFilters={() => {
              setDrillSearchQuery("");
              setDrillCategory("all");
              setDrillPlatform("all");
              setDrillPage(1);
            }}
            showArchived={showArchived}
            onToggleArchived={toggleShowArchived}
            selectionMode={isSelecting}
            selectedCount={selectedCount}
            selectedTaskCount={selectedTaskCount}
            allSelected={allSelected}
            canSelect={disciplineFeedItems.length > 0}
            onEnterSelection={selection.enter}
            onExitSelection={selection.exit}
            onToggleAllSelection={selection.toggleAll}
            onBatchComplete={handleBatchComplete}
            onBatchArchive={handleBatchArchive}
            onBatchRestore={handleBatchRestore}
          />

          {disciplineFeedItems.length === 0 ? (
            <EmptyState
              title={
                showArchived
                  ? "Nenhum item arquivado nesta matéria"
                  : "Nenhuma publicação encontrada"
              }
              description={
                showArchived && !drillSearchQuery && drillCategory === "all"
                  ? "Você ainda não arquivou nenhum aviso ou tarefa desta disciplina."
                  : drillSearchQuery || drillCategory !== "all"
                    ? "Nenhum aviso ou tarefa encontrado para os filtros selecionados nesta matéria."
                    : "Não há avisos ou tarefas registradas para esta disciplina até o momento."
              }
            />
          ) : (
            <div
              className={isSelecting ? "space-y-4 pb-40 md:pb-0" : "space-y-4"}
            >
              <Card className="p-0 overflow-hidden">
                {drillSearchQuery ||
                drillCategory !== "all" ||
                drillPlatform !== "all" ? (
                  <div className="border-b-2 border-black/10 bg-canvas px-4 py-2 text-xs font-bold text-neutral-600 md:px-5">
                    {disciplineFeedItems.length} de {disciplineAllItems.length}{" "}
                    {disciplineFeedItems.length === 1
                      ? "resultado"
                      : "resultados"}
                  </div>
                ) : null}
                <FeedList
                  items={drillPageItems}
                  disciplines={disciplines}
                  currentSemester={getDefaultAcademicSemester().semester}
                  showDiscipline={false}
                  onToggleComplete={toggleTaskCompleted}
                  onArchive={handleArchive}
                  onRestore={handleRestore}
                  selectionMode={isSelecting}
                  selectedIds={selectedIds}
                  onToggleSelect={selection.handleToggleSelect}
                />
              </Card>

              <Pagination
                page={safeDrillPage}
                pageCount={drillPageCount}
                onPageChange={setDrillPage}
              />
            </div>
          )}
        </>
      )}

      <ScrollToTopFab />
    </PageContainer>
  );
};
