import type { ClassName, Question, StudentSubmission } from '../types/exam.ts';

const SHEETS_API_BASE = 'https://sheets.googleapis.com/v4/spreadsheets';

export const CLASS_TABS: ClassName[] = ['X TKJ', 'X PHT', 'X ULP'];
export const RECAP_TAB = 'Rekap Per Kelas';
export const ALL_TAB = 'Semua Peserta';

export function extractSpreadsheetId(input: string): string {
  const trimmed = input.trim();
  const match = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (match) return match[1];
  return trimmed;
}

export function buildHeaderRow(questions: Question[]): string[] {
  const essays = questions.filter((q) => q.type === 'essay');
  const pgs = questions.filter((q) => q.type === 'pg');
  return [
    'Waktu Selesai',
    'Nama Peserta',
    'Email',
    'Kelas',
    'Benar PG',
    'Total PG',
    'Nilai PG (0-100)',
    'Nilai Essay',
    'Nilai Akhir',
    'Status Ujian',
    'Pelanggaran',
    ...essays.map((q) => `Essay No.${q.number}`),
    ...pgs.map((q) => `PG No.${q.number}`),
  ];
}

export function buildSubmissionRow(
  sub: StudentSubmission,
  questions: Question[],
): Array<string | number> {
  const essays = questions.filter((q) => q.type === 'essay');
  const pgs = questions.filter((q) => q.type === 'pg');
  const formattedTime = new Date(sub.submittedAt).toLocaleString('id-ID', {
    dateStyle: 'short',
    timeStyle: 'medium',
  });
  return [
    formattedTime,
    sub.studentName,
    sub.email,
    sub.className,
    sub.pgCorrect,
    sub.pgTotal,
    sub.pgScore,
    sub.essayTotalScore ?? '-',
    sub.finalScore ?? sub.pgScore,
    sub.status,
    sub.violations,
    ...essays.map((q) => sub.answers[q.id] || '-'),
    ...pgs.map((q) => sub.answers[q.id] || '-'),
  ];
}

function buildRecapSheetValues(examTitle: string): Array<Array<string | number>> {
  return [
    [examTitle],
    ['Mata Pelajaran: IPAS | Kelas X | Guru: Resti Maulidya Saleh, S.Pd.,M.Pd'],
    [],
    [
      'Kelas',
      'Jumlah Peserta',
      'Rata-rata Nilai PG',
      'Nilai PG Tertinggi',
      'Nilai PG Terendah',
      'Rata-rata Nilai Akhir',
      'Total Pelanggaran',
    ],
    [
      'X TKJ',
      "=COUNTA('X TKJ'!B2:B)",
      "=IFERROR(ROUND(AVERAGE('X TKJ'!G2:G),2),0)",
      "=IFERROR(MAX('X TKJ'!G2:G),0)",
      "=IFERROR(MIN('X TKJ'!G2:G),0)",
      "=IFERROR(ROUND(AVERAGE('X TKJ'!I2:I),2),0)",
      "=IFERROR(SUM('X TKJ'!K2:K),0)",
    ],
    [
      'X PHT',
      "=COUNTA('X PHT'!B2:B)",
      "=IFERROR(ROUND(AVERAGE('X PHT'!G2:G),2),0)",
      "=IFERROR(MAX('X PHT'!G2:G),0)",
      "=IFERROR(MIN('X PHT'!G2:G),0)",
      "=IFERROR(ROUND(AVERAGE('X PHT'!I2:I),2),0)",
      "=IFERROR(SUM('X PHT'!K2:K),0)",
    ],
    [
      'X ULP',
      "=COUNTA('X ULP'!B2:B)",
      "=IFERROR(ROUND(AVERAGE('X ULP'!G2:G),2),0)",
      "=IFERROR(MAX('X ULP'!G2:G),0)",
      "=IFERROR(MIN('X ULP'!G2:G),0)",
      "=IFERROR(ROUND(AVERAGE('X ULP'!I2:I),2),0)",
      "=IFERROR(SUM('X ULP'!K2:K),0)",
    ],
    [
      'TOTAL SEMUA KELAS',
      '=SUM(B5:B7)',
      "=IFERROR(ROUND(AVERAGE('Semua Peserta'!G2:G),2),0)",
      "=IFERROR(MAX('Semua Peserta'!G2:G),0)",
      "=IFERROR(MIN('Semua Peserta'!G2:G),0)",
      "=IFERROR(ROUND(AVERAGE('Semua Peserta'!I2:I),2),0)",
      '=SUM(G5:G7)',
    ],
  ];
}

async function sheetsFetch(url: string, accessToken: string, init?: RequestInit) {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error?.message || `Google Sheets API error (${res.status})`);
  }
  return data;
}

export async function createExamSpreadsheet(
  accessToken: string,
  examTitle: string,
  questions: Question[],
): Promise<{ spreadsheetId: string; spreadsheetUrl: string; title: string }> {
  const tabTitles = [RECAP_TAB, ...CLASS_TABS, ALL_TAB];
  const created = await sheetsFetch(SHEETS_API_BASE, accessToken, {
    method: 'POST',
    body: JSON.stringify({
      properties: {
        title: `${examTitle} — Rekap Kelas X`,
      },
      sheets: tabTitles.map((title, index) => ({
        properties: {
          sheetId: index + 1,
          title,
          gridProperties: {
            frozenRowCount: title === RECAP_TAB ? 4 : 1,
          },
        },
      })),
    }),
  });

  const spreadsheetId = created.spreadsheetId as string;
  const spreadsheetUrl = created.spreadsheetUrl as string;
  const header = buildHeaderRow(questions);

  // Write recap formulas and headers for all tabs
  await sheetsFetch(`${SHEETS_API_BASE}/${spreadsheetId}/values:batchUpdate`, accessToken, {
    method: 'POST',
    body: JSON.stringify({
      valueInputOption: 'USER_ENTERED',
      data: [
        {
          range: `'${RECAP_TAB}'!A1:G8`,
          values: buildRecapSheetValues(examTitle),
        },
        ...CLASS_TABS.map((cls) => ({
          range: `'${cls}'!A1`,
          values: [header],
        })),
        {
          range: `'${ALL_TAB}'!A1`,
          values: [header],
        },
      ],
    }),
  });

  // Format headers nicely
  await sheetsFetch(`${SHEETS_API_BASE}/${spreadsheetId}:batchUpdate`, accessToken, {
    method: 'POST',
    body: JSON.stringify({
      requests: [
        {
          repeatCell: {
            range: { sheetId: 1, startRowIndex: 3, endRowIndex: 4, startColumnIndex: 0, endColumnIndex: 7 },
            cell: {
              userEnteredFormat: {
                backgroundColor: { red: 0.06, green: 0.09, blue: 0.16 },
                textFormat: { bold: true, foregroundColor: { red: 1, green: 1, blue: 1 } },
              },
            },
            fields: 'userEnteredFormat(backgroundColor,textFormat)',
          },
        },
        ...[2, 3, 4, 5].map((sheetId) => ({
          repeatCell: {
            range: { sheetId, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: header.length },
            cell: {
              userEnteredFormat: {
                backgroundColor: { red: 0.06, green: 0.09, blue: 0.16 },
                textFormat: { bold: true, foregroundColor: { red: 1, green: 1, blue: 1 } },
              },
            },
            fields: 'userEnteredFormat(backgroundColor,textFormat)',
          },
        })),
      ],
    }),
  });

  return {
    spreadsheetId,
    spreadsheetUrl,
    title: created.properties?.title || examTitle,
  };
}

export async function ensureSpreadsheetStructure(
  accessToken: string,
  spreadsheetId: string,
  examTitle: string,
  questions: Question[],
): Promise<{ title: string; spreadsheetUrl: string }> {
  const meta = await sheetsFetch(
    `${SHEETS_API_BASE}/${spreadsheetId}?fields=properties.title,spreadsheetUrl,sheets.properties.title`,
    accessToken,
  );
  const existingTitles = new Set<string>(
    (meta.sheets || []).map((s: { properties?: { title?: string } }) => s.properties?.title || ''),
  );
  const requiredTabs = [RECAP_TAB, ...CLASS_TABS, ALL_TAB];
  const missingTabs = requiredTabs.filter((t) => !existingTitles.has(t));

  if (missingTabs.length > 0) {
    await sheetsFetch(`${SHEETS_API_BASE}/${spreadsheetId}:batchUpdate`, accessToken, {
      method: 'POST',
      body: JSON.stringify({
        requests: missingTabs.map((title) => ({
          addSheet: {
            properties: {
              title,
              gridProperties: { frozenRowCount: title === RECAP_TAB ? 4 : 1 },
            },
          },
        })),
      }),
    });
  }

  const header = buildHeaderRow(questions);
  await sheetsFetch(`${SHEETS_API_BASE}/${spreadsheetId}/values:batchUpdate`, accessToken, {
    method: 'POST',
    body: JSON.stringify({
      valueInputOption: 'USER_ENTERED',
      data: [
        {
          range: `'${RECAP_TAB}'!A1:G8`,
          values: buildRecapSheetValues(examTitle),
        },
        ...CLASS_TABS.map((cls) => ({
          range: `'${cls}'!A1`,
          values: [header],
        })),
        {
          range: `'${ALL_TAB}'!A1`,
          values: [header],
        },
      ],
    }),
  });

  return {
    title: meta.properties?.title || examTitle,
    spreadsheetUrl: meta.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`,
  };
}

export async function appendSubmissionToSpreadsheet(
  accessToken: string,
  spreadsheetId: string,
  submission: StudentSubmission,
  questions: Question[],
): Promise<void> {
  const row = buildSubmissionRow(submission, questions);
  const encodedClassTab = encodeURIComponent(`'${submission.className}'!A:A`);
  const encodedAllTab = encodeURIComponent(`'${ALL_TAB}'!A:A`);

  await Promise.all([
    sheetsFetch(
      `${SHEETS_API_BASE}/${spreadsheetId}/values/${encodedClassTab}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
      accessToken,
      {
        method: 'POST',
        body: JSON.stringify({ values: [row] }),
      },
    ),
    sheetsFetch(
      `${SHEETS_API_BASE}/${spreadsheetId}/values/${encodedAllTab}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
      accessToken,
      {
        method: 'POST',
        body: JSON.stringify({ values: [row] }),
      },
    ),
  ]);
}

export async function syncAllSubmissionsToSpreadsheet(
  accessToken: string,
  spreadsheetId: string,
  examTitle: string,
  submissions: StudentSubmission[],
  questions: Question[],
): Promise<void> {
  await ensureSpreadsheetStructure(accessToken, spreadsheetId, examTitle, questions);

  const header = buildHeaderRow(questions);
  const byClass: Record<ClassName, Array<Array<string | number>>> = {
    'X TKJ': [],
    'X PHT': [],
    'X ULP': [],
  };
  const allRows: Array<Array<string | number>> = [];

  // Sort chronologically (oldest first) for clean spreadsheet order
  const sorted = [...submissions].sort(
    (a, b) => new Date(a.submittedAt).getTime() - new Date(b.submittedAt).getTime(),
  );

  for (const sub of sorted) {
    const row = buildSubmissionRow(sub, questions);
    allRows.push(row);
    if (byClass[sub.className]) {
      byClass[sub.className].push(row);
    }
  }

  // Clear existing data rows in class tabs & all tab before rewriting cleanly
  await sheetsFetch(`${SHEETS_API_BASE}/${spreadsheetId}/values:batchClear`, accessToken, {
    method: 'POST',
    body: JSON.stringify({
      ranges: [
        ...CLASS_TABS.map((cls) => `'${cls}'!A2:AZ5000`),
        `'${ALL_TAB}'!A2:AZ5000`,
      ],
    }),
  });

  await sheetsFetch(`${SHEETS_API_BASE}/${spreadsheetId}/values:batchUpdate`, accessToken, {
    method: 'POST',
    body: JSON.stringify({
      valueInputOption: 'USER_ENTERED',
      data: [
        {
          range: `'${RECAP_TAB}'!A1:G8`,
          values: buildRecapSheetValues(examTitle),
        },
        ...CLASS_TABS.map((cls) => ({
          range: `'${cls}'!A1`,
          values: [header, ...byClass[cls]],
        })),
        {
          range: `'${ALL_TAB}'!A1`,
          values: [header, ...allRows],
        },
      ],
    }),
  });
}
