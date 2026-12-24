/**
 * ウィジェット・Watch へ渡す射影の件数と日数（world-data §5-5 の表の 2・pp12-16 §3-2・§3-4）。**値の置き場はこのファイルだけ**。
 *
 * W-12 が `buildWidgetSnapshot` のために先に作った。後の単位 AW-01（`apple-projection-core.ts`・Watch の context・
 * 大きさの上限）が同じファイルへ足す。Pro+ のデータそのものの上限（§5-7）は `proplus-limits.ts`。
 * 値は案（H-AW11）で、確定した値ではない。
 */

export const APPLE_COMPANION = {
  /** ウィジェット：予定（今日と次の予定） */
  widgetMaxEvents: 10,
  /** ウィジェット：今日の未完了のリマインダー */
  widgetMaxReminders: 10,
  /** ウィジェット：持ち物・買い物それぞれ（未チェックを先に） */
  widgetMaxListItems: 10,
  /** 射影の有効期限：作った時刻からの日数（pp12-16 §3-4・H-AW11 の案）。受け手はこの時刻を過ぎたら locked として扱う */
  projectionMaxAgeDays: 7,

  // ─── AW-01（apple-projection-core.ts）：Watch の context・大きさの上限・時刻の合図（pp12-16 §3-2〜§3-4）。値は案（H-AW11 など）で確定した値ではない ───
  /** ウィジェットの射影の大きさの上限（UTF-8 の JSON のバイト数。§3-4） */
  widgetMaxBytes: 32 * 1024,
  /** Watch の context の大きさの上限（同上） */
  watchMaxBytes: 128 * 1024,
  /** Watch：旅行の期間の予定 */
  watchMaxEvents: 200,
  /** Watch：リマインダー（今日以降と今日完了したもの） */
  watchMaxReminders: 100,
  /** Watch：持ち物・買い物それぞれ */
  watchMaxListItems: 300,
  /** Watch：日付の切り替えの一覧（旅行の期間の日数） */
  watchMaxDays: 60,
  /** Watch：予定のメモの先頭の文字数（コードポイント）。大きさの上限を超える時は `watchMemoTrimmedChars` へ縮める */
  watchMemoMaxChars: 300,
  watchMemoTrimmedChars: 100,
  /** Watch：`ack`（反映の結果）の件数（直近） */
  watchMaxAck: 100,
  /** `ack` の入力のうち、後ろから見る行数の上限（形の合わない行が続く巨大な配列を最後まで見ない）。`watchMaxAck` の10倍 */
  watchAckScanMax: 1000,
  /** ウィジェットが entry を置く時刻（`timelineHints`）の最大の数 */
  timelineHintsMax: 24,
  /** 射影の題名・場所の名前の最大の文字数（コードポイント。予定の題名の上限 `EVENT_TITLE_MAX` と同じ） */
  projTitleMaxChars: 80,
  /** 買い物の分類（自由な文字）の最大の文字数 */
  projCategoryMaxChars: 30,
  /** `labels` の1つの文の最大の文字数（コードポイント。受け取った文を切る） */
  labelMaxChars: 120,
  /** 射影の id の最大の長さ。これより長い id の行は入れない */
  projIdMaxChars: 128,
  /** `ack` の `opId` の形（Watch が作る操作の id：UUID など。長さ1〜64・英数字と `_ . : -` だけ）。形の合わない `opId` の結果は入れない */
  ackOpIdPattern: '^[A-Za-z0-9_.:-]{1,64}$',
} as const;

/**
 * 外の道（`/x/...`）の URL の部品（pp12-16 §4-5）。射影の `links`（`apple-projection-core.ts`）と入口の表（`deep-link-core.ts`）が同じ値を使う。
 * scheme は実際の値：正式は `app.json` の `scheme`・DEV は `app.config.js` の dev-isolated の `scheme`（試験が2つのファイルとの一致を確かめる）。
 */
export const APPLE_EXTERNAL_LINK = {
  schemes: { prod: 'travelratecameraapp', 'dev-isolated': 'travelratecameraappdev' },
  /** 外の道の `?event=` の id の形。形が合わない id は URL に入れず、入口でも捨てる */
  eventIdPattern: '^[A-Za-z0-9_-]{1,64}$',
  /** 外の道の `?date=` の年の範囲（両端を含む）。この外の年は入口で落とし、射影の予定の link にも入れない（画面が `date` を読むようにする時の守り） */
  dateYearMin: 1970,
  dateYearMax: 2100,
} as const;

/**
 * JS とネイティブ（`modules/apple-companion`・AW-05。**まだ無い**）・共有の場所（App Group・AW-06）の取り決め（pp12-16 §3-4・§3-5・§3-8・§8 H-AW03）。
 * 値は案。変える時はここだけを直す（AW-05・AW-06 がこの値に合わせる）。
 */
export const APPLE_COMPANION_NATIVE = {
  /** `requireOptionalNativeModule` の名前。今の Build には無い（無い時、橋渡しは何もしない） */
  moduleName: 'TabirateAppleCompanion',
  /** H-AW03 の案。Build の entitlement に在る方を使う（在る方で links の variant も決まる） */
  appGroups: { prod: 'group.com.estep.travelratecamera', 'dev-isolated': 'group.com.estep.travelratecamera.dev' },
  /** `ops/` に届いた事の知らせ（module の `addListener` のイベント名・§3-8） */
  opsEvent: 'onOps',
  /** 削除の時に Watch への送りを待つ上限（engine の手順の上限 10 秒より短くする） */
  watchSendTimeoutMs: 5000,
  widgetFile: 'widget-snapshot-v1.json',
  opsDir: 'ops',
  /** 中身だけが変わった時に読み直すウィジェット（§3-8：A は言語・プランが変わった時だけ） */
  contentWidgetKinds: ['TabirateMyList', 'TabirateToday'],
  /** データの保存の後、書くまで待つ時間（§3-4） */
  saveDebounceMs: 1000,
  /** kv `proplus_watch_ops_v1` に残す件数（world-data §5-5） */
  watchOpsLogMax: 500,
} as const;
