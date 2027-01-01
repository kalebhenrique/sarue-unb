import type { CurriculumStructure } from "./course";

export type DisciplineFlowStatus =
  "completed" | "in_progress" | "available" | "locked";

export interface CompletedDiscipline {
  code: string;
  name: string;
  workloadHours?: number;
  period?: string;
  grade?: string;
  situation?: string;
  isCompleted: boolean;
  classCode?: string;
}

export interface TrancadaEvent {
  code: string;
  period?: string;
}

export interface StudentAcademicProfile {
  matricula: string;
  cpf?: string;
  trancadaEvents?: TrancadaEvent[];
  studentName?: string;
  courseName: string;
  degree?: string;
  shift?: string;
  level: string;
  admissionYear: string;
  curriculumCode?: string;
  curriculumId?: string;
  nativeCourseName?: string;
  nativeCurriculumCode?: string;
  nativeCurriculumId?: string;
  userSelectedCurriculumCode?: string;
  userSelectedCurriculumId?: string;
  userSelectedCourseName?: string;
  customCurriculum?: CurriculumStructure;
  completedDisciplines: CompletedDiscipline[];
  /**
   * Todas as ocorrências cursadas por período letivo no histórico (preserva
   * reprovações e trancamentos de disciplinas aprovadas em semestres seguintes).
   */
  transcriptEntries?: CompletedDiscipline[];
  manualCompletedCodes: string[];
  manualUncompletedCodes: string[];
  updatedAt: string;
  ira?: number;
  mp?: number;
  chObrigatoriaPendente?: number;
  chOptativaPendente?: number;
  chTotalCurriculo?: number;
  chComplementarPendente?: number;
  percentualIntegralizado?: number;
  /** "Período Letivo Atual" do histórico: semestre em que o aluno está (ex.: 10). */
  periodoLetivoAtual?: number;
  /** Prazo padrão para conclusão do curso, no formato "AAAA.P" (ex.: "2027.2"). */
  prazoConclusaoPadrao?: string;
  /** Prazo máximo para conclusão do curso, no formato "AAAA.P" (ex.: "2031.1"). */
  prazoConclusaoMaximo?: string;
}

export interface FlowchartDiscipline {
  code: string;
  name: string;
  workloadHours: number;
  level: number;
  nature: "Obrigatória" | "Optativa" | "Complementar";
  status: DisciplineFlowStatus;
  grade?: string;
  situation?: string;
  prerequisites: string[];
  missingPrerequisites: string[];
  corequisites?: string[];
  equivalences: string[];
  unlockedDisciplines: string[];
  isManuallyToggled?: boolean;
  lastOffered?: string;
  electiveGroupNames?: string[];
}

export interface FlowchartSemester {
  level: number;
  totalHours: number;
  disciplines: FlowchartDiscipline[];
}

export interface FlowchartMetrics {
  totalMandatoryDisciplines: number;
  completedMandatoryDisciplines: number;
  mandatoryProgressPercentage: number;
  totalHours: number;
  completedHours: number;
  remainingHours: number;
  availableCount: number;
  inProgressCount: number;
  inProgressHours?: number;
  inProgressProgressPercentage?: number;
  ira?: number;
  mp?: number;
  chObrigatoriaTotal?: number;
  chObrigatoriaPendente?: number;
  chOptativaPendente?: number;
  chOptativaTotal?: number;
  chTotalCurriculo?: number;
  chComplementarPendente?: number;
  chComplementarTotal?: number;
  chObrigatoriaCursando?: number;
  chOptativaCursando?: number;
  chComplementarCursando?: number;
  percentualIntegralizado?: number;
  isSimulated?: boolean;
  isAlternativeCurriculum?: boolean;
  nativeCourseName?: string;
  nativeCurriculumCode?: string;
}

/** Classificação de componente cursado fora da grade obrigatória, contra a matriz atual. */
export type ElectiveCategory = 'optativa' | 'modulo_livre';

export type ElectiveCompletedDiscipline = CompletedDiscipline & {
  category: ElectiveCategory;
};

export interface FlowchartElectiveGroup {
  name: string;
  minHours: number;
  totalHours: number;
  completedHours: number;
  inProgressHours: number;
  isCompleted: boolean;
  disciplines: FlowchartDiscipline[];
}

export interface FlowchartData {
  profile: StudentAcademicProfile;
  curriculum: CurriculumStructure;
  semesters: FlowchartSemester[];
  metrics: FlowchartMetrics;
  electiveCompletedDisciplines: ElectiveCompletedDiscipline[];
  electiveGroups?: FlowchartElectiveGroup[];
  inProgressDisciplines?: FlowchartDiscipline[];
}

export function hasImportedTranscriptProfile(
  profile?: StudentAcademicProfile | null,
): boolean {
  return Boolean(
    profile &&
    (profile.matricula ||
      profile.completedDisciplines.length > 0 ||
      profile.nativeCurriculumCode ||
      profile.curriculumCode ||
      profile.curriculumId ||
      profile.userSelectedCurriculumCode ||
      profile.userSelectedCurriculumId ||
      profile.customCurriculum),
  );
}
