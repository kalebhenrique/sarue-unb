import { describe, expect, it } from 'vitest';
import type { CurriculumDiscipline } from '../domain/entities/course';
import { computeWorkloadProjection } from '../domain/utils/workload-projection';

function makeDisc(
  code: string,
  nature: CurriculumDiscipline['nature'],
  workloadHours = 60,
  extra?: Partial<CurriculumDiscipline>,
): CurriculumDiscipline {
  return {
    code,
    name: code,
    workloadHours,
    nature,
    prerequisites: [],
    corequisites: [],
    equivalences: [],
    ...extra,
  };
}

const BASE_CURRICULUM = {
  maxElectiveHours: 360,
  mandatoryDisciplines: [
    makeDisc('OBR0001', 'Obrigatória', 60, {
      equivalencesRaw: '( EQV0001 E EQV0002 )',
    }),
    makeDisc('OBR0002', 'Obrigatória', 360),
  ],
  electiveDisciplines: [
    makeDisc('OPT0001', 'Optativa', 60, {
      equivalences: ['EQV0001'],
    }),
    makeDisc('OPT0002', 'Optativa', 120),
  ],
  complementaryDisciplines: [
    makeDisc('CMP0001', 'Complementar', 30, {
      equivalences: ['EQV0003'],
    }),
  ],
};

describe('computeWorkloadProjection', () => {
  it.each([
    [0, 60],
    [330, 30],
    [360, 0],
    [420, 0],
  ])(
    'limita módulo livre ao saldo da matriz (usadas=%i -> ganho=%i)',
    (usadas, ganho) => {
      const completed = usadas > 0 ? [{ code: 'LIV0001', workloadHours: usadas }] : [];
      const res = computeWorkloadProjection({
        curriculum: BASE_CURRICULUM,
        completedDisciplines: completed,
        inProgressDisciplines: [{ code: 'LIV0002', workloadHours: 60 }],
        pendingMandatory: 300,
        pendingOptional: 100,
        pendingComplementary: 100,
      });
      expect(res).toEqual({
        mandatory: 0,
        optional: ganho,
        complementary: 0,
        total: ganho,
      });
    },
  );

  it('apenas módulo livre concluído reduz o teto (obrigatórias e optativas não consomem)', () => {
    const res = computeWorkloadProjection({
      curriculum: BASE_CURRICULUM,
      completedDisciplines: [
        { code: 'OBR0002', workloadHours: 600 },
        { code: 'OPT0002', workloadHours: 480 },
        { code: 'LIV0001', workloadHours: 330 },
      ],
      inProgressDisciplines: [{ code: 'LIV0002', workloadHours: 60 }],
      pendingMandatory: 300,
      pendingOptional: 100,
      pendingComplementary: 100,
    });
    expect(res.optional).toBe(30);
  });

  it('reserva optativas da matriz com prioridade e limita módulo livre ao restante (ex.: 40h)', () => {
    const res = computeWorkloadProjection({
      curriculum: BASE_CURRICULUM,
      completedDisciplines: [
        { code: 'LIV0001', workloadHours: 300 },
        { code: 'LIV0001', workloadHours: 300 }, // duplicada no histórico: conta 1x
      ],
      inProgressDisciplines: [
        { code: 'OPT0001', workloadHours: 60 },
        { code: 'LIV0002', workloadHours: 60 },
      ],
      pendingMandatory: 300,
      pendingOptional: 100,
      pendingComplementary: 100,
    });
    expect(res).toEqual({
      mandatory: 0,
      optional: 100, // 60h OPT0001 + 40h de LIV0002
      complementary: 0,
      total: 100,
    });
  });

  it.each([
    [300, 30],
    [330, 0],
    [360, 0],
  ])(
    'equivalência mista (30h concluída + 30h cursando -> OBR 60h) projeta só 30h novas em obrigatórias',
    (usadas, opcionaisEsperadas) => {
      const res = computeWorkloadProjection({
        curriculum: BASE_CURRICULUM,
        completedDisciplines: [
          { code: 'LIV0001', workloadHours: usadas },
          { code: 'EQV0002', workloadHours: 30 },
        ],
        inProgressDisciplines: [
          { code: 'EQV0001', workloadHours: 30 },
          { code: 'LIV0002', workloadHours: 60 },
        ],
        pendingMandatory: 300,
        pendingOptional: 100,
        pendingComplementary: 100,
      });
      expect(res).toEqual({
        mandatory: 30,
        optional: opcionaisEsperadas,
        complementary: 0,
        total: 30 + opcionaisEsperadas,
      });
    },
  );

  it('equivalência de optativa independe do teto de módulo livre (max = 0)', () => {
    const res = computeWorkloadProjection({
      curriculum: { ...BASE_CURRICULUM, maxElectiveHours: 0 },
      completedDisciplines: [],
      inProgressDisciplines: [{ code: 'EQV0001', workloadHours: 60 }],
      pendingMandatory: 300,
      pendingOptional: 100,
      pendingComplementary: 100,
    });
    expect(res.optional).toBe(60);
  });

  it('limita cada categoria pela própria pendência sem transferir excedente', () => {
    const res = computeWorkloadProjection({
      curriculum: BASE_CURRICULUM,
      completedDisciplines: [],
      inProgressDisciplines: [
        { code: 'OBR0002', workloadHours: 360 },
        { code: 'OPT0002', workloadHours: 120 },
        { code: 'LIV0002', workloadHours: 60 },
      ],
      pendingMandatory: 300,
      pendingOptional: 100,
      pendingComplementary: 100,
    });
    expect(res).toEqual({
      mandatory: 300,
      optional: 100,
      complementary: 0,
      total: 400,
    });
  });

  it('prioridade de grupo completo (Obrigatória > Optativa > Complementar) sem dupla contagem', () => {
    const res = computeWorkloadProjection({
      curriculum: BASE_CURRICULUM,
      completedDisciplines: [],
      inProgressDisciplines: [
        { code: 'EQV0001', workloadHours: 30 },
        { code: 'EQV0002', workloadHours: 30 },
        { code: 'EQV0003', workloadHours: 30 },
      ],
      pendingMandatory: 300,
      pendingOptional: 100,
      pendingComplementary: 100,
    });
    expect(res).toEqual({
      mandatory: 60,
      optional: 0,
      complementary: 30,
      total: 90,
    });
  });

  it('equivalência já concluída não gasta teto e alvo equivalente não volta a ser projetado', () => {
    const res = computeWorkloadProjection({
      curriculum: { ...BASE_CURRICULUM, maxElectiveHours: 60 },
      completedDisciplines: [{ code: 'EQV0001', workloadHours: 60 }],
      inProgressDisciplines: [
        { code: 'OPT0001', workloadHours: 60 },
        { code: 'LIV0002', workloadHours: 60 },
      ],
      pendingMandatory: 300,
      pendingOptional: 100,
      pendingComplementary: 100,
    });
    expect(res.optional).toBe(60); // OPT0001 já cumprida = 0; LIV0002 usa os 60h livres
  });

  it('sem saldo confiável (sem maxElectiveHours ou carga ausente) preserva obrigatórias e optativas da matriz', () => {
    const withoutCap = computeWorkloadProjection({
      curriculum: { ...BASE_CURRICULUM, maxElectiveHours: undefined },
      completedDisciplines: [],
      inProgressDisciplines: [
        { code: 'OBR0001', workloadHours: 60 },
        { code: 'OPT0001', workloadHours: 60 },
        { code: 'LIV0002', workloadHours: 60 },
      ],
      pendingMandatory: 300,
      pendingOptional: 100,
      pendingComplementary: 100,
    });
    expect(withoutCap).toEqual({
      mandatory: 60,
      optional: 60,
      complementary: 0,
      total: 120,
    });

    const missingHours = computeWorkloadProjection({
      curriculum: BASE_CURRICULUM,
      completedDisciplines: [{ code: 'LIV0001', workloadHours: undefined }],
      inProgressDisciplines: [
        { code: 'OBR0001', workloadHours: 60 },
        { code: 'OPT0001', workloadHours: 60 },
        { code: 'LIV0002', workloadHours: 60 },
      ],
      pendingMandatory: 300,
      pendingOptional: 100,
      pendingComplementary: 100,
    });
    expect(missingHours).toEqual({
      mandatory: 60,
      optional: 60,
      complementary: 0,
      total: 120,
    });
  });

  it('ignora disciplina já aprovada, duplicada ou sem carga válida', () => {
    const res = computeWorkloadProjection({
      curriculum: BASE_CURRICULUM,
      completedDisciplines: [{ code: 'LIV0002', workloadHours: 60 }],
      inProgressDisciplines: [
        { code: 'OBR0001', workloadHours: 60 },
        { code: 'OBR0001', workloadHours: 60 },
        { code: 'LIV0002', workloadHours: 60 },
        { code: 'SEM0001', workloadHours: 0 },
      ],
      pendingMandatory: 300,
      pendingOptional: 100,
      pendingComplementary: 100,
    });
    expect(res).toEqual({
      mandatory: 60,
      optional: 0,
      complementary: 0,
      total: 60,
    });
  });
});
