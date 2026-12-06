/**
 * W-07 独立検品の新中-1・新小-3・新小-4：記録を1件保存する流れ（`history-save-flow.ts` の `saveHistoryEntry`＝`addEntry` の本体）を、
 * **版 7 と版 8 の node:sqlite の本物の DB で、本物の関数をそのまま実行**して確かめる。試験の中に保存の流れの写しを置かない
 * （順番の比べ元の「`4f64935` と同じ組み立て」だけは、await の数を数える試験の比べ元として別に持つ）。
 *
 * 確かめるもの
 *   ① 保存された行の全列と型（`foreign_amount`・`jpy_amount`・`rate_used`・通貨・旅行・メモ・画像・購入・分類・出所の4列）
 *   ② 版 7 の保存が `4f64935`・`1d50ebd` と同じ：INSERT の文・引数の並び・SQL の発行の順・基準通貨の確認と INSERT の間の await の数
 *   ③ 無料の上限で止まる・基準通貨が変わっていた時に止まる・列の確認が失敗しても保存できる（失敗の数を数える）・例外の時の戻り値と直列化の印
 *   ④ `insertHistory(` の呼び手が `history-save-flow.ts` の中だけ（`saveHistoryEntry` と、H-X25 5-B の B5 が足した `saveHistoryEntryToTrip` の1つずつ。`v8Columns` を渡してよいのはここだけ）
 *
 * 確かめない範囲：hook（`use-history.ts`）を React として動かさない。hook が依存を結ぶ所は構文木で固定する。
 */
import { deepEqual, equal, ok, rejects } from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { register } from 'node:module';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

globalThis.__DEV__ = false;
register('../../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const { openExpoSqliteCompat } = await import('../../../tools/store-assets/engine/fixtures/expo-sqlite-node.mjs');
const { migrateDatabase } = await import('../schema.ts');
const T = await import('./trips.ts');
const H = await import('./history.ts');
const FLOW = await import('./history-save-flow.ts');
const CORE = await import('../../hooks/use-history-core.ts');
const { TripHomeCurrencyChangedError } = await import('./trips-core.ts');
const { canSaveEntry, FREE_LIMITS } = await import('../../config/limits.ts');
const ts = (await import('typescript')).default;

const FETCHED = '2026-12-03T06:10:00.000Z';
const MANUAL = { source: 'manual', date: null, provider: null, fetchedAt: null };
const NONE = { source: 'none', date: null, provider: null, fetchedAt: null };
const AUTO = { source: 'auto', date: '2026-12-02', provider: 'frankfurter', fetchedAt: FETCHED };
const HEAD_INSERT_SQL = `INSERT INTO conversion_history (currency, foreign_amount, jpy_amount, rate_used, trip_id, memo, image_uri, is_purchased, purchased_at, category)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;
const V8_INSERT_SQL = `INSERT INTO conversion_history (currency, foreign_amount, jpy_amount, rate_used, trip_id, memo, image_uri, is_purchased, purchased_at, category, rate_source, rate_date, rate_provider, rate_fetched_at, created_at, created_utc_offset_min, created_time_zone)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;
const PRAGMA = 'PRAGMA table_info(conversion_history)';
const one = (s) => s.replace(/\s+/g, ' ').trim();

async function newDb(v8, home = 'JPY') {
  const db = openExpoSqliteCompat(':memory:');
  await migrateDatabase(db, v8 ? { allowV8: true } : undefined);
  const id = await T.insertTrip(db, { name: 't', budget_jpy: 0, base_currency: 'USD', target_currency: home, manual_rate: 150 });
  return { db, tripId: id };
}

/** 呼ぶたびの SQL（文と引数）を残す */
function record(db) {
  const log = [];
  for (const name of ['runAsync', 'getFirstAsync', 'getAllAsync']) {
    const orig = db[name].bind(db);
    db[name] = (sql, ...rest) => {
      log.push({ sql: one(String(sql)), args: rest });
      return orig(sql, ...rest);
    };
  }
  return log;
}

/** 本物の依存の渡し方（hook と同じ形）。`events` に store・再読み込みの呼び出しを残す */
function makeDeps(db, { isPro = false, events = [] } = {}) {
  return {
    deps: {
      db,
      canSave: (count) => canSaveEntry(isPro, count),
      saving: { current: false },
      setActiveTrip: (trip) => events.push(['setActiveTrip', trip.id, trip.target_currency]),
      reloadAfterWrite: async () => { events.push(['reload']); },
    },
    events,
  };
}

const trip = (tripId, home = 'JPY') => ({ id: tripId, target_currency: home });
const input = (over = {}) => ({
  currency: 'USD', foreignAmount: 10.5, jpyAmount: 1600.25, rateUsed: 152.5,
  memo: 'メモ', imageUri: 'file:///a.jpg', isPurchased: true, category: 'food', expectedHome: 'JPY', provenance: MANUAL, ...over,
});
const rows = async (db) => (await db.getAllAsync('SELECT * FROM conversion_history ORDER BY id')).map((r) => ({ ...r }));
const PROV = ['rate_source', 'rate_date', 'rate_provider', 'rate_fetched_at'];

/* ───────────── ① 保存された行の全列と型 ───────────── */

test('① 版 7：保存された行の全列と型（金額を取り違えない）。出所の列は無い。保存の後に再読み込みが1回', async () => {
  for (const prov of [MANUAL, NONE, AUTO, undefined]) {
    const { db, tripId } = await newDb(false);
    const { deps, events } = makeDeps(db);
    const r = await FLOW.saveHistoryEntry(deps, trip(tripId), input({ provenance: prov }));
    deepEqual(r, { blocked: false });
    const [row] = await rows(db);
    equal(typeof row.id, 'number');
    deepEqual(
      [row.currency, row.foreign_amount, row.jpy_amount, row.rate_used, row.trip_id, row.memo, row.image_uri, row.is_purchased, row.category],
      ['USD', 10.5, 1600.25, 152.5, tripId, 'メモ', 'file:///a.jpg', 1, 'food'],
    );
    for (const k of ['foreign_amount', 'jpy_amount', 'rate_used']) equal(typeof row[k], 'number', k);
    equal(typeof row.purchased_at, 'string');
    equal(typeof row.created_at, 'string');
    for (const k of PROV) equal(k in row, false, `版 7 の行に ${k} の列が無い`);
    deepEqual(events, [['reload']]);
    equal(deps.saving.current, false);
  }
});

test('① 版 8：保存された行の全列と型・出所の4列（auto・manual・none・渡さない＝NULL）', async () => {
  const cases = [
    [AUTO, ['auto', '2026-12-02', 'frankfurter', FETCHED]],
    [MANUAL, ['manual', null, null, null]],
    [NONE, ['none', null, null, null]],
    [undefined, [null, null, null, null]],
  ];
  for (const [prov, want] of cases) {
    const { db, tripId } = await newDb(true);
    const { deps } = makeDeps(db);
    await FLOW.saveHistoryEntry(deps, trip(tripId), input({ provenance: prov, memo: undefined, imageUri: undefined, isPurchased: false, category: null }));
    const [row] = await rows(db);
    deepEqual(PROV.map((k) => row[k]), want);
    deepEqual(
      [row.currency, row.foreign_amount, row.jpy_amount, row.rate_used, row.trip_id, row.memo, row.image_uri, row.is_purchased, row.purchased_at, row.category],
      ['USD', 10.5, 1600.25, 152.5, tripId, null, null, 0, null, null],
    );
    if (want[0] === 'auto') for (const k of ['rate_date', 'rate_provider', 'rate_fetched_at']) equal(typeof row[k], 'string');
  }
});

/* ───────────── ② 版 7 の保存が 4f64935・1d50ebd と同じ ───────────── */

test('② 版 7：出所つきの保存の SQL の発行の順は PRAGMA → 件数 → 基準通貨 → INSERT。INSERT の文は HEAD と文字まで同じで、引数の並びも同じ', async () => {
  const { db, tripId } = await newDb(false);
  const log = record(db);
  const { deps } = makeDeps(db);
  await FLOW.saveHistoryEntry(deps, trip(tripId), input());
  equal(log.length, 4);
  equal(log[0].sql, PRAGMA);
  ok(/COUNT/i.test(log[1].sql) && /conversion_history/.test(log[1].sql), log[1].sql);
  ok(/target_currency/.test(log[2].sql) && /trips/.test(log[2].sql), log[2].sql);
  equal(log[3].sql, one(HEAD_INSERT_SQL));
  deepEqual(log[3].args.slice(0, 5), ['USD', 10.5, 1600.25, 152.5, tripId]);
  deepEqual(log[3].args.slice(5, 8), ['メモ', 'file:///a.jpg', 1]);
  equal(typeof log[3].args[8], 'string'); // purchased_at
  equal(log[3].args[9], 'food');
  equal(log[3].args.length, 10);
});

test('② 版 7：出所なしの保存は PRAGMA を流さない（件数 → 基準通貨 → INSERT の3文）。版 8 の出所つきは PRAGMA → 件数 → 基準通貨 → 17列の INSERT', async () => {
  const a = await newDb(false);
  const log = record(a.db);
  await FLOW.saveHistoryEntry(makeDeps(a.db).deps, trip(a.tripId), input({ provenance: undefined }));
  equal(log.length, 3);
  equal(log[2].sql, one(HEAD_INSERT_SQL));
  const b = await newDb(true);
  const log8 = record(b.db);
  await FLOW.saveHistoryEntry(makeDeps(b.db).deps, trip(b.tripId), input({ provenance: AUTO }));
  deepEqual(log8.map((e) => e.sql).filter((s) => s.startsWith('INSERT') || s.startsWith('PRAGMA')), [PRAGMA, one(V8_INSERT_SQL)]);
  equal(log8[0].sql, PRAGMA);
  deepEqual(log8[3].args.slice(10, 14), ['auto', '2026-12-02', 'frankfurter', FETCHED]);
  equal(log8[3].args.length, 17, '元の10＋出所の4＋created_at・時差・名前（H-X18）');
});

/** `4f64935` と同じ組み立て（比べ元）：件数 → 基準通貨 → HEAD の INSERT。列の確認も出所も無い */
async function referenceFlow(db, tripId, inp) {
  const old = async () => {
    await db.runAsync(
      HEAD_INSERT_SQL,
      inp.currency, inp.foreignAmount, inp.jpyAmount, inp.rateUsed, tripId, inp.memo ?? null, inp.imageUri ?? null,
      inp.isPurchased ? 1 : 0, inp.isPurchased ? '2026-12-03 00:00:00' : null, inp.category ?? null,
    );
  };
  return CORE.runSaveEntryFlow(
    {
      countForTrip: () => H.getHistoryCountForTrip(db, tripId),
      canSave: () => true,
      readTripHome: () => T.getTripHomeCurrency(db, tripId),
      insert: old,
      onHomeChanged: async () => {},
    },
    { expectedHome: inp.expectedHome, activeTripHome: 'JPY', whenTripMissing: 'reject' },
  );
}

/**
 * 基準通貨の読み直し（SF4）の SQL を呼んでから INSERT を呼ぶまでの、マイクロタスクの段数。
 * 数え方：保存を始める前から「1回進むごとに数を1増やす」マイクロタスクの列を回し、2つの SQL を呼んだ時の数の差を取る
 * （保存が macrotask を待つなら列が先に止まる＝差が大きくなる。上限 5000 で打ち切る）
 */
async function microtaskGap(run) {
  const { db, tripId } = await newDb(false);
  let ticks = 0;
  let stop = false;
  const pump = () => { ticks += 1; if (!stop && ticks < 5000) Promise.resolve().then(pump); };
  const marks = {};
  for (const name of ['runAsync', 'getFirstAsync']) {
    const orig = db[name].bind(db);
    db[name] = (sql, ...rest) => {
      const s = one(String(sql));
      if (/target_currency/.test(s) && /FROM trips/.test(s)) marks.home = ticks;
      if (s.startsWith('INSERT INTO conversion_history')) marks.insert = ticks;
      return orig(sql, ...rest);
    };
  }
  Promise.resolve().then(pump);
  await run(db, tripId);
  stop = true;
  return marks.insert - marks.home;
}

/** SF4 の SQL を呼んでから INSERT を呼ぶまでの間に、macrotask（setImmediate）が1回でも走ったか */
async function taskBreaks(run) {
  const { db, tripId } = await newDb(false);
  let broke = false;
  let armed = false;
  for (const name of ['runAsync', 'getFirstAsync']) {
    const orig = db[name].bind(db);
    db[name] = (sql, ...rest) => {
      const s = one(String(sql));
      if (/target_currency/.test(s) && /FROM trips/.test(s)) { armed = true; setImmediate(() => { if (armed) broke = true; }); }
      if (s.startsWith('INSERT INTO conversion_history')) armed = false;
      return orig(sql, ...rest);
    };
  }
  await run(db, tripId);
  return broke;
}

test('② 版 7：基準通貨の確認と INSERT の間の await の数（マイクロタスクの段数）と、タスクの切れ目が、`4f64935` の組み立てと同じ。出所つき・なしの両方', async () => {
  const inp = input();
  const refGap = await microtaskGap((db, tripId) => referenceFlow(db, tripId, inp));
  equal(refGap, 2, `比べ元（4f64935 の組み立て）の段数は 2 段 / ${refGap}`);
  const withProv = await microtaskGap((db, tripId) => FLOW.saveHistoryEntry(makeDeps(db).deps, trip(tripId), input()));
  const withoutProv = await microtaskGap((db, tripId) => FLOW.saveHistoryEntry(makeDeps(db).deps, trip(tripId), input({ provenance: undefined })));
  equal(withProv, refGap, `出所つき ${withProv} 段 / 比べ元 ${refGap} 段（await が増えた）`);
  equal(withoutProv, refGap, `出所なし ${withoutProv} 段 / 比べ元 ${refGap} 段`);
  equal(await taskBreaks((db, tripId) => referenceFlow(db, tripId, inp)), false);
  equal(await taskBreaks((db, tripId) => FLOW.saveHistoryEntry(makeDeps(db).deps, trip(tripId), input())), false, 'タスクの切れ目が入った');
  equal(await taskBreaks((db, tripId) => FLOW.saveHistoryEntry(makeDeps(db).deps, trip(tripId), input({ provenance: undefined }))), false);
});

test('② 版 7：この数え方は await の増加を検出できる（SF4 の後に await を1つ足した流れは段数が増える）', async () => {
  const refGap = await microtaskGap((db, tripId) => referenceFlow(db, tripId, input()));
  const slower = await microtaskGap(async (db, tripId) => {
    await CORE.runSaveEntryFlow(
      {
        countForTrip: () => H.getHistoryCountForTrip(db, tripId),
        canSave: () => true,
        readTripHome: () => T.getTripHomeCurrency(db, tripId),
        insert: async () => { await H.hasHistoryV8Columns(db); await H.insertHistory(db, { currency: 'USD', foreign_amount: 1, jpy_amount: 1, rate_used: 1, trip_id: tripId }, undefined, undefined, undefined, undefined, MANUAL, false); },
      },
      { expectedHome: 'JPY', activeTripHome: 'JPY', whenTripMissing: 'reject' },
    );
  });
  ok(slower > refGap, `${slower} > ${refGap}`);
  const broke = await taskBreaks(async (db, tripId) => {
    await CORE.runSaveEntryFlow(
      {
        countForTrip: () => H.getHistoryCountForTrip(db, tripId),
        canSave: () => true,
        readTripHome: () => T.getTripHomeCurrency(db, tripId),
        insert: async () => { await new Promise((r) => setImmediate(r)); await H.insertHistory(db, { currency: 'USD', foreign_amount: 1, jpy_amount: 1, rate_used: 1, trip_id: tripId }); },
      },
      { expectedHome: 'JPY', activeTripHome: 'JPY', whenTripMissing: 'reject' },
    );
  });
  equal(broke, true);
});

/* ───────────── ③ 上限・基準通貨・列の確認の失敗・例外 ───────────── */

test('③ 無料の上限で止まる：10件目までは保存でき、11件目は blocked（記録は増えない・再読み込みもしない・印は戻る）。Pro は止まらない', async () => {
  const { db, tripId } = await newDb(true);
  const { deps, events } = makeDeps(db, { isPro: false });
  for (let i = 0; i < FREE_LIMITS.saves; i++) deepEqual(await FLOW.saveHistoryEntry(deps, trip(tripId), input()), { blocked: false });
  equal((await rows(db)).length, FREE_LIMITS.saves);
  events.length = 0;
  deepEqual(await FLOW.saveHistoryEntry(deps, trip(tripId), input()), { blocked: true });
  equal((await rows(db)).length, FREE_LIMITS.saves);
  deepEqual(events, []);
  equal(deps.saving.current, false);
  const pro = makeDeps(db, { isPro: true });
  deepEqual(await FLOW.saveHistoryEntry(pro.deps, trip(tripId), input()), { blocked: false });
  equal((await rows(db)).length, FREE_LIMITS.saves + 1);
  // 件数は旅行ごと（別の旅行の記録は数えない）
  const other = await T.insertTrip(db, { name: 'o', budget_jpy: 0, base_currency: 'USD', target_currency: 'JPY', manual_rate: 150 });
  deepEqual(await FLOW.saveHistoryEntry(deps, trip(other), input()), { blocked: false });
});

test('③ 基準通貨が変わっていた時に止まる：記録は増えない・TripHomeCurrencyChangedError・store を読み直した行へ・印は戻る・再読み込みしない。行が無い時は missing', async () => {
  for (const v8 of [false, true]) {
    const { db, tripId } = await newDb(v8, 'JPY');
    const { deps, events } = makeDeps(db);
    // 画面が換算に使った基準通貨（KRW）と DB（JPY）が違う
    await rejects(FLOW.saveHistoryEntry(deps, trip(tripId, 'KRW'), input({ expectedHome: 'KRW' })), (e) => e instanceof TripHomeCurrencyChangedError && e.reason === 'changed');
    equal((await rows(db)).length, 0);
    deepEqual(events, [['setActiveTrip', tripId, 'JPY']]);
    equal(deps.saving.current, false);
    // 使用中の旅行の基準通貨は DB と同じ（JPY）でも、画面が換算に使った基準通貨（expectedHome＝KRW）が違えば止まる（expectedHome を無視しない）
    await rejects(FLOW.saveHistoryEntry(deps, trip(tripId, 'JPY'), input({ expectedHome: 'KRW' })), (e) => e instanceof TripHomeCurrencyChangedError && e.reason === 'changed');
    equal((await rows(db)).length, 0);
    // expectedHome を渡さなければ使用中の旅行の基準通貨と比べる
    events.length = 0;
    await rejects(FLOW.saveHistoryEntry(deps, trip(tripId, 'USD'), input({ expectedHome: undefined })), (e) => e.reason === 'changed');
    await FLOW.saveHistoryEntry(deps, trip(tripId, 'JPY'), input({ expectedHome: undefined }));
    equal((await rows(db)).length, 1);
    // 旅行の行が無い（消えた）
    await db.runAsync('DELETE FROM trips WHERE id = ?', tripId);
    await rejects(FLOW.saveHistoryEntry(deps, trip(tripId, 'JPY'), input()), (e) => e instanceof TripHomeCurrencyChangedError && e.reason === 'missing');
    equal((await rows(db)).length, 1);
    // store を読み直す処理が投げても、保存の拒否は変わらない
    const bad = makeDeps(db);
    bad.deps.setActiveTrip = () => { throw new Error('boom'); };
    const t2 = await T.insertTrip(db, { name: 't2', budget_jpy: 0, base_currency: 'USD', target_currency: 'JPY', manual_rate: 150 });
    const warn = console.warn;
    console.warn = () => {};
    try {
      await rejects(FLOW.saveHistoryEntry(bad.deps, trip(t2, 'KRW'), input({ expectedHome: 'KRW' })), (e) => e.reason === 'changed');
    } finally { console.warn = warn; }
  }
});

test('③ 列の確認（PRAGMA）が失敗しても保存できる（版 7・版 8・失敗の2通り）。失敗は数える（新小-3）。出所は書かれず10列の INSERT。次の保存でまた確かめる', async () => {
  for (const v8 of [false, true]) {
    for (const mode of ['reject', 'sync']) {
      const { db, tripId } = await newDb(v8);
      let fail = true;
      const orig = db.getAllAsync.bind(db);
      db.getAllAsync = (sql, ...r) => {
        if (fail && String(sql).startsWith('PRAGMA table_info(conversion_history)')) {
          if (mode === 'sync') throw new Error('disk I/O error');
          return Promise.reject(new Error('disk I/O error'));
        }
        return orig(sql, ...r);
      };
      const log = record(db);
      const { deps, events } = makeDeps(db);
      const before = H.getHistoryV8CheckFailureCount();
      deepEqual(await FLOW.saveHistoryEntry(deps, trip(tripId), input({ provenance: AUTO })), { blocked: false });
      equal(H.getHistoryV8CheckFailureCount(), before + 1, '失敗を1回数える');
      deepEqual(log.filter((e) => e.sql.startsWith('INSERT')).map((e) => e.sql), [one(HEAD_INSERT_SQL)]);
      const [row] = await rows(db);
      equal(row.foreign_amount, 10.5);
      if (v8) deepEqual(PROV.map((k) => row[k]), [null, null, null, null]);
      deepEqual(events, [['reload']]);
      // 失敗は覚えない：次の保存でまた確かめ、失敗が続けばまた数える
      await FLOW.saveHistoryEntry(deps, trip(tripId), input({ provenance: AUTO }));
      equal(H.getHistoryV8CheckFailureCount(), before + 2);
      // 直れば出所を書く（版 8）
      fail = false;
      await FLOW.saveHistoryEntry(deps, trip(tripId), input({ provenance: AUTO }));
      equal(H.getHistoryV8CheckFailureCount(), before + 2, '成功は数えない');
      const last = (await rows(db)).at(-1);
      if (v8) deepEqual(PROV.map((k) => last[k]), ['auto', '2026-12-02', 'frankfurter', FETCHED]);
    }
  }
});

test('③ 版 7 の PRAGMA の成功（列なし）は失敗に数えない。数を書き換える関数は公開しない', async () => {
  const { db, tripId } = await newDb(false);
  const before = H.getHistoryV8CheckFailureCount();
  await FLOW.saveHistoryEntry(makeDeps(db).deps, trip(tripId), input());
  equal(H.getHistoryV8CheckFailureCount(), before, '列が無い（版 7）のは失敗ではない');
  const src = readFileSync(new URL('./history.ts', import.meta.url), 'utf8');
  ok(!/export function (reset|set)\w*HistoryV8CheckFailure/.test(src), '数を書き換える関数を公開しない');
});

/** 列の確認を失敗させた DB（reject と同期 throw の2通り） */
function pragmaFailingDb(db, mode) {
  const orig = db.getAllAsync.bind(db);
  db.getAllAsync = (sql, ...r) => {
    if (String(sql).startsWith('PRAGMA table_info(conversion_history)')) {
      if (mode === 'sync') throw new Error('disk I/O error');
      return Promise.reject(new Error('disk I/O error'));
    }
    return orig(sql, ...r);
  };
  return db;
}
let freshSeq = 0;
/** 失敗の数が0の新しい history.ts（モジュールの数は「プロセスで最初の失敗」を見るため、試験ごとに作り直す） */
const freshHistory = () => import(`./history.ts?fresh=${(freshSeq += 1)}`);

test('③ 警告（新小-B）：失敗を実際に起こして、__DEV__ が偽なら0回・未定義でも0回・真なら最初の1回だけ。文は固定の文字列だけ（引数1つ・DB や内容を足さない）', async () => {
  const warns = async (devValue, failures, mode = 'reject') => {
    const mod = await freshHistory();
    const { db } = await newDb(true);
    pragmaFailingDb(db, mode);
    const lines = [];
    const w = console.warn;
    const d = globalThis.__DEV__;
    console.warn = (...a) => lines.push(a);
    if (devValue === 'undef') delete globalThis.__DEV__; else globalThis.__DEV__ = devValue;
    try {
      for (let i = 0; i < failures; i++) equal(await mod.hasHistoryV8Columns(db), false);
    } finally { console.warn = w; globalThis.__DEV__ = d; }
    equal(mod.getHistoryV8CheckFailureCount(), failures, '失敗は __DEV__ に関係なく数える');
    return lines;
  };
  deepEqual(await warns(false, 3), [], '本番（__DEV__ が偽）では出さない');
  deepEqual(await warns('undef', 3), [], '__DEV__ が無い環境でも出さない');
  for (const mode of ['reject', 'sync']) {
    const lines = await warns(true, 3, mode);
    equal(lines.length, 1, '開発では最初の1回だけ');
    equal(lines[0].length, 1, '引数は1つ（db・例外・内容を足さない）');
    equal(lines[0][0], '[history] v8 column check failed (saving without the rate source)');
  }
  // 成功は警告しない・数えない
  const mod = await freshHistory();
  const { db } = await newDb(true);
  globalThis.__DEV__ = true;
  const lines = [];
  const w = console.warn;
  console.warn = (...a) => lines.push(a);
  try { equal(await mod.hasHistoryV8Columns(db), true); } finally { console.warn = w; globalThis.__DEV__ = false; }
  deepEqual(lines, []);
  equal(mod.getHistoryV8CheckFailureCount(), 0);
});

test('③ 印を戻してから再読み込みする（新小-A）：再読み込みが呼ばれる時点で直列化の印は偽（再読み込みが終わるまで印を持つ変更を止める）。上限で止めた時・例外の時も印は偽で再読み込みしない', async () => {
  const { db, tripId } = await newDb(true);
  const { deps } = makeDeps(db);
  const seen = [];
  deps.reloadAfterWrite = async () => { seen.push(deps.saving.current); };
  await FLOW.saveHistoryEntry(deps, trip(tripId), input());
  deepEqual(seen, [false]);
  // 再読み込みの最中に来た次の保存は busy にならない
  deps.reloadAfterWrite = async () => {
    seen.push(deps.saving.current);
    if (seen.length === 2) deepEqual(await FLOW.saveHistoryEntry(deps, trip(tripId), input()), { blocked: false });
  };
  await FLOW.saveHistoryEntry(deps, trip(tripId), input());
  equal((await rows(db)).length, 3);
  deepEqual(seen.slice(0, 2), [false, false]);
});

test('③ 例外の時：insert が投げる・出所が不正・上位の SQL が失敗。例外は呼び手へ伝わり、記録は増えず、直列化の印は戻り、再読み込みしない。次の保存はできる', async () => {
  const { db, tripId } = await newDb(true);
  const { deps, events } = makeDeps(db);
  // 出所が不正（auto で日付なし）：書く前に投げる
  await rejects(FLOW.saveHistoryEntry(deps, trip(tripId), input({ provenance: { ...AUTO, date: null } })), /rate date/);
  equal((await rows(db)).length, 0);
  equal(deps.saving.current, false);
  // INSERT の SQL が失敗
  const orig = db.runAsync.bind(db);
  db.runAsync = (sql, ...r) => (String(sql).startsWith('INSERT INTO conversion_history') ? Promise.reject(new Error('SQLITE_FULL')) : orig(sql, ...r));
  await rejects(FLOW.saveHistoryEntry(deps, trip(tripId), input()), /SQLITE_FULL/);
  equal(deps.saving.current, false);
  deepEqual(events, [], '書けなかった時は再読み込みしない');
  db.runAsync = orig;
  deepEqual(await FLOW.saveHistoryEntry(deps, trip(tripId), input()), { blocked: false });
  equal((await rows(db)).length, 1);
  // 件数の SQL が失敗
  const origFirst = db.getFirstAsync.bind(db);
  db.getFirstAsync = () => Promise.reject(new Error('locked'));
  await rejects(FLOW.saveHistoryEntry(deps, trip(tripId), input()), /locked/);
  equal(deps.saving.current, false);
  db.getFirstAsync = origFirst;
});

test('③ 直列化と旅行なし：旅行が無ければ何も書かず {blocked:false}。実行中の呼び出しは DB に触れず busy。並行した2回目は busy で、記録は1件だけ', async () => {
  const { db, tripId } = await newDb(true);
  const log = record(db);
  const { deps, events } = makeDeps(db);
  deepEqual(await FLOW.saveHistoryEntry(deps, null, input()), { blocked: false });
  deepEqual(await FLOW.saveHistoryEntry(deps, undefined, input()), { blocked: false });
  deps.saving.current = true;
  deepEqual(await FLOW.saveHistoryEntry(deps, trip(tripId), input()), { blocked: false, busy: true });
  equal(log.length, 0, 'DB に触れない');
  equal(deps.saving.current, true, '他の保存の印を戻さない');
  deps.saving.current = false;
  const [a, b] = await Promise.all([FLOW.saveHistoryEntry(deps, trip(tripId), input()), FLOW.saveHistoryEntry(deps, trip(tripId), input())]);
  deepEqual([a, b], [{ blocked: false }, { blocked: false, busy: true }]);
  equal((await rows(db)).length, 1);
  deepEqual(events, [['reload']]);
});

/* ───────────── ④ 静的な固定 ───────────── */

const SRC_ROOT = fileURLToPath(new URL('../../', import.meta.url));
function srcFiles(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) srcFiles(full, out);
    else if (/\.(ts|tsx)$/.test(name) && !/\.test\./.test(name) && !/\.d\.ts$/.test(name)) out.push(full);
  }
  return out;
}
const printer = ts.createPrinter({ removeComments: true, newLine: ts.NewLineKind.LineFeed });
const norm = (s) => s.replace(/\s+/g, ' ').trim();
const parse = (text, name = 'x.ts') => ts.createSourceFile(name, text, ts.ScriptTarget.ES2022, true, name.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');
function calls(sf, name) {
  const out = [];
  const visit = (n) => {
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === name) out.push(n.arguments.map((a) => norm(printer.printNode(ts.EmitHint.Unspecified, a, sf))));
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}

const isHistoryModule = (spec) => spec === './history' || /(^|\/)queries\/history$/.test(spec);
/** insertHistory・hasHistoryV8Columns の名前が出てくる所を種類つきで集める（import・別名の import・名前空間の import・再 export・動的 import・呼び出し・プロパティ・文字列・宣言） */
function historyMentions(sf, rel) {
  const NAMES = new Set(['insertHistory', 'hasHistoryV8Columns']);
  const out = [];
  const visit = (n) => {
    if (ts.isImportDeclaration(n) && ts.isStringLiteral(n.moduleSpecifier) && isHistoryModule(n.moduleSpecifier.text)) {
      const nb = n.importClause?.namedBindings;
      if (nb && ts.isNamespaceImport(nb)) out.push(`${rel}:namespace-import`);
      if (n.importClause?.name) out.push(`${rel}:default-import`);
    }
    if (ts.isExportDeclaration(n) && n.moduleSpecifier && ts.isStringLiteral(n.moduleSpecifier) && isHistoryModule(n.moduleSpecifier.text)) {
      out.push(`${rel}:re-export${n.exportClause ? '' : '-all'}`);
    }
    if (ts.isCallExpression(n) && n.expression.kind === ts.SyntaxKind.ImportKeyword && ts.isStringLiteralLike(n.arguments[0] ?? n) && isHistoryModule(n.arguments[0]?.text ?? '')) out.push(`${rel}:dynamic-import`);
    if (ts.isIdentifier(n) && NAMES.has(n.text)) {
      const p = n.parent;
      let kind = 'other';
      if (ts.isImportSpecifier(p)) kind = p.propertyName ? 'import-alias' : 'import';
      else if (ts.isExportSpecifier(p)) kind = 'export';
      else if (ts.isCallExpression(p) && p.expression === n) kind = 'call';
      else if (ts.isFunctionDeclaration(p) && p.name === n) kind = 'declaration';
      else if (ts.isPropertyAccessExpression(p) && p.name === n) kind = 'property';
      out.push(`${rel}:${n.text}:${kind}`);
    }
    if (ts.isStringLiteralLike(n) && NAMES.has(n.text) && !ts.isImportSpecifier(n.parent)) out.push(`${rel}:${n.text}:string`);
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}

test('④（静的）insertHistory・hasHistoryV8Columns の呼び手は history-save-flow.ts の中だけ（saveHistoryEntry と saveHistoryEntryToTrip の1つずつ）。名前空間の import・別名の import・再 export・動的 import・プロパティ参照・文字列の参照も無い（v8Columns を渡すのはここだけ）', () => {
  const found = [];
  for (const file of srcFiles(SRC_ROOT)) {
    const rel = relative(SRC_ROOT, file).split(sep).join('/');
    found.push(...historyMentions(parse(readFileSync(file, 'utf8'), file), rel));
  }
  // 呼び出しは2つずつ：saveHistoryEntry（addEntry の本体）と、H-X25 5-B（B5）の saveHistoryEntryToTrip（旅行を明示する別の入口）。他のファイルには無い
  deepEqual(found.sort(), [
    'db/queries/history-save-flow.ts:hasHistoryV8Columns:call',
    'db/queries/history-save-flow.ts:hasHistoryV8Columns:call',
    'db/queries/history-save-flow.ts:hasHistoryV8Columns:import',
    'db/queries/history-save-flow.ts:insertHistory:call',
    'db/queries/history-save-flow.ts:insertHistory:call',
    'db/queries/history-save-flow.ts:insertHistory:import',
    'db/queries/history.ts:hasHistoryV8Columns:call',
    'db/queries/history.ts:hasHistoryV8Columns:declaration',
    'db/queries/history.ts:insertHistory:declaration',
  ]);
  const flow = parse(read('./history-save-flow.ts'));
  const [args] = calls(flow, 'insertHistory');
  equal(args.length, 8);
  deepEqual(args.slice(2), ['input.memo', 'input.imageUri', 'input.isPurchased', 'input.category', 'input.provenance', 'v8Columns']);
  // 2つの関数のどちらにも、それぞれちょうど1回ずつ（`>= 1` に緩めない）
  deepEqual(calls(flow, 'hasHistoryV8Columns'), [['db'], ['db']]);
  const insideFn = (fnName, callee) => {
    const fn = flow.statements.find((s) => ts.isFunctionDeclaration(s) && s.name?.text === fnName);
    ok(fn, fnName);
    let n = 0;
    const visit = (x) => {
      if (ts.isCallExpression(x) && ts.isIdentifier(x.expression) && x.expression.text === callee) n += 1;
      ts.forEachChild(x, visit);
    };
    visit(fn.body);
    return n;
  };
  for (const fnName of ['saveHistoryEntry', 'saveHistoryEntryToTrip']) {
    equal(insideFn(fnName, 'insertHistory'), 1, `${fnName} の insertHistory`);
    equal(insideFn(fnName, 'hasHistoryV8Columns'), 1, `${fnName} の hasHistoryV8Columns`);
    equal(insideFn(fnName, 'runSaveEntryFlow'), 1, `${fnName} の runSaveEntryFlow`);
  }
  // 先頭の insertHistory の呼び出し（上の args）は saveHistoryEntry のもの（旅行を明示する関数はファイルの後ろ）
  ok(flow.text.indexOf('export async function saveHistoryEntry(') < flow.text.indexOf('export async function saveHistoryEntryToTrip('));
});

test('④（静的）呼び手の探し方の確認：名前空間・別名・再 export・動的 import・プロパティ・文字列の参照を、この探し方は見つける', () => {
  const probe = (code) => historyMentions(parse(code, 'x.ts'), 'x.ts');
  deepEqual(probe("import * as H from '@/db/queries/history'; H.insertHistory(db, e);"), ['x.ts:namespace-import', 'x.ts:insertHistory:property']);
  deepEqual(probe("import { insertHistory as ins } from './history'; ins(db, e);"), ['x.ts:insertHistory:import-alias']);
  deepEqual(probe("export { insertHistory } from '../queries/history';"), ['x.ts:re-export', 'x.ts:insertHistory:export']);
  deepEqual(probe("export * from '@/db/queries/history';"), ['x.ts:re-export-all']);
  deepEqual(probe("const m = await import('@/db/queries/history'); m['hasHistoryV8Columns'](db);"), ['x.ts:dynamic-import', 'x.ts:hasHistoryV8Columns:string']);
  deepEqual(probe("import { insertHistory } from '@/db/queries/history'; insertHistory(db, e);"), ['x.ts:insertHistory:import', 'x.ts:insertHistory:call']);
});

test('④（静的）hook の addEntry は saveHistoryEntry に依存と値を渡すだけ（引数を固定）。流れの組み立て・SQL・検査を hook の中に持たない', () => {
  const src = read('../../hooks/use-history.ts');
  const sf = parse(src, 'use-history.ts');
  const [args] = calls(sf, 'saveHistoryEntry');
  equal(args.length, 3);
  equal(
    args[0],
    norm(`{ db, canSave: (count) => canSaveEntry(isPro, count), saving: savingRef, setActiveTrip: (trip) => useTripStore.getState().setActiveTrip(trip), reloadAfterWrite, }`),
  );
  equal(args[1], 'activeTrip');
  equal(args[2], '{ currency, foreignAmount, jpyAmount, rateUsed, memo, imageUri, isPurchased, category, expectedHome, provenance }');
  const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  for (const word of ['insertHistory', 'hasHistoryV8Columns', 'runSaveEntryFlow', 'getTripHomeCurrency', 'savingRef.current']) ok(!code.includes(word), `hook に ${word} が残っている`);
  // 保存を呼ぶのは addEntry の1か所
  equal(calls(sf, 'saveHistoryEntry').length, 1);
});

test('④（静的）流れの本文：await の並び（列の確認 → 流れ → 再読み込み）・try/finally で印を戻す・例外を握らない・catch が無い', () => {
  const sf = parse(read('./history-save-flow.ts'));
  const fn = sf.statements.find((s) => ts.isFunctionDeclaration(s) && s.name?.text === 'saveHistoryEntry');
  ok(fn);
  const awaits = [];
  let hasCatch = false;
  const visit = (n) => {
    if (ts.isAwaitExpression(n) && ts.isCallExpression(n.expression)) {
      awaits.push(n.expression.expression.getText(sf));
      if (n.expression.expression.getText(sf) === 'runSaveEntryFlow') return;
    }
    if (ts.isCatchClause(n)) hasCatch = true;
    ts.forEachChild(n, visit);
  };
  visit(fn.body);
  deepEqual(awaits, ['hasHistoryV8Columns', 'runSaveEntryFlow', 'deps.reloadAfterWrite']);
  equal(hasCatch, false, '例外を握らない');
  const text = norm(printer.printNode(ts.EmitHint.Unspecified, fn.body, sf));
  ok(text.includes('const v8Columns = input.provenance === undefined ? undefined : await hasHistoryV8Columns(db);'));
  ok(text.includes('} finally { deps.saving.current = false; }'));
  ok(text.indexOf('hasHistoryV8Columns(db)') < text.indexOf('runSaveEntryFlow('));
  ok(text.indexOf('runSaveEntryFlow(') < text.indexOf('await deps.reloadAfterWrite()'));
  ok(text.includes("{ expectedHome: input.expectedHome, activeTripHome: activeTrip.target_currency, whenTripMissing: 'reject' }"));
  ok(text.includes('canSave: deps.canSave'));
  // insert の中の引数は入力の同じ名前の欄（金額の取り違えを止める）
  const [insertArgs] = calls(sf, 'insertHistory');
  equal(insertArgs[1], '{ currency: input.currency, foreign_amount: input.foreignAmount, jpy_amount: input.jpyAmount, rate_used: input.rateUsed, trip_id: tripId, }');
});
