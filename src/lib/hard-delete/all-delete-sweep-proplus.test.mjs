/**
 * PX-08 の故障の総当たり：段階・後の物 × Pro+ が derived_left・新しい版 × 全部の呼び出し × 5 通り（§11-2）。
 * 共通の準備は `all-delete-sweep-harness.test.mjs`。
 */
import { describe, test } from 'node:test';

import {
  SCENARIOS, PROPLUS, sweep,
} from './all-delete-sweep-harness.test.mjs';

for (const [proTitle, pro] of Object.entries(PROPLUS).filter(([t]) => t !== '済み')) {
  describe(`故障の総当たり：Pro+ が${proTitle}`, () => {
    for (const [title, scenario] of Object.entries(SCENARIOS)) {
      test(title, async (t) => {
        await sweep(scenario, pro, title, t);
      });
    }
  });
}
