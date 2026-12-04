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
 * saem dele. Espelha o fundo escolhido no DisciplineNode (status + optativa).
 */
export function stickerColor(d: FlowchartDiscipline): string {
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

/**
 * Polilinha ortogonal com cantos arredondados (raio limitado à metade do menor
 * segmento adjacente), mesma linguagem do smooth-step de raio 12.
 */
export function roundedOrthoPath(raw: Pt[], r = 12): string {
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
