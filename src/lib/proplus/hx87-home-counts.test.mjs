/**
 * H-X87：Pro+ のホームの件数は、行を押した先に出る物（使用中の旅行の物）。画面は本物のソースで描き、数える関数も本物を使う。
 */
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

import { h, host, load, render } from '../../../tools/test-helpers/mini-render.mjs';

globalThis.__DEV__ = false;
register('./ts-resolve-hook.mjs', import.meta.url);
const REAL = {};
for (const spec of ['attachments-screen-core', 'home-counts-core', 'lists-screen-core', 'no-trip-guide-core', 'notes-screen-core', 'reminders-screen-core']) {
  REAL[`@/lib/proplus/${spec}`] = await import(`./${spec}.ts`);
}
const { EMPTY_PROPLUS_STATE_V2 } = await import('./proplus-v2-core.ts');
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');
const { createTranslator } = await import('../../i18n/i18n-core.ts');
const t = createTranslator(DICTIONARIES, 'ja');

const row = (tripId, over = {}) => ({ tripId, deletedAt: null, ...over });
const many = (tripId, n, over) => Array.from({ length: n }, () => row(tripId, over));
const items = (tripId, listKind, n) => many(tripId, n, { listKind });
/** 使用中の旅行 1：場所 1・予定 2・メモ 3・持ち物 4・買い物 5・リマインダー 6・添付 7。ほかの旅行・日常・消した物はその外 */
const DATA = {
  ...EMPTY_PROPLUS_STATE_V2,
  places: [...many(1, 1), ...many(2, 10), ...many(null, 1)],
  events: [...many(1, 2), ...many(2, 10), row(1, { deletedAt: 'x' })],
  notes: [...many(1, 3), ...many(2, 10)],
  listItems: [...items(1, 'packing', 4), ...items(1, 'shopping', 5), ...items(2, 'packing', 10), ...items(null, 'shopping', 10)],
  reminders: [...many(1, 6), ...many(2, 10)],
  attachments: [...many(1, 7), ...many(2, 10)],
};

async function home(activeTrip) {
  const values = new Map();
  const names = (...n) => Object.fromEntries(n.map((x) => [x, host(x)]));
  const Home = load('app/proplus/index.tsx', {
    ...REAL,
    'expo-router': { router: { push() {} } }, 'react-native': { ScrollView: host('scroll') },
    '@/components/domain/DevPlanSection': { useDevPlanNoticeText: () => null },
    '@/components/proplus/no-trip-guide': names('NoTripGuide'),
    '@/components/proplus/plan-compare': { PRO_PLUS_FEATURE_ROUTES: {}, ...names('ProPlusFeatureList') },
    '@/components/proplus/proplus-ui': { ...names('AccessNotice', 'Notice'), pp: {} },
    '@/components/proplus/share-inbox-notice': names('ShareInboxNotice'),
    '@/components/themed-text': names('ThemedText'), '@/components/ui/SectionCard': names('SectionCard'),
    '@/components/ui/SettingRow': { SettingRow: ({ label, value }) => { values.set(label, value); return h('row', null, label); } },
    '@/config/assist-gate': { canConsult: () => false }, '@/config/feature-flags': { PRO_PLUS_QA: false },
    '@/hooks/use-proplus': { useProPlusAccess: () => 'full', useProPlusData: () => ({ data: DATA, loadStatus: { status: 'ok' } }), useProPlusFeatures: () => ({ features: [] }), useProPlusSimulated: () => false, useNoContract: () => false, useRightsState: () => 'settled' },
    '@/hooks/use-purchases': { usePlanTier: () => 'pro_plus' }, '@/i18n': { useT: () => t },
    '@/lib/proplus/proplus-purchase-core': { tierLabel: () => '' },
    '@/stores/trip-store': { useTripStore: (sel) => sel({ activeTrip }) },
  }).default;
  const app = await render(h(Home));
  await app.unmount();
  return ['feature.map', 'feature.schedule', 'notes', 'lists.packing', 'lists.shopping', 'reminders', 'attachments'].map((k) => values.get(t(`proplus.${k}.title`)));
}
const counts = (place, event, note, packing, shopping, reminder, attachment) => [
  t('proplus.home.placeCount', { count: place }), t('proplus.home.eventCount', { count: event }), t('proplus.notes.home.count', { count: note }),
  t('proplus.lists.home.count', { count: packing }), t('proplus.lists.home.count', { count: shopping }),
  t('proplus.reminders.home.count', { count: reminder }), t('proplus.attachments.home.count', { count: attachment }),
];

test('使用中の旅行がある：その旅行の件数（ほかの旅行・日常の買い物・消した物は数えない）', async () => {
  assert.deepEqual(await home({ id: 1, name: '旅' }), counts(1, 2, 3, 4, 5, 6, 7));
});

test('中身の無い旅行は 0 件', async () => {
  assert.deepEqual(await home({ id: 9, name: '空' }), counts(0, 0, 0, 0, 0, 0, 0));
});

test('使用中の旅行が無い：地図の場所は全部（地図が全部出す）。ほかの行は件数を出さない', async () => {
  assert.deepEqual(await home(null), [t('proplus.home.placeCount', { count: 12 }), undefined, undefined, undefined, undefined, undefined, undefined]);
});
