import type { Discipline } from "../entities/course";

export interface AbsenceStatus {
  absences: number;
  maxAbsences: number;
  hoursPerClass: 1 | 2 | 4;
  remainingAbsences: number;
  safeClassesToMiss: number;
  classesUntilReproval: number;
  percentageUsed: number;
  isAtRisk: boolean;
  isCritical: boolean;
  isExceeded: boolean;
  warningMessage?: string;
}

export function parseCreditsFromSchedule(schedule?: string | null): number {
  if (!schedule) return 4;

  const blockRegex =
    /([2-7]+)([MTN][1-6]+)(?:\s*\((\d{2}\/\d{2}\/\d{4}\s*-\s*\d{2}\/\d{2}\/\d{4})\))?/g;
  let credits = 0;
  let maxBlock = 0;
  const suffixes: string[] = [];
  const dateRanges = new Set<string>();

  for (const match of schedule.matchAll(blockRegex)) {
    const days = match[1].length;
    const suffix = match[2];
    const periods = Math.max(0, suffix.length - 1);
    const blockCredits = days * periods;
    credits += blockCredits;
    if (blockCredits > maxBlock) {
      maxBlock = blockCredits;
    }
    suffixes.push(suffix);
    if (match[3]) {
      dateRanges.add(match[3].trim());
    }
  }

  if (credits <= 0) return 4;

  const hasDuplicateSuffix =
    suffixes.length > 1 && new Set(suffixes).size < suffixes.length;
  if (
    dateRanges.size > 1 ||
    (hasDuplicateSuffix && credits === 6 && maxBlock === 4)
  ) {
    return maxBlock;
  }

  // Turmas intensivas de férias (ex.: 23456M1234 = 20 slots/sem em 3 semanas = 60h)
  if (credits > 8) {
    if (credits >= 24) return 6;
    if (credits <= 10) return 2;
    return 4;
  }

  return credits;
}

export function calculateMaxAbsences(
  credits: number,
  hoursPerClass: 1 | 2 | 4 = 2,
): number {
  const safeCredits = Math.max(1, credits);
  const safeHours = hoursPerClass || 2;
  const maxHoursAllowed = safeCredits * 15 * 0.25;
  return Math.max(1, Math.floor(maxHoursAllowed / safeHours));
}

export function convertSigaaHoursToClassAbsences(
  sigaaHours?: number | null,
  schedule?: string | null,
  hoursPerClass?: 1 | 2 | 4 | null,
): number | undefined {
  if (sigaaHours === null || sigaaHours === undefined) return undefined;
  const h = hoursPerClass || parseHoursPerClass(schedule);
  return Math.max(0, Math.floor(sigaaHours / h));
}

export function parseHoursPerClass(schedule?: string | null): 1 | 2 | 4 {
  if (!schedule) return 2;

  const regex = /([2-7]+)[MTN]([1-6]+)/g;
  const matches = Array.from(schedule.matchAll(regex));

  if (matches.length === 0) return 2;

  const periodCounts = matches.map((m) => m[2].length);

  const maxPeriods = Math.max(...periodCounts);

  if (maxPeriods >= 4) return 4;
  if (maxPeriods === 1) return 1;
  return 2;
}

export interface CalculateAbsenceRiskParams {
  absences?: number | null;
  maxAbsences?: number | null;
  schedule?: string | null;
  hoursPerClass?: number | null;
}

export function calculateAbsenceRisk(
  params: CalculateAbsenceRiskParams,
): AbsenceStatus {
  const absences = Math.max(0, Number(params.absences) || 0);

  let hoursPerClass: 1 | 2 | 4 = 2;
  if (
    params.hoursPerClass === 1 ||
    params.hoursPerClass === 2 ||
    params.hoursPerClass === 4
  ) {
    hoursPerClass = params.hoursPerClass;
  } else {
    hoursPerClass = parseHoursPerClass(params.schedule);
  }

  const credits = parseCreditsFromSchedule(params.schedule);
  const calculatedMax = calculateMaxAbsences(credits, hoursPerClass);

  const providedMax =
    params.maxAbsences !== null &&
    params.maxAbsences !== undefined &&
    Number(params.maxAbsences) > 0
      ? Number(params.maxAbsences)
      : null;

  let maxAbsences =
    providedMax !== null && !(providedMax === 15 && credits !== 8)
      ? providedMax
      : calculatedMax;

  if (params.schedule && hoursPerClass === 4 && maxAbsences > calculatedMax) {
    maxAbsences = calculatedMax;
  }
  maxAbsences = Math.max(1, maxAbsences);

  const remainingAbsences = maxAbsences - absences;
  const percentageUsed = Math.round((absences / maxAbsences) * 100);

  if (absences > maxAbsences) {
    return {
      absences,
      maxAbsences,
      hoursPerClass,
      remainingAbsences,
      safeClassesToMiss: 0,
      classesUntilReproval: 0,
      percentageUsed,
      isAtRisk: true,
      isCritical: true,
      isExceeded: true,
      warningMessage: `Limite de 25% excedido (${absences}/${maxAbsences} faltas). Confira o lançamento no SIGAA e converse com o professor.`,
    };
  }

  const safeClassesToMiss = Math.max(0, remainingAbsences);

  const classesUntilReproval = Math.max(0, remainingAbsences + 1);

  const isCritical = absences > 0 && classesUntilReproval === 1;
  const isAtRisk = absences > 0 && classesUntilReproval <= 2;

  let warningMessage: string | undefined;
  if (isCritical) {
    warningMessage = `Atenção: Resta apenas 1 aula (${hoursPerClass}h) antes do limite de faltas.`;
  } else if (isAtRisk) {
    warningMessage = `Atenção: Restam apenas 2 aulas (${hoursPerClass}h cada) para atingir o limite de reprovação.`;
  }

  return {
    absences,
    maxAbsences,
    hoursPerClass,
    remainingAbsences,
    safeClassesToMiss,
    classesUntilReproval,
    percentageUsed,
    isAtRisk,
    isCritical,
    isExceeded: false,
    warningMessage,
  };
}

export type AbsenceNotificationStage = "critical" | "exceeded";

export interface AbsenceNotification {
  id: string;
  disciplineId: string;
  courseCode?: string;
  disciplineName: string;
  stage: AbsenceNotificationStage;
  absences: number;
  maxAbsences: number;
  hoursPerClass: 1 | 2 | 4;
}

export function getAbsenceCourseKey(discipline: Discipline): string {
  return discipline.sigaaCourse?.id || discipline.id;
}

export function evaluateAbsenceNotifications(
  disciplines: Discipline[],
  getOverride?: (discipline: Discipline) => number | null,
  dismissedIds?: ReadonlySet<string>,
): AbsenceNotification[] {
  const notifications: AbsenceNotification[] = [];

  for (const d of disciplines) {
    const override = getOverride ? getOverride(d) : null;
    let effectiveAbsences: number | undefined;
    if (override !== null && override !== undefined) {
      effectiveAbsences = override;
    } else {
      const rawSigaa = d.absences ?? d.sigaaCourse?.absences;
      if (rawSigaa !== undefined) {
        effectiveAbsences = convertSigaaHoursToClassAbsences(
          rawSigaa,
          d.schedule || d.sigaaCourse?.schedule,
        );
      }
    }

    if (effectiveAbsences === undefined) continue;

    const status = calculateAbsenceRisk({
      absences: effectiveAbsences,
      maxAbsences: d.maxAbsences ?? d.sigaaCourse?.maxAbsences,
      schedule: d.schedule || d.sigaaCourse?.schedule,
    });

    const stage: AbsenceNotificationStage | null = status.isExceeded
      ? "exceeded"
      : status.isCritical
        ? "critical"
        : null;

    if (!stage) continue;

    const courseKey = getAbsenceCourseKey(d);
    const id = `absence:${courseKey}:${stage}`;
    if (dismissedIds?.has(id)) continue;

    notifications.push({
      id,
      disciplineId: d.id,
      courseCode: d.code || undefined,
      disciplineName: d.name,
      stage,
      absences: status.absences,
      maxAbsences: status.maxAbsences,
      hoursPerClass: status.hoursPerClass,
    });
  }

  return notifications;
}
