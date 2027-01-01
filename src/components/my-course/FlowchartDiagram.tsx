import React, {
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { Check } from "lucide-react";
import { Button } from "@/components/ui";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { registerBackHandler } from "@/lib/android-back";
import type { FlowchartData, FlowchartDiscipline } from "@/core";
import {
  COL_GAP,
  NODE_H,
  NODE_W,
  computeFlowchartLayout,
  buildOrthoPathsWithCrossings,
  stickerColor,
  type Pt,
} from "./flowchart-layout";
import { assignDepartmentColors, departmentPrefix } from "./department-colors";
import {
  SUPPORTS_HOVER,
  type FlowchartColorMode,
  type ToggleFn,
} from "./flowchart-status";
import { FlowchartDisciplineNode } from "./FlowchartDisciplineNode";
import { FlowchartDisciplineSheet } from "./FlowchartDisciplineSheet";
import { FlowchartElectiveGroupNode } from "./FlowchartElectiveGroupNode";
import { FlowchartElectiveGroupModal } from "./FlowchartElectiveGroupModal";
import { FlowchartFullscreenHeader } from "./FlowchartFullscreenHeader";
import { exportFlowchartPng } from "./flowchart-export";
import {
  buildElectiveGroupMetaMap,
  type ElectiveGroupBadgeMeta,
} from "./elective-group-colors";

export type { FlowchartColorMode } from "./flowchart-status";

export interface FlowchartDiagramHandle {
  openFullscreen: () => void;
  exportPng: (meta: {
    courseTitle: string;
    curriculumCode?: string | null;
  }) => Promise<void>;
}

export interface FlowchartDiagramProps {
  flowchartData: FlowchartData;
  colorMode: FlowchartColorMode;
  visibleCodes: Set<string>;
  disciplineNames?: Map<string, string>;
  onToggle: ToggleFn;
  onSendToGrade?: (code: string, name: string) => void;
}

const PIN_R = 2.75;
const CASING_OPACITY = 0.25;

class DiagramErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (this.state.failed) {
      return (
        <div className="h-[560px] w-full flex items-center justify-center p-8">
          <div className="bg-pastel-red border-2 border-ink rounded-lg shadow-neo-sm md:shadow-neo p-5 max-w-sm text-center">
            <p className="text-xs font-black text-black mb-1">
              Não foi possível desenhar o mapa
            </p>
            <p className="text-xs font-bold text-neutral-700 mb-3">
              Ocorreu um erro inesperado no diagrama. Seus dados estão intactos.
            </p>
            <Button
              size="sm"
              variant="outline"
              onClick={() => this.setState({ failed: false })}
            >
              Tentar de novo
            </Button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export const FlowchartDiagram = React.forwardRef<
  FlowchartDiagramHandle,
  FlowchartDiagramProps
>(function FlowchartDiagram(
  {
    flowchartData,
    colorMode,
    visibleCodes,
    disciplineNames,
    onToggle,
    onSendToGrade,
  },
  ref,
) {
  const [hoveredCode, setHoveredCode] = useState<string | null>(null);
  const [hoveredGroupName, setHoveredGroupName] = useState<string | null>(null);
  const [openCode, setOpenCode] = useState<string | null>(null);
  const [mobileSheetCode, setMobileSheetCode] = useState<string | null>(null);
  const [selectedGroupName, setSelectedGroupName] = useState<string | null>(
    null,
  );
  const [renderedGroupName, setRenderedGroupName] = useState<string | null>(
    null,
  );
  const [dragging, setDragging] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [activeSemesterIdx, setActiveSemesterIdx] = useState(0);
  const isMobile = useMediaQuery("(max-width: 767px)");
  const scrollRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const lockSemesterSyncUntilRef = useRef<number>(0);
  const overlayStateRef = useRef({ openCode, selectedGroupName, isMobile });
  overlayStateRef.current = { openCode, selectedGroupName, isMobile };

  const exitFullscreen = useCallback(() => {
    setIsFullscreen(false);
  }, []);

  const layout = useMemo(
    () => computeFlowchartLayout(flowchartData),
    [flowchartData],
  );

  // Mantém overflow e back handler estáveis enquanto fullscreen estiver ativo;
  // re-rodar ao abrir BottomSheet forçava relayout do body e engolia a animação no mobile.
  useEffect(() => {
    if (!isFullscreen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const unregisterBack = registerBackHandler(exitFullscreen, "overlay");
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const state = overlayStateRef.current;
      if (state.selectedGroupName) {
        setSelectedGroupName(null);
        return;
      }
      if (state.openCode) {
        if (state.isMobile) setOpenCode(null);
        return;
      }
      exitFullscreen();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      unregisterBack();
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [isFullscreen, exitFullscreen]);

  useEffect(() => {
    if (!isFullscreen || layout.columns.length === 0) return;
    const el = scrollRef.current;
    if (!el) return;

    const syncActiveSemester = () => {
      if (performance.now() < lockSemesterSyncUntilRef.current) return;
      const centerX = el.scrollLeft + el.clientWidth / 2;
      let closestIdx = 0;
      let bestDist = Infinity;
      for (let i = 0; i < layout.columns.length; i++) {
        const colCenter = layout.columns[i].x + NODE_W / 2;
        const dist = Math.abs(colCenter - centerX);
        if (dist < bestDist) {
          bestDist = dist;
          closestIdx = i;
        }
      }
      setActiveSemesterIdx((prev) => (prev === closestIdx ? prev : closestIdx));
    };

    const unlockSync = () => {
      lockSemesterSyncUntilRef.current = 0;
    };

    syncActiveSemester();
    el.addEventListener("scroll", syncActiveSemester, { passive: true });
    el.addEventListener("touchstart", unlockSync, { passive: true });
    el.addEventListener("wheel", unlockSync, { passive: true });
    el.addEventListener("pointerdown", unlockSync, { passive: true });
    return () => {
      el.removeEventListener("scroll", syncActiveSemester);
      el.removeEventListener("touchstart", unlockSync);
      el.removeEventListener("wheel", unlockSync);
      el.removeEventListener("pointerdown", unlockSync);
    };
  }, [isFullscreen, layout.columns]);

  const scrollToSemester = useCallback(
    (idx: number) => {
      if (layout.columns.length === 0) return;
      const clamped = Math.max(0, Math.min(layout.columns.length - 1, idx));
      setActiveSemesterIdx(clamped);
      const col = layout.columns[clamped];
      const el = scrollRef.current;
      if (!el || !col) return;
      const prefersReducedMotion =
        typeof window !== "undefined" &&
        typeof window.matchMedia === "function" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      // Evita que eventos intermediários do scroll suave sobrescrevam o semestre alvo
      lockSemesterSyncUntilRef.current =
        performance.now() + (prefersReducedMotion ? 100 : 750);
      el.scrollTo({
        left: Math.max(0, col.x - 16),
        top: 0,
        behavior: prefersReducedMotion ? "auto" : "smooth",
      });
    },
    [layout.columns],
  );

  // No mobile o toque abre BottomSheet sobre backdrop escuro; evitar destacar o
  // grafo atrás poupa re-render de todos os nós/arestas durante os 220ms da animação.
  const activeCode = isMobile ? null : (openCode ?? hoveredCode);

  const groupMetaByName = useMemo(
    () => buildElectiveGroupMetaMap(flowchartData.electiveGroups),
    [flowchartData.electiveGroups],
  );

  const badgesByCode = useMemo(() => {
    const map = new Map<string, ElectiveGroupBadgeMeta[]>();
    if (groupMetaByName.size === 0) return map;
    for (const disc of layout.discs) {
      if (!disc.electiveGroupNames?.length) continue;
      const badges = disc.electiveGroupNames
        .map((name) => groupMetaByName.get(name))
        .filter((m): m is ElectiveGroupBadgeMeta => Boolean(m));
      if (badges.length > 0) map.set(disc.code, badges);
    }
    return map;
  }, [layout.discs, groupMetaByName]);

  const electiveGroupByName = useMemo(() => {
    const map = new Map<
      string,
      {
        group: NonNullable<FlowchartData["electiveGroups"]>[number];
        index: number;
      }
    >();
    (flowchartData.electiveGroups || []).forEach((group, index) => {
      map.set(group.name, { group, index });
    });
    return map;
  }, [flowchartData.electiveGroups]);

  const chain = useMemo(() => {
    if (hoveredGroupName && !activeCode) {
      const entry = electiveGroupByName.get(hoveredGroupName);
      if (!entry) return null;
      return new Set(entry.group.disciplines.map((d) => d.code));
    }
    if (!activeCode) return null;
    const set = new Set([activeCode]);
    const stack = [activeCode];
    while (stack.length > 0) {
      const code = stack.pop()!;
      for (const p of layout.prereqMap.get(code) || []) {
        if (!set.has(p)) {
          set.add(p);
          stack.push(p);
        }
      }
      for (const c of layout.coreqMap.get(code) || []) {
        if (!set.has(c)) {
          set.add(c);
          stack.push(c);
        }
      }
    }
    return set;
  }, [activeCode, hoveredGroupName, electiveGroupByName, layout]);

  const discByCode = useMemo(() => {
    const map = new Map<string, FlowchartDiscipline>();
    for (const d of layout.discs) map.set(d.code, d);
    return map;
  }, [layout.discs]);

  const deptStyles = useMemo(() => {
    if (colorMode !== "department") return null;
    return assignDepartmentColors(
      layout.discs.map((d) => departmentPrefix(d.code)),
    );
  }, [colorMode, layout]);

  const corequisiteLabelsByCode = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const [code, coreqSet] of layout.coreqMap.entries()) {
      const labels = Array.from(coreqSet).map((c) => {
        const target = discByCode.get(c);
        return target ? `${c} (${target.name})` : c;
      });
      if (labels.length > 0) map.set(code, labels);
    }
    return map;
  }, [layout.coreqMap, discByCode]);

  const edgeGeometry = useMemo(() => {
    const discWithVariant = new Map<
      string,
      { disc: FlowchartDiscipline; variant: 0 | 1 }
    >();
    const statusCounters = new Map<string, number>();
    for (const d of layout.discs) {
      const key = `${d.status}:${d.nature === "Optativa" ? "opt" : "obr"}`;
      const count = statusCounters.get(key) ?? 0;
      discWithVariant.set(d.code, { disc: d, variant: (count % 2) as 0 | 1 });
      statusCounters.set(key, count + 1);
    }
    const rawEdges = layout.edgePairs.flatMap(({ source, target }) => {
      const srcPos = layout.positions.get(source);
      const tgtPos = layout.positions.get(target);
      if (!srcPos || !tgtPos) return [];

      const id = `${source}->${target}`;
      const route = layout.routes.get(id);
      const sourceX = srcPos.x + NODE_W + 3;
      const sourceY = srcPos.y + NODE_H / 2;
      const targetX = tgtPos.x - 3;
      const targetY = tgtPos.y + NODE_H / 2;
      const ty = targetY + (route?.tyOff ?? 0);

      let pts: Pt[];
      if (route && route.xs.length > 0) {
        pts = [{ x: sourceX, y: sourceY }];
        if (route.yc === undefined) {
          pts.push({ x: route.xs[0], y: sourceY }, { x: route.xs[0], y: ty });
        } else {
          const xb = route.xs[route.xs.length - 1];
          pts.push(
            { x: route.xs[0], y: sourceY },
            { x: route.xs[0], y: route.yc },
            { x: xb, y: route.yc },
            { x: xb, y: ty },
          );
        }
        pts.push({ x: targetX, y: ty });
      } else {
        const midX = (sourceX + targetX) / 2;
        pts = [
          { x: sourceX, y: sourceY },
          { x: midX, y: sourceY },
          { x: midX, y: ty },
          { x: targetX, y: ty },
        ];
      }

      return [{ id, source, target, pts, targetX, ty }];
    });

    const pathsById = buildOrthoPathsWithCrossings(rawEdges, 10, 5);
    return { discWithVariant, rawEdges, pathsById };
  }, [layout]);

  const renderedEdges = useMemo(() => {
    const { discWithVariant, rawEdges, pathsById } = edgeGeometry;

    return rawEdges.map(({ id, source, target, targetX, ty }) => {
      const path = pathsById.get(id) ?? "";
      const dim = chain
        ? !(chain.has(source) && chain.has(target))
        : !visibleCodes.has(source) || !visibleCodes.has(target);
      const inChain = !!chain?.has(source) && !!chain?.has(target);
      const srcEntry = discWithVariant.get(source);
      const color = srcEntry
        ? colorMode === "department"
          ? (() => {
              const entry = deptStyles?.get(
                departmentPrefix(srcEntry.disc.code),
              );
              if (!entry) return stickerColor(srcEntry.disc, srcEntry.variant);
              return srcEntry.variant === 1 ? entry.edge : entry.sticker;
            })()
          : stickerColor(srcEntry.disc, srcEntry.variant)
        : "var(--color-ink-edge)";

      return { id, path, targetX, ty, dim, inChain, color };
    });
  }, [edgeGeometry, chain, visibleCodes, colorMode, deptStyles]);

  const handleHoverEnter = useCallback((code: string) => {
    setHoveredCode(code);
  }, []);

  const handleHoverLeave = useCallback((code: string) => {
    setHoveredCode((prev) => (prev === code ? null : prev));
  }, []);

  const handleGroupHoverEnter = useCallback((groupName: string) => {
    setHoveredGroupName(groupName);
  }, []);

  const handleGroupHoverLeave = useCallback((groupName: string) => {
    setHoveredGroupName((prev) => (prev === groupName ? null : prev));
  }, []);

  const handleSelectGroup = useCallback((groupName: string) => {
    setOpenCode(null);
    setHoveredCode(null);
    setHoveredGroupName(null);
    setSelectedGroupName(groupName);
    setRenderedGroupName(groupName);
  }, []);

  const closeGroupModal = useCallback(() => {
    setSelectedGroupName(null);
  }, []);

  const handleMenuOpenChange = useCallback((code: string, open: boolean) => {
    if (open) {
      setOpenCode(code);
      setMobileSheetCode(code);
    } else {
      setOpenCode((prev) => (prev === code ? null : prev));
      setHoveredCode((prev) => (prev === code ? null : prev));
    }
  }, []);

  const closeMobileSheet = useCallback(() => {
    setOpenCode(null);
  }, []);

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.pointerType !== "mouse" || e.button !== 0) return;
      if (
        (e.target as HTMLElement).closest(
          "button, [role='button'], [role='menuitem']",
        )
      ) {
        return;
      }
      const el = scrollRef.current;
      if (!el) return;

      const startX = e.clientX;
      const startY = e.clientY;
      const startLeft = el.scrollLeft;
      const startTop = el.scrollTop;
      setDragging(true);

      const onMove = (ev: PointerEvent) => {
        el.scrollLeft = startLeft - (ev.clientX - startX);
        if (isFullscreen) {
          el.scrollTop = startTop - (ev.clientY - startY);
        }
      };
      const onUp = () => {
        setDragging(false);
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onUp);
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onUp);
    },
    [isFullscreen],
  );

  useImperativeHandle(
    ref,
    () => ({
      openFullscreen: () => setIsFullscreen(true),
      exportPng: (meta) =>
        exportFlowchartPng(
          stageRef.current,
          { width: layout.width, height: layout.height },
          meta,
        ),
    }),
    [layout.height, layout.width],
  );

  if (layout.discs.length === 0) {
    return (
      <div className="p-8 text-center">
        <p className="text-xs font-bold text-neutral-600">
          Nenhuma disciplina obrigatória nesta matriz curricular.
        </p>
      </div>
    );
  }

  const currentSemesterCol =
    layout.columns[activeSemesterIdx] ?? layout.columns[0];
  const mobileSheetDisc = mobileSheetCode
    ? (discByCode.get(mobileSheetCode) ?? null)
    : null;
  const activeGroupEntry = renderedGroupName
    ? (electiveGroupByName.get(renderedGroupName) ?? null)
    : null;

  const diagramTree = (
    <DiagramErrorBoundary key={flowchartData.curriculum?.id ?? "map"}>
      <div
        className={
          isFullscreen
            ? "fixed inset-0 z-[45] h-dvh w-screen bg-canvas flex flex-col pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]"
            : "relative w-full bg-canvas rounded-b-[6px] overflow-hidden"
        }
        data-testid="flowchart-diagram"
      >
        {isFullscreen && (
          <FlowchartFullscreenHeader
            semesterCount={layout.columns.length}
            activeSemesterIdx={activeSemesterIdx}
            currentSemesterLabel={currentSemesterCol?.label ?? ""}
            onExit={exitFullscreen}
            onSelectSemester={scrollToSemester}
          />
        )}

        <div
          ref={scrollRef}
          tabIndex={0}
          role="region"
          aria-label="Fluxograma do curso por semestre"
          onPointerDown={handlePointerDown}
          className={`${
            isFullscreen
              ? "flex-1 min-h-0 overflow-auto overscroll-contain"
              : "overflow-x-auto overflow-y-hidden overscroll-x-contain"
          } w-full select-none focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-neo-blue focus-visible:ring-inset ${
            dragging ? "cursor-grabbing" : "sm:cursor-grab"
          }`}
        >
          <div
            ref={stageRef}
            className={
              isFullscreen
                ? "relative"
                : "relative overflow-hidden isolate transform-gpu"
            }
            style={{
              width: layout.width,
              height: layout.height,
              minWidth: "100%",
              minHeight: isFullscreen ? "100%" : undefined,
              contain: isFullscreen ? undefined : "layout paint",
              backgroundImage:
                "linear-gradient(to right, var(--grid-line) 1px, transparent 1px), linear-gradient(to bottom, var(--grid-line) 1px, transparent 1px)",
              backgroundSize: "32px 32px",
            }}
          >
            <div
              className={`${
                isFullscreen ? "sticky top-0" : "absolute top-0 left-0"
              } z-20 pointer-events-none bg-canvas/95 border-b border-black/5 dark:border-white/5`}
              style={
                isFullscreen
                  ? { width: layout.width, height: 38, marginBottom: -38 }
                  : { width: layout.width, height: 38 }
              }
            >
              {layout.columns.map((col) => (
                <div
                  key={col.level}
                  className="absolute top-0 text-[11px] font-bold uppercase tracking-wide whitespace-nowrap text-neutral-600"
                  style={{ left: col.x, top: 11, width: NODE_W }}
                >
                  {col.label}
                  <span className="ml-1.5 normal-case font-medium text-neutral-500">
                    · {col.hours}h
                  </span>
                  <span
                    className={`ml-1.5 normal-case ${
                      col.done === col.total
                        ? "font-bold text-ink-disc-green"
                        : "font-medium text-neutral-500"
                    }`}
                  >
                    · {col.done}/{col.total}
                    {col.done === col.total && (
                      <Check
                        className="inline w-3 h-3 ml-0.5 -mt-0.5 stroke-[3]"
                        aria-hidden
                      />
                    )}
                    <span className="sr-only">
                      {` (${col.done} de ${col.total} concluídas)`}
                    </span>
                  </span>
                </div>
              ))}
            </div>

            {layout.columns.slice(0, -1).map((col) => (
              <div
                key={`div-${col.level}`}
                aria-hidden
                className="pointer-events-none absolute inset-y-0 z-[2] border-l-2 border-dashed border-black/30 dark:border-white/25"
                style={{
                  left: col.x + NODE_W + COL_GAP / 2 - 1,
                }}
              />
            ))}

            {layout.corequisiteGroups.map((group) => {
              const groupActive = chain
                ? group.codes.some((c) => chain.has(c))
                : group.codes.some((c) => visibleCodes.has(c));
              return (
                <div
                  key={`coreq-${group.id}`}
                  data-testid="corequisite-group"
                  aria-label={`Disciplinas co-requisito: ${group.codes.join(", ")}`}
                  className={`pointer-events-none absolute z-[1] rounded-2xl border-2 bg-pink-500/10 border-pink-600/65 dark:bg-pink-500/12 dark:border-pink-400/60 transition-opacity duration-150 ${
                    groupActive ? "opacity-100" : "opacity-30"
                  }`}
                  style={{
                    left: group.x,
                    top: group.y,
                    width: group.width,
                    height: group.height,
                  }}
                />
              );
            })}

            <svg
              aria-hidden
              width={layout.width}
              height={layout.height}
              className="pointer-events-none absolute inset-0 z-[5]"
            >
              {renderedEdges.map((edge) => {
                if (!edge) return null;
                const width = edge.inChain ? 2.5 : 1.75;
                return (
                  <g
                    key={edge.id}
                    style={{
                      opacity: edge.dim ? 0.25 : 1,
                      transition: "opacity 150ms ease-out",
                    }}
                  >
                    <path
                      d={edge.path}
                      fill="none"
                      stroke="var(--color-ink-edge)"
                      strokeOpacity={CASING_OPACITY}
                      strokeWidth={width + 1}
                      strokeLinecap="round"
                    />
                    <path
                      d={edge.path}
                      fill="none"
                      stroke={edge.color}
                      strokeWidth={width}
                      strokeLinecap="round"
                    />
                    <circle
                      cx={edge.targetX}
                      cy={edge.ty}
                      r={PIN_R}
                      fill={edge.color}
                      stroke="var(--color-ink-edge)"
                      strokeOpacity={CASING_OPACITY}
                      strokeWidth={0.75}
                    />
                  </g>
                );
              })}
            </svg>

            {layout.discs.map((d) => {
              const pos = layout.positions.get(d.code);
              if (!pos) return null;
              const dim = chain
                ? !chain.has(d.code)
                : !visibleCodes.has(d.code);
              return (
                <FlowchartDisciplineNode
                  key={d.code}
                  discipline={d}
                  pos={pos}
                  dim={dim}
                  colorMode={colorMode}
                  deptStyle={deptStyles?.get(departmentPrefix(d.code))}
                  hasOutgoing={layout.sources.has(d.code)}
                  corequisiteLabels={corequisiteLabelsByCode.get(d.code)}
                  electiveGroupBadges={badgesByCode.get(d.code)}
                  isMenuOpen={!isMobile && openCode === d.code}
                  hasAnyMenuOpen={!isMobile && openCode !== null}
                  isDragging={dragging}
                  isMobile={isMobile}
                  onToggle={onToggle}
                  onSendToGrade={onSendToGrade}
                  onHoverEnter={SUPPORTS_HOVER ? handleHoverEnter : undefined}
                  onHoverLeave={SUPPORTS_HOVER ? handleHoverLeave : undefined}
                  onMenuOpenChange={handleMenuOpenChange}
                />
              );
            })}

            {layout.electiveGroupNodes.map(({ group, groupIndex, pos }) => {
              const dim = hoveredGroupName
                ? hoveredGroupName !== group.name
                : Boolean(
                    activeCode &&
                      !group.disciplines.some((d) => d.code === activeCode),
                  );
              return (
                <FlowchartElectiveGroupNode
                  key={`eg-${group.name}`}
                  group={group}
                  groupIndex={groupIndex}
                  pos={pos}
                  dim={dim}
                  colorMode={colorMode}
                  isDragging={dragging}
                  isMobile={isMobile}
                  onSelect={handleSelectGroup}
                  onHoverEnter={
                    SUPPORTS_HOVER ? handleGroupHoverEnter : undefined
                  }
                  onHoverLeave={
                    SUPPORTS_HOVER ? handleGroupHoverLeave : undefined
                  }
                />
              );
            })}
          </div>
        </div>
      </div>

      <FlowchartDisciplineSheet
        open={isMobile && openCode !== null}
        discipline={mobileSheetDisc}
        colorMode={colorMode}
        deptStyles={deptStyles}
        discByCode={discByCode}
        coreqCodes={
          mobileSheetDisc
            ? layout.coreqMap.get(mobileSheetDisc.code)
            : undefined
        }
        electiveGroupBadges={
          mobileSheetDisc ? badgesByCode.get(mobileSheetDisc.code) : undefined
        }
        onClose={closeMobileSheet}
        onExitComplete={() =>
          setMobileSheetCode((prev) => (openCode ? prev : null))
        }
        onToggle={onToggle}
        onSendToGrade={onSendToGrade}
      />

      <FlowchartElectiveGroupModal
        open={selectedGroupName !== null}
        group={activeGroupEntry?.group ?? null}
        groupIndex={activeGroupEntry?.index ?? 0}
        isMobile={isMobile}
        disciplineNames={disciplineNames}
        onClose={closeGroupModal}
        onExitComplete={() =>
          setRenderedGroupName((prev) => (selectedGroupName ? prev : null))
        }
        onToggle={onToggle}
        onSendToGrade={onSendToGrade}
      />
    </DiagramErrorBoundary>
  );

  if (isFullscreen && typeof document !== "undefined") {
    return createPortal(diagramTree, document.body);
  }

  return diagramTree;
});
