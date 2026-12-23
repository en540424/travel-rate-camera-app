/**
 * PX-07：Pro+ の engine を読み込んだ後に全データの削除（PX-08）の印が書かれた時（HD-11 の小-3）。
 * engine は読み直さないので、流れの中の 2 つの確かめ（始める前・Pro+ に書く前）だけが止める。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';

import { AKEY, AT, J, LAYOUT, PKEY, device, launch, proPlusRows, rows, run } from './trip-delete-flow-harness.test.mjs';

const ALL_MARKER = J({ v: 1, startedAt: AT, stage: 'requested', maxTripId: 3, maxHistoryId: 10 });
const proPlusFile = (dev) => dev.files.get(LAYOUT.v2.main).text;

test('始める前：not_ready。旅行・記録・Pro+ は変わらず、旅行の削除の印も書かない', async () => {
  const dev = await device();
  const h = await launch(dev);
  await run(h.ctl, h.engine.load());
  const before = [J(rows(dev, 'trips')), J(rows(dev, 'conversion_history')), proPlusFile(dev)];
  dev.kv.set(AKEY, ALL_MARKER);
  deepEqual(await run(h.ctl, h.flow.deleteTrip(1)), { kind: 'not_ready' });
  deepEqual([J(rows(dev, 'trips')), J(rows(dev, 'conversion_history')), proPlusFile(dev)], before);
  equal(dev.kv.has(PKEY), false);
});

test('続き：Pro+ には書かず、proplus を残す', async () => {
  const dev = await device();
  dev.raw.prepare('DELETE FROM trips WHERE id = 1').run();
  dev.kv.set(PKEY, J({ v: 1, tripId: 1, startedAt: AT, wasActive: false, photos: [], done: false }));
  const h = await launch(dev);
  await run(h.ctl, h.engine.load());
  const before = proPlusFile(dev);
  ok(proPlusRows(dev, 1).length > 0);
  dev.kv.set(AKEY, ALL_MARKER);
  const result = await run(h.ctl, h.flow.resume());
  equal(result.kind, 'partial', J(result));
  deepEqual(result.remaining, ['proplus']);
  equal(proPlusFile(dev), before);
});
