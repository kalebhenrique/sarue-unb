import type { StudentAcademicProfile } from "../entities/academic-profile";
import type { CurriculumStructure } from "../entities/course";
import type { SigaaCredentials } from "../entities/credential";

export interface SigaaHistoryRawResponse {
  pdfBase64?: string;
  pdfText?: string;
  historyBlockedByProcessing?: boolean;
  matricula: string;
  nome?: string;
  cpf?: string;
  curso: string;
  turno?: string;
  nivel: string;
  status: string;
  entrada: string;
  email?: string;
  ira?: number;
  mp?: number;
  chObrigatoriaPendente?: number;
  chOptativaPendente?: number;
  chTotalCurriculo?: number;
  chComplementarPendente?: number;
  percentualIntegralizado?: number;
}

export interface IAcademicProfileRepository {
  getProfile(): Promise<StudentAcademicProfile | null>;
  saveProfile(profile: StudentAcademicProfile): Promise<void>;
  clearProfile(): Promise<void>;
  getAllCurricula(): Promise<CurriculumStructure[]>;
  listCurriculumSummaries?(): Promise<CurriculumStructure[]>;
  resolveDisciplineNames?(codes: string[]): Promise<Record<string, string>>;
  findCurriculaByPrefix?(prefix: string): Promise<CurriculumStructure[]>;
  findCurriculumByIdOrCode?(
    curriculumId?: string,
    curriculumCode?: string,
  ): Promise<CurriculumStructure | null>;
  getCurriculaForCourse(courseId: string): Promise<CurriculumStructure[]>;
  fetchSigaaHistory(creds: SigaaCredentials): Promise<SigaaHistoryRawResponse>;
  extractPdfText?(pdfData: Uint8Array): Promise<string | null>;
  extractPdfTextFromPath?(path: string): Promise<string | null>;
}
