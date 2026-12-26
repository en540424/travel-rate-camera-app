/**
 * UX-02 U1：**本物の expo-router**（`node_modules/expo-router/build` の ExpoRoot・routing・routingQueue・linking・Stack・Tabs・core・routers）を
 * node で描く土台。偽物は端末の口（react-native・expo の native の部品）と、native の画面の入れ物（`NativeStackView`）だけ。
 * 画面の一覧はメモリの上の `require.context`。`.ios`／`.native` の版がある物は、iPhone と同じくそちらを読む。
 */
import { existsSync } from 'node:fs';
import Module from 'node:module';
import { join } from 'node:path';

import { React, h, load, render, require } from './mini-render.mjs';

process.env.EXPO_OS = 'ios';
globalThis.__DEV__ = false;
globalThis.requestAnimationFrame ??= (run) => setTimeout(run, 0);
globalThis.cancelAnimationFrame ??= (id) => clearTimeout(id);

/** 端末の口の記録と、押す物 */
export const device = { alerts: [], urlListeners: new Set(), initialURL: null, pressables: [] };

const Host = ({ children }) => h('v', null, typeof children === 'function' ? children({ pressed: false }) : children);
const Pressable = (props) => {
  React.useEffect(() => {
    device.pressables.push(props);
    return () => void device.pressables.splice(device.pressables.indexOf(props), 1);
  });
  return Host(props);
};
/** 名前を知らない部品・関数は、大文字始まり＝子だけを描く部品、ほかは何もしない関数 */
const loose = (known) =>
  new Proxy(known, {
    get: (target, key) => {
      if (key in target || typeof key === 'symbol') return target[key];
      if (key === '__esModule') return false;
      return (target[key] = /^[A-Z]/.test(key) ? Host : () => undefined);
    },
  });
class AnimatedValue {
  constructor(value) { this.value = value; }
  setValue(value) { this.value = value; }
  interpolate() { return this; }
  addListener() { return 0; }
  removeListener() {}
  stopAnimation() {}
}
const animation = () => ({ start: (done) => done?.({ finished: true }), stop() {} });
const subscription = () => ({ remove() {} });
const reactNative = loose({
  Platform: { OS: 'ios', Version: '18', isPad: false, isTV: false, select: (o) => ('ios' in o ? o.ios : 'native' in o ? o.native : o.default) },
  StyleSheet: { create: (o) => o, flatten: (s) => (Array.isArray(s) ? Object.assign({}, ...s.flat(Infinity).filter(Boolean)) : s ?? {}), compose: (a, b) => [a, b], absoluteFill: {}, absoluteFillObject: {}, hairlineWidth: 1 },
  Pressable,
  Animated: loose({ Value: AnimatedValue, timing: animation, spring: animation, parallel: animation, createAnimatedComponent: (c) => c, event: () => () => {} }),
  Easing: loose({ bezier: () => (x) => x, inOut: (f) => f, in: (f) => f, out: (f) => f }),
  Dimensions: { get: () => ({ width: 390, height: 844, scale: 3, fontScale: 1 }), addEventListener: subscription },
  useWindowDimensions: () => ({ width: 390, height: 844, scale: 3, fontScale: 1 }),
  useColorScheme: () => 'light',
  Alert: { alert: (title, body, buttons, options) => device.alerts.push({ title, body, buttons, options }) },
  BackHandler: { addEventListener: subscription },
  Keyboard: { dismiss() {}, addListener: subscription },
  AccessibilityInfo: { announceForAccessibility() {}, addEventListener: subscription, isReduceMotionEnabled: async () => false },
  AppState: { currentState: 'active', addEventListener: subscription },
  Linking: { addEventListener: subscription, getInitialURL: async () => device.initialURL, openURL: async () => {} },
  I18nManager: { isRTL: false, getConstants: () => ({ isRTL: false }) },
  PixelRatio: { get: () => 3, roundToNearestPixel: (n) => n, getFontScale: () => 1 },
  InteractionManager: { runAfterInteractions: (run) => (run?.(), { cancel() {} }), createInteractionHandle: () => 0, clearInteractionHandle() {} },
  NativeModules: {},
  UIManager: { getViewManagerConfig: () => null, hasViewManagerConfig: () => false },
  TurboModuleRegistry: { get: () => null, getEnforcing: () => loose({}) },
});

const expoLinking = loose({
  createURL: (path) => `travelratecameraapp://${path.replace(/^\//, '')}`,
  getLinkingURL: () => device.initialURL,
  addEventListener: (_, listener) => {
    device.urlListeners.add(listener);
    return { remove: () => device.urlListeners.delete(listener) };
  },
  openURL: async () => {},
});
const frame = { x: 0, y: 0, width: 390, height: 844 };
const insets = { top: 0, left: 0, right: 0, bottom: 0 };
const SafeAreaInsetsContext = React.createContext(insets);
const SafeAreaFrameContext = React.createContext(frame);
const safeArea = loose({ SafeAreaProvider: ({ children }) => children, SafeAreaInsetsContext, SafeAreaFrameContext, useSafeAreaInsets: () => insets, useSafeAreaFrame: () => frame, initialWindowMetrics: { frame, insets } });

const NativeStackView = ({ state, descriptors }) => h('stack', null, state.routes.map((r) => h('scr', { key: r.key }, descriptors[r.key].render())));

const leaf = {
  'react-native': reactNative,
  'expo-linking': expoLinking,
  'expo/dom': { IS_DOM: false },
  'expo-modules-core': loose({ Platform: { OS: 'ios' }, requireNativeModule: () => loose({}), requireOptionalNativeModule: () => null, requireNativeViewManager: () => Host, EventEmitter: class { addListener() { return subscription(); } }, NativeModule: class {}, SharedObject: class {}, registerWebModule: (x) => x, UnavailabilityError: Error, CodedError: Error }),
  'expo-constants': { __esModule: true, default: { expoConfig: { extra: {} }, executionEnvironment: 'bare' }, ExecutionEnvironment: { StoreClient: 'storeClient', Bare: 'bare' }, AppOwnership: {} },
  'expo-glass-effect': loose({ isLiquidGlassAvailable: () => false, isGlassEffectAPIAvailable: () => false }),
  'expo-symbols': loose({}),
  'expo-splash-screen': loose({ hideAsync: async () => {}, preventAutoHideAsync: async () => {} }),
  'react-native-screens': loose({ enableScreens() {}, screensEnabled: () => false, featureFlags: { experiment: {}, stable: {} } }),
  'react-native-safe-area-context': safeArea,
  'expo-status-bar': loose({}),
  '@expo/metro-runtime': {},
  'expo-asset': loose({}),
  expo: loose({ __esModule: false, isRunningInExpoGo: () => false, requireNativeModule: () => loose({}), requireOptionalNativeModule: () => null, requireNativeView: () => Host }),
};

const BUILD = join('node_modules', 'expo-router', 'build');
const originalLoad = Module._load;
const originalResolve = Module._resolveFilename;
Module._load = function (request, parent, isMain) {
  if (request in leaf) return leaf[request];
  if (/\.(png|jpg|gif|ttf|css)$/.test(request)) return 1;
  if (/^expo\/|^\.\.\/dom\/global$/.test(request)) return loose({ __esModule: false, IS_DOM: false });
  if (/^(react-native|react-native-screens|react-native-safe-area-context|expo-symbols|expo-glass-effect|@expo\/ui|react-native-reanimated|react-native-worklets|react-native-gesture-handler|@react-native-masked-view|@react-native)(\/|$)/.test(request)) return loose({ __esModule: false });
  return originalLoad.call(this, request, parent, isMain);
};
Module._resolveFilename = function (request, parent, ...rest) {
  if (request.startsWith('.') && parent?.filename?.includes(BUILD)) {
    for (const ext of ['.ios.js', '.native.js']) {
      const candidate = join(parent.filename, '..', request + ext);
      if (existsSync(candidate)) return candidate;
    }
  }
  return originalResolve.call(this, request, parent, ...rest);
};
/** native の画面の入れ物だけを差し替える（`NativeStackView`） */
{
  const build = join(require.resolve('expo-router/package.json'), '..', 'build', 'react-navigation', 'native-stack', 'views');
  for (const name of ['NativeStackView.native.js', 'NativeStackView.js', 'NativeStackView.ios.js']) {
    const filename = join(build, name);
    if (!existsSync(filename)) continue;
    const module = new Module(filename);
    Object.assign(module, { filename, loaded: true, exports: { NativeStackView } });
    Module._cache[filename] = module;
  }
}

const BASE = join(require.resolve('expo-router/package.json'), '..', 'build');
export const expoRouter = require(`${BASE}/index.js`);
export const reactNavigation = require('expo-router/react-navigation');
const { ExpoRoot } = require(`${BASE}/ExpoRoot.js`);
const { inMemoryContext } = require(`${BASE}/testing-library/context-stubs.js`);
const { store } = require(`${BASE}/global-state/router-store.js`);
const { routingQueue } = require(`${BASE}/global-state/routingQueue.js`);

export { React, h, load, require, store, Host };

const tick = () => new Promise((resolve) => setTimeout(resolve, 15));

/** いま画面に在る部品の数（名前ごと）。`screen(name)` が数える */
export const mounted = new Map();
/** 名前だけの画面。描かれた数を数え、`view` があればそれも描く */
export function screen(name, View) {
  return function Screen() {
    React.useEffect(() => {
      mounted.set(name, (mounted.get(name) ?? 0) + 1);
      return () => mounted.set(name, mounted.get(name) - 1);
    }, []);
    return View ? h(View) : h('p', null, name);
  };
}

/**
 * アプリを起こす。`routes` は `{ '(tabs)/index': 部品 | モジュール }`（拡張子なし）。
 * `url` は、閉じた状態から開くリンク。何も処理しない action と console.error は、`close()` で落とす
 */
export async function startApp(routes, { url = null } = {}) {
  Object.assign(device, { initialURL: url });
  device.alerts.length = 0;
  mounted.clear();
  routingQueue.queue = [];
  const errors = [];
  const original = console.error;
  console.error = (...args) => errors.push(args.join(' '));
  const view = await render(h(ExpoRoot, { context: inMemoryContext(routes) }));
  const act = async (run) => {
    await view.act(async () => {
      await run?.();
      await tick();
    });
    await view.act(tick);
  };
  await act();
  /** アプリの root の Stack（expo-router の `__root` の下） */
  const root = () => store.navigationRef.current.getRootState().routes[0].state;
  const focused = (state = root()) => {
    const route = state.routes[state.index ?? state.routes.length - 1];
    return route.state ? `${route.name}/${focused(route.state)}` : route.name;
  };
  const find = (names) => names.reduce((route, name) => route?.state?.routes.find((r) => r.name === name), { state: root() });
  return {
    act,
    root,
    /** 描いている全部の文字（下に隠れた画面の分も） */
    text: () => view.text(),
    focused,
    /** root の Stack の画面の名前の並び */
    stack: () => root().routes.map((r) => r.name),
    tabs: () => root().routes.filter((r) => r.name === '(tabs)'),
    /** 名前をたどった route（例：`('(tabs)', '(records)')`） */
    route: (...names) => find(names),
    router: (method, ...args) => act(() => expoRouter.router[method](...args)),
    /** 下タブを指で押す（本物の `BottomTabBar` のボタンの onPress） */
    press: async (title) => {
      const buttons = device.pressables.filter((p) => p['aria-label']?.startsWith(`${title}, tab,`));
      if (buttons.length !== 1) throw new Error(`下タブ「${title}」のボタンが ${buttons.length} 個：${device.pressables.map((p) => p['aria-label'])}`);
      await act(() => buttons[0].onPress({ preventDefault() {}, defaultPrevented: false }));
    },
    /** 起動中に外のリンクが届く */
    open: (link) => act(() => device.urlListeners.forEach((listener) => listener({ url: link }))),
    close: async () => {
      await view.unmount();
      await tick();
      console.error = original;
      if (errors.length > 0) throw new Error(`console.error：${errors.join('\n')}`);
    },
  };
}
