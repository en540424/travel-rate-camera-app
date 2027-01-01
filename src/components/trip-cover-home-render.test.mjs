/**
 * 旅行の表紙（H-X99）：Pro+ の旅行ホームの写真の帯と、旅行タブの安全域・時計の後ろ。
 * 本物の `trip.tsx`・`plus-home.tsx`・`plus-home-parts.tsx`・右上の 2 つのボタン・`TripCover.tsx` を描く。
 * 値を作る核（`buildPlusHome`）・読み取り・権利は偽物。描いた物の props を木から読む（見た目そのものは試さない）。
 */
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

import { h, load, React, require } from '../../tools/test-helpers/mini-render.mjs';

globalThis.__DEV__ = false;
register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const { createRoot } = require('react-dom/client');
const { create } = require('zustand');
const tokens = await import('../theme/tokens.ts');
const { color, coverColor, tripPalette } = tokens;
const coverConfig = await import('../config/trip-cover.ts');
const cropCore = await import('../utils/cover-crop-core.ts');
const tripColors = await import('../config/trip-colors.ts');
const accessCore = await import('../lib/proplus/proplus-access-core.ts');
const welcomeCore = await import('../lib/proplus/plus-welcome-core.ts');

const flat = (style) => Object.assign({}, ...[style].flat(Infinity).filter(Boolean));
/** props をそのまま持つ土台（react-dom が node に覚える props を、後で木から読む） */
const tag = (name) => function Tag(props) { return h(name, { native: props }, props.children); };

const cover = { cover_photo: 'file:///a.jpg', cover_x: 0.5, cover_y: 0.5, cover_scale: 1 };
const trips = {
  photo: { id: 7, name: '旅行7', color: 'forest', archived_at: null, ...cover },
  photo2: { id: 8, name: '旅行8', color: 'night', archived_at: null, ...cover, cover_photo: 'file:///b.jpg' },
  plain: { id: 9, name: '旅行9', color: 'sea', archived_at: null },
  ended: { id: 10, name: '旅行10', color: 'sea', archived_at: '2026-12-01T00:00:00.000Z', ...cover },
};

async function mount({ trip = trips.photo, width = 390, fontScale = 1, top = 59, plan = 'full', loading = false, hero = 'next', phase = 'during' } = {}) {
  const store = create(() => ({ activeTrip: trip }));
  const world = { reset: null, scrolledTo: [] };
  const rn = {
    View: tag('x-view'), Pressable: tag('x-btn'), TouchableOpacity: tag('x-btn'),
    ScrollView: function ScrollView(props) {
      React.useImperativeHandle(props.ref, () => ({ scrollTo: (to) => world.scrolledTo.push(to) }));
      return h('x-scroll', { native: props }, props.children);
    },
    StyleSheet: { create: (x) => x }, Platform: { OS: 'ios' },
    Animated: {
      Value: class { constructor(value) { this.value = value; } setValue(value) { this.value = value; } },
      View: tag('x-fade'),
    },
    useWindowDimensions: () => ({ width, height: 800, fontScale }),
  };
  const common = {
    'react-native': rn,
    'expo-router': { router: { push: () => {}, navigate: () => {} }, useFocusEffect: () => {}, useIsFocused: () => true },
    'expo-symbols': { SymbolView: tag('x-symbol') },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top, bottom: 0, left: 0, right: 0 }), SafeAreaView: tag('x-safe') },
    '@/theme/tokens': tokens, '@/config/trip-colors': tripColors, '@/config/trip-cover': coverConfig,
    '@/i18n': { useT: () => (key) => key, useAppLanguage: () => 'ja' },
    '@/components/themed-text': { ThemedText: tag('x-text') },
    '@/components/ui': { SettingRow: () => null, SettingSection: tag('x-section') },
    '@/hooks/use-proplus': {
      useProPlusAccess: () => plan, useProPlusEntryVisible: () => false, useProPlusSimulated: () => true, useRightsSettled: () => true,
      useProPlusDataOnFocus: () => ({ data: {}, loadStatus: { status: 'ok' }, deleteIncomplete: false }),
    },
  };
  const tripCover = load('components/domain/TripCover.tsx', {
    ...common, 'expo-image': { Image: tag('x-image') }, '@/lib/trip-cover-files': { coverPhotoUri: (photo) => photo }, '@/utils/cover-crop-core': cropCore,
  });
  const buttons = {
    '@/components/domain/SettingsGearButton': load('components/domain/SettingsGearButton.tsx', common),
    '@/components/domain/ProPlusSearchButton': load('components/domain/ProPlusSearchButton.tsx', { ...common, '@/lib/proplus/proplus-access-core': accessCore }),
  };
  const parts = load('components/proplus/plus-home-parts.tsx', {
    ...common, ...buttons,
    '@/components/domain/ColorIcon': { ColorIcon: () => null },
    '@/components/domain/feature-icons': load('components/domain/feature-icons.ts'),
    '@/components/domain/TripCover': tripCover,
  });
  const heroes = {
    next: { kind: 'next', label: 'HERO', left: null, big: true, time: '11:00', until: null, title: '予定', sub: '', map: null, remind: null, href: '/x', a11y: 'HERO' },
    none: { kind: 'none', title: 'HERO', ongoing: [], add: { label: '足す', a11y: null, href: '/x' }, paste: { label: '貼る', a11y: null, href: '/x' } },
    before: { kind: 'before', label: 'HERO', days: 'あと3日', departure: null, departureHref: null, packing: { a11y: '持ち物', href: '/x', heading: '持ち物', value: null, ratio: 0, left: null } },
  };
  const home = load('components/proplus/plus-home.tsx', {
    ...common,
    '@/components/proplus/plus-home-parts': parts,
    '@/components/domain/TripCover': tripCover,
    '@/components/domain/AiTranslateEntry': { AiTranslateEntry: () => null },
    '@/components/domain/DevPlanSection': { useDevPlanNoticeText: () => null },
    '@/components/proplus/proplus-ui': { Notice: tag('x-notice'), pp: { muted: {} } },
    '@/components/proplus/share-inbox-notice': { ShareInboxNotice: () => h('x-inbox') },
    '@/config/assist-gate': { canConsult: () => false },
    '@/config/feature-flags': { PRO_PLUS_QA: false },
    '@/hooks/use-now': { useNow: () => new Date('2026-12-08T09:00:00') },
    '@/hooks/use-open-map-link': { useOpenMapLink: () => () => {} },
    '@/hooks/use-plus-welcome': { usePlusWelcome: () => {} },
    '@/hooks/use-rate-labels': { useRateLabels: () => ({}) },
    '@/hooks/use-trip-hub': {
      useTripHub: () => ({
        base: { kind: 'trip', phase, trip: { ended: false, recordable: false } },
        plus: loading ? { kind: 'loading' } : { kind: 'ready', today: '2026-12-08', notice: null },
        access: 'full',
      }),
    },
    '@/i18n/region-format': { REGION_FORMAT: { clock: '24h' } },
    '@/lib/proplus/device-services': { deviceTimeZone: () => 'Asia/Tokyo' },
    '@/lib/proplus/plus-home-core': {
      buildPlusHome: () => ({
        header: { name: '旅行名', badge: { text: '2日目' }, meta: '期間と通貨' }, hero: heroes[hero], budgetPlace: 'afterHero',
        budget: { href: null, a11y: '予算', heading: '予算', big: false, value: '¥1', bar: null, stats: [], rate: [] },
        heading: '見出し', cards: [], rows: [], note: null, more: { heading: 'ほか', rows: [] },
      }),
    },
    '@/lib/proplus/plus-welcome-core': welcomeCore,
    '@/lib/proplus/screen-flow-core': { internalHref: (x) => x },
    '@/utils/locale-date-core': {},
  });
  const none = () => null;
  const screen = load('app/(tabs)/trip.tsx', {
    ...common, ...buttons,
    'expo-status-bar': { StatusBar: tag('x-statusbar') },
    '@/components/domain/ActiveTripSwitchSheets': { ActiveTripSwitchSheets: none },
    '@/components/domain/CurrentTripCard': { CurrentTripCard: () => h('x-classic') },
    '@/components/proplus/plus-home': home,
    '@/components/proplus/trip-tab-plus': { TripTabPlus: none },
    '@/hooks/use-active-trip-switch': { useActiveTripSwitch: () => ({ trips: [], setShowSwitch: none }) },
    '@/hooks/use-active-trip-rate': { useActiveTripRate: () => null },
    '@/hooks/use-fx-actions': { useFxEntryVisible: () => false },
    '@/hooks/use-history': { useHistory: () => ({ budgetTotals: {}, reload: none }) },
    '@/hooks/use-rate-labels': { useRateLabels: () => ({}) },
    '@/hooks/use-trips': { useTrips: () => ({ activeTrip: store((s) => s.activeTrip) }) },
    '@/utils/format': { formatShortRate: none },
    '@/utils/home-currency-core': { isDomesticTrip: () => false, tripHomeCurrency: () => 'JPY' },
    '@/utils/rate-source-core': { rateFormatSource: () => null },
    '@/utils/tab-scroll-reset': { registerTabScrollReset: (_name, reset) => { world.reset = reset; return () => {}; } },
  }).default;

  const box = document.createElement('div');
  const root = createRoot(box);
  let renders = 0;
  await React.act(async () => root.render(h(React.Profiler, { id: 'trip', onRender: () => { renders += 1; } }, h(screen))));

  /** 木を上から順に並べる（文字の node は除く） */
  const nodes = (node = box, out = []) => {
    for (const child of node.childNodes) {
      if (child.nodeType !== 1) continue;
      const key = Object.keys(child).find((k) => k.startsWith('__reactProps'));
      out.push({ node: child, type: child.nodeName.toLowerCase(), props: child[key]?.native ?? {} });
      nodes(child, out);
    }
    return out;
  };
  const one = (type) => nodes().find((n) => n.type === type);
  const views = () => nodes().filter((n) => n.type === 'x-view').map((n) => ({ ...n, style: flat(n.props.style) }));
  const act = (run) => React.act(async () => run());
  const photoBand = () => views().find((v) => v.style.minHeight !== undefined && v.style.marginTop === -8);
  const colorBand = () => views().find((v) => v.style.marginHorizontal !== undefined && v.style.minHeight === undefined);
  const scroll = () => one('x-scroll').props;
  const offset = (y) => ({ nativeEvent: { contentOffset: { y } } });
  return {
    nodes, views, photoBand, colorBand, scroll, world, act,
    safe: () => one('x-safe').props,
    /** 時計の後ろの帯（無ければ undefined）。`opacity` は今の濃さ */
    strip: () => {
      const found = one('x-fade');
      if (found === undefined) return undefined;
      const style = flat(found.props.style);
      return { props: found.props, style, opacity: style.opacity.value };
    },
    renders: () => renders,
    buttons: () => nodes().filter((n) => n.type === 'x-btn' && ['proplus.search.title', 'settings.title'].includes(n.props.accessibilityLabel)),
    text: (value) => nodes().find((n) => n.type === 'x-text' && n.props.children === value),
    /** 上から順の位置 */
    at: (pred) => nodes().findIndex(pred),
    to: (y) => act(() => scroll().onScroll(offset(y))),
    failPhoto: () => act(() => one('x-image').props.onError()),
    switchTo: (next) => act(() => store.setState({ activeTrip: next })),
    close: () => act(() => root.unmount()),
  };
}

const heightOf = (width) => (Math.min(width, 480) * 292) / 390;

test('写真の帯：高さは幅の形（480 まで）・安全域は帯が持つ・端まで敷く。幅 320／390／600、安全域 0／59、文字 1 倍／2 倍', async () => {
  for (const width of [320, 390, 600]) for (const top of [0, 59]) for (const fontScale of [1, 2]) {
    const label = `${width}/${top}/${fontScale}`;
    const app = await mount({ width, top, fontScale });
    const side = Math.max(0, (width - 480) / 2);
    const band = app.photoBand();
    assert.ok(Math.abs(band.style.minHeight - heightOf(width)) < 0.01, label);
    assert.equal(band.style.height, undefined, `${label}: 文字で伸びる`);
    assert.equal(band.style.overflow, undefined, `${label}: 引っ張った時の色を切らない`);
    assert.equal(band.style.marginHorizontal, -(18 + side), label);
    assert.equal(band.style.backgroundColor, tripPalette.forest.base, label);
    assert.deepEqual(app.safe().edges, [], label);
    assert.ok(app.views().some((v) => v.style.top === -1000 && v.style.backgroundColor === tripPalette.forest.base), label);
    // ボタンは安全域の下。文字の塊は下の端から 62pt。どちらも流し込みで、重ねない
    const row = app.views().find((v) => v.style.justifyContent === 'flex-end');
    assert.deepEqual([row.style.paddingTop, row.style.paddingHorizontal, row.style.position], [top + 8, 16 + side, undefined], label);
    const shade = app.views().find((v) => v.style.paddingBottom === 62);
    assert.deepEqual([shade.style.paddingHorizontal, shade.style.position, shade.style.backgroundColor], [16 + side, undefined, coverColor.shade], label);
    const name = app.text('旅行名').props;
    assert.deepEqual([name.numberOfLines, flat(name.style).fontSize, flat(name.style).color], [2, 26, '#FFFFFF'], label);
    const meta = app.text('期間と通貨').props;
    assert.deepEqual([meta.numberOfLines, flat(meta.style).fontSize], [undefined, 13], label);
    await app.close();
  }
});

test('写真の時の右上の 2 つは、歯車と同じ地と枠（44pt・角丸 12・白い絵）。色の帯では今のまま', async () => {
  const app = await mount();
  assert.equal(app.buttons().length, 2);
  for (const button of app.buttons()) {
    const style = flat(button.props.style);
    assert.deepEqual(
      [style.width, style.height, style.borderRadius, style.borderWidth, style.borderColor, style.backgroundColor],
      [44, 44, 12, 1, coverColor.buttonLine, coverColor.button],
    );
  }
  assert.deepEqual(app.nodes().filter((n) => n.type === 'x-symbol' && n.props.size === 24).map((n) => n.props.tintColor), ['#FFFFFF', '#FFFFFF']);
  await app.close();
  const plain = await mount({ trip: trips.plain });
  for (const button of plain.buttons()) {
    assert.ok(!Array.isArray(button.props.style));
    assert.deepEqual([button.props.style.backgroundColor, button.props.style.borderWidth], [undefined, undefined]);
  }
  await plain.close();
});

test('バッジは写真の帯では名前の右（大きい文字だけ下へ送れる）。色の帯の並べ方は今のまま', async () => {
  for (const [o, wrap, maxWidth] of [[{}, 'nowrap', '45%'], [{ fontScale: 2 }, 'wrap', undefined], [{ trip: trips.plain }, 'wrap', undefined]]) {
    const app = await mount(o);
    const row = app.views().find((v) => v.style.flexDirection === 'row' && v.style.flexWrap !== undefined && v.style.gap === 8);
    const badge = app.views().find((v) => v.style.backgroundColor === color.card && v.style.paddingHorizontal === 8);
    assert.deepEqual([row.style.flexWrap, badge.style.maxWidth], [wrap, maxWidth], JSON.stringify(o));
    assert.equal(flat(app.text('旅行名').props.style).flexShrink, 1);
    await app.close();
  }
});

test('「次の予定」は写真の時 48pt・色の帯の時 24pt 重ね、知らせは写真の時だけカードの下。3 種のカードとも', async () => {
  for (const hero of ['next', 'none', 'before']) {
    const isHero = (n) => n.type === 'x-text' && n.props.children === 'HERO';
    const app = await mount({ hero });
    assert.equal(app.photoBand().style.marginBottom, -(14 + 48), hero);
    assert.ok(app.at(isHero) < app.at((n) => n.type === 'x-notice'), hero);
    assert.ok(app.at(isHero) < app.at((n) => n.type === 'x-inbox'), hero);
    assert.ok(app.at((n) => n.type === 'x-inbox') < app.at((n) => n.type === 'x-text' && n.props.children === '予算'), hero);
    await app.close();
    const plain = await mount({ hero, trip: trips.plain });
    assert.equal(plain.colorBand().style.marginBottom, -(14 + 24), hero);
    assert.ok(plain.at((n) => n.type === 'x-notice') < plain.at(isHero), hero);
    assert.ok(plain.at((n) => n.type === 'x-inbox') < plain.at(isHero), hero);
    await plain.close();
  }
});

test('表紙の無い旅行は今の色の帯のまま。安全域も上の端を空け、送っても帯の部品を置かない', async () => {
  const app = await mount({ trip: trips.plain });
  assert.ok(app.photoBand() === undefined);
  assert.deepEqual([app.colorBand().style.backgroundColor, app.colorBand().style.paddingHorizontal], [tripPalette.sea.base, 18]);
  assert.deepEqual(app.safe().edges, ['top']);
  assert.equal(flat(app.safe().style).backgroundColor, tripPalette.sea.base);
  await app.to(900);
  assert.ok(app.strip() === undefined);
  await app.close();
});

// 無い事は真偽で比べる（部品をそのまま比べると、落ちた時に画面の木を全部文にして、メモリを使い切る）
test('写真を読めなかったら色の帯へ戻り、安全域も戻る', async () => {
  const app = await mount();
  await app.to(600);
  assert.equal(app.strip().opacity, 1);
  await app.failPhoto();
  assert.ok(app.photoBand() === undefined);
  assert.equal(app.colorBand().style.marginBottom, -38);
  assert.deepEqual(app.safe().edges, ['top']);
  assert.ok(app.strip() === undefined);
  assert.equal(app.buttons().length, 2);
  await app.close();
});

test('読み込み中：同じ高さの写真の帯に旅行名。期間の行の分も空け、重ねない。文は帯の下', async () => {
  for (const width of [320, 390]) {
    const app = await mount({ loading: true, width });
    assert.ok(Math.abs(app.photoBand().style.minHeight - heightOf(width)) < 0.01);
    assert.equal(app.photoBand().style.marginBottom, undefined);
    assert.deepEqual(app.safe().edges, []);
    assert.ok(app.text('旅行7'));
    assert.ok(app.text(' '), '期間の行の分');
    assert.ok(app.at((n) => n.type === 'x-image') < app.at((n) => n.type === 'x-text' && n.props.children === 'proplus.ui.loading'));
    await app.close();
  }
});

test('時計の後ろの帯：送り始めたらすぐ濃くする（16pt で旅行の色になりきる）。引っ張った時は 0。読み上げず、触れない', async () => {
  const app = await mount({ top: 59 });
  assert.equal(app.scroll().scrollEventThrottle, 16);
  const strip = app.strip();
  assert.deepEqual([strip.style.height, strip.style.backgroundColor, strip.style.position, strip.style.top], [59, tripPalette.forest.base, 'absolute', 0]);
  assert.deepEqual(
    [strip.props.pointerEvents, strip.props.accessibilityElementsHidden, strip.props.importantForAccessibility],
    ['none', true, 'no-hide-descendants'],
  );
  assert.equal(strip.opacity, 0);
  const before = app.renders();
  for (const [y, opacity] of [[0, 0], [8, 0.5], [16, 1], [200, 1], [-30, 0]]) {
    await app.to(y);
    assert.equal(app.strip().opacity, opacity, String(y));
  }
  assert.equal(app.renders(), before, '送るたびに描き直さない');
  assert.equal(app.nodes().filter((n) => n.type === 'x-statusbar' && n.props.style === 'light').length, 1);
  await app.close();
});

test('旅行を切り替えても濃さは送った位置のまま。表紙の無い旅行では帯の部品が無く、その間の送りも覚える', async () => {
  const app = await mount();
  await app.to(8);
  await app.switchTo(trips.photo2);
  assert.deepEqual([app.strip().opacity, app.strip().style.backgroundColor], [0.5, tripPalette.night.base]);
  await app.switchTo(trips.plain);
  assert.ok(app.strip() === undefined);
  assert.deepEqual(app.safe().edges, ['top']);
  await app.to(0);
  await app.switchTo(trips.photo);
  assert.equal(app.strip().opacity, 0);
  assert.deepEqual(app.safe().edges, []);
  // 色の帯の旅行で下へ送ってから（切り替えの行は下にある）
  await app.switchTo(trips.plain);
  await app.to(700);
  await app.switchTo(trips.photo2);
  assert.equal(app.strip().opacity, 1);
  await app.close();
});

test('下タブの先頭戻しで濃さが 0', async () => {
  const app = await mount();
  await app.to(600);
  await app.act(() => app.world.reset());
  assert.deepEqual(app.world.scrolledTo, [{ y: 0, animated: false }]);
  assert.equal(app.strip().opacity, 0);
  await app.close();
});

test('今の見せ方（classic）と、Pro+ の契約中でない人は何も変わらない。写真の旅行から替わっても状態が残らない', async () => {
  for (const o of [{ plan: 'upsell' }, { plan: 'read_only' }, { trip: trips.ended }, { phase: 'after' }]) {
    const app = await mount(o);
    const label = JSON.stringify(o);
    assert.ok(app.nodes().some((n) => n.type === 'x-classic'), label);
    assert.ok(app.photoBand() === undefined, label);
    assert.deepEqual(app.safe().edges, ['top'], label);
    assert.equal(flat(app.safe().style).backgroundColor, undefined, label);
    // 送りを追うのは、写真の帯が出得る Pro+ の契約中だけ
    assert.deepEqual([typeof app.scroll().onScroll, app.scroll().scrollEventThrottle], o.plan ? ['undefined', undefined] : ['function', 16], label);
    assert.ok(app.strip() === undefined, label);
    assert.ok(!app.nodes().some((n) => n.type === 'x-statusbar'), label);
    await app.close();
  }
  const app = await mount();
  await app.to(600);
  await app.switchTo(trips.ended);
  assert.ok(app.strip() === undefined);
  assert.deepEqual(app.safe().edges, ['top']);
  assert.equal(flat(app.safe().style).backgroundColor, undefined);
  // 今の見せ方の間に送った分も、写真の旅行へ戻った時に合っている
  await app.to(0);
  await app.switchTo(trips.photo);
  assert.equal(app.strip().opacity, 0);
  await app.switchTo(trips.ended);
  await app.to(200);
  await app.switchTo(trips.photo);
  assert.equal(app.strip().opacity, 1);
  await app.close();
  const bg = await mount();
  assert.equal(flat(bg.scroll().style).backgroundColor, color.bgScreen);
  await bg.close();
});
