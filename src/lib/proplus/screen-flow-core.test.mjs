/**
 * Pro+ の画面に共通の「操作の流れ」（`screen-flow-core.ts`）：`apply` の結果 → 戻る・残って理由・何もしない、二重の押下、前面でない時は戻らない。
 * W-14 の独立検品 中②・小1・小2。メモ以外の画面（リスト・リマインダー・添付・検索）も同じ関数を使う。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import './proplus-v2-fixtures.mjs'; // `.ts` を読む登録

const F = await import('./screen-flow-core.ts');

// ─── 二重の押下 ───────────────────────────────────────────────────────────────────

test('門：入ったら閉じ、出るまで次は入れない。同期で切り替わる（再描画を待たない）', () => {
  const g = F.createBusyGate();
  assert.equal(g.enter(), true);
  assert.equal(g.enter(), false, '続けての2回目は通らない');
  assert.equal(g.enter(), false);
  g.exit();
  assert.equal(g.enter(), true, '出た後は入れる');
});

test('連打の門：窓の間は通さない。窓を過ぎたら通す（時計は渡す）', () => {
  let t = 1000;
  const g = F.createTapGate(() => t, 700);
  assert.equal(g.tap(), true);
  t = 1100;
  assert.equal(g.tap(), false);
  t = 1699;
  assert.equal(g.tap(), false, '窓の中（直前に通した 1000 から 700 未満）');
  t = 1700;
  assert.equal(g.tap(), true, 'ちょうど窓を過ぎたら通す');
  t = 1701;
  assert.equal(g.tap(), false, '通した時刻から数え直す');
  // 最初の1回は、時計が 0 付近でも通る
  assert.equal(F.createTapGate(() => 0).tap(), true);
});

// ─── 結果 → 動き ──────────────────────────────────────────────────────────────────

const FB = '保存できませんでした';

test('失敗の理由の行：空・空白だけを捨て、同じ文は1つ。1行も残らなければ一般の失敗の文（失敗なのに何も出さない画面を作らない）', () => {
  assert.deepEqual(F.failureLines(['a', 'b'], FB), ['a', 'b']);
  assert.deepEqual(F.failureLines(['a', 'a', ' ', ''], FB), ['a']);
  assert.deepEqual(F.failureLines([], FB), [FB]);
  assert.deepEqual(F.failureLines(undefined, FB), [FB]);
  assert.deepEqual(F.failureLines(['  ', ''], FB), [FB]);
});

test('結果 → 動き（全組）：失敗は必ず「残って理由」。成功は、戻る設定なら前面の時だけ戻る・前面でなければ何もしない・戻らない設定なら残る', () => {
  for (const focused of [true, false]) for (const leaveOnSuccess of [true, false]) {
    const ctx = { focused, leaveOnSuccess, fallbackError: FB };
    const ok = F.settleApply({ ok: true }, ctx);
    assert.deepEqual(ok, { action: leaveOnSuccess ? (focused ? 'leave' : 'none') : 'done', errors: [] }, `ok ${focused}/${leaveOnSuccess}`);
    // 失敗：前面かどうか・戻る設定に依らず、戻らず、理由を出す（成功と見せない）
    assert.deepEqual(F.settleApply({ ok: false, errors: ['x'] }, ctx), { action: 'failed', errors: ['x'] }, `fail ${focused}/${leaveOnSuccess}`);
    assert.deepEqual(F.settleApply({ ok: false }, ctx), { action: 'failed', errors: [FB] }, '理由が無い失敗も、一般の文を出す');
  }
  // ok が真でない値（undefined・'true' など）は成功にしない
  for (const bad of [undefined, null, 'true', 1, 0]) {
    assert.equal(F.settleApply({ ok: bad }, { focused: true, leaveOnSuccess: true, fallbackError: FB }).action, 'failed', String(bad));
  }
});

// ─── 1回の流れ ──────────────────────────────────────────────────────────────────

function harness(over = {}) {
  const log = [];
  const deps = {
    gate: F.createBusyGate(),
    apply: async () => ({ ok: true }),
    isFocused: () => true,
    fallbackError: FB,
    leaveOnSuccess: true,
    onBusy: (b) => log.push(`busy:${b}`),
    onErrors: (e) => log.push(`errors:${JSON.stringify(e)}`),
    onLeave: () => log.push('leave'),
    onStart: () => log.push('start'),
    onStay: () => log.push('stay'),
    ...over,
  };
  return { deps, log };
}

test('流れ：成功して前面にある → 戻る。離れる時は門も忙しい印も戻さない（戻る動きの間に押し直せない）', async () => {
  const { deps, log } = harness();
  assert.equal(await F.runApplyFlow(deps), 'leave');
  assert.deepEqual(log, ['busy:true', 'errors:[]', 'start', 'leave']);
  assert.equal(deps.gate.enter(), false, '戻る間は門が閉じたまま');
});

test('流れ：失敗 → 戻らず、理由を出し、印を戻して、また押せる（入力を残す）', async () => {
  const { deps, log } = harness({ apply: async () => ({ ok: false, errors: ['保存できません'] }) });
  assert.equal(await F.runApplyFlow(deps), 'failed');
  assert.deepEqual(log, ['busy:true', 'errors:[]', 'start', 'busy:false', 'errors:["保存できません"]', 'stay']);
  assert.equal(deps.gate.enter(), true, '失敗の後はまた押せる');
});

test('流れ：apply が投げても失敗として理由（一般の文）を出し、戻らない・印を戻す', async () => {
  const { deps, log } = harness({ apply: async () => { throw new Error('boom'); } });
  assert.equal(await F.runApplyFlow(deps), 'failed');
  assert.ok(log.includes(`errors:${JSON.stringify([FB])}`));
  assert.ok(!log.includes('leave'));
  assert.equal(deps.gate.enter(), true);
});

test('流れ：保存の間に利用者が戻る操作をした（前面でない）→ 成功しても戻らない（2画面ぶん戻らない）。失敗なら何も戻さず理由だけ', async () => {
  const a = harness({ isFocused: () => false });
  assert.equal(await F.runApplyFlow(a.deps), 'none');
  assert.ok(!a.log.includes('leave'), '前面でなければ戻らない');
  assert.ok(!a.log.includes('stay'), '離れる画面の状態は戻さない');
  // 前面かの確認は、保存が終わった後に行う（保存の前の値を使わない）
  let focused = true;
  const b = harness({ isFocused: () => focused, apply: async () => { focused = false; return { ok: true }; } });
  assert.equal(await F.runApplyFlow(b.deps), 'none');
  const c = harness({ isFocused: () => false, apply: async () => ({ ok: false, errors: ['x'] }) });
  assert.equal(await F.runApplyFlow(c.deps), 'failed');
  // 前面の確かめが投げた時は、成功を失敗と見せない（前面として扱う）
  const d = harness({ isFocused: () => { throw new Error('no nav'); } });
  assert.equal(await F.runApplyFlow(d.deps), 'leave');
});

test('流れ：戻らない設定（一覧の固定・並べ替え）→ 成功は残り（done）、印を戻す。離れない', async () => {
  const { deps, log } = harness({ leaveOnSuccess: false });
  assert.equal(await F.runApplyFlow(deps), 'done');
  assert.deepEqual(log, ['busy:true', 'errors:[]', 'start', 'busy:false', 'stay']);
  assert.equal(deps.gate.enter(), true);
});

test('二重の押下：保存の間の2回目・3回目は apply を呼ばない（再描画の前でも）。1回しか保存されない', async () => {
  let calls = 0;
  let release;
  const wait = new Promise((r) => { release = r; });
  const gate = F.createBusyGate();
  const mk = () => harness({ gate, leaveOnSuccess: false, apply: async () => { calls++; await wait; return { ok: true }; } }).deps;
  const p1 = F.runApplyFlow(mk());
  const p2 = F.runApplyFlow(mk());
  const p3 = F.runApplyFlow(mk());
  await new Promise((r) => setImmediate(r)); // 3回とも押された後で、保存を終わらせる（門が無いと、3回とも apply が呼ばれる）
  release();
  assert.deepEqual(await Promise.all([p1, p2, p3]), ['done', 'busy', 'busy']);
  assert.equal(calls, 1);
  // 終わった後は、また1回通る
  assert.equal(await F.runApplyFlow(mk()), 'done');
  assert.equal(calls, 2);
});

test('流れ：門が閉じている時は、忙しい印・理由の消去・始まりの道具を一切呼ばない', async () => {
  const gate = F.createBusyGate();
  gate.enter();
  const { deps, log } = harness({ gate });
  assert.equal(await F.runApplyFlow(deps), 'busy');
  assert.deepEqual(log, []);
});

test('流れ：始める時に前の失敗の理由を消す（失敗が積み重ならない）', async () => {
  const { deps, log } = harness({ leaveOnSuccess: false });
  await F.runApplyFlow(deps);
  assert.equal(log[1], 'errors:[]');
});
