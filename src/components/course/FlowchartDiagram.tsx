import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Background,
  BackgroundVariant,
  BaseEdge,
  Handle,
  Panel,
  Position,
  ReactFlow,
  ReactFlowProvider,
  getSmoothStepPath,
  useReactFlow,
  useStoreApi,
  useViewport,
  ViewportPortal,
  type Edge,
  type EdgeProps,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import {
  Check,
  CircleDotDashed,
  Lock,
  Maximize,
  Unlock,
  ZoomIn,
  ZoomOut,
  CalendarPlus,
  RotateCcw,
} from "lucide-react";
import {
  Button,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "@/components/ui";
import type { FlowchartData, FlowchartDiscipline } from "@/core";

type DisciplineStatus = "completed" | "in_progress" | "available" | "locked";

type ToggleFn = (code: string, isEffectivelyCompleted: boolean) => void;

interface DisciplineNodeData extends Record<string, unknown> {
  discipline: FlowchartDiscipline;
  dim: boolean;
  inChain: boolean;
  /** Há aresta saindo do adesivo: só então o pino de saída aparece */
  hasOutgoing: boolean;
  onToggle: ToggleFn;
  onSendToGrade?: (code: string, name: string) => void;
}

type DisciplineFlowNode = Node<DisciplineNodeData, "discipline">;
/** Rota ortogonal pelos corredores: x das trilhas verticais e y do corredor horizontal. */
type EdgeRoute = { xs: number[]; yc?: number; tyOff?: number };
type PenEdgeData = { dim: boolean; inChain: boolean; route?: EdgeRoute; color: string };
type PenFlowEdge = Edge<PenEdgeData, "pen">;

export interface FlowchartDiagramProps {
  flowchartData: FlowchartData;
  /** Códigos que passam busca + filtro atuais: os demais esmaecem (cadeias preservadas) */
  visibleCodes: Set<string>;
  onToggle: ToggleFn;
  onSendToGrade?: (code: string, name: string) => void;
}

const NODE_W = 212;
const NODE_H = 78;

// Layout por semestre: uma coluna por nível, rótulo no topo e divisória
// tracejada no meio do vão entre colunas (por onde passam as arestas).
const COL_GAP = 96;
const ROW_GAP = 40;
const HEADER_H = 56;
const ROW_PITCH = NODE_H + ROW_GAP;
const COL_PITCH = NODE_W + COL_GAP;
/** Centro do vão vertical g (entre a coluna g e g+1; g = -1 é à esquerda da coluna 0). */
const gapCenterX = (g: number) => g * COL_PITCH + NODE_W + COL_GAP / 2;
/** Centro do corredor horizontal k (acima da linha k; k = maxRows é abaixo da última). */
const rowCorridorY = (k: number) => HEADER_H + k * ROW_PITCH - ROW_GAP / 2;
/** Coluna das optativas fora da grade (level <= 0): sempre a última. */
const OPT_LEVEL = Number.MAX_SAFE_INTEGER;

interface SemesterColumn {
  level: number;
  label: string;
  x: number;
  /** Disciplinas concluídas / total da coluna (progresso do curso, ignora filtros) */
  done: number;
  total: number;
  /** Soma da carga horária das disciplinas da coluna */
  hours: number;
}

/** Rótulos de semestre e divisórias em coordenadas do fluxo: acompanham pan e zoom. */
const SemesterGuides: React.FC<{ columns: SemesterColumn[]; height: number }> = ({
  columns,
  height,
}) => (
  <ViewportPortal>
    {columns.map((col, i) => (
      <React.Fragment key={col.level}>
        <div
          className="pointer-events-none absolute left-0 top-0 text-[11px] font-bold uppercase tracking-wide whitespace-nowrap text-neutral-600"
          style={{ transform: `translate(${col.x}px, 14px)`, width: NODE_W }}
        >
          {col.label}
          <span className="ml-1.5 normal-case font-medium text-neutral-500">
            · {col.hours}h
          </span>
          <span
            className={`ml-1.5 normal-case font-medium ${
              col.done === col.total ? "text-ink" : "text-neutral-500"
            }`}
            title={`${col.done} de ${col.total} concluídas`}
          >
            · {col.done}/{col.total}
            {col.done === col.total && (
              <Check className="inline w-3 h-3 ml-0.5 -mt-0.5 stroke-[3]" aria-hidden />
            )}
          </span>
        </div>
        {i < columns.length - 1 && (
          <div
            className="pointer-events-none absolute left-0 top-0 border-l-2 border-dashed border-black/15 dark:border-white/10"
            style={{
              transform: `translate(${col.x + NODE_W + COL_GAP / 2 - 1}px, 0px)`,
              height,
            }}
          />
        )}
      </React.Fragment>
    ))}
  </ViewportPortal>
);

// Vocabulário de status do sistema (adesivo por estado, mesmo idioma dos filtros)
const STATUS_STYLE: Record<
  DisciplineStatus,
  { sticker: string; name: string; meta: string; icon: React.ReactNode; label: string }
> = {
  completed: {
    sticker: "bg-neo-green",
    name: "text-ink",
    meta: "text-ink/70",
    icon: <Check className="w-3.5 h-3.5 stroke-[3] text-ink" aria-hidden />,
    label: "Concluída",
  },
  in_progress: {
    sticker: "bg-neo-blue",
    name: "text-white",
    meta: "text-white/90",
    icon: (
      <CircleDotDashed className="w-3.5 h-3.5 stroke-[2.5] text-white" aria-hidden />
    ),
    label: "Cursando neste semestre",
  },
  available: {
    sticker: "bg-neo-yellow",
    name: "text-ink",
    meta: "text-ink/70",
    icon: <Unlock className="w-3.5 h-3.5 stroke-[2.5] text-ink" aria-hidden />,
    label: "Pronta: pré-requisitos concluídos",
  },
  locked: {
    sticker: "bg-neutral-100",
    name: "text-neutral-600",
    meta: "text-neutral-500",
    icon: <Lock className="w-3.5 h-3.5 stroke-[2.5] text-neutral-500" aria-hidden />,
    label: "Bloqueada",
  },
};

/**
 * Cor do adesivo como variável CSS (segue o tema), para pintar as arestas que
 * saem dele. Espelha o fundo escolhido no DisciplineNode (status + optativa).
 */
function stickerColor(d: FlowchartDiscipline): string {
  const status = d.status as DisciplineStatus;
  if (d.nature === "Optativa") {
    if (status === "available") return "var(--color-neo-purple)";
    if (status === "locked" || status === "completed") return "var(--color-pastel-purple)";
  }
  switch (status) {
    case "completed":
      return "var(--color-neo-green)";
    case "in_progress":
      return "var(--color-neo-blue)";
    case "available":
      return "var(--color-neo-yellow)";
    default:
      return "var(--color-neutral-100)";
  }
}

const SUPPORTS_HOVER =
  typeof window !== "undefined" && typeof window.matchMedia === "function"
    ? window.matchMedia("(hover: hover)").matches
    : true;

// Nó-adesivo: conteúdo (raio 8px, sombra 4px) com física de card clicável.
// Clique = abre menu com opção de marcar/desmarcar concluída OU enviar para Montar Grade.
const DisciplineNode = React.memo(function DisciplineNode({
  data,
}: NodeProps<DisciplineFlowNode>) {
  const { discipline: d, dim, hasOutgoing, onToggle, onSendToGrade } = data;
  const status = d.status as DisciplineStatus;
  const s = STATUS_STYLE[status];
  const isCompleted = status === "completed";
  const isOptativa = d.nature === "Optativa";

  let stickerBg = s.sticker;
  let textColor = s.name;
  let metaColor = s.meta;

  if (isOptativa) {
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
          {s.icon}
        </span>
      </span>

      <span className="flex items-center gap-1 w-full min-w-0">
        <span className={`text-[11px] font-bold truncate ${metaColor}`}>
          {d.code} • {d.workloadHours}h
        </span>

        {/* Ações rápidas no hover: Enviar para o Montar Grade e marcar/desmarcar concluída */}
        <span className="ml-auto flex items-center gap-1 shrink-0">
          {onSendToGrade && (
            <button
              type="button"
              title="Enviar para o Montar Grade"
              onClick={(e) => {
                e.stopPropagation();
                onSendToGrade(d.code, d.name);
              }}
              className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity p-0.5 rounded bg-paper hover:bg-pastel-yellow border border-ink text-black cursor-pointer shadow-neo-xs shrink-0"
            >
              <CalendarPlus className="w-3 h-3 stroke-[2.5]" />
            </button>
          )}

          <button
            type="button"
            title={isCompleted ? "Desmarcar como concluída" : "Marcar como concluída"}
            aria-label={
              isCompleted ? `Desmarcar ${d.name} como concluída` : `Marcar ${d.name} como concluída`
            }
            onClick={(e) => {
              e.stopPropagation();
              onToggle(d.code, isCompleted);
            }}
            className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity p-0.5 rounded bg-paper hover:bg-pastel-yellow border border-ink text-black cursor-pointer shadow-neo-xs shrink-0"
          >
            {isCompleted ? (
              <RotateCcw className="w-3 h-3 stroke-[2.5]" />
            ) : (
              <Check className="w-3 h-3 stroke-[3]" />
            )}
          </button>
        </span>
      </span>
    </>
  );

  const cardButton = (
    <button
      type="button"
      aria-label={`Opções para ${d.code} - ${d.name}`}
      className={`group w-[212px] h-[78px] min-h-[78px] p-2 flex flex-col justify-between gap-1 text-left border-2 border-ink rounded-lg shadow-(--neo-card-shadow) cursor-pointer transition-[transform,box-shadow,opacity] duration-150 ease-out hover:translate-x-[2px] hover:translate-y-[2px] hover:shadow-[2px_2px_0_0_var(--neo-shadow)] active:translate-x-[4px] active:translate-y-[4px] active:shadow-none focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-neo-blue focus-visible:ring-offset-2 select-none ${stickerBg} ${
        dim ? "opacity-30" : "opacity-100"
      }`}
    />
  );

  return (
    <div className="relative">
      <DropdownMenu>
        {SUPPORTS_HOVER ? (
          <Tooltip>
            <TooltipTrigger
              render={<DropdownMenuTrigger render={cardButton} />}
            >
              {cardInner}
            </TooltipTrigger>

            <TooltipContent className="pointer-events-none text-left max-w-[260px]">
              <p className="font-black">{d.name}</p>
              <p className="text-[11px] font-bold text-neutral-600 mb-1">
                {d.code} • {d.workloadHours}h • {d.level === 0 ? "Optativa" : `${d.level}º semestre`} {isOptativa ? "• Optativa de interesse" : ""}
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
            </TooltipContent>
          </Tooltip>
        ) : (
          <DropdownMenuTrigger render={cardButton}>
            {cardInner}
          </DropdownMenuTrigger>
        )}

        <DropdownMenuContent side="bottom" align="start" className="w-64 p-1.5 shadow-(--neo-card-shadow) border-2 border-ink bg-paper">
          <div className="px-2 py-1.5 mb-1 border-b-2 border-ink/10">
            <p className="text-xs font-black text-black leading-tight line-clamp-2">
              {d.name}
            </p>
            <span className="text-[11px] font-medium text-neutral-600 mt-0.5 block">
              {d.code} • {d.workloadHours}h
            </span>
          </div>

          <DropdownMenuItem
            onClick={(e) => {
              e.stopPropagation();
              onToggle(d.code, isCompleted);
            }}
            className="gap-2 cursor-pointer"
          >
            {isCompleted ? (
              <>
                <RotateCcw className="w-4 h-4 stroke-[2.5]" />
                <span>Desmarcar como concluída</span>
              </>
            ) : (
              <>
                <Check className="w-4 h-4 stroke-[3] text-neo-green" />
                <span>Marcar como concluída</span>
              </>
            )}
          </DropdownMenuItem>

          {onSendToGrade && (
            <DropdownMenuItem
              onClick={(e) => {
                e.stopPropagation();
                onSendToGrade(d.code, d.name);
              }}
              className="gap-2 cursor-pointer"
            >
              <CalendarPlus className="w-4 h-4 stroke-[2.5] text-blue-ink" />
              <span>Enviar para o Montar Grade</span>
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      {/* Pinos de papel: handles minúsculos onde a caneta encosta no adesivo */}
      <Handle
        type="target"
        position={Position.Left}
        // Invisível: cada aresta desenha o próprio pino na sua porta de chegada
        className="!w-1.5 !h-1.5 !min-w-0 !min-h-0 !opacity-0 !border-0"
      />
      <Handle
        type="source"
        position={Position.Right}
        style={{
          background: stickerColor(d),
          borderColor: "color-mix(in srgb, var(--color-ink-edge) 35%, transparent)",
        }}
        className={`!w-1.5 !h-1.5 !min-w-0 !min-h-0 !border !rounded-full ${
          hasOutgoing ? "" : "!opacity-0"
        }`}
      />
    </div>
  );
});

type Pt = { x: number; y: number };

/** Raio do pino de chegada (acompanha o traço de 3px) */
const PIN_R = 3.5;
/** Contorno de tinta translúcido: define cores claras sem escurecer a seta */
const CASING_OPACITY = 0.35;

/**
 * Polilinha ortogonal com cantos arredondados (raio limitado à metade do menor
 * segmento adjacente), mesma linguagem do smooth-step de raio 12.
 */
function roundedOrthoPath(raw: Pt[], r = 12): string {
  // Remove pontos repetidos e colineares
  const pts: Pt[] = [];
  for (const p of raw) {
    const last = pts[pts.length - 1];
    if (last && Math.abs(last.x - p.x) < 0.5 && Math.abs(last.y - p.y) < 0.5) continue;
    if (pts.length >= 2) {
      const a = pts[pts.length - 2];
      const b = last;
      const collinear =
        (Math.abs(a.x - b.x) < 0.5 && Math.abs(b.x - p.x) < 0.5) ||
        (Math.abs(a.y - b.y) < 0.5 && Math.abs(b.y - p.y) < 0.5);
      if (collinear) pts.pop();
    }
    pts.push(p);
  }
  if (pts.length < 2) return "";
  let d = `M ${pts[0].x} ${pts[0].y}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const prev = pts[i - 1];
    const cur = pts[i];
    const next = pts[i + 1];
    const lenIn = Math.hypot(cur.x - prev.x, cur.y - prev.y);
    const lenOut = Math.hypot(next.x - cur.x, next.y - cur.y);
    const rr = Math.min(r, lenIn / 2, lenOut / 2);
    const inX = cur.x - ((cur.x - prev.x) / lenIn) * rr;
    const inY = cur.y - ((cur.y - prev.y) / lenIn) * rr;
    const outX = cur.x + ((next.x - cur.x) / lenOut) * rr;
    const outY = cur.y + ((next.y - cur.y) / lenOut) * rr;
    d += ` L ${inX} ${inY} Q ${cur.x} ${cur.y} ${outX} ${outY}`;
  }
  const end = pts[pts.length - 1];
  return `${d} L ${end.x} ${end.y}`;
}

// Aresta-caneta: traço ortogonal preto de 2px (3px na cadeia em hover), raio suave.
// Com rota calculada no layout, corre só pelos corredores e nunca cruza um adesivo.
const PenEdge = React.memo(function PenEdge({
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  data,
}: EdgeProps<PenFlowEdge>) {
  const route = data?.route;
  let path: string;
  if (route && route.xs.length > 0) {
    const pts: Pt[] = [{ x: sourceX, y: sourceY }];
    const ty = targetY + (route.tyOff ?? 0);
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
    path = roundedOrthoPath(pts);
  } else {
    [path] = getSmoothStepPath({
      sourceX,
      sourceY,
      sourcePosition,
      targetX,
      targetY,
      targetPosition,
      borderRadius: 12,
    });
  }

  // Traço na cor do adesivo de origem, com contorno de tinta fino e translúcido
  // por baixo: cores claras (amarelo, bloqueada, lilás) seguem legíveis no papel
  const color = data?.color ?? "var(--color-ink-edge)";
  const width = data?.inChain ? 4 : 3;
  return (
    <g style={{ opacity: data?.dim ? 0.25 : 1, transition: "opacity 150ms ease-out" }}>
      <path
        d={path}
        fill="none"
        stroke="var(--color-ink-edge)"
        strokeOpacity={CASING_OPACITY}
        strokeWidth={width + 1.5}
        strokeLinecap="round"
      />
      <BaseEdge
        path={path}
        strokeWidth={width}
        interactionWidth={0}
        style={{ stroke: color }}
      />
      {/* Pino de chegada: um por seta, na cor da origem. targetX já é a borda
          esquerda do handle (3px fora do adesivo), então o pino encosta na borda */}
      <circle
        cx={targetX}
        cy={targetY + (route?.tyOff ?? 0)}
        r={PIN_R}
        fill={color}
        stroke="var(--color-ink-edge)"
        strokeOpacity={CASING_OPACITY}
        strokeWidth={0.75}
      />
    </g>
  );
});

const STATUS_HEX: Record<DisciplineStatus, string> = {
  completed: "#46e297",
  in_progress: "#2563eb",
  available: "#ffe600",
  locked: "var(--color-neutral-200)",
};

// Minimapa adesivo: miniatura do grafo desenhada à mão (retângulos por status
// sobre o papel), clicável para navegar — sem o minimapa da lib, que renderiza vazio
function FlowMinimap({
  layout,
}: {
  layout: {
    positions: Map<string, { x: number; y: number }>;
    discs: FlowchartDiscipline[];
  };
}) {
  const { zoom } = useViewport();
  const { setCenter } = useReactFlow();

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

  if (!bounds) return null;

  const PAD = 8;
  const W = 152;
  const H = 96;
  const scale = Math.min(W / bounds.w, H / bounds.h);

  const navigate = (e: React.MouseEvent<HTMLButtonElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const gx = bounds.minX + (e.clientX - rect.left - PAD) / scale;
    const gy = bounds.minY + (e.clientY - rect.top - PAD) / scale;
    setCenter(gx, gy, { zoom: Math.max(zoom, 0.4), duration: 200 });
  };

  return (
    <Panel position="bottom-right">
      <button
        type="button"
        onClick={navigate}
        aria-label="Minimapa: clique para navegar até uma região do mapa"
        title="Minimapa — clique para navegar"
        className="block cursor-pointer bg-paper border-2 border-ink rounded-xl shadow-neo-sm hover:translate-x-px hover:translate-y-px hover:shadow-neo-xs active:translate-x-[2px] active:translate-y-[2px] active:shadow-none focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-neo-blue focus-visible:ring-offset-2 transition-[transform,box-shadow] duration-150 ease-out"
        style={{ width: W + PAD * 2, height: H + PAD * 2 }}
      >
        <div className="relative w-full h-full">
          {layout.discs.map((d) => {
            const p = layout.positions.get(d.code);
            if (!p) return null;
            const bg = d.nature === "Optativa" ? "#c084fc" : STATUS_HEX[d.status as DisciplineStatus];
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
        </div>
      </button>
    </Panel>
  );
}

const nodeTypes = { discipline: DisciplineNode };
const edgeTypes = { pen: PenEdge };

// Micro-ações adesivas do canvas: zoom e enquadrar
function CanvasControls() {
  const { zoomIn, zoomOut, fitView } = useReactFlow();

  const btn =
    "cursor-pointer h-7 w-7 flex items-center justify-center bg-paper text-black border-2 border-ink rounded-xl shadow-neo-sm hover:translate-x-px hover:translate-y-px hover:shadow-neo-xs active:translate-x-[2px] active:translate-y-[2px] active:shadow-none focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-neo-blue focus-visible:ring-offset-2 transition-[transform,box-shadow] duration-150 ease-out";

  return (
    <Panel position="top-right" className="flex items-center gap-1.5">
      <button
        type="button"
        className={btn}
        onClick={() => zoomOut({ duration: 150 })}
        aria-label="Diminuir zoom"
        title="Diminuir zoom"
      >
        <ZoomOut className="w-3.5 h-3.5 stroke-[2.5]" />
      </button>
      <button
        type="button"
        className={btn}
        onClick={() => zoomIn({ duration: 150 })}
        aria-label="Aumentar zoom"
        title="Aumentar zoom"
      >
        <ZoomIn className="w-3.5 h-3.5 stroke-[2.5]" />
      </button>
      <button
        type="button"
        className={btn}
        onClick={() => fitView({ padding: 0.15, duration: 200 })}
        aria-label="Enquadrar mapa"
        title="Enquadrar mapa"
      >
        <Maximize className="w-3.5 h-3.5 stroke-[2.5]" />
      </button>
    </Panel>
  );
}

const FLOWCHART_VIEWPORT_CHECK_EVENT = "sarue:flowchart-check-viewport";

// Re-enquadra o grafo quando a estrutura muda (troca de matriz): sem isso a
// câmera ficava onde estava e o novo grafo nascia fora da tela. Mudar o status
// de uma disciplina não re-enquadra: a câmera fica onde o usuário deixou.
function AutoFit({
  trigger,
  containerRef,
}: {
  trigger: unknown;
  containerRef: React.RefObject<HTMLDivElement | null>;
}) {
  const { fitView, getNodesBounds } = useReactFlow();
  const store = useStoreApi();
  const [outOfView, setOutOfView] = useState(false);
  const outRef = useRef(false);

  const checkViewport = React.useCallback(() => {
    const { nodes, width, height, transform } = store.getState();
    const realNodes = nodes.filter((n) => !n.hidden);

    const el = containerRef.current;
    if (el && (!width || !height) && el.clientWidth > 0 && el.clientHeight > 0) {
      window.dispatchEvent(new Event("resize"));
      return;
    }

    if (realNodes.length === 0 || !width || !height) return;

    const [x, y, zoom] = transform;
    const broken = ![x, y, zoom].every(Number.isFinite) || zoom < 0.01;
    if (broken) {
      fitView({ padding: 0.15, duration: 0 });
      outRef.current = false;
      setOutOfView(false);
      return;
    }

    const viewL = -x / zoom;
    const viewT = -y / zoom;
    const viewR = viewL + width / zoom;
    const viewB = viewT + height / zoom;
    const b = getNodesBounds(realNodes);
    const ix = Math.min(viewR, b.x + b.width) - Math.max(viewL, b.x);
    const iy = Math.min(viewB, b.y + b.height) - Math.max(viewT, b.y);
    const inter = Math.max(0, ix) * Math.max(0, iy);
    const coverage = inter / ((width / zoom) * (height / zoom));
    const visible = coverage > 0.12;

    if (outRef.current !== !visible) {
      outRef.current = !visible;
      setOutOfView(!visible);
    }
  }, [store, fitView, containerRef, getNodesBounds]);

  useEffect(() => {
    const t = setTimeout(() => {
      fitView({ padding: 0.15, duration: 200 });
      outRef.current = false;
      setOutOfView(false);
    }, 60);
    return () => clearTimeout(t);
  }, [trigger, fitView]);

  // Verifica visibilidade sob demanda (após movimento/zoom ou redimensionamento do container)
  // em vez de polling contínuo por setInterval a cada 1.2s.
  useEffect(() => {
    const onMoveCheck = () => checkViewport();
    window.addEventListener(FLOWCHART_VIEWPORT_CHECK_EVENT, onMoveCheck);

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined" && containerRef.current) {
      ro = new ResizeObserver(() => checkViewport());
      ro.observe(containerRef.current);
    }

    return () => {
      window.removeEventListener(FLOWCHART_VIEWPORT_CHECK_EVENT, onMoveCheck);
      ro?.disconnect();
    };
  }, [checkViewport, containerRef]);

  if (!outOfView) return null;

  return (
    <Panel position="top-center">
      <button
        type="button"
        onClick={() => fitView({ padding: 0.15, duration: 200 })}
        className="cursor-pointer flex items-center gap-1.5 h-8 px-3 bg-neo-yellow text-ink border-2 border-ink rounded-xl shadow-neo-sm text-xs font-black hover:translate-x-px hover:translate-y-px hover:shadow-neo-xs active:translate-x-[2px] active:translate-y-[2px] active:shadow-none focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-neo-blue focus-visible:ring-offset-2 transition-[transform,box-shadow] duration-150 ease-out"
      >
        <Maximize className="w-3.5 h-3.5 stroke-[2.5]" />
        Mapa fora de vista — Reenquadrar
      </button>
    </Panel>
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
 * Nós = adesivos por status; arestas = traços de caneta; hover acende a cadeia ancestral.
 * Pan/zoom no canvas (@xyflow/react).
 */
export const FlowchartDiagram: React.FC<FlowchartDiagramProps> = ({
  flowchartData,
  visibleCodes,
  onToggle,
  onSendToGrade,
}) => {
  const [hoveredCode, setHoveredCode] = useState<string | null>(null);
  const canvasRef = useRef<HTMLDivElement>(null);

  // Layout por semestre: cada nível vira uma coluna. Dentro da coluna, a ordem
  // segue o baricentro dos pré-requisitos já posicionados à esquerda, o que
  // reduz cruzamentos de arestas sem precisar de um motor de layout.
  const layout = useMemo(() => {
    const discs: FlowchartDiscipline[] = [];
    const seenCodes = new Set<string>();
    for (const sem of flowchartData.semesters) {
      for (const d of sem.disciplines) {
        // Código duplicado na matriz não pode derrubar o grafo: mantém o primeiro
        if (seenCodes.has(d.code)) continue;
        seenCodes.add(d.code);
        discs.push(d);
      }
    }
    const codes = seenCodes;

    const edgePairs: Array<{ source: string; target: string }> = [];
    const seenPairs = new Set<string>();
    for (const d of discs) {
      for (const p of d.prerequisites) {
        // Pré-requisito fora das obrigatórias (optativa usada como requisito) não vira nó na v1
        if (!codes.has(p)) continue;
        const key = `${p}->${d.code}`;
        if (seenPairs.has(key)) continue;
        seenPairs.add(key);
        edgePairs.push({ source: p, target: d.code });
      }
    }

    const prereqMap = new Map<string, Set<string>>();
    for (const e of edgePairs) {
      if (!prereqMap.has(e.target)) prereqMap.set(e.target, new Set());
      prereqMap.get(e.target)!.add(e.source);
    }

    const byLevel = new Map<number, FlowchartDiscipline[]>();
    for (const d of discs) {
      const lv = d.level > 0 ? d.level : OPT_LEVEL;
      if (!byLevel.has(lv)) byLevel.set(lv, []);
      byLevel.get(lv)!.push(d);
    }
    const levels = Array.from(byLevel.keys()).sort((a, b) => a - b);

    const positions = new Map<string, { x: number; y: number }>();
    const rowOf = new Map<string, number>();
    const columns: SemesterColumn[] = [];
    let maxRows = 0;

    levels.forEach((lv, colIndex) => {
      const x = colIndex * COL_PITCH;
      // Baricentro das linhas dos pré-requisitos já posicionados (colunas à esquerda);
      // sem nenhum, a disciplina vai para o fim da coluna
      const barycenter = (d: FlowchartDiscipline) => {
        const rows: number[] = [];
        for (const p of prereqMap.get(d.code) ?? []) {
          const r = rowOf.get(p);
          if (r !== undefined) rows.push(r);
        }
        return rows.length > 0 ? rows.reduce((s, r) => s + r, 0) / rows.length : Infinity;
      };
      const ordered = byLevel
        .get(lv)!
        .map((d) => ({ d, b: barycenter(d) }))
        .sort((a, b) => {
          if (a.b !== b.b) return a.b - b.b;
          const aOpt = a.d.nature === "Obrigatória" ? 0 : 1;
          const bOpt = b.d.nature === "Obrigatória" ? 0 : 1;
          if (aOpt !== bOpt) return aOpt - bOpt;
          return a.d.code.localeCompare(b.d.code);
        });
      ordered.forEach(({ d }, row) => {
        positions.set(d.code, { x, y: HEADER_H + row * ROW_PITCH });
        rowOf.set(d.code, row);
      });
      maxRows = Math.max(maxRows, ordered.length);
      columns.push({
        done: ordered.filter(({ d }) => d.status === "completed").length,
        total: ordered.length,
        hours: ordered.reduce((sum, { d }) => sum + d.workloadHours, 0),
        level: lv,
        label: lv === OPT_LEVEL ? "Optativas" : `${lv}º semestre`,
        x,
      });
    });

    const height = HEADER_H + Math.max(0, maxRows * ROW_PITCH - ROW_GAP);

    // Roteamento por corredores: cada aresta sai pelo vão à direita da origem e
    // entra pelo vão à esquerda do destino; se não forem o mesmo vão, atravessa
    // as colunas do meio pelo corredor horizontal entre linhas de adesivos.
    const colOf = new Map<string, number>();
    levels.forEach((lv, ci) => {
      for (const d of byLevel.get(lv)!) colOf.set(d.code, ci);
    });
    const midY = (code: string) => positions.get(code)!.y + NODE_H / 2;

    type Seg = { id: string; slot: number; key: number };
    const vSegs = new Map<number, Seg[]>(); // vão vertical g -> segmentos
    const hSegs = new Map<number, Seg[]>(); // corredor horizontal k -> segmentos
    const push = (m: Map<number, Seg[]>, k: number, seg: Seg) => {
      if (!m.has(k)) m.set(k, []);
      m.get(k)!.push(seg);
    };
    const routeK = new Map<string, number>();

    for (const e of edgePairs) {
      const id = `${e.source}->${e.target}`;
      const i = colOf.get(e.source)!;
      const j = colOf.get(e.target)!;
      const sy = midY(e.source);
      const ty = midY(e.target);
      if (j === i + 1) {
        push(vSegs, i, { id, slot: 0, key: (sy + ty) / 2 });
        continue;
      }
      const ideal = Math.round(((sy + ty) / 2 - HEADER_H + ROW_GAP / 2) / ROW_PITCH);
      const k = Math.max(0, Math.min(maxRows, ideal));
      const yc = rowCorridorY(k);
      routeK.set(id, k);
      push(vSegs, i, { id, slot: 0, key: (sy + yc) / 2 });
      push(vSegs, j - 1, { id, slot: 1, key: (yc + ty) / 2 });
      push(hSegs, k, { id, slot: 0, key: (gapCenterX(i) + gapCenterX(j - 1)) / 2 });
    }

    // Trilhas: segmentos do mesmo corredor lado a lado, centrados no corredor
    const spread = (segs: Seg[], step: number) => {
      segs.sort((a, b) => a.key - b.key);
      return segs.map((seg, idx) => ({ seg, off: (idx - (segs.length - 1) / 2) * step }));
    };
    const xsById = new Map<string, number[]>();
    for (const [g, segs] of vSegs) {
      const step = Math.min(8, 64 / segs.length);
      for (const { seg, off } of spread(segs, step)) {
        const xs = xsById.get(seg.id) ?? [];
        xs[seg.slot] = gapCenterX(g) + off;
        xsById.set(seg.id, xs);
      }
    }
    const ycById = new Map<string, number>();
    for (const [k, segs] of hSegs) {
      const step = Math.min(6, 24 / segs.length);
      for (const { seg, off } of spread(segs, step)) {
        ycById.set(seg.id, rowCorridorY(k) + off);
      }
    }
    // Portas de chegada: várias setas no mesmo adesivo encostam em pontos
    // distintos da borda esquerda, centralizados; quem vem de cima chega acima
    const incoming = new Map<string, Array<{ id: string; approachY: number }>>();
    for (const e of edgePairs) {
      const id = `${e.source}->${e.target}`;
      const approachY = ycById.get(id) ?? midY(e.source);
      if (!incoming.has(e.target)) incoming.set(e.target, []);
      incoming.get(e.target)!.push({ id, approachY });
    }
    const tyOffById = new Map<string, number>();
    for (const list of incoming.values()) {
      const n = list.length;
      const step = n > 1 ? Math.min(14, (NODE_H - 24) / (n - 1)) : 0;
      list.sort((a, b) => a.approachY - b.approachY);
      list.forEach(({ id }, idx) => tyOffById.set(id, (idx - (n - 1) / 2) * step));
    }

    const routes = new Map<string, EdgeRoute>();
    for (const [id, xs] of xsById) {
      const tyOff = tyOffById.get(id) ?? 0;
      routes.set(id, routeK.has(id) ? { xs, yc: ycById.get(id), tyOff } : { xs, tyOff });
    }

    const sources = new Set(edgePairs.map((e) => e.source));

    // Identidade estrutural do grafo (matriz + disciplinas): muda ao trocar de
    // matriz, mas não ao mudar status — é o que dispara o re-enquadramento
    const structureKey = `${flowchartData.curriculum?.id ?? ""}|${discs.map((d) => d.code).join(",")}`;

    return { discs, positions, edgePairs, prereqMap, columns, height, routes, sources, structureKey };
  }, [flowchartData]);

  // Cadeia ancestral do nó em hover: todos os pré-requisitos recursivos
  const chain = useMemo(() => {
    if (!hoveredCode) return null;
    const set = new Set([hoveredCode]);
    const stack = [hoveredCode];
    while (stack.length > 0) {
      const code = stack.pop()!;
      for (const p of layout.prereqMap.get(code) || []) {
        if (!set.has(p)) {
          set.add(p);
          stack.push(p);
        }
      }
    }
    return set;
  }, [hoveredCode, layout]);

  // Cache de nós completos por (código, status, dim, cadeia, x, y):
  // mantém a mesma referência de nó para nós inalterados, evitando que o
  // adoptUserNodes do @xyflow/react resete medição interna e handles.
  const nodeCache = useRef(new Map<string, DisciplineFlowNode>());

  const nodes = useMemo<DisciplineFlowNode[]>(
    () =>
      layout.discs.map((d) => {
        // Hover vence o esmaecimento de filtro: a cadeia acende inteira
        const dim = chain ? !chain.has(d.code) : !visibleCodes.has(d.code);
        const inChain = !!chain?.has(d.code);
        const pos = layout.positions.get(d.code) ?? { x: 0, y: 0 };
        const hasOutgoing = layout.sources.has(d.code);
        const key = `${d.code}|${d.status}|${dim}|${inChain}|${hasOutgoing}|${pos.x},${pos.y}`;
        let node = nodeCache.current.get(key);
        if (
          !node ||
          node.data.onToggle !== onToggle ||
          node.data.onSendToGrade !== onSendToGrade ||
          node.data.discipline !== d
        ) {
          node = {
            id: d.code,
            type: "discipline" as const,
            position: pos,
            width: NODE_W,
            height: NODE_H,
            initialWidth: NODE_W,
            initialHeight: NODE_H,
            measured: { width: NODE_W, height: NODE_H },
            style: { width: NODE_W, height: NODE_H, visibility: "visible" },
            data: { discipline: d, dim, inChain, hasOutgoing, onToggle, onSendToGrade },
            draggable: false,
          };
          nodeCache.current.set(key, node);
        }
        return node;
      }),
    [layout, chain, visibleCodes, onToggle, onSendToGrade],
  );

  const edgeCache = useRef(new Map<string, PenFlowEdge>());

  const edges = useMemo<PenFlowEdge[]>(() => {
    const discByCode = new Map(layout.discs.map((d) => [d.code, d]));
    return layout.edgePairs.map(({ source, target }) => {
        const dim = chain
          ? !(chain.has(source) && chain.has(target))
          : !visibleCodes.has(source) || !visibleCodes.has(target);
        const inChain = !!chain?.has(source) && !!chain?.has(target);
        const id = `${source}->${target}`;
        const route = layout.routes.get(id);
        // A rota entra na chave: trocar de matriz não reaproveita traçado antigo
        const routeSig = route ? `${route.xs.join(",")}/${route.yc ?? ""}/${route.tyOff ?? 0}` : "";
        const src = discByCode.get(source);
        const color = src ? stickerColor(src) : "var(--color-ink-edge)";
        const key = `${id}|${dim}|${inChain}|${routeSig}|${color}`;
        let edge = edgeCache.current.get(key);
        if (!edge) {
          edge = {
            id,
            source,
            target,
            type: "pen" as const,
            data: { dim, inChain, route, color },
          };
          edgeCache.current.set(key, edge);
        }
        return edge;
      });
  }, [layout, chain, visibleCodes]);

  if (nodes.length === 0) {
    return (
      <div className="p-8 text-center">
        <p className="text-xs font-bold text-neutral-600">
          Nenhuma disciplina obrigatória nesta matriz curricular.
        </p>
      </div>
    );
  }

  return (
    <DiagramErrorBoundary key={flowchartData.curriculum?.id ?? "map"}>
      <div
        ref={canvasRef}
        className="relative h-[560px] w-full bg-canvas"
        data-testid="flowchart-diagram"
      >
        <ReactFlowProvider>
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          nodesDraggable={false}
          nodesConnectable={false}
          elementsSelectable={false}
          edgesFocusable={false}
          zoomOnDoubleClick={false}
          minZoom={0.1}
          maxZoom={1.6}
          onlyRenderVisibleElements={true}
          fitView
          fitViewOptions={{ padding: 0.15, maxZoom: 1.1 }}
          deleteKeyCode={null}
          onMoveEnd={() => window.dispatchEvent(new Event(FLOWCHART_VIEWPORT_CHECK_EVENT))}
          onNodeMouseEnter={
            SUPPORTS_HOVER ? (_, node) => setHoveredCode(node.id) : undefined
          }
          onNodeMouseLeave={
            SUPPORTS_HOVER ? () => setHoveredCode(null) : undefined
          }
          className="w-full h-full"
        >
          {/* Papel quadriculado: grid de 32px que escala com o zoom */}
          <Background
            variant={BackgroundVariant.Lines}
            gap={32}
            lineWidth={1}
            color="var(--grid-line)"
          />
          <SemesterGuides columns={layout.columns} height={layout.height} />
          <CanvasControls />
          <AutoFit trigger={layout.structureKey} containerRef={canvasRef} />
          <FlowMinimap layout={layout} />
          </ReactFlow>
        </ReactFlowProvider>
      </div>
    </DiagramErrorBoundary>
  );
};
