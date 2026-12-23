/**
 * PX-08 の故障の総当たり：画面のボタンの後だけに出る道（HD-06 の独立検品の中 3）。
 * 決まった故障で失敗の画面まで進め、押した所からの呼び出しに番号を振って 5 通りを入れる。返らない呼び出しは、
 * **次の操作の前**・**次の操作の途中**・**列の操作が全部終わった後**の 3 通りで返す。どの組でも：
 * 「やめる」を押した後は、何も消えない（「すべて削除」を押すまで）・後の物は聞かずに消えない・新しい確認の印は残る・最後に開ける。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  addNewer, AKEY, device, drive, flush, launch, makeController, marker, MODES, newerIntact, NOW, photo, runGate,
  snapshot, tick, wall, CONSENT,
} from './all-delete-harness.test.mjs';

const old = () => marker({ startedAt: new Date(NOW.getTime() - 600_000).toISOString() });
const started = () => marker({ stage: 'started' });
const CLEAR = new RegExp(`^kv\\.(remove|set):${AKEY}`);
const NEW_AT = new Date(NOW.getTime()).toISOString();

/** `press`：押すボタン（出ていなければ何も起きない）。`sticky`：その操作の間だけ続く故障。`sweep`：ここから先の呼び出しに故障を入れる */
const SEQUENCES = {
  '失敗 → 試す（started）': { stored: started, steps: [
    { press: 'start', sticky: [{ match: new RegExp(`^fs\\.delete:${CONSENT}`) }] }, { press: 'retry', sweep: true }, { press: 'open_once' },
  ] },
  '失敗 → 試す（requested）': { stored: marker, steps: [
    { press: 'start', sticky: [{ match: new RegExp(`^kv\\.set:${AKEY}`) }] }, { press: 'retry', sweep: true }, { press: 'stop' },
  ] },
  '聞き直し → やめる → 開く → 前面へ戻る': { stored: old, steps: [
    { press: 'start' }, { press: 'stop', sweep: true }, { press: 'open_once' }, { press: 'foreground' },
  ] },
  '聞き直し → やめる → 失敗 → 開く（消せないまま）→ 前面へ戻る': { stored: old, steps: [
    { press: 'start' }, { press: 'stop', sticky: [{ match: CLEAR }] }, { press: 'open_once', sticky: [{ match: CLEAR }] },
    { press: 'foreground', sweep: true },
  ] },
  '聞き直し → やめる → 失敗 → 試す（消せるようになった）': { stored: old, steps: [
    { press: 'start' }, { press: 'stop', sticky: [{ match: CLEAR }] }, { press: 'stop_again', sweep: true }, { press: 'open_once' },
  ] },
  '聞き直し → やめる → 失敗 → 試す（消せないまま）→ 開く': { stored: old, steps: [
    { press: 'start' }, { press: 'stop', sticky: [{ match: CLEAR }] }, { press: 'stop_again', sticky: [{ match: CLEAR }], sweep: true },
    { press: 'retry' }, { press: 'open_once', sweep: true },
  ] },
  '失敗 → やめる → 失敗 → 試す': { stored: marker, steps: [
    { press: 'start', sticky: [{ match: new RegExp(`^kv\\.set:${AKEY}`) }] }, { press: 'stop', sticky: [{ match: CLEAR }], sweep: true },
    { press: 'stop_again', sweep: true }, { press: 'retry' }, { press: 'open_once' },
  ] },
  '聞き直し → やめる → 開く → 新しい確認': { stored: old, steps: [
    { press: 'start' }, { press: 'stop', sweep: true }, { press: 'open_once', sweep: true }, { press: 'confirm' },
  ] },
  '聞き直し → すべて削除 → 失敗 → 試す': { stored: old, newer: true, steps: [
    { press: 'start' }, { press: 'delete_all', sticky: [{ match: new RegExp(`^fs\\.delete:${photo('c.jpg')}`) }] },
    { press: 'retry', sweep: true }, { press: 'open_once' },
  ] },
  '聞き直し → 残して終える → 失敗 → 試す': { stored: started, newer: true, steps: [
    { press: 'start' }, { press: 'keep_new', sticky: [{ match: new RegExp(`^fs\\.delete:${photo('c.jpg')}`) }] },
    { press: 'retry', sweep: true }, { press: 'open_once' },
  ] },
};

const settle = async () => {
  for (let i = 0; i < 30; i++) await flush();
};

/**
 * 1 組。`at`：`sweep` の印の `index` 番目の操作の、何番目の呼び出しに `mode` を入れるか。
 * `release`：返らない呼び出しを `before`（次の操作の前）・`mid`（次の操作の 2 つ目の呼び出しの後）・`after`（最後）で返す
 */
async function play(sequence, { index, at, mode, release }, tag) {
  wall.ms = NOW.getTime();
  const dev = device(sequence.stored());
  if (sequence.newer) addNewer(dev);
  const before = snapshot(dev);
  const ctl = makeController();
  const h = await launch(dev, { ctl });
  let releaseAt = Infinity;
  const releaseAll = () => {
    for (const r of ctl.releases.splice(0)) void r();
  };
  const call = ctl.call.bind(ctl);
  ctl.call = (op, effect) => {
    const result = call(op, effect);
    if (ctl.n >= releaseAt) {
      releaseAt = Infinity;
      releaseAll();
    }
    return result;
  };
  const pressed = new Set();
  const counts = [];
  let confirmed = null;
  const unchanged = (where) => {
    if (pressed.has('stop') && !pressed.has('delete_all')) deepEqual(snapshot(dev), before, `${tag} ${where}: 「やめる」の後に消えた`);
    if (sequence.newer && !pressed.has('delete_all')) newerIntact(dev);
  };
  for (const [i, step] of sequence.steps.entries()) {
    if (ctl.dead) break;
    ctl.sticky = step.sticky ? [...step.sticky] : [];
    if (i === index) ctl.fault = { at: ctl.n + at, mode };
    if (ctl.fired !== null && i > index) {
      if (release === 'before') releaseAll();
      else if (release === 'mid') releaseAt = ctl.n + 2;
      await settle();
      unchanged(`${i} の前`);
    }
    const view = h.flow.view();
    const offered = (view.kind === 'ask' || view.kind === 'failed') && view.actions.includes(step.press);
    const start = ctl.n;
    let job;
    if (step.press === 'start') job = h.flow.start();
    else if (step.press === 'foreground') job = h.flow.onForeground();
    else if (step.press === 'confirm') job = h.flow.confirm().then((r) => (confirmed = r));
    else job = h.flow.choose(step.press);
    if (offered) pressed.add(step.press === 'stop_again' ? 'stop' : step.press);
    let r = await drive(ctl, job);
    if (r.state === 'stuck') {
      releaseAll();
      r = await drive(ctl, job);
    }
    await settle();
    counts[i] = ctl.n - start;
    if (ctl.dead) break;
    const now = h.flow.view();
    if (now.kind === 'ask' || now.kind === 'failed') ok(now.actions.length > 0, `${tag}: 出口が無い`);
    unchanged(`${i} ${step.press}`);
  }
  releaseAll();
  for (let k = 0; k < 40 && !ctl.dead; k++) {
    await settle();
    if (!tick()) break;
  }
  await settle();
  unchanged('返った後');
  if (confirmed?.kind === 'reloading' && !ctl.dead) {
    equal(JSON.parse(dev.kv.get(AKEY) ?? 'null')?.startedAt, NEW_AT, `${tag}: 新しい確認の印が残っていない`);
  }
  // 故障の無い起動で、開ける所まで
  let end = null;
  for (let k = 0; k < 4 && end !== 'open' && end !== 'done'; k++) {
    const next = await launch(dev);
    const result = await runGate(next, (v) => {
      const keep = pressed.has('stop') && !pressed.has('delete_all') && v.actions.includes('stop') ? 'stop' : null;
      const action = keep ?? (v.actions.includes('keep_new') ? 'keep_new' : v.actions.includes('delete_all') ? 'delete_all' : v.actions[0]);
      if (!keep) pressed.add(action);
      return action;
    });
    end = result.end;
  }
  ok(end === 'open' || end === 'done', `${tag}: 開けない（${end}）`);
  // 「やめる」を保存できずに閉じて、期限の内に開き直した組だけは、続きが流れ得る（設計の限り）。上の起動はその限りの外
  if (sequence.newer && !pressed.has('delete_all')) newerIntact(dev);
  return { counts, fired: ctl.fired, dev };
}

for (const [title, sequence] of Object.entries(SEQUENCES)) {
  describe(title, () => {
    for (const [index, step] of sequence.steps.entries()) {
      if (!step.sweep) continue;
      test(`${index} 番目（${step.press}）から後の呼び出し × 5 通り × 返す位置 3 通り`, async (t) => {
        const clean = await play(sequence, { index: -1 }, '数える');
        // 押した操作と、その後の操作の呼び出しの数
        const total = clean.counts.slice(index).reduce((a, b) => a + (b ?? 0), 0);
        let runs = 0;
        ok(total > 0, '呼び出しが無い');
        for (let at = 1; at <= total; at++) {
          for (const mode of MODES) {
            for (const release of mode === 'hang' ? ['before', 'mid', 'after'] : ['before']) {
              const result = await play(sequence, { index, at, mode, release }, `${title} ${index}#${at} ${mode} ${release}`);
              ok(result.fired !== null, `${title} ${index}#${at} ${mode}: 故障が届いていない`);
              runs += 1;
            }
          }
        }
        t.diagnostic(`呼び出し ${total}：${runs} 組`);
      });
    }
  });
}

