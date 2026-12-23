/**
 * PX-08 の故障の総当たり：印の故障が続く場面と、2 重の故障の列。
 * 共通の準備は `all-delete-sweep-harness.test.mjs`。
 */
import { ok } from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  AKEY, flush, makeController, MODES, NOW, snapshot, wall,
} from './all-delete-harness.test.mjs';
import {
  SCENARIOS, PROPLUS, setup, boot, checkNewer, outcome, recover,
} from './all-delete-sweep-harness.test.mjs';

/** 印が続けて読めない・消せない */
const STICKY = {
  '印が読めない': (dev, ctl) => void ctl.sticky.push({ match: new RegExp(`^kv\\.get:${AKEY}`) }),
  '印を消せない': (dev, ctl) => {
    ctl.sticky.push({ match: new RegExp(`^kv\\.remove:${AKEY}`) });
    const set = dev.kv.set.bind(dev.kv);
    dev.kv.set = (k, v) => {
      if (k === AKEY && v === 'cancelled') throw new Error('EIO');
      return set(k, v);
    };
  },
  '印を書けない': (dev, ctl) => void ctl.sticky.push({ match: new RegExp(`^kv\\.(set|remove):${AKEY}`) }),
};

describe('印の状態が続く × 故障の場面', () => {
  for (const [stickyTitle, apply] of Object.entries(STICKY)) {
    for (const [title, scenario] of Object.entries(SCENARIOS)) {
      test(`${stickyTitle}：${title}`, async () => {
        const pro = PROPLUS['済み'];
        const dev = setup(scenario, pro);
        const before = snapshot(dev);
        const pressed = new Set();
        const original = dev.kv.set;
          // 2 回の起動は故障のまま（2 回目は 10 分後）。出口は毎回在り、後の物は聞かずに消えない
        for (const minutes of [0, 10]) {
          wall.ms = NOW.getTime() + minutes * 60_000;
          const ctl = makeController();
          apply(dev, ctl);
          const { end } = await boot(dev, scenario, { ctl }, pressed, before, `${stickyTitle} ${title} ${minutes}`);
          ok(end === 'open' || end === 'done', `開けない ${end}`);
          checkNewer(dev, scenario, pressed, stickyTitle);
          dev.kv.set = original;
        }
        const first = { h: { ctl: makeController() }, end: 'open' };
        await recover(dev, scenario, pro, first, pressed, before, stickyTitle);
        // 印を書けないままやめた組は、直った後の起動で聞き直す（`recover` が答える）
        await outcome(dev, before, scenario, pressed, pro, `${stickyTitle} ${title}`);
      });
    }
  }
});

test('2 重の故障の無作為の列（600 組）', async () => {
  let a = 20261223;
  const rand = (n) => {
    a = (a + 0x6d2b79f5) >>> 0;
    let x = Math.imul(a ^ (a >>> 15), a | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) % n;
  };
  const list = Object.entries(SCENARIOS);
  for (let i = 0; i < 600; i++) {
    const [title, scenario] = list[rand(list.length)];
    const pro = PROPLUS[['済み', 'derived_left'][rand(2)]];
    const dev = setup(scenario, pro);
    const before = snapshot(dev);
    const pressed = new Set();
    let first;
    const fired = [];
    for (let k = 0; k < 2; k++) {
      const ctl = makeController();
      ctl.fault = { at: 1 + rand(110), mode: MODES[rand(MODES.length)] };
      first = await boot(dev, scenario, { ctl, engineHooks: pro.engineHooks }, pressed, before, `乱 ${i}`);
      fired.push(ctl.fired);
      for (const release of ctl.releases) void release();
      for (let j = 0; j < 20; j++) await flush();
      checkNewer(dev, scenario, pressed, `乱 ${i} ${title} ${ctl.fired}`);
      if (!dev.kv.has(AKEY)) break;
    }
    await recover(dev, scenario, pro, first, pressed, before, `乱 ${i} ${title}`);
    await outcome(dev, before, scenario, pressed, pro, `乱 ${i} ${title} ${fired}`, fired);
  }
});
