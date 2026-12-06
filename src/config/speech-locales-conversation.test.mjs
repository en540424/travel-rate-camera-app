/**
 * PX-04 案B（A3）：会話用の13言語の音声認識 locale の表（`speech-locales.ts` の `CONVERSATION_SPEECH_LOCALES`・`resolveConversationSpeechLocale`）。
 *
 * 実行: node --test src/config/speech-locales-conversation.test.mjs
 * 守るもの：13言語の locale が設計 §3-1 と同じ・地域は固定（pt は pt-BR だけ）・fallback で別の地域を拾わない・翻訳タブの表は変えない・このファイルは何も import しない。
 * 範囲：**この表が端末内で認識できるかは検証していない**（locale ごとの端末内の確認〈A2〉は実機。`id-ID`・`zh-TW` は Apple の端末内の音声入力の一覧に無い見込みで、未確認）。
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';

import ts from 'typescript';

register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const S = await import('./speech-locales.ts');
const C = await import('../lib/ai/ai-translation-core.ts');

/** 設計 §3-1 の「認識の locale（案）」の列（13言語の全部） */
const EXPECTED = {
  ja: 'ja-JP',
  en: 'en-US',
  ko: 'ko-KR',
  'zh-Hans': 'zh-CN',
  'zh-Hant': 'zh-TW',
  th: 'th-TH',
  es: 'es-ES',
  fr: 'fr-FR',
  de: 'de-DE',
  pt: 'pt-BR',
  id: 'id-ID',
  vi: 'vi-VN',
  it: 'it-IT',
};

test('L-1 13言語：並びは AI_RELAY_LANGUAGES と同じ・表のキーも同じ（言語が増減したら気づく）', () => {
  assert.deepEqual([...S.CONVERSATION_LANGUAGES], [...C.AI_RELAY_LANGUAGES]);
  assert.equal(S.CONVERSATION_LANGUAGES.length, 13);
  assert.deepEqual(Object.keys(S.CONVERSATION_SPEECH_LOCALES).sort(), [...S.CONVERSATION_LANGUAGES].sort());
});

test('L-2 13言語の locale が設計 §3-1 の表と完全に同じ（各言語1つ・地域つき）', () => {
  assert.deepEqual({ ...S.CONVERSATION_SPEECH_LOCALES }, EXPECTED);
  for (const code of S.CONVERSATION_LANGUAGES) {
    assert.equal(S.resolveConversationSpeechLocale(code), EXPECTED[code], code);
  }
});

test('L-3 pt は pt-BR だけ・別の地域（pt-PT）を作らない／言語の部分は言語コードと合う／形は 言語-地域', () => {
  assert.equal(S.resolveConversationSpeechLocale('pt'), 'pt-BR');
  assert.ok(!Object.values(S.CONVERSATION_SPEECH_LOCALES).includes('pt-PT'));
  for (const [code, locale] of Object.entries(S.CONVERSATION_SPEECH_LOCALES)) {
    assert.match(locale, /^[a-z]{2}-[A-Z]{2}$/, `${code}: 地域つき`);
    assert.equal(locale.split('-')[0], code.split('-')[0], `${code}: 別の言語を指さない`);
  }
  // 同じ locale を2言語が使わない（zh-Hans と zh-Hant は別の地域）
  assert.equal(new Set(Object.values(S.CONVERSATION_SPEECH_LOCALES)).size, 13);
});

test('L-4 完全一致だけ：表に無いコード・別の形・Object.prototype の名前・文字列でない値は null（fallback で別の地域を拾わない）', () => {
  const none = [
    '__proto__', 'constructor', 'toString', 'hasOwnProperty', 'valueOf', 'prototype',
    'pt-PT', 'pt-BR', 'zh', 'zh-HK', 'zh-CN', 'zh-TW', 'zh-hans', 'ZH-HANS', 'PT', 'JA', 'ja-JP', 'en-GB', 'en-US', 'es-MX', 'pt_BR', 'zh_Hans',
    ' ja', 'ja ', '', 'xx', 'ar', 'ru', 'tl',
    null, undefined, 0, 1, true, {}, [], ['ja'], () => 'ja', Symbol('ja'),
  ];
  for (const value of none) {
    assert.equal(S.resolveConversationSpeechLocale(value), null, String(typeof value === 'symbol' ? 'symbol' : JSON.stringify(value) ?? value));
  }
  // 引数は1つだけ：端末の一覧を渡して突き合わせる道が無い（翻訳タブの `resolveSpeechLocale` の fallback と違う）
  assert.equal(S.resolveConversationSpeechLocale.length, 1);
});

test('L-5 翻訳タブの `resolveSpeechLocale` は pt を pt-PT へ fallback しうる（この表がそれを避ける理由）／会話用は pt-BR', () => {
  const deviceList = ['pt-PT', 'pt-BR', 'zh-HK', 'zh-CN'];
  assert.deepEqual(S.resolveSpeechLocale('pt', deviceList), { status: 'fallback', locale: 'pt-PT' });
  assert.equal(S.resolveConversationSpeechLocale('pt'), 'pt-BR');
});

test('L-6 表は凍結されている（実行中に pt-PT へ書き換えられない）', () => {
  assert.ok(Object.isFrozen(S.CONVERSATION_SPEECH_LOCALES));
  assert.throws(() => {
    S.CONVERSATION_SPEECH_LOCALES.pt = 'pt-PT';
  }, TypeError);
  assert.throws(() => {
    S.CONVERSATION_SPEECH_LOCALES.xx = 'xx-XX';
  }, TypeError);
  assert.equal(S.resolveConversationSpeechLocale('pt'), 'pt-BR');
});

test('L-7 isConversationSpeechLocale：表にある13の locale だけ true', () => {
  for (const locale of Object.values(EXPECTED)) assert.equal(S.isConversationSpeechLocale(locale), true, locale);
  for (const value of ['pt-PT', 'pt', 'ja', 'zh-HK', 'en-GB', 'es-MX', '', 'constructor', '__proto__', null, undefined, 1, {}, ['ja-JP']]) {
    assert.equal(S.isConversationSpeechLocale(value), false, String(JSON.stringify(value)));
  }
});

test('L-8 翻訳タブの表は変えていない：13言語の候補の値（表にある5言語＋コード自身）を固定する', () => {
  const expected = {
    ja: 'ja-JP', en: 'en-US', ko: 'ko-KR', th: 'th-TH', 'zh-Hant': 'zh-TW', 'zh-Hans': 'zh-CN',
    // 表に無い7言語は、コード自身（推測で地域を足さない）
    es: 'es', fr: 'fr', de: 'de', pt: 'pt', id: 'id', vi: 'vi', it: 'it',
  };
  for (const code of C.AI_RELAY_LANGUAGES) assert.equal(S.getSpeechLocaleCandidate(code), expected[code], code);
  // 翻訳タブの解決は、端末の一覧に突き合わせる（exact → 同じ言語の最初 → unsupported）
  assert.deepEqual(S.resolveSpeechLocale('ja', ['ja-JP']), { status: 'exact', locale: 'ja-JP' });
  assert.deepEqual(S.resolveSpeechLocale('vi', ['vi-VN']), { status: 'fallback', locale: 'vi-VN' });
  assert.deepEqual(S.resolveSpeechLocale('id', ['en-US']), { status: 'unsupported' });
  assert.deepEqual(S.resolveSpeechLocale('ja', []), { status: 'unsupported' });
});

test('L-9 speech-locales.ts は何も import しない（react-native・native・@/ を持ち込まない。node から直接読める）', () => {
  const url = new URL('./speech-locales.ts', import.meta.url);
  const source = ts.createSourceFile(String(url), readFileSync(url, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const found = [];
  const visit = (node) => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node) && node.moduleSpecifier) found.push(node.moduleSpecifier.getText());
    if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(node.expression) && node.expression.text === 'require'))) found.push(node.getText());
    ts.forEachChild(node, visit);
  };
  visit(source);
  assert.deepEqual(found, []);
});
