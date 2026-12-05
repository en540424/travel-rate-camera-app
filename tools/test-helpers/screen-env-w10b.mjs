/**
 * 試験の道具（W-10b）：旅行の画面を動かす環境（偽の依存・呼び出しの記録）と、画面を読み込む関数。
 * `screen-harness-w10b.mjs`（実行系）の上に、シナリオ（プラン・出所・同意・旅行の状態・確認待ち）から偽の依存を作る。
 * 本物を使う物：`fx-screen-core`・`fx-trip-screen-core`・`fx-actions-core`（`createFxActions`）・通貨の表・入力の検査・辞書（ja）。
 * 偽の物：React・部品・`expo-router`・旅行の書き込み（記録して返す）・置き場（読み書きの数を数える）・`useFx`（呼ばれた契機を記録する）。
 */
import { register } from 'node:module';

import { collect, component, createElement, flatten, Fragment, loadModuleText, makeRuntime, real, readSrc } from './screen-harness-w10b.mjs';

globalThis.__DEV__ = false;
register('../../src/lib/proplus/ts-resolve-hook.mjs', import.meta.url);

const [CORE, TCORE, ACORE, CLOCK, CUR, DICT, I18N, FXTEXT, HOME, RATECHECK, INPUT, MONEY, RSRC, PICK, DEC, DNF, FLAGS, TRI] = await Promise.all([
  real('lib/fx/fx-screen-core.ts'),
  real('lib/fx/fx-trip-screen-core.ts'),
  real('lib/fx/fx-actions-core.ts'),
  real('lib/fx/trip-rate-clock-core.ts'),
  real('constants/currencies.ts'),
  real('i18n/dict/index.ts'),
  real('i18n/i18n-core.ts'),
  real('i18n/fx-text.ts'),
  real('utils/home-currency-core.ts'),
  real('utils/rate-check-core.ts'),
  real('utils/trip-rate-input-core.ts'),
  real('utils/money-core.ts'),
  real('utils/rate-source-core.ts'),
  real('lib/currency-picker-core.ts'),
  real('utils/decimal-input.ts'),
  real('i18n/device-number-format.ts'),
  real('config/feature-flags.ts'),
  real('utils/trip-rate-input-core.ts'),
]);

export const CORES = { CORE, TCORE, ACORE, CUR, FXTEXT, CLOCK };
export const hourAgo = () => new Date(Date.now() - 3600e3).toISOString();

export const tripRow = (over = {}) => ({
  id: 1, name: '欧州', budget_jpy: 60000, base_currency: 'USD', target_currency: 'JPY', manual_rate: 150, started_at: null, ended_at: null,
  is_active: 1, created_at: '2026-12-01 00:00:00', updated_at: '2026-12-01 00:00:00', archived_at: null,
  rate_mode: null, auto_rate: null, auto_rate_local: null, auto_rate_home: null, auto_rate_date: null, auto_rate_provider: null, auto_rate_fetched_at: null,
  ...over,
});
export const autoTripRow = (over = {}) =>
  tripRow({
    rate_mode: 'auto', manual_rate: 0, auto_rate: 150, auto_rate_local: 'USD', auto_rate_home: 'JPY',
    auto_rate_date: new Date().toISOString().slice(0, 10), auto_rate_provider: 'frankfurter', auto_rate_fetched_at: hourAgo(), ...over,
  });

/** 保存してあるスナップショット（USD 基準。JPY・EUR・KRW） */
export const snapshot = (over = {}) => ({
  schema: 1, base: 'USD', provider: 'frankfurter', via: 'relay', fetchedAt: hourAgo(), receivedAt: hourAgo(),
  rates: { USD: { rate: 1, date: '2026-12-03' }, JPY: { rate: 150, date: '2026-12-03' }, EUR: { rate: 0.9, date: '2026-12-03' }, KRW: { rate: 1300, date: '2026-12-03' } },
  suspect: [], ...over,
});

/**
 * シナリオ（既定値つき）：
 *   plan・sourceReady・allowMock・web（Web の本番）・consent（'present'｜'outdated'｜'absent'｜'unreadable'）・snapshot・trip・activeTripId・
 *   pending（確認待ち）・refreshResult（契機 → 結果）・trips（旅行の書き込みの結果の差し替え）・isReadOnly・staleConfirmed
 */
export function normalize(scn = {}) {
  return {
    plan: 'free', sourceReady: false, allowMock: false, web: false, consent: 'absent', snapshot: null, trip: tripRow(), activeTripId: undefined,
    pending: null, lastFailure: null, refreshResult: null, trips: {}, isReadOnly: false, staleConfirmed: false, screen: 'trip-edit', ...scn,
  };
}

export async function makeEnv(rawScn) {
  const scn = normalize(rawScn);
  const log = {
    refresh: [], alerts: [], router: [], editTrip: [], saveRate: [], switchToAuto: [], switchToManual: [], changeLocal: [], switchTrip: [],
    confirmWrites: [], kvReads: 0, kvWrites: 0, decide: [], clearPending: 0, confirmStale: [], hooks: [], haptics: 0, storageCalls: [],
  };
  const state = { pendingSurge: scn.pending, lastFailure: scn.lastFailure, activeTrip: scn.activeTripRow ?? scn.trip, alerts: [] };
  const activeTripId = scn.activeTripId === undefined ? scn.trip.id : scn.activeTripId;
  const tier = scn.plan;

  const storage = {
    readConsentStatus: async () => { log.kvReads += 1; return scn.consent === 'absent' ? 'absent' : scn.consent; },
    readPeriodicUpdate: async () => { log.kvReads += 1; return null; },
    readState: async () => { log.kvReads += 1; return { lastAttemptAt: null, lastSuccessAt: null, lastError: null, consecutiveFailures: 0, nextAutoAttemptAt: null, tripUpdateFailure: null }; },
    readSnapshot: async () => { log.kvReads += 1; return scn.snapshot; },
    writeConsent: async () => { log.kvWrites += 1; return true; },
    writePeriodicUpdate: async () => { log.kvWrites += 1; return true; },
  };

  const rt = makeRuntime();
  const R = rt.R;
  const React = { createElement, Fragment, ...R };
  const t = I18N.createTranslator(DICT.DICTIONARIES, 'ja');

  const tripOps = {
    editTrip: async (id, fields) => { log.editTrip.push({ id, fields }); return 'editOutcome' in scn.trips ? scn.trips.editOutcome : { ok: true }; },
    switchTrip: async (id) => { log.switchTrip.push(id); return { blocked: false }; },
    removeTrip: async () => {}, restoreTrip: async () => ({ blocked: false }),
    isReadOnlyTrip: () => scn.isReadOnly,
    switchTripToAuto: async (id, value) => { log.switchToAuto.push({ id, value }); return scn.trips.switchToAuto ?? true; },
    switchTripToManual: async (id, rate) => { log.switchToManual.push({ id, rate }); return scn.trips.switchToManual ?? true; },
    changeAutoTripLocalCurrency: async (id, local, value) => { log.changeLocal.push({ id, local, value }); return scn.trips.changeLocal ?? true; },
    confirmTripAutoRate: async (id, value, now) => { log.confirmWrites.push({ id, value, now }); if (scn.confirmThrows) throw new Error('write failed'); return scn.trips.confirm ?? true; },
  };

  const actions = ACORE.createFxActions({
    storage, tier, now: () => new Date(),
    available: () => !scn.web,
    parseValue: (v) => (v && typeof v === 'object' ? v : null),
    readTrip: async () => scn.confirmTarget ?? scn.trip,
    confirmTripAutoRate: tripOps.confirmTripAutoRate,
    sourceReady: () => scn.sourceReady,
    allowMock: () => scn.allowMock,
    pending: { get: () => state.pendingSurge, clear: () => { log.clearPending += 1; state.pendingSurge = null; rt.touch(); } },
  });

  const useFxStore = (selector) => selector(state);
  useFxStore.getState = () => ({ confirmStale: (id, at) => log.confirmStale.push([id, at]), clearPendingSurge: () => { state.pendingSurge = null; } });

  const alert = (title, message, buttons) => { log.alerts.push({ title, message, buttons: (buttons ?? []).map((b) => b.text) }); state.lastAlert = { title, message, buttons: buttons ?? [] }; };
  const router = {
    back: () => log.router.push('back'),
    push: (x) => log.router.push(['push', x]),
    replace: (x) => log.router.push(['replace', x]),
  };

  const tokens = new Proxy({}, { get: (_, k) => k });
  const token = new Proxy({}, { get: (_, k) => new Proxy({}, { get: (__, kk) => `${String(k)}.${String(kk)}` }) });
  const comps = (...names) => Object.fromEntries(names.map((n) => [n, component(n)]));

  const modules = {
    'expo-router': { router, useFocusEffect: (cb) => R.useEffect(cb, []), useLocalSearchParams: () => ({ id: String(scn.trip.id) }) },
    'expo-haptics': { notificationAsync: () => { log.haptics += 1; }, NotificationFeedbackType: { Success: 'Success' } },
    'react-native': { Alert: { alert }, Platform: { OS: scn.web ? 'web' : 'ios' }, StyleSheet: { create: (s) => s, hairlineWidth: 1 }, ...comps('Pressable', 'ScrollView', 'TextInput', 'View', 'KeyboardAvoidingView') },
    '@/components/themed-text': comps('ThemedText'),
    '@/components/domain': comps('CurrencyFlagImage'),
    '@/components/domain/TripLimitSheet': comps('TripLimitSheet'),
    '@/components/number-input-error': comps('NumberInputError'),
    '@/constants/currencies': CUR,
    '@/config/feature-flags': FLAGS,
    '@/lib/currency-picker-core': PICK,
    '@/lib/currency-recent': { getRecentCurrencies: async () => [] },
    '@/hooks/use-all-history': { useAllHistory: () => ({ tripMap: new Map([[scn.trip.id, scn.trip]]) }) },
    '@/hooks/use-purchases': { useIsPro: () => scn.plan !== 'free' },
    '@/hooks/use-rates': { useRates: () => ({ saveRate: async (c, r) => { log.saveRate.push([c, r]); } }) },
    '@/hooks/use-trips': { useTrips: () => ({ activeTrip: state.activeTrip, ...tripOps }) },
    '@/hooks/use-rate-labels': { useRateLabels: () => ({}) },
    '@/hooks/use-resolved-trip-rate': {
      useResolvedTripRate: (trip, staleConfirmed = false) => { log.hooks.push(['resolved', staleConfirmed]); return trip == null ? null : CLOCK.resolveForRender(trip, new Date(), staleConfirmed); },
    },
    '@/theme/tokens': { color: token.color, radius: token.radius, shadow: { cta: {}, raised: {}, card: {} } },
    '@/utils/format': {
      homeSymbol: (c) => `sym:${c}`, formatFixed2Amount: (n) => `f2:${n}`, formatHomeAmount: (n, c) => `home:${n}:${c}`,
      formatManualRate: (rate, local, home, labels, src) => `rate:${rate}:${local}:${home}:${JSON.stringify(src ?? null)}`, formatPlainAmount: (n) => `p:${n}`,
    },
    '@/utils/home-currency-core': HOME,
    '@/utils/money-core': MONEY,
    '@/utils/rate-source-core': RSRC,
    '@/utils/rate-check-core': RATECHECK,
    '@/utils/trip-rate-input-core': INPUT,
    '@/utils/decimal-input': DEC,
    '@/i18n/device-number-format': DNF,
    '@/i18n': { useT: () => t },
    '@/i18n/fx-text': FXTEXT,
    '@/lib/fx/fx-screen-core': CORE,
    '@/lib/fx/fx-trip-screen-core': TCORE,
    // 新しい画面だけが取り込む
    '@/hooks/use-fx': { useFx: () => ({ tier, refresh: async (trigger) => { log.refresh.push(trigger); return scn.refreshResult ? scn.refreshResult(trigger) : { status: 'skipped', reason: 'not_due' }; } }) },
    '@/hooks/use-fx-actions': { useFxActions: () => actions },
    '@/stores/fx-store': { useFxStore, useStaleConfirmed: () => scn.staleConfirmed },
  };
  return { scn, log, state, modules, React, rt, actions, t, tripOps, storage };
}

const sleep = () => new Promise((r) => setImmediate(r));

/** 画面（本文 `text`）を、環境 `env` で読み込む。`hookText` を渡せば、`use-fx-trip-screen` の別の版を使う（変異の確認用） */
export async function loadScreen(text, env, fileName, options = {}) {
  const { rt, React, modules } = env;
  const map = { ...modules, react: React };
  if (text.includes('use-fx-trip-screen')) {
    const hookText = options.hookText ?? readSrc('hooks/use-fx-trip-screen.ts');
    const hook = loadModuleText(hookText, 'use-fx-trip-screen.ts', map, React);
    map['@/hooks/use-fx-trip-screen'] = hook;
  }
  const mod = loadModuleText(text, fileName, map, React);
  rt.setComponent(() => mod.default());
  const api = {
    env,
    /** 読み込んだモジュールの exports（`export default` の画面のほか、試験用の `export`。hook を直に呼ぶ小さな部品を読む時に使う） */
    mod,
    render: () => rt.render(),
    async settle() {
      for (let i = 0; i < 40; i += 1) {
        await sleep();
        if (rt.dirty) rt.render();
        else if (i > 6) break;
      }
      return api;
    },
    get tree() { return rt.out; },
    snapshot: () => flatten(rt.out),
    ui: () => collect(rt.out),
    async press(match) {
      const ui = collect(rt.out);
      const p = typeof match === 'number' ? ui.pressables[match] : ui.pressables.find((x) => x.label.includes(match));
      if (!p) throw new Error(`押せる物が無い: ${match}\n${ui.pressables.map((x) => x.label).join(' | ')}`);
      if (p.props.disabled === true) return false;
      const r = p.props.onPress?.();
      if (r && typeof r.then === 'function') await r;
      await api.settle();
      return true;
    },
    async type(index, value) {
      const ui = collect(rt.out);
      ui.inputs[index].onChangeText(value);
      await api.settle();
    },
    /** 直前の Alert の n 番目のボタンを押す */
    async alertPress(n) {
      const a = env.state.lastAlert;
      if (!a) throw new Error('Alert が無い');
      const r = a.buttons[n]?.onPress?.();
      if (r && typeof r.then === 'function') await r;
      await api.settle();
    },
    unmount: () => rt.unmount(),
  };
  return api;
}

/** 呼び出しの記録のうち、画面の「見える動き」に当たる物（比べる対象） */
const sortKeys = (v) => (Array.isArray(v) ? v.map(sortKeys) : v !== null && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortKeys(v[k])])) : v);
export const effectsOf = (env) => {
  const { log } = env;
  return sortKeys(JSON.parse(JSON.stringify({
    editTrip: log.editTrip, saveRate: log.saveRate, router: log.router, alerts: log.alerts, switchTrip: log.switchTrip, haptics: log.haptics,
  })));
};
