/**
 * 試験の道具（W-10c）：設定の画面（`src/app/settings.tsx`）と旅行タブ（`src/app/(tabs)/trip.tsx`・UX-02 U6／U7a）を、W-10b の道具（`screen-env-w10b.mjs`）の偽の物の上に、タブが取り込む残りの物の偽を足して動かす。
 * 為替の入口は **本物の `hooks/use-fx-actions.ts`（`useFxEntryVisible`・`useFxActions`）＋本物の核＋数える置き場** のまま（読み書きの数を数える）。
 * `useTrips()` は呼ばれた数を数える（`counts.useTrips`）：設定タブの為替の門が `useTrips()` を持ち込む（本番の DB の読みが増える）かを、呼び出しの数で見られる（W-10c 検品・小-1）。
 * ほかの部品は、木に印を残すだけの偽。ただし、設定タブから分けた旅行のカードと切り替え（`SPLIT`）は**本物のソース**を読み、描画の場所で展開する（木は、分ける前と同じ形になる）。
 *
 * 置き場が `src` の外なのは、`src` の動的 import・require を数える静的な試験に、この道具の `new Function` を数えさせないため。
 */
import { component, createElement, Fragment, loadModuleText, readSrc, real } from './screen-harness-w10b.mjs';
import { CORES, loadScreen, makeEnv, tripRow } from './screen-env-w10b.mjs';

const RELOAD = async () => {};
const [PERIOD, PLAN, BUDGET, TOKENS, TRIP_COLORS] = await Promise.all([real('utils/trip-period-core.ts'), real('lib/plan-tier-core.ts'), real('utils/budget-core.ts'), real('theme/tokens.ts'), real('config/trip-colors.ts')]);

/**
 * 設定タブの環境。`scn.proPlusAccess`（'hidden'｜'shown'）・`scn.proPlusDeleteVisible`・`scn.trip`（使用中の旅行。null＝無い）を足せる
 * @param {object} scn W-10b の `makeEnv` のシナリオ（plan・sourceReady・web・consent ほか）。`plan` は描画のたびに読む（試験が後から変えられる＝Pro から無料版へ下がった形）
 * @param {{ fxActionsText?: string }} options `fxActionsText`＝`hooks/use-fx-actions.ts` の別の版（`git show <旧い版>:src/hooks/use-fx-actions.ts`。今の版と同じ道具で比べる）。省略は今の版
 */
export async function makeSettingsEnv(scn = {}, options = {}) {
  // 土台の `makeEnv` は旅行が要る（使用中の旅行が無い形は、設定タブの側の `useTrips` の偽で作る）
  const trip = scn.trip === undefined ? tripRow() : scn.trip;
  const env = await makeEnv({ screen: 'settings', ...scn, trip: trip ?? tripRow() });
  const { modules, state } = env;
  const comps = (...names) => Object.fromEntries(names.map((n) => [n, component(n)]));
  state.activeTrip = trip;
  const counts = { useTrips: 0 };
  const tripsApi = {
    activeTrip: trip, loadTrips: async () => (trip ? [trip] : []), switchTrip: async () => ({ blocked: false }),
    endCurrentAndSwitchTrip: async () => {}, isReadOnlyTrip: () => false, hasAnyTripData: trip !== null,
  };
  const extra = {
    'react-native': { ...modules['react-native'], ...comps('TouchableOpacity') },
    'react-native-safe-area-context': comps('SafeAreaView'),
    // 旅行ホームの帯の時の、上の字の色（`scn.focused` が偽＝ほかの画面が前）
    'expo-status-bar': comps('StatusBar'),
    'expo-router': { ...modules['expo-router'], useIsFocused: () => scn.focused ?? true },
    // 旅行の色・項目の色は本物（土台の偽の tokens に無い分だけ足す）
    '@/theme/tokens': { ...modules['@/theme/tokens'], tripPalette: TOKENS.tripPalette, onTripBase: TOKENS.onTripBase, settingIconColor: TOKENS.settingIconColor },
    '@/config/trip-colors': TRIP_COLORS,
    // 旅行タブの右上の歯車は印だけ
    '@/components/domain/SettingsGearButton': comps('SettingsGearButton'),
    // 虫眼鏡（UX-02 U9a）は、公開の門が閉の時と同じ「何も描かない」（中身は proplus-new-entries-render.test.mjs）
    '@/components/domain/ProPlusSearchButton': { ProPlusSearchButton: () => null },
    // 旅行タブの Pro+ の区画（UX-02 U8b）は印だけ（中身は trip-tab-plus-render.test.mjs）
    '@/components/proplus/trip-tab-plus': comps('TripTabPlus'),
    // Pro+ の旅行ホーム（PP-01）は印だけ（中身は plus-home-render.test.mjs）
    '@/components/proplus/plus-home': comps('PlusHome'),
    '@/components/ui': comps('SettingRow', 'SettingSection'),
    '@/components/domain/ActiveTripSwitchSheet': comps('ActiveTripSwitchSheet'),
    // 「AIの同意」の行（H-X87）は為替の比べの外（行の出し分けは hx87-ai-consents.test.mjs）。何も描かない
    '@/components/domain/AiConsentsRow': { AiConsentsRow: () => null, useAiConsentsRowVisible: () => false },
    '@/components/domain/CurrencyFlagImage': comps('CurrencyFlagImage'),
    '@/components/domain/CurrentPlanCard': comps('CurrentPlanCard'),
    '@/components/domain/DevPlanSection': comps('DevPlanSection'),
    '@/components/domain/LanguagePreviewSection': comps('LanguagePreviewSection'),
    '@/constants/camera-screen': { FALLBACK_BUDGET_JPY: 30000 },
    '@/components/proplus/plan-compare': { useFeatureStatusLabel: () => (s) => `status:${s}` },
    '@/hooks/use-proplus': {
      useProPlusAccess: () => scn.proPlusAccess ?? 'hidden',
      useProPlusEntryVisible: () => (scn.proPlusAccess ?? 'hidden') !== 'hidden',
      // 行の `visible` は公開の門と別に替えられる（`scn.proPlusDeleteVisible`）。指定が無ければ、門が開の時に真
      useProPlusDataDelete: () => ({ visible: scn.proPlusDeleteVisible ?? (scn.proPlusAccess ?? 'hidden') !== 'hidden', run: () => {} }),
      useProPlusFeatures: () => ({ features: [{ key: 'map', status: 'available' }, { key: 'schedule', status: 'available' }, { key: 'aiText', status: 'soon' }, { key: 'aiVoice', status: 'soon' }], hasVoice: true }),
    },
    // `reload` は旅行タブが読む（毎回同じ物。`useFocusEffect` の deps）
    '@/hooks/use-history': { useHistory: () => ({ totalCount: 3, budgetTotals: {}, reload: RELOAD }) },
    // 毎回同じ物を返す（`useFocusEffect` のコールバックの deps が変わらないように）
    '@/hooks/use-trips': { useTrips: () => { counts.useTrips += 1; return tripsApi; } },
    '@/lib/currency-picker-core': { requestCurrencyPick: () => () => {} },
    '@/lib/home-currency-default-load': { loadDefaultHome: async () => ({ home: 'JPY' }) },
    '@/lib/home-currency-default': { saveHomeCurrency: async () => true },
    '@/lib/home-currency-default-core': { defaultHomeAfterSave: (saved, code, cur) => (saved ? { home: code } : cur) },
    '@/stores/settings-store': { useSettingsStore: () => ({ selectedCurrency: 'USD' }) },
    '@/utils/format': { ...modules['@/utils/format'], formatShortRate: (rate, local, home) => `short:${rate}:${local}:${home}` },
    '@/utils/trip-period-core': PERIOD,
    '@/utils/budget-core': BUDGET,
    '@/utils/tab-scroll-reset': { registerTabScrollReset: () => () => {} },
    '@/utils/trip-stats': { getTripStatsForDisplay: () => ({ remainingBudget: 12345 }) },
  };
  // 本物の `hooks/use-fx-actions.ts`：依存（置き場・出所・プラン）は env の偽。`useTrips` は上の数える物（本物と同じく、`useFxActions` は中で呼ぶ）
  const fxDeps = {
    storage: env.storage,
    now: () => new Date(),
    available: () => !scn.web,
    trips: { parseValue: (v) => (v && typeof v === 'object' ? v : null), getTrip: async () => trip },
    source: { configured: () => scn.sourceReady === true, id: scn.allowMock ? 'mock' : 'relay' },
  };
  extra['@/hooks/use-fx-actions'] = loadModuleText(
    options.fxActionsText ?? readSrc('hooks/use-fx-actions.ts'),
    'use-fx-actions.ts',
    {
      react: env.React,
      '@/hooks/use-fx-deps': { useFxDeps: () => fxDeps },
      '@/hooks/use-purchases': { useHasTier: (tier) => PLAN.isTierAtLeast(scn.plan ?? 'free', tier) },
      '@/hooks/use-trips': extra['@/hooks/use-trips'],
      '@/lib/fx/fx-actions-core': CORES.ACORE,
      '@/stores/fx-store': modules['@/stores/fx-store'],
    },
    env.React,
  );
  return { env, extra, counts };
}

/** 設定タブから分けた本物の物（取り込む順。後の物は前の物を取り込まない） */
const SPLIT = [
  ['@/hooks/use-active-trip-switch', 'hooks/use-active-trip-switch.ts'],
  ['@/components/domain/CurrentTripCard', 'components/domain/CurrentTripCard.tsx'],
  ['@/components/domain/ActiveTripSwitchSheets', 'components/domain/ActiveTripSwitchSheets.tsx'],
];

/** 分けた部品は、要素にした場所でそのまま呼ぶ（道具は関数の部品を描かないので）。`Fragment` は中身だけにする（画面に出る物は同じ） */
function expandingReact(React) {
  return {
    ...React,
    createElement: (type, props, ...children) => {
      if (type?.expand !== true) return createElement(type, props, ...children);
      const out = type({ ...props, children });
      return out?.type === Fragment ? out.children : out;
    },
  };
}

/**
 * 設定タブの本文 `text` を読み込む（`extra` は `makeSettingsEnv` が返した物。呼ぶ前に差し替えた偽は、分けた部品にも効く）。
 * `options.splitTexts[指定子]` は、分けた物の別の版（変異の確認用）。分ける前の版の本文は、分けた物を取り込まないのでそのまま動く
 */
export async function loadSettingsTab(text, env, extra, fileName = 'settings.tsx', options = {}) {
  const React = expandingReact(env.React);
  const split = { ...extra };
  for (const [spec, rel] of SPLIT) {
    if (!text.includes(spec)) continue;
    const mod = loadModuleText(options.splitTexts?.[spec] ?? readSrc(rel), rel.split('/').pop(), { ...env.modules, ...split, react: React }, React);
    for (const [name, value] of Object.entries(mod)) if (/^[A-Z]/.test(name)) value.expand = true;
    split[spec] = mod;
  }
  return loadScreen(text, { ...env, React }, fileName, { extraModules: split });
}
