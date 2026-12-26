/**
 * PX-04 案B（A5）：`use-conversation-session.ts` の配線（画面の隠れ・背面・時計・声・同意）。端末の部品は偽物・中継は模擬。
 * React は react-dom を最小の偽の DOM で動かす。
 *
 * 実行: node --test src/lib/ai/ai-conversation-hook.test.mjs
 */
import assert from 'node:assert/strict';
import { createRequire, register } from 'node:module';
import { test } from 'node:test';

register('../proplus/ts-resolve-hook.mjs', import.meta.url);
register('./conversation-hook-test-hook.mjs', import.meta.url);
// 開発の Build の模擬の中継は見本の認識を使うので、端末の部品の配線は __DEV__ なしで見る（模擬の中継なら公開フラグが偽でも動く）
globalThis.__DEV__ = false;

class Node_ {
  constructor(type, name) { Object.assign(this, { nodeType: type, nodeName: name, childNodes: [], style: {} }); }
  addEventListener() {}
  removeEventListener() {}
  appendChild(c) { this.childNodes.push(c); return c; }
  removeChild() {}
  insertBefore() {}
  setAttribute() {}
}
const doc = new Node_(9, '#document');
doc.documentElement = new Node_(1, 'HTML');
doc.createElement = (name) => Object.assign(new Node_(1, name.toUpperCase()), { ownerDocument: doc, tagName: name.toUpperCase(), namespaceURI: 'http://www.w3.org/1999/xhtml' });
Object.assign(globalThis, { document: doc, window: globalThis, HTMLIFrameElement: class {}, IS_REACT_ACT_ENVIRONMENT: true, location: { protocol: 'http:', href: '' } });
doc.defaultView = globalThis;

const require = createRequire(import.meta.url);
const React = require('react');
const { createRoot } = require('react-dom/client');
const h = (globalThis.__hook = { app: 'active', appSubs: new Set(), log: [], consent: true, mic: null, Focus: React.createContext(true) });
const { useConversationSession } = await import('../../hooks/use-conversation-session.ts');
const { createMockGateway } = await import('./ai-gateway-mock.ts');

const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const act = (f) => React.act(async () => { await f?.(); await pause(0); });
/** 確かめる事がそろうまで待つ（上限つき）。`performance` の時計は、試験が `Date.now` を飛ばしても進み方が変わらない */
async function eventually(check) {
  for (const end = performance.now() + 5_000; ;) {
    try {
      return check();
    } catch (e) {
      if (performance.now() > end) throw e;
    }
    await act(() => pause(2));
  }
}

async function mount() {
  Object.assign(h, { app: 'active', log: [], consent: true, mic: null });
  const gateway = createMockGateway();
  const view = {};
  const Screen = () => { view.cur = useConversationSession({ gateway, self: 'ja', partner: 'en' }); return null; };
  const root = createRoot(doc.createElement('div'));
  view.render = (focused) => act(() => root.render(React.createElement(h.Focus.Provider, { value: focused }, React.createElement(Screen))));
  view.unmount = () => act(() => root.unmount());
  view.app = (next) => act(() => { h.app = next; for (const f of [...h.appSubs]) f(next); });
  view.say = async (side, text) => {
    const [mic, rows] = [h.mic, view.cur.state.entries.length];
    await act(() => view.cur.listen(side));
    await eventually(() => assert.notEqual(h.mic, mic));
    await act(() => { h.mic.onFinal(text); view.cur.doneTalking(); });
    await eventually(() => {
      assert.equal(view.cur.state.entries.length, rows + 1);
      assert.ok(!['mic', 'translating'].includes(view.cur.state.turn.kind), view.cur.state.turn.kind);
      // 偽の読み上げは終わらないので、読み上げが始まるか、読まないと決まるまで
      if (view.cur.state.turn.kind === 'speaking') assert.ok(h.log.some((l) => l.startsWith('speak')), h.log.join());
      else assert.notEqual(view.cur.state.entries.at(-1).speech, 'pending');
    });
  };
  await view.render(true);
  await act(() => view.cur.start('ja', 'en'));
  await eventually(() => assert.equal(view.cur.state.link, 'active'));
  return view;
}

test('始める → 読み上げる。声の無い言語は、別の言語の声で読まない', async () => {
  const v = await mount();
  assert.equal(v.cur.state.link, 'active');
  await v.say('self', 'こんにちは');
  assert.ok(h.log.includes('speak en-US'), h.log.join());
  h.log.length = 0;
  await v.say('partner', 'hello');
  assert.equal(v.cur.state.entries.at(-1).speech, 'no_voice');
  assert.ok(!h.log.some((l) => l.startsWith('speak')), h.log.join());
  await v.unmount();
});

test('画面が隠れたら、認識を破棄して終える', async () => {
  const v = await mount();
  await act(() => v.cur.listen('self'));
  h.log.length = 0;
  await v.render(false);
  assert.deepEqual([v.cur.state.link, v.cur.state.end.reason], ['ended', 'left']);
  assert.ok(h.log.includes('abort'));
  await v.unmount();
  assert.equal(h.appSubs.size, 0);
});

test('背面に回ったら終える。inactive は聞くのを止めるだけ', async () => {
  const v = await mount();
  await act(() => v.cur.listen('self'));
  await v.app('inactive');
  assert.deepEqual([v.cur.state.link, v.cur.state.turn.kind, v.cur.state.notice], ['active', 'none', 'interrupted']);
  await v.app('background');
  assert.deepEqual([v.cur.state.link, v.cur.state.end.reason], ['ended', 'background']);
  await v.unmount();
});

test('時計を回す（無音で区切る）。端末の日時が飛んでも期限は変わらない', async () => {
  const real = Date.now;
  let jumped = 0;
  // 実行器を作る前に差し替える（作る時に `Date.now` をつかんだ物も、後の時刻の飛びを受ける）
  Date.now = () => real() + jumped;
  try {
    const v = await mount();
    jumped = 3_600_000;
    // 時刻が飛んだ後に時計の 1 回分が回るのを待つ（起きない事を見る）
    await act(() => pause(400));
    assert.equal(v.cur.state.link, 'active');
    await act(() => v.cur.listen('self'));
    await eventually(() => assert.ok(h.mic));
    await act(() => h.mic.onFinal('こんにちは'));
    await eventually(() => assert.deepEqual([h.log.includes('mic-stop'), v.cur.state.entries.length], [true, 1]));
    await v.unmount();
  } finally {
    Date.now = real;
  }
});

test('同意が無ければ始めない', async () => {
  Object.assign(h, { app: 'active', log: [] });
  const gateway = createMockGateway();
  let cur;
  const Screen = () => { cur = useConversationSession({ gateway, self: 'ja', partner: 'en' }); return null; };
  const root = createRoot(doc.createElement('div'));
  await act(() => root.render(React.createElement(Screen)));
  h.consent = false;
  await act(() => cur.start('ja', 'en'));
  await eventually(() => assert.deepEqual([cur.state.link, cur.state.end?.code], ['ended', 'consent_required']));
  await act(() => root.unmount());
});

/** 選んだ組・中継の種類を変えて描く */
function host(gateway) {
  const view = {};
  const Screen = ({ self, partner }) => { view.cur = useConversationSession({ gateway, self, partner }); return null; };
  const root = createRoot(doc.createElement('div'));
  view.render = (self, partner, focused = true) => act(() => root.render(React.createElement(h.Focus.Provider, { value: focused }, React.createElement(Screen, { self, partner }))));
  view.unmount = () => act(() => root.unmount());
  return view;
}

function deferredChecks() {
  const waits = [];
  h.check = (language) => new Promise((resolve) => waits.push({ language, resolve: (reason) => resolve(reason ? { ok: false, reason } : { ok: true }) }));
  return waits;
}

test('H-1 始める前の確認：途中は null。言語を替えた後に届いた前の答えは使わない。認識も許可も始めない', async () => {
  Object.assign(h, { app: 'active', log: [] });
  const waits = deferredChecks();
  const v = host(createMockGateway());
  await v.render('ja', 'en');
  assert.equal(v.cur.availability, null);
  await v.render('ja', 'ko');
  assert.deepEqual(waits.map((w) => w.language), ['ja', 'en', 'ja', 'ko']);
  await act(() => { waits[2].resolve(null); waits[3].resolve('on_device_unsupported'); });
  assert.deepEqual(v.cur.availability, { self: null, partner: 'on_device_unsupported' });
  await act(() => { waits[0].resolve('on_device_unverified'); waits[1].resolve(null); });
  assert.deepEqual(v.cur.availability, { self: null, partner: 'on_device_unsupported' });
  assert.deepEqual(h.log, []);
  h.check = null;
  await v.unmount();
});

test('H-2 画面を離れた後の答えは使わず、戻ったら確かめ直す', async () => {
  Object.assign(h, { app: 'active', log: [] });
  const waits = deferredChecks();
  const v = host(createMockGateway());
  await v.render('ja', 'en');
  await v.render('ja', 'en', false);
  await act(() => { waits[0].resolve(null); waits[1].resolve(null); });
  assert.equal(v.cur.availability, null);
  await v.render('ja', 'en', true);
  assert.equal(waits.length, 4);
  await act(() => { waits[2].resolve(null); waits[3].resolve(null); });
  assert.deepEqual(v.cur.availability, { self: null, partner: null });
  h.check = null;
  await v.unmount();
});

test('H-3 公開フラグが偽：模擬でない中継では、確認も開始もしない', async () => {
  Object.assign(h, { app: 'active', log: [], consent: true });
  let checks = 0;
  h.check = async () => { checks += 1; return { ok: true }; };
  const gateway = { ...createMockGateway(), kind: 'http' };
  const v = host(gateway);
  await v.render('ja', 'en');
  assert.deepEqual([v.cur.ready, v.cur.availability, checks], [false, null, 0]);
  await act(() => v.cur.start('ja', 'en'));
  assert.deepEqual([v.cur.state.link, v.cur.state.end.issue], ['ended', 'disabled']);
  h.check = null;
  await v.unmount();
});

test('H-4 開発の Build の模擬の中継：見本の認識で始まり、端末の認識・マイクの許可を使わない', async () => {
  globalThis.__DEV__ = true;
  try {
    Object.assign(h, { app: 'active', log: [], consent: true, mic: null });
    const v = host(createMockGateway());
    await v.render('ja', 'en');
    assert.deepEqual([v.cur.devSample, v.cur.ready], [true, true]);
    await act(() => v.cur.start('ja', 'en'));
    await eventually(() => assert.equal(v.cur.state.link, 'active'));
    await act(() => v.cur.listen('self'));
    await eventually(() => assert.ok((v.cur.state.turn.interim || v.cur.state.turn.final)?.endsWith('station')));
    await act(() => v.cur.doneTalking());
    await eventually(() => assert.ok(v.cur.state.entries[0]?.text.startsWith('[sample:ja]'), v.cur.state.entries[0]?.text));
    assert.equal(h.mic, null);
    await v.unmount();
  } finally {
    globalThis.__DEV__ = false;
  }
});

// ─── 75：始める時の許可（マイクの後に音声認識） ──────────────────────────────

/** 「始める」まで進めて、許可の答え（`perm`）ごとの、聞いた順と中継の呼び出しを返す */
async function startWith(perm) {
  Object.assign(h, { app: 'active', log: [], consent: true, mic: null, asked: [], perm });
  const gateway = createMockGateway();
  const relay = [];
  const open = gateway.openConversation.bind(gateway);
  gateway.openConversation = (...a) => { relay.push('open'); return open(...a); };
  const view = {};
  const Screen = () => { view.cur = useConversationSession({ gateway, self: 'ja', partner: 'en' }); return null; };
  const root = createRoot(doc.createElement('div'));
  await act(() => root.render(React.createElement(h.Focus.Provider, { value: true }, React.createElement(Screen))));
  const before = [...h.asked];
  await act(() => view.cur.start('ja', 'en'));
  await eventually(() => assert.ok(['active', 'ended'].includes(view.cur.state.link), view.cur.state.link));
  const out = { before, asked: h.asked, relay: relay.length, link: view.cur.state.link, issue: view.cur.state.end?.issue };
  await act(() => root.unmount());
  Object.assign(h, { asked: undefined, perm: undefined });
  return out;
}

test('75：始める前は聞かない。押すと、マイク → 音声認識の順に聞いて、つなぐ', async () => {
  assert.deepEqual(await startWith({ speechState: false }), { before: [], asked: ['mic', 'speechState', 'speech'], relay: 1, link: 'active', issue: undefined });
});

test('75：音声認識が許可済みなら、重ねて求めない', async () => {
  assert.deepEqual((await startWith({})).asked, ['mic', 'speechState']);
});

test('75：どちらか 1 つを断られたら（設定で切った・制限も同じ答え）、中継を呼ばずに終える', async () => {
  const mic = await startWith({ mic: false });
  assert.deepEqual([mic.asked, mic.relay, mic.link, mic.issue], [['mic'], 0, 'ended', 'mic_denied']);
  const speech = await startWith({ speechState: false, speech: false });
  assert.deepEqual([speech.asked, speech.relay, speech.link, speech.issue], [['mic', 'speechState', 'speech'], 0, 'ended', 'mic_denied']);
});

test('75：マイクの窓の間に要らなくなったら（離れた・背面・終了・時間切れ）、音声認識の窓を出さず、中継も呼ばない', async () => {
  const real = performance.now.bind(performance);
  const roads = {
    leave: (view, render) => render(false),
    background: () => act(() => { h.app = 'background'; for (const f of [...h.appSubs]) f('background'); }),
    end: (view) => act(() => view.cur.end()),
    timeout: async () => { performance.now = () => real() + 121_000; await act(() => pause(600)); },
  };
  for (const [road, go] of Object.entries(roads)) {
    let release;
    Object.assign(h, { app: 'active', log: [], consent: true, mic: null, asked: [], perm: { speechState: false }, hold: { mic: new Promise((r) => { release = r; }) } });
    const gateway = createMockGateway();
    let relay = 0;
    const open = gateway.openConversation.bind(gateway);
    gateway.openConversation = (...a) => { relay += 1; return open(...a); };
    const view = {};
    const Screen = () => { view.cur = useConversationSession({ gateway, self: 'ja', partner: 'en' }); return null; };
    const root = createRoot(doc.createElement('div'));
    const render = (focused) => act(() => root.render(React.createElement(h.Focus.Provider, { value: focused }, React.createElement(Screen))));
    try {
      await render(true);
      await act(() => view.cur.start('ja', 'en'));
      await eventually(() => assert.ok(h.asked.includes('mic'), h.asked.join()));
      await go(view, render);
      assert.equal(view.cur.state.link, 'ended', road);
      await act(() => { release(); });
      await act(() => pause(10));
      assert.deepEqual([h.asked.filter((n) => n === 'speech').length, relay], [0, 0], road);
    } finally {
      performance.now = real;
      await act(() => root.unmount());
      Object.assign(h, { app: 'active', asked: undefined, perm: undefined, hold: undefined });
    }
  }
});

test('75：許可の確認が例外になったら、許可扱いにしない', async () => {
  for (const perm of [{ mic: 'throw' }, { speechState: 'throw' }, { speechState: false, speech: 'throw' }]) {
    const out = await startWith(perm);
    assert.deepEqual([out.relay, out.link, out.issue], [0, 'ended', 'audio_unavailable'], JSON.stringify(perm));
  }
});
