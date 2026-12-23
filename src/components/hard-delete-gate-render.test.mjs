/**
 * 起動の門の**描く試験**（HD-07）：本物の `hard-delete-gate.tsx`・`use-hard-delete-resume.ts`・`gate-core.ts` を、本物の react と react-dom で描く。
 * 偽物は端末の口（react-native・safe-area・スプラッシュ）と、流れ・PX-07 の続き・DB・Pro+・辞書。DOM は描くのに要る分だけの自前の物。時計は `mock.timers`。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { mock, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const SRC = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/* ───────────── 小さな DOM ───────────── */

class Node_ {
  constructor(type, name, ownerDocument) {
    Object.assign(this, { nodeType: type, nodeName: name.toUpperCase(), tagName: name.toUpperCase(), childNodes: [], parentNode: null, style: {}, ownerDocument, namespaceURI: 'http://www.w3.org/1999/xhtml' });
  }
  get firstChild() { return this.childNodes[0] ?? null; }
  get lastChild() { return this.childNodes.at(-1) ?? null; }
  get nextSibling() { const c = this.parentNode?.childNodes; return c ? c[c.indexOf(this) + 1] ?? null : null; }
  appendChild(child) { return this.insertBefore(child, null); }
  insertBefore(child, ref) {
    child.parentNode?.removeChild(child);
    this.childNodes.splice(ref ? this.childNodes.indexOf(ref) : this.childNodes.length, 0, child);
    child.parentNode = this;
    return child;
  }
  removeChild(child) { this.childNodes.splice(this.childNodes.indexOf(child), 1); child.parentNode = null; return child; }
  setAttribute() {}
  removeAttribute() {}
  addEventListener() {}
  removeEventListener() {}
  set textContent(value) { this.childNodes = []; if (value !== '') { const t = new Node_(3, '#text', this.ownerDocument); t.nodeValue = value; this.appendChild(t); } }
  get textContent() { return this.nodeType === 3 ? this.nodeValue : this.childNodes.map((c) => c.textContent).filter(Boolean).join('|'); }
}
const doc = new Node_(9, '#document', null);
doc.createElement = (name) => new Node_(1, name, doc);
doc.createElementNS = (_, name) => new Node_(1, name, doc);
doc.createTextNode = (value) => Object.assign(new Node_(3, '#text', doc), { nodeValue: value });
Object.assign(doc, { documentElement: doc.createElement('html'), body: doc.createElement('body'), defaultView: globalThis });
doc.activeElement = doc.body;
Object.assign(globalThis, { document: doc, window: globalThis, HTMLIFrameElement: class {}, HTMLElement: Node_, IS_REACT_ACT_ENVIRONMENT: true });

const React = require('react');
const { createRoot } = require('react-dom/client');
const h = React.createElement;

/* ───────────── 本物のソースを読む ───────────── */

function load(path, stubs) {
  const code = ts.transpileModule(readFileSync(join(SRC, path), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  }).outputText;
  const module = { exports: {} };
  new Function('require', 'module', 'exports', code)((name) => {
    if (name === 'react' || name === 'react/jsx-runtime') return require(name);
    ok(name in stubs, `${path} が、代役の無い物を読んでいる：${name}`);
    return stubs[name];
  }, module, module.exports);
  return module.exports;
}

/** 門を 1 つ描く。`view`：流れの最初の画面。`start`：`flow.start` の中身（既定は、すぐ `open`） */
async function mount({ view = { kind: 'checking' }, start, front = async () => ({ kind: 'nothing' }), back = async () => ({ kind: 'done', tripId: 5 }), os = 'ios' } = {}) {
  const log = { calls: [], announced: [], hidden: 0, children: 0, buttons: {}, appState: new Set(), back: new Set(), gone: [] };
  const listeners = new Set();
  let current = view;
  const show = (next) => {
    current = next;
    listeners.forEach((l) => l());
  };
  const flow = {
    view: () => current,
    subscribe: (l) => (listeners.add(l), () => listeners.delete(l)),
    start: async () => {
      log.calls.push('start');
      await (start ? start(show) : show({ kind: 'open' }));
    },
    choose: async (action) => void log.calls.push(`choose:${action}`),
    onForeground: async () => void log.calls.push('flow.onForeground'),
  };
  const host = (name) => ({ children }) => h(name, null, children);
  const reactNative = {
    Platform: { OS: os },
    View: host('view'),
    Text: host('text'),
    ScrollView: host('scroll'),
    ActivityIndicator: () => h('spinner', null, '(spinner)'),
    Pressable: ({ children, onPress, accessibilityLabel }) => {
      log.buttons[accessibilityLabel] = onPress;
      return h('btn', null, children);
    },
    StyleSheet: { create: (o) => o },
    AccessibilityInfo: { announceForAccessibility: (m) => log.announced.push(m) },
    BackHandler: { addEventListener: (_, f) => (log.back.add(f), { remove: () => log.back.delete(f) }) },
    AppState: { addEventListener: (_, f) => (log.appState.add(f), { remove: () => log.appState.delete(f) }) },
  };
  const tokens = { button: { primary: {}, secondary: {}, danger: {} }, color: {}, spacing: {}, typography: {} };
  const core = load('lib/hard-delete/gate-core.ts', {});
  const hook = load('hooks/use-hard-delete-resume.ts', {
    'react-native': reactNative,
    '@/hooks/use-hard-delete-db': { useHardDeleteDb: () => ({}), canOpenAtOnce: () => false },
    '@/lib/hard-delete/all-delete': { allDeleteFor: () => flow },
    '@/lib/hard-delete/gate-core': core,
    '@/lib/hard-delete/trip-delete': { tripDeleteFor: () => ({ resumeFront: front, resume: back }) },
    '@/lib/hard-delete/trip-delete-screen-core': load('lib/hard-delete/trip-delete-screen-core.ts', {}),
    '@/stores/deleted-trips-store': { markTripsDeleted: (ids) => log.gone.push(...ids) },
    '@/stores/proplus-store': { useProPlusStore: { getState: () => ({ load: async () => void log.calls.push('loadProPlus') }) } },
  });
  const { HardDeleteGate } = load('components/hard-delete-gate.tsx', {
    'expo-router': { SplashScreen: { hideAsync: async () => void (log.hidden += 1) } },
    'react-native': reactNative,
    'react-native-safe-area-context': { SafeAreaView: host('safe') },
    '@/hooks/use-hard-delete-resume': hook,
    '@/i18n': { useT: () => (key) => key.replace('hardDelete.all.gate.', '') },
    '@/lib/hard-delete/gate-core': core,
    '@/theme/tokens': tokens,
  });
  const Inside = () => {
    React.useEffect(() => void (log.children += 1), []);
    return 'inside';
  };
  const box = doc.createElement('div');
  const root = createRoot(box);
  await React.act(async () => root.render(h(HardDeleteGate, null, h(Inside))));
  const act = (run) => React.act(async () => run());
  return {
    log, show: (next) => act(() => show(next)),
    text: () => box.textContent,
    tick: (ms) => act(() => mock.timers.tick(ms)),
    press: (title) => act(() => log.buttons[title]()),
    foreground: (state) => act(() => log.appState.forEach((f) => f(state))),
    unmount: () => act(() => root.unmount()),
  };
}

const timed = (name, body) => test(name, async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    await body();
  } finally {
    mock.timers.reset();
  }
});

timed('印が無い普通の起動：門は始まり、中は 1 度だけ描かれ、何も出さない（後で時計が進んでも）', async () => {
  const g = await mount();
  equal(g.text(), 'inside');
  await g.tick(60_000);
  equal(g.text(), 'inside');
  deepEqual(g.log.calls, ['start']);
  deepEqual([g.log.children, g.log.announced, g.log.hidden, g.log.back.size], [1, [], 0, 0]);
});

timed('kv が返らない：999ms までは何も出さず、1 秒で回る印と「確認しています。」。戻るは止める。開けば中を描く', async () => {
  let open;
  const g = await mount({ os: 'android', start: (show) => new Promise((done) => (open = () => done(show({ kind: 'open' })))) });
  await g.tick(999);
  equal(g.text(), '');
  equal(g.log.back.size, 0);
  await g.tick(1);
  equal(g.text(), '(spinner)|checking');
  deepEqual(g.log.announced, ['checking']);
  equal(g.log.back.size, 1);
  ok([...g.log.back][0](), '戻るを止める');
  await React.act(async () => open());
  equal(g.text(), 'inside');
  equal(g.log.back.size, 0);
});

timed('開いてよいが前半が返らない：1 秒で文、10 秒で中を描く', async () => {
  const g = await mount({ front: () => new Promise(() => {}) });
  await g.tick(999);
  equal(g.text(), '');
  await g.tick(1);
  equal(g.text(), '(spinner)|checking');
  await g.tick(8_999);
  equal(g.log.children, 0);
  await g.tick(1);
  equal(g.text(), 'inside');
});

timed('聞き直し：押したボタンが choose に届く。「やめる」の後は、空の回る印にせず文を出す（読み上げも）', async () => {
  const g = await mount({ start: (show) => show({ kind: 'ask', stage: 'requested', actions: ['delete_all', 'stop'] }) });
  equal(g.text(), 'askBefore|deleteAll|stop');
  equal(g.log.hidden, 1);
  await g.press('stop');
  deepEqual(g.log.calls, ['start', 'choose:stop']);
  await g.show({ kind: 'open' });
  equal(g.text(), 'inside');
  equal(g.log.children, 1);
});

timed('開いた後の前半を待つ間も、門の画面を出した後は空にしない', async () => {
  const g = await mount({ front: () => new Promise(() => {}), start: (show) => show({ kind: 'ask', stage: 'requested', actions: ['delete_all', 'stop'] }) });
  await g.show({ kind: 'open' });
  equal(g.text(), '(spinner)|checking');
  deepEqual(g.log.announced, ['askBefore', 'checking']);
});

timed('完了 →「アプリを開く」：待つ間は回る印、開いたら中を 1 度描いて Pro+ を読む', async () => {
  let release;
  const done = { kind: 'done', kept: false, derived: false, notAttached: [], skippedPhotos: 0 };
  const g = await mount({ front: () => new Promise((r) => (release = () => r({ kind: 'nothing' }))), start: (show) => show(done) });
  equal(g.text(), 'done|open');
  await g.press('open');
  equal(g.text(), '(spinner)|checking');
  await React.act(async () => release());
  equal(g.text(), 'inside');
  deepEqual(g.log.calls, ['start', 'loadProPlus']);
  equal(g.log.children, 1);
});

timed('前面へ戻った時だけ流れへ渡す。外したら聞くのをやめる', async () => {
  const g = await mount();
  await g.foreground('background');
  await g.foreground('active');
  deepEqual(g.log.calls, ['start', 'flow.onForeground']);
  await g.unmount();
  equal(g.log.appState.size, 0);
});

timed('起動の続きで消えたと分かった旅行を覚える（前半が 10 秒の後で返っても・後半も）。`cleared`・`waiting` は覚えない', async () => {
  let release;
  const late = await mount({ front: () => new Promise((r) => (release = r)), back: async () => ({ kind: 'done', tripId: 5 }) });
  await late.tick(10_000);
  equal(late.text(), 'inside');
  deepEqual(late.log.gone, [5]);
  await React.act(async () => release({ kind: 'front_done', tripId: 4 }));
  deepEqual(late.log.gone, [5, 4]);
  for (const kind of ['cleared', 'waiting']) {
    const g = await mount({ front: async () => ({ kind, tripId: 9 }), back: async () => ({ kind, tripId: 9 }) });
    await g.foreground('active');
    deepEqual(g.log.gone, [], kind);
  }
});
