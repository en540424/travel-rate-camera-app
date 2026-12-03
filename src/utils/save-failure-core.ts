/**
 * 保存の失敗の文の選び方（W-05 独立検品の指摘 B5）。
 * 保存の直前の確認（SF4）で基準通貨が食い違った時（`TripHomeCurrencyChangedError`・`code === 'trip_home_changed'`）は、
 * 汎用の「保存に失敗しました」ではなく理由が分かる文を出す。それ以外の失敗は今までの文。
 * 3つの保存の画面（ホーム〈ネイティブ・Web〉・換算の画面）が同じ関数を通る。
 */

/** SF4 の拒否か。`TripHomeCurrencyChangedError` を import しない（モジュールをまたいでも `code` で見分ける） */
export function isTripHomeChangedError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 'trip_home_changed';
}

/** 失敗の文。SF4 の拒否なら `tripHomeChanged`、それ以外は今までの汎用の文 `generic` */
export function pickSaveFailureMessage(error: unknown, generic: string, tripHomeChanged: string): string {
  return isTripHomeChangedError(error) ? tripHomeChanged : generic;
}
