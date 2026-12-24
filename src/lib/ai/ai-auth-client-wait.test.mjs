/**
 * PX-04 案B（A6 §6-2）：会話のつなぎ直しだけの、トークンの交換の上限（`getGatewayToken` の `maxWaitMs`）。偽の時計。
 *
 * 実行: node --test src/lib/ai/ai-auth-client-wait.test.mjs
 */
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

register('../proplus/ts-resolve-hook.mjs', import.meta.url);
register('./ai-auth-client-test-hook.mjs', import.meta.url);

const flush = () => new Promise((r) => setImmediate(r));
const settled = async (promise) => {
  let out;
  void promise.then((r) => { out = r; });
  await flush();
  await flush();
  return () => out;
};

function setup(ctx) {
  ctx.mock.timers.enable({ apis: ['setTimeout'] });
  const log = { proofs: 0, fetches: 0, release: [] };
  // 1 回目の証拠の取り出しは固まる（手で解くまで返らない）
  globalThis.__proofs = () => {
    log.proofs += 1;
    if (log.proofs === 1) return new Promise((resolve) => log.release.push(resolve));
    return Promise.resolve([{ jws: 'j' }]);
  };
  globalThis.fetch = async () => {
    log.fetches += 1;
    return { status: 200, json: async () => ({ token: `tok-${log.fetches}`, expires_at: new Date(Date.now() + 600_000).toISOString() }) };
  };
  return log;
}

test('A-1 上限なし：同時の要求は 1 本の交換を共有し、証拠が返らなければ 10 秒で「もう一度」で直り得る失敗にする', async (ctx) => {
  const log = setup(ctx);
  const M = await import('./ai-auth-client.ts?a1');
  const one = await settled(M.getGatewayToken('https://r', 'u'));
  const two = await settled(M.getGatewayToken('https://r', 'u'));
  ctx.mock.timers.tick(9_999);
  await flush();
  assert.deepEqual([log.proofs, one(), two()], [1, undefined, undefined]);
  ctx.mock.timers.tick(1);
  await flush();
  await flush();
  // 契約が無いとは言わない（not_entitled ではない）。送っていない
  assert.deepEqual([one(), two(), log.fetches], [{ ok: false, code: 'unknown', unverified: true }, { ok: false, code: 'unknown', unverified: true }, 0]);
  // 止まった 1 回が次の回を止めない。遅れて届いた証拠では交換しない
  const next = await settled(M.getGatewayToken('https://r', 'u'));
  assert.deepEqual([next().token, log.proofs], ['tok-1', 2]);
  log.release[0]([{ jws: 'old' }]);
  await flush();
  await flush();
  assert.equal(log.fetches, 1);
  assert.equal((await M.getGatewayToken('https://r', 'u')).token, 'tok-1');
});

test('A-9 上限の前に返った証拠は使う：共有している 2 本は同じトークンを受け、通信は 1 回', async (ctx) => {
  const log = setup(ctx);
  const M = await import('./ai-auth-client.ts?a9');
  const one = await settled(M.getGatewayToken('https://r', 'u'));
  const two = await settled(M.getGatewayToken('https://r', 'u'));
  ctx.mock.timers.tick(5_000);
  log.release[0]([{ jws: 'j' }]);
  await flush();
  await flush();
  await flush();
  assert.deepEqual([one().token, two().token, log.proofs, log.fetches], ['tok-1', 'tok-1', 1, 1]);
});

test('A-2 上限あり：固まった交換を引き継がず、上限で通信の失敗にする。次の試しは自分の交換で取れる', async (ctx) => {
  const log = setup(ctx);
  const M = await import('./ai-auth-client.ts?a2');
  // ほかの入口の交換が固まっている
  void M.getGatewayToken('https://r', 'u');
  const resumed = await settled(M.getGatewayToken('https://r', 'u', { maxWaitMs: 6_000 }));
  assert.equal(resumed().token, 'tok-1', '固まった交換に相乗りしない');
  assert.equal(log.proofs, 2);
});

test('A-3 上限あり：自分の交換が固まれば、上限ちょうどで打ち切る。ほかの入口の共有には載せない', async (ctx) => {
  const log = setup(ctx);
  const M = await import('./ai-auth-client.ts?a3');
  const first = await settled(M.getGatewayToken('https://r', 'u', { maxWaitMs: 6_000 }));
  ctx.mock.timers.tick(5_999);
  await flush();
  assert.equal(first(), undefined);
  ctx.mock.timers.tick(1);
  await flush();
  await flush();
  assert.deepEqual(first(), { ok: false, code: 'offline' });
  const next = await settled(M.getGatewayToken('https://r', 'u'));
  assert.equal(next().token, 'tok-1');
  assert.equal(log.proofs, 2);
});

/** すぐ返る証拠と、状態・本文を指定できる中継 */
function quick(reply) {
  const log = { fetches: 0 };
  globalThis.__proofs = () => Promise.resolve([{ jws: 'j' }]);
  globalThis.fetch = async () => {
    log.fetches += 1;
    return reply?.(log.fetches) ?? { status: 200, json: async () => ({ token: `tok-${log.fetches}`, expires_at: new Date(Date.now() + 600_000).toISOString() }) };
  };
  return log;
}

test('A-4 上限あり：使えるトークンがあれば交換しない。別の利用者のトークンは使わない', async () => {
  const log = quick();
  const M = await import('./ai-auth-client.ts?a4');
  assert.equal((await M.getGatewayToken('https://r', 'u')).token, 'tok-1');
  assert.equal((await M.getGatewayToken('https://r', 'u', { maxWaitMs: 6_000 })).token, 'tok-1');
  assert.equal(log.fetches, 1);
  assert.equal((await M.getGatewayToken('https://r', 'v', { maxWaitMs: 6_000 })).token, 'tok-2');
});

test('A-5 本文を読めない 5xx：つなぎ直し（上限あり）だけ一時的な失敗。ほかの入口の答えは変えない', async () => {
  quick(() => ({ status: 502, json: async () => { throw new Error('html'); } }));
  const M = await import('./ai-auth-client.ts?a5');
  assert.deepEqual(await M.getGatewayToken('https://r', 'u', { maxWaitMs: 6_000 }), { ok: false, code: 'provider_error' });
  assert.deepEqual(await M.getGatewayToken('https://r', 'u'), { ok: false, code: 'unknown' });
  quick(() => ({ status: 404, json: async () => { throw new Error('html'); } }));
  assert.deepEqual(await M.getGatewayToken('https://r', 'u', { maxWaitMs: 6_000 }), { ok: false, code: 'unknown' });
});

test('A-6 遅れて届いた前の交換は、後から始めた交換の答えを上書きしない', async (ctx) => {
  const log = setup(ctx);
  const M = await import('./ai-auth-client.ts?a6');
  const first = await settled(M.getGatewayToken('https://r', 'u', { maxWaitMs: 6_000 }));
  ctx.mock.timers.tick(6_000);
  await flush();
  assert.equal(first().ok, false);
  const second = await settled(M.getGatewayToken('https://r', 'u', { maxWaitMs: 6_000 }));
  assert.equal(second().token, 'tok-1');
  log.release[0]([{ jws: 'old' }]);
  await flush();
  await flush();
  await flush();
  assert.equal(log.fetches, 2, '前の交換も中継へは届いた');
  assert.equal((await M.getGatewayToken('https://r', 'u')).token, 'tok-1');
});

test('A-7 後から始めた交換が失敗しても、先に始めた良い答えは保存する', async (ctx) => {
  ctx.mock.timers.enable({ apis: ['setTimeout'] });
  const release = [];
  let fetches = 0;
  globalThis.__proofs = () => Promise.resolve([{ jws: 'j' }]);
  globalThis.fetch = () => new Promise((resolve) => {
    fetches += 1;
    release.push(resolve);
    // 3 本目（保存されていない時だけ起きる）は待たせない
    if (fetches > 2) resolve({ status: 503, json: async () => ({ error: 'budget_stop' }) });
  });
  const M = await import('./ai-auth-client.ts?a7');
  const first = await settled(M.getGatewayToken('https://r', 'u', { maxWaitMs: 6_000 }));
  const second = await settled(M.getGatewayToken('https://r', 'u', { maxWaitMs: 6_000 }));
  release[1]({ status: 503, json: async () => ({ error: 'budget_stop' }) });
  await flush();
  await flush();
  assert.equal(second().ok, false);
  release[0]({ status: 200, json: async () => ({ token: 'good', expires_at: new Date(Date.now() + 600_000).toISOString() }) });
  await flush();
  await flush();
  assert.equal(first().token, 'good');
  assert.equal((await M.getGatewayToken('https://r', 'u')).token, 'good');
  assert.equal(fetches, 2);
});

test('A-8 証拠と通信は合わせて 20 秒：証拠に 9 秒かかれば、通信は残りの 11 秒で打ち切る', async (ctx) => {
  ctx.mock.timers.enable({ apis: ['setTimeout'] });
  globalThis.__proofs = () => new Promise((resolve) => setTimeout(() => resolve([{ jws: 'j' }]), 9_000));
  globalThis.fetch = (_url, init) => new Promise((_resolve, reject) => init.signal.addEventListener('abort', () => reject(new Error('aborted'))));
  const M = await import('./ai-auth-client.ts?a8');
  const got = await settled(M.getGatewayToken('https://r', 'u'));
  ctx.mock.timers.tick(9_000);
  await flush();
  await flush();
  ctx.mock.timers.tick(10_999);
  await flush();
  assert.equal(got(), undefined);
  ctx.mock.timers.tick(1);
  await flush();
  await flush();
  assert.deepEqual(got(), { ok: false, code: 'offline' });
});

test('A-10 403 の後の交換し直しで証拠が返らない：契約が無いとは言わず、60 秒の間隔も使わない。証拠が直ればすぐ交換し直す', async (ctx) => {
  ctx.mock.timers.enable({ apis: ['setTimeout'] });
  let stall = true;
  let fetches = 0;
  globalThis.__proofs = () => (stall ? new Promise(() => {}) : Promise.resolve([{ jws: 'j' }]));
  globalThis.fetch = async () => { fetches += 1; return { status: 200, json: async () => ({ token: 'fresh', expires_at: new Date(Date.now() + 600_000).toISOString() }) }; };
  const M = await import('./ai-auth-client.ts?a10');
  const got = await settled(M.reexchangeAfterDenied('https://r', 'u', 'old'));
  ctx.mock.timers.tick(10_000);
  await flush();
  await flush();
  await flush();
  assert.deepEqual([got(), fetches], [{ ok: false, code: 'unknown' }, 0]);
  stall = false;
  assert.deepEqual(await M.reexchangeAfterDenied('https://r', 'u', 'old'), { ok: true, token: 'fresh' });
  assert.equal(fetches, 1);
});

test('A-11 証拠の読み取りが投げた時も、403 の後は契約が無いと言わない。通信した交換の失敗も同じで、間隔は使う', async () => {
  let throws = true;
  let fetches = 0;
  globalThis.__proofs = () => (throws ? Promise.reject(new Error('native')) : Promise.resolve([{ jws: 'j' }]));
  globalThis.fetch = async () => { fetches += 1; return { status: 503, json: async () => ({ error: 'budget_stop' }) }; };
  const M = await import('./ai-auth-client.ts?a11');
  assert.deepEqual(await M.reexchangeAfterDenied('https://r', 'u', 'old'), { ok: false, code: 'unknown' });
  throws = false;
  assert.deepEqual(await M.reexchangeAfterDenied('https://r', 'u', 'old'), { ok: false, code: 'budget_stop' });
  assert.deepEqual(await M.reexchangeAfterDenied('https://r', 'u', 'old'), { ok: false, code: 'budget_stop' });
  assert.equal(fetches, 1);
});

test('A-15 間隔の中：直前の失敗が通信などなら「少し待って」。別のトークン・別の利用者の失敗は持ち込まない', async (ctx) => {
  let now = 1_000_000;
  ctx.mock.method(Date, 'now', () => now);
  let fetches = 0;
  globalThis.__proofs = () => Promise.resolve([{ jws: 'j' }]);
  globalThis.fetch = async () => { fetches += 1; throw new Error('network'); };
  const M = await import('./ai-auth-client.ts?a15');
  assert.deepEqual(await M.reexchangeAfterDenied('https://r', 'u', 'old'), { ok: false, code: 'offline' });
  now += 59_999;
  assert.deepEqual(await M.reexchangeAfterDenied('https://r', 'u', 'old'), { ok: false, code: 'rate_limited' });
  assert.equal(await M.reexchangeAfterDenied('https://r', 'u', 'other'), null);
  assert.equal(fetches, 1);
  assert.deepEqual(await M.reexchangeAfterDenied('https://r', 'v', 'v-old'), { ok: false, code: 'offline' });
  assert.equal(fetches, 2);
});

test('A-17 失敗から 5 秒未満は最初の失敗の種類のまま。5 秒から後と、時計が戻った時は「少し待って」', async (ctx) => {
  let now = 1_000_000;
  ctx.mock.method(Date, 'now', () => now);
  globalThis.__proofs = () => Promise.resolve([{ jws: 'j' }]);
  // 失敗が返るまでに 20 秒かかる（時間切れ）。5 秒は失敗した時から数える
  globalThis.fetch = async () => { now += 20_000; throw new Error('network'); };
  const M = await import('./ai-auth-client.ts?a17');
  await M.reexchangeAfterDenied('https://r', 'u', 'old');
  const failedAt = now;
  for (const [elapsed, code] of [[0, 'offline'], [4_999, 'offline'], [5_000, 'rate_limited'], [-1, 'rate_limited']]) {
    now = failedAt + elapsed;
    assert.deepEqual(await M.reexchangeAfterDenied('https://r', 'u', 'old'), { ok: false, code }, String(elapsed));
  }
});

test('A-18 同時の 3 つは 1 本の交換し直しを分け合い、同じ答えを受ける（通る時・通信の失敗の時）', async (ctx) => {
  for (const [n, fetch, expected] of [
    ['a18', async () => ({ status: 200, json: async () => ({ token: 'fresh', expires_at: new Date(Date.now() + 600_000).toISOString() }) }), { ok: true, token: 'fresh' }],
    ['a18b', async () => { throw new Error('network'); }, { ok: false, code: 'offline' }],
  ]) {
    let fetches = 0;
    globalThis.__proofs = () => Promise.resolve([{ jws: 'j' }]);
    globalThis.fetch = (...args) => { fetches += 1; return fetch(...args); };
    const M = await import(`./ai-auth-client.ts?${n}`);
    const all = await Promise.all([1, 2, 3].map(() => M.reexchangeAfterDenied('https://r', 'u', 'old')));
    assert.deepEqual([all, fetches], [[expected, expected, expected], 1], n);
  }
});

test('A-19 契約が本当に無い人が 10 分押し続けても、交換し直しは 60 秒に 1 回（交換し直しだけで 10 回。トークンの取り直しの交換は含まない）', async (ctx) => {
  let now = 1_000_000;
  ctx.mock.method(Date, 'now', () => now);
  let fetches = 0;
  globalThis.__proofs = () => Promise.resolve([{ jws: 'j' }]);
  globalThis.fetch = async () => { fetches += 1; return { status: 403, json: async () => ({ error: 'not_entitled' }) }; };
  const M = await import('./ai-auth-client.ts?a19');
  for (const start = now; now < start + 600_000; now += 1_000) assert.equal(await M.reexchangeAfterDenied('https://r', 'u', 'old'), null);
  assert.equal(fetches, 10);
});

test('A-20 事業者の失敗も、5 秒未満はそのまま・それより後は「少し待って」', async () => {
  const { reexchangeWaitCode } = await import('./ai-auth-core.ts');
  assert.deepEqual([reexchangeWaitCode('provider_error', 4_999), reexchangeWaitCode('provider_error', 5_000)], ['provider_error', 'rate_limited']);
});

test('A-16 確定した拒否の後と、交換が通った後は、間隔の中でも失敗を持ち越さない', async (ctx) => {
  let now = 1_000_000;
  ctx.mock.method(Date, 'now', () => now);
  let reply = 'offline';
  globalThis.__proofs = () => Promise.resolve([{ jws: 'j' }]);
  globalThis.fetch = async () => {
    if (reply === 'offline') throw new Error('network');
    if (reply === 'denied') return { status: 403, json: async () => ({ error: 'not_entitled' }) };
    return { status: 200, json: async () => ({ token: 'fresh', expires_at: new Date(now + 600_000).toISOString() }) };
  };
  const M = await import('./ai-auth-client.ts?a16');
  await M.reexchangeAfterDenied('https://r', 'u', 'old');
  now += 60_000;
  reply = 'denied';
  assert.equal(await M.reexchangeAfterDenied('https://r', 'u', 'old'), null);
  assert.equal(await M.reexchangeAfterDenied('https://r', 'u', 'old'), null);
  now += 60_000;
  reply = 'ok';
  assert.deepEqual(await M.reexchangeAfterDenied('https://r', 'v', 'v-old'), { ok: true, token: 'fresh' });
  assert.equal(await M.reexchangeAfterDenied('https://r', 'v', 'fresh'), null);
});

test('A-12 別の利用者の交換は、前の利用者の固まった交換に乗らず、前の交換の終わりで共有を外されない', async (ctx) => {
  ctx.mock.timers.enable({ apis: ['setTimeout'] });
  let proofs = 0;
  globalThis.__proofs = () => { proofs += 1; return new Promise(() => {}); };
  const M = await import('./ai-auth-client.ts?a12');
  const a = await settled(M.getGatewayToken('https://r', 'a'));
  ctx.mock.timers.tick(5_000);
  await flush();
  const b = await settled(M.getGatewayToken('https://r', 'b'));
  assert.equal(proofs, 2);
  ctx.mock.timers.tick(5_000);
  await flush();
  await flush();
  await flush();
  assert.deepEqual([a()?.ok, b()], [false, undefined]);
  void M.getGatewayToken('https://r', 'b');
  await flush();
  await flush();
  assert.equal(proofs, 2, 'b の交換は共有のまま');
});

test('A-13 時計は後に残さない：成功・証拠なし・通信の失敗のどれでも', async () => {
  const realSet = globalThis.setTimeout;
  const realClear = globalThis.clearTimeout;
  const live = new Set();
  globalThis.setTimeout = (fn, ms, ...rest) => { const id = realSet(fn, ms, ...rest); if (ms >= 1_000) live.add(id); return id; };
  globalThis.clearTimeout = (id) => { live.delete(id); realClear(id); };
  try {
    const M = await import('./ai-auth-client.ts?a13');
    for (const [list, fetch] of [
      [[{ jws: 'j' }], async () => ({ status: 200, json: async () => ({ token: 't', expires_at: new Date(Date.now() + 600_000).toISOString() }) })],
      [[], async () => { throw new Error('x'); }],
      [[{ jws: 'j' }], async () => { throw new Error('x'); }],
    ]) {
      globalThis.__proofs = () => Promise.resolve(list);
      globalThis.fetch = fetch;
      await M.getGatewayToken('https://r', 'u', { force: true });
      assert.equal(live.size, 0);
    }
  } finally {
    for (const id of live) realClear(id);
    globalThis.setTimeout = realSet;
    globalThis.clearTimeout = realClear;
  }
});

test('A-14 取引なしは「契約が無い」が確かな答え：`unverified` を付けない（403 の後の交換し直しは null）', async () => {
  let fetches = 0;
  globalThis.__proofs = () => Promise.resolve([]);
  globalThis.fetch = async () => { fetches += 1; throw new Error('not reached'); };
  const M = await import('./ai-auth-client.ts?a14');
  assert.deepEqual(await M.getGatewayToken('https://r', 'u'), { ok: false, code: 'not_entitled' });
  assert.equal(await M.reexchangeAfterDenied('https://r', 'u', 'old'), null);
  assert.equal(fetches, 0);
});
