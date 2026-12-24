/**
 * 共有拡張の 13 言語の文字を作る（PP-09-C の C2）。正は辞書 `src/i18n/dict/`。生成物は直接直さない。
 *   node scripts/apple/gen-share-strings.mjs
 * AW-03 の `apple.*` の生成（pp12-16 §3-6）はまだ無いので、共有拡張の分だけを作る。作り直して差が無い事は
 * `src/lib/proplus/share-target-static.test.mjs` が見る。
 */
import fs from 'node:fs';
import { register } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

register('../../src/lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const { DICTIONARIES } = await import('../../src/i18n/dict/index.ts');
const { APP_LANGUAGES } = await import('../../src/i18n/i18n-core.ts');

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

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
  const lines = Object.entries(keys).map(([native, key]) => {
    const value = DICTIONARIES[lang][key];
    if (typeof value !== 'string') throw new Error(`${lang} の ${key} が文字でない`);
    return `${quote(native)} = ${quote(value)};`;
  });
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

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  for (const [file, text] of Object.entries(buildShareStrings())) {
    fs.mkdirSync(path.dirname(path.join(ROOT, file)), { recursive: true });
    fs.writeFileSync(path.join(ROOT, file), text);
  }
}
