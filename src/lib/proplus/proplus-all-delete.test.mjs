/**
 * PX-08（全データの削除）の Pro+ 側の口（HD-04b）：`resetAll`・`load` と `deleteAll` が見る PX-08 の印・OS の予約の全取り消しの口。
 * 設計書 `design/px07-08-hard-delete-design-2026-12.md` §3-6〜§3-10・§11・§12。偽のファイル・kv（`proplus-fault-io.mjs`）の上で試す。
 * 期待の表は設計書の文から独立に書く。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { makeFaultEnv, CRASH_MODES } from './proplus-fault-io.mjs';
import { V2 } from './proplus-v2-fixtures.mjs';
import { listSources } from './proplus-static-sources.mjs';

const E = await import('./proplus-engine-core.ts');
const C = await import('./proplus-storage-core.ts');
const M = await import('../hard-delete/marker-core.ts');
const { makeProPlusActions } = await import('./proplus-store-actions-core.ts');
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');
const { createTranslator } = await import('../../i18n/i18n-core.ts');

const tJa = createTranslator(DICTIONARIES, 'ja');
const DOC = 'file:///var/mobile/Containers/Data/Application/0000-AAAA/Documents/';
const L = C.makeNativeLayout(DOC);
const ATT = L.attachmentsDir;
const PX08 = M.ALL_DATA_DELETE_MARKER_KEY;
const PX06 = C.PROPLUS_KV_KEYS.deletePending;
const NKEY = C.PROPLUS_KV_KEYS.notifications;
const WKEY = C.PROPLUS_KV_KEYS.watchOps;
const AT = '2026-12-01T00:00:00.000Z';
const J = JSON.stringify;
const SIX = [L.v2.main, L.v2.tmp, L.v2.bak, L.v1.main, L.v1.tmp, L.v1.bak];
const ACCESS = ['hidden', 'upsell', 'read_only', 'full'];
const PORTS = ['cancelNotifications', 'cancelAllNotifications', 'replaceProjection', 'clearWatchData'];

const note = (id) => ({ id, createdAt: AT, updatedAt: AT, deletedAt: null, tripId: 1, eventId: null, title: id, body: 'b', pinned: false, sortKey: 1 });
const STATE = { ...V2.EMPTY_PROPLUS_STATE_V2, notes: [note('n1')] };
const V1TEXT = J({ version: 1, places: [], links: [], events: [] });
const OUTSIDE = { [`${DOC}SQLite/travelrate.db`]: 'DB', [`${DOC}photos/1.jpg`]: 'P1', [`${DOC}proplus/ai-consent-v1.json`]: 'C' };
const DATA = { [L.v2.main]: J(STATE), [L.v2.bak]: J(STATE), [L.v1.main]: V1TEXT, [`${ATT}a.pdf`]: 'AAA' };
const KV = { [NKEY]: J({ r1: { osId: 'os1', fireAt: AT } }), [WKEY]: '["op1"]' };

const marker = (stage, extra = {}) => J({ v: 1, startedAt: AT, stage, maxTripId: 3, maxHistoryId: 9, ...extra });
/** 印の状態：kv の値と、読み取りを失敗させるか。`holds` は設計書 §3-6 の「印が在る・読めない」 */
const MARKERS = {
  none: { raw: null, holds: false },
  requested: { raw: marker('requested'), holds: true },
  started: { raw: marker('started'), holds: true },
  garbled: { raw: 'zzz', holds: false },
  cancelled: { raw: M.CANCELLED_MARKER_VALUE, holds: false },
  badStage: { raw: marker('done'), holds: false },
  newer: { raw: marker('started', { v: 2 }), holds: false },
  unreadable: { raw: marker('started'), holds: true, unreadable: true },
};
const UNREADABLE = { op: 'kv.get', path: PX08 };

function mkEnv(m = MARKERS.none, { files = DATA, kv = KV } = {}) {
  const e = makeFaultEnv();
  for (const [p, t] of Object.entries({ ...OUTSIDE, ...files })) e.put(p, t);
  for (const [k, v] of Object.entries(kv)) e.kvStore.set(k, v);
  if (m.raw !== null) e.kvStore.set(PX08, m.raw);
  if (m.unreadable) e.st.sticky = [UNREADABLE];
  return e;
}

/** 4 つの口。`behave[name]` で 1 つの口の動きを差し替える。`null` は付けない */
function mkPorts(behave = {}) {
  const calls = [];
  const hooks = {};
  for (const name of PORTS) {
    if (behave[name] === null) continue;
    hooks[name] = async (arg) => {
      calls.push(name);
      await behave[name]?.(arg);
    };
  }
  return { hooks, calls };
}

function mkEngine(e, { access = 'full', hooks = mkPorts().hooks, io = e.io, kv = e.kv, hookTimeoutMs = 20 } = {}) {
  const engine = E.createProPlusEngine({
    io, kv, layout: L, attachmentsEnabled: true, now: () => new Date(e.st.nowMs), newId: () => 'new-id', getT: () => tJa, hooks, hookTimeoutMs,
  });
  engine.setAccess(access);
  return engine;
}

const addNote = (s) => ({ ok: true, state: { ...s, notes: [...s.notes, note('n2')] }, value: null });
const history = async () => ({ kind: 'ok', records: [] });
const noData = (e) => [...SIX, `${ATT}a.pdf`].filter((p) => e.files.has(p));
const outsideIntact = (e, tag) => { for (const [p, t] of Object.entries(OUTSIDE)) assert.equal(e.files.get(p)?.text, t, tag); };

/** 返らない壊れ方を、試験が固まる形でなく失敗にする */
function within(promise, tag) {
  let timer;
  const limit = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`返らない: ${tag}`)), 2000); });
  return Promise.race([promise, limit]).finally(() => clearTimeout(timer));
}

// ─── 印の状態 × 操作 ─────────────────────────────────────────────────────────────────

test('印の状態 × load・保存・deleteAll・purgeTrip：在る・読めない間は何も書かない。無い・形が違う・新しい版は今まで通り', async () => {
  for (const [name, m] of Object.entries(MARKERS)) {
    const e = mkEnv(m);
    const engine = mkEngine(e);
    const before = e.snap();
    await engine.load();
    const s = engine.getState();
    if (m.holds) {
      assert.deepEqual([s.status, s.loadStatus, s.blockedReason, s.data.notes.length], ['blocked', { status: 'blocked', reason: 'read_error' }, 'read_error', 0], name);
      assert.equal(e.st.log.some((l) => l.op === 'readText'), false, name);
      assert.equal((await engine.apply(addNote)).ok, false, name);
      assert.deepEqual(await engine.deleteAll({ confirmed: true }), { ok: false, reason: 'not_allowed' }, name);
      assert.equal((await engine.purgeTrip(1, history)).status, 'stopped', name);
      assert.equal((await engine.runCleanup({ force: true })).ran, false, name);
      assert.equal(e.st.muts.length, 0, name);
      assert.deepEqual(e.snap(), before, name);
    } else {
      assert.deepEqual([s.status, s.loadStatus.status, s.data.notes.length], ['ready', 'ok', 1], name);
      assert.equal((await engine.apply(addNote)).ok, true, name);
      assert.equal((await engine.purgeTrip(1, history)).status, 'done', name);
      assert.deepEqual(await engine.deleteAll({ confirmed: true }), { ok: true }, name);
      assert.deepEqual(noData(e), [], name);
    }
    assert.equal(e.kvStore.get(PX08) ?? null, m.raw, `${name}: PX-08 の印には触れない`);
  }
});

test('印の状態 × resetAll：通るのは started の正しい印だけ。ほかは何も書かない・消さない', async () => {
  const want = { none: 'not_marked', requested: 'not_marked', started: null, garbled: 'not_marked', cancelled: 'not_marked', badStage: 'not_marked', newer: 'not_marked', unreadable: 'marker_unreadable' };
  for (const [name, m] of Object.entries(MARKERS)) {
    for (const loadFirst of [false, true]) {
      const e = mkEnv(m);
      const engine = mkEngine(e);
      if (loadFirst) await engine.load();
      const before = e.snap();
      const muts = e.st.muts.length;
      const state = engine.getState();
      const r = await engine.resetAll({ confirmed: true });
      if (want[name] === null) {
        assert.deepEqual(r, { status: 'done', notAttached: [] }, name);
        assert.deepEqual(noData(e), [], name);
      } else {
        assert.deepEqual([r.status, r.reason], ['failed', want[name]], name);
        assert.equal(e.st.muts.length, muts, name);
        assert.deepEqual(e.snap(), before, name);
        assert.equal(engine.getState(), state, name);
      }
    }
  }
});

test('印の読み取りが返らない：load は blocked・deleteAll は断る・resetAll は marker_unreadable（列は止まらない）', async () => {
  const e = mkEnv(MARKERS.none);
  const kv = { ...e.kv, get: (k) => (k === PX08 ? new Promise(() => {}) : e.kv.get(k)) };
  const engine = mkEngine(e, { kv });
  await within(engine.load(), 'load');
  assert.equal(engine.getState().blockedReason, 'read_error');
  assert.deepEqual(await within(engine.deleteAll({ confirmed: true }), 'deleteAll'), { ok: false, reason: 'not_allowed' });
  assert.equal((await within(engine.resetAll({ confirmed: true }), 'resetAll')).reason, 'marker_unreadable');
  assert.equal(e.st.muts.length, 0);
});

test('印が在る間は PX-06 の続きも流さない。印が消えれば、同じ engine の読み直しで戻る（永久に止まらない）', async () => {
  for (const px06 of [false, true]) {
    for (const name of ['started', 'unreadable']) {
      const e = mkEnv(MARKERS[name], { kv: px06 ? { ...KV, [PX06]: J({ startedAt: AT }) } : KV });
      const { hooks, calls } = mkPorts();
      const engine = mkEngine(e, { hooks });
      await engine.load();
      await engine.load(); // 読み直しても、印が在る間は同じ
      assert.equal(engine.getState().blockedReason, 'read_error');
      assert.equal(e.st.muts.length, 0);
      assert.deepEqual(calls, []);
      e.st.sticky = [];
      e.kvStore.delete(PX08);
      await engine.load();
      assert.equal(engine.getState().loadStatus.status, px06 ? 'empty' : 'ok', `${name}/${px06}`);
      assert.equal((await engine.apply(addNote)).ok, true);
    }
  }
});

test('読み込みの後に印が現れた：deleteAll は断る・状態は変えない。保存の結果が分からない時の読み直しは blocked にする', async () => {
  const e = mkEnv();
  const engine = mkEngine(e);
  await engine.load();
  e.kvStore.set(PX08, marker('requested'));
  const state = engine.getState();
  e.resetCount();
  assert.deepEqual(await engine.deleteAll({ confirmed: true }), { ok: false, reason: 'not_allowed' });
  assert.equal(e.st.muts.length, 0);
  assert.equal(engine.getState(), state);
  // 保存の④が失敗し、その後の確かめも読めない → saveUnknown
  e.st.faults = [{ op: 'move', nth: 2, mode: 'throw-before' }, { op: 'readText', nth: 2, mode: 'throw-before' }];
  await engine.apply(addNote);
  assert.equal(engine.getState().saveUnknown, true);
  e.revive();
  await engine.load();
  assert.deepEqual([engine.getState().status, engine.getState().data.notes.length], ['blocked', 0]);
  e.kvStore.delete(PX08);
  await engine.load();
  assert.deepEqual([engine.getState().loadStatus.status, engine.getState().saveUnknown], ['ok', false]);
});

test('load と resetAll が同時：列の順。load は blocked になり、resetAll が消す', async () => {
  for (const order of ['load-first', 'reset-first']) {
    const e = mkEnv(MARKERS.started);
    const engine = mkEngine(e);
    const ops = order === 'load-first'
      ? [engine.load(), engine.resetAll({ confirmed: true })]
      : [engine.resetAll({ confirmed: true }), engine.load()];
    const results = await Promise.all(ops);
    assert.equal(results.find((r) => r)?.status, 'done', order);
    assert.deepEqual(noData(e), [], order);
    assert.equal((await engine.apply(addNote)).ok, false, order);
    assert.equal(noData(e).length, 0, order);
  }
});

// ─── resetAll ───────────────────────────────────────────────────────────────────────

test('resetAll は列に載る：前の仕事（保存・deleteAll・PX-06 の続き）が途中で止まっている間は何にも触れず、後ろの保存は断られる', async () => {
  for (const before of ['save', 'deleteAll', 'resume']) {
    const e = mkEnv(MARKERS.none, { kv: before === 'resume' ? { ...KV, [PX06]: J({ startedAt: AT }) } : KV });
    let holding = false;
    let release;
    let reached;
    const gate = new Promise((res) => { release = res; });
    const stuck = new Promise((res) => { reached = res; });
    const hold = async (at) => { if (holding && at) { holding = false; reached(); await gate; } };
    const io = {
      ...e.io,
      move: async (from, to) => { await hold(before === 'save' && to === L.v2.main); return e.io.move(from, to); },
      remove: async (p) => { await hold(before !== 'save' && p === L.v2.main); return e.io.remove(p); },
    };
    const engine = mkEngine(e, { io });
    if (before !== 'resume') await engine.load();
    holding = true;
    const first = before === 'save' ? engine.apply(addNote) : before === 'deleteAll' ? engine.deleteAll({ confirmed: true }) : engine.load();
    await stuck;
    e.kvStore.set(PX08, marker('started'));
    const calls = e.st.n;
    const reset = engine.resetAll({ confirmed: true });
    const late = engine.apply(addNote);
    await new Promise((res) => setTimeout(res, 30));
    assert.equal(e.st.n, calls, `${before}: 止まっている間に触れた`);
    release();
    await first;
    assert.equal((await reset).status, 'done', before);
    assert.equal((await late).ok, false, before);
    assert.deepEqual(noData(e), [], before);
  }
});


test('resetAll は権利と読み込みの状態に依らない。6 ファイル・添付・対応表・PX-06 の印が無くなり、PX-08 の印と外の物は残る。状態は idle', async () => {
  const starts = {
    ok: DATA, empty: {}, invalid: { [L.v2.main]: '{x', [`${ATT}a.pdf`]: 'AAA' }, 'v1 だけ': { [L.v1.main]: V1TEXT }, 'tmp が壊れ': { [L.v2.tmp]: '{x' },
  };
  for (const access of ACCESS) {
    for (const [name, files] of Object.entries(starts)) {
      const e = mkEnv(MARKERS.started, { files });
      const engine = mkEngine(e, { access });
      assert.deepEqual(await engine.resetAll({ confirmed: true }), { status: 'done', notAttached: [] }, `${access}/${name}`);
      assert.deepEqual(noData(e), [], name);
      assert.deepEqual([...e.kvStore.keys()], [PX08], name);
      outsideIntact(e, name);
      const s = engine.getState();
      assert.deepEqual([s.status, s.loadStatus.status, s.data.notes.length, s.access, s.filesPresent], ['idle', 'loading', 0, access, false], name);
    }
  }
});

test('resetAll：読み込み済みの engine は読み込み前へ戻り、古いメモリを書き戻せない。印が消えた後の load は empty で書ける', async () => {
  const e = mkEnv();
  const engine = mkEngine(e);
  await engine.load();
  e.kvStore.set(PX08, marker('started'));
  assert.equal((await engine.resetAll({ confirmed: true })).status, 'done');
  assert.equal((await engine.apply(addNote)).ok, false);
  assert.deepEqual(noData(e), []);
  e.kvStore.delete(PX08);
  await engine.load();
  assert.equal(engine.getState().loadStatus.status, 'empty');
  assert.equal((await engine.apply(addNote)).ok, true);
});

test('resetAll：確認が無い呼び出しは動かない。store の口は引数をそのまま渡す', async () => {
  const e = mkEnv(MARKERS.started);
  const actions = makeProPlusActions(mkEngine(e));
  for (const arg of [undefined, null, {}, { confirmed: false }, { confirmed: 'yes' }]) {
    assert.deepEqual(await actions.resetAllData(arg), { status: 'failed', reason: 'not_confirmed', error: undefined }, J(arg) ?? 'undefined');
  }
  assert.equal(e.st.n, 0);
  assert.equal((await actions.resetAllData({ confirmed: true })).status, 'done');
});

test('resetAll：新しい版のファイルが 6 つのどれかに在れば何も消さない（ほかのファイルが読めなくても）。読めないだけなら進む', async () => {
  const newer = J({ ...STATE, version: 9 });
  for (const p of SIX) {
    for (const unreadableOther of [false, true]) {
      const other = p === L.v2.main ? L.v2.bak : L.v2.main;
      const e = mkEnv(MARKERS.started, { files: { ...DATA, [p]: newer } });
      if (unreadableOther) e.st.sticky = [{ op: 'readText', path: other }];
      const before = e.snap();
      const r = await mkEngine(e).resetAll({ confirmed: true });
      assert.deepEqual([r.status, r.reason], ['failed', 'newer_version'], `${p}/${unreadableOther}`);
      assert.equal(e.st.muts.length, 0);
      assert.deepEqual(e.snap(), before);
    }
  }
  const e = mkEnv(MARKERS.started);
  e.st.sticky = SIX.map((path) => ({ op: 'readText', path }));
  assert.equal((await mkEngine(e).resetAll({ confirmed: true })).status, 'done');
  assert.deepEqual(noData(e), []);
});

test('resetAll：付いていない口は「成功」に混ぜず notAttached で返す', async () => {
  for (const missing of [...PORTS.map((p) => [p]), PORTS]) {
    const e = mkEnv(MARKERS.started);
    const { hooks } = mkPorts(Object.fromEntries(missing.map((p) => [p, null])));
    assert.deepEqual(await mkEngine(e, { hooks }).resetAll({ confirmed: true }), { status: 'done', notAttached: missing }, missing.join());
  }
});

const LEFT = {
  cancelNotifications: ['notifications', 'projection', 'watch'],
  cancelAllNotifications: ['notifications', 'projection', 'watch'],
  replaceProjection: ['projection', 'watch'],
  clearWatchData: ['watch'],
};

test('resetAll：口が投げる・返らないと derived_left（残りの種類つき）。PX-06 の印が残り、門の後の load が続きを流す', async () => {
  const faults = { throws: async () => { throw new Error('os'); }, hangs: () => new Promise(() => {}) };
  for (const port of PORTS) {
    for (const [kind, fault] of Object.entries(faults)) {
      const tag = `${port}/${kind}`;
      let broken = true;
      const e = mkEnv(MARKERS.started);
      // 1件ずつの取り消しは、全部の取り消しの口が無い時だけ削除を止める（W-16b の (a)。在る時は下の試験）
      const without = port === 'cancelNotifications' ? { cancelAllNotifications: null } : {};
      const { hooks } = mkPorts({ ...without, [port]: () => (broken ? fault() : undefined) });
      const r = await within(mkEngine(e, { hooks }).resetAll({ confirmed: true }), tag);
      assert.deepEqual([r.status, r.left], ['derived_left', LEFT[port]], tag);
      assert.equal(r.error instanceof E.ProPlusHookTimeoutError, kind === 'hangs', tag);
      assert.deepEqual(noData(e), [], tag);
      assert.equal(e.kvStore.has(PX06), true, tag);
      assert.equal(e.kvStore.has(NKEY), LEFT[port].includes('notifications'), tag);

      // 門が PX-08 の印を消して開く。口が直らない間は書けず、直れば続きが終わって書ける
      e.kvStore.delete(PX08);
      const engine = mkEngine(e, { hooks });
      await engine.load();
      assert.deepEqual([engine.getState().deleteIncomplete, (await engine.apply(addNote)).ok], [true, false], tag);
      broken = false;
      const next = mkEngine(e, { hooks });
      await next.load();
      assert.deepEqual([next.getState().loadStatus.status, next.getState().deleteIncomplete, (await next.apply(addNote)).ok], ['empty', false, true], tag);
      assert.equal(e.kvStore.has(PX06), false, tag);
    }
  }
});

test('resetAll：全部の取り消しの口が在れば、1件ずつの取り消しが投げる・返らなくても done（W-16b の (a)）', async () => {
  for (const fault of [async () => { throw new Error('os'); }, () => new Promise(() => {})]) {
    const e = mkEnv(MARKERS.started);
    const { hooks } = mkPorts({ cancelNotifications: fault });
    assert.equal((await within(mkEngine(e, { hooks }).resetAll({ confirmed: true }), 'all')).status, 'done');
    assert.deepEqual([e.kvStore.has(NKEY), e.kvStore.has(PX06)], [false, false]);
  }
});

test('OS の予約の全取り消し：対応表が壊れていても呼ぶ。対応表を消す前に呼ぶ。PX-06 の削除と起動の続きでも呼び、失敗すれば印が残る', async () => {
  for (const kvNotifications of ['zzz', undefined, KV[NKEY]]) {
    const e = mkEnv(MARKERS.started, { kv: kvNotifications === undefined ? {} : { [NKEY]: kvNotifications } });
    let mapAtCall = 'not called';
    const { hooks } = mkPorts({ cancelAllNotifications: () => { mapAtCall = e.kvStore.get(NKEY); } });
    assert.equal((await mkEngine(e, { hooks }).resetAll({ confirmed: true })).status, 'done');
    assert.equal(mapAtCall, kvNotifications);
  }
  const hang = () => new Promise(() => {});
  for (const path of ['deleteAll', 'resume']) {
    const e = mkEnv(MARKERS.none, { kv: path === 'resume' ? { ...KV, [PX06]: J({ startedAt: AT }) } : KV });
    const { hooks, calls } = mkPorts({ cancelAllNotifications: hang });
    const engine = mkEngine(e, { hooks });
    await within(engine.load(), path);
    if (path === 'deleteAll') assert.deepEqual(await within(engine.deleteAll({ confirmed: true }), path), { ok: false, reason: 'failed' });
    assert.ok(calls.includes('cancelAllNotifications'), path);
    assert.deepEqual([engine.getState().deleteIncomplete, e.kvStore.has(PX06), e.kvStore.has(NKEY)], [true, true, true], path);
  }
  const e = mkEnv();
  const run = (hooks) => C.runProPlusDeleteSteps({ io: e.io, kv: e.kv, layout: L, access: 'full', now: () => new Date(e.st.nowMs), hooks });
  assert.deepEqual(await run(mkPorts().hooks), { osReservations: 'cancelled' });
  assert.deepEqual(await run({}), { osReservations: 'not_attached' });
  await assert.rejects(run({ cancelAllNotifications: async () => { throw new Error('os'); } }), /os/);
});

// ─── 落ちる・投げる・効いたのに投げる・返らない ─────────────────────────────────────────

/** 結果の言い分が、端末の状態と合っている */
function assertHonest(e, r, tag) {
  outsideIntact(e, tag);
  if (r.status === 'done') {
    assert.deepEqual(noData(e), [], tag);
    assert.equal(e.kvStore.has(PX06), false, tag);
  } else if (r.status === 'derived_left') {
    assert.deepEqual(noData(e), [], tag);
    assert.equal(e.kvStore.has(PX06), true, tag);
    assert.ok(r.left.length > 0, tag);
  }
  assert.equal(e.kvStore.get(PX08), MARKERS.started.raw, tag);
}

/** 次の起動：門が同じ印でもう一度流し（手順 4 は何度でも）、印を消した後の読み込みが empty で書ける */
async function assertRecovers(e, tag) {
  e.revive();
  const again = await mkEngine(e).resetAll({ confirmed: true });
  assert.deepEqual(again, { status: 'done', notAttached: [] }, tag);
  assertHonest(e, again, tag);
  e.kvStore.delete(PX08);
  const engine = mkEngine(e);
  await engine.load();
  assert.deepEqual([engine.getState().loadStatus.status, (await engine.apply(addNote)).ok], ['empty', true], tag);
}

/** 始めの確かめより後の起動では、PX-08 の印が在る間は何も書かない */
async function assertBootHeld(e, tag) {
  const c = e.clone();
  const engine = mkEngine(c);
  await engine.load();
  assert.equal(engine.getState().blockedReason, 'read_error', tag);
  assert.equal(c.st.muts.length, 0, tag);
}

async function callCount() {
  const e = mkEnv(MARKERS.started);
  await mkEngine(e).resetAll({ confirmed: true });
  return e.st.log.map((l) => l.op);
}

test('resetAll の全部の呼び出しに、前で落ちる・後で落ちる・途中で落ちる・投げる・効いたのに投げるを入れる。嘘を言わず、次の起動で終わる', async () => {
  const ops = await callCount();
  assert.ok(ops.length > 20 && ops.includes('kv.set') && ops.includes('remove'));
  const seen = new Set();
  for (let at = 1; at <= ops.length; at++) {
    for (const mode of [...CRASH_MODES, 'throw-before', 'throw-after', 'throw-torn']) {
      const tag = `${at} ${ops[at - 1]} ${mode}`;
      const e = mkEnv(MARKERS.started);
      e.st.fault = { at, mode };
      const r = await mkEngine(e).resetAll({ confirmed: true }).catch((error) => ({ status: 'threw', error }));
      assert.notEqual(r.status, 'threw', tag);
      seen.add(r.status === 'failed' ? r.reason : r.status);
      if (mode.startsWith('crash')) {
        e.revive();
        outsideIntact(e, tag);
        await assertBootHeld(e, tag);
      } else {
        assertHonest(e, r, tag);
      }
      await assertRecovers(e, tag);
    }
  }
  for (const k of ['done', 'derived_left', 'files_left', 'marker_unreadable']) assert.ok(seen.has(k), `${k} が 1 度も出ない：${[...seen]}`);
});

test('resetAll：削除が黙って効かない時は files_left。PX-06 の印を読めない時は incomplete', async () => {
  for (const target of [...SIX, ATT]) {
    const e = mkEnv(MARKERS.started, { files: { ...DATA, [L.v2.tmp]: J(STATE), [L.v1.tmp]: V1TEXT, [L.v1.bak]: V1TEXT } });
    const io = { ...e.io, remove: async (p) => { if (p !== target) await e.io.remove(p); } };
    const r = await mkEngine(e, { io }).resetAll({ confirmed: true });
    assert.deepEqual([r.status, r.reason], ['failed', 'files_left'], target);
    assert.equal(e.kvStore.has(PX06), true, `${target}: 印を残す`);
  }
  const e = mkEnv(MARKERS.started);
  let written = false;
  const kv = {
    ...e.kv,
    set: async (k, v) => { await e.kv.set(k, v); if (k === PX06) written = true; },
    get: async (k) => { if (k === PX06 && written) throw new Error('EIO'); return e.kv.get(k); },
  };
  const r = await mkEngine(e, { kv }).resetAll({ confirmed: true });
  assert.deepEqual([r.status, r.reason], ['failed', 'incomplete']);
});

test('resetAll：PX-06 の印を書けなければ何も消さない（marker_failed・marker_unsettled）', async () => {
  for (const [reason, sticky] of [['marker_failed', [{ op: 'kv.set' }]], ['marker_unsettled', [{ op: 'kv.set' }, { op: 'kv.get', path: PX06 }]]]) {
    const e = mkEnv(MARKERS.started);
    e.st.sticky = sticky;
    const r = await mkEngine(e).resetAll({ confirmed: true });
    assert.deepEqual([r.status, r.reason], ['failed', reason]);
    assert.deepEqual(noData(e).sort(), Object.keys(DATA).sort());
  }
});

test('resetAll：どの呼び出しが返らなくても（効く前・効いた後）、次の起動でやり直せば終わる', async () => {
  const count = (await callCount()).length;
  let hung = 0;
  for (let at = 1; at <= count; at++) {
    for (const after of [false, true]) {
      const tag = `${at}/${after ? '効いた後' : '前'}`;
      const e = mkEnv(MARKERS.started);
      let n = 0;
      let reached;
      const stuck = new Promise((res) => { reached = res; });
      const wrap = (port) => Object.fromEntries(Object.entries(port).map(([name, fn]) => [name, async (...args) => {
        if (++n !== at) return fn(...args);
        if (after) await fn(...args);
        hung++;
        reached('stuck');
        return new Promise(() => {});
      }]));
      // 印の読み取りだけは時間の上限があるので返る。ほかは返らないまま（門が 30 秒で画面を出し、利用者が開き直す）
      const first = mkEngine(e, { io: wrap(e.io), kv: wrap(e.kv) }).resetAll({ confirmed: true });
      const winner = await Promise.race([first, stuck]);
      if (winner !== 'stuck') assertHonest(e, winner, tag);
      await assertBootHeld(e, tag);
      await assertRecovers(e, tag);
    }
  }
  assert.equal(hung, count * 2);
});

test('resetAll：PX-06 の印の書き込みが黙って効かず、口も失敗する → derived_left と言わない（incomplete）', async () => {
  const e = mkEnv(MARKERS.started);
  const kv = { ...e.kv, set: async (k, v) => { if (k !== PX06) await e.kv.set(k, v); } };
  const { hooks } = mkPorts({ replaceProjection: async () => { throw new Error('os'); } });
  const r = await mkEngine(e, { kv, hooks }).resetAll({ confirmed: true });
  assert.deepEqual([r.status, r.reason], ['failed', 'incomplete']);
});

test('resetAll：最初の削除の時点で、engine の状態は読み込み前に戻っている（中身も空）', async () => {
  const back = { status: 'idle', loadStatus: { status: 'loading' }, blockedReason: null, data: V2.EMPTY_PROPLUS_STATE_V2, deleteIncomplete: false, saveUnknown: false, filesPresent: false, source: null, access: 'full' };
  for (const before of ['読み込み済み', '保存の結果が不明', '削除の途中', '後ろに読み込み']) {
    const e = mkEnv(before === '後ろに読み込み' ? MARKERS.started : MARKERS.none);
    let seen = null;
    let during;
    let engine;
    let later;
    const io = {
      ...e.io,
      remove: async (p) => {
        if (during && seen === null) seen = engine.getState();
        return e.io.remove(p);
      },
    };
    const { hooks } = mkPorts({ clearWatchData: async () => { if (!during) throw new Error('os'); } });
    engine = mkEngine(e, { io, hooks });
    if (before !== '後ろに読み込み') {
      await engine.load();
      if (before === '保存の結果が不明') {
        e.st.faults = [{ op: 'move', nth: 2, mode: 'throw-before' }, { op: 'readText', nth: 2, mode: 'throw-before' }];
        e.resetCount();
        await engine.apply(addNote);
        assert.equal(engine.getState().saveUnknown, true);
        e.revive();
      }
      if (before === '削除の途中') {
        assert.deepEqual(await engine.deleteAll({ confirmed: true }), { ok: false, reason: 'failed' });
        assert.equal(engine.getState().deleteIncomplete, true);
      }
      e.kvStore.set(PX08, marker('started'));
    }
    during = true;
    const reset = engine.resetAll({ confirmed: true });
    if (before === '後ろに読み込み') later = engine.load();
    assert.equal((await reset).status, 'done', before);
    // 後ろに読み込みが並んでいる間は `loading` のまま（`idle` にすると、もう 1 本の読み込みが始まる）
    assert.deepEqual(seen, before === '後ろに読み込み' ? { ...back, status: 'loading' } : back, before);
    await later;
  }
});

test('deleteAll：新しい版のファイルが 6 つのどれかに在れば、ほかのファイルが読めなくても何も書かない・消さない', async () => {
  const newer = J({ ...STATE, version: 9 });
  const full = { ...DATA, [L.v2.tmp]: J(STATE), [L.v1.tmp]: V1TEXT, [L.v1.bak]: V1TEXT };
  for (const p of SIX) {
    for (const other of SIX.filter((x) => x !== p)) {
      const e = mkEnv(MARKERS.none, { files: { ...full, [p]: newer } });
      const engine = mkEngine(e);
      await engine.load();
      e.st.sticky = [{ op: 'readText', path: other }];
      e.resetCount();
      const before = e.snap();
      assert.deepEqual(await engine.deleteAll({ confirmed: true }), { ok: false, reason: 'newer_version' }, `${p} / ${other}`);
      assert.equal(e.st.muts.length, 0, `${p} / ${other}`);
      assert.deepEqual(e.snap(), before);
    }
  }
});

test('PX-06：削除が黙って効かない・無いと確かめられない時は成功と言わず、印を残す。起動の続きも同じ。直れば終わる', async () => {
  const full = { ...DATA, [L.v2.tmp]: J(STATE), [L.v1.tmp]: V1TEXT, [L.v1.bak]: V1TEXT };
  const faults = [...[...SIX, ATT].map((t) => ['黙って効かない', t]), ['exists が投げる', L.v2.main], ['listDir が投げる', ATT]];
  for (const [kind, target] of faults) {
    for (const path of ['deleteAll', 'resume']) {
      const tag = `${kind}/${target}/${path}`;
      const e = mkEnv(MARKERS.none, { files: full, kv: path === 'resume' ? { ...KV, [PX06]: J({ startedAt: AT }) } : KV });
      let broken = true;
      let removed = false;
      const io = {
        ...e.io,
        remove: async (p) => { if (p === ATT) removed = true; if (!(broken && kind === '黙って効かない' && p === target)) await e.io.remove(p); },
        // 削除の後の確かめだけを失敗させる（添付のフォルダーを消した後）
        exists: async (p) => { if (broken && removed && kind === 'exists が投げる' && p === target) throw new Error('EIO'); return e.io.exists(p); },
        listDir: async (p) => { if (broken && removed && kind === 'listDir が投げる' && p === target) throw new Error('EIO'); return e.io.listDir(p); },
      };
      const engine = mkEngine(e, { io });
      await engine.load();
      if (path === 'deleteAll') assert.deepEqual(await engine.deleteAll({ confirmed: true }), { ok: false, reason: 'failed' }, tag);
      assert.deepEqual([engine.getState().deleteIncomplete, e.kvStore.has(PX06)], [true, true], tag);
      assert.equal((await engine.apply(addNote)).ok, false, tag);
      broken = false;
      const next = mkEngine(e, { io });
      await next.load();
      assert.deepEqual([next.getState().loadStatus.status, next.getState().deleteIncomplete, e.kvStore.has(PX06)], ['empty', false, false], tag);
      assert.deepEqual(noData(e), [], tag);
    }
  }
});

// ─── 印が無い時の PX-06 は今まで通り ─────────────────────────────────────────────────

test('PX-06：印が無い時の書き込みの列は今まで通り（口を付けない時）', async () => {
  const e = mkEnv();
  const engine = mkEngine(e, { hooks: {} });
  await engine.load();
  e.resetCount();
  assert.deepEqual(await engine.deleteAll({ confirmed: true }), { ok: true });
  assert.deepEqual(e.st.muts.map((m) => `${m.op} ${m.args[0]}`), [
    `kv.set ${PX06}`,
    ...[L.v1.tmp, L.v1.bak, L.v1.main, L.v2.tmp, L.v2.bak, L.v2.main, ATT].map((p) => `remove ${p}`),
    `kv.remove ${NKEY}`, `kv.remove ${WKEY}`, `kv.remove ${PX06}`,
  ]);
});

// ─── 静的 ───────────────────────────────────────────────────────────────────────────

test('静的（I-13）：resetAll・resetAllData の語が在るのは engine と store の配線だけ（HD-06 の実体を足す時にここへ加える）', () => {
  const files = (re) => listSources().filter((f) => re.test(f.code)).map((f) => f.path).sort();
  assert.deepEqual(files(/\bresetAll\b/), ['src/lib/proplus/proplus-engine-core.ts', 'src/lib/proplus/proplus-store-actions-core.ts']);
  assert.deepEqual(files(/\bresetAllData\b/), [
    'src/lib/hard-delete/all-delete.native.ts', 'src/lib/hard-delete/all-delete.ts', 'src/lib/proplus/proplus-store-actions-core.ts', 'src/stores/proplus-store.ts',
  ]);
});
