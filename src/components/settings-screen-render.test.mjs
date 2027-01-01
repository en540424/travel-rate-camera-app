/**
 * UX-02 U7a：下タブの外へ移した設定の画面（`src/app/settings.tsx`）と、右上の歯車（`SettingsGearButton`）。本物のソースを、偽の部品・偽の依存で動かす。
 * 旅行の物（カード・旅行管理・レート設定・為替の行・切り替えのシート）は旅行タブへ移った。設定に残る読み取り（`useTrips()` 1 回・基準通貨の初期値・件数）は同じ。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';

/** 表紙の無い旅行（カードが読む物だけ。表紙のある形は trip-cover の試験） */
const NO_COVER = { useTripCover: () => ({ cover: null, onError: () => {} }), CoverPhoto: () => null, CoverShade: () => null };

globalThis.__DEV__ = false;

register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const { tripRow } = await import('../../tools/test-helpers/screen-env-w10b.mjs');
const { component, loadModuleText, readSrc, textOf } = await import('../../tools/test-helpers/screen-harness-w10b.mjs');
const { makeSettingsEnv, loadSettingsTab } = await import('../../tools/test-helpers/settings-tab-env-w10c.mjs');
const { DICTIONARIES } = await import('../i18n/dict/index.ts');
const { settingIconColor } = await import('../theme/tokens.ts');
const { openExpoSqliteCompat } = await import('../../tools/store-assets/engine/fixtures/expo-sqlite-node.mjs');
const { migrateDatabase } = await import('../db/schema.ts');
const T = await import('../db/queries/trips.ts');
const { loadUseHistory } = await import('../../tools/test-helpers/hook-slice-w07.mjs');

const ja = (key) => DICTIONARIES.ja[key];

function find(node, name, out = []) {
  if (node === null || typeof node !== 'object') return out;
  if (Array.isArray(node)) { node.forEach((n) => find(n, name, out)); return out; }
  if ((typeof node.type === 'string' ? node.type : node.type?.displayName) === name) out.push(node);
  return find(node.children, name, out);
}

async function open(scn = {}, { text = readSrc('app/settings.tsx'), flags = null, useHistory = null, aiConsents = null } = {}) {
  const { env, extra, counts } = await makeSettingsEnv(scn);
  extra['@/components/domain/TripCover'] = NO_COVER;
  extra['react-native'] = { ...extra['react-native'], useWindowDimensions: () => ({ width: 390, height: 844, fontScale: 1 }) };
  extra['expo-router'] = { ...env.modules['expo-router'], Stack: { Screen: component('Stack.Screen') } };
  if (aiConsents !== null) extra['@/components/domain/AiConsentsRow'] = { AiConsentsRow: component('AiConsentsRow'), useAiConsentsRowVisible: () => aiConsents };
  if (flags) extra['@/config/feature-flags'] = { ...env.modules['@/config/feature-flags'], ...flags };
  const loaded = [];
  extra['@/lib/home-currency-default-load'] = {
    loadDefaultHome: async (hasAnyTripData) => { loaded.push(hasAnyTripData); return { home: hasAnyTripData ? 'JPY' : 'KRW' }; },
  };
  // 画面の 1 回の描画は `useHistory()` を 1 回呼ぶので、描画の数の目印にする
  const history = useHistory ?? extra['@/hooks/use-history'].useHistory;
  let renders = 0;
  extra['@/hooks/use-history'] = { useHistory: () => { renders += 1; return history(); } };
  const tripsApi = extra['@/hooks/use-trips'].useTrips;
  let listReads = 0;
  extra['@/hooks/use-trips'] = { useTrips: () => ({ ...tripsApi(), loadTrips: async () => { listReads += 1; return []; } }) };
  const s = await loadSettingsTab(text, env, extra);
  s.render();
  await s.settle();
  return {
    s, env, loaded, counts,
    renders: () => renders,
    listReads: () => listReads,
    rows: () => find(s.tree, 'SettingRow').map((n) => n.props),
  };
}

test('U7a：設定は下タブの外の 1 枚だけ（`(tabs)/settings.tsx` は残らない）', () => {
  ok(existsSync(new URL('../app/settings.tsx', import.meta.url)));
  ok(!existsSync(new URL('../app/(tabs)/settings.tsx', import.meta.url)));
});

test('U7a：旅行のカード・旅行管理・レート設定・為替の行・切り替えのシートは無い。残る行が在る', async () => {
  for (const plan of ['free', 'pro', 'pro_plus']) for (const trip of [tripRow(), null]) for (const sourceReady of [false, true]) for (const consent of ['absent', 'present']) {
    for (const proPlusAccess of ['hidden', 'shown']) {
      const label = `${plan}/trip=${trip !== null}/src=${sourceReady}/${consent}/${proPlusAccess}`;
      const app = await open({ plan, trip, sourceReady, web: false, consent, proPlusAccess });
      const rows = app.rows().map((p) => p.label);
      for (const key of ['settings.row.tripList', 'settings.row.rateSetup', 'fx.settings.title', 'nav.tripRecords', 'nav.tripCreate']) ok(!rows.includes(ja(key)), `${label}: ${key}`);
      for (const key of ['homeCurrency.label', 'settings.row.currencySelect', 'settings.row.dataManagement', 'settings.row.help', 'settings.row.about']) ok(rows.includes(ja(key)), `${label}: ${key}`);
      // Pro+ の節と入口の行は無い。残るのはデータの削除の行だけ（UX-02 U9b）
      for (const key of ['proplus.feature.map.title', 'proplus.feature.schedule.title', 'proplus.compare.aiTranslate']) ok(!rows.includes(ja(key)), `${label}: ${key}`);
      equal(rows.includes(ja('proplus.dataDelete.row')), proPlusAccess === 'shown', label);
      const texts = find(app.s.tree, 'ThemedText').map(textOf);
      ok(!texts.includes(ja('settings.currentTrip.label')), label);
      ok(!texts.includes(ja('settings.title')), `${label}: 題は上の帯が出す`);
      ok(texts.includes(ja('settings.currency.caption')), label);
      deepEqual(find(app.s.tree, 'SettingSection').map((n) => n.props.title), [
        ja('trip.form.currency.label'), ja('settings.section.data'), ja('settings.section.support'), ja('settings.section.appInfo'),
      ], label);
      equal(find(app.s.tree, 'ActiveTripSwitchSheet').length + find(app.s.tree, 'TripLimitSheet').length, 0, label);
      equal(find(app.s.tree, 'SafeAreaView').length, 0, `${label}: 上の帯の下にもう一度余白を足さない`);
      // 為替の行が旅行タブへ移ったので、どの組でも読まない・書かない
      const l = app.env.log;
      equal(l.kvReads + l.kvWrites + l.consentWrites.length + l.periodicWrites.length + l.refresh.length, 0, label);
      app.s.unmount();
    }
  }
});

test('U7a：`useTrips()` は 1 回の描画で 1 回。旅行の一覧は読まない。基準通貨の初期値と保存件数は今と同じ', async () => {
  for (const trip of [tripRow(), null]) {
    const app = await open({ plan: 'free', trip });
    equal(app.counts.useTrips, app.renders());
    ok(app.renders() >= 1);
    equal(app.listReads(), 0);
    deepEqual(app.loaded, [trip !== null], '`hasAnyTripData` を渡して 1 回');
    const row = (key) => app.rows().find((p) => p.label === ja(key));
    equal(row('homeCurrency.label').value, trip ? 'JPY' : 'KRW');
    equal(row('settings.row.dataManagement').value, DICTIONARIES.ja['settings.row.savedCount'].other.replace('{count}', '3'));
    // 開くたびに作り直されるので、開き直すと読み直す（戻って来た時は基準通貨だけ）
    await app.s.refocus();
    deepEqual(app.loaded, [trip !== null, trip !== null]);
    app.s.unmount();
  }
});

test('U7a：上の帯は root の `_layout` が決める（画面は触らない。戻るの出し分けは `records-tab-nested.test.mjs`）', async () => {
  const app = await open({ plan: 'free' });
  equal(find(app.s.tree, 'Stack.Screen').length, 0);
  ok(!/canGoBack|headerLeft/.test(readSrc('app/settings.tsx')));
  app.s.unmount();
});

test('U7b：現在のプランのカードは、`SHOW_PRO` の時だけ、一覧の一番上に 1 つ', async () => {
  for (const SHOW_PRO of [true, false]) for (const plan of ['free', 'pro', 'pro_plus']) {
    const app = await open({ plan }, { flags: { SHOW_PRO } });
    const [scroll] = find(app.s.tree, 'ScrollView');
    const cards = find(app.s.tree, 'CurrentPlanCard');
    equal(cards.length, SHOW_PRO ? 1 : 0, `${plan}/${SHOW_PRO}`);
    if (SHOW_PRO) equal(scroll.children.flat(Infinity).filter(Boolean)[0], cards[0], '一番上');
    app.s.unmount();
  }
});

test('U7a：保存件数は、本物の `useHistory` が読めるまで値を出さない（開くたびの「0 件」を見せない）。読めた 0 件は「0 件」', async () => {
  const count = (n) => DICTIONARIES.ja['settings.row.savedCount'].other.replace('{count}', String(n));
  for (const rows of [0, 3, 'fail']) {
    const db = openExpoSqliteCompat(':memory:');
    await migrateDatabase(db);
    const id = await T.insertTrip(db, { name: 't', budget_jpy: 0, base_currency: 'USD', target_currency: 'JPY', manual_rate: 150 });
    for (let i = 0; i < (rows === 'fail' ? 1 : rows); i++) await db.runAsync("INSERT INTO conversion_history (currency, foreign_amount, jpy_amount, rate_used, trip_id) VALUES ('USD', 1, 150, 150, ?)", id);
    const hook = await loadUseHistory({ db, activeTrip: await T.getTripById(db, id) });
    const app = await open({ plan: 'free' }, { useHistory: () => hook.render() });
    const value = () => app.rows().find((p) => p.label === ja('settings.row.dataManagement')).value;
    equal(value(), undefined, `${rows}: 読む前`);
    if (rows === 'fail') db.getAllAsync = db.getFirstAsync = async () => { throw new Error('read failed'); };
    await hook.render().reload().catch(() => {});
    app.s.render();
    await app.s.settle();
    equal(value(), rows === 'fail' ? undefined : count(rows), `${rows}: 読んだ後`);
    app.s.unmount();
  }
});

test('U7a：`SHOW_PRO` が偽の時、購入の 5 つの画面の行き先は設定（`/settings`）', () => {
  for (const name of ['pro', 'pro-features', 'purchase-confirm', 'purchase-complete', 'purchase-restore']) {
    const text = readSrc(`app/${name}.tsx`).replace(/\r\n/g, '\n');
    equal(text.match(/<Redirect /g)?.length, 1, name);
    ok(/if \(!SHOW_PRO\) \{\s*return <Redirect href="\/settings" \/>;\s*\}/.test(text), name);
  }
});

test('U7a：旅行が無い時の案内の 4 か所は、その案内のボタンで旅行タブ（`/trip`）へ', () => {
  const PUSH = String.raw`router\.push\('\/trip'\)`;
  const cases = [
    ['app/(tabs)/(records)/history/index.tsx', String.raw`title: t\('history\.noTrip\.action'\), onPress: \(\) => ${PUSH} \}`],
    ['app/(tabs)/converter.tsx', String.raw`title: t\('converter\.empty\.action'\), onPress: \(\) => ${PUSH} \}`],
    ['app/(tabs)/index.tsx', String.raw`onPress=\{\(\) => ${PUSH}\}(?:(?!onPress)[\s\S])*?accessibilityLabel=\{t\('home\.noTrip\.action'\)\}`],
    ['app/(tabs)/index.web.tsx', String.raw`onPress=\{\(\) => ${PUSH}\}(?:(?!onPress)[\s\S])*?t\('home\.web\.noTrip\.link'\)`],
  ];
  for (const [file, pattern] of cases) ok(new RegExp(pattern).test(readSrc(file)), file);
});

test('U7a：歯車は読み上げが「設定」・44pt・押すと `navigate(/settings)`（`push` は 2 枚になる）', async () => {
  const calls = [];
  const React = { createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }) };
  const { SettingsGearButton } = loadModuleText(readSrc('components/domain/SettingsGearButton.tsx'), 'SettingsGearButton.tsx', {
    'expo-router': { router: { navigate: (x) => calls.push(['navigate', x]), push: (x) => calls.push(['push', x]) } },
    'expo-symbols': { SymbolView: component('SymbolView') },
    'react-native': { StyleSheet: { create: (s) => s }, TouchableOpacity: component('TouchableOpacity') },
    '@/i18n': { useT: () => (key) => DICTIONARIES.ja[key] },
    '@/theme/tokens': { color: { text: 'text' } },
    react: React,
  }, React);
  const button = SettingsGearButton();
  equal(button.props.accessibilityLabel, ja('settings.title'));
  equal(button.props.accessibilityRole, 'button');
  deepEqual([button.props.style.width, button.props.style.height], [44, 44]);
  deepEqual(find(button, 'SymbolView')[0].props.name, { ios: 'gearshape', android: 'settings', web: 'settings' });
  button.props.onPress();
  deepEqual(calls, [['navigate', '/settings']]);
});

test('U7a：歯車は履歴・カレンダー・分析（`RecordsHeader`）と旅行タブだけ。カメラ・翻訳・換算には置かない', () => {
  for (const file of ['components/domain/RecordsHeader.tsx', 'app/(tabs)/trip.tsx']) ok(readSrc(file).includes('<SettingsGearButton />'), file);
  for (const file of ['app/(tabs)/index.tsx', 'app/(tabs)/index.web.tsx', 'app/(tabs)/translation.tsx', 'app/(tabs)/converter.tsx']) ok(!readSrc(file).includes('SettingsGearButton'), file);
  for (const face of ['history/index', 'calendar/index', 'analytics']) ok(readSrc(`app/(tabs)/(records)/${face}.tsx`).includes('<RecordsHeader '), face);
});

const nameOf = (n) => (typeof n.type === 'string' ? n.type : n.type?.displayName);
const kids = (n) => n.children.flat(Infinity).filter(Boolean);
/** 一覧（`ScrollView`）の直接の子を上から。節は見出し、通貨のまとまりは見出し・行・注記、ほかは部品の名前 */
const blocks = (tree) => kids(find(tree, 'ScrollView')[0]).map((n) => {
  if (nameOf(n) === 'SettingSection') return n.props.title;
  if (nameOf(n) !== 'View') return nameOf(n);
  return kids(n).map((c) => (nameOf(c) === 'SettingSection' ? [c.props.title, ...kids(c).map((r) => r.props.label)] : textOf(c)));
});

test('U7b：節の順はプラン → 通貨 → データ → サポート → 表示言語 → アプリ情報 → 開発用（Pro+ の節は無い＝UX-02 U9b）。空の節は無い', async () => {
  const currency = [[ja('trip.form.currency.label'), ja('homeCurrency.label'), ja('settings.row.currencySelect')], ja('settings.currency.caption')];
  for (const dev of [false, true]) for (const plan of ['free', 'pro', 'pro_plus']) for (const trip of [tripRow(), null]) for (const proPlusAccess of ['hidden', 'shown']) for (const aiConsents of [false, true]) {
    const label = `dev=${dev}/${plan}/trip=${trip !== null}/${proPlusAccess}/ai=${aiConsents}`;
    globalThis.__DEV__ = dev;
    try {
      const app = await open({ plan, trip, proPlusAccess }, { flags: { SHOW_PRO: true }, aiConsents });
      deepEqual(blocks(app.s.tree), [
        'CurrentPlanCard',
        currency,
        ja('settings.section.data'),
        ja('settings.section.support'),
        'LanguagePreviewSection',
        ja('settings.section.appInfo'),
        ...(dev ? ['開発用'] : []),
        'DevPlanSection',
      ], label);
      const sections = find(app.s.tree, 'SettingSection');
      for (const section of sections) ok(kids(section).length > 0, `${label}: 空の節 ${section.props.title}`);
      // 条件つきの行は、出さない時は子にしない（区切り線が余らない）
      const data = sections.find((n) => n.props.title === ja('settings.section.data'));
      // Pro+ のデータの削除の行は「データ」の節の最後（UX-02 U9b）
      const remove = proPlusAccess === 'shown';
      deepEqual(kids(data).map(nameOf), ['SettingRow', ...(aiConsents ? ['AiConsentsRow'] : []), ...(remove ? ['SettingRow'] : [])], label);
      if (remove) equal(kids(data).at(-1).props.label, ja('proplus.dataDelete.row'), label);
      app.s.unmount();
    } finally {
      globalThis.__DEV__ = false;
    }
  }
});

test('「Pro+のデータを削除」の行は、公開の門が開で、消す物が在る（`visible`）時だけ', async () => {
  for (const proPlusAccess of ['hidden', 'shown']) for (const proPlusDeleteVisible of [false, true]) {
    const app = await open({ plan: 'pro_plus', trip: tripRow(), proPlusAccess, proPlusDeleteVisible });
    const shown = app.rows().some((p) => p.label === ja('proplus.dataDelete.row'));
    equal(shown, proPlusAccess === 'shown' && proPlusDeleteVisible, `${proPlusAccess}/visible=${proPlusDeleteVisible}`);
    app.s.unmount();
  }
});

/** 旅行の行がまだ設定に在った版（U7a の直前）。移した 3 行のほかは、行の並び・値・押した先が同じ */
const BEFORE = execFileSync('git', ['show', '3179094a:src/app/(tabs)/settings.tsx'], { encoding: 'utf8', maxBuffer: 1 << 24 }).replace(/\r\n/g, '\n');
const MOVED_ROWS = ['settings.row.tripList', 'settings.row.rateSetup', 'fx.settings.title'].map(ja);
/** UX-02 U9b で設定から消した Pro+ の節の行（消したキーは、直す前の版ではキーの名前のまま出る） */
const PRO_PLUS_ROWS = ['proplus.feature.map.title', 'proplus.feature.schedule.title', 'proplus.feature.aiText.title', 'proplus.compare.aiTranslate', 'proplusHome.compare', 'settings.row.proPlus', 'settings.row.proPlusQa'].map((key) => ja(key) ?? key);

test('U7a：設定に残る行の並び・値・押した先は、移す前と同じ（U9b で消した Pro+ の節の行を除く）', async () => {
  for (const plan of ['free', 'pro', 'pro_plus']) for (const trip of [tripRow(), null]) for (const proPlusAccess of ['hidden', 'shown']) {
    const scn = { plan, trip, proPlusAccess, sourceReady: true, web: false, consent: 'present' };
    const label = `${plan}/trip=${trip !== null}/${proPlusAccess}`;
    const seen = async (text) => {
      const app = await open({ ...scn }, { text });
      const all = app.rows();
      const rows = all.filter((p) => !MOVED_ROWS.includes(p.label) && !PRO_PLUS_ROWS.includes(p.label));
      const proPlusRows = all.filter((p) => PRO_PLUS_ROWS.includes(p.label)).length;
      const view = rows.map((p) => ({ label: p.label, value: p.value ?? null, wrap: p.wrapLabel === true }));
      for (const row of rows) row.onPress();
      await app.s.settle();
      const pushed = app.env.log.router.filter((r) => r[0] === 'push').map((r) => r[1]);
      app.s.unmount();
      return { view, pushed, proPlusRows };
    };
    const [before, after] = [await seen(BEFORE), await seen(readSrc('app/settings.tsx'))];
    deepEqual([after.view, after.pushed], [before.view, before.pushed], label);
    // 直す前の版は、Pro+ の入口が見える時だけ Pro+ の行を持つ。今の版はどちらでも持たない
    equal(before.proPlusRows > 0, proPlusAccess === 'shown', label);
    equal(after.proPlusRows, 0, label);
    ok(after.view.length >= 5 && after.pushed.length >= 4, `空どうしを比べていない：${label}`);
  }
});

test('設定の行の全部に頭の四角：記号と色。行の在る節は区切り線を文字の頭にそろえる', async () => {
  globalThis.__DEV__ = true;
  try {
    const app = await open({ plan: 'pro_plus', trip: tripRow(), proPlusAccess: 'shown' });
    const icon = (ios, other, background) => ({ name: { ios, android: other, web: other }, background });
    deepEqual(app.rows().map((p) => [p.label, p.icon]), [
      [ja('homeCurrency.label'), icon('banknote', 'payments', settingIconColor.currency)],
      [ja('settings.row.currencySelect'), icon('dollarsign.circle', 'attach_money', settingIconColor.currency)],
      [ja('settings.row.dataManagement'), icon('externaldrive', 'storage', settingIconColor.data)],
      [ja('proplus.dataDelete.row'), icon('trash', 'delete', settingIconColor.plan)],
      [ja('settings.row.help'), icon('questionmark.circle', 'help', settingIconColor.help)],
      [ja('settings.row.about'), icon('info.circle', 'info', settingIconColor.about)],
      ['翻訳PoC（開発用）', icon('hammer', 'build', settingIconColor.about)],
    ]);
    for (const section of find(app.s.tree, 'SettingSection')) equal(section.props.iconRows, true, section.props.title);
    app.s.unmount();
  } finally {
    globalThis.__DEV__ = false;
  }
});
