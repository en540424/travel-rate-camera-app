/**
 * W-10a2 新中-E・小-11・小-7：確認の決め（`decideConfirm('use')`）は、書く直前に旅行を読み直す。
 *
 * - アーカイブ済み・削除済み・手動へ切り替え済み・L か H が変わった・確認待ちの値より新しい値が既に入っている旅行へは書かない（`changed`・確認待ちは消える）
 * - 使用中でない（アーカイブしていない）旅行へは、今までどおり書ける
 * - 二重に押した 2 回目は書かない（`no_pending`）
 * - 読み直しが投げたら `write_error`。`write_error`・`changed` の結果は「保存済みの値で組み直す」（`refreshStored`）
 * - `readView().periodicUpdate`：設定が無い時は null（false と分ける）
 * d7bed2a では、アーカイブ済みの旅行へ書けてしまった（レビューの s2-body.mjs 場面 C）
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';

import { A, ACC, CUR, NOW, ST, autoVal, iso, memoryKv, newV8, settingsJson, tripRow, HOUR, manualTrip, autoTrip } from './fx-w09-kit.test.mjs';

const ACT = await import('./fx-actions-core.ts');
const S = await import('./fx-screen-core.ts');

const VALUE = autoVal('USD', 'JPY', 5000); // 目安から外れる値（確認待ち）
const pendingFor = (tripId, value = VALUE) => ({ kind: 'confirm', tripId, value, previousRate: null, reason: 'implausible', guideRate: 150 });

function setup(db, { pending, kvRaw = settingsJson(), setCalls = [], readTrip, extra = {} } = {}) {
  const kv = memoryKv({ fx_settings_v1: kvRaw });
  const access = ACC.createDbFxTripAccess(db);
  const ref = { value: pending };
  const cleared = { count: 0 };
  const actions = ACT.createFxActions({
    storage: ST.createFxStorage(kv.io, { isKnownCurrency: CUR.isCurrencyCode, now: () => NOW }),
    tier: 'pro_plus',
    now: () => NOW,
    available: () => true,
    parseValue: access.parseValue,
    readTrip: readTrip ?? ((id) => access.getTrip(id)),
    confirmTripAutoRate: async (id, v, now) => { setCalls.push([id, v]); return A.confirmTripAutoRate(db, id, v, now); },
    pending: { get: () => ref.value, clear: () => { cleared.count += 1; ref.value = null; } },
    ...extra,
  });
  return { actions, ref, cleared, setCalls, kv };
}

/** 値なしの自動の旅行 */
async function valuelessAuto(db, active = true) {
  const id = await manualTrip(db, 'USD', 'JPY', 150, active);
  await db.runAsync("UPDATE trips SET rate_mode = 'auto', manual_rate = 0, is_active = ? WHERE id = ?", active ? 1 : 0, id);
  return id;
}

test('新中-E 再現：アーカイブ済みの旅行へは「新しい値を使う」で書かない（changed）。確認待ちは消える。旅行の行は変わらない', async () => {
  const db = await newV8();
  const id = await valuelessAuto(db);
  await db.runAsync("UPDATE trips SET archived_at = datetime('now'), is_active = 0 WHERE id = ?", id);
  const before = await tripRow(db, id);
  const t = setup(db, { pending: pendingFor(id) });
  deepEqual(await t.actions.decideConfirm('use'), { ok: false, reason: 'changed' });
  equal(t.setCalls.length, 0, '書き込みの入口を呼ばない');
  equal(t.cleared.count, 1);
  equal(t.ref.value, null);
  deepEqual(await tripRow(db, id), before, '旅行の行は 1 列も変わらない');
});

test('削除済み（読み直しで null）の旅行へは書かない（changed）', async () => {
  const db = await newV8();
  const id = await valuelessAuto(db);
  await db.runAsync('DELETE FROM trips WHERE id = ?', id);
  const t = setup(db, { pending: pendingFor(id) });
  deepEqual(await t.actions.decideConfirm('use'), { ok: false, reason: 'changed' });
  equal(t.setCalls.length, 0);
  equal(t.cleared.count, 1);
});

test('手動へ切り替え済みの旅行へは書かない（changed）。手動の値は変わらない', async () => {
  const db = await newV8();
  const id = await manualTrip(db, 'USD', 'JPY', 150, true);
  const t = setup(db, { pending: pendingFor(id) });
  deepEqual(await t.actions.decideConfirm('use'), { ok: false, reason: 'changed' });
  equal(t.setCalls.length, 0);
  equal((await tripRow(db, id)).manual_rate, 150);
});

test('L か H が変わった旅行へは書かない（changed）。L だけ・H だけの変更のどちらも', async () => {
  for (const [col, val] of [['base_currency', 'EUR'], ['target_currency', 'KRW']]) {
    const db = await newV8();
    const id = await valuelessAuto(db);
    await db.runAsync(`UPDATE trips SET ${col} = ? WHERE id = ?`, val, id);
    const t = setup(db, { pending: pendingFor(id) });
    deepEqual(await t.actions.decideConfirm('use'), { ok: false, reason: 'changed' }, col);
    equal(t.setCalls.length, 0, col);
    equal((await tripRow(db, id)).auto_rate, null, col);
  }
});

test('小-11：確認待ちの値より新しい値が既に入っている旅行へは書かない（changed）。同じ取得日時は書かない（小-17）・古い値の旅行へは書ける', async () => {
  const db = await newV8();
  const newer = await autoTrip(db, 'USD', 'JPY', autoVal('USD', 'JPY', 150, { fetchedAt: iso(NOW.getTime() - 5 * 60_000) }));
  // 確認待ちの値の取得日時は 11:55（FETCHED）。旅行の値は 11:55:00 より新しい 11:56
  await db.runAsync('UPDATE trips SET auto_rate_fetched_at = ? WHERE id = ?', iso(NOW.getTime() - 4 * 60_000), newer);
  let t = setup(db, { pending: pendingFor(newer) });
  deepEqual(await t.actions.decideConfirm('use'), { ok: false, reason: 'changed' });
  equal(t.setCalls.length, 0);
  equal((await tripRow(db, newer)).auto_rate, 150, '新しい値のまま');

  // 同じ取得日時は書かない（W-10a3・小-17：取得の反映の `isNewerForTrip` と同じ規則。「同じ・古いは書かない」）
  await db.runAsync('UPDATE trips SET auto_rate_fetched_at = ? WHERE id = ?', VALUE.fetchedAt, newer);
  t = setup(db, { pending: pendingFor(newer) });
  deepEqual(await t.actions.decideConfirm('use'), { ok: false, reason: 'changed' });
  equal((await tripRow(db, newer)).auto_rate, 150, '同じ取得日時の値のまま');

  // 古い値は上書きできる
  const older = await autoTrip(db, 'USD', 'JPY', autoVal('USD', 'JPY', 140, { fetchedAt: iso(NOW.getTime() - 40 * HOUR), date: '2026-12-02' }));
  t = setup(db, { pending: pendingFor(older) });
  deepEqual(await t.actions.decideConfirm('use'), { ok: true, applied: true });
  equal((await tripRow(db, older)).auto_rate, 5000);
});

test('使用中でない（アーカイブしていない）自動の旅行へは、今までどおり書ける。使用中は変えない', async () => {
  const db = await newV8();
  const id = await valuelessAuto(db, false);
  const t = setup(db, { pending: pendingFor(id) });
  deepEqual(await t.actions.decideConfirm('use'), { ok: true, applied: true });
  const row = await tripRow(db, id);
  equal(row.auto_rate, 5000);
  equal(row.is_active, 0);
  equal(row.archived_at, null);
});

test('二重に押した 2 回目は書かない：同時に 2 回呼ぶと、書くのは 1 回・もう 1 回は no_pending', async () => {
  const db = await newV8();
  const id = await valuelessAuto(db);
  const access = ACC.createDbFxTripAccess(db);
  let release;
  const gate = new Promise((r) => { release = r; });
  const t = setup(db, { pending: pendingFor(id), readTrip: async (tid) => { await gate; return access.getTrip(tid); } });
  const first = t.actions.decideConfirm('use');
  const second = t.actions.decideConfirm('use');
  release();
  const results = await Promise.all([first, second]);
  deepEqual(results[0], { ok: true, applied: true });
  deepEqual(results[1], { ok: false, reason: 'no_pending' });
  equal(t.setCalls.length, 1);
  // 続けて押した（1 回目が終わった後の）2 回目も書かない
  deepEqual(await t.actions.decideConfirm('use'), { ok: false, reason: 'no_pending' });
  equal(t.setCalls.length, 1);
});

test('読み直しが投げる → write_error（書かない・確認待ちは消える）', async () => {
  const db = await newV8();
  const id = await valuelessAuto(db);
  const t = setup(db, { pending: pendingFor(id), readTrip: async () => { throw new Error('db'); } });
  deepEqual(await t.actions.decideConfirm('use'), { ok: false, reason: 'write_error' });
  equal(t.setCalls.length, 0);
  equal(t.cleared.count, 1);
});

test('読み直しは、書く入口の直前（門・値の検査の後）に 1 回。「今の値のまま」「手動で入れる」は読み直さない', async () => {
  const db = await newV8();
  const id = await valuelessAuto(db);
  const reads = [];
  const access = ACC.createDbFxTripAccess(db);
  for (const decision of ['keep', 'manual']) {
    const t = setup(db, { pending: pendingFor(id), readTrip: async (tid) => { reads.push(tid); return access.getTrip(tid); } });
    deepEqual(await t.actions.decideConfirm(decision), { ok: true, applied: false });
  }
  equal(reads.length, 0);
  const t = setup(db, { pending: pendingFor(id), readTrip: async (tid) => { reads.push(tid); return access.getTrip(tid); } });
  deepEqual(await t.actions.decideConfirm('use'), { ok: true, applied: true });
  deepEqual(reads, [id]);
  // 門で止まる時（無料版）は読み直さない
  reads.length = 0;
  const t2 = setup(db, { pending: pendingFor(id), readTrip: async (tid) => { reads.push(tid); return access.getTrip(tid); }, extra: { tier: 'free' } });
  deepEqual(await t2.actions.decideConfirm('use'), { ok: false, reason: 'not_allowed' });
  equal(reads.length, 0);
});

test('結果の文：write_error・changed は「保存済みの値で組み直す」（refreshStored）。ほかは false', () => {
  const view = (o) => S.describeConfirmOutcome(o);
  equal(view({ ok: false, reason: 'write_error' }).refreshStored, true);
  equal(view({ ok: false, reason: 'changed' }).refreshStored, true);
  for (const o of [{ ok: true, applied: true }, { ok: true, applied: false }, { ok: false, reason: 'no_pending' }, { ok: false, reason: 'not_allowed' }, { ok: false, reason: 'unusable' }, { ok: false, reason: 'invalid_value' }]) {
    equal(view(o).refreshStored, false, JSON.stringify(o));
  }
});

test('describeConfirm：確認待ちの旅行が今の使用中の旅行と違う時は shown = false（同じ時だけ true・使用中が無い時も false）', () => {
  const pending = { ...pendingFor(7), value: VALUE };
  const ctx = (activeTripId) => ({ plan: 'pro', consent: 'present', device: 'native', now: NOW, activeTripId });
  equal(S.describeConfirm(pending, ctx(7)).shown, true);
  equal(S.describeConfirm(pending, ctx(8)).shown, false);
  equal(S.describeConfirm(pending, ctx(null)).shown, false);
  // 見せない時も値の形は同じ（キーは表にある）
  ok(S.FX_KEY_LIST.includes(S.describeConfirm(pending, ctx(8)).sentenceKey));
});

test('小-7：readView().periodicUpdate は、設定が無い時 null・保存した値があればその値（true・false）。同意の画面の選びは、保存してある値に依らず Pro+ だけが出す（2026-12-06：Pro+ の同意は常に明示の選び（H-X42 §3 の同意の管理）：既定の on は無い）', async () => {
  const db = await newV8();
  const view = async (raw) => {
    const kv = raw === undefined ? memoryKv() : memoryKv({ fx_settings_v1: raw });
    return setup(db, { pending: null, kvRaw: raw }).actions.readView().then((v) => ({ v, kv }));
  };
  // setup は kvRaw を常に入れるので、設定が無い場合は専用に作る
  const bare = ACT.createFxActions({
    storage: ST.createFxStorage(memoryKv().io, { isKnownCurrency: CUR.isCurrencyCode, now: () => NOW }),
    tier: 'pro_plus', now: () => NOW, available: () => true, parseValue: () => null, readTrip: async () => null, confirmTripAutoRate: async () => true,
    pending: { get: () => null, clear: () => {} },
  });
  equal((await bare.readView()).periodicUpdate, null);
  equal((await view(JSON.stringify({ consent: null }))).v.periodicUpdate, null, '欄が無い');
  equal((await view(settingsJson({ periodicUpdate: true }))).v.periodicUpdate, true);
  equal((await view(settingsJson({ periodicUpdate: false }))).v.periodicUpdate, false);
  // 2026-12-06：Pro+ の同意は常に明示の選び（H-X42 §3 の同意の管理）：保存した値（null・true・false）は、同意の画面の初めの選びに使わない。Pro+ は選びを出し、既定の on を持たない
  const prompt = (current) => S.describeConsentPrompt('pro_plus', 'none', 'native', current).periodicChoice;
  for (const current of [null, true, false]) deepEqual(prompt(current), { shown: true }, String(current));
  equal(S.describeConsentPrompt('pro', 'none', 'native', null).periodicChoice.shown, false, 'Pro は定期更新を選べない');
});

test('revokeConsent・saveConsent・setPeriodicUpdate は、書き込みが返らない置き場でも必ず返る（失敗の結果）', async () => {
  const hang = { get: async () => settingsJson(), set: () => new Promise(() => {}) };
  const actions = ACT.createFxActions({
    storage: ST.createFxStorage(hang, { isKnownCurrency: CUR.isCurrencyCode, now: () => NOW, writeTimeoutMs: 30 }),
    tier: 'pro_plus', now: () => NOW, available: () => true, parseValue: () => null, readTrip: async () => null, confirmTripAutoRate: async () => true,
    pending: { get: () => null, clear: () => {} },
  });
  const guard = (p) => Promise.race([p, new Promise((r) => setTimeout(() => r('まだ'), 3000))]);
  deepEqual(await guard(actions.revokeConsent()), { ok: false, reason: 'write_failed' });
  deepEqual(await guard(actions.saveConsent()), { ok: false, reason: 'write_failed' });
  deepEqual(await guard(actions.setPeriodicUpdate(false)), { ok: false, reason: 'write_failed' });
  // 取り消しが書けなかった間も、読みは同意なし（印）
  equal((await actions.readView()).consent, 'none');
});

test('s5 の連続：返らない書き込みの後の取り消しが、アクションの入口でも true を返し、置き場の同意が消える', async () => {
  const data = new Map([['fx_settings_v1', settingsJson()]]);
  let n = 0;
  const io = { get: async (k) => data.get(k) ?? null, set: (k, v) => { n += 1; if (n === 1) return new Promise(() => {}); data.set(k, v); return Promise.resolve(); } };
  const actions = ACT.createFxActions({
    storage: ST.createFxStorage(io, { isKnownCurrency: CUR.isCurrencyCode, now: () => NOW, writeTimeoutMs: 30 }),
    tier: 'pro_plus', now: () => NOW, available: () => true, parseValue: () => null, readTrip: async () => null, confirmTripAutoRate: async () => true,
    pending: { get: () => null, clear: () => {} },
  });
  const guard = (p) => Promise.race([p, new Promise((r) => setTimeout(() => r('まだ'), 3000))]);
  const first = actions.setPeriodicUpdate(false);
  const revoke = actions.revokeConsent();
  deepEqual(await guard(first), { ok: false, reason: 'write_failed' });
  deepEqual(await guard(revoke), { ok: true });
  equal(JSON.parse(data.get('fx_settings_v1')).consent, null);
});

test('A13：同意の状態を読む呼び出しが投げる置き場でも、「新しい値を使う」は書かない（not_allowed）。置き場の読みが投げるのは想定外でも、読めない側（書かない）に倒す', async () => {
  const db = await newV8();
  const id = await valuelessAuto(db);
  const access = ACC.createDbFxTripAccess(db);
  const calls = [];
  const throwing = {
    readConsentStatus: async () => { throw new Error('読めない'); },
    readPeriodicUpdate: async () => { throw new Error('読めない'); },
    readState: async () => ({}),
    readSnapshot: async () => null,
    writeConsent: async () => true,
    writePeriodicUpdate: async () => true,
  };
  const ref = { value: pendingFor(id) };
  const actions = ACT.createFxActions({
    storage: throwing, tier: 'pro_plus', now: () => NOW, available: () => true, parseValue: access.parseValue, readTrip: (tid) => access.getTrip(tid),
    confirmTripAutoRate: async (...a) => { calls.push(a); return true; }, pending: { get: () => ref.value, clear: () => { ref.value = null; } },
  });
  deepEqual(await actions.decideConfirm('use'), { ok: false, reason: 'not_allowed' });
  equal(calls.length, 0);
  equal(ref.value, null);
  // 読みの 3 つ目（readView）も投げない
  const v = await actions.readView();
  equal(v.consent, 'unreadable');
  equal(v.periodicUpdate, null, '読みが投げても null（false にしない）');
});

test('C15：同意の画面は無料版に出さない（show = false・hiddenReason free）。同意なし・古い版の同意でも。Web の本番も出さない。Pro 以上の同意なしは出す', () => {
  for (const consent of ['none', 'old_version', 'present']) {
    const p = S.describeConsentPrompt('free', consent, 'native');
    deepEqual([p.show, p.hiddenReason, p.keys.length], [false, 'free', 0], consent);
  }
  const web = S.describeConsentPrompt('pro', 'none', 'web_production');
  deepEqual([web.show, web.hiddenReason], [false, 'web_production']);
  const pro = S.describeConsentPrompt('pro', 'none', 'native');
  deepEqual([pro.show, pro.hiddenReason], [true, null]);
  equal(S.describeConsentPrompt('pro', 'old_version', 'native').reconsent, true);
  equal(S.describeConsentPrompt('pro', 'present', 'native').hiddenReason, 'already');
});

test('読み直しの後・書く前に旅行が変わった（読み直しでは書ける旅行・書く入口が 0 件＝false）：changed（成功にしない）・確認待ちは消える', async () => {
  const db = await newV8();
  const id = await valuelessAuto(db);
  const t = setup(db, { pending: pendingFor(id), extra: { confirmTripAutoRate: async (tid, v) => { t.setCalls.push([tid, v]); return false; } } });
  deepEqual(await t.actions.decideConfirm('use'), { ok: false, reason: 'changed' });
  equal(t.setCalls.length, 1, '書く入口は呼んだ（読み直しは通った）');
  equal(t.cleared.count, 1);
  equal((await tripRow(db, id)).auto_rate, null);
});
