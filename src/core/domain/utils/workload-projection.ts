import type {
  CurriculumDiscipline,
  CurriculumStructure,
} from "../entities/course";

export interface ProjectionDiscipline {
  code: string;
  workloadHours?: number;
}

export interface WorkloadProjectionInput {
  curriculum: Pick<
    CurriculumStructure,
    | "mandatoryDisciplines"
    | "electiveDisciplines"
    | "complementaryDisciplines"
    | "electiveGroups"
    | "maxElectiveHours"
  >;
  completedDisciplines: ProjectionDiscipline[];
  inProgressDisciplines: ProjectionDiscipline[];
  pendingMandatory: number;
  pendingOptional: number;
  pendingComplementary: number;
}

export interface WorkloadProjectionResult {
  mandatory: number;
  optional: number;
  complementary: number;
  total: number;
}

const DISC_CODE_RE = /\b[A-Z]{2,5}\d{3,4}\b/g;

function parseEquivalenceGroups(disc: CurriculumDiscipline): string[][] {
  const groups: string[][] = [];
  const raw = (disc.equivalencesRaw || "").trim();

  if (raw && raw !== "-") {
    for (const branch of raw.split(/\bOU\b|\|\|/i)) {
      const codes = Array.from(new Set(branch.match(DISC_CODE_RE) || []));
      if (codes.length > 0) groups.push(codes);
    }
  }

  if (groups.length === 0 && disc.equivalences?.length) {
    for (const eq of disc.equivalences) {
      const trimmed = eq.trim();
      if (trimmed) groups.push([trimmed]);
    }
  }

  return groups;
}

export function computeWorkloadProjection(
  input: WorkloadProjectionInput,
): WorkloadProjectionResult {
  const {
    curriculum,
    completedDisciplines,
    inProgressDisciplines,
    pendingMandatory,
    pendingOptional,
    pendingComplementary,
  } = input;

  const mandatoryList = curriculum.mandatoryDisciplines || [];
  const rawElectiveList = curriculum.electiveDisciplines || [];
  const seenElectives = new Set(rawElectiveList.map((d) => d.code));
  const extraGroupElectives: CurriculumDiscipline[] = [];
  for (const group of curriculum.electiveGroups || []) {
    for (const d of group.disciplines || []) {
      if (!seenElectives.has(d.code)) {
        seenElectives.add(d.code);
        extraGroupElectives.push(d);
      }
    }
  }
  const electiveList =
    extraGroupElectives.length > 0
      ? [...rawElectiveList, ...extraGroupElectives]
      : rawElectiveList;
  const complementaryList = curriculum.complementaryDisciplines || [];

  const mandatoryCodes = new Set(mandatoryList.map((d) => d.code));
  const electiveCodes = new Set(electiveList.map((d) => d.code));
  const complementaryCodes = new Set(complementaryList.map((d) => d.code));
  const matrixCodes = new Set([
    ...mandatoryCodes,
    ...electiveCodes,
    ...complementaryCodes,
  ]);

  // 1. Deduplica concluídas por código
  const completedHoursByCode = new Map<string, number | undefined>();
  for (const d of completedDisciplines) {
    const prev = completedHoursByCode.get(d.code);
    const hours =
      d.workloadHours && d.workloadHours > 0 ? d.workloadHours : undefined;
    if (!completedHoursByCode.has(d.code) || (prev == null && hours != null)) {
      completedHoursByCode.set(d.code, hours);
    }
  }
  const completedCodes = new Set(completedHoursByCode.keys());

  // 2. Deduplica em andamento por código, ignorando já concluídas ou sem carga válida
  const inProgressHoursByCode = new Map<string, number>();
  for (const d of inProgressDisciplines) {
    if (completedCodes.has(d.code)) continue;
    if (!d.workloadHours || d.workloadHours <= 0) continue;
    if (!inProgressHoursByCode.has(d.code)) {
      inProgressHoursByCode.set(d.code, d.workloadHours);
    }
  }

  // 3. Identifica alvos da matriz já cumpridos (direto ou por equivalência 100% concluída)
  //    e marca quais códigos concluídos fora da matriz foram consumidos por equivalência.
  const completedMatrixEquivUsed = new Set<string>();
  const isTargetAlreadyFulfilled = (disc: CurriculumDiscipline): boolean => {
    if (completedCodes.has(disc.code)) return true;
    for (const group of parseEquivalenceGroups(disc)) {
      if (group.every((c) => completedCodes.has(c))) {
        for (const c of group) completedMatrixEquivUsed.add(c);
        return true;
      }
    }
    return false;
  };

  const unfulfilledMandatory = mandatoryList.filter(
    (d) => !isTargetAlreadyFulfilled(d),
  );
  const unfulfilledElective = electiveList.filter(
    (d) => !isTargetAlreadyFulfilled(d),
  );
  const unfulfilledComplementary = complementaryList.filter(
    (d) => !isTargetAlreadyFulfilled(d),
  );

  // 4. Aloca disciplinas em andamento por prioridade (cada código consumido no máximo 1 vez)
  const consumedInProgress = new Set<string>();

  const allocateCategory = (targets: CurriculumDiscipline[]): number => {
    let rawHours = 0;

    // 4a. Correspondência direta com alvo não cumprido da categoria
    for (const target of targets) {
      if (
        inProgressHoursByCode.has(target.code) &&
        !consumedInProgress.has(target.code)
      ) {
        consumedInProgress.add(target.code);
        rawHours += inProgressHoursByCode.get(target.code)!;
      }
    }

    // 4b. Equivalências completas ou mistas (completed ∪ inProgress disponível)
    for (const target of targets) {
      if (consumedInProgress.has(target.code)) continue;
      for (const group of parseEquivalenceGroups(target)) {
        const groupInProgress: string[] = [];
        let satisfied = true;
        for (const code of group) {
          if (completedCodes.has(code)) continue;
          if (
            inProgressHoursByCode.has(code) &&
            !consumedInProgress.has(code)
          ) {
            groupInProgress.push(code);
            continue;
          }
          satisfied = false;
          break;
        }
        if (satisfied && groupInProgress.length > 0) {
          for (const code of groupInProgress) {
            consumedInProgress.add(code);
            rawHours += inProgressHoursByCode.get(code)!;
          }
          break;
        }
      }
    }

    return rawHours;
  };

  const rawMandatory = allocateCategory(unfulfilledMandatory);
  const rawOptionalMatrix = allocateCategory(unfulfilledElective);
  const rawComplementary = allocateCategory(unfulfilledComplementary);

  let rawFreeModule = 0;
  for (const [code, hours] of inProgressHoursByCode.entries()) {
    if (!consumedInProgress.has(code)) {
      rawFreeModule += hours;
    }
  }

  // 5. Estima saldo disponível do teto de eletivas/módulo livre (só quando confiável)
  let freeModuleCap: number | null = null;
  if (curriculum.maxElectiveHours != null && curriculum.maxElectiveHours >= 0) {
    let usedFreeModuleHours = 0;
    let reliable = true;

    for (const [code, hours] of completedHoursByCode.entries()) {
      if (matrixCodes.has(code) || completedMatrixEquivUsed.has(code)) continue;
      if (hours == null || hours <= 0) {
        reliable = false;
        break;
      }
      usedFreeModuleHours += hours;
    }

    if (reliable) {
      freeModuleCap = Math.max(
        0,
        curriculum.maxElectiveHours - usedFreeModuleHours,
      );
    }
  }

  // 6. Aplica limites por categoria sem transferir excedente entre categorias
  const mandatory = Math.min(rawMandatory, Math.max(0, pendingMandatory));
  const optionalPending = Math.max(0, pendingOptional);
  const optionalFromMatrix = Math.min(rawOptionalMatrix, optionalPending);
  const optionalStillPending = Math.max(
    0,
    optionalPending - optionalFromMatrix,
  );
  const freeModuleGain =
    freeModuleCap != null
      ? Math.min(rawFreeModule, freeModuleCap, optionalStillPending)
      : 0;
  const optional = optionalFromMatrix + freeModuleGain;
  const complementary = Math.min(
    rawComplementary,
    Math.max(0, pendingComplementary),
  );

  return {
    mandatory,
    optional,
    complementary,
    total: mandatory + optional + complementary,
  };
}
