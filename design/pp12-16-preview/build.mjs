/**
 * AW-00 の試作（index.html）の DICT を、アプリの辞書（src/i18n/dict/*.ts）から写す。
 * 使い方：
 *   node design/pp12-16-preview/build.mjs           index.html の DICT と README.md のキー一覧を書き直す
 *   node design/pp12-16-preview/build.mjs --check   書き直さず、今の物が辞書と一致するかだけ確かめる（違えば終了コード 1）
 * 写す元のキーは index.html の DICT_KEYS（`/*KEYS:BEGIN*\/ … /*KEYS:END*\/` の間）。辞書に無いキーは失敗にする（訳を創作しない）。
 * src/ は読むだけで書かない。
 */
import fs from 'node:fs';
import { register } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
export const HTML_PATH = path.join(HERE, 'index.html');
export const README_PATH = path.join(HERE, 'README.md');
const LANGS = ['ja', 'en', 'ko', 'zh-Hans', 'zh-Hant', 'th', 'es', 'fr', 'de', 'pt', 'id', 'vi', 'it'];

export function keysFromHtml(html) {
  const m = /\/\*KEYS:BEGIN\*\/([\s\S]*?)\/\*KEYS:END\*\//.exec(html);
  if (!m) throw new Error('index.html に KEYS の印が無い');
  return new Function(`${m[1]}; return DICT_KEYS;`)();
}

export async function loadDictionaries() {
  register(pathToFileURL(path.join(ROOT, 'src', 'lib', 'proplus', 'ts-resolve-hook.mjs')).href);
  const mod = await import(pathToFileURL(path.join(ROOT, 'src', 'i18n', 'dict', 'index.ts')).href);
  return mod.DICTIONARIES;
}

/** 辞書から、使うキーだけを言語ごとに写す。無いキー・言語があれば例外 */
export function pickDict(dictionaries, keys) {
  const out = {};
  for (const lang of LANGS) {
    const d = dictionaries[lang];
    if (!d) throw new Error(`辞書に言語が無い: ${lang}`);
    out[lang] = {};
    for (const k of keys) {
      if (!(k in d)) throw new Error(`辞書に無いキー: ${lang} ${k}`);
      out[lang][k] = d[k];
    }
  }
  return out;
}

export function dictBlock(picked) {
  const lines = LANGS.map((l) => `  ${JSON.stringify(l)}: ${JSON.stringify(picked[l])},`);
  return `/*DICT:BEGIN*/\nconst DICT = {\n${lines.join('\n')}\n};\n/*DICT:END*/`;
}

function readmeKeyTable(dictionaries, keys) {
  const rows = keys.map((k) => `| \`${k}\` | ${String(JSON.stringify(dictionaries.ja[k])).replace(/\|/g, '\\|')} | ${String(JSON.stringify(dictionaries.en[k])).replace(/\|/g, '\\|')} |`);
  return `<!--KEYS:BEGIN-->\n| キー | ja | en |\n|---|---|---|\n${rows.join('\n')}\n<!--KEYS:END-->`;
}

export async function main(argv) {
  const check = argv.includes('--check');
  const html = fs.readFileSync(HTML_PATH, 'utf8').replace(/\r\n/g, '\n');
  const keys = keysFromHtml(html);
  const dictionaries = await loadDictionaries();
  const picked = pickDict(dictionaries, keys);
  const nextHtml = html.replace(/\/\*DICT:BEGIN\*\/[\s\S]*?\/\*DICT:END\*\//, () => dictBlock(picked));
  let nextReadme = null;
  if (fs.existsSync(README_PATH)) {
    const readme = fs.readFileSync(README_PATH, 'utf8').replace(/\r\n/g, '\n');
    nextReadme = readme.replace(/<!--KEYS:BEGIN-->[\s\S]*?<!--KEYS:END-->/, () => readmeKeyTable(dictionaries, keys));
    if (nextReadme === readme) nextReadme = null;
  }
  if (check) {
    const same = nextHtml === html && nextReadme === null;
    process.stdout.write(same ? `DICT は辞書と一致（キー ${keys.length} 個 × ${LANGS.length} 言語）\n` : 'DICT または README のキー一覧が辞書と違う（build.mjs を流す）\n');
    return same ? 0 : 1;
  }
  fs.writeFileSync(HTML_PATH, nextHtml);
  if (nextReadme !== null) fs.writeFileSync(README_PATH, nextReadme);
  process.stdout.write(`書いた：DICT（キー ${keys.length} 個 × ${LANGS.length} 言語）\n`);
  return 0;
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  process.exitCode = await main(process.argv.slice(2));
}
