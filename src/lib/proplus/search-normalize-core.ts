/**
 * 検索の整えの関数（import 0 件）。`proplus-search-core`（検索の本体）と `search-terms-core`（語の分け方）の両方が読む（輪にしないため、別のファイルに置く）。
 * 外からは今までどおり `proplus-search-core` からも読める（再 export）。
 */

/**
 * 検索のための正規化（NFKC → 小文字 → 小文字化の癖を揃える）。**メモリの検索・記録のメモの検索（JS の側）・検索語は、すべてこの1つを使う**。
 * 小文字化（`toLowerCase`）の癖を2つ揃える（独立検品 P の指摘）：
 * - 語末のシグマ：`Σ` は語末で `ς`、それ以外で `σ` に小文字化される（`ΟΣ` → `ος`・`ΟΣΑ` → `οσα`）。`ς` → `σ` に揃え、`ΟΣ` が `ΟΣΑ` で見つかる
 * - `İ`（ドット付きの大文字 I）は `i` + U+0307（結合ドット）に小文字化される。`i` の後の U+0307 を外し、`İSTANBUL` が `istanbul` で見つかる
 * **設計に決めが無いので、変えない点**（今の動きを保つ。直すなら Human の決めが要る）：`ß` と `SS`（`straße` は `STRASSE` に当たらない）・アクセントの同一視
 * （`cafe` は `Café` に当たらない。`é` の合成・分解の違いだけは NFKC で同じになる）・ひらがなとカタカナ
 */
export function normalizeForSearch(s: string): string {
  return s.normalize('NFKC').toLowerCase().replace(/\u03C2/g, '\u03C3').replace(/i\u0307/g, 'i');
}

/**
 * 検索語から「比べる語」を作る（正規化 → 前後の空白を除く）。**メモリの検索・記録のメモの検索・空かどうかの判定は、すべてこの1つを使う**
 * （片方だけ正規化する・別々に作ると、全角の空白だけの語・全角の英数の語の扱いが画面ごとにずれる）。文字列でなければ空。空なら「検索しない」
 */
export function searchNeedle(query: unknown): string {
  return normalizeForSearch(typeof query === 'string' ? query : '').trim();
}
