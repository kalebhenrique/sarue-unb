import { beforeEach, describe, expect, it } from 'vitest';
import {
  clearCachedEnrollmentSnapshot,
  loadCachedEnrollmentSnapshot,
  saveCachedEnrollmentSnapshot,
} from '../infrastructure/sigaa-enrollment.service';
import type { SigaaEnrollmentSnapshot } from '../infrastructure/bindings';

const sampleSnapshot: SigaaEnrollmentSnapshot = {
  regularPeriod: {
    kind: 'regular',
    isOpen: false,
    semester: null,
    message: 'Fora do período oficial de matrículas on-line.',
  },
  summerPeriod: {
    kind: 'summer',
    isOpen: true,
    semester: '2026.4',
    message: null,
  },
  regularReceipt: null,
  summerReceipt: {
    kind: 'summer',
    semester: '2026.4',
    receiptNumber: null,
    items: [
      {
        disciplineCode: 'CIC0099',
        disciplineName: 'OAC',
        classCode: '01',
        classroom: 'A definir',
        scheduleCode: '23456M1234',
        status: 'EM ESPERA',
        isPending: true,
      },
    ],
  },
  fetchedAt: '2026-12-22T12:00:00Z',
};

describe('enrollment snapshot cache', () => {
  const store = new Map<string, string>();

  beforeEach(() => {
    store.clear();
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: {
        localStorage: {
          getItem: (key: string) => store.get(key) ?? null,
          setItem: (key: string, value: string) => store.set(key, value),
          removeItem: (key: string) => store.delete(key),
        },
      },
    });
  });

  it('saves, loads and clears snapshot cleanly', () => {
    expect(loadCachedEnrollmentSnapshot()).toBeNull();
    saveCachedEnrollmentSnapshot(sampleSnapshot);
    expect(loadCachedEnrollmentSnapshot()).toEqual(sampleSnapshot);
    clearCachedEnrollmentSnapshot();
    expect(loadCachedEnrollmentSnapshot()).toBeNull();
  });
});
