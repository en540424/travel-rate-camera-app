/**
 * Pro+ のデータの上限（設計書 world-data §5-2・§5-5・§5-6・§5-7）。**数値の置き場はこのファイルだけ**（core は import して使う）。
 *
 * これは Pro+ の機能の上限で、無料版の上限 `FREE_LIMITS`（`limits.ts`）とは別のもの（`limits.ts` は変えない）。
 * §5-7 の値は H-PP04（「推奨案で進め、報告で確認」の区分）の推奨案。確定した値ではない。
 *
 * 容量の「MB」は 1024 × 1024 バイト（MiB）として持つ（OS のファイル選択の表示と、実装の簡単さのため。
 * 10MB をちょうど 10,000,000 バイトで切りたい時は、ここの数を変えるだけで済む）。
 */

const MIB = 1024 * 1024;

export const PROPLUS_LIMITS = {
  /** 1項目（旅行・予定・メモ・持ち物/買い物の1件）あたりの添付の数 */
  attachmentsPerOwner: 5,
  /** PDF・ファイル1つ */
  fileMaxBytes: 10 * MIB,
  /** 画像1つ（縮めた後の大きさ。縮められない時は元の大きさ） */
  imageMaxBytes: 10 * MIB,
  /** 写真を保存の前に小さくする：長辺の目安（px） */
  imageShrinkMaxEdge: 2048,
  /** 同じく JPEG の圧縮（0〜1）。予約の QR コード・切符の小さい字が読める側に置く */
  imageShrinkCompress: 0.9,
  /** とても細長い画像は、縮めた後の短い辺がこれ未満になるなら縮めない（字が読めなくなる。上限の中の時だけ） */
  imageShrinkMinShortEdge: 640,
  /** これより画素数の多い画像は開かない（開くと 1 画素 4 バイトで、落ち得る。48MP の写真は通る） */
  imageShrinkMaxInputPixels: 64_000_000,
  /** 旅行ごとの添付の合計（生きている添付の byteSize の和） */
  attachmentsPerTripMaxBytes: 100 * MIB,
  /** 旅行の合計の残りがこれ未満なら、カメラを開かない（撮った後に断られると、その写真はどこにも残らない） */
  cameraMinFreeBytes: 3 * MIB,
  /** メモの本文 */
  noteBodyMax: 5000,
  /** 文字の上限（予定の EVENT_TITLE_MAX = 80 に揃える） */
  noteTitleMax: 80,
  listItemTitleMax: 80,
  listItemMemoMax: 500,
  /** 買い物の分類（自由な文字） */
  shoppingCategoryMax: 30,
  reminderTitleMax: 80,
  attachmentTitleMax: 80,
  attachmentUrlMax: 2048,
  /** 数量の上限（1以上の整数） */
  quantityMax: 9999,
  /** リマインダーの相対の指定：予定の開始の何分前か（0〜10080＝7日） */
  reminderOffsetMaxMinutes: 10080,
  /** 通知の予約：これから鳴る物を近い順に最大何件（日数の窓は無い。H-X87） */
  notificationMaxScheduled: 50,
  /** 横断検索：種類ごとの最大件数 */
  searchPerKindMax: 50,
  /** `sortKey` の間隔がこれ未満になったら、そのリストだけ 1, 2, 3… に振り直す */
  sortKeyMinGap: 1e-9,
  /** 添付の掃除：更新日時がこれ（ミリ秒＝24時間）より前のファイルだけ消す（追加の途中のファイルを消さないため。設計書 §5-3） */
  attachmentCleanupGraceMs: 24 * 60 * 60 * 1000,
  /** 添付のファイル名の拡張子の長さの上限（`attachmentRelPath` が英数字だけにした後に切る） */
  attachmentExtMaxLength: 8,
} as const;

/** 持ち物の分類の固定のキー（表示名は画面が辞書で引く） */
export const PACKING_CATEGORIES = ['clothes', 'documents', 'electronics', 'toiletries', 'medicine', 'other'] as const;
