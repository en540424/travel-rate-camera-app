#!/usr/bin/env node
/**
 * 辞書 1 言語の機械検査（GX-17・2026-12-03）。言語の登録表（APP_LANGUAGES）に足す前でも使える。
 *
 *   node scripts/i18n/check-dict.mjs <言語コード> [--plural-one] [--no-kana] [--no-han] [--long 1.6]
 *
 * 見るもの（どれも ja.ts を正とする）：
 *   1. キーの欠け・余り
 *   2. 形（文字列か複数形か）と補間名 `{name}` の一致
 *   3. 空の訳
 *   4. --plural-one：複数形の値は one と other の両方を持つ（数で語形が変わる言語）。無指定なら one を持たない
 *   5. --no-kana：仮名が残っていない／--no-han：漢字が残っていない（ラテン文字・タイ文字などの言語）
 *   6. 英語の訳がそのまま残っている値の一覧（警告。固有名・記号だけの値は同じでよい）
 *   7. 英語より長すぎる値の一覧（警告。--long の倍率・既定 1.6。文字切れの候補）
 *
 * 失敗（1〜5）は終了コード 1。警告（6・7）は一覧を出すだけ。訳の正しさ（意味）は見ない。
 */
import { register } from 'node:module';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

const args = process.argv.slice(2);
const longAt = args.indexOf('--long');
// 値を取るオプション（--long 2）の値を言語コードと取り違えない
const lang = args.find((a, i) => !a.startsWith('--') && !(longAt >= 0 && i === longAt + 1));
const LONG = longAt >= 0 ? Number(args[longAt + 1]) : 1.6;
if (!lang || !Number.isFinite(LONG) || LONG <= 0) {
  console.error('使い方: node scripts/i18n/check-dict.mjs <言語コード> [--plural-one] [--no-kana] [--no-han] [--long 1.6]');
  process.exit(2);
}
const flag = (name) => args.includes(name);
// 仮名：ひらがな・カタカナ（U+3040〜30FF）・小書きのカタカナ・半角カナ／漢字：拡張A・統合漢字・互換漢字（絵文字のサロゲートは含まない）
const KANA = /[぀-ヿㇰ-ㇿｦ-ﾟ]/;
const HAN = /[㐀-䶿一-鿿豈-﫿]/;

const root = path.resolve(import.meta.dirname, '..', '..');
const dictDir = path.join(root, 'src', 'i18n', 'dict');
const file = path.join(dictDir, `${lang}.ts`);
if (!fs.existsSync(file)) {
  console.error(`辞書が無い: ${file}`);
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
const en = await load('en');
const dict = await load(lang);

const placeholders = (v) => {
  const texts = typeof v === 'string' ? [v] : Object.values(v);
  const names = new Set();
  for (const t of texts) for (const m of String(t).matchAll(/\{([A-Za-z0-9_]+)\}/g)) names.add(m[1]);
  return [...names].sort().join(',');
};
const textsOf = (v) => (typeof v === 'string' ? [v] : Object.values(v));

const errors = [];
const jaKeys = Object.keys(ja);
const keys = new Set(Object.keys(dict));
for (const k of jaKeys) if (!keys.has(k)) errors.push(`欠け: ${k}`);
for (const k of keys) if (!Object.hasOwn(ja, k)) errors.push(`余り: ${k}`);

const same = [];
const long = [];
for (const k of jaKeys) {
  if (!keys.has(k)) continue;
  const v = dict[k];
  const base = ja[k];
  if (typeof v !== typeof base) {
    errors.push(`形が違う: ${k}`);
    continue;
  }
  if (placeholders(v) !== placeholders(base)) errors.push(`補間名が違う: ${k}（ja: ${placeholders(base)}／${lang}: ${placeholders(v)}）`);
  if (typeof v !== 'string') {
    const extra = Object.keys(v).filter((f) => f !== 'one' && f !== 'other');
    if (extra.length) errors.push(`複数形の欄が不正: ${k}（${extra.join(',')}）`);
    if (typeof v.other !== 'string') errors.push(`複数形に other が無い: ${k}`);
    if (flag('--plural-one') && typeof v.one !== 'string') errors.push(`複数形に one が無い: ${k}`);
    if (!flag('--plural-one') && v.one !== undefined) errors.push(`複数形に one がある（この言語は other だけ）: ${k}`);
  }
  for (const t of textsOf(v)) {
    if (typeof t !== 'string' || t.trim() === '') errors.push(`空の訳: ${k}`);
    else {
      if (flag('--no-kana') && KANA.test(t)) errors.push(`仮名が残っている: ${k}`);
      if (flag('--no-han') && HAN.test(t)) errors.push(`漢字が残っている: ${k}`);
    }
  }
  const e = en[k];
  if (typeof v === 'string' && typeof e === 'string') {
    if (v === e && /[A-Za-z]{3,}/.test(v)) same.push(k);
    if (e.length >= 8 && v.length > e.length * LONG) long.push(`${k}（en ${e.length}字 → ${v.length}字）`);
  }
}

console.log(`[${lang}] キー ${keys.size}／ja ${jaKeys.length}`);
console.log(`[${lang}] 英語と同じ値（警告）: ${same.length}`);
for (const k of same) console.log(`  = ${k}: ${JSON.stringify(dict[k])}`);
console.log(`[${lang}] 英語の ${LONG} 倍より長い値（警告・文字切れの候補）: ${long.length}`);
for (const s of long.slice(0, 60)) console.log(`  > ${s}`);
if (long.length > 60) console.log(`  …ほか ${long.length - 60} 件`);
if (errors.length) {
  console.error(`[${lang}] 失敗 ${errors.length} 件`);
  for (const e of errors.slice(0, 200)) console.error(`  ! ${e}`);
  process.exit(1);
}
console.log(`[${lang}] 合格（キー・形・補間名・空の訳${flag('--plural-one') ? '・one/other' : ''}${flag('--no-kana') ? '・仮名なし' : ''}${flag('--no-han') ? '・漢字なし' : ''}）`);
