import type { AcademicCalendar } from "./academic-calendar";
import { getBrasiliaTodayIso } from "../utils/ru-menu-formatter";

export function formatSemesterLabel(year: string, period: string): string {
  return period === "4"
    ? `${year} • Férias de Verão`
    : `${year} • ${period}º semestre`;
}

/**
 * Semestre corrente usado nos cruzamentos com o SIGAA quando `semesters.json` ainda
 * não está disponível em memória.
 */
export function deriveDefaultSemesters(
  refDate: Date = new Date(),
): SemesterOption[] {
  const y = refDate.getFullYear();
  const isFirstHalf = refDate.getMonth() < 6;

  const currentYear = String(y);
  const currentPeriod = isFirstHalf ? "1" : "2";
  const nextYear = String(isFirstHalf ? y : y + 1);
  const nextPeriod = isFirstHalf ? "2" : "1";

  return [
    {
      value: `${currentYear}-${currentPeriod}`,
      year: currentYear,
      period: currentPeriod,
      label: formatSemesterLabel(currentYear, currentPeriod),
      isCurrent: true,
    },
    {
      value: `${nextYear}-${nextPeriod}`,
      year: nextYear,
      period: nextPeriod,
      label: formatSemesterLabel(nextYear, nextPeriod),
      isCurrent: false,
    },
  ];
}

export function compareSemestersAsc(
  a: Pick<SemesterOption, "year" | "period">,
  b: Pick<SemesterOption, "year" | "period">,
): number {
  return Number(a.year) - Number(b.year) || Number(a.period) - Number(b.period);
}

export function sortSemestersAsc(list: SemesterOption[]): SemesterOption[] {
  return [...list]
    .filter((s) => s.period === "1" || s.period === "2" || s.period === "4")
    .sort(compareSemestersAsc);
}

export function normalizeAndSortSemestersDesc(
  list: SemesterOption[],
): SemesterOption[] {
  return [...list]
    .filter((s) => s.period === "1" || s.period === "2" || s.period === "4")
    .sort((a, b) => compareSemestersAsc(b, a));
}

function getCalendarEndIso(cal?: AcademicCalendar): string | null {
  return cal?.periodoLetivo?.fim || cal?.periodoAulas?.fim || null;
}

export function reconcilePlanningSemesters(
  rawSemesters: SemesterOption[],
  calendars: AcademicCalendar[] = [],
  refDate: Date = new Date(),
): SemesterOption[] {
  const todayIso = getBrasiliaTodayIso(refDate);
  const validPeriod = (p: string) => p === "1" || p === "2" || p === "4";

  const calByKey = new Map<string, AcademicCalendar>();
  for (const cal of calendars) {
    if (!validPeriod(cal.period)) continue;
    calByKey.set(`${cal.year}-${cal.period}`, cal);
  }

  const byKey = new Map<string, SemesterOption>();
  for (const s of rawSemesters) {
    if (!validPeriod(s.period)) continue;
    const key = `${s.year}-${s.period}`;
    const prev = byKey.get(key);
    byKey.set(key, {
      value: key,
      year: s.year,
      period: s.period,
      label: formatSemesterLabel(s.year, s.period),
      isCurrent: Boolean(prev?.isCurrent || s.isCurrent),
      hasClasses: s.hasClasses ?? prev?.hasClasses,
    });
  }

  // Recupera períodos ativos/futuros do calendário oficial (ex.: 2026.4 em jan/2027)
  // mesmo que um semesters.json desatualizado os tenha omitido na virada de ano.
  for (const [key, cal] of calByKey.entries()) {
    const endIso = getCalendarEndIso(cal);
    if (!endIso || todayIso > endIso) continue;
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, {
        value: key,
        year: cal.year,
        period: cal.period,
        label: formatSemesterLabel(cal.year, cal.period),
        isCurrent: Boolean(cal.isCurrent),
        hasClasses: true,
      });
    } else if (existing.hasClasses === undefined) {
      existing.hasClasses = true;
    }
  }

  const allEntries = sortSemestersAsc(Array.from(byKey.values()));
  if (allEntries.length === 0) {
    return [deriveDefaultSemesters(refDate)[0]];
  }

  const currentRef =
    allEntries.find((s) => s.isCurrent) ?? deriveDefaultSemesters(refDate)[0];
  const hasCalendars = calByKey.size > 0;

  const filtered = allEntries.filter((s) => {
    if (s.hasClasses === false) return false;
    const key = `${s.year}-${s.period}`;
    const cal = calByKey.get(key);

    if (s.hasClasses === undefined) {
      if (hasCalendars) {
        if (s.period === "4" && !cal && !s.isCurrent) return false;
        if (!cal && !s.isCurrent && compareSemestersAsc(s, currentRef) > 0) {
          return false;
        }
      } else if (s.period === "4" && !s.isCurrent) {
        const y = Number(s.year);
        const nowY = refDate.getFullYear();
        if (y > nowY || (y === nowY && refDate.getMonth() < 9)) return false;
      }
    }

    return true;
  });

  const nonEnded = filtered.filter((s) => {
    const cal = calByKey.get(`${s.year}-${s.period}`);
    const endIso = getCalendarEndIso(cal);
    return !endIso || todayIso <= endIso;
  });

  if (nonEnded.length > 0) return nonEnded;
  if (filtered.length > 0) return filtered;
  return allEntries;
}

export function pickDefaultPlanningSemester(
  semesters: SemesterOption[],
  calendars: AcademicCalendar[] = [],
  refDate: Date = new Date(),
): SemesterOption {
  const ordered = sortSemestersAsc(semesters);
  if (ordered.length === 0) {
    return deriveDefaultSemesters(refDate)[0];
  }

  const todayIso = getBrasiliaTodayIso(refDate);
  const calByKey = new Map<string, AcademicCalendar>();
  for (const cal of calendars) {
    calByKey.set(`${cal.year}-${cal.period}`, cal);
  }

  const isOpenForEnrollment = (sem: SemesterOption): boolean => {
    const cal = calByKey.get(`${sem.year}-${sem.period}`);
    if (!cal) return true;
    const extraEnd = cal.periodoMatriculaExtraordinaria?.fim;
    if (extraEnd) return todayIso <= extraEnd;
    const classesStart = cal.periodoAulas?.inicio;
    if (classesStart) return todayIso <= classesStart;
    const endIso = getCalendarEndIso(cal);
    if (endIso) return todayIso <= endIso;
    return true;
  };

  const firstOpen = ordered.find(isOpenForEnrollment);
  if (firstOpen) return firstOpen;

  return (
    ordered.find((s) => s.isCurrent) ??
    ordered[ordered.length - 1] ??
    deriveDefaultSemesters(refDate)[0]
  );
}

const _initialCurrentSemester = deriveDefaultSemesters()[0];
export const SIGAA_CURRENT_SEMESTER = {
  year: _initialCurrentSemester.year,
  period: _initialCurrentSemester.period,
};

export interface Department {
  id: string;
  name: string;
}

export interface ScheduleSlot {
  day: number; // 2..=7 (2 = Seg, 3 = Ter, 4 = Qua, 5 = Qui, 6 = Sex, 7 = Sab)
  dayName: string;
  shift: "M" | "T" | "N";
  period: number;
  timeRange: string;
  globalSlotIndex: number; // 0..=14
}

export interface ScrapedClass {
  id: string;
  disciplineCode: string;
  disciplineName: string;
  classCode: string;
  teachers: string[];
  classroom: string;
  scheduleCode: string;
  scheduleDescription?: string;
  dateRange?: string;
  scheduleSlots: ScheduleSlot[];
  vacancies?: number;
  occupied?: number;
}

export interface SemesterOption {
  value: string;
  year: string;
  period: string;
  label: string;
  isCurrent?: boolean;
  hasClasses?: boolean;
}

export interface ScrapedDiscipline {
  code: string;
  name: string;
  departmentId: string;
  classes: ScrapedClass[];
  acronym?: string;
  acronyms?: string[];
}

export interface ProfessorDegree {
  level: string;
  startYear?: string;
  endYear?: string;
  course?: string;
  institution?: string;
}

export interface ProfessorTaughtDiscipline {
  semester: string;
  code: string;
  name?: string;
  occurrences: number;
}

export interface ScrapedProfessor {
  id: string;
  siape?: string;
  name: string;
  departmentId: string;
  departmentName: string;
  departmentIds: string[];
  disciplineCodes: string[];
  photoUrl?: string;
  sigaaUrl?: string;
  lattesUrl?: string;
  email?: string;
  description?: string;
  interests?: string;
  education?: ProfessorDegree[];
  taughtDisciplines?: ProfessorTaughtDiscipline[];
}

export interface ScheduleOption {
  id: string;
  classes: ScrapedClass[];
  hasConflict: boolean;
  conflicts: string[];
  score: number;
}

export interface SavedGrade {
  id: string;
  name: string;
  semester: string;
  selectedClasses: ScrapedClass[];
  updatedAt: string;
}
