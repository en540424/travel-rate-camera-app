/**
 * 数値入力の読み取り（GX-07 の完了条件・2026-11-30 Human 正式方針「レート入力の小数点」）。
 *
 * ■ 方針（Human 決定 2026-11-30）
 *   - 端末の小数点（`decimalSeparator`）に合わせて読む。「,」の地域では `4,825` → 4.825、「.」の地域では `4.825` → 4.825
 *   - 桁区切りか小数点か分からない入力は推測で変えず、**検証エラー**（`ambiguous`）にする。`4,825` を黙って 4 にしない
 *   - 文字列の全体を検査する。不正な文字列（`12abc`・`1.234,5`・`1,5e3`・符号）を途中まで読んで保存しない
 *   - 区切り記号が無い入力（`1980`）と、「.」1つの入力（`4.825`・`0.001`）は、端末の小数点が「,」と分かっている時を除き
 *     今の `parseFloat` と同じ値（日本・米国の地域の端末で打てる入力はすべてこれ。既存の利用者の値は変わらない）
 *
 * ■ 桁区切りと読める形
 *   区切り記号がちょうど1つで、その前が `1`〜`999`（先頭が0でない1〜3桁）、後がちょうど3桁の数字（`1,980`・`4.825`・`152,500`）。
 *   この形は、区切り記号が端末の小数点と同じ時だけ小数として読む。端末の小数点が分からない（`null`）時は「.」とみなす
 *   （今の `parseFloat` と同じ。`4.825` は 4.825、`4,825` は曖昧）。それ以外の形の区切り記号1つ（`12,5`・`0,075`・`1234,567`・
 *   `,5`）は桁区切りにならないので、どちらの記号でも小数点として読む
 *
 * ■ 金額欄・予算欄では、桁区切りの形を端末の小数点に関わらず値にしない（GX-18 決め D16・全員）
 *   お金の額で 1000 倍の読み違い（0桁の通貨の `1,980`・`60,000`・`15.000` が 2・60・15 で保存される）を黙って保存しない。
 *   金額欄（`maxFractionDigits` を渡す）と予算欄（`groupingShape: 'reject'`）では、桁区切りの形は
 *   端末の小数点と同じ記号でも値にせず、`ambiguous`（小数として読むと通貨の桁を超える時は `tooManyDecimals`）にする。
 *   `readings`（読める2通りの形）を付け、直し方が分かる文にする（`numberInputErrorMessage`）。
 *   レート欄（`4,825`・`1.085` は普通にある）と、記録の編集で金額を触っていない時（保存済みの 12.345 を入れ直さずに他の欄だけ直せる）は対象外
 *
 * ■ 価格欄とレート欄の違い（`kind`）
 *   構文の規則は同じ（どちらも曖昧なら読まない）。違いは値の範囲：レート（`rate`）は 0 より大きい値だけ、
 *   価格・予算（`amount`）は 0 を許す（画面側が「0 は保存しない」を今までどおり判定する）
 *
 * ■ 貼り付けの書式（GX-18 G2・決め D4・設計書 §2-4）：**端末の小数点を読めている時だけ**（`decimalSeparator` が `null` でない時だけ）
 *   端末の小数点が `null`（今の本番＝多言語の公開フラグが偽の間は、端末の値を読まないので常に `null`）の間は、このファイルの結果は
 *   G2 の前と1文字も変わらない（全角・空白・アポストロフィ・区切り2個以上は今までどおり `invalid`）。
 *   `null` でない時は、次の貼り付けの書式を受ける（端末の桁区切りは使わない。端末の小数点 `D` だけを使う）：
 *   - 全角の数字・「．」・「，」は半角にして読む。前後の空白は無視する
 *   - 区切りが2個以上、または空白・アポストロフィ1個の形は、桁区切りと小数点の使い分けが**ただ1通りに決まる**時だけ読む
 *     （`1,234.56`・`1.234,56`・`1 234,56`・`1'234.56`・`1,234,567`・`1 234`。桁区切りは3桁ずつ・先頭の組は1〜3桁）。それ以外は `invalid`
 *   - 読み方の小数点が端末の小数点と違う（`1.234,56` を「.」の端末で）、または小数点の無い `1.234.567` の桁区切りが端末の小数点と
 *     同じ（「.」の端末で）時は `separatorMismatch`（値にしない）。読めた値は、端末の地域に依らない
 *   - 区切りが「.」か「,」の1個だけの入力は、G1 の規則（D2・D16）のまま
 *
 * 値の import を持たない（`edit-amount-core` など値の import を持たない純粋モジュールにも注入できるようにする）。
 */

export type DecimalSeparator = '.' | ',';

export type NumberInputKind = 'rate' | 'amount';

export type NumberInputError =
  /** 空欄（空白だけを含む） */
  | 'empty'
  /** 数字と区切り記号1つ以外を含む・区切り記号が2つ以上・「.」と「,」の混在・区切り記号だけ */
  | 'invalid'
  /** 桁区切りか小数点か分からない（`4,825` を「.」の地域・小数点が分からない端末で入れた等） */
  | 'ambiguous'
  /** 先頭に「-」（負の値） */
  | 'negative'
  /** 有効数字が17桁を超える（倍精度で表せない桁） */
  | 'tooPrecise'
  /** レートが 0（レートは 0 より大きい値だけ） */
  | 'nonPositive'
  /** 金額の小数の桁が、入れる通貨の桁（`maxFractionDigits`）を超える（USD の `12.345`・円の `1200.5`。2026-12-02） */
  | 'tooManyDecimals'
  /**
   * 貼り付けの書式（G2）の小数点・桁区切りの使い方が、端末の小数点と合わない（「.」の端末へ `1.234,56`・`1.234.567`）。値にしない。
   * 端末の小数点を読めている時（`decimalSeparator` が `null` でない時）だけ起きる
   */
  | 'separatorMismatch';

/**
 * 桁区切りの形（`1,980`・`15.000`）の文字列が読める2通り（エラーの文に出す。設計書 §2-3-2）。
 * - `integer`：区切りを除いた数字（先頭の0を除く。全部0なら `0`）。例 `01,980` → `1980`
 * - `decimal`：小数として読んだ形を、末尾の0を除き、端末の小数点で書いた物（小数が無くなれば整数だけ）。
 *   その欄で値になる時だけ（金額欄で小数が `maxFractionDigits` を超える時は `null`）。例 `12.340`（2桁）→ `12.34`・`1,980`（0桁）→ `null`
 */
export type GroupingReadings = { integer: string; decimal: string | null };

export type NumberInputResult =
  | { ok: true; value: number }
  | {
      ok: false;
      error: NumberInputError;
      /** `tooManyDecimals` の時だけ：許す小数の桁 */
      maxFractionDigits?: number;
      /** 桁区切りの形の時だけ（`ambiguous`・桁区切りの形の `tooManyDecimals`） */
      readings?: GroupingReadings;
      /** `separatorMismatch` の時だけ：この欄が小数点として読む記号（端末の小数点） */
      decimalSeparator?: DecimalSeparator;
    };

export type GroupingShapeMode =
  /** 桁区切りの形は、端末の小数点に関わらず値にしない（金額欄・予算欄。D16） */
  | 'reject'
  /** 桁区切りの形は、端末の小数点と同じ記号の時だけ小数として読む（レート欄・記録の編集で金額を触っていない時） */
  | 'byDevice';

// 倍精度の最短表記（`String(x)`）は最大17桁。保存済みの値を初期値にして読み戻しても止まらない上限
export const MAX_SIGNIFICANT_DIGITS = 17;

const GROUP_HEAD = /^[1-9]\d{0,2}$/;

type ParseOptions = {
  kind: NumberInputKind;
  decimalSeparator: DecimalSeparator | null;
  /**
   * 金額の小数の桁の上限（入れる通貨の桁＝`CURRENCIES[code].decimals`。2026-12-02 の実機の不整合の修正）。
   * 末尾の0は数えない（`12.340` は 2桁）。超える入力は丸めも切り捨てもせず `tooManyDecimals`（保存・換算へ流さない）。
   * 省略時は制限しない（レート・予算は今のまま）
   */
  maxFractionDigits?: number;
  /**
   * D16：桁区切りの形の扱い。省略時は `maxFractionDigits` を渡した時 `reject`・渡さない時 `byDevice`
   * （予算欄だけ `maxFractionDigits` を持たないので `reject` を明示する）
   */
  groupingShape?: GroupingShapeMode;
};

/** 数値入力の文字列を読む。前後の空白は無視する（`parseFloat` も先頭の空白を読み飛ばす） */
export function parseNumberInput(text: string, options: ParseOptions): NumberInputResult {
  return parseCore(text, options, true);
}

/** `withReadings` が偽の時は `readings` を作らない（`readings` の「勧める文字列が値になるか」の検査が、自分を呼び直さないため） */
function parseCore(text: string, options: ParseOptions, withReadings: boolean): NumberInputResult {
  if (typeof text !== 'string') return { ok: false, error: 'invalid' };
  // G2（貼り付けの書式）は、端末の小数点を読めている時だけ。`null` の間は下の `pasted` が偽で、このファイルの規則は G2 の前と同じ
  const given = options.decimalSeparator;
  const pasted = given != null;
  const trimmed = text.trim();
  const s = pasted ? toHalfWidth(trimmed) : trimmed;
  if (s === '') return { ok: false, error: 'empty' };
  if (s[0] === '-') {
    const negativeBody = pasted ? NEGATIVE_BODY_PASTED : NEGATIVE_BODY;
    return { ok: false, error: negativeBody.test(s) ? 'negative' : 'invalid' };
  }
  if (!(pasted ? PASTED_CHARS : PLAIN_CHARS).test(s)) return { ok: false, error: 'invalid' };

  const seps = s.replace(/\d/g, '');
  let intPart = s;
  let fracPart = '';
  if (pasted && isPastedFormat(seps)) {
    const read = readPastedFormat(s, given);
    if (!read.ok) return read.result;
    intPart = read.intPart;
    fracPart = read.fracPart;
  } else if (seps.length > 1) {
    return { ok: false, error: 'invalid' };
  } else if (seps.length === 1) {
    const sep = seps as DecimalSeparator;
    const i = s.indexOf(sep);
    intPart = s.slice(0, i);
    fracPart = s.slice(i + 1);
    if (intPart === '' && fracPart === '') return { ok: false, error: 'invalid' };
    // 先頭の0は除いて見る（`01,980` も桁区切りと読める形。`0,500`・`00,500` は除くと空なので小数。Fable 5.2 の監査 S1）
    const groupingShape = fracPart.length === 3 && GROUP_HEAD.test(intPart.replace(/^0+/, ''));
    if (groupingShape) {
      const device = options.decimalSeparator ?? '.';
      const readings = withReadings ? groupingReadings(intPart, fracPart, device, options) : undefined;
      if (sep !== device) return { ok: false, error: 'ambiguous', ...(readings && { readings }) };
      // D16：金額欄・予算欄では、端末の小数点と同じ記号でも値にしない
      const mode = options.groupingShape ?? (options.maxFractionDigits != null ? 'reject' : 'byDevice');
      if (mode === 'reject') {
        const m = options.maxFractionDigits;
        // 小数として読むと通貨の桁を超える物は、今までどおり `tooManyDecimals`（打つ時の守りが今と同じに動く）
        if (m != null && fracPart.replace(/0+$/, '').length > m) {
          return { ok: false, error: 'tooManyDecimals', maxFractionDigits: m, ...(readings && { readings }) };
        }
        return { ok: false, error: 'ambiguous', ...(readings && { readings }) };
      }
    }
  }

  const significant = `${intPart}${fracPart}`.replace(/^0+/, '').replace(/0+$/, '');
  if (significant.length > MAX_SIGNIFICANT_DIGITS) return { ok: false, error: 'tooPrecise' };
  const maxFrac = options.maxFractionDigits;
  if (maxFrac != null && fracPart.replace(/0+$/, '').length > maxFrac) {
    return { ok: false, error: 'tooManyDecimals', maxFractionDigits: maxFrac };
  }

  const value = Number(`${intPart === '' ? '0' : intPart}${fracPart === '' ? '' : `.${fracPart}`}`);
  if (!Number.isFinite(value)) return { ok: false, error: 'tooPrecise' };
  if (options.kind === 'rate' && !(value > 0)) return { ok: false, error: 'nonPositive' };
  return { ok: true, value };
}

/** 全角の数字 `０`〜`９`・`．`・`，` を半角にする（G2 の手順1。端末の小数点を読めている時だけ呼ぶ） */
function toHalfWidth(s: string): string {
  return s
    .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xff10 + 0x30))
    .replace(/．/g, '.')
    .replace(/，/g, ',');
}

// 空白の仲間（U+0020・U+00A0・U+202F・U+2009）は同じ1つの記号、アポストロフィの仲間（U+0027・U+2019）も同じ1つの記号として扱う
// （貼る元によって空白の種類が混ざるため。G2 の手順5）
const SPACE_CHARS = '\u0020\u00A0\u202F\u2009';
const APOSTROPHE_CHARS = "'\u2019";
const PLAIN_CHARS = /^[\d.,]+$/;
const NEGATIVE_BODY = /^-[\d.,]+$/;
const PASTED_CHARS = new RegExp(`^[\\d.,${SPACE_CHARS}${APOSTROPHE_CHARS}]+$`);
const NEGATIVE_BODY_PASTED = new RegExp(`^-[\\d.,${SPACE_CHARS}${APOSTROPHE_CHARS}]+$`);
const GROUP_REST = /^\d{3}$/;

/** 区切りの記号の種類：`.`・`,`・空白の仲間（`S`）・アポストロフィの仲間（`A`） */
type SepKind = '.' | ',' | 'S' | 'A';

function sepKindOf(c: string): SepKind {
  if (c === '.' || c === ',') return c;
  return APOSTROPHE_CHARS.includes(c) ? 'A' : 'S';
}

/** 貼り付けの書式か：区切りが2個以上、または空白・アポストロフィの1個（G2 の手順4。「.」「,」の1個だけは G1 の規則に回す） */
function isPastedFormat(seps: string): boolean {
  return seps.length >= 2 || (seps.length === 1 && seps !== '.' && seps !== ',');
}

type PastedRead =
  | { ok: true; intPart: string; fracPart: string }
  | { ok: false; result: Extract<NumberInputResult, { ok: false }> };

const PASTED_INVALID: PastedRead = { ok: false, result: { ok: false, error: 'invalid' } };

/**
 * 区切りが2個以上、または空白・アポストロフィ1個の文字列を読む（GX-18 G2・設計書 §2-4 の手順5〜7。上から順に当て、当たった所で返す）。
 * 手順8（有効数字・`maxFractionDigits`・レートの 0）は、呼んだ側の続きの検査。
 */
function readPastedFormat(s: string, device: DecimalSeparator): PastedRead {
  const kinds = [...s].filter((c) => !/\d/.test(c)).map(sepKindOf);
  const last = kinds[kinds.length - 1];
  const before = kinds.slice(0, -1);
  // 手順5：形を決める
  let decimal: '.' | ',' | null;
  let group: SepKind;
  if ((last === '.' || last === ',') && before.length > 0 && before.every((k) => k === before[0]) && before[0] !== last) {
    // 最後の区切りが小数点・それより前が全部同じ別の記号の桁区切り
    decimal = last;
    group = before[0];
  } else if (kinds.every((k) => k === kinds[0])) {
    // 全部同じ記号の桁区切り（小数点なし）
    decimal = null;
    group = kinds[0];
  } else {
    return PASTED_INVALID;
  }
  let intText = s;
  let fracPart = '';
  if (decimal != null) {
    const i = s.lastIndexOf(decimal);
    intText = s.slice(0, i);
    fracPart = s.slice(i + 1);
  }
  // 手順6：組の形を確かめる（記号の照合より先）。最初の組は先頭が0でない1〜3桁・残りは全部ちょうど3桁
  const groups = intText.split(/\D/);
  if (!GROUP_HEAD.test(groups[0]) || groups.slice(1).some((g) => !GROUP_REST.test(g))) return PASTED_INVALID;
  // 手順7：端末の小数点との照合
  if (decimal != null ? decimal !== device : (group === '.' || group === ',') && group === device) {
    return { ok: false, result: { ok: false, error: 'separatorMismatch', decimalSeparator: device } };
  }
  return { ok: true, intPart: groups.join(''), fracPart };
}

/**
 * 桁区切りの形の文字列の、読める2通り（`GroupingReadings`）。`intPart`・`fracPart` は桁区切りの形（前が1〜999・後が3桁）。
 * 規則（GX-18 G1 commit A の検品の指摘）：**エラーの文が勧める文字列は、同じ欄・同じ端末の小数点で必ず値になる**。
 * 小数の読みは、同じ欄の解析（`options`）に通して値にならない時は `null`（予算欄の `1.234`・3桁の通貨の欄の `1.234`・
 * 桁を超える読み）。整数の読みも同じ検査を通し、通らない時は `readings` 自体を付けない（文は `invalid` の側になる。起きない想定）
 */
function groupingReadings(
  intPart: string,
  fracPart: string,
  device: DecimalSeparator,
  options: ParseOptions,
): GroupingReadings | undefined {
  const head = intPart.replace(/^0+/, '');
  const integer = `${head}${fracPart}`.replace(/^0+/, '') || '0';
  if (!parseCore(integer, options, false).ok) return undefined;
  const frac = fracPart.replace(/0+$/, '');
  const candidate = `${head}${frac === '' ? '' : `${device}${frac}`}`;
  return { integer, decimal: parseCore(candidate, options, false).ok ? candidate : null };
}

/**
 * 保存済みのレートを入力欄の初期値にする（端末の小数点で書く。読み戻すと同じ値）。
 * 0 以下・不正は空欄。指数表記（`1e-7`）にならないように小数で書く
 */
export function formatNumberForInput(value: number, decimalSeparator: DecimalSeparator | null): string {
  if (!Number.isFinite(value) || !(value > 0)) return '';
  const s = expandExponent(String(value));
  return decimalSeparator === ',' ? s.replace('.', ',') : s;
}

/**
 * 記録の編集の金額欄を読む（H-GX10・Fable 5.2 の監査 S2：画面から出した純粋関数）。読めた値は `String` にして
 * `resolveEditedAmount`・`previewHomeAmount` へ渡す（`parseFloat(String(x)) === x` なので、「,」の無い入力は今までと同じ値）。
 * 読めない入力は空欄と同じ文字列（保存しない）
 */
export function parseEditAmountText(
  amount: string,
  decimalSeparator: DecimalSeparator | null,
  /** 記録の通貨の桁（欄を触った時だけ渡す。触っていない保存済みの値〈例 12.345〉で保存を止めない） */
  maxFractionDigits?: number,
): { parsed: NumberInputResult; text: string } {
  const parsed = parseNumberInput(amount, { kind: 'amount', decimalSeparator, maxFractionDigits });
  return { parsed, text: parsed.ok ? String(parsed.value) : '' };
}

/**
 * 旅行の予算欄を読む（作成・編集）。空欄は今までどおり 0。読めない入力は `ok: false`（作成・保存できない。黙って 0 や
 * 途中の値にしない）
 */
export function parseBudgetInput(
  budget: string,
  decimalSeparator: DecimalSeparator | null,
): { parsed: NumberInputResult; ok: boolean; value: number } {
  // 予算欄は通貨の桁を持たないまま、桁区切りの形を端末に関わらず値にしない（D16）
  const parsed = parseNumberInput(budget, { kind: 'amount', decimalSeparator, groupingShape: 'reject' });
  if (parsed.ok) return { parsed, ok: true, value: parsed.value };
  return { parsed, ok: parsed.error === 'empty', value: 0 };
}

/**
 * 旅行の編集の予算欄を読む（GX-18 G1 commit A の検品の指摘）。欄の文字列が、開いた時に入れた初期値の文字列
 * （保存済みの予算を `formatNumberForInput` で書いた物）と同じ間は、D16 を掛けずに今までどおり読む
 * （保存済みの 1.234 を入れ直さずに名前だけ直して保存できる。記録の編集の `parseEditAmountText` と同じ考え）。
 * 利用者が欄を触って文字列が変わったら D16（`parseBudgetInput`）を掛ける。作成の画面は初期値が空なので `parseBudgetInput` のまま
 */
export function parseEditBudgetText(
  budget: string,
  initialText: string,
  decimalSeparator: DecimalSeparator | null,
): { parsed: NumberInputResult; ok: boolean; value: number } {
  if (budget !== initialText) return parseBudgetInput(budget, decimalSeparator);
  const parsed = parseNumberInput(budget, { kind: 'amount', decimalSeparator });
  if (parsed.ok) return { parsed, ok: true, value: parsed.value };
  return { parsed, ok: parsed.error === 'empty', value: 0 };
}

/**
 * 数を表す文字列（`String(x)` の形：「.」の小数・指数表記もあり得る）を、入力欄の初期値の形にする。
 * 指数表記は展開し、端末の小数点が「,」なら「.」を「,」にする（読み戻すと同じ値。db-guardian S1：記録の編集の初期値）。
 * 小数点が分からない間は、指数表記でない文字列をそのまま返す
 */
export function localizeNumberText(text: string, decimalSeparator: DecimalSeparator | null): string {
  if (typeof text !== 'string') return text;
  const s = expandExponent(text);
  return decimalSeparator === ',' ? s.replace('.', ',') : s;
}

/** `String(x)` の指数表記（`2.97e-7`・`1e+21`）を、同じ桁の並びの小数の文字列にする（桁を丸めない） */
function expandExponent(s: string): string {
  const m = /^(\d+)(?:\.(\d+))?e([+-]\d+)$/i.exec(s);
  if (!m) return s;
  const digits = `${m[1]}${m[2] ?? ''}`;
  const point = m[1].length + Number(m[3]); // 小数点の位置（digits の先頭から）
  if (point <= 0) return `0.${'0'.repeat(-point)}${digits}`;
  if (point >= digits.length) return `${digits}${'0'.repeat(point - digits.length)}`;
  return `${digits.slice(0, point)}.${digits.slice(point)}`;
}

/**
 * アプリが入力欄へ書く数の文字列（OCR の価格・換算タブから渡す金額・レートの入力例）を、端末の小数点にそろえる（GX-18 G1 commit B）。
 * **端末の小数点が「,」の時だけ変える**（「.」・null の時は文字列をそのまま返す。指数表記の展開もしない＝多言語の公開フラグが偽の間は
 * 今の文字列と1ビットも変わらない）。端末の小数点そのものは `@/i18n/device-number-format` の `deviceDecimalSeparator`
 * （このファイルは端末の値の読み取りを持たない純粋のまま。表示言語から推測しない：Human 決定 H-GX10）
 */
export function localizeForInputField(text: string, decimalSeparator: DecimalSeparator | null): string {
  return decimalSeparator === ',' ? localizeNumberText(text, decimalSeparator) : text;
}

/**
 * 金額欄の1文字の入力で、通貨の桁を超える小数を受け付けない（12.34 の後の「5」を入れない）。
 * - 受け付けないのは「1文字だけ増えて、桁を超えた」時だけ。貼り付け（2文字以上の変化）は入れて、欄の下に理由を出す
 *   （黙って一部を捨てない）。前の文字列が既に桁を超えている時（貼り付け・読み取り・保存済みの値）は何でも受け付ける
 *   （消して直せなくならないように）
 * - 桁の判定は `parseNumberInput` と同じ（曖昧・不正な入力は今までどおり入れて、理由を出す）
 */
export function acceptAmountTextChange(
  prev: string,
  next: string,
  options: { decimalSeparator: DecimalSeparator | null; maxFractionDigits: number },
): boolean {
  if (next.length !== prev.length + 1) return true;
  const opts = { kind: 'amount' as const, ...options };
  const tooMany = (s: string) => {
    const r = parseNumberInput(s, opts);
    return !r.ok && r.error === 'tooManyDecimals';
  };
  return !tooMany(next) || tooMany(prev);
}

/**
 * 金額欄の `maxLength`（iOS で、受け付けない1文字が一瞬表示されて消える「ちらつき」を防ぐ・2026-12-02 DEV旅レートの実機）。
 * `acceptAmountTextChange` は打った後に元へ戻すので、iOS では文字が一度描かれてから消える。カーソルの位置に数字を1つ足すと
 * 受け付けない状態（小数の桁が上限に達していて、カーソルが小数の側）の時だけ、今の長さを上限にして端末側で入力を止める。
 * - それ以外（整数の側にカーソル・桁に余裕・範囲を選んでいる）は `undefined`（制限しない＝今までどおり）
 * - 貼り付けは `maxLength` でも止まる時があるが、その時は桁を超える貼り付け（保存できない入力）なので同じ結果
 * - `acceptAmountTextChange` は残す（Web・Android・カーソルの位置が分からない時の守り）
 *
 * @param selection カーソルの位置（`onSelectionChange`）。分からない時は末尾とみなす
 */
export function amountInputMaxLength(
  text: string,
  selection: { start: number; end: number } | null,
  options: { decimalSeparator: DecimalSeparator | null; maxFractionDigits: number },
): number | undefined {
  const start = selection ? Math.min(Math.max(selection.start, 0), text.length) : text.length;
  const end = selection ? Math.min(Math.max(selection.end, 0), text.length) : text.length;
  if (start !== end) return undefined;
  const next = `${text.slice(0, start)}1${text.slice(start)}`;
  return acceptAmountTextChange(text, next, options) ? undefined : text.length;
}
