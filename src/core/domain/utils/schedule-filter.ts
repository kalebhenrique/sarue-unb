import type { ScrapedClass, ScheduleSlot } from '../entities/grade';
import { parseScheduleCode } from './grade-acronym';
import { slotKey } from '../../application/solve-schedule.use-case';

export type ScheduleMatchMode = 'any' | 'all';
export type ShiftLetter = 'M' | 'T' | 'N';
export type DayShiftSelection = Record<number, ShiftLetter[]>;

export const SHIFT_SLOT_RANGES: Record<ShiftLetter, { minPeriod: number; maxPeriod: number; indices: number[]; label: string; timeRange: string }> = {
  M: { minPeriod: 1, maxPeriod: 5, indices: [0, 1, 2, 3, 4], label: 'Manhã', timeRange: '08:00–12:55' },
  T: { minPeriod: 1, maxPeriod: 6, indices: [5, 6, 7, 8, 9, 10], label: 'Tarde', timeRange: '12:55–18:55' },
  N: { minPeriod: 1, maxPeriod: 4, indices: [11, 12, 13, 14], label: 'Noite', timeRange: '19:00–22:30' },
};

const DAY_NAMES: Record<number, string> = {
  2: 'Seg',
  3: 'Ter',
  4: 'Qua',
  5: 'Qui',
  6: 'Sex',
  7: 'Sáb',
};

const SLOT_START_END: Record<number, [string, string]> = {
  0: ['08:00', '08:55'],
  1: ['08:55', '09:50'],
  2: ['10:00', '10:55'],
  3: ['10:55', '11:50'],
  4: ['12:00', '12:55'],
  5: ['12:55', '13:50'],
  6: ['14:00', '14:55'],
  7: ['14:55', '15:50'],
  8: ['16:00', '16:55'],
  9: ['16:55', '17:50'],
  10: ['18:00', '18:55'],
  11: ['19:00', '19:50'],
  12: ['19:50', '20:40'],
  13: ['20:50', '21:40'],
  14: ['21:40', '22:30'],
};

const SINGLE_SIGAA_TOKEN_RE = /^([2-7]+)([MTN])([1-6]+)$/i;

export function parseScheduleFilterSlots(input: string): {
  slots: ScheduleSlot[];
  slotKeys: Set<string>;
  invalidTokens: string[];
} {
  const tokens = input
    .trim()
    .toUpperCase()
    .split(/[\s,;]+/)
    .filter(Boolean);

  const slots: ScheduleSlot[] = [];
  const slotKeys = new Set<string>();
  const invalidTokens: string[] = [];

  for (const token of tokens) {
    const match = SINGLE_SIGAA_TOKEN_RE.exec(token);
    if (!match) {
      invalidTokens.push(token);
      continue;
    }

    const shift = match[2].toUpperCase() as ShiftLetter;
    const { minPeriod, maxPeriod } = SHIFT_SLOT_RANGES[shift];
    const periodsValid = Array.from(match[3]).every((ch) => {
      const p = Number(ch);
      return p >= minPeriod && p <= maxPeriod;
    });

    if (!periodsValid) {
      invalidTokens.push(token);
      continue;
    }

    const parsed = parseScheduleCode(token);
    for (const slot of parsed) {
      const key = slotKey(slot.day, slot.globalSlotIndex);
      if (!slotKeys.has(key)) {
        slotKeys.add(key);
        slots.push(slot);
      }
    }
  }

  return { slots, slotKeys, invalidTokens };
}

export function slotKeysFromDayShifts(dayShifts: DayShiftSelection): Set<string> {
  const keys = new Set<string>();
  for (const [dayStr, shifts] of Object.entries(dayShifts)) {
    const day = Number(dayStr);
    if (day < 2 || day > 7) continue;
    for (const shift of shifts) {
      const info = SHIFT_SLOT_RANGES[shift];
      if (!info) continue;
      for (const idx of info.indices) {
        keys.add(slotKey(day, idx));
      }
    }
  }
  return keys;
}

export function countSelectedDayShifts(dayShifts: DayShiftSelection): number {
  let count = 0;
  for (const shifts of Object.values(dayShifts)) {
    count += shifts.length;
  }
  return count;
}

export function formatDayShiftSummary(dayShifts: DayShiftSelection): string {
  const activeDays = [2, 3, 4, 5, 6, 7].filter(
    (d) => (dayShifts[d]?.length ?? 0) > 0,
  );
  if (activeDays.length === 0) return '';

  const parts = activeDays.map((d) => {
    const ordered = (['M', 'T', 'N'] as const).filter((s) =>
      dayShifts[d]?.includes(s),
    );
    return `${DAY_NAMES[d]} ${ordered.join('')}`;
  });
  return parts.length <= 2 ? parts.join(', ') : `${parts.slice(0, 2).join(', ')} +${parts.length - 2}`;
}

export function formatSlotKeysSummary(slotKeys: ReadonlySet<string>): string {
  if (slotKeys.size === 0) return '';

  const byDay = new Map<number, number[]>();
  for (const key of slotKeys) {
    const [dayStr, idxStr] = key.split('-');
    const day = Number(dayStr);
    const idx = Number(idxStr);
    if (!Number.isInteger(day) || !Number.isInteger(idx)) continue;
    const list = byDay.get(day) ?? [];
    list.push(idx);
    byDay.set(day, list);
  }

  const orderedDays = Array.from(byDay.keys()).sort((a, b) => a - b);
  const parts: string[] = [];

  for (const day of orderedDays) {
    const sorted = (byDay.get(day) ?? []).sort((a, b) => a - b);
    const ranges: string[] = [];
    let start = sorted[0];
    let prev = sorted[0];

    for (let i = 1; i < sorted.length; i++) {
      if (sorted[i] === prev + 1) {
        prev = sorted[i];
      } else {
        const startStr = SLOT_START_END[start]?.[0];
        const endStr = SLOT_START_END[prev]?.[1];
        if (startStr && endStr) ranges.push(`${startStr}–${endStr}`);
        start = sorted[i];
        prev = sorted[i];
      }
    }

    const startStr = SLOT_START_END[start]?.[0];
    const endStr = SLOT_START_END[prev]?.[1];
    if (startStr && endStr) ranges.push(`${startStr}–${endStr}`);

    if (ranges.length > 0) {
      parts.push(`${DAY_NAMES[day] ?? day} ${ranges.join(', ')}`);
    }
  }

  return parts.length <= 2 ? parts.join(' • ') : `${parts.slice(0, 2).join(' • ')} +${parts.length - 2}`;
}

export function buildOccupiedSlotKeys(classes: readonly ScrapedClass[]): Set<string> {
  const occupied = new Set<string>();
  for (const cls of classes) {
    for (const slot of cls.scheduleSlots) {
      occupied.add(slotKey(slot.day, slot.globalSlotIndex));
    }
  }
  return occupied;
}

export function classMatchesSlotFilter(
  cls: ScrapedClass,
  filterSlotKeys: ReadonlySet<string>,
  mode: ScheduleMatchMode,
): boolean {
  if (filterSlotKeys.size === 0) return true;
  if (cls.scheduleSlots.length === 0) return false;
  if (mode === 'any') {
    return cls.scheduleSlots.some((s) => filterSlotKeys.has(slotKey(s.day, s.globalSlotIndex)));
  }
  return cls.scheduleSlots.every((s) => filterSlotKeys.has(slotKey(s.day, s.globalSlotIndex)));
}

export function classFitsCurrentGrade(
  cls: ScrapedClass,
  occupiedSlotKeys: ReadonlySet<string>,
  blockedSlots?: ReadonlySet<string>,
): boolean {
  for (const s of cls.scheduleSlots) {
    const key = slotKey(s.day, s.globalSlotIndex);
    if (occupiedSlotKeys.has(key)) return false;
    if (blockedSlots?.has(key)) return false;
  }
  return true;
}
