import type {
  CompletedDiscipline,
  StudentAcademicProfile,
} from "../entities/academic-profile";
import type { CurriculumStructure } from "../entities/course";
import type { IraMention } from "../entities/ira-scenario";
import { IRA_MENTIONS, IRA_MENTION_VALUES } from "../entities/ira-scenario";

export type HistorySituationCategory =
  "approved" | "failed" | "withdrawn" | "other";

export interface SemesterHistoryDiscipline {
  id: string;
  code: string;
  name: string;
  period?: string;
  workloadHours: number;
  credits: number;
  mention: IraMention | null;
  rawGrade?: string;
  situation: string;
  situationCategory: HistorySituationCategory;
}

export interface SemesterPerformanceSummary {
  id: string;
  period?: string;
  label: string;
  semesterOrder: number | null;
  disciplines: SemesterHistoryDiscipline[];
  semesterIra: number | null;
  cumulativeIra: number | null;
  approvedCount: number;
  failedCount: number;
  withdrawnCount: number;
  approvedCredits: number;
  attemptedCredits: number;
  approvedHours: number;
  attemptedHours: number;
  approvalRate: number | null;
  iraDelta: number | null;
}

export interface AcademicHistoryTotals {
  semestersCount: number;
  totalDisciplines: number;
  approvedCount: number;
  failedCount: number;
  withdrawnCount: number;
  approvedCredits: number;
  approvedHours: number;
  avgApprovedHoursPerSemester: number | null;
  approvalRate: number | null;
  officialIra: number | null;
  computedIra: number | null;
  bestSemester: { period: string; semesterIra: number } | null;
  peakCumulativeIra: { period: string; cumulativeIra: number } | null;
  heaviestSemester: {
    period: string;
    attemptedHours: number;
    disciplinesCount: number;
  } | null;
  maxPerfectStreak: number;
  overcomeCount: number;
  mentionDistribution: Record<IraMention, number>;
}

export interface AcademicHistoryReport {
  semesters: SemesterPerformanceSummary[];
  chronologicalSemesters: SemesterPerformanceSummary[];
  totals: AcademicHistoryTotals;
}

export interface SemesterHistoryFilters {
  searchQuery?: string;
  mention?: IraMention | "all";
  situation?: HistorySituationCategory | "all";
}

const VALID_MENTIONS = new Set<string>(IRA_MENTIONS);
const PERIOD_PATTERN = /^\d{4}\.[1-4]$/;

export function normalizeMention(grade?: string): IraMention | null {
  const raw = (grade || "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z]/g, "");
  return VALID_MENTIONS.has(raw) ? (raw as IraMention) : null;
}

function creditsFromHours(hours: number): number {
  if (!hours || hours <= 0) return 0;
  return Math.round((hours / 15) * 100) / 100;
}

function classifySituation(
  rawSituation: string,
  mention: IraMention | null,
  isCompleted: boolean,
): HistorySituationCategory {
  const sit = rawSituation.trim().toUpperCase();
  if (sit === "TR" || sit.startsWith("TRANC")) return "withdrawn";
  if (sit.startsWith("REP")) return "failed";
  if (
    sit === "APR" ||
    sit === "DISP" ||
    sit === "CUMP" ||
    sit.startsWith("APROV")
  ) {
    return "approved";
  }
  if (mention === "MI" || mention === "II" || mention === "SR") return "failed";
  if (mention === "SS" || mention === "MS" || mention === "MM" || isCompleted) {
    return "approved";
  }
  return "other";
}

function buildCurriculumLookup(curriculum?: CurriculumStructure | null) {
  const workloadByCode = new Map<string, number>();
  const nameByCode = new Map<string, string>();
  if (!curriculum) return { workloadByCode, nameByCode };

  const lists = [
    curriculum.mandatoryDisciplines,
    curriculum.electiveDisciplines,
    curriculum.complementaryDisciplines,
  ];
  for (const list of lists) {
    for (const d of list || []) {
      if (!d.code) continue;
      if (d.workloadHours && !workloadByCode.has(d.code)) {
        workloadByCode.set(d.code, d.workloadHours);
      }
      if (d.name && !nameByCode.has(d.code)) {
        nameByCode.set(d.code, d.name);
      }
    }
  }
  return { workloadByCode, nameByCode };
}

function normalizeSearchText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

/**
 * Constrói o relatório completo de semestres anteriores e desempenho acadêmico
 * a partir do perfil sincronizado do SIGAA (histórico escolar).
 */
export function buildAcademicHistoryReport(
  profile: StudentAcademicProfile | null | undefined,
  curriculum?: CurriculumStructure | null,
  disciplineNames?: Map<string, string> | Record<string, string>,
): AcademicHistoryReport {
  const emptyDistribution: Record<IraMention, number> = {
    SS: 0,
    MS: 0,
    MM: 0,
    MI: 0,
    II: 0,
    SR: 0,
  };

  if (!profile) {
    return {
      semesters: [],
      chronologicalSemesters: [],
      totals: {
        semestersCount: 0,
        totalDisciplines: 0,
        approvedCount: 0,
        failedCount: 0,
        withdrawnCount: 0,
        approvedCredits: 0,
        approvedHours: 0,
        avgApprovedHoursPerSemester: null,
        approvalRate: null,
        officialIra: null,
        computedIra: null,
        bestSemester: null,
        peakCumulativeIra: null,
        heaviestSemester: null,
        maxPerfectStreak: 0,
        overcomeCount: 0,
        mentionDistribution: emptyDistribution,
      },
    };
  }

  const { workloadByCode, nameByCode } = buildCurriculumLookup(curriculum);

  const buckets = new Map<string, SemesterHistoryDiscipline[]>();
  const unknownBucket: SemesterHistoryDiscipline[] = [];
  const withdrawnKeys = new Set<string>();
  const knownNamesByCode = new Map<string, string>();

  const pushToBucket = (
    period: string | undefined,
    item: SemesterHistoryDiscipline,
  ) => {
    const cleanPeriod = (period || "").trim();
    if (PERIOD_PATTERN.test(cleanPeriod)) {
      const list = buckets.get(cleanPeriod) || [];
      list.push(item);
      buckets.set(cleanPeriod, list);
    } else {
      unknownBucket.push(item);
    }
  };

  // Prefere transcriptEntries (histórico cronológico completo, incluindo reprovações
  // anteriores de matérias aprovadas depois); cai em completedDisciplines para perfis antigos.
  const entries: CompletedDiscipline[] =
    profile.transcriptEntries && profile.transcriptEntries.length > 0
      ? profile.transcriptEntries
      : profile.completedDisciplines || [];

  // Semestres que ainda possuem disciplinas em andamento (MATR/MATRICULADO)
  // não entram no histórico nem no gráfico até todas as notas saírem.
  const incompletePeriods = new Set<string>();
  for (const entry of [...entries, ...(profile.completedDisciplines || [])]) {
    const sit = (entry.situation || "").trim().toUpperCase();
    const cleanPeriod = (entry.period || "").trim();
    if (
      (sit === "MATR" || sit === "MATRICULADO") &&
      PERIOD_PATTERN.test(cleanPeriod)
    ) {
      incompletePeriods.add(cleanPeriod);
    }
  }

  const lookupExternalName = (code: string): string | undefined => {
    if (!disciplineNames) return undefined;
    return disciplineNames instanceof Map
      ? disciplineNames.get(code)
      : disciplineNames[code];
  };

  entries.forEach((entry, idx) => {
    const sit = (entry.situation || "").trim().toUpperCase();
    // Ignora disciplinas em andamento (já estão na aba "Semestre atual") e canceladas
    if (sit === "MATR" || sit === "MATRICULADO" || sit === "CANC") return;

    const cleanPeriod = (entry.period || "").trim() || undefined;
    if (cleanPeriod && incompletePeriods.has(cleanPeriod)) return;

    const code = (entry.code || "").trim();
    const resolvedName =
      (entry.name && entry.name.trim() !== code ? entry.name.trim() : "") ||
      lookupExternalName(code) ||
      nameByCode.get(code) ||
      code;

    if (code && resolvedName && resolvedName !== code) {
      knownNamesByCode.set(code, resolvedName);
    }

    const workloadHours = entry.workloadHours ?? workloadByCode.get(code) ?? 0;
    const mention = normalizeMention(entry.grade);
    const situationCategory = classifySituation(
      sit,
      mention,
      entry.isCompleted,
    );

    if (situationCategory === "withdrawn" && code) {
      withdrawnKeys.add(`${code}|${cleanPeriod || ""}`);
    }

    pushToBucket(cleanPeriod, {
      id: `${cleanPeriod || "unknown"}:${code || "disc"}:${idx}`,
      code,
      name: resolvedName,
      period: cleanPeriod,
      workloadHours,
      credits: creditsFromHours(workloadHours),
      mention: situationCategory === "withdrawn" ? null : mention,
      rawGrade: entry.grade,
      situation: sit || (entry.isCompleted ? "APR" : "-"),
      situationCategory,
    });
  });

  // Inclui eventos de trancamento com período que não estejam listados em completedDisciplines
  // (ex.: matéria trancada em um semestre e aprovada em outro).
  (profile.trancadaEvents || []).forEach((ev, idx) => {
    const code = (ev.code || "").trim();
    const cleanPeriod = (ev.period || "").trim() || undefined;
    if (!code || !cleanPeriod || !PERIOD_PATTERN.test(cleanPeriod)) return;
    if (incompletePeriods.has(cleanPeriod)) return;
    if (withdrawnKeys.has(`${code}|${cleanPeriod}`)) return;

    withdrawnKeys.add(`${code}|${cleanPeriod}`);
    const workloadHours = workloadByCode.get(code) ?? 0;
    const resolvedName =
      knownNamesByCode.get(code) ||
      lookupExternalName(code) ||
      nameByCode.get(code) ||
      code;

    pushToBucket(cleanPeriod, {
      id: `tr:${cleanPeriod}:${code}:${idx}`,
      code,
      name: resolvedName,
      period: cleanPeriod,
      workloadHours,
      credits: creditsFromHours(workloadHours),
      mention: null,
      rawGrade: "-",
      situation: "TR",
      situationCategory: "withdrawn",
    });
  });

  // Ordena períodos regulares cronologicamente para calcular IRA acumulado com peso progressivo
  const sortedPeriods = [...buckets.keys()].sort();

  let cumulativeWeightedSum = 0;
  let cumulativeWeightedCredits = 0;
  let prevSemesterIra: number | null = null;

  const chronologicalSemesters: SemesterPerformanceSummary[] =
    sortedPeriods.map((period, index) => {
      const semesterOrder = index + 1;
      const semesterWeight = Math.min(6, Math.max(1, semesterOrder));
      const disciplines = (buckets.get(period) || []).sort((a, b) =>
        a.name.localeCompare(b.name, "pt-BR"),
      );

      let semWeighted = 0;
      let semCredits = 0;
      let approvedCount = 0;
      let failedCount = 0;
      let withdrawnCount = 0;
      let approvedCredits = 0;
      let attemptedCredits = 0;
      let approvedHours = 0;
      let attemptedHours = 0;

      for (const d of disciplines) {
        if (d.situationCategory === "approved") {
          approvedCount += 1;
          approvedCredits += d.credits;
          attemptedCredits += d.credits;
          approvedHours += d.workloadHours;
          attemptedHours += d.workloadHours;
        } else if (d.situationCategory === "failed") {
          failedCount += 1;
          attemptedCredits += d.credits;
          attemptedHours += d.workloadHours;
        } else if (d.situationCategory === "withdrawn") {
          withdrawnCount += 1;
        }

        if (d.mention && d.credits > 0) {
          const mentionVal = IRA_MENTION_VALUES[d.mention];
          semWeighted += mentionVal * d.credits;
          semCredits += d.credits;
          cumulativeWeightedSum += mentionVal * d.credits * semesterWeight;
          cumulativeWeightedCredits += d.credits * semesterWeight;
        }
      }

      const semesterIra =
        semCredits > 0 ? Number((semWeighted / semCredits).toFixed(4)) : null;
      const iraDelta =
        semesterIra !== null && prevSemesterIra !== null
          ? Number((semesterIra - prevSemesterIra).toFixed(2))
          : null;
      if (semesterIra !== null) {
        prevSemesterIra = semesterIra;
      }
      const cumulativeIra =
        cumulativeWeightedCredits > 0
          ? Number(
              (cumulativeWeightedSum / cumulativeWeightedCredits).toFixed(4),
            )
          : null;
      const evaluated = approvedCount + failedCount;
      const approvalRate =
        evaluated > 0 ? Math.round((approvedCount / evaluated) * 100) : null;

      return {
        id: period,
        period,
        label: period,
        semesterOrder,
        disciplines,
        semesterIra,
        cumulativeIra,
        approvedCount,
        failedCount,
        withdrawnCount,
        approvedCredits: Math.round(approvedCredits * 100) / 100,
        attemptedCredits: Math.round(attemptedCredits * 100) / 100,
        approvedHours,
        attemptedHours,
        approvalRate,
        iraDelta,
      };
    });

  const semesters: SemesterPerformanceSummary[] = [
    ...chronologicalSemesters,
  ].reverse();

  if (unknownBucket.length > 0) {
    const disciplines = [...unknownBucket].sort((a, b) =>
      a.name.localeCompare(b.name, "pt-BR"),
    );
    let semWeighted = 0;
    let semCredits = 0;
    let approvedCount = 0;
    let failedCount = 0;
    let withdrawnCount = 0;
    let approvedCredits = 0;
    let attemptedCredits = 0;
    let approvedHours = 0;
    let attemptedHours = 0;

    for (const d of disciplines) {
      if (d.situationCategory === "approved") {
        approvedCount += 1;
        approvedCredits += d.credits;
        attemptedCredits += d.credits;
        approvedHours += d.workloadHours;
        attemptedHours += d.workloadHours;
      } else if (d.situationCategory === "failed") {
        failedCount += 1;
        attemptedCredits += d.credits;
        attemptedHours += d.workloadHours;
      } else if (d.situationCategory === "withdrawn") {
        withdrawnCount += 1;
      }
      if (d.mention && d.credits > 0) {
        semWeighted += IRA_MENTION_VALUES[d.mention] * d.credits;
        semCredits += d.credits;
      }
    }

    const evaluated = approvedCount + failedCount;
    semesters.push({
      id: "unknown",
      label: "Período não identificado",
      semesterOrder: null,
      disciplines,
      semesterIra:
        semCredits > 0 ? Number((semWeighted / semCredits).toFixed(4)) : null,
      cumulativeIra: null,
      approvedCount,
      failedCount,
      withdrawnCount,
      approvedCredits: Math.round(approvedCredits * 100) / 100,
      attemptedCredits: Math.round(attemptedCredits * 100) / 100,
      approvedHours,
      attemptedHours,
      approvalRate:
        evaluated > 0 ? Math.round((approvedCount / evaluated) * 100) : null,
      iraDelta: null,
    });
  }

  // Totais globais
  const mentionDistribution: Record<IraMention, number> = {
    ...emptyDistribution,
  };
  let totalDisciplines = 0;
  let approvedCount = 0;
  let failedCount = 0;
  let withdrawnCount = 0;
  let approvedCredits = 0;
  let approvedHours = 0;
  let bestSemester: { period: string; semesterIra: number } | null = null;
  let peakCumulativeIra: { period: string; cumulativeIra: number } | null =
    null;
  let heaviestSemester: {
    period: string;
    attemptedHours: number;
    disciplinesCount: number;
  } | null = null;
  let currentStreak = 0;
  let maxPerfectStreak = 0;
  const setbackCodes = new Set<string>();
  const overcomeCodes = new Set<string>();

  for (const sem of chronologicalSemesters) {
    if (sem.failedCount === 0 && sem.approvedCount > 0) {
      currentStreak += 1;
      if (currentStreak > maxPerfectStreak) maxPerfectStreak = currentStreak;
    } else if (sem.failedCount > 0) {
      currentStreak = 0;
    }

    if (sem.period && sem.attemptedHours > 0) {
      const disciplinesCount = sem.approvedCount + sem.failedCount;
      if (
        heaviestSemester === null ||
        sem.attemptedHours > heaviestSemester.attemptedHours ||
        (sem.attemptedHours === heaviestSemester.attemptedHours &&
          disciplinesCount >= heaviestSemester.disciplinesCount)
      ) {
        heaviestSemester = {
          period: sem.period,
          attemptedHours: sem.attemptedHours,
          disciplinesCount,
        };
      }
    }

    for (const d of sem.disciplines) {
      if (!d.code) continue;
      if (d.situationCategory === "approved" && setbackCodes.has(d.code)) {
        overcomeCodes.add(d.code);
      }
    }
    for (const d of sem.disciplines) {
      if (!d.code) continue;
      if (
        d.situationCategory === "failed" ||
        d.situationCategory === "withdrawn"
      ) {
        setbackCodes.add(d.code);
      }
    }
  }

  for (const sem of semesters) {
    totalDisciplines += sem.disciplines.length;
    approvedCount += sem.approvedCount;
    failedCount += sem.failedCount;
    withdrawnCount += sem.withdrawnCount;
    approvedCredits += sem.approvedCredits;
    approvedHours += sem.approvedHours;

    for (const d of sem.disciplines) {
      if (d.mention) {
        mentionDistribution[d.mention] += 1;
      }
    }

    if (
      sem.period &&
      sem.semesterIra !== null &&
      (bestSemester === null || sem.semesterIra > bestSemester.semesterIra)
    ) {
      bestSemester = { period: sem.period, semesterIra: sem.semesterIra };
    }

    if (
      sem.period &&
      sem.cumulativeIra !== null &&
      (peakCumulativeIra === null ||
        sem.cumulativeIra > peakCumulativeIra.cumulativeIra)
    ) {
      peakCumulativeIra = {
        period: sem.period,
        cumulativeIra: sem.cumulativeIra,
      };
    }
  }

  const totalEvaluated = approvedCount + failedCount;
  const lastChronologicalWithIra = [...chronologicalSemesters]
    .reverse()
    .find((s) => s.cumulativeIra !== null);

  const avgApprovedHoursPerSemester =
    chronologicalSemesters.length > 0 && approvedHours > 0
      ? Math.round(approvedHours / chronologicalSemesters.length)
      : null;

  return {
    semesters,
    chronologicalSemesters,
    totals: {
      semestersCount: chronologicalSemesters.length,
      totalDisciplines,
      approvedCount,
      failedCount,
      withdrawnCount,
      approvedCredits: Math.round(approvedCredits * 100) / 100,
      approvedHours,
      avgApprovedHoursPerSemester,
      approvalRate:
        totalEvaluated > 0
          ? Math.round((approvedCount / totalEvaluated) * 100)
          : null,
      officialIra:
        typeof profile.ira === "number" && Number.isFinite(profile.ira)
          ? profile.ira
          : null,
      computedIra: lastChronologicalWithIra?.cumulativeIra ?? null,
      bestSemester,
      peakCumulativeIra,
      heaviestSemester,
      maxPerfectStreak,
      overcomeCount: overcomeCodes.size,
      mentionDistribution,
    },
  };
}

export function filterSemesterHistory(
  semesters: SemesterPerformanceSummary[],
  filters: SemesterHistoryFilters,
): {
  semesters: SemesterPerformanceSummary[];
  matchedCount: number;
} {
  const query = normalizeSearchText(filters.searchQuery || "");
  const mention =
    filters.mention && filters.mention !== "all" ? filters.mention : null;
  const situation =
    filters.situation && filters.situation !== "all" ? filters.situation : null;

  let matchedCount = 0;
  const filtered: SemesterPerformanceSummary[] = [];

  for (const sem of semesters) {
    const matchedDisciplines = sem.disciplines.filter((d) => {
      if (mention && d.mention !== mention) return false;
      if (situation && d.situationCategory !== situation) return false;
      if (query) {
        const matchCode = normalizeSearchText(d.code).includes(query);
        const matchName = normalizeSearchText(d.name).includes(query);
        const matchPeriod = sem.period
          ? normalizeSearchText(sem.period).includes(query)
          : false;
        if (!matchCode && !matchName && !matchPeriod) return false;
      }
      return true;
    });

    if (matchedDisciplines.length > 0) {
      matchedCount += matchedDisciplines.length;
      filtered.push({
        ...sem,
        disciplines: matchedDisciplines,
      });
    }
  }

  return { semesters: filtered, matchedCount };
}
