/**
 * H-X25 5-B・B5：旅行を明示して記録を1件保存する流れ `saveHistoryEntryToTrip`（`history-save-flow.ts`）と、`insertHistory` の省略できる `entryDate`（買った日）の試験。
 * **版 7 と版 8 の node:sqlite の本物の DB で、本物の関数をそのまま実行する**（試験の中に保存の流れの写しを置かない。作り方は `history-save-flow-w07.test.mjs`・`history-local-time-hx18.test.mjs` と同じ）。
 * DB の保護領域：既存の `saveHistoryEntry`・`addEntry` の振る舞いは変えない（そちらは w07 の試験が固定する）。この試験は新しい入口だけを見る。
 *
 * 題の先頭の id は変異検査（`scripts/hx25-5b-save-mutation-check.mjs`）の `by`。
 *   B5-1  Pro × 終了した旅行 → 1行・trip_id は終了した旅行・再読み込みは1回（版 7・版 8）
 *   B5-2  全旅行の行（使用中の印・終了の印・自動のレートの列・手動のレート・更新日時まで）が前後で同じ。旅行の表へ書く SQL が流れない
 *   B5-3  Free × 終了した旅行（記録対象でない生きている旅行を含む）→ blocked・行0・件数も数えない。生きている旅行を読めなければ blocked（Pro は読まない）
 *   B5-4  Free × 記録中の旅行 → 今の件数の上限のまま（10件・11件目は blocked）。Pro は止まらない
 *   B5-5  基準通貨の食い違い → reject（'changed'）・store の setter（偽の依存で数える）が0回・旅行の行は変わらない
 *   B5-6  旅行の削除 → reject（'missing'）。Free でも blocked でなく reject（読み直しが判定より先）。読み直しと基準通貨の確認の間に消えても reject
 *   B5-7  entry_date が書かれる（同じ1つの INSERT）・省略なら NULL・形が違えば何も書かずに投げる。純粋な関数（形・暦・文の組み立て）
 *   B5-8  created_at・購入日時・時差・名前は保存した瞬間の端末の値（買った日を渡しても変わらない）
 *   B5-9  SQL の発行の順と文：省略した時は HEAD・V8 の文に文字まで同じ・引数の数も同じ。版 7 で出所なし → 今と同じ列。列の確認が失敗しても買った日は書かれる
 *   B5-10 ⑤基準通貨の確認と⑥INSERT の間の await の数（マイクロタスクの段数）とタスクの切れ目が、既存の保存の流れと同じ
 *   B5-11 直列化の印・busy・例外の時の後始末・再読み込みは印を戻した後
 *   B5-12 旅行の id が正の安全な整数でなければ DB に触れず reject（'missing'）
 *   B5-13 Free：判定の後に記録対象の旅行が終了しても（列の確認・件数・基準通貨の読み直しの直前）、'missing' で止まって1行も入らない。Pro は止まらない
 *   B5-S1〜S4 静的：store・旅行を書く関数を参照しない／await の並び・依存の形・理由・id の確認・再読み込みの位置／insertHistory の呼び方／entryDate の文の足し方
 *   B5-14 開発の Build（__DEV__=true）：別のファイル `history-save-flow-hx25-dev.test.mjs`（別のプロセスで __DEV__ を true にして読む）。Free が終了した旅行へ足せ、'missing' で落ちない
 *   止めた理由（reason）：'readOnly'（終了した旅行・記録対象でない旅行）・'unreadable'（生きている旅行を読めない＋警告1行）・'limit'（件数の上限）は B5-3・B5-4 が固定する
 *
 * 確かめない範囲：hook・画面（B6）。Free の「読むだけ」の判定の後〜⑤の間に旅行が終了した場合は、⑤が終了していない行だけを読んで 'missing' で止める（B5-13）。
 * 止められない限界（D1）：終了せずに記録対象が別の旅行へ入れ替わる場合（⑤は見ない）。⑤の読み取りの後〜INSERT は await が無く割り込めない（B5-10）。
 */
import { deepEqual, equal, ok, rejects, throws } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';

globalThis.__DEV__ = false;
register('../../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const { openExpoSqliteCompat } = await import('../../../tools/store-assets/engine/fixtures/expo-sqlite-node.mjs');
const { migrateDatabase } = await import('../schema.ts');
const T = await import('./trips.ts');
const H = await import('./history.ts');
const FLOW = await import('./history-save-flow.ts');
const CORE = await import('../../hooks/use-history-core.ts');
const EDC = await import('./history-entry-date-core.ts');
const { TripHomeCurrencyChangedError } = await import('./trips-core.ts');
const { canSaveEntry, FREE_LIMITS } = await import('../../config/limits.ts');
const ts = (await import('typescript')).default;

const FETCHED = '2026-12-03T06:10:00.000Z';
const MANUAL = { source: 'manual', date: null, provider: null, fetchedAt: null };
const AUTO = { source: 'auto', date: '2026-12-02', provider: 'frankfurter', fetchedAt: FETCHED };
const HEAD_INSERT_SQL = `INSERT INTO conversion_history (currency, foreign_amount, jpy_amount, rate_used, trip_id, memo, image_uri, is_purchased, purchased_at, category)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;
const V8_INSERT_SQL = `INSERT INTO conversion_history (currency, foreign_amount, jpy_amount, rate_used, trip_id, memo, image_uri, is_purchased, purchased_at, category, rate_source, rate_date, rate_provider, rate_fetched_at, created_at, created_utc_offset_min, created_time_zone)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;
const HEAD_DATED_SQL = `INSERT INTO conversion_history (currency, foreign_amount, jpy_amount, rate_used, trip_id, memo, image_uri, is_purchased, purchased_at, category, entry_date)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;
const V8_DATED_SQL = `INSERT INTO conversion_history (currency, foreign_amount, jpy_amount, rate_used, trip_id, memo, image_uri, is_purchased, purchased_at, category, rate_source, rate_date, rate_provider, rate_fetched_at, created_at, created_utc_offset_min, created_time_zone, entry_date)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;
const PRAGMA = 'PRAGMA table_info(conversion_history)';
const one = (s) => s.replace(/\s+/g, ' ').trim();
const val = (local, home, over = {}) => ({ rate: 152.37894736842105, local, home, date: '2026-12-02', provider: 'frankfurter', fetchedAt: FETCHED, ...over });

/**
 * 旅行の並び：ended（終了）・live（使用中・記録対象）・other（生きているが記録対象でない）。版 8 はさらに autoEnded（自動のレート・終了）・autoLive（自動のレート・生きている）。
 * 版 8 の自動の旅行は `rate_mode='auto'` と `auto_rate*` の6列を持つ（旅行の行が書き換えられていないことを、この列まで見る）
 */
async function newWorld(v8) {
  const db = openExpoSqliteCompat(':memory:');
  await migrateDatabase(db, v8 ? { allowV8: true } : undefined);
  const mk = (name, home = 'JPY') => T.insertTrip(db, { name, budget_jpy: 1000, base_currency: 'USD', target_currency: home, manual_rate: 150 });
  const w = { db, v8, ended: await mk('ended'), live: await mk('live'), other: await mk('other') };
  if (v8) {
    const auto = (name) => T.insertTrip(db, { name, budget_jpy: 1000, base_currency: 'USD', target_currency: 'JPY', manual_rate: 0, autoRate: val('USD', 'JPY') });
    w.autoEnded = await auto('auto-ended');
    w.autoLive = await auto('auto-live');
  }
  await T.setActiveTrip(db, w.live);
  await T.archiveTrip(db, w.ended);
  if (v8) await T.archiveTrip(db, w.autoEnded);
  return w;
}

const tripsSnapshot = (db) => db.getAllAsync('SELECT * FROM trips ORDER BY id').then((rs) => rs.map((r) => ({ ...r })));
const rows = async (db) => (await db.getAllAsync('SELECT * FROM conversion_history ORDER BY id')).map((r) => ({ ...r }));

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

/**
 * 新しい入口の依存（hook と同じ形）。**使用中の旅行の store に入れる関数（setActiveTrip）をわざと足す**：新しい入口はそれを呼ばない（呼ばれたら `events` に残る）。
 * 型には無い欄だが、実行時に渡されても呼ばれないことを見る
 */
function makeDeps(db, { isPro, events = [] }) {
  const reloadFlags = [];
  const deps = {
    db,
    isPro,
    canSave: (count) => canSaveEntry(isPro, count),
    saving: { current: false },
    // 再読み込みが呼ばれた時の直列化の印（印を戻した後なら false）を残す
    reloadAfterWrite: async () => { events.push(['reload']); reloadFlags.push(deps.saving.current); },
    setActiveTrip: (trip) => events.push(['setActiveTrip', trip.id]),
    onHomeChanged: () => events.push(['onHomeChanged']),
  };
  return { deps, events, reloadFlags };
}
const trip = (id, home = 'JPY') => ({ id, target_currency: home });
const input = (over = {}) => ({
  currency: 'USD', foreignAmount: 10.5, jpyAmount: 1600.25, rateUsed: 152.5,
  memo: 'メモ', imageUri: 'file:///a.jpg', isPurchased: true, category: 'food', expectedHome: 'JPY', provenance: MANUAL, ...over,
});
const insertsOf = (log) => log.filter((e) => e.sql.startsWith('INSERT INTO conversion_history'));
const PROV = ['rate_source', 'rate_date', 'rate_provider', 'rate_fetched_at'];

/* ───────────── B5-1 Pro × 終了した旅行 ───────────── */

test('B5-1 Pro × 終了した旅行：1行入り、trip_id は終了した旅行・値の全列と型は渡した通り・再読み込みは1回・印は戻る（版 7・版 8 × 出所あり・なし）', async () => {
  for (const v8 of [false, true]) {
    for (const prov of [MANUAL, undefined]) {
      const w = await newWorld(v8);
      const { deps, events } = makeDeps(w.db, { isPro: true });
      const r = await FLOW.saveHistoryEntryToTrip(deps, trip(w.ended), input({ provenance: prov }));
      deepEqual(r, { blocked: false });
      const all = await rows(w.db);
      equal(all.length, 1, `v8=${v8}`);
      const row = all[0];
      deepEqual(
        [row.currency, row.foreign_amount, row.jpy_amount, row.rate_used, row.trip_id, row.memo, row.image_uri, row.is_purchased, row.category],
        ['USD', 10.5, 1600.25, 152.5, w.ended, 'メモ', 'file:///a.jpg', 1, 'food'],
      );
      for (const k of ['foreign_amount', 'jpy_amount', 'rate_used']) equal(typeof row[k], 'number', k);
      equal(row.entry_date, null, 'entryDate を渡さなければ entry_date は NULL');
      if (v8 && prov !== undefined) deepEqual(PROV.map((k) => row[k]), ['manual', null, null, null]);
      deepEqual(events, [['reload']], 'store の setter も onHomeChanged も呼ばれない');
      equal(deps.saving.current, false);
    }
  }
});

test('B5-1 Pro は終了した旅行にも、生きているが使用中でない旅行にも、使用中の旅行にも足せる。件数の上限は無い（Pro）', async () => {
  for (const v8 of [false, true]) {
    const w = await newWorld(v8);
    const { deps } = makeDeps(w.db, { isPro: true });
    for (const id of [w.ended, w.other, w.live]) deepEqual(await FLOW.saveHistoryEntryToTrip(deps, trip(id), input()), { blocked: false });
    for (let i = 0; i < FREE_LIMITS.saves + 2; i++) deepEqual(await FLOW.saveHistoryEntryToTrip(deps, trip(w.ended), input()), { blocked: false });
    const perTrip = Object.fromEntries((await rows(w.db)).reduce((m, r) => m.set(r.trip_id, (m.get(r.trip_id) ?? 0) + 1), new Map()));
    deepEqual(perTrip, { [w.ended]: FREE_LIMITS.saves + 3, [w.other]: 1, [w.live]: 1 });
  }
});

/* ───────────── B5-2 旅行の行は書かない ───────────── */

test('B5-2 全旅行の行（is_active・archived_at・auto_rate*・rate_mode・manual_rate・updated_at まで）が、成功・blocked・reject のどの結果でも前後で同じ。旅行の表へ書く SQL は流れない', async () => {
  for (const v8 of [false, true]) {
    for (const scenario of ['pro-ended-ok', 'pro-autoEnded-ok', 'free-ended-blocked', 'free-live-ok', 'pro-mismatch-reject', 'free-deleted-reject']) {
      const w = await newWorld(v8);
      if (scenario === 'pro-autoEnded-ok' && !v8) continue;
      const isPro = scenario.startsWith('pro');
      const target = { 'pro-ended-ok': w.ended, 'pro-autoEnded-ok': w.autoEnded, 'free-ended-blocked': w.ended, 'free-live-ok': w.live, 'pro-mismatch-reject': w.ended, 'free-deleted-reject': w.live }[scenario];
      if (scenario === 'free-deleted-reject') await w.db.runAsync('DELETE FROM trips WHERE id = ?', target);
      const before = await tripsSnapshot(w.db);
      // 準備が空振りでないことの確認：終了した旅行は終了の印を持ち、版 8 の自動の旅行は自動の6列を持つ
      if (scenario !== 'free-deleted-reject') {
        const t = before.find((r) => r.id === target);
        equal(t.archived_at === null, target === w.live, `${scenario}：終了の印`);
        if (scenario === 'pro-autoEnded-ok') {
          equal(t.rate_mode, 'auto');
          equal(typeof t.auto_rate, 'number');
          equal(t.auto_rate_provider, 'frankfurter');
        }
      }
      const log = record(w.db);
      const { deps, events } = makeDeps(w.db, { isPro });
      const run = FLOW.saveHistoryEntryToTrip(deps, trip(target, scenario === 'pro-mismatch-reject' ? 'KRW' : 'JPY'), input({ expectedHome: scenario === 'pro-mismatch-reject' ? 'KRW' : 'JPY', entryDate: '2026-03-01' }));
      if (scenario.endsWith('reject')) await rejects(run, (e) => e instanceof TripHomeCurrencyChangedError);
      else await run;
      deepEqual(await tripsSnapshot(w.db), before, `${scenario}：旅行の行が変わった（v8=${v8}）`);
      const writes = log.filter((e) => /^\s*(INSERT|UPDATE|DELETE|REPLACE)/i.test(e.sql));
      ok(writes.every((e) => e.sql.startsWith('INSERT INTO conversion_history')), `${scenario}：書く SQL は記録の INSERT だけ（${writes.map((e) => e.sql.slice(0, 40)).join(' | ')}）`);
      ok(!log.some((e) => /\btrips\b/.test(e.sql) && /^\s*(INSERT|UPDATE|DELETE|REPLACE)/i.test(e.sql)), `${scenario}：旅行の表へ書く SQL`);
      equal(events.some((e) => e[0] === 'setActiveTrip'), false);
    }
  }
});

/* ───────────── B5-3 Free × 終了した旅行 ───────────── */

test('B5-3 Free × 終了した旅行 → { blocked: true }・行0・件数も数えない（判定が件数より前）・INSERT も流れない・再読み込みしない・印は戻る（版 7・版 8）', async () => {
  for (const v8 of [false, true]) {
    for (const shape of ['with-live-recording', 'no-live-trips', 'recording-is-other']) {
      const w = await newWorld(v8);
      if (shape === 'no-live-trips') for (const id of [w.live, w.other, ...(v8 ? [w.autoLive] : [])]) await T.archiveTrip(w.db, id);
      if (shape === 'recording-is-other') await T.archiveTrip(w.db, w.live);
      const log = record(w.db);
      const { deps, events } = makeDeps(w.db, { isPro: false });
      deepEqual(await FLOW.saveHistoryEntryToTrip(deps, trip(w.ended), input()), { blocked: true, reason: 'readOnly' }, `${shape} v8=${v8}`);
      equal((await rows(w.db)).length, 0);
      equal(insertsOf(log).length, 0);
      equal(log.filter((e) => /COUNT/i.test(e.sql)).length, 0, '件数を数える前に止まる');
      deepEqual(events, []);
      equal(deps.saving.current, false);
    }
  }
});

test('B5-3 Free は、生きていても記録対象でない旅行（Pro から戻った他の旅行）にも足せない。記録対象の旅行には足せる', async () => {
  for (const v8 of [false, true]) {
    const w = await newWorld(v8);
    const { deps } = makeDeps(w.db, { isPro: false });
    deepEqual(await FLOW.saveHistoryEntryToTrip(deps, trip(w.other), input()), { blocked: true, reason: 'readOnly' });
    if (v8) deepEqual(await FLOW.saveHistoryEntryToTrip(deps, trip(w.autoLive), input()), { blocked: true, reason: 'readOnly' });
    equal((await rows(w.db)).length, 0);
    deepEqual(await FLOW.saveHistoryEntryToTrip(deps, trip(w.live), input()), { blocked: false });
    equal((await rows(w.db)).length, 1);
  }
});

const UNREADABLE_WARN = '[saveHistoryEntryToTrip: live trips read failed]';

/** console.warn の呼び出し（引数のすべて）を残して fn を実行する */
async function withWarnSpy(fn) {
  const warns = [];
  const real = console.warn;
  console.warn = (...args) => { warns.push(args); };
  try {
    await fn(warns);
  } finally {
    console.warn = real;
  }
  return warns;
}

test('B5-3 Free：生きている旅行を読めなければ blocked（reason は unreadable・許す向きに倒さない）。警告は1回につき1行で、値・例外を出さない。Pro は生きている旅行を読まないので、同じ失敗でも止まらない・警告もない', async () => {
  await withWarnSpy(async (warns) => {
  for (const mode of ['reject', 'sync']) {
    warns.length = 0;
    const w = await newWorld(true);
    const failLive = () => {
      const orig = w.db.getAllAsync.bind(w.db);
      w.db.getAllAsync = (sql, ...r) => {
        if (/FROM trips WHERE archived_at IS NULL/.test(String(sql))) {
          if (mode === 'sync') throw new Error('disk I/O error');
          return Promise.reject(new Error('disk I/O error'));
        }
        return orig(sql, ...r);
      };
    };
    failLive();
    const free = makeDeps(w.db, { isPro: false });
    deepEqual(await FLOW.saveHistoryEntryToTrip(free.deps, trip(w.ended), input()), { blocked: true, reason: 'unreadable' }, `${mode}：終了した旅行`);
    deepEqual(await FLOW.saveHistoryEntryToTrip(free.deps, trip(w.live), input()), { blocked: true, reason: 'unreadable' }, `${mode}：記録対象の旅行でも、読めなければ止める`);
    deepEqual(warns, [[UNREADABLE_WARN], [UNREADABLE_WARN]], `${mode}：警告は止めた1回につき1行（引数は文字列1つだけ＝値も例外も出さない）`);
    ok(!/\d/.test(warns[0][0]), '警告に旅行の id などの値が入らない');
    equal((await rows(w.db)).length, 0);
    equal(free.deps.saving.current, false);
    deepEqual(free.events, []);
    const log = record(w.db);
    const pro = makeDeps(w.db, { isPro: true });
    deepEqual(await FLOW.saveHistoryEntryToTrip(pro.deps, trip(w.ended), input()), { blocked: false });
    equal(log.filter((e) => /archived_at IS NULL/.test(e.sql)).length, 0, 'Pro は生きている旅行を読まない');
    equal(warns.length, 2, 'Pro は警告を出さない');
    equal((await rows(w.db)).length, 1);
  }
  });
});

test('B5-3 止めた理由は3つ：readOnly（終了した旅行）・unreadable（生きている旅行を読めない）・limit（件数の上限）。保存できた時と busy には reason が付かず、警告は unreadable の時だけ', async () => {
  for (const v8 of [false, true]) {
    const warns = await withWarnSpy(async () => {
      const w = await newWorld(v8);
      const { deps } = makeDeps(w.db, { isPro: false });
      deepEqual(await FLOW.saveHistoryEntryToTrip(deps, trip(w.ended), input()), { blocked: true, reason: 'readOnly' });
      for (let i = 0; i < FREE_LIMITS.saves; i++) deepEqual(await FLOW.saveHistoryEntryToTrip(deps, trip(w.live), input()), { blocked: false });
      deepEqual(await FLOW.saveHistoryEntryToTrip(deps, trip(w.live), input()), { blocked: true, reason: 'limit' });
      deps.saving.current = true;
      deepEqual(await FLOW.saveHistoryEntryToTrip(deps, trip(w.live), input()), { blocked: false, busy: true });
      deps.saving.current = false;
      const orig = w.db.getAllAsync.bind(w.db);
      w.db.getAllAsync = (sql, ...r) => (/FROM trips WHERE archived_at IS NULL/.test(String(sql)) ? Promise.reject(new Error('disk I/O error')) : orig(sql, ...r));
      deepEqual(await FLOW.saveHistoryEntryToTrip(deps, trip(w.live), input()), { blocked: true, reason: 'unreadable' });
    });
    deepEqual(warns, [[UNREADABLE_WARN]], `v8=${v8}：警告は unreadable の1回だけ`);
  }
});

/* ───────────── B5-4 Free × 記録中の旅行は今のまま ───────────── */

test('B5-4 Free × 記録中の旅行：10件目までは保存でき、11件目は blocked（記録は増えない・再読み込みしない）。件数は旅行ごと（版 7・版 8）', async () => {
  for (const v8 of [false, true]) {
    const w = await newWorld(v8);
    const { deps, events } = makeDeps(w.db, { isPro: false });
    for (let i = 0; i < FREE_LIMITS.saves; i++) deepEqual(await FLOW.saveHistoryEntryToTrip(deps, trip(w.live), input()), { blocked: false });
    equal((await rows(w.db)).length, FREE_LIMITS.saves);
    events.length = 0;
    const log = record(w.db);
    deepEqual(await FLOW.saveHistoryEntryToTrip(deps, trip(w.live), input()), { blocked: true, reason: 'limit' });
    equal((await rows(w.db)).length, FREE_LIMITS.saves);
    equal(insertsOf(log).length, 0);
    ok(log.some((e) => /COUNT/i.test(e.sql)), '上限は件数を数えて止める');
    deepEqual(events, []);
    equal(deps.saving.current, false);
    // 終了した旅行の記録は、記録対象の旅行の件数に数えない（Pro で足した記録がある場合）
    const pro = makeDeps(w.db, { isPro: true });
    for (let i = 0; i < FREE_LIMITS.saves + 3; i++) await FLOW.saveHistoryEntryToTrip(pro.deps, trip(w.ended), input());
    deepEqual(await FLOW.saveHistoryEntryToTrip(deps, trip(w.live), input()), { blocked: true, reason: 'limit' }, '記録対象の旅行は10件のまま');
    equal((await rows(w.db)).filter((r) => r.trip_id === w.live).length, FREE_LIMITS.saves);
  }
});

/* ───────────── B5-5 基準通貨の食い違い ───────────── */

test('B5-5 基準通貨の食い違い → TripHomeCurrencyChangedError("changed")・行0・store の setter は0回・旅行の行は変わらない・再読み込みしない・印は戻る（Pro × 終了した旅行・Free × 記録対象）', async () => {
  for (const v8 of [false, true]) {
    for (const [isPro, pick] of [[true, 'ended'], [false, 'live']]) {
      const w = await newWorld(v8);
      const target = w[pick];
      const before = await tripsSnapshot(w.db);
      const { deps, events } = makeDeps(w.db, { isPro });
      // 画面が換算に使った基準通貨（KRW）と DB（JPY）が違う
      await rejects(FLOW.saveHistoryEntryToTrip(deps, trip(target, 'KRW'), input({ expectedHome: 'KRW' })), (e) => e instanceof TripHomeCurrencyChangedError && e.reason === 'changed');
      // 旅行の既定の基準通貨（USD）が DB と違う（expectedHome を渡さない）：読み直した行の値で置き換えない（置き換えると確認が常に通る）
      await rejects(FLOW.saveHistoryEntryToTrip(deps, trip(target, 'USD'), input({ expectedHome: undefined })), (e) => e.reason === 'changed');
      // 旅行の既定が DB と同じでも、expectedHome が違えば止まる（expectedHome を無視しない）
      await rejects(FLOW.saveHistoryEntryToTrip(deps, trip(target, 'JPY'), input({ expectedHome: 'KRW' })), (e) => e.reason === 'changed');
      equal((await rows(w.db)).length, 0);
      deepEqual(events, [], 'store の setter・onHomeChanged・再読み込みのどれも呼ばれない');
      equal(deps.saving.current, false);
      deepEqual(await tripsSnapshot(w.db), before);
      // 食い違いが無ければ保存できる
      deepEqual(await FLOW.saveHistoryEntryToTrip(deps, trip(target, 'JPY'), input({ expectedHome: undefined })), { blocked: false });
      equal((await rows(w.db)).length, 1);
      deepEqual(events, [['reload']]);
    }
  }
});

test('B5-5 基準通貨が、旅行の読み直しと基準通貨の確認の間に変わっても止まる（確認は INSERT の直前の読み直し）。store には触れない', async () => {
  const w = await newWorld(false);
  const { deps, events } = makeDeps(w.db, { isPro: true });
  const orig = w.db.getFirstAsync.bind(w.db);
  w.db.getFirstAsync = (sql, ...r) => {
    // 件数を数える直前（旅行の読み直しの後）に、基準通貨を書き換える別の経路を再現する
    if (/COUNT/i.test(String(sql))) w.db._raw.exec(`UPDATE trips SET target_currency = 'KRW' WHERE id = ${w.ended}`);
    return orig(sql, ...r);
  };
  await rejects(FLOW.saveHistoryEntryToTrip(deps, trip(w.ended, 'JPY'), input()), (e) => e instanceof TripHomeCurrencyChangedError && e.reason === 'changed');
  equal((await rows(w.db)).length, 0);
  deepEqual(events, []);
});

/* ───────────── B5-6 旅行の削除 ───────────── */

test('B5-6 旅行が消えていれば reject（"missing"）。Pro も Free も blocked にならない（読み直しが Free の判定・件数より先）・行0・setter は0回', async () => {
  for (const v8 of [false, true]) {
    for (const isPro of [true, false]) {
      const w = await newWorld(v8);
      const target = isPro ? w.ended : w.live;
      // 消えた旅行に記録が残っている（旅行の削除は記録を消さない）：上限に当たっていても blocked でなく reject になる
      const filler = makeDeps(w.db, { isPro: true });
      for (let i = 0; i < FREE_LIMITS.saves; i++) await FLOW.saveHistoryEntryToTrip(filler.deps, trip(target), input());
      await w.db.runAsync('DELETE FROM trips WHERE id = ?', target);
      const before = (await rows(w.db)).length;
      const { deps, events } = makeDeps(w.db, { isPro });
      await rejects(FLOW.saveHistoryEntryToTrip(deps, trip(target), input()), (e) => e instanceof TripHomeCurrencyChangedError && e.reason === 'missing', `isPro=${isPro} v8=${v8}`);
      equal((await rows(w.db)).length, before);
      deepEqual(events, []);
      equal(deps.saving.current, false);
    }
  }
});

test('B5-6 旅行が、読み直しの後・基準通貨の確認の前に消えても reject（"missing"）。記録は増えない', async () => {
  for (const isPro of [true, false]) {
    const w = await newWorld(false);
    const target = isPro ? w.ended : w.live;
    const { deps, events } = makeDeps(w.db, { isPro });
    const orig = w.db.getFirstAsync.bind(w.db);
    w.db.getFirstAsync = (sql, ...r) => {
      if (/COUNT/i.test(String(sql))) w.db._raw.exec(`DELETE FROM trips WHERE id = ${target}`);
      return orig(sql, ...r);
    };
    await rejects(FLOW.saveHistoryEntryToTrip(deps, trip(target), input()), (e) => e instanceof TripHomeCurrencyChangedError && e.reason === 'missing');
    equal((await rows(w.db)).length, 0);
    deepEqual(events, []);
  }
});

/* ───────────── B5-7 entry_date（買った日） ───────────── */

test('B5-7 entry_date が同じ1つの INSERT で書かれる（版 7・版 8 × 出所あり・なし × 購入済み・候補）。省略すれば NULL。UPDATE は流れない', async () => {
  for (const v8 of [false, true]) {
    for (const prov of [MANUAL, undefined]) {
      for (const purchased of [true, false]) {
        const w = await newWorld(v8);
        const log = record(w.db);
        const { deps } = makeDeps(w.db, { isPro: true });
        await FLOW.saveHistoryEntryToTrip(deps, trip(w.ended), input({ provenance: prov, isPurchased: purchased, entryDate: '2026-03-01' }));
        await FLOW.saveHistoryEntryToTrip(deps, trip(w.ended), input({ provenance: prov, isPurchased: purchased }));
        const [dated, plain] = await rows(w.db);
        equal(dated.entry_date, '2026-03-01', `v8=${v8} prov=${prov?.source} purchased=${purchased}`);
        equal(plain.entry_date, null);
        // 買った日以外の欄は同じ（買った日を渡しても他の列を変えない）
        for (const k of ['currency', 'foreign_amount', 'jpy_amount', 'rate_used', 'trip_id', 'memo', 'image_uri', 'is_purchased', 'category', ...(v8 ? PROV : [])]) equal(dated[k], plain[k], k);
        equal(log.filter((e) => /^\s*UPDATE/i.test(e.sql)).length, 0, '買った日を UPDATE で書かない');
        equal(insertsOf(log).length, 2);
        equal(insertsOf(log)[0].sql.includes('entry_date'), true);
        equal(insertsOf(log)[1].sql.includes('entry_date'), false, '省略した時の文に entry_date は無い');
      }
    }
  }
});

test('B5-7 entry_date の形が正しくなければ何も書かずに投げる（暦に無い日・形の違う文字・文字でない値）。旅行の行・直列化の印は変わらない。実在する日は通る', async () => {
  const bad = ['2026-13-01', '2026-02-30', '2023-02-29', '2100-02-29', '2026-00-10', '2026-01-00', '2026-04-31', '2026-1-1', '26-01-01', '20260101', '2026/01/01', ' 2026-01-01', '2026-01-01 ', '2026-01-01T00:00:00', '2026-01-01\n', '', '０２６-01-01', '0000-01-01', null, 20260101, {}, [], ['2026-03-01'], true];
  const good = ['2024-02-29', '2000-02-29', '0001-01-01', '9999-12-31', '2026-12-07', '2026-01-31', '2026-04-30'];
  for (const v8 of [false, true]) {
    const w = await newWorld(v8);
    const before = await tripsSnapshot(w.db);
    const { deps, events } = makeDeps(w.db, { isPro: true });
    for (const value of bad) {
      await rejects(FLOW.saveHistoryEntryToTrip(deps, trip(w.ended), input({ entryDate: value })), /entry_date/, JSON.stringify(value));
      equal(deps.saving.current, false);
    }
    equal((await rows(w.db)).length, 0, '1行も書かれない');
    deepEqual(events, []);
    deepEqual(await tripsSnapshot(w.db), before);
    for (const value of good) await FLOW.saveHistoryEntryToTrip(deps, trip(w.ended), input({ entryDate: value }));
    deepEqual((await rows(w.db)).map((r) => r.entry_date), good);
  }
});

test('B5-7 insertHistory を直接呼んでも同じ：entryDate を渡した時だけ列が増え、形が違えば書く前に投げる（出所の検査と同じく同期。await の前）', async () => {
  const w = await newWorld(true);
  const entry = { currency: 'USD', foreign_amount: 1, jpy_amount: 150, rate_used: 150, trip_id: w.ended };
  await H.insertHistory(w.db, entry, undefined, undefined, undefined, undefined, undefined, undefined, '2026-03-01');
  await H.insertHistory(w.db, entry, undefined, undefined, undefined, undefined, MANUAL, true, '2026-03-02');
  await H.insertHistory(w.db, entry, undefined, undefined, undefined, undefined, MANUAL, false, '2026-03-03');
  await H.insertHistory(w.db, entry);
  deepEqual((await rows(w.db)).map((r) => r.entry_date), ['2026-03-01', '2026-03-02', '2026-03-03', null]);
  await rejects(H.insertHistory(w.db, entry, undefined, undefined, undefined, undefined, MANUAL, true, '2026-02-30'), /entry_date/);
  equal((await rows(w.db)).length, 4);
});

test('B5-7 純粋な関数：normalizeEntryDate（形と暦）・withEntryDateColumn（列と ? を末尾に1つずつ・形が違う文は投げる・省略なら文字まで同じ）・entryDateParams', () => {
  for (const v of ['2024-02-29', '2000-02-29', '2026-12-31', '0001-01-01']) equal(EDC.normalizeEntryDate(v), v);
  for (const v of ['1900-02-29', '2026-02-29', '2026-06-31', '2026-13-01', '2026-00-01', '2026-01-32', '0000-01-01', '2026-1-1', '2026-01-01Z', undefined, null, 5, ['2026-03-01']]) equal(EDC.normalizeEntryDate(v), null, String(v));
  equal(EDC.assertEntryDate('2026-12-07'), '2026-12-07');
  throws(() => EDC.assertEntryDate('2026-12-32'), /entry_date/);
  throws(() => EDC.assertEntryDate(undefined), /entry_date/);
  // 省略なら文字まで同じ（同じ文字列）
  for (const sql of [HEAD_INSERT_SQL, V8_INSERT_SQL]) equal(EDC.withEntryDateColumn(sql, undefined), sql);
  // 渡せば、列の並びの末尾に entry_date・値の並びの末尾に ? を1つ。ほかは1文字も変えない（改行・空白も）
  equal(EDC.withEntryDateColumn(HEAD_INSERT_SQL, '2026-03-01'), HEAD_DATED_SQL);
  equal(EDC.withEntryDateColumn(V8_INSERT_SQL, '2026-03-01'), V8_DATED_SQL);
  // 形の違う文には黙って列を足さない
  for (const sql of ['UPDATE t SET a = ?', 'INSERT INTO t (a, b) VALUES (?, ?) ON CONFLICT DO NOTHING', 'INSERT INTO t (a, f(b)) VALUES (?, ?)', 'INSERT INTO t (a) VALUES (?, (SELECT 1))', '']) throws(() => EDC.withEntryDateColumn(sql, '2026-03-01'), /entry_date/);
  deepEqual(EDC.entryDateParams(undefined), []);
  deepEqual(EDC.entryDateParams('2026-03-01'), ['2026-03-01']);
});

/* ───────────── B5-8 created_*・購入日時は保存した瞬間の値 ───────────── */

/** `new Date()`（引数なし）が決めた瞬間を返し、`getTimezoneOffset` を決めた時差にする。`Intl` が返す時刻帯の名前も決める */
async function withFixedClock({ at, offsetMin, zone }, fn) {
  const Real = globalThis.Date;
  const realIntl = Intl.DateTimeFormat;
  const ms = new Real(at).getTime();
  class FixedDate extends Real {
    constructor(...args) {
      if (args.length === 0) super(ms);
      else super(...args);
    }
    getTimezoneOffset() {
      return -offsetMin;
    }
    static now() {
      return ms;
    }
  }
  globalThis.Date = FixedDate;
  Intl.DateTimeFormat = function fake() {
    return { resolvedOptions: () => ({ timeZone: zone }) };
  };
  try {
    return await fn();
  } finally {
    globalThis.Date = Real;
    Intl.DateTimeFormat = realIntl;
  }
}

test('B5-8 created_at・購入日時・時差・名前は、保存した瞬間の端末の値（注入した今）。買った日（entry_date）を渡しても、渡さなくても同じ。entry_date は利用者の日のまま', async () => {
  for (const clock of [
    { at: '2026-12-07T01:23:45.000Z', offsetMin: 540, zone: 'Asia/Tokyo', created: '2026-12-07 01:23:45' },
    { at: '2026-12-07T23:59:59.000Z', offsetMin: -300, zone: 'America/New_York', created: '2026-12-07 23:59:59' },
  ]) {
    const w = await newWorld(true);
    const { deps } = makeDeps(w.db, { isPro: true });
    await withFixedClock(clock, async () => {
      await FLOW.saveHistoryEntryToTrip(deps, trip(w.ended), input({ entryDate: '2026-03-01' }));
      await FLOW.saveHistoryEntryToTrip(deps, trip(w.ended), input({ entryDate: '2030-01-01' }));
      await FLOW.saveHistoryEntryToTrip(deps, trip(w.ended), input());
    });
    const [a, b, c] = await rows(w.db);
    for (const r of [a, b, c]) {
      equal(r.created_at, clock.created, `${clock.zone} created_at`);
      equal(r.purchased_at, clock.created, `${clock.zone} purchased_at`);
      equal(r.created_utc_offset_min, clock.offsetMin, `${clock.zone} 時差`);
      equal(r.created_time_zone, clock.zone, `${clock.zone} 名前`);
    }
    deepEqual([a.entry_date, b.entry_date, c.entry_date], ['2026-03-01', '2030-01-01', null]);
  }
});

test('B5-8 版 7（出所なし・列なし）でも、購入日時は保存した瞬間・entry_date は利用者の日。created_* の列は無い', async () => {
  const w = await newWorld(false);
  const { deps } = makeDeps(w.db, { isPro: true });
  await withFixedClock({ at: '2026-12-07T01:23:45.000Z', offsetMin: 540, zone: 'Asia/Tokyo' }, async () => {
    await FLOW.saveHistoryEntryToTrip(deps, trip(w.ended), input({ provenance: undefined, entryDate: '2026-03-01' }));
  });
  const [row] = await rows(w.db);
  equal(row.purchased_at, '2026-12-07 01:23:45');
  equal(row.entry_date, '2026-03-01');
  equal('created_utc_offset_min' in row, false);
});

/* ───────────── B5-9 SQL の発行の順と文 ───────────── */

test('B5-9 SQL の発行の順：旅行の読み直し → （Free は生きている旅行）→ （出所があれば列の確認）→ 件数 → 基準通貨 → INSERT。読み直しが件数より前', async () => {
  const kinds = (log) => log.map((e) => {
    if (/^SELECT \* FROM trips WHERE id = \?/.test(e.sql)) return 'trip';
    if (/FROM trips WHERE archived_at IS NULL/.test(e.sql)) return 'live';
    if (e.sql === PRAGMA) return 'pragma';
    if (/COUNT/i.test(e.sql)) return 'count';
    if (/SELECT target_currency FROM trips/.test(e.sql)) return 'home';
    if (e.sql.startsWith('INSERT INTO conversion_history')) return 'insert';
    return `other:${e.sql}`;
  });
  for (const [isPro, pick, prov, want] of [
    [true, 'ended', MANUAL, ['trip', 'pragma', 'count', 'home', 'insert']],
    [true, 'ended', undefined, ['trip', 'count', 'home', 'insert']],
    [false, 'live', MANUAL, ['trip', 'live', 'pragma', 'count', 'home', 'insert']],
    [false, 'live', undefined, ['trip', 'live', 'count', 'home', 'insert']],
  ]) {
    const w = await newWorld(true);
    const log = record(w.db);
    await FLOW.saveHistoryEntryToTrip(makeDeps(w.db, { isPro }).deps, trip(w[pick]), input({ provenance: prov }));
    deepEqual(kinds(log), want, `isPro=${isPro} prov=${prov?.source}`);
  }
});

test('B5-9 版 7・版 8：買った日を渡さなければ INSERT の文は HEAD・V8 と文字まで同じで引数は 10・17 個。渡せば末尾に entry_date が足された文で引数は 11・18 個（最後が買った日）', async () => {
  const cases = [
    // [版 8, 出所, 買った日, 文, 引数の数]
    [false, MANUAL, undefined, HEAD_INSERT_SQL, 10],
    [false, undefined, undefined, HEAD_INSERT_SQL, 10],
    [true, undefined, undefined, HEAD_INSERT_SQL, 10],
    [true, MANUAL, undefined, V8_INSERT_SQL, 17],
    [false, MANUAL, '2026-03-01', HEAD_DATED_SQL, 11],
    [false, undefined, '2026-03-01', HEAD_DATED_SQL, 11],
    [true, undefined, '2026-03-01', HEAD_DATED_SQL, 11],
    [true, MANUAL, '2026-03-01', V8_DATED_SQL, 18],
  ];
  for (const [v8, prov, entryDate, sql, argc] of cases) {
    const w = await newWorld(v8);
    const log = record(w.db);
    await FLOW.saveHistoryEntryToTrip(makeDeps(w.db, { isPro: true }).deps, trip(w.ended), input({ provenance: prov, entryDate }));
    const [ins] = insertsOf(log);
    equal(ins.sql, one(sql), `v8=${v8} prov=${prov?.source} date=${entryDate}`);
    equal(ins.args.length, argc);
    deepEqual(ins.args.slice(0, 5), ['USD', 10.5, 1600.25, 152.5, w.ended]);
    if (entryDate !== undefined) equal(ins.args.at(-1), entryDate);
  }
});

test('B5-9 列の確認（PRAGMA）が失敗しても買った日は書かれる（出所なしの 10 列＋entry_date の文に落ちる）。失敗は数える', async () => {
  for (const mode of ['reject', 'sync']) {
    const w = await newWorld(true);
    const orig = w.db.getAllAsync.bind(w.db);
    w.db.getAllAsync = (sql, ...r) => {
      if (String(sql).startsWith(PRAGMA)) {
        if (mode === 'sync') throw new Error('disk I/O error');
        return Promise.reject(new Error('disk I/O error'));
      }
      return orig(sql, ...r);
    };
    const log = record(w.db);
    const before = H.getHistoryV8CheckFailureCount();
    deepEqual(await FLOW.saveHistoryEntryToTrip(makeDeps(w.db, { isPro: true }).deps, trip(w.ended), input({ provenance: AUTO, entryDate: '2026-03-01' })), { blocked: false });
    equal(H.getHistoryV8CheckFailureCount(), before + 1);
    deepEqual(insertsOf(log).map((e) => e.sql), [one(HEAD_DATED_SQL)]);
    const [row] = await rows(w.db);
    equal(row.entry_date, '2026-03-01');
    deepEqual(PROV.map((k) => row[k]), [null, null, null, null]);
  }
});

/* ───────────── B5-10 ⑤と⑥の間の await ───────────── */

/** 基準通貨の読み直しの SQL を呼んでから INSERT を呼ぶまでの、マイクロタスクの段数（`history-save-flow-w07.test.mjs` の数え方と同じ） */
async function microtaskGap(run) {
  const w = await newWorld(false);
  let ticks = 0;
  let stop = false;
  const pump = () => { ticks += 1; if (!stop && ticks < 5000) Promise.resolve().then(pump); };
  const marks = {};
  for (const name of ['runAsync', 'getFirstAsync']) {
    const orig = w.db[name].bind(w.db);
    w.db[name] = (sql, ...rest) => {
      const s = one(String(sql));
      if (/target_currency/.test(s) && /FROM trips/.test(s)) marks.home = ticks;
      if (s.startsWith('INSERT INTO conversion_history')) marks.insert = ticks;
      return orig(sql, ...rest);
    };
  }
  Promise.resolve().then(pump);
  await run(w);
  stop = true;
  return marks.insert - marks.home;
}

/** 基準通貨の読み直しの SQL を呼んでから INSERT を呼ぶまでの間に、macrotask（setImmediate）が1回でも走ったか */
async function taskBreaks(run) {
  const w = await newWorld(false);
  let broke = false;
  let armed = false;
  for (const name of ['runAsync', 'getFirstAsync']) {
    const orig = w.db[name].bind(w.db);
    w.db[name] = (sql, ...rest) => {
      const s = one(String(sql));
      if (/target_currency/.test(s) && /FROM trips/.test(s)) { armed = true; setImmediate(() => { if (armed) broke = true; }); }
      if (s.startsWith('INSERT INTO conversion_history')) armed = false;
      return orig(sql, ...rest);
    };
  }
  await run(w);
  return broke;
}

const newFlowRuns = {
  'Pro・出所あり': (w) => FLOW.saveHistoryEntryToTrip(makeDeps(w.db, { isPro: true }).deps, trip(w.ended), input()),
  'Pro・出所なし': (w) => FLOW.saveHistoryEntryToTrip(makeDeps(w.db, { isPro: true }).deps, trip(w.ended), input({ provenance: undefined })),
  'Pro・買った日あり': (w) => FLOW.saveHistoryEntryToTrip(makeDeps(w.db, { isPro: true }).deps, trip(w.ended), input({ entryDate: '2026-03-01' })),
  'Free・出所あり': (w) => FLOW.saveHistoryEntryToTrip(makeDeps(w.db, { isPro: false }).deps, trip(w.live), input()),
  'Free・出所なし・買った日あり': (w) => FLOW.saveHistoryEntryToTrip(makeDeps(w.db, { isPro: false }).deps, trip(w.live), input({ provenance: undefined, entryDate: '2026-03-01' })),
};

test('B5-10 基準通貨の確認と INSERT の間の await の数（マイクロタスクの段数）と、タスクの切れ目が、既存の保存の流れ（saveHistoryEntry）と同じ（2 段・切れ目なし）。Pro・Free・出所・買った日の各組', async () => {
  const oldGap = await microtaskGap((w) => FLOW.saveHistoryEntry({
    db: w.db, canSave: () => true, saving: { current: false }, setActiveTrip: () => {}, reloadAfterWrite: async () => {},
  }, trip(w.live), input()));
  equal(oldGap, 2, `比べ元（既存の saveHistoryEntry）の段数は 2 段 / ${oldGap}`);
  for (const [name, run] of Object.entries(newFlowRuns)) {
    equal(await microtaskGap(run), oldGap, `${name}：段数が増えた`);
    equal(await taskBreaks(run), false, `${name}：タスクの切れ目が入った`);
  }
});

test('B5-10 この数え方は、読み直しを基準通貨の確認と INSERT の間へ動かした流れ（await が1つ増える）を検出する', async () => {
  const oldGap = await microtaskGap((w) => FLOW.saveHistoryEntryToTrip(makeDeps(w.db, { isPro: true }).deps, trip(w.ended), input()));
  const moved = (w) => CORE.runSaveEntryFlow(
    {
      countForTrip: () => H.getHistoryCountForTrip(w.db, w.ended),
      canSave: () => true,
      readTripHome: () => T.getTripHomeCurrency(w.db, w.ended),
      insert: async () => {
        await T.getTripById(w.db, w.ended);
        await H.insertHistory(w.db, { currency: 'USD', foreign_amount: 1, jpy_amount: 1, rate_used: 1, trip_id: w.ended });
      },
    },
    { expectedHome: 'JPY', activeTripHome: 'JPY', whenTripMissing: 'reject' },
  );
  ok((await microtaskGap(moved)) > oldGap);
  equal(await taskBreaks(async (w) => {
    await CORE.runSaveEntryFlow(
      {
        countForTrip: () => H.getHistoryCountForTrip(w.db, w.ended),
        canSave: () => true,
        readTripHome: () => T.getTripHomeCurrency(w.db, w.ended),
        insert: async () => { await new Promise((r) => setImmediate(r)); await H.insertHistory(w.db, { currency: 'USD', foreign_amount: 1, jpy_amount: 1, rate_used: 1, trip_id: w.ended }); },
      },
      { expectedHome: 'JPY', activeTripHome: 'JPY', whenTripMissing: 'reject' },
    );
  }), true);
});

/* ───────────── B5-11 直列化・後始末 ───────────── */

test('B5-11 実行中の呼び出しは DB に触れず busy。並行した2回目は busy で記録は1件。新しい入口と既存の入口は同じ印を共有する', async () => {
  const w = await newWorld(true);
  const log = record(w.db);
  const { deps, events } = makeDeps(w.db, { isPro: true });
  deps.saving.current = true;
  deepEqual(await FLOW.saveHistoryEntryToTrip(deps, trip(w.ended), input()), { blocked: false, busy: true });
  equal(log.length, 0, 'DB に触れない');
  equal(deps.saving.current, true, '他の保存の印を戻さない');
  deps.saving.current = false;
  const [a, b] = await Promise.all([
    FLOW.saveHistoryEntryToTrip(deps, trip(w.ended), input()),
    FLOW.saveHistoryEntryToTrip(deps, trip(w.ended), input()),
  ]);
  deepEqual([a, b], [{ blocked: false }, { blocked: false, busy: true }]);
  equal((await rows(w.db)).length, 1);
  deepEqual(events, [['reload']]);
  // 既存の入口と同じ印：既存の保存の途中に来た新しい入口は busy
  const shared = { current: false };
  const old = FLOW.saveHistoryEntry({ db: w.db, canSave: () => true, saving: shared, setActiveTrip: () => {}, reloadAfterWrite: async () => {} }, trip(w.live), input());
  deepEqual(await FLOW.saveHistoryEntryToTrip({ ...deps, saving: shared }, trip(w.ended), input()), { blocked: false, busy: true });
  await old;
});

test('B5-11 例外の時（INSERT の SQL の失敗・件数の SQL の失敗・旅行の読み直しの失敗）：例外は伝わり、記録は増えず、印は戻り、再読み込みしない。次の保存はできる', async () => {
  const w = await newWorld(true);
  const { deps, events } = makeDeps(w.db, { isPro: true });
  const origRun = w.db.runAsync.bind(w.db);
  w.db.runAsync = (sql, ...r) => (String(sql).startsWith('INSERT INTO conversion_history') ? Promise.reject(new Error('SQLITE_FULL')) : origRun(sql, ...r));
  await rejects(FLOW.saveHistoryEntryToTrip(deps, trip(w.ended), input()), /SQLITE_FULL/);
  equal(deps.saving.current, false);
  w.db.runAsync = origRun;
  const origFirst = w.db.getFirstAsync.bind(w.db);
  w.db.getFirstAsync = (sql, ...r) => (/COUNT/i.test(String(sql)) ? Promise.reject(new Error('locked')) : origFirst(sql, ...r));
  await rejects(FLOW.saveHistoryEntryToTrip(deps, trip(w.ended), input()), /locked/);
  equal(deps.saving.current, false);
  w.db.getFirstAsync = (sql, ...r) => (/^SELECT \* FROM trips WHERE id/.test(String(sql)) ? Promise.reject(new Error('locked2')) : origFirst(sql, ...r));
  await rejects(FLOW.saveHistoryEntryToTrip(deps, trip(w.ended), input()), /locked2/);
  equal(deps.saving.current, false);
  w.db.getFirstAsync = origFirst;
  deepEqual(events, [], '書けなかった時は再読み込みしない');
  equal((await rows(w.db)).length, 0);
  deepEqual(await FLOW.saveHistoryEntryToTrip(deps, trip(w.ended), input()), { blocked: false });
  equal((await rows(w.db)).length, 1);
});

test('B5-11 再読み込みは、直列化の印を戻した後に呼ぶ（印が立ったままの間に呼ばない）。再読み込みが投げても書き込みは済んでいて、印は戻っている', async () => {
  for (const isPro of [true, false]) {
    const w = await newWorld(true);
    const { deps, reloadFlags } = makeDeps(w.db, { isPro });
    await FLOW.saveHistoryEntryToTrip(deps, trip(isPro ? w.ended : w.live), input());
    deepEqual(reloadFlags, [false], `isPro=${isPro}：再読み込みの時に印が立っている`);
    deps.reloadAfterWrite = async () => { throw new Error('reload failed'); };
    await rejects(FLOW.saveHistoryEntryToTrip(deps, trip(isPro ? w.ended : w.live), input()), /reload failed/);
    equal(deps.saving.current, false);
    equal((await rows(w.db)).length, 2, '書き込みは済んでいる');
  }
});

/* ───────────── B5-12 旅行の id の確認 ───────────── */

test('B5-12 旅行の id が正の安全な整数でなければ、DB に1回も触れず reject（"missing"）。Pro も Free も・記録は増えず・印は戻り・再読み込みしない・旅行の行は変わらない', async () => {
  const bad = [0, -0, -1, 1.5, NaN, Infinity, -Infinity, 2 ** 53, Number.MAX_SAFE_INTEGER + 2, -(2 ** 53), '1', '', null, undefined, {}, [], [1], true, 1n];
  for (const v8 of [false, true]) {
    for (const isPro of [true, false]) {
      const w = await newWorld(v8);
      const before = await tripsSnapshot(w.db);
      const log = record(w.db);
      const { deps, events } = makeDeps(w.db, { isPro });
      for (const id of bad) {
        await rejects(
          FLOW.saveHistoryEntryToTrip(deps, { id, target_currency: 'JPY' }, input({ provenance: undefined })),
          (e) => e instanceof TripHomeCurrencyChangedError && e.reason === 'missing',
          `id=${String(id)} isPro=${isPro} v8=${v8}`,
        );
        equal(deps.saving.current, false, `id=${String(id)}：印が戻っていない`);
      }
      equal(log.length, 0, 'DB に1回も触れない（旅行の読み直しも Free の判定も流れない）');
      equal((await rows(w.db)).length, 0);
      deepEqual(events, []);
      deepEqual(await tripsSnapshot(w.db), before);
      // 安全な整数の最大値は id の確認を通る（行が無いので 'missing'。ただし DB は読む）＝確認の境目が正しい
      await rejects(FLOW.saveHistoryEntryToTrip(deps, { id: Number.MAX_SAFE_INTEGER, target_currency: 'JPY' }, input()), (e) => e instanceof TripHomeCurrencyChangedError && e.reason === 'missing');
      equal(log.length >= 1, true, '最大の安全な整数は id の確認を通って DB を読む');
    }
  }
});

/* ───────────── B5-13 Free：判定の後に旅行が終了する ───────────── */

/** 旅行を終了にする（`archiveTrip` と同じ列を書く。DB の呼び出しの途中から同期に呼ぶため、生の接続へ流す） */
const endTripNow = (w, id) => w.db._raw.exec(`UPDATE trips SET archived_at = datetime('now'), is_active = 0 WHERE id = ${id}`);

/** `when(整えた SQL)` が最初に真になる呼び出しの直前に、`fire` を1回だけ実行する（その SQL はそのあと実行される）。戻り値は実行した回数を返す関数 */
function beforeSql(w, when, fire) {
  let fired = 0;
  for (const name of ['getAllAsync', 'getFirstAsync', 'runAsync']) {
    const orig = w.db[name].bind(w.db);
    w.db[name] = (sql, ...r) => {
      if (fired === 0 && when(one(String(sql)))) { fired += 1; fire(); }
      return orig(sql, ...r);
    };
  }
  return () => fired;
}

const isPragma = (s) => s.startsWith(PRAGMA);
const isCount = (s) => /COUNT/i.test(s);
const isHomeRead = (s) => /^SELECT target_currency FROM trips/.test(s);

test("B5-13 Free：Free の判定の後に記録対象の旅行が終了しても（列の確認・件数・基準通貨の読み直しの直前）、'missing' で止まり1行も入らない。旅行の行は終了のまま・store に触れない", async () => {
  for (const v8 of [false, true]) {
    for (const [name, when, prov] of [
      ['列の確認（PRAGMA）の直前', isPragma, MANUAL],
      ['件数の読み取りの直前（出所あり）', isCount, MANUAL],
      ['件数の読み取りの直前（出所なし）', isCount, undefined],
      ['基準通貨の読み直しの直前（出所あり）', isHomeRead, MANUAL],
      ['基準通貨の読み直しの直前（出所なし）', isHomeRead, undefined],
    ]) {
      const w = await newWorld(v8);
      const fired = beforeSql(w, when, () => endTripNow(w, w.live));
      const { deps, events } = makeDeps(w.db, { isPro: false });
      await rejects(
        FLOW.saveHistoryEntryToTrip(deps, trip(w.live), input({ provenance: prov })),
        (e) => e instanceof TripHomeCurrencyChangedError && e.reason === 'missing',
        `${name} v8=${v8}`,
      );
      equal(fired(), 1, `${name}：割り込み（旅行の終了）が実行された＝空振りでない`);
      equal((await rows(w.db)).length, 0, `${name}：終了した旅行に1行入った（v8=${v8}）`);
      deepEqual(events, [], 'store にも再読み込みにも触れない');
      equal(deps.saving.current, false);
      const t = (await tripsSnapshot(w.db)).find((r) => r.id === w.live);
      ok(t.archived_at !== null && t.is_active === 0, '旅行は終了のまま（この流れが終了を解いていない）');
    }
  }
});

test("B5-13 isPro が未確定（undefined）の時は Free の側に倒れる：終了した旅行は readOnly で止まり、判定の後に旅行が終了すれば 'missing'（⑤の読み直しの選びと②の判定が同じ）", async () => {
  for (const v8 of [false, true]) {
    const w = await newWorld(v8);
    const { deps: d1 } = makeDeps(w.db, { isPro: undefined });
    deepEqual(await FLOW.saveHistoryEntryToTrip(d1, trip(w.ended), input()), { blocked: true, reason: 'readOnly' });
    equal((await rows(w.db)).length, 0);
    for (const [name, when] of [['件数', isCount], ['基準通貨', isHomeRead]]) {
      const w2 = await newWorld(v8);
      const fired = beforeSql(w2, when, () => endTripNow(w2, w2.live));
      const { deps, events } = makeDeps(w2.db, { isPro: undefined });
      await rejects(FLOW.saveHistoryEntryToTrip(deps, trip(w2.live), input()), (e) => e instanceof TripHomeCurrencyChangedError && e.reason === 'missing', `isPro=undefined ${name} v8=${v8}`);
      equal(fired(), 1);
      equal((await rows(w2.db)).length, 0);
      deepEqual(events, []);
    }
  }
});

test('B5-13 対照：Pro は、同じ窓で旅行が終了しても止まらず終了した旅行へ足せる（Pro は終了した旅行へ足してよい）。終了が判定より前なら Free は readOnly で止まる（窓の外の既存の道）', async () => {
  for (const v8 of [false, true]) {
    for (const [name, when, prov] of [
      ['PRAGMA', isPragma, MANUAL],
      ['件数', isCount, MANUAL],
      ['基準通貨', isHomeRead, undefined],
    ]) {
      const w = await newWorld(v8);
      const fired = beforeSql(w, when, () => endTripNow(w, w.live));
      const { deps, events } = makeDeps(w.db, { isPro: true });
      deepEqual(await FLOW.saveHistoryEntryToTrip(deps, trip(w.live), input({ provenance: prov })), { blocked: false }, `Pro ${name} v8=${v8}`);
      equal(fired(), 1);
      const all = await rows(w.db);
      equal(all.length, 1);
      equal(all[0].trip_id, w.live);
      deepEqual(events, [['reload']]);
    }
    // 終了が Free の判定（生きている旅行の読み取り）より前：窓の外。既存の道（readOnly）で止まる。割り込みの仕掛けが効いていることの対照
    const w = await newWorld(v8);
    const fired = beforeSql(w, (s) => /^SELECT \* FROM trips WHERE id = \?/.test(s), () => endTripNow(w, w.live));
    const { deps } = makeDeps(w.db, { isPro: false });
    deepEqual(await FLOW.saveHistoryEntryToTrip(deps, trip(w.live), input()), { blocked: true, reason: 'readOnly' });
    equal(fired(), 1);
    equal((await rows(w.db)).length, 0);
  }
});

/* ───────────── 静的 ───────────── */

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const printer = ts.createPrinter({ removeComments: true, newLine: ts.NewLineKind.LineFeed });
const norm = (s) => s.replace(/\s+/g, ' ').trim();
const parse = (text, name = 'x.ts') => ts.createSourceFile(name, text, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TS);
const flowSf = parse(read('./history-save-flow.ts'), 'history-save-flow.ts');
const flowFn = (name) => flowSf.statements.find((s) => ts.isFunctionDeclaration(s) && s.name?.text === name);
const toTrip = flowFn('saveHistoryEntryToTrip');
const printed = (node, sf = flowSf) => norm(printer.printNode(ts.EmitHint.Unspecified, node, sf));
/** 新しい入口に関わる宣言（依存の型・入力の型・関数）のコメントを除いた本文 */
function toTripSource() {
  const names = new Set(['HistorySaveToTripDeps', 'HistorySaveToTripInput', 'saveHistoryEntryToTrip']);
  return flowSf.statements
    .filter((s) => (ts.isFunctionDeclaration(s) || ts.isInterfaceDeclaration(s)) && names.has(s.name?.text))
    .map((s) => printed(s))
    .join('\n');
}

test('B5-S1（静的）新しい入口は、使用中の旅行の store・旅行の行を書く関数・為替の操作・終了を解く操作・UPDATE を参照しない。ファイルの import は読むだけの旅行の関数だけ', () => {
  const body = toTripSource();
  ok(body.includes('saveHistoryEntryToTrip') && body.includes('HistorySaveToTripDeps'), '本文が取れている');
  for (const word of [
    'setActiveTrip', 'useTripStore', 'zustand', 'stores/', 'onHomeChanged', 'switchTrip', 'restoreTrip', 'archiveTrip', 'updateTrip', 'insertTrip', 'editTrip',
    'changeTripHomeCurrency', 'setTripAutoRate', 'confirmTripAutoRate', 'use-fx', 'fx-actions', 'updateEntryDate', 'UPDATE', 'DELETE', 'INSERT INTO', 'archived_at', 'is_active',
  ]) ok(!body.includes(word), `新しい入口が ${word} を参照している`);
  // 依存の型：この5つだけ（store の setter を足さない）
  const deps = flowSf.statements.find((s) => ts.isInterfaceDeclaration(s) && s.name.text === 'HistorySaveToTripDeps');
  deepEqual(deps.members.map((m) => m.name.getText(flowSf)), ['db', 'isPro', 'canSave', 'saving', 'reloadAfterWrite']);
  // ファイル全体の import：store・react・zustand・為替・旅行の書き込み関数を持たない。旅行の import は読むだけの4関数と型
  const imports = flowSf.statements.filter(ts.isImportDeclaration);
  for (const imp of imports) {
    const from = imp.moduleSpecifier.text;
    ok(!/zustand|^react|stores\/|use-fx|fx-|trip-auto-rate|trip-write-flow|use-trips/.test(from), `import ${from}`);
  }
  const tripsImport = imports.find((i) => i.moduleSpecifier.text === '@/db/queries/trips');
  deepEqual(tripsImport.importClause.namedBindings.elements.map((e) => e.name.text).sort(), ['TripRow', 'getActiveTrips', 'getLiveTripHomeCurrency', 'getTripById', 'getTripHomeCurrency']);
  const flowFile = read('./history-save-flow.ts');
  // 旅行の行を書く SQL がこのファイルに無い（SQL を直接持たない）
  ok(!/\b(UPDATE|DELETE\s+FROM|INSERT\s+INTO)\b/.test(flowFile.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')), 'このファイルは SQL を直接持たない');
});

test('B5-S2（静的）新しい入口の組み立て：await の並び・catch は生きている旅行の読み取りだけ・runSaveEntryFlow の依存は4つだけ（onHomeChanged なし）・⑤と⑥の間に await が無い・引数', () => {
  ok(toTrip);
  const awaits = [];
  const catches = [];
  const visit = (n) => {
    if (ts.isAwaitExpression(n) && ts.isCallExpression(n.expression)) {
      awaits.push(n.expression.expression.getText(flowSf));
      if (n.expression.expression.getText(flowSf) === 'runSaveEntryFlow') return;
    }
    if (ts.isCatchClause(n)) catches.push(printed(n));
    ts.forEachChild(n, visit);
  };
  visit(toTrip.body);
  deepEqual(awaits, ['getTripById', 'getActiveTrips', 'hasHistoryV8Columns', 'runSaveEntryFlow', 'deps.reloadAfterWrite']);
  deepEqual(catches, ["catch { console.warn('[saveHistoryEntryToTrip: live trips read failed]'); return { blocked: true, reason: 'unreadable' }; }"], 'catch は生きている旅行の読み取りの失敗を blocked（unreadable）にする1つだけ。警告は値も例外も出さない固定の1行');
  const text = printed(toTrip.body);
  // 順：読み直し → 読むだけの判定 → 列の確認 → 流れ → 再読み込み
  const order = ['Number.isSafeInteger(tripId)', 'await getTripById(db, tripId)', 'await getActiveTrips(db)', 'isTripReadOnly(deps.isPro, tripId, recordingTripId)', 'await hasHistoryV8Columns(db)', 'runSaveEntryFlow(', 'await deps.reloadAfterWrite()'].map((s) => text.indexOf(s));
  ok(order.every((i) => i >= 0), `順の目印が見つからない ${order}`);
  deepEqual([...order].sort((a, b) => a - b), order, 'id の確認 → 読み直し → 判定 → 列の確認 → 流れ → 再読み込みの順');
  ok(text.includes("if (!(Number.isSafeInteger(tripId) && tripId > 0)) throw new TripHomeCurrencyChangedError('missing');"));
  ok(text.includes('deps.saving.current = true;'));
  ok(text.includes("if ((await getTripById(db, tripId)) == null) throw new TripHomeCurrencyChangedError('missing');"));
  ok(text.includes('if (!deps.isPro) {'));
  ok(text.includes('recordingTripId = resolveRecordingTripId(await getActiveTrips(db));'));
  ok(text.includes("if (isTripReadOnly(deps.isPro, tripId, recordingTripId)) return { blocked: true, reason: 'readOnly' };"));
  ok(text.includes("if (result.blocked) return { blocked: true, reason: 'limit' };"));
  ok(text.includes('const v8Columns = input.provenance === undefined ? undefined : await hasHistoryV8Columns(db);'));
  ok(text.includes('} finally { deps.saving.current = false; }'));
  ok(text.includes("if (deps.saving.current) return { blocked: false, busy: true };"));
  // 流れの依存：4つだけ。⑤（readTripHome）と⑥（insert）に async・await が無い。onHomeChanged（store へ入れる処理）を渡さない
  let flowCall = null;
  const find = (n) => {
    if (ts.isCallExpression(n) && n.expression.getText(flowSf) === 'runSaveEntryFlow') flowCall = n;
    ts.forEachChild(n, find);
  };
  find(toTrip.body);
  ok(flowCall);
  const [depsArg, optsArg] = flowCall.arguments;
  deepEqual(depsArg.properties.map((p) => p.name.getText(flowSf)), ['countForTrip', 'canSave', 'readTripHome', 'insert']);
  for (const p of depsArg.properties) {
    ok(!/\basync\b|\bawait\b/.test(printed(p)), `${p.name.getText(flowSf)} に async・await`);
  }
  equal(printed(depsArg.properties.find((p) => p.name.getText(flowSf) === 'readTripHome')), 'readTripHome: isTripReadOnly(deps.isPro, tripId, null) ? () => getLiveTripHomeCurrency(db, tripId) : () => getTripHomeCurrency(db, tripId)');
  equal(printed(depsArg.properties.find((p) => p.name.getText(flowSf) === 'canSave')), 'canSave: deps.canSave');
  equal(printed(depsArg.properties.find((p) => p.name.getText(flowSf) === 'countForTrip')), 'countForTrip: () => getHistoryCountForTrip(db, tripId)');
  equal(printed(optsArg), "{ expectedHome: input.expectedHome, activeTripHome: trip.target_currency, whenTripMissing: 'reject' }");
  // 再読み込みは try ... finally（印を戻す）の後ろの文。try の中に置かない
  const stmts = toTrip.body.statements;
  const tryIdx = stmts.findIndex((s) => ts.isTryStatement(s));
  ok(tryIdx >= 0);
  const reloadIdx = stmts.findIndex((s) => printed(s) === 'await deps.reloadAfterWrite();');
  ok(reloadIdx > tryIdx, '再読み込みは try ... finally の後ろ');
  ok(!printed(stmts[tryIdx]).includes('reloadAfterWrite'), '再読み込みは try の中に無い');
  equal(printed(stmts.at(-1)), 'return { blocked: false };');
});

test('B5-S3（静的）insertHistory の呼び方：新しい入口は 9 個の引数で、最後が input.entryDate・旅行は引数の trip.id（読み直した行の値・使用中の旅行ではない）。既存の入口の呼び方は 8 個のまま', () => {
  const callsIn = (fn, name) => {
    const out = [];
    const visit = (n) => {
      if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === name) out.push(n.arguments.map((a) => printed(a)));
      ts.forEachChild(n, visit);
    };
    visit(fn.body);
    return out;
  };
  const [added] = callsIn(toTrip, 'insertHistory');
  equal(added.length, 9);
  equal(added[1], '{ currency: input.currency, foreign_amount: input.foreignAmount, jpy_amount: input.jpyAmount, rate_used: input.rateUsed, trip_id: tripId, }');
  deepEqual(added.slice(2), ['input.memo', 'input.imageUri', 'input.isPurchased', 'input.category', 'input.provenance', 'v8Columns', 'input.entryDate']);
  const [existing] = callsIn(flowFn('saveHistoryEntry'), 'insertHistory');
  equal(existing.length, 8, '既存の入口は entryDate を渡さない（買った日は新しい入口だけ）');
  ok(printed(toTrip.body).includes('const tripId = trip.id;'));
});

test('B5-S4（静的）history.ts：entryDate は insertHistory の最後の省略できる引数。検査は同期で最初の await の前。2つの INSERT の文は文字のまま withEntryDateColumn を通し、引数の末尾に entryDateParams を展開する。UPDATE で買った日を書かない', () => {
  const sf = parse(read('./history.ts'), 'history.ts');
  const fn = sf.statements.find((s) => ts.isFunctionDeclaration(s) && s.name?.text === 'insertHistory');
  const params = fn.parameters.map((p) => `${p.name.getText(sf)}${p.questionToken ? '?' : ''}`);
  equal(params.at(-1), 'entryDate?');
  deepEqual(params.slice(0, 8), ['db', 'entry', 'memo?', 'imageUri?', 'isPurchased?', 'category?', 'provenance?', 'v8Columns?'], '既存の引数の並びは変えない');
  const text = printed(fn.body, sf);
  const iAssert = text.indexOf('assertEntryDate(entryDate)');
  const iAwait = text.indexOf('await');
  ok(iAssert > 0 && iAssert < iAwait, '検査は最初の await の前（同期）');
  ok(text.includes('const dated = entryDate === undefined ? undefined : assertEntryDate(entryDate);'));
  equal((text.match(/withEntryDateColumn\(/g) ?? []).length, 2);
  equal((text.match(/\.\.\.entryDateParams\(dated\)/g) ?? []).length, 2);
  equal((text.match(/INSERT INTO conversion_history/g) ?? []).length, 2, '文は版 8 用と今までの2つだけ（買った日の文は実行時に足す）');
  ok(!/UPDATE|DELETE/.test(text), 'insertHistory に UPDATE・DELETE が無い');
  // 2つの runAsync の最後の引数が entryDateParams の展開
  const runs = [];
  const visit = (n) => {
    if (ts.isCallExpression(n) && n.expression.getText(sf) === 'db.runAsync') runs.push(n.arguments.map((a) => printed(a, sf)));
    ts.forEachChild(n, visit);
  };
  visit(fn.body);
  equal(runs.length, 2);
  for (const args of runs) equal(args.at(-1), '...entryDateParams(dated)');
  // 買った日の列を書く関数は、このファイルでは updateEntryDate（既存の UPDATE）と insertHistory だけ
  const src = read('./history.ts');
  equal((src.match(/entry_date\s*=/g) ?? []).length, 1, 'entry_date への代入の SQL は updateEntryDate の1つだけ');
});
