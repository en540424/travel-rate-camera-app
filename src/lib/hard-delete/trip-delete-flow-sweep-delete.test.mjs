/**
 * PX-07 の故障の総当たり：削除の全部の呼び出しと 2 重の故障
 * 共通の準備は `trip-delete-flow-harness.test.mjs`。
 */
import { ok } from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  MODES, count, faulted,
} from './trip-delete-flow-harness.test.mjs';

describe('故障の総当たり：全部の呼び出し × 5 通り', () => {
  for (const [title, X, options] of [['使用中', 1, {}], ['終了した旅行', 3, {}]]) {
    test(title, async (t) => {
      const total = await count(options, X);
      ok(total > 40, String(total));
      const seen = { kept: 0, deleted: 0 };
      for (let at = 1; at <= total; at++) {
        for (const mode of MODES) seen[await faulted(options, X, { at, mode })] += 1;
      }
      t.diagnostic(`呼び出し ${total} × ${MODES.length}：残った ${seen.kept}・消えた ${seen.deleted}`);
      ok(seen.kept > 0 && seen.deleted > 0);
    });
  }

  test('2 重の故障の無作為の列', async () => {
    let seed = 20261223;
    const random = (n) => {
      seed = (seed * 48271) % 2147483647;
      return seed % n;
    };
    const total = await count({}, 1);
    for (let i = 0; i < 250; i++) {
      const X = 1 + random(3);
      await faulted({ active: 1 + random(2) }, X, { at: 1 + random(total), mode: MODES[random(5)] }, { at: 1 + random(total), mode: MODES[random(5)] });
    }
  });
});
