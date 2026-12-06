/**
 * 予定の画面（`src/app/proplus/schedule.tsx`）の本体を、偽の部品で実行するための試験用の部品（テストではない）。
 * 画面のファイルを TypeScript で変換して読み込み、React・expo-router・画面の部品・フックを偽物に差し替えて呼ぶ。
 * core・翻訳・日付の書式・`internalHref` は本物を使う。これで「画面から core へ渡す値」「どの条件で何を描くか」を、実行して確かめられる
 * （構文木で文字の形を固定するだけだと、条件の書き換え〈`dayList.length > 0` → `activeTrip`〉・渡す値の書き換え〈`range` → `null`〉を見落とす）。
 *
 * 偽物の React：`useState`・`useMemo`・`useRef`・`useCallback` を最小限に実装し、`render()` で何度でも描き直せる。
 * `useFocusEffect` の関数は `focus()` で呼ぶ（画面に戻って来た動き）。描いた結果は `{ type, props, children }` の木。部品は型名の文字列。
 */
import fs from 'node:fs';
import { register } from 'node:module';
import ts from 'typescript';

register('./ts-resolve-hook.mjs', import.meta.url);

const real = {
  nav: await import('./schedule-nav-core.ts'),
  eventsCore: await import('./events-screen-core.ts'),
  access: await import('./proplus-access-core.ts'),
  flow: await import('./screen-flow-core.ts'),
  tripEvents: await import('./trip-events-core.ts'),
  weekday: await import('../../i18n/weekday-keys.ts'),
  localeDate: await import('../../utils/locale-date-core.ts'),
};
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');
const { createTranslator } = await import('../../i18n/i18n-core.ts');

export function h(type, props, ...children) {
  const flat = [];
  const push = (c) => { if (Array.isArray(c)) c.forEach(push); else if (c !== null && c !== undefined && c !== false && c !== true) flat.push(c); };
  children.forEach(push);
  return { type, props: props ?? {}, children: flat };
}

/** 木の中の、型名が `type` の要素を全部（深さ優先・出てくる順） */
export function findAll(node, type) {
  const out = [];
  const walk = (n) => {
    if (n === null || typeof n !== 'object') return;
    if (n.type === type) out.push(n);
    for (const c of n.children ?? []) walk(c);
  };
  walk(node);
  return out;
}

/** 要素の中の文字（子孫の文字を全部つなぐ） */
export function textOf(node) {
  if (node === null || node === undefined) return '';
  if (typeof node !== 'object') return String(node);
  return (node.children ?? []).map(textOf).join('');
}

/** TypeScript（JSX）の文を CommonJS に変換して、`require` を差し替えて実行し、`default` を返す */
export function loadModule(source, requireMap, globals = {}) {
  const js = ts.transpileModule(source.replace(/\r\n/g, '\n'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, jsxFactory: 'h', jsxFragmentFactory: 'Fragment' },
  }).outputText;
  const module = { exports: {} };
  const req = (name) => {
    if (!(name in requireMap)) throw new Error(`no fake provided for import: ${name}`);
    return requireMap[name];
  };
  const names = ['require', 'module', 'exports', 'h', 'Fragment', ...Object.keys(globals)];
  new Function(...names, js)(req, module, module.exports, h, 'Fragment', ...Object.values(globals));
  return module.exports.default;
}

/**
 * 画面を 1 つ立ち上げる。`state` は描く時に毎回読む（`access`・`blocked`・`data`・`activeTrip`・`params`・`deviceTz`・`nowMs`）。
 * 返す：`render()`（描き直して木を返す）・`focus()`（画面に戻って来た動き。`useFocusEffect` の関数を呼び、描き直す）・`pushes`（`router.push` へ渡した値）
 */
export function mountScreen(source, state) {
  const t = createTranslator(DICTIONARIES, 'ja');
  const pushes = [];
  let slots = [];
  let cursor = 0;
  let focusFns = [];
  const hooks = {
    useState(init) {
      const i = cursor++;
      if (!(i in slots)) slots[i] = { v: typeof init === 'function' ? init() : init };
      const slot = slots[i];
      return [slot.v, (next) => { slot.v = typeof next === 'function' ? next(slot.v) : next; }];
    },
    useMemo(fn) { cursor++; return fn(); },
    useRef(init) { const i = cursor++; if (!(i in slots)) slots[i] = { v: { current: init } }; return slots[i].v; },
    useCallback(fn) { cursor++; return fn; },
  };
  const str = (name) => name;
  const uiParts = Object.fromEntries(['AccessNotice', 'Chip', 'LinkRow', 'Notice', 'StepButton', 'Row'].map((n) => [n, str(n)]));
  const requireMap = {
    'expo-router': {
      router: { push: (x) => pushes.push(x) },
      useLocalSearchParams: () => state.params ?? {},
      useFocusEffect: (fn) => { focusFns.push(fn); },
    },
    react: hooks,
    'react-native': { ScrollView: 'ScrollView', View: 'View' },
    // H-X28 3-A：旅行が無い時の案内（文と2つの道）は共通の部品へ移した。ここでは型名の文字列にして、描いたかだけを見る（中身は no-trip-guide-core.test.mjs が固定）
    '@/components/proplus/no-trip-guide': { NoTripGuide: 'NoTripGuide' },
    '@/components/proplus/proplus-ui': {
      ...uiParts,
      pp: { screen: 'screen', content: 'content', muted: 'muted', h2: 'h2' },
      joinSubParts: (parts, tt) => { const items = parts.filter(Boolean); return items.length === 0 ? '' : items.reduce((acc, part) => tt('proplus.ui.listJoin', { a: acc, b: part })); },
    },
    '@/components/themed-text': { ThemedText: 'ThemedText' },
    '@/components/ui/EmptyState': { EmptyState: 'EmptyState' },
    '@/components/ui/PrimaryButton': { PrimaryButton: 'PrimaryButton' },
    '@/components/ui/SecondaryButton': { SecondaryButton: 'SecondaryButton' },
    '@/components/ui/SectionCard': { SectionCard: 'SectionCard' },
    '@/hooks/use-proplus': { useProPlusAccess: () => state.access, useProPlusData: () => ({ data: state.data, blockedReason: state.blocked ?? null }) },
    '@/i18n': { useT: () => t, useAppLanguage: () => 'ja' },
    '@/i18n/region-format': { REGION_FORMAT: { clock: '24h' } },
    '@/utils/locale-date-core': real.localeDate,
    '@/lib/proplus/proplus-access-core': real.access,
    '@/lib/proplus/device-services': { deviceTimeZone: () => state.deviceTz },
    '@/lib/proplus/events-screen-core': real.eventsCore,
    '@/lib/proplus/schedule-nav-core': real.nav,
    '@/lib/proplus/screen-flow-core': real.flow,
    '@/lib/proplus/trip-events-core': real.tripEvents,
    '@/i18n/weekday-keys': real.weekday,
    '@/stores/trip-store': { useTripStore: (sel) => sel({ activeTrip: state.activeTrip }) },
  };
  // 時計：画面の `Date.now()` だけを差し替える（画面は `new Date` を使わない）
  const FakeDate = class extends Date { static now() { return state.nowMs; } };
  const Screen = loadModule(source, requireMap, { Date: FakeDate });
  const render = () => {
    cursor = 0;
    focusFns = [];
    return Screen();
  };
  return {
    render,
    focus() { for (const fn of focusFns) fn(); return render(); },
    pushes,
    get focusCount() { return focusFns.length; },
  };
}

export function readSource(url) {
  return fs.readFileSync(url, 'utf8').replace(/\r\n/g, '\n');
}

/** 描いた木から、一覧の要約を取る：日ごとの見出しと行（題・副）。空の日の案内・空の案内・日の並び（チップの文字）・矢印の状態・目立たせた行 */
export function summarize(tree) {
  const sections = findAll(tree, 'SectionCard').map((card) => {
    const head = findAll(card, 'ThemedText').find((n) => n.props.style === 'h2');
    return {
      heading: head ? textOf(head) : null,
      rows: [...findAll(card, 'Row'), ...findAll(card, 'LinkRow')].map((r) => ({ title: r.props.title, sub: r.props.sub })),
      note: findAll(card, 'ThemedText').filter((n) => n.props.style === 'muted').map(textOf),
    };
  });
  return {
    sections,
    emptyState: findAll(tree, 'EmptyState').map((e) => [e.props.title, e.props.body]),
    chips: findAll(tree, 'Chip').map((c) => ({ label: c.props.label, selected: Boolean(c.props.selected) })),
    steps: findAll(tree, 'StepButton').map((s) => ({ label: s.props.label, disabled: s.props.disabled })),
    highlighted: findAll(tree, 'LinkRow').filter((r) => r.props.highlighted).map((r) => r.props.title),
    mapLinks: findAll(tree, 'LinkRow').filter((r) => r.props.action).length,
  };
}
