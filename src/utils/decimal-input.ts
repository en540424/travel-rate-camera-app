/**
 * 数値入力の小数点の正規化（GX-07 の完了条件・2026-11-30）。
 *
 * iPhone の `decimal-pad` は端末の地域の小数点を出す（ドイツ・フランス等の地域では「,」）。今の `parseFloat('12,5')` は
 * 12 を返すので、12.5 のつもりの額が 12 で保存される。ここでは**数字と「,」1つだけの入力**（`12,5`・`,5`・`0,075`）の
 * 「,」を小数点として読む。次の入力は `parseFloat` にそのまま渡すので、今と同じ値になる：
 *   - 「,」が無い入力（`decimal-pad` の「.」・`number-pad` の数字だけ）。日本・米国の地域の端末で打てる入力はすべてこれ
 *   - 「,」が2つ以上・「.」や指数・符号・空白と混在する入力（貼り付けた `1.234,5`・`1,5e3` 等）
 *   - **3桁区切りかもしれない入力**：整数部に 0 以外の数字があり「,」の後がちょうど3桁（`1,980`・`12,500`）。今の値（1・12）の
 *     まま。貼り付けた3桁区切りの値を新しい値に変えない（Fable 5.2 の監査 S-5）。端末の小数点で決める方式は
 *     `expo-localization`（GX-02・Build が要る）の後に検討する
 *
 * 値の import を持たない（`edit-amount-core` など値の import を持たない純粋モジュールにも注入できるようにする）。
 */

// 前後の空白は許す（`parseFloat` も先頭の空白を読み飛ばす。db-guardian の任意の改善）
const COMMA_DECIMAL = /^\s*(\d*),(\d+)\s*$/;

/** 数字と「,」1つだけで、3桁区切りと読める形でなければ、その「,」を「.」にした文字列。それ以外はそのまま */
export function normalizeDecimalText(text: string): string {
  if (typeof text !== 'string') return text;
  const m = COMMA_DECIMAL.exec(text);
  if (!m) return text;
  const [, intPart, fracPart] = m;
  if (fracPart.length === 3 && /[1-9]/.test(intPart)) return text; // 3桁区切りかもしれない
  return `${intPart}.${fracPart}`;
}

/** 数値入力の文字列を数として読む（`parseFloat` と同じ。「,」の小数点だけ先に正規化する）。読めなければ NaN */
export function parseDecimalInput(text: string): number {
  return parseFloat(normalizeDecimalText(text));
}
