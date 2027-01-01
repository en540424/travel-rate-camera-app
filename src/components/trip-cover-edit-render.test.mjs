/**
 * 旅行の表紙（作る・編集）：本物の `trip-edit.tsx`・`trip-create.tsx` と本物の下書きの hook・保存の流れを動かす。
 * 欄と位置の画面の見え方は `trip-cover-position-render.test.mjs`。ここは欄へ渡る下書きと、書かれる物・消される物を見る。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

import { loadScreen, makeEnv, tripRow } from '../../tools/test-helpers/screen-env-w10b.mjs';
import { component, loadModuleText, readSrc, real } from '../../tools/test-helpers/screen-harness-w10b.mjs';

register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const [CORE, SESSION, PICK, HOME_CORE, CREATE_CORE] = await Promise.all([
  real('lib/trip-cover-core.ts'),
  real('lib/cover-position-session.ts'),
  real('lib/currency-picker-core.ts'),
  real('lib/home-currency-default-core.ts'),
  real('utils/trip-create-core.ts'),
]);

const COVERED = { cover_photo: 'trip-cover-old.jpg', cover_x: 0.5, cover_y: 0.5, cover_scale: 1 };
const PREVIEW = { name: '旅', meta: '' };

const nodes = (node, name, out = []) => {
  if (Array.isArray(node)) node.forEach((n) => nodes(n, name, out));
  else if (node && typeof node === 'object') {
    if (node.type?.displayName === name) out.push(node);
    nodes(node.children, name, out);
  }
  return out;
};

/** 表紙の置き場の偽と、本物の hook */
function coverWorld(env, { supported = true, photo = null, writeOk = true } = {}) {
  const w = { stored: [], written: [], discarded: [], removed: [], picks: [], picked: 0, dbPhoto: photo, writeOk, supported, focus: [] };
  const trips = {
    tripCoverSupported: async () => w.supported,
    readTripCoverPhoto: async () => w.dbPhoto,
    setTripCover: async (id, cover) => {
      w.written.push({ id, cover, seen: { edit: env.log.editTrip.length, color: env.log.setTripColor.length, rate: env.log.saveRate.length } });
      if (w.writeOk) w.dbPhoto = cover?.photo ?? null;
      return w.writeOk;
    },
  };
  const discard = async (uri) => { w.discarded.push(uri); };
  const hook = loadModuleText(readSrc('hooks/use-trip-cover-draft.ts'), 'use-trip-cover-draft.ts', {
    react: env.React,
    'expo-router': { router: env.modules['expo-router'].router, useFocusEffect: (cb) => { w.focus.push(cb); } },
    'react-native': { ...env.modules['react-native'], Keyboard: { dismiss() {} } },
    '@/hooks/use-discard-unsaved-photo': { useDiscardUnsavedPhoto: () => discard },
    '@/hooks/use-trips': { useTrips: () => trips },
    '@/i18n': env.modules['@/i18n'],
    '@/lib/cover-position-session': SESSION,
    '@/lib/currency-picker-core': PICK,
    '@/lib/proplus/attachment-share': { removePickedImageCopy: async (uri) => { w.removed.push(uri); } },
    '@/lib/proplus/image-shrink-bridge': { imageShrinkBridge: () => null },
    '@/lib/trip-cover-core': CORE,
    '@/lib/trip-cover-files': { coverPhotoUri: (name) => `file:///photos/${name}`, storeCoverPhoto: async (uri, name) => { w.stored.push({ uri, name }); return name; } },
    '@/lib/trip-cover-pick': { pickTripCoverPhoto: async () => { w.picked += 1; return w.picks.shift() ?? { kind: 'canceled' }; } },
  }, env.React);
  return { w, modules: { '@/hooks/use-trip-cover-draft': hook, '@/components/domain/TripCoverField': { TripCoverField: component('TripCoverField'), TripCoverHint: component('TripCoverHint'), TripCoverBusy: component('TripCoverBusy') } } };
}

const photo = (name) => ({ kind: 'picked', uri: `file:///cache/ImagePicker/${name}.jpg`, ext: 'jpg' });

const tools = (screen, w) => {
  const cover = () => nodes(screen.tree, 'TripCoverField')[0].props.cover;
  return {
    cover,
    /** 欄の操作 → 描き直し */
    async do(run) { await run(cover()); await screen.settle(); },
    /** 選ぶ → 位置の画面で `placement` にして「これにする」 */
    async choose(name, placement = { x: 0.2, y: 0.8, scale: 2 }) {
      w.picks.push(photo(name));
      await this.do((c) => c.pick(PREVIEW));
      ok(SESSION.deliverCoverPosition({ ...SESSION.currentCoverPosition().draft, ...placement }), '位置の画面へ渡っていない');
      await screen.settle();
      w.focus.at(-1)(); // 位置の画面から戻った
    },
  };
};

async function edit({ trip = tripRow(), scn = {}, ...world } = {}) {
  const env = await makeEnv({ screen: 'trip-edit', trip, ...scn });
  const { w, modules } = coverWorld(env, { photo: trip.cover_photo ?? null, ...world });
  const screen = await loadScreen(readSrc('app/trip-edit.tsx'), env, 'trip-edit.tsx', { extraModules: modules });
  screen.render();
  await screen.settle();
  return { env, w, screen, ...tools(screen, w), save: () => screen.press(env.t('tripEdit.button.save')) };
}

async function create({ limit = false, editThrowsOnce = false } = {}) {
  const env = await makeEnv({ screen: 'trip-edit', trip: tripRow(), plan: 'free' });
  env.React.useReducer = (reducer, init) => {
    const [value, set] = env.React.useState(init);
    return [value, (action) => set((v) => reducer(v, action))];
  };
  const { w, modules } = coverWorld(env);
  let id = 8;
  let throwing = editThrowsOnce;
  const useTrips = {
    activeTrip: null,
    hasAnyTripData: async () => true,
    createTrip: async () => (limit ? null : { id: (id += 1), color: null }),
    endCurrentAndCreateTrip: async () => ({ id: (id += 1), color: null }),
    editTrip: async () => { if (throwing) { throwing = false; throw new Error('write failed'); } return { ok: true }; },
  };
  const fxc = { autoRate: null, take: () => null, isFetching: () => false, busy: false, say: null, sayToken: 0, picked: null, notice: null, fetchButton: null, consent: null, reloadStored: async () => {}, discardPending: () => {} };
  const screen = await loadScreen(readSrc('app/trip-create.tsx').replace('@/hooks/use-fx-create-screen', '@/hooks/fx-create-stub'), env, 'trip-create.tsx', {
    extraModules: {
      ...modules,
      '@/hooks/use-trips': { useTrips: () => useTrips },
      '@/hooks/fx-create-stub': { useFxCreateScreen: () => fxc },
      '@/components/number-input-error': { NumberInputError: component('NumberInputError'), hasNumberInputError: () => false },
      '@/hooks/use-all-history': { useAllHistory: () => ({ tripMap: new Map(), loaded: true }) },
      '@/stores/settings-store': { useSettingsStore: (select) => select({ selectedCurrency: 'EUR' }) },
      '@/lib/home-currency-default': { saveHomeCurrency: async () => true },
      '@/lib/home-currency-default-core': { ...HOME_CORE, watchDefaultHomeLoad: (_load, dispatch) => { dispatch({ type: 'loaded' }); return () => {}; }, reduceHomeLoad: () => ({ loaded: true, home: 'JPY', chosen: null, source: 'legacy' }) },
      '@/utils/trip-create-core': CREATE_CORE,
      'react-native': { ...env.modules['react-native'], KeyboardAvoidingView: component('KeyboardAvoidingView') },
    },
  });
  screen.render();
  await screen.settle();
  return {
    env, w, screen, ...tools(screen, w),
    field: () => nodes(screen.tree, 'TripCoverField')[0].props,
    async submit() {
      screen.ui().inputs[0].onChangeText('旅');
      await screen.settle();
      screen.ui().inputs[1].onChangeText('170');
      await screen.settle();
      await screen.press(env.t('tripCreate.button.create'));
    },
  };
}

const titles = (env) => env.log.alerts.map((a) => a.title);

test('編集：選ぶのをやめたら下書きは変わらず、位置の画面も開かない。もう一度選べる', async () => {
  const a = await edit({ trip: tripRow(COVERED) });
  await a.do((c) => c.pick(PREVIEW));
  await a.do((c) => c.pick(PREVIEW));
  equal(a.w.picked, 2);
  equal(a.cover().draft.source.photo, 'trip-cover-old.jpg');
  deepEqual([a.env.log.router, a.env.log.alerts.length], [[], 0]);
});

test('編集：選べない写真は知らせて、もう一度選べる', async () => {
  const a = await edit();
  a.w.picks.push({ kind: 'failed', error: { key: 'proplus.attachments.error.fileTooLarge', maxMb: 10 } });
  await a.do((c) => c.pick(PREVIEW));
  deepEqual(a.env.log.alerts.map((x) => [x.title, x.message]), [[a.env.t('trip.cover.label'), a.env.t('proplus.attachments.error.fileTooLarge', { maxMb: 10 })]]);
  await a.do((c) => c.pick(PREVIEW));
  equal(a.w.picked, 2);
});

test('編集：位置の画面を開いている間は、続けて押しても 2 つ目を開かない。やめたら下書きは元のまま', async () => {
  const a = await edit({ trip: tripRow(COVERED) });
  await a.do((c) => { c.adjust(PREVIEW); c.adjust(PREVIEW); });
  deepEqual(a.env.log.router, [['push', '/trip-cover-position']]);
  a.w.focus.at(-1)();
  equal(SESSION.currentCoverPosition(), null);
  equal(a.cover().draft.x, 0.5);
});

test('編集：選ぶ → 位置 → 保存で、写してから 4 つの値を書く。順は旅行の行 → 色 → 表紙 → レート', async () => {
  const a = await edit({ trip: tripRow(COVERED) });
  await a.choose('new');
  nodes(a.screen.tree, 'TripColorField')[0].props.onChange('sand');
  await a.screen.settle();
  await a.save();
  equal(a.w.stored[0].uri, photo('new').uri);
  deepEqual(a.w.written.map((x) => [x.id, x.cover.photo, x.cover.x, x.cover.y, x.cover.scale, x.seen]), [[1, a.w.stored[0].name, 0.2, 0.8, 2, { edit: 1, color: 1, rate: 0 }]]);
  deepEqual(a.env.log.saveRate, [['USD', 150]]);
  ok(a.w.discarded.includes('file:///photos/trip-cover-old.jpg'), '前の写真を片付けに通していない');
  deepEqual(a.env.log.router, [['push', '/trip-cover-position'], 'back']);
});

test('編集：表紙に触らなければ何も書かない', async () => {
  const a = await edit({ trip: tripRow(COVERED) });
  await a.save();
  deepEqual([a.w.written, a.w.stored, a.w.discarded], [[], [], []]);
});

test('編集：外す → 元に戻すなら何も書かない。外す → 保存は null を書いて前の写真を片付ける', async () => {
  const a = await edit({ trip: tripRow(COVERED) });
  await a.do((c) => c.remove());
  deepEqual([a.cover().draft, a.cover().removed], [null, true]);
  await a.do((c) => c.undo());
  deepEqual([a.cover().draft.source.photo, a.cover().removed], ['trip-cover-old.jpg', false]);
  await a.save();
  deepEqual(a.w.written, []);

  const b = await edit({ trip: tripRow(COVERED) });
  await b.do((c) => c.remove());
  deepEqual(b.w.written, []);
  await b.save();
  deepEqual(b.w.written.map((x) => [x.id, x.cover]), [[1, null]]);
  deepEqual(b.w.discarded, ['file:///photos/trip-cover-old.jpg']);
});

test('編集：表紙だけが書けなくても、レートと戻るは続ける', async () => {
  const a = await edit({ writeOk: false });
  await a.choose('new');
  await a.save();
  deepEqual(a.env.log.saveRate, [['USD', 150]]);
  ok(titles(a.env).includes(a.env.t('trip.cover.label')));
  equal(a.env.log.router.at(-1), 'back');
});

test('編集：保存の後の段で止まって残った時、もう一度の保存で写し直さず、外して保存もできる', async () => {
  const a = await edit({ trip: tripRow({ is_active: 0 }), scn: { activeTripId: 2, activeTripRow: tripRow({ id: 2 }), trips: { switchBlocked: true } } });
  await a.choose('new');
  await a.screen.press(a.env.t('tripEdit.active.title'));
  await a.save();
  equal(a.env.log.router.includes('back'), false);
  await a.save();
  deepEqual([a.w.stored.length, a.w.written.length], [1, 1]);
  const name = a.w.stored[0].name;

  // 位置だけの直しは、同じファイルのまま
  await a.do((c) => c.adjust(PREVIEW));
  SESSION.deliverCoverPosition({ ...SESSION.currentCoverPosition().draft, x: 0.9 });
  await a.screen.settle();
  a.w.focus.at(-1)();
  await a.save();
  deepEqual([a.w.stored.length, a.w.written[1].cover.photo, a.w.written[1].cover.x], [1, name, 0.9]);

  await a.do((c) => c.remove());
  await a.save();
  deepEqual(a.w.written.map((x) => x.cover === null), [false, false, true]);
  // 保存した後は、消えた写真へ戻せない
  equal(a.cover().removed, false);
  deepEqual(a.w.removed, [], '画面に居る間は写しを消さない');
});

test('編集：列の無い DB では欄を出さず、何も書かない', async () => {
  const a = await edit({ supported: false });
  equal(a.cover().supported, false);
  await a.save();
  deepEqual(a.w.written, []);
});

test('画面を離れたら、選んだ写しを消す', async () => {
  const a = await edit();
  await a.choose('one');
  await a.choose('two');
  deepEqual(a.w.removed, []);
  a.env.rt.unmount();
  deepEqual(a.w.removed.sort(), [photo('one').uri, photo('two').uri]);
});

const deferred = () => {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
};

test('写真を読み込んでいる間に画面を離れたら、位置の画面を開かず写しを消す', async () => {
  const a = await edit();
  a.w.picks.push(photo('late'));
  const picking = a.cover().pick(PREVIEW);
  a.env.rt.unmount();
  await picking;
  deepEqual(a.env.log.router, []);
  deepEqual(a.w.removed, [photo('late').uri]);
});

test('編集：写真を読み込んでいる間は覆いを出し、保存しない（通貨を変えた後でも）', async () => {
  const a = await edit();
  const slow = deferred();
  a.w.picks.push(slow.promise);
  await a.screen.press('EUR');
  await a.screen.type(1, '160');
  const busy = () => nodes(a.screen.tree, 'TripCoverBusy')[0].props.cover.picking;
  equal(busy(), false);
  const picking = a.cover().pick(PREVIEW);
  await a.screen.settle();
  equal(busy(), true);
  await a.save();
  // 通貨を変えたので確認が出る。確認で進んでも書かない
  await a.screen.alertPress(1);
  deepEqual(a.env.log.editTrip, []);
  equal(a.cover().hold(), null);
  slow.resolve(photo('slow'));
  await picking;
  await a.screen.settle();
  equal(busy(), false);
  deepEqual(a.env.log.router, [['push', '/trip-cover-position']]);
  deepEqual(a.w.removed, []);
  // 読み込みが無ければ、同じ操作で保存する（上の 0 回が、ほかの理由で止まった物でない事）
  const b = await edit();
  await b.screen.press('EUR');
  await b.screen.type(1, '160');
  await b.save();
  await b.screen.alertPress(1);
  equal(b.env.log.editTrip.length, 1);
});

test('編集：位置を決めている間は保存しない。保存の間は表紙の操作を受けない', async () => {
  const a = await edit({ trip: tripRow(COVERED) });
  await a.do((c) => c.adjust(PREVIEW));
  equal(a.cover().hold(), null);
  await a.save();
  deepEqual(a.env.log.editTrip, []);
  a.w.focus.at(-1)();
  const release = a.cover().hold();
  equal(a.cover().hold(), null);
  await a.do(async (c) => { c.remove(); c.adjust(PREVIEW); await c.pick(PREVIEW); });
  deepEqual([a.cover().draft.source.photo, a.w.picked, a.env.log.router.length, a.cover().saving], ['trip-cover-old.jpg', 0, 1, true]);
  release();
  await a.screen.settle();
  equal(a.cover().saving, false);
});

test('編集：保存の途中で画面を離れても、写し終えるまで写しを残し、終わった後に消す', async () => {
  const row = deferred();
  const a = await edit({ scn: { trips: { editOutcome: row.promise } } });
  await a.choose('new');
  await a.save();
  a.env.rt.unmount();
  deepEqual([a.w.removed, a.w.stored], [[], []]);
  row.resolve({ ok: true });
  await a.screen.settle();
  deepEqual(a.w.stored.map((x) => x.uri), [photo('new').uri]);
  equal(a.w.written.length, 1);
  deepEqual(a.w.removed, [photo('new').uri]);
});

test('編集：保存の間は通貨の画面を開かない（保存の後の「戻る」で編集の画面が閉じる）', async () => {
  const row = deferred();
  const a = await edit({ scn: { trips: { editOutcome: row.promise } } });
  await a.save();
  await a.screen.press(a.env.t('currency.picker.more'));
  deepEqual(a.env.log.router, []);
  row.resolve({ ok: true });
  await a.screen.settle();
  deepEqual(a.env.log.router, ['back']);
});

test('編集：保存が失敗して残った後、もう一度の保存で表紙も書く', async () => {
  const failure = Promise.reject(new Error('write failed'));
  failure.catch(() => {});
  const trips = { editOutcome: failure };
  const a = await edit({ scn: { trips } });
  await a.choose('new');
  await a.save();
  deepEqual([a.w.written, a.cover().saving], [[], false]);
  trips.editOutcome = { ok: true };
  await a.save();
  equal(a.w.written.length, 1);
  equal(a.env.log.router.at(-1), 'back');
});

test('作成：写真を読み込んでいる間は作らず、覆いを出す', async () => {
  const a = await create();
  const slow = deferred();
  a.w.picks.push(slow.promise);
  const picking = a.cover().pick(PREVIEW);
  await a.screen.settle();
  equal(nodes(a.screen.tree, 'TripCoverBusy')[0].props.cover.picking, true);
  await a.submit();
  deepEqual(a.env.log.router, []);
  slow.resolve({ kind: 'canceled' });
  await picking;
  await a.screen.settle();
  await a.screen.press(a.env.t('tripCreate.button.create'));
  deepEqual(a.env.log.router, [['replace', '/trip-created']]);
});

test('作成：旅行が出来た後に写して書く', async () => {
  const a = await create();
  await a.choose('new');
  await a.submit();
  deepEqual(a.w.written.map((x) => [x.id, x.cover.photo, x.cover.scale]), [[9, a.w.stored[0].name, 2]]);
  deepEqual(a.env.log.router.at(-1), ['replace', '/trip-created']);
});

test('作成：無料の上限で作れない時は何も写さず下書きを残す。終了して作る時に写す', async () => {
  const a = await create({ limit: true });
  await a.choose('new');
  await a.submit();
  deepEqual([a.w.stored, a.w.written], [[], []]);
  equal(a.cover().draft.source.uri, photo('new').uri);
  nodes(a.screen.tree, 'TripLimitSheet')[0].props.onEndCurrent();
  await a.screen.settle();
  deepEqual(a.w.written.map((x) => x.id), [9]);
});

test('作成：1 回目が後の段で失敗して作り直した旅行にも、別の写しで表紙が付く', async () => {
  const a = await create({ editThrowsOnce: true });
  await a.choose('new');
  await a.submit();
  await a.screen.press(a.env.t('tripCreate.button.create'));
  deepEqual(a.w.written.map((x) => x.id), [9, 10]);
  equal(new Set(a.w.stored.map((x) => x.name)).size, 2);
});

test('作成：表紙が書けなくても旅行は作れて、知らせる', async () => {
  const a = await create();
  a.w.writeOk = false;
  await a.choose('new');
  await a.submit();
  ok(titles(a.env).includes(a.env.t('trip.cover.label')));
  deepEqual(a.env.log.router.at(-1), ['replace', '/trip-created']);
});
