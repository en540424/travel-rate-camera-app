/**
 * 検索の整えの関数（import 0 件）。`proplus-search-core`（検索の本体）と `search-terms-core`（語の分け方）の両方が読む（輪にしないため、別のファイルに置く）。
 * 外からは今までどおり `proplus-search-core` からも読める（再 export）。
 */

/**
 * 検索のための正規化（NFKC → 小文字 → 小文字化の癖を揃える）。**メモリの検索・記録のメモの検索（JS の側）・検索語は、すべてこの1つを使う**。
 * 小文字化（`toLowerCase`）の癖を2つ揃える（独立検品 P の指摘）：
 * - 語末のシグマ：`Σ` は語末で `ς`、それ以外で `σ` に小文字化される（`ΟΣ` → `ος`・`ΟΣΑ` → `οσα`）。`ς` → `σ` に揃え、`ΟΣ` が `ΟΣΑ` で見つかる
 * - `İ`（ドット付きの大文字 I）は `i` + U+0307（結合ドット）に小文字化される。`i` の後の U+0307 を外し、`İSTANBUL` が `istanbul` で見つかる
 * アクセントと `ß`・`ss` の同一視はここでは掛けず、当たりの比べ方の側が `foldForSearch` を足して使う（H-X82 ④）。ひらがなとカタカナは同一視しない
 */
export function normalizeForSearch(s: string): string {
  return s.normalize('NFKC').toLowerCase().replace(/\u03C2/g, '\u03C3').replace(/i\u0307/g, 'i');
}

/**
 * `cafe` と `Café`・`ß` と `ss` を同じ物として比べるための畳み（H-X82 ④）。**`normalizeForSearch` を通した後の文字に掛ける**。
 * ラテン文字（U+00C0〜U+017F・`ơ`・`ư`・U+1E00〜U+1EFF）のうち「英字＋記号」に分けられる字を英字にし、`đ` を `d`、`ß` を `ss` にする。1 字ずつの置き換え（前後の字に依らない）なので、抜粋の位置を数え直せる。
 * 比べ方は `foldTries`：記号は**片方に無い時だけ**同じにする（`cafe`＝`café`。`má` と `mà`・`pêche` と `péché` は別のまま）。
 * それ以外（`ø`・`ł`・`æ`、かなの濁点、タイ文字、ハングル、アラビア文字、ギリシャ文字、キリル文字）は変えない。
 * 元の比べ方に**足して**使う（畳んだ比べ方だけにしない）ので、前に当たった物は必ず当たる
 */
export function foldForSearch(s: string): string {
  if (!FOLDABLE.test(s)) return s;
  let folded = foldedCache.get(s);
  if (folded === undefined) {
    folded = s.replace(FOLDABLE_ALL, (c) => FOLDED[c.charCodeAt(0) - 0xc0]);
    if (foldedCache.size >= FOLDED_CACHE_MAX) foldedCache.clear();
    foldedCache.set(s, folded);
  }
  return folded;
}

/** 畳んだ欄の控え（1 つの行を分けた語の数だけ畳み直さない）。行の欄の数より十分に大きく、溜め続けない */
const foldedCache = new Map<string, string>();
const FOLDED_CACHE_MAX = 16;

/** 畳む字：U+00C0〜U+017F・`ơ`・`ư`（大文字も）・U+1E00〜U+1EFF */
const FOLD_RANGES = '\\u00c0-\\u017f\\u01a0\\u01a1\\u01af\\u01b0\\u1e00-\\u1eff';
const FOLDABLE = new RegExp(`[${FOLD_RANGES}]`);
const FOLDABLE_ALL = new RegExp(`[${FOLD_RANGES}]`, 'g');
/** U+00C0〜U+1EFF の置き換え先（1 回だけ作る。行ごとに分解し直さない。引くのは `FOLDABLE` の字だけ） */
const FOLDED: readonly string[] = Array.from({ length: 0x1eff - 0xc0 + 1 }, (_, i) => {
  const c = String.fromCharCode(0xc0 + i);
  if (c === '\u00df') return 'ss';
  if (c === '\u0111') return 'd';
  const base = c.normalize('NFD').charAt(0);
  return base >= 'a' && base <= 'z' ? base : c;
});

export type SearchFold = (s: string) => string;
const foldSharpS: SearchFold = (s) => (s.includes('\u00df') ? s.replace(/\u00df/g, 'ss') : s);

/** 語にも欄にも畳む字が無ければ、畳んでも比べる文字は変わらない（畳んだ比べ方を省いてよい） */
export function foldChangesNothing(needle: string, field: string): boolean {
  return !FOLDABLE.test(needle) && !FOLDABLE.test(field);
}

/**
 * 元の比べ方で当たらない時に、順に試す組（欄に掛ける畳み・探す語）。語に記号が無ければ、記号を外した欄も探す（`cafe` → `Café`）。
 * 語に記号があれば、記号の無い形を欄の中に探すだけ（`café` → `cafe`。違う記号の字には当てない）
 */
export function foldTries(needle: string): [SearchFold, string][] {
  const n = foldSharpS(needle);
  const bare = foldForSearch(n);
  return bare === n ? [[foldSharpS, n], [foldForSearch, n]] : [[foldSharpS, n], [foldSharpS, bare]];
}

/**
 * 検索語から「比べる語」を作る（正規化 → 前後の空白を除く）。**メモリの検索・記録のメモの検索・空かどうかの判定は、すべてこの1つを使う**
 * （片方だけ正規化する・別々に作ると、全角の空白だけの語・全角の英数の語の扱いが画面ごとにずれる）。文字列でなければ空。空なら「検索しない」
 */
export function searchNeedle(query: unknown): string {
  return normalizeForSearch(typeof query === 'string' ? query : '').trim();
}
