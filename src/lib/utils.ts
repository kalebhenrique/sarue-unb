import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

/** Evento DOM para navegação entre tabs a partir de componentes sem acesso ao estado do App. */
export const NAVIGATE_EVENT = 'sarue:navigate';

export function navigateToTab(tab: string): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(NAVIGATE_EVENT, { detail: { tab } }));
}

export async function openExternalUrl(url: string): Promise<void> {
  if (!url) return;
  if (!/^https?:\/\//i.test(url)) {
    console.warn('Blocked unsafe external URL scheme:', url);
    return;
  }
  if (typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window) {
    try {
      const { commands } = await import('@/core/infrastructure/bindings');
      const response = await commands.openExternalUrl(url);
      if (response.status === 'error') {
        throw new Error(response.error);
      }
      return;
    } catch (e) {
      console.warn('Erro ao abrir link externo via Tauri, usando fallback:', e);
    }
  }
  window.open(url, '_blank', 'noopener,noreferrer');
}

const NAMED_HTML_ENTITIES: Record<string, string> = {
  '&Aacute;': 'Á', '&aacute;': 'á',
  '&Agrave;': 'À', '&agrave;': 'à',
  '&Acirc;': 'Â', '&acirc;': 'â',
  '&Atilde;': 'Ã', '&atilde;': 'ã',
  '&Eacute;': 'É', '&eacute;': 'é',
  '&Ecirc;': 'Ê', '&ecirc;': 'ê',
  '&Iacute;': 'Í', '&iacute;': 'í',
  '&Oacute;': 'Ó', '&oacute;': 'ó',
  '&Ocirc;': 'Ô', '&ocirc;': 'ô',
  '&Otilde;': 'Õ', '&otilde;': 'õ',
  '&Uacute;': 'Ú', '&uacute;': 'ú',
  '&Ccedil;': 'Ç', '&ccedil;': 'ç',
  '&ordm;': 'º', '&ordf;': 'ª',
  '&nbsp;': ' ', '&amp;': '&',
  '&lt;': '<', '&gt;': '>',
  '&quot;': '"', '&apos;': "'",
};

/** Decodifica entidades HTML numéricas e nomeadas preservando quebras de linha. */
export function decodeHtmlEntitiesText(raw: string | null | undefined): string | undefined {
  if (!raw) return undefined;
  let current = raw;
  for (let pass = 0; pass < 2; pass++) {
    const next = current
      .replace(/&#(\d+);/g, (_, code) => {
        const num = Number(code);
        return Number.isFinite(num) ? String.fromCodePoint(num) : _;
      })
      .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
        const num = parseInt(hex, 16);
        return Number.isFinite(num) ? String.fromCodePoint(num) : _;
      })
      .replace(/&[a-zA-Z]+;/g, (entity) => NAMED_HTML_ENTITIES[entity] ?? entity);
    if (next === current) break;
    current = next;
  }
  const trimmed = current.trim();
  return trimmed || undefined;
}

