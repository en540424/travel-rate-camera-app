/**
 * `i18n/i18n-core.ts` の検証（GX-01）。言語の解決・補間・複数形・欠けたキーの補い。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';

import {
  APP_LANGUAGES,
  collectPreferredTags,
  createTranslator,
  decideInitialLanguage,
  formatLocaleOf,
  interpolate,
  isAppLanguage,
  placeholdersOf,
  pluralCategory,
  resolveAppLanguage,
  translate,
} from './i18n-core.ts';

test('登録表は13言語（2026-12-03 の Human 決定の順）', () => {
  deepEqual([...APP_LANGUAGES], ['ja', 'en', 'ko', 'zh-Hans', 'zh-Hant', 'th', 'es', 'fr', 'de', 'pt', 'id', 'vi', 'it']);
  equal(new Set(APP_LANGUAGES).size, 13);
  for (const l of APP_LANGUAGES) equal(isAppLanguage(l), true, l);
  // 画面の言語ではないもの（翻訳の相手の言語・コードの別の書き方）は登録表に無い
  for (const l of ['ru', 'ar', 'hi', 'zh', 'zh-CN', 'zh-TW', 'pt-BR', 'ZH-HANS', 'in']) equal(isAppLanguage(l), false, l);
  equal(isAppLanguage(undefined), false);
  equal(isAppLanguage(null), false);
});

test('端末の言語から表示言語を決める（好みの順・地域付き・未対応は次へ）', () => {
  equal(resolveAppLanguage(['ja-JP']), 'ja');
  equal(resolveAppLanguage(['en-US', 'ja-JP']), 'en');
  equal(resolveAppLanguage(['ko-KR']), 'ko');
  equal(resolveAppLanguage(['fr-FR', 'ko-KR']), 'fr'); // fr は対応言語（13言語化）。好みの順の先頭が勝つ
  equal(resolveAppLanguage(['ru-RU', 'ko-KR']), 'ko'); // 未対応（ロシア語）は次の候補へ
  equal(resolveAppLanguage(['ru-RU']), 'en'); // どれにも当たらなければ英語（海外の利用者に日本語を出さない）
  equal(resolveAppLanguage(['ar-SA', 'hi-IN']), 'en');
  equal(resolveAppLanguage([]), 'en');
  equal(resolveAppLanguage([null, undefined, '', 'ja']), 'ja');
  equal(resolveAppLanguage(['ja_JP']), 'ja');
});

test('中国語は 字体 → 地域 → 既定 の順で簡体字と繁体字に分ける', () => {
  // 繁体字（従来のまま）
  for (const tag of ['zh-Hant-TW', 'zh-TW', 'zh-HK', 'zh-MO', 'zh-Hant', 'zh-Hant-HK', 'yue-HK', 'yue-Hant-HK', 'yue-MO']) equal(resolveAppLanguage([tag]), 'zh-Hant', tag);
  // 簡体字：字体 Hans が最優先（地域が HK でも簡体字）・字体も地域も無い zh と、その他の地域は簡体字
  for (const tag of ['zh-Hans-CN', 'zh-CN', 'zh-SG', 'zh', 'zh-MY', 'zh-Hans', 'zh-Hans-HK', 'zh_CN', 'ZH-cn']) equal(resolveAppLanguage([tag]), 'zh-Hans', tag);
  // 広東語：字体も地域も決まらない時は繁体字・Hans の字体があれば簡体字
  equal(resolveAppLanguage(['yue']), 'zh-Hant');
  equal(resolveAppLanguage(['yue-Hans-CN']), 'zh-Hans');
  equal(resolveAppLanguage(['yue-CN']), 'zh-Hant');
  // 字体が地域より先：Hant + CN は繁体字・Hans + TW は簡体字
  equal(resolveAppLanguage(['zh-Hant-CN']), 'zh-Hant');
  equal(resolveAppLanguage(['zh-Hans-TW']), 'zh-Hans');
  // 好みの順：先頭が簡体字なら簡体字（次の言語へ飛ばさない）
  equal(resolveAppLanguage(['zh-Hans-CN', 'ja-JP']), 'zh-Hans');
});

test('9言語の端末の言語の代表のタグ（地域・古いコード・下線つき）', () => {
  const cases = {
    'zh-Hans': ['zh-Hans-CN', 'zh-CN', 'zh-SG', 'zh'],
    th: ['th-TH', 'th'],
    es: ['es-MX', 'es-419', 'es-ES', 'es'],
    fr: ['fr-CA', 'fr-FR', 'fr-CH'],
    de: ['de-AT', 'de-DE', 'de-CH'],
    pt: ['pt-BR', 'pt-PT', 'pt'],
    id: ['id-ID', 'in-ID', 'id', 'in'],
    vi: ['vi-VN', 'vi'],
    it: ['it-CH', 'it-IT'],
  };
  for (const [want, tags] of Object.entries(cases)) for (const tag of tags) equal(resolveAppLanguage([tag]), want, tag);
  equal(resolveAppLanguage(['pt_BR']), 'pt');
  equal(resolveAppLanguage(['  de-AT ']), 'de');
  // 1文字目だけが似た別の言語・3文字のコードは当たらない（nb・no・fil・ms は未対応のまま英語）
  for (const tag of ['nb-NO', 'no', 'fil-PH', 'ms-MY', 'ru-RU', 'sv-SE', 'ca-ES', 'pl-PL', 'tr-TR']) equal(resolveAppLanguage([tag]), 'en', tag);
  // 従来の4言語は変わらない
  for (const [tag, want] of [['ja-JP', 'ja'], ['en-GB', 'en'], ['ko-KR', 'ko'], ['zh-TW', 'zh-Hant'], ['zh-HK', 'zh-Hant'], ['zh-Hant', 'zh-Hant'], ['yue-HK', 'zh-Hant']]) equal(resolveAppLanguage([tag]), want, tag);
});

test('書式のロケールは表示言語ごとに1つ（13言語）', () => {
  deepEqual(APP_LANGUAGES.map(formatLocaleOf), ['ja-JP', 'en-US', 'ko-KR', 'zh-CN', 'zh-TW', 'th-TH-u-ca-gregory', 'es-ES', 'fr-FR', 'de-DE', 'pt-BR', 'id-ID', 'vi-VN', 'it-IT']);
  // タイ語は西暦（th-TH だけだと仏暦で 2569 年になる。辞書の日付の文は西暦）
  const year = new Date(2026, 0, 15);
  ok(new Intl.DateTimeFormat(formatLocaleOf('th'), { year: 'numeric' }).format(year).includes('2026'));
  ok(!new Intl.DateTimeFormat('th-TH', { year: 'numeric' }).format(year).includes('2026'), '素の th-TH は仏暦（この検査が意味を持つ前提）');
  // 13言語すべてのロケールが Intl に受け付けられ、解決しても言語が変わらない
  for (const l of APP_LANGUAGES) {
    const resolved = new Intl.DateTimeFormat(formatLocaleOf(l)).resolvedOptions().locale;
    equal(resolved.split('-')[0], formatLocaleOf(l).split('-')[0], l);
  }
});

test('補間：値で置き換え、無い名前はそのまま残す', () => {
  equal(interpolate('{a} と {b}', { a: 1, b: 'x' }), '1 と x');
  equal(interpolate('{a} と {missing}', { a: 1 }), '1 と {missing}');
  equal(interpolate('そのまま'), 'そのまま');
  equal(interpolate('{a}{a}', { a: 0 }), '00');
});

test('補間名の一覧（並べ替え・重複なし・複数形の両方を見る）', () => {
  deepEqual(placeholdersOf('{b} {a} {b}'), ['a', 'b']);
  deepEqual(placeholdersOf({ one: '{count} item', other: '{count} items for {name}' }), ['count', 'name']);
});

test('複数形：en・de・es・it・pt は 1 だけ one・fr は 0 と 1 が one・ほかは常に other', () => {
  for (const l of ['en', 'de', 'es', 'it', 'pt']) {
    equal(pluralCategory(l, 1), 'one', l);
    equal(pluralCategory(l, -1), 'one', l);
    for (const n of [0, 2, 1.5, 0.5, 11, 100]) equal(pluralCategory(l, n), 'other', `${l} ${n}`);
  }
  // pt は CLDR では 0 も one だが採らない（ブラジルの実用の「0 itens」）
  equal(pluralCategory('pt', 0), 'other');
  // fr（CLDR）：0 と 1 と 1.5 が one・2 以上は other
  for (const n of [0, 1, -1, 1.5, 0.5]) equal(pluralCategory('fr', n), 'one', `fr ${n}`);
  for (const n of [2, -2, 3, 100]) equal(pluralCategory('fr', n), 'other', `fr ${n}`);
  // 語形が変わらない言語は常に other
  for (const l of ['ja', 'ko', 'zh-Hans', 'zh-Hant', 'th', 'id', 'vi']) for (const n of [0, 1, 2, 1.5]) equal(pluralCategory(l, n), 'other', `${l} ${n}`);
});

const DICTS = {
  ja: { a: 'あ', p: { other: '{count}件' }, onlyJa: '日本語だけ', both: 'ja' },
  en: { a: 'A', p: { one: '{count} item', other: '{count} items' }, both: 'en' },
  ko: { a: '가' },
  'zh-Hant': { a: '甲' },
};

test('訳を引く：表示言語 → 英語 → 日本語 → キー', () => {
  equal(translate(DICTS, 'ko', 'a'), '가');
  equal(translate(DICTS, 'ko', 'both'), 'en');
  equal(translate(DICTS, 'ko', 'onlyJa'), '日本語だけ');
  equal(translate(DICTS, 'ja', 'nope'), 'nope');
});

test('複数形の値は count で選ぶ（count が無ければ other）', () => {
  equal(translate(DICTS, 'en', 'p', { count: 1 }), '1 item');
  equal(translate(DICTS, 'en', 'p', { count: 3 }), '3 items');
  equal(translate(DICTS, 'en', 'p'), '{count} items');
  equal(translate(DICTS, 'ja', 'p', { count: 1 }), '1件');
  // 補った先（en）の言語の規則で語形を選ぶ
  equal(translate(DICTS, 'ko', 'p', { count: 1 }), '1 item');
});

test('createTranslator は言語を固定した関数', () => {
  const t = createTranslator(DICTS, 'zh-Hant');
  equal(t('a'), '甲');
  equal(t('both'), 'en');
});

test('起動時の言語：多言語が無効なら端末が英語でも日本語（本番の今の挙動）', () => {
  equal(decideInitialLanguage({ multilingual: false, isWeb: false, preferredTags: ['en-US'] }), 'ja');
  // Web は初回の描画を HTML と揃えて日本語（ブラウザの言語へはマウントの後）
  equal(decideInitialLanguage({ multilingual: true, isWeb: true, preferredTags: ['en-US'] }), 'ja');
  equal(decideInitialLanguage({ multilingual: true, isWeb: false, preferredTags: ['ko-KR'] }), 'ko');
});

test('端末の言語の一覧：navigator を優先し、Intl は navigator が空の時だけ', () => {
  deepEqual(collectPreferredTags({ languages: ['fr-FR'] }, 'ja-JP'), ['fr-FR']);
  equal(resolveAppLanguage(collectPreferredTags({ languages: ['zh-Hans-CN'] }, 'ja-JP')), 'zh-Hans');
  deepEqual(collectPreferredTags({ language: 'ko-KR' }, 'ja-JP'), ['ko-KR']);
  deepEqual(collectPreferredTags({}, 'ja-JP'), ['ja-JP']);
  deepEqual(collectPreferredTags(undefined, undefined), []);
});

test('広東語（繁体字の地域）は繁体字・簡体字の字体なら簡体字', () => {
  equal(resolveAppLanguage(['yue-Hant-HK']), 'zh-Hant');
  equal(resolveAppLanguage(['yue-HK']), 'zh-Hant');
  equal(resolveAppLanguage(['yue-Hans-CN']), 'zh-Hans');
});

test('辞書・補間は自分のキーだけを見る（Object の継承したプロパティを訳にしない）', () => {
  equal(interpolate('{toString}', {}), '{toString}');
  equal(translate(DICTS, 'ja', 'toString'), 'toString');
});

test('count が文字列でも数として複数形を選ぶ', () => {
  equal(translate(DICTS, 'en', 'p', { count: '1' }), '1 item');
});
