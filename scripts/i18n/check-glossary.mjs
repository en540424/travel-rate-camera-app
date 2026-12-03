#!/usr/bin/env node
/**
 * 用語の統一の検査（1言語）（GX-17・2026-12-03）。
 *
 *   node scripts/i18n/check-glossary.mjs <言語コード> [--glossary-dir <フォルダー>]
 *
 * `src/i18n/glossary/<言語コード>.mjs` の用語表と `src/i18n/dict/<言語コード>.ts` の辞書を読み、
 * 「ja の値がその語を含むキーで、訳の値が許す訳語のどれかを含むか」を調べる（ja.ts を正とする）。
 * 用語表の形は `src/i18n/glossary/README.md`。判定は `scripts/i18n/glossary-core.mjs`（純粋な関数）。
 *
 * 終了コード：0＝違反なし／1＝違反・古い例外・用語表の形の問題がある／2＝使い方の誤り・用語表か辞書が無い
 * 訳の良し悪し（意味）は見ない。用語表の中身（どの語をどう訳すか）は言語ごとの担当が作る。
 */
import fs from 'node:fs';
import path from 'node:path';
import { register } from 'node:module';
import { pathToFileURL } from 'node:url';

import { checkGlossary, failureCount, formatReport } from './glossary-core.mjs';

const args = process.argv.slice(2);
const dirAt = args.indexOf('--glossary-dir');
const glossaryDirArg = dirAt >= 0 ? args[dirAt + 1] : undefined;
// 値を取るオプションの値だけを言語コードから除く（--glossary-dir が無い時は何も除かない）
const lang = args.find((a, i) => !a.startsWith('--') && !(dirAt >= 0 && i === dirAt + 1));
if (!lang || (dirAt >= 0 && !glossaryDirArg)) {
  console.error('使い方: node scripts/i18n/check-glossary.mjs <言語コード> [--glossary-dir <フォルダー>]');
  process.exit(2);
}

const root = path.resolve(import.meta.dirname, '..', '..');
const dictDir = path.join(root, 'src', 'i18n', 'dict');
const glossaryDir = glossaryDirArg ? path.resolve(glossaryDirArg) : path.join(root, 'src', 'i18n', 'glossary');
const glossaryFile = path.join(glossaryDir, `${lang}.mjs`);
if (!fs.existsSync(glossaryFile)) {
  console.error(`用語表が無い: ${glossaryFile}`);
  process.exit(2);
}
if (!fs.existsSync(path.join(dictDir, `${lang}.ts`))) {
  console.error(`辞書が無い: ${path.join(dictDir, `${lang}.ts`)}`);
  process.exit(2);
}

register(pathToFileURL(path.join(root, 'src', 'lib', 'proplus', 'ts-resolve-hook.mjs')).href);
const load = async (name) => {
  const mod = await import(pathToFileURL(path.join(dictDir, `${name}.ts`)).href);
  const values = Object.values(mod).filter((v) => v && typeof v === 'object');
  if (values.length !== 1) throw new Error(`${name}.ts: 辞書の export が1つでない（${values.length}）`);
  return values[0];
};
const ja = await load('ja');
const dict = await load(lang);
const glossary = (await import(pathToFileURL(glossaryFile).href)).default;

const result = checkGlossary({ ja, dict, glossary });
const termCount = Array.isArray(glossary?.terms) ? glossary.terms.length : Object.keys(glossary?.terms ?? {}).length;
console.log(`[${lang}] 用語 ${termCount}・辞書のキー ${Object.keys(ja).length}`);
for (const line of formatReport(lang, result)) console.log(line);
const failures = failureCount(result);
if (failures > 0) {
  console.log(`[${lang}] 不合格（違反 ${result.violations.length}・古い例外 ${result.staleExceptions.length}・用語表の形 ${result.problems.length}）`);
  process.exit(1);
}
console.log(`[${lang}] 合格（用語表と辞書が合っている）`);
