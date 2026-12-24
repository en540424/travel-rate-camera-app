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
  assert.deepEqual([one(), two(), log.fetches], [{ ok: false, code: 'unknown' }, { ok: false, code: 'unknown' }, 0]);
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
