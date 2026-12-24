/** 追加通貨の値札（GX-19・設計 §2-C の最後）：画面の全行から 1 回だけ決める単位の見出し */

/**
 * 千の単位の断り書き。`screen` の行は見出しの形で、画面のどこに在っても全部の額にかかる（IDR・VND）。
 * ほかは同じ行の額だけ（`5 x 1.000đ` の単価・`ribuan pelanggan` を画面全体にかけない）。
 * `nghìn đồng` は額の言葉でもあるので、行の頭・`(`・`:`・`ĐVT` の後ろだけ
 */
const NOTES: readonly { re: RegExp; screen?: boolean }[] = [
  { re: /dalam\s+ribu(?:an)?(?![a-z])/i, screen: true },
  { re: /(?:prices?|amounts?)\b.{0,20}\bin\s+thousands?(?![a-z])|in\s+thousands?\s+(?:of\s+)?(?:rupiah|dong|vnd|idr)/i, screen: true },
  { re: /rp\.\s?000(?![.,]?\d)/i, screen: true },
  // 括弧は、`x`・単位の語・値段の語がある時か、行がそれだけの時（`Kerupuk (Rp 1.000)` はただの値段）
  { re: /(?:\(\s*(?:unit|satuan)\s*:?|\(\s*[x×]|(?:giá|gia|harga|prices?)\s*:?\s*\(\s*[x×]?)\s*(?:rp\.?\s*|idr\s*|vnd\s*|đ\s*)?(?:1[.,]?000|['’‘]000s?)(?:\s?(?:đ|vnđ|vnd))?\s*\)/i, screen: true },
  { re: /^\s*\(\s*(?:rp\.?\s*|idr\s*|vnd\s*|đ\s*)?(?:1[.,]000|['’]000)(?:\s?(?:đ|vnđ|vnd))?\s*\)\s*$/i, screen: true },
  { re: /(?:^|[^A-Za-zÀ-ỹ])(?:đơn vị(?:\s+tính)?|đvt|đv|unit|satuan)\s*:?\s*(?:(?:[x×]\s*)?(?:rp\.?\s*|idr\s*|vnd\s*)?(?:1[.,]000(?![.,]?\d)|1000(?=\s*(?:đ|vnđ|vnd)?\s*\)?\s*$))|['’‘]000)/i, screen: true },
  { re: /(?:(?:đơn vị(?:\s+tính)?|đvt|đv)\s*:?|(?:giá|gia)\s*\()\s*(?:nghìn|ngàn|nghin|ngan)/i, screen: true },
  { re: /(?:^|[(:]|(?:giá|gia|harga|prices?|rp\.?|idr|vnd))\s*[x×]\s*(?:rp\.?\s*|idr\s*|vnd\s*)?1[.,]000(?![.,]?\d)/i, screen: true },
  { re: /(?:prices?\s+(?:are\s+)?in|harga\s+(?:dalam\s+)?|dalam)\s+(?:rp\.?\s*|idr\s*|vnd\s*)1[.,]000(?![.,]?\d)|prices?\s+(?:are\s+)?in\s+1[.,]000(?![.,]?\d)/i, screen: true },
  { re: /ribuan|(?:^|[^\d])['’‘]000s?(?!\d)|\(\s*['’‘]?000s?\s*\)|\(\s*[x×]\s?1[.,]?000(?![.,]?\d)|[x×]\s?1[.,]?000(?![.,]?\d|\s?(?:[a-z]|đ|₫|\$))|in thousands|(?:^|[(:（：])\s*(?:nghìn|ngàn|nghin|ngan)\s+(?:đồng|dong|vnđ|vnd|đ)|(?:đơn vị(?:\s+tính)?|đvt)\s*:?\s*1[.,]?000/i },
];

const inThousands = (currency: string): boolean => currency === 'IDR' || currency === 'VND';

/** この行に断り書きがある。見出しの形は千の位を省く通貨だけ（`Rice Unit 1000 g $4.50`） */
export const lineHasUnitNote = (line: string, currency: string): boolean =>
  NOTES.some(({ re, screen }) => (screen !== true || inThousands(currency)) && re.test(line));

/** 画面（全部の行）に単位の見出しがある。1 行ずつ読む経路は、これを先に求めて読み取りへ渡す */
export function screenHasUnitNote(lines: readonly string[], currency: string): boolean {
  if (!inThousands(currency)) return false;
  return lines.some((text) => text.normalize('NFC').split(/\r\n|\r|\n/).some((line) => NOTES.some(({ re, screen }) => screen === true && re.test(line))));
}
