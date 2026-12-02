import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Flag,
  LayoutGrid,
  Lock,
  Send,
  X,
  ZoomIn,
} from 'lucide-react';
import type {
  ActiveExamSession,
  PublicExamConfig,
  StudentSubmission,
  SubmissionStatus,
} from '../types/exam.ts';

interface ExamWorkspaceProps {
  exam: PublicExamConfig;
  session: ActiveExamSession;
  onUpdateSession: (next: ActiveExamSession) => void;
  onFinishExam: (
    finalSession: ActiveExamSession,
    status: SubmissionStatus,
  ) => Promise<StudentSubmission>;
  onVerifyUnlockPassword: (password: string) => Promise<boolean>;
}

function formatTimer(totalSeconds: number): string {
  const clamped = Math.max(0, totalSeconds);
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const ExamWorkspace: React.FC<ExamWorkspaceProps> = ({
  exam,
  session,
  onUpdateSession,
  onFinishExam,
  onVerifyUnlockPassword,
}) => {
  const [remainingSeconds, setRemainingSeconds] = useState<number>(() =>
    Math.max(0, Math.floor((session.endTime - Date.now()) / 1000)),
  );
  const [fontScale, setFontScale] = useState<'sm' | 'md' | 'lg'>('md');
  const [showMobileNav, setShowMobileNav] = useState(false);
  const [showConfirmFinish, setShowConfirmFinish] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [zoomImageUrl, setZoomImageUrl] = useState<string | null>(null);

  // Unlock modal state
  const [unlockPassword, setUnlockPassword] = useState('');
  const [unlockError, setUnlockError] = useState('');
  const [isUnlocking, setIsUnlocking] = useState(false);

  const sessionRef = useRef(session);
  sessionRef.current = session;

  const isFinishingRef = useRef(false);

  const questions = exam.questions;
  const currentQuestion = questions[session.currentIndex] || questions[0];

  const answeredCount = useMemo(() => {
    return questions.filter((q) => {
      const val = session.answers[q.id];
      return typeof val === 'string' && val.trim().length > 0;
    }).length;
  }, [questions, session.answers]);

  const flaggedSet = useMemo(
    () => new Set(session.flaggedQuestionIds),
    [session.flaggedQuestionIds],
  );

  const totalDurationSeconds = exam.durationMinutes * 60;
  const timeProgressPercent = Math.max(
    0,
    Math.min(100, (remainingSeconds / totalDurationSeconds) * 100),
  );
  const answerProgressPercent =
    questions.length > 0 ? Math.round((answeredCount / questions.length) * 100) : 0;

  const triggerLock = useCallback(
    (reason: string) => {
      if (isFinishingRef.current) return;
      const cur = sessionRef.current;
      if (cur.isLocked) return;
      onUpdateSession({
        ...cur,
        isLocked: true,
        lockReason: reason,
        lockTime: new Date().toLocaleTimeString('id-ID'),
        violations: cur.violations + 1,
      });
    },
    [onUpdateSession],
  );

  const handleFinalSubmit = useCallback(
    async (status: SubmissionStatus) => {
      if (isFinishingRef.current) return;
      isFinishingRef.current = true;
      setIsSubmitting(true);
      setSubmitError('');
      try {
        await onFinishExam(sessionRef.current, status);
      } catch (err) {
        isFinishingRef.current = false;
        setIsSubmitting(false);
        setSubmitError(
          err instanceof Error ? err.message : 'Gagal mengirim jawaban. Silakan coba lagi.',
        );
      }
    },
    [onFinishExam],
  );

  // Real-time 60-minute countdown timer
  useEffect(() => {
    const tick = () => {
      const secs = Math.max(0, Math.floor((sessionRef.current.endTime - Date.now()) / 1000));
      setRemainingSeconds(secs);
      if (secs <= 0 && !isFinishingRef.current) {
        handleFinalSubmit('Waktu Habis');
      }
    };
    tick();
    const interval = window.setInterval(tick, 1000);
    return () => window.clearInterval(interval);
  }, [handleFinalSubmit]);

  // Anti-leave / Browser & App Switch Protection (without requiring fullscreen)
  useEffect(() => {
    let blurTimer: number | null = null;

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        triggerLock('Peserta meninggalkan tab browser atau berpindah ke aplikasi lain.');
      }
    };

    const handleWindowBlur = () => {
      if (blurTimer) window.clearTimeout(blurTimer);
      blurTimer = window.setTimeout(() => {
        if (!document.hasFocus() && !isFinishingRef.current) {
          triggerLock('Jendela ujian kehilangan fokus (berpindah aplikasi atau jendela lain).');
        }
      }, 150);
    };

    const handleWindowFocus = () => {
      if (blurTimer) {
        window.clearTimeout(blurTimer);
        blurTimer = null;
      }
    };

    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (isFinishingRef.current) return;
      e.preventDefault();
      e.returnValue = 'Ujian masih berlangsung. Menutup halaman akan mengunci ujian Anda.';
    };

    const handleContextMenu = (e: MouseEvent) => {
      e.preventDefault();
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      // Block common tab/window shortcut keys during active exam
      if ((e.ctrlKey || e.metaKey) && ['t', 'w', 'n', 'r', 'c', 'u'].includes(e.key.toLowerCase())) {
        const target = e.target as HTMLElement | null;
        const isTyping = target?.tagName === 'TEXTAREA' || target?.tagName === 'INPUT';
        if (!(isTyping && e.key.toLowerCase() === 'c')) {
          e.preventDefault();
        }
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('blur', handleWindowBlur);
    window.addEventListener('focus', handleWindowFocus);
    window.addEventListener('beforeunload', handleBeforeUnload);
    document.addEventListener('contextmenu', handleContextMenu);
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      if (blurTimer) window.clearTimeout(blurTimer);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('blur', handleWindowBlur);
      window.removeEventListener('focus', handleWindowFocus);
      window.removeEventListener('beforeunload', handleBeforeUnload);
      document.removeEventListener('contextmenu', handleContextMenu);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [triggerLock]);

  const setAnswer = (questionId: string, value: string) => {
    if (session.isLocked) return;
    onUpdateSession({
      ...session,
      answers: {
        ...session.answers,
        [questionId]: value,
      },
    });
  };

  const toggleFlag = (questionId: string) => {
    if (session.isLocked) return;
    const next = new Set(session.flaggedQuestionIds);
    if (next.has(questionId)) next.delete(questionId);
    else next.add(questionId);
    onUpdateSession({
      ...session,
      flaggedQuestionIds: Array.from(next),
    });
  };

  const goToIndex = (idx: number) => {
    if (idx < 0 || idx >= questions.length) return;
    onUpdateSession({
      ...session,
      currentIndex: idx,
    });
    setShowMobileNav(false);
  };

  const handleUnlockSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setUnlockError('');
    if (!unlockPassword.trim()) {
      setUnlockError('Masukkan password guru untuk membuka kunci.');
      return;
    }
    setIsUnlocking(true);
    try {
      const ok = await onVerifyUnlockPassword(unlockPassword.trim());
      if (ok) {
        onUpdateSession({
          ...session,
          isLocked: false,
          lockReason: undefined,
        });
        setUnlockPassword('');
      } else {
        setUnlockError('Password guru salah. Silakan minta guru pengawas memasukkan password.');
      }
    } catch {
      setUnlockError('Gagal memverifikasi password guru.');
    } finally {
      setIsUnlocking(false);
    }
  };

  const essayQuestions = questions.filter((q) => q.type === 'essay');
  const pgQuestions = questions.filter((q) => q.type === 'pg');

  const promptSizeClass =
    fontScale === 'sm'
      ? 'text-sm sm:text-base'
      : fontScale === 'lg'
        ? 'text-lg sm:text-xl'
        : 'text-base sm:text-lg';

  const isLowTime = remainingSeconds <= 300; // <= 5 minutes

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col select-none">
      {/* Compact Sticky TKA Header (<= 15% mobile viewport) */}
      <header className="sticky top-0 z-30 bg-white border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 h-14 flex items-center justify-between gap-3">
          <div className="min-w-0 flex items-center gap-3">
            <span className="font-bold text-sm sm:text-base text-slate-900 truncate">
              {exam.subject} {exam.examLevel}
            </span>
            <span className="hidden sm:inline text-slate-300" aria-hidden="true">
              |
            </span>
            <span className="hidden sm:inline text-xs text-slate-600 truncate">
              {session.studentName} · {session.className}
            </span>
          </div>

          {/* Center/Right Real-Time Timer & Progress */}
          <div className="flex items-center gap-2.5 sm:gap-4 shrink-0">
            <div className="hidden md:flex items-center gap-2 text-xs text-slate-600 tabular-nums">
              <span>Progres:</span>
              <span className="font-bold text-slate-900">
                {answeredCount}/{questions.length}
              </span>
              <span className="text-slate-400">({answerProgressPercent}%)</span>
            </div>

            <div
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs sm:text-sm font-mono-tabular font-bold ${
                isLowTime
                  ? 'bg-rose-50 border-rose-300 text-rose-700'
                  : 'bg-slate-100 border-slate-200 text-slate-900'
              }`}
              aria-label="Sisa waktu ujian"
            >
              <Clock className="w-3.5 h-3.5 shrink-0" />
              <span>{formatTimer(remainingSeconds)}</span>
            </div>

            <button
              type="button"
              onClick={() => setShowMobileNav(true)}
              className="lg:hidden inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-slate-300 bg-white text-xs font-semibold text-slate-800 cursor-pointer"
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>Soal</span>
            </button>
          </div>
        </div>

        {/* Real-time 60-minute Progress Bar */}
        <div className="h-1 w-full bg-slate-200 overflow-hidden">
          <div
            className={`h-full transition-all duration-500 ${
              isLowTime ? 'bg-rose-600' : 'bg-sky-700'
            }`}
            style={{ width: `${timeProgressPercent}%` }}
          />
        </div>
      </header>

      {/* Main TKA 2-Column Workspace */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-3 sm:px-6 py-4 sm:py-6">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Stage: Active Question */}
          <section className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-4 sm:p-7">
            {/* Question Meta & Font Size Controls */}
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200">
              <div className="flex items-center gap-2 text-xs sm:text-sm text-slate-600">
                <span className="font-bold text-slate-900 text-sm sm:text-base tabular-nums">
                  Soal No. {currentQuestion.number}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-medium text-sky-800">
                  {currentQuestion.type === 'essay' ? 'Soal Essay' : 'Pilihan Ganda'}
                </span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{currentQuestion.points} Poin</span>
              </div>

              <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-lg">
                {(['sm', 'md', 'lg'] as const).map((sz, i) => (
                  <button
                    key={sz}
                    type="button"
                    onClick={() => setFontScale(sz)}
                    className={`px-2 py-1 text-xs font-semibold rounded-md cursor-pointer transition-colors ${
                      fontScale === sz
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {i === 0 ? 'A-' : i === 1 ? 'A' : 'A+'}
                  </button>
                ))}
              </div>
            </div>

            {/* Question Prompt & Optional Image */}
            <div className="py-5 space-y-5">
              <p
                className={`${promptSizeClass} text-slate-900 font-medium leading-relaxed whitespace-pre-line`}
              >
                {currentQuestion.prompt}
              </p>

              {currentQuestion.imageUrl && (
                <div className="border border-slate-200 rounded-lg bg-slate-50 p-3">
                  <div className="relative group flex justify-center">
                    <img
                      src={currentQuestion.imageUrl}
                      alt={currentQuestion.imageCaption || `Gambar Soal No. ${currentQuestion.number}`}
                      referrerPolicy="no-referrer"
                      onClick={() => setZoomImageUrl(currentQuestion.imageUrl || null)}
                      className="max-h-80 w-auto object-contain rounded cursor-zoom-in"
                    />
                  </div>
                  <div className="mt-2 flex items-center justify-between gap-2 text-xs text-slate-500">
                    <span>
                      {currentQuestion.imageCaption || `Ilustrasi Soal No. ${currentQuestion.number}`}
                    </span>
                    <button
                      type="button"
                      onClick={() => setZoomImageUrl(currentQuestion.imageUrl || null)}
                      className="inline-flex items-center gap-1 text-sky-700 hover:text-sky-800 font-medium cursor-pointer"
                    >
                      <ZoomIn className="w-3.5 h-3.5" />
                      <span>Perbesar</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Answer Input Area */}
              {currentQuestion.type === 'essay' ? (
                <div>
                  <label
                    htmlFor={`essay-${currentQuestion.id}`}
                    className="block text-xs font-semibold text-slate-600 mb-2"
                  >
                    Jawaban Essay Anda (tersimpan otomatis):
                  </label>
                  <textarea
                    id={`essay-${currentQuestion.id}`}
                    rows={6}
                    value={session.answers[currentQuestion.id] || ''}
                    onChange={(e) => setAnswer(currentQuestion.id, e.target.value)}
                    placeholder="Tuliskan jawaban sesuai pendapat dan pemahaman Anda di sini..."
                    className="w-full p-3.5 rounded-lg border border-slate-300 bg-white text-slate-900 text-sm sm:text-base leading-relaxed focus:outline-none focus:ring-2 focus:ring-sky-600 focus:border-sky-600 select-text"
                  />
                </div>
              ) : (
                <div
                  className={
                    currentQuestion.options?.some((o) => o.imageUrl)
                      ? 'grid grid-cols-1 sm:grid-cols-2 gap-3.5'
                      : 'space-y-2.5'
                  }
                >
                  {(currentQuestion.options || []).map((opt) => {
                    const selected = session.answers[currentQuestion.id] === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setAnswer(currentQuestion.id, opt.id)}
                        className={`w-full text-left p-3.5 rounded-lg border transition-colors cursor-pointer flex ${
                          opt.imageUrl ? 'flex-col gap-3' : 'items-start gap-3'
                        } ${
                          selected
                            ? 'bg-sky-50 border-sky-700 ring-1 ring-sky-700'
                            : 'bg-white border-slate-200 hover:border-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        {opt.imageUrl && (
                          <div className="w-full h-36 bg-slate-100 rounded border border-slate-200 flex items-center justify-center overflow-hidden p-1">
                            <img
                              src={opt.imageUrl}
                              alt={`Pilihan ${opt.label}: ${opt.text}`}
                              referrerPolicy="no-referrer"
                              className="max-h-full max-w-full object-contain"
                            />
                          </div>
                        )}
                        <div className="flex items-start gap-3 w-full">
                          <span
                            className={`w-7 h-7 rounded-md text-xs font-bold flex items-center justify-center shrink-0 border ${
                              selected
                                ? 'bg-sky-700 text-white border-sky-700'
                                : 'bg-slate-100 text-slate-700 border-slate-300'
                            }`}
                          >
                            {opt.label}
                          </span>
                          <span
                            className={`${promptSizeClass} text-slate-900 leading-snug pt-0.5`}
                          >
                            {opt.text}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Bottom Navigation Controls */}
            <div className="pt-5 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                disabled={session.currentIndex === 0}
                onClick={() => goToIndex(session.currentIndex - 1)}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg border border-slate-300 bg-white text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
                <span>Sebelumnya</span>
              </button>

              <button
                type="button"
                onClick={() => toggleFlag(currentQuestion.id)}
                className={`inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg border text-sm font-semibold cursor-pointer transition-colors ${
                  flaggedSet.has(currentQuestion.id)
                    ? 'bg-amber-100 border-amber-400 text-amber-900'
                    : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                }`}
              >
                <Flag className="w-4 h-4" />
                <span>Ragu-ragu</span>
              </button>

              {session.currentIndex < questions.length - 1 ? (
                <button
                  type="button"
                  onClick={() => goToIndex(session.currentIndex + 1)}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-sky-700 hover:bg-sky-800 text-white text-sm font-semibold cursor-pointer"
                >
                  <span>Selanjutnya</span>
                  <ChevronRight className="w-4 h-4" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowConfirmFinish(true)}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold cursor-pointer"
                >
                  <Send className="w-4 h-4" />
                  <span>Selesai Ujian</span>
                </button>
              )}
            </div>
          </section>

          {/* Right Sidebar: TKA Question Navigator (Desktop) */}
          <aside className="hidden lg:block lg:col-span-4 bg-white border border-slate-200 rounded-xl p-5 sticky top-20">
            <QuestionNavigator
              essayQuestions={essayQuestions}
              pgQuestions={pgQuestions}
              allQuestions={questions}
              currentIndex={session.currentIndex}
              answers={session.answers}
              flaggedSet={flaggedSet}
              answeredCount={answeredCount}
              onSelect={goToIndex}
              onFinishClick={() => setShowConfirmFinish(true)}
            />
          </aside>
        </div>
      </main>

      {/* Mobile Question Navigator Drawer */}
      {showMobileNav && (
        <div className="fixed inset-0 z-40 lg:hidden bg-slate-900/50 flex justify-end">
          <div className="w-full max-w-sm bg-white h-full overflow-y-auto p-5 flex flex-col">
            <div className="flex items-center justify-between pb-3 mb-4 border-b border-slate-200">
              <div>
                <h3 className="text-base font-bold text-slate-900">Daftar Soal TKA</h3>
                <p className="text-xs text-slate-500">
                  {session.studentName} · {session.className}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowMobileNav(false)}
                className="p-2 text-slate-500 hover:text-slate-900 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <QuestionNavigator
              essayQuestions={essayQuestions}
              pgQuestions={pgQuestions}
              allQuestions={questions}
              currentIndex={session.currentIndex}
              answers={session.answers}
              flaggedSet={flaggedSet}
              answeredCount={answeredCount}
              onSelect={goToIndex}
              onFinishClick={() => {
                setShowMobileNav(false);
                setShowConfirmFinish(true);
              }}
            />
          </div>
        </div>
      )}

      {/* Image Zoom Lightbox */}
      {zoomImageUrl && (
        <div
          onClick={() => setZoomImageUrl(null)}
          className="fixed inset-0 z-50 bg-slate-950/85 flex items-center justify-center p-4 cursor-zoom-out"
        >
          <button
            type="button"
            onClick={() => setZoomImageUrl(null)}
            className="absolute top-4 right-4 p-2 rounded-full bg-white/10 text-white hover:bg-white/20 cursor-pointer"
            aria-label="Tutup gambar"
          >
            <X className="w-6 h-6" />
          </button>
          <img
            src={zoomImageUrl}
            alt="Perbesaran gambar soal"
            referrerPolicy="no-referrer"
            className="max-w-full max-h-[90vh] object-contain rounded-lg bg-white p-2"
          />
        </div>
      )}

      {/* Confirm Finish Exam Modal */}
      {showConfirmFinish && (
        <div className="fixed inset-0 z-40 bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 shadow-lg">
            <h3 className="text-lg font-bold text-slate-900 mb-2">Konfirmasi Selesai Ujian</h3>
            <p className="text-sm text-slate-600 mb-4">
              Pastikan semua jawaban sudah diperiksa. Setelah dikirim, Anda tidak dapat mengubah
              jawaban kembali.
            </p>

            <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-2 text-sm mb-5 tabular-nums">
              <div className="flex justify-between">
                <span className="text-slate-600">Total Soal</span>
                <span className="font-bold text-slate-900">{questions.length} Soal</span>
              </div>
              <div className="flex justify-between">
                <span className="text-emerald-700">Sudah Dijawab</span>
                <span className="font-bold text-emerald-700">{answeredCount} Soal</span>
              </div>
              <div className="flex justify-between">
                <span className="text-amber-700">Ditandai Ragu-ragu</span>
                <span className="font-bold text-amber-700">{session.flaggedQuestionIds.length} Soal</span>
              </div>
              <div className="flex justify-between">
                <span className="text-rose-700">Belum Dijawab</span>
                <span className="font-bold text-rose-700">
                  {questions.length - answeredCount} Soal
                </span>
              </div>
            </div>

            {submitError && (
              <div className="mb-4 p-3 rounded-lg bg-rose-50 border border-rose-200 text-sm text-rose-800">
                {submitError}
              </div>
            )}

            <div className="flex items-center justify-end gap-2.5">
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => setShowConfirmFinish(false)}
                className="px-4 py-2.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-sm font-semibold cursor-pointer"
              >
                Periksa Lagi
              </button>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => handleFinalSubmit('Selesai')}
                className="px-4 py-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white text-sm font-semibold cursor-pointer"
              >
                {isSubmitting ? 'Menyimpan & Menghitung...' : 'Ya, Selesai & Kirim'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* SECURITY LOCK OVERLAY (Triggered on Tab Switch / App Switch / Blur) */}
      {session.isLocked && (
        <div className="fixed inset-0 z-50 bg-slate-950/95 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white border border-rose-300 rounded-xl max-w-md w-full p-6 sm:p-7 shadow-2xl">
            <div className="flex items-center gap-3 text-rose-700 mb-3">
              <div className="w-11 h-11 rounded-lg bg-rose-100 flex items-center justify-center shrink-0">
                <Lock className="w-6 h-6" />
              </div>
              <div>
                <h2 className="text-lg font-bold text-slate-900">Aplikasi Ujian Terkunci</h2>
                <p className="text-xs font-medium text-rose-700">
                  Pelanggaran Ke-{session.violations} · {session.lockTime || 'Baru saja'}
                </p>
              </div>
            </div>

            <div className="p-3.5 rounded-lg bg-rose-50 border border-rose-200 text-sm text-rose-900 mb-4 leading-relaxed">
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-700" />
                <span>
                  {session.lockReason ||
                    'Anda terdeteksi meninggalkan halaman ujian atau berpindah ke aplikasi lain sebelum menyelesaikan soal.'}
                </span>
              </div>
            </div>

            <div className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg p-3 mb-5 space-y-1">
              <div>
                Peserta: <strong className="text-slate-900">{session.studentName}</strong> (
                {session.className})
              </div>
              <div className="tabular-nums">
                Sisa Waktu: <strong className="text-slate-900">{formatTimer(remainingSeconds)}</strong>
              </div>
            </div>

            <form onSubmit={handleUnlockSubmit} className="space-y-3.5">
              <div>
                <label
                  htmlFor="unlockTeacherPass"
                  className="block text-sm font-semibold text-slate-800 mb-1.5"
                >
                  Password Guru untuk Membuka Kunci
                </label>
                <input
                  id="unlockTeacherPass"
                  type="password"
                  autoFocus
                  value={unlockPassword}
                  onChange={(e) => setUnlockPassword(e.target.value)}
                  placeholder="Minta guru memasukkan password"
                  className="w-full h-11 px-3.5 rounded-lg border border-slate-300 text-sm font-mono-tabular focus:outline-none focus:ring-2 focus:ring-rose-600"
                />
              </div>

              {unlockError && (
                <p className="text-xs font-medium text-rose-700">{unlockError}</p>
              )}

              <button
                type="submit"
                disabled={isUnlocking}
                className="w-full h-11 bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-sm font-semibold rounded-lg cursor-pointer"
              >
                {isUnlocking ? 'Memverifikasi...' : 'Buka Kunci & Lanjutkan Ujian'}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

interface QuestionNavigatorProps {
  essayQuestions: PublicExamConfig['questions'];
  pgQuestions: PublicExamConfig['questions'];
  allQuestions: PublicExamConfig['questions'];
  currentIndex: number;
  answers: Record<string, string>;
  flaggedSet: Set<string>;
  answeredCount: number;
  onSelect: (index: number) => void;
  onFinishClick: () => void;
}

const QuestionNavigator: React.FC<QuestionNavigatorProps> = ({
  essayQuestions,
  pgQuestions,
  allQuestions,
  currentIndex,
  answers,
  flaggedSet,
  answeredCount,
  onSelect,
  onFinishClick,
}) => {
  const indexById = useMemo(() => {
    const map = new Map<string, number>();
    allQuestions.forEach((q, idx) => map.set(q.id, idx));
    return map;
  }, [allQuestions]);

  const renderGrid = (items: PublicExamConfig['questions']) => (
    <div className="grid grid-cols-5 gap-2">
      {items.map((q) => {
        const idx = indexById.get(q.id) ?? 0;
        const isCurrent = idx === currentIndex;
        const isAnswered = Boolean(answers[q.id]?.trim());
        const isFlagged = flaggedSet.has(q.id);

        let btnStyle = 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50';
        if (isFlagged) {
          btnStyle = 'bg-amber-100 border-amber-400 text-amber-900';
        } else if (isAnswered) {
          btnStyle = 'bg-emerald-600 border-emerald-600 text-white';
        }

        return (
          <button
            key={q.id}
            type="button"
            onClick={() => onSelect(idx)}
            className={`relative h-10 rounded-lg border text-xs font-bold tabular-nums flex items-center justify-center cursor-pointer transition-colors ${btnStyle} ${
              isCurrent ? 'ring-2 ring-offset-1 ring-sky-700' : ''
            }`}
          >
            <span>{q.number}</span>
            {isAnswered && !isFlagged && (
              <Check className="w-2.5 h-2.5 absolute top-1 right-1 opacity-90" />
            )}
          </button>
        );
      })}
    </div>
  );

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-bold text-slate-900">Navigasi Soal</h3>
        <span className="text-xs font-semibold text-slate-600 tabular-nums">
          {answeredCount}/{allQuestions.length} Terjawab
        </span>
      </div>

      {essayQuestions.length > 0 && (
        <div>
          <p className="text-xs font-semibold text-slate-500 mb-2">Bagian A · Soal Essay</p>
          {renderGrid(essayQuestions)}
        </div>
      )}

      {pgQuestions.length > 0 && (
        <div>
          <p className="text-xs font-semibold text-slate-500 mb-2">Bagian B · Pilihan Ganda</p>
          {renderGrid(pgQuestions)}
        </div>
      )}

      <div className="pt-3 border-t border-slate-200 grid grid-cols-2 gap-y-2 text-xs text-slate-600">
        <div className="flex items-center gap-2">
          <span className="w-3.5 h-3.5 rounded bg-emerald-600 inline-block" />
          <span>Sudah Dijawab</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="w-3.5 h-3.5 rounded bg-amber-100 border border-amber-400 inline-block" />
          <span>Ragu-ragu</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="w-3.5 h-3.5 rounded bg-white border border-slate-300 inline-block" />
          <span>Belum Dijawab</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="w-3.5 h-3.5 rounded bg-white ring-2 ring-sky-700 inline-block" />
          <span>Sedang Dibuka</span>
        </div>
      </div>

      <button
        type="button"
        onClick={onFinishClick}
        className="w-full py-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer"
      >
        <Send className="w-4 h-4" />
        <span>Selesai Ujian</span>
      </button>
    </div>
  );
};
