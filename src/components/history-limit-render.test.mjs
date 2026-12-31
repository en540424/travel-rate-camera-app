/**
 * 履歴のタブ：一覧は新しい 500 件だけ。切れている時は知らせを出し、絞り込みの件数は全件を出す。500 件以下は今のまま。
 * 本物の `history/index.tsx`・`use-history.ts`・記録の読み取り（node:sqlite）を描く。偽物は表示の部品だけ。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

import { h, host, load, render } from '../../tools/test-helpers/mini-render.mjs';

globalThis.__DEV__ = false;
register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const { openExpoSqliteCompat } = await import('../../tools/store-assets/engine/fixtures/expo-sqlite-node.mjs');
const { migrateDatabase } = await import('../db/schema.ts');
const H = await import('../db/queries/history.ts');
const T = await import('../db/queries/trips.ts');
const budgetCore = await import('../utils/budget-core.ts');
const categories = await import('../config/categories.ts');
const historyDate = await import('../utils/history-date-core.ts');
const homeCore = await import('../utils/home-currency-core.ts');
const textFit = await import('../utils/text-fit.ts');
const tripColors = await import('../config/trip-colors.ts');
const tokens = await import('../theme/tokens.ts');

const t = (key, params) => (params ? `${key}${JSON.stringify(params)}` : key);
const note = (shown, total) => `tripRecords.limitNote${JSON.stringify({ shown, total })}`;
const tick = () => new Promise((r) => setImmediate(r));

/** 古い順に `groups` の順で入れる（後の組ほど新しい） */
async function mount(groups, { extraCount = 0 } = {}) {
  const plan = { isPro: true };
  const db = openExpoSqliteCompat(':memory:');
  await migrateDatabase(db);
  const tripId = await T.insertTrip(db, { name: '旅', budget_jpy: 0, base_currency: 'USD', manual_rate: 150 });
  await T.setActiveTrip(db, tripId);
  let n = 0;
  for (const { count, purchased = false, category = null } of groups) {
    for (let i = 0; i < count; i += 1) {
      n += 1;
      await db.runAsync(
        "INSERT INTO conversion_history (currency, foreign_amount, jpy_amount, rate_used, trip_id, is_purchased, category, created_at) VALUES ('USD', 1, 150, 150, ?, ?, ?, datetime('2026-01-01', ?))",
        tripId, purchased ? 1 : 0, category, `+${n} minutes`,
      );
    }
  }
  const activeTrip = await T.getTripById(db, tripId);
  // `extraCount`：行の読みと件数の読みの間に保存が挟まった形（件数だけが多い）
  const queries = { ...H, getHistoryCountForTrip: async (...args) => (await H.getHistoryCountForTrip(...args)) + extraCount };
  const useHistory = load('hooks/use-history.ts', {
    'expo-sqlite': { useSQLiteContext: () => db },
    '@/config/limits': { canSaveEntry: () => true },
    '@/db/queries/history': queries,
    '@/db/queries/history-save-flow': {},
    '@/hooks/use-purchases': { useIsPro: () => plan.isPro },
    '@/stores/trip-store': { useTripStore: (select) => select({ activeTrip }) },
    '@/utils/budget-core': budgetCore,
  });
  const log = { press: new Map(), rows: 0, header: 0 };
  const firstText = (node) =>
    typeof node === 'string' ? node : Array.isArray(node) ? node.map(firstText).find(Boolean) : node?.props ? firstText(node.props.children) : undefined;
  const Screen = load('app/(tabs)/(records)/history/index.tsx', {
    'expo-router': { router: { push() {} }, useFocusEffect: () => {} },
    'react-native': {
      FlatList: ({ data, ListHeaderComponent, ListEmptyComponent }) => {
        log.rows = data.length;
        return h('list', null, ListHeaderComponent, data.length === 0 ? ListEmptyComponent : null);
      },
      Pressable: host('pressable'), View: host('view'), StyleSheet: { create: (o) => o },
      useWindowDimensions: () => ({ width: 393, height: 852, fontScale: 1 }),
      TouchableOpacity: ({ children, onPress }) => (log.press.set(firstText(children), onPress), h('btn', null, children)),
    },
    'react-native-safe-area-context': { SafeAreaView: host('safe') },
    '@/components/themed-text': { ThemedText: host('text') },
    '@/components/domain': { CurrencyFlagImage: () => null },
    '@/components/domain/CategoryBadge': { CategoryBadge: () => null },
    '@/components/domain/CategoryTile': { CategoryTile: () => null },
    '@/components/domain/StatusBadge': { StatusBadge: () => null },
    '@/config/trip-colors': tripColors,
    '@/components/domain/RecordsHeader': { RecordsHeader: () => null },
    '@/components/ui': { EmptyState: ({ title }) => h('empty', null, title) },
    '@/components/resilient-photo': { ResilientPhoto: () => null },
    '@/config/categories': categories,
    '@/constants/camera-screen': { FALLBACK_BUDGET_JPY: 0 },
    '@/config/feature-flags': { SHOW_PRO: true },
    '@/db/queries/history': H,
    '@/hooks/use-history': useHistory,
    '@/hooks/use-purchases': { useIsPro: () => plan.isPro },
    '@/components/proplus/proplus-shortcut': { ProPlusShortcut: () => null },
    '@/hooks/use-proplus': { useProPlusEntryVisible: () => false, useProPlusShortcutBodyKey: (k) => k },
    '@/hooks/use-active-trip-rate': { useActiveTripRate: () => null },
    '@/hooks/use-trips': { useTrips: () => ({ activeTrip }) },
    '@/i18n': { useT: () => t, useAppLanguage: () => 'ja' },
    '@/i18n/region-format': { REGION_FORMAT: {} },
    '@/theme/tokens': tokens,
    '@/hooks/use-rate-labels': { useRateLabels: () => ({}) },
    '@/utils/format': { formatForeign: String, formatHomeAmount: String, formatTripRate: () => 'rate' },
    '@/utils/history-date-core': historyDate,
    '@/utils/locale-date-core': { formatClockTime: () => '' },
    '@/utils/home-currency-core': homeCore,
    '@/utils/text-fit': textFit,
    '@/utils/tab-scroll-reset': { registerTabScrollReset: () => () => {} },
    '@/utils/trip-stats': { getTripStatsForDisplay: (totals) => ({ ...totals, remainingBudget: 0 }) },
  }).default;
  const view = await render(h(Screen));
  const settle = () => view.act(async () => { for (let i = 0; i < 20; i += 1) await tick(); });
  await settle();
  const press = async (label) => {
    ok(log.press.has(label), `${label} が無い`);
    await view.act(() => log.press.get(label)());
  };
  /** 絞り込みの札の「名前|件数」 */
  const segment = (key, count) => view.text().includes(`${key}|${count}`);
  const becomeFree = async () => {
    plan.isPro = false;
    await view.rerender(h(Screen));
    await settle();
  };
  return { view, log, press, segment, becomeFree, text: () => view.text(), unmount: () => view.unmount() };
}

const ALL = 'history.filter.all';
const CANDIDATE = 'converter.status.candidate';
const PURCHASED = 'converter.status.purchased';

test('500 件ちょうど：知らせは出ず、件数は読んだ行の数', async () => {
  const s = await mount([{ count: 200, purchased: true }, { count: 300 }]);
  equal(s.log.rows, 500);
  ok(!s.text().includes('limitNote'));
  deepEqual([s.segment(ALL, 500), s.segment(CANDIDATE, 300), s.segment(PURCHASED, 200)], [true, true, true]);
  await s.press(PURCHASED);
  ok(!s.text().includes('limitNote'));
  await s.unmount();
});

test('501 件：知らせを出し、件数は全件（一覧は 500 件）', async () => {
  const s = await mount([{ count: 1, purchased: true }, { count: 500 }]);
  equal(s.log.rows, 500);
  ok(s.text().includes(note(500, 501)), s.text().slice(0, 600));
  deepEqual([s.segment(ALL, 501), s.segment(CANDIDATE, 500), s.segment(PURCHASED, 1)], [true, true, true]);
  await s.unmount();
});

test('状態の絞り込み：その状態の「表示中／全件」。全部が出ていれば知らせは出ない。0 件なら読んだ範囲を出す', async () => {
  // 古い順：購入済み 10・候補 30・購入済み 480 → 読むのは 購入済み 480 と候補 20
  const s = await mount([{ count: 10, purchased: true }, { count: 30 }, { count: 480, purchased: true }]);
  ok(s.text().includes(note(500, 520)));
  await s.press(PURCHASED);
  equal(s.log.rows, 480);
  ok(s.text().includes(note(480, 490)), s.text().slice(0, 600));
  await s.press(CANDIDATE);
  equal(s.log.rows, 20);
  ok(s.text().includes(note(20, 30)));
  await s.unmount();

  const all = await mount([{ count: 20, purchased: true }, { count: 490 }, { count: 10, purchased: true }]);
  await all.press(CANDIDATE);
  ok(all.text().includes(note(490, 490)) === false && !all.text().includes('limitNote'), '候補は全部出ている');
  await all.unmount();

  const none = await mount([{ count: 5, purchased: true }, { count: 500 }]);
  await none.press(PURCHASED);
  equal(none.log.rows, 0);
  ok(none.segment(PURCHASED, 5));
  ok(none.text().includes(note(500, 505)), '0 件の時は「0 件を表示」と出さない');
  await none.unmount();
});

test('分類の絞り込み：全件の数が無いので、読んだ範囲（500／全件）を出す。状態と重ねても同じ', async () => {
  const s = await mount([{ count: 30 }, { count: 497 }, { count: 3, category: categories.CATEGORIES[0].id }]);
  await s.press(categories.CATEGORIES[0].labelKey);
  equal(s.log.rows, 3);
  ok(s.text().includes(note(500, 530)), s.text().slice(0, 900));
  await s.press(CANDIDATE);
  ok(s.text().includes(note(500, 530)));
  await s.unmount();
});

test('上限まで読んでいない時は、件数が読んだ行より多くても知らせない（読みの間に保存が挟まった形）', async () => {
  for (const count of [10, 499]) {
    const s = await mount([{ count }], { extraCount: 1 });
    ok(!s.text().includes('limitNote'), `${count} 件`);
    ok(s.segment(ALL, count));
    await s.unmount();
  }
});

test('絞り込んだ状態が全体でも 0 件の時は、知らせを出さない', async () => {
  const s = await mount([{ count: 501 }]);
  ok(s.text().includes(note(500, 501)));
  await s.press(PURCHASED);
  equal(s.log.rows, 0);
  ok(!s.text().includes('limitNote'));
  await s.press(CANDIDATE);
  ok(s.text().includes(note(500, 501)));
  await s.unmount();
});

test('無料に戻った人には分類の絞り込みが残らない：一覧は 500 件に戻り、知らせは状態の数', async () => {
  const s = await mount([{ count: 30, purchased: true }, { count: 497 }, { count: 3, category: categories.CATEGORIES[0].id }]);
  await s.press(categories.CATEGORIES[0].labelKey);
  equal(s.log.rows, 3);
  await s.becomeFree();
  equal(s.log.rows, 500);
  ok(s.text().includes(note(500, 530)));
  await s.press(PURCHASED);
  equal(s.log.rows, 0);
  ok(s.text().includes(note(500, 530)));
  await s.press(CANDIDATE);
  equal(s.log.rows, 500);
  ok(!s.text().includes('limitNote'), '候補 500 件は全部出ている');
  await s.unmount();
});
