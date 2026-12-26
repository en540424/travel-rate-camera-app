/**
 * PX-04 案B（A4・A5）：会話の口のクライアント（本物の HTTP の口を偽の fetch・偽の WebSocket で）・模擬・実行器・中継との契約・ソースの検査。
 * 本物の中継・事業者へは通信しない。
 *
 * 下の RELAY_* は中継（tabirate-ai-gateway `6738e0d`）の src/api/conversation.mjs・gateway.mjs・errors.mjs・ledger/config.mjs の写し。中継を変える時は両方を直す。
 * 中継の repo がこの PC にある時だけ、実物とも突き合わせる（中継の実物の制御・台帳をそのまま動かし、アプリの口とつなぐ）。無ければその分は飛ばす。
 *
 * 実行: node --test src/lib/ai/ai-conversation-gateway.test.mjs
 */
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

register('../proplus/ts-resolve-hook.mjs', import.meta.url);
register('./gateway-client-test-hook.mjs', import.meta.url);
globalThis.__DEV__ = false;

const P = await import('./ai-conversation-protocol.ts');
const C = await import('./ai-translation-core.ts');
const Core = await import('./ai-conversation-core.ts');
const { createConversationRunner } = await import('./ai-conversation-runner.ts');
const { createMockGateway } = await import('./ai-gateway-mock.ts');
const { getAiGateway } = await import('./ai-gateway-client.ts');

const RELAY_ROOT = 'C:/Users/envie/tabirate-ai-gateway-claude';
const relayUrl = (p) => pathToFileURL(`${RELAY_ROOT}/${p}`).href;
const hasRelay = existsSync(`${RELAY_ROOT}/src/api/conversation.mjs`);

const RELAY_TO_APP = ['session', 'quota', 'translation', 'utterance_error', 'warn', 'draining', 'closed', 'error'];
const RELAY_TO_RELAY = ['start', 'resume', 'utterance', 'speaking', 'stop'];
const RELAY_STOP_REASONS = ['normal', 'limit', 'idle', 'kill_switch', 'budget', 'superseded'];
const RELAY_UTTERANCE_ID = /^[A-Za-z0-9_-]{1,64}$/;
const RELAY_LIMITS = { chars: 200, bytes: 1_000 - 400, control: 4_096, speakingMs: 3_000, resumes: 6, suspendMs: 30_000, idleMs: 60_000, providerTimeoutMs: 12_000 };

const SESSION = { type: 'session', session_id: 'sess-0001', resume_token: '0123456789abcdef', provisional: false };
const settle = async (n = 30) => { for (let i = 0; i < n; i += 1) await new Promise((r) => setImmediate(r)); };

test('URL：引数なし・トークンを載せない・https だけ', () => {
  assert.equal(P.conversationUrlFor('https://relay.test'), 'wss://relay.test/v1/conversation');
  assert.equal(P.conversationUrlFor('https://relay.test/base/?token=x'), 'wss://relay.test/base/v1/conversation');
  assert.equal(P.conversationUrlFor('http://relay.test'), null);
  assert.equal(P.conversationUrlFor('http://relay.test', { allowInsecure: true }), 'ws://relay.test/v1/conversation');
  assert.equal(P.conversationUrlFor('nonsense'), null);
});

test('送る前の検査：中継の上限・言語・id', () => {
  const ok = { id: 'a-1', text: 'こんにちは', source: 'ja', target: 'en' };
  assert.equal(P.utteranceIssue(ok), null);
  assert.equal(P.utteranceIssue({ ...ok, text: 'a'.repeat(200) }), null);
  assert.equal(P.utteranceIssue({ ...ok, text: 'a'.repeat(201) }), 'too_long');
  assert.equal(P.utteranceIssue({ ...ok, text: 'あ'.repeat(200) }), null);
  assert.equal(P.utteranceIssue({ ...ok, text: 'あ'.repeat(199) + '😀' }), 'too_long');
  assert.equal(P.utteranceIssue({ ...ok, text: '' }), 'empty');
  assert.equal(P.utteranceIssue({ ...ok, text: ' x ' }), 'empty');
  assert.equal(P.utteranceIssue({ ...ok, text: 'a\uD800b' }), 'empty');
  assert.equal(P.normalizeUtteranceText(' a\uD800b😀\uDC00 '), 'ab😀');
  assert.equal(P.utteranceIssue({ ...ok, target: 'ja' }), 'language');
  assert.equal(P.utteranceIssue({ ...ok, target: 'zh' }), 'language');
  assert.equal(P.utteranceIssue({ ...ok, id: 'こんにちは' }), 'id');
  assert.deepEqual(JSON.parse(P.utteranceMessage({ ...ok, extra: 'secret' })), { type: 'utterance', ...ok });
  assert.ok(P.utteranceMessage({ ...ok, text: '\u0001'.repeat(200) }).length <= RELAY_LIMITS.control);
});

test('受け取り：知らない型・壊れた形・大き過ぎる物は捨てる', () => {
  const bad = [
    null, 1, new ArrayBuffer(4), '', '{', '[]', '"x"', '{"type":"audio"}',
    JSON.stringify({ ...SESSION, resume_token: 'zz' }), JSON.stringify({ ...SESSION, session_id: 'a b' }),
    JSON.stringify({ type: 'quota', remaining_user_ms: -1, session_remaining_ms: 0 }),
    JSON.stringify({ type: 'quota', remaining_user_ms: '1', session_remaining_ms: 0 }),
    JSON.stringify({ type: 'translation', id: 'a', text: '' }), JSON.stringify({ type: 'translation', id: 'a', text: 'x'.repeat(P.CONVERSATION_TRANSLATION_MAX + 1) }),
    JSON.stringify({ type: 'translation', text: 'x' }), JSON.stringify({ type: 'warn' }),
    JSON.stringify({ type: 'draining', pad: 'x'.repeat(P.CONVERSATION_SERVER_MESSAGE_MAX) }),
  ];
  for (const b of bad) assert.equal(P.parseConversationMessage(b), null, String(b).slice(0, 60));
  assert.deepEqual(P.parseConversationMessage('{"type":"error","code":"<script>"}'), { type: 'error', code: 'unknown' });
  assert.deepEqual(P.parseConversationMessage('{"type":"closed","reason":5}'), { type: 'closed', reason: null });
  // 出力 1,200 トークンの訳は 4,096 文字を超え得る
  assert.ok(P.parseConversationMessage(JSON.stringify({ type: 'translation', id: 'a', text: 'x'.repeat(6_000) })));
});

test('順の守り：session が先・1 回だけ・答えは送った id の 1 回目だけ・終わりの後は何も通さない', () => {
  const g = P.createConversationGate();
  const j = JSON.stringify;
  assert.equal(g.accept(j({ type: 'translation', id: 'a', text: 'x' })), null);
  assert.equal(g.accept(j({ type: 'quota', remaining_user_ms: 1, session_remaining_ms: 1 })), null);
  assert.equal(g.registerSend('a'), false, 'session の前は送らない');
  assert.ok(g.accept(j(SESSION)));
  assert.equal(g.accept(j(SESSION)), null);
  assert.equal(g.accept(j({ type: 'translation', id: 'a', text: 'x' })), null, '送っていない id');
  assert.equal(g.registerSend('a'), true);
  assert.equal(g.registerSend('a'), false, '同じ id は 2 回送らない');
  assert.ok(g.accept(j({ type: 'translation', id: 'a', text: 'x' })));
  assert.equal(g.accept(j({ type: 'translation', id: 'a', text: 'x' })), null);
  assert.equal(g.accept(j({ type: 'utterance_error', id: 'a', code: 'busy' })), null);
  assert.ok(g.accept(j({ type: 'closed', reason: 'normal' })));
  assert.equal(g.accept(j({ type: 'draining' })), null);
  assert.equal(g.registerSend('b'), false);
});

/** 偽の WebSocket（RN の第 3 引数の headers を記録する） */
class FakeSocket {
  static OPEN = 1;
  static all = [];
  constructor(url, protocols, options) {
    Object.assign(this, { url, headers: options.headers, readyState: 0, sent: [], closedWith: null });
    FakeSocket.all.push(this);
  }
  send(d) { this.sent.push(d); }
  close(code) { this.closedWith = code; this.readyState = 3; }
  open() { this.readyState = 1; this.onopen(); }
  receive(m) { this.onmessage({ data: typeof m === 'string' ? m : JSON.stringify(m) }); }
  drop() { this.readyState = 3; this.onclose(); }
}

async function connect(resume = null) {
  globalThis.WebSocket = FakeSocket;
  const got = [];
  let closed = 0;
  let opens = 0;
  const conn = await getAiGateway().openConversation({ resume }, { onOpen: () => { opens += 1; }, onMessage: (m) => got.push(m), onClosed: () => { closed += 1; } });
  return { conn, ws: FakeSocket.all.at(-1), got, closed: () => closed, opens: () => opens };
}

test('http：ヘッダで本人と同意の版を送り、開いたら start／resume を 1 つ。文字だけを送る', async () => {
  const a = await connect();
  assert.equal(a.ws.url, 'wss://relay.test/v1/conversation');
  assert.deepEqual(a.ws.headers, { authorization: 'Bearer tok-test', 'x-app-user-id': 'user-test', 'x-ai-consent-version': '1' });
  assert.equal(a.conn.sendUtterance({ id: 'a-1', text: 'hi', source: 'en', target: 'ja' }), false);
  assert.equal(a.opens(), 0);
  a.ws.open();
  assert.equal(a.opens(), 1, '開いたことを知らせる');
  assert.deepEqual(a.ws.sent, ['{"type":"start"}']);
  a.conn.sendSpeaking();
  assert.equal(a.ws.sent.length, 1, 'session の前は印も出さない');
  a.ws.receive(SESSION);
  assert.equal(a.conn.sendUtterance({ id: 'a-1', text: 'hi', source: 'en', target: 'ja' }), true);
  assert.equal(a.conn.sendUtterance({ id: 'a-1', text: 'hi', source: 'en', target: 'ja' }), false);
  a.conn.sendSpeaking();
  a.conn.stop();
  assert.deepEqual(a.ws.sent.map((s) => JSON.parse(s).type), ['start', 'utterance', 'speaking', 'stop']);
  assert.ok(a.ws.sent.every((s) => typeof s === 'string'));
  a.ws.receive(new ArrayBuffer(8));
  a.ws.receive({ type: 'translation', id: 'a-1', text: 'やあ' });
  a.ws.receive({ type: 'closed', reason: 'normal' });
  a.ws.drop();
  assert.deepEqual(a.got.map((m) => m.type), ['session', 'translation', 'closed']);
  assert.equal(a.closed(), 0);

  const b = await connect({ sessionId: 'sess-0001', resumeToken: '0123456789abcdef' });
  b.ws.open();
  assert.deepEqual(JSON.parse(b.ws.sent[0]), { type: 'resume', session_id: 'sess-0001', resume_token: '0123456789abcdef' });
  assert.ok(!b.ws.url.includes('0123456789abcdef'));
  b.ws.drop();
  assert.equal(b.closed(), 1);

  const c = await connect();
  c.ws.open();
  c.conn.close();
  // こちらから閉じた後は送らない（readyState がまだ OPEN でも）
  c.ws.readyState = 1;
  c.conn.stop();
  assert.deepEqual(c.ws.sent, ['{"type":"start"}']);
  c.ws.receive(SESSION);
  c.ws.drop();
  assert.equal(c.got.length, 0);
  assert.equal(c.closed(), 0, 'こちらから閉じた時は知らせない');
});

test('http：トークンが取れない・組み立てが投げる時は error を返す', async () => {
  globalThis.__token = { ok: false, code: 'pending_link' };
  const n = FakeSocket.all.length;
  assert.deepEqual((await connect()).conn, { error: 'pending_link' });
  assert.equal(FakeSocket.all.length, n);
  delete globalThis.__token;
  globalThis.WebSocket = class { constructor() { throw new Error('x'); } };
  assert.deepEqual(await getAiGateway().openConversation({ resume: null }, { onOpen() {}, onMessage() {}, onClosed() {} }), { error: 'offline' });
});

// ── 実行器（偽の部品） ──

function world(over = {}) {
  const w = {
    now: 1_000, mic: null, speaking: null, calls: [], violations: [], spoken: [],
    consent: true, permission: 'granted', recognizable: () => true,
  };
  const gateway = over.gateway ?? createMockGateway({ defer: (fn) => setImmediate(fn) });
  w.runner = createConversationRunner({
    gateway,
    enabled: true,
    now: () => w.now,
    randomId: () => 'seed',
    hasConsent: async () => w.consent,
    checkRecognition: async (l) => (w.recognizable(l) ? { ok: true, locale: l, options: {} } : { ok: false, reason: 'on_device_unverified' }),
    requestMicPermission: async () => { w.calls.push('permission'); return w.permission; },
    recognition: {
      async start(language, callbacks) {
        w.calls.push(`mic:${language}`);
        if (w.speaking) w.violations.push('mic while speaking');
        w.mic = callbacks;
        return { ok: true, locale: language };
      },
      async stop() { const m = w.mic; setImmediate(() => { if (w.mic === m) w.mic = null; m?.onEnd(); }); },
      async abort() { w.calls.push('abort'); w.mic = null; },
    },
    speech: {
      async speak(text, language, wanted, done) {
        if (w.mic) w.violations.push('speak while mic');
        w.speaking = done;
        w.spoken.push([text, language]);
      },
      async stop() { w.speaking = null; },
    },
    ...over.ports,
  });
  w.state = () => w.runner.getState();
  w.say = async (text, side = 'self') => {
    w.runner.listen(side);
    await settle();
    w.mic.onFinal(text);
    w.runner.doneTalking();
    await settle();
  };
  return w;
}

test('実行器＋模擬：始める → 往復 → 半二重 → 終える', async () => {
  const w = world();
  w.runner.start('ja', 'en');
  await settle();
  assert.equal(w.state().link, 'active');
  await w.say('こんにちは');
  assert.deepEqual(w.spoken, [['[mock:en] こんにちは', 'en']]);
  assert.equal(w.state().turn.kind, 'speaking');
  w.runner.listen('partner');
  await settle();
  assert.equal(w.speaking, null);
  w.mic.onFinal('thanks');
  w.runner.doneTalking();
  await settle();
  w.speaking(null);
  assert.deepEqual(w.state().entries.map((e) => [e.side, e.status, e.speech]), [['self', 'done', 'skipped'], ['partner', 'done', 'spoken']]);
  w.runner.end();
  await settle();
  assert.equal(w.state().link, 'ended');
  assert.equal(w.state().end.reason, 'stopped');
  assert.deepEqual(w.violations, []);
});

test('実行器：同意・権限・使えない言語なら接続しない（黙って別の方式へ行かない）', async () => {
  for (const [setup, want, asked] of [
    [(w) => { w.consent = false; }, ['error', 'consent_required', null], false],
    [(w) => { w.permission = 'denied'; }, ['unavailable', null, 'mic_denied'], true],
    [(w) => { w.recognizable = () => false; }, ['unavailable', null, 'no_language_available'], false],
  ]) {
    const mock = createMockGateway({ defer: (fn) => setImmediate(fn) });
    let opened = 0;
    let asks = 0;
    const gateway = { kind: 'mock', getQuota: () => { asks += 1; return mock.getQuota(); }, openConversation: (...a) => { opened += 1; return mock.openConversation(...a); } };
    const w = world({ gateway });
    setup(w);
    w.runner.start('ja', 'en');
    await settle();
    const e = w.state().end;
    assert.deepEqual([e.reason, e.code, e.issue], want);
    assert.equal(opened, 0);
    assert.equal(w.calls.includes('permission'), asked);
    if (want[1] === 'consent_required') assert.equal(asks, 0, '同意の前は中継へ尋ねない');
  }
});

test('実行器：遅れて開いた接続は閉じる・離れた後の認識は必ず破棄する', async () => {
  let resolve;
  const seen = [];
  const gateway = {
    kind: 'mock',
    getQuota: async () => ({ ok: true, quota: { voiceRemainingMs: 1_000 }, services: { voice: true } }),
    openConversation: () => new Promise((r) => { resolve = r; }),
  };
  const w = world({ gateway });
  w.runner.start('ja', 'en');
  await settle();
  w.runner.leave();
  resolve({ stop: () => seen.push('stop'), close: () => seen.push('close'), sendUtterance: () => true, sendSpeaking() {} });
  await settle();
  assert.deepEqual(seen, ['stop', 'close']);
  assert.ok(!w.calls.includes('abort'), '認識を始めていなければ呼ばない');

  const x = world();
  x.runner.start('ja', 'en');
  await settle();
  x.runner.listen('self');
  await settle();
  const old = x.mic;
  x.runner.appState('background');
  await settle();
  assert.ok(x.calls.includes('abort'));
  const before = x.state();
  old.onFinal('late');
  old.onEnd();
  assert.equal(x.state(), before);
  assert.equal(before.entries.length, 0);
});

test('実行器：認識の開始を待つ間に離れたら、始まった物を破棄する', async () => {
  let release;
  let aborted = 0;
  const w = world({ ports: { recognition: { start: () => new Promise((r) => { release = r; }), stop: async () => {}, abort: async () => { aborted += 1; } } } });
  w.runner.start('ja', 'en');
  await settle();
  w.runner.listen('self');
  await settle();
  w.runner.leave();
  const n = aborted;
  release({ ok: true, locale: 'ja-JP' });
  await settle();
  assert.equal(aborted, n + 1);
});

test('実行器：読み上げの停止が済むまで、認識を始めない', async () => {
  let stopped;
  const w = world();
  w.runner.start('ja', 'en');
  await settle();
  await w.say('こんにちは');
  const speaking = w.speaking;
  assert.ok(speaking);
  // 停止に時間がかかる読み上げ
  const slow = world({ ports: { speech: { speak: async () => {}, stop: () => new Promise((r) => { stopped = r; }) } } });
  slow.runner.start('ja', 'en');
  await settle();
  await slow.say('こんにちは');
  assert.equal(slow.state().turn.kind, 'speaking');
  slow.calls.length = 0;
  slow.runner.listen('partner');
  await settle();
  assert.deepEqual(slow.calls, []);
  stopped();
  await settle();
  assert.deepEqual(slow.calls, ['mic:en']);
});

test('実行器：認識を始めた事があれば、状態が閉じていても離れる時に破棄する', async () => {
  const w = world();
  w.runner.start('ja', 'en');
  await settle();
  await w.say('こんにちは');
  assert.equal(w.state().turn.kind, 'speaking');
  assert.ok(!w.calls.includes('abort'));
  w.runner.leave();
  assert.ok(w.calls.includes('abort'));
});

test('実行器：時計の刻みで何も変わらなければ、状態は同じ物で知らせない', async () => {
  const w = world();
  w.runner.start('ja', 'en');
  await settle();
  let calls = 0;
  w.runner.subscribe(() => { calls += 1; });
  w.runner.tick();
  assert.equal(calls, 0);
});

test('模擬：残りが無ければ error quota_exceeded。注入した失敗は utterance_error', async () => {
  const run = async (opts) => {
    const g = createMockGateway({ defer: (fn) => setImmediate(fn), ...opts });
    const got = [];
    const conn = await g.openConversation({ resume: null }, { onOpen: () => got.push({ type: 'open' }), onMessage: (m) => got.push(m), onClosed() {} });
    await settle();
    conn.sendUtterance({ id: 'a-1', text: 'hi', source: 'en', target: 'ja' });
    await settle();
    return got;
  };
  assert.deepEqual(await run({ voiceLimitMs: 0 }), [{ type: 'open' }, { type: 'error', code: 'quota_exceeded' }]);
  assert.equal((await run({ failNext: () => 'provider_error' })).at(-1).type, 'utterance_error');
});

// ── 中継との突き合わせ ──

test('契約の写し：語・上限・期限', () => {
  for (const reason of RELAY_STOP_REASONS) assert.ok(P.parseConversationMessage(JSON.stringify({ type: 'closed', reason })).reason === reason);
  assert.equal(P.CONVERSATION_MAX_CHARS, RELAY_LIMITS.chars);
  assert.equal(P.CONVERSATION_MAX_BYTES, RELAY_LIMITS.bytes);
  assert.equal(P.CONVERSATION_SPEAKING_INTERVAL_MS, RELAY_LIMITS.speakingMs);
  assert.equal(Core.CONVERSATION_MAX_RESUMES, RELAY_LIMITS.resumes);
  assert.ok(Core.CONVERSATION_RESUME_WINDOW_MS < RELAY_LIMITS.suspendMs);
  assert.ok(Core.CONVERSATION_TIMING.idleMs > RELAY_LIMITS.idleMs);
  assert.ok(Core.CONVERSATION_TIMING.replyMs > RELAY_LIMITS.providerTimeoutMs);
});

test('中継の実物：止める理由の語と、事業者の時間切れ', { skip: hasRelay ? false : '中継の repo が無い' }, () => {
  const core = readFileSync(`${RELAY_ROOT}/src/ledger/core.mjs`, 'utf8');
  const literal = /const STOP_REASONS = new Set\(\[([^\]]*)\]\)/.exec(core)[1];
  assert.deepEqual([...literal.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]).sort(), [...RELAY_STOP_REASONS].sort());
  const provider = readFileSync(`${RELAY_ROOT}/src/provider/anthropic-text.mjs`, 'utf8');
  assert.equal(Number(/DEFAULT_TIMEOUT_MS = ([0-9_]+)/.exec(provider)[1].replaceAll('_', '')), RELAY_LIMITS.providerTimeoutMs);
});

test('中継の実物：メッセージの型・検査の境界・上限の値が写しと合う', { skip: hasRelay ? false : '中継の repo が無い' }, async () => {
  const source = readFileSync(`${RELAY_ROOT}/src/api/conversation.mjs`, 'utf8');
  const code = source.replace(/^\s*(\/\/|\*|\/\*\*).*$/gm, '');
  const sentTypes = new Set([...code.matchAll(/type: '([a-z_]+)'/g)].map((m) => m[1]));
  for (const t of sentTypes) assert.ok(RELAY_TO_APP.includes(t) || t === 'string', `中継が送る型 ${t} をアプリが知らない`);
  for (const t of RELAY_TO_APP) assert.ok(sentTypes.has(t), t);
  for (const t of RELAY_TO_RELAY) assert.ok(source.includes(`'${t}'`), t);
  assert.ok(source.includes(String(RELAY_UTTERANCE_ID)), 'id の形');
  const { validateUtterance } = await import(relayUrl('src/api/gateway.mjs'));
  const { makeConfig } = await import(relayUrl('src/ledger/config.mjs'));
  const cfg = makeConfig();
  assert.deepEqual(
    [cfg.conversation_max_chars, cfg.conversation_max_input_tokens - cfg.text_prompt_reserve_tokens, cfg.conversation_speaking_min_interval_ms, cfg.max_resumes, cfg.suspend_ms, cfg.conversation_idle_ms],
    [RELAY_LIMITS.chars, RELAY_LIMITS.bytes, RELAY_LIMITS.speakingMs, RELAY_LIMITS.resumes, RELAY_LIMITS.suspendMs, RELAY_LIMITS.idleMs],
  );
  const texts = ['a', 'a'.repeat(200), 'a'.repeat(201), 'あ'.repeat(200), 'あ'.repeat(199) + '😀', '😀'.repeat(150), '😀'.repeat(151), 'ก'.repeat(200)];
  for (const text of texts) {
    for (const target of [...C.AI_RELAY_LANGUAGES]) {
      const u = { id: 'a', text: P.normalizeUtteranceText(text), source: 'ja', target };
      assert.equal(P.utteranceIssue(u) === null, validateUtterance(u, cfg).error === undefined, `${[...text].length} ${target}`);
    }
  }
});

test('中継の実物とつないで：始める → 訳 → 発話ごとの失敗 → 切断と再開 → 終える', { skip: hasRelay ? false : '中継の repo が無い' }, async () => {
  const H = await import(relayUrl('test/helpers/gateway.mjs'));
  const { createWorld } = await import(relayUrl('test/helpers/world.mjs'));
  const w0 = createWorld({ config: {} });
  const relaySockets = [];
  const accept = () => {
    const s = {
      message: [], closers: [], closed: false, app: null,
      send(d) { setImmediate(() => s.app.onmessage({ data: d })); },
      close() { s.closed = true; setImmediate(() => s.app.onclose()); },
      onMessage(fn) { s.message.push(fn); },
      onClose(fn) { s.closers.push(fn); },
    };
    relaySockets.push(s);
    return { response: new Response(null, { status: 200 }), socket: s };
  };
  const timers = { setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {} };
  const g = await H.setupGateway({ conversationEnabled: true, world: w0, acceptWebSocket: accept, timers, users: { 'user-test': {} }, textConsentVersions: [1],
    text: {
      calls: [],
      async translate(req) {
        const usage = { input_text_tokens: 60, output_text_tokens: 40 };
        return req.text === 'だめ' ? { ok: false, failure: 'rejected', usage } : { ok: true, text: `[${req.target}] ok`, usage };
      },
    },
  });
  const bearer = H.authHeaders('user-test');
  globalThis.__token = { ok: true, token: new Headers(bearer).get('authorization').replace(/^Bearer /, '') };
  globalThis.fetch = async (url, init) => g.gateway.fetch(H.withCf(new Request(url.replace('https://relay.test', H.BASE), init)));
  globalThis.WebSocket = class {
    static OPEN = 1;
    constructor(url, _p, { headers }) {
      this.readyState = 0;
      this.pending = [];
      void g.gateway.fetch(H.withCf(new Request(url.replace('wss://relay.test', H.BASE), { headers: { upgrade: 'websocket', ...headers } }))).then((res) => {
        this.status = res.status;
        if (res.status !== 200) { this.readyState = 3; this.onclose(); return; }
        this.relay = relaySockets.at(-1);
        this.relay.app = this;
        this.readyState = 1;
        this.onopen();
      });
    }
    send(d) { for (const fn of this.relay.message) fn(d); }
    close() { this.readyState = 3; this.hangUp(); }
    hangUp() { if (this.relay && !this.relay.closed) { this.relay.closed = true; for (const fn of this.relay.closers) fn(); } }
  };
  // 中継の実物は暗号などの本物の非同期を使うので、回数でなく「そうなるまで」待つ（負荷が高い時に足りなかった）
  const until = async (done) => {
    for (const end = Date.now() + 30_000; !done() && Date.now() < end;) {
      await settle(5);
      await w0.pump?.();
      await new Promise((r) => setTimeout(r, 5));
    }
  };
  const settled = (n) => () => w.state().entries.length === n && w.state().entries.at(-1).status !== 'translating';
  const suspended = () => [...w0.ledgers.values()].some((e) => e.rows('SELECT state FROM sessions WHERE session_id = ?', w.state().resume?.sessionId ?? '')[0]?.state === 'suspended');

  const http = getAiGateway();
  const app = [];
  const gateway = {
    kind: 'http',
    getQuota: () => http.getQuota(),
    openConversation: async (o, h) => {
      const conn = await http.openConversation(o, h);
      app.push(conn);
      return conn;
    },
  };
  const w = world({ gateway });
  w.runner.start('ja', 'en');
  await until(() => w.state().link === 'ended' || (w.state().link === 'active' && w.state().remainingMs > 0));
  assert.equal(w.state().link, 'active', JSON.stringify(w.state().end));
  assert.equal(w.state().remainingMs > 0, true);

  w0.advance(1_000);
  await w.say('こんにちは');
  await until(settled(1));
  assert.equal(w.state().entries[0].status, 'done', JSON.stringify(w.state().entries[0]));
  assert.ok(w.state().entries[0].translation.length > 0);
  w.speaking(null);

  w0.advance(6_000);
  await w.say('だめ');
  await until(settled(2));
  assert.deepEqual([w.state().entries.at(-1).status, w.state().entries.at(-1).error, w.state().link], ['failed', 'translation_rejected', 'active']);

  // 切断 → 再開（中継は suspended で待つ）
  const first = relaySockets.at(-1);
  first.closed = true;
  for (const fn of first.closers) fn();
  first.app.readyState = 3;
  first.app.onclose();
  // 中継が切断を処理し終えて、台帳が再開を待つまで
  await until(suspended);
  assert.equal(suspended(), true);
  assert.equal(w.state().link, 'reconnecting');
  w0.advance(600);
  w.now += 600;
  w.runner.tick();
  await until(() => w.state().link !== 'reconnecting');
  assert.equal(w.state().link, 'active', JSON.stringify(w.state().end));
  w0.advance(1_000);
  await w.say('もう一度');
  await until(settled(3));
  assert.equal(w.state().entries.at(-1).status, 'done', JSON.stringify(w.state().entries.at(-1)));
  w.speaking(null);

  w.runner.end();
  await until(() => w.state().link === 'ended');
  assert.equal(w.state().link, 'ended');
  assert.equal(w.state().end.reason, 'stopped', JSON.stringify(w.state().end));
  delete globalThis.__token;
});

test('会話が使えない理由は、中継の services.voice.reason を読んで渡す', async () => {
  const before = globalThis.fetch;
  globalThis.__token = { ok: true, token: 'x' };
  const reply = (voice) => { globalThis.fetch = async () => new Response(JSON.stringify({ quota: {}, services: { text: { available: true }, voice } }), { status: 200 }); };
  try {
    reply({ available: false, reason: 'kill_switch' });
    assert.equal((await getAiGateway().getQuota()).services.voiceReason, 'kill_switch');
    reply({ available: true, reason: null });
    assert.equal((await getAiGateway().getQuota()).services.voiceReason, undefined);
  } finally {
    globalThis.fetch = before;
    delete globalThis.__token;
  }
});

// ── 始める前の同意の版（中継の `GET /v1/quota` の `consent_versions`） ──

/** 本物の HTTP の口に、中継の答えを偽の fetch で返して読ませる。`reply` が null なら通信の失敗 */
async function quotaVia(reply) {
  const before = globalThis.fetch;
  globalThis.__token = { ok: true, token: 'x' };
  globalThis.fetch = async () => {
    if (reply === null) throw new TypeError('network');
    return new Response(JSON.stringify(reply), { status: 200 });
  };
  try {
    return await getAiGateway().getQuota();
  } finally {
    globalThis.fetch = before;
    delete globalThis.__token;
  }
}

test('同意の版：text の一覧に自分の版（試験では 1）が無い時だけ印が付く。欄が無い・形が違う時は付けない', async () => {
  const refused = async (field) => (await quotaVia({ quota: {}, ...field })).textConsentRefused;
  assert.equal(await refused({ consent_versions: { text: [2] } }), true);
  assert.equal(await refused({ consent_versions: { text: [2, 3], itinerary: [1], assistant: [1] } }), true, '見るのは text');
  for (const field of [
    {}, { consent_versions: { text: [1] } }, { consent_versions: { text: [2, 1], itinerary: [7] } },
    { consent_versions: null }, { consent_versions: 'x' }, { consent_versions: {} }, { consent_versions: { itinerary: [2] } },
    { consent_versions: { text: null } }, { consent_versions: { text: '2' } }, { consent_versions: { text: 2 } }, { consent_versions: { text: [] } },
    { consent_versions: { text: ['2'] } }, { consent_versions: { text: [2, null] } }, { consent_versions: { text: [0] } }, { consent_versions: { text: [1.5] } },
  ]) assert.equal(await refused(field), undefined, JSON.stringify(field));
});

test('実行器：版が無ければ、権限も接続も求めずに「アプリを更新してください」。端末の未同意が先・照会の失敗では変えない', async () => {
  const run = async ({ consent = true, reply }) => {
    let opened = 0;
    let asks = 0;
    const gateway = {
      kind: 'http',
      getQuota: () => { asks += 1; return quotaVia(reply); },
      openConversation: async () => { opened += 1; return { error: 'unknown' }; },
    };
    const w = world({ gateway });
    w.consent = consent;
    w.runner.start('ja', 'en');
    for (let i = 0; i < 10 && w.state().link !== 'ended'; i += 1) await settle();
    const e = w.state().end;
    return { end: [e.reason, e.code, e.issue], opened, asks, permission: w.calls.includes('permission') };
  };
  const body = (text, left = 1_000) => ({ quota: { voice_remaining_ms: left }, services: { voice: { available: true } }, consent_versions: { text } });
  const stale = { end: ['error', 'consent_required', 'update_required'], opened: 0, asks: 1, permission: false };
  assert.deepEqual(await run({ reply: body([2]) }), stale);
  assert.deepEqual(await run({ reply: body([2], 0) }), stale, '残りが 0 でも版が先');
  const closed = { ...body([2]), services: { voice: { available: false, reason: 'unconfigured' } } };
  assert.deepEqual((await run({ reply: closed })).end, ['error', 'unconfigured', null], '提供していない時は、版より先にそれを言う');
  assert.deepEqual(await run({ consent: false, reply: body([2]) }), { end: ['error', 'consent_required', null], opened: 0, asks: 0, permission: false });
  assert.deepEqual(await run({ reply: null }), { end: ['error', 'offline', null], opened: 0, asks: 1, permission: false });
  const ok = await run({ reply: body([1]) });
  assert.deepEqual([ok.opened, ok.permission, ok.end[2]], [1, true, null]);
});

test('中継の実物：残量の答えの consent_versions をアプリの口が読む', { skip: hasRelay ? false : '中継の repo が無い' }, async () => {
  const H = await import(relayUrl('test/helpers/gateway.mjs'));
  const before = globalThis.fetch;
  try {
    for (const [opts, field, refused] of [
      [{ textConsentVersions: [1] }, { text: [1] }, undefined],
      [{ textConsentVersions: [2] }, { text: [2] }, true],
      [{ textConsentVersions: [] }, undefined, undefined],
    ]) {
      const g = await H.setupGateway({ users: { 'user-test': {} }, ...opts });
      globalThis.__token = { ok: true, token: new Headers(H.authHeaders('user-test')).get('authorization').replace(/^Bearer /, '') };
      let body;
      globalThis.fetch = async (url, init) => {
        const res = await g.gateway.fetch(H.withCf(new Request(url.replace('https://relay.test', H.BASE), init)));
        body = await res.clone().json();
        return res;
      };
      const q = await getAiGateway().getQuota();
      assert.equal(q.ok, true, JSON.stringify(body));
      assert.deepEqual(body.consent_versions, field);
      assert.equal(q.textConsentRefused, refused, JSON.stringify(field));
    }
  } finally {
    globalThis.fetch = before;
    delete globalThis.__token;
  }
});

// ── ソースの検査（§2-4：クラウドの認識・音声の口へ行かない／中身を保存しない・ログに出さない） ──

const SRC = new URL('../../', import.meta.url);
const FILES = ['lib/ai/ai-conversation-protocol.ts', 'lib/ai/ai-conversation-core.ts', 'lib/ai/ai-conversation-runner.ts', 'hooks/use-conversation-session.ts', 'lib/ai/ai-conversation-screen-core.ts', 'lib/ai/ai-conversation-dev-recognition.ts', 'components/proplus/conversation-panel.tsx'];

function tokens(file) {
  const sf = ts.createSourceFile(file, readFileSync(new URL(file, SRC), 'utf8'), ts.ScriptTarget.Latest, true);
  const names = [];
  const strings = [];
  const imports = [];
  const walk = (n) => {
    if (ts.isIdentifier(n)) names.push(n.text);
    if (ts.isStringLiteralLike(n) || ts.isTemplateHead(n) || ts.isTemplateMiddle(n) || ts.isTemplateTail(n)) strings.push(n.text);
    if ((ts.isImportDeclaration(n) && n.moduleSpecifier) || (ts.isCallExpression(n) && n.expression.kind === ts.SyntaxKind.ImportKeyword)) {
      imports.push((ts.isImportDeclaration(n) ? n.moduleSpecifier : n.arguments[0]).text);
    }
    ts.forEachChild(n, walk);
  };
  walk(sf);
  return { names, strings, imports };
}

test('会話のファイルは、音声の口・音声の取り込み・サーバーへ落とす認識を参照せず、中身を保存もログもしない', () => {
  for (const file of FILES) {
    const { names, strings, imports } = tokens(file);
    for (const bad of ['openVoice', 'createVoiceAudio', 'useVoiceSession', 'translateText', 'console', 'FileSystem', 'AsyncStorage', 'requiresOnDeviceRecognition', 'sendAudio', 'fetch']) {
      assert.ok(!names.includes(bad), `${file}: ${bad}`);
    }
    for (const s of strings) assert.doesNotMatch(s, /v1\/voice|voice-audio|voice-protocol|speech-recognition-service|voice-pcm/, `${file}: ${s}`);
    for (const i of imports) assert.doesNotMatch(i, /voice-audio|voice-protocol|voice-pcm|use-voice-session|speech-recognition-service|expo-file-system|async-storage/, `${file}: ${i}`);
  }
  assert.deepEqual(tokens('hooks/use-conversation-session.ts').imports.filter((i) => i.startsWith('expo-speech')), ['expo-speech-recognition']);
});

test('hook が native の認識モジュールに頼むのは、許可だけ（認識を直接始めない）。順番はマイク→音声認識', () => {
  const file = 'hooks/use-conversation-session.ts';
  const sf = ts.createSourceFile(file, readFileSync(new URL(file, SRC), 'utf8'), ts.ScriptTarget.Latest, true);
  const uses = [];
  const walk = (n) => {
    if (ts.isIdentifier(n) && n.text === 'ExpoSpeechRecognitionModule') {
      const p = n.parent;
      uses.push(ts.isBindingElement(p) ? 'import' : ts.isPropertyAccessExpression(p) && p.expression === n ? p.name.text : p.getText());
    }
    ts.forEachChild(n, walk);
  };
  walk(sf);
  assert.deepEqual(uses, ['import', 'requestMicrophonePermissionsAsync', 'getSpeechRecognizerPermissionsAsync', 'requestSpeechRecognizerPermissionsAsync']);
});

test('公開のフラグは偽。会話の hook を使う画面は AI 翻訳の画面だけ', () => {
  assert.match(readFileSync(new URL('config/ai-gateway.ts', SRC), 'utf8'), /export const AI_CONVERSATION_READY = false;/);
  assert.match(readFileSync(new URL('hooks/use-conversation-session.ts', SRC), 'utf8'), /const ready = AI_CONVERSATION_READY \|\| gateway\.kind === 'mock';/);
  const walk = (dir) => readdirSync(new URL(dir, SRC), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${dir}${e.name}/`) : [`${dir}${e.name}`]));
  const users = [];
  // 製品の画面と部品だけを見る（`components/` の試験は、描くために hook の偽物を名前で差し替える）
  for (const f of [...walk('app/'), ...walk('components/')].filter((name) => !name.endsWith('.test.mjs'))) {
    const text = readFileSync(new URL(f, SRC), 'utf8');
    if (/use-conversation-session/.test(text)) users.push(f);
    assert.doesNotMatch(text, /ai-conversation-runner|openConversation/, f);
  }
  assert.deepEqual(users, ['app/proplus/ai-translate.tsx']);
});

test('http：トークンの交換の上限は、会話のつなぎ直しの時だけ付ける（核の 1 回の接続の期限より短い）', async () => {
  globalThis.__tokenOptions = 'unset';
  await connect();
  assert.equal(globalThis.__tokenOptions, undefined);
  await connect({ sessionId: 'sess-0001', resumeToken: '0123456789abcdef' });
  const { maxWaitMs } = globalThis.__tokenOptions;
  const { CONVERSATION_TIMING } = await import('./ai-conversation-core.ts');
  assert.ok(maxWaitMs > 0 && maxWaitMs < CONVERSATION_TIMING.resumeAttemptMs, String(maxWaitMs));
});

// ── 独立検品（2026-12-23）の直し ──

test('http：開かないまま閉じた接続が 2 回続いた時だけ、1 度だけトークンを捨てる', async () => {
  const fail = async (resume) => (await connect(resume)).ws.drop();
  const succeed = async () => {
    const a = await connect();
    a.ws.open();
    a.ws.drop();
  };
  await succeed();
  globalThis.__forgets = 0;
  await fail(null);
  assert.equal(globalThis.__forgets, 0, '最初の開始でも 1 回では捨てない');
  await fail({ sessionId: 'sess-0001', resumeToken: '0123456789abcdef' });
  assert.equal(globalThis.__forgets, 1);
  await fail(null);
  await fail(null);
  assert.equal(globalThis.__forgets, 1, '続けて何度も捨てない');
  // 開けば認証は通っている：数え直し。開いた後の切断は数えない
  await succeed();
  await succeed();
  await fail(null);
  assert.equal(globalThis.__forgets, 1);
  await fail(null);
  assert.equal(globalThis.__forgets, 2);
  // こちらから閉じた接続は数えない
  await succeed();
  for (let i = 0; i < 3; i += 1) {
    const a = await connect();
    a.conn.close();
    a.ws.drop();
  }
  assert.equal(globalThis.__forgets, 2);
});

test('http：暗号化の無い接続を許すのは開発の時だけ', () => {
  const client = readFileSync(new URL('./ai-gateway-client.ts', import.meta.url), 'utf8');
  assert.ok(client.includes('conversationUrlFor(base, { allowInsecure: __DEV__ })'));
});

test('実行器：読み上げの停止が戻らなくても、2 秒で次へ進む', async () => {
  const w = world({ ports: { speech: { speak: async () => {}, stop: () => new Promise(() => {}) } } });
  w.runner.start('ja', 'en');
  await settle();
  await w.say('こんにちは');
  w.calls.length = 0;
  w.runner.listen('partner');
  await settle();
  w.now += 1_900;
  w.runner.tick();
  await settle();
  assert.deepEqual(w.calls, []);
  w.now += 100;
  w.runner.tick();
  await settle();
  assert.deepEqual(w.calls, ['mic:en']);
});

test('実行器：始める前に要らなくなった認識・読み上げは始めない', async () => {
  const w = world();
  w.runner.start('ja', 'en');
  await settle();
  w.runner.listen('self');
  w.runner.leave();
  await settle();
  assert.ok(!w.calls.some((c) => c.startsWith('mic:')), w.calls.join());

  let hand;
  const spoken = [];
  const gateway = {
    kind: 'mock',
    getQuota: async () => ({ ok: true, quota: { voiceRemainingMs: 1_000 }, services: { voice: true } }),
    openConversation: async (_o, h) => {
      hand = h;
      setImmediate(() => { h.onOpen(); h.onMessage(SESSION); });
      return { sendUtterance: () => true, sendSpeaking() {}, stop() {}, close() {} };
    },
  };
  const s = world({ gateway, ports: { speech: { speak: async (t) => { spoken.push(t); }, stop: async () => {} } } });
  s.runner.start('ja', 'en');
  await settle();
  await s.say('こんにちは');
  hand.onMessage({ type: 'translation', id: s.state().turn.utteranceId, text: 'hello' });
  s.runner.stopSpeech();
  await settle();
  assert.deepEqual(spoken, []);
});

test('実行器：確認の途中で離れたら、認識の確認へ進まない。背面は閉じた状態でも破棄する', async () => {
  let answer;
  let checks = 0;
  const gateway = { kind: 'mock', getQuota: () => new Promise((r) => { answer = r; }), openConversation: async () => ({ error: 'unknown' }) };
  const w = world({ gateway, ports: { checkRecognition: async (l) => { checks += 1; return { ok: true, locale: l, options: {} }; } } });
  w.runner.start('ja', 'en');
  await settle();
  w.runner.leave();
  answer({ ok: true, quota: {}, services: { voice: true } });
  await settle();
  assert.equal(checks, 0);

  const b = world();
  b.runner.start('ja', 'en');
  await settle();
  await b.say('こんにちは');
  b.calls.length = 0;
  b.runner.appState('background');
  assert.ok(b.calls.includes('abort'));
});

test('実行器：確認と読み上げの例外でも、止まったままにならない', async () => {
  const w = world({ ports: { checkRecognition: async () => { throw new Error('x'); } } });
  w.runner.start('ja', 'en');
  await settle();
  assert.equal(w.state().end.issue, 'no_language_available');
  const s = world({ ports: { speech: { speak: async () => { throw new Error('x'); }, stop: async () => {} } } });
  s.runner.start('ja', 'en');
  await settle();
  await s.say('こんにちは');
  assert.deepEqual([s.state().turn.kind, s.state().entries[0].speech], ['none', 'failed']);
});
