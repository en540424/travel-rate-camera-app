#!/usr/bin/env node
/**
 * GX-19 単位 1（追加通貨の値札の読み取り）の変異テスト。
 *   node scripts/gx19-mutation-check.mjs --check   当て先の照合だけ
 *   node scripts/gx19-mutation-check.mjs 3 12      番号の指定
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { runMutations } from './lib/gx18-mutation-runner.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SPEC = 'src/utils/price-reading-spec.ts';
const EXTRACT = 'src/utils/extract-prices.ts';

const TESTS = ['src/utils/price-reading-spec.test.mjs', 'src/utils/extract-prices-gate.test.mjs'];

/** @type {{ id: string, file: string, find: string, replace: string }[]} */
const MUTANTS = [
  { id: 'GX19-01 追加通貨を USD 型の解析へ落とす', file: EXTRACT, find: 'if (!OWN_PARSER_CURRENCIES.has(currency)) return readSpecPrices(text, currency);', replace: '' },
  { id: 'GX19-02 メモの値札だけの行を外さない', file: EXTRACT, find: 'if (currency !== undefined && isSpecPriceOnlyLine(line, currency)) continue;', replace: '' },
  { id: 'GX19-03 確かな下限を見ない', file: SPEC, find: 'uncertain: uncertain || value < spec.confidentMin', replace: 'uncertain' },
  { id: 'GX19-04 下限を見ない', file: SPEC, find: 'if (!(value > 0) || value < spec.min) return;', replace: 'if (!(value > 0)) return;' },
  { id: 'GX19-05 印の無い小数の上限を見ない', file: SPEC, find: 'const UNMARKED_DECIMAL_MAX = 9999.99;', replace: 'const UNMARKED_DECIMAL_MAX = 999_999.99;' },
  { id: 'GX19-06 区切りの無い長い整数部を読む', file: SPEC, find: 'if (reading.plain && whole.length > PLAIN_DIGITS_MAX) return;', replace: '' },
  { id: 'GX19-07 整数の形で小数部が 00 でなくても読む', file: SPEC, find: String.raw`(?:([.,])00)?$/.exec(token);`, replace: String.raw`(?:([.,])\d\d)?$/.exec(token);` },
  { id: 'GX19-08 区切りの混ざりを確かにする', file: SPEC, find: "return whole(body.replace(/\\D/g, ''), true, marks.size > 1);", replace: "return whole(body.replace(/\\D/g, ''), true, false);" },
  { id: 'GX19-09 0 で始まる数を読む', file: SPEC, find: 'if (/^0/.test(token)) return null;', replace: '' },
  { id: 'GX19-10 倍の語の後ろの英字を見ない（2tr5 を 2 百万と読む）', file: SPEC, find: 'if (attached && !dAfter && suffixAt(m, line, next) === null) continue;', replace: '' },
  { id: 'GX19-11 整数の形で接した英字を見ない', file: SPEC, find: 'if (attachedLetter) return;\n', replace: '' },
  { id: 'GX19-12 印の無い倍の語を確かにする', file: SPEC, find: 'uncertain || !mark.marked || dLike, index);', replace: 'uncertain || dLike, index);' },
  { id: 'GX19-13 印の無い整数を確かにする', file: SPEC, find: 'uncertain || reading.uncertain || !mark.marked, index);', replace: 'uncertain || reading.uncertain, index);' },
  { id: 'GX19-14 印の無い整数の行の除外を外す', file: SPEC, find: 'const unmarkedIntegerAllowed = !SKIP_UNMARKED_INTEGER_LINE.some((re) => re.test(line));', replace: 'const unmarkedIntegerAllowed = true;' },
  { id: 'GX19-15 日付・電話・時刻の範囲を見ない', file: SPEC, find: 'if (spans.some(([from, to]) => start < to && end > from)) continue;', replace: '' },
  { id: 'GX19-16 数の前の他の通貨の印を見ない', file: SPEC, find: 'if (!ownPrefix && foreignMarkerBefore(m, line, start)) continue;', replace: '' },
  { id: 'GX19-17 数の後ろの他の通貨の印を見ない', file: SPEC, find: 'if (!hasSuffix && foreignMarkerAfter(m, line, end)) continue;', replace: '' },
  { id: 'GX19-18 印の前の英字の境界を見ない', file: SPEC, find: 'if (needsBoundary && isLetter(left[found.index - 1])) continue;', replace: '' },
  { id: 'GX19-19 後ろの印の後の英字の境界を見ない', file: SPEC, find: 'if (needsBoundary && isLetter(rest[found[0].length])) continue;', replace: '' },
  { id: 'GX19-20 次の数の前の印を前の数の後ろの印にする', file: SPEC, find: 'const beforeNumber = suffix.alsoPrefix && isDigit(line[suffixEnd + gapAfter]);', replace: 'const beforeNumber = false;' },
  { id: 'GX19-21 前の数が使った印を次の数にも使う', file: SPEC, find: 'if (at >= 0 && at >= consumed && at !== blockedPrefixAt)', replace: 'if (at >= 0 && at !== blockedPrefixAt)' },
  { id: 'GX19-22 両側に空白の印を次の数に使わせる', file: SPEC, find: 'blockedPrefixAt = pos + gapBefore;', replace: '' },
  { id: 'GX19-23 空白でつないだ値を確かにする', file: SPEC, find: 'const uncertainBase = mark.ambiguous || cluster.parts.length > 1;', replace: 'const uncertainBase = mark.ambiguous;' },
  { id: 'GX19-24 末尾だけの読みを出さない', file: SPEC, find: 'if (tail) readOne(tail.token, tail.start);', replace: '' },
  { id: 'GX19-25 区切りを持たない通貨で、印の付いた並びの部分を読む', file: SPEC, find: 'if (prefixStart(m, left) >= 0 || suffixAt(m, line, last.end + afterGap) !== null) {', replace: 'if (false) {' },
  { id: 'GX19-26 数の途中で切れた形を読む', file: SPEC, find: 'if (broken) return;', replace: '' },
  { id: 'GX19-27 `$2K` を 2 と読む', file: SPEC, find: 'if (attachedLetter && /^[kmb](?![a-z])/i.test(rest)) return;', replace: '' },
  { id: 'GX19-28 量を金額にする', file: SPEC, find: 'if (!/[.,]\\d{2}$/.test(digits) && QUANTITY_AFTER.test(rest)) return;', replace: '' },
  { id: 'GX19-29 印の無い小数の後ろの % ・容量を見ない', file: SPEC, find: 'if (attachedLetter || NOT_PRICE_AFTER_DECIMAL.test(rest.slice(0, 12))) return;', replace: 'if (attachedLetter) return;' },
  { id: 'GX19-30 VND の d を区切りの無い数にも認める', file: SPEC, find: String.raw`dLike = multiplier > 0 || /[.,'’]\d{3}/.test(token) || cluster.parts.length > 1;`, replace: 'dLike = true;' },
  { id: 'GX19-31 NFC にしない', file: SPEC, find: "text.normalize('NFC').split(", replace: 'text.split(' },
  { id: 'GX19-32 ピリオド＋3 桁（`$3.999`）を確かにする', file: SPEC, find: 'return make([decimalAmount(small, true)], true, true);\n  }\n  const garbled', replace: 'return make([decimalAmount(small, false)], true, true);\n  }\n  const garbled' },
  { id: 'GX19-33 門に追加通貨を足し忘れる', file: EXTRACT, find: "'MXN', 'IDR', 'VND',\n];", replace: "'MXN', 'IDR',\n];" },
  { id: 'GX19-34 百万の語に続く数を読む', file: SPEC, find: 'if (multiplier === 1_000_000 && new RegExp(', replace: 'if (false && new RegExp(' },
];

runMutations({ root: ROOT, tests: TESTS, mutants: MUTANTS });
