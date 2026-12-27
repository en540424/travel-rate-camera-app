/**
 * H-X80：撮影・読み取りの失敗と「文字が無い」は、読み取った文字とは別の値（null）で渡す。
 * カメラの部品は**本物のソース**を描いて「読み取る」を押す（偽物はカメラ・読み取りの口・表示の部品）。ホームは `handleOcrResult` の本物を切り出して呼ぶ。
 * 実機のカメラと読み取りは確かめない。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { afterEach, beforeEach, test } from 'node:test';

import { h, host, load, render, require } from '../../tools/test-helpers/mini-render.mjs';

globalThis.__DEV__ = false;
register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const prices = await import('../utils/extract-prices.ts');
const memoText = await import('../utils/memo-text.ts');
const marker = await import('../lib/live-text-core.ts');
const { getOcrLanguagesForCurrency } = await import('../config/ocr-languages.ts');
const ts = require('typescript');

const realWarn = console.warn;
beforeEach(() => (console.warn = () => {}));
afterEach(() => (console.warn = realWarn));

const nothing = () => null;

/** 「読み取る」を1回押して、渡った値を返す */
async function scan({ photo = { uri: 'file:///p.jpg' }, takeFails = false, vision = '', visionFails = false, legacy = [], legacyFails = false, currency = 'USD', asked = [] } = {}) {
  const got = { texts: [], photos: [] };
  let press;
  const pinch = new Proxy({}, { get: () => () => pinch });
  const { CameraPreview } = load('components/camera/CameraPreview.native.tsx', {
    'expo-camera': {
      CameraView: ({ ref }) => {
        if (ref) ref.current = { takePictureAsync: async () => { if (takeFails) throw new Error('camera 500'); return photo; } };
        return null;
      },
      useCameraPermissions: () => [{ granted: true }, () => {}],
    },
    '@/lib/open-app-settings': { openAppSettings: async () => {} },
    'react-native': {
      ActivityIndicator: nothing,
      Linking: {},
      Platform: { OS: 'ios' },
      StyleSheet: { create: (o) => o, absoluteFill: {} },
      TouchableOpacity: ({ children, onPress, accessibilityLabel }) => {
        if (accessibilityLabel === 'camera.scan') press = onPress;
        return h('btn', null, children);
      },
      View: host('view'),
    },
    'react-native-gesture-handler': { Gesture: { Pinch: () => pinch }, GestureDetector: host('gesture') },
    '@/components/themed-text': { ThemedText: host('text') },
    '@/hooks/use-announce': { Announce: nothing },
    '@/components/live-text/SmartCameraLayer': { SmartCameraLayer: nothing },
    '@/components/live-text/LiveTextScanner': { isLiveTextPlatformSupported: false },
    '@/config/ocr-languages': { getOcrLanguagesForCurrency },
    '@/i18n': { useT: () => (key) => key },
    '@/theme/tokens': { color: {} },
    '../../../modules/vision-ocr': { recognizeText: async (_uri, options) => { asked.push(options); if (visionFails) throw new Error('vision'); return { fullText: vision }; } },
    'expo-text-extractor': { extractTextFromImage: async () => { if (legacyFails) throw new Error('extract 404'); return legacy; } },
  });
  const view = await render(h(CameraPreview, {
    currency, rate: 150, onOcrResult: (text) => got.texts.push(text), onPhotoCapture: (uri) => got.photos.push(uri),
  }));
  await view.act(async () => { await press(); });
  await view.unmount();
  return got;
}

test('読み取れた文字は、1文字も変えずに渡る（値札に「テキストなし」「エラー: …」と書いてあっても文字のまま）', async () => {
  for (const text of ['$12.50\nCOFFEE', 'テキストなし', 'エラー: 撮影失敗（URIなし）', '  ', '0']) {
    deepEqual(await scan({ vision: text }), { texts: [text], photos: ['file:///p.jpg'] });
  }
  deepEqual((await scan({ visionFails: true, legacy: ['$1', 'TEA'] })).texts, ['$1\nTEA'], '旧い読み取りへの切り替えも同じ');
});

test('文字が無い・失敗は null（読み取った文字を渡さない）。写真の渡し方は今までどおり', async () => {
  const photos = ['file:///p.jpg'];
  deepEqual(await scan({ vision: '' }), { texts: [null], photos }, '文字なし');
  deepEqual(await scan({ visionFails: true, legacy: [] }), { texts: [null], photos }, '旧い読み取りで文字なし');
  deepEqual(await scan({ visionFails: true, legacyFails: true }), { texts: [null], photos }, '読み取りの失敗');
  deepEqual(await scan({ takeFails: true }), { texts: [null], photos: [] }, '撮影の失敗');
  deepEqual(await scan({ photo: {} }), { texts: [null], photos: [] }, '写真の場所が無い');
});

/* ───────────── 認識の言語は、通貨の表の値を渡す ───────────── */

// 表の値が `['en-US']` でない通貨を含める（固定の値に置き換わったら落ちる）
const CURRENCIES = ['USD', 'CNY', 'THB', 'JPY'];

test('撮って読む時の認識の言語は、旅行の通貨の表の値', async () => {
  for (const currency of CURRENCIES) {
    const asked = [];
    await scan({ vision: 'x', currency, asked });
    deepEqual(asked, [{ languages: getOcrLanguagesForCurrency(currency) }], currency);
  }
});

test('スマートカメラの認識の言語は、旅行の通貨の表の値', async () => {
  for (const currency of CURRENCIES) {
    const asked = [];
    const { SmartCameraLayer } = load('components/live-text/SmartCameraLayer.tsx', {
      'expo-symbols': { SymbolView: nothing },
      'react-native': { Pressable: host('btn'), StyleSheet: { create: (o) => o, absoluteFill: {} }, View: host('view') },
      '@/components/themed-text': { ThemedText: host('text') },
      '@/hooks/use-announce': { Announce: nothing },
      '@/components/live-text/LiveTextScanner': { LiveTextScanner: ({ languages }) => { asked.push(languages); return null; } },
      '@/components/live-text/LocalLanguageRow': { LocalLanguageRow: nothing },
      '@/config/ocr-languages': { getOcrLanguagesForCurrency },
      '@/config/translation-language-names': { getLanguageDisplayName: (code) => code },
      '@/hooks/use-live-text-translation': {
        useLiveTextFrames: () => ({ tracked: [], frameSize: null, onFrame: nothing }),
        useSceneTranslationQueue: () => ({ lookup: nothing, notice: null, activate: nothing }),
      },
      '@/lib/live-text-core': marker,
      '@/i18n': { useT: () => (key) => key },
      '@/lib/translation-notice-core': { fallbackNotice: () => null, noTargetNotice: () => null, noticeText: () => '', unsupportedNotice: () => null },
      '@/lib/translation-plan-core': { lineSourceForNative: () => null },
      '@/theme/tokens': { color: {} },
      '@/utils/conversion-display-core': { conversionText: () => null, smartCameraToggleLabels: () => ({ on: '', off: '', hint: '' }) },
      '@/utils/extract-prices': { extractConfidentPriceCandidates: () => [] },
      '@/utils/price-unit-note': { orderedScreenEvidence: () => ({}) },
      '@/utils/format': { formatForeign: () => '' },
    });
    const view = await render(h(SmartCameraLayer, { currency, conversion: null, plan: null, supported: null, targetLanguage: null, unsupportedTarget: null, fallbackFrom: null, localLanguage: null, onChooseLocalLanguage: nothing, enabled: true, onToggle: nothing, cameraReady: true, paused: false }));
    await view.unmount();
    ok(asked.length > 0, `${currency}: 認識の部品が描かれていない`);
    for (const languages of asked) deepEqual(languages, getOcrLanguagesForCurrency(currency), currency);
  }
});

/* ───────────── ホームの受け取り ───────────── */

const SOURCE = readFileSync(new URL('../app/(tabs)/index.tsx', import.meta.url), 'utf8');
const AST = ts.createSourceFile('index.tsx', SOURCE, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TSX);
function findAll(pred) {
  const out = [];
  const visit = (n) => {
    if (pred(n)) out.push(n);
    ts.forEachChild(n, visit);
  };
  visit(AST);
  return out;
}

/** `handleOcrResult` を1回呼んで、画面の状態へ入る物を返す */
function receive(text, { rescan = false } = {}) {
  const got = {};
  const set = (key) => (value) => (got[key] = value);
  const scope = {
    isWeb: false,
    __DEV__: false,
    photoSession: 0,
    photoSessionRef: { current: 0 },
    lastScannedPhotoUriRef: { current: 'file:///p.jpg' },
    currencyForDisplay: 'USD',
    extractPriceCandidates: prices.extractPriceCandidates,
    blankForeignCurrencyLines: marker.blankForeignCurrencyLines,
    extractMemoLines: prices.extractMemoLines,
    hasComparableReading: () => rescan,
    savePhoto: {},
    ocrResult: null,
    showReadingPhoto: (s) => s,
    setScanSpoken: nothing,
    setCameraLive: set('cameraLive'),
    setOcrResultCandidate: set('candidate'),
    setSavePhoto: nothing,
    setOcrResult: set('result'),
    startMemoTranslation: set('translated'),
    setSelectedPrice: nothing,
    setAddedMemoEntries: nothing,
    setMemoExpanded: nothing,
    setPricesExpanded: nothing,
    setPricesSectionOpen: nothing,
    setMemoSectionOpen: nothing,
    setManualAdjustExpanded: nothing,
  };
  const decl = findAll((n) => ts.isFunctionDeclaration(n) && n.name?.text === 'handleOcrResult')[0];
  const code = ts.transpileModule(decl.getText(AST), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  new Function('scope', `with (scope) {\n${code}\nreturn handleOcrResult;\n}`)(scope)(text);
  return got;
}

test('ホーム：null は、文字も価格もメモの候補も空の結果になる（結果の画面は出る）', () => {
  const got = receive(null);
  deepEqual(got.result, { raw: '', prices: [], memoLines: [], currency: 'USD' });
  deepEqual(got.translated, []);
  equal(got.cameraLive, false);
  const again = receive(null, { rescan: true });
  deepEqual(again.candidate, { photoUri: 'file:///p.jpg', ocrResult: { raw: '', prices: [], memoLines: [], currency: 'USD' } }, '再読み取りは今までどおり候補');
  equal(again.result, undefined);
});

test('ホーム：読み取った文字は、今までの作り方のまま', () => {
  const raw = '$12.50\nCOFFEE BEANS';
  deepEqual(receive(raw).result, {
    raw,
    prices: prices.extractPriceCandidates(marker.blankForeignCurrencyLines(raw, 'USD'), 'USD'),
    memoLines: prices.extractMemoLines(raw, 'USD'),
    currency: 'USD',
  });
});

test('ホーム：文字が無い時は「全文をメモにコピー」を出さない（空を写すと、入力済みのメモが消えるため）', () => {
  deepEqual(memoText.replaceMemoText(''), { ok: true, memo: '' }, '写すと空になる');
  const attr = findAll((n) => ts.isJsxAttribute(n) && n.getText(AST) === 'onPress={handleCopyRawToMemo}');
  equal(attr.length, 1);
  let node = attr[0];
  while (node && !(ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken)) node = node.parent;
  const shows = new Function('ocrResult', `return ${node.left.getText(AST)};`);
  for (const raw of ['', ' ', '\n', ' \n\t　\n']) {
    equal(shows({ raw }), false, JSON.stringify(raw));
  }
  equal(shows({ raw: ' 100 ' }), true);
  ok(SOURCE.includes("{ocrResult.raw || t('home.ocrRaw.none')}"), '欄には今在る文が出る');
});
