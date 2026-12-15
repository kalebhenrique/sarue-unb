import type { FileExportResult } from './bindings';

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
