/**
 * 保存の失敗の文の選び方（W-05 独立検品の指摘 B5）。
 * 保存の直前の確認（SF4）で基準通貨が食い違った時（`TripHomeCurrencyChangedError`・`code === 'trip_home_changed'`・`reason === 'changed'`）は、
 * 汎用の「保存に失敗しました」ではなく理由が分かる文を出す。それ以外の失敗は今までの文。
 * 3つの保存の画面（ホーム〈ネイティブ・Web〉・換算の画面）が同じ関数を通る。
 */

/**
 * SF4 の拒否のうち、**基準通貨が食い違った時**（`reason === 'changed'`）か。`TripHomeCurrencyChangedError` を import しない
 * （モジュールをまたいでも `code`・`reason` で見分ける）。旅行の行が読めない時（`reason === 'missing'`）は含めない：
 * 基準通貨が変わったとは言えないので、「旅行の基準通貨が変わったため」の文を出さず、汎用の失敗の文にする
 */
export function isTripHomeChangedError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const e = error as { code?: unknown; reason?: unknown };
  return e.code === 'trip_home_changed' && e.reason === 'changed';
}

/** 失敗の文。基準通貨が食い違った拒否なら `tripHomeChanged`、それ以外（旅行の行が読めない・その他の失敗）は今までの汎用の文 `generic` */
export function pickSaveFailureMessage(error: unknown, generic: string, tripHomeChanged: string): string {
  return isTripHomeChangedError(error) ? tripHomeChanged : generic;
}
