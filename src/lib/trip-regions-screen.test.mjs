/**
 * 旅行の作成・編集の「行く国・地域」（PP-01・H-PP02）。本物の `trip-edit.tsx`・`trip-create.tsx`・`TripRegionsField.tsx` を動かす。
 * 守ること：Pro+ の公開の門が閉じている間は出さない・書かない／旅行の保存の後にだけ書く／触っていなければ書かない／
 * 保存に失敗しても旅行の保存は止めない／通貨からは候補を出すだけで勝手に入れない／新しい旅行は空でも書く（id の使い回し）。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

import { collect, component, createElement, loadModuleText, makeRuntime, readSrc, textOf } from '../../tools/test-helpers/screen-harness-w10b.mjs';
import { loadScreen, makeEnv, tripRow } from '../../tools/test-helpers/screen-env-w10b.mjs';

register('./proplus/ts-resolve-hook.mjs', import.meta.url);
const R = await import('./trip-regions-core.ts');
const { DICTIONARIES } = await import('../i18n/dict/index.ts');
const { createTranslator } = await import('../i18n/i18n-core.ts');
const t = createTranslator(DICTIONARIES, 'ja');

const find = (node, name) => {
  if (node == null || typeof node !== 'object') return null;
  if (Array.isArray(node)) return node.reduce((found, n) => found ?? find(n, name), null);
  if (node.type?.displayName === name) return node;
  return find(node.children, name);
};
const field = (screen) => find(screen.tree, 'TripRegionsField');

async function edit(scn = {}) {
  const env = await makeEnv({ screen: 'trip-edit', trip: tripRow(), ...scn });
  const screen = await loadScreen(readSrc('app/trip-edit.tsx'), env, 'trip-edit.tsx');
  screen.render();
  await screen.settle();
  return { env, screen };
}

test('編集：公開の門が閉じている間は欄が無く、何も書かない', async () => {
  const { env, screen } = await edit();
  equal(field(screen), null);
  await screen.press(t('tripEdit.button.save'));
  equal(env.log.editTrip.length, 1);
  equal(env.log.regionSaves, undefined);
});

test('編集：保存済みを出し、触らなければ書かない', async () => {
  const { env, screen } = await edit({ regionsActive: true, regionsStored: ['FR'] });
  deepEqual(field(screen).props.codes, ['FR']);
  await screen.press(t('tripEdit.button.save'));
  equal(env.log.regionSaves, undefined);
  ok(env.log.router.includes('back'));
});

test('編集：選び直したら、旅行の保存の後に書く', async () => {
  const { env, screen } = await edit({ regionsActive: true, regionsStored: ['FR'] });
  field(screen).props.onChange(['IT']);
  await screen.settle();
  deepEqual(field(screen).props.codes, ['IT']);
  await screen.press(t('tripEdit.button.save'));
  deepEqual(env.log.regionSaves, [{ id: 1, codes: ['IT'] }]);
});

test('編集：旅行が保存できなければ、国・地域も書かない', async () => {
  const { env, screen } = await edit({ regionsActive: true, trips: { editOutcome: { ok: false, reason: 'not_found' } } });
  field(screen).props.onChange(['IT']);
  await screen.settle();
  await screen.press(t('tripEdit.button.save'));
  equal(env.log.editTrip.length, 1);
  ok(!env.log.router.includes('back'));
  equal(env.log.regionSaves, undefined);
});

test('編集：国・地域の保存に失敗しても、旅行は保存して戻り、短く知らせる', async () => {
  const { env, screen } = await edit({ regionsActive: true, regionSaveOk: false });
  field(screen).props.onChange(['IT']);
  await screen.settle();
  await screen.press(t('tripEdit.button.save'));
  ok(env.log.router.includes('back'));
  deepEqual(env.log.alerts.map((a) => a.title), [t('tripRegions.saveFailed')]);
});

async function create({ active = true, saveOk = true, trip = { id: 9 } } = {}) {
  const env = await makeEnv({ screen: 'trip-edit', trip: tripRow(), regionsActive: active, regionSaveOk: saveOk });
  const { React } = env;
  React.useReducer = (reducer, init) => {
    const [value, set] = React.useState(init);
    return [value, (action) => set(reducer(value, action))];
  };
  const screen = await loadScreen(readSrc('app/trip-create.tsx'), env, 'trip-create.tsx', {
    extraModules: {
      '@/hooks/use-trips': { useTrips: () => ({ activeTrip: null, hasAnyTripData: true, createTrip: async () => { return trip; }, endCurrentAndCreateTrip: async () => trip, editTrip: async () => ({ ok: true }) }) },
      '@/stores/settings-store': { useSettingsStore: (select) => select({ selectedCurrency: 'EUR' }) },
      '@/lib/home-currency-default': { saveHomeCurrency: async () => true },
      '@/lib/home-currency-default-core': {
        INITIAL_HOME_LOAD_STATE: { loaded: true, home: 'JPY', chosen: null, source: 'legacy' }, reduceHomeLoad: (s) => s,
        shouldPersistHome: () => false, shouldShowHomeChooser: () => false, watchDefaultHomeLoad: () => () => {},
      },
      '@/lib/home-currency-default-load': { loadDefaultHome: async () => null },
      '@/utils/trip-create-core': { canCreateTrip: () => true, isDomesticNewTrip: () => false },
      'react-native': { ...env.modules['react-native'], KeyboardAvoidingView: component('KeyboardAvoidingView') },
    },
  });
  screen.render();
  await screen.settle();
  const inputs = () => collect(screen.tree).inputs;
  const fill = async () => {
    inputs()[0].onChangeText('旅');
    await screen.settle();
    inputs()[1].onChangeText('170');
    await screen.settle();
  };
  return { env, screen, fill };
}

test('作成：門が閉じていれば欄が無く、書かない', async () => {
  const { env, screen, fill } = await create({ active: false });
  equal(field(screen), null);
  await fill();
  await screen.press(t('tripCreate.button.create'));
  equal(env.log.regionSaves, undefined);
});

test('作成：通貨がユーロでも勝手に入れない。作った旅行の id に、空でも書く（使い回した id の前の国を残さない）', async () => {
  const { env, screen, fill } = await create();
  deepEqual(field(screen).props.codes, []);
  equal(field(screen).props.currency, 'EUR');
  await fill();
  await screen.press(t('tripCreate.button.create'));
  deepEqual(env.log.regionSaves, [{ id: 9, codes: [] }]);
});

test('作成：保存の失敗は、選んでいた時だけ知らせ、旅行の作成は止めない', async () => {
  for (const [codes, expected] of [[['FR'], [t('tripRegions.saveFailed')]], [[], []]]) {
    const { env, screen, fill } = await create({ saveOk: false });
    field(screen).props.onChange(codes);
    await screen.settle();
    await fill();
    await screen.press(t('tripCreate.button.create'));
    deepEqual(env.log.alerts.map((a) => a.title), expected);
    ok(env.log.router.some((x) => Array.isArray(x) && x[1] === '/trip-created'));
  }
});

// ─── 欄と選ぶ画面 ──────────────────────────────────────────────────────────

function mountField(props) {
  const rt = makeRuntime();
  // FlatList は、頭の部分と各行をその場で木にする
  const FlatList = component('FlatList');
  const React = {
    ...rt.R,
    createElement: (type, p, ...children) => (type === FlatList
      ? createElement(FlatList, p, p.ListHeaderComponent, ...(p.data.length > 0 ? p.data.map((item, index) => p.renderItem({ item, index })) : [p.ListEmptyComponent]))
      : createElement(type, p, ...children)),
  };
  const comps = (...names) => Object.fromEntries(names.map((n) => [n, component(n)]));
  const mod = loadModuleText(readSrc('components/domain/TripRegionsField.tsx'), 'TripRegionsField.tsx', {
    react: React,
    'react-native': { FlatList, ...comps('Modal', 'Pressable', 'TextInput', 'View'), StyleSheet: { create: (s) => s, hairlineWidth: 1 } },
    '@/components/themed-text': comps('ThemedText'), '@/components/ui/LineIcon': { LineIcon: () => null },
    '@/i18n': { useT: () => props.shown ?? t, getSourceT: () => t, useAppLanguage: () => 'ja' },
    '@/lib/trip-regions-core': R,
    '@/theme/tokens': { color: {}, radius: {} },
  }, React);
  const changes = [];
  let current = { codes: [], currency: 'EUR', loaded: true, onChange: (c) => changes.push(c), ...props };
  rt.setComponent(() => mod.TripRegionsField(current));
  rt.render();
  const ui = () => collect(rt.out);
  const press = (label) => {
    const found = ui().pressables.find((p) => p.label === label || p.props.accessibilityLabel === label);
    ok(found, `押せる物が無い：${label}`);
    if (!found.props.disabled) found.props.onPress();
    if (rt.dirty) rt.render();
  };
  return { rt, ui, press, changes, set: (next) => { current = { ...current, ...next }; rt.render(); } };
}

test('欄：選ぶ画面は、通貨からの候補を上に出すだけ。押すと足し、もう一度で外す', () => {
  const s = mountField({ currency: 'KRW' });
  s.press(t('tripRegions.choose'));
  equal(find(s.rt.out, 'Modal').props.visible, true);
  const texts = s.ui().texts;
  ok(texts.indexOf(t('tripRegions.suggested')) < texts.indexOf(t('tripRegions.all')));
  deepEqual(s.changes, [], '開いただけでは入れない');
  s.press(t('region.name.KR'));
  deepEqual(s.changes, [['KR']]);
  s.set({ codes: ['KR'] });
  s.press(t('tripRegions.remove', { name: t('region.name.KR') }));
  deepEqual(s.changes.at(-1), []);
});

test('欄：上限に届いたら足せない（外すのはできる）。読み込めていない間は選べない', () => {
  const codes = R.REGION_CODES.slice(0, R.MAX_TRIP_REGIONS);
  const s = mountField({ codes });
  s.press(t('tripRegions.choose'));
  const other = s.ui().pressables.find((p) => p.label === t(R.regionNameKey(R.REGION_CODES[R.MAX_TRIP_REGIONS])));
  equal(other.props.disabled, true);
  ok(s.ui().texts.includes(t('tripRegions.limit', { max: R.MAX_TRIP_REGIONS })));
  const loading = mountField({ loaded: false, failed: true });
  ok(!loading.ui().pressables.some((p) => textOf(p) === t('tripRegions.choose') || p.label === t('tripRegions.choose')));
  ok(loading.ui().texts.includes(t('tripRegions.loadFailed')));
});

test('欄：検索は名前とコードで当たり、当たらなければ短く言う', () => {
  const s = mountField({});
  s.press(t('tripRegions.choose'));
  s.ui().inputs[0].onChangeText('フラン');
  s.rt.render();
  ok(s.ui().pressables.some((p) => p.label === t('region.name.FR')));
  ok(!s.ui().pressables.some((p) => p.label === t('region.name.IT')));
  s.ui().inputs[0].onChangeText('zzz');
  s.rt.render();
  ok(s.ui().texts.includes(t('tripRegions.noResult')));
});

test('欄：全部の一覧と通貨の候補は、表示の言語の名前の順。約 250 行は FlatList で描く', () => {
  const s = mountField({ currency: 'EUR' });
  s.press(t('tripRegions.choose'));
  const list = find(s.rt.out, 'FlatList').props;
  const names = list.data.map((code) => t(R.regionNameKey(code)));
  equal(names.length, R.REGION_CODES.length);
  deepEqual(names, [...names].sort((a, b) => a.localeCompare(b, 'ja')));
  ok(list.initialNumToRender < 50);
  const shown = s.ui().pressables.map((p) => p.label);
  const near = R.suggestedRegions('EUR').map((code) => t(R.regionNameKey(code))).sort((a, b) => a.localeCompare(b, 'ja'));
  const at = shown.indexOf(near[0]);
  deepEqual(shown.slice(at, at + near.length), near);
});

test('欄：印の付け外しがすぐ出る・キーボードの分の余白', () => {
  const codes = ['FR'];
  const s = mountField({ codes });
  s.press(t('tripRegions.choose'));
  const list = find(s.rt.out, 'FlatList').props;
  equal(list.extraData, codes);
  equal(list.automaticallyAdjustKeyboardInsets, true);
});

test('欄：表示が別の言語でも、日本語の名前で当たる', () => {
  const en = createTranslator(DICTIONARIES, 'en');
  const s = mountField({ shown: en });
  s.press(en('tripRegions.choose'));
  s.ui().inputs[0].onChangeText('フランス');
  s.rt.render();
  ok(s.ui().pressables.some((p) => p.label === en('region.name.FR')));
});

test('編集：国・地域を読めない間は、選べない欄にする', async () => {
  const { screen } = await edit({ regionsActive: true, regionsFailed: true });
  const field = find(screen.render(), 'TripRegionsField').props;
  deepEqual([field.loaded, field.failed], [false, true]);
});

test('編集：保存済みも選んだ国も無い時は、保存できなくても知らせない。保存済みを外せなければ知らせる', async () => {
  for (const [stored, expected] of [[[], []], [['FR'], [t('tripRegions.saveFailed')]]]) {
    const { env, screen } = await edit({ regionsActive: true, regionsStored: stored, regionSaveOk: false });
    field(screen).props.onChange([]);
    await screen.settle();
    await screen.press(t('tripEdit.button.save'));
    deepEqual(env.log.alerts.map((a) => a.title), expected, String(stored));
  }
});

test('編集：保存済みを外した後に、読み直しも保存も失敗した時は知らせる（保存済みの国が在るかを読めていない）', async () => {
  const { env, screen } = await edit({ regionsActive: true, regionsStored: ['FR'], regionSaveOk: false });
  field(screen).props.onChange([]);
  await screen.settle();
  Object.assign(env.scn, { regionsStored: [], regionsFailed: true });
  screen.render();
  await screen.settle();
  equal(field(screen).props.failed, true, '読み直しの失敗が画面に届いている');
  await screen.press(t('tripEdit.button.save'));
  deepEqual(env.log.alerts.map((a) => a.title), [t('tripRegions.saveFailed')]);
});
