# GX-09 翻訳機能の一般化：設計書（2026-12-03・第1版）

| 項目 | 内容 |
|---|---|
| 要求 | GX-09「翻訳機能の一般化（翻訳先＝表示言語・基準通貨が円でない旅行・『円の旅行なら翻訳不要』の一般化・スマートカメラの訳先）」 |
| 対象 | アプリ `trc-tier-foundation`（branch `feat/i18n-multicurrency`・HEAD `9fbd68f`）。行番号はすべてこの HEAD のもの |
| 範囲 | 端末内の翻訳（翻訳タブ・写真翻訳・カメラ翻訳・スマートカメラ・メモ候補の翻訳）・翻訳の画面の換算の表示・Pro+ の AI 翻訳の「自分の言語」 |
| 範囲外 | 中継（`tabirate-ai-gateway`）の変更（＝GX-10。§7 で境目を書く）・OCR の通貨ごとの価格の解析（GX-19）・DB の版・保存の経路・利用枠とプランの判定・13言語の訳文の品質（GX-17）・表示言語の決め方そのもの（GX-02） |
| 前提の文書 | `design/world-data-architecture-2026-12.md`（§2-4・§2-7・§3-5・INV-12・INV-21・INV-22）・`design/gx05-home-currency-design.md`（§12-2 S9）・Vault `旅レートカメラ_GX10_AI翻訳の言語一般化_原価評価・技術設計_2026-12-01.md` |
| 読む人 | この設計を実装する担当（文脈を持たない）。質問なしで実装とテストを書けることを目標にする |
| 行番号の注意 | 辞書（`src/i18n/dict/*.ts`）は書いた時点で別の担当が作業ツリーで変更中だった。本書の辞書の行番号は HEAD `9fbd68f` の物（`git show HEAD:src/i18n/dict/ja.ts` で確かめた）。実装の時はキーの名前で探す |

## 0. 用語

| 語 | 意味 |
|---|---|
| L（現地通貨） | 旅行の `trips.base_currency`。値札の通貨 |
| H（基準通貨） | 旅行の `trips.target_currency`（※発注書の `trips.home_currency` は**列の名前ではない**。DB の列は `target_currency`。記録を読む時だけ `home_currency` という読み出し専用の列が付く：`src/utils/home-currency-core.ts:1-10`） |
| 国内 | L＝H。換算しない（`isDomesticTrip`・`home-currency-core.ts:82-86`） |
| 表示言語 | アプリの画面の言語（`src/i18n/i18n-core.ts:29` の13言語 `APP_LANGUAGES`）。`SHOW_MULTILINGUAL_UI=false`（`src/config/feature-flags.ts:50`）の間は、開発版以外は常に `ja`（`i18n-core.ts:195-202`・`src/i18n/index.ts:34`） |
| 訳先（target） | 翻訳の出力の言語 |
| 訳元（source） | 翻訳の入力の言語。Apple Translation（端末内の翻訳）は訳元を明示して渡す作り（`modules/translation/ios/TabirateTranslationModule.swift:41-49・78`・`src/config/translation-languages.ts:9-12`） |
| 文字種 | 1行の文字の種類（ハングル・タイ文字・かな・漢字・ラテン文字・キリル文字）。`detectDominantScript`（`src/lib/live-text-core.ts:116-128`） |
| 旧い表（legacy の表） | 今の `CURRENCY_TRANSLATION_SOURCE`（`src/config/translation-languages.ts:20-30`）。7通貨の訳元（USD・GBP・EUR→en、KRW→ko、TWD→zh-Hant、THB→th、JPY→null＝訳さない） |
| 7通貨 | 公開中の版の通貨（USD・KRW・TWD・THB・EUR・GBP・JPY）。`LEGACY_CURRENCY_CODES`（`src/constants/currencies.ts:93`） |
| 26通貨 | W-03 で足した通貨（`currencies.ts:50-75`）。**公開中の版には無い**（この branch だけ） |
| 中継 | AI 翻訳の中継サーバー `tabirate-ai-gateway`（読むだけ。HEAD `2fc5fc8`） |

---

## 1. 今の実装の棚卸し

### 1-1. 機能ごとの表（訳元・訳先・換算の通貨の決め方）

| # | 機能 | 入口（ファイル:行） | 訳元の決め方 | 訳先の決め方 | 換算 | 円・日本語の前提がある所 |
|---|---|---|---|---|---|---|
| F1 | 翻訳タブ：テキスト・音声入力・読み上げ | `src/app/(tabs)/translation.tsx:306-313`・`:470-500` | 初期値＝旅行の L から旧い表（`getTranslationSourceLanguage(activeTrip.base_currency)`・`:308`）→ `resolveInitialLanguages`（`src/lib/text-translation-core.ts:48-71`）。旅行なし・JPY は `en`。利用者が選び直せる（その場だけ。保存しない・`:166-173`・`:383-433`） | 初期値＝**`ja` 固定**（`DEFAULT_TARGET_LANGUAGE`・`text-translation-core.ts:15`・`:56-58`）。利用者が選び直せる | なし | `DEFAULT_TARGET_LANGUAGE='ja'` |
| F2 | 翻訳タブ：写真翻訳 | `translation.tsx:334-339`・`src/hooks/use-photo-translation.ts:167`・`src/components/live-text/PhotoTranslationPanel.tsx:57-70・96-101・241-242` | F1 の訳元。段落ごとに文字種で補正（`resolveSourceLanguageForText`・`live-text-core.ts:172-199`） | F1 の訳先 | 値札の額に「約¥」。`translation.tsx:323-332`（`resolveTripPriceConversion` と `yenOnlyConversionEnabled`） | `translation-price-format.ts:17-22`（**「約」を直書き**・`formatJpy`）・`live-text-core.ts:1518`（`base_currency === 'JPY'` なら換算しない） |
| F3 | 翻訳タブ：カメラ翻訳 | `translation.tsx:1128-1135`・`src/components/live-text/LiveTranslationCamera.tsx:142-150・289・302・309-327・537・571-594` | F1 の訳元＋行ごとの文字種 | F1 の訳先 | F2 と同じ。枠の下の一覧の見出し「見えている価格（円換算）」とレートの行（`formatRate`・`:572`） | `:150`（門）・`:572`（`formatRate`＝円のレートの書式）・辞書 `liveTranslation.list.prices`（`ja.ts:683`） |
| F4 | スマートカメラ（メインカメラの層） | `src/app/(tabs)/index.tsx:994-1006`・`src/components/camera/CameraPreview.native.tsx:246-256`・`src/components/live-text/SmartCameraLayer.tsx:62-229` | 旧い表（`index.tsx:996`）。**null（JPY・26通貨）なら層そのものを出さない**（`:998-999`）。行ごとに文字種で補正（`SmartCameraLayer.tsx:97・112`） | **`ja` 固定**（`DEFAULT_TARGET_LANGUAGE`・`index.tsx:1001`） | 「約¥」の額（`SmartCameraLayer.tsx:116-123`）。H≠JPY では `conversionRate: null` で換算の行を消す（`index.tsx:1005`・W-05 の仮の止め） | `index.tsx:995`（「JPY（国内）旅行では翻訳も円換算も不要」）・`SmartCameraLayer.tsx:123`（`formatJpy`）・辞書 `smartCamera.toggle.*`・`smartCamera.hint`（`ja.ts:686-689`「翻訳・円換算」） |
| F5 | メモ候補の翻訳（メインカメラの OCR の後） | `index.tsx:564-621` | 旧い表（`:569`）。null なら翻訳しない（`:570-573`） | **`ja` 固定**（`MEMO_TRANSLATION_TARGET_LANGUAGE`・`src/lib/translation-service.ts:31・357`） | なし | 候補を押すと**訳文がメモに入り、記録と一緒に保存される**（`src/utils/memo-candidate-insert.ts:13-30`。利用者が押した時だけ） |
| F6 | AI 翻訳：テキスト（Pro+） | `src/app/proplus/ai-translate.tsx:63-64・132-155・244-248` | 向き（`from_ja`／`to_ja`）＋相手の言語（`partnerLang`）。片方は**必ず `ja`**（`src/lib/ai/ai-translation-core.ts:19-36・62-64`） | 同左 | なし | `AiDirection = 'from_ja' \| 'to_ja'`・辞書 `aiTranslate.direction.fromJa/toJa`「日本語 → 相手の言語」 |
| F7 | AI 翻訳：音声（Pro+） | `src/lib/ai/ai-gateway-types.ts:38`・`ai-gateway-client.ts:132`・`src/hooks/use-voice-session.ts` | `direction`＋`lang`（WebSocket の引数） | 同左 | なし | F6 と同じ |
| F8 | 翻訳の PoC（開発版だけ） | `src/app/translation-poc.tsx:3・31・91` | 固定の見本 | `ja` 固定 | なし | 開発版だけ（`__DEV__` でない時は何もしない）。**この設計では変えない** |

補足（どの機能にも効く物）：
- 端末内の翻訳の対応言語の正本は実機の `getSupportedLanguages()`（`TabirateTranslationModule.swift:28-35`・`src/config/translation-language-names.ts:4-8`）。アプリは静的な対応表を持たない作り
- 言語の組の可否は `getAvailability`（`installed`／`supported`／`unsupported`）で確かめ、未導入はダウンロードの案内（`liveTranslation.notice.needsDownload`）・非対応は `liveTranslation.notice.unsupported` を出す（`SmartCameraLayer.tsx:175-190`・`src/hooks/use-live-text-translation.ts:174-192`）
- 文字認識（OCR）の言語：メインカメラ・スマートカメラは L から（`src/config/ocr-languages.ts:13-27`。26通貨は `en-US` だけ）、翻訳タブは訳元から（`getVisionLanguagesForSource`・`live-text-core.ts:206-230`）。**訳先は OCR に関係しない**
- 価格の読み取りは 26通貨では空（OCR の門 `ocrPriceReadingEnabled`・`src/utils/extract-prices.ts:244-261`）。ライブの換算の通貨の印は7通貨だけを知っていて、`$` は TWD 以外 USD と読む（`live-text-core.ts:1527-1541`）。**26通貨の値札の換算は GX-19（W-20）まで出ない**
- 端末内の翻訳はプランで分けていない（無料版・Pro・Pro+ の全員。`translation.tsx`・`index.tsx` のスマートカメラにプランの判定は無い）。AI 翻訳は Pro+ だけ（`canEditProPlusData`・`ai-translate.tsx:56-58`）。利用枠の判定（`src/config/limits.ts`）は保存の件数・旅行の数だけで、翻訳を数えない

### 1-2. 「円の旅行なら翻訳は不要」の判定がある所

| 場所 | 中身 | 隠している物／出している物 |
|---|---|---|
| `src/config/translation-languages.ts:27-29` | `JPY: null`（「翻訳先が ja なので ja→ja」） | JPY の旅行でスマートカメラ（F4）とメモ候補の翻訳（F5）を止める。翻訳タブ（F1）では初期の訳元が `en` になる |
| 同 `:17-19`・`:38-42` | 表に無い通貨（26通貨）も null | 26通貨の旅行ではスマートカメラ・メモの翻訳が**出ない**（例：CHF・CNY の旅行） |
| `index.tsx:994-1006` | `smartCameraSourceLanguage != null` の時だけ層を作る | JPY・26通貨ではスマートカメラの層（翻訳も換算も）が出ない |
| `live-text-core.ts:1511-1524` | `resolveTripPriceConversion`：`base_currency === 'JPY'` なら null | 翻訳タブで、L＝JPY の旅行は換算を出さない。**H≠JPY・L＝JPY（訪日の旅行者）でも出さない** |
| `home-currency-core.ts:88-97` | `yenOnlyConversionEnabled(home)`：`home === 'JPY'` の時だけ真 | H≠JPY の旅行では、スマートカメラ・翻訳タブ・カメラ翻訳の換算の行・額・レートの行を出さない（W-05 の仮の止め）。3つの入口：`index.tsx:1005`・`translation.tsx:328`・`LiveTranslationCamera.tsx:150` |

### 1-3. 通貨から言語を決める表

- 訳元：`translation-languages.ts:20-30`（7通貨。EUR は「Vision OCR が en-US なので en」・`:35-36`）。26通貨は値を決めていない（`world-data-architecture-2026-12.md:233`「言語を決めるのは GX-09・GX-19」・`:271`）
- OCR：`ocr-languages.ts:13-21`（7通貨）。26通貨は `en-US`（値を決めるのは GX-19）
- 翻訳タブの OCR：訳元→Vision の言語（`live-text-core.ts:206-230`。`id` は無いので `en-US` だけ）
- **多言語の通貨への答えは今は無い**：EUR は常に `en`、CHF・CAD・SGD・INR・HKD・MYR・PHP などは null（翻訳しない）

### 1-4. 表示言語と訳先の結びつき

**無い**。訳先はどこも `ja` の固定（F1 の初期値・F4・F5）か、利用者の選択（F1〜F3）。表示言語は `useAppLanguage()`（`src/i18n/index.ts:107-109`）で読めるが、翻訳のどこからも呼んでいない。言語の名前は表示言語で出す（`getLanguageDisplayName(code, t)`・`translation-language-names.ts:61-64`。辞書にある名前は22コード・`:27-52`。無いコードはコードのまま出す）。

### 1-5. 換算の表示を作る関数と引数（表示だけの経路と保存の経路を分けて）

| 経路 | 関数・行 | レート | 丸め・書式 |
|---|---|---|---|
| **表示だけ**：スマートカメラの「約¥」 | `SmartCameraLayer.tsx:116-123`：`convert(entry.amount, rate, 'TO_JPY')`（`src/utils/currency.ts:29-38`＝額×レート）→ `t('smartCamera.approxJpy', { amount: formatJpy(...) })` | `index.tsx:294` の `rate`（旅行あり：国内なら1・それ以外 `manual_rate`／旅行なし：円を軸の予備の表 `rates[L]`・`:293`）。H≠JPY では null | `formatJpy`（`src/utils/format.ts:21-24`：`Math.round`・`ja-JP` の3桁区切り・`¥`）。有限でない時は額を出さず「レート未設定」（`converter.rateUnset`・`:213-216`） |
| **表示だけ**：翻訳タブの「約¥」 | `translation-price-format.ts:17-22`：`convert(...)` → `` `約${formatJpy(...)}` `` | `trips.manual_rate`（`resolveTripPriceConversion`・`live-text-core.ts:1515-1524`。不正・0以下は0） | `formatJpy`。**額が0以下なら null（「レート未設定」）**（スマートカメラは `> 0` を見ない。違いを残す） |
| **表示だけ**：カメラ翻訳のレートの行 | `LiveTranslationCamera.tsx:572`：`formatRate(rate, currency, rateLabels)` | 同上 | `formatRate`（`format.ts:50-58`：`1 USD = ¥152.50`） |
| **表示だけ**：メインの換算カード（GX-06 で対応済み） | `index.tsx:1293-1299・1371・1426` の `formatHomeAmount(…, homeCurrency)` | `index.tsx:294` の `rate` | `formatHomeAmount`（`format.ts:78-81`：H＝JPY は `formatJpy`、他は `formatMoney`） |
| **保存** | `src/hooks/use-history.ts:109-112` → `runSaveEntryFlow`（`src/hooks/use-history-core.ts:48`）。4つの値は `deriveEntryAmounts`（`src/utils/save-values-core.ts`）・`index.tsx:312` | `index.tsx:294` の `rate` | GX-06 で済み。**GX-09 は触らない** |

基準通貨で書く関数は既にある：`formatHomeAmount`（額）・`formatTripRate`（レートの行。H＝JPY は今の `formatRate` をそのまま呼ぶ・`format.ts:105-110`）・`homeSymbol`・`formatMoney`／`describeRate`（`src/utils/money-core.ts:171-229`）。

### 1-6. 文言（円・日本語を前提にした辞書のキー。13言語とも同じキー）

| キー（`src/i18n/dict/ja.ts` の行） | ja の値 | 前提 | 使う所 |
|---|---|---|---|
| `smartCamera.toggle.a11y`（686） | かざして翻訳・円換算 | 円 | `SmartCameraLayer.tsx:162` |
| `smartCamera.toggle.on`（687）／`.off`（688） | 翻訳・円換算 ON／OFF | 円 | `SmartCameraLayer.tsx:169`（**検品の指摘：円以外の旅行でもそのまま出ている**） |
| `smartCamera.hint`（689） | 商品名や値札にかざすと、翻訳と円換算を表示します | 円 | `SmartCameraLayer.tsx:226` |
| `liveTranslation.list.prices`（683） | 見えている価格（円換算） | 円 | `LiveTranslationCamera.tsx:571` |
| `smartCamera.approxJpy`（685） | 約{amount} | **値は通貨に依らない**（キーの名前だけ円） | `SmartCameraLayer.tsx:123` |
| `photoTranslation.price.jpyWrap`（646） | （{jpy}） | 値は通貨に依らない | `PhotoTranslationPanel.tsx:68` |
| `aiTranslate.direction.fromJa`（1103）／`.toJa`（1104） | 日本語 → 相手の言語／相手の言語 → 日本語 | 日本語 | `ai-translate.tsx:244-245` |
| （直書き）`translation-price-format.ts:21` | 「約」 | 日本語 | 翻訳タブの価格。**英語の画面でも「約¥2,038」と出る**（ja-literals の基準値 `ja-literals-baseline.json:8` に1件） |

辞書の他の翻訳の文（`translation.*`・`liveTranslation.notice.*`）は `{language}` を受ける形で、円・日本語の前提は無い。`i18n-glossary.test.mjs:85-87` が `liveTranslation.list.prices`・`smartCamera.toggle.on/off` の訳語を固定している。

### 1-7. 既存のテストが固定しているもの

| テスト | 固定している物 | GX-09 での扱い |
|---|---|---|
| `src/utils/yen-only-conversion.test.mjs:20-75` | 門は H＝'JPY' の時だけ真（33通貨・不正値）・3つの入口のソースの形（`:42・63・72` の正規表現） | U1 で**置き換える**（消さずに、新しい門の性質と入口の形へ書き直す。§6） |
| `src/utils/home-format-callers.test.mjs:18-22・43-46・48` | `formatJpy(` を直接呼んでよいのは `format.ts`・`SmartCameraLayer.tsx`・`translation-price-format.ts`、`formatRate(` は `format.ts`・`LiveTranslationCamera.tsx`（理由「GX-09」） | U1 で表から3つを消す（＝機械で判定できる合格の線） |
| `src/lib/translation-price.test.mjs:55-72・74・182-186` | `resolveTripPriceConversion` の結果・円の額の例 | U1 で関数を消し、`:55-72` の3つの試験は `conversion-display.test.mjs` の同じ意味の行へ移す（L＝H の規則。7通貨×H＝JPY の値は同じ）。`:74・182-186` の額の例はテストの中の `convert` の写し（`:39`）で計算しているので変えない。`formatTranslationPrice`（戻り値を `{ foreign, home }` に変える）を直接確かめるテストは今は無いので、`conversion-display.test.mjs` に足す（「約」を除いた `'¥2,038'`。「約」は部品が辞書で付け、§6-2 の前後比較で「約¥2,038」と同じことを確かめる） |
| `src/lib/text-translation-core.test.mjs:46-98` | `resolveInitialLanguages` の初期値（訳先 `ja`・`['de','fr']` なら `de`） | U4 で引数を足すが、**引数を省いた時の値は1つも変えない** |
| `src/lib/ai/ai-translation-core.test.mjs`・`src/i18n/gx07g-screens.test.mjs:348-349・454-455` | AI の向きの型・辞書の値・`const req = { text, direction, partnerLang: partner };`・`` const body = `${direction}|${partner}|${text}`; `` | U7 で**この2行は変えない**設計にする（§4-6） |
| `src/i18n/i18n-dict.test.mjs:31-44` | 13言語の辞書が ja と同じキー・同じ補間名 | キーを足す単位は13言語すべてに足す |
| `src/constants/currencies.test.mjs:192-205` | `getTranslationSourceLanguage` の7通貨の値・表に無い通貨は null・`translation-languages.ts` が `Partial<Record<…>>` | U5 で `translation-languages.ts` を消す時に直す（7通貨の値の検査は `LEGACY_JA_SOURCE` へ移す） |
| `src/i18n/gx08b-names.test.mjs:88-89` | `KNOWN_LANGUAGE_CODES` が前の22コードと完全一致 | U5 で9コードを足す（期待の一覧を直す。前の22コードの名前は変えない） |
| `src/i18n/i18n-glossary.test.mjs:78-87` | 「換算」の訳語（en は convert／conversion を含む・ko 환산・zh-Hant 換算）と、例外のキー（`liveTranslation.list.prices`・`smartCamera.toggle.on/off`） | 今のキーは変えないので例外の行もそのまま。新しい `{currency}換算` のキーは訳語の規則に従って訳す（例外にしない） |
| `src/i18n/ja-literals.test.mjs` | 日本語の直書きの件数 | 増やさない。`translation-price-format.ts` の1件は U1 で消えるので基準値を下げる |
| `src/lib/live-text-*.test.mjs`・`src/utils/extract-prices-gate.test.mjs` | 文字種・価格の抽出・OCR の門 | 変えない（GX-09 は既存の関数を書き換えない） |

### 1-8. 世界公開で壊れる／不自然になる所（重い順）

| 順 | 何が起きるか | 原因（ファイル:行） | 直す単位 |
|---|---|---|---|
| 1 | **英語・韓国語などの利用者に、訳が日本語で出る**（スマートカメラ・メモ候補・翻訳タブの初期値） | 訳先の `ja` 固定（`index.tsx:1001`・`translation-service.ts:31`・`text-translation-core.ts:15`） | U4 |
| 2 | **円以外の基準通貨の旅行で、換算が一切出ない**（W-05 の仮の止め。正しい額を出せるのに出していない） | `yenOnlyConversionEnabled`（3つの入口） | U1 |
| 3 | **訪日の旅行者（L＝JPY・表示が ja 以外）にスマートカメラが出ない**。翻訳タブも換算を出さない | `JPY: null`（`translation-languages.ts:29`）・`base_currency === 'JPY'`（`live-text-core.ts:1518`） | U1（換算）・U4（翻訳） |
| 4 | **26通貨の旅行でスマートカメラ・メモの翻訳が出ない**（CHF・CNY・MXN・VND など） | 旧い表に値が無い（`translation-languages.ts:17-19`） | U4 |
| 5 | 円以外の旅行でスマートカメラの切り替えが「翻訳・円換算 ON」と出る（検品の指摘） | `smartCamera.toggle.*`（`ja.ts:686-689`） | U1 |
| 6 | 英語などの画面で翻訳タブの価格が「約¥2,038」（「約」の直書き） | `translation-price-format.ts:21` | U1 |
| 7 | カメラ翻訳の一覧の見出し「見えている価格（円換算）」・レートの行が円の書式 | `ja.ts:683`・`LiveTranslationCamera.tsx:572` | U1 |
| 8 | 多言語の通貨（EUR・CHF・CAD など）で訳元が1つに決まらない（EUR は常に `en`：フランス語の値札を英語として訳す） | `translation-languages.ts:23・35-36` | U2（規則）・U4（配線）・U8（利用者の選択・Human 判断） |
| 9 | 表示言語が ja 以外の Pro+ の利用者に「日本語 → 相手の言語」が出る。pt・id の利用者は中継が受けない | `ai-translation-core.ts:19-36`・中継 `src/api/languages.mjs:10` | U7（アプリ）・U9（GX-10 の後） |
| 10 | アラビア文字・ヘブライ文字・デーヴァナーガリーの行は文字種が `none` になり訳さない（AED・SAR・EGP・ILS・INR の旅行） | `live-text-core.ts:106-128`（文字種の表に無い）。OCR もこれらの言語を渡していない（GX-19） | U2（文字種）・GX-19（OCR） |

---

## 2. 決め（項目ごとに：決めた内容・理由・退けた案）

### 2-1. D1 訳先＝表示言語

**決めた内容**
- 訳先の初期値は表示言語（`useAppLanguage()`）。翻訳の識別子への写し：`ja→'ja'`・`en→'en'`・`ko→'ko'`・`zh-Hans→'zh-Hans'`・`zh-Hant→'zh-Hant'`・`th→'th'`・`es→'es'`・`fr→'fr'`・`de→'de'`・`pt→'pt'`・`id→'id'`・`vi→'vi'`・`it→'it'`（表示言語のコードと同じ。`pt` は画面の書式が `pt-BR`〈`i18n-core.ts:55`〉だが、Apple の `minimalIdentifier` は地域の無い `pt` を返す見込み〈未確認・§8〉。実機の一覧に `pt` が無く `pt-BR` がある時は `pt-BR` を使う）
- 端末が訳先に対応しない時（`getSupportedLanguages()` に無い時）は、**英語（`en`）があれば英語へ訳し**、その旨を1行出す。英語も無ければ翻訳しない（今の「翻訳を利用できません」系の案内）。一覧がまだ読めていない間（null）は表示言語のまま（読めた後で入れ替わる）
- 表示言語が `ja` の時は今と同じ `ja`（`SHOW_MULTILINGUAL_UI=false` の間は全員 `ja`）
- 翻訳タブ（F1〜F3）では今までどおり利用者が訳先を選び直せる（その場だけ・保存しない）

**理由**：利用者が読める言語は表示言語。表示言語は iOS のアプリ別の言語に従う（H-GX02 の仮決定・`i18n-core.ts:211-218`）ので、利用者が選んだ言語と一致する。英語への切り替えは「訳がまったく出ない」より役に立つ。

**退けた案**：①訳先を設定に新しく持たせる（設定の行が増える・表示言語と食い違う時の説明が要る）②端末の言語の一覧の2番目を使う（表示言語と別の規則を持つことになる）③対応しない時は何もしない（訳が全く出ない）。

**機能ごと・言語ごとの対応（訳先が表示言語になった時）**

| 表示言語 | 端末内の翻訳（F1〜F5） | AI 翻訳（F6・F7） 中継が今のまま（GX-10 の前） | AI 翻訳 GX-10 の後（推奨の11言語） |
|---|---|---|---|
| ja | 今と同じ | 相手：10言語（今と同じ） | 同左 |
| en・ko・zh-Hans・zh-Hant・th・vi・fr・de・es・it | 端末の一覧にあれば表示言語・無ければ英語・英語も無ければ翻訳なし（13言語すべて実機で**未確認**。§8） | **相手：日本語だけ**（中継が今受ける「片方が ja」の組。§2-6） | 相手：11言語のうち自分以外 |
| pt・id | 同上 | **使えない**（中継の一覧に無い・`unsupported_language`）。案内を出し、端末内の翻訳へ誘導 | 中継の一覧に pt・id を足す GX-10 の単位の後（GX-10 の設計は11言語の時点。13言語にするのは別の判断） |

### 2-2. D2 訳元の決め方（通貨から言語は1つに決まらないことへの答え）

**決めた内容（1つの規則＋1つの固定のデータ）**

1. **通貨→現地の言語の表 `CURRENCY_LOCAL_LANGUAGES`**（33通貨すべて。並び＝その通貨の場所で値札・メニューに多く書かれる順。§4-1 に全表）。DB は変えない。旅行に「現地の言語」の列を足さない
2. **行ごとの訳元の規則（1つ）**：行の文字種 S について、
   - 現地の言語のうち文字種が S の言語（漢字の行は `ja` も含める）を表の順に並べる＝`same`
   - `same` のうち訳先と同じでない言語＝`others`、`same` に訳先と同じ言語がある＝`own`
   - `others` が空：`own` なら null（利用者の言語の行）、`own` でなければ文字種からの既定（ハングル→ko・タイ文字→th・かな→ja・ラテン文字→en・漢字→null・それ以外→null）。既定が訳先と同じなら null
   - `others` がある：`own` かつ表の先頭の言語が訳先と同じ（＝利用者の言語がその通貨の主な言語）なら null、それ以外は `others` の先頭
3. **固定のデータの例外（legacy の表）**：表示言語が `ja`（訳先が `ja`）**かつ** L が7通貨の時だけ、今の旧い表の値（`USD/GBP/EUR→en`・`KRW→ko`・`TWD→zh-Hant`・`THB→th`・`JPY→null`）を「主な訳元」とし、行ごとの訳元は今の `resolveSourceLanguageForText`（`live-text-core.ts:172-199`）をそのまま使う。**今の利用者の訳を1文字も変えないため**（INV-GX09-01）。これは規則の別の分岐ではなく「7通貨×訳先 ja の主な訳元のデータ」で、§4-3 の関数の中の1か所だけで引く
4. 翻訳タブ（F1〜F3）は今までどおり、利用者が選んだ訳元を1つ使う（行ごとの補正は今の関数）。初期値は「主な訳元」（§4-3 `primarySource`）
5. メモ候補の翻訳（F5）は1回の要求で訳元を1つしか渡せない（`translateMemoLines`・`translation-service.ts:354-401`）ので「主な訳元」を使う（今と同じ呼び方）

**legacy の表が効く所（全部）**

| 表示言語 | L | 主な訳元（今の値） | 新しい規則なら | 差 |
|---|---|---|---|---|
| ja | USD | en | en | なし |
| ja | GBP | en | en | なし |
| ja | EUR | **en** | **fr**（表の先頭） | **あり（例外で en のまま。Human 判断 H-GX09-1）** |
| ja | KRW | ko | ko | なし |
| ja | TWD | zh-Hant | zh-Hant | なし |
| ja | THB | th | th | なし |
| ja | JPY | null（訳さない） | null（訳さない：`ja` と同じ） | なし（行ごとの細部は今の関数のまま） |

差があるのは ja×EUR の1か所だけ。他の6通貨は新しい規則でも同じ主な訳元になる（例外を使うのは、行ごとの細部〈漢字だけの行など〉を今の関数のまま保つため）。

**理由**：①通貨だけでは国が決まらない（EUR は20か国・USD は米国以外にも使われる）。DB に国を持たない以上、表の推定＋利用者の選び直し（翻訳タブ）が今できる最善 ②「利用者の言語と同じ文字の行は、その通貨の主な言語が利用者の言語なら訳さない」：英語の利用者がカナダ・シンガポールで英語の看板を「フランス語として」訳し、意味の無い訳を重ねるのを防ぐ ③今の利用者（ja×7通貨）の訳を変えない。

**退けた案**：
- 旅行に現地の言語の列を足す：DB を変える（この単位では変えない）
- 端末内の言語の自動判定（Apple の NaturalLanguage `NLLanguageRecognizer` をネイティブで呼ぶ）を本線にする：ネイティブの関数の追加と実機確認が要り、値札・品名のような数語の文字列では判定が不安定（未確認）。将来の候補として §9 に残す（H-GX09-4）
- Apple Translation の訳元の自動判定（`source` を省く）：今のネイティブは訳元が必須の作りで、自動判定の経路は実機で確かめていない（`translation-languages.ts:9-10`）
- EUR を ja の利用者でも `fr` にする：今の利用者の訳が変わる（H-GX09-1 で Human が選ぶ）

**弱い所（知った上で残す）**

| 場面 | 起きること | 逃げ道 |
|---|---|---|
| 英語の利用者がカナダ（CAD）でフランス語の看板を見る | 訳さない（英語の行とみなす） | 翻訳タブで訳元を「フランス語」に選ぶ／U8（旅行ごとの現地の言語） |
| ドイツ語の利用者がスイス（CHF）・ユーロ圏でフランス語・イタリア語を見る | CHF：訳さない／EUR：表の先頭 `fr` として訳す（ドイツの看板は誤った訳元） | 同上 |
| EUR の旅行（表示が ja 以外）でドイツ・イタリアにいる | 訳元を `fr` とみなす | 同上 |
| USD の旅行で米国以外（エクアドルなど）にいる | 英語とみなす（表は `['en']`） | 同上 |

### 2-3. D3 「翻訳が要るか」の一般化

**決めた内容（規則を1つに）**：**翻訳が要る ⇔ 現地の言語が使う文字種のどれかで、§2-2 の行ごとの訳元が null でない**。legacy の表が効く所（表示 ja×7通貨）では「主な訳元が null でない」（JPY だけ偽。今と同じ）。

この規則の結果、「元の言語と先の言語が同じ時だけ不要」になる（同じ文字を使う別の現地の言語があっても、主な言語が利用者の言語なら不要）。**基準通貨（H）は翻訳の要否に関係しない**（換算の要否だけに関係する：§2-4）。

**全部の場合の表（代表）**

| # | 表示言語 | H | L | 翻訳 | 主な訳元 | 換算（§2-4） | スマートカメラの形（§4-5） |
|---|---|---|---|---|---|---|---|
| 1 | ja | JPY | JPY（国内） | 不要 | null | 不要（国内） | 出さない（**今と同じ**） |
| 2 | ja | JPY | USD | 要 | en | 円 | 翻訳＋円換算（**今と同じ**） |
| 3 | ja | JPY | EUR | 要 | en（例外） | 円 | 翻訳＋円換算（**今と同じ**） |
| 4 | ja | JPY | CHF（26通貨） | 要 | de | 円 | 翻訳＋円換算（**今は出ない。意図した変更**：26通貨は未公開） |
| 5 | ja | USD | JPY | 不要 | null | USD | 換算だけ（今は出ない） |
| 6 | ja | USD | USD（国内） | 要 | en | 不要 | 翻訳だけ（今は「翻訳・円換算 ON」で翻訳だけ出る→文言を直す） |
| 7 | en | USD | EUR（米国在住の英語の人がユーロ圏へ） | 要 | fr | USD | 翻訳＋USD 換算 |
| 8 | en | GBP | USD（英国→米国） | 不要 | null | GBP | 換算だけ |
| 9 | en | USD | USD（国内） | 不要 | null | 不要 | 出さない |
| 10 | en | USD | JPY（訪日） | 要 | ja | USD | 翻訳＋USD 換算 |
| 11 | en | USD | CAD | 不要（英語が主な言語・フランス語は同じ文字） | null | USD | 換算だけ |
| 12 | en | USD | SGD | 要（漢字の行だけ） | zh-Hans | USD | 翻訳＋USD 換算 |
| 13 | en | USD | HKD | 要 | zh-Hant | USD | 翻訳＋USD 換算 |
| 14 | ko | KRW | KRW（国内） | 不要 | null | 不要 | 出さない |
| 15 | ko | KRW | JPY | 要 | ja | KRW | 翻訳＋KRW 換算 |
| 16 | de | EUR | EUR（国内・ドイツ） | 要（表の先頭が fr） | fr | 不要（国内） | 翻訳だけ（弱い所：§2-2） |
| 17 | de | EUR | CHF | 不要（主な言語が de） | null | EUR | 換算だけ |
| 18 | fr | EUR | EUR（国内・フランス） | 不要（主な言語が fr） | null | 不要 | 出さない |
| 19 | zh-Hant | TWD | TWD（国内） | 不要 | null | 不要 | 出さない |
| 20 | zh-Hans | CNY | TWD | 要（漢字の行：表の zh-Hant が訳先と別の言語） | zh-Hant | CNY | 翻訳＋CNY 換算 |
| 21 | th | THB | THB（国内） | 不要 | null | 不要 | 出さない |
| 22 | id | IDR | SGD | 要 | en | IDR | 翻訳＋IDR 換算 |
| 23 | pt | BRL | EUR | 要 | fr | BRL | 翻訳＋BRL 換算 |
| 24 | （旅行なし） ja | JPY | 選んだ通貨（USD） | 要 | en | 円（予備の表のレート） | 翻訳＋円換算（**今と同じ**） |
| 25 | （旅行なし） ja | JPY | JPY | 不要 | null | 不要 | 出さない（**今と同じ**） |

**理由**：今の「JPY なら不要」は「現地の言語＝日本語＝訳先」の特別な場合。基準通貨で決めると #6・#8・#10 が誤る（H と言語は無関係）。

**退けた案**：①「L＝H なら不要」（#6・#10・#16 で誤る）②「L の表の先頭＝訳先なら不要」だけ（#12 のシンガポールの中国語を落とす）③常に翻訳を出す（#9・#14 の国内で意味の無い層を出す）。

### 2-4. D4 換算の表示：基準通貨で出す（W-05 の仮の止めを外す）

**決めた内容**
1. 換算の表示は旅行の H で出す。額＝`convert(額, rate, 'TO_JPY')`（＝額×レート。関数名は「基準通貨へ」の意味・`world-data-architecture-2026-12.md:361`）を `formatHomeAmount(…, H)` で書く。レートの行は `formatTripRate(rate, L, H, rateLabels)`。H＝JPY の時、両方とも今の関数（`formatJpy`・`formatRate`）をそのまま呼ぶ（`format.ts:78-81・105-110`）ので**円の表示は1文字も変わらない**
2. 「出す／出さない」は純粋関数 `planConversionDisplay`（§4-4）の1か所で決め、3つの入口（スマートカメラ・翻訳タブ・カメラ翻訳）がそれを通る（今の門と同じ「1つの関数・3つの入口」の形）
3. **出さない時（誤った額を出さない）**：
   - 旅行が無く、予備のレートも無い（翻訳タブ：旅行なし→出さない・今と同じ）
   - 国内（L＝H）
   - 価格の通貨が旅行の L と違う（`priceCurrency !== L`）。※価格の行の通貨の印の検査（`extractTranslationPrices`・`live-text-core.ts:1597-1600`）は今のまま
   - 旅行の H の生の値が「ある・が通貨の表に無い」（`''`・`'usd'`・`'XYZ'` など）。**今の門はこれを JPY と読んで円で出していた**（`yen-only-conversion.test.mjs:31-34`）。表示は保存より安全側に倒し、出さない。生の値が無い（`null`・`undefined`＝旅行なし・列の欠け）は今どおり JPY と読む。今の行はすべて `'JPY'` が入っている（`schema.ts:38` の既定値）ので、今の利用者の表示は変わらない
   - **旅行なしで H が JPY でない**ことは今の作りでは起きない（旅行なしは H＝JPY）。予備の表（`exchange_rates`）は円を軸のレートなので、H＝JPY の時だけ使ってよい（関数の引数で `rateAxis: 'jpy_table'` を受け、H≠JPY なら出さない）
4. レートが無い（0・負・NaN・無限）時は**額を出さず**、今と同じ「レート未設定」（`converter.rateUnset`・写真翻訳は `photoTranslation.price.noRate`）の文を出す（額ではないので誤った額にならない）
5. 額の条件の違いは今のまま残す：スマートカメラは「有限なら出す」（`SmartCameraLayer.tsx:123`）、翻訳タブは「有限かつ0より大きいなら出す」（`translation-price-format.ts:21`）。§4-4 の書式の関数に `requirePositive` を持たせて両方を表す
6. **翻訳タブの換算の対象を L＝JPY にも広げる**：`resolveTripPriceConversion` の「`base_currency === 'JPY'` なら null」（`live-text-core.ts:1518`）の代わりに、`planConversionDisplay` の「L＝H（国内）なら出さない」を使う（`resolveTripPriceConversion` は消す・§4-4）。H＝JPY の旅行では同じ結果（L＝JPY ⇔ 国内）
7. **レートの出所**：表示は保存と同じレートを使う。今は `trips.manual_rate`（スマートカメラは `index.tsx:294` の `rate`＝保存と同じ値、翻訳タブは `manual_rate` を直接）。**v8 で `resolveTripRate`（`src/lib/fx/trip-rate-core.ts`）を画面へつなぐ単位は、メインカメラと翻訳タブの両方を同じ `resolved.rate` に替える**（自動の旅行は `manual_rate` が常に0〈INV-21〉なので、翻訳タブだけ残すと全部「レート未設定」になる）。また `resolved.basis`（L・H）が今の旅行と同じ時だけ使う（INV-12・INV-22 と同じ考え）
8. 保存の経路（`runSaveEntryFlow`・`deriveEntryAmounts`）・保存の値・保存時レートは変えない。表示の関数は保存の関数を呼ばず、保存の関数も表示の関数を呼ばない

**理由**：①W-05 の止めは「円の記号で別の通貨の額を出さない」ための仮の物で、`formatHomeAmount` で正しく出せる ②保存と同じレート・同じ丸めの関数なので、表示した額と保存される額の食い違いが起きない ③今の止めの形（1つの関数・3つの入口・静的なテスト）を引き継ぐと、入口の取りこぼしを機械で止められる。

**退けた案**：①現地通貨の額だけ出す（換算がこのアプリの価値）②円と基準通貨の両方を出す（H を選んだ利用者に円は要らない）③表示だけ為替の最新値で出す（保存の額と食い違う・外部通信が増える）。

**26通貨の値札**：OCR の門（`extract-prices.ts:244-261`）と通貨の印（`live-text-core.ts:1527-1541`）が7通貨だけなので、L が26通貨の旅行では価格の行そのものが出ない。**換算の表示は GX-19（W-20）で価格が読めるようになった通貨から自動で出る**（GX-09 側の追加の作業は無い）。GX-09 の範囲では「7通貨の L ×33通貨の H」で換算が出る。

### 2-5. D5 文言（通貨・言語を入れた形）

**決めた内容**
1. **H＝JPY かつ「翻訳＋換算」の形の時は今のキーをそのまま使う**（`smartCamera.toggle.a11y/on/off`・`smartCamera.hint`・`liveTranslation.list.prices`）。理由：ja×円の文言を1文字も変えない・`i18n-glossary.test.mjs:85-87` の固定をそのまま保つ・既存の型（`home.domesticChip.jpy` と `home.domesticChip`〈`ja.ts:102・178`〉の「円は専用キー・他は `{currency}`」）と同じ
2. それ以外は新しいキー（§5 の表に全キーと ja の値）。`{currency}` には**通貨コード**（`USD`）を入れる。理由：カメラの切り替えのボタンは短い必要がある・既存の `home.domesticChip`・`translation.tripBadge` も通貨コード。通貨名（`currency.name.*`）は長い（「米ドル」「スイス・フラン」）
3. 「約{amount}」は既存の `smartCamera.approxJpy` を使い回す（値は13言語とも通貨に依らない：ja「約{amount}」・en「About {amount}」・ko「약 {amount}」・de「Ca. {amount}」）。**キーの名前は変えない**（13言語・テストの書き換えが増えるだけで画面は変わらない）。翻訳タブの「約」の直書き（`translation-price-format.ts:21`）はやめ、部品の側で `t('smartCamera.approxJpy', { amount })` を使う（ja は同じ「約¥2,038」）
4. `photoTranslation.price.jpyWrap`（「（{jpy}）」）も名前を変えずに使い回す（値は通貨に依らない。`{jpy}` に基準通貨の額の文字列を入れる）
5. **言語の名前は表示言語での名前**（`getLanguageDisplayName(code, t)`。今の作り）。理由：画面の他の文と同じ言語で読める・自分の言語での名前（自称）は利用者が読めない文字のことがある。§4-1 の表に出る言語で辞書に名前が無い9コード（`cs`・`da`・`he`・`hu`・`ms`・`nb`・`sv`・`fil`・`af`）の `language.name.*` を13言語に足す（U5）
6. 端末が表示言語へ訳せず英語に切り替えた時の1行（`translation.target.fallback`：「{language}への翻訳にこの端末が対応していないため、{fallback}で表示します」）

**退けた案**：①`smartCamera.toggle.*` の値を `{currency}` 入りに書き換える（ja×円の文言が「翻訳・JPY換算」に変わる）②通貨名を入れる（長い・ボタンに収まらない）③キーの名前を `approxHome` 等へ変える（画面は変わらず書き換えだけが増える）。

### 2-6. D6 Pro+ の AI 翻訳の「自分の言語」

**決めた内容**
1. AI 翻訳の「自分の言語」＝表示言語。「相手の言語」は一覧から選ぶ
2. **中継を変えずにできる範囲**：中継が今受けるのは「片方が `ja`・もう片方が10言語」（中継 `src/api/gateway.mjs:106-113`・`src/api/languages.mjs:10`）。表示言語が ja 以外で中継の10言語に入る利用者は、**相手＝日本語**だけを選べる（訪日の旅行者の会話）。これは今の型 `{ direction, partnerLang }` のまま表せる：自分＝en・相手＝ja で「自分→相手」は `to_ja`＋`partnerLang:'en'`、「相手→自分」は `from_ja`＋`partnerLang:'en'`
3. **アプリが送る形は変えない**：テキストは本文 `{ text, source, target }`（`ai-gateway-client.ts:107-111`）、音声は `?direction=&lang=`（`ai-gateway-client.ts:132`）、冪等キーの元は `` `${direction}|${partner}|${text}` ``（`ai-translate.tsx:139`）。表示言語が ja の時は送る値も画面も今と同じ
4. 表示言語が pt・id（中継の一覧に無い）の時は、AI 翻訳の画面で「この表示の言語には AI 翻訳がまだ対応していません。通常の翻訳（端末内・無料）をお使いください」を出し、送信のボタンと音声を止める（送ってから `unsupported_language` で断られるより先に止める）
5. 向きの選択の表示：自分が ja の時は今のキー（`aiTranslate.direction.fromJa/toJa`）。それ以外は既存の `aiTranslate.result.pair`（「{source} → {target}」）に言語の名前を入れて使う

**理由**：中継の変更（GX-10）は Human の承認（H-GX06）待ち。今の中継のままでも、訪日の旅行者には役に立つ組が今の形で表せる。送る内容・相手は増えない（同じ中継に同じ種類の本文を送る）。

**退けた案**：①GX-10 まで ja 以外の利用者には AI 翻訳を出さない（訪日の旅行者が使えない）②アプリの型を `{ source, target }` に今変える（GX-10 の設計 §5-4 の作業。今変えると冪等キー・テストの固定〈`gx07g-screens.test.mjs:454-455`〉が変わり、中継は変わらないので得が無い。GX-10 の単位で行う）。

### 2-7. D7 中継（GX-10）との境目

**今の中継の実体（読んだもの）**

| 項目 | 実体 | 出所（中継 HEAD `2fc5fc8`） |
|---|---|---|
| テキストの本文 | `{ text, source, target }`（**`source_lang`・`target_lang` という欄は無い**） | `src/api/gateway.mjs:107-109` |
| 言語の条件 | 形の検査・同じでない・**どちらかが `ja`**。もう片方は10言語（`en`・`ko`・`zh-Hans`・`zh-Hant`・`th`・`vi`・`fr`・`de`・`es`・`it`）の完全一致。外れは 400 `unsupported_language` | `gateway.mjs:111-113`・`languages.mjs:10・30` |
| 音声 | `GET /v1/voice?direction=from_ja\|to_ja&lang=<相手>`（`lang !== 'ja'`・形だけの検査） | `gateway.mjs:54・320-325` |
| 地域の制御 | 要求元の国が事業者の対応地域の外なら、テキスト・音声とも 451 `region_unavailable`（本人認証・台帳より前）。`GET /v1/quota` は断らず `region: { text, voice }` を返す | `gateway.mjs:227-242`・中継 `README.md:27・157-175・333・345` |

**アプリが送る `source`・`target`（GX-09 の後）**：§2-6 の写し（自分・相手・向き → `direction`・`partnerLang` → 本文の `source`・`target`）。どの組も「片方が `ja`」の中に入るので、中継は今のまま受ける。

**中継が受けない組を受けた時のアプリの表示**：送る前に止める（`isSupportedPartnerLang`・自分が中継の一覧に無い時）。それでも 400 `unsupported_language` が返った時は今の扱い（`aiTranslation.error.unsupportedLanguage`・回復は「通常の翻訳」・`ai-translation-core.ts:217`）。

**地域の制御（451）との関係**：言語と独立。表示言語・言語の組に関係なく、今の `textAvailability`・`voiceStartBlock`（`ai-translation-core.ts:135-152`）がそのまま効く。GX-09 は地域の判定に触れない。

**GX-10 の単位（中継の変更が要る点。この設計では中継を変えない）**

| # | 中継の変更 | 何ができるようになるか | アプリ側で対になる単位 |
|---|---|---|---|
| G1 | テキストの言語の条件を「片方が ja」から「許可の一覧の2つ・同じでない」へ（GX-10 設計 §5-1・§5-3） | 日本語を含まない組（en→fr など） | U9 |
| G2 | 音声の引数を `?target=`（訳す先）へ・旧形式の互換 | 同上（音声） | U9 |
| G3 | 許可の一覧に `pt`・`id` を足す（GX-10 設計は11言語の時点。指示文の言語名 `TEXT_LANGUAGE_NAMES` にも足す・訳の品質の評価） | 表示言語 pt・id の利用者の AI 翻訳 | U9 |
| G4 | 事業者の同意文・データの扱い（GX-10 設計 §10-2） | − | 同意の版（Human） |

---

## 3. 不変条件（INV-GX09-xx）

| ID | 不変条件 | 機械での確かめ方（テストの形） |
|---|---|---|
| INV-GX09-01 | **表示 ja × L が7通貨 × H＝JPY（＋旅行なし）では、画面の文字・訳元・訳先・訳を作る呼び出し・換算の表示・保存を1文字も変えない**（フラグが off の間も on の後も） | ①§6-2 の「前後比較」：7通貨×H＝JPY×旅行なしの全組で、新しい関数の出力が**今の関数の写し**（テストの中に凍結した旧い式）と `deepEqual` ②`resolveTranslationPlan` が ja×7通貨で `kind:'legacy'` を返し、主な訳元が旧い表の値と同じ ③スマートカメラ・翻訳タブの文言のキーが今のキー（ソースの静的な検査） |
| INV-GX09-02 | 保存済みの記録・保存時レート・保存の4つの値を変えない。表示の関数から保存の関数・DB を呼ばない | 静的：新しい core（`src/lib/translation-plan-core.ts`・`src/utils/conversion-display-core.ts`）が `@/db`・`hooks/use-history*`・`lib/fx/fx-service`・`expo-*`・`react-native` を import しない。既存の保存のテスト（`save-values-core.test.mjs` ほか）がそのまま通る |
| INV-GX09-03 | DB（`travelrate.db`）の表・列・版・移行を変えない | 静的：`src/db/` の差分が0（単位の合格の線で `git diff --stat src/db` が空） |
| INV-GX09-04 | 翻訳の内容を新しく保存しない（メモへの挿入は利用者が候補を押した時だけの今の動き）。外へ送る内容と相手を増やさない（端末内の翻訳は送らない・AI 翻訳は同じ中継へ同じ形） | 静的：①`translation-service.ts`・`scene-translation-service.ts`・`text-translation-service.ts` に `fetch`・`@/lib/ai` の import が無い ②AI の送る形のテスト（本文の欄が `text`・`source`・`target` の3つだけ・音声の引数が `direction`・`lang` だけ）③冪等キーの元の行が今と同じ（`gx07g-screens.test.mjs:455`） |
| INV-GX09-05 | 利用枠・プランの判定を変えない（端末内の翻訳は全プラン・AI 翻訳は Pro+ だけ） | 静的：`src/config/limits.ts`・`feature-flags.ts`・`src/lib/proplus/proplus-access-core.ts`・`plan-tier-core.ts` の差分が0。`ai-translate.tsx` の `canEditProPlusData(access)` が残る |
| INV-GX09-06 | **誤った通貨の額を出さない**：換算の額は「旅行の L の価格 × その旅行の (L・H) のレート」を H の書式で出した物だけ。国内・L と価格の通貨が違う・H の生の値が表に無い・レートが不正・予備の円のレートを H≠JPY に使う、のどれでも額を出さない | `planConversionDisplay` の全組テスト（§6-3）＋「出す時の文字列は必ず `formatHomeAmount(額×レート, H)` と同じ」の性質テスト（33通貨の H × 7通貨の L × レートの格子） |
| INV-GX09-07 | 訳元と訳先が同じ言語の要求を出さない | `resolveLineSource`・`primarySource` の全組（13×33×文字種）で、null でない戻り値が `isSameLanguage(戻り値, 訳先)` で偽 |
| INV-GX09-08 | 「翻訳が要る」と行ごとの訳元が食い違わない（要る ⇔ 現地の言語の文字種のどれかで行ごとの訳元が null でない） | 性質テスト（13×33） |
| INV-GX09-09 | 換算の入口は1つの関数を通る（スマートカメラ・翻訳タブ・カメラ翻訳） | 静的：今の `yen-only-conversion.test.mjs` の3つの入口の検査を、新しい関数の名前で書き直す（§6-4） |
| INV-GX09-10 | 新しい文言は辞書のキーで書く。日本語の直書きの件数を増やさない | 既存の `ja-literals.test.mjs`・`i18n-dict.test.mjs` |

---

## 4. 純粋関数の設計（`*-core.ts`。react-native・expo・ネイティブの module を import しない）

置き場：
- `src/lib/translation-plan-core.ts`（新規）：言語の表と、訳先・訳元・要否・スマートカメラの形の関数。import してよいのは `@/constants/currencies`（型と `CURRENCY_CODES`）・`@/lib/live-text-core`（`detectDominantScript`・`isSameLanguage`・`resolveSourceLanguageForText`。どれも純粋関数）・`@/i18n/i18n-core`（`AppLanguage` の型）だけ
- `src/utils/conversion-display-core.ts`（新規）：換算の表示の可否と書式。import してよいのは `@/constants/currencies`・`@/utils/currency`（`convert`）・`@/utils/format`（`formatHomeAmount`・`formatTripRate`・`RateLabels`）・`@/utils/home-currency-core`（`normalizeHomeCurrency`）
- `src/lib/ai/ai-language-core.ts`（新規）：AI 翻訳の自分・相手と送る形の写し

テストは `node --test` で `register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url)` を使い直接 import する（`yen-only-conversion.test.mjs:12-15` と同じ形）。

### 4-1. 表 `CURRENCY_LOCAL_LANGUAGES` と `LEGACY_JA_SOURCE`

```ts
/** 通貨 → 現地の言語（並び＝値札・メニューに多く書かれる順の推定）。33通貨すべて（Record で網羅を型が強制） */
export const CURRENCY_LOCAL_LANGUAGES: Readonly<Record<CurrencyCode, readonly string[]>>;
/** 表示 ja × 7通貨の主な訳元（今の translation-languages.ts:20-30 の値をそのまま写す。変えない） */
export const LEGACY_JA_SOURCE: Readonly<Record<'USD'|'KRW'|'TWD'|'THB'|'EUR'|'GBP'|'JPY', string | null>>;
```

| 通貨 | 現地の言語（順） | 理由（AI の推定。Human・実機で見直してよい＝H-GX09-5） |
|---|---|---|
| USD | `en` | 米国が主。他の USD の国（エクアドル等）は翻訳タブで選ぶ。`es` を足すと米国内の英語を誤った訳元で訳す |
| KRW | `ko` | − |
| TWD | `zh-Hant` | − |
| THB | `th` | − |
| EUR | `fr`・`es`・`it`・`de`・`nl`・`pt` | 旅行者の多い順（フランス・スペイン・イタリア・ドイツ）。`en`（アイルランド・マルタ）は入れない（入れると英語の利用者の判定が変わらず、表が長くなるだけ） |
| GBP | `en` | − |
| JPY | `ja` | − |
| AED | `ar`・`en` | 公用語はアラビア語・案内は英語が多い |
| AUD | `en` | − |
| BRL | `pt` | − |
| CAD | `en`・`fr` | 英語が主・ケベックはフランス語 |
| CHF | `de`・`fr`・`it` | 話者の多い順 |
| CNY | `zh-Hans` | − |
| CZK | `cs` | − |
| DKK | `da` | − |
| EGP | `ar` | − |
| HKD | `zh-Hant`・`en` | 繁体字が主 |
| HUF | `hu` | − |
| IDR | `id` | − |
| ILS | `he` | − |
| INR | `en`・`hi` | 旅行者の見る値札・案内は英語が多い。デーヴァナーガリーの行は `hi` |
| MXN | `es` | − |
| MYR | `en`・`ms`・`zh-Hans` | 観光地の値札は英語が多い。マレー語・中国語も |
| NOK | `nb` | − |
| NZD | `en` | − |
| PHP | `en`・`fil` | 英語が公用語で値札に多い |
| PLN | `pl` | − |
| SAR | `ar` | − |
| SEK | `sv` | − |
| SGD | `en`・`zh-Hans`・`ms` | − |
| TRY | `tr` | − |
| VND | `vi` | − |
| ZAR | `en`・`af` | − |

端末の翻訳が対応しない言語（例：`cs`・`fil` などが一覧に無い時）は、今の可否の確認（`getAvailability`→`unsupported`）で「{language}の翻訳には対応していません」が出る（新しい作業は無い）。

### 4-2. 訳先 `resolveTranslationTarget`

```ts
export type TranslationTarget = { language: string; fallbackFrom: string | null } | null;
export function displayToTranslationLanguage(display: AppLanguage): string; // 13言語は同じコード
export function resolveTranslationTarget(display: AppLanguage, supported: readonly string[] | null): TranslationTarget;
```

規則（上から順）：①display が `ja` → **常に** `{ language:'ja', fallbackFrom:null }`（supported を見ない。今の `ja` の固定と同じ＝iOS 18 未満・取得の失敗でも ja の利用者の動きを変えない）②supported が null か空の配列（まだ読めていない・iOS 18 未満・取得の失敗・iOS 以外）→ display のまま（訳は今と同じく翻訳の段階で `unsupported_os` 等になる）③supported に display がある → display ④display と言語の部分が同じ地域付きのコードがある → その最初の物 ⑤`en` がある → 英語へ（fallbackFrom＝display）⑥それ以外 → null（翻訳しない）。

| display | supported | 戻り値 |
|---|---|---|
| ja | 任意（null・`[]`・`['de']` を含む） | `{ language:'ja', fallbackFrom:null }` |
| ja 以外 | null・`[]` | `{ language: display, fallbackFrom: null }` |
| ja | `['en','ja',…]` | `{ language:'ja', fallbackFrom:null }` |
| ko | `['en','ko',…]` | `{ language:'ko', fallbackFrom:null }` |
| pt | `['en','pt',…]` | `{ language:'pt', fallbackFrom:null }` |
| pt | `['en','pt-BR']`（`pt` が無い） | `{ language:'pt-BR', fallbackFrom:null }`（地域付きの同じ言語を受ける：先頭が同じ言語の最初の物） |
| id | `['en','ja']`（`id` が無い） | `{ language:'en', fallbackFrom:'id' }` |
| id | `['ja','ko']`（`en` も無い） | null（翻訳しない） |
| en | `['ja']` | null |

U3 の hook は `getTranslationEnvironment()`（`text-translation-service.ts:65-70`：iOS 18 未満は `{ osSupported:false, supportedLanguages:[] }`）の結果を、`osSupported` が偽・例外の時は **null** として渡す（空の配列を「対応言語が無い」と読まない）。

### 4-3. 訳元と要否 `resolveTranslationPlan`・`resolveLineSource`・`primarySource`

```ts
export type TranslationPlan =
  | { kind: 'legacy'; primary: string | null; target: 'ja' }            // 表示 ja × 7通貨（§2-2 の 3）
  | { kind: 'general'; languages: readonly string[]; target: string };  // それ以外

/** local は旅行の L（旅行なしは画面で選んだ通貨。index.tsx:290 の currencyForDisplay と同じ） */
export function resolveTranslationPlan(local: CurrencyCode, target: string): TranslationPlan;

/** 1行の訳元。null＝訳さない。legacy は今の resolveSourceLanguageForText(text, primary, 'ja') をそのまま返す（primary が null なら null） */
export function resolveLineSource(text: string, plan: TranslationPlan): string | null;

/** 主な訳元（翻訳タブの初期値・メモ候補の翻訳の1つの訳元）。legacy は primary。general は languages のうち訳先と同じでない最初の言語、無ければ null */
export function primarySource(plan: TranslationPlan): string | null;

/** 翻訳が要るか。legacy：primary != null。general：languages の文字種のどれかで scriptSource(S) != null（INV-GX09-08） */
export function needsTranslation(plan: TranslationPlan): boolean;

/** general の文字種ごとの訳元（§2-2 の 2 の規則そのもの）。resolveLineSource と needsTranslation の両方がこれを使う */
export function scriptSource(script: LineScript, languages: readonly string[], target: string): string | null;
```

文字種：general の側だけ、今の `detectDominantScript` の結果（`hangul`・`thai`・`kana`・`han`・`latin`・`cyrillic`・`none`）に `arabic`（U+0600–06FF）・`hebrew`（U+0590–05FF）・`devanagari`（U+0900–097F）・`greek`（U+0370–03FF）を足した `detectLineScript(text): LineScript` を新しい core に置く（**`live-text-core.ts` の `detectDominantScript` は変えない**：legacy の結果を変えないため）。言語の文字種 `scriptOfLocalLanguage(code)`：`ko`→hangul・`th`→thai・`ja`→kana（漢字の行では `ja` も漢字を使う言語として数える）・`zh-*`→han・`ru`/`uk`/`bg`→cyrillic・`ar`→arabic・`he`→hebrew・`hi`→devanagari・`el`→greek・それ以外→latin。文字種の既定（現地の言語に無い文字種の行）：hangul→`ko`・thai→`th`・kana→`ja`・latin→`en`・han→null・それ以外→null（今の関数の既定と同じ）。

**`scriptSource` の入出力（代表。全組は §6 のテストで回す）**

| languages | target | script | 戻り値 | 規則 |
|---|---|---|---|---|
| `['fr','es','it','de','nl','pt']`（EUR） | en | latin | `fr` | others=[fr,…]・own なし |
| EUR | de | latin | `fr` | own あり・先頭 fr≠de → others の先頭 |
| EUR | fr | latin | null | own あり・先頭 fr＝訳先 |
| EUR | en | hangul | `ko` | 既定 |
| EUR | ko | hangul | null | 既定が訳先と同じ |
| `['en','fr']`（CAD） | en | latin | null | own・先頭 en＝訳先 |
| CAD | fr | latin | `en` | own・先頭 en≠fr |
| CAD | ja | latin | `en` | others の先頭 |
| `['en','zh-Hans','ms']`（SGD） | en | han | `zh-Hans` | others=[zh-Hans] |
| SGD | en | latin | null | own・先頭 en |
| SGD | zh-Hans | han | null | own・others 無し |
| `['ja']`（JPY） | en | kana | `ja` | − |
| JPY | en | han | `ja` | 漢字の行は ja を数える |
| JPY | en | latin | null | 既定 en＝訳先 |
| JPY | ko | latin | `en` | 既定 |
| `['zh-Hant','en']`（HKD） | en | han | `zh-Hant` | − |
| HKD | en | latin | null | own・others 無し |
| `['de','fr','it']`（CHF） | de | latin | null | own・先頭 de |
| CHF | ja | latin | `de` | others の先頭 |
| `['ar','en']`（AED） | en | arabic | `ar` | − |
| AED | en | latin | null | own・others 無し |
| `['en','hi']`（INR） | en | devanagari | `hi` | − |
| 任意 | 任意 | none | null | − |

**`resolveTranslationPlan`・`needsTranslation`・`primarySource` の入出力（代表）**

| local | target | plan | needs | primary |
|---|---|---|---|---|
| JPY | ja | legacy(null) | false | null |
| USD | ja | legacy(en) | true | en |
| EUR | ja | legacy(en) | true | en |
| TWD | ja | legacy(zh-Hant) | true | zh-Hant |
| CHF | ja | general(de,fr,it) | true | de |
| CNY | ja | general(zh-Hans) | true | zh-Hans |
| JPY | en | general(ja) | true | ja |
| USD | en | general(en) | false | null |
| GBP | en | general(en) | false | null |
| EUR | en | general(EUR) | true | fr |
| CAD | en | general(en,fr) | false | fr（翻訳タブの初期値には使う。要否は false） |
| SGD | en | general(en,zh-Hans,ms) | true（漢字） | zh-Hans |
| KRW | ko | general(ko) | false | null |
| EUR | de | general(EUR) | true | fr |
| EUR | fr | general(EUR) | false | es |
| CHF | de | general(de,fr,it) | false | fr |
| TWD | zh-Hans | general(zh-Hant) | true | zh-Hant |
| TWD | zh-Hant | general(zh-Hant) | false | null |

注：`primarySource` は「要否」と独立に返す（翻訳タブの初期値には、要否が false でも訳先と違う言語を出したい）。スマートカメラ・メモの翻訳は `needsTranslation` が false なら翻訳しない。

翻訳タブの初期値：`resolveInitialLanguages(hint, supported, preferredTarget?)`（`text-translation-core.ts:48`）に第3引数を足す。`hint = primarySource(plan)`。`preferredTarget` を省いた時・`'ja'` の時は今の式を1文字も変えない（訳先：`ja`→`list[0]`）。それ以外は 訳先：`preferredTarget`→（無ければ）`en`→`list[0]`。訳元の降り方は今のまま（hint→`en`→訳先と違う最初の言語）。旅行なしは今どおり `hint=null`。

### 4-4. 換算の表示 `planConversionDisplay`・`formatConversionAmount`

```ts
export type ConversionContext = {
  local: CurrencyCode;          // 旅行の L（旅行なしは画面で選んだ通貨）
  homeRaw: unknown;             // 旅行の target_currency の生の値（旅行なしは undefined）
  rate: number | null | undefined; // 画面が保存にも使うレート（1 L あたりの H）
  rateAxis: 'trip' | 'jpy_table'; // 'jpy_table'＝旅行なしの予備の表（円を軸）
};
export type ConversionDisplayPlan =
  | { kind: 'hidden'; reason: 'no_context' | 'domestic' | 'currency_mismatch' | 'unknown_home' | 'axis_mismatch' }
  | { kind: 'no_rate'; local: CurrencyCode; home: CurrencyCode }
  | { kind: 'show'; local: CurrencyCode; home: CurrencyCode; rate: number };

export function readDisplayHome(homeRaw: unknown): CurrencyCode | null; // null/undefined→'JPY'・表にある文字列→それ・それ以外→null
export function planConversionDisplay(ctx: ConversionContext | null, priceCurrency: CurrencyCode): ConversionDisplayPlan;
/** 額の文字列（「約」を付ける前）。plan が show でない・額が有限でない・requirePositive で 0 以下 → null */
export function formatConversionAmount(amount: number, plan: ConversionDisplayPlan, opts: { requirePositive: boolean }): string | null;
/** レートの行。show・no_rate の時だけ formatTripRate(rate, local, home, labels)。hidden は null */
export function formatConversionRateLine(plan: ConversionDisplayPlan, labels: RateLabels): string | null;
```

**`planConversionDisplay` の入出力（全部の場合）**

| ctx | priceCurrency | 戻り値 |
|---|---|---|
| null | 任意 | hidden(no_context) |
| homeRaw＝`''`・`'usd'`・`'XYZ'`・数・オブジェクト | 任意 | hidden(unknown_home) |
| homeRaw＝null・undefined | − | H＝JPY として下へ |
| local＝H | 任意 | hidden(domestic) |
| priceCurrency≠local | − | hidden(currency_mismatch) |
| rateAxis＝`jpy_table` かつ H≠JPY | − | hidden(axis_mismatch) |
| rate が number でない・NaN・無限・0以下 | − | no_rate(local, H) |
| それ以外 | − | show(local, H, rate) |

順は上から（最初に当たった物）。`formatConversionAmount` の値：`formatHomeAmount(convert(amount, rate, 'TO_JPY'), home)`。**H＝JPY では `formatJpy(convert(…))` と同じ文字列**（`format.ts:78-81`）。

**今の門との対応（H＝JPY・旅行の値は `'JPY'`）**

| 今 | 新 | 同じか |
|---|---|---|
| スマートカメラ：H＝JPY → `rate` を渡す・`rate>0` で「約¥」・それ以外「レート未設定」 | show → 「約」＋額（requirePositive:false）・no_rate → 「レート未設定」 | 同じ（`rate>0`＝show・それ以外＝no_rate。有限の検査も同じ） |
| 翻訳タブ：L＝JPY → null・それ以外 `{currency, rate|0}`・額>0 で「約¥」 | L＝H（JPY）→ hidden・それ以外 show／no_rate・requirePositive:true | 同じ |
| カメラ翻訳のレートの行：`formatRate(rate, L)` | `formatTripRate(rate, L, 'JPY')`＝`formatRate(rate, L)` | 同じ |
| 旅行なしのスマートカメラ：`globalRate`（円の表） | rateAxis `jpy_table`・H＝JPY → show／no_rate | 同じ |

**画面への配線（どの値を入れるか。U1 で決め打ち）**

| 入口 | `ConversionContext` に入れる値 | `priceCurrency` |
|---|---|---|
| スマートカメラ（`index.tsx`） | `{ local: currencyForDisplay（:290）, homeRaw: activeTrip ? activeTrip.target_currency : undefined, rate: rate（:294。保存と同じ値）, rateAxis: activeTrip ? 'trip' : 'jpy_table' }`。**`homeCurrency`（:289。正規化済み）ではなく生の `target_currency` を渡す**（読めない値を出さないため） | `currencyForDisplay` |
| 翻訳タブ（`translation.tsx:319-332`） | 旅行あり：`{ local: activeTrip.base_currency, homeRaw: activeTrip.target_currency, rate: activeTrip.manual_rate, rateAxis: 'trip' }`／旅行なし：ctx＝null | `activeTrip.base_currency` |

- 翻訳タブは `useMemo` で `planConversionDisplay` を1回だけ呼び、その結果（`ConversionDisplayPlan`）を `PhotoTranslationPanel`・`LiveTranslationCamera` へ渡す。**`resolveTripPriceConversion`（`live-text-core.ts:1511-1524`）と型 `TranslationPriceConversion`・`TripPriceConversion` は消す**（呼ぶ所が無くなる。`translation-price.test.mjs:55-72` の3つの試験は `conversion-display.test.mjs` の同じ意味の行へ移す）
- 部品の prop：`PhotoTranslationPanel` の `priceConversion` と `LiveTranslationCamera` の `priceConversion` を `conversion: Extract<ConversionDisplayPlan, { kind: 'show' | 'no_rate' }> | null` に替える（hidden は呼ぶ側で null にする）。`LiveTranslationCamera` の prop `homeCurrency`（`:125`）と門（`:150`）は消す（門は呼ぶ側の1か所）。価格の抽出に渡す通貨は `conversion.local`
- `formatTranslationPrice(amount, conversion)`（`translation-price-format.ts`）の戻り値を `{ foreign: string; home: string | null }` に替え、`home` は `formatConversionAmount(amount, conversion, { requirePositive: true })`（「約」は付けない）。部品が `t('smartCamera.approxJpy', { amount: home })` で包む（写真翻訳は今どおり `photoTranslation.price.jpyWrap` の `{jpy}` に入れる）。`foreign` は今の `formatForeign` のまま
- スマートカメラ：`CameraPreview*` の `smartCamera.conversionRate`（`number | null`）を `smartCamera.conversion: Extract<ConversionDisplayPlan, { kind: 'show' | 'no_rate' }> | null` に替え、`SmartCameraLayer` の prop `rate: number | null` も同じ型の `conversion` に替える。額は `formatConversionAmount(amount, conversion, { requirePositive: false })` を `t('smartCamera.approxJpy', …)` で包む。no_rate は今どおり `converter.rateUnset`
- 写真翻訳の段落の分け方：`usePhotoTranslation` の `priceCurrency`（`translation.tsx:337`）は `conversion?.local ?? null`。**今は H≠JPY の旅行で null（価格の行を前後の文章とつなぐ）だったのが、L の通貨になる**（価格の行を分ける。H＝JPY の旅行と同じ扱いにする意図した変更）

### 4-5. スマートカメラの形 `smartCameraMode`・`smartCameraLabels`

```ts
export type SmartCameraMode = 'both' | 'translate' | 'convert' | 'off';
export function smartCameraMode(input: { translate: boolean; conversion: ConversionDisplayPlan['kind'] | null }): SmartCameraMode;
// translate＝needsTranslation(plan) かつ（plan.kind === 'legacy' か、resolveTranslationTarget が null でない）。legacy は訳先が常に 'ja' なので
// supported を見ない（INV-GX09-01）。conversion は price の通貨＝L で planConversionDisplay した kind（show・no_rate は「換算あり」、hidden は「なし」）
export type SmartCameraLabels = { a11y: MessageKey; on: MessageKey; off: MessageKey; hint: MessageKey; params: { currency?: string } };
export function smartCameraLabels(mode: Exclude<SmartCameraMode, 'off'>, home: CurrencyCode): SmartCameraLabels;
```

| translate | conversion | mode |
|---|---|---|
| true | show／no_rate | both |
| true | hidden／null | translate |
| false | show／no_rate | convert |
| false | hidden／null | off（層を出さない） |

| mode | home | キー（a11y／on／off／hint） | params |
|---|---|---|---|
| both | JPY | `smartCamera.toggle.a11y`／`smartCamera.toggle.on`／`smartCamera.toggle.off`／`smartCamera.hint`（**今のキー**） | なし |
| both | JPY 以外 | `smartCamera.toggle.a11y.home`／`.on.home`／`.off.home`／`smartCamera.hint.home` | `{ currency: home }` |
| translate | 任意 | `smartCamera.toggle.a11y.translateOnly`／`.on.translateOnly`／`.off.translateOnly`／`smartCamera.hint.translateOnly` | なし |
| convert | 任意 | `smartCamera.toggle.a11y.convertOnly`／`.on.convertOnly`／`.off.convertOnly`／`smartCamera.hint.convertOnly` | `{ currency: home }` |

`convert` の時、層は価格の行だけを出す（`entries` を `kind === 'price'` に絞る。訳さない文字の行を並べない）。

カメラ翻訳の一覧の見出し：H＝JPY は `liveTranslation.list.prices`（今のキー）、それ以外は `liveTranslation.list.pricesHome`（`{currency}`）。

### 4-6. AI 翻訳 `ai-language-core.ts`

```ts
export const AI_RELAY_LANGS_JA_PAIRS = ['ja', ...AI_PARTNER_LANGS] as const; // 中継が今受ける11（片方 ja）
export type AiRelayCaps = 'ja_pairs' | 'any_pair'; // GX-10 の前は 'ja_pairs' の固定値（設定・通信で変えない）
export function aiSelfLanguage(display: AppLanguage): string;                 // 表示言語のコード
export function aiPartnerChoices(self: string, caps: AiRelayCaps): readonly string[]; // 空＝使えない
export type AiWay = 'self_to_partner' | 'partner_to_self';
export function toAiWire(self: string, partner: string, way: AiWay): { direction: AiDirection; partnerLang: string } | null;
```

| self | caps | `aiPartnerChoices` |
|---|---|---|
| ja | ja_pairs | `AI_PARTNER_LANGS`（今の10・今の並び） |
| en・ko・zh-Hans・zh-Hant・th・vi・fr・de・es・it | ja_pairs | `['ja']` |
| pt・id | ja_pairs | `[]`（使えない） |
| 11言語のどれか | any_pair | 11言語から自分を除いた10（U9・GX-10 の後） |

| self | partner | way | `toAiWire` |
|---|---|---|---|
| ja | en | self_to_partner | `{ direction:'from_ja', partnerLang:'en' }`（今の「日本語 → 相手」） |
| ja | en | partner_to_self | `{ direction:'to_ja', partnerLang:'en' }` |
| en | ja | self_to_partner | `{ direction:'to_ja', partnerLang:'en' }` |
| en | ja | partner_to_self | `{ direction:'from_ja', partnerLang:'en' }` |
| en | fr | 任意 | null（GX-10 の前は送れない） |
| ja | ja | 任意 | null |
| pt | ja | 任意 | null（`isSupportedPartnerLang('pt')` が偽） |

画面（`ai-translate.tsx`）の state：今の `direction`・`partner`（`:63-64`）を、利用者の選択 `way: AiWay`（初期 `'self_to_partner'`）と `uiPartner: string`（初期：自分が `ja` なら `'en'`、それ以外は `'ja'`）に置き換え、描画のたびに `const wire = toAiWire(self, uiPartner, way)` を作る。`wire` が null（pt・id・GX-10 の前の組）なら送信と音声を止めて `aiTranslate.selfUnsupported` を出す。null でなければ `const direction = wire.direction; const partner = wire.partnerLang;` とし、`const req = { text, direction, partnerLang: partner };`（`:132`）と冪等キーの行（`:139`）は**文字どおり変えない**。自分が `ja` の時の初期値は今と同じ（`from_ja`・`en`）。結果の state（`:67`）も今の `{ direction, partner }` のまま。

---

## 5. 実装の単位の分け方

1つの単位＝1人の担当が半日で終わる大きさ。どの単位も：`npx tsc --noEmit`・`npm test`（`node --test "src/**/*.test.mjs"`）・`npm run lint`（19 problems を増やさない）が通ること。辞書のキーを足す単位は **13言語すべて**に足す（`i18n-dict.test.mjs` が同じキーを求める。訳は GX-17 と同じく AI の訳で、ネイティブの確認は GX-12）。`git add .` を使わず明示のパスで stage する。

| 単位 | 中身 | 触るファイル | 辞書（名前空間） | 合格の線（機械で判定） | 依存 | 検品 | フラグの後ろか |
|---|---|---|---|---|---|---|---|
| **U1（最初）** 基準通貨での換算の表示（W-05 の仮の止めを外す） | §4-4 の core を作る。`yenOnlyConversionEnabled` の3つの入口を `planConversionDisplay` に置き換える。スマートカメラ・翻訳タブ・カメラ翻訳・写真翻訳の額を `formatHomeAmount`、レートの行を `formatTripRate` へ。翻訳タブの換算を `planConversionDisplay` へ替え、`resolveTripPriceConversion`・`TripPriceConversion`・`TranslationPriceConversion` を消す（部品の prop と配線は §4-4 の「画面への配線」のとおり）。`translation-price-format.ts` の「約」の直書きをやめ、部品で `t('smartCamera.approxJpy')`。§4-5 の `smartCameraMode`・`smartCameraLabels` も作り、スマートカメラの切り替え・案内の文言をそれで選ぶ。**スマートカメラを出す条件は今のまま**（`getTranslationSourceLanguage(currencyForDisplay) != null`。U4 で変える）なので、U1 で起きる形は `both`（換算あり）と `translate`（国内など換算なし。例：ja×L＝USD×H＝USD）だけ。`translate` の時に「翻訳・USD換算 ON」と出さないよう、`translateOnly` のキーもこの単位で足す（`convertOnly` は U4）。一覧の見出しは H＝JPY なら今のキー・他は `liveTranslation.list.pricesHome` | 新：`src/utils/conversion-display-core.ts`・`src/utils/conversion-display.test.mjs`。変更：`src/utils/home-currency-core.ts`（`yenOnlyConversionEnabled` を消す）・`src/utils/yen-only-conversion.test.mjs`（§6-4 の形へ書き直し・ファイル名は `conversion-display-entry.test.mjs` に変えてよい）・`src/utils/home-format-callers.test.mjs`（`PENDING` から `SmartCameraLayer.tsx`・`translation-price-format.ts`、`PENDING_RATE` から `LiveTranslationCamera.tsx` を消す）・`src/lib/live-text-core.ts:1511-1524`・`src/lib/translation-price.test.mjs`・`src/components/live-text/translation-price-format.ts`・`SmartCameraLayer.tsx`・`LiveTranslationCamera.tsx`・`PhotoTranslationPanel.tsx`・`src/components/camera/CameraPreview.native.tsx`・`CameraPreview.tsx`・`CameraPreview.web.tsx`（`smartCamera` に `homeCurrency` を足す）・`src/app/(tabs)/index.tsx:1005`・`src/app/(tabs)/translation.tsx:319-332`・`src/i18n/dict/*.ts`（13）・`src/i18n/ja-literals-baseline.json`（`--update` で下げる） | `smartCamera.toggle.{a11y,on,off}.home`・`smartCamera.hint.home`・`smartCamera.toggle.{a11y,on,off}.translateOnly`・`smartCamera.hint.translateOnly`・`liveTranslation.list.pricesHome`（新しいキーの訳は `i18n-glossary.test.mjs:78` の「換算」の訳語〈en は convert／conversion を含む・ko 환산・zh-Hant 換算〉を守る） | ①§6-2 の前後比較（7通貨×H＝JPY）が通る ②§6-3 の全組 ③`home-format-callers.test.mjs` の表が縮んだ状態で通る ④`yenOnlyConversionEnabled` が `src/` に無い（grep）⑤`ja-literals` の基準値が1下がる ⑥`git diff --stat src/db src/hooks/use-history* src/utils/save-values-core.ts` が空 | なし（GX-10 を待たない）。**v8 の `resolveTripRate` の配線の単位は、この単位の後で両画面を同時に替える**（§2-4 の 7） | **要**（金額の表示＝保護の領域。独立検品） | 後ろにしない（理由：H≠JPY の旅行でだけ変わり、ja×円の出力は前後比較で同じと固定する。H≠JPY は W-05 の基準通貨の選択で作れる） |
| U2 言語の表と文字種の core | §4-1〜§4-3 の core（`CURRENCY_LOCAL_LANGUAGES`・`LEGACY_JA_SOURCE`・`detectLineScript`・`scriptOfLocalLanguage`・`scriptSource`・`resolveTranslationPlan`・`resolveLineSource`・`primarySource`・`needsTranslation`）と §4-2 の `resolveTranslationTarget`。画面にはつながない | 新：`src/lib/translation-plan-core.ts`・`src/lib/translation-plan-core.test.mjs` | なし | §6-1・§6-5 の性質テスト（13×33×文字種）・`LEGACY_JA_SOURCE` が今の `translation-languages.ts:20-30` の値と同じ（テストに写しを持つ）・`CURRENCY_LOCAL_LANGUAGES` が33通貨を網羅 | なし | 不要（画面に出ない）。U5 の検品で一緒に見る | − |
| U3 訳先の読み込みの hook | 端末の対応言語（`getTranslationEnvironment()`・`src/lib/text-translation-service.ts:65`）を1回読んで覚え、`resolveTranslationTarget(useAppLanguage(), supported)` を返す hook。表示言語の変更で描き直す | 新：`src/hooks/use-translation-target.ts`（core は U2） | なし | `tsc`・U2 のテスト。hook は薄く（判断は core） | U2 | 不要 | − |
| U4 訳先・訳元・要否の配線（**訳先と訳元を同じ単位で替える**） | ①訳先：スマートカメラ（`index.tsx:1001`）・メモ候補（`index.tsx:591` の `translateMemoLines` に `targetLanguage` を渡す。`translation-service.ts:31` の既定は残す）・翻訳タブの初期の訳先（`resolveInitialLanguages` に第3引数・§4-3）を、`resolveTranslationPlan` の `target`（legacy は常に `'ja'`、general は U3 の値）へ ②訳元：`plan = resolveTranslationPlan(currencyForDisplay, target)`。スマートカメラを出す条件を `smartCameraMode`（§4-5。`convert` を含む）へ。`SmartCameraLayer` の prop `sourceLanguage: string` を `plan: TranslationPlan \| null`（`translate` が偽なら null）に替え、行ごとの訳元を `resolveLineSource(text, plan)` へ（legacy は今の関数そのもの）。`convert` の時は価格の行だけ ③メモ候補（`index.tsx:569-573`）：`needsTranslation(plan)` が偽なら今の null の時と同じく翻訳しない、真なら `primarySource(plan)` を訳元に ④翻訳タブの初期の訳元（`translation.tsx:308`）：旅行ありは `primarySource(resolveTranslationPlan(activeTrip.base_currency, 初期の訳先))`、旅行なしは今どおり null ⑤英語への切り替えの1行（`translation.target.fallback`）を翻訳タブとスマートカメラの案内の場所に出す | `src/app/(tabs)/index.tsx:564-576・994-1006`・`src/components/live-text/SmartCameraLayer.tsx`・`src/components/camera/CameraPreview*.tsx`・`src/app/(tabs)/translation.tsx:306-313`・`src/lib/text-translation-core.ts`・`src/lib/text-translation-core.test.mjs`（足すだけ。今の行は変えない）・`src/i18n/dict/*.ts` | `translation.target.fallback`・`smartCamera.toggle.{a11y,on,off}.convertOnly`・`smartCamera.hint.convertOnly` | ①§6-2 の前後比較（表示 ja×7通貨×H＝JPY×supported∈{null・`[]`・一覧}で、層を出すか・形・訳先・主な訳元・行ごとの訳元・キーが今と同じ）②`text-translation-core.test.mjs` の今の行が全部通る ③**同じ言語の要求を出さない配線の検査**（静的）：`index.tsx` の `translateMemoLines(` の前に `needsTranslation(` があり、訳元は `primarySource(` の値・`index.tsx` が `getTranslationSourceLanguage` と `DEFAULT_TARGET_LANGUAGE` を使わない ④`smartCameraMode` の表 | U1・U2・U3 | 要（翻訳の出力が変わる。表示 ja で変わらないことを見る） | 後ろにしない（理由：ja×7通貨は前後比較で同じ。変わるのは26通貨〈未公開〉・H≠JPY（換算だけの形）・表示 ja 以外〈`SHOW_MULTILINGUAL_UI=false` の間は開発版だけ〉） |
| U5 言語の名前と旧い表の片付け | §4-1 の表に出る言語で名前の無い9コードの `language.name.*` を13言語に足し、`translation-language-names.ts:27-52` に登録。`src/config/translation-languages.ts`（呼ぶ所が無くなる）を消し、`src/constants/currencies.test.mjs:192-205` を直す（7通貨の値の検査は `LEGACY_JA_SOURCE` の検査として `translation-plan-core.test.mjs` へ移す・`Partial` の静的な検査の一覧から `translation-languages.ts` を外す）。`src/i18n/gx08b-names.test.mjs:88-89` は `KNOWN_LANGUAGE_CODES` を前の一覧と完全一致で固定しているので、期待の一覧に9コードを足す（**前の22コードの ja の名前は1文字も変えない**＝同じファイルの次の試験がそのまま通る）。OCR の `ocr-languages.ts` は触らない | `src/config/translation-language-names.ts`・`src/config/translation-languages.ts`（削除）・`src/constants/currencies.test.mjs`・`src/i18n/gx08b-names.test.mjs`・`src/i18n/dict/*.ts` | `language.name.{cs,da,he,hu,ms,nb,sv,fil,af}` | ①§4-1 の表に出る全言語に `language.name.*` がある（テスト）②`getTranslationSourceLanguage` が `src/` に無い（grep） | U4 | 不要（名前の追加と片付け） | − |
| U6 翻訳タブ・カメラ翻訳・写真翻訳の残り | カメラ翻訳・写真翻訳の行ごとの訳元は利用者の選んだ1つの訳元のまま（今の `resolveSourceLanguageForText`）。ここでは訳先が表示言語になった時の読み上げ（`resolveTtsVoiceLanguage`）・言語の名前・案内の確認と、`pt`→`pt-BR` の識別子の扱い（§4-2）の配線だけ | `src/app/(tabs)/translation.tsx`・`src/components/live-text/*`（必要な所だけ） | 必要な時だけ | U4 の表の再確認・`tsc` | U4 | 不要（U4 で見る） | U4 と同じ |
| U7 AI 翻訳の自分の言語（中継を変えない） | §4-6 の core。`ai-translate.tsx` の向きの選択を「自分（表示言語）⇄相手」へ。自分が ja 以外は相手＝日本語だけ、pt・id は使えない案内 | 新：`src/lib/ai/ai-language-core.ts`・`ai-language-core.test.mjs`。変更：`src/app/proplus/ai-translate.tsx:63-64・244-248`・`src/i18n/dict/*.ts` | `aiTranslate.selfUnsupported`（pt・id の案内） | ①§4-6 の2つの表 ②`gx07g-screens.test.mjs:454-455`（送る形と冪等キーの行）が**そのまま通る** ③表示 ja で向きのキーが今の `aiTranslate.direction.fromJa/toJa` | U2 は不要。GX-10 を**待たない** | 要（Pro+・送る内容） | Pro+ の入口のフラグ（`SHOW_PRO_PLUS=false`）の後ろ（今のまま） |
| U8 旅行ごとの「現地の言語」の選択（kv）＝**Human 判断 H-GX09-2 の後** | 多言語の通貨（表の言語が2つ以上）の旅行で、スマートカメラ・翻訳タブに「現地の言語：○○」の選択を出し、`expo-sqlite/kv-store` に旅行の id → 言語コードを保存（新しいキー `translation_local_language_v1`。`smart-camera-preferences.ts` と同じ置き場・DB の `travelrate.db` は触らない）。選んだら plan の `languages` を `[選んだ言語]` にする。**表示 ja×7通貨（legacy）では出さない**。保存するのは言語のコードだけ（翻訳の内容は保存しない）。消す経路：旅行の削除・データの全削除（`src/app/data-management.tsx`）で一緒に消す。Web は翻訳が無い（iOS だけ）ので Web の置き場は作らない | 新：`src/lib/trip-local-language-preferences.ts`（kv の読み書き）＋純粋な部分は U2 の core に。変更：スマートカメラ・翻訳タブ・データの全削除の経路 | `translation.localLanguage.*` | ①kv のキーの読み書きの純粋な部分のテスト（壊れた JSON・知らない旅行 id）②全削除の後に kv が空 ③legacy で選択が出ない | U4・Human | 要（UI の追加・データの削除の経路） | 後ろにする（`SHOW_MULTILINGUAL_UI` の後ろ） |
| U9 AI 翻訳の任意の組・pt・id（GX-10 の後） | `AiRelayCaps` を `'any_pair'` にし、アプリの型を `{ source, target }` へ（GX-10 設計 §5-4：冪等キーの元を `source\|target\|text` へ・`gx07g-screens.test.mjs:454-455` の更新） | GX-10 設計 §5-4 のとおり | GX-10 設計のとおり | GX-10 設計 §9 | **中継 G1〜G3 の deploy と H-GX06 の承認を待つ** | 要 | Pro+ のフラグの後ろ |

順：U1 → U2 → U3 → U4 →（U5・U6 は並べてよい）。U2・U3 は U1 と並べてもよい（画面につながない）。U7 は U1 と並べてよい（依存なし）。U8 は Human 判断と U4 の後。U9 は GX-10 の後。**U4 の前に訳先だけを替える単位を作らない**（訳先＝表示言語・訳元＝旧い表の組み合わせだと、表示 en×USD で en→en の要求になる）。

### 5-1. 新しい辞書のキー（ja の値。13言語に足す）

| キー | ja の値 | 単位 |
|---|---|---|
| `smartCamera.toggle.a11y.home` | かざして翻訳・{currency}換算 | U1 |
| `smartCamera.toggle.on.home` | 翻訳・{currency}換算 ON | U1 |
| `smartCamera.toggle.off.home` | 翻訳・{currency}換算 OFF | U1 |
| `smartCamera.hint.home` | 商品名や値札にかざすと、翻訳と{currency}換算を表示します | U1 |
| `liveTranslation.list.pricesHome` | 見えている価格（{currency}換算） | U1 |
| `translation.target.fallback` | {language}への翻訳にこの端末が対応していないため、{fallback}で表示します | U4 |
| `smartCamera.toggle.a11y.translateOnly` | かざして翻訳 | U1 |
| `smartCamera.toggle.on.translateOnly` | 翻訳 ON | U1 |
| `smartCamera.toggle.off.translateOnly` | 翻訳 OFF | U1 |
| `smartCamera.hint.translateOnly` | 商品名や値札にかざすと、翻訳を表示します | U1 |
| `smartCamera.toggle.a11y.convertOnly` | かざして{currency}換算 | U4 |
| `smartCamera.toggle.on.convertOnly` | {currency}換算 ON | U4 |
| `smartCamera.toggle.off.convertOnly` | {currency}換算 OFF | U4 |
| `smartCamera.hint.convertOnly` | 値札にかざすと、{currency}換算を表示します | U4 |
| `language.name.cs`・`da`・`he`・`hu`・`ms`・`nb`・`sv`・`fil`・`af` | チェコ語・デンマーク語・ヘブライ語・ハンガリー語・マレー語・ノルウェー語・スウェーデン語・フィリピノ語・アフリカーンス語 | U5 |
| `aiTranslate.selfUnsupported` | この表示の言語には、AI翻訳がまだ対応していません。通常の翻訳（端末内・無料）をお使いください。 | U7 |

---

## 6. テストの設計

### 6-1. 見本の組（13 × 33 × H）

- 全組の性質テスト（ループ）：表示13 × L 33 × H ∈ {`JPY`・L と同じ・`USD`・`EUR`・`KRW`（0桁）}。確かめる性質：INV-GX09-06・07・08、「plan が legacy ⇔ 表示 ja かつ L が7通貨」、`needsTranslation` と `smartCameraMode` の整合
- 名前つきの見本（期待値を書く）：§2-3 の表の25行・§4-3 の表・§4-4 の表・§4-6 の表をそのままテストの表にする
- 0桁・2桁・小さいレート：H＝KRW・VND（0桁）・USD（2桁）、レート 0.0073・1370・0.00073 で `formatConversionAmount` が `formatHomeAmount(額×レート, H)` と同じ

### 6-2. 日本語×円の前後比較（今の出力と同じ）

テストの中に**今の式の写し**を凍結して持つ（今の関数を import せず、HEAD `9fbd68f` の式を文字どおり写す。今の関数は U1・U5 で消える／変わるため）：
- 旧いスマートカメラの換算：`rate > 0 && Number.isFinite(convert(a, rate)) ? '約' + formatJpy(convert(a, rate)) : null`（`SmartCameraLayer.tsx:116-123`。「約{amount}」の ja の値と合わせる）
- 旧い翻訳タブ：`resolveTripPriceConversion`（L＝JPY→null・レートの正規化）＋`formatTranslationPrice`（額>0 の条件）
- 旧いレートの行：`formatRate(rate, L)`
- 旧い訳元：`{USD:'en',GBP:'en',EUR:'en',KRW:'ko',TWD:'zh-Hant',THB:'th',JPY:null}` と、行ごとの `resolveSourceLanguageForText(text, primary, 'ja')`
- 旧いスマートカメラを出す条件：`iOS && 旧い訳元 != null`、訳先 `'ja'`、キー `smartCamera.toggle.*`

比べる範囲：表示 ja × L ∈ 7通貨 × H＝`'JPY'`、と旅行なし（H＝JPY・予備の円のレート）。端末の対応言語 `supported` ∈ {null・`[]`（iOS 18 未満・取得の失敗）・`['en','ja','ko','th','zh-Hans','zh-Hant']`・`['de','fr']`（ja が無い）} のどれでも、訳先が `'ja'`・スマートカメラの形が今と同じ（`both`／層なし）であること。額の格子：0・0.5・1・12.5・999.99・1,000,000・NaN・Infinity・-1。レート：0・-1・NaN・0.0073・0.11・4.5・150・175。文の見本（行ごとの訳元）：「CHEESE」「떡볶이」「ราคาปกติ」「會員價」「会员价」「本日特売」「チーズ」「$12.50」「」「Сыр」。**全部で `deepEqual`**。

### 6-3. 換算の門の全組

`planConversionDisplay` の §4-4 の表の全行＋：H の生の値 `['JPY', undefined, null, '', ' JPY', 'jpy', 'XYZ', 0, {}, []]`（`undefined`・`null`・`'JPY'` だけ JPY と読む）× L の7通貨 × レートの不正値。`rateAxis:'jpy_table'` で H≠JPY は必ず hidden。

### 6-4. 入口の静的な検査（`yen-only-conversion.test.mjs` の置き換え）

今の `:40-75` と同じ方式（コメントを除いたソースに正規表現）で：
- `index.tsx`：`smartCamera` の換算が `planConversionDisplay(` を通り、層へ渡すのは保存用の `rate` そのものでなく、門を通った値（今の `:46-47` の「`<SmartCameraLayer … rate={rate}` が無い」も残す）
- `translation.tsx`：換算が `planConversionDisplay(` を通る（`resolveTripPriceConversion` は消えている）・`useMemo` の依存に `target_currency` がある・`<LiveTranslationCamera` と `<PhotoTranslationPanel` に渡すのはその結果
- `LiveTranslationCamera.tsx`：レートの行が `formatConversionRateLine(` か `formatTripRate(` を通り、`formatRate(` を直接呼ばない（`home-format-callers.test.mjs` の `PENDING_RATE` からも消える）
- `SmartCameraLayer.tsx`・`translation-price-format.ts`：`formatJpy(` を呼ばない（`PENDING` から消える）

### 6-5. 対応しない言語の組

- `resolveTranslationTarget`：§4-2 の表（pt・id が無い端末・英語も無い端末・空の一覧・null）
- 現地の言語が端末で非対応（`cs`・`fil` など）：core は訳元を返す。非対応の表示は今の可否の確認の経路（core の外）。core のテストは「訳元が訳先と同じにならない」だけを見る
- AI：`aiPartnerChoices`（pt・id は空）・`toAiWire`（ja を含まない組は null）

### 6-6. レートが無い時

`no_rate` の時：額の文字列が null・レートの行は `formatTripRate` の「レート未設定」・スマートカメラは「レート未設定」の文。H＝JPY の時の文字列が今と同じ（§6-2 に含む）。

---

## 7. Human の判断が要る点

| ID | 判断 | 選択肢 | 推奨 | 止まるもの | 止まらないもの |
|---|---|---|---|---|---|
| H-GX09-1 | 日本語の利用者の EUR の旅行の訳元を `en` のままにするか | ①`en` のまま（不変条件どおり）②新しい規則の `fr` へ（フランス語の値札が正しく訳される見込み・ドイツ・イタリアでは逆に悪くなる・今の利用者の訳が変わる） | ①（U8 の利用者の選択で補う） | ②を選んだ時だけ：`LEGACY_JA_SOURCE.EUR` を外す小さい単位 | すべて |
| H-GX09-2 | 旅行ごとの「現地の言語」の選択（U8）を入れるか | ①入れる（kv に言語コードだけ・DB は変えない・画面に選択が1つ増える）②入れない（翻訳タブのその場の選択だけ） | ① | U8 | U1〜U7 |
| H-GX09-3 | 表示言語の端末内の翻訳が無い時に英語へ切り替えるか | ①英語へ（1行の案内）②訳さない | ①（AI が決めた。理由：訳が全く出ないより役に立つ） | − | − |
| H-GX09-4 | 端末内の言語の自動判定（NaturalLanguage をネイティブで呼ぶ）を将来入れるか | ①入れる（ネイティブの関数の追加・実機の評価）②入れない | 実機の評価の後に決める | なし（本線は表＋選択） | すべて |
| H-GX09-5 | 通貨→現地の言語の表（§4-1）の値 | AI の推定のままでよいか・見直すか | 推定のまま進め、実機と利用者の声で直す（表は1か所・テストが網羅を固定） | なし | すべて |
| H-GX06（既存） | GX-10 の実装の承認 | − | GX-10 設計のとおり | U9 | U1〜U8 |
| HX（既存） | `SHOW_MULTILINGUAL_UI` を true にする時期 | − | GX-08・GX-12 の後（`feature-flags.ts:46-49`） | 表示 ja 以外の利用者に U4〜U6 が届く時期 | 実装・テスト |

AI が決めた物（理由は §2）：訳先＝表示言語（D1）・訳元の規則と legacy の例外の範囲（D2）・要否の規則（D3）・換算の門と「読めない H は出さない」（D4）・文言の形と言語の名前（D5）・AI の自分の言語の写し（D6）。

---

## 8. 未確認の点（実機でしか分からない）と実機確認の項目の案

**未確認（推測を確かめた事実と分けて書く）**

| 点 | 分かっていること（確かめた事実） | 分からないこと |
|---|---|---|
| 端末内の翻訳の対応言語 | アプリは実機の `LanguageAvailability().supportedLanguages` の `minimalIdentifier` を使う（`TabirateTranslationModule.swift:28-35`）。zh-Hant が zh-TW に正規化されるのは実機で確認済み（`translation-language-names.ts:13-15`） | **13言語すべてが訳先として使えるか**（特に `id`・`vi`・`pt`）。Context7 で読めた Apple の一覧は iOS の端末の言語の一覧で、翻訳の API の一覧ではない。`pt` が `pt` か `pt-BR` で返るか。`cs`・`da`・`hu`・`ms`・`nb`・`sv`・`fil`・`af`・`he` が訳元として使えるか |
| 言語のモデルのダウンロード | 未導入の組は `needs_download` の案内を出し、押すとダウンロードする作り（`SmartCameraLayer.tsx:175-190`） | 訳先が表示言語になると、利用者ごとに初めての組が増える。ダウンロードの大きさ・時間・通信の確認の画面がどう出るか |
| 誤った訳元での翻訳 | 失敗は原文のまま出す作り（`translation-languages.ts:11-12`） | 英語の文を `fr` として訳した時に、原文のまま返るか・意味の無い訳を返すか（§2-2 の弱い所の重さ） |
| 文字認識（OCR）の言語 | Vision の言語は L（メイン）・訳元（翻訳タブ）から渡す。`id` は表に無いので `en-US`（`live-text-core.ts:206-230`） | インドネシア語・ベトナム語（`vi-VT`）の認識の精度。アラビア文字・ヘブライ文字・デーヴァナーガリーの認識（GX-19） |
| 読み上げ・音声入力 | 声の選択は訳先の言語から（`resolveTtsVoiceLanguage`） | 13言語の声の有無（端末の設定による） |
| AI の地域・言語 | 中継の 451・`unsupported_language` はローカルの試験と workerd で確認（中継 README） | 本物の Cloudflare での国の判定（Human） |

**実機確認の項目の案（`TEST_CHECKLIST.md` に足す案。Human が行う）**

1. 開発版の「翻訳PoC」画面（`translation-poc.tsx:218-220`）で `supportedLanguages` を書き出し、13言語と §4-1 の言語がどの識別子で入っているかを記録する（iOS の版ごと）
2. 表示言語を en・ko・pt・id に切り替え（開発版のプレビュー）、USD の旅行でスマートカメラの訳が表示言語で出る・初めての組でダウンロードの案内が出る
3. 基準通貨 USD・現地 JPY の旅行（訪日）：スマートカメラが「翻訳・USD換算」で出て、¥1,000 の値札に USD の額が出る。翻訳タブの写真翻訳・カメラ翻訳にも USD の額とレートの行が出る
4. 基準通貨 GBP・現地 USD・表示 en：スマートカメラが「USD…」ではなく「GBP換算」だけ（翻訳の行が出ない）
5. 表示 ja・基準通貨 JPY・現地 USD／EUR／KRW／TWD／THB／JPY：スマートカメラ・メモの訳・翻訳タブの初期値・価格の「約¥」が更新の前の版と同じ（並べて比べる）
6. 英語の文を `fr` の訳元で訳した時の見え方（§2-2 の弱い所）
7. レート未設定の H≠JPY の旅行で「レート未設定」が出て額が出ない
8. Pro+ の AI 翻訳：表示 en で「English → 日本語」「日本語 → English」が送れる（模擬の中継と、DEV の中継）。表示 pt で案内が出て送らない

---

## 9. GX-09 の範囲と単位の対応

| GX-09 の範囲 | 満たす単位 | 後回しにする物（理由） |
|---|---|---|
| 翻訳先＝表示言語 | U2（`resolveTranslationTarget`）・U3・U4（スマートカメラ・メモ・翻訳タブの初期値）・U6（読み上げ・識別子）・U7（AI の自分の言語） | AI の任意の組・pt・id は U9（中継の GX-10 と H-GX06 の承認が先） |
| 基準通貨が円でない旅行 | **U1**（換算の表示・文言・レートの行・訪日の旅行者の換算） | 26通貨の値札の換算は GX-19（W-20）で価格が読めるようになった時に自動で出る（GX-09 の追加の作業は無い）。v8 の自動のレートは、`resolveTripRate` を画面へつなぐ単位で両画面を同時に替える |
| 「円の旅行なら翻訳不要」の一般化 | U2（規則）・U4（スマートカメラ・メモ・翻訳タブへの配線）・U5（言語の名前・旧い表の片付け） | 同じ文字を使う複数の現地の言語の見分け（カナダのフランス語など）は U8（Human 判断 H-GX09-2）と H-GX09-4（自動判定）。アラビア文字などの行の OCR は GX-19 |
| スマートカメラの訳先 | U4（訳先・出す条件・形）・U1（換算の文言）・U4（換算だけの文言） | − |

要求から削った物は無い。後回しの物は上の理由のとおり（外の単位・Human の判断・実機の評価を待つ物）。

---

## 10. 改訂の記録

| 版 | 日付 | 内容 |
|---|---|---|
| 第1版 | 2026-12-03 | 初版（HEAD `9fbd68f` を読んで作成。コード・辞書・テストは変えていない） |
