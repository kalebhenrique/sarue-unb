import React, {
  useState,
  useRef,
  useMemo,
  useEffect,
  useCallback,
} from "react";
import { useGrade } from "../hooks/useGrade";
import type { NavTab } from "../components/Sidebar";
import {
  Alert,
  BottomSheet,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  EmptyState,
  FloatingActionButton,
  HeaderIconButton,
  PageContainer,
  PageHeader,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  toast,
} from "@/components/ui";
import {
  SquareKanban,
  Info,
  AlertTriangle,
  RefreshCw,
  Lock,
  ArrowRight,
  MoreVertical,
} from "lucide-react";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { isMobileDevice } from "@/lib/platform";
import type { ScrapedClass } from "@/core";
import { DisciplineCatalog } from "../components/grade/DisciplineCatalog";
import { ScheduleTimetable } from "../components/grade/ScheduleTimetable";
import { OptionNavigator } from "../components/grade/OptionNavigator";
import { GradeToolbar } from "../components/grade/GradeToolbar";
import { DISCIPLINE_COLORS, type ShiftCode } from "../components/grade/types";

export interface GradeBuilderScreenProps {
  onRegisterLeaveGuard?: (guard: ((nextTab: NavTab) => boolean) | null) => void;
  onConfirmNavigate?: (nextTab: NavTab) => void;
}

type PendingLeaveAction =
  | { type: "tab"; nextTab: NavTab }
  | { type: "mode"; nextMode: "current" | "plan" }
  | { type: "semester"; year: string; period: string };

function buildDisciplineColorMap(classes: ScrapedClass[]) {
  const map = new Map<string, (typeof DISCIPLINE_COLORS)[0]>();
  const uniqueCodes = Array.from(new Set(classes.map((c) => c.disciplineCode)));
  uniqueCodes.forEach((code, index) => {
    map.set(code, DISCIPLINE_COLORS[index % DISCIPLINE_COLORS.length]);
  });
  return map;
}

function buildSlotOccupancy(classes: ScrapedClass[]) {
  const map = new Map<string, ScrapedClass[]>();
  for (const c of classes) {
    for (const slot of c.scheduleSlots) {
      const key = `${slot.day}-${slot.globalSlotIndex}`;
      const existing = map.get(key) || [];
      existing.push(c);
      map.set(key, existing);
    }
  }
  return map;
}

export const GradeBuilderScreen: React.FC<GradeBuilderScreenProps> = ({
  onRegisterLeaveGuard,
  onConfirmNavigate,
}) => {
  const {
    departments,
    departmentsMap,
    semesters,
    selectedDeptId,
    setSelectedDeptId,
    year,
    period,
    setSemester,
    filteredDisciplines,
    mandatoryCount,
    electiveCount,
    searchQuery,
    setSearchQuery,
    fetchClasses,
    selectedClasses,
    conflicts,
    scheduleOptions,
    currentOptionIndex,
    isScraping,
    isSolving,
    isSaving,
    catalogError,
    isDirty,
    toggleClass,
    removeClass,
    clearGrade,
    generateCombinations,
    applyOption,
    saveGrade,
    discardChanges,
    calendar,
    currentSemesterInfo,
    currentSemesterCalendar,
    isCurrentSemesterLocked,
    activeMode,
    setActiveMode,
    hasEnrolledDisciplines,
    enrolledConflicts,
    hasCourseProfile,
    catalogTab,
    setCatalogTab,
    isUsingReferenceCatalog,
    referenceSemesterLabel,
    blockedSlots,
    toggleBlockedSlot,
    toggleBlockedDay,
    toggleBlockedTimeRow,
    clearBlockedSlots,
    lockedClassIds,
    toggleLockedClass,
    clearLockedClasses,
    selectedShifts,
    setSelectedShifts,
    toggleShift,
    blockedDisciplineCodes,
    shiftBlockedDisciplineCodes,
    hasSemesterAlert,
    currentEnrolledClasses,
    currentEnrolledTotalHours,
  } = useGrade();

  const [expandedDisciplines, setExpandedDisciplines] = useState<
    Record<string, boolean>
  >({});

  const [isExportingPng, setIsExportingPng] = useState(false);
  const scheduleGridRef = useRef<HTMLDivElement>(null);
  const currentScheduleGridRef = useRef<HTMLDivElement>(null);

  // Beco sem saída do solver: estado persistente com próximo passo, não só toast
  const [solverEmpty, setSolverEmpty] = useState(false);
  const lastSolveSignatureRef = useRef("");
  const isMobile = useMediaQuery("(max-width: 767px)");
  // Bottom sheets mobile: Grade Horária montada + Prazos acadêmicos
  const [scheduleSheetOpen, setScheduleSheetOpen] = useState(false);
  const [deadlinesSheetOpen, setDeadlinesSheetOpen] = useState(false);

  // Confirmação ao sair sem salvar
  const [pendingLeave, setPendingLeave] = useState<PendingLeaveAction | null>(
    null,
  );
  const skipNextGuardRef = useRef(false);

  const hasUnsavedChanges = activeMode === "plan" && isDirty;

  // Registra guard de navegação para Sidebar / Tapbar / NAVIGATE_EVENT
  useEffect(() => {
    if (!onRegisterLeaveGuard) return;
    onRegisterLeaveGuard((nextTab: NavTab) => {
      if (skipNextGuardRef.current) {
        skipNextGuardRef.current = false;
        return true;
      }
      if (!hasUnsavedChanges) return true;
      setPendingLeave({ type: "tab", nextTab });
      return false;
    });
    return () => onRegisterLeaveGuard(null);
  }, [onRegisterLeaveGuard, hasUnsavedChanges]);

  // Alerta nativo do navegador/janela ao fechar com alterações pendentes
  useEffect(() => {
    if (!hasUnsavedChanges) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [hasUnsavedChanges]);

  const executePendingLeave = useCallback(
    (action: PendingLeaveAction) => {
    if (action.type === "tab") {
        skipNextGuardRef.current = true;
        onConfirmNavigate?.(action.nextTab);
      } else if (action.type === "mode") {
        discardChanges();
        setActiveMode(action.nextMode);
      } else if (action.type === "semester") {
        setSemester(action.year, action.period);
      }
    },
    [onConfirmNavigate, setActiveMode, setSemester, discardChanges],
  );

  const handleModeChange = (nextMode: "current" | "plan") => {
    if (nextMode === activeMode) return;
    if (activeMode === "plan" && isDirty) {
      setPendingLeave({ type: "mode", nextMode });
      return;
    }
    setActiveMode(nextMode);
  };

  const handlePlanNextSemester = () => {
    const nextSem =
      semesters.find(
        (s) =>
          s.year !== currentSemesterInfo.year ||
          s.period !== currentSemesterInfo.period,
      ) ?? semesters[0];
    if (nextSem) {
      setSemester(nextSem.year, nextSem.period);
    }
    setActiveMode("plan");
  };

  const handleSemesterChange = (nextYear: string, nextPeriod: string) => {
    if (nextYear === year && nextPeriod === period) return;
    if (isDirty) {
      setPendingLeave({
        type: "semester",
        year: nextYear,
        period: nextPeriod,
      });
      return;
    }
    setSemester(nextYear, nextPeriod);
  };

  // Roda o solver com os turnos, bloqueios e turmas fixadas atuais
  const runSolver = async (
    shifts: ShiftCode[] = selectedShifts,
    ignoreBlockedSlots = false,
    ignoreLockedClasses = false,
  ) => {
    lastSolveSignatureRef.current = `${selectedClasses
      .map((c) => c.id)
      .sort()
      .join("|")}#${Array.from(blockedSlots).sort().join(",")}#${Array.from(lockedClassIds).sort().join(",")}#${[...shifts].sort().join("")}`;
    const n = await generateCombinations(shifts, {
      ignoreBlockedSlots,
      ignoreLockedClasses,
    });
    setSolverEmpty(n === 0);
  };

  // Limpa o beco sem saída quando o usuário mexe na grade, bloqueios, travas ou turnos
  useEffect(() => {
    if (!solverEmpty) return;
    const sig = `${selectedClasses
      .map((c) => c.id)
      .sort()
      .join("|")}#${Array.from(blockedSlots).sort().join(",")}#${Array.from(lockedClassIds).sort().join(",")}#${[...selectedShifts].sort().join("")}`;
    if (sig !== lastSolveSignatureRef.current) setSolverEmpty(false);
  }, [selectedClasses, blockedSlots, lockedClassIds, selectedShifts, solverEmpty]);

  const toggleExpand = useCallback((code: string) => {
    setExpandedDisciplines((prev) => ({
      ...prev,
      [code]: !prev[code],
    }));
  }, []);

  // Cores e ocupação da grade planejada (Montar Grade)
  const disciplineColorMap = useMemo(
    () => buildDisciplineColorMap(selectedClasses),
    [selectedClasses],
  );
  const slotOccupancy = useMemo(
    () => buildSlotOccupancy(selectedClasses),
    [selectedClasses],
  );

  // Cores e ocupação da grade atual (Grade Atual)
  const enrolledColorMap = useMemo(
    () => buildDisciplineColorMap(currentEnrolledClasses),
    [currentEnrolledClasses],
  );
  const enrolledSlotOccupancy = useMemo(
    () => buildSlotOccupancy(currentEnrolledClasses),
    [currentEnrolledClasses],
  );

  // Contagem regressiva até o último dia letivo do semestre corrente
  const daysLeftInSemester = useMemo(() => {
    const fim =
      currentSemesterCalendar?.periodoLetivo?.fim ??
      calendar?.periodoLetivo?.fim;
    if (!fim) return null;

    const [fy, fm, fd] = fim.split("-").map(Number);
    const fimDate = new Date(fy, fm - 1, fd);
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const days = Math.round((fimDate.getTime() - today.getTime()) / 86_400_000);

    return days < 0 ? null : days;
  }, [currentSemesterCalendar, calendar]);

  // Exportar grade horária para imagem PNG em alta resolução (2x retina)
  const handleDownloadPng = async (
    targetNode: HTMLDivElement | null,
    targetYear: string,
    targetPeriod: string,
  ) => {
    if (!targetNode) return;
    let exportHost: HTMLDivElement | null = null;
    try {
      setIsExportingPng(true);

      const exportWidth = 760;

      const isDark = document.documentElement.classList.contains("dark");
      const exportBg = isDark ? "#111622" : "#FFFFFF";

      exportHost = document.createElement("div");
      exportHost.style.position = "fixed";
      exportHost.style.left = "-99999px";
      exportHost.style.top = "0";
      exportHost.style.margin = "0";
      exportHost.style.padding = "0";
      exportHost.style.pointerEvents = "none";

      const exportInner = document.createElement("div");
      exportInner.style.position = "static";
      exportInner.style.width = `${exportWidth}px`;
      exportInner.style.margin = "0";
      exportInner.style.padding = "12px";
      exportInner.style.backgroundColor = exportBg;
      exportInner.style.boxSizing = "border-box";

      const exportClone = targetNode.cloneNode(true) as HTMLElement;
      exportClone.style.width = "100%";
      exportClone.style.maxWidth = "none";
      exportClone.style.padding = "12px";
      exportClone.style.boxShadow = "none";
      exportClone.querySelectorAll(".no-export").forEach((el) => el.remove());
      exportClone
        .querySelectorAll<HTMLElement>(".export-only-block")
        .forEach((el) => {
          el.classList.remove("hidden");
          el.style.display = "block";
        });
      exportClone
        .querySelectorAll<HTMLElement>(".export-only")
        .forEach((el) => {
          el.classList.remove("hidden");
          el.style.display = "inline-block";
        });

      const cloneGrid = exportClone.querySelector<HTMLElement>(
        "[data-timetable-grid]",
      );
      if (cloneGrid) {
        cloneGrid.style.width = "100%";
        const dayCount = Number(cloneGrid.dataset.days || "5");
        const headerRow = cloneGrid.firstElementChild as HTMLElement | null;
        if (headerRow) {
          headerRow.style.gridTemplateColumns = `66px repeat(${dayCount}, minmax(0, 1fr))`;
        }
        const rowsContainer = headerRow?.nextElementSibling as HTMLElement | null;
        if (rowsContainer) {
          Array.from(rowsContainer.children).forEach((row) => {
            (row as HTMLElement).style.gridTemplateColumns =
              `66px repeat(${dayCount}, minmax(0, 1fr))`;
          });
        }
        const scrollWrap = cloneGrid.parentElement;
        if (scrollWrap) {
          scrollWrap.style.overflow = "visible";
          scrollWrap.style.marginLeft = "0";
          scrollWrap.style.marginRight = "0";
          scrollWrap.style.paddingLeft = "0";
          scrollWrap.style.paddingRight = "0";
        }
      }

      const cloneLegend = exportClone.querySelector<HTMLElement>(
        "[data-timetable-legend]",
      );
      if (cloneLegend) {
        cloneLegend.style.gridTemplateColumns = "minmax(0, 1fr)";
        cloneLegend.style.gap = "6px";
      }

      exportInner.appendChild(exportClone);
      exportHost.appendChild(exportInner);
      document.body.appendChild(exportHost);

      const origImgs = Array.from(targetNode.querySelectorAll("img"));
      const cloneImgs = Array.from(exportClone.querySelectorAll("img"));
      await Promise.all(
        cloneImgs.map(async (cloneImg, idx) => {
          const origImg = origImgs[idx];
          const src = origImg?.src || cloneImg.getAttribute("src") || "";
          if (!src || src.startsWith("data:")) return;

          let imgDataUrl: string | null = null;
          if (origImg && origImg.complete && origImg.naturalWidth > 0) {
            try {
              const canvas = document.createElement("canvas");
              canvas.width = origImg.naturalWidth;
              canvas.height = origImg.naturalHeight;
              const ctx = canvas.getContext("2d");
              if (ctx) {
                ctx.drawImage(origImg, 0, 0);
                imgDataUrl = canvas.toDataURL("image/png");
              }
            } catch {
              imgDataUrl = null;
            }
          }

          if (!imgDataUrl) {
            try {
              const res = await fetch(src);
              if (res.ok) {
                const blob = await res.blob();
                imgDataUrl = await new Promise<string>((resolve, reject) => {
                  const reader = new FileReader();
                  reader.onloadend = () => resolve(String(reader.result || ""));
                  reader.onerror = reject;
                  reader.readAsDataURL(blob);
                });
              }
            } catch {
              imgDataUrl = null;
            }
          }

          if (imgDataUrl) {
            cloneImg.removeAttribute("srcset");
            cloneImg.src = imgDataUrl;
            if (typeof cloneImg.decode === "function") {
              await cloneImg.decode().catch(() => {});
            }
          }
        }),
      );

      await new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      });

      const { toPng } = await import("html-to-image");
      const dataUrl = await toPng(exportInner, {
        pixelRatio: 2,
        backgroundColor: exportBg,
      });

      exportHost.remove();
      exportHost = null;

      const filename = `grade-unb-${targetYear}-${targetPeriod}.png`;
      const shareTitle = `Grade Horária ${targetYear}.${targetPeriod} • UnB`;

      if (typeof window !== "undefined" && "__TAURI_INTERNALS__" in window) {
        const { commands } = await import("@/core/infrastructure/bindings");
        const res = await commands.shareImage(dataUrl, filename, shareTitle);
        if (res.status === "error") {
          throw new Error(res.error);
        }
        if (res.data.outcome === "saved") {
          toast.add({
            title: "Grade exportada",
            description: `Imagem ${filename} salva com sucesso.`,
            type: "success",
          });
        }
        return;
      } else if (
        isMobileDevice() &&
        typeof navigator !== "undefined" &&
        typeof navigator.share === "function"
      ) {
        const blob = await (await fetch(dataUrl)).blob();
        const file = new File([blob], filename, { type: "image/png" });
        if (
          typeof navigator.canShare !== "function" ||
          navigator.canShare({ files: [file] })
        ) {
          await navigator.share({ files: [file], title: shareTitle });
          return;
        }
      }

      const link = document.createElement("a");
      link.download = filename;
      link.href = dataUrl;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        return;
      }
      toast.add({
        title: "Exportação da grade",
        description:
          "Não foi possível gerar ou compartilhar a imagem. Tente novamente.",
        type: "error",
      });
    } finally {
      exportHost?.remove();
      setIsExportingPng(false);
    }
  };

  const renderPlanScheduleContent = (inSheet: boolean) => (
    <>
      {conflicts.length > 0 && selectedClasses.length > 0 ? (
        <Alert
          variant="destructive"
          icon={AlertTriangle}
          className={inSheet ? "shadow-none!" : undefined}
          title={`Conflito de horário (${conflicts.length})`}
          description={
            <div className="space-y-1">
              <p>
                {conflicts.slice(0, 2).join(" • ")}
                {conflicts.length > 2
                  ? ` • +${conflicts.length - 2} outros`
                  : ""}
              </p>
              <p>
                Remova uma das turmas conflitantes ou gere combinações para
                resolver.
              </p>
            </div>
          }
          aside={
            <Button
              type="button"
              variant="outline"
              size="sm"
              className={inSheet ? "shadow-none!" : undefined}
              onClick={() => runSolver(selectedShifts)}
            >
              Gerar combinações
            </Button>
          }
        />
      ) : null}

      {scheduleOptions.length >= 1 ? (
        <OptionNavigator
          optionsCount={scheduleOptions.length}
          currentIndex={currentOptionIndex}
          onApplyOption={applyOption}
          inSheet={inSheet}
        />
      ) : null}

      {solverEmpty && !isSolving && selectedClasses.length > 0 ? (
        <EmptyState
          title="Nenhuma combinação sem conflito"
          description={
            blockedDisciplineCodes.length > 0
              ? `As disciplinas ${blockedDisciplineCodes.join(", ")} não têm nenhuma turma fora dos horários bloqueados.`
              : shiftBlockedDisciplineCodes.length > 0
                ? `As disciplinas ${shiftBlockedDisciplineCodes.join(", ")} não têm turmas ofertadas apenas nos turnos selecionados.`
                : lockedClassIds.size > 0
                  ? `Não há combinação sem conflito mantendo as turmas fixadas com cadeado. Destrave alguma turma ou ajuste a seleção.`
                  : `As turmas disponíveis sempre colidem entre si. Remova uma disciplina, ajuste os turnos, ou aceite os conflitos e salve mesmo assim.`
          }
          action={
            <div className="flex flex-wrap items-center justify-center gap-2">
              {blockedDisciplineCodes.length > 0 ? (
                <>
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    onClick={() => runSolver(selectedShifts, true)}
                  >
                    <RefreshCw className="w-3.5 h-3.5 stroke-[2.5]" />
                    Gerar ignorando bloqueios
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={clearBlockedSlots}
                  >
                    <Lock className="w-3.5 h-3.5 stroke-[2.5]" />
                    Limpar bloqueios
                  </Button>
                </>
              ) : selectedShifts.length < 3 && shiftBlockedDisciplineCodes.length > 0 ? (
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    const all: ShiftCode[] = ["M", "T", "N"];
                    setSelectedShifts(all);
                    runSolver(all);
                  }}
                >
                  <RefreshCw className="w-3.5 h-3.5 stroke-[2.5]" />
                  Tentar com todos os turnos
                </Button>
              ) : lockedClassIds.size > 0 ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    clearLockedClasses();
                    runSolver(selectedShifts, false, true);
                  }}
                >
                  <Lock className="w-3.5 h-3.5 stroke-[2.5]" />
                  Destravar turmas e tentar de novo
                </Button>
              ) : selectedShifts.length < 3 ? (
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    const all: ShiftCode[] = ["M", "T", "N"];
                    setSelectedShifts(all);
                    runSolver(all);
                  }}
                >
                  <RefreshCw className="w-3.5 h-3.5 stroke-[2.5]" />
                  Tentar com todos os turnos
                </Button>
              ) : null}
            </div>
          }
        />
      ) : null}

      <ScheduleTimetable
        ref={scheduleGridRef}
        selectedClasses={selectedClasses}
        slotOccupancy={slotOccupancy}
        disciplineColorMap={disciplineColorMap}
        year={year}
        period={period}
        conflicts={conflicts}
        onDownloadPng={() =>
          handleDownloadPng(scheduleGridRef.current, year, period)
        }
        isExportingPng={isExportingPng}
        inSheet={inSheet}
        editable
        blockedSlots={blockedSlots}
        onToggleBlockedSlot={toggleBlockedSlot}
        onToggleBlockedDay={toggleBlockedDay}
        onToggleBlockedTimeRow={toggleBlockedTimeRow}
        lockedClassIds={lockedClassIds}
        onToggleLockedClass={toggleLockedClass}
        selectedShifts={selectedShifts}
        onGenerateCombinations={() => runSolver(selectedShifts)}
        isSolving={isSolving}
        onSaveGrade={saveGrade}
        isSaving={isSaving}
        onClearGrade={clearGrade}
        onRemoveClass={removeClass}
      />
    </>
  );

  const activeCal = currentSemesterCalendar ?? calendar;
  const activeCount =
    activeMode === "current"
      ? currentEnrolledClasses.length
      : selectedClasses.length;

  const currentSemLabel = `${currentSemesterInfo.year}.${currentSemesterInfo.period}`;

  return (
    <PageContainer>
      {/* Cabeçalho padronizado no estilo Calendário / Docentes */}
      <PageHeader
        icon={SquareKanban}
        title="Minha Grade"
        count={activeCount > 0 ? activeCount : null}
        mobileActions={
          hasSemesterAlert ? (
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <HeaderIconButton
                    aria-label="Mais ações da grade horária"
                    hasActiveIndicator={conflicts.length > 0}
                  >
                    <MoreVertical className="w-4 h-4 stroke-[2.5]" />
                  </HeaderIconButton>
                }
              />
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={() => setDeadlinesSheetOpen(true)}>
                  <Info className="w-4 h-4 stroke-[2.5]" />
                  Prazos acadêmicos • {currentSemLabel}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : undefined
        }
      />

      {/* Toolbar unificada abaixo do título (padrão Calendário / Docentes) */}
      <GradeToolbar
        activeMode={activeMode}
        onModeChange={handleModeChange}
        currentSemesterLabel={currentSemLabel}
        currentEnrolledCount={currentEnrolledClasses.length}
        currentEnrolledTotalHours={currentEnrolledTotalHours}
        semesters={semesters}
        year={year}
        period={period}
        onSelectSemester={handleSemesterChange}
        selectedShifts={selectedShifts}
        onToggleShift={toggleShift}
        selectedCount={selectedClasses.length}
        isDirty={isDirty}
        isSolving={isSolving}
        isSaving={isSaving}
        onGenerateCombinations={() => runSolver(selectedShifts)}
        onSaveGrade={saveGrade}
        onClearGrade={clearGrade}
      />

      {/* ABA 1: GRADE ATUAL (semestre corrente) */}
      {activeMode === "current" ? (
        <div className="space-y-4">
          {hasSemesterAlert ? (
            <>
              <div className="md:hidden flex items-center justify-between gap-2 px-3 py-2 bg-pastel-yellow dark:bg-paper border-2 border-ink dark:border-l-[6px] dark:border-l-neo-yellow rounded-lg text-xs font-extrabold text-black">
                <span className="min-w-0 truncate">
                  Semestre {currentSemLabel} em andamento
                  {daysLeftInSemester !== null
                    ? ` (${daysLeftInSemester} ${daysLeftInSemester === 1 ? "dia" : "dias"})`
                    : ""}
                </span>
                <button
                  type="button"
                  onClick={() => setDeadlinesSheetOpen(true)}
                  aria-label="Ver prazos acadêmicos"
                  className="cursor-pointer shrink-0 inline-flex items-center gap-1 underline font-black hover:text-blue-ink"
                >
                  <Info className="w-3.5 h-3.5 stroke-[2.5]" />
                  <span>Prazos</span>
                </button>
              </div>

              <Alert
                variant="yellow"
                title={`Semestre ${currentSemLabel} em andamento`}
                description={
                  <div className="space-y-2 mt-1">
                    <p className="flex flex-wrap items-center gap-1.5">
                      <span>
                        {isCurrentSemesterLocked
                          ? "Período de matrícula extraordinária encerrado — grade oficial em modo visualização."
                          : "Suas turmas matriculadas neste semestre estão carregadas abaixo."}
                      </span>
                      <Tooltip>
                        <TooltipTrigger
                          aria-label="Prazos acadêmicos deste semestre"
                          className="inline-flex h-5 w-5 items-center justify-center cursor-help rounded-md text-neutral-600 hover:bg-black/5 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-neo-blue focus-visible:ring-offset-1"
                        >
                          <Info className="w-3.5 h-3.5 stroke-[2.5]" />
                        </TooltipTrigger>
                        <TooltipContent
                          side="bottom"
                          align="start"
                          className="max-w-[300px] text-left space-y-1"
                        >
                          <p className="font-bold text-black">
                            Prazos acadêmicos • {currentSemLabel}
                          </p>
                          <ul className="list-disc pl-4 space-y-0.5">
                            {activeCal?.periodoAulas && (
                              <li>Aulas: {activeCal.periodoAulas.raw}</li>
                            )}
                            {activeCal?.periodoMatriculaExtraordinaria && (
                              <li>
                                Matrícula extraordinária:{" "}
                                {activeCal.periodoMatriculaExtraordinaria.raw}
                              </li>
                            )}
                            {activeCal?.periodoRetirada && (
                              <li>Retirada: {activeCal.periodoRetirada.raw}</li>
                            )}
                            {activeCal?.periodoTrancamentoParcial && (
                              <li>
                                Trancamento parcial:{" "}
                                {activeCal.periodoTrancamentoParcial.raw}
                              </li>
                            )}
                            {activeCal?.periodoTrancamentoGeral && (
                              <li>
                                Trancamento geral:{" "}
                                {activeCal.periodoTrancamentoGeral.raw}
                              </li>
                            )}
                          </ul>
                        </TooltipContent>
                      </Tooltip>
                    </p>
                    <div>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={handlePlanNextSemester}
                        className="dark:bg-neo-yellow dark:text-ink dark:hover:bg-neo-yellowHover"
                      >
                        <span>Planejar próximo semestre</span>
                        <ArrowRight className="w-3.5 h-3.5 stroke-[2.5]" />
                      </Button>
                    </div>
                  </div>
                }
                aside={
                  daysLeftInSemester !== null ? (
                    <div className="flex flex-col items-end gap-1 text-right">
                      <span className="text-5xl font-black tracking-tight leading-none text-black tabular-nums">
                        {daysLeftInSemester}
                      </span>
                      <span className="text-xs font-medium text-black leading-snug max-w-[10rem]">
                        {daysLeftInSemester === 1
                          ? "dia para acabar o semestre"
                          : "dias para acabar o semestre"}
                      </span>
                    </div>
                  ) : undefined
                }
                className="hidden md:flex"
              />
            </>
          ) : null}

          {!hasEnrolledDisciplines && currentEnrolledClasses.length === 0 ? (
            <EmptyState
              title="Nenhuma turma matriculada no semestre atual"
              description="Conecte seu SIGAA ou importe seu histórico para visualizar sua grade atual aqui. Você também pode montar um planejamento na aba Montar Grade."
              action={
                <Button
                  type="button"
                  variant="primary"
                  size="md"
                  onClick={() => setActiveMode("plan")}
                >
                  <span>Ir para Montar Grade</span>
                  <ArrowRight className="w-4 h-4 stroke-[2.5]" />
                </Button>
              }
            />
          ) : (
            <ScheduleTimetable
              ref={currentScheduleGridRef}
              selectedClasses={currentEnrolledClasses}
              slotOccupancy={enrolledSlotOccupancy}
              disciplineColorMap={enrolledColorMap}
              year={currentSemesterInfo.year}
              period={currentSemesterInfo.period}
              conflicts={enrolledConflicts}
              onDownloadPng={() =>
                handleDownloadPng(
                  currentScheduleGridRef.current,
                  currentSemesterInfo.year,
                  currentSemesterInfo.period,
                )
              }
              isExportingPng={isExportingPng}
              editable={false}
            />
          )}
        </div>
      ) : (
        /* ABA 2: MONTAR GRADE (catálogo orientado ao currículo + grade com ações unificadas) */
        <div className="space-y-4">
          {isUsingReferenceCatalog && referenceSemesterLabel ? (
            <div className="px-3.5 py-2.5 rounded-lg border-2 border-ink bg-pastel-blue text-xs font-bold text-black flex items-center gap-2">
              <Info className="w-4 h-4 stroke-[2.5] text-blue-ink shrink-0" />
              <span>
                Oferta oficial de {year}.{period} ainda não publicada — usando
                as turmas de {referenceSemesterLabel} como referência para o seu
                planejamento.
              </span>
            </div>
          ) : null}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-5">
              <DisciplineCatalog
                filteredDisciplines={filteredDisciplines}
                selectedClasses={selectedClasses}
                expandedDisciplines={expandedDisciplines}
                onToggleExpand={toggleExpand}
                onToggleClass={toggleClass}
                catalogTab={catalogTab}
                onCatalogTabChange={setCatalogTab}
                mandatoryCount={mandatoryCount}
                electiveCount={electiveCount}
                hasCourseProfile={hasCourseProfile}
                searchQuery={searchQuery}
                onSearchQueryChange={setSearchQuery}
                departments={departments}
                selectedDeptId={selectedDeptId}
                onSelectDeptId={setSelectedDeptId}
                departmentsMap={departmentsMap}
                blockedSlots={blockedSlots}
                isScraping={isScraping}
                catalogError={catalogError}
                onRetryCatalog={() => fetchClasses()}
              />
            </div>

            {!isMobile ? (
              <div className="lg:col-span-7 space-y-4 sticky top-6">
                {renderPlanScheduleContent(false)}
              </div>
            ) : null}
          </div>
        </div>
      )}

      {/* Confirmação ao sair sem salvar alterações do planejamento */}
      <Dialog
        open={Boolean(pendingLeave)}
        onOpenChange={(open) => {
          if (!open) setPendingLeave(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Sair sem salvar a grade?</DialogTitle>
            <DialogDescription>
              Você fez alterações no planejamento de {year}.{period} que ainda
              não foram salvas. Deseja salvar antes de sair?
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setPendingLeave(null)}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => {
                if (!pendingLeave) return;
                const action = pendingLeave;
                setPendingLeave(null);
                executePendingLeave(action);
              }}
            >
              Descartar e sair
            </Button>
            <Button
              type="button"
              variant="accent"
              isLoading={isSaving}
              onClick={async () => {
                if (!pendingLeave) return;
                const action = pendingLeave;
                const ok = await saveGrade();
                if (ok) {
                  setPendingLeave(null);
                  executePendingLeave(action);
                }
              }}
            >
              Salvar e sair
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Bottom Sheet de Prazos Acadêmicos no mobile */}
      <BottomSheet
        open={deadlinesSheetOpen}
        onClose={() => setDeadlinesSheetOpen(false)}
        role="dialog"
        aria-label="Prazos acadêmicos"
        backdrop
        backdropClassName="z-40 md:hidden"
        className="fixed inset-x-0 bottom-0 w-full z-50 md:hidden"
        portal
        dragOnlyOnHandle
      >
        <div className="px-4 max-h-[calc(85dvh-2rem)] overflow-y-auto overflow-x-hidden pb-[calc(1.25rem+env(safe-area-inset-bottom))] space-y-3">
          <div className="flex items-center gap-2 pb-2 border-b-2 border-ink/10">
            <Info className="w-5 h-5 text-blue-ink stroke-[2.5] shrink-0" />
            <h2 className="text-base font-black text-black">
              Prazos acadêmicos • {currentSemLabel}
            </h2>
          </div>
          <p className="text-xs font-semibold text-neutral-700">
            {isCurrentSemesterLocked
              ? "Período de matrícula extraordinária encerrado — grade oficial em visualização."
              : "Suas turmas matriculadas estão carregadas na grade."}
            {daysLeftInSemester !== null
              ? ` Restam ${daysLeftInSemester} ${daysLeftInSemester === 1 ? "dia" : "dias"} para o fim do semestre.`
              : ""}
          </p>
          <ul className="space-y-1.5 text-xs font-medium text-neutral-700 list-disc pl-4">
            {activeCal?.periodoAulas ? (
              <li>Aulas: {activeCal.periodoAulas.raw}</li>
            ) : null}
            {activeCal?.periodoMatriculaExtraordinaria ? (
              <li>
                Matrícula extraordinária:{" "}
                {activeCal.periodoMatriculaExtraordinaria.raw}
              </li>
            ) : null}
            {activeCal?.periodoRetirada ? (
              <li>Retirada: {activeCal.periodoRetirada.raw}</li>
            ) : null}
            {activeCal?.periodoTrancamentoParcial ? (
              <li>
                Trancamento parcial: {activeCal.periodoTrancamentoParcial.raw}
              </li>
            ) : null}
            {activeCal?.periodoTrancamentoGeral ? (
              <li>
                Trancamento geral: {activeCal.periodoTrancamentoGeral.raw}
              </li>
            ) : null}
          </ul>
          <div className="pt-1">
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={() => {
                setDeadlinesSheetOpen(false);
                handlePlanNextSemester();
              }}
            >
              Planejar próximo semestre
              <ArrowRight className="w-3.5 h-3.5 stroke-[2.5]" />
            </Button>
          </div>
        </div>
      </BottomSheet>

      {/* Bottom Sheet da Grade Horária montada no mobile (aba Montar Grade) */}
      {isMobile && activeMode === "plan" ? (
        <>
          <BottomSheet
            open={scheduleSheetOpen}
            onClose={() => setScheduleSheetOpen(false)}
            role="dialog"
            aria-label="Grade horária montada"
            backdrop
            backdropClassName="z-40 md:hidden"
            className="fixed inset-x-0 bottom-0 w-full z-50 md:hidden"
            portal
            dragOnlyOnHandle
          >
            <div className="px-3 max-h-[calc(90dvh-2rem)] overflow-y-auto overflow-x-hidden pb-[calc(1.25rem+env(safe-area-inset-bottom))] space-y-3">
              {renderPlanScheduleContent(true)}
            </div>
          </BottomSheet>

          <FloatingActionButton
            variant="primary"
            aria-label={`Visualizar grade horária (${selectedClasses.length} ${selectedClasses.length === 1 ? "turma" : "turmas"})`}
            title="Visualizar Grade Horária"
            onClick={() => setScheduleSheetOpen(true)}
            className="md:hidden"
          >
            <SquareKanban className="w-6 h-6 stroke-[2.5]" />
            {selectedClasses.length > 0 ? (
              <span
                aria-hidden="true"
                className="absolute -top-1.5 -right-1.5 min-w-[22px] h-[22px] px-1 rounded-full bg-neo-yellow text-ink border-2 border-ink text-[11px] font-black flex items-center justify-center shadow-neo-xs tabular-nums"
              >
                {selectedClasses.length}
              </span>
            ) : null}
          </FloatingActionButton>
        </>
      ) : null}
    </PageContainer>
  );
};
