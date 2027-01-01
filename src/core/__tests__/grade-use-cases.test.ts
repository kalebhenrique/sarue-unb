import { describe, it, expect, beforeEach, vi } from 'vitest';
import { createContainer } from '../container';
import {
  ScrapedClass,
  reconcilePlanningSemesters,
  pickDefaultPlanningSemester,
  type SemesterOption,
} from '../domain/entities/grade';
import type { AcademicCalendar } from '../domain/entities/academic-calendar';

describe('Clean Architecture Grade & Web Scraping Use Cases', () => {
  let container: ReturnType<typeof createContainer>;

  beforeEach(() => {
    container = createContainer();
  });

  it('deve listar departamentos disponíveis da UnB', async () => {
    const departments = await container.useCases.getDepartments.execute();
    expect(departments.length).toBeGreaterThan(0);
    const cic = departments.find((d) => d.id === '508');
    expect(cic).toBeDefined();
    expect(cic?.name).toContain('COMPUTAÇÃO');
  });

  it('deve consultar e obter turmas do departamento de computação (CIC)', async () => {
    const disciplines = await container.useCases.scrapeClasses.execute('508', '2026', '1');
    expect(disciplines.length).toBeGreaterThan(0);

    const apc = disciplines.find((d) => d.code === 'CIC0004');
    expect(apc).toBeDefined();
    expect(apc?.classes.length).toBeGreaterThanOrEqual(2);
    expect(apc?.classes[0].scheduleSlots.length).toBeGreaterThan(0);
  });

  it('deve validar obrigatoriedade do id do departamento ao coletar turmas', async () => {
    await expect(container.useCases.scrapeClasses.execute('', '2026', '1')).rejects.toThrow(
      'Código do departamento é obrigatório'
    );
  });

  it('deve detectar conflito entre turmas com mesmo horário no solver', async () => {
    // Duas turmas no mesmo horário: Segunda e Quarta das 10:00 às 11:50 (24M34)
    const classA: ScrapedClass = {
      id: 'CIC0004-01',
      disciplineCode: 'CIC0004',
      disciplineName: 'APC',
      classCode: '01',
      teachers: ['Prof. Carla'],
      classroom: 'PJC BT 110',
      scheduleCode: '24M34',
      scheduleSlots: [
        { day: 2, dayName: 'Seg', shift: 'M', period: 3, timeRange: '10:00 - 10:55', globalSlotIndex: 2 },
        { day: 2, dayName: 'Seg', shift: 'M', period: 4, timeRange: '10:55 - 11:50', globalSlotIndex: 3 },
      ],
    };

    const classB: ScrapedClass = {
      id: 'MAT0025-01',
      disciplineCode: 'MAT0025',
      disciplineName: 'CÁLCULO 1',
      classCode: '01',
      teachers: ['Prof. Luciana'],
      classroom: 'ICC CENTRO',
      scheduleCode: '24M34',
      scheduleSlots: [
        { day: 2, dayName: 'Seg', shift: 'M', period: 3, timeRange: '10:00 - 10:55', globalSlotIndex: 2 },
        { day: 2, dayName: 'Seg', shift: 'M', period: 4, timeRange: '10:55 - 11:50', globalSlotIndex: 3 },
      ],
    };

    const conflicts = await container.useCases.solveSchedule.checkConflicts([classA, classB]);
    expect(conflicts.length).toBeGreaterThan(0);
    expect(conflicts[0]).toContain('CIC0004');
    expect(conflicts[0]).toContain('MAT0025');
  });

  it('deve gerar combinações sem conflito para turmas compatíveis', async () => {
    const classA: ScrapedClass = {
      id: 'CIC0004-01',
      disciplineCode: 'CIC0004',
      disciplineName: 'APC',
      classCode: '01',
      teachers: ['Prof. Carla'],
      classroom: 'PJC BT 110',
      scheduleCode: '24M34',
      scheduleSlots: [
        { day: 2, dayName: 'Seg', shift: 'M', period: 3, timeRange: '10:00 - 10:55', globalSlotIndex: 2 },
      ],
    };

    const classB: ScrapedClass = {
      id: 'MAT0025-01',
      disciplineCode: 'MAT0025',
      disciplineName: 'CÁLCULO 1',
      classCode: '01',
      teachers: ['Prof. Luciana'],
      classroom: 'ICC CENTRO',
      scheduleCode: '35T23',
      scheduleSlots: [
        { day: 3, dayName: 'Ter', shift: 'T', period: 2, timeRange: '14:00 - 14:55', globalSlotIndex: 6 },
      ],
    };

    const options = await container.useCases.solveSchedule.execute([classA, classB]);
    expect(options.length).toBe(1);
    expect(options[0].hasConflict).toBe(false);
    expect(options[0].classes.length).toBe(2);
  });

  it('deve salvar e carregar a grade planejada no repositório de persistência', async () => {
    const gradeToSave = {
      id: 'grade-2026-1',
      name: 'Minha Grade Ideal',
      semester: '2026.1',
      selectedClasses: [
        {
          id: 'CIC0004-01',
          disciplineCode: 'CIC0004',
          disciplineName: 'APC',
          classCode: '01',
          teachers: ['Prof. Carla'],
          classroom: 'PJC BT 110',
          scheduleCode: '24M34',
          scheduleSlots: [],
        },
      ],
      updatedAt: new Date().toISOString(),
    };

    await container.useCases.manageGrade.save(gradeToSave);

    const saved = await container.useCases.manageGrade.get();
    expect(saved).toBeDefined();
    expect(saved?.id).toBe('grade-2026-1');
    expect(saved?.selectedClasses.length).toBe(1);
    expect(saved?.selectedClasses[0].disciplineCode).toBe('CIC0004');

    await container.useCases.manageGrade.clear();
    const afterClear = await container.useCases.manageGrade.get();
    expect(afterClear).toBeNull();
  });

  it('deve gerar siglas automáticas ignorando preposições e tratando números/romanos', async () => {
    const { generateAcronyms } = await import('../domain/utils/grade-acronym');

    expect(generateAcronyms('Cálculo 1')).toEqual({
      acronym: 'C1',
      acronyms: ['C1', 'CI'],
    });

    expect(generateAcronyms('Cálculo I')).toEqual({
      acronym: 'C1',
      acronyms: ['C1', 'CI'],
    });

    expect(generateAcronyms('Organização e Arquitetura de Computadores')).toEqual({
      acronym: 'OAC',
      acronyms: ['OAC'],
    });

    expect(generateAcronyms('Sistemas Digitais')).toEqual({
      acronym: 'SD',
      acronyms: ['SD'],
    });

    expect(generateAcronyms('Introdução a Sociologia')).toEqual({
      acronym: 'IS',
      acronyms: ['IS'],
    });

    expect(generateAcronyms('Algoritmos e Programação de Computadores')).toEqual({
      acronym: 'APC',
      acronyms: ['APC'],
    });
  });

  it('deve retornar opções de semestres priorizando o atual e o próximo sem incluir período 3', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-15T12:00:00Z'));
    try {
      const semesters = await container.useCases.getSemesters.execute();
      expect(semesters.length).toBeGreaterThanOrEqual(2);

      // Semestre atual (2026.2) e próximo (2027.1)
      const current = semesters.find((s) => s.isCurrent);
      expect(current).toBeDefined();
      expect(current?.period).toBe('2');
      expect(current?.label).toContain('2º semestre');

      const next = semesters.find((s) => !s.isCurrent);
      expect(next).toBeDefined();
      expect(next?.year).toBe('2027');
      expect(next?.period).toBe('1');
      expect(next?.label).toContain('1º semestre');

      // Período 3 não existe na UnB e nunca deve estar presente
      const invalidPeriod3 = semesters.find((s) => s.period === '3');
      expect(invalidPeriod3).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });

  it('deve carregar turmas com siglas preenchidas e vagas ocupadas consistentes', async () => {
    const disciplines = await container.useCases.scrapeClasses.execute('508', '2026', '1');
    const apc = disciplines.find((d) => d.code === 'CIC0004');
    expect(apc).toBeDefined();
    expect(apc?.acronym).toBe('APC');
    expect(apc?.acronyms).toContain('APC');

    // Verifica que as vagas de cada turma não têm ocupadas > vagas totais absurdamente ou vagas 0 com 50 ocupadas
    for (const cls of apc?.classes || []) {
      if (cls.vacancies !== undefined && cls.occupied !== undefined) {
        expect(cls.vacancies).toBeGreaterThan(0);
        expect(cls.occupied).toBeLessThanOrEqual(cls.vacancies);
      }
    }
  });

  it('deve extrair semestres do scraper incluindo o 4 (férias de verão) e o próximo regular', async () => {
    const { GradeScraper } = await import('../../scrapers/grade-scraper');
    const scraper = new GradeScraper();

    const mockHtml = `
      <input id="formTurma:inputAno" name="formTurma:inputAno" value="2026" />
      <select id="formTurma:inputPeriodo" name="formTurma:inputPeriodo">
        <option value="1">1</option>
        <option value="2" selected="selected">2</option>
        <option value="3">3</option>
        <option value="4">4</option>
      </select>
    `;

    const options = scraper.parseSemesters(mockHtml);
    // 2026-1, 2026-2 (atual), 2026-4 (férias) e o próximo regular 2027-1
    expect(options).toHaveLength(4);
    expect(options.map((s) => s.value)).toEqual([
      '2026-1',
      '2026-2',
      '2026-4',
      '2027-1',
    ]);
    expect(options[1].is_current).toBe(true);
    expect(options[2]).toEqual({
      value: '2026-4',
      year: '2026',
      period: '4',
      label: '2026 • Férias de Verão',
      is_current: false,
    });
    expect(options[3]).toEqual({
      value: '2027-1',
      year: '2027',
      period: '1',
      label: '2027 • 1º semestre',
      is_current: false,
    });
  });

  it('deve incluir verão do ano anterior na virada de ano e filtrar semestres sem turmas no scraper', async () => {
    const { GradeScraper, filterPublishableSemesters } = await import(
      '../../scrapers/grade-scraper'
    );
    const scraper = new GradeScraper();

    const htmlJan2027 = `
      <input id="formTurma:inputAno" name="formTurma:inputAno" value="2027" />
      <select id="formTurma:inputPeriodo" name="formTurma:inputPeriodo">
        <option value="1" selected="selected">1</option>
        <option value="2">2</option>
        <option value="3">3</option>
        <option value="4">4</option>
      </select>
    `;

    const calendars = [
      {
        year: '2026',
        period: '4',
        periodoLetivo: { fim: '2027-02-22' },
        periodoAulas: { fim: '2027-02-17' },
      },
      {
        year: '2027',
        period: '1',
        periodoLetivo: { fim: '2027-07-20' },
      },
    ];

    const janCandidates = scraper.parseSemesters(
      htmlJan2027,
      new Date('2027-01-01T15:00:00Z'),
      calendars,
    );
    expect(janCandidates.map((s) => s.value)).toEqual([
      '2026-4',
      '2027-1',
      '2027-2',
      '2027-4',
    ]);

    const publishedJan = filterPublishableSemesters(
      janCandidates,
      {
        '2026-4': { total_disciplines: 253, total_classes: 310 },
        '2027-1': { total_disciplines: 3750, total_classes: 6736 },
        '2027-2': { total_disciplines: 0, total_classes: 0 },
        '2027-4': { total_disciplines: 0, total_classes: 0 },
      },
      calendars,
      new Date('2027-01-01T15:00:00Z'),
    );
    expect(publishedJan.map((s) => s.value)).toEqual(['2026-4', '2027-1']);
    expect(publishedJan.every((s) => s.has_classes === true)).toBe(true);

    // Após o encerramento do período letivo de 2026.4 (22/02), 2026-4 não entra mais
    const marchCandidates = scraper.parseSemesters(
      htmlJan2027,
      new Date('2027-03-01T15:00:00Z'),
      calendars,
    );
    expect(marchCandidates.map((s) => s.value)).toEqual([
      '2027-1',
      '2027-2',
      '2027-4',
    ]);
  });

  it('deve reconciliar semestres de planejamento e escolher o mais próximo em todas as janelas do ano', () => {
    const calendars: AcademicCalendar[] = [
      {
        semester: '2027.1',
        year: '2027',
        period: '1',
        label: '2027 • 1º semestre',
        isCurrent: false,
        periodoLetivo: { inicio: '2027-02-23', fim: '2027-07-20', raw: '23/02/2027 a 20/07/2027' },
        periodoAulas: { inicio: '2027-03-15', fim: '2027-07-16', raw: '15/03/2027 a 16/07/2027' },
        periodoMatriculaExtraordinaria: { inicio: '2027-03-10', fim: '2027-03-15', raw: '10/03 a 15/03/2027' },
        updatedAt: '2026-12-28T00:00:00Z',
      },
      {
        semester: '2026.4',
        year: '2026',
        period: '4',
        label: '2026 • Férias de Verão',
        isCurrent: false,
        periodoLetivo: { inicio: '2026-12-22', fim: '2027-02-22', raw: '22/12/2026 a 22/02/2027' },
        periodoAulas: { inicio: '2027-01-11', fim: '2027-02-17', raw: '11/01/2027 a 17/02/2027' },
        periodoMatriculaExtraordinaria: { inicio: '2027-01-04', fim: '2027-01-08', raw: '04/01/2027 a 08/01/2027' },
        updatedAt: '2026-12-28T00:00:00Z',
      },
      {
        semester: '2026.2',
        year: '2026',
        period: '2',
        label: '2026 • 2º semestre',
        isCurrent: true,
        periodoLetivo: { inicio: '2026-07-22', fim: '2026-12-19', raw: '22/07/2026 a 19/12/2026' },
        periodoAulas: { inicio: '2026-08-10', fim: '2026-12-14', raw: '10/08/2026 a 14/12/2026' },
        updatedAt: '2026-12-28T00:00:00Z',
      },
    ];

    // Cenário legado de 01/01/2027 (semesters.json antigo sem 2026.4 e com 2027.2/2027.4 vazios)
    const legacyJan2027: SemesterOption[] = [
      { value: '2027-1', year: '2027', period: '1', label: '2027 • 1º semestre', isCurrent: true },
      { value: '2027-2', year: '2027', period: '2', label: '2027 • 2º semestre', isCurrent: false },
      { value: '2027-4', year: '2027', period: '4', label: '2027 • 4º semestre', isCurrent: false },
    ];

    const jan1 = new Date('2027-01-01T15:00:00Z');
    const reconciledJan1 = reconcilePlanningSemesters(legacyJan2027, calendars, jan1);
    expect(reconciledJan1.map((s) => s.value)).toEqual(['2026-4', '2027-1']);
    expect(pickDefaultPlanningSemester(reconciledJan1, calendars, jan1).value).toBe('2026-4');

    // Último dia de matrícula extraordinária de 2026.4 (08/01) ainda abre em 2026.4
    const jan8 = new Date('2027-01-08T15:00:00Z');
    expect(pickDefaultPlanningSemester(reconciledJan1, calendars, jan8).value).toBe('2026-4');

    // Dia seguinte ao fim da extraordinária de 2026.4 (09/01): 2026.4 continua no select, mas abre em 2027.1
    const jan9 = new Date('2027-01-09T15:00:00Z');
    const reconciledJan9 = reconcilePlanningSemesters(legacyJan2027, calendars, jan9);
    expect(reconciledJan9.map((s) => s.value)).toEqual(['2026-4', '2027-1']);
    expect(pickDefaultPlanningSemester(reconciledJan9, calendars, jan9).value).toBe('2027-1');

    // Após o encerramento de 2026.4 (25/02): 2026.4 some do select
    const feb25 = new Date('2027-02-25T15:00:00Z');
    const reconciledFeb25 = reconcilePlanningSemesters(legacyJan2027, calendars, feb25);
    expect(reconciledFeb25.map((s) => s.value)).toEqual(['2027-1']);
    expect(pickDefaultPlanningSemester(reconciledFeb25, calendars, feb25).value).toBe('2027-1');

    // Quando 2027.2 tiver oferta publicada em julho (após 2027.1 fechar extraordinária), abre em 2027.2
    const july5 = new Date('2027-07-05T15:00:00Z');
    const julySems: SemesterOption[] = [
      { value: '2027-1', year: '2027', period: '1', label: '2027 • 1º semestre', isCurrent: true, hasClasses: true },
      { value: '2027-2', year: '2027', period: '2', label: '2027 • 2º semestre', isCurrent: false, hasClasses: true },
    ];
    const reconciledJuly = reconcilePlanningSemesters(julySems, calendars, july5);
    expect(reconciledJuly.map((s) => s.value)).toEqual(['2027-1', '2027-2']);
    expect(pickDefaultPlanningSemester(reconciledJuly, calendars, july5).value).toBe('2027-2');
  });

  it('deve salvar e restaurar grades independentes por semestre', async () => {
    const classSem1: ScrapedClass = {
      id: 'CIC0004-01',
      disciplineCode: 'CIC0004',
      disciplineName: 'APC',
      classCode: '01',
      teachers: ['Prof. Teste'],
      classroom: 'PAT',
      scheduleCode: '24M12',
      scheduleSlots: [],
    };

    const classSem2: ScrapedClass = {
      id: 'MAT0025-01',
      disciplineCode: 'MAT0025',
      disciplineName: 'CÁLCULO 1',
      classCode: '01',
      teachers: ['Prof. Teste 2'],
      classroom: 'ICC',
      scheduleCode: '35T12',
      scheduleSlots: [],
    };

    // Salvar grade para 2026.2
    await container.useCases.manageGrade.save({
      id: 'grade-2026.2',
      name: 'Planejamento 2026.2',
      selectedClasses: [classSem1],
      semester: '2026.2',
      updatedAt: new Date().toISOString(),
    });
    // Salvar grade para 2027.1
    await container.useCases.manageGrade.save({
      id: 'grade-2027.1',
      name: 'Planejamento 2027.1',
      selectedClasses: [classSem2],
      semester: '2027.1',
      updatedAt: new Date().toISOString(),
    });

    // Recuperar 2026.2
    const savedSem1 = await container.useCases.manageGrade.get('2026.2');
    expect(savedSem1).not.toBeNull();
    expect(savedSem1?.semester).toBe('2026.2');
    expect(savedSem1?.selectedClasses[0].disciplineCode).toBe('CIC0004');

    // Recuperar 2027.1
    const savedSem2 = await container.useCases.manageGrade.get('2027.1');
    expect(savedSem2).not.toBeNull();
    expect(savedSem2?.semester).toBe('2027.1');
    expect(savedSem2?.selectedClasses[0].disciplineCode).toBe('MAT0025');

    // Limpar apenas 2026.2
    await container.useCases.manageGrade.clear('2026.2');
    expect(await container.useCases.manageGrade.get('2026.2')).toBeNull();
    expect(await container.useCases.manageGrade.get('2027.1')).not.toBeNull();
  });

  it('deve evitar horários bloqueados com cadeado ao gerar combinações e identificar disciplinas impedidas', async () => {
    const { findBlockedDisciplines, slotKey } = await import('../application/solve-schedule.use-case');

    const classA1: ScrapedClass = {
      id: 'CIC0004-01',
      disciplineCode: 'CIC0004',
      disciplineName: 'APC',
      classCode: '01',
      teachers: ['Prof. Carla'],
      classroom: 'PJC BT 110',
      scheduleCode: '24M12',
      scheduleSlots: [
        { day: 2, dayName: 'Seg', shift: 'M', period: 1, timeRange: '08:00 - 08:55', globalSlotIndex: 0 },
      ],
    };

    const classA2: ScrapedClass = {
      id: 'CIC0004-02',
      disciplineCode: 'CIC0004',
      disciplineName: 'APC',
      classCode: '02',
      teachers: ['Prof. Vinicius'],
      classroom: 'ICC SUL',
      scheduleCode: '35T23',
      scheduleSlots: [
        { day: 3, dayName: 'Ter', shift: 'T', period: 2, timeRange: '14:00 - 14:55', globalSlotIndex: 6 },
      ],
    };

    // Bloqueia Segunda M1 (day=2, slot=0): solver deve escolher apenas a turma 02
    const blockedMorning = new Set([slotKey(2, 0)]);
    const options = await container.useCases.solveSchedule.execute(
      [classA1, classA2],
      undefined,
      blockedMorning,
    );
    expect(options).toHaveLength(1);
    expect(options[0].classes[0].id).toBe('CIC0004-02');

    // Bloqueia ambos os horários: disciplina fica impedida e solver retorna []
    const blockedAll = new Set([slotKey(2, 0), slotKey(3, 6)]);
    expect(findBlockedDisciplines([classA1, classA2], blockedAll)).toEqual(['CIC0004']);
    const emptyOptions = await container.useCases.solveSchedule.execute(
      [classA1, classA2],
      undefined,
      blockedAll,
    );
    expect(emptyOptions).toHaveLength(0);

    // Filtro multi-select de turnos: combinando Manhã + Tarde exclui turma apenas noturna
    const classA3: ScrapedClass = {
      id: 'CIC0004-03',
      disciplineCode: 'CIC0004',
      disciplineName: 'APC',
      classCode: '03',
      teachers: ['Prof. Marcos'],
      classroom: 'BSA',
      scheduleCode: '24N12',
      scheduleSlots: [
        { day: 2, dayName: 'Seg', shift: 'N', period: 1, timeRange: '19:00 - 19:50', globalSlotIndex: 11 },
      ],
    };

    const mtOptions = await container.useCases.solveSchedule.execute(
      [classA1, classA2, classA3],
      ['M', 'T'],
    );
    expect(mtOptions.map((o) => o.classes[0].id).sort()).toEqual(['CIC0004-01', 'CIC0004-02']);

    const nightOnly = await container.useCases.solveSchedule.execute(
      [classA1, classA2],
      ['N'],
    );
    expect(nightOnly).toHaveLength(0);

    // Fixar turma com cadeado: trava CIC0004-03 enquanto outras disciplinas variam livremente
    const classB1: ScrapedClass = {
      id: 'MAT0025-01',
      disciplineCode: 'MAT0025',
      disciplineName: 'Cálculo 1',
      classCode: '01',
      teachers: ['Prof. Ana'],
      classroom: 'ICC',
      scheduleCode: '24M12',
      scheduleSlots: [
        { day: 2, dayName: 'Seg', shift: 'M', period: 1, timeRange: '08:00 - 08:55', globalSlotIndex: 0 },
      ],
    };
    const classB2: ScrapedClass = {
      id: 'MAT0025-02',
      disciplineCode: 'MAT0025',
      disciplineName: 'Cálculo 1',
      classCode: '02',
      teachers: ['Prof. Pedro'],
      classroom: 'BSA',
      scheduleCode: '35T23',
      scheduleSlots: [
        { day: 3, dayName: 'Ter', shift: 'T', period: 2, timeRange: '14:00 - 14:55', globalSlotIndex: 6 },
      ],
    };

    const pinnedOptions = await container.useCases.solveSchedule.execute(
      [classA1, classA2, classA3, classB1, classB2],
      undefined,
      undefined,
      new Set(['CIC0004-03']),
    );
    expect(pinnedOptions).toHaveLength(2);
    for (const opt of pinnedOptions) {
      expect(opt.classes.some((c) => c.id === 'CIC0004-03')).toBe(true);
    }
  });

  it('deve detectar quando o período de matrícula extraordinária já encerrou', async () => {
    const { isCalendarPastExtraordinaryEnrollment } = await import('../application/get-academic-calendar.use-case');

    const calendar = {
      semester: '2026.2',
      year: '2026',
      period: '2',
      label: '2026 • 2º semestre',
      periodoMatriculaExtraordinaria: {
        inicio: '2026-08-07',
        fim: '2026-08-14',
        raw: '07/08 a 14/08/2026',
      },
    };

    expect(isCalendarPastExtraordinaryEnrollment(calendar, new Date('2026-08-10T15:00:00Z'))).toBe(false);
    expect(isCalendarPastExtraordinaryEnrollment(calendar, new Date('2026-08-14T15:00:00Z'))).toBe(false);
    expect(isCalendarPastExtraordinaryEnrollment(calendar, new Date('2026-08-15T15:00:00Z'))).toBe(true);
    expect(isCalendarPastExtraordinaryEnrollment(null)).toBe(false);
  });
});

