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
      label: `${currentYear} • ${currentPeriod}º semestre`,
      isCurrent: true,
    },
    {
      value: `${nextYear}-${nextPeriod}`,
      year: nextYear,
      period: nextPeriod,
      label: `${nextYear} • ${nextPeriod}º semestre`,
      isCurrent: false,
    },
  ];
}

export function normalizeAndSortSemestersDesc(
  list: SemesterOption[],
): SemesterOption[] {
  return [...list]
    .filter((s) => s.period === "1" || s.period === "2" || s.period === "4")
    .sort(
      (a, b) => Number(b.year) - Number(a.year) || Number(b.period) - Number(a.period),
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
