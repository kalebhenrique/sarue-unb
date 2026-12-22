import { describe, it, expect } from 'vitest';
import {
  buildOccupiedSlotKeys,
  classFitsCurrentGrade,
  classMatchesSlotFilter,
  formatDayShiftSummary,
  formatSlotKeysSummary,
  parseScheduleFilterSlots,
  slotKeysFromDayShifts,
} from '../domain/utils/schedule-filter';
import { parseScheduleCode } from '../domain/utils/grade-acronym';
import type { ScrapedClass } from '../domain/entities/grade';

function makeClass(id: string, code: string, scheduleCode: string): ScrapedClass {
  return {
    id,
    disciplineCode: code,
    disciplineName: code,
    classCode: '01',
    teachers: [],
    classroom: 'ICC',
    scheduleCode,
    scheduleSlots: parseScheduleCode(scheduleCode),
  };
}

describe('schedule-filter', () => {
  it('interpreta múltiplos códigos SIGAA e ignora tokens inválidos', () => {
    const parsed = parseScheduleFilterSlots('6M1234 35T23 8M1 2M9 foo');
    expect(parsed.invalidTokens).toEqual(['8M1', '2M9', 'FOO']);
    expect(parsed.slotKeys.has('6-0')).toBe(true);
    expect(parsed.slotKeys.has('6-3')).toBe(true);
    expect(parsed.slotKeys.has('3-6')).toBe(true);
    expect(parsed.slotKeys.has('5-7')).toBe(true);
    expect(parsed.slotKeys.size).toBe(8);
  });

  it('resume slots contíguos de forma legível', () => {
    const parsed = parseScheduleFilterSlots('6M1234');
    expect(formatSlotKeysSummary(parsed.slotKeys)).toBe('Sex 08:00–11:50');
    expect(formatDayShiftSummary({ 2: ['M', 'T'], 6: ['M'] })).toBe('Seg MT, Sex M');
  });

  it('diferencia modo any e all', () => {
    const cls = makeClass('A-01', 'CIC0001', '24M12');
    const emptyCls = makeClass('E-01', 'CIC0002', '');
    const mondayMorning = slotKeysFromDayShifts({ 2: ['M'] });
    const monWedMorning = slotKeysFromDayShifts({ 2: ['M'], 4: ['M'] });

    expect(classMatchesSlotFilter(cls, mondayMorning, 'any')).toBe(true);
    expect(classMatchesSlotFilter(cls, mondayMorning, 'all')).toBe(false);
    expect(classMatchesSlotFilter(cls, monWedMorning, 'all')).toBe(true);
    expect(classMatchesSlotFilter(emptyCls, mondayMorning, 'any')).toBe(false);
    expect(classMatchesSlotFilter(emptyCls, mondayMorning, 'all')).toBe(false);
  });

  it('verifica choque contra turmas na grade e horários bloqueados', () => {
    const existing = makeClass('A-01', 'CIC0001', '24M12');
    const conflicting = makeClass('B-01', 'MAT0025', '2M12');
    const hitsBlocked = makeClass('C-01', 'EST0023', '35T23');
    const free = makeClass('D-01', 'IFD0171', '6M34');

    const occupied = buildOccupiedSlotKeys([existing]);
    const blocked = new Set(['3-6']);

    expect(classFitsCurrentGrade(conflicting, occupied, blocked)).toBe(false);
    expect(classFitsCurrentGrade(hitsBlocked, occupied, blocked)).toBe(false);
    expect(classFitsCurrentGrade(free, occupied, blocked)).toBe(true);
  });
});
