import type {
  FlowchartData,
  FlowchartDiscipline,
  FlowchartElectiveGroup,
} from "@/core";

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

export interface CorequisiteGroup {
  id: string;
  level: number;
  codes: string[];
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ElectiveGroupNodeLayout {
  group: FlowchartElectiveGroup;
  groupIndex: number;
  pos: Pt;
}

export interface FlowchartLayout {
  discs: FlowchartDiscipline[];
  positions: Map<string, Pt>;
  edgePairs: Array<{ source: string; target: string }>;
  prereqMap: Map<string, Set<string>>;
  coreqMap: Map<string, Set<string>>;
  corequisiteGroups: CorequisiteGroup[];
  electiveGroupNodes: ElectiveGroupNodeLayout[];
  columns: SemesterColumn[];
  width: number;
  height: number;
  routes: Map<string, EdgeRoute>;
  sources: Set<string>;
}

export const NODE_W = 212;
export const NODE_H = 78;
export const COREQ_GROUP_PAD = 11;

// Layout por semestre: uma coluna por nível, rótulo fixo no topo e divisória
// tracejada no meio do vão entre colunas (por onde passam as arestas).
export const COL_GAP = 96;
export const ROW_GAP = 52;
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
const ELECTIVE_GROUPS_LEVEL = -999;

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

  // Mapa não-direcionado de co-requisitos dentro da grade atual
  // (no SIGAA frequentemente apenas o laboratório declara a teoria como co-requisito)
  const coreqMap = new Map<string, Set<string>>();
  const directCoreqCount = new Map<string, number>();
  for (const d of discs) {
    let count = 0;
    for (const c of d.corequisites ?? []) {
      if (c === d.code || !codes.has(c)) continue;
      count++;
      if (!coreqMap.has(d.code)) coreqMap.set(d.code, new Set());
      if (!coreqMap.has(c)) coreqMap.set(c, new Set());
      coreqMap.get(d.code)!.add(c);
      coreqMap.get(c)!.add(d.code);
    }
    directCoreqCount.set(d.code, count);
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
  const corequisiteGroups: CorequisiteGroup[] = [];
  const internalGroupCorridors = new Map<number, Set<number>>();
  let maxRows = 0;

  levels.forEach((lv, colIndex) => {
    const x = PAD_X + colIndex * COL_PITCH;
    const colDiscs = byLevel.get(lv)!;
    const colByCode = new Map(colDiscs.map((d) => [d.code, d]));

    // Componentes conexas de co-requisitos na mesma coluna movem-se como bloco único
    const visited = new Set<string>();
    const units: FlowchartDiscipline[][] = [];
    for (const d of colDiscs) {
      if (visited.has(d.code)) continue;
      const comp: FlowchartDiscipline[] = [];
      const stack = [d.code];
      visited.add(d.code);
      while (stack.length > 0) {
        const cur = stack.pop()!;
        const disc = colByCode.get(cur);
        if (disc) comp.push(disc);
        for (const neighbor of coreqMap.get(cur) ?? []) {
          if (colByCode.has(neighbor) && !visited.has(neighbor)) {
            visited.add(neighbor);
            stack.push(neighbor);
          }
        }
      }
      // Dentro do bloco, a disciplina base (ex.: teoria, menos co-requisitos declarados) vem primeiro
      comp.sort((a, b) => {
        const dc = (directCoreqCount.get(a.code) ?? 0) - (directCoreqCount.get(b.code) ?? 0);
        if (dc !== 0) return dc;
        const aOpt = a.nature === "Obrigatória" ? 0 : 1;
        const bOpt = b.nature === "Obrigatória" ? 0 : 1;
        if (aOpt !== bOpt) return aOpt - bOpt;
        return a.code.localeCompare(b.code);
      });
      units.push(comp);
    }

    // Baricentro das linhas dos pré-requisitos já posicionados (colunas à esquerda);
    // sem nenhum, a unidade vai para o fim da coluna
    const unitBarycenter = (unit: FlowchartDiscipline[]) => {
      const rows: number[] = [];
      for (const d of unit) {
        for (const p of prereqMap.get(d.code) ?? []) {
          const r = rowOf.get(p);
          if (r !== undefined) rows.push(r);
        }
      }
      return rows.length > 0 ? rows.reduce((s, r) => s + r, 0) / rows.length : Infinity;
    };

    const orderedUnits = units
      .map((unit) => ({
        unit,
        b: unitBarycenter(unit),
        opt: unit.some((d) => d.nature === "Obrigatória") ? 0 : 1,
        leadCode: unit[0].code,
      }))
      .sort((a, b) => {
        if (a.b !== b.b) return a.b - b.b;
        if (a.opt !== b.opt) return a.opt - b.opt;
        return a.leadCode.localeCompare(b.leadCode);
      });

    const ordered: FlowchartDiscipline[] = [];
    for (const { unit } of orderedUnits) {
      const firstRow = ordered.length;
      for (const d of unit) {
        const row = ordered.length;
        positions.set(d.code, { x, y: HEADER_H + row * ROW_PITCH });
        rowOf.set(d.code, row);
        ordered.push(d);
      }
      if (unit.length > 1) {
        const lastRow = ordered.length - 1;
        corequisiteGroups.push({
          id: unit.map((d) => d.code).join("+"),
          level: lv,
          codes: unit.map((d) => d.code),
          x: x - COREQ_GROUP_PAD,
          y: HEADER_H + firstRow * ROW_PITCH - COREQ_GROUP_PAD,
          width: NODE_W + COREQ_GROUP_PAD * 2,
          height: (lastRow - firstRow) * ROW_PITCH + NODE_H + COREQ_GROUP_PAD * 2,
        });
        if (!internalGroupCorridors.has(colIndex)) {
          internalGroupCorridors.set(colIndex, new Set());
        }
        const blocked = internalGroupCorridors.get(colIndex)!;
        for (let r = firstRow + 1; r <= lastRow; r++) {
          blocked.add(r);
        }
      }
    }

    maxRows = Math.max(maxRows, ordered.length);
    columns.push({
      done: ordered.filter((d) => d.status === "completed").length,
      total: ordered.length,
      hours: ordered.reduce((sum, d) => sum + d.workloadHours, 0),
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
    const ideal = Math.max(
      0,
      Math.min(maxRows, Math.round(((sy + ty) / 2 - HEADER_H + ROW_GAP / 2) / ROW_PITCH)),
    );
    const minCol = Math.min(i, j - 1) + 1;
    const maxCol = Math.max(i, j - 1);
    const isBlockedCorridor = (cand: number) => {
      for (let col = minCol; col <= maxCol; col++) {
        if (internalGroupCorridors.get(col)?.has(cand)) return true;
      }
      return false;
    };
    let k = ideal;
    if (isBlockedCorridor(ideal)) {
      for (let delta = 1; delta <= maxRows; delta++) {
        if (ideal - delta >= 0 && !isBlockedCorridor(ideal - delta)) {
          k = ideal - delta;
          break;
        }
        if (ideal + delta <= maxRows && !isBlockedCorridor(ideal + delta)) {
          k = ideal + delta;
          break;
        }
      }
    }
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

  const electiveGroupNodes: ElectiveGroupNodeLayout[] = [];
  let finalWidth = width;
  let finalHeight = height;

  const mapGroups = (flowchartData.electiveGroups || [])
    .map((group, groupIndex) => ({ group, groupIndex }))
    .filter(({ group }) => group.disciplines.length > 0);

  if (mapGroups.length > 0) {
    const colX = PAD_X + columns.length * COL_PITCH;
    columns.push({
      level: ELECTIVE_GROUPS_LEVEL,
      label: "Cadeias Seletivas",
      x: colX,
      done: mapGroups.filter(({ group }) => group.isCompleted).length,
      total: mapGroups.length,
      hours: mapGroups.reduce((acc, { group }) => acc + group.minHours, 0),
    });

    mapGroups.forEach(({ group, groupIndex }, rowIdx) => {
      electiveGroupNodes.push({
        group,
        groupIndex,
        pos: { x: colX, y: HEADER_H + rowIdx * ROW_PITCH },
      });
    });

    finalWidth = Math.max(finalWidth, colX + NODE_W + PAD_X);
    finalHeight = Math.max(
      finalHeight,
      HEADER_H + mapGroups.length * ROW_PITCH - ROW_GAP + PAD_BOTTOM,
    );
  }

  return {
    discs,
    positions,
    edgePairs,
    prereqMap,
    coreqMap,
    corequisiteGroups,
    electiveGroupNodes,
    columns,
    width: finalWidth,
    height: finalHeight,
    routes,
    sources,
  };
}
