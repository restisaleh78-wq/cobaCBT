import React, { useState } from 'react';
import {
  BookOpen,
  Clock,
  Eye,
  EyeOff,
  Lock,
  ShieldAlert,
  UserCheck,
  ArrowRight,
  X,
} from 'lucide-react';
import type { ClassName, PublicExamConfig } from '../types/exam.ts';

interface WelcomeScreenProps {
  exam: PublicExamConfig;
  onStartExam: (student: {
    studentName: string;
    email: string;
    className: ClassName;
    token: string;
  }) => Promise<void>;
  onOpenTeacherPanel: (password: string) => Promise<void>;
}

export const WelcomeScreen: React.FC<WelcomeScreenProps> = ({
  exam,
  onStartExam,
  onOpenTeacherPanel,
}) => {
  const [studentName, setStudentName] = useState('');
  const [email, setEmail] = useState('');
  const [className, setClassName] = useState<ClassName>('X TKJ');
  const [token, setToken] = useState('');
  const [showToken, setShowToken] = useState(false);
  const [formError, setFormError] = useState('');
  const [isStarting, setIsStarting] = useState(false);

  const [showTeacherModal, setShowTeacherModal] = useState(false);
  const [teacherPass, setTeacherPass] = useState('');
  const [showTeacherPass, setShowTeacherPass] = useState(false);
  const [teacherError, setTeacherError] = useState('');
  const [isVerifyingTeacher, setIsVerifyingTeacher] = useState(false);

  const essayCount = exam.questions.filter((q) => q.type === 'essay').length;
  const pgCount = exam.questions.filter((q) => q.type === 'pg').length;

  const handleSubmitStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    if (!studentName.trim()) {
      setFormError('Silakan masukkan nama lengkap peserta.');
      return;
    }
    if (!email.trim() || !email.includes('@')) {
      setFormError('Silakan masukkan alamat email yang valid.');
      return;
    }
    if (!token.trim()) {
      setFormError('Silakan masukkan password token ujian.');
      return;
    }

    setIsStarting(true);
    try {
      await onStartExam({
        studentName: studentName.trim(),
        email: email.trim(),
        className,
        token: token.trim(),
      });
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Gagal memulai ujian.');
    } finally {
      setIsStarting(false);
    }
  };

  const handleSubmitTeacher = async (e: React.FormEvent) => {
    e.preventDefault();
    setTeacherError('');
    if (!teacherPass.trim()) {
      setTeacherError('Masukkan password guru.');
      return;
    }
    setIsVerifyingTeacher(true);
    try {
      await onOpenTeacherPanel(teacherPass.trim());
      setShowTeacherModal(false);
      setTeacherPass('');
    } catch (err) {
      setTeacherError(err instanceof Error ? err.message : 'Password guru salah.');
    } finally {
      setIsVerifyingTeacher(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Three-Zone Top Bar Contract */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="#top"
            className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            Ujian Sumatif IPAS
          </a>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
            <a
              href="#identitas"
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              Identitas Ujian
            </a>
            <a
              href="#petunjuk"
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              Petunjuk TKA
            </a>
            <a
              href="#tata-tertib"
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              Tata Tertib
            </a>
          </nav>

          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={() => {
                setTeacherError('');
                setShowTeacherModal(true);
              }}
              className="px-4 py-2 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Panel Guru
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main id="top" className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-8 sm:py-12">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
          {/* Left Column: Front Menu Info & Exam Specifications */}
          <section
            id="identitas"
            className="lg:col-span-6 flex flex-col justify-between bg-white border border-slate-200 rounded-xl p-6 sm:p-8"
          >
            <div>
              <div className="flex items-center gap-2 text-xs font-medium text-sky-700 mb-3">
                <span>Sumatif Akhir Semester Ganjil</span>
                <span aria-hidden="true">·</span>
                <span>Model TKA</span>
                <span aria-hidden="true">·</span>
                <span>Tanpa Layar Penuh</span>
              </div>

              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 leading-tight mb-6 text-balance">
                {exam.title}
              </h1>

              {/* Required Teacher & Subject Details on Front Menu */}
              <div className="border-t border-b border-slate-200 py-5 space-y-3.5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                  <span className="text-sm text-slate-500">Nama guru</span>
                  <span className="text-sm sm:text-base font-semibold text-slate-900">
                    {exam.teacherName}
                  </span>
                </div>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                  <span className="text-sm text-slate-500">Mata Pelajaran</span>
                  <span className="text-sm sm:text-base font-semibold text-slate-900">
                    {exam.subject}
                  </span>
                </div>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                  <span className="text-sm text-slate-500">Soal ujian</span>
                  <span className="text-sm sm:text-base font-semibold text-slate-900">
                    {exam.examLevel}
                  </span>
                </div>
              </div>

              {/* Clean Exam Specifications */}
              <div className="grid grid-cols-2 gap-4 mt-6">
                <div className="p-4 bg-slate-50 border border-slate-200/80 rounded-lg">
                  <div className="flex items-center gap-2 text-xs text-slate-500 mb-1">
                    <Clock className="w-3.5 h-3.5 text-sky-700" />
                    <span>Durasi Ujian</span>
                  </div>
                  <p className="text-lg font-bold text-slate-900 tabular-nums">
                    {exam.durationMinutes} Menit
                  </p>
                </div>

                <div className="p-4 bg-slate-50 border border-slate-200/80 rounded-lg">
                  <div className="flex items-center gap-2 text-xs text-slate-500 mb-1">
                    <BookOpen className="w-3.5 h-3.5 text-sky-700" />
                    <span>Jumlah Soal</span>
                  </div>
                  <p className="text-lg font-bold text-slate-900 tabular-nums">
                    {exam.questions.length} Butir
                  </p>
                  <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                    {essayCount} Essay · {pgCount} Pilihan Ganda
                  </p>
                </div>
              </div>
            </div>

            <div className="mt-6 pt-5 border-t border-slate-100 flex items-start gap-3">
              <ShieldAlert className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
              <div className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                <span className="font-semibold text-slate-900">Pengamanan Aktif:</span> Peserta
                dilarang berpindah tab, menutup browser, atau membuka aplikasi lain selama ujian
                berlangsung. Pelanggaran akan mengunci halaman secara otomatis hingga dibuka oleh
                guru.
              </div>
            </div>
          </section>

          {/* Right Column: Student Login Form */}
          <section className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 sm:p-8 flex flex-col justify-between">
            <div>
              <div className="flex items-center gap-2.5 mb-2">
                <UserCheck className="w-5 h-5 text-sky-700" />
                <h2 className="text-xl font-bold text-slate-900">Identitas Peserta Ujian</h2>
              </div>
              <p className="text-sm text-slate-600 mb-6">
                Lengkapi data diri, pilih kelas Anda, dan masukkan token ujian untuk memulai
                pengerjaan soal.
              </p>

              <form onSubmit={handleSubmitStudent} className="space-y-4">
                <div>
                  <label
                    htmlFor="studentName"
                    className="block text-sm font-semibold text-slate-800 mb-1.5"
                  >
                    Nama Peserta <span className="text-rose-600">*</span>
                  </label>
                  <input
                    id="studentName"
                    type="text"
                    required
                    value={studentName}
                    onChange={(e) => setStudentName(e.target.value)}
                    placeholder="Contoh: Siti Rahmawati"
                    className="w-full h-11 px-3.5 rounded-lg border border-slate-300 bg-white text-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-sky-600 focus:border-sky-600"
                  />
                </div>

                <div>
                  <label
                    htmlFor="studentEmail"
                    className="block text-sm font-semibold text-slate-800 mb-1.5"
                  >
                    Email (Soal No. 1) <span className="text-rose-600">*</span>
                  </label>
                  <input
                    id="studentEmail"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="contoh@smk.belajar.id"
                    className="w-full h-11 px-3.5 rounded-lg border border-slate-300 bg-white text-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-sky-600 focus:border-sky-600"
                  />
                </div>

                <div>
                  <span className="block text-sm font-semibold text-slate-800 mb-1.5">
                    Kelas <span className="text-rose-600">*</span>
                  </span>
                  <div className="grid grid-cols-3 gap-2.5">
                    {exam.classes.map((cls) => {
                      const active = className === cls;
                      return (
                        <button
                          key={cls}
                          type="button"
                          onClick={() => setClassName(cls)}
                          className={`h-11 rounded-lg text-sm font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                            active
                              ? 'bg-sky-700 text-white border-sky-700'
                              : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          {cls}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="examToken"
                    className="block text-sm font-semibold text-slate-800 mb-1.5"
                  >
                    Password Token <span className="text-rose-600">*</span>
                  </label>
                  <div className="relative">
                    <input
                      id="examToken"
                      type={showToken ? 'text' : 'password'}
                      required
                      value={token}
                      onChange={(e) => setToken(e.target.value)}
                      placeholder="Masukkan token ujian"
                      className="w-full h-11 pl-3.5 pr-11 rounded-lg border border-slate-300 bg-white text-slate-900 text-sm font-mono-tabular focus:outline-none focus:ring-2 focus:ring-sky-600 focus:border-sky-600"
                    />
                    <button
                      type="button"
                      onClick={() => setShowToken((v) => !v)}
                      aria-label={showToken ? 'Sembunyikan token' : 'Tampilkan token'}
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-slate-500 hover:text-slate-800 cursor-pointer"
                    >
                      {showToken ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {formError && (
                  <div
                    role="alert"
                    className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-sm text-rose-800 font-medium"
                  >
                    {formError}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={isStarting}
                  className="w-full h-12 mt-2 bg-sky-700 hover:bg-sky-800 disabled:opacity-60 text-white font-semibold rounded-lg text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <span>{isStarting ? 'Memverifikasi Token...' : 'Mulai Ujian Sekarang'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </form>
            </div>

            <p className="text-xs text-slate-500 mt-5 text-center">
              Kompatibel dengan HP dan Komputer tanpa mode layar penuh. Pastikan baterai dan koneksi
              internet stabil.
            </p>
          </section>
        </div>

        {/* Petunjuk & Tata Tertib */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-8 mt-8">
          <section
            id="petunjuk"
            className="bg-white border border-slate-200 rounded-xl p-6"
          >
            <h3 className="text-base font-bold text-slate-900 mb-3">
              01. Petunjuk Pengerjaan Model TKA
            </h3>
            <ul className="space-y-2 text-sm text-slate-600 leading-relaxed list-disc pl-5">
              <li>
                Soal terdiri dari {essayCount} butir Essay dan {pgCount} butir Pilihan Ganda yang
                dapat diakses melalui panel navigasi Daftar Soal.
              </li>
              <li>
                Gunakan tombol <strong className="text-slate-800">Ragu-ragu</strong> apabila Anda
                ingin menandai soal untuk ditinjau kembali sebelum menekan tombol Selesai.
              </li>
              <li>
                Penghitung waktu berjalan mundur selama {exam.durationMinutes} menit secara real-time.
                Apabila waktu habis, jawaban otomatis dikirim.
              </li>
              <li>
                Setelah menekan tombol <strong className="text-slate-800">Selesai Ujian</strong>,
                skor Pilihan Ganda langsung tampil dan tersimpan ke rekap Google Sheets kelas Anda.
              </li>
            </ul>
          </section>

          <section
            id="tata-tertib"
            className="bg-white border border-slate-200 rounded-xl p-6"
          >
            <h3 className="text-base font-bold text-slate-900 mb-3">
              02. Tata Tertib Pengamanan Aplikasi
            </h3>
            <ul className="space-y-2 text-sm text-slate-600 leading-relaxed list-disc pl-5">
              <li>
                Peserta tidak diperkenankan menutup browser, membuka tab baru, atau berpindah ke
                aplikasi lain selama ujian berlangsung.
              </li>
              <li>
                Jika peserta meninggalkan halaman ujian atau berpindah aplikasi, layar ujian akan{' '}
                <strong className="text-slate-800">otomatis terkunci</strong> dan progres tidak dapat
                dilanjutkan.
              </li>
              <li>
                Pembukaan kunci hanya dapat dilakukan oleh guru pengawas dengan memasukkan password
                khusus guru.
              </li>
              <li>
                Aplikasi dapat dikerjakan di ponsel maupun komputer tanpa memaksa layar penuh, namun
                tetap memantau perpindahan jendela aktif.
              </li>
            </ul>
          </section>
        </div>
      </main>

      <footer className="border-t border-slate-200 bg-white py-5">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500">
          <span>
            {exam.title} · {exam.subject} {exam.examLevel}
          </span>
          <span>Guru Pengampu: {exam.teacherName}</span>
        </div>
      </footer>

      {/* Teacher Password Modal */}
      {showTeacherModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 shadow-lg">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <Lock className="w-5 h-5 text-slate-800" />
                <h3 className="text-lg font-bold text-slate-900">Masuk Panel Guru</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowTeacherModal(false)}
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg cursor-pointer"
                aria-label="Tutup modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-sm text-slate-600 mb-4">
              Masukkan password guru untuk mengelola soal, gambar, koneksi Google Sheets, dan rekap
              nilai per kelas.
            </p>

            <form onSubmit={handleSubmitTeacher} className="space-y-4">
              <div>
                <label
                  htmlFor="teacherPassInput"
                  className="block text-sm font-semibold text-slate-800 mb-1.5"
                >
                  Password Guru
                </label>
                <div className="relative">
                  <input
                    id="teacherPassInput"
                    type={showTeacherPass ? 'text' : 'password'}
                    autoFocus
                    value={teacherPass}
                    onChange={(e) => setTeacherPass(e.target.value)}
                    placeholder="Masukkan password guru"
                    className="w-full h-11 pl-3.5 pr-11 rounded-lg border border-slate-300 text-sm font-mono-tabular focus:outline-none focus:ring-2 focus:ring-slate-900"
                  />
                  <button
                    type="button"
                    onClick={() => setShowTeacherPass((v) => !v)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-slate-500 hover:text-slate-900 cursor-pointer"
                  >
                    {showTeacherPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {teacherError && (
                <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-sm text-rose-800">
                  {teacherError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setShowTeacherModal(false)}
                  className="px-4 py-2 text-sm font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isVerifyingTeacher}
                  className="px-4 py-2 text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-60 rounded-lg cursor-pointer"
                >
                  {isVerifyingTeacher ? 'Memeriksa...' : 'Buka Panel Guru'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
