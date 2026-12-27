/**
 * 訳先・訳元・要否の配線（GX-09 U4）。**表示 ja × 今の7通貨で、変更前（`7dc844c`）の画面のコードの式と、配線の後の画面のコードの式が、
 * 1つも違わない**ことを、実行して突き合わせる。
 *
 * 突き合わせ方：
 * - 変更前の式は `translation-wiring-before.fixture.mjs`（`git show 7dc844c:<画面のファイル>` から逐語で切り出した物）
 * - 配線の後の式は、**今の画面のソースから切り出して**実行する（`index.tsx`・`SmartCameraLayer.tsx`・`translation.tsx`）。
 *   core どうしの比較ではない（legacy の分岐は今の関数をそのまま呼ぶので、core どうしなら比べる前から一致する）
 * - 画面が使う state（`useScreenTranslation` の中身）は、hook と同じ写し方（`translationTargetState` → `resolveScreenTranslation`）で作る
 */
import { deepEqual, equal, notEqual, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';

globalThis.__DEV__ = false;
register('./proplus/ts-resolve-hook.mjs', import.meta.url);

const core = await import('./translation-plan-core.ts');
const flow = await import('./memo-translation-flow.ts');
const { createPendingCandidates } = await import('./translation-service.ts');
const { CURRENCY_CODES, LEGACY_CURRENCY_CODES } = await import('../constants/currencies.ts');
const { APP_LANGUAGES } = await import('../i18n/i18n-core.ts');
const { DEFAULT_TARGET_LANGUAGE, resolveInitialLanguages } = await import('./text-translation-core.ts');
const { resolveSourceLanguageForText } = await import('./live-text-core.ts');
const { planConversionDisplay, shownConversion, smartCameraLabels, smartCameraToggleLabels } = await import('../utils/conversion-display-core.ts');
const before = await import('./translation-wiring-before.fixture.mjs');
// 変更前の旧い表（`src/config/translation-languages.ts`・U5 で削除）の値の写し。前後比較の「変更前」の側が使う
const { getTranslationSourceLanguage } = before;

const {
  translationTargetState,
  resolveScreenTranslation,
  resolveSmartCameraWiring,
  memoTranslationRequests,
  resolveTabInitialLanguages,
  lineSourceForNative,
  fromDeviceIdentifier,
  scriptOfLocalLanguage,
} = core;
const { runMemoTranslation } = flow;

const SEVEN = [...LEGACY_CURRENCY_CODES];
// 評価する旧・新のコードへ渡す console（標準出力へ書かない・何も出さない）。__DEV__ を偽にしているので呼ばれない
const SILENT_CONSOLE = Object.freeze({ log() {}, info() {}, debug() {}, warn() {}, error() {} });
const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const strip = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/ .*$/gm, '');
const count = (text, re) => (text.match(re) ?? []).length;
const tick = async () => {
  for (let i = 0; i < 6; i += 1) await new Promise((resolve) => setImmediate(resolve));
};

// ─── 端末の環境の見本（読み込み後）と、読み込み前 ─────────────────────────────────
const ENVS = [
  ['読み取りの失敗（環境なし）', null],
  ['iOS 18 未満（OS 非対応）', { osSupported: false, supportedLanguages: [] }],
  ['一覧の取得の失敗（空）', { osSupported: true, supportedLanguages: [] }],
  ['jp 既定', { osSupported: true, supportedLanguages: ['ar', 'zh', 'zh-TW', 'nl', 'en', 'en-GB', 'fr', 'de', 'hi', 'id', 'it', 'ja', 'ko', 'pl', 'pt', 'ru', 'es', 'th', 'tr', 'uk', 'vi'] }],
  ['ja 無し・簡体の地域', { osSupported: true, supportedLanguages: ['zh-TW', 'zh', 'en', 'ko', 'pt', 'es'] }],
  ['地域つき', { osSupported: true, supportedLanguages: ['zh-Hans', 'zh-Hant', 'en-US', 'en-GB', 'ja', 'pt-BR', 'fr-CA', 'es-MX'] }],
  ['zh-HK・zh-CN', { osSupported: true, supportedLanguages: ['zh-HK', 'zh-CN', 'en'] }],
  ['zh-SG・zh-MO', { osSupported: true, supportedLanguages: ['zh-SG', 'zh-MO', 'pt-PT', 'de'] }],
  ['ja 無し（ko・en）', { osSupported: true, supportedLanguages: ['ko', 'en'] }],
  ['ja だけ', { osSupported: true, supportedLanguages: ['ja'] }],
];

function snapshotOf(env, ready) {
  if (!ready) return { ready: false, supported: null, environment: null };
  return { ready: true, supported: core.supportedFromEnvironment(env), environment: env };
}

/** `useScreenTranslation` と同じ写し方（hook の中身。構造は下で数えて固定する） */
function screenState(local, display, env, ready) {
  const state = translationTargetState(display, snapshotOf(env, ready));
  const screen = resolveScreenTranslation({
    local,
    display: state.display,
    decided: state.decided,
    language: state.target?.language ?? null,
    deviceId: state.target?.deviceId ?? null,
    fallbackFrom: state.target?.fallbackFrom ?? null,
  });
  return { screen, supported: state.supported, environment: state.environment };
}

// ─── 画面のソースから式を切り出して実行する ───────────────────────────────────────
const INDEX = read('../app/(tabs)/index.tsx');
const LAYER = read('../components/live-text/SmartCameraLayer.tsx');
const TAB = read('../app/(tabs)/translation.tsx');

function cut(text, startMarker, endMarker) {
  const a = text.indexOf(startMarker);
  ok(a >= 0, `開始 ${startMarker}`);
  const b = text.indexOf(endMarker, a);
  ok(b >= 0, `終了 ${endMarker}`);
  return text.slice(a, b + endMarker.length);
}

const NEW_SMART_CAMERA = cut(INDEX, '  const smartCameraWiring = resolveSmartCameraWiring(', '      : null;\n');
const NEW_START_MEMO = cut(INDEX, '  function startMemoTranslation(memoLines: string[]) {', '    });\n  }\n').replace('(memoLines: string[])', '(memoLines)');
const NEW_LAYER_ITEM_SOURCE = cut(LAYER, '              sourceLanguage: lineSourceForNative(text, plan, supported),', '\n');
const NEW_LAYER_LOOKUP = cut(LAYER, 'lookup(lineSourceForNative(original, plan, supported), original)', 'original)');
const NEW_TAB_INITIAL = cut(TAB, '  const planTargetLanguage = translationScreen.target?.language ?? null;', '[decided, supportedLanguages, translationScreen.plan, planTargetLanguage],\n  );');

const run = (names, body, deps) => new Function('deps', `const { ${names.join(', ')} } = deps;\n${body}`)(deps);

function oldSmartCamera({ local, smartCameraConversion }) {
  return run(
    ['Platform', 'getTranslationSourceLanguage', 'DEFAULT_TARGET_LANGUAGE', 'currencyForDisplay', 'smartCameraEnabled', 'handleToggleSmartCamera', 'smartCameraConversion'],
    `${before.OLD_SMART_CAMERA_EXPRESSION}\nreturn smartCamera;`,
    { Platform: { OS: 'ios' }, getTranslationSourceLanguage, DEFAULT_TARGET_LANGUAGE, currencyForDisplay: local, smartCameraEnabled: true, handleToggleSmartCamera: () => {}, smartCameraConversion },
  );
}

function newSmartCamera({ local, ns, smartCameraConversion, os = 'ios' }) {
  return run(
    ['Platform', 'resolveSmartCameraWiring', 'translationScreen', 'smartCameraConversion', 'currencyForDisplay', 'supportedLanguages', 'smartCameraEnabled', 'handleToggleSmartCamera', 'localLanguage', 'chooseLocalLanguage'],
    `${NEW_SMART_CAMERA}\nreturn { smartCamera, smartCameraWiring };`,
    { Platform: { OS: os }, resolveSmartCameraWiring, translationScreen: ns.screen, smartCameraConversion, currencyForDisplay: local, supportedLanguages: ns.supported, smartCameraEnabled: true, handleToggleSmartCamera: () => {}, localLanguage: null, chooseLocalLanguage: () => {} },
  );
}

const oldItemSource = (text, sourceLanguage, targetLanguage) =>
  run(['text', 'sourceLanguage', 'targetLanguage', 'resolveSourceLanguageForText'], `return ({\n${before.OLD_LAYER_ITEM_SOURCE}\n}).sourceLanguage;`, { text, sourceLanguage, targetLanguage, resolveSourceLanguageForText });
const oldLookupSource = (original, sourceLanguage, targetLanguage) =>
  run(['original', 'sourceLanguage', 'targetLanguage', 'resolveSourceLanguageForText', 'lookup'], `return (true\n${before.OLD_LAYER_LOOKUP_SOURCE}\n: undefined);`, {
    original, sourceLanguage, targetLanguage, resolveSourceLanguageForText, lookup: (source) => `source=${source}`,
  });
const newItemSource = (text, plan, supported) =>
  run(['text', 'plan', 'supported', 'lineSourceForNative'], `return ({\n${NEW_LAYER_ITEM_SOURCE}\n}).sourceLanguage;`, { text, plan, supported, lineSourceForNative });
const newLookupSource = (original, plan, supported) =>
  run(['original', 'plan', 'supported', 'lineSourceForNative', 'lookup'], `return (true ? ${NEW_LAYER_LOOKUP} : undefined);`, {
    original, plan, supported, lineSourceForNative, lookup: (source) => `source=${source}`,
  });

// 文の見本（文字種・中黒・長音符・混ざる行・数字だけ・空）
const SENTENCES = [
  'CHEESE', 'Fromage frais', 'SALE 20% OFF', '12.50', '', ' ', 'Menu', 'Café crème',
  '떡봶이', '김밥・라면', '특가 SALE',
  'ราคาปกติ', 'บาทเดียว 60',
  '會員價', '会员价', '牛肉麵・水餃', '牛肉麵 Beef',
  '本日特売', 'チーズ', 'コーヒー・ケーキ', 'ー', '・',
  'Сыр', 'مرحبا', 'שלום', 'नमस्ते', 'Τυρί',
  '$12.50', '¥12,800', 'AB 牛肉', 'ＡＢＣ', '×2',
];

const CONVERSION_CASES = [
  ['H=JPY', 'JPY', 150],
  ['H=JPY・レート無し', 'JPY', 0],
  ['H=USD', 'USD', 0.0065],
  ['H=USD・レート無し', 'USD', null],
];

const makeConversion = (local, home, rate) => shownConversion(planConversionDisplay({ local, homeRaw: home, rate, rateAxis: 'trip' }, local));

// ─── 1. スマートカメラを出すか・形・訳先・訳元・行ごとの訳元・文言 ─────────────────────────

test('表示 ja × 今の7通貨：スマートカメラを出すか・訳先・主な訳元・換算・行ごとの訳元・切り替えの文言が、変更前の画面の式と同じ（7通貨 × 換算4 × 端末の環境10 × 読み込み前後2 × 文の見本）', (t) => {
  let combos = 0;
  let lineCombos = 0;
  let shown = 0;
  for (const local of SEVEN) {
    for (const [, home, rate] of CONVERSION_CASES) {
      const smartCameraConversion = makeConversion(local, home, rate);
      const oldCamera = oldSmartCamera({ local, smartCameraConversion });
      for (const [envName, env] of ENVS) {
        for (const ready of [false, true]) {
          const label = `${local} H=${home} rate=${rate} ${envName} ready=${ready}`;
          const ns = screenState(local, 'ja', env, ready);
          const { smartCamera, smartCameraWiring } = newSmartCamera({ local, ns, smartCameraConversion });
          combos += 1;
          // 出すか
          equal(smartCamera != null, oldCamera != null, `出すか ${label}`);
          if (oldCamera == null) continue;
          shown += 1;
          // 訳先・換算・切り替え
          equal(smartCamera.targetLanguage, oldCamera.targetLanguage, `訳先 ${label}`);
          deepEqual(smartCamera.conversion, oldCamera.conversion, `換算 ${label}`);
          equal(smartCamera.enabled, oldCamera.enabled);
          equal(smartCamera.unsupportedTarget, null);
          equal(smartCamera.fallbackFrom, null, `英語への切り替えの案内は出ない ${label}`);
          equal(smartCamera.plan != null, true);
          // 主な訳元（今の旅行の訳元）
          equal(smartCamera.plan.kind, 'legacy', label);
          equal(core.primarySource(smartCamera.plan), oldCamera.sourceLanguage, `主な訳元 ${label}`);
          // 切り替え・案内の文言（今は translate の形＝ conversion の有無で both／translate）
          deepEqual(smartCameraToggleLabels(smartCamera.conversion, smartCamera.plan != null), smartCameraToggleLabels(oldCamera.conversion), `文言 ${label}`);
          equal(smartCameraWiring.mode === 'both' || smartCameraWiring.mode === 'translate', true);
          // 行ごとの訳元（翻訳の対象の組み立てと、訳文の引き当て）
          for (const text of SENTENCES) {
            lineCombos += 1;
            const oldItem = oldItemSource(text, oldCamera.sourceLanguage, oldCamera.targetLanguage);
            equal(newItemSource(text, smartCamera.plan, smartCamera.supported), oldItem, `行 ${label} ${JSON.stringify(text)}`);
            equal(newLookupSource(text, smartCamera.plan, smartCamera.supported), oldLookupSource(text, oldCamera.sourceLanguage, oldCamera.targetLanguage), `引き当て ${label} ${JSON.stringify(text)}`);
          }
        }
      }
    }
  }
  t.diagnostic(`変更前の画面の式との比較（スマートカメラ）：${combos} 組・出す ${shown} 組・行ごとの訳元 ${lineCombos} 件・差 0`);
  equal(combos, 7 * 4 * ENVS.length * 2);
  ok(shown > 0 && lineCombos > 5000);
});

test('表示 ja × 円（JPY）：変更前は層を出さない（訳元が無い）→ 換算だけの形にもしない（基準通貨が円以外でも）。出す形は今と同じ6通貨だけ', () => {
  for (const [, home, rate] of CONVERSION_CASES) {
    const smartCameraConversion = makeConversion('JPY', home, rate);
    for (const [, env] of ENVS) {
      for (const ready of [false, true]) {
        const ns = screenState('JPY', 'ja', env, ready);
        const { smartCamera } = newSmartCamera({ local: 'JPY', ns, smartCameraConversion });
        equal(smartCamera, null);
        equal(oldSmartCamera({ local: 'JPY', smartCameraConversion }), null);
      }
    }
  }
});

// ─── 2. メモ候補の翻訳 ───────────────────────────────────────────────────────────

const MEMO_SETS = [
  [],
  ['CHEESE'],
  ['CHEESE', 'Fromage', 'Menu 2'],
  ['떡봶이', '김밥・라면', 'CHEESE'],
  ['牛肉麵・水餃', '會員價', 'ราคาปกติ', 'チーズ'],
  ['12.50', 'ー', 'A'],
];

function memoHarness() {
  return { calls: [], published: [], genRef: { current: 0 } };
}

/** 偽の翻訳：scenario で結果・例外・世代のずれを選ぶ。呼び出しの引数（generation を含む）を記録する */
function fakeTranslate(h, scenario) {
  return async (params) => {
    h.calls.push(JSON.parse(JSON.stringify(params)));
    if (scenario === 'throw') throw new Error('boom');
    if (scenario === 'stale') h.genRef.current += 1;
    const generation = scenario === 'other-generation' ? params.generation + 100 : params.generation;
    return {
      generation,
      candidates: params.lines.map((line) => ({
        originalText: line,
        requestedSourceLanguage: params.sourceLanguage,
        translationStatus: scenario === 'unavailable' ? 'unavailable' : 'translated',
        translatedText: scenario === 'unavailable' ? undefined : `T(${params.sourceLanguage}:${line})`,
        errorCode: scenario === 'unavailable' ? 'unsupported_language' : undefined,
      })),
    };
  };
}

async function runOldMemo({ local, memoLines, scenario, platform = true }) {
  const h = memoHarness();
  const fn = run(
    ['translationGenerationRef', 'isTranslationPlatformSupported', 'currencyForDisplay', 'getTranslationSourceLanguage', 'setMemoCandidates', 'createPendingCandidates', 'translateMemoLines', '__DEV__', 'console'],
    `${before.OLD_START_MEMO_TRANSLATION}\nreturn startMemoTranslation;`,
    { translationGenerationRef: h.genRef, isTranslationPlatformSupported: platform, currencyForDisplay: local, getTranslationSourceLanguage, setMemoCandidates: (value) => h.published.push(JSON.parse(JSON.stringify(value))), createPendingCandidates, translateMemoLines: fakeTranslate(h, scenario), __DEV__: false, console: SILENT_CONSOLE },
  );
  fn(memoLines);
  await tick();
  return { calls: h.calls, published: h.published, gen: h.genRef.current };
}

async function runNewMemo({ ns, memoLines, scenario, platform = true }) {
  const h = memoHarness();
  const fn = run(
    ['translationGenerationRef', 'isTranslationPlatformSupported', 'translationScreen', 'supportedLanguages', 'memoTranslationRequests', 'runMemoTranslation', 'translateMemoLines', 'setMemoCandidates', '__DEV__', 'console'],
    `${NEW_START_MEMO}\nreturn startMemoTranslation;`,
    { translationGenerationRef: h.genRef, isTranslationPlatformSupported: platform, translationScreen: ns.screen, supportedLanguages: ns.supported, memoTranslationRequests, runMemoTranslation, translateMemoLines: fakeTranslate(h, scenario), setMemoCandidates: (value) => h.published.push(JSON.parse(JSON.stringify(value))), __DEV__: false, console: SILENT_CONSOLE },
  );
  fn(memoLines);
  await tick();
  return { calls: h.calls, published: h.published, gen: h.genRef.current };
}

test('表示 ja × 今の7通貨：メモ候補の翻訳の呼び方（組の数・順・引数）・原文の候補・結果の入れ方・失敗・世代のずれの時が、変更前の画面の式と同じ（7通貨 × メモ6 × 結果5 × 端末の環境10）', async (t) => {
  let combos = 0;
  let totalCalls = 0;
  for (const local of SEVEN) {
    for (const memoLines of MEMO_SETS) {
      for (const scenario of ['ok', 'throw', 'stale', 'other-generation', 'unavailable']) {
        const oldResult = await runOldMemo({ local, memoLines, scenario });
        for (const [envName, env] of ENVS) {
          const ns = screenState(local, 'ja', env, true);
          const newResult = await runNewMemo({ ns, memoLines, scenario });
          const label = `${local} ${JSON.stringify(memoLines)} ${scenario} ${envName}`;
          deepEqual(newResult.calls, oldResult.calls, `呼び方 ${label}`);
          deepEqual(newResult.published, oldResult.published, `候補 ${label}`);
          equal(newResult.gen, oldResult.gen, `世代 ${label}`);
          combos += 1;
          totalCalls += newResult.calls.length;
        }
      }
    }
  }
  t.diagnostic(`変更前の画面の式との比較（メモ候補）：${combos} 組・翻訳の呼び出し ${totalCalls} 回・差 0`);
  ok(totalCalls > 500);
});

test('メモ候補：legacy は1組＝今の呼び方（lines はメモの全行・sourceLanguage・generation だけ。targetLanguage を持たない）／翻訳しない通貨（円）・platform 非対応は今と同じ', async () => {
  const ns = screenState('USD', 'ja', null, false);
  const result = await runNewMemo({ ns, memoLines: ['CHEESE', 'A'], scenario: 'ok' });
  equal(result.calls.length, 1);
  deepEqual(Object.keys(result.calls[0]).sort(), ['generation', 'lines', 'sourceLanguage']);
  deepEqual(result.calls[0], { lines: ['CHEESE', 'A'], sourceLanguage: 'en', generation: 1 });
  // 円・platform 非対応
  const jpy = await runNewMemo({ ns: screenState('JPY', 'ja', null, false), memoLines: ['A'], scenario: 'ok' });
  deepEqual(jpy.calls, []);
  deepEqual(jpy.published, [null]);
  deepEqual(jpy, await runOldMemo({ local: 'JPY', memoLines: ['A'], scenario: 'ok' }));
  const off = await runNewMemo({ ns, memoLines: ['A'], scenario: 'ok', platform: false });
  deepEqual(off.calls, []);
  deepEqual(off.published, []);
  deepEqual(off, await runOldMemo({ local: 'USD', memoLines: ['A'], scenario: 'ok', platform: false }));
});

// ─── 3. 翻訳タブの初期の訳元・訳先 ─────────────────────────────────────────────────

function newTabInitial({ tripCurrency, display, env, ready }) {
  const ns = screenState(tripCurrency, display, env, ready);
  const supportedLanguages = ns.environment?.supportedLanguages ?? null;
  return run(
    ['translationScreen', 'supportedLanguages', 'resolveTabInitialLanguages', 'useMemo'],
    `${NEW_TAB_INITIAL.replace('  const planTargetLanguage', 'const planTargetLanguage')}\nreturn initialLanguages;`,
    { translationScreen: ns.screen, supportedLanguages, resolveTabInitialLanguages, useMemo: (fn) => fn() },
  );
}

function oldTabInitial({ tripCurrency, env, ready }) {
  const supportedLanguages = ready && env != null ? env.supportedLanguages : null;
  const activeTrip = tripCurrency == null ? null : { base_currency: tripCurrency };
  return run(
    ['supportedLanguages', 'activeTrip', 'getTranslationSourceLanguage', 'resolveInitialLanguages', 'useMemo'],
    `${before.OLD_TAB_INITIAL_LANGUAGES}\nreturn initialLanguages;`,
    { supportedLanguages, activeTrip, getTranslationSourceLanguage, resolveInitialLanguages, useMemo: (fn) => fn() },
  );
}

test('翻訳タブ（表示 ja）：初期の訳元・訳先が（2026-12-27：訳先が決まるまでは決めない。表示 ja × 7通貨は待たないので同じ）、変更前の画面の式と同じ（旅行なし＋7通貨 × 端末の環境10 × 読み込み前後）。ja の無い一覧で降りた list[0] を訳先にして訳元を決めない', (t) => {
  let combos = 0;
  for (const tripCurrency of [null, ...SEVEN]) {
    for (const [envName, env] of ENVS) {
      for (const ready of [false, true]) {
        deepEqual(newTabInitial({ tripCurrency, display: 'ja', env, ready }), oldTabInitial({ tripCurrency, env, ready }), `${tripCurrency} ${envName} ready=${ready}`);
        combos += 1;
      }
    }
  }
  t.diagnostic(`変更前の画面の式との比較（翻訳タブの初期の言語）：${combos} 組・差 0`);
  equal(combos, 8 * ENVS.length * 2);
  // 再現：ja の無い一覧（['ko', 'en']）で、KRW の訳元は今のとおり ko のまま（訳先は一覧の先頭の ko に降りるが、計画は ja で作る）
  const kr = newTabInitial({ tripCurrency: 'KRW', display: 'ja', env: { osSupported: true, supportedLanguages: ['en', 'ko'] }, ready: true });
  deepEqual(kr, { source: 'ko', target: 'en' });
  deepEqual(kr, oldTabInitial({ tripCurrency: 'KRW', env: { osSupported: true, supportedLanguages: ['en', 'ko'] }, ready: true }));
  const eur = newTabInitial({ tripCurrency: 'EUR', display: 'ja', env: { osSupported: true, supportedLanguages: ['fr', 'en', 'ko'] }, ready: true });
  deepEqual(eur, oldTabInitial({ tripCurrency: 'EUR', env: { osSupported: true, supportedLanguages: ['fr', 'en', 'ko'] }, ready: true }));
  equal(eur.source, 'en');
});

test('翻訳タブ（表示 ja 以外）：訳先は表示言語（端末の識別子）・訳元は計画の主な訳元。旅行なしは hint を使わない。訳先と同じ言語の組を作らない', () => {
  const env = { osSupported: true, supportedLanguages: ['zh-TW', 'zh', 'en', 'ja', 'ko', 'pt', 'es'] };
  deepEqual(newTabInitial({ tripCurrency: 'KRW', display: 'en', env, ready: true }), { source: 'ko', target: 'en' });
  deepEqual(newTabInitial({ tripCurrency: 'TWD', display: 'zh-Hans', env, ready: true }), { source: 'zh-TW', target: 'zh' });
  deepEqual(newTabInitial({ tripCurrency: 'TWD', display: 'zh-Hant', env, ready: true }), { source: 'en', target: 'zh-TW' });
  deepEqual(newTabInitial({ tripCurrency: null, display: 'ko', env, ready: true }), { source: 'en', target: 'ko' });
  deepEqual(newTabInitial({ tripCurrency: null, display: 'en', env, ready: true }), { source: 'zh-TW', target: 'en' });
  // 読み込み前は null（今と同じ）
  equal(newTabInitial({ tripCurrency: 'KRW', display: 'en', env, ready: false }), null);
  // 全組：訳先と訳元が同じ言語（正規化して）にならない
  let combos = 0;
  for (const display of APP_LANGUAGES) {
    for (const tripCurrency of [null, ...CURRENCY_CODES]) {
      for (const [, e] of ENVS) {
        const got = newTabInitial({ tripCurrency, display, env: e, ready: true });
        if (got == null) continue;
        const list = e?.supportedLanguages ?? [];
        if (list.length < 2) continue;
        combos += 1;
        const norm = (id) => fromDeviceIdentifier(id) ?? id;
        if (new Set(list.map(norm)).size < 2) continue;
        notEqual(norm(got.source), norm(got.target), `${display} ${tripCurrency}`);
      }
    }
  }
  ok(combos > 1000);
});

// ─── 4. 訳先が決まるまで・決まらない時・換算だけの形 ───────────────────────────────

test('ja は読み込みを待たない（ready が偽でも決まっている）。ja 以外は ready まで決まらず、訳を出さない・送らない（2026-12-27：換算だけは待つ間も出す）', () => {
  for (const [, env] of ENVS) {
    const ja0 = screenState('USD', 'ja', env, false);
    const ja1 = screenState('USD', 'ja', env, true);
    equal(ja0.screen.decided, true);
    deepEqual(ja0.screen, ja1.screen);
  }
  for (const display of APP_LANGUAGES.filter((language) => language !== 'ja')) {
    const pending = screenState('USD', display, ENVS[3][1], false);
    equal(pending.screen.decided, false);
    equal(pending.screen.plan, null);
    equal(pending.screen.translate, false);
    equal(pending.screen.targetLanguage, null);
    const conversion = makeConversion('USD', 'JPY', 150);
    const waiting = resolveSmartCameraWiring(pending.screen, conversion.kind, 'USD');
    deepEqual([waiting.mode, waiting.plan, waiting.targetLanguage], ['convert', null, null]);
    deepEqual(memoTranslationRequests(['CHEESE'], pending.screen.translate ? pending.screen.plan : null, pending.screen.targetLanguage, pending.supported), []);
    // 読み込み後は決まる
    equal(screenState('USD', display, ENVS[3][1], true).screen.decided, true);
  }
});

test('訳先が null（端末の一覧に表示言語も英語も無い）：翻訳しない・何も送らない・換算だけ出す（convert）。案内は今ある「対応していません」のキー（表示言語の名前）。今の7通貨の ja では起きない', () => {
  const env = { osSupported: true, supportedLanguages: ['ja', 'ko'] };
  const ns = screenState('USD', 'id', env, true);
  equal(ns.screen.decided, true);
  equal(ns.screen.target, null);
  equal(ns.screen.plan, null);
  equal(ns.screen.translate, false);
  equal(ns.screen.unsupportedTarget, 'id');
  const conversion = makeConversion('USD', 'JPY', 150);
  const wiring = resolveSmartCameraWiring(ns.screen, conversion.kind, 'USD');
  equal(wiring.mode, 'convert');
  equal(wiring.plan, null);
  equal(wiring.showConversion, true);
  equal(wiring.unsupportedTarget, 'id');
  deepEqual(memoTranslationRequests(['CHEESE'], ns.screen.plan, ns.screen.targetLanguage, ns.supported), []);
  // 換算が無い（国内）・値札を読めない通貨（CNY）は層を出さない
  equal(resolveSmartCameraWiring(ns.screen, 'hidden', 'USD').mode, 'off');
  equal(resolveSmartCameraWiring(screenState('CNY', 'id', env, true).screen, conversion.kind, 'CNY').mode, 'off');
  // 翻訳しない形（英語の表示 × 英語圏の通貨）で換算がある時は換算だけ
  const en = screenState('USD', 'en', ENVS[3][1], true);
  equal(en.screen.translate, false);
  const enWiring = resolveSmartCameraWiring(en.screen, conversion.kind, 'USD');
  equal(enWiring.mode, 'convert');
  equal(enWiring.plan, null);
  equal(resolveSmartCameraWiring(en.screen, 'hidden', 'USD').mode, 'off');
  // 層：translate の形（plan がある）では価格の行だけに絞らない・文言は翻訳と換算の形のキー
  const jp = screenState('USD', 'ja', null, false);
  const jpWiring = resolveSmartCameraWiring(jp.screen, conversion.kind, 'USD');
  equal(jpWiring.mode, 'both');
  notEqual(jpWiring.plan, null);
});

// ─── 5. 訳元＝訳先の要求を送らない ────────────────────────────────────────────────

test('訳元＝訳先の組を送らない：13表示言語 × 33通貨 × 端末の環境10 × 文の見本で、メモ候補の翻訳の要求・スマートカメラの行ごとの訳元に、訳先と同じ言語が 0', async (t) => {
  const norm = (id) => fromDeviceIdentifier(id) ?? id;
  let requestsChecked = 0;
  let linesChecked = 0;
  for (const display of APP_LANGUAGES) {
    for (const local of CURRENCY_CODES) {
      for (const [envName, env] of ENVS) {
        const ns = screenState(local, display, env, true);
        if (ns.screen.plan == null || !ns.screen.translate) continue;
        const requests = memoTranslationRequests(SENTENCES, ns.screen.plan, ns.screen.targetLanguage, ns.supported);
        for (const request of requests) {
          requestsChecked += 1;
          const target = request.params.targetLanguage ?? 'ja';
          notEqual(norm(request.params.sourceLanguage), norm(target), `メモ ${display}×${local} ${envName}`);
        }
        for (const text of SENTENCES) {
          const source = lineSourceForNative(text, ns.screen.plan, ns.supported);
          if (source == null) continue;
          linesChecked += 1;
          notEqual(norm(source), norm(ns.screen.targetLanguage), `行 ${display}×${local} ${envName} ${JSON.stringify(text)}`);
        }
      }
    }
  }
  t.diagnostic(`訳元＝訳先の要求：メモの要求 ${requestsChecked} 件・行ごとの訳元 ${linesChecked} 件で 0`);
  ok(requestsChecked > 1000 && linesChecked > 10000);
});

test('メモ候補（表示 ja 以外）：訳元の組を最初に出た順に1つずつ順に送る・訳元の無い行は原文1段・引数は端末の識別子・組ごとに世代を確かめ古ければ残りを送らない・例外は残りを失敗にする', async () => {
  const env = { osSupported: true, supportedLanguages: ['zh-TW', 'zh', 'en', 'ja', 'ko', 'pt', 'es'] };
  const lines = ['チーズ', 'CHEESE', '牠肉', '떡봶이', '12.50'];
  // 表示 en × JPY：ja（行0・2）→ ko（行3）。CHEESE は英語（訳先と同じ）・12.50 は文字無し → 原文1段
  const ns = screenState('JPY', 'en', env, true);
  // 順に送る（前の組が終わってから次を始める）
  const log = [];
  const published = [];
  const genRef = { current: 7 };
  const requests = memoTranslationRequests(lines, ns.screen.plan, ns.screen.targetLanguage, ns.supported);
  deepEqual(requests.map((r) => [r.source, r.lineIndexes, r.params.sourceLanguage, r.params.targetLanguage]), [
    ['ja', [0, 2], 'ja', 'en'],
    ['ko', [3], 'ko', 'en'],
  ]);
  await runMemoTranslation({
    memoLines: lines,
    requests,
    generation: 7,
    currentGeneration: () => genRef.current,
    translate: async (params) => {
      log.push(`start:${params.sourceLanguage}`);
      await tick();
      log.push(`end:${params.sourceLanguage}`);
      return { generation: params.generation, candidates: params.lines.map((line) => ({ originalText: line, requestedSourceLanguage: params.sourceLanguage, translationStatus: 'translated', translatedText: `T${line}` })) };
    },
    publish: (value) => published.push(value),
  });
  deepEqual(log, ['start:ja', 'end:ja', 'start:ko', 'end:ko']);
  // まず原文の候補：組に入る行は pending・入らない行は idle（requestedSourceLanguage を持たない）
  deepEqual(published[0].map((c) => c.translationStatus), ['pending', 'idle', 'pending', 'pending', 'idle']);
  equal('requestedSourceLanguage' in published[0][1], false);
  deepEqual(published[0].map((c) => c.originalText), lines);
  // 結果は行の番号で元の並びへ
  const last = published[published.length - 1];
  deepEqual(last.map((c) => c.translationStatus), ['translated', 'idle', 'translated', 'translated', 'idle']);
  deepEqual(last.map((c) => c.originalText), lines);
  equal(published.length, 3);

  // 組の途中で世代が進んだら、残りの組を送らず捨てる
  const calls = [];
  const published2 = [];
  const genRef2 = { current: 3 };
  await runMemoTranslation({
    memoLines: lines,
    requests: memoTranslationRequests(lines, ns.screen.plan, ns.screen.targetLanguage, ns.supported),
    generation: 3,
    currentGeneration: () => genRef2.current,
    translate: async (params) => {
      calls.push(params.sourceLanguage);
      genRef2.current += 1;
      return { generation: params.generation, candidates: params.lines.map((line) => ({ originalText: line, translationStatus: 'translated', translatedText: 'x' })) };
    },
    publish: (value) => published2.push(value),
  });
  deepEqual(calls, ['ja']);
  equal(published2.length, 1, '原文の候補だけ（古い結果は入れない）');

  // 2組目で例外：1組目の訳は残し、まだ翻訳待ちの行を失敗にする
  const published3 = [];
  let n = 0;
  await runMemoTranslation({
    memoLines: lines,
    requests: memoTranslationRequests(lines, ns.screen.plan, ns.screen.targetLanguage, ns.supported),
    generation: 1,
    currentGeneration: () => 1,
    translate: async (params) => {
      n += 1;
      if (n === 2) throw new Error('boom');
      return { generation: 1, candidates: params.lines.map((line) => ({ originalText: line, translationStatus: 'translated', translatedText: 'x' })) };
    },
    publish: (value) => published3.push(value),
  });
  deepEqual(published3[published3.length - 1].map((c) => c.translationStatus), ['translated', 'idle', 'translated', 'failed', 'idle']);
  equal(published3[published3.length - 1][3].errorCode, 'translation_failed');

  // 端末の識別子：簡体の訳先は一覧の zh・繁体の訳元は zh-TW
  const zh = screenState('TWD', 'zh-Hans', env, true);
  const zhRequests = memoTranslationRequests(['會員價'], zh.screen.plan, zh.screen.targetLanguage, zh.supported);
  deepEqual(zhRequests.map((r) => r.params), [{ lines: ['會員價'], sourceLanguage: 'zh-TW', targetLanguage: 'zh' }]);
});

test('表示 ja の7通貨以外（26通貨）で、表示 ja の旅行が変わること：翻訳が始まる通貨と、同じ文字種の現地の言語が2つ以上あって推定で訳す通貨（数を固定する）', (t) => {
  const others = CURRENCY_CODES.filter((code) => !SEVEN.includes(code));
  equal(others.length, 26);
  const translates = [];
  const multiLanguage = [];
  const estimated = [];
  for (const local of others) {
    const ns = screenState(local, 'ja', null, false);
    equal(ns.screen.plan.kind, 'general');
    if (ns.screen.translate) {
      translates.push(local);
      const { languages, readableScripts } = ns.screen.plan;
      // 現地の言語が2つ以上ある（AED・HKD・INR のように、文字種が別で、表示言語の訳先 ja が入らない物も含む）
      if (languages.length >= 2) multiLanguage.push(local);
      // OCR が読む文字種の中に、同じ文字種の現地の言語が2つ以上ある＝文字からは区別できず、表の先頭で推定して訳す
      const perScript = new Map();
      for (const language of languages) perScript.set(scriptOfLocalLanguage(language), (perScript.get(scriptOfLocalLanguage(language)) ?? 0) + 1);
      if ([...perScript].some(([script, n]) => readableScripts.has(script) && n >= 2)) estimated.push(local);
    }
  }
  t.diagnostic(`表示 ja × 26通貨：翻訳が始まる ${translates.length} 通貨（${translates.join(' ')}）・現地の言語が2つ以上 ${multiLanguage.length} 通貨（${multiLanguage.join(' ')}）・うち推定で訳す ${estimated.length} 通貨（${estimated.join(' ')}）`);
  deepEqual(translates.sort(), ['AED', 'AUD', 'BRL', 'CAD', 'CHF', 'CNY', 'CZK', 'DKK', 'HKD', 'HUF', 'IDR', 'INR', 'MXN', 'MYR', 'NOK', 'NZD', 'PHP', 'PLN', 'SEK', 'SGD', 'TRY', 'VND', 'ZAR'].sort());
  // OCR が読めない文字（アラビア文字・ヘブライ文字）だけの現地の言語の通貨は、表示 ja でも要否が偽（翻訳しない）
  for (const local of ['EGP', 'ILS', 'SAR']) equal(screenState(local, 'ja', null, false).screen.translate, false, local);
  deepEqual(multiLanguage.sort(), ['AED', 'CAD', 'CHF', 'HKD', 'INR', 'MYR', 'PHP', 'SGD', 'ZAR']);
  // 推定は同じ文字種の言語が2つ以上ある6通貨だけ。AED・HKD・INR はラテン文字の現地の言語が en だけなので推定ではない
  deepEqual(estimated.sort(), ['CAD', 'CHF', 'MYR', 'PHP', 'SGD', 'ZAR']);
});

// ─── 6. 配線の構造（数えて固定する） ───────────────────────────────────────────────

test('配線の構造：画面は core の関数を呼んで結ぶだけ（数えて固定）。index.tsx に今の旧い表・既定の訳先・言語の比較が無い', () => {
  const index = strip(INDEX);
  equal(count(index, /\bgetTranslationSourceLanguage\b/g), 0);
  equal(count(index, /\bDEFAULT_TARGET_LANGUAGE\b/g), 0);
  equal(count(index, /\bcreatePendingCandidates\b/g), 0);
  equal(count(index, /\buseScreenTranslation\(/g), 1);
  equal(count(index, /\bmemoTranslationRequests\(/g), 1);
  equal(count(index, /\brunMemoTranslation\(/g), 1);
  equal(count(index, /\bresolveSmartCameraWiring\(/g), 1);
  equal(count(index, /\btranslateMemoLines\b/g), 2, 'import と、runMemoTranslation に渡す1か所だけ');
  ok(/translate: translateMemoLines,/.test(index));
  equal(count(index, /\bPromise\.all\b/g), 0);
  equal(count(index, /ocrPriceReadingEnabled/g), 0, '値札を読めるかは core が決める');
  // 言語の比較・'ja' の判定を画面に書かない
  for (const [name, code] of [['index.tsx', index], ['SmartCameraLayer.tsx', strip(LAYER)], ['translation.tsx', strip(TAB)]]) {
    equal(count(code, /===\s*['"]ja['"]|!==\s*['"]ja['"]|['"]ja['"]\s*===|['"]ja['"]\s*!==/g), 0, `${name} の ja の比較`);
  }
  equal(count(strip(LAYER), /\bresolveSourceLanguageForText\b/g), 0);
  equal(count(strip(LAYER), /\blineSourceForNative\(/g), 2, '対象の組み立てと、訳文の引き当て');
  ok(/enabled: active && plan != null,/.test(strip(LAYER)), '翻訳しない形では何も送らない');
  ok(/targetLanguage: targetLanguage \?\? '',/.test(strip(LAYER)));
  const tab = strip(TAB);
  equal(count(tab, /\bgetTranslationEnvironment\b/g), 0, '端末の対応言語を別に読み直さない');
  equal(count(tab, /\bgetTranslationSourceLanguage\b/g), 0);
  equal(count(tab, /\bresolveInitialLanguages\b/g), 0);
  equal(count(tab, /\buseScreenTranslation\(/g), 1);
  equal(count(tab, /\bresolveTabInitialLanguages\(/g), 1);
});

test('配線の構造：memo-translation-flow は組を順に送る（for の中の await・Promise.all なし）・組ごとと失敗の時に世代を確かめる。hook は文字列の依存だけ・分岐なし', () => {
  const flowCode = strip(read('./memo-translation-flow.ts'));
  equal(count(flowCode, /for \(const request of requests\) \{/g), 2, '原文の候補を作る for と、組を順に送る for');
  equal(count(flowCode, /await translate\(/g), 1);
  equal(count(flowCode, /\bPromise\.all\b/g), 0);
  equal(count(flowCode, /currentGeneration\(\)/g), 2, '例外の時と、結果を受けた時');
  ok(/const isStale = result\.generation !== currentGeneration\(\);\s*onResult\?\.\(result, isStale\);\s*if \(isStale\) return;/.test(flowCode), '古ければ残りの組を送らず捨てる');
  ok(/if \(generation !== currentGeneration\(\)\) return;\s*publish\(failPendingMemoCandidates\(candidates\)\);/.test(flowCode));
  const awaitIndex = flowCode.indexOf('await translate(');
  ok(flowCode.lastIndexOf('for (const request of requests)') < awaitIndex, 'await は組を順に送る for の中');
  equal(count(flowCode, /\bfetch\b|\blocalStorage\b|\bkv\b|\bsqlite\b|\bAsyncStorage\b/gi), 0, '翻訳の内容を保存しない');
  // hook
  const hook = strip(read('../hooks/use-screen-translation.ts'));
  ok(/\[local, display, decided, language, deviceId, fallbackFrom, chosen, pending\],/.test(hook), 'screen の依存は文字列・真偽だけ（U8：選んだ言語の文字列と、読み込み中の真偽を足した）');
  ok(/\[screen, supported, environment, reloadSupportedLanguages, localLanguage, chooseLocalLanguage\]/.test(hook));
  ok(/\[screen\.plan, tripId, fromRegions\]/.test(hook), '選択の行の依存は計画と旅行の id と、国・地域からの候補の印（2026-12-27 GX-09）');
  ok(/\[tripId\]\);/.test(hook), '選ぶ関数の依存は旅行の id だけ');
  equal(count(hook, /\buseTranslationTarget\(\)/g), 1);
  equal(count(hook, /\bresolveScreenTranslation\(/g), 1);
  equal(count(hook, /\bif\b|\belse\b|\bswitch\b|\btry\b|\bcatch\b|&&|\|\|/g), 0, '分岐なし（?? と ?. だけ）');
  equal(count(hook, /\?[^?.\n]*:/g), 0, '三項演算子なし');
  // 層の依存（描くたびに作り直さない）
  const layer = strip(LAYER);
  ok(/\[entries, plan, supported\],/.test(layer));
  // 画面（index）の smartCamera に渡す値は文字列・真偽と、core が返した物だけ
  ok(/plan: smartCameraWiring\.plan,\s*supported: supportedLanguages,\s*targetLanguage: smartCameraWiring\.targetLanguage,\s*unsupportedTarget: smartCameraWiring\.unsupportedTarget,/.test(strip(INDEX)));
});

test('値札を読めない通貨：換算の行は出さない（形は翻訳だけ）。画面の smartCamera の換算も null。換算だけの形の文言は翻訳と換算の形のキーを使う（変異の取りこぼしの追加）', () => {
  // 読める通貨：7 通貨と GX-19 の 16 通貨（6 通貨は H-X74＝A で開いた。ZAR は控えめな形で開けた。香港ドルほかは閉じたまま＝換算の行は出ない。H-X68）
  const READABLE = new Set([...SEVEN, 'AUD', 'CAD', 'NZD', 'SGD', 'MXN', 'IDR', 'VND', 'MYR', 'PHP', 'TRY', 'BRL', 'SEK', 'NOK', 'DKK', 'PLN', 'ZAR']);
  let checked = 0;
  for (const local of CURRENCY_CODES.filter((code) => !READABLE.has(code))) {
    const conversion = makeConversion(local, 'JPY', 150);
    for (const [, env] of ENVS) {
      const ns = screenState(local, 'ja', env, true);
      const wiring = resolveSmartCameraWiring(ns.screen, conversion.kind, local);
      equal(wiring.showConversion, false, `showConversion ${local}`);
      equal(wiring.mode, ns.screen.translate ? 'translate' : 'off', `形 ${local}`);
      const { smartCamera } = newSmartCamera({ local, ns, smartCameraConversion: conversion });
      if (smartCamera != null) equal(smartCamera.conversion, null, `換算 ${local}`);
      checked += 1;
    }
  }
  equal(checked, (CURRENCY_CODES.length - READABLE.size) * ENVS.length);
  // 開いた通貨が増えて、読めない通貨は 10
  ok(checked >= 10 * ENVS.length);
  // 値札を読める通貨・訳先 null（換算だけ）は、換算の行を出す
  const usd = makeConversion('USD', 'JPY', 150);
  const noTarget = screenState('USD', 'id', { osSupported: true, supportedLanguages: ['ja', 'ko'] }, true);
  equal(newSmartCamera({ local: 'USD', ns: noTarget, smartCameraConversion: usd }).smartCamera.conversion, usd);
  // 換算だけの形の文言：専用のキー（`*.convertOnly`）。翻訳と換算の形・翻訳だけのキーにしない（基準通貨が円でも {currency} 入り）
  for (const home of ['JPY', 'EUR']) {
    const conversion = makeConversion('USD', home, 150);
    deepEqual(smartCameraToggleLabels(conversion, false), smartCameraLabels('convert', home), home);
    notEqual(smartCameraToggleLabels(conversion, false).on, smartCameraToggleLabels(conversion, true).on);
  }
  notEqual(smartCameraToggleLabels(makeConversion('USD', 'JPY', 150), false).on, smartCameraToggleLabels(null, true).on);
});

test('翻訳タブ：一覧に同じ言語の別の識別子が並ぶ時、訳先と同じ言語を訳元にしない（識別子を正規化して比べる）', () => {
  const got = resolveTabInitialLanguages({ supported: ['zh-Hant', 'zh-TW', 'ko'], plan: null, targetLanguage: 'zh-Hant' });
  deepEqual(got, { source: 'ko', target: 'zh-Hant' });
});

test('層の構造：翻訳しない形（plan が null）では文字の行を並べず・翻訳の対象も空', () => {
  const layer = strip(LAYER);
  ok(/const shownEntries = plan == null \? entries\.filter\(\(entry\) => entry\.kind === 'price'\) : entries;/.test(layer));
  ok(/plan == null\s*\?\s*\[\]/.test(layer));
});

test('画面の式を実行：スマートカメラは iOS だけ（Android・web は出さない）。表示 ja（今の7通貨）でも ja 以外でも同じ（X04）', () => {
  const conversion = makeConversion('USD', 'JPY', 150);
  for (const [display, local] of [['ja', 'USD'], ['ja', 'KRW'], ['ja', 'AUD'], ['en', 'JPY'], ['en', 'USD'], ['ko', 'JPY']]) {
    const ns = screenState(local, display, ENVS[3][1], true);
    const withConversion = makeConversion(local, 'JPY', 150);
    notEqual(newSmartCamera({ local, ns, smartCameraConversion: withConversion, os: 'ios' }).smartCamera, null, `${display}×${local} ios`);
    for (const os of ['android', 'web', 'windows']) {
      equal(newSmartCamera({ local, ns, smartCameraConversion: withConversion, os }).smartCamera, null, `${display}×${local} ${os}`);
    }
  }
  ok(conversion != null);
});

test('画面の式を実行：メモ候補の訳先は画面の訳先（表示言語・端末の識別子）。ja に固定しない（X05）。訳元は訳先と違う', async () => {
  const lines = ['チーズ', 'CHEESE'];
  const env = { osSupported: true, supportedLanguages: ['zh-TW', 'zh', 'en', 'ja', 'ko', 'pt', 'es', 'fr'] };
  let checked = 0;
  for (const [display, local, expected] of [['en', 'JPY', 'en'], ['ko', 'JPY', 'ko'], ['zh-Hans', 'JPY', 'zh'], ['zh-Hant', 'JPY', 'zh-TW'], ['fr', 'JPY', 'fr'], ['es', 'KRW', 'es']]) {
    const ns = screenState(local, display, env, true);
    const result = await runNewMemo({ ns, memoLines: lines, scenario: 'ok' });
    ok(result.calls.length >= 1, `${display}×${local} 呼び出し`);
    for (const call of result.calls) {
      equal(call.targetLanguage, expected, `${display}×${local} 訳先`);
      notEqual(call.sourceLanguage, call.targetLanguage, `${display}×${local} 訳元`);
      checked += 1;
    }
  }
  ok(checked >= 6);
});

test('メモ候補の流れ：途中の組で例外が起きたら、残りの組を送らず、翻訳待ちを失敗にして終わる（F03）', async () => {
  const env = { osSupported: true, supportedLanguages: ['en', 'ja', 'ko', 'th'] };
  const lines = ['チーズ', '떡봶이', 'ราคา'];
  const ns = screenState('JPY', 'en', env, true);
  const requests = memoTranslationRequests(lines, ns.screen.plan, ns.screen.targetLanguage, ns.supported);
  equal(requests.length, 3);
  for (const failAt of [1, 2]) {
    const calls = [];
    const published = [];
    await runMemoTranslation({
      memoLines: lines,
      requests,
      generation: 1,
      currentGeneration: () => 1,
      translate: async (params) => {
        calls.push(params.sourceLanguage);
        if (calls.length === failAt) throw new Error('boom');
        return { generation: 1, candidates: params.lines.map((line) => ({ originalText: line, translationStatus: 'translated', translatedText: 'x' })) };
      },
      publish: (value) => published.push(value),
    });
    equal(calls.length, failAt, `例外の組で止まる（failAt=${failAt}）`);
    const last = published[published.length - 1].map((c) => c.translationStatus);
    equal(last.filter((s) => s === 'pending').length, 0, '翻訳待ちを残さない');
    equal(last.filter((s) => s === 'failed').length, 3 - (failAt - 1), '済んだ組の訳は残し、残りを失敗にする');
  }
});

test('U4 で変えない物：換算・価格の候補・保存の値・extract-prices・保護パスは、この単位の差分に入らない（ファイルの存在と中身の基本の形だけ確かめる）', () => {
  // 保存の経路（save-values-core）・DB・課金・フラグを、新しい配線のファイルが import しない
  for (const rel of ['./memo-translation-flow.ts', '../hooks/use-screen-translation.ts', './translation-plan-core.ts', './supported-languages-store.ts']) {
    const code = strip(read(rel));
    const imports = [...code.matchAll(/^import (?:type )?[^;]*? from '([^']+)';/gm)].map((m) => m[1]);
    deepEqual(imports.filter((dep) => /save-values|use-history|@\/db|\/db\/|billing|purchases|proplus|feature-flags|@\/config\/limits|@\/lib\/fx/.test(dep)), [], rel);
  }
});
