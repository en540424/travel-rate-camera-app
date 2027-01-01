/**
 * 予定の画面（`src/app/proplus/schedule.tsx`）の本体を、偽の部品で実行するための試験用の部品（テストではない）。
 * 画面のファイルを TypeScript で変換して読み込み、React・expo-router・画面の部品・フックを偽物に差し替えて呼ぶ。
 * core・翻訳・日付の書式・`internalHref` は本物を使う。これで「画面から core へ渡す値」「どの条件で何を描くか」を、実行して確かめられる
 * （構文木で文字の形を固定するだけだと、条件の書き換え〈`dayList.length > 0` → `activeTrip`〉・渡す値の書き換え〈`range` → `null`〉を見落とす）。
 *
 * 偽物の React：`useState`・`useMemo`・`useRef`・`useCallback`・`useEffect` を最小限に実装し、`render()` で何度でも描き直せる。
 * - `useMemo`・`useCallback`・`useEffect` は**依存の配列を見る**（`Object.is` で 1 つずつ比べる。依存が無ければ毎回）。依存の書き漏らしが、古い値を返す形で試験に出る（2026-12-06 の検品・中2。以前は依存を無視していた）。
 * - 描画の途中の `setState`（React の「前の描画の情報を持つ」書き方）は、描き直してから返す。`render()` は effect を流し、その中の `setState` でも描き直す（利用者の操作の `setState` は、試験が `render()` を呼ぶまで描き直さない）
 * - `useFocusEffect` の関数は、最初の描画の後に 1 回（画面が前面に出た時）、`focus()` で 1 回ずつ（画面に戻って来た動き。前の後片付けを先に呼ぶ）呼ぶ。描いた結果は `{ type, props, children }` の木。部品は型名の文字列。
 * - `AppState`（`appState.emit('active')` で `change` の購読へ配る・外した購読には配らない）・`ref` に付けた `scrollTo`（`scrolls` に溜める）・`unmount()`（後片付けを呼ぶ）・
 *   core の `tripTimeZone` の呼び出しの記録（`calls.tripTimeZone`）
 * - H-X25 5-B B3b：開いている旅行（`useOpenedTrip`）は `state.openedRows`（旅行の id → 行〈`{ id, name, ended, started_at, ended_at }`〉・`null`＝行が無い・`'failed'`・`'loading'`。
 *   書かれていない id は「まだ届かない」＝`loading`）から返す。経路の引数は `state.params.tripId`。別の画面（地図）を立ち上げる時は `state.requireOverrides`（モジュール名 → 偽物。基の表を上書きする）を使う
 */
import fs from 'node:fs';
import { register } from 'node:module';
import ts from 'typescript';

register('./ts-resolve-hook.mjs', import.meta.url);

const tripColors = await import('../../config/trip-colors.ts');
const real = {
  nav: await import('./schedule-nav-core.ts'),
  eventsCore: await import('./events-screen-core.ts'),
  access: await import('./proplus-access-core.ts'),
  flow: await import('./screen-flow-core.ts'),
  tripEvents: await import('./trip-events-core.ts'),
  weekday: await import('../../i18n/weekday-keys.ts'),
  localeDate: await import('../../utils/locale-date-core.ts'),
  places: await import('./places-core.ts'),
  tokens: await import('../../theme/tokens.ts'),
  // H-X25 5-B B3b：経路の引数 `tripId` で旅行を開く（本物の核）と、地図の画面が使う座標の文字（本物）
  opened: await import('./opened-trip-core.ts'),
  attachmentOwner: await import('./attachment-owner-core.ts'),
  tripLinks: await import('./trip-links-core.ts'),
  proplusNav: await import('./proplus-nav-core.ts'),
  mapLink: await import('./map-link-core.ts'),
  // PP-02 の日ごとの流れ（本物の核）
  dayFlow: await import('./schedule-day-flow-core.ts'),
  hub: await import('./trip-hub-core.ts'),
  inbox: await import('./share-inbox-core.ts'),
};
// 日ごとの流れの入力を作る hook は、**本物のソース**を同じ偽物の React で動かす（偽物にすると、画面との配線の誤りが見えない）
const HUB_HOOK_SRC = fs.readFileSync(new URL('../../hooks/use-trip-hub-shared.ts', import.meta.url), 'utf8');
const EMPTY_PROPLUS = { places: [], events: [], reminders: [], listItems: [], notes: [], attachments: [] };
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');
const { createTranslator } = await import('../../i18n/i18n-core.ts');

export function h(type, props, ...children) {
  const flat = [];
  const push = (c) => { if (Array.isArray(c)) c.forEach(push); else if (c !== null && c !== undefined && c !== false && c !== true) flat.push(c); };
  children.forEach(push);
  if (type?.expands) return type({ ...props, children: flat });
  return { type, props: props ?? {}, children: flat };
}

/** 画面の代役の `ProPlusError`：本物と同じく、行ごとの `ThemedText`（誤りの色）にする。読み上げは本物の部品の試験（`proplus-error-announce-render`）が見る */
export const ProPlusErrorStub = Object.assign(
  ({ children }) => h('Fragment', null, [children].flat().map((line) => h('ThemedText', { style: 'error' }, line))),
  { expands: true },
);

/**
 * `FeatureCard` の代役。アイコンの無い見出しのカード（予定の日ごとのカード）は、`SectionCard` と見出しの `ThemedText` に開く
 * （直す前の画面の木と比べられる形。本体を 1 つの `View` で包んだ分は外す）。ほかは型名のまま
 */
const FeatureCardStub = Object.assign(({ children, ...props }) => {
  if (!(props.heading && props.icon === false)) return { type: 'FeatureCard', props, children };
  const body = children.length === 1 && children[0].type === 'View' && Object.keys(children[0].props).length === 0 ? children[0].children : children;
  return h('SectionCard', props.key === undefined ? null : { key: props.key }, h('ThemedText', { style: 'h2', accessibilityRole: 'header' }, props.title), body);
}, { expands: true });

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
  return loadExports(source, requireMap, globals).default;
}

/** `loadModule` と同じ変換・実行で、`exports` の全部を返す（名前付きの export を使う部品用） */
export function loadExports(source, requireMap, globals = {}) {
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
  return module.exports;
}

/** 依存の配列の比べ方（React と同じ：長さが同じで、`Object.is` が全部真。どちらかが無ければ「同じでない」＝毎回やり直す） */
function sameDeps(a, b) {
  return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => Object.is(x, b[i]));
}

/**
 * 地図の部品（`map-canvas.native.tsx`）を、偽の `react-native-maps` で読み込んで `MapCanvas` を返す。`MapCanvas(props)` を呼ぶと、描いた木
 * （`type` が `'MapView'` の要素の `props.initialRegion`・`props.key`）が返る。範囲の決め（`mapCanvasRegion`）は本物の core
 */
export function loadMapCanvas(source) {
  const { MapCanvas } = loadExports(source, {
    react: { Component: class {} },
    'react-native': { StyleSheet: { create: (x) => x } },
    '@/lib/proplus/places-core': real.places,
    '@/theme/tokens': real.tokens,
    './map-canvas-fallback': { MapCanvasFallback: 'MapCanvasFallback' },
    'react-native-maps': { default: 'MapView', Marker: 'Marker' },
  }, { __DEV__: false });
  return MapCanvas;
}

/**
 * 画面を 1 つ立ち上げる。`state` は描く時に毎回読む（`access`・`blocked`・`status`〈保存の読み込み。無ければ `'ready'`〉・`data`・`activeTrip`・`params`・`deviceTz`・`nowMs`・`saveUnknown`・
 * `trips`〈終了した旅行の一覧の読み取りが返す行 `{ id, ended }`。'failed' で失敗。読み取りは非同期なので、待ってから描き直す〉）。
 * 返す：`render()`（描き直して木を返す）・`focus()`（画面に戻って来た動き。前の後片付けを呼んでから `useFocusEffect` の関数を呼び、描き直す）・`pushes`（`router.push` へ渡した値）・
 * `scrolls`（横のチップの並びへ送った `scrollTo` の引数）・`calls.tripTimeZone`（core の `tripTimeZone` へ渡した引数の記録）・
 * `appState`（`emit(next)`：`change` の購読へ配る／`active`：外していない購読の数）・`unmount()`（effect・`useFocusEffect` の後片付けを呼ぶ）
 */
export function mountScreen(source, state) {
  const t = createTranslator(DICTIONARIES, 'ja');
  const pushes = [];
  const mapLinkOpens = [];
  const scrolls = [];
  const calls = { tripTimeZone: [] };
  const listeners = [];
  const slots = [];
  let cursor = 0;
  let focusFns = [];
  let focusCleanups = [];
  let focused = false;
  let pendingEffects = [];
  let inRender = false;
  let flushing = false;
  let renderSet = false;
  let effectSet = false;
  const hooks = {
    useState(init) {
      const i = cursor++;
      if (!(i in slots)) slots[i] = { v: typeof init === 'function' ? init() : init };
      const slot = slots[i];
      return [slot.v, (next) => {
        const v = typeof next === 'function' ? next(slot.v) : next;
        if (Object.is(v, slot.v)) return;
        slot.v = v;
        if (inRender) renderSet = true;
        else if (flushing) effectSet = true;
      }];
    },
    useMemo(fn, deps) {
      const i = cursor++;
      const s = slots[i];
      if (s !== undefined && sameDeps(s.deps, deps)) return s.v;
      const v = fn();
      slots[i] = { deps, v };
      return v;
    },
    useRef(init) { const i = cursor++; if (!(i in slots)) slots[i] = { v: { current: init } }; return slots[i].v; },
    useCallback(fn, deps) { return hooks.useMemo(() => fn, deps); },
    useEffect(fn, deps) {
      const i = cursor++;
      if (!(i in slots)) slots[i] = { deps: undefined, cleanup: undefined, ran: false };
      pendingEffects.push({ i, fn, deps });
    },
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
    'react-native': {
      ScrollView: 'ScrollView',
      View: 'View',
      // `addEventListener(type, handler)` は `{ remove }` を返す（外した購読には `emit` が配らない）
      AppState: { addEventListener: (type, handler) => { const l = { type, handler, removed: false }; listeners.push(l); return { remove() { l.removed = true; } }; } },
    },
    // H-X28 3-A：旅行が無い時の案内（文と2つの道）は共通の部品へ移した。ここでは型名の文字列にして、描いたかだけを見る（中身は no-trip-guide-core.test.mjs が固定）
    '@/components/proplus/no-trip-guide': { NoTripGuide: 'NoTripGuide' },
    // PP-09 単位 D の「AI で提案」。閉じた Build では何も描かない部品（中身は assist-entry-run.test.mjs が固定）
    '@/components/proplus/assist-entry': { AssistEntry: () => null },
    '@/components/proplus/proplus-ui': {
      ...uiParts,
      pp: { screen: 'screen', content: 'content', muted: 'muted', h2: 'h2' },
      joinSubParts: (parts, tt) => { const items = parts.filter(Boolean); return items.length === 0 ? '' : items.reduce((acc, part) => tt('proplus.ui.listJoin', { a: acc, b: part })); },
    },
    '@/components/domain/FeatureHead': { FeatureBand: 'FeatureBand', FeatureCard: FeatureCardStub, FeatureTile: 'FeatureTile' },
    '@/config/trip-colors': tripColors,
    '@/components/themed-text': { ThemedText: 'ThemedText' },
    '@/components/ui/EmptyState': { EmptyState: 'EmptyState' },
    '@/components/ui/PrimaryButton': { PrimaryButton: 'PrimaryButton' },
    '@/components/ui/SecondaryButton': { SecondaryButton: 'SecondaryButton' },
    // PP-09-C：受け箱の案内（中身の試験は share-inbox.test.mjs）
    '@/components/proplus/share-inbox-notice': { ShareInboxNotice: 'ShareInboxNotice' },
    '@/lib/proplus/share-inbox-core': real.inbox,
    '@/stores/share-inbox-store': {
      useShareInboxStore: Object.assign((sel) => sel({ items: [], consumed: new Set() }), { getState: () => ({ items: [], consumed: new Set() }) }),
      consumeSharedItem: () => { throw new Error('not expected while the inbox is empty'); },
    },
    '@/components/ui/SectionCard': { SectionCard: 'SectionCard' },
    '@/hooks/use-proplus': { useRightsSettled: () => true, useRightsState: () => 'settled', useProPlusAccess: () => state.access, useProPlusData: () => ({ data: storeData(), blockedReason: state.blocked ?? null, status: state.status ?? 'ready' }) },
    // 旅行の行を読むだけの hook の偽物（本物の状態の決め `resolveOpenedTripLoad` と同じ結果を返す）。経路で旅行を開いていなければ `idle`
    '@/hooks/use-opened-trip': {
      useOpenedTrip: (route) => {
        const id = real.opened.routeTripToRead(route);
        if (id === null) return real.opened.OPENED_TRIP_IDLE;
        const r = state.openedRows?.[id];
        if (r === undefined || r === 'loading') return real.opened.OPENED_TRIP_LOADING;
        if (r === 'failed') return { status: 'failed', trip: null };
        return { status: 'ready', trip: r };
      },
    },
    '@/lib/proplus/opened-trip-core': real.opened,
    '@/lib/proplus/attachment-owner-core': real.attachmentOwner,
    '@/lib/proplus/trip-links-core': real.tripLinks,
    '@/lib/proplus/proplus-nav-core': real.proplusNav,
    // PP-09-B：地図のリンク。開く hook は、渡された場所を `mapLinkOpens` に記録するだけの偽物（開ける値の決めは本物の core）
    '@/lib/proplus/map-link-core': real.mapLink,
    '@/hooks/use-open-map-link': { useOpenMapLink: () => (place) => mapLinkOpens.push(place) },
    '@/i18n': { useT: () => t, useAppLanguage: () => 'ja' },
    '@/i18n/region-format': { REGION_FORMAT: { clock: '24h' } },
    '@/theme/tokens': real.tokens,
    '@/utils/locale-date-core': real.localeDate,
    '@/lib/proplus/proplus-access-core': real.access,
    '@/lib/proplus/device-services': { deviceTimeZone: () => state.deviceTz },
    '@/lib/proplus/events-screen-core': real.eventsCore,
    // 本物の core。`tripTimeZone` だけ、呼ばれた引数を記録して本物へ渡す（memo が効いているか・依存が足りているかを、呼ばれた回数で見る）
    '@/lib/proplus/schedule-nav-core': { ...real.nav, tripTimeZone: (a) => { calls.tripTimeZone.push(a); return real.nav.tripTimeZone(a); } },
    '@/lib/proplus/screen-flow-core': real.flow,
    '@/lib/proplus/schedule-day-flow-core': real.dayFlow,
    '@/lib/proplus/trip-events-core': real.tripEvents,
    '@/i18n/weekday-keys': real.weekday,
    '@/stores/trip-store': { useTripStore: (sel) => sel({ activeTrip: state.activeTrip }) },
    ...(state.requireOverrides ?? {}),
  };
  // 予定の画面の日ごとの流れ：本物の hook（`useHubPlusInput`）と、その import の偽物。store の値は、入力が同じなら同じ物を返す
  const dataOf = new WeakMap();
  const loads = new Map();
  const loadStatusOf = () => {
    const key = state.blocked ? `blocked:${state.blocked}` : (state.status ?? 'ready') === 'ready' ? 'ok' : 'loading';
    if (!loads.has(key)) loads.set(key, state.blocked ? { status: 'blocked', reason: state.blocked } : { status: key });
    return loads.get(key);
  };
  const storeData = () => {
    const d = state.data;
    if (!dataOf.has(d)) dataOf.set(d, { ...EMPTY_PROPLUS, ...d });
    return dataOf.get(d);
  };
  const readAllTrips = async () => {
    const trips = state.trips;
    if (trips === 'failed') throw new Error('trips');
    return trips ?? [];
  };
  requireMap['@/hooks/use-trip-hub-shared'] = loadExports(HUB_HOOK_SRC, {
    ...requireMap,
    '@/config/feature-flags': { SHOW_PRO: true },
    '@/config/limits': { isTripReadOnly: () => false },
    '@/hooks/use-now': { useNow: () => new Date(state.nowMs) },
    '@/hooks/use-purchases': { useIsPro: () => true },
    '@/hooks/use-trip-reader': { useTripReader: () => ({ readAllTrips }) },
    '@/lib/proplus/trip-hub-core': real.hub,
    '@/stores/deleted-trips-store': { useDeletedTripsStore: (sel) => sel({ ids: new Set() }) },
    '@/stores/fx-store': { useStaleConfirmed: () => false },
    '@/stores/proplus-store': {
      useProPlusStore: (sel) => sel({ data: storeData(), loadStatus: loadStatusOf(), deleteIncomplete: false, saveUnknown: state.saveUnknown ?? false }),
    },
  });
  // 本物の hook を同じ偽物の React で動かす時（PP-09-A）：組み上げた表を受けて、足す偽物を返す
  if (state.extendRequire) Object.assign(requireMap, state.extendRequire(requireMap));
  // 時計：画面の `Date.now()` だけを差し替える（画面は `new Date` を使わない）
  const FakeDate = class extends Date { static now() { return state.nowMs; } };
  const Screen = loadModule(source, requireMap, { Date: FakeDate });
  // 描いた木の中の `ref`（`{ current }` の形）に、`scrollTo` を持つ偽の部品を付ける（React が commit で付けるのと同じ）
  const attachRefs = (node) => {
    if (node === null || typeof node !== 'object') return;
    const r = node.props?.ref;
    if (r !== null && typeof r === 'object' && 'current' in r) r.current = { scrollTo: (o) => scrolls.push(o) };
    for (const c of node.children ?? []) attachRefs(c);
  };
  // commit の後の effect。依存が前と同じなら流さない。前の後片付けを先に呼ぶ。流した中の `setState` があれば true
  const flushEffects = () => {
    const list = pendingEffects;
    pendingEffects = [];
    flushing = true;
    effectSet = false;
    try {
      for (const { i, fn, deps } of list) {
        const s = slots[i];
        if (s.ran && sameDeps(s.deps, deps)) continue;
        if (typeof s.cleanup === 'function') s.cleanup();
        s.cleanup = fn();
        s.deps = deps;
        s.ran = true;
      }
    } finally { flushing = false; }
    return effectSet;
  };
  // `useFocusEffect` の関数を呼ぶ（返った後片付けを覚える）。流した中の `setState` があれば true
  const runFocus = () => {
    flushing = true;
    effectSet = false;
    try {
      for (const fn of focusFns) { const c = fn(); if (typeof c === 'function') focusCleanups.push(c); }
    } finally { flushing = false; }
    return effectSet;
  };
  const blur = () => { const list = focusCleanups; focusCleanups = []; for (const c of list) c(); };
  const render = () => {
    let out;
    for (let round = 0; ; round += 1) {
      if (round > 25) throw new Error('harness: re-render loop (effects)');
      for (let pass = 0; ; pass += 1) {
        if (pass > 25) throw new Error('harness: re-render loop (setState during render)');
        cursor = 0;
        focusFns = [];
        pendingEffects = [];
        renderSet = false;
        inRender = true;
        try { out = Screen(); } finally { inRender = false; }
        if (!renderSet) break; // 描画の途中の setState は、描き直して前の結果を捨てる（React と同じ）
      }
      attachRefs(out);
      let again = flushEffects();
      if (!focused) { focused = true; again = runFocus() || again; } // 画面が前面に出た時に 1 回
      if (!again) return out;
    }
  };
  return {
    render,
    focus() { blur(); runFocus(); return render(); },
    unmount() {
      blur();
      for (const s of slots) if (s !== undefined && typeof s.cleanup === 'function') { const c = s.cleanup; s.cleanup = undefined; c(); }
    },
    pushes,
    mapLinkOpens,
    scrolls,
    calls,
    appState: {
      /** 外していない `change` の購読の数 */
      get active() { return listeners.filter((l) => !l.removed && l.type === 'change').length; },
      /** `next`（'active'・'background'・'inactive'）を、外していない `change` の購読へ配る。描き直しは試験が `render()` で行う */
      emit(next) { for (const l of [...listeners]) if (!l.removed && l.type === 'change') l.handler(next); },
    },
    get focusCount() { return focusFns.length; },
  };
}

export function readSource(url) {
  return fs.readFileSync(url, 'utf8').replace(/\r\n/g, '\n');
}

/** 描いた木から、一覧の要約を取る：日ごとの見出しと行（題・副）。空きの文（`gaps`。日ごとの流れ）。空の日の案内・空の案内・日の並び（チップの文字）・矢印の状態・目立たせた行 */
export function summarize(tree) {
  const sections = findAll(tree, 'SectionCard').map((card) => {
    const head = findAll(card, 'ThemedText').find((n) => n.props.style === 'h2');
    const gapViews = findAll(card, 'View').filter((v) => v.props.accessible);
    const inGap = new Set(gapViews.flatMap((v) => findAll(v, 'ThemedText')));
    return {
      heading: head ? textOf(head) : null,
      gaps: gapViews.map(textOf),
      rows: [...findAll(card, 'Row'), ...findAll(card, 'LinkRow')].map((r) => ({ title: r.props.title, sub: r.props.sub })),
      note: findAll(card, 'ThemedText').filter((n) => n.props.style === 'muted' && !inGap.has(n)).map(textOf),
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
