import { useEffect, useRef, useState } from "react";

export interface UseSimulatedSyncProgressOptions {
  /** Sincronização atualmente em execução. */
  isSyncing: boolean;
  /** Etapas já concluídas sequencialmente (0..totalSteps). */
  completedSteps: number;
  /** Quantidade total de etapas. */
  totalSteps: number;
  /** Progresso intermediário real (0..1) dentro da etapa corrente. */
  subStageProgress?: number;
  /** Quando ocioso, indica se a sincronização já foi concluída ao menos uma vez. */
  isCompleted: boolean;
}

/**
 * Calcula o piso real e o teto assintótico da etapa atual para que a barra de
 * progresso avance continuamente durante etapas longas sem nunca ultrapassar o
 * próximo marcador de check antes da conclusão real.
 */
export function computeSyncStageBounds(
  completedSteps: number,
  totalSteps: number,
  subStageProgress = 0,
): { floor: number; ceiling: number } {
  const safeTotal = Math.max(1, totalSteps);
  const clampedCompleted = Math.max(0, Math.min(safeTotal, completedSteps));
  const stepSize = 100 / safeTotal;
  const clampedSub = Math.max(0, Math.min(1, subStageProgress));

  if (clampedCompleted >= safeTotal) {
    return { floor: 100, ceiling: 100 };
  }

  const floor = Math.min(
    98,
    Math.round(
      clampedCompleted * stepSize +
        clampedSub * stepSize * 0.55 +
        (clampedCompleted === 0 ? 4 : 1),
    ),
  );

  const ceiling = Math.min(
    98,
    Math.round((clampedCompleted + 1) * stepSize - 2),
  );

  return {
    floor: Math.min(floor, ceiling),
    ceiling: Math.max(floor, ceiling),
  };
}

/**
 * Avança um passo assintótico entre `current` e `ceiling` sem nunca regredir.
 */
export function stepSimulatedProgress(current: number, ceiling: number): number {
  if (current >= ceiling) return ceiling;
  const delta = Math.max(0.45, (ceiling - current) * 0.08);
  return Math.min(ceiling, Math.round((current + delta) * 10) / 10);
}

/**
 * Progresso contínuo (trickle) para a barra de sincronização mobile.
 * Elimina a sensação de travamento em etapas longas (ex.: scraping SIGAA + Aprender 3)
 * mantendo fidelidade aos checkpoints reais.
 */
export function useSimulatedSyncProgress({
  isSyncing,
  completedSteps,
  totalSteps,
  subStageProgress = 0,
  isCompleted,
}: UseSimulatedSyncProgressOptions): number {
  const { floor, ceiling } = computeSyncStageBounds(
    completedSteps,
    totalSteps,
    subStageProgress,
  );

  const [displayPercent, setDisplayPercent] = useState<number>(() =>
    isSyncing ? floor : isCompleted ? 100 : 0,
  );
  const wasSyncingRef = useRef(isSyncing);

  useEffect(() => {
    if (!isSyncing) {
      wasSyncingRef.current = false;
      setDisplayPercent(isCompleted ? 100 : 0);
      return;
    }

    const startedNewSync = !wasSyncingRef.current;
    wasSyncingRef.current = true;

    setDisplayPercent((prev) => {
      if (startedNewSync) return floor;
      return Math.max(prev, floor);
    });

    const intervalId = window.setInterval(() => {
      setDisplayPercent((prev) => stepSimulatedProgress(Math.max(prev, floor), ceiling));
    }, 400);

    return () => window.clearInterval(intervalId);
  }, [isSyncing, isCompleted, floor, ceiling]);

  return Math.round(displayPercent);
}
