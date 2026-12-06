/**
 * W-10a3（W-10a2 の確認の検品「重大 0・中 1・小 11」の直し）：画面の操作・置き場・旅行の書き込みの試験
 *
 * - 中-F（L①〜L③）：置き場が「出した順」でない順で書き込みを終えても、**最後の操作が取り消しなら、同意ありの読み・通信・旅行への書き込みが無い**
 *   （本物の `createFxActions`・本物のサービス・本物の DB・偽の fetch・打ち切り 40ms。検品者の s9.mjs の L①〜L③ をそのまま写した）
 * - 小-14（L④）：打ち切った `saveConsent({ periodicUpdate: true })` が後から届いても、定期更新の選択が同意と一緒に書かれている（1回の書き込み）
 * - 小-16：印が効いている間（取り消しが書けていない間）、定期更新の値は null・取り消しが書けた後も null（2026-12-06：取り消しは定期更新の欄も消す）。`describeWriteOutcome('revoke', 失敗)` は `none_until_restart`
 * - 小-17：確認の「使う」の新しさは、取得の反映（`planTripAutoApply`）と同じ関数（`isNewerForTrip`）。往復（確認 → `changed` → 組み直し → また確認）が起きない
 * - 小-18：確認の「使う」の書き込み `confirmTripAutoRate` は、アーカイブでない・自動のまま・L と H が同じ・取得日時が新しい、を1文の WHERE に持つ。
 *   読み直しと書くの間に旅行が変わっても書かない（`changed`）。Web の旅行の配列にも同じ条件
 * - 小-22：取得日時が今より先でも、許容（`FX_DISPLAY.futureNoticeToleranceMs`・候補）の内は「先」の文を出さない
 *
 * `d26b185` では、L①〜L④・小-16・17・18・22 のそれぞれが落ちる（`confirmTripAutoRate` が無い・同意が残る・選択が書かれない・往復する）
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';

import { A, ACC, CUR, HOUR, NOW, SVC, ST, autoTrip, autoVal, fakeFetch, iso, makeDeps, memoryKv, newV8, settingsJson, tripRow } from './fx-w09-kit.test.mjs';

const ACT = await import('./fx-actions-core.ts');
const APPLY = await import('./fx-apply-core.ts');
const S = await import('./fx-screen-core.ts');
const CFG = await import('../../config/fx.ts');
const RC = await import('./trip-rate-core.ts');

const SET = 'fx_settings_v1';
const TIMEOUT = 40;
const MIN = 60_000;
const T = NOW.getTime();
const tick = () => new Promise((r) => setImmediate(r));

/** 設定のキーだけ、読み（`holdGet`）と書き（`holdSet`）を試験が進める置き場。ほかのキーはすぐ返る */
function slowIo(kv) {
  const c = { sets: [], gets: [], holdSet: true, holdGet: false };
  c.io = {
    get: (k) => (k === SET && c.holdGet ? new Promise((res) => c.gets.push({ go: () => res(kv.data.has(k) ? kv.data.get(k) : null) })) : kv.io.get(k)),
    set: (k, v) => (k === SET && c.holdSet ? new Promise((res) => c.sets.push({ v, landed: false, land: () => { kv.data.set(k, v); res(); }, landOnly: () => { kv.data.set(k, v); } })) : kv.io.set(k, v)),
  };
  /** held の書き込みを、出た順に全部届ける（書き直しが続けて出ても、出なくなるまで） */
  c.settle = async () => {
    for (let round = 0; round < 20; round++) {
      const pending = c.sets.filter((s) => !s.landed);
      if (pending.length === 0) return;
      for (const s of pending) { s.landed = true; s.land(); await tick(); }
      await tick();
    }
  };
  return c;
}

async function world(kvInit) {
  const kv = memoryKv(kvInit);
  const c = slowIo(kv);
  const st = ST.createFxStorage(c.io, { isKnownCurrency: CUR.isCurrencyCode, now: () => NOW, writeTimeoutMs: TIMEOUT });
  const db = await newV8();
  const id = await autoTrip(db, 'USD', 'JPY', autoVal('USD', 'JPY', 150));
  const fetch = fakeFetch();
  const deps = { ...makeDeps({ db, kv, fetch }), storage: st };
  const access = ACC.createDbFxTripAccess(db);
  const act = ACT.createFxActions({
    storage: st,
    tier: 'pro_plus',
    now: () => NOW,
    available: () => true,
    parseValue: access.parseValue,
    readTrip: (tid) => access.getTrip(tid),
    confirmTripAutoRate: (tid, v, now) => A.confirmTripAutoRate(db, tid, v, now),
    pending: { get: () => null, clear: () => {} },
  });
  const manual = () => SVC.runFxRefresh(deps, { trigger: 'manual', tier: 'pro_plus' });
  return { kv, c, st, db, id, fetch, deps, act, manual };
}
const o = (x) => (x.ok ? 'ok' : x.reason);
const stored = (kv) => JSON.parse(kv.data.get(SET));

test('中-F L①：取り消し ×2（どちらも write_failed）→ 定期更新を off → 遅れた書き込みが「2 番目 → 1 番目 → 定期更新」の順に届く → 書き直しの後も、同意なし・手動の再取得は skipped（consent）・fetch 0', async () => {
  const w = await world({ [SET]: settingsJson() });
  deepEqual(await w.act.revokeConsent(), { ok: false, reason: 'write_failed' });
  deepEqual(await w.act.revokeConsent(), { ok: false, reason: 'write_failed' });
  const m0 = await w.manual();
  equal(m0.status, 'skipped');
  equal(m0.reason, 'consent');
  equal(w.fetch.calls.length, 0);
  const p = w.act.setPeriodicUpdate(false);
  await tick();
  w.c.sets[1].landed = true; w.c.sets[1].land(); await tick(); // 2 番目の取り消し
  w.c.sets[0].landed = true; w.c.sets[0].land(); await tick(); // 1 番目の取り消し
  w.c.sets[2].landed = true; w.c.sets[2].land(); // 定期更新（読んだ中身に同意が在っても、同意なしで書く）
  const pr = await p;
  await tick();
  equal((await w.act.readView()).consent, 'none', '書き直しの前');
  await w.c.settle();
  equal((await w.act.readView()).consent, 'none', '書き直しの後');
  const m1 = await w.manual();
  equal(m1.status, 'skipped', `手動の再取得：${m1.status}`);
  equal(m1.reason, 'consent');
  equal(w.fetch.calls.length, 0, '通信しない');
  equal(stored(w.kv).consent, null, '置き場の同意も null');
  equal(o(pr), 'ok');
  equal(stored(w.kv).periodicUpdate, false, '定期更新の切り替えは書けている');
});

test('中-F L②：同意が write_failed（読みが返らない）→ 取り消しが ok → 遅れた同意が届く → その間に定期更新の切り替え：最後は同意なし・fetch 0', async () => {
  const w = await world({});
  w.c.holdGet = true;
  w.c.holdSet = false;
  const s1 = await w.act.saveConsent();
  equal(o(s1), 'write_failed');
  w.c.holdGet = false;
  const r1 = await w.act.revokeConsent();
  equal(o(r1), 'ok');
  equal((await w.act.readView()).consent, 'none');
  w.c.holdSet = true;
  w.c.gets[0].go();
  await tick();
  w.c.holdGet = true;
  const p = w.act.setPeriodicUpdate(false);
  await tick();
  w.c.holdGet = false;
  if (w.c.sets[0]) { w.c.sets[0].landed = true; w.c.sets[0].land(); }
  await tick();
  equal((await w.act.readView()).consent, 'none', '遅れた同意が届いた後');
  if (w.c.gets[1]) w.c.gets[1].go();
  await tick();
  await w.c.settle();
  await p;
  await tick();
  await w.c.settle();
  equal((await w.act.readView()).consent, 'none', '定期更新の切り替えの後');
  const m = await w.manual();
  equal(m.status, 'skipped');
  equal(w.fetch.calls.length, 0, '通信しない');
  const raw = w.kv.data.get(SET);
  equal(raw === undefined ? null : stored(w.kv).consent, null, '置き場の同意も null');
});

test('小-13 L③：出した順に終わる置き場でも、取り消し（write_failed）→ 定期更新の切り替え → 届く → 再起動の後も同意なし（古い中身から同意を拾って書かない）', async () => {
  const w = await world({ [SET]: settingsJson() });
  deepEqual(await w.act.revokeConsent(), { ok: false, reason: 'write_failed' });
  const p = w.act.setPeriodicUpdate(false);
  await tick();
  w.c.sets[0].landed = true; w.c.sets[0].land(); await tick(); // 取り消しの書き込み（遅れて届く）
  w.c.sets[1].landed = true; w.c.sets[1].land(); await p; await tick(); // 定期更新（同意を入れない）
  await w.c.settle();
  equal((await w.act.readView()).consent, 'none');
  const m = await w.manual();
  equal(m.status, 'skipped');
  equal(w.fetch.calls.length, 0);
  // 再起動：同じ置き場から、新しい storage
  const st2 = ST.createFxStorage(w.kv.io, { isKnownCurrency: CUR.isCurrencyCode, now: () => NOW });
  equal(await st2.readConsentStatus(), 'none', '再起動の後も同意なし');
  equal(stored(w.kv).consent, null);
  equal(stored(w.kv).periodicUpdate, false);
});

test('小-14 L④：打ち切った saveConsent({ periodicUpdate: true }) が後から届いても、同意と定期更新の選択は1回の書き込みで揃って書かれている', async () => {
  const w = await world({});
  const s1 = await w.act.saveConsent({ periodicUpdate: true });
  equal(o(s1), 'write_failed', '5 秒で「保存できませんでした」');
  equal(w.c.sets.length, 1, '設定の書き込みは1回だけ');
  w.c.sets[0].landed = true; w.c.sets[0].land(); // 遅れて届く
  await tick();
  const view = await w.act.readView();
  equal(view.consent, 'present');
  equal(view.periodicUpdate, true, '定期更新の選択も一緒に書かれた');
  const saved = stored(w.kv);
  equal(saved.consent.version, 1);
  equal(saved.periodicUpdate, true);
});

test('小-16：印が効いている間（取り消しが書けていない間）は、readView の定期更新は null（同意なしの間は選択を見せない）。取り消しが書けた後も null（2026-12-06：取り消しは定期更新の欄も消す）', async () => {
  const w = await world({ [SET]: settingsJson({ periodicUpdate: true }) });
  equal((await w.act.readView()).periodicUpdate, true, '同意あり：置き場の値');
  const r = await w.act.revokeConsent();
  deepEqual(r, { ok: false, reason: 'write_failed' });
  const v = await w.act.readView();
  equal(v.consent, 'none', '印：実際の読みは同意なし');
  equal(v.periodicUpdate, null, '印が効いている間は null');
  deepEqual(S.describeWriteOutcome('revoke', r), { noticeKey: S.FX_KEYS.consentRevokeFailed, failure: true, consentAfter: 'none_until_restart' }, '画面の文は none_until_restart');
  // 取り消しが書けた（置き場が書ける）：同意なし・定期更新は置き場の値
  const w2 = await world({ [SET]: settingsJson({ periodicUpdate: true }) });
  w2.c.holdSet = false;
  deepEqual(await w2.act.revokeConsent(), { ok: true });
  const v2 = await w2.act.readView();
  equal(v2.consent, 'none');
  equal(v2.periodicUpdate, null, '取り消しが書けた後も null（2026-12-06：取り消しは定期更新の欄も消す。同意し直す画面は明示の選び）');
  deepEqual(S.describeWriteOutcome('revoke', { ok: true }), { noticeKey: null, failure: false, consentAfter: 'none' });
});

test('書き直しの間の印（holds）：同意が write_failed → 定期更新が書けた → 遅れた同意が届く → 書き直しが終わるまで、読みは同意なし。書き直しの後も同意なし（置き場の同意は消える）', async () => {
  const w = await world({});
  const s1 = await w.act.saveConsent(); // 返らない（held）→ 打ち切り
  equal(o(s1), 'write_failed');
  w.c.holdSet = false;
  deepEqual(await w.act.setPeriodicUpdate(false), { ok: true }); // 設定は「同意なし・定期更新 off」になる（確かめた中身）
  w.c.holdSet = true; // 書き直しの書き込みは届かせない
  w.c.sets[0].landed = true; w.c.sets[0].land(); // 遅れた同意が届く（置き場に同意が入る）
  await tick(); await tick(); await tick();
  ok(stored(w.kv).consent !== null, '遅れた同意が置き場に入っている（書き直しはまだ届いていない）');
  equal((await w.act.readView()).consent, 'none', '書き直しが終わるまで、読みは同意なし（印を保つ）');
  equal(await w.st.readSettings(), null, '設定も同意なし');
  await w.c.settle(); // 書き直しが届く
  equal(stored(w.kv).consent ?? null, null, '書き直しの後、置き場の同意は無い');
  equal((await w.act.readView()).consent, 'none');
});

test('打ち切った同意が「届いたが返らない」：新しく書けた中身（同意なし）より古い書き込みが返っていない間は、読みは同意なし（置き場に同意が在っても）', async () => {
  const w = await world({});
  equal(o(await w.act.saveConsent()), 'write_failed'); // 返らない（held）→ 打ち切り。置き場にはまだ入っていない
  w.c.holdSet = false;
  deepEqual(await w.act.setPeriodicUpdate(false), { ok: true }); // 同意なしの設定が書けた
  w.c.sets[0].landed = true; w.c.sets[0].landOnly(); // 古い同意が届く。ただし返らない（レーンは知らない）
  await tick(); await tick();
  ok(stored(w.kv).consent !== null, '置き場には同意が在る');
  equal(await w.st.readConsentStatus(), 'none', '返っていない古い書き込みがある間は、同意なしとして扱う');
  equal(await w.st.readSettings(), null, '設定も同意なし');
  equal((await w.act.readView()).consent, 'none');
});

test('取り消しの書き込みが返らない → 定期更新が書けた → 取り消しが後から届く → 書き直しが書けたら、取り消しは書けたとして扱う（読みは同意だけ外した設定。null ではない）', async () => {
  const w = await world({ [SET]: settingsJson({ periodicUpdate: true }) });
  deepEqual(await w.act.revokeConsent(), { ok: false, reason: 'write_failed' }); // 返らない（held）→ 打ち切り
  equal(await w.st.readSettings(), null, '取り消しが書けていない間は、設定を返さない');
  w.c.holdSet = false;
  deepEqual(await w.act.setPeriodicUpdate(false), { ok: true });
  w.c.sets[0].landed = true; w.c.sets[0].land(); // 遅れた取り消しが届く（確かめた中身より古い）→ 書き直す
  for (let i = 0; i < 6; i++) await tick();
  const settings = await w.st.readSettings();
  ok(settings !== null, '書き直しが書けた後は、設定を返す（取り消しは書けている）');
  equal(settings.consent, null, '同意だけ外す');
  equal(settings.periodicUpdate, false, '定期更新は置き場の値');
  equal(await w.st.readConsentStatus(), 'none');
});

/* ───────────── 小-25・小-27：書き直しの後始末（W-10a3 の検品） ───────────── */

test('小-25：取り消しが打ち切り → 定期更新 → 同意が true → 遅れた取り消しが届く → 書き直しが打ち切り：同意は消えない（最後の操作が同意で、書けたと確かめてある）', async () => {
  const w = await world({ [SET]: settingsJson() });
  deepEqual(await w.act.revokeConsent(), { ok: false, reason: 'write_failed' }); // 返らない（held）→ 打ち切り
  w.c.holdSet = false;
  deepEqual(await w.act.setPeriodicUpdate(false), { ok: true });
  w.c.holdSet = true;
  const saving = w.act.saveConsent(); // 返らない（held）
  await tick(); await tick();
  w.c.sets[0].landed = true; w.c.sets[0].land(); // 遅れた取り消しが届く → 書き直しが列に並ぶ
  await tick(); await tick();
  w.c.sets[1].landed = true; w.c.sets[1].land(); // 同意が届いて返る（書けたと確かめる。held の書き込みは、取り消し・同意・書き直しの順に 0・1・2）
  deepEqual(await saving, { ok: true });
  for (let i = 0; i < 6; i++) await tick();
  await new Promise((r) => setTimeout(r, TIMEOUT * 2)); // 書き直しは届かず打ち切り
  equal(await w.st.readConsentStatus(), 'present', '同意が書けたと確かめてあるので、書き直しが打ち切りでも同意は消えない');
  equal((await w.act.readView()).consent, 'present');
});

test('小-27：置き場の書き込みが打ち切りより遅くても、取り消し 1 回の後の書き込みの数は有限で止まる（同じ中身の書き直しが出続けない）', async () => {
  const kv = memoryKv({ [SET]: settingsJson() });
  let sets = 0;
  const io = {
    get: (k) => kv.io.get(k),
    set: (k, v) => new Promise((res) => { sets += 1; setTimeout(() => { kv.data.set(k, v); res(); }, TIMEOUT * 1.5); }),
  };
  const st = ST.createFxStorage(io, { isKnownCurrency: CUR.isCurrencyCode, now: () => NOW, writeTimeoutMs: TIMEOUT });
  equal(await st.writeConsent(null), false, '打ち切りを過ぎた（書けていない）');
  await new Promise((r) => setTimeout(r, TIMEOUT * 6));
  const after = sets;
  await new Promise((r) => setTimeout(r, TIMEOUT * 6));
  equal(sets, after, '書き込みの数が増え続けない');
  ok(after <= 2, `取り消し 1 回の書き込みは 2 回以内（${after}）`);
  equal(stored(kv).consent ?? null, null, '置き場の同意は無い');
});

/* ───────────── 小-17：確認の「使う」の新しさ＝取得の反映と同じ関数 ───────────── */

const surgeValue = (over = {}) => autoVal('USD', 'JPY', 5000, { fetchedAt: iso(T - 5 * MIN), ...over });

test('小-17：取得日時が端末の今より許容を超えて先の旅行（時計が戻った跡）へ、確認の「使う」が書ける。計画（planTripAutoApply）と同じ判断で、確認 → changed の往復が無い', async () => {
  const db = await newV8();
  const farFuture = iso(T + 7 * HOUR); // futureToleranceMs（6 時間）を超えて先
  const id = await autoTrip(db, 'USD', 'JPY', autoVal('USD', 'JPY', 150, { fetchedAt: farFuture, date: '2026-12-03' }));
  const row = await tripRow(db, id);
  // 取得の反映の計画：持つ値は「先すぎる」ので比べず、急変（150 → 5000）の確認になる
  const snapshot = { schema: 1, base: 'USD', provider: 'frankfurter', via: 'relay', fetchedAt: iso(T - 5 * MIN), receivedAt: iso(T - 5 * MIN), rates: { USD: { rate: 1, date: '2026-12-03' }, JPY: { rate: 5000, date: '2026-12-03' } }, suspect: [] };
  const plan = APPLY.planTripAutoApply([{ ...row }], snapshot, NOW);
  equal(plan.action, 'confirm', '計画は確認');
  // 同じ値を確認で「使う」：往復せず書ける
  const access = ACC.createDbFxTripAccess(db);
  const act = ACT.createFxActions({
    storage: ST.createFxStorage(memoryKv({ [SET]: settingsJson() }).io, { isKnownCurrency: CUR.isCurrencyCode, now: () => NOW }),
    tier: 'pro_plus', now: () => NOW, available: () => true, parseValue: access.parseValue, readTrip: (tid) => access.getTrip(tid),
    confirmTripAutoRate: (tid, v, now) => A.confirmTripAutoRate(db, tid, v, now),
    pending: { get: () => (plan.action === 'confirm' ? { kind: 'confirm', ...plan } : null), clear: () => {} },
  });
  deepEqual(await act.decideConfirm('use'), { ok: true, applied: true }, '確認 → 使う が changed に落ちない');
  equal((await tripRow(db, id)).auto_rate, 5000);
});

test('小-17：同じ関数（isNewerForTrip）：同じ取得日時・古い取得日時は書かない・別の組の値とは比べない・読めない値は比べずに書く・許容の内側の先は比べる', () => {
  const trip = (over = {}) => ({ id: 1, base_currency: 'USD', target_currency: 'JPY', manual_rate: 0, rate_mode: 'auto', auto_rate: 150, auto_rate_local: 'USD', auto_rate_home: 'JPY', auto_rate_date: '2026-12-03', auto_rate_provider: 'frankfurter', auto_rate_fetched_at: iso(T - 10 * MIN), ...over });
  const value = (at, over = {}) => ({ local: 'USD', home: 'JPY', fetchedAt: iso(at), ...over });
  equal(APPLY.isNewerForTrip(trip(), value(T - 5 * MIN), NOW), true, '新しい');
  equal(APPLY.isNewerForTrip(trip(), value(T - 10 * MIN), NOW), false, '同じ');
  equal(APPLY.isNewerForTrip(trip(), value(T - 20 * MIN), NOW), false, '古い');
  equal(APPLY.isNewerForTrip(trip({ auto_rate_local: 'EUR' }), value(T - 20 * MIN), NOW), true, '別の組の値とは比べない');
  equal(APPLY.isNewerForTrip(trip({ auto_rate_home: 'EUR' }), value(T - 20 * MIN), NOW), true, 'H だけ違う別の組の値とも比べない');
  equal(APPLY.isNewerForTrip(trip({ auto_rate: null }), value(T - 20 * MIN), NOW), true, '読めない値は比べない');
  equal(APPLY.isNewerForTrip(trip({ auto_rate_fetched_at: iso(T + 2 * HOUR) }), value(T - 5 * MIN), NOW), false, '許容（6 時間）の内側の先は比べる');
  equal(APPLY.isNewerForTrip(trip({ auto_rate_fetched_at: iso(T + 7 * HOUR) }), value(T - 5 * MIN), NOW), true, '許容を超えて先は比べない');
});

/* ───────────── 小-18：条件つきの書き込み ───────────── */

async function pendingAuto(db, over = {}) {
  return autoTrip(db, 'USD', 'JPY', autoVal('USD', 'JPY', 150, { fetchedAt: iso(T - 20 * MIN), ...over }));
}

test('小-18：confirmTripAutoRate（DB）：自動の行・manual_rate=0・L と H が同じ・アーカイブでない・取得日時が新しい、の時だけ書く。それぞれが 0 件にする', async () => {
  const v = surgeValue();
  const cases = [
    ['書ける（新しい）', async () => {}, true],
    ['アーカイブ済み', async (db, id) => { await db.runAsync("UPDATE trips SET archived_at = datetime('now'), is_active = 0 WHERE id = ?", id); }, false],
    ['手動へ切り替え済み', async (db, id) => { await db.runAsync("UPDATE trips SET rate_mode = 'manual', manual_rate = 150 WHERE id = ?", id); }, false],
    ['R3（自動で manual_rate>0）', async (db, id) => { await db.runAsync('UPDATE trips SET manual_rate = 150 WHERE id = ?', id); }, false],
    ['L が変わった', async (db, id) => { await db.runAsync("UPDATE trips SET base_currency = 'EUR' WHERE id = ?", id); }, false],
    ['H が変わった', async (db, id) => { await db.runAsync("UPDATE trips SET target_currency = 'KRW' WHERE id = ?", id); }, false],
    ['同じ取得日時', async (db, id) => { await db.runAsync('UPDATE trips SET auto_rate_fetched_at = ? WHERE id = ?', v.fetchedAt, id); }, false],
    ['新しい取得日時（秒の小数あり）', async (db, id) => { await db.runAsync('UPDATE trips SET auto_rate_fetched_at = ? WHERE id = ?', iso(T - 4 * MIN), id); }, false],
    ['古い取得日時', async () => {}, true],
    ['許容を超えて先の取得日時（時計が戻った跡）は比べず書く', async (db, id) => { await db.runAsync('UPDATE trips SET auto_rate_fetched_at = ? WHERE id = ?', iso(T + 7 * HOUR), id); }, true],
    ['許容の内側の先の取得日時は比べる（新しい）', async (db, id) => { await db.runAsync('UPDATE trips SET auto_rate_fetched_at = ? WHERE id = ?', iso(T + 2 * HOUR), id); }, false],
    ['持つ値が無い', async (db, id) => { await db.runAsync('UPDATE trips SET auto_rate = NULL, auto_rate_local = NULL, auto_rate_home = NULL, auto_rate_date = NULL, auto_rate_provider = NULL, auto_rate_fetched_at = NULL WHERE id = ?', id); }, true],
    ['別の組の値だけある', async (db, id) => { await db.runAsync("UPDATE trips SET auto_rate_local = 'EUR', auto_rate_fetched_at = ? WHERE id = ?", iso(T), id); }, true],
    ['別の組（H だけ違う）の値だけある', async (db, id) => { await db.runAsync("UPDATE trips SET auto_rate_home = 'EUR', auto_rate_fetched_at = ? WHERE id = ?", iso(T), id); }, true],
    ['手動の方式（manual_rate は 0 のまま）', async (db, id) => { await db.runAsync("UPDATE trips SET rate_mode = 'manual' WHERE id = ?", id); }, false],
  ];
  for (const [label, mutate, writes] of cases) {
    const db = await newV8();
    const id = await pendingAuto(db);
    await mutate(db, id);
    const before = await tripRow(db, id);
    const changed = await A.confirmTripAutoRate(db, id, v, NOW);
    equal(changed, writes, label);
    const after = await tripRow(db, id);
    if (writes) equal(after.auto_rate, 5000, label);
    else deepEqual(after, before, `${label}：行は1列も変わらない`);
  }
});

test('小-18：使用中でない（アーカイブしていない）自動の旅行へも書ける。使用中・updated_at は変えない', async () => {
  const db = await newV8();
  const id = await autoTrip(db, 'USD', 'JPY', autoVal('USD', 'JPY', 150, { fetchedAt: iso(T - 20 * MIN) }), false);
  const before = await tripRow(db, id);
  equal(await A.confirmTripAutoRate(db, id, surgeValue(), NOW), true);
  const after = await tripRow(db, id);
  equal(after.is_active, 0);
  equal(after.updated_at, before.updated_at);
  equal(after.auto_rate, 5000);
});

test('小-18：読み直しと書くの間に旅行が変わっても書かない：アーカイブされた・より新しい値が入った（decideConfirm は changed・行は変わらない）', async () => {
  for (const [label, mutate] of [
    ['アーカイブ', (db, id) => db.runAsync("UPDATE trips SET archived_at = datetime('now'), is_active = 0 WHERE id = ?", id)],
    ['より新しい値', (db, id) => db.runAsync('UPDATE trips SET auto_rate = 160, auto_rate_fetched_at = ? WHERE id = ?', iso(T - 1 * MIN), id)],
    ['手動へ切り替え', (db, id) => db.runAsync("UPDATE trips SET rate_mode = 'manual', manual_rate = 150 WHERE id = ?", id)],
  ]) {
    const db = await newV8();
    const id = await pendingAuto(db);
    const access = ACC.createDbFxTripAccess(db);
    const pending = { value: { kind: 'confirm', tripId: id, value: surgeValue(), previousRate: 150, reason: 'surge', guideRate: null } };
    const act = ACT.createFxActions({
      storage: ST.createFxStorage(memoryKv({ [SET]: settingsJson() }).io, { isKnownCurrency: CUR.isCurrencyCode, now: () => NOW }),
      tier: 'pro_plus', now: () => NOW, available: () => true, parseValue: access.parseValue,
      // 読み直しは書ける旅行を返す。その後（書く前）に旅行が変わる
      readTrip: async (tid) => { const r = await access.getTrip(tid); await mutate(db, id); return r; },
      confirmTripAutoRate: (tid, v, now) => A.confirmTripAutoRate(db, tid, v, now),
      pending: { get: () => pending.value, clear: () => { pending.value = null; } },
    });
    const before = JSON.stringify(await tripRow(db, id));
    const r = await act.decideConfirm('use');
    deepEqual(r, { ok: false, reason: 'changed' }, label);
    const after = await tripRow(db, id);
    ok(after.auto_rate !== 5000, `${label}：確認待ちの値は書かれていない`);
    equal(pending.value, null, `${label}：確認待ちは消える`);
    void before;
  }
});

test('小-18：Web の旅行の配列（confirmTripAutoRateInRows）にも同じ条件。新しい値だけが書け、ほかの旅行の行は変えない', async () => {
  const mk = (over = {}) => ({ id: 1, name: 't', budget_jpy: 0, base_currency: 'USD', target_currency: 'JPY', manual_rate: 0, rate_mode: 'auto', auto_rate: 150, auto_rate_local: 'USD', auto_rate_home: 'JPY', auto_rate_date: '2026-12-03', auto_rate_provider: 'frankfurter', auto_rate_fetched_at: iso(T - 20 * MIN), is_active: 1, started_at: null, ended_at: null, created_at: '', updated_at: '', archived_at: null, ...over });
  const v = surgeValue();
  const cases = [
    ['新しい', {}, true], ['アーカイブ済み', { archived_at: '2026-12-03 00:00:00' }, false], ['手動', { rate_mode: 'manual', manual_rate: 150 }, false],
    ['同じ', { auto_rate_fetched_at: v.fetchedAt }, false], ['より新しい', { auto_rate_fetched_at: iso(T - 1 * MIN) }, false], ['先すぎる', { auto_rate_fetched_at: iso(T + 7 * HOUR) }, true],
    ['L が違う', { base_currency: 'EUR' }, false], ['H が違う', { target_currency: 'KRW' }, false], ['R3', { manual_rate: 150 }, false],
    ['手動の方式（manual_rate は 0 のまま）', { rate_mode: 'manual' }, false],
  ];
  for (const [label, over, writes] of cases) {
    const other = mk({ id: 2, auto_rate: 99 });
    const r = A.confirmTripAutoRateInRows([mk(over), other], 1, v, NOW);
    equal(r.changed, writes, label);
    equal(r.rows[0].auto_rate, writes ? 5000 : 150, label);
    deepEqual(r.rows[1], other, `${label}：ほかの旅行は変えない`);
  }
  // 使用中でなくても書ける
  equal(A.confirmTripAutoRateInRows([mk({ is_active: 0 })], 1, v, NOW).changed, true);
});

/* ───────────── 小-22：取得日時が先の文の許容 ───────────── */

test('小-22：取得日時が今より先でも、許容（FX_DISPLAY.futureNoticeToleranceMs＝候補 5 分）の内側は「先」の文を出さず、古さ（0 日前）を数える。超えたら出す', () => {
  equal(CFG.FX_DISPLAY.futureNoticeToleranceMs, 5 * MIN, '候補の値（Human 未確定）');
  const view = (at) => {
    const trip = { base_currency: 'USD', target_currency: 'JPY', manual_rate: 0, rate_mode: 'auto', auto_rate: 152, auto_rate_local: 'USD', auto_rate_home: 'JPY', auto_rate_date: '2026-12-03', auto_rate_provider: 'frankfurter', auto_rate_fetched_at: iso(at) };
    return S.describeProvenance(RC.resolveTripRate(trip, NOW, false), { now: NOW, staleConfirmed: false });
  };
  for (const [label, at, future] of [
    ['5 分前', T - 5 * MIN, false], ['今と同じ', T, false], ['1 秒先', T + 1000, false], ['4 分 59 秒先', T + 5 * MIN - 1000, false],
    ['ちょうど 5 分先', T + 5 * MIN, false], ['5 分 1 ミリ秒先', T + 5 * MIN + 1, true], ['2 時間先', T + 2 * HOUR, true],
  ]) {
    const v = view(at);
    equal(v.fetchedInFuture, future, label);
    if (future) {
      equal(v.daysAgo, null, label);
      equal(v.noticeKey, S.FX_KEYS.noticeFutureFetched, label);
    } else {
      equal(v.daysAgo, at > T ? 0 : 0, `${label}：古さを数える（0 日前）`);
      ok(v.noticeKey !== S.FX_KEYS.noticeFutureFetched, `${label}：「先」の文は出さない`);
    }
  }
});
