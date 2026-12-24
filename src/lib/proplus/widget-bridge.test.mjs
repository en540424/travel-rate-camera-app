/**
 * ウィジェット・Watch の橋渡し（W-19・AW-04・pp12-16 §3-4・§3-5・§6-1）。本物の `widget-bridge.ts` と射影の core・engine を、偽の `expo-file-system` と偽の native で動かす。
 * 見るのは：動かない環境で0回／同じ中身なら書かない／期限の延び方／置き換えの途中の失敗／`ops/` の反映と重複／全データの削除／大きさ・旅行の混ざり。
 * 実機の App Group・WidgetKit・WatchConnectivity は見ない。
 */
/* global Buffer */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { load } from '../../../tools/test-helpers/mini-render.mjs';
import { createFakeEnv } from './proplus-fake-io.mjs';
import { createCompanionWorld } from './widget-bridge-fakes.mjs';

const E = await import('./proplus-engine-core.ts'); // 解決フックは fakes が登録する
const C = await import('./proplus-storage-core.ts');
const Perm = await import('./proplus-permissions-core.ts');
const V2 = await import('./proplus-v2-core.ts');
const { APPLE_COMPANION, APPLE_COMPANION_NATIVE: N } = await import('../../config/apple-companion.ts');
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');
const { createTranslator } = await import('../../i18n/i18n-core.ts');

const tJa = createTranslator(DICTIONARIES, 'ja');
const NOW = Date.parse('2026-12-20T03:00:00.000Z');
const DAY = 86_400_000;
const FILE = `grp/${N.widgetFile}`;
const T0 = '2026-12-01T00:00:00.000Z';
const item = (id, over = {}) => ({
  id, createdAt: T0, updatedAt: T0, deletedAt: null, listKind: 'packing', tripId: 1, title: `TITLE-${id}`, quantity: null, category: 'documents', phase: null,
  checked: false, checkedAt: null, checkChangedAt: null, placeId: null, memo: '', sortKey: 1, sourceItemId: null, ...over,
});
const stateOf = (items) => ({ ...V2.EMPTY_PROPLUS_STATE_V2, listItems: items });
const TRIP = { id: 1, name: 'Paris', startDate: '2026-12-18', endDate: '2026-12-25' };
const facts = (over = {}) => ({
  access: 'full', loadStatus: { status: 'ok' }, state: stateOf([item('a')]), trip: TRIP, tz: 'Europe/Paris', endedTripIds: new Set(), entitlementExpiresAt: null, ...over,
});
const locked = (over = {}) => facts({ access: 'read_only', ...over });
const op = (over = {}) => ({ opId: 'o1', kind: 'check_list_item', targetId: 'a', at: '2026-12-19T10:00:00Z', deviceId: 'watch-1', ...over });
const flush = () => new Promise((r) => setImmediate(r));

function setup(t, opts) {
  t.mock.timers.enable({ apis: ['Date'], now: NOW });
  const w = createCompanionWorld(load, opts);
  const env = createFakeEnv();
  const bridge = w.module().appleCompanion();
  const publish = async (f = facts()) => {
    await bridge.publish(env.kv, async () => f);
    await flush();
  };
  return { ...w, env, bridge, publish, at: (ms) => t.mock.timers.setTime(ms) };
}
const snapshot = (w, path = FILE) => JSON.parse(w.files.get(path));

test('iOS 以外・module が無い・App Group が無い時は null（ファイル・native の呼び出しが0回。iOS 以外と module 無しでは本体も expo-file-system も読み込まない）', (t) => {
  for (const opts of [{ os: 'android' }, { os: 'web' }, { native: null }, { containers: {} }]) {
    const w = createCompanionWorld(load, opts);
    assert.equal(w.module().appleCompanion(), null, JSON.stringify(opts));
    assert.deepEqual(w.log, []);
    assert.equal(w.calls.fileSystem, opts.containers ? 1 : 0);
    assert.equal(w.calls.runtime, opts.containers ? 1 : 0);
    if (opts.os) assert.equal(w.calls.requireModule, 0, 'iOS 以外は module も探さない');
    if (opts.native === null) assert.equal(w.calls.containers, 0, 'module が無ければ共有の場所も見ない');
  }
});

test('射影を書く：.tmp から置き換える・ウィジェットの読み直し・Watch の context。同じ内容なら、時計が進んでも書かない・送らない', async (t) => {
  const w = setup(t);
  await w.publish();
  assert.deepEqual(w.log, [`write ${FILE}.tmp`, `move ${FILE}.tmp -> ${FILE}`]);
  assert.equal(snapshot(w).locked, false);
  assert.equal(snapshot(w).packing.items[0].title, 'TITLE-a');
  assert.equal(snapshot(w).variant, 'prod');
  assert.deepEqual(w.calls.reload, [undefined]);
  assert.equal(w.calls.watch.length, 1);
  w.at(NOW + 3_600_000);
  w.log.length = 0;
  await w.publish();
  assert.deepEqual(w.log, []);
  assert.equal(w.calls.reload.length, 1);
  assert.equal(w.calls.watch.length, 1);
});

test('有効期限：日付が変われば書き直して延ばす。権利の期限で決まる時は、値が変わった時だけ', async (t) => {
  const w = setup(t);
  const state = stateOf([item('a')]);
  await w.publish(facts({ state }));
  w.at(NOW + DAY);
  await w.publish(facts({ state }));
  assert.equal(snapshot(w).validUntil, new Date(NOW + DAY + APPLE_COMPANION.projectionMaxAgeDays * DAY).toISOString());
  assert.equal(w.calls.watch.length, 2);

  const expires = new Date(NOW + 3 * DAY).toISOString();
  await w.publish(facts({ state, entitlementExpiresAt: expires }));
  assert.equal(snapshot(w).validUntil, expires);
  w.log.length = 0;
  await w.publish(facts({ state, entitlementExpiresAt: expires }));
  assert.deepEqual(w.log, []);
  const shorter = new Date(NOW + 2 * DAY).toISOString();
  await w.publish(facts({ state, entitlementExpiresAt: shorter }));
  assert.equal(snapshot(w).validUntil, shorter);
});

test('中身だけの変化は B・C を読み直す。言語・プランの変化は全部', async (t) => {
  const w = setup(t);
  await w.publish();
  await w.publish(facts({ state: stateOf([item('a', { title: 'x' })]) }));
  assert.deepEqual(w.calls.reload.at(-1), [...N.contentWidgetKinds]);
  w.lang.value = 'en';
  await w.publish(facts({ state: stateOf([item('a', { title: 'x' })]) }));
  assert.equal(w.calls.reload.at(-1), undefined);
  assert.equal(snapshot(w).lang, 'en');
  await w.publish(locked());
  assert.equal(w.calls.reload.at(-1), undefined);
});

test('full でなくなったら locked を書く（読み込みに依らない・題名が1つも無い）。full で blocked・読み込み中は前の射影を残す', async (t) => {
  const w = setup(t);
  await w.publish();
  const full = w.files.get(FILE);
  for (const loadStatus of [{ status: 'loading' }, { status: 'blocked', reason: 'read_error' }]) {
    await w.publish(facts({ loadStatus, state: stateOf([]) }));
    assert.equal(w.files.get(FILE), full);
  }
  assert.equal(w.calls.watch.length, 1);
  await w.publish(locked({ loadStatus: { status: 'loading' } }));
  assert.equal(snapshot(w).locked, true);
  assert.ok(!w.files.get(FILE).includes('TITLE-a'));
  assert.ok(!w.calls.watch.at(-1).includes('TITLE-a'));
});

test('材料が分からない（null・読み取りの失敗）時は何も書かない', async (t) => {
  const w = setup(t);
  await w.bridge.publish(w.env.kv, async () => null);
  await w.bridge.publish(w.env.kv, async () => { throw new Error('db'); });
  assert.deepEqual(w.log, []);
  assert.equal(w.calls.watch.length, 0);
});

test('置き換えの途中で失敗しても、壊れた本体を残さない。次の契機で書き直し、残った .tmp は使わない', async (t) => {
  const w = setup(t);
  await w.publish();
  w.fail.move = true;
  await w.publish(locked());
  assert.equal(w.files.has(FILE), false, '消してから移すので本体は無くなり得る（半端な内容は残らない）');
  assert.equal(snapshot(w, `${FILE}.tmp`).locked, true);
  assert.equal(w.calls.reload.length, 2, 'locked を書けない時は、本体が無い事を読み直させる');
  w.fail.move = false;
  await w.publish(locked());
  assert.equal(snapshot(w).locked, true);
  assert.equal(w.files.has(`${FILE}.tmp`), false);
});

test('ウィジェットの書き込みが失敗しても、Watch へは送る', async (t) => {
  const w = setup(t);
  w.fail.write = true;
  await w.publish();
  assert.equal(w.files.has(FILE), false);
  assert.equal(w.calls.watch.length, 1);
});

test('Watch：`sent` でなければ次の契機で送り直す', async (t) => {
  const w = setup(t);
  w.reply.value = 'inactive';
  await w.publish();
  await w.publish();
  assert.equal(w.calls.watch.length, 2);
  w.reply.value = 'sent';
  await w.publish();
  await w.publish();
  assert.equal(w.calls.watch.length, 3);
});

test('大きさの上限と、別の旅行の物が混ざらない事', async (t) => {
  const w = setup(t);
  const many = [];
  for (let i = 0; i < 400; i++) many.push(item(`p${i}`, { title: 'あ'.repeat(80) }), item(`s${i}`, { listKind: 'shopping', category: null, title: 'い'.repeat(80) }));
  many.push(item('other', { tripId: 2, title: 'OTHER-TRIP' }));
  await w.publish(facts({ state: stateOf(many) }));
  assert.ok(Buffer.byteLength(w.files.get(FILE)) <= APPLE_COMPANION.widgetMaxBytes);
  assert.ok(Buffer.byteLength(w.calls.watch[0]) <= APPLE_COMPANION.watchMaxBytes);
  assert.ok(!w.files.get(FILE).includes('OTHER-TRIP'));
  assert.ok(!w.calls.watch[0].includes('OTHER-TRIP'));
});

test('DEV の App Group しか無い Build は、DEV の scheme', async (t) => {
  const w = setup(t, { containers: { [N.appGroups['dev-isolated']]: 'grp' } });
  await w.publish();
  assert.equal(snapshot(w).variant, 'dev-isolated');
  assert.ok(snapshot(w).links.camera.startsWith('travelratecameraappdev://'));
});

// ─── 独立検品の直し ──────────────────────────────────────────────────────────────

for (const [name, broken] of [
  ['reject', async () => { throw new Error('WCErrorDomain'); }],
  ['例外', () => { throw new Error('x'); }],
  ['返らない', () => new Promise(() => {})],
]) {
  test(`全データの削除：Watch への送りが${name}でも失敗にしない。上限の時計を片付け、次の契機で送り直す`, async (t) => {
    const w = setup(t);
    await w.publish();
    t.mock.timers.reset();
    t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: NOW });
    const real = w.native.updateWatchContext;
    w.native.updateWatchContext = broken;
    const cleared = [];
    const clear = globalThis.clearTimeout;
    t.mock.method(globalThis, 'clearTimeout', (id) => { cleared.push(id); clear(id); });
    let done = false;
    const p = w.bridge.clearWatchData().then(() => { done = true; });
    for (let i = 0; i < 5; i++) await flush();
    if (name === '返らない') {
      t.mock.timers.tick(N.watchSendTimeoutMs - 1);
      await flush();
      assert.equal(done, false);
      t.mock.timers.tick(1);
    }
    await p;
    assert.ok(N.watchSendTimeoutMs < 10_000);
    assert.equal(cleared.filter((id) => id !== undefined).length, 1);
    w.native.updateWatchContext = real;
    const n = w.calls.watch.length;
    await w.publish();
    assert.equal(w.calls.watch.length, n + 1);
  });
}

test('全データの削除：操作のファイルを消せなければ失敗にする', async (t) => {
  const w = setup(t);
  w.files.set('grp/ops/1-o1.json', '{}');
  w.fail.delete = true;
  await assert.rejects(w.bridge.clearWatchData());
});

test('locked の本体を書けない時：古い本体を消して読み直しを頼む。消せなければ次の契機でやり直す', async (t) => {
  for (const failing of ['write', 'move']) {
    const w = setup(t);
    await w.publish();
    const n = w.calls.reload.length;
    w.fail[failing] = true;
    await w.publish(locked());
    assert.equal(w.files.has(FILE), false, failing);
    assert.equal(w.calls.reload.length, n + 1, failing);
    t.mock.timers.reset();
  }
  const w = setup(t);
  await w.publish();
  const n = w.calls.reload.length;
  w.fail.write = true;
  w.fail.delete = true;
  await w.publish(locked());
  assert.ok(w.files.get(FILE).includes('TITLE-a'));
  assert.equal(w.calls.reload.length, n);
  w.fail.write = false;
  w.fail.delete = false;
  await w.publish(locked());
  assert.ok(!w.files.get(FILE).includes('TITLE-a'));
});

test('full の本体を書けない時は、古い本体を残す', async (t) => {
  const w = setup(t);
  await w.publish();
  const old = w.files.get(FILE);
  w.fail.write = true;
  await w.publish(facts({ state: stateOf([item('b')]) }));
  assert.equal(w.files.get(FILE), old);
});

test('locked が同じで書かない時も、残った .tmp を消す', async (t) => {
  const w = setup(t);
  await w.publish(locked());
  w.files.set(`${FILE}.tmp`, 'TITLE-a');
  w.log.length = 0;
  await w.publish(locked());
  assert.deepEqual(w.log, [`delete ${FILE}.tmp`]);
});

test('書き込みは直列：前の回の材料が揃うまで、次の回の材料を読まない。後の回が残る', async (t) => {
  const w = setup(t);
  let release;
  let second = false;
  const a = w.bridge.publish(w.env.kv, () => new Promise((r) => { release = () => r(facts()); }));
  const b = w.bridge.publish(w.env.kv, async () => { second = true; return locked(); });
  for (let i = 0; i < 5; i++) await flush();
  assert.equal(second, false);
  release();
  await Promise.all([a, b]);
  assert.equal(snapshot(w).locked, true);
});

test('控えが読めない時も、locked は書いて送る', async (t) => {
  const w = setup(t);
  w.env.ctl.failKvGet = true;
  await w.publish(locked());
  assert.equal(snapshot(w).locked, true);
  assert.equal(w.calls.watch.length, 1);
});

test('ops：控えを書けない時はファイルを消さず、再送は反映せず結果だけ返す。書けたら消す', async (t) => {
  const w = await withEngine(t);
  let broken = true;
  const kv = { ...w.env.kv, set: async (k, v) => { if (broken) throw new Error('kv'); return w.env.kv.set(k, v); } };
  const deps = { ...w.deps, kv };
  w.put('1-o1.json', op({ at: '2027-01-01T00:00:00Z' }));
  assert.equal(await w.bridge.drainOps(deps), true);
  assert.deepEqual(w.opFiles(), ['1-o1.json']);
  await w.engine.apply((s) => ({ ok: true, state: { ...s, listItems: [item('a')] }, value: null }));
  await w.bridge.drainOps(deps);
  assert.equal(w.drained.length, 1);
  await w.bridge.publish(kv, async () => facts({ state: w.engine.getState().data }));
  assert.deepEqual(JSON.parse(w.calls.watch.at(-1)).ack, [{ opId: 'o1', result: 'applied' }]);
  broken = false;
  await w.bridge.drainOps(deps);
  assert.equal(w.drained.length, 1);
  assert.deepEqual(w.opFiles(), []);
  assert.deepEqual(w.log(), [{ opId: 'o1', result: 'applied' }]);
  assert.equal(w.engine.getState().data.listItems[0].checked, false);
});

test('module に addListener が無い時：開発の Build でだけ知らせる', (t) => {
  const warned = [];
  const warn = console.warn;
  console.warn = (m) => warned.push(m);
  t.after(() => { console.warn = warn; });
  const w = setup(t);
  delete w.native.addListener;
  w.bridge.addOpsListener(() => {})();
  assert.equal(warned.length, 0);
  globalThis.__DEV__ = true;
  t.after(() => delete globalThis.__DEV__);
  w.bridge.addOpsListener(() => {})();
  assert.deepEqual(warned, ['[companion] native module has no addListener']);
});

// ─── 確認の検品の次でよい ────────────────────────────────────────────────────────

test('削除の口：full で空の射影を書けない時も、本体を消した後に読み直しを頼み、失敗にする', async (t) => {
  for (const failing of ['write', 'move']) {
    const w = setup(t);
    await w.publish();
    const n = w.calls.reload.length;
    w.fail[failing] = true;
    await assert.rejects(w.bridge.replaceProjection('full', stateOf([])));
    assert.equal(w.files.has(FILE), false, failing);
    assert.equal(w.calls.reload.length, n + 1, failing);
    assert.equal(w.calls.reload.at(-1), undefined);
    t.mock.timers.reset();
  }
});

const brokenKv = (w) => {
  const state = { set: false, get: false };
  const kv = {
    ...w.env.kv,
    get: async (k) => { if (state.get) throw new Error('kv'); return w.env.kv.get(k); },
    set: async (k, v) => { if (state.set) throw new Error('kv'); return w.env.kv.set(k, v); },
  };
  return { state, kv, deps: { ...w.deps, kv } };
};
const ackOf = (w) => JSON.parse(w.calls.watch.at(-1)).ack;
const current = (w) => async () => facts({ state: w.engine.getState().data });

test('控えの読み取りも失敗した回：書けていない結果は ack に入れる', async (t) => {
  const w = await withEngine(t);
  const b = brokenKv(w);
  b.state.set = true;
  w.put('1-o1.json', op());
  await w.bridge.drainOps(b.deps);
  b.state.get = true;
  await w.bridge.publish(b.kv, current(w));
  assert.deepEqual(ackOf(w), [{ opId: 'o1', result: 'applied' }]);
});

test('控えを書けないまま上限に達したら、新しい操作は受け取らずファイルを残す。書けたら受け取る。どれも1回だけ', async (t) => {
  const w = await withEngine(t);
  const b = brokenKv(w);
  b.state.set = true;
  const name = (i) => `${String(i).padStart(4, '0')}.json`;
  for (let i = 0; i < N.watchOpsLogMax + 3; i++) w.put(name(i), op({ opId: `n${i}` }));
  await w.bridge.drainOps(b.deps);
  await w.bridge.drainOps(b.deps);
  assert.deepEqual(w.drained.map((d) => d.length), [N.watchOpsLogMax]);
  assert.equal(w.opFiles().length, N.watchOpsLogMax + 3);
  b.state.set = false;
  await w.bridge.drainOps(b.deps);
  assert.deepEqual(w.opFiles(), [name(N.watchOpsLogMax), name(N.watchOpsLogMax + 1), name(N.watchOpsLogMax + 2)]);
  await w.bridge.drainOps(b.deps);
  assert.deepEqual(w.opFiles(), []);
  const all = w.drained.flat();
  assert.equal(all.length, N.watchOpsLogMax + 3);
  assert.equal(new Set(all).size, all.length);
});

test('書けていない結果は、控えを書けた後と全データの削除で忘れる', async (t) => {
  for (const by of ['save', 'delete']) {
    const w = await withEngine(t);
    const b = brokenKv(w);
    b.state.set = true;
    w.put('1-o1.json', op());
    await w.bridge.drainOps(b.deps);
    if (by === 'save') {
      b.state.set = false;
      await w.bridge.drainOps(b.deps);
    } else {
      await w.bridge.clearWatchData();
    }
    await w.env.kv.remove('proplus_watch_ops_v1');
    await w.bridge.publish(b.kv, current(w));
    assert.deepEqual(ackOf(w), [], by);
    t.mock.timers.reset();
  }
});

test('Watch の普段の送りが reject・例外の時は忘れて、次の契機で送り直す', async (t) => {
  for (const broken of [async () => { throw new Error('x'); }, () => { throw new Error('x'); }]) {
    const w = setup(t);
    const real = w.native.updateWatchContext;
    w.native.updateWatchContext = broken;
    await w.publish();
    w.native.updateWatchContext = real;
    await w.publish();
    assert.equal(w.calls.watch.length, 1);
    t.mock.timers.reset();
  }
});

test('探す所の例外は握って null（起動を止めない）', (t) => {
  for (const throws of ['module', 'containers']) {
    const w = createCompanionWorld(load, { throws });
    assert.equal(w.module().appleCompanion(), null, throws);
  }
});

test('Watch：ack だけが変わっても送る。前の送りの遅れた失敗は、新しい送りを忘れさせない', async (t) => {
  const w = setup(t);
  const state = stateOf([item('a')]);
  await w.publish(facts({ state }));
  w.env.kvStore.set('proplus_watch_ops_v1', JSON.stringify([{ opId: 'o1', result: 'stale' }]));
  await w.publish(facts({ state }));
  assert.equal(w.calls.watch.length, 2);

  let fail;
  const real = w.native.updateWatchContext;
  w.native.updateWatchContext = () => new Promise((_r, reject) => { fail = reject; });
  await w.publish(facts({ state: stateOf([item('a', { title: 'x' })]) }));
  w.native.updateWatchContext = real;
  await w.publish(facts({ state }));
  fail(new Error('late'));
  await flush();
  await w.publish(facts({ state }));
  assert.equal(w.calls.watch.length, 3);
});

test('読み直しの依頼が例外でも、削除は失敗にしない', async (t) => {
  const w = setup(t);
  w.native.reloadWidgets = () => { throw new Error('x'); };
  await w.bridge.replaceProjection('full', stateOf([]));
  assert.ok(w.files.has(FILE));
});

test('ops：形の足りない操作（deviceId が無い・opId が空）は反映せず残す', async (t) => {
  const w = await withEngine(t);
  const { deviceId, ...noDevice } = op();
  w.put('1.json', noDevice);
  w.put('2.json', op({ opId: '' }));
  assert.equal(await w.drain(), false);
  assert.equal(w.drained.length, 0);
  assert.deepEqual(w.opFiles(), ['1.json', '2.json']);
});

test('ops：取り込みは直列（同時に呼んでも反映は1回）', async (t) => {
  const w = await withEngine(t);
  w.put('1-o1.json', op());
  await Promise.all([w.drain(), w.drain()]);
  assert.equal(w.drained.length, 1);
});

// ─── ops/ の取り込み（engine は本物） ─────────────────────────────────────────────────

async function withEngine(t, { access = 'full', hooks } = {}) {
  const w = setup(t);
  const L = C.makeNativeLayout('file:///doc/');
  w.env.put(L.v2.main, JSON.stringify(stateOf([item('a')])));
  const engine = E.createProPlusEngine({
    io: w.env.io, kv: w.env.kv, layout: L, attachmentsEnabled: true, now: () => new Date(), newId: () => 'id', getT: () => tJa,
    hooks: hooks?.(w, () => engine),
  });
  await engine.load();
  engine.setAccess(access);
  const drained = [];
  const deps = {
    kv: w.env.kv,
    canDrain: () => Perm.canDrainWatchOps(engine.getState().access, engine.getState().loadStatus),
    drain: (ops) => {
      drained.push(ops.map((o) => o.opId));
      return engine.drainWatchOps(ops);
    },
  };
  const put = (name, value) => w.files.set(`grp/ops/${name}`, typeof value === 'string' ? value : JSON.stringify(value));
  const opFiles = () => [...w.files.keys()].filter((k) => k.startsWith('grp/ops/')).map((k) => k.slice(8)).sort();
  const log = () => JSON.parse(w.env.kvStore.get('proplus_watch_ops_v1') ?? '[]');
  return { ...w, engine, deps, drained, put, opFiles, log, drain: () => w.bridge.drainOps(deps) };
}

test('ops：反映して保存できた後で消す。同じ opId は1回だけ。壊れたファイル・.tmp は残す', async (t) => {
  const w = await withEngine(t);
  w.put('1-o1.json', op());
  w.put('2-o1.json', op({ kind: 'uncheck_list_item', at: '2026-12-19T11:00:00Z' }));
  w.put('bad.json', '{broken');
  w.put('3-o3.json.tmp', op({ opId: 'o3' }));
  assert.equal(await w.drain(), true);
  assert.equal(w.drained[0].length, 1);
  assert.deepEqual(w.opFiles(), ['3-o3.json.tmp', 'bad.json']);
  assert.deepEqual(w.log().map((a) => a.opId), ['o1']);
  assert.equal(await w.drain(), false);
});

test('ops：保存に失敗したら残し、控えにも書かない。次の回で反映する', async (t) => {
  const w = await withEngine(t);
  w.put('1-o1.json', op());
  w.env.resetCount();
  w.env.ctl.crashAt = { n: 1, mode: 'throw' };
  assert.equal(await w.drain(), false);
  assert.deepEqual(w.opFiles(), ['1-o1.json']);
  assert.deepEqual(w.log(), []);
  assert.equal(w.engine.getState().data.listItems[0].checked, false);
  assert.equal(await w.drain(), true);
  assert.equal(w.engine.getState().data.listItems[0].checked, true);
  assert.deepEqual(w.opFiles(), []);
});

test('ops：反映済みの再送は反映せず、前の結果を ack に返してファイルを消す（起動し直しの後も）', async (t) => {
  const w = await withEngine(t);
  w.put('1-o1.json', op());
  await w.drain();
  await w.engine.apply((s) => ({ ok: true, state: { ...s, listItems: [item('a')] }, value: null }));
  w.put('1-o1.json', op());
  assert.equal(await w.drain(), true);
  assert.equal(w.drained.length, 1, '2回目は反映の口を呼ばない');
  assert.equal(w.engine.getState().data.listItems[0].checked, false);
  assert.deepEqual(w.opFiles(), []);
  await w.bridge.publish(w.env.kv, async () => facts({ state: w.engine.getState().data }));
  assert.deepEqual(JSON.parse(w.calls.watch.at(-1)).ack, [{ opId: 'o1', result: 'applied' }]);
});

test('ops：full でない間は読まない・消さない。kv が読めない時も残す', async (t) => {
  const w = await withEngine(t, { access: 'read_only' });
  w.put('1-o1.json', op());
  assert.equal(await w.drain(), false);
  assert.equal(w.drained.length, 0);
  w.engine.setAccess('full');
  w.env.ctl.failKvGet = true;
  assert.equal(await w.drain(), false);
  assert.deepEqual(w.opFiles(), ['1-o1.json']);
  assert.equal(w.drained.length, 0);
});

test('ops：控えは直近の件数まで', async (t) => {
  const w = await withEngine(t);
  w.env.kvStore.set('proplus_watch_ops_v1', JSON.stringify(Array.from({ length: N.watchOpsLogMax }, (_, i) => ({ opId: `old${i}`, result: 'applied' }))));
  w.put('1-o1.json', op());
  await w.drain();
  assert.equal(w.log().length, N.watchOpsLogMax);
  assert.equal(w.log().at(-1).opId, 'o1');
  assert.equal(w.log()[0].opId, 'old1');
});

test('ops：控えが ack の件数より多くても、再送された古い操作の結果は ack に入る', async (t) => {
  const w = await withEngine(t);
  const old = Array.from({ length: APPLE_COMPANION.watchMaxAck + 20 }, (_, i) => ({ opId: `old${i}`, result: 'applied' }));
  w.env.kvStore.set('proplus_watch_ops_v1', JSON.stringify(old));
  w.put('1-old0.json', op({ opId: 'old0' }));
  await w.drain();
  await w.bridge.publish(w.env.kv, async () => facts({ state: w.engine.getState().data }));
  assert.equal(JSON.parse(w.calls.watch.at(-1)).ack.at(-1).opId, 'old0');
  assert.equal(w.drained.length, 0);
});

// ─── 全データの削除 ──────────────────────────────────────────────────────────────────

const deleteHooks = (w, engine) => ({
  replaceProjection: (s) => w.bridge.replaceProjection(s.access, engine().getState().data),
  clearWatchData: () => w.bridge.clearWatchData(),
});

test('全データの削除：射影は空・.tmp と ops/ が消え、Watch へ中身の無い context。削除の間の契機は古いデータを書き戻さず、その後の新しいデータは書く', async (t) => {
  let stale;
  const w = await withEngine(t, {
    hooks: (world, engine) => {
      const h = deleteHooks(world, engine);
      return { ...h, clearWatchData: async () => { await h.clearWatchData(); await world.bridge.publish(world.env.kv, async () => facts({ state: engine().getState().data })); stale = world.files.get(FILE); } };
    },
  });
  await w.bridge.publish(w.env.kv, async () => facts({ state: w.engine.getState().data }));
  w.files.set(`${FILE}.tmp`, 'TITLE-a');
  w.put('1-o1.json', op());
  w.env.kvStore.set('proplus_watch_ops_v1', '[]');
  assert.deepEqual(await w.engine.deleteAll({ confirmed: true }), { ok: true });
  assert.ok(!stale.includes('TITLE-a'), '削除の途中の契機が書き戻していない');
  assert.equal(snapshot(w).locked, false);
  assert.ok(![...w.files.values()].some((v) => v.includes('TITLE-a')));
  assert.deepEqual(w.opFiles(), []);
  assert.ok(!w.calls.watch.at(-1).includes('TITLE-a'));
  assert.equal(JSON.parse(w.calls.watch.at(-1)).trip, null);
  assert.equal(w.env.kvStore.has('proplus_watch_ops_v1'), false);
  await w.publish(facts({ state: stateOf([item('new')]) }));
  assert.equal(snapshot(w).packing.items[0].title, 'TITLE-new');
});

test('全データの削除：権利が無ければ locked。Watch が無いという返事は失敗にしない。ファイルを消せなければ印が残る', async (t) => {
  const w = setup(t);
  w.reply.value = 'no_watch';
  await w.publish();
  await w.bridge.replaceProjection('upsell', stateOf([item('a')]));
  await w.bridge.clearWatchData();
  assert.equal(snapshot(w).locked, true);
  assert.equal(JSON.parse(w.calls.watch.at(-1)).locked, true);
  w.fail.delete = true;
  await assert.rejects(w.bridge.replaceProjection('upsell', stateOf([])));
});

test('全データの削除は、取り込みが待っている間も止まらない（engine の列と橋の列が待ち合わない）', async (t) => {
  const w = await withEngine(t, { hooks: deleteHooks });
  w.put('1-o1.json', op());
  const [del] = await Promise.all([w.engine.deleteAll({ confirmed: true }), w.drain(), w.bridge.publish(w.env.kv, async () => {
    await w.engine.drainWatchOps([]);
    return null;
  })]);
  assert.deepEqual(del, { ok: true });
});

test('ops の知らせ：購読して、外せる', (t) => {
  const w = setup(t);
  let n = 0;
  const stop = w.bridge.addOpsListener(() => n++);
  w.listeners.forEach((l) => l());
  stop();
  assert.equal(n, 1);
  assert.equal(w.listeners.size, 0);
});
