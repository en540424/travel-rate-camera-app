/** 旅行の表紙：本物の `trip-cover-position.tsx`（位置を決める画面）と `TripCoverField.tsx`（欄）を本物の React で描く。切り方の計算・受け渡しも本物 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

import { h, host, load, React, render } from '../../tools/test-helpers/mini-render.mjs';
import { real } from '../../tools/test-helpers/screen-harness-w10b.mjs';

register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const [CROP, CONFIG, SESSION, PICK, TOKENS, PERIOD, DICT, I18N] = await Promise.all([
  real('utils/cover-crop-core.ts'),
  real('config/trip-cover.ts'),
  real('lib/cover-position-session.ts'),
  real('lib/currency-picker-core.ts'),
  real('theme/tokens.ts'),
  real('utils/trip-period-core.ts'),
  real('i18n/dict/index.ts'),
  real('i18n/i18n-core.ts'),
]);
const t = I18N.createTranslator(DICT.DICTIONARIES, 'ja');
const PHOTO = { width: 4000, height: 3000 };
const draftOf = (over = {}) => ({ source: { kind: 'saved', photo: 'a.jpg' }, x: 0.5, y: 0.5, scale: 1, ...over });

/* ───────── 位置の画面 ───────── */

async function position({ request = {}, access = 'upsell', canGoBack = true, fontScale = 1, picks = [] } = {}) {
  const log = { locked: [], done: [], nav: [], removed: [], alerts: [], press: new Map(), views: {}, gestures: {}, photo: null };
  const cancel = request === null ? null : SESSION.openCoverPosition({ draft: draftOf(), name: '京都の旅', meta: '6/1 – 6/5 · JPY', onDone: (d) => log.done.push(d), ...request });
  const gesture = (kind) => {
    const g = { kind, on: {} };
    for (const name of ['maxPointers', 'minDistance', 'runOnJS', 'enabled']) g[name] = () => g;
    for (const name of ['onStart', 'onUpdate', 'onFinalize']) g[name] = (fn) => ((g.on[name] = fn), g);
    return g;
  };
  const Screen = load('app/trip-cover-position.tsx', {
    'expo-image': { Image: (p) => ((log.behindImage = p), h('behind', null)) },
    'expo-router': { router: { canGoBack: () => canGoBack, back: () => log.nav.push('back'), replace: (to) => log.nav.push(to) } },
    'expo-status-bar': { StatusBar: () => null },
    'react-native': {
      View: (props) => {
        if (props.accessibilityRole === 'adjustable') log.views.area = props;
        else if (props.onLayout) log.views.slider = props;
        return h('view', null, props.children);
      },
      Pressable: (props) => {
        const node = typeof props.children === 'function' ? props.children({ pressed: false }) : props.children;
        log.press.set(node.props.children, props);
        return h('btn', null, node);
      },
      StyleSheet: { create: (s) => s },
      useWindowDimensions: () => ({ fontScale }),
    },
    'react-native-gesture-handler': {
      Gesture: { Pan: () => gesture('pan'), Pinch: () => gesture('pinch'), Simultaneous: (...list) => ({ list }) },
      GestureDetector: ({ gesture: g, children }) => {
        if (g.list) [log.gestures.pan, log.gestures.pinch] = g.list;
        else log.gestures.slide = g;
        return children;
      },
    },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 47, bottom: 34 }) },
    '@/components/domain/TripCover': { CoverPhoto: (props) => ((log.photo = props), null), CoverShade: host('shade'), CoverTopShade: () => null, lockLoadedImage: (image) => log.locked.push(image) },
    '@/components/themed-text': { ThemedText: host('text') },
    '@/config/trip-cover': CONFIG,
    '@/hooks/use-proplus': { useProPlusAccess: () => access },
    '@/hooks/use-trip-cover-draft': { alertCoverPickError: (_, error) => log.alerts.push(error.key), removeCoverCopy: (uri) => log.removed.push(uri) },
    '@/i18n': { useT: () => t },
    '@/lib/cover-position-session': SESSION,
    '@/lib/currency-picker-core': PICK,
    '@/lib/trip-cover-files': { coverPhotoUri: (name) => (name === 'missing' ? null : `file:///photos/${name}`) },
    '@/lib/trip-cover-pick': { pickTripCoverPhoto: async () => picks.shift() ?? { kind: 'canceled' } },
    '@/theme/tokens': TOKENS,
    '@/utils/cover-crop-core': CROP,
  }).default;
  const view = await render(h(Screen));
  const act = (run) => view.act(run);
  const press = (key) => act(() => { const p = log.press.get(t(key)); if (!p.disabled) p.onPress(); });
  return {
    log, view, act, press, cancel,
    /** 置き場の大きさと写真の縦横が分かる */
    async ready(photo = PHOTO, area = { width: 390, height: 600 }) {
      await act(() => log.views.area.onLayout({ nativeEvent: { layout: area } }));
      await act(() => log.photo.onSize(photo));
    },
    drag: (dx, dy) => act(() => { log.gestures.pan.on.onStart({}); log.gestures.pan.on.onUpdate({ translationX: dx, translationY: dy }); }),
    pinch: (scale) => act(() => { log.gestures.pinch.on.onStart({}); log.gestures.pinch.on.onUpdate({ scale }); }),
    a11y: (actionName) => act(() => log.views.area.onAccessibilityAction({ nativeEvent: { actionName } })),
    shown: () => ({ x: log.photo.x, y: log.photo.y, scale: log.photo.scale }),
  };
}

const FRAME = { width: 358, height: 358 / CONFIG.COVER_ASPECT };

test('位置：受け渡しの無いまま開いたら前の画面へ。無ければ旅行タブへ', async () => {
  deepEqual((await position({ request: null })).log.nav, ['back']);
  deepEqual((await position({ request: null, canGoBack: false })).log.nav, ['/trip']);
});

test('位置：写真の縦横が分かるまでは動かさず、「これにする」も押せない', async () => {
  const s = await position();
  await s.act(() => s.log.views.area.onLayout({ nativeEvent: { layout: { width: 390, height: 600 } } }));
  await s.drag(100, 100);
  await s.a11y('increment');
  deepEqual(s.shown(), { x: 0.5, y: 0.5, scale: 1 });
  const use = s.log.press.get(t('trip.cover.position.use'));
  equal(use.disabled, true);
  // 押せない見た目に替わる前の指が届いても渡さない
  await s.act(() => use.onPress());
  deepEqual([s.log.done, s.log.nav], [[], []]);
});

test('位置：指で動かすと始めた時からの差で動き、端で止まる。つまむと中心はそのままで 1〜3 倍', async () => {
  const s = await position();
  await s.ready();
  await s.drag(-10000, -10000);
  const edge = CROP.moveCover(FRAME, PHOTO, draftOf(), -10000, -10000);
  deepEqual(s.shown(), edge);
  // 続けて届く更新は積み重ならない
  await s.act(() => { s.log.gestures.pan.on.onStart({}); });
  await s.act(() => { s.log.gestures.pan.on.onUpdate({ translationX: 5, translationY: 0 }); });
  await s.act(() => { s.log.gestures.pan.on.onUpdate({ translationX: 10, translationY: 0 }); });
  deepEqual(s.shown(), CROP.moveCover(FRAME, PHOTO, edge, 10, 0));
  const before = s.shown();
  await s.pinch(100);
  deepEqual(s.shown(), { ...before, scale: 3 });
  await s.pinch(0.001);
  equal(s.shown().scale, 1);
});

test('位置：動かしている途中でつまんでも、大きさと中心を取り合わず、指を離しても跳ねない', async () => {
  const s = await position();
  await s.ready();
  await s.pinch(2);
  await s.act(() => s.log.gestures.pinch.on.onFinalize());
  const { pan, pinch } = { pan: () => s.log.gestures.pan.on, pinch: () => s.log.gestures.pinch.on };
  await s.act(() => pan().onStart({}));
  await s.act(() => pan().onUpdate({ translationX: 20, translationY: 10 }));
  const moved = s.shown();
  await s.act(() => pinch().onStart({}));
  await s.act(() => pinch().onUpdate({ scale: 1.25 }));
  const zoomed = s.shown();
  equal(zoomed.scale, 2.5);
  deepEqual([zoomed.x, zoomed.y], [moved.x, moved.y]);
  await s.act(() => pan().onUpdate({ translationX: 60, translationY: 40 }));
  deepEqual(s.shown(), zoomed);
  await s.act(() => pinch().onFinalize());
  await s.act(() => pan().onUpdate({ translationX: 90, translationY: 70 }));
  deepEqual(s.shown(), zoomed);
  await s.act(() => pan().onUpdate({ translationX: 100, translationY: 70 }));
  deepEqual(s.shown(), CROP.moveCover(FRAME, PHOTO, zoomed, 10, 0));
});

test('位置：読み上げの上下は 0.25 ずつ。大きさのつまみは左端が 1 倍・右端が 3 倍', async () => {
  const s = await position();
  await s.ready();
  equal(s.log.views.area.accessibilityLabel, t('trip.cover.position.zoom'));
  await s.a11y('increment');
  await s.a11y('increment');
  await s.a11y('decrement');
  equal(s.shown().scale, 1.25);
  await s.act(() => s.log.views.slider.onLayout({ nativeEvent: { layout: { width: 328 } } }));
  await s.act(() => s.log.gestures.slide.on.onStart({ x: 328 }));
  equal(s.shown().scale, 3);
  await s.act(() => s.log.gestures.slide.on.onUpdate({ x: -50 }));
  equal(s.shown().scale, 1);
});

test('位置：「これにする」は続けて押しても 1 回だけ渡して戻る', async () => {
  const s = await position();
  await s.ready();
  await s.a11y('increment');
  await s.press('trip.cover.position.use');
  await s.press('trip.cover.position.use');
  await s.press('trip.cover.position.cancel');
  deepEqual(s.log.done, [draftOf({ scale: 1.25 })]);
  deepEqual(s.log.nav, ['back']);
});

test('位置：「やめる」は何も渡さず、2 度押しでも戻るのは 1 回。この画面で選んだ写しは消す', async () => {
  const s = await position({ picks: [{ kind: 'picked', uri: 'file:///new.jpg', ext: 'jpg' }] });
  await s.ready();
  await s.a11y('increment');
  await s.press('trip.cover.position.another');
  equal(s.log.photo.uri, 'file:///new.jpg');
  deepEqual(s.shown(), { x: 0.5, y: 0.5, scale: 1 });
  equal(s.log.press.get(t('trip.cover.position.use')).disabled, true, '前の写真の縦横で渡さない');
  await s.press('trip.cover.position.cancel');
  await s.press('trip.cover.position.cancel');
  deepEqual([s.log.done, s.log.nav], [[], ['back']]);
  await s.view.unmount();
  deepEqual(s.log.removed, ['file:///new.jpg']);
  s.cancel();
});

test('位置：別の写真を渡した時は残し、使わなかった方を消す。受け取った下書きの写しは消さない', async () => {
  const s = await position({
    request: { draft: draftOf({ source: { kind: 'picked', uri: 'file:///given.jpg', ext: 'jpg' } }) },
    picks: [{ kind: 'picked', uri: 'file:///one.jpg', ext: 'jpg' }, { kind: 'picked', uri: 'file:///two.jpg', ext: 'jpg' }],
  });
  await s.press('trip.cover.position.another');
  await s.press('trip.cover.position.another');
  await s.ready();
  await s.press('trip.cover.position.use');
  await s.view.unmount();
  equal(s.log.done[0].source.uri, 'file:///two.jpg');
  deepEqual(s.log.removed, ['file:///one.jpg']);
});

test('位置：別の写真を読み込んでいる間は「これにする」を受けず、終わったら選んだ写真に替わる', async () => {
  let arrive;
  const s = await position({ picks: [new Promise((resolve) => { arrive = resolve; })] });
  await s.ready();
  const use = () => s.log.press.get(t('trip.cover.position.use'));
  const early = use();
  await s.press('trip.cover.position.another');
  equal(use().disabled, true);
  deepEqual(s.log.press.get(t('proplus.ui.loading')).accessibilityState, { disabled: true, busy: true });
  // 押せなくなる前に始まっていた押し方も受けない
  await s.act(() => early.onPress());
  deepEqual([s.log.done, s.log.nav], [[], []]);
  await s.act(() => arrive({ kind: 'picked', uri: 'file:///late.jpg', ext: 'jpg' }));
  await s.ready();
  equal(s.log.photo.uri, 'file:///late.jpg');
  await s.press('trip.cover.position.use');
  equal(s.log.done[0].source.uri, 'file:///late.jpg');
});

test('位置：読めない写真は「これにする」を押せない。別の写真の失敗は知らせる', async () => {
  const s = await position({ picks: [{ kind: 'failed', error: { key: 'proplus.attachments.error.pickFailed' } }] });
  await s.ready();
  await s.act(() => s.log.photo.onError());
  equal(s.log.press.get(t('trip.cover.position.use')).disabled, true);
  deepEqual(s.log.alerts, ['proplus.attachments.error.pickFailed'], '読めない理由を知らせる');
  await s.press('trip.cover.position.another');
  deepEqual(s.log.alerts, ['proplus.attachments.error.pickFailed', 'proplus.attachments.error.pickFailed']);
  const gone = await position({ request: { draft: draftOf({ source: { kind: 'saved', photo: 'missing' } }) } });
  equal(gone.log.press.get(t('trip.cover.position.use')).disabled, true);
  deepEqual(gone.log.alerts, ['proplus.attachments.error.pickFailed']);
});

test('位置：読めない写真は、写真ごとに 1 回だけ知らせる', async () => {
  const s = await position();
  await s.ready();
  deepEqual(s.log.alerts, []);
  await s.act(() => s.log.photo.onError());
  await s.act(() => s.log.views.area.onLayout({ nativeEvent: { layout: { width: 320, height: 500 } } }));
  deepEqual(s.log.alerts, ['proplus.attachments.error.pickFailed']);
});

test('位置：2 枚の写真は、読み込んだら固定する。指で動かす画面だと写真の部品へ伝える', async () => {
  const s = await position();
  await s.ready();
  equal(s.log.photo.live, true);
  equal(s.log.behindImage.allowDownscaling, false);
  await s.act(() => s.log.behindImage.onLoad({}));
  equal(s.log.locked.length, 1);
});

/* ───────── 写真の部品と覆い ───────── */

async function coverPhoto(live) {
  const log = { image: null, locks: 0, view: null };
  const { CoverPhoto, lockLoadedImage } = load('components/domain/TripCover.tsx', {
    'expo-image': { Image: (p) => ((log.image = p), h('image', null)) },
    'react-native': { View: (p) => ((log.view ??= p), h('view', null, p.children)), StyleSheet: { create: (s) => s }, Platform: { OS: 'ios' } },
    '@/config/trip-cover': CONFIG,
    '@/lib/trip-cover-files': { coverPhotoUri: (name) => name },
    '@/theme/tokens': TOKENS,
    '@/utils/cover-crop-core': CROP,
  });
  const view = await render(h(CoverPhoto, { uri: 'file:///a.jpg', x: 0.5, y: 0.5, scale: 1, live }));
  log.image.ref.current = { lockResourceAsync: async () => { log.locks += 1; } };
  await view.act(() => log.image.onLoad({ source: PHOTO }));
  return { log, lockLoadedImage };
}

test('写真の部品：指で動かす画面だけ、縮めずに読み込んだら固定する', async () => {
  const live = await coverPhoto(true);
  deepEqual([live.log.locks, live.log.image.allowDownscaling], [1, false]);
  const still = await coverPhoto(false);
  deepEqual([still.log.locks, still.log.image.allowDownscaling], [0, true]);
  // 固定の無い部品（Web）・投げる部品でも落ちない
  still.lockLoadedImage({});
  still.lockLoadedImage(null);
  still.lockLoadedImage({ lockResourceAsync: async () => { throw new Error('no view'); } });
  still.lockLoadedImage({ lockResourceAsync: () => { throw new Error('no view'); } });
});

test('位置：「次の予定」の点線は Pro+ だけ。題・旅行名・期間はどのプランでも出る', async () => {
  for (const [access, expected] of [['full', true], ['upsell', false], ['readOnly', false], ['hidden', false]]) {
    const s = await position({ access });
    await s.ready();
    const text = s.view.text();
    equal(text.includes(t('trip.cover.position.cardHint')), expected, access);
    for (const shown of [t('trip.cover.position.title'), '京都の旅', '6/1 – 6/5 · JPY']) ok(text.includes(shown), shown);
    await s.view.unmount();
  }
});

/* ───────── 欄 ───────── */

async function field({ draft = null, removed = false, supported = true, picking = false, fontScale = 1, ...props } = {}) {
  const log = { press: new Map(), calls: [], announce: null, photo: null, modal: null };
  const Field = load('components/domain/TripCoverField.tsx', {
    'react-native': {
      View: (p) => {
        if ([p.children].flat().some((c) => c?.props?.accessibilityLabel === t('trip.cover.pick'))) log.pickRow = p.style;
        if (p.accessibilityViewIsModal) log.modal = p;
        return h('view', null, p.children);
      },
      Pressable: (p) => {
        const node = p.children;
        log.press.set(p.accessibilityLabel ?? node.props.children, p);
        return h('btn', null, node);
      },
      StyleSheet: { create: (s) => s },
      useWindowDimensions: () => ({ fontScale }),
      ActivityIndicator: () => h('spinner', null, '(回る印)'),
    },
    '@/components/domain/TripCover': { CoverPhoto: (p) => ((log.photo = p), h('photo', null, '(写真)')), CoverShade: host('shade') },
    '@/components/themed-text': { ThemedText: (p) => ((p.onLayout && (log.titleLayout = p.onLayout)), h('text', null, p.children)) },
    '@/hooks/use-announce': { useAnnounce: (message) => { log.announce = message; } },
    '@/hooks/use-stack-when-wrapped': load('hooks/use-stack-when-wrapped.ts', { 'react-native': { useWindowDimensions: () => ({ width: 320, fontScale }) }, '@/theme/tokens': TOKENS }),
    '@/i18n': { useT: () => t },
    '@/lib/trip-cover-files': { coverPhotoUri: (name) => `file:///photos/${name}` },
    '@/theme/tokens': TOKENS,
    '@/utils/trip-period-core': PERIOD,
  });
  const cover = {
    supported, picking, saving: false, draft, removed,
    pick: async (preview) => log.calls.push(['pick', preview]), adjust: (preview) => log.calls.push(['adjust', preview]),
    remove: () => log.calls.push(['remove']), undo: () => log.calls.push(['undo']),
  };
  const tree = (now) => h(React.Fragment, null,
    h(Field.TripCoverField, { cover: now, name: '京都の旅', color: 'sea', currency: 'USD', home: 'JPY', startDate: '2027-06-01', endDate: '2027-06-05', ...props }),
    h(Field.TripCoverHint, { cover: now }),
    h(Field.TripCoverBusy, { cover: now }));
  const view = await render(tree(cover));
  const redraw = (over) => {
    log.press.clear();
    return view.rerender(tree({ ...cover, ...over }));
  };
  return { log, view, redraw, text: () => view.text() };
}

test('欄：写真が無ければ「写真を選ぶ」だけ。期間と通貨を見本に出して、選ぶ時に渡す', async () => {
  const s = await field();
  deepEqual([...s.log.press.keys()], [t('trip.cover.pick')]);
  ok(s.text().includes(t('trip.cover.hintNone')));
  await s.view.act(() => s.log.press.get(t('trip.cover.pick')).onPress());
  const meta = `${PERIOD.formatTripPeriod('2027-06-01', '2027-06-05', t)}・USD → JPY`;
  deepEqual(s.log.calls, [['pick', { name: '京都の旅', meta }]]);
  ok(s.text().includes(meta));
});

test('欄：日付が打ちかけ・前後が逆の間は、保存してある期間を出す（作る画面では出さない）', async () => {
  const saved = { start: '2027-03-01', end: '2027-03-02' };
  for (const typed of [{ startDate: '2027-0' }, { endDate: '2027-05-01' }, { startDate: '' }]) {
    const s = await field({ ...typed, saved });
    ok(s.text().includes(PERIOD.formatTripPeriod(saved.start, saved.end, t)), JSON.stringify(typed));
    const created = await field(typed);
    ok(created.text().includes('|USD → JPY'), JSON.stringify(typed));
  }
});

test('欄：写真があれば 3 つのボタン（読み上げの名前つき）。文字が大きい時は縦に並べる', async () => {
  const s = await field({ draft: draftOf() });
  deepEqual([...s.log.press.keys()], [t('trip.cover.replaceA11y'), t('trip.cover.adjustA11y'), t('trip.cover.removeA11y')]);
  ok(s.text().includes(t('trip.cover.hintPhoto')) && s.text().includes('(写真)'));
  for (const button of s.log.press.values()) ok(button.style({ pressed: false }).some((x) => x?.flex === 1));
  const large = await field({ draft: draftOf(), fontScale: 2 });
  equal(large.log.press.size, 3);
  for (const button of large.log.press.values()) ok(!button.style({ pressed: false }).some((x) => x?.flex === 1));
});

test('欄：ボタンの題が 2 行になる幅では、文字が小さくても縦に並べる', async () => {
  const s = await field({ draft: draftOf() });
  await s.view.act(() => s.log.titleLayout({ nativeEvent: { layout: { height: 40 } } }));
  equal(s.log.press.size, 3);
  for (const button of s.log.press.values()) ok(!button.style({ pressed: false }).some((x) => x?.flex === 1));
});

test('欄：写真が読めない時は色の地に戻すだけで、写真の操作は残す', async () => {
  const s = await field({ draft: draftOf() });
  await s.view.act(() => s.log.photo.onError());
  ok(!s.text().includes('(写真)'));
  ok(s.log.press.has(t('trip.cover.removeA11y')));
});

test('欄：外した直後は知らせと「元に戻す」を出して読み上げる', async () => {
  const s = await field({ removed: true });
  ok(s.text().includes(t('trip.cover.removed')) && s.text().includes(t('trip.cover.removedBody')));
  ok(s.log.announce.includes(t('trip.cover.removed')));
  await s.view.act(() => s.log.press.get(t('trip.cover.undo')).onPress());
  deepEqual(s.log.calls, [['undo']]);
});

test('欄：「写真を選ぶ」は、大きい文字でも、縦に積んだ後でも幅いっぱい', async () => {
  const column = (s) => {
    const style = Object.assign({}, ...[s.log.pickRow].flat(Infinity).filter(Boolean));
    return style.flexDirection === 'column' || (style.flexDirection === undefined && style.alignItems === undefined);
  };
  const plain = await field();
  ok(plain.log.press.get(t('trip.cover.pick')).style({ pressed: false }).some((x) => x?.flex === 1), '横並びの置き場で幅を分ける');
  ok(column(await field({ fontScale: 2 })), '大きい文字は縦の置き場が幅いっぱいにする');
  const s = await field({ draft: draftOf() });
  await s.view.act(() => s.log.titleLayout({ nativeEvent: { layout: { height: 40 } } }));
  await s.redraw({ draft: null });
  ok(column(s), '縦に積んだ後に外しても、左に寄らない');
});

test('覆い：写真を読み込んでいる間だけ、回る印と文を出し、読み上げをそこに限る', async () => {
  const idle = await field();
  ok(!idle.text().includes(t('proplus.ui.loading')));
  equal(idle.log.modal, null);
  const busy = await field({ picking: true });
  ok(busy.text().includes(t('proplus.ui.loading')) && busy.text().includes('(回る印)'));
  ok(busy.log.modal !== null);
});

test('欄：使えない時は欄も説明も出さない', async () => {
  equal((await field({ supported: false, draft: draftOf() })).text(), '');
});
