/** 追加通貨の値札（GX-19・設計 §2-C の最後）：画面の全行から 1 回だけ決める単位の見出し */

/**
 * 表や画面の全体にかかる単位の見出し（IDR・VND）。当たると画面の額が全部確かでなくなるので、見出しの形だけ。
 * `5 x 1.000đ`（単価）と `ribuan pelanggan` は当てない
 */
const UNIT_HEADINGS: readonly RegExp[] = [
  /dalam\s+ribu(?:an)?(?![a-z])/i,
  /(?:prices?|amounts?)\b.{0,20}\bin\s+thousands|in\s+thousands\s+of\s+(?:rupiah|dong|vnd|idr)/i,
  /rp\.\s?000(?![.,]?\d)/i,
  // 括弧は、`x`・単位の語・値段の語がある時か、行がそれだけの時（`Kerupuk (Rp 1.000)` はただの値段）
  /(?:\(\s*(?:unit|satuan)\s*:?|\(\s*[x×]|(?:giá|gia|harga|prices?)\s*:?\s*\(\s*[x×]?)\s*(?:rp\.?\s*|idr\s*|vnd\s*|đ\s*)?(?:1[.,]000|['’]000)(?:\s?(?:đ|vnđ|vnd))?\s*\)/i,
  /^\s*\(\s*(?:rp\.?\s*|idr\s*|vnd\s*|đ\s*)?(?:1[.,]000|['’]000)(?:\s?(?:đ|vnđ|vnd))?\s*\)\s*$/i,
  /(?:^|[^A-Za-zÀ-ỹ])(?:đơn vị(?:\s+tính)?|đvt|đv|unit|satuan)\s*:?\s*(?:[x×]\s*)?(?:rp\.?\s*|idr\s*|vnd\s*)?1[.,]000(?![.,]?\d)/i,
  /(?:đơn vị(?:\s+tính)?|đvt|đv)\s*:?\s*(?:nghìn|ngàn|nghin|ngan)/i,
  /(?:^|[(:]|(?:giá|gia|harga|prices?|rp\.?|idr|vnd))\s*[x×]\s*(?:rp\.?\s*|idr\s*|vnd\s*)?1[.,]000(?![.,]?\d)/i,
  /(?:prices?\s+(?:are\s+)?in|harga\s+(?:dalam\s+)?|dalam)\s+(?:rp\.?\s*|idr\s*|vnd\s*)1[.,]000(?![.,]?\d)|prices?\s+(?:are\s+)?in\s+1[.,]000(?![.,]?\d)/i,
];

/** 画面（全部の行）に単位の見出しがある。1 行ずつ読む経路は、これを先に求めて読み取りへ渡す */
export function screenHasUnitNote(lines: readonly string[], currency: string): boolean {
  if (currency !== 'IDR' && currency !== 'VND') return false;
  return lines.some((text) => text.normalize('NFC').split(/\r\n|\r|\n/).some((line) => UNIT_HEADINGS.some((re) => re.test(line))));
}
