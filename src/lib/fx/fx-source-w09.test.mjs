/**
 * W-09：出所（`fx-source*`）。設計書 §4-6・§4-7・INV-09・INV-10・合格の線 3・8。
 * **本物のネットワークへ出ない**（`fetch` は偽。`globalThis.fetch` は呼ばれたら落ちる罠に差し替える）。
 * 確かめる：URL が空・https でない時は `fetch` を呼ばない／中継の応答 → `FxSnapshot` の対応づけ（§4-6 の表。`receivedAt` は端末の今・`status`・
 * `next_update_after` は入れない）／要求の形（`User-Agent` はアプリの名前と版だけ・本文なし・Cookie なし）／10秒の打ち切り（`AbortSignal`）／
 * 200 以外・ネットワークの例外・壊れた JSON・形の違いの分類／模擬の出所／直接取得（Frankfurter v2）の対応づけと URL。
 */
import { deepEqual, equal, notEqual, ok } from 'node:assert/strict';
import { test } from 'node:test';

import { CUR, NOW, RELAY_URL, SNAP, SRC, fakeFetch, jsonRes, relayBody } from './fx-w09-kit.test.mjs';

const RESP = await import('./fx-response-core.ts');
const CFG = await import('../../config/fx.ts');

// 罠：本物の fetch が呼ばれたら落とす
const realFetch = globalThis.fetch;
globalThis.fetch = () => {
  throw new Error('本物の fetch が呼ばれた（試験は本物のネットワークへ出ない）');
};
test.after(() => {
  globalThis.fetch = realFetch;
});

const ctrl = () => new AbortController().signal;
const relay = (env = {}) => SRC.createFxSource('relay', { relayUrl: RELAY_URL, now: () => NOW, ...env });

test('config：FX_RELAY_URL は空のまま・fxSourceFor は mock/relay だけ・直接取得は選ばれない（立入禁止の値を変えていない）', () => {
  equal(CFG.FX_RELAY_URL, '');
  equal(CFG.fxSourceFor(true), 'mock');
  for (const v of [false, undefined, null, 'mock', 1, 'frankfurter_direct']) equal(CFG.fxSourceFor(v), 'relay', String(v));
  equal(CFG.FX_SOURCE, 'relay', '試験の環境（__DEV__ なし）では中継');
  equal(CFG.FX_SCHEDULE.fetchTimeoutMs, 10_000);
});

test('URL が空（既定の FX_RELAY_URL）・https でない・前後に空白 → unconfigured。fetch を呼ばない（globalThis.fetch も参照しない）', async () => {
  const f = fakeFetch();
  equal((await SRC.createFxSource('relay', { fetch: f }).fetchLatest(ctrl())).error, 'unconfigured', '既定の URL は空');
  for (const relayUrl of ['', ' ', 'http://relay.example.invalid/v1/fx/latest', ' https://relay.example.invalid/', 'ftp://x', 'relay.example.invalid', undefined, null, 5]) {
    const r = await SRC.createFxSource('relay', { fetch: f, relayUrl }).fetchLatest(ctrl());
    deepEqual(r, { ok: false, error: 'unconfigured' }, String(relayUrl));
  }
  equal(f.calls.length, 0);
  // fetch を渡さない環境でも、罠の globalThis.fetch は呼ばれない（呼ばれれば上の罠が投げて、unconfigured にならない）
  deepEqual(await SRC.createFxSource('relay', {}).fetchLatest(ctrl()), { ok: false, error: 'unconfigured' });
});

test('中継の 200 → FxSnapshot（§4-6 の表）：fetchedAt＝fetched_at・receivedAt＝端末の今・provider はそのまま・via=relay・rates はそのまま・status/next_update_after を入れない', async () => {
  for (const provider of ['frankfurter', 'ecb']) {
    for (const status of ['ok', 'stale']) {
      const body = relayBody({ provider, status, fetched_at: '2026-12-02T01:02:03.000Z' });
      const f = fakeFetch(() => jsonRes(body));
      const now = new Date('2026-12-03T12:34:56.000Z');
      const r = await relay({ fetch: f, now: () => now }).fetchLatest(ctrl());
      ok(r.ok);
      const s = r.snapshot;
      equal(s.fetchedAt, '2026-12-02T01:02:03.000Z');
      equal(s.receivedAt, now.toISOString(), '端末の今（応答の値ではない）');
      notEqual(s.receivedAt, body.next_update_after);
      equal(s.provider, provider);
      equal(s.via, 'relay');
      equal(s.schema, 1);
      equal(s.base, 'USD');
      deepEqual(s.rates, body.rates);
      deepEqual(s.suspect, []);
      deepEqual(Object.keys(s).sort(), ['base', 'fetchedAt', 'provider', 'rates', 'receivedAt', 'schema', 'suspect', 'via']);
      ok(!('status' in s) && !('next_update_after' in s) && !('nextUpdateAfter' in s));
    }
  }
});

test('要求の形：GET・見出しは Accept と User-Agent（アプリの名前と版）だけ・本文なし・Cookie を送らない・利用者を識別する値なし・AbortSignal つき', async () => {
  const f = fakeFetch();
  await relay({ fetch: f, userAgent: RESP.buildUserAgent(RESP.FX_USER_AGENT_NAME, '1.2.3') }).fetchLatest(ctrl());
  equal(f.calls.length, 1);
  const { url, init } = f.calls[0];
  equal(url, RELAY_URL);
  equal(init.method, 'GET');
  deepEqual(init.headers, { Accept: 'application/json', 'User-Agent': 'TravelRateCamera/1.2.3' });
  equal(init.credentials, 'omit');
  ok(!('body' in init));
  ok(init.signal instanceof AbortSignal);
  deepEqual(Object.keys(init).sort(), ['credentials', 'headers', 'method', 'signal']);
  // UA を渡さなければ見出しに入れない
  const f2 = fakeFetch();
  await relay({ fetch: f2 }).fetchLatest(ctrl());
  deepEqual(f2.calls[0].init.headers, { Accept: 'application/json' });
  // UA の組み立て：英数字と . _ - だけ（個人を識別する文字列を紛れ込ませない）
  equal(RESP.buildUserAgent('TravelRateCamera', '1.2.3'), 'TravelRateCamera/1.2.3');
  equal(RESP.buildUserAgent('TravelRateCamera'), 'TravelRateCamera');
  equal(RESP.buildUserAgent('Travel Rate/Camera', '1.0 (user@example.com)'), 'TravelRateCamera/1.0userexample.com');
  equal(RESP.buildUserAgent('', null), 'App');
  equal(RESP.FX_USER_AGENT_NAME, 'TravelRateCamera');
});

test('HTTP の 200 以外は http（503・404・301・204・500）。ネットワークの例外は network', async () => {
  for (const status of [503, 404, 301, 204, 500, 201]) {
    const f = fakeFetch(() => new Response(status === 204 ? null : '{}', { status }));
    deepEqual(await relay({ fetch: f }).fetchLatest(ctrl()), { ok: false, error: 'http' }, String(status));
  }
  const bad = { status: 503, text: async () => '{"error":"unavailable"}' };
  deepEqual(await relay({ fetch: async () => bad }).fetchLatest(ctrl()), { ok: false, error: 'http' });
  for (const thrown of [new TypeError('Network request failed'), new Error('x'), 'string', undefined]) {
    deepEqual(await relay({ fetch: async () => { throw thrown; } }).fetchLatest(ctrl()), { ok: false, error: 'network' });
  }
});

test('壊れた JSON・形の違い（配列・null・rates なし・schema 違い・base 違い・出所が知らない値・fetched_at なし）・大きすぎる本文は invalid', async () => {
  const bodies = [
    ['not json', '{'],
    ['空', ''],
    ['配列', '[]'],
    ['null', 'null'],
    ['文字列', '"x"'],
    ['数', '1'],
    ['rates なし', JSON.stringify({ ...relayBody(), rates: undefined })],
    ['rates が配列', JSON.stringify(relayBody({ rates: [] }))],
    ['rates が null', JSON.stringify(relayBody({ rates: null }))],
    ['schema が 2', JSON.stringify(relayBody({ schema: 2 }))],
    ['schema が文字列', JSON.stringify(relayBody({ schema: '1' }))],
    ['base が EUR', JSON.stringify(relayBody({ base: 'EUR' }))],
    ['provider が知らない値', JSON.stringify(relayBody({ provider: 'xe' }))],
    ['provider なし', JSON.stringify({ ...relayBody(), provider: undefined })],
    ['fetched_at なし', JSON.stringify({ ...relayBody(), fetched_at: undefined })],
    ['fetched_at が数', JSON.stringify(relayBody({ fetched_at: 123 }))],
    ['大きすぎる', ' '.repeat(1_000_001) + JSON.stringify(relayBody())],
  ];
  for (const [label, text] of bodies) {
    const r = await relay({ fetch: fakeFetch(() => new Response(text, { status: 200 })) }).fetchLatest(ctrl());
    deepEqual(r, { ok: false, error: 'invalid' }, label);
  }
  // 本文の読み出しが投げる（途中で切れた）→ network
  const cut = { status: 200, text: async () => { throw new TypeError('terminated'); } };
  deepEqual(await relay({ fetch: async () => cut }).fetchLatest(ctrl()), { ok: false, error: 'network' });
});

test('10秒の打ち切り：既定は 10,000 ms・時計が切れたら timeout（fetch が signal を無視しても）・signal が中止される・時計を片づける', async () => {
  const timers = [];
  const cleared = [];
  const env = {
    now: () => NOW,
    relayUrl: RELAY_URL,
    setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
    clearTimeout: (id) => { cleared.push(id); },
  };
  let seenSignal;
  const hang = async (_url, init) => {
    seenSignal = init.signal;
    return new Promise(() => undefined); // signal を無視して返らない
  };
  const p = SRC.createFxSource('relay', { ...env, fetch: hang }).fetchLatest(ctrl());
  await Promise.resolve();
  equal(timers.length, 1);
  equal(timers[0].ms, 10_000, '既定は10秒');
  equal(seenSignal.aborted, false);
  timers[0].fn();
  deepEqual(await p, { ok: false, error: 'timeout' });
  equal(seenSignal.aborted, true, 'AbortSignal が中止される');
  deepEqual(cleared, [1], '時計を片づける');
  // signal を尊重する fetch（AbortError で投げる）でも timeout
  const polite = (_u, init) => new Promise((_, rej) => init.signal.addEventListener('abort', () => rej(Object.assign(new Error('Aborted'), { name: 'AbortError' }))));
  const timers2 = [];
  const p2 = SRC.createFxSource('relay', { ...env, fetch: polite, setTimeout: (fn, ms) => { timers2.push({ fn, ms }); return 9; } }).fetchLatest(ctrl());
  await Promise.resolve();
  timers2[0].fn();
  deepEqual(await p2, { ok: false, error: 'timeout' });
  // 成功しても時計を片づける・打ち切りの前に返れば timeout にならない
  const cleared3 = [];
  const r3 = await SRC.createFxSource('relay', { ...env, fetch: fakeFetch(), setTimeout: () => 7, clearTimeout: (id) => cleared3.push(id) }).fetchLatest(ctrl());
  ok(r3.ok);
  deepEqual(cleared3, [7]);
  // 本文を読んでいる途中で切れても timeout（本文の読み出しも同じ10秒）
  const timers4 = [];
  const slowBody = { status: 200, text: () => new Promise(() => undefined) };
  const p4 = SRC.createFxSource('relay', { ...env, fetch: async () => slowBody, setTimeout: (fn, ms) => { timers4.push({ fn, ms }); return 1; } }).fetchLatest(ctrl());
  await new Promise((r) => setImmediate(r));
  timers4[0].fn();
  deepEqual(await p4, { ok: false, error: 'timeout' });
  // 実際の時計でも（短い打ち切り）
  const t0 = Date.now();
  deepEqual(await relay({ fetch: hang, timeoutMs: 25 }).fetchLatest(ctrl()), { ok: false, error: 'timeout' });
  ok(Date.now() - t0 < 2000);
});

test('呼び手の signal が先に中止されたら network（打ち切りではない）。すでに中止済みでも fetch に中止の signal が渡る', async () => {
  const outer = new AbortController();
  const polite = (_u, init) => new Promise((_, rej) => init.signal.addEventListener('abort', () => rej(new Error('aborted'))));
  const p = relay({ fetch: polite }).fetchLatest(outer.signal);
  await Promise.resolve();
  outer.abort();
  deepEqual(await p, { ok: false, error: 'network' });
  outer.abort();
  let seen;
  await relay({ fetch: async (_u, init) => { seen = init.signal.aborted; throw new Error('x'); } }).fetchLatest(outer.signal);
  equal(seen, true);
});

test('模擬の出所：通信しない・決まった値・日付は渡した今から作る（固定でない）・全通貨が検査を通る・allowMock なしでは通らない', async () => {
  const f = fakeFetch();
  const src = SRC.createFxSource('mock', { fetch: f, now: () => NOW });
  equal(src.id, 'mock');
  const r = await src.fetchLatest(ctrl());
  equal(f.calls.length, 0, '通信しない');
  ok(r.ok);
  equal(r.snapshot.provider, 'mock');
  equal(r.snapshot.via, 'mock');
  equal(r.snapshot.fetchedAt, NOW.toISOString());
  equal(r.snapshot.rates.USD.rate, 1);
  equal(r.snapshot.rates.JPY.rate, 150);
  equal(r.snapshot.rates.USD.date, '2026-12-03');
  for (const code of CUR.CURRENCY_CODES) ok(r.snapshot.rates[code], code);
  deepEqual((await SRC.createFxSource('mock', { now: () => NOW }).fetchLatest(ctrl())).snapshot, r.snapshot, '同じ今なら同じ値');
  const later = new Date('2027-03-01T00:00:00.000Z');
  equal((await SRC.createFxSource('mock', { now: () => later }).fetchLatest(ctrl())).snapshot.rates.JPY.date, '2027-03-01');
  // 検査：allowMock なしで通らない・ありで全33通貨が通る
  const opts = { now: NOW, isKnownCurrency: CUR.isCurrencyCode };
  deepEqual(SNAP.validateSnapshot(r.snapshot, opts), { ok: false, error: 'invalid' });
  const v = SNAP.validateSnapshot(r.snapshot, { ...opts, allowMock: true });
  ok(v.ok);
  deepEqual(v.dropped, []);
  equal(Object.keys(v.snapshot.rates).length, CUR.CURRENCY_CODES.length);
});

test('直接取得（Frankfurter v2）：URL は ?base=USD&quotes=…（USD を除く・重ねない）・[{date,base,quote,rate}] → provider=frankfurter・via=direct・fetchedAt は端末の今', async () => {
  const quotes = CUR.CURRENCY_CODES.filter((c) => c !== 'USD');
  const items = quotes.map((quote) => ({ date: '2026-12-02', base: 'USD', quote, rate: quote === 'JPY' ? 150.5 : 2 }));
  const f = fakeFetch(() => jsonRes(items));
  const src = SRC.createFxSource('frankfurter_direct', { fetch: f, now: () => NOW, quotes: [...quotes, 'JPY', 'USD'], userAgent: 'TravelRateCamera/1.0.0' });
  equal(src.id, 'frankfurter_direct');
  const r = await src.fetchLatest(ctrl());
  ok(r.ok);
  equal(f.calls[0].url, `https://api.frankfurter.dev/v2/rates?base=USD&quotes=${quotes.join(',')}`);
  deepEqual(f.calls[0].init.headers, { Accept: 'application/json', 'User-Agent': 'TravelRateCamera/1.0.0' });
  equal(r.snapshot.provider, 'frankfurter');
  equal(r.snapshot.via, 'direct');
  equal(r.snapshot.fetchedAt, NOW.toISOString());
  equal(r.snapshot.receivedAt, NOW.toISOString());
  deepEqual(r.snapshot.rates.JPY, { rate: 150.5, date: '2026-12-02' });
  equal(r.snapshot.rates.USD, undefined, 'USD は検査が補う');
  // quotes が空なら通信しない
  const f2 = fakeFetch();
  deepEqual(await SRC.createFxSource('frankfurter_direct', { fetch: f2, now: () => NOW }).fetchLatest(ctrl()), { ok: false, error: 'unconfigured' });
  deepEqual(await SRC.createFxSource('frankfurter_direct', { fetch: f2, quotes: ['usd', 'JPY1', ''] }).fetchLatest(ctrl()), { ok: false, error: 'unconfigured' });
  equal(f2.calls.length, 0);
  // 形の違い・使える行が無い
  for (const body of [{}, [], [{ base: 'EUR', quote: 'JPY', rate: 1, date: '2026-12-02' }], [{ base: 'USD', quote: 'JPY' }], 'x', null]) {
    deepEqual(await SRC.createFxSource('frankfurter_direct', { fetch: fakeFetch(() => jsonRes(body)), quotes: ['JPY'] }).fetchLatest(ctrl()), { ok: false, error: 'invalid' });
  }
  deepEqual(await SRC.createFxSource('frankfurter_direct', { fetch: fakeFetch(() => jsonRes({}, 503)), quotes: ['JPY'] }).fetchLatest(ctrl()), { ok: false, error: 'http' });
  // __proto__ などの名前の行で入れ物のプロトタイプを書き換えない
  const evil = SRC.createFxSource('frankfurter_direct', {
    fetch: fakeFetch(() => new Response('[{"base":"USD","quote":"__proto__","rate":1,"date":"2026-12-02"},{"base":"USD","quote":"JPY","rate":150,"date":"2026-12-02"}]', { status: 200 })),
    quotes: ['JPY'],
    now: () => NOW,
  });
  const er = await evil.fetchLatest(ctrl());
  ok(er.ok);
  equal(Object.getPrototypeOf(er.snapshot.rates), Object.prototype);
  deepEqual(Object.keys(er.snapshot.rates), ['JPY']);
});

test('createFxSource：知らない種類は中継（開発かどうか分からない時に模擬へ倒さない）。fetch は引数で受け取る（既定の globalThis.fetch は URL があっても罠なら network に落ちる）', async () => {
  equal(SRC.createFxSource('relay').id, 'relay');
  equal(SRC.createFxSource('whatever').id, 'relay');
  equal(SRC.createFxSource('mock').id, 'mock');
  equal(SRC.createFxSource('frankfurter_direct').id, 'frankfurter_direct');
  // 既定の fetch（globalThis.fetch）が投げる → network（罠が投げただけで、本物のネットワークへは出ない）
  deepEqual(await relay({}).fetchLatest(ctrl()), { ok: false, error: 'network' });
});
