import type { CourseDocumentDownloadDto, FileExportResult } from './bindings';

export type SigaaDocumentKind =
  | 'transcript'
  | 'student-card'
  | 'enrollment-certificate'
  | 'grades-report';

export async function fetchSigaaDocumentPdf(
  kind: SigaaDocumentKind,
  matricula: string,
  senha: string,
): Promise<string> {
  const { commands } = await import('./bindings');
  const result = await commands.fetchSigaaDocumentPdf(kind, matricula, senha);
  if (result.status === 'error') {
    throw new Error(result.error);
  }
  return result.data;
}

export async function saveStudentDocumentPdf(
  base64Pdf: string,
  filename: string,
  saveTitle: string,
): Promise<FileExportResult> {
  const { commands } = await import('./bindings');
  const result = await commands.savePdfFile(base64Pdf, filename, saveTitle);
  if (result.status === 'error') {
    throw new Error(result.error);
  }
  return result.data;
}

export async function downloadAndSaveCourseDocument(params: {
  turmaId: string;
  courseName: string;
  sigaaId?: string | null;
  title: string;
  matricula: string;
  senha: string;
  onProgress?: (step: string, percent: number) => void;
}): Promise<{ exportResult: FileExportResult; filename: string }> {
  const { commands } = await import('./bindings');

  params.onProgress?.('Conectando ao SIGAA...', 15);
  let unlisten: (() => void) | null = null;
  if (typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window) {
    try {
      const { listen } = await import('@tauri-apps/api/event');
      unlisten = await listen<{
        turmaId?: string;
        sigaaId?: string | null;
        title?: string;
        step?: string;
        percent?: number;
      }>('course-document-progress', (event) => {
        const p = event.payload;
        if (!p) return;
        if (p.turmaId && p.turmaId !== params.turmaId) return;
        if (p.sigaaId && params.sigaaId && p.sigaaId !== params.sigaaId) return;
        if (p.step && typeof p.percent === 'number') {
          params.onProgress?.(p.step, p.percent);
        }
      });
    } catch {
      unlisten = null;
    }
  }

  try {
    const downloadResult = await commands.downloadSigaaCourseDocument(
      params.turmaId,
      params.courseName,
      params.sigaaId ?? null,
      params.title,
      params.matricula,
      params.senha,
    );
    if (downloadResult.status === 'error') {
      throw new Error(downloadResult.error);
    }
    const file: CourseDocumentDownloadDto = downloadResult.data;
    params.onProgress?.('Salvando arquivo...', 90);
    const saveResult = await commands.saveCourseDocumentFile(
      file.base64,
      file.filename,
      file.mimeType,
      `Salvar ${file.filename}`,
    );
    if (saveResult.status === 'error') {
      throw new Error(saveResult.error);
    }
    params.onProgress?.('Concluído', 100);
    return {
      exportResult: saveResult.data,
      filename: file.filename,
    };
  } finally {
    if (unlisten) {
      unlisten();
    }
  }
}

export async function downloadAndSaveFeedAttachment(params: {
  turmaId?: string;
  courseName: string;
  postTitle: string;
  attachmentName: string;
  url?: string | null;
  matricula: string;
  senha: string;
  onProgress?: (step: string, percent: number) => void;
}): Promise<{ exportResult: FileExportResult; filename: string }> {
  const { commands } = await import('./bindings');

  params.onProgress?.('Conectando ao SIGAA...', 15);
  let unlisten: (() => void) | null = null;
  if (typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window) {
    try {
      const { listen } = await import('@tauri-apps/api/event');
      unlisten = await listen<{
        attachmentName?: string;
        postTitle?: string;
        step?: string;
        percent?: number;
      }>('feed-attachment-progress', (event) => {
        const p = event.payload;
        if (!p) return;
        if (p.attachmentName && p.attachmentName !== params.attachmentName) return;
        if (p.step && typeof p.percent === 'number') {
          params.onProgress?.(p.step, p.percent);
        }
      });
    } catch {
      unlisten = null;
    }
  }

  try {
    const downloadResult = await commands.downloadSigaaFeedAttachment(
      params.turmaId ?? '',
      params.courseName,
      params.postTitle,
      params.attachmentName,
      params.url ?? null,
      params.matricula,
      params.senha,
    );
    if (downloadResult.status === 'error') {
      throw new Error(downloadResult.error);
    }
    const file: CourseDocumentDownloadDto = downloadResult.data;
    params.onProgress?.('Salvando arquivo...', 90);
    const saveResult = await commands.saveCourseDocumentFile(
      file.base64,
      file.filename,
      file.mimeType,
      `Salvar ${file.filename}`,
    );
    if (saveResult.status === 'error') {
      throw new Error(saveResult.error);
    }
    params.onProgress?.('Concluído', 100);
    return {
      exportResult: saveResult.data,
      filename: file.filename,
    };
  } finally {
    if (unlisten) {
      unlisten();
    }
  }
}
