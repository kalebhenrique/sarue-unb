import { describe, expect, it } from "vitest";
import type { FlowchartData, FlowchartDiscipline } from "@/core";
import {
  COL_PITCH,
  COREQ_GROUP_PAD,
  HEADER_H,
  NODE_H,
  NODE_W,
  PAD_X,
  ROW_GAP,
  ROW_PITCH,
  computeFlowchartLayout,
  roundedOrthoPath,
  stickerColor,
} from "../my-course/flowchart-layout";

function makeDisc(overrides: Partial<FlowchartDiscipline> = {}): FlowchartDiscipline {
  return {
    code: "CIC0004",
    name: "Algoritmos e Programação de Computadores",
    workloadHours: 90,
    level: 1,
    nature: "Obrigatória",
    status: "available",
    prerequisites: [],
    missingPrerequisites: [],
    equivalences: [],
    unlockedDisciplines: [],
    ...overrides,
  };
}

function makeFlowchartData(disciplines: FlowchartDiscipline[]): FlowchartData {
  const byLevel = new Map<number, FlowchartDiscipline[]>();
  for (const d of disciplines) {
    if (!byLevel.has(d.level)) byLevel.set(d.level, []);
    byLevel.get(d.level)!.push(d);
  }
  return {
    profile: {
      completedDisciplines: [],
      inProgressDisciplines: [],
      electives: [],
    } as unknown as FlowchartData["profile"],
    curriculum: {
      id: "curr-1",
      courseCode: "1",
      courseName: "Ciência da Computação",
      disciplines: [],
    } as unknown as FlowchartData["curriculum"],
    semesters: Array.from(byLevel.entries()).map(([level, discs]) => ({
      level,
      totalHours: discs.reduce((s, d) => s + d.workloadHours, 0),
      disciplines: discs,
    })),
    metrics: {} as FlowchartData["metrics"],
    electiveCompletedDisciplines: [],
  };
}

describe("computeFlowchartLayout", () => {
  it("groups disciplines into semester columns and places optativas (level <= 0) last", () => {
    const data = makeFlowchartData([
      makeDisc({ code: "OPT01", level: 0, nature: "Optativa", status: "available" }),
      makeDisc({ code: "MAT01", level: 1, status: "completed", workloadHours: 90 }),
      makeDisc({ code: "CIC02", level: 2, status: "locked", workloadHours: 60, prerequisites: ["MAT01"] }),
    ]);

    const layout = computeFlowchartLayout(data);

    expect(layout.columns.map((c) => c.label)).toEqual([
      "1º semestre",
      "2º semestre",
      "Optativas",
    ]);
    expect(layout.columns[0]).toMatchObject({ done: 1, total: 1, hours: 90, x: PAD_X });
    expect(layout.columns[1]).toMatchObject({ done: 0, total: 1, hours: 60, x: PAD_X + COL_PITCH });
    expect(layout.columns[2]).toMatchObject({ done: 0, total: 1, x: PAD_X + 2 * COL_PITCH });
    expect(layout.sources.has("MAT01")).toBe(true);
    expect(layout.sources.has("CIC02")).toBe(false);
  });

  it("orders disciplines in later columns by barycenter of their prerequisites", () => {
    const data = makeFlowchartData([
      makeDisc({ code: "A1", level: 1 }),
      makeDisc({ code: "B1", level: 1 }),
      // B2 depends on B1 (row 1), A2 depends on A1 (row 0)
      makeDisc({ code: "B2", level: 2, prerequisites: ["B1"] }),
      makeDisc({ code: "A2", level: 2, prerequisites: ["A1"] }),
    ]);

    const layout = computeFlowchartLayout(data);

    expect(layout.positions.get("A2")!.y).toBe(HEADER_H);
    expect(layout.positions.get("B2")!.y).toBe(HEADER_H + ROW_PITCH);
  });

  it("routes multi-column edges through horizontal corridors and spreads multiple incoming pins", () => {
    const data = makeFlowchartData([
      makeDisc({ code: "A1", level: 1 }),
      makeDisc({ code: "A2", level: 2 }),
      makeDisc({ code: "A3", level: 3, prerequisites: ["A1", "A2"] }),
    ]);

    const layout = computeFlowchartLayout(data);
    const skipRoute = layout.routes.get("A1->A3");
    const directRoute = layout.routes.get("A2->A3");

    expect(skipRoute?.xs).toHaveLength(2);
    expect(skipRoute?.yc).toBeTypeOf("number");
    expect(directRoute?.xs).toHaveLength(1);
    expect(directRoute?.yc).toBeUndefined();
    expect(skipRoute?.tyOff).not.toBe(directRoute?.tyOff);
  });

  it("deduplicates duplicate discipline codes without throwing", () => {
    const data = makeFlowchartData([
      makeDisc({ code: "DUP1", level: 1, name: "First" }),
      makeDisc({ code: "DUP1", level: 1, name: "Duplicate" }),
    ]);

    const layout = computeFlowchartLayout(data);
    expect(layout.discs).toHaveLength(1);
    expect(layout.discs[0].name).toBe("First");
  });

  it("groups same-semester corequisites adjacently with base discipline on top", () => {
    const data = makeFlowchartData([
      makeDisc({ code: "ENE0039", level: 3, name: "Sistemas Digitais" }),
      // Disciplina intermediária alfabeticamente entre ENE0039 e ENE0040
      makeDisc({ code: "ENE0039B", level: 3, name: "Outra Disciplina" }),
      makeDisc({
        code: "ENE0040",
        level: 3,
        name: "Lab. Sistemas Digitais",
        corequisites: ["ENE0039"],
      }),
    ]);

    const layout = computeFlowchartLayout(data);

    expect(layout.corequisiteGroups).toHaveLength(1);
    const group = layout.corequisiteGroups[0];
    expect(group.codes).toEqual(["ENE0039", "ENE0040"]);
    expect(group.width).toBe(NODE_W + COREQ_GROUP_PAD * 2);
    expect(group.height).toBe(ROW_PITCH + NODE_H + COREQ_GROUP_PAD * 2);

    // ENE0039 (teoria) acima e ENE0040 (lab) imediatamente abaixo
    const yTheory = layout.positions.get("ENE0039")!.y;
    const yLab = layout.positions.get("ENE0040")!.y;
    expect(yLab - yTheory).toBe(ROW_PITCH);
    expect(layout.coreqMap.get("ENE0039")?.has("ENE0040")).toBe(true);
    expect(layout.coreqMap.get("ENE0040")?.has("ENE0039")).toBe(true);
  });

  it("avoids routing multi-column horizontal edges through internal corequisite group gaps", () => {
    const data = makeFlowchartData([
      makeDisc({ code: "S1A", level: 1 }),
      makeDisc({ code: "S1B", level: 1 }),
      // Coluna 2 tem um par de co-requisitos nas linhas 0 e 1 (corredor interno k=1)
      makeDisc({ code: "S2A", level: 2, prerequisites: ["S1A"] }),
      makeDisc({ code: "S2B", level: 2, prerequisites: ["S1A"], corequisites: ["S2A"] }),
      // Aresta de S1A (row 0) para S3B (row 1) normalmente escolheria o corredor k=1
      makeDisc({ code: "S3A", level: 3, prerequisites: ["S2A"] }),
      makeDisc({ code: "S3B", level: 3, prerequisites: ["S1B"] }),
    ]);

    const layout = computeFlowchartLayout(data);
    const internalCorridorY = HEADER_H + ROW_PITCH - ROW_GAP / 2;
    const skipRoute = layout.routes.get("S1B->S3B");

    expect(layout.corequisiteGroups).toHaveLength(1);
    expect(skipRoute?.yc).toBeDefined();
    expect(Math.abs(skipRoute!.yc! - internalCorridorY)).toBeGreaterThan(ROW_GAP / 2);
  });

  it("does not create a column group for cross-semester corequisites but keeps coreqMap", () => {
    const data = makeFlowchartData([
      makeDisc({ code: "A1", level: 1 }),
      makeDisc({ code: "B2", level: 2, corequisites: ["A1"] }),
    ]);

    const layout = computeFlowchartLayout(data);
    expect(layout.corequisiteGroups).toHaveLength(0);
    expect(layout.coreqMap.get("B2")?.has("A1")).toBe(true);
    expect(layout.coreqMap.get("A1")?.has("B2")).toBe(true);
  });
});

describe("roundedOrthoPath", () => {
  it("builds a valid SVG path and collapses collinear/duplicate points", () => {
    const d = roundedOrthoPath([
      { x: 0, y: 50 },
      { x: 40, y: 50 },
      { x: 80, y: 50 },
      { x: 80, y: 120 },
      { x: 120, y: 120 },
    ]);

    expect(d).toContain("M 0 50");
    expect(d).toContain("Q 80 50");
    expect(d).toContain("L 120 120");
    expect(d).not.toContain("NaN");
  });

  it("never produces NaN on backtracking points", () => {
    const d = roundedOrthoPath([
      { x: 10, y: 10 },
      { x: 10, y: 50 },
      { x: 10, y: 10 },
      { x: 50, y: 10 },
    ]);
    expect(d).not.toContain("NaN");
  });
});

describe("stickerColor", () => {
  it("uses optativa colors for available, locked, and completed optativas", () => {
    expect(stickerColor(makeDisc({ nature: "Optativa", status: "available" }))).toBe(
      "var(--color-neo-purple)",
    );
    expect(stickerColor(makeDisc({ nature: "Optativa", status: "locked" }))).toBe(
      "var(--color-pastel-purple)",
    );
    expect(stickerColor(makeDisc({ nature: "Optativa", status: "completed" }))).toBe(
      "var(--color-pastel-purple)",
    );
    expect(stickerColor(makeDisc({ nature: "Optativa", status: "in_progress" }))).toBe(
      "var(--color-neo-blue)",
    );
  });
});
