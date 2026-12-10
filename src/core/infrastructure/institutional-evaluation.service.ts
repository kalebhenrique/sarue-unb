import { STORAGE_KEYS } from '@/lib/storage-keys';
import type {
  EvaluationAnswers,
  EvaluationReminderState,
  InstitutionalEvaluation,
  InstitutionalEvaluationSubmitResult,
  InstitutionalQuestionnaire,
} from '../domain/entities/institutional-evaluation';

const CACHE_TTL_MS = 1000 * 60 * 60 * 4; // 4 horas

interface CachedEvaluations {
  fetchedAt: number;
  owner?: string;
  items: InstitutionalEvaluation[];
}

function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export function incrementAppOpenCount(): number {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.APP_OPEN_COUNT);
    const current = raw ? Number.parseInt(raw, 10) : 0;
    const next = Number.isFinite(current) && current >= 0 ? current + 1 : 1;
    localStorage.setItem(STORAGE_KEYS.APP_OPEN_COUNT, String(next));
    return next;
  } catch {
    return 1;
  }
}

export function readAppOpenCount(): number {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.APP_OPEN_COUNT);
    const parsed = raw ? Number.parseInt(raw, 10) : 0;
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

export function readEvaluationReminderState(
  sigaaId: number,
): EvaluationReminderState {
  try {
    const raw = localStorage.getItem(
      STORAGE_KEYS.INSTITUTIONAL_EVALUATION_REMINDER,
    );
    if (!raw) return { dismissed: false, lastDayDismissed: false };
    const map = JSON.parse(raw) as Record<string, EvaluationReminderState>;
    const entry = map[String(sigaaId)];
    if (!entry) return { dismissed: false, lastDayDismissed: false };
    return {
      dismissed: Boolean(entry.dismissed),
      lastDayDismissed: Boolean(entry.lastDayDismissed),
    };
  } catch {
    return { dismissed: false, lastDayDismissed: false };
  }
}

export function writeEvaluationReminderState(
  sigaaId: number,
  state: EvaluationReminderState,
): void {
  try {
    const raw = localStorage.getItem(
      STORAGE_KEYS.INSTITUTIONAL_EVALUATION_REMINDER,
    );
    const map: Record<string, EvaluationReminderState> = raw
      ? (JSON.parse(raw) as Record<string, EvaluationReminderState>)
      : {};
    map[String(sigaaId)] = state;
    localStorage.setItem(
      STORAGE_KEYS.INSTITUTIONAL_EVALUATION_REMINDER,
      JSON.stringify(map),
    );
  } catch {
    // storage indisponível
  }
}

export function readCachedEvaluations(): CachedEvaluations | null {
  try {
    const raw = localStorage.getItem(
      STORAGE_KEYS.INSTITUTIONAL_EVALUATIONS_CACHE,
    );
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedEvaluations;
    if (!Array.isArray(parsed.items) || typeof parsed.fetchedAt !== 'number') {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function writeCachedEvaluations(
  items: InstitutionalEvaluation[],
  owner?: string,
): void {
  try {
    const payload: CachedEvaluations = { fetchedAt: Date.now(), owner, items };
    localStorage.setItem(
      STORAGE_KEYS.INSTITUTIONAL_EVALUATIONS_CACHE,
      JSON.stringify(payload),
    );
  } catch {
    // storage indisponível
  }
}

export function isEvaluationsCacheFresh(cache: CachedEvaluations | null): boolean {
  if (!cache) return false;
  return Date.now() - cache.fetchedAt < CACHE_TTL_MS;
}

interface CachedQuestionnaireEntry {
  fetchedAt: number;
  questionnaire: InstitutionalQuestionnaire;
}

export function readCachedQuestionnaire(
  sigaaId: number,
): InstitutionalQuestionnaire | null {
  try {
    const raw = localStorage.getItem(
      STORAGE_KEYS.INSTITUTIONAL_QUESTIONNAIRE_CACHE,
    );
    if (!raw) return null;
    const map = JSON.parse(raw) as Record<string, CachedQuestionnaireEntry>;
    const entry = map[String(sigaaId)];
    if (!entry?.questionnaire || !Array.isArray(entry.questionnaire.targets)) {
      return null;
    }
    return entry.questionnaire;
  } catch {
    return null;
  }
}

export function writeCachedQuestionnaire(
  questionnaire: InstitutionalQuestionnaire,
): void {
  try {
    const raw = localStorage.getItem(
      STORAGE_KEYS.INSTITUTIONAL_QUESTIONNAIRE_CACHE,
    );
    const map: Record<string, CachedQuestionnaireEntry> = raw
      ? (JSON.parse(raw) as Record<string, CachedQuestionnaireEntry>)
      : {};
    map[String(questionnaire.evaluation.sigaaId)] = {
      fetchedAt: Date.now(),
      questionnaire,
    };
    localStorage.setItem(
      STORAGE_KEYS.INSTITUTIONAL_QUESTIONNAIRE_CACHE,
      JSON.stringify(map),
    );
  } catch {
    // storage indisponível
  }
}

export function clearCachedQuestionnaire(sigaaId: number): void {
  try {
    const raw = localStorage.getItem(
      STORAGE_KEYS.INSTITUTIONAL_QUESTIONNAIRE_CACHE,
    );
    if (!raw) return;
    const map = JSON.parse(raw) as Record<string, CachedQuestionnaireEntry>;
    delete map[String(sigaaId)];
    localStorage.setItem(
      STORAGE_KEYS.INSTITUTIONAL_QUESTIONNAIRE_CACHE,
      JSON.stringify(map),
    );
  } catch {
    // storage indisponível
  }
}

export function clearAllInstitutionalEvaluationData(
  resetAppOpenCount = false,
): void {
  try {
    localStorage.removeItem(STORAGE_KEYS.INSTITUTIONAL_EVALUATIONS_CACHE);
    localStorage.removeItem(STORAGE_KEYS.INSTITUTIONAL_QUESTIONNAIRE_CACHE);
    localStorage.removeItem(STORAGE_KEYS.INSTITUTIONAL_EVALUATION_REMINDER);
    if (resetAppOpenCount) {
      localStorage.removeItem(STORAGE_KEYS.APP_OPEN_COUNT);
    }
  } catch {
    // storage indisponível
  }
}

export async function fetchSigaaInstitutionalEvaluations(
  matricula: string,
  senha: string,
): Promise<InstitutionalEvaluation[]> {
  if (!isTauriRuntime()) return [];
  const { commands } = await import('./bindings');
  const result = await commands.fetchSigaaInstitutionalEvaluations(
    matricula,
    senha,
  );
  if (result.status === 'error') {
    throw new Error(result.error);
  }
  return result.data;
}

export async function fetchSigaaInstitutionalQuestionnaire(
  matricula: string,
  senha: string,
  evaluationId: number,
): Promise<InstitutionalQuestionnaire> {
  if (!isTauriRuntime()) {
    throw new Error('Disponível apenas no aplicativo conectado ao SIGAA.');
  }
  const { commands } = await import('./bindings');
  const result = await commands.fetchSigaaInstitutionalQuestionnaire(
    matricula,
    senha,
    evaluationId,
  );
  if (result.status === 'error') {
    throw new Error(result.error);
  }
  return result.data;
}

export async function saveSigaaInstitutionalEvaluationDraft(
  matricula: string,
  senha: string,
  evaluationId: number,
  answers: EvaluationAnswers,
): Promise<InstitutionalQuestionnaire> {
  if (!isTauriRuntime()) {
    throw new Error('Disponível apenas no aplicativo conectado ao SIGAA.');
  }
  const { commands } = await import('./bindings');
  const result = await commands.saveSigaaInstitutionalEvaluationDraft(
    matricula,
    senha,
    evaluationId,
    answers,
  );
  if (result.status === 'error') {
    throw new Error(result.error);
  }
  return result.data;
}

export async function submitSigaaInstitutionalEvaluation(
  matricula: string,
  senha: string,
  evaluationId: number,
  answers: EvaluationAnswers,
): Promise<InstitutionalEvaluationSubmitResult> {
  if (!isTauriRuntime()) {
    throw new Error('Disponível apenas no aplicativo conectado ao SIGAA.');
  }
  const { commands } = await import('./bindings');
  const result = await commands.submitSigaaInstitutionalEvaluation(
    matricula,
    senha,
    evaluationId,
    answers,
  );
  if (result.status === 'error') {
    throw new Error(result.error);
  }
  return result.data;
}
