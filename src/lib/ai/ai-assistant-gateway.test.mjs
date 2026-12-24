/**
 * PP-09：相談の中継の口（本物の HTTP の口を偽の fetch で）・模擬・同意の記録・中継との契約。本物の中継・事業者へは通信しない。
 *
 * 下の RELAY_* は中継（tabirate-ai-gateway の相談の入口）の src/api/gateway.mjs・errors.mjs・assistant.mjs の写し。中継を変える時は両方を直す。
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
const { createMockGateway, MOCK_ASSISTANT_UNITS } = await import('./ai-gateway-mock.ts');
const Consent = await import('./ai-assistant-consent.ts');
const K = await import('../proplus/assist-contract-core.ts');
const { readAssistAnswer } = await import('../proplus/assist-answer-core.ts');
const { buildAssistContext } = await import('../proplus/assist-context-core.ts');
const V2 = await import('../proplus/proplus-v2-core.ts');
const { createTranslator } = await import('../../i18n/i18n-core.ts');
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');

const sample = JSON.parse(readFileSync(new URL('../proplus/assist-contract-sample.json', import.meta.url), 'utf8'));

// ─── 中継の写し ────────────────────────────────────────────────────────────
const RELAY_ROUTE = { method: 'POST', path: '/v1/assistant/ask' };
const RELAY_HEADERS = ['idempotency-key', 'x-ai-assistant-consent-version'];

const KEY = '0f8fad5b-d9cb-469f-a165-70867728950e';
const REQ = sample.pairs.find((p) => p.request.use === 'trip_question').request;
const OK = { answer: 'a', refs: [], proposals: [], discarded: 0, quota: { text_remaining: 41 } };

let calls = [];
function fakeFetch(reply) {
  calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), init });
    if (reply.throw) throw new Error('network');
    return { status: reply.status, json: reply.json ?? (async () => reply.body) };
  };
}
async function timeouts(fn) {
  const real = globalThis.setTimeout;
  const seen = [];
  globalThis.setTimeout = (cb, ms, ...rest) => { seen.push(ms); return real(cb, ms, ...rest); };
  try { await fn(); } finally { globalThis.setTimeout = real; }
  return seen;
}

test('契約：道・見出し。見本の 7 組の本文は 1 バイトも変わらない', async () => {
  const gw = getAiGateway();
  assert.equal(sample.pairs.length, 7);
  for (const { request } of sample.pairs) {
    fakeFetch({ status: 200, body: OK });
    await gw.askAssistant(request, KEY);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, `https://relay.test${RELAY_ROUTE.path}`);
    assert.equal(calls[0].init.method, RELAY_ROUTE.method);
    assert.equal(calls[0].init.body, JSON.stringify(request), request.use);
  }
  const h = calls[0].init.headers;
  for (const name of RELAY_HEADERS) assert.ok(name in h, name);
  assert.equal(h['idempotency-key'], KEY);
  // 値 9 は差し替えの相談の版。翻訳・取り込みの版ではない
  assert.equal(h['x-ai-assistant-consent-version'], '9');
  assert.ok(!('x-ai-consent-version' in h) && !('x-ai-itinerary-consent-version' in h));
  assert.equal(h['x-app-user-id'], 'user-test');
  assert.equal(h.authorization, 'Bearer tok-test');
});

test('契約：余分な欄は、どの深さでも送らない', async () => {
  const full = {
    ...REQ,
    trip: { ...REQ.trip, regions: ['r'] },
    events: [{ n: 1, title: 't', kind: 'meal', start: '2026-12-29', end: '', all_day: true, tz: 'UTC', place: '' }],
    items: [{ n: 2, list: 'packing', title: 'i', category: '', checked: false }],
    places: [{ n: 3, name: 'p' }],
    records: [{ n: 4, memo: 'm' }],
  };
  const extra = (o) => ({ ...o, id: 'secret', updatedAt: 'secret' });
  const dirty = {
    ...extra(full), trip: extra(full.trip), note: extra(full.note),
    events: full.events.map(extra), items: full.items.map(extra), places: full.places.map(extra), records: full.records.map(extra),
  };
  fakeFetch({ status: 200, body: OK });
  await getAiGateway().askAssistant(dirty, KEY);
  assert.equal(calls[0].init.body, JSON.stringify(full));
  assert.ok(!calls[0].init.body.includes('secret'));
});

test('契約：同意の版の実物・語彙', () => {
  assert.equal(Consent.AI_ASSISTANT_CONSENT_VERSION, 1);
  for (const code of ['out_of_scope', 'need_more']) assert.equal(C.normalizeErrorCode(code), code);
});

test('成功：本文は検査せずに返し、残りを読む', async () => {
  fakeFetch({ status: 200, body: OK });
  const r = await getAiGateway().askAssistant(REQ, KEY);
  assert.ok(r.ok);
  assert.deepEqual(r.body, OK);
  assert.equal(r.quota.textRemaining, 41);
  for (const body of [null, [], 'x', { answer: 1 }]) {
    fakeFetch({ status: 200, body });
    const odd = await getAiGateway().askAssistant(REQ, KEY);
    assert.ok(odd.ok, JSON.stringify(body));
    assert.deepEqual(odd.body, body);
  }
});

test('失敗：語彙と counted を通す。自動で送り直さない', async () => {
  const gw = getAiGateway();
  for (const code of ['out_of_scope', 'need_more', 'quota_exceeded', 'consent_required', 'provider_error', 'translation_rejected', 'region_unavailable', 'budget_stop']) {
    fakeFetch({ status: 422, body: { error: code, detail: code } });
    assert.deepEqual(await gw.askAssistant(REQ, KEY), { ok: false, code, quota: {} });
    assert.equal(calls.length, 1, `${code}：自動で送り直さない`);
  }
  for (const counted of [true, false]) {
    fakeFetch({ status: 409, body: { error: 'already_processed', counted } });
    const r = await gw.askAssistant(REQ, KEY);
    assert.deepEqual([r.code, r.counted], ['already_processed', counted]);
  }
  for (const code of ['out_of_scope', 'need_more']) {
    fakeFetch({ status: 422, body: { error: code, counted: false } });
    const r = await gw.askAssistant(REQ, KEY);
    assert.deepEqual([r.code, r.counted], [code, false]);
  }
  fakeFetch({ status: 409, body: { error: 'already_processed', counted: 'yes' } });
  assert.ok(!('counted' in (await gw.askAssistant(REQ, KEY))));
  fakeFetch({ status: 500, body: { error: 'something_new' } });
  assert.equal((await gw.askAssistant(REQ, KEY)).code, 'unknown');
});

test('届いたか分からない時は offline：通信の失敗・本文を読めない・error の無い断り', async () => {
  const gw = getAiGateway();
  const broken = async () => { throw new Error('aborted'); };
  fakeFetch({ throw: true });
  // 完全一致：`sent: false` を付けない
  assert.deepEqual(await gw.askAssistant(REQ, KEY), { ok: false, code: 'offline' });
  assert.equal(calls.length, 1);
  for (const status of [200, 422, 502]) {
    fakeFetch({ status, json: broken });
    assert.equal((await gw.askAssistant(REQ, KEY)).code, 'offline', String(status));
  }
  for (const body of [null, [], 'x', {}, { error: { code: 502 } }]) {
    fakeFetch({ status: 502, body });
    assert.deepEqual(await gw.askAssistant(REQ, KEY), { ok: false, code: 'offline' }, JSON.stringify(body));
  }
});

test('トークンを取れない時は、その語を返して中継へ送らない', async () => {
  fakeFetch({ status: 200, body: OK });
  try {
    for (const code of ['pending_link', 'not_entitled', 'rate_limited', 'offline', 'unconfigured']) {
      globalThis.__token = { ok: false, code };
      assert.deepEqual(await getAiGateway().askAssistant(REQ, KEY), { ok: false, code, sent: false });
    }
  } finally {
    delete globalThis.__token;
  }
  assert.equal(calls.length, 0);
});

test('時間切れ：相談は中継の締め切り（27 秒）より長い 35 秒', async () => {
  const gw = getAiGateway();
  fakeFetch({ status: 200, body: OK });
  assert.deepEqual(await timeouts(() => gw.askAssistant(REQ, KEY)), [35_000]);
  assert.ok(35_000 > K.ASSIST_LIMITS.trip_question.deadline_ms);
});

test('403 の後にトークンを交換して送り直す時も、35 秒・同じキー・同じ本文と見出し', async () => {
  const seen = [];
  globalThis.__reexchange = { token: 'tok-fresh' };
  globalThis.fetch = async (url, init) => {
    seen.push(init);
    return seen.length === 1 ? { status: 403, json: async () => ({ error: 'not_entitled' }) } : { status: 200, json: async () => OK };
  };
  try {
    assert.deepEqual(await timeouts(() => getAiGateway().askAssistant(REQ, KEY)), [35_000, 35_000]);
  } finally {
    delete globalThis.__reexchange;
  }
  assert.equal(seen.length, 2);
  assert.equal(seen[1].headers.authorization, 'Bearer tok-fresh');
  assert.equal(seen[1].headers['idempotency-key'], KEY);
  assert.equal(seen[1].headers['x-ai-assistant-consent-version'], '9');
  assert.equal(seen[1].body, seen[0].body);
});

test('翻訳の入口：相談の 2 語は今までどおり unknown', async () => {
  const gw = getAiGateway();
  for (const code of ['out_of_scope', 'need_more']) {
    assert.equal(C.toTranslationErrorCode(code), 'unknown');
    fakeFetch({ status: 422, body: { error: code } });
    assert.equal((await gw.translateText({ text: 'a', direction: 'from_ja', partnerLang: 'en' }, KEY)).code, 'unknown');
    const s = C.voiceReducer({ ...C.VOICE_IDLE, phase: 'active' }, { type: 'server', msg: { type: 'error', code } });
    assert.equal(s.error, 'unknown');
    const mock = createMockGateway({ failNext: () => code });
    assert.equal((await mock.translateText({ text: 'a', direction: 'from_ja', partnerLang: 'en' }, KEY)).code, 'unknown');
  }
});

test('quota：services.assistant と region.assistant。欄が無い・形が違えば欄を作らない（使えないと読む側）', async () => {
  const gw = getAiGateway();
  fakeFetch({ status: 200, body: {
    quota: { text_remaining: 3 },
    services: { text: { available: true }, voice: { available: true }, assistant: { available: true, reason: null, units: 1 } },
    region: { text: 'available', voice: 'available', assistant: 'unavailable' },
  } });
  const q = await gw.getQuota();
  assert.equal(q.services.assistant, true);
  assert.equal(q.region.assistant, 'unavailable');
  assert.ok(!('itinerary' in q.services));
  fakeFetch({ status: 200, body: { quota: {}, services: { assistant: { available: false } }, region: { assistant: 'available' } } });
  const off = await gw.getQuota();
  assert.deepEqual([off.services.assistant, off.region.assistant], [false, 'available']);
  for (const [services, region] of [[undefined, undefined], [{}, {}], [{ assistant: true }, { assistant: 'yes' }], [{ assistant: { available: 1 } }, null]]) {
    fakeFetch({ status: 200, body: { quota: {}, services, region } });
    const old = await gw.getQuota();
    assert.ok(!('assistant' in old.services));
    assert.ok(!('assistant' in old.region));
  }
});

test('quota：services.assistant.units は正の整数だけを読む。ほかの形は欄を作らない（送れないと読む側）', async () => {
  const gw = getAiGateway();
  const read = async (assistant) => {
    fakeFetch({ status: 200, body: { quota: {}, services: { assistant }, region: { assistant: 'available' } } });
    return (await gw.getQuota()).services;
  };
  assert.equal((await read({ available: true, units: 1 })).assistantUnits, 1);
  assert.equal((await read({ available: true, units: 3 })).assistantUnits, 3);
  for (const units of [0, -1, 1.5, '1', null, undefined, Number.MAX_SAFE_INTEGER + 2]) {
    const got = await read({ available: true, units });
    assert.ok(!('assistantUnits' in got), String(units));
    assert.equal(got.assistant, true, String(units));
  }
});

// ─── 模擬 ──────────────────────────────────────────────────────────────────

const AT = '2026-12-01T00:00:00.000Z';
const base = (id) => ({ id, createdAt: AT, updatedAt: AT, deletedAt: null, tripId: 1 });
const state = () => ({
  ...V2.EMPTY_PROPLUS_STATE_V2,
  events: [
    { ...base('e1'), kind: 'sightseeing', title: 'Louvre', startsLocal: '2026-12-29T10:00', endsLocal: '2026-12-29T12:00', tz: 'Europe/Paris', allDay: false, placeId: null, memo: '' },
  ],
  places: [{ ...base('p1'), name: 'Louvre', lat: null, lng: null, coordSource: null, applePlaceId: null, memo: '' }],
  notes: [{ ...base('n1'), eventId: null, title: 'memo', body: 'tickets and time', pinned: false, sortKey: 1 }],
});
const context = (use) => {
  const r = buildAssistContext({
    use, lang: 'ja', question: 'q', state: state(), tripId: 1, now: new Date('2026-12-20T00:00:00Z'),
    trip: { startDate: '2026-12-28', endDate: '2027-01-03', tz: 'Europe/Paris', currency: 'EUR', regions: ['Paris'] },
    note: use === 'note_tidy' ? { id: 'n1' } : null, records: [{ id: 5, tripId: 1, memo: 'crepe', category: null }],
  });
  assert.ok(r.ok, `${use} ${r.reason}`);
  return r.value;
};

test('模擬：7 用途の答えが検査を通り、提案のある用途は案が出る。模擬の印が付く', async () => {
  const t = createTranslator(DICTIONARIES, 'ja');
  const gw = createMockGateway();
  for (const use of K.ASSIST_USES) {
    const { body, refs } = context(use);
    const r = await gw.askAssistant(body, `key-${use}`);
    assert.ok(r.ok, use);
    const read = readAssistAnswer(r.body, { use, refs, state: state(), tripId: 1, editable: true, t });
    assert.ok(read.ok, use);
    assert.ok(read.answer.startsWith('[mock]'), use);
    assert.equal(read.discarded, 0, use);
    assert.equal(read.drafts.length, K.ASSIST_USE_RULES[use].proposals.length === 0 ? 0 : 1, use);
    for (const d of read.drafts) assert.ok(d.reason.startsWith('[mock]'), use);
  }
  assert.equal(gw.state.textUsed, K.ASSIST_USES.length * MOCK_ASSISTANT_UNITS);
  // 約束の数は未定のまま
  for (const use of K.ASSIST_USES) assert.equal(K.ASSIST_LIMITS[use].units, null);
});

test('模擬：同じキーは already_processed・上限・対象外と情報不足は数えない', async () => {
  const { body } = context('trip_question');
  const gw = createMockGateway({ textLimit: 1 });
  assert.ok((await gw.askAssistant(body, 'key-one')).ok);
  const again = await gw.askAssistant(body, 'key-one');
  assert.deepEqual([again.code, again.counted, gw.state.textUsed], ['already_processed', true, 1]);
  assert.equal((await gw.askAssistant(body, 'key-two')).code, 'quota_exceeded');
  for (const code of ['out_of_scope', 'need_more']) {
    const failing = createMockGateway({ failNext: () => code });
    const refused = await failing.askAssistant(body, 'key-x');
    assert.deepEqual([refused.code, refused.counted], [code, false]);
    assert.equal(failing.state.textUsed, 0);
  }
  const big = createMockGateway();
  assert.equal((await big.askAssistant({ ...body, question: 'a'.repeat(501) }, 'key-long')).code, 'input_too_long');
  const q = await big.getQuota();
  assert.deepEqual([q.services.assistant, q.region.assistant, big.state.textUsed], [true, 'available', 0]);
});

test('同意の記録：翻訳・取り込みと別のファイル・版が違えば無効・消せる', async () => {
  const fs = (globalThis.__fs = { files: new Map(), fail: false });
  const file = 'file:///doc/proplus/ai-assistant-consent-v1.json';
  assert.equal(await Consent.hasAiAssistantConsent(), false);
  assert.equal(await Consent.deleteAiAssistantConsent(), true, '無くても成功');
  assert.equal(await Consent.saveAiAssistantConsent(), true);
  assert.ok(fs.files.has(file));
  assert.equal(await Consent.hasAiAssistantConsent(), true);
  assert.equal(await Consent.deleteAiAssistantConsent(), true);
  assert.equal(await Consent.hasAiAssistantConsent(), false);
  for (const record of [{ version: 0 }, { version: 2 }, {}]) {
    fs.files.set(file, JSON.stringify(record));
    assert.equal(await Consent.hasAiAssistantConsent(), false, JSON.stringify(record));
  }
  fs.fail = true;
  assert.equal(await Consent.saveAiAssistantConsent(), false);
  assert.equal(await Consent.deleteAiAssistantConsent(), false);
  assert.equal(await Consent.hasAiAssistantConsent(), false);
});
