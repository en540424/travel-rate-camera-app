#!/usr/bin/env node
/**
 * iOS の権限の理由の文（13 言語）の検査（GX-17p・2026-12-04）。
 *
 *   node scripts/i18n/check-permission-strings.mjs
 *
 * `locales/ios/<言語コード>.json`（13 言語）を、`app.json` の plugin の権限の引数（日本語の文）と突き合わせる。
 * 検査の項目①〜⑫は `scripts/i18n/permission-strings-core.mjs` の冒頭。判定はそこの純粋な関数（⑩〜⑫＝コードの用途・カレンダー・常時の位置情報は `permission-uses-core.mjs`。`src/` と `modules/` のコードを読む）。
 * 13 言語の並びは `src/i18n/i18n-core.ts` の APP_LANGUAGES。用語表は `src/i18n/glossary/<言語>.mjs`（9言語。en・ko・zh-Hant は用語表のファイルが無いので ⑧ を見ない）。
 *
 * 終了コード：0＝問題なし／1＝問題あり。ここは文のファイルを書き換えない（読むだけ）。通信しない。
 * 限界：訳の良し悪し・意味・文法は見ない（母語の確認は H-X08）。実機の表示は Build で確かめる（TEST_CHECKLIST #149）。
 */
import fs from 'node:fs';
import { register } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { checkGlossary } from './glossary-core.mjs';
import { collectSources } from './permission-sources.mjs';
import { checkPermissionStrings, formatProblems, IOS_LOCALE_DIR } from './permission-strings-core.mjs';

const root = path.resolve(import.meta.dirname, '..', '..');

register(pathToFileURL(path.join(root, 'src', 'lib', 'proplus', 'ts-resolve-hook.mjs')).href);
const { APP_LANGUAGES } = await import(pathToFileURL(path.join(root, 'src', 'i18n', 'i18n-core.ts')).href);
const langs = [...APP_LANGUAGES];

const appJson = JSON.parse(fs.readFileSync(path.join(root, 'app.json'), 'utf8'));

const dir = path.join(root, ...IOS_LOCALE_DIR.split('/'));
const files = {};
for (const lang of langs) {
  const file = path.join(dir, `${lang}.json`);
  if (!fs.existsSync(file)) {
    files[lang] = { exists: false };
    continue;
  }
  try {
    files[lang] = { exists: true, json: JSON.parse(fs.readFileSync(file, 'utf8')) };
  } catch (e) {
    files[lang] = { exists: true, parseError: String(e?.message ?? e) };
  }
}
const extraFiles = fs.existsSync(dir) ? fs.readdirSync(dir).filter((name) => !langs.some((l) => name === `${l}.json`)) : [];

const glossaries = {};
for (const lang of langs) {
  const file = path.join(root, 'src', 'i18n', 'glossary', `${lang}.mjs`);
  if (fs.existsSync(file)) glossaries[lang] = (await import(pathToFileURL(file).href)).default;
}

const sources = collectSources(root);
const problems = checkPermissionStrings({ langs, files, appJson, extraFiles, glossaries, checkGlossary, sources });
const found = langs.filter((l) => files[l].exists).length;
console.log(`[permission-strings] 言語 ${langs.length}・ファイル ${found}・用語表 ${Object.keys(glossaries).length}言語・コード ${Object.keys(sources).length}ファイル`);
for (const line of formatProblems(problems)) console.error(`  ! ${line}`);
if (problems.length > 0) {
  console.error(`[permission-strings] 失敗 ${problems.length} 件`);
  process.exit(1);
}
console.log('[permission-strings] 合格（①〜⑫）');
