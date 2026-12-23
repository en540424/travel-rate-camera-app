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
globalThis.__DEV__ = true;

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

const pause = (ms = 15) => new Promise((r) => setTimeout(r, ms));
const act = (f) => React.act(async () => { await f?.(); await pause(); });

async function mount() {
  Object.assign(h, { app: 'active', log: [], consent: true, mic: null });
  const gateway = createMockGateway();
  const view = {};
  const Screen = () => { view.cur = useConversationSession({ gateway }); return null; };
  const root = createRoot(doc.createElement('div'));
  view.render = (focused) => act(() => root.render(React.createElement(h.Focus.Provider, { value: focused }, React.createElement(Screen))));
  view.unmount = () => act(() => root.unmount());
  view.app = (next) => act(() => { h.app = next; for (const f of [...h.appSubs]) f(next); });
  view.say = async (side, text) => {
    await act(() => view.cur.listen(side));
    await act(() => { h.mic.onFinal(text); view.cur.doneTalking(); });
  };
  await view.render(true);
  await act(() => view.cur.start('ja', 'en'));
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
    await act(() => pause(400));
    assert.equal(v.cur.state.link, 'active');
    await act(() => v.cur.listen('self'));
    await act(() => h.mic.onFinal('こんにちは'));
    await act(() => pause(2_300));
    assert.ok(h.log.includes('mic-stop'), h.log.join());
    assert.equal(v.cur.state.entries.length, 1);
    await v.unmount();
  } finally {
    Date.now = real;
  }
});

test('同意が無ければ始めない', async () => {
  Object.assign(h, { app: 'active', log: [] });
  const gateway = createMockGateway();
  let cur;
  const Screen = () => { cur = useConversationSession({ gateway }); return null; };
  const root = createRoot(doc.createElement('div'));
  await act(() => root.render(React.createElement(Screen)));
  h.consent = false;
  await act(() => cur.start('ja', 'en'));
  assert.deepEqual([cur.state.link, cur.state.end.code], ['ended', 'consent_required']);
  await act(() => root.unmount());
});
