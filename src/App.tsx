import { useCallback, useEffect, useState } from 'react';
import { ExamWorkspace } from './components/ExamWorkspace.tsx';
import { ResultReceipt } from './components/ResultReceipt.tsx';
import { TeacherDashboard } from './components/TeacherDashboard.tsx';
import { WelcomeScreen } from './components/WelcomeScreen.tsx';
import { getAccessToken } from './services/googleAuth.ts';
import { appendSubmissionToSpreadsheet } from './services/googleSheets.ts';
import type {
  ActiveExamSession,
  ClassName,
  ExamConfig,
  PublicExamConfig,
  StudentSubmission,
  SubmissionStatus,
} from './types/exam.ts';

const SESSION_STORAGE_KEY = 'ipas_active_exam_session_v1';

type AppView = 'welcome' | 'exam' | 'result' | 'teacher';

function toPublicExam(cfg: ExamConfig): PublicExamConfig {
  const { teacherPassword: _tp, ...rest } = cfg;
  return {
    ...rest,
    questions: cfg.questions.map(({ correctOptionId: _c, ...q }) => q),
  };
}

export default function App() {
  const [exam, setExam] = useState<PublicExamConfig | null>(null);
  const [loadError, setLoadError] = useState('');
  const [view, setView] = useState<AppView>('welcome');

  // Active exam state (persisted in localStorage to survive refresh/browser reopen when locked)
  const [activeSession, setActiveSession] = useState<ActiveExamSession | null>(() => {
    try {
      const raw = localStorage.getItem(SESSION_STORAGE_KEY);
      if (!raw) return null;
      return JSON.parse(raw) as ActiveExamSession;
    } catch {
      return null;
    }
  });
  const [lastSubmission, setLastSubmission] = useState<StudentSubmission | null>(null);

  // Teacher session state (kept in memory only)
  const [teacherAuth, setTeacherAuth] = useState<{
    password: string;
    config: ExamConfig;
    submissions: StudentSubmission[];
  } | null>(null);

  const loadPublicExam = useCallback(async () => {
    try {
      const res = await fetch('/api/exam');
      if (!res.ok) throw new Error('Gagal memuat data ujian.');
      const data = (await res.json()) as PublicExamConfig;
      setExam(data);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Terjadi kesalahan memuat aplikasi.');
    }
  }, []);

  useEffect(() => {
    loadPublicExam();
  }, [loadPublicExam]);

  // Restore active exam session automatically if student left/refreshed without finishing
  useEffect(() => {
    if (activeSession && view === 'welcome') {
      setView('exam');
    }
  }, [activeSession, view]);

  const handleUpdateSession = useCallback((next: ActiveExamSession) => {
    setActiveSession(next);
    try {
      localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage quota issues
    }
  }, []);

  const handleStartExam = async (student: {
    studentName: string;
    email: string;
    className: ClassName;
    token: string;
  }) => {
    const res = await fetch('/api/exam/verify-start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(student),
    });
    const data = (await res.json()) as {
      ok: boolean;
      message?: string;
      exam?: PublicExamConfig;
    };
    if (!res.ok || !data.ok || !data.exam) {
      throw new Error(data.message || 'Token tidak valid.');
    }

    setExam(data.exam);
    const now = Date.now();
    const newSession: ActiveExamSession = {
      sessionId: `sess_${now}_${Math.random().toString(36).slice(2, 8)}`,
      studentName: student.studentName,
      email: student.email,
      className: student.className,
      startedAt: new Date(now).toISOString(),
      endTime: now + data.exam.durationMinutes * 60 * 1000,
      answers: {},
      flaggedQuestionIds: [],
      currentIndex: 0,
      isLocked: false,
      violations: 0,
    };
    handleUpdateSession(newSession);
    setView('exam');
  };

  const handleVerifyUnlockPassword = async (password: string): Promise<boolean> => {
    try {
      const res = await fetch('/api/exam/verify-unlock', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      if (res.ok) {
        const data = (await res.json()) as { ok: boolean };
        return data.ok;
      }
      return false;
    } catch {
      return false;
    }
  };

  const handleFinishExam = async (
    finalSession: ActiveExamSession,
    status: SubmissionStatus,
  ): Promise<StudentSubmission> => {
    const durationUsedSeconds = Math.max(
      1,
      Math.round((Date.now() - new Date(finalSession.startedAt).getTime()) / 1000),
    );
    const res = await fetch('/api/submissions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionId: finalSession.sessionId,
        studentName: finalSession.studentName,
        email: finalSession.email,
        className: finalSession.className,
        startedAt: finalSession.startedAt,
        durationUsedSeconds,
        status,
        violations: finalSession.violations,
        answers: finalSession.answers,
        flaggedQuestionIds: finalSession.flaggedQuestionIds,
      }),
    });
    const data = (await res.json()) as {
      ok: boolean;
      submission?: StudentSubmission;
      message?: string;
    };
    if (!res.ok || !data.ok || !data.submission) {
      throw new Error(data.message || 'Gagal mengirim jawaban ujian.');
    }

    let finalSub = data.submission;

    // If current browser session holds an active Google Sheets OAuth token and spreadsheetId, append directly
    if (!finalSub.sheetsSynced && exam?.sheetsConfig?.spreadsheetId) {
      const token = await getAccessToken();
      if (token) {
        try {
          await appendSubmissionToSpreadsheet(
            token,
            exam.sheetsConfig.spreadsheetId,
            finalSub,
            exam.questions,
          );
          const markRes = await fetch(`/api/submissions/${finalSub.id}/mark-synced`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ sheetsSynced: true }),
          });
          if (markRes.ok) {
            const marked = (await markRes.json()) as { submission: StudentSubmission };
            finalSub = marked.submission;
          }
        } catch (err) {
          console.error('Direct Sheets append failed:', err);
        }
      }
    }

    localStorage.removeItem(SESSION_STORAGE_KEY);
    setActiveSession(null);
    setLastSubmission(finalSub);
    setView('result');
    return finalSub;
  };

  const handleOpenTeacherPanel = async (password: string) => {
    const res = await fetch('/api/teacher/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password }),
    });
    const data = (await res.json()) as {
      ok: boolean;
      message?: string;
      config?: ExamConfig;
      submissions?: StudentSubmission[];
    };
    if (!res.ok || !data.ok || !data.config) {
      throw new Error(data.message || 'Password guru tidak valid.');
    }
    setTeacherAuth({
      password,
      config: data.config,
      submissions: data.submissions || [],
    });
    setExam(toPublicExam(data.config));
    setView('teacher');
  };

  if (loadError) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="bg-white border border-rose-200 rounded-xl p-6 max-w-md w-full text-center space-y-3">
          <p className="text-base font-bold text-slate-900">Gagal Memuat Aplikasi</p>
          <p className="text-sm text-slate-600">{loadError}</p>
          <button
            type="button"
            onClick={() => {
              setLoadError('');
              loadPublicExam();
            }}
            className="px-4 py-2 rounded-lg bg-slate-900 text-white text-sm font-semibold cursor-pointer"
          >
            Coba Lagi
          </button>
        </div>
      </div>
    );
  }

  if (!exam) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <p className="text-sm font-medium text-slate-600">Memuat Ujian Sumatif IPAS Kelas X...</p>
      </div>
    );
  }

  if (view === 'teacher' && teacherAuth) {
    return (
      <TeacherDashboard
        initialConfig={teacherAuth.config}
        initialSubmissions={teacherAuth.submissions}
        teacherPassword={teacherAuth.password}
        onExit={() => {
          setTeacherAuth(null);
          setView('welcome');
        }}
        onConfigUpdated={(nextCfg) => setExam(toPublicExam(nextCfg))}
      />
    );
  }

  if (view === 'exam' && activeSession) {
    return (
      <ExamWorkspace
        exam={exam}
        session={activeSession}
        onUpdateSession={handleUpdateSession}
        onFinishExam={handleFinishExam}
        onVerifyUnlockPassword={handleVerifyUnlockPassword}
      />
    );
  }

  if (view === 'result' && lastSubmission) {
    return (
      <ResultReceipt
        exam={exam}
        submission={lastSubmission}
        onBackToHome={() => {
          setLastSubmission(null);
          setView('welcome');
        }}
      />
    );
  }

  return (
    <WelcomeScreen
      exam={exam}
      onStartExam={handleStartExam}
      onOpenTeacherPanel={handleOpenTeacherPanel}
    />
  );
}
