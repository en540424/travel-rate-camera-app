/**
 * PX-07 の単位 HD-08：旅行 1 件の CSV（`trip-csv-export.ts`）。本物の migration・`history.ts`・`csv-export-core.ts` を node:sqlite の上で動かし、
 * 共有（`csv-export-service`）・kv・地域の書式だけを差し替える。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { afterEach, test } from 'node:test';

globalThis.__DEV__ = false;
process.env.TZ = 'UTC'; // 本文の日時を固定する（ファイル名の日付の 1 本だけ、UTC 以外に替える）
register('./proplus/ts-resolve-hook.mjs', import.meta.url);
const STUBS = {
  'expo-sqlite/kv-store': 'export const Storage = { getItemAsync: async () => globalThis.__kvValue, setItemAsync: async () => {} };',
  '@/lib/csv-export-service': 'export const shareCsv = (...a) => globalThis.__share(...a);',
  '@/i18n/region-format':
    'export let REGIONAL_FORMATS = false; globalThis.__setRegional = (v) => { REGIONAL_FORMATS = v; }; export const REGION_FORMAT = { separators: { decimal: "." } };',
};
register(`data:text/javascript,${encodeURIComponent(`
const STUBS = ${JSON.stringify(STUBS)};
export async function resolve(specifier, context, next) {
  if (Object.hasOwn(STUBS, specifier)) return { url: 'data:text/javascript,' + encodeURIComponent(STUBS[specifier]), shortCircuit: true };
  return next(specifier, context);
}`)}`);

const { openExpoSqliteCompat } = await import('../../tools/store-assets/engine/fixtures/expo-sqlite-node.mjs');
const { migrateDatabase } = await import('../db/schema.ts');
const H = await import('../db/queries/history.ts');
const T = await import('../db/queries/trips.ts');
const X = await import('./trip-csv-export.ts');
const { ja } = await import('../i18n/dict/ja.ts');

const t = (key) => ja[key];
const shared = [];
const record = async (...args) => { shared.push(args); return { status: 'shared' }; };
globalThis.__share = record;
globalThis.__kvValue = null;
afterEach(() => {
  shared.length = 0;
  globalThis.__share = record;
  globalThis.__kvValue = null;
  globalThis.__setRegional(false);
});

async function setup() {
  const db = openExpoSqliteCompat(':memory:');
  await migrateDatabase(db);
  const insertTrip = (name) => T.insertTrip(db, { name, budget_jpy: 1000, base_currency: 'USD', manual_rate: 150 });
  const trip = { id: await insertTrip('ハワイ'), name: 'ハワイ' };
  const other = { id: await insertTrip('別の旅行'), name: '別の旅行' };
  return { db, trip, other };
}

async function addRecords(db, tripId, count, memo) {
  for (let i = 0; i < count; i++) {
    await H.insertHistory(db, { currency: 'USD', foreign_amount: 10, jpy_amount: 1500, rate_used: 150, trip_id: tripId });
    await db.runAsync('UPDATE conversion_history SET memo = ? WHERE id = (SELECT MAX(id) FROM conversion_history)', `${memo}${i}`);
  }
  // 時刻をそろえる（同じ created_at の行があっても、画面の読み方と同じ並びになる事を見る）
  await db.runAsync("UPDATE conversion_history SET created_at = '2026-12-01 03:00:00' WHERE trip_id IS ?", tripId);
}

const lines = (content) => content.split('\r\n').slice(1, -1);

test('終了した旅行も・501 件目以降も全件。ほかの旅行と旅行の無い記録は入らない', async () => {
  const { db, trip, other } = await setup();
  await addRecords(db, trip.id, 503, 'mine-');
  await addRecords(db, other.id, 2, 'other-');
  await addRecords(db, null, 2, 'free-');
  await T.archiveTrip(db, trip.id);
  deepEqual(await X.exportTripCsv(db, trip, t), { status: 'shared' });
  equal(shared.length, 1);
  const [fileName, content, title] = shared[0];
  ok(fileName.includes('ハワイ'), fileName);
  equal(title, ja['dataManagement.export.dialogTitle']);
  const rows = lines(content);
  equal(rows.length, 503);
  ok(rows.every((l) => l.includes(',mine-')));
  equal(new Set(rows.map((l) => /mine-\d+/.exec(l)[0])).size, 503);
});

test('500 件以下は、画面の道（読み込み済みの行を shareHistoryCsv へ）とファイル名・本文・題が同じ', async () => {
  const { db, trip, other } = await setup();
  await addRecords(db, trip.id, 40, 'm');
  await addRecords(db, other.id, 3, 'o');
  await X.exportTripCsv(db, trip, t);
  await X.shareHistoryCsv(await H.getHistoryForTrip(db, trip.id, 500), trip.name, t, 'comma');
  equal(shared.length, 2);
  deepEqual(shared[0], shared[1]);
});

test('本文のバイト（BOM・見出し・行・CRLF）', async () => {
  const { db, trip } = await setup();
  await addRecords(db, trip.id, 1, 'memo, "a"');
  await X.exportTripCsv(db, trip, t);
  equal(shared[0][1], '\uFEFF保存日時,記録日,旅行名,カテゴリー,メモ,状態,元通貨,元金額,換算金額(円),レート\r\n2026-12-01 03:00:00,,ハワイ,未分類,"memo, ""a""0",候補,USD,10,1500,150\r\n');
});

test('本文のバイト：購入済み・分類あり・記録日あり・円以外の基準通貨・端数のレート', async () => {
  const { db, trip } = await setup();
  await db.runAsync("UPDATE trips SET target_currency = 'USD' WHERE id = ?", trip.id);
  await H.insertHistory(db, { currency: 'KRW', foreign_amount: 12345.5, jpy_amount: 8.915, rate_used: 0.000722, trip_id: trip.id });
  await db.runAsync(
    "UPDATE conversion_history SET created_at = '2026-12-01 03:00:00', entry_date = '2026-11-30', category = 'food', is_purchased = 1, memo = 'lunch'",
  );
  await X.exportTripCsv(db, trip, t);
  equal(shared[0][1], '\uFEFF保存日時,記録日,旅行名,カテゴリー,メモ,状態,元通貨,元金額,換算金額,換算通貨,レート\r\n2026-12-01 03:00:00,2026-11-30,ハワイ,食事,lunch,購入済み,KRW,12345.5,8.915,USD,0.000722\r\n');
});

test('ファイル名の日付は端末のローカル日付（UTC へ寄せない）', async (context) => {
  const { db, trip } = await setup();
  await addRecords(db, trip.id, 1, 'm');
  process.env.TZ = 'Asia/Tokyo';
  context.after(() => { process.env.TZ = 'UTC'; });
  context.mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-31T20:00:00.000Z') });
  await X.exportTripCsv(db, trip, t);
  ok(shared[0][0].includes('2027-01-01'), shared[0][0]);
});

test('読み取りは上限なし（LIMIT に負の値を渡す）', async () => {
  const calls = [];
  const db = { getAllAsync: async (sql, ...params) => { calls.push({ sql, params }); return []; } };
  await X.exportTripCsv(db, { id: 7, name: 'x' }, t);
  equal(calls.length, 1);
  ok(/WHERE trip_id = \? ORDER BY created_at DESC LIMIT \?$/.test(calls[0].sql), calls[0].sql);
  deepEqual(calls[0].params, [7, -1]);
});

test('形式は画面と同じ決め方：公開フラグが真なら端末の選び、偽なら comma', async () => {
  const { db, trip } = await setup();
  await addRecords(db, trip.id, 1, 'm');
  globalThis.__kvValue = 'semicolon';
  await X.exportTripCsv(db, trip, t);
  globalThis.__setRegional(true);
  await X.exportTripCsv(db, trip, t);
  ok(shared[0][1].includes('保存日時,記録日'));
  ok(shared[1][1].includes('保存日時;記録日'));
});

test('読み取り・組み立て・共有の失敗は投げずに error。共有できない環境はそのまま返す', async (context) => {
  const warn = console.warn;
  console.warn = () => {};
  context.after(() => { console.warn = warn; });
  const { db, trip } = await setup();
  await addRecords(db, trip.id, 1, 'm');
  const broken = { getAllAsync: async () => { throw new Error('read'); } };
  deepEqual(await X.exportTripCsv(broken, trip, t), { status: 'error' });
  equal(shared.length, 0, '読めない時は何も渡さない');
  globalThis.__share = async () => { throw new Error('share'); };
  deepEqual(await X.exportTripCsv(db, trip, t), { status: 'error' });
  deepEqual(await X.shareHistoryCsv([null], trip.name, t, 'comma'), { status: 'error' });
  globalThis.__share = async () => ({ status: 'unavailable' });
  deepEqual(await X.exportTripCsv(db, trip, t), { status: 'unavailable' });
});

test('静的：データ管理は読み込み済みの行を渡す（全件の読み直しに替えない）', () => {
  const screen = readFileSync(new URL('../app/data-management.tsx', import.meta.url), 'utf8');
  ok(screen.includes('const result = await shareHistoryCsv(history, activeTrip.name, t, format);'));
  ok(!screen.includes('exportTripCsv') && !screen.includes('buildHistoryCsv'));
});
