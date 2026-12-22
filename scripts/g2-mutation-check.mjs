/**
 * GX-18 G2（貼り付けの書式）と U4B（入力と表示の公開フラグの組の守り）の変異検査：G2・U4B で足した規則を1か所ずつ壊し、試験が落ちる
 * （＝その規則を見張っている）ことを確かめる。設計書 `design/gx18-locale-formats-design-2026-12.md` §2-4・§6-1-5。
 * 形は `hx18-mutation-check.mjs` と同じ（`applyEdits`・`--check`・番号の指定）。**gx18 系の共通の道具（`scripts/lib/gx18-mutation-runner.mjs`）は使わない**（`--check` を受けないため）。
 *   node scripts/g2-mutation-check.mjs            全部
 *   node scripts/g2-mutation-check.mjs 3 12       番号を指定
 *   node scripts/g2-mutation-check.mjs --check    from が各ちょうど1回あるか（と、`by` が指す試験の id が試験にあるか）だけ確かめる（試験は走らせない・ファイルは書かない）
 *
 * - 元のバイト列（改行も）を保存し、1か所ずつ書き換えて、対象の試験だけを走らせ、必ず元に戻す（異常終了でも戻す）。CRLF のファイルは LF に直して当て、元が CRLF なら戻す。
 * - `from` は、その文字列がファイルに**ちょうど1回**ある時だけ使う（0回・2回以上なら検査の失敗）。
 * - 「止まった」＝試験が落ちた。「時間切れ」「試験が走らなかった」は止まった数に入れず別に数える。
 * - 各変異の第4要素 `by` は、**止めるはずの試験の id**（試験の題の先頭。`G2-1`＝`decimal-input-g2.test.mjs` の「G2-1 …」・`U4B-2`＝`feature-flags-pair.test.mjs` の「U4B-2 …」）。
 *   **落ちた試験の題を `by` と照らし合わせて分ける**：`stopped`＝`by` の試験が落ちた／`OTHER`＝**別の試験で止まった**（落ちたが `by` の試験は1つも落ちていない：
 *   `by` か試験を見直す。終了コード 4）。流した結果の「←」の後ろに落ちた試験の題が出る。
 * - **`by` は、書いた時点では流して確かめていない**（`--check` で `from` と試験の id の存在だけ確かめた）。初めて流して「別の試験で止まった」（OTHER）が出たら、`by` を実際に落ちた試験へ直す。
 * - 範囲：端末の小数点が `null` の間（今の本番）に G2 が効かないこと（M01・M06・M08・M10・M32・M50）・G2 の手順1〜7・表の全升・エラーの文・公開フラグの組。
 *   **壊していない規則**：区切り1個の `.` `,` の規則（G1・D2・D16）は `decimal-input-gx18.test.mjs`・既存の変異の道具の範囲。等しい変異は入れていない
 *   （例：`before.length > 0` を外す変異は、区切り1個の形が先に G1 へ回るので結果が変わらない）。
 * - メモリ：試験は1本ずつ（`--test-concurrency=1`）。環境変数 `G2_MUT_CONCURRENCY` で変えられる。動かす間は、ほかの試験・編集をしない（ファイルを書き換えるため）。
 * - 規則を変えたら、この一覧と試験の不変条件を見直す。
 */
import { spawnSync } from 'node:child_process';
import { Buffer } from 'node:buffer';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { guardCli } from './lib/mutation-cli-guard.mjs';

guardCli(import.meta.url);

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
/** 全部の変異で流す試験（G2・U4B の新しい試験と、貼り付けの解析・辞書・端末の小数点の配線に関わる既存の試験） */
const TESTS = [
  'src/utils/decimal-input-g2.test.mjs',
  'src/config/feature-flags-pair.test.mjs',
  'src/utils/decimal-input.test.mjs',
  'src/utils/decimal-input-gx18.test.mjs',
  'src/utils/amount-decimals.test.mjs',
  'src/i18n/device-number-format.test.mjs',
  'src/i18n/i18n-dict.test.mjs',
];
const TIMEOUT_MS = 300_000;

const DI = 'src/utils/decimal-input.ts';
const MSG = 'src/components/number-input-error.tsx';
const NATIVE = 'src/i18n/device-number-format.native.ts';
const REGION = 'src/i18n/region-format.ts';
const FLAGS = 'src/config/feature-flags.ts';
const dict = (lang) => `src/i18n/dict/${lang}.ts`;

const SPACES = "'\\u0020\\u00A0\\u202F\\u2009'";
const GROUP_CHECK = "  if (!GROUP_HEAD.test(groups[0]) || groups.slice(1).some((g) => !GROUP_REST.test(g))) return PASTED_INVALID;\n";
const OK_RETURN = "  return { ok: true, intPart: groups.join(''), fracPart };";

/**
 * [番号の見出し, ファイル, [[from, to], …], { by: [止めるはずの試験の id…] }]
 * 等しい変異と判断して入れなかった物：
 *  - `before.length > 0`（手順5の最初の枝）を外す：区切り1個の形（`.`・`,`）は手順4で G1 へ回るので、`before` が空になる入力が最初の枝に届かない
 */
const M = [
  // ── 入口の条件：端末の小数点が null でない時だけ G2（今の本番〈null〉を変えない） ──
  ['M01 端末の小数点が null でも G2 を読む（入口の条件を外す）', DI, [['  const pasted = given != null;', '  const pasted = true;']], { by: ['G2-3', 'G2-2', 'G2-7'] }],
  ['M02 入口の条件を逆にする（null の時だけ G2）', DI, [['  const pasted = given != null;', '  const pasted = given == null;']], { by: ['G2-1', 'G2-2', 'G2-7'] }],
  // ── 手順1：全角 ──
  ['M03 全角の数字を半角にしない', DI, [["    .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xff10 + 0x30))\n", '']], { by: ['G2-1', 'G2-2'] }],
  ['M04 全角の数字を1つずれた数字にする（１→2）', DI, [['c.charCodeAt(0) - 0xff10 + 0x30', 'c.charCodeAt(0) - 0xff10 + 0x31']], { by: ['G2-1', 'G2-2'] }],
  ['M05 全角の「．」を半角にしない', DI, [["    .replace(/．/g, '.')\n", '']], { by: ['G2-1b', 'G2-7', 'G2-2'] }],
  ['M06 端末の小数点が null でも全角を半角にする', DI, [['  const s = pasted ? toHalfWidth(trimmed) : trimmed;', '  const s = toHalfWidth(trimmed);']], { by: ['G2-3', 'G2-2'] }],
  ['M07 全角の「，」を半角にしない', DI, [["    .replace(/，/g, ',');", '    ;']], { by: ['G2-1', 'G2-2'] }],
  // ── 手順2：符号 ──
  ['M08 端末の小数点が null でも、符号の後の空白・アポストロフィを使ってよい文字にする', DI, [['    const negativeBody = pasted ? NEGATIVE_BODY_PASTED : NEGATIVE_BODY;', '    const negativeBody = NEGATIVE_BODY_PASTED;']], { by: ['G2-3', 'G2-2'] }],
  ['M09 符号の後の空白・アポストロフィを使ってよい文字にしない（`-1 234` が invalid）', DI, [['    const negativeBody = pasted ? NEGATIVE_BODY_PASTED : NEGATIVE_BODY;', '    const negativeBody = NEGATIVE_BODY;']], { by: ['G2-1', 'G2-1b', 'G2-2'] }],
  // ── 手順3：使ってよい文字 ──
  ['M10 端末の小数点が null でも空白・アポストロフィを使ってよい文字にする', DI, [['  if (!(pasted ? PASTED_CHARS : PLAIN_CHARS).test(s)) return', '  if (!PASTED_CHARS.test(s)) return']], { by: ['G2-3', 'G2-2'] }],
  ['M11 空白・アポストロフィを使ってよい文字にしない', DI, [['  if (!(pasted ? PASTED_CHARS : PLAIN_CHARS).test(s)) return', '  if (!PLAIN_CHARS.test(s)) return']], { by: ['G2-1', 'G2-2'] }],
  ['M12 U+202F（細い改行しない空白）を空白の仲間に入れない', DI, [[`const SPACE_CHARS = ${SPACES};`, "const SPACE_CHARS = '\\u0020\\u00A0\\u2009';"]], { by: ['G2-1', 'G2-2'] }],
  ['M13 U+2009（細い空白）を空白の仲間に入れない', DI, [[`const SPACE_CHARS = ${SPACES};`, "const SPACE_CHARS = '\\u0020\\u00A0\\u202F';"]], { by: ['G2-1', 'G2-2'] }],
  ['M14 U+00A0（改行しない空白）を空白の仲間に入れない', DI, [[`const SPACE_CHARS = ${SPACES};`, "const SPACE_CHARS = '\\u0020\\u202F\\u2009';"]], { by: ['G2-1', 'G2-2'] }],
  ['M15 U+2019（右シングル引用符）をアポストロフィの仲間に入れない', DI, [['const APOSTROPHE_CHARS = "\'\\u2019";', 'const APOSTROPHE_CHARS = "\'";']], { by: ['G2-1', 'G2-2'] }],
  ['M16 アポストロフィを使ってよい文字に入れない', DI, [['const APOSTROPHE_CHARS = "\'\\u2019";', 'const APOSTROPHE_CHARS = "";']], { by: ['G2-1', 'G2-2'] }],
  // ── 手順4：区切りの数と種類 ──
  ['M17 空白・アポストロフィ1個の形を G2 に回さない（空白1個を G1 の桁区切りの形と読む）', DI, [["  return seps.length >= 2 || (seps.length === 1 && seps !== '.' && seps !== ',');", '  return seps.length >= 2;']], { by: ['G2-1', 'G2-2'] }],
  ['M18 `.` か `,` が1個だけの形も G2 の読み方に回す（`12,5` を桁区切りと読む）', DI, [['  return seps.length >= 2 ||', '  return seps.length >= 1 ||']], { by: ['G2-1b', 'G2-2'] }],
  ['M19 端末の小数点が null の時、区切り2個以上を invalid にしない', DI, [["  } else if (seps.length > 1) {\n    return { ok: false, error: 'invalid' };\n  } else if (seps.length === 1) {", '  } else if (seps.length === 1) {']], { by: ['G2-3', 'G2-2'] }],
  // ── 手順5：形を決める ──
  ['M20 最後の区切りと同じ記号が前にもある形を小数点つきと読む（`g` が最後の区切りと違う条件を外す）', DI, [['before.every((k) => k === before[0]) && before[0] !== last) {', 'before.every((k) => k === before[0])) {']], { by: ['G2-1', 'G2-2'] }],
  ['M21 区切りの種類が混ざっていても桁区切りと読む（`1 234\'567`）', DI, [['  } else if (kinds.every((k) => k === kinds[0])) {', '  } else if (kinds.length > 0) {']], { by: ['G2-1', 'G2-2'] }],
  ['M22 アポストロフィを空白と同じ記号にする', DI, [["  return APOSTROPHE_CHARS.includes(c) ? 'A' : 'S';", "  return 'S';"]], { by: ['G2-1', 'G2-2'] }],
  ['M23 空白の種類を別の記号にする（U+0020 と U+202F が混ざると invalid）', DI, [["  return APOSTROPHE_CHARS.includes(c) ? 'A' : 'S';", "  return APOSTROPHE_CHARS.includes(c) ? 'A' : (c as SepKind);"]], { by: ['G2-1', 'G2-2'] }],
  ['M24 アポストロフィの2種類を別の記号にする（U+0027 と U+2019 が混ざると invalid）', DI, [["  return APOSTROPHE_CHARS.includes(c) ? 'A' : 'S';", "  return APOSTROPHE_CHARS.includes(c) ? (c as SepKind) : 'S';"]], { by: ['G2-1', 'G2-2'] }],
  // ── 手順6：組の形 ──
  ['M25 最初の組の先頭の0を許す（`0 123`）', DI, [['!GROUP_HEAD.test(groups[0]) ||', '!/^\\d{1,3}$/.test(groups[0]) ||']], { by: ['G2-1b', 'G2-2'] }],
  ['M26 最初の組が4桁以上でも許す（`1234 567`）', DI, [['!GROUP_HEAD.test(groups[0]) ||', '!/^[1-9]\\d*$/.test(groups[0]) ||']], { by: ['G2-1b', 'G2-2'] }],
  ['M27 残りの組が2桁でも許す（インド式 `1,23,456`）', DI, [['!GROUP_REST.test(g)', '!/^\\d{2,3}$/.test(g)']], { by: ['G2-1', 'G2-2'] }],
  ['M28 残りの組が4桁以上でも許す（`1 2345`）', DI, [['const GROUP_REST = /^\\d{3}$/;', 'const GROUP_REST = /^\\d{3,}$/;']], { by: ['G2-1b', 'G2-2'] }],
  ['M29 手順6（組の形）と手順7（端末の小数点との照合）の順を入れ替える（記号の照合が先）', DI, [[GROUP_CHECK, ''], [OK_RETURN, `${GROUP_CHECK}${OK_RETURN}`]], { by: ['G2-1', 'G2-2'] }],
  // ── 手順7：端末の小数点との照合 ──
  ['M30 小数点の無い桁区切りが端末の小数点と同じ記号でも separatorMismatch にしない（`1.234.567` を日本で値にする）', DI, [["  if (decimal != null ? decimal !== device : (group === '.' || group === ',') && group === device) {", '  if (decimal != null ? decimal !== device : false) {']], { by: ['G2-1', 'G2-2'] }],
  ['M31 小数点が端末の小数点と違っても separatorMismatch にしない（`1.234,56` を日本で値にする）', DI, [["  if (decimal != null ? decimal !== device : (group === '.' || group === ',') && group === device) {", "  if (decimal != null ? false : (group === '.' || group === ',') && group === device) {"]], { by: ['G2-1', 'G2-2'] }],
  ['M32 separatorMismatch に端末の小数点を付けない', DI, [["error: 'separatorMismatch', decimalSeparator: device }", "error: 'separatorMismatch' }"]], { by: ['G2-1', 'G2-2'] }],
  ['M33 separatorMismatch を invalid にする', DI, [["error: 'separatorMismatch', decimalSeparator: device }", "error: 'invalid' }"]], { by: ['G2-1', 'G2-2'] }],
  ['M34 残りの組の桁数を見ない（最初の組だけ確かめる。`1 23`・`1,234,56`）', DI, [['|| groups.slice(1).some((g) => !GROUP_REST.test(g))) return PASTED_INVALID;', ') return PASTED_INVALID;']], { by: ['G2-1', 'G2-1b', 'G2-2'] }],
  // ── 手順8へ渡す値 ──
  ['M35 小数部を落とす（`1,234.56` が 1234）', DI, [["  return { ok: true, intPart: groups.join(''), fracPart };", "  return { ok: true, intPart: groups.join(''), fracPart: '' };"]], { by: ['G2-1', 'G2-2'] }],
  ['M36 整数部の最初の組だけを使う（`1 234` が 1）', DI, [["  return { ok: true, intPart: groups.join(''), fracPart };", '  return { ok: true, intPart: groups[0], fracPart };']], { by: ['G2-1', 'G2-2'] }],
  // ── エラーの文 ──
  ['M37 separatorMismatch の文を出さない（invalid の文にする）', MSG, [["      return t('numberInput.error.separatorMismatch', { decimal: result.decimalSeparator ?? '.' });", "      return t('numberInput.error.invalid');"]], { by: ['G2-6b'] }],
  ['M38 separatorMismatch の文に小数点を渡さない', MSG, [["{ decimal: result.decimalSeparator ?? '.' }", "{ decimal: '.' }"]], { by: ['G2-6b'] }],
  ['M39 ja の辞書に separatorMismatch の文が無い', dict('ja'), [["  'numberInput.error.separatorMismatch': 'この欄では小数点を「{decimal}」として読みます。桁区切りを入れずに入力してください',\n", '']], { by: ['G2-6'] }],
  ['M40 en の文に {decimal} が無い', dict('en'), [['This field reads “{decimal}” as the decimal point.', 'This field reads the decimal point.']], { by: ['G2-6'] }],
  ['M41 de の文が英語のまま', dict('de'), [["'In diesem Feld gilt „{decimal}“ als Dezimaltrennzeichen. Gib die Zahl ohne Tausendertrennzeichen ein.'", "'This field reads “{decimal}” as the decimal point. Enter the number without thousands separators.'"]], { by: ['G2-6'] }],
  // ── 配線：公開フラグ → 端末の小数点 → G2 ──
  ['M42 公開フラグが偽でも端末の小数点を読む（native の `MULTILINGUAL` を true にする）', NATIVE, [['const MULTILINGUAL = SHOW_MULTILINGUAL_UI || DEV_MULTILINGUAL_PREVIEW;', 'const MULTILINGUAL = true;']], { by: ['G2-7', 'U4B-2'] }],
  // ── U4B：入力と表示の公開フラグの組 ──
  ['M43 native の条件から開発の Build の条件（DEV_MULTILINGUAL_PREVIEW）を外す', NATIVE, [['const MULTILINGUAL = SHOW_MULTILINGUAL_UI || DEV_MULTILINGUAL_PREVIEW;', 'const MULTILINGUAL = SHOW_MULTILINGUAL_UI;']], { by: ['U4B-2', 'G2-7'] }],
  ['M44 表示の条件から開発の Build の条件を外す', REGION, [['export const REGIONAL_FORMATS = SHOW_REGIONAL_FORMATS || DEV_MULTILINGUAL_PREVIEW;', 'export const REGIONAL_FORMATS = SHOW_REGIONAL_FORMATS;']], { by: ['U4B-2'] }],
  ['M45 表示の条件が入力側のフラグ（SHOW_MULTILINGUAL_UI）に従う', REGION, [['export const REGIONAL_FORMATS = SHOW_REGIONAL_FORMATS || DEV_MULTILINGUAL_PREVIEW;', 'export const REGIONAL_FORMATS = SHOW_MULTILINGUAL_UI || DEV_MULTILINGUAL_PREVIEW;']], { by: ['U4B-2', 'U4B-3'] }],
  ['M46 SHOW_REGIONAL_FORMATS だけ true にする（表示だけ地域の書式・入力は「.」）', FLAGS, [['export const SHOW_REGIONAL_FORMATS = false;', 'export const SHOW_REGIONAL_FORMATS = true;']], { by: ['U4B-1'] }],
  ['M47 SHOW_MULTILINGUAL_UI だけ true にする（入力だけ端末の小数点・表示は「.」）', FLAGS, [['export const SHOW_MULTILINGUAL_UI = false;', 'export const SHOW_MULTILINGUAL_UI = true;']], { by: ['U4B-1'] }],
  ['M48 SHOW_REGIONAL_FORMATS を真偽値の直書きでなくする', FLAGS, [['export const SHOW_REGIONAL_FORMATS = false;', 'export const SHOW_REGIONAL_FORMATS = !SHOW_MULTILINGUAL_UI;']], { by: ['U4B-1'] }],
  ['M49 表示の公開フラグを region-format.ts 以外でも読む（入口が2つになる）', NATIVE, [['const MULTILINGUAL = SHOW_MULTILINGUAL_UI || DEV_MULTILINGUAL_PREVIEW;', 'const MULTILINGUAL = SHOW_MULTILINGUAL_UI || DEV_MULTILINGUAL_PREVIEW;\nvoid SHOW_REGIONAL_FORMATS;']], { by: ['U4B-3'] }],
];

/** `by` の id（`G2-1`・`U4B-2` など）が試験の題の先頭にあるか（`--check`） */
function testTitleExists(id) {
  const re = new RegExp(`test\\(['\`]${id.replace(/[-]/g, '\\-')}[ 　：]`);
  return TESTS.some((t) => existsSync(join(ROOT, t)) && re.test(readFileSync(join(ROOT, t), 'utf8')));
}

/** 落ちた試験の題が `by` の id で始まるか（`G2-1 …`・`U4B-2 …`。題は `id` の後に空白か「：」が続く） */
function titleHasId(title, id) {
  return new RegExp(`^${id.replace(/[-]/g, '\\-')}[ 　：]`).test(title);
}

function applyEdits(text, edits, label) {
  let out = text;
  for (const [from, to] of edits) {
    const n = out.split(from).length - 1;
    if (n !== 1) throw new Error(`「${label}」：from が ${n} 回ある（1回でなければならない）：${from.slice(0, 70)}`);
    out = out.replace(from, () => to);
  }
  return out;
}

function runTests() {
  const r = spawnSync(process.execPath, ['--test', `--test-concurrency=${process.env.G2_MUT_CONCURRENCY ?? '1'}`, ...TESTS], { cwd: ROOT, encoding: 'utf8', timeout: TIMEOUT_MS, maxBuffer: 64 * 1024 * 1024 });
  if (r.error && r.error.code === 'ETIMEDOUT') return { stopped: false, unknown: 'timeout', why: '時間切れ', failed: [] };
  const out = `${r.stdout}\n${r.stderr}`;
  const failed = [...out.matchAll(/^✖ (.+?) \(\d/gm)].map((m) => m[1]).filter((v, i, a) => a.indexOf(v) === i);
  const fail = Number((/^ℹ fail (\d+)/m.exec(out) ?? [])[1] ?? NaN);
  if (Number.isNaN(fail)) return { stopped: false, unknown: 'not_run', why: '試験が走らなかった', failed };
  return { stopped: fail > 0 || r.status !== 0, why: fail > 0 ? `${fail}件が落ちた` : '', failed };
}

const args = process.argv.slice(2);
const checkOnly = args.includes('--check');
const rest = args.filter((a) => a !== '--check');
const unknownFlag = rest.find((a) => a.startsWith('--'));
if (unknownFlag) {
  console.error(`知らない引数: ${unknownFlag}（使えるのは --check と、変異の番号）`);
  process.exit(4);
}
const badPick = rest.find((a) => !/^\d+$/.test(a) || Number(a) < 1 || Number(a) > M.length);
if (badPick !== undefined) {
  console.error(`指定「${badPick}」に当たる変異が無い（番号は 1〜${M.length}）`);
  process.exit(4);
}

if (checkOnly) {
  let bad = 0;
  M.forEach(([label, file, edits, opts], i) => {
    try {
      applyEdits(readFileSync(join(ROOT, file), 'utf8').replace(/\r\n/g, '\n'), edits, label);
    } catch (e) {
      bad += 1;
      console.log(`BROKEN ${i + 1} ${e.message}`);
    }
    for (const id of opts?.by ?? []) {
      if (!testTitleExists(id)) {
        bad += 1;
        console.log(`BROKEN ${i + 1} 「${label}」：by の試験 id「${id}」が試験の題に無い`);
      }
    }
    if (!opts?.by || opts.by.length === 0) {
      bad += 1;
      console.log(`BROKEN ${i + 1} 「${label}」：by（止めるはずの試験）が無い`);
    }
  });
  for (const t of TESTS) {
    if (!existsSync(join(ROOT, t))) {
      bad += 1;
      console.log(`BROKEN 試験が無い：${t}`);
    }
  }
  console.log(`変異 ${M.length} 件の from を確認：壊れている ${bad} 件`);
  process.exit(bad === 0 ? 0 : 1);
}

const picks = rest.map(Number);
const targets = M.map((m, i) => [i + 1, m]).filter(([n]) => picks.length === 0 || picks.includes(n));

// 元の試験が通ることを先に確かめる（通らない状態で変異を回すと全部「止まった」に見える）
const base = runTests();
if (base.stopped || base.unknown) {
  console.error(`元の状態で試験が通らない：${base.why}\n${base.failed.join('\n')}`);
  process.exit(2);
}

const originals = new Map();
const restoreAll = () => {
  for (const [file, buf] of originals) writeFileSync(join(ROOT, file), buf);
};
process.on('exit', restoreAll);
process.on('SIGINT', () => process.exit(130));
process.on('SIGTERM', () => process.exit(143));

const rows = [];
for (const [n, [label, file, edits, opts]] of targets) {
  const path = join(ROOT, file);
  const buf = readFileSync(path);
  originals.set(file, buf);
  let row;
  try {
    const crlf = buf.includes(Buffer.from('\r\n'));
    const text = buf.toString('utf8').replace(/\r\n/g, '\n');
    const mutated = applyEdits(text, edits, label);
    writeFileSync(path, Buffer.from(crlf ? mutated.replace(/\n/g, '\r\n') : mutated, 'utf8'));
    const r = runTests();
    const expected = opts?.by ?? [];
    // 落ちた試験の題を `by` と照らし合わせる：`by` の試験が落ちていれば狙い通り（hit）・落ちたが `by` の試験は1つも落ちていなければ「別の試験で止まった」
    const hit = r.stopped && r.failed.some((title) => expected.some((id) => titleHasId(title, id)));
    row = { n, label, file, stopped: r.stopped, hit, unknown: r.unknown ?? null, why: r.why, by: r.failed, expected };
  } catch (e) {
    row = { n, label, file, stopped: false, hit: false, why: `検査の失敗：${e.message}`, by: [], broken: true, expected: opts?.by ?? [] };
  } finally {
    writeFileSync(path, buf);
    originals.delete(file);
  }
  rows.push(row);
  const kind = row.broken ? 'BROKEN ' : row.stopped ? (row.hit ? 'stopped' : 'OTHER  ') : row.unknown === 'timeout' ? 'TIMEOUT' : row.unknown === 'not_run' ? 'NOTRUN ' : 'ESCAPED';
  const detail = row.stopped
    ? row.hit
      ? `  ← ${row.by.find((t) => row.expected.some((id) => titleHasId(t, id))) ?? row.by[0]}  [期待: ${row.expected.join('・')}]`
      : `  ← 別の試験で止まった：${row.by.slice(0, 2).join(' ／ ') || row.why}  [期待: ${row.expected.join('・')}（どれも落ちていない）]`
    : `  (${row.why})`;
  console.log(`${kind} ${String(n).padStart(2)} ${label}${detail}`);
}

// 「時間切れ」「試験が走らなかった」は、試験が変異を見張った証拠にならない：「止まった」に入れず別に数える
const timedOut = rows.filter((r) => r.unknown === 'timeout');
const notRun = rows.filter((r) => r.unknown === 'not_run');
const escaped = rows.filter((r) => !r.stopped && !r.unknown);
const other = rows.filter((r) => r.stopped && !r.hit);
console.log(`\n変異 ${rows.length} 件：止まった（狙った試験で）${rows.filter((r) => r.hit).length}・別の試験で止まった ${other.length}・時間切れ ${timedOut.length}・試験が走らなかった ${notRun.length}・すり抜け ${escaped.length}`);
if (timedOut.length + notRun.length > 0) console.log('時間切れ・試験が走らなかった変異は「止まった」に数えていない（個別に確認する）');
if (other.length > 0) console.log('「別の試験で止まった」変異は、`by` の試験が見張っていない（`by` か試験を見直す）：' + other.map((r) => `M${String(r.n).padStart(2, '0')}`).join('・'));
process.exit(escaped.length > 0 ? 1 : timedOut.length + notRun.length > 0 ? 3 : other.length > 0 ? 4 : 0);
