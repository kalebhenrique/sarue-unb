import React, {
  useState,
  useRef,
  useMemo,
  useEffect,
  useCallback,
} from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useGrade } from "../hooks/useGrade";
import { useCredentials } from "@/hooks/useCredentials";
import { humanizeError } from "@/lib/error-messages";
import type { NavTab } from "../components/Sidebar";
import {
  Alert,
  BottomSheet,
  Button,
  Card,
  EmptyState,
  FloatingActionButton,
  PageContainer,
  PageHeader,
  Skeleton,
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
} from "lucide-react";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { isMobileDevice } from "@/lib/platform";
import {
  buildOpenFileToastProps,
  downloadAndSaveEnrollmentReceiptPdf,
  loadCachedEnrollmentSnapshot,
  parseScheduleCode,
  subscribeToEnrollmentSnapshot,
  type EnrollmentFlowKind,
  type EnrollmentReceipt,
  type ScrapedClass,
  type SigaaEnrollmentSnapshot,
} from "@/core";
import { DisciplineCatalog } from "../components/grade/DisciplineCatalog";
import { ScheduleTimetable } from "../components/grade/ScheduleTimetable";
import { OptionNavigator } from "../components/grade/OptionNavigator";
import { GradeToolbar } from "../components/grade/GradeToolbar";
import { ScheduleSuggestDialog } from "../components/grade/ScheduleSuggestDialog";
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
    allDisciplines,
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
    applySuggestedClasses,
    saveGrade,
    discardChanges,
    currentSemesterInfo,
    activeMode,
    setActiveMode,
    hasEnrolledDisciplines,
    isCurrentGradeLoading,
    isSavedGradeLoading,
    enrolledConflicts,
    hasCourseProfile,
    catalogTab,
    setCatalogTab,
    showCompleted,
    setShowCompleted,
    curriculumMetaByCode,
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
    blockedDisciplineCodes,
    shiftBlockedDisciplineCodes,
    currentEnrolledClasses,
    currentEnrolledTotalHours,
  } = useGrade();

  const [expandedDisciplines, setExpandedDisciplines] = useState<
    Record<string, boolean>
  >({});

  const [isExportingPng, setIsExportingPng] = useState(false);
  const [downloadingReceiptKey, setDownloadingReceiptKey] = useState<string | null>(null);
  const { allCredentials } = useCredentials();
  const scheduleGridRef = useRef<HTMLDivElement>(null);
  const currentScheduleGridRef = useRef<HTMLDivElement>(null);
  const pendingScheduleGridRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const [enrollmentSnapshot, setEnrollmentSnapshot] =
    useState<SigaaEnrollmentSnapshot | null>(() => loadCachedEnrollmentSnapshot());

  useEffect(() => {
    return subscribeToEnrollmentSnapshot(() => {
      setEnrollmentSnapshot(loadCachedEnrollmentSnapshot());
    });
  }, []);

  // Beco sem saída do solver: guarda a assinatura dos inputs que retornaram 0 opções
  const [emptySolverSignature, setEmptySolverSignature] = useState<string | null>(null);
  const currentSolveSignature = useMemo(
    () =>
      `${selectedClasses
        .map((c) => c.id)
        .sort()
        .join("|")}#${Array.from(blockedSlots).sort().join(",")}#${Array.from(lockedClassIds).sort().join(",")}#${[...selectedShifts].sort().join("")}`,
    [selectedClasses, blockedSlots, lockedClassIds, selectedShifts],
  );
  const solverEmpty =
    emptySolverSignature !== null && emptySolverSignature === currentSolveSignature;
  const isMobile = useMediaQuery("(max-width: 767px)");
  // Bottom sheet mobile: Grade Horária montada
  const [scheduleSheetOpen, setScheduleSheetOpen] = useState(false);
  const [suggestOpen, setSuggestOpen] = useState(false);
  const [fabExpanded, setFabExpanded] = useState(false);
  const shownFabHintSemestersRef = useRef<Set<string>>(new Set());
  const shouldReduceMotion = useReducedMotion();

  // Expande o FAB na primeira vez que uma disciplina é adicionada em cada semestre no mobile, recolhendo após 4s ou ao clicar
  useEffect(() => {
    const semKey = `${year}.${period}`;
    if (
      !isMobile ||
      activeMode !== "plan" ||
      selectedClasses.length === 0 ||
      shownFabHintSemestersRef.current.has(semKey)
    ) {
      return;
    }
    shownFabHintSemestersRef.current.add(semKey);
    setFabExpanded(true);
  }, [isMobile, activeMode, selectedClasses.length, year, period]);

  useEffect(() => {
    if (!fabExpanded) return;
    const timer = window.setTimeout(() => setFabExpanded(false), 4000);
    return () => window.clearTimeout(timer);
  }, [fabExpanded]);

  // Recolhe o FAB ao trocar de semestre. Ajuste de estado durante render
  // (padrão recomendado), evitando setState síncrono dentro de effect.
  const [fabSemester, setFabSemester] = useState(`${year}.${period}`);
  const currentSemesterKey = `${year}.${period}`;
  if (fabSemester !== currentSemesterKey) {
    setFabSemester(currentSemesterKey);
    setFabExpanded(false);
  }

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
    const solveSig = `${selectedClasses
      .map((c) => c.id)
      .sort()
      .join("|")}#${Array.from(blockedSlots).sort().join(",")}#${Array.from(lockedClassIds).sort().join(",")}#${[...shifts].sort().join("")}`;
    const n = await generateCombinations(shifts, {
      ignoreBlockedSlots,
      ignoreLockedClasses,
    });
    setEmptySolverSignature(n === 0 ? solveSig : null);
  };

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
        const gridTemplate = `92px repeat(${dayCount}, minmax(0, 1fr))`;
        const headerRow = cloneGrid.firstElementChild as HTMLElement | null;
        if (headerRow) {
          headerRow.style.gridTemplateColumns = gridTemplate;
        }
        const rowsContainer = headerRow?.nextElementSibling as HTMLElement | null;
        if (rowsContainer) {
          const allRows = Array.from(
            rowsContainer.querySelectorAll<HTMLElement>("[data-timetable-row]"),
          );
          const hasAnyClassRow = allRows.some(
            (row) => row.dataset.hasClass === "true",
          );

          // Oculta automaticamente horários/turnos sem aula na imagem exportada
          // e recalcula os separadores visuais entre os turnos que permanecerem.
          if (hasAnyClassRow) {
            let prevShift: string | undefined;
            allRows.forEach((row) => {
              if (row.dataset.hasClass !== "true") {
                row.remove();
                return;
              }
              const shift = row.dataset.shift;
              const isShiftStart =
                prevShift !== undefined && prevShift !== shift;
              row.classList.toggle("mt-1.5", isShiftStart);
              row.classList.toggle("pt-1.5", isShiftStart);
              row.classList.toggle("border-t-2", isShiftStart);
              row.classList.toggle("border-black/20", isShiftStart);
              prevShift = shift;
            });
          }

          Array.from(rowsContainer.children).forEach((row) => {
            (row as HTMLElement).style.gridTemplateColumns = gridTemplate;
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

      const drawResizedDataUrl = (
        img: HTMLImageElement,
        maxSide: number,
      ): string | null => {
        if (!img.naturalWidth || !img.naturalHeight) return null;
        const scale = Math.min(
          1,
          maxSide / Math.max(img.naturalWidth, img.naturalHeight),
        );
        const width = Math.max(1, Math.round(img.naturalWidth * scale));
        const height = Math.max(1, Math.round(img.naturalHeight * scale));
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) return null;
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(img, 0, 0, width, height);
        return canvas.toDataURL("image/png");
      };

      const origImgs = Array.from(targetNode.querySelectorAll("img"));
      const cloneImgs = Array.from(exportClone.querySelectorAll("img"));
      await Promise.all(
        cloneImgs.map(async (cloneImg, idx) => {
          const origImg = origImgs[idx];
          const src = origImg?.src || cloneImg.getAttribute("src") || "";
          if (!src || src.startsWith("data:")) return;

          const renderedSize = Math.max(
            cloneImg.clientWidth || 0,
            cloneImg.clientHeight || 0,
            36,
          );
          const maxSide = Math.max(renderedSize * 3, 128);

          let imgDataUrl: string | null = null;
          if (origImg && origImg.complete && origImg.naturalWidth > 0) {
            try {
              imgDataUrl = drawResizedDataUrl(origImg, maxSide);
            } catch {
              imgDataUrl = null;
            }
          }

          if (!imgDataUrl) {
            try {
              const res = await fetch(src);
              if (res.ok) {
                const blob = await res.blob();
                const objectUrl = URL.createObjectURL(blob);
                try {
                  const loaded = await new Promise<HTMLImageElement>(
                    (resolve, reject) => {
                      const img = new Image();
                      img.onload = () => resolve(img);
                      img.onerror = reject;
                      img.src = objectUrl;
                    },
                  );
                  imgDataUrl = drawResizedDataUrl(loaded, maxSide);
                } catch {
                  imgDataUrl = await new Promise<string>((resolve, reject) => {
                    const reader = new FileReader();
                    reader.onloadend = () =>
                      resolve(String(reader.result || ""));
                    reader.onerror = reject;
                    reader.readAsDataURL(blob);
                  });
                } finally {
                  URL.revokeObjectURL(objectUrl);
                }
              }
            } catch {
              imgDataUrl = null;
            }
          }

          if (imgDataUrl) {
            cloneImg.removeAttribute("srcset");
            cloneImg.loading = "eager";
            cloneImg.decoding = "sync";
            cloneImg.src = imgDataUrl;
            await new Promise<void>((resolve) => {
              if (cloneImg.complete && cloneImg.naturalWidth > 0) {
                resolve();
                return;
              }
              const done = () => resolve();
              cloneImg.addEventListener("load", done, { once: true });
              cloneImg.addEventListener("error", done, { once: true });
            });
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
      const exportOptions = {
        pixelRatio: 2,
        backgroundColor: exportBg,
        cacheBust: false,
      };
      // Warm-up: em WKWebView/Safari, o primeiro render de SVG <foreignObject> com <img>
      // pode pintar a imagem em branco antes de decodificá-la em cache.
      if (cloneImgs.length > 0) {
        await toPng(exportInner, exportOptions);
      }
      const dataUrl = await toPng(exportInner, exportOptions);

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

      {isSavedGradeLoading && selectedClasses.length === 0 ? (
        <Card className="p-4 sm:p-5 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <Skeleton className="h-6 w-48" />
            <Skeleton className="h-8 w-28" />
          </div>
          <div className="space-y-2.5">
            {[1, 2, 3, 4].map((row) => (
              <Skeleton key={row} className="h-12 w-full" />
            ))}
          </div>
        </Card>
      ) : (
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
          isDirty={isDirty}
          onClearGrade={clearGrade}
          onRemoveClass={removeClass}
        />
      )}
    </>
  );

  const activeCount =
    activeMode === "current"
      ? currentEnrolledClasses.length
      : selectedClasses.length;

  const handleDownloadEnrollmentReceipt = useCallback(
    async (
      kind: EnrollmentFlowKind,
      targetYear: string,
      targetPeriod: string,
      key: string,
    ) => {
      const sigaaCreds = allCredentials.sigaa;
      if (!sigaaCreds?.matricula || !sigaaCreds?.senha) {
        toast.add({
          title: "SIGAA não conectado",
          description: "Conecte sua conta do SIGAA para baixar o comprovante.",
          type: "error",
        });
        return;
      }
      setDownloadingReceiptKey(key);
      try {
        const { filename, outcome, uri } = await downloadAndSaveEnrollmentReceiptPdf({
          matricula: sigaaCreds.matricula,
          senha: sigaaCreds.senha,
          kind,
          year: targetYear,
          period: targetPeriod,
        });
        if (outcome === "cancelled") return;
        toast.add({
          title: outcome === "shared" ? "Comprovante pronto" : "Comprovante salvo",
          description: isMobileDevice()
            ? `Arquivo ${filename} salvo na pasta Downloads.`
            : `Arquivo ${filename} salvo com sucesso.`,
          type: "success",
          ...buildOpenFileToastProps(uri),
        });
      } catch (err) {
        toast.add({
          title: "Erro ao baixar comprovante",
          description: humanizeError(
            err,
            "Não foi possível emitir o comprovante no SIGAA agora.",
          ),
          type: "error",
        });
      } finally {
        setDownloadingReceiptKey(null);
      }
    },
    [allCredentials.sigaa],
  );

  const currentSemLabel = `${currentSemesterInfo.year}.${currentSemesterInfo.period}`;

  // Converte itens pendentes do comprovante do SIGAA em ScrapedClass (só cruza com o catálogo se for do mesmo semestre)
  const resolvePendingReceipt = useCallback(
    (receipt: EnrollmentReceipt | null) => {
      if (!receipt) return { semester: null as string | null, classes: [] as ScrapedClass[] };
      const pendingItems = receipt.items.filter((i) => i.isPending);
      if (pendingItems.length === 0) {
        return { semester: receipt.semester, classes: [] as ScrapedClass[] };
      }
      const catalogMatchesSemester =
        Boolean(receipt.semester) && receipt.semester === `${year}.${period}`;
      const classes: ScrapedClass[] = pendingItems.map((item) => {
        const matched = catalogMatchesSemester
          ? (() => {
              const disc = allDisciplines.find(
                (d) => d.code.toUpperCase() === item.disciplineCode.toUpperCase(),
              );
              const normTurma = item.classCode.replace(/^0+/, "");
              return disc?.classes.find(
                (c) =>
                  c.classCode === item.classCode ||
                  c.classCode.replace(/^0+/, "") === normTurma,
              );
            })()
          : undefined;
        const receiptSchedule = item.scheduleCode || "";
        if (
          matched &&
          (!receiptSchedule || matched.scheduleCode === receiptSchedule)
        ) {
          return {
            ...matched,
            id: `pending-${receipt.kind}-${matched.id}`,
          };
        }
        return {
          id: `pending-${receipt.kind}-${item.disciplineCode}-${item.classCode}`,
          disciplineCode: item.disciplineCode,
          disciplineName: item.disciplineName,
          classCode: item.classCode,
          teachers: [],
          classroom: item.classroom || "A definir",
          scheduleCode: receiptSchedule || "A definir",
          scheduleSlots: receiptSchedule
            ? parseScheduleCode(receiptSchedule)
            : [],
        };
      });
      return { semester: receipt.semester, classes };
    },
    [allDisciplines, year, period],
  );

  const pendingReceipts = useMemo(() => {
    const regular = resolvePendingReceipt(enrollmentSnapshot?.regularReceipt ?? null);
    const summer = resolvePendingReceipt(enrollmentSnapshot?.summerReceipt ?? null);
    const sameSemesterPending: ScrapedClass[] = [];
    const separateSections: Array<{
      key: string;
      year: string;
      period: string;
      classes: ScrapedClass[];
      pendingIds: Set<string>;
      colorMap: ReturnType<typeof buildDisciplineColorMap>;
      slotOccupancy: ReturnType<typeof buildSlotOccupancy>;
    }> = [];

    const existingKeys = new Set(
      currentEnrolledClasses.map(
        (c) => `${c.disciplineCode.toUpperCase()}-${c.classCode.replace(/^0+/, "")}`,
      ),
    );

    for (const entry of [
      { key: "regular", ...regular },
      { key: "summer", ...summer },
    ]) {
      if (entry.classes.length === 0) continue;
      if (entry.semester === currentSemLabel) {
        for (const cls of entry.classes) {
          const dedupeKey = `${cls.disciplineCode.toUpperCase()}-${cls.classCode.replace(/^0+/, "")}`;
          if (!existingKeys.has(dedupeKey)) {
            existingKeys.add(dedupeKey);
            sameSemesterPending.push(cls);
          }
        }
      } else {
        const [semYear, semPeriod] = (entry.semester || "").split(".");
        separateSections.push({
          key: entry.key,
          year: semYear || currentSemesterInfo.year,
          period: semPeriod || (entry.key === "summer" ? "4" : currentSemesterInfo.period),
          classes: entry.classes,
          pendingIds: new Set(entry.classes.map((c) => c.id)),
          colorMap: buildDisciplineColorMap(entry.classes),
          slotOccupancy: buildSlotOccupancy(entry.classes),
        });
      }
    }

    return {
      sameSemesterPending,
      sameSemesterPendingIds: new Set(sameSemesterPending.map((c) => c.id)),
      separateSections,
    };
  }, [
    enrollmentSnapshot,
    resolvePendingReceipt,
    currentSemLabel,
    currentEnrolledClasses,
    currentSemesterInfo.year,
    currentSemesterInfo.period,
  ]);

  const mergedCurrentClasses = useMemo(
    () => [...currentEnrolledClasses, ...pendingReceipts.sameSemesterPending],
    [currentEnrolledClasses, pendingReceipts.sameSemesterPending],
  );
  const mergedCurrentColorMap = useMemo(
    () => buildDisciplineColorMap(mergedCurrentClasses),
    [mergedCurrentClasses],
  );
  const mergedCurrentSlotOccupancy = useMemo(
    () => buildSlotOccupancy(mergedCurrentClasses),
    [mergedCurrentClasses],
  );

  return (
    <PageContainer>
      {/* Cabeçalho padronizado no estilo Calendário / Docentes */}
      <PageHeader
        icon={SquareKanban}
        title="Minha Grade"
        count={activeCount > 0 ? activeCount : null}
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
        selectedCount={selectedClasses.length}
        isDirty={isDirty}
        isSolving={isSolving}
        isSaving={isSaving}
        onOpenSuggest={() => setSuggestOpen(true)}
        onGenerateCombinations={() => runSolver(selectedShifts)}
        onSaveGrade={saveGrade}
        onClearGrade={clearGrade}
      />

      {/* ABA 1: GRADE ATUAL (semestre corrente) */}
      {activeMode === "current" ? (
        <div className="space-y-4">
          {isCurrentGradeLoading ? (
            <Card className="p-4 sm:p-5 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <Skeleton className="h-6 w-52" />
                <Skeleton className="h-8 w-28" />
              </div>
              <div className="space-y-2.5">
                {[1, 2, 3].map((row) => (
                  <Skeleton key={row} className="h-12 w-full" />
                ))}
              </div>
            </Card>
          ) : !hasEnrolledDisciplines &&
            mergedCurrentClasses.length === 0 &&
            pendingReceipts.separateSections.length === 0 ? (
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
            <div className="space-y-4">
              {mergedCurrentClasses.length > 0 ? (
                <ScheduleTimetable
                  ref={currentScheduleGridRef}
                  selectedClasses={mergedCurrentClasses}
                  slotOccupancy={mergedCurrentSlotOccupancy}
                  disciplineColorMap={mergedCurrentColorMap}
                  year={currentSemesterInfo.year}
                  period={currentSemesterInfo.period}
                  conflicts={enrolledConflicts}
                  pendingClassIds={pendingReceipts.sameSemesterPendingIds}
                  onDownloadPng={() =>
                    handleDownloadPng(
                      currentScheduleGridRef.current,
                      currentSemesterInfo.year,
                      currentSemesterInfo.period,
                    )
                  }
                  isExportingPng={isExportingPng}
                  onDownloadReceipt={
                    pendingReceipts.sameSemesterPending.length > 0
                      ? () =>
                          void handleDownloadEnrollmentReceipt(
                            currentSemesterInfo.period === "4"
                              ? "summer"
                              : "regular",
                            currentSemesterInfo.year,
                            currentSemesterInfo.period,
                            "current",
                          )
                      : undefined
                  }
                  isDownloadingReceipt={downloadingReceiptKey === "current"}
                  editable={false}
                />
              ) : null}

              {pendingReceipts.separateSections.map((section) => {
                const sectionKind: EnrollmentFlowKind =
                  section.key === "summer" ? "summer" : "regular";
                return (
                  <ScheduleTimetable
                    key={section.key}
                    ref={(el) => {
                      pendingScheduleGridRefs.current[section.key] = el;
                    }}
                    selectedClasses={section.classes}
                    slotOccupancy={section.slotOccupancy}
                    disciplineColorMap={section.colorMap}
                    year={section.year}
                    period={section.period}
                    titleOverride="Em processamento"
                    pendingClassIds={section.pendingIds}
                    conflicts={[]}
                    onDownloadPng={() =>
                      handleDownloadPng(
                        pendingScheduleGridRefs.current[section.key] ?? null,
                        section.year,
                        section.period,
                      )
                    }
                    isExportingPng={isExportingPng}
                    onDownloadReceipt={() =>
                      void handleDownloadEnrollmentReceipt(
                        sectionKind,
                        section.year,
                        section.period,
                        section.key,
                      )
                    }
                    isDownloadingReceipt={downloadingReceiptKey === section.key}
                    editable={false}
                  />
                );
              })}
            </div>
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
                showCompleted={showCompleted}
                onShowCompletedChange={setShowCompleted}
                mandatoryCount={mandatoryCount}
                electiveCount={electiveCount}
                hasCourseProfile={hasCourseProfile}
                curriculumMetaByCode={curriculumMetaByCode}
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
      <ScheduleSuggestDialog
        open={suggestOpen}
        onOpenChange={setSuggestOpen}
        allDisciplines={allDisciplines}
        selectedClasses={selectedClasses}
        blockedSlots={blockedSlots}
        selectedShifts={selectedShifts}
        curriculumMetaByCode={curriculumMetaByCode}
        hasCourseProfile={hasCourseProfile}
        onApplySuggestion={applySuggestedClasses}
      />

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

      {/* Bottom Sheet da Grade Horária montada no mobile (aba Montar Grade) */}
      {isMobile && activeMode === "plan" ? (
        <>
          <BottomSheet
            open={scheduleSheetOpen}
            onClose={() => setScheduleSheetOpen(false)}
            showCloseButton
            aria-label="Grade horária montada"
          >
            <div className="px-3 max-h-[calc(90dvh-3rem)] overflow-y-auto overflow-x-hidden overscroll-contain [scrollbar-gutter:stable] pb-[calc(1.25rem+env(safe-area-inset-bottom))] space-y-3">
              {renderPlanScheduleContent(true)}
            </div>
          </BottomSheet>

          <FloatingActionButton
            variant="primary"
            aria-label={`Visualizar grade horária (${selectedClasses.length} ${selectedClasses.length === 1 ? "turma" : "turmas"})`}
            title="Visualizar Grade Horária"
            onClick={() => {
              setFabExpanded(false);
              setScheduleSheetOpen(true);
            }}
            className="md:hidden w-auto min-w-14 px-3.5 gap-0"
          >
            <SquareKanban className="w-6 h-6 stroke-[2.5] shrink-0" />
            <AnimatePresence initial={false}>
              {fabExpanded ? (
                <motion.span
                  key="fab-label"
                  initial={
                    shouldReduceMotion
                      ? { opacity: 0 }
                      : { width: 0, opacity: 0, marginLeft: 0 }
                  }
                  animate={
                    shouldReduceMotion
                      ? { opacity: 1 }
                      : { width: "auto", opacity: 1, marginLeft: 8 }
                  }
                  exit={
                    shouldReduceMotion
                      ? { opacity: 0 }
                      : { width: 0, opacity: 0, marginLeft: 0 }
                  }
                  transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                  className="overflow-hidden whitespace-nowrap text-sm font-black"
                >
                  Ver grade
                </motion.span>
              ) : null}
            </AnimatePresence>
            {selectedClasses.length > 0 ? (
              <span
                aria-hidden="true"
                className="absolute -top-1.5 -right-1.5 min-w-[22px] h-[22px] px-1 rounded-full bg-neo-yellow text-ink border-2 border-ink text-[11px] font-black flex items-center justify-center tabular-nums"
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
