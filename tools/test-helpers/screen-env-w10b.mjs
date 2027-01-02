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

const [CORE, TCORE, ACORE, CLOCK, CUR, DICT, I18N, FXTEXT, HOME, RATECHECK, INPUT, MONEY, RSRC, PICK, DEC, DNF, FLAGS, TRI, INSTANT, SCORE, CCORE, HDEF, COLORS] = await Promise.all([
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
  real('utils/instant-text-core.ts'),
  real('lib/fx/fx-settings-screen-core.ts'),
  real('lib/fx/fx-create-screen-core.ts'),
  real('lib/home-currency-default-core.ts'),
  real('config/trip-colors.ts'),
]);

export const CORES = { CORE, TCORE, ACORE, CUR, FXTEXT, CLOCK, SCORE, INSTANT };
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
    pending: null, lastFailure: null, refreshResult: null, trips: {}, isReadOnly: false, staleConfirmed: false, screen: 'trip-edit',
    // W-10c：保存してある定期更新の値（null＝無い・読めない）・設定の書き込みの失敗（`consent`・`revoke`・`periodic`）・遅れて届く同意（書き込みは false を返すが、後で効く）
    periodicUpdate: null, writeFails: {}, lateConsent: false, stateOver: {}, ...scn,
  };
}

export async function makeEnv(rawScn) {
  const scn = normalize(rawScn);
  const log = {
    refresh: [], alerts: [], router: [], editTrip: [], saveRate: [], switchToAuto: [], switchToManual: [], changeLocal: [], switchTrip: [],
    setTripColor: [], confirmWrites: [], kvReads: 0, kvWrites: 0, decide: [], clearPending: 0, confirmStale: [], hooks: [], haptics: 0, storageCalls: [], consentWrites: [], periodicWrites: [],
  };
  const state = { pendingSurge: scn.pending, lastFailure: scn.lastFailure, activeTrip: scn.activeTripRow ?? scn.trip, alerts: [] };
  const activeTripId = scn.activeTripId === undefined ? scn.trip.id : scn.activeTripId;
  const tier = scn.plan;

  // 置き場の偽：同意・定期更新は書いた通りに読み戻せる（書けなかった時は変わらない。`lateConsent`＝書き込みは false を返すが、後から効く）
  // `consent`・`periodic` は書かれるまで undefined＝シナリオの値（`env.scn.consent` を後から変える試験もそのまま効く）
  const kv = { consent: undefined, periodic: undefined };
  const storage = {
    readConsentStatus: async () => { log.kvReads += 1; return kv.consent !== undefined ? kv.consent : scn.consent; },
    readPeriodicUpdate: async () => { log.kvReads += 1; return kv.periodic !== undefined ? kv.periodic : scn.periodicUpdate; },
    readState: async () => { log.kvReads += 1; return { lastAttemptAt: null, lastSuccessAt: null, lastError: null, consecutiveFailures: 0, nextAutoAttemptAt: null, tripUpdateFailure: null, ...scn.stateOver }; },
    readSnapshot: async () => { log.kvReads += 1; return scn.snapshot; },
    writeConsent: async (consent, periodic) => {
      log.kvWrites += 1;
      log.consentWrites.push({ consent, periodic });
      const failKind = consent === null ? 'revoke' : 'consent';
      if (scn.writeFails[failKind]) {
        if (failKind === 'consent' && scn.lateConsent) { kv.consent = 'present'; if (periodic !== undefined) kv.periodic = periodic; }
        // 取り消しが書けなかった時：置き場は、このアプリが動いている間は同意なし・定期更新の値なしと読ませる（`fx-storage-core` の取り消しの印）
        if (failKind === 'revoke') { kv.consent = 'absent'; kv.periodic = null; }
        return false;
      }
      kv.consent = consent === null ? 'absent' : 'present';
      if (periodic !== undefined) kv.periodic = periodic;
      return true;
    },
    writePeriodicUpdate: async (on) => {
      log.kvWrites += 1;
      log.periodicWrites.push(on);
      if (scn.writeFails.periodic) return false;
      kv.periodic = on;
      return true;
    },
  };

  const rt = makeRuntime();
  const R = rt.R;
  const React = { createElement, Fragment, ...R };
  const t = I18N.createTranslator(DICT.DICTIONARIES, 'ja');

  const tripOps = {
    editTrip: async (id, fields) => { log.editTrip.push({ id, fields }); return 'editOutcome' in scn.trips ? scn.trips.editOutcome : { ok: true }; },
    switchTrip: async (id) => { log.switchTrip.push(id); return { blocked: scn.trips.switchBlocked === true }; },
    setTripColor: async (id, value) => { log.setTripColor.push({ id, value }); if (scn.trips.colorThrows) throw new Error('write failed'); return scn.trips.setTripColor ?? true; },
    hasAnyTripData: async () => true,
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

  const focusRefs = new Set();
  const useFxStore = (selector) => selector(state);
  useFxStore.getState = () => ({ pendingSurge: state.pendingSurge, confirmStale: (id, at) => log.confirmStale.push([id, at]), clearPendingSurge: () => { state.pendingSurge = null; } });

  const alert = (title, message, buttons) => { log.alerts.push({ title, message, buttons: (buttons ?? []).map((b) => b.text) }); state.lastAlert = { title, message, buttons: buttons ?? [] }; };
  const router = {
    back: () => log.router.push('back'),
    canGoBack: () => scn.canGoBack !== false,
    push: (x) => log.router.push(['push', x]),
    replace: (x) => log.router.push(['replace', x]),
  };

  const tokens = new Proxy({}, { get: (_, k) => k });
  const token = new Proxy({}, { get: (_, k) => new Proxy({}, { get: (__, kk) => `${String(k)}.${String(kk)}` }) });
  const comps = (...names) => Object.fromEntries(names.map((n) => [n, component(n)]));

  const modules = {
    // `useFocusEffect` は本物と同じく、コールバックが入れ替わるたびに動く（`[cb]`）。安定しない物は読み込みを繰り返すので、読みの数で見つかる。`refocus()` は戻ってきた時（もう一度フォーカスされた時）を起こす
    'expo-router': {
      router,
      useFocusEffect: (cb) => { const ref = R.useRef(null); ref.current = cb; focusRefs.add(ref); R.useEffect(cb, [cb]); },
      useLocalSearchParams: () => ({ id: String(scn.trip.id) }),
    },
    'expo-haptics': { notificationAsync: () => { log.haptics += 1; }, NotificationFeedbackType: { Success: 'Success' } },
    'react-native': { Alert: { alert }, Platform: { OS: scn.web ? 'web' : 'ios' }, StyleSheet: { create: (s) => s, hairlineWidth: 1 }, ...comps('Pressable', 'ScrollView', 'TextInput', 'View', 'KeyboardAvoidingView', 'Switch') },
    '@/components/themed-text': comps('ThemedText'), '@/components/ui/LineIcon': { LineIcon: () => null },
    '@/components/domain': comps('CurrencyFlagImage'),
    '@/components/domain/TripLimitSheet': comps('TripLimitSheet'),
    // 旅行の色の欄（中身は部品の側。画面の試験は渡す値と onChange を見る）
    '@/components/domain/TripColorField': comps('TripColorField'),
    '@/config/trip-colors': COLORS,
    // 表紙の欄と下書き：為替と無関係（中身は `trip-cover-edit-render.test.mjs`）。書く物が無い下書きとして振る舞う
    '@/components/domain/TripCoverField': comps('TripCoverField', 'TripCoverHint', 'TripCoverBusy'),
    '@/hooks/use-trip-cover-draft': { useTripCoverDraft: () => ({ supported: false, draft: null, save: async () => true, hold: () => () => {} }) },
    // 行く国・地域（PP-01）：既定は公開の Build と同じ閉じた門。`scn.regionsActive` で開き、保存は `log.regionSaves` に記録する
    '@/components/domain/TripRegionsField': comps('TripRegionsField'),
    '@/lib/trip-regions-flag': { TRIP_REGIONS_ACTIVE: scn.regionsActive === true },
    '@/hooks/use-trip-regions': { useTripRegions: () => ({ loaded: !scn.regionsFailed, failed: scn.regionsFailed === true, codes: scn.regionsStored ?? [] }) },
    '@/lib/trip-regions-preferences': { tripRegionsStore: { save: async (id, codes) => { (log.regionSaves ??= []).push({ id, codes: [...codes] }); return scn.regionSaveOk !== false; } } },
    // 旅行の完全削除の入口（HD-09）は為替と無関係なので何も描かない。`scn.tripDeleteLeaving`：消している間
    '@/components/trip-delete': { useTripDelete: () => ({ row: () => null, overlay: null, behind: {}, leaving: scn.tripDeleteLeaving === true }) },
    // 完全に削除した旅行は無い（編集画面の「見つかりません」は為替と無関係）
    '@/stores/deleted-trips-store': { useDeletedTripsStore: Object.assign((select) => select({ ids: new Set() }), { getState: () => ({ ids: new Set() }) }) },
    '@/components/number-input-error': comps('NumberInputError'),
    '@/constants/currencies': CUR,
    '@/config/feature-flags': FLAGS,
    '@/lib/currency-picker-core': PICK,
    '@/lib/currency-recent': { getRecentCurrencies: async () => [] },
    '@/hooks/use-all-history': { useAllHistory: () => ({ tripMap: new Map([[scn.trip.id, scn.trip]]) }) },
    '@/lib/home-currency-default-core': HDEF,
    // 基準通貨の行を出すかの根拠（作成の画面と同じ）。既定は「既存の利用者で何も選んでいない」＝行を出さない
    '@/lib/home-currency-default-load': { loadDefaultHome: async () => ({ home: 'JPY', source: 'legacy' }) },
    '@/hooks/use-purchases': { useIsPro: () => scn.plan !== 'free' },
    '@/hooks/use-rates': { useRates: () => ({ saveRate: async (c, r) => { log.saveRate.push([c, r]); } }) },
    '@/hooks/use-trips': { useTrips: () => ({ activeTrip: state.activeTrip, ...tripOps }) },
    '@/hooks/use-rate-labels': { useRateLabels: () => ({}) },
    '@/hooks/use-resolved-trip-rate': {
      useResolvedTripRate: (trip, staleConfirmed = false) => { log.hooks.push(['resolved', staleConfirmed]); return trip == null ? null : CLOCK.resolveForRender(trip, new Date(), staleConfirmed); },
    },
    // 印を渡して読む所（PX-05）。印はシナリオの `staleConfirmed`
    '@/hooks/use-active-trip-rate': {
      useActiveTripRate: (trip) => { log.hooks.push(['resolved', scn.staleConfirmed]); return trip == null ? null : CLOCK.resolveForRender(trip, new Date(), scn.staleConfirmed); },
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
    // 本物の `fxTextToString` と `formatInstantText`（時差は日本時間で固定。時計は24時間）
    '@/i18n/use-fx-line': { useFxLine: () => (text) => FXTEXT.fxTextToString(t, text, DNF.deviceDecimalSeparator(), (iso) => INSTANT.formatInstantText(iso, { now: new Date(), t, clock: '24h', language: 'ja', offsetAt: () => 540 })) },
    '@/lib/fx/fx-settings-screen-core': SCORE,
    '@/lib/fx/fx-create-screen-core': CCORE,
    // 画面の知らせの読み上げは記録するだけ
    '@/hooks/use-announce': { useAnnounce: (message) => { if (message) (log.announced ??= []).push(message); } },
    '@/lib/fx/fx-screen-core': CORE,
    '@/lib/fx/fx-trip-screen-core': TCORE,
    // 新しい画面だけが取り込む
    '@/hooks/use-fx': { useFx: () => ({ tier, refresh: async (trigger) => { log.refresh.push(trigger); return scn.refreshResult ? scn.refreshResult(trigger) : { status: 'skipped', reason: 'not_due' }; } }) },
    '@/hooks/use-fx-actions': { useFxActions: () => actions, useFxScreenReads: () => actions },
    '@/stores/fx-store': { useFxStore, useStaleConfirmed: () => scn.staleConfirmed },
  };
  return { scn, log, state, modules, React, rt, actions, t, tripOps, storage, focusRefs };
}

const sleep = () => new Promise((r) => setImmediate(r));

/** 画面（本文 `text`）を、環境 `env` で読み込む。`hookText` を渡せば、`use-fx-trip-screen` の別の版を使う（変異の確認用） */
export async function loadScreen(text, env, fileName, options = {}) {
  const { rt, React, modules } = env;
  const map = { ...modules, ...(options.extraModules ?? {}), react: React };
  // 画面が取り込む為替の hook は、本物のソースを読み込む（`options.hookText` は use-fx-trip-screen の別の版＝変異の確認用。`options.hookTexts[名前]` は別の hook の別の版）
  for (const name of ['use-fx-trip-screen', 'use-fx-create-screen', 'use-trip-home-change', 'use-fx-consent-screen', 'use-fx-settings-screen']) {
    if (!text.includes(`@/hooks/${name}`)) continue;
    const hookText = (name === 'use-fx-trip-screen' ? options.hookText : undefined) ?? options.hookTexts?.[name] ?? readSrc(`hooks/${name}.ts`);
    map[`@/hooks/${name}`] = loadModuleText(hookText, `${name}.ts`, map, React);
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
    /** スイッチ（`Switch`）を n 番目から探して値を変える（押せない時は何もせず false） */
    async toggle(n, value) {
      const sw = (collect(rt.out).switches ?? [])[n];
      if (!sw) throw new Error(`スイッチが無い: ${n}`);
      if (sw.disabled === true) return false;
      const r = sw.onValueChange?.(value);
      if (r && typeof r.then === 'function') await r;
      await api.settle();
      return true;
    },
    /** 別の画面から戻ってきた（もう一度フォーカスされた）：`useFocusEffect` のコールバックをもう一度呼ぶ */
    async refocus() {
      for (const ref of env.focusRefs) { const r = ref.current?.(); if (typeof r === 'function') r(); }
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

/**
 * 2027-01-02：`trip-edit.tsx` のレートの注意とアーカイブ／復元の所は、記号を線のアイコンに替えて横並びにした（Human 決定）。
 * 旧い版との比べでは、旧い版の style にも同じ 4 行の直しを当てる（ほかの違いは今までどおり見つかる）。
 */
export function withLineIconStyles(oldText) {
  return [
    ['warnBanner: { ', "warnBanner: { flexDirection: 'row', alignItems: 'flex-start', gap: 6, "],
    ['warnText: { ', 'warnText: { flexShrink: 1, '],
    ["archiveBtn: { alignItems: 'center', paddingVertical: 6 },", "archiveBtn: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 6, paddingVertical: 6 },"],
    ["archiveText: { fontSize: 13.5, fontWeight: '600', color: color.muted },", "archiveText: { fontSize: 13.5, fontWeight: '600', color: color.muted, flexShrink: 1 },"],
  ].reduce((text, [from, to]) => {
    if (text.split(from).length !== 2) throw new Error(`旧い版に当てる style の行が 1 つでない：${from}`);
    return text.replace(from, () => to);
  }, oldText);
}
