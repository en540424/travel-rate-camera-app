/**
 * 節目の独立監査 4 の中-1：403 `not_entitled` の後の交換し直しが「確定した拒否でない失敗」の時に、画面が「契約が無い」と言わない。
 * 本物の HTTP の口と本物の本人認証の通信を偽の fetch で動かし、4 つの道（文章の翻訳・会話・旅程の取り込み・相談）の画面に出る文まで見る。
 *
 * 実行: node --test src/lib/ai/ai-reexchange-screen.test.mjs
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire, register } from 'node:module';
import { test } from 'node:test';

register('../proplus/ts-resolve-hook.mjs', import.meta.url);
register('./ai-auth-client-test-hook.mjs', import.meta.url);
register('./gateway-client-test-hook.mjs', import.meta.url);
// gateway-client-test-hook の偽の本人認証を本物に戻し、利用者の記号を試験ごとに替える
register(`data:text/javascript,${encodeURIComponent(`export async function resolve(s, c, n) {
  if (s === './ai-auth-client' && String(c.parentURL).endsWith('/ai-gateway-client.ts')) return { url: new URL('./ai-auth-client.ts', c.parentURL).href, shortCircuit: true };
  if (s === '@/stores/purchases-store') return { url: 'data:text/javascript,' + encodeURIComponent('export const usePurchasesStore = { getState: () => ({ customerInfo: { originalAppUserId: globalThis.__user } }) };'), shortCircuit: true };
  return n(s, c);
}`)}`);
globalThis.__DEV__ = false;

const ts = createRequire(import.meta.url)('typescript');
const C = await import('./ai-translation-core.ts');
const { getAiGateway } = await import('./ai-gateway-client.ts');
const { createConversationRunner } = await import('./ai-conversation-runner.ts');
const { describeConversationEnd } = await import('./ai-conversation-screen-core.ts');
const { readItineraryResult, judgeItineraryFailure } = await import('../proplus/itinerary-read-core.ts');
const { itineraryNoticeView } = await import('../proplus/itinerary-screen-core.ts');
const { judgeAssistFailure, ASSIST_NOTICE_KEYS } = await import('../proplus/assist-read-core.ts');
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');
const { createTranslator } = await import('../../i18n/i18n-core.ts');
const t = createTranslator(DICTIONARIES, 'ja');

const ASK = JSON.parse(readFileSync(new URL('../proplus/assist-contract-sample.json', import.meta.url), 'utf8')).pairs.find((p) => p.request.use === 'trip_question').request;
const KEY = '0f8fad5b-d9cb-469f-a165-70867728950e';

const FAIL = {
  offline: () => { throw new Error('network'); },
  budget_stop: () => ({ status: 503, body: { error: 'budget_stop' } }),
  rate_limited: () => ({ status: 429, body: { error: 'rate_limited' } }),
  unreadable: () => ({ status: 502, body: null }),
  not_entitled: () => ({ status: 403, body: { error: 'not_entitled' } }),
};
let users = 0;
/** 1 回目の交換は通る（古い取引のトークン）。中継はそのトークンを 403。2 回目からの交換は `world.mode` で失敗する */
function world(ctx, mode) {
  const w = { mode, now: 1_000_000, sessions: 0 };
  users += 1;
  globalThis.__user = `user-${users}`;
  globalThis.__proofs = () => Promise.resolve([{ jws: 'j' }]);
  ctx.mock.method(Date, 'now', () => w.now);
  globalThis.fetch = async (url, init) => {
    // 取り直した後のトークンで送り直せば「一時停止」（新しいトークンが使われた事が画面の文で分かる）
    let reply = init.headers.authorization && init.headers.authorization !== `Bearer tok-${users}-1`
      ? { status: 503, body: { error: 'budget_stop' } }
      : { status: 403, body: { error: 'not_entitled' } };
    if (String(url).endsWith('/v1/auth/session')) {
      w.sessions += 1;
      reply = w.sessions === 1 || w.mode === 'ok'
        ? { status: 200, body: { token: `tok-${users}-${w.sessions}`, expires_at: new Date(w.now + 600_000).toISOString() } }
        : FAIL[w.mode]();
    }
    return { status: reply.status, json: async () => { if (reply.body === null) throw new Error('html'); return reply.body; } };
  };
  return w;
}

// 画面の translate() をそのまま実行する（送り直しの方針は本物。待ちは 0）
const SCREEN = ts.createSourceFile('s.tsx', readFileSync(new URL('../../app/proplus/ai-translate.tsx', import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
let TRANSLATE = null;
// 画面が知らせの文を決める式（`const err = …`）
let ERR = null;
const find = (node) => { if (ts.isFunctionDeclaration(node) && node.name?.text === 'translate') TRANSLATE = node.getText(); if (ts.isVariableDeclaration(node) && node.name.getText() === 'err') ERR = node.initializer.getText(); ts.forEachChild(node, find); };
find(SCREEN);
async function pressTranslate(patch = {}) {
  let error = null;
  let result = null;
  const scope = {
    aiBlocked: false, text: 'hello', direction: 'from_ja', partner: 'en', requestPair: null, aiIdempotencyBody: (a) => a.text,
    validateTextRequest: () => [], t, Alert: { alert: () => {} }, consent: true, setError: (e) => { error = e; }, inFlightRef: { current: false },
    keyRef: { current: null }, newLocalId: () => KEY, voiceActive: false, stopSpeech: () => {}, setBusy: () => {}, setResult: (r) => { result = r; },
    conversationRef: { current: { started: 0, live: false } }, usableRef: { current: true }, hasAiConsent: async () => true, setConsent: () => {}, consentRefusedRef: { current: false }, gateway: getAiGateway(),
    setQuota: () => {}, mergeQuota: (q) => q, withoutVoice: (q) => q, keepIdempotencyKey: C.keepIdempotencyKey, shouldRetryText: C.shouldRetryText,
    shouldRecheckService: C.shouldRecheckService, refreshQuota: () => {}, textRetryDelayMs: () => 0, ...patch,
  };
  const js = ts.transpileModule(`const run = ${TRANSLATE};`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  await new Function(...Object.keys(scope), `${js}\nreturn run;`)(...Object.values(scope))();
  if (error === null) return result;
  const show = ts.transpileModule(`const err = ${ERR};`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  return new Function('error', 't', 'describeAiError', `${show}\nreturn err.message;`)(error, t, C.describeAiError);
}

async function conversationText() {
  const http = getAiGateway();
  const runner = createConversationRunner({
    gateway: { kind: 'http', getQuota: () => http.getQuota(), openConversation: (o, h) => http.openConversation(o, h) },
    enabled: true, now: () => Date.now(), randomId: () => 'seed', hasConsent: async () => true,
    checkRecognition: async (l) => ({ ok: true, locale: l, options: {} }), requestMicPermission: async () => 'granted',
    recognition: { start: async (l) => ({ ok: true, locale: l }), stop: async () => {}, abort: async () => {} },
    speech: { speak: async () => {}, stop: async () => {} },
  });
  runner.start('ja', 'en');
  for (let i = 0; i < 40; i += 1) await new Promise((r) => setImmediate(r));
  return describeConversationEnd(runner.getState(), null, t)?.message ?? null;
}

async function itineraryText() {
  const r = await getAiGateway().extractItinerary({ lines: ['1月5日', '18:30 夕食'], lang: 'ja', trip: { start: '2027-01-05', end: '2027-01-09' } }, KEY);
  const a = readItineraryResult(r, 2, { lost: false });
  return t(itineraryNoticeView(a, { remaining: null, periodEnd: null }).key);
}

async function assistText() {
  const r = await getAiGateway().askAssistant(ASK, KEY);
  return t(ASSIST_NOTICE_KEYS[judgeAssistFailure(r.code, r.counted, false).notice]);
}

const NO_CONTRACT = [t('aiTranslation.error.notEntitled'), t('proplus.itinerary.error.proPlus')];

const RESENT = ['aiTranslation.error.budgetStop', 'proplus.itinerary.error.unavailable', 'proplus.ask.blocked.unavailable'];

// [道, 押す, 交換の失敗 → [1 回目の文, 間隔の中の文]]
const ROADS = [
  ['文章の翻訳', pressTranslate, {
    // 画面は圏外を送り直す。送り直しは間隔の中でも、最初の失敗の種類（圏外）のまま
    offline: ['aiTranslation.error.offline', 'aiTranslation.error.rateLimited'],
    budget_stop: ['aiTranslation.error.budgetStop', 'aiTranslation.error.budgetStop'],
    rate_limited: ['aiTranslation.error.rateLimited', 'aiTranslation.error.rateLimited'],
  }],
  ['会話', conversationText, {
    offline: ['aiTranslation.error.offline', 'aiTranslation.error.rateLimited'],
    budget_stop: ['aiTranslation.error.budgetStop', 'aiTranslation.error.budgetStop'],
    unreadable: ['aiTranslation.error.unknown', 'aiTranslation.error.rateLimited'],
  }],
  ['旅程の取り込み', itineraryText, {
    offline: ['proplus.itinerary.error.offline', 'proplus.itinerary.error.rateLimited'],
    budget_stop: ['proplus.itinerary.error.unavailable', 'proplus.itinerary.error.unavailable'],
    rate_limited: ['proplus.itinerary.error.rateLimited', 'proplus.itinerary.error.rateLimited'],
  }],
  ['相談', assistText, {
    offline: ['proplus.itinerary.error.offline', 'proplus.itinerary.error.rateLimited'],
    budget_stop: ['proplus.ask.blocked.unavailable', 'proplus.ask.blocked.unavailable'],
    rate_limited: ['proplus.itinerary.error.rateLimited', 'proplus.itinerary.error.rateLimited'],
  }],
];

for (const [road, press, cases] of ROADS) {
  test(`${road}：交換し直しが通信などで失敗した時と、間隔の中で押し直した時は、「契約が無い」と出さない`, async (ctx) => {
    for (const [mode, [first, again]] of Object.entries(cases)) {
      const w = world(ctx, mode);
      const one = await press();
      w.now += 5_000;
      const two = await press();
      assert.deepEqual([one, two], [t(first), t(again)], `${mode}`);
      for (const text of [one, two]) assert.ok(!NO_CONTRACT.includes(text), mode);
      assert.equal(w.sessions, 2, `${mode}：間隔は使ったまま`);
      // 間隔が過ぎて通信が直れば、もう一度交換する
      w.now += 60_000;
      w.mode = 'ok';
      const later = await press();
      assert.equal(w.sessions, 3, mode);
      assert.ok(RESENT.map((key) => t(key)).includes(later), `${mode}：新しいトークンで送り直す（${later}）`);
    }
  });

  test(`${road}：確定した拒否と、その後の間隔の中は、今までどおり「契約が無い」`, async (ctx) => {
    const w = world(ctx, 'not_entitled');
    const one = await press();
    w.now += 5_000;
    const two = await press();
    for (const text of [one, two]) assert.ok(NO_CONTRACT.includes(text), text);
    assert.equal(w.sessions, 2);
    // 復元・購入の後（交換が通る）：60 秒の間隔の後の押しは、同じトークンでももう一度確かめて通る
    w.now += 60_000;
    w.mode = 'ok';
    const later = await press();
    assert.equal(w.sessions, 3);
    assert.ok(RESENT.map((key) => t(key)).includes(later), later);
  });
}

// H-X87：同意の取り消しの後は本文を送らない（トークンの待ちの後・401 や 403 の後の送り直しの前にも読み直す）
const SENDS = [
  ['translate', '/v1/text/translate', (g) => g.translateText({ text: 'hello', direction: 'from_ja', partnerLang: 'en' }, KEY)],
  ['itinerary', '/v1/itinerary/', (g) => g.extractItinerary({ lines: ['x'], lang: 'ja' }, KEY)],
  ['assistant', '/v1/assistant/ask', (g) => g.askAssistant(ASK, KEY)],
];

test('同意の取り消し：401・403 の後の送り直しの前に読み直し、本文を 2 回目は送らない（翻訳・読み取り・相談）', async (ctx) => {
  ctx.after(() => { globalThis.__revoked = undefined; });
  for (const status of [401, 403]) {
    for (const [kind, path, send] of SENDS) {
      world(ctx, 'ok');
      const relay = globalThis.fetch;
      let sends = 0;
      globalThis.__revoked = undefined;
      globalThis.fetch = (url, init) => {
        if (!String(url).includes(path)) return relay(url, init);
        sends += 1;
        globalThis.__revoked = kind;
        return Promise.resolve({ status, json: async () => ({ error: status === 401 ? 'unauthorized' : 'not_entitled' }) });
      };
      const r = await send(getAiGateway());
      assert.deepEqual([sends, r.code, r.sent], [1, 'consent_required', false], `${status} ${kind}`);
    }
  }
});

test('同意の取り消し：本人確認のトークンを待つ間に取り消されたら、本文を 1 回も送らない', async (ctx) => {
  ctx.after(() => { globalThis.__revoked = undefined; });
  for (const [kind, path, send] of SENDS) {
    world(ctx, 'ok');
    const relay = globalThis.fetch;
    let sends = 0;
    globalThis.__revoked = undefined;
    globalThis.fetch = (url, init) => {
      if (String(url).includes(path)) sends += 1;
      else globalThis.__revoked = kind;
      return relay(url, init);
    };
    const r = await send(getAiGateway());
    assert.deepEqual([sends, r.code, r.sent], [0, 'consent_required', false], kind);
  }
});

test('文章の翻訳：自動の送り直しのたびに同意を読み直し、取り消した後は送らない', async () => {
  let sends = 0;
  let consent = true;
  const gateway = { translateText: async () => { sends += 1; consent = false; return { ok: false, code: 'offline' }; } };
  const seen = [];
  await pressTranslate({ gateway, hasAiConsent: async () => consent, setConsent: (v) => seen.push(v) });
  assert.equal(sends, 1);
  assert.deepEqual(seen, [false]);
});

test('文章の翻訳：端末が送る直前に止めた時は「アプリの更新」と言わず、同意の画面へ戻す', async () => {
  const seen = [];
  const text = await pressTranslate({ gateway: answering({ ok: false, code: 'consent_required', sent: false }), setConsent: (v) => seen.push(v), setResult: () => {} });
  assert.equal(text, null);
  assert.deepEqual(seen, [false]);
});

test('画面が先に残量を照会して間隔を使った後の 1 回目の押しも、「契約が無い」と出さない（取り込み・相談）', async (ctx) => {
  for (const [press, key] of [[itineraryText, 'proplus.itinerary.error.rateLimited'], [assistText, 'proplus.itinerary.error.rateLimited']]) {
    const w = world(ctx, 'offline');
    const q = await getAiGateway().getQuota();
    assert.deepEqual(q, { ok: false, code: 'offline' });
    assert.notEqual(judgeItineraryFailure(q.code, undefined, false).notice, 'pro_plus');
    w.now += 6_000;
    assert.equal(await press(), t(key));
  }
});

test('文章の翻訳：圏外の 1 回の押しは自動の送り直しの後も圏外の文で終わり、同じ Idempotency-Key で送る', async (ctx) => {
  const w = world(ctx, 'offline');
  const keys = [];
  const relay = globalThis.fetch;
  globalThis.fetch = (url, init) => {
    if (String(url).endsWith('/v1/text/translate')) keys.push(init.headers['idempotency-key']);
    return relay(url, init);
  };
  // 送り直しの待ちの分だけ、偽の時計を進める
  const text = await pressTranslate({ textRetryDelayMs: (attempt) => { w.now += C.textRetryDelayMs(attempt); return 0; } });
  assert.equal(text, t('aiTranslation.error.offline'));
  assert.deepEqual(keys, [KEY, KEY, KEY]);
  assert.equal(w.sessions, 2);
});

// 1 回の押し。送り直しの待ちと中継の往復の分だけ偽の時計を進める
async function slowPress(w, roundTrip, patch = {}) {
  const relay = globalThis.fetch;
  globalThis.fetch = (url, init) => { w.now += roundTrip; return relay(url, init); };
  return pressTranslate({ textRetryDelayMs: (attempt) => { w.now += C.textRetryDelayMs(attempt); return 0; }, ...patch });
}

test('文章の翻訳：往復が遅く送り直しが 5 秒を越えても、1 回の押しは最初の失敗の文で終わる', async (ctx) => {
  for (const roundTrip of [1_100, 4_000, 20_000]) {
    const w = world(ctx, 'offline');
    assert.equal(await slowPress(w, roundTrip), t('aiTranslation.error.offline'), String(roundTrip));
  }
});

test('文章の翻訳：送り直しの途中で中継そのものが 429 を返したら、それを出す', async (ctx) => {
  const w = world(ctx, 'offline');
  let sends = 0;
  const relay = globalThis.fetch;
  globalThis.fetch = (url, init) => {
    if (String(url).endsWith('/v1/text/translate') && ++sends > 1) return Promise.resolve({ status: 429, json: async () => ({ error: 'rate_limited' }) });
    return relay(url, init);
  };
  assert.equal(await slowPress(w, 100), t('aiTranslation.error.rateLimited'));
  assert.equal(sends, 2);
});

/** 答えを順に返す偽の中継の口 */
const answering = (...answers) => ({ translateText: async () => answers.shift() });

test('文章の翻訳：送り直しの後が「少し待って」でない失敗（送っていない）なら、その失敗を出す', async () => {
  const gateway = answering({ ok: false, code: 'offline', sent: false }, { ok: false, code: 'budget_stop', sent: false });
  assert.equal(await pressTranslate({ gateway }), t('aiTranslation.error.budgetStop'));
});

test('文章の翻訳：版の印を立てるのは中継の断りだけ（送る前の端末の失敗では立てない）', async () => {
  for (const [sent, expected] of [[{}, 'by_send'], [{ sent: false }, false]]) {
    const consentRefusedRef = { current: false };
    await pressTranslate({ consentRefusedRef, gateway: answering({ ok: false, code: 'consent_required', ...sent }) });
    assert.equal(consentRefusedRef.current, expected);
  }
});

// H-X87：中継へ届いた後に答えを受け取れなかった時の文（相談と同じ文）
const LOST = () => t('proplus.assist.error.resultLost');

test('文章の翻訳：届いたか分からない送信の後に中継が結果を返さない（同じキーの再送）と、受け取れなかったと出し、次は新しいキー', async () => {
  const keys = [];
  const answers = [{ ok: false, code: 'offline' }, { ok: false, code: 'unknown' }];
  const gateway = { translateText: async (_req, key) => { keys.push(key); return answers.shift(); } };
  const keyRef = { current: null };
  let n = 0;
  assert.equal(await pressTranslate({ gateway, keyRef, newLocalId: () => `k${n += 1}` }), LOST());
  assert.deepEqual(keys, ['k1', 'k1']);
  assert.equal(keyRef.current.key, 'k2');
});

test('文章の翻訳：押し直しの「分からない」答えでも、前の押しで届いたか分からなければ受け取れなかったと出す', async () => {
  const keyRef = { current: null };
  await pressTranslate({ keyRef, gateway: answering({ ok: false, code: 'busy' }) });
  assert.equal(await pressTranslate({ keyRef, gateway: answering({ ok: false, code: 'unknown' }) }), LOST());
});

test('文章の翻訳：届いたと分からない失敗の無い「分からない」・送っていない失敗・圏外のままでは出さない', async () => {
  const unknown = t('aiTranslation.error.unknown');
  assert.equal(await pressTranslate({ gateway: answering({ ok: false, code: 'unknown' }) }), unknown);
  assert.equal(await pressTranslate({ gateway: answering({ ok: false, code: 'offline' }, { ok: false, code: 'unknown', sent: false }) }), unknown);
  assert.equal(await pressTranslate({ gateway: answering({ ok: false, code: 'offline', sent: false }, { ok: false, code: 'unknown' }) }), unknown);
  const offline = { ok: false, code: 'offline' };
  assert.equal(await pressTranslate({ gateway: answering(offline, offline, offline) }), t('aiTranslation.error.offline'));
});

test('文章の翻訳：成功の応答なのに訳文が無い時は、本物の口から「受け取れなかった」が画面に出る', async (ctx) => {
  world(ctx, 'ok');
  const relay = globalThis.fetch;
  for (const body of [null, {}, { quota: { text_remaining: 1, text_limit: 2 } }]) {
    globalThis.fetch = (url, init) => (String(url).endsWith('/v1/text/translate')
      ? Promise.resolve({ status: 200, json: async () => { if (body === null) throw new Error('cut'); return body; } })
      : relay(url, init));
    const seen = [];
    assert.equal(await pressTranslate({ setQuota: (f) => seen.push(f({})), mergeQuota: (_q, got) => got }), LOST());
    // 数えた後の残りが付いていれば、画面の残りを更新する
    if (body?.quota) assert.deepEqual(seen.map((q) => [q.textRemaining, q.textLimit]), [[1, 2]]);
  }
});

const CONSENTED = [
  ['translate', '/v1/text/translate', (g) => g.translateText({ text: 'hello', direction: 'from_ja', partnerLang: 'en' }, KEY)],
  ['itinerary', '/v1/itinerary/extract', (g) => g.extractItinerary({ lines: ['x'], lang: 'ja' }, KEY)],
  ['assistant', '/v1/assistant/ask', (g) => g.askAssistant(ASK, KEY)],
];
/** 飛んだ通信の道を控える。`onPath(path, n)`＝その道の n 回目を送る時 */
function spy(ctx, onPath = () => {}) {
  const w = world(ctx, 'ok');
  const relay = globalThis.fetch;
  const seen = [];
  globalThis.fetch = (url, init) => {
    const path = new URL(String(url)).pathname;
    seen.push(path);
    onPath(path, seen.filter((p) => p === path).length);
    return relay(url, init);
  };
  return { w, seen };
}

test('H-X87：同意を取り消した後は、本人確認の交換も含めて 1 回も通信しない（3 つの道）', async (ctx) => {
  ctx.after(() => { globalThis.__revoked = undefined; });
  for (const [kind, , send] of CONSENTED) {
    const { seen } = spy(ctx);
    globalThis.__revoked = kind;
    const r = await send(getAiGateway());
    assert.deepEqual([r.ok, r.code, r.sent, seen], [false, 'consent_required', false, []], kind);
  }
});

test('H-X87：403 の後の交換し直しの前にも同意を読む（本文の口の答えを待つ間の取り消し）', async (ctx) => {
  ctx.after(() => { globalThis.__revoked = undefined; });
  for (const [kind, path, send] of CONSENTED) {
    globalThis.__revoked = undefined;
    const { seen } = spy(ctx, (p) => { if (p === path) globalThis.__revoked = kind; });
    const r = await send(getAiGateway());
    assert.deepEqual([r.code, seen], ['consent_required', ['/v1/auth/session', path]], kind);
  }
});

test('文章の翻訳：200 でない答えの本文が JSON でない時は「届いたか分からない」（相談・旅程と同じ。同じ鍵で送り直せる）', async (ctx) => {
  const [, , translate] = CONSENTED[0];
  for (const status of [502, 503, 504, 524]) {
    world(ctx, 'ok');
    const relay = globalThis.fetch;
    globalThis.fetch = (url, init) => (String(url).endsWith('/v1/auth/session')
      ? relay(url, init)
      : Promise.resolve({ status, json: async () => { throw new Error('html'); } }));
    const r = await translate(getAiGateway());
    assert.deepEqual([r.ok, r.code, r.sent], [false, 'offline', undefined], String(status));
  }
});

/** 飛んだ本文と交換の数を控える。`reply(path, n)` が値を返したら、それを答えにする（`body: null` は JSON でない本文） */
function watch(ctx, reply) {
  world(ctx, 'ok');
  const relay = globalThis.fetch;
  const seen = [];
  const keys = [];
  globalThis.fetch = (url, init) => {
    const path = new URL(String(url)).pathname;
    seen.push(path);
    if (init.headers?.['idempotency-key']) keys.push(init.headers['idempotency-key']);
    const made = reply(path, seen.filter((p) => p === path).length);
    if (made === undefined) return relay(url, init);
    return Promise.resolve({ status: made.status, json: async () => { if (made.body === null) throw new Error('html'); return made.body; } });
  };
  const count = (path) => seen.filter((p) => p === path).length;
  return { sends: () => count('/v1/text/translate'), sessions: () => count('/v1/auth/session'), keys };
}

test('翻訳：JSON でない 401・403・429 は送り直さない（本文 1 回・交換 1 回）。前に届いたか分からない送信が在れば、鍵は捨てない', async (ctx) => {
  for (const status of [401, 403, 429]) {
    const w = watch(ctx, (p) => (p === '/v1/text/translate' ? { status, body: null } : undefined));
    assert.equal(await pressTranslate(), t('aiTranslation.error.unknown'), String(status));
    assert.deepEqual([w.sends(), w.sessions()], [1, 1], String(status));
    const after = watch(ctx, (p, n) => (p === '/v1/text/translate' ? { status: n === 1 ? 502 : status, body: null } : undefined));
    const keyRef = { current: null };
    let made = 0;
    await pressTranslate({ keyRef, newLocalId: () => `key-${++made}` });
    assert.deepEqual([after.sends(), keyRef.current.key], [2, 'key-1'], String(status));
  }
});

test('翻訳：JSON だが error の無い 200 以外の答えは、圏外と同じ扱い（同じ鍵）。旅程・相談とそろう', async (ctx) => {
  const w = watch(ctx, (p) => (p === '/v1/text/translate' ? { status: 502, body: { message: 'Bad Gateway' } } : undefined));
  assert.equal(await pressTranslate(), t('aiTranslation.error.offline'));
  assert.deepEqual([w.sends(), new Set(w.keys).size], [3, 1]);
});

test('同意の取り消し：交換し直しの答えを待つ間に取り消したら、本文を送り直さない', async (ctx) => {
  ctx.after(() => { globalThis.__revoked = undefined; });
  for (const [kind, path, send] of SENDS) {
    globalThis.__revoked = undefined;
    let sent = 0;
    watch(ctx, (p, n) => {
      if (p === '/v1/auth/session' && n === 2) globalThis.__revoked = kind;
      if (p.startsWith(path)) sent += 1;
      return undefined;
    });
    const r = await send(getAiGateway());
    assert.deepEqual([r.code, r.sent, sent], ['consent_required', false, 1], kind);
  }
});

test('JSON でも error の文字列が無い 401・403・429 は手前の層の断り：本文 1 回・交換 1 回（翻訳・読み取り・相談）。翻訳は鍵の扱いも JSON でない時と同じ', async (ctx) => {
  for (const status of [401, 403, 429]) {
    for (const body of [{}, { message: 'Forbidden' }, null]) {
      for (const [kind, path, send] of SENDS) {
        let sends = 0;
        const w = watch(ctx, (p) => {
          if (!p.startsWith(path)) return undefined;
          sends += 1;
          return { status, body: body ?? [] };
        });
        const r = await send(getAiGateway());
        assert.deepEqual([r.ok, sends, w.sessions()], [false, 1, 1], `${kind} ${status} ${JSON.stringify(body)}`);
        if (kind === 'translate') assert.deepEqual([r.code, r.sent], ['unknown', false]);
      }
    }
    const w = watch(ctx, (p) => (p === '/v1/text/translate' ? { status, body: { message: 'x' } } : undefined));
    assert.equal(await pressTranslate(), t('aiTranslation.error.unknown'));
    assert.deepEqual([w.sends(), w.sessions()], [1, 1]);
  }
});
