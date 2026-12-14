import type {
  ProfessorEvaluation,
  ProfessorSigaaProfile,
} from "../entities/professor-evaluation";

export interface PreEnrichedEvaluationsBundle {
  version: number;
  generatedAt: string;
  evaluations: ProfessorEvaluation[];
  profilesBySiape: Record<string, ProfessorSigaaProfile>;
}

export interface IProfessorEvaluationRepository {
  getEvaluations(forceRefresh?: boolean): Promise<ProfessorEvaluation[]>;
  getPreEnrichedBundle?(
    forceRefresh?: boolean,
  ): Promise<PreEnrichedEvaluationsBundle | null>;
  getPersistedEnrichedEvaluations?(): Promise<ProfessorEvaluation[] | null>;
  savePersistedEnrichedEvaluations?(
    evaluations: ProfessorEvaluation[],
  ): Promise<void>;
  clearPersistedEvaluations?(): Promise<void>;
}
