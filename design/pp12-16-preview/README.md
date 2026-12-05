# pp12-16 ウィジェット・Watch・文字盤の画面の案（AW-00 の模型）

設計 `design/pp12-16-widgets-watch-design-2026-12.md` の §4・§5 の画面の案を、ブラウザーで見るための1ファイルです（H-PP06：Human が承認する材料）。アプリのコードではありません（`src/` は1文字も変えていません）。中身は架空のデータで、実機の画面ではありません。

## 開き方

- `index.html` をブラウザーで開く（`file://` で動く。通信 0・外部の読み込み 0）。
- 上の切り替え（面・変種・状態・データ・言語・明暗・Watch の幅）か、URL の `#` で指定する。例：`index.html#s=td-medium&st=read_only&lang=en&theme=dark`
- `#` の鍵：`s`（面）`v`（変種）`st`（状態）`d`（データ：std・long・many。gap は Watch ページ2の日付の一覧だけ）`lang`（13言語）`theme`（light・dark）`size`（Watch の幅 41・45・49）`tab`（Watch の持ち物・買い物の切り替え）
- 画面の下の表に、状態の一覧（面×変種×状態×データ）を持つ。各行の「開く」で、いま選んでいる言語・明暗・幅のまま開く。
- 面の id：`qa-small` `qa-medium` `qa-circular`（A クイック起動）／`ml-small` `ml-medium` `ml-large` `ml-circular`（B マイリスト）／`td-small` `td-medium` `td-large` `td-rect` `td-inline`（C 今日の確認）／`wp-today` `wp-events` `wp-detail` `wp-days` `wp-reminders` `wp-packing` `wp-shopping`（Watch の5ページ）／`wc-circular` `wc-rect` `wc-inline` `wc-corner` `wc-smart`（文字盤・Smart Stack）
- 状態：`full`（Pro+）`partial`（一部だけ表示）`empty`（空）`offline`（Watch：最終同期つき）`upsell`（無料・Pro）`read_only`（失効）`hidden`（公開フラグ off）`expired`（validUntil 切れ）`nosnap`（射影がまだ無い）`newer`（版が新しい）

## 守っていること

- upsell・read_only・hidden・expired・nosnap・newer と空では、見本の Pro+ の中身（予定の題名・リストの項目・メモ）を描かない。描く関数が、locked の時は中身を作る関数を呼ばない作りで、`check.mjs` が全件で確かめる（設計 §4-4・INV-19）。
- ロック画面は件数と時刻だけで題名を出さない（H-AW09・§4-6）。題名を出す文字盤は accessoryRectangular だけ・1件（§5-4）。
- 金額は出さない（設計 §4-6：金額はどこにも出さない）。地域の書式は日付・時刻にだけ当てた。
- 文は、アプリの辞書にあるキーはその文（下の表）、無い文は ja・en の案だけで、ほか11言語は en を出して点線の下線（未訳の印）を付ける。訳を創作していない。

## 検査

```
node design/pp12-16-preview/build.mjs          # DICT を辞書から写し直す（--check で一致の確認だけ）
node design/pp12-16-preview/check.mjs          # 外部の読み込み・全状態の描画・locked の中身・未訳の数・ブラウザー（Playwright があれば）
node design/pp12-16-preview/check.mjs --no-browser
```

## 辞書から写したキー

`index.html` の `DICT_KEYS` が元。`build.mjs` が `src/i18n/dict/*.ts` から13言語分を `DICT` に写す。下の表は ja・en の値（ほかの言語は `index.html` の `DICT`）。

<!--KEYS:BEGIN-->
| キー | ja | en |
|---|---|---|
| `tabs.camera` | "カメラ" | "Camera" |
| `tabs.translation` | "翻訳" | "Translate" |
| `tabs.history` | "履歴" | "History" |
| `tabs.calendar` | "カレンダー" | "Calendar" |
| `date.today` | "今日" | "Today" |
| `date.monthDayShort` | "{month}/{day}" | "{month}/{day}" |
| `date.monthDayWeekday` | "{month}月{day}日（{weekday}）" | "{weekday}, {month}/{day}" |
| `weekday.short.sun` | "日" | "Sun" |
| `weekday.short.mon` | "月" | "Mon" |
| `weekday.short.tue` | "火" | "Tue" |
| `weekday.short.wed` | "水" | "Wed" |
| `weekday.short.thu` | "木" | "Thu" |
| `weekday.short.fri` | "金" | "Fri" |
| `weekday.short.sat` | "土" | "Sat" |
| `proplus.search.group.events` | "予定" | "Events" |
| `proplus.reminders.title` | "リマインダー" | "Reminders" |
| `proplus.reminders.empty.title` | "リマインダーはまだありません" | "No reminders yet" |
| `proplus.schedule.empty.title` | "予定はまだありません" | "No events yet" |
| `proplus.lists.packing.title` | "持ち物リスト" | "Packing list" |
| `proplus.lists.shopping.title` | "買い物リスト" | "Shopping list" |
| `proplus.lists.scope.trip` | "この旅行" | "This trip" |
| `proplus.lists.scope.daily` | "日常" | "Everyday" |
| `proplus.lists.phase.before_departure` | "出発前" | "Before departure" |
| `proplus.lists.phase.before_return` | "帰国前" | "Before returning" |
| `proplus.notes.filter.all` | "すべて" | "All" |
| `proplus.event.allDay` | "終日" | "All day" |
| `proplus.event.timeRange` | "{start}〜{end}" | "{start} – {end}" |
| `proplus.event.timeZoneNote` | "現地時間（{tz}）" | "Local time ({tz})" |
| `proplus.lists.field.place` | "場所" | "Place" |
| `proplus.lists.field.memo` | "メモ" | "Note" |
| `proplus.ui.add` | "追加" | "Add" |
| `proplusPlans.badge.preparing` | "準備中" | "Coming soon" |
| `home.candidates.showMore` | "さらに{count}件" | "{count} more" |
| `proplus.companion.todayTitle` | "今日の確認" | "Today at a glance" |
| `proplus.companion.nextEvent` | "次の予定" | "Next event" |
| `proplus.companion.emptyEvents` | "今日の予定はありません" | "No events today" |
| `proplus.companion.emptyPacking` | "持ち物はまだありません" | "No packing items yet" |
| `proplus.companion.emptyShopping` | "買い物はまだありません" | "No shopping items yet" |
| `proplus.companion.uncheckedCount` | "未チェック {count}" | "{count} unchecked" |
| `proplus.companion.lockedUpsell` | "Pro+で使えます" | "Available with Pro+" |
| `proplus.companion.lockedExpired` | "アプリでPro+のデータを見られます" | "Open the app to view your Pro+ data" |
| `proplus.companion.partial` | "一部だけ表示" | "Showing some items" |
| `apple.inMinutes` | "あと{count}分" | "in {count} min" |
| `apple.inHoursMinutes` | "あと{h}時間{m}分" | "in {h} h {m} min" |
| `apple.noSnapshot` | "アプリを開いて同期してください" | "Open the app to sync" |
| `apple.expired` | "アプリを開いて最新にしてください" | "Open the app to refresh" |
| `apple.newerVersion` | "アプリを更新してください" | "Please update the app" |
| `apple.tripPrep` | "旅行の準備" | "Trip prep" |
| `apple.lastSync` | "最終同期 {time}" | "Last synced {time}" |
| `apple.editInApp` | "iPhoneのアプリで編集" | "Edit in the iPhone app" |
<!--KEYS:END-->

## 辞書へ足した17文（OWN：試作の呼び名 → 辞書のキー。AW-03）

試作で「辞書に無い」と分かった17文は、AW-03 で辞書（`src/i18n/dict/*.ts`）へ足した。文は13言語の全部が辞書から写され、未訳の印は出ない（`check.mjs` が13言語で 0 を確かめる）。`proplus.companion.*` は射影の `labels` に入る文、`apple.*` はネイティブが自分で出す文。

| 試作の呼び名 | 辞書のキー | 出典（設計の節） |
|---|---|---|
| `w.todayCheck` | `proplus.companion.todayTitle` | §3-3 today.title |
| `w.nextEvent` | `proplus.companion.nextEvent` | §3-3 today.next |
| `w.noEventsToday` | `proplus.companion.emptyEvents` | §4-4 |
| `w.noPacking` | `proplus.companion.emptyPacking` | §4-4 |
| `w.noShopping` | `proplus.companion.emptyShopping` | §4-4 に準ずる |
| `w.uncheckedPacking` | `proplus.companion.uncheckedCount` | §3-3 list.packing.unchecked（持ち物の未チェックの件数） |
| `w.uncheckedShopping` | `proplus.companion.uncheckedCount` | §3-3 list.shopping.unchecked（買い物の未チェックの件数。辞書のキーは上と同じ1つ） |
| `w.inMin` | `apple.inMinutes` | §5-1 残り時間 |
| `w.inHM` | `apple.inHoursMinutes` | §5-1 残り時間 |
| `w.upsell` | `proplus.companion.lockedUpsell` | §4-4 upsell |
| `w.readOnly` | `proplus.companion.lockedExpired` | §4-4 read_only（§3-3 locked.expired） |
| `w.nosnap` | `apple.noSnapshot` | §4-4 射影がまだ無い |
| `w.expired` | `apple.expired` | §4-4 validUntil |
| `w.newer` | `apple.newerVersion` | §4-4 version が新しい |
| `w.partial` | `proplus.companion.partial` | §3-4 削った時の labels |
| `w.prep` | `apple.tripPrep` | §4-1 C systemLarge |
| `w.lastSync` | `apple.lastSync` | §5-1 共通 |
| `w.editInApp` | `apple.editInApp` | §5-1 |

## 文字切れの一覧（check.mjs の ⑥・AW-01d 小-6。落とさない・文は短くしない）

辞書の固定の文が入る要素の `scrollWidth > clientWidth`（「…」で切れる所）を、13言語 × 全面で数えて**一覧にだけ出す**（検査は落ちない。面の幅は実機で決める＝Human・UX-03）。

| 測り方 | 切れた所 | 種類（辞書のキー） |
|---|---|---|
| 既定（矩形の文字盤の案内を最大2行にする案を入れる） | **430 件・10 種類** | `proplus.lists.phase.before_departure`・`before_return`・`proplus.lists.packing.title`・`proplus.lists.shopping.title`・`proplus.companion.uncheckedCount`・`proplus.lists.scope.trip`・`apple.tripPrep`・`proplus.reminders.empty.title`・`date.monthDayShort`・`proplus.companion.emptyEvents` |
| `--one-line`（矩形の案内も1行） | 490 件・15 種類 | 上に加えて `proplus.companion.lockedExpired`（20 件・10 言語）・`apple.expired`（18 件・9 言語）・`apple.noSnapshot`（16 件・8 言語）など |

- 言語ごと（既定）：ja 0・en 32・ko 1・zh-Hans 0・zh-Hant 0・th 32・es 41・fr 37・de 35・pt 40・id 78・vi 89・it 45。
- **提案**：矩形の文字盤（`wc-rect`）の locked の案内は **最大2行**（`-webkit-line-clamp:2`）にすると、1行で切れる `lockedExpired`・`apple.expired`・`apple.noSnapshot` の 54 件が切れなくなる（試作に入れた。Swift では `lineLimit(2)`）。
- 残る切れの大半は `proplus.lists.phase.*`（持ち物の「出発前」「帰国前」の見出し）・リストの見出し：既存の辞書の文で、この単位では短くしない（Human が幅・文を決める）。
