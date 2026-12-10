export interface InstitutionalEvaluation {
  sigaaId: number;
  semester: string;
  title: string;
  respondentProfile: string | null;
  distanceLearning: boolean;
  responseStartsOn: string; // YYYY-MM-DD
  responseEndsOn: string; // YYYY-MM-DD
  answered: boolean;
}

export interface InstitutionalEvaluationChoice {
  value: string;
  label: string;
}

export interface InstitutionalEvaluationQuestion {
  prompt: string;
  field: string;
  choices: InstitutionalEvaluationChoice[];
  answer: string | null;
}

export interface InstitutionalEvaluationTarget {
  classroomSigaaId: number;
  classroomLabel: string;
  instructor: string;
  questions: InstitutionalEvaluationQuestion[];
}

export interface InstitutionalEvaluationComment {
  label: string;
  field: string;
  text: string | null;
  instructorField: string | null;
  instructorAnswer: string | null;
  instructorChoices: InstitutionalEvaluationChoice[];
}

export interface InstitutionalQuestionnaire {
  evaluation: InstitutionalEvaluation;
  instructions: string | null;
  targets: InstitutionalEvaluationTarget[];
  comments: InstitutionalEvaluationComment[];
}

export interface InstitutionalEvaluationSubmitResult {
  confirmation: string;
}

export type EvaluationAnswers = Record<string, string | null>;

export interface EvaluationReminderState {
  dismissed: boolean;
  lastDayDismissed: boolean;
}
