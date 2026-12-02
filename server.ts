import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { DEFAULT_EXAM_CONFIG } from './src/data/defaultExam.ts';
import type {
  ClassName,
  ExamConfig,
  PublicExamConfig,
  StudentSubmission,
  SubmissionStatus,
} from './src/types/exam.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DATA_DIR = path.resolve(__dirname, 'data');
const CONFIG_PATH = path.join(DATA_DIR, 'exam-config.json');
const SUBMISSIONS_PATH = path.join(DATA_DIR, 'submissions.json');
const UPLOADS_DIR = path.resolve(__dirname, 'public', 'uploads');

function ensureDirs() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(UPLOADS_DIR)) {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  }
}

function readExamConfig(): ExamConfig {
  ensureDirs();
  if (!fs.existsSync(CONFIG_PATH)) {
    fs.writeFileSync(CONFIG_PATH, JSON.stringify(DEFAULT_EXAM_CONFIG, null, 2), 'utf-8');
    return structuredClone(DEFAULT_EXAM_CONFIG);
  }
  try {
    const raw = fs.readFileSync(CONFIG_PATH, 'utf-8');
    const parsed = JSON.parse(raw) as ExamConfig;
    return parsed;
  } catch {
    return structuredClone(DEFAULT_EXAM_CONFIG);
  }
}

function writeExamConfig(config: ExamConfig): ExamConfig {
  ensureDirs();
  const next: ExamConfig = {
    ...config,
    updatedAt: new Date().toISOString(),
  };
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(next, null, 2), 'utf-8');
  return next;
}

function readSubmissions(): StudentSubmission[] {
  ensureDirs();
  if (!fs.existsSync(SUBMISSIONS_PATH)) {
    fs.writeFileSync(SUBMISSIONS_PATH, '[]', 'utf-8');
    return [];
  }
  try {
    const raw = fs.readFileSync(SUBMISSIONS_PATH, 'utf-8');
    const parsed = JSON.parse(raw) as StudentSubmission[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeSubmissions(submissions: StudentSubmission[]) {
  ensureDirs();
  fs.writeFileSync(SUBMISSIONS_PATH, JSON.stringify(submissions, null, 2), 'utf-8');
}

function toPublicExamConfig(config: ExamConfig): PublicExamConfig {
  const { teacherPassword: _tp, ...rest } = config;
  return {
    ...rest,
    questions: config.questions.map(({ correctOptionId: _c, ...q }) => q),
  };
}

function validateTeacher(req: express.Request, config: ExamConfig): boolean {
  const provided = req.header('X-Teacher-Password') || '';
  return provided.trim() === config.teacherPassword;
}

async function createApp() {
  const app = express();
  app.use(express.json({ limit: '15mb' }));

  // Serve public assets (extracted PDF images & teacher uploads)
  app.use('/images', express.static(path.resolve(__dirname, 'public', 'images')));
  app.use('/uploads', express.static(UPLOADS_DIR));

  // Public exam config for students (no answer keys or teacher password exposed)
  app.get('/api/exam', (_req, res) => {
    const config = readExamConfig();
    res.json(toPublicExamConfig(config));
  });

  // Verify student token before starting exam
  app.post('/api/exam/verify-start', (req, res) => {
    const config = readExamConfig();
    const { studentName, email, className, token } = req.body as {
      studentName?: string;
      email?: string;
      className?: ClassName;
      token?: string;
    };

    if (!studentName || !studentName.trim()) {
      res.status(400).json({ ok: false, message: 'Nama peserta wajib diisi.' });
      return;
    }
    if (!email || !email.trim() || !email.includes('@')) {
      res.status(400).json({ ok: false, message: 'Email peserta yang valid wajib diisi.' });
      return;
    }
    if (!className || !config.classes.includes(className)) {
      res.status(400).json({ ok: false, message: 'Silakan pilih kelas (X TKJ, X PHT, atau X ULP).' });
      return;
    }
    if (!token || token.trim() !== config.studentToken) {
      res.status(401).json({ ok: false, message: 'Password token salah. Periksa kembali token ujian Anda.' });
      return;
    }

    res.json({ ok: true, exam: toPublicExamConfig(config) });
  });

  // Verify teacher password to unlock a locked student exam
  app.post('/api/exam/verify-unlock', (req, res) => {
    const config = readExamConfig();
    const { password } = req.body as { password?: string };
    if (password && password.trim() === config.teacherPassword) {
      res.json({ ok: true });
      return;
    }
    res.status(401).json({ ok: false, message: 'Password guru salah.' });
  });

  // Submit student exam answers -> grades PG automatically on server
  app.post('/api/submissions', async (req, res) => {
    const config = readExamConfig();
    const body = req.body as {
      sessionId?: string;
      studentName?: string;
      email?: string;
      className?: ClassName;
      startedAt?: string;
      durationUsedSeconds?: number;
      status?: SubmissionStatus;
      violations?: number;
      answers?: Record<string, string>;
      flaggedQuestionIds?: string[];
    };

    if (!body.studentName || !body.className) {
      res.status(400).json({ ok: false, message: 'Data peserta tidak lengkap.' });
      return;
    }

    const answers = body.answers || {};
    const pgQuestions = config.questions.filter((q) => q.type === 'pg');
    let pgCorrect = 0;
    for (const q of pgQuestions) {
      if (q.correctOptionId && answers[q.id] === q.correctOptionId) {
        pgCorrect += 1;
      }
    }
    const pgTotal = pgQuestions.length;
    const pgScore = pgTotal > 0 ? Math.round((pgCorrect / pgTotal) * 100) : 0;

    const submission: StudentSubmission = {
      id: `sub_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      sessionId: body.sessionId || `sess_${Date.now()}`,
      studentName: body.studentName.trim(),
      email: (body.email || '').trim(),
      className: body.className,
      startedAt: body.startedAt || new Date().toISOString(),
      submittedAt: new Date().toISOString(),
      durationUsedSeconds: Math.max(0, Number(body.durationUsedSeconds || 0)),
      status: body.status || 'Selesai',
      violations: Math.max(0, Number(body.violations || 0)),
      answers,
      flaggedQuestionIds: Array.isArray(body.flaggedQuestionIds) ? body.flaggedQuestionIds : [],
      pgCorrect,
      pgTotal,
      pgScore,
      essayScores: {},
      finalScore: pgScore,
      sheetsSynced: false,
    };

    // Optional server-side Apps Script bridge if configured by teacher
    if (config.sheetsConfig?.appsScriptUrl && config.sheetsConfig.appsScriptUrl.startsWith('https://')) {
      try {
        const essayQuestions = config.questions.filter((q) => q.type === 'essay');
        const payload = {
          submission,
          essayQuestions: essayQuestions.map((q) => ({ id: q.id, number: q.number, prompt: q.prompt })),
          pgQuestions: pgQuestions.map((q) => ({
            id: q.id,
            number: q.number,
            correctOptionId: q.correctOptionId,
          })),
        };
        const hookRes = await fetch(config.sheetsConfig.appsScriptUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        if (hookRes.ok) {
          submission.sheetsSynced = true;
          submission.syncedAt = new Date().toISOString();
        }
      } catch (err) {
        submission.sheetsSyncError = err instanceof Error ? err.message : 'Apps Script webhook error';
      }
    }

    const existing = readSubmissions();
    // Avoid duplicate submission if same sessionId already submitted
    const filtered = existing.filter((s) => s.sessionId !== submission.sessionId);
    filtered.unshift(submission);
    writeSubmissions(filtered);

    res.json({ ok: true, submission });
  });

  // Teacher login & fetch full exam + submissions
  app.post('/api/teacher/login', (req, res) => {
    const config = readExamConfig();
    const { password } = req.body as { password?: string };
    if (!password || password.trim() !== config.teacherPassword) {
      res.status(401).json({ ok: false, message: 'Password guru tidak valid.' });
      return;
    }
    const submissions = readSubmissions();
    res.json({ ok: true, config, submissions });
  });

  // Fetch teacher data (requires header X-Teacher-Password)
  app.get('/api/teacher/data', (req, res) => {
    const config = readExamConfig();
    if (!validateTeacher(req, config)) {
      res.status(401).json({ ok: false, message: 'Unauthorized' });
      return;
    }
    const submissions = readSubmissions();
    res.json({ ok: true, config, submissions });
  });

  // Update exam config & questions
  app.put('/api/teacher/exam', (req, res) => {
    const current = readExamConfig();
    if (!validateTeacher(req, current)) {
      res.status(401).json({ ok: false, message: 'Unauthorized' });
      return;
    }
    const incoming = req.body as Partial<ExamConfig>;
    const merged: ExamConfig = {
      ...current,
      ...incoming,
      id: current.id,
      classes: current.classes,
      teacherPassword:
        incoming.teacherPassword && incoming.teacherPassword.trim().length >= 4
          ? incoming.teacherPassword.trim()
          : current.teacherPassword,
      sheetsConfig: {
        ...current.sheetsConfig,
        ...(incoming.sheetsConfig || {}),
      },
      questions: Array.isArray(incoming.questions)
        ? incoming.questions.map((q, idx) => ({
            ...q,
            number: Number(q.number) || idx + 2,
          }))
        : current.questions,
    };
    const saved = writeExamConfig(merged);
    res.json({ ok: true, config: saved });
  });

  // Reset questions back to default PDF questions
  app.post('/api/teacher/reset-questions', (req, res) => {
    const current = readExamConfig();
    if (!validateTeacher(req, current)) {
      res.status(401).json({ ok: false, message: 'Unauthorized' });
      return;
    }
    const saved = writeExamConfig({
      ...current,
      questions: structuredClone(DEFAULT_EXAM_CONFIG.questions),
    });
    res.json({ ok: true, config: saved });
  });

  // Upload image (for question or option)
  app.post('/api/teacher/upload', (req, res) => {
    const current = readExamConfig();
    if (!validateTeacher(req, current)) {
      res.status(401).json({ ok: false, message: 'Unauthorized' });
      return;
    }
    const { filename, dataUrl } = req.body as { filename?: string; dataUrl?: string };
    if (!dataUrl || !dataUrl.startsWith('data:image/')) {
      res.status(400).json({ ok: false, message: 'Format gambar tidak valid.' });
      return;
    }
    const match = dataUrl.match(/^data:image\/([a-zA-Z0-9+]+);base64,(.+)$/);
    if (!match) {
      res.status(400).json({ ok: false, message: 'Data gambar base64 tidak valid.' });
      return;
    }
    const extRaw = match[1].toLowerCase();
    const ext = extRaw === 'jpeg' ? 'jpg' : extRaw.replace(/[^a-z0-9]/g, '') || 'png';
    const baseName = (filename || 'gambar')
      .replace(/\.[^/.]+$/, '')
      .replace(/[^a-zA-Z0-9_-]/g, '_')
      .slice(0, 40);
    const outName = `${Date.now()}_${baseName}.${ext}`;
    ensureDirs();
    fs.writeFileSync(path.join(UPLOADS_DIR, outName), Buffer.from(match[2], 'base64'));
    res.json({ ok: true, url: `/uploads/${outName}` });
  });

  // Update submission (e.g. mark sheetsSynced or update essay grades)
  app.patch('/api/teacher/submissions/:id', (req, res) => {
    const current = readExamConfig();
    if (!validateTeacher(req, current)) {
      res.status(401).json({ ok: false, message: 'Unauthorized' });
      return;
    }
    const { id } = req.params;
    const body = req.body as Partial<StudentSubmission>;
    const submissions = readSubmissions();
    const idx = submissions.findIndex((s) => s.id === id);
    if (idx === -1) {
      res.status(404).json({ ok: false, message: 'Data peserta tidak ditemukan.' });
      return;
    }

    const updated: StudentSubmission = {
      ...submissions[idx],
      ...body,
      id: submissions[idx].id,
    };
    submissions[idx] = updated;
    writeSubmissions(submissions);
    res.json({ ok: true, submission: updated });
  });

  // Mark submission synced from client after student immediate sync (by sessionId)
  app.post('/api/submissions/:id/mark-synced', (req, res) => {
    const { id } = req.params;
    const { sheetsSynced, sheetsSyncError } = req.body as {
      sheetsSynced?: boolean;
      sheetsSyncError?: string;
    };
    const submissions = readSubmissions();
    const idx = submissions.findIndex((s) => s.id === id);
    if (idx === -1) {
      res.status(404).json({ ok: false });
      return;
    }
    submissions[idx] = {
      ...submissions[idx],
      sheetsSynced: Boolean(sheetsSynced),
      sheetsSyncError: sheetsSyncError || undefined,
      syncedAt: sheetsSynced ? new Date().toISOString() : submissions[idx].syncedAt,
    };
    writeSubmissions(submissions);
    res.json({ ok: true, submission: submissions[idx] });
  });

  // Delete a submission
  app.delete('/api/teacher/submissions/:id', (req, res) => {
    const current = readExamConfig();
    if (!validateTeacher(req, current)) {
      res.status(401).json({ ok: false, message: 'Unauthorized' });
      return;
    }
    const { id } = req.params;
    const submissions = readSubmissions().filter((s) => s.id !== id);
    writeSubmissions(submissions);
    res.json({ ok: true });
  });

  // Vite middleware in dev, static dist in production
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const port = Number(process.env.PORT || 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`Server running on http://0.0.0.0:${port}`);
  });
}

createApp();
