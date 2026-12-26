/** 追加通貨の値札（GX-19・設計 §2-C の最後・§13-10）：画面の全行から 1 回だけ決める単位の見出しと、単位 2 の通貨の証拠 */

import { STRICT, strictScreen, type StrictScreen, brokenScaleLine } from './price-reading-strict';

/**
 * 千の単位の断り書き。`screen` の行は画面のどこに在っても全部の額にかかる（IDR・VND）。
 * 前の方は見出しの言い回し、後ろの方は印（設計 §2-D）。最後の行は同じ行の額だけ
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
  // ここから下は印で見る（設計 §2-D）
  // 長い数の一部でない `000`・`'000`（`1.000`・`25 000`・電話番号の `0812-000-123` の一部は印でない）
  { re: /(?:^|[^\d.,'’\s\-\/]|(?:^|[^\d])[.,'’\s])000(?!\d|[-\/]\d)/, screen: true },
  // 直前に数の無い千の語（`ngan` はガチョウの料理の名なので声調の無い形は入れない）
  { re: /(?:^\s*|[^\d\s.,]\s+|[^\d\s.,a-zà-ỹ])(?:ribuan|nghìn|ngàn|nghin|thousands?)(?![a-zà-ỹ])/i, screen: true },
  // `x1000`・`x 1.000`（`5 x 1.000đ` は単価）
  { re: /(?:^\s*|[^\d\sa-zà-ỹ]\s*|[a-zà-ỹ.]\s+)[x×]\s*(?:rp\.?\s*|idr\s*|vnd\s*)?1[.,]?000(?![.,]?\d)/i, screen: true },
  // 括弧か単位の語に続く `1000đ`
  { re: /(?:\(|(?:^|[^a-zà-ỹ])(?:đơn vị(?:\s+tính)?|đvt|đv|unit|satuan)\s*:?)\s*1[.,]?000\s*(?:đ|vnđ|vnd)(?![a-zà-ỹ])/i, screen: true },
  { re: /ribuan|(?:^|[^\d])['’‘]000s?(?!\d)|\(\s*['’‘]?000s?\s*\)|\(\s*[x×]\s?1[.,]?000(?![.,]?\d)|[x×]\s?1[.,]?000(?![.,]?\d|\s?(?:[a-z]|đ|₫|\$))|in thousands|(?:^|[(:（：])\s*(?:nghìn|ngàn|nghin|ngan)\s+(?:đồng|dong|vnđ|vnd|đ)|(?:đơn vị(?:\s+tính)?|đvt)\s*:?\s*1[.,]?000/i },
];

const inThousands = (currency: string): boolean => currency === 'IDR' || currency === 'VND';
const splitLines = (texts: readonly string[]): string[] => texts.flatMap((text) => text.normalize('NFC').split(/\r\n|\r|\n/));

/** この行に断り書きがある。見出しの形は千の位を省く通貨だけ（`Rice Unit 1000 g $4.50`） */
export const lineHasUnitNote = (line: string, currency: string): boolean =>
  NOTES.some(({ re, screen }) => (screen !== true || inThousands(currency)) && re.test(line));

/** 画面（全部の行）に単位の見出し（単位 2 は倍の語だけの行も）がある。1 行ずつ読む経路は、これを先に求めて読み取りへ渡す */
export function screenHasUnitNote(lines: readonly string[], currency: string): boolean {
  const strict = STRICT[currency];
  if (!inThousands(currency) && strict === undefined) return false;
  return splitLines(lines).some((line, index, all) => (strict
    ? strict.note.test(line) || strict.scaleLine.test(line) || brokenScaleLine(strict, all[index - 1] ?? '', line)
    : NOTES.some(({ re, screen }) => screen === true && re.test(line))));
}

/**
 * 画面の証拠の 3 つ（単位の見出し・よその通貨・行が分かれた小数）。行を隠す前の全部の行を渡す。
 * 1 行ずつ読む経路は、これを先に求めて読み取りへ渡す
 */
export function screenEvidence(lines: readonly string[], currency: string): { unitNote: boolean } & StrictScreen {
  return { unitNote: screenHasUnitNote(lines, currency), ...strictScreen(currency, splitLines(lines)) };
}

/**
 * 写真翻訳の証拠。単位 2 の通貨は、段落へつなぐ前の行（先頭の数だけに切る前の全部）でも見る：`JUTA` の行が次の行とつながると、行の形が消える。
 * ほかの通貨は段落だけを見る
 */
export function photoScreenEvidence(blocks: readonly string[], lines: readonly string[], currency: string, orderedLines: readonly string[] = lines): { unitNote: boolean } & StrictScreen {
  const joined = screenEvidence(blocks, currency);
  if (STRICT[currency] === undefined) return joined;
  const raw = orderedScreenEvidence(lines, orderedLines, currency);
  return {
    unitNote: joined.unitNote || raw.unitNote,
    rival: joined.rival || raw.rival,
    splitCents: joined.splitCents || raw.splitCents,
    splitWhole: joined.splitWhole || raw.splitWhole,
    splitColon: joined.splitColon || raw.splitColon,
    // 値段の側の証拠は、つなぐ前の行だけで見る（つなぐと、別の行の語と数が隣り合う）
    proof: raw.proof,
    cents: joined.cents || raw.cents,
    broken: new Set([...joined.broken, ...raw.broken]),
    otherMark: joined.otherMark || raw.otherMark,
    brokenDash: new Set([...joined.brokenDash, ...raw.brokenDash]),
  };
}

/**
 * 3 画面の証拠の行の順（設計 単位 3 §4-4 の 7）：`ordered`＝読む順。
 * 断り書きと倍の語（`unitNote`）は今までの順（`tracked`）でも見て、どちらかで当たれば在る。ほかの証拠は読む順
 */
export function orderedScreenEvidence(tracked: readonly string[], ordered: readonly string[], currency: string): { unitNote: boolean } & StrictScreen {
  const read = screenEvidence(ordered, currency);
  return { ...read, unitNote: read.unitNote || screenHasUnitNote(tracked, currency) };
}
