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
  findBlockedDisciplines,
  findShiftBlockedDisciplines,
  generateAcronyms,
  isCalendarPastExtraordinaryEnrollment,
  normalizeAndSortSemestersDesc,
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

// Cache da última grade salva para restauração instantânea ao revisitar a tela
let savedGradeCache: SavedGrade | null = null;

export function resetGradeCache() {
  disciplinesCache.clear();
  savedGradeCache = null;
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

const matchesDiscipline = (d: ScrapedDiscipline, q: string): boolean => {
  if (normalizeText(d.code).includes(q)) return true;
  if (normalizeText(d.name).includes(q)) return true;

  // Busca via sigla (ex.: C1 para Cálculo 1, OAC para Organização e Arquitetura de Computadores)
  const acronym = d.acronym || generateAcronyms(d.name).acronym;
  if (acronym && normalizeText(acronym) === q) return true;

  const acronyms =
    d.acronyms && d.acronyms.length > 0
      ? d.acronyms
      : generateAcronyms(d.name).acronyms;

  for (const ac of acronyms) {
    const normAc = normalizeText(ac);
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

function readStoredShifts(): ShiftCode[] {
  try {
    const storedMulti = localStorage.getItem('sarue_grade_shifts');
    if (storedMulti) {
      const parsed = JSON.parse(storedMulti) as unknown;
      if (Array.isArray(parsed)) {
        const valid = parsed.filter(
          (s): s is ShiftCode => s === 'M' || s === 'T' || s === 'N',
        );
        if (valid.length > 0) return valid;
      }
    }
    const legacy = localStorage.getItem('sarue_grade_shift');
    if (legacy === 'M' || legacy === 'T' || legacy === 'N') {
      return [legacy];
    }
  } catch {}
  return ['M', 'T', 'N'];
}

export function useGrade() {
  const container = useContainer();

  const [departments, setDepartments] = useState<Department[]>([]);
  const [semesters, setSemesters] = useState<SemesterOption[]>(() =>
    normalizeAndSortSemestersDesc(deriveDefaultSemesters()),
  );
  const [allDisciplines, setAllDisciplines] = useState<ScrapedDiscipline[]>([]);

  // Preferência de turnos multi-select persiste entre visitas e filtra catálogo + solver
  const [selectedShifts, setSelectedShiftsState] = useState<ShiftCode[]>(readStoredShifts);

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

  const [year, setYearState] = useState<string>(
    () => getDefaultPlanningPeriod().year,
  );

  const [period, setPeriodState] = useState<string>(
    () => getDefaultPlanningPeriod().period,
  );

  const hasUserSelectedSemesterRef = useRef(false);
  const activeSemKeyRef = useRef(`${year}.${period}`);
  activeSemKeyRef.current = `${year}.${period}`;

  // Assinatura da última grade salva + flag de edição explícita do usuário
  const initialSemKey = `${year}.${period}`;
  const matchingCache =
    savedGradeCache && savedGradeCache.semester === initialSemKey ? savedGradeCache : null;
  const savedSnapshotRef = useRef<ScrapedClass[]>(matchingCache?.selectedClasses ?? []);
  const [savedSignature, setSavedSignature] = useState<string | null>(() =>
    matchingCache ? gradeSignature(matchingCache.selectedClasses ?? []) : null,
  );
  const [hasUserEdited, setHasUserEdited] = useState<boolean>(false);

  const setSelectedDeptId = useCallback((id: string) => {
    setSelectedDeptIdState(id);
  }, []);

  const [disciplines, setDisciplines] = useState<ScrapedDiscipline[]>(() => {
    const initialKey = `all-${year}-${period}`;
    const entry = disciplinesCache.get(initialKey);
    if (entry) {
      return selectedDeptId === 'ALL'
        ? entry.disciplines
        : entry.disciplines.filter((d) => d.departmentId === selectedDeptId);
    }
    return [];
  });
  const [searchQuery, setSearchQuery] = useState<string>('');
  const deferredSearchQuery = useDeferredValue(searchQuery);

  // Restaura instantaneamente apenas se o cache pertencer ao semestre ativo
  const [selectedClasses, setSelectedClasses] = useState<ScrapedClass[]>(
    () => matchingCache?.selectedClasses ?? [],
  );
  const [conflicts, setConflicts] = useState<string[]>([]);

  const [scheduleOptions, setScheduleOptions] = useState<ScheduleOption[]>([]);
  const [currentOptionIndex, setCurrentOptionIndex] = useState<number>(0);

  const [isScraping, setIsScraping] = useState<boolean>(false);
  const [isSolving, setIsSolving] = useState<boolean>(false);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [isUsingReferenceCatalog, setIsUsingReferenceCatalog] = useState<boolean>(false);
  const [referenceSemesterLabel, setReferenceSemesterLabel] = useState<string | null>(null);
  const [blockedDisciplineCodes, setBlockedDisciplineCodes] = useState<string[]>([]);
  const [shiftBlockedDisciplineCodes, setShiftBlockedDisciplineCodes] = useState<string[]>([]);

  const resetUnsavedTracking = useCallback(() => {
    hasEditedGradeRef.current = false;
    setHasUserEdited(false);
    setSavedSignature(null);
    savedSnapshotRef.current = [];
    setSelectedClasses([]);
    setConflicts([]);
    setScheduleOptions([]);
    setCurrentOptionIndex(0);
    setBlockedDisciplineCodes([]);
    setShiftBlockedDisciplineCodes([]);
  }, []);

  const setSemester = useCallback(
    (nextYear: string, nextPeriod: string) => {
      hasUserSelectedSemesterRef.current = true;
      if (nextYear === year && nextPeriod === period) return;
      hasSelectedCatalogTabRef.current = false;
      activeSemKeyRef.current = `${nextYear}.${nextPeriod}`;
      resetUnsavedTracking();
      setAllDisciplines([]);
      setDisciplines([]);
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
  const { profile, curriculum, flowchartData } = useMyCourse();
  const { courses: feedCourses } = useFeed();

  const [calendar, setCalendar] = useState<AcademicCalendar | null>(null);
  const [currentSemesterCalendar, setCurrentSemesterCalendar] = useState<AcademicCalendar | null>(null);
  const [isSemesterStarted, setIsSemesterStarted] = useState<boolean>(true);
  const [isCurrentSemesterMode, setIsCurrentSemesterMode] = useState<boolean>(false);

  // Flag para detectar se o usuário já trocou a aba do catálogo manualmente
  const hasSelectedCatalogTabRef = useRef(false);

  // Horários bloqueados e turmas fixadas (cadeado) persistidos por semestre
  const semKey = `${year}.${period}`;
  const [blockedSlots, setBlockedSlots] = useState<Set<string>>(() => {
    const map = readSemesterStringMap(STORAGE_KEYS.GRADE_BLOCKED_SLOTS);
    return new Set(map[`${year}.${period}`] ?? []);
  });
  const [lockedClassIds, setLockedClassIds] = useState<Set<string>>(() => {
    const map = readSemesterStringMap(STORAGE_KEYS.GRADE_LOCKED_CLASSES);
    return new Set(map[`${year}.${period}`] ?? []);
  });

  useEffect(() => {
    const blockedMap = readSemesterStringMap(STORAGE_KEYS.GRADE_BLOCKED_SLOTS);
    setBlockedSlots(new Set(blockedMap[semKey] ?? []));
    const lockedMap = readSemesterStringMap(STORAGE_KEYS.GRADE_LOCKED_CLASSES);
    setLockedClassIds(new Set(lockedMap[semKey] ?? []));
  }, [semKey]);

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

  const clearBlockedSlots = useCallback(() => {
    updateBlockedSlots(() => new Set());
  }, [updateBlockedSlots]);
  // Assinatura das turmas matriculadas já aplicadas na grade + flag de edição manual.
  // A auto-aplicação re-sincroniza quando os dados melhoram em ondas (feed do SIGAA
  // chega antes do catálogo completo raspado da rede), mas para de intervir assim que
  // o usuário edita a grade por conta própria.
  const appliedEnrolledSignatureRef = useRef('');
  const hasEditedGradeRef = useRef(false);

  // Disciplinas atualmente matriculadas no Meu Curso
  const enrolledDisciplines = useMemo(() => {
    if (!profile) return [];
    return profile.completedDisciplines.filter((d) => d.situation === 'MATR');
  }, [profile]);

  const hasConnectedAccount = Boolean(allCredentials.sigaa || hasCredentials);
  const isMyCourseActive = Boolean(profile && (profile.completedDisciplines.length > 0 || profile.matricula));

  // Converte disciplinas matriculadas no Meu Curso em ScrapedClass estruturadas
  const currentEnrolledClasses = useMemo<ScrapedClass[]>(() => {
    if (!enrolledDisciplines.length) return [];

    const resolved: ScrapedClass[] = [];

    for (const d of enrolledDisciplines) {
      // 1. Procura no catálogo allDisciplines por código exato
      const scrapedDisc = allDisciplines.find((ad) => ad.code.toUpperCase() === d.code.toUpperCase());

      // Procura dados complementares no feed de turmas SIGAA (se houver schedule extraído).
      // Ordem: código exato, nome exato (normalizado sem acento/caixa) e, por último,
      // inclusão de nome — mas apenas quando aponta para UM único curso do feed. Include
      // ambíguo (ex.: "ESTRUTURAS DE DADOS" casa teoria e "LABORATÓRIO DE ESTRUTURAS DE
      // DADOS") ficaria com o horário da turma errada e fabricaria conflito inexistente.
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
        // 1. Se houver classCode (ex: "01"), casa exatamente
        if (d.classCode) {
          const normTurma = d.classCode.replace(/^0+/, '');
          matchedClass = scrapedDisc.classes.find(
            (c) => c.classCode === d.classCode || c.classCode.replace(/^0+/, '') === normTurma
          );
        }

        // 2. Casa a turma do catálogo cujo horário é o mesmo do feed SIGAA
        if (!matchedClass && matchedFeedCourse?.schedule) {
          matchedClass = scrapedDisc.classes.find(
            (c) => c.scheduleCode === matchedFeedCourse.schedule
          );
        }

        // Sem fallback para a primeira turma do catálogo: turma errada é pior que turma ausente
      }

      if (matchedClass) {
        resolved.push(matchedClass);
      } else if (matchedFeedCourse?.schedule) {
        // Se não estava no catálogo mas temos o horário do SIGAA, monta a classe estruturada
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
  }, [enrolledDisciplines, allDisciplines, feedCourses]);

  const currentEnrolledTotalHours = useMemo(() => {
    const workloadByCode = new Map<string, number>();
    for (const d of profile?.completedDisciplines ?? []) {
      if (typeof d.workloadHours === 'number' && d.workloadHours > 0) {
        workloadByCode.set(d.code.toUpperCase(), d.workloadHours);
      }
    }
    for (const sem of flowchartData?.semesters ?? []) {
      for (const d of sem.disciplines) {
        const key = d.code.toUpperCase();
        if (!workloadByCode.has(key) && d.workloadHours > 0) {
          workloadByCode.set(key, d.workloadHours);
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
      }
    }

    const slotsByCode = new Map<string, number>();
    for (const cls of currentEnrolledClasses) {
      slotsByCode.set(cls.disciplineCode.toUpperCase(), cls.scheduleSlots.length);
    }

    let total = 0;
    const counted = new Set<string>();
    for (const d of enrolledDisciplines) {
      const code = d.code.toUpperCase();
      if (counted.has(code)) continue;
      counted.add(code);
      const exactHours = workloadByCode.get(code);
      if (exactHours !== undefined) {
        total += exactHours;
      } else {
        const slotCount = slotsByCode.get(code) ?? 0;
        total += slotCount * 15;
      }
    }
    return total;
  }, [profile, flowchartData, curriculum, enrolledDisciplines, currentEnrolledClasses]);

  const currentSemesterInfo = useMemo(() => {
    return (
      semesters.find((s) => s.isCurrent) ??
      semesters[semesters.length - 1] ??
      deriveDefaultSemesters()[0]
    );
  }, [semesters]);

  const hasEnrolledDisciplines = enrolledDisciplines.length > 0;
  const [activeMode, setActiveMode] = useState<GradeViewMode>(() =>
    hasEnrolledDisciplines ? 'current' : 'plan',
  );
  const hasAutoSelectedModeRef = useRef(hasEnrolledDisciplines);
  useEffect(() => {
    if (!hasAutoSelectedModeRef.current && hasEnrolledDisciplines) {
      hasAutoSelectedModeRef.current = true;
      setActiveMode('current');
    }
  }, [hasEnrolledDisciplines]);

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

  const [enrolledConflicts, setEnrolledConflicts] = useState<string[]>([]);
  useEffect(() => {
    let isMounted = true;
    if (currentEnrolledClasses.length < 2) {
      setEnrolledConflicts([]);
      return;
    }
    container.useCases.solveSchedule
      .checkConflicts(currentEnrolledClasses)
      .then((found) => {
        if (isMounted) setEnrolledConflicts(found);
      })
      .catch(() => {
        if (isMounted) setEnrolledConflicts([]);
      });
    return () => {
      isMounted = false;
    };
  }, [currentEnrolledClasses, container]);

  // Na aba Grade Atual dentro da janela de matrícula extraordinária, permite
  // espelhar as matrículas no planejamento se ainda não houve edição.
  useEffect(() => {
    if (isCurrentSemesterLocked) return;
    if (!hasConnectedAccount || !isMyCourseActive) return;
    if (currentEnrolledClasses.length === 0) return;
    if (hasEditedGradeRef.current || hasUserEdited) return;
    if (year !== currentSemesterInfo.year || period !== currentSemesterInfo.period) return;

    const signature = currentEnrolledClasses
      .map((c) => c.id)
      .sort()
      .join('|');

    if (signature === appliedEnrolledSignatureRef.current) return;

    appliedEnrolledSignatureRef.current = signature;
    savedSnapshotRef.current = currentEnrolledClasses;
    setSavedSignature(signature);
    setSelectedClasses(currentEnrolledClasses);
    setHasUserEdited(false);
    setIsCurrentSemesterMode(true);
  }, [
    isCurrentSemesterLocked,
    hasConnectedAccount,
    isMyCourseActive,
    currentEnrolledClasses,
    hasUserEdited,
    year,
    period,
    currentSemesterInfo.year,
    currentSemesterInfo.period,
  ]);

  const hasSemesterAlert = Boolean(
    hasConnectedAccount && isMyCourseActive && isSemesterStarted && enrolledDisciplines.length > 0
  );

  // Carrega departamentos, semestres e grade salva no início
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
            setSemesters(sortedSems);

            // Seleciona automaticamente o semestre mais recente ofertado,
            // preservando a escolha se o usuário já trocou manualmente.
            if (!hasUserSelectedSemesterRef.current && sortedSems[0]) {
              const latest = sortedSems[0];
              if (latest.year !== year || latest.period !== period) {
                activeSemKeyRef.current = `${latest.year}.${latest.period}`;
                resetUnsavedTracking();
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
    // Effect roda apenas na montagem: ler year/period aqui é só para não
    // sobrescrever escolha manual do usuário; reexecutar reiniciaria a
    // inicialização inteira a cada troca de semestre.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [container]);

  // Carrega a grade salva do semestre ao alternar de semestre
  useEffect(() => {
    let isMounted = true;
    const semKey = `${year}.${period}`;

    async function loadSemesterGrade() {
      try {
        const saved = await container.useCases.manageGrade.get(semKey);
        if (!isMounted || activeSemKeyRef.current !== semKey) return;
        savedGradeCache = saved;
        hasEditedGradeRef.current = false;
        setHasUserEdited(false);
        if (saved) {
          const savedList = saved.selectedClasses ?? [];
          const savedSig = gradeSignature(savedList);
          const sameAsEnrolled =
            currentEnrolledClasses.length > 0 &&
            savedSig === gradeSignature(currentEnrolledClasses);
          savedSnapshotRef.current = savedList;
          setSavedSignature(savedSig);
          setSelectedClasses(savedList);
          if (sameAsEnrolled) {
            appliedEnrolledSignatureRef.current = savedSig;
            setIsCurrentSemesterMode(true);
          } else {
            setIsCurrentSemesterMode(false);
          }
          setScheduleOptions([]);
          setCurrentOptionIndex(0);
        } else {
          const isCurrentSem =
            year === currentSemesterInfo.year && period === currentSemesterInfo.period;
          if (
            !isCurrentSemesterLocked &&
            isCurrentSem &&
            currentEnrolledClasses.length > 0
          ) {
            savedSnapshotRef.current = currentEnrolledClasses;
            setSavedSignature(gradeSignature(currentEnrolledClasses));
            setSelectedClasses(currentEnrolledClasses);
            setIsCurrentSemesterMode(true);
          } else {
            savedSnapshotRef.current = [];
            setSavedSignature('');
            setSelectedClasses([]);
            setIsCurrentSemesterMode(false);
            setScheduleOptions([]);
            setCurrentOptionIndex(0);
          }
        }
      } catch (e) {
        console.warn('Erro ao carregar grade do semestre:', e);
      }
    }

    loadSemesterGrade();

    const listener = () => {
      const blockedMap = readSemesterStringMap(STORAGE_KEYS.GRADE_BLOCKED_SLOTS);
      setBlockedSlots(new Set(blockedMap[semKey] ?? []));
      const lockedMap = readSemesterStringMap(STORAGE_KEYS.GRADE_LOCKED_CLASSES);
      setLockedClassIds(new Set(lockedMap[semKey] ?? []));
      setSelectedShiftsState(readStoredShifts());
      loadSemesterGrade();
    };
    gradeUpdateListeners.add(listener);

    return () => {
      isMounted = false;
      gradeUpdateListeners.delete(listener);
    };
  }, [
    year,
    period,
    container,
    currentSemesterInfo.year,
    currentSemesterInfo.period,
    isCurrentSemesterLocked,
    currentEnrolledClasses,
  ]);

  // Mapa de departamentos para lookup O(1) de nomes
  const departmentsMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const d of departments) {
      map.set(d.id, d.name);
    }
    return map;
  }, [departments]);

  // Coleta todas as turmas da UnB com suporte a cache global em memória por semestre
  const loadedSemesterKeyRef = useRef<string | null>(null);

  const fetchClasses = useCallback(
    async (deptId = selectedDeptId, y = year, p = period, force = false) => {
      const allKey = `all-${y}-${p}`;

      if (!force && disciplinesCache.has(allKey)) {
        const entry = disciplinesCache.get(allKey)!;
        loadedSemesterKeyRef.current = `${y}-${p}`;
        setIsUsingReferenceCatalog(entry.isReference);
        setReferenceSemesterLabel(entry.referenceLabel);
        setAllDisciplines(entry.disciplines);
        const deptList =
          deptId === 'ALL'
            ? entry.disciplines
            : entry.disciplines.filter((d) => d.departmentId === deptId);
        setDisciplines(deptList);
        return;
      }

      setIsScraping(true);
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
        const deptList =
          deptId === 'ALL' ? result : result.filter((d) => d.departmentId === deptId);
        setDisciplines(deptList);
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
        }
      }
    },
    [container, selectedDeptId, year, period, currentSemesterInfo.year, currentSemesterInfo.period]
  );

  // Atualiza ou carrega disciplinas ao alterar departamento ou semestre
  useEffect(() => {
    const currentSemKey = `${year}-${period}`;
    if (loadedSemesterKeyRef.current === currentSemKey && allDisciplines.length > 0) {
      const deptList =
        selectedDeptId === 'ALL'
          ? allDisciplines
          : allDisciplines.filter((d) => d.departmentId === selectedDeptId);
      setDisciplines(deptList);
    } else if (loadedSemesterKeyRef.current !== currentSemKey) {
      fetchClasses(selectedDeptId, year, period, false);
    }
  }, [selectedDeptId, year, period, allDisciplines, fetchClasses]);

  // Recalcula conflitos sempre que as turmas selecionadas mudarem
  useEffect(() => {
    let isMounted = true;

    async function checkCurrentConflicts() {
      if (selectedClasses.length < 2) {
        if (isMounted) setConflicts([]);
        return;
      }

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

  // Executa busca ativa (ao pressionar Enter ou clicar no botão Buscar)
  const resetSearch = useCallback(() => {
    setSearchQuery('');
  }, []);

  // Metadados do fluxograma e da matriz curricular (obrigatórias + todas as optativas)
  const curriculumMetaByCode = useMemo(() => {
    const map = new Map<string, CurriculumDisciplineMeta>();

    const completedSet = new Set<string>();
    const inProgressSet = new Set<string>();
    for (const d of profile?.completedDisciplines ?? []) {
      const code = d.code.toUpperCase();
      if (d.situation === 'APR' || d.situation === 'APRN' || d.situation === 'DISP') {
        completedSet.add(code);
      } else if (d.situation === 'MATR') {
        inProgressSet.add(code);
      }
    }
    for (const d of flowchartData?.electiveCompletedDisciplines ?? []) {
      completedSet.add(d.code.toUpperCase());
    }

    if (flowchartData) {
      for (const sem of flowchartData.semesters) {
        for (const d of sem.disciplines) {
          map.set(d.code.toUpperCase(), {
            status: d.status,
            semester: d.level ?? sem.level ?? 99,
            isElective: d.nature === 'Optativa' || d.nature === 'Complementar',
          });
        }
      }
    }

    if (curriculum) {
      for (const d of curriculum.mandatoryDisciplines ?? []) {
        const upper = d.code.toUpperCase();
        if (!map.has(upper)) {
          const status: CurriculumDisciplineMeta['status'] = completedSet.has(upper)
            ? 'completed'
            : inProgressSet.has(upper)
              ? 'in_progress'
              : 'available';
          map.set(upper, {
            status,
            semester: d.level ?? 99,
            isElective: false,
          });
        }
      }
      for (const d of [
        ...(curriculum.electiveDisciplines ?? []),
        ...(curriculum.complementaryDisciplines ?? []),
      ]) {
        const upper = d.code.toUpperCase();
        if (!map.has(upper)) {
          const status: CurriculumDisciplineMeta['status'] = completedSet.has(upper)
            ? 'completed'
            : inProgressSet.has(upper)
              ? 'in_progress'
              : 'available';
          map.set(upper, {
            status,
            semester: d.level ?? 99,
            isElective: true,
          });
        }
      }
    }
    return map;
  }, [flowchartData, curriculum, profile]);

  const hasCourseProfile = curriculumMetaByCode.size > 0;
  const [catalogTab, setCatalogTabState] = useState<CatalogTab>(() =>
    curriculumMetaByCode.size > 0 ? 'mandatory' : 'all',
  );

  const setCatalogTab = useCallback((tab: CatalogTab) => {
    hasSelectedCatalogTabRef.current = true;
    setCatalogTabState(tab);
  }, []);

  // Listas filtradas por turno(s) escolhido(s) e aba do catálogo (Obrigatórias | Optativas | Toda a UnB)
  const { filteredDisciplines, mandatoryCount, electiveCount } = useMemo(() => {
    const rawPool = allDisciplines.length > 0 ? allDisciplines : disciplines;
    const allowedShiftSet = new Set<ShiftCode>(selectedShifts);
    const pool: ScrapedDiscipline[] =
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
    const q = normalizeText(deferredSearchQuery);

    const statusWeight: Record<CurriculumDisciplineMeta['status'], number> = {
      available: 0,
      in_progress: 1,
      locked: 2,
      completed: 3,
    };

    const mandatoryList: ScrapedDiscipline[] = [];
    const electiveList: ScrapedDiscipline[] = [];
    let totalMandatoryCount = 0;
    let totalElectiveCount = 0;

    if (hasCourseProfile) {
      for (const d of rawPool) {
        const meta = curriculumMetaByCode.get(d.code.toUpperCase());
        if (!meta || meta.status === 'completed') continue;
        if (meta.isElective) totalElectiveCount++;
        else totalMandatoryCount++;
      }

      for (const d of pool) {
        const meta = curriculumMetaByCode.get(d.code.toUpperCase());
        if (!meta || meta.status === 'completed') continue;
        if (meta.isElective) {
          electiveList.push(d);
        } else {
          mandatoryList.push(d);
        }
      }
    }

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

    let activeList: ScrapedDiscipline[] = [];
    if (catalogTab === 'mandatory') {
      const base = q ? mandatoryList.filter((d) => matchesDiscipline(d, q)) : mandatoryList;
      activeList = sortMandatory(base);
    } else if (catalogTab === 'elective') {
      const base = q ? electiveList.filter((d) => matchesDiscipline(d, q)) : electiveList;
      activeList = sortElective(base);
    } else {
      const scoped =
        selectedDeptId === 'ALL' ? pool : pool.filter((d) => d.departmentId === selectedDeptId);
      if (!q) {
        activeList = selectedDeptId === 'ALL' ? scoped.slice(0, 50) : scoped;
      } else {
        const inScope = scoped.filter((d) => matchesDiscipline(d, q));
        activeList =
          inScope.length > 0 || selectedDeptId === 'ALL'
            ? inScope
            : pool.filter((d) => matchesDiscipline(d, q));
      }
    }

    return {
      filteredDisciplines: activeList,
      mandatoryCount: totalMandatoryCount,
      electiveCount: totalElectiveCount,
    };
  }, [
    allDisciplines,
    disciplines,
    hasCourseProfile,
    curriculumMetaByCode,
    catalogTab,
    deferredSearchQuery,
    selectedDeptId,
    selectedShifts,
  ]);

  // Escolhe automaticamente a aba mais útil para o semestre carregado
  // (evita abrir "Obrigatórias (0)" em semestres de férias como 2026.4)
  useEffect(() => {
    if (hasSelectedCatalogTabRef.current || isScraping) return;
    if (loadedSemesterKeyRef.current !== `${year}-${period}`) return;
    if (!hasCourseProfile) {
      setCatalogTabState('all');
      return;
    }
    if (mandatoryCount > 0) {
      setCatalogTabState('mandatory');
    } else if (electiveCount > 0) {
      setCatalogTabState('elective');
    } else {
      setCatalogTabState('all');
    }
  }, [hasCourseProfile, isScraping, year, period, mandatoryCount, electiveCount]);

  // Adiciona ou remove turma
  const toggleClass = useCallback(
    (cls: ScrapedClass) => {
      hasEditedGradeRef.current = true;
      setHasUserEdited(true);
      setIsCurrentSemesterMode(false);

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

      setSelectedClasses((prev) => {
        const exists = prev.some((c) => c.id === cls.id);
        if (exists) {
          return prev.filter((c) => c.id !== cls.id);
        } else {
          const filtered = prev.filter((c) => c.disciplineCode !== cls.disciplineCode);
          return [...filtered, cls];
        }
      });
    },
    [selectedClasses, updateLockedClassIds],
  );

  const removeClass = useCallback(
    (classId: string) => {
      hasEditedGradeRef.current = true;
      setHasUserEdited(true);
      setIsCurrentSemesterMode(false);
      updateLockedClassIds((prev) => {
        if (!prev.has(classId)) return prev;
        const next = new Set(prev);
        next.delete(classId);
        return next;
      });
      setSelectedClasses((prev) => prev.filter((c) => c.id !== classId));
    },
    [updateLockedClassIds],
  );

  const clearGrade = useCallback(() => {
    hasEditedGradeRef.current = true;
    setHasUserEdited(true);
    setIsCurrentSemesterMode(false);
    clearLockedClasses();
    setSelectedClasses([]);
    setConflicts([]);
    setScheduleOptions([]);
    setCurrentOptionIndex(0);
  }, [clearLockedClasses]);

  const discardChanges = useCallback(() => {
    hasEditedGradeRef.current = false;
    setHasUserEdited(false);
    setSelectedClasses(savedSnapshotRef.current);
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
          setSelectedClasses(best[0].classes);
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
        setSelectedClasses(scheduleOptions[index].classes);
      }
    },
    [scheduleOptions]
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
      savedGradeCache = grade;
      savedSnapshotRef.current = selectedClasses;
      setSavedSignature(gradeSignature(selectedClasses));
      setHasUserEdited(false);
      if (conflicts.length > 0) {
        toast.add({
          title: 'Grade salva com conflitos',
          description: `${conflicts.length} ${conflicts.length === 1 ? 'conflito segue' : 'conflitos seguem'} na grade — resolva antes da matrícula se possível.`,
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
  }, [container, selectedClasses, year, period, conflicts]);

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
    conflicts,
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
    saveGrade,
    discardChanges,
    calendar,
    currentSemesterInfo,
    currentSemesterCalendar,
    isCurrentSemesterLocked,
    activeMode,
    setActiveMode,
    hasEnrolledDisciplines,
    enrolledConflicts,
    hasCourseProfile,
    catalogTab,
    setCatalogTab,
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
  name: string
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

    // Busca turmas da matéria no catálogo
    let foundClasses: ScrapedClass[] = [];
    try {
      const disciplines = await container.useCases.scrapeClasses.execute('ALL', targetYear, targetPeriod);
      const matched = disciplines.find((d) => d.code.toUpperCase() === code.toUpperCase());
      if (matched && matched.classes.length > 0) {
        foundClasses = matched.classes;
      }
    } catch {}

    const selectedClass: ScrapedClass = foundClasses[0] || {
      id: `plan-${code}-01`,
      disciplineCode: code,
      disciplineName: name,
      classCode: '01',
      teachers: [],
      classroom: 'A definir',
      scheduleCode: 'A definir',
      scheduleSlots: [],
    };

    const existingGrade = await container.useCases.manageGrade.get(targetSemester);
    const existingClasses = existingGrade?.selectedClasses || [];
    const updatedClasses = [
      ...existingClasses.filter((c) => c.disciplineCode.toUpperCase() !== code.toUpperCase()),
      selectedClass,
    ];

    await container.useCases.manageGrade.save({
      id: `grade-${targetYear}-${targetPeriod}`,
      name: `Grade ${targetSemester}`,
      semester: targetSemester,
      selectedClasses: updatedClasses,
      updatedAt: new Date().toISOString(),
    });

    notifyGradeUpdate();

    toast.add({
      title: 'Enviada para o Montar Grade!',
      description: `${code} - ${name} foi adicionada ao planejamento de ${targetSemester}.`,
      type: 'success',
      timeout: 4500,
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
