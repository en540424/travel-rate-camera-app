/**
 * AW-10：Swift の outbox（`ack` を待つのは古い順に 100 件まで）と overlay（`ops/` の残りを重ねる）が頼る、iPhone の側の動きの確認。
 * 本物の `widget-bridge`・射影の core・engine を偽の環境で動かす（`widget-bridge.test.mjs` と同じ道具）。**Swift は動かさない**。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { load } from '../../../tools/test-helpers/mini-render.mjs';
import { createFakeEnv } from './proplus-fake-io.mjs';
import { createCompanionWorld } from './widget-bridge-fakes.mjs';

const E = await import('./proplus-engine-core.ts');
const C = await import('./proplus-storage-core.ts');
const Perm = await import('./proplus-permissions-core.ts');
const V2 = await import('./proplus-v2-core.ts');
const { APPLE_COMPANION, APPLE_COMPANION_NATIVE: N } = await import('../../config/apple-companion.ts');
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');
const { createTranslator } = await import('../../i18n/i18n-core.ts');

const NOW = Date.parse('2026-12-20T03:00:00.000Z');
const T0 = '2026-12-01T00:00:00.000Z';
const WINDOW = APPLE_COMPANION.watchMaxAck;
const item = (id) => ({
  id, createdAt: T0, updatedAt: T0, deletedAt: null, listKind: 'packing', tripId: 1, title: id, quantity: null, category: 'documents', phase: null,
  checked: false, checkedAt: null, checkChangedAt: null, placeId: null, memo: '', sortKey: 1, sourceItemId: null,
});
const op = (opId, targetId, at, over = {}) => ({ opId, kind: 'check_list_item', targetId, at: new Date(at).toISOString(), deviceId: 'watch-1', ...over });

async function world(t, ids) {
  t.mock.timers.enable({ apis: ['Date'], now: NOW });
  const w = createCompanionWorld(load);
  const env = createFakeEnv();
  const bridge = w.module().appleCompanion();
  const layout = C.makeNativeLayout('file:///doc/');
  env.put(layout.v2.main, JSON.stringify({ ...V2.EMPTY_PROPLUS_STATE_V2, listItems: ids.map(item) }));
  const engine = E.createProPlusEngine({
    io: env.io, kv: env.kv, layout, attachmentsEnabled: true, now: () => new Date(), newId: () => 'id', getT: () => createTranslator(DICTIONARIES, 'ja'),
  });
  await engine.load();
  engine.setAccess('full');
  const deps = { kv: env.kv, canDrain: () => Perm.canDrainWatchOps(engine.getState().access, engine.getState().loadStatus), drain: (ops) => engine.drainWatchOps(ops) };
  let n = 0;
  const send = (ops) => ops.forEach((o) => w.files.set(`grp/ops/${String(n++).padStart(4, '0')}-${o.opId}.json`, JSON.stringify(o)));
  const publish = async () => {
    await bridge.publish(env.kv, async () => ({
      access: 'full', loadStatus: { status: 'ok' }, state: engine.getState().data, trip: { id: 1, name: 'Paris', startDate: '2026-12-18', endDate: '2026-12-25' },
      tz: 'Europe/Paris', endedTripIds: new Set(), entitlementExpiresAt: null,
    }));
    await new Promise((r) => setImmediate(r));
  };
  const drain = async () => {
    assert.equal(await bridge.drainOps(deps), true);
    await publish();
  };
  const acked = () => new Set(JSON.parse(w.calls.watch.at(-1)).ack.map((a) => a.opId));
  const checked = (id) => engine.getState().data.listItems.find((i) => i.id === id).checked;
  return { ...w, engine, deps, bridge, send, publish, drain, acked, checked, at: (ms) => t.mock.timers.setTime(ms), opFiles: () => [...w.files.keys()].filter((k) => k.startsWith('grp/ops/')) };
}

test('同じ回に 100 件を超えると `ack` から落ちる物が出る。同じ操作の送り直しで `ack` に戻る（古い操作が残り続けない）', async (t) => {
  const watchIds = Array.from({ length: WINDOW }, (_, i) => `a${i}`);
  const widgetIds = Array.from({ length: 30 }, (_, i) => `w${i}`);
  const w = await world(t, [...watchIds, ...widgetIds]);
  const sent = watchIds.map((id, i) => op(`o-${id}`, id, NOW - 100_000 + i));
  w.send([...sent, ...widgetIds.map((id, i) => op(`o-${id}`, id, NOW - 1000 + i, { deviceId: 'widget-1' }))]);
  await w.drain();
  const missing = sent.filter((o) => !w.acked().has(o.opId));
  assert.equal(missing.length, widgetIds.length); // ウィジェットの操作が `ack` の枠を使う
  w.send(missing);
  await w.drain();
  assert.ok(missing.every((o) => w.acked().has(o.opId)));
  assert.deepEqual(w.opFiles(), []);
});

test('反映済みの送り直しは反映しない（iPhone で後から変えた値が残る）。古い操作が後の回に届いても `stale`（順が変わっても同じ結果）', async (t) => {
  const w = await world(t, ['a', 'b']);
  const first = op('o1', 'a', NOW - 1000);
  w.send([first]);
  await w.drain();
  w.at(NOW + 1000);
  await w.engine.drainWatchOps([op('phone', 'a', NOW + 500, { kind: 'uncheck_list_item' })]); // iPhone の側の後の変更の代わり
  w.send([first]);
  await w.drain();
  assert.equal(w.checked('a'), false);
  assert.equal(JSON.parse(w.calls.watch.at(-1)).ack.find((a) => a.opId === 'o1').result, 'applied'); // 控えの結果を返し直す（反映し直せば stale になる）

  w.send([op('newer', 'b', NOW - 100, { kind: 'uncheck_list_item' })]);
  await w.drain();
  w.send([op('older', 'b', NOW - 200)]);
  await w.drain();
  assert.equal(w.checked('b'), false);
  assert.equal(JSON.parse(w.calls.watch.at(-1)).ack.find((a) => a.opId === 'older').result, 'stale');
});

test('時計が進んだ端末の 2 つの操作は、同じ回でも 2 回に分かれても後の方が残る。限界：後の操作が先の回に届くと、次の回の前の操作が勝つ', async (t) => {
  const w = await world(t, ['same', 'split', 'late']);
  const pair = (id) => [op(`1-${id}`, id, NOW + 60_000), op(`2-${id}`, id, NOW + 61_000, { kind: 'uncheck_list_item' })];
  w.send(pair('same'));
  await w.drain();
  assert.equal(w.checked('same'), false);
  assert.deepEqual(JSON.parse(w.calls.watch.at(-1)).ack.map((a) => a.result), ['applied', 'applied']);
  const [one, two] = pair('split');
  w.send([one]);
  await w.drain();
  w.at(NOW + 5_000);
  w.send([two]);
  await w.drain();
  assert.equal(w.checked('split'), false);
  const [early, later] = pair('late');
  w.send([later]);
  await w.drain();
  w.at(NOW + 10_000);
  w.send([early]);
  await w.drain();
  assert.equal(w.checked('late'), true);
});

test('`ops/` のファイルを消すのは、保存の後・射影の書き直しの前', async (t) => {
  const w = await world(t, ['a']);
  await w.publish();
  const widgetFile = `grp/${N.widgetFile}`;
  w.send([op('o1', 'a', NOW - 1000)]);
  assert.equal(await w.bridge.drainOps(w.deps), true);
  assert.equal(w.checked('a'), true);
  assert.deepEqual(w.opFiles(), []);
  assert.equal(JSON.parse(w.files.get(widgetFile)).packing.items[0].checked, false); // この間に読み直すと古い値
  await w.publish();
  assert.equal(JSON.parse(w.files.get(widgetFile)).packing.items[0].checked, true);
});

test('全部が `stale` の回は射影が変わらないが、取り込んだので、ウィジェットの読み直しを 1 回だけ頼む', async (t) => {
  const w = await world(t, ['a']);
  await w.publish();
  const reloads = w.calls.reload.length;
  w.send([op('old', 'a', Date.parse('2026-11-01T00:00:00Z'))]);
  const widgetFile = w.files.get(`grp/${N.widgetFile}`);
  assert.equal(await w.bridge.drainOps(w.deps), true);
  assert.equal(w.calls.reload.length, reloads); // 取り込みの中では頼まない（書き直しの前）
  await w.publish();
  assert.deepEqual(w.opFiles(), []);
  assert.equal(w.files.get(`grp/${N.widgetFile}`), widgetFile);
  assert.deepEqual(w.calls.reload.slice(reloads), [[...N.contentWidgetKinds]]);
  await w.publish();
  assert.equal(w.calls.reload.length, reloads + 1);
});

test('変わった回の読み直しも 1 回。控えを書けずファイルを残した回は、読み直しを借りない', async (t) => {
  const w = await world(t, ['a', 'b']);
  await w.publish();
  let reloads = w.calls.reload.length;
  w.send([op('o1', 'a', NOW - 1000)]);
  await w.drain();
  await w.publish();
  assert.equal(w.calls.reload.length, reloads + 1);
  reloads = w.calls.reload.length;
  w.send([op('old', 'b', Date.parse('2026-11-01T00:00:00Z'))]);
  const kv = { ...w.deps.kv, get: (k) => w.deps.kv.get(k), set: async () => { throw new Error('full'); } };
  assert.equal(await w.bridge.drainOps({ ...w.deps, kv }), true);
  await w.publish();
  assert.equal(w.opFiles().length, 1);
  assert.equal(w.calls.reload.length, reloads);
});
