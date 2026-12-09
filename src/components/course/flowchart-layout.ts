import type { FlowchartData, FlowchartDiscipline } from "@/core";

export type DisciplineStatus = "completed" | "in_progress" | "available" | "locked";

export type Pt = { x: number; y: number };

/** Rota ortogonal pelos corredores: x das trilhas verticais e y do corredor horizontal. */
export type EdgeRoute = { xs: number[]; yc?: number; tyOff?: number };

export interface SemesterColumn {
  level: number;
  label: string;
  x: number;
  /** Disciplinas concluídas / total da coluna (progresso do curso, ignora filtros) */
  done: number;
  total: number;
  /** Soma da carga horária das disciplinas da coluna */
  hours: number;
}

export interface FlowchartLayout {
  discs: FlowchartDiscipline[];
  positions: Map<string, Pt>;
  edgePairs: Array<{ source: string; target: string }>;
  prereqMap: Map<string, Set<string>>;
  columns: SemesterColumn[];
  width: number;
  height: number;
  routes: Map<string, EdgeRoute>;
  sources: Set<string>;
}

export const NODE_W = 212;
export const NODE_H = 78;

// Layout por semestre: uma coluna por nível, rótulo fixo no topo e divisória
// tracejada no meio do vão entre colunas (por onde passam as arestas).
export const COL_GAP = 96;
export const ROW_GAP = 40;
export const HEADER_H = 64;
export const PAD_X = 24;
export const PAD_BOTTOM = 24;
export const ROW_PITCH = NODE_H + ROW_GAP;
export const COL_PITCH = NODE_W + COL_GAP;

/** Centro do vão vertical g (entre a coluna g e g+1; g = -1 é à esquerda da coluna 0). */
const gapCenterX = (g: number) => PAD_X + g * COL_PITCH + NODE_W + COL_GAP / 2;
/** Centro do corredor horizontal k (acima da linha k; k = maxRows é abaixo da última). */
const rowCorridorY = (k: number) => HEADER_H + k * ROW_PITCH - ROW_GAP / 2;
/** Coluna das optativas fora da grade (level <= 0): sempre a última. */
const OPT_LEVEL = Number.MAX_SAFE_INTEGER;

/**
 * Cor do adesivo como variável CSS (segue o tema), para pintar as arestas que
 * saem dele. Alterna entre 2 tons por família de status para distinguir linhas vizinhas.
 */
export function stickerColor(d: FlowchartDiscipline, variant: 0 | 1 = 0): string {
  const status = d.status as DisciplineStatus;
  if (d.nature === "Optativa") {
    if (status === "available") {
      return variant === 0 ? "var(--color-neo-purple)" : "var(--color-ink-disc-purple)";
    }
    if (status === "locked" || status === "completed") {
      return variant === 0 ? "var(--color-pastel-purple)" : "var(--color-ink-disc-purple)";
    }
  }
  switch (status) {
    case "completed":
      return variant === 0 ? "var(--color-neo-green)" : "var(--color-ink-disc-green)";
    case "in_progress":
      return variant === 0 ? "var(--color-neo-blue)" : "var(--color-ink-disc-sky)";
    case "available":
      return variant === 0 ? "var(--color-neo-yellow)" : "var(--color-ink-disc-yellow)";
    default:
      return variant === 0 ? "var(--color-neutral-400)" : "var(--color-neutral-600)";
  }
}

const SEMESTER_STICKER_CSS = [
  "var(--color-neo-yellow)",
  "var(--color-neo-blue)",
  "var(--color-neo-purple)",
  "#fb923c",
  "var(--color-neo-coral)",
  "var(--color-neo-green)",
] as const;

const SEMESTER_STICKER_ALT_CSS = [
  "var(--color-ink-disc-yellow)",
  "var(--color-ink-disc-sky)",
  "var(--color-ink-disc-purple)",
  "var(--color-ink-disc-orange)",
  "var(--color-neo-coral)",
  "var(--color-ink-disc-green)",
] as const;

export function getSemesterColorIndex(level: number): number {
  if (level <= 0 || level === OPT_LEVEL) return 2;
  return (level - 1) % SEMESTER_STICKER_CSS.length;
}

export function genericStickerColor(d: FlowchartDiscipline, variant: 0 | 1 = 0): string {
  const idx = getSemesterColorIndex(d.level);
  if (variant === 1) {
    return SEMESTER_STICKER_ALT_CSS[idx] ?? "var(--color-neo-yellow)";
  }
  return SEMESTER_STICKER_CSS[idx] ?? "var(--color-neo-yellow)";
}

function cleanOrthoPoints(raw: Pt[]): Pt[] {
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
  return pts;
}

/**
 * Polilinha ortogonal com cantos arredondados (raio limitado à metade do menor
 * segmento adjacente), mesma linguagem do smooth-step de raio 12.
 */
export function roundedOrthoPath(raw: Pt[], r = 12): string {
  const pts = cleanOrthoPoints(raw);
  if (pts.length < 2) return "";
  let d = `M ${pts[0].x} ${pts[0].y}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const prev = pts[i - 1];
    const cur = pts[i];
    const next = pts[i + 1];
    const lenIn = Math.hypot(cur.x - prev.x, cur.y - prev.y);
    const lenOut = Math.hypot(next.x - cur.x, next.y - cur.y);
    if (lenIn < 1e-6 || lenOut < 1e-6) continue;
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

export interface OrthoEdgeInput {
  id: string;
  source: string;
  pts: Pt[];
}

/**
 * Constrói caminhos SVG ortogonais com cantos arredondados e arcos de salto
 * (semicírculos para cima) nos cruzamentos de segmentos horizontais sobre verticais.
 */
export function buildOrthoPathsWithCrossings(
  edges: OrthoEdgeInput[],
  r = 10,
  jumpR = 5,
): Map<string, string> {
  const cleaned = edges.map((e) => ({
    id: e.id,
    source: e.source,
    pts: cleanOrthoPoints(e.pts),
  }));

  const verticals: { source: string; x: number; yMin: number; yMax: number }[] = [];
  for (const edge of cleaned) {
    for (let i = 0; i < edge.pts.length - 1; i++) {
      const a = edge.pts[i];
      const b = edge.pts[i + 1];
      if (Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) > 2) {
        verticals.push({
          source: edge.source,
          x: (a.x + b.x) / 2,
          yMin: Math.min(a.y, b.y),
          yMax: Math.max(a.y, b.y),
        });
      }
    }
  }

  const result = new Map<string, string>();

  for (const edge of cleaned) {
    const pts = edge.pts;
    if (pts.length < 2) {
      result.set(edge.id, "");
      continue;
    }

    const cornerRadii: number[] = new Array(pts.length).fill(0);
    for (let i = 1; i < pts.length - 1; i++) {
      const lenIn = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
      const lenOut = Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y);
      if (lenIn >= 1e-6 && lenOut >= 1e-6) {
        cornerRadii[i] = Math.min(r, lenIn / 2, lenOut / 2);
      }
    }

    let d = `M ${pts[0].x} ${pts[0].y}`;

    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      if (len < 1e-6) continue;

      const startTrim = i === 0 ? 0 : cornerRadii[i];
      const endTrim = i + 1 === pts.length - 1 ? 0 : cornerRadii[i + 1];
      const ux = (b.x - a.x) / len;
      const uy = (b.y - a.y) / len;
      const segStartX = a.x + ux * startTrim;
      const segStartY = a.y + uy * startTrim;
      const segEndX = b.x - ux * endTrim;
      const segEndY = b.y - uy * endTrim;

      const isHorizontal = Math.abs(a.y - b.y) < 0.5 && Math.abs(segEndX - segStartX) > jumpR * 2;
      if (isHorizontal) {
        const y = (a.y + b.y) / 2;
        const dir = segEndX > segStartX ? 1 : -1;
        const minX = Math.min(segStartX, segEndX);
        const maxX = Math.max(segStartX, segEndX);

        const rawXs: number[] = [];
        for (const v of verticals) {
          if (v.source === edge.source) continue;
          if (v.yMin + 2 < y && y < v.yMax - 2 && v.x > minX + 2 && v.x < maxX - 2) {
            rawXs.push(v.x);
          }
        }

        if (rawXs.length > 0) {
          rawXs.sort((x1, x2) => (dir > 0 ? x1 - x2 : x2 - x1));
          // Deduplica cruzamentos muito próximos para evitar arcos sobrepostos
          const dedupXs: number[] = [];
          for (const vx of rawXs) {
            const prev = dedupXs[dedupXs.length - 1];
            if (prev === undefined || Math.abs(vx - prev) >= jumpR * 2 + 1) {
              dedupXs.push(vx);
            }
          }

          const sweep = dir > 0 ? 1 : 0;
          let cursorX = segStartX;
          for (let k = 0; k < dedupXs.length; k++) {
            const vx = dedupXs[k];
            const distStart = Math.abs(vx - cursorX);
            const distEnd = Math.abs(segEndX - vx);
            const distNext =
              k + 1 < dedupXs.length ? Math.abs(dedupXs[k + 1] - vx) / 2 : Infinity;
            const hr = Math.min(jumpR, distStart - 1, distEnd - 1, distNext - 0.5);
            if (hr < 2) continue;

            const enterX = vx - dir * hr;
            const exitX = vx + dir * hr;
            d += ` L ${enterX} ${y} A ${hr} ${hr} 0 0 ${sweep} ${exitX} ${y}`;
            cursorX = exitX;
          }
        }
      }

      d += ` L ${segEndX} ${segEndY}`;

      if (i + 1 < pts.length - 1 && cornerRadii[i + 1] > 0) {
        const next = pts[i + 2];
        const nextLen = Math.hypot(next.x - b.x, next.y - b.y);
        if (nextLen >= 1e-6) {
          const outX = b.x + ((next.x - b.x) / nextLen) * cornerRadii[i + 1];
          const outY = b.y + ((next.y - b.y) / nextLen) * cornerRadii[i + 1];
          d += ` Q ${b.x} ${b.y} ${outX} ${outY}`;
        }
      }
    }

    result.set(edge.id, d);
  }

  return result;
}

/**
 * Calcula posições em colunas por semestre, ordem por baricentro dos
 * pré-requisitos e rotas ortogonais pelos corredores entre colunas e linhas.
 */
export function computeFlowchartLayout(flowchartData: FlowchartData): FlowchartLayout {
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

  const positions = new Map<string, Pt>();
  const rowOf = new Map<string, number>();
  const columns: SemesterColumn[] = [];
  let maxRows = 0;

  levels.forEach((lv, colIndex) => {
    const x = PAD_X + colIndex * COL_PITCH;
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

  const width =
    columns.length > 0 ? PAD_X * 2 + columns.length * COL_PITCH - COL_GAP : 0;
  const height =
    HEADER_H + Math.max(0, maxRows * ROW_PITCH - ROW_GAP) + PAD_BOTTOM;

  // Roteamento por corredores: cada aresta sai pelo vão à direita da origem e
  // entra pelo vão à esquerda do destino; se não forem o mesmo vão, atravessa
  // as colunas do meio pelo corredor horizontal entre linhas de adesivos.
  const colOf = new Map<string, number>();
  levels.forEach((lv, ci) => {
    for (const d of byLevel.get(lv)!) colOf.set(d.code, ci);
  });
  const midY = (code: string) => positions.get(code)!.y + NODE_H / 2;

  type Seg = { id: string; slot: number; key: number };
  const vSegs = new Map<number, Seg[]>();
  const hSegs = new Map<number, Seg[]>();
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

  return { discs, positions, edgePairs, prereqMap, columns, width, height, routes, sources };
}
