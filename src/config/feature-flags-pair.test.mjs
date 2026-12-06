/**
 * GX-18 U4B「入力と表示の公開フラグの組の守り」の静的な試験（`node --test src/config/feature-flags-pair.test.mjs`）。
 *
 * 入力の小数点（と G2 の貼り付けの書式）は `SHOW_MULTILINGUAL_UI`、表示の桁区切り・小数点は `SHOW_REGIONAL_FORMATS` の後ろにある。
 * **片方だけ true にすると、表示が `1.234,56` で入力欄は `.`、またはその逆になる**（設計書 §2-14・N5 と同じ種類の食い違い）。
 * 2つの公開フラグは**同じ値**でなければならない（同時に切り替える）。ここはその守り。**フラグの値は変えない**（読むだけ。両方 true にする時も通る）。
 *
 *   U4B-1  2つのフラグが、真偽値の直書きで1回ずつ宣言され、同じ値
 *   U4B-2  効く条件の形が対になっている：入力側 `SHOW_MULTILINGUAL_UI || DEV_MULTILINGUAL_PREVIEW`・表示側 `SHOW_REGIONAL_FORMATS || DEV_MULTILINGUAL_PREVIEW`
 *          （開発の Build の条件〈`DEV_MULTILINGUAL_PREVIEW`〉も同じ）
 *   U4B-3  表示の条件の入口は `region-format.ts` の1か所（フラグを別に読む所が無い）
 *   U4B-4  検査の関数が、食い違いを実際に検出する（片方だけ true・宣言が無い・直書きでない）
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { test } from 'node:test';

const SRC = join(import.meta.dirname, '..');
const lf = (s) => s.replace(/\r\n/g, '\n');
const read = (...p) => lf(readFileSync(join(SRC, ...p), 'utf8'));
/** コメントを除いたコード */
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

function listFiles(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...listFiles(p));
    else if (/\.(ts|tsx)$/.test(name)) out.push(p);
  }
  return out;
}

/** `feature-flags.ts` の本文から、2つのフラグの値を読む。直書きの真偽値でない・宣言が1回でない時は理由を返す */
function readPairedFlags(flagsSource) {
  const body = code(lf(flagsSource));
  const read1 = (name) => {
    const decls = [...body.matchAll(new RegExp(`export const ${name}\\s*=\\s*([^;]+);`, 'g'))];
    if (decls.length !== 1) return { error: `${name} の宣言が ${decls.length} 回` };
    const value = decls[0][1].trim();
    if (value !== 'true' && value !== 'false') return { error: `${name} が真偽値の直書きでない（${value}）` };
    return { value: value === 'true' };
  };
  const multilingual = read1('SHOW_MULTILINGUAL_UI');
  const regional = read1('SHOW_REGIONAL_FORMATS');
  if (multilingual.error || regional.error) return { error: multilingual.error ?? regional.error };
  return { multilingual: multilingual.value, regional: regional.value, paired: multilingual.value === regional.value };
}

test('U4B-1 SHOW_REGIONAL_FORMATS と SHOW_MULTILINGUAL_UI は、真偽値の直書きで1回ずつ宣言され、同じ値（同時に切り替える）', () => {
  const r = readPairedFlags(read('config', 'feature-flags.ts'));
  ok(!r.error, r.error);
  ok(r.paired, `SHOW_MULTILINGUAL_UI=${r.multilingual} と SHOW_REGIONAL_FORMATS=${r.regional} が食い違っている（入力と表示の小数点がずれる）`);
  // 開発の Build の条件は1つの定数（両方の条件が同じ DEV_MULTILINGUAL_PREVIEW を使う）
  ok(/export const DEV_MULTILINGUAL_PREVIEW = __DEV__;/.test(read('config', 'feature-flags.ts')));
});

/** 効く条件の式（`NAME = FLAG || DEV_MULTILINGUAL_PREVIEW;`）の FLAG を返す */
function effectiveFlagOf(source, name) {
  const m = new RegExp(`(?:export )?const ${name} = (\\w+) \\|\\| DEV_MULTILINGUAL_PREVIEW;`).exec(code(lf(source)));
  return m ? m[1] : null;
}

test('U4B-2 効く条件の形が対になっている：入力側は SHOW_MULTILINGUAL_UI || DEV_MULTILINGUAL_PREVIEW・表示側は SHOW_REGIONAL_FORMATS || DEV_MULTILINGUAL_PREVIEW', () => {
  // 入力の小数点（と G2）の条件：端末の小数点を読む所（`src/i18n/index.ts` の `MULTILINGUAL` と同じ式）
  equal(effectiveFlagOf(read('i18n', 'device-number-format.native.ts'), 'MULTILINGUAL'), 'SHOW_MULTILINGUAL_UI');
  equal(effectiveFlagOf(read('i18n', 'index.ts'), 'MULTILINGUAL'), 'SHOW_MULTILINGUAL_UI');
  // 表示の条件：地域の書式（桁区切り・小数点・日付・時計・週・CSV の形）
  equal(effectiveFlagOf(read('i18n', 'region-format.ts'), 'REGIONAL_FORMATS'), 'SHOW_REGIONAL_FORMATS');
  // 入力側にも表示側にも、フラグを単独（`|| DEV_MULTILINGUAL_PREVIEW` なし）で条件にした式を足していない
  for (const [file, flag] of [
    [['i18n', 'device-number-format.native.ts'], 'SHOW_MULTILINGUAL_UI'],
    [['i18n', 'region-format.ts'], 'SHOW_REGIONAL_FORMATS'],
  ]) {
    const body = code(read(...file));
    const uses = [...body.matchAll(new RegExp(`\\b${flag}\\b`, 'g'))].length;
    equal(uses, 2, `${file.join('/')}: ${flag} は import と効く条件の式の2か所だけ（${uses}）`);
  }
});

test('U4B-3 表示の公開フラグ SHOW_REGIONAL_FORMATS をコードで読むのは region-format.ts だけ（表示の条件の入口は1か所）', () => {
  const readers = listFiles(SRC)
    .filter((f) => !/\.test\./.test(f))
    .filter((f) => /\bSHOW_REGIONAL_FORMATS\b/.test(code(lf(readFileSync(f, 'utf8')))))
    .map((f) => relative(SRC, f).split(sep).join('/'))
    .sort();
  deepEqual(readers, ['config/feature-flags.ts', 'i18n/region-format.ts']);
});

test('U4B-4 検査の関数が食い違いを検出する（片方だけ true・宣言なし・直書きでない・両方 true は通る）', () => {
  const flags = (m, r) => `export const SHOW_MULTILINGUAL_UI = ${m};\nexport const SHOW_REGIONAL_FORMATS = ${r};\n`;
  equal(readPairedFlags(flags('false', 'false')).paired, true);
  equal(readPairedFlags(flags('true', 'true')).paired, true); // 同時に切り替えれば通る（値は変えない試験ではない）
  equal(readPairedFlags(flags('true', 'false')).paired, false);
  equal(readPairedFlags(flags('false', 'true')).paired, false);
  ok(readPairedFlags(flags('false', '!__DEV__')).error?.includes('直書き'));
  ok(readPairedFlags('export const SHOW_MULTILINGUAL_UI = false;\n').error?.includes('SHOW_REGIONAL_FORMATS'));
  ok(readPairedFlags(`${flags('false', 'false')}export const SHOW_REGIONAL_FORMATS = false;\n`).error?.includes('2 回'));
  // コメントの中の宣言は数えない
  equal(readPairedFlags(`// export const SHOW_REGIONAL_FORMATS = true;\n${flags('false', 'false')}`).paired, true);
});
