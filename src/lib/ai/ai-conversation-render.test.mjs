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
    announces: () => find('Announce'),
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

test('H-X34 ⑥：中継が止まっている時の文章の翻訳の文。「提供開始の準備中」は、中継の送り先が無い Build だけ', async () => {
  const PREPARING = t('aiTranslation.error.unconfigured');
  for (const [code, message] of [['budget_stop', t('aiTranslation.error.budgetStop')], ['unconfigured', t('aiTranslate.text.serviceUnavailable')]]) {
    const s = await mount();
    h.gateway.translateText = async () => ({ ok: false, code });
    await act(() => s.type('おはよう'));
    await s.press(translateButton);
    await eventually(() => assert.ok(s.has(message), code));
    assert.ok(!s.has(PREPARING), code);
    assert.equal(s.button(t('aiTranslate.recovery.openTranslation')).disabled, false, code);
    await act(() => mounted.unmount());
    mounted = null;
  }
  const none = await mount({ consent: false, gateway: Object.assign(relay(), { kind: 'unconfigured' }) });
  assert.ok(none.has(PREPARING));
});

test('H-X34 ⑥：送って「未設定」になった後に、残量の照会も「使えない」と答えても、同じ文は 1 つだけ', async () => {
  const count = (s) => s.lines().filter((l) => l.includes(t('aiTranslate.text.serviceUnavailable'))).length;
  const waiting = [];
  const s = await mount({ gateway: Object.assign(relay(), { answer: () => new Promise((resolve) => waiting.push(resolve)), translateText: async () => ({ ok: false, code: 'unconfigured' }) }) });
  await act(() => s.type('おはよう'));
  await s.press(translateButton);
  await eventually(() => assert.equal(count(s), 1));
  const off = { ...h.gateway.ok(), services: { text: false, voice: false } };
  await act(() => waiting.forEach((resolve) => resolve(off)));
  await eventually(() => assert.equal(s.button(translateButton).disabled, true));
  assert.equal(count(s), 1);
  assert.equal(s.button(t('aiTranslate.recovery.openTranslation')).disabled, false);
  // 送る前から使えない時の案内は残る
  await act(() => mounted.unmount());
  mounted = null;
  const closed = await mount({ gateway: Object.assign(relay(), { answer: () => off }) });
  await eventually(() => assert.equal(count(closed), 1));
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

// ─── T48：国・地域で断られた後の動き ───────────────────────────────────────
const REGION_TEXT = t('aiTranslate.text.regionUnavailable');
const UNCHANGED = t('aiTranslation.error.regionUnavailable');
const OFFLINE = describeAiError('offline', t).message;
const TRANSLATE = t('aiTranslate.text.translate');
const inRegion = (g, text) => () => ({ ...g.ok(), region: { text, voice: text } });
/** 照会の答えを決めてから画面を開く */
async function mountRegion(text, patch = {}) {
  const gateway = relay();
  gateway.answer = inRegion(gateway, text);
  return mount({ gateway, ...patch });
}
const leaveAndReturn = async (s) => { await s.focus(false); await s.focus(true); };

test('T48 中1：地域で使えない間は、画面へ戻る・前面に戻るたびに 1 回だけ取り直し、使えるに変われば直る。直った後は増やさない', async () => {
  const s = await mountRegion('unavailable');
  await eventually(() => assert.ok(s.has(REGION_TEXT)));
  assert.equal(h.gateway.calls, 1);
  await leaveAndReturn(s);
  assert.equal(h.gateway.calls, 2, '戻ると 1 回');
  await s.app('background');
  await s.app('active');
  assert.equal(h.gateway.calls, 3, '前面に戻ると 1 回');
  h.gateway.answer = inRegion(h.gateway, 'available');
  await leaveAndReturn(s);
  assert.equal(h.gateway.calls, 4);
  assert.ok(!s.has(REGION_TEXT));
  await act(() => s.type('おはよう'));
  assert.equal(s.button(TRANSLATE).disabled, false);
  await leaveAndReturn(s);
  await s.app('background');
  await s.app('active');
  assert.equal(h.gateway.calls, 4, '使える時は今までと同じ回数');
});

test('T48 中1：分からない時は戻っても照会を増やさない。同意の前・失効の後は 0 回', async () => {
  const s = await mount();
  await leaveAndReturn(s);
  await s.app('active');
  assert.equal(h.gateway.calls, 1);
  await act(() => mounted.unmount());
  const before = await mount({ consent: false });
  await leaveAndReturn(before);
  await before.app('active');
  assert.equal(h.gateway.calls, 0);
  await act(() => mounted.unmount());
  const lapsed = await mountRegion('unavailable');
  await eventually(() => assert.ok(lapsed.has(REGION_TEXT)));
  await lapsed.access('read_only');
  await leaveAndReturn(lapsed);
  await lapsed.app('active');
  assert.equal(h.gateway.calls, 1);
});

test('T48 中1：続けて戻っても照会は同時に 1 本。先に始めた遅い答えで、新しい答えを戻さない', async () => {
  const s = await mountRegion('unavailable');
  await eventually(() => assert.ok(s.has(REGION_TEXT)));
  const waiting = [];
  h.gateway.answer = () => new Promise((r) => waiting.push(r));
  await leaveAndReturn(s);
  await leaveAndReturn(s);
  await s.app('active');
  assert.deepEqual([h.gateway.calls, waiting.length], [2, 1]);
  // 権利が切れて戻ると、別の照会が先に答える
  h.gateway.answer = inRegion(h.gateway, 'available');
  await s.access('read_only');
  await s.access('full');
  await eventually(() => assert.ok(!s.has(REGION_TEXT)));
  await act(() => waiting[0]({ ...h.gateway.ok(), region: { text: 'unavailable' } }));
  assert.ok(!s.has(REGION_TEXT), '遅い古い答えで戻らない');
});

test('T48 中1：送って地域で断られた文は、使える地域へ戻ったら残さない', async () => {
  const s = await mountRegion('unavailable');
  await eventually(() => assert.ok(s.has(REGION_TEXT)));
  h.gateway.answer = inRegion(h.gateway, 'available');
  await leaveAndReturn(s);
  h.gateway.translateText = async () => ({ ok: false, code: 'region_unavailable' });
  await act(() => s.type('おはよう'));
  await s.press(TRANSLATE);
  await eventually(() => assert.ok(s.has(UNCHANGED)));
  // 次の照会で地域の外と分かり、戻って使えるに変わる
  h.gateway.answer = inRegion(h.gateway, 'unavailable');
  await s.access('read_only');
  await s.access('full');
  await eventually(() => assert.ok(s.has(REGION_TEXT)));
  h.gateway.answer = inRegion(h.gateway, 'available');
  await leaveAndReturn(s);
  assert.ok(!s.has(UNCHANGED));
});

test('T48 小1：会話の途中のつなぎ直しの失敗も、地域の外なら地域の文。通信でない終わりは、その文のまま', async () => {
  const { buildConversationView } = await import('./ai-conversation-screen-core.ts');
  const { CONVERSATION_IDLE } = await import('./ai-conversation-core.ts');
  const view = (end, extra) => buildConversationView({
    state: { ...CONVERSATION_IDLE, link: 'ended', run: 1, end: { code: null, issue: null, limit: null, ...end } }, availability: null, devSample: false, ready: true,
    self: 'ja', partner: 'en', usable: true, offered: true, blocked: false, consent: true, quota: { textRemaining: 1, voiceRemainingMs: 1000 }, ...extra,
  }, t);
  const losses = [{ reason: 'error', code: 'offline' }, { reason: 'resume_lost', code: 'offline' }, { reason: 'timeout', issue: 'cannot_connect' }, { reason: 'error', issue: 'cannot_connect' }];
  for (const end of losses) {
    assert.equal(view(end, { regionRefused: true }).error, REGION_TEXT, JSON.stringify(end));
    assert.equal(view(end, { regionRefused: true }).recovery.kind, 'translation');
    assert.notEqual(view(end, {}).error, REGION_TEXT);
    assert.equal(view(end, { regionRefused: true, regionBack: true }).error, null);
    // 通信の失敗の文は、戻った時の印だけでは消さない
    assert.equal(view(end, { regionBack: true }).error, view(end, {}).error);
  }
  const other = { reason: 'idle' };
  assert.equal(view(other, { regionRefused: true }).error, view(other, {}).error);
  assert.equal(view(other, { regionBack: true }).error, view(other, {}).error);
  const atStart = { reason: 'error', code: 'region_unavailable' };
  assert.equal(view(atStart, {}).error, UNCHANGED);
  assert.equal(view(atStart, { regionBack: true }).error, null);
});

test('会話の途中で同意の版が変わった：通信の失敗に見える終わりは「アプリを更新してください」。通信でない終わりは、その文のまま', async () => {
  const { buildConversationView } = await import('./ai-conversation-screen-core.ts');
  const { CONVERSATION_IDLE } = await import('./ai-conversation-core.ts');
  const view = (end, extra) => buildConversationView({
    state: { ...CONVERSATION_IDLE, link: 'ended', run: 1, end: { code: null, issue: null, limit: null, ...end } }, availability: null, devSample: false, ready: true,
    self: 'ja', partner: 'en', usable: true, offered: true, blocked: false, consent: true, quota: { textRemaining: 1, voiceRemainingMs: 1000 }, ...extra,
  }, t);
  const lost = { reason: 'resume_lost', code: 'offline' };
  assert.equal(view(lost, { updateRefused: true }).error, t('apple.newerVersion'));
  assert.equal(view(lost, { updateRefused: true }).recovery.kind, 'translation');
  assert.equal(view(lost, { updateRefused: true, regionRefused: true }).error, REGION_TEXT, '地域が先');
  assert.equal(view({ reason: 'idle' }, { updateRefused: true }).error, view({ reason: 'idle' }, {}).error);
});

/** 接続に失敗して終わる会話を 1 回。照会の答えは、始める前は使える・終わった後は `after` */
async function lostConversation(after) {
  const s = await mount();
  const waiting = [];
  h.gateway.openConversation = async () => { h.gateway.answer = () => new Promise((r) => waiting.push(r)); return { error: 'offline' }; };
  const before = h.gateway.calls;
  await s.press(START);
  await eventually(() => assert.equal(waiting.length, 1));
  const failure = () => s.announces().find((p) => p.message === OFFLINE);
  await eventually(() => assert.ok(failure(), '通信の失敗の文'));
  assert.equal(failure().hold, true, '確かめている間は読まない');
  await act(() => waiting[0](after(h.gateway)));
  // 始める前の確認の 1 回と、終わった後の 1 回だけ
  assert.equal(h.gateway.calls, before + 2);
  return s;
}

test('T48 小1：接続の失敗の後の照会が「地域の外」なら、地域の文（回数に触れない）。戻って使えるに変われば消える', async () => {
  const s = await lostConversation((g) => ({ ...g.ok(), region: { text: 'unavailable' } }));
  assert.ok(!s.has(OFFLINE));
  assert.ok(s.has(REGION_TEXT));
  assert.ok(!s.has(UNCHANGED));
  const spoken = s.announces().filter((p) => p.message === REGION_TEXT);
  assert.deepEqual(spoken.map((p) => p.hold), [false]);
  h.gateway.answer = inRegion(h.gateway, 'available');
  await leaveAndReturn(s);
  assert.ok(!s.has(REGION_TEXT));
  assert.ok(!s.has(OFFLINE), '前の通信の失敗の文にも戻さない');
});

test('接続の失敗の後の照会が「この版は受けない」なら「アプリを更新してください」', async () => {
  const s = await lostConversation((g) => ({ ...g.ok(), textConsentRefused: true }));
  assert.ok(!s.has(OFFLINE));
  assert.ok(s.has(t('apple.newerVersion')));
});

test('T48 小1：照会が「使える」・照会も失敗は、通信の失敗の文のまま。後で地域の外と分かっても、終わった回の文は替えない', async () => {
  for (const after of [(g) => ({ ...g.ok(), region: { text: 'available' } }), () => ({ ok: false, code: 'offline' })]) {
    const s = await lostConversation(after);
    assert.ok(s.has(OFFLINE));
    assert.ok(!s.has(REGION_TEXT));
    assert.equal(s.announces().find((p) => p.message === OFFLINE).hold, false);
    h.gateway.answer = inRegion(h.gateway, 'unavailable');
    await s.access('read_only');
    await s.access('full');
    await eventually(() => assert.ok(s.has(REGION_TEXT), '下の欄の知らせは出る'));
    assert.ok(s.has(OFFLINE));
    await act(() => mounted.unmount());
    mounted = null;
  }
});

const reasons = (s) => s.announces().filter((p) => p.message === OFFLINE || p.message === REGION_TEXT).map((p) => [p.message, p.hold]);

test('T48 小1：前の回の見分けの遅い答えは、次の回の文を戻さない', async () => {
  const s = await mount();
  const waiting = [];
  h.gateway.openConversation = async () => { h.gateway.answer = () => new Promise((r) => waiting.push(r)); return { error: 'offline' }; };
  await s.press(START);
  await eventually(() => assert.equal(waiting.length, 1));
  h.gateway.answer = () => h.gateway.ok();
  await s.press(START);
  await eventually(() => assert.equal(waiting.length, 2));
  await act(() => waiting[1](inRegion(h.gateway, 'unavailable')()));
  await act(() => waiting[0]({ ok: false, code: 'offline' }));
  assert.deepEqual(reasons(s), [[REGION_TEXT, false]]);
});

test('T48 小1：会話の途中に「使える」が届いた後で地域に断られても、終わった理由を出して読む', async () => {
  const s = await mountRegion('unavailable');
  await eventually(() => assert.ok(s.has(REGION_TEXT)));
  const waiting = [];
  h.gateway.answer = () => new Promise((r) => waiting.push(r));
  await leaveAndReturn(s);
  await eventually(() => assert.equal(waiting.length, 1));
  h.gateway.answer = inRegion(h.gateway, 'available');
  let fail = null;
  h.gateway.openConversation = () => new Promise((r) => { fail = () => r({ error: 'offline' }); });
  await s.press(START);
  await eventually(() => assert.ok(fail));
  await act(() => waiting[0](inRegion(h.gateway, 'available')()));
  h.gateway.answer = inRegion(h.gateway, 'unavailable');
  await act(() => fail());
  await eventually(() => assert.deepEqual(reasons(s), [[REGION_TEXT, false]]));
});

test('T48 小1：見分けの答えが遅い時は、3 秒で終わった理由を読む。後で地域の外と分かれば、その文に替える', async () => {
  const s = await mount();
  const waiting = [];
  h.gateway.openConversation = async () => { h.gateway.answer = () => new Promise((r) => waiting.push(r)); return { error: 'offline' }; };
  await s.press(START);
  await eventually(() => assert.deepEqual(reasons(s), [[OFFLINE, true]]));
  await eventually(() => assert.deepEqual(reasons(s), [[OFFLINE, false]]));
  await act(() => waiting[0](inRegion(h.gateway, 'unavailable')()));
  assert.deepEqual(reasons(s), [[REGION_TEXT, false]]);
});

/** 文章の翻訳を、答えを順に返す中継で送る */
async function translating(codes) {
  const s = await mount();
  const keys = [];
  h.gateway.translateText = async (_req, key) => { keys.push(key); const code = codes[keys.length - 1]; return code ? { ok: false, code } : { ok: true, translation: 'hello', quota: {} }; };
  await act(() => s.type('おはよう'));
  return { s, keys };
}

test('T48 小2：届いたか分からない送信の後の 451 は回数に触れない文。同じ文は同じキーで送る', async () => {
  const { s, keys } = await translating(['offline', 'region_unavailable', 'region_unavailable', null]);
  await s.press(TRANSLATE);
  await eventually(() => assert.ok(s.has(REGION_TEXT)));
  assert.ok(!s.has(UNCHANGED));
  assert.equal(keys.length, 2);
  await s.press(TRANSLATE);
  await eventually(() => assert.equal(keys.length, 3));
  await s.press(TRANSLATE);
  await eventually(() => assert.equal(keys.length, 4));
  assert.equal(new Set(keys).size, 1, keys.join());
});

test('T48 小2：3 回とも届いたか分からず、押し直しの初回が 451 でも、回数に触れない', async () => {
  const { s, keys } = await translating(['offline', 'offline', 'offline', 'region_unavailable']);
  await s.press(TRANSLATE);
  await eventually(() => assert.ok(s.has(OFFLINE)));
  await s.press(TRANSLATE);
  await eventually(() => assert.ok(s.has(REGION_TEXT)));
  assert.ok(!s.has(UNCHANGED));
  assert.equal(new Set(keys).size, 1, keys.join());
});

test('T48 小2：初めから 451 は今の文のまま。次は新しいキー', async () => {
  const { s, keys } = await translating(['region_unavailable', 'region_unavailable']);
  await s.press(TRANSLATE);
  await eventually(() => assert.ok(s.has(UNCHANGED)));
  assert.ok(!s.has(REGION_TEXT));
  await s.press(TRANSLATE);
  await eventually(() => assert.equal(keys.length, 2));
  assert.notEqual(keys[0], keys[1]);
});

test('届いたか分からない送信の後に、送る前の失敗が挟まっても、同じ文は同じキーで送る', async () => {
  const answers = [
    { code: 'offline' }, { code: 'offline' }, { code: 'offline' },
    { code: 'unknown', sent: false }, { code: 'region_unavailable' },
  ];
  const s = await mount();
  const keys = [];
  h.gateway.translateText = async (_req, key) => { keys.push(key); return { ok: false, ...answers[keys.length - 1] }; };
  await act(() => s.type('おはよう'));
  await s.press(TRANSLATE);
  await eventually(() => assert.ok(s.has(OFFLINE)));
  await s.press(TRANSLATE);
  await eventually(() => assert.equal(keys.length, 4));
  await s.press(TRANSLATE);
  await eventually(() => assert.ok(s.has(REGION_TEXT)));
  assert.equal(new Set(keys).size, 1, keys.join());
});

test('送る前の offline だけなら、結果を失った扱いにしない（次の 451 は回数が減っていないと言う）', async () => {
  const s = await mount();
  let n = 0;
  h.gateway.translateText = async () => { n += 1; return n <= 3 ? { ok: false, code: 'offline', sent: false } : { ok: false, code: 'region_unavailable' }; };
  await act(() => s.type('おはよう'));
  await s.press(TRANSLATE);
  await eventually(() => assert.ok(s.has(OFFLINE)));
  await s.press(TRANSLATE);
  await eventually(() => assert.ok(s.has(UNCHANGED)));
});

test('残量の答えで同意の版が合わないと分かっている時は、文章の翻訳を送らずに「アプリを更新してください」。中継が直れば次の押しで送る', async () => {
  let sent = 0;
  const s = await mount();
  h.gateway.translateText = async () => { sent += 1; return { ok: true, translation: 'hello', quota: {} }; };
  await act(() => s.type('おはよう'));
  await s.press(TRANSLATE);
  await eventually(() => assert.ok(s.has('hello')));
  // 停止の断りで残量を取り直し、版が合わないと分かる
  h.gateway.answer = () => ({ ...h.gateway.ok(), textConsentRefused: true });
  h.gateway.translateText = async () => { sent += 1; return { ok: false, code: 'budget_stop', sent: false }; };
  await s.press(TRANSLATE);
  await eventually(() => assert.ok(s.has(describeAiError('budget_stop', t).message)));
  h.gateway.translateText = async () => { sent += 1; return { ok: true, translation: 'hello', quota: {} }; };
  const calls = h.gateway.calls;
  await s.press(TRANSLATE);
  await eventually(() => assert.ok(s.has(t('apple.newerVersion'))));
  assert.equal(sent, 2, '送っていない');
  assert.ok(h.gateway.calls > calls, '残量を取り直す');
  // 中継が新しい版を受けるようになった
  h.gateway.answer = null;
  await s.press(TRANSLATE);
  assert.equal(sent, 2, '印がある間の押しは送らず、照会だけする');
  await s.press(TRANSLATE);
  await eventually(() => assert.equal(sent, 3));
  assert.ok(!s.has(t('apple.newerVersion')));
});

/** 版が合わないと分かった状態にする（停止の断りで残量を取り直させる） */
async function outdated() {
  const count = { sent: 0 };
  const s = await mount();
  h.gateway.answer = () => ({ ...h.gateway.ok(), textConsentRefused: true });
  h.gateway.translateText = async () => { count.sent += 1; return { ok: false, code: 'budget_stop', sent: false }; };
  await act(() => s.type('おはよう'));
  await s.press(TRANSLATE);
  await eventually(() => assert.ok(s.has(describeAiError('budget_stop', t).message)));
  h.gateway.translateText = async () => { count.sent += 1; return { ok: true, translation: 'hello', quota: {} }; };
  return { s, count };
}

test('版の印：残量の照会が失敗したら下ろす（次の押しは送り、中継の判断に任せる）', async () => {
  const { s, count } = await outdated();
  h.gateway.answer = () => ({ ok: false, code: 'offline' });
  await s.press(TRANSLATE);
  assert.equal(count.sent, 1);
  await s.press(TRANSLATE);
  await eventually(() => assert.equal(count.sent, 2));
});

test('版の印：印がある間の連打で、照会を重ねない', async () => {
  const { s, count } = await outdated();
  const waiting = [];
  h.gateway.answer = () => new Promise((resolve) => waiting.push(resolve));
  const calls = h.gateway.calls;
  await s.press(TRANSLATE);
  await s.press(TRANSLATE);
  await s.press(TRANSLATE);
  assert.deepEqual([h.gateway.calls - calls, count.sent], [1, 1]);
  await act(() => waiting[0](h.gateway.ok()));
  await s.press(TRANSLATE);
  await eventually(() => assert.equal(count.sent, 2));
});

test('同意の版が分からない時（照会の失敗・欄が無い）は、今までどおり送る', async () => {
  let sent = 0;
  const s = await mount({ gateway: Object.assign(relay(), { answer: () => ({ ok: false, code: 'offline' }) }) });
  h.gateway.translateText = async () => { sent += 1; return { ok: true, translation: 'hello', quota: {} }; };
  await act(() => s.type('おはよう'));
  await s.press(TRANSLATE);
  await eventually(() => assert.equal(sent, 1));
});

test('版の印：送信を中継が版で断ったら、照会が失敗し続けても押すたびに送らない。照会が成功して「合う」と分かれば送る', async () => {
  let sent = 0;
  const s = await mount();
  h.gateway.answer = () => ({ ok: false, code: 'offline' });
  h.gateway.translateText = async () => { sent += 1; return { ok: false, code: 'consent_required' }; };
  await act(() => s.type('おはよう'));
  await s.press(TRANSLATE);
  await eventually(() => assert.ok(s.has(t('apple.newerVersion'))));
  await s.press(TRANSLATE);
  await s.press(TRANSLATE);
  assert.equal(sent, 1);
  h.gateway.answer = null;
  h.gateway.translateText = async () => { sent += 1; return { ok: true, translation: 'hello', quota: {} }; };
  await s.press(TRANSLATE);
  await s.press(TRANSLATE);
  await eventually(() => assert.equal(sent, 2));
});

test('版の印：新しい照会が成功した後に、古い照会の断りが届いても立たない', async () => {
  let sent = 0;
  const s = await mount();
  const waiting = [];
  h.gateway.answer = () => new Promise((resolve) => waiting.push(resolve));
  h.gateway.translateText = async () => { sent += 1; return { ok: false, code: 'budget_stop', sent: false }; };
  await act(() => s.type('おはよう'));
  await s.press(TRANSLATE);
  await s.press(TRANSLATE);
  assert.equal(waiting.length, 2);
  await act(() => waiting[1](h.gateway.ok()));
  await act(() => waiting[0]({ ...h.gateway.ok(), textConsentRefused: true }));
  await s.press(TRANSLATE);
  assert.equal(sent, 3);
});

test('H-X87：画面を開いた後で同意を取り消したら、次の翻訳は送らず、同意の画面に戻る', async () => {
  let sent = 0;
  const s = await mount();
  h.gateway.translateText = async () => { sent += 1; return { ok: true, translation: 'x', quota: {} }; };
  await act(() => s.type('こんにちは'));
  await s.press(t('aiTranslate.text.translate'));
  await eventually(() => assert.equal(sent, 1));
  h.consent = false;
  await s.press(t('aiTranslate.text.translate'));
  await eventually(() => assert.ok(s.has(t('aiTranslate.consent.title'))));
  assert.equal(sent, 1);
});

test('H-X87：会話の後に別の画面で同意を取り消して戻る：残量を照会せず、同意のカードとボタンが出て、会話は始められない', async () => {
  const s = await mount();
  await s.press(START);
  await s.connected();
  await s.press(END);
  await act(() => s.socket().handlers.onMessage({ type: 'closed', reason: 'normal' }));
  await s.focus(false);
  await act();
  const calls = h.gateway.calls;
  h.consent = false;
  await s.focus(true);
  await eventually(() => assert.ok(s.has(t('aiTranslate.consent.title'))));
  await act();
  assert.equal(h.gateway.calls, calls, '取り消しの後は照会しない');
  assert.equal(s.button(t('aiTranslate.consent.agree')).disabled, false);
  assert.equal(s.button(START).disabled, true);
});

test('H-X87：残量の照会は、直前に同意を読み直す（戻る前でも、取り消した後は照会しない）', async () => {
  const s = await mount();
  const calls = h.gateway.calls;
  // 会話の終わりの照会：画面は離れていないので、同意の印は前のまま
  await s.press(START);
  await s.connected();
  const before = h.gateway.calls;
  assert.ok(before > calls);
  h.consent = false;
  await s.press(END);
  await act(() => s.socket().handlers.onMessage({ type: 'closed', reason: 'normal' }));
  await eventually(() => assert.ok(s.has(t('aiTranslate.consent.title'))));
  assert.equal(h.gateway.calls, before);
});

test('H-X87：会話を始める時の確認で同意が無いと分かった時も、同意のカードとボタンが出る', async () => {
  const s = await mount();
  h.consent = false;
  const calls = h.gateway.calls;
  await s.press(START);
  await eventually(() => assert.ok(s.has(t('aiTranslate.consent.title'))));
  assert.equal(s.button(t('aiTranslate.consent.agree')).disabled, false);
  assert.equal(h.gateway.sockets.length, 0);
  assert.equal(h.gateway.calls, calls);
});

test('H-X87：会話をしていなくても、画面に戻るたびに同意を読み直す（カードが出る・照会しない・会話は始められない）', async () => {
  const s = await mount();
  await s.focus(false);
  await act();
  const calls = h.gateway.calls;
  h.consent = false;
  await s.focus(true);
  await eventually(() => assert.ok(s.has(t('aiTranslate.consent.title'))));
  assert.equal(h.gateway.calls, calls);
  assert.equal(s.button(t('aiTranslate.consent.agree')).disabled, false);
  assert.equal(s.button(START).disabled, true);
});

test('75：許可を断られたら「設定を開く」が出て、押すと端末の設定を開く', async () => {
  const s = await mount({ micGranted: false });
  try {
    await s.press(START);
    await eventually(() => s.button(t('translation.openSettings')));
    await s.press(t('translation.openSettings'));
    assert.ok(h.log.includes('settings'), h.log.join());
  } finally {
    h.micGranted = true;
  }
});

test('H-X87：会話の間に同意が無くなったら会話を終える（発話は 1 つも送らない）。同意し直すと、確認が要るという知らせだけが消える', async () => {
  const s = await mount();
  await s.press(START);
  await s.say('日本語', 'こんにちは');
  const socket = s.socket();
  const sent = socket.sent.length;
  h.consent = false;
  await act(() => s.type('こんにちは'));
  await s.press(t('aiTranslate.text.translate'));
  await eventually(() => assert.ok(s.has(t('aiTranslate.consent.title'))));
  await eventually(() => assert.equal(socket.stopped, 1));
  assert.equal(socket.sent.length, sent);
  assert.equal(s.buttons().some((b) => b.title.includes('で話す') && !b.disabled), false);
  const notice = t('aiTranslation.error.consentRequired');
  assert.ok(s.has(notice));
  const rows = s.lines().filter((l) => l.includes('こんにちは')).length;
  h.consent = true;
  await s.press(t('aiTranslate.consent.agree'));
  await eventually(() => assert.equal(s.has(notice), false));
  assert.equal(s.lines().filter((l) => l.includes('こんにちは')).length, rows, '会話の行は残る');
  await eventually(() => assert.equal(s.button(START).disabled, false));
});

test('H-X87：同意が無いまま翻訳を押して出た知らせは、同意したら消える', async () => {
  const s = await mount({ consent: false });
  await act(() => s.type('こんにちは'));
  const press = s.buttons().find((b) => b.title === t('aiTranslate.text.translate'));
  await act(() => press.onPress());
  const notice = t('aiTranslation.error.consentRequired');
  assert.ok(s.has(notice));
  h.consent = true;
  await s.press(t('aiTranslate.consent.agree'));
  await eventually(() => assert.equal(s.has(notice), false));
});

test('H-X87：同意を読んでいる間に契約が切れたら、残量を照会しない', async () => {
  const s = await mount();
  await s.press(START);
  await s.connected();
  await s.press(END);
  const calls = h.gateway.calls;
  let release;
  h.consent = new Promise((resolve) => { release = resolve; });
  await act(() => s.socket().handlers.onMessage({ type: 'closed', reason: 'normal' }));
  await s.access('read_only');
  await act(() => release(true));
  await act();
  assert.equal(h.gateway.calls, calls);
});

test('配色：訳文のカードと会話の訳文の行は翻訳の淡い地と濃い藍。読み上げのボタンは翻訳のタブと同じ藍', async () => {
  const { featureColor, translationColor } = await import('../../theme/tokens.ts');
  const box = { backgroundColor: featureColor.translation.soft, borderColor: translationColor.border };
  const s = await mount();
  await act(() => s.type('こんにちは'));
  await s.press(translateButton);
  await eventually(() => assert.ok(s.button(t('translation.speak.label'))));
  const flat = (style) => (Array.isArray(style) ? Object.assign({}, ...style.map(flat)) : style || {});
  const props = (name) => {
    const out = [];
    const walk = (f) => { for (; f; f = f.sibling) { if (f.type?.displayName === name) out.push(f.memoizedProps); walk(f.child); } };
    walk(mounted._internalRoot.current.child);
    return out;
  };
  assert.deepEqual(props('SectionCard').map((p) => p.style).filter(Boolean), [box]);
  const inked = () => props('ThemedText').filter((p) => flat(p.style).color === translationColor.ink).map((p) => p.children);
  assert.deepEqual(inked(), ['x']);
  assert.deepEqual(flat(props('PrimaryButton').find((p) => p.title === t('translation.speak.label')).style), { backgroundColor: featureColor.translation.strong, shadowOpacity: 0, elevation: 0 });
  await s.press(START);
  await s.say('日本語', 'こんにちは');
  await s.reply();
  await eventually(() => assert.deepEqual(inked(), ['x', 'hello']));
});
