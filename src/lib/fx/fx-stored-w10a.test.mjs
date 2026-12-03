/**
 * W-10a 項目2：通信しない反映（端末のスナップショットを使用中の自動の旅行へ反映する）。新中-A の直し。
 *
 * 取得（`runFxRefresh`）が間隔の内側で `not_due` になった時、または契機 `stored`（`runFxStored`）の時に、保存してあるスナップショットを
 * `planStoredApply`（＝取得と同じ判断＋値の古さ）に通して旅行へ反映する。確かめること：
 * - 値の無い自動の旅行＋値のあるスナップショット → 通信0回・書ける値なら書く・目安から外れるなら確認を組み直す（再起動の後も同じ）
 * - 同意なし・無料版・Web の本番・版が古い同意 → 何も書かない・（無料版は）何も読まない
 * - 記録（`conversion_history`）・`exchange_rates` を書かない・状態（失敗の回数・最後の試み・次の自動の試み）・スナップショットの kv を動かさない
 * - Pro（定期更新なし）の起動・前面復帰では反映しない（§4-4：Pro の自動の旅行の値は作成と手動の再取得の時だけ変わる）
 * - 取得の最中は、それが終わってから動く（取得の新しい値を、古いスナップショットで上書きしない）
 */
import { deepEqual, equal, notEqual, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import {
  ACC, CONSENT, HOUR, NOW, SVC, ST, SNAP, allHistory, allRates, allTrips, autoTrip, autoVal, countWrites, fakeFetch, iso, makeDeps, manualTrip, memoryKv, newV8, settingsJson, tripRow,
} from './fx-w09-kit.test.mjs';

const ts = (await import('typescript')).default;
const FXSTORE = await import('../../stores/fx-store.ts');
const APPLY = await import('./fx-apply-core.ts');

const DAY = 24 * HOUR;

/** 端末に保存してあるスナップショット（USD 基準。JPY の値と日付を変えられる） */
function snapJson({ fetchedAtMs = NOW.getTime() - 10 * 60_000, jpy = 150, date = '2026-12-03', receivedAtMs = fetchedAtMs } = {}) {
  return JSON.stringify({
    schema: 1,
    base: 'USD',
    provider: 'frankfurter',
    via: 'relay',
    fetchedAt: iso(fetchedAtMs),
    receivedAt: iso(receivedAtMs),
    rates: { USD: { rate: 1, date }, JPY: { rate: jpy, date }, EUR: { rate: 0.92, date } },
    suspect: [],
  });
}

function stateJson(over = {}) {
  return JSON.stringify({
    lastAttemptAt: iso(NOW.getTime() - 10 * 60_000),
    lastSuccessAt: iso(NOW.getTime() - HOUR),
    lastError: null,
    consecutiveFailures: 0,
    nextAutoAttemptAt: null,
    ...over,
  });
}

/** 間隔の内側（キャッシュ10分前・最後の試み10分前・最後の成功1時間前）で、同意あり・定期更新 on の kv */
function innerKv({ snap = snapJson(), settings = settingsJson(), state = stateJson() } = {}) {
  const init = { fx_settings_v1: settings, fx_state_v1: state };
  if (snap !== null) init.fx_snapshot_v1 = snap;
  return memoryKv(init);
}

/** 自動の旅行で、値が無い（6列が NULL＝R4）旅行 */
async function valuelessAutoTrip(db, local = 'USD', home = 'JPY', active = true) {
  const id = await manualTrip(db, local, home, 150, active);
  await db.runAsync("UPDATE trips SET rate_mode = 'auto', manual_rate = 0 WHERE id = ?", id);
  return id;
}

const run = (deps, trigger, tier = 'pro_plus') => SVC.runFxRefresh(deps, { trigger, tier });

/** 記録・予備の表（書いてはならない表）の全行 */
async function protectedTables(db) {
  return JSON.stringify({ h: await allHistory(db), r: await allRates(db) });
}

/** DB の書き込みの文から、記録・予備の表に触れる物を探す */
const touchesProtected = (writes) => writes.filter((w) => /conversion_history|exchange_rates/i.test(w));

/* ───────────── 値の無い自動の旅行＋保存してあるスナップショット ───────────── */

test('新中-A：値の無い自動の旅行・間隔の内側（create / manual / launch / foreground）：通信0回で旅行へ書く。kv・記録・予備は動かない', async () => {
  for (const [trigger, tier] of [['create', 'pro'], ['manual', 'pro'], ['create', 'pro_plus'], ['manual', 'pro_plus'], ['launch', 'pro_plus'], ['foreground', 'pro_plus']]) {
    const db = await newV8();
    const id = await valuelessAutoTrip(db);
    const log = countWrites(db);
    const kv = innerKv();
    const before = [...kv.data.entries()];
    const protectedBefore = await protectedTables(db);
    const f = fakeFetch();
    const r = await run(makeDeps({ db, kv, fetch: f }), trigger, tier);
    const label = `${trigger}/${tier}`;
    equal(f.calls.length, 0, `${label}: 通信0回`);
    equal(r.status, 'skipped', label);
    equal(r.reason, 'not_due', label);
    equal(r.stored?.tripUpdate.kind, 'applied', `${label}: 反映した`);
    deepEqual(r.stored.updatedTripIds, [id], label);
    equal(r.stored.snapshot.rates.JPY.rate, 150, label);
    const row = await tripRow(db, id);
    equal(row.rate_mode, 'auto');
    equal(row.manual_rate, 0);
    equal(row.auto_rate, 150, `${label}: 旅行の値は保存してあるスナップショットから作った値`);
    equal(row.auto_rate_local, 'USD');
    equal(row.auto_rate_home, 'JPY');
    equal(row.auto_rate_provider, 'frankfurter');
    equal(kv.sets, 0, `${label}: kv への書き込み0（状態・失敗の回数・最後の試み・次の試みの時刻・スナップショットを動かさない）`);
    deepEqual([...kv.data.entries()], before, `${label}: kv の中身が同じ`);
    equal(log.writes.length, 1, `${label}: DB への書き込みは旅行の1文だけ`);
    ok(/UPDATE\s+trips/i.test(log.writes[0]), label);
    deepEqual(touchesProtected(log.writes), [], `${label}: 記録・予備の表に触れる文は0`);
    equal(await protectedTables(db), protectedBefore, `${label}: 記録・予備の全行が同じ`);
  }
});

test('新中-A：旅行の値より新しいスナップショットが端末にある時（自動の旅行に古い値）も、通信せずに反映する（not_newer でなければ）', async () => {
  const db = await newV8();
  const id = await autoTrip(db, 'USD', 'JPY', autoVal('USD', 'JPY', 149, { date: '2026-12-02', fetchedAt: '2026-12-02T10:00:00.000Z' }));
  const kv = innerKv();
  const f = fakeFetch();
  const r = await run(makeDeps({ db, kv, fetch: f }), 'foreground');
  equal(f.calls.length, 0);
  equal(r.stored?.tripUpdate.kind, 'applied');
  equal((await tripRow(db, id)).auto_rate, 150);
  // 同じ値をもう一度：新しくない（not_newer）ので何も起こらない（付かない）
  const again = await run(makeDeps({ db, kv, fetch: f }), 'foreground');
  deepEqual(again, { status: 'skipped', reason: 'not_due' });
});

test('新中-A：目安から外れる値は書かず、確認を組み直す。再起動の後（新しい置き場・新しい依存）も同じ確認が立つ。確認待ちは store に入る', async () => {
  const db = await newV8();
  const id = await valuelessAutoTrip(db);
  const log = countWrites(db);
  const kv = innerKv({ snap: snapJson({ jpy: 5000 }) }); // 1 USD = 5000 JPY（目安の 10 倍を超える）
  const f = fakeFetch();
  let data = { ...FXSTORE.INITIAL_FX_STORE_DATA };
  for (const restart of [false, true, true]) {
    // 再起動：メモリの状態（store・モジュールの変数）が無い。置き場（kv・DB）だけが残る
    if (restart) data = { ...FXSTORE.INITIAL_FX_STORE_DATA };
    const r = await run(makeDeps({ db, kv, fetch: f }), 'manual');
    equal(r.stored?.tripUpdate.kind, 'confirm', '確認が立つ');
    equal(r.stored.tripUpdate.reason, 'implausible');
    equal(r.stored.tripUpdate.tripId, id);
    equal(r.stored.tripUpdate.previousRate, null);
    ok(r.stored.tripUpdate.guideRate > 0);
    equal(r.stored.tripUpdate.value.rate, 5000);
    data = FXSTORE.reduceRunResult(data, r);
    equal(data.pendingSurge?.tripId, id, 'store の確認待ちに入る');
    equal(data.pendingSurge.reason, 'implausible');
    equal(data.snapshot?.provider, 'frankfurter', '要約も入る');
    equal(data.lastFailure, null);
  }
  equal(f.calls.length, 0);
  equal(log.writes.length, 0, '確認の間は旅行を書かない');
  equal((await tripRow(db, id)).auto_rate, null);
  equal(kv.sets, 0);
});

test('急変（旅行に同じ組の前の値がある）の確認も、通信せずに組み直す。「前の値」が入る', async () => {
  const db = await newV8();
  const id = await autoTrip(db, 'USD', 'JPY', autoVal('USD', 'JPY', 100, { date: '2026-12-02', fetchedAt: '2026-12-02T10:00:00.000Z' }));
  const kv = innerKv({ snap: snapJson({ jpy: 150 }) }); // 100 → 150（+50%）
  const f = fakeFetch();
  const r = await run(makeDeps({ db, kv, fetch: f }), 'manual');
  equal(r.stored?.tripUpdate.kind, 'confirm');
  equal(r.stored.tripUpdate.reason, 'surge');
  equal(r.stored.tripUpdate.previousRate, 100);
  equal(f.calls.length, 0);
  equal((await tripRow(db, id)).auto_rate, 100, '旅行の値はそのまま');
});

test('値の古さ：保存してあるスナップショットが14日を超える（unavailable）なら、書かない・確認も出さない。7日超（needs_confirmation）は書く', async () => {
  for (const [ageDays, expectKind] of [[1, 'applied'], [6, 'applied'], [8, 'applied'], [13, 'applied'], [15, undefined], [40, undefined]]) {
    const db = await newV8();
    const id = await valuelessAutoTrip(db);
    const log = countWrites(db);
    const fetchedAtMs = NOW.getTime() - ageDays * DAY;
    const date = new Date(fetchedAtMs).toISOString().slice(0, 10);
    // キャッシュの receivedAt が古いと manual は通信するので、間隔の内側に保つ（receivedAt は10分前・取得日時だけ古い）
    const kv = innerKv({ snap: snapJson({ fetchedAtMs, date, receivedAtMs: NOW.getTime() - 10 * 60_000 }) });
    const f = fakeFetch();
    const r = await run(makeDeps({ db, kv, fetch: f }), 'manual');
    const label = `${ageDays}日前`;
    equal(f.calls.length, 0, label);
    equal(r.stored?.tripUpdate.kind, expectKind, label);
    if (expectKind === undefined) {
      deepEqual(r, { status: 'skipped', reason: 'not_due' }, label);
      equal(log.writes.length, 0, label);
      equal((await tripRow(db, id)).auto_rate, null, label);
    }
  }
  // planStoredApply は純粋関数：skip の理由は snapshot_unusable
  const now = NOW;
  const snap = SNAP.parseStoredSnapshot(JSON.parse(snapJson({ fetchedAtMs: now.getTime() - 20 * DAY, date: '2026-11-13' })), {});
  const trips = [{ id: 1, base_currency: 'USD', target_currency: 'JPY', manual_rate: 0, rate_mode: 'auto', is_active: 1, archived_at: null }];
  deepEqual(APPLY.planStoredApply(trips, snap, now), { action: 'skip', reason: 'snapshot_unusable', tripId: 1 });
  // 取得の経路は変えない：同じ入力でも planTripAutoApply は書く計画のまま
  equal(APPLY.planTripAutoApply(trips, snap, now).action, 'write');
});

/* ───────────── 門：無料版・同意なし・Web の本番・古い版の同意 ───────────── */

test('門：無料版・同意なし・古い版の同意・Web の本番は、保存してあるスナップショットがあっても旅行へ書かない（通信0・kv 0・DB 0）', async () => {
  const cases = [
    ['無料版', { tier: 'free', settings: settingsJson() }],
    ['同意なし', { tier: 'pro_plus', settings: JSON.stringify({ consent: null, periodicUpdate: true }) }],
    ['設定なし', { tier: 'pro_plus', settings: null }],
    ['古い版の同意', { tier: 'pro_plus', settings: JSON.stringify({ consent: { version: 0, acceptedAt: CONSENT.acceptedAt }, periodicUpdate: true }) }],
    ['新しい版の同意', { tier: 'pro_plus', settings: JSON.stringify({ consent: { version: 2, acceptedAt: CONSENT.acceptedAt }, periodicUpdate: true }) }],
    ['Web の本番', { tier: 'pro_plus', settings: settingsJson(), available: () => false }],
  ];
  for (const [label, c] of cases) {
    for (const via of ['create', 'manual', 'launch', 'foreground', 'stored']) {
      const db = await newV8();
      const id = await valuelessAutoTrip(db);
      const log = countWrites(db);
      const init = { fx_state_v1: stateJson(), fx_snapshot_v1: snapJson() };
      if (c.settings !== null) init.fx_settings_v1 = c.settings;
      const kv = memoryKv(init);
      const f = fakeFetch();
      const deps = makeDeps({ db, kv, fetch: f, available: c.available });
      const r = via === 'stored' ? await SVC.runFxStored(deps, { tier: c.tier }) : await run(deps, via, c.tier);
      const tag = `${label}/${via}`;
      equal(f.calls.length, 0, tag);
      equal(r.status, 'skipped', tag);
      equal(r.stored, undefined, `${tag}: 反映しない`);
      equal(kv.sets, 0, tag);
      equal(log.writes.length, 0, tag);
      if (c.tier === 'free') {
        equal(kv.gets, 0, `${tag}: 無料版は kv も読まない`);
        equal(log.reads, 0, `${tag}: 無料版は DB も読まない`);
      }
      equal((await tripRow(db, id)).auto_rate, null, tag);
    }
  }
});

test('Pro（定期更新の無い契機）：起動・前面復帰では旅行へ反映しない（§4-4）。手動・作成・stored では反映する。Pro+ でも定期更新 off の起動は反映しない', async () => {
  for (const [tier, periodic, trigger, want] of [
    ['pro', true, 'launch', false],
    ['pro', true, 'foreground', false],
    ['pro', true, 'manual', true],
    ['pro', true, 'create', true],
    ['pro_plus', false, 'launch', false],
    ['pro_plus', false, 'foreground', false],
    ['pro_plus', false, 'manual', true],
    ['pro_plus', true, 'launch', true],
  ]) {
    const db = await newV8();
    const id = await valuelessAutoTrip(db);
    const kv = innerKv({ settings: settingsJson({ periodicUpdate: periodic }) });
    const f = fakeFetch();
    const r = await run(makeDeps({ db, kv, fetch: f }), trigger, tier);
    const label = `${tier}/定期${periodic}/${trigger}`;
    equal(f.calls.length, 0, label);
    equal(r.stored?.tripUpdate.kind === 'applied', want, label);
    equal((await tripRow(db, id)).auto_rate !== null, want, label);
  }
  // 契機 stored：Pro でも反映する（定期更新の設定に依らない）
  const db = await newV8();
  const id = await valuelessAutoTrip(db);
  const kv = innerKv({ settings: settingsJson({ periodicUpdate: false }) });
  const f = fakeFetch();
  const r = await SVC.runFxStored(makeDeps({ db, kv, fetch: f }), { tier: 'pro' });
  equal(r.stored?.tripUpdate.kind, 'applied');
  equal(f.calls.length, 0);
  equal((await tripRow(db, id)).auto_rate, 150);
});

test('契機 stored：通信しない・onFetchStart を呼ばない・状態とスナップショットの kv に触れない。旅行が自動でない・使用中でない時は何も起こらない', async () => {
  // 手動の旅行・使用中でない自動の旅行
  for (const kind of ['manual', 'inactive-auto', 'none']) {
    const db = await newV8();
    if (kind === 'manual') await manualTrip(db, 'USD', 'JPY', 150);
    if (kind === 'inactive-auto') await valuelessAutoTrip(db, 'USD', 'JPY', false);
    const log = countWrites(db);
    const kv = innerKv();
    const f = fakeFetch();
    const r = await SVC.runFxStored(makeDeps({ db, kv, fetch: f }), { tier: 'pro_plus' });
    deepEqual(r, { status: 'skipped', reason: 'not_due' }, kind);
    equal(log.writes.length, 0, kind);
    equal(kv.sets, 0, kind);
    equal(f.calls.length, 0, kind);
  }
  // スナップショットが無い
  const db = await newV8();
  await valuelessAutoTrip(db);
  const kv = innerKv({ snap: null });
  deepEqual(await SVC.runFxStored(makeDeps({ db, kv, fetch: fakeFetch() }), { tier: 'pro' }), { status: 'skipped', reason: 'not_due' });
  // 置き場が読めない：storage
  const kv2 = innerKv();
  kv2.failGet = true;
  const r2 = await SVC.runFxStored(makeDeps({ db, kv: kv2, fetch: fakeFetch() }), { tier: 'pro' });
  deepEqual(r2, { status: 'skipped', reason: 'storage' });
});

test('契機 stored の門の理由：プランが足りない＝tier・同意が無い／版が古い／壊れている＝consent・Web の本番＝platform（旅行は書かない）', async () => {
  const cases = [
    ['無料版', { tier: 'free' }, 'tier'],
    ['同意なし（consent: null）', { settings: settingsJson({ consent: null }) }, 'consent'],
    ['古い版の同意', { settings: settingsJson({ consent: { ...CONSENT, version: 0 } }) }, 'consent'],
    ['設定が壊れている', { settings: '{' }, 'consent'],
    ['Web の本番', { available: () => false }, 'platform'],
  ];
  for (const [name, c, reason] of cases) {
    const db = await newV8();
    const id = await valuelessAutoTrip(db);
    const f = fakeFetch();
    const kv = innerKv(c.settings === undefined ? {} : { settings: c.settings });
    const r = await SVC.runFxStored(makeDeps({ db, kv, fetch: f, ...(c.available ? { available: c.available } : {}) }), { tier: c.tier ?? 'pro_plus' });
    deepEqual(r, { status: 'skipped', reason }, name);
    equal(f.calls.length, 0, name);
    equal((await tripRow(db, id)).auto_rate, null, name);
  }
});

test('書く直前の同意の読み直し：反映の途中で同意が取り消されたら、書かない（結果に stored を付けない・状態を書かない）', async () => {
  const db = await newV8();
  const id = await valuelessAutoTrip(db);
  const kv = innerKv();
  const real = ACC.createDbFxTripAccess(db);
  const trips = { ...real, listTrips: async () => {
    const rows = await real.listTrips();
    kv.data.set('fx_settings_v1', JSON.stringify({ consent: null, periodicUpdate: true })); // 旅行を読んだ後に取り消す
    return rows;
  } };
  const log = countWrites(db);
  const r = await run(makeDeps({ db, kv, fetch: fakeFetch(), trips }), 'manual');
  deepEqual(r, { status: 'skipped', reason: 'not_due' });
  equal(log.writes.length, 0);
  equal((await tripRow(db, id)).auto_rate, null);
  equal(kv.sets, 0);
});

test('書き込みが投げる・0件：失敗は stored に入る（tripUpdate.failed）が、状態の kv へは書かない。割り込み（trip_changed）は付けない', async () => {
  const db = await newV8();
  await valuelessAutoTrip(db);
  const real = ACC.createDbFxTripAccess(db);
  const kv = innerKv();
  const throwing = { ...real, setTripAutoRate: async () => { throw new Error('write failed'); } };
  const r = await run(makeDeps({ db, kv, fetch: fakeFetch(), trips: throwing }), 'manual');
  equal(r.stored?.tripUpdate.kind, 'failed');
  equal(r.stored.tripUpdate.reason, 'write_error');
  equal(kv.sets, 0, '失敗の記録（tripUpdateFailure）も kv へ書かない');
  // store：取得の失敗の記録・旅行への反映の失敗の記録は動かさない
  const data = FXSTORE.reduceRunResult({ ...FXSTORE.INITIAL_FX_STORE_DATA }, r);
  equal(data.lastFailure, null);
  equal(data.tripUpdateFailure, null);
  // 割り込み：書く前に旅行が使用中でなくなる（0 件・読み直すと計画が立たない）→ skipped（付けない）
  const db2 = await newV8();
  const id2 = await valuelessAutoTrip(db2);
  const real2 = ACC.createDbFxTripAccess(db2);
  const interrupted = { ...real2, setTripAutoRate: async (id, v) => {
    await db2.runAsync('UPDATE trips SET is_active = 0 WHERE id = ?', id2);
    return real2.setTripAutoRate(id, v);
  } };
  const r2 = await run(makeDeps({ db: db2, kv: innerKv(), fetch: fakeFetch(), trips: interrupted }), 'manual');
  deepEqual(r2, { status: 'skipped', reason: 'not_due' });
});

test('通信しない反映の中で想定外の例外が出ても、結果は skipped/not_due（error にしない・投げない）。取得の経路の not_due でも同じ', async () => {
  const db = await newV8();
  await valuelessAutoTrip(db);
  const real = ACC.createDbFxTripAccess(db);
  const broken = { ...real, listTrips: async () => null }; // 計画を立てる所で TypeError になる形
  const f = fakeFetch();
  deepEqual(await SVC.runFxStored(makeDeps({ db, kv: innerKv(), fetch: f, trips: broken }), { tier: 'pro_plus' }), { status: 'skipped', reason: 'not_due' });
  deepEqual(await run(makeDeps({ db, kv: innerKv(), fetch: f, trips: broken }), 'manual'), { status: 'skipped', reason: 'not_due' });
  equal(f.calls.length, 0);
});

test('契機 stored の同時の呼び出し：同じ実行に合流する（通信0回・書くのは1回）', async () => {
  const db = await newV8();
  const id = await valuelessAutoTrip(db);
  const old = NOW.getTime() - 3 * HOUR; // 取得の契機なら通信が通る古さ（合流せずに取得へ回ると fetch が呼ばれる）
  const kv = memoryKv({ fx_settings_v1: settingsJson(), fx_snapshot_v1: snapJson({ fetchedAtMs: old, receivedAtMs: old }), fx_state_v1: stateJson({ lastAttemptAt: iso(old), lastSuccessAt: iso(old) }) });
  const f = fakeFetch();
  const log = countWrites(db);
  const deps = makeDeps({ db, kv, fetch: f });
  const a = SVC.runFxStored(deps, { tier: 'pro_plus' });
  const b = SVC.runFxStored(deps, { tier: 'pro_plus' });
  const [ra, rb] = await Promise.all([a, b]);
  equal(f.calls.length, 0);
  equal(ra.stored?.tripUpdate.kind, 'applied');
  deepEqual(rb, ra);
  equal(log.writes.filter((w) => /UPDATE trips/i.test(w)).length, 1);
  equal((await tripRow(db, id)).auto_rate, 150);
});

/* ───────────── 取得との順序・hooks の写し ───────────── */

test('取得の最中に契機 stored が来ても、取得が終わってから動く：取得の新しい値を、保存してあった古いスナップショットで上書きしない', async () => {
  const db = await newV8();
  const id = await valuelessAutoTrip(db);
  // キャッシュが古い（取得が通る）。取得の応答は 160（新しい）・保存してあるスナップショットは 150（古い）
  const old = NOW.getTime() - 3 * HOUR;
  const kv = memoryKv({ fx_settings_v1: settingsJson(), fx_snapshot_v1: snapJson({ fetchedAtMs: old, receivedAtMs: old }), fx_state_v1: stateJson({ lastAttemptAt: iso(old), lastSuccessAt: iso(old) }) });
  let release;
  const gate = new Promise((res) => { release = res; });
  const body = (await import('./fx-w09-kit.test.mjs')).relayBody();
  body.rates.JPY.rate = 160; // 応答側の USD→JPY（relayBody の形に合わせて下で確認）
  const f = fakeFetch(async () => { await gate; return Response.json(body); });
  const deps = makeDeps({ db, kv, fetch: f });
  const first = run(deps, 'manual');
  await new Promise((r) => setImmediate(r));
  const second = SVC.runFxStored(deps, { tier: 'pro_plus' });
  release();
  const [r1, r2] = await Promise.all([first, second]);
  equal(r1.status, 'fetched');
  equal(r1.tripUpdate.kind, 'applied');
  const row = await tripRow(db, id);
  notEqual(row.auto_rate, null);
  // stored は、取得の後に動いたので、同じ値を新しくないと見て何も起こさない
  deepEqual(r2, { status: 'skipped', reason: 'not_due' });
  equal(f.calls.length, 1);
});

/** `use-fx.ts` の本物のソースを、偽の react・偽の依存で読み込む（`runFxAndApply` を取り出す） */
async function loadUseFx() {
  const src = readFileSync(new URL('../../hooks/use-fx.ts', import.meta.url), 'utf8');
  const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: false } }).outputText;
  const fakes = {
    react: { useCallback: (fn) => fn },
    '@/hooks/use-fx-deps': { useFxDeps: () => { throw new Error('使わない'); } },
    '@/hooks/use-purchases': { useHasTier: () => false },
  };
  const mods = {};
  for (const sp of [...js.matchAll(/require\("([^"]+)"\)/g)].map((m) => m[1])) {
    if (sp in fakes) mods[sp] = fakes[sp];
    else if (sp.startsWith('@/')) mods[sp] = await import(new URL(`../../${sp.slice(2)}.ts`, import.meta.url));
    else throw new Error(`想定外のモジュール: ${sp}`);
  }
  const mod = { exports: {} };
  new Function('module', 'exports', 'require', js)(mod, mod.exports, (name) => mods[name]);
  return mod.exports;
}

test('hooks：runFxAndApply は、stored が付いた結果だけを store へ写し、書いた旅行を読み直す。付かない not_due は何も写さない。契機 stored は「取得中」を出さない', async () => {
  const U = await loadUseFx();
  // 書く：stored が付く
  {
    const db = await newV8();
    const id = await valuelessAutoTrip(db);
    const calls = { fetching: [], applied: [], reloaded: [] };
    const sinks = {
      setFetching: (v) => calls.fetching.push(v),
      applyRunResult: (r) => calls.applied.push(r),
      reloadTrip: async (tid) => { calls.reloaded.push(tid); },
    };
    const deps = makeDeps({ db, kv: innerKv(), fetch: fakeFetch() });
    const r = await U.runFxAndApply(deps, { trigger: 'manual', tier: 'pro_plus' }, sinks);
    equal(r.stored?.tripUpdate.kind, 'applied');
    equal(calls.applied.length, 1, 'store へ写す');
    deepEqual(calls.reloaded, [id], '書いた旅行を読み直す');
    deepEqual(calls.fetching, [], '通信していないので取得中の印は付けない');
  }
  // 付かない not_due：何も写さない（今までと同じ）
  {
    const db = await newV8();
    await manualTrip(db, 'USD', 'JPY', 150); // 手動の旅行：反映の対象でない
    const calls = { fetching: [], applied: [], reloaded: [] };
    const sinks = { setFetching: (v) => calls.fetching.push(v), applyRunResult: (r) => calls.applied.push(r), reloadTrip: async (t) => { calls.reloaded.push(t); } };
    const deps = makeDeps({ db, kv: innerKv(), fetch: fakeFetch() });
    const r = await U.runFxAndApply(deps, { trigger: 'manual', tier: 'pro_plus' }, sinks);
    deepEqual(r, { status: 'skipped', reason: 'not_due' });
    deepEqual(calls, { fetching: [], applied: [], reloaded: [] });
  }
  // 契機 stored（Pro・定期更新なし）
  {
    const db = await newV8();
    const id = await valuelessAutoTrip(db);
    const calls = { fetching: [], applied: [], reloaded: [] };
    const sinks = { setFetching: (v) => calls.fetching.push(v), applyRunResult: (r) => calls.applied.push(r), reloadTrip: async (t) => { calls.reloaded.push(t); } };
    const f = fakeFetch();
    const deps = makeDeps({ db, kv: innerKv({ settings: settingsJson({ periodicUpdate: false }) }), fetch: f });
    const r = await U.runFxAndApply(deps, { trigger: 'stored', tier: 'pro' }, sinks);
    equal(r.stored?.tripUpdate.kind, 'applied');
    deepEqual(calls.reloaded, [id]);
    deepEqual(calls.fetching, []);
    equal(f.calls.length, 0);
  }
  // useFx の戻りは tier と refresh だけ（形は変えない）
  ok(typeof U.useFx === 'function');
});

test('store：skipped に stored が付いた時は要約と確認待ちだけ写す。stored の無い skipped・error は何も変えない。確認の置き換え・クリア・not_newer は取得の後と同じ', () => {
  const base = { ...FXSTORE.INITIAL_FX_STORE_DATA, lastFailure: { error: 'network', at: '2026-12-03T00:00:00.000Z' } };
  deepEqual(FXSTORE.reduceRunResult(base, { status: 'skipped', reason: 'not_due' }), base);
  deepEqual(FXSTORE.reduceRunResult(base, { status: 'error' }), base);
  const snapshot = JSON.parse(snapJson());
  const confirm = { kind: 'confirm', tripId: 3, value: { rate: 5000, local: 'USD', home: 'JPY', date: '2026-12-03', provider: 'frankfurter', fetchedAt: snapshot.fetchedAt }, previousRate: null, reason: 'implausible', guideRate: 150 };
  const s1 = FXSTORE.reduceRunResult(base, { status: 'skipped', reason: 'not_due', stored: { snapshot, tripUpdate: confirm, updatedTripIds: [] } });
  equal(s1.pendingSurge?.tripId, 3);
  equal(s1.snapshot?.currencyCount, 3);
  deepEqual(s1.lastFailure, base.lastFailure, '取得の失敗の記録は動かさない');
  equal(s1.tripUpdateFailure, null);
  // 同じ旅行が書けた → 確認待ちを外す
  const s2 = FXSTORE.reduceRunResult(s1, { status: 'skipped', reason: 'not_due', stored: { snapshot, tripUpdate: { kind: 'applied', tripId: 3 }, updatedTripIds: [3] } });
  equal(s2.pendingSurge, null);
  // 別の旅行が書けた → 残す
  const s3 = FXSTORE.reduceRunResult(s1, { status: 'skipped', reason: 'not_due', stored: { snapshot, tripUpdate: { kind: 'applied', tripId: 9 }, updatedTripIds: [9] } });
  equal(s3.pendingSurge?.tripId, 3);
});

test('取得の経路は変わらない：通信する契機の結果（fetched・failed）には stored が付かない。gate の全組の fetch の回数の試験は fx-service-gates-w09 が固定する', async () => {
  const db = await newV8();
  await valuelessAutoTrip(db);
  const old = NOW.getTime() - 3 * HOUR;
  const kv = memoryKv({ fx_settings_v1: settingsJson(), fx_snapshot_v1: snapJson({ fetchedAtMs: old, receivedAtMs: old }) });
  const f = fakeFetch();
  const r = await run(makeDeps({ db, kv, fetch: f }), 'manual');
  equal(r.status, 'fetched');
  equal('stored' in r, false);
  equal(f.calls.length, 1);
  const kv2 = memoryKv({ fx_settings_v1: settingsJson() });
  const f2 = fakeFetch(() => new Response('x', { status: 503 }));
  const r2 = await run(makeDeps({ db, kv: kv2, fetch: f2 }), 'manual');
  equal(r2.status, 'failed');
  equal('stored' in r2, false);
});

test('他の旅行・記録の表：書いた旅行以外の行は変わらない（INV-01・T-FX-3）', async () => {
  const db = await newV8();
  const other = await manualTrip(db, 'EUR', 'JPY', 160, false);
  const id = await valuelessAutoTrip(db);
  const before = JSON.stringify((await allTrips(db)).filter((t) => t.id === other));
  const r = await run(makeDeps({ db, kv: innerKv(), fetch: fakeFetch() }), 'manual');
  equal(r.stored?.tripUpdate.kind, 'applied');
  equal(JSON.stringify((await allTrips(db)).filter((t) => t.id === other)), before);
  notEqual((await tripRow(db, id)).auto_rate, null);
  equal(ST.parseStoredState(null).consecutiveFailures, 0);
});
