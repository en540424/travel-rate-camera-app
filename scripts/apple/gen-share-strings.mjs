/**
 * 共有拡張の 13 言語の文字を作る（PP-09-C の C2）。正は辞書 `src/i18n/dict/`。生成物は直接直さない。
 *   node scripts/apple/gen-share-strings.mjs
 * 共有拡張の分だけを作る（ウィジェット・Watch の分は `gen-strings.mjs`。共通の部品は `strings-lib.mjs`）。作り直して差が無い事は
 * `src/lib/proplus/share-target-static.test.mjs` が見る。
 */
import { APP_LANGUAGES, dictText, isMain, writeOutputs } from './strings-lib.mjs';

/** ネイティブの鍵 → 辞書のキー（同じ文がある物は作らずに使う） */
export const LOCALIZABLE_KEYS = {
  'shareExt.saved': 'shareInbox.ext.saved',
  'shareExt.failed': 'converter.alert.saveFailed.title',
  'shareExt.full': 'shareInbox.ext.full',
};
/** 共有メニューの名前はアプリの名前 */
export const INFO_PLIST_KEYS = { CFBundleDisplayName: 'app.name' };

const quote = (s) => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n')}"`;

function stringsFile(lang, keys) {
  const lines = Object.entries(keys).map(([native, key]) => `${quote(native)} = ${quote(dictText(lang, key))};`);
  return `/* scripts/apple/gen-share-strings.mjs が作る。直接直さない */\n${lines.join('\n')}\n`;
}

/** リポジトリからの相対パス → 中身 */
export function buildShareStrings() {
  const out = {};
  for (const lang of APP_LANGUAGES) {
    out[`targets/share/${lang}.lproj/Localizable.strings`] = stringsFile(lang, LOCALIZABLE_KEYS);
    out[`targets/share/${lang}.lproj/InfoPlist.strings`] = stringsFile(lang, INFO_PLIST_KEYS);
  }
  return out;
}

if (isMain(import.meta.url)) writeOutputs(buildShareStrings());
