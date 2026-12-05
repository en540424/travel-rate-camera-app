/**
 * 試験の道具（W-10c）：設定タブ（`src/app/(tabs)/settings.tsx`）を、W-10b の道具（`screen-env-w10b.mjs`）の偽の物の上に、タブが取り込む残りの物の偽を足して動かす。
 * 為替の入口（`useFxActions`）は **本物の核＋数える置き場** のまま（読み書きの数を数える）。ほかの部品は、木に印を残すだけの偽。
 *
 * 置き場が `src` の外なのは、`src` の動的 import・require を数える静的な試験に、この道具の `new Function` を数えさせないため。
 */
import { component, real } from './screen-harness-w10b.mjs';
import { loadScreen, makeEnv, tripRow } from './screen-env-w10b.mjs';

const [PERIOD] = await Promise.all([real('utils/trip-period-core.ts')]);

/**
 * 設定タブの環境。`scn.proPlusAccess`（'hidden'｜'shown'）・`scn.trip`（使用中の旅行。null＝無い）を足せる
 * @param {object} scn W-10b の `makeEnv` のシナリオ（plan・sourceReady・web・consent ほか）
 */
export async function makeSettingsEnv(scn = {}) {
  // 土台の `makeEnv` は旅行が要る（使用中の旅行が無い形は、設定タブの側の `useTrips` の偽で作る）
  const trip = scn.trip === undefined ? tripRow() : scn.trip;
  const env = await makeEnv({ screen: 'settings', ...scn, trip: trip ?? tripRow() });
  const { modules, state } = env;
  const comps = (...names) => Object.fromEntries(names.map((n) => [n, component(n)]));
  state.activeTrip = trip;
  const tripsApi = {
    activeTrip: trip, loadTrips: async () => (trip ? [trip] : []), switchTrip: async () => ({ blocked: false }),
    endCurrentAndSwitchTrip: async () => {}, isReadOnlyTrip: () => false, hasAnyTripData: trip !== null,
  };
  const extra = {
    'react-native': { ...modules['react-native'], ...comps('TouchableOpacity') },
    'react-native-safe-area-context': comps('SafeAreaView'),
    '@/components/ui': comps('SettingRow', 'SettingSection'),
    '@/components/domain/ActiveTripSwitchSheet': comps('ActiveTripSwitchSheet'),
    '@/components/domain/CurrencyFlagImage': comps('CurrencyFlagImage'),
    '@/components/domain/CurrentPlanCard': comps('CurrentPlanCard'),
    '@/components/domain/DevPlanSection': comps('DevPlanSection'),
    '@/components/domain/LanguagePreviewSection': comps('LanguagePreviewSection'),
    '@/constants/camera-screen': { FALLBACK_BUDGET_JPY: 30000 },
    '@/components/proplus/plan-compare': { useFeatureStatusLabel: () => (s) => `status:${s}` },
    '@/hooks/use-proplus': {
      useProPlusAccess: () => scn.proPlusAccess ?? 'hidden',
      useProPlusDataDelete: () => ({ visible: (scn.proPlusAccess ?? 'hidden') !== 'hidden', run: () => {} }),
      useProPlusFeatures: () => ({ features: [{ status: 'available' }, { status: 'available' }, { status: 'soon' }] }),
    },
    '@/hooks/use-history': { useHistory: () => ({ totalCount: 3, budgetTotals: {} }) },
    // 毎回同じ物を返す（`useFocusEffect` のコールバックの deps が変わらないように）
    '@/hooks/use-trips': { useTrips: () => tripsApi },
    '@/lib/currency-picker-core': { requestCurrencyPick: () => () => {} },
    '@/lib/home-currency-default-load': { loadDefaultHome: async () => ({ home: 'JPY' }) },
    '@/lib/home-currency-default': { saveHomeCurrency: async () => true },
    '@/lib/home-currency-default-core': { defaultHomeAfterSave: (saved, code, cur) => (saved ? { home: code } : cur) },
    '@/stores/settings-store': { useSettingsStore: () => ({ selectedCurrency: 'USD' }) },
    '@/utils/format': { ...modules['@/utils/format'], formatShortRate: (rate, local, home) => `short:${rate}:${local}:${home}` },
    '@/utils/trip-period-core': PERIOD,
    '@/utils/tab-scroll-reset': { registerTabScrollReset: () => () => {} },
    '@/utils/trip-stats': { getTripStatsForDisplay: () => ({ remainingBudget: 12345 }) },
  };
  return { env, extra };
}

/** 設定タブの本文 `text` を読み込む（`extra` は `makeSettingsEnv` が返した物） */
export const loadSettingsTab = (text, env, extra, fileName = 'settings.tsx') => loadScreen(text, env, fileName, { extraModules: extra });
