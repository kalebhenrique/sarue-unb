import type {
  ProfessorEvaluation,
  ProfessorEvaluationFilters,
  ProfessorSigaaProfile,
  ProfessorSummary,
  DisciplineSummary,
  CampusName,
} from "../domain/entities/professor-evaluation";
import {
  normalizeText,
  normalizeDisciplineTokens,
  canonicalizeDepartments,
  crossReferenceEvaluationsWithSigaa,
  hasConsistentDifficultyConsensus,
  professorKeyOf,
} from "../domain/entities/professor-evaluation";
import type {
  IProfessorEvaluationRepository,
  ProfessorEvaluationsQueryResult,
} from "../domain/interfaces/professor-evaluation-repo.interface";
import type { IGradeRepository } from "../domain/interfaces/grade-repo.interface";
import { SIGAA_CURRENT_SEMESTER } from "../domain/entities/grade";

export class GetProfessorEvaluationsUseCase {
  private enrichedCache: ProfessorEvaluation[] | null = null;
  private profilesBySiapeCache: Record<string, ProfessorSigaaProfile> | null =
    null;
  private inflightEnriched: Promise<ProfessorEvaluation[]> | null = null;

  constructor(
    private evaluationRepo: IProfessorEvaluationRepository,
    private gradeRepo?: IGradeRepository,
  ) {}

  /** Prazo para o enriquecimento SIGAA; estourou, renderiza os dados crus da planilha. */
  private static readonly ENRICHMENT_TIMEOUT_MS = 20_000;
  /** Prazo para o fetch bruto da planilha; estourou, vira erro com "Tentar novamente". */
  private static readonly DATA_TIMEOUT_MS = 25_000;

  private async getEnrichedEvaluations(
    forceRefresh = false,
  ): Promise<ProfessorEvaluation[]> {
    if (!forceRefresh && this.enrichedCache && this.enrichedCache.length > 0) {
      return this.enrichedCache;
    }

    // Dedup de chamadas concorrentes: chamadas paralelas aguardam a mesma
    // promise em andamento para evitar picos de rede e CPU.
    if (!forceRefresh && this.inflightEnriched) {
      return this.inflightEnriched;
    }

    const work = (async () => {
      if (this.evaluationRepo.getPreEnrichedBundle) {
        try {
          const bundle =
            await this.evaluationRepo.getPreEnrichedBundle(forceRefresh);
          if (bundle && bundle.evaluations.length > 0) {
            this.enrichedCache = bundle.evaluations;
            this.profilesBySiapeCache = bundle.profilesBySiape;
            return bundle.evaluations;
          }
        } catch {
          // Segue para cache SQLite ou enriquecimento legado
        }
      }

      // Se não for forceRefresh, tenta carregar do armazenamento persistente (SQLite)
      // para exibir as avaliações instantaneamente sem latência de rede.
      if (
        !forceRefresh &&
        this.evaluationRepo.getPersistedEnrichedEvaluations
      ) {
        try {
          const persisted =
            await this.evaluationRepo.getPersistedEnrichedEvaluations();
          if (persisted && persisted.length > 0) {
            this.enrichedCache = persisted;
            return persisted;
          }
        } catch {
          // Segue para download e enriquecimento caso a leitura persistente falhe
        }
      }
      return this.loadAndEnrich(forceRefresh);
    })();

    this.inflightEnriched = work;
    void work
      .catch(() => {})
      .finally(() => {
        if (this.inflightEnriched === work) {
          this.inflightEnriched = null;
        }
      });

    return work;
  }

  private async loadAndEnrich(
    forceRefresh: boolean,
  ): Promise<ProfessorEvaluation[]> {
    // Prazo rejeitante: se o fetch bruto pendurar, vira erro (a tela mostra
    // "Tentar novamente") — nunca spinner eterno.
    const rawEvaluations = await new Promise<ProfessorEvaluation[]>(
      (resolve, reject) => {
        const timer = setTimeout(
          () =>
            reject(
              new Error(
                "Tempo esgotado ao carregar as avaliações da planilha.",
              ),
            ),
          GetProfessorEvaluationsUseCase.DATA_TIMEOUT_MS,
        );
        this.evaluationRepo.getEvaluations(forceRefresh).then(
          (value) => {
            clearTimeout(timer);
            resolve(value);
          },
          (err) => {
            clearTimeout(timer);
            reject(err);
          },
        );
      },
    );

    if (!this.gradeRepo || rawEvaluations.length === 0) {
      this.enrichedCache = rawEvaluations;
      return rawEvaluations;
    }

    // Nunca deixa a tela refém da raspagem completa do catálogo SIGAA (que
    // percorre todos os departamentos e pode demorar minutos ou travar).
    const withDeadline = <T>(p: Promise<T>, fallback: T): Promise<T> => {
      return new Promise<T>((resolve) => {
        const timer = setTimeout(
          () => resolve(fallback),
          GetProfessorEvaluationsUseCase.ENRICHMENT_TIMEOUT_MS,
        );
        p.then(
          (value) => {
            clearTimeout(timer);
            resolve(value);
          },
          () => {
            clearTimeout(timer);
            resolve(fallback);
          },
        );
      });
    };

    const availableSemesters = this.gradeRepo.getSemesters
      ? await this.gradeRepo.getSemesters().catch(() => [])
      : [];
    const currentSem =
      availableSemesters.find((s) => s.isCurrent) ?? SIGAA_CURRENT_SEMESTER;

    const [disciplines, professors, departments] = await Promise.all([
      withDeadline(
        this.gradeRepo
          .scrapeDepartmentClasses("ALL", currentSem.year, currentSem.period)
          .catch(() => []),
        [],
      ),
      withDeadline(
        this.gradeRepo.getProfessors
          ? this.gradeRepo.getProfessors().catch(() => [])
          : Promise.resolve([]),
        [],
      ),
      withDeadline(
        this.gradeRepo.getDepartments().catch(() => []),
        [],
      ),
    ]);

    try {
      const enriched = crossReferenceEvaluationsWithSigaa(
        rawEvaluations,
        disciplines,
        professors,
        departments,
      );
      // Relatos sem professor associado no SIGAA saem do acervo: sem docente
      // verificado, não há como agregá-los com confiança às notas. Se NENHUM
      // relato casou com o catálogo (demo, scrape falhou), o catálogo não
      // serviu — mantém tudo em vez de virar uma tela vazia.
      const matched = enriched.filter((ev) => ev.isSigaaVerified);
      const verified = matched.length > 0 ? matched : enriched;
      const result = canonicalizeDepartments(verified);
      this.enrichedCache = result;
      if (
        this.evaluationRepo.savePersistedEnrichedEvaluations &&
        result.length > 0
      ) {
        void this.evaluationRepo
          .savePersistedEnrichedEvaluations(result)
          .catch(() => {});
      }
      return result;
    } catch {
      this.enrichedCache = rawEvaluations;
      if (
        this.evaluationRepo.savePersistedEnrichedEvaluations &&
        rawEvaluations.length > 0
      ) {
        void this.evaluationRepo
          .savePersistedEnrichedEvaluations(rawEvaluations)
          .catch(() => {});
      }
      return rawEvaluations;
    }
  }

  async clearCache(): Promise<void> {
    this.enrichedCache = null;
    this.profilesBySiapeCache = null;
    this.inflightEnriched = null;
    if (this.evaluationRepo.clearPersistedEvaluations) {
      await this.evaluationRepo.clearPersistedEvaluations();
    }
  }

  async execute(
    filters?: ProfessorEvaluationFilters,
    forceRefresh = false,
  ): Promise<ProfessorEvaluation[]> {
    const all = await this.getEnrichedEvaluations(forceRefresh);
    const filtered = this.applyFilters(all, filters);
    return this.sortEvaluations(filtered, filters?.sortBy ?? "reviews_desc");
  }

  async querySummaries(
    filters?: ProfessorEvaluationFilters,
    options?: { forceRefresh?: boolean; includeUnfiltered?: boolean },
  ): Promise<ProfessorEvaluationsQueryResult> {
    const forceRefresh = Boolean(options?.forceRefresh);
    const includeUnfiltered = Boolean(options?.includeUnfiltered);

    if (this.evaluationRepo.querySummaries) {
      const nativeResult = await this.evaluationRepo.querySummaries(filters, {
        forceRefresh,
        includeUnfiltered,
      });
      if (nativeResult) {
        return nativeResult;
      }
    }

    if (forceRefresh) {
      await this.getEnrichedEvaluations(true);
    }

    const [summaries, disciplineSummaries] = await Promise.all([
      this.getSummaries(filters, false),
      this.getDisciplineSummaries(filters, false),
    ]);

    if (!includeUnfiltered) {
      return { summaries, disciplineSummaries };
    }

    const hasActiveFilter = Boolean(
      filters &&
      ((filters.query && filters.query.trim() !== "") ||
        (filters.campus && filters.campus !== "all") ||
        (filters.recommendation && filters.recommendation !== "all") ||
        (filters.difficulty && filters.difficulty !== "all") ||
        (filters.attendance && filters.attendance !== "all")),
    );

    if (
      !hasActiveFilter &&
      (!filters?.sortBy || filters.sortBy === "reviews_desc")
    ) {
      return {
        summaries,
        disciplineSummaries,
        unfilteredSummaries: summaries,
        unfilteredDisciplineSummaries: disciplineSummaries,
      };
    }

    const [unfilteredSummaries, unfilteredDisciplineSummaries] =
      await Promise.all([
        this.getSummaries(undefined, false),
        this.getDisciplineSummaries(undefined, false),
      ]);
    return {
      summaries,
      disciplineSummaries,
      unfilteredSummaries,
      unfilteredDisciplineSummaries,
    };
  }

  async getSummaries(
    filters?: ProfessorEvaluationFilters,
    forceRefresh = false,
  ): Promise<ProfessorSummary[]> {
    const all = await this.getEnrichedEvaluations(forceRefresh);

    // Os filtros decidem QUEM aparece (basta um relato casar). As notas do
    // card agregam TODOS os relatos do professor, em todas as matérias que
    // ele ofereceu: há poucos relatos por matéria, e o agregado por professor
    // é o sinal confiável para a escolha.
    const matchingKeys = new Set(
      this.applyFilters(all, filters).map((ev) => professorKeyOf(ev.professor)),
    );
    if (matchingKeys.size === 0) return [];
    const scoped = all.filter((ev) =>
      matchingKeys.has(professorKeyOf(ev.professor)),
    );

    const groups = this.collectGroups(
      scoped,
      (ev) => professorKeyOf(ev.professor),
      (ev) => ({
        displayName: ev.professor.trim(),
        siape: ev.siape,
        photoUrl: ev.photoUrl,
        isSigaaVerified: ev.isSigaaVerified,
        evaluations: [ev],
      }),
      (group, ev) => {
        group.evaluations.push(ev);
        if (ev.professor.trim().length > group.displayName.length) {
          group.displayName = ev.professor.trim();
        }
        if (!group.siape && ev.siape) group.siape = ev.siape;
        if (!group.photoUrl && ev.photoUrl) group.photoUrl = ev.photoUrl;
        if (ev.isSigaaVerified) group.isSigaaVerified = true;
      },
    );

    const summaries: ProfessorSummary[] = [];
    const sigaaBySiape = new Map<string, ProfessorSigaaProfile>();
    if (this.profilesBySiapeCache) {
      for (const [siape, profile] of Object.entries(
        this.profilesBySiapeCache,
      )) {
        sigaaBySiape.set(siape, profile);
      }
    } else {
      const built: Record<string, ProfessorSigaaProfile> = {};
      const sigaaCatalog =
        (await this.gradeRepo?.getProfessors?.().catch(() => [])) ?? [];
      for (const p of sigaaCatalog) {
        if (!p.siape) continue;
        if (
          p.sigaaUrl ||
          p.lattesUrl ||
          p.email ||
          p.description ||
          p.interests ||
          (p.education && p.education.length > 0) ||
          (p.taughtDisciplines && p.taughtDisciplines.length > 0)
        ) {
          const profile: ProfessorSigaaProfile = {
            sigaaUrl: p.sigaaUrl,
            lattesUrl: p.lattesUrl,
            email: p.email,
            description: p.description,
            interests: p.interests,
            education: p.education,
            taughtDisciplines: p.taughtDisciplines,
          };
          sigaaBySiape.set(p.siape, profile);
          built[p.siape] = profile;
        }
      }
      // Cacheia o mapa construído (mesmo vazio) para nunca re-baixar 39 MB a cada tecla
      this.profilesBySiapeCache = built;
    }

    for (const [professorKey, group] of groups.entries()) {
      const evals = [...group.evaluations].sort((a, b) =>
        b.createdAtIso.localeCompare(a.createdAtIso),
      );

      const scores = evals
        .map((e) => e.didaticaScore)
        .filter((s): s is number => s !== null && !Number.isNaN(s));

      const averageDidatica =
        scores.length > 0
          ? Math.round(
              (scores.reduce((acc, s) => acc + s, 0) / scores.length) * 10,
            ) / 10
          : null;

      let recommendYesCount = 0;
      let recommendDependeCount = 0;
      let recommendNoCount = 0;

      const campusesSet = new Set<CampusName>();
      const departmentsMap = new Map<string, string>();
      const disciplinesMap = new Map<string, string>();

      for (const e of evals) {
        if (e.recommendation === "sim") recommendYesCount++;
        else if (e.recommendation === "depende") recommendDependeCount++;
        else if (e.recommendation === "nao") recommendNoCount++;

        if (e.campus) campusesSet.add(e.campus);

        const deptNorm = normalizeText(e.department);
        if (deptNorm && !departmentsMap.has(deptNorm)) {
          departmentsMap.set(deptNorm, e.department.trim());
        }

        const discKey = this.disciplineKeyOf(e);
        if (discKey) {
          const prev = disciplinesMap.get(discKey);
          if (!prev || e.discipline.trim().length > prev.length) {
            disciplinesMap.set(discKey, e.discipline.trim());
          }
        }
      }

      const total = evals.length;
      const recommendationRate =
        total > 0 ? Math.round((recommendYesCount / total) * 100) : 0;

      summaries.push({
        professorKey,
        professorName: group.displayName,
        siape: group.siape,
        photoUrl: group.photoUrl,
        isSigaaVerified: group.isSigaaVerified,
        sigaaProfile: group.siape ? sigaaBySiape.get(group.siape) : undefined,
        evaluationsCount: total,
        averageDidatica,
        recommendYesCount,
        recommendDependeCount,
        recommendNoCount,
        recommendationRate,
        hasConsistentLevels: hasConsistentDifficultyConsensus(evals),
        campuses: Array.from(campusesSet),
        departments: Array.from(departmentsMap.values()),
        disciplines: Array.from(disciplinesMap.values()),
        evaluations: evals,
      });
    }

    const sortBy = filters?.sortBy ?? "reviews_desc";
    summaries.sort((a, b) => {
      if (sortBy === "recommendation_desc") {
        if (a.recommendationRate !== b.recommendationRate) {
          return b.recommendationRate - a.recommendationRate;
        }
        return b.evaluationsCount - a.evaluationsCount;
      }
      if (sortBy === "rating_desc") {
        const aScore = a.averageDidatica ?? -1;
        const bScore = b.averageDidatica ?? -1;
        if (bScore !== aScore) return bScore - aScore;
        return b.evaluationsCount - a.evaluationsCount;
      }
      if (sortBy === "rating_asc") {
        const aScore = a.averageDidatica ?? 99;
        const bScore = b.averageDidatica ?? 99;
        if (aScore !== bScore) return aScore - bScore;
        return b.evaluationsCount - a.evaluationsCount;
      }
      // reviews_desc (padrão para visão agrupada)
      if (b.evaluationsCount !== a.evaluationsCount) {
        return b.evaluationsCount - a.evaluationsCount;
      }
      return (b.averageDidatica ?? 0) - (a.averageDidatica ?? 0);
    });

    return summaries;
  }

  async getDisciplineSummaries(
    filters?: ProfessorEvaluationFilters,
    forceRefresh = false,
  ): Promise<DisciplineSummary[]> {
    const all = await this.getEnrichedEvaluations(forceRefresh);

    // Mesma política dos professores: os filtros selecionam a matéria (basta
    // um relato casar) e as notas agregam TODOS os relatos dela — o recorte
    // por matéria tem poucos relatos, e este agregado documenta o histórico
    // real da disciplina.
    const matchingKeys = new Set(
      this.applyFilters(all, filters).map((ev) => this.disciplineKeyOf(ev)),
    );
    if (matchingKeys.size === 0) return [];
    const scoped = all.filter((ev) =>
      matchingKeys.has(this.disciplineKeyOf(ev)),
    );

    const groups = this.collectGroups(
      scoped,
      (ev) => this.disciplineKeyOf(ev),
      (ev) => ({
        displayName: ev.discipline.trim(),
        disciplineCode: ev.disciplineCode,
        isSigaaVerified: Boolean(ev.disciplineCode),
        evaluations: [ev],
      }),
      (group, ev) => {
        group.evaluations.push(ev);
        if (
          (ev.disciplineCode && !group.disciplineCode) ||
          ev.discipline.trim().length > group.displayName.length
        ) {
          group.displayName = ev.discipline.trim();
        }
        if (!group.disciplineCode && ev.disciplineCode) {
          group.disciplineCode = ev.disciplineCode;
        }
        if (ev.disciplineCode) {
          group.isSigaaVerified = true;
        }
      },
    );

    const summaries: DisciplineSummary[] = [];

    for (const [disciplineKey, group] of groups.entries()) {
      const evals = [...group.evaluations].sort((a, b) =>
        b.createdAtIso.localeCompare(a.createdAtIso),
      );

      const scores = evals
        .map((e) => e.didaticaScore)
        .filter((s): s is number => s !== null && !Number.isNaN(s));

      const averageDidatica =
        scores.length > 0
          ? Math.round(
              (scores.reduce((acc, s) => acc + s, 0) / scores.length) * 10,
            ) / 10
          : null;

      let recommendYesCount = 0;
      let recommendDependeCount = 0;
      let recommendNoCount = 0;

      const campusesSet = new Set<CampusName>();
      const departmentsMap = new Map<string, string>();
      const professorsMap = new Map<string, string>();

      for (const e of evals) {
        if (e.recommendation === "sim") recommendYesCount++;
        else if (e.recommendation === "depende") recommendDependeCount++;
        else if (e.recommendation === "nao") recommendNoCount++;

        if (e.campus) campusesSet.add(e.campus);

        const deptNorm = normalizeText(e.department);
        if (deptNorm && !departmentsMap.has(deptNorm)) {
          departmentsMap.set(deptNorm, e.department.trim());
        }

        const profKey = professorKeyOf(e.professor);
        if (profKey) {
          const prev = professorsMap.get(profKey);
          if (!prev || e.professor.trim().length > prev.length) {
            professorsMap.set(profKey, e.professor.trim());
          }
        }
      }

      const total = evals.length;
      const recommendationRate =
        total > 0 ? Math.round((recommendYesCount / total) * 100) : 0;
      const professorsList = Array.from(professorsMap.values());

      summaries.push({
        disciplineKey,
        disciplineName: group.displayName,
        disciplineCode: group.disciplineCode,
        isSigaaVerified: group.isSigaaVerified,
        evaluationsCount: total,
        professorsCount: professorsList.length,
        averageDidatica,
        recommendYesCount,
        recommendDependeCount,
        recommendNoCount,
        recommendationRate,
        hasConsistentLevels: hasConsistentDifficultyConsensus(evals),
        campuses: Array.from(campusesSet),
        departments: Array.from(departmentsMap.values()),
        professors: professorsList,
        evaluations: evals,
      });
    }

    const sortBy = filters?.sortBy ?? "reviews_desc";
    summaries.sort((a, b) => {
      if (sortBy === "recommendation_desc") {
        if (a.recommendationRate !== b.recommendationRate) {
          return b.recommendationRate - a.recommendationRate;
        }
        return b.evaluationsCount - a.evaluationsCount;
      }
      if (sortBy === "rating_desc") {
        const aScore = a.averageDidatica ?? -1;
        const bScore = b.averageDidatica ?? -1;
        if (bScore !== aScore) return bScore - aScore;
        return b.evaluationsCount - a.evaluationsCount;
      }
      if (sortBy === "rating_asc") {
        const aScore = a.averageDidatica ?? 99;
        const bScore = b.averageDidatica ?? 99;
        if (aScore !== bScore) return aScore - bScore;
        return b.evaluationsCount - a.evaluationsCount;
      }
      if (b.evaluationsCount !== a.evaluationsCount) {
        return b.evaluationsCount - a.evaluationsCount;
      }
      return (b.averageDidatica ?? 0) - (a.averageDidatica ?? 0);
    });

    return summaries;
  }

  /** Agrupa itens por chave canônica: a primeira ocorrência cria o grupo,
   * demais passam pelo merge; chave vazia ignora o item. Agregador comum
   * às sumárias de professores e de disciplinas. */
  private collectGroups<E, G>(
    items: E[],
    keyOf: (item: E) => string,
    create: (item: E) => G,
    merge: (group: G, item: E) => void,
  ): Map<string, G> {
    const groups = new Map<string, G>();
    for (const item of items) {
      const key = keyOf(item);
      if (!key) continue;
      const existing = groups.get(key);
      if (existing) {
        merge(existing, item);
      } else {
        groups.set(key, create(item));
      }
    }
    return groups;
  }

  private disciplineKeyOf(ev: ProfessorEvaluation): string {
    return (
      ev.disciplineCode ||
      normalizeDisciplineTokens(ev.discipline).join(" ") ||
      normalizeText(ev.discipline)
    );
  }

  private applyFilters(
    items: ProfessorEvaluation[],
    filters?: ProfessorEvaluationFilters,
  ): ProfessorEvaluation[] {
    if (!filters) return items;

    const queryNorm = filters.query ? normalizeText(filters.query) : "";

    return items.filter((item) => {
      if (
        filters.campus &&
        filters.campus !== "all" &&
        item.campus !== filters.campus
      ) {
        return false;
      }

      if (
        filters.recommendation &&
        filters.recommendation !== "all" &&
        item.recommendation !== filters.recommendation
      ) {
        return false;
      }

      if (
        filters.difficulty &&
        filters.difficulty !== "all" &&
        item.difficultyLevel !== filters.difficulty
      ) {
        return false;
      }

      if (
        filters.attendance &&
        filters.attendance !== "all" &&
        item.attendanceStrictness !== filters.attendance
      ) {
        return false;
      }

      if (queryNorm) {
        const matchProf = normalizeText(item.professor).includes(queryNorm);
        const matchProfRaw = item.professorRaw
          ? normalizeText(item.professorRaw).includes(queryNorm)
          : false;
        const matchDisc = normalizeText(item.discipline).includes(queryNorm);
        const matchDiscRaw = item.disciplineRaw
          ? normalizeText(item.disciplineRaw).includes(queryNorm)
          : false;
        const matchDept = normalizeText(item.department).includes(queryNorm);
        const matchFeedback = normalizeText(item.feedback).includes(queryNorm);
        if (
          !matchProf &&
          !matchProfRaw &&
          !matchDisc &&
          !matchDiscRaw &&
          !matchDept &&
          !matchFeedback
        ) {
          return false;
        }
      }

      return true;
    });
  }

  private sortEvaluations(
    items: ProfessorEvaluation[],
    sortBy: NonNullable<ProfessorEvaluationFilters["sortBy"]>,
  ): ProfessorEvaluation[] {
    const copy = [...items];

    if (sortBy === "recommendation_desc") {
      const rank = (r: string) => (r === "sim" ? 2 : r === "depende" ? 1 : 0);
      return copy.sort(
        (a, b) =>
          rank(b.recommendation) - rank(a.recommendation) ||
          b.createdAtIso.localeCompare(a.createdAtIso),
      );
    }

    if (sortBy === "rating_desc") {
      return copy.sort((a, b) => {
        const aScore = a.didaticaScore ?? -1;
        const bScore = b.didaticaScore ?? -1;
        if (bScore !== aScore) return bScore - aScore;
        return b.createdAtIso.localeCompare(a.createdAtIso);
      });
    }

    if (sortBy === "rating_asc") {
      return copy.sort((a, b) => {
        const aScore = a.didaticaScore ?? 99;
        const bScore = b.didaticaScore ?? 99;
        if (aScore !== bScore) return aScore - bScore;
        return b.createdAtIso.localeCompare(a.createdAtIso);
      });
    }

    // 'reviews_desc' -> mais recentes primeiro
    return copy.sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso));
  }
}
