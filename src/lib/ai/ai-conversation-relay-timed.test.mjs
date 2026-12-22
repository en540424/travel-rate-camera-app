/**
 * PX-04 案B：アプリの会話の口（本物の HTTP の口＋実行器）と、中継の実物（口・台帳）を、時計を進めながらつなぐ結合の試験。
 * 通信は偽物（遅れ・圏外・片側だけの切れを作る）。本物の中継・事業者へは通信しない。中継の repo がこの PC に無ければ飛ばす。
 *
 * 実行: node --test src/lib/ai/ai-conversation-relay-timed.test.mjs
 */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';

register('../proplus/ts-resolve-hook.mjs', import.meta.url);
register('./gateway-client-test-hook.mjs', import.meta.url);
globalThis.__DEV__ = false;

const { createConversationRunner } = await import('./ai-conversation-runner.ts');
const { getAiGateway } = await import('./ai-gateway-client.ts');

const RELAY_ROOT = 'C:/Users/envie/tabirate-ai-gateway-claude';
const skip = existsSync(`${RELAY_ROOT}/src/api/conversation.mjs`) ? false : '中継の repo が無い';
const relayUrl = (p) => pathToFileURL(`${RELAY_ROOT}/${p}`).href;
const settle = async (n) => { for (let i = 0; i < n; i += 1) await new Promise((r) => setImmediate(r)); };

async function rig({ config = {}, translateMs = 300, latency = 40, speechMs = 1_000 } = {}) {
  const H = await import(relayUrl('test/helpers/gateway.mjs'));
  const { createWorld } = await import(relayUrl('test/helpers/world.mjs'));
  const w0 = createWorld({ config });
  const now = () => w0.now();
  const t0 = now();
  const pending = new Map();
  let id = 0;
  const later = (fn, ms, every = null) => { pending.set(++id, { fn, at: now() + ms, every }); return id; };
  const timers = { setTimeout: (fn, ms) => later(fn, ms), clearTimeout: (k) => pending.delete(k), setInterval: (fn, ms) => later(fn, ms, ms), clearInterval: (k) => pending.delete(k) };
  const fire = () => {
    for (const [k, t] of [...pending]) {
      if (!pending.has(k) || t.at > now()) continue;
      if (t.every) t.at += t.every;
      else pending.delete(k);
      t.fn();
    }
  };
  const x = { w0, net: 'up', sockets: [], downDelay: () => 0, finished: [], t: () => now() - t0 };
  const accept = () => {
    const s = {
      message: [], closers: [], relayClosed: false, app: null, lastDown: 0,
      send(d) {
        if (s.relayClosed) throw new Error('closed');
        if (s.half || x.net !== 'up') return;
        s.lastDown = Math.max(s.lastDown, now() + latency + x.downDelay(JSON.parse(d)));
        later(() => { if (!s.half && s.app.readyState === 1) s.app.onmessage({ data: d }); }, s.lastDown - now());
      },
      close() {
        s.relayClosed = true;
        s.lastDown = Math.max(s.lastDown, now() + latency);
        later(() => { if (!s.half && s.app.readyState !== 3) { s.app.readyState = 3; s.app.onclose(); } }, s.lastDown - now());
      },
      onMessage(fn) { s.message.push(fn); },
      onClose(fn) { s.closers.push(fn); },
      gone() { if (!s.relayClosed) { s.relayClosed = true; for (const fn of s.closers) fn(); } },
    };
    x.sockets.push(s);
    return { response: new Response(null, { status: 200 }), socket: s };
  };
  const g = await H.setupGateway({
    conversationEnabled: true, world: w0, acceptWebSocket: accept, timers, users: { 'user-test': {} }, textConsentVersions: [1],
    text: { calls: [], async translate(req) { await new Promise((r) => later(r, translateMs)); return { ok: true, text: `[${req.target}] ok`, usage: { input_text_tokens: 60, output_text_tokens: 40 } }; } },
  });
  const bearer = H.authHeaders('user-test');
  globalThis.__token = { ok: true, token: new Headers(bearer).get('authorization').replace(/^Bearer /, '') };
  globalThis.fetch = async (url, init) => g.gateway.fetch(H.withCf(new Request(url.replace('https://relay.test', H.BASE), init)));
  globalThis.WebSocket = class {
    static OPEN = 1;
    constructor(url, _p, { headers }) {
      this.readyState = 0;
      if (x.net !== 'up') { later(() => { if (this.readyState !== 3) { this.readyState = 3; this.onclose(); } }, 20); return; }
      void g.gateway.fetch(H.withCf(new Request(url.replace('wss://relay.test', H.BASE), { headers: { upgrade: 'websocket', ...headers } }))).then((res) => {
        if (res.status !== 200) { this.readyState = 3; this.onclose(); return; }
        this.relay = x.sockets.at(-1);
        this.relay.app = this;
        if (this.readyState === 3) { this.relay.gone(); return; }
        this.readyState = 1;
        this.onopen();
      });
    }
    send(d) {
      const s = this.relay;
      if (s.half || x.net !== 'up') return;
      later(() => { if (!s.relayClosed) for (const fn of s.message) fn(d); }, latency);
    }
    close() {
      const was = this.readyState;
      this.readyState = 3;
      const s = this.relay;
      if (was !== 3 && s && !s.half && x.net === 'up') later(() => s.gone(), latency);
    }
  };
  x.cut = () => { const s = x.sockets.at(-1); s.gone(); s.half = true; s.app.readyState = 3; s.app.onclose(); };
  x.halfOpen = () => { x.sockets.at(-1).half = true; };
  const http = getAiGateway();
  x.runner = createConversationRunner({
    gateway: { kind: 'http', getQuota: () => http.getQuota(), openConversation: (o, h) => http.openConversation(o, h) },
    enabled: true, now, randomId: () => 'seed', hasConsent: async () => true,
    checkRecognition: async (l) => ({ ok: true, locale: l, options: {} }), requestMicPermission: async () => 'granted',
    recognition: {
      async start(l, cb) { x.mic = cb; return { ok: true, locale: l }; },
      async stop() { const m = x.mic; later(() => { if (x.mic === m) { x.mic = null; m?.onEnd(); } }, 100); },
      async abort() { x.mic = null; },
    },
    speech: {
      async speak(_t, _l, _w, done) { x.speaking = done; later(() => { if (x.speaking === done) { x.speaking = null; x.finished.push(x.t()); done(null); } }, speechMs); },
      async stop() { x.speaking = null; },
    },
  });
  x.go = async (ms, step = 50, until = () => false) => {
    for (let t = 0; t < ms && !until(); t += step) {
      w0.advance(step);
      fire();
      await settle(3);
      w0.fireAlarms();
      if (x.t() % 250 === 0) x.runner.tick();
      await settle(2);
    }
  };
  x.s = () => x.runner.getState();
  x.start = async () => { x.runner.start('ja', 'en'); await x.go(12_000, 50, () => ['active', 'ended'].includes(x.s().link)); };
  x.say = async () => { x.runner.listen('self'); await x.go(100); x.mic?.onFinal('こんにちは'); x.runner.doneTalking(); await x.go(150); };
  x.sessions = () => [...w0.ledgers.values()].flatMap((e) => e.rows('SELECT state, resume_count FROM sessions'));
  return x;
}

test('5 分の区切り：読み上げ中なら読み終えてから終える。種類は session・60 秒前に予告', { skip }, async () => {
  const x = await rig({ speechMs: 8_000 });
  await x.start();
  while (x.t() < 283_000 && x.s().link === 'active') { await x.say(); await x.go(8_800); }
  assert.equal(x.s().sessionEndingSoon, true);
  await x.go(292_000 - x.t());
  await x.say();
  const before = x.finished.length;
  await x.go(20_000);
  assert.deepEqual([x.s().link, x.s().end.reason, x.s().end.limit, x.s().entries.at(-1).speech], ['ended', 'limit', 'session', 'spoken']);
  assert.equal(x.finished.length, before + 1);
});

test('月の枠・放置・停止スイッチ', { skip }, async () => {
  const month = await rig({ config: { quota_user_ms: { paid: 40_000, trial: 40_000 } }, speechMs: 4_000 });
  await month.start();
  for (let i = 0; i < 9 && month.s().link === 'active'; i += 1) { await month.say(); await month.go(5_000); }
  await month.go(8_000);
  assert.deepEqual([month.s().end.reason, month.s().end.limit, month.s().entries.at(-1).speech], ['limit', 'month', 'spoken']);
  month.runner.reset();
  await month.start();
  assert.equal(month.s().end.code, 'quota_exceeded');

  const idle = await rig();
  await idle.start();
  await idle.go(70_000);
  assert.deepEqual([idle.s().link, idle.s().end.reason], ['ended', 'idle']);

  const kill = await rig();
  await kill.start();
  await kill.say();
  await kill.go(2_000);
  kill.w0.glob.core.setSwitch({ scope: 'feature:text', stopped: true });
  await kill.go(15_000);
  assert.deepEqual([kill.s().link, kill.s().end.reason], ['ended', 'kill_switch']);
});

test('圏外は 18 秒まで戻れる。28 秒は終える。再開の数は中継の上限を超えない', { skip }, async () => {
  for (const [sec, link] of [[18, 'active'], [28, 'ended']]) {
    const x = await rig();
    await x.start();
    x.net = 'down';
    x.cut();
    await x.go(sec * 1_000);
    x.net = 'up';
    await x.go(12_000);
    assert.equal(x.s().link, link, `${sec}s ${JSON.stringify(x.s().end)}`);
  }
  const many = await rig();
  await many.start();
  let drops = 0;
  for (; drops < 9 && many.s().link === 'active'; drops += 1) { many.cut(); await many.go(4_000); }
  assert.equal(many.sessions()[0].resume_count, 6);
  assert.equal(many.s().resumeCount, 6);
  assert.equal(many.s().link, 'ended');
});

test('遅い返事（再開の返事が 15 秒）でも戻る。気づかない切断は、訳の待ち切れから再開する', { skip }, async () => {
  const slow = await rig();
  await slow.start();
  let first = true;
  slow.downDelay = (m) => (m.type === 'session' && first ? ((first = false), 15_000) : 0);
  slow.cut();
  await slow.go(20_000);
  assert.deepEqual([slow.s().link, slow.sessions()[0].resume_count], ['active', 1]);

  const half = await rig();
  await half.start();
  await half.say();
  await half.go(3_000);
  half.halfOpen();
  await half.go(1_000);
  await half.say();
  await half.go(30_000, 50, () => half.s().link === 'active' && half.sockets.length > 1);
  assert.deepEqual([half.s().link, half.s().entries.map((e) => e.status)], ['active', ['done', 'lost']]);
  await half.go(2_000);
  await half.say();
  await half.go(3_000);
  assert.equal(half.s().entries.at(-1).status, 'done');
});
