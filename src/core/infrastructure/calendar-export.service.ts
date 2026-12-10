export type IcsExportDeliveryOutcome = 'saved' | 'shared' | 'downloaded' | 'cancelled';

export interface DeliverIcsFileResult {
  outcome: IcsExportDeliveryOutcome;
  path?: string | null;
}

function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export async function isGoogleCalendarOAuthConfigured(): Promise<boolean> {
  if (!isTauriRuntime()) {
    return true; // modo preview web usa InMemoryGoogleCalendarRepository
  }
  try {
    const { commands } = await import('./bindings');
    return await commands.googleCalendarIsConfigured();
  } catch {
    return false;
  }
}

/**
 * Entrega o arquivo `.ics` gerado ao usuário:
 * - Desktop (Tauri): abre o diálogo nativo "Salvar como..." filtrado para `.ics`
 * - Android (Tauri): abre o menu nativo de compartilhamento (`text/calendar`)
 * - Web preview: faz download direto via Blob
 */
export async function deliverIcsFile(
  content: string,
  filename: string,
): Promise<DeliverIcsFileResult> {
  if (isTauriRuntime()) {
    const { commands } = await import('./bindings');
    const res = await commands.shareTextFile(
      content,
      filename,
      'text/calendar',
      'Exportar calendário (.ics)',
    );
    if (res.status === 'error') {
      throw new Error(res.error);
    }
    return {
      outcome: res.data.outcome,
      path: res.data.path,
    };
  }

  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return { outcome: 'cancelled' };
  }

  const blob = new Blob([content], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  try {
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    return { outcome: 'downloaded' };
  } finally {
    URL.revokeObjectURL(url);
  }
}
