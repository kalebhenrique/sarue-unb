import { describe, it, expect } from 'vitest';
import {
  findGradedFeedItemIds,
  GetFlowchartUseCase,
  GetFeedUseCase,
  isDisciplineGradedInProfile,
  resolveFeedItemSemester,
  type Course,
  type CurriculumStructure,
  type Discipline,
  type FeedItem,
  type StudentAcademicProfile,
} from '@/core';
import { InMemoryFeedRepository } from '../infrastructure/in-memory-feed.repo';

const TEST_CURRICULUM: CurriculumStructure = {
  id: 'curr-1',
  code: '1234/1',
  courseId: 'course-1',
  courseName: 'Ciência da Computação',
  status: 'Ativo',
  totalHours: 3000,
  minElectiveHours: 0,
  minComplementaryHours: 0,
  mandatoryDisciplines: [
    { code: 'CIC0001', name: 'Disc 1', workloadHours: 60, level: 1, nature: 'Obrigatória', prerequisites: [], equivalences: [] },
    { code: 'CIC0002', name: 'Disc 2', workloadHours: 60, level: 1, nature: 'Obrigatória', prerequisites: [], equivalences: [] },
    { code: 'CIC0003', name: 'Disc 3', workloadHours: 60, level: 1, nature: 'Obrigatória', prerequisites: [], equivalences: [] },
  ],
  electiveDisciplines: [],
  complementaryDisciplines: [],
};

describe('Fim de semestre — Meu Curso (integralização parcial)', () => {
  const useCase = new GetFlowchartUseCase();

  it('reduz o +X% de cursando assim que a nota é lançada e só o MATR segue como cursando', () => {
    const baseProfile: StudentAcademicProfile = {
      matricula: '220001',
      courseName: 'Ciência da Computação',
      level: 'GRADUAÇÃO',
      admissionYear: '2022.1',
      curriculumCode: '1234/1',
      curriculumId: 'curr-1',
      percentualIntegralizado: 50,
      chTotalCurriculo: 3000,
      chObrigatoriaPendente: 1500,
      chOptativaPendente: 0,
      chComplementarPendente: 0,
      completedDisciplines: [
        { code: 'CIC0001', name: 'Disc 1', workloadHours: 60, period: '2026.2', situation: 'MATR', isCompleted: false },
        { code: 'CIC0002', name: 'Disc 2', workloadHours: 60, period: '2026.2', situation: 'MATR', isCompleted: false },
        { code: 'CIC0003', name: 'Disc 3', workloadHours: 60, period: '2026.2', situation: 'MATR', isCompleted: false },
      ],
      manualCompletedCodes: [],
      manualUncompletedCodes: [],
      updatedAt: '2026-12-16T00:00:00Z',
    };

    // Todas MATR: 180h cursando → +6%
    const initial = useCase.execute(TEST_CURRICULUM, baseProfile);
    expect(initial.metrics.inProgressHours).toBe(180);
    expect(initial.metrics.inProgressProgressPercentage).toBe(6);

    // Saiu 1 APR (CIC0001): sai das horas cursando → 120h (+4%)
    const afterOnePass = useCase.execute(TEST_CURRICULUM, {
      ...baseProfile,
      completedDisciplines: [
        { code: 'CIC0001', name: 'Disc 1', workloadHours: 60, period: '2026.2', grade: 'SS', situation: 'APR', isCompleted: true },
        { code: 'CIC0002', name: 'Disc 2', workloadHours: 60, period: '2026.2', situation: 'MATR', isCompleted: false },
        { code: 'CIC0003', name: 'Disc 3', workloadHours: 60, period: '2026.2', situation: 'MATR', isCompleted: false },
      ],
    });
    expect(afterOnePass.metrics.inProgressHours).toBe(120);
    expect(afterOnePass.metrics.inProgressProgressPercentage).toBe(4);

    // Saiu 1 REP (CIC0002), 1 APR, 1 MATR: só o MATR segue → 60h (+2%)
    const afterOneFail = useCase.execute(TEST_CURRICULUM, {
      ...baseProfile,
      completedDisciplines: [
        { code: 'CIC0001', name: 'Disc 1', workloadHours: 60, period: '2026.2', grade: 'SS', situation: 'APR', isCompleted: true },
        { code: 'CIC0002', name: 'Disc 2', workloadHours: 60, period: '2026.2', grade: 'MI', situation: 'REP', isCompleted: false },
        { code: 'CIC0003', name: 'Disc 3', workloadHours: 60, period: '2026.2', situation: 'MATR', isCompleted: false },
      ],
    });
    expect(afterOneFail.metrics.inProgressHours).toBe(60);
    expect(afterOneFail.metrics.inProgressProgressPercentage).toBe(2);
  });
});

describe('Fim de semestre — Ocultar disciplina e arquivar/apagar feed', () => {
  const discipline: Discipline = {
    id: 'sigaa-1',
    code: 'CIC0001',
    name: 'Disc 1',
    semester: '2026.2',
    aprenderCourses: [],
    teamsCourses: [],
  };

  it('detecta menção lançada no mesmo semestre e ignora reprovação de semestre anterior', () => {
    const profileWithPastFailOnly: StudentAcademicProfile = {
      matricula: '220001',
      courseName: 'CC',
      level: 'GRADUAÇÃO',
      admissionYear: '2022.1',
      completedDisciplines: [],
      transcriptEntries: [
        { code: 'CIC0001', name: 'Disc 1', period: '2025.1', grade: 'MI', situation: 'REP', isCompleted: false },
        { code: 'CIC0001', name: 'Disc 1', period: '2026.2', grade: '-', situation: 'MATR', isCompleted: false },
      ],
      manualCompletedCodes: [],
      manualUncompletedCodes: [],
      updatedAt: '2026-12-16T00:00:00Z',
    };
    expect(isDisciplineGradedInProfile(discipline, profileWithPastFailOnly)).toBe(false);

    const profileGradedNow: StudentAcademicProfile = {
      ...profileWithPastFailOnly,
      transcriptEntries: [
        { code: 'CIC0001', name: 'Disc 1', period: '2025.1', grade: 'MI', situation: 'REP', isCompleted: false },
        { code: 'CIC0001', name: 'Disc 1', period: '2026.2', grade: 'MS', situation: 'APR', isCompleted: true },
      ],
    };
    expect(isDisciplineGradedInProfile(discipline, profileGradedNow)).toBe(true);
  });

  it('detecta menção por nome normalizado exato quando a turma do SIGAA não traz o código oficial (sem confundir nomes parecidos)', () => {
    const fisica2: Discipline = {
      id: 'sigaa-1614531',
      code: 'FISICA 2',
      name: 'FISICA 2',
      semester: '2026.2',
      aprenderCourses: [],
      teamsCourses: [],
    };
    const sinais: Discipline = {
      id: 'sigaa-1614247',
      code: 'SINAIS E SISTEMAS EM TEMPO CONTÍNUO',
      name: 'SINAIS E SISTEMAS EM TEMPO CONTÍNUO',
      semester: '2026.2',
      aprenderCourses: [],
      teamsCourses: [{ id: 't-1', code: 'SSTC', name: 'SSTC (2026/2)', semester: '2026.2', platform: 'teams' }],
    };

    const profileOnlyExpGraded: StudentAcademicProfile = {
      matricula: '220001',
      courseName: 'Engenharia',
      level: 'GRADUAÇÃO',
      admissionYear: '2022.1',
      completedDisciplines: [],
      transcriptEntries: [
        { code: 'IFD0177', name: 'FISICA 2 EXPERIMENTAL', period: '2026.2', grade: 'MS', situation: 'APR', isCompleted: true },
        { code: 'IFD0175', name: 'FÍSICA 2', period: '2026.2', grade: '-', situation: 'MATR', isCompleted: false },
        { code: 'ENE0067', name: 'SINAIS E SISTEMAS EM TEMPO CONTÍNUO', period: '2026.2', grade: 'II', situation: 'REP', isCompleted: false },
      ],
      manualCompletedCodes: [],
      manualUncompletedCodes: [],
      updatedAt: '2026-12-18T00:00:00Z',
    };

    // FISICA 2 ainda está MATR e não deve confundir com FISICA 2 EXPERIMENTAL
    expect(isDisciplineGradedInProfile(fisica2, profileOnlyExpGraded)).toBe(false);
    // SINAIS já recebeu REP/II no mesmo semestre mesmo sem código oficial na turma
    expect(isDisciplineGradedInProfile(sinais, profileOnlyExpGraded)).toBe(true);

    const profileFisica2Graded: StudentAcademicProfile = {
      ...profileOnlyExpGraded,
      transcriptEntries: [
        { code: 'IFD0177', name: 'FISICA 2 EXPERIMENTAL', period: '2026.2', grade: 'MS', situation: 'APR', isCompleted: true },
        { code: 'IFD0175', name: 'FÍSICA 2', period: '2026.2', grade: 'SS', situation: 'APR', isCompleted: true },
        { code: 'ENE0067', name: 'SINAIS E SISTEMAS EM TEMPO CONTÍNUO', period: '2026.2', grade: 'II', situation: 'REP', isCompleted: false },
      ],
    };
    expect(isDisciplineGradedInProfile(fisica2, profileFisica2Graded)).toBe(true);
  });

  it('auto-arquiva respeitando desarquivamento manual e permite apagar permanentemente', async () => {
    const repo = new InMemoryFeedRepository();
    const getFeed = new GetFeedUseCase(repo);

    await repo.saveItems([
      {
        id: 'item-1',
        platform: 'sigaa',
        title: 'Nota liberada',
        content: '',
        courseName: 'Disc 1',
        courseCode: 'CIC0001',
        itemType: 'post',
        createdAt: '2026-12-10T10:00:00Z',
        semester: '2026.2',
      },
      {
        id: 'item-old',
        platform: 'sigaa',
        title: 'Aviso antigo',
        content: '',
        courseName: 'Disc Antiga',
        courseCode: 'CIC0099',
        itemType: 'post',
        createdAt: '2025-06-10T10:00:00Z',
        semester: '2025.1',
        isArchived: true,
      },
    ]);

    await getFeed.autoArchiveItems(['item-1']);
    let archived = await getFeed.execute({ onlyArchived: true });
    expect(archived.map((i) => i.id)).toContain('item-1');
    expect(resolveFeedItemSemester(archived.find((i) => i.id === 'item-1')!)).toBe('2026.2');

    // Usuário desarquiva manualmente: próximo autoArchiveItems não re-arquiva
    await getFeed.archiveItem('item-1', false);
    await getFeed.autoArchiveItems(['item-1']);
    const active = await getFeed.execute({ onlyArchived: false });
    expect(active.map((i) => i.id)).toContain('item-1');

    // Exclusão permanente remove o item
    await getFeed.deleteItem('item-old');
    archived = await getFeed.execute({ onlyArchived: true });
    expect(archived.map((i) => i.id)).not.toContain('item-old');
  });

  it('auto-arquiva itens do Aprender 3 de turma externa/órfã cuja menção já saiu (ex.: IFD0177 fora do portal SIGAA)', () => {
    const profile: StudentAcademicProfile = {
      matricula: '221020904',
      courseName: 'Engenharia de Computação',
      level: 'GRADUAÇÃO',
      admissionYear: '2022.1',
      ira: 4.5,
      percentualIntegralizado: 60,
      chTotalCurriculo: 3200,
      chObrigatoriaPendente: 1200,
      chOptativaPendente: 0,
      chComplementarPendente: 0,
      completedDisciplines: [],
      manualCompletedCodes: [],
      manualUncompletedCodes: [],
      updatedAt: '2026-12-18T00:00:00Z',
      transcriptEntries: [
        {
          code: 'IFD0177',
          name: 'FISICA 2 EXPERIMENTAL',
          period: '2026.2',
          grade: 'MS',
          situation: 'APR',
          isCompleted: true,
        },
        {
          code: 'CIC0099',
          name: 'ORGANIZAÇÃO E ARQUITETURA DE COMPUTADORES',
          period: '2026.2',
          grade: '-',
          situation: 'MATR',
          isCompleted: false,
        },
      ],
    };

    const oacDiscipline: Discipline = {
      id: 'sigaa-oac',
      code: 'CIC0099',
      name: 'ORGANIZAÇÃO E ARQUITETURA DE COMPUTADORES',
      semester: '2026.2',
      aprenderCourses: [
        {
          id: 'aprender-31429',
          code: 'CIC0099',
          name: 'CIC0099 - ORGANIZAÇÃO E ARQUITETURA DE COMPUTADORES - Turma 02 - 2026/2',
          semester: '2026.2',
          platform: 'aprender3',
        },
      ],
      teamsCourses: [],
    };

    const fis2ExpUnmatched: Course = {
      id: 'aprender-30937',
      code: 'IFD0177',
      name: 'IFD0177 - FISICA 2 EXPERIMENTAL - Turma 03 - 2026/2',
      semester: '2026.2',
      platform: 'aprender3',
    };

    const activeItems: FeedItem[] = [
      {
        id: 'aprender-cm-1628446',
        platform: 'aprender3',
        title: 'Exercícios RARS - 1',
        content: '',
        courseName: 'CIC0099 - ORGANIZAÇÃO E ARQUITETURA DE COMPUTADORES - Turma 02 - 2026/2',
        courseCode: 'CIC0099',
        itemType: 'assignment',
        createdAt: '2026-12-19T15:49:00Z',
        dueDate: '2026-12-26T18:49:00Z',
        semester: '2026.2',
      },
      {
        id: 'aprender-cm-1605393',
        platform: 'aprender3',
        title: 'Ata - Calor específico',
        content: '',
        courseName: 'IFD0177 - FISICA 2 EXPERIMENTAL - Turma 03 - 2026/2',
        courseCode: 'IFD0177',
        itemType: 'assignment',
        createdAt: '2026-11-10T23:50:00Z',
        dueDate: '2026-11-18T02:50:00Z',
        semester: '2026.2',
      },
      {
        id: 'aprender-event-526131',
        platform: 'aprender3',
        title: 'Determinação do calor específico é devido',
        content: '',
        courseName: 'IFD0177 - FISICA 2 EXPERIMENTAL - Turma 03 - 2026/2',
        courseCode: 'IFD0177',
        itemType: 'assignment',
        createdAt: '2026-11-14T23:50:00Z',
        semester: '2026.2',
      },
    ];

    // 1. Quando IFD0177 está em unmatchedCourses
    const idsFromUnmatched = findGradedFeedItemIds(activeItems, profile, {
      disciplines: [oacDiscipline],
      unmatchedCourses: [fis2ExpUnmatched],
      otherCourses: [],
    });
    expect(idsFromUnmatched).toEqual([
      'aprender-cm-1605393',
      'aprender-event-526131',
    ]);

    // 2. Mesmo quando IFD0177 foi ignorada/órfã (nem em disciplines nem em unmatchedCourses)
    const idsFromOrphan = findGradedFeedItemIds(activeItems, profile, {
      disciplines: [oacDiscipline],
      unmatchedCourses: [],
      otherCourses: [],
    });
    expect(idsFromOrphan).toEqual([
      'aprender-cm-1605393',
      'aprender-event-526131',
    ]);

    // 3. Item órfão sem semestre e sem createdAt válido não deve casar com reprovação antiga
    const profileWithPastFail: StudentAcademicProfile = {
      ...profile,
      transcriptEntries: [
        {
          code: 'MAT0025',
          name: 'CÁLCULO 1',
          period: '2024.1',
          grade: 'MI',
          situation: 'REP',
          isCompleted: false,
        },
      ],
    };
    const orphanWithoutPeriod: FeedItem[] = [
      {
        id: 'orphan-no-date',
        platform: 'aprender3',
        title: 'Aviso sem data',
        content: '',
        courseName: 'CÁLCULO 1',
        courseCode: 'MAT0025',
        itemType: 'post',
        createdAt: '',
      },
    ];
    expect(
      findGradedFeedItemIds(orphanWithoutPeriod, profileWithPastFail, {
        disciplines: [],
        unmatchedCourses: [],
        otherCourses: [],
      }),
    ).toEqual([]);
  });

  it('auto-arquiva códigos compostos, nomes com sufixo de turma/semestre e semestre de verão (.4)', () => {
    const profile: StudentAcademicProfile = {
      matricula: '221020904',
      courseName: 'Engenharia de Computação',
      level: 'GRADUAÇÃO',
      admissionYear: '2022.1',
      completedDisciplines: [],
      manualCompletedCodes: [],
      manualUncompletedCodes: [],
      updatedAt: '2026-12-20T00:00:00Z',
      transcriptEntries: [
        { code: 'FGA0158', name: 'ORIENTAÇÃO A OBJETOS', period: '2026.2', grade: 'SS', situation: 'APR', isCompleted: true },
        { code: 'IFD0175', name: 'FÍSICA 2', period: '2026.2', grade: 'MS', situation: 'APR', isCompleted: true },
        { code: 'MAT0025', name: 'CÁLCULO 1', period: '2026.4', grade: 'MM', situation: 'APR', isCompleted: true },
      ],
    };

    const items: FeedItem[] = [
      {
        id: 'compound-code',
        platform: 'aprender3',
        title: 'Lista final',
        content: '',
        courseName: 'OO',
        courseCode: 'FGA0158-T01',
        itemType: 'assignment',
        createdAt: '2026-11-10T10:00:00Z',
        semester: '2026.2',
      },
      {
        id: 'suffixed-name',
        platform: 'teams',
        title: 'Aviso final',
        content: '',
        courseName: 'FÍSICA 2 - Turma 01 (2026/2)',
        itemType: 'post',
        createdAt: '2026-11-15T10:00:00Z',
        semester: '2026.2',
      },
      {
        id: 'summer-item',
        platform: 'sigaa',
        title: 'Prova de verão',
        content: '',
        courseName: 'CÁLCULO 1',
        courseCode: 'MAT0025',
        itemType: 'post',
        createdAt: '2026-01-20T10:00:00Z',
        semester: '2026.4',
      },
    ];

    expect(
      findGradedFeedItemIds(items, profile, { disciplines: [] }),
    ).toEqual(['compound-code', 'suffixed-name', 'summer-item']);
    expect(resolveFeedItemSemester(items[2])).toBe('2026.4');
  });
});
