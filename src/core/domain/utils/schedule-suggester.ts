import type { ScrapedClass, ScrapedDiscipline } from '../entities/grade';
import {
  classFitsCurrentGrade,
  classMatchesSlotFilter,
  slotKeysFromDayShifts,
  type DayShiftSelection,
} from './schedule-filter';
import { slotKey } from '../../application/solve-schedule.use-case';

export interface SuggestCandidateMeta {
  status: 'completed' | 'in_progress' | 'available' | 'locked';
  semester: number;
  isElective: boolean;
  workloadHours?: number;
}

export interface SuggestSchedulesParams {
  disciplines: readonly ScrapedDiscipline[];
  existingClasses: readonly ScrapedClass[];
  blockedSlots?: ReadonlySet<string>;
  allowedDayShifts: DayShiftSelection;
  includeMandatory: boolean;
  includeElective: boolean;
  maxNewDisciplines: number;
  metaByCode: ReadonlyMap<string, SuggestCandidateMeta>;
  maxSuggestions?: number;
}

export interface SuggestedSchedule {
  id: string;
  addedClasses: ScrapedClass[];
  allClasses: ScrapedClass[];
  addedHours: number;
  addedCredits: number;
  score: number;
}

interface CandidateClass {
  cls: ScrapedClass;
  mask: bigint;
  hours: number;
  classScore: number;
}

interface CandidateGroup {
  code: string;
  priorityScore: number;
  classes: CandidateClass[];
}

const MAX_CANDIDATE_DISCIPLINES = 60;
const MAX_CLASSES_PER_DISCIPLINE = 6;
const MAX_VISITED_NODES = 15_000;

function slotBit(day: number, globalSlotIndex: number): bigint | null {
  if (day < 2 || day > 7 || globalSlotIndex < 0 || globalSlotIndex >= 15) return null;
  return 1n << BigInt((day - 2) * 15 + globalSlotIndex);
}

function classBitmask(cls: ScrapedClass): bigint {
  let mask = 0n;
  for (const s of cls.scheduleSlots) {
    const bit = slotBit(s.day, s.globalSlotIndex);
    if (bit !== null) mask |= bit;
  }
  return mask;
}

function estimateClassHours(cls: ScrapedClass, meta?: SuggestCandidateMeta): number {
  if (meta?.workloadHours && meta.workloadHours > 0) return meta.workloadHours;
  return Math.max(30, cls.scheduleSlots.length * 15);
}

function distinctDaysCount(cls: ScrapedClass): number {
  return new Set(cls.scheduleSlots.map((s) => s.day)).size;
}

function countBits(mask: bigint): number {
  let count = 0;
  let value = mask;
  while (value > 0n) {
    value &= value - 1n;
    count++;
  }
  return count;
}

export function suggestSchedules(params: SuggestSchedulesParams): SuggestedSchedule[] {
  const {
    disciplines,
    existingClasses,
    blockedSlots,
    allowedDayShifts,
    includeMandatory,
    includeElective,
    maxNewDisciplines,
    metaByCode,
    maxSuggestions = 5,
  } = params;

  const limit = Math.max(0, Math.floor(maxNewDisciplines));
  if (limit === 0 || (!includeMandatory && !includeElective)) return [];

  const allowedSlotKeys = slotKeysFromDayShifts(allowedDayShifts);
  if (allowedSlotKeys.size === 0) return [];

  const existingCodes = new Set(existingClasses.map((c) => c.disciplineCode.toUpperCase()));
  const occupiedSlotKeys = new Set<string>();
  let baseMask = 0n;
  for (const cls of existingClasses) {
    for (const s of cls.scheduleSlots) {
      occupiedSlotKeys.add(slotKey(s.day, s.globalSlotIndex));
      const bit = slotBit(s.day, s.globalSlotIndex);
      if (bit !== null) baseMask |= bit;
    }
  }

  const hasProfile = metaByCode.size > 0;
  const groups: CandidateGroup[] = [];

  for (const disc of disciplines) {
    const codeUpper = disc.code.toUpperCase();
    if (existingCodes.has(codeUpper)) continue;

    const meta = metaByCode.get(codeUpper);
    if (hasProfile) {
      if (!meta || meta.status !== 'available') continue;
      if (meta.isElective && !includeElective) continue;
      if (!meta.isElective && !includeMandatory) continue;
    } else if (!includeMandatory && !includeElective) {
      continue;
    }

    const compatible: CandidateClass[] = [];
    for (const cls of disc.classes) {
      if (cls.scheduleSlots.length === 0) continue;
      if (!classMatchesSlotFilter(cls, allowedSlotKeys, 'all')) continue;
      if (!classFitsCurrentGrade(cls, occupiedSlotKeys, blockedSlots)) continue;

      const mask = classBitmask(cls);
      const hours = estimateClassHours(cls, meta);
      const shiftBonus = cls.scheduleSlots.reduce(
        (acc, s) => acc + (s.shift === 'M' ? 3 : s.shift === 'T' ? 2 : 1),
        0,
      );
      const compactnessBonus = Math.max(0, 6 - distinctDaysCount(cls)) * 4;
      compatible.push({ cls, mask, hours, classScore: shiftBonus + compactnessBonus });
    }

    if (compatible.length === 0) continue;

    compatible.sort((a, b) => b.classScore - a.classScore);
    const trimmedClasses = compatible.slice(0, MAX_CLASSES_PER_DISCIPLINE);

    const priorityScore = meta
      ? meta.isElective
        ? 40
        : Math.max(100, 300 - Math.min(meta.semester, 20) * 15)
      : 100;

    groups.push({ code: codeUpper, priorityScore, classes: trimmedClasses });
  }

  if (groups.length === 0) return [];

  groups.sort((a, b) => {
    if (b.priorityScore !== a.priorityScore) return b.priorityScore - a.priorityScore;
    return a.classes.length - b.classes.length;
  });

  const pool = groups.slice(0, MAX_CANDIDATE_DISCIPLINES);
  const targetMax = Math.min(limit, pool.length);

  const resultsBySignature = new Map<string, { chosen: CandidateClass[]; score: number }>();
  let visited = 0;

  const recordCandidate = (chosen: CandidateClass[], score: number) => {
    if (chosen.length === 0) return;
    const signature = chosen
      .map((item) => item.cls.id)
      .sort()
      .join('|');
    const prev = resultsBySignature.get(signature);
    if (!prev || score > prev.score) {
      resultsBySignature.set(signature, { chosen: [...chosen], score });
    }
  };

  const backtrack = (
    index: number,
    occMask: bigint,
    chosen: CandidateClass[],
    scoreAcc: number,
  ) => {
    if (visited >= MAX_VISITED_NODES) return;
    visited++;

    if (chosen.length === targetMax || index === pool.length) {
      recordCandidate(chosen, scoreAcc);
      return;
    }

    if (chosen.length > 0 && resultsBySignature.size < maxSuggestions * 8) {
      recordCandidate(chosen, scoreAcc);
    }

    const group = pool[index];
    for (const option of group.classes) {
      if ((option.mask & occMask) !== 0n) continue;
      chosen.push(option);
      backtrack(
        index + 1,
        occMask | option.mask,
        chosen,
        scoreAcc + group.priorityScore + option.classScore + Math.round(option.hours / 15) * 6,
      );
      chosen.pop();
      if (visited >= MAX_VISITED_NODES) return;
    }

    const remainingGroups = pool.length - index - 1;
    if (chosen.length + remainingGroups >= Math.min(targetMax, 1)) {
      backtrack(index + 1, occMask, chosen, scoreAcc);
    }
  };

  // Seed diverse starting points so results aren't all tiny variations of the same first class
  const seedOffsets = [0, 1, 2].filter((offset) => offset < pool.length);
  for (const offset of seedOffsets) {
    if (visited >= MAX_VISITED_NODES) break;
    backtrack(offset, baseMask, [], 0);
  }

  const ranked = Array.from(resultsBySignature.values()).sort((a, b) => {
    if (b.chosen.length !== a.chosen.length) return b.chosen.length - a.chosen.length;
    return b.score - a.score;
  });

  const selected: SuggestedSchedule[] = [];
  const disciplineSetSignatures = new Set<string>();

  // Prefer suggestions with distinct sets of disciplines before offering alternate sections
  for (const pass of ['distinct-disciplines', 'any'] as const) {
    for (const candidate of ranked) {
      if (selected.length >= maxSuggestions) break;
      const addedClasses = candidate.chosen.map((item) => item.cls);
      const discSig = addedClasses
        .map((c) => c.disciplineCode)
        .sort()
        .join('|');
      const fullSig = addedClasses
        .map((c) => c.id)
        .sort()
        .join('|');

      if (pass === 'distinct-disciplines') {
        if (disciplineSetSignatures.has(discSig)) continue;
      } else if (selected.some((s) => s.addedClasses.map((c) => c.id).sort().join('|') === fullSig)) {
        continue;
      }

      disciplineSetSignatures.add(discSig);
      const addedHours = candidate.chosen.reduce((acc, item) => acc + item.hours, 0);
      const occupiedDaysCount = countBits(
        candidate.chosen.reduce((acc, item) => acc | item.mask, 0n),
      );
      selected.push({
        id: `suggest-${selected.length + 1}`,
        addedClasses,
        allClasses: [...existingClasses, ...addedClasses],
        addedHours,
        addedCredits: Math.round(addedHours / 15),
        score: candidate.score + occupiedDaysCount,
      });
    }
  }

  return selected;
}
