import React, {
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Check,
  CircleDotDashed,
  Lock,
  Unlock,
  CalendarPlus,
  RotateCcw,
  ChevronLeft,
  ChevronRight,
  type LucideIcon,
} from "lucide-react";
import {
  Button,
  PageHeader,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "@/components/ui";
import type { FlowchartData, FlowchartDiscipline } from "@/core";
import {
  COL_GAP,
  NODE_H,
  NODE_W,
  computeFlowchartLayout,
  buildOrthoPathsWithCrossings,
  stickerColor,
  type DisciplineStatus,
  type FlowchartLayout,
  type Pt,
} from "./flowchart-layout";
import {
  assignDepartmentColors,
  departmentPrefix,
  type DepartmentStyle,
} from "./department-colors";

type ToggleFn = (code: string, isEffectivelyCompleted: boolean) => void;

export type FlowchartColorMode = "status" | "department";

export interface FlowchartDiagramHandle {
  openFullscreen: () => void;
  exportPng: (meta: {
    courseTitle: string;
    curriculumCode?: string | null;
  }) => Promise<void>;
}

export interface FlowchartDiagramProps {
  flowchartData: FlowchartData;
  /** Modo de cor dos cards: por status de conclusão ou por departamento */
  colorMode: FlowchartColorMode;
  /** Códigos que passam busca + filtro atuais: os demais esmaecem (cadeias preservadas) */
  visibleCodes: Set<string>;
  onToggle: ToggleFn;
  onSendToGrade?: (code: string, name: string) => void;
}

/** Raio do pino de chegada (acompanha o traço fino) */
const PIN_R = 2.75;
/** Contorno de tinta translúcido: define cores claras sem escurecer a seta */
const CASING_OPACITY = 0.25;

// Vocabulário de status do sistema (adesivo por estado, mesmo idioma dos filtros)
const STATUS_STYLE: Record<
  DisciplineStatus,
  {
    sticker: string;
    name: string;
    meta: string;
    Icon: LucideIcon;
    iconClass: string;
    label: string;
  }
> = {
  completed: {
    sticker: "bg-neo-green",
    name: "text-ink",
    meta: "text-ink/70",
    Icon: Check,
    iconClass: "text-ink stroke-[3]",
    label: "Concluída",
  },
  in_progress: {
    sticker: "bg-neo-blue",
    name: "text-white",
    meta: "text-white/90",
    Icon: CircleDotDashed,
    iconClass: "text-white stroke-[2.5]",
    label: "Cursando neste semestre",
  },
  available: {
    sticker: "bg-neo-yellow",
    name: "text-ink",
    meta: "text-ink/70",
    Icon: Unlock,
    iconClass: "text-ink stroke-[2.5]",
    label: "Pronta: pré-requisitos concluídos",
  },
  locked: {
    sticker: "bg-neutral-100",
    name: "text-neutral-600",
    meta: "text-neutral-500",
    Icon: Lock,
    iconClass: "text-neutral-500 stroke-[2.5]",
    label: "Bloqueada",
  },
};

const SUPPORTS_HOVER =
  typeof window !== "undefined" && typeof window.matchMedia === "function"
    ? window.matchMedia("(hover: hover)").matches
    : true;

interface DisciplineCardProps {
  discipline: FlowchartDiscipline;
  pos: Pt;
  dim: boolean;
  colorMode: FlowchartColorMode;
  /** Estilo do departamento do card (apenas no modo departamento). */
  deptStyle?: DepartmentStyle;
  hasOutgoing: boolean;
  corequisiteLabels?: string[];
  isMenuOpen: boolean;
  hasAnyMenuOpen: boolean;
  onToggle: ToggleFn;
  onSendToGrade?: (code: string, name: string) => void;
  onHoverEnter?: (code: string) => void;
  onHoverLeave?: (code: string) => void;
  onMenuOpenChange: (code: string, open: boolean) => void;
}

// Nó-adesivo: conteúdo (raio 8px, sombra 4px) com física de card clicável.
// Clique = abre menu com opção de marcar/desmarcar concluída OU enviar para Montar Grade.
const DisciplineCard = React.memo(function DisciplineCard({
  discipline: d,
  pos,
  dim,
  colorMode,
  deptStyle,
  hasOutgoing,
  corequisiteLabels,
  isMenuOpen,
  hasAnyMenuOpen,
  onToggle,
  onSendToGrade,
  onHoverEnter,
  onHoverLeave,
  onMenuOpenChange,
}: DisciplineCardProps) {
  const status = d.status as DisciplineStatus;
  const s = STATUS_STYLE[status];
  const isCompleted = status === "completed";
  const isOptativa = d.nature === "Optativa";
  const byDepartment = colorMode === "department" && !!deptStyle;
  const deptPrefix = departmentPrefix(d.code);

  let stickerBg = s.sticker;
  let textColor = s.name;
  let metaColor = s.meta;
  let iconColor = s.iconClass;
  // Modo departamento: adesivo via inline style (cor vem de var CSS)
  let deptBg: string | undefined;

  if (byDepartment && deptStyle) {
    stickerBg = "";
    deptBg = deptStyle.sticker;
    textColor = deptStyle.name;
    metaColor = deptStyle.meta;
    iconColor = deptStyle.icon;
  } else if (isOptativa) {
    if (status === "available") {
      stickerBg = "bg-neo-purple";
      textColor = "text-ink";
      metaColor = "text-ink/70";
    } else if (status === "locked") {
      stickerBg = "bg-pastel-purple";
      textColor = "text-neutral-700";
      metaColor = "text-neutral-500";
    } else if (status === "completed") {
      stickerBg = "bg-pastel-purple";
      textColor = "text-black";
      metaColor = "text-black/60";
    }
  }

  const cardInner = (
    <>
      <span className="flex items-start gap-1.5 w-full min-w-0">
        <span
          className={`flex-1 min-w-0 text-[11px] font-black leading-[1.25] line-clamp-2 ${textColor}`}
          title={d.name}
        >
          {d.name}
        </span>
        {/* Status (concluída, cursando, disponível, bloqueada): só ícone, não é ação */}
        <span className="shrink-0 mt-px" title={s.label}>
          <s.Icon className={`w-3.5 h-3.5 ${iconColor}`} aria-hidden />
        </span>
      </span>

      <span className="flex items-center gap-1 w-full min-w-0">
        <span className={`text-[11px] font-bold truncate ${metaColor}`}>
          {d.code} • {d.workloadHours}h
        </span>
      </span>
    </>
  );

  const hoverMotion = isMenuOpen
    ? "translate-x-px translate-y-px shadow-neo-xs md:translate-x-[2px] md:translate-y-[2px] md:shadow-[2px_2px_0_0_var(--neo-shadow)]"
    : !hasAnyMenuOpen
      ? "group-hover:translate-x-px group-hover:translate-y-px group-hover:shadow-neo-xs md:group-hover:translate-x-[2px] md:group-hover:translate-y-[2px] md:group-hover:shadow-[2px_2px_0_0_var(--neo-shadow)]"
      : "";

  const cardButton = (
    <button
      type="button"
      aria-label={`Opções para ${d.code} - ${d.name}`}
      className={`w-[212px] h-[78px] min-h-[78px] p-2 flex flex-col justify-between gap-1 text-left border-2 border-ink rounded-lg shadow-neo-sm md:shadow-(--neo-card-shadow) cursor-pointer transition-[transform,box-shadow,opacity] duration-150 ease-out ${hoverMotion} active:translate-x-[2px] active:translate-y-[2px] md:active:translate-x-[4px] active:shadow-none focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-neo-blue focus-visible:ring-offset-2 select-none ${stickerBg} ${
        dim ? "opacity-30" : "opacity-100"
      }`}
      style={deptBg ? { backgroundColor: deptBg } : undefined}
    />
  );

  return (
    <div
      className="group absolute z-10"
      style={{ left: pos.x, top: pos.y, width: NODE_W, height: NODE_H }}
      onMouseEnter={onHoverEnter ? () => onHoverEnter(d.code) : undefined}
      onMouseLeave={onHoverLeave ? () => onHoverLeave(d.code) : undefined}
    >
      <DropdownMenu
        open={isMenuOpen}
        onOpenChange={(open) => onMenuOpenChange(d.code, open)}
      >
        {SUPPORTS_HOVER ? (
          <Tooltip open={hasAnyMenuOpen ? false : undefined}>
            <TooltipTrigger render={<DropdownMenuTrigger render={cardButton} />}>
              {cardInner}
            </TooltipTrigger>

            <TooltipContent className="pointer-events-none text-left max-w-[260px]">
              <p className="font-black">{d.name}</p>
              <p className="text-[11px] font-bold text-neutral-600 mb-1">
                {d.code} • {d.workloadHours}h •{" "}
                {d.level <= 0 ? "Optativa" : `${d.level}º semestre`}{" "}
                {isOptativa ? "• Optativa de interesse" : ""}
                {byDepartment ? ` • Dept. ${deptPrefix}` : ""}
              </p>
              <p className="font-bold">
                {s.label}
                {isCompleted && d.grade ? ` · Nota ${d.grade}` : ""}
              </p>
              {status === "locked" && d.missingPrerequisites.length > 0 && (
                <>
                  <p className="font-black mt-1">Falta:</p>
                  <ul className="space-y-0.5">
                    {d.missingPrerequisites.map((m, i) => (
                      <li key={i} className="font-medium">
                        {m}
                      </li>
                    ))}
                  </ul>
                </>
              )}
              {d.prerequisites.length > 0 && status !== "locked" && (
                <p className="font-bold mt-1">
                  {d.prerequisites.length} pré-requisito(s)
                </p>
              )}
              {corequisiteLabels && corequisiteLabels.length > 0 && (
                <>
                  <p className="font-black mt-1">Co-requisito (cursar junto):</p>
                  <ul className="space-y-0.5">
                    {corequisiteLabels.map((label, i) => (
                      <li key={i} className="font-medium">
                        {label}
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </TooltipContent>
          </Tooltip>
        ) : (
          <DropdownMenuTrigger render={cardButton}>{cardInner}</DropdownMenuTrigger>
        )}

        <DropdownMenuContent side="bottom" align="start">
          <DropdownMenuItem
            onClick={(e) => {
              e.stopPropagation();
              onToggle(d.code, isCompleted);
            }}
          >
            {isCompleted ? (
              <>
                <RotateCcw />
                <span>Desmarcar como concluída</span>
              </>
            ) : (
              <>
                <Check />
                <span>Marcar como concluída</span>
              </>
            )}
          </DropdownMenuItem>

          {onSendToGrade && !isCompleted && (
            <DropdownMenuItem
              onClick={(e) => {
                e.stopPropagation();
                onSendToGrade(d.code, d.name);
              }}
            >
              <CalendarPlus />
              <span>Enviar para o Montar Grade</span>
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      {/* Pino de saída: só aparece quando há aresta saindo do adesivo */}
      {hasOutgoing && (
        <span
          aria-hidden
          style={{
            background: byDepartment
              ? deptStyle?.sticker ?? stickerColor(d)
              : stickerColor(d),
            borderColor: "color-mix(in srgb, var(--color-ink-edge) 35%, transparent)",
          }}
          className={`pointer-events-none absolute -right-[3px] top-1/2 -translate-y-1/2 w-1.5 h-1.5 border rounded-full transition-opacity duration-150 ${
            dim ? "opacity-30" : "opacity-100"
          }`}
        />
      )}
    </div>
  );
});

// Minimapa adesivo: miniatura do grafo desenhada à mão (retângulos por status
// sobre o papel), oculto no mobile e clicável no desktop para navegar.
function FlowMinimap({
  layout,
  scrollRef,
  deptStyles,
}: {
  layout: FlowchartLayout;
  scrollRef: React.RefObject<HTMLDivElement | null>;
  deptStyles: Map<string, DepartmentStyle> | null;
}) {
  const [view, setView] = useState({ left: 0, top: 0, w: 0, h: 0 });

  const bounds = useMemo(() => {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const p of layout.positions.values()) {
      minX = Math.min(minX, p.x);
      minY = Math.min(minY, p.y);
      maxX = Math.max(maxX, p.x + NODE_W);
      maxY = Math.max(maxY, p.y + NODE_H);
    }
    if (!Number.isFinite(minX)) return null;
    return { minX, minY, w: maxX - minX, h: maxY - minY };
  }, [layout]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;

    const sync = () => {
      setView({
        left: el.scrollLeft,
        top: el.scrollTop,
        w: el.clientWidth,
        h: el.clientHeight,
      });
    };

    sync();
    el.addEventListener("scroll", sync, { passive: true });
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(sync);
      ro.observe(el);
    }
    return () => {
      el.removeEventListener("scroll", sync);
      ro?.disconnect();
    };
  }, [scrollRef]);

  if (!bounds) return null;

  const PAD = 8;
  const W = 152;
  const H = 96;
  const scale = Math.min(W / bounds.w, H / bounds.h);

  const navigate = (e: React.MouseEvent<HTMLButtonElement>) => {
    const el = scrollRef.current;
    if (!el) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const gx = bounds.minX + (e.clientX - rect.left - PAD) / scale;
    const gy = bounds.minY + (e.clientY - rect.top - PAD) / scale;
    const prefersReducedMotion =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollTo({
      left: Math.max(0, gx - el.clientWidth / 2),
      top: Math.max(0, gy - el.clientHeight / 2),
      behavior: prefersReducedMotion ? "auto" : "smooth",
    });
  };

  const vpLeft = Math.max(PAD, (view.left - bounds.minX) * scale + PAD);
  const vpTop = Math.max(PAD, (view.top - bounds.minY) * scale + PAD);
  const vpW = Math.min(W + PAD - vpLeft, Math.max(10, view.w * scale));
  const vpH = Math.min(H + PAD - vpTop, Math.max(10, view.h * scale));

  return (
    <div className="hidden sm:block absolute bottom-3 left-3 z-30">
      <button
        type="button"
        onClick={navigate}
        aria-label="Minimapa: clique para navegar até uma região do mapa"
        title="Minimapa — clique para navegar"
        className="block cursor-pointer bg-paper border-2 border-ink rounded-xl shadow-neo-sm hover:translate-x-px hover:translate-y-px hover:shadow-neo-xs active:translate-x-[2px] active:translate-y-[2px] active:shadow-none focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-neo-blue focus-visible:ring-offset-2 transition-[transform,box-shadow] duration-150 ease-out"
        style={{ width: W + PAD * 2, height: H + PAD * 2 }}
      >
        <div className="relative w-full h-full overflow-hidden">
          {layout.discs.map((d) => {
            const p = layout.positions.get(d.code);
            if (!p) return null;
            const deptEntry = deptStyles?.get(departmentPrefix(d.code));
            const bg = deptEntry ? deptEntry.sticker : stickerColor(d);
            return (
              <span
                key={d.code}
                aria-hidden
                style={{
                  position: "absolute",
                  left: (p.x - bounds.minX) * scale + PAD,
                  top: (p.y - bounds.minY) * scale + PAD,
                  width: Math.max(4, NODE_W * scale),
                  height: Math.max(2, NODE_H * scale),
                  background: bg,
                  border: "1px solid var(--color-ink-edge)",
                  borderRadius: 2,
                }}
              />
            );
          })}
          {view.w > 0 && view.h > 0 && (
            <span
              aria-hidden
              className="pointer-events-none absolute border-2 border-ink/70 bg-ink/5 rounded-[2px]"
              style={{
                left: vpLeft,
                top: vpTop,
                width: Math.max(8, vpW),
                height: Math.max(8, vpH),
              }}
            />
          )}
        </div>
      </button>
    </div>
  );
}

// Se o canvas falhar, a seção inteira não morre: adesivo de erro com retry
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

/**
 * Visão "Mapa": o fluxo do curso em colunas por semestre sobre papel quadriculado.
 * Scroll nativo horizontal/vertical; nós = adesivos por status; arestas = traços de caneta;
 * hover acende a cadeia ancestral.
 */
export const FlowchartDiagram = React.forwardRef<
  FlowchartDiagramHandle,
  FlowchartDiagramProps
>(function FlowchartDiagram(
  { flowchartData, colorMode, visibleCodes, onToggle, onSendToGrade },
  ref,
) {
  const [hoveredCode, setHoveredCode] = useState<string | null>(null);
  const [openCode, setOpenCode] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [activeSemesterIdx, setActiveSemesterIdx] = useState(0);
  const scrollRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const lockSemesterSyncUntilRef = useRef<number>(0);

  const exitFullscreen = useCallback(() => {
    setIsFullscreen(false);
  }, []);

  useEffect(() => {
    if (!isFullscreen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !openCode) {
        exitFullscreen();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [isFullscreen, openCode, exitFullscreen]);

  const layout = useMemo(() => computeFlowchartLayout(flowchartData), [flowchartData]);

  // Sincroniza o rótulo do semestre atual com a coluna mais próxima do centro visível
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

  // Enquanto um menu estiver aberto, ele fixa o destaque na disciplina clicada
  // e em seus pré-requisitos, evitando estado de hover preso em dois cards.
  const activeCode = openCode ?? hoveredCode;

  // Cadeia ancestral do nó ativo (menu aberto ou hover): pré-requisitos recursivos + co-requisitos
  const chain = useMemo(() => {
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
  }, [activeCode, layout]);

  const discByCode = useMemo(() => {
    const map = new Map<string, FlowchartDiscipline>();
    for (const d of layout.discs) map.set(d.code, d);
    return map;
  }, [layout.discs]);

  // Modo departamento: paleta curada distribuída alfabeticamente entre os
  // departamentos presentes na matriz.
  const deptStyles = useMemo(() => {
    if (colorMode !== "department") return null;
    return assignDepartmentColors(
      layout.discs.map((d) => departmentPrefix(d.code)),
    );
  }, [colorMode, layout]);

  const renderedEdges = useMemo(() => {
    const discByCode = new Map<string, { disc: FlowchartDiscipline; variant: 0 | 1 }>();
    const statusCounters = new Map<string, number>();
    for (const d of layout.discs) {
      const key = `${d.status}:${d.nature === "Optativa" ? "opt" : "obr"}`;
      const count = statusCounters.get(key) ?? 0;
      discByCode.set(d.code, { disc: d, variant: (count % 2) as 0 | 1 });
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

    return rawEdges.map(({ id, source, target, targetX, ty }) => {
      const path = pathsById.get(id) ?? "";
      const dim = chain
        ? !(chain.has(source) && chain.has(target))
        : !visibleCodes.has(source) || !visibleCodes.has(target);
      const inChain = !!chain?.has(source) && !!chain?.has(target);
      const srcEntry = discByCode.get(source);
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
  }, [layout, chain, visibleCodes, colorMode, deptStyles]);

  const handleHoverEnter = useCallback((code: string) => {
    setHoveredCode(code);
  }, []);

  const handleHoverLeave = useCallback((code: string) => {
    setHoveredCode((prev) => (prev === code ? null : prev));
  }, []);

  const handleMenuOpenChange = useCallback((code: string, open: boolean) => {
    if (open) {
      setOpenCode(code);
    } else {
      setOpenCode((prev) => (prev === code ? null : prev));
      setHoveredCode((prev) => (prev === code ? null : prev));
    }
  }, []);

  // No desktop (mouse), clicar e arrastar no fundo do papel faz scroll suave
  // sem interferir no scroll nativo por toque do mobile.
  const handlePointerDown = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== "mouse" || e.button !== 0) return;
    if ((e.target as HTMLElement).closest("button, [role='button'], [role='menuitem']")) {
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
      el.scrollTop = startTop - (ev.clientY - startY);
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
  }, []);

  useImperativeHandle(
    ref,
    () => ({
      openFullscreen: () => setIsFullscreen(true),
      exportPng: async ({
        courseTitle,
        curriculumCode,
      }) => {
        let exportHost: HTMLDivElement | null = null;
        try {
          const stageNode = stageRef.current;
          if (!stageNode) {
            throw new Error("Mapa do fluxograma ainda não foi renderizado.");
          }

          const isDark =
            typeof document !== "undefined" &&
            document.documentElement.classList.contains("dark");
          const exportBg = isDark ? "#0d1321" : "#E8EFF8";
          const inkColor = isDark ? "#F2F0E7" : "#000000";
          const mutedColor = isDark ? "#94A3B8" : "#525252";

          exportHost = document.createElement("div");
          exportHost.style.position = "fixed";
          exportHost.style.left = "-99999px";
          exportHost.style.top = "0";
          exportHost.style.pointerEvents = "none";
          exportHost.style.zIndex = "-1";

          const exportInner = document.createElement("div");
          exportInner.style.width = `${layout.width + 40}px`;
          exportInner.style.padding = "20px";
          exportInner.style.background = exportBg;
          exportInner.style.fontFamily =
            "'Plus Jakarta Sans', system-ui, sans-serif";
          exportInner.style.color = inkColor;

          // Cabeçalho com logo do Saruê, nome do curso e sarue.app.br
          const header = document.createElement("div");
          header.style.display = "flex";
          header.style.alignItems = "center";
          header.style.justifyContent = "space-between";
          header.style.gap = "12px";
          header.style.marginBottom = "14px";

          const leftGroup = document.createElement("div");
          leftGroup.style.display = "flex";
          leftGroup.style.alignItems = "center";
          leftGroup.style.gap = "10px";
          leftGroup.style.minWidth = "0";

          const logoImg = document.createElement("img");
          logoImg.src = "/sarue-logo.png";
          logoImg.alt = "";
          logoImg.style.width = "36px";
          logoImg.style.height = "36px";
          logoImg.style.borderRadius = "12px";
          logoImg.style.border = `2px solid ${isDark ? "#4A5A7A" : "#000000"}`;
          logoImg.style.objectFit = "cover";
          logoImg.style.flexShrink = "0";

          try {
            const res = await fetch("/sarue-logo.png");
            if (res.ok) {
              const blob = await res.blob();
              const logoDataUrl = await new Promise<string>(
                (resolve, reject) => {
                  const reader = new FileReader();
                  reader.onloadend = () => resolve(String(reader.result || ""));
                  reader.onerror = reject;
                  reader.readAsDataURL(blob);
                },
              );
              if (logoDataUrl) {
                logoImg.src = logoDataUrl;
              }
            }
          } catch {
            // Segue mesmo se o fetch falhar
          }

          const titleWrap = document.createElement("div");
          const titleEl = document.createElement("div");
          titleEl.textContent = courseTitle;
          titleEl.style.fontSize = "18px";
          titleEl.style.fontWeight = "900";
          titleEl.style.lineHeight = "1.2";

          const subEl = document.createElement("div");
          subEl.textContent = curriculumCode
            ? `Fluxograma do Curso • Matriz ${curriculumCode}`
            : "Fluxograma do Curso";
          subEl.style.fontSize = "12px";
          subEl.style.fontWeight = "700";
          subEl.style.color = mutedColor;
          subEl.style.marginTop = "2px";

          titleWrap.appendChild(titleEl);
          titleWrap.appendChild(subEl);
          leftGroup.appendChild(logoImg);
          leftGroup.appendChild(titleWrap);

          const brandText = document.createElement("span");
          brandText.textContent = "sarue.app.br";
          brandText.style.fontSize = "12px";
          brandText.style.fontWeight = "900";
          brandText.style.color = isDark ? "#60A5FA" : "#2563EB";
          brandText.style.letterSpacing = "-0.02em";
          brandText.style.flexShrink = "0";

          header.appendChild(leftGroup);
          header.appendChild(brandText);
          exportInner.appendChild(header);

          const stageClone = stageNode.cloneNode(true) as HTMLDivElement;
          stageClone.style.transform = "";
          stageClone.style.width = `${layout.width}px`;
          stageClone.style.height = `${layout.height}px`;
          stageClone.style.minWidth = "0";
          stageClone.style.minHeight = "0";
          stageClone.style.borderRadius = "8px";
          stageClone.style.border = `2px solid ${isDark ? "#4A5A7A" : "#000000"}`;
          stageClone.style.overflow = "hidden";

          // Remove sticky do cabeçalho de semestres e box-shadow dos cards para evitar artefatos quadrados nos cantos arredondados
          const firstChild = stageClone.firstElementChild as HTMLElement | null;
          if (firstChild) {
            firstChild.style.position = "relative";
          }
          stageClone
            .querySelectorAll<HTMLElement>("[class*='shadow-']")
            .forEach((el) => {
              el.style.boxShadow = "none";
            });

          exportInner.appendChild(stageClone);
          exportHost.appendChild(exportInner);
          document.body.appendChild(exportHost);

          if (typeof logoImg.decode === "function") {
            await logoImg.decode().catch(() => {});
          }

          await new Promise<void>((resolve) => {
            requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
          });

          const { toPng } = await import("html-to-image");
          const dataUrl = await toPng(exportInner, {
            pixelRatio: layout.width > 1800 ? 1.5 : 2,
            backgroundColor: exportBg,
          });

          exportHost.remove();
          exportHost = null;

          const slug = courseTitle
            .toLowerCase()
            .normalize("NFD")
            .replace(/[\u0300-\u036f]/g, "")
            .replace(/[^a-z0-9]+/g, "-")
            .replace(/^-+|-+$/g, "");
          const filename = `fluxograma-${slug || "curso"}.png`;
          const shareTitle = `Fluxograma • ${courseTitle}`;

          if (typeof window !== "undefined" && "__TAURI_INTERNALS__" in window) {
            const { commands } = await import("@/core/infrastructure/bindings");
            const res = await commands.shareImage(dataUrl, filename, shareTitle);
            if (res.status === "error") {
              throw new Error(res.error);
            }
            return;
          }

          if (
            typeof navigator !== "undefined" &&
            typeof navigator.share === "function"
          ) {
            const blob = await (await fetch(dataUrl)).blob();
            const file = new File([blob], filename, { type: "image/png" });
            if (
              typeof navigator.canShare !== "function" ||
              navigator.canShare({ files: [file] })
            ) {
              try {
                await navigator.share({ files: [file], title: shareTitle });
                return;
              } catch (shareErr) {
                if (
                  shareErr instanceof DOMException &&
                  shareErr.name === "AbortError"
                ) {
                  return;
                }
              }
            }
          }

          const link = document.createElement("a");
          link.download = filename;
          link.href = dataUrl;
          document.body.appendChild(link);
          link.click();
          document.body.removeChild(link);
        } finally {
          exportHost?.remove();
        }
      },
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

  const currentSemesterCol = layout.columns[activeSemesterIdx] ?? layout.columns[0];

  return (
    <DiagramErrorBoundary key={flowchartData.curriculum?.id ?? "map"}>
      <div
        className={
          isFullscreen
            ? "fixed inset-0 z-50 h-dvh w-screen bg-canvas flex flex-col pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]"
            : "relative h-[62dvh] min-h-[380px] max-h-[560px] sm:h-[560px] w-full bg-canvas"
        }
        data-testid="flowchart-diagram"
      >
        {isFullscreen && (
          <header className="shrink-0 bg-paper border-b-2 border-ink px-4 py-3 space-y-2.5">
            <PageHeader
              title="Fluxograma Interativo"
              onBack={exitFullscreen}
              backLabel="Voltar para Meu Curso"
            />
            {layout.columns.length > 0 && (
              <div className="flex items-center w-full border-2 border-ink rounded-xl bg-canvas overflow-hidden shadow-[2px_2px_0px_0px_var(--neo-shadow)]">
                <button
                  type="button"
                  onClick={() => scrollToSemester(activeSemesterIdx - 1)}
                  disabled={activeSemesterIdx <= 0}
                  title="Semestre anterior"
                  aria-label="Semestre anterior"
                  className="h-10 w-11 shrink-0 flex items-center justify-center hover:bg-neutral-200 dark:hover:bg-neutral-300 transition-colors text-black active:translate-y-px cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <ChevronLeft className="w-4 h-4 stroke-[2.5]" />
                </button>
                <button
                  type="button"
                  onClick={() => scrollToSemester(activeSemesterIdx)}
                  title="Ir para o início e topo do semestre atual"
                  aria-label={`Ir para o topo de ${currentSemesterCol?.label ?? "Semestre"}`}
                  className="cursor-pointer flex-1 min-w-0 h-10 px-3 border-x-2 border-ink flex items-center justify-center text-center bg-paper hover:bg-neutral-100 dark:hover:bg-neutral-200 transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-neo-blue"
                >
                  <span className="font-black text-sm tracking-tight text-black block truncate">
                    {currentSemesterCol?.label ?? ""}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => scrollToSemester(activeSemesterIdx + 1)}
                  disabled={activeSemesterIdx >= layout.columns.length - 1}
                  title="Próximo semestre"
                  aria-label="Próximo semestre"
                  className="h-10 w-11 shrink-0 flex items-center justify-center hover:bg-neutral-200 dark:hover:bg-neutral-300 transition-colors text-black active:translate-y-px cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <ChevronRight className="w-4 h-4 stroke-[2.5]" />
                </button>
              </div>
            )}
          </header>
        )}

        <div
          ref={scrollRef}
          tabIndex={0}
          role="region"
          aria-label="Fluxograma do curso por semestre"
          onPointerDown={handlePointerDown}
          className={`${isFullscreen ? "flex-1 min-h-0" : "h-full"} w-full overflow-auto overscroll-contain select-none focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-neo-blue focus-visible:ring-inset ${
            dragging ? "cursor-grabbing" : "sm:cursor-grab"
          }`}
        >
          {/* Stage com dimensões exatas do fluxo e papel quadriculado de 32px */}
          <div
            ref={stageRef}
            className="relative"
            style={{
              width: layout.width,
              height: layout.height,
              minWidth: "100%",
              minHeight: "100%",
              backgroundImage:
                "linear-gradient(to right, var(--grid-line) 1px, transparent 1px), linear-gradient(to bottom, var(--grid-line) 1px, transparent 1px)",
              backgroundSize: "32px 32px",
            }}
          >
            {/* Cabeçalhos de semestre fixos no topo durante o scroll vertical */}
            <div
              className="sticky top-0 z-20 pointer-events-none bg-canvas/95 border-b border-black/5 dark:border-white/5"
              style={{ width: layout.width, height: 38, marginBottom: -38 }}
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

            {/* Divisórias tracejadas no meio do vão entre colunas */}
            {layout.columns.slice(0, -1).map((col) => (
              <div
                key={`div-${col.level}`}
                aria-hidden
                className="pointer-events-none absolute top-0 z-[2] border-l-2 border-dashed border-black/30 dark:border-white/25"
                style={{
                  left: col.x + NODE_W + COL_GAP / 2 - 1,
                  height: layout.height,
                }}
              />
            ))}

            {/* Agrupamento visual de disciplinas co-requisitos (cursar no mesmo semestre) */}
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

            {/* Camada única SVG para arestas-caneta e pinos de chegada */}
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

            {/* Nós-adesivos */}
            {layout.discs.map((d) => {
              const pos = layout.positions.get(d.code);
              if (!pos) return null;
              const dim = chain ? !chain.has(d.code) : !visibleCodes.has(d.code);
              const coreqSet = layout.coreqMap.get(d.code);
              const corequisiteLabels = coreqSet
                ? Array.from(coreqSet).map((code) => {
                    const target = discByCode.get(code);
                    return target ? `${code} (${target.name})` : code;
                  })
                : undefined;
              return (
                <DisciplineCard
                  key={d.code}
                  discipline={d}
                  pos={pos}
                  dim={dim}
                  colorMode={colorMode}
                  deptStyle={deptStyles?.get(departmentPrefix(d.code))}
                  hasOutgoing={layout.sources.has(d.code)}
                  corequisiteLabels={corequisiteLabels}
                  isMenuOpen={openCode === d.code}
                  hasAnyMenuOpen={openCode !== null}
                  onToggle={onToggle}
                  onSendToGrade={onSendToGrade}
                  onHoverEnter={SUPPORTS_HOVER ? handleHoverEnter : undefined}
                  onHoverLeave={SUPPORTS_HOVER ? handleHoverLeave : undefined}
                  onMenuOpenChange={handleMenuOpenChange}
                />
              );
            })}
          </div>
        </div>

        <FlowMinimap
          layout={layout}
          scrollRef={scrollRef}
          deptStyles={deptStyles}
        />
      </div>
    </DiagramErrorBoundary>
  );
});
