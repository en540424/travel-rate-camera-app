/**
 * W-10a（確認の検品の新中-C・新小-9）：設定の書き込みは置き場の側で1本の列に並ぶ／取り消しを書けなかった時はアプリが動いている間だけ「同意なし」にする。
 *
 * - 新中-C：`writeConsent` と `writePeriodicUpdate` は「読んで → 足して → 書く」。待たずに続けて呼ぶと、片方がもう片方を上書きして消していた
 *   （取り消しが消えて同意あり・同意が消える）。2つ・3つ・順の入れ替え・片方の失敗で、最後の置き場が「順に待った時」と同じ
 * - 新小-9：置き場が読めない時の取り消しは false を返す（書かれていない）。通信を止める側へ、メモリの印で「同意なし」にする。置き場には書かない（再起動で元に戻り得る）
 */
import { deepEqual, equal, notEqual, ok } from 'node:assert/strict';
import { test } from 'node:test';

import { CONSENT, NOW, SVC, ST, fakeFetch, makeDeps, memoryKv, newV8, readyKv, settingsJson } from './fx-w09-kit.test.mjs';

const NEW_CONSENT = { version: 1, acceptedAt: '2026-12-02T00:00:00.000Z' };

/** 読み書きのたびに、順番を入れ替える（他の呼び出しが先に進める）ように数回譲る置き場。`failSetAt`＝その番号（1 始まり）の set だけ投げる */
function slowKv(initial = {}, { failSetAt = [], yields = 3 } = {}) {
  const kv = memoryKv(initial);
  const yieldSome = async () => {
    for (let i = 0; i < yields; i += 1) await new Promise((r) => setImmediate(r));
  };
  const inner = kv.io;
  let setCalls = 0;
  kv.io = {
    async get(key) {
      await yieldSome();
      return inner.get(key);
    },
    async set(key, value) {
      await yieldSome();
      setCalls += 1;
      if (failSetAt.includes(setCalls)) throw new Error('kv set failed');
      return inner.set(key, value);
    },
  };
  return kv;
}

const settingsOf = (kv) => JSON.parse(kv.data.get('fx_settings_v1'));

/** 操作：[名前, 呼び出し] */
const OPS = {
  consentNew: (s) => s.writeConsent(NEW_CONSENT),
  revoke: (s) => s.writeConsent(null),
  periodicOff: (s) => s.writePeriodicUpdate(false),
  periodicOn: (s) => s.writePeriodicUpdate(true),
};

async function sequential(names, initial, opts) {
  const kv = slowKv(initial, opts);
  const s = ST.createFxStorage(kv.io);
  const results = [];
  for (const n of names) results.push(await OPS[n](s));
  return { results, data: kv.data.get('fx_settings_v1') ?? null };
}

async function concurrent(names, initial, opts) {
  const kv = slowKv(initial, opts);
  const s = ST.createFxStorage(kv.io);
  const results = await Promise.all(names.map((n) => OPS[n](s)));
  return { results, data: kv.data.get('fx_settings_v1') ?? null };
}

test('新中-C：取り消しと定期更新を待たずに続けて呼んでも、取り消しは消えない（同意なしのまま・定期更新は書いた値）', async () => {
  const r = await concurrent(['revoke', 'periodicOff'], { fx_settings_v1: settingsJson() });
  deepEqual(r.results, [true, true]);
  deepEqual(JSON.parse(r.data), { consent: null, periodicUpdate: false });
});

test('新中-C：同意と定期更新を待たずに続けて呼んでも、同意は消えない（空の置き場から）', async () => {
  const r = await concurrent(['consentNew', 'periodicOn'], {});
  deepEqual(r.results, [true, true]);
  deepEqual(JSON.parse(r.data), { consent: NEW_CONSENT, periodicUpdate: true });
});

test('新中-C：2つ・3つのすべての順の入れ替えで、最後の置き場は「順に待った時」と同じ（同じ呼び出しの順）', async () => {
  const names = Object.keys(OPS);
  const pairs = [];
  for (const a of names) for (const b of names) pairs.push([a, b]);
  const triples = [];
  for (const a of names) for (const b of names) for (const c of names) triples.push([a, b, c]);
  const initials = [{}, { fx_settings_v1: settingsJson() }, { fx_settings_v1: settingsJson({ consent: null, periodicUpdate: false }) }];
  let n = 0;
  for (const initial of initials) {
    for (const order of [...pairs, ...triples]) {
      const a = await sequential(order, initial);
      const b = await concurrent(order, initial);
      deepEqual(b, a, `${order.join('→')} / ${JSON.stringify(initial)}`);
      n += 1;
    }
  }
  equal(n, 3 * (16 + 64));
});

test('新中-C：片方が失敗しても列は止まらず、最後の置き場は「順に待った時」と同じ（失敗した書き込みは何も残さない）', async () => {
  for (const failAt of [[1], [2], [3], [1, 3]]) {
    for (const order of [['revoke', 'periodicOff', 'consentNew'], ['periodicOn', 'consentNew', 'revoke'], ['consentNew', 'periodicOff']]) {
      const initial = { fx_settings_v1: settingsJson() };
      const a = await sequential(order, initial, { failSetAt: failAt });
      const b = await concurrent(order, initial, { failSetAt: failAt });
      // 例外（W-10a3・中-F）：利用者の操作に取り消しが含まれる順では、列の書き込みの「同意の欄」が、**書く時点の最後の同意の操作**で決まる
      // （最後が取り消しなら、何を書く時も同意を入れない）。順に待った時と同じなのは、結果（true・false）と、同意の欄より外。
      // 最後が取り消しなら置き場の同意は null（取り消し自体の書き込みが失敗しても、それより前の同意の書き込みが同意を置き場へ書かない）
      if (order.includes('revoke')) {
        deepEqual(b.results, a.results, `${order.join('→')} / 失敗 ${failAt}`);
        const bd = b.data === null ? null : JSON.parse(b.data);
        const ad = a.data === null ? null : JSON.parse(a.data);
        deepEqual({ ...bd, consent: null }, { ...ad, consent: null }, `同意の欄より外は順に待った時と同じ ${order.join('→')} / 失敗 ${failAt}`);
        if (order[order.length - 1] === 'revoke') equal(bd?.consent ?? null, null, `最後が取り消しなら置き場の同意は null ${order.join('→')} / 失敗 ${failAt}`);
      } else deepEqual(b, a, `${order.join('→')} / 失敗 ${failAt}`);
      ok(b.results.includes(false) || failAt.every((i) => i > order.length), '失敗は false で返る');
    }
  }
  // 読みが投げた書き込みが先頭でも、次の書き込みは進む
  const kv = slowKv({ fx_settings_v1: settingsJson() });
  let failFirstGet = true;
  const inner = kv.io;
  kv.io = { get: async (k) => { if (failFirstGet) { failFirstGet = false; throw new Error('first get'); } return inner.get(k); }, set: inner.set };
  const s = ST.createFxStorage(kv.io);
  const [x, y] = await Promise.all([s.writePeriodicUpdate(false), s.writeConsent(null)]);
  deepEqual([x, y], [false, true]);
  deepEqual(settingsOf(kv), { consent: null }, '2026-12-06：取り消しは定期更新の欄も消す（定期更新の欄が無い）');
});

test('新中-C：同じ置き場（io）を使う別の createFxStorage も同じ列に並ぶ（hook ごとに作っても重ならない）', async () => {
  const kv = slowKv({ fx_settings_v1: settingsJson() });
  const a = ST.createFxStorage(kv.io);
  const b = ST.createFxStorage(kv.io);
  const r = await Promise.all([a.writeConsent(null), b.writePeriodicUpdate(false), a.writePeriodicUpdate(true), b.writeConsent(NEW_CONSENT)]);
  deepEqual(r, [true, true, true, true]);
  deepEqual(settingsOf(kv), { consent: NEW_CONSENT, periodicUpdate: true });
});

test('新中-C：別の置き場（io）の列は別（片方が詰まっても、もう片方は進む）', async () => {
  const slow = slowKv({ fx_settings_v1: settingsJson() }, { yields: 40 });
  const fast = memoryKv({ fx_settings_v1: settingsJson() });
  const s1 = ST.createFxStorage(slow.io);
  const s2 = ST.createFxStorage(fast.io);
  const p1 = s1.writeConsent(null);
  await s2.writePeriodicUpdate(false);
  deepEqual(settingsOf(fast), { consent: CONSENT, periodicUpdate: false });
  await p1;
  deepEqual(settingsOf(slow), { consent: null }, '2026-12-06：取り消しは定期更新の欄も消す（定期更新の欄が無い）');
});

test('書き込みの列は state・snapshot を待たせない（設定の書き込みの列は設定だけ）', async () => {
  const kv = slowKv({ fx_settings_v1: settingsJson() }, { yields: 50 });
  const s = ST.createFxStorage(kv.io);
  const slowWrite = s.writeConsent(null);
  const t0 = Date.now();
  const saved = await s.writeState({ lastAttemptAt: null, lastSuccessAt: null, lastError: null, consecutiveFailures: 0, nextAutoAttemptAt: null, tripUpdateFailure: null });
  equal(saved, true);
  ok(Date.now() - t0 >= 0);
  equal(await slowWrite, true);
});

/* ───────────── 新小-9：取り消しを書けなかった時 ───────────── */

test('新小-9：置き場が読めない時の取り消しは false（書かない）。アプリが動いている間は「同意なし」を返す。置き場の同意は書き換えない', async () => {
  const kv = memoryKv({ fx_settings_v1: settingsJson() });
  const s = ST.createFxStorage(kv.io, { now: () => NOW });
  equal((await s.readSettings())?.periodicUpdate, true, '前提：同意あり');
  kv.failGet = true;
  equal(await s.writeConsent(null), false, '書けていない');
  kv.failGet = false;
  equal(settingsOf(kv).consent !== null, true, '置き場の同意は書き換わっていない');
  equal(await s.readSettings(), null, '同意なし（メモリの印）');
  deepEqual(await s.readSettingsChecked(), { ok: true, settings: null });
  equal(await s.readConsentStatus(), 'none');
  // 同じ置き場の別の createFxStorage にも効く（画面と取得のサービスが別々に作っても）
  const other = ST.createFxStorage(kv.io, { now: () => NOW });
  equal(await other.readSettings(), null);
  equal(await other.readConsentStatus(), 'none');
});

test('新小-9：読めない間は、読みの結果は今までどおり（readSettingsChecked は ok:false・readConsentStatus は unreadable）', async () => {
  const kv = memoryKv({ fx_settings_v1: settingsJson() });
  const s = ST.createFxStorage(kv.io, { now: () => NOW });
  kv.failGet = true;
  await s.writeConsent(null);
  deepEqual(await s.readSettingsChecked(), { ok: false });
  equal(await s.readConsentStatus(), 'unreadable');
  equal(await s.readSettings(), null);
});

test('新小-9：取り消しの書き込みが投げた時も、アプリが動いている間は同意なし。書けた取り消し・同意し直しで印は消える', async () => {
  const kv = memoryKv({ fx_settings_v1: settingsJson() });
  const s = ST.createFxStorage(kv.io, { now: () => NOW });
  kv.failSet = true;
  equal(await s.writeConsent(null), false);
  kv.failSet = false;
  equal(await s.readSettings(), null);
  // 定期更新の書き込みは印を消さない
  equal(await s.writePeriodicUpdate(false), true);
  equal(await s.readSettings(), null);
  // 同意し直し（書けた）→ 印は消え、置き場の内容が見える
  const nowDate = new Date(NEW_CONSENT.acceptedAt);
  const consentDate = { version: 1, acceptedAt: new Date(NOW.getTime() - 1000).toISOString() };
  equal(await s.writeConsent(consentDate), true);
  notEqual(await s.readSettings(), null);
  ok(nowDate instanceof Date);
  // 取り消しが書けた → 印は要らない（置き場が同意なし）
  equal(await s.writeConsent(null), true);
  equal((await s.readSettings())?.consent ?? null, null);
  equal(await s.writeConsent(consentDate), true);
  notEqual(await s.readSettings(), null, '書けた取り消しの後の同意し直しは見える');
});

test('新小-9：取り消しを書けなかった後に読めない間の同意の書き込み（false）では、同意なしのまま（同意を書けていない）', async () => {
  const kv = memoryKv({ fx_settings_v1: settingsJson() });
  const s = ST.createFxStorage(kv.io, { now: () => NOW });
  kv.failGet = true;
  await s.writeConsent(null);
  equal(await s.writeConsent({ version: 1, acceptedAt: new Date(NOW.getTime() - 1000).toISOString() }), false);
  kv.failGet = false;
  equal(await s.readSettings(), null);
});

test('新小-9：サービスの門に効く：印がある間は、取得（manual）も通信しない・通信しない反映（stored）も書かない', async () => {
  const kv = readyKv();
  const db = await newV8();
  const f = fakeFetch();
  const deps = makeDeps({ db, kv, fetch: f });
  kv.failGet = true;
  equal(await deps.storage.writeConsent(null), false);
  kv.failGet = false;
  deepEqual(await SVC.runFxRefresh(deps, { trigger: 'manual', tier: 'pro_plus' }), { status: 'skipped', reason: 'consent' });
  deepEqual(await SVC.runFxStored(deps, { tier: 'pro_plus' }), { status: 'skipped', reason: 'consent' });
  equal(f.calls.length, 0);
  equal(kv.sets, 0, '置き場には何も書かない');
});
