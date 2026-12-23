/**
 * W-10a2 新中-D：返らない書き込みが、後の取り消しを止めない。
 *
 * - 取り消しは、列に並ぶ**前に**「同意なし」のメモリの印を立てる（返らない・失敗の間は印が効く＝通信しない・旅行へ書かない）
 * - 列の 1 件に打ち切り（`FX_STORAGE.settingsWriteTimeoutMs`・テストは短い値）。打ち切った書き込みは false を返し、列は進む
 *   → `revokeConsent()`・`saveConsent()`・`setPeriodicUpdate()` は必ず返る
 * - 打ち切った古い書き込みが後から置き場へ届いても、新しく書けた内容を上書きしたままにしない（順の逆転の書き直し）
 * - 同意を書く書き込みは、書けたと確かめるまで同意として扱わない
 * 再現（レビューの s5.mjs）：d7bed2a では 2 つ目の取り消しが永久に返らず、同意が残り、印も立たなかった
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';

import { CUR, NOW, ST, settingsJson } from './fx-w09-kit.test.mjs';

const CFG = await import('../../config/fx.ts');
const SET = 'fx_settings_v1';
const TIMEOUT = 40;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const done = (p) => Promise.race([p.then((v) => ({ v })), sleep(TIMEOUT * 40).then(() => 'まだ')]);

/**
 * 置き場。`mode` の列で、n 回目の set の動きを決める：'ok'（すぐ書く）・'never'（返らない・書かない）・'late'（返らない・`release()` で後から書いて返る）
 */
function scriptedIo(initial, modes = []) {
  const data = new Map(Object.entries(initial));
  const held = [];
  let n = 0;
  const io = {
    async get(key) {
      return data.has(key) ? data.get(key) : null;
    },
    set(key, value) {
      const mode = modes[n] ?? 'ok';
      n += 1;
      if (mode === 'never') return new Promise(() => {});
      if (mode === 'late') return new Promise((resolve) => held.push(() => { data.set(key, value); resolve(); }));
      data.set(key, value);
      return Promise.resolve();
    },
  };
  return { io, data, held, release: () => held.splice(0).forEach((f) => f()), sets: () => n };
}
const storageOf = (io, extra = {}) => ST.createFxStorage(io, { isKnownCurrency: CUR.isCurrencyCode, now: () => NOW, writeTimeoutMs: TIMEOUT, ...extra });
const consentOf = (data) => JSON.parse(data.get(SET)).consent;

test('打ち切りの値は src/config/fx.ts の候補の値（Human 未確定）から来る。省略した時の既定はその値', () => {
  equal(typeof CFG.FX_STORAGE.settingsWriteTimeoutMs, 'number');
  ok(CFG.FX_STORAGE.settingsWriteTimeoutMs > 0);
  ok(CFG.FX_STORAGE.settingsWriteTimeoutMs <= 30_000, '画面の待ちを固めない長さ');
});

test('新中-D 再現①：定期更新の書き込みが返らない → 続く取り消しが返る（true）・置き場は同意なし・読みも同意なし', async () => {
  const k = scriptedIo({ [SET]: settingsJson() }, ['never']);
  const st = storageOf(k.io);
  const first = st.writePeriodicUpdate(false);
  const second = st.writeConsent(null);
  deepEqual(await done(first), { v: false }, '返らない書き込みは打ち切って false');
  deepEqual(await done(second), { v: true }, '取り消しは必ず返り、書けている');
  equal(consentOf(k.data), null, '置き場にも「同意なし」が書かれた');
  equal(await st.readConsentStatus(), 'none');
  equal((await st.readSettings())?.consent ?? null, null);
  const checked = await st.readSettingsChecked();
  equal(checked.ok, true);
  equal(checked.settings?.consent ?? null, null);
});

test('新中-D 再現②：取り消しの書き込みが返らない → もう一度の取り消しが返る', async () => {
  const k = scriptedIo({ [SET]: settingsJson() }, ['never']);
  const st = storageOf(k.io);
  const first = st.writeConsent(null);
  const second = st.writeConsent(null);
  deepEqual(await done(first), { v: false });
  deepEqual(await done(second), { v: true });
  equal(consentOf(k.data), null);
  equal(await st.readConsentStatus(), 'none');
});

test('取り消しは、列に並ぶ前に印を立てる：返らない書き込みの後ろで待っている間も、同意なしを返す（打ち切りの前）', async () => {
  const k = scriptedIo({ [SET]: settingsJson() }, ['never']);
  const st = storageOf(k.io, { writeTimeoutMs: 400 });
  void st.writePeriodicUpdate(false); // 返らない
  const revoke = st.writeConsent(null); // 列の後ろで待つ（打ち切りまで 400ms）
  await sleep(20);
  equal(k.sets(), 1, '取り消しはまだ置き場へ書いていない（前の書き込みが返らない）');
  equal(await st.readConsentStatus(), 'none', '待っている間、読みは同意なし（印）');
  equal((await st.readSettings()), null);
  deepEqual(await st.readSettingsChecked(), { ok: true, settings: null });
  equal(consentOf(k.data).version, 1, '置き場にはまだ元の同意（印だけが効いている）');
  deepEqual(await revoke, true);
  equal(await st.readConsentStatus(), 'none');
});

test('取り消しの書き込みそのものが返らない／書けない間は、印が効き続ける。書けた後は置き場の「同意なし」が効く', async () => {
  const k = scriptedIo({ [SET]: settingsJson() }, ['never', 'ok']);
  const st = storageOf(k.io);
  deepEqual(await done(st.writeConsent(null)), { v: false });
  equal(consentOf(k.data).version, 1, '置き場には元の同意が残っている');
  equal(await st.readConsentStatus(), 'none', '印が効く');
  equal((await st.readSettings()), null);
  // 次の取り消しが書けたら、印は消え、置き場の同意なしが効く
  deepEqual(await done(st.writeConsent(null)), { v: true });
  equal(consentOf(k.data), null);
  equal(await st.readConsentStatus(), 'none');
});

test('印は、置き場へ書けたと確かめられた時だけ消える：取り消しが書けなかった後でも、同意の書き込みが書けたら同意が効く（書けたと確かめた同意）', async () => {
  const k = scriptedIo({ [SET]: settingsJson() }, ['never']);
  const st = storageOf(k.io);
  deepEqual(await done(st.writeConsent(null)), { v: false });
  equal(await st.readConsentStatus(), 'none');
  deepEqual(await done(st.writeConsent({ version: 1, acceptedAt: NOW.toISOString() })), { v: true });
  equal(await st.readConsentStatus(), 'present', '書けたと確かめた同意は効く');
});

test('同意を書く書き込みが返らない：同意として扱わない（返らない間は、置き場に元の「同意なし」のまま）。打ち切りで false', async () => {
  const k = scriptedIo({ [SET]: JSON.stringify({ consent: null }) }, ['never']);
  const st = storageOf(k.io);
  const grant = st.writeConsent({ version: 1, acceptedAt: NOW.toISOString() });
  await sleep(10);
  equal(await st.readConsentStatus(), 'none', '書けたと確かめるまで同意ではない');
  deepEqual(await done(grant), { v: false });
  equal(await st.readConsentStatus(), 'none');
});

test('3 つの書き込み（同意・取り消し・定期更新）は、返らない置き場でも必ず返る（false）', async () => {
  const k = scriptedIo({ [SET]: settingsJson() }, ['never', 'never', 'never']);
  const st = storageOf(k.io);
  const results = await Promise.all([
    done(st.writeConsent({ version: 1, acceptedAt: NOW.toISOString() })),
    done(st.writeConsent(null)),
    done(st.writePeriodicUpdate(true)),
  ]);
  deepEqual(results, [{ v: false }, { v: false }, { v: false }]);
});

test('読みが返らない置き場（io.get が返らない）でも、書き込みは打ち切りで返る', async () => {
  const io = { get: () => new Promise(() => {}), set: async () => {} };
  const st = storageOf(io);
  deepEqual(await done(st.writeConsent(null)), { v: false });
  deepEqual(await done(st.writePeriodicUpdate(true)), { v: false });
});

test('順の逆転：打ち切った古い書き込み（定期更新）が後から届いても、新しく書けた取り消しを上書きしたままにしない', async () => {
  const k = scriptedIo({ [SET]: settingsJson() }, ['late']);
  const st = storageOf(k.io);
  const old = st.writePeriodicUpdate(false); // 返らない（後で届く）
  const revoke = st.writeConsent(null);
  deepEqual(await done(old), { v: false });
  deepEqual(await done(revoke), { v: true });
  equal(consentOf(k.data), null);
  // 古い書き込みが後から届く：古い中身（同意あり）が置き場へ書かれる
  k.release();
  await sleep(TIMEOUT * 4);
  equal(consentOf(k.data), null, '新しい取り消しが書き直されている（古い同意が残らない）');
  equal(await st.readConsentStatus(), 'none');
  equal(JSON.parse(k.data.get(SET)).periodicUpdate, undefined, '古い方の定期更新（false）が残らない。新しく書けた取り消しの内容に戻っている（2026-12-06：取り消しは定期更新の欄も消す＝定期更新の欄が無い）');
});

test('順の逆転：打ち切った古い同意の書き込みが後から届いても、その後に書けた取り消しを覆さない（同意が復活しない）', async () => {
  const k = scriptedIo({ [SET]: JSON.stringify({ consent: null }) }, ['late']);
  const st = storageOf(k.io);
  const grant = st.writeConsent({ version: 1, acceptedAt: NOW.toISOString() });
  const revoke = st.writeConsent(null);
  deepEqual(await done(grant), { v: false });
  deepEqual(await done(revoke), { v: true });
  k.release();
  // 書き直しが終わる前の一瞬も、印が同意なしを返す
  equal(await st.readConsentStatus(), 'none');
  await sleep(TIMEOUT * 4);
  equal(consentOf(k.data), null);
  equal(await st.readConsentStatus(), 'none');
});

test('順の逆転：新しい書き込みが無い時は、遅れて届いた書き込みを書き直さない（最新の内容のまま）', async () => {
  const k = scriptedIo({ [SET]: settingsJson() }, ['late']);
  const st = storageOf(k.io);
  deepEqual(await done(st.writePeriodicUpdate(false)), { v: false });
  const setsBefore = k.sets();
  k.release();
  await sleep(TIMEOUT * 4);
  equal(k.sets(), setsBefore, '書き直しの書き込みは無い');
  equal(JSON.parse(k.data.get(SET)).periodicUpdate, false);
});

test('打ち切った後の列は進む：その後の書き込みが順に書ける（同意 → 定期更新）', async () => {
  const k = scriptedIo({ [SET]: JSON.stringify({ consent: null }) }, ['never']);
  const st = storageOf(k.io);
  void st.writePeriodicUpdate(true);
  const a = st.writeConsent({ version: 1, acceptedAt: NOW.toISOString() });
  const b = st.writePeriodicUpdate(false);
  deepEqual(await done(a), { v: true });
  deepEqual(await done(b), { v: true });
  const saved = JSON.parse(k.data.get(SET));
  equal(saved.consent.version, 1);
  equal(saved.periodicUpdate, false);
  equal(await st.readConsentStatus(), 'present', '返らなかった古い書き込みが残っていても、書けた同意は効く（同意なしの印は立たない）');
});

test('同じ置き場から作った別の FxStorage（別の useFx() の呼び出し）も、同じ列・同じ印を使う', async () => {
  const k = scriptedIo({ [SET]: settingsJson() }, ['never']);
  const a = storageOf(k.io);
  const b = storageOf(k.io);
  equal(a.identity, k.io);
  equal(b.identity, k.io);
  void a.writePeriodicUpdate(false);
  const revoke = a.writeConsent(null);
  await sleep(10);
  equal(await b.readConsentStatus(), 'none', '別の FxStorage からも印が見える');
  deepEqual(await done(revoke), { v: true });
});

test('打ち切りの既定（FX_STORAGE）は、writeTimeoutMs を省略した時に使われる（短い値を渡さない作りでも、返らない書き込みは打ち切られる）', async () => {
  const k = scriptedIo({ [SET]: settingsJson() }, ['never']);
  const st = ST.createFxStorage(k.io, { isKnownCurrency: CUR.isCurrencyCode, now: () => NOW });
  const t0 = Date.now();
  const p = st.writePeriodicUpdate(true);
  const r = await Promise.race([p, sleep(CFG.FX_STORAGE.settingsWriteTimeoutMs + 3000).then(() => 'まだ')]);
  equal(r, false);
  const took = Date.now() - t0;
  ok(took >= CFG.FX_STORAGE.settingsWriteTimeoutMs - 50, `打ち切りより早く返していない（${took}ms）`);
});

test('小-7：readPeriodicUpdate は保存してある値（true・false）と、無い時の null を分ける', async () => {
  const mk = (raw) => storageOf(scriptedIo(raw === undefined ? {} : { [SET]: raw }).io);
  equal(await mk(undefined).readPeriodicUpdate(), null, '設定が無い');
  equal(await mk(JSON.stringify({ consent: null })).readPeriodicUpdate(), null, '欄が無い');
  equal(await mk('壊れた').readPeriodicUpdate(), null);
  equal(await mk(settingsJson({ periodicUpdate: true })).readPeriodicUpdate(), true);
  equal(await mk(settingsJson({ periodicUpdate: false })).readPeriodicUpdate(), false);
  equal(await mk(settingsJson({ periodicUpdate: 'yes' })).readPeriodicUpdate(), null, '形が違う値は保存してある値と見なさない');
  const bad = { get: async () => { throw new Error('x'); }, set: async () => {} };
  equal(await storageOf(bad).readPeriodicUpdate(), null, '読めない');
});

test('T05：同意を書けなかっただけでは、同意なしの印を立てない（元の同意が置き場にある時、同意の書き込みが失敗しても・定期更新の書き込みが失敗しても、読みは今の同意のまま）', async () => {
  for (const [label, act] of [
    ['同意の書き込みが失敗', (st) => st.writeConsent({ version: 1, acceptedAt: NOW.toISOString() })],
    ['定期更新の書き込みが失敗', (st) => st.writePeriodicUpdate(false)],
  ]) {
    const data = new Map([[SET, settingsJson()]]);
    const io = { get: async (k) => data.get(k) ?? null, set: async () => { throw new Error('書けない'); } };
    const st = storageOf(io);
    deepEqual(await done(act(st)), { v: false }, label);
    equal(await st.readConsentStatus(), 'present', `${label}：同意は元のまま（印は立たない）`);
    equal((await st.readSettings())?.consent?.version, 1, label);
  }
  // 取り消しの失敗だけが印を立てる（上のテストが固定している）
  const data = new Map([[SET, settingsJson()]]);
  const io = { get: async (k) => data.get(k) ?? null, set: async () => { throw new Error('書けない'); } };
  const st = storageOf(io);
  deepEqual(await done(st.writeConsent(null)), { v: false });
  equal(await st.readConsentStatus(), 'none');
});

test('取り消しが書けた後は印が下り、置き場の「同意なし」が効く（設定は同意なし。2026-12-06：取り消しは定期更新の欄も消す＝定期更新の欄は無く、読みは null）', async () => {
  const k = scriptedIo({ [SET]: settingsJson({ periodicUpdate: true }) });
  const st = storageOf(k.io);
  deepEqual(await done(st.writeConsent(null)), { v: true });
  const settings = await st.readSettings();
  ok(settings !== null, '印は下りている（置き場の中身が返る）');
  equal(settings.consent, null);
  equal(settings.periodicUpdate, false, '取り消しで定期更新の欄が消える（読むと false＝true でない）');
  equal('periodicUpdate' in JSON.parse(k.data.get(SET)), false, '置き場にも定期更新の欄が無い');
  equal(await st.readPeriodicUpdate(), null, '保存してある値が無い（null）');
  const checked = await st.readSettingsChecked();
  ok(checked.ok && checked.settings !== null);
});

test('取り消しが書けた後の readPeriodicUpdate は、置き場の値を返す（取り消しの後に定期更新だけを書いた時、その値が読める。同意は「なし」のまま）', async () => {
  const k = scriptedIo({ [SET]: settingsJson({ periodicUpdate: true }) });
  const st = storageOf(k.io);
  deepEqual(await done(st.writeConsent(null)), { v: true });
  for (const v of [true, false]) {
    deepEqual(await done(st.writePeriodicUpdate(v)), { v: true });
    equal(await st.readPeriodicUpdate(), v, '書けた取り消しの後は、置き場の値を隠さない（null にするのは、書けたと確かめるまでの間だけ）');
    equal(await st.readConsentStatus(), 'none', '定期更新だけを書いても、同意は戻らない');
    equal((await st.readSettings()).consent, null);
  }
});

test('書き直しの間も印を保つ：古い同意が届いて書き直しの書き込みが終わるまで、読みは同意なし（書き直しが遅い時）', async () => {
  const k = scriptedIo({ [SET]: JSON.stringify({ consent: null }) }, ['late', 'ok', 'late']);
  const st = storageOf(k.io);
  const grant = st.writeConsent({ version: 1, acceptedAt: NOW.toISOString() }); // 返らない（後で届く）
  await sleep(1); // 同意の中身が組まれてから、取り消しを呼ぶ（呼ぶ前に組まれた同意が、後から届く）
  const revoke = st.writeConsent(null);
  deepEqual(await done(grant), { v: false });
  deepEqual(await done(revoke), { v: true });
  // 古い同意が届く。書き直しの書き込み（3 つ目）は返らない
  k.held[0]();
  k.held.shift();
  await sleep(TIMEOUT);
  equal(consentOf(k.data).version, 1, '古い同意が置き場に載っている（書き直しはまだ届かない）');
  equal(await st.readConsentStatus(), 'none', '書き直しの間も印が同意なしを返す');
  equal((await st.readSettings())?.consent ?? null, null);
  k.release();
  await sleep(TIMEOUT * 4);
  equal(consentOf(k.data), null);
  equal(await st.readConsentStatus(), 'none');
});
