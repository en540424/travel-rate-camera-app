# UX-03 アクセシビリティ（読み上げ・大きい文字・押せる広さ）と文字切れの静的な点検

- 対象：統合用の branch（`feat/next-integration`・`2d0cc90`）。1 つも変えていない
- 点検日：2026-12-24。コードを読んだだけ。**実機・シミュレーター・VoiceOver では 1 つも確かめていない**
- 行番号は `src/` からの位置

## 0. 先に読む事

**直しは 2 つに分けた**：A＝見た目が変わらない直し（名前・役割・状態・知らせ・押せる広さ）。B＝見た目が変わる直し（折り返し・高さ・大きさ）＝**Human の確認が要る一覧**。

**効く時期の印**（コードの公開フラグから。`src/config/feature-flags.ts`：`SHOW_MULTILINGUAL_UI=false`・`SHOW_PRO_PLUS=false`・`SHOW_REGIONAL_FORMATS=false`）

- 【今】日本語・Free／Pro の画面で効く
- 【多】多言語を公開した時に効く
- 【＋】Pro+ の画面。Pro+ を出した時に効く（今は開発用と検証用の Build だけ）

**重い順の上位 8 件**

| 順 | 何が起きるか | 時期 | 番号 |
|---|---|---|---|
| 1 | カードの中に別のボタンが入っていて、読み上げの利用者が中のボタン（削除・購入済みの切替・写真・使う・再試行）へ届かない | 今 | A1 |
| 2 | 選んでいる物が色や形だけで、読み上げでは分からない（記録の編集の候補／購入済み・「この旅行を使う」のスイッチ・年額と月額・カレンダーの日付ほか 36 か所） | 今 | A2 |
| 3 | 保存できた・失敗した・読み取れた、の知らせが読み上げに出ない。`accessibilityLiveRegion` 15 か所は iOS では何もしない | 今 | A3 |
| 4 | 記号や絵だけのボタン・写真に名前が無い（✕・‹ ›・ゴミ箱・写真） | 今 | A4 |
| 5 | 入力欄 22＋11 個、スイッチ 2 個に名前が無い（見出しと結び付いていない） | 今・＋ | A5 |
| 6 | 値札が読めなかった時の 2 つのボタンが、**日本語・標準の文字でも**「値札をもう…」「商品写真を…」に切れる見込み | 今 | B1 |
| 7 | 履歴の「残り予算」が「…」になる（見積もり：日本語 375pt で 7 桁、文字を標準の最大にすると 5 桁でも） | 今 | B2 |
| 8 | 旅行がある時のカメラの開始画面はスクロールが止めてあり、文字を大きくすると「読み取る」「手入力で記録」へ届かないおそれ | 今 | B3 |

## 1. 件数

| 項目 | 数 |
|---|---|
| 見た画面（`src/app` の画面のファイル。`_layout`・web 用を除く） | 57（うち 6 は、ほかの画面を呼ぶだけ等で、文も押せる物も持たない） |
| 見た tsx（`src/app`＋`src/components`） | 146。iOS から届くのは 132。残り 14 は web 用か、どこからも使われていない |
| 届くが、画面に描かれていない部品 | 7（`ActiveTripBanner`・`ConversionSummaryCard`・`ItemCard`・`PriceResultCard`・`RateInfoRow`・`TripListItem`・`FixedFooter`）。指摘から外した |
| 押せる物（`Pressable`・`TouchableOpacity`・押せる文） | **227**。開発用と未使用を除くと **212** ＝下の母数 |
| 共通の部品を押せる形で使っている所（`Chip` 67・`PrimaryButton` 56・`GhostButton` 55・`SecondaryButton` 42・`SettingRow` 40 ほか） | 約 300。直しは部品の側 1 か所で済む |
| 入力欄 | 78（`FormInput` 55・素の `TextInput` 23。うち 1 つは `FormInput` の中身）。スイッチ 7 |
| 調べた文の要素 | 1,087（うち 1 行に切る指定 92） |
| 辞書 | 13 言語 × 2,159 キー |

**212 のうち問題がある物：155**（重なりを除いた数）。そのうち**役割が無いだけの物が 46**、それ以外の問題が 1 つ以上ある物が **109**。何も無い物は 57。

| 種類（重なりあり） | 数 |
|---|---|
| 役割（role）が無い | 133 |
| 44pt 未満（`hitSlop` を足して数えた。見積もり） | 74 |
| 選び・開閉の状態が読み上げに出ない | 36 |
| 名前が無い・名前だけでは区別できない | 17 |
| 入れ子（外 3・中 5） | 8 |

---

## 2. A：見た目が変わらない直し（重い順）

### A1. カードの中のボタンに読み上げで届かない【今】

iOS では、押せるカードは 1 つの要素になり、中のボタンは別の要素として出ない（`react-native` 0.85.3 の実装で確認）。

| 場所 | 届かない物 | ほかの道 | 直し方 |
|---|---|---|---|
| `app/(tabs)/calendar/index.tsx:499` | 516 写真（名前も無い）・560 候補／購入済みの切替・593 削除 | 記録の詳細に編集と削除がある | カードに `accessibilityActions`（写真・切替・削除）を足す。または本体とボタンを兄弟に分ける |
| `app/trip-list.tsx:184` | 212「この旅行を使う」 | 設定の「旅行を切り替える」 | 同じ |
| `components/domain/CurrentPlanCard.tsx:63` | 84「再試行」（契約の確認に失敗した時）。失敗した事の文は読まれるが、再試行のボタンがある事は知らされず、押せない | 同じ画面には見当たらない | 失敗の時は外側をただの `View` にする |

手本：`components/proplus/proplus-ui.tsx` の `LinkRow`（本体とリンクを分けている）。

### A2. 選び・開閉の状態が色や形だけ【今】36 か所

「どれを選んでいるか」が読み上げで分からない。直し方は全部同じ：`accessibilityState={{ selected }}`（開閉は `expanded`、入り切りは `accessibilityRole="switch"` と `checked`）を足す。

| 重さ | 場所 | 何が分からないか |
|---|---|---|
| 重い（ほかに分かる所が無い） | `app/(tabs)/history/item-edit.tsx:693,698`・`app/trip-record-add.tsx:427,430` | 候補と購入済みのどちらになっているか。保存のボタンの文も「保存する」だけ |
| 重い（ほかに分かる所が無い） | `app/trip-edit.tsx:502` | 「この旅行を使う」の手作りのスイッチ。入り切りも、スイッチである事も出ない |
| 中 | `app/(tabs)/index.tsx:1744,1752`・`app/(tabs)/converter.tsx:298,305` | 換算の向き |
| 中（お金。下の文で分かる） | `app/purchase-confirm.tsx:255` | 年額と月額の札自体からは、どちらを選んでいるか分からない。すぐ下のカードと購入のボタンの文では分かる。手本 `app/proplus/plans.tsx:182` |
| 中（保存のボタンの文で分かる） | `app/(tabs)/index.tsx:1972,1987`・`app/(tabs)/converter.tsx:452,459` | 候補と購入済みのどちらで保存するか |
| 中 | `app/(tabs)/calendar/index.tsx:319` | 日付のマス。読むのは数字だけ。月・曜日・記録の有無・今日・選択中が無い。直し：日付と件数を入れた `accessibilityLabel` と `selected` |
| 中 | `app/(tabs)/index.tsx:1134,1151`（価格 OCR／商品写真）・`app/(tabs)/history/index.tsx:242,263,275`（絞り込み）・`app/trip-create.tsx:294`・`app/trip-edit.tsx:420`（通貨） | 選んでいる物 |
| 軽い（✓ の文字は読まれる） | `app/(tabs)/index.tsx:1441,1525`・`app/currency-select.tsx:89`・`app/translation-language-select.tsx:93`・`components/domain/VoiceSelectSheet.tsx:116,133`・`components/domain/ActiveTripSwitchSheet.tsx:70` | 記号でしか分からない。`SettingRow` に `value="✓"` を渡す所（`app/data-management.tsx:220,225`）も同じ |
| 軽い | 開閉：`app/(tabs)/index.tsx:1300,1372,1381,1472,1481,2010`・`app/help.tsx:72` | 開いているか |

### A3. 結果・失敗・待ちが知らされない【今】

- **`accessibilityLiveRegion` は iOS に実装が無い**（`node_modules/react-native/React/` に 0 件。Android だけ）。付けた 15 か所は VoiceOver では何も起きない【＋】：`app/proplus/ai-translate.tsx:344,369`・`app/proplus/assist.tsx:328,510,522`・`components/proplus/assist-parts.tsx:96,105,216`・`conversation-panel.tsx:28,31`・`itinerary-read-panel.tsx:33,75,76`・`itinerary-review.tsx:67,135`
- **何の知らせも無い所**【今】
  - `components/ui/Toast.tsx`：保存しました・コピーしました。1.5 秒で消えるので、指で探しても間に合わない
  - `components/ui/ErrorMessage.tsx`・`FormInput.tsx` の `error`・`NumberInputError`：入力や購入の失敗
  - `app/(tabs)/translation.tsx`：聞き取り中・翻訳の結果・失敗
  - `app/(tabs)/index.tsx` と `components/camera/CameraPreview.native.tsx`：読み取り中・読み取った結果・読めなかった事
  - `components/live-text/PhotoTranslationPanel.tsx`：写真の翻訳の途中と結果
- 直し方：文が変わった時に `AccessibilityInfo.announceForAccessibility` を呼ぶ小さな共通の hook を作り、`Toast` と `ErrorMessage` の中で 1 回ずつ使う（使う側は変えない）。15 か所も同じ hook に
- 手本：`components/hard-delete-gate.tsx:31`・`app/trip-csv-export.tsx:50`・`components/domain/AllDataDeleteSheet.tsx:43,49`・`components/trip-delete.tsx:93`

### A4. 名前が無い・記号だけ・区別できない【今】

| 場所 | 何が起きるか | 直し方 |
|---|---|---|
| `components/photo-modal.tsx:30` | 写真を閉じる ✕。記号の名前でしか読まれない。**5 つの画面で使う**（カレンダー・記録の詳細・編集・旅行の記録・記録の追加） | `accessibilityLabel={t('common.close')}` と役割 |
| `components/fit-photo.tsx:61` を名前なしで使う 5 か所：`app/(tabs)/index.tsx:1259,1880`・`app/(tabs)/history/item-detail.tsx:184`・`item-edit.tsx:592`・`app/trip-record-add.tsx:312` | 押すと拡大する写真が、名前の無い画像になる | 名前を渡す。手本 `PhotoTranslationPanel.tsx:141` |
| `app/(tabs)/calendar/index.tsx:271,280` | 前の月・次の月が ‹ ›だけ | 名前を足す。手本 `app/trip-record-add.tsx:285,295` |
| `app/(tabs)/history/item-detail.tsx:281` | 削除がゴミ箱の絵文字だけ | 名前（削除）と役割 |
| `app/(tabs)/index.tsx:1887` | 写真を足すボタンが絵だけ | 名前を足す |
| `app/trip-records.tsx:199` | 写真がある時、名前の無いボタン | 名前を足す |
| `components/ui/PrimaryButton.tsx:21`・`SecondaryButton.tsx:20`・`CameraPreview.native.tsx:300` | 待ちの間は中身が回る印だけになり、ボタンの名前が消える | `accessibilityLabel={title}` を常に付ける |
| `components/camera/CameraPreview.native.tsx:255` | 倍率のボタンが「1x」とだけ読まれ、何のボタンか分からない | 「倍率」を入れた名前 |
| `app/trip-records.tsx:218,226,231`・`app/proplus/map.tsx:334,335`【＋】・`app/(tabs)/index.tsx:1823` | 一覧に同じ名前（編集・削除）が並び、どの記録の物か分からない | 記録の名前を入れた `accessibilityLabel`。手本 `app/proplus/notes.tsx:108,116,124` |

### A5. 入力欄とスイッチの名前

- 素の `TextInput` 22 個【今】：入力を始めると見本の文も消え、何の欄か分からない。`accessibilityLabel` に見出しと同じ文を渡す
  - `app/(tabs)/converter.tsx:325`・`app/(tabs)/history/item-edit.tsx:625,672`・`app/(tabs)/index.tsx:1786,1831`・`app/(tabs)/translation.tsx:890`・`app/currency-select.tsx:110`・`app/rate-setup.tsx:379`・`app/translation-language-select.tsx:65`・`app/trip-create.tsx:278,338,367,385,393`・`app/trip-edit.tsx:411,451,467,475,483`・`app/trip-record-add.tsx:337,367,406`
- `FormInput` 11 個【＋】：見出しは出ているが、読み上げに結び付いていない。**`components/ui/FormInput.tsx:60` で `accessibilityLabel ?? label` を渡す 1 か所の直しで全部直る**
  - `app/proplus/ai-translate.tsx:330`・`event-edit.tsx:254,262,265,266,270,299`・`place-edit.tsx:256,257,313,314`
- `Switch` 2 個【＋】：「スイッチ・オン」とだけ読まれる。`app/proplus/event-edit.tsx:260`（終日）・`reminders-edit.tsx:313`（有効）。手本 `app/fx-settings.tsx:57`

### A6. 押せる広さが 44pt 未満：74 か所（`hitSlop` で直せる）

基準は repo の決まり（`design-handoff/_common/rn-common-notes.md:149`・`design/旅レートカメラ_実装引き継ぎ資料.md:457`）。数字は `hitSlop` を足した高さの見積もり（文字の大きさは標準）。

| 高さ | 場所 |
|---|---|
| 19〜34 | `components/live-text/LocalLanguageRow.tsx:39`（翻訳タブで 34・カメラで 40）・`app/proplus/trip-hub.tsx:208`（1 行の時 19）【＋】・`app/(tabs)/index.tsx:2010,2061`（32）・`app/(tabs)/history/item-edit.tsx:717`（32・**削除**）・`app/trip-create.tsx:403`・`app/trip-edit.tsx:438,493`（32） |
| 36 | `app/(tabs)/index.tsx:1744,1752,2130`・`app/(tabs)/translation.tsx:1075`（36×36）・`app/purchase-confirm.tsx:189,194`（規約）・`app/proplus/plans.tsx:162,221,225`【＋】・`app/trip-edit.tsx:527,531`・`components/camera/CameraPreview.native.tsx:255`・`components/proplus/proplus-ui.tsx:128`【＋】 |
| 38〜40 | `app/(tabs)/index.tsx:1178,1184,1372,1381,1472,1481,1722,1729,1823,1865,2023,2101,2163,2197`・`app/(tabs)/calendar/index.tsx:593`・`app/(tabs)/converter.tsx:436`・`app/(tabs)/history/index.tsx:242,263,275`・`app/(tabs)/translation.tsx:907`・`app/data-management.tsx:251`・`app/trip-list.tsx:104`・`app/trip-records.tsx:226,231`・`components/live-text/PhotoTranslationPanel.tsx:161,165`・`SmartCameraLayer.tsx:218`・`app/proplus/trip-hub.tsx:106`【＋】・`components/proplus/proplus-shortcut.tsx:30`【＋】・`proplus-ui.tsx:52`＝`Chip`【＋】 |
| 42〜43 | `app/(tabs)/index.tsx:1134,1151,1244,1525,1928,1948`・`app/(tabs)/converter.tsx:298,305,441,452,459`・`app/(tabs)/history/item-edit.tsx:612`・`app/(tabs)/translation.tsx:862,1041,1088`・`app/trip-record-add.tsx:325`・`app/trip-records.tsx:218`・`components/live-text/LiveTranslationCamera.tsx:506`・`PhotoTranslationPanel.tsx:261,277,285`・`components/proplus/proplus-ui.tsx:21`【＋】 |
| 幅 | `app/(tabs)/calendar/index.tsx:319` 日付のマス（高さ 62・幅は 375pt の画面で約 42、320pt で約 35）。7 列なので幅は広げられない |

- `Chip` は 67 か所のうち **59 か所**で `hitSlop` が無い（8 か所は渡している）。部品の既定を上下 4 にすれば全部直る。**`pp.chips` の間は 8pt なので片側 4 が上限**（それより広いと隣に重なる）
- `app/(tabs)/index.tsx:1744,1752` は外側が `overflow: 'hidden'` なので、`hitSlop` は外へ効かない（実装で確認）。高さを変えるしかない → B9
- 42〜43pt は `hitSlop` 上下 1〜2 で足りる

### A7. 役割（role）が無い：133 か所【今】

- ボタンなのに「ボタン」と読まれない。押せる事が分かりにくい
- 部品の側の直しで広く効く物：`components/ui/SettingRow.tsx:29`（40 か所）・`components/proplus/proplus-ui.tsx:66` の `Row`（8 か所）・`:105` の `LinkRow` の本体（6 か所）
- 直接の `Pressable`・`TouchableOpacity`：`app/(tabs)/index.tsx` 39・`converter.tsx` 8・`trip-edit.tsx` 8・`calendar/index.tsx` 7・`history/item-edit.tsx` 6・`trip-records.tsx` 5・`trip-list.tsx` 5・`history/index.tsx` 5 ほか。規約とプライバシーの文（`purchase-confirm.tsx:189,194`・`plans.tsx:221,225`）は `link`
- 画面・節の題に見出し（`header`）の役割が付いているのは、AI の相談・旅程・全データ削除の 15 か所だけ。`components/ui/SettingSection.tsx`（節の題）と Pro+ の節の題 `pp.h2`（43 か所のうち 29 か所）には無く、見出しで飛べない

### A8. 飾りの読み上げ・表・画像（軽い）

- 飾りの絵文字と記号が読まれる：`app/(tabs)/index.tsx:1405` 付近（🔍）・`SaveLimitSheet.tsx:30`・`TripLimitSheet.tsx:67,80`・`purchase-complete.tsx:33,34,47`・`trip-created.tsx:51`・`purchase-restore.tsx:45`・`app-info.tsx:35`。行の右の「›」も同じ（行に名前を付ければ消える）→ `accessible={false}` など
- 比較の表は、マスが 1 つずつ別に読まれ、どの列（Free・Pro・Pro+）の値か分からない：`app/pro-features.tsx:46-58`【今】・`components/proplus/plan-compare.tsx:26-40`【＋】→ 行を 1 つの要素にして「項目・Free は…・Pro は…」と読ませる
- `app/proplus/attachments-detail.tsx:130`【＋】：画像に名前はあるが `accessible` が無い。`expo-image` は `accessible ?? false` なので、名前も読まれない → `accessible` を足す
- 指の動きだけの操作：`LiveTranslationCamera.tsx` の拡大（つまむ・2 回押す）に、ボタンの代わりが見当たらない（通常のカメラには倍率のボタンがある）。地図の長押しには、現在地・座標の手入力の代わりがある

### A9. 日本語の直書きの読み上げの名前：0 件

読み上げの名前などの指定 120 か所を構文木で調べ、日本語を直接書いた所は 0（開発用の画面を含む）。同じ道具が、画面の直書きの日本語 64 件を拾う事も確かめた。

---

## 3. B：見た目が変わる直し（Human の確認が要る一覧・重い順）

**切れるかどうかの見積もりの条件**

- 文の幅＝辞書の実際の文 × 字の大きさ × 1 字の幅の概数（**±10〜15% の誤差**。必要な幅と広さの差が 1 割以内の物は、実機で変わり得る）。タイ語・ベトナム語の結合する記号は幅 0
- 画面の幅：430・393・375・320pt。「最大」＝**標準の文字サイズの目盛りの最大（1.353 倍）**。`TEST_CHECKLIST.md:1033-1035` の合格の線に合わせた。それより上の「さらに大きな文字」（最大 3.57 倍）は合否に入れていない
- 数字の見本：金額 `¥1,234,567`・レート `1 USD = ¥156.25`・件数 12

### B1. ボタンの題が切れる（共通のボタンが高さ固定・1 行）

`components/ui/PrimaryButton.tsx`（高さ 52）・`SecondaryButton.tsx`（50）・`GhostButton.tsx`（48）は、どれも `numberOfLines={1}`・縮小なし。

- **日本語・標準の文字でも切れる見込み**【今】
  - `app/(tabs)/index.tsx:1421,1427`（値札が読めなかった時の横並び 2 つ）：文字の広さは 375pt で 110pt。「値札をもう一度読み取る」は約 187pt 要る＝430pt の画面でも切れる。「商品写真を保存」は約 119pt 要る＝393pt（広さ 119）で際どく、375pt で切れる
  - `components/domain/TripLimitSheet.tsx:99`「今の旅行を終了して、この旅行に切り替える」（約 340pt 要る・広さは 393pt で 317）。旅行を終わらせるボタンなのに、終わりまで読めない
- **他の言語で切れる**【多】：金額入りの保存ボタン（`app/(tabs)/index.tsx:2044`・`converter.tsx:470`）は 375pt で 6 言語。「候補に保存」か「購入済みで保存」かは後ろの語なので、**切れると区別が付かない**
- 直し方：3 つの部品を `height`→`minHeight`、`numberOfLines={2}`、中央揃えに（標準で 1 行に入る文の見た目は同じ）。横並びの 2 つ（`index.tsx:1420-1432`・`map.tsx:216-217,224-225`・`attachments.tsx:100-101`）は、入らない時に縦に積む

### B2. 主な金額が「…」になる【今】

| 場所 | 見積もり | 直し方 |
|---|---|---|
| `app/(tabs)/history/index.tsx:200` 残り予算（33pt・1 行・縮小なし。右の合計の列は縮まない） | 標準：日本語 375pt は 6 桁まで入り、7 桁（¥1,234,567）で切れる（必要 172・広さ 150）。393pt の 7 桁は際どい（172・168）。ベトナム語は 375pt の 6 桁で切れる。320pt は 5 桁で切れる。**最大：日本語 393pt でも 5 桁（¥12,345）で切れる**（171・152）。予算が無い時の文も、375pt でドイツ語・イタリア語・ポルトガル語・インドネシア語の 4 言語が切れる（「Nicht festgelegt」） | 標準の文字は `adjustsFontSizeToFit`＋`minimumFontScale` で入る。**最大の文字では縮小だけでは足りない**（7 桁で 0.46〜0.53 倍まで縮めないと入らない。ほかの画面の下限は 0.6）ので、右の合計の列を下へ回す |
| `app/(tabs)/history/item-detail.tsx:217` 換算した金額（38pt・1 行・縮小なし） | 標準：375pt は 8 桁まで入る。320pt は 7 桁で切れる。最大：375pt は 6 桁で切れる | 同じ |
| `app/(tabs)/calendar/index.tsx:528` 記録のカードの金額 | 写真がある記録で、7 桁の時に右のレートと重なる見込み（切れるのでなく重なる。13 言語）。5 桁でも際どい | 右の列を縮められるようにするか、金額を 1 段下へ |

自国の通貨がウォン・ドン・ルピアの人は、ふだんの買い物で 6〜8 桁になる。手本（縮小が付いている金額）：`settings.tsx:224`・`converter.tsx:363,386`・`AnalysisSummaryCard.tsx:95`（`trip-list.tsx:133` は付いているが効かない → B6）。

### B3. カメラの開始画面がスクロールしない【今】

- `app/(tabs)/index.tsx:1062` `scrollEnabled={showInputCard || !activeTrip}`。旅行がある時の開始画面は、文字を大きくして中身が画面より長くなると、下の「読み取る」や「✎ 手入力で記録」へ指が届かないおそれ。コードの注釈でも「旅行がある時は今のまま」と残してある
- 直し方：中身が画面より長い時だけスクロールを許す（標準の文字では今と同じ）。**何倍で起きるかは実機でしか分からない**

### B4. 高さが固定で、文が折り返す所（2 行目が切れる）

`height` を `minHeight` にする（標準の文字で 1 行なら同じ見た目）。

- 48pt：`app/(tabs)/converter.tsx:414`（「この金額をカメラ入力に使う →」。フランス語 43 字＝約 291pt。最大の文字で 2 行になり、48pt に入らない）【多】
- 52pt：`app/(tabs)/index.tsx:1277`・`app/(tabs)/history/item-edit.tsx:711`・`history/item-detail.tsx:286`・`app/trip-create.tsx:413`・`app/trip-edit.tsx:520`・`app/rate-setup.tsx:448`・`components/camera/CameraPreview.native.tsx:300`。文が短いので、起きるのは「さらに大きな文字」の時が主
- 今日の丸（18×18）`app/(tabs)/calendar/index.tsx` の `todayBubble`：最大の文字では 2 桁の日付（約 22pt）が丸に入らない見込み【今】

### B5. 設定の行の左の題が切れる

`components/ui/SettingRow.tsx`：題は 1 行、右の値は縮まない。値が長いほど題が消える。部品には折り返す指定 `shrinkValue` がもうあり、使うのは 3 か所だけ。直し方：下の行に `shrinkValue` を付ける。

- 標準・375pt【多】：`app/data-management.tsx:220,225`（CSV の形式。フランス語 52〜59 字。小数点の説明が切れて**2 つの行の違いが読めない**）・`:237`・`settings.tsx:306`
- 320pt【多】：`settings.tsx:315`（ドイツ語「Daten verwalten ／ 12 Einträge gespeichert」で題の広さは 75pt）・`:290`・`app/proplus/index.tsx:64,69`【＋】

### B6. 横並びが広さを超える（はみ出す・重なる）

直し方は、行に `flexWrap: 'wrap'`、または文に `flexShrink: 1`。

- 【今・多】`app/(tabs)/index.tsx:2076` 開始画面の下の「残り… | 今日…件」と「✎ 手入力で記録」：左の 2 つの文が縮まず、右のボタンの下に入り込む。375pt・標準・7 桁で 7 言語（英・独・仏・西・伊・葡・タイ）。日本語は標準で入り、最大の文字の 7 桁で超える
- 【今・多】`app/trip-records.tsx:217`（切替・編集・削除の 3 つ）：375pt で 5 言語（日本語は入る）、320pt と、最大の文字の 375pt では日本語も含む全言語。右の金額に重なる
- 【今・多】`app/trip-list.tsx:130`（残り予算と予算）：375pt で 7 言語（予算が無い時の文が長い）。日本語は 375pt の標準では入り、320pt か最大の文字で超える。金額側の `adjustsFontSizeToFit` は、親が縮まないので効かない
- 【多】`app/purchase-confirm.tsx:188`・`app/proplus/plans.tsx:220`【＋】（規約 · プライバシー。日本語は最大の文字でも入る）：320pt で 3 言語、最大で 8 言語。**購入の前に見せるリンク**
- 【多】`components/domain/TripLimitSheet.tsx:91`・`app/(tabs)/index.tsx:1718,1862`・`app/(tabs)/translation.tsx:1038`（320pt）・`app/trip-create.tsx:350`・`app/purchase-confirm.tsx:146`
- 読んで縮まない形と分かったが、見積もりでは標準の文字で収まる物：`trip-created.tsx:65-87`・`item-edit.tsx:586,655`・`trip-record-add.tsx:309,394`・`SaveLimitSheet.tsx:34`・`PhotoTranslationPanel.tsx:195`・`calendar/index.tsx` の凡例（最大の文字、または 320pt で超える）

### B7. 下タブの名前【今・多】

7 つ並び、1 つの中の左右に 5pt ずつ余白がある（`expo-router` の `BottomTabItem` の `padding: 5`）。文字に使えるのは 320pt で約 36pt・375pt で約 44pt・393pt で約 46pt・430pt で約 51pt。文字は 10pt・1 行。

- **日本語の「カレンダー」は全角 5 字で約 50pt**。393pt 以下の画面では「カレン…」になる見込み（430pt では入る）。差は 4pt ほどなので、**実機の見た目を正とする**
- 393pt で入らない見込みは 13 言語 × 7 個のうち 14 個（ドイツ語 3・フランス語 2・イタリア語 4・インドネシア語 2・スペイン語 1・ポルトガル語 1・日本語 1）。375pt で 17 個、320pt で 37 個
- 430pt でも切れる：ドイツ語「Einstellungen」（約 60pt）・イタリア語「Impostazioni」（約 57pt）「Fotocamera」（約 54pt）・インドネシア語「Terjemahan」（約 53pt）
- 大きい文字は問題なし：下タブの文字は大きくならず、長押しで大きく出る iOS の仕組みが入っている（`expo-router` の実装で確認）
- 直し方：訳を短くするか、タブの数を減らす。**タブの構成は変えてはいけない領域**で、数の案は UX-01 の設計書（`design/ux01-information-architecture-2026-12.md:85`）にもうある（そこの数字は余白 5pt を引いていない）

### B8. 中身がスクロールしない下からのシート

`components/ui/ActionSheet.tsx` に高さの上限もスクロールも無い。文字を大きくすると、上が画面の外へ出る。`PhotoChangeSheet`・`SaveLimitSheet`・`TripLimitSheet`・`app/(tabs)/index.tsx:2210` の写真のシート・`VoiceSelectSheet` の題と下のボタン。直し方：部品の中身を `ScrollView` で包む（入り切る時は同じ見た目）。手本：`AllDataDeleteSheet`・`ActiveTripSwitchSheet`。

### B9. 44pt にするのに高さを変えるしかない所【今】

`app/(tabs)/index.tsx:1744,1752`（換算の向きの切替・36pt・外側が `overflow: 'hidden'`）。`paddingVertical` を 6→10 にすると 44pt。

### B10. 1 行に切る補助の文（軽い）

- `components/ui/Toast.tsx`：1 行・1.5 秒。長い言語では読み切れない
- レートの行：`app/(tabs)/converter.tsx:282`（375pt・標準で 3 言語、最大で全言語）・`app/(tabs)/index.tsx:1396`・`history/index.tsx:160`・`trip-records.tsx:216`（320pt か最大の文字で日付が切れる）・`SmartCameraLayer.tsx:240-256`・`LiveTranslationCamera.tsx:529-535`
- `components/proplus/proplus-shortcut.tsx:76`【＋】（場所を足す行。イタリア語 42 字・375pt で 4 言語）

### B11. 行の高さが字より小さい所（軽い・実機で見る）

`ThemedText` は既定の行の高さが 24 なので、`fontSize` だけを大きくすると上下が欠けるおそれがある。タイ語・ベトナム語の記号で起きやすい。

- 字のほうが大きい：`app/app-info.tsx:35`（34/24）・`purchase-complete.tsx:33`（36/24）・`trip-created.tsx:51`（36/24）・`purchase-restore.tsx:45`（30/24）・`app/trip-record-add.tsx:292,302`（26/24）。どれも絵文字か矢印
- 文で際どい：`trip-list.tsx:103`（24/24）・`app-info.tsx:37`（22/24）・`purchase-complete.tsx:37`（21/24）

---

## 4. 辞書の長い文と、入る広さ（危ない順）

- どの言語が一番長いか（2,159 キーの幅の見積もり）：フランス語 546・ドイツ語 499・インドネシア語 221・スペイン語 208・イタリア語 175・ベトナム語 146・日本語 135・ポルトガル語 112・タイ語 52
- 短い文（日本語で 12 字ほどまで）の幅の合計は、日本語の **1.34 倍（フランス語）・1.30 倍（ドイツ語）**・1.26 倍（スペイン語・イタリア語）・1.24 倍（ポルトガル語）・1.23 倍（インドネシア語）・1.15 倍（ベトナム語）・1.00 倍（タイ語）。**横の広さではタイ語よりフランス語・ドイツ語が危ない**。タイ語は縦（記号の欠け）を見る
- 一番長い文は `proplus.assist.consent.body` のドイツ語 1,146 字（折り返してスクロールする所なので切れない）
- 見積もりで 1 言語以上が入らない所は、標準の文字で 393pt：33・375pt：45・320pt：80、最大の文字の 375pt：100（全 171 か所。複数の行に折り返すだけの物も少し混じる。下の表は、コードを読んで残した物）

`history/index.tsx:200` の行は、7 桁の金額か、予算が無い時の文の長いほう。金額が出る所は、どれも 7 桁で数えた。

表の見方：「302/110・12」＝必要 302pt・広さ 110pt・切れる言語 12。最後の列は、日本語が切れ始める条件（`430x1`＝430pt・標準。`375x1.353`＝375pt・最大。「入る」＝375pt・最大でも入る）。

| 場所と部品 | 一番長い文 | 393pt | 375pt | 320pt | 375pt・最大 | 日本語 |
|---|---|---|---|---|---|---|
| `app/(tabs)/index.tsx:1421` SecondaryButton | 「Scanner de nouveau l’étiquette de prix」fr 38字 | 302/119・12 | 302/110・12 | 302/82・13 | 408/110・13 | 430x1 |
| `app/(tabs)/index.tsx:1427` SecondaryButton | 「Guardar foto del producto」es 25字 | 201/119・10 | 201/110・10 | 201/82・13 | 272/110・13 | 393x1 |
| `components/domain/TripLimitSheet.tsx:99` PrimaryButton | 「Terminer le voyage en cours et en commencer un nouveau」fr 54字 | 462/317・8 | 462/299・9 | 462/244・10 | 625/299・13 | 393x1 |
| `app/(tabs)/index.tsx:2076` 横並び | 残り（7 桁）と「Aujourd’hui 12 enregistrements」fr | 301/244・4 | 301/226・7 | 301/171・10 | 402/188・12 | 375x1.353 |
| `app/proplus/plans.tsx:213` GhostButton | 「Zu Pro wechseln (ab dem nächsten Verlängerungstermin)」de 53字 | 402/333・5 | 402/315・6 | 402/260・9 | 544/315・10 | 375x1.353 |
| `app/(tabs)/index.tsx:2044` PrimaryButton | 「Enregistrer ¥1,234,567 comme envisagé」fr 37字 | 326/291・3 | 326/273・6 | 326/218・12 | 442/273・13 | 320x1 |
| `app/(tabs)/index.tsx:2117` PrimaryButton | 「Enregistrer ¥1,234,567 comme envisagé」fr 37字 | 326/323・1 | 326/305・2 | 326/250・8 | 442/305・10 | 375x1.353 |
| `app/(tabs)/converter.tsx:470` PrimaryButton | 「💾 Enregistrer ¥1,234,567 comme envisagé」fr 39字 | 348/317・2 | 348/299・6 | 348/244・10 | 471/299・13 | 320x1 |
| `app/(tabs)/history/index.tsx:200` 1行 | 「Nicht festgelegt」de 16字 | 244/194・5 | 244/176・10 | 222/107・13 | 246/91・13 | 375x1 |
| `app/(tabs)/history/item-detail.tsx:217` 1行 | 「¥1,234,567」ja 10字 | 入る・0 | 入る・0 | 209/175・13 | 283/196・13 | 320x1 |
| `app/(tabs)/calendar/index.tsx:528` 横並び | 金額「ประมาณ ¥1,234,567」とレート th | 194/126・13 | 194/108・13 | 194/53・13 | 250/77・13 | 393x1 |
| `app/trip-records.tsx:217` 横並び | 切替・「Bearbeiten」・「Löschen」de | 205/200・2 | 205/182・5 | 205/127・13 | 261/148・13 | 320x1 |
| `app/trip-list.tsx:130` 横並び | 「Budget non impostato」と予算 it | 413/325・7 | 413/307・7 | 413/252・13 | 559/307・13 | 320x1 |
| `app/data-management.tsx:225` SettingRow | 「Séparé par des points-virgules (séparateur décimal «,») ／ ✓」fr 59字 | 390/285・7 | 390/267・8 | 390/212・9 | 527/264・10 | 320x1 |
| `app/data-management.tsx:220` SettingRow | 「Séparé par des virgules (séparateur décimal «.») ／ ✓」fr 52字 | 340/285・6 | 340/267・6 | 340/212・8 | 460/264・9 | 375x1.353 |
| `app/data-management.tsx:237` SettingRow | 「Elimina tutta la cronologia di questo viaggio」it 45字 | 303/301・1 | 303/283・1 | 303/228・7 | 410/283・7 | 入る |
| `app/data-management.tsx:207` SettingRow | 「Export en cours… ／ 12 enregistrements」fr 37字 | 入る・0 | 124/111・1 | 124/56・5 | 167/68・6 | 入る |
| `app/(tabs)/settings.tsx:315` SettingRow | 「Daten verwalten ／ 12 Einträge gespeichert」de 41字 | 入る・0 | 入る・0 | 114/75・5 | 154/78・7 | 入る |
| `app/(tabs)/settings.tsx:306` SettingRow | 「Récupération automatique du taux de change」fr 42字 | 314/301・2 | 314/283・2 | 314/228・6 | 424/283・6 | 入る |
| `app/(tabs)/settings.tsx:290` SettingRow | 「Impostazioni tasso ／ 1 USD = ¥156.25」it 36字 | 入る・0 | 入る・0 | 132/115・4 | 179/133・6 | 入る |
| `app/pro.tsx:173` GhostButton | 「Veja as diferenças em relação ao plano gratuito」pt 47字 | 入る・0 | 331/315・1 | 331/260・6 | 448/315・7 | 入る |
| `app/trip-records.tsx:317` SecondaryButton | 「★ Kelola banyak perjalanan dengan Pro」id 37字 | 入る・0 | 306/296・1 | 306/241・7 | 414/296・8 | 入る |
| `components/domain/TripLimitSheet.tsx:100` SecondaryButton | 「★ Kelola banyak perjalanan dengan Pro」id 37字 | 入る・0 | 306/296・1 | 306/241・7 | 414/296・8 | 入る |
| `components/domain/TripLimitSheet.tsx:103` PrimaryButton | 「★ Kelola banyak perjalanan dengan Pro」id 37字 | 入る・0 | 306/299・1 | 306/244・7 | 414/299・8 | 入る |
| `components/domain/TripLimitSheet.tsx:91` 横並び | 「Voyages actifs autorisés en version gratuite と Jusqu’à 12」fr 57字 | 入る・0 | 入る・0 | 325/284・2 | 440/339・8 | 入る |
| `app/purchase-confirm.tsx:188` 横並び | 規約・プライバシーの 2 つのリンク fr | 入る・0 | 入る・0 | 304/256・3 | 408/311・8 | 入る |
| `app/purchase-confirm.tsx:146` 横並び | 「Ca. ¥9,800 pro Monat と Nicht verfügbar/Monat」de 45字 | 321/321・1 | 321/303・2 | 321/248・9 | 417/303・11 | 320x1 |
| `app/(tabs)/converter.tsx:282` 1行 | 「USD · Tasso non impostato」it 25字 | 158/146・2 | 158/128・3 | 139/61・10 | 188/64・13 | 320x1 |
| `app/(tabs)/index.tsx:1413` PrimaryButton | 「✎ Masukkan jumlah secara manual」id 31字 | 入る・0 | 274/273・1 | 274/218・5 | 371/273・7 | 入る |
| `app/(tabs)/index.tsx:1284` SecondaryButton | 「🖼  Aus der Fotomediathek wählen」de 31字 | 入る・0 | 入る・0 | 271/247・2 | 367/302・4 | 入る |
| `app/(tabs)/index.tsx:1396` 1行 | 「¥1,234,567 → ¥1,234,567」es 23字 | 入る・0 | 入る・0 | 170/123・11 | 230/141・13 | 320x1 |
| `app/(tabs)/index.tsx:1718` 横並び | 「Masukkan jumlah secara manual」と 2 つのリンク id | 350/307・2 | 350/289・4 | 350/234・7 | 470/289・9 | 375x1.353 |
| `app/(tabs)/index.tsx:1862` 横並び | 「Photo à conserver dans l’Historique」とリンク fr | 326/307・1 | 326/289・1 | 326/234・5 | 441/289・8 | 入る |
| `app/(tabs)/translation.tsx:1038` 横並び | 読み上げ・設定・コピーの 3 つ es | 入る・0 | 入る・0 | 304/250・8 | 356/305・5 | 320x1 |
| `app/trip-create.tsx:350` 横並び | 「Vista previa de la conversión と ¥1,234,567 = ¥1,234,567」es 55字 | 338/329・2 | 338/311・2 | 338/256・10 | 457/311・11 | 320x1 |
| `components/live-text/LiveTranslationCamera.tsx:554` PrimaryButton | 「Aufnehmen und ausführlich übersetzen」de 36字 | 入る・0 | 309/303・1 | 309/248・3 | 418/303・6 | 入る |
| `app/proplus/map.tsx:216` SecondaryButton | 「Jangan tambah」id 13字 | 123/119・1 | 123/110・2 | 123/82・6 | 167/110・6 | 入る |
| `app/proplus/map.tsx:217` PrimaryButton | 「Punkt verwenden」de 15字 | 138/122・6 | 138/113・9 | 138/85・10 | 186/113・12 | 375x1 |
| `app/proplus/map.tsx:224` SecondaryButton | 「Minha localização」pt 17字 | 142/135・2 | 142/126・2 | 142/98・7 | 192/126・9 | 入る |
| `app/proplus/map.tsx:225` PrimaryButton | 「Tambah tempat」id 13字 | 入る・0 | 入る・0 | 125/101・7 | 170/129・7 | 入る |
| `app/proplus/attachments.tsx:100` PrimaryButton | 「Aggiungi immagine」it 17字 | 150/138・3 | 150/129・4 | 150/101・6 | 203/129・6 | 入る |
| `app/proplus/attachments.tsx:101` PrimaryButton | 「Ajouter une URL」fr 15字 | 入る・0 | 130/129・1 | 130/101・6 | 176/129・6 | 入る |
| `app/proplus/ai-translate.tsx:304` PrimaryButton | 「Zustimmen und KI-Übersetzung nutzen」de 35字 | 310/291・2 | 310/273・4 | 310/218・8 | 420/273・9 | 入る |
| `app/proplus/ai-translate.tsx:363` GhostButton | 「Informar de una traducción incorrecta o inapropiada」es 51字 | 360/307・5 | 360/289・6 | 360/234・11 | 487/289・11 | 320x1 |
| `components/proplus/itinerary-review.tsx:71` SecondaryButton | 「Remettre le texte scanné dans le champ de saisie」fr 48字 | 393/318・4 | 393/300・4 | 393/245・7 | 531/300・9 | 入る |
| `components/proplus/itinerary-review.tsx:119` SecondaryButton | 「Mettre la suite dans le champ de saisie」fr 39字 | 入る・0 | 308/300・1 | 308/245・7 | 417/300・8 | 入る |
| `components/proplus/proplus-shortcut.tsx:76` 1行 | 「Aggiungi il luogo a questa registrazione ›」it 42字 | 263/234・3 | 263/216・4 | 263/161・9 | 356/194・9 | 入る |
| `app/proplus/event-edit.tsx:305` SecondaryButton | 「Adicionar ao calendário do aparelho」pt 35字 | 入る・0 | 入る・0 | 281/247・4 | 380/302・4 | 入る |
| `app/proplus/lists.tsx:200` SecondaryButton | 「Copier depuis un voyage précédent」fr 33字 | 入る・0 | 入る・0 | 277/247・3 | 374/302・5 | 入る |
| `app/proplus/index.tsx:69` SettingRow | 「Archivos adjuntos ／ 12 archivos adjuntos」es 40字 | 入る・0 | 入る・0 | 126/97・1 | 170/107・1 | 入る |
| `app/proplus/index.tsx:64` SettingRow | 「Programme du voyage ／ 12 événements」fr 35字 | 入る・0 | 入る・0 | 157/130・1 | 213/152・2 | 入る |
| `app/(tabs)/history/index.tsx:160` 1行 | 「¥1,234,567 ・ 2026/12/24」ja 23字 | 入る・0 | 入る・0 | 139/127・13 | 188/148・13 | 320x1 |
| `app/trip-records.tsx:216` 1行 | 「¥1,234,567 ・ 2026/12/24」ja 23字 | 入る・0 | 入る・0 | 139/127・13 | 188/148・13 | 320x1 |

全部の一覧は `width.txt`（171 か所）。

---

## 5. 問題が無かった所・手本

- `StepButton`・`KeyboardDoneBar`・`CategorySelector`・`SpendBarChart`・`AnalysisSummaryCard`・`PhotoZoomViewer`・`SmartCameraLayer` のスイッチ・`itinerary-row.tsx` のチェック
- 完全削除の確認（`hard-delete-gate.tsx`・`trip-delete.tsx`）：後ろの画面を読ませない・途中と結果を知らせる・押せない間は状態を出す
- `ActionSheet` の背景：名前と役割があり、閉じない時は読ませない
- `allowFontScaling={false}`（文字の拡大を止める指定）は 0 か所。拡大の上限は分析の 2 つのカードだけ

## 6. 確かめられなかった事（実機でしか分からない）

1. 名前の無いボタンや写真・✕・‹・🗑・✓ を、VoiceOver が実際に何と読むか
2. 実際の字の幅。上の数字は全部見積もり。特に、差が 1 割以内の物・下タブの「カレンダー」・393pt の 7 桁
3. タイ語・ベトナム語の記号の上下が欠けるか（B11）
4. 文字を最大にした時に、カメラの開始画面で「読み取る」に届くか（B3）。シートの上が画面の外へ出る倍率（B8）
5. 地図（`react-native-maps`）のピンと長押しが VoiceOver でどう動くか
6. 押せる広さの実際の数字（余白とボタンの大きさからの計算）
7. 読み上げの順番と、画面が変わった時にどこから読むか
8. 幅 320pt の端末の条件（375pt の端末で「画面表示の拡大」を使った時、という理解。Apple の資料では確かめていない）
9. 写真の上の文など、色の濃さの差（コントラスト）。発注の範囲外なので見ていない

## 7. 点検の方法と、道具の限り

- 構文木（TypeScript）で、届く tsx の押せる物・入力欄・文を全部取り出し、余白と字の大きさから広さを計算した。その後、取り出した物の一覧をもとに、全画面と共通の部品のコードを読んで本物かを見た
- 道具の答え合わせ：悪い例（`photo-modal` の ✕・`FormInput`・`SettingRow`）を拾い、良い例（`StepButton`・`KeyboardDoneBar`）を拾わない事を先に確かめた
- 広さの計算の限り：条件で出し分ける所は小さい側で数えた。部品の外の余白は、部品だけを見た時は左右 16pt ずつと置いた
- 流していない物：`npm test`・`tsc`・lint（何も変えていないので不要）。Expo の資料はネットで見ていない（外部へつながない決まりのため）。`react-native`・`expo-router`・`expo-image` の動きは `node_modules` の中の実装を読んだ
- **決まりを 1 回外した**：発注書の「空きが 2GB 未満なら待つ」に対し、最初の数える道具（`count.mjs`。ファイルを読むだけ・数秒）を、空き 1.35GB の時に流した。その後は、空きを測って 2GB 以上になるまで待つ `run.sh` を通した（通していないのは、保存済みの一覧を読むだけの `rep1.mjs` と、この `report.md` の文を置き換えた `fix.mjs` の 1 回）
- 道具と生の一覧は同じフォルダー：`scan.json`（全部の押せる物と文）・`press-list.txt`（素の 227）・`width.txt`／`width.json`（幅）・`tally.mjs`（件数の数え方）
