import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Download,
  Folder,
  GraduationCap,
  Link2,
  Loader2,
  Share2,
} from "lucide-react";
import {
  Alert,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
  EmptyState,
  HeaderIconButton,
  PageContainer,
  PageHeader,
  SegmentedControl,
  toast,
} from "@/components/ui";
import { UnmatchedCourseDialog } from "../components/UnmatchedCourseDialog";
import {
  CoursesSkeleton,
  DisciplineCard,
  DisciplineDetailView,
  OtherCourseCard,
  PastSemestersView,
  readAbsenceOverride,
  writeAbsenceOverride,
} from "../components/courses";
import {
  PerformanceStoryCard,
  getPerformanceExportRangeSemesters,
  sliceAcademicHistoryReport,
  type PerformanceExportRange,
} from "../components/courses/PerformanceStoryCard";
import { exportNodeToPngAndShare, loadLogoDataUrl } from "@/lib/export-png";
import { notifyFeedListeners, useFeed } from "../hooks/useFeed";
import { useMyCourse } from "../hooks/useMyCourse";
import { useDeadlines } from "../context/DeadlineContext";
import {
  buildAcademicHistoryReport,
  getDefaultAcademicSemester,
  isDisciplineGradedInProfile,
  isDisciplineUserDataHydrated,
  loadDisciplineUserData,
  normalizeCourseText,
  parseCreditsFromSchedule,
  subscribeToDisciplineUserData,
} from "@/core";
import type { Course, Discipline } from "@/core";

// Evita que a abertura automática da modal de associação reabra em loop ao clicar no X
let dismissedAutoUnmatchedSession = false;

type CoursesViewMode = "current" | "history";
let cachedCoursesView: CoursesViewMode | null = null;

export const CoursesScreen: React.FC = () => {
  const {
    profile: academicProfile,
    curriculum: academicCurriculum,
    disciplineNames: academicDisciplineNames,
    isLoading: isLoadingAcademicProfile,
  } = useMyCourse();
  const {
    documentNotifications,
    dismissDocumentNotification,
    resetAbsenceNotifications,
  } = useDeadlines();
  const unreadDocumentIds = useMemo(
    () => new Set(documentNotifications.map((n) => n.documentId)),
    [documentNotifications],
  );

  const [coursesViewState, setCoursesViewState] =
    useState<CoursesViewMode | null>(() => cachedCoursesView);
  const setCoursesView = (next: CoursesViewMode) => {
    cachedCoursesView = next;
    setCoursesViewState(next);
  };

  const academicHistoryReport = useMemo(
    () =>
      buildAcademicHistoryReport(
        academicProfile,
        academicCurriculum,
        academicDisciplineNames,
      ),
    [academicProfile, academicCurriculum, academicDisciplineNames],
  );

  const {
    disciplines,
    unmatchedCourses,
    otherCourses,
    items,
    isLoading,
    hasLoadedOnce,
    toggleTaskCompleted,
    archiveFeedItem,
    showArchived,
    setShowArchived,
    associateCourse,
    completeTasksBatch,
    archiveItemsBatch,
  } = useFeed();

  const visibleDisciplines = useMemo(
    () =>
      disciplines.filter(
        (d) => !isDisciplineGradedInProfile(d, academicProfile),
      ),
    [disciplines, academicProfile],
  );

  const defaultCoursesView: CoursesViewMode =
    hasLoadedOnce &&
    !isLoading &&
    !isLoadingAcademicProfile &&
    visibleDisciplines.length === 0 &&
    academicHistoryReport.totals.totalDisciplines > 0
      ? "history"
      : "current";
  const coursesView = coursesViewState ?? defaultCoursesView;

  const visibleUnmatchedCourses = useMemo(
    () =>
      unmatchedCourses.filter(
        (c) =>
          !isDisciplineGradedInProfile(
            {
              code: c.code,
              name: c.name,
              semester: c.semester,
              aprenderCourses: [],
              teamsCourses: [],
            },
            academicProfile,
          ),
      ),
    [unmatchedCourses, academicProfile],
  );

  const currentSemesterTotalHours = useMemo(() => {
    const workloadByCode = new Map<string, number>();
    const workloadByName = new Map<string, number>();
    for (const d of academicProfile?.completedDisciplines ?? []) {
      if (typeof d.workloadHours === "number" && d.workloadHours > 0) {
        workloadByCode.set(d.code.toUpperCase(), d.workloadHours);
        const normName = normalizeCourseText(d.name);
        if (normName && !workloadByName.has(normName)) {
          workloadByName.set(normName, d.workloadHours);
        }
      }
    }
    const currLists = [
      academicCurriculum?.mandatoryDisciplines,
      academicCurriculum?.electiveDisciplines,
      academicCurriculum?.complementaryDisciplines,
    ];
    for (const list of currLists) {
      for (const d of list ?? []) {
        const key = d.code.toUpperCase();
        if (!workloadByCode.has(key) && d.workloadHours > 0) {
          workloadByCode.set(key, d.workloadHours);
        }
        const normName = normalizeCourseText(d.name);
        if (normName && !workloadByName.has(normName) && d.workloadHours > 0) {
          workloadByName.set(normName, d.workloadHours);
        }
      }
    }

    let total = 0;
    for (const d of visibleDisciplines) {
      const code = (
        d.code ||
        d.sigaaCourse?.code ||
        d.name.match(/\b([A-Z]{3}\d{4})\b/i)?.[1] ||
        ""
      )
        .trim()
        .toUpperCase();
      const normName = normalizeCourseText(d.name);
      if (code && workloadByCode.has(code)) {
        total += workloadByCode.get(code)!;
      } else if (normName && workloadByName.has(normName)) {
        total += workloadByName.get(normName)!;
      } else {
        const sched = d.schedule || d.sigaaCourse?.schedule;
        total += sched ? parseCreditsFromSchedule(sched) * 15 : 0;
      }
    }
    return total;
  }, [visibleDisciplines, academicProfile, academicCurriculum]);

  const [selectedDisciplineState, setSelectedDisciplineState] =
    useState<Discipline | null>(null);
  const selectedDiscipline = useMemo(
    () =>
      selectedDisciplineState
        ? (disciplines.find((d) => d.id === selectedDisciplineState.id) ??
          selectedDisciplineState)
        : null,
    [selectedDisciplineState, disciplines],
  );
  const [resolvingCourse, setResolvingCourse] = useState<Course | null>(null);
  const [absenceOverridesVersion, setAbsenceOverridesVersion] = useState(0);
  const [dismissedAutoUnmatched, setDismissedAutoUnmatched] = useState(
    () => dismissedAutoUnmatchedSession,
  );
  const [isExportingCharts, setIsExportingCharts] = useState(false);
  const [exportRange, setExportRange] = useState<PerformanceExportRange>("all");
  const [exportLogoSrc, setExportLogoSrc] = useState("/sarue-logo.png");
  const chartsExportRef = useRef<HTMLDivElement>(null);
  const exportSlice = useMemo(
    () => sliceAcademicHistoryReport(academicHistoryReport, exportRange),
    [academicHistoryReport, exportRange],
  );

  // Hidrata notas e ajustes de faltas do SQLite ao montar a tela de disciplinas
  useEffect(() => {
    const unsubscribe = subscribeToDisciplineUserData(() => {
      setAbsenceOverridesVersion((v) => v + 1);
    });
    if (!isDisciplineUserDataHydrated()) {
      void loadDisciplineUserData();
    }
    return unsubscribe;
  }, []);

  const absenceOverride = useMemo(() => {
    void absenceOverridesVersion;
    return selectedDiscipline ? readAbsenceOverride(selectedDiscipline) : null;
  }, [selectedDiscipline, absenceOverridesVersion]);

  const handleAbsenceOverrideChange = (value: number | null) => {
    if (selectedDiscipline) {
      writeAbsenceOverride(selectedDiscipline, value);
      setAbsenceOverridesVersion((v) => v + 1);
      notifyFeedListeners();
      if (value === null) {
        resetAbsenceNotifications(selectedDiscipline);
      }
    }
  };

  const activeResolvingCourse =
    resolvingCourse ??
    (!dismissedAutoUnmatched ? (visibleUnmatchedCourses[0] ?? null) : null);

  if (
    coursesView === "current" &&
    ((isLoading && !hasLoadedOnce) || isLoadingAcademicProfile) &&
    !selectedDiscipline
  ) {
    return <CoursesSkeleton />;
  }

  if (selectedDiscipline) {
    return (
      <DisciplineDetailView
        key={selectedDiscipline.id}
        discipline={selectedDiscipline}
        disciplines={disciplines}
        items={items}
        showArchived={showArchived}
        setShowArchived={setShowArchived}
        toggleTaskCompleted={toggleTaskCompleted}
        archiveFeedItem={archiveFeedItem}
        completeTasksBatch={completeTasksBatch}
        archiveItemsBatch={archiveItemsBatch}
        absenceOverridesVersion={absenceOverridesVersion}
        absenceOverride={absenceOverride}
        onAbsenceOverrideChange={handleAbsenceOverrideChange}
        unreadDocumentIds={unreadDocumentIds}
        onDocumentOpened={(docId) => void dismissDocumentNotification(docId)}
        onBack={() => {
          setSelectedDisciplineState(null);
          setShowArchived(false);
        }}
      />
    );
  }

  const viewSwitchOptions = [
    { value: "current" as const, label: "Semestre Atual" },
    { value: "history" as const, label: "Anteriores" },
  ];

  const currentSemesterLabel = (() => {
    const candidates = (
      visibleDisciplines.length > 0 ? visibleDisciplines : disciplines
    )
      .map((d) => d.semester?.trim())
      .filter((s): s is string => Boolean(s && /^\d{4}\.[1-4]$/.test(s)));
    if (candidates.length > 0) {
      candidates.sort((a, b) => {
        const [ya, pa] = a.split(".").map(Number);
        const [yb, pb] = b.split(".").map(Number);
        return yb - ya || pb - pa;
      });
      return candidates[0];
    }
    return (
      visibleDisciplines[0]?.semester ||
      disciplines[0]?.semester ||
      getDefaultAcademicSemester().semester
    );
  })();

  const historySummaryLabel = (() => {
    const chrono = academicHistoryReport.chronologicalSemesters;
    const count = chrono.length;
    if (count === 0) return "Histórico acadêmico";
    const range =
      count > 1
        ? `${chrono[0].label} – ${chrono[count - 1].label}`
        : chrono[0].label;
    return `${range} • ${count} ${count === 1 ? "período" : "períodos"}`;
  })();

  const hasPerformanceChart = academicHistoryReport.chronologicalSemesters.some(
    (s) => s.semesterIra !== null || s.cumulativeIra !== null,
  );
  const hasMentionsChart = Object.values(
    academicHistoryReport.totals.mentionDistribution,
  ).some((count) => count > 0);
  const hasExportableCharts = hasPerformanceChart || hasMentionsChart;

  const exportRangeSubtitle = (range: PerformanceExportRange) => {
    const sems = getPerformanceExportRangeSemesters(
      academicHistoryReport,
      range,
    );
    if (sems.length === 0) return "";
    return sems.length > 1
      ? `${sems[0].label}–${sems[sems.length - 1].label}`
      : sems[0].label;
  };

  const handleExportCharts = async (range: PerformanceExportRange) => {
    if (!hasExportableCharts || isExportingCharts) return;
    setExportRange(range);
    setIsExportingCharts(true);
    try {
      const logoDataUrl = await loadLogoDataUrl();
      setExportLogoSrc(logoDataUrl);

      await new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      });

      const node = chartsExportRef.current;
      if (!node) {
        throw new Error("Não foi possível preparar a imagem de desempenho.");
      }

      const slice = sliceAcademicHistoryReport(academicHistoryReport, range);

      await exportNodeToPngAndShare({
        node,
        filename: `desempenho-${slice.filenameSuffix}.png`,
        shareTitle: `Desempenho Acadêmico • ${slice.periodRangeLabel}`,
        savedToastTitle: "Desempenho exportado",
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        return;
      }
      toast.add({
        title: "Erro ao exportar desempenho",
        description:
          err instanceof Error
            ? err.message
            : "Não foi possível gerar a imagem de desempenho.",
        type: "error",
      });
    } finally {
      setIsExportingCharts(false);
    }
  };

  return (
    <PageContainer>
      {coursesView === "history" && isExportingCharts && hasExportableCharts ? (
        <div
          aria-hidden="true"
          className="fixed -left-[99999px] top-0 pointer-events-none -z-10"
        >
          <div ref={chartsExportRef}>
            <PerformanceStoryCard
              report={exportSlice.report}
              logoSrc={exportLogoSrc}
              periodRangeLabel={exportSlice.periodRangeLabel}
              primaryLabel={exportSlice.primaryLabel}
              primaryValue={exportSlice.primaryValue}
              primarySublabel={exportSlice.primarySublabel}
            />
          </div>
        </div>
      ) : null}

      <PageHeader
        icon={GraduationCap}
        title="Disciplinas"
        mobileActions={
          coursesView === "history" ? (
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <HeaderIconButton
                    aria-label="Compartilhar desempenho"
                    title="Compartilhar desempenho"
                    disabled={!hasExportableCharts || isExportingCharts}
                  >
                    {isExportingCharts ? (
                      <Loader2 className="w-4 h-4 animate-spin stroke-[2.5]" />
                    ) : (
                      <Share2 className="w-4 h-4 stroke-[2.5]" />
                    )}
                  </HeaderIconButton>
                }
              />
              <DropdownMenuContent align="end">
                <DropdownMenuGroup>
                  <DropdownMenuItem
                    onClick={() => void handleExportCharts("lastSemester")}
                  >
                    <span>Último semestre</span>
                    <span className="ml-auto text-[11px] opacity-70 tabular-nums">
                      {exportRangeSubtitle("lastSemester")}
                    </span>
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() => void handleExportCharts("lastYear")}
                  >
                    <span>Último ano</span>
                    <span className="ml-auto text-[11px] opacity-70 tabular-nums">
                      {exportRangeSubtitle("lastYear")}
                    </span>
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() => void handleExportCharts("all")}
                  >
                    <span>Todos os semestres</span>
                    <span className="ml-auto text-[11px] opacity-70 tabular-nums">
                      {exportRangeSubtitle("all")}
                    </span>
                  </DropdownMenuItem>
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : undefined
        }
        actions={
          coursesView === "history" ? (
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={!hasExportableCharts || isExportingCharts}
                  >
                    {isExportingCharts ? (
                      <Loader2 className="w-4 h-4 animate-spin stroke-[2.5]" />
                    ) : (
                      <Download className="w-4 h-4 stroke-[2.5]" />
                    )}
                    <span>Baixar PNG</span>
                  </Button>
                }
              />
              <DropdownMenuContent align="end" className="min-w-[240px]">
                <DropdownMenuGroup>
                  <DropdownMenuItem
                    onClick={() => void handleExportCharts("lastSemester")}
                  >
                    <span>Último semestre</span>
                    <span className="ml-auto text-[11px] opacity-70 tabular-nums">
                      {exportRangeSubtitle("lastSemester")}
                    </span>
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() => void handleExportCharts("lastYear")}
                  >
                    <span>Último ano</span>
                    <span className="ml-auto text-[11px] opacity-70 tabular-nums">
                      {exportRangeSubtitle("lastYear")}
                    </span>
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() => void handleExportCharts("all")}
                  >
                    <span>Todos os semestres</span>
                    <span className="ml-auto text-[11px] opacity-70 tabular-nums">
                      {exportRangeSubtitle("all")}
                    </span>
                  </DropdownMenuItem>
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : undefined
        }
      />

      <div className="bg-paper border-2 border-ink rounded-lg p-2.5 md:p-4 shadow-(--neo-card-shadow-sm) md:shadow-(--neo-card-shadow)">
        <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3">
          <div className="inline-flex items-center h-9 px-1 text-xs sm:text-sm font-black text-black min-w-0">
            <span className="truncate tabular-nums">
              {coursesView === "current"
                ? `${currentSemesterLabel} • ${visibleDisciplines.length} ${visibleDisciplines.length === 1 ? "disciplina" : "disciplinas"}${currentSemesterTotalHours > 0 ? ` (${currentSemesterTotalHours}h)` : ""}`
                : historySummaryLabel}
            </span>
          </div>

          <SegmentedControl<CoursesViewMode>
            size="sm"
            value={coursesView}
            onValueChange={setCoursesView}
            ariaLabel="Alternar entre semestre atual e semestres anteriores"
            className="w-full sm:w-auto shrink-0 [&>button]:whitespace-nowrap sm:[&>button]:px-3.5"
            options={viewSwitchOptions}
          />
        </div>
      </div>

      {coursesView === "history" ? (
        <PastSemestersView
          profile={academicProfile}
          curriculum={academicCurriculum}
          disciplineNames={academicDisciplineNames}
          isLoading={isLoadingAcademicProfile}
          report={academicHistoryReport}
        />
      ) : (
        <>
          {visibleUnmatchedCourses.length > 0 ? (
            <>
              <div className="md:hidden flex items-center justify-between gap-2 px-3 py-2 bg-pastel-yellow dark:bg-paper shadow-(--neo-card-shadow-sm) border-2 border-ink dark:border-l-[6px] dark:border-l-neo-yellow rounded-lg text-xs font-extrabold text-black">
                <span className="inline-flex items-center gap-1.5 min-w-0 truncate">
                  <AlertCircle className="w-4 h-4 shrink-0 text-amber-600 stroke-[2.5]" />
                  <span className="truncate">
                    {visibleUnmatchedCourses.length === 1
                      ? "1 turma externa aguarda associação"
                      : `${visibleUnmatchedCourses.length} turmas externas aguardam associação`}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => setResolvingCourse(visibleUnmatchedCourses[0])}
                  className="cursor-pointer shrink-0 px-2.5 py-1 rounded-md border-2 border-ink bg-neo-blue text-white font-black text-[11px]"
                >
                  Associar
                </button>
              </div>

              <Alert
                className="hidden md:flex"
                variant="yellow"
                icon={AlertCircle}
                title={
                  visibleUnmatchedCourses.length === 1
                    ? "1 turma externa aguarda associação"
                    : `${visibleUnmatchedCourses.length} turmas externas aguardam associação`
                }
                description="Associe para exibir os comunicados e tarefas na matéria oficial do SIGAA ou direcione para a seção Outros."
                aside={
                  <Button
                    type="button"
                    variant="default"
                    size="sm"
                    onClick={() =>
                      setResolvingCourse(visibleUnmatchedCourses[0])
                    }
                    className="cursor-pointer shrink-0 flex items-center gap-1.5 text-xs bg-neo-blue text-white hover:bg-neo-blueHover"
                  >
                    <Link2 className="w-3.5 h-3.5 stroke-[2.5]" />
                    <span>Associar Turma</span>
                  </Button>
                }
              />
            </>
          ) : null}

          {visibleDisciplines.length === 0 ? (
            disciplines.length > 0 ? (
              <EmptyState
                title="Todas as menções do semestre já saíram"
                description='As disciplinas deste semestre foram finalizadas. Confira suas menções na aba "Anteriores" e os avisos antigos em "Arquivados".'
              />
            ) : (
              <EmptyState
                title="Nenhuma disciplina no semestre"
                description='Clique em "Sincronizar" na barra lateral para carregar suas disciplinas do SIGAA e do Aprender 3.'
              />
            )
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {visibleDisciplines.map((discipline) => (
                <DisciplineCard
                  key={discipline.id}
                  discipline={discipline}
                  onSelect={setSelectedDisciplineState}
                />
              ))}
            </div>
          )}

          {otherCourses.length > 0 ? (
            <div
              id="other-courses-section"
              className="space-y-4 pt-6 border-t-2 border-black/10"
            >
              <div className="flex items-center justify-between text-xs font-bold text-neutral-600 px-1">
                <div className="flex items-center gap-2">
                  <Folder className="w-4 h-4 stroke-[2.5] text-blue-ink" />
                  <span className="text-sm font-black text-black">
                    Outras Equipes, Monitorias e Projetos ({otherCourses.length}
                    )
                  </span>
                </div>
                <span className="text-neutral-500 font-semibold">
                  Teams & Aprender 3
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {otherCourses.map((oc) => (
                  <OtherCourseCard
                    key={oc.id}
                    course={oc}
                    onSelect={setSelectedDisciplineState}
                  />
                ))}
              </div>
            </div>
          ) : null}

          <UnmatchedCourseDialog
            course={activeResolvingCourse}
            disciplines={disciplines}
            isOpen={Boolean(activeResolvingCourse)}
            pendingTotal={visibleUnmatchedCourses.length}
            onAssociate={async (aprenderId, sigaaId) => {
              await associateCourse(aprenderId, sigaaId, false);
              const remaining = visibleUnmatchedCourses.filter(
                (c) => c.id !== aprenderId,
              );
              setResolvingCourse(remaining[0] ?? null);
            }}
            onIgnore={async (aprenderId) => {
              await associateCourse(aprenderId, null, true);
              const remaining = visibleUnmatchedCourses.filter(
                (c) => c.id !== aprenderId,
              );
              setResolvingCourse(remaining[0] ?? null);
            }}
            onClose={() => {
              dismissedAutoUnmatchedSession = true;
              setDismissedAutoUnmatched(true);
              setResolvingCourse(null);
            }}
          />
        </>
      )}
    </PageContainer>
  );
};
