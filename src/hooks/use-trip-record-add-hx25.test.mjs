/**
 * H-X25 5-B・B6：「記録の追加」の hook（`use-trip-record-add.ts`）を、**本物のソースの全文を実行して**確かめる。
 * 道具は `tools/test-helpers/hook-slice-hx25.mjs`（TypeScript で JS にして、偽の React〈描画をまたいで値を引き継ぐ・効果は描画の後に動かす〉と偽の expo-sqlite・購入・レートの hook で動かす）。
 * DB は node:sqlite の本物（版 8）で、保存の流れ `saveHistoryEntryToTrip`（B5）・`getTripById`・`resolveTripRate` も本物。試験の中に保存の流れの写しを置かない。
 * 題の先頭の `B6-H*` は、変異検査（`scripts/hx25-5b-mutation-check.mjs`）が「止めるはずの試験」を引く目印。
 *   B6-H1  Pro × 終了した旅行 → 1行（trip_id・entry_date・金額・出所）。旅行の表の全行（使用中の印・終了の印・レート・更新日時）が前後で同じ。旅行の表へ書く SQL が流れない・読む SQL は旅行の id 指定だけ
 *   B6-H2  経路の引数が無い・形が違う・行が無い・読めない：「見つかりません」。使用中の旅行へ落ちない（旅行の表を読まない）。生きている旅行・無料版は「ここから追加できません」で、保存を始めない
 *   B6-H3  保存の直列化の印はモジュールに1つ：実行中の保存があれば busy（画面を2つ開いても・連打しても1回だけ）。保存の後は印が戻る
 *   B6-H4  書き込みの後の再読み込みが失敗しても、保存した扱い（投げない）・二重に保存しない・警告は1行で値を含まない
 *   B6-H5  断られた時の文の選び方：readOnly・unreadable・limit・missing・changed・その他。どれも0行・旅行の行は変わらない
 *   B6-H6  この記録だけのレート（自動の値が古い旅行）：記録の出所は手入力・旅行の行（自動の値・方式・手動のレート）は変わらない
 *   B6-H7  選んだ記録日が entry_date に入り、保存した日時（created_at）は保存した瞬間の端末の値のまま
 *   B6-H8  画面を閉じる（効果の後始末）：読み込みの結果を捨てる
 * 確かめない範囲：React として描画しない（`useCallback` は同じ関数を返す・効果は描画の後に1回ずつ動かすだけ）。画面（`trip-record-add.tsx`）の描画は `node --test` で描けない（結線は `b6-trip-record-add.test.mjs` が静的に見る）。実機の expo-sqlite は使わない。
 */
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

globalThis.__DEV__ = false;
register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const { openExpoSqliteCompat } = await import('../../tools/store-assets/engine/fixtures/expo-sqlite-node.mjs');
const { migrateDatabase } = await import('../db/schema.ts');
const T = await import('../db/queries/trips.ts');
const { FREE_LIMITS } = await import('../config/limits.ts');
const { HISTORY_SAVE_MARK } = await import('./history-save-mark.ts');
const { addOutcomeMessageKey } = await import('../utils/trip-record-add-core.ts');
const { loadTripRecordAddSlice } = await import('../../tools/test-helpers/hook-slice-hx25.mjs');

const NOW = new Date('2026-12-07T03:00:00.000Z');
const FETCHED = '2026-12-06T06:00:00.000Z';
const AUTO_VALUE = { rate: 152.5, local: 'USD', home: 'JPY', date: '2026-12-06', provider: 'frankfurter', fetchedAt: FETCHED };
const MANUAL = { source: 'manual', date: null, provider: null, fetchedAt: null };

const one = (s) => s.replace(/\s+/g, ' ').trim();
const rows = async (db) => (await db.getAllAsync('SELECT * FROM conversion_history ORDER BY id')).map((r) => ({ ...r }));
const tripsSnapshot = async (db) => (await db.getAllAsync('SELECT * FROM trips ORDER BY id')).map((r) => ({ ...r }));

/** 呼ぶたびの SQL を残す。`failWhen(sql)` が真の呼び出しは投げる（読み取りの失敗の注入） */
function record(db, failWhen = null) {
  const log = [];
  for (const name of ['runAsync', 'getFirstAsync', 'getAllAsync']) {
    const orig = db[name].bind(db);
    db[name] = (sql, ...rest) => {
      const text = one(String(sql));
      log.push({ name, sql: text, args: rest });
      if (failWhen !== null && failWhen(text, name)) return Promise.reject(new Error('injected read failure'));
      return orig(sql, ...rest);
    };
  }
  return log;
}

/**
 * 旅行の並び：ended（手動 150・期間 5/1〜5/10・終了）・live（使用中・記録対象）・other（生きている）・autoEnded（自動 152.5・終了）。
 * 期間は旅行の行へ直に書く（試験の下ごしらえ。画面・hook はこの SQL を持たない）
 */
async function newWorld() {
  const db = openExpoSqliteCompat(':memory:');
  await migrateDatabase(db, { allowV8: true });
  const mk = (name, extra = {}) => T.insertTrip(db, { name, budget_jpy: 1000, base_currency: 'USD', target_currency: 'JPY', manual_rate: 150, ...extra });
  const w = { db, ended: await mk('ended'), live: await mk('live'), other: await mk('other'), autoEnded: await mk('auto-ended', { manual_rate: 0, autoRate: AUTO_VALUE }) };
  await T.setActiveTrip(db, w.live);
  await T.archiveTrip(db, w.ended);
  await T.archiveTrip(db, w.autoEnded);
  for (const id of [w.ended, w.autoEnded]) await db.runAsync("UPDATE trips SET started_at = '2026-05-01', ended_at = '2026-05-10' WHERE id = ?", id);
  return w;
}

/** hook を開いて、旅行の読み込みが終わった描画を返す */
async function open(w, raw, { isPro = true, now = NOW } = {}) {
  const h = await loadTripRecordAddSlice({ db: w.db, isPro, now });
  h.render(raw);
  await h.settle();
  return { h, r: h.render(raw) };
}

const FIELDS = (over = {}) => ({ amountText: '12.5', rateText: '', memo: 'お土産', category: 'souvenir', isPurchased: true, date: '2026-05-08', decimalSeparator: '.', ...over });

test('B6-H1 Pro × 終了した旅行：1行・trip_id・entry_date・金額・出所。旅行の表は全行が前後で同じ。旅行の表へ書く SQL が流れない', async () => {
  const w = await newWorld();
  const log = record(w.db);
  const before = await tripsSnapshot(w.db);
  const { r } = await open(w, String(w.ended));
  assert.equal(r.gate.kind, 'ready');
  assert.equal(r.gate.trip.id, w.ended);
  // 既定の記録日は旅行の終了日・範囲は旅行の期間
  assert.equal(r.defaultDate, '2026-05-10');
  assert.deepEqual(r.range, { min: '2026-05-01', max: '2026-05-10' });
  assert.equal(r.plan.kind, 'trip');
  const ev = r.evaluate(FIELDS());
  assert.notEqual(ev.input, null);
  const outcome = await r.save(ev.input);
  assert.deepEqual(outcome, { kind: 'saved' });
  const saved = await rows(w.db);
  assert.equal(saved.length, 1);
  const row = saved[0];
  assert.equal(row.trip_id, w.ended, '終了した旅行へ入る（使用中の旅行ではない）');
  assert.equal(row.entry_date, '2026-05-08');
  assert.equal(row.currency, 'USD');
  assert.equal(row.foreign_amount, 12.5);
  assert.equal(row.jpy_amount, 1875);
  assert.equal(row.rate_used, 150);
  assert.equal(row.memo, 'お土産');
  assert.equal(row.category, 'souvenir');
  assert.equal(row.is_purchased, 1);
  assert.equal(row.rate_source, 'manual');
  // 旅行の表：全行が前後で同じ（使用中の印・終了の印・自動のレートの列・手動のレート・更新日時まで）
  assert.deepEqual(await tripsSnapshot(w.db), before);
  // SQL：旅行の表へ書く文は無く、旅行を読むのは「その旅行の id」と、保存の流れの読み直し・基準通貨の確認だけ
  const writes = log.filter((e) => e.name === 'runAsync').map((e) => e.sql);
  assert.equal(writes.some((s) => /\b(?:UPDATE|INSERT INTO|DELETE FROM)\s+trips\b/i.test(s)), false, '旅行の表へ書く SQL が流れていない');
  assert.equal(writes.filter((s) => /^INSERT INTO conversion_history/i.test(s)).length, 1, '記録の INSERT は1回');
  // 使用中の旅行・生きている旅行の一覧を読まない（Pro は記録対象の確認をしない）
  assert.equal(log.some((e) => /archived_at IS NULL/i.test(e.sql) && /FROM trips/i.test(e.sql) && !/WHERE id = \?/i.test(e.sql)), false);
  // 保存の後は印が戻っている
  assert.equal(HISTORY_SAVE_MARK.current, false);
  // 使用中の旅行は変わらない
  assert.equal((await T.getActiveTrips(w.db))[0].id, w.live);
});

test('B6-H2 経路の引数が無い・形が違う・行が無い・読めない：見つかりません（使用中の旅行へ落ちない）。生きている旅行・無料版は追加できない', async () => {
  const w = await newWorld();
  const log = record(w.db);
  // 引数が無い・形が違う：旅行の表を1回も読まない（使用中の旅行があっても落ちない）
  for (const raw of [undefined, '', '0', '-1', '1.5', 'abc', ['7'], null, '07', `${w.live}x`]) {
    const before = log.length;
    const { r, h } = await open(w, raw);
    assert.deepEqual(r.gate, { kind: 'notFound' }, String(raw));
    assert.equal(r.trip, null);
    assert.equal(r.plan, null);
    assert.equal(r.evaluate(FIELDS()), null);
    assert.equal(log.slice(before).some((e) => /FROM trips/i.test(e.sql)), false, `旅行の表を読まない: ${String(raw)}`);
    // 入力の欄が無いので、保存を呼んでも書かない
    assert.deepEqual(await r.save({ currency: 'USD', foreignAmount: 1, jpyAmount: 150, rateUsed: 150 }), { kind: 'busy' });
    h.unmount();
  }
  assert.equal((await rows(w.db)).length, 0);
  // 行が無い旅行の id
  const missing = await open(w, '9999');
  assert.deepEqual(missing.r.gate, { kind: 'notFound' });
  // 読めない（読み取りが失敗）：見つかりません（読み込み中のまま止めない）
  const w2 = await newWorld();
  record(w2.db, (sql) => /FROM trips WHERE id = \?/i.test(sql));
  const failed = await open(w2, String(w2.ended));
  assert.deepEqual(failed.r.gate, { kind: 'notFound' });
  // 生きている旅行：ここから追加できない（記録の画面の「記録を追加」も出ない）
  const live = await open(w, String(w.live));
  assert.deepEqual(live.r.gate, { kind: 'notAllowed' });
  assert.equal(live.r.evaluate(FIELDS()), null, '生きている旅行では保存する値を作らない');
  assert.equal(live.r.trip, null);
  // 無料版：終了した旅行でも追加できない（D1）。保存を呼んでも書かない
  const free = await open(w, String(w.ended), { isPro: false });
  assert.deepEqual(free.r.gate, { kind: 'notAllowed' });
  assert.equal(free.r.trip, null);
  assert.deepEqual(await free.r.save({ currency: 'USD', foreignAmount: 1, jpyAmount: 150, rateUsed: 150 }), { kind: 'busy' });
  assert.equal((await rows(w.db)).length, 0);
});

test('B6-H3 保存の直列化の印はモジュールに1つ：実行中の保存があれば busy（画面を2つ開いても・連打しても1回だけ）。保存の後は印が戻る', async () => {
  const w = await newWorld();
  // 画面を2つ（hook を2つ）開く：別の描画の印ではなく、1つの印で直列化される
  const a = await open(w, String(w.ended));
  const b = await open(w, String(w.ended));
  const input = a.r.evaluate(FIELDS()).input;
  const first = a.r.save(input);
  const second = b.r.save(b.r.evaluate(FIELDS({ memo: '別' })).input);
  assert.deepEqual(await second, { kind: 'busy' }, '別の画面の保存は、実行中なら受け付けない');
  assert.equal(addOutcomeMessageKey(await second), 'tripRecordAdd.blocked.busy', '受け付けなかった時は、画面が知らせる文がある（黙って効かないままにしない。通しの独立監査 小-1）');
  assert.deepEqual(await first, { kind: 'saved' });
  assert.equal((await rows(w.db)).length, 1);
  assert.equal(HISTORY_SAVE_MARK.current, false, '終わったら印が戻る');
  // 同じ画面の連打（同じ描画の save を続けて呼ぶ）：1回だけ
  const c = await open(w, String(w.ended));
  const input2 = c.r.evaluate(FIELDS({ memo: '連打' })).input;
  const [x, y] = await Promise.all([c.r.save(input2), c.r.save(input2)]);
  assert.deepEqual([x.kind, y.kind].sort(), ['busy', 'saved']);
  assert.equal((await rows(w.db)).length, 2);
  // 保存できた後の2回目（画面を閉じるまでの間）：受け付けない
  const again = await c.h.render(String(w.ended)).save(input2);
  assert.deepEqual(again, { kind: 'busy' });
  assert.equal((await rows(w.db)).length, 2);
  // 外から印が立っている間（別の経路の保存が実行中）は busy で、何も書かない
  const d = await open(w, String(w.ended));
  HISTORY_SAVE_MARK.current = true;
  try {
    assert.deepEqual(await d.r.save(d.r.evaluate(FIELDS({ memo: '印あり' })).input), { kind: 'busy' });
  } finally {
    HISTORY_SAVE_MARK.current = false;
  }
  assert.equal((await rows(w.db)).length, 2);
  // 失敗した後も印が戻る（次の保存が受け付けられる）
  const e = await open(w, String(w.ended));
  const bad = { ...e.r.evaluate(FIELDS()).input, expectedHome: 'KRW' };
  assert.deepEqual(await e.r.save(bad), { kind: 'failed', reason: 'changed' });
  assert.equal(HISTORY_SAVE_MARK.current, false);
  assert.deepEqual(await e.r.save(e.r.evaluate(FIELDS({ memo: '直して再び' })).input), { kind: 'saved' });
  assert.equal((await rows(w.db)).length, 3);
});

test('B6-H4 書き込みの後の再読み込みが失敗しても、保存した扱い（投げない）・二重に保存しない・警告は1行で値を含まない', async () => {
  const w = await newWorld();
  const { r, h } = await open(w, String(w.ended));
  // 記録の INSERT の後の読み取りをすべて失敗させる
  let inserted = false;
  const origRun = w.db.runAsync.bind(w.db);
  w.db.runAsync = async (sql, ...rest) => {
    const out = await origRun(sql, ...rest);
    if (/^\s*INSERT INTO conversion_history/i.test(String(sql))) inserted = true;
    return out;
  };
  const origFirst = w.db.getFirstAsync.bind(w.db);
  w.db.getFirstAsync = (sql, ...rest) => (inserted ? Promise.reject(new Error('reload failed: secret 12345')) : origFirst(sql, ...rest));
  const warns = [];
  const origWarn = console.warn;
  console.warn = (...args) => warns.push(args.join(' '));
  try {
    const outcome = await r.save(r.evaluate(FIELDS()).input);
    assert.deepEqual(outcome, { kind: 'saved' }, '再読み込みの失敗は保存の失敗にしない');
    assert.equal((await rows(w.db)).length, 1);
    // もう一度保存しても入らない（保存した後の2回目は受け付けない）
    assert.deepEqual(await h.render(String(w.ended)).save(r.evaluate(FIELDS()).input), { kind: 'busy' });
    assert.equal((await rows(w.db)).length, 1, '二重に入らない');
  } finally {
    console.warn = origWarn;
  }
  assert.equal(warns.length, 1);
  assert.equal(/secret|12345/.test(warns[0]), false, '警告に値を出さない');
  assert.equal(HISTORY_SAVE_MARK.current, false);
  // `submitAddRecord` を直に：再読み込みが投げても保存した扱い・警告1回・印は戻っている
  const w2 = await newWorld();
  const { h: h2, r: r2 } = await open(w2, String(w2.ended));
  const warns2 = [];
  const out2 = await h2.mod.submitAddRecord(
    { db: w2.db, isPro: true, mark: { current: false }, reload: async () => { throw new Error('boom'); }, warn: (m) => warns2.push(m) },
    { id: w2.ended, target_currency: 'JPY' },
    r2.evaluate(FIELDS()).input,
  );
  assert.deepEqual(out2, { kind: 'saved' });
  assert.equal(warns2.length, 1);
  assert.equal((await rows(w2.db)).length, 1);
});

test('B6-H5 断られた時：readOnly・unreadable・limit・missing・changed・その他。0行・旅行の行は変わらず、文のキーは理由ごとに別', async () => {
  const w = await newWorld();
  const before = await tripsSnapshot(w.db);
  const h = await loadTripRecordAddSlice({ db: w.db, isPro: true, now: NOW });
  const input = (over = {}) => ({ currency: 'USD', foreignAmount: 12.5, jpyAmount: 1875, rateUsed: 150, expectedHome: 'JPY', provenance: MANUAL, entryDate: '2026-05-08', ...over });
  const deps = (over = {}) => ({ db: w.db, isPro: false, mark: { current: false }, reload: async () => {}, warn: () => {}, ...over });
  const run = (d, trip, inp) => h.mod.submitAddRecord(d, trip, inp);
  const keyOf = (o) => addOutcomeMessageKey(o);

  // Free × 終了した旅行 → readOnly
  const ro = await run(deps(), { id: w.ended, target_currency: 'JPY' }, input());
  assert.deepEqual(ro, { kind: 'refused', reason: 'readOnly' });
  assert.equal(keyOf(ro), 'tripRecordAdd.blocked.readOnly');
  // Free で、生きている旅行を読めない → unreadable（許す向きに倒さない。警告は1行で値を含まない）
  const warns = [];
  const origWarn = console.warn;
  console.warn = (...a) => warns.push(a.join(' '));
  let un;
  try {
    const db2 = w.db;
    const origAll = db2.getAllAsync.bind(db2);
    db2.getAllAsync = (sql, ...rest) => (/archived_at IS NULL/i.test(String(sql)) ? Promise.reject(new Error('read failed')) : origAll(sql, ...rest));
    un = await run(deps(), { id: w.ended, target_currency: 'JPY' }, input());
    db2.getAllAsync = origAll;
  } finally {
    console.warn = origWarn;
  }
  assert.deepEqual(un, { kind: 'refused', reason: 'unreadable' });
  assert.equal(keyOf(un), 'tripRecordAdd.blocked.unreadable');
  assert.equal(warns.length, 1);
  // Free × 記録中の旅行で、件数の上限 → limit（B5 の流れの理由。画面は Free を入れないが、断り方は同じ関数が決める）
  for (let i = 0; i < FREE_LIMITS.saves; i++) {
    await w.db.runAsync("INSERT INTO conversion_history (currency, foreign_amount, jpy_amount, rate_used, trip_id) VALUES ('USD', 1, 150, 150, ?)", w.live);
  }
  const lim = await run(deps(), { id: w.live, target_currency: 'JPY' }, input());
  assert.deepEqual(lim, { kind: 'refused', reason: 'limit' });
  assert.equal(keyOf(lim), 'saveLimit.title');
  // 旅行が無い → missing（Free でも blocked でなく失敗。読み直しが判定より先）
  const miss = await run(deps({ isPro: true }), { id: 9999, target_currency: 'JPY' }, input());
  assert.deepEqual(miss, { kind: 'failed', reason: 'missing' });
  assert.equal(keyOf(miss), 'tripRecordAdd.blocked.missing');
  const missFree = await run(deps(), { id: 9999, target_currency: 'JPY' }, input());
  assert.deepEqual(missFree, { kind: 'failed', reason: 'missing' });
  // 画面が換算に使った基準通貨と、保存の直前の旅行の基準通貨が違う → changed
  const ch = await run(deps({ isPro: true }), { id: w.ended, target_currency: 'JPY' }, input({ expectedHome: 'KRW' }));
  assert.deepEqual(ch, { kind: 'failed', reason: 'changed' });
  assert.equal(keyOf(ch), 'homeCurrency.saveBlocked');
  // その他（買った日の形が違う等）→ other
  const other = await run(deps({ isPro: true }), { id: w.ended, target_currency: 'JPY' }, input({ entryDate: '2026-02-30' }));
  assert.deepEqual(other, { kind: 'failed', reason: 'other' });
  assert.equal(keyOf(other), 'converter.alert.saveFailed.body');
  // 件数の準備で入れた10行のほかは1行も増えず、旅行の表は変わらない
  const after = await rows(w.db);
  assert.equal(after.length, FREE_LIMITS.saves);
  assert.equal(after.every((x) => x.trip_id === w.live), true);
  assert.deepEqual(await tripsSnapshot(w.db), before);
  assert.equal(new Set([ro, un, lim, miss, ch, other].map(keyOf)).size, 6, '6つの場合の文のキーはすべて別');
  assert.equal(HISTORY_SAVE_MARK.current, false);
});

test('B6-H6 この記録だけのレート（自動の値が古い旅行）：出所は手入力・旅行の行（自動の値・方式・手動のレート）は変わらない', async () => {
  const w = await newWorld();
  const before = await tripsSnapshot(w.db);
  const stale = new Date('2026-12-16T06:00:00.000Z');
  const { r } = await open(w, String(w.autoEnded), { now: stale });
  assert.equal(r.gate.kind, 'ready');
  assert.equal(r.plan.kind, 'perRecord');
  assert.equal(r.plan.resolved.rate, 0);
  assert.deepEqual(r.plan.initial, { rate: 152.5, date: '2026-12-06' });
  // レートが空のままなら保存する値が無い
  assert.equal(r.evaluate(FIELDS({ rateText: '' })).input, null);
  const ev = r.evaluate(FIELDS({ amountText: '10', rateText: '151.5' }));
  assert.notEqual(ev.input, null);
  assert.deepEqual(await r.save(ev.input), { kind: 'saved' });
  const [row] = await rows(w.db);
  assert.equal(row.trip_id, w.autoEnded);
  assert.equal(row.rate_used, 151.5);
  assert.equal(row.jpy_amount, 1515);
  assert.equal(row.rate_source, 'manual');
  assert.equal(row.rate_date, null);
  assert.equal(row.rate_provider, null);
  // 旅行の行は1文字も変わらない（自動の値・方式・手動のレートへ書かない）
  assert.deepEqual(await tripsSnapshot(w.db), before);
  const trip = (await tripsSnapshot(w.db)).find((t) => t.id === w.autoEnded);
  assert.equal(trip.rate_mode, 'auto');
  assert.equal(trip.manual_rate, 0);
  assert.equal(trip.auto_rate, 152.5);
  // 新しい自動の値（7日以内）なら、旅行のレートで保存し、出所は自動
  const fresh = await open(w, String(w.autoEnded), { now: NOW });
  assert.equal(fresh.r.plan.kind, 'trip');
  assert.deepEqual(await fresh.r.save(fresh.r.evaluate(FIELDS({ amountText: '2', memo: '自動', date: '2026-05-09' })).input), { kind: 'saved' });
  const auto = (await rows(w.db)).find((x) => x.memo === '自動');
  assert.equal(auto.rate_used, 152.5);
  assert.equal(auto.rate_source, 'auto');
  assert.equal(auto.rate_date, '2026-12-06');
  assert.equal(auto.rate_provider, 'frankfurter');
});

test('B6-H7 選んだ記録日が entry_date に入り、保存した日時（created_at）は保存した瞬間の端末の値のまま', async () => {
  const w = await newWorld();
  const { r } = await open(w, String(w.ended));
  const t0 = Date.now();
  assert.deepEqual(await r.save(r.evaluate(FIELDS({ date: '2026-05-03' })).input), { kind: 'saved' });
  const t1 = Date.now();
  const [row] = await rows(w.db);
  assert.equal(row.entry_date, '2026-05-03');
  // created_at は UTC の文字（`YYYY-MM-DD HH:MM:SS` か ISO）。保存の前後の間の時刻
  const ms = Date.parse(String(row.created_at).includes('T') ? row.created_at : `${row.created_at.replace(' ', 'T')}Z`);
  assert.ok(ms >= t0 - 2000 && ms <= t1 + 2000, `created_at は保存した瞬間（${row.created_at}）`);
  assert.notEqual(String(row.created_at).slice(0, 10), '2026-05-03');
  // 期間の外の日・形の違う日は、保存する値を作らない（hook は何も書かない）
  for (const date of ['2026-04-30', '2026-05-11', '2026-02-30', '']) assert.equal(r.evaluate(FIELDS({ date })).input, null, date);
  assert.equal((await rows(w.db)).length, 1);
});

test('B6-H8 画面を閉じる：効果の後始末が、読み込みの結果を捨てる（閉じた後の結果で状態を変えない）', async () => {
  const w = await newWorld();
  const h = await loadTripRecordAddSlice({ db: w.db, isPro: true, now: NOW });
  h.render(String(w.ended));
  const calls = h.ctx.setterCalls;
  h.unmount();
  await h.settle();
  assert.equal(h.ctx.setterCalls, calls, '閉じた後の読み込みの結果は状態へ入れない');
  // 旅行の id が変わった描画：古い結果は使わず、読み込み中になる（別の旅行の行を出さない）
  const h2 = await loadTripRecordAddSlice({ db: w.db, isPro: true, now: NOW });
  h2.render(String(w.ended));
  await h2.settle();
  assert.equal(h2.render(String(w.ended)).gate.kind, 'ready');
  assert.equal(h2.render(String(w.other)).gate.kind, 'loading');
  await h2.settle();
  assert.equal(h2.render(String(w.other)).gate.kind, 'notAllowed', '生きている旅行');
});
