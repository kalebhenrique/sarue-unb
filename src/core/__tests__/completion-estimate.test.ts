import { describe, it, expect } from 'vitest';
import { addSemesters, estimateCompletionSemester, semesterOrdinal } from '@/core';

const apr = (period: string, workloadHours: number) => ({
  period,
  workloadHours,
  isCompleted: true,
  situation: 'APR',
});

describe('addSemesters', () => {
  it('vira o ano', () => {
    expect(addSemesters('2027.2', 1)).toBe('2028.1');
    expect(addSemesters('2027.1', 3)).toBe('2028.2');
    expect(addSemesters('2027.1', 0)).toBe('2027.1');
  });

  it('ordena códigos AAAA.P', () => {
    expect(semesterOrdinal('2028.1')! > semesterOrdinal('2027.2')!).toBe(true);
    expect(semesterOrdinal('lixo')).toBeUndefined();
  });
});

describe('estimateCompletionSemester', () => {
  // Média: (360 + 240) / 2 semestres = 300 h
  const history = [apr('2024.1', 240), apr('2024.1', 120), apr('2024.2', 240)];

  it('usa a média e desconta as matriculadas no semestre em curso', () => {
    const disciplines = [
      ...history,
      { period: '2025.1', workloadHours: 300, isCompleted: false, situation: 'MATR' },
    ];
    // restante após 2025.1 = 900 - 300 = 600 → 2 semestres
    expect(estimateCompletionSemester(disciplines, 900)).toEqual({
      semester: '2026.1',
      averageHours: 300,
    });
  });

  it('conta semestres só com reprovação no ritmo', () => {
    const disciplines = [
      ...history,
      { period: '2025.1', workloadHours: 60, isCompleted: false, situation: 'REP' },
    ];
    // média 600 / 3 = 200; sem MATR, parte do semestre vigente (2026.2)
    const now = new Date(2026, 8, 1);
    expect(estimateCompletionSemester(disciplines, 400, now)).toEqual({
      semester: '2027.1',
      averageHours: 200,
    });
  });

  it('não reduz a média histórica quando semestre atual tem reprovação parcial junto com MATR', () => {
    const disciplines = [
      ...history,
      { period: '2025.1', workloadHours: 240, isCompleted: false, situation: 'MATR' },
      { period: '2025.1', workloadHours: 60, isCompleted: false, situation: 'REP' },
    ];
    // 2025.1 ainda tem MATR: média continua 300h; restante após 2025.1 = 900 - 240 = 660 → 3 semestres
    expect(estimateCompletionSemester(disciplines, 900)).toEqual({
      semester: '2026.2',
      averageHours: 300,
    });
  });

  it('retorna undefined sem CH restante ou sem histórico', () => {
    expect(estimateCompletionSemester(history, 0)).toBeUndefined();
    expect(estimateCompletionSemester([], 900)).toBeUndefined();
  });
});
