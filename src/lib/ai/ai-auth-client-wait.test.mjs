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

test('A-1 上限なし：同時の要求は 1 本の交換を共有し、固まっている間は返らない（今までどおり）', async (ctx) => {
  const log = setup(ctx);
  const M = await import('./ai-auth-client.ts?a1');
  const one = await settled(M.getGatewayToken('https://r', 'u'));
  const two = await settled(M.getGatewayToken('https://r', 'u'));
  ctx.mock.timers.tick(60_000);
  await flush();
  assert.deepEqual([log.proofs, one(), two()], [1, undefined, undefined]);
  log.release[0]([{ jws: 'j' }]);
  await flush();
  await flush();
  assert.deepEqual([one().token, two().token, log.fetches], ['tok-1', 'tok-1', 1]);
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
