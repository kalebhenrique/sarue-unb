import { describe, it, expect } from 'vitest';
import {
  GetFlowchartUseCase,
  GetFeedUseCase,
  isDisciplineGradedInProfile,
  resolveFeedItemSemester,
  type CurriculumStructure,
  type Discipline,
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

  it('mantém horas de APR na estimativa +X% enquanto houver MATR no semestre e só reduz para REP', () => {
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

    // Saiu 1 APR (CIC0001), 2 ainda MATR: mantém 180h (+6%) até o SIGAA finalizar o semestre
    const afterOnePass = useCase.execute(TEST_CURRICULUM, {
      ...baseProfile,
      completedDisciplines: [
        { code: 'CIC0001', name: 'Disc 1', workloadHours: 60, period: '2026.2', grade: 'SS', situation: 'APR', isCompleted: true },
        { code: 'CIC0002', name: 'Disc 2', workloadHours: 60, period: '2026.2', situation: 'MATR', isCompleted: false },
        { code: 'CIC0003', name: 'Disc 3', workloadHours: 60, period: '2026.2', situation: 'MATR', isCompleted: false },
      ],
    });
    expect(afterOnePass.metrics.inProgressHours).toBe(180);
    expect(afterOnePass.metrics.inProgressProgressPercentage).toBe(6);

    // Saiu 1 REP (CIC0002), 1 APR, 1 MATR: reduz 60h → 120h (+4%)
    const afterOneFail = useCase.execute(TEST_CURRICULUM, {
      ...baseProfile,
      completedDisciplines: [
        { code: 'CIC0001', name: 'Disc 1', workloadHours: 60, period: '2026.2', grade: 'SS', situation: 'APR', isCompleted: true },
        { code: 'CIC0002', name: 'Disc 2', workloadHours: 60, period: '2026.2', grade: 'MI', situation: 'REP', isCompleted: false },
        { code: 'CIC0003', name: 'Disc 3', workloadHours: 60, period: '2026.2', situation: 'MATR', isCompleted: false },
      ],
    });
    expect(afterOneFail.metrics.inProgressHours).toBe(120);
    expect(afterOneFail.metrics.inProgressProgressPercentage).toBe(4);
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
});
