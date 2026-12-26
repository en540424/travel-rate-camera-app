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

test('門：`settle` を呼ばない使い方でも、出れば書き込みの印は下りる（印が真のまま残らない）', () => {
  const g = F.createBusyGate();
  g.enter();
  assert.equal(g.running(), true);
  g.exit();
  assert.equal(g.running(), false);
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

test('連打の門：端末の時刻が戻った（差が負）時は通す（時刻が追いつくまで押せなくならない）', () => {
  let t = 10_000;
  const g = F.createTapGate(() => t, 700);
  assert.equal(g.tap(), true);
  t = 5_000; // 時刻が5秒戻った
  assert.equal(g.tap(), true, '差が負なら通す');
  t = 5_100;
  assert.equal(g.tap(), false, '通した時刻（5000）から数え直す');
  t = 5_700;
  assert.equal(g.tap(), true);
});

// ─── 結果 → 動き ──────────────────────────────────────────────────────────────────

const FB = '保存できませんでした';
const UN = '旅行が見つかりません';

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
    deferral: F.createLeaveDeferral(),
    apply: async () => ({ ok: true }),
    isFocused: () => true,
    fallbackError: FB,
    unavailableError: UN,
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

// ─── 道具が投げても門は開く・結果の形が違う時は失敗・前面でない成功の預かり・保存の前の確かめ ───────────────────────

test('門が閉じたままにならない：onStart・onBusy・onErrors が投げても、保存せず失敗として門を開ける', async () => {
  for (const which of ['onStart', 'onBusy', 'onErrors']) {
    let applied = 0;
    const { deps } = harness({
      leaveOnSuccess: false,
      apply: async () => { applied++; return { ok: true }; },
      [which]: (...a) => { if (which === 'onBusy' && a[0] === false) return; if (which === 'onErrors' && a[0].length > 0) return; throw new Error('tool'); },
    });
    assert.equal(await F.runApplyFlow(deps), 'failed', which);
    assert.equal(applied, 0, `${which}: 始められなかった操作は保存しない`);
    assert.equal(deps.gate.enter(), true, `${which}: 門は開いている`);
  }
});

test('門が閉じたままにならない：onLeave が投げたら、画面に残って門を開け、理由を出す。onStay・onBusy(false) が投げても門は開く', async () => {
  const a = harness({ onLeave: () => { throw new Error('nav'); } });
  assert.equal(await F.runApplyFlow(a.deps), 'failed');
  assert.ok(a.log.includes('busy:false'));
  assert.ok(a.log.includes(`errors:${JSON.stringify([FB])}`));
  assert.equal(a.deps.gate.enter(), true);
  const b = harness({ leaveOnSuccess: false, onStay: () => { throw new Error('x'); }, onBusy: (v) => { if (!v) throw new Error('y'); } });
  assert.equal(await F.runApplyFlow(b.deps), 'done');
  assert.equal(b.deps.gate.enter(), true, '後始末の道具が投げても、門は先に開けてある');
});

test('結果の形が違う（undefined・ok が真偽でない・オブジェクトでない）時は失敗として扱う（成功と取り違えて戻らない）', async () => {
  for (const bad of [undefined, null, 'ok', 1, {}, { ok: 'true' }, { ok: 1 }, []]) {
    const { deps, log } = harness({ apply: async () => bad });
    assert.equal(await F.runApplyFlow(deps), 'failed', JSON.stringify(bad));
    assert.ok(!log.includes('leave'));
    assert.equal(deps.gate.enter(), true);
  }
  assert.deepEqual(F.normalizeApplyResult({ ok: true, errors: ['a', 3, 'b'] }), { ok: true, errors: ['a', 'b'] });
  assert.deepEqual(F.normalizeApplyResult({ ok: false }), { ok: false });
});

test('前面にない時の成功（none）：戻る動きを預かり、前面に来た時に戻る（門と忙しい印は離れるまで閉じたまま）', async () => {
  const { deps, log } = harness({ isFocused: () => false });
  assert.equal(await F.runApplyFlow(deps), 'none');
  assert.ok(!log.includes('leave'), 'その時は戻らない');
  assert.equal(deps.gate.enter(), false, '成功した操作を押し直せない（二重に保存しない）');
  // 前面に来た時
  const calls = [];
  assert.equal(deps.deferral.resume({ leave: () => calls.push('leave'), release: () => calls.push('release') }), 'left');
  assert.deepEqual(calls, ['leave']);
  assert.equal(deps.deferral.resume({ leave: () => calls.push('leave2'), release: () => calls.push('release2') }), 'idle', '預かりは1回だけ');
  // 預かりが無い時の前面は何もしない
  const fresh = F.createLeaveDeferral();
  assert.equal(fresh.resume({ leave: () => { throw new Error('no'); }, release: () => { throw new Error('no'); } }), 'idle');
  // 戻る動きが投げたら、押せる状態へ戻す
  const d2 = F.createLeaveDeferral();
  d2.defer();
  const c2 = [];
  assert.equal(d2.resume({ leave: () => { throw new Error('nav'); }, release: () => c2.push('release') }), 'released');
  assert.deepEqual(c2, ['release']);
  // 前面にある成功・失敗は預からない
  const ok = harness();
  await F.runApplyFlow(ok.deps);
  assert.equal(ok.deps.deferral.resume({ leave: () => { throw new Error('no'); }, release: () => {} }), 'idle');
  const ng = harness({ isFocused: () => false, apply: async () => ({ ok: false }) });
  await F.runApplyFlow(ng.deps);
  assert.equal(ng.deps.deferral.resume({ leave: () => { throw new Error('no'); }, release: () => {} }), 'idle', '失敗は預からない');
});

test('保存の前の確かめ：旅行がもう無い（false）なら保存せず、理由を出して残る。確かめが投げたら通す。確かめが無ければ保存する', async () => {
  let applied = 0;
  const apply = async () => { applied++; return { ok: true }; };
  const gone = harness({ apply, precheck: async () => false });
  assert.equal(await F.runApplyFlow(gone.deps), 'failed');
  assert.equal(applied, 0, '旅行が無いなら保存しない');
  assert.ok(gone.log.includes(`errors:${JSON.stringify([UN])}`), '理由は「旅行が見つかりません」');
  assert.ok(!gone.log.includes('leave'));
  assert.equal(gone.deps.gate.enter(), true);
  const thrown = harness({ apply, precheck: async () => { throw new Error('db'); } });
  assert.equal(await F.runApplyFlow(thrown.deps), 'leave');
  assert.equal(applied, 1);
  const present = harness({ apply, precheck: async () => true });
  assert.equal(await F.runApplyFlow(present.deps), 'leave');
  assert.equal(applied, 2);
});

// ─── hook の判断（opts → 流れへ渡す値・戻る動き・旅行の確かめ・前面に来た時の後始末）─────────────────────────────
// W-16a の検品の書き換え M24〜M27 は、判断が hook にあったので `node --test` を通り抜けた。判断は純粋関数へ出し、ここで**実行して**確かめる。

/** 道具（`FlowTools`）の偽物。`log` に呼ばれた動きを積む。`trips` は旅行の一覧の読み取り（アーカイブ済みを含むもの） */
function tools(over = {}) {
  const log = [];
  const t = {
    gate: F.createBusyGate(),
    deferral: F.createLeaveDeferral(),
    readTrips: async () => { log.push('readTrips'); return over.trips ?? [{ id: 1 }, { id: 2 }]; },
    isFocused: () => over.focused ?? true,
    getStackIndex: () => (over.index === 'unknown' ? undefined : over.index ?? 1),
    getFallback: () => over.fallback ?? '/fallback',
    back: () => { log.push('back'); if (over.backThrows) throw new Error('nav'); },
    replace: (href) => { log.push(`replace:${typeof href === 'string' ? href : JSON.stringify(href)}`); if (over.replaceThrows) throw new Error('nav'); },
    fallbackError: FB,
    unavailableError: UN,
    setBusy: (b) => log.push(`busy:${b}`),
    setErrors: (e) => log.push(`errors:${JSON.stringify(e)}`),
    setDeleting: (d) => log.push(`deleting:${d}`),
  };
  return { tools: t, log };
}
const ok = async () => ({ ok: true });
const ng = async () => ({ ok: false, errors: ['x'] });

test('戻る動きの選び方（M25）：戻り先が無い（位置 0）なら fallback へ replace・戻れるなら back・位置が分からなければ back', () => {
  const a = tools({ index: 0, fallback: { pathname: '/p', params: { k: 1 } } });
  F.leaveFlow(a.tools);
  assert.deepEqual(a.log, ['replace:{"pathname":"/p","params":{"k":1}}'], '直接開かれた画面は戻り先へ置き換える（back しない）');
  const b = tools({ index: 1 });
  F.leaveFlow(b.tools);
  assert.deepEqual(b.log, ['back']);
  const c = tools({ index: 'unknown' });
  F.leaveFlow(c.tools);
  assert.deepEqual(c.log, ['back'], '位置が分からない時は back（今までと同じ）');
  const d = tools({ index: 3 });
  F.leaveFlow(d.tools);
  assert.deepEqual(d.log, ['back']);
});

test('戻り先は呼ぶ時点の値を使う（描画のたびに作り直した値でも、最後の値へ置き換える）', () => {
  let fb = '/old';
  const a = tools({ index: 0 });
  a.tools.getFallback = () => fb;
  fb = '/new';
  F.leaveFlow(a.tools);
  assert.deepEqual(a.log, ['replace:/new']);
});

test('旅行の確かめ（M27）：読んだ一覧に無ければ偽・あれば真。アーカイブ済み（一覧に含まれるもの）は「ある」。読み取りが投げたら投げる', async () => {
  assert.equal(await F.tripStillExists(5, async () => [{ id: 1 }, { id: 5 }]), true);
  assert.equal(await F.tripStillExists(5, async () => [{ id: 1 }, { id: 2 }]), false, '一覧に無い旅行は「無い」（`|| true` で常に通さない）');
  assert.equal(await F.tripStillExists(5, async () => []), false);
  assert.equal(await F.tripStillExists(5, async () => [{ id: 5, archived_at: '2026-01-01 00:00:00' }]), true, 'アーカイブ済みの旅行は「ある」');
  await assert.rejects(F.tripStillExists(5, async () => { throw new Error('db'); }));
});

test('opts → 流れ（M24）：leaveOnSuccess は true の時だけ離れる。省く・false・真偽でない値では、成功しても残る（一覧のチェックで画面を離れない）', async () => {
  for (const opts of [{}, { leaveOnSuccess: false }, { leaveOnSuccess: 1 }, { leaveOnSuccess: 'true' }, { intent: 'delete' }, { requireTripId: 1 }]) {
    const { tools: t, log } = tools();
    const action = await F.runApplyFlow(F.buildApplyFlowDeps(t, ok, opts));
    assert.equal(action, 'done', JSON.stringify(opts));
    assert.ok(!log.includes('back') && !log.some((l) => l.startsWith('replace:')), `${JSON.stringify(opts)}: 離れない`);
    assert.equal(t.gate.enter(), true, '残る時は門を戻す');
  }
  const { tools: t, log } = tools();
  assert.equal(await F.runApplyFlow(F.buildApplyFlowDeps(t, ok, { leaveOnSuccess: true })), 'leave');
  assert.deepEqual(log, ['busy:true', 'errors:[]', 'back']);
  assert.equal(t.gate.enter(), false, '離れる時は門を閉じたまま');
});

test('opts → 流れ：離れる動きは位置で選ぶ（直接開かれた画面は fallback へ置き換え。戻る動きが投げたら残って理由・門を戻す）', async () => {
  const a = tools({ index: 0, fallback: '/proplus/lists' });
  assert.equal(await F.runApplyFlow(F.buildApplyFlowDeps(a.tools, ok, { leaveOnSuccess: true })), 'leave');
  assert.deepEqual(a.log, ['busy:true', 'errors:[]', 'replace:/proplus/lists']);
  const b = tools({ index: 0, replaceThrows: true });
  assert.equal(await F.runApplyFlow(F.buildApplyFlowDeps(b.tools, ok, { leaveOnSuccess: true })), 'failed');
  assert.equal(b.tools.gate.enter(), true, '戻れなかった時は門を戻す');
  assert.ok(b.log.includes(`errors:${JSON.stringify([FB])}`));
});

test('opts → 流れ：失敗した時は離れない（leaveOnSuccess でも）・理由を出す', async () => {
  const { tools: t, log } = tools();
  assert.equal(await F.runApplyFlow(F.buildApplyFlowDeps(t, ng, { leaveOnSuccess: true })), 'failed');
  assert.ok(!log.includes('back'));
  assert.ok(log.includes('errors:["x"]'));
});

test('opts → 流れ：requireTripId が数の時だけ旅行を確かめる。無ければ保存せず「見つかりません」・省く／null なら読まない', async () => {
  for (const opts of [{}, { requireTripId: null }, { requireTripId: undefined }]) {
    let applied = 0;
    const { tools: t, log } = tools();
    await F.runApplyFlow(F.buildApplyFlowDeps(t, async () => { applied++; return { ok: true }; }, opts));
    assert.equal(applied, 1, JSON.stringify(opts));
    assert.ok(!log.includes('readTrips'), `${JSON.stringify(opts)}: 旅行を読まない`);
  }
  // 旅行がある：保存する
  let applied = 0;
  const present = tools({ trips: [{ id: 1 }, { id: 7 }] });
  assert.equal(await F.runApplyFlow(F.buildApplyFlowDeps(present.tools, async () => { applied++; return { ok: true }; }, { leaveOnSuccess: true, requireTripId: 7 })), 'leave');
  assert.equal(applied, 1);
  assert.deepEqual(present.log.filter((l) => l === 'readTrips'), ['readTrips']);
  // 旅行が無い（消えた）：保存しない・理由は「旅行が見つかりません」・離れない・門を戻す
  const gone = tools({ trips: [{ id: 1 }, { id: 2 }] });
  assert.equal(await F.runApplyFlow(F.buildApplyFlowDeps(gone.tools, async () => { applied++; return { ok: true }; }, { leaveOnSuccess: true, requireTripId: 7 })), 'failed');
  assert.equal(applied, 1, '旅行が無ければ保存しない（M27：確かめが常に通らない）');
  assert.ok(gone.log.includes(`errors:${JSON.stringify([UN])}`));
  assert.ok(!gone.log.includes('back'));
  assert.equal(gone.tools.gate.enter(), true);
  // アーカイブ済み（終了した）旅行：一覧にあれば「ある」。保存する
  const archived = tools({ trips: [{ id: 7, archived_at: '2026-05-01 00:00:00' }] });
  assert.equal(await F.runApplyFlow(F.buildApplyFlowDeps(archived.tools, async () => { applied++; return { ok: true }; }, { leaveOnSuccess: true, requireTripId: 7 })), 'leave');
  assert.equal(applied, 2, '終了しただけの旅行には保存できる');
  // 旅行の読み取りが投げた：確かめられないので通す
  const bad = tools();
  bad.tools.readTrips = async () => { throw new Error('db'); };
  assert.equal(await F.runApplyFlow(F.buildApplyFlowDeps(bad.tools, async () => { applied++; return { ok: true }; }, { requireTripId: 7 })), 'done');
  assert.equal(applied, 3);
});

test('opts → 流れ：intent: delete の時だけ、始める時に deleting を立て、残る時（失敗）に外す。離れる時は外さない。intent が無ければ触らない', async () => {
  const fail = tools();
  await F.runApplyFlow(F.buildApplyFlowDeps(fail.tools, ng, { leaveOnSuccess: true, intent: 'delete' }));
  assert.deepEqual(fail.log.filter((l) => l.startsWith('deleting:')), ['deleting:true', 'deleting:false']);
  const left = tools();
  assert.equal(await F.runApplyFlow(F.buildApplyFlowDeps(left.tools, ok, { leaveOnSuccess: true, intent: 'delete' })), 'leave');
  assert.deepEqual(left.log.filter((l) => l.startsWith('deleting:')), ['deleting:true'], '離れる画面の印は戻さない（消えかけの表示を出さない）');
  for (const opts of [{}, { leaveOnSuccess: true }, { intent: undefined }]) {
    const t = tools();
    await F.runApplyFlow(F.buildApplyFlowDeps(t.tools, ng, opts));
    assert.deepEqual(t.log.filter((l) => l.startsWith('deleting:')), [], JSON.stringify(opts));
  }
  // 削除でも、確かめで止まった時は印を外す（残る）
  const gone = tools({ trips: [] });
  await F.runApplyFlow(F.buildApplyFlowDeps(gone.tools, ok, { leaveOnSuccess: true, intent: 'delete', requireTripId: 3 }));
  assert.deepEqual(gone.log.filter((l) => l.startsWith('deleting:')), ['deleting:true', 'deleting:false']);
});

test('opts → 流れ：前面でない間の成功は離れず預かり、前面に来た時に戻る（位置で back／replace）', async () => {
  const a = tools({ focused: false, index: 1 });
  assert.equal(await F.runApplyFlow(F.buildApplyFlowDeps(a.tools, ok, { leaveOnSuccess: true })), 'none');
  assert.ok(!a.log.includes('back'));
  assert.equal(F.resumeDeferredLeave(a.tools), 'left');
  assert.deepEqual(a.log.filter((l) => l === 'back'), ['back']);
  assert.equal(F.resumeDeferredLeave(a.tools), 'idle', '預かりは1回だけ');
  const b = tools({ focused: false, index: 0, fallback: '/home' });
  await F.runApplyFlow(F.buildApplyFlowDeps(b.tools, ok, { leaveOnSuccess: true }));
  assert.equal(F.resumeDeferredLeave(b.tools), 'left');
  assert.ok(b.log.includes('replace:/home'));
});

test('前面に来た時の後始末（M26）：戻れなければ門・忙しい印・削除中の印を戻す（門が閉じたままにならない）', async () => {
  const a = tools({ focused: false, index: 1, backThrows: true });
  await F.runApplyFlow(F.buildApplyFlowDeps(a.tools, ok, { leaveOnSuccess: true, intent: 'delete' }));
  assert.equal(a.tools.gate.enter(), false, '預かっている間は閉じたまま');
  assert.equal(F.resumeDeferredLeave(a.tools), 'released');
  assert.equal(a.tools.gate.enter(), true, '戻れなかった時は門を戻す（押せる）');
  assert.ok(a.log.includes('busy:false') && a.log.includes('deleting:false'), '忙しい印・削除中の印も戻す');
  const b = tools({ focused: false, index: 0, replaceThrows: true });
  await F.runApplyFlow(F.buildApplyFlowDeps(b.tools, ok, { leaveOnSuccess: true }));
  assert.equal(F.resumeDeferredLeave(b.tools), 'released');
  assert.equal(b.tools.gate.enter(), true);
  // 預かりが無ければ何も呼ばない
  const c = tools();
  assert.equal(F.resumeDeferredLeave(c.tools), 'idle');
  assert.deepEqual(c.log, []);
});
