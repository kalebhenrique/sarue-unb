import { useState, useEffect, useCallback, useMemo, useRef, useDeferredValue } from 'react';
import { useContainer } from '../context/ContainerContext';
import { useCredentials } from './useCredentials';
import { useMyCourse } from './useMyCourse';
import { useFeed } from './useFeed';
import { toast } from '@/components/ui';
import { STORAGE_KEYS } from '@/lib/storage-keys';
import type {
  Department,
  SemesterOption,
  ScrapedDiscipline,
  ScrapedClass,
  ScheduleOption,
  SavedGrade,
  AcademicCalendar,
} from '@/core';
import {
  classMatchesAllowedShifts,
  deriveDefaultSemesters,
  evaluatePrerequisiteExpression,
  findBlockedDisciplines,
  findShiftBlockedDisciplines,
  generateAcronyms,
  isCalendarPastExtraordinaryEnrollment,
  isDisciplineGradedInProfile,
  normalizeAndSortSemestersDesc,
  parseCreditsFromSchedule,
  parseScheduleCode,
  slotKey,
} from '@/core';

// Listeners para atualização da grade entre telas
const gradeUpdateListeners = new Set<() => void>();
export function notifyGradeUpdate() {
  gradeUpdateListeners.forEach((fn) => fn());
}

// Cache em memória de disciplinas por depto-ano-período
interface CachedCatalogEntry {
  disciplines: ScrapedDiscipline[];
  isReference: boolean;
  referenceLabel: string | null;
}
const disciplinesCache = new Map<string, CachedCatalogEntry>();
const savedGradesCache = new Map<string, SavedGrade | null>();
let cachedSemestersList: SemesterOption[] | null = null;

export function resetGradeCache() {
  disciplinesCache.clear();
  savedGradesCache.clear();
  cachedSemestersList = null;
  notifyGradeUpdate();
}

// Assinatura estável do conteúdo da grade (ids ordenados) — comparações de "dirty"
const gradeSignature = (classes: ScrapedClass[]) =>
  classes.map((c) => c.id).sort().join('|');

// Top N de combinações mostradas — 200 opções viram ruído de navegação
const MAX_GRADE_OPTIONS = 10;

export type GradeViewMode = 'current' | 'plan';
export type CatalogTab = 'mandatory' | 'elective' | 'all';
export type ShiftCode = 'M' | 'T' | 'N';

export interface CurriculumDisciplineMeta {
  status: 'completed' | 'in_progress' | 'available' | 'locked';
  semester: number;
  isElective: boolean;
  workloadHours?: number;
  missingPrerequisites: string[];
}

function readSemesterStringMap(storageKey: string): Record<string, string[]> {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return {};
    const clean: Record<string, string[]> = {};
    for (const [sem, list] of Object.entries(parsed)) {
      if (Array.isArray(list)) {
        clean[sem] = list.filter((item): item is string => typeof item === 'string');
      }
    }
    return clean;
  } catch {
    return {};
  }
}

function writeSemesterStringSet(
  storageKey: string,
  semKey: string,
  values: ReadonlySet<string>,
): void {
  try {
    const map = readSemesterStringMap(storageKey);
    if (values.size === 0) {
      delete map[semKey];
    } else {
      map[semKey] = Array.from(values);
    }
    localStorage.setItem(storageKey, JSON.stringify(map));
  } catch {}
}

// Busca sem sensibilidade a acentos, maiúsculas ou pontuação ("calculo" acha "Cálculo")
const normalizeText = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

// Pré-índice em memória (WeakMap por disciplina) para evitar NFD + regex + generateAcronyms a cada tecla
interface DisciplineSearchMeta {
  codeNorm: string;
  nameNorm: string;
  acronymNorm: string | null;
  acronymsNorm: string[];
}
const disciplineSearchMetaCache = new WeakMap<ScrapedDiscipline, DisciplineSearchMeta>();

function getDisciplineSearchMeta(d: ScrapedDiscipline): DisciplineSearchMeta {
  const cached = disciplineSearchMetaCache.get(d);
  if (cached) return cached;
  const hasAcr = Boolean(d.acronym);
  const hasAcrs = Boolean(d.acronyms && d.acronyms.length > 0);
  const gen = hasAcr && hasAcrs ? null : generateAcronyms(d.name);
  const acr = d.acronym || gen?.acronym || null;
  const acrs = hasAcrs ? d.acronyms! : (gen?.acronyms ?? []);
  const meta: DisciplineSearchMeta = {
    codeNorm: normalizeText(d.code),
    nameNorm: normalizeText(d.name),
    acronymNorm: acr ? normalizeText(acr) : null,
    acronymsNorm: acrs.map(normalizeText),
  };
  disciplineSearchMetaCache.set(d, meta);
  return meta;
}

const matchesDiscipline = (d: ScrapedDiscipline, q: string): boolean => {
  const meta = getDisciplineSearchMeta(d);
  if (meta.codeNorm.includes(q)) return true;
  if (meta.nameNorm.includes(q)) return true;
  if (meta.acronymNorm && meta.acronymNorm === q) return true;

  for (const normAc of meta.acronymsNorm) {
    if (normAc === q) return true;
    if (q.length >= 2 && normAc.includes(q)) return true;
  }

  return false;
};

export const ALL_DEPARTMENTS_ITEM: Department = {
  id: 'ALL',
  name: 'Todos os departamentos (UnB Geral)',
};

const getDefaultPlanningPeriod = (): { year: string; period: string } => {
  const latest = normalizeAndSortSemestersDesc(deriveDefaultSemesters())[0];
  return { year: latest.year, period: latest.period };
};

// Período ativo da Grade, lido por outras telas sem montar o hook (ex.: autocomplete de currículo).
// Aceita períodos válidos (1, 2 ou 4 — férias de verão); corrige seleções legadas como '3'.
export function getActiveGradePeriod(): { year: string; period: string } {
  const fallback = getDefaultPlanningPeriod();
  try {
    const storedYear = localStorage.getItem('unb_grade_year');
    const storedPeriod = localStorage.getItem('unb_grade_period');
    return {
      year: storedYear && /^\d{4}$/.test(storedYear) ? storedYear : fallback.year,
      period:
        storedPeriod === '1' || storedPeriod === '2' || storedPeriod === '4'
          ? storedPeriod
          : fallback.period,
    };
  } catch {
    return fallback;
  }
}

export function useGrade() {
  const container = useContainer();

  const [departments, setDepartments] = useState<Department[]>([]);
  const [semesters, setSemesters] = useState<SemesterOption[]>(
    () =>
      cachedSemestersList ??
      normalizeAndSortSemestersDesc(deriveDefaultSemesters()),
  );

  // Sempre libera os 3 turnos após remover os checkboxes globais da toolbar
  const [selectedShifts, setSelectedShiftsState] = useState<ShiftCode[]>(['M', 'T', 'N']);

  const setSelectedShifts = useCallback((shifts: ShiftCode[]) => {
    const order: ShiftCode[] = ['M', 'T', 'N'];
    const normalized = order.filter((s) => shifts.includes(s));
    const next: ShiftCode[] = normalized.length > 0 ? normalized : ['M', 'T', 'N'];
    setSelectedShiftsState(next);
    try {
      localStorage.setItem('sarue_grade_shifts', JSON.stringify(next));
    } catch {}
  }, []);

  const toggleShift = useCallback(
    (shift: ShiftCode) => {
      const hasShift = selectedShifts.includes(shift);
      if (hasShift) {
        // Mantém ao menos 1 turno ativo para que a grade nunca fique vazia
        if (selectedShifts.length <= 1) return;
        setSelectedShifts(selectedShifts.filter((s) => s !== shift));
      } else {
        setSelectedShifts([...selectedShifts, shift]);
      }
    },
    [selectedShifts, setSelectedShifts],
  );

  // Sempre abre em "Todos os departamentos" — sem persistir a escolha de departamento
  const [selectedDeptId, setSelectedDeptIdState] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const [showCompleted, setShowCompleted] = useState<boolean>(false);

  const [year, setYearState] = useState<string>(
    () => cachedSemestersList?.[0]?.year ?? getDefaultPlanningPeriod().year,
  );

  const [period, setPeriodState] = useState<string>(
    () => cachedSemestersList?.[0]?.period ?? getDefaultPlanningPeriod().period,
  );

  const initialCacheEntry = disciplinesCache.get(`all-${year}-${period}`);
  const [allDisciplines, setAllDisciplines] = useState<ScrapedDiscipline[]>(
    () => initialCacheEntry?.disciplines ?? [],
  );
  const [hasCatalogSettled, setHasCatalogSettled] = useState<boolean>(() =>
    Boolean(initialCacheEntry),
  );

  const hasUserSelectedSemesterRef = useRef(false);
  const activeSemKeyRef = useRef(`${year}.${period}`);
  activeSemKeyRef.current = `${year}.${period}`;

  const initialSemKey = `${year}.${period}`;
  const hasCachedSavedGrade = savedGradesCache.has(initialSemKey);
  const matchingCache = savedGradesCache.get(initialSemKey) ?? null;
  const [savedGradeClasses, setSavedGradeClasses] = useState<ScrapedClass[] | null>(
    () => (matchingCache ? (matchingCache.selectedClasses ?? []) : null),
  );
  const [hasLoadedSavedGrade, setHasLoadedSavedGrade] = useState<boolean>(
    () => hasCachedSavedGrade,
  );
  const [editedClasses, setEditedClasses] = useState<ScrapedClass[]>(
    () => matchingCache?.selectedClasses ?? [],
  );
  const [hasUserEdited, setHasUserEdited] = useState<boolean>(false);
  const hasEditedGradeRef = useRef(false);
  const [conflicts, setConflicts] = useState<string[]>([]);

  const [scheduleOptions, setScheduleOptions] = useState<ScheduleOption[]>([]);
  const [currentOptionIndex, setCurrentOptionIndex] = useState<number>(0);

  const [isScraping, setIsScraping] = useState<boolean>(false);
  const [isSolving, setIsSolving] = useState<boolean>(false);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [isUsingReferenceCatalog, setIsUsingReferenceCatalog] = useState<boolean>(
    () => initialCacheEntry?.isReference ?? false,
  );
  const [referenceSemesterLabel, setReferenceSemesterLabel] = useState<string | null>(
    () => initialCacheEntry?.referenceLabel ?? null,
  );
  const [blockedDisciplineCodes, setBlockedDisciplineCodes] = useState<string[]>([]);
  const [shiftBlockedDisciplineCodes, setShiftBlockedDisciplineCodes] = useState<string[]>([]);

  const setSelectedDeptId = useCallback((id: string) => {
    setSelectedDeptIdState(id);
  }, []);

  const disciplines = useMemo(
    () =>
      selectedDeptId === 'ALL'
        ? allDisciplines
        : allDisciplines.filter((d) => d.departmentId === selectedDeptId),
    [allDisciplines, selectedDeptId],
  );

  const resetUnsavedTracking = useCallback(() => {
    hasEditedGradeRef.current = false;
    setHasUserEdited(false);
    setSavedGradeClasses(null);
    setHasLoadedSavedGrade(false);
    setEditedClasses([]);
    setScheduleOptions([]);
    setCurrentOptionIndex(0);
    setBlockedDisciplineCodes([]);
    setShiftBlockedDisciplineCodes([]);
  }, []);

  const setSemester = useCallback(
    (nextYear: string, nextPeriod: string) => {
      hasUserSelectedSemesterRef.current = true;
      if (nextYear === year && nextPeriod === period) return;
      activeSemKeyRef.current = `${nextYear}.${nextPeriod}`;
      resetUnsavedTracking();
      const cachedNext = disciplinesCache.get(`all-${nextYear}-${nextPeriod}`);
      setAllDisciplines(cachedNext?.disciplines ?? []);
      setHasCatalogSettled(Boolean(cachedNext));
      setYearState(nextYear);
      setPeriodState(nextPeriod);
      try {
        localStorage.setItem('unb_grade_year', nextYear);
        localStorage.setItem('unb_grade_period', nextPeriod);
      } catch {}
    },
    [year, period, resetUnsavedTracking],
  );

  const { allCredentials, hasCredentials } = useCredentials();
  const { profile, curriculum, flowchartData, isLoading: isProfileLoading } = useMyCourse();
  const { courses: feedCourses, isLoading: isFeedLoading } = useFeed();

  const [calendar, setCalendar] = useState<AcademicCalendar | null>(null);
  const [currentSemesterCalendar, setCurrentSemesterCalendar] = useState<AcademicCalendar | null>(null);
  const [isSemesterStarted, setIsSemesterStarted] = useState<boolean>(true);

  // Horários bloqueados, turmas fixadas (cadeado) e seleção de aba do catálogo por semestre
  const semKey = `${year}.${period}`;
  const [blockedSlots, setBlockedSlots] = useState<Set<string>>(() => {
    const map = readSemesterStringMap(STORAGE_KEYS.GRADE_BLOCKED_SLOTS);
    return new Set(map[`${year}.${period}`] ?? []);
  });
  const [lockedClassIds, setLockedClassIds] = useState<Set<string>>(() => {
    const map = readSemesterStringMap(STORAGE_KEYS.GRADE_LOCKED_CLASSES);
    return new Set(map[`${year}.${period}`] ?? []);
  });
  const [userSelectedCatalogTab, setUserSelectedCatalogTab] = useState<CatalogTab | null>(null);

  const [prevSemKey, setPrevSemKey] = useState(semKey);
  if (prevSemKey !== semKey) {
    setPrevSemKey(semKey);
    const blockedMap = readSemesterStringMap(STORAGE_KEYS.GRADE_BLOCKED_SLOTS);
    setBlockedSlots(new Set(blockedMap[semKey] ?? []));
    const lockedMap = readSemesterStringMap(STORAGE_KEYS.GRADE_LOCKED_CLASSES);
    setLockedClassIds(new Set(lockedMap[semKey] ?? []));
    setUserSelectedCatalogTab(null);
  }

  const updateBlockedSlots = useCallback(
    (updater: (prev: Set<string>) => Set<string>) => {
      setBlockedSlots((prev) => {
        const next = updater(prev);
        writeSemesterStringSet(STORAGE_KEYS.GRADE_BLOCKED_SLOTS, semKey, next);
        return next;
      });
    },
    [semKey],
  );

  const updateLockedClassIds = useCallback(
    (updater: (prev: Set<string>) => Set<string>) => {
      setLockedClassIds((prev) => {
        const next = updater(prev);
        writeSemesterStringSet(STORAGE_KEYS.GRADE_LOCKED_CLASSES, semKey, next);
        return next;
      });
    },
    [semKey],
  );

  const toggleLockedClass = useCallback(
    (classId: string) => {
      updateLockedClassIds((prev) => {
        const next = new Set(prev);
        if (next.has(classId)) next.delete(classId);
        else next.add(classId);
        return next;
      });
    },
    [updateLockedClassIds],
  );

  const clearLockedClasses = useCallback(() => {
    updateLockedClassIds(() => new Set());
  }, [updateLockedClassIds]);

  const toggleBlockedSlot = useCallback(
    (day: number, globalSlotIndex: number) => {
      const key = slotKey(day, globalSlotIndex);
      updateBlockedSlots((prev) => {
        const next = new Set(prev);
        if (next.has(key)) next.delete(key);
        else next.add(key);
        return next;
      });
    },
    [updateBlockedSlots],
  );

  const toggleBlockedDay = useCallback(
    (day: number) => {
      updateBlockedSlots((prev) => {
        const next = new Set(prev);
        const dayKeys = Array.from({ length: 15 }, (_, idx) => slotKey(day, idx));
        const allBlocked = dayKeys.every((k) => next.has(k));
        for (const k of dayKeys) {
          if (allBlocked) next.delete(k);
          else next.add(k);
        }
        return next;
      });
    },
    [updateBlockedSlots],
  );

  const clearBlockedSlots = useCallback(() => {
    updateBlockedSlots(() => new Set());
  }, [updateBlockedSlots]);

  const enrolledDisciplines = useMemo(() => {
    if (!profile) return [];
    return profile.completedDisciplines.filter((d) => d.situation === 'MATR');
  }, [profile]);

  const activeSigaaFeedCourses = useMemo(() => {
    const active = feedCourses.filter(
      (c) =>
        c.platform === 'sigaa' &&
        !isDisciplineGradedInProfile(
          {
            code: c.code,
            name: c.name,
            semester: c.semester,
            sigaaCourse: c,
            aprenderCourses: [],
            teamsCourses: [],
          },
          profile,
        ),
    );
    if (active.length <= 1) return active;

    const parsedSems = active
      .map((c) => c.semester?.trim())
      .filter((s): s is string => Boolean(s && /^\d{4}\.[1-4]$/.test(s)));
    if (parsedSems.length === 0) return active;

    parsedSems.sort((a, b) => {
      const [ya, pa] = a.split('.').map(Number);
      const [yb, pb] = b.split('.').map(Number);
      return yb - ya || pb - pa;
    });
    const latestSem = parsedSems[0];
    return active.filter((c) => !c.semester || c.semester.trim() === latestSem);
  }, [feedCourses, profile]);

  const currentSemesterInfo = useMemo(() => {
    const pickOption = (semStr?: string | null): SemesterOption | null => {
      const trimmed = semStr?.trim();
      if (!trimmed || !/^\d{4}\.[1-4]$/.test(trimmed)) return null;
      const [y, p] = trimmed.split('.');
      const existing = semesters.find((s) => s.year === y && s.period === p);
      if (existing) return existing;
      return {
        value: `${y}-${p}`,
        year: y,
        period: p,
        label: p === '4' ? `${y} • Férias de Verão` : `${y} • ${p}º semestre`,
        isCurrent: true,
      };
    };

    const feedSemOption = pickOption(activeSigaaFeedCourses[0]?.semester);
    if (feedSemOption) return feedSemOption;

    const enrolledPeriods = enrolledDisciplines
      .map((d) => d.period?.trim())
      .filter((s): s is string => Boolean(s && /^\d{4}\.[1-4]$/.test(s)))
      .sort((a, b) => {
        const [ya, pa] = a.split('.').map(Number);
        const [yb, pb] = b.split('.').map(Number);
        return yb - ya || pb - pa;
      });
    const enrolledSemOption = pickOption(enrolledPeriods[0]);
    if (enrolledSemOption) return enrolledSemOption;

    return (
      semesters.find((s) => s.isCurrent) ??
      semesters[semesters.length - 1] ??
      deriveDefaultSemesters()[0]
    );
  }, [semesters, activeSigaaFeedCourses, enrolledDisciplines]);

  const hasConnectedAccount = Boolean(allCredentials.sigaa || hasCredentials);
  const isMyCourseActive = Boolean(profile && (profile.completedDisciplines.length > 0 || profile.matricula));

  const currentEnrolledClasses = useMemo<ScrapedClass[]>(() => {
    const catalogMatchesCurrent =
      year === currentSemesterInfo.year && period === currentSemesterInfo.period;

    if (activeSigaaFeedCourses.length > 0) {
      const resolved: ScrapedClass[] = [];
      const codeByNormName = new Map<string, string>();
      for (const d of profile?.completedDisciplines ?? []) {
        const norm = normalizeText(d.name);
        if (norm && /^[A-Z]{2,5}\d{3,4}$/i.test(d.code.trim())) {
          codeByNormName.set(norm, d.code.trim().toUpperCase());
        }
      }
      if (curriculum) {
        for (const d of [
          ...(curriculum.mandatoryDisciplines ?? []),
          ...(curriculum.electiveDisciplines ?? []),
          ...(curriculum.complementaryDisciplines ?? []),
        ]) {
          const norm = normalizeText(d.name);
          if (norm && !codeByNormName.has(norm)) {
            codeByNormName.set(norm, d.code.trim().toUpperCase());
          }
        }
      }

      for (const fc of activeSigaaFeedCourses) {
        const rawCode = fc.code?.trim().toUpperCase() || '';
        const normName = normalizeText(fc.name);
        const resolvedCode = /^[A-Z]{2,5}\d{3,4}$/.test(rawCode)
          ? rawCode
          : (codeByNormName.get(normName) ?? rawCode);
        const turmaNum = fc.turma?.match(/(\d+[A-Z]?)$/i)?.[1] || '01';
        const sched = fc.schedule?.trim() || '';

        let matchedClass: ScrapedClass | undefined;
        if (catalogMatchesCurrent) {
          const scrapedDisc =
            allDisciplines.find((ad) => ad.code.toUpperCase() === resolvedCode) ??
            allDisciplines.find((ad) => normalizeText(ad.name) === normName);
          if (scrapedDisc && scrapedDisc.classes.length > 0) {
            if (sched) {
              const schedToken = sched.split(/\s+/)[0];
              matchedClass = scrapedDisc.classes.find(
                (c) => c.scheduleCode === sched || c.scheduleCode === schedToken,
              );
            }
            if (!matchedClass && fc.turma) {
              const normTurma = turmaNum.replace(/^0+/, '');
              matchedClass = scrapedDisc.classes.find(
                (c) => c.classCode === turmaNum || c.classCode.replace(/^0+/, '') === normTurma,
              );
            }
          }
        }

        if (matchedClass) {
          resolved.push(matchedClass);
        } else if (sched) {
          const slots = parseScheduleCode(sched);
          if (slots.length > 0) {
            resolved.push({
              id: `enrolled-${fc.id}`,
              disciplineCode: resolvedCode || fc.name,
              disciplineName: fc.name,
              classCode: turmaNum,
              teachers: fc.professor ? [fc.professor] : [],
              classroom: fc.classroom || 'A definir',
              scheduleCode: sched,
              scheduleDescription: sched,
              scheduleSlots: slots,
            });
          }
        }
      }

      if (resolved.length > 0) return resolved;
    }

    if (!enrolledDisciplines.length) return [];

    const resolved: ScrapedClass[] = [];

    for (const d of enrolledDisciplines) {
      const scrapedDisc = catalogMatchesCurrent
        ? allDisciplines.find((ad) => ad.code.toUpperCase() === d.code.toUpperCase())
        : undefined;

      const normCode = normalizeText(d.code);
      const normName = normalizeText(d.name);
      const matchedFeedCourse =
        feedCourses.find((c) => normalizeText(c.code) === normCode) ??
        feedCourses.find((c) => normalizeText(c.name) === normName) ??
        (() => {
          const partial = feedCourses.filter(
            (c) =>
              normalizeText(c.name).includes(normName) ||
              normName.includes(normalizeText(c.name))
          );
          return partial.length === 1 ? partial[0] : undefined;
        })();

      let matchedClass: ScrapedClass | undefined;

      if (scrapedDisc && scrapedDisc.classes.length > 0) {
        if (d.classCode) {
          const normTurma = d.classCode.replace(/^0+/, '');
          matchedClass = scrapedDisc.classes.find(
            (c) => c.classCode === d.classCode || c.classCode.replace(/^0+/, '') === normTurma
          );
        }

        if (!matchedClass && matchedFeedCourse?.schedule) {
          matchedClass = scrapedDisc.classes.find(
            (c) => c.scheduleCode === matchedFeedCourse.schedule
          );
        }
      }

      if (matchedClass) {
        resolved.push(matchedClass);
      } else if (matchedFeedCourse?.schedule) {
        const slots = parseScheduleCode(matchedFeedCourse.schedule);
        if (slots.length > 0) {
          resolved.push({
            id: `enrolled-${d.code}-${d.classCode || '01'}`,
            disciplineCode: d.code,
            disciplineName: d.name,
            classCode: d.classCode || '01',
            teachers: matchedFeedCourse.professor ? [matchedFeedCourse.professor] : [],
            classroom: matchedFeedCourse.classroom || 'A definir',
            scheduleCode: matchedFeedCourse.schedule,
            scheduleDescription: matchedFeedCourse.schedule,
            scheduleSlots: slots,
          });
        }
      }
    }

    return resolved;
  }, [
    activeSigaaFeedCourses,
    enrolledDisciplines,
    allDisciplines,
    feedCourses,
    profile,
    curriculum,
    year,
    period,
    currentSemesterInfo.year,
    currentSemesterInfo.period,
  ]);

  const currentEnrolledTotalHours = useMemo(() => {
    const workloadByCode = new Map<string, number>();
    const workloadByName = new Map<string, number>();
    for (const d of profile?.completedDisciplines ?? []) {
      if (typeof d.workloadHours === 'number' && d.workloadHours > 0) {
        workloadByCode.set(d.code.toUpperCase(), d.workloadHours);
        const norm = normalizeText(d.name);
        if (norm && !workloadByName.has(norm)) {
          workloadByName.set(norm, d.workloadHours);
        }
      }
    }
    for (const sem of flowchartData?.semesters ?? []) {
      for (const d of sem.disciplines) {
        const key = d.code.toUpperCase();
        if (!workloadByCode.has(key) && d.workloadHours > 0) {
          workloadByCode.set(key, d.workloadHours);
        }
        const norm = normalizeText(d.name);
        if (norm && !workloadByName.has(norm) && d.workloadHours > 0) {
          workloadByName.set(norm, d.workloadHours);
        }
      }
    }
    if (curriculum) {
      for (const d of [
        ...(curriculum.mandatoryDisciplines ?? []),
        ...(curriculum.electiveDisciplines ?? []),
        ...(curriculum.complementaryDisciplines ?? []),
      ]) {
        const key = d.code.toUpperCase();
        if (!workloadByCode.has(key) && d.workloadHours > 0) {
          workloadByCode.set(key, d.workloadHours);
        }
        const norm = normalizeText(d.name);
        if (norm && !workloadByName.has(norm) && d.workloadHours > 0) {
          workloadByName.set(norm, d.workloadHours);
        }
      }
    }

    let total = 0;
    const counted = new Set<string>();
    const items =
      activeSigaaFeedCourses.length > 0
        ? currentEnrolledClasses.map((cls) => ({
            code: cls.disciplineCode.toUpperCase(),
            name: cls.disciplineName,
            schedule: cls.scheduleCode,
          }))
        : enrolledDisciplines.map((d) => ({
            code: d.code.toUpperCase(),
            name: d.name,
            schedule: currentEnrolledClasses.find(
              (c) => c.disciplineCode.toUpperCase() === d.code.toUpperCase(),
            )?.scheduleCode,
          }));

    for (const item of items) {
      const dedupeKey = item.code || normalizeText(item.name);
      if (!dedupeKey || counted.has(dedupeKey)) continue;
      counted.add(dedupeKey);
      const exactHours =
        workloadByCode.get(item.code) ??
        workloadByName.get(normalizeText(item.name));
      if (exactHours !== undefined) {
        total += exactHours;
      } else if (item.schedule) {
        total += parseCreditsFromSchedule(item.schedule) * 15;
      }
    }
    return total;
  }, [
    profile,
    flowchartData,
    curriculum,
    activeSigaaFeedCourses.length,
    enrolledDisciplines,
    currentEnrolledClasses,
  ]);

  const hasEnrolledDisciplines =
    activeSigaaFeedCourses.length > 0 || enrolledDisciplines.length > 0;
  const [modeOverride, setModeOverride] = useState<GradeViewMode | null>(null);
  // Enquanto o profile não carregou, defaulta 'current' para não piscar a aba
  // "Montar Grade" antes de abrir em "Minha Grade" (usuário com grade ativa).
  const activeMode: GradeViewMode =
    modeOverride ?? (profile !== null && !hasEnrolledDisciplines ? 'plan' : 'current');
  const setActiveMode = useCallback((mode: GradeViewMode) => {
    setModeOverride(mode);
  }, []);

  // Carrega calendário acadêmico do semestre selecionado e do semestre corrente
  useEffect(() => {
    let isMounted = true;
    async function loadCalendar() {
      try {
        const [cal, started, curCal] = await Promise.all([
          container.useCases.getAcademicCalendar.getCalendar(year, period),
          container.useCases.getAcademicCalendar.isSemesterStarted(year, period),
          container.useCases.getAcademicCalendar.getCalendar(
            currentSemesterInfo.year,
            currentSemesterInfo.period,
          ),
        ]);
        if (isMounted) {
          setCalendar(cal);
          setIsSemesterStarted(started);
          setCurrentSemesterCalendar(curCal);
        }
      } catch {
        if (isMounted) {
          setIsSemesterStarted(true);
        }
      }
    }
    loadCalendar();
    return () => {
      isMounted = false;
    };
  }, [container, year, period, currentSemesterInfo.year, currentSemesterInfo.period]);

  const isCurrentSemesterLocked = useMemo(
    () => isCalendarPastExtraordinaryEnrollment(currentSemesterCalendar),
    [currentSemesterCalendar],
  );

  const isSelectedCurrentSemester =
    year === currentSemesterInfo.year && period === currentSemesterInfo.period;

  // Grade efetiva derivada: edição em curso > grade salva no SQLite > espelho das matrículas na janela extraordinária
  const baselineClasses = useMemo<ScrapedClass[]>(() => {
    if (savedGradeClasses !== null) return savedGradeClasses;
    if (
      !isCurrentSemesterLocked &&
      isSelectedCurrentSemester &&
      hasConnectedAccount &&
      isMyCourseActive &&
      currentEnrolledClasses.length > 0
    ) {
      return currentEnrolledClasses;
    }
    return [];
  }, [
    savedGradeClasses,
    isCurrentSemesterLocked,
    isSelectedCurrentSemester,
    hasConnectedAccount,
    isMyCourseActive,
    currentEnrolledClasses,
  ]);

  const selectedClasses = hasUserEdited ? editedClasses : baselineClasses;

  const toggleBlockedTimeRow = useCallback(
    (globalSlotIndex: number) => {
      const hasSaturdayClass = selectedClasses.some((c) =>
        c.scheduleSlots.some((s) => s.day === 7),
      );
      updateBlockedSlots((prev) => {
        const next = new Set(prev);
        const days = hasSaturdayClass ? [2, 3, 4, 5, 6, 7] : [2, 3, 4, 5, 6];
        const allBlocked = days.every((d) => next.has(slotKey(d, globalSlotIndex)));
        for (const d of days) {
          const k = slotKey(d, globalSlotIndex);
          if (allBlocked) next.delete(k);
          else next.add(k);
        }
        return next;
      });
    },
    [updateBlockedSlots, selectedClasses],
  );

  const savedSignature = useMemo(() => {
    if (!hasLoadedSavedGrade && savedGradeClasses === null) {
      return baselineClasses.length > 0 ? gradeSignature(baselineClasses) : null;
    }
    return gradeSignature(baselineClasses);
  }, [hasLoadedSavedGrade, savedGradeClasses, baselineClasses]);

  const isCurrentSemesterMode = useMemo(() => {
    if (hasUserEdited || isCurrentSemesterLocked || !isSelectedCurrentSemester) {
      return false;
    }
    if (currentEnrolledClasses.length === 0) return false;
    if (savedGradeClasses === null) {
      return hasConnectedAccount && isMyCourseActive;
    }
    return gradeSignature(savedGradeClasses) === gradeSignature(currentEnrolledClasses);
  }, [
    hasUserEdited,
    isCurrentSemesterLocked,
    isSelectedCurrentSemester,
    currentEnrolledClasses,
    savedGradeClasses,
    hasConnectedAccount,
    isMyCourseActive,
  ]);

  const [enrolledConflictsState, setEnrolledConflictsState] = useState<string[]>([]);
  useEffect(() => {
    if (currentEnrolledClasses.length < 2) return;
    let isMounted = true;
    container.useCases.solveSchedule
      .checkConflicts(currentEnrolledClasses)
      .then((found) => {
        if (isMounted) setEnrolledConflictsState(found);
      })
      .catch(() => {
        if (isMounted) setEnrolledConflictsState([]);
      });
    return () => {
      isMounted = false;
    };
  }, [currentEnrolledClasses, container]);
  const enrolledConflicts = currentEnrolledClasses.length < 2 ? [] : enrolledConflictsState;

  const hasSemesterAlert = Boolean(
    hasConnectedAccount && isMyCourseActive && isSemesterStarted && enrolledDisciplines.length > 0
  );

  // Carrega departamentos e semestres na montagem
  useEffect(() => {
    let isMounted = true;

    async function init() {
      try {
        const [depts, sems] = await Promise.all([
          container.useCases.getDepartments.execute(),
          container.useCases.getSemesters.execute().catch(() => []),
        ]);

        if (isMounted) {
          setDepartments([
            ALL_DEPARTMENTS_ITEM,
            ...depts.filter((d) => d.id !== 'ALL'),
          ]);
          const sortedSems = normalizeAndSortSemestersDesc(sems ?? []);
          if (sortedSems.length > 0) {
            cachedSemestersList = sortedSems;
            setSemesters(sortedSems);

            if (!hasUserSelectedSemesterRef.current && sortedSems[0]) {
              const latest = sortedSems[0];
              const latestKey = `${latest.year}.${latest.period}`;
              if (activeSemKeyRef.current !== latestKey) {
                activeSemKeyRef.current = latestKey;
                resetUnsavedTracking();
                const cachedLatest = disciplinesCache.get(
                  `all-${latest.year}-${latest.period}`,
                );
                setAllDisciplines(cachedLatest?.disciplines ?? []);
                setHasCatalogSettled(Boolean(cachedLatest));
                setYearState(latest.year);
                setPeriodState(latest.period);
                try {
                  localStorage.setItem('unb_grade_year', latest.year);
                  localStorage.setItem('unb_grade_period', latest.period);
                } catch {}
              }
            }
          }
        }
      } catch {
        // Inicialização com degradação elegante
      }
    }

    init();

    return () => {
      isMounted = false;
    };
  }, [container, resetUnsavedTracking]);

  // Carrega a grade salva do semestre apenas quando muda o semestre (ou há atualização externa)
  useEffect(() => {
    let isMounted = true;
    const targetSemKey = `${year}.${period}`;

    async function loadSemesterGrade() {
      try {
        const saved = await container.useCases.manageGrade.get(targetSemKey);
        if (!isMounted || activeSemKeyRef.current !== targetSemKey) return;
        savedGradesCache.set(targetSemKey, saved);
        setHasLoadedSavedGrade(true);
        setSavedGradeClasses(saved ? (saved.selectedClasses ?? []) : null);
        if (!hasEditedGradeRef.current) {
          setHasUserEdited(false);
        }
        setScheduleOptions([]);
        setCurrentOptionIndex(0);
      } catch (e) {
        console.warn('Erro ao carregar grade do semestre:', e);
      }
    }

    loadSemesterGrade();

    const listener = () => {
      const blockedMap = readSemesterStringMap(STORAGE_KEYS.GRADE_BLOCKED_SLOTS);
      setBlockedSlots(new Set(blockedMap[targetSemKey] ?? []));
      const lockedMap = readSemesterStringMap(STORAGE_KEYS.GRADE_LOCKED_CLASSES);
      setLockedClassIds(new Set(lockedMap[targetSemKey] ?? []));
      setSelectedShiftsState(['M', 'T', 'N']);
      hasEditedGradeRef.current = false;
      setHasUserEdited(false);
      loadSemesterGrade();
    };
    gradeUpdateListeners.add(listener);

    return () => {
      isMounted = false;
      gradeUpdateListeners.delete(listener);
    };
  }, [year, period, container]);

  // Mapa de departamentos para lookup O(1) de nomes
  const departmentsMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const d of departments) {
      map.set(d.id, d.name);
    }
    return map;
  }, [departments]);

  // Coleta todas as turmas da UnB com suporte a cache global em memória por semestre
  const loadedSemesterKeyRef = useRef<string | null>(
    initialCacheEntry ? `${year}-${period}` : null,
  );

  const fetchClasses = useCallback(
    async (y = year, p = period, force = false) => {
      const allKey = `all-${y}-${p}`;

      if (!force && disciplinesCache.has(allKey)) {
        const entry = disciplinesCache.get(allKey)!;
        loadedSemesterKeyRef.current = `${y}-${p}`;
        setIsUsingReferenceCatalog(entry.isReference);
        setReferenceSemesterLabel(entry.referenceLabel);
        setAllDisciplines(entry.disciplines);
        setHasCatalogSettled(true);
        return;
      }

      setIsScraping(true);
      setHasCatalogSettled(false);
      setCatalogError(null);
      setIsUsingReferenceCatalog(false);
      setReferenceSemesterLabel(null);
      try {
        let result = await container.useCases.scrapeClasses.execute('ALL', y, p);
        let usedRef = false;
        let refLabel: string | null = null;

        // Só recorre a catálogo de referência se o semestre realmente não possuir oferta publicada
        if (
          result.length === 0 &&
          (y !== currentSemesterInfo.year || p !== currentSemesterInfo.period)
        ) {
          const fallbackResult = await container.useCases.scrapeClasses.execute(
            'ALL',
            currentSemesterInfo.year,
            currentSemesterInfo.period,
          );
          if (fallbackResult.length > 0) {
            result = fallbackResult;
            usedRef = true;
            refLabel = `${currentSemesterInfo.year}.${currentSemesterInfo.period}`;
          }
        }

        if (activeSemKeyRef.current !== `${y}.${p}`) {
          return;
        }
        if (result.length > 0) {
          disciplinesCache.set(allKey, {
            disciplines: result,
            isReference: usedRef,
            referenceLabel: refLabel,
          });
        }
        loadedSemesterKeyRef.current = `${y}-${p}`;
        setIsUsingReferenceCatalog(usedRef);
        setReferenceSemesterLabel(refLabel);
        setAllDisciplines(result);
      } catch (err) {
        if (activeSemKeyRef.current !== `${y}.${p}`) {
          return;
        }
        setCatalogError(errMsg(err));
        toast.add({
          title: 'Não conseguimos carregar as turmas',
          description: 'Ocorreu um problema ao buscar o catálogo da UnB. Tente buscar de novo.',
          type: 'error',
          timeout: 6000,
        });
      } finally {
        if (activeSemKeyRef.current === `${y}.${p}`) {
          setIsScraping(false);
          setHasCatalogSettled(true);
        }
      }
    },
    [container, year, period, currentSemesterInfo.year, currentSemesterInfo.period]
  );

  // Carrega disciplinas ao alterar o semestre (filtro por departamento é derivado via useMemo)
  useEffect(() => {
    const currentSemKey = `${year}-${period}`;
    if (loadedSemesterKeyRef.current !== currentSemKey) {
      fetchClasses(year, period, false);
    }
  }, [year, period, fetchClasses]);

  // Recalcula conflitos sempre que as turmas selecionadas mudarem
  useEffect(() => {
    if (selectedClasses.length < 2) return;
    let isMounted = true;

    async function checkCurrentConflicts() {
      try {
        const found = await container.useCases.solveSchedule.checkConflicts(selectedClasses);
        if (isMounted) setConflicts(found);
      } catch {
        if (isMounted) setConflicts([]);
      }
    }

    checkCurrentConflicts();

    return () => {
      isMounted = false;
    };
  }, [selectedClasses, container]);
  const effectiveConflicts = useMemo(
    () => (selectedClasses.length < 2 ? [] : conflicts),
    [selectedClasses.length, conflicts],
  );

  // Executa busca ativa (ao pressionar Enter ou clicar no botão Buscar)
  const resetSearch = useCallback(() => {
    setSearchQuery('');
  }, []);

  // Metadados do fluxograma e da matriz curricular (obrigatórias + todas as optativas)
  const curriculumMetaByCode = useMemo(() => {
    const map = new Map<string, CurriculumDisciplineMeta>();

    const manualCompleted = new Set((profile?.manualCompletedCodes ?? []).map((c) => c.toUpperCase()));
    const manualUncompleted = new Set((profile?.manualUncompletedCodes ?? []).map((c) => c.toUpperCase()));
    const completedSet = new Set<string>();
    const inProgressSet = new Set<string>();
    for (const d of profile?.completedDisciplines ?? []) {
      const code = d.code.toUpperCase();
      if (d.isCompleted && !manualUncompleted.has(code)) {
        completedSet.add(code);
      } else if (d.situation === 'MATR' || d.situation === 'MATRICULADO') {
        inProgressSet.add(code);
      }
    }
    for (const code of manualCompleted) {
      completedSet.add(code);
      inProgressSet.delete(code);
    }
    for (const d of flowchartData?.electiveCompletedDisciplines ?? []) {
      const code = d.code.toUpperCase();
      if (!manualUncompleted.has(code)) {
        completedSet.add(code);
      }
    }

    const disciplineByCode = new Map<
      string,
      { name: string; equivalences: string[]; equivalencesRaw?: string }
    >();
    if (curriculum) {
      for (const d of [
        ...(curriculum.mandatoryDisciplines ?? []),
        ...(curriculum.electiveDisciplines ?? []),
        ...(curriculum.complementaryDisciplines ?? []),
      ]) {
        const upper = d.code.toUpperCase();
        if (!disciplineByCode.has(upper)) {
          disciplineByCode.set(upper, {
            name: d.name,
            equivalences: (d.equivalences ?? []).map((eq) => eq.toUpperCase()),
            equivalencesRaw: d.equivalencesRaw,
          });
        }
      }
    }

    const isCompletedOrEquivalent = (
      targetCode: string,
      equivalences: string[] = [],
      equivalencesRaw?: string,
    ): boolean => {
      const upper = targetCode.toUpperCase();
      if (manualUncompleted.has(upper)) return false;
      if (completedSet.has(upper)) return true;

      const cleanRaw = (equivalencesRaw ?? '').trim();
      if (cleanRaw && cleanRaw !== '-' && /\b[A-Z]{3}\d{4}\b/i.test(cleanRaw)) {
        const evalEquiv = evaluatePrerequisiteExpression(cleanRaw, [], (c) =>
          completedSet.has(c.toUpperCase()),
        );
        return evalEquiv.isSatisfied;
      }

      for (const eq of equivalences) {
        if (completedSet.has(eq.toUpperCase())) return true;
      }
      return false;
    };

    const getPrereqLabel = (prereqCode: string): string => {
      const upper = prereqCode.toUpperCase();
      const found = disciplineByCode.get(upper);
      return found?.name ? `${upper} (${found.name})` : upper;
    };

    if (flowchartData) {
      for (const sem of flowchartData.semesters) {
        for (const d of sem.disciplines) {
          map.set(d.code.toUpperCase(), {
            status: d.status,
            semester: d.level ?? sem.level ?? 99,
            isElective: d.nature === 'Optativa' || d.nature === 'Complementar',
            workloadHours: d.workloadHours,
            missingPrerequisites: d.missingPrerequisites ?? [],
          });
        }
      }
    }

    if (curriculum) {
      const registerFromCurriculum = (
        list: typeof curriculum.mandatoryDisciplines,
        isElective: boolean,
      ) => {
        for (const d of list ?? []) {
          const upper = d.code.toUpperCase();
          if (map.has(upper)) continue;

          const isCompleted = isCompletedOrEquivalent(
            upper,
            d.equivalences,
            d.equivalencesRaw,
          );
          const isInProgress = inProgressSet.has(upper);
          const evalPrereqs = evaluatePrerequisiteExpression(
            d.prerequisitesRaw,
            d.prerequisites ?? [],
            (code) => {
              const prereqObj = disciplineByCode.get(code.toUpperCase());
              return isCompletedOrEquivalent(
                code,
                prereqObj?.equivalences,
                prereqObj?.equivalencesRaw,
              );
            },
            getPrereqLabel,
          );

          const status: CurriculumDisciplineMeta['status'] = isCompleted
            ? 'completed'
            : isInProgress
              ? 'in_progress'
              : evalPrereqs.isSatisfied
                ? 'available'
                : 'locked';

          map.set(upper, {
            status,
            semester: d.level ?? 99,
            isElective,
            workloadHours: d.workloadHours,
            missingPrerequisites: status === 'locked' ? evalPrereqs.missing : [],
          });
        }
      };

      registerFromCurriculum(curriculum.mandatoryDisciplines, false);
      registerFromCurriculum(curriculum.electiveDisciplines, true);
      registerFromCurriculum(curriculum.complementaryDisciplines, true);
    }
    return map;
  }, [flowchartData, curriculum, profile]);

  const hasCourseProfile = curriculumMetaByCode.size > 0;

  const setCatalogTab = useCallback((tab: CatalogTab) => {
    setUserSelectedCatalogTab(tab);
  }, []);

  // Contagens e partições do catálogo (independentes da aba ativa)
  const { mandatoryList, electiveList, mandatoryCount, electiveCount, pool } = useMemo(() => {
    const rawPool = allDisciplines.length > 0 ? allDisciplines : disciplines;
    const allowedShiftSet = new Set<ShiftCode>(selectedShifts);
    const nextPool: ScrapedDiscipline[] =
      allowedShiftSet.size > 0 && allowedShiftSet.size < 3
        ? rawPool.reduce<ScrapedDiscipline[]>((acc, disc) => {
            const matchingClasses = disc.classes.filter((cls) =>
              classMatchesAllowedShifts(cls, allowedShiftSet),
            );
            if (matchingClasses.length > 0) {
              acc.push({ ...disc, classes: matchingClasses });
            }
            return acc;
          }, [])
        : rawPool;

    const nextMandatoryList: ScrapedDiscipline[] = [];
    const nextElectiveList: ScrapedDiscipline[] = [];
    let totalMandatoryCount = 0;
    let totalElectiveCount = 0;

    if (hasCourseProfile) {
      for (const d of rawPool) {
        const meta = curriculumMetaByCode.get(d.code.toUpperCase());
        if (!meta || (!showCompleted && meta.status === 'completed')) continue;
        if (meta.isElective) totalElectiveCount++;
        else totalMandatoryCount++;
      }

      for (const d of nextPool) {
        const meta = curriculumMetaByCode.get(d.code.toUpperCase());
        if (!meta || (!showCompleted && meta.status === 'completed')) continue;
        if (meta.isElective) {
          nextElectiveList.push(d);
        } else {
          nextMandatoryList.push(d);
        }
      }
    }

    return {
      mandatoryList: nextMandatoryList,
      electiveList: nextElectiveList,
      mandatoryCount: totalMandatoryCount,
      electiveCount: totalElectiveCount,
      pool: nextPool,
    };
  }, [
    allDisciplines,
    disciplines,
    hasCourseProfile,
    curriculumMetaByCode,
    selectedShifts,
    showCompleted,
  ]);

  // Aba derivada automaticamente quando o usuário ainda não escolheu uma manualmente
  // (evita abrir "Obrigatórias (0)" em semestres de férias como 2026.4)
  const catalogTab: CatalogTab = useMemo(() => {
    if (userSelectedCatalogTab) return userSelectedCatalogTab;
    if (!hasCourseProfile) return 'all';
    if (isScraping || allDisciplines.length === 0) return 'mandatory';
    if (mandatoryCount > 0) return 'mandatory';
    if (electiveCount > 0) return 'elective';
    return 'all';
  }, [
    userSelectedCatalogTab,
    hasCourseProfile,
    isScraping,
    allDisciplines.length,
    mandatoryCount,
    electiveCount,
  ]);

  // Lista filtrada pela aba do catálogo e busca
  const filteredDisciplines = useMemo(() => {
    const q = normalizeText(deferredSearchQuery);
    const statusWeight: Record<CurriculumDisciplineMeta['status'], number> = {
      available: 0,
      in_progress: 1,
      locked: 2,
      completed: 3,
    };

    const sortMandatory = (list: ScrapedDiscipline[]) =>
      [...list].sort((a, b) => {
        const ma = curriculumMetaByCode.get(a.code.toUpperCase());
        const mb = curriculumMetaByCode.get(b.code.toUpperCase());
        const sa = ma?.semester ?? 99;
        const sb = mb?.semester ?? 99;
        if (sa !== sb) return sa - sb;
        const wa = ma ? statusWeight[ma.status] : 9;
        const wb = mb ? statusWeight[mb.status] : 9;
        if (wa !== wb) return wa - wb;
        return a.name.localeCompare(b.name, 'pt-BR');
      });

    const sortElective = (list: ScrapedDiscipline[]) =>
      [...list].sort((a, b) => {
        const ma = curriculumMetaByCode.get(a.code.toUpperCase());
        const mb = curriculumMetaByCode.get(b.code.toUpperCase());
        const wa = ma ? statusWeight[ma.status] : 9;
        const wb = mb ? statusWeight[mb.status] : 9;
        if (wa !== wb) return wa - wb;
        return a.name.localeCompare(b.name, 'pt-BR');
      });

    if (catalogTab === 'mandatory') {
      const base = q ? mandatoryList.filter((d) => matchesDiscipline(d, q)) : mandatoryList;
      return sortMandatory(base);
    }
    if (catalogTab === 'elective') {
      const base = q ? electiveList.filter((d) => matchesDiscipline(d, q)) : electiveList;
      return sortElective(base);
    }
    const scoped =
      selectedDeptId === 'ALL' ? pool : pool.filter((d) => d.departmentId === selectedDeptId);
    if (!q) {
      return selectedDeptId === 'ALL' ? scoped.slice(0, 50) : scoped;
    }
    const inScope = scoped.filter((d) => matchesDiscipline(d, q));
    return inScope.length > 0 || selectedDeptId === 'ALL'
      ? inScope
      : pool.filter((d) => matchesDiscipline(d, q));
  }, [
    catalogTab,
    mandatoryList,
    electiveList,
    pool,
    curriculumMetaByCode,
    deferredSearchQuery,
    selectedDeptId,
  ]);

  // Adiciona ou remove turma
  const toggleClass = useCallback(
    (cls: ScrapedClass) => {
      hasEditedGradeRef.current = true;
      setHasUserEdited(true);

      // Se já existe outra turma da mesma disciplina, esta escolha a substitui —
      // a troca é explícita, nunca silenciosa.
      const replaced = selectedClasses.find(
        (c) => c.disciplineCode === cls.disciplineCode && c.id !== cls.id,
      );
      if (replaced) {
        toast.add({
          title: `Turma ${replaced.classCode} substituída`,
          description: `${cls.disciplineCode} agora tem a turma ${cls.classCode} na grade.`,
          type: 'info',
          timeout: 4500,
        });
      }

      // Ao remover ou trocar de turma da mesma disciplina, remove cadeado de turma anterior
      const removedIds = selectedClasses
        .filter((c) => c.disciplineCode === cls.disciplineCode)
        .map((c) => c.id);
      if (removedIds.length > 0) {
        updateLockedClassIds((prev) => {
          let changed = false;
          const next = new Set(prev);
          for (const id of removedIds) {
            if (next.delete(id)) changed = true;
          }
          return changed ? next : prev;
        });
      }

      const exists = selectedClasses.some((c) => c.id === cls.id);
      const next = exists
        ? selectedClasses.filter((c) => c.id !== cls.id)
        : [...selectedClasses.filter((c) => c.disciplineCode !== cls.disciplineCode), cls];
      setEditedClasses(next);
    },
    [selectedClasses, updateLockedClassIds],
  );

  const removeClass = useCallback(
    (classId: string) => {
      hasEditedGradeRef.current = true;
      setHasUserEdited(true);
      updateLockedClassIds((prev) => {
        if (!prev.has(classId)) return prev;
        const next = new Set(prev);
        next.delete(classId);
        return next;
      });
      setEditedClasses(selectedClasses.filter((c) => c.id !== classId));
    },
    [selectedClasses, updateLockedClassIds],
  );

  const clearGrade = useCallback(() => {
    hasEditedGradeRef.current = true;
    setHasUserEdited(true);
    clearLockedClasses();
    setEditedClasses([]);
    setScheduleOptions([]);
    setCurrentOptionIndex(0);
  }, [clearLockedClasses]);

  const discardChanges = useCallback(() => {
    hasEditedGradeRef.current = false;
    setHasUserEdited(false);
    setScheduleOptions([]);
    setCurrentOptionIndex(0);
    setBlockedDisciplineCodes([]);
    setShiftBlockedDisciplineCodes([]);
  }, []);

  // Gerador automático de combinações sem conflito
  const generateCombinations = useCallback(
    async (
      preferenceShifts?: 'M' | 'T' | 'N' | readonly ('M' | 'T' | 'N')[],
      options?: { ignoreBlockedSlots?: boolean; ignoreLockedClasses?: boolean },
    ) => {
      if (selectedClasses.length === 0) {
        toast.add({
          title: 'Selecione disciplinas',
          description: 'Escolha ao menos uma turma para gerar combinações.',
          type: 'warning',
          timeout: 5000,
        });
        return 0;
      }

      setIsSolving(true);
      setBlockedDisciplineCodes([]);
      setShiftBlockedDisciplineCodes([]);

      try {
        const effectiveLockedIds = options?.ignoreLockedClasses
          ? new Set<string>()
          : new Set(
              selectedClasses
                .filter((c) => lockedClassIds.has(c.id))
                .map((c) => c.id),
            );
        const lockedDiscCodes = new Set(
          selectedClasses
            .filter((c) => effectiveLockedIds.has(c.id))
            .map((c) => c.disciplineCode),
        );

        // Para disciplinas com turma fixada (cadeado), inclui APENAS a turma fixada;
        // para as demais, busca todas as turmas disponíveis na base completa.
        const unlockedCodes = new Set(
          selectedClasses
            .filter((c) => !lockedDiscCodes.has(c.disciplineCode))
            .map((c) => c.disciplineCode),
        );
        const candidateClasses: ScrapedClass[] = selectedClasses.filter((c) =>
          effectiveLockedIds.has(c.id),
        );

        const poolSource = allDisciplines.length > 0 ? allDisciplines : disciplines;
        for (const disc of poolSource) {
          if (unlockedCodes.has(disc.code)) {
            candidateClasses.push(...disc.classes);
          }
        }

        // Garante fallback caso uma disciplina destravada ainda não esteja no catálogo local
        const coveredCodes = new Set(candidateClasses.map((c) => c.disciplineCode));
        for (const c of selectedClasses) {
          if (!coveredCodes.has(c.disciplineCode)) {
            candidateClasses.push(c);
          }
        }

        const pool = candidateClasses.length > 0 ? candidateClasses : selectedClasses;
        const effectiveBlocked = options?.ignoreBlockedSlots ? undefined : blockedSlots;

        if (effectiveBlocked && effectiveBlocked.size > 0) {
          const blockedCodes = findBlockedDisciplines(pool, effectiveBlocked);
          if (blockedCodes.length > 0) {
            setBlockedDisciplineCodes(blockedCodes);
            setScheduleOptions([]);
            setCurrentOptionIndex(0);
            return 0;
          }
        }

        if (Array.isArray(preferenceShifts) && preferenceShifts.length > 0 && preferenceShifts.length < 3) {
          const afterBlocked =
            effectiveBlocked && effectiveBlocked.size > 0
              ? pool.filter(
                  (cls) =>
                    !cls.scheduleSlots.some((s) =>
                      effectiveBlocked.has(slotKey(s.day, s.globalSlotIndex)),
                    ),
                )
              : pool;
          const unlockedAfterBlocked =
            effectiveLockedIds.size > 0
              ? afterBlocked.filter((cls) => !effectiveLockedIds.has(cls.id))
              : afterBlocked;
          const shiftBlocked = findShiftBlockedDisciplines(unlockedAfterBlocked, preferenceShifts);
          if (shiftBlocked.length > 0) {
            setShiftBlockedDisciplineCodes(shiftBlocked);
            setScheduleOptions([]);
            setCurrentOptionIndex(0);
            return 0;
          }
        }

        const solverOptions = await container.useCases.solveSchedule.execute(
          pool,
          preferenceShifts,
          effectiveBlocked,
          effectiveLockedIds.size > 0 ? effectiveLockedIds : undefined,
        );

        // Corta no top N: ranqueia pelo score do solver e mantém só as melhores opções.
        const ranked = [...solverOptions].sort((a, b) => b.score - a.score);
        const best = ranked.slice(0, MAX_GRADE_OPTIONS);

        setScheduleOptions(best);
        setCurrentOptionIndex(0);

        if (best.length > 0) {
          hasEditedGradeRef.current = true;
          setHasUserEdited(true);
          setEditedClasses(best[0].classes);
          toast.add({
            description:
              best.length === 1
                ? 'Gerada 1 opção sem conflito. Ela já está na grade.'
                : ranked.length > MAX_GRADE_OPTIONS
                  ? `${ranked.length} opções sem conflito — exibindo as ${MAX_GRADE_OPTIONS} melhores de acordo com sua preferência. Opção 1 na grade.`
                  : `Geradas ${best.length} opções sem conflito. Exibindo a opção 1.`,
            type: 'success',
            timeout: 4500,
          });
          return best.length;
        }
        return 0;
      } catch (err) {
        toast.add({
          title: 'Erro ao gerar grade',
          description: errMsg(err),
          type: 'error',
          timeout: 7000,
        });
        return 0;
      } finally {
        setIsSolving(false);
      }
    },
    [container, selectedClasses, allDisciplines, disciplines, blockedSlots, lockedClassIds]
  );

  const applyOption = useCallback(
    (index: number) => {
      if (index >= 0 && index < scheduleOptions.length) {
        hasEditedGradeRef.current = true;
        setHasUserEdited(true);
        setCurrentOptionIndex(index);
        setEditedClasses(scheduleOptions[index].classes);
      }
    },
    [scheduleOptions]
  );

  const applySuggestedClasses = useCallback(
    (nextClasses: ScrapedClass[], count: number, suggestionNumber: number) => {
      hasEditedGradeRef.current = true;
      setHasUserEdited(true);
      clearLockedClasses();
      setEditedClasses(nextClasses);
      setScheduleOptions([]);
      setCurrentOptionIndex(0);
      toast.add({
        title: `Sugestão ${suggestionNumber} aplicada`,
        description: `${count} ${count === 1 ? 'disciplina definida' : 'disciplinas definidas'} na grade.`,
        type: 'success',
        timeout: 4500,
      });
    },
    [clearLockedClasses],
  );

  // Indicador "Não salva": só acende após ação explícita do usuário E diferença real do snapshot salvo
  const isDirty = useMemo(() => {
    if (!hasUserEdited || savedSignature === null) return false;
    return gradeSignature(selectedClasses) !== savedSignature;
  }, [hasUserEdited, selectedClasses, savedSignature]);

  // Salvar no SQLite (grade vazia também é salvable: persiste o estado "sem grade")
  const saveGrade = useCallback(async () => {
    setIsSaving(true);
    try {
      const grade: SavedGrade = {
        id: `grade-${year}-${period}`,
        name: `Grade ${year}.${period}`,
        semester: `${year}.${period}`,
        selectedClasses,
        updatedAt: new Date().toISOString(),
      };

      await container.useCases.manageGrade.save(grade);
      savedGradesCache.set(grade.semester, grade);
      hasEditedGradeRef.current = false;
      setHasLoadedSavedGrade(true);
      setSavedGradeClasses(selectedClasses);
      setHasUserEdited(false);
      if (effectiveConflicts.length > 0) {
        toast.add({
          title: 'Grade salva com conflitos',
          description: `${effectiveConflicts.length} ${effectiveConflicts.length === 1 ? 'conflito segue' : 'conflitos seguem'} na grade — resolva antes da matrícula se possível.`,
          type: 'warning',
          timeout: 6000,
        });
      } else {
        toast.add({
          title: 'Grade salva',
          description: 'Salva no seu computador para este semestre.',
          type: 'success',
          timeout: 4000,
        });
      }
      return true;
    } catch (err) {
      toast.add({
        title: 'Erro ao salvar grade',
        description: errMsg(err),
        type: 'error',
        timeout: 7000,
      });
      return false;
    } finally {
      setIsSaving(false);
    }
  }, [container, selectedClasses, year, period, effectiveConflicts]);

  // Envia disciplina para a grade do semestre adequado
  const sendDisciplineToGrade = useCallback(
    async (code: string, name: string) => {
      await sendDisciplineToGradeAction(container, code, name);
    },
    [container]
  );

  return {
    departments,
    departmentsMap,
    semesters,
    selectedDeptId,
    setSelectedDeptId,
    year,
    period,
    setSemester,
    disciplines,
    allDisciplines,
    filteredDisciplines,
    mandatoryCount,
    electiveCount,
    searchQuery,
    setSearchQuery,
    resetSearch,
    selectedClasses,
    conflicts: effectiveConflicts,
    scheduleOptions,
    currentOptionIndex,
    isScraping,
    isSolving,
    isSaving,
    catalogError,
    isDirty,
    fetchClasses,
    toggleClass,
    removeClass,
    clearGrade,
    generateCombinations,
    applyOption,
    applySuggestedClasses,
    saveGrade,
    discardChanges,
    calendar,
    currentSemesterInfo,
    currentSemesterCalendar,
    isCurrentSemesterLocked,
    activeMode,
    setActiveMode,
    hasEnrolledDisciplines,
    isProfileLoading,
    isCurrentGradeLoading:
      isProfileLoading ||
      (hasEnrolledDisciplines &&
        currentEnrolledClasses.length === 0 &&
        (isFeedLoading || !hasCatalogSettled)),
    isSavedGradeLoading: !hasLoadedSavedGrade,
    enrolledConflicts,
    hasCourseProfile,
    catalogTab,
    setCatalogTab,
    showCompleted,
    setShowCompleted,
    curriculumMetaByCode,
    isUsingReferenceCatalog,
    referenceSemesterLabel,
    blockedSlots,
    toggleBlockedSlot,
    toggleBlockedDay,
    toggleBlockedTimeRow,
    clearBlockedSlots,
    lockedClassIds,
    toggleLockedClass,
    clearLockedClasses,
    selectedShifts,
    setSelectedShifts,
    toggleShift,
    blockedDisciplineCodes,
    shiftBlockedDisciplineCodes,
    isSemesterStarted,
    hasSemesterAlert,
    isCurrentSemesterMode,
    currentEnrolledClasses,
    currentEnrolledTotalHours,
    // Contagem honesta: turmas que a grade recebe de fato, não disciplinas cadastradas
    enrolledCount: currentEnrolledClasses.length,
    sendDisciplineToGrade,
  };
}

export async function sendDisciplineToGradeAction(
  container: ReturnType<typeof useContainer>,
  code: string,
  name: string,
  onOpenGrade?: () => void,
) {
  try {
    const [calendars, availableSems] = await Promise.all([
      container.useCases.getAcademicCalendar.execute(),
      container.useCases.getSemesters.execute().catch(() => []),
    ]);
    const currentCal = calendars.find((c) => c.isCurrent) || calendars[0];
    const currentSemOption = availableSems.find((s) => s.isCurrent) || deriveDefaultSemesters()[0];
    const now = new Date();

    const isDateInRange = (period?: { inicio: string; fim: string }) => {
      if (!period?.inicio || !period?.fim) return false;
      const start = new Date(`${period.inicio}T00:00:00`).getTime();
      const end = new Date(`${period.fim}T23:59:59`).getTime();
      const current = now.getTime();
      return current >= start && current <= end;
    };

    const isEnrolling =
      isDateInRange(currentCal?.periodoMatricula) ||
      isDateInRange(currentCal?.periodoRematricula) ||
      isDateInRange(currentCal?.periodoMatriculaExtraordinaria);

    const isStarted = currentCal
      ? await container.useCases.getAcademicCalendar.isSemesterStarted(currentCal.year, currentCal.period, now)
      : true;

    let targetYear = currentCal?.year || currentSemOption.year;
    let targetPeriod = currentCal?.period || currentSemOption.period;

    // Se o semestre atual já começou e não está no período de matrículas/rematrícula, planeja para o próximo semestre!
    if (isStarted && !isEnrolling) {
      if (targetPeriod === '1') {
        targetPeriod = '2';
      } else {
        targetYear = String(parseInt(targetYear, 10) + 1);
        targetPeriod = '1';
      }
    }

    const targetSemester = `${targetYear}.${targetPeriod}`;

    // Busca apenas a disciplina desejada por código em Rust (~2 KB vs 7.4 MB)
    let foundClasses: ScrapedClass[] = [];
    try {
      const disciplines = await container.useCases.scrapeClasses.getByCodes(
        [code],
        targetYear,
        targetPeriod,
      );
      const matched = disciplines.find((d) => d.code.toUpperCase() === code.toUpperCase());
      if (matched && matched.classes.length > 0) {
        foundClasses = matched.classes;
      }
    } catch {}

    if (foundClasses.length === 0) {
      toast.add({
        title: 'Sem turmas ofertadas',
        description: `${code} - ${name} não possui turmas ofertadas em ${targetSemester}.`,
        type: 'warning',
        timeout: 6000,
      });
      return;
    }

    const selectedClass: ScrapedClass = foundClasses[0];

    const existingGrade = await container.useCases.manageGrade.get(targetSemester);
    const existingClasses = existingGrade?.selectedClasses || [];
    const updatedClasses = [
      ...existingClasses.filter((c) => c.disciplineCode.toUpperCase() !== code.toUpperCase()),
      selectedClass,
    ];

    const savedGrade: SavedGrade = {
      id: `grade-${targetYear}-${targetPeriod}`,
      name: `Grade ${targetSemester}`,
      semester: targetSemester,
      selectedClasses: updatedClasses,
      updatedAt: new Date().toISOString(),
    };
    await container.useCases.manageGrade.save(savedGrade);
    savedGradesCache.set(targetSemester, savedGrade);

    notifyGradeUpdate();

    toast.add({
      title: 'Enviada para o Montar Grade!',
      description: `${code} - ${name} foi adicionada ao planejamento de ${targetSemester}.`,
      type: 'success',
      timeout: onOpenGrade ? 8000 : 4500,
      ...(onOpenGrade
        ? {
            actionProps: {
              children: 'Ver grade',
              onClick: () => {
                onOpenGrade();
              },
            },
          }
        : {}),
    });
  } catch (e) {
    console.error('Erro ao enviar disciplina para grade:', e);
    toast.add({
      title: 'Erro ao enviar disciplina',
      description: 'Não foi possível adicionar a disciplina ao Montar Grade.',
      type: 'error',
    });
  }
}

function errMsg(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
