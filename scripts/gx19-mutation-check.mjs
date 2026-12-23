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
const CORE = 'src/lib/live-text-core.ts';
const NOTE = 'src/utils/price-unit-note.ts';

const TESTS = ['src/utils/price-reading-spec.test.mjs', 'src/utils/extract-prices-gate.test.mjs'];

/** @type {{ id: string, file: string, find: string, replace: string }[]} */
const MUTANTS = [
  { id: 'GX19-01 追加通貨を USD 型の解析へ落とす', file: EXTRACT, find: 'if (!OWN_PARSER_CURRENCIES.has(currency)) return readSpecPrices(text, currency, options);', replace: '' },
  { id: 'GX19-02 メモの値札だけの行を外さない', file: EXTRACT, find: 'if (currency !== undefined && isSpecPriceOnlyLine(line, currency)) continue;', replace: '' },
  { id: 'GX19-03 確かな下限を見ない', file: SPEC, find: 'const unsure = uncertain || value < spec.confidentMin;', replace: 'const unsure = uncertain;' },
  { id: 'GX19-04 下限を見ない', file: SPEC, find: 'if (!(value > 0) || value < spec.min) return;', replace: 'if (!(value > 0)) return;' },
  { id: 'GX19-05 印の無い小数の上限を見ない', file: SPEC, find: 'const UNMARKED_DECIMAL_MAX = 9999.99;', replace: 'const UNMARKED_DECIMAL_MAX = 999_999.99;' },
  { id: 'GX19-06 区切りの無い長い整数部を読む', file: SPEC, find: 'if (reading.plain && whole.length > PLAIN_DIGITS_MAX) return;', replace: '' },
  { id: 'GX19-07 整数の形で小数部が 00 でなくても読む', file: SPEC, find: String.raw`(?:([.,])00)?$/.exec(token);`, replace: String.raw`(?:([.,])\d\d)?$/.exec(token);` },
  { id: 'GX19-08 区切りの混ざりを確かにする', file: SPEC, find: "return whole(body.replace(/\\D/g, ''), true, marks.size > 1);", replace: "return whole(body.replace(/\\D/g, ''), true, false);" },
  { id: 'GX19-09 0 で始まる数を読む', file: SPEC, find: 'if (/^0/.test(token)) return null;', replace: '' },
  { id: 'GX19-10 倍の語の後ろの英字を見ない（2tr5 を 2 百万と読む）', file: SPEC, find: 'if (attached && !dAfter && suffixAt(m, line, next) === null) continue;', replace: '' },
  { id: 'GX19-11 整数の形で接した英字を見ない', file: SPEC, find: 'if (attachedLetter) return;\n', replace: '' },
  { id: 'GX19-14 印の無い整数の行の除外を外す', file: SPEC, find: 'const unmarkedIntegerAllowed = !SKIP_UNMARKED_INTEGER_LINE.some((re) => re.test(line));', replace: 'const unmarkedIntegerAllowed = true;' },
  { id: 'GX19-15 日付・電話・時刻の範囲を見ない', file: SPEC, find: 'if (spans.some(([from, to]) => start < to && end > from)) continue;', replace: '' },
  { id: 'GX19-16 数の前の他の通貨の印を見ない', file: SPEC, find: String.raw`if (!hasSuffix || suffixText === '$' || suffixText === YUAN || suffixText === 'pesos') continue;`, replace: String.raw`` },
  { id: 'GX19-17 数の後ろの他の通貨の印を見ない', file: SPEC, find: String.raw`if (!ownSide && !hasSuffix && foreignMarkerAfter(m, line.slice(pos))) continue;`, replace: String.raw`` },
  { id: 'GX19-18 印の前の英字の境界を見ない', file: SPEC, find: 'if (needsBoundary && !times && isLetter(left[found.index - 1])) continue;', replace: '' },
  { id: 'GX19-19 後ろの印の後の英字の境界を見ない', file: SPEC, find: 'if (needsBoundary && isLetter(rest[found[0].length])) continue;', replace: '' },
  { id: 'GX19-20 次の数の前の印を前の数の後ろの印にする', file: SPEC, find: "const beforeNumber = suffix.alsoPrefix && ", replace: "const beforeNumber = false && " },
  { id: 'GX19-21 前の数が使った印を次の数にも使う', file: SPEC, find: 'if (at >= 0 && at >= consumed && at !== blockedPrefixAt)', replace: 'if (at >= 0 && at !== blockedPrefixAt)' },
  { id: 'GX19-22 両側に空白の印を次の数に使わせる', file: SPEC, find: 'blockedPrefixAt = pos + gapBefore;', replace: '' },
  { id: 'GX19-23 空白でつないだ値を確かにする', file: SPEC, find: String.raw`const uncertainBase = mark.ambiguous || cluster.parts.length > 1 ||`, replace: String.raw`const uncertainBase = mark.ambiguous ||` },
  { id: 'GX19-24 末尾だけの読みを出さない', file: SPEC, find: 'if (tail) readOne(tail.token, tail.start);', replace: '' },
  { id: 'GX19-25 区切りを持たない通貨で、印の付いた並びの部分を読む', file: SPEC, find: 'if (prefixStart(m, left) >= 0 || suffixAt(m, line, last.end + afterGap) !== null) {', replace: 'if (false) {' },
  { id: 'GX19-26 数の途中で切れた形を読む', file: SPEC, find: 'if (broken) return;', replace: '' },
  { id: 'GX19-27 `$2K` を 2 と読む', file: SPEC, find: "if (SCALE_WORD.test(line.slice(pos)) || (multiplier === 0 && SCALE_LETTER_TOUCHING.test(line.slice(pos)))) {", replace: "if (SCALE_WORD.test(line.slice(pos))) {" },
  { id: 'GX19-28 量を金額にする', file: SPEC, find: String.raw`if ((quantity || `, replace: String.raw`if ((false && ` },
  { id: 'GX19-29 印の無い小数の後ろの % ・容量を見ない', file: SPEC, find: 'if (attachedLetter || NOT_PRICE_AFTER_DECIMAL.test(rest.slice(0, 12))) return;', replace: 'if (attachedLetter) return;' },
  { id: 'GX19-30 VND の d を区切りの無い数にも認める', file: SPEC, find: String.raw`dLike = multiplier > 0 || /[.,'’]\d{3}/.test(token) || cluster.parts.length > 1;`, replace: 'dLike = true;' },
  { id: 'GX19-31 NFC にしない', file: SPEC, find: "const lines = text.normalize('NFC').split(", replace: 'const lines = text.split(' },
  { id: 'GX19-32 ピリオド＋3 桁（`$3.999`）を確かにする', file: SPEC, find: 'return make([decimalAmount(small, true)], true, true);\n  }\n  const garbled', replace: 'return make([decimalAmount(small, false)], true, true);\n  }\n  const garbled' },
  { id: 'GX19-33 門に追加通貨を足し忘れる', file: EXTRACT, find: "'MXN', 'IDR', 'VND',\n];", replace: "'MXN', 'IDR',\n];" },
  { id: 'GX19-34 百万の語に続く数を読む', file: SPEC, find: "if (multiplier === 1_000_000 && DIGIT_AFTER_GAP.test(", replace: "if (false && DIGIT_AFTER_GAP.test(" },
  { id: 'GX19-35 R04 数の前の _ と # を見ない', file: SPEC, find: String.raw`if (!ownPrefix && (line[start - 1] === '_' || line[start - 1] === '#')) continue;`, replace: String.raw`` },
  { id: 'GX19-36 R06 0.250 を桁区切りと読む', file: SPEC, find: String.raw`if (head === '0') return make([decimalAmount(small, true)], true, true);`, replace: String.raw`` },
  { id: 'GX19-37 R08 前の数の後ろの記号の例外を外す', file: SPEC, find: String.raw`return !(spaced && isDigit(left[left.length - sign.length - 1]));`, replace: String.raw`return true;` },
  { id: 'GX19-38 R09 次の数の前の印の例外を外す', file: SPEC, find: "return !(gap > 0 && SIGN_DIGIT.test(right.slice(length)));", replace: "return true;" },
  { id: 'GX19-39 R10 RM・Rs を他の通貨の印から外す', file: SPEC, find: String.raw`|RM|Rs|kr|NT`, replace: String.raw`|kr|NT` },
  { id: 'GX19-40 R11 印の無い整数の直後の単位を見ない', file: SPEC, find: String.raw` || UNIT_AFTER.test(rest) || PERCENT_AFTER.test(rest)) return;`, replace: String.raw` || PERCENT_AFTER.test(rest)) return;` },
  { id: 'GX19-41 R12 確かに読めた所があっても確かでないまま', file: SPEC, find: String.raw`else if (!item.uncertain) prev.uncertain = false;`, replace: String.raw`` },
  { id: 'GX19-42 R16 空白の区切りの小数の並びを切らない', file: SPEC, find: String.raw`if (next.token.length !== 3) break;`, replace: String.raw`` },
  { id: 'GX19-43 R20 印の無い倍の語を、読まない行でも読む', file: SPEC, find: String.raw`if (!mark.marked && !unmarkedIntegerAllowed) return;`, replace: String.raw`` },
  { id: 'GX19-44 R22 アンダースコアの後ろを読む', file: SPEC, find: String.raw`|| line[pos] === '_';`, replace: String.raw`;` },
  { id: 'GX19-45 R26 飾りを読み飛ばさない', file: SPEC, find: String.raw`if (decoration) pos += decoration[0].length;`, replace: String.raw`` },
  { id: 'GX19-46 R28 VND の d の後ろの英字を見ない', file: SPEC, find: String.raw`/^d/i.test(line.slice(pos)) && !isLetter(line[pos + 1]) && !isDigit(line[pos + 1])) {`, replace: String.raw`/^d/i.test(line.slice(pos))) {` },
  { id: 'GX19-47 A1 印の無い数も確かにする', file: SPEC, find: String.raw`if (!prefix && !suffix && !labelled) return false;`, replace: String.raw`` },
  { id: 'GX19-48 A2 他の通貨の混ざりを見ない', file: SPEC, find: String.raw`if (side === null && (e.otherCurrency || e.foreignNear) && !explicit) return false;`, replace: String.raw`` },
  { id: 'GX19-49 A3 左が閉じている事を見ない', file: SPEC, find: "if (!prefix && side !== 'before' && LEFT_OPEN.test(e.left.replace(LABEL_BREAK, '$1 ').replace(ABBREVIATION, '$1 ').replace(HEADING_END, '$1 '))) return false;", replace: String.raw`` },
  { id: 'GX19-50 A3b 見出しのコロンを区切りと数える', file: SPEC, find: String.raw`e.left.replace(LABEL_BREAK, '$1 ')`, replace: String.raw`e.left` },
  { id: 'GX19-73 A3c 空白つきの横線を数の区切りと数える', file: SPEC, find: "|${HS}+[-\\\\u2013\\\\u2014]${HS}|", replace: '|' },
  { id: 'GX19-74 A3d 点の並びを数の区切りと数える', file: SPEC, find: "|${HS}*(?:[.\\\\u00b7]{3,}|\\\\u2026+))", replace: ')' },
  { id: 'GX19-76 A4 範囲を区切りの続きとみなす', file: SPEC, find: "(!range && SEPARATED_TAIL.test(after))", replace: "SEPARATED_TAIL.test(after)" },
  { id: 'GX19-77 A4 横線の後ろの数の形を見ない', file: SPEC, find: "RANGE_TO_GROUPED.test(after);", replace: "/^[-~]\\d/.test(after);" },
  { id: 'GX19-51 A4a 空白＋数字を見ない', file: SPEC, find: String.raw`if (spec.form === 'integer' ? nextGroup.test(after)`, replace: String.raw`if (false ? nextGroup.test(after)` },
  { id: 'GX19-52 A4a2 区切りの無い整数の後ろの数字を 3 桁の時だけ見る', file: SPEC, find: "const nextGroup = /^\\d+$/.test(digits) ? ", replace: "const nextGroup = false ? " },
  { id: 'GX19-53 A4b 上付きの数字を見ない', file: SPEC, find: String.raw`SUPERSCRIPT_AFTER.test(after) || `, replace: String.raw`` },
  { id: 'GX19-54 A4c 区切りの後ろを見ない', file: SPEC, find: String.raw` || (!range && SEPARATED_TAIL.test(after))) return false;`, replace: String.raw`) return false;` },
  { id: 'GX19-55 A4d 知らない単位の英字を見ない', file: SPEC, find: String.raw`if (isLetter(after[0])) return false;`, replace: String.raw`` },
  { id: 'GX19-56 A4e 末尾の区切りを見ない', file: SPEC, find: String.raw`if (!twoDecimals && /^[.,]\s*$/.test(after)) return false;`, replace: String.raw`` },
  { id: 'GX19-57 A4f 接した l を単位と読む', file: SPEC, find: "if (/^[lg](?![a-z])/.test(rest)) return false;", replace: String.raw`` },
  { id: 'GX19-58 A4g 割れた 3 桁の区切りを見ない', file: SPEC, find: "if (!suffix && /,\\d{2}$/.test(digits) && ", replace: "if (false && " },
  { id: 'GX19-59 A4h 値にしていない倍の語を見ない', file: SPEC, find: "if (e.m.wordThenEnd?.test(rest)) return false;", replace: String.raw`` },
  { id: 'GX19-60 A4i 次の数の読み崩れを見ない', file: SPEC, find: "if (e.m.misreadNext.test(rest)) return false;", replace: String.raw`` },
  { id: 'GX19-61 A5a 両側が数字の `$`（前の印）', file: SPEC, find: String.raw`if (prefix.endsWith('$') && isDigit(e.beforePrefix[e.beforePrefix.length - 1])) return false;`, replace: String.raw`` },
  { id: 'GX19-63 A5c CAD の `4 $99`', file: SPEC, find: "&& DIGIT_SPACE_END.test(e.beforePrefix)) return false;", replace: "&& false) return false;" },
  { id: 'GX19-64 W1 倍の語を見ない', file: SPEC, find: String.raw`if (SCALE_WORD.test(line.slice(pos)) || (`, replace: String.raw`if (false || (` },
  { id: 'GX19-65 W2 空白を挟む 1 文字の倍を見ない', file: SPEC, find: String.raw`const scaleLetter = SCALE_LETTER_SPACED.test(line.slice(pos));`, replace: String.raw`const scaleLetter = false;` },
  { id: 'GX19-66 W3 元の後ろの漢字を見ない', file: SPEC, find: String.raw`if (found[0] === YUAN && YUAN_FOLLOWED_BY_WORD.test(rest.slice(1))) continue;`, replace: String.raw`` },
  { id: 'GX19-67 M1 VND の住所を見ない', file: SPEC, find: String.raw`const address = spec === PRICE_READING_SPECS.VND && `, replace: String.raw`const address = false && ` },
  { id: 'GX19-68 M2 日付の区切りの一致を見ない', file: SPEC, find: String.raw`\d{1,4}([./-])\d{1,2}\1\d{1,4}`, replace: String.raw`\d{1,4}[./-]\d{1,2}[./-]\d{1,4}` },
  { id: 'GX19-69 M3 3x$ を読まない', file: SPEC, find: String.raw`if (needsBoundary && !times && isLetter(`, replace: String.raw`if (needsBoundary && isLetter(` },
  { id: 'GX19-70 B1 品名の印を消さない', file: SPEC, find: "return base.replace(m.marksBefore, '$1').replace(m.marksAfter, '$1');", replace: "return text;" },
  { id: 'GX19-71 P1 空白入りの印を値札だけの行の選択肢に入れる', file: SPEC, find: String.raw`.filter((t) => !t.includes(' '))`, replace: String.raw`` },
  { id: 'GX19-72 T1 翻訳タブで行の全文の確認をしない', file: CORE, find: String.raw`if (inWholeLine !== null && !inWholeLine.some((value) => sameAmount(value, amount))) continue;`, replace: String.raw`` },
  { id: 'GX19-78 2-C 決められない向きを対象外にする', file: SPEC, find: "!first && last ? 'after' : 'none', amounts };", replace: "!first && last ? 'after' : null, amounts };" },
  { id: 'GX19-79 2-C 外貨のラベルも自分の物にする', file: SPEC, find: 'near[direction]?.own === true && !bareBeforeNumber;', replace: 'near[direction] !== undefined && !bareBeforeNumber;' },
  { id: 'GX19-80 2-C 自分のラベルが無い額を確かにする', file: SPEC, find: "if (side === 'none' && !symbol) return false;", replace: '' },
  { id: 'GX19-81 2-C 形容詞を料理の名でもラベルにする', file: SPEC, find: "if (label.kind === 'adjective' && labels.length < 2\n", replace: "if (false\n" },
  { id: 'GX19-82 2-C 後ろに語が続く国名をラベルにする', file: SPEC, find: 'if (WORD_AT_START.test(next) && ', replace: 'if (false && ' },
  { id: 'GX19-83 2-C 量の数も額に数える', file: SPEC, find: "const money = marked || own.before?.kind === 'code'", replace: "const money = true || own.before?.kind === 'code'" },
  { id: 'GX19-84 2-C 隣の他国の名前を見ない', file: SPEC, find: '[near.before, near.after].some((l) => l !== undefined && !l.own),', replace: 'false,' },
  { id: 'GX19-85 2-C 次の数の前のラベルを印にする', file: SPEC, find: 'near[direction]?.own === true && !bareBeforeNumber;', replace: 'near[direction]?.own === true;' },
  { id: 'GX19-86 2-C 前向きの行で次の額のコードを後ろの印にする', file: SPEC, find: String.raw`&& /\d/.test(line.slice(pos + gapBefore + suffix.length))) suffix = null;`, replace: '&& false) suffix = null;' },
  { id: 'GX19-87 2-C 画面の見出しを全部の行から求めない', file: SPEC, find: 'options.unitNote === true || screenHasUnitNote(lines, currency);', replace: 'options.unitNote === true;' },
  { id: 'GX19-88 2-C 渡された見出しを見ない', file: SPEC, find: 'options.unitNote === true || screenHasUnitNote(lines, currency);', replace: 'screenHasUnitNote(lines, currency);' },
  { id: 'GX19-89 8-1 スマートで後ろの額だけを出す', file: SPEC, find: 'const skip = options.firstOnly === true && items[0]?.held === true;', replace: 'const skip = false;' },
  { id: 'GX19-90 8-1 角・半を見ない', file: SPEC, find: 'HKD_FRACTION_AFTER.test(rest)) return false;', replace: 'false) return false;' },
  { id: 'GX19-91 8-1 1 リットルあたりを見ない', file: SPEC, find: '&& e.perLitre) return false;', replace: '&& false) return false;' },
  { id: 'GX19-92 8-1 数に接する記号を何でも許す', file: SPEC, find: 'if (!suffix && !MAY_TOUCH.test(rest)) return false;', replace: '' },
  { id: 'GX19-93 8-1 後ろに $ が続く M を倍にする', file: SPEC, find: String.raw`(?![^\S\r\n]*[:\uff1a\-\u2013\u2014]?[^\S\r\n]*\$[^\S\r\n]*\d)/i;`, replace: '/i;' },
  { id: 'GX19-94 8-1 量の 500 を桁区切りにつなぐ', file: SPEC, find: 'if (QUANTITY_ATTACHED.test(line.slice(next.end))) break;', replace: '' },
  { id: 'GX19-95 8-1 印の無い % の付いた数を候補にする', file: SPEC, find: ' || PERCENT_AFTER.test(rest)) return;\n', replace: ') return;\n' },
  { id: 'GX19-96 8-1 倍の語を翻訳で落とす', file: CORE, find: 'if (inWholeLine === null && !tokenValues', replace: 'if (!tokenValues' },
  { id: 'GX19-97 2-C 自分のラベルの額を逆向きの印で捨てる', file: SPEC, find: "if (!ownSide && (!ownPrefix || prefixText === '$')", replace: "if ((!ownPrefix || prefixText === '$')" },
  { id: 'GX19-98 2-C 単位の見出しを見ない', file: NOTE, find: "if (currency !== 'IDR' && currency !== 'VND') return false;", replace: 'return false;' },
  { id: 'GX19-99 ラベルだけの数の形を見ない', file: SPEC, find: "!e.codeLabel && (!/[.,]/.test(digits) ||", replace: "!e.codeLabel && (false ||" },
  { id: 'GX19-100 ラベルだけの数の $ の読み違いを見ない', file: SPEC, find: "(e.dollarOnLine && /^[58]/.test(digits))", replace: 'false' },
];

runMutations({ root: ROOT, tests: TESTS, mutants: MUTANTS });
