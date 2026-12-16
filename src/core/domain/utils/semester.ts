/**
 * Utilitário centralizado para resolução dinâmica do semestre acadêmico vigente da UnB,
 * evitando strings fixas como "2026.1" ou "2026.2" espalhadas pela aplicação.
 */
export interface AcademicSemesterInfo {
  year: string;
  period: '1' | '2';
  /** Formato "YYYY.P" (ex.: "2026.2") */
  semester: string;
  /** Formato "YYYY-P" usado nas opções de select (ex.: "2026-2") */
  value: string;
  /** Rótulo legível (ex.: "2026 • 2º semestre") */
  label: string;
}

export function getDefaultAcademicSemester(now: Date = new Date()): AcademicSemesterInfo {
  const year = String(now.getFullYear());
  // Na UnB, o 1º semestre vai tipicamente até julho e o 2º semestre começa em julho/agosto
  const month = now.getMonth() + 1;
  const period: '1' | '2' = month <= 6 ? '1' : '2';

  return {
    year,
    period,
    semester: `${year}.${period}`,
    value: `${year}-${period}`,
    label: `${year} • ${period}º semestre`,
  };
}

const SEMESTER_RE = /^(\d{4})\.([12])$/;

/** Soma `n` semestres regulares a um código "AAAA.P" (ex.: "2027.2" + 1 = "2028.1"). */
export function addSemesters(semester: string, n: number): string {
  const match = SEMESTER_RE.exec(semester);
  if (!match) return semester;
  const index = Number(match[1]) * 2 + (Number(match[2]) - 1) + n;
  return `${Math.floor(index / 2)}.${(index % 2) + 1}`;
}

/** "AAAA.P" → número comparável (ano * 2 + período), ou undefined se inválido. */
export function semesterOrdinal(semester?: string): number | undefined {
  const match = semester ? SEMESTER_RE.exec(semester) : null;
  return match ? Number(match[1]) * 2 + (Number(match[2]) - 1) : undefined;
}

interface EstimateDiscipline {
  period?: string;
  workloadHours?: number;
  isCompleted: boolean;
  situation?: string;
}

export interface CompletionEstimate {
  /** Semestre provável de conclusão, "AAAA.P". */
  semester: string;
  /** Média de CH integralizada por semestre cursado. */
  averageHours: number;
}

/**
 * Estima o semestre de conclusão pela média de CH integralizada por semestre
 * cursado. Assume que as disciplinas matriculadas agora (MATR) serão concluídas.
 */
export function estimateCompletionSemester(
  disciplines: EstimateDiscipline[],
  remainingHours: number,
  now: Date = new Date(),
): CompletionEstimate | undefined {
  if (!(remainingHours > 0)) return undefined;

  const enrolledPeriods = new Set<string>();
  for (const d of disciplines) {
    const sit = (d.situation || '').trim().toUpperCase();
    const period = d.period && SEMESTER_RE.test(d.period) ? d.period : undefined;
    if (period && (sit === 'MATR' || sit === 'MATRICULADO')) {
      enrolledPeriods.add(period);
    }
  }

  const pastPeriods = new Set<string>();
  let completedHours = 0;
  let enrolledHours = 0;
  let enrolledPeriod: string | undefined;

  for (const d of disciplines) {
    const sit = (d.situation || '').trim().toUpperCase();
    const period = d.period && SEMESTER_RE.test(d.period) ? d.period : undefined;
    if (!period) continue;
    if (sit === 'MATR' || sit === 'MATRICULADO') {
      enrolledHours += d.workloadHours ?? 0;
      if (!enrolledPeriod || semesterOrdinal(period)! > semesterOrdinal(enrolledPeriod)!) {
        enrolledPeriod = period;
      }
      continue;
    }
    // Semestres com notas parciais (ainda com MATR) não entram como período concluído
    if (enrolledPeriods.has(period)) {
      if (d.isCompleted) {
        enrolledHours += d.workloadHours ?? 0;
      }
      continue;
    }
    pastPeriods.add(period);
    if (d.isCompleted) completedHours += d.workloadHours ?? 0;
  }

  if (pastPeriods.size === 0 || completedHours <= 0) return undefined;
  const averageHours = completedHours / pastPeriods.size;

  const semester = enrolledPeriod
    ? addSemesters(
        enrolledPeriod,
        Math.ceil(Math.max(0, remainingHours - enrolledHours) / averageHours),
      )
    : addSemesters(
        getDefaultAcademicSemester(now).semester,
        Math.ceil(remainingHours / averageHours) - 1,
      );

  return { semester, averageHours: Math.round(averageHours) };
}
