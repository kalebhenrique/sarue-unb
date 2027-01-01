import React, { useState, useMemo, Suspense } from "react";
import { useMyCourse } from "../hooks/useMyCourse";
import {
  FlowchartStats,
  FlowchartList,
  ElectiveGroupsCard,
  CurrentlyEnrolledPanel,
  CurriculumSelectorDialog,
  MyCourseSkeleton,
  OutOfGradeCard,
} from "../components/my-course";
import { IraCalculatorScreen } from "./IraCalculatorScreen";
import { CurriculumEditorScreen } from "./CurriculumEditorScreen";
import { useContainer } from "../context/ContainerContext";
import { estimateCompletionSemester } from "@/core";

import type {
  FlowchartColorMode,
  FlowchartDiagramHandle,
} from "../components/my-course/FlowchartDiagram";

const FlowchartDiagramLazy = React.lazy(() =>
  import("../components/my-course/FlowchartDiagram").then((m) => ({
    default: m.FlowchartDiagram,
  })),
);
import { sendDisciplineToGradeAction } from "../hooks/useGrade";
import { ScrollToTopFab } from "@/components/evaluations";
import {
  PageContainer,
  PageHeader,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  HeaderIconButton,
  Input,
  EmptyState,
  ErrorBoundary,
  Alert,
  BottomSheet,
  SegmentedControl,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui";
import { DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { FilterSelect } from "@/components/ui/filter-select";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { STORAGE_KEYS } from "@/lib/storage-keys";
import {
  useStudentDocuments,
  STUDENT_DOCUMENT_OPTIONS,
  type StudentDocumentKind,
} from "../hooks/useStudentDocuments";
import {
  GraduationCap,
  SlidersHorizontal,
  ArrowLeftRight,
  RotateCcw,
  Search,
  BookOpen,
  List,
  Network,
  MoreVertical,
  X,
  Calculator,
  FileText,
  FileCheck2,
  Numbers,
  IdCard,
  Loader2,
  Download,
  Share2,
  Maximize2,
  Palette,
  ChevronDown,
} from "lucide-react";
import { toast } from "@/components/ui/toast";

type FilterType =
  "all" | "pending_mandatory" | "completed" | "in_progress" | "available";
type ViewMode = "list" | "map";

const LOWERCASE_PREPOSITIONS = new Set([
  "a",
  "ao",
  "aos",
  "as",
  "com",
  "como",
  "da",
  "das",
  "de",
  "do",
  "dos",
  "e",
  "em",
  "na",
  "nas",
  "no",
  "nos",
  "o",
  "os",
  "ou",
  "para",
  "por",
]);

function formatCourseTitle(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .map((word, index) => {
      const lower = word.toLocaleLowerCase("pt-BR");
      if (index > 0 && LOWERCASE_PREPOSITIONS.has(lower)) {
        return lower;
      }
      return lower.charAt(0).toLocaleUpperCase("pt-BR") + lower.slice(1);
    })
    .join(" ");
}

const FLOWCHART_EXPANDED_STORAGE_KEY = "sarue:flowchart:expanded";

let cachedViewMode: ViewMode = "list";

let cachedMapColorMode: FlowchartColorMode = "status";

export interface MyCourseScreenProps {
  onOpenSettings?: () => void;
  onOpenGrade?: () => void;
}

export const MyCourseScreen: React.FC<MyCourseScreenProps> = ({
  onOpenSettings,
  onOpenGrade,
}) => {
  const container = useContainer();
  const {
    hasSigaaCredentials,
    downloadingKind,
    downloadingStep,
    downloadingPercent,
    downloadDocument,
  } = useStudentDocuments();

  const renderCircularProgress = (percent: number) => {
    const r = 7;
    const circumference = 2 * Math.PI * r;
    const clamped = Math.max(12, Math.min(100, percent));
    const offset = circumference * (1 - clamped / 100);
    return (
      <svg
        viewBox="0 0 20 20"
        className="w-4 h-4 shrink-0 -rotate-90"
        aria-hidden="true"
      >
        <circle
          cx="10"
          cy="10"
          r={r}
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          className="text-black/10 dark:text-white/10"
        />
        <circle
          cx="10"
          cy="10"
          r={r}
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          className="text-neo-blue transition-[stroke-dashoffset] duration-300 ease-out"
        />
      </svg>
    );
  };
  const {
    profile,
    curriculum,
    allCurricula,
    flowchartData,
    disciplineNames,
    isLoading,
    toggleDiscipline,
    resetOverrides,
    updateIntegralizationPercentage,
    isConnectedWithTranscript,
    selectCurriculum,
    resetToNativeCurriculum,
    isAlternativeCurriculum,
    loadAllCurricula,
    reload,
  } = useMyCourse();

  const [searchQuery, setSearchQuery] = useState("");
  const [activeFilter, setActiveFilter] = useState<FilterType>("all");
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);
  const mobileSearchInputRef = React.useRef<HTMLInputElement>(null);
  const flowchartRef = React.useRef<FlowchartDiagramHandle>(null);
  const [isExportingMap, setIsExportingMap] = useState(false);

  const handleExportMapPng = async () => {
    if (!flowchartRef.current || isExportingMap) return;
    setIsExportingMap(true);
    try {
      await flowchartRef.current.exportPng({
        courseTitle: courseTitleText || "Meu Curso",
        curriculumCode,
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        return;
      }
      toast.add({
        title: "Erro ao exportar fluxograma",
        description:
          err instanceof Error
            ? err.message
            : "Não foi possível gerar a imagem do mapa.",
        type: "error",
      });
    } finally {
      setIsExportingMap(false);
    }
  };
  const [isCurriculumDialogOpen, setIsCurriculumDialogOpen] = useState(false);
  const [view, setView] = useState<
    "overview" | "ira-calculator" | "curriculum-editor"
  >("overview");
  const [viewMode, setViewMode] = useState<ViewMode>(cachedViewMode);
  const [isFlowchartExpanded, setIsFlowchartExpanded] = useState<boolean>(
    () => {
      try {
        const saved = localStorage.getItem(FLOWCHART_EXPANDED_STORAGE_KEY);
        return saved !== null ? saved === "true" : true;
      } catch {
        return true;
      }
    },
  );

  const toggleFlowchartExpanded = () => {
    setIsFlowchartExpanded((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(FLOWCHART_EXPANDED_STORAGE_KEY, String(next));
      } catch {}
      return next;
    });
  };

  const switchViewMode = (mode: ViewMode) => {
    cachedViewMode = mode;
    setViewMode(mode);
  };

  const [mapColorMode, setMapColorMode] =
    useState<FlowchartColorMode>(cachedMapColorMode);
  const isMobile = useMediaQuery("(max-width: 767px)");
  const [showEditCurriculumHint, setShowEditCurriculumHint] = useState(false);
  const hasCountedVisitRef = React.useRef(false);
  const shouldShowEditCurriculumHintRef = React.useRef(false);

  const dismissEditCurriculumHint = React.useCallback(() => {
    shouldShowEditCurriculumHintRef.current = false;
    setShowEditCurriculumHint(false);
  }, []);

  React.useEffect(() => {
    if (!hasCountedVisitRef.current) {
      hasCountedVisitRef.current = true;
      try {
        const current =
          Number.parseInt(
            localStorage.getItem(STORAGE_KEYS.MY_COURSE_OPEN_COUNT) ?? "0",
            10,
          ) || 0;
        const next = current + 1;
        localStorage.setItem(STORAGE_KEYS.MY_COURSE_OPEN_COUNT, String(next));
        shouldShowEditCurriculumHintRef.current = next === 3;
      } catch {}
    }
    if (!shouldShowEditCurriculumHintRef.current) return;
    const timer = window.setTimeout(() => {
      setShowEditCurriculumHint(true);
    }, 300);
    return () => window.clearTimeout(timer);
  }, []);

  React.useEffect(() => {
    if (!showEditCurriculumHint) return;
    const timer = window.setTimeout(() => {
      shouldShowEditCurriculumHintRef.current = false;
      setShowEditCurriculumHint(false);
    }, 6000);
    return () => {
      window.clearTimeout(timer);
    };
  }, [showEditCurriculumHint]);

  const switchMapColorMode = (mode: FlowchartColorMode) => {
    cachedMapColorMode = mode;
    setMapColorMode(mode);
  };

  const filteredDisciplinesForList = useMemo(() => {
    if (!flowchartData) return [];
    const all: (typeof flowchartData.semesters)[0]["disciplines"] = [];
    for (const sem of flowchartData.semesters) {
      all.push(...sem.disciplines);
    }

    const norm = (v: string) =>
      v
        .toUpperCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "");
    const query = norm(searchQuery);

    return all.filter((d) => {
      const matchSearch =
        query === "" ||
        norm(d.code).includes(query) ||
        norm(d.name).includes(query);

      const matchFilter =
        activeFilter === "all" ||
        (activeFilter === "pending_mandatory"
          ? d.nature !== "Optativa" &&
            d.nature !== "Complementar" &&
            d.status !== "completed"
          : d.status === activeFilter);

      return matchSearch && matchFilter;
    });
  }, [flowchartData, searchQuery, activeFilter]);

  const filteredCodesSet = useMemo(() => {
    return new Set(filteredDisciplinesForList.map((d) => d.code));
  }, [filteredDisciplinesForList]);

  const inProgressDisciplines = useMemo(() => {
    if (!flowchartData) return [];
    if (
      flowchartData.inProgressDisciplines &&
      flowchartData.inProgressDisciplines.length > 0
    ) {
      return flowchartData.inProgressDisciplines;
    }
    return flowchartData.semesters.flatMap((s) =>
      s.disciplines.filter((d) => d.status === "in_progress"),
    );
  }, [flowchartData]);

  if (view === "ira-calculator") {
    return (
      <ErrorBoundary
        key="ira-calculator"
        fallbackTitle="Não foi possível abrir a Calculadora de IRA"
        fallbackDescription="Ocorreu um erro inesperado ao carregar o cenário. Seus dados estão preservados."
        onReset={() => setView("overview")}
      >
        <IraCalculatorScreen
          onBack={() => setView("overview")}
          onOpenSettings={onOpenSettings}
        />
      </ErrorBoundary>
    );
  }

  if (view === "curriculum-editor") {
    return <CurriculumEditorScreen onBack={() => setView("overview")} />;
  }

  if (isLoading && !profile) {
    return (
      <PageContainer>
        <MyCourseSkeleton />
      </PageContainer>
    );
  }

  const overrideCount =
    (profile?.manualCompletedCodes?.length || 0) +
    (profile?.manualUncompletedCodes?.length || 0);

  const rawCourseTitleText = curriculum?.courseName || profile?.courseName;
  const courseTitleText = rawCourseTitleText
    ? formatCourseTitle(rawCourseTitleText)
    : undefined;
  const curriculumCode = curriculum?.code || profile?.curriculumCode;
  const mobileCourseTitle = courseTitleText
    ? curriculumCode
      ? `${courseTitleText} (${curriculumCode})`
      : courseTitleText
    : "Meu Curso";

  const renderDocumentMenuItems = () =>
    STUDENT_DOCUMENT_OPTIONS.map((option) => {
      const IconMap: Record<StudentDocumentKind, typeof FileText> = {
        transcript: FileText,
        "student-card": IdCard,
        "enrollment-certificate": FileCheck2,
        "grades-report": Numbers,
        diploma: GraduationCap,
      };
      const DocIcon = IconMap[option.kind];
      const isPending = downloadingKind === option.kind;
      const isDisabled =
        !option.available || !hasSigaaCredentials || downloadingKind !== null;

      return (
        <DropdownMenuItem
          key={option.kind}
          disabled={isDisabled}
          onClick={() => {
            if (option.kind !== "diploma") {
              void downloadDocument(option.kind);
            }
          }}
        >
          {isPending ? (
            renderCircularProgress(downloadingPercent)
          ) : (
            <DocIcon className="w-4 h-4 stroke-[2.5]" />
          )}
          <span className="flex-1">{option.label}</span>
          {isPending && downloadingStep ? (
            <span className="text-xs font-bold text-blue-ink">
              {downloadingStep}
            </span>
          ) : !option.available ? (
            <span className="text-xs font-bold text-neutral-500">
              Indisponível
            </span>
          ) : !hasSigaaCredentials ? (
            <span className="text-xs font-bold text-neutral-500">SIGAA</span>
          ) : null}
        </DropdownMenuItem>
      );
    });

  return (
    <PageContainer>
      <PageHeader
        title={
          profile ? (
            <>
              <span className="md:hidden text-base leading-tight line-clamp-3">
                {mobileCourseTitle}
              </span>
              <span className="hidden md:inline" title={courseTitleText}>
                {courseTitleText || "Meu Curso"}
              </span>
            </>
          ) : (
            "Meu Curso"
          )
        }
        subtitle={
          profile && curriculumCode ? (
            <span className="hidden md:inline">Matriz {curriculumCode}</span>
          ) : undefined
        }
        icon={GraduationCap}
        mobileActions={
          <Tooltip open={showEditCurriculumHint && isMobile && Boolean(profile)}>
            <TooltipTrigger render={<span className="inline-flex" />}>
              <DropdownMenu
                onOpenChange={(open) => {
                  if (open) dismissEditCurriculumHint();
                }}
              >
                <DropdownMenuTrigger
                  render={
                    <HeaderIconButton
                      aria-label={
                        downloadingStep || "Mais ações do curso e documentos"
                      }
                      title={
                        downloadingStep || "Mais ações do curso e documentos"
                      }
                      hasActiveIndicator={overrideCount > 0}
                    >
                      {downloadingKind ? (
                        renderCircularProgress(downloadingPercent)
                      ) : (
                        <MoreVertical className="w-4 h-4 stroke-[2.5]" />
                      )}
                    </HeaderIconButton>
                  }
                />
                <DropdownMenuContent align="end" className="min-w-56">
                  {profile && (
                    <>
                      <DropdownMenuItem
                        onClick={() => setView("ira-calculator")}
                      >
                        <Calculator className="w-4 h-4 stroke-[2.5]" />
                        Calculadora de IRA
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        onClick={() => setView("curriculum-editor")}
                      >
                        <BookOpen className="w-4 h-4 stroke-[2.5]" />
                        Gerenciar Currículo
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        onClick={() => setIsCurriculumDialogOpen(true)}
                      >
                        <ArrowLeftRight className="w-4 h-4 stroke-[2.5]" />
                        Trocar Matriz / Curso
                      </DropdownMenuItem>
                      {overrideCount > 0 ? (
                        <DropdownMenuItem onClick={resetOverrides}>
                          <RotateCcw className="w-4 h-4 stroke-[2.5]" />
                          Resetar ({overrideCount} alterações)
                        </DropdownMenuItem>
                      ) : null}
                      <DropdownMenuSeparator />
                    </>
                  )}
                  {renderDocumentMenuItems()}
                </DropdownMenuContent>
              </DropdownMenu>
            </TooltipTrigger>
            <TooltipContent
              side="bottom"
              align="end"
              sideOffset={8}
              showArrow
              onClick={dismissEditCurriculumHint}
              className="cursor-pointer max-w-[230px]"
            >
              Percebeu algo errado? Edite o seu currículo
            </TooltipContent>
          </Tooltip>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {overrideCount > 0 && (
              <Button
                variant="outline"
                size="sm"
                onClick={resetOverrides}
                className="text-xs shrink-0"
                title="Restaurar o estado original vindo do histórico"
              >
                <RotateCcw className="w-3.5 h-3.5 stroke-[2.5]" />
                Resetar ({overrideCount} alterações)
              </Button>
            )}

            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    variant="outline"
                    size="sm"
                    aria-label={downloadingStep || "Documentos do curso"}
                    className="aria-expanded:translate-x-0 aria-expanded:translate-y-0 aria-expanded:shadow-[2px_2px_0px_0px_var(--neo-shadow)] aria-expanded:hover:translate-x-0 aria-expanded:hover:translate-y-0 aria-expanded:hover:shadow-[2px_2px_0px_0px_var(--neo-shadow)]"
                  >
                    {downloadingKind ? (
                      renderCircularProgress(downloadingPercent)
                    ) : (
                      <FileText className="w-3.5 h-3.5 stroke-[2.5]" />
                    )}
                    {downloadingKind && downloadingStep ? (
                      <span className="text-blue-ink">{downloadingStep}</span>
                    ) : (
                      "Documentos"
                    )}
                  </Button>
                }
              />
              <DropdownMenuContent align="end" className="min-w-56">
                {renderDocumentMenuItems()}
              </DropdownMenuContent>
            </DropdownMenu>

            <Tooltip open={showEditCurriculumHint && !isMobile}>
              <TooltipTrigger render={<span className="inline-flex" />}>
                <DropdownMenu
                  onOpenChange={(open) => {
                    if (open) dismissEditCurriculumHint();
                  }}
                >
                  <DropdownMenuTrigger
                    render={
                      <Button
                        variant="outline"
                        size="sm"
                        aria-label="Opções de currículo"
                        className="aria-expanded:translate-x-0 aria-expanded:translate-y-0 aria-expanded:shadow-[2px_2px_0px_0px_var(--neo-shadow)] aria-expanded:hover:translate-x-0 aria-expanded:hover:translate-y-0 aria-expanded:hover:shadow-[2px_2px_0px_0px_var(--neo-shadow)]"
                      >
                        <BookOpen className="w-3.5 h-3.5 stroke-[2.5]" />
                        Currículo
                      </Button>
                    }
                  />
                  <DropdownMenuContent align="end" className="min-w-56">
                    {profile ? (
                      <DropdownMenuItem
                        onClick={() => setView("ira-calculator")}
                      >
                        <Calculator className="w-4 h-4 stroke-[2.5]" />
                        Calculadora de IRA
                      </DropdownMenuItem>
                    ) : null}
                    <DropdownMenuItem
                      onClick={() => setView("curriculum-editor")}
                    >
                      <BookOpen className="w-4 h-4 stroke-[2.5]" />
                      Gerenciar Currículo
                    </DropdownMenuItem>
                    {profile ? (
                      <DropdownMenuItem
                        onClick={() => setIsCurriculumDialogOpen(true)}
                      >
                        <ArrowLeftRight className="w-4 h-4 stroke-[2.5]" />
                        Trocar Matriz / Curso
                      </DropdownMenuItem>
                    ) : null}
                  </DropdownMenuContent>
                </DropdownMenu>
              </TooltipTrigger>
              <TooltipContent
                side="bottom"
                align="end"
                sideOffset={8}
                showArrow
                onClick={dismissEditCurriculumHint}
                className="cursor-pointer max-w-[230px]"
              >
                Percebeu algo errado? Edite o seu currículo
              </TooltipContent>
            </Tooltip>
          </div>
        }
      />

      <ErrorBoundary
        key="my-course-overview"
        fallbackTitle="Não foi possível carregar a visualização do curso"
        fallbackDescription="Ocorreu um erro inesperado ao processar os dados curriculares. Tente recarregar ou selecionar uma matriz diferente."
        onReset={() => reload()}
      >
        {!profile ? (
          <EmptyState
            title="Nenhum Perfil Acadêmico Carregado"
            description={
              <>
                Sincronize com o SIGAA na aba <strong>Configurações</strong>{" "}
                para carregar seu histórico automaticamente, ou escolha
                manualmente um curso da UnB abaixo para explorar o fluxograma
                offline.
              </>
            }
            action={
              <Button
                variant="primary"
                size="sm"
                onClick={() => setIsCurriculumDialogOpen(true)}
              >
                <SlidersHorizontal className="w-4 h-4 stroke-[2.5]" />
                Escolher Curso Manualmente
              </Button>
            }
            className="mb-6"
          />
        ) : (
          <>
            {isAlternativeCurriculum && flowchartData && (
              <Alert
                variant="yellow"
                title={`Simulando: ${curriculum?.courseName} (${curriculum?.code})`}
                description={
                  <>
                    Seu curso oficial no SIGAA é{" "}
                    <strong>
                      {flowchartData.metrics.nativeCourseName ||
                        profile?.courseName}
                    </strong>{" "}
                    (
                    {flowchartData.metrics.nativeCurriculumCode ||
                      profile?.curriculumCode}
                    ). Os índices abaixo refletem o aproveitamento estimado
                    nesta grade.
                  </>
                }
                aside={
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={resetToNativeCurriculum}
                    title="Restaurar visualização da matriz oficial registrada no SIGAA"
                    className="w-full sm:w-auto dark:bg-neo-yellow dark:text-ink dark:hover:bg-neo-yellowHover"
                  >
                    <RotateCcw className="w-3.5 h-3.5 stroke-[2.5]" />
                    Restaurar Curso Oficial (
                    {flowchartData.metrics.nativeCurriculumCode ||
                      profile?.curriculumCode}
                    )
                  </Button>
                }
                className="mb-6"
              />
            )}

            {flowchartData ? (
              <FlowchartStats
                metrics={flowchartData.metrics}
                completionDeadline={{
                  currentPeriod: profile.periodoLetivoAtual,
                  estimate: estimateCompletionSemester(
                    profile.completedDisciplines,
                    flowchartData.metrics.remainingHours,
                  ),
                  standard: profile.prazoConclusaoPadrao,
                  maximum: profile.prazoConclusaoMaximo,
                }}
                canEditIntegralization={isConnectedWithTranscript}
                hasCustomIntegralization={
                  profile.percentualIntegralizado != null
                }
                onSaveIntegralization={updateIntegralizationPercentage}
              />
            ) : !isLoading ? (
              <EmptyState
                title="Matriz Curricular Não Encontrada"
                description="Não foi possível mapear automaticamente a estrutura curricular deste curso. Clique em 'Trocar Matriz' acima para selecionar ou carregar sua matriz oficial."
                className="mb-6"
              />
            ) : null}

            <CurrentlyEnrolledPanel
              disciplines={inProgressDisciplines}
              searchQuery={searchQuery}
            />

            {flowchartData &&
              (() => {
                const totalMandatory =
                  flowchartData.metrics.totalMandatoryDisciplines || 0;
                const completedMandatory =
                  flowchartData.metrics.completedMandatoryDisciplines || 0;
                const statusFilterOptions: Array<{
                  value: FilterType;
                  label: string;
                  count: number;
                }> = [
                  {
                    value: "all",
                    label: "Todas",
                    count: totalMandatory,
                  },
                  {
                    value: "pending_mandatory",
                    label: "Faltam Cursar",
                    count: Math.max(0, totalMandatory - completedMandatory),
                  },
                  {
                    value: "completed",
                    label: "Concluídas",
                    count: completedMandatory,
                  },
                  {
                    value: "in_progress",
                    label: "Cursando",
                    count: flowchartData.metrics.inProgressCount || 0,
                  },
                  {
                    value: "available",
                    label: "Disponíveis",
                    count: flowchartData.metrics.availableCount || 0,
                  },
                ];
                const hasActiveSheetFilter = activeFilter !== "all";

                return (
                  <>
                    {/* Mobile: busca solta + botão de filtros abrindo BottomSheet (padrão Início) */}
                    <div className="md:hidden mb-3">
                      <div className="flex items-center gap-2">
                        <div className="relative flex-1 min-w-0">
                          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-neutral-500 stroke-[2.5]" />
                          <input
                            ref={mobileSearchInputRef}
                            type="text"
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            placeholder="Buscar por código ou nome..."
                            aria-label="Buscar disciplina por código ou nome"
                            className={`w-full h-10 pl-9 text-sm font-medium text-black border-2 border-ink rounded-xl focus:outline-hidden focus:ring-2 focus:ring-neo-blue transition-[background-color,border-color] placeholder:text-neutral-500 shadow-neo-sm ${
                              searchQuery.trim()
                                ? "bg-pastel-blue pr-9"
                                : "bg-paper pr-3"
                            }`}
                          />
                          {searchQuery.trim() ? (
                            <button
                              type="button"
                              onClick={() => {
                                setSearchQuery("");
                                mobileSearchInputRef.current?.focus();
                              }}
                              aria-label="Limpar busca"
                              className="cursor-pointer absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-md text-neutral-500 hover:text-black focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-neo-blue"
                            >
                              <X className="w-4 h-4 stroke-[2.5]" />
                            </button>
                          ) : null}
                        </div>

                        <HeaderIconButton
                          aria-label="Filtrar disciplinas"
                          hasActiveIndicator={hasActiveSheetFilter}
                          active={filterSheetOpen || hasActiveSheetFilter}
                          onClick={() => setFilterSheetOpen(true)}
                        >
                          <SlidersHorizontal className="w-4 h-4 stroke-[2.5]" />
                        </HeaderIconButton>
                      </div>
                    </div>

                    {/* BottomSheet mobile de filtros (padrão FeedToolbar / Início) */}
                    <BottomSheet
                      open={filterSheetOpen}
                      onClose={() => setFilterSheetOpen(false)}
                      aria-label="Filtros das disciplinas"
                    >
                      <div className="px-4 max-h-[calc(85dvh-2rem)] overflow-y-auto overflow-x-hidden pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
                        <div className="flex items-center justify-between gap-2 pb-3 border-b-2 border-black/10">
                          <h2 className="text-base font-extrabold tracking-tight text-black">
                            Filtros
                          </h2>
                          {hasActiveSheetFilter ? (
                            <button
                              type="button"
                              onClick={() => setActiveFilter("all")}
                              className="cursor-pointer text-xs font-bold text-neutral-600 underline hover:text-black"
                            >
                              Limpar filtros
                            </button>
                          ) : null}
                        </div>

                        <div className="space-y-4 pt-3 pb-2">
                          <div className="space-y-2">
                            <span className="text-xs font-extrabold uppercase tracking-wide text-neutral-600">
                              Situação
                            </span>
                            <div className="flex flex-wrap gap-2">
                              {statusFilterOptions.map((opt) => {
                                const selected = activeFilter === opt.value;
                                return (
                                  <button
                                    key={opt.value}
                                    type="button"
                                    aria-pressed={selected}
                                    onClick={() => setActiveFilter(opt.value)}
                                    className={`cursor-pointer px-3 py-2 text-xs font-bold rounded-lg border-2 border-ink transition-colors ${
                                      selected
                                        ? "bg-neo-blue text-white"
                                        : "bg-paper text-black hover:bg-neutral-100"
                                    }`}
                                  >
                                    {opt.label} ({opt.count})
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        </div>
                      </div>
                    </BottomSheet>

                    {(() => {
                      const effectiveFlowchartExpanded =
                        isFlowchartExpanded || searchQuery.trim().length > 0;
                      const flowchartContentId = "flowchart-section-content";
                      const totalCount = flowchartData.semesters.reduce(
                        (sum, s) => sum + s.disciplines.length,
                        0,
                      );
                      const completedCount = flowchartData.semesters.reduce(
                        (sum, s) =>
                          sum +
                          s.disciplines.filter((d) => d.status === "completed")
                            .length,
                        0,
                      );

                      return (
                        <section
                          className="bg-paper border-2 border-ink rounded-xl shadow-neo-sm md:shadow-neo overflow-hidden"
                          aria-label={
                            viewMode === "list"
                              ? "Fluxograma de disciplinas por semestre"
                              : "Mapa de cadeias de pré-requisitos"
                          }
                        >
                          <div
                            onClick={toggleFlowchartExpanded}
                            className="flex items-center justify-between gap-3 px-5 py-4 cursor-pointer select-none group"
                            role="button"
                            tabIndex={0}
                            aria-expanded={effectiveFlowchartExpanded}
                            aria-controls={flowchartContentId}
                            aria-label={
                              effectiveFlowchartExpanded
                                ? "Recolher fluxograma de disciplinas"
                                : "Expandir fluxograma de disciplinas"
                            }
                            onKeyDown={(e) => {
                              if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                toggleFlowchartExpanded();
                              }
                            }}
                          >
                            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 min-w-0">
                              <div className="flex items-center gap-2 min-w-0">
                                {viewMode === "list" ? (
                                  <List
                                    className="w-4 h-4 text-black stroke-[2.5] shrink-0"
                                    aria-hidden
                                  />
                                ) : (
                                  <Network
                                    className="w-4 h-4 text-black stroke-[2.5] shrink-0"
                                    aria-hidden
                                  />
                                )}
                                <h3 className="font-black text-sm text-black group-hover:text-blue-ink transition-colors">
                                  Fluxograma
                                </h3>
                              </div>
                              <span className="text-xs font-bold text-neutral-600 tabular-nums">
                                {completedCount}/{totalCount} concluídas
                              </span>
                            </div>

                            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border-2 border-ink bg-cream dark:bg-btn-raise text-black shadow-neo-xs group-hover:bg-neutral-100 dark:group-hover:bg-neutral-200 transition-colors">
                              <ChevronDown
                                className={`h-4 w-4 stroke-[2.5] transition-transform duration-200 ${
                                  effectiveFlowchartExpanded ? "rotate-180" : ""
                                }`}
                                aria-hidden="true"
                              />
                            </span>
                          </div>

                          <div
                            id={flowchartContentId}
                            className={`grid transition-[grid-template-rows] duration-150 ease-out ${
                              effectiveFlowchartExpanded
                                ? "grid-rows-[1fr]"
                                : "grid-rows-[0fr]"
                            }`}
                            aria-hidden={!effectiveFlowchartExpanded}
                            inert={!effectiveFlowchartExpanded}
                          >
                            <div className="min-h-0 overflow-hidden">
                              <div className="border-t-2 border-ink">
                                <div className="p-4 border-b-2 border-ink md:space-y-5">
                        <div className="flex items-center gap-2">
                          <div className="hidden md:block relative flex-1 min-w-0">
                            <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 z-10 pointer-events-none text-neutral-500 stroke-[2.5]" />
                            <Input
                              value={searchQuery}
                              onChange={(e) => setSearchQuery(e.target.value)}
                              placeholder="Buscar por código ou nome (ex: APC, Cálculo, CIC0004)..."
                              aria-label="Buscar disciplina por código ou nome"
                              className={`pl-10 w-full transition-[background-color] ${
                                searchQuery.trim()
                                  ? "bg-pastel-blue"
                                  : "bg-paper"
                              }`}
                            />
                          </div>

                          <div
                            role="group"
                            aria-label="Modo de visualização do fluxograma"
                            className="relative grid grid-cols-2 gap-0.5 p-0.5 bg-paper border-2 border-ink rounded-xl w-full md:w-auto md:shrink-0"
                          >
                            <span
                              aria-hidden="true"
                              className={`pointer-events-none absolute top-0.5 bottom-0.5 left-0.5 w-[calc(50%-3px)] rounded-lg bg-neo-blue transition-transform duration-150 ease-out ${
                                viewMode === "map"
                                  ? "translate-x-[calc(100%+2px)]"
                                  : "translate-x-0"
                              }`}
                            />
                            <button
                              type="button"
                              onClick={() => switchViewMode("list")}
                              aria-pressed={viewMode === "list"}
                              title="Visualização em lista por semestre"
                              className={`relative cursor-pointer flex items-center justify-center gap-1.5 h-8 md:h-9 px-3 rounded-lg text-xs font-black transition-colors duration-150 active:translate-y-px focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-neo-blue focus-visible:ring-offset-2 ${
                                viewMode === "list"
                                  ? "text-white"
                                  : "text-black hover:bg-neutral-100"
                              }`}
                            >
                              <List className="w-3.5 h-3.5 stroke-[2.5]" />
                              Lista
                            </button>
                            <button
                              type="button"
                              onClick={() => switchViewMode("map")}
                              aria-pressed={viewMode === "map"}
                              title="Visualização em mapa de cadeias de pré-requisitos"
                              className={`relative cursor-pointer flex items-center justify-center gap-1.5 h-8 md:h-9 px-3 rounded-lg text-xs font-black transition-colors duration-150 active:translate-y-px focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-neo-blue focus-visible:ring-offset-2 ${
                                viewMode === "map"
                                  ? "text-white"
                                  : "text-black hover:bg-neutral-100"
                              }`}
                            >
                              <Network className="w-3.5 h-3.5 stroke-[2.5]" />
                              Mapa
                            </button>
                          </div>
                        </div>

                        {viewMode === "map" && (
                          <div className="mt-3 md:hidden flex items-center gap-2">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              aria-pressed={mapColorMode === "department"}
                              onClick={() =>
                                switchMapColorMode(
                                  mapColorMode === "status"
                                    ? "department"
                                    : "status",
                                )
                              }
                              aria-label="Alternar cores do mapa entre Status e Departamento"
                              title="Alternar cores do mapa"
                              className={`flex-1 min-w-0 justify-center ${
                                mapColorMode === "department"
                                  ? "bg-neo-blue text-white hover:bg-neo-blueHover"
                                  : ""
                              }`}
                            >
                              <Palette className="w-3.5 h-3.5 stroke-[2.5] shrink-0" />
                              <span className="truncate">
                                {mapColorMode === "status"
                                  ? "Por status"
                                  : "Por depto"}
                              </span>
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() =>
                                flowchartRef.current?.openFullscreen()
                              }
                              aria-label="Ampliar fluxograma em tela cheia"
                              title="Ampliar fluxograma"
                              className="shrink-0"
                            >
                              <Maximize2 className="w-3.5 h-3.5 stroke-[2.5]" />
                              Ampliar
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={isExportingMap}
                              onClick={() => void handleExportMapPng()}
                              aria-label="Compartilhar mapa do fluxograma em PNG"
                              title="Compartilhar mapa em PNG"
                              className="shrink-0 px-2.5 aria-expanded:translate-x-0 aria-expanded:translate-y-0 aria-expanded:shadow-[2px_2px_0px_0px_var(--neo-shadow)]"
                            >
                              {isExportingMap ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin stroke-[2.5]" />
                              ) : (
                                <Share2 className="w-3.5 h-3.5 stroke-[2.5]" />
                              )}
                            </Button>
                          </div>
                        )}

                        <div className="hidden md:flex md:flex-wrap items-center gap-2 text-xs font-bold">
                          <FilterSelect
                            label="Situação"
                            value={activeFilter}
                            active={activeFilter !== "all"}
                            align="start"
                            options={statusFilterOptions.map((opt) => ({
                              value: opt.value,
                              label: `${opt.label} (${opt.count})`,
                            }))}
                            onChange={(next) =>
                              setActiveFilter(next as FilterType)
                            }
                          />

                          {viewMode === "map" && (
                            <div className="ml-auto flex items-center gap-2">
                              <SegmentedControl<FlowchartColorMode>
                                ariaLabel="Cores do mapa"
                                options={[
                                  { value: "status", label: "Status" },
                                  {
                                    value: "department",
                                    label: "Departamento",
                                  },
                                ]}
                                value={mapColorMode}
                                onValueChange={switchMapColorMode}
                              />
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() =>
                                  flowchartRef.current?.openFullscreen()
                                }
                                aria-label="Ampliar fluxograma em tela cheia"
                                title="Ampliar fluxograma"
                                className="h-9 shrink-0"
                              >
                                <Maximize2 className="w-3.5 h-3.5 stroke-[2.5]" />
                                Ampliar
                              </Button>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={isExportingMap}
                                onClick={() => void handleExportMapPng()}
                                aria-label="Baixar mapa do fluxograma em PNG"
                                className="h-9 shrink-0"
                              >
                                {isExportingMap ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin stroke-[2.5]" />
                                ) : (
                                  <Download className="w-3.5 h-3.5 stroke-[2.5]" />
                                )}
                                Baixar PNG
                              </Button>
                            </div>
                          )}
                        </div>
                      </div>
                      {viewMode === "list" ? (
                        <FlowchartList
                          semesters={flowchartData.semesters}
                          electiveGroups={flowchartData.electiveGroups}
                          visibleCodes={filteredCodesSet}
                          disciplineNames={disciplineNames}
                          onToggle={toggleDiscipline}
                          onSendToGrade={(code, name) =>
                            sendDisciplineToGradeAction(
                              container,
                              code,
                              name,
                              onOpenGrade,
                            )
                          }
                        />
                      ) : (
                        <Suspense
                          fallback={
                            <div className="h-140 w-full bg-canvas flex items-center justify-center">
                              <span className="text-xs font-bold text-neutral-600">
                                Carregando mapa...
                              </span>
                            </div>
                          }
                        >
                          <FlowchartDiagramLazy
                            ref={flowchartRef}
                            flowchartData={flowchartData}
                            colorMode={mapColorMode}
                            visibleCodes={filteredCodesSet}
                            disciplineNames={disciplineNames}
                            onToggle={toggleDiscipline}
                            onSendToGrade={(code, name) =>
                              sendDisciplineToGradeAction(
                                container,
                                code,
                                name,
                                onOpenGrade,
                              )
                            }
                          />
                        </Suspense>
                      )}
                              </div>
                            </div>
                          </div>
                        </section>
                      );
                    })()}
                  </>
                );
              })()}

            {viewMode === "list" &&
              (flowchartData?.electiveGroups?.length || 0) > 0 && (
              <ElectiveGroupsCard
                groups={flowchartData!.electiveGroups!}
                searchQuery={searchQuery}
                activeFilter={activeFilter}
                disciplineNames={disciplineNames}
                onToggle={toggleDiscipline}
                onSendToGrade={(code, name) =>
                  sendDisciplineToGradeAction(
                    container,
                    code,
                    name,
                    onOpenGrade,
                  )
                }
              />
            )}

            {(flowchartData?.electiveCompletedDisciplines?.length || 0) > 0 && (
              <OutOfGradeCard
                disciplines={flowchartData!.electiveCompletedDisciplines}
              />
            )}
          </>
        )}
      </ErrorBoundary>

      <CurriculumSelectorDialog
        isOpen={isCurriculumDialogOpen}
        onClose={() => setIsCurriculumDialogOpen(false)}
        curricula={allCurricula}
        currentCurriculumId={curriculum?.id}
        currentCurriculumCode={curriculum?.code || profile?.curriculumCode}
        initialCourseName={curriculum?.courseName || profile?.courseName}
        onSelect={selectCurriculum}
        onLoadAllCurricula={loadAllCurricula}
      />

      <ScrollToTopFab />
    </PageContainer>
  );
};
