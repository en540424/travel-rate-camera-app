/**
 * 金額を縮める時の下限（今在る画面の `minimumFontScale` と同じ）。
 * React Native の iOS ではこの下限が使われず、枠に入るまでさらに縮むことがある。
 */
export const MIN_AMOUNT_SCALE = 0.6;

/**
 * 金額の列の最小の幅：下限まで縮めた時の幅の見積もり（1 字の幅＝字の大きさの 0.6 倍）。
 * 横にこれだけ残らない時だけ、右の列が下へ回る（それまでは文字を縮める）。
 * `innerWidth`（カードの中の幅）は超えない：超えると枠がカードや画面の外へ出て、終わりの桁が消える。
 */
export function shrinkFloorWidth(text: string, fontSize: number, fontScale: number, innerWidth: number): number {
  return Math.max(0, Math.min(innerWidth, Math.ceil(text.length * fontSize * 0.6 * MIN_AMOUNT_SCALE * fontScale)));
}

/** 画面の幅から、金額の列が入る所の中の幅（`maxWidth`＝中身の列の幅の上限、`insets`＝左右の余白と枠線の合計） */
export function cardInnerWidth(windowWidth: number, maxWidth: number, insets: number): number {
  return Math.min(windowWidth, maxWidth) - insets;
}

/** 使う 3 か所の `[maxWidth, insets]`。画面の `listContent`・`scroll` とカードの指定に合わせる */
export const AMOUNT_BOXES = {
  historySummary: [430, 60], // 一覧の左右 15×2 ＋ カードの余白 14×2 ＋ 枠線 1×2
  itemDetailHero: [480, 36], // スクロールの余白 18×2
  tripListActive: [480, 68], // スクロールの余白 18×2 ＋ カードの余白 16×2
} as const;
