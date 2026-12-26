/**
 * PX-05／GX-14（監査 A-1・A-4）：無料へ下がった人（と購入の状態をまだ確かめられない人）が、自動の旅行のレートを手で入れて保存できる事と、
 * 「古いことを承知で使う」の印が、レートを読む画面の全部に同じに届く事。
 * 本物を使う物：画面（`rate-setup.tsx`・`trip-edit.tsx`）・`use-fx-trip-screen`・`createDbTripOps`・`trips.ts`・`trip-auto-rate.ts`・`rates.ts`（`node:sqlite`）。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { register } from 'node:module';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

globalThis.__DEV__ = false;
register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const { makeEnv, loadScreen, snapshot, autoTripRow } = await import('../../tools/test-helpers/screen-env-w10b.mjs');
const { loadModuleText } = await import('../../tools/test-helpers/screen-harness-w10b.mjs');
const { openExpoSqliteCompat } = await import('../../tools/store-assets/engine/fixtures/expo-sqlite-node.mjs');
const { migrateDatabase } = await import('../db/schema.ts');
const T = await import('../db/queries/trips.ts');
const R = await import('../db/queries/rates.ts');
const W = await import('../db/queries/trip-write-flow.ts');

const SRC = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
const SCREENS = { 'trip-edit': SRC('app/trip-edit.tsx'), 'rate-setup': SRC('app/rate-setup.tsx') };
const DAY = 86400e3;
const daysAgo = (n) => new Date(Date.now() - n * DAY).toISOString();

const LAPSED = { plan: 'free', sourceReady: true, consent: 'present', snapshot: snapshot() };
/** 無料（下がった・確かめられない時はプランの初めの値の 'free'）と、出所が無い時の Pro・Pro+（為替の入口が出せない組） */
const CLOSED = [
  ['無料', LAPSED],
  ['Pro・出所なし', { ...LAPSED, plan: 'pro', sourceReady: false }],
  ['Pro+・出所なし', { ...LAPSED, plan: 'pro_plus', sourceReady: false }],
];
const OPEN = [['Pro', { ...LAPSED, plan: 'pro' }], ['Pro+', { ...LAPSED, plan: 'pro_plus' }]];

const autoValue = (fetchedAt = new Date().toISOString(), over = {}) => ({
  rate: 150, local: 'USD', home: 'JPY', date: fetchedAt.slice(0, 10), provider: 'frankfurter', fetchedAt, ...over,
});

/** 本物の DB と本物の旅行の書き込みの上に画面を開く */
async function open(name, scn, { kind = 'auto', value = autoValue(), manualRate = 0, sql } = {}) {
  const db = openExpoSqliteCompat(':memory:');
  await migrateDatabase(db, { allowV8: true });
  const id = await T.insertTrip(db, {
    name: '欧州', budget_jpy: 60000, base_currency: 'USD', target_currency: 'JPY',
    manual_rate: kind === 'auto' ? 0 : 150, autoRate: kind === 'auto' ? value : undefined,
  });
  await db.runAsync('UPDATE trips SET is_active = 1, manual_rate = CASE WHEN ? > 0 THEN ? ELSE manual_rate END WHERE id = ?', manualRate, manualRate, id);
  if (sql) await db.execAsync(sql);
  const trip = await T.getTripById(db, id);
  const env = await makeEnv({ ...scn, screen: name, trip });
  const order = [];
  const ops = W.createDbTripOps(db, {
    activeTripId: () => env.state.activeTrip?.id,
    setActiveTrip: (t) => { env.state.activeTrip = t; env.rt.touch(); },
    setSelectedCurrency: () => {},
  });
  const spied = Object.fromEntries(Object.entries(ops).map(([k, f]) => [k, async (...a) => {
    order.push(k);
    if (k === 'editTrip') env.log.editTrip.push({ id: a[0], fields: a[1] });
    return f(...a);
  }]));
  const useTrips = () => ({
    activeTrip: env.state.activeTrip, ...spied,
    switchTrip: async () => ({ blocked: false }), removeTrip: async () => {}, restoreTrip: async () => ({ blocked: false }), isReadOnlyTrip: () => false,
  });
  const s = await loadScreen(SCREENS[name], env, `${name}.tsx`, {
    extraModules: {
      '@/hooks/use-trips': { useTrips },
      '@/hooks/use-rates': { useRates: () => ({ saveRate: async (c, r) => { order.push('saveRate'); env.log.saveRate.push([c, r]); await R.upsertRate(db, c, r); } }) },
      '@/hooks/use-all-history': { useAllHistory: () => ({ tripMap: new Map([[id, trip]]), reload: async () => {} }) },
    },
  });
  s.render();
  await s.settle();
  return {
    env, s, db, order,
    row: () => db.getFirstAsync('SELECT * FROM trips WHERE id = ?', id),
    rates: () => db.getAllAsync('SELECT currency, rate FROM exchange_rates WHERE currency = ?', 'USD'),
  };
}
const L = (env, key, params) => env.t(key, params);
const pressSave = (name, s, env) => s.press(name === 'trip-edit' ? L(env, 'tripEdit.button.save') : s.ui().pressables.length - 1);
const rateInput = (name) => (name === 'trip-edit' ? 1 : 0);
const manualRow = async (x, rate) => {
  const r = await x.row();
  equal(r.rate_mode, 'manual');
  equal(r.manual_rate, rate);
  equal(r.auto_rate, null);
  equal(r.auto_rate_fetched_at, null);
};
const seededRates = async (x) => (await x.rates()).map((r) => r.rate);

/* ───────────── A-1：手入力の保存 ───────────── */

for (const [label, scn] of CLOSED) {
  for (const name of ['rate-setup', 'trip-edit']) {
    test(`A-1 ${label} × 自動の旅行 × ${name}：手で入れて保存すると手動の旅行になり、入れた値が入る。予備の表は旅行の後`, async () => {
      const x = await open(name, scn);
      if (name === 'trip-edit') {
        await x.s.type(0, '名前を変えた');
        await x.s.type(2, '70000');
        await x.s.type(3, '2026-12-10');
        await x.s.type(4, '2026-12-20');
      }
      await x.s.type(rateInput(name), '152.5');
      await pressSave(name, x.s, x.env);
      await manualRow(x, 152.5);
      if (name === 'trip-edit') {
        const r = await x.row();
        deepEqual([r.name, r.budget_jpy, r.started_at, r.ended_at], ['名前を変えた', 70000, '2026-12-10', '2026-12-20']);
      }
      deepEqual(await seededRates(x), [152.5]);
      equal(x.order.at(-1), 'saveRate', '予備の表は旅行の保存の後');
      deepEqual(x.env.log.router, ['back']);
      deepEqual(x.env.log.alerts, []);
      x.s.unmount();
    });

    test(`A-1 ${label} × 自動の旅行 × ${name}：旅行が書けなければ画面に残り、知らせを出し、予備の表は書かない（成功の振動も出さない）`, async () => {
      const x = await open(name, scn, { sql: 'CREATE TRIGGER block_mode BEFORE UPDATE OF rate_mode ON trips BEGIN SELECT RAISE(IGNORE); END;' });
      const before = await seededRates(x);
      await x.s.type(rateInput(name), '152.5');
      await pressSave(name, x.s, x.env);
      equal((await x.row()).rate_mode, 'auto');
      deepEqual(await seededRates(x), before);
      deepEqual(x.env.log.saveRate, []);
      deepEqual(x.env.log.router, []);
      equal(x.env.log.haptics, 0);
      equal(x.env.log.alerts.length, 1);
      // trip-edit は旅行の内容を書いた後に切り替えだけが落ちるので、書けた物を言う（「保存できませんでした」と言い切らない）
      deepEqual(
        [x.env.log.alerts[0].title, x.env.log.alerts[0].message],
        name === 'trip-edit' ? [L(x.env, 'fx.edit.rateNotApplied'), undefined] : [L(x.env, 'trip.alert.saveFailed.title'), L(x.env, 'fx.edit.notApplied')],
      );
      x.s.unmount();
    });
  }

  test(`A-1 ${label} × 自動の旅行 × trip-edit：レートを入れずに名前だけ変えると、自動の旅行のまま名前が入る（予備の表は書かない）`, async () => {
    const x = await open('trip-edit', scn);
    await x.s.type(0, '名前だけ');
    await pressSave('trip-edit', x.s, x.env);
    const r = await x.row();
    deepEqual([r.name, r.rate_mode, r.auto_rate, r.manual_rate], ['名前だけ', 'auto', 150, 0]);
    deepEqual(x.env.log.saveRate, []);
    deepEqual(x.env.log.router, ['back']);
    deepEqual(x.env.log.alerts, []);
    x.s.unmount();
  });
}

test('A-1 trip-edit：名前の書き込みが拒まれたら、手動へ切り替えず、予備の表も書かず、画面に残る', async () => {
  const x = await open('trip-edit', LAPSED, { sql: 'CREATE TRIGGER block_name BEFORE UPDATE OF name ON trips BEGIN SELECT RAISE(IGNORE); END;' });
  await x.s.type(0, '変えた');
  await x.s.type(1, '152.5');
  await pressSave('trip-edit', x.s, x.env);
  equal((await x.row()).rate_mode, 'auto');
  deepEqual([x.env.log.saveRate, x.env.log.router, x.env.log.alerts.length], [[], [], 1]);
  x.s.unmount();
});

test('A-1 trip-edit：読めないレートが入っている間は保存できない（黙って捨てない）', async () => {
  const x = await open('trip-edit', LAPSED);
  await x.s.type(1, '1,2,3');
  equal(await pressSave('trip-edit', x.s, x.env), false);
  x.s.unmount();
});

test('A-1 trip-edit：現地通貨を変える時はレートが要る。入れて保存すると、新しい通貨の手動の旅行になる（「入れ直します」は出さない）', async () => {
  const x = await open('trip-edit', LAPSED);
  await x.s.press('EUR');
  equal(await pressSave('trip-edit', x.s, x.env), false, 'レートなしでは保存できない');
  await x.s.type(1, '160');
  await pressSave('trip-edit', x.s, x.env);
  await x.s.alertPress(1);
  await manualRow(x, 160);
  equal((await x.row()).base_currency, 'EUR');
  equal(x.env.log.alerts.length, 1, '出るのは通貨の変更の確認だけ');
  deepEqual(x.env.log.router, ['back']);
  deepEqual(x.order.filter((k) => k !== 'saveRate'), ['editTrip', 'changeAutoTripLocalCurrency', 'switchTripToManual']);
  x.s.unmount();
});

test('A-1 trip-edit：国内の通貨へ変える保存は、レートなしで国内の旅行になる', async () => {
  const x = await open('trip-edit', LAPSED);
  await x.s.press('JPY');
  await pressSave('trip-edit', x.s, x.env);
  await x.s.alertPress(1);
  const r = await x.row();
  deepEqual([r.base_currency, r.rate_mode, r.manual_rate], ['JPY', null, 0]);
  deepEqual(x.env.log.saveRate, []);
  deepEqual(x.env.log.router, ['back']);
  x.s.unmount();
});

for (const name of ['rate-setup', 'trip-edit']) {
  test(`A-1 R3（自動の行に手入力の値）× 無料 × ${name}：保存が通る（拒まれた書き込みを成功に見せない）`, async () => {
    const x = await open(name, LAPSED, { manualRate: 140 });
    await x.s.type(rateInput(name), '141');
    await pressSave(name, x.s, x.env);
    await manualRow(x, 141);
    deepEqual(x.env.log.router, ['back']);
    x.s.unmount();
  });
}

for (const [label, scn] of OPEN) {
  test(`A-1 ${label}（入口が出せる）× rate-setup：手動に切り替えて保存すると、旅行の後に予備の表`, async () => {
    const x = await open('rate-setup', scn);
    await x.s.press(L(x.env, 'fx.switch.toManualButton'));
    await x.s.type(0, '152.5');
    await pressSave('rate-setup', x.s, x.env);
    await manualRow(x, 152.5);
    deepEqual(x.order, ['switchTripToManual', 'saveRate']);
    deepEqual(x.env.log.router, ['back']);
    x.s.unmount();
  });
  test(`A-1 ${label}（入口が出せる）× trip-edit：レートの欄は出さず、名前だけが入る（今までと同じ）`, async () => {
    const x = await open('trip-edit', scn);
    equal(x.s.ui().inputs.length, 4);
    await x.s.type(0, '名前だけ');
    await pressSave('trip-edit', x.s, x.env);
    deepEqual([(await x.row()).rate_mode, (await x.row()).name], ['auto', '名前だけ']);
    x.s.unmount();
  });
}

/* ───────────── 手動の旅行（今の公開版）：書く順番・戻り方は変えない ───────────── */

for (const name of ['rate-setup', 'trip-edit']) {
  test(`手動の旅行 × ${name}：書く順番は今までどおり。拒まれた時だけ画面に残る`, async () => {
    const x = await open(name, LAPSED, { kind: 'manual' });
    await x.s.type(rateInput(name), '152.5');
    await pressSave(name, x.s, x.env);
    deepEqual(x.order, name === 'rate-setup' ? ['saveRate', 'editTrip'] : ['editTrip', 'saveRate']);
    deepEqual([(await x.row()).manual_rate, x.env.log.router, x.env.log.alerts], [152.5, ['back'], []]);
    x.s.unmount();

    const y = await open(name, LAPSED, { kind: 'manual', sql: 'CREATE TRIGGER block_rate BEFORE UPDATE OF manual_rate ON trips BEGIN SELECT RAISE(IGNORE); END;' });
    await y.s.type(rateInput(name), '152.5');
    await pressSave(name, y.s, y.env);
    deepEqual([y.env.log.router, y.env.log.haptics, y.env.log.alerts.length], [[], 0, 1]);
    y.s.unmount();
  });
}

/* ───────────── A-4：「古いことを承知で使う」 ───────────── */

for (const [label, scn] of [...CLOSED, ...OPEN]) {
  test(`A-4 ${label} × rate-setup：7日を越えた自動の値に「古いことを承知で使う」が出て、押すと記録される（通信しない）`, async () => {
    const value = autoValue(daysAgo(10));
    const x = await open('rate-setup', scn, { value });
    await x.s.press(L(x.env, 'fx.staleNotice.use'));
    equal(x.env.log.confirmStale.length, 1);
    equal(x.env.log.confirmStale[0][1], value.fetchedAt);
    if (label === '無料') deepEqual(x.env.log.refresh, []);
    x.s.unmount();
  });
}

test('A-4 14日を越えた値には、無料でも「古いことを承知で使う」を出さない（今のまま）', async () => {
  const x = await open('rate-setup', LAPSED, { value: autoValue(daysAgo(20)) });
  ok(!x.s.ui().pressables.some((p) => p.label.includes(L(x.env, 'fx.staleNotice.use'))));
  x.s.unmount();
});

test('A-4 本物の `useActiveTripRate`・一覧の `useStaleOk`・本物の store：確かめた後は、どの読み方も同じ値。印はその旅行・その取得日時にだけ効く', async () => {
  const store = await import('../stores/fx-store.ts');
  const clock = await import('../lib/fx/trip-rate-clock-core.ts');
  const { tripShortRateText } = await import('../utils/trip-rate-text.ts');
  const React = { useState: (v) => [v, () => {}], useEffect: () => {}, useMemo: (f) => f() };
  const stores = {
    ...store,
    useFxStore: (select) => select(store.useFxStore.getState()),
    useStaleConfirmed: (trip) => store.isStaleConfirmed(store.useFxStore.getState().staleConfirmed, trip?.id, trip?.auto_rate_fetched_at),
  };
  const resolvedHook = loadModuleText(SRC('hooks/use-resolved-trip-rate.ts'), 'use-resolved-trip-rate.ts', { react: React, 'react-native': { AppState: {} }, '@/lib/fx/trip-rate-clock-core': clock }, React);
  const hook = loadModuleText(SRC('hooks/use-active-trip-rate.ts'), 'use-active-trip-rate.ts', { '@/hooks/use-resolved-trip-rate': resolvedHook, '@/stores/fx-store': stores }, React);
  const fetchedAt = daysAgo(10);
  const trip = autoTripRow({ id: 41, auto_rate_fetched_at: fetchedAt, auto_rate_date: fetchedAt.slice(0, 10) });
  equal(hook.useActiveTripRate(trip).rate, 0, '確かめる前は使わない');
  const before = tripShortRateText(trip, new Date(), undefined, hook.useStaleOk()(trip));
  store.useFxStore.getState().confirmStale(41, fetchedAt);
  equal(hook.useActiveTripRate(trip).rate, 150);
  const after = tripShortRateText(trip, new Date(), undefined, hook.useStaleOk()(trip));
  ok(after !== before && after.includes('150'), `${before} → ${after}`);
  equal(hook.useActiveTripRate({ ...trip, id: 42 }).rate, 0, '別の旅行には効かない');
  equal(hook.useActiveTripRate({ ...trip, auto_rate_fetched_at: daysAgo(9) }).rate, 0, '別の取得には効かない');
  const old = daysAgo(20);
  store.useFxStore.getState().confirmStale(41, old);
  equal(hook.useActiveTripRate({ ...trip, auto_rate_fetched_at: old, auto_rate_date: old.slice(0, 10) }).rate, 0, '14日を越えた値は使わない');
});

/* ───────────── A-1：打った後に入口が出せるようになった時 ───────────── */

for (const name of ['rate-setup', 'trip-edit']) {
  test(`A-1 ${name}：欄へ打った後で入口が出せるようになっても、欄と入れた値が残り、保存できる`, async () => {
    const x = await open(name, LAPSED);
    await x.s.type(rateInput(name), '152.5');
    Object.assign(x.env.modules['@/hooks/use-fx-actions'].useFxActions(), { canShowFxUi: () => true });
    x.s.render();
    await x.s.settle();
    await pressSave(name, x.s, x.env);
    await manualRow(x, 152.5);
    x.s.unmount();
  });
}

const SRC_ROOT = fileURLToPath(new URL('../', import.meta.url));
function sources(dir = SRC_ROOT) {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return sources(p);
    return /\.tsx?$/.test(n) && !n.endsWith('.d.ts') ? [p] : [];
  });
}
const code = (p) => readFileSync(p, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const callers = (re) =>
  sources().filter((p) => re.test(code(p).replace(/(export )?function \w+\(/g, 'DECL('))).map((p) => relative(SRC_ROOT, p).replaceAll('\\', '/')).sort();

test('A-4 静的：使うレートを読む所は、確かめた印を渡す1つの hook を通る（通らない呼び出しが増えたら落ちる）', () => {
  deepEqual(callers(/\buseResolvedTripRate\(/), ['hooks/use-active-trip-rate.ts']);
  ok(/useResolvedTripRate\(trip, useStaleConfirmed\(trip\)\)/.test(code(join(SRC_ROOT, 'hooks/use-active-trip-rate.ts'))));
  deepEqual(callers(/\buseActiveTripRate\(/), [
    'app/(tabs)/(records)/history/index.tsx',
    'app/(tabs)/converter.tsx',
    'app/(tabs)/index.tsx',
    'app/(tabs)/index.web.tsx',
    'app/(tabs)/settings.tsx',
    'app/(tabs)/translation.tsx',
    'app/(tabs)/trip.tsx',
    'app/rate-setup.tsx',
    'app/trip-created.tsx',
    'hooks/use-trip-record-add.ts',
  ]);
  // 一覧の短いレートの行も、旅行ごとの印を渡す
  for (const f of ['app/trip-list.tsx', 'components/domain/ActiveTripSwitchSheet.tsx']) {
    const calls = code(join(SRC_ROOT, f)).match(/tripShortRateText\([^)]*\)+/g) ?? [];
    ok(calls.length > 0, f);
    for (const c of calls) ok(c.includes('isStaleOk('), `${f}: ${c}`);
  }
  deepEqual(callers(/\btripShortRateText\(/), ['app/trip-list.tsx', 'components/domain/ActiveTripSwitchSheet.tsx']);
  // `resolveTripRate` を直に呼ぶ所。`fx-apply-core`・`fx-settings-screen-core` は方式（mode）を見るだけでレートを使わない
  deepEqual(callers(/\bresolveTripRate\(/), [
    'lib/fx/fx-apply-core.ts',
    'lib/fx/fx-screen-core.ts',
    'lib/fx/fx-settings-screen-core.ts',
    'lib/fx/trip-rate-clock-core.ts',
    'lib/proplus/trip-hub-core.ts',
    'utils/trip-rate-text.ts',
  ]);
});

test('A-1 trip-edit × R3（自動の行に手入力の値が前もって欄に入る）：欄を触らず名前だけ変えると、自動の行のまま・予備の表も書かない', async () => {
  const x = await open('trip-edit', LAPSED, { manualRate: 140 });
  const before = await seededRates(x);
  await x.s.type(0, '名前だけ');
  await pressSave('trip-edit', x.s, x.env);
  const r = await x.row();
  deepEqual([r.name, r.rate_mode, r.auto_rate, r.manual_rate], ['名前だけ', 'auto', 150, 140]);
  deepEqual([x.env.log.saveRate, await seededRates(x), x.env.log.router, x.env.log.alerts], [[], before, ['back'], []]);
  x.s.unmount();
});

/* ───────────── 検品の小 ───────────── */

const BLOCK_SWITCH = "CREATE TRIGGER block_switch BEFORE UPDATE OF rate_mode ON trips WHEN NEW.rate_mode = 'manual' BEGIN SELECT RAISE(IGNORE); END;";

for (const [label, currency] of [['通貨はそのまま', null], ['通貨も変える', 'EUR']]) {
  test(`trip-edit（${label}）：旅行の内容は書けて、手動への切り替えだけ落ちた時は、書けた物を言う。もう一度押すと直る`, async () => {
    const x = await open('trip-edit', LAPSED, { sql: BLOCK_SWITCH });
    await x.s.type(0, '名前を変えた');
    if (currency) await x.s.press(currency);
    await x.s.type(1, '152.5');
    await pressSave('trip-edit', x.s, x.env);
    if (currency) await x.s.alertPress(1);
    const r = await x.row();
    deepEqual([r.name, r.base_currency, r.rate_mode], ['名前を変えた', currency ?? 'USD', 'auto']);
    const last = x.env.log.alerts.at(-1);
    deepEqual([last.title, last.message], [L(x.env, 'fx.edit.rateNotApplied'), undefined]);
    deepEqual([x.env.log.router, x.env.log.saveRate], [[], []]);
    await x.db.execAsync('DROP TRIGGER block_switch');
    await pressSave('trip-edit', x.s, x.env);
    if (currency) await x.s.alertPress(1);
    await manualRow(x, 152.5);
    deepEqual(x.env.log.router, ['back']);
    x.s.unmount();
  });
}

for (const [label, scn] of [['無料', LAPSED], ['Pro', { ...LAPSED, plan: 'pro' }]]) {
  test(`${label} × 14日を超えた自動の値：入口が出せない時は手で入れる事だけを言い、出せる時は再取得も言う`, async () => {
    const x = await open('rate-setup', scn, { value: autoValue(daysAgo(20)) });
    const [want, not] = label === '無料' ? ['fx.staleNotice.unavailableManual', 'fx.staleNotice.unavailable'] : ['fx.staleNotice.unavailable', 'fx.staleNotice.unavailableManual'];
    const lines = x.s.ui().texts;
    ok(lines.includes(L(x.env, want, { count: 20 })), lines.join('|'));
    ok(!lines.includes(L(x.env, not, { count: 20 })));
    x.s.unmount();
  });
}

test('trip-edit：自動の行に手入力の値が在り、通貨を変えて前と同じ文字を入れても、手で入れた値として書く', async () => {
  const x = await open('trip-edit', LAPSED, { manualRate: 140 });
  await x.s.press('EUR');
  await x.s.type(1, '140');
  await pressSave('trip-edit', x.s, x.env);
  await x.s.alertPress(1);
  await manualRow(x, 140);
  equal((await x.row()).base_currency, 'EUR');
  deepEqual(x.env.log.saveRate, [['EUR', 140]]);
  x.s.unmount();
});

test('rate-setup：入口が出せる状態で開き、開いている間に失効したら、欄が出て手で保存できる', async () => {
  const x = await open('rate-setup', { ...LAPSED, plan: 'pro' });
  equal(x.s.ui().inputs.length, 0);
  Object.assign(x.env.modules['@/hooks/use-fx-actions'].useFxActions(), { canShowFxUi: () => false });
  x.s.render();
  await x.s.settle();
  equal(x.s.ui().inputs.length, 1);
  await x.s.type(0, '152.5');
  await pressSave('rate-setup', x.s, x.env);
  await manualRow(x, 152.5);
  x.s.unmount();
});

// 試験の印の読み手はシナリオの値を返す（store は押しを記録するだけ）：押した後の store の状態を `env.scn.staleConfirmed` で表す
for (const [label, scn] of [...CLOSED, ...OPEN]) {
  test(`A-4 ${label} × rate-setup：「古いことを承知で使う」を押して印が付くと、出所の行からそのボタンが消える`, async () => {
    const x = await open('rate-setup', scn, { value: autoValue(daysAgo(10)) });
    const shown = () => x.s.ui().pressables.some((p) => p.label.includes(L(x.env, 'fx.staleNotice.use')));
    ok(shown());
    await x.s.press(L(x.env, 'fx.staleNotice.use'));
    equal(x.env.log.confirmStale.length, 1);
    x.env.scn.staleConfirmed = true;
    x.s.render();
    await x.s.settle();
    ok(!shown());
    x.s.unmount();
  });
}
