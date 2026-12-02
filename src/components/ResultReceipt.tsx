import React from 'react';
import { CheckCircle2, Cloud, CloudOff, Home } from 'lucide-react';
import type { PublicExamConfig, StudentSubmission } from '../types/exam.ts';

interface ResultReceiptProps {
  exam: PublicExamConfig;
  submission: StudentSubmission;
  onBackToHome: () => void;
}

function formatDuration(secs: number): string {
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return `${m} menit ${s} detik`;
}

export const ResultReceipt: React.FC<ResultReceiptProps> = ({
  exam,
  submission,
  onBackToHome,
}) => {
  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4 sm:p-6">
      <div className="max-w-xl w-full bg-white border border-slate-200 rounded-xl p-6 sm:p-8 shadow-xs">
        <div className="flex items-center gap-3 mb-5">
          <div className="w-11 h-11 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
            <CheckCircle2 className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900">Ujian Telah Diselesaikan</h1>
            <p className="text-sm text-slate-600">
              {exam.title} · {exam.subject} {exam.examLevel}
            </p>
          </div>
        </div>

        {/* Score Showcase */}
        <div className="bg-slate-900 text-white rounded-xl p-6 mb-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-slate-300 mb-1">
              Nilai Pilihan Ganda Otomatis
            </p>
            <p className="text-4xl font-extrabold font-mono-tabular tracking-tight">
              {submission.pgScore}
              <span className="text-lg font-medium text-slate-400"> / 100</span>
            </p>
          </div>
          <div className="sm:text-right border-t sm:border-t-0 pt-3 sm:pt-0 border-slate-700">
            <p className="text-xs text-slate-300">Jawaban PG Benar</p>
            <p className="text-xl font-bold font-mono-tabular">
              {submission.pgCorrect} / {submission.pgTotal} Soal
            </p>
            <p className="text-xs text-slate-400 mt-0.5">
              Jawaban Essay tersimpan untuk dikoreksi guru
            </p>
          </div>
        </div>

        {/* Student Details */}
        <div className="border border-slate-200 rounded-lg divide-y divide-slate-200 text-sm mb-5">
          <div className="px-4 py-3 flex justify-between gap-2">
            <span className="text-slate-500">Nama Peserta</span>
            <span className="font-semibold text-slate-900">{submission.studentName}</span>
          </div>
          <div className="px-4 py-3 flex justify-between gap-2">
            <span className="text-slate-500">Email</span>
            <span className="font-medium text-slate-900 truncate">{submission.email}</span>
          </div>
          <div className="px-4 py-3 flex justify-between gap-2">
            <span className="text-slate-500">Kelas</span>
            <span className="font-semibold text-slate-900">{submission.className}</span>
          </div>
          <div className="px-4 py-3 flex justify-between gap-2">
            <span className="text-slate-500">Status Penyelesaian</span>
            <span className="font-semibold text-slate-900">{submission.status}</span>
          </div>
          <div className="px-4 py-3 flex justify-between gap-2">
            <span className="text-slate-500">Waktu Digunakan</span>
            <span className="font-medium text-slate-900 tabular-nums">
              {formatDuration(submission.durationUsedSeconds)}
            </span>
          </div>
          <div className="px-4 py-3 flex justify-between gap-2">
            <span className="text-slate-500">Catatan Pengamanan</span>
            <span className="font-medium text-slate-900 tabular-nums">
              {submission.violations === 0
                ? 'Tertib (0 pelanggaran)'
                : `${submission.violations} kali terkunci`}
            </span>
          </div>
        </div>

        {/* Google Sheets Sync Status */}
        <div
          className={`p-3.5 rounded-lg border text-sm flex items-start gap-2.5 mb-6 ${
            submission.sheetsSynced
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-sky-50 border-sky-200 text-sky-900'
          }`}
        >
          {submission.sheetsSynced ? (
            <Cloud className="w-4 h-4 shrink-0 mt-0.5 text-emerald-700" />
          ) : (
            <CloudOff className="w-4 h-4 shrink-0 mt-0.5 text-sky-700" />
          )}
          <div>
            {submission.sheetsSynced ? (
              <span>
                Skor dan seluruh jawaban telah tersimpan otomatis ke Google Sheets pada sheet kelas{' '}
                <strong>{submission.className}</strong>.
              </span>
            ) : (
              <span>
                Skor dan jawaban telah tersimpan di server ujian untuk kelas{' '}
                <strong>{submission.className}</strong> dan siap disinkronkan ke Google Sheets
                melalui Panel Guru.
              </span>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={onBackToHome}
          className="w-full h-11 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer"
        >
          <Home className="w-4 h-4" />
          <span>Kembali ke Menu Depan</span>
        </button>
      </div>
    </div>
  );
};
