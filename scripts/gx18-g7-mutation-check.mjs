/**
 * GX-18 G7（CSV の形式）の変異テスト。実行：`node scripts/gx18-g7-mutation-check.mjs`（終了コード 0＝全部の変異が落ちた）。
 * 共通の走らせ方は `scripts/lib/gx18-mutation-runner.mjs`。
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { runMutations } from './lib/gx18-mutation-runner.mjs';
import { guardCli } from './lib/mutation-cli-guard.mjs';

guardCli(import.meta.url);

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CORE = 'src/lib/csv-export-core.ts';
const PREF = 'src/lib/csv-format-preference.ts';
const SERVICE = 'src/lib/csv-export-service.ts';
const SCREEN = 'src/app/data-management.tsx';
const TRIP_CSV = 'src/lib/trip-csv-export.ts';
const REGION = 'src/i18n/region-format.ts';
const JA = 'src/i18n/dict/ja.ts';
const EN = 'src/i18n/dict/en.ts';

const TESTS = [
  'src/lib/csv-export-g7.test.mjs',
  'src/lib/csv-export-core.test.mjs',
  'src/lib/csv-export-ja-bytes.test.mjs',
  'src/lib/csv-export-home.test.mjs',
  'src/lib/csv-export-i18n.test.mjs',
  'src/i18n/region-format.test.mjs',
  'src/i18n/i18n-dict.test.mjs',
];

const MUTANTS = [
  { id: 'G7-01 escapeCsvField が ; を区切りとして扱わない（常に , だけで囲む）', file: CORE, find: "const separator = delimiter === ';' ? ';' : DELIMITER;", replace: 'const separator = DELIMITER;' },
  { id: 'G7-02 escapeCsvField：区切りでない方（semicolon の時の ,）も囲む', file: CORE, find: "text.includes(separator) ||", replace: "text.includes(separator) || text.includes(',') ||" },
  { id: 'G7-03 escapeCsvField：区切りを含んでも囲まない', file: CORE, find: "text.includes(separator) || ", replace: '' },
  { id: 'G7-04 escapeCsvField：数式の守りから @ を外す', file: CORE, find: "const FORMULA_TRIGGERS = ['=', '+', '-', '@', '\\t', '\\r'];", replace: "const FORMULA_TRIGGERS = ['=', '+', '-', '\\t', '\\r'];" },
  { id: 'G7-05 formatNumberCell：小数点の分岐を逆にする（. の時に展開する）', file: CORE, find: "if (decimal !== ',') return text;", replace: "if (decimal === ',') return text;" },
  { id: 'G7-06 formatNumberCell：指数表記を展開しない', file: CORE, find: "const body = expandExponent(negative ? text.slice(1) : text);", replace: 'const body = text;' },
  { id: 'G7-07 formatNumberCell：負の数の符号を外さずに展開する（-1e-7 が展開されない）', file: CORE, find: "const body = expandExponent(negative ? text.slice(1) : text);", replace: 'const body = expandExponent(text);' },
  { id: 'G7-08 formatNumberCell：展開した後の負の符号を付け直さない', file: CORE, find: "return `${negative ? '-' : ''}${body.replace('.', ',')}`;", replace: "return `${body.replace('.', ',')}`;" },
  { id: 'G7-09 formatNumberCell：小数点を「,」にしない', file: CORE, find: "${body.replace('.', ',')}`;", replace: "${body}`;" },
  // 注：`point <= 0` を `< 0` にする変異は同値（String(x) が指数表記にするのは指数 −7 以下か 21 以上で、point は 0 にならない）なので、境目を -6 の手前へずらす変異にする
  { id: 'G7-10 expandExponent：point <= 0 の境目を -7 まで下げる（1e-7 の point は -6）', file: CORE, find: 'if (point <= 0) return `0.${\'0\'.repeat(-point)}${digits}`;', replace: 'if (point <= -7) return `0.${\'0\'.repeat(-point)}${digits}`;' },
  { id: 'G7-11 expandExponent：小さい数の先頭の 0 の数を1つ増やす', file: CORE, find: "'0'.repeat(-point)}${digits}`;", replace: "'0'.repeat(-point + 1)}${digits}`;" },
  { id: 'G7-12 expandExponent：大きい数の末尾の 0 を足さない', file: CORE, find: "return `${digits}${'0'.repeat(point - digits.length)}`;", replace: 'return digits;' },
  { id: 'G7-13 buildHistoryCsv：semicolon でも区切りが ,', file: CORE, find: "const delimiter: ',' | ';' = options.format === 'semicolon' ? ';' : ',';", replace: "const delimiter: ',' | ';' = ',';" },
  { id: 'G7-14 buildHistoryCsv：semicolon でも小数点が .', file: CORE, find: "const decimal: '.' | ',' = options.format === 'semicolon' ? ',' : '.';", replace: "const decimal: '.' | ',' = '.';" },
  { id: 'G7-15 buildHistoryCsv：comma の既定が semicolon（format 省略で変わる）', file: CORE, find: "options.format === 'semicolon' ? ';' : ','", replace: "options.format !== 'comma' ? ';' : ','" },
  { id: 'G7-16 見出し行のセルに区切りを渡さない', file: CORE, find: 'headers.map((header) => escapeCsvField(header, delimiter)), delimiter)', replace: 'headers.map((header) => escapeCsvField(header)), delimiter)' },
  { id: 'G7-17 行を区切りで繋がない（toCsvLine に区切りを渡さない）', file: CORE, find: 'lines.push(toCsvLine(cells, delimiter));', replace: 'lines.push(toCsvLine(cells));' },
  { id: 'G7-18 メモのセルに区切りを渡さない', file: CORE, find: 'escapeCsvField(row.memo, delimiter),', replace: 'escapeCsvField(row.memo),' },
  { id: 'G7-19 レートのセルの小数点を渡さない', file: CORE, find: 'cells.push(formatNumberCell(row.rateUsed, decimal));', replace: 'cells.push(formatNumberCell(row.rateUsed));' },
  { id: 'G7-20 元金額のセルの小数点を渡さない', file: CORE, find: 'formatNumberCell(foreignAmount, decimal),', replace: 'formatNumberCell(foreignAmount),' },
  { id: 'G7-21 resolveCsvFormat：フラグを見ない', file: CORE, find: "if (input.enabled !== true) return 'comma';", replace: '' },
  { id: 'G7-22 resolveCsvFormat：truthy な値でも有効にする', file: CORE, find: "if (input.enabled !== true) return 'comma';", replace: "if (!input.enabled) return 'comma';" },
  { id: 'G7-23 resolveCsvFormat：選んだ値を無視して端末の小数点だけで決める', file: CORE, find: "if (input.saved === 'comma' || input.saved === 'semicolon') return input.saved;", replace: '' },
  { id: 'G7-24 resolveCsvFormat：端末の小数点の向きを逆にする', file: CORE, find: "return input.decimalSeparator === ',' ? 'semicolon' : 'comma';", replace: "return input.decimalSeparator === ',' ? 'comma' : 'semicolon';" },
  { id: 'G7-25 選び：フラグが偽でも kv を読む', file: PREF, find: "  if (enabled !== true) return null;\n  try {\n    return parseSavedCsvFormat(", replace: "  try {\n    return parseSavedCsvFormat(" },
  { id: 'G7-26 選び：フラグが偽でも kv に書く', file: PREF, find: 'if (enabled !== true || parseSavedCsvFormat(format) == null) return;', replace: 'if (parseSavedCsvFormat(format) == null) return;' },
  { id: 'G7-27 選び：壊れた文字列・知らない値も形式として通す', file: PREF, find: "return raw === 'comma' || raw === 'semicolon' ? raw : null;", replace: "return typeof raw === 'string' && raw !== '' ? (raw as CsvFormat) : null;" },
  { id: 'G7-28 選び：保存のキーを変える', file: PREF, find: "export const CSV_FORMAT_STORAGE_KEY = 'csv_format_v1';", replace: "export const CSV_FORMAT_STORAGE_KEY = 'csv_format';" },
  { id: 'G7-29 画面：選びの表示をフラグで絞らない', file: SCREEN, find: "{REGIONAL_FORMATS && SHOW_PRO && Platform.OS !== 'web' && (\n          <View>", replace: "{SHOW_PRO && Platform.OS !== 'web' && (\n          <View>" },
  { id: 'G7-30 画面：選びの object の enabled を常に真にする', file: SCREEN, find: 'createCsvFormatChoice(REGIONAL_FORMATS, REGION_FORMAT.separators.decimal)', replace: 'createCsvFormatChoice(true, REGION_FORMAT.separators.decimal)' },
  { id: 'G7-31 画面：書き出しの format を渡さない', file: TRIP_CSV, find: '          format,\n', replace: '' },
  { id: 'G7-32 画面：選びの読み込みをフラグで絞らない', file: SCREEN, find: 'if (REGIONAL_FORMATS) void csvChoice.load()', replace: 'void csvChoice.load()' },
  { id: 'G7-33 CSV に表示用の数の書式を使う（toLocaleString）', file: CORE, find: 'const text = String(value);', replace: "const text = value.toLocaleString('en-US');" },
  { id: 'G7-34 CSV の書き出し層に Date を持ち込む', file: SERVICE, find: "return { status: 'shared' };", replace: "return { status: 'shared', at: new Date() } as CsvShareResult;" },
  { id: 'G7-35 辞書 ja：セミコロンの文が設計書と違う', file: JA, find: "'dataManagement.csvFormat.semicolon': 'セミコロン区切り（小数点「,」）',", replace: "'dataManagement.csvFormat.semicolon': 'セミコロン区切り',"},
  { id: 'G7-36 辞書 en：2つの選択が同じ文', file: EN, find: "'dataManagement.csvFormat.semicolon': 'Semicolon-separated (decimal comma “,”)',", replace: "'dataManagement.csvFormat.semicolon': 'Comma-separated (decimal point “.”)'," },
  { id: 'G7-37 公開フラグの式を常に真にする', file: REGION, find: 'export const REGIONAL_FORMATS = SHOW_REGIONAL_FORMATS || DEV_MULTILINGUAL_PREVIEW;', replace: 'export const REGIONAL_FORMATS = true;' },
  // 単位 R2（検品の小さい指摘）：S07・S08・書き出しの時に読みの終わりを待つ（小5）・REGION_FORMAT を凍らせる
  { id: 'G7-38（検品 S07）選んでも画面の状態を変えない', file: SCREEN, find: '    setCsvFormat(csvChoice.current());\n  }', replace: '  }' },
  { id: 'G7-39 選んでも選びを記録（保存）しない', file: SCREEN, find: '    csvChoice.choose(format);\n', replace: '' },
  { id: 'G7-40（検品 S08）カンマ区切りの行の ✓ を semicolon の時に付ける', file: SCREEN, find: "value={csvFormat === 'comma' ? '✓' : undefined}", replace: "value={csvFormat === 'semicolon' ? '✓' : undefined}" },
  { id: 'G7-41（検品 S08）セミコロン区切りの行の ✓ を comma の時に付ける', file: SCREEN, find: "value={csvFormat === 'semicolon' ? '✓' : undefined}", replace: "value={csvFormat === 'comma' ? '✓' : undefined}" },
  { id: 'G7-42 セミコロン区切りの行を押すと comma を選ぶ', file: SCREEN, find: "onPress={() => chooseCsvFormat('semicolon')}", replace: "onPress={() => chooseCsvFormat('comma')}" },
  { id: 'G7-43（小5）書き出しの時に読み込みの終わりを待たない', file: PREF, find: 'if (enabled === true && pending) await pending;', replace: '' },
  { id: 'G7-44（小5）画面が書き出しの形式を、待たずに今の値で決める', file: SCREEN, find: 'REGIONAL_FORMATS ? await csvChoice.formatForExport() : csvChoice.current()', replace: 'csvChoice.current()' },
  { id: 'G7-45（小5）読み込みを記録しない（待つ物が無い）', file: PREF, find: '      pending = loadCsvFormat(true).then((value) => {\n        if (!chosen) saved = value;\n      });\n      return pending;', replace: '      return loadCsvFormat(true).then((value) => {\n        if (!chosen) saved = value;\n      });' },
  { id: 'G7-46（小5）遅れて届いた保存済みの値が、利用者の選びを上書きする', file: PREF, find: 'if (!chosen) saved = value;', replace: 'saved = value;' },
  { id: 'G7-47 フラグが偽でも選びの読み込みで kv を読む', file: PREF, find: '      if (enabled !== true) return Promise.resolve();\n', replace: '' },
  { id: 'G7-48 フラグが偽でも選ぶと kv に書く', file: PREF, find: '      if (enabled !== true) return;\n      chosen = true;', replace: '      chosen = true;' },
  { id: 'G7-49 選びの current が端末の小数点を無視する', file: PREF, find: 'resolveCsvFormat({ enabled, saved, decimalSeparator });', replace: "resolveCsvFormat({ enabled, saved, decimalSeparator: '.' });" },
  { id: 'G7-50（凍らせる）REGION_FORMAT の入れ子の separators を凍らせない', file: REGION, find: '  Object.freeze(format.separators);\n', replace: '' },
  { id: 'G7-51（凍らせる）REGION_FORMAT を凍らせない', file: REGION, find: '  return Object.freeze(format);', replace: '  return format;' },
];

runMutations({ root: ROOT, tests: TESTS, mutants: MUTANTS });
