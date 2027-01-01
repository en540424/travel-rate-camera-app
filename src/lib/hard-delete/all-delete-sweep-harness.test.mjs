/**
 * 総当たりの共通の準備（試験は持たない）。PX-08 の故障の総当たり（HD-06。設計書 §11-2「PX-08 の流れ」・§3-8）。全部の外への呼び出し × 5 通りに、段階・後の物・Pro+・印の状態を掛ける。
 * どの組でも：出口が在る（`runGate` が確かめる）・聞かずに後の物を消さない・`requested` の画面では何も消えていない・最後に開ける。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';

import {
  addNewer, AKEY, CACHE, defaultAnswer, device, DKEY, drive, flush, launch, LAYOUT, leftovers, makeController, marker, MODES, newerIntact, NOW, photo, runGate, seq, snapshot, wall,
} from './all-delete-harness.test.mjs';

export const old = () => marker({ startedAt: new Date(NOW.getTime() - 600_000).toISOString() });
export const started = () => marker({ stage: 'started' });

export const SCENARIOS = {
  'requested（確認の直後）': { stored: marker, newer: false, pick: null },
  'requested・期限切れ → すべて削除': { stored: old, newer: false, pick: 'delete_all' },
  'requested・期限切れ → やめる': { stored: old, newer: false, pick: 'stop' },
  'requested・後の物 → すべて削除': { stored: marker, newer: true, pick: 'delete_all' },
  'requested・後の物 → やめる': { stored: marker, newer: true, pick: 'stop' },
  'started': { stored: started, newer: false, pick: null },
  'started・後の物 → すべて削除': { stored: started, newer: true, pick: 'delete_all' },
  'started・後の物 → 残して終える': { stored: started, newer: true, pick: 'keep_new' },
};
export const NEWER_FILE = { text: JSON.stringify({ version: 99 }), mtimeMs: 0 };
export const PROPLUS = {
  '済み': {},
  'derived_left': { engineHooks: { cancelAllNotifications: async () => { throw new Error('os'); } } },
  '新しい版': { newerFile: true },
};

export function setup(scenario, pro) {
  wall.ms = NOW.getTime();
  const dev = device(scenario.stored());
  if (scenario.newer) addNewer(dev);
  if (pro.newerFile) dev.files.set(LAYOUT.v2.tmp, { ...NEWER_FILE });
  return dev;
}

/**
 * 1 回の起動。押した物を `pressed` に足し、`requested` の画面では何も消えていない事を見る。
 * 聞かれた時は組の答え、失敗は 1 回やり直してから出口（`defaultAnswer`）
 */
export async function boot(dev, scenario, options, pressed, before, tag) {
  const h = await launch(dev, options);
  const unsubscribe = h.flow.subscribe(() => {
    const view = h.flow.view();
    if ((view.kind === 'ask' || view.kind === 'failed') && view.stage === 'requested') {
      deepEqual(snapshot(dev), before, `${tag}: requested の画面なのに消えている`);
    }
  });
  const result = await runGate(h, (view, round) => {
    const action = view.kind === 'ask' ? (view.actions.includes(scenario.pick) ? scenario.pick : defaultAnswer(view, round)) : defaultAnswer(view, round);
    if (action !== null) pressed.add(action);
    return action;
  });
  unsubscribe();
  return { h, ...result };
}

/** 後の物を消してよいのは「すべて削除」を押した時だけ */
export function checkNewer(dev, scenario, pressed, tag) {
  if (scenario.newer && !pressed.has('delete_all')) {
    try {
      newerIntact(dev);
    } catch (e) {
      throw new Error(`${tag}: ${e.message}`);
    }
  }
}

/** 最後の状態は、元のまま・全部消えた・後の物だけが残った、のどれか。印は残らない */
export async function outcome(dev, before, scenario, pressed, pro, tag, fired = []) {
  // 新しい版のファイルが在る間、`started` の印は残る（アプリを新しくするまで続けられない）
  ok(pro.newerFile || !dev.kv.has(AKEY), `${tag}: 印が残った ${dev.kv.get(AKEY)}`);
  // PX-06 の印が残った時は、門の後の `engine.load` が続きを流す（HD-07 が呼ぶ）
  if (dev.kv.has(DKEY) && !pro.engineHooks && !pro.newerFile) {
    const h = await launch(dev);
    await drive(h.ctl, h.engine.load());
  }
  const now = snapshot(dev);
  if (JSON.stringify(now) === JSON.stringify(before)) {
    // 何も消えないのは、やめた時と、新しい版で始められない時（その時は出口から「やめる」）だけ
    ok(pressed.has('stop') || pro.newerFile, `${tag}: やめていないのに何も消えていない`);
    return 'kept';
  }
  ok(!pro.newerFile, `${tag}: 新しい版が在るのに何かが消えた ${leftovers(dev)}`);
  const allowed = new Set(['kv:proplus_delete_pending_v1', 'kv:proplus_notifications_v1']);
  // 写しの掃除（手順 7）は、消せなくても続ける。その呼び出しに故障を入れた組だけ、写しが残ってよい
  const copies = fired.filter((op) => op && /Library\/Caches|^image\./.test(op));
  const rest = leftovers(dev).filter((x) => !(pro.engineHooks && allowed.has(x)) && !(copies.length && x.startsWith(CACHE)));
  if (scenario.pick === 'keep_new' && !pressed.has('delete_all')) {
    deepEqual(rest.sort(), ['db:conversion_history', 'db:trips', photo('new.jpg'), photo('new-cover.jpg')].sort(), tag);
    deepEqual([now.trips.map((t) => [t.id, t.is_active]), now.history.map((r) => r.id)], [[[10, 1]], [20]], tag);
    return 'kept_newer';
  }
  deepEqual(rest, [], `${tag}: 消え残り`);
  return 'cleared';
}

/** 故障の後：返らなかった呼び出しを返し、故障の無い起動を、印が無くなるまで繰り返す */
export async function recover(dev, scenario, pro, first, pressed, before, tag) {
  for (const release of first.h.ctl.releases) void release();
  for (let i = 0; i < 20; i++) await flush();
  checkNewer(dev, scenario, pressed, `${tag} 後から返った`);
  let end = first.end;
  for (let i = 0; i < 3 && (dev.kv.has(AKEY) || (end !== 'open' && end !== 'done')); i++) {
    ({ end } = await boot(dev, scenario, { engineHooks: pro.engineHooks }, pressed, before, `${tag} 起動 ${i + 2}`));
    checkNewer(dev, scenario, pressed, tag);
  }
  ok(end === 'open' || end === 'done', `${tag}: 開けない（${end}）`);
}

export async function calls(scenario, pro) {
  const dev = setup(scenario, pro);
  const first = await boot(dev, scenario, { engineHooks: pro.engineHooks }, new Set(), snapshot(dev), '数える');
  return first.h.ctl.n;
}

export async function sweep(scenario, pro, title, t) {
  const n = await calls(scenario, pro);
  const counts = {};
  let fired = 0;
  for (let at = 1; at <= n; at++) {
    for (const mode of MODES) {
      const tag = `${title} #${at} ${mode}`;
      const dev = setup(scenario, pro);
      const before = snapshot(dev);
      const beforeSeq = seq(dev);
      const pressed = new Set();
      const ctl = makeController();
      ctl.fault = { at, mode };
      const first = await boot(dev, scenario, { ctl, engineHooks: pro.engineHooks }, pressed, before, tag);
      if (ctl.fired) fired += 1;
      checkNewer(dev, scenario, pressed, `${tag} ${ctl.fired}`);
      await recover(dev, scenario, pro, first, pressed, before, `${tag} ${ctl.fired}`);
      const result = await outcome(dev, before, scenario, pressed, pro, `${tag} ${ctl.fired}`, [ctl.fired]);
      counts[result] = (counts[result] ?? 0) + 1;
      deepEqual(seq(dev), beforeSeq, `${tag}: sqlite_sequence`);
    }
  }
  equal(fired, n * MODES.length, `故障が届いていない呼び出しが在る`);
  t.diagnostic(`呼び出し ${n} × ${MODES.length}：${JSON.stringify(counts)}`);
  return n * MODES.length;
}
