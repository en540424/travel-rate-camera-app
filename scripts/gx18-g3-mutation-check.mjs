/**
 * GX-18 G3（地域の書式の土台と金額・レートの表示）の「変異テスト」。守りを1つずつ壊した版を作り、テストが**落ちる**ことを確かめる
 * （落ちなければ、そのテストは守りを止めていない）。実行：`node scripts/gx18-g3-mutation-check.mjs`（終了コード 0＝全部の変異が落ちた）。
 * 変異を入れたファイルは、成功・失敗・中断のどれでも元の中身へ戻す（戻した後に中身が同じかも確かめる）。git は使わない。
 * 変異は「`find` がファイルにちょうど1回ある」ことを確かめてから当てる（当たらない変異は失敗）。
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FORMAT = 'src/utils/format.ts';
const MONEY = 'src/utils/money-core.ts';
const AXIS = 'src/utils/analytics-core.ts';
const CORE = 'src/utils/region-format-core.ts';
const REGION = 'src/i18n/region-format.ts';
const FLAGS = 'src/config/feature-flags.ts';
const LAYOUT = 'src/app/_layout.tsx';
const RATE_CHECK = 'src/utils/rate-check-core.ts';

/** 変異ごとに回すテスト（新しい3つと、表示・入力・呼び出しの表に関わる既存のテスト） */
const TESTS = [
  'src/utils/region-format-core.test.mjs',
  'src/utils/format-regional.test.mjs',
  'src/i18n/region-format.test.mjs',
  'src/constants/currencies-w03.test.mjs',
  'src/utils/home-format.test.mjs',
  'src/utils/home-format-callers.test.mjs',
  'src/utils/money-core.test.mjs',
  'src/utils/analytics-core.test.mjs',
  'src/i18n/device-number-format.test.mjs',
  'src/utils/rate-check-core.test.mjs',
];

/** @type {{ id: string, file: string, find: string, replace: string }[]} */
const MUTANTS = [
  // フラグを見ない・フラグが偽でも地域の書式を使う
  { id: 'G3-01 地域の書式のフラグを見ない（常に真）', file: REGION, find: 'const REGIONAL_FORMATS = SHOW_REGIONAL_FORMATS || DEV_MULTILINGUAL_PREVIEW;', replace: 'const REGIONAL_FORMATS = true;' },
  { id: 'G3-02 公開フラグ SHOW_REGIONAL_FORMATS を true にする', file: FLAGS, find: 'export const SHOW_REGIONAL_FORMATS = false;', replace: 'export const SHOW_REGIONAL_FORMATS = true;' },
  { id: 'G3-03 フラグが偽でも表示の区切りの初期値がドイツ式', file: FORMAT, find: 'let displaySeparators: NumberSeparators = DEFAULT_SEPARATORS;', replace: "let displaySeparators: NumberSeparators = { decimal: ',', grouping: '.' };" },
  { id: 'G3-04 resolveRegionFormat が enabled を見ない（偽でも端末の値を使う）', file: CORE, find: 'if (input.enabled !== true) return DEFAULT_REGION_FORMAT;', replace: '' },
  { id: 'G3-05 formatMoney の既定の区切りがドイツ式', file: MONEY, find: 'export function formatMoney(amount: number, code: CurrencyCode, separators: NumberSeparators = DEFAULT_SEPARATORS)', replace: "export function formatMoney(amount: number, code: CurrencyCode, separators: NumberSeparators = { decimal: ',', grouping: '.' })" },
  // 端末の値を毎回読む・動いている間に読む
  { id: 'G3-06 getRegionFormat が呼ばれるたびに端末の値を読む', file: REGION, find: '  return REGION_FORMAT;\n}', replace: '  return resolveRegionFormat({ enabled: true, locales: readDeviceLocales(), calendars: readDeviceCalendars() });\n}' },
  { id: 'G3-07 フラグが偽でも端末の値を読む（読み取りの条件を外す）', file: REGION, find: 'freezeRegionFormat(\n  REGIONAL_FORMATS\n    ?', replace: 'freezeRegionFormat(\n  true\n    ?' },
  { id: 'G3-08 起動の1回の他に setDisplaySeparators を呼ぶ（getRegionFormat の中）', file: REGION, find: '  return REGION_FORMAT;\n}', replace: '  setDisplaySeparators(REGION_FORMAT.separators);\n  return REGION_FORMAT;\n}' },
  { id: 'G3-09 _layout の region-format の import を外す', file: LAYOUT, find: "import '@/i18n/region-format';\n", replace: '' },
  // 区切りの取り違え・負の符号・桁
  { id: 'G3-10 applySeparators が小数点と桁区切りを取り違える', file: CORE, find: "out += ch === ',' ? sep.grouping : ch === '.' ? sep.decimal : ch;", replace: "out += ch === ',' ? sep.decimal : ch === '.' ? sep.grouping : ch;" },
  { id: 'G3-11 formatMoney が負の符号を落とす', file: MONEY, find: "return `${value < 0 ? '-' : ''}${joinSymbolAndAmount(c, applySeparators(abs, separators))}`;", replace: 'return `${joinSymbolAndAmount(c, applySeparators(abs, separators))}`;' },
  { id: 'G3-12 formatForeign の小数の桁を通貨の桁でなく2桁に固定', file: FORMAT, find: '    maximumFractionDigits: currency.decimals,\n  });\n  return joinSymbolAndAmount(currency, applySeparators(formatted', replace: '    maximumFractionDigits: 2,\n  });\n  return joinSymbolAndAmount(currency, applySeparators(formatted' },
  { id: 'G3-13 formatRateNumber のレートの桁（100以上は2桁・未満は4桁）を逆にする', file: MONEY, find: 'const d = rate >= 100 ? 2 : 4;', replace: 'const d = rate >= 100 ? 4 : 2;' },
  { id: 'G3-14 formatMoney の小数の桁（通貨の桁）を落とす', file: MONEY, find: '    minimumFractionDigits: c.decimals,\n    maximumFractionDigits: c.decimals,\n  });\n  return `${value', replace: '    minimumFractionDigits: 0,\n    maximumFractionDigits: 0,\n  });\n  return `${value' },
  // 数の部分以外・一部の関数に当て忘れる
  { id: 'G3-15 formatRate の通常の分岐に表示の区切りを当てない', file: FORMAT, find: "minimumFractionDigits: 2, maximumFractionDigits: 2 }), displaySeparators)}`;", replace: "minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;" },
  { id: 'G3-16 formatShortRate（円の旅行）に表示の区切りを当てない', file: FORMAT, find: "if (home === 'JPY') return `¥${source === 'auto' ? formatRateNumber(rate, displaySeparators) : applySeparators(String(rate), displaySeparators)}`;", replace: "if (home === 'JPY') return `¥${source === 'auto' ? formatRateNumber(rate, displaySeparators) : rate}`;" },
  { id: 'G3-17 縦軸（円）に表示の区切りを渡さない', file: FORMAT, find: "formatAxisLabels(axisMax, units, (numberText) => applySeparators(numberText, displaySeparators))", replace: 'formatAxisLabels(axisMax, units)' },
  { id: 'G3-18 describeRate が区切りを formatRateNumber へ渡さない', file: MONEY, find: 'const shown = formatRateNumber(value, separators);', replace: 'const shown = formatRateNumber(value);' },
  { id: 'G3-19 縦軸の桁区切りの写しを円の桁区切りの枝で落とす', file: AXIS, find: 'return `¥${mapNumber(withThousandsSeparator(Math.round(amount)))}`;', replace: 'return `¥${withThousandsSeparator(Math.round(amount))}`;' },
  { id: 'G3-20 縦軸の幅の見積もりが、桁区切りの文字（空白など）を幅3と数えない（M6）', file: FORMAT, find: 'else if (GROUPING_CHARS.includes(ch) && isDigit(chars[i - 1]) && isDigit(chars[i + 1])) width += 3;', replace: '' },
  // 正規化・端末の値
  { id: 'G3-21 桁区切りが小数点と同じでも通す', file: CORE, find: '|| grouping === decimal) {', replace: ') {' },
  { id: 'G3-22 桁区切りの U+0020 を改行しない空白にしない', file: CORE, find: "grouping: grouping === ' ' ? NBSP : grouping", replace: 'grouping' },
  { id: 'G3-23 週の始まりを 1つずらさない（1〜7 をそのまま）', file: CORE, find: '((v - 1) as Weekday0)', replace: '(v as Weekday0)' },
  { id: 'G3-24 引数なしの toLocaleString を使う（端末の既定のロケールに任せる）', file: FORMAT, find: "const formatted = amount.toLocaleString('en-US', {", replace: 'const formatted = amount.toLocaleString(undefined, {' },
  { id: 'G3-25 表示の区切りの設定が不正な値を正規化しない', file: FORMAT, find: 'displaySeparators = normalizeSeparators(separators?.decimal, separators?.grouping);', replace: 'displaySeparators = separators;' },
  // 独立検品（commit ae38fef）で生き残った2件
  { id: 'G3-26 formatRateNumber の 1 未満の枝に区切りを当てない', file: MONEY, find: String.raw`    return applySeparators(
      rounded >= 1 ? '1' : rounded.toFixed(Math.max(0, 3 - Math.floor(Math.log10(rounded)))).replace(/\.?0+$/, ''),
      separators,
    );`, replace: String.raw`    return rounded >= 1 ? '1' : rounded.toFixed(Math.max(0, 3 - Math.floor(Math.log10(rounded)))).replace(/\.?0+$/, '');` },
  { id: 'G3-27 shouldCheckRate が空白を除いて比べる', file: RATE_CHECK, find: 'return args.rateText !== args.openedRateText || args.currency !== args.openedCurrency;', replace: 'return args.rateText.trim() !== args.openedRateText.trim() || args.currency !== args.openedCurrency;' },
];

function runTests() {
  const r = spawnSync(process.execPath, ['--test', ...TESTS], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28 });
  // 落ちたテストのファイル（「test at <file>:行:列」と、ファイルごと落ちた時の「✖ <file>」）
  const failedFiles = [...(r.stdout + r.stderr).matchAll(/^(?:test at |✖ )(src[\\/][^\s:]+\.test\.mjs)/gm)].map((m) => m[1].replace(/\\/g, '/'));
  return { ok: r.status === 0, failedFiles: [...new Set(failedFiles)] };
}

const results = [];
let survivors = 0;
const base = runTests();
if (!base.ok) {
  console.error('変異を入れる前のテストが通らない：', base.failedFiles.join(', '));
  process.exit(2);
}
for (const m of MUTANTS) {
  const file = path.join(ROOT, m.file);
  const original = fs.readFileSync(file, 'utf8');
  const crlf = original.includes('\r\n');
  const find = crlf ? m.find.replace(/\n/g, '\r\n') : m.find;
  const replace = crlf ? m.replace.replace(/\n/g, '\r\n') : m.replace;
  const count = original.split(find).length - 1;
  if (count !== 1) {
    console.error(`変異「${m.id}」の find が ${count} か所（1か所でなければ当てられない）`);
    process.exit(3);
  }
  try {
    fs.writeFileSync(file, original.replace(find, () => replace));
    const r = runTests();
    results.push({ id: m.id, killed: !r.ok, by: r.failedFiles });
    if (r.ok) survivors++;
  } finally {
    fs.writeFileSync(file, original);
    if (fs.readFileSync(file, 'utf8') !== original) throw new Error(`${m.file} を元へ戻せなかった`);
  }
}
for (const r of results) console.log(`${r.killed ? '止まった' : '抜けた  '}  ${r.id}${r.killed ? `  ← ${r.by.map((f) => path.basename(f)).join('・')}` : ''}`);
console.log(`\n変異 ${results.length} 件・生き残り ${survivors} 件`);
process.exit(survivors === 0 ? 0 : 1);
