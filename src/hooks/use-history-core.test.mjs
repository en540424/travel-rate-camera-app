/**
 * B2（W-05 独立検品の指摘）：保存の直前の確認（SF4）。`addEntry` の「件数の確認 → 旅行の基準通貨の読み直し → INSERT」の流れ
 * （`use-history-core.ts` の `runSaveEntryFlow`）を、本物の DB（`migrateDatabase`・`history.ts`・`trips.ts` を node:sqlite の上で実行）で確かめる。
 * - 基準通貨が食い違う時・旅行の行が読めない時：記録は1件も増えない（`TripHomeCurrencyChangedError`）
 * - 合う時：今までどおり1件増える。今の3つの保存の画面のふつうの保存（`expectedHome` を渡さない）は全部の旅行で通る
 * フックの本体（React）は動かせないので、フックが同じ関数・同じ依存を渡すことは静的に確かめる。
 */
import { deepEqual, equal, ok, rejects } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';

globalThis.__DEV__ = false;
register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const { openExpoSqliteCompat } = await import('../../tools/store-assets/engine/fixtures/expo-sqlite-node.mjs');
const { migrateDatabase } = await import('../db/schema.ts');
const H = await import('../db/queries/history.ts');
const T = await import('../db/queries/trips.ts');
const { runSaveEntryFlow } = await import('./use-history-core.ts');
const { TripHomeCurrencyChangedError } = await import('../db/queries/trips-core.ts');
const { canSaveEntry } = await import('../config/limits.ts');
const { CURRENCY_CODES } = await import('../constants/currencies.ts');

async function setup() {
  const db = openExpoSqliteCompat(':memory:');
  await migrateDatabase(db);
  return db;
}
const count = async (db) => (await db.getFirstAsync('SELECT COUNT(*) AS n FROM conversion_history')).n;

/** フックと同じ依存（本物の DB の関数）を作る */
function nativeDeps(db, tripId, { isPro = true, log = [], onHomeChanged } = {}) {
  return {
    countForTrip: () => { log.push('count'); return H.getHistoryCountForTrip(db, tripId); },
    canSave: (n) => canSaveEntry(isPro, n),
    readTripHome: () => { log.push('read'); return T.getTripHomeCurrency(db, tripId); },
    insert: () => {
      log.push('insert');
      return H.insertHistory(db, { currency: 'USD', foreign_amount: 10, jpy_amount: 1500, rate_used: 150, trip_id: tripId });
    },
    onHomeChanged,
  };
}
const TRIP = { name: 't', budget_jpy: 1000, base_currency: 'USD', manual_rate: 150 };

test('合う時：1件増える。順序は 件数 → 基準通貨の読み直し → INSERT', async () => {
  const db = await setup();
  const id = await T.insertTrip(db, { ...TRIP, target_currency: 'EUR' });
  const log = [];
  const r = await runSaveEntryFlow(nativeDeps(db, id, { log }), { expectedHome: 'EUR', activeTripHome: 'EUR', whenTripMissing: 'reject' });
  deepEqual(r, { blocked: false });
  equal(await count(db), 1);
  deepEqual(log, ['count', 'read', 'insert']);
});

test('expectedHome を渡さない呼び方（今の3つの保存の画面）：旅行の基準通貨が33通貨のどれでも1件増える', async () => {
  const db = await setup();
  let expected = 0;
  for (const home of CURRENCY_CODES) {
    const id = await T.insertTrip(db, { ...TRIP, target_currency: home, base_currency: home === 'USD' ? 'EUR' : 'USD' });
    await runSaveEntryFlow(nativeDeps(db, id), { expectedHome: undefined, activeTripHome: home, whenTripMissing: 'reject' });
    expected += 1;
    equal(await count(db), expected, home);
  }
});

test('expectedHome を渡さない呼び方：表に無い値の旅行（既存データ）も、画面が読んだ値と DB が同じなら通る（JPY と読んで比べる）', async () => {
  const db = await setup();
  const id = await T.insertTrip(db, TRIP);
  for (const raw of ['', 'xyz', 'jpy', ' USD']) {
    await db.runAsync('UPDATE trips SET target_currency = ? WHERE id = ?', raw, id);
    const before = await count(db);
    await runSaveEntryFlow(nativeDeps(db, id), { activeTripHome: raw, whenTripMissing: 'reject' });
    equal(await count(db), before + 1, JSON.stringify(raw));
  }
});

test('基準通貨が食い違う時：記録は1件も増えず TripHomeCurrencyChangedError（changed）。投げる前にストアの読み直しを呼ぶ', async () => {
  const db = await setup();
  const id = await T.insertTrip(db, { ...TRIP, target_currency: 'EUR' });
  const log = [];
  let refreshed = 0;
  const deps = nativeDeps(db, id, { log, onHomeChanged: () => { refreshed += 1; } });
  // 画面は USD で換算したが、DB は EUR
  await rejects(
    () => runSaveEntryFlow(deps, { expectedHome: 'USD', activeTripHome: 'USD', whenTripMissing: 'reject' }),
    (e) => e instanceof TripHomeCurrencyChangedError && e.code === 'trip_home_changed' && e.reason === 'changed',
  );
  equal(await count(db), 0);
  ok(!log.includes('insert'));
  equal(refreshed, 1);
  // expectedHome を渡さない呼び方でも、画面が持つ旅行（activeTripHome）と DB が違えば同じ
  await rejects(
    () => runSaveEntryFlow(nativeDeps(db, id), { activeTripHome: 'JPY', whenTripMissing: 'reject' }),
    (e) => e instanceof TripHomeCurrencyChangedError && e.reason === 'changed',
  );
  equal(await count(db), 0);
});

test('expectedHome を渡した時は、使用中の旅行の値ではなく expectedHome を DB と比べる', async () => {
  const db = await setup();
  const id = await T.insertTrip(db, { ...TRIP, target_currency: 'EUR' });
  // 画面が EUR で換算し（expectedHome）、ストアの旅行は古く USD のまま：通る
  await runSaveEntryFlow(nativeDeps(db, id), { expectedHome: 'EUR', activeTripHome: 'USD', whenTripMissing: 'reject' });
  equal(await count(db), 1);
  // 画面が USD で換算し、ストアの旅行が EUR：拒否
  await rejects(() => runSaveEntryFlow(nativeDeps(db, id), { expectedHome: 'USD', activeTripHome: 'EUR', whenTripMissing: 'reject' }), TripHomeCurrencyChangedError);
  equal(await count(db), 1);
});

test('基準通貨を DB で書き換えた後の保存：画面の値が古ければ拒否、同じ値に直せば通る（レートの更新では拒否しない）', async () => {
  const db = await setup();
  const id = await T.insertTrip(db, TRIP);
  await db.runAsync("UPDATE trips SET target_currency = 'KRW' WHERE id = ?", id);
  await rejects(() => runSaveEntryFlow(nativeDeps(db, id), { expectedHome: 'JPY', activeTripHome: 'JPY', whenTripMissing: 'reject' }), TripHomeCurrencyChangedError);
  equal(await count(db), 0);
  await db.runAsync('UPDATE trips SET manual_rate = 999 WHERE id = ?', id); // レートだけが変わった
  await runSaveEntryFlow(nativeDeps(db, id), { expectedHome: 'KRW', activeTripHome: 'KRW', whenTripMissing: 'reject' });
  equal(await count(db), 1);
});

test('旅行の行が読めない時（native）：記録は1件も増えず TripHomeCurrencyChangedError（missing）。ストアの読み直しは呼ばない', async () => {
  const db = await setup();
  let refreshed = 0;
  const deps = nativeDeps(db, 999, { onHomeChanged: () => { refreshed += 1; } });
  await rejects(
    () => runSaveEntryFlow(deps, { expectedHome: 'JPY', activeTripHome: 'JPY', whenTripMissing: 'reject' }),
    (e) => e instanceof TripHomeCurrencyChangedError && e.reason === 'missing',
  );
  equal(await count(db), 0);
  equal(refreshed, 0);
});

test('旅行の行が読めない時（Web：保存先が使えない環境は比べられないので止めない。今までの挙動）', async () => {
  const log = [];
  const deps = { countForTrip: () => 0, canSave: () => true, readTripHome: () => undefined, insert: () => { log.push('insert'); } };
  deepEqual(await runSaveEntryFlow(deps, { expectedHome: 'USD', activeTripHome: 'USD', whenTripMissing: 'allow' }), { blocked: false });
  deepEqual(log, ['insert']);
  // 行があって違う時は Web でも拒否
  await rejects(
    () => runSaveEntryFlow({ ...deps, readTripHome: () => 'EUR' }, { expectedHome: 'USD', activeTripHome: 'USD', whenTripMissing: 'allow' }),
    (e) => e instanceof TripHomeCurrencyChangedError && e.reason === 'changed',
  );
  equal(log.length, 1);
});

test('件数の上限：INSERT も基準通貨の読み直しもしない（無料版の上限は今までどおり）', async () => {
  const db = await setup();
  const id = await T.insertTrip(db, TRIP);
  const log = [];
  const r = await runSaveEntryFlow(
    { ...nativeDeps(db, id, { log }), canSave: () => false },
    { expectedHome: 'JPY', activeTripHome: 'JPY', whenTripMissing: 'reject' },
  );
  deepEqual(r, { blocked: true });
  deepEqual(log, ['count']);
  equal(await count(db), 0);
});

test('onHomeChanged が投げても、保存の拒否は変わらない（記録は増えない）', async () => {
  const db = await setup();
  const id = await T.insertTrip(db, { ...TRIP, target_currency: 'EUR' });
  const warn = console.warn;
  console.warn = () => {};
  try {
    await rejects(
      () => runSaveEntryFlow(nativeDeps(db, id, { onHomeChanged: () => { throw new Error('store'); } }), { expectedHome: 'USD', activeTripHome: 'USD', whenTripMissing: 'reject' }),
      TripHomeCurrencyChangedError,
    );
  } finally {
    console.warn = warn;
  }
  equal(await count(db), 0);
});

/* ───────── 配線（フックは流れを自前で持たず、同じ関数・同じ依存を渡す） ───────── */
const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const strip = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/.*$/gm, '');

test('配線：Native・Web の addEntry は runSaveEntryFlow を呼び、比較・拒否・件数の判定を自前で持たない', () => {
  // native の組み立ては db/queries/history-save-flow.ts の saveHistoryEntry（hook は依存を結ぶだけ）。2つのファイルを合わせて見る。
  // H-X25 5-B（B5）が後ろに足した saveHistoryEntryToTrip（旅行を明示する別の入口。hook の addEntry は通らない）は、ここでは見ない（その規則は history-save-flow-hx25.test.mjs が固定する）
  const flowSrc = strip(read('../db/queries/history-save-flow.ts'));
  // 見るのは saveHistoryEntry の型と本文（`export interface HistorySaveDeps` から、旅行を明示する入口の依存の型の手前まで）。ファイル先頭の import（新しい入口が使うエラーの型を含む）は見ない
  const fromAt = flowSrc.indexOf('export interface HistorySaveDeps');
  const toTripAt = flowSrc.indexOf('export interface HistorySaveToTripDeps');
  ok(fromAt >= 0 && toTripAt > fromAt, 'saveHistoryEntry の範囲が見つからない');
  const native = strip(read('./use-history.ts')) + flowSrc.slice(fromAt, toTripAt);
  const web = strip(read('./use-history.web.ts'));
  for (const [name, src] of [['native', native], ['web', web]]) {
    equal((src.match(/runSaveEntryFlow\(/g) ?? []).length, 1, name);
    ok(!/checkHomeUnchanged|checkTripHomeBeforeSave|TripHomeCurrencyChangedError/.test(src), `${name}：比較・拒否をフックの中に書いている`);
    ok(/expectedHome(: input\.expectedHome)?, activeTripHome: activeTrip\.target_currency/.test(src), `${name}：expectedHome を渡さない呼び方の既定が使用中の旅行`);
  }
  ok(/whenTripMissing: 'reject'/.test(native) && /readTripHome: \(\) => getTripHomeCurrency\(db, tripId\)/.test(native));
  ok(/countForTrip: \(\) => getHistoryCountForTrip\(db, tripId\)/.test(native));
  ok(/whenTripMissing: 'allow'/.test(web));
  // INSERT は insert の依存の中だけ（流れの外で書かない）
  equal((native.match(/insertHistory\(/g) ?? []).length, 1);
  equal((web.match(/persistAll\(\[entry/g) ?? []).length, 1);
});

test('配線（SF4・Web）：Web のフックは旅行の基準通貨を localStorage の旅行から実際に読んで渡す（読まない依存に替えると落ちる）', () => {
  const web = strip(read('./use-history.web.ts'));
  // `readTripHome: () => undefined`（常に「旅行の行が読めない」）にすると、whenTripMissing: 'allow' で確認が黙って無効になる
  ok(
    /readTripHome: \(\) => loadTripHomes\(\)\.find\(\(t\) => t\.id === tripId\)\?\.target_currency,/.test(web),
    'Web：readTripHome が旅行の基準通貨（loadTripHomes() の target_currency）を読んでいない',
  );
  ok(!/readTripHome: \(\) => (undefined|null)[,\s]/.test(web), 'Web：readTripHome が常に「読めない」になっている');
  // 読む先（loadTripHomes）は localStorage の旅行から id と target_currency を引く（壊れた JSON は空）
  const fn = web.slice(web.indexOf('function loadTripHomes('));
  ok(fn.includes('tripHomesFromJson(') && fn.includes('localStorage.getItem('), 'loadTripHomes が localStorage の旅行を読んでいない');
  // 旅行の行がある時に違う基準通貨なら、Web でも保存しない（行が無い時だけ止めない）
  const nativeHasReject = /whenTripMissing: 'reject'/.test(strip(read('../db/queries/history-save-flow.ts')));
  ok(nativeHasReject && /whenTripMissing: 'allow'/.test(web));
});

test('Web の依存の組み方（旅行の行がある時）：違う基準通貨は保存しない・同じなら保存する・行が無い時だけ止めない', async () => {
  const log = [];
  const trips = [{ id: 1, target_currency: 'EUR' }];
  // Web のフックと同じ式の読み方（use-history.web.ts の readTripHome）
  const webDeps = (tripId) => ({
    countForTrip: () => 0,
    canSave: () => true,
    readTripHome: () => trips.find((t) => t.id === tripId)?.target_currency,
    insert: () => { log.push('insert'); },
  });
  await rejects(
    () => runSaveEntryFlow(webDeps(1), { expectedHome: 'USD', activeTripHome: 'USD', whenTripMissing: 'allow' }),
    (e) => e instanceof TripHomeCurrencyChangedError && e.reason === 'changed',
  );
  deepEqual(log, []);
  await runSaveEntryFlow(webDeps(1), { expectedHome: 'EUR', activeTripHome: 'EUR', whenTripMissing: 'allow' });
  await runSaveEntryFlow(webDeps(2), { expectedHome: 'USD', activeTripHome: 'USD', whenTripMissing: 'allow' });
  deepEqual(log, ['insert', 'insert']);
});

test('配線：core は DB・React・ストアを import しない', () => {
  const core = read('./use-history-core.ts');
  const imports = [...core.matchAll(/^import .* from '([^']+)'/gm)].map((m) => m[1]);
  deepEqual(imports, ['@/db/queries/trips-core']);
});
