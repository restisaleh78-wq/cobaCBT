export type ClassName = 'X TKJ' | 'X PHT' | 'X ULP';

export type QuestionType = 'essay' | 'pg';

export interface QuestionOption {
  id: string;
  label: string;
  text: string;
  imageUrl?: string;
}

export interface Question {
  id: string;
  number: number;
  type: QuestionType;
  prompt: string;
  imageUrl?: string;
  imageCaption?: string;
  points: number;
  options?: QuestionOption[];
  correctOptionId?: string;
}

export interface SheetsConfig {
  spreadsheetId: string;
  spreadsheetUrl?: string;
  spreadsheetTitle?: string;
  appsScriptUrl?: string;
  autoSyncEnabled?: boolean;
  lastSyncedAt?: string;
}

export interface ExamConfig {
  id: string;
  title: string;
  subtitle: string;
  teacherName: string;
  subject: string;
  examLevel: string;
  durationMinutes: number;
  studentToken: string;
  teacherPassword: string;
  classes: ClassName[];
  sheetsConfig: SheetsConfig;
  questions: Question[];
  updatedAt: string;
}

export type PublicExamConfig = Omit<ExamConfig, 'teacherPassword'> & {
  questions: Array<Omit<Question, 'correctOptionId'>>;
};

export type SubmissionStatus = 'Selesai' | 'Waktu Habis' | 'Terkunci & Diselesaikan';

export interface StudentSubmission {
  id: string;
  sessionId: string;
  studentName: string;
  email: string;
  className: ClassName;
  startedAt: string;
  submittedAt: string;
  durationUsedSeconds: number;
  status: SubmissionStatus;
  violations: number;
  answers: Record<string, string>;
  flaggedQuestionIds: string[];
  pgCorrect: number;
  pgTotal: number;
  pgScore: number; // 0 - 100
  essayScores: Record<string, number>;
  essayTotalScore?: number;
  finalScore?: number;
  sheetsSynced: boolean;
  sheetsSyncError?: string;
  syncedAt?: string;
}

export interface ActiveExamSession {
  sessionId: string;
  studentName: string;
  email: string;
  className: ClassName;
  startedAt: string;
  endTime: number;
  answers: Record<string, string>;
  flaggedQuestionIds: string[];
  currentIndex: number;
  isLocked: boolean;
  lockReason?: string;
  lockTime?: string;
  violations: number;
}
