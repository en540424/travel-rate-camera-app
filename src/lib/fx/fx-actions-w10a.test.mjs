/**
 * W-10a 項目3：画面の操作（`fx-actions-core.ts`）。同意の保存・取り消し・定期更新の切り替え・確認の決め。
 *
 * - 「新しい値を使う」は `confirmTripAutoRate`（W-10a3。W-08 の `setTripAutoRate` の条件に、アーカイブでない・今の値より新しい、を足した1文。使用中でなくても書ける）で書く。取得の経路の `setActiveTripAutoRate`（`fx-trip-access`）では書かない。
 *   2つを**振る舞いで**見分ける：使用中でない旅行（`is_active = 0`）に、前者は書け・後者は 0 件
 * - false（旅行の組・方式が変わっていた）・投げた時も、確認待ちは消える
 * - 同意の書き方（版・時刻）・定期更新だけの書き込みは同意の欄の生の値を残す
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';

import {
  A, ACC, CONSENT, CUR, HOUR, NOW, ST, autoVal, iso, manualTrip, memoryKv, newV8, settingsJson, tripRow,
} from './fx-w09-kit.test.mjs';

const ACT = await import('./fx-actions-core.ts');

const DAY = 24 * HOUR;
const storageOf = (kv, now = () => NOW) => ST.createFxStorage(kv.io, { isKnownCurrency: CUR.isCurrencyCode, now });

function makeActions({ kv, tier = 'pro_plus', available = true, confirmTripAutoRate, readTrip, pendingRef = { value: null }, parseValue = (v) => v } = {}) {
  const cleared = { count: 0 };
  const deps = {
    storage: storageOf(kv),
    tier,
    now: () => NOW,
    available: () => available,
    parseValue,
    readTrip: readTrip ?? (async () => ({ rate_mode: 'auto', base_currency: 'USD', target_currency: 'JPY', archived_at: null, auto_rate_fetched_at: null })),
    confirmTripAutoRate: confirmTripAutoRate ?? (async () => true),
    pending: { get: () => pendingRef.value, clear: () => { cleared.count += 1; pendingRef.value = null; } },
  };
  return { actions: ACT.createFxActions(deps), cleared, pendingRef };
}

const confirmFor = (tripId, over = {}) => ({
  kind: 'confirm',
  tripId,
  value: autoVal('USD', 'JPY', 5000),
  previousRate: null,
  reason: 'implausible',
  guideRate: 150,
  ...over,
});

/* ───────────── 同意・定期更新 ───────────── */

test('同意を書く：版は FX_CONSENT_VERSION・acceptedAt は端末の今（ISO）。知らない欄は残す。選びの無い同意（Pro）は定期更新の欄を消す（2026-12-06：取り消しと、選びの無い同意（Pro の同意）は定期更新の欄を消す）', async () => {
  const kv = memoryKv({ fx_settings_v1: JSON.stringify({ periodicUpdate: true, extra: { keep: 1 } }) });
  const { actions } = makeActions({ kv, tier: 'pro' });
  deepEqual(await actions.saveConsent(), { ok: true });
  const saved = JSON.parse(kv.data.get('fx_settings_v1'));
  deepEqual(saved.consent, { version: 1, acceptedAt: NOW.toISOString() });
  equal(saved.periodicUpdate, undefined, '2026-12-06：取り消しと、選びの無い同意（Pro の同意）は定期更新の欄を消す：Pro の同意は定期更新の欄を消す（前の値を残すと、Pro+ に上がった時に選ばないまま再開する）');
  deepEqual(saved.extra, { keep: 1 }, '知らない欄は残る');
  // 読み戻すと有効な同意（版が一致・日時が許容の内側）
  deepEqual((await storageOf(kv).readSettings()).consent, { version: 1, acceptedAt: NOW.toISOString() });
  equal(await storageOf(kv).readConsentStatus(), 'present');
});

test('同意の画面で Pro+ が定期更新を選ぶ：同意の後に定期更新も書く。Pro は選べない（同意だけ書く）', async () => {
  for (const [tier, choice, want] of [['pro_plus', true, true], ['pro_plus', false, false], ['pro', true, undefined]]) {
    const kv = memoryKv();
    const { actions } = makeActions({ kv, tier });
    deepEqual(await actions.saveConsent({ periodicUpdate: choice }), { ok: true });
    const saved = JSON.parse(kv.data.get('fx_settings_v1'));
    equal(saved.consent.version, 1, tier);
    equal(saved.periodicUpdate, want, tier);
  }
});

test('同意を書かない場合：無料版・Web の本番・置き場が書けない（何も書かない・成功にしない）', async () => {
  for (const [label, opts] of [['無料版', { tier: 'free' }], ['Web の本番', { available: false }]]) {
    const kv = memoryKv();
    const { actions } = makeActions({ kv, ...opts });
    deepEqual(await actions.saveConsent(), { ok: false, reason: 'not_allowed' }, label);
    equal(kv.sets, 0, label);
    deepEqual(await actions.setPeriodicUpdate(true), { ok: false, reason: 'not_allowed' }, label);
    equal(kv.sets, 0, label);
  }
  const kv = memoryKv();
  kv.failSet = true;
  deepEqual(await makeActions({ kv }).actions.saveConsent(), { ok: false, reason: 'write_failed' });
  const kv2 = memoryKv();
  kv2.failGet = true; // 読めない置き場には書かない（定期更新の欄を壊さない）
  deepEqual(await makeActions({ kv: kv2 }).actions.saveConsent({ periodicUpdate: true }), { ok: false, reason: 'write_failed' });
  equal(kv2.sets, 0);
});

test('定期更新だけを書く時は、同意の欄の生の値をそのまま残す（読みの検査で無効の値でも上書きしない）。Pro は切り替えられない', async () => {
  // 時計が進んだ端末で取った同意：acceptedAt が端末の今より許容を超えて先＝読みの検査では無効（同意なし）
  const futureConsent = { version: 1, acceptedAt: iso(NOW.getTime() + 3 * DAY) };
  const kv = memoryKv({ fx_settings_v1: JSON.stringify({ consent: futureConsent, periodicUpdate: true }) });
  equal(await storageOf(kv).readConsentStatus(), 'none', '読みの検査では無効');
  const { actions } = makeActions({ kv });
  deepEqual(await actions.setPeriodicUpdate(false), { ok: true });
  const saved = JSON.parse(kv.data.get('fx_settings_v1'));
  deepEqual(saved.consent, futureConsent, '同意の欄は生の値のまま');
  equal(saved.periodicUpdate, false);
  deepEqual(await makeActions({ kv, tier: 'pro' }).actions.setPeriodicUpdate(true), { ok: false, reason: 'not_allowed' });
  equal(JSON.parse(kv.data.get('fx_settings_v1')).periodicUpdate, false, 'Pro は書き換えない');
});

test('同意の取り消し：consent を null にし、定期更新の欄も消す（2026-12-06：取り消しと、選びの無い同意（Pro の同意）は定期更新の欄を消す）。プラン・環境に依らずできる', async () => {
  for (const opts of [{ tier: 'free' }, { tier: 'pro' }, { tier: 'pro_plus' }, { available: false }]) {
    const kv = memoryKv({ fx_settings_v1: settingsJson() });
    deepEqual(await makeActions({ kv, ...opts }).actions.revokeConsent(), { ok: true });
    const saved = JSON.parse(kv.data.get('fx_settings_v1'));
    equal(saved.consent, null);
    equal(saved.periodicUpdate, undefined, '2026-12-06：取り消しと、選びの無い同意（Pro の同意）は定期更新の欄を消す');
    equal(await storageOf(kv).readConsentStatus(), 'none');
  }
});

test('同意の状態の読み：present・outdated（版が違う）・none（無い・壊れている・日時が先すぎる）・unreadable。読みは4つの値を返す', async () => {
  const status = async (raw, failGet = false) => {
    const kv = memoryKv(raw === undefined ? {} : { fx_settings_v1: raw });
    kv.failGet = failGet;
    return storageOf(kv).readConsentStatus();
  };
  equal(await status(settingsJson()), 'present');
  equal(await status(undefined), 'none');
  equal(await status('{{{'), 'none');
  equal(await status(JSON.stringify({ consent: null })), 'none');
  equal(await status(JSON.stringify({ consent: { version: 2, acceptedAt: CONSENT.acceptedAt } })), 'outdated');
  equal(await status(JSON.stringify({ consent: { version: 0, acceptedAt: CONSENT.acceptedAt } })), 'outdated');
  equal(await status(JSON.stringify({ consent: { version: '1', acceptedAt: CONSENT.acceptedAt } })), 'none');
  equal(await status(JSON.stringify({ consent: { version: 1, acceptedAt: iso(NOW.getTime() + 3 * DAY) } })), 'none');
  equal(await status(settingsJson(), true), 'unreadable');
  // 画面の入力へ：outdated は old_version・unreadable は none
  const S = await import('./fx-screen-core.ts');
  deepEqual(['present', 'outdated', 'none', 'unreadable'].map(S.consentStateOf), ['present', 'old_version', 'none', 'none']);
});

test('readView：端末の状態（同意の状態・定期更新・状態・スナップショット）をまとめて返す。読めなくても投げない', async () => {
  const kv = memoryKv({ fx_settings_v1: settingsJson({ periodicUpdate: false }) });
  const { actions } = makeActions({ kv });
  const v = await actions.readView();
  equal(v.consent, 'present');
  equal(v.periodicUpdate, false);
  equal(v.state.consecutiveFailures, 0);
  equal(v.snapshot, null);
  kv.failGet = true;
  const broken = await actions.readView();
  equal(broken.consent, 'unreadable');
  equal(broken.periodicUpdate, null, '読めない時は保存してある値が無い＝null（false と分ける）');
  equal(broken.snapshot, null);
});

/* ───────────── 確認の決め ───────────── */

/** 使用中でない自動の旅行（値なし）。確認待ちの間に使用中でなくなった旅行の代役 */
async function inactiveAutoTrip(db) {
  const id = await manualTrip(db, 'USD', 'JPY', 150, false);
  await db.runAsync("UPDATE trips SET rate_mode = 'auto', manual_rate = 0, is_active = 0 WHERE id = ?", id);
  return id;
}

test('「新しい値を使う」は confirmTripAutoRate（W-10a3。W-08 の setTripAutoRate の条件つき）で書く：使用中でない旅行にも書ける。取得の経路（setActiveTripAutoRate）は同じ旅行に 0 件', async () => {
  const db = await newV8();
  const id = await inactiveAutoTrip(db);
  const kv = memoryKv({ fx_settings_v1: settingsJson() });
  const value = autoVal('USD', 'JPY', 5000);
  // 取得の経路：使用中でない旅行には書けない（0 件）
  equal(await ACC.createDbFxTripAccess(db).setTripAutoRate(id, value), false, 'setActiveTripAutoRate は 0 件');
  equal((await tripRow(db, id)).auto_rate, null);
  // 確認の経路：confirmTripAutoRate（W-08 の setTripAutoRate の条件に、アーカイブでない・今の値より新しい、を足した1文）
  const calls = [];
  const w08 = async (tid, v, now) => { calls.push([tid, v]); return A.confirmTripAutoRate(db, tid, v, now); };
  const pendingRef = { value: confirmFor(id) };
  const { actions, cleared } = makeActions({ kv, confirmTripAutoRate: w08, readTrip: (tid) => ACC.createDbFxTripAccess(db).getTrip(tid), pendingRef, parseValue: ACC.createDbFxTripAccess(db).parseValue });
  deepEqual(await actions.decideConfirm('use'), { ok: true, applied: true });
  equal(calls.length, 1);
  equal(calls[0][0], id);
  equal(calls[0][1].rate, 5000);
  const row = await tripRow(db, id);
  equal(row.auto_rate, 5000, '使用中でない旅行にも書けた');
  equal(row.is_active, 0, '使用中は変えない');
  equal(row.manual_rate, 0);
  equal(cleared.count, 1, '確認待ちを消す');
  equal(pendingRef.value, null);
});

test('false の扱い：旅行の組・方式が変わっていた（0 件）→ reason: changed・確認待ちは消える。書き込みが投げる → write_error・消える', async () => {
  const db = await newV8();
  const id = await inactiveAutoTrip(db);
  // 手動へ切り替えられた旅行
  await db.runAsync("UPDATE trips SET rate_mode = 'manual', manual_rate = 150 WHERE id = ?", id);
  const kv = memoryKv({ fx_settings_v1: settingsJson() });
  const w08 = (tid, v, now) => A.confirmTripAutoRate(db, tid, v, now);
  {
    const pendingRef = { value: confirmFor(id) };
    const { actions, cleared } = makeActions({ kv, confirmTripAutoRate: w08, readTrip: (tid) => ACC.createDbFxTripAccess(db).getTrip(tid), pendingRef });
    deepEqual(await actions.decideConfirm('use'), { ok: false, reason: 'changed' });
    equal(cleared.count, 1);
    equal(pendingRef.value, null);
    equal((await tripRow(db, id)).auto_rate, null, '書かない');
    equal((await tripRow(db, id)).manual_rate, 150);
  }
  {
    const pendingRef = { value: confirmFor(id) };
    const { actions, cleared } = makeActions({ kv, confirmTripAutoRate: async () => { throw new Error('db'); }, pendingRef });
    deepEqual(await actions.decideConfirm('use'), { ok: false, reason: 'write_error' });
    equal(cleared.count, 1);
  }
  // 画面の文：どちらも確認は閉じる。changed は失敗として見せない
  const S = await import('./fx-screen-core.ts');
  deepEqual(S.describeConfirmOutcome({ ok: false, reason: 'changed' }), { noticeKey: 'fx.confirm.changed', failure: false, closeConfirm: true, refreshStored: true });
  equal(S.describeConfirmOutcome({ ok: false, reason: 'write_error' }).failure, true);
});

test('今の値のまま・手動で入れる：書かずに確認を閉じる。確認待ちが無い時は no_pending', async () => {
  for (const decision of ['keep', 'manual']) {
    const calls = [];
    const pendingRef = { value: confirmFor(7) };
    const { actions, cleared } = makeActions({ kv: memoryKv({ fx_settings_v1: settingsJson() }), confirmTripAutoRate: async (...a) => { calls.push(a); return true; }, pendingRef });
    deepEqual(await actions.decideConfirm(decision), { ok: true, applied: false }, decision);
    equal(calls.length, 0, decision);
    equal(cleared.count, 1, decision);
  }
  const { actions, cleared } = makeActions({ kv: memoryKv(), pendingRef: { value: null } });
  deepEqual(await actions.decideConfirm('use'), { ok: false, reason: 'no_pending' });
  equal(cleared.count, 0);
});

test('「新しい値を使う」の門：無料版・Web の本番・同意なし・古い版の同意・置き場が読めない → 書かない（not_allowed）・確認待ちは消える', async () => {
  const cases = [
    ['無料版', { tier: 'free' }, settingsJson()],
    ['Web の本番', { available: false }, settingsJson()],
    ['同意なし', {}, JSON.stringify({ consent: null })],
    ['古い版の同意', {}, JSON.stringify({ consent: { version: 0, acceptedAt: CONSENT.acceptedAt } })],
  ];
  for (const [label, opts, raw] of cases) {
    const calls = [];
    const pendingRef = { value: confirmFor(1) };
    const { actions, cleared } = makeActions({ kv: memoryKv({ fx_settings_v1: raw }), ...opts, confirmTripAutoRate: async (...a) => { calls.push(a); return true; }, pendingRef });
    deepEqual(await actions.decideConfirm('use'), { ok: false, reason: 'not_allowed' }, label);
    equal(calls.length, 0, label);
    equal(cleared.count, 1, label);
  }
  const kv = memoryKv({ fx_settings_v1: settingsJson() });
  kv.failGet = true;
  const calls = [];
  const { actions } = makeActions({ kv, confirmTripAutoRate: async (...a) => { calls.push(a); return true; }, pendingRef: { value: confirmFor(1) } });
  deepEqual(await actions.decideConfirm('use'), { ok: false, reason: 'not_allowed' });
  equal(calls.length, 0);
});

test('書く前の検査：parseValue が通らない値は書かない（invalid_value）。14日を超えて古い値は書かない（unusable）', async () => {
  const kv = memoryKv({ fx_settings_v1: settingsJson() });
  {
    const calls = [];
    const { actions, cleared } = makeActions({ kv, parseValue: () => null, confirmTripAutoRate: async (...a) => { calls.push(a); return true; }, pendingRef: { value: confirmFor(1) } });
    deepEqual(await actions.decideConfirm('use'), { ok: false, reason: 'invalid_value' });
    equal(calls.length, 0);
    equal(cleared.count, 1);
  }
  {
    const calls = [];
    const old = confirmFor(1, { value: autoVal('USD', 'JPY', 5000, { fetchedAt: iso(NOW.getTime() - 20 * DAY), date: '2026-11-13' }) });
    const { actions } = makeActions({ kv, confirmTripAutoRate: async (...a) => { calls.push(a); return true; }, pendingRef: { value: old } });
    deepEqual(await actions.decideConfirm('use'), { ok: false, reason: 'unusable' });
    equal(calls.length, 0);
  }
});

test('hook は use-trips の confirmTripAutoRate を渡す（setActiveTripAutoRate を渡さない）：ソースの配線を固定する', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../../hooks/use-fx-actions.ts', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  ok(/useTrips\(\)/.test(src), 'use-trips から取る');
  ok(/const \{ confirmTripAutoRate \} = useTrips\(\)/.test(src));
  ok(!/setActiveTripAutoRate/.test(src), '取得の経路の関数を使わない');
  ok(!/fx-service|fx-storage-core|fx-source/.test(src), '通信の側を取り込まない');
  // 核は deps.trips.setTripAutoRate（取得の経路）を参照しない
  const core = readFileSync(new URL('./fx-actions-core.ts', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  ok(!/trips\.setTripAutoRate/.test(core));
});

/* ───────────── 書き込みの結果（false を「書けていない」として返す）・列・取り消しの書けなかった時（W-10a の追加） ───────────── */

test('小-14：同意と定期更新の選択は1回の書き込みで書く（2回に分けない）。書けない時は write_failed で、どちらも置き場に残らない', async () => {
  // 1回の set で同意の欄と定期更新の欄が一緒に書かれる
  const kv = memoryKv();
  let sets = 0;
  const io = { get: kv.io.get, set: async (k, v) => { sets += 1; return kv.io.set(k, v); } };
  const deps = { storage: ST.createFxStorage(io, { isKnownCurrency: CUR.isCurrencyCode, now: () => NOW }), tier: 'pro_plus', now: () => NOW, available: () => true, parseValue: (v) => v, confirmTripAutoRate: async () => true, pending: { get: () => null, clear: () => undefined } };
  deepEqual(await ACT.createFxActions(deps).saveConsent({ periodicUpdate: true }), { ok: true });
  equal(sets, 1, '設定の書き込みは1回');
  const saved = JSON.parse(kv.data.get('fx_settings_v1'));
  equal(saved.consent.version, 1);
  equal(saved.periodicUpdate, true);
  // 同意が書けない：どちらも書かれない
  const kv2 = memoryKv();
  kv2.failSet = true;
  const { actions } = makeActions({ kv: kv2 });
  deepEqual(await actions.saveConsent({ periodicUpdate: true }), { ok: false, reason: 'write_failed' });
  equal(kv2.data.get('fx_settings_v1') ?? null, null);
  // Pro は定期更新を切り替えられない：同意だけ書く（定期更新の欄は書かない）
  const kv3 = memoryKv();
  const pro = makeActions({ kv: kv3, tier: 'pro' });
  deepEqual(await pro.actions.saveConsent({ periodicUpdate: true }), { ok: true });
  equal('periodicUpdate' in JSON.parse(kv3.data.get('fx_settings_v1')), false, 'Pro は定期更新の欄を書かない');
});

test('取り消しを置き場が読めない時に頼んでも、false（write_failed）を返し、このアプリが動いている間は同意なしになる（置き場の同意は書き換えない）', async () => {
  const kv = memoryKv({ fx_settings_v1: settingsJson() });
  const { actions } = makeActions({ kv });
  kv.failGet = true;
  deepEqual(await actions.revokeConsent(), { ok: false, reason: 'write_failed' });
  kv.failGet = false;
  equal(JSON.parse(kv.data.get('fx_settings_v1')).consent.version, 1, '置き場には取り消しは書かれていない');
  equal((await actions.readView()).consent, 'none', 'アプリが動いている間は同意なし');
});

test('設定の書き込みを待たずに続けて呼んでも（取り消し・定期更新・同意）、順に待った時と同じ置き場になる（hook の入口の呼び方に依らない）', async () => {
  const mk = () => memoryKv({ fx_settings_v1: settingsJson() });
  const seq = mk();
  const a = makeActions({ kv: seq }).actions;
  await a.revokeConsent();
  await a.setPeriodicUpdate(false);
  await a.saveConsent({ periodicUpdate: true });
  const par = mk();
  const b = makeActions({ kv: par }).actions;
  const all = await Promise.all([b.revokeConsent(), b.setPeriodicUpdate(false), b.saveConsent({ periodicUpdate: true })]);
  deepEqual(all, [{ ok: true }, { ok: true }, { ok: true }]);
  deepEqual(JSON.parse(par.data.get('fx_settings_v1')), JSON.parse(seq.data.get('fx_settings_v1')));
});

test('取り消しで periodicUpdate は消える（readView は null を返す。同意の画面は保存してある値を初めの選びにしない）（2026-12-06：取り消しと、選びの無い同意（Pro の同意）は定期更新の欄を消す）', async () => {
  const kv = memoryKv({ fx_settings_v1: settingsJson({ periodicUpdate: true }) });
  const { actions } = makeActions({ kv });
  deepEqual(await actions.revokeConsent(), { ok: true });
  const v = await actions.readView();
  equal(v.consent, 'none');
  equal(v.periodicUpdate, null, '2026-12-06：取り消しと、選びの無い同意（Pro の同意）は定期更新の欄を消す');
});
