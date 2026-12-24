/**
 * PX-04 案B（A6）：AI 翻訳の画面と会話の節を、偽の端末の部品と偽の中継で描く（押した先・`disabled`・出る行）。
 *
 * 実行: node --test src/lib/ai/ai-conversation-render.test.mjs
 */
import assert from 'node:assert/strict';
import { createRequire, register } from 'node:module';
import { afterEach, test } from 'node:test';

register('../proplus/ts-resolve-hook.mjs', import.meta.url);
register('./ai-conversation-render-kit.test.mjs', import.meta.url);
globalThis.__DEV__ = false;

// react-dom が要る最小の DOM（描く中身は持たない）
class Node_ { constructor(type, name) { Object.assign(this, { nodeType: type, nodeName: name, childNodes: [], style: {} }); } addEventListener() {} removeEventListener() {} appendChild(c) { this.childNodes.push(c); return c; } removeChild() {} insertBefore() {} setAttribute() {} }
const doc = new Node_(9, '#document');
doc.documentElement = new Node_(1, 'HTML');
doc.createElement = (name) => Object.assign(new Node_(1, name.toUpperCase()), { ownerDocument: doc, tagName: name.toUpperCase(), namespaceURI: 'http://www.w3.org/1999/xhtml' });
doc.createTextNode = (x) => Object.assign(new Node_(3, '#text'), { nodeValue: x, ownerDocument: doc });
Object.assign(globalThis, { document: doc, window: globalThis, HTMLIFrameElement: class {}, IS_REACT_ACT_ENVIRONMENT: true, location: { protocol: 'http:', href: '' } });
doc.defaultView = globalThis;

const require = createRequire(import.meta.url);
const React = require('react');
const { createRoot } = require('react-dom/client');
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');
const { createTranslator } = await import('../../i18n/i18n-core.ts');
const { describeAiError } = await import('./ai-translation-core.ts');
const t = createTranslator(DICTIONARIES, 'ja');
const h = (globalThis.__hook = { t, Focus: React.createContext(true) });
const { default: Screen } = await import('../../app/proplus/ai-translate.tsx');

const SESSION = { type: 'session', session_id: 'sess-0001', resume_token: '0123456789abcdef', provisional: false };
const act = (f) => React.act(async () => { await f?.(); await new Promise((r) => setTimeout(r, 0)); });
/** 確かめる事がそろうまで待つ（上限つき。そろわなければ最後の失敗を投げる） */
async function eventually(check) {
  for (const end = performance.now() + 5_000; ;) {
    try {
      return check();
    } catch (e) {
      if (performance.now() > end) throw e;
    }
    await React.act(() => new Promise((r) => setTimeout(r, 2)));
  }
}

/** 手で動かす中継 */
function relay() {
  const g = {
    kind: 'mock', left: 3_600_000, calls: 0, answer: null, sockets: [],
    ok: () => ({ ok: true, quota: { textRemaining: 9, textLimit: 10, voiceRemainingMs: g.left, voiceLimitMs: 3_600_000, periodEnd: '2027-01-15T00:00:00.000Z', trial: false }, services: { text: true, voice: true } }),
    getQuota: () => { g.calls += 1; return Promise.resolve(g.answer ? g.answer() : g.ok()); },
    translateText: async () => ({ ok: true, translation: 'x', quota: {} }),
    openConversation: async (_o, handlers) => {
      const c = { handlers, sent: [], stopped: 0 };
      g.sockets.push(c);
      setTimeout(() => { handlers.onOpen(); handlers.onMessage(SESSION); }, 0);
      return { sendUtterance: (u) => { c.sent.push(u); return true; }, sendSpeaking() {}, stop() { c.stopped += 1; }, close() {} };
    },
  };
  return g;
}

let mounted = null;
afterEach(async () => {
  if (mounted) await act(() => mounted.unmount());
  mounted = null;
  globalThis.__DEV__ = false;
});

async function mount(patch = {}) {
  Object.assign(h, { app: 'active', appSubs: new Set(), accessSubs: new Set(), access: 'full', log: [], consent: true, mic: null, gateway: relay(), check: (l) => ({ ok: true, locale: l, options: {} }) }, patch);
  const root = createRoot(doc.createElement('div'));
  mounted = root;
  let focused = true;
  const draw = () => act(() => root.render(React.createElement(h.Focus.Provider, { value: focused }, React.createElement(Screen))));
  await draw();
  const find = (name) => { const out = []; const walk = (f) => { for (; f; f = f.sibling) { if (f.type?.displayName === name) out.push(f.memoizedProps); walk(f.child); } }; walk(root._internalRoot.current.child); return out; };
  const text = (c) => (Array.isArray(c) ? c.map(text).join('') : typeof c === 'string' || typeof c === 'number' ? String(c) : '');
  const buttons = () => [
    ...['PrimaryButton', 'SecondaryButton', 'GhostButton'].flatMap((n) => find(n).map((p) => ({ title: p.title, disabled: Boolean(p.disabled), onPress: p.onPress }))),
    ...find('Pressable').map((p) => ({ title: text(p.children?.props?.children), disabled: Boolean(p.disabled), onPress: p.onPress })),
  ];
  const button = (title) => {
    const b = buttons().find((x) => x.title === title);
    assert.ok(b, `ボタン「${title}」が無い：${buttons().map((x) => x.title).join('|')}`);
    return b;
  };
  const press = async (title) => {
    await eventually(() => assert.equal(button(title).disabled, false, `「${title}」は押せない`));
    await act(() => button(title).onPress());
  };
  const lines = () => [...find('ThemedText'), ...find('Notice')].map((p) => text(p.children)).filter(Boolean);
  const has = (part) => lines().some((l) => l.includes(part));
  const socket = () => h.gateway.sockets.at(-1);
  // 中継の知らせは、接続が開いて画面が通訳中になってから送る
  const connected = () => eventually(() => button(t('aiTranslate.conv.talk', { language: '英語' })));
  // 始める前の確認（言語の可否と残量）がそろうまで
  await eventually(() => {
    assert.ok(!has(t('aiTranslate.conv.language.checking')));
    if (h.consent && h.access === 'full') assert.ok(h.gateway.calls > 0);
  });
  return {
    button, buttons, press, lines, has, socket,
    focus: (value) => { focused = value; return draw(); },
    connected,
    type: (value) => find('FormInput')[0].onChangeText(value),
    typed: () => find('FormInput')[0].value,
    server: async (m) => { await connected(); await act(() => socket().handlers.onMessage(m)); },
    drop: async () => { await connected(); await act(() => socket().handlers.onClosed()); },
    say: async (side, words) => {
      const before = h.mic;
      await press(`${side}で話す`);
      await eventually(() => assert.notEqual(h.mic, before));
      await act(() => h.mic.onFinal(words));
      await press(t('aiTranslate.conv.done'));
    },
    reply: async () => {
      await eventually(() => assert.ok(socket().sent.length > 0));
      await act(() => socket().handlers.onMessage({ type: 'translation', id: socket().sent.at(-1).id, text: 'hello' }));
    },
    app: (value) => act(() => { h.app = value; for (const f of [...h.appSubs]) f(value); }),
    access: (value) => act(() => { h.access = value; for (const f of [...h.accessSubs]) f(); }),
  };
}
const START = t('aiTranslate.voice.start');
const END = t('aiTranslate.voice.stop');
const RETRY = t('aiTranslate.recovery.retry');
const voiceLines = (s) => s.lines().filter((l) => l.includes('音声 '));

test('N-1 始める前の門：同意が無ければ始めるボタンは押せない。権利が無ければ残量を照会しない', async () => {
  const s = await mount({ consent: false });
  assert.equal(s.button(START).disabled, true);
  await act(() => mounted.unmount());
  const locked = await mount({ access: 'read_only' });
  assert.equal(h.gateway.calls, 0);
  assert.equal(locked.button(START).disabled, true);
});

test('N-2 話すボタン：押した側の言語で聞く。聞いている側は押せない。話し終わるは認識を止めるだけ。行と状態を描く', async () => {
  const s = await mount();
  await s.press(START);
  await s.press('英語で話す');
  await eventually(() => assert.deepEqual(h.log, ['mic en']));
  assert.equal(s.button('英語で話す').disabled, true);
  assert.equal(s.button('日本語で話す').disabled, false);
  await act(() => h.mic.onFinal('where'));
  await s.press(t('aiTranslate.conv.done'));
  await eventually(() => assert.deepEqual([h.log, s.socket().stopped, s.socket().sent.length], [['mic en', 'mic-stop'], 0, 1]));
  await s.drop();
  assert.ok(s.has(t('aiTranslate.conv.row.lost')), 'lost の行の状態');
  assert.equal(s.button('英語で話す').disabled, true, 'つなぎ直しの間は押せない');
});

test('N-3 終了は終了の印を送り、終了中は押せない。最後の訳が来るまで残す', async () => {
  const s = await mount();
  await s.press(START);
  await s.say('日本語', 'こんにちは');
  await s.press(END);
  assert.equal(s.socket().stopped, 1);
  assert.equal(s.button(END).disabled, true);
});

test('N-4 使えない言語の行を描く。確かめる時の例外は「確かめられない」で、始められない', async () => {
  const s = await mount({ check: () => { throw new Error('x'); } });
  assert.equal(s.lines().filter((l) => l.includes('確かめられませんでした')).length, 2);
  assert.equal(s.button(START).disabled, true);
});

test('N-5 復元のボタンは購入の復元の画面へ', async () => {
  const s = await mount();
  await s.press(START);
  await s.server({ type: 'error', code: 'not_entitled' });
  await s.press(t('plan.restore'));
  assert.deepEqual(h.log, ['push /purchase-restore']);
});

test('N-6 開発の Build の模擬の中継では「見本の声」を出す', async () => {
  globalThis.__DEV__ = true;
  const s = await mount();
  assert.ok(s.has(t('aiTranslate.conv.devSample')));
});

test('F-1 音声の残り：会話を始めたら出さない。終わった後に届いた答えだけで出す。失敗なら分からないままで、画面に戻ると取り直す', async () => {
  const s = await mount();
  assert.ok(voiceLines(s).some((l) => l.includes('60分')), voiceLines(s).join());
  await s.press(START);
  assert.deepEqual(voiceLines(s), []);
  h.gateway.answer = () => ({ ok: false, code: 'offline' });
  await s.server({ type: 'closed', reason: 'idle' });
  assert.deepEqual(voiceLines(s), [], '前の値を出さない');
  h.gateway.answer = null;
  h.gateway.left = 1_200_000;
  await s.focus(false);
  await s.focus(true);
  assert.ok(voiceLines(s).every((l) => l.includes('20分')) && voiceLines(s).length > 0, voiceLines(s).join());
});

test('F-1b 後から始めた照会の答えだけを使う', async () => {
  const s = await mount();
  await s.press(START);
  const waiting = [];
  h.gateway.answer = () => new Promise((resolve) => waiting.push(resolve));
  await s.server({ type: 'closed', reason: 'idle' });
  h.gateway.answer = null;
  await s.press(START);
  h.gateway.answer = () => new Promise((resolve) => waiting.push(resolve));
  await s.server({ type: 'closed', reason: 'idle' });
  assert.equal(waiting.length, 2);
  const [first, second] = waiting;
  h.gateway.left = 600_000;
  const late = h.gateway.ok();
  h.gateway.left = 3_000_000;
  const stale = h.gateway.ok();
  await act(() => second(late));
  await act(() => first(stale));
  assert.ok(voiceLines(s).length > 0 && voiceLines(s).every((l) => l.includes('10分')), voiceLines(s).join());
});

test('F-1c 同じ回の後でも、先に始めた照会の遅い答えは使わない', async () => {
  const s = await mount();
  await s.press(START);
  const waiting = [];
  h.gateway.answer = () => new Promise((resolve) => waiting.push(resolve));
  await s.server({ type: 'closed', reason: 'idle' });
  await s.focus(false);
  await s.focus(true);
  assert.equal(waiting.length, 2);
  h.gateway.left = 600_000;
  await act(() => waiting[1](h.gateway.ok()));
  h.gateway.left = 3_000_000;
  await act(() => waiting[0](h.gateway.ok()));
  assert.ok(voiceLines(s).length > 0 && voiceLines(s).every((l) => l.includes('10分')), voiceLines(s).join());
});

test('F-2 終わった後も使えない側を重ね、確かめ直して使えれば外す（F-15 前面に戻った時）', async () => {
  const s = await mount();
  await s.press(START);
  await s.press('英語で話す');
  await eventually(() => assert.ok(h.mic));
  const first = h.mic;
  await act(() => first.onError('language_not_supported'));
  await act(() => first.onEnd());
  await s.press('日本語で話す');
  await eventually(() => assert.notEqual(h.mic, first));
  await act(() => h.mic.onError('language_not_supported'));
  assert.ok(s.has(t('aiTranslate.conv.issue.languagesLost')));
  assert.equal(s.button(START).disabled, true);
  await s.app('background');
  await s.app('active');
  assert.equal(s.button(START).disabled, false, s.lines().join(' / '));
});

test('F-4 「もう一度」は始めるのと同じで、前の行を残す。画面を離れたら行は消える', async () => {
  const s = await mount();
  await s.press(START);
  await s.say('日本語', '大事な文');
  await s.reply();
  await s.server({ type: 'error', code: 'provider_error' });
  await s.press(RETRY);
  assert.equal(h.gateway.sockets.length, 2);
  assert.ok(s.has('大事な文'));
  await s.focus(false);
  await s.focus(true);
  assert.ok(!s.has('大事な文'));
});

test('F-16 会話の途中で権利が無くなったら終える', async () => {
  const s = await mount();
  await s.press(START);
  await s.access('read_only');
  assert.equal(s.socket().stopped, 1);
  assert.ok(s.has(t('aiTranslation.error.notEntitled')));
});

const translateButton = t('aiTranslate.text.translate');
const is60 = (s) => assert.ok(voiceLines(s).length > 0 && voiceLines(s).every((l) => l.includes('60分00秒')), voiceLines(s).join());

test('G-1 会話の後は、画面へ戻った時・前面に戻った時に取り直す。会話をしていなければ増やさない', async () => {
  const idle = await mount();
  const calls = h.gateway.calls;
  await idle.focus(false);
  await idle.focus(true);
  await idle.app('background');
  await idle.app('active');
  assert.equal(h.gateway.calls, calls);
  await act(() => mounted.unmount());

  for (const [away, back] of [[(s) => s.focus(false), (s) => s.focus(true)], [(s) => s.app('background'), (s) => s.app('active')]]) {
    const s = await mount();
    await s.press(START);
    await s.connected();
    // 終わった直後は、中継が予約を戻す前の値
    h.gateway.left = 3_585_000;
    await away(s);
    await eventually(() => assert.ok(voiceLines(s).some((l) => l.includes('59分45秒')), voiceLines(s).join()));
    h.gateway.left = 3_600_000;
    await back(s);
    await eventually(() => is60(s));
    await act(() => mounted.unmount());
    mounted = null;
  }
});

test('G-2 後の照会が失敗しても、先に始めた良い答えは使う', async () => {
  const s = await mount();
  await s.press(START);
  await s.connected();
  const waiting = [];
  h.gateway.answer = () => new Promise((resolve) => waiting.push(resolve));
  await s.server({ type: 'closed', reason: 'idle' });
  await s.focus(false);
  await s.focus(true);
  await eventually(() => assert.equal(waiting.length, 2));
  await act(() => waiting[1]({ ok: false, code: 'offline' }));
  await act(() => waiting[0](h.gateway.ok()));
  await eventually(() => is60(s));
});

test('G-5a すぐ終わった回の後にも取り直す', async () => {
  const s = await mount();
  await s.press(START);
  h.gateway.answer = () => ({ ok: false, code: 'offline' });
  await s.server({ type: 'closed', reason: 'idle' });
  assert.deepEqual(voiceLines(s), []);
  h.gateway.answer = null;
  await s.app('inactive');
  await s.press(START);
  await eventually(() => is60(s));
  assert.equal(h.gateway.sockets.length, 1, '2 回目はつながずに終わる');
});

test('G-5b 会話の間に始めた照会の値は使わない', async () => {
  const s = await mount();
  await s.press(START);
  await s.connected();
  const waiting = [];
  h.gateway.answer = () => new Promise((resolve) => waiting.push(resolve));
  h.gateway.translateText = async () => ({ ok: false, code: 'budget_stop' });
  await act(() => s.type('おはよう'));
  await s.press(translateButton);
  await eventually(() => assert.equal(waiting.length, 1));
  h.gateway.answer = () => ({ ok: false, code: 'offline' });
  await s.server({ type: 'closed', reason: 'idle' });
  h.gateway.left = 3_585_000;
  await act(() => waiting[0](h.gateway.ok()));
  assert.deepEqual(voiceLines(s), []);
});

test('PX-05 A-6：文章の翻訳の送り直しを待つ間に失効したら、送り直さない（本文は残り、権利が無い知らせを出す）', async () => {
  const s = await mount();
  let sent = 0;
  h.gateway.translateText = async () => { sent += 1; return { ok: false, code: 'offline' }; };
  await act(() => s.type('おはよう'));
  await s.press(translateButton);
  await eventually(() => assert.equal(sent, 1));
  await act(() => { h.access = 'read_only'; h.accessSubs.forEach((f) => f()); });
  await eventually(() => assert.ok(s.has(describeAiError('not_entitled', t).message)));
  assert.equal(sent, 1);
  assert.equal(s.typed(), 'おはよう');
});

test('PX-05 A-6：権利が切れて戻った人は、同じ画面のまま文章の翻訳を送れる', async () => {
  const s = await mount();
  let sent = 0;
  h.gateway.translateText = async () => { sent += 1; return { ok: true, translation: 'x', quota: {} }; };
  await s.access('read_only');
  await s.access('full');
  await act(() => s.type('おはよう'));
  await s.press(translateButton);
  await eventually(() => assert.equal(sent, 1));
});
