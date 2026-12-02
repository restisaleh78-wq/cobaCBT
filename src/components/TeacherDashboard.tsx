import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Cloud,
  Copy,
  Download,
  Edit3,
  ExternalLink,
  FileSpreadsheet,
  ImagePlus,
  LogOut,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  getAccessToken,
  googleSignIn,
  initAuth,
  logoutGoogle,
} from '../services/googleAuth.ts';
import {
  appendSubmissionToSpreadsheet,
  CLASS_TABS,
  createExamSpreadsheet,
  ensureSpreadsheetStructure,
  extractSpreadsheetId,
  syncAllSubmissionsToSpreadsheet,
} from '../services/googleSheets.ts';
import type {
  ClassName,
  ExamConfig,
  Question,
  QuestionOption,
  StudentSubmission,
} from '../types/exam.ts';

interface TeacherDashboardProps {
  initialConfig: ExamConfig;
  initialSubmissions: StudentSubmission[];
  teacherPassword: string;
  onExit: () => void;
  onConfigUpdated: (next: ExamConfig) => void;
}

type TeacherTab = 'rekap' | 'sheets' | 'editor';

interface ConfirmDialogState {
  title: string;
  description: string;
  confirmLabel: string;
  variant?: 'primary' | 'danger';
  onConfirm: () => Promise<void> | void;
}

const APPS_SCRIPT_TEMPLATE = `function doPost(e) {
  var data = JSON.parse(e.postData.contents);
  var sub = data.submission;
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheetName = sub.className; // 'X TKJ', 'X PHT', atau 'X ULP'
  var sheet = ss.getSheetByName(sheetName) || ss.insertSheet(sheetName);
  var allSheet = ss.getSheetByName('Semua Peserta') || ss.insertSheet('Semua Peserta');

  var essayCols = (data.essayQuestions || []).map(function(q) {
    return sub.answers[q.id] || '-';
  });
  var pgCols = (data.pgQuestions || []).map(function(q) {
    return sub.answers[q.id] || '-';
  });

  var row = [
    new Date(sub.submittedAt).toLocaleString('id-ID'),
    sub.studentName,
    sub.email,
    sub.className,
    sub.pgCorrect,
    sub.pgTotal,
    sub.pgScore,
    sub.essayTotalScore || '-',
    sub.finalScore || sub.pgScore,
    sub.status,
    sub.violations
  ].concat(essayCols).concat(pgCols);

  sheet.appendRow(row);
  allSheet.appendRow(row);
  return ContentService.createTextOutput(JSON.stringify({ ok: true })).setMimeType(ContentService.MimeType.JSON);
}`;

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
    reader.readAsDataURL(file);
  });
}

export const TeacherDashboard: React.FC<TeacherDashboardProps> = ({
  initialConfig,
  initialSubmissions,
  teacherPassword,
  onExit,
  onConfigUpdated,
}) => {
  const [activeTab, setActiveTab] = useState<TeacherTab>('rekap');
  const [config, setConfig] = useState<ExamConfig>(initialConfig);
  const [submissions, setSubmissions] = useState<StudentSubmission[]>(initialSubmissions);

  // Google Auth & Sheets state
  const [googleUser, setGoogleUser] = useState<User | null>(null);
  const [googleToken, setGoogleToken] = useState<string | null>(null);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [sheetsStatusMsg, setSheetsStatusMsg] = useState<{
    type: 'success' | 'error' | 'info';
    text: string;
  } | null>(null);
  const [manualSpreadsheetInput, setManualSpreadsheetInput] = useState(
    initialConfig.sheetsConfig?.spreadsheetId || '',
  );
  const [appsScriptInput, setAppsScriptInput] = useState(
    initialConfig.sheetsConfig?.appsScriptUrl || '',
  );
  const [copiedScript, setCopiedScript] = useState(false);

  // Rekap filters & essay grading modal
  const [classFilter, setClassFilter] = useState<'Semua' | ClassName>('Semua');
  const [searchQuery, setSearchQuery] = useState('');
  const [gradingSubmission, setGradingSubmission] = useState<StudentSubmission | null>(null);
  const [essayScoreDraft, setEssayScoreDraft] = useState<Record<string, string>>({});

  // Question editor modal
  const [editingQuestion, setEditingQuestion] = useState<Question | null>(null);
  const [isNewQuestion, setIsNewQuestion] = useState(false);
  const [isSavingConfig, setIsSavingConfig] = useState(false);
  const [editorMessage, setEditorMessage] = useState<string | null>(null);
  const [uploadingField, setUploadingField] = useState<string | null>(null);

  // Confirmation modal (MANDATORY before Google Sheets mutations or destructive deletes)
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState | null>(null);
  const [isConfirmRunning, setIsConfirmRunning] = useState(false);

  useEffect(() => {
    const unsub = initAuth(
      (user, token) => {
        setGoogleUser(user);
        setGoogleToken(token);
      },
      () => {
        setGoogleUser(null);
        setGoogleToken(null);
      },
    );
    return () => unsub();
  }, []);

  const refreshData = useCallback(async () => {
    const res = await fetch('/api/teacher/data', {
      headers: { 'X-Teacher-Password': teacherPassword },
    });
    if (!res.ok) return;
    const data = (await res.json()) as {
      ok: boolean;
      config: ExamConfig;
      submissions: StudentSubmission[];
    };
    if (data.ok) {
      setConfig(data.config);
      setSubmissions(data.submissions);
      onConfigUpdated(data.config);
    }
  }, [teacherPassword, onConfigUpdated]);

  const persistConfig = useCallback(
    async (nextConfig: ExamConfig) => {
      setIsSavingConfig(true);
      try {
        const res = await fetch('/api/teacher/exam', {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            'X-Teacher-Password': teacherPassword,
          },
          body: JSON.stringify(nextConfig),
        });
        const data = (await res.json()) as { ok: boolean; config: ExamConfig; message?: string };
        if (!res.ok || !data.ok) {
          throw new Error(data.message || 'Gagal menyimpan konfigurasi ujian.');
        }
        setConfig(data.config);
        onConfigUpdated(data.config);
        return data.config;
      } finally {
        setIsSavingConfig(false);
      }
    },
    [teacherPassword, onConfigUpdated],
  );

  // Auto-sync unsynced student submissions to Google Sheets when teacher is authenticated
  useEffect(() => {
    if (!googleToken || !config.sheetsConfig?.spreadsheetId || !config.sheetsConfig?.autoSyncEnabled) {
      return;
    }

    let cancelled = false;
    const syncPending = async () => {
      const token = await getAccessToken();
      if (!token || cancelled) return;
      const pending = submissions.filter((s) => !s.sheetsSynced);
      if (pending.length === 0) return;

      let syncedAny = false;
      for (const sub of pending) {
        if (cancelled) break;
        try {
          await appendSubmissionToSpreadsheet(
            token,
            config.sheetsConfig.spreadsheetId,
            sub,
            config.questions,
          );
          await fetch(`/api/submissions/${sub.id}/mark-synced`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ sheetsSynced: true }),
          });
          syncedAny = true;
        } catch (err) {
          console.error('Auto-sync submission error:', err);
        }
      }
      if (!cancelled && syncedAny) {
        await refreshData();
      }
    };

    syncPending();
    const poll = window.setInterval(refreshData, 10000);
    return () => {
      cancelled = true;
      window.clearInterval(poll);
    };
  }, [
    googleToken,
    config.sheetsConfig?.spreadsheetId,
    config.sheetsConfig?.autoSyncEnabled,
    config.questions,
    submissions,
    refreshData,
  ]);

  // Class Stats
  const classStats = useMemo(() => {
    return CLASS_TABS.map((cls) => {
      const items = submissions.filter((s) => s.className === cls);
      const count = items.length;
      const avgPg = count
        ? Math.round((items.reduce((acc, i) => acc + i.pgScore, 0) / count) * 10) / 10
        : 0;
      const maxPg = count ? Math.max(...items.map((i) => i.pgScore)) : 0;
      const minPg = count ? Math.min(...items.map((i) => i.pgScore)) : 0;
      const unsynced = items.filter((i) => !i.sheetsSynced).length;
      return { cls, count, avgPg, maxPg, minPg, unsynced };
    });
  }, [submissions]);

  const filteredSubmissions = useMemo(() => {
    return submissions.filter((s) => {
      if (classFilter !== 'Semua' && s.className !== classFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        return (
          s.studentName.toLowerCase().includes(q) ||
          s.email.toLowerCase().includes(q) ||
          s.className.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [submissions, classFilter, searchQuery]);

  // Google Sign-In
  const handleGoogleLogin = async () => {
    setIsGoogleLoading(true);
    setSheetsStatusMsg(null);
    try {
      const res = await googleSignIn();
      setGoogleUser(res.user);
      setGoogleToken(res.accessToken);
      setSheetsStatusMsg({
        type: 'success',
        text: `Berhasil masuk sebagai ${res.user.email}. Anda siap menghubungkan Google Sheets.`,
      });
    } catch (err) {
      setSheetsStatusMsg({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal masuk dengan akun Google.',
      });
    } finally {
      setIsGoogleLoading(false);
    }
  };

  const handleGoogleLogout = async () => {
    await logoutGoogle();
    setGoogleUser(null);
    setGoogleToken(null);
    setSheetsStatusMsg({ type: 'info', text: 'Sesi Google Sheets telah keluar.' });
  };

  // Create new spreadsheet (with explicit confirmation dialog)
  const requestCreateSpreadsheet = () => {
    if (!googleToken) {
      setSheetsStatusMsg({ type: 'error', text: 'Silakan Sign in with Google terlebih dahulu.' });
      return;
    }
    setConfirmDialog({
      title: 'Buat Spreadsheet Baru di Google Sheets?',
      description:
        'Tindakan ini akan membuat file Google Sheets baru di akun Google Anda dengan 5 tab terpisah: "Rekap Per Kelas", "X TKJ", "X PHT", "X ULP", dan "Semua Peserta", serta mengisi seluruh data peserta yang sudah tersimpan.',
      confirmLabel: 'Ya, Buat & Hubungkan',
      variant: 'primary',
      onConfirm: async () => {
        const token = await getAccessToken();
        if (!token) throw new Error('Token Google habis masa berlaku. Silakan login ulang.');
        const created = await createExamSpreadsheet(token, config.title, config.questions);
        if (submissions.length > 0) {
          await syncAllSubmissionsToSpreadsheet(
            token,
            created.spreadsheetId,
            config.title,
            submissions,
            config.questions,
          );
          for (const sub of submissions) {
            await fetch(`/api/submissions/${sub.id}/mark-synced`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ sheetsSynced: true }),
            });
          }
        }
        const saved = await persistConfig({
          ...config,
          sheetsConfig: {
            ...config.sheetsConfig,
            spreadsheetId: created.spreadsheetId,
            spreadsheetUrl: created.spreadsheetUrl,
            spreadsheetTitle: created.title,
            lastSyncedAt: new Date().toISOString(),
          },
        });
        setManualSpreadsheetInput(saved.sheetsConfig.spreadsheetId);
        await refreshData();
        setSheetsStatusMsg({
          type: 'success',
          text: `Spreadsheet "${created.title}" berhasil dibuat dengan tab terpisah per kelas.`,
        });
      },
    });
  };

  // Link & initialize existing spreadsheet (with confirmation dialog)
  const requestLinkSpreadsheet = () => {
    if (!googleToken) {
      setSheetsStatusMsg({ type: 'error', text: 'Silakan Sign in with Google terlebih dahulu.' });
      return;
    }
    const id = extractSpreadsheetId(manualSpreadsheetInput);
    if (!id) {
      setSheetsStatusMsg({ type: 'error', text: 'Masukkan URL atau ID Google Spreadsheet.' });
      return;
    }
    setConfirmDialog({
      title: 'Inisialisasi Tab Kelas pada Spreadsheet Ini?',
      description: `Aplikasi akan memperbarui spreadsheet (${id}) untuk memastikan tab "Rekap Per Kelas", "X TKJ", "X PHT", "X ULP", dan "Semua Peserta" tersedia beserta baris judulnya.`,
      confirmLabel: 'Ya, Inisialisasi Tab',
      variant: 'primary',
      onConfirm: async () => {
        const token = await getAccessToken();
        if (!token) throw new Error('Token Google habis. Silakan login ulang.');
        const info = await ensureSpreadsheetStructure(token, id, config.title, config.questions);
        await persistConfig({
          ...config,
          sheetsConfig: {
            ...config.sheetsConfig,
            spreadsheetId: id,
            spreadsheetUrl: info.spreadsheetUrl,
            spreadsheetTitle: info.title,
          },
        });
        setSheetsStatusMsg({
          type: 'success',
          text: `Spreadsheet "${info.title}" terhubung dengan 5 tab terpisah.`,
        });
      },
    });
  };

  // Sync all submissions to linked spreadsheet (with confirmation dialog)
  const requestSyncAllToSheets = () => {
    if (!googleToken) {
      setSheetsStatusMsg({ type: 'error', text: 'Silakan Sign in with Google terlebih dahulu.' });
      return;
    }
    if (!config.sheetsConfig?.spreadsheetId) {
      setSheetsStatusMsg({
        type: 'error',
        text: 'Belum ada Google Spreadsheet yang terhubung.',
      });
      return;
    }
    setConfirmDialog({
      title: 'Sinkronkan Semua Data ke Google Sheets?',
      description: `Sebanyak ${submissions.length} data peserta akan ditulis ulang ke tab "X TKJ", "X PHT", "X ULP", dan "Semua Peserta" pada spreadsheet "${config.sheetsConfig.spreadsheetTitle || config.sheetsConfig.spreadsheetId}", serta memperbarui rumus di tab "Rekap Per Kelas".`,
      confirmLabel: 'Ya, Sinkronkan Sekarang',
      variant: 'primary',
      onConfirm: async () => {
        const token = await getAccessToken();
        if (!token) throw new Error('Token Google habis. Silakan login ulang.');
        await syncAllSubmissionsToSpreadsheet(
          token,
          config.sheetsConfig.spreadsheetId,
          config.title,
          submissions,
          config.questions,
        );
        for (const sub of submissions) {
          if (!sub.sheetsSynced) {
            await fetch(`/api/submissions/${sub.id}/mark-synced`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ sheetsSynced: true }),
            });
          }
        }
        await persistConfig({
          ...config,
          sheetsConfig: {
            ...config.sheetsConfig,
            lastSyncedAt: new Date().toISOString(),
          },
        });
        await refreshData();
        setSheetsStatusMsg({
          type: 'success',
          text: `${submissions.length} data peserta dan rekap per kelas berhasil disinkronkan ke Google Sheets.`,
        });
      },
    });
  };

  const handleSaveAppsScriptUrl = async () => {
    await persistConfig({
      ...config,
      sheetsConfig: {
        ...config.sheetsConfig,
        appsScriptUrl: appsScriptInput.trim(),
      },
    });
    setSheetsStatusMsg({
      type: 'success',
      text: 'URL Google Apps Script berhasil disimpan.',
    });
  };

  // Essay Grading Save
  const openGradingModal = (sub: StudentSubmission) => {
    setGradingSubmission(sub);
    const initial: Record<string, string> = {};
    config.questions
      .filter((q) => q.type === 'essay')
      .forEach((q) => {
        initial[q.id] = sub.essayScores?.[q.id] !== undefined ? String(sub.essayScores[q.id]) : '';
      });
    setEssayScoreDraft(initial);
  };

  const handleSaveEssayGrades = async () => {
    if (!gradingSubmission) return;
    const essayQs = config.questions.filter((q) => q.type === 'essay');
    const numericScores: Record<string, number> = {};
    let totalEssayEarned = 0;
    let totalEssayMax = 0;

    for (const q of essayQs) {
      const val = Number(essayScoreDraft[q.id] || 0);
      const clamped = Math.max(0, Math.min(q.points, Number.isFinite(val) ? val : 0));
      numericScores[q.id] = clamped;
      totalEssayEarned += clamped;
      totalEssayMax += q.points;
    }

    const essayNormalized = totalEssayMax > 0 ? Math.round((totalEssayEarned / totalEssayMax) * 100) : 0;
    // Combined score: 70% PG + 30% Essay (or PG only if essay max is 0)
    const finalScore =
      totalEssayMax > 0
        ? Math.round(gradingSubmission.pgScore * 0.7 + essayNormalized * 0.3)
        : gradingSubmission.pgScore;

    const res = await fetch(`/api/teacher/submissions/${gradingSubmission.id}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'X-Teacher-Password': teacherPassword,
      },
      body: JSON.stringify({
        essayScores: numericScores,
        essayTotalScore: essayNormalized,
        finalScore,
        sheetsSynced: false,
      }),
    });
    if (res.ok) {
      setGradingSubmission(null);
      await refreshData();
    }
  };

  const requestDeleteSubmission = (sub: StudentSubmission) => {
    setConfirmDialog({
      title: 'Hapus Data Peserta?',
      description: `Data ujian milik ${sub.studentName} (${sub.className}) akan dihapus dari daftar server.`,
      confirmLabel: 'Hapus Data',
      variant: 'danger',
      onConfirm: async () => {
        await fetch(`/api/teacher/submissions/${sub.id}`, {
          method: 'DELETE',
          headers: { 'X-Teacher-Password': teacherPassword },
        });
        await refreshData();
      },
    });
  };

  // CSV Download
  const handleDownloadCsv = (targetClass: 'Semua' | ClassName) => {
    const rows = submissions.filter((s) =>
      targetClass === 'Semua' ? true : s.className === targetClass,
    );
    const essays = config.questions.filter((q) => q.type === 'essay');
    const pgs = config.questions.filter((q) => q.type === 'pg');
    const header = [
      'Waktu Selesai',
      'Nama Peserta',
      'Email',
      'Kelas',
      'Benar PG',
      'Total PG',
      'Nilai PG',
      'Nilai Essay',
      'Nilai Akhir',
      'Status',
      'Pelanggaran',
      ...essays.map((q) => `Essay No.${q.number}`),
      ...pgs.map((q) => `PG No.${q.number}`),
    ];

    const escapeCsv = (val: unknown) => {
      const str = String(val ?? '');
      return `"${str.replace(/"/g, '""')}"`;
    };

    const lines = [
      header.map(escapeCsv).join(','),
      ...rows.map((s) =>
        [
          new Date(s.submittedAt).toLocaleString('id-ID'),
          s.studentName,
          s.email,
          s.className,
          s.pgCorrect,
          s.pgTotal,
          s.pgScore,
          s.essayTotalScore ?? '',
          s.finalScore ?? s.pgScore,
          s.status,
          s.violations,
          ...essays.map((q) => s.answers[q.id] || ''),
          ...pgs.map((q) => s.answers[q.id] || ''),
        ]
          .map(escapeCsv)
          .join(','),
      ),
    ];

    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Rekap_IPAS_${targetClass.replace(/\s+/g, '_')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Question Editor helpers
  const uploadImageFile = async (file: File): Promise<string> => {
    const dataUrl = await fileToDataUrl(file);
    const res = await fetch('/api/teacher/upload', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Teacher-Password': teacherPassword,
      },
      body: JSON.stringify({ filename: file.name, dataUrl }),
    });
    const data = (await res.json()) as { ok: boolean; url: string; message?: string };
    if (!res.ok || !data.ok) {
      throw new Error(data.message || 'Gagal mengunggah gambar.');
    }
    return data.url;
  };

  const openAddQuestionModal = () => {
    const maxNum = config.questions.reduce((m, q) => Math.max(m, q.number), 1);
    setIsNewQuestion(true);
    setEditingQuestion({
      id: `q-${Date.now()}`,
      number: maxNum + 1,
      type: 'pg',
      prompt: '',
      points: 1,
      options: [
        { id: 'A', label: 'A', text: '' },
        { id: 'B', label: 'B', text: '' },
        { id: 'C', label: 'C', text: '' },
        { id: 'D', label: 'D', text: '' },
      ],
      correctOptionId: 'A',
    });
  };

  const openEditQuestionModal = (q: Question) => {
    setIsNewQuestion(false);
    setEditingQuestion(structuredClone(q));
  };

  const handleSaveEditedQuestion = async () => {
    if (!editingQuestion) return;
    if (!editingQuestion.prompt.trim()) {
      setEditorMessage('Teks pertanyaan wajib diisi.');
      return;
    }
    let nextQuestions: Question[];
    if (isNewQuestion) {
      nextQuestions = [...config.questions, editingQuestion];
    } else {
      nextQuestions = config.questions.map((q) =>
        q.id === editingQuestion.id ? editingQuestion : q,
      );
    }
    nextQuestions.sort((a, b) => a.number - b.number);
    await persistConfig({ ...config, questions: nextQuestions });
    setEditingQuestion(null);
    setEditorMessage('Perubahan soal dan gambar berhasil disimpan.');
  };

  const requestDeleteQuestion = (q: Question) => {
    setConfirmDialog({
      title: `Hapus Soal No. ${q.number}?`,
      description: 'Soal ini akan dihapus dari daftar ujian peserta.',
      confirmLabel: 'Hapus Soal',
      variant: 'danger',
      onConfirm: async () => {
        const nextQuestions = config.questions.filter((item) => item.id !== q.id);
        await persistConfig({ ...config, questions: nextQuestions });
        setEditorMessage(`Soal No. ${q.number} dihapus.`);
      },
    });
  };

  const requestResetQuestions = () => {
    setConfirmDialog({
      title: 'Reset Soal ke Pengaturan Awal PDF?',
      description:
        'Semua perubahan manual atau soal tambahan akan diganti kembali dengan 28 soal asli dari PDF IPAS Kelas X.',
      confirmLabel: 'Reset Soal',
      variant: 'danger',
      onConfirm: async () => {
        const res = await fetch('/api/teacher/reset-questions', {
          method: 'POST',
          headers: { 'X-Teacher-Password': teacherPassword },
        });
        const data = (await res.json()) as { ok: boolean; config: ExamConfig };
        if (data.ok) {
          setConfig(data.config);
          onConfigUpdated(data.config);
          setEditorMessage('Soal berhasil dikembalikan ke versi awal PDF.');
        }
      },
    });
  };

  const runConfirmDialog = async () => {
    if (!confirmDialog) return;
    setIsConfirmRunning(true);
    try {
      await confirmDialog.onConfirm();
      setConfirmDialog(null);
    } catch (err) {
      setSheetsStatusMsg({
        type: 'error',
        text: err instanceof Error ? err.message : 'Operasi gagal dijalankan.',
      });
      setConfirmDialog(null);
    } finally {
      setIsConfirmRunning(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 bg-white border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-6">
          <div className="flex items-center gap-4 min-w-0">
            <span className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
              Panel Guru IPAS
            </span>
          </div>

          <nav className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
            {(
              [
                { id: 'rekap', label: 'Rekap & Nilai' },
                { id: 'sheets', label: 'Google Sheets' },
                { id: 'editor', label: 'Edit Soal & Gambar' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-3 py-1.5 text-xs sm:text-sm font-semibold rounded-md whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  activeTab === tab.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </nav>

          <button
            type="button"
            onClick={onExit}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Menu Depan</span>
          </button>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
        {/* TAB 1: REKAP & NILAI PER KELAS */}
        {activeTab === 'rekap' && (
          <>
            {/* Per-Class Summary Cards */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              {classStats.map((st) => (
                <div
                  key={st.cls}
                  className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between"
                >
                  <div className="flex items-center justify-between mb-3">
                    <h2 className="text-lg font-bold text-slate-900">{st.cls}</h2>
                    <button
                      type="button"
                      onClick={() => handleDownloadCsv(st.cls)}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-sky-700 hover:text-sky-800 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>CSV {st.cls}</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-100 tabular-nums">
                    <div>
                      <p className="text-xs text-slate-500">Peserta</p>
                      <p className="text-xl font-bold text-slate-900">{st.count}</p>
                    </div>
                    <div>
                      <p className="text-xs text-slate-500">Rata-rata</p>
                      <p className="text-xl font-bold text-sky-700">{st.avgPg}</p>
                    </div>
                    <div>
                      <p className="text-xs text-slate-500">Tertinggi</p>
                      <p className="text-xl font-bold text-emerald-700">{st.maxPg}</p>
                    </div>
                  </div>

                  <p className="text-xs text-slate-500 mt-3 pt-2 border-t border-slate-100 tabular-nums">
                    {st.unsynced === 0
                      ? 'Semua data tersinkron ke Sheets'
                      : `${st.unsynced} data menunggu sinkronisasi Sheets`}
                  </p>
                </div>
              ))}
            </div>

            {/* Filter & Actions Bar */}
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start">
                  {(['Semua', ...CLASS_TABS] as const).map((cls) => (
                    <button
                      key={cls}
                      type="button"
                      onClick={() => setClassFilter(cls)}
                      className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap ${
                        classFilter === cls
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {cls}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <div className="relative flex-1 sm:w-64">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Cari nama atau email..."
                      className="w-full h-10 pl-9 pr-3 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-sky-600"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={refreshData}
                    className="h-10 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-sm font-semibold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <RefreshCw className="w-4 h-4" />
                    <span>Muat Ulang</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDownloadCsv(classFilter)}
                    className="h-10 px-3.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-4 h-4" />
                    <span>Unduh CSV</span>
                  </button>
                </div>
              </div>

              {/* Submissions Table */}
              <div className="overflow-x-auto border border-slate-200 rounded-lg">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                      <th className="py-3 px-4">Nama Peserta</th>
                      <th className="py-3 px-4">Kelas</th>
                      <th className="py-3 px-4">Benar PG</th>
                      <th className="py-3 px-4">Nilai PG</th>
                      <th className="py-3 px-4">Nilai Akhir</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4">Sheets</th>
                      <th className="py-3 px-4 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {filteredSubmissions.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="py-10 text-center text-sm text-slate-500">
                          Belum ada peserta yang menyelesaikan ujian pada filter ini.
                        </td>
                      </tr>
                    ) : (
                      filteredSubmissions.map((sub) => (
                        <tr key={sub.id} className="hover:bg-slate-50/80">
                          <td className="py-3 px-4">
                            <p className="font-semibold text-slate-900">{sub.studentName}</p>
                            <p className="text-xs text-slate-500">{sub.email}</p>
                          </td>
                          <td className="py-3 px-4 font-semibold text-slate-800 whitespace-nowrap">
                            {sub.className}
                          </td>
                          <td className="py-3 px-4 font-mono-tabular">
                            {sub.pgCorrect}/{sub.pgTotal}
                          </td>
                          <td className="py-3 px-4 font-mono-tabular font-bold text-sky-700">
                            {sub.pgScore}
                          </td>
                          <td className="py-3 px-4 font-mono-tabular font-bold text-slate-900">
                            {sub.finalScore ?? sub.pgScore}
                          </td>
                          <td className="py-3 px-4 text-xs">
                            <span className="font-medium text-slate-800">{sub.status}</span>
                            {sub.violations > 0 && (
                              <span className="block text-rose-700 tabular-nums">
                                {sub.violations}x terkunci
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-xs">
                            {sub.sheetsSynced ? (
                              <span className="text-emerald-700 font-semibold">Tersinkron</span>
                            ) : (
                              <span className="text-amber-700 font-medium">Menunggu</span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => openGradingModal(sub)}
                                className="px-2.5 py-1.5 rounded-md border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-800 cursor-pointer"
                              >
                                Jawaban & Nilai
                              </button>
                              <button
                                type="button"
                                onClick={() => requestDeleteSubmission(sub)}
                                className="p-1.5 text-slate-400 hover:text-rose-700 rounded cursor-pointer"
                                aria-label="Hapus data peserta"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}

        {/* TAB 2: KONEKSI GOOGLE SHEETS */}
        {activeTab === 'sheets' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h2 className="text-lg font-bold text-slate-900">
                    Integrasi Google Sheets (Rekap Terpisah Per Kelas)
                  </h2>
                  <p className="text-sm text-slate-600 mt-1">
                    Menyimpan hasil ujian ke satu file Google Sheets dengan tab terpisah:{' '}
                    <strong>Rekap Per Kelas</strong>, <strong>X TKJ</strong>,{' '}
                    <strong>X PHT</strong>, <strong>X ULP</strong>, dan{' '}
                    <strong>Semua Peserta</strong>.
                  </p>
                </div>
                <FileSpreadsheet className="w-7 h-7 text-emerald-700 shrink-0" />
              </div>

              {/* Google Auth Status */}
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                {googleUser && googleToken ? (
                  <>
                    <div>
                      <p className="text-xs text-slate-500">Terhubung dengan akun Google</p>
                      <p className="text-sm font-bold text-slate-900">{googleUser.email}</p>
                    </div>
                    <button
                      type="button"
                      onClick={handleGoogleLogout}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer self-start sm:self-auto"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span>Keluar Akun</span>
                    </button>
                  </>
                ) : (
                  <>
                    <div>
                      <p className="text-sm font-semibold text-slate-900">
                        Hubungkan Akun Google Anda
                      </p>
                      <p className="text-xs text-slate-600">
                        Masuk untuk membuat spreadsheet atau menyinkronkan nilai secara langsung.
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={isGoogleLoading}
                      onClick={handleGoogleLogin}
                      className="gsi-material-button shrink-0"
                    >
                      <div className="gsi-material-button-state" />
                      <div className="gsi-material-button-content-wrapper">
                        <div className="gsi-material-button-icon">
                          <svg
                            version="1.1"
                            xmlns="http://www.w3.org/2000/svg"
                            viewBox="0 0 48 48"
                            style={{ display: 'block' }}
                          >
                            <path
                              fill="#EA4335"
                              d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                            />
                            <path
                              fill="#4285F4"
                              d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                            />
                            <path
                              fill="#FBBC05"
                              d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                            />
                            <path
                              fill="#34A853"
                              d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                            />
                            <path fill="none" d="M0 0h48v48H0z" />
                          </svg>
                        </div>
                        <span className="gsi-material-button-contents">
                          {isGoogleLoading ? 'Menghubungkan...' : 'Sign in with Google'}
                        </span>
                      </div>
                    </button>
                  </>
                )}
              </div>

              {sheetsStatusMsg && (
                <div
                  className={`p-3.5 rounded-lg border text-sm ${
                    sheetsStatusMsg.type === 'success'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : sheetsStatusMsg.type === 'error'
                        ? 'bg-rose-50 border-rose-200 text-rose-900'
                        : 'bg-sky-50 border-sky-200 text-sky-900'
                  }`}
                >
                  {sheetsStatusMsg.text}
                </div>
              )}

              {/* Option 1: Auto Create Spreadsheet */}
              <div className="border-t border-slate-200 pt-5 space-y-3">
                <h3 className="text-sm font-bold text-slate-900">
                  Opsi A · Buat Spreadsheet Baru Otomatis
                </h3>
                <p className="text-xs text-slate-600">
                  Membuat workbook baru dengan rumus rekap otomatis per kelas dan menyinkronkan semua
                  peserta saat ini.
                </p>
                <button
                  type="button"
                  disabled={!googleToken}
                  onClick={requestCreateSpreadsheet}
                  className="px-4 py-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Buat Spreadsheet Baru (5 Tab Otomatis)</span>
                </button>
              </div>

              {/* Option 2: Link Existing Spreadsheet */}
              <div className="border-t border-slate-200 pt-5 space-y-3">
                <h3 className="text-sm font-bold text-slate-900">
                  Opsi B · Gunakan Spreadsheet yang Sudah Ada
                </h3>
                <div className="flex flex-col sm:flex-row gap-2.5">
                  <input
                    type="text"
                    value={manualSpreadsheetInput}
                    onChange={(e) => setManualSpreadsheetInput(e.target.value)}
                    placeholder="Tempel URL atau Spreadsheet ID Google Sheets..."
                    className="flex-1 h-11 px-3.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-sky-600"
                  />
                  <button
                    type="button"
                    disabled={!googleToken}
                    onClick={requestLinkSpreadsheet}
                    className="h-11 px-4 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-sm font-semibold whitespace-nowrap cursor-pointer"
                  >
                    Inisialisasi Tab Kelas
                  </button>
                </div>
              </div>

              {/* Connected Spreadsheet Summary & Sync Button */}
              {config.sheetsConfig?.spreadsheetId && (
                <div className="p-4 rounded-lg bg-emerald-50/70 border border-emerald-200 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-emerald-900 font-semibold text-sm">
                      <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                      <span>
                        Terhubung:{' '}
                        {config.sheetsConfig.spreadsheetTitle || config.sheetsConfig.spreadsheetId}
                      </span>
                    </div>
                    {config.sheetsConfig.spreadsheetUrl && (
                      <a
                        href={config.sheetsConfig.spreadsheetUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-semibold text-sky-700 hover:underline"
                      >
                        <span>Buka di Google Sheets</span>
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      disabled={!googleToken}
                      onClick={requestSyncAllToSheets}
                      className="px-4 py-2 rounded-lg bg-sky-700 hover:bg-sky-800 disabled:opacity-50 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Cloud className="w-4 h-4" />
                      <span>Sinkronkan Semua Data ke Sheets ({submissions.length})</span>
                    </button>

                    <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(config.sheetsConfig.autoSyncEnabled)}
                        onChange={(e) =>
                          persistConfig({
                            ...config,
                            sheetsConfig: {
                              ...config.sheetsConfig,
                              autoSyncEnabled: e.target.checked,
                            },
                          })
                        }
                        className="rounded border-slate-300 text-sky-700 focus:ring-sky-600"
                      />
                      <span>Auto-sinkron otomatis saat Panel Guru terbuka</span>
                    </label>
                  </div>
                </div>
              )}
            </section>

            {/* Right Column: Optional Direct-from-Student-Phone Apps Script Bridge */}
            <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <h3 className="text-base font-bold text-slate-900">
                Mode Tambahan: Kirim Langsung dari HP Siswa (Opsional)
              </h3>
              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                Secara bawaan, data siswa otomatis tersimpan ke server dan tersinkron ke Google
                Sheets saat Panel Guru dibuka. Agar HP siswa bisa menulis langsung ke Spreadsheet
                meski Panel Guru ditutup, pasang skrip singkat di{' '}
                <strong>Ekstensi &gt; Apps Script</strong> pada spreadsheet Anda.
              </p>

              <div className="relative">
                <pre className="p-3 rounded-lg bg-slate-900 text-slate-100 text-[11px] font-mono-tabular overflow-x-auto max-h-52">
                  {APPS_SCRIPT_TEMPLATE}
                </pre>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(APPS_SCRIPT_TEMPLATE);
                    setCopiedScript(true);
                    window.setTimeout(() => setCopiedScript(false), 2000);
                  }}
                  className="absolute top-2 right-2 px-2.5 py-1 rounded bg-slate-700 hover:bg-slate-600 text-white text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                >
                  <Copy className="w-3 h-3" />
                  <span>{copiedScript ? 'Tersalin' : 'Salin Skrip'}</span>
                </button>
              </div>

              <div className="space-y-2 pt-2">
                <label className="block text-xs font-semibold text-slate-700">
                  URL Web App Apps Script (Opsional)
                </label>
                <div className="flex gap-2">
                  <input
                    type="url"
                    value={appsScriptInput}
                    onChange={(e) => setAppsScriptInput(e.target.value)}
                    placeholder="https://script.google.com/macros/s/.../exec"
                    className="flex-1 h-10 px-3 rounded-lg border border-slate-300 text-xs focus:outline-none focus:ring-2 focus:ring-sky-600"
                  />
                  <button
                    type="button"
                    disabled={isSavingConfig}
                    onClick={handleSaveAppsScriptUrl}
                    className="h-10 px-3.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
                  >
                    Simpan
                  </button>
                </div>
              </div>
            </section>
          </div>
        )}

        {/* TAB 3: EDITOR SOAL, GAMBAR & PENGATURAN */}
        {activeTab === 'editor' && (
          <div className="space-y-6">
            {/* Exam Settings Card */}
            <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-lg font-bold text-slate-900">Pengaturan Identitas & Ujian</h2>
                <button
                  type="button"
                  disabled={isSavingConfig}
                  onClick={async () => {
                    await persistConfig(config);
                    setEditorMessage('Pengaturan ujian berhasil disimpan.');
                  }}
                  className="px-4 py-2 rounded-lg bg-sky-700 hover:bg-sky-800 disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Save className="w-4 h-4" />
                  <span>Simpan Pengaturan</span>
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Nama Guru
                  </label>
                  <input
                    type="text"
                    value={config.teacherName}
                    onChange={(e) => setConfig({ ...config, teacherName: e.target.value })}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Mata Pelajaran
                  </label>
                  <input
                    type="text"
                    value={config.subject}
                    onChange={(e) => setConfig({ ...config, subject: e.target.value })}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Soal Ujian (Tingkat)
                  </label>
                  <input
                    type="text"
                    value={config.examLevel}
                    onChange={(e) => setConfig({ ...config, examLevel: e.target.value })}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Judul Ujian
                  </label>
                  <input
                    type="text"
                    value={config.title}
                    onChange={(e) => setConfig({ ...config, title: e.target.value })}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Durasi Ujian (Menit)
                  </label>
                  <input
                    type="number"
                    min={5}
                    max={240}
                    value={config.durationMinutes}
                    onChange={(e) =>
                      setConfig({ ...config, durationMinutes: Number(e.target.value) || 60 })
                    }
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono-tabular"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Password Token Siswa
                  </label>
                  <input
                    type="text"
                    value={config.studentToken}
                    onChange={(e) => setConfig({ ...config, studentToken: e.target.value })}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono-tabular"
                  />
                </div>
              </div>
            </section>

            {editorMessage && (
              <div className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-sm text-emerald-900 flex items-center justify-between">
                <span>{editorMessage}</span>
                <button
                  type="button"
                  onClick={() => setEditorMessage(null)}
                  className="text-emerald-700 hover:text-emerald-900 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            {/* Questions List */}
            <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-bold text-slate-900">
                    Daftar Soal & Gambar ({config.questions.length} Butir)
                  </h2>
                  <p className="text-xs text-slate-500">
                    Klik Edit untuk mengubah pertanyaan, kunci jawaban, atau menambahkan/mengganti
                    gambar soal maupun gambar opsi jawaban.
                  </p>
                </div>

                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={requestResetQuestions}
                    className="px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Reset PDF Asli</span>
                  </button>
                  <button
                    type="button"
                    onClick={openAddQuestionModal}
                    className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Tambah Soal</span>
                  </button>
                </div>
              </div>

              <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg">
                {config.questions.map((q) => (
                  <div
                    key={q.id}
                    className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-slate-50/70"
                  >
                    <div className="flex items-start gap-3.5 min-w-0">
                      <span className="w-9 h-9 rounded-lg bg-slate-100 border border-slate-200 text-sm font-bold text-slate-900 flex items-center justify-center shrink-0 tabular-nums">
                        {q.number}
                      </span>

                      {q.imageUrl && (
                        <img
                          src={q.imageUrl}
                          alt={`Thumbnail soal ${q.number}`}
                          referrerPolicy="no-referrer"
                          className="w-12 h-12 rounded border border-slate-200 object-cover shrink-0 bg-white"
                        />
                      )}

                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-xs text-slate-500 mb-0.5">
                          <span className="font-semibold text-sky-800">
                            {q.type === 'essay' ? 'Essay' : 'Pilihan Ganda'}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">{q.points} poin</span>
                          {q.type === 'pg' && q.correctOptionId && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-semibold text-emerald-700">
                                Kunci: {q.correctOptionId}
                              </span>
                            </>
                          )}
                          {(q.imageUrl || q.options?.some((o) => o.imageUrl)) && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>Bergambar</span>
                            </>
                          )}
                        </div>
                        <p className="text-sm text-slate-900 line-clamp-2">{q.prompt}</p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                      <button
                        type="button"
                        onClick={() => openEditQuestionModal(q)}
                        className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-800 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>Edit</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => requestDeleteQuestion(q)}
                        className="p-1.5 text-slate-400 hover:text-rose-700 rounded cursor-pointer"
                        aria-label={`Hapus soal ${q.number}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </div>
        )}
      </main>

      {/* ESSAY GRADING & ANSWER VIEWER MODAL */}
      {gradingSubmission && (
        <div className="fixed inset-0 z-40 bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-2xl w-full max-h-[90vh] flex flex-col shadow-xl">
            <div className="p-5 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-lg font-bold text-slate-900">
                  Jawaban & Penilaian: {gradingSubmission.studentName}
                </h3>
                <p className="text-xs text-slate-500">
                  {gradingSubmission.className} · {gradingSubmission.email} · Nilai PG:{' '}
                  {gradingSubmission.pgScore} ({gradingSubmission.pgCorrect}/
                  {gradingSubmission.pgTotal})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setGradingSubmission(null)}
                className="p-1.5 text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-5 flex-1">
              <div>
                <h4 className="text-sm font-bold text-slate-900 mb-3">
                  Jawaban Soal Essay (Bobot Nilai Akhir: 70% PG + 30% Essay)
                </h4>
                <div className="space-y-4">
                  {config.questions
                    .filter((q) => q.type === 'essay')
                    .map((q) => (
                      <div
                        key={q.id}
                        className="p-4 rounded-lg bg-slate-50 border border-slate-200 space-y-2"
                      >
                        <p className="text-xs font-semibold text-slate-700">
                          No. {q.number} (Maks. {q.points} poin): {q.prompt}
                        </p>
                        <p className="text-sm text-slate-900 bg-white p-3 rounded border border-slate-200 whitespace-pre-wrap">
                          {gradingSubmission.answers[q.id] || '(Tidak dijawab)'}
                        </p>
                        <div className="flex items-center gap-2 pt-1">
                          <label className="text-xs font-semibold text-slate-700">
                            Skor Soal No. {q.number} (0 - {q.points}):
                          </label>
                          <input
                            type="number"
                            min={0}
                            max={q.points}
                            value={essayScoreDraft[q.id] || ''}
                            onChange={(e) =>
                              setEssayScoreDraft({ ...essayScoreDraft, [q.id]: e.target.value })
                            }
                            className="w-24 h-9 px-2.5 rounded border border-slate-300 bg-white text-sm font-mono-tabular"
                          />
                        </div>
                      </div>
                    ))}
                </div>
              </div>

              <div>
                <h4 className="text-sm font-bold text-slate-900 mb-2">Ringkasan Pilihan Ganda</h4>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                  {config.questions
                    .filter((q) => q.type === 'pg')
                    .map((q) => {
                      const ans = gradingSubmission.answers[q.id] || '-';
                      const isCorrect = ans === q.correctOptionId;
                      return (
                        <div
                          key={q.id}
                          className={`p-2 rounded border font-mono-tabular ${
                            isCorrect
                              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                              : 'bg-rose-50 border-rose-200 text-rose-900'
                          }`}
                        >
                          No.{q.number}: <strong>{ans}</strong> (Kunci: {q.correctOptionId})
                        </div>
                      );
                    })}
                </div>
              </div>
            </div>

            <div className="p-4 border-t border-slate-200 flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setGradingSubmission(null)}
                className="px-4 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-sm font-semibold text-slate-700 cursor-pointer"
              >
                Tutup
              </button>
              <button
                type="button"
                onClick={handleSaveEssayGrades}
                className="px-4 py-2 rounded-lg bg-sky-700 hover:bg-sky-800 text-white text-sm font-semibold cursor-pointer"
              >
                Simpan Nilai Essay & Hitung Nilai Akhir
              </button>
            </div>
          </div>
        </div>
      )}

      {/* QUESTION & IMAGE EDITOR MODAL */}
      {editingQuestion && (
        <div className="fixed inset-0 z-40 bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-2xl w-full max-h-[92vh] flex flex-col shadow-xl">
            <div className="p-5 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">
                {isNewQuestion ? 'Tambah Soal Baru' : `Edit Soal No. ${editingQuestion.number}`}
              </h3>
              <button
                type="button"
                onClick={() => setEditingQuestion(null)}
                className="p-1.5 text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 flex-1">
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Nomor Soal
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={editingQuestion.number}
                    onChange={(e) =>
                      setEditingQuestion({
                        ...editingQuestion,
                        number: Number(e.target.value) || 1,
                      })
                    }
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono-tabular"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Jenis Soal
                  </label>
                  <select
                    value={editingQuestion.type}
                    onChange={(e) => {
                      const nextType = e.target.value as 'essay' | 'pg';
                      setEditingQuestion({
                        ...editingQuestion,
                        type: nextType,
                        options:
                          nextType === 'pg'
                            ? editingQuestion.options || [
                                { id: 'A', label: 'A', text: '' },
                                { id: 'B', label: 'B', text: '' },
                                { id: 'C', label: 'C', text: '' },
                                { id: 'D', label: 'D', text: '' },
                              ]
                            : undefined,
                        correctOptionId:
                          nextType === 'pg' ? editingQuestion.correctOptionId || 'A' : undefined,
                      });
                    }}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm bg-white"
                  >
                    <option value="pg">Pilihan Ganda</option>
                    <option value="essay">Essay</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Poin</label>
                  <input
                    type="number"
                    min={1}
                    value={editingQuestion.points}
                    onChange={(e) =>
                      setEditingQuestion({
                        ...editingQuestion,
                        points: Number(e.target.value) || 1,
                      })
                    }
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono-tabular"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Pertanyaan Soal
                </label>
                <textarea
                  rows={3}
                  value={editingQuestion.prompt}
                  onChange={(e) =>
                    setEditingQuestion({ ...editingQuestion, prompt: e.target.value })
                  }
                  className="w-full p-3 rounded-lg border border-slate-300 text-sm"
                />
              </div>

              {/* Question Image Upload */}
              <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-700">
                    Gambar Soal (Opsional)
                  </span>
                  <div className="flex items-center gap-2">
                    <label className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-xs font-semibold text-slate-800 inline-flex items-center gap-1.5 cursor-pointer">
                      <Upload className="w-3.5 h-3.5" />
                      <span>
                        {uploadingField === 'question' ? 'Mengunggah...' : 'Unggah Gambar'}
                      </span>
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          setUploadingField('question');
                          try {
                            const url = await uploadImageFile(file);
                            setEditingQuestion((prev) =>
                              prev ? { ...prev, imageUrl: url } : null,
                            );
                          } finally {
                            setUploadingField(null);
                          }
                        }}
                      />
                    </label>
                    {editingQuestion.imageUrl && (
                      <button
                        type="button"
                        onClick={() =>
                          setEditingQuestion({
                            ...editingQuestion,
                            imageUrl: undefined,
                            imageCaption: undefined,
                          })
                        }
                        className="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-rose-700 hover:bg-rose-50 cursor-pointer"
                      >
                        Hapus Gambar
                      </button>
                    )}
                  </div>
                </div>

                {editingQuestion.imageUrl && (
                  <div className="space-y-2">
                    <img
                      src={editingQuestion.imageUrl}
                      alt="Preview gambar soal"
                      referrerPolicy="no-referrer"
                      className="max-h-44 rounded border border-slate-200 bg-white p-1 object-contain"
                    />
                    <input
                      type="text"
                      value={editingQuestion.imageCaption || ''}
                      onChange={(e) =>
                        setEditingQuestion({ ...editingQuestion, imageCaption: e.target.value })
                      }
                      placeholder="Keterangan gambar (opsional)"
                      className="w-full h-9 px-3 rounded border border-slate-300 bg-white text-xs"
                    />
                  </div>
                )}
              </div>

              {/* Options Editor for PG */}
              {editingQuestion.type === 'pg' && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-800">
                      Pilihan Jawaban & Kunci
                    </span>
                    {(editingQuestion.options?.length || 0) < 5 && (
                      <button
                        type="button"
                        onClick={() => {
                          const letters = ['A', 'B', 'C', 'D', 'E'];
                          const idx = editingQuestion.options?.length || 0;
                          const letter = letters[idx] || String(idx + 1);
                          const nextOpts: QuestionOption[] = [
                            ...(editingQuestion.options || []),
                            { id: letter, label: letter, text: '' },
                          ];
                          setEditingQuestion({ ...editingQuestion, options: nextOpts });
                        }}
                        className="text-xs font-semibold text-sky-700 hover:text-sky-800 cursor-pointer"
                      >
                        + Tambah Opsi
                      </button>
                    )}
                  </div>

                  <div className="space-y-2.5">
                    {(editingQuestion.options || []).map((opt, idx) => (
                      <div
                        key={opt.id}
                        className="p-3 rounded-lg border border-slate-200 bg-slate-50/70 space-y-2"
                      >
                        <div className="flex items-center gap-2.5">
                          <input
                            type="radio"
                            name="correctOption"
                            checked={editingQuestion.correctOptionId === opt.id}
                            onChange={() =>
                              setEditingQuestion({
                                ...editingQuestion,
                                correctOptionId: opt.id,
                              })
                            }
                            title="Jadikan Kunci Jawaban"
                            className="w-4 h-4 text-emerald-700 cursor-pointer"
                          />
                          <span className="w-7 h-7 rounded bg-white border border-slate-300 text-xs font-bold flex items-center justify-center shrink-0">
                            {opt.label}
                          </span>
                          <input
                            type="text"
                            value={opt.text}
                            onChange={(e) => {
                              const nextOpts = [...(editingQuestion.options || [])];
                              nextOpts[idx] = { ...opt, text: e.target.value };
                              setEditingQuestion({ ...editingQuestion, options: nextOpts });
                            }}
                            placeholder={`Teks opsi ${opt.label}`}
                            className="flex-1 h-9 px-3 rounded border border-slate-300 bg-white text-sm"
                          />
                          <label
                            className="p-2 rounded border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 cursor-pointer"
                            title="Unggah gambar untuk opsi ini"
                          >
                            <ImagePlus className="w-4 h-4" />
                            <input
                              type="file"
                              accept="image/*"
                              className="hidden"
                              onChange={async (e) => {
                                const file = e.target.files?.[0];
                                if (!file) return;
                                setUploadingField(`opt-${opt.id}`);
                                try {
                                  const url = await uploadImageFile(file);
                                  setEditingQuestion((prev) => {
                                    if (!prev) return null;
                                    const nextOpts = (prev.options || []).map((o) =>
                                      o.id === opt.id ? { ...o, imageUrl: url } : o,
                                    );
                                    return { ...prev, options: nextOpts };
                                  });
                                } finally {
                                  setUploadingField(null);
                                }
                              }}
                            />
                          </label>
                        </div>

                        {opt.imageUrl && (
                          <div className="flex items-center gap-3 pl-9">
                            <img
                              src={opt.imageUrl}
                              alt={`Opsi ${opt.label}`}
                              referrerPolicy="no-referrer"
                              className="h-14 w-auto rounded border border-slate-200 bg-white p-0.5"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                const nextOpts = (editingQuestion.options || []).map((o) =>
                                  o.id === opt.id ? { ...o, imageUrl: undefined } : o,
                                );
                                setEditingQuestion({ ...editingQuestion, options: nextOpts });
                              }}
                              className="text-xs text-rose-700 hover:underline cursor-pointer"
                            >
                              Hapus gambar opsi
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="p-4 border-t border-slate-200 flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setEditingQuestion(null)}
                className="px-4 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-sm font-semibold text-slate-700 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={isSavingConfig || Boolean(uploadingField)}
                onClick={handleSaveEditedQuestion}
                className="px-4 py-2 rounded-lg bg-sky-700 hover:bg-sky-800 disabled:opacity-60 text-white text-sm font-semibold cursor-pointer"
              >
                {isSavingConfig ? 'Menyimpan...' : 'Simpan Soal'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MANDATORY CONFIRMATION DIALOG FOR WORKSPACE MUTATIONS / DELETIONS */}
      {confirmDialog && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 shadow-xl">
            <h3 className="text-lg font-bold text-slate-900 mb-2">{confirmDialog.title}</h3>
            <p className="text-sm text-slate-600 leading-relaxed mb-6">
              {confirmDialog.description}
            </p>
            <div className="flex justify-end gap-2.5">
              <button
                type="button"
                disabled={isConfirmRunning}
                onClick={() => setConfirmDialog(null)}
                className="px-4 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-sm font-semibold text-slate-700 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={isConfirmRunning}
                onClick={runConfirmDialog}
                className={`px-4 py-2 rounded-lg text-white text-sm font-semibold disabled:opacity-60 cursor-pointer ${
                  confirmDialog.variant === 'danger'
                    ? 'bg-rose-700 hover:bg-rose-800'
                    : 'bg-sky-700 hover:bg-sky-800'
                }`}
              >
                {isConfirmRunning ? 'Memproses...' : confirmDialog.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
