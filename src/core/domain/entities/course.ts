import type { PlatformType } from "./feed-item";

export interface TeachingPlanScheduleEntry {
  startDate: string;
  endDate: string;
  description?: string | null;
}

export interface TeachingPlanAssessment {
  date: string;
  description?: string | null;
}

export interface TeachingPlanReference {
  materialType?: string | null;
  description?: string | null;
}

export interface TeachingPlan {
  methodology?: string | null;
  assessmentProcedures?: string | null;
  officeHours?: string | null;
  schedule?: TeachingPlanScheduleEntry[];
  assessments?: TeachingPlanAssessment[];
  basicReferences?: TeachingPlanReference[];
  complementaryReferences?: TeachingPlanReference[];
}

export interface CourseDocument {
  id: string;
  sigaaId?: string | null;
  title: string;
  description?: string | null;
  topicTitle?: string | null;
  topicPeriod?: string | null;
  turmaId: string;
}

export interface CourseDocumentNotification {
  id: string;
  courseId: string;
  courseCode: string;
  courseName: string;
  turmaId: string;
  sigaaId?: string | null;
  documentId: string;
  documentTitle: string;
  topicTitle?: string | null;
  detectedAt: string;
}

export interface Course {
  id: string;
  code: string;
  name: string;
  semester: string;
  platform: PlatformType;
  professor?: string;
  classroom?: string;
  schedule?: string;
  turma?: string;
  unreadCount?: number;
  pendingAssignmentsCount?: number;
  url?: string;
  absences?: number;
  maxAbsences?: number;
  teachingPlan?: TeachingPlan;
  documents?: CourseDocument[];
}

export interface CourseAssociation {
  aprenderCourseId: string;
  sigaaCourseId: string | null;
  isIgnored: boolean;
  updatedAt?: string;
}

export interface Discipline {
  id: string;
  code: string;
  name: string;
  semester: string;
  professor?: string;
  classroom?: string;
  schedule?: string;
  turma?: string;
  sigaaCourse?: Course;
  aprenderCourses: Course[];
  teamsCourses: Course[];
  url?: string;
  unreadCount?: number;
  pendingAssignmentsCount?: number;
  absences?: number;
  maxAbsences?: number;
  teachingPlan?: TeachingPlan;
  documents?: CourseDocument[];
}

export interface CourseCatalogItem {
  id: string;
  name: string;
  degree: string;
  shift: string;
  campus: string;
  modality: string;
  coordinator?: string;
  curriculaIds: string[];
}

export interface CurriculumDiscipline {
  code: string;
  name: string;
  workloadHours: number;
  level?: number;
  nature: "Obrigatória" | "Optativa" | "Complementar";
  prerequisitesRaw?: string;
  prerequisites: string[];
  corequisitesRaw?: string;
  corequisites?: string[];
  equivalencesRaw?: string;
  equivalences: string[];
  lastOffered?: string;
}

export interface CurriculumElectiveGroup {
  name: string;
  minHours: number;
  totalHours: number;
  disciplines: CurriculumDiscipline[];
}

export interface CurriculumStructure {
  id: string;
  courseId: string;
  courseName: string;
  code: string;
  createdYear?: string;
  status: string;
  shift?: string;
  totalHours?: number;
  minElectiveHours?: number;
  maxElectiveHours?: number;
  minComplementaryHours?: number;
  mandatoryCount?: number;
  electiveCount?: number;
  complementaryCount?: number;
  isSummaryOnly?: boolean;
  mandatoryDisciplines: CurriculumDiscipline[];
  electiveDisciplines: CurriculumDiscipline[];
  complementaryDisciplines: CurriculumDiscipline[];
  electiveGroups?: CurriculumElectiveGroup[];
}
