/**
 * W-09：`fx-service`（契機 → 取得 → 検査 → 保存 → 使用中の旅行へ反映）。設計書 §4-7・§4-9・§4-13・INV-01・INV-08・INV-11・合格の線 3〜7。
 * 偽の `fetch`（本物のネットワークへ出ない）・偽の kv・node:sqlite の本物の DB（`migrateDatabase`・`trip-auto-rate.ts`）で動かす。
 *
 *   取得の結果の全種類（200 正常／200 stale／503／タイムアウト／ネットワークの例外／壊れた JSON／形の違い／一部の通貨が落ちる／全通貨が落ちる／
 *     急変／33通貨より少ない／取得日時が未来／模擬の値が本番の出所から来る）— 失敗では最後の成功を上書きしない
 *   失敗の後の間隔（1・3・6・24 時間）と成功で 0・同時の契機が1本
 *   旅行への反映：自動の使用中の旅行だけ1回・書かない旅行・急変は確認・取得日時を揃える・書いた旅行の id を返す
 *   条件⑤：書き込みの例外・not_applied・invalid_auto_rate を「更新に失敗」として残す（成功にしない・落とさない・取得の失敗の間隔を始めない）
 *   INV-01・T-FX-3：取得 → 旅行への反映の前後で `conversion_history` の全行が同じ。INV-08：`manual_rate`・`exchange_rates` が同じ。INV-11
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';

import {
  ACC, CUR, DAY, HOUR, MOCK, NOW, RELAY_URL, RC, SNAP, SRC, ST, SVC, allHistory, allRates, allTrips, autoTrip, autoVal, countWrites,
  fakeFetch, H, iso, jsonRes, makeDeps, manualTrip, newV7, newV8, readyKv, relayBody, tripRow,
} from './fx-w09-kit.test.mjs';

const run = (deps, trigger = 'manual', tier = 'pro_plus', hooks) => SVC.runFxRefresh(deps, { trigger, tier }, hooks);
const stateOf = (kv) => JSON.parse(kv.data.get('fx_state_v1'));
const snapOf = (kv) => JSON.parse(kv.data.get('fx_snapshot_v1'));
const SIX = ['auto_rate', 'auto_rate_local', 'auto_rate_home', 'auto_rate_date', 'auto_rate_provider', 'auto_rate_fetched_at'];
const sixOf = (row) => Object.fromEntries(SIX.map((k) => [k, row[k]]));
const OLD = { date: '2026-12-02', fetchedAt: '2026-12-02T10:00:00.000Z' };

/** 使用中の自動の旅行（USD→JPY・昨日の値 149）が1つある世界 */
async function world({ fetch = fakeFetch(), kvInit, trip = 'auto', now = NOW, tripValue = autoVal('USD', 'JPY', 149, OLD) } = {}) {
  const db = await newV8();
  const kv = kvInit ?? readyKv();
  let id;
  if (trip === 'auto') id = await autoTrip(db, 'USD', 'JPY', tripValue);
  else if (trip === 'manual') id = await manualTrip(db, 'USD', 'JPY', 150);
  const deps = makeDeps({ db, kv, fetch, now });
  return { db, kv, fetch, deps, id };
}

/* ───────────── 取得の結果の全種類 ───────────── */

test('200 正常：スナップショットを保存し、使用中の自動の旅行へ1回書き、書いた旅行の id を返す。状態は成功（失敗 0・間隔なし）', async () => {
  const w = await world();
  const log = countWrites(w.db);
  const r = await run(w.deps);
  equal(r.status, 'fetched');
  equal(w.fetch.calls.length, 1);
  deepEqual(r.updatedTripIds, [w.id]);
  deepEqual(r.tripUpdate, { kind: 'applied', tripId: w.id });
  equal(r.snapshotSaved && r.stateSaved, true);
  deepEqual(snapOf(w.kv), r.snapshot, '保存したものと結果が同じ');
  equal(r.snapshot.via, 'relay');
  equal(r.snapshot.receivedAt, NOW.toISOString());
  const expected = SNAP.pairFromSnapshot(r.snapshot, 'USD', 'JPY');
  deepEqual(sixOf(await tripRow(w.db, w.id)), {
    auto_rate: expected.rate, auto_rate_local: 'USD', auto_rate_home: 'JPY', auto_rate_date: expected.date, auto_rate_provider: 'frankfurter', auto_rate_fetched_at: expected.fetchedAt,
  });
  equal(log.writes.filter((s) => /UPDATE\s+trips/i.test(s)).length, 1, '旅行への書き込みは1回');
  equal(log.writes.length, 1, 'DB への書き込みはそれだけ');
  deepEqual(stateOf(w.kv), { lastAttemptAt: NOW.toISOString(), lastSuccessAt: NOW.toISOString(), lastError: null, consecutiveFailures: 0, nextAutoAttemptAt: null, tripUpdateFailure: null });
  // 書いた後、画面と同じ読み方（resolveTripRate）が自動・新しい値になる
  const resolved = RC.resolveTripRate(await tripRow(w.db, w.id), NOW, false);
  deepEqual([resolved.mode, resolved.rate, resolved.staleness], ['auto', expected.rate, 'fresh']);
  // 通信の直前に「取得中」の印の関数が1回だけ呼ばれる
  const w2 = await world();
  let started = 0;
  await run(w2.deps, 'manual', 'pro', { onFetchStart: () => { started += 1; } });
  equal(started, 1);
});

test('200 stale（出所から取れず最後の成功を配っている・古い fetched_at）：使える。古さは fetchedAt で決まる（receivedAt ではない）', async () => {
  const w = await world({ fetch: fakeFetch(() => jsonRes(relayBody({ status: 'stale', fetched_at: iso(NOW.getTime() - 3 * DAY) }))), tripValue: autoVal('USD', 'JPY', 149, { date: '2026-11-20', fetchedAt: '2026-11-20T10:00:00.000Z' }) });
  const r = await run(w.deps);
  equal(r.status, 'fetched');
  equal(r.snapshot.receivedAt, NOW.toISOString(), '端末の今');
  equal(r.snapshot.fetchedAt, iso(NOW.getTime() - 3 * DAY));
  const row = await tripRow(w.db, w.id);
  equal(row.auto_rate_fetched_at, iso(NOW.getTime() - 3 * DAY));
  equal(RC.resolveTripRate(row, NOW, false).staleness, 'stale', '3日前の取得は stale（receivedAt で測ると fresh に見えてしまう）');
  const w2 = await world({ fetch: fakeFetch(() => jsonRes(relayBody({ status: 'stale', fetched_at: iso(NOW.getTime() - 8 * DAY) }))), tripValue: autoVal('USD', 'JPY', 149, { date: '2026-11-10', fetchedAt: '2026-11-10T10:00:00.000Z' }) });
  equal((await run(w2.deps)).status, 'fetched');
  equal(RC.resolveTripRate(await tripRow(w2.db, w2.id), NOW, false).staleness, 'needs_confirmation');
});

/** 取得が失敗する世界（前の成功のスナップショット・旅行の値が入っている）。失敗が最後の成功を壊さないことを見る */
async function failingWorld(fetch, { trip = 'auto' } = {}) {
  const good = await world({ trip });
  await run(good.deps); // 1回成功させて、スナップショットと旅行の値を作る
  const before = { snapshot: good.kv.data.get('fx_snapshot_v1'), trips: await allTrips(good.db) };
  const later = new Date(NOW.getTime() + 2 * HOUR);
  const deps = makeDeps({ db: good.db, kv: good.kv, fetch, nowFn: () => later });
  return { ...good, fetch, deps, before, later };
}

test('失敗：503・ネットワークの例外・壊れた JSON・形の違い → 失敗の種類が状態に残り、最後の成功のスナップショットと旅行の値は1文字も変わらない', async () => {
  const cases = [
    ['503', () => jsonRes({ error: 'unavailable' }, 503), 'http'],
    ['ネットワークの例外', () => { throw new TypeError('Network request failed'); }, 'network'],
    ['壊れた JSON', () => new Response('<html>', { status: 200 }), 'invalid'],
    ['配列', () => jsonRes([]), 'invalid'],
    ['rates が無い', () => jsonRes({ ...relayBody(), rates: undefined }), 'invalid'],
    ['schema が違う', () => jsonRes(relayBody({ schema: 2 })), 'invalid'],
  ];
  for (const [label, handler, error] of cases) {
    const w = await failingWorld(fakeFetch(handler));
    const r = await run(w.deps);
    equal(r.status, 'failed', label);
    equal(r.error, error, label);
    equal(w.kv.data.get('fx_snapshot_v1'), w.before.snapshot, `${label}: 最後の成功のスナップショットを上書き・削除しない`);
    deepEqual(await allTrips(w.db), w.before.trips, `${label}: 旅行の値を消さない・書かない`);
    const st = stateOf(w.kv);
    equal(st.lastError, error, label);
    equal(st.consecutiveFailures, 1, label);
    equal(st.lastSuccessAt, NOW.toISOString(), `${label}: 最後の成功の時刻は残る`);
    equal(st.lastAttemptAt, w.later.toISOString(), label);
    equal(st.nextAutoAttemptAt, iso(w.later.getTime() + HOUR), `${label}: 次の自動の試みは1時間後`);
  }
});

test('失敗：タイムアウト（10秒の打ち切り・AbortSignal）。signal を無視して返らない fetch でも timeout になり、最後の成功は残る', async () => {
  const w = await failingWorld(fakeFetch(() => new Promise(() => undefined)));
  const source = SRC.createFxSource('relay', { fetch: w.fetch, relayUrl: RELAY_URL, now: () => w.later, timeoutMs: 20 });
  const deps = SVC.createFxServiceDeps({ storage: ST.createFxStorage(w.kv.io), trips: ACC.createDbFxTripAccess(w.db), now: () => w.later, source });
  const r = await run(deps);
  equal(r.status, 'failed');
  equal(r.error, 'timeout');
  equal(w.kv.data.get('fx_snapshot_v1'), w.before.snapshot);
  equal(stateOf(w.kv).lastError, 'timeout');
  deepEqual(await allTrips(w.db), w.before.trips);
});

test('一部の通貨が検査で落ちる：その通貨だけ落ちて保存される（取得不可になるだけ）。落ちた通貨が旅行の組なら旅行は書かない（今の値を残す）', async () => {
  const rates = MOCK.mockPerUsdRates(NOW);
  rates.KRW = { rate: -3, date: '2026-12-03' }; // 値が不正
  rates.THB = { rate: 33, date: '2020-01-01' }; // 日付が古い
  const w = await world({ fetch: fakeFetch(() => jsonRes(relayBody({ rates }))) });
  const r = await run(w.deps);
  equal(r.status, 'fetched');
  ok(!('KRW' in r.snapshot.rates) && !('THB' in r.snapshot.rates));
  ok('JPY' in r.snapshot.rates && 'EUR' in r.snapshot.rates);
  equal(r.tripUpdate.kind, 'applied', 'USD→JPY は書ける');
  const db = await newV8();
  const id = await autoTrip(db, 'KRW', 'JPY', autoVal('KRW', 'JPY', 0.11, OLD));
  const before = await tripRow(db, id);
  const r2 = await run(makeDeps({ db, kv: readyKv(), fetch: fakeFetch(() => jsonRes(relayBody({ rates }))) }));
  equal(r2.status, 'fetched');
  deepEqual(r2.tripUpdate, { kind: 'skipped', reason: 'no_pair', tripId: id });
  deepEqual(await tripRow(db, id), before);
  deepEqual(r2.updatedTripIds, []);
});

test('全通貨が検査で落ちる（USD だけが残る）→ invalid の失敗。最後の成功を上書きしない', async () => {
  const allBad = Object.fromEntries(CUR.CURRENCY_CODES.map((c) => [c, { rate: 'x', date: '2026-12-03' }]));
  const w = await failingWorld(fakeFetch(() => jsonRes(relayBody({ rates: allBad }))));
  const r = await run(w.deps);
  equal(r.status, 'failed');
  equal(r.error, 'invalid');
  equal(w.kv.data.get('fx_snapshot_v1'), w.before.snapshot);
  deepEqual(await allTrips(w.db), w.before.trips);
  for (const rates of [{}, { USD: { rate: 1, date: '2026-12-03' } }]) {
    const x = await failingWorld(fakeFetch(() => jsonRes(relayBody({ rates }))));
    equal((await run(x.deps)).error, 'invalid');
    equal(x.kv.data.get('fx_snapshot_v1'), x.before.snapshot);
  }
});

test('急変：スナップショットの suspect に入れて保存する（値は捨てない）。旅行の今の値と比べて 30% を超えると旅行へは書かず確認（confirm）。30% 以内は書く', async () => {
  const w = await world({ fetch: fakeFetch(() => jsonRes(relayBody())) });
  await run(w.deps); // 前回のスナップショット（JPY=150）と旅行の値 150
  const later = new Date(NOW.getTime() + 2 * HOUR);
  const next = MOCK.mockPerUsdRates(later);
  next.JPY = { rate: 250, date: '2026-12-03' }; // 150 → 250（+66%）
  const rowBefore = await tripRow(w.db, w.id);
  const deps2 = makeDeps({ db: w.db, kv: w.kv, fetch: fakeFetch(() => jsonRes(relayBody({ rates: next }, later))), nowFn: () => later });
  const log = countWrites(w.db);
  const r = await run(deps2);
  equal(r.status, 'fetched');
  ok(r.snapshot.suspect.includes('JPY'));
  equal(snapOf(w.kv).rates.JPY.rate, 250, '値は捨てずに保存する');
  equal(r.tripUpdate.kind, 'confirm');
  equal(r.tripUpdate.value.rate, 250);
  equal(r.tripUpdate.previousRate, 150);
  deepEqual(r.updatedTripIds, []);
  deepEqual(await tripRow(w.db, w.id), rowBefore, '確認なしに旅行へ書かない');
  equal(log.writes.filter((s) => /UPDATE\s+trips/i.test(s)).length, 0);
  // 30% 以内（旅行の値 150 → 190）は書く
  const later2 = new Date(later.getTime() + 2 * HOUR);
  const edge = MOCK.mockPerUsdRates(later2);
  edge.JPY = { rate: 190, date: '2026-12-03' };
  const r3 = await run(makeDeps({ db: w.db, kv: w.kv, fetch: fakeFetch(() => jsonRes(relayBody({ rates: edge }, later2))), nowFn: () => later2 }));
  equal(r3.tripUpdate.kind, 'applied');
  equal((await tripRow(w.db, w.id)).auto_rate, 190);
});

test('33通貨より少ない応答（5通貨だけ）：保存され、無い通貨は取得不可。組が揃えば旅行へ書く', async () => {
  const few = MOCK.mockPerUsdRates(NOW);
  const rates = { USD: few.USD, JPY: few.JPY, EUR: few.EUR, KRW: few.KRW, THB: few.THB };
  const w = await world({ fetch: fakeFetch(() => jsonRes(relayBody({ rates }))) });
  const r = await run(w.deps);
  equal(r.status, 'fetched');
  deepEqual(Object.keys(r.snapshot.rates).sort(), ['EUR', 'JPY', 'KRW', 'THB', 'USD']);
  equal(r.tripUpdate.kind, 'applied');
});

test('取得日時が端末の今より先：6時間ちょうどは通す・超えると invalid（最後の成功を上書きしない）', async () => {
  // 2回目の取得の時刻（failingWorld の later）から見て、取得日時が ms 先
  const LATER = NOW.getTime() + 2 * HOUR;
  const at = (base, ms) => fakeFetch(() => jsonRes(relayBody({ fetched_at: iso(base + ms) })));
  equal((await run((await world({ fetch: at(NOW.getTime(), 6 * HOUR) })).deps)).status, 'fetched', '6時間ちょうどは通す');
  const okLater = await failingWorld(at(LATER, 6 * HOUR));
  equal((await run(okLater.deps)).status, 'fetched', '2回目も6時間ちょうどは通す');
  for (const ms of [6 * HOUR + 1, 7 * HOUR, 30 * DAY, 365 * DAY]) {
    const w = await failingWorld(at(LATER, ms));
    const r = await run(w.deps);
    equal(r.status, 'failed', String(ms));
    equal(r.error, 'invalid');
    equal(w.kv.data.get('fx_snapshot_v1'), w.before.snapshot);
    deepEqual(await allTrips(w.db), w.before.trips);
  }
});

test('模擬の値が本番の出所から来る：中継が provider=mock を返しても通らない（invalid）。模擬の出所を選んだ Build（mock）だけ通る', async () => {
  const w = await failingWorld(fakeFetch(() => jsonRes(relayBody({ provider: 'mock' }))));
  const r = await run(w.deps);
  equal(r.status, 'failed');
  equal(r.error, 'invalid');
  equal(w.kv.data.get('fx_snapshot_v1'), w.before.snapshot);
  const db = await newV8();
  const id = await autoTrip(db, 'USD', 'JPY', autoVal('USD', 'JPY', 149, OLD));
  const f = fakeFetch();
  const rm = await run(makeDeps({ db, kv: readyKv(), fetch: f, sourceKind: 'mock' }));
  equal(rm.status, 'fetched');
  equal(rm.snapshot.provider, 'mock');
  equal(f.calls.length, 0, '模擬は通信しない');
  equal((await tripRow(db, id)).auto_rate_provider, 'mock');
});

test('URL が空（unconfigured）：fetch を呼ばず、失敗として状態に残る', async () => {
  const f = fakeFetch();
  const w = await world({ fetch: f });
  const r = await run(makeDeps({ db: w.db, kv: w.kv, fetch: f, relayUrl: '' }));
  equal(r.status, 'failed');
  equal(r.error, 'unconfigured');
  equal(f.calls.length, 0);
  equal(w.kv.data.has('fx_snapshot_v1'), false);
  equal(stateOf(w.kv).lastError, 'unconfigured');
});

/* ───────────── 失敗の後の間隔・同時の契機 ───────────── */

test('失敗の後の自動の間隔は 1・3・6・24・24 時間。launch は間隔の内側（1ミリ秒前）では通信せず、境目ちょうどで通信する。手動は60秒の間隔だけ。成功で 0 に戻る', async () => {
  const db = await newV8();
  await autoTrip(db);
  const kv = readyKv();
  let clock = NOW.getTime();
  const f = fakeFetch(() => jsonRes({ error: 'unavailable' }, 503));
  const deps = makeDeps({ db, kv, fetch: f, nowFn: () => new Date(clock) });
  const expectHours = [1, 3, 6, 24, 24, 24];
  for (let n = 0; n < expectHours.length; n += 1) {
    const r = await run(deps, 'launch');
    equal(r.status, 'failed', `n=${n + 1}`);
    const st = stateOf(kv);
    equal(st.consecutiveFailures, n + 1);
    equal(st.nextAutoAttemptAt, iso(clock + expectHours[n] * HOUR), `n=${n + 1}`);
    const calls = f.calls.length;
    clock += expectHours[n] * HOUR - 1;
    equal((await run(deps, 'launch')).status, 'skipped', `n=${n + 1}: 1ミリ秒前`);
    equal(f.calls.length, calls);
    clock += 1;
  }
  const before = f.calls.length;
  equal((await run(deps, 'manual')).status, 'failed', '手動はバックオフに縛られない（最後の試みは24時間前）');
  equal(f.calls.length, before + 1);
  equal((await run(deps, 'manual')).status, 'skipped', '最後の試みから60秒未満');
  clock += 60_000;
  equal((await run(deps, 'manual')).status, 'failed');
  clock += 2 * HOUR;
  const okDeps = makeDeps({ db, kv, fetch: fakeFetch(), nowFn: () => new Date(clock) });
  equal((await run(okDeps, 'manual')).status, 'fetched');
  const st = stateOf(kv);
  equal(st.consecutiveFailures, 0);
  equal(st.nextAutoAttemptAt, null);
  equal(st.lastError, null);
});

test('同時の契機は1本：実行中に別の契機（別の依存・別のプラン）が来ても同じ Promise を待ち、fetch は1回。終わったら次の契機は通信できる。失敗しても詰まらない', async () => {
  const w = await world({ fetch: fakeFetch(() => new Promise((resolve) => setTimeout(() => resolve(jsonRes(relayBody())), 30))) });
  const other = makeDeps({ db: w.db, kv: w.kv, fetch: w.fetch });
  const [r1, r2, r3] = await Promise.all([run(w.deps, 'manual', 'pro_plus'), run(other, 'launch', 'pro'), run(w.deps, 'foreground', 'pro_plus')]);
  equal(w.fetch.calls.length, 1);
  equal(r1, r2);
  equal(r1, r3);
  equal(r1.status, 'fetched');
  const later = new Date(NOW.getTime() + 2 * HOUR);
  const again = makeDeps({ db: w.db, kv: w.kv, fetch: w.fetch, nowFn: () => later });
  equal((await run(again, 'manual')).status, 'fetched');
  equal(w.fetch.calls.length, 2);
  const bad = fakeFetch(() => { throw new Error('x'); });
  const d2 = makeDeps({ db: w.db, kv: w.kv, fetch: bad, nowFn: () => new Date(later.getTime() + 2 * HOUR) });
  equal((await run(d2, 'manual')).status, 'failed');
  const d3 = makeDeps({ db: w.db, kv: w.kv, fetch: w.fetch, nowFn: () => new Date(later.getTime() + 4 * HOUR) });
  equal((await run(d3, 'manual')).status, 'fetched');
});

test('内部の例外は外へ出さない（status: error）。そのあとも次の契機は動く', async () => {
  const w = await world();
  const boom = { ...w.deps, storage: { ...w.deps.storage, readSettings: async () => { throw new Error('kv exploded'); } } };
  deepEqual(await run(boom), { status: 'error' });
  equal(w.fetch.calls.length, 0);
  equal((await run(w.deps)).status, 'fetched');
  const w2 = await world();
  deepEqual(await run({ ...w2.deps, now: () => { throw new Error('x'); } }), { status: 'error' });
});

/* ───────────── 旅行への反映 ───────────── */

test('書かない旅行：使用中でない自動の旅行・手動・国内・R3・アーカイブした旅行・使用中の旅行が無い・旅行が無い（行が1文字も変わらず、DB の書き込み0）', async () => {
  const cases = [
    ['使用中でない自動（使用中の手動より後）', async (db) => { await manualTrip(db, 'USD', 'JPY', 150, true); await autoTrip(db, 'USD', 'JPY', autoVal('USD', 'JPY', 149, OLD), false); }],
    ['使用中でない自動（使用中の手動より先）', async (db) => { await autoTrip(db, 'USD', 'JPY', autoVal('USD', 'JPY', 149, OLD), false); await manualTrip(db, 'USD', 'JPY', 150, true); }],
    ['手動', async (db) => { await manualTrip(db, 'USD', 'JPY', 150, true); }],
    ['国内（USD→USD）', async (db) => { await manualTrip(db, 'USD', 'USD', 0, true); }],
    ['R3（自動の行に手入力）', async (db) => { const id = await autoTrip(db); await db.runAsync('UPDATE trips SET manual_rate = 140 WHERE id = ?', id); }],
    ['アーカイブ', async (db) => { const id = await autoTrip(db); await db.runAsync("UPDATE trips SET archived_at = datetime('now') WHERE id = ?", id); }],
    ['使用中の旅行が無い', async (db) => { await autoTrip(db, 'USD', 'JPY', autoVal('USD', 'JPY', 149, OLD), false); }],
    ['旅行が無い', async () => undefined],
  ];
  for (const [label, setup] of cases) {
    const db = await newV8();
    await setup(db);
    const before = await allTrips(db);
    const log = countWrites(db);
    const r = await run(makeDeps({ db, kv: readyKv(), fetch: fakeFetch() }));
    equal(r.status, 'fetched', label);
    equal(r.tripUpdate.kind, 'skipped', label);
    deepEqual(r.updatedTripIds, [], label);
    deepEqual(await allTrips(db), before, label);
    equal(log.writes.length, 0, `${label}: DB への書き込みは0`);
  }
});

test('円でない基準通貨の旅行（KRW→EUR）：クロスレートを書く', async () => {
  const db = await newV8();
  const id = await autoTrip(db, 'KRW', 'EUR', autoVal('KRW', 'EUR', 0.0006, OLD));
  const r = await run(makeDeps({ db, kv: readyKv(), fetch: fakeFetch() }));
  equal(r.tripUpdate.kind, 'applied');
  const rates = MOCK.mockPerUsdRates(NOW);
  const row = await tripRow(db, id);
  equal(row.auto_rate, rates.EUR.rate / rates.KRW.rate);
  equal(row.auto_rate_local, 'KRW');
  equal(row.auto_rate_home, 'EUR');
});

test('取得日時を揃えて書く（条件④）：中継の fetched_at が +00:00・秒なし・+09:00 でも落とさず、決まった形で書く。スナップショットには受け取った値のまま', async () => {
  for (const [given, want] of [
    ['2026-12-03T11:55:00+00:00', '2026-12-03T11:55:00.000Z'],
    ['2026-12-03T11:55Z', '2026-12-03T11:55:00.000Z'],
    ['2026-12-03T11:55:00Z', '2026-12-03T11:55:00.000Z'],
    ['2026-12-03T20:55:00+09:00', '2026-12-03T11:55:00.000Z'],
  ]) {
    const w = await world({ fetch: fakeFetch(() => jsonRes(relayBody({ fetched_at: given }))) });
    const r = await run(w.deps);
    equal(r.status, 'fetched', given);
    equal(r.tripUpdate.kind, 'applied', `${given}: 落とさない`);
    equal((await tripRow(w.db, w.id)).auto_rate_fetched_at, want, given);
    equal(r.snapshot.fetchedAt, given, 'スナップショットは受け取った値');
  }
});

test('INV-11：旅行の6列は、kv に保存した同じ1つのスナップショットから pairFromSnapshot で作った値と一致する（前回の値が混ざらない）', async () => {
  const w = await world();
  await run(w.deps);
  const later = new Date(NOW.getTime() + 2 * HOUR);
  const rates = MOCK.mockPerUsdRates(later);
  rates.JPY = { rate: 160, date: '2026-12-03' }; // 前回(150)から +6.7%
  const deps = makeDeps({
    db: w.db, kv: w.kv, nowFn: () => later,
    fetch: fakeFetch(() => jsonRes(relayBody({ rates, provider: 'ecb', fetched_at: iso(later.getTime() - HOUR) }, later))),
  });
  equal((await run(deps)).status, 'fetched');
  const stored = await ST.createFxStorage(w.kv.io, { isKnownCurrency: CUR.isCurrencyCode }).readSnapshot();
  const expected = SNAP.pairFromSnapshot(stored, 'USD', 'JPY');
  deepEqual(sixOf(await tripRow(w.db, w.id)), {
    auto_rate: expected.rate, auto_rate_local: 'USD', auto_rate_home: 'JPY', auto_rate_date: expected.date, auto_rate_provider: 'ecb', auto_rate_fetched_at: expected.fetchedAt,
  });
  equal(expected.rate, 160);
});

test('版 7 の DB（v8 の列が無い＝今の本番の DB）：fx-service は旅行の読みで落ちず、書き込みは0。launch は旅行が自動でないので通信しない', async () => {
  const db = await newV7();
  await manualTrip(db, 'USD', 'JPY', 150);
  const log = countWrites(db);
  const f = fakeFetch();
  const deps = makeDeps({ db, kv: readyKv(), fetch: f });
  deepEqual(await run(deps, 'launch'), { status: 'skipped', reason: 'not_due' });
  equal(f.calls.length, 0);
  const r2 = await run(deps, 'manual');
  equal(r2.status, 'fetched');
  equal(r2.tripUpdate.kind, 'skipped');
  equal(log.writes.length, 0);
  ok(!('rate_mode' in (await db.getFirstAsync('SELECT * FROM trips'))));
});

/* ───────────── 条件⑤：旅行への反映の失敗 ───────────── */

test('⑤ 書き込みが投げる：スナップショットの保存は成功・旅行への反映は失敗、を区別して残す（fx_state_v1・結果）。成功にしない・投げない・取得の失敗の間隔を始めない', async () => {
  const w = await world();
  const throwing = { ...ACC.createDbFxTripAccess(w.db), setTripAutoRate: async () => { throw new Error('database is locked'); } };
  const deps = makeDeps({ db: w.db, kv: w.kv, fetch: w.fetch, trips: throwing });
  const rowBefore = await tripRow(w.db, w.id);
  const r = await run(deps);
  equal(r.status, 'fetched', '取得は成功');
  equal(r.snapshotSaved, true, 'スナップショットは保存できた');
  deepEqual(r.tripUpdate, { kind: 'failed', tripId: w.id, reason: 'write_error' });
  deepEqual(r.updatedTripIds, [], '書けていないので id を返さない');
  deepEqual(r.state.tripUpdateFailure, { at: NOW.toISOString(), tripId: w.id, reason: 'write_error' });
  deepEqual(stateOf(w.kv).tripUpdateFailure, { at: NOW.toISOString(), tripId: w.id, reason: 'write_error' });
  equal(stateOf(w.kv).lastError, null, '取得の失敗ではない');
  equal(stateOf(w.kv).consecutiveFailures, 0, 'バックオフを始めない');
  equal(stateOf(w.kv).nextAutoAttemptAt, null);
  ok(w.kv.data.has('fx_snapshot_v1'));
  deepEqual(await tripRow(w.db, w.id), rowBefore);
});

test('⑤ 書かなかった結果（not_applied：条件に合わず0件）は「更新に失敗」として残し、成功にしない。invalid_auto_rate（書く直前の検査で落ちる）も同じ', async () => {
  const w = await world();
  const zero = { ...ACC.createDbFxTripAccess(w.db), setTripAutoRate: async () => false };
  const r = await run(makeDeps({ db: w.db, kv: w.kv, fetch: w.fetch, trips: zero }));
  deepEqual(r.tripUpdate, { kind: 'failed', tripId: w.id, reason: 'not_applied' });
  equal(stateOf(w.kv).tripUpdateFailure.reason, 'not_applied');
  deepEqual(r.updatedTripIds, []);
  // 本物の DB で0件になる場合：旅行の H の生の値が NULL（読む側は 'JPY'）→ 書く側は生の値の一致が要るので SQL が0件
  const db = await newV8();
  const id = await autoTrip(db);
  await db.runAsync('UPDATE trips SET target_currency = NULL WHERE id = ?', id).catch(() => undefined);
  const row = await tripRow(db, id);
  if (row.target_currency === null) {
    const r2 = await run(makeDeps({ db, kv: readyKv(), fetch: fakeFetch() }));
    deepEqual(r2.tripUpdate, { kind: 'failed', tripId: id, reason: 'not_applied' });
  }
  // invalid_auto_rate：書く直前の検査（parseValue）が値を通さない時は、SQL を流さない
  const db3 = await newV8();
  const id3 = await autoTrip(db3, 'USD', 'JPY', autoVal('USD', 'JPY', 149, OLD));
  const log = countWrites(db3);
  const r3 = await run(makeDeps({ db: db3, kv: readyKv(), fetch: fakeFetch(), trips: { ...ACC.createDbFxTripAccess(db3), parseValue: () => null } }));
  deepEqual(r3.tripUpdate, { kind: 'failed', tripId: id3, reason: 'invalid_auto_rate' });
  equal(log.writes.length, 0, '書く前に止まる');
});

test('⑤ 失敗の記録は、取得が失敗しても引き継がれ、次に書けた成功で消える。旅行の一覧が読めない時は tripId なしで残す', async () => {
  const w = await world();
  const zero = { ...ACC.createDbFxTripAccess(w.db), setTripAutoRate: async () => false };
  await run(makeDeps({ db: w.db, kv: w.kv, fetch: w.fetch, trips: zero }));
  ok(stateOf(w.kv).tripUpdateFailure);
  const t1 = new Date(NOW.getTime() + 2 * HOUR);
  await run(makeDeps({ db: w.db, kv: w.kv, fetch: fakeFetch(() => jsonRes({}, 503)), nowFn: () => t1 }));
  equal(stateOf(w.kv).lastError, 'http');
  equal(stateOf(w.kv).tripUpdateFailure.reason, 'not_applied', '引き継ぐ');
  const t2 = new Date(NOW.getTime() + 4 * HOUR);
  const r = await run(makeDeps({ db: w.db, kv: w.kv, fetch: w.fetch, nowFn: () => t2 }));
  equal(r.tripUpdate.kind, 'applied');
  equal(stateOf(w.kv).tripUpdateFailure, null);
  const w2 = await world();
  const noList = { ...ACC.createDbFxTripAccess(w2.db), listTrips: async () => { throw new Error('x'); } };
  const r2 = await run(makeDeps({ db: w2.db, kv: w2.kv, fetch: w2.fetch, trips: noList }));
  deepEqual(r2.tripUpdate, { kind: 'failed', tripId: null, reason: 'write_error' });
  deepEqual(stateOf(w2.kv).tripUpdateFailure, { at: NOW.toISOString(), tripId: null, reason: 'write_error' });
  equal(r2.status, 'fetched');
});

test('kv の書き込みが失敗しても、投げない・成功にしない：snapshotSaved=false・stateSaved=false を返す', async () => {
  const w = await world();
  w.kv.failSet = true;
  const r = await run(w.deps);
  equal(r.status, 'fetched');
  equal(r.snapshotSaved, false);
  equal(r.stateSaved, false);
  const w2 = await world({ fetch: fakeFetch(() => jsonRes({}, 503)) });
  w2.kv.failSet = true;
  const r2 = await run(w2.deps);
  equal(r2.status, 'failed');
  equal(r2.stateSaved, false);
});

/* ───────────── INV-01・INV-08・T-FX-3（fx-service の経由） ───────────── */

test('T-FX-3：保存済みの記録は、取得 → 旅行への反映の前後で全行が同じ（成功・失敗・急変・書けない）。INV-08：manual_rate・exchange_rates・自動でない旅行も同じ', async () => {
  const db = await newV8();
  const m = await manualTrip(db, 'USD', 'JPY', 150, false);
  const dom = await manualTrip(db, 'USD', 'USD', 0, false);
  const kr = await autoTrip(db, 'KRW', 'JPY', autoVal('KRW', 'JPY', 0.1, OLD), false);
  const a = await autoTrip(db, 'USD', 'JPY', autoVal('USD', 'JPY', 100, OLD), true);
  for (const tripId of [m, dom, kr, a]) {
    await H.insertHistory(db, { currency: 'USD', foreign_amount: 10, jpy_amount: 1500, rate_used: 150, trip_id: tripId });
    await H.insertHistory(db, { currency: 'KRW', foreign_amount: 10000, jpy_amount: 1000, rate_used: 0.1, trip_id: tripId });
  }
  await db.runAsync("INSERT INTO exchange_rates (currency, rate) VALUES ('USD', 150)");
  const before = { history: await allHistory(db), rates: await allRates(db), trips: await allTrips(db) };
  ok(before.history.length >= 8);
  ok(before.rates.length >= 1);
  const kv = readyKv();
  const steps = [
    ['成功（旅行の値 100 → 150 は急変＝確認待ち）', fakeFetch(), NOW],
    ['失敗 503', fakeFetch(() => jsonRes({}, 503)), new Date(NOW.getTime() + 2 * HOUR)],
    ['ネットワーク', fakeFetch(() => { throw new Error('x'); }), new Date(NOW.getTime() + 4 * HOUR)],
  ];
  for (const [label, f, at] of steps) {
    await run(makeDeps({ db, kv, fetch: f, nowFn: () => at }));
    deepEqual(await allHistory(db), before.history, `${label}: conversion_history の全行が同じ`);
    deepEqual(await allRates(db), before.rates, `${label}: exchange_rates が同じ`);
    for (const t of await allTrips(db)) deepEqual(t, before.trips.find((x) => x.id === t.id), `${label}: 旅行の行が同じ（急変は確認なしに書かない）`);
  }
  // 急変でない値は使用中の自動の旅行にだけ書かれ、記録・予備の表・manual_rate・ほかの旅行は同じ
  const near = new Date(NOW.getTime() + 8 * HOUR);
  const rates = MOCK.mockPerUsdRates(near);
  rates.JPY = { rate: 105, date: '2026-12-03' };
  await run(makeDeps({ db, kv, fetch: fakeFetch(() => jsonRes(relayBody({ rates }, near))), nowFn: () => near }));
  equal((await tripRow(db, a)).auto_rate, 105);
  deepEqual(await allHistory(db), before.history);
  deepEqual(await allRates(db), before.rates);
  for (const t of await allTrips(db)) {
    equal(t.manual_rate, before.trips.find((x) => x.id === t.id).manual_rate);
    if (t.id !== a) deepEqual(t, before.trips.find((x) => x.id === t.id));
  }
});
