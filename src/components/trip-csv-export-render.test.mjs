/**
 * HD-13（H-X55）：旅行ごとの CSV の一覧の**描く試験**。本物の `trip-csv-export.tsx`・画面の決め・`trip-csv-export.ts`・CSV の組み立て・
 * 記録と旅行の読み取り（node:sqlite）。偽物は端末の口と共有。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';

import { h, host, load, React, render } from '../../tools/test-helpers/mini-render.mjs';

globalThis.__DEV__ = false;
register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const { openExpoSqliteCompat } = await import('../../tools/store-assets/engine/fixtures/expo-sqlite-node.mjs');
const { migrateDatabase } = await import('../db/schema.ts');
const H = await import('../db/queries/history.ts');
const T = await import('../db/queries/trips.ts');
const CSV = await import('../lib/csv-export-core.ts');
const DATE = await import('../utils/history-date-core.ts');
const HOME = await import('../utils/home-currency-core.ts');
const CATEGORIES = await import('../config/categories.ts');

const MANY = 501;
const tick = () => new Promise((r) => setImmediate(r));
const flush = async () => {
  for (let i = 0; i < 40; i += 1) await tick();
};
const t = (key, params) => (params ? `${key}${JSON.stringify(params)}` : key);

/** 旅行 3 件（終了・使用中・0 件）と、旅行に入っていない記録 */
async function database({ without = MANY } = {}) {
  const db = openExpoSqliteCompat(':memory:');
  await migrateDatabase(db);
  const ids = [];
  for (const name of ['終了', '使用中', '空']) ids.push(await T.insertTrip(db, { name, budget_jpy: 0, base_currency: 'USD', manual_rate: 150 }));
  await T.archiveTrip(db, ids[0]);
  await T.setActiveTrip(db, ids[1]);
  const add = async (tripId, n) => {
    for (let i = 0; i < n; i += 1) await H.insertHistory(db, { currency: 'USD', foreign_amount: 1, jpy_amount: 150, rate_used: 150, trip_id: tripId });
  };
  await add(ids[0], 2);
  await add(ids[1], MANY);
  // trip_id が NULL の記録と、旅行の行が無い記録
  if (without > 0) {
    await add(null, without - 1);
    await add(999, 1);
  }
  return db;
}

async function mount({ db, isPro = true, os = 'ios', showPro = true, status = 'shared', hold = false, fail = false } = {}) {
  const log = { shared: [], alerts: [], redirect: null, press: new Map(), announced: [], db: 0 };
  const env = { fail, release: null };
  const marks = load('hooks/data-work-mark.ts');
  const history = { ...H, getBudgetTotalsByTrip: async (d) => {
    if (env.fail) throw new Error('read');
    return H.getBudgetTotalsByTrip(d);
  } };
  const tripCsv = load('lib/trip-csv-export.ts', {
    '@/config/categories': CATEGORIES,
    '@/db/queries/history': history,
    '@/i18n/region-format': { REGION_FORMAT: { separators: { decimal: '.' } }, REGIONAL_FORMATS: false },
    '@/lib/csv-export-core': CSV,
    '@/lib/csv-format-preference': { createCsvFormatChoice: () => ({ load: async () => {}, formatForExport: async () => 'comma' }) },
    '@/lib/csv-export-service': {
      shareCsv: async (name, csv) => {
        log.shared.push({ name, csv, marked: marks.DATA_WORK_MARK.current });
        if (hold) await new Promise((resolve) => (env.release = resolve));
        return { status };
      },
    },
    '@/utils/history-date-core': DATE,
    '@/utils/home-currency-core': HOME,
  });
  const Screen = load('app/trip-csv-export.tsx', {
    'expo-router': {
      Redirect: ({ href }) => ((log.redirect = href), null),
      useFocusEffect: (run) => React.useEffect(() => run(), [run]),
    },
    'expo-sqlite': { useSQLiteContext: () => ((log.db += 1), db) },
    'react-native': {
      Platform: { OS: os },
      View: host('view'), ScrollView: host('scroll'), StyleSheet: { create: (o) => o },
      ActivityIndicator: () => h('spinner', null, '(spinner)'),
      Pressable: ({ children, onPress, disabled, accessibilityLabel, accessibilityState }) => {
        log.press.set(accessibilityLabel, { onPress, disabled, accessibilityState });
        return h('btn', null, typeof children === 'function' ? children({ pressed: false }) : children);
      },
      Alert: { alert: (title, body) => log.alerts.push([title, body]) },
      AccessibilityInfo: { announceForAccessibility: (m) => log.announced.push(m) },
    },
    '@/components/themed-text': { ThemedText: host('text') },
    '@/components/ui': {
      SecondaryButton: ({ title, onPress }) => ((log.retry = onPress), h('btn', null, title)),
      SettingSection: host('section'),
    },
    '@/config/feature-flags': { SHOW_PRO: showPro },
    '@/db/queries/history': history,
    '@/db/queries/trips': T,
    '@/hooks/data-work-mark': marks,
    '@/hooks/use-purchases': { useIsPro: () => isPro },
    '@/i18n': { useT: () => t },
    '@/lib/trip-csv-export': tripCsv,
    '@/lib/trip-csv-export-screen-core': load('lib/trip-csv-export-screen-core.ts'),
    '@/theme/tokens': { color: {}, radius: {}, spacing: {}, typography: { bodyLg: {}, body: {}, label: {} } },
  }).default;
  const view = await render(h(Screen));
  await view.act(flush);
  const act = (run) =>
    view.act(async () => {
      await run();
      await flush();
    });
  const row = (name) => [...log.press].find(([label]) => label.startsWith(`${name}, `))?.[1];
  return { log, env, view, act, row, marks, press: (name) => act(() => void row(name).onPress()) };
}

const count = (n) => `dataManagement.export.count{"count":${n}}`;
const dataLines = (csv) => csv.split('\r\n').filter((line) => line !== '').length - 1;

test('旅行の一覧と同じ順（使用中 → 終了は最後）・件数・「終了」の印・最後に旅行に入っていない記録。0 件は押せない', async () => {
  const s = await mount({ db: await database() });
  deepEqual([...s.log.press.keys()], [
    `使用中, ${count(MANY)}`,
    '空, tripCsvExport.empty',
    `終了, trip.badge.ended, ${count(2)}`,
    `tripCsvExport.orphan, ${count(MANY)}`,
  ]);
  deepEqual([s.row('空').disabled, s.row('空').accessibilityState], [true, { disabled: true, busy: false }]);
  ok(s.view.text().includes('tripCsvExport.note'));
  await s.act(() => void s.row('空').onPress());
  equal(s.log.shared.length, 0);
});

test('押した旅行の全件（500 件を超えても）を書き出す。旅行に入っていない記録も全件', async () => {
  const s = await mount({ db: await database() });
  await s.press('使用中');
  await s.press('tripCsvExport.orphan');
  deepEqual(s.log.shared.map((x) => dataLines(x.csv)), [MANY, MANY]);
  ok(s.log.shared[0].name.includes('使用中'), s.log.shared[0].name);
  ok(s.log.shared[1].name.includes('tripCsvExport.orphan'), s.log.shared[1].name);
  deepEqual(s.log.alerts, []);
});

test('旅行に入っていない記録が無ければ、その行は出さない', async () => {
  const s = await mount({ db: await database({ without: 0 }) });
  equal(s.row('tripCsvExport.orphan'), undefined);
  equal(s.log.press.size, 3);
});

test('書き出しの間は DATA_WORK_MARK・回る印・ほかの行を押せない。終われば（失敗でも・画面が外れても）戻る', async () => {
  for (const [status, alert] of [
    ['shared', []],
    ['error', [['dataManagement.alert.exportFailed.title', 'dataManagement.alert.exportFailed.body']]],
    ['unavailable', [['dataManagement.alert.unavailable.title', 'dataManagement.alert.unavailable.body']]],
  ]) {
    const s = await mount({ db: await database(), status, hold: true });
    const press = s.row('使用中').onPress;
    await s.act(() => (press(), void press()));
    deepEqual([s.log.shared.length, s.log.shared[0].marked, s.marks.DATA_WORK_MARK.current], [1, 1, 1], '連打は 1 回');
    deepEqual(s.row('使用中').accessibilityState, { disabled: true, busy: true });
    equal(s.row('終了').disabled, true);
    ok(s.view.text().includes('(spinner)'));
    deepEqual(s.log.announced, ['dataManagement.export.running']);
    await s.act(() => s.env.release());
    equal(s.marks.DATA_WORK_MARK.current, 0);
    equal(s.row('終了').disabled, false);
    deepEqual(s.log.alerts, alert);
  }
  const left = await mount({ db: await database(), status: 'error', hold: true });
  await left.press('使用中');
  await left.view.unmount();
  equal(left.marks.DATA_WORK_MARK.current, 1);
  left.env.release();
  await flush();
  // 画面を離れた後の失敗も知らせる
  deepEqual([left.marks.DATA_WORK_MARK.current, left.log.alerts], [0, [['dataManagement.alert.exportFailed.title', 'dataManagement.alert.exportFailed.body']]]);
});

test('読めない時は「読めませんでした」とやり直し（0 件と見せない）', async () => {
  const warn = console.warn;
  console.warn = () => {};
  try {
    const s = await mount({ db: await database(), fail: true });
    ok(s.view.text().includes('tripCsvExport.failed') && s.view.text().includes('tripCsvExport.retry'), s.view.text());
    ok(!s.view.text().includes('tripCsvExport.empty'));
    equal(s.log.press.size, 0);
    s.env.fail = false;
    await s.act(() => s.log.retry());
    ok(!s.view.text().includes('tripCsvExport.failed'));
    equal(s.log.press.size, 4);
  } finally {
    console.warn = warn;
  }
});

test('旅行も記録も無い時は「記録はありません」', async () => {
  const db = openExpoSqliteCompat(':memory:');
  await migrateDatabase(db);
  const s = await mount({ db });
  ok(s.view.text().includes('tripCsvExport.empty'), s.view.text());
  equal(s.log.press.size, 0);
});

test('Pro でない・Web・SHOW_PRO が偽なら、DB を読む前にデータ管理へ移す。経路は登録してある', async () => {
  for (const options of [{ isPro: false }, { os: 'web' }, { showPro: false }]) {
    const s = await mount({ db: {}, ...options });
    deepEqual([s.log.redirect, s.log.db, s.log.press.size], ['/data-management', 0, 0], JSON.stringify(options));
  }
  ok(readFileSync(new URL('../app/_layout.tsx', import.meta.url), 'utf8').includes('<Stack.Screen name="trip-csv-export"'));
});

test('並びは読んだ順に頼らない（旅行の一覧と同じ規則：終了していない旅行は使用中が先）', () => {
  const { csvTripRows } = load('lib/trip-csv-export-screen-core.ts');
  const trip = (id, is_active, archived_at = null) => ({ id, name: `t${id}`, is_active, archived_at });
  const rows = csvTripRows({ trips: [trip(1, 0, '2026-01-01'), trip(2, 0), trip(3, 1), trip(4, 0)], totals: new Map(), withoutTrip: 1 });
  deepEqual(rows.map((r) => r.tripId), [3, 2, 4, 1, null]);
});
