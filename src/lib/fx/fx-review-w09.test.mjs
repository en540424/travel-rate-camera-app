/**
 * W-09 の検品の指摘（中-2・中-5・中-6・小-1・小-5・小-6・小-8・小-12）を固定する試験。設計書 §4-7-6・§4-9・§4-13・INV-01・INV-08・INV-11。
 * 偽の `fetch`（本物のネットワークへ出ない）・偽の kv・node:sqlite の本物の DB（版 8）で、本物の `fx-service`・`fx-apply-core`・`fx-trip-access` を動かす。
 *
 *   中-2  結線を実行：取得の間に手動へ切り替え・削除・H や L の変更・アーカイブ・別の旅行へ切り替えがあっても、0 件で書かない（`manual_rate`・`rate_mode` が変わらない）
 *   中-5  レートの例との妥当性：別の組・値なしの旅行へ、目安の 10 倍を超える／1/10 に満たない値を確認なしに書かない（起動・前面復帰の経路）
 *   中-6  古い `fetched_at` の応答は、スナップショットも旅行も上書きしない（境目：同じは旅行へ書かない・スナップショットは受け取り日時を更新する）
 *   小-1  書き込みの SQL に使用中・アーカイブなしの条件（既にある呼び手の意味は変えない）
 *   小-5  同意の取り消しは、実行中の1本にも効く（書く直前に読み直す）
 *   小-6  kv が書けなくても、アプリの起動の間は間隔を守る
 *   小-8  同意は版が整数で今の版と一致・`acceptedAt` が今より許容を超えて先でない
 *   小-12 生き残りの変異を止める試験（Y04・Y05・Y08・Y16・Y17・Y18・Y34・Y35・Y36・Y46）
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';

import {
  A, ACC, CONSENT, CUR, DAY, HOUR, MOCK, NOW, ST, SVC, allHistory, allRates, allTrips, autoTrip, autoVal, countWrites,
  fakeFetch, iso, jsonRes, makeDeps, manualTrip, memoryKv, newV8, readyKv, relayBody, settingsJson, tripRow,
} from './fx-w09-kit.test.mjs';

const AP = await import('./fx-apply-core.ts');
const FXCFG = await import('../../config/fx.ts');

const run = (deps, trigger = 'manual', tier = 'pro_plus') => SVC.runFxRefresh(deps, { trigger, tier });
const OLD = { date: '2026-12-02', fetchedAt: '2026-12-02T10:00:00.000Z' };
const SIX = ['auto_rate', 'auto_rate_local', 'auto_rate_home', 'auto_rate_date', 'auto_rate_provider', 'auto_rate_fetched_at'];
const sixOf = (row) => Object.fromEntries(SIX.map((k) => [k, row[k]]));
const stateOf = (kv) => JSON.parse(kv.data.get('fx_state_v1'));
const bodyWithJpy = (jpy, now = NOW) => relayBody({ rates: { ...MOCK.mockPerUsdRates(now), JPY: { rate: jpy, date: '2026-12-03' } } }, now);

/* ───────────── 中-2：結線を実行する（取得の間・読みと書きの間に旅行が変わる） ───────────── */

/** 旅行の一覧を読んだ直後（書く前）に `mutate` を実行する旅行の入口（本物の DB・本物の書き込みの関数） */
function racingTrips(db, mutate) {
  const real = ACC.createDbFxTripAccess(db);
  return {
    ...real,
    async listTrips() {
      const rows = await real.listTrips();
      await mutate();
      return rows;
    },
  };
}

test('中-2：読みと書きの間に旅行が手動へ切り替わる／削除される／H・L が変わる／アーカイブされる／別の旅行へ切り替わると、0 件で書かない。manual_rate・rate_mode・自動の値が変わらない', async () => {
  const cases = [
    ['手動へ切り替え', (db, id) => A.switchTripToManual(db, id, 120), (row) => {
      equal(row.rate_mode, 'manual');
      equal(row.manual_rate, 120, '手動の値が 0 に戻らない');
      deepEqual(sixOf(row), { auto_rate: null, auto_rate_local: null, auto_rate_home: null, auto_rate_date: null, auto_rate_provider: null, auto_rate_fetched_at: null });
    }],
    ['削除', (db, id) => db.runAsync('DELETE FROM trips WHERE id = ?', id), (row) => equal(row, null)],
    ['L の変更（EUR へ）', (db, id) => A.changeAutoTripLocalCurrency(db, id, 'EUR', autoVal('EUR', 'JPY', 160, OLD)), (row) => {
      equal(row.base_currency, 'EUR');
      equal(row.rate_mode, 'auto');
      equal(row.auto_rate, 160, '新しい L の値のまま（USD の値で上書きしない）');
      equal(row.auto_rate_local, 'EUR');
    }],
    ['H の変更（EUR へ）', (db, id) => db.runAsync("UPDATE trips SET target_currency = 'EUR' WHERE id = ?", id), (row) => {
      equal(row.target_currency, 'EUR');
      equal(row.auto_rate, 149);
      equal(row.auto_rate_home, 'JPY', '今の H と組が合わない値は書かない');
    }],
    ['アーカイブ', (db, id) => db.runAsync("UPDATE trips SET archived_at = '2026-12-03 00:00:00', is_active = 0 WHERE id = ?", id), (row) => {
      ok(row.archived_at !== null);
      equal(row.auto_rate, 149, 'アーカイブした旅行を書き換えない');
    }],
    ['別の旅行へ切り替え（使用中でなくなる）', (db, id) => db.runAsync('UPDATE trips SET is_active = 0 WHERE id = ?', id), (row) => {
      equal(row.is_active, 0);
      equal(row.auto_rate, 149, '使用中でなくなった旅行を書き換えない');
    }],
  ];
  for (const [label, mutate, check] of cases) {
    const db = await newV8();
    const id = await autoTrip(db, 'USD', 'JPY', autoVal('USD', 'JPY', 149, OLD));
    const kv = readyKv();
    const f = fakeFetch();
    const deps = makeDeps({ db, kv, fetch: f, trips: racingTrips(db, () => mutate(db, id)) });
    const history = await allHistory(db);
    const rates = await allRates(db);
    const log = countWrites(db);
    const r = await run(deps);
    equal(r.status, 'fetched', label);
    deepEqual(r.tripUpdate, { kind: 'failed', tripId: id, reason: 'not_applied' }, `${label}：書けなかった（0 件）ことを、成功にせず失敗として残す`);
    deepEqual(r.updatedTripIds, [], label);
    check(await tripRow(db, id));
    // 為替の側が流した SQL は、旅行の UPDATE が1回（条件に合わず 0 件）だけ。ほかの書き込みは、試験が流した切り替えの1本
    const fxWrites = log.writes.filter((s) => /UPDATE\s+trips\s+SET\s+auto_rate\s*=/i.test(s));
    equal(fxWrites.length, 1, `${label}: 為替の UPDATE は1回`);
    ok(!/rate_mode|manual_rate/.test(fxWrites[0].replace(/AND rate_mode = 'auto'\s+AND manual_rate = 0/i, '')), `${label}: 為替の UPDATE は rate_mode・manual_rate を書かない`);
    deepEqual(await allHistory(db), history, `${label}: 保存済みの記録は同じ（INV-01）`);
    deepEqual(await allRates(db), rates, `${label}: exchange_rates は同じ`);
  }
});

test('中-2：書く関数が switchTripToAuto に替わると落ちる形：手動へ切り替えた旅行に、為替の書き込みが「自動へ戻す」を起こさない', async () => {
  const db = await newV8();
  const id = await manualTrip(db, 'USD', 'JPY', 120);
  const access = ACC.createDbFxTripAccess(db);
  equal(await access.setTripAutoRate(id, autoVal('USD', 'JPY', 150)), false);
  const row = await tripRow(db, id);
  ok(row.rate_mode !== 'auto', '自動へ戻さない');
  equal(row.manual_rate, 120);
  equal(row.auto_rate, null);
});

/* ───────────── 小-1：新しい書き込みの関数と、既にある呼び手の意味 ───────────── */

async function tripsOfAllKinds(db) {
  const active = await autoTrip(db, 'USD', 'JPY', autoVal('USD', 'JPY', 149, OLD), true);
  const inactive = await autoTrip(db, 'USD', 'JPY', autoVal('USD', 'JPY', 149, OLD), false);
  const archived = await autoTrip(db, 'USD', 'JPY', autoVal('USD', 'JPY', 149, OLD), true);
  await db.runAsync("UPDATE trips SET archived_at = '2026-12-03 00:00:00' WHERE id = ?", archived);
  const manual = await manualTrip(db, 'USD', 'JPY', 120, true);
  return { active, inactive, archived, manual };
}

test('小-1：setActiveTripAutoRate は使用中・アーカイブなしの自動の旅行にだけ書く。既にある setTripAutoRate は今までどおり（使用中でない・アーカイブした旅行にも書く）', async () => {
  const value = autoVal('USD', 'JPY', 150, { date: '2026-12-03', fetchedAt: '2026-12-03T11:55:00.000Z' });
  // 新しい関数
  {
    const db = await newV8();
    const t = await tripsOfAllKinds(db);
    equal(await A.setActiveTripAutoRate(db, t.active, value), true);
    equal(await A.setActiveTripAutoRate(db, t.inactive, value), false, '使用中でない');
    equal(await A.setActiveTripAutoRate(db, t.archived, value), false, 'アーカイブした');
    equal(await A.setActiveTripAutoRate(db, t.manual, value), false, '手動');
    equal(await A.setActiveTripAutoRate(db, 9999, value), false, '無い');
    equal((await tripRow(db, t.active)).auto_rate, 150);
    equal((await tripRow(db, t.inactive)).auto_rate, 149);
    equal((await tripRow(db, t.archived)).auto_rate, 149);
    equal((await tripRow(db, t.manual)).manual_rate, 120);
    // 組が違う・手入力の値がある（R3）も書かない（既にある条件のまま）
    await db.runAsync("UPDATE trips SET base_currency = 'EUR' WHERE id = ?", t.active);
    equal(await A.setActiveTripAutoRate(db, t.active, value), false, '組が違う');
    await db.runAsync("UPDATE trips SET base_currency = 'USD', manual_rate = 140 WHERE id = ?", t.active);
    equal(await A.setActiveTripAutoRate(db, t.active, value), false, 'R3');
  }
  // 既にある関数（W-10 が use-trips 経由で使う。意味を変えない）
  {
    const db = await newV8();
    const t = await tripsOfAllKinds(db);
    equal(await A.setTripAutoRate(db, t.active, value), true);
    equal(await A.setTripAutoRate(db, t.inactive, value), true, '使用中でない旅行にも書く（利用者の操作の確認）');
    equal(await A.setTripAutoRate(db, t.archived, value), true, 'アーカイブした旅行にも書く');
    equal(await A.setTripAutoRate(db, t.manual, value), false, '手動は書かない');
    equal((await tripRow(db, t.inactive)).auto_rate, 150);
    equal((await tripRow(db, t.archived)).auto_rate, 150);
  }
});

test('小-1（Web）：setActiveTripAutoRateInRows は使用中・アーカイブなしだけ。setTripAutoRateInRows は今までどおり', () => {
  const value = autoVal('USD', 'JPY', 150);
  const row = (over) => ({ id: 1, name: 't', base_currency: 'USD', target_currency: 'JPY', manual_rate: 0, is_active: 1, archived_at: null, rate_mode: 'auto', auto_rate: 149, auto_rate_local: 'USD', auto_rate_home: 'JPY', auto_rate_date: '2026-12-02', auto_rate_provider: 'frankfurter', auto_rate_fetched_at: '2026-12-02T10:00:00.000Z', ...over });
  equal(A.setActiveTripAutoRateInRows([row({})], 1, value).changed, true);
  equal(A.setActiveTripAutoRateInRows([row({ is_active: 0 })], 1, value).changed, false);
  equal(A.setActiveTripAutoRateInRows([row({ archived_at: '2026-12-03' })], 1, value).changed, false);
  equal(A.setActiveTripAutoRateInRows([row({ rate_mode: 'manual', manual_rate: 120 })], 1, value).changed, false);
  equal(A.setActiveTripAutoRateInRows([row({})], 2, value).changed, false);
  equal(A.setTripAutoRateInRows([row({ is_active: 0 })], 1, value).changed, true, '既にある関数は使用中かを見ない');
  equal(A.setTripAutoRateInRows([row({ archived_at: '2026-12-03' })], 1, value).changed, true);
});

test('Y34・Y35・Y36（旅行の入口）：一覧はアーカイブした旅行を含めない（DB・Web）。Web は 0 件の時に保存せず false を返す', async () => {
  const db = await newV8();
  const t = await tripsOfAllKinds(db);
  const listed = (await ACC.createDbFxTripAccess(db).listTrips()).map((r) => r.id).sort();
  ok(!listed.includes(t.archived), 'アーカイブした旅行は一覧に入らない');
  ok(listed.includes(t.active) && listed.includes(t.inactive));
  const rows = await allTrips(db);
  let persisted = 0;
  const web = ACC.createWebFxTripAccess({ load: () => rows, persist: () => { persisted += 1; } });
  ok(!(await web.listTrips()).some((r) => r.id === t.archived), 'Web：アーカイブした旅行は一覧に入らない');
  equal(await web.setTripAutoRate(t.manual, autoVal('USD', 'JPY', 150)), false);
  equal(await web.setTripAutoRate(t.inactive, autoVal('USD', 'JPY', 150)), false);
  equal(persisted, 0, '0 件の時は保存しない');
  equal(await web.setTripAutoRate(t.active, autoVal('USD', 'JPY', 150)), true);
  equal(persisted, 1);
  equal((await web.getTrip(t.archived)).id, t.archived, 'getTrip は1件を読む');
  equal(await web.getTrip(9999), null);
});

/* ───────────── 中-5：レートの例との妥当性（起動・前面復帰の経路） ───────────── */

test('中-5（純粋）：目安は rateExampleJpy の比。ちょうど 10 倍・1/10 は通し、超えたら確認。同じ組の前の値がある時は比べない（急変の規則だけ）。目安が読めない時は確認へ回す', () => {
  equal(FXCFG.FX_PLAUSIBILITY.guideFactor, 10, '候補値（Human 未確定）');
  equal(AP.guideRateFor('USD', 'JPY'), 150);
  equal(AP.guideRateFor('XXX', 'JPY'), null);
  equal(AP.guideRateFor('USD', 'ZZZ'), null);
  equal(AP.isImplausible(1500, 150), false, 'ちょうど 10 倍');
  equal(AP.isImplausible(1500.0001, 150), true);
  equal(AP.isImplausible(15, 150), false, 'ちょうど 1/10');
  equal(AP.isImplausible(14.9999, 150), true);
  equal(AP.isImplausible(150, 150), false);
  equal(AP.isImplausible(150, null), true, '目安が無ければ確認（安全側）');
  const snap = (jpy) => ({ schema: 1, base: 'USD', provider: 'frankfurter', via: 'relay', fetchedAt: '2026-12-03T11:55:00.000Z', receivedAt: NOW.toISOString(), rates: { USD: { rate: 1, date: '2026-12-03' }, JPY: { rate: jpy, date: '2026-12-03' } }, suspect: [] });
  const trip = (over = {}) => ({ id: 1, name: 't', base_currency: 'USD', target_currency: 'JPY', manual_rate: 0, is_active: 1, archived_at: null, rate_mode: 'auto', auto_rate: null, auto_rate_local: null, auto_rate_home: null, auto_rate_date: null, auto_rate_provider: null, auto_rate_fetched_at: null, ...over });
  const other = trip({ auto_rate: 1400, auto_rate_local: 'KRW', auto_rate_home: 'JPY', auto_rate_date: '2026-12-02', auto_rate_provider: 'frankfurter', auto_rate_fetched_at: '2026-12-02T10:00:00.000Z' });
  for (const [label, t] of [['値なし（R4）', trip()], ['別の組の値（R4）', other]]) {
    for (const bad of [1500.0001, 14.9999, 1_000_000, 0.001]) {
      const plan = AP.planTripAutoApply([t], snap(bad), NOW);
      equal(plan.action, 'confirm', `${label} ${bad}`);
      equal(plan.reason, 'implausible');
      equal(plan.guideRate, 150);
      equal(plan.previousRate, null);
      equal(plan.value.rate, bad);
    }
    for (const good of [1500, 15, 150, 149.5]) equal(AP.planTripAutoApply([t], snap(good), NOW).action, 'write', `${label} ${good}`);
  }
  // 同じ組の前の値がある：急変の規則（30%）が働く。ここでは妥当性の確認にしない
  const same = trip({ auto_rate: 149, auto_rate_local: 'USD', auto_rate_home: 'JPY', auto_rate_date: '2026-12-02', auto_rate_provider: 'frankfurter', auto_rate_fetched_at: '2026-12-02T10:00:00.000Z' });
  const surge = AP.planTripAutoApply([same], snap(1500), NOW);
  equal(surge.action, 'confirm');
  equal(surge.reason, 'surge');
  equal(surge.previousRate, 149);
  equal(surge.guideRate, null);
  equal(AP.planTripAutoApply([same], snap(150), NOW).action, 'write');
  // 急変が先：値なしで急変の印（suspect）があれば surge
  const suspect = { ...snap(150), suspect: ['JPY'] };
  equal(AP.planTripAutoApply([trip()], suspect, NOW).reason, 'surge');
});

test('中-5（起動・前面復帰の経路）：値なし・別の組の旅行へ、1 USD = 1500 JPY 超・15 JPY 未満が来ても applied にならない。DB は1文字も変わらない。確認の結果（implausible）を返す', async () => {
  for (const trigger of ['launch', 'foreground']) {
    for (const kind of ['null', 'other-pair']) {
      for (const [jpy, expectConfirm] of [[1500.5, true], [14.9, true], [1500, false], [15, false], [150, false]]) {
        const db = await newV8();
        const id = await autoTrip(db, 'USD', 'JPY', autoVal('USD', 'JPY', 149, OLD));
        if (kind === 'null') await db.runAsync('UPDATE trips SET auto_rate = NULL, auto_rate_local = NULL, auto_rate_home = NULL, auto_rate_date = NULL, auto_rate_provider = NULL, auto_rate_fetched_at = NULL WHERE id = ?', id);
        else await db.runAsync("UPDATE trips SET auto_rate = 1400, auto_rate_local = 'KRW', auto_rate_home = 'JPY' WHERE id = ?", id);
        const before = await tripRow(db, id);
        const kv = readyKv();
        const f = fakeFetch(() => jsonRes(bodyWithJpy(jpy)));
        const log = countWrites(db);
        const r = await run(makeDeps({ db, kv, fetch: f }), trigger);
        const label = `${trigger}/${kind}/${jpy}`;
        equal(r.status, 'fetched', label);
        equal(f.calls.length, 1, label);
        if (expectConfirm) {
          equal(r.tripUpdate.kind, 'confirm', label);
          equal(r.tripUpdate.reason, 'implausible', label);
          equal(r.tripUpdate.tripId, id);
          equal(r.tripUpdate.guideRate, 150);
          equal(r.tripUpdate.previousRate, null);
          equal(r.tripUpdate.value.rate, jpy);
          deepEqual(r.updatedTripIds, [], label);
          equal(log.writes.length, 0, `${label}: DB へ書かない`);
          deepEqual(await tripRow(db, id), before, `${label}: 旅行の行は1文字も変わらない`);
        } else {
          deepEqual(r.tripUpdate, { kind: 'applied', tripId: id }, label);
          equal((await tripRow(db, id)).auto_rate, jpy, label);
        }
        // スナップショットは保存する（確認待ちでも取得は成功）
        ok(kv.data.has('fx_snapshot_v1'), label);
      }
    }
  }
});

/* ───────────── 中-6：古い fetched_at の応答は新しい値を上書きしない ───────────── */

test('中-6（純粋・旅行）：同じ組の値より新しい時だけ書く（同じ・古いは書かない）。1ms の境目。持つ値が端末の今より許容を超えて先なら比べずに書く。別の組の値とは比べない', () => {
  const snap = (fetchedAt) => ({ schema: 1, base: 'USD', provider: 'frankfurter', via: 'relay', fetchedAt, receivedAt: NOW.toISOString(), rates: { USD: { rate: 1, date: '2026-12-03' }, JPY: { rate: 150, date: '2026-12-03' } }, suspect: [] });
  const stored = '2026-12-03T10:00:00.000Z';
  const trip = (fetchedAt, over = {}) => ({ id: 1, name: 't', base_currency: 'USD', target_currency: 'JPY', manual_rate: 0, is_active: 1, archived_at: null, rate_mode: 'auto', auto_rate: 149, auto_rate_local: 'USD', auto_rate_home: 'JPY', auto_rate_date: '2026-12-03', auto_rate_provider: 'frankfurter', auto_rate_fetched_at: fetchedAt, ...over });
  const plan = (newFetched, t) => AP.planTripAutoApply([t], snap(newFetched), NOW);
  equal(plan('2026-12-03T10:00:00.001Z', trip(stored)).action, 'write', '1ms 新しい');
  deepEqual(plan('2026-12-03T10:00:00.000Z', trip(stored)), { action: 'skip', reason: 'not_newer', tripId: 1 }, '同じは書かない');
  deepEqual(plan('2026-12-03T09:59:59.999Z', trip(stored)), { action: 'skip', reason: 'not_newer', tripId: 1 }, '1ms 古い');
  deepEqual(plan('2026-11-25T10:00:00.000Z', trip('2026-12-02T16:00:00.000Z')), { action: 'skip', reason: 'not_newer', tripId: 1 }, '20 時間前の値に 8 日前の応答');
  // 持つ値が先の日付（時計が戻った跡）：今 + 許容（6 時間）を超えて先なら比べず書く。ちょうど許容は比べる
  const future = (ms) => iso(NOW.getTime() + ms);
  equal(plan('2026-12-03T11:00:00.000Z', trip(future(FXCFG.FX_VALIDATION.futureToleranceMs + 1))).action, 'write', '許容を超えて先');
  equal(plan('2026-12-03T11:00:00.000Z', trip(future(FXCFG.FX_VALIDATION.futureToleranceMs))).action, 'skip', 'ちょうど許容は比べる');
  // 別の組の値：比べない
  const other = trip(future(HOUR), { auto_rate_local: 'KRW', auto_rate: 1400 });
  equal(plan('2026-12-03T11:00:00.000Z', other).action, 'write');
  // 値なし
  equal(plan('2026-12-03T11:00:00.000Z', trip(null, { auto_rate: null, auto_rate_local: null, auto_rate_home: null, auto_rate_date: null, auto_rate_provider: null })).action, 'write');
});

/** 20 時間前に取得して保存した状態（スナップショット・旅行・kv の状態）から、さらに `later` の後に別の応答を受け取る世界 */
async function agedWorld(responseFetchedAtMs, { status = 'ok' } = {}) {
  const db = await newV8();
  const id = await autoTrip(db, 'USD', 'JPY', autoVal('USD', 'JPY', 149, OLD));
  const kv = readyKv();
  const t0 = NOW.getTime() - 20 * HOUR;
  const first = await run(makeDeps({ db, kv, fetch: fakeFetch(() => jsonRes(relayBody({}, new Date(t0)))), now: new Date(t0) }));
  equal(first.tripUpdate.kind, 'applied');
  const rowAfterFirst = await tripRow(db, id);
  const snapRaw = kv.data.get('fx_snapshot_v1');
  const f = fakeFetch(() => jsonRes(relayBody({ status, fetched_at: iso(responseFetchedAtMs) }, NOW)));
  const deps = makeDeps({ db, kv, fetch: f, now: NOW });
  return { db, id, kv, f, deps, rowAfterFirst, snapRaw, t0, first };
}

test('中-6（実行）：20 時間前に保存した値に、8 日前の取得日時の応答（status: stale）が来ても、スナップショットも旅行も上書きしない。旅行は fresh のまま・保存が止まらない', async () => {
  const w = await agedWorld(NOW.getTime() - 8 * DAY, { status: 'stale' });
  const log = countWrites(w.db);
  const r = await run(w.deps);
  equal(r.status, 'fetched', '取得は成功（中継へ届いた）');
  equal(r.snapshotOutdated, true);
  equal(r.snapshotSaved, false);
  deepEqual(r.tripUpdate, { kind: 'skipped', reason: 'not_newer', tripId: w.id });
  deepEqual(r.updatedTripIds, []);
  equal(w.kv.data.get('fx_snapshot_v1'), w.snapRaw, 'スナップショットは上書きしない');
  deepEqual(await tripRow(w.db, w.id), w.rowAfterFirst, '旅行の行も同じ');
  equal(log.writes.length, 0, 'DB へ書かない');
  equal(r.snapshot.fetchedAt, w.first.snapshot.fetchedAt, '結果が返すのは端末が持つスナップショット（INV-11：旅行の値と同じ出所）');
  // 旅行の値は 20 時間前で fresh（7 日以内）：確認待ち（needs_confirmation）へ落ちない
  const resolved = RC_resolve(await tripRow(w.db, w.id));
  equal(resolved.mode, 'auto');
  equal(resolved.confirm, undefined);
});

function RC_resolve(row) {
  return SNAP_RC.resolveTripRate(row, NOW, false);
}
const SNAP_RC = await import('./trip-rate-core.ts');

test('中-6（実行）：同じ取得日時の応答は、スナップショットを保存し（受け取り日時を更新）、旅行へは書かない。新しい取得日時なら両方書く', async () => {
  const w = await agedWorld(NOW.getTime() - 20 * HOUR - 5 * 60_000);
  // 最初の保存の fetched_at ＝ t0 - 5分 と同じ
  const r = await run(w.deps);
  equal(r.status, 'fetched');
  equal(r.snapshotOutdated, false, '同じは古くない');
  equal(r.snapshotSaved, true);
  equal(JSON.parse(w.kv.data.get('fx_snapshot_v1')).receivedAt, NOW.toISOString(), '受け取り日時を更新');
  deepEqual(r.tripUpdate, { kind: 'skipped', reason: 'not_newer', tripId: w.id }, '同じ日時は旅行へ書かない');
  deepEqual(await tripRow(w.db, w.id), w.rowAfterFirst);
  // 新しい
  const w2 = await agedWorld(NOW.getTime() - 5 * 60_000);
  const r2 = await run(w2.deps);
  equal(r2.snapshotOutdated, false);
  equal(r2.snapshotSaved, true);
  deepEqual(r2.tripUpdate, { kind: 'applied', tripId: w2.id });
  equal((await tripRow(w2.db, w2.id)).auto_rate_fetched_at, iso(NOW.getTime() - 5 * 60_000));
});

/* ───────────── 小-5：同意の取り消しは実行中の1本にも効く ───────────── */

test('小-5：取得の間に同意が取り消されたら、何も書かない（スナップショット・状態・旅行）。失敗の応答でも状態を書かない', async () => {
  for (const kind of ['成功', '失敗']) {
    const db = await newV8();
    const id = await autoTrip(db, 'USD', 'JPY', autoVal('USD', 'JPY', 149, OLD));
    const kv = readyKv();
    const f = fakeFetch(() => {
      kv.data.set('fx_settings_v1', JSON.stringify({ consent: null, periodicUpdate: true })); // 取得の最中に取り消し（偽の kv へ直接）
      return kind === '成功' ? jsonRes(relayBody()) : new Response('x', { status: 503 });
    });
    const before = await tripRow(db, id);
    const log = countWrites(db);
    const r = await run(makeDeps({ db, kv, fetch: f }));
    deepEqual(r, { status: 'skipped', reason: 'consent' }, kind);
    equal(kv.sets, 0, `${kind}: kv へ書かない`);
    ok(!kv.data.has('fx_snapshot_v1') && !kv.data.has('fx_state_v1'), kind);
    equal(log.writes.length, 0, `${kind}: DB へ書かない`);
    deepEqual(await tripRow(db, id), before);
  }
});

test('小-5：旅行の一覧を読んだ後（書く直前）に同意が取り消されたら、旅行へ書かない', async () => {
  const db = await newV8();
  const id = await autoTrip(db, 'USD', 'JPY', autoVal('USD', 'JPY', 149, OLD));
  const kv = readyKv();
  const trips = racingTrips(db, async () => { kv.data.set('fx_settings_v1', JSON.stringify({ consent: null, periodicUpdate: true })); });
  const before = await tripRow(db, id);
  const log = countWrites(db);
  const r = await run(makeDeps({ db, kv, fetch: fakeFetch(), trips }));
  deepEqual(r, { status: 'skipped', reason: 'consent' });
  equal(log.writes.length, 0);
  deepEqual(await tripRow(db, id), before);
});

/* ───────────── 小-6：kv が書けなくても間隔を守る ───────────── */

test('小-6：kv が書けない端末でも、前面復帰のたびに通信しない（成功の後・失敗の後とも。アプリの起動の間のメモ）', async () => {
  // 成功
  {
    const db = await newV8();
    const id = await autoTrip(db, 'USD', 'JPY', autoVal('USD', 'JPY', 149, OLD));
    const kv = readyKv();
    kv.failSet = true;
    const f = fakeFetch();
    const deps = makeDeps({ db, kv, fetch: f });
    const r1 = await run(deps, 'foreground');
    equal(r1.status, 'fetched');
    equal(r1.stateSaved, false);
    deepEqual(r1.tripUpdate, { kind: 'applied', tripId: id }, '旅行へは書く');
    for (let i = 0; i < 3; i += 1) {
      const r = await run(deps, 'foreground');
      deepEqual(r, { status: 'skipped', reason: 'not_due' }, `${i + 2} 回目`);
    }
    equal(f.calls.length, 1, '3 回の前面復帰で通信は1回だけ');
  }
  // 失敗（503）：次の試みの時刻（バックオフ 1 時間）を守る
  {
    const db = await newV8();
    await autoTrip(db, 'USD', 'JPY', autoVal('USD', 'JPY', 149, OLD));
    const kv = readyKv();
    kv.failSet = true;
    const f = fakeFetch(() => new Response('x', { status: 503 }));
    const deps = makeDeps({ db, kv, fetch: f });
    const r1 = await run(deps, 'foreground');
    equal(r1.status, 'failed');
    equal(r1.stateSaved, false);
    for (let i = 0; i < 3; i += 1) equal((await run(deps, 'foreground')).status, 'skipped');
    equal(f.calls.length, 1);
  }
  // kv が書けるようになったら、普通に保存して、メモは捨てる
  {
    const db = await newV8();
    await autoTrip(db, 'USD', 'JPY', autoVal('USD', 'JPY', 149, OLD));
    const kv = readyKv();
    kv.failSet = true;
    let clock = NOW.getTime();
    const f = fakeFetch();
    const deps = makeDeps({ db, kv, fetch: f, nowFn: () => new Date(clock) });
    equal((await run(deps, 'foreground')).status, 'fetched');
    kv.failSet = false;
    clock += 13 * HOUR;
    const r = await run(deps, 'foreground');
    equal(r.status, 'fetched');
    equal(r.stateSaved, true);
    ok(kv.data.has('fx_state_v1'));
    equal(f.calls.length, 2);
  }
});

/* ───────────── 小-8：同意を厳密に読む ───────────── */

test('小-8：同意は版が整数で今の版（FX_CONSENT_VERSION）と一致し、acceptedAt が端末の今より許容（6 時間）を超えて先でない時だけ。版 2・1.5・文字列・NaN・未来の acceptedAt は同意なし', () => {
  const parse = (consent, now = NOW) => ST.parseStoredSettings(JSON.stringify({ consent, periodicUpdate: true }), now);
  const ok1 = { version: FXCFG.FX_CONSENT_VERSION, acceptedAt: iso(NOW.getTime() - DAY) };
  deepEqual(parse(ok1).consent, ok1);
  equal(parse({ ...ok1, version: FXCFG.FX_CONSENT_VERSION + 1 }).consent, null, '今より新しい版（版 2）');
  equal(parse({ ...ok1, version: 0 }).consent, null, '古い版');
  equal(parse({ ...ok1, version: 1.5 }).consent, null);
  equal(parse({ ...ok1, version: '1' }).consent, null);
  equal(parse({ ...ok1, version: null }).consent, null);
  equal(parse({ ...ok1, version: 1e9 }).consent, null);
  const tol = FXCFG.FX_VALIDATION.futureToleranceMs;
  deepEqual(parse({ ...ok1, acceptedAt: iso(NOW.getTime() + tol) }).consent.acceptedAt, iso(NOW.getTime() + tol), 'ちょうど許容は通す');
  equal(parse({ ...ok1, acceptedAt: iso(NOW.getTime() + tol + 1) }).consent, null, '許容を超えて先');
  equal(parse({ ...ok1, acceptedAt: iso(NOW.getTime() + 30 * DAY) }).consent, null);
  equal(parse({ ...ok1, acceptedAt: 'あした' }).consent, null);
  equal(parse({ ...ok1, acceptedAt: undefined }).consent, null);
  equal(parse({ ...ok1, acceptedAt: 1_700_000_000_000 }).consent, null, '数値の時刻は読まない');
  // 保存先を通した読み（今は渡した時計）
  const kv = memoryKv({ fx_settings_v1: JSON.stringify({ consent: { version: 1, acceptedAt: iso(NOW.getTime() + 2 * HOUR) }, periodicUpdate: true }) });
  return Promise.all([
    ST.createFxStorage(kv.io, { now: () => NOW }).readSettings().then((s) => equal(s.consent !== null, true)),
    ST.createFxStorage(kv.io, { now: () => new Date(NOW.getTime() - 5 * HOUR) }).readSettings().then((s) => equal(s.consent, null, '時計が遅れていて 7 時間先')),
  ]);
});

test('小-8（実行）：版 2 の同意・未来の acceptedAt の端末では、通信しない・何も書かない（同意なしと同じ）', async () => {
  for (const consent of [{ version: 2, acceptedAt: iso(NOW.getTime() - HOUR) }, { version: 1, acceptedAt: iso(NOW.getTime() + DAY) }]) {
    const db = await newV8();
    await autoTrip(db, 'USD', 'JPY', autoVal('USD', 'JPY', 149, OLD));
    const kv = memoryKv({ fx_settings_v1: JSON.stringify({ consent, periodicUpdate: true }) });
    const f = fakeFetch();
    const log = countWrites(db);
    deepEqual(await run(makeDeps({ db, kv, fetch: f })), { status: 'skipped', reason: 'consent' });
    equal(f.calls.length, 0);
    equal(kv.sets, 0);
    equal(log.writes.length + log.reads, 0);
  }
  equal(CONSENT.version, FXCFG.FX_CONSENT_VERSION);
  equal(settingsJson().includes('"periodicUpdate":true'), true);
});

/* ───────────── 小-9：Web の本番の判定は一番内側（execute） ───────────── */

test('小-9：available が偽（Web の本番）なら、プラン・同意・kv・DB・通信のどれにも触れず skipped(platform)', async () => {
  const db = await newV8();
  await autoTrip(db, 'USD', 'JPY', autoVal('USD', 'JPY', 149, OLD));
  const kv = readyKv();
  const f = fakeFetch();
  const log = countWrites(db);
  const deps = makeDeps({ db, kv, fetch: f, available: () => false });
  for (const tier of ['free', 'pro', 'pro_plus']) deepEqual(await run(deps, 'manual', tier), { status: 'skipped', reason: 'platform' });
  equal(f.calls.length + kv.gets + kv.sets + log.reads + log.writes.length, 0);
  // 真なら通る
  const ok2 = makeDeps({ db, kv, fetch: f, available: () => true });
  equal((await run(ok2)).status, 'fetched');
});

/* ───────────── 小-12：生き残りの変異を止める ───────────── */

test('Y04：旅行が読めない時は、起動・前面復帰で通信しない（通信しない側へ倒す）', async () => {
  for (const trigger of ['launch', 'foreground']) {
    const db = await newV8();
    await autoTrip(db, 'USD', 'JPY', autoVal('USD', 'JPY', 149, OLD));
    const kv = readyKv();
    const f = fakeFetch();
    const trips = { ...ACC.createDbFxTripAccess(db), listTrips: async () => { throw new Error('db down'); } };
    deepEqual(await run(makeDeps({ db, kv, fetch: f, trips }), trigger), { status: 'skipped', reason: 'not_due' }, trigger);
    equal(f.calls.length, 0);
    equal(kv.sets, 0);
  }
});

test('Y05：取得の例外は network として記録する（timeout にしない）', async () => {
  const db = await newV8();
  await autoTrip(db, 'USD', 'JPY', autoVal('USD', 'JPY', 149, OLD));
  const kv = readyKv();
  const base = makeDeps({ db, kv, fetch: fakeFetch() });
  const r = await run({ ...base, source: { id: 'relay', fetchLatest: async () => { throw new Error('boom'); } } });
  equal(r.status, 'failed');
  equal(r.error, 'network');
  equal(stateOf(kv).lastError, 'network');
});

test('Y16・Y17：失敗の時刻・検査の「今」は取得の後の時計を使う（取得の前ではない）', async () => {
  // Y16：失敗の記録の時刻
  {
    const db = await newV8();
    await autoTrip(db, 'USD', 'JPY', autoVal('USD', 'JPY', 149, OLD));
    const kv = readyKv();
    let clock = NOW.getTime();
    const f = fakeFetch(() => { clock += 10 * 60_000; return new Response('x', { status: 503 }); });
    const r = await run(makeDeps({ db, kv, fetch: f, nowFn: () => new Date(clock) }));
    equal(r.status, 'failed');
    equal(stateOf(kv).lastAttemptAt, iso(NOW.getTime() + 10 * 60_000), '取得の後の時刻');
  }
  // Y17：取得の前の今から見て許容を超えて先の fetched_at でも、取得の後の今から見れば未来ではない
  {
    const db = await newV8();
    await autoTrip(db, 'USD', 'JPY', autoVal('USD', 'JPY', 149, OLD));
    const kv = readyKv();
    let clock = NOW.getTime();
    const tol = FXCFG.FX_VALIDATION.futureToleranceMs;
    const fetchedAt = iso(NOW.getTime() + tol + HOUR); // 取得の前の今から見て 7 時間先
    const f = fakeFetch(() => { clock += 2 * HOUR; return jsonRes(relayBody({ fetched_at: fetchedAt })); });
    const r = await run(makeDeps({ db, kv, fetch: f, nowFn: () => new Date(clock) }));
    equal(r.status, 'fetched', '取得の後の今（2 時間後）から見れば 5 時間先で、許容の内側');
    equal(stateOf(kv).lastSuccessAt, iso(NOW.getTime() + 2 * HOUR), '成功の時刻も取得の後');
  }
});

test('Y18：スナップショットを保存してから旅行へ書く（旅行の値と同じ出所のスナップショットが先に残る）', async () => {
  const db = await newV8();
  await autoTrip(db, 'USD', 'JPY', autoVal('USD', 'JPY', 149, OLD));
  const kv = readyKv();
  const real = ACC.createDbFxTripAccess(db);
  let snapshotWhenWriting = null;
  const trips = { ...real, setTripAutoRate: async (id, value) => { snapshotWhenWriting = kv.data.get('fx_snapshot_v1') ?? null; return real.setTripAutoRate(id, value); } };
  const r = await run(makeDeps({ db, kv, fetch: fakeFetch(), trips }));
  equal(r.tripUpdate.kind, 'applied');
  ok(snapshotWhenWriting !== null, '旅行を書く時点で、スナップショットは保存済み');
  equal(JSON.parse(snapshotWhenWriting).fetchedAt, r.snapshot.fetchedAt);
});

test('Y08：表に無い通貨は、保存するスナップショットに残さない（createFxServiceDeps の isKnownCurrency）', async () => {
  const db = await newV8();
  await autoTrip(db, 'USD', 'JPY', autoVal('USD', 'JPY', 149, OLD));
  const kv = readyKv();
  const rates = { ...MOCK.mockPerUsdRates(NOW), XXX: { rate: 2, date: '2026-12-03' } };
  const r = await run(makeDeps({ db, kv, fetch: fakeFetch(() => jsonRes(relayBody({ rates }))) }));
  equal(r.status, 'fetched');
  ok(!('XXX' in r.snapshot.rates), '結果に残さない');
  ok(!('XXX' in JSON.parse(kv.data.get('fx_snapshot_v1')).rates), '保存にも残さない');
  equal(Object.keys(r.snapshot.rates).length, CUR.CURRENCY_CODES.length);
});

test('Y46：スナップショットの via は出所の種類で決まる（中継の応答の本文に via があっても読まない）', async () => {
  for (const via of ['mock', 'direct', 'evil']) {
    const db = await newV8();
    await autoTrip(db, 'USD', 'JPY', autoVal('USD', 'JPY', 149, OLD));
    const kv = readyKv();
    const r = await run(makeDeps({ db, kv, fetch: fakeFetch(() => jsonRes({ ...relayBody(), via })) }));
    equal(r.status, 'fetched', via);
    equal(r.snapshot.via, 'relay', via);
    equal(JSON.parse(kv.data.get('fx_snapshot_v1')).via, 'relay', via);
  }
});

test('中-6（INV-11）：応答が保存済みのスナップショットより古い時、旅行へ書くのは保存済みのスナップショットの値（新しい応答の値ではない）。取得日時は旅行の値より新しい時だけ', async () => {
  const db = await newV8();
  const kv = readyKv();
  // 1回目：旅行が無い。スナップショットだけ保存する（取得日時は NOW の 1 時間前）
  const r1 = await run(makeDeps({ db, kv, fetch: fakeFetch(() => jsonRes(bodyWithJpy(151.5, NOW))), now: NOW }));
  equal(r1.status, 'fetched');
  const s1 = JSON.parse(kv.data.get('fx_snapshot_v1'));
  // 2回目：自動の旅行（昨日の値）ができた後、2 時間後に、s1 より古い（10 時間前）が旅行の値より新しい応答が来る
  const id = await autoTrip(db, 'USD', 'JPY', autoVal('USD', 'JPY', 149, OLD));
  const later = new Date(NOW.getTime() + 2 * HOUR);
  const older = relayBody({ fetched_at: iso(NOW.getTime() - 10 * HOUR - 5 * 60_000), rates: { ...MOCK.mockPerUsdRates(later), JPY: { rate: 160, date: '2026-12-03' } } }, later);
  const r2 = await run(makeDeps({ db, kv, fetch: fakeFetch(() => jsonRes(older)), now: later }));
  equal(r2.status, 'fetched');
  equal(r2.snapshotOutdated, true);
  equal(r2.snapshotSaved, false);
  deepEqual(JSON.parse(kv.data.get('fx_snapshot_v1')), s1, '保存済みのスナップショットはそのまま');
  deepEqual(r2.tripUpdate, { kind: 'applied', tripId: id });
  const row = await tripRow(db, id);
  equal(row.auto_rate, s1.rates.JPY.rate, '旅行へは保存済みのスナップショットの値');
  ok(row.auto_rate !== 160);
  equal(row.auto_rate_fetched_at, s1.fetchedAt);
});

test('中-6：保存済みのスナップショットの取得日時が端末の今より許容（6 時間）を超えて先なら（時計が戻った跡）、古さを比べず、新しい応答を保存する', async () => {
  const db = await newV8();
  const id = await autoTrip(db, 'USD', 'JPY', autoVal('USD', 'JPY', 149, OLD));
  const kv = readyKv();
  const future = new Date(NOW.getTime() + 8 * HOUR);
  const r1 = await run(makeDeps({ db, kv, fetch: fakeFetch(() => jsonRes(relayBody({}, future))), now: future }));
  equal(r1.tripUpdate.kind, 'applied');
  // 時計が 8 時間戻った。保存済みは今から 7 時間 55 分先
  const r2 = await run(makeDeps({ db, kv, fetch: fakeFetch(() => jsonRes(relayBody({}, NOW))), now: NOW }));
  equal(r2.status, 'fetched');
  equal(r2.snapshotOutdated, false, '先の日付は根拠にしない');
  equal(r2.snapshotSaved, true);
  equal(JSON.parse(kv.data.get('fx_snapshot_v1')).fetchedAt, iso(NOW.getTime() - 5 * 60_000));
  deepEqual(r2.tripUpdate, { kind: 'applied', tripId: id }, '旅行の値も、先の日付なら比べず書く（止まらない）');
  equal((await tripRow(db, id)).auto_rate_fetched_at, iso(NOW.getTime() - 5 * 60_000));
});
