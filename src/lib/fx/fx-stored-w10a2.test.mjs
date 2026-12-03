/**
 * W-10a2（レビュー d7bed2a の指摘への対応）：通信しない反映・取得・メモの試験
 *
 *  - 小-4：模擬の出所（`provider`・`via` が `mock`）の保存済みの値は、模擬を許さない Build の通信しない反映が旅行へ入れない。模擬の Build（`FX_SOURCE === 'mock'`）は入れる
 *  - 小-9：読めなかった試みのメモは、保存先（`KvIo`）ごと。別の `useFx()`（＝別の `FxStorage`）から手動の再取得をしても、同じ間隔の内側で通信しない
 *  - 小-12：P02（14 日を超える値は確認も立てない）・R13（取得は動いている通信しない反映を待つ）・Q12・Q14・Q15・Q35（生き残り）
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';

import { ACC, HOUR, NOW, SVC, ST, autoTrip, autoVal, fakeFetch, iso, makeDeps, manualTrip, memoryKv, newV8, relayBody, settingsJson, tripRow } from './fx-w09-kit.test.mjs';

const APPLY = await import('./fx-apply-core.ts');
const SNAPC = await import('./fx-snapshot-core.ts');
const S = await import('./fx-screen-core.ts');

const MIN = 60_000;
const DAY = 24 * HOUR;
const T = NOW.getTime();
const ymd = (ms) => iso(ms).slice(0, 10);
const OLD = { date: '2026-12-02', fetchedAt: '2026-12-02T10:00:00.000Z' };
const run = (deps, trigger, tier = 'pro_plus') => SVC.runFxRefresh(deps, { trigger, tier });

const snapshotObj = (at, jpy = 152, over = {}) => ({
  schema: 1, base: 'USD', provider: 'frankfurter', via: 'relay', fetchedAt: iso(at), receivedAt: iso(Math.min(at, T) + 2000),
  rates: { USD: { rate: 1, date: ymd(at) }, JPY: { rate: jpy, date: ymd(at) }, EUR: { rate: 0.9, date: ymd(at) } }, suspect: [], ...over,
});

async function valueless(db, active = true) {
  const id = await manualTrip(db, 'USD', 'JPY', 150, active);
  await db.runAsync("UPDATE trips SET rate_mode = 'auto', manual_rate = 0 WHERE id = ?", id);
  return id;
}

/* ───────────── 小-4：模擬の値 ───────────── */

test('小-4：保存済みの模擬の値は、模擬を許さない Build（出所が relay・direct）の通信しない反映が旅行へ入れない。模擬の Build は入れる', async () => {
  for (const [kind, writes] of [['relay', false], ['direct', false], ['mock', true]]) {
    const db = await newV8();
    const id = await valueless(db);
    const kv = memoryKv({ fx_settings_v1: settingsJson(), fx_snapshot_v1: JSON.stringify(snapshotObj(T - 5 * MIN, 152, { provider: 'mock', via: 'mock' })) });
    const deps = makeDeps({ db, kv, fetch: fakeFetch(), sourceKind: kind, relayUrl: kind === 'relay' ? 'https://relay.example.invalid/v1/fx/latest' : undefined });
    const r = await SVC.runFxStored(deps, { tier: 'pro_plus' });
    equal(r.status, 'skipped', kind);
    if (writes) {
      equal(r.stored?.tripUpdate.kind, 'applied', kind);
      equal((await tripRow(db, id)).auto_rate, 152, kind);
    } else {
      equal(r.stored, undefined, `${kind}: 何もしない`);
      equal((await tripRow(db, id)).auto_rate, null, `${kind}: 旅行は変わらない`);
    }
  }
});

test('小-4：出所が mock の片方だけ（provider だけ・via だけ）でも、模擬を許さない Build は入れない。本物の値（frankfurter・ecb）は入れる', async () => {
  for (const [over, writes] of [[{ provider: 'mock' }, false], [{ via: 'mock' }, false], [{ provider: 'ecb' }, true], [{}, true]]) {
    const db = await newV8();
    const id = await valueless(db);
    const kv = memoryKv({ fx_settings_v1: settingsJson(), fx_snapshot_v1: JSON.stringify(snapshotObj(T - 5 * MIN, 152, over)) });
    const r = await SVC.runFxStored(makeDeps({ db, kv, fetch: fakeFetch() }), { tier: 'pro_plus' });
    equal(r.stored?.tripUpdate.kind === 'applied', writes, JSON.stringify(over));
    equal((await tripRow(db, id)).auto_rate, writes ? 152 : null, JSON.stringify(over));
  }
});

test('小-4：isAllowedSnapshot は、模擬を許す時だけ模擬を通す', () => {
  const ok1 = (provider, via, allow) => SNAPC.isAllowedSnapshot({ provider, via }, allow);
  equal(ok1('frankfurter', 'relay', false), true);
  equal(ok1('mock', 'mock', false), false);
  equal(ok1('mock', 'relay', false), false);
  equal(ok1('frankfurter', 'mock', false), false);
  equal(ok1('mock', 'mock', true), true);
  equal(ok1('frankfurter', 'relay', true), true);
});

test('小-4：pairValueForCreate は、模擬の値に ok を返さない（既定）。模擬を許す Build（allowMock）は返す', () => {
  const snap = { ...snapshotObj(T - 5 * MIN, 152, { provider: 'mock', via: 'mock' }) };
  equal(S.pairValueForCreate(snap, 'USD', 'JPY', NOW).status, 'no_pair');
  equal(S.pairValueForCreate(snap, 'USD', 'JPY', NOW, { allowMock: false }).status, 'no_pair');
  equal(S.pairValueForCreate(snap, 'USD', 'JPY', NOW, { allowMock: true }).status, 'ok');
  equal(S.pairValueForCreate(snapshotObj(T - 5 * MIN), 'USD', 'JPY', NOW).status, 'ok');
  equal(S.pairValueForCreate(snapshotObj(T - 5 * MIN, 152, { via: 'mock' }), 'USD', 'JPY', NOW).status, 'no_pair');
});

/* ───────────── 小-5：suspect ───────────── */

test('小-5：pairValueForCreate は、急変の印（suspect）が付いた通貨の組を confirm にする（旅行の値なしの判断と同じ）。印が無ければ ok', () => {
  const snap = (suspect) => snapshotObj(T - 5 * MIN, 152, { suspect });
  const v = S.pairValueForCreate(snap(['JPY']), 'USD', 'JPY', NOW);
  equal(v.status, 'confirm');
  equal(v.value.rate, 152);
  equal(S.pairValueForCreate(snap(['EUR']), 'USD', 'EUR', NOW).status, 'confirm');
  equal(S.pairValueForCreate(snap(['USD']), 'USD', 'JPY', NOW).status, 'confirm', 'L が印');
  equal(S.pairValueForCreate(snap(['EUR']), 'USD', 'JPY', NOW).status, 'ok', '関係ない通貨の印は無関係');
  equal(S.pairValueForCreate(snap([]), 'USD', 'JPY', NOW).status, 'ok');
  // 旅行の値なしの判断（planTripAutoApply）と同じ結果：suspect の組は confirm
  const row = { id: 1, is_active: 1, archived_at: null, rate_mode: 'auto', base_currency: 'USD', target_currency: 'JPY', manual_rate: 0, auto_rate: null, auto_rate_local: null, auto_rate_home: null, auto_rate_date: null, auto_rate_provider: null, auto_rate_fetched_at: null };
  equal(APPLY.planTripAutoApply([row], snap(['JPY']), NOW).action, 'confirm');
  equal(APPLY.planTripAutoApply([row], snap([]), NOW).action, 'write');
});

/* ───────────── 小-6・小-7・小-8：画面の純関数 ───────────── */

test('小-6：describeSwitchToAuto は、国内の旅行（L = H）に入口を出さない。外貨の手動の旅行には出す', () => {
  const ctx = (over = {}) => ({ plan: 'pro', consent: 'present', device: 'native', manualRate: 1, local: 'JPY', home: 'JPY', ...over });
  const manual = { rate_mode: 'manual' };
  const dom = S.describeSwitchToAuto(manual, ctx());
  deepEqual([dom.shown, dom.enabled], [false, false]);
  equal(S.describeSwitchToAuto(manual, ctx({ consent: 'none' })).shown, false, '国内は同意なしでも出さない');
  const foreign = S.describeSwitchToAuto(manual, ctx({ local: 'USD', home: 'JPY', manualRate: 150 }));
  deepEqual([foreign.shown, foreign.enabled, foreign.previousManualRate], [true, true, 150]);
  equal(S.describeSwitchToAuto(manual, ctx({ local: 'EUR', home: 'EUR' })).shown, false);
});

test('小-8：取得日時が端末の今より先の自動の値は「0日前」と見せない（daysAgo は null・別の文のキー）。過去の値は今までどおり', () => {
  const resolved = (fetchedAtMs, staleness = 'fresh') => ({
    mode: 'auto', rate: 150, staleness, manualEnteredWhileAuto: false,
    provenance: { source: 'auto', date: ymd(fetchedAtMs), fetchedAt: iso(fetchedAtMs), provider: 'frankfurter' },
  });
  const ctx = { now: NOW, staleConfirmed: false };
  const future = S.describeProvenance(resolved(T + 3 * HOUR), ctx);
  equal(future.fetchedInFuture, true);
  equal(future.daysAgo, null);
  equal(future.noticeKey, S.FX_KEYS.noticeFutureFetched);
  ok(S.FX_KEY_LIST.includes(S.FX_KEYS.noticeFutureFetched));
  equal(future.date !== null && future.fetchedAt !== null, true, '値そのものは見せる');
  const past = S.describeProvenance(resolved(T - 3 * DAY, 'stale'), ctx);
  equal(past.fetchedInFuture, false);
  equal(past.daysAgo, 3);
  equal(past.noticeKey, S.FX_KEYS.noticeStale);
  const exact = S.describeProvenance(resolved(T), ctx);
  equal(exact.fetchedInFuture, false, '今ちょうどは先ではない');
  equal(exact.daysAgo, 0);
  const justNow = S.describeProvenance(resolved(T - 5 * MIN), ctx);
  equal(justNow.fetchedInFuture, false);
  equal(justNow.daysAgo, 0, '数分前は 0 日前（先ではない）');
  // 古さの注意がある時は、それを消さない
  const oldFuture = S.describeProvenance(resolved(T + HOUR, 'unavailable'), ctx);
  equal(oldFuture.noticeKey, S.FX_KEYS.noticeUnavailable);
  equal(oldFuture.daysAgo, null);
});

/* ───────────── 小-12：P02 ───────────── */

test('P02：14 日を超えて古い値は、確認（急変・目安から外れる・急変の印）も立てない（skip・snapshot_unusable）。7〜14 日の値の確認は立つ', () => {
  const trip = (over = {}) => ({ id: 1, is_active: 1, archived_at: null, rate_mode: 'auto', base_currency: 'USD', target_currency: 'JPY', manual_rate: 0, auto_rate: null, auto_rate_local: null, auto_rate_home: null, auto_rate_date: null, auto_rate_provider: null, auto_rate_fetched_at: null, ...over });
  const withValue = (rate, atMs) => trip({ auto_rate: rate, auto_rate_local: 'USD', auto_rate_home: 'JPY', auto_rate_date: ymd(atMs), auto_rate_provider: 'frankfurter', auto_rate_fetched_at: iso(atMs) });
  const tooOld = T - 14 * DAY - MIN;
  const cases = [
    ['目安から外れる（値なしの旅行）', trip(), snapshotObj(tooOld, 15000)],
    ['急変の印（値なしの旅行）', trip(), snapshotObj(tooOld, 152, { suspect: ['JPY'] })],
    ['急変（30% 超）', withValue(150, tooOld - DAY), snapshotObj(tooOld, 250)],
  ];
  for (const [label, row, snap] of cases) {
    equal(APPLY.planTripAutoApply([row], snap, NOW).action, 'confirm', `${label}：取得の経路の計画は確認（前提）`);
    deepEqual(APPLY.planStoredApply([row], snap, NOW), { action: 'skip', reason: 'snapshot_unusable', tripId: 1 }, label);
  }
  // 8 日前（確かめれば使える）の確認は立つ
  const d8 = T - 8 * DAY;
  equal(APPLY.planStoredApply([trip()], snapshotObj(d8, 15000), NOW).action, 'confirm');
  equal(APPLY.planStoredApply([withValue(150, d8 - DAY)], snapshotObj(d8, 250), NOW).action, 'confirm');
});

test('P02（サービス）：14 日を超えた保存済みの値は、確認待ちも旅行への書き込みも起こさない', async () => {
  const db = await newV8();
  const id = await valueless(db);
  const kv = memoryKv({ fx_settings_v1: settingsJson(), fx_snapshot_v1: JSON.stringify(snapshotObj(T - 14 * DAY - MIN, 15000)) });
  const r = await SVC.runFxStored(makeDeps({ db, kv, fetch: fakeFetch() }), { tier: 'pro_plus' });
  equal(r.stored, undefined);
  equal((await tripRow(db, id)).auto_rate, null);
});

/* ───────────── 小-12：R13 ───────────── */

test('R13：取得（手動の再取得）は、動いている通信しない反映が終わるまで始まらない（反映の書き込みと取得の書き込みを重ねない）', async () => {
  const db = await newV8();
  await valueless(db);
  const kv = memoryKv({ fx_settings_v1: settingsJson(), fx_snapshot_v1: JSON.stringify(snapshotObj(T - 2 * HOUR)) }); // キャッシュが 1 時間より古い＝手動の再取得は通信する
  const f = fakeFetch();
  const base = makeDeps({ db, kv, fetch: f });
  let release;
  const gate = new Promise((r) => { release = r; });
  const reached = { snapshotReads: 0 };
  const storage = { ...base.storage, readSnapshot: async () => { reached.snapshotReads += 1; await gate; return base.storage.readSnapshot(); } };
  const deps = { ...base, storage };
  const stored = SVC.runFxStored(deps, { tier: 'pro_plus' });
  await new Promise((r) => setTimeout(r, 20));
  equal(reached.snapshotReads, 1, '通信しない反映が動いている（待っている）');
  const manual = run({ ...base }, 'manual');
  await new Promise((r) => setTimeout(r, 40));
  try {
    equal(f.calls.length, 0, '取得は、動いている通信しない反映が終わるまで通信しない');
  } finally {
    release();
  }
  await stored;
  const mr = await manual;
  equal(mr.status, 'fetched', '反映が終わった後に取得する');
  equal(f.calls.length, 1);
});

/* ───────────── 小-9：メモは保存先ごと ───────────── */

/** 1 回目の取得の最中だけ置き場が読めなくなる（結果は捨て、試みがメモリのメモに残る） */
function memoWorld() {
  const kv = memoryKv({ fx_settings_v1: settingsJson(), fx_state_v1: JSON.stringify({ lastAttemptAt: iso(T - 30 * HOUR), lastSuccessAt: iso(T - 30 * HOUR), lastError: null, consecutiveFailures: 0, nextAutoAttemptAt: null, tripUpdateFailure: null }) });
  return kv;
}

test('小-9：読めなかった試みのメモは保存先ごと。別の useFx()（別の FxStorage・同じ置き場）から手動の再取得をしても、同じ間隔の内側では通信しない', async () => {
  const db = await newV8();
  await autoTrip(db, 'USD', 'JPY', autoVal('USD', 'JPY', 149, OLD));
  const kv = memoWorld();
  let clock = T;
  let calls = 0;
  const f = fakeFetch(() => { calls += 1; if (calls === 1) kv.failGet = true; return Response.json(relayBody({}, new Date(clock))); });
  const d1 = makeDeps({ db, kv, fetch: f, nowFn: () => new Date(clock) });
  deepEqual(await run(d1, 'foreground'), { status: 'skipped', reason: 'storage' });
  kv.failGet = false;
  equal(calls, 1);
  // 別の useFx()：同じ置き場から作った別の FxStorage・別のサービスの依存
  const d2 = makeDeps({ db, kv, fetch: f, nowFn: () => new Date(clock) });
  ok(d2.storage !== d1.storage);
  clock = T + 10_000;
  deepEqual(await run(d2, 'manual'), { status: 'skipped', reason: 'not_due' }, '60 秒の間隔の内側：通信しない');
  equal(calls, 1);
  // 間隔を過ぎれば、別の useFx() からも取得できる
  clock = T + 2 * MIN;
  equal((await run(d2, 'manual')).status, 'fetched');
  equal(calls, 2);
});

test('小-9：別の置き場（別の io）のメモは見えない', async () => {
  const db = await newV8();
  await autoTrip(db, 'USD', 'JPY', autoVal('USD', 'JPY', 149, OLD));
  const kvA = memoWorld();
  const kvB = memoWorld();
  let calls = 0;
  const f = fakeFetch(() => { calls += 1; if (calls === 1) kvA.failGet = true; return Response.json(relayBody({}, NOW)); });
  deepEqual(await run(makeDeps({ db, kv: kvA, fetch: f }), 'foreground'), { status: 'skipped', reason: 'storage' });
  kvA.failGet = false;
  equal((await run(makeDeps({ db, kv: kvB, fetch: f }), 'manual')).status, 'fetched');
});

/* ───────────── 小-12：Q12・Q14・Q15・Q35 ───────────── */

/** 取得の最中に置き場が読めなくなり、かつ取得に `advanceMs` かかる世界 */
async function unreadableWorld({ advanceMs = 0 } = {}) {
  const db = await newV8();
  const id = await autoTrip(db, 'USD', 'JPY', autoVal('USD', 'JPY', 149, OLD));
  const kv = memoWorld();
  const w = { clock: T, calls: 0, unreadableOnNext: true };
  const f = fakeFetch(() => {
    w.calls += 1;
    if (w.unreadableOnNext) { kv.failGet = true; w.unreadableOnNext = false; }
    const at = w.clock;
    w.clock += advanceMs;
    return Response.json(relayBody({}, new Date(at)));
  });
  const deps = makeDeps({ db, kv, fetch: f, nowFn: () => new Date(w.clock) });
  return { db, id, kv, f, w, deps, heal: () => { kv.failGet = false; }, again: () => { w.unreadableOnNext = true; } };
}

test('Q14：読めなかった試みの時刻は、取得の後の時刻（取得に時間がかかった分だけ後）。取得の前の時刻だと、手動の間隔（60 秒）が短くなる', async () => {
  const x = await unreadableWorld({ advanceMs: 50_000 });
  deepEqual(await run(x.deps, 'foreground'), { status: 'skipped', reason: 'storage' });
  x.heal();
  equal(x.w.calls, 1);
  // 取得の後の時刻は T+50s。T+80s の手動は、最後の試みから 30 秒＝間隔の内側（取得の前の時刻 T なら 80 秒で通信してしまう）
  x.w.clock = T + 80_000;
  deepEqual(await run(x.deps, 'manual'), { status: 'skipped', reason: 'not_due' });
  equal(x.w.calls, 1);
  x.w.clock = T + 50_000 + 61_000;
  equal((await run(x.deps, 'manual')).status, 'fetched');
});

test('Q12：読めなかった試みが 2 回続いたら、メモは新しい方の時刻に更新する（最初の時刻のまま残さない）', async () => {
  const x = await unreadableWorld();
  deepEqual(await run(x.deps, 'foreground'), { status: 'skipped', reason: 'storage' });
  x.heal();
  // 2 回目：間隔（60 秒）を過ぎてから手動で取得し、また置き場が読めなくなる
  x.w.clock = T + 2 * MIN;
  x.again();
  deepEqual(await run(x.deps, 'manual'), { status: 'skipped', reason: 'storage' });
  x.heal();
  equal(x.w.calls, 2);
  // メモが 2 回目の時刻（T+2分）なら、T+2分30秒の手動は間隔の内側。最初の時刻（T）のままなら通信してしまう
  x.w.clock = T + 2 * MIN + 30_000;
  deepEqual(await run(x.deps, 'manual'), { status: 'skipped', reason: 'not_due' });
  equal(x.w.calls, 2);
});

test('Q15：同意が取り消されて捨てた取得は、試みのメモを残さない（同意し直した後の手動の再取得は、間隔の内側でも通信できる）。読めなかった時だけメモを残す', async () => {
  const db = await newV8();
  await autoTrip(db, 'USD', 'JPY', autoVal('USD', 'JPY', 149, OLD));
  const kv = memoWorld();
  let calls = 0;
  const f = fakeFetch(() => {
    calls += 1;
    if (calls === 1) kv.data.set('fx_settings_v1', JSON.stringify({ consent: null, periodicUpdate: true })); // 取得の最中に取り消し
    return Response.json(relayBody({}, NOW));
  });
  const deps = makeDeps({ db, kv, fetch: f });
  deepEqual(await run(deps, 'foreground'), { status: 'skipped', reason: 'consent' });
  equal(kv.sets, 0);
  // 同意し直す：メモが無ければ、置き場の状態（30 時間前の試み）に従って、すぐ取得できる
  kv.data.set('fx_settings_v1', settingsJson());
  equal((await run(deps, 'manual')).status, 'fetched', '取り消しで捨てた取得は試みのメモを残さない');
  equal(calls, 2);
});

test('Q35：0 件の後の読み直しの計画は、取得の後の時刻で立てる（別の経路が、確認する値より新しい値を入れた旅行は「割り込み」。本当の失敗にしない）', async () => {
  const db = await newV8();
  const id = await autoTrip(db, 'USD', 'JPY', autoVal('USD', 'JPY', 149, OLD));
  const real = ACC.createDbFxTripAccess(db);
  // 書く直前に、別の経路がこの応答（NOW の 5 分前）より新しい値（NOW の 1 分前）を入れた＝0 件
  const newer = { rate: 151, date: '2026-12-03', fetchedAt: iso(T - MIN) };
  const trips = {
    ...real,
    setTripAutoRate: async (tid) => {
      await db.runAsync('UPDATE trips SET auto_rate = ?, auto_rate_date = ?, auto_rate_fetched_at = ? WHERE id = ?', newer.rate, newer.date, newer.fetchedAt, tid);
      return false;
    },
  };
  const r = await run(makeDeps({ db, kv: memoryKv({ fx_settings_v1: settingsJson() }), fetch: fakeFetch(), trips }), 'manual');
  deepEqual(r.tripUpdate, { kind: 'skipped', reason: 'trip_changed', tripId: id });
  equal((await tripRow(db, id)).auto_rate, 151);
});

/* ───────────── 新中-D（サービスの入口）：取り消しが列の後ろで待っている間は、どの契機でも通信も旅行への書き込みもしない ───────────── */

test('新中-D（サービス）：返らない書き込みの後ろで取り消しが待っている間、起動・前面復帰・手動・作成・stored のどれも、通信 0・旅行への書き込み 0・kv の書き込み 0（印が効く）。取り消しは打ち切りの後に書けて、以後も同じ', async () => {
  const db = await newV8();
  const id = await autoTrip(db, 'USD', 'JPY', autoVal('USD', 'JPY', 149, OLD));
  const kv = memoryKv({
    fx_settings_v1: settingsJson(),
    fx_snapshot_v1: JSON.stringify(snapshotObj(T - 5 * MIN, 152)),
    fx_state_v1: JSON.stringify({ lastAttemptAt: iso(T - 30 * HOUR), lastSuccessAt: iso(T - 30 * HOUR), lastError: null, consecutiveFailures: 0, nextAutoAttemptAt: null, tripUpdateFailure: null }),
  });
  // 1 回目の set だけ返らない（再現：レビューの s5.mjs）
  const realSet = kv.io.set;
  let n = 0;
  kv.io.set = (key, value) => { n += 1; return n === 1 ? new Promise(() => {}) : realSet(key, value); };
  const f = fakeFetch();
  const base = makeDeps({ db, kv, fetch: f });
  const deps = { ...base, storage: ST.createFxStorage(kv.io, { isKnownCurrency: (c) => c.length === 3, now: () => NOW, writeTimeoutMs: 1500 }) };
  const hung = deps.storage.writePeriodicUpdate(false); // 返らない
  const revoke = deps.storage.writeConsent(null); // 列の後ろで待つ
  await new Promise((r) => setTimeout(r, 30));
  const setsBefore = kv.sets;
  const log = countTripWrites(db);
  const outcomes = [];
  for (const trigger of ['launch', 'foreground', 'manual', 'create']) outcomes.push([trigger, await SVC.runFxRefresh(deps, { trigger, tier: 'pro_plus' })]);
  outcomes.push(['stored', await SVC.runFxStored(deps, { tier: 'pro_plus' })]);
  for (const [trigger, r] of outcomes) {
    equal(r.status, 'skipped', trigger);
    equal(r.reason, 'consent', `${trigger}: 印が効いて同意なし`);
    equal(r.stored, undefined, trigger);
  }
  equal(f.calls.length, 0, '通信 0');
  equal(log.tripWrites(), 0, '旅行への書き込み 0');
  equal(kv.sets, setsBefore, 'kv の書き込み 0（取り消しも、まだ置き場へ書いていない）');
  equal((await tripRow(db, id)).auto_rate, 149);
  // 打ち切りの後、取り消しが書ける。以後も同じ
  equal(await hung, false);
  equal(await revoke, true);
  equal(JSON.parse(kv.data.get('fx_settings_v1')).consent, null);
  deepEqual(await SVC.runFxRefresh(deps, { trigger: 'manual', tier: 'pro_plus' }), { status: 'skipped', reason: 'consent' });
  equal(f.calls.length, 0);
});

/** 旅行の表への書き込みの SQL を数える（`countWrites` は書き込みの全部。旅行の行を変える UPDATE だけを見る） */
function countTripWrites(db) {
  const log = { sqls: [] };
  for (const name of ['runAsync', 'execAsync']) {
    const orig = db[name].bind(db);
    db[name] = (sql, ...rest) => { log.sqls.push(String(sql)); return orig(sql, ...rest); };
  }
  return { tripWrites: () => log.sqls.filter((q) => /^\s*(UPDATE|INSERT|DELETE)\b[\s\S]*\btrips\b/i.test(q)).length };
}

test('開示（今の動きを固定）：打ち切った同意の書き込みが、後から（それより新しい書き込みが無いまま）届くと、同意が効く。画面には「書けなかった」と出した後である。Human が決める', async () => {
  const data = new Map([['fx_settings_v1', JSON.stringify({ consent: null })]]);
  const held = [];
  const io = {
    get: async (k) => data.get(k) ?? null,
    set: (k, v) => new Promise((resolve) => held.push(() => { data.set(k, v); resolve(); })),
  };
  const st = ST.createFxStorage(io, { isKnownCurrency: (c) => c.length === 3, now: () => NOW, writeTimeoutMs: 30 });
  equal(await st.writeConsent({ version: 1, acceptedAt: NOW.toISOString() }), false, '打ち切り：書けていない（画面は失敗の文）');
  equal(await st.readConsentStatus(), 'none');
  held.splice(0).forEach((f) => f()); // 後から届く
  await new Promise((r) => setTimeout(r, 30));
  equal(await st.readConsentStatus(), 'present', '届いた同意は効く（今の動き。新しい書き込みが無いので書き直さない）');
});
