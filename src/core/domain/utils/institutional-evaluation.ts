import type {
  EvaluationAnswers,
  EvaluationReminderState,
  InstitutionalEvaluation,
  InstitutionalEvaluationChoice,
  InstitutionalEvaluationComment,
  InstitutionalEvaluationQuestion,
  InstitutionalEvaluationTarget,
  InstitutionalQuestionnaire,
} from '../entities/institutional-evaluation';

export const MAX_EVALUATION_COMMENT_BYTES = 600;

export function toLocalIsoDate(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function isEvaluationOpenOn(
  evaluation: InstitutionalEvaluation,
  today: string = toLocalIsoDate(),
): boolean {
  return (
    evaluation.responseStartsOn <= today && today <= evaluation.responseEndsOn
  );
}

/** Avaliações com período aberto em `today` (`AAAA-MM-DD`) e ainda pendentes. */
export function getAvailableEvaluations(
  evaluations: InstitutionalEvaluation[],
  today: string = toLocalIsoDate(),
): InstitutionalEvaluation[] {
  return evaluations.filter(
    (item) => !item.answered && isEvaluationOpenOn(item, today),
  );
}

export function getEvaluationDaysLeft(
  responseEndsOn: string,
  today: string = toLocalIsoDate(),
): number {
  const [ey, em, ed] = responseEndsOn.split('-').map(Number);
  const [ty, tm, td] = today.split('-').map(Number);
  if (!ey || !em || !ed || !ty || !tm || !td) return -1;
  const endDate = new Date(ey, em - 1, ed);
  const todayDate = new Date(ty, tm - 1, td);
  return Math.round((endDate.getTime() - todayDate.getTime()) / 86_400_000);
}

export function formatIsoDateBr(isoDate: string): string {
  const [year, month, day] = isoDate.split('-');
  if (!year || !month || !day) return isoDate;
  return `${day}/${month}/${year}`;
}

/**
 * Decide se a modal de lembrete deve abrir neste arranque do app:
 * - Nunca abre na 1ª abertura do app (`appOpenCount < 2`).
 * - Só abre se houver avaliação aberta e ainda não respondida.
 * - Depois de dispensada, só reaparece uma única vez no último dia do prazo (`daysLeft === 0`).
 */
export function shouldShowEvaluationReminderModal(params: {
  evaluation: InstitutionalEvaluation | null;
  today?: string;
  appOpenCount: number;
  reminderState: EvaluationReminderState;
}): boolean {
  const { evaluation, appOpenCount, reminderState } = params;
  const today = params.today ?? toLocalIsoDate();
  if (!evaluation || evaluation.answered) return false;
  if (!isEvaluationOpenOn(evaluation, today)) return false;
  if (appOpenCount < 2) return false;

  const daysLeft = getEvaluationDaysLeft(evaluation.responseEndsOn, today);
  if (!reminderState.dismissed) {
    return true;
  }
  if (daysLeft === 0 && !reminderState.lastDayDismissed) {
    return true;
  }
  return false;
}

export function updateEvaluationAnswers(
  questionnaire: InstitutionalQuestionnaire,
  edits: EvaluationAnswers,
  patch: EvaluationAnswers,
): EvaluationAnswers {
  const originals = new Map<string, string | null>();
  for (const target of questionnaire.targets) {
    for (const question of target.questions) {
      originals.set(question.field, question.answer);
    }
  }
  for (const comment of questionnaire.comments) {
    originals.set(comment.field, comment.text);
    if (comment.instructorField) {
      originals.set(comment.instructorField, comment.instructorAnswer);
    }
  }

  const next: EvaluationAnswers = { ...edits };
  for (const [field, value] of Object.entries(patch)) {
    if (!originals.has(field)) continue;
    if ((value ?? '') === (originals.get(field) ?? '')) {
      delete next[field];
    } else {
      next[field] = value || null;
    }
  }
  return next;
}

export function getFieldValue(
  edits: EvaluationAnswers,
  field: string,
  original: string | null,
): string {
  return (Object.prototype.hasOwnProperty.call(edits, field)
    ? edits[field]
    : original) ?? '';
}

export function cleanQuestionPrompt(prompt: string): string {
  return prompt
    .replace(/^\s*(?:\d+(?:\.\d+)+\.?|\d+[.)])\s+/u, '')
    .replaceAll('A professora / O professor', 'O docente')
    .replaceAll('da professora / do professor', 'do docente');
}

export function getAnswerLabel(
  question: InstitutionalEvaluationQuestion,
  edits: EvaluationAnswers,
): string | undefined {
  const value = getFieldValue(edits, question.field, question.answer);
  if (value === '') return undefined;
  return question.choices.find((choice) => choice.value === value)?.label;
}

export function countAnsweredQuestions(
  target: InstitutionalEvaluationTarget,
  edits: EvaluationAnswers,
): number {
  return target.questions.filter(
    (question) => getFieldValue(edits, question.field, question.answer) !== '',
  ).length;
}

export interface RatingScale {
  numbers: InstitutionalEvaluationChoice[];
  notApplicable: InstitutionalEvaluationChoice;
}

export function extractRatingScale(
  question: InstitutionalEvaluationQuestion,
): RatingScale | undefined {
  const numbers = question.choices.filter((choice) =>
    /^(?:[0-9]|10)$/.test(choice.label),
  );
  const notApplicable = question.choices.filter(
    (choice) => choice.label === 'N/A',
  );
  const sorted = [...numbers].sort((a, b) => Number(a.label) - Number(b.label));
  if (
    sorted.length !== 11 ||
    sorted.some((choice, index) => Number(choice.label) !== index) ||
    notApplicable.length !== 1 ||
    question.choices.length !== 12 ||
    new Set(question.choices.map((choice) => choice.value)).size !== 12
  ) {
    return undefined;
  }
  return { numbers: sorted, notApplicable: notApplicable[0] };
}

/**
 * Calcula o tamanho real do comentário no envio ISO-8859-1 do SIGAA:
 * caracteres fora do Latin-1 viram `&#NNNN;` e consomem mais bytes.
 */
export function countSigaaCommentBytes(text: string): number {
  const normalized = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  let bytes = 0;
  for (const ch of normalized) {
    const code = ch.codePointAt(0) ?? 0;
    if (code <= 0xff) {
      bytes += 1;
    } else {
      bytes += `&#${code};`.length;
    }
  }
  return bytes;
}

const normalizeKey = (value: string) =>
  value
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLocaleUpperCase('pt-BR');

const extractSubjectCode = (label: string) => label.split(' - ')[0]?.trim() ?? '';

export function getCommentAllRecipientValue(
  comment: InstitutionalEvaluationComment,
): string | undefined {
  const choices = comment.instructorChoices.filter(
    (choice) => choice.label === 'Todos',
  );
  return choices.length === 1 ? choices[0]?.value : undefined;
}

export function findCommentClassroomId(
  comment: InstitutionalEvaluationComment,
  targets: InstitutionalEvaluationTarget[],
): number | undefined {
  const separator = comment.label.indexOf(' - ');
  if (separator < 0) return undefined;
  const code = normalizeKey(comment.label.slice(0, separator));
  const names = comment.label
    .slice(separator + 3)
    .split(',')
    .map(normalizeKey)
    .sort();

  const groups = new Map<number, InstitutionalEvaluationTarget[]>();
  for (const target of targets) {
    const group = groups.get(target.classroomSigaaId) ?? [];
    group.push(target);
    groups.set(target.classroomSigaaId, group);
  }

  const matches = [...groups].filter(([, group]) => {
    const instructors = group
      .map((target) => normalizeKey(target.instructor))
      .sort();
    return (
      group.every(
        (target) =>
          normalizeKey(extractSubjectCode(target.classroomLabel)) === code,
      ) &&
      new Set(instructors).size === instructors.length &&
      names.length === instructors.length &&
      names.every((name, idx) => name === instructors[idx])
    );
  });

  return matches.length === 1 ? matches[0]?.[0] : undefined;
}

export function getCommentTargets(
  comment: InstitutionalEvaluationComment,
  targets: InstitutionalEvaluationTarget[],
): InstitutionalEvaluationTarget[] {
  const classroomId = findCommentClassroomId(comment, targets);
  if (classroomId === undefined) return [];
  const group = targets.filter(
    (target) => target.classroomSigaaId === classroomId,
  );
  if (!comment.instructorField) {
    return group.length === 1 ? group : [];
  }
  return getCommentAllRecipientValue(comment) === undefined ? [] : group;
}
