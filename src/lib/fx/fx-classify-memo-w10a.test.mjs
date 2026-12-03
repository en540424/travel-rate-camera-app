/**
 * W-10a（W-09 の確認の検品 d523764 の指摘への対応）：
 *  - 新小-10・新小-12：「最後の読みだけ失敗」「`trip_changed` で別の自動の旅行へ切り替えた」後、kv のスナップショットは新しいのに旅行は古いまま。
 *    通信しない反映の入口（契機 `stored`・間隔の内側の `not_due`）が、この2つの場面を拾う
 *  - 新小-11：読めなかった試みを失敗の回数に数える（**今の動きを固定**。変えるかは Human が決める）
 *  - 試験の不足（検品者の生き残り Q06・Q07・Q09・Q11・Q14・Q16・Q17・Q32・Q35・Q36・Q39）：落ちる試験
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';

import {
  ACC, HOUR, NOW, SVC, ST, autoTrip, autoVal, countWrites, fakeFetch, iso, makeDeps, manualTrip, memoryKv, newV8, relayBody, settingsJson, tripRow,
} from './fx-w09-kit.test.mjs';

const FXSTORE = await import('../../stores/fx-store.ts');

const OLD = { date: '2026-12-02', fetchedAt: '2026-12-02T10:00:00.000Z' };
const run = (deps, trigger, tier = 'pro_plus') => SVC.runFxRefresh(deps, { trigger, tier });
const snapshotOf = (kv) => JSON.parse(kv.data.get('fx_snapshot_v1'));
const stateOf = (kv) => JSON.parse(kv.data.get('fx_state_v1'));

/** 自動の旅行で値が無い（6列が NULL）旅行 */
async function valuelessAutoTrip(db, active = true) {
  const id = await manualTrip(db, 'USD', 'JPY', 150, active);
  await db.runAsync("UPDATE trips SET rate_mode = 'auto', manual_rate = 0 WHERE id = ?", id);
  return id;
}

/* ───────────── classifyNoWrite（0 件の時の見分け）：Q32・Q35・Q36 ───────────── */

test('Q32：0 件の後の読み直しで「確認待ち」になる行は、書ける行と数えない（割り込み＝trip_changed）', async () => {
  const db = await newV8();
  const id = await autoTrip(db, 'USD', 'JPY', autoVal('USD', 'JPY', 149, OLD));
  const real = ACC.createDbFxTripAccess(db);
  // 書く直前に、別の経路が値を大きく違う物（50）に変えた＝0 件。読み直すと、新しい値は急変（確認待ち）になる
  const trips = { ...real, setTripAutoRate: async (tid) => { await db.runAsync('UPDATE trips SET auto_rate = 50 WHERE id = ?', tid); return false; } };
  const r = await run(makeDeps({ db, kv: memoryKv({ fx_settings_v1: settingsJson() }), fetch: fakeFetch(), trips }), 'manual');
  deepEqual(r.tripUpdate, { kind: 'skipped', reason: 'trip_changed', tripId: id });
});

test('Q35：0 件の後の読み直しの計画は、取得の後の時刻（now）で立てる（保存済みが先の日付の時計の戻りの扱いが変わらない）', async () => {
  const db = await newV8();
  // 保存済みの取得日時が端末の今より1日先（時計が戻った跡）：新しい応答は「新しい」と扱って書く
  const future = { date: '2026-12-04', fetchedAt: iso(NOW.getTime() + 24 * HOUR) };
  const id = await autoTrip(db, 'USD', 'JPY', autoVal('USD', 'JPY', 149, future));
  const real = ACC.createDbFxTripAccess(db);
  const trips = { ...real, setTripAutoRate: async () => false }; // 条件が合っているのに 0 件（本当の失敗）
  const r = await run(makeDeps({ db, kv: memoryKv({ fx_settings_v1: settingsJson() }), fetch: fakeFetch(), trips }), 'manual');
  deepEqual(r.tripUpdate, { kind: 'failed', tripId: id, reason: 'not_applied' });
});

test('Q36・新小-12：0 件の後の読み直しは、書こうとした旅行の行で判定する（別の自動の旅行へ切り替わっていても、その旅行を書けると数えない）。その後の stored が切り替え先に入れる', async () => {
  const db = await newV8();
  const a = await autoTrip(db, 'USD', 'JPY', autoVal('USD', 'JPY', 149, OLD));
  const b = await valuelessAutoTrip(db, false); // 値の無い自動の旅行（使用中でない）
  const real = ACC.createDbFxTripAccess(db);
  const trips = {
    ...real,
    setTripAutoRate: async (tid, v) => {
      await db.runAsync('UPDATE trips SET is_active = CASE WHEN id = ? THEN 1 ELSE 0 END', b); // 書く直前に切り替え
      return real.setTripAutoRate(tid, v);
    },
  };
  const kv = memoryKv({ fx_settings_v1: settingsJson() });
  const f = fakeFetch();
  const deps = makeDeps({ db, kv, fetch: f, trips });
  const r = await run(deps, 'manual');
  deepEqual(r.tripUpdate, { kind: 'skipped', reason: 'trip_changed', tripId: a });
  equal((await tripRow(db, b)).auto_rate, null, '切り替え先は、取得の結果ではまだ値が無い（旅行を読んだ時は使用中でなかった）');
  // 通信しない反映の入口が、切り替え先の旅行に保存済みのスナップショットを入れる（画面を開いた時・旅行を切り替えた時に呼ぶ）
  const before = f.calls.length;
  const s = await SVC.runFxStored(makeDeps({ db, kv, fetch: f }), { tier: 'pro_plus' });
  equal(s.stored?.tripUpdate.kind, 'applied');
  equal(s.stored.tripUpdate.tripId, b);
  equal((await tripRow(db, b)).auto_rate, snapshotOf(kv).rates.JPY.rate);
  equal(f.calls.length, before, '通信は増えない');
  // 手動の再取得が間隔の内側（not_due）でも、同じ反映が起きる（もう入っているので何も起きない＝stored は付かない）
  const again = await run(makeDeps({ db, kv, fetch: f }), 'manual');
  deepEqual(again, { status: 'skipped', reason: 'not_due' });
});

/* ───────────── 新小-10：最後の読みだけ失敗 ───────────── */

test('新小-10：旅行へ書く直前の読みだけが失敗すると、kv のスナップショットは新しいのに旅行は古いまま。手動の再取得が not_due でも、通信しない反映が旅行へ入れる', async () => {
  for (const via of ['stored', 'manual']) {
    const db = await newV8();
    const id = await autoTrip(db, 'USD', 'JPY', autoVal('USD', 'JPY', 149, OLD));
    const kv = memoryKv({ fx_settings_v1: settingsJson() });
    const f = fakeFetch();
    const real = ACC.createDbFxTripAccess(db);
    const trips = { ...real, listTrips: async () => { const rows = await real.listTrips(); kv.failGet = true; return rows; } }; // 旅行を読んだ後に、置き場が読めなくなる
    const deps = makeDeps({ db, kv, fetch: f, trips });
    deepEqual(await run(deps, 'manual'), { status: 'skipped', reason: 'storage' });
    kv.failGet = false;
    equal(f.calls.length, 1);
    ok(snapshotOf(kv).rates.JPY.rate !== 149, 'スナップショットは新しい（保存してある）');
    equal((await tripRow(db, id)).auto_rate, 149, '旅行は古いまま');
    const setsBefore = kv.sets;
    const log = countWrites(db);
    const r = via === 'stored' ? await SVC.runFxStored(makeDeps({ db, kv, fetch: f }), { tier: 'pro_plus' }) : await run(makeDeps({ db, kv, fetch: f }), 'manual');
    equal(r.status, 'skipped', via);
    equal(r.reason, 'not_due', via);
    equal(r.stored?.tripUpdate.kind, 'applied', via);
    equal((await tripRow(db, id)).auto_rate, snapshotOf(kv).rates.JPY.rate, via);
    equal(f.calls.length, 1, `${via}：通信は増えない`);
    equal(kv.sets, setsBefore, `${via}：kv は書かない`);
    equal(log.writes.filter((w) => /UPDATE trips/i.test(w)).length, 1, `${via}：旅行へ1回`);
  }
});

/* ───────────── 新小-11・Q11・Q14・Q16・Q17：読めなかった試みのメモ ───────────── */

function memoSetup({ state } = {}) {
  const initial = {
    fx_settings_v1: settingsJson(),
    fx_state_v1: JSON.stringify(state ?? { lastAttemptAt: iso(NOW.getTime() - 30 * HOUR), lastSuccessAt: iso(NOW.getTime() - 30 * HOUR), lastError: null, consecutiveFailures: 0, nextAutoAttemptAt: null }),
  };
  return memoryKv(initial);
}

/** 1 回目の取得の最中だけ置き場が読めなくなる（結果は捨て、試みがメモリに残る）。以後の応答は `replies` の順 */
async function afterUnreadable({ kv, replies = [] }) {
  const db = await newV8();
  const id = await autoTrip(db, 'USD', 'JPY', autoVal('USD', 'JPY', 149, OLD));
  let clock = NOW.getTime();
  let calls = 0;
  const f = fakeFetch(() => {
    calls += 1;
    if (calls === 1) {
      kv.failGet = true;
      return Response.json(relayBody({}, new Date(clock)));
    }
    const reply = replies[calls - 2];
    return reply === 'fail' ? new Response('x', { status: 503 }) : Response.json(relayBody({}, new Date(clock)));
  });
  const deps = makeDeps({ db, kv, fetch: f, nowFn: () => new Date(clock) });
  const first = await run(deps, 'foreground');
  kv.failGet = false;
  return { db, id, f, deps, first, at: (ms) => { clock = NOW.getTime() + ms; }, run: (t) => run(deps, t) };
}

test('新小-11（今の動きを固定）：読めなかった試みは失敗の回数に数える。次の本物の失敗 1 回で回数 2・次の自動の試みは 3 時間後。メモは取り消し→同意し直しの後も残る。旅行への反映の失敗の記録は引き継ぐ。Q11・Q14', async () => {
  const F = { at: iso(NOW.getTime() - 2 * HOUR), tripId: 7, reason: 'not_applied' };
  const kv = memoSetup({ state: { lastAttemptAt: iso(NOW.getTime() - 30 * HOUR), lastSuccessAt: iso(NOW.getTime() - 30 * HOUR), lastError: null, consecutiveFailures: 0, nextAutoAttemptAt: null, tripUpdateFailure: F } });
  const w = await afterUnreadable({ kv, replies: ['fail'] });
  deepEqual(w.first, { status: 'skipped', reason: 'storage' });
  equal(kv.sets, 0, '置き場へは書かない');
  // 試みの時刻は取得の後の時刻（今）：10 分後はまだ間隔の内側（Q14）
  w.at(10 * 60_000);
  deepEqual(await w.run('foreground'), { status: 'skipped', reason: 'not_due' });
  equal(w.f.calls.length, 1);
  // 取り消し → 同意し直し：メモは残る（Human が決める事）
  kv.data.set('fx_settings_v1', JSON.stringify({ consent: null, periodicUpdate: true }));
  w.at(20 * 60_000);
  deepEqual(await w.run('foreground'), { status: 'skipped', reason: 'consent' });
  kv.data.set('fx_settings_v1', settingsJson());
  w.at(30 * 60_000);
  deepEqual(await w.run('foreground'), { status: 'skipped', reason: 'not_due' }, '同意し直しの後も、メモの間隔が残る');
  equal(w.f.calls.length, 1);
  // 1 時間後：次の本物の失敗
  w.at(HOUR);
  const r = await w.run('foreground');
  equal(r.status, 'failed');
  equal(w.f.calls.length, 2);
  const st = stateOf(kv);
  equal(st.consecutiveFailures, 2, '読めなかった試み 1 ＋ 本物の失敗 1');
  equal(st.nextAutoAttemptAt, iso(NOW.getTime() + HOUR + 3 * HOUR), '次の自動の試みは 3 時間後');
  equal(st.lastAttemptAt, iso(NOW.getTime() + HOUR));
  deepEqual(st.tripUpdateFailure, F, '旅行への反映の失敗の記録はメモからも引き継ぐ（Q11）');
});

test('Q17：状態を書けた後は、読めなかった試みのメモを消す（古いメモが、書けた状態の後ろから効き続けない）', async () => {
  const kv = memoSetup();
  const w = await afterUnreadable({ kv, replies: ['ok'] });
  equal(w.first.reason, 'storage');
  // 2 分後の手動の再取得が成功して、状態を書けた（メモは消える）
  w.at(2 * 60_000);
  equal((await w.run('manual')).status, 'fetched');
  equal(w.f.calls.length, 2);
  // 置き場の状態が古い物に戻った（キャッシュも無い）。メモが残っていれば、その間隔（NOW+1 時間）で止められてしまう
  kv.data.set('fx_state_v1', JSON.stringify({ lastAttemptAt: iso(NOW.getTime() - 30 * HOUR), lastSuccessAt: iso(NOW.getTime() - 30 * HOUR), lastError: null, consecutiveFailures: 0, nextAutoAttemptAt: null }));
  kv.data.delete('fx_snapshot_v1');
  w.at(3 * 60_000);
  equal((await w.run('foreground')).status, 'fetched', 'メモは消えているので、置き場の状態に従って取得する');
  equal(w.f.calls.length, 3);
});

test('Q16：メモと置き場の状態の試みの時刻が同じなら、置き場の状態を使う（メモが勝つのは、より新しい時だけ）', async () => {
  const kv = memoSetup();
  const w = await afterUnreadable({ kv, replies: ['ok'] });
  equal(w.first.reason, 'storage');
  // 置き場の状態：試みの時刻はメモと同じ（NOW）・失敗の回数 0・次の自動の試みの制限なし・最後の成功は古い
  kv.data.set('fx_state_v1', JSON.stringify({ lastAttemptAt: iso(NOW.getTime()), lastSuccessAt: iso(NOW.getTime() - 30 * HOUR), lastError: null, consecutiveFailures: 0, nextAutoAttemptAt: null }));
  w.at(10 * 60_000);
  equal((await w.run('foreground')).status, 'fetched', '同じ時刻なら、置き場の状態（制限なし）に従って取得する');
  equal(w.f.calls.length, 2);
});

/* ───────────── Q39：store ───────────── */

test('Q39：通信しなかった・結果を捨てた skipped（storage・consent・tier・platform・not_due）は、store を動かさない（失敗として写さない）', () => {
  const data = { ...FXSTORE.INITIAL_FX_STORE_DATA };
  for (const reason of ['storage', 'consent', 'tier', 'platform', 'not_due']) {
    deepEqual(FXSTORE.reduceRunResult(data, { status: 'skipped', reason }), data, reason);
  }
});

/* ───────────── Q06・Q07・Q09：読み直し用の設定の読み ───────────── */

test('Q06・Q09：読み直し（readSettingsChecked）は、設定が無い・壊れている時を「読めなかった」にしない（読めて同意が無い＝ok:true・settings:null）。読めなかった時だけ ok:false', async () => {
  for (const [label, init] of [['設定が無い', {}], ['壊れている', { fx_settings_v1: '{{{' }], ['配列', { fx_settings_v1: '[1]' }], ['文字列でない値', { fx_settings_v1: 'null' }]]) {
    const s = ST.createFxStorage(memoryKv(init).io, { now: () => NOW });
    deepEqual(await s.readSettingsChecked(), { ok: true, settings: null }, label);
    equal(await s.readConsentStatus(), 'none', label);
  }
  const kv = memoryKv({ fx_settings_v1: settingsJson() });
  kv.failGet = true;
  deepEqual(await ST.createFxStorage(kv.io, { now: () => NOW }).readSettingsChecked(), { ok: false });
});

test('Q07：読み直し（readSettingsChecked・readConsentStatus・readSettings）は、渡された時計で同意の日時を検査する（未来の acceptedAt は無効）', async () => {
  const kv = memoryKv({ fx_settings_v1: settingsJson() }); // acceptedAt は 2026-12-01
  const early = () => new Date('2026-11-01T00:00:00.000Z'); // 端末の時計が、同意の日時より前に戻っている
  const s = ST.createFxStorage(kv.io, { now: early });
  const checked = await s.readSettingsChecked();
  equal(checked.ok, true);
  equal(checked.settings?.consent ?? null, null, '渡された時計では、acceptedAt は未来＝無効');
  equal((await s.readSettings())?.consent ?? null, null);
  equal(await s.readConsentStatus(), 'none');
  const later = ST.createFxStorage(kv.io, { now: () => NOW });
  equal((await later.readSettingsChecked()).settings.consent.version, 1);
  equal(await later.readConsentStatus(), 'present');
});

test('（補）manualTrip を使う前提：手動の旅行には stored も何も起きない（import の確認）', async () => {
  const db = await newV8();
  await manualTrip(db, 'USD', 'JPY', 150, true);
  const kv = memoryKv({ fx_settings_v1: settingsJson() });
  deepEqual(await SVC.runFxStored(makeDeps({ db, kv, fetch: fakeFetch() }), { tier: 'pro_plus' }), { status: 'skipped', reason: 'not_due' });
});
