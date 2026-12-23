/** PP-09-A：中継の URL が無い Build（本番の現状）の口。成功を返さず、通信しない。URL の有無は読み込みの時に決まるので、試験のファイルを分ける */
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

register('../proplus/ts-resolve-hook.mjs', import.meta.url);
register('./gateway-client-test-hook.mjs', import.meta.url);
globalThis.__DEV__ = false;
globalThis.__noRelay = true;

const { getAiGateway } = await import('./ai-gateway-client.ts');

test('未設定の口：取り込みは unconfigured で、通信しない', async () => {
  let fetched = 0;
  globalThis.fetch = async () => { fetched += 1; throw new Error('network'); };
  const gw = getAiGateway();
  assert.equal(gw.kind, 'unconfigured');
  assert.deepEqual(await gw.extractItinerary({ lines: ['a'], lang: 'ja' }, 'key-00000001'), { ok: false, code: 'unconfigured' });
  assert.equal(fetched, 0);
});
