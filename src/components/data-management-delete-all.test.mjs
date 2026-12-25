/**
 * HD-10 の結線の描く試験：本物の `data-management.tsx` を描く。全データの削除の部品は代役で、渡る値（`busy`・CSV・注記）と置き場所を見る。
 * CSV の書き出し・履歴の削除の途中は `busy` が真で、画面を外して描き直しても変わらない。終われば（失敗でも）偽に戻る。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';

import { h, host, load, React, render } from '../../tools/test-helpers/mini-render.mjs';

const deferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((a, b) => {
    resolve = a;
    reject = b;
  });
  return { promise, resolve, reject };
};

const marks = load('hooks/data-work-mark.ts');
const saving = load('hooks/history-save-mark.ts');

async function mount({ isPro = true, share, clearAll } = {}) {
  const log = { rows: {}, order: [], alerts: [], props: null };
  const Screen = load('app/data-management.tsx', {
    'expo-router': { router: { push: () => {}, back: () => {} }, useFocusEffect: () => {} },
    'react-native': {
      Alert: { alert: (title, body, buttons) => log.alerts.push(buttons) },
      Platform: { OS: 'ios' }, ScrollView: host('scroll'), View: host('view'), Pressable: host('pressable'), StyleSheet: { create: (o) => o },
    },
    '@/components/domain/AllDataDeleteSheet': { AllDataDelete: (props) => ((log.props = props), log.order.push('delete-all'), null) },
    '@/components/themed-text': { ThemedText: host('text') },
    '@/components/ui': {
      SettingRow: ({ label, onPress }) => ((log.rows[label] = onPress), null),
      SettingSection: ({ title, children }) => (log.order.push(title), h('section', null, children)),
    },
    '@/config/feature-flags': { SHOW_PRO: true },
    '@/hooks/data-work-mark': marks,
    '@/hooks/history-save-mark': saving,
    '@/hooks/use-history': {
      useHistory: () => ({ history: [{}], totalCount: 1, budgetTotals: { candidateCount: 1, purchasedCount: 0 }, clearAll, reload: () => {} }),
    },
    '@/hooks/use-purchases': { useIsPro: () => isPro },
    '@/hooks/use-trips': { useTrips: () => ({ activeTrip: { id: 1, name: 'a' }, loadTrips: async () => [] }) },
    '@/i18n': { useT: () => (key) => key },
    '@/i18n/region-format': { REGION_FORMAT: { separators: { decimal: '.' } }, REGIONAL_FORMATS: false },
    '@/lib/csv-export-core': {},
    '@/lib/csv-format-preference': { createCsvFormatChoice: () => ({ current: () => 'comma' }) },
    '@/lib/trip-csv-export': { shareHistoryCsv: share },
    '@/theme/tokens': { color: {}, radius: {}, shadow: {} },
    '@/utils/resolve-image-uri': { deleteStoredPhotoFile: async () => {} },
    '@/hooks/use-discard-unsaved-photo': { useDiscardUnsavedPhotos: () => async () => 0 },
  }).default;
  const ui = await render(h(Screen));
  return { log, ui, act: (run) => React.act(async () => run()) };
}

test('節は「危険な操作」の後。CSV の案内は Pro 以上、閲覧のみの注記は無料版', async () => {
  for (const isPro of [true, false]) {
    const g = await mount({ isPro });
    ok(g.log.order.indexOf('delete-all') > g.log.order.indexOf('dataManagement.section.danger'));
    deepEqual([g.log.props.csv, g.log.props.readOnlyNote], [isPro, !isPro]);
    await g.ui.unmount();
  }
});

test('CSV の書き出し中は busy。画面を開き直しても busy で、終わる・失敗すると戻る', async () => {
  for (const end of ['resolve', 'reject']) {
    const running = deferred();
    const first = await mount({ share: () => running.promise.catch(() => ({ status: 'error' })) });
    equal(first.log.props.busy(), false);
    await first.act(() => first.log.rows['dataManagement.export.button']());
    equal(first.log.props.busy(), true);
    await first.ui.unmount();
    const again = await mount();
    equal(again.log.props.busy(), true, '開き直しても');
    await again.act(() => running[end]({ status: 'shared' }));
    equal(again.log.props.busy(), false);
    await again.ui.unmount();
  }
});

test('履歴の削除の途中は busy。失敗しても戻る', async () => {
  const warn = console.warn;
  console.warn = () => {};
  try {
    for (const end of ['resolve', 'reject']) {
      const running = deferred();
      const g = await mount({ clearAll: () => running.promise });
      await g.act(() => g.log.rows['dataManagement.clear.row.trip']());
      equal(g.log.props.busy(), false, '確認の前は動いていない');
      await g.act(() => void g.log.alerts[0].find((b) => b.style === 'destructive').onPress());
      equal(g.log.props.busy(), true);
      await g.ui.unmount();
      const again = await mount();
      equal(again.log.props.busy(), true, '開き直しても');
      await again.act(() => running[end]({ imageUris: [] }));
      equal(again.log.props.busy(), false);
      await again.ui.unmount();
    }
  } finally {
    console.warn = warn;
  }
});

test('記録の保存の途中（HISTORY_SAVE_MARK）も busy', async () => {
  const g = await mount();
  saving.HISTORY_SAVE_MARK.current = true;
  try {
    equal(g.log.props.busy(), true);
  } finally {
    saving.HISTORY_SAVE_MARK.current = false;
  }
  equal(g.log.props.busy(), false);
});
