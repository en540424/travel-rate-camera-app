/**
 * PP-07 添付の PDF・ファイルを画面で通す：選ぶ → 追加 → 一覧 → 詳細 → 開く → 消す。画面・hook・部品の有無の判断は本物のソース、書き込みは本物の engine（偽のファイル）。
 * 偽の物は、端末の部品（選ぶ・共有の窓）とファイルだけ。部品が無い時に、一覧と追加の画面が今と同じ事も見る。
 */
/* global Buffer */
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
const F = await import('../lib/proplus/attachments-file-core.ts');
const A = await import('../lib/proplus/attachment-files.ts');
const { EMPTY_PROPLUS_STATE_V2 } = await import('../lib/proplus/proplus-v2-core.ts');
const { createFakeEnv } = await import('../lib/proplus/proplus-fake-io.mjs');
const openedCore = await import('../lib/proplus/opened-trip-core.ts');
const t = createTranslator(DICTIONARIES, 'ja');

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..');
const L = C.makeNativeLayout('file:///doc/');
const COPIES = 'file:///cache/DocumentPicker/';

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

/** 端末 1 台分。`native: false` はファイルの部品の無い開発用アプリ。`viewer: true` は PDF を中で見る部品の在る組み立て */
async function device({ native = true, viewer = false } = {}) {
  const env = createFakeEnv();
  env.put(L.v2.main, JSON.stringify(EMPTY_PROPLUS_STATE_V2));
  let ids = 0;
  const engine = E.createProPlusEngine({
    io: env.io, kv: env.kv, layout: L, attachmentsEnabled: true, now: () => new Date(env.ctl.nowMs), newId: () => `new-${++ids}`, getT: () => t,
    hooks: { removeProcessedOps: async () => {}, cancelNotifications: async () => {}, replaceProjection: async () => {}, clearWatchData: async () => {} },
  });
  await engine.load();
  engine.setAccess('full');
  let n = 0;
  const d = { env, engine, access: 'full', shared: [], picks: 0, next: { name: '予約.pdf', text: '%PDF-1.7' }, pickHold: null, addHold: null };
  const port = {
    cacheRoot: 'file:///cache/',
    async pick() {
      d.picks += 1;
      if (d.pickHold) await d.pickHold;
      if (d.next.cancel) return { canceled: true, assets: null };
      const uri = `${COPIES}c${++n}`;
      env.put(uri, d.next.text);
      return { canceled: false, assets: [{ uri, name: d.next.name, size: d.next.text.length, mimeType: d.next.mime }] };
    },
    stat: (uri) => env.io.stat(uri),
    readHeadBase64: async (uri) => Buffer.from(env.files.get(uri).text.slice(0, 5)).toString('base64'),
    remove: async (uri) => { env.files.delete(uri); },
    list: (dir) => env.io.listDir(dir),
  };
  d.bridge = native ? { port, keeper: F.createCopyKeeper(port) } : null;
  d.viewed = [];
  d.viewHold = null;
  d.viewFails = false;
  d.preview = viewer ? async (uri, title) => { d.viewed.push([uri, title]); if (d.viewHold) await d.viewHold; if (d.viewFails) throw new Error('x'); } : null;
  d.copies = () => [...env.files.keys()].filter((k) => k.startsWith(COPIES));
  d.stored = () => [...env.files.keys()].filter((k) => k.startsWith(L.attachmentsDir));
  d.rows = () => engine.getState().data.attachments.filter((a) => a.deletedAt === null);
  return d;
}

/** 画面を 1 枚描く */
async function screen(d, file, params = {}) {
  const inputs = new Map();
  const buttons = new Map();
  const rows = [];
  const pushes = [];
  const backs = [];
  const alerts = [];
  const buttonOf = (kind) => ({ title, onPress, disabled, style }) => { buttons.set(title, { kind, onPress, disabled: disabled === true, style }); return h('button', null, title); };
  const router = { push: (x) => pushes.push(x), back: () => backs.push(1), replace: () => backs.push(1) };
  const navigation = { isFocused: () => true, getState: () => ({ index: 1 }) };
  const styles = [];
  const tokens = [];
  const View = ({ children, style }) => { if (Array.isArray(style)) styles.push(style); return h('view', null, children); };
  const rn = { View, ScrollView: host('scroll'), Alert: { alert: (...a) => alerts.push(a) }, Linking: {} };
  const expoRouter = { router, useLocalSearchParams: () => params, useNavigation: () => navigation, useFocusEffect() {} };
  const state = () => engine();
  const engine = () => d.engine.getState();
  const useProPlusStore = (pick) => pick({ addAttachmentFile: async (req) => { if (d.addHold) await d.addHold; return d.engine.addAttachmentFile(req); }, apply: (op) => d.engine.apply(op) });
  const hookStubs = {
    'expo-router': expoRouter,
    'react-native': rn,
    '@/hooks/use-trip-reader': { useTripReader: () => ({ readAllTrips: async () => [{ id: 1, name: '旅' }] }) },
    '@/i18n': { useT: () => t },
    '@/stores/proplus-store': { useProPlusStore },
    '@/stores/share-inbox-store': { consumeSharedItem() {} },
  };
  const documentAdd = await loadReal('hooks/use-attachment-document-add.ts', { ...hookStubs, '@/lib/proplus/document-picker-bridge': { documentPickerBridge: () => d.bridge } });
  const openFile = await loadReal('hooks/use-open-attachment-file.ts', {
    ...hookStubs,
    '@/lib/proplus/pdf-preview-bridge': { pdfPreviewBridge: () => d.preview },
    '@/lib/proplus/attachment-share': {
      attachmentShareDeps: {
        exists: async (uri) => d.env.files.has(uri), isAvailable: async () => true, share: async (uri, title) => { d.shared.push([uri, title]); },
        cacheRoot: async () => 'file:///cache/',
        remove: async (uri) => { for (const k of [...d.env.files.keys()]) if (k === uri || k.startsWith(`${uri}/`)) d.env.files.delete(k); },
        makeDirectory: async () => {},
        copy: async (from, to) => { d.env.put(to, d.env.files.get(from).text); },
      },
    },
  });
  const Screen = (await loadReal(`app/proplus/${file}.tsx`, {
    '@/components/domain/FeatureHead': { FeatureBand: ({ text }) => h('band', null, text), FeatureCard: ({ title, children }) => h('head-card', null, h('text', null, title), children), FeatureTile: () => null },
    ...hookStubs,
    'expo-image': { Image: () => h('text', null, 'IMAGE') },
    '@/components/themed-text': { ThemedText: host('text') },
    '@/components/proplus/no-trip-guide': { NoTripGuide: () => null },
    '@/components/proplus/proplus-ui': {
      pp: {}, AccessNotice: () => null, Notice: host('text'),
      // `token` は失敗の回数（同じ文をもう一度読み上げる鍵）
      ProPlusError: ({ token, children }) => { if (typeof token === 'number') tokens.push(token); return h('text', null, children); },
      joinSubParts: (parts) => parts.filter(Boolean).join(' / '),
      Row: ({ title, sub, onPress }) => { rows.push({ title, sub, onPress }); return h('row', null, `${title}:${sub}`); },
    },
    '@/components/ui/FormInput': { FormInput: (p) => { inputs.set(p.accessibilityLabel, p); return h('field', null, p.value); } },
    '@/components/ui/GhostButton': { GhostButton: buttonOf('ghost') },
    '@/components/ui/PrimaryButton': { PrimaryButton: buttonOf('primary') },
    '@/components/ui/KeyboardDoneBar': { KeyboardDoneBar: () => null },
    '@/components/ui/EmptyState': { EmptyState: ({ title, body }) => h('text', null, `${title} ${body}`) },
    '@/components/ui/SectionCard': { SectionCard: host('card') },
    '@/hooks/attachment-file-uri': { attachmentFileUri: (rel) => (rel === null ? null : A.resolveAttachmentAbsPath(L, rel)) },
    '@/hooks/use-all-trip-names': { useAllTripNames: () => ({ status: 'ready', trips: [] }) },
    '@/hooks/use-apply-flow': await loadReal('hooks/use-apply-flow.ts', hookStubs),
    '@/hooks/use-attachment-image-add': { cameraAddAvailable: () => false, useAttachmentImageAdd: () => ({ keptKey: null, busy: false, errors: [], add() {} }) },
    '@/hooks/use-attachment-document-add': documentAdd,
    '@/hooks/use-open-attachment-file': openFile,
    '@/hooks/use-open-attachment-url': { useOpenAttachmentUrl: () => ({ error: null, failures: 0, open() {} }) },
    '@/hooks/use-opened-trip': { useOpenedTrip: () => openedCore.OPENED_TRIP_IDLE },
    '@/hooks/use-proplus': { useNoContract: () => d.access !== 'full', useProPlusAccess: () => d.access, useProPlusData: () => ({ ...state() }) },
    '@/hooks/use-stack-when-wrapped': { useStackWhenWrapped: (titles) => { d.stackTitles = titles; return { rowStyle: { alignItems: 'flex-start' }, buttonStyle: (s) => s, onTitleLayout() {} }; } },
    '@/stores/trip-store': { useTripStore: (pick) => pick({ activeTrip: { id: 1, name: '旅', ended_at: null } }) },
    '@/utils/format': { formatDisplayNumberText: (x) => x },
  })).default;
  let n = 0;
  const r = await render(h(Screen, { n }));
  return {
    r, inputs, buttons, rows, pushes, backs, alerts, params, styles, tokens,
    words: () => r.text(),
    async rerender() { buttons.clear(); inputs.clear(); rows.length = 0; styles.length = 0; n += 1; await r.rerender(h(Screen, { n })); },
    press: (title) => r.act(async () => { buttons.get(title).onPress(); await flush(); }),
    type: (label, text) => r.act(() => inputs.get(label).onChangeText(text)),
    async unmount() { await r.unmount(); await flush(); },
  };
}

const TITLE = t('proplus.notes.field.title');
const PICK = t('proplus.attachments.file.pick');
const REPICK = t('proplus.attachments.file.repick');
const ADD = t('proplus.ui.add');
const ADD_FILE = t('proplus.attachments.add.file');
const OPEN = t('proplus.attachments.detail.openFile');
const VIEW = t('proplus.attachments.detail.viewPdf');
const DELETE = t('proplus.attachments.delete.button');
/** 選んだ物の行（名前・種類・大きさ） */
const chosenLine = (name, kind) => t('proplus.ui.listJoin', { a: name, b: t('proplus.ui.listJoin', { a: t(`proplus.attachments.kind.${kind}`), b: t('proplus.attachments.row.size', { mb: '0.1' }) }) });

test('選ぶ → 追加 → 一覧 → 詳細 → 開く → 消す。cache の写しは追加の後に残らない', async () => {
  const d = await device();
  const list = await screen(d, 'attachments');
  await list.press(ADD_FILE);
  deepEqual(list.pushes, [{ pathname: '/proplus/attachments-add', params: { mode: 'file' } }]);

  const add = await screen(d, 'attachments-add', { mode: 'file' });
  ok(!add.buttons.has(ADD), '選ぶ前は追加のボタンが無い');
  await add.press(PICK);
  equal(add.inputs.get(TITLE).value, '予約.pdf');
  ok(add.words().includes(chosenLine('予約.pdf', 'pdf')), add.words());
  equal(d.copies().length, 1);
  equal(d.rows().length, 0, '選んだだけでは保存しない');
  await add.press(ADD);
  deepEqual(d.rows().map((a) => [a.kind, a.title, a.relPath]), [['pdf', '予約.pdf', 'attachments/new-1.pdf']]);
  deepEqual(d.copies(), []);
  equal(add.backs.length, 1);

  await list.rerender();
  equal(list.rows[0].sub, `${t('proplus.attachments.kind.pdf')} / ${t('proplus.attachments.row.size', { mb: '0.1' })}`);

  const detail = await screen(d, 'attachments-detail', { id: d.rows()[0].id });
  await detail.press(OPEN);
  const sharedUri = `file:///cache/AttachmentShare/new-1/${encodeURIComponent('予約.pdf')}`;
  deepEqual(d.shared, [[sharedUri, '予約.pdf']]);
  ok(d.env.files.has(sharedUri) && d.env.files.has(`${L.dir}attachments/new-1.pdf`), '窓が閉じた直後は消さない');
  d.access = 'read_only';
  d.engine.setAccess('read_only');
  await detail.rerender();
  ok(detail.buttons.has(OPEN), '閲覧だけの人も開ける');
  d.access = 'full';
  d.engine.setAccess('full');
  await detail.rerender();
  d.env.files.delete(`${L.dir}attachments/new-1.pdf`);
  await detail.press(OPEN);
  ok(detail.words().includes(t('proplus.attachments.error.fileMissing')), detail.words());
  await detail.press(t('proplus.attachments.delete.button'));
  await detail.r.act(async () => { detail.alerts[0][2][1].onPress(); await flush(); });
  deepEqual([d.rows().length, d.stored().length], [0, 0]);
});

test('打った題名は選んでも上書きしない。選び直すと前の写しは消える。選択を取り消すと前の物が残る', async () => {
  const d = await device();
  const add = await screen(d, 'attachments-add', { mode: 'file' });
  await add.type(TITLE, '自分の題');
  await add.press(PICK);
  equal(add.inputs.get(TITLE).value, '自分の題');
  const first = d.copies();
  d.next = { name: 'b.txt', text: 'hello' };
  await add.press(REPICK);
  equal(d.copies().length, 1);
  ok(d.copies()[0] !== first[0]);
  d.next = { cancel: true };
  await add.press(REPICK);
  equal(d.copies().length, 1);
  await add.press(ADD);
  deepEqual(d.rows().map((a) => [a.kind, a.title]), [['file', '自分の題']]);
  deepEqual(d.copies(), []);
});

test('画面を離れる：選んだ後・選んでいる途中・追加の途中のどれでも、写しは残らない（追加の途中なら保存は終わる）', async () => {
  const chosen = await device();
  const a = await screen(chosen, 'attachments-add', { mode: 'file' });
  await a.press(PICK);
  await a.unmount();
  deepEqual(chosen.copies(), []);

  const picking = await device();
  let done;
  picking.pickHold = new Promise((r) => { done = r; });
  const b = await screen(picking, 'attachments-add', { mode: 'file' });
  await b.press(PICK);
  await b.unmount();
  done();
  await flush();
  deepEqual(picking.copies(), []);

  const adding = await device();
  let finish;
  adding.addHold = new Promise((r) => { finish = r; });
  const c = await screen(adding, 'attachments-add', { mode: 'file' });
  await c.press(PICK);
  await c.press(ADD);
  await c.press(ADD);
  await c.unmount();
  equal(adding.copies().length, 1, '追加で使っている間は消さない');
  finish();
  await flush();
  deepEqual([adding.rows().length, adding.copies().length, adding.stored().length], [1, 0, 1]);
});

test('追加の途中で契約が切れる：題名と選んだ物は残り、押す物は出ず、1 件も書けない。離れれば写しは消える', async () => {
  for (const access of ['read_only', 'upsell']) {
    const d = await device();
    const add = await screen(d, 'attachments-add', { mode: 'file' });
    await add.press(PICK);
    const pressOld = add.buttons.get(ADD).onPress;
    d.access = access;
    d.engine.setAccess(access);
    await add.rerender();
    equal(add.inputs.get(TITLE).value, '予約.pdf', access);
    deepEqual([...add.buttons.keys()], [], access);
    await add.r.act(async () => { pressOld(); await flush(); });
    deepEqual([d.rows().length, d.stored().length], [0, 0], access);
    await add.unmount();
    deepEqual(d.copies(), [], access);
  }
});

test('部品が無い：一覧に入口が無く、mode=file の追加の画面は写真の画面と同じ', async () => {
  const d = await device({ native: false });
  const list = await screen(d, 'attachments');
  deepEqual(d.stackTitles, [t('proplus.attachments.add.image'), t('proplus.attachments.add.url')]);
  ok(!list.buttons.has(ADD_FILE) && !list.words().includes(ADD_FILE));
  const asFile = await screen(d, 'attachments-add', { mode: 'file' });
  const asImage = await screen(d, 'attachments-add', { mode: 'image' });
  equal(asFile.words(), asImage.words());
  ok(!asFile.buttons.has(PICK));
});

test('題を先に打っても、選んだ物の名前が出る。断られた選び直しの後も、前の名前が残る', async () => {
  const d = await device();
  const add = await screen(d, 'attachments-add', { mode: 'file' });
  await add.type(TITLE, '自分の題');
  await add.press(PICK);
  ok(add.words().includes(chosenLine('予約.pdf', 'pdf')), add.words());
  d.next = { name: '空.pdf', text: '' };
  await add.press(REPICK);
  ok(add.words().includes(t('proplus.attachments.error.fileEmpty')), add.words());
  ok(add.words().includes(chosenLine('予約.pdf', 'pdf')), add.words());
});

test('題を打っていなければ、選び直した物の名前が題になる', async () => {
  const d = await device();
  const add = await screen(d, 'attachments-add', { mode: 'file' });
  await add.press(PICK);
  d.next = { name: 'b.txt', text: 'hello' };
  await add.press(REPICK);
  equal(add.inputs.get(TITLE).value, 'b.txt');
  ok(add.words().includes(chosenLine('b.txt', 'file')), add.words());
});

test('追加の時に写しが消えていたら、選んだ物の表示を消して、選ぶ所へ戻る', async () => {
  const d = await device();
  const add = await screen(d, 'attachments-add', { mode: 'file' });
  await add.press(PICK);
  for (const uri of d.copies()) d.env.files.delete(uri);
  await add.press(ADD);
  await add.rerender();
  ok(add.words().includes(t('proplus.attachments.error.fileGone')), add.words());
  ok(add.buttons.has(PICK) && !add.buttons.has(ADD), [...add.buttons.keys()].join());
  ok(!add.words().includes(chosenLine('予約.pdf', 'pdf')));
});

test('選んでいる間は押せない。その間に契約が切れても、下書きと選んだ物は残る', async () => {
  const d = await device();
  let done;
  d.pickHold = new Promise((r) => { done = r; });
  const add = await screen(d, 'attachments-add', { mode: 'file' });
  await add.press(PICK);
  await add.rerender();
  equal(add.buttons.get(PICK).disabled, true);
  d.access = 'read_only';
  d.engine.setAccess('read_only');
  await add.rerender();
  ok(add.inputs.has(TITLE), add.words());
  await add.r.act(async () => { done(); await flush(); });
  await add.rerender();
  ok(add.words().includes(chosenLine('予約.pdf', 'pdf')), add.words());
});

test('ファイルの部品が在る時、一覧の 3 つのボタンは初めから縦に並ぶ', async () => {
  const d = await device();
  const list = await screen(d, 'attachments');
  const row = list.styles.find((s) => s?.[1]?.flexDirection !== undefined);
  equal(row?.[1].flexDirection, 'column');
  deepEqual([t('proplus.attachments.add.image'), t('proplus.attachments.add.url'), ADD_FILE].map((x) => list.buttons.get(x).style), [undefined, undefined, undefined]);
  const without = await screen(await device({ native: false }), 'attachments');
  deepEqual(without.buttons.get(t('proplus.attachments.add.url')).style, { flex: 1 });
  // 2 つの時の行は、測って決める形のまま（初めは横並び）
  deepEqual(without.styles.map((s) => s[1]).filter((s) => s?.flexDirection !== undefined || s?.alignItems !== undefined), [{ alignItems: 'flex-start' }]);
});

/** ファイルを 1 つ足して、その詳細を開く */
async function attached(opts, picked) {
  const d = await device(opts);
  if (picked) d.next = picked;
  const add = await screen(d, 'attachments-add', { mode: 'file' });
  await add.press(PICK);
  await add.press(ADD);
  await add.unmount();
  return { d, detail: await screen(d, 'attachments-detail', { id: d.rows()[0].id }) };
}
const look = (detail) => [...detail.buttons].map(([title, b]) => [title, b.kind]);
const PLAIN = [[OPEN, 'primary'], [DELETE, 'ghost']];
const VIEWER = [[VIEW, 'primary'], [OPEN, 'ghost'], [DELETE, 'ghost']];

test('PDF で部品が在る時だけ「PDFを見る」が上に出て、共有は下の控えめな形。file と部品なしは今のまま', async () => {
  equal(VIEW, 'PDFを見る');
  deepEqual(look((await attached({ viewer: true })).detail), VIEWER);
  deepEqual(look((await attached({ viewer: false })).detail), PLAIN);
  deepEqual(look((await attached({ viewer: true }, { name: 'b.txt', text: 'hello' })).detail), PLAIN);
});

test('PDFを見る：題名の名前の写しを渡す（元の場所は渡さない・共有の窓は開かない）。閲覧だけの人も見られる', async () => {
  const { d, detail } = await attached({ viewer: true });
  d.access = 'read_only';
  d.engine.setAccess('read_only');
  await detail.rerender();
  await detail.press(VIEW);
  const copy = `file:///cache/AttachmentShare/new-1/${encodeURIComponent('予約.pdf')}`;
  deepEqual(d.viewed, [[copy, '予約.pdf']]);
  ok(d.env.files.has(copy) && d.env.files.has(`${L.dir}attachments/new-1.pdf`));
  deepEqual(d.shared, []);
  ok(!detail.words().includes(t('proplus.attachments.error.openFileFailed')), detail.words());
});

test('見ると共有は 1 つの門：開いている途中の押下は、どちらも捨てる', async () => {
  const { d, detail } = await attached({ viewer: true });
  let done;
  d.viewHold = new Promise((r) => { done = r; });
  await detail.press(VIEW);
  await detail.press(VIEW);
  await detail.press(OPEN);
  deepEqual([d.viewed.length, d.shared.length], [1, 0]);
  await detail.r.act(async () => { done(); await flush(); });
  await detail.press(OPEN);
  equal(d.shared.length, 1);
});

test('見るの失敗の文：出せない・ファイルが無い。後の成功で消える（共有の成功でも）', async () => {
  const { d, detail } = await attached({ viewer: true });
  const failed = t('proplus.attachments.error.openFileFailed');
  const missing = t('proplus.attachments.error.fileMissing');
  d.viewFails = true;
  await detail.press(VIEW);
  ok(detail.words().includes(failed), detail.words());
  await detail.press(OPEN);
  ok(!detail.words().includes(failed), detail.words());
  await detail.press(VIEW);
  equal(detail.tokens.at(-1), 2);
  await detail.press(VIEW);
  equal(detail.tokens.at(-1), 3, '同じ失敗の 2 回目も読み上げる');
  d.viewFails = false;
  await detail.press(VIEW);
  ok(!detail.words().includes(failed), detail.words());
  d.env.files.delete(`${L.dir}attachments/new-1.pdf`);
  await detail.press(VIEW);
  ok(detail.words().includes(missing), detail.words());
  equal(d.viewed.length, 4);
});
