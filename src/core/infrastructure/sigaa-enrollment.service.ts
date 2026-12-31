import { STORAGE_KEYS } from '@/lib/storage-keys';
import { saveStudentDocumentPdf } from './student-documents.service';
import type {
  EnrollmentFlowKind,
  EnrollmentPeriodStatus,
  EnrollmentReceipt,
  SigaaEnrollmentSnapshot,
} from './bindings';

export type {
  EnrollmentFlowKind,
  EnrollmentPeriodStatus,
  EnrollmentReceipt,
  SigaaEnrollmentSnapshot,
};

function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

const listeners = new Set<() => void>();

export function subscribeToEnrollmentSnapshot(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function notifyListeners() {
  listeners.forEach((fn) => fn());
}

export function loadCachedEnrollmentSnapshot(): SigaaEnrollmentSnapshot | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEYS.ENROLLMENT_SNAPSHOT);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SigaaEnrollmentSnapshot;
    if (!parsed || typeof parsed !== 'object' || !parsed.regularPeriod || !parsed.summerPeriod) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function saveCachedEnrollmentSnapshot(snapshot: SigaaEnrollmentSnapshot): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(STORAGE_KEYS.ENROLLMENT_SNAPSHOT, JSON.stringify(snapshot));
  } catch {
    // storage indisponível
  }
  notifyListeners();
}

export function clearCachedEnrollmentSnapshot(): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.removeItem(STORAGE_KEYS.ENROLLMENT_SNAPSHOT);
  } catch {
    // storage indisponível
  }
  notifyListeners();
}

export function mergeEnrollmentSnapshotWithCache(
  incoming: SigaaEnrollmentSnapshot,
  cached: SigaaEnrollmentSnapshot | null,
): SigaaEnrollmentSnapshot {
  if (!cached) return incoming;
  return {
    ...incoming,
    regularReceipt:
      incoming.regularReceipt ??
      (incoming.regularReceiptUnavailable ? cached.regularReceipt : null),
    summerReceipt:
      incoming.summerReceipt ??
      (incoming.summerReceiptUnavailable ? cached.summerReceipt : null),
  };
}

export async function fetchAndCacheEnrollmentSnapshot(
  matricula: string,
  senha: string,
): Promise<SigaaEnrollmentSnapshot | null> {
  if (!isTauriRuntime()) return null;
  const { commands } = await import('./bindings');
  const res = await commands.fetchSigaaEnrollmentSnapshot(matricula, senha);
  if (res.status === 'error') {
    throw new Error(res.error);
  }
  const merged = mergeEnrollmentSnapshotWithCache(
    res.data,
    loadCachedEnrollmentSnapshot(),
  );
  saveCachedEnrollmentSnapshot(merged);
  return merged;
}

export async function fetchSigaaEnrollmentReceiptPdf(
  matricula: string,
  senha: string,
  kind: EnrollmentFlowKind,
): Promise<string> {
  if (!isTauriRuntime()) {
    throw new Error('Disponível apenas no aplicativo conectado ao SIGAA.');
  }
  const { commands } = await import('./bindings');
  const res = await commands.fetchSigaaEnrollmentReceiptPdf(matricula, senha, kind);
  if (res.status === 'error') {
    throw new Error(res.error);
  }
  return res.data;
}

export async function downloadAndSaveEnrollmentReceiptPdf(params: {
  matricula: string;
  senha: string;
  kind: EnrollmentFlowKind;
  year: string;
  period: string;
}): Promise<{
  filename: string;
  outcome: 'saved' | 'shared' | 'cancelled';
  uri: string | null;
}> {
  const base64Pdf = await fetchSigaaEnrollmentReceiptPdf(
    params.matricula,
    params.senha,
    params.kind,
  );
  const filename =
    params.kind === 'summer'
      ? `comprovante-matricula-ferias-${params.year}-${params.period}.pdf`
      : `comprovante-matricula-${params.year}-${params.period}.pdf`;
  const saveResult = await saveStudentDocumentPdf(
    base64Pdf,
    filename,
    'Salvar comprovante de matrícula',
  );
  return { filename, outcome: saveResult.outcome, uri: saveResult.uri ?? null };
}
