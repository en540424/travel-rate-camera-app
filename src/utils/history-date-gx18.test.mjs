/**
 * GX-18 G4「記録の日時の関数を1つに」の検証（`node --test src/utils/history-date-gx18.test.mjs`）。
 * 設計書 `design/gx18-locale-formats-design-2026-12.md` §4-7（表）・§6-4（HEAD との比較）。
 *
 * 合格の線：置き換える前の式（画面5か所の書き写し・`rowToDateKey`。**HEAD `b837fb8` のコードを下の
 * `REFERENCE_SOURCE` に写した物**）と、新しい関数の出力を、複数のタイムゾーンの子プロセス（`TZ`）で
 * 全部比べて、違いが 0 であること。
 *
 * 子プロセスで比べる物（`entry_date` の形も含む。設計書 冒頭の追記の2）：
 *   (1) 記録の日付キー：旧 `rowToDateKey` ＝ 新 `recordDateKey`
 *   (2) 記録の時刻：旧（`new Date(iso)` の `getHours()`・`getMinutes()` を2桁にした文字）＝ 新 `recordClock`
 *   (3) 履歴のカード・記録の詳細の日付の文（今日・昨日・月日）：旧 `formatCardDate`／`formatSavedAt` の分岐 ＝
 *       新（`recordClock`・`recordDateKey`・`relativeDay`・`monthDayOfKey` を画面と同じに組んだ物）
 *   (4) 旅行の記録一覧の月日：旧 `formatRecordDate` ＝ 新（日付キーを `split('-').map(Number)`）
 *   (5) ホームの「今日」の件数の判定：旧 `todayCount` の式 ＝ 新 `isSameDateKey(recordDateKey, 今日のキー)`
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';

import {
  deviceOffsetMinutesAt,
  isoToLocalDateKey,
  isSameDateKey,
  localPartsOf,
  monthDayOfKey,
  parseStoredUtc,
  recordClock,
  recordDateKey,
  relativeDay,
  rowToDateKey,
} from './history-date-core.ts';

// ─── §4-7 の表（時差の関数を固定の表で作る）──────────────────────────────

const fixed = (minutes) => () => minutes;
const TOKYO = fixed(540);
const HONOLULU = fixed(-600);
const KIRITIMATI = fixed(840);
const PAGO_PAGO = fixed(-660);
/** ベルリン：2026-03-29 01:00 UTC から +120、2026-10-25 01:00 UTC から +60 */
const BERLIN = (ms) =>
  ms >= Date.parse('2026-03-29T01:00:00Z') && ms < Date.parse('2026-10-25T01:00:00Z') ? 120 : 60;

const utc = (s) => parseStoredUtc(s);
const parts = (s, off) => {
  const p = localPartsOf(utc(s), off);
  return `${p.dateKey} ${String(p.hours).padStart(2, '0')}:${String(p.minutes).padStart(2, '0')}`;
};

test('§4-7 の表：localPartsOf・recordDateKey（時差の関数は固定の表）', () => {
  const rows = [
    ['2026-06-12 14:59:59', TOKYO, '2026-06-12 23:59', '2026-06-12'],
    ['2026-06-12 15:00:00', TOKYO, '2026-06-13 00:00', '2026-06-13'],
    ['2026-06-13 06:00:00', HONOLULU, '2026-06-12 20:00', '2026-06-12'],
    ['2026-06-13 06:00:00', TOKYO, '2026-06-13 15:00', '2026-06-13'],
    ['2026-03-29 00:59:00', BERLIN, '2026-03-29 01:59', '2026-03-29'],
    ['2026-03-29 01:00:00', BERLIN, '2026-03-29 03:00', '2026-03-29'],
    ['2026-10-25 00:30:00', BERLIN, '2026-10-25 02:30', '2026-10-25'],
    ['2026-10-25 01:30:00', BERLIN, '2026-10-25 02:30', '2026-10-25'],
    ['2026-01-31 15:00:00', TOKYO, '2026-02-01 00:00', '2026-02-01'],
    ['2026-12-31 15:00:00', TOKYO, '2027-01-01 00:00', '2027-01-01'],
    ['2028-02-29 10:00:00', HONOLULU, '2028-02-29 00:00', '2028-02-29'],
    ['2026-06-12 10:00:00', KIRITIMATI, '2026-06-13 00:00', '2026-06-13'],
    ['2026-06-12 10:00:00', PAGO_PAGO, '2026-06-11 23:00', '2026-06-11'],
  ];
  for (const [createdAt, off, expectedParts, expectedKey] of rows) {
    equal(parts(createdAt, off), expectedParts, `${createdAt}`);
    equal(recordDateKey({ entry_date: null, created_at: createdAt }, off), expectedKey, `${createdAt}`);
  }
});

test('§4-7 の表：entry_date があればそれが日付キー（時刻は created_at から）・不正な created_at', () => {
  const row = { entry_date: '2026-06-01', created_at: '2026-06-12 14:59:59' };
  equal(recordDateKey(row, TOKYO), '2026-06-01');
  equal(recordDateKey(row, HONOLULU), '2026-06-01');
  deepEqual(recordClock(row, TOKYO), { hours: 23, minutes: 59 });
  deepEqual(recordClock(row, HONOLULU), { hours: 4, minutes: 59 });
  // 空文字は「無し」扱い
  equal(recordDateKey({ entry_date: '', created_at: '2026-06-12 15:00:00' }, TOKYO), '2026-06-13');
  // `abc` は NaN（今の `toDateKey(new Date('abcZ'))` と同じ `NaN-NaN-NaN`）
  const bad = { entry_date: null, created_at: 'abc' };
  equal(recordDateKey(bad, TOKYO), 'NaN-NaN-NaN');
  const c = recordClock(bad, TOKYO);
  ok(Number.isNaN(c.hours) && Number.isNaN(c.minutes));
  ok(Number.isNaN(parseStoredUtc('abc')));
});

test('parseStoredUtc：UTC の「YYYY-MM-DD HH:MM:SS」（Z なし）と ISO を同じ時刻に読む（DB の解釈を変えない）', () => {
  equal(parseStoredUtc('2026-06-12 14:59:59'), Date.UTC(2026, 5, 12, 14, 59, 59));
  equal(parseStoredUtc('2026-06-12T14:59:59.000Z'), Date.UTC(2026, 5, 12, 14, 59, 59));
  equal(parseStoredUtc('2026-06-12T14:59:59+09:00'), Date.UTC(2026, 5, 12, 5, 59, 59));
});

test('relativeDay：今日の 0:00・23:59（同じキー）・昨日・一昨日・明日（未来の entry_date）・月末と年末をまたぐ昨日', () => {
  equal(relativeDay('2026-06-12', '2026-06-12'), 'today');
  equal(relativeDay('2026-06-12', '2026-06-11'), 'yesterday');
  equal(relativeDay('2026-06-12', '2026-06-10'), 'other');
  equal(relativeDay('2026-06-12', '2026-06-13'), 'other');
  equal(relativeDay('2026-07-01', '2026-06-30'), 'yesterday');
  equal(relativeDay('2027-01-01', '2026-12-31'), 'yesterday');
  equal(relativeDay('2028-03-01', '2028-02-29'), 'yesterday');
  equal(relativeDay('2026-06-12', 'NaN-NaN-NaN'), 'other');
  // 夏時間の切り替えの日をまたぐ昨日（暦の日数なので 23 時間・25 時間の日に影響されない）
  equal(relativeDay('2026-03-29', '2026-03-28'), 'yesterday');
  equal(relativeDay('2026-10-25', '2026-10-24'), 'yesterday');
});

test('monthDayOfKey・isSameDateKey：今の読み方（Date で正規化する月日・parseInt の数で比べる日）', () => {
  deepEqual(monthDayOfKey('2026-06-12'), { month: 6, day: 12 });
  deepEqual(monthDayOfKey('2026-6-5'), { month: 6, day: 5 });
  deepEqual(monthDayOfKey('2026-02-31'), { month: 3, day: 3 }); // 今の `new Date(y, m - 1, d)` と同じ
  ok(Number.isNaN(monthDayOfKey('NaN-NaN-NaN').month));
  equal(isSameDateKey('2026-06-05', '2026-06-05'), true);
  equal(isSameDateKey('2026-6-5', '2026-06-05'), true);
  equal(isSameDateKey('2026-06-05T00:00:00.000Z', '2026-06-05'), true);
  equal(isSameDateKey('2026-06-04', '2026-06-05'), false);
  equal(isSameDateKey('2026-06', '2026-06-05'), false);
  equal(isSameDateKey('NaN-NaN-NaN', 'NaN-NaN-NaN'), false);
});

test('rowToDateKey は recordDateKey(row, deviceOffsetMinutesAt) を返す（関数名・場所は残す）', () => {
  for (const created_at of ['2026-09-18 23:30:00', '2026-01-01 00:00:00', '2026-12-31T23:59:59.000Z', 'abc']) {
    for (const entry_date of [null, '', '2026-02-03']) {
      const row = { entry_date, created_at };
      equal(rowToDateKey(row), recordDateKey(row, deviceOffsetMinutesAt));
    }
  }
});

// ─── 置き換える前の式との全部の比較（子プロセス・複数の TZ）──────────────

const HISTORY_DATE_CORE_URL = pathToFileURL(join(import.meta.dirname, 'history-date-core.ts')).href;

/** HEAD `b837fb8` のコードの写し（比べる物）。画面5か所の書き写しと `rowToDateKey` */
const REFERENCE_SOURCE = `
const pad2 = (n) => String(n).padStart(2, '0');
const toDateKey = (d) => \`\${d.getFullYear()}-\${pad2(d.getMonth() + 1)}-\${pad2(d.getDate())}\`;
// history-date-core.ts の rowToDateKey（HEAD）
function refRowToDateKey(row) {
  if (row.entry_date) return row.entry_date;
  const iso = row.created_at.includes('T') ? row.created_at : \`\${row.created_at.replace(' ', 'T')}Z\`;
  return toDateKey(new Date(iso));
}
// (tabs)/(records)/history/index.tsx の formatCardDate（HEAD）・(tabs)/(records)/history/item-detail.tsx の formatSavedAt（HEAD）。
// t の代わりに { rel, time, month, day } を返す（today・yesterday は month・day を使わない）
function refCard(row, nowDate) {
  const iso = row.created_at.includes('T') ? row.created_at : \`\${row.created_at.replace(' ', 'T')}Z\`;
  const created = new Date(iso);
  const time = \`\${String(created.getHours()).padStart(2, '0')}:\${String(created.getMinutes()).padStart(2, '0')}\`;
  let basis = created;
  if (row.entry_date) {
    const [y, m, d] = row.entry_date.split('-').map(Number);
    basis = new Date(y, m - 1, d);
  }
  const startOfDay = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diffDays = Math.round((startOfDay(nowDate) - startOfDay(basis)) / 86_400_000);
  if (diffDays === 0) return { rel: 'today', time };
  if (diffDays === 1) return { rel: 'yesterday', time };
  return { rel: 'other', time, month: basis.getMonth() + 1, day: basis.getDate() };
}
// trip-records.tsx の formatRecordDate（HEAD）
function refRecordDate(row) {
  if (row.entry_date) {
    const [, m, d] = row.entry_date.split('-').map(Number);
    return { month: m, day: d };
  }
  const iso = row.created_at.includes('T') ? row.created_at : \`\${row.created_at.replace(' ', 'T')}Z\`;
  const created = new Date(iso);
  return { month: created.getMonth() + 1, day: created.getDate() };
}
// (tabs)/index.tsx の todayCount の判定（HEAD）
function refIsToday(row, now) {
  const y = now.getFullYear();
  const m = now.getMonth();
  const d = now.getDate();
  if (row.entry_date) {
    const [ry, rm, rd] = row.entry_date.split('-').map((v) => parseInt(v, 10));
    return ry === y && rm === m + 1 && rd === d;
  }
  const iso = row.created_at.includes('T') ? row.created_at : \`\${row.created_at.replace(' ', 'T')}Z\`;
  const dt = new Date(iso);
  return dt.getFullYear() === y && dt.getMonth() === m && dt.getDate() === d;
}
// (tabs)/(records)/analytics.tsx・(tabs)/(records)/history/*.tsx の時刻の文字（HEAD）
function refTime(row) {
  const iso = row.created_at.includes('T') ? row.created_at : \`\${row.created_at.replace(' ', 'T')}Z\`;
  const d = new Date(iso);
  return \`\${String(d.getHours()).padStart(2, '0')}:\${String(d.getMinutes()).padStart(2, '0')}\`;
}
`;

/** 新しい関数を画面と同じに組んだ物（画面は静的テストで同じ組み方であることを確かめる） */
const NEW_SOURCE = `
const off = core.deviceOffsetMinutesAt;
function newCard(row, nowDate) {
  const { hours, minutes } = core.recordClock(row, off);
  const time = \`\${String(hours).padStart(2, '0')}:\${String(minutes).padStart(2, '0')}\`;
  const dateKey = core.recordDateKey(row, off);
  const rel = core.relativeDay(core.toDateKey(nowDate), dateKey);
  if (rel === 'today') return { rel, time };
  if (rel === 'yesterday') return { rel, time };
  const { month, day } = core.monthDayOfKey(dateKey);
  return { rel, time, month, day };
}
function newRecordDate(row) {
  const [, m, d] = core.recordDateKey(row, off).split('-').map(Number);
  return { month: m, day: d };
}
function newIsToday(row, now) {
  return core.isSameDateKey(core.recordDateKey(row, off), core.toDateKey(now));
}
function newTime(row) {
  const { hours, minutes } = core.recordClock(row, off);
  return \`\${String(hours).padStart(2, '0')}:\${String(minutes).padStart(2, '0')}\`;
}
`;

const CHILD_SCRIPT = `
const core = await import(${JSON.stringify(HISTORY_DATE_CORE_URL)});
${REFERENCE_SOURCE}
${NEW_SOURCE}
const same = (a, b) => JSON.stringify(a, (k, v) => (typeof v === 'number' && Number.isNaN(v) ? 'NaN' : v)) ===
  JSON.stringify(b, (k, v) => (typeof v === 'number' && Number.isNaN(v) ? 'NaN' : v));
const tz = process.env.TZ;
const sanity = {
  zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  janOffset: new Date(Date.UTC(2026, 0, 15)).getTimezoneOffset(),
  julOffset: new Date(Date.UTC(2026, 6, 15)).getTimezoneOffset(),
};
const HOUR = 3600_000;
const MIN = 60_000;
const fmtSpace = (ms) => new Date(ms).toISOString().slice(0, 19).replace('T', ' ');
const fmtIso = (ms) => new Date(ms).toISOString();
// 比べる created_at の時刻（ミリ秒）：2025-12-31 〜 2027-01-02 の毎時 ＋ 時差が変わる所（夏時間の切り替え）の前後90分の毎分
const times = new Set();
const start = Date.UTC(2025, 11, 31);
const end = Date.UTC(2027, 0, 2);
for (let t = start; t <= end; t += HOUR) times.add(t);
let transitions = 0;
for (let t = Date.UTC(2026, 0, 1); t < Date.UTC(2027, 0, 1); t += HOUR) {
  if (new Date(t).getTimezoneOffset() !== new Date(t + HOUR).getTimezoneOffset()) {
    transitions += 1;
    for (let u = t - 90 * MIN; u <= t + 90 * MIN; u += MIN) times.add(u);
  }
}
const ENTRY_DATES = [null, '', '2026-06-12', '2026-6-5', '2026-06-12T00:00:00.000Z', '2026-02-31', '2026-12-31', '2027-01-01', '2026-03-29', '2026-10-25', 'abc', '2026-06'];
const BAD_CREATED = ['abc', '', '2026-13-45 99:99:99', '2026-06-12', '2026-06-12 7:05:09'];
let rows = 0;
let compares = 0;
const diffs = [];
const note = (kind, row, a, b) => { if (diffs.length < 8) diffs.push({ kind, row, a, b }); };
function check(row, nowList) {
  rows += 1;
  const a1 = refRowToDateKey(row);
  const b1 = core.recordDateKey(row, off);
  compares += 1;
  if (a1 !== b1) note('dateKey', row, a1, b1);
  const a1b = refRowToDateKey(row);
  const b1b = core.rowToDateKey(row);
  compares += 1;
  if (a1b !== b1b) note('rowToDateKey', row, a1b, b1b);
  const a2 = refTime(row);
  const b2 = newTime(row);
  compares += 1;
  if (a2 !== b2) note('time', row, a2, b2);
  const a4 = refRecordDate(row);
  const b4 = newRecordDate(row);
  compares += 1;
  if (!same(a4, b4)) note('recordDate', row, a4, b4);
  for (const now of nowList) {
    const nd = new Date(now);
    const a3 = refCard(row, nd);
    const b3 = newCard(row, nd);
    compares += 1;
    if (!same(a3, b3)) note('card', { row, now }, a3, b3);
    const a5 = refIsToday(row, nd);
    const b5 = newIsToday(row, nd);
    compares += 1;
    if (a5 !== b5) note('isToday', { row, now }, a5, b5);
  }
}
let i = 0;
for (const t of times) {
  const nowList = [t, t + 24 * HOUR, t - 24 * HOUR, t + 36 * HOUR];
  for (const created_at of i % 4 === 0 ? [fmtSpace(t), fmtIso(t)] : [fmtSpace(t)]) {
    check({ entry_date: null, created_at }, nowList);
    if (i % 24 === 0) check({ entry_date: '', created_at }, nowList);
    if (i % 12 === 0) for (const entry_date of ENTRY_DATES) check({ entry_date, created_at }, nowList);
  }
  i += 1;
}
for (const created_at of BAD_CREATED) {
  for (const entry_date of ENTRY_DATES) check({ entry_date, created_at }, [Date.UTC(2026, 5, 12, 3), Date.UTC(2026, 5, 13, 3)]);
}
console.log(JSON.stringify({ tz, sanity, transitions, times: times.size, rows, compares, diffCount: diffs.length, diffs }));
`;

// 夏時間の境目（ベルリン・ロサンゼルス・シドニー・ロード・ハウ〈30分の夏時間〉・チャタム〈+12:45〉・
// アデレード〈+9:30〉・セントジョンズ〈−3:30〉）・30分の時差（コルカタ・カトマンズ）・+14・−11・日本・ホノルル
// [TZ, 1月の getTimezoneOffset, 7月の getTimezoneOffset]（TZ が子プロセスで本当に効いていることの確認用）
const TIME_ZONES = [
  ['Asia/Tokyo', -540, -540],
  ['America/Los_Angeles', 480, 420],
  ['Europe/Berlin', -60, -120],
  ['Pacific/Kiritimati', -840, -840],
  ['Pacific/Pago_Pago', 660, 660],
  ['Pacific/Honolulu', 600, 600],
  ['Asia/Kolkata', -330, -330],
  ['Asia/Kathmandu', -345, -345],
  ['Australia/Sydney', -660, -600],
  ['Australia/Adelaide', -630, -570],
  ['Australia/Lord_Howe', -660, -630],
  ['Pacific/Chatham', -825, -765],
  ['America/St_Johns', 210, 150],
  ['UTC', 0, 0],
];

function runChild(TZ) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--input-type=module', '-e', CHILD_SCRIPT], {
      env: { ...process.env, TZ },
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    child.on('error', reject);
    child.on('close', (code) => {
      if (code !== 0) reject(new Error(`${TZ}: exit ${code}: ${stderr}`));
      else resolve(JSON.parse(stdout.trim().split(String.fromCharCode(10)).pop()));
    });
  });
}

test('HEAD の式との全部の比較：複数のタイムゾーンで違い 0（日付キー・時刻・カードの日付・月日・ホームの今日）', async (t) => {
  const results = await Promise.all(TIME_ZONES.map(([TZ]) => runChild(TZ)));
  let totalCompares = 0;
  let totalRows = 0;
  let totalTransitions = 0;
  const summary = [];
  results.forEach((out, idx) => {
    const [TZ, jan, jul] = TIME_ZONES[idx];
    // TZ が本当に効いていること（Windows の Node でも環境変数の TZ が使われる）
    equal(out.sanity.janOffset, jan, `${TZ}: 1月の時差`);
    equal(out.sanity.julOffset, jul, `${TZ}: 7月の時差`);
    deepEqual(out.diffs, [], `${TZ}: 違いがある`);
    equal(out.diffCount, 0, TZ);
    ok(out.rows > 8000 && out.compares > 50000, `${TZ}: 比べた数 ${out.rows}・${out.compares}`);
    totalCompares += out.compares;
    totalRows += out.rows;
    totalTransitions += out.transitions;
    summary.push(`${TZ}(時差の切り替え${out.transitions}回・行${out.rows}・比較${out.compares})`);
  });
  // 時差が変わる所がある地域が実際に含まれていること（比べる意味がある）
  ok(totalTransitions >= 14, `切り替えの数 ${totalTransitions}`);
  t.diagnostic(`TZ ${TIME_ZONES.length} 個・行 ${totalRows}・比較 ${totalCompares}・違い 0。${summary.join(' / ')}`);
});

test('TZ を変えた子プロセスで、固定の時差の表と端末の時差（deviceOffsetMinutesAt）が同じ日付キーを返す', () => {
  const script = `
    const core = await import(${JSON.stringify(HISTORY_DATE_CORE_URL)});
    const out = [];
    for (const c of ['2026-06-12 14:59:59', '2026-06-12 15:00:00', '2026-12-31 15:00:00', '2026-06-12 10:00:00']) {
      out.push(core.recordDateKey({ entry_date: null, created_at: c }, core.deviceOffsetMinutesAt));
    }
    console.log(JSON.stringify(out));`;
  const run = (TZ) => {
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
      env: { ...process.env, TZ },
      encoding: 'utf8',
    });
    equal(r.status, 0, r.stderr);
    return JSON.parse(r.stdout.trim().split('\n').pop());
  };
  deepEqual(run('Asia/Tokyo'), ['2026-06-12', '2026-06-13', '2027-01-01', '2026-06-12']);
  deepEqual(run('Pacific/Kiritimati'), ['2026-06-13', '2026-06-13', '2027-01-01', '2026-06-13']);
  deepEqual(run('Pacific/Pago_Pago'), ['2026-06-12', '2026-06-12', '2026-12-31', '2026-06-11']);
});

// ─── 画面の静的テスト ─────────────────────────────────────────────────

const SRC_APP = join(import.meta.dirname, '..', 'app');
function listFiles(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...listFiles(p));
    else if (/\.(ts|tsx)$/.test(name)) out.push(p);
  }
  return out;
}
const read = (...p) => readFileSync(join(import.meta.dirname, '..', ...p), 'utf8');

test('静的：src/app に created_at を自分で Date に直す書き写しが無い（`replace(\' \', \'T\')`）', () => {
  const bad = listFiles(SRC_APP).filter((f) => /created_at\.replace\(\s*' ',\s*'T'\s*\)/.test(readFileSync(f, 'utf8')));
  deepEqual(bad, []);
});

test('静的：5か所の画面が history-date-core の関数を通る', () => {
  const history = read('app', '(tabs)', '(records)', 'history', 'index.tsx');
  const detail = read('app', '(tabs)', '(records)', 'history', 'item-detail.tsx');
  for (const [name, src] of [['history/index', history], ['item-detail', detail]]) {
    ok(/recordClock\(row, deviceOffsetMinutesAt\)/.test(src), `${name}: recordClock`);
    ok(/recordDateKey\(row, deviceOffsetMinutesAt\)/.test(src), `${name}: recordDateKey`);
    ok(/relativeDay\(toDateKey\(new Date\(\)\), dateKey\)/.test(src), `${name}: relativeDay`);
    ok(/monthDayOfKey\(dateKey\)/.test(src), `${name}: monthDayOfKey`);
    ok(!/new Date\(y, m - 1, d\)/.test(src), `${name}: 自前の日付の組み立てが残っていない`);
  }
  const trip = read('app', 'trip-records.tsx');
  ok(/recordDateKey\(row, deviceOffsetMinutesAt\)\.split\('-'\)\.map\(Number\)/.test(trip), 'trip-records');
  const home = read('app', '(tabs)', 'index.tsx');
  ok(/isSameDateKey\(recordDateKey\(row, deviceOffsetMinutesAt\), todayKey\)/.test(home), 'home todayCount');
  const analytics = read('app', '(tabs)', '(records)', 'analytics.tsx');
  ok(/recordClock\(row, deviceOffsetMinutesAt\)/.test(analytics), 'analytics time');
});

test('静的：分析の「今日」は画面に戻った時（useFocusEffect の中）に読み直す', () => {
  const src = read('app', '(tabs)', '(records)', 'analytics.tsx');
  ok(/const \[todayDate, setTodayDate\] = useState\(\(\) => new Date\(\)\);/.test(src));
  const m = src.match(/useFocusEffect\(\s*useCallback\(\(\) => \{([\s\S]*?)\}, \[reload\]\),?\s*\);/);
  ok(m, 'useFocusEffect のブロックが見つからない');
  ok(/setTodayDate\(new Date\(\)\)/.test(m[1]), 'useFocusEffect の中で setTodayDate(new Date())');
});

test('静的：history-date-core.ts は値の import を持たない（自己完結のまま）', () => {
  const src = read('utils', 'history-date-core.ts');
  ok(!/^\s*import\s/m.test(src));
});

// ─── G4b：Pro・Pro+ の期限の日付（設計書 §4-10）──────────────────────────


/**
 * 期待値の側の独立な計算：`Intl.DateTimeFormat`（`timeZone` 指定）で、その瞬間のその場所の日付を作る。
 * 被検査の `isoToLocalDateKey`（時差を足して UTC の日付を読む）とは別の経路。
 */
function intlDateKey(ms, timeZone) {
  const p = new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(new Date(ms))
    .reduce((a, x) => ({ ...a, [x.type]: x.value }), {});
  return `${p.year}-${p.month}-${p.day}`;
}
/** 時差の関数も Intl から作る（その場所のその瞬間の壁時計を UTC として読んだ差）。夏時間の境目も動く */
function intlOffsetAt(timeZone) {
  return (ms) => {
    const p = new Intl.DateTimeFormat('en-US', {
      timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
    }).formatToParts(new Date(Math.floor(ms / 1000) * 1000)).reduce((a, x) => ({ ...a, [x.type]: x.value }), {});
    const wall = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
    return (wall - Math.floor(ms / 1000) * 1000) / 60_000;
  };
}

test('G4b §4-10 の表（時差の関数は固定の表）', () => {
  const LA = fixed(-480);
  const rows = [
    ['2027-01-03T14:59:59Z', TOKYO, '2027-01-03', '2027-01-03'],
    ['2027-01-03T15:30:00Z', TOKYO, '2027-01-04', '2027-01-03'],
    ['2027-01-03T05:00:00Z', LA, '2027-01-02', '2027-01-03'],
    ['2027-01-03T15:30:00.000+09:00', TOKYO, '2027-01-03', '2027-01-03'],
    ['abc', TOKYO, 'abc', 'abc'],
    ['abc', LA, 'abc', 'abc'],
  ];
  for (const [iso, off, want, today] of rows) {
    equal(isoToLocalDateKey(iso, off), want, iso);
    // 「今（split）」の列は §4-10 の表のとおりであること（変わる行だけが変わる）
    equal(iso.split('T')[0], today, iso);
  }
});

test('G4b 境目：日本の 8:59/9:00（UTC の 23:59/0:00）・月末・年末・うるう日', () => {
  equal(isoToLocalDateKey('2027-01-03T23:59:59Z', TOKYO), '2027-01-04');
  equal(isoToLocalDateKey('2027-01-04T00:00:00Z', TOKYO), '2027-01-04');
  equal(isoToLocalDateKey('2027-01-03T14:59:59Z', TOKYO), '2027-01-03');
  equal(isoToLocalDateKey('2026-12-31T15:00:00Z', TOKYO), '2027-01-01');
  equal(isoToLocalDateKey('2028-02-28T15:00:00Z', TOKYO), '2028-02-29');
  equal(isoToLocalDateKey('2027-02-28T15:00:00Z', TOKYO), '2027-03-01');
  equal(isoToLocalDateKey('2027-01-03T10:00:00Z', KIRITIMATI), '2027-01-04');
  equal(isoToLocalDateKey('2027-01-03T10:00:00Z', PAGO_PAGO), '2027-01-02');
  equal(isoToLocalDateKey('2027-01-03T10:00:00Z', HONOLULU), '2027-01-03');
});

test('G4b 全組：期限の時刻 × タイムゾーン（東京・UTC・LA・Kiritimati・Pago_Pago・Kolkata・ベルリン〈夏時間の境目〉）＝ Intl で独立に作った日付', () => {
  const ZONES = ['Asia/Tokyo', 'UTC', 'America/Los_Angeles', 'Pacific/Kiritimati', 'Pacific/Pago_Pago', 'Asia/Kolkata', 'Europe/Berlin', 'America/New_York', 'Australia/Lord_Howe'];
  const isoForms = [
    (ms) => new Date(ms).toISOString(), // 2027-01-03T15:30:00.000Z
    (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z'), // 秒まで・Z
  ];
  let n = 0;
  for (const tz of ZONES) {
    const off = intlOffsetAt(tz);
    const starts = [
      Date.parse('2027-01-01T00:00:00Z'),
      Date.parse('2027-03-13T00:00:00Z'), // 米国の夏時間の始まりの前後
      Date.parse('2027-03-28T00:00:00Z'), // 欧州の夏時間の始まり
      Date.parse('2027-10-31T00:00:00Z'), // 欧州の夏時間の終わり
      Date.parse('2027-11-07T00:00:00Z'), // 米国の夏時間の終わり
      Date.parse('2028-02-28T00:00:00Z'), // うるう日
      Date.parse('2027-12-31T00:00:00Z'), // 年末
    ];
    for (const start of starts) {
      for (let min = 0; min < 72 * 60; min += 15) {
        const ms = start + min * 60_000;
        for (const f of isoForms) {
          const iso = f(ms);
          equal(isoToLocalDateKey(iso, off), intlDateKey(ms, tz), `${tz} ${iso}`);
          n++;
        }
      }
    }
    // 時差つきの形（`+09:00`）も同じ瞬間なら同じ日付
    const iso2 = '2027-01-03T15:30:00.000+09:00';
    equal(isoToLocalDateKey(iso2, off), intlDateKey(Date.parse(iso2), tz), `${tz} ${iso2}`);
  }
  ok(n > 10000);
});

test('G4b 実際の端末の時差（deviceOffsetMinutesAt）でも、TZ を変えた子プロセスで Intl と同じ日付になる', () => {
  const script = `
    import { isoToLocalDateKey, deviceOffsetMinutesAt } from ${JSON.stringify(pathToFileURL(join(import.meta.dirname, 'history-date-core.ts')).href)};
    const isos = ['2027-01-03T14:59:59Z','2027-01-03T15:30:00Z','2027-01-03T05:00:00Z','2027-03-28T00:30:00Z','2027-03-28T01:30:00Z','2027-10-31T00:30:00Z','2027-10-31T01:30:00Z'];
    console.log(JSON.stringify(isos.map((s) => isoToLocalDateKey(s, deviceOffsetMinutesAt))));
  `;
  const isos = ['2027-01-03T14:59:59Z', '2027-01-03T15:30:00Z', '2027-01-03T05:00:00Z', '2027-03-28T00:30:00Z', '2027-03-28T01:30:00Z', '2027-10-31T00:30:00Z', '2027-10-31T01:30:00Z'];
  for (const TZ of ['Asia/Tokyo', 'America/Los_Angeles', 'Pacific/Kiritimati', 'Pacific/Pago_Pago', 'Asia/Kolkata', 'Europe/Berlin', 'UTC']) {
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', script], { env: { ...process.env, TZ }, encoding: 'utf8' });
    equal(r.status, 0, r.stderr);
    deepEqual(JSON.parse(r.stdout.trim().split('\n').pop()), isos.map((s) => intlDateKey(Date.parse(s), TZ)), TZ);
  }
});

test('G4b 壊れた値・空・時刻の無い日付で落ちない（今の式の結果のまま）', () => {
  for (const bad of ['', 'abc', 'T', 'Tnope', '2027-13-45T99:99:99Z', 'not-a-dateTxyz']) {
    equal(isoToLocalDateKey(bad, TOKYO), bad.split('T')[0], JSON.stringify(bad));
  }
  // 時刻の部分が無い日付は瞬間ではないので動かさない（LA でも前の日にしない）
  equal(isoToLocalDateKey('2027-01-03', fixed(-480)), '2027-01-03');
  // 日付に直せない遠い値は今の式のまま
  equal(isoToLocalDateKey('+275760-09-13T00:00:00.000Z', fixed(840)), '+275760-09-13T00:00:00.000Z'.split('T')[0]);
  // 文字列でない値（型に反する呼び出し）でも例外にしない
  equal(isoToLocalDateKey(null, TOKYO), '');
  equal(isoToLocalDateKey(undefined, TOKYO), '');
  equal(isoToLocalDateKey(12345, TOKYO), '');
});

test('G4b 静的：Pro・Pro+ のプランの画面は isoToLocalDateKey を通る。src/app に `expirationDate.split(\'T\')` が1つも残らない', () => {
  const pro = read('app', 'pro.tsx').replace(/\r\n/g, '\n');
  ok(/isoToLocalDateKey\(expirationDate, deviceOffsetMinutesAt\)/.test(pro));
  ok(!/expirationDate\.split\(\s*'T'\s*\)/.test(pro));
  const plans = read('app', 'proplus', 'plans.tsx').replace(/\r\n/g, '\n');
  ok(/import \{ deviceOffsetMinutesAt, isoToLocalDateKey \} from '@\/utils\/history-date-core';/.test(plans));
  ok(/details\.expirationDate \? isoToLocalDateKey\(details\.expirationDate, deviceOffsetMinutesAt\) : null/.test(plans));
  ok(!/expirationDate\.split\(\s*'T'\s*\)/.test(plans));
  const remaining = listFiles(SRC_APP)
    .filter((f) => /expirationDate\.split\(\s*'T'\s*\)/.test(readFileSync(f, 'utf8')))
    .map((f) => f.replace(/\\/g, '/').split('/src/app/')[1]);
  deepEqual(remaining, []);
});

test('G4b 静的：課金・権利の判定は UTC の瞬間のまま。isoToLocalDateKey は表示の画面だけが使う（判定の側に入れていない）', () => {
  const SRC = join(import.meta.dirname, '..');
  const all = [];
  (function walk(d) {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.(ts|tsx)$/.test(name) && !/\.d\.ts$/.test(name)) all.push(p);
    }
  })(SRC);
  const users = all
    .filter((f) => /isoToLocalDateKey/.test(readFileSync(f, 'utf8')))
    .map((f) => f.replace(/\\/g, '/').split('/src/')[1])
    .sort();
  deepEqual(users, ['app/pro.tsx', 'app/proplus/plans.tsx', 'utils/history-date-core.ts']);
  // 判定の側（購入のフック・RevenueCat・Pro+ の射影・設定）は期限を Date.parse した瞬間で比べる・日付の文字を使わない
  for (const rel of ['hooks/use-purchases.ts', 'lib/proplus/proplus-projection-core.ts', 'lib/proplus/proplus-engine-core.ts', 'stores/proplus-store.ts', 'lib/ai/ai-auth-core.ts']) {
    const src = readFileSync(join(SRC, rel), 'utf8');
    ok(!/history-date-core/.test(src), `${rel} が history-date-core を import していない`);
    ok(!/expirationDate\.split\(/.test(src), `${rel}: 期限を文字で切って日付にしていない`);
  }
  const proj = readFileSync(join(SRC, 'lib', 'proplus', 'proplus-projection-core.ts'), 'utf8');
  ok(/entitlementExpiresAt/.test(proj));
});
