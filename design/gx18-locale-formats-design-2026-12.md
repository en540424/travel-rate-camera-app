# GX-18 地域別の数値・日付・時刻・タイムゾーン・週の始まり・CSV 設計書（2026-12-03・第1版）

| 項目 | 内容 |
|---|---|
| 要求 | GX-18「地域別の数値・日付・時刻・タイムゾーン・週の始まり・CSV」。総合監査 T29「カンマを小数点に使う地域での数値の入力」（合格の条件：欧州の地域設定の端末でレートを入力できる）・T39「日付・週の始まり・数字の表示の地域対応」（合格の条件：地域の設定に従って表示される）を含む。GX 正本の行：「端末の小数点の入力・区切りと記号の位置・週の始まり・旅先と帰国後の日付のずれ。保存済みの日付の意味を変えない」 |
| 対象の repo | `trc-tier-foundation`・branch `feat/i18n-multicurrency`。**調べた時の HEAD は `26fefba`。書き終える前に別の担当の commit で `9fbd68f` に進んだ**。本書で引く行番号は `9fbd68f` で開き直して確かめた（引いた行の中身はどちらの HEAD でも同じ） |
| 読む人 | 実装の担当（文脈を持たない）。本書だけで、質問しないで実装とテストを書けるようにする |
| 範囲外 | OCR の価格の読み取り（`extract-prices.ts`。GX-19）・訳文そのもの（GX-17・母語話者の確認 H-X08）・画面の配置（UX-01）・DB の表と列（**この要求では変えない**）・Web 版の地域の書式 |
| 前提の設計 | `design/world-data-architecture-2026-12.md`（§2-5：記号の位置と空白の規則・3桁区切りは今は `en-US` の `,` で、地域ごとの区切りは GX-18 が扱う）・`design/gx05-home-currency-design.md`・Human 決定 H-GX10（数値入力の規則）・H-GX12（CSV の言語＝表示言語）・H-X12（通貨の桁と記号。(4) 区切りは GX-18 で扱う） |

---

## 0. 用語（はじめに読む）

| 用語 | 意味 |
|---|---|
| 表示言語 | アプリの画面の言語（`src/i18n` の `AppLanguage`。13言語）。今の公開版では常に `ja`（`SHOW_MULTILINGUAL_UI=false`） |
| 地域 | iPhone の「設定 → 一般 → 言語と地域 → 地域」と、そこで決まる数字の書式・暦の設定。表示言語とは**別のもの**（英語で使うドイツ在住の人・日本語で使う米国在住の人がいる） |
| 端末の小数点 `D` | 地域の小数点（`.` か `,`）。`expo-localization` の `getLocales()[0].decimalSeparator`。読めない・`.` `,` 以外の時は「不明」（`null`）。**不明は `.` とみなす**（今の扱い）。本書では「`D'` ＝ `D ?? '.'`」と書く |
| 端末の桁区切り `G` | 地域の桁区切り（`,`・`.`・空白・`’` など）。`getLocales()[0].digitGroupingSeparator` |
| 桁区切りの形 | H-GX10 の定義：区切り記号がちょうど1つで、その前が `1`〜`999`（先頭の0を除いて1〜3桁・0でない数字から）、後がちょうど3桁の数字（`1,980`・`4.825`・`152,500`・`15.000`） |
| 曖昧（`ambiguous`） | 桁区切りか小数点か決められない入力。推測で読まず、入力欄の下にエラーを出す（H-GX10） |
| 既定の地域書式 | 小数点 `.`・桁区切り `,`・地域不明・24時間・日曜始まり。**今のアプリの表示と同じ**。公開フラグが無効な時・地域が読めない時はこれを使う |
| 日本の利用者 | 本書の不変条件では「地域が日本（JP）で、端末の数字・時刻・週の設定を変えていない人」。この人の端末の値は既定の地域書式と同じになる（§3 INV-GX18-03） |
| 純粋関数・`*-core.ts` | react-native・expo を import しない関数だけのファイル。`node --test` から直接読む。端末の値は引数で渡す |
| 公開フラグ | `src/config/feature-flags.ts` の定数。本書は `SHOW_REGIONAL_FORMATS` を新しく置く（§2-14） |

---

## 1. 今の実装の棚卸し

### 1-1. 使えなくなる・黙って別の値を保存する不具合（重い順）

| 順 | 不具合 | 起きる条件 | 場所（`9fbd68f`） | 直す単位 |
|---|---|---|---|---|
| **B1** | **0桁の通貨の金額欄に `15.000`・`25.000` を貼り付けると 15・25 として保存できる**（ドイツ式・インドネシア式の「15000」「25000」）。2桁の通貨の欄でも `1.500` が 1.5 になる | 地域に関係なく起きる（日本の端末でも）。キーボードでは打てない（0桁の通貨は `number-pad`）。**貼り付けだけ** | `src/utils/decimal-input.ts:85-96`：桁区切りの形でも区切りが `D'` と同じなら小数として読み、小数の桁の検査（`:92`）は末尾の0を数えない（`000` → 0桁）。本書の作成時に Node で `parseNumberInput('15.000', {kind:'amount', decimalSeparator:null, maxFractionDigits:0})` → `{ok:true, value:15}` を確かめた | G1（決め D3） |
| **B2** | **「,」の地域の端末で、レート欄に `17.250`（＝17250。例：1 EUR = 17.250 IDR）を貼り付けると 17.25 として保存できる**（レートが1000分の1） | 端末の小数点が `,` の地域（独・仏・西・伊・伯・印尼・越など）。キーボード（`decimal-pad`）では `.` が出ないので**貼り付けだけ** | `decimal-input.ts:168-170` の `deviceDecimalSeparator()` が常に `null`（＝`.` とみなす）。端末の値を読む `decimalSeparatorFromLocales`（`src/i18n/device-locale-core.ts:32`）は**どこからも呼ばれていない** | G1 |
| **B3** | **「,」の地域の端末で、小数3桁のレート（`4,825`・`1,085`・`162,345`）を入力できない**（「桁区切りか小数点か判断できません」のエラー。`4,8250` と打てば通る） | 端末の小数点が `,`。`12,5`・`0,075`・`1234,567` のような桁区切りの形でない入力は今でも小数として読める。**使えないのは「1〜999＋`,`＋ちょうど3桁」の形だけ** | 同上（`null` なので `,` の桁区切りの形は曖昧になる：`decimal-input.ts:86`） | G1 |

注：B1〜B3 は総合監査 §1-7 の「`4,825` が拒否される（端末の小数点の読み取りが未配線）」の中身を具体にしたもの。B1 は監査に無い新しい発見。

### 1-2. 数値の入力（今どこで何をしているか）

| 場所 | 今の動き |
|---|---|
| `src/utils/decimal-input.ts:54-100` `parseNumberInput` | H-GX10 の規則（区切り1つまで・混在は不正・桁区切りの形は `D'` と同じ記号の時だけ小数・違えば曖昧・負は不正・17桁まで・金額は通貨の桁まで）。**`1.234,5`・`1,234.5`・`1,234,567`・`1 000`・全角 `１２` は全部 `invalid`**（`decimal-input.test.mjs:117` が固定） |
| `decimal-input.ts:106-110` `formatNumberForInput`・`:145-149` `localizeNumberText` | 保存済みの値を入力欄の初期値にする時、`D` が `,` なら `.` を `,` にする（今は `D` が常に `null` なので変えない） |
| `decimal-input.ts:168` `deviceDecimalSeparator()` | 常に `null`。呼ぶ所：`(tabs)/index.tsx:88,302,305,432`・`(tabs)/index.web.tsx:31,83,260`・`(tabs)/converter.tsx:39,89,94,314`・`(tabs)/history/item-edit.tsx:27,37,171,191,594`・`rate-setup.tsx:17,34,38`・`trip-create.tsx:27,101`・`trip-edit.tsx:19,80,83,122` |
| `decimal-input.test.mjs:38-40` | 「端末の小数点は GX-02 までは null」を固定している（G1 で消す） |
| キーボード | 金額欄は `utils/format.ts:164-173` `amountKeyboard`（0桁の通貨は `number-pad`・他は `decimal-pad`）。レート欄は `decimal-pad`（`rate-setup.tsx:127`・`trip-create.tsx:310`・`trip-edit.tsx:324`）。予算欄は `number-pad`（`trip-create.tsx:339`・`trip-edit.tsx:340`）。React Native は `decimal-pad` を iOS の `UIKeyboardTypeDecimalPad` にする（`node_modules/react-native/React/Base/RCTConvert.mm:433`）。**その小数点のキーが地域で `,` になるのは発注書の前提で、本書では確かめていない（§8）** |
| アプリが入力欄に書く数 | OCR の価格の候補（`(tabs)/index.tsx:756` `setNativeAmount(price)`）・換算タブからの受け渡し（`:239` `setNativeAmount(pendingCameraAmount)`。作るのは `format.ts:153` `amountTextForInput`）。どちらも `.` の小数の文字列のまま入る |
| 入力例（placeholder） | レートの例 `trip.form.rate.example` に `getRateInputExampleForHome`（`constants/currencies.ts:226`）の `.` の文字列を入れる（`rate-setup.tsx:128`・`trip-create.tsx:308`・`trip-edit.tsx:324`）。`,` の地域でも「例：4.8」 |
| 未使用の古い関数 | `format.ts:65` `parseInputAmount`（`parseFloat`）は画面から呼ばれていない。`edit-amount-core.ts` の `parseFloat`（`:69,76,96,103,143,146`）は `parseEditAmountText` が `String(値)` にした後の文字列だけを受けるので、`,` は届かない |
| 日付・時刻の入力 | 旅行の期間：`YYYY-MM-DD` の文字の欄（`trip-create.tsx:32` `DATE_RE`）。Pro+ の予定：`YYYY-MM-DD` と `HH:MM`（`proplus/event-edit.tsx:168-172`）。地域に依らない形 |

### 1-3. 数値の表示

| 場所 | 今の動き |
|---|---|
| `src/utils/format.ts:21-24` `formatJpy` | `¥` ＋ `toLocaleString('ja-JP')`（整数） |
| `format.ts:30-37` `formatForeign` | 記号 ＋ `toLocaleString('en-US', {min/max = 通貨の桁})`。`joinSymbolAndAmount` でつなぐ |
| `format.ts:50-60` `formatRate` | `1 USD = ¥152.50`（`toLocaleString('ja-JP', …)`。0.005 未満と追加の通貨の 0.1 未満は有効数字3桁） |
| `format.ts:116-130` `formatShortRate`・`formatManualRate` | 円の旅行は `` `¥${rate}` ``・`` `1 ${local} = ¥${rate}` ``（`String(rate)` をそのまま） |
| `format.ts:181-200` `formatAxisLabelsForHome` | 円は `analytics-core.ts:315` `formatAxisLabels`（`¥15万`・自前の3桁区切り `withThousandsSeparator`）、円以外は `toLocaleString('en-US')` |
| `src/utils/money-core.ts:136` `GROUPING_LOCALE = 'en-US'`・`:171-179` `formatMoney`・`:190-201` `formatRateNumber`・`:210-225` `describeRate` | 区切りは `en-US` に固定。記号の位置は通貨の表（`placement`）で、地域・言語では変えない（`:155-163` `joinSymbolAndAmount`） |
| 書式の関数を通らない数字 | `(tabs)/calendar/index.tsx:562` `joinSymbolAndAmount(c, item.foreign_amount.toLocaleString())`（**ロケールの引数なし**＝端末の既定に任せる。小数の桁も通貨の桁にそろわない：`$12.5`）・`rate-setup.tsx:152`（`amt.toFixed(2)`・`amt.toLocaleString()`）・`(tabs)/index.tsx:1370,1421`（OCR の価格の文字列をそのまま記号とつなぐ）・Pro+ の地図の距離 `lib/proplus/places-core.ts:118-123` `formatDistance`（`toFixed(1)` で `1.2 km`）。`toFixed(`・`toPrecision(` を使う他の所（開発用の表示・ズームの倍率・座標）は G3b の許可の表 |
| 表示のロケールの表 | `src/i18n/i18n-core.ts:43-58` `FORMAT_LOCALE`・`src/i18n/index.ts:131` `getFormatLocale()` は**どの画面からも呼ばれていない**（`grep` で確かめた） |
| 固定しているテスト | `src/constants/currencies-golden.json`（既存7通貨 × 額19個 × レート12個の `formatMoney`・`formatForeign` ほかの出力）を `currencies-w03.test.mjs:223-` が比べる。`home-format-callers.test.mjs` は `formatJpy(` を直接呼ぶファイルの表を固定。`currencies-w03.test.mjs:189-` は「記号と数を直接つなぐ書き方が `format.ts`・`money-core.ts` の外に無い」を固定 |

### 1-4. 日付と時刻

| 場所 | 今の動き |
|---|---|
| 保存 | 記録の `created_at` は SQLite の `datetime('now')`（`src/db/schema.ts:144`）か JS の `new Date().toISOString()` を `YYYY-MM-DD HH:MM:SS` にした文字列（`db/queries/history.ts:246` ほか）。**どちらも UTC・時差の情報なし**。`entry_date`（`YYYY-MM-DD`・v6 で追加）は利用者が決める記録日で、保存の時は入れない（`history.ts:240` の型が除いている）。編集の関数 `updateEntryDate`（`history.ts:352`）はあるが、今の画面からは呼ばれていない |
| 日付キー | `src/utils/history-date-core.ts:53-57` `rowToDateKey`：`entry_date` があればそれ、無ければ `created_at`（UTC）を**見ている端末の今のタイムゾーン**の日付にする。分析（`analytics.tsx`）・カレンダー（`calendar/index.tsx`）が使う |
| 同じ規則の書き写し（5か所） | `(tabs)/history/index.tsx:41-55` `formatCardDate`（「今日 12:09」「昨日」「6月12日」）・`(tabs)/history/item-detail.tsx:27-41` `formatSavedAt`・`trip-records.tsx:34-44` `formatRecordDate`・`(tabs)/index.tsx:376-393`（ホームの「今日」の件数）・`(tabs)/analytics.tsx:179-186`（今日の購入の時刻）。どれも `created_at` に `Z` を付けて `new Date` し、`getHours()` などの端末の時刻で読む。規則は `rowToDateKey` と同じだが、関数は別々 |
| 時刻の文字 | 上の3か所（history/index・item-detail・analytics）が `` `${HH}:${MM}` `` を手で作る（**24時間に固定**）。Pro+ の予定は `lib/proplus/trip-events-core.ts:238-249` `formatEventTime`（`startsLocal.slice(11, 16)`。24時間） |
| 日付の文字 | 辞書の文型：`date.monthDayShort`（ja・en `{month}/{day}`・de `{day}.{month}.`・fr `{day}/{month}`）・`history.date.monthDay`・`itemDetail.savedAt.monthDay`・`date.yearMonth`・`date.yearMonthDayWeekday`・`date.monthDayWeekday`・`aiTranslation.quota.monthRenews`（`src/i18n/dict/ja.ts:290-292,323-325,359-371,1143`）。**並びは表示言語で決まり、地域では変わらない**（en は米国式の 月/日。英国・豪州・インドの人は `6/12` を12月6日と読む） |
| 旅行の期間 | `src/utils/trip-period-core.ts`（`date.monthDayShort` で `6/12 – 6/15`） |
| 今日 | 分析は `analytics.tsx:73` `useState(() => new Date())` で**画面を開いた時の日付に固定**（日付をまたいで開いたまま・時差のある所へ移った後も古い） |
| 暦 | 西暦だけ（タイ語は `FORMAT_LOCALE` を `th-TH-u-ca-gregory` にし、辞書も西暦の数を入れる） |

### 1-5. タイムゾーン

- 保存は UTC、表示と集計の「日」は**見ている端末の今のタイムゾーン**で切る。旅先で保存した記録を帰国後に見ると、日付と時刻が帰国後の時刻になる。例：ホノルルで 6/12 20:00 に保存 → `created_at` は `2026-06-13 06:00:00`（UTC）→ 東京で見ると **6/13 15:00**（カレンダーの日・履歴の見出し・分析の日ごとの棒・ホームの「今日」がすべて 6/13 側）。本書の作成時に Node の `Intl` で時刻を計算して確かめた（端末での挙動は【未確認】：総合監査 §1-7 と同じ）
- **旅行ごとの「1日ごと」の集計は、今のコードに無い**（`trip-stats.ts`・`budget-core.ts` に日ごとの関数は無い）。日ごとに見るのは、カレンダーの日・分析の月の日ごとの棒（`analytics-core.ts:118-140` `summarizePeriodSpending`）・ホームと分析の「今日」だけ。どれも同じ `rowToDateKey` の規則
- Pro+ の予定・リマインダーは別の規則：予定は「現地の壁時計（`YYYY-MM-DDTHH:mm`）＋ IANA のタイムゾーン」で持ち（`trip-events-core.ts:1-10`）、日ごとの見出しは予定の地の日付（`:221-236` `groupEventsByDay`）。端末のタイムゾーンと違う時は注記（`:251` `timeZoneNote`）。リマインダーの時刻は `proplus-reminders-core.ts:151` `reminderFireAt` が `localToDate` で絶対時刻にする。**本書はこの規則を変えない**（§2-10）
- 端末のタイムゾーンの読み方：`lib/proplus/device-services.ts:75-81` `deviceTimeZone()` は `Intl.DateTimeFormat().resolvedOptions().timeZone`

### 1-6. 週の始まり

- `calendar/index.tsx:79-98` `buildCalendar` は `new Date(year, month, 1).getDay()` を先頭の空きにする＝**日曜始まりに固定**
- 曜日の見出し：`calendar/index.tsx:311-323` が `WEEKDAY_SHORT_KEYS`（`src/i18n/weekday-keys.ts`。日曜が0）を順に並べ、**列の番号で**色を付ける（`i === 0` を日曜の色・`i === 6` を土曜の色）。週の始まりを変えると色がずれる
- 曜日の名前は辞書（`weekday.short.*`）。`Intl` は使っていない
- Pro+ の予定の画面（`proplus/schedule.tsx:23-27`）は日ごとの一覧で、週の表は無い

### 1-7. CSV

| 項目 | 今（`src/lib/csv-export-core.ts`・`csv-export-service.ts`・`app/data-management.tsx:117-160`） |
|---|---|
| 区切り | `,` 固定（`:29`）。引用の判定も `DELIMITER` の定数で行う（`:70`） |
| 数 | `String(value)`（`:80-83`）＝ `.` の小数・桁区切りなし。**1e-7 未満・1e21 以上は指数表記**（`1e-7`） |
| 日時 | 「保存日時」列は `created_at` の文字列そのまま（**UTC。見出しに UTC と書いていない**）。画面は端末の時刻で出すので、日本の利用者は CSV が9時間ずれて見える（既存の食い違い）。「記録日」列は `entry_date` |
| 見出し | 表示言語の辞書 `csv.header.*`（H-GX12。ja の出力は `csv-export-ja-bytes.test.mjs` がバイトで固定） |
| 文字コード・改行 | UTF-8・BOM 付き（`:41`）・CRLF（`:30`） |
| 欧州の Excel | 地域の区切りが `;`・小数点が `,` の Excel（ドイツ語など）で開くと、`,` 区切りの行が1列に入る・`12.5` が日付か文字になる、と言われている（**本書では確かめていない**。§8） |
| ファイル名 | `travel-rate-camera_旅行名_YYYY-MM-DD.csv`（端末の日付。`data-management.tsx:29-33`） |

### 1-8. 端末の地域の値（`expo-localization` 56.0.6。node_modules の型と iOS の実装で確かめた）

| 値 | どこから（iOS） | 本書での使い道 |
|---|---|---|
| `getLocales()[i].decimalSeparator`・`digitGroupingSeparator` | `Locale.current`（＝**地域の設定**。`LocalizationModule.swift` の `getLocales` で、一覧の**全要素が同じ** `userSettingsLocale` から入れる） | 小数点・桁区切り |
| `getLocales()[i].regionCode` | `Locale.current.region` | 日付の並び（英語だけ） |
| `getLocales()[i].languageTag` | 好みの言語の一覧の各要素 | 表示言語（既存） |
| `getCalendars()[0].firstWeekday` | `Locale.current.calendar.firstWeekday`（1＝日曜〜7＝土曜） | 週の始まり |
| `getCalendars()[0].uses24hourClock` | `DateFormatter.dateFormat(fromTemplate: "j", …, locale: Locale.current)` に `a` が無いか | 12・24時間 |
| `getCalendars()[0].timeZone` | `Locale.current.calendar.timeZone` | 使わない（今の `Date` の端末時刻のまま） |
| `addLocaleListener` | `NSLocale.currentLocaleDidChangeNotification`・`significantTimeChangeNotification` | 設定を変えた時に読み直す |
| Web | 小数点・桁区切りは `navigator` の言語から作る（地域ではない）。`firstWeekday` は `resolvedOptions().weekInfo` を読むが、そこには無いので実際は `null`（`build/ExpoLocalization.js:111-122`） | Web では地域の値を使わない（§2-15） |

既に使っている所：`src/i18n/device-locales.native.ts`（言語）・`src/i18n/device-currency.native.ts`（通貨）。どちらも `try` で包み、読めない時は空・`null`。

### 1-9. Hermes（React Native の JS エンジン）の `Intl`

| 項目 | わかったこと | 確かめ方 |
|---|---|---|
| 版 | `react-native/sdks/.hermesversion` = `hermes-v0.16.0`・`.hermesv1version` = `hermes-v250829098.0.10`。どちらを使う Build かは repo の設定からは決めていない | node_modules |
| `Intl` の範囲 | Hermes の文書（`doc/Features.md`・static_h の枝）：`Intl` は一部だけ（Apple は Foundation を呼ぶ）。`PluralRules`・`RelativeTimeFormat`・`formatRange` は欠けるか不完全で、使うと例外になり得る。既定の Build では `Intl` が無い、とも書いてある。**React Native が配る Hermes で `Intl` が有効かは本書では確かめていない** | Context7（`/meta/hermes`） |
| `Intl.NumberFormat#formatToParts` | **Apple では無い**（`lib/VM/JSLib/Intl.cpp` が `#ifndef __APPLE__` で外している） | Context7（Hermes のソース） |
| `Intl.DateTimeFormat#formatToParts`・`timeZone` | Apple でも登録される。Pro+ の `trip-events-core.ts:91-99` が既に使う | Context7・既存のコード |
| `toLocaleString('en-US', {…})` の端末での出力 | 公開中のアプリがこの関数で `¥1,980`・`$12.99` を出している以上は動いているはずだが、丸め（`$1.005 → $1.01` か）・`maximumSignificantDigits` は TEST_CHECKLIST #106・#114 付近で【未確認】のまま | TEST_CHECKLIST.md:1321-1384 |
| 引数なしの `toLocaleString()` | 端末の既定のロケールを使うかは【未確認】 | — |

**結論：本書は新しく `Intl` に頼らない**（§2-13）。数の区切りは今の `en-US` の出力の `,` と `.` を置き換える純粋関数で、日付の並び・曜日・午前午後は辞書で作る。

### 1-10. 世界公開で壊れる・不自然になる所（全体の一覧・重い順）

| 順 | 内容 | 重さ | 単位 |
|---|---|---|---|
| B1〜B3 | §1-1 | 誤保存・入力不能 | G1（貼り付けの書式は G2） |
| N1 | 英語の表示で、英国・豪州・インドなどの人が `6/12` を12月6日と読む（多言語の公開の後） | 読み違い | G6 |
| N2 | 旅先で保存した記録の日付・時刻が、帰国後に見ると帰国後の時刻になる | 読み違い（既存・日本の利用者にも） | G4（規則の固定）・H-GX18-4（直すかは Human） |
| N3 | 欧州の Excel で CSV が1列に入る・数が文字になる（【未確認】） | 使いにくい | G7 |
| N4 | CSV の保存日時が UTC で、画面の時刻と9時間ずれる（日本の利用者） | 既存の食い違い | H-GX18-3 |
| N5 | 金額の表示は `1,234.50` 固定なのに、G1 の後の入力欄は `1234,50`（「,」の地域） | 不自然 | G3 |
| N6 | カレンダー・レートの設定の例で、桁の数が他の画面とそろわない（`$12.5`）・端末の既定のロケール任せ | 不自然 | G3b |
| N7 | 週の始まりが日曜に固定（欧州・多くの国は月曜） | 不自然 | G5 |
| N8 | 時刻が24時間に固定（米国・韓国・台湾などの12時間の人） | 不自然 | G6 |
| N9 | 分析の「今日」が画面を開いた時のまま | 小さい不具合 | G4 |
| N10 | レートの入力例が `,` の地域でも `4.8` | 不自然 | G1 |
| N11 | CSV の数が小さい値で指数表記（`1e-7`） | 既存・まれ | G7（新しい形式だけ直す） |
| N12 | 通貨記号が常に前（`€12,50`。ドイツの値札は `12,50 €`） | 見た目の好み | H-GX18-1 |

---

## 2. 決め

項目ごとに「何に従うか・理由・退けた案」。AI が決めたものは決め、Human に回すものは §7 へ。

### 2-1. 表示言語と地域：項目ごとの従う先（総表）

| 項目 | 従う先 | 例（英語で使うドイツ在住の人） | 例（日本語で使う米国在住の人） |
|---|---|---|---|
| 画面の文言・曜日の名前・月日の文型（「6月12日」など語を含む形） | 表示言語（辞書） | 英語 | 日本語「6月12日」 |
| 数字だけの月日の並び（`6/12` か `12/6`） | 表示言語の辞書。**英語だけ地域で 月/日 ↔ 日/月 を切り替える**（§2-8） | `12/6` | 「6月12日」（ja は語で書くので変わらない） |
| 数の小数点・桁区切り（入力） | 地域（全員・フラグなし） | `1234,50` を受ける | `1234.50` |
| 数の小数点・桁区切り（表示） | 地域（`SHOW_REGIONAL_FORMATS` の後） | `$1.234,50` | `$1,234.50` |
| 通貨記号の位置 | 通貨の表（`placement`）。地域では変えない（§2-6・H-GX18-1 で確認） | `€12,50` | `€12.50` |
| 12・24時間 | 端末の設定（フラグの後） | 24時間 | 12時間（「午後3:05」） |
| 週の始まり | 端末の設定（フラグの後） | 月曜 | 日曜 |
| 暦・数字の字形 | 西暦・半角の数字に固定 | | |
| 日を切るタイムゾーン | 見ている端末の今のタイムゾーン（今のまま） | | |
| CSV の見出し | 表示言語（H-GX12 のまま） | 英語 | 日本語 |
| CSV の区切り・小数点 | 利用者の選択。選んでいない時は地域の小数点から（§2-12） | `;`・`,` | `,`・`.` |
| 日付・時刻の入力欄 | `YYYY-MM-DD`・24時間 `HH:MM` のまま（地域に依らない） | | |

理由（まとめ）：言葉は表示言語、数字の書き方と時計・暦の好みは地域、が iOS の設定の分け方（言語と地域が別の項目）と同じ。表示言語から地域を推測しない（H-GX10 の「表示言語と端末の数字の地域を混同しない」）。

### 2-2. 小数点の入力（T29 の本体）＝ 決め D1

- **端末の小数点 `D` を `getLocales()[0].decimalSeparator` から読み、全部の数値入力欄へ渡す**。規則は H-GX10 のまま（区切り1つ・桁区切りの形は `D'` と同じ記号の時だけ小数・違えば曖昧）。`.` と `,` のどちらも小数点として受ける（桁区切りの形でない時は記号に依らず小数：`12,5`・`12.5` とも 12.5）
- 読めない（module が無い Build・例外・`.` `,` 以外）時は `null`（今と同じ扱い）
- **全員に出す（公開フラグの後ろに置かない）**。理由：H-GX10 で Human が承認済みの規則の配線で、日本・米国の地域（`D = '.'`）では `null` と同じ動き（`D ?? '.'`）なので、今の利用者の入力結果は1つも変わらない
- 影響（正直に書く）：「,」の地域の既存の利用者が `4.825` を貼り付けると、今の 4.825 ではなく曖昧のエラーになる（その地域では `4.825` は 4825 とも読めるので、H-GX10 のとおり）
- 退けた案：表示言語から小数点を推測する（ドイツ語で日本の地域の人がいる。H-GX10 で否定済み）／`Intl.NumberFormat().format(1.1)` で調べる（Hermes の既定のロケールが地域を表すか【未確認】・`decimal-input.ts:165` の注記と同じ理由）

### 2-3. 「1,234」は 1234 か 1.234 か ＝ 決め D2（全部の場合の表）

規則（H-GX10 ＋ D3）：区切りが1つで桁区切りの形の時、

1. 区切り ≠ `D'` → **曖昧**（どの欄でも）
2. 区切り ＝ `D'` で、欄に小数の桁の上限 `m` があり（金額欄）、`m < 3` で、末尾の0を除いた小数の桁が `m` 以下 → **曖昧**（D3。今は値になる所）
3. 区切り ＝ `D'` で、上の2でない → 小数として読む（その後に今までどおり `tooManyDecimals` などの検査）

区切りが1つで桁区切りの形でない時（`12,5`・`0,075`・`1234,567`・`,5`・`0,500`）は、記号に依らず小数（今のまま）。

| 入力 | 端末の小数点 | レート欄（`m` なし） | 予算欄（`m` なし・0 を許す） | 2桁の通貨の金額欄（`m=2`） | 0桁の通貨の金額欄（`m=0`） |
|---|---|---|---|---|---|
| `1,234` | `.`・不明 | 曖昧 | 曖昧 | 曖昧 | 曖昧（文は「桁区切りを入れずに」） |
| `1,234` | `,` | 1.234 | 1.234 | `tooManyDecimals`（2桁まで） | `tooManyDecimals`（小数なし） |
| `1.234` | `.`・不明 | 1.234 | 1.234 | `tooManyDecimals` | `tooManyDecimals` |
| `1.234` | `,` | 曖昧 | 曖昧 | 曖昧 | 曖昧 |
| `15.000` | `.`・不明 | 15 | 15 | **曖昧（今は 15）** | **曖昧（今は 15・B1）** |
| `15.000` | `,` | 曖昧 | 曖昧 | 曖昧 | 曖昧 |
| `15,000` | `.`・不明 | 曖昧 | 曖昧 | 曖昧 | 曖昧 |
| `15,000` | `,` | 15 | 15 | **曖昧（今は 15）** | **曖昧（今は 15）** |
| `1.500` | `.`・不明 | 1.5 | 1.5 | **曖昧（今は 1.5）** | `tooManyDecimals` |
| `1.230` | `.`・不明 | 1.23 | 1.23 | **曖昧（今は 1.23）** | `tooManyDecimals` |
| `4,825` | `.`・不明 | 曖昧 | 曖昧 | 曖昧 | 曖昧 |
| `4,825` | `,` | **4.825（B3 の直し）** | 4.825 | `tooManyDecimals` | `tooManyDecimals` |
| `17.250` | `,` | **曖昧（B2 の直し。今は 17.25）** | 曖昧 | 曖昧 | 曖昧 |
| `12,50` | どれでも | 12.5 | 12.5 | 12.5 | `tooManyDecimals` |
| `12.5` | どれでも | 12.5 | 12.5 | 12.5 | `tooManyDecimals` |
| `1234,567` | どれでも | 1234.567 | 1234.567 | `tooManyDecimals` | `tooManyDecimals` |
| `0,500` | どれでも | 0.5 | 0.5 | 0.5 | `tooManyDecimals` |
| `1980` | どれでも | 1980 | 1980 | 1980 | 1980 |

- 通貨の小数の桁が効くのは、規則2（`m < 3` の金額欄で、3桁の小数が通貨の桁に収まって見えてしまう形を曖昧にする）と、その後の `tooManyDecimals` だけ。**3桁の通貨（`m=3`。初回は無い）では規則2は効かず、`D'` と同じ記号なら小数**
- **決め D3 は AI が決めた**：H-GX10 の「桁区切りとの区別が曖昧な入力は推測で変えず検証エラー」「誤保存を防ぐのが既定」の当てはめ（0桁の通貨で `15.000` を 15 と読むのは、15000 の可能性を推測で捨てている）。値を別の値に変える向きではなく、保存できたものをエラーにする向きだけなので、黙って別の数になる事故は増えない
- **D3 は日本の利用者の動きも変える**（D1 と違う点）：金額欄に「1〜999＋`.`＋末尾が0の小数ちょうど3桁」（`12.340`・`1.500`・`15.000`）を入れると、今は値になり、D3 の後は曖昧のエラーになる。iOS で**打つ**ことは今でもできない（`amountInputMaxLength`〈`decimal-input.ts:203-213`〉が、小数が通貨の桁に達した欄で次の1文字を止める）ので、影響は**貼り付け・OCR の候補・換算タブからの受け渡し**の時だけ（OCR と受け渡しは通貨の桁の文字列〈`12.34`〉を入れるので当たらない）。`amount-decimals.test.mjs:37`（`P('12.340', 2)` → 12.34）がこの変更で「曖昧」に変わる
- 独立検品に見てほしい点：D3 を H-GX10 の承認の範囲の当てはめとしてよいか。よくないと判断された時は、D3 だけを戻せるように G1 の中で別の手順・別の commit にする（§5）
- 予算欄（`parseBudgetInput`）は `m` を渡していない（今のまま）。予算欄は `number-pad` なので打てるのは整数だけで、上の表の予算欄の行は貼り付けの時だけ起きる
- 退けた案：0桁の通貨の欄では「桁区切りの形」を桁区切り（1234）として読む（`1,980` → 1980）。値の決め方が欄で変わり、H-GX10 の承認の範囲（「日本円の `1,980` を小数にしない」＝エラー）を変えるので AI では決めない。H-GX18-2 の副問いとして Human に置く

### 2-4. 貼り付けの書式（`1.234,56`・`1 234,56`・`1,234.56`）＝ 決め D4（Human の確認が要る）

今はどれも `invalid`（`decimal-input.test.mjs:117` が固定）。T29 の「貼り付け」を便利にするため、次の規則で受ける案を設計した（**H-GX10 の承認の範囲の外なので H-GX18-2 の承認の後に G2 で入れる**。承認が無くても G1 で T29 の合格の条件〈欧州の端末でレートを入力できる〉は満たす）。

1. 前後の空白を除く。全角の数字 `０`〜`９`・`．`・`，` を半角にする
2. 使ってよい文字：数字・`.`・`,`・空白の仲間（U+0020・U+00A0・U+202F・U+2009）・アポストロフィの仲間（U+0027・U+2019）。他は `invalid`
3. 区切りの数で分ける
   - 0個：整数
   - 1個で、空白かアポストロフィ：桁区切り（前が `1`〜`999`、後がちょうど3桁なら整数。違えば `invalid`）
   - 1個で、`.` か `,`：D2 の規則（今の H-GX10 のまま）
   - 2個以上：最後の区切りが `.` か `,` で、それより前の区切りが全部同じ別の記号 `g` → 最後が小数点。全部が同じ記号 `g` → 小数点なし（整数）。それ以外 → `invalid`
4. 小数点があれば、それが `D'` と違う時は `separatorMismatch`（新しいエラー。「この端末の小数点は「{decimal}」です」）
5. 小数点が無く、`g` が `D'` と同じ `.`・`,` の時は `separatorMismatch`（`1.234.567` を日本の端末で）
6. 整数の部分を `g` で割り、最初が `[1-9]\d{0,2}`・残りが全部ちょうど3桁でなければ `invalid`
7. その後は今の検査（17桁・`m`・レートは 0 より大きい）

| 入力 | 日本（`.`・`,`） | ドイツ（`,`・`.`） | スイス独語（`.`・`’`） | フランス（`,`・U+202F） |
|---|---|---|---|---|
| `1.234,56` | `separatorMismatch` | 1234.56 | `separatorMismatch` | 1234.56 |
| `1,234.56` | 1234.56 | `separatorMismatch` | 1234.56 | `separatorMismatch` |
| `1 234,56`（空白は U+202F でも U+0020 でも同じ） | `separatorMismatch` | 1234.56 | `separatorMismatch` | 1234.56 |
| `1 234.56` | 1234.56 | `separatorMismatch` | 1234.56 | `separatorMismatch` |
| `1’234.56` | 1234.56 | `separatorMismatch` | 1234.56 | `separatorMismatch` |
| `1,234,567` | 1234567 | `separatorMismatch` | 1234567 | `separatorMismatch` |
| `1.234.567` | `separatorMismatch` | 1234567 | `separatorMismatch` | 1234567 |
| `1 234` | 1234 | 1234 | 1234 | 1234 |
| `12 345 678` | 12345678 | 12345678 | 12345678 | 12345678 |
| `1 23`・`1,23,456`（インド式） | `invalid` | `invalid` | `invalid` | `invalid` |
| `1.234,5.6`・`1,2.3,4` | `invalid` | `invalid` | `invalid` | `invalid` |
| `１，９８０`（全角） | 曖昧（`1,980` と同じ） | レート 1.98・2桁の金額欄は曖昧（D3）・0桁は `tooManyDecimals` | 曖昧 | ドイツと同じ |
| `€12,50`・`12,50 €` | `invalid`（記号は読まない） | `invalid` | `invalid` | `invalid` |

- 性質：**読めた値は端末の地域に依らない**（地域が決めるのは「読むか、エラーか」だけ）。INV-GX18-04 のとおり機械で検査する
- 通貨記号・通貨コードは読まない（`¥` の付いた文字列を USD の欄に貼った時に、通貨の取り違えを黙って通さない）
- インド式の区切り（`1,23,456`）は受けない（3桁ごとでない区切りを受けると、`1,23` のような打ち間違いと区別できない）

### 2-5. 数値の表示（桁区切り・小数点）＝ 決め D5

- **表示の小数点と桁区切りは地域に合わせる**（`SHOW_REGIONAL_FORMATS` の後）。今の `en-US` の出力の `,` を地域の桁区切りに、`.` を地域の小数点に、**1文字ずつ置き換える純粋関数**（`applySeparators`）で作る。`Intl` には頼らない
- 地域の値の扱い（`normalizeSeparators`）：小数点は `.` か `,` だけを使う。桁区切りは `,`・`.`・空白の仲間・アポストロフィの仲間だけ（U+0020 は改行しない U+00A0 にする）。小数点が読めなければ全体を既定（`.`・`,`）に、桁区切りが読めない・小数点と同じなら小数点から決める（`.` → `,`・`,` → `.`）
- **既定の地域書式（日本・米国など）では1文字も変わらない**：置き換えが恒等写像になるので、`currencies-golden.json` の出力のまま（INV-GX18-03）
- 記号の位置・記号と数の間の空白は今のまま（`joinSymbolAndAmount`）。数の部分だけを置き換える（記号の `CHF`・`Rp`・`zł` の文字には触れない）
- 再現しないもの（受け入れる限界）：インドの 1,23,456 の区切り（`digitGroupingSeparator` は1文字なので位置は分からない）・スペイン語の「4桁は区切らない」（`1234,50`。CLDR の最小の区切りの桁）。どちらも3桁ごとに区切る（`1.234,50`）
- H-X12（4）との関係：H-X12 は「区切りは英語式の `,` に固定（GX-18 で扱う）」。本書の区切りは**表示だけ**で、保存する値・CSV の既定の形は変えないので、H-X12 の「公開すると変えられない」（保存済みの金額の意味）には当たらない。ただし利用者が見慣れる物なので、出す時期は H-GX18-5
- 退けた案：`Intl.NumberFormat(地域, {style:'currency'})` に任せる（Hermes の `Intl` の対応と出力が【未確認】・Node のテストと端末で結果が変わる・記号が `US$` などに揺れて world-data §2-5 の「記号は表で一意」を壊す）／表示言語で区切りを決める（ドイツ語で日本の地域の人に `1.234` を出す）／区切りは今のまま全員 `en-US`（T39「地域の設定に従って表示される」を満たさない・G1 の入力欄と表示が食い違う）

### 2-6. 通貨記号の位置 ＝ 決め D6（Human の確認が要る：H-GX18-1）

- 推奨：**通貨の表の位置のまま（地域で変えない）**。同じ通貨はどの画面・どの地域でも同じ見た目（world-data §2-5 の規則1「記号は表で一意」と同じ考え）。H-X12（2）の推奨（VND も前のまま）とも合う
- 見た目の好みで、公開の後に変えると利用者が見慣れた形が変わるので、Human が決める。本書の単位は推奨のままで作る。「地域に合わせる」を選んだ時は §9 の G8 を足す

### 2-7. 日付の形 ＝ 決め D7

- 文型（語順・語・括弧）は表示言語の辞書のまま（GX-17 の `date.*`）
- **英語だけ、地域で 月/日 と 日/月 を切り替える**。他の12言語は辞書の並びのまま（その言語の主な地域と同じ並びに作ってある：de・fr・es・it・pt・id・vi・th は 日/月、ja・ko・zh は 年/月/日 か 月/日）
- 英語で「月/日」のままにする地域（`MONTH_FIRST_REGIONS`）：`US`・`PR`・`VI`・`UM`・`AS`・`GU`・`MP`・`MH`・`FM`・`PW`・`PH`・`CA`・`JP`・`KR`・`CN`・`TW`。**地域が読めない時も 月/日（今のまま）**。それ以外の地域（`GB`・`IE`・`AU`・`NZ`・`IN`・`SG`・`ZA`・`DE` ほか）は 日/月
  - `CA` を 月/日 にした理由：カナダは公式に 年-月-日 で、英語の 日/月 と 月/日 が混在する。今の表示を変えない方を選んだ
  - `JP`・`KR`・`CN`・`TW` を 月/日 にした理由：その地域の短い日付は 月/日 の順（年/月/日）で、`6/12` を6月12日と読む
- 切り替える辞書キーは7つ（§4-6 の `DATE_ORDER_KEY_ALIASES`）。英語以外の言語の値は元のキーと同じ文字列にする（検査で固定）
- 暦は西暦・数字は半角に固定（和暦・仏暦・アラビア数字の字形は使わない）。理由：辞書が西暦の数を入れる作り（タイ語の仏暦を避けた GX-17 と同じ）
- 退けた案：`Intl.DateTimeFormat(言語-地域)` で日付を作る（Hermes の対応が【未確認】・辞書の文型と二重になる）／全言語に地域ごとの辞書を持つ（13言語×地域で数が増えすぎる。英語以外は主な地域と並びが同じ）

### 2-8. 12・24時間 ＝ 決め D8

- 端末の設定（`uses24hourClock`）に従う（フラグの後）。`false` の時だけ12時間。`null`・読めない時は24時間（今のまま）
- 24時間の形は今の `HH:MM`（0で埋める）のまま。12時間は辞書 `time.h12`（例：en `{hour}:{minute} {period}`・ja `{period}{hour}:{minute}`）と `time.period.am`・`time.period.pm`
- 時は ja だけ0〜11（「午前0:30」）、他は1〜12（`12:30 AM`）。iOS の日本語の12時間表示に合わせた（ja の 0〜11 の慣習は【未確認】の実機確認 §8 に入れる）
- 当てる所：記録の時刻（履歴のカード・記録の詳細・分析の今日の購入）・Pro+ の予定の時刻（`formatEventTime`）。**入力欄（Pro+ の予定の `HH:MM`）は24時間のまま**（打つ形と読み方が1つ）
- 日本の利用者：日本の地域の既定は24時間なので変わらない。12時間に設定した人だけ「午後3:05」になる（設定に従う）

### 2-9. タイムゾーンと「日」の切り方 ＝ 決め D9

- **保存は今のまま変えない**（`created_at` は UTC・`entry_date` は入れない）
- **表示と集計の「日」は、見ている端末の今のタイムゾーンで切る（今の規則のまま）**。全画面（履歴・記録の詳細・旅行の記録一覧・カレンダー・分析・ホームの今日）で同じ1つの純粋関数（§4-7。`history-date-core.ts` に足す）を通す
- 理由：旅先の時刻で日を固定するには、保存の時に時差を記録する必要がある（`entry_date` を保存の時に入れる＝保存処理の変更、または列を足す＝DB の変更）。どちらも AGENTS.md の保護領域なので Human の判断（H-GX18-4）。それまでは今の規則を関数とテストで固定し、どの画面でも同じ日に出ることを保証する
- 分析の「今日」は画面に戻った時（フォーカス）に読み直す（N9 の直し）
- Pro+ の予定・リマインダーは今の規則（予定の地の壁時計＋タイムゾーン）のまま。**記録は「見ている端末の日」、予定は「予定の地の日」**で、別の画面・別のデータなので食い違いとは扱わない。予定の時刻の文字は D8 の12・24時間に従う
- 夏時間：日付キーは `Date` の端末の時刻で作るので、夏時間の切り替えの前後でも日付は正しい（`shiftDateKey` は正午で計算・`history-date-core.ts:107-110`）。テストで固定する（§6-4）

### 2-10. 週の始まり ＝ 決め D10

- 端末の設定（`getCalendars()[0].firstWeekday`。1＝日曜〜7＝土曜）に従う（フラグの後）。読めない・範囲外は日曜（今のまま）
- 土曜始まり（中東の一部）も同じ関数で扱う（13言語には無いが地域にはある）
- 曜日の色は**曜日で**付ける（日曜＝日曜の色・土曜＝土曜の色。列の番号ではない）
- 日本の利用者：日本の地域の既定は日曜なので変わらない

### 2-11. 日付・時刻の入力欄 ＝ 決め D11

- 旅行の期間（`YYYY-MM-DD`）・Pro+ の予定（`YYYY-MM-DD`・`HH:MM`）は今の形のまま。理由：地域に依らず1つの読み方しかない（`06/12` のような曖昧さが無い）。日付を選ぶ部品（カレンダーの選択）にするかは画面の設計（UX-01）

### 2-12. CSV ＝ 決め D12

- 形式を2つにする：
  - **`comma`（今の形）**：区切り `,`・小数点 `.`。今とバイトで同じ
  - **`semicolon`（欧州の Excel 向け）**：区切り `;`・小数点 `,`・指数表記を展開（`0,0000001`）
- 共通：BOM 付き UTF-8・CRLF・見出しは表示言語（H-GX12）・日時は今の文字列のまま（保存日時＝UTC の `YYYY-MM-DD HH:MM:SS`・記録日＝`YYYY-MM-DD`）・数に桁区切りを付けない
- どちらにするか：利用者が書き出しの画面で選べる（選択は端末の kv に保存・DB ではない）。**選んでいない時は地域の小数点が `,` なら `semicolon`、それ以外（`.`・不明）は `comma`**。選ぶ画面と地域からの既定は `SHOW_REGIONAL_FORMATS` の後（それまでは常に `comma`）
- 日本の利用者：地域の小数点が `.` なので `comma`＝今と同じバイト（INV-GX18-06）
- 退けた案：地域だけで決めて選ばせない（Google スプレッドシートや別の国の人へ送る時に困る）／先頭に `sep=;` の行を入れる（BOM と一緒の時の Excel の動きが【未確認】で、BOM が効かなくなると日本語が文字化けすると言われている）／`.xlsx` を書き出す（依存が増える）／タブ区切り（Excel の自動の開き方が環境で違う）
- 保存日時が UTC のまま（N4）は、日本の利用者の CSV を変えるので AI では直さない（H-GX18-3）

### 2-13. `Intl` を新しく使わない ＝ 決め D13

- 数の区切り：`en-US` の出力の置き換え（D5）。日付・曜日・午前午後：辞書。週・12時間・区切り：`expo-localization` の値
- 理由：Hermes の `Intl` は一部だけで、端末での出力が【未確認】（§1-9）。Node（V8 の完全な ICU）のテストと端末の結果が分かれない形にする
- `FORMAT_LOCALE`・`getFormatLocale()` は本書では使わない（消すかは GX-17 の担当の判断。本書の単位では触らない）

### 2-14. 公開フラグ ＝ 決め D14

- `src/config/feature-flags.ts` に `SHOW_REGIONAL_FORMATS = false` を足す。効くのは `SHOW_REGIONAL_FORMATS || DEV_MULTILINGUAL_PREVIEW`（開発の Build では地域の書式を見られる）
- フラグの後ろ：数値の表示（G3・G3b）・週の始まり（G5）・日付の並びと12時間（G6）・CSV の選択と地域からの既定（G7）
- 全員に出す：入力（G1・G2）・記録の日時の関数の一本化（G4。見た目は変わらない。分析の「今日」の読み直しだけ直る）
- `true` にする時期：`SHOW_MULTILINGUAL_UI` と同じ時（H-GX18-5）。理由：日本語の画面だけの今の公開版では、地域の書式の恩恵を受けるのは海外在住の日本語の利用者だけで、確認（§8）を多言語の確認と一緒にできる

### 2-15. 端末の値の読み方 ＝ 決め D15

- `getLocales()[0]` と `getCalendars()[0]` を、**起動の時に1回**と、`addLocaleListener`（地域の設定が変わった通知）の時に読み直す。読んだ値は1か所（`src/i18n/region-format.ts` の store）に置く
- 読めない（module が無い・例外）時は `null`＝既定の地域書式
- Web は読まない（既定の地域書式）。理由：Web の `getLocales` の小数点は言語から作った値で地域ではない・`firstWeekday` は実際は `null`（§1-8）・Web は世界公開の主な対象ではない

---

## 3. 不変条件（INV-GX18-xx）

| 番号 | 不変条件 | 守り方（テスト・検査） |
|---|---|---|
| INV-GX18-01 | 保存済みの記録の金額・換算額・保存時レート・`created_at`・`entry_date` を GX-18 のコードは書き換えない。表示の丸め・区切りは表示だけ | GX-18 で足すファイルは `src/db/queries/` の書き込みの関数を import しない（静的テスト）。各単位の差分に `src/db/` の変更が無いこと（検品で `git diff --stat`） |
| INV-GX18-02 | DB の表・列・migration・SQL を変えない | `src/db/` に差分が無い（検品）。変えたくなった時は §7 の H-GX18-4 のように Human の項目に分ける |
| INV-GX18-03 | **既定の地域書式（フラグが無効・地域が読めない・日本の利用者〈地域 JP・設定を変えていない〉）では、表示と CSV は HEAD と1文字も同じ** | `currencies-golden.json` の比較がそのまま通る／既定の書式で、新しい書式の関数の出力が HEAD の関数の出力と同じ（金額・レート・軸・日付の文型・時刻・カレンダーの格子・CSV のバイト）。§6-2 |
| INV-GX18-04 | **入力の解析は、同じ文字列を地域によって黙って別の数に読まない**：どの文字列 `s`、どの2つの端末の設定 A・B でも、A と B の両方で読めたなら値は `Object.is` で同じ | 文字の組み合わせを全部作る検査（§6-1-3） |
| INV-GX18-05 | 端末の小数点が `.`・不明の時、HEAD の `parseNumberInput` が読めた文字列は、D3 の場合（§2-3 規則2）を除き同じ値。D3 の場合はエラーになる（別の値にはならない） | 長さ6までの全組で HEAD の式と比べる（既存の `decimal-input.test.mjs` の回帰の検査を広げる） |
| INV-GX18-06 | CSV の `comma` 形式は HEAD とバイトで同じ。フラグが無効・地域の小数点が `.`・不明の時の既定は `comma` | `csv-export-ja-bytes.test.mjs` がそのまま通る／`resolveCsvFormat` の表のテスト |
| INV-GX18-07 | 入力欄の初期値（保存済みの値・アプリが書く値）は、端末の小数点で書いても読み戻すと同じ値 | `formatNumberForInput`・`localizeNumberText` の往復のテスト（既存）を `,` で広げる |
| INV-GX18-08 | Pro+ の予定・リマインダーの保存の形と、時刻の計算（`localToDate`・`reminderFireAt`）を変えない。変えるのは時刻の文字だけ | `proplus-*.test.mjs` がそのまま通る |
| INV-GX18-09 | OCR の価格の解析（`extract-prices.ts`）を変えない | 差分が無い（検品） |
| INV-GX18-10 | 記録の日付キーの規則（`entry_date` を優先・無ければ `created_at` を見ている端末のタイムゾーンの日付へ）を変えない。全画面が同じ関数を通る | HEAD の `rowToDateKey` と新しい関数を、複数のタイムゾーン（子プロセスの `TZ`）で比べる（§6-4）／画面が `created_at` を自分で `new Date` しない（静的テスト） |

---

## 4. 純粋関数の設計

方針：端末の値は引数で受け取る。react-native・expo・辞書の値を import しない（型の import は可）。日本語の文字列をコードに置かない（`ja-literals` の検査）。

### 4-1. 端末の値を読む純粋関数（`src/i18n/device-locale-core.ts` に足す）

```ts
export type DeviceLocale = {
  languageTag?: string | null;
  decimalSeparator?: string | null;
  digitGroupingSeparator?: string | null; // 足す
  regionCode?: string | null;             // 足す
  currencyCode?: string | null;
};
export type DeviceCalendar = {
  firstWeekday?: number | null;     // 1=日曜 … 7=土曜（expo の Weekday）
  uses24hourClock?: boolean | null;
  timeZone?: string | null;
};

/** 先頭の地域の桁区切り。文字列で長さ1の時だけ返す。それ以外は null */
export function groupingSeparatorFromLocales(locales: readonly (DeviceLocale | null | undefined)[] | null | undefined): string | null;
/** 先頭の地域のコード。英字2文字を大文字にして返す。それ以外は null */
export function regionCodeFromLocales(locales: …): string | null;
/** 暦の設定。firstWeekday は 1〜7 の整数だけ・uses24hourClock は boolean だけ・他は null */
export function calendarPrefsFromCalendars(calendars: readonly (DeviceCalendar | null | undefined)[] | null | undefined):
  { firstWeekday: 1 | 2 | 3 | 4 | 5 | 6 | 7 | null; uses24hourClock: boolean | null };
```

| 関数 | 入力 | 出力 |
|---|---|---|
| `groupingSeparatorFromLocales` | `[{digitGroupingSeparator: '.'}]` | `'.'` |
| | `[{digitGroupingSeparator: ' '}]` | `' '` |
| | `[{digitGroupingSeparator: ''}]`・`[{digitGroupingSeparator: ',,'}]`・`[{}]`・`[]`・`null`・`[null]` | `null` |
| `regionCodeFromLocales` | `[{regionCode: 'de'}]` | `'DE'` |
| | `[{regionCode: ' US '}]` | `'US'` |
| | `[{regionCode: '419'}]`・`[{regionCode: ''}]`・`[{regionCode: null}]`・`[]`・`null` | `null` |
| `calendarPrefsFromCalendars` | `[{firstWeekday: 2, uses24hourClock: true}]` | `{firstWeekday: 2, uses24hourClock: true}` |
| | `[{firstWeekday: 0}]`・`8`・`1.5`・`'2'` | `firstWeekday: null` |
| | `[{uses24hourClock: 'true'}]` | `uses24hourClock: null` |
| | `[]`・`null`・`[null]` | 両方 `null` |

既存の `decimalSeparatorFromLocales`（`.`・`,` だけ・他は `null`）はそのまま使う。

### 4-2. 端末の値を読む所（新しいファイル。純粋ではない）

| ファイル | 中身 |
|---|---|
| `src/i18n/device-number-format.ts`（Web と Node） | `export function deviceDecimalSeparator(): DecimalSeparator \| null { return null; }`・`export function deviceGroupingSeparator(): string \| null { return null; }` |
| `src/i18n/device-number-format.native.ts`（iOS・Android） | `getLocales()` を `try` で包んで読み、`decimalSeparatorFromLocales`・`groupingSeparatorFromLocales` で返す。読んだ値はモジュールの変数に置き、`addLocaleListener` で消して次に読み直す（毎回の描画で native を呼ばない）。listener の登録も `try` で包む。例外の時は `null` |
| `src/i18n/region-format-device.ts`（Web と Node）／`.native.ts` | `readDeviceLocales(): DeviceLocale[]`・`readDeviceCalendars(): DeviceCalendar[]`・`onDeviceLocaleChange(cb): () => void`（Web と Node は空の配列・何もしない） |
| `src/i18n/region-format.ts` | zustand の store。`format: RegionFormat`（§4-3）。起動の時（モジュールの読み込みの時）に `resolveRegionFormat({ enabled: REGIONAL_FORMATS, locales: readDeviceLocales(), calendars: readDeviceCalendars() })`。`onDeviceLocaleChange` で同じ計算をやり直して `set`。値が変わるたびに `setDisplaySeparators(format.separators)`（§4-5）を呼ぶ。`useRegionFormat()`（画面用）・`getRegionFormat()`（画面の外）を export |

`decimal-input.ts` の `deviceDecimalSeparator` は消す（純粋なファイルに端末の値の読み取りを置かない）。画面は `@/i18n/device-number-format` から import する。

**import の向き（循環を作らない）**：`src/i18n/index.ts` → `src/i18n/region-format.ts` → `src/utils/format.ts`・`src/utils/region-format-core.ts`・`src/i18n/region-format-device(.native).ts`・`src/config/feature-flags.ts` の一方向。`region-format.ts`・`region-format-core.ts`・`locale-date-core.ts` は `@/i18n`（`src/i18n/index.ts`）を**値で import しない**（型だけは可）。日付の並び（§4-6）は、`i18n/index.ts` が `region-format.ts` の store を読んで決める（store の側から i18n へは押し込まない）。

### 4-3. 地域の書式の型と解決（`src/utils/region-format-core.ts`・新規・純粋）

```ts
export type DecimalChar = '.' | ',';
export type NumberSeparators = { decimal: DecimalChar; grouping: string };
export type Weekday0 = 0 | 1 | 2 | 3 | 4 | 5 | 6; // 0=日曜（Date#getDay と同じ）
export type RegionFormat = {
  separators: NumberSeparators;
  regionCode: string | null;
  clock: '24h' | '12h';
  firstWeekday: Weekday0;
};
export const DEFAULT_SEPARATORS: NumberSeparators = { decimal: '.', grouping: ',' };
export const DEFAULT_REGION_FORMAT: RegionFormat = { separators: DEFAULT_SEPARATORS, regionCode: null, clock: '24h', firstWeekday: 0 };

export function normalizeSeparators(decimal: unknown, grouping: unknown): NumberSeparators;
export function applySeparators(numberText: string, sep: NumberSeparators): string;
export function normalizeFirstWeekday(v: unknown): Weekday0;
export function resolveRegionFormat(input: { enabled: boolean; locales: readonly DeviceLocale[] | null; calendars: readonly DeviceCalendar[] | null }): RegionFormat;
```

`DeviceLocale`・`DeviceCalendar` は `device-locale-core.ts` から型だけ import する。

**`normalizeSeparators(decimal, grouping)`**（許す桁区切り `GROUPING_CHARS` ＝ `,`・`.`・U+0020・U+00A0・U+202F・U+2009・U+0027・U+2019）

| decimal | grouping | 結果 |
|---|---|---|
| `null`・`undefined`・`''`・`'٫'`・その他 | 何でも | `{'.', ','}`（既定） |
| `'.'` | `','` | `{'.', ','}` |
| `','` | `'.'` | `{',', '.'}` |
| `','` | `' '` | `{',', ' '}` |
| `','` | `' '` | `{',', ' '}` |
| `','` | `' '`（U+0020） | `{',', ' '}`（改行しない空白にする） |
| `'.'` | `'’'` | `{'.', '’'}` |
| `'.'` | `"'"` | `{'.', "'"}` |
| `','` | `','`（小数点と同じ） | `{',', '.'}` |
| `'.'` | `'.'` | `{'.', ','}` |
| `'.'` | `null`・`''`・`'٬'`・2文字以上 | `{'.', ','}` |
| `','` | `null`・`''`・`'٬'` | `{',', '.'}` |

**`applySeparators(numberText, sep)`**：`numberText` の `,` を `sep.grouping` に、`.` を `sep.decimal` に1文字ずつ置き換える（1回の走査。`,` → `.` → `,` のような二重の置き換えをしない）。他の文字（数字・`-`）はそのまま。**呼ぶ側は数の部分だけを渡す**（記号を含めない）。

| numberText | sep | 結果 |
|---|---|---|
| `1,234.56` | 既定 | `1,234.56`（同じ文字列） |
| `1,234.56` | `{',', '.'}` | `1.234,56` |
| `1,234.56` | `{',', ' '}` | `1 234,56` |
| `1,234.56` | `{'.', '’'}` | `1’234.56` |
| `152.50` | `{',', '.'}` | `152,50` |
| `0.0062` | `{',', '.'}` | `0,0062` |
| `1,980` | `{',', '.'}` | `1.980` |
| `1980` | 何でも | `1980` |
| `''` | 何でも | `''` |

**`normalizeFirstWeekday(v)`**：1〜7 の整数 → `v - 1`（1→0 日曜・2→1 月曜・7→6 土曜）。それ以外（`null`・0・8・1.5・`'2'`）→ 0。

**`resolveRegionFormat({ enabled, locales, calendars })`**

| 条件 | 結果 |
|---|---|
| `enabled === false` | `DEFAULT_REGION_FORMAT`（端末の値を見ない） |
| `enabled`・`locales` が `null`・空 | `separators` と `regionCode` は既定 |
| `enabled`・`locales[0] = {decimalSeparator: ',', digitGroupingSeparator: '.', regionCode: 'DE'}` | `separators {',', '.'}`・`regionCode 'DE'` |
| `calendars[0].uses24hourClock === false` | `clock '12h'` |
| `uses24hourClock` が `true`・`null`・無い | `clock '24h'` |
| `calendars[0].firstWeekday = 2` | `firstWeekday 1` |
| `firstWeekday` が無い・不正 | `firstWeekday 0` |

### 4-4. 数値の入力（`src/utils/decimal-input.ts` を広げる・純粋のまま）

```ts
export type NumberInputError = 'empty' | 'invalid' | 'ambiguous' | 'negative' | 'tooPrecise' | 'nonPositive' | 'tooManyDecimals'
  | 'separatorMismatch'; // G2 で足す
export function parseNumberInput(text: string, options: {
  kind: NumberInputKind;
  decimalSeparator: DecimalSeparator | null;
  maxFractionDigits?: number;
}): NumberInputResult;
```

- G1：D3（§2-3 規則2）を `:85-87` の判定の後に足す：`groupingShape && sep === (decimalSeparator ?? '.') && maxFractionDigits != null && maxFractionDigits < 3 && fracPart.replace(/0+$/, '').length <= maxFractionDigits` → `{ ok: false, error: 'ambiguous' }`
- G2（H-GX18-2 の後）：§2-4 の規則。`separatorMismatch` の結果は `{ ok: false, error: 'separatorMismatch', decimalSeparator: DecimalSeparator }`（エラーの文に使う）。`groupingSeparator` の引数は**要らない**（§2-4 の規則は端末の桁区切りを使わない。どの桁区切りでも、小数点と違えば受ける）
- 入出力の表：§2-3（G1）・§2-4（G2）。`acceptAmountTextChange`・`amountInputMaxLength`・`parseEditAmountText`・`parseBudgetInput` は `parseNumberInput` を通すので、規則は自動で同じになる
- `numberInputErrorMessage`（`src/components/number-input-error.tsx:12-39`）：G2 で `separatorMismatch` の分岐を足す（`t('numberInput.error.separatorMismatch', { decimal })`）

### 4-5. 数値の表示（`money-core.ts`・`format.ts`・`analytics-core.ts` を広げる）

- `money-core.ts`：`formatMoney(amount, code, separators = DEFAULT_SEPARATORS)`・`formatRateNumber(rate, separators = DEFAULT_SEPARATORS)`・`describeRate(local, home, rate, direction = 'readable', separators = DEFAULT_SEPARATORS)`。中で `toLocaleString(GROUPING_LOCALE, …)` の結果（数の部分だけ）に `applySeparators` を当ててから `joinSymbolAndAmount`。`describeRate` は `formatRateNumber` に渡す
- `analytics-core.ts:290-321`：**このファイルは値の import を持たない規律**（冒頭のコメント：`history-date-core.ts`・`categories.ts` と同じ）なので、`region-format-core` を import しない。`formatAxisLabels(axisMax, units, mapNumber: (numberText: string) => string = (s) => s)` と、数の部分を写す関数を引数で受ける。`formatAxisValue` の数の部分（`withThousandsSeparator(…)` と `.${frac}`・`amount.toPrecision(3)` の数）に当てる。`¥` と単位（万・K）には当てない。呼ぶ `format.ts` が `(s) => applySeparators(s, displaySeparators)` を渡す
- `money-core.ts` は既に値の import（`@/constants/currencies`）を持つので、`@/utils/region-format-core` の `applySeparators`・`DEFAULT_SEPARATORS` を import してよい
- `format.ts`：モジュールの変数 `let displaySeparators = DEFAULT_SEPARATORS` と `setDisplaySeparators(sep)`・`getDisplaySeparators()` を足す。`formatJpy`・`formatForeign`・`formatRate`・`formatHomeAmount`・`formatTripRate`・`formatShortRate`・`formatManualRate`・`formatAxisLabelsForHome` は、数の部分に `displaySeparators` を当てる（`money-core` には引数で渡す）
  - `formatShortRate`・`formatManualRate` の円の旅行の形 `` `¥${rate}` `` は、`String(rate)` に当てる（`¥152.5` → `¥152,5`）。指数表記（`1e-7`）はそのまま（`.` が無いので変わらない。今もこの形）
- 画面（27ファイル）は変えない（全部 `format.ts` の関数を通っている：`grep` で確かめた）。`setDisplaySeparators` を呼ぶのは `region-format.ts` だけ
- テストで `setDisplaySeparators` を使ったら、終わりに `DEFAULT_SEPARATORS` に戻す（`test.afterEach`）

入出力（`SHOW_REGIONAL_FORMATS` の後・ドイツの地域 `{',', '.'}`）

| 呼び出し | 既定の地域書式 | ドイツ | スイス独語 `{'.', '’'}` | フランス `{',', U+202F}` |
|---|---|---|---|---|
| `formatJpy(1980)` | `¥1,980` | `¥1.980` | `¥1’980` | `¥1 980` |
| `formatForeign(1234.5, 'USD')` | `$1,234.50` | `$1.234,50` | `$1’234.50` | `$1 234,50` |
| `formatMoney(12.5, 'CHF')` | `CHF 12.50`（間は U+00A0） | `CHF 12,50` | `CHF 12.50` | `CHF 12,50` |
| `formatMoney(1234, 'PLN')` | `1,234.00 zł` | `1.234,00 zł` | `1’234.00 zł` | `1 234,00 zł` |
| `formatRate(152.5, 'USD')` | `1 USD = ¥152.50` | `1 USD = ¥152,50` | `1 USD = ¥152.50` | `1 USD = ¥152,50` |
| `describeRate('USD','KRW',1370.25).text` | `1 USD = 1,370.25 KRW` | `1 USD = 1.370,25 KRW` | `1 USD = 1’370.25 KRW` | `1 USD = 1 370,25 KRW` |
| `formatShortRate(152.5, 'USD', 'JPY')` | `¥152.5` | `¥152,5` | `¥152.5` | `¥152,5` |
| `formatAxisLabels(150000)` | `¥15万`/`¥7.5万`/`¥0` | `¥15万`/`¥7,5万`/`¥0` | 同 既定 | `¥15万`/`¥7,5万`/`¥0` |

（フランスの列の空白は U+202F。どちらの空白を iOS が返すかは【未確認】§8）

### 4-6. 日付・時刻・週（`src/utils/locale-date-core.ts`・新規・純粋）

```ts
import type { AppLanguage, MessageKey, TypedTranslator } from '@/i18n'; // 型だけ
import type { Weekday0 } from './region-format-core';

export type DateOrder = 'default' | 'dmy';
export const MONTH_FIRST_REGIONS: ReadonlySet<string>; // §2-7 の16地域
export function dateOrderOf(language: AppLanguage, regionCode: string | null): DateOrder;
export const DATE_ORDER_KEY_ALIASES: Readonly<Record<string, MessageKey>>;
export function resolveDateKey(key: MessageKey, order: DateOrder): MessageKey;

export function formatClockTime(hours: number, minutes: number, clock: '24h' | '12h', language: AppLanguage, t: TypedTranslator): string;

export type MonthCell = { day: number; dateKey: string; inMonth: boolean; weekday: Weekday0 };
export function weekdayColumns(firstWeekday: Weekday0): Weekday0[];
export function buildMonthGrid(year: number, month1: number, firstWeekday: Weekday0): MonthCell[];
```

**`dateOrderOf(language, regionCode)`**

| language | regionCode | 結果 |
|---|---|---|
| `en` 以外 | 何でも | `default` |
| `en` | `null` | `default` |
| `en` | `US`・`CA`・`PH`・`JP`・`KR`・`CN`・`TW`・`PR`・`VI`・`UM`・`AS`・`GU`・`MP`・`MH`・`FM`・`PW` | `default` |
| `en` | `GB`・`IE`・`AU`・`NZ`・`IN`・`SG`・`ZA`・`DE`・`FR`・`HK`・その他すべて | `dmy` |

**`DATE_ORDER_KEY_ALIASES`**（`dmy` の時だけ置き換える。辞書キーは G6 で13言語に足す）

| 元のキー | `dmy` のキー | en の `dmy` の値 | en の元の値（参考） |
|---|---|---|---|
| `date.monthDayShort` | `date.dmy.monthDayShort` | `{day}/{month}` | `{month}/{day}` |
| `date.monthDayWeekday` | `date.dmy.monthDayWeekday` | `{weekday}, {day}/{month}` | `{weekday}, {month}/{day}` |
| `date.yearMonthDayWeekday` | `date.dmy.yearMonthDayWeekday` | `{weekday}, {day}/{month}/{year}` | `{weekday}, {year}/{month}/{day}` |
| `date.yearMonth` | `date.dmy.yearMonth` | `{month}/{year}` | `{year}/{month}` |
| `history.date.monthDay` | `date.dmy.historyMonthDay` | `{day}/{month}` | `{month}/{day}` |
| `itemDetail.savedAt.monthDay` | `date.dmy.savedAtMonthDay` | `{day}/{month} {time}` | `{month}/{day} {time}` |
| `aiTranslation.quota.monthRenews` | `date.dmy.quotaMonthRenews` | `Remaining this month: {parts} (renews {day}/{month})` | `… (renews {month}/{day})` |

- en 以外の12言語の `date.dmy.*` の値は、元のキーの値と同じ文字列（G6 のテストで固定。`dateOrderOf` は en 以外で `dmy` を返さないので使われないが、`i18n-dict.test.mjs` が全言語に同じキーを求めるため）
- `resolveDateKey(key, 'default')` は `key`。`resolveDateKey(key, 'dmy')` は表にあれば置き換え、無ければ `key`
- **配線は翻訳関数の中で行う**（画面を変えない）：`src/i18n/i18n-core.ts` の `createTranslator(dicts, language, keyAlias?)`・`translate(…)` の前に `keyAlias` で置き換える。`src/i18n/index.ts` の `translatorFor(language)` を `translatorFor(language, order)` にし、キャッシュのキーを `` `${language}|${order}` `` に。`useT()` は表示言語と `useRegionFormat()` の `regionCode` から `dateOrderOf` を出して選ぶ。`getT()`・`getTranslatorFor(language)` も同じ（`getSourceT()` は ja なので変わらない）

**`formatClockTime(hours, minutes, clock, language, t)`**

| 入力 | 結果 |
|---|---|
| `(0, 0, '24h', 任意)` | `00:00` |
| `(9, 5, '24h', 任意)` | `09:05` |
| `(23, 59, '24h', 任意)` | `23:59` |
| `(0, 0, '12h', 'en')` | `12:00 AM`（`time.h12`＝`{hour}:{minute} {period}`・`time.period.am`＝`AM`） |
| `(12, 0, '12h', 'en')` | `12:00 PM` |
| `(13, 5, '12h', 'en')` | `1:05 PM` |
| `(11, 59, '12h', 'en')` | `11:59 AM` |
| `(15, 5, '12h', 'ja')` | `午後3:05`（`{period}{hour}:{minute}`） |
| `(0, 30, '12h', 'ja')` | `午前0:30`（ja だけ時を0〜11） |
| `(12, 0, '12h', 'ja')` | `午後0:00` |
| `(15, 5, '12h', 'ko')` | `오후 3:05`（`{period} {hour}:{minute}`） |
| 時・分が整数でない・範囲外 | 24時間の形で `--:--`（画面を壊さない。呼ぶ側の値は `Date` から作るので起きない） |

- 24時間の出力は、今の `` `${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}` `` と1440通りすべてで同じ（テスト）
- 辞書の値（G6 で13言語に足す。**AI の案で、母語話者の確認 H-X08 の対象**）

| 言語 | `time.h12` | `time.period.am` | `time.period.pm` |
|---|---|---|---|
| ja | `{period}{hour}:{minute}` | 午前 | 午後 |
| en | `{hour}:{minute} {period}` | AM | PM |
| ko | `{period} {hour}:{minute}` | 오전 | 오후 |
| zh-Hans | `{period}{hour}:{minute}` | 上午 | 下午 |
| zh-Hant | `{period}{hour}:{minute}` | 上午 | 下午 |
| th | `{hour}:{minute} {period}` | AM | PM |
| es | `{hour}:{minute} {period}` | a. m. | p. m. |
| fr | `{hour}:{minute} {period}` | AM | PM |
| de | `{hour}:{minute} {period}` | AM | PM |
| pt | `{hour}:{minute} {period}` | AM | PM |
| id | `{hour}:{minute} {period}` | AM | PM |
| vi | `{hour}:{minute} {period}` | SA | CH |
| it | `{hour}:{minute} {period}` | AM | PM |

（`a. m.` の間は U+00A0。`{minute}` は0で埋めた2桁の文字列を渡す）

**`weekdayColumns(firstWeekday)`**：`[fw, fw+1, …]` を7で割った余り。`0` → `[0,1,2,3,4,5,6]`・`1` → `[1,2,3,4,5,6,0]`・`6` → `[6,0,1,2,3,4,5]`

**`buildMonthGrid(year, month1, firstWeekday)`**：先頭の空き ＝ `(その月の1日の曜日 − firstWeekday + 7) % 7`。前の月の日で埋め、その月の日、最後の行を次の月の日で埋める（7の倍数まで）。日付は正午の `Date`（`new Date(y, m - 1, d, 12)`）から作る（夏時間で真夜中が無い地域でも日がずれない）。`weekday` は各日の曜日（0＝日曜）。

| 年・月 | 1日の曜日 | 日曜始まり（0） | 月曜始まり（1） | 土曜始まり（6） |
|---|---|---|---|---|
| 2026-02（28日） | 日 | 空き0・28マス | 空き6・35マス | 空き1・35マス |
| 2026-06（30日） | 月 | 空き1・35マス | 空き0・35マス | 空き2・35マス |
| 2026-08（31日） | 土 | 空き6・42マス | 空き5・42マス | 空き0・35マス |
| 2027-02（28日） | 月 | 空き1・35マス | 空き0・28マス | 空き2・35マス |

（本書の作成時に Node で計算した値）

- **日曜始まり（0）の出力は、今の `buildCalendar`（`calendar/index.tsx:79-98`。月は0から）と、2000〜2040年の全部の月で同じ**（`day`・`dateKey`・`isCurrentMonth`＝`inMonth`。テストに今の関数を写して比べる）

### 4-7. 記録の日時（`src/utils/history-date-core.ts` に足す・純粋。G4）

置き場所：**新しいファイルを作らず、`history-date-core.ts` の中に足す**。このファイルは「値の import を一切持たない自己完結モジュール」（冒頭のコメント）で、`rowToDateKey` もここにあるので、`rowToDateKey` が別のファイルを import する形にしない。以下の関数もこのファイルの外の値を import しない。

```ts
/** あるUTCの時刻（ミリ秒）でのその場所の時差（分。東京は +540） */
export type OffsetMinutesAt = (utcMs: number) => number;
/** 端末の今のタイムゾーンの時差（アプリが使う既定）。`-new Date(ms).getTimezoneOffset()` */
export const deviceOffsetMinutesAt: OffsetMinutesAt;

/** `created_at`（`YYYY-MM-DD HH:MM:SS`＝UTC か ISO 8601）→ UTC のミリ秒。読めなければ NaN。今の画面の式と同じ */
export function parseStoredUtc(createdAt: string): number;
export type LocalParts = { year: number; month: number; day: number; hours: number; minutes: number; dateKey: string };
export function localPartsOf(utcMs: number, offsetAt: OffsetMinutesAt): LocalParts;
/** 記録の日付キー（`entry_date` を優先。無ければ created_at をその場所の日付へ）。HEAD の `rowToDateKey` と同じ */
export function recordDateKey(row: { entry_date: string | null; created_at: string }, offsetAt: OffsetMinutesAt): string;
/** 記録の時刻（created_at をその場所の時刻へ。entry_date があっても時刻は created_at から：今と同じ） */
export function recordClock(row: { created_at: string }, offsetAt: OffsetMinutesAt): { hours: number; minutes: number };
/** 今日・昨日・それ以外（日付キーの差。未来の entry_date は other） */
export function relativeDay(todayKey: string, dateKey: string): 'today' | 'yesterday' | 'other';
```

- `parseStoredUtc`：`createdAt.includes('T') ? createdAt : createdAt.replace(' ', 'T') + 'Z'` を `Date.parse`（今の5か所の式と同じ）
- `localPartsOf`：`new Date(utcMs + offsetAt(utcMs) * 60000)` の `getUTC*`。`dateKey` は `YYYY-MM-DD`
- `relativeDay`：`Date.UTC` で2つのキーの日数の差を出す（夏時間の影響を受けない）。0 → `today`・1 → `yesterday`・他（負を含む）→ `other`
- `rowToDateKey`（`history-date-core.ts:53`）は同じファイルの `recordDateKey(row, deviceOffsetMinutesAt)` を返す形にする（関数名・場所は残す。呼び手を変えない）。`toDateKey`（`:48`）も残す（カレンダー・分析が使う）

| 入力（created_at・UTC） | 場所（時差の関数） | `localPartsOf` の日時 | `recordDateKey`（entry_date なし） |
|---|---|---|---|
| `2026-06-12 14:59:59` | 東京（+540） | 06-12 23:59 | `2026-06-12` |
| `2026-06-12 15:00:00` | 東京 | 06-13 00:00 | `2026-06-13` |
| `2026-06-13 06:00:00` | ホノルル（−600） | 06-12 20:00 | `2026-06-12` |
| `2026-06-13 06:00:00` | 東京 | 06-13 15:00 | `2026-06-13`（旅先と帰国後のずれ：N2） |
| `2026-03-29 00:59:00` | ベルリン（夏時間の始まり：01:00 UTC から +120） | 03-29 01:59 | `2026-03-29` |
| `2026-03-29 01:00:00` | ベルリン | 03-29 03:00 | `2026-03-29` |
| `2026-10-25 00:30:00` | ベルリン（夏時間の終わり） | 10-25 02:30 | `2026-10-25` |
| `2026-10-25 01:30:00` | ベルリン | 10-25 02:30（同じ壁時計が2回） | `2026-10-25` |
| `2026-01-31 15:00:00` | 東京（月末） | 02-01 00:00 | `2026-02-01` |
| `2026-12-31 15:00:00` | 東京（年末） | 2027-01-01 00:00 | `2027-01-01` |
| `2028-02-29 10:00:00` | ホノルル（うるう日） | 02-29 00:00 | `2028-02-29` |
| `2026-06-12 10:00:00` | キリティマティ（+840） | 06-13 00:00 | `2026-06-13` |
| `2026-06-12 10:00:00` | パゴパゴ（−660） | 06-11 23:00 | `2026-06-11` |
| 何でも・`entry_date = '2026-06-01'` | 何でも | （時刻は created_at から） | `2026-06-01` |
| `abc` | 何でも | NaN（`dateKey` は `NaN-NaN-NaN`：今の `toDateKey(new Date('abcZ'))` と同じ。画面の今の動きを変えない） | 同左 |

（日時は本書の作成時に Node の `Intl`〈`timeZone` 指定〉で計算して確かめた。テストでは時差の関数を固定の表で作る）

### 4-8. CSV（`src/lib/csv-export-core.ts` を広げる・import なしのまま）

```ts
export type CsvFormat = 'comma' | 'semicolon';
export function escapeCsvField(value: string | null | undefined, delimiter: ',' | ';' = ','): string;
export function formatNumberCell(value: number | null | undefined, decimal: '.' | ',' = '.'): string;
export function toCsvLine(cells: readonly string[], delimiter: ',' | ';' = ','): string;
export type BuildHistoryCsvOptions = { …今の項目… ; format?: CsvFormat }; // 省略は 'comma'
export function resolveCsvFormat(input: { enabled: boolean; saved: unknown; decimalSeparator: '.' | ',' | null }): CsvFormat;
```

- `escapeCsvField`：引用で包む条件を「`"`・`delimiter`・`\n`・`\r` を含む」にする。`delimiter` 以外の区切りの文字（`semicolon` の時の `,`）は包まない。数式の守り（`=`・`+`・`-`・`@`・タブ・`\r` の前に `'`）は今のまま
- `formatNumberCell`：`decimal === '.'` は今の `String(value)`（指数表記もそのまま＝今のバイト）。`decimal === ','` は指数表記を展開してから `.` を `,` にする（展開は `decimal-input.ts:152-160` の `expandExponent` と同じ処理を、このファイルの中に写す。このファイルは import を持たない規律なので。同じ結果になることをテストで比べる）
- `buildHistoryCsv`：`format === 'semicolon'` の時、見出しと各セルの `escapeCsvField(…, ';')`・`formatNumberCell(…, ',')`・`toCsvLine(…, ';')`。日時・通貨コード・旅行名・分類名・メモの中身は変えない
- `withUtf8Bom`・`NEWLINE`（CRLF）・ファイル名は今のまま

| 呼び出し | 結果 |
|---|---|
| `escapeCsvField('a,b')` | `"a,b"`（今と同じ） |
| `escapeCsvField('a;b')` | `a;b`（今と同じ） |
| `escapeCsvField('a;b', ';')` | `"a;b"` |
| `escapeCsvField('a,b', ';')` | `a,b` |
| `escapeCsvField('=1+1', ';')` | `'=1+1` |
| `formatNumberCell(12.5)` | `12.5` |
| `formatNumberCell(12.5, ',')` | `12,5` |
| `formatNumberCell(1e-7)` | `1e-7`（今と同じ） |
| `formatNumberCell(1e-7, ',')` | `0,0000001` |
| `formatNumberCell(-500, ',')` | `-500` |
| `formatNumberCell(NaN, ',')` | （空） |
| `formatNumberCell(0.0062, ',')` | `0,0062` |

**`resolveCsvFormat`**

| enabled | saved | decimalSeparator | 結果 |
|---|---|---|---|
| `false` | 何でも | 何でも | `comma` |
| `true` | `'comma'` | 何でも | `comma` |
| `true` | `'semicolon'` | 何でも | `semicolon` |
| `true` | 無い・`null`・その他の値 | `','` | `semicolon` |
| `true` | 無い・その他 | `'.'`・`null` | `comma` |

保存（純粋ではない・新規）：`src/lib/csv-format-preference.ts`。`expo-sqlite/kv-store` のキー `csv_format_v1`（値 `comma`・`semicolon`。`smart-camera-preferences.ts` と同じ書き方。DB の表・migration には触れない）。

---

## 5. 実装の単位

共通の合格の線（全単位）：`npx tsc --noEmit` が通る／`npm test`（`node --test "src/**/*.test.mjs"`）が全部通る／`npm run lint` が 19 problems（15 errors / 4 warnings）を超えない／`src/i18n/ja-literals-baseline.json` を増やさない（`--allow-increase` を使わない）／`currencies-w03.test.mjs` の golden の比較・`csv-export-ja-bytes.test.mjs`・`home-format-callers.test.mjs` がそのまま通る／`src/db/`・`src/utils/extract-prices.ts` に差分が無い。

辞書：13ファイル（`src/i18n/dict/{ja,en,ko,zh-Hans,zh-Hant,th,es,fr,de,pt,id,vi,it}.ts`）の末尾の「名前空間ごとの区切り」の下に、単位ごとの区切りのコメント `// --- <名前空間> (GX18-Gn) ---` を置き、その下にだけ足す（world-data §8-1 と同じ）。

各単位の最後に：TEST_CHECKLIST.md に実機確認の項目（§8 の表から、その単位の分）を足す／Vault の全要求追跡索引の GX-18・T29・T39 の行を更新する（`AGENTS.md` の正本連動ループ）。

| 単位 | 中身 | 触るファイル | 辞書の名前空間 | 合格の線（共通に加えて） | 依存 | 検品 | 出し方 |
|---|---|---|---|---|---|---|---|
| **G1** 入力の小数点を端末の地域から読む（T29 の本体・B1〜B3） | ①`device-locale-core.ts` に §4-1 の関数 ②`src/i18n/device-number-format.ts`・`.native.ts`（§4-2） ③7画面（`(tabs)/index.tsx`・`(tabs)/index.web.tsx`・`(tabs)/converter.tsx`・`(tabs)/history/item-edit.tsx`・`rate-setup.tsx`・`trip-create.tsx`・`trip-edit.tsx`）の `deviceDecimalSeparator` の import を `@/i18n/device-number-format` へ。`decimal-input.ts` から `deviceDecimalSeparator` を消す ④D3（§2-3 規則2・§4-4）。**①〜③・⑤・⑥と別の commit にする**（D3 だけを戻せるように。D3 は日本の利用者の貼り付けの結果も変える：`amount-decimals.test.mjs:37` の `P('12.340', 2)` を「曖昧」へ直す） ⑤アプリが入力欄に書く数を端末の小数点に：`(tabs)/index.tsx:239`（`pendingCameraAmount`）・`:756`（OCR の `price`）を `localizeNumberText(…, deviceDecimalSeparator())` で包む ⑥レートの入力例：`rate-setup.tsx:128`・`trip-create.tsx:308`・`trip-edit.tsx:324` の `example` を `localizeNumberText` で包む | 上の各ファイル・`decimal-input.test.mjs`・`amount-decimals.test.mjs`（`:37`）・新しいテスト `src/i18n/device-number-format.test.mjs`・`src/utils/decimal-input-gx18.test.mjs`。`maxFractionDigits` を使う他のテスト（`home-format.test.mjs`・`money-core.test.mjs`）は、末尾0の小数ちょうど3桁の入力を使っていないことを確かめた（`grep`）が、実装の時に `npm test` で確かめる | なし | §6-1 の G1 の表が全部通る／`decimal-input.test.mjs:38-40`（null の固定）を「Web・Node の `deviceDecimalSeparator()` は null」に置き換える／静的テスト：`decimal-input.ts` に import 文が無い・`src/app` と `src/components` に `deviceDecimalSeparator` を `@/utils/decimal-input` から import する所が無い／INV-GX18-05 の回帰（長さ6の全組） | なし | **要**（金額・レートの入力＝保存に関わる。H-GX10 の規則との一致を見る） | **全員**（フラグなし） |
| **G2** 貼り付けの書式（D4） | §2-4 の規則・`separatorMismatch`・全角の数字・`number-input-error.tsx` の分岐 | `decimal-input.ts`・`components/number-input-error.tsx`・`decimal-input.test.mjs`（`:117` の不正の一覧から、受けるようになった `1.234,5`〈ドイツの端末〉・`1,234.5`〈日本の端末〉・`1,234,567`・`1 000`・`１２` を外し、§2-4 の表へ移す）・`:233` の予算の `1 000`・新しいテスト | `numberInput`（キー `numberInput.error.separatorMismatch`：ja「この端末の小数点は「{decimal}」です。桁区切りを入れずに入力してください」） | §6-1 の G2 の表／INV-GX18-04 の網羅の検査 | G1・**H-GX18-2 の承認** | **要** | 全員 |
| **G3** 地域の書式の土台と金額・レートの表示（T39 の数字） | ①`feature-flags.ts` に `SHOW_REGIONAL_FORMATS = false`（§2-14） ②`src/utils/region-format-core.ts`（§4-3） ③`src/i18n/region-format-device.ts`・`.native.ts`・`src/i18n/region-format.ts`（§4-2） ④`money-core.ts`・`analytics-core.ts`・`format.ts`（§4-5） ⑤`app/_layout.tsx` で `region-format.ts` を読み込む（import するだけで store が作られ `setDisplaySeparators` が呼ばれる） | 上の各ファイル・新しいテスト `src/utils/region-format-core.test.mjs`・`src/utils/format-regional.test.mjs` | なし | §6-2 の表／**既定の地域書式で golden の全出力が同じ**／ドイツ・スイス・フランスの区切りの表（§4-5）／静的テスト：`setDisplaySeparators(` を呼ぶのは `region-format.ts` とテストだけ | G1（`device-locale-core` の関数） | **要**（金額の表示） | フラグの後 |
| **G3b** 書式の関数を通らない数字 | `calendar/index.tsx:562` → `formatPlainAmount(item.foreign_amount)`（新しく `format.ts` に：`applySeparators(n.toLocaleString('en-US', { maximumFractionDigits: 3 }), displaySeparators)`。今の引数なしの `toLocaleString()` と既定の書式で同じ出力〈§8 で実機確認〉。`$12.5` を `$12.50` にそろえるのは日本の利用者の表示を変えるのでしない）・`rate-setup.tsx:152`（`toFixed(2)` と `toLocaleString()` を `applySeparators` で包む。`toLocaleString()` は `toLocaleString('en-US')` に）・`(tabs)/index.tsx:1370,1421`（OCR の価格の文字列を `applySeparators`）・Pro+ の地図の距離 `lib/proplus/places-core.ts:118-123` `formatDistance`（`1.2 km`。`formatDistance(m, decimal: '.' \| ',' = '.')` にし、`toFixed(1)` の `.` を `decimal` に。`places-core.ts` は値の import を持たない規律なので引数で受ける。呼ぶ `proplus/map.tsx:212` が `getDisplaySeparators().decimal` を渡す） | 上の各ファイル・`format.ts`・新しい静的テスト | なし | 静的テスト：`src/app`・`src/components`・`src/lib` で、`toLocaleString(`・`toFixed(`・`toPrecision(` を使う所が許可の表と一致する。許可の表（数を利用者に金額・レート・距離として見せない所）：`(tabs)/index.tsx:2278,2287`（開発用の OCR の表示）・`translation-poc.tsx`（開発用）・`components/camera/CameraPreview.native.tsx:68`（ズームの倍率 `1.5x`。カメラの慣習で地域に依らない形にする）・`proplus/place-edit.tsx:92-93`・`components/proplus/map-canvas.native.tsx:61`・`lib/proplus/proplus-nav-core.ts:38`（座標。入力欄と URL に入れる値で、国際的に `.` の形）。それ以外は書式の関数（`format.ts`）を通す。Pro+ の `Intl.DateTimeFormat` は対象外 | G3 | 不要（表示だけ・既定で不変をテストで固定） | フラグの後 |
| **G4** 記録の日時の関数を1つに（D9・INV-GX18-10・N9） | ①`src/utils/history-date-core.ts` に §4-7 の関数を足す（値の import なしのまま） ②同じファイルの `rowToDateKey` を `recordDateKey(row, deviceOffsetMinutesAt)` を返す形に ③5か所の書き写しを置き換え：`(tabs)/history/index.tsx:41-55`・`(tabs)/history/item-detail.tsx:27-41`・`trip-records.tsx:34-44`・`(tabs)/index.tsx:376-393`・`(tabs)/analytics.tsx:179-186`（時刻は `recordClock` から。文字は今の24時間の形のまま＝G6 で12時間を足す） ④`analytics.tsx:73` の今日をフォーカスの時に読み直す（`useFocusEffect` で `setTodayDate(new Date())`） | 上の各ファイル・新しいテスト `src/utils/history-date-gx18.test.mjs`（既存の `history-date-core.test.mjs` はそのまま通す） | なし | §6-4 の表／HEAD の `rowToDateKey` と、5つのタイムゾーンの子プロセス（`TZ=Asia/Tokyo`・`America/Los_Angeles`・`Europe/Berlin`・`Pacific/Kiritimati`・`Pacific/Pago_Pago`）で同じ結果／静的テスト：`src/app` に `` `${row.created_at.replace(' ', 'T')}Z` `` の形が無い | なし | **要**（日付の割り当て＝カレンダー・分析の集計に関わる） | **全員**（見た目は変わらない） |
| **G5** 週の始まり（D10） | `src/utils/locale-date-core.ts` の `weekdayColumns`・`buildMonthGrid`（§4-6）。`calendar/index.tsx:79-98` の `buildCalendar` を `buildMonthGrid(displayYear, displayMonth + 1, format.firstWeekday)` に、`:311-323` の見出しを `weekdayColumns` の順に。色は `weekday === 0`・`weekday === 6` で付ける（列の番号でなく） | `locale-date-core.ts`・`calendar/index.tsx`・新しいテスト `src/utils/locale-date-core.test.mjs` | なし | §6-3 の週の表／日曜始まりが今の `buildCalendar` と 2000〜2040年の全月で同じ／静的テスト：`calendar/index.tsx` に `i === 0 && styles.sunday` の形が無い | G3（store の `firstWeekday`） | 不要 | フラグの後 |
| **G6** 日付の並び・12・24時間（D7・D8） | ①辞書13言語に `date.dmy.*`（7キー）・`time.h12`・`time.period.am`・`time.period.pm` ②`locale-date-core.ts` の `dateOrderOf`・`DATE_ORDER_KEY_ALIASES`・`resolveDateKey`・`formatClockTime` ③`i18n-core.ts` の `createTranslator`・`translate` に置き換えの表・`i18n/index.ts` の `translatorFor` に並び（§4-6） ④時刻：G4 で置き換えた3か所（history/index・item-detail・analytics）と `trip-events-core.ts:238-249` `formatEventTime` を `formatClockTime` に（`formatEventTime` に `clock`・`language` の引数を足す。省略時は24時間＝今と同じ） | 上の各ファイル・辞書13・新しいテスト | `date.dmy`・`time` | §6-3 の日付と時刻の表／`i18n-dict.test.mjs` が通る（13言語に同じキー）／en 以外の `date.dmy.*` が元のキーと同じ文字列（新しいテスト）／24時間の出力が今の形と1440通り同じ／`proplus-*.test.mjs` がそのまま通る | G3・G4 | 不要（ただし辞書の訳は H-X08 の対象に足す） | フラグの後 |
| **G7** CSV の形式（D12） | ①`csv-export-core.ts`（§4-8） ②`src/lib/csv-format-preference.ts`（kv） ③`app/data-management.tsx`：書き出しのボタンの近くに「CSV の形式」の2つの選択（`SHOW_REGIONAL_FORMATS` の時だけ出す）。`resolveCsvFormat({ enabled, saved, decimalSeparator: deviceDecimalSeparator() })` の結果を `buildHistoryCsv` の `format` に | 上の各ファイル・`csv-export-core.test.mjs`・新しいテスト | `dataManagement.csvFormat`（`.title`＝ja「CSV の形式」・`.comma`＝「カンマ区切り（小数点「.」）」・`.semicolon`＝「セミコロン区切り（小数点「,」）」・`.hint`＝「ヨーロッパの Excel で開く時はセミコロン区切りを選びます」） | §6-5 の表／`csv-export-ja-bytes.test.mjs` がそのまま通る／`expandExponent` の写しが `decimal-input.ts` の物と同じ結果（指数の値の一覧で比べる） | G1（端末の小数点） | 不要（CSV は表示・書き出しだけ。ただし `comma` のバイトの不変は必須） | 選ぶ画面と地域の既定はフラグの後。核の関数は全員（`comma` の時は今と同じ） |

順と並行：

- G1 → G2（Human の後）／G1 → G3 → G3b・G5／G4 → G6（G3 の後でもある）／G1 → G7
- `(tabs)/index.tsx` を G1（`:239`・`:756`・import）・G4（`:376-393`）・G3b（`:1370`・`:1421`）が触るので、この3つは**この順に1つずつ**（同じファイルの離れた所だが、行番号がずれる）
- 辞書は G2・G6・G7 が触る。名前空間の区切りが別なので並行してよい

1単位の大きさ：G1・G3・G6 は他より大きい（半日いっぱい）。G6 で辞書13言語が重い時は「G6a：日付の並び（`date.dmy`）」「G6b：12時間（`time`）」に分けてよい（依存は同じ）。

---

## 6. テストの設計

テストは `node --test` で、純粋関数を直接読む（既存のテストと同じ。TypeScript は型を取り除いて読む）。

### 6-1. 数値の入力

**6-1-1. G1：地域 × 入力の表**（`parseNumberInput` の結果。`m` は金額欄の小数の上限）

| 地域の見本 | `D` | `4,825`（レート） | `4.825`（レート） | `17.250`（レート） | `15.000`（`m=0`） | `1.500`（`m=2`） | `12,50`（`m=2`） | `12.50`（`m=2`） | `1980`（`m=0`） |
|---|---|---|---|---|---|---|---|---|---|
| ja-JP・en-US・en-GB・th-TH・ko-KR・zh-CN・zh-TW・de-CH・en-IN | `.` | 曖昧 | 4.825 | 17.25 | 曖昧 | 曖昧 | 12.5 | 12.5 | 1980 |
| de-DE・fr-FR・es-ES・it-IT・pt-BR・id-ID・vi-VN・fr-CH(注) | `,` | 4.825 | 曖昧 | 曖昧 | 曖昧 | 曖昧 | 12.5 | 12.5 | 1980 |
| 読めない（Web・module なし） | `null` | 曖昧 | 4.825 | 17.25 | 曖昧 | 曖昧 | 12.5 | 12.5 | 1980 |

注：各地域の `D` は CLDR の既定からの**想定**（端末の設定で変わる・fr-CH の小数点は【未確認】）。テストは地域の名前ではなく `D` の値で書く（`'.'`・`','`・`null` の3つ）。地域の名前は実機確認（§8）のための対応表。

**6-1-2. G1：D3 の境目**：`m` が 0・2 で `x.000`・`x.500`・`x.230`・`x.234` と `x,000`… を `D` の3つの値で。`m=3`（差し込みの3桁の通貨）では `1.500` が 1.5（D3 が効かない）。

**6-1-3. INV-GX18-04（地域に依らない値）**：文字 `['0','1','5','.',',',' ',' ',"'"]` の長さ7までの全組（G1 では区切り1つまでの文字列だけ・G2 では全部）× 端末の小数点 `{null, '.', ','}` × `m ∈ {undefined, 0, 2}` × `kind ∈ {rate, amount}`。各文字列について、読めた値の集合が1つ以下であることを確かめる。

**6-1-4. INV-GX18-05（今の利用者の値）**：既存の `decimal-input.test.mjs:43-` の回帰（数字と `.` 1つ・長さ6・`D` は `null`・`.`）を残し、D3 で変わる文字列（`m` を渡した時の `x.yyy` で末尾が0の物）だけを「曖昧」に分けて数える。それ以外の文字列は HEAD の式（テストに写した今の `parseNumberInput`）と `Object.is` で同じ。

**6-1-5. G2**：§2-4 の表を全部（4つの `D` と桁区切りの組）。

### 6-2. 数値の表示（G3・G3b）

- **前後比較**：`currencies-golden.json` の全出力（`formatMoney`・`formatForeign`・`formatJpy`・`formatRate`・`formatTripRate`・`formatShortRate`・`formatManualRate`・`formatAxisLabelsForHome`）が、`setDisplaySeparators` を呼ばない時と `setDisplaySeparators(DEFAULT_SEPARATORS)` の時の両方で同じ
- **33通貨 × 額の格子 × 区切り4種**（既定・`{',', '.'}`・`{'.', '’'}`・`{',', ' '}`）：出力から `applySeparators` の逆（その区切りを既定へ戻す）を当てると既定の出力に戻る（数の部分以外の文字が変わっていない）
- 記号の部分が変わらない：`CHF`・`Rp`・`RM`・`SEK`・`zł`・`Kč`・`Ft`・`NT$`・`CN¥` の文字がどの区切りでも同じ位置に残る
- `formatAxisLabels`：上端 0・40,000・150,000・300,000,000 × 区切り4種（`¥7,5万` のように小数点だけが変わる）
- `isLargeHomeAmount`・`axisWidthForHome` の結果が区切りで変わらない（文字数が同じ）
- G3b：`formatPlainAmount` の既定の出力が `n.toLocaleString('en-US')`（Node）と同じ（値の一覧：0・12.5・1234.5・1234.5678・1e6）

### 6-3. 日付・時刻・週（G5・G6）

| 見本 | `regionCode` | 表示言語 | `dateOrderOf` | `date.monthDayShort`（6月12日） | 時刻 15:05（`clock`） | `firstWeekday` → カレンダーの先頭 |
|---|---|---|---|---|---|---|
| ja-JP | JP | ja | default | `6/12` | `15:05`（24h） | 日 |
| en-US | US | en | default | `6/12` | `3:05 PM`（12h） | 日 |
| en-GB | GB | en | dmy | `12/6` | `15:05` | 月 |
| en-IN | IN | en | dmy | `12/6` | `3:05 PM` | 日 |
| en-AU | AU | en | dmy | `12/6` | `3:05 PM` | 月（【未確認】） |
| de-DE | DE | de | default | `12.6.` | `15:05` | 月 |
| fr-FR | FR | fr | default | `12/6` | `15:05` | 月 |
| ko-KR | KR | ko | default | `6/12` | `오후 3:05` | 日 |
| zh-TW | TW | zh-Hant | default | `6/12` | `下午3:05` | 日 |
| 英語で使うドイツ在住 | DE | en | dmy | `12/6` | `15:05` | 月 |
| 日本語で使う米国在住 | US | ja | default | `6/12` | `午後3:05` | 日 |
| サウジアラビア（英語） | SA | en | dmy | `12/6` | （端末） | 土 |

- 「時刻」「先頭」の列は、その地域の端末の**既定の想定**（テストでは `clock`・`firstWeekday` を直接渡す）
- 日付の文型の前後比較：`dateOrderOf` が `default` の時、13言語 × 7キー × 月日（1/1・6/12・12/31）で、置き換えの無い翻訳関数と同じ文字列
- 12時間：0:00・0:30・11:59・12:00・12:30・13:05・23:59 × 13言語（辞書の値が §4-6 の表のとおりに入る）
- 週：§4-6 の格子の表＋2000〜2040年の全月で「先頭のマスの曜日＝`firstWeekday`」「その月の日が全部ある」「マスの数は7の倍数」「前の月の空き・次の月の埋めは6以下」

### 6-4. タイムゾーン・日付の境目（G4）

- §4-7 の表を全部（時差の関数を固定の表で作る：東京 +540・ホノルル −600・ベルリン〈2026-03-29 01:00 UTC から +120、2026-10-25 01:00 UTC から +60〉・キリティマティ +840・パゴパゴ −660）
- **HEAD との比較**：今の `rowToDateKey`・5か所の式（テストに写す）と `recordDateKey`・`recordClock`（`deviceOffsetMinutesAt`）を、子プロセス（`spawnSync(process.execPath, [script], { env: { ...process.env, TZ } })`）で5つの `TZ` で比べる。入力は 2026-01-01 〜 2026-12-31 の毎時の UTC と、夏時間の切り替えの前後30分の毎分
- `relativeDay`：今日の0:00・23:59、昨日、一昨日、明日（未来の `entry_date`）、月末と年末をまたぐ昨日（`2027-01-01` と `2026-12-31`）
- 分析の「今日」：フォーカスの時に読み直すこと（画面の静的テスト：`useFocusEffect` の中で `setTodayDate`）

### 6-5. CSV（G7）

- `comma`：`csv-export-ja-bytes.test.mjs`・`csv-export-core.test.mjs` がそのまま通る。`format` を省略した時と `'comma'` の時のバイトが同じ
- `semicolon`：メモに `;`・`,`・`"`・改行・`=SUM(A1)`／金額 0・12.5・1234.56・0.0062・1e-7・−500・NaN／円以外の基準通貨の列（`hasNonJpyHome`）／0件（見出しだけ）。各行の区切りの数が見出しと同じ（`"` の中の `;` を数えない簡単な読み戻しの関数で確かめる）
- `resolveCsvFormat`：§4-8 の表を全部
- 往復：`semicolon` の出力を `;` と `,` で読み戻すと、元の数（`Object.is`）に戻る（指数の展開を含む）

---

## 7. Human の判断が要る点

| 番号 | 問い | 選択肢 | 推奨と理由 | 止まるもの | 止まらないもの |
|---|---|---|---|---|---|
| **H-GX18-1** | 通貨記号の位置を地域に合わせるか（`€12,50` か `12,50 €`）。見た目の好みで、公開の後に変えると利用者が見慣れた形が変わる | (a) 通貨の表のまま（全地域で同じ）(b) 地域に合わせる（後ろに付ける地域の表を持つ） | **(a)**：同じ通貨はどこでも同じ見た目（world-data §2-5 の「記号は表で一意」と同じ考え）・H-X12（2）の推奨（VND も前）と合う・(b) は地域の表の正しさを確かめる手段が無い | (b) を選んだ時だけ G8（§9） | G1〜G7 |
| **H-GX18-2** | 貼り付けの書式（`1.234,56`・`1 234,56`・`1,234.56`・全角の数字）を受けるか。H-GX10 の承認の範囲の外（今は全部エラー） | (a) 受ける（§2-4 の規則）(b) 受けない（今のまま） | **(a)**：読めた値は地域に依らない（INV-GX18-04 で機械で検査）・地域と合わない時は理由つきのエラー・通貨記号は読まない。T29 の「貼り付け」の不便が減る | G2 | G1（T29 の合格の条件は G1 で満たす）・他 |
| H-GX18-2 の副問い | 0桁の通貨の欄で `1,980` を 1980 と読むか（H-GX10 は「エラー」で承認済み） | (a) 今のまま（エラー）(b) 0桁の欄だけ桁区切りとして読む | **(a)**：欄で値の決め方が変わると説明が難しい。`number-pad` では打てず、貼り付けの時だけ | なし | 全部 |
| **H-GX18-3** | CSV の「保存日時」が UTC のまま（見出しに UTC と無い・日本の利用者は画面と9時間ずれる）を直すか。**直すと日本の利用者の CSV が変わる** | (a) 今のまま (b) 見出しに「(UTC)」を足す（13言語の `csv.header.savedAt`）(c) 端末の今のタイムゾーンの時刻にする | **(b)**：値の意味を変えず、読み違いを防ぐ最小の変更。(c) は画面と同じになるが、旅先と帰国後のずれ（H-GX18-4）を CSV にも持ち込み、過去に書き出したファイルと値が変わる | 決まった後の小さな単位（`csv.header.savedAt` の辞書と `csv-export-ja-bytes.test.mjs` の期待値） | G1〜G7 |
| **H-GX18-4** | 旅先で保存した記録を、帰国後も旅先の日付・時刻で見せるか（N2）。**保存処理か DB を変える** | (a) 今のまま（見ている端末の日付・G4 で固定）(b) 保存の時に `entry_date` へその場所の日付を入れる（列は今のまま・保存処理の変更。時刻は created_at から見ている端末の時刻なので、日付と時刻の組が食い違う）(c) `conversion_history` に時差の列（例 `created_utc_offset_min INTEGER NULL`）を足す（v8 の migration・古い記録は NULL＝(a) の規則）| **初回は (a)**。直すなら **(c)** を world-data の v8 と一緒に（日付と時刻の両方を保存の時の場所で出せる・古い記録の意味を変えない）。(b) は退ける（日付と時刻の組が食い違う・`entry_date` の「利用者が決めた日」の意味が変わる・CSV の「記録日」列が埋まる） | (c) を選んだ時の単位（DB の担当と一緒・本書の範囲外） | G1〜G7 |
| **H-GX18-5** | 地域の書式（表示・週・12時間・CSV の選択）を利用者に出す時期（`SHOW_REGIONAL_FORMATS` を `true` にする） | (a) `SHOW_MULTILINGUAL_UI` と同時 (b) それより前（今の日本語の公開版で、海外在住の利用者に） (c) それより後 | **(a)**：確認（§8）を多言語の実機確認と一緒にできる。区切りの表示は保存値を変えないので H-X12 の「公開すると変えられない」には当たらないが、見慣れた形が変わるのは公開の時に1回にまとめる | フラグを `true` にすること | 実装・テスト（フラグの後ろで進める） |

AI が決めた物（Human に回さない。理由は §2）：入力の小数点を地域から読む（D1・H-GX10 の配線）／D3（0桁・2桁の欄の `15.000`・`1.500` を曖昧に）／表示の区切りを地域に（D5。時期だけ H-GX18-5）／英語だけ日付の並びを地域で（D7）／12・24時間と週の始まりは端末の設定（D8・D10）／記録の日は見ている端末の日（D9・今のまま）／日付・時刻の入力欄は ISO と24時間のまま（D11）／CSV は2形式で利用者が選び、既定は地域（D12）／`Intl` を新しく使わない（D13）／Web は既定の書式（D15）。

関係する既存の Human 項目：H-X08（母語話者の確認。G2・G6・G7 の新しい辞書の値を対象に足す）・H-X12（(4) の区切りは本書の D5 で扱った。(2) の記号の位置は H-GX18-1）。

---

## 8. 未確認の点と実機確認

### 8-1. 未確認の点（本書では確かめられなかったもの）

| 番号 | 点 | 影響 | 確かめ方 |
|---|---|---|---|
| U1 | iOS の `decimal-pad` の小数点のキーが、地域（`,` の地域）で `,` になるか。地域と「数値の書式」（iOS 16 以降の個別の設定）のどちらに従うか。キーボードの言語で変わるか | G1 の前提 | 実機 R1 |
| U2 | `getLocales()[0].decimalSeparator`・`digitGroupingSeparator` の実際の値（fr の桁区切りが U+202F か U+00A0 か・de-CH が `’` か `'` か・fr-CH の小数点）。iOS 16 以降の「数値の書式」を変えた時に `Locale.current` が追うか | G1・G3 | 実機 R2 |
| U3 | `Locale.current` が、アプリが宣言した言語（公開用の profile は言語の宣言なし・`app.config.js`）で変わるか（`LocalizationModule.swift` の `getLocale` の注記：アプリが言語に対応していないと `Locale.current` が英語（米国）に戻る、とある。ただし `getLocales` の区切りは `Locale.current` から取る） | G1 の値が地域を表すか | 実機 R2 を公開用の Build と development の Build の両方で |
| U4 | `getCalendars()[0].firstWeekday`・`uses24hourClock` が、iOS の「週の始まり」「24時間表示」の個別の設定に追うか | G5・G6 | 実機 R3 |
| U5 | 地域を変えた時に通知（`addLocaleListener`）が来るか・アプリが再起動されるか | G1・G3 の読み直し | 実機 R4 |
| U6 | Hermes の `toLocaleString('en-US', {…})` の丸めと、引数なしの `toLocaleString()` が日本の端末で `en-US` と同じ出力か（既存の #106 と同類） | G3b の「既定で不変」 | 実機 R5 |
| U7 | React Native 0.85 の Hermes（v0.16.0 か V1 か）で `Intl` が有効か。本書は新しく使わないが、Pro+ の `trip-events-core`・`proplus-projection-core`・`device-services.ts` は `Intl.DateTimeFormat`（`timeZone`・`formatToParts`）に頼っている（**Pro+ の担当へ伝える危険**） | 本書には無い。Pro+ にある | Pro+ の実機確認 |
| U8 | Hermes の `Date` が、アプリを開いたままタイムゾーンが変わった時（飛行機・自動の時間帯）に新しい時差を使うか | G4 の「見ている端末の日」 | 実機 R6 |
| U9 | `semicolon` の CSV（BOM 付き UTF-8）を、ドイツ語の Windows の Excel・Mac の Excel・Numbers（iPhone・Mac）・Google スプレッドシートで開いた時の列と数。`comma` の CSV を同じ環境で開いた時（今の問題が本当にあるか） | G7 の価値 | 実機 R7 |
| U10 | ja の12時間で時が0〜11（「午前0:30」）か1〜12か。zh の12時間の形 | G6 の辞書 | 実機 R3 と母語話者（H-X08） |
| U11 | §6-3 の各地域の既定（週の始まり・12時間）の CLDR の値。テストは値を直接渡すので、実装は左右されない | 実機の期待値の表 | 実機 R3 |

### 8-2. 実機確認の項目の案（TEST_CHECKLIST.md に、単位ごとに足す）

| 番号 | 単位 | 手順 | 合格 |
|---|---|---|---|
| R1 | G1 | 地域をドイツ（言語は日本語のまま）にし、レートの設定・旅行の作成・編集・カメラの金額・換算タブ・記録の編集の各欄で `decimal-pad` を開く | 小数点のキーが `,`。`4,825` が 4.825 で保存される（換算の結果で確かめる）。`12,50` USD が 12.5。保存済みのレート 4.825 を開くと欄に `4,825` |
| R1b | G1 | 同じ地域で、メモの欄に打った `17.250` をコピーしてレートの欄に貼る。0桁の通貨（KRW）の金額欄に `15.000` を貼る。日本の地域に戻して同じことをする | どちらも曖昧のエラーで保存ボタンが押せない（日本の地域ではレートの `17.250` は 17.25・KRW の `15.000` はエラー） |
| R2 | G1・G3 | 地域を ドイツ・フランス・スイス（ドイツ語）・米国・日本・英国にして、開発の画面（あれば）か表示で `getLocales()[0]` の `decimalSeparator`・`digitGroupingSeparator`・`regionCode` を見る。公開用の Build と development の Build の両方 | §6-1-1 の `D` の想定と一致（違えば本書の表を直す） |
| R3 | G5・G6 | 地域を ドイツ・米国・英国・日本、「24時間表示」を入・切、「週の始まり」を変えてカレンダー・履歴・記録の詳細・分析を見る（`SHOW_REGIONAL_FORMATS` の開発の Build） | 週の始まり・曜日の色・12時間（`3:05 PM`・`午後3:05`）・英語の日付の並び（英国で `12/6`）が設定どおり。日本の地域の既定では今と同じ見た目 |
| R4 | G1・G3 | アプリを開いたまま地域を変えて戻る | 入力欄の小数点・表示の区切りが新しい地域になる（再起動されるならその後に） |
| R5 | G3b | 日本の地域・日本語で、カレンダーの記録の外貨（`$12.5`・`₩15,000`）とレートの設定の換算の例を、G3b の前と後で撮って比べる | 1文字も同じ |
| R6 | G4 | 東京で記録を2件保存 → 端末のタイムゾーンをホノルルに → アプリを開いたまま履歴・カレンダー・分析を見る → タイムゾーンを東京に戻す | 日付と時刻がその時の端末のタイムゾーンで出る（全画面で同じ日）。分析の「今日」が画面に戻った時に新しい日になる |
| R7 | G7 | `semicolon` と `comma` の CSV を、ドイツ語の Excel（Windows・Mac）・Numbers・Google スプレッドシートで開く | `semicolon` がドイツ語の Excel で列に分かれ、金額が数として足せる。日本語が文字化けしない |

---

## 9. 後回しにする物と、要求との対応

### 9-1. 後回し（初回の公開に要らないと判断した物）

| 物 | 理由 | いつ |
|---|---|---|
| G8：通貨記号の位置を地域に合わせる | H-GX18-1 で (b) を選んだ時だけ要る。推奨は (a) | H-GX18-1 の後 |
| 旅先の時刻で日付・時刻を固定する（H-GX18-4 の (c)） | DB の列が要る（保護領域）。初回は今の規則を固定して全画面でそろえる（G4） | world-data の v8 と一緒に Human が判断 |
| CSV の保存日時の UTC の扱い（H-GX18-3） | 日本の利用者の CSV が変わる | Human の決定の後 |
| インドの区切り（1,23,456）・スペイン語の「4桁は区切らない」の表示 | `digitGroupingSeparator` からは区切りの位置が分からない。`Intl` に頼らない決め（D13）と両立しない | 利用者の声があれば |
| 日付を選ぶ部品（カレンダーで選ぶ） | 画面の設計（UX-01）。今の `YYYY-MM-DD` は地域に依らず読める | UX-01 |
| Web の地域の書式 | Web は世界公開の主な対象ではない・Web の `getLocales` は地域を表さない | 必要になった時 |
| アラビア数字の字形（٠١٢）・和暦・仏暦 | 13言語の範囲外・辞書は西暦の作り | 言語を足す時 |

### 9-2. 要求と単位の対応（要求を削っていないことの確かめ）

| 要求の要素 | 出典 | 満たす単位 | 状態の目安 |
|---|---|---|---|
| 端末の小数点の入力（`,` の地域でレートを入力できる） | T29・GX-18 | **G1** | 実装・自動テスト → 実機 R1・R2 |
| 貼り付け | T29（発注書） | G1（誤読を止める）・G2（書式を受ける・H-GX18-2） | G2 は Human 待ち |
| 数字の表示の地域対応（区切り） | T39・GX-18「区切り」 | **G3・G3b** | フラグの後 |
| 記号の位置 | GX-18「記号の位置」・H-X12（2） | 決め D6（通貨の表のまま）＋ H-GX18-1 ＋（選ばれれば）G8 | Human の確認 |
| 日付の表示の地域対応 | T39・GX-18「日付」 | **G6**（英語の並び）・既存の辞書（他の言語） | フラグの後 |
| 時刻（12・24時間） | GX-18「時刻」 | **G6** | フラグの後 |
| タイムゾーン・旅先と帰国後の日付のずれ | GX-18「タイムゾーン」「旅先と帰国後の日付のずれ」 | **G4**（規則の固定・全画面で同じ）＋ H-GX18-4（旅先の時刻での固定） | G4 は全員。固定は Human |
| 週の始まり | T39・GX-18 | **G5** | フラグの後 |
| CSV | GX-18「CSV」 | **G7**（形式の選択）＋ H-GX18-3（保存日時） | フラグの後 |
| 保存済みの日付の意味を変えない | GX-18 | INV-GX18-01・02・10（全単位） | 全単位の合格の線 |

---

## 10. 確かめた事実の出典

| 事実 | 出典 |
|---|---|
| `deviceDecimalSeparator()` が常に `null`・`decimalSeparatorFromLocales` が呼ばれていない | `src/utils/decimal-input.ts:168-170`・`grep`（`src/`） |
| `15.000`（`m=0`・`D=null`）→ 15、`17.250`（レート・`D=null`）→ 17.25、`1.500`（`m=2`）→ 1.5 | 本書の作成時に Node で `parseNumberInput` を実行 |
| `getLocales()` の区切り・通貨・地域は全要素が `Locale.current`（地域）から。`getCalendars()` の `firstWeekday`・`uses24hourClock`・`timeZone` の出所 | `node_modules/expo-localization/ios/LocalizationModule.swift`（56.0.6） |
| Web の `firstWeekday` は実際は `null`・小数点は言語から | `node_modules/expo-localization/build/ExpoLocalization.js` |
| `Weekday` は 1＝日曜〜7＝土曜 | `node_modules/expo-localization/build/Localization.types.d.ts` |
| `decimal-pad` → `UIKeyboardTypeDecimalPad` | `node_modules/react-native/React/Base/RCTConvert.mm:433` |
| Hermes の `Intl` は一部・`NumberFormat#formatToParts` は Apple で無い・`DateTimeFormat#formatToParts` はある・`PluralRules` は不完全 | Context7 `/meta/hermes`（`doc/Features.md`・`lib/VM/JSLib/Intl.cpp`・`lib/Platform/Intl/PlatformIntlApple.mm`。static_h の枝の内容で、React Native 0.85 が使う版と同じかは未確認） |
| `getFormatLocale`・`formatLocaleOf` が画面から呼ばれていない | `grep`（`src/`） |
| 画面の金額の表示は全部 `format.ts` の関数を通る（`formatMoney`・`describeRate` を直接呼ぶ画面は無い） | `grep`（`src/app`・`src/components`） |
| 旅行の「1日ごと」の集計の関数は無い | `src/utils/trip-stats.ts`・`budget-core.ts` |
| 時差の例（ホノルル→東京・ベルリンの夏時間・月末・年末）とカレンダーの格子の数 | 本書の作成時に Node（`Intl.DateTimeFormat` の `timeZone`・`Date.UTC`）で計算 |
