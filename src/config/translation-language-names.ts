/**
 * BCP-47言語コード → 表示言語での名前（辞書キー `language.name.<コード>` を `t` で引く）。専用翻訳ページの言語選択UI専用。
 *
 * **「対応言語の一覧」をここに持たせないこと。** 対応言語の正本は常に実機の
 * `getSupportedLanguages()`（`modules/translation`）であり、このファイルは
 * 取得済みコードを人が読める名前へ変換するだけの表示用テーブルである。
 * ここに無いコードが来ても壊れず、コードをそのまま表示して先へ進む
 * （Appleが将来言語を追加してもアプリ側の更新なしで機能し続けるため）。
 *
 * このファイルはreact-native・nativeモジュールへのimportを持たない
 * （`node --test`から直接読み込めるようにするため。`text-translation-core.ts`と同じ規律）。
 *
 * `zh-Hant`→`zh-TW`のように、Apple側が返す`minimalIdentifier`は要求した識別子と
 * 異なることがある（`translation-types.ts`に実機確認済みとして記載）。そのため
 * 要求側の識別子と解決後の識別子の両方を引けるようエイリアスも登録する。
 */

import type { MessageKey } from '@/i18n/dict/index';

/** 名前を引く関数。画面の `useT()` の `t` を渡す（ここでは `useT`/`getT` を呼ばない＝言語の切替に画面が追随する） */
export type NameTranslator = (key: MessageKey) => string;

/**
 * 既知の主要言語のコード → 辞書キー。網羅を目的とせず、実機で返りうる主要コードを人が読める形にする。
 * 地域付き識別子（zh-CN・zh-TW）は同じ名前なので、簡体字・繁体字のキーを共有する。
 */
const LANGUAGE_NAME_KEYS: Record<string, MessageKey> = {
  ja: 'language.name.ja',
  en: 'language.name.en',
  ko: 'language.name.ko',
  th: 'language.name.th',
  'zh-Hans': 'language.name.zh-Hans',
  'zh-Hant': 'language.name.zh-Hant',
  // Apple側の正規化で返りうる地域付き識別子（zh-Hant→zh-TWは実機確認済み）
  'zh-CN': 'language.name.zh-Hans',
  'zh-TW': 'language.name.zh-Hant',
  ar: 'language.name.ar',
  de: 'language.name.de',
  es: 'language.name.es',
  fr: 'language.name.fr',
  hi: 'language.name.hi',
  id: 'language.name.id',
  it: 'language.name.it',
  nl: 'language.name.nl',
  pl: 'language.name.pl',
  pt: 'language.name.pt',
  'pt-BR': 'language.name.pt-BR',
  ru: 'language.name.ru',
  tr: 'language.name.tr',
  uk: 'language.name.uk',
  vi: 'language.name.vi',
  // GX-09 U5 の残り：追加の通貨の旅行で現地の言語になる9コード（H-X30 案A・Human 承認 2026-12-05。辞書の名前は13言語にある）
  cs: 'language.name.cs',
  da: 'language.name.da',
  he: 'language.name.he',
  hu: 'language.name.hu',
  ms: 'language.name.ms',
  nb: 'language.name.nb',
  sv: 'language.name.sv',
  fil: 'language.name.fil',
  af: 'language.name.af',
};

/** 辞書キーを持つ（＝名前を翻訳できる）コードの一覧（テスト用） */
export const KNOWN_LANGUAGE_CODES: readonly string[] = Object.keys(LANGUAGE_NAME_KEYS);

/**
 * 表示名を引く（`t` の表示言語での名前）。未知コードはコードをそのまま返す（画面が壊れないことが要件）。
 * 表示にだけ使う。翻訳・読み上げ・保存へ渡す値は言語コードのままで、この名前を渡さない。
 */
export function getLanguageDisplayName(code: string, t: NameTranslator): string {
  const key = Object.prototype.hasOwnProperty.call(LANGUAGE_NAME_KEYS, code) ? LANGUAGE_NAME_KEYS[code] : undefined;
  return key === undefined ? code : t(key);
}

/**
 * 検索の突き合わせ対象。BCP-47コードと、渡した全ての `t` の名前（表示言語の名前と日本語の名前など）でヒットさせる。
 * 未知コードでも必ずコード自身が対象に含まれる。大文字小文字は区別しない。
 */
export function matchesLanguageQuery(code: string, rawQuery: string, ...translators: NameTranslator[]): boolean {
  const query = rawQuery.trim();
  if (query === '') return true;
  const lower = query.toLowerCase();
  return (
    code.toLowerCase().includes(lower) ||
    translators.some((t) => getLanguageDisplayName(code, t).toLowerCase().includes(lower))
  );
}

/**
 * 言語コードを、表示名の `localeCompare` で並べる（元の配列は変えない）。`locale` は表示言語のタグ
 * （ja なら `'ja'`＝今までの並びと同じ）。
 */
export function sortLanguageCodesByName(codes: readonly string[], t: NameTranslator, locale: string): string[] {
  return [...codes].sort((a, b) => getLanguageDisplayName(a, t).localeCompare(getLanguageDisplayName(b, t), locale));
}
