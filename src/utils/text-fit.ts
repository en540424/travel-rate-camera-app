/** 金額を縮める時の下限（今在る画面の `minimumFontScale` と同じ） */
export const MIN_AMOUNT_SCALE = 0.6;

/**
 * 金額の列の最小の幅：下限まで縮めた時の幅の見積もり（1 字の幅＝字の大きさの 0.6 倍）。
 * 横にこれだけ残らない時だけ、右の列が下へ回る（それまでは文字を縮める）。
 */
export function shrinkFloorWidth(text: string, fontSize: number, fontScale: number): number {
  return Math.ceil(text.length * fontSize * 0.6 * MIN_AMOUNT_SCALE * fontScale);
}
