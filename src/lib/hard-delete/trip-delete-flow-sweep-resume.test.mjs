/**
 * PX-07 の故障の総当たり：起動の続きの全部の呼び出し
 * 共通の準備は `trip-delete-flow-harness.test.mjs`。
 */
import { describe, test } from 'node:test';

import {
  MODES, device, launch, run, COMMIT, faulted,
} from './trip-delete-flow-harness.test.mjs';

describe('故障の総当たり：全部の呼び出し × 5 通り', () => {
  test('起動の続きの全部の呼び出し × 5 通り（2 回目の故障）', async (t) => {
    const first = { match: COMMIT, mode: 'crash-after' };
    const dev = await device();
    const h = await launch(dev);
    h.ctl.fault = { ...first };
    await run(h.ctl, h.flow.deleteTrip(1));
    const next = await launch(dev);
    await next.flow.resume();
    const total = next.ctl.n;
    for (let at = 1; at <= total; at++) for (const mode of MODES) await faulted({}, 1, first, { at, mode });
    t.diagnostic(`続きの呼び出し ${total} × ${MODES.length}`);
  });

});
