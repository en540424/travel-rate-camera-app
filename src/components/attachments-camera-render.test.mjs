/**
 * PP-07 添付の「カメラで撮って追加」を画面で通す。画面・画像の追加の hook・判断の核は本物のソース、書き込みは本物の engine（偽のファイル）。
 * 偽の物は、端末のカメラ・許可の確認・断られた時の案内・ファイルだけ。実機のカメラ・許可の窓はここでは確かめられない。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { register } from 'node:module';
import { dirname, join, posix } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { h, host, load, render } from '../../tools/test-helpers/mini-render.mjs';

globalThis.__DEV__ = false;
register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const { DICTIONARIES } = await import('../i18n/dict/index.ts');
const { createTranslator } = await import('../i18n/i18n-core.ts');
const E = await import('../lib/proplus/proplus-engine-core.ts');
const C = await import('../lib/proplus/proplus-storage-core.ts');
const { EMPTY_PROPLUS_STATE_V2 } = await import('../lib/proplus/proplus-v2-core.ts');
const { createFakeEnv } = await import('../lib/proplus/proplus-fake-io.mjs');
const openedCore = await import('../lib/proplus/opened-trip-core.ts');
const { imageCopyPath, pickedImageCopyPath } = await import('../lib/proplus/attachments-file-core.ts');
const t = createTranslator(DICTIONARIES, 'ja');

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..');
const L = C.makeNativeLayout('file:///doc/');
const SHOT = 'file:///cache/ImagePicker/shot.jpg';
const PICKED = 'file:///cache/ImagePicker/lib.png';
const AT = '2026-12-01T00:00:00.000Z';
const EVENT = { id: 'e1', tripId: 1, kind: 'sightseeing', title: '予定の名前', startsLocal: '2026-12-28T10:00', endsLocal: null, tz: 'Asia/Tokyo', allDay: false, placeId: null, memo: '', createdAt: AT, updatedAt: AT, deletedAt: null };
const MIB = 1024 * 1024;

const TAKE = t('proplus.attachments.image.camera');
const PICK = t('proplus.attachments.image.pick');
const NOTE_LINE = t('proplus.attachments.image.cameraNote');

async function loadReal(path, stubs) {
  const modules = { ...stubs };
  for (const [, name] of readFileSync(join(SRC, path), 'utf8').matchAll(/^(?:import|export)\s+(?!type\b)[^;]*?from '([^']+)';/gm)) {
    if (name === 'react' || name in modules) continue;
    const base = name.startsWith('@/') ? name.slice(2) : posix.join(posix.dirname(path), name);
    const file = [`${base}.ts`, `${base}.tsx`, `${base}/index.ts`].find((f) => existsSync(join(SRC, f)));
    modules[name] = await import(pathToFileURL(join(SRC, file)).href);
  }
  return load(path, modules);
}

const settle = () => new Promise((r) => setTimeout(r, 0));
const flush = async () => { for (let i = 0; i < 8; i++) await settle(); };
/** 外から進める約束（カメラを開いている間を作る） */
const hold = () => { let open; const promise = new Promise((r) => { open = r; }); return { promise, open }; };

/** 画面を 1 枚描く。`d` を後から変えると、端末の返事が変わる */
async function screen(init = {}, params = { mode: 'image' }, os = 'ios') {
  const env = createFakeEnv();
  env.put(L.v2.main, JSON.stringify({ ...EMPTY_PROPLUS_STATE_V2, events: [EVENT], attachments: init.seed ?? [] }));
  env.put(PICKED, 'LIBDATA');
  let ids = 0;
  const engine = E.createProPlusEngine({
    io: env.io, kv: env.kv, layout: L, attachmentsEnabled: os !== 'web', now: () => new Date(env.ctl.nowMs), newId: () => `new-${++ids}`, getT: () => t,
    hooks: { removeProcessedOps: async () => {}, cancelNotifications: async () => {}, replaceProjection: async () => {}, clearWatchData: async () => {} },
  });
  await engine.load();
  engine.setAccess('full');
  const d = {
    permission: { granted: true, canAskAgain: true }, permissionError: false, shotText: 'JPEGDATA', reportedSize: undefined,
    canceled: false, launchError: false, cameraHold: null, focused: true,
    /** 小さくする部品：null は無い環境。`{ text, fail, hold }`。開いた画像は `width`×`height` */
    shrink: null, libAsset: {}, access: 'full', ...init,
  };
  const focusEffects = new Set();
  const inputs = new Map();
  const log = { asked: 0, launched: [], library: 0, denied: [], backs: 0, opened: [], saved: [], discarded: [] };
  const port = {
    open(uri) {
      log.opened.push(uri);
      return {
        async render() {
          if (d.shrink.hold) await d.shrink.hold;
          if (d.shrink.fail) throw new Error('shrink');
          return {
            width: 4032, height: 3024, release() {},
            async save(format, compress) {
              const out = `file:///cache/ImageManipulator/s${log.saved.push([format, compress])}.${format === 'png' ? 'png' : 'jpg'}`;
              env.put(out, d.shrink.text ?? 'SMALL');
              return out;
            },
          };
        },
        release() {},
      };
    },
    async size(uri) { return env.files.get(uri)?.text.length ?? null; },
    async discard(uri) {
      log.discarded.push(uri);
      const copy = imageCopyPath('file:///cache/', uri);
      if (copy !== null) env.files.delete(copy);
    },
  };
  const picker = {
    requestCameraPermissionsAsync: async () => {
      log.asked += 1;
      if (d.permissionError) throw new Error('permission');
      return d.permission;
    },
    launchCameraAsync: async (options) => {
      log.launched.push(options);
      if (d.cameraHold) await d.cameraHold;
      if (d.launchError) throw new Error('camera');
      if (d.canceled) return { canceled: true, assets: null };
      env.put(SHOT, d.shotText);
      return { canceled: false, assets: [{ uri: SHOT, mimeType: 'image/jpeg', fileName: 'shot.jpg', fileSize: d.reportedSize ?? d.shotText.length }] };
    },
    launchImageLibraryAsync: async () => { log.library += 1; return { canceled: false, assets: [{ uri: PICKED, mimeType: 'image/png', fileSize: 7, ...d.libAsset }] }; },
  };
  const buttons = new Map();
  const button = ({ title, onPress, disabled, loading }) => { buttons.set(title, { onPress, disabled: disabled === true, loading: loading === true }); return h('button', null, title); };
  const router = { push() {}, back: () => { log.backs += 1; }, replace: () => { log.backs += 1; } };
  const navigation = { isFocused: () => d.focused, getState: () => ({ index: 1 }) };
  const rn = { View: host('view'), ScrollView: host('scroll'), Platform: { OS: os } };
  const expoRouter = { router, useLocalSearchParams: () => params, useNavigation: () => navigation, useFocusEffect: (effect) => focusEffects.add(effect) };
  const hookStubs = {
    'expo-router': expoRouter,
    'react-native': rn,
    '@/hooks/use-trip-reader': { useTripReader: () => ({ readAllTrips: async () => [{ id: 1, name: '旅' }] }) },
    '@/i18n': { useT: () => t },
    '@/stores/proplus-store': { useProPlusStore: (pick) => pick({ addAttachmentFile: (req) => engine.addAttachmentFile(req), apply: (op) => engine.apply(op) }) },
    '@/stores/share-inbox-store': { consumeSharedItem() {} },
  };
  const imageAdd = await loadReal('hooks/use-attachment-image-add.ts', {
    ...hookStubs,
    'expo-image-picker': picker,
    '@/lib/camera-denied-alert': { showCameraDeniedAlert: (_t, canAskAgain) => log.denied.push(canAskAgain) },
    '@/lib/proplus/image-shrink-bridge': { imageShrinkBridge: () => (d.shrink === null ? null : port) },
    '@/lib/proplus/attachment-share': {
      removePickedImageCopy: async (uri) => {
        const copy = pickedImageCopyPath('file:///cache/', uri);
        if (copy !== null) env.files.delete(copy);
      },
    },
  });
  const state = () => engine.getState();
  const Screen = (await loadReal(`app/proplus/attachments-add.tsx`, {
    '@/components/domain/FeatureHead': { FeatureBand: ({ text }) => h('band', null, text), FeatureCard: ({ title, children }) => h('head-card', null, h('text', null, title), children), FeatureTile: () => null },
    ...hookStubs,
    '@/components/themed-text': { ThemedText: host('text') },
    '@/components/proplus/no-trip-guide': { NoTripGuide: () => null },
    '@/components/proplus/proplus-ui': { pp: {}, AccessNotice: () => null, Notice: host('text'), ProPlusError: host('text') },
    '@/components/ui/FormInput': { FormInput: (p) => { inputs.set(p.accessibilityLabel, p); return h('field', null, p.value); } },
    '@/components/ui/GhostButton': { GhostButton: button },
    '@/components/ui/PrimaryButton': { PrimaryButton: button },
    '@/components/ui/KeyboardDoneBar': { KeyboardDoneBar: () => null },
    '@/hooks/use-apply-flow': await loadReal('hooks/use-apply-flow.ts', hookStubs),
    '@/hooks/use-attachment-image-add': imageAdd,
    '@/hooks/use-attachment-document-add': { documentAddAvailable: () => false, useAttachmentDocumentAdd: () => ({ busy: false, errors: [], pick() {}, add() {}, release() {} }) },
    '@/hooks/use-opened-trip': { useOpenedTrip: () => d.loaded ?? openedCore.OPENED_TRIP_IDLE },
    '@/hooks/use-proplus': { useNoContract: () => false, useProPlusAccess: () => d.access, useProPlusData: () => ({ ...state() }) },
    '@/stores/trip-store': { useTripStore: (pick) => pick({ activeTrip: { id: 1, name: '旅', ended_at: null } }) },
    '@/utils/format': { formatDisplayNumberText: (x) => x },
  })).default;
  const r = await render(h(Screen, {}));
  return {
    d, log, env, engine, buttons,
    words: () => r.text(),
    inputs,
    rerender: () => r.rerender(h(Screen, {})),
    /** 画面が前面でなくなる（hook が渡した後始末を呼ぶ） */
    blur: () => r.act(async () => { for (const effect of [...focusEffects]) effect()?.(); await flush(); }),
    rows: () => state().data.attachments.filter((a) => a.deletedAt === null),
    placed: () => [...env.files.keys()].filter((k) => k.startsWith(L.attachmentsDir)),
    copies: () => [...env.files.keys()].filter((k) => k.startsWith('file:///cache/ImageManipulator/')),
    tap: (title) => r.act(async () => { buttons.get(title).onPress(); await flush(); }),
    act: (fn) => r.act(async () => { await fn(); await flush(); }),
  };
}

test('撮る：許可を聞く → 撮る（部品が無い環境：0.8・編集なし・画像だけ。小さくせずに保存）→ 添付が 1 件増えて戻る。写真を選ぶ窓は開かない', async () => {
  const v = await screen();
  ok(v.words().includes(NOTE_LINE));
  await v.tap(TAKE);
  deepEqual(v.log.launched, [{ mediaTypes: ['images'], allowsEditing: false, quality: 0.8 }]);
  deepEqual([v.log.asked, v.log.library, v.log.backs], [1, 0, 1]);
  deepEqual(v.rows().map((a) => [a.kind, a.title, a.owner, a.mime, a.byteSize]), [['image', t('proplus.attachments.image.defaultTitle'), { type: 'trip' }, 'image/jpeg', 8]]);
});

test('持ち主つき（予定）の画面で撮ると、その予定に付く', async () => {
  const v = await screen({}, { mode: 'image', owner: 'event:e1', tripId: '1' });
  await v.tap(TAKE);
  deepEqual(v.rows().map((a) => a.owner), [{ type: 'event', id: 'e1' }]);
});

test('部品の言う大きさ（Android は圧縮する前の元の大きさ）では断らない。置いたファイルが小さければ保存する', async () => {
  const v = await screen({ reportedSize: 40 * MIB });
  await v.tap(TAKE);
  deepEqual(v.rows().map((a) => a.byteSize), [8]);
});

test('置いたファイルが 10MB を超える時は断り、ファイルを残さない（部品が小さい値を言っても）', async () => {
  const v = await screen({ shotText: 'x'.repeat(10 * MIB + 1), reportedSize: 100 });
  await v.tap(TAKE);
  deepEqual([v.rows().length, v.placed().length, v.log.backs], [0, 0, 0]);
  ok(v.words().includes(t('proplus.attachments.error.fileTooLarge', { maxMb: 10 })), v.words());
});

for (const canAskAgain of [true, false]) {
  test(`許可を断る（もう一度聞ける＝${canAskAgain}）：案内だけ。失敗の文を重ねず、忙しい印も残さない。写真を選ぶ方は動く`, async () => {
    const v = await screen({ permission: { granted: false, canAskAgain } });
    await v.tap(TAKE);
    deepEqual(v.log.denied, [canAskAgain]);
    deepEqual([v.log.launched.length, v.rows().length, v.log.backs], [0, 0, 0]);
    ok(!v.words().includes(t('proplus.attachments.error.pickFailed')) && !v.words().includes(t('proplus.error.saveFailed')), v.words());
    for (const title of [TAKE, PICK]) deepEqual([v.buttons.get(title).disabled, v.buttons.get(title).loading], [false, false], title);
    await v.tap(PICK);
    deepEqual([v.log.library, v.rows().length], [1, 1]);
  });
}

test('撮るのをやめる：画面に残る・何も保存しない・失敗の文を出さない・もう一度押せる', async () => {
  const v = await screen({ canceled: true });
  await v.tap(TAKE);
  deepEqual([v.rows().length, v.log.backs], [0, 0]);
  ok(!v.words().includes(t('proplus.attachments.error.pickFailed')), v.words());
  v.d.canceled = false;
  await v.tap(TAKE);
  equal(v.rows().length, 1);
});

for (const [name, init] of [['許可の確認が投げる', { permissionError: true }], ['カメラを開けない', { launchError: true }]]) {
  test(`${name}：失敗の文を出して残る。押せる状態へ戻る`, async () => {
    const v = await screen(init);
    await v.tap(TAKE);
    ok(v.words().includes(t('proplus.attachments.error.pickFailed')), v.words());
    deepEqual([v.rows().length, v.log.backs, v.buttons.get(TAKE).disabled], [0, 0, false]);
  });
}

test('二重の押下：撮っている間は、撮る・選ぶのどちらを押しても何も起きない。回る印は押した方だけ', async () => {
  const camera = hold();
  const v = await screen({ cameraHold: camera.promise });
  const take = v.buttons.get(TAKE).onPress;
  const pick = v.buttons.get(PICK).onPress;
  await v.act(() => { take(); take(); pick(); });
  deepEqual([v.log.asked, v.log.launched.length, v.log.library], [1, 1, 0]);
  deepEqual([v.buttons.get(TAKE).disabled, v.buttons.get(PICK).disabled], [true, true]);
  deepEqual([v.buttons.get(TAKE).loading, v.buttons.get(PICK).loading], [true, false]);
  await v.act(() => { camera.open(); });
  equal(v.rows().length, 1);
});

test('選んでいる側の回る印は、撮った後に選び直しても「写真を選んで追加」に出る', async () => {
  const v = await screen({ canceled: true });
  await v.tap(TAKE);
  const library = hold();
  const real = v.engine.addAttachmentFile.bind(v.engine);
  v.engine.addAttachmentFile = async (req) => { await library.promise; return real(req); };
  await v.tap(PICK);
  deepEqual([v.buttons.get(TAKE).loading, v.buttons.get(PICK).loading], [false, true]);
  await v.act(() => { library.open(); });
});

test('撮っている間に旅行が消えたら、保存せず理由を出す', async () => {
  const camera = hold();
  const v = await screen({ cameraHold: camera.promise });
  await v.tap(TAKE);
  await v.act(async () => { deepEqual(await v.engine.purgeTrip(1, async () => ({ kind: 'ok', records: [] })), { status: 'done' }); });
  await v.act(() => { camera.open(); });
  deepEqual([v.rows().length, v.placed().length, v.log.backs], [0, 0, 0]);
  ok(v.words().includes(t('proplus.error.tripGone')), v.words());
});

test('撮っている間に契約が切れたら、保存せずファイルも置かない', async () => {
  const camera = hold();
  const v = await screen({ cameraHold: camera.promise });
  await v.tap(TAKE);
  v.engine.setAccess('read_only');
  await v.act(() => { camera.open(); });
  deepEqual([v.rows().length, v.placed().length, v.log.backs], [0, 0, 0]);
});

test('撮るボタンと「写真」アプリの説明は、画像の追加の端末の画面だけ（Web・URL の追加には出さない）', async () => {
  const web = await screen({}, { mode: 'image' }, 'web');
  ok(web.buttons.has(PICK) && !web.buttons.has(TAKE));
  ok(!web.words().includes(NOTE_LINE));
  const url = await screen({}, { mode: 'url' });
  ok(!url.buttons.has(TAKE) && !url.words().includes(NOTE_LINE));
  const android = await screen({}, { mode: 'image' }, 'android');
  ok(android.buttons.has(TAKE));
});

test('撮っている間に画面が前面でなくなったら、保存はして、戻る操作はしない（選ぶ時と同じ）', async () => {
  const camera = hold();
  const v = await screen({ cameraHold: camera.promise });
  await v.tap(TAKE);
  v.d.focused = false;
  await v.act(() => { camera.open(); });
  deepEqual([v.rows().length, v.log.backs], [1, 0]);
});

// ─── 保存の前に小さくする（PP-07） ──────────────────────────────────────────────

const onlyRow = (v) => v.rows().map((a) => [a.mime, a.byteSize, a.relPath.split('.').pop()]);

test('部品が在る：撮る時は 1（圧縮は保存の前の 1 回だけ 0.9）。小さくした写しを保存し、作った写しと撮った写しは消す', async () => {
  const v = await screen({ shrink: {} });
  await v.tap(TAKE);
  deepEqual(v.log.launched, [{ mediaTypes: ['images'], allowsEditing: false, quality: 1 }]);
  deepEqual([v.log.opened, v.log.saved], [[SHOT], [['jpeg', 0.9]]]);
  deepEqual(onlyRow(v), [['image/jpeg', 5, 'jpg']]);
  deepEqual([v.copies(), v.log.discarded.length, v.env.files.has(SHOT), v.log.backs], [[], 1, false, 1]);
});

test('選ぶ：HEIC は JPEG の名前と形で保存する。40MB と申告された写真も、縮んで入れば保存する', async () => {
  const v = await screen({ shrink: {}, libAsset: { mimeType: 'image/heic', fileSize: 40 * MIB, width: 3024, height: 4032 } });
  await v.tap(PICK);
  deepEqual(onlyRow(v), [['image/jpeg', 5, 'jpg']]);
  deepEqual(v.copies(), []);
});

test('部品が無い時・小さくするのに失敗した時：元のまま保存する。10MB を超える物は今までどおり断る', async () => {
  for (const shrink of [null, { fail: true }]) {
    const ok1 = await screen({ shrink });
    await ok1.tap(PICK);
    deepEqual(onlyRow(ok1), [['image/png', 7, 'png']]);
    const big = await screen({ shrink, libAsset: { fileSize: 40 * MIB } });
    await big.tap(PICK);
    deepEqual([big.rows().length, big.placed().length, big.log.backs], [0, 0, 0]);
    ok(big.words().includes(t('proplus.attachments.error.fileTooLarge', { maxMb: 10 })), big.words());
  }
});

test('小さくしても 10MB を超える時は断り、置いた物も写しも残さない', async () => {
  const big = 'x'.repeat(10 * MIB + 1);
  const v = await screen({ shrink: { text: big }, shotText: big });
  await v.tap(TAKE);
  deepEqual([v.rows().length, v.placed().length, v.copies().length, v.log.backs], [0, 0, 0, 0]);
  ok(v.words().includes(t('proplus.attachments.error.fileTooLarge', { maxMb: 10 })), v.words());
});

test('保存が失敗しても写しを消す', async () => {
  const v = await screen({ shrink: {} });
  v.engine.addAttachmentFile = async () => { throw new Error('x'); };
  await v.tap(TAKE);
  deepEqual([v.copies(), v.log.discarded.length, v.log.backs], [[], 1, 0]);
  ok(v.words().includes(t('proplus.error.saveFailed')), v.words());
});

for (const [name, lose, want] of [
  ['契約が切れた', async (v) => v.engine.setAccess('read_only'), [0, 0]],
  ['旅行が消えた', async (v) => { deepEqual(await v.engine.purgeTrip(1, async () => ({ kind: 'ok', records: [] })), { status: 'done' }); }, [0, 0]],
  ['画面が前面でなくなった', async (v) => { v.d.focused = false; }, [1, 0]],
]) {
  test(`小さくしている間に${name}：engine の守りはそのまま効き、写しは残さない。二重の押下も効かない`, async () => {
    const wait = hold();
    const v = await screen({ shrink: { hold: wait.promise } });
    await v.tap(TAKE);
    await v.tap(TAKE);
    await v.act(() => lose(v));
    await v.act(() => { wait.open(); });
    deepEqual([v.rows().length, v.log.backs], want);
    deepEqual([v.copies().length, v.placed().length, v.log.launched.length], [0, want[0], 1]);
  });
}

const row = (n, over = {}) => ({ id: `a${n}`, tripId: 1, owner: { type: 'trip' }, kind: 'image', title: `添付${n}`, relPath: `attachments/a${n}.jpg`, mime: 'image/jpeg', byteSize: 1, createdAt: AT, updatedAt: AT, deletedAt: null, ...over });

for (const [name, seed, message] of [
  ['5 個に達している', [1, 2, 3, 4, 5].map((n) => row(n)), () => t('proplus.attachments.limit.count', { max: 5 })],
  ['旅行の合計の上限に達している', [row(1, { owner: { type: 'event', id: 'e1' }, byteSize: 100 * MIB })], () => t('proplus.attachments.limit.total', { maxMb: 100 })],
]) {
  test(`${name}：カメラも写真の窓も開かず、許可も聞かない。上限の文を出す`, async () => {
    const v = await screen({ seed, shrink: {} });
    ok(v.words().includes(message()), v.words());
    deepEqual([v.buttons.get(TAKE).disabled, v.buttons.get(PICK).disabled], [true, true]);
    await v.tap(TAKE);
    await v.tap(PICK);
    deepEqual([v.log.asked, v.log.launched.length, v.log.library], [0, 0, 0]);
  });
}

// ─── 撮ったのに足せなかった 1 枚・残りの確かめ・写しの片付け ─────────────────────────

const AGAIN = t('proplus.attachments.image.retry');
const shown = (v) => v.words().includes(AGAIN);
const bigShot = 'x'.repeat(10 * MIB + 1);

test('旅行の合計の残りが 3MB 未満：カメラは開かず、許可も聞かず、合計の上限の文。写真を選ぶ方は今のまま', async () => {
  const seed = [row(1, { owner: { type: 'event', id: 'e1' }, byteSize: 100 * MIB - 3 * MIB + 1 })];
  const v = await screen({ seed });
  ok(v.words().includes(t('proplus.attachments.image.cameraSpace', { maxMb: 100 })), v.words());
  ok(!v.words().includes(t('proplus.attachments.error.tripTotalTooLarge', { maxMb: 100 })), v.words());
  deepEqual([v.buttons.get(TAKE).disabled, v.buttons.get(PICK).disabled], [true, false]);
  await v.tap(TAKE);
  deepEqual([v.log.asked, v.log.launched.length], [0, 0]);
  await v.tap(PICK);
  equal(v.log.library, 1);
  const enough = await screen({ seed: [row(1, { owner: { type: 'event', id: 'e1' }, byteSize: 100 * MIB - 3 * MIB })] });
  await enough.tap(TAKE);
  equal(enough.log.launched.length, 1);
});

for (const [name, init, fix] of [
  ['10MB を超える', { shotText: bigShot }, async (v) => v.env.put(SHOT, 'SMALL')],
  ['保存の失敗', {}, async (v) => { delete v.engine.addAttachmentFile; }],
]) {
  test(`撮った後の失敗（${name}）：撮った写真を残し、撮らずにもう一度追加できる。足せたら写しを消し、ボタンも消える`, async () => {
    const v = await screen(init);
    const real = v.engine.addAttachmentFile;
    if (name === '保存の失敗') v.engine.addAttachmentFile = async () => ({ ok: false, reason: 'save', errors: [t('proplus.error.saveFailed')] });
    ok(!shown(v));
    await v.tap(TAKE);
    deepEqual([v.rows().length, shown(v), v.env.files.has(SHOT)], [0, true, true]);
    await fix(v);
    if (name === '保存の失敗') v.engine.addAttachmentFile = real;
    await v.tap(AGAIN);
    deepEqual([v.rows().length, v.log.launched.length, v.log.asked], [1, 1, 1]);
    deepEqual([v.env.files.has(SHOT), shown(v), v.log.backs], [false, false, 1]);
  });
}

test('もう一度追加がまた失敗しても残る。その間は撮る・選ぶは押せず、回る印はもう一度追加の時に選ぶ側へ出ない', async () => {
  const v = await screen({ shotText: bigShot });
  await v.tap(TAKE);
  const wait = hold();
  const real = v.engine.addAttachmentFile;
  v.engine.addAttachmentFile = async (req) => { await wait.promise; return real(req); };
  await v.tap(AGAIN);
  deepEqual([v.buttons.get(TAKE).loading, v.buttons.get(PICK).loading, v.buttons.get(AGAIN).disabled], [false, false, true]);
  await v.act(() => { wait.open(); });
  deepEqual([shown(v), v.env.files.has(SHOT)], [true, true]);
});

test('契約が切れて断られた 1 枚も残る：切れている間はフォームを畳まず、撮る・もう一度のボタンと撮影の説明は出さない。戻れば追加できる', async () => {
  const camera = hold();
  const v = await screen({ cameraHold: camera.promise });
  await v.tap(TAKE);
  v.engine.setAccess('read_only');
  v.d.access = 'read_only';
  await v.act(() => { camera.open(); });
  v.inputs.clear();
  await v.rerender();
  ok(v.inputs.size > 0, 'フォームは畳まない');
  for (const hidden of [TAKE, AGAIN, NOTE_LINE]) ok(!v.words().includes(hidden), `${hidden}: ${v.words()}`);
  v.engine.setAccess('full');
  v.d.access = 'full';
  await v.rerender();
  await v.tap(AGAIN);
  equal(v.rows().length, 1);
});

test('契約が切れて残した下書き（題を打った後）にも、撮るボタンと撮影の説明を出さない', async () => {
  const v = await screen();
  await v.act(() => { v.inputs.get(t('proplus.notes.field.title')).onChangeText('打った題'); });
  ok(v.words().includes(TAKE) && v.words().includes(NOTE_LINE));
  v.d.access = 'read_only';
  await v.rerender();
  ok(v.words().includes('打った題'), v.words());
  ok(!v.words().includes(TAKE) && !v.words().includes(NOTE_LINE), v.words());
});

test('残した 1 枚：画面が前面でなくなっても残る（戻って追加できる）。別の写真を足せたら捨てる', async () => {
  const left = await screen({ shotText: bigShot });
  await left.tap(TAKE);
  await left.blur();
  await left.rerender();
  ok(shown(left));
  const other = await screen({ shotText: bigShot });
  await other.tap(TAKE);
  await other.tap(PICK);
  deepEqual([other.rows().length, shown(other), other.env.files.has(SHOT)], [1, false, true]);
});

test('経路の持ち主・旅行が変わった画面では、撮った 1 枚のボタンを出さず、足さない。戻れば出る', async () => {
  const params = { mode: 'image', owner: 'event:e1', tripId: '1' };
  const v = await screen({ shotText: bigShot }, params);
  await v.tap(TAKE);
  ok(shown(v));
  delete params.owner;
  await v.rerender();
  ok(v.words().includes(TAKE) && !shown(v), v.words());
  params.tripId = '2';
  v.d.loaded = { status: 'ready', trip: { id: 2, name: '次の旅', ended: false } };
  await v.rerender();
  ok(v.words().includes(TAKE) && !shown(v), v.words());
  equal(v.rows().length, 0);
  params.owner = 'event:e1';
  params.tripId = '1';
  await v.rerender();
  ok(shown(v));
});

test('書けなくなった画面を畳まないのは、撮った時と同じ持ち主・旅行の写真の追加の時だけ', async () => {
  const params = { mode: 'image', owner: 'event:e1', tripId: '1' };
  const v = await screen({ shotText: bigShot }, params);
  await v.tap(TAKE);
  v.engine.setAccess('read_only');
  v.d.access = 'read_only';
  const formShown = async () => { v.inputs.clear(); await v.rerender(); return v.inputs.size > 0; };
  equal(await formShown(), true);
  params.mode = 'url';
  equal(await formShown(), false);
  params.mode = 'image';
  delete params.owner;
  equal(await formShown(), false);
  params.owner = 'event:e1';
  equal(await formShown(), true);
});

test('撮り直し：撮るのをやめた時は前の 1 枚が残る。撮り直して足せなければ入れ替わり、足せれば消える', async () => {
  const v = await screen({ shotText: bigShot });
  await v.tap(TAKE);
  v.d.canceled = true;
  await v.tap(TAKE);
  ok(shown(v));
  v.d.canceled = false;
  v.d.shotText = 'SMALL';
  await v.tap(TAKE);
  deepEqual([v.rows().length, shown(v)], [1, false]);
});

test('前面でない間に足せなかった 1 枚も持つ。写真を選んで足せなかった時は、やり直しのボタンを出さず、写しも残す', async () => {
  const camera = hold();
  const away = await screen({ cameraHold: camera.promise, shotText: bigShot });
  await away.tap(TAKE);
  away.d.focused = false;
  await away.act(() => { camera.open(); });
  ok(shown(away));
  const lib = await screen({ libAsset: { fileSize: 40 * MIB } });
  await lib.tap(PICK);
  deepEqual([shown(lib), lib.env.files.has(PICKED)], [false, true]);
});

test('選んで足せた後は、受け取ったその 1 つの写しだけを消す（小さくした時も元の写し）。ほかの写しは残す', async () => {
  for (const shrink of [null, {}]) {
    const v = await screen({ shrink });
    v.env.put('file:///cache/ImagePicker/other.jpg', 'o');
    await v.tap(PICK);
    deepEqual([v.rows().length, v.env.files.has(PICKED), v.env.files.has('file:///cache/ImagePicker/other.jpg')], [1, false, true]);
  }
});

