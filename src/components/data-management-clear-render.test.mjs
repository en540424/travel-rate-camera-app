/**
 * データ管理の「この旅行の履歴を削除」：使用中の旅行が無い時は行も節の見出しも出さない。`clearAll` は旅行が無ければ何も消さない。
 * 本物の `data-management.tsx`・`use-history.ts`／`use-history.web.ts`・記録の読み書き（node:sqlite）。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

import { h, host, load, React, render } from '../../tools/test-helpers/mini-render.mjs';

globalThis.__DEV__ = false;
register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const { openExpoSqliteCompat } = await import('../../tools/store-assets/engine/fixtures/expo-sqlite-node.mjs');
const { migrateDatabase } = await import('../db/schema.ts');
const H = await import('../db/queries/history.ts');
const T = await import('../db/queries/trips.ts');
const budgetCore = await import('../utils/budget-core.ts');

async function screen(activeTrip) {
  const log = { rows: {}, sections: [], alerts: [] };
  const Screen = load('app/data-management.tsx', {
    'expo-router': { router: { push() {}, back() {} }, useFocusEffect: () => {} },
    'react-native': {
      Alert: { alert: (title, body, buttons) => log.alerts.push({ title, buttons }) },
      Platform: { OS: 'ios' }, ScrollView: host('scroll'), View: host('view'), Pressable: host('pressable'), StyleSheet: { create: (o) => o },
    },
    '@/components/domain/AllDataDeleteSheet': { AllDataDelete: () => h('delete-all', null, 'delete-all') },
    '@/components/themed-text': { ThemedText: host('text') },
    '@/components/ui': {
      SettingRow: ({ label, onPress }) => ((log.rows[label] = onPress), null),
      SettingSection: ({ title, children }) => (log.sections.push(title), h('section', null, children)),
    },
    '@/config/feature-flags': { SHOW_PRO: true },
    '@/hooks/data-work-mark': load('hooks/data-work-mark.ts'),
    '@/hooks/history-save-mark': load('hooks/history-save-mark.ts'),
    '@/hooks/use-discard-unsaved-photo': { useDiscardUnsavedPhotos: () => async () => {} },
    '@/hooks/use-history': {
      useHistory: () => ({ history: [], totalCount: 0, budgetTotals: { candidateCount: 0, purchasedCount: 0 }, clearAll: async () => ({ imageUris: [] }), reload: () => {} }),
    },
    '@/hooks/use-purchases': { useIsPro: () => true },
    '@/hooks/use-trips': { useTrips: () => ({ activeTrip, loadTrips: async () => [] }) },
    '@/i18n': { useT: () => (key) => key },
    '@/i18n/region-format': { REGION_FORMAT: { separators: { decimal: '.' } }, REGIONAL_FORMATS: false },
    '@/lib/csv-export-core': {},
    '@/lib/csv-format-preference': { createCsvFormatChoice: () => ({ current: () => 'comma' }) },
    '@/lib/trip-csv-export': {},
    '@/theme/tokens': { color: {}, radius: {}, shadow: {} },
    '@/utils/resolve-image-uri': { deleteStoredPhotoFile: async () => {} },
  }).default;
  const ui = await render(h(Screen));
  return { log, ui, act: (run) => React.act(async () => run()) };
}

test('使用中の旅行が無い：履歴の削除の行も「危険な操作」の見出しも出ない。すべてのデータの削除は出る', async () => {
  const s = await screen(null);
  ok(!s.log.sections.includes('dataManagement.section.danger'), s.log.sections.join());
  deepEqual(Object.keys(s.log.rows).filter((k) => k.startsWith('dataManagement.clear')), []);
  ok(s.ui.text().includes('delete-all'));
  await s.ui.unmount();
});

test('使用中の旅行が在る：今のまま、この旅行の履歴の行と確認', async () => {
  const s = await screen({ id: 1, name: 'a' });
  ok(s.log.sections.includes('dataManagement.section.danger'));
  await s.act(() => s.log.rows['dataManagement.clear.row.trip']());
  equal(s.log.alerts[0].title, 'dataManagement.alert.clear.title.trip');
  await s.ui.unmount();
});

async function database() {
  const db = openExpoSqliteCompat(':memory:');
  await migrateDatabase(db);
  const ids = [];
  for (const name of ['a', 'b']) ids.push(await T.insertTrip(db, { name, budget_jpy: 0, base_currency: 'USD', manual_rate: 150 }));
  for (const id of [ids[0], ids[1], ids[1]]) {
    await H.insertHistory(db, { currency: 'USD', foreign_amount: 1, jpy_amount: 150, rate_used: 150, trip_id: id }, undefined, `p${id}.jpg`);
  }
  const count = async () => (await db.getFirstAsync('SELECT COUNT(*) AS n FROM conversion_history')).n;
  return { db, ids, count };
}

async function hook(db, activeTrip) {
  let result;
  const { useHistory } = load('hooks/use-history.ts', {
    'expo-sqlite': { useSQLiteContext: () => db },
    '@/config/limits': { canSaveEntry: () => true },
    '@/db/queries/history': H,
    '@/db/queries/history-save-flow': {},
    '@/hooks/use-purchases': { useIsPro: () => true },
    '@/stores/trip-store': { useTripStore: (select) => select({ activeTrip }) },
    '@/utils/budget-core': budgetCore,
  });
  const Probe = () => ((result = useHistory()), null);
  const ui = await render(h(Probe));
  return { ui, state: () => result, clearAll: async () => {
    let out;
    await ui.act(async () => void (out = await result.clearAll()));
    return out;
  } };
}

test('clearAll（端末）：旅行が無ければ 1 件も消さない。在ればその旅行だけ', async () => {
  const { db, ids, count } = await database();
  const none = await hook(db, null);
  deepEqual([await none.clearAll(), await count()], [{ imageUris: [] }, 3]);
  const one = await hook(db, { id: ids[0] });
  deepEqual([one.state().totalCount, one.state().history.length], [1, 1]);
  deepEqual([await one.clearAll(), await count()], [{ imageUris: [`p${ids[0]}.jpg`] }, 2]);
  deepEqual([one.state().totalCount, one.state().history.length], [0, 0], '消した後に読み直す');
});

async function webHook(activeTrip) {
  let stored = [{ id: 1, trip_id: 1, image_uri: 'x' }, { id: 2, trip_id: 2, image_uri: 'y' }, { id: 3, trip_id: null, image_uri: 'z' }];
  const writes = [];
  globalThis.localStorage = {
    getItem: () => JSON.stringify(stored),
    setItem: (k, v) => {
      writes.push(k);
      stored = JSON.parse(v);
    },
  };
  let result;
  const { useHistory } = load('hooks/use-history.web.ts', {
    '@/db/queries/history': H,
    '@/hooks/use-history-core': {},
    '@/lib/device-time-zone': {},
    '@/stores/trip-store': { useTripStore: (select) => select({ activeTrip }) },
    '@/hooks/use-purchases': { useIsPro: () => true },
    '@/config/limits': { canSaveEntry: () => true },
    '@/utils/budget-core': budgetCore,
    '@/hooks/use-history-web-rows-core': { storedHistoryRowFromJson: (r) => r },
    '@/utils/home-currency-core': {
      tripHomesFromJson: () => [], homeCurrencyOfTrip: () => 'JPY', budgetTotalsForHome: (rows) => budgetCore.sumBudgetTotals(rows),
      attachHomeCurrencyFromTrips: (rows) => rows, stripHomeCurrency: (r) => r,
    },
  });
  const Probe = () => ((result = useHistory()), null);
  const ui = await render(h(Probe));
  writes.length = 0;
  return { writes, ids: () => stored.map((r) => r.id), state: () => result, clearAll: async () => {
    let out;
    await ui.act(async () => void (out = await result.clearAll()));
    return out;
  } };
}

test('clearAll（Web）：旅行が無ければ何も書かない', async () => {
  const s = await webHook(null);
  deepEqual([await s.clearAll(), s.writes, s.ids()], [{ imageUris: [] }, [], [1, 2, 3]]);
  delete globalThis.localStorage;
});

test('clearAll（Web）：使用中の旅行が在れば、その旅行だけを消して読み直す', async () => {
  const s = await webHook({ id: 1 });
  equal(s.state().totalCount, 1);
  deepEqual([await s.clearAll(), s.ids()], [{ imageUris: ['x'] }, [2, 3]]);
  equal(s.state().totalCount, 0);
  delete globalThis.localStorage;
});
