import { IGradeRepository } from '../domain/interfaces/grade-repo.interface';
import { ScrapedClass, ScheduleOption } from '../domain/entities/grade';

export function slotKey(day: number, globalSlotIndex: number): string {
  return `${day}-${globalSlotIndex}`;
}

export function classHitsBlockedSlots(
  cls: ScrapedClass,
  blockedSlots: ReadonlySet<string>,
): boolean {
  if (blockedSlots.size === 0) return false;
  return cls.scheduleSlots.some((slot) =>
    blockedSlots.has(slotKey(slot.day, slot.globalSlotIndex)),
  );
}

/**
 * Retorna os códigos das disciplinas que ficaram sem nenhuma turma disponível
 * fora dos horários bloqueados.
 */
export function findBlockedDisciplines(
  candidateClasses: ScrapedClass[],
  blockedSlots?: ReadonlySet<string>,
): string[] {
  if (!blockedSlots || blockedSlots.size === 0 || candidateClasses.length === 0) {
    return [];
  }

  const allCodes = new Set<string>();
  const allowedCodes = new Set<string>();

  for (const cls of candidateClasses) {
    allCodes.add(cls.disciplineCode);
    if (!classHitsBlockedSlots(cls, blockedSlots)) {
      allowedCodes.add(cls.disciplineCode);
    }
  }

  const blocked: string[] = [];
  for (const code of allCodes) {
    if (!allowedCodes.has(code)) {
      blocked.push(code);
    }
  }
  return blocked;
}

export function classMatchesAllowedShifts(
  cls: ScrapedClass,
  allowedShifts: ReadonlySet<'M' | 'T' | 'N'>,
): boolean {
  if (allowedShifts.size === 0 || allowedShifts.size >= 3) return true;
  if (cls.scheduleSlots.length === 0) return true;
  return cls.scheduleSlots.every((slot) => allowedShifts.has(slot.shift));
}

/**
 * Retorna os códigos das disciplinas que ficaram sem nenhuma turma disponível
 * dentro dos turnos selecionados.
 */
export function findShiftBlockedDisciplines(
  candidateClasses: ScrapedClass[],
  allowedShifts?: readonly ('M' | 'T' | 'N')[],
): string[] {
  if (!allowedShifts || allowedShifts.length === 0 || allowedShifts.length >= 3 || candidateClasses.length === 0) {
    return [];
  }

  const allowedSet = new Set(allowedShifts);
  const allCodes = new Set<string>();
  const allowedCodes = new Set<string>();

  for (const cls of candidateClasses) {
    allCodes.add(cls.disciplineCode);
    if (classMatchesAllowedShifts(cls, allowedSet)) {
      allowedCodes.add(cls.disciplineCode);
    }
  }

  const blocked: string[] = [];
  for (const code of allCodes) {
    if (!allowedCodes.has(code)) {
      blocked.push(code);
    }
  }
  return blocked;
}

export function filterByLockedClasses(
  candidateClasses: ScrapedClass[],
  lockedClassIds?: ReadonlySet<string>,
): ScrapedClass[] {
  if (!lockedClassIds || lockedClassIds.size === 0 || candidateClasses.length === 0) {
    return candidateClasses;
  }

  const lockedDisciplines = new Set<string>();
  for (const cls of candidateClasses) {
    if (lockedClassIds.has(cls.id)) {
      lockedDisciplines.add(cls.disciplineCode);
    }
  }
  if (lockedDisciplines.size === 0) {
    return candidateClasses;
  }

  return candidateClasses.filter(
    (cls) => !lockedDisciplines.has(cls.disciplineCode) || lockedClassIds.has(cls.id),
  );
}

export class SolveScheduleUseCase {
  constructor(private gradeRepo: IGradeRepository) {}

  async execute(
    candidateClasses: ScrapedClass[],
    preferenceShift?: 'M' | 'T' | 'N' | readonly ('M' | 'T' | 'N')[],
    blockedSlots?: ReadonlySet<string>,
    lockedClassIds?: ReadonlySet<string>,
  ): Promise<ScheduleOption[]> {
    if (!candidateClasses || candidateClasses.length === 0) {
      return [];
    }

    let pool = filterByLockedClasses(candidateClasses, lockedClassIds);

    if (blockedSlots && blockedSlots.size > 0) {
      const blockedDisciplines = findBlockedDisciplines(pool, blockedSlots);
      if (blockedDisciplines.length > 0) {
        return [];
      }
      pool = pool.filter((cls) => !classHitsBlockedSlots(cls, blockedSlots));
      if (pool.length === 0) {
        return [];
      }
    }

    let singlePreference: 'M' | 'T' | 'N' | undefined;
    if (Array.isArray(preferenceShift)) {
      const uniqueShifts = Array.from(new Set(preferenceShift));
      if (uniqueShifts.length === 1) {
        singlePreference = uniqueShifts[0];
      }
      if (uniqueShifts.length > 0 && uniqueShifts.length < 3) {
        const hasLocked = Boolean(lockedClassIds && lockedClassIds.size > 0);
        const shiftCheckPool = hasLocked
          ? pool.filter((cls) => !lockedClassIds!.has(cls.id))
          : pool;
        const shiftBlocked = findShiftBlockedDisciplines(shiftCheckPool, uniqueShifts);
        if (shiftBlocked.length > 0) {
          return [];
        }
        const allowedSet = new Set(uniqueShifts);
        pool = pool.filter(
          (cls) => (hasLocked && lockedClassIds!.has(cls.id)) || classMatchesAllowedShifts(cls, allowedSet),
        );
        if (pool.length === 0) {
          return [];
        }
      }
    } else if (typeof preferenceShift === 'string') {
      singlePreference = preferenceShift;
    }

    return this.gradeRepo.solveSchedules(pool, singlePreference);
  }

  async checkConflicts(classes: ScrapedClass[]): Promise<string[]> {
    return this.gradeRepo.checkConflicts(classes);
  }
}
