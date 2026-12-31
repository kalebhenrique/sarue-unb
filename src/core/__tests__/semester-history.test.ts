import { describe, it, expect } from 'vitest';
import {
  MOCK_HISTORICO_TEXT,
  ParseHistoricoUseCase,
  buildAcademicHistoryReport,
  filterSemesterHistory,
  type StudentAcademicProfile,
} from '@/core';

function makeProfile(
  overrides: Partial<StudentAcademicProfile> = {},
): StudentAcademicProfile {
  return {
    matricula: '221000001',
    courseName: 'ENGENHARIA DE SOFTWARE',
    level: 'GRADUAÇÃO',
    admissionYear: '2022.1',
    ira: 4.15,
    completedDisciplines: [
      {
        code: 'CIC0004',
        name: 'ALGORITMOS E PROGRAMAÇÃO DE COMPUTADORES',
        workloadHours: 90,
        period: '2022.1',
        grade: 'MS',
        situation: 'APR',
        isCompleted: true,
      },
      {
        code: 'MAT0025',
        name: 'CÁLCULO 1',
        workloadHours: 90,
        period: '2022.1',
        grade: 'MI',
        situation: 'REP',
        isCompleted: false,
      },
      {
        code: 'MAT0025',
        name: 'CÁLCULO 1',
        workloadHours: 90,
        period: '2022.2',
        grade: 'SS',
        situation: 'APR',
        isCompleted: true,
      },
      {
        code: 'FGA0158',
        name: 'ORIENTAÇÃO A OBJETOS',
        workloadHours: 60,
        period: '2022.2',
        grade: 'MS',
        situation: 'APR',
        isCompleted: true,
      },
      {
        code: 'FGA0160',
        name: 'PROJETO ATUAL',
        workloadHours: 60,
        period: '2026.2',
        grade: '-',
        situation: 'MATR',
        isCompleted: false,
      },
    ],
    trancadaEvents: [
      { code: 'IFD0171', period: '2022.2' },
    ],
    manualCompletedCodes: [],
    manualUncompletedCodes: [],
    updatedAt: '2026-10-01T00:00:00Z',
    ...overrides,
  };
}

describe('buildAcademicHistoryReport', () => {
  it('retorna relatório vazio quando não há perfil', () => {
    const report = buildAcademicHistoryReport(null);
    expect(report.semesters).toEqual([]);
    expect(report.chronologicalSemesters).toEqual([]);
    expect(report.totals.totalDisciplines).toBe(0);
    expect(report.totals.approvalRate).toBeNull();
  });

  it('agrupa por semestre mais recente primeiro, ignora MATR/CANC e calcula IRA do semestre e acumulado', () => {
    const report = buildAcademicHistoryReport(makeProfile());

    // 2022.2 deve vir antes de 2022.1; 2026.2 (MATR) não entra
    expect(report.semesters.map((s) => s.period)).toEqual(['2022.2', '2022.1']);
    expect(report.chronologicalSemesters.map((s) => s.period)).toEqual([
      '2022.1',
      '2022.2',
    ]);

    const s1 = report.chronologicalSemesters[0];
    // 2022.1: MS(4)*6 + MI(2)*6 = 36 / 12 = 3.0
    expect(s1.semesterOrder).toBe(1);
    expect(s1.semesterIra).toBe(3);
    expect(s1.cumulativeIra).toBe(3);
    expect(s1.approvedCount).toBe(1);
    expect(s1.failedCount).toBe(1);
    expect(s1.approvalRate).toBe(50);
    expect(s1.approvedCredits).toBe(6);
    expect(s1.attemptedHours).toBe(180);
    expect(s1.iraDelta).toBeNull();

    const s2 = report.chronologicalSemesters[1];
    // 2022.2: SS(5)*6 + MS(4)*4 = 46 / 10 = 4.6
    // Acumulado com peso 1 (2022.1) e peso 2 (2022.2):
    // num = 36*1 + 46*2 = 128; den = 12*1 + 10*2 = 32 -> 128 / 32 = 4.0
    expect(s2.semesterOrder).toBe(2);
    expect(s2.semesterIra).toBe(4.6);
    expect(s2.cumulativeIra).toBe(4);
    expect(s2.approvedCount).toBe(2);
    expect(s2.failedCount).toBe(0);
    expect(s2.withdrawnCount).toBe(1);
    expect(s2.approvalRate).toBe(100);
    expect(s2.approvedCredits).toBe(10);
    expect(s2.attemptedHours).toBe(150);
    expect(s2.iraDelta).toBe(1.6);

    expect(report.totals.officialIra).toBe(4.15);
    expect(report.totals.computedIra).toBe(4);
    expect(report.totals.bestSemester).toEqual({
      period: '2022.2',
      semesterIra: 4.6,
    });
    expect(report.totals.peakCumulativeIra).toEqual({
      period: '2022.2',
      cumulativeIra: 4,
    });
    expect(report.totals.avgApprovedHoursPerSemester).toBe(120);
    expect(report.totals.heaviestSemester).toEqual({
      period: '2022.1',
      attemptedHours: 180,
      disciplinesCount: 2,
    });
    expect(report.totals.maxPerfectStreak).toBe(1);
    expect(report.totals.overcomeCount).toBe(1);
    expect(report.totals.mentionDistribution.SS).toBe(1);
    expect(report.totals.mentionDistribution.MS).toBe(2);
    expect(report.totals.mentionDistribution.MI).toBe(1);
  });

  it('não duplica trancamento já presente em completedDisciplines', () => {
    const profile = makeProfile({
      completedDisciplines: [
        {
          code: 'IFD0171',
          name: 'FÍSICA 1',
          workloadHours: 60,
          period: '2022.2',
          grade: '-',
          situation: 'TR',
          isCompleted: false,
        },
      ],
      trancadaEvents: [{ code: 'IFD0171', period: '2022.2' }],
    });

    const report = buildAcademicHistoryReport(profile);
    expect(report.semesters).toHaveLength(1);
    expect(report.semesters[0].withdrawnCount).toBe(1);
    expect(report.semesters[0].disciplines).toHaveLength(1);
  });
});

describe('filterSemesterHistory', () => {
  it('filtra por busca sem acento, menção e situação', () => {
    const report = buildAcademicHistoryReport(makeProfile());

    const bySearch = filterSemesterHistory(report.semesters, {
      searchQuery: 'calculo',
    });
    expect(bySearch.matchedCount).toBe(2);
    expect(bySearch.semesters).toHaveLength(2);

    const byMention = filterSemesterHistory(report.semesters, {
      mention: 'SS',
    });
    expect(byMention.matchedCount).toBe(1);
    expect(byMention.semesters[0].period).toBe('2022.2');

    const byWithdrawn = filterSemesterHistory(report.semesters, {
      situation: 'withdrawn',
    });
    expect(byWithdrawn.matchedCount).toBe(1);
    expect(byWithdrawn.semesters[0].disciplines[0].code).toBe('IFD0171');
  });
});

describe('ParseHistoricoUseCase + buildAcademicHistoryReport (reprovações anteriores)', () => {
  it('preserva disciplina reprovada em um semestre e aprovada em semestre posterior', async () => {
    const parser = new ParseHistoricoUseCase();
    const { profile } = await parser.execute({ rawText: MOCK_HISTORICO_TEXT });

    // completedDisciplines continua consolidado (1 entrada por código, APR vence REP)
    const consolidatedIfd = profile.completedDisciplines.filter(
      (d) => d.code === 'IFD0173',
    );
    expect(consolidatedIfd).toHaveLength(1);
    expect(consolidatedIfd[0].situation).toBe('APR');
    expect(consolidatedIfd[0].period).toBe('2023.1');

    // transcriptEntries preserva ambas as tentativas (2022.1 REP e 2023.1 APR)
    const report = buildAcademicHistoryReport(profile);
    const sem2022_1 = report.semesters.find((s) => s.period === '2022.1');
    const sem2023_1 = report.semesters.find((s) => s.period === '2023.1');

    expect(sem2022_1).toBeDefined();
    expect(sem2023_1).toBeDefined();

    const failedAttempt = sem2022_1!.disciplines.find((d) => d.code === 'IFD0173');
    const passedAttempt = sem2023_1!.disciplines.find((d) => d.code === 'IFD0173');

    expect(failedAttempt).toBeDefined();
    expect(failedAttempt?.situationCategory).toBe('failed');
    expect(failedAttempt?.mention).toBe('MI');

    expect(passedAttempt).toBeDefined();
    expect(passedAttempt?.situationCategory).toBe('approved');
    expect(passedAttempt?.mention).toBe('MM');
  });

  it('não contabiliza semestre enquanto ainda houver disciplina MATR/MATRICULADO nele', () => {
    const profile = makeProfile({
      completedDisciplines: [
        ...makeProfile().completedDisciplines,
        {
          code: 'CIC0205',
          name: 'IA',
          workloadHours: 60,
          period: '2026.2',
          grade: 'II',
          situation: 'REP',
          isCompleted: false,
        },
      ],
    });

    const report = buildAcademicHistoryReport(profile);
    expect(report.semesters.map((s) => s.period)).toEqual(['2022.2', '2022.1']);
    expect(report.chronologicalSemesters.map((s) => s.period)).toEqual([
      '2022.1',
      '2022.2',
    ]);
  });

  it('mantém 2026.2 em Semestres Anteriores quando aluno reprova em 2026.2 e se matricula na mesma matéria em 2026.4', async () => {
    const parser = new ParseHistoricoUseCase();
    const rawText = `
      Matrícula: 221000001
      Nome: DISCENTE TESTE
      Curso: ENGENHARIA DE COMPUTAÇÃO - BACHARELADO
      Componentes Curriculares Cursados/Cursando
      2026.2 ORGANIZAÇÃO E ARQUITETURA DE COMPUTADORES
      01 REPCIC0099 60 80,0 MI
      2026.2 SINAIS E SISTEMAS
      01 APRENE0067 60 95,0 MS
      2026.4 ORGANIZAÇÃO E ARQUITETURA DE COMPUTADORES
      01 MATRCIC0099 60 -- -
    `;

    const { profile } = await parser.execute({ rawText });

    const oacCompleted = profile.completedDisciplines.find((d) => d.code === 'CIC0099');
    expect(oacCompleted?.situation).toBe('MATR');
    expect(oacCompleted?.period).toBe('2026.4');

    const report = buildAcademicHistoryReport(profile);
    expect(report.semesters.map((s) => s.period)).toEqual(['2026.2']);
    expect(report.semesters[0].disciplines.map((d) => `${d.code}:${d.situation}`)).toEqual([
      'CIC0099:REP',
      'ENE0067:APR',
    ]);
  });
});
