/**
 * 旅行の色（`design/app-colors-design-2026-12.md`）の画面の試験：本物の `trip-create.tsx`・`trip-edit.tsx`・`trip-list.tsx` を動かす。
 * 欄の中身（`TripColorField`）は部品の側。ここは画面が渡す値・保存へ渡す色・一覧の色を見る。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { register } from 'node:module';
import { test } from 'node:test';

import { autoTripRow, loadScreen, makeEnv, tripRow } from '../../tools/test-helpers/screen-env-w10b.mjs';
import { component, readSrc, real, textOf } from '../../tools/test-helpers/screen-harness-w10b.mjs';

register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const [TOKENS, COLORS, BUDGET, FIT, HOME_CORE, CREATE_CORE] = await Promise.all([
  real('theme/tokens.ts'),
  real('config/trip-colors.ts'),
  real('utils/budget-core.ts'),
  real('utils/text-fit.ts'),
  real('lib/home-currency-default-core.ts'),
  real('utils/trip-create-core.ts'),
]);
const { tripPalette } = TOKENS;
const PLANS = ['free', 'pro', 'pro_plus'];

const nodes = (node, name, out = []) => {
  if (Array.isArray(node)) node.forEach((n) => nodes(n, name, out));
  else if (node && typeof node === 'object') {
    if (node.type?.displayName === name) out.push(node);
    nodes(node.children, name, out);
  }
  return out;
};
const field = (screen) => nodes(screen.tree, 'TripColorField')[0];
const pick = async (screen, id) => {
  field(screen).props.onChange(id);
  await screen.settle();
};

/* ───────── 作る画面 ───────── */

async function create({ plan = 'free', trips = [], loaded = true, limit = false, auto = null, colorSaved = true } = {}) {
  const env = await makeEnv({ screen: 'trip-edit', trip: tripRow(), plan });
  env.React.useReducer = (reducer, init) => {
    const [value, set] = env.React.useState(init);
    return [value, (action) => set((v) => reducer(v, action))];
  };
  const list = { trips, loaded };
  const sent = [];
  const useTrips = {
    activeTrip: null,
    hasAnyTripData: async () => true,
    createTrip: async (...args) => { sent.push(['create', ...args]); return limit ? null : { id: 9, color: colorSaved ? args[6] : null }; },
    endCurrentAndCreateTrip: async (...args) => { sent.push(['end', ...args]); return { id: 10, color: colorSaved ? args[6] : null }; },
    editTrip: async () => ({ ok: true }),
  };
  const fxc = {
    autoRate: auto?.rate ?? null, take: () => (auto === null ? null : { kind: 'auto', value: auto }), isFetching: () => false,
    busy: false, say: null, sayToken: 0, picked: null, notice: null, fetchButton: null, consent: null, reloadStored: async () => {}, discardPending: () => {},
  };
  const screen = await loadScreen(readSrc('app/trip-create.tsx').replace('@/hooks/use-fx-create-screen', '@/hooks/fx-create-stub'), env, 'trip-create.tsx', {
    extraModules: {
      '@/hooks/use-trips': { useTrips: () => useTrips },
      '@/hooks/fx-create-stub': { useFxCreateScreen: () => fxc },
      '@/components/number-input-error': { NumberInputError: component('NumberInputError'), hasNumberInputError: () => false },
      '@/hooks/use-all-history': { useAllHistory: () => ({ tripMap: new Map(list.trips.map((x) => [x.id, x])), loaded: list.loaded }) },
      '@/stores/settings-store': { useSettingsStore: (select) => select({ selectedCurrency: 'EUR' }) },
      '@/lib/home-currency-default': { saveHomeCurrency: async () => true },
      '@/lib/home-currency-default-core': { ...HOME_CORE, watchDefaultHomeLoad: (_load, dispatch) => { dispatch({ type: 'loaded', result: { home: 'JPY', source: 'legacy' } }); return () => {}; }, reduceHomeLoad: () => ({ loaded: true, home: 'JPY', chosen: null, source: 'legacy' }) },
      '@/utils/trip-create-core': CREATE_CORE,
      'react-native': { ...env.modules['react-native'], KeyboardAvoidingView: component('KeyboardAvoidingView') },
    },
  });
  screen.render();
  await screen.settle();
  return {
    env, screen, sent,
    async arrive(next) { list.trips = next; list.loaded = true; env.rt.touch(); await screen.settle(); },
    async submit() {
      screen.ui().inputs[0].onChangeText('旅');
      await screen.settle();
      if (auto === null) { screen.ui().inputs[1].onChangeText('170'); await screen.settle(); }
      await screen.press(env.t('tripCreate.button.create'));
    },
  };
}

test('作成：欄はどのプランでも出る。初めの値はいちばん新しい旅行の次の色（旅行が無ければ最初の色）', async () => {
  for (const plan of PLANS) {
    equal(field((await create({ plan })).screen).props.value, 'sea', plan);
    const a = await create({ plan, trips: [tripRow({ id: 3, color: 'forest' }), tripRow({ id: 1, color: 'sand' })] });
    equal(field(a.screen).props.value, 'sakura', plan);
  }
});

test('作成：一覧が遅れて届いたら初めの値を追いかける。人が選んだ後は変えない', async () => {
  const a = await create({ loaded: false });
  await a.arrive([tripRow({ id: 1, color: 'sunset' })]);
  equal(field(a.screen).props.value, 'forest');
  const b = await create({ loaded: false });
  await pick(b.screen, 'night');
  await b.arrive([tripRow({ id: 1, color: 'sunset' })]);
  equal(field(b.screen).props.value, 'night');
});

test('作成：ふつうの作成と「今の旅行を終了して作成」の両方へ、手入力でも自動の値でも色を渡す', async () => {
  const value = { rate: 160, local: 'EUR', home: 'JPY' };
  for (const auto of [null, value]) {
    const a = await create({ trips: [tripRow({ id: 1, color: 'sea' })], limit: true, auto });
    await pick(a.screen, 'sand');
    await a.submit();
    nodes(a.screen.tree, 'TripLimitSheet')[0].props.onEndCurrent();
    await a.screen.settle();
    deepEqual(a.sent.map((x) => [x[0], x.length, x[6], x[7]]), [['create', 8, auto, 'sand'], ['end', 8, auto, 'sand']]);
  }
});

test('作成：触らなければ見えている色を渡す。一覧が届く前に作る時は渡さない（保存の側が選ぶ）', async () => {
  const a = await create({ trips: [tripRow({ id: 1, color: 'sea' })] });
  await a.submit();
  equal(a.sent[0][7], 'sunset');
  const b = await create({ loaded: false });
  await b.submit();
  equal(b.sent[0][7], null);
});

test('作成：選んだ色だけが書けなかった時は「旅行の色／保存できませんでした」を出して、作成は続ける。触っていなければ出さない', async () => {
  for (const [picked, colorSaved, alerts] of [['sand', false, 1], ['sand', true, 0], [null, false, 0]]) {
    const a = await create({ colorSaved });
    if (picked) await pick(a.screen, picked);
    await a.submit();
    deepEqual(alertsOf(a.env), alerts ? [colorFailed(a.env)] : []);
    ok(a.env.log.router.length > 0, '作成の後の画面へ進む');
  }
});

/* ───────── 編集の画面 ───────── */

async function edit(scn = {}) {
  const env = await makeEnv({ screen: 'trip-edit', trip: tripRow({ color: 'forest' }), ...scn });
  const screen = await loadScreen(readSrc('app/trip-edit.tsx'), env, 'trip-edit.tsx');
  screen.render();
  await screen.settle();
  return { env, screen, save: () => screen.press(env.t('tripEdit.button.save')) };
}
const colorFailed = (env) => [env.t('trip.color.label'), env.t('trip.alert.saveFailed.title')];
const alertsOf = (env) => env.log.alerts.map((a) => [a.title, a.message]);

test('編集：初めの値は保存済みの色（列の無い行は id の仮の色）。どのプランでも欄が出る', async () => {
  for (const plan of PLANS) equal(field((await edit({ plan })).screen).props.value, 'forest', plan);
  equal(field((await edit({ trip: tripRow({ id: 3 }) })).screen).props.value, COLORS.tripColorOf({ id: 3 }));
});

test('編集：色だけを変えて保存できる。選んだ瞬間には書かない', async () => {
  const { env, screen, save } = await edit();
  await pick(screen, 'night');
  equal(field(screen).props.value, 'night');
  deepEqual(env.log.setTripColor, []);
  await save();
  deepEqual(env.log.setTripColor, [{ id: 1, value: 'night' }]);
  deepEqual(env.log.router, ['back']);
  deepEqual(env.log.alerts, []);
});

test('編集：色を変えない（選び直して元に戻した時も）保存では setTripColor を呼ばない', async () => {
  const a = await edit();
  await a.save();
  deepEqual(a.env.log.setTripColor, []);
  const b = await edit();
  await pick(b.screen, 'night');
  await pick(b.screen, 'forest');
  await b.save();
  deepEqual(b.env.log.setTripColor, []);
});

test('編集：色を書くのは旅行の行の保存のすぐ後（レートの前）', async () => {
  const { env, screen, save } = await edit();
  let before = null;
  env.tripOps.setTripColor = async () => { before = [env.log.editTrip.length, env.log.saveRate.length]; return true; };
  await pick(screen, 'sand');
  await save();
  deepEqual(before, [1, 0]);
});

test('編集：旅行の行の保存が失敗した時（断られた・投げた）は色を書かない。レートだけの失敗では、行と一緒に色も保存済み', async () => {
  const refused = await edit({ trips: { editOutcome: { ok: false, reason: 'not_found' } } });
  const thrown = await edit();
  thrown.env.tripOps.editTrip = async () => { throw new Error('edit failed'); };
  const manual = await edit({ trip: autoTripRow({ color: 'forest' }), trips: { switchToManual: false } });
  manual.screen.ui().inputs[1].onChangeText('155');
  await manual.screen.settle();
  for (const a of [refused, thrown, manual]) {
    await pick(a.screen, 'sand');
    await a.save();
    deepEqual(a.env.log.setTripColor, a === manual ? [{ id: 1, value: 'sand' }] : []);
    ok(!a.env.log.router.includes('back'));
    equal(a.env.log.alerts.length, 1);
  }
  equal(manual.env.log.switchToManual.length, 1);
});

test('編集：色だけ書けない時（false・投げた）は「旅行の色／保存できませんでした」だけを出し、残りは保存して戻る', async () => {
  for (const trips of [{ setTripColor: false }, { colorThrows: true }]) {
    const { env, screen, save } = await edit({ trips, trip: tripRow({ color: 'forest', is_active: 0 }), activeTripRow: tripRow({ id: 99 }) });
    await pick(screen, 'sand');
    await screen.press(env.t('tripEdit.active.title'));
    await save();
    deepEqual(alertsOf(env), [colorFailed(env)]);
    equal(env.log.editTrip.length, 1);
    deepEqual(env.log.switchTrip, [1], '切り替えは飛ばさない');
    deepEqual(env.log.router, ['back']);
  }
});

test('編集：切り替えが無料版の上限で止まっても、色は保存済み', async () => {
  const { env, screen, save } = await edit({ trips: { switchBlocked: true }, trip: tripRow({ color: 'forest', is_active: 0 }), activeTripRow: tripRow({ id: 99 }) });
  await pick(screen, 'sand');
  await screen.press(env.t('tripEdit.active.title'));
  await save();
  deepEqual(env.log.setTripColor, [{ id: 1, value: 'sand' }]);
  deepEqual(env.log.router, []);
});

test('編集：色を書いた後の失敗で画面に残っても、元の色へ戻して保存できる', async () => {
  const { env, screen, save } = await edit({ trip: tripRow({ color: 'forest', is_active: 0 }), activeTripRow: tripRow({ id: 99 }) });
  const switchTrip = env.tripOps.switchTrip;
  env.tripOps.switchTrip = async () => { throw new Error('switch failed'); };
  await pick(screen, 'sand');
  await screen.press(env.t('tripEdit.active.title'));
  await save();
  deepEqual(env.log.router, []);
  await save();
  deepEqual(env.log.setTripColor.map((x) => x.value), ['sand'], '同じ色をもう一度は書かない');
  env.tripOps.switchTrip = switchTrip;
  await pick(screen, 'forest');
  await save();
  deepEqual(env.log.setTripColor.map((x) => x.value), ['sand', 'forest']);
  deepEqual(env.log.router, ['back']);
});

test('編集：色が書けないまま画面に残った時は、もう一度の保存で書き直す', async () => {
  const { env, screen, save } = await edit({ trip: tripRow({ color: 'forest', is_active: 0 }), activeTripRow: tripRow({ id: 99 }) });
  const { switchTrip } = env.tripOps;
  const tried = [];
  env.tripOps.setTripColor = async (_id, value) => { tried.push(value); return tried.length > 1; };
  // 画面は描いた時の関数を持つので、差し替えずに中で切り替える
  let broken = true;
  env.tripOps.switchTrip = async (id) => { if (broken) throw new Error('switch failed'); return switchTrip(id); };
  await pick(screen, 'sand');
  await screen.press(env.t('tripEdit.active.title'));
  await save();
  deepEqual(env.log.router, []);
  broken = false;
  await save();
  deepEqual(tried, ['sand', 'sand']);
  deepEqual(env.log.router, ['back']);
});

test('編集：色が空の行では、仮の色と同じ色を選んでも書く', async () => {
  const { env, screen, save } = await edit({ trip: tripRow({ id: 1, color: null }) });
  await pick(screen, COLORS.tripColorOf({ id: 1 }));
  await save();
  deepEqual(env.log.setTripColor, [{ id: 1, value: COLORS.tripColorOf({ id: 1 }) }]);
});

test('編集：閲覧のみの旅行には欄を出さない', async () => {
  equal(field((await edit({ isReadOnly: true })).screen), undefined);
});

/* ───────── 旅行の一覧 ───────── */

const BASE_REV = '19c22194';
const OLD_LIST = execFileSync('git', ['show', `${BASE_REV}:src/app/trip-list.tsx`], { encoding: 'utf8' }).replace(/\r\n/g, '\n');

async function list(color, text = readSrc('app/trip-list.tsx'), { otherColor = 'night', budget = 60000 } = {}) {
  const trips = [
    tripRow({ id: 1, name: '使用中の旅', color, budget_jpy: budget, started_at: '2026-12-01' }),
    tripRow({ id: 2, name: 'ほかの旅', color: otherColor, is_active: 0 }),
    tripRow({ id: 3, name: '終わった旅', color: 'sand', is_active: 0, archived_at: '2026-12-02 00:00:00' }),
  ];
  const env = await makeEnv({ screen: 'trip-edit', trip: trips[0] });
  const called = [];
  const screen = await loadScreen(text, env, 'trip-list.tsx', {
    extraModules: {
      'react-native': { ...env.modules['react-native'], useWindowDimensions: () => ({ width: 390, height: 844, fontScale: 1 }) },
      // 表紙の無い旅行だけを動かす（表紙のある形は `trip-cover-list-render.test.mjs`）
      'expo-symbols': { SymbolView: component('SymbolView') },
      '@/components/domain/TripCover': { useTripCover: () => ({ cover: null, onError() {} }), CoverPhoto: component('CoverPhoto'), CoverShade: component('CoverShade') },
      '@/utils/trip-period-core': await real('utils/trip-period-core.ts'),
      'expo-router': { ...env.modules['expo-router'], useNavigationContainerRef: () => ({}) },
      '@/components/navigation/open-history-list': { openHistoryList: () => called.push('history') },
      '@/hooks/use-all-history': { useAllHistory: () => ({ tripMap: new Map(trips.map((x) => [x.id, x])), totalsByTrip: new Map(), reload: async () => {} }) },
      '@/hooks/use-resolved-trip-rate': { useRateNow: () => new Date(0) },
      '@/hooks/use-active-trip-rate': { useStaleOk: () => () => false },
      '@/hooks/use-trips': {
        useTrips: () => ({
          activeTrip: trips[0],
          switchTrip: async (id) => { called.push(['switch', id]); return { blocked: false }; },
          endCurrentAndSwitchTrip: async () => {},
          isReadOnlyTrip: () => false,
        }),
      },
      '@/utils/budget-core': BUDGET,
      '@/utils/text-fit': FIT,
      '@/utils/trip-rate-text': { tripShortRateText: () => '1 USD = 150円' },
      '@/theme/tokens': TOKENS,
    },
  });
  screen.render();
  await screen.settle();
  return { env, screen, called };
}

const styleOf = (node) => {
  const s = node.props.style;
  const flat = (v) => (Array.isArray(v) ? Object.assign({}, ...v.map(flat)) : v || {});
  return flat(typeof s === 'function' ? s({ pressed: false }) : s);
};
/** 文字ごとの色と、すぐ下の地の色 */
function textsOn(node, bg, out = []) {
  if (Array.isArray(node)) node.forEach((n) => textsOn(n, bg, out));
  else if (node && typeof node === 'object') {
    const style = styleOf(node);
    const under = style.backgroundColor ?? bg;
    if (node.type?.displayName === 'ThemedText') out.push({ text: textOf(node), color: style.color, bg: under });
    else textsOn(node.children, under, out);
  }
  return out;
}
const luminance = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const activeCard = (screen) => {
  const views = nodes(screen.tree, 'View');
  return views.find((v) => textOf(v).includes('使用中の旅') && styleOf(v).padding === 16);
};

test('一覧：使用中のカードは 6 色の地。中の文字は全部 4.5:1 以上で、地の上の文字は純白・ボタンは地が透明で白い枠', async () => {
  for (const id of COLORS.TRIP_COLOR_IDS) {
    for (const budget of [60000, 0]) {
      const { screen } = await list(id, undefined, { budget });
      const card = activeCard(screen);
      const { base } = tripPalette[id];
      equal(styleOf(card).backgroundColor, base, id);
      const texts = textsOn(card, undefined);
      ok(texts.length >= 13, `${texts.length}`);
      for (const x of texts) {
        ok(contrast(x.color, x.bg) >= 4.5, `${id} ${x.text} ${x.color} on ${x.bg}`);
        if (x.bg === base) equal(x.color, '#FFFFFF', `${id} ${x.text}`);
      }
      const buttons = nodes(card, 'Pressable');
      equal(buttons.length, 2);
      for (const b of buttons) deepEqual([styleOf(b).backgroundColor, styleOf(b).borderColor], [undefined, TOKENS.onTripBase.outline]);
    }
  }
});

test('一覧：名前とレートが 1 行に入らない時は、どの行もレートを次の行へ送る', async () => {
  const { screen } = await list('sea');
  for (const name of ['使用中の旅', 'ほかの旅', '終わった旅']) {
    const row = nodes(screen.tree, 'View').find((v) => styleOf(v).justifyContent === 'space-between' && textOf(v).includes(name) && textOf(v).includes('1 USD = 150円'));
    equal(styleOf(row).flexWrap, 'wrap', name);
  }
});

test('一覧：ほかの旅行は白い地のまま、名前の前に 10pt の旅行の色の点', async () => {
  for (const id of COLORS.TRIP_COLOR_IDS) {
    const { screen } = await list('sea', undefined, { otherColor: id });
    const dots = nodes(screen.tree, 'View').filter((v) => styleOf(v).width === 10);
    deepEqual(dots.map((d) => [styleOf(d).backgroundColor, styleOf(d).height, styleOf(d).borderRadius]), [[tripPalette[id].base, 10, 5], [tripPalette.sand.base, 10, 5]]);
    for (const name of ['ほかの旅', '終わった旅']) {
      const wrap = nodes(screen.tree, 'View').find((v) => v.children.some((c) => c?.type?.displayName === 'ThemedText' && textOf(c) === name));
      equal(styleOf(wrap.children[0]).width, 10, name);
    }
    for (const card of nodes(screen.tree, 'Pressable').filter((p) => styleOf(p).borderWidth === 1)) equal(styleOf(card).backgroundColor, TOKENS.color.card);
  }
});

test(`一覧：文・読み上げ・押した先は ${BASE_REV} と同じ`, async () => {
  const run = async (text) => {
    const a = await list('sunset', text);
    const seen = nodes(a.screen.tree, 'ThemedText').map(textOf);
    const spoken = a.screen.ui().pressables.map((p) => [p.label, p.props.accessibilityRole, p.props.accessibilityLabel ?? null, p.props.accessibilityActions ?? null]);
    for (let i = 0; i < a.screen.ui().pressables.length; i += 1) await a.screen.press(i);
    return { seen, spoken, router: a.env.log.router, called: a.called };
  };
  deepEqual(await run(readSrc('app/trip-list.tsx')), await run(OLD_LIST));
});
