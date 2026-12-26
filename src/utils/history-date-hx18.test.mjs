/**
 * H-X18（2026-12-05 Human 決定）：旅行中に保存した記録の日付・時刻が、帰国・端末の時刻帯の変更で変わらないことの、**表示側**の試験。設計書 `hx18-design` §4・§6-4。
 *
 *  D-1  保存時の時差のある行：端末の時刻帯を8通りに替えても、日付キー・時刻（`recordDateKey`・`rowToDateKey`・`recordClock`）が同じ（日付の境目の行を含む）
 *  D-2  時差が NULL の行：今まで通り「見ている端末の時刻帯」（旧い式 `toDateKey(new Date(...))` と全行で同じ・端末を替えれば変わる）。名前だけがあっても NULL の行は今の規則
 *  D-3  `entry_date` は日付で優先（時刻は `created_at`＋時差）・保存時の時差は夏時間の切り替えを跨いでも定数
 *  D-4  読む側の範囲の検査：範囲外・小数・NaN・文字・null は無視して今の規則（書く側と同じ1つの検査）
 *  D-5  実 DB：保存した行を読み戻し（`getHistory`・`getHistoryInDateKeyRange`）、別の時刻帯の端末でも同じ日付・時刻。SQL の広めの窓は保存時の時差の全範囲を含む
 *  D-6  呼び手は「行そのもの」を渡している（縮めた `{ entry_date, created_at }` を作ると時差が落ちる）：静的に全部の呼び手の第1引数を固定
 *  D-7  `rate-source-core`（取得時刻の表示）も同じ読み方・`history-date-core` は import を持たない
 *
 * 確かめない範囲：画面（React）の描画。画面が `recordDateKey`・`recordClock` に行そのものを渡していることを D-6 で静的に固定する。
 */
import { deepEqual, equal, notEqual, ok } from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { register } from 'node:module';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

globalThis.__DEV__ = false;
register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const DC = await import('./history-date-core.ts');
const RS = await import('./rate-source-core.ts');
const { openExpoSqliteCompat } = await import('../../tools/store-assets/engine/fixtures/expo-sqlite-node.mjs');
const { migrateDatabase } = await import('../db/schema.ts');
const T = await import('../db/queries/trips.ts');
const H = await import('../db/queries/history.ts');

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const strip = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/.*$/gm, '');
const pad = (n) => String(n).padStart(2, '0');

async function withTz(zone, fn) {
  const before = process.env.TZ;
  process.env.TZ = zone;
  try {
    return await fn();
  } finally {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  }
}

/** 見ている端末の時刻帯（時差は 12月5日ごろ）：[名前, 12月の時差(分)] */
const DEVICE_ZONES = [
  ['Asia/Tokyo', 540],
  ['Pacific/Honolulu', -600],
  ['America/New_York', -300],
  ['Asia/Kolkata', 330],
  ['Asia/Kathmandu', 345],
  ['Pacific/Auckland', 780],
  ['Pacific/Kiritimati', 840],
  ['Etc/GMT+12', -720],
  ['UTC', 0],
];

const row = (createdAt, offset, extra = {}) => ({ entry_date: null, created_at: createdAt, created_utc_offset_min: offset, ...extra });

/** 旧い式（H-X18 の前の `rowToDateKey`・時刻の読み方）：端末の今の時刻帯 */
function legacyKey(r) {
  if (r.entry_date) return r.entry_date;
  const d = new Date(Date.parse(`${r.created_at.replace(' ', 'T')}Z`));
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
function legacyClock(r) {
  const d = new Date(Date.parse(`${r.created_at.replace(' ', 'T')}Z`));
  return { hours: d.getHours(), minutes: d.getMinutes() };
}

test('D-0 準備：この環境で `process.env.TZ` による端末の時刻帯の切り替えが効く（以下の試験の前提）', async () => {
  for (const [zone, offset] of DEVICE_ZONES) {
    await withTz(zone, () => {
      equal(0 - new Date('2026-12-05T15:00:00Z').getTimezoneOffset(), offset, zone);
      equal(0 + DC.deviceOffsetMinutesAt(Date.parse('2026-12-05T15:00:00Z')), offset, zone); // 0 + x は UTC の -0 を +0 にする
    });
  }
});

/* ───────────── D-1 時差のある行は端末を替えても同じ ───────────── */

test('D-1 時差のある行：端末の時刻帯を9通りに替えても日付キー・時刻が同じ（保存した場所の日付・時刻）', async () => {
  const cases = [
    // [created_at(UTC), 保存時の時差, 期待の日付, 期待の時, 期待の分]
    ['2026-12-05 14:59:59', 540, '2026-12-05', 23, 59], // 東京の 23:59（日付の境目の1秒前）
    ['2026-12-05 15:00:00', 540, '2026-12-06', 0, 0], // 東京の 0:00（翌日になる瞬間）
    ['2026-12-06 03:30:00', -600, '2026-12-05', 17, 30], // ホノルルの 17:30
    ['2026-12-05 18:15:00', 345, '2026-12-06', 0, 0], // ネパールの 0:00
    ['2026-12-04 10:00:00', 840, '2026-12-05', 0, 0], // キリバスの 0:00（時差の上限）
    ['2026-12-06 11:59:59', -720, '2026-12-05', 23, 59], // 時差の下限
    ['2026-12-05 23:00:00', 0, '2026-12-05', 23, 0],
    ['2026-12-31 15:00:00', 540, '2027-01-01', 0, 0], // 年をまたぐ
    ['2026-02-28 15:00:00', 540, '2026-03-01', 0, 0], // 月をまたぐ
  ];
  for (const [zone] of DEVICE_ZONES) {
    await withTz(zone, () => {
      for (const [createdAt, offset, wantKey, wantH, wantM] of cases) {
        const r = row(createdAt, offset);
        equal(DC.recordDateKey(r, DC.deviceOffsetMinutesAt), wantKey, `${zone} ${createdAt} key`);
        equal(DC.rowToDateKey(r), wantKey, `${zone} ${createdAt} rowToDateKey`);
        deepEqual(DC.recordClock(r, DC.deviceOffsetMinutesAt), { hours: wantH, minutes: wantM }, `${zone} ${createdAt} clock`);
      }
    });
  }
});

test('D-1 帰国：ホノルルで保存した行は、東京へ帰っても保存した日付・時刻のまま（時差が NULL の行は東京の日付に動く）', async () => {
  const saved = row('2026-12-06 03:30:00', -600); // ホノルルの 12月5日 17:30
  const old = row('2026-12-06 03:30:00', null); // 旧い行（時差なし）
  await withTz('Pacific/Honolulu', () => {
    equal(DC.rowToDateKey(saved), '2026-12-05');
    equal(DC.rowToDateKey(old), '2026-12-05');
    deepEqual(DC.recordClock(saved, DC.deviceOffsetMinutesAt), { hours: 17, minutes: 30 });
  });
  await withTz('Asia/Tokyo', () => {
    equal(DC.rowToDateKey(saved), '2026-12-05', '帰国しても保存した日付のまま');
    deepEqual(DC.recordClock(saved, DC.deviceOffsetMinutesAt), { hours: 17, minutes: 30 }, '帰国しても保存した時刻のまま');
    equal(DC.rowToDateKey(old), '2026-12-06', '時差が無い行は今の規則（見ている端末の時刻帯）');
    deepEqual(DC.recordClock(old, DC.deviceOffsetMinutesAt), { hours: 12, minutes: 30 });
  });
});

/* ───────────── D-2 時差が NULL の行は今まで通り ───────────── */

test('D-2 時差が NULL の行：全部の端末で旧い式と同じ（日付・時刻）。端末を替えれば動く（動かない試験にしない）', async () => {
  const rows = [];
  for (const createdAt of ['2026-12-05 14:59:59', '2026-12-05 15:00:00', '2026-12-06 03:30:00', '2026-12-31 23:59:59', '2026-03-08 07:00:00', '2026-11-01 06:00:00', '2027-01-01 00:00:00']) {
    for (const entryDate of [null, '', '2026-12-01']) rows.push({ entry_date: entryDate, created_at: createdAt, created_utc_offset_min: null });
  }
  const keysByZone = {};
  for (const [zone] of DEVICE_ZONES) {
    await withTz(zone, () => {
      keysByZone[zone] = rows.map((r) => DC.rowToDateKey(r)).join('|');
      for (const r of rows) {
        equal(DC.rowToDateKey(r), legacyKey(r), `${zone} ${r.created_at} ${r.entry_date}`);
        equal(DC.recordDateKey(r, DC.deviceOffsetMinutesAt), legacyKey(r));
        deepEqual(DC.recordClock(r, DC.deviceOffsetMinutesAt), legacyClock(r), `${zone} ${r.created_at}`);
      }
    });
  }
  notEqual(keysByZone['Asia/Tokyo'], keysByZone['Pacific/Honolulu'], '端末の時刻帯が変われば NULL の行の日付は変わる（今まで通り）');
  // 時差のプロパティが無い行（Web の旧い行・版 7 の行・縮めた行）も NULL と同じ
  await withTz('Asia/Tokyo', () => {
    equal(DC.rowToDateKey({ entry_date: null, created_at: '2026-12-05 15:00:00' }), '2026-12-06');
    deepEqual(DC.recordClock({ created_at: '2026-12-05 15:00:00' }, DC.deviceOffsetMinutesAt), { hours: 0, minutes: 0 });
  });
});

test('D-2 名前だけがある行（時差が NULL）：名前は見ない＝今の規則。時差の復元に名前（札）を使わない', async () => {
  const named = { entry_date: null, created_at: '2026-12-05 15:00:00', created_utc_offset_min: null, created_time_zone: 'Asia/Tokyo' };
  const bare = { entry_date: null, created_at: '2026-12-05 15:00:00', created_utc_offset_min: null, created_time_zone: null };
  for (const [zone] of DEVICE_ZONES) {
    await withTz(zone, () => {
      equal(DC.rowToDateKey(named), DC.rowToDateKey(bare), zone);
      deepEqual(DC.recordClock(named, DC.deviceOffsetMinutesAt), DC.recordClock(bare, DC.deviceOffsetMinutesAt), zone);
      // 名前と時差が食い違っても時差が正（名前は札）
      const mismatch = { ...named, created_utc_offset_min: -600, created_time_zone: 'Asia/Tokyo' };
      equal(DC.rowToDateKey(mismatch), '2026-12-05', `${zone}: 時差 −600 で復元（名前が Asia/Tokyo でも計算に使わない）`);
    });
  }
  const dc = strip(read('./history-date-core.ts'));
  ok(!dc.includes('created_time_zone') && !/Intl\./.test(dc), '復元は時差の足し算だけ（名前・Intl を使わない）');
});

/* ───────────── D-3 entry_date・夏時間 ───────────── */

test('D-3 `entry_date` は日付で優先（時差があっても）。時刻は `created_at`＋時差から', async () => {
  await withTz('Asia/Tokyo', () => {
    const r = { entry_date: '2026-12-01', created_at: '2026-12-06 03:30:00', created_utc_offset_min: -600 };
    equal(DC.recordDateKey(r, DC.deviceOffsetMinutesAt), '2026-12-01');
    equal(DC.rowToDateKey(r), '2026-12-01');
    deepEqual(DC.recordClock(r, DC.deviceOffsetMinutesAt), { hours: 17, minutes: 30 });
    // 空文字の entry_date は無し扱い（今まで通り）→ 保存時の時差で日付を出す
    equal(DC.recordDateKey({ ...r, entry_date: '' }, DC.deviceOffsetMinutesAt), '2026-12-05');
  });
});

test('D-3 保存時の時差は定数：見ている端末が夏時間の切り替えを跨いでも、保存した行の日付・時刻は動かない', async () => {
  // ニューヨークの端末：3月8日 07:00Z の前後で端末の時差が −300 → −240。保存時の時差 −300（標準時）の行
  await withTz('America/New_York', () => {
    const before = row('2026-03-08 06:59:59', -300); // 保存した場所の 01:59:59
    const after = row('2026-03-08 07:00:00', -300); // 保存した場所の 02:00:00（見ている端末はこの瞬間に夏時間）
    deepEqual(DC.recordClock(before, DC.deviceOffsetMinutesAt), { hours: 1, minutes: 59 });
    deepEqual(DC.recordClock(after, DC.deviceOffsetMinutesAt), { hours: 2, minutes: 0 }, '端末が夏時間に入っても、保存した行は保存時の時差のまま');
    // 時差が NULL の行は端末の時差（夏時間の切り替えを今まで通りに反映）
    deepEqual(DC.recordClock(row('2026-03-08 07:00:00', null), DC.deviceOffsetMinutesAt), { hours: 3, minutes: 0 });
  });
});

/* ───────────── D-4 読む側の範囲の検査 ───────────── */

test('D-4 読む側：範囲外・小数・NaN・無限大・文字・真偽・null・undefined は無視して今の規則（端末の時差）', async () => {
  const bad = [841, -721, 99999, -99999, 1.5, -0.5, NaN, Infinity, -Infinity, '540', '', 'abc', true, false, null, undefined, {}, [], [540]];
  await withTz('Asia/Tokyo', () => {
    for (const value of bad) {
      const r = { entry_date: null, created_at: '2026-12-05 15:00:00', created_utc_offset_min: value };
      equal(DC.savedUtcOffsetMin(r), null, String(value));
      equal(DC.rowToDateKey(r), '2026-12-06', `${String(value)}: 東京の端末の日付（今の規則）`);
      deepEqual(DC.recordClock(r, DC.deviceOffsetMinutesAt), { hours: 0, minutes: 0 }, String(value));
      equal(DC.savedLocalDateTimeText(r), null, `${String(value)}: CSV の現地の日時は空`);
      equal(DC.utcOffsetText(value), null, String(value));
    }
  });
  for (const good of [-720, 840, 0, 540, -600, 345, -1, 1]) {
    equal(DC.savedUtcOffsetMin({ created_utc_offset_min: good }), good);
    ok(DC.isValidUtcOffsetMin(good));
  }
  ok(!DC.isValidUtcOffsetMin(-0.0000001));
});

test('D-4 読めない `created_at` は今まで通り（日付は NaN-NaN-NaN）・時差があっても落ちない', async () => {
  await withTz('Asia/Tokyo', () => {
    const r = { entry_date: null, created_at: 'not a date', created_utc_offset_min: 540 };
    equal(DC.recordDateKey(r, DC.deviceOffsetMinutesAt), 'NaN-NaN-NaN');
    equal(DC.recordDateKey({ ...r, created_utc_offset_min: null }, DC.deviceOffsetMinutesAt), 'NaN-NaN-NaN');
    equal(DC.savedLocalDateTimeText(r), null);
  });
});

test('D-4 CSV の文字：`savedLocalDateTimeText`・`utcOffsetText`（東京・ホノルル・ネパール・UTC・境目）', () => {
  equal(DC.savedLocalDateTimeText({ created_at: '2026-12-05 15:00:00', created_utc_offset_min: 540 }), '2026-12-06 00:00:00');
  equal(DC.savedLocalDateTimeText({ created_at: '2026-12-06 03:30:45', created_utc_offset_min: -600 }), '2026-12-05 17:30:45');
  equal(DC.savedLocalDateTimeText({ created_at: '2026-12-31 20:00:00', created_utc_offset_min: 345 }), '2027-01-01 01:45:00');
  equal(DC.savedLocalDateTimeText({ created_at: '2026-12-05 15:00:00', created_utc_offset_min: 0 }), '2026-12-05 15:00:00');
  equal(DC.savedLocalDateTimeText({ created_at: '2026-12-05 15:00:00', created_utc_offset_min: null }), null);
  equal(DC.savedLocalDateTimeText({ created_at: '2026-12-05T15:00:00.000Z', created_utc_offset_min: 540 }), '2026-12-06 00:00:00', 'ISO 形式の created_at も読める');
  equal(DC.savedLocalDateTimeText({ created_at: '', created_utc_offset_min: 540 }), null);
  for (const [min, text] of [[540, 'UTC+09:00'], [-600, 'UTC-10:00'], [345, 'UTC+05:45'], [0, 'UTC+00:00'], [-720, 'UTC-12:00'], [840, 'UTC+14:00'], [-30, 'UTC-00:30'], [570, 'UTC+09:30']]) {
    equal(DC.utcOffsetText(min), text, String(min));
  }
  for (const bad of [null, undefined, 841, -721, 1.5, NaN, '540']) equal(DC.utcOffsetText(bad), null, String(bad));
});

/* ───────────── D-5 実 DB：読み戻し・SQL の窓 ───────────── */

test('D-5 実 DB：保存した行を読み戻し、別の時刻帯の端末でも同じ日付・時刻。範囲の読み出し（SQL の窓）にも入る', async () => {
  // ホノルルで 2026-12-05 17:30（= 2026-12-06 03:30:00Z）に保存した行を、時差 −600 の定数で書く（Date を差し替えて保存の瞬間を決める）
  const db = openExpoSqliteCompat(':memory:');
  await migrateDatabase(db, { allowV8: true });
  const tripId = await T.insertTrip(db, { name: 't', budget_jpy: 0, base_currency: 'USD', target_currency: 'JPY', manual_rate: 150 });
  const RealDate = globalThis.Date;
  class Honolulu extends RealDate {
    constructor(...args) {
      if (args.length === 0) super(RealDate.UTC(2026, 11, 6, 3, 30, 0));
      else super(...args);
    }
    getTimezoneOffset() {
      return 600;
    }
  }
  globalThis.Date = Honolulu;
  try {
    await H.insertHistory(db, { currency: 'USD', foreign_amount: 10, jpy_amount: 1500, rate_used: 150, trip_id: tripId }, undefined, undefined, true, null, { source: 'manual', date: null, provider: null, fetchedAt: null });
  } finally {
    globalThis.Date = RealDate;
  }
  // 時差が NULL の旧い行（同じ瞬間）も1件
  await db.runAsync("INSERT INTO conversion_history (currency, foreign_amount, jpy_amount, rate_used, trip_id, created_at) VALUES ('USD', 10, 1500, 150, ?, '2026-12-06 03:30:00')", tripId);
  for (const [zone] of DEVICE_ZONES) {
    await withTz(zone, async () => {
      const rows = await H.getHistory(db, 10);
      equal(rows.length, 2);
      const saved = rows.find((r) => r.created_utc_offset_min === -600);
      const old = rows.find((r) => r.created_utc_offset_min === null);
      ok(saved && old, `${zone}: 2列が読み戻される（SELECT * に含まれる）`);
      equal(saved.created_at, '2026-12-06 03:30:00');
      equal(DC.rowToDateKey(saved), '2026-12-05', zone);
      deepEqual(DC.recordClock(saved, DC.deviceOffsetMinutesAt), { hours: 17, minutes: 30 }, zone);
      equal(DC.rowToDateKey(old), legacyKey(old), `${zone}: NULL の行は今の規則`);
      // 日付の範囲の読み出し：保存した日（12-05）の範囲に保存した行が入る
      const ranged = await H.getHistoryInDateKeyRange(db, { from: '2026-12-05', to: '2026-12-05' });
      ok(ranged.some((r) => r.created_utc_offset_min === -600), `${zone}: 保存した日の範囲に入る`);
      const byId = await H.getHistoryById(db, saved.id);
      equal(byId.created_utc_offset_min, -600);
      equal(byId.created_time_zone === null || typeof byId.created_time_zone === 'string', true);
    });
  }
});

test('D-5 SQL の広めの窓は、保存時の時差の全範囲（−720〜+840・15分刻み）の行を取りこぼさない（窓の外の行は日付が範囲に入らない）', async () => {
  const range = { from: '2026-12-10', to: '2026-12-12' };
  const bounds = DC.createdAtBoundsForRange(range);
  const startUtc = Date.UTC(2026, 11, 7, 0, 0, 0);
  for (let offset = -720; offset <= 840; offset += 15) {
    // UTC で 12-07 〜 12-16 を1時間刻みに：保存した場所の日付が範囲に入る行は、必ず窓（created_at 文字列の比較）に入る
    for (let h = 0; h < 24 * 9; h += 1) {
      const ms = startUtc + h * 3_600_000;
      const createdAt = new Date(ms).toISOString().replace('T', ' ').slice(0, 19);
      const key = DC.recordDateKey({ entry_date: null, created_at: createdAt, created_utc_offset_min: offset }, () => 0);
      if (key >= range.from && key <= range.to) {
        ok(createdAt >= bounds.from && createdAt < bounds.toExclusive, `offset=${offset} created_at=${createdAt} key=${key} window=[${bounds.from}, ${bounds.toExclusive})`);
      }
    }
  }
});

/* ───────────── D-6 呼び手は行そのものを渡す ───────────── */

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      if (name === 'node_modules') continue;
      walk(p, out);
    } else if (/\.(ts|tsx)$/.test(name) && !/\.test\./.test(name)) out.push(p);
  }
  return out;
}

test('D-6 `recordDateKey`・`recordClock`・`rowToDateKey` の呼び手は、第1引数に行そのもの（識別子）を渡している：縮めた `{ entry_date, created_at }` を作らない（時差が落ちるため）', () => {
  const srcRoot = fileURLToPath(new URL('..', import.meta.url));
  const files = walk(srcRoot);
  const callers = {};
  for (const file of files) {
    const rel = relative(srcRoot, file).split(sep).join('/');
    if (rel === 'utils/history-date-core.ts') continue; // 定義の側
    const text = strip(readFileSync(file, 'utf8').replace(/\r\n/g, '\n'));
    for (const m of text.matchAll(/\b(recordDateKey|recordClock|rowToDateKey)\(([^)]*?)(?:,|\))/g)) {
      const first = m[2].trim();
      // import 行・型の宣言（関数の定義側）ではなく呼び出しの引数
      ok(/^[A-Za-z_]\w*$/.test(first), `${rel}: ${m[1]}(${first}…) は行そのもの（識別子）を渡す`);
      (callers[rel] ??= []).push(`${m[1]}(${first})`);
    }
  }
  // 呼び手の一覧を固定する：新しい呼び手が増えたら、この一覧を見直す（行を縮めていないか）
  deepEqual(callers, {
    'app/(tabs)/(records)/analytics.tsx': ['rowToDateKey(row)', 'rowToDateKey(row)', 'recordClock(row)'],
    'app/(tabs)/(records)/calendar/index.tsx': ['rowToDateKey(row)', 'rowToDateKey(r)'],
    'app/(tabs)/(records)/history/index.tsx': ['recordClock(row)', 'recordDateKey(row)'],
    'app/(tabs)/(records)/history/item-detail.tsx': ['recordClock(row)', 'recordDateKey(row)'],
    'app/(tabs)/index.tsx': ['recordDateKey(row)'],
    'app/trip-records.tsx': ['recordDateKey(row)'],
    'hooks/use-all-history.web.ts': ['rowToDateKey(r)'],
  });
});

test('D-6 行の出どころ：native は `SELECT *`（列がそのまま来る）・Web は共有の読み込み関数が2列を保つ（W-1・W-2 が実行して固定）・集計の表（SpendEntry）は日付キーだけを持つ', () => {
  const h = strip(read('../db/queries/history.ts'));
  ok(h.includes('const SELECT_HISTORY_SQL = `SELECT *, COALESCE('), 'native の読み出しは SELECT *（2列が行に入る）');
  const analytics = strip(read('./analytics-core.ts'));
  ok(/dateKey: string/.test(analytics) && !/created_utc_offset_min/.test(analytics), '集計の表は日付キー（行の時差で作られた後の文字）だけを持つ');
  // カレンダー・分析は日付キーを rowToDateKey(行) で作る（`created_at` を直接 Date に渡して日付にしない）
  for (const rel of ['../app/(tabs)/(records)/analytics.tsx', '../app/(tabs)/(records)/calendar/index.tsx', '../app/(tabs)/(records)/history/index.tsx', '../app/(tabs)/(records)/history/item-detail.tsx', '../app/trip-records.tsx']) {
    const text = strip(read(rel));
    ok(!/new Date\([^)]*created_at/.test(text), `${rel}: created_at を直接 Date にして日付・時刻を作らない`);
    ok(!/parseStoredUtc\(/.test(text), `${rel}: 日付・時刻は history-date-core の関数だけで作る`);
  }
});

/* ───────────── D-7 取得時刻の表示・自己完結 ───────────── */

test('D-7 `history-date-core.ts` は import を持たない（react-native・expo・他の層を引かない）', () => {
  const text = read('./history-date-core.ts');
  ok(!/^import\s/m.test(strip(text)), 'import が無い');
  ok(!/^export .* from /m.test(strip(text)), 're-export も無い');
});

test('D-7 `rate-source-core`：取得日時の表示は、保存時の時差のある行はその場所の時刻（端末を替えても同じ）・NULL の行は端末の時刻帯（今まで通り）', async () => {
  const sample = (offset) => ({
    rate_source: 'auto',
    rate_date: '2026-12-05',
    rate_provider: 'frankfurter',
    rate_fetched_at: '2026-12-05T06:10:00.000Z',
    created_at: '2026-12-06 03:30:00',
    created_utc_offset_min: offset,
  });
  const fetchedOn = (zone, offset) => withTz(zone, () => RS.recordRateSourceView(sample(offset)).fetched);
  // 時差のある行：どの端末でも保存した場所の時刻（ホノルル −600：12/04 20:10・東京 +540：12/05 15:10）
  for (const [zone] of DEVICE_ZONES) {
    equal(await fetchedOn(zone, -600), '12/04 20:10', zone);
    equal(await fetchedOn(zone, 540), '12/05 15:10', zone);
  }
  // 時差が NULL の行：端末の時刻帯（今まで通り）
  equal(await fetchedOn('Asia/Tokyo', null), '12/05 15:10');
  equal(await fetchedOn('Pacific/Honolulu', null), '12/04 20:10');
  equal(await fetchedOn('Asia/Tokyo', 841), '12/05 15:10', '範囲外の時差は無視して端末の時刻帯');
  // 関数の引数を省略した形は端末の時刻帯（今までの呼び方）
  await withTz('Asia/Tokyo', () => equal(RS.formatFetchedAt('2026-12-05T06:10:00.000Z'), '12/05 15:10'));
  await withTz('Pacific/Honolulu', () => equal(RS.formatFetchedAt('2026-12-05T06:10:00.000Z'), '12/04 20:10'));
  equal(RS.formatFetchedAt('2026-12-05T06:10:00.000Z', () => 345), '12/05 11:55');
  equal(RS.formatFetchedAt('garbage'), null);
  // 出所の無い行・none の行は今まで通り null（行を出さない）
  equal(RS.recordRateSourceView({ rate_source: null, created_utc_offset_min: 540 }), null);
  equal(RS.recordRateSourceView({ rate_source: 'none', created_utc_offset_min: 540 }), null);
});
