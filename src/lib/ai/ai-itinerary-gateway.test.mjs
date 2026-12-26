/**
 * PP-09-A：旅程の取り込みの中継の口（本物の HTTP の口を偽の fetch で）・模擬・同意の記録・中継との契約。本物の中継・事業者へは通信しない。
 *
 * 下の RELAY_* は中継（tabirate-ai-gateway `792fa61`）の src/api/gateway.mjs・errors.mjs・itinerary.mjs・languages.mjs・ledger/config.mjs の写し。
 * 中継を変える時は両方を直す。
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';

register('../proplus/ts-resolve-hook.mjs', import.meta.url);
register('./gateway-client-test-hook.mjs', import.meta.url);
const FS_STUB = `const f = () => (globalThis.__fs ??= { files: new Map(), fail: false });
const guard = () => { if (f().fail) throw new Error('io'); };
export const documentDirectory = 'file:///doc/';
export async function getInfoAsync(p) { guard(); return { exists: f().files.has(p) }; }
export async function makeDirectoryAsync(p) { guard(); f().files.set(p, null); }
export async function writeAsStringAsync(p, s) { guard(); f().files.set(p, s); }
export async function readAsStringAsync(p) { guard(); return f().files.get(p); }
export async function deleteAsync(p, o) { guard(); if (!f().files.has(p) && !o?.idempotent) throw new Error('missing'); f().files.delete(p); }`;
register(`data:text/javascript,${encodeURIComponent(`export async function resolve(s, c, n) {
  return s === 'expo-file-system/legacy' ? { url: ${JSON.stringify(`data:text/javascript,${encodeURIComponent(FS_STUB)}`)}, shortCircuit: true } : n(s, c);
}`)}`);
globalThis.__DEV__ = false;

const C = await import('./ai-translation-core.ts');
const { getAiGateway } = await import('./ai-gateway-client.ts');
const { createMockGateway } = await import('./ai-gateway-mock.ts');
const Consent = await import('./ai-itinerary-consent.ts');
const { parseItineraryResponse, ITINERARY_LIMITS } = await import('../proplus/itinerary-draft-core.ts');
const { APP_LANGUAGES } = await import('../../i18n/i18n-core.ts');

// ─── 中継の写し ────────────────────────────────────────────────────────────
const RELAY_ROUTE = { method: 'POST', path: '/v1/itinerary/extract' };
const RELAY_HEADERS = ['idempotency-key', 'x-ai-itinerary-consent-version'];
const RELAY_IDEMPOTENCY_KEY = /^[A-Za-z0-9-]{8,64}$/;
const RELAY_CONSENT_VERSION = /^[1-9][0-9]{0,3}$/;
const RELAY_LANGUAGES = ['ja', 'en', 'ko', 'zh-Hans', 'zh-Hant', 'th', 'es', 'fr', 'de', 'pt', 'id', 'vi', 'it'];
const RELAY_LIMITS = { chars: 2000, bytes: 6000, lines: 120, items: 20 };
const RELAY_APP_ERROR_CODES = [
  'not_entitled', 'quota_exceeded', 'busy', 'budget_stop', 'provider_error', 'pending_link', 'resume_rejected',
  'rate_limited', 'input_too_long', 'offline', 'unconfigured', 'consent_required',
  'unsupported_language', 'translation_rejected', 'region_unavailable', 'no_items', 'already_processed',
  'out_of_scope', 'need_more',
];
const RELAY_ITEM = {
  kind: 'meal', title: '夕食', year: 0, month: 1, day: 5, day_number: 0, date_line: 1, start: '18:30', end: '',
  zone_text: '', zone_line: 0, zone: '', place: '食堂', memo_from: 0, memo_to: 0, from: 1, to: 1,
};
const RELAY_OK = { items: [RELAY_ITEM], more: false, last_line: 2, quota: { text_remaining: 498 } };

const KEY = '0f8fad5b-d9cb-469f-a165-70867728950e';
const REQ = { lines: ['1月5日', '18:30 夕食'], lang: 'ja', trip: { start: '2027-01-05', end: '2027-01-09' } };

let calls = [];
function fakeFetch(reply) {
  calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), init });
    if (reply.throw) throw new Error('network');
    return { status: reply.status, json: reply.json ?? (async () => reply.body) };
  };
}
/** setTimeout に渡った時間を記録する */
async function timeouts(fn) {
  const real = globalThis.setTimeout;
  const seen = [];
  globalThis.setTimeout = (cb, ms, ...rest) => { seen.push(ms); return real(cb, ms, ...rest); };
  try { await fn(); } finally { globalThis.setTimeout = real; }
  return seen;
}

test('契約：道・見出し・本文の形（旅行の日付のほかは送らない）', async () => {
  const gw = getAiGateway();
  fakeFetch({ status: 200, body: RELAY_OK });
  await gw.extractItinerary({ ...REQ, tripName: '秘密', trip: { ...REQ.trip, budget: 1 } }, KEY);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, `https://relay.test${RELAY_ROUTE.path}`);
  assert.equal(calls[0].init.method, RELAY_ROUTE.method);
  const h = calls[0].init.headers;
  for (const name of RELAY_HEADERS) assert.ok(name in h, name);
  assert.equal(h['idempotency-key'], KEY);
  assert.match(KEY, RELAY_IDEMPOTENCY_KEY);
  // 値 7 は差し替えの取り込みの版。翻訳の版（差し替えは 1）ではない
  assert.equal(h['x-ai-itinerary-consent-version'], '7');
  assert.ok(!('x-ai-consent-version' in h));
  assert.equal(h['x-app-user-id'], 'user-test');
  assert.equal(h.authorization, 'Bearer tok-test');
  assert.deepEqual(JSON.parse(calls[0].init.body), REQ);
  fakeFetch({ status: 200, body: RELAY_OK });
  await gw.extractItinerary({ lines: ['a'], lang: 'en' }, KEY);
  assert.deepEqual(JSON.parse(calls[0].init.body), { lines: ['a'], lang: 'en' });
});

test('契約：同意の版の実物・言語の一覧・上限・語彙', () => {
  assert.equal(Consent.AI_ITINERARY_CONSENT_VERSION, 1);
  assert.match(String(Consent.AI_ITINERARY_CONSENT_VERSION), RELAY_CONSENT_VERSION);
  assert.match(readFileSync(new URL('./ai-consent.ts', import.meta.url), 'utf8'), /export const AI_CONSENT_VERSION = 2;/);
  for (const lang of APP_LANGUAGES) assert.ok(RELAY_LANGUAGES.includes(lang), lang);
  assert.deepEqual([ITINERARY_LIMITS.maxChars, ITINERARY_LIMITS.maxBytes, ITINERARY_LIMITS.maxLines, ITINERARY_LIMITS.maxItems], Object.values(RELAY_LIMITS));
  for (const code of RELAY_APP_ERROR_CODES) assert.equal(C.normalizeErrorCode(code), code, code);
  // 中継の試験はこのリテラルから語を拾う（中にコメントを置かない）
  const core = readFileSync(new URL('./ai-translation-core.ts', import.meta.url), 'utf8');
  const literal = /const KNOWN_CODES = new Set<AiErrorCode>\(\[([\s\S]*?)\]\);/.exec(core)[1];
  assert.ok(!literal.includes('//') && !literal.includes('/*'));
  assert.deepEqual([...literal.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]).sort(), [...RELAY_APP_ERROR_CODES].sort());
});

test('成功：本文は検査せずに返し、残りを読む。下書きの core の検査を通る', async () => {
  fakeFetch({ status: 200, body: RELAY_OK });
  const r = await getAiGateway().extractItinerary(REQ, KEY);
  assert.ok(r.ok);
  assert.deepEqual(r.body, RELAY_OK);
  assert.equal(r.quota.textRemaining, 498);
  const parsed = parseItineraryResponse(r.body, 2);
  assert.ok(parsed.ok);
  assert.equal(parsed.items[0].dateLine, 1);
  for (const body of [null, [], 'x', { items: 1 }]) {
    fakeFetch({ status: 200, body });
    const odd = await getAiGateway().extractItinerary(REQ, KEY);
    assert.ok(odd.ok, JSON.stringify(body));
    assert.deepEqual(odd.body, body);
  }
});

test('失敗：語彙と counted を通す。counted は真偽の時だけ', async () => {
  const gw = getAiGateway();
  for (const code of ['no_items', 'quota_exceeded', 'consent_required', 'provider_error', 'translation_rejected', 'region_unavailable']) {
    fakeFetch({ status: 422, body: { error: code, detail: code } });
    assert.deepEqual(await gw.extractItinerary(REQ, KEY), { ok: false, code, quota: {} });
    assert.equal(calls.length, 1, `${code}：自動で送り直さない`);
  }
  for (const counted of [true, false]) {
    fakeFetch({ status: 409, body: { error: 'already_processed', detail: 'already_processed', counted } });
    const r = await gw.extractItinerary(REQ, KEY);
    assert.deepEqual([r.code, r.counted], ['already_processed', counted]);
  }
  fakeFetch({ status: 409, body: { error: 'already_processed', counted: 'yes' } });
  assert.ok(!('counted' in (await gw.extractItinerary(REQ, KEY))));
});

test('届いたか分からない時は offline：通信の失敗・応答の本文を読めない。翻訳の扱いは変えない', async () => {
  const gw = getAiGateway();
  const broken = async () => { throw new Error('aborted'); };
  fakeFetch({ throw: true });
  // 完全一致：送った後に切れた物へ `sent: false` を付けない（「減っていない」と言い、新しいキーで送ってしまう）
  assert.deepEqual(await gw.extractItinerary(REQ, KEY), { ok: false, code: 'offline' });
  assert.equal(calls.length, 1);
  assert.deepEqual(await gw.translateText({ text: 'a', direction: 'from_ja', partnerLang: 'en' }, KEY), { ok: false, code: 'offline' });
  fakeFetch({ status: 200, json: broken });
  assert.equal((await gw.extractItinerary(REQ, KEY)).code, 'offline');
  // 200 でなくても同じ：中継の答えは必ず JSON。手前の層の画面や受信の途中の切断は、数えた後にも起きる
  for (const status of [500, 502, 504]) {
    fakeFetch({ status, json: broken });
    assert.equal((await gw.extractItinerary(REQ, KEY)).code, 'offline', String(status));
  }
  fakeFetch({ status: 200, json: broken });
  assert.equal((await gw.translateText({ text: 'a', direction: 'from_ja', partnerLang: 'en' }, KEY)).code, 'unknown');
});

test('中継の形でない断り（error の文字列が無い）は offline：手前の層の答えは、数えたかが分からない', async () => {
  const gw = getAiGateway();
  for (const body of [null, [], 'x', {}, { message: 'Bad Gateway' }, { error: { code: 502 } }]) {
    fakeFetch({ status: 502, body });
    assert.deepEqual(await gw.extractItinerary(REQ, KEY), { ok: false, code: 'offline' }, JSON.stringify(body));
  }
  // 中継の形なら、知らない語は unknown のまま
  fakeFetch({ status: 500, body: { error: 'something_new' } });
  assert.equal((await gw.extractItinerary(REQ, KEY)).code, 'unknown');
  fakeFetch({ status: 502, body: {} });
  assert.equal((await gw.translateText({ text: 'a', direction: 'from_ja', partnerLang: 'en' }, KEY)).code, 'offline', '翻訳もそろえる');
});

test('トークンを取れない時は、その語を返して中継へ送らない', async () => {
  fakeFetch({ status: 200, body: RELAY_OK });
  try {
    for (const code of ['pending_link', 'not_entitled', 'rate_limited', 'offline', 'unconfigured']) {
      globalThis.__token = { ok: false, code };
      assert.deepEqual(await getAiGateway().extractItinerary(REQ, KEY), { ok: false, code, sent: false });
    }
  } finally {
    delete globalThis.__token;
  }
  assert.equal(calls.length, 0);
});

test('時間切れ：取り込みだけ 35 秒。翻訳と quota は 20 秒のまま', async () => {
  const gw = getAiGateway();
  fakeFetch({ status: 200, body: RELAY_OK });
  assert.deepEqual(await timeouts(() => gw.extractItinerary(REQ, KEY)), [35_000]);
  fakeFetch({ status: 200, body: { translation: 'x', quota: {} } });
  assert.deepEqual(await timeouts(() => gw.translateText({ text: 'a', direction: 'from_ja', partnerLang: 'en' }, KEY)), [20_000]);
  fakeFetch({ status: 200, body: { quota: {} } });
  assert.deepEqual(await timeouts(() => gw.getQuota()), [20_000]);
  // 401 の後の送り直しにも同じ時間切れを使う
  let n = 0;
  globalThis.fetch = async () => (n++ === 0 ? { status: 401, json: async () => ({ error: 'not_entitled' }) } : { status: 200, json: async () => RELAY_OK });
  assert.deepEqual(await timeouts(() => gw.extractItinerary(REQ, KEY)), [35_000, 35_000]);
});

test('403 の後にトークンを交換して送り直す時も、35 秒・同じキー・同じ同意の見出し', async () => {
  const seen = [];
  globalThis.__reexchange = { token: 'tok-fresh' };
  globalThis.fetch = async (url, init) => {
    seen.push(init.headers);
    return seen.length === 1 ? { status: 403, json: async () => ({ error: 'not_entitled' }) } : { status: 200, json: async () => RELAY_OK };
  };
  try {
    assert.deepEqual(await timeouts(() => getAiGateway().extractItinerary(REQ, KEY)), [35_000, 35_000]);
  } finally {
    delete globalThis.__reexchange;
  }
  assert.equal(seen.length, 2);
  assert.equal(seen[1].authorization, 'Bearer tok-fresh');
  assert.equal(seen[1]['idempotency-key'], KEY);
  assert.equal(seen[1]['x-ai-itinerary-consent-version'], '7');
});

test('翻訳の入口：取り込みの 2 語は今までどおり unknown', async () => {
  const gw = getAiGateway();
  for (const code of ['no_items', 'already_processed']) {
    assert.equal(C.toTranslationErrorCode(code), 'unknown');
    fakeFetch({ status: 409, body: { error: code } });
    assert.equal((await gw.translateText({ text: 'a', direction: 'from_ja', partnerLang: 'en' }, KEY)).code, 'unknown');
    const s = C.voiceReducer({ ...C.VOICE_IDLE, phase: 'active' }, { type: 'server', msg: { type: 'error', code } });
    assert.equal(s.error, 'unknown');
    const mock = createMockGateway({ failNext: () => code });
    assert.equal((await mock.translateText({ text: 'a', direction: 'from_ja', partnerLang: 'en' }, KEY)).code, 'unknown');
  }
  assert.equal(C.toTranslationErrorCode('busy'), 'busy');
});

test('quota：services.itinerary と region.itinerary。欄が無い・形が違えば欄を作らない（使えないと読む側）', async () => {
  const gw = getAiGateway();
  // 中継の応答の形
  fakeFetch({ status: 200, body: {
    quota: { text_remaining: 3 },
    services: { text: { available: true, reason: null }, voice: { available: false, reason: 'x' }, itinerary: { available: true, reason: null } },
    region: { text: 'available', voice: 'available', itinerary: 'unavailable' },
  } });
  const q = await gw.getQuota();
  assert.equal(q.services.itinerary, true);
  assert.equal(q.region.itinerary, 'unavailable');
  for (const [services, region] of [[undefined, undefined], [{}, {}], [{ itinerary: true }, { itinerary: 'yes' }], [{ itinerary: { available: 1 } }, null]]) {
    fakeFetch({ status: 200, body: { quota: {}, services, region } });
    const old = await gw.getQuota();
    assert.ok(!('itinerary' in old.services));
    assert.ok(!('itinerary' in old.region));
  }
});

test('模擬：2 回分を数える・同じキーは already_processed・足りなければ quota_exceeded・予定が無ければ数えない', async () => {
  const gw = createMockGateway({ textLimit: 3 });
  const req = { lines: ['1月5日', '9:00 王宮', 'メモ'], lang: 'ja' };
  const none = await gw.extractItinerary({ lines: ['メモだけ'], lang: 'ja' }, 'key-none');
  assert.deepEqual([none.code, gw.state.textUsed], ['no_items', 0]);
  const r = await gw.extractItinerary(req, 'key-one');
  assert.ok(r.ok);
  assert.equal(gw.state.textUsed, 2);
  assert.equal(r.quota.textRemaining, 1);
  const parsed = parseItineraryResponse(r.body, 3);
  assert.ok(parsed.ok);
  assert.deepEqual([parsed.items[0].start, parsed.items[0].from, parsed.textRemaining], ['09:00', 2, 1]);
  const again = await gw.extractItinerary(req, 'key-one');
  assert.deepEqual([again.code, again.counted, gw.state.textUsed], ['already_processed', true, 2]);
  const short = await gw.extractItinerary(req, 'key-two');
  assert.deepEqual([short.code, gw.state.textUsed], ['quota_exceeded', 2]);
  const many = createMockGateway();
  const big = await many.extractItinerary({ lines: Array.from({ length: 25 }, () => '9:00 x'), lang: 'ja' }, 'key-big');
  assert.deepEqual([big.body.items.length, big.body.more, big.body.last_line], [20, true, 20]);
  const q = await gw.getQuota();
  assert.deepEqual([q.services.itinerary, q.region.itinerary], [true, 'available']);
});

test('同意の記録：翻訳と別のファイル・版が違えば無効・消せる', async () => {
  const fs = (globalThis.__fs = { files: new Map(), fail: false });
  const file = 'file:///doc/proplus/ai-itinerary-consent-v1.json';
  assert.equal(await Consent.hasAiItineraryConsent(), false);
  assert.equal(await Consent.deleteAiItineraryConsent(), true, '無くても成功');
  assert.equal(await Consent.saveAiItineraryConsent(), true);
  assert.ok(fs.files.has(file));
  assert.equal(await Consent.hasAiItineraryConsent(), true);
  assert.equal(await Consent.deleteAiItineraryConsent(), true);
  assert.equal(await Consent.hasAiItineraryConsent(), false);
  // 今の版と一致する記録だけ（古い版・先の版・版なしは無効）
  for (const record of [{ version: 0 }, { version: 2 }, {}]) {
    fs.files.set(file, JSON.stringify(record));
    assert.equal(await Consent.hasAiItineraryConsent(), false, JSON.stringify(record));
  }
  fs.fail = true;
  assert.equal(await Consent.saveAiItineraryConsent(), false);
  assert.equal(await Consent.deleteAiItineraryConsent(), false);
  assert.equal(await Consent.hasAiItineraryConsent(), false);
});

test('403 の後の交換し直しで証拠が確かめられなければ、中継の not_entitled を出さない（契約が無いと言わない）', async () => {
  fakeFetch({ status: 403, body: { error: 'not_entitled' } });
  globalThis.__reexchange = { ok: false, code: 'unknown' };
  try {
    const gw = getAiGateway();
    const want = { ok: false, code: 'unknown', sent: false };
    assert.deepEqual(await gw.translateText({ text: 'a', direction: 'from_ja', partnerLang: 'en' }, KEY), want);
    assert.deepEqual(await gw.extractItinerary(REQ, KEY), want);
    assert.equal(calls.length, 2, '送り直さない');
  } finally {
    delete globalThis.__reexchange;
  }
});

test('文章の翻訳の要求は、翻訳の同意の版を見出し `x-ai-consent-version` で送る（旅程・相談の版と取り違えない）', async () => {
  fakeFetch({ status: 200, body: { text: 'x', quota: {} } });
  await getAiGateway().translateText({ text: 'こんにちは', direction: 'from_ja', partnerLang: 'en' }, KEY);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://relay.test/v1/text/translate');
  assert.equal(calls[0].init.headers['x-ai-consent-version'], '1');
  assert.equal(calls[0].init.headers['idempotency-key'], KEY);
});
