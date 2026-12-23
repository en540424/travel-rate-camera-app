/**
 * PX-07 の故障の総当たり：写真の名前を引き継ぐ削除
 * 共通の準備は `trip-delete-flow-harness.test.mjs`。
 */
import { equal } from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  MODES, photo, run, recover, row, stuckPhoto,
} from './trip-delete-flow-harness.test.mjs';

describe('消せない写真があっても、次の削除を止めない', () => {
  test('引き継ぎの削除の全部の呼び出し × 5 通り：ほかの写真は消えない・名前を失うのは旅行 2 が残る時だけ', async () => {
    const total = await (async () => {
      const { h } = await stuckPhoto();
      h.ctl.sticky = [];
      const n = h.ctl.n;
      await h.flow.deleteTrip(2);
      return h.ctl.n - n;
    })();
    for (let k = 1; k <= total; k++) {
      for (const mode of MODES) {
        const tag = `${k} ${mode}`;
        const { dev, h } = await stuckPhoto();
        h.ctl.sticky = [];
        h.ctl.fault = { at: h.ctl.n + k, mode };
        await run(h.ctl, h.flow.deleteTrip(2));
        await recover(dev);
        for (const name of ['c', 'free', 'orphan']) equal(dev.files.has(photo(name)), true, `${tag}: ${name}`);
        if (row(dev, 2)) for (const name of ['b', 'shared']) equal(dev.files.has(photo(name)), true, `${tag}: ${name}`);
        // 旅行 2 が残っても、前の印を書き戻していれば続きで消える（落ちた・返らない時は、コミット前に名前を失う限界がある）
        if (!row(dev, 2) || mode.startsWith('throw')) equal(dev.files.has(photo('a1')), false, `${tag}: a1 が残った`);
      }
    }
  });
});
