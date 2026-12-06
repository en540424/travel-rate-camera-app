/**
 * 数値入力の読み取りの「規則の写し」（GX-18 G2 の試験が `src/utils/decimal-input.ts` と突き合わせる物。実装とは別に、規則をそのまま書いた）。
 *
 * - `g1Parse`：G2 の**前**の規則（設計書 `design/gx18-locale-formats-design-2026-12.md` §2-3・D2・D16。`870088c` の `decimal-input.ts` の
 *   `parseNumberInput` と同じ結果。`readings`〈エラーの文に使う読める2通り〉は作らない）。端末の小数点が `null` の間（今の本番）の期待値
 * - `g2Parse`：G2 の規則（同 §2-4 の手順1〜8。設計の作成者のスクラッチ `rules2.mjs` の `g2Parse` を写した物）。端末の小数点が `null` でない時の期待値
 * - `decimalInputModel`：実装の入口。端末の小数点が `null` なら `g1Parse`・そうでなければ `g2Parse`
 *
 * **直さない**（実装の変更に合わせて書き換えると、試験が見張る意味が無くなる）。規則を変えたら、設計書と一緒に直す。
 * 値の import を持たない。
 */

const GROUP_HEAD = /^[1-9]\d{0,2}$/;
const MAX_SIG = 17;

/** 区切りがちょうど1つ（`.` か `,`）で、前が先頭の0を除いて1〜999・後がちょうど3桁（桁区切りの形） */
export function isGroupingShapeSingle(s) {
  const m = /^(\d*)([.,])(\d*)$/.exec(s.trim());
  return m != null && m[3].length === 3 && GROUP_HEAD.test(m[1].replace(/^0+/, ''));
}

/** 全角の数字・`．`・`，` を半角にした文字列（G2 の手順1。前後の空白は除く） */
export function toHalfWidthModel(text) {
  return text
    .trim()
    .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xff10 + 48))
    .replace(/．/g, '.')
    .replace(/，/g, ',');
}

/** 端末の小数点が `null` でない時に G1 の規則が読む範囲：前後の空白を除いた文字列が、数字と `.` `,` だけで、区切りが1個以下（`-` 始まりは符号の検査だけ） */
export function isG1Domain(text) {
  const t = text.trim();
  return /^-?[\d.,]*$/.test(t) && (t[0] === '-' || t.replace(/\d/g, '').length <= 1);
}

function groupingMode(options) {
  return options.groupingShape ?? (options.maxFractionDigits != null ? 'reject' : 'byDevice');
}

function finish(intPart, fracPart, options) {
  const significant = `${intPart}${fracPart}`.replace(/^0+/, '').replace(/0+$/, '');
  if (significant.length > MAX_SIG) return { ok: false, error: 'tooPrecise' };
  const maxFrac = options.maxFractionDigits;
  if (maxFrac != null && fracPart.replace(/0+$/, '').length > maxFrac) return { ok: false, error: 'tooManyDecimals', maxFractionDigits: maxFrac };
  const value = Number(`${intPart === '' ? '0' : intPart}${fracPart === '' ? '' : `.${fracPart}`}`);
  if (!Number.isFinite(value)) return { ok: false, error: 'tooPrecise' };
  if (options.kind === 'rate' && !(value > 0)) return { ok: false, error: 'nonPositive' };
  return { ok: true, value };
}

/** 区切りが `.` か `,` の1個だけ（または0個）の文字列（§2-3。D2・D16） */
function singleSeparator(s, seps, options) {
  let intPart = s;
  let fracPart = '';
  if (seps.length === 1) {
    const i = s.indexOf(seps);
    intPart = s.slice(0, i);
    fracPart = s.slice(i + 1);
    if (intPart === '' && fracPart === '') return { ok: false, error: 'invalid' };
    const groupingShape = fracPart.length === 3 && GROUP_HEAD.test(intPart.replace(/^0+/, ''));
    const device = options.decimalSeparator ?? '.';
    if (groupingShape && seps !== device) return { ok: false, error: 'ambiguous' };
    if (groupingShape && groupingMode(options) === 'reject') {
      const m = options.maxFractionDigits;
      if (m != null && fracPart.replace(/0+$/, '').length > m) return { ok: false, error: 'tooManyDecimals', maxFractionDigits: m };
      return { ok: false, error: 'ambiguous' };
    }
  }
  return finish(intPart, fracPart, options);
}

/** G2 の前の規則（端末の小数点が `null` の間・今の本番の規則） */
export function g1Parse(text, options) {
  if (typeof text !== 'string') return { ok: false, error: 'invalid' };
  const s = text.trim();
  if (s === '') return { ok: false, error: 'empty' };
  if (s[0] === '-') return { ok: false, error: /^-[\d.,]+$/.test(s) ? 'negative' : 'invalid' };
  if (!/^[\d.,]+$/.test(s)) return { ok: false, error: 'invalid' };
  const seps = s.replace(/\d/g, '');
  if (seps.length > 1) return { ok: false, error: 'invalid' };
  return singleSeparator(s, seps, options);
}

// 空白の仲間（U+0020・U+00A0・U+202F・U+2009）は同じ1つの記号、アポストロフィの仲間（U+0027・U+2019）も同じ1つの記号
const SPACES = [' ', ' ', ' ', ' '];
const APOSTROPHES = ["'", '’'];
const classOf = (c) => (SPACES.includes(c) ? 'S' : APOSTROPHES.includes(c) ? 'A' : c);
const isSeparatorChar = (c) => c === '.' || c === ',' || SPACES.includes(c) || APOSTROPHES.includes(c);
const isDigit = (c) => c >= '0' && c <= '9';

/** G2 の規則（設計書 §2-4 の手順1〜8。端末の小数点 `options.decimalSeparator` は `null` でないものとして使う。`null` なら `.` とみなす） */
export function g2Parse(text, options) {
  if (typeof text !== 'string') return { ok: false, error: 'invalid' };
  // 手順1：前後の空白を除き、全角の数字・`．`・`，` を半角にする
  const s = toHalfWidthModel(text);
  if (s === '') return { ok: false, error: 'empty' };
  // 手順2：先頭が `-`
  if (s[0] === '-') {
    const rest = [...s.slice(1)];
    return { ok: false, error: rest.length > 0 && rest.every((c) => isDigit(c) || isSeparatorChar(c)) ? 'negative' : 'invalid' };
  }
  // 手順3：使ってよい文字
  for (const c of s) if (!isDigit(c) && !isSeparatorChar(c)) return { ok: false, error: 'invalid' };
  const separators = [...s].filter((c) => !isDigit(c));
  if (separators.length === 0) return finish(s, '', options);
  // 手順4：`.` か `,` が1個だけ → §2-3 の規則（手順5〜7は当てない）
  if (separators.length === 1 && (separators[0] === '.' || separators[0] === ',')) return singleSeparator(s, separators[0], options);
  // 手順5：形を決める（区切りが2個以上、または空白・アポストロフィの1個）
  const device = options.decimalSeparator ?? '.';
  const last = separators[separators.length - 1];
  const before = separators.slice(0, -1).map(classOf);
  let decimal = null;
  let group;
  if ((last === '.' || last === ',') && before.length > 0 && before.every((x) => x === before[0]) && before[0] !== last) {
    decimal = last;
    group = before[0];
  } else if (separators.map(classOf).every((x) => x === classOf(separators[0]))) {
    group = classOf(separators[0]);
  } else {
    return { ok: false, error: 'invalid' };
  }
  let intText = s;
  let fracPart = '';
  if (decimal != null) {
    const i = s.lastIndexOf(decimal);
    intText = s.slice(0, i);
    fracPart = s.slice(i + 1);
  }
  // 手順6：組の形を確かめる（記号の照合より先）
  const groups = [];
  let cur = '';
  for (const c of intText) {
    if (isDigit(c)) cur += c;
    else {
      groups.push(cur);
      cur = '';
    }
  }
  groups.push(cur);
  if (!GROUP_HEAD.test(groups[0]) || groups.slice(1).some((x) => !/^\d{3}$/.test(x))) return { ok: false, error: 'invalid' };
  // 手順7：端末の小数点との照合
  if (decimal != null && decimal !== device) return { ok: false, error: 'separatorMismatch', decimalSeparator: device };
  if (decimal == null && (group === '.' || group === ',') && group === device) return { ok: false, error: 'separatorMismatch', decimalSeparator: device };
  // 手順8
  return finish(groups.join(''), fracPart, options);
}

/** 実装の入口（端末の小数点が `null` の間は G2 の前の規則・`null` でなければ G2） */
export function decimalInputModel(text, options) {
  return options.decimalSeparator == null ? g1Parse(text, options) : g2Parse(text, options);
}

/** 欄の名前 → `parseNumberInput` に渡す欄の指定（端末の小数点を除く） */
export const FIELD_OPTIONS = {
  rate: { kind: 'rate' },
  budget: { kind: 'amount', groupingShape: 'reject' },
  editUntouched: { kind: 'amount' },
  amt0: { kind: 'amount', maxFractionDigits: 0 },
  amt2: { kind: 'amount', maxFractionDigits: 2 },
  amt3: { kind: 'amount', maxFractionDigits: 3 },
};
