import { describe, it, expect } from 'vitest';
import {
  suggestSchedules,
  type SuggestCandidateMeta,
} from '../domain/utils/schedule-suggester';
import { parseScheduleCode } from '../domain/utils/grade-acronym';
import type { ScrapedDiscipline } from '../domain/entities/grade';

function makeDisc(
  code: string,
  schedules: string[],
  name = code,
): ScrapedDiscipline {
  return {
    code,
    name,
    departmentId: '508',
    classes: schedules.map((sch, idx) => ({
      id: `${code}-0${idx + 1}`,
      disciplineCode: code,
      disciplineName: name,
      classCode: `0${idx + 1}`,
      teachers: [],
      classroom: 'ICC',
      scheduleCode: sch,
      scheduleSlots: parseScheduleCode(sch),
    })),
  };
}

describe('schedule-suggester', () => {
  it('mantém turmas já na grade, respeita bloqueios, turnos e limite de matérias', () => {
    const existing = makeDisc('EXIST1', ['24M12']).classes[0];
    const disciplines = [
      makeDisc('EXIST1', ['24M12']),
      makeDisc('OBR_LOCKED', ['35M12']),
      makeDisc('OBR_DONE', ['35M34']),
      makeDisc('OBR_BLOCKED', ['6M12']),
      makeDisc('OBR_CLASH', ['24M12']),
      makeDisc('OBR_NIGHT', ['24N12']),
      makeDisc('OBR_SEM2', ['35M12']),
      makeDisc('OBR_SEM1', ['35M34']),
      makeDisc('OPT_FREE', ['6M34']),
    ];

    const metaByCode = new Map<string, SuggestCandidateMeta>([
      ['OBR_LOCKED', { status: 'locked', semester: 1, isElective: false, workloadHours: 60 }],
      ['OBR_DONE', { status: 'completed', semester: 1, isElective: false, workloadHours: 60 }],
      ['OBR_BLOCKED', { status: 'available', semester: 1, isElective: false, workloadHours: 60 }],
      ['OBR_CLASH', { status: 'available', semester: 1, isElective: false, workloadHours: 60 }],
      ['OBR_NIGHT', { status: 'available', semester: 1, isElective: false, workloadHours: 60 }],
      ['OBR_SEM2', { status: 'available', semester: 2, isElective: false, workloadHours: 60 }],
      ['OBR_SEM1', { status: 'available', semester: 1, isElective: false, workloadHours: 90 }],
      ['OPT_FREE', { status: 'available', semester: 99, isElective: true, workloadHours: 30 }],
    ]);

    const suggestions = suggestSchedules({
      disciplines,
      existingClasses: [existing],
      blockedSlots: new Set(['6-0']),
      allowedDayShifts: { 2: ['M'], 3: ['M'], 4: ['M'], 5: ['M'], 6: ['M'] },
      includeMandatory: true,
      includeElective: true,
      maxNewDisciplines: 2,
      metaByCode,
    });

    expect(suggestions.length).toBeGreaterThan(0);
    const best = suggestions[0];
    expect(best.addedClasses.map((c) => c.disciplineCode).sort()).toEqual([
      'OBR_SEM1',
      'OBR_SEM2',
    ]);
    expect(best.allClasses.some((c) => c.disciplineCode === 'EXIST1')).toBe(true);
    expect(best.addedHours).toBe(150);
    expect(best.addedCredits).toBe(10);
  });

  it('retorna lista vazia quando não há turnos marcados ou nenhum tipo está ativo', () => {
    const disciplines = [makeDisc('CIC0004', ['24M12'])];
    const metaByCode = new Map<string, SuggestCandidateMeta>([
      ['CIC0004', { status: 'available', semester: 1, isElective: false, workloadHours: 60 }],
    ]);

    expect(
      suggestSchedules({
        disciplines,
        existingClasses: [],
        allowedDayShifts: {},
        includeMandatory: true,
        includeElective: true,
        maxNewDisciplines: 4,
        metaByCode,
      }),
    ).toEqual([]);

    expect(
      suggestSchedules({
        disciplines,
        existingClasses: [],
        allowedDayShifts: { 2: ['M'], 4: ['M'] },
        includeMandatory: false,
        includeElective: false,
        maxNewDisciplines: 4,
        metaByCode,
      }),
    ).toEqual([]);
  });

  it('funciona sem perfil curricular sugerindo a partir do catálogo geral', () => {
    const disciplines = [
      makeDisc('CIC0004', ['24M12']),
      makeDisc('MAT0025', ['35M12']),
      makeDisc('EST0023', ['24M12']),
    ];

    const suggestions = suggestSchedules({
      disciplines,
      existingClasses: [],
      allowedDayShifts: { 2: ['M'], 3: ['M'], 4: ['M'], 5: ['M'] },
      includeMandatory: true,
      includeElective: true,
      maxNewDisciplines: 2,
      metaByCode: new Map(),
    });

    expect(suggestions.length).toBeGreaterThan(0);
    expect(suggestions[0].addedClasses).toHaveLength(2);
    const codes = new Set(suggestions[0].addedClasses.map((c) => c.disciplineCode));
    expect(codes.size).toBe(2);
  });
});
