/**
 * GX-18 G3b（書式の関数を通らない数字）の変異テスト。実行：`node scripts/gx18-g3b-mutation-check.mjs`（終了コード 0＝全部の変異が落ちた）。
 * 共通の走らせ方は `scripts/lib/gx18-mutation-runner.mjs`。
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { runMutations } from './lib/gx18-mutation-runner.mjs';
import { guardCli } from './lib/mutation-cli-guard.mjs';

guardCli(import.meta.url);

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FORMAT = 'src/utils/format.ts';
const REGION = 'src/i18n/region-format.ts';
const CAL = 'src/app/(tabs)/(records)/calendar/index.tsx';
const SETUP = 'src/app/rate-setup.tsx';
const HOME = 'src/app/(tabs)/index.tsx';
const MAP = 'src/app/proplus/map.tsx';

const TESTS = [
  'src/utils/format-g3b.test.mjs',
  'src/utils/format-regional.test.mjs',
  'src/i18n/region-format.test.mjs',
  'src/utils/home-format-callers.test.mjs',
  'src/constants/currencies-w03.test.mjs',
  'src/utils/rate-check-core.test.mjs',
];

const MUTANTS = [
  { id: 'G3b-01 フラグが偽でも新しい式（en-US の3桁）を使う（formatPlainAmount の分岐を外す）', file: FORMAT, find: 'if (!regionalFormatsEnabled) return n.toLocaleString();\n', replace: '' },
  { id: 'G3b-02 フラグが偽の分岐をロケール指定に変える（今の式でなくなる）', file: FORMAT, find: 'if (!regionalFormatsEnabled) return n.toLocaleString();', replace: "if (!regionalFormatsEnabled) return n.toLocaleString('en-US');" },
  { id: 'G3b-03 フラグが真の分岐に引数なしの toLocaleString() を残す', file: FORMAT, find: "return applySeparators(n.toLocaleString('en-US', { maximumFractionDigits: 3 }), displaySeparators);", replace: 'return applySeparators(n.toLocaleString(), displaySeparators);' },
  { id: 'G3b-04 フラグが真でも表示の区切りを当てない', file: FORMAT, find: "return applySeparators(n.toLocaleString('en-US', { maximumFractionDigits: 3 }), displaySeparators);", replace: "return n.toLocaleString('en-US', { maximumFractionDigits: 3 });" },
  { id: 'G3b-05 小数の桁の上限を3桁から2桁にする', file: FORMAT, find: "maximumFractionDigits: 3 }), displaySeparators);", replace: 'maximumFractionDigits: 2 }), displaySeparators);' },
  { id: 'G3b-06 有効の印の初期値を真にする（起動しなくても新しい式）', file: FORMAT, find: 'let regionalFormatsEnabled = false;', replace: 'let regionalFormatsEnabled = true;' },
  { id: 'G3b-07 setRegionalFormatsEnabled が引数を無視して常に偽', file: FORMAT, find: 'regionalFormatsEnabled = enabled === true;', replace: 'regionalFormatsEnabled = false;' },
  { id: 'G3b-08 region-format.ts が有効の印を立てない', file: REGION, find: '  setRegionalFormatsEnabled(true);\n', replace: '' },
  { id: 'G3b-09 region-format.ts がフラグが偽でも有効の印を立てる（if の外へ出す）', file: REGION, find: 'if (REGIONAL_FORMATS) {\n  setDisplaySeparators(REGION_FORMAT.separators);', replace: 'setRegionalFormatsEnabled(true);\nif (REGIONAL_FORMATS) {\n  setDisplaySeparators(REGION_FORMAT.separators);' },
  { id: 'G3b-10 formatFixed2Amount が小数点を置き換えない', file: FORMAT, find: 'return applySeparators(n.toFixed(2), displaySeparators);', replace: 'return n.toFixed(2);' },
  { id: 'G3b-11 formatDisplayNumberText が数の前後の記号・単位を落とす', file: FORMAT, find: 'return `${m[1]}${applySeparators(m[2], displaySeparators)}${m[3]}`;', replace: 'return applySeparators(m[2], displaySeparators);' },
  { id: 'G3b-12 formatDisplayNumberText が桁区切りを含む文字（1,234.5）にも当てる', file: FORMAT, find: 'const m = /^([^\\d.,]*)(\\d+(?:\\.\\d+)?)([^\\d.,]*)$/.exec(text);', replace: 'const m = /^([^\\d]*)([\\d.,]+)([^\\d]*)$/.exec(text);' },
  { id: 'G3b-13 カレンダーの外貨を元の式（引数なしの toLocaleString）へ戻す', file: CAL, find: 'joinSymbolAndAmount(c, formatPlainAmount(item.foreign_amount))', replace: 'joinSymbolAndAmount(c, item.foreign_amount.toLocaleString())' },
  { id: 'G3b-14 レートの設定の換算の例（小数の通貨）を元の toFixed へ戻す', file: SETUP, find: 'c.decimals > 0 ? formatFixed2Amount(amt) : formatPlainAmount(amt)', replace: 'c.decimals > 0 ? amt.toFixed(2) : formatPlainAmount(amt)' },
  { id: 'G3b-15 レートの設定の換算の例（0桁の通貨）を元の toLocaleString へ戻す', file: SETUP, find: 'c.decimals > 0 ? formatFixed2Amount(amt) : formatPlainAmount(amt)', replace: 'c.decimals > 0 ? formatFixed2Amount(amt) : amt.toLocaleString()' },
  { id: 'G3b-16 OCR の価格（選択中の1件）に区切りを当てない', file: HOME, find: 'joinSymbolAndAmount(c, formatDisplayNumberText(selectedPrice))', replace: 'joinSymbolAndAmount(c, selectedPrice)' },
  { id: 'G3b-17 OCR の価格（候補の一覧）に区切りを当てない', file: HOME, find: "{isSelected ? '✓ ' : ''}{joinSymbolAndAmount(c, formatDisplayNumberText(p))}", replace: "{isSelected ? '✓ ' : ''}{joinSymbolAndAmount(c, p)}" },
  { id: 'G3b-18 OCR の価格の保存・比べに使う文字列まで変換する（setSelectedPrice に包む）', file: HOME, find: 'setSelectedPrice(price);', replace: 'setSelectedPrice(formatDisplayNumberText(price));' },
  { id: 'G3b-19 Pro+ の地図の距離に区切りを当てない', file: MAP, find: 'formatDisplayNumberText(formatDistance(place.distanceM))', replace: 'formatDistance(place.distanceM)' },
  { id: 'G3b-20 画面に引数なしの toLocaleString を足す（許可の表の外）', file: CAL, find: 'joinSymbolAndAmount(c, formatPlainAmount(item.foreign_amount))', replace: 'joinSymbolAndAmount(c, formatPlainAmount(item.foreign_amount)) + (0).toFixed(1)' },
];

runMutations({ root: ROOT, tests: TESTS, mutants: MUTANTS });
