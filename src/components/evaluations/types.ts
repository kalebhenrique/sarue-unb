import {
  CONSENSUS_SEAL_MIN_EVALUATIONS,
  type CampusName,
  type ProfessorEvaluation,
  type ProfessorSigaaProfile,
} from "@/core";

export type EvaluationViewMode = "professors" | "disciplines";

export const FILTER_BY_COURSE_STORAGE_KEY = "unb_evaluations_filter_by_course";

export const PAGE_SIZE = 20;

export const DIFFICULTY_FILTER_OPTIONS: { value: string; label: string }[] = [
  { value: "all", label: "Todas as dificuldades" },
  { value: "muito_facil", label: "Muito fácil" },
  { value: "facil", label: "Fácil" },
  { value: "medio", label: "Médio" },
  { value: "dificil", label: "Difícil" },
  { value: "muito_dificil", label: "Muito difícil" },
  { value: "nivel_god", label: "Nível God" },
];

export const SORT_OPTIONS: { value: string; label: string }[] = [
  { value: "recommendation_desc", label: "Mais recomendados" },
  { value: "rating_desc", label: "Maior didática (10 → 0)" },
  { value: "rating_asc", label: "Menor didática (0 → 10)" },
  { value: "reviews_desc", label: "Mais avaliados" },
];

export const CAMPUS_FILTER_OPTIONS: { value: string; label: string }[] = [
  { value: "all", label: "Todos os campi" },
  { value: "Darcy Ribeiro", label: "Darcy Ribeiro" },
  { value: "Ceilândia", label: "Ceilândia" },
  { value: "Gama", label: "Gama" },
  { value: "Planaltina", label: "Planaltina" },
];

/** Selo exige muitas avaliações E consenso confirmado entre os relatos. */
export function hasConsensusSeal(summary: {
  hasConsistentLevels?: boolean;
  evaluationsCount: number;
}): boolean {
  return (
    Boolean(summary.hasConsistentLevels) &&
    summary.evaluationsCount >= CONSENSUS_SEAL_MIN_EVALUATIONS
  );
}

export interface DrillDownSummary {
  photoUrl?: string;
  siape?: string;
  isSigaaVerified?: boolean;
  sigaaProfile?: ProfessorSigaaProfile;
  campuses: CampusName[];
  departments: string[];
  disciplines?: string[];
  evaluationsCount: number;
  hasConsistentLevels?: boolean;
  averageDidatica: number | null;
  recommendationRate: number;
  recommendYesCount: number;
  recommendDependeCount: number;
  recommendNoCount: number;
  evaluations: ProfessorEvaluation[];
}
