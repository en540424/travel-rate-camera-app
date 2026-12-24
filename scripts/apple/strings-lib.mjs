/**
 * ネイティブの target の文字を作る道具の共通の部品（`gen-share-strings.mjs`・`gen-strings.mjs`・`gen-fixtures.mjs`）。
 * 正は辞書 `src/i18n/dict/`。生成物は直接直さない。
 */
import fs from 'node:fs';
import { register } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

register('../../src/lib/proplus/ts-resolve-hook.mjs', import.meta.url);
export const { DICTIONARIES } = await import('../../src/i18n/dict/index.ts');
export const { APP_LANGUAGES } = await import('../../src/i18n/i18n-core.ts');

export const ROOT = fileURLToPath(new URL('../../', import.meta.url));

/** 辞書の文（文字でない・無い時は止める：別の言語へ黙って倒さない） */
export function dictText(lang, key) {
  const value = DICTIONARIES[lang][key];
  if (typeof value !== 'string') throw new Error(`${lang} の ${key} が文字でない`);
  return value;
}

/** このファイルを直接実行したか（試験が import した時は書かない） */
export const isMain = (metaUrl) => !!process.argv[1] && metaUrl === pathToFileURL(path.resolve(process.argv[1])).href;

/** `{ 相対パス: 中身 }` を書く */
export function writeOutputs(outputs, root = ROOT) {
  for (const [file, text] of Object.entries(outputs)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  }
}
