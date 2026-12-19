import type {
  AttendanceStrictness,
  CampusName,
  DifficultyLevel,
  DisciplineSummary,
  ProfessorEvaluation,
  ProfessorEvaluationFilters,
  ProfessorSigaaProfile,
  ProfessorSummary,
  RecommendationType,
  WorkloadLevel,
} from '../domain/entities/professor-evaluation';
import { parseProfessorEvaluationsCsv } from '../domain/entities/professor-evaluation';
import type {
  IProfessorEvaluationRepository,
  PreEnrichedEvaluationsBundle,
  ProfessorEvaluationsQueryResult,
} from '../domain/interfaces/professor-evaluation-repo.interface';
import type {
  DisciplineSummaryDto_Serialize,
  ProfessorEvaluationDto_Serialize,
  ProfessorSigaaProfileDto_Serialize,
  ProfessorSummaryDto_Serialize,
} from './bindings';
import { InMemoryProfessorEvaluationRepository } from './in-memory-professor-evaluation.repo';
import { getDatabase } from './sqlite-feed.repo';

function mapEvaluationDto(dto: ProfessorEvaluationDto_Serialize): ProfessorEvaluation {
  return {
    id: dto.id,
    timestamp: dto.timestamp,
    createdAtIso: dto.createdAtIso,
    campus: dto.campus as CampusName,
    campusRaw: dto.campusRaw,
    discipline: dto.discipline,
    disciplineRaw: dto.disciplineRaw ?? undefined,
    disciplineCode: dto.disciplineCode ?? undefined,
    modality: dto.modality,
    semester: dto.semester,
    department: dto.department,
    professor: dto.professor,
    professorRaw: dto.professorRaw ?? undefined,
    siape: dto.siape ?? undefined,
    photoUrl: dto.photoUrl ?? undefined,
    isSigaaVerified: dto.isSigaaVerified ?? undefined,
    didaticaScore: dto.didaticaScore,
    didaticaRaw: dto.didaticaRaw,
    difficulty: dto.difficulty,
    difficultyLevel: (dto.difficultyLevel ?? undefined) as DifficultyLevel | undefined,
    workload: dto.workload,
    workloadLevel: (dto.workloadLevel ?? undefined) as WorkloadLevel | undefined,
    material: dto.material,
    recommendation: dto.recommendation as RecommendationType,
    recommendationRaw: dto.recommendationRaw,
    feedback: dto.feedback,
    evaluationMethods: dto.evaluationMethods,
    hasMonitor: dto.hasMonitor,
    attendance: dto.attendance,
    attendanceStrictness: dto.attendanceStrictness as AttendanceStrictness,
    outcome: dto.outcome,
    caresAboutStudents: dto.caresAboutStudents,
    learnedContent: dto.learnedContent,
  };
}

function mapSigaaProfileDto(
  dto: ProfessorSigaaProfileDto_Serialize | null | undefined,
): ProfessorSigaaProfile | undefined {
  if (!dto) return undefined;
  return {
    sigaaUrl: dto.sigaaUrl ?? undefined,
    lattesUrl: dto.lattesUrl ?? undefined,
    email: dto.email ?? undefined,
    description: dto.description ?? undefined,
    interests: dto.interests ?? undefined,
    education: dto.education?.map((e) => ({
      level: e.level,
      startYear: e.startYear ?? undefined,
      endYear: e.endYear ?? undefined,
      course: e.course ?? undefined,
      institution: e.institution ?? undefined,
    })),
    taughtDisciplines: dto.taughtDisciplines?.map((t) => ({
      semester: t.semester,
      code: t.code,
      name: t.name ?? undefined,
      occurrences: t.occurrences,
    })),
  };
}

function mapProfessorSummaryDto(dto: ProfessorSummaryDto_Serialize): ProfessorSummary {
  return {
    professorKey: dto.professorKey,
    professorName: dto.professorName,
    siape: dto.siape ?? undefined,
    photoUrl: dto.photoUrl ?? undefined,
    isSigaaVerified: dto.isSigaaVerified ?? undefined,
    sigaaProfile: mapSigaaProfileDto(dto.sigaaProfile),
    evaluationsCount: dto.evaluationsCount,
    averageDidatica: dto.averageDidatica,
    recommendYesCount: dto.recommendYesCount,
    recommendDependeCount: dto.recommendDependeCount,
    recommendNoCount: dto.recommendNoCount,
    recommendationRate: dto.recommendationRate,
    hasConsistentLevels: dto.hasConsistentLevels ?? undefined,
    campuses: dto.campuses as CampusName[],
    departments: dto.departments,
    disciplines: dto.disciplines,
    evaluations: dto.evaluations.map(mapEvaluationDto),
  };
}

function mapDisciplineSummaryDto(dto: DisciplineSummaryDto_Serialize): DisciplineSummary {
  return {
    disciplineKey: dto.disciplineKey,
    disciplineName: dto.disciplineName,
    disciplineCode: dto.disciplineCode ?? undefined,
    isSigaaVerified: dto.isSigaaVerified ?? undefined,
    evaluationsCount: dto.evaluationsCount,
    professorsCount: dto.professorsCount,
    averageDidatica: dto.averageDidatica,
    recommendYesCount: dto.recommendYesCount,
    recommendDependeCount: dto.recommendDependeCount,
    recommendNoCount: dto.recommendNoCount,
    recommendationRate: dto.recommendationRate,
    hasConsistentLevels: dto.hasConsistentLevels ?? undefined,
    campuses: dto.campuses as CampusName[],
    departments: dto.departments,
    professors: dto.professors,
    evaluations: dto.evaluations.map(mapEvaluationDto),
  };
}

export class TauriProfessorEvaluationRepository
  implements IProfessorEvaluationRepository
{
  private fallbackRepo = new InMemoryProfessorEvaluationRepository();
  private cache: ProfessorEvaluation[] | null = null;
  private bundleCache: PreEnrichedEvaluationsBundle | null = null;

  async querySummaries(
    filters?: ProfessorEvaluationFilters,
    options?: { forceRefresh?: boolean; includeUnfiltered?: boolean },
  ): Promise<ProfessorEvaluationsQueryResult | null> {
    try {
      const { commands } = await import('@/core/infrastructure/bindings');
      const response = await commands.queryProfessorEvaluations(
        filters
          ? {
              query: filters.query ?? null,
              campus: filters.campus ?? null,
              recommendation: filters.recommendation ?? null,
              difficulty: filters.difficulty ?? null,
              attendance: filters.attendance ?? null,
              sortBy: filters.sortBy ?? null,
            }
          : null,
        Boolean(options?.forceRefresh),
        Boolean(options?.includeUnfiltered),
      );
      if (response.status === 'ok' && response.data) {
        return {
          summaries: response.data.summaries.map(mapProfessorSummaryDto),
          disciplineSummaries: response.data.disciplineSummaries.map(mapDisciplineSummaryDto),
          unfilteredSummaries: response.data.unfilteredSummaries
            ? response.data.unfilteredSummaries.map(mapProfessorSummaryDto)
            : undefined,
          unfilteredDisciplineSummaries: response.data.unfilteredDisciplineSummaries
            ? response.data.unfilteredDisciplineSummaries.map(mapDisciplineSummaryDto)
            : undefined,
        };
      }
    } catch {
      // Fallback transparente para o fluxo JS caso o bundle CDN esteja indisponível
    }
    return null;
  }

  async getPreEnrichedBundle(
    forceRefresh = false
  ): Promise<PreEnrichedEvaluationsBundle | null> {
    if (
      !forceRefresh &&
      this.bundleCache &&
      this.bundleCache.evaluations.length > 0
    ) {
      return this.bundleCache;
    }

    try {
      const { commands } = await import('@/core/infrastructure/bindings');
      const response = await commands.fetchProfessorEvaluationsBundle(
        Boolean(forceRefresh)
      );
      if (response.status === 'ok' && response.data) {
        const parsed = JSON.parse(
          response.data
        ) as Partial<PreEnrichedEvaluationsBundle>;
        if (Array.isArray(parsed.evaluations) && parsed.evaluations.length > 0) {
          const bundle: PreEnrichedEvaluationsBundle = {
            version: typeof parsed.version === 'number' ? parsed.version : 1,
            generatedAt:
              typeof parsed.generatedAt === 'string'
                ? parsed.generatedAt
                : new Date().toISOString(),
            evaluations: parsed.evaluations,
            profilesBySiape:
              parsed.profilesBySiape &&
              typeof parsed.profilesBySiape === 'object'
                ? parsed.profilesBySiape
                : {},
          };
          this.bundleCache = bundle;
          this.cache = bundle.evaluations;
          return bundle;
        }
      }
    } catch {
      // Fallback transparente para o fluxo legado caso o CDN ainda não tenha o bundle
    }

    return null;
  }

  async getEvaluations(forceRefresh = false): Promise<ProfessorEvaluation[]> {
    if (!forceRefresh && this.cache && this.cache.length > 0) {
      return this.cache;
    }

    const db = await getDatabase();
    if (!forceRefresh && db) {
      try {
        const rows = await db.select<{ payload: string }[]>(
          'SELECT payload FROM professor_evaluations WHERE id = $1 LIMIT 1;',
          ['raw_evaluations']
        );
        if (rows && rows.length > 0) {
          const parsed = JSON.parse(rows[0].payload) as ProfessorEvaluation[];
          if (Array.isArray(parsed) && parsed.length > 0) {
            this.cache = parsed;
            return parsed;
          }
        }
      } catch (e) {
        console.warn(
          '[TauriProfessorEvaluationRepository] Falha ao ler avaliações brutas do SQLite:',
          e
        );
      }
    }

    try {
      const { commands } = await import('@/core/infrastructure/bindings');
      const response = await commands.fetchProfessorEvaluationsCsv(
        Boolean(forceRefresh)
      );
      if (response.status === 'ok' && response.data) {
        const parsed = parseProfessorEvaluationsCsv(response.data);
        if (parsed.length > 0) {
          this.cache = parsed;
          if (db) {
            try {
              await db.execute(
                `INSERT INTO professor_evaluations (id, payload, updated_at) VALUES ($1, $2, $3)
                 ON CONFLICT(id) DO UPDATE SET payload = $2, updated_at = $3;`,
                [
                  'raw_evaluations',
                  JSON.stringify(parsed),
                  new Date().toISOString(),
                ]
              );
            } catch (e) {
              console.warn(
                '[TauriProfessorEvaluationRepository] Falha ao persistir avaliações brutas no SQLite:',
                e
              );
            }
          }
          return parsed;
        }
      }
    } catch {
      // Degradação elegante com fallback web / memória
    }

    const fallback = await this.fallbackRepo.getEvaluations(forceRefresh);
    if (fallback.length > 0) {
      this.cache = fallback;
    }
    return fallback;
  }

  async getPersistedEnrichedEvaluations(): Promise<ProfessorEvaluation[] | null> {
    const db = await getDatabase();
    if (db) {
      try {
        const rows = await db.select<{ payload: string }[]>(
          'SELECT payload FROM professor_evaluations WHERE id = $1 LIMIT 1;',
          ['enriched_evaluations']
        );
        if (rows && rows.length > 0) {
          const parsed = JSON.parse(rows[0].payload) as ProfessorEvaluation[];
          if (Array.isArray(parsed) && parsed.length > 0) {
            return parsed;
          }
        }
      } catch (e) {
        console.warn(
          '[TauriProfessorEvaluationRepository] Falha ao ler avaliações enriquecidas do SQLite:',
          e
        );
      }
    }
    return null;
  }

  async savePersistedEnrichedEvaluations(
    evaluations: ProfessorEvaluation[]
  ): Promise<void> {
    const db = await getDatabase();
    if (db) {
      try {
        await db.execute(
          `INSERT INTO professor_evaluations (id, payload, updated_at) VALUES ($1, $2, $3)
           ON CONFLICT(id) DO UPDATE SET payload = $2, updated_at = $3;`,
          [
            'enriched_evaluations',
            JSON.stringify(evaluations),
            new Date().toISOString(),
          ]
        );
      } catch (e) {
        console.warn(
          '[TauriProfessorEvaluationRepository] Falha ao salvar avaliações enriquecidas no SQLite:',
          e
        );
      }
    }
  }

  async clearPersistedEvaluations(): Promise<void> {
    this.cache = null;
    this.bundleCache = null;
    await this.fallbackRepo.clearPersistedEvaluations?.();
    const db = await getDatabase();
    if (db) {
      try {
        await db.execute(
          'DELETE FROM professor_evaluations WHERE id IN ($1, $2);',
          ['raw_evaluations', 'enriched_evaluations']
        );
      } catch (e) {
        console.warn(
          '[TauriProfessorEvaluationRepository] Falha ao limpar avaliações do SQLite:',
          e
        );
      }
    }
  }
}
