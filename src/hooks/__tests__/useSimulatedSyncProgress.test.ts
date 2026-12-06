import { describe, it, expect } from 'vitest';
import {
  computeSyncStageBounds,
  stepSimulatedProgress,
} from '../useSimulatedSyncProgress';

describe('useSimulatedSyncProgress helpers', () => {
  it('mantém piso e teto dentro da etapa sem nunca cruzar o próximo checkpoint', () => {
    // Etapa 0 de 4 (0% -> 25%): teto deve parar antes de 25%
    const stage0 = computeSyncStageBounds(0, 4, 0);
    expect(stage0.floor).toBeGreaterThanOrEqual(4);
    expect(stage0.ceiling).toBeLessThan(25);

    // Sub-etapa concluída na etapa 0 (ex.: SIGAA terminou antes do Aprender 3)
    const stage0Half = computeSyncStageBounds(0, 4, 0.5);
    expect(stage0Half.floor).toBeGreaterThan(stage0.floor);
    expect(stage0Half.ceiling).toBe(stage0.ceiling);

    // Etapa 1 de 4 (25% -> 50%): teto deve parar antes de 50%
    const stage1 = computeSyncStageBounds(1, 4, 0);
    expect(stage1.floor).toBeGreaterThanOrEqual(25);
    expect(stage1.ceiling).toBeLessThan(50);

    // Etapa concluída
    const done = computeSyncStageBounds(4, 4, 0);
    expect(done.floor).toBe(100);
    expect(done.ceiling).toBe(100);
  });

  it('avança continuamente em direção ao teto sem nunca regredir ou ultrapassar', () => {
    const ceiling = 23;
    let current = 4;
    for (let i = 0; i < 40; i++) {
      const next = stepSimulatedProgress(current, ceiling);
      expect(next).toBeGreaterThanOrEqual(current);
      expect(next).toBeLessThanOrEqual(ceiling);
      current = next;
    }
    expect(current).toBe(ceiling);
  });
});
