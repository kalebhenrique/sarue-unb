import React, { useEffect, useMemo, useState } from "react";
import { AlertCircle, Folder, GraduationCap, Link2 } from "lucide-react";
import {
  Alert,
  Button,
  EmptyState,
  PageContainer,
  PageHeader,
  SegmentedControl,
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
import { notifyFeedListeners, useFeed } from "../hooks/useFeed";
import { useMyCourse } from "../hooks/useMyCourse";
import { useDeadlines } from "../context/DeadlineContext";
import {
  buildAcademicHistoryReport,
  getDefaultAcademicSemester,
  isDisciplineGradedInProfile,
  isDisciplineUserDataHydrated,
  loadDisciplineUserData,
  subscribeToDisciplineUserData,
} from "@/core";
import type { Course, Discipline } from "@/core";

// Evita que a abertura automática da modal de associação reabra em loop ao clicar no X
let dismissedAutoUnmatchedSession = false;

type CoursesViewMode = "current" | "history";
let cachedCoursesView: CoursesViewMode = "current";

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

  const [coursesView, setCoursesViewState] = useState<CoursesViewMode>(
    () => cachedCoursesView,
  );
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
    for (const d of academicProfile?.completedDisciplines ?? []) {
      if (typeof d.workloadHours === "number" && d.workloadHours > 0) {
        workloadByCode.set(d.code.toUpperCase(), d.workloadHours);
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
      }
    }

    const estimateHoursFromSchedule = (schedule?: string): number => {
      if (!schedule) return 0;
      let slots = 0;
      const regex = /([2-7]+)[MTN]([1-6]+)/gi;
      let match: RegExpExecArray | null;
      while ((match = regex.exec(schedule)) !== null) {
        slots += match[1].length * match[2].length;
      }
      return slots * 15;
    };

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
      if (code && workloadByCode.has(code)) {
        total += workloadByCode.get(code)!;
      } else {
        total += estimateHoursFromSchedule(
          d.schedule || d.sigaaCourse?.schedule,
        );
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
    { value: "current" as const, label: "Semestre atual" },
    { value: "history" as const, label: "Anteriores" },
  ];

  const currentSemesterLabel =
    visibleDisciplines[0]?.semester ||
    disciplines[0]?.semester ||
    getDefaultAcademicSemester().semester;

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

  return (
    <PageContainer>
      <PageHeader icon={GraduationCap} title="Disciplinas" />

      <div className="bg-paper border-2 border-ink rounded-xl p-2.5 md:p-4 shadow-(--neo-card-shadow-sm) md:shadow-(--neo-card-shadow)">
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
                    onClick={() => setResolvingCourse(visibleUnmatchedCourses[0])}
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
