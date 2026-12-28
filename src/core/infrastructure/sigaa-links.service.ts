import { STORAGE_KEYS } from '@/lib/storage-keys';
import type { SigaaLinkOption } from '../domain/entities/credential';

export const LINK_CHOICE_REQUIRED_PREFIX = 'LINK_CHOICE_REQUIRED:';

export interface SelectedSigaaLinkRecord {
  matricula: string;
  linkId: string;
  expectedRegistration: string | null;
}

function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export function parseLinkChoiceRequiredError(raw: string): SigaaLinkOption[] | null {
  const idx = raw.indexOf(LINK_CHOICE_REQUIRED_PREFIX);
  if (idx === -1) return null;
  const jsonText = raw.slice(idx + LINK_CHOICE_REQUIRED_PREFIX.length).trim();
  try {
    const parsed = JSON.parse(jsonText);
    if (!Array.isArray(parsed)) return null;
    return parsed as SigaaLinkOption[];
  } catch {
    return null;
  }
}

export function loadSelectedSigaaLink(matricula: string): SelectedSigaaLinkRecord | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  const key = matricula.trim();
  if (!key) return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEYS.SIGAA_SELECTED_LINK);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SelectedSigaaLinkRecord;
    if (!parsed || parsed.matricula !== key || !parsed.linkId) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveSelectedSigaaLink(matricula: string, link: SigaaLinkOption): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  const key = matricula.trim();
  if (!key || !link.id) return;
  const record: SelectedSigaaLinkRecord = {
    matricula: key,
    linkId: link.id,
    expectedRegistration: link.registration,
  };
  try {
    window.localStorage.setItem(STORAGE_KEYS.SIGAA_SELECTED_LINK, JSON.stringify(record));
  } catch {
    // storage indisponível
  }
}

export function clearSelectedSigaaLink(matricula?: string): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    if (matricula) {
      const current = loadSelectedSigaaLink(matricula);
      if (!current) return;
    }
    window.localStorage.removeItem(STORAGE_KEYS.SIGAA_SELECTED_LINK);
  } catch {
    // storage indisponível
  }
}

export async function syncSelectedSigaaLinkToBackend(matricula: string): Promise<void> {
  if (!isTauriRuntime()) return;
  const saved = loadSelectedSigaaLink(matricula);
  if (!saved) return;
  const { commands } = await import('./bindings');
  await commands
    .setSigaaSelectedLink(saved.matricula, saved.linkId, saved.expectedRegistration)
    .catch(() => {});
}

export async function applySelectedSigaaLinkToBackend(
  matricula: string,
  link: SigaaLinkOption,
): Promise<void> {
  saveSelectedSigaaLink(matricula, link);
  if (!isTauriRuntime()) return;
  const { commands } = await import('./bindings');
  await commands.setSigaaSelectedLink(matricula.trim(), link.id, link.registration);
}

export async function clearSelectedSigaaLinkFromBackend(matricula: string): Promise<void> {
  clearSelectedSigaaLink(matricula);
  if (!isTauriRuntime()) return;
  const { commands } = await import('./bindings');
  await commands.clearSigaaSelectedLink(matricula.trim()).catch(() => {});
}
