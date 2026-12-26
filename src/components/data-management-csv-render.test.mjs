/**
 * データ管理の CSV の行：旅行ごとの一覧（`/trip-csv-export`。終了した旅行も・全件）を開く。無料版は Pro の画面へ。
 * 本物の `data-management.tsx` を描く。一覧の画面の中身（全件・終了した旅行・0件）は `trip-csv-export-render.test.mjs`。
 */
import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';

import { h, host, load, React, render } from '../../tools/test-helpers/mini-render.mjs';

async function screen({ isPro = true, activeTrip = { id: 1, name: 'a' }, records = 1 } = {}) {
  const log = { rows: {}, pushed: [], alerts: 0, shared: 0 };
  const Screen = load('app/data-management.tsx', {
    'expo-router': { router: { push: (href) => log.pushed.push(href), back() {} }, useFocusEffect: () => {} },
    'react-native': {
      Alert: { alert: () => (log.alerts += 1) },
      Platform: { OS: 'ios' }, ScrollView: host('scroll'), View: host('view'), Pressable: host('pressable'), StyleSheet: { create: (o) => o },
    },
    '@/components/domain/AllDataDeleteSheet': { AllDataDelete: () => null },
    '@/components/themed-text': { ThemedText: host('text') },
    '@/components/ui': {
      SettingRow: (props) => ((log.rows[props.label] = props), null),
      SettingSection: ({ children }) => h('section', null, children),
    },
    '@/config/feature-flags': { SHOW_PRO: true },
    '@/hooks/data-work-mark': load('hooks/data-work-mark.ts'),
    '@/hooks/history-save-mark': load('hooks/history-save-mark.ts'),
    '@/hooks/use-discard-unsaved-photo': { useDiscardUnsavedPhotos: () => async () => {} },
    '@/hooks/use-history': {
      useHistory: () => ({
        history: Array(records).fill({}), totalCount: records, budgetTotals: { candidateCount: records, purchasedCount: 0 },
        clearAll: async () => ({ imageUris: [] }), reload: () => {},
      }),
    },
    '@/hooks/use-purchases': { useIsPro: () => isPro },
    '@/hooks/use-trips': { useTrips: () => ({ activeTrip, loadTrips: async () => [] }) },
    '@/i18n': { useT: () => (key) => key },
    '@/i18n/region-format': { REGION_FORMAT: { separators: { decimal: '.' } }, REGIONAL_FORMATS: false },
    '@/lib/csv-export-core': {},
    '@/lib/csv-format-preference': { createCsvFormatChoice: () => ({ current: () => 'comma' }) },
    '@/lib/trip-csv-export': { shareHistoryCsv: async () => ((log.shared += 1), { status: 'shared' }) },
    '@/theme/tokens': { color: {}, radius: {}, shadow: {} },
    '@/utils/resolve-image-uri': { deleteStoredPhotoFile: async () => {} },
  }).default;
  const ui = await render(h(Screen));
  const press = () => React.act(async () => log.rows['dataManagement.export.button'].onPress());
  return { log, ui, press };
}

for (const [label, options] of [
  ['使用中の旅行が在る', {}],
  ['使用中の旅行が無い（全部の旅行が終了）', { activeTrip: null, records: 0 }],
  ['記録が 0 件', { records: 0 }],
  ['500 件より多い', { records: 501 }],
]) {
  test(`Pro・${label}：確認を挟まず旅行ごとの一覧を開く。行に件数は出さない`, async () => {
    const s = await screen(options);
    equal(s.log.rows['dataManagement.export.button'].value, undefined);
    await s.press();
    deepEqual([s.log.pushed, s.log.alerts, s.log.shared], [['/trip-csv-export'], 0, 0]);
    await s.ui.unmount();
  });
}

test('無料版：行に Pro の札。押すと Pro の画面', async () => {
  const s = await screen({ isPro: false, activeTrip: null, records: 0 });
  equal(s.log.rows['dataManagement.export.button'].badge, 'Pro');
  await s.press();
  deepEqual([s.log.pushed, s.log.alerts], [['/pro'], 0]);
  await s.ui.unmount();
});
