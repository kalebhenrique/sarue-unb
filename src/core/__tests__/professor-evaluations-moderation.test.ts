import { describe, expect, it } from "vitest";
import {
  computeEvaluationModerationHash,
  partitionEvaluationsByModeration,
} from "../../scrapers/professor-evaluations-scraper";
import type { ProfessorEvaluation } from "../domain/entities/professor-evaluation";

function makeEvaluation(
  overrides: Partial<ProfessorEvaluation> = {},
): ProfessorEvaluation {
  return {
    id: "eval-0",
    timestamp: "01/03/2026 10:00:00",
    createdAtIso: "2026-03-01T10:00:00.000Z",
    campus: "Darcy Ribeiro",
    campusRaw: "Darcy Ribeiro",
    discipline: "CIC0004 - ALGORITMOS",
    disciplineRaw: "Algoritmos e Programação",
    modality: "Presencial",
    semester: "2025/2",
    department: "CIC",
    professor: "Maria Silva",
    professorRaw: "Maria  Silva",
    didaticaScore: 5,
    didaticaRaw: "5",
    difficulty: "Médio",
    workload: "Moderada",
    material: "Bom",
    recommendation: "sim",
    recommendationRaw: "Sim",
    feedback: "Ótima didática e provas coerentes.",
    evaluationMethods: "2 provas e listas",
    hasMonitor: "Sim",
    attendance: "Não cobra",
    attendanceStrictness: "tranquilo",
    outcome: "Aprovado",
    caresAboutStudents: "Sim",
    learnedContent: "Sim",
    ...overrides,
  };
}

describe("professor evaluations moderation", () => {
  it("computes a stable hash across row id changes, whitespace normalization, and SIGAA enrichment", () => {
    const base = makeEvaluation();
    const reorderedAndEnriched = makeEvaluation({
      id: "eval-42",
      professor: "MARIA APARECIDA SILVA",
      discipline: "CIC0004 - ALGORITMOS E PROGRAMAÇÃO DE COMPUTADORES",
      professorRaw: " Maria Silva ",
      feedback: "Ótima didática  e\nprovas coerentes.",
    });

    expect(computeEvaluationModerationHash(base)).toBe(
      computeEvaluationModerationHash(reorderedAndEnriched),
    );
    expect(computeEvaluationModerationHash(base)).toMatch(/^[0-9a-f]{16}$/);
  });

  it("changes the hash when reviewed content changes", () => {
    const base = makeEvaluation();
    const editedFeedback = makeEvaluation({
      feedback: "Didática ruim e provas fora do conteúdo.",
    });
    const editedMethods = makeEvaluation({
      evaluationMethods: "3 provas sem lista",
    });

    expect(computeEvaluationModerationHash(editedFeedback)).not.toBe(
      computeEvaluationModerationHash(base),
    );
    expect(computeEvaluationModerationHash(editedMethods)).not.toBe(
      computeEvaluationModerationHash(base),
    );
  });

  it("partitions evaluations into approved, blocked, pending, and preview", () => {
    const approvedEv = makeEvaluation({ id: "eval-1", feedback: "Aprovada" });
    const blockedEv = makeEvaluation({ id: "eval-2", feedback: "Bloqueada" });
    const pendingEv = makeEvaluation({ id: "eval-3", feedback: "Pendente" });

    const approvedHash = computeEvaluationModerationHash(approvedEv);
    const blockedHash = computeEvaluationModerationHash(blockedEv);
    const pendingHash = computeEvaluationModerationHash(pendingEv);

    const partition = partitionEvaluationsByModeration(
      [approvedEv, blockedEv, pendingEv],
      new Set([approvedHash]),
      new Set([blockedHash]),
    );

    expect(partition.approved).toEqual([approvedEv]);
    expect(partition.blocked).toEqual([blockedEv]);
    expect(partition.preview).toEqual([approvedEv, pendingEv]);
    expect(partition.pending).toHaveLength(1);
    expect(partition.pending[0]).toMatchObject({
      hash: pendingHash,
      professor: pendingEv.professor,
      discipline: pendingEv.discipline,
      feedback: pendingEv.feedback,
      evaluationMethods: pendingEv.evaluationMethods,
    });
  });
});
