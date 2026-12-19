import type {
  DisciplineSummary,
  ProfessorEvaluation,
  ProfessorEvaluationFilters,
  ProfessorSigaaProfile,
  ProfessorSummary,
} from "../entities/professor-evaluation";

export interface PreEnrichedEvaluationsBundle {
  version: number;
  generatedAt: string;
  evaluations: ProfessorEvaluation[];
  profilesBySiape: Record<string, ProfessorSigaaProfile>;
}

export interface ProfessorEvaluationsQueryResult {
  summaries: ProfessorSummary[];
  disciplineSummaries: DisciplineSummary[];
  unfilteredSummaries?: ProfessorSummary[];
  unfilteredDisciplineSummaries?: DisciplineSummary[];
}

export interface IProfessorEvaluationRepository {
  getEvaluations(forceRefresh?: boolean): Promise<ProfessorEvaluation[]>;
  getPreEnrichedBundle?(
    forceRefresh?: boolean,
  ): Promise<PreEnrichedEvaluationsBundle | null>;
  /** Consulta filtrada/agregada diretamente no backend nativo (Rust), evitando trafegar 2.2 MB no IPC. */
  querySummaries?(
    filters?: ProfessorEvaluationFilters,
    options?: { forceRefresh?: boolean; includeUnfiltered?: boolean },
  ): Promise<ProfessorEvaluationsQueryResult | null>;
  getPersistedEnrichedEvaluations?(): Promise<ProfessorEvaluation[] | null>;
  savePersistedEnrichedEvaluations?(
    evaluations: ProfessorEvaluation[],
  ): Promise<void>;
  clearPersistedEvaluations?(): Promise<void>;
}
