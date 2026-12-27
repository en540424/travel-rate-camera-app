/**
 * 画面の結線を構文木で固定する（GX-09 U4 の検品の条件(a)）。
 * 純粋関数に出せる判断は translation-wiring.test.mjs が実行で確かめる。ここは「画面が core の関数に正しい物を渡しているか」だけ。
 * 文字列の一致でなく構文木（呼び出しの引数・JSX の属性・オブジェクトのプロパティ・宣言の数）で見るので、
 * 同じ名前の定義し直し・別の式への差し替え・属性の差し替え（plan={null} など）で抜けない。
 * 試験の出力は t.diagnostic だけ（標準出力へ直接書かない）。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import ts from 'typescript';

import {
  callsOf,
  declarationCount,
  destructuredFrom,
  findAll,
  jsxElements,
  norm,
  objectProps,
  parseSource,
  typeMembers,
  variableInitializer,
} from './ts-source-helpers.mjs';

const src = (rel) => parseSource(new URL(rel, import.meta.url));
const INDEX = src('../app/(tabs)/index.tsx');
const TAB = src('../app/(tabs)/translation.tsx');
const LAYER = src('../components/live-text/SmartCameraLayer.tsx');
const NATIVE = src('../components/camera/CameraPreview.native.tsx');
const PREVIEW = src('../components/camera/CameraPreview.tsx');
const PREVIEW_WEB = src('../components/camera/CameraPreview.web.tsx');
const HOOK = src('../hooks/use-screen-translation.ts');
const FLOW = src('./memo-translation-flow.ts');

const objectArg = (call, index = 0) => {
  const arg = call.arguments[index];
  ok(arg && ts.isObjectLiteralExpression(arg), 'オブジェクトの引数');
  return objectProps(arg);
};

test('CameraPreview（native）：SmartCameraLayer へ、smartCamera の同じ名前のプロパティをそのまま渡す（plan={null}・supported・unsupportedTarget の抜けを許さない）', () => {
  equal(declarationCount(NATIVE, 'smartCamera'), 1, 'smartCamera は引数の1つだけ（定義し直さない）');
  const layers = jsxElements(NATIVE, 'SmartCameraLayer');
  equal(layers.length, 1);
  const { attrs, spreads } = layers[0];
  deepEqual(spreads, []);
  for (const name of ['plan', 'supported', 'targetLanguage', 'unsupportedTarget', 'fallbackFrom', 'localLanguage', 'onChooseLocalLanguage', 'enabled', 'onToggle', 'conversion']) {
    equal(attrs.get(name), `smartCamera.${name}`, name);
  }
  equal(attrs.get('currency'), 'currency');
  // 属性は決めた物だけ（足し引きを検知）
  equal(attrs.get('away'), '!active'); // UX-03：カメラの画面を離れたら、読み上げの覚えを捨てる
  deepEqual([...attrs.keys()].sort(), ['away', 'cameraReady', 'conversion', 'currency', 'enabled', 'fallbackFrom', 'localLanguage', 'onChooseLocalLanguage', 'onToggle', 'paused', 'plan', 'supported', 'targetLanguage', 'unsupportedTarget']);
  // smartCamera の型の実体は SmartCameraOptions（plan・supported・targetLanguage・unsupportedTarget・enabled・onToggle・conversion）
  const decl = findAll(NATIVE, (node) => ts.isTypeAliasDeclaration(node) && node.name.text === 'SmartCameraOptions');
  equal(decl.length, 1);
  deepEqual(typeMembers(decl[0].type).sort(), ['conversion', 'enabled', 'fallbackFrom', 'localLanguage', 'onChooseLocalLanguage', 'onToggle', 'plan', 'supported', 'targetLanguage', 'unsupportedTarget']);
});

test('CameraPreview（共通・web）：smartCamera の型が、画面（index）が渡す7つのプロパティを持つ', () => {
  for (const [name, sf] of [['CameraPreview.tsx', PREVIEW], ['CameraPreview.web.tsx', PREVIEW_WEB]]) {
    const props = findAll(sf, (node) => ts.isPropertySignature(node) && node.name.getText() === 'smartCamera');
    equal(props.length, 1, name);
    const union = props[0].type;
    const literal = ts.isUnionTypeNode(union) ? union.types.find(ts.isTypeLiteralNode) : union;
    ok(literal, name);
    deepEqual(typeMembers(literal).sort(), ['conversion', 'enabled', 'fallbackFrom', 'localLanguage', 'onChooseLocalLanguage', 'onToggle', 'plan', 'supported', 'targetLanguage', 'unsupportedTarget'], name);
  }
});

test('index.tsx：iOS の判定・smartCamera に渡す物（plan・supported・訳先・案内・換算）・CameraPreview への受け渡し', () => {
  for (const name of ['translationScreen', 'supportedLanguages', 'smartCameraWiring', 'smartCamera', 'currencyForDisplay']) {
    equal(declarationCount(INDEX, name), 1, `${name} は1回だけ宣言する（同じ名前の定義し直しを許さない）`);
  }
  const smartCamera = variableInitializer(INDEX, 'smartCamera');
  ok(smartCamera && ts.isConditionalExpression(smartCamera));
  equal(norm(smartCamera.condition), "Platform.OS === 'ios' && smartCameraWiring.mode !== 'off'", 'iOS の判定（X04）');
  equal(norm(smartCamera.whenFalse), 'null');
  ok(ts.isObjectLiteralExpression(smartCamera.whenTrue));
  const props = objectProps(smartCamera.whenTrue);
  deepEqual(Object.fromEntries(props), {
    plan: 'smartCameraWiring.plan',
    supported: 'supportedLanguages',
    targetLanguage: 'smartCameraWiring.targetLanguage',
    unsupportedTarget: 'smartCameraWiring.unsupportedTarget',
    fallbackFrom: 'smartCameraWiring.fallbackFrom',
    localLanguage: 'localLanguage',
    onChooseLocalLanguage: 'chooseLocalLanguage',
    enabled: 'smartCameraEnabled',
    onToggle: 'handleToggleSmartCamera',
    conversion: 'smartCameraWiring.showConversion ? smartCameraConversion : null',
  });
  // 形は core が決める（呼び出しの引数）
  const wiring = callsOf(variableInitializer(INDEX, 'smartCameraWiring').parent.parent, 'resolveSmartCameraWiring');
  equal(wiring.length, 1);
  deepEqual(wiring[0].arguments.map(norm), ['translationScreen', 'smartCameraConversion?.kind ?? null', 'currencyForDisplay']);
  // CameraPreview へそのまま渡す
  const previews = jsxElements(INDEX, 'CameraPreview');
  equal(previews.length, 1);
  equal(previews[0].attrs.get('smartCamera'), 'smartCamera');
});

test('index.tsx：画面の翻訳の状態は、旅行の有無に関係なく「入力の通貨（currencyForDisplay）」で決める（旅行なしの ja の利用者が翻訳を失わない・X07）', () => {
  equal(norm(variableInitializer(INDEX, 'currencyForDisplay')), 'entryLocalCurrency(activeTrip, selectedCurrency)');
  const calls = callsOf(INDEX, 'useScreenTranslation');
  equal(calls.length, 1);
  deepEqual(calls[0].arguments.map(norm), ['currencyForDisplay', 'activeTrip?.id ?? null']);
  const screen = destructuredFrom(INDEX, 'translationScreen');
  equal(screen.property, 'screen');
  equal(screen.init, calls[0]);
  const supported = destructuredFrom(INDEX, 'supportedLanguages');
  equal(supported.property, 'supported');
  equal(supported.init, calls[0]);
});

test('index.tsx：メモ候補の翻訳は、画面の訳先（translationScreen.targetLanguage）・端末の一覧・計画を core へ渡し、組を順に送る（メモの訳先を ja に固定しない・X05）', () => {
  const fns = findAll(INDEX, (node) => ts.isFunctionDeclaration(node) && node.name?.text === 'startMemoTranslation');
  equal(fns.length, 1);
  const fn = fns[0];
  const requests = callsOf(fn, 'memoTranslationRequests');
  equal(requests.length, 1);
  deepEqual(requests[0].arguments.map(norm), [
    'memoLines',
    'translationScreen.translate ? translationScreen.plan : null',
    'translationScreen.targetLanguage',
    'supportedLanguages',
  ]);
  const runs = callsOf(fn, 'runMemoTranslation');
  equal(runs.length, 1);
  const props = objectArg(runs[0]);
  equal(props.get('memoLines'), 'memoLines');
  equal(props.get('requests'), 'requests');
  equal(props.get('generation'), 'generation');
  equal(props.get('currentGeneration'), '() => translationGenerationRef.current');
  equal(props.get('translate'), 'translateMemoLines');
  equal(props.get('publish'), 'setMemoCandidates');
  // 翻訳しない時は候補を null へ戻して返る
  const guard = findAll(fn, (node) => ts.isIfStatement(node) && norm(node.expression) === 'requests.length === 0');
  equal(guard.length, 1);
  ok(/setMemoCandidates\(null\)/.test(guard[0].thenStatement.getText()));
});

test('翻訳タブ：端末の環境は同じ入れ物（useScreenTranslation）から core の tabEnvironmentView で見る。初期の言語は core の resolveTabInitialLanguages（T01・T02。2026-12-27：訳先が決まるまでは決めない）', () => {
  for (const name of ['osSupported', 'supportedLanguages', 'translationScreen', 'environment', 'reloadSupportedLanguages', 'planTargetLanguage', 'initialLanguages']) {
    equal(declarationCount(TAB, name), 1, `${name} は1回だけ宣言する`);
  }
  const calls = callsOf(TAB, 'useScreenTranslation');
  equal(calls.length, 1);
  deepEqual(calls[0].arguments.map(norm), ['activeTrip?.base_currency ?? null', 'activeTrip?.id ?? null']);
  for (const [name, property] of [['translationScreen', 'screen'], ['environment', 'environment'], ['reloadSupportedLanguages', 'reloadSupportedLanguages']]) {
    const d = destructuredFrom(TAB, name);
    equal(d.property, property, name);
    equal(d.init, calls[0], name);
  }
  const view = callsOf(TAB, 'tabEnvironmentView');
  equal(view.length, 1);
  deepEqual(view[0].arguments.map(norm), ['environment']);
  for (const name of ['osSupported', 'supportedLanguages']) {
    const d = destructuredFrom(TAB, name);
    equal(d.property, name);
    equal(d.init, view[0], name);
  }
  // 端末の環境を別に読まない・旧い訳元の表を使わない
  equal(callsOf(TAB, 'getTranslationEnvironment').length, 0);
  equal(callsOf(TAB, 'getTranslationSourceLanguage').length, 0);
  equal(callsOf(TAB, 'resolveInitialLanguages').length, 0);
  // 初期の言語
  equal(norm(variableInitializer(TAB, 'planTargetLanguage')), 'translationScreen.target?.language ?? null');
  const memo = variableInitializer(TAB, 'initialLanguages');
  ok(ts.isCallExpression(memo) && memo.expression.getText() === 'useMemo');
  deepEqual(memo.arguments[1].elements.map(norm), ['decided', 'supportedLanguages', 'translationScreen.plan', 'planTargetLanguage']);
  // 訳先が決まるまでは言語を決めない（決まる前に日本語の利用者の式へ落ちて送らない）
  equal(destructuredFrom(TAB, 'decided').init.getText(), 'translationScreen');
  ok(/^\(?decided \? resolveTabInitialLanguages\(.*\) : null\)?$/s.test(memo.arguments[0].body.getText()));
  const inner = callsOf(memo, 'resolveTabInitialLanguages');
  equal(inner.length, 1);
  deepEqual(Object.fromEntries(objectArg(inner[0])), { supported: 'supportedLanguages', plan: 'translationScreen.plan', targetLanguage: 'planTargetLanguage' });
});

test('翻訳タブ：開いた時（フォーカス）に読み直しを呼ぶ。描くたびには呼ばない（useFocusEffect の中だけ）', () => {
  const focus = callsOf(TAB, 'useFocusEffect').filter((call) => /reloadSupportedLanguages\(\)/.test(call.getText()));
  equal(focus.length, 1);
  const callback = focus[0].arguments[0];
  ok(ts.isCallExpression(callback) && callback.expression.getText() === 'useCallback');
  deepEqual(callback.arguments[1].elements.map(norm), ['reloadSupportedLanguages']);
  // 読み直しの呼び出しは、この1か所だけ
  const direct = findAll(TAB, (node) => ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'reloadSupportedLanguages');
  equal(direct.length, 1);
});

test('hook：screen の依存は文字列・真偽だけ。読み直しの関数は別の hook（useReloadSupportedLanguages）から', () => {
  const resolve = callsOf(HOOK, 'resolveScreenTranslation');
  equal(resolve.length, 1);
  deepEqual([...objectArg(resolve[0]).keys()], ['local', 'display', 'decided', 'language', 'deviceId', 'fallbackFrom', 'localLanguage']);
  equal(objectArg(resolve[0]).get('localLanguage'), '{ chosen, pending }', 'U8：選んだ言語と読み込み中だけを渡す');
  const memos = callsOf(HOOK, 'useMemo');
  const deps = memos.map((call) => call.arguments[1].elements.map(norm));
  deepEqual(deps, [
    ['local', 'display', 'decided', 'language', 'deviceId', 'fallbackFrom', 'chosen', 'pending'],
    // 2026-12-27 GX-09：行に「国・地域から」の印を付けるので、印の真偽を足した
    ['screen.plan', 'tripId', 'fromRegions'],
    ['screen', 'supported', 'environment', 'reloadSupportedLanguages', 'localLanguage', 'chooseLocalLanguage'],
  ]);
  equal(callsOf(HOOK, 'useReloadSupportedLanguages').length, 1);
});

test('SmartCameraLayer：翻訳しない形（plan が null）では何も送らず文字の行も並べない。行ごとの訳元は core の lineSourceForNative', () => {
  const queue = callsOf(LAYER, 'useSceneTranslationQueue');
  equal(queue.length, 1);
  const props = objectArg(queue[0]);
  equal(props.get('enabled'), 'active && plan != null');
  equal(props.get('targetLanguage'), "targetLanguage ?? ''");
  equal(props.get('items'), 'translationItems');
  equal(norm(variableInitializer(LAYER, 'shownEntries')), "plan == null ? entries.filter((entry) => entry.kind === 'price') : entries");
  const items = variableInitializer(LAYER, 'translationItems');
  const conditional = findAll(items, ts.isConditionalExpression)[0];
  equal(norm(conditional.condition), 'plan == null');
  equal(norm(conditional.whenTrue), '[]');
  const sources = callsOf(LAYER, 'lineSourceForNative');
  equal(sources.length, 2);
  for (const call of sources) equal(norm(call.arguments[1]) + '|' + norm(call.arguments[2]), 'plan|supported');
  equal(callsOf(LAYER, 'resolveSourceLanguageForText').length, 0);
});

test('案内の文（U4 の残り）：SmartCameraLayer と翻訳タブは core の関数に正しい物を渡して出す（キーを画面に書かない）', () => {
  // 「対応していません」：計画・訳元の識別子・端末の一覧を渡す。訳先が無い案内は表示言語だけ
  const unsupported = callsOf(LAYER, 'unsupportedNotice');
  equal(unsupported.length, 1);
  deepEqual(unsupported[0].arguments.map(norm), ['plan', 'notice.sourceLanguage', 'supported']);
  const noTarget = callsOf(LAYER, 'noTargetNotice');
  equal(noTarget.length, 1);
  deepEqual(noTarget[0].arguments.map(norm), ['unsupportedTarget']);
  // 英語への切り替えの案内：計画と元の表示言語
  equal(norm(variableInitializer(LAYER, 'fallbackNote')), 'fallbackNotice(plan, fallbackFrom)');
  // 切り替え・案内の文言は形（計画があるか）で選ぶ
  equal(norm(variableInitializer(LAYER, 'labels')), 'smartCameraToggleLabels(conversion, plan != null)');
  // 文は noticeText を通す（t を渡す）。画面に unsupported・fallback のキーの文字列を書かない
  const texts = callsOf(LAYER, 'noticeText');
  equal(texts.length, 3);
  for (const call of texts) equal(norm(call.arguments[1]), 't');
  const keys = findAll(LAYER, (node) => ts.isStringLiteral(node) && /^(liveTranslation.notice.unsupported|translation.target.fallback)/.test(node.text));
  equal(keys.length, 0);
  // 案内は条件つきで描く（条件を外す・常に偽にする差し替えを許さない）
  const shows = (root, text) => findAll(root, (node) => ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken && norm(node.left) === text);
  equal(shows(LAYER, 'fallbackNote != null').length, 1);
  equal(shows(LAYER, 'unsupportedTarget != null').length, 1);
  equal(shows(TAB, 'fallbackNote != null').length, 1);
  // 翻訳タブ：いま選ばれている訳先が切り替えた訳先のままの時だけ
  equal(norm(variableInitializer(TAB, 'fallbackNote')), 'tabFallbackNotice(translationScreen.target, target)');
  const tabTexts = callsOf(TAB, 'noticeText');
  equal(tabTexts.length, 1);
  deepEqual(tabTexts[0].arguments.map(norm), ['fallbackNote', 't']);
  equal(findAll(TAB, (node) => ts.isStringLiteral(node) && node.text === 'translation.target.fallback').length, 0);
});

test('memo-translation-flow：例外の後は残りの組を送らず戻る（F03）・古い結果は捨てて戻る。組は for の中で1つずつ await する', () => {
  const fns = findAll(FLOW, (node) => ts.isFunctionDeclaration(node) && node.name?.text === 'runMemoTranslation');
  equal(fns.length, 1);
  const loops = findAll(fns[0], (node) => ts.isForOfStatement(node) && norm(node.expression) === 'requests');
  equal(loops.length, 1, '組を順に送る for');
  const loop = loops[0];
  const tries = findAll(loop, ts.isTryStatement);
  equal(tries.length, 1);
  const statements = tries[0].catchClause.block.statements;
  ok(ts.isReturnStatement(statements[statements.length - 1]), '例外の後は return');
  const awaits = findAll(loop, ts.isAwaitExpression);
  equal(awaits.length, 1);
  equal(findAll(fns[0], (node) => ts.isPropertyAccessExpression(node) && node.expression.getText() === 'Promise').length, 0, 'Promise.all を使わない');
  const stale = findAll(loop, (node) => ts.isIfStatement(node) && norm(node.expression) === 'isStale');
  equal(stale.length, 1);
  ok(ts.isReturnStatement(stale[0].thenStatement), '古い結果の後は return');
});

test('GX-09 の試験ファイルは標準出力へ直接書かない（console.log・process.stdout.write なし）：node 24 の test runner は、イベントの後に続く生の出力を読み違えて落ちる事がある', () => {
  for (const rel of [
    './translation-wiring.test.mjs',
    './translation-wiring-ast.test.mjs',
    './translation-plan-core.test.mjs',
    './supported-languages-reload.test.mjs',
    './translation-notice.test.mjs',
    './translation-language-select.test.mjs',
    './supported-languages-stall.test.mjs',
    './trip-local-language.test.mjs',
    './ai/ai-language-core.test.mjs',
    './ai/ai-any-pair-build.test.mjs',
    '../utils/conversion-display.test.mjs',
    './price-currency-marker.test.mjs',
  ]) {
    const sf = parseSource(new URL(rel, import.meta.url));
    const direct = findAll(sf, (node) => {
      if (!ts.isCallExpression(node)) return false;
      const callee = node.expression.getText();
      return /^console\.(log|info|debug)$/.test(callee) || callee === 'process.stdout.write';
    });
    equal(direct.length, 0, rel);
  }
  ok(readFileSync(new URL('./translation-wiring.test.mjs', import.meta.url), 'utf8').includes('t.diagnostic('));
});
