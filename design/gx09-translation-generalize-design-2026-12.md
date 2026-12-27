# GX-09 翻訳機能の一般化：設計書（2026-12-03・第2版）

| 項目 | 内容 |
|---|---|
| 版 | **第2版**（2026-12-03）。第1版（commit `d9d761f`）への独立検品「条件つき合格」の指摘を直した版。§の番号・決めの番号（D1〜D7）・単位の名前（U1〜U9）は変えず、足した物は枝番（U1b・§1-5b・§4-7・§5-2・INV-GX09-06b など）にした。改訂の中身は下の「版と改訂の記録」 |
| 要求 | GX-09「翻訳機能の一般化（翻訳先＝表示言語・基準通貨が円でない旅行・『円の旅行なら翻訳不要』の一般化・スマートカメラの訳先）」 |
| 対象 | アプリ `trc-tier-foundation`（branch `feat/i18n-multicurrency`・HEAD `9fbd68f`）。行番号はすべてこの HEAD のもの。第2版を書いた時の HEAD は `c6a0c5c` で、`9fbd68f` からの差は Pro+ のメモの画面・`use-apply-flow.ts`・辞書だけ（本書が行番号を引く `index.tsx`・`translation.tsx`・`live-text-core.ts`・`extract-prices.ts`・`SmartCameraLayer.tsx` などは同じ。`git diff --name-only 9fbd68f c6a0c5c` で確かめた） |
| 範囲 | 端末内の翻訳（翻訳タブ・写真翻訳・カメラ翻訳・スマートカメラ・メモ候補の翻訳）・翻訳の画面の換算の表示・**メインカメラが出す価格の候補の通貨の検査（U1b）**・Pro+ の AI 翻訳の「自分の言語」 |
| 範囲外 | 中継（`tabirate-ai-gateway`）の変更（＝GX-10。§7 で境目を書く）・OCR の通貨ごとの価格の解析そのもの（`extractPriceReadings` は変えない。GX-19）・DB の版・**保存の流れ（`runSaveEntryFlow`・`deriveEntryAmounts`）と保存済みの記録**（※第1版の「保存の経路は範囲外」は誤り。U1b は保存に入る前の「候補として出す額」を変える。§1-5b）・利用枠とプランの判定・13言語の訳文の品質（GX-17）・表示言語の決め方そのもの（GX-02） |
| 前提の文書 | `design/world-data-architecture-2026-12.md`（§2-4・§2-7・§3-5・INV-12・INV-21・INV-22）・`design/gx05-home-currency-design.md`（§12-2 S9）・Vault `旅レートカメラ_GX10_AI翻訳の言語一般化_原価評価・技術設計_2026-12-01.md` |
| 読む人 | この設計を実装する担当（文脈を持たない）。質問なしで実装とテストを書けることを目標にする |
| 行番号の注意 | 辞書（`src/i18n/dict/*.ts`）は書いた時点で別の担当が作業ツリーで変更中だった。本書の辞書の行番号は HEAD `9fbd68f` の物（`git show HEAD:src/i18n/dict/ja.ts` で確かめた）。実装の時はキーの名前で探す |

### 定数 `AI_RELAY_CAPS_NOW` を `'any_pair'` に替える前に要る事（U9b）

定数を替えるのは、次の全部が済んだ後に **Human が決めて**書き換える別の単位。今回までの U9・U9b は `'any_pair'` の動きを作って試験で確かめただけで、定数は `'ja_pairs'` のまま。

1. 中継 GX-10 の G1〜G3 の deploy（本番の今は `2fc5fc8`。これ以前の中継は日本語を含まない組・pt・id のテキストと、音声の `?target=` を断る）
2. H-GX06（GX-10 実装の承認）
3. 日本語を含まない組・pt・id の訳の質の確認（ラテン文字どうしの組で、正しい訳が `translation_rejected` で誤って断られる事がある点も）
4. pt・id の人の同意文の中身と取り扱い（G4）
5. TEST_CHECKLIST #148 を、`'any_pair'` の開発用 Build と G1〜G3 を入れた開発用の中継で実機確認（古い中継につないだ時に日本語の組の音声が動く事＝#148 確認⑤b を含む）
6. 古い中継（本番の今）につないだ時の断られ方も知っておく：pt・id のテキスト（ja ⇄ pt・ja ⇄ id）と、日本語を含まない組のテキストは全部断られる。音声は、日本語を含まない組が古い中継の入口に断られて「接続できません」の文（`aiTranslation.error.offline`）になるはず（コードの読みで、実機は未確認）
7. **定数の固定の試験（`ai-language-core.test.mjs` の「定数：AiRelayCaps は 'ja_pairs' の定数だけ」）と、`'ja_pairs'` の突き合わせの試験（同ファイルの①②③・守りの試験）を一緒に書き換える**（定数を替えると、これらは意図どおりに落ちる。`'any_pair'` の Build の通しは `ai-any-pair-build.test.mjs` が読み込みフックで先に確かめている）

### 版と改訂の記録

| 版 | 日付 | 内容 |
|---|---|---|
| 第1版 | 2026-12-03 | 初版（HEAD `9fbd68f` を読んで作成。commit `d9d761f`） |
| 第2版 | 2026-12-03 | 独立検品（条件つき合格）の指摘を直した。下の表 |
| 第2版・実装の検品の指摘の反映 | 2026-12-03 | U1・U1b の実装（commit `5f366cb`・`5aea6c9`）への独立検品「条件つき合格」の指摘を直した。U1-1（画面の配線の検査が言い換えで抜ける）・U1b-1（他の通貨の行が隣の価格の品名・翻訳の対象になる）・U1b-2（普通の語と衝突する印で今の利用者の正しい値札が隠れる）。決めは §4-7 の「弱い印・強い印」「行を外す」、§5-2、§6-7、§7 の R-GX09-6・R-GX09-7、§8 の「残る点」。§6-7 の「今は隠して新が出す行」の数を 15 から **14** に直した（39行の見本での実測。15 は別の26行の見本の数） |
| U6・U7 の実装 | 2026-12-04 | U6：訳先が表示言語になった時の読み上げ・言語の名前・案内・pt→pt-BR の識別子は U4・U5・U8 の実装と試験で済んでいる事を確かめ、試験の端末の一覧を2つ足した（実装の変更なし。`translation-notice.test.mjs` の「U6 の確認」）。U7：§4-6 の core（`ai-language-core.ts`）・画面（state は `way`・選択の相手・導いた `wire`/`direction`/`partner`/`aiBlocked`。`translate`・`startVoice` の先頭が `if (aiBlocked) return;`）・辞書 `aiTranslate.selfUnsupported`。**設計との違い**：①選択の相手の state（`chosenPartner`）を、表示言語の切り替えの後に前の選択が残らないよう `effectiveAiPartner` で選択肢に合わせてから `toAiWire` へ渡す（設計の `uiPartner` は、この合わせた値）②`AI_RELAY_CAPS_NOW`（`ja_pairs` の固定値）と `aiWayPair`（向きのチップの表示用）を足した③`useAppLanguage` は `useT` と別の import 文（`gx07g-screens.test.mjs` が `import { useT, type MessageKey } from '@/i18n';` の行を固定しているため） |
| U9 の実装（アプリの側） | 2026-12-04 | 中継 GX-10 の G1〜G3（`f75c5d1`・未 deploy）に合わせ、AI 翻訳の任意の組・pt・id の動きを**定数 `AI_RELAY_CAPS_NOW = 'ja_pairs'` のまま**作った（今の Build の動きは 1 バイトも変えない。`'any_pair'` に替えるのは中継の deploy・H-GX06・訳の質の確認の後に Human が決める別の単位）。詳しくは下の U9 の行 |
| U9b（U9 の検品の指摘の直し） | 2026-12-04 | **決め：`'any_pair'` でも、日本語を含む組（ja ⇄ 12言語。pt・id も）の音声は旧形式（`?direction=&lang=`）で接続し、新形式（`?target=` だけ）は日本語を含まない組だけ。** 理由：古い中継（本番の今・`2fc5fc8`）は `?target=` を全部 400 で断り、旧形式だけを受ける。新しい中継（`17df6e7`）は旧形式も受ける。この決めなら、定数を `'any_pair'` に替えた Build が古い中継につながっても日本語の組の音声は壊れない（検品者の再現：旧い入口は旧形式を受け、`?target=en`・`?target=ja`・`?target=fr` を全部 400）。判断は純粋な関数 `aiVoiceTarget`（再接続も同じ `target` で `open` するので同じ規則）。テキストは変えない（日本語を含む組のテキストの本体は古い中継の検査を通る＝試験で表に固定）。冪等キーの式は U9 のまま（caps で決まる。音声の形とは別）。ほか：守りの1枚 `aiGuardAnyPair`（`'any_pair'` でない時は組・訳す先を捨てる。client と hook の両方が通す）・`.trim()` の穴を塞ぐ試験・中継の一覧の突き合わせの診断・#148 の確認④と音声の項目の直し |

**第2版で直した所（指摘 → 決め → 書いた所）**

| 指摘 | 決め（1行） | 直した所 |
|---|---|---|
| 重大1：どの入口も値札の行の通貨の印を見ず、他の通貨の額を L の額として換算する（INV-GX09-06 が成り立たない） | 行の通貨の印を読み、「旅行の L ではありえない」印のある行には換算も価格の候補も出さない。33通貨の表から作る1つの純粋関数を全部の入口（メインカメラの候補・スマートカメラ・翻訳タブ・カメラ翻訳・写真翻訳）が通る。**保存の経路（メインカメラの候補）にも同じ取り違えがあることを今のコードで確かめた**ので候補にも掛ける。別の単位 **U1b** | §1-5b・§2-4（D4 の 9）・§3（01・02・06・06b）・§4-7・§5（U1b）・§5-2・§6-7・§7（報告の項目） |
| 重大2：端末の識別子（`zh-TW`・`zh`・`pt-BR` など）で規則④（言語の部分が同じ）が中国語の簡体と繁体をまたぐ | 端末の識別子⇔アプリの言語コードを明示の表で写す（zh は表だけ・前方一致しない）。中では正規化したコードだけで比べ、端末の識別子は別に持つ | §2-1・§3（07）・§4-2・§6-5・§8 |
| 重大3：es・it・pt・de の利用者のユーロ圏内の旅行などで、自分の言語の看板を別の言語として訳す（7組）。逆に訳すべき言語を落とす（7組） | 表示言語が L の現地の言語に入っていて現地の言語を選んでいない時は、表示言語と同じ文字種の行を訳さず、「現地の言語を選ぶ」の案内を1つ出す。U8 を `SHOW_MULTILINGUAL_UI` を true にする前に**必ず入れる**単位にする | §2-2・§2-3・§3（07b）・§4-3・§5（U8）・§7（H-GX09-2）・§9 |
| 中1：`no_rate` に `rate` が無いのに `formatTripRate(rate,…)` を呼ぶ（「¥NaN」・TypeError） | `no_rate` のレートの行は `formatTripRate` を呼ばず「レート未設定」の文 | §4-4・§6-6 |
| 中2：写真翻訳の「約」の組み立てが書かれていない | 式を書き、今の文字列との比較のテストを §6-2 に足す。show で額が有限でない時の表示も書く | §4-4・§6-2 |
| 中3：翻訳の理由が OCR の読まない文字種だけの組（56組）で、何も訳さない切り替えが出る | 要否に「その旅行の OCR がその文字種を読む」を足す（`ocr-languages.ts` の表を引く。GX-19 で OCR の言語が増えれば自動で出る）。換算だけの形も値札を読める通貨の時だけ | §2-3（D3）・§3（08b）・§4-3・§4-5 |
| 中4：メモの翻訳が全部の行を1つの訳元で送る（en×SGD で英語の行を zh-Hans として訳してメモに入る） | 行ごとに訳元を決め、訳元ごとに分けて**順に**送る。訳元の無い行は送らない。ja×7通貨は今のまま（全行を1つの訳元） | §2-2（D2 の 5）・§4-3・§5（U4）・§6-8・§8 |
| 小1：レート＝Infinity の時に今は「約¥0」・新は「レート未設定」 | 意図した変更として書き、前後比較の格子から外して別の試験にする | §4-4・§6-2・§7（報告の項目） |
| 小2：読めない H の生の値で、スマートカメラは隠し、メインの換算カード・保存は JPY と読む | 今の行では起きない（全部 `'JPY'`）ことと、理想の形（全画面が同じ読み方）を書く | §2-4（D4 の 3） |
| 小3：英語へ切り替えた後の「対応していません」が訳元の名前を出す | 原因（訳元・訳先・組）ごとに文を分ける | §2-5（D5 の 7）・§4-2・§5-1 |
| 小4：§2-3 の「主な訳元」の列が関数の定義と合わない | 表を関数の出力そのもの（`primarySource()`）にし、テストの表に使える形にした | §2-3・§4-3 |
| 小5：U7 で wire が null（pt・id）の時に `wire.direction` で落ちる | null の時の既定の値を書き、送信と**音声も**アプリで止める（中継の音声は `lang` の形しか見ない） | §2-6・§4-6・§5（U7） |
| 小6：U1 と U7 が同じ13の辞書を触る | 順（U1 → U1b → U4）と、並べる時の辞書の名前空間の分け方を書く | §5 |
| §7 | H-GX09-3（英語への切り替え。AI が決めた）を「報告の項目」へ移す。重大1の報告の項目を足す。H-GX09-2 を書き直す | §7 |
| 追加 | §5 の後に「日本語×円の今の利用者から見て変わること」の表 | §5-2 |

第2版の数は、検品の写し（`model.mjs` ほか）を自分の作業場所へ写し、第2版の規則に直して全組を流し直した値（§6 の各節に範囲を書く）。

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
- **値札の行の通貨の印を見るのは翻訳タブ（`extractTranslationPrices` の中・`live-text-core.ts:1597-1600`）だけ**。スマートカメラ（`SmartCameraLayer.tsx:83` の `extractConfidentPriceCandidates(text, currency)`）とメインカメラの価格の候補（`index.tsx:641` の `extractPriceCandidates(raw, readCurrency)`）は印を見ず、旅行の L の解析で数字を読む（取り違えの実例は §1-5b）
- メモ候補の翻訳（F5）は、全部の行を1つの訳元で1回の `translateBatch` に送る（`index.tsx:569`・`translation-service.ts:354-401`）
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
| **保存** | `src/hooks/use-history.ts:109-112` → `runSaveEntryFlow`（`src/hooks/use-history-core.ts:48`）。4つの値は `deriveEntryAmounts`（`src/utils/save-values-core.ts`）・`index.tsx:312` | `index.tsx:294` の `rate` | GX-06 で済み。**保存の流れ・保存の値の計算は GX-09 で触らない**。ただし保存に入る額の元＝メインカメラの価格の候補（`index.tsx:641`）は U1b で変わる（§1-5b） |
| 候補（保存の入口） | `index.tsx:641`：`extractPriceCandidates(raw, readCurrency)` → 候補のカード（`:1409-1428`。`joinSymbolAndAmount(c, p)` と `formatHomeAmount(convert(p, rate), homeCurrency)`）→ 押すと `handlePickPrice(p)` で入力欄へ入り、そのまま保存できる | `index.tsx:294` の `rate` | 候補が空なら今の「読み取れなかった」の案内（`home.ocrFail.title/desc`・`:1375-1385`） |

基準通貨で書く関数は既にある：`formatHomeAmount`（額）・`formatTripRate`（レートの行。H＝JPY は今の `formatRate` をそのまま呼ぶ・`format.ts:105-110`）・`homeSymbol`・`formatMoney`／`describeRate`（`src/utils/money-core.ts:171-229`）。

### 1-5b. 値札の通貨の取り違え（第2版で足した。今のコードで確かめた結果）

検品の写しを自分の作業場所へ写し、HEAD `9fbd68f` の関数そのもの（`extractPriceCandidates`・`extractConfidentPriceCandidates`・`buildSmartCameraEntries`・`extractTranslationPrices`）に値札の文字列を渡して確かめた。

| 旅行の L | 値札の行 | メインカメラの候補（**保存に入る**） | スマートカメラの換算の元の額 | 翻訳タブ |
|---|---|---|---|---|
| JPY | `US$ 1,200` | `1200`（¥1,200 として候補に出る。国内の旅行の ja×JPY の利用者でも押せば ¥1,200 で保存される） | 1200 | 出さない（印が USD） |
| JPY | `₩12,000`・`12,000원` | `12000` | 12000 | 出さない |
| JPY | `HK$ 1,280`・`฿120` | `1280`・`120` | 1280・120 | `HK$` は USD と読み出さない／`฿` は出さない |
| KRW | `¥1,280`・`1,280円` | `1280`（₩1,280 として。基準通貨 JPY なら約¥141 と出る） | 1280 | 出さない |
| USD | `€12.50`・`£4.99` | `12.50`・`4.99`（$ として） | 12.5・4.99 | 出さない |
| USD | `CHF 12.50`・`S$12.50`・`HK$ 12.50`・`RM 12.50` | `12.50` | 12.5 | **出す**（`$` を USD と読む・CHF・RM を知らない） |
| TWD | `US$ 12`・`HK$ 120` | `12`・`120` | 12・120 | `HK$` は TWD と読み出す |
| GBP | `1,280円`・`฿120` | `1280.00`・`120.00` | 1280・120 | 出さない |

まとめ：取り違えは**表示だけでなく保存の入口（候補）にもある**。翻訳タブは7通貨の印だけを知り、`HK$`・`S$` などを USD（台湾では TWD）と読む。第2版はこれを U1b（§4-7）で直す。全組の数は §6-7。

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
| `src/lib/live-text-*.test.mjs`・`src/utils/extract-prices-gate.test.mjs` | 文字種・価格の抽出・OCR の門 | 変えない（GX-09 は `extractPriceReadings`・文字種の関数を書き換えない） |
| `src/lib/translation-price.test.mjs:108・150・158・169-179`（第2版で足した行） | 翻訳タブで他の通貨の印の行を出さない（USD の旅行の `€12.00 Pasta`・`NT$180`・`¥1,200`・`₩18,000`・`Pasta 12.00 EUR`・`£4.99`、EUR の `£4.99`、KRW の `¥1,200`、TWD の `¥180`、GBP の `€12.00`）・TWD の `$` は台湾ドル | U1b で印の検査を差し替えても**そのまま通す**。第2版の規則を `live-text-core.ts` の写しに入れて `translation-price.test.mjs`・`live-text-*.test.mjs`（全部）・`extract-prices*.test.mjs` を流し、450件すべて通ることを確かめた |
| `live-text-core.ts` が import を1つも持たないこと（暗黙の固定） | `translation-price.test.mjs:18-20`・`live-text-menu.test.mjs` などは `ts-resolve-hook` を登録せずに `live-text-core.ts` を直接 import する。`live-text-core.ts` に `@/…` の import を足すと5つのテストのファイルが読み込みで落ちる（写しで確かめた：`ERR_MODULE_NOT_FOUND`） | U1b の印の表は `live-text-core.ts` の中に**文字で**持つ（import しない）。通貨の表と合っていることは、hook を登録する新しいテストで確かめる（§4-7・§6-7） |

### 1-8. 世界公開で壊れる／不自然になる所（重い順）

| 順 | 何が起きるか | 原因（ファイル:行） | 直す単位 |
|---|---|---|---|
| 1 | **英語・韓国語などの利用者に、訳が日本語で出る**（スマートカメラ・メモ候補・翻訳タブの初期値） | 訳先の `ja` 固定（`index.tsx:1001`・`translation-service.ts:31`・`text-translation-core.ts:15`） | U4 |
| 2 | **円以外の基準通貨の旅行で、換算が一切出ない**（W-05 の仮の止め。正しい額を出せるのに出していない） | `yenOnlyConversionEnabled`（3つの入口） | U1 |
| 2b（第2版） | **他の通貨の印の値札を旅行の L の額として読む**：スマートカメラの換算・メインカメラの価格の候補（押せばそのまま保存される）・翻訳タブ（`HK$`・`S$`・`CHF` などを USD と読む）。**今の ja×7通貨の利用者にも起きている**（例：KRW の旅行で `¥1,280` を ₩1,280＝約¥141） | `SmartCameraLayer.tsx:83`・`index.tsx:641`・`live-text-core.ts:1527-1541`（§1-5b） | U1b |
| 3 | **訪日の旅行者（L＝JPY・表示が ja 以外）にスマートカメラが出ない**。翻訳タブも換算を出さない | `JPY: null`（`translation-languages.ts:29`）・`base_currency === 'JPY'`（`live-text-core.ts:1518`） | U1（換算）・U4（翻訳） |
| 4 | **26通貨の旅行でスマートカメラ・メモの翻訳が出ない**（CHF・CNY・MXN・VND など） | 旧い表に値が無い（`translation-languages.ts:17-19`） | U4 |
| 5 | 円以外の旅行でスマートカメラの切り替えが「翻訳・円換算 ON」と出る（検品の指摘） | `smartCamera.toggle.*`（`ja.ts:686-689`） | U1 |
| 6 | 英語などの画面で翻訳タブの価格が「約¥2,038」（「約」の直書き） | `translation-price-format.ts:21` | U1 |
| 7 | カメラ翻訳の一覧の見出し「見えている価格（円換算）」・レートの行が円の書式 | `ja.ts:683`・`LiveTranslationCamera.tsx:572` | U1 |
| 8 | 多言語の通貨（EUR・CHF・CAD など）で訳元が1つに決まらない（EUR は常に `en`：フランス語の値札を英語として訳す） | `translation-languages.ts:23・35-36` | U2（規則）・U4（配線）・U8（利用者の選択・Human 判断） |
| 8b（第2版） | メモ候補の翻訳が全部の行を1つの訳元で送る。表示 ja 以外になると、例えば英語の利用者のシンガポールの旅行で英語の行を中国語として訳し、押せばメモに入って保存される | `index.tsx:569-591`・`translation-service.ts:354-401` | U4（行ごとの訳元・訳元ごとに順に送る） |
| 8c（第2版） | 表示言語が現地の言語の1つの時（ドイツ語の利用者のユーロ圏など）、自分の言語の看板を別の現地の言語として訳す・訳すべき別の言語を落とす | 第1版の規則（§2-2 の 2） | U2・U4（自分の言語の文字種は訳さない）・U8（現地の言語の選択） |
| 9 | 表示言語が ja 以外の Pro+ の利用者に「日本語 → 相手の言語」が出る。pt・id の利用者は中継が受けない | `ai-translation-core.ts:19-36`・中継 `src/api/languages.mjs:10` | U7（アプリ）・U9（GX-10 の後） |
| 10 | アラビア文字・ヘブライ文字・デーヴァナーガリーの行は文字種が `none` になり訳さない（AED・SAR・EGP・ILS・INR の旅行） | `live-text-core.ts:106-128`（文字種の表に無い）。OCR もこれらの言語を渡していない（GX-19） | U2（文字種）・GX-19（OCR） |
| 10b（第2版） | 26通貨の旅行の OCR は `en-US` だけなので、漢字・アラビア文字などしか理由の無い組（例：英語の利用者の香港）で「翻訳」の切り替えを出しても何も訳さない | `ocr-languages.ts:13-27` | U2・U4（要否に OCR が読む文字種を足す。§2-3） |

---

## 2. 決め（項目ごとに：決めた内容・理由・退けた案）

### 2-1. D1 訳先＝表示言語

**決めた内容**
- 訳先の初期値は表示言語（`useAppLanguage()`）。アプリの中の言語コードは表示言語のコードと同じ13個（`ja`・`en`・`ko`・`zh-Hans`・`zh-Hant`・`th`・`es`・`fr`・`de`・`pt`・`id`・`vi`・`it`）＋現地の言語のコード（§4-1）
- **（第2版で改めた）端末の識別子とアプリの言語コードを分けて持つ**。端末の一覧（`getSupportedLanguages()`）は `zh-TW`（実機で記録済み）・`zh-HK`・`zh`・`zh-CN`・`pt-BR` のような形で返る。これを §4-2 の**明示の表**でアプリの言語コードへ写す（`zh-Hant` ⇔ `zh-Hant`・`zh-TW`・`zh-HK`・`zh-MO`／`zh-Hans` ⇔ `zh-Hans`・`zh-CN`・`zh-SG`・`zh`〈地域の無い `zh` を簡体とみなすのは**推定**。§8 の実機確認〉／`pt` ⇔ `pt`・`pt-BR`・`pt-PT`／それ以外の言語は言語の部分〈`en-GB`→`en`〉）。**`zh` は前方一致しない**（`zh-TW` を `zh-Hans` の利用者の訳先にしない）。訳元・訳先・要否・「同じ言語か」の比較はすべて正規化したアプリの言語コードどうしで行い、端末の識別子は翻訳の呼び出しに渡す時だけ使う（型を分ける）
- 端末が訳先に対応しない時（`getSupportedLanguages()` を §4-2 の表で写した中に無い時）は、**英語（`en`）があれば英語へ訳し**、その旨を1行出す。英語も無ければ翻訳しない（今の「翻訳を利用できません」系の案内）。一覧がまだ読めていない間（null）は表示言語のまま（読めた後で入れ替わる）。この切り替えは AI が決めた（§7 の報告の項目 R-GX09-3）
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
2. **行ごとの訳元の規則（1つ。第2版で改めた）**：行の文字種 S について、上から順に
   - S が `none` → null
   - 利用者がこの旅行の現地の言語 X を選んでいて（U8）、X の文字種が S → X（X が訳先と同じなら null）
   - 現地の言語のうち文字種が S の言語（漢字の行は `ja` も含める）を表の順に並べる＝`same`
   - **`same` に訳先と同じ言語がある（＝表示言語がその文字種の現地の言語の1つ）→ null**（自分の言語の看板を別の言語として訳さない。同じ文字種の別の現地の言語の行も訳さず、「現地の言語を選ぶ」の案内〈U8〉で補う）
   - `same` がある → `same` の先頭
   - `same` が空 → 文字種からの既定（ハングル→ko・タイ文字→th・かな→ja・ラテン文字→en・漢字→null・それ以外→null）。既定が訳先と同じなら null
   - 第1版の「`own` でも表の先頭が訳先でなければ others の先頭で訳す」はやめた（es・it・pt・de の利用者のユーロ圏内・fr・it の利用者のスイス・fr の利用者のカナダで、自分の言語の看板を fr・de・en として訳していた〈7組〉）
3. **固定のデータの例外（legacy の表）**：表示言語が `ja`（訳先が `ja`）**かつ** L が7通貨の時だけ、今の旧い表の値（`USD/GBP/EUR→en`・`KRW→ko`・`TWD→zh-Hant`・`THB→th`・`JPY→null`）を「主な訳元」とし、行ごとの訳元は今の `resolveSourceLanguageForText`（`live-text-core.ts:172-199`）をそのまま使う。**今の利用者の訳を1文字も変えないため**（INV-GX09-01）。これは規則の別の分岐ではなく「7通貨×訳先 ja の主な訳元のデータ」で、§4-3 の関数の中の1か所だけで引く
4. 翻訳タブ（F1〜F3）は今までどおり、利用者が選んだ訳元を1つ使う（行ごとの補正は今の関数）。初期値は「主な訳元」（§4-3 `primarySource`）
5. **メモ候補の翻訳（F5。第2版で改めた）**：1回の要求で訳元を1つしか渡せない（`translateMemoLines`・`translation-service.ts:354-401`）ので、**行ごとに訳元を決め（`resolveLineSource`）、訳元ごとに行を分けて、分けた組を1つずつ順に**（前の組の `await` が終わってから次の組）`translateMemoLines` へ渡す。訳元が null の行は送らない（候補は原文1段の `idle`）。並べて送らない理由：ネイティブの翻訳の窓口は設定を1つしか持たず、組を切り替える途中の取り消しで要求が終わらなくなった前例がある（`index.tsx:580-587` の注記）。**legacy（表示 ja×7通貨）は今のまま全部の行を主な訳元の1組で送る**（INV-GX09-01）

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

**理由**：①通貨だけでは国が決まらない（EUR は20か国・USD は米国以外にも使われる）。DB に国を持たない以上、表の推定＋利用者の選び直し（翻訳タブ・U8）が今できる最善 ②「利用者の言語が現地の言語の1つなら、その文字種の行は訳さない」：同じ文字種の行が利用者の言語か別の現地の言語かは文字からは分からない。誤った訳元で自分の言語を訳すと意味の無い訳がメモにまで入るので、訳さない方を選び、「現地の言語を選ぶ」（U8）で正しい訳元を利用者に決めてもらう ③今の利用者（ja×7通貨）の訳を変えない（ja が現地の言語に入るのは JPY だけで、ja×JPY は legacy。この規則は ja×7通貨に1か所も効かない。§6 で全組を確かめた）。

**退けた案**：
- 旅行に現地の言語の列を足す：DB を変える（この単位では変えない）
- 端末内の言語の自動判定（Apple の NaturalLanguage `NLLanguageRecognizer` をネイティブで呼ぶ）を本線にする：ネイティブの関数の追加と実機確認が要り、値札・品名のような数語の文字列では判定が不安定（未確認）。将来の候補として §9 に残す（H-GX09-4）
- Apple Translation の訳元の自動判定（`source` を省く）：今のネイティブは訳元が必須の作りで、自動判定の経路は実機で確かめていない（`translation-languages.ts:9-10`）
- EUR を ja の利用者でも `fr` にする：今の利用者の訳が変わる（H-GX09-1 で Human が選ぶ）

**弱い所（知った上で残す）**

| 場面 | 起きること | 逃げ道 |
|---|---|---|
| 表示言語が現地の言語の1つ（14組：下の「落とす組」）で、別の現地の言語の看板を見る（例：英語の利用者のカナダのフランス語・ドイツ語の利用者のユーロ圏のフランス語） | 訳さない（自分の言語の行と区別できない）。「現地の言語を選ぶ」の案内を1つ出す | U8 で現地の言語を選ぶ（選べば訳す。§2-3 の全組で落とす組は0）／翻訳タブで訳元を選ぶ |
| 表示言語が現地の言語に入らず、同じ文字種の現地の言語が2つ以上（76組：EUR・CHF・CAD・MYR・PHP・SGD・ZAR） | 表の先頭の言語として訳す（例：英語の利用者のユーロ圏で、ドイツの看板も `fr` として訳す） | 同上（U8 で選べば0） |
| 表示 ja・EUR（legacy） | 今どおり `en` として訳す | H-GX09-1・翻訳タブ（U8 は legacy に出さない） |
| USD の旅行で米国以外（エクアドルなど）にいる | 英語とみなす（表は `['en']`） | 翻訳タブで訳元を選ぶ |

### 2-3. D3 「翻訳が要るか」の一般化

（2026-12-27：この節の「U8 なし」は、行く国・地域からの候補（§2-8）も無い場合を指す。候補がある時は U8 で選んだ時と同じ。）

**決めた内容（規則を1つに。第2版で改めた）**：**翻訳が要る ⇔ 現地の言語（U8 で選んだ言語を含む）が使う文字種のうち、「その旅行の OCR が読む文字種」のどれかで、§2-2 の行ごとの訳元が null でない**。legacy の表が効く所（表示 ja×7通貨）では「主な訳元が null でない」（JPY だけ偽。今と同じ）。

- 「OCR が読む文字種」は `getOcrLanguagesForCurrency(L)`（`src/config/ocr-languages.ts`）の言語から引く（§4-3 の `OCR_LANGUAGE_SCRIPTS`）。今は7通貨と HKD（2026-12-24・H-X68）・CNY（H-X70）が専用の言語＋`en-US`、ほかの24通貨は `en-US`（ラテン文字）だけ。**GX-19（W-20）で OCR の言語の表に足せば、要否はコードを変えずに自動で真になる**
- 第1版は OCR を見ていなかったので、漢字・アラビア文字・ヘブライ文字・デーヴァナーガリーの行しか理由の無い組で、何も訳さない「翻訳」の切り替えを出していた（56組：ja×CNY・en×HKD・en×INR・全表示言語×EGP・ILS・SAR など。全部の一覧は §6-1 の数の表）。第2版でこれらは「不要」になる（en×HKD は 2026-12-24・H-X68 で繁体字を読むようになり「要る」へ戻った。表の #13。ja×CNY も H-X70 で簡体字を読むようになり「要る」へ戻った。表の #26）
- ja×7通貨で今出ている物は1つも消えない（legacy の分岐。§6 で全組を確かめた：ja×7通貨の要否の差0）
- **基準通貨（H）は翻訳の要否に関係しない**（換算の要否だけに関係する：§2-4）

**全部の場合の表（代表）**：「主な訳元」の列は §4-3 の `primarySource()` の戻り値そのもの（要否が偽でも値を持つことがある＝翻訳タブの初期値に使う）。「案内」は §4-3 の `offersLocalLanguageChoice()`。形は §4-5（換算は値札を読める通貨〈`ocrPriceReadingEnabled`＝7通貨〉の時だけ「あり」）。この表はそのままテストの表にする（§6-1）。

| # | 表示言語 | H | L | 翻訳（`needsTranslation`） | 主な訳元 | 案内「現地の言語を選ぶ」 | 換算（§2-4） | スマートカメラの形（§4-5） |
|---|---|---|---|---|---|---|---|---|
| 1 | ja | JPY | JPY（国内） | 不要 | null | − | 不要（国内） | 出さない（**今と同じ**） |
| 2 | ja | JPY | USD | 要 | en | − | 円 | both（**今と同じ**） |
| 3 | ja | JPY | EUR | 要 | en（legacy） | − | 円 | both（**今と同じ**） |
| 4 | ja | JPY | CHF（26通貨） | 要（ラテン文字の行を de として。fr・it の看板も de とみなす推定） | de | − | CHF の値札は読まない（GX-19） | translate（今は出ない。26通貨は未公開） |
| 5 | ja | USD | JPY | 不要 | null | − | USD | convert（今は出ない） |
| 6 | ja | USD | USD（国内） | 要 | en | − | 不要 | translate（今は「翻訳・円換算 ON」で翻訳だけ出る→文言を直す） |
| 7 | en | USD | EUR | 要 | fr | − | USD | both |
| 8 | en | GBP | USD | 不要 | null | − | GBP | convert |
| 9 | en | USD | USD（国内） | 不要 | null | − | 不要 | 出さない |
| 10 | en | USD | JPY（訪日） | 要 | ja | − | USD | both |
| 11 | en | USD | CAD | 不要（英語は自分の言語。フランス語の行は落とす） | null | 出す | CAD の値札は読まない | 出さない（案内は翻訳タブに出す） |
| 12 | en | USD | SGD | 不要（英語は自分の言語・漢字の行は OCR が読まない） | zh-Hans | 出す（ms） | SGD の値札は読まない | 出さない（案内は翻訳タブ） |
| 13 | en | USD | HKD | 要（2026-12-24・H-X68 で OCR が漢字を読む。それまでは不要） | zh-Hant | − | HKD の値札は読まない（門は閉じたまま） | translate（それまでは出さない） |
| 14 | ko | KRW | KRW（国内） | 不要 | null | − | 不要 | 出さない |
| 15 | ko | KRW | JPY | 要 | ja | − | KRW | both |
| 16 | de | EUR | EUR（国内） | 不要（ドイツ語は自分の言語。fr・es・it・nl・pt の行は落とす） | null | 出す | 不要（国内） | 出さない（案内は翻訳タブ） |
| 17 | de | EUR | CHF | 不要 | null | 出す | CHF の値札は読まない | 出さない（案内は翻訳タブ） |
| 18 | fr | EUR | EUR（国内） | 不要 | null | 出す | 不要 | 出さない（案内は翻訳タブ） |
| 19 | zh-Hant | TWD | TWD（国内） | 不要 | null | − | 不要 | 出さない |
| 20 | zh-Hans | CNY | TWD | 要（漢字の行は zh-Hant） | zh-Hant | − | CNY | both |
| 21 | th | THB | THB（国内） | 不要 | null | − | 不要 | 出さない |
| 22 | id | IDR | SGD | 要（ラテン文字の行を en） | en | − | SGD の値札は読まない | translate |
| 23 | pt | BRL | EUR | 不要（ポルトガル語は EUR の現地の言語の1つ） | null | 出す | BRL | convert（案内は層の案内の場所） |
| 24 | （旅行なし） ja | JPY | 選んだ通貨（USD） | 要 | en | − | 円（予備の表のレート） | both（**今と同じ**） |
| 25 | （旅行なし） ja | JPY | JPY | 不要 | null | − | 不要 | 出さない（**今と同じ**） |
| 26（第2版） | ja | JPY | CNY | 要（H-X70 で OCR が漢字を読む。それまでは不要） | zh-Hans | − | CNY の値札は読まない（門は閉じたまま） | translate（H-X70 から） |
| 27（第2版） | en | USD | INR | 不要（デーヴァナーガリーは OCR が読まない） | hi | − | INR の値札は読まない | 出さない |
| 28（第2版） | es | EUR | EUR（国内） | 不要 | null | 出す | 不要 | 出さない（案内は翻訳タブ） |
| 29（第2版） | fr | CAD | CAD（国内） | 不要 | null | 出す | 不要 | 出さない（案内は翻訳タブ） |

第1版から変わった行：#4・#11・#17・#22（換算を「値札を読める通貨の時だけ」にしたので形が変わる）・#11（主な訳元：第1版は表に null と書き、関数は fr を返していた＝検品の小4。第2版は自分の言語の規則で関数も null）・#12・#13（OCR が漢字を読まない）・#16・#23（第1版は fr として訳していた）・#16〜#18・#23（案内）・#26〜#29（足した行）。

**誤った訳元で訳す組・訳すべきなのに落とす組（13表示言語×26の L〈legacy を除く〉×OCR が読む文字種の全組。§6-1 で流した）**

| 種類 | U8 で現地の言語を選んでいない時 | U8 で実際の現地の言語を選んだ時 |
|---|---|---|
| 自分の言語の看板を別の言語として訳す（第1版は7組：es×EUR・de×EUR・pt×EUR・it×EUR→fr、fr×CHF・it×CHF→de、fr×CAD→en） | **0** | **0** |
| 訳すべき別の現地の言語の行を落とす | **14組**：en×CAD（fr）・en×MYR（ms）・en×PHP（fil）・en×SGD（ms）・en×ZAR（af）・es×EUR・fr×EUR・de×EUR・pt×EUR・it×EUR（他のユーロ圏の言語）・fr×CAD（en）・fr×CHF・de×CHF・it×CHF（他のスイスの言語）。14組すべてで「現地の言語を選ぶ」の案内が出る | **0** |
| 同じ文字種の現地の言語が2つ以上あり、表の先頭の言語として推定で訳す（表示言語は現地の言語に入らない） | **76組**（表示言語×L）：EUR（en・ko・zh-Hans・zh-Hant・th・id・vi → fr）・CHF（ja・en・ko・zh-Hans・zh-Hant・th・es・pt・id・vi → de）・CAD（fr・en 以外の11 → en）・MYR・PHP・SGD・ZAR（en 以外の12 → en） | **0** |
| 表示 ja×EUR（legacy） | `en` として訳す（今どおり。H-GX09-1） | U8 は legacy に出さない |

**理由**：今の「JPY なら不要」は「現地の言語＝日本語＝訳先」の特別な場合。基準通貨で決めると #6・#8・#10 が誤る（H と言語は無関係）。OCR が読まない文字種を理由にすると、切り替えを押しても何も訳さない層が出る。

**退けた案**：①「L＝H なら不要」（#6・#10 で誤る）②「L の表の先頭＝訳先なら不要」だけ（#20 の台湾の繁体字を、表の先頭でない時に落とす組が出る）③常に翻訳を出す（#9・#14 の国内で意味の無い層を出す）④OCR が読まない文字種でも要否を真にして、層に「この文字は読めません」を出す（何もできない切り替えを出すだけ。GX-19 で読めるようになれば自動で出る方が単純）。

### 2-4. D4 換算の表示：基準通貨で出す（W-05 の仮の止めを外す）

**決めた内容**
1. 換算の表示は旅行の H で出す。額＝`convert(額, rate, 'TO_JPY')`（＝額×レート。関数名は「基準通貨へ」の意味・`world-data-architecture-2026-12.md:361`）を `formatHomeAmount(…, H)` で書く。レートの行は `formatTripRate(rate, L, H, rateLabels)`。H＝JPY の時、両方とも今の関数（`formatJpy`・`formatRate`）をそのまま呼ぶ（`format.ts:78-81・105-110`）ので**円の表示は1文字も変わらない**
2. 「出す／出さない」は純粋関数 `planConversionDisplay`（§4-4）の1か所で決め、3つの入口（スマートカメラ・翻訳タブ・カメラ翻訳）がそれを通る（今の門と同じ「1つの関数・3つの入口」の形）
3. **出さない時（誤った額を出さない）**：
   - 旅行が無く、予備のレートも無い（翻訳タブ：旅行なし→出さない・今と同じ）
   - 国内（L＝H）
   - 価格の通貨が旅行の L と違う（`priceCurrency !== L`）。※画面が渡す `priceCurrency` は常に L なので、これだけでは値札の行に書かれた別の通貨を止められない（検品の重大1）。行の通貨の印は 9 の検査（U1b）で止める
   - 旅行の H の生の値が「ある・が通貨の表に無い」（`''`・`'usd'`・`'XYZ'` など）。**今の門はこれを JPY と読んで円で出していた**（`yen-only-conversion.test.mjs:31-34`）。表示は保存より安全側に倒し、出さない。生の値が無い（`null`・`undefined`＝旅行なし・列の欠け）は今どおり JPY と読む。今の行はすべて `'JPY'` が入っている（`schema.ts:38` の既定値。基準通貨の設定の行〈W-05〉も表にある通貨のコードしか書かない）ので、今の利用者の表示は変わらない
   - （第2版で足した注記：検品の小2）この時、メインの換算カード（`index.tsx:289` の `homeCurrency`）と保存（`deriveEntryAmounts`）は `normalizeHomeCurrency` で JPY と読むので、スマートカメラ・翻訳タブ（出さない）と食い違う。**今の行では起きない**（上のとおり読めない値の行が無い）。理想の形は「全部の画面が同じ読み方をする」こと＝読めない値の旅行を開いた時に基準通貨の直しを求め、どの画面も換算を出さない。保存の流れに触れるので GX-09 では変えず、起きる経路ができた時（データの取り込みなど）に GX-05 の側で直す
   - **旅行なしで H が JPY でない**ことは今の作りでは起きない（旅行なしは H＝JPY）。予備の表（`exchange_rates`）は円を軸のレートなので、H＝JPY の時だけ使ってよい（関数の引数で `rateAxis: 'jpy_table'` を受け、H≠JPY なら出さない）
4. レートが無い（0・負・NaN・無限）時は**額を出さず**、今と同じ「レート未設定」（`converter.rateUnset`・写真翻訳は `photoTranslation.price.noRate`）の文を出す（額ではないので誤った額にならない）。**レートの行も `formatTripRate` を呼ばずに「レート未設定」の文**（`no_rate` は `rate` を持たない。第1版の書き方では生の `manual_rate` を渡すと「1 USD = ¥NaN」・`undefined` で TypeError になった＝検品の中1）。レート＝Infinity は入力では作れない（レートの入力の解析が有限でない値を断る：`src/utils/decimal-input.ts:97`）が、今のスマートカメラは「約¥0」、新は「レート未設定」になる（意図した変更。§7 の報告の項目 R-GX09-4）
5. 額の条件の違いは今のまま残す：スマートカメラは「有限なら出す」（`SmartCameraLayer.tsx:123`）、翻訳タブは「有限かつ0より大きいなら出す」（`translation-price-format.ts:21`）。§4-4 の書式の関数に `requirePositive` を持たせて両方を表す
6. **翻訳タブの換算の対象を L＝JPY にも広げる**：`resolveTripPriceConversion` の「`base_currency === 'JPY'` なら null」（`live-text-core.ts:1518`）の代わりに、`planConversionDisplay` の「L＝H（国内）なら出さない」を使う（`resolveTripPriceConversion` は消す・§4-4）。H＝JPY の旅行では同じ結果（L＝JPY ⇔ 国内）
7. **レートの出所**：表示は保存と同じレートを使う。今は `trips.manual_rate`（スマートカメラは `index.tsx:294` の `rate`＝保存と同じ値、翻訳タブは `manual_rate` を直接）。**v8 で `resolveTripRate`（`src/lib/fx/trip-rate-core.ts`）を画面へつなぐ単位は、メインカメラと翻訳タブの両方を同じ `resolved.rate` に替える**（自動の旅行は `manual_rate` が常に0〈INV-21〉なので、翻訳タブだけ残すと全部「レート未設定」になる）。また `resolved.basis`（L・H）が今の旅行と同じ時だけ使う（INV-12・INV-22 と同じ考え）
8. 保存の流れ（`runSaveEntryFlow`・`deriveEntryAmounts`）・保存の値の計算・保存時レート・保存済みの記録は変えない。表示の関数は保存の関数を呼ばず、保存の関数も表示の関数を呼ばない
9. **（第2版で足した：検品の重大1）値札の行の通貨の印を読み、旅行の L ではありえない印のある行には、換算も価格の候補も出さない**（単位 U1b・関数は §4-7）
   - 印の表は `src/constants/currencies.ts` の33通貨の記号とコードから作る（`US$` を足す）。**共有の記号**（`$`・`¥`・`£`）は、その記号を使う通貨のどれかが L なら一致とみなす（曖昧な印では隠さない）。隠すのは、通貨コード（`USD`・`CHF`）か固有・接頭の記号（`US$`・`S$`・`HK$`・`NT$`・`€`・`₩`・`฿`・`₫`・`₱`・`₹` など）が L と違う時だけ
   - 印の無い行は今どおり L とみなす。**検査は OCR の1行の中だけ**：印と数字が別の行に分かれた値札（`US$` の行の下に `1,200` の行）は、数字の行に印が無いので今どおり L の額として読む（U1b でも残る取り違えの経路。前後の行の印まで見る案は、隣の別の値札の印を拾う誤りが増えるので今は採らない。§8 で実機の頻度を見る）
   - 誤って印とみなさないための決め：1文字の英字の記号（ZAR の `R`）は品番・サイズ（`R2 12.50`）と区別できないので印にしない。文字の単位（`円`・`元`・`원`・`บาท`）・英字の記号（`Kč`・`Ft`・`Rp`・`RM`・`zł`・`kr`・`Rs`）・26通貨のコード（大文字）は**数字に接している時だけ**印にする（「元祖ラーメン 980円」の「元」・「회원」・「6 ft」を印にしない）。7通貨のコード（`USD`・`EUR`・`GBP`・`KRW`・`JPY`・`THB`／`baht`・`TWD`／`NTD`）は今の検査と同じく行のどこにあっても印（大文字小文字を区別しない）
   - 1つの行に L の印と別の通貨の印が両方ある（`₩12,000 ($9)` のような2つの通貨の値札）時も、その行は出さない（今の翻訳タブと同じ「行ごと」の扱い。その行の正しい L の額も出なくなる＝§7 の報告の項目 R-GX09-2）
   - **全部の入口が同じ1つの関数を通る**：メインカメラの価格の候補（`index.tsx:641`）・スマートカメラ（`SmartCameraLayer.tsx:83`）・翻訳タブのカメラ翻訳と写真翻訳（`extractTranslationPrices` の中の今の印の検査を置き換える）
   - **保存の経路にも同じ取り違えがあることを今のコードで確かめた**（§1-5b：KRW の旅行の `¥1,280` が ₩1,280 の候補になり、押せば保存される）ので、メインカメラの候補にも掛ける。候補が全部消えた時は今の「読み取れなかった」の案内（`home.ocrFail.*`）がそのまま出る（新しい文言は無い）
   - 価格の解析（`extractPriceReadings`・`extract-prices.ts:238`）は変えない。印の検査は呼ぶ側で、解析に渡す前の文字列に掛ける
   - 今の ja×円の利用者の表示も変わる（他の通貨の額が消える）ので、U1 と分けた単位にして、単独で戻せる commit にする

**理由**：①W-05 の止めは「円の記号で別の通貨の額を出さない」ための仮の物で、`formatHomeAmount` で正しく出せる ②保存と同じレート・同じ丸めの関数なので、表示した額と保存される額の食い違いが起きない ③今の止めの形（1つの関数・3つの入口・静的なテスト）を引き継ぐと、入口の取りこぼしを機械で止められる。

**退けた案**：①現地通貨の額だけ出す（換算がこのアプリの価値）②円と基準通貨の両方を出す（H を選んだ利用者に円は要らない）③表示だけ為替の最新値で出す（保存の額と食い違う・外部通信が増える）④（9 について）印の通貨で換算し直して出す（その通貨と H のレートを旅行が持たない）⑤（9 について）2つの通貨の行で、別の通貨の印に接する数字だけを消して L の額を残す（行の中の数字と印の結び付けを新しく作る必要がある。保存の候補にだけ使う案として残す：R-GX09-2）⑥（9 について）数字に接していない「元」「円」「원」「บาท」も印にする（今の翻訳タブの形。「元祖ラーメン 980円」の 980 が JPY の旅行の候補から消える）。

**26通貨の値札**：OCR の門（`extract-prices.ts:244-261`）が7通貨だけなので、L が26通貨の旅行では価格の行そのものが出ない（U1b の後は、通貨の印は33通貨を知る）。**換算の表示は GX-19（W-20）で価格が読めるようになった通貨から自動で出る**（GX-09 側の追加の作業は無い）。GX-09 の範囲では「7通貨の L ×33通貨の H」で換算が出る。

### 2-5. D5 文言（通貨・言語を入れた形）

**決めた内容**
1. **H＝JPY かつ「翻訳＋換算」の形の時は今のキーをそのまま使う**（`smartCamera.toggle.a11y/on/off`・`smartCamera.hint`・`liveTranslation.list.prices`）。理由：ja×円の文言を1文字も変えない・`i18n-glossary.test.mjs:85-87` の固定をそのまま保つ・既存の型（`home.domesticChip.jpy` と `home.domesticChip`〈`ja.ts:102・178`〉の「円は専用キー・他は `{currency}`」）と同じ
2. それ以外は新しいキー（§5 の表に全キーと ja の値）。`{currency}` には**通貨コード**（`USD`）を入れる。理由：カメラの切り替えのボタンは短い必要がある・既存の `home.domesticChip`・`translation.tripBadge` も通貨コード。通貨名（`currency.name.*`）は長い（「米ドル」「スイス・フラン」）
3. 「約{amount}」は既存の `smartCamera.approxJpy` を使い回す（値は13言語とも通貨に依らない：ja「約{amount}」・en「About {amount}」・ko「약 {amount}」・de「Ca. {amount}」）。**キーの名前は変えない**（13言語・テストの書き換えが増えるだけで画面は変わらない）。翻訳タブの「約」の直書き（`translation-price-format.ts:21`）はやめ、部品の側で `t('smartCamera.approxJpy', { amount })` を使う（ja は同じ「約¥2,038」）
4. `photoTranslation.price.jpyWrap`（「（{jpy}）」）も名前を変えずに使い回す（値は通貨に依らない。`{jpy}` に基準通貨の額の文字列を入れる）
5. **言語の名前は表示言語での名前**（`getLanguageDisplayName(code, t)`。今の作り）。理由：画面の他の文と同じ言語で読める・自分の言語での名前（自称）は利用者が読めない文字のことがある。§4-1 の表に出る言語で辞書に名前が無い9コード（`cs`・`da`・`he`・`hu`・`ms`・`nb`・`sv`・`fil`・`af`）の `language.name.*` を13言語に足す（U5）
6. 端末が表示言語へ訳せず英語に切り替えた時の1行（`translation.target.fallback`：「{language}への翻訳にこの端末が対応していないため、{fallback}で表示します」）
7. **（第2版で足した：検品の小3）「対応していません」の文を原因ごとに分ける**。今の `liveTranslation.notice.unsupported`（「{language}の翻訳には対応していません」・`{language}`＝訳元の名前）は、訳先が日本語だけだった時の文で、訳先が変わると原因が訳先の側でも訳元の名前を出してしまう。純粋関数 `unsupportedCause(source, target, supported)`（§4-2）で原因を決め、①訳元が端末の一覧に無い→今のキー（訳元の名前）②訳先が一覧に無い→`liveTranslation.notice.unsupportedTarget`（「{language}への翻訳には対応していません」・訳先の名前）③両方あるのに組が `unsupported`→`liveTranslation.notice.unsupportedPair`（「{source}から{target}への翻訳には対応していません」）。一覧が読めていない（null・空）時は今のキー。訳先が ja の時は今のキーだけを使う（ja×7通貨の文言を変えない）
8. 「現地の言語を選ぶ」の案内（§2-2・§2-3）の文言のキーは U8 が持つ（`translation.localLanguage.choose`：「現地の言語を選ぶ」）。U4 は「訳さない」だけを入れ、案内は U8 で足す（U8 の画面が無いと案内の行き先が無いため。どちらも表示 ja 以外でしか出ない）

**退けた案**：①`smartCamera.toggle.*` の値を `{currency}` 入りに書き換える（ja×円の文言が「翻訳・JPY換算」に変わる）②通貨名を入れる（長い・ボタンに収まらない）③キーの名前を `approxHome` 等へ変える（画面は変わらず書き換えだけが増える）。

### 2-6. D6 Pro+ の AI 翻訳の「自分の言語」

**決めた内容**
1. AI 翻訳の「自分の言語」＝表示言語。「相手の言語」は一覧から選ぶ
2. **中継を変えずにできる範囲**：中継が今受けるのは「片方が `ja`・もう片方が10言語」（中継 `src/api/gateway.mjs:106-113`・`src/api/languages.mjs:10`）。表示言語が ja 以外で中継の10言語に入る利用者は、**相手＝日本語**だけを選べる（訪日の旅行者の会話）。これは今の型 `{ direction, partnerLang }` のまま表せる：自分＝en・相手＝ja で「自分→相手」は `to_ja`＋`partnerLang:'en'`、「相手→自分」は `from_ja`＋`partnerLang:'en'`
3. **アプリが送る形は変えない**：テキストは本文 `{ text, source, target }`（`ai-gateway-client.ts:107-111`）、音声は `?direction=&lang=`（`ai-gateway-client.ts:132`）、冪等キーの元は `` `${direction}|${partner}|${text}` ``（`ai-translate.tsx:139`）。表示言語が ja の時は送る値も画面も今と同じ
4. 表示言語が pt・id（中継の一覧に無い）の時は、AI 翻訳の画面で「この表示の言語には AI 翻訳がまだ対応していません。通常の翻訳（端末内・無料）をお使いください」を出し、送信のボタンと**音声の開始も**止める（送ってから `unsupported_language` で断られるより先に止める）。**音声はアプリで必ず止める**：中継の音声は `lang` の形と `lang !== 'ja'` しか見ない（`gateway.mjs:320-325`）ので、`pt`・`id` を渡すと受けてしまう（第2版で足した：検品の小5。null の時の既定の値は §4-6）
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

### 2-8. D8 行く国・地域からの現地の言語の候補（2026-12-27・H-X22 の決定）

**決め**：現地の言語は次の順で決める。①利用者が旅行ごとに選んだ言語（U8）②行く国・地域（`trip_regions_v1`）から 1 つに決まる候補 ③今の通貨からの推定（§2-2 の規則）。①は書き換えない。②は保存しない（毎回計算）。②は U8 の選択と同じ `chosen` として計画に渡すので、スマートカメラ・メモ・翻訳タブは同じ答えになる。翻訳タブで手で選んだ訳元は今のまま優先する。

**表**（`src/lib/trip-region-language-core.ts` の `REGION_LOCAL_LANGUAGE`。出典：EU 公式サイトの加盟国の紹介の "Official EU language(s)"。2026-12-27 確認）

| 国 | AT | DE | ES | FR | IT | NL | PT |
|---|---|---|---|---|---|---|---|
| 言語 | de | de | es | fr | it | nl | pt |

**候補を出さない時**（③のまま）：国が無い／表に無い国が 1 つでも混ざる（スイス・ベルギー・カナダ・シンガポール・ルクセンブルクほか公用語が 2 つ以上の国は入れない）／言語が 2 つ以上に割れる／通貨の表（`CURRENCY_LOCAL_LANGUAGES[L]`）に無い言語。

**理由**：公の資料で公用語が 1 つと確かめられる国だけを入れ、迷う国は入れない（外れても今の動きのまま）。通貨の表に無い言語は、OCR が読む文字種・端末の翻訳の対応と食い違うので出さない。

**門**：多言語の門（`LOCAL_LANGUAGE_ACTIVE`）と「行く国・地域」の門（`TRIP_REGIONS_ACTIVE`）の両方が開き、現地の言語の選択を使う旅行の時だけ国を読む。表示 ja × 今の 7 通貨（legacy）は読まず、変わらない（ja × ユーロは国を選んでも訳元 en のまま）。利用者の選択が無い時は国を読み終わるまで何も出さない・送らない。一度読めた後の読み直しの失敗では候補を変えない。最初の読みが失敗・時間切れ（10 秒）の時は③で進め、後で読めたら候補を採る（U8 の読みと同じ形）。

**画面**：現地の言語の行は「現地の言語：○○（国・地域から）」（`translation.localLanguage.fromRegion`）。利用者が行で選ぶと①になり、印が消える。

---

## 3. 不変条件（INV-GX09-xx）

| ID | 不変条件 | 機械での確かめ方（テストの形） |
|---|---|---|
| INV-GX09-01 | **表示 ja × L が7通貨 × H＝JPY（＋旅行なし）では、誤った通貨の額が出なくなることを除いて、画面の文字・訳元・訳先・訳を作る呼び出し・換算の表示・価格の候補・保存を1文字も変えない**（フラグが off の間も on の後も）。「除く」の中身は U1b の①②と U1 の③の3つだけ：①他の通貨の印がある行の額（スマートカメラの換算・メインカメラの価格の候補・翻訳タブ）が出なくなる〈2つの通貨の行の正しい L の額も含む〉②数字に接していない「元」「円」「원」「บาท」の語（「地元 $90」「元祖 김밥 3,000원」）のために今の翻訳タブで消えていた L の額が出る ③レート＝Infinity（入力では作れない）の時のスマートカメラの「約¥0」が「レート未設定」になる | ①§6-2 の「前後比較」：7通貨×H＝JPY×旅行なしの全組（通貨の印の無い値札の文字列）で、新しい関数の出力が**今の関数の写し**（テストの中に凍結した旧い式）と `deepEqual` ②①〜③の差は §6-2・§6-7 の「意図した差の表」に1件ずつ書き、表に無い差が出たら落とす ③`resolveTranslationPlan` が ja×7通貨で `kind:'legacy'` を返し、主な訳元が旧い表の値と同じ ④スマートカメラ・翻訳タブの文言のキーが今のキー（ソースの静的な検査） |
| INV-GX09-02 | **保存済みの記録・保存の4つの値の計算・保存時レート・保存の流れのコード（`runSaveEntryFlow`・`deriveEntryAmounts`・`use-history*`）を変えない**。変わるのは、保存の前に**出す価格の候補**だけ（U1b：他の通貨の印の行の候補を出さない）。表示の関数から保存の関数・DB を呼ばない | 静的：新しい core（`src/lib/translation-plan-core.ts`・`src/utils/conversion-display-core.ts`）が `@/db`・`hooks/use-history*`・`lib/fx/fx-service`・`expo-*`・`react-native` を import しない。`git diff --stat` で `src/hooks/use-history*`・`src/utils/save-values-core.ts`・`src/db/` が空。既存の保存のテスト（`save-values-core.test.mjs` ほか）がそのまま通る |
| INV-GX09-03 | DB（`travelrate.db`）の表・列・版・移行を変えない | 静的：`src/db/` の差分が0（単位の合格の線で `git diff --stat src/db` が空） |
| INV-GX09-04 | 翻訳の内容を新しく保存しない（メモへの挿入は利用者が候補を押した時だけの今の動き）。外へ送る内容と相手を増やさない（端末内の翻訳は送らない・AI 翻訳は同じ中継へ同じ形） | 静的：①`translation-service.ts`・`scene-translation-service.ts`・`text-translation-service.ts` に `fetch`・`@/lib/ai` の import が無い ②AI の送る形のテスト（本文の欄が `text`・`source`・`target` の3つだけ・音声の引数が `direction`・`lang` だけ）③冪等キーの元の行が今と同じ（`gx07g-screens.test.mjs:455`） |
| INV-GX09-05 | 利用枠・プランの判定を変えない（端末内の翻訳は全プラン・AI 翻訳は Pro+ だけ） | 静的：`src/config/limits.ts`・`feature-flags.ts`・`src/lib/proplus/proplus-access-core.ts`・`plan-tier-core.ts` の差分が0。`ai-translate.tsx` の `canEditProPlusData(access)` が残る |
| INV-GX09-06 | **誤った通貨の額を出さない**：換算の額・価格の候補は「旅行の L の価格 × その旅行の (L・H) のレート」を H の書式で出した物だけ。国内・L と価格の通貨が違う・**額と同じ OCR の行に L ではありえない通貨の印がある（U1b）**・H の生の値が表に無い・レートが不正・予備の円のレートを H≠JPY に使う、のどれでも額を出さない（U1 だけでは印の条件が欠ける。**U1b が入るまでこの不変条件は成り立たない**）。**範囲の限り**：印と数字が OCR で別の行に分かれた時（`US$` の行と `1,200` の行）は、数字の行に印が無いので L の額とみなす（U1b でも残る取り違えの経路。§8 の未確認の点と実機確認 13） | `planConversionDisplay` の全組テスト（§6-3）＋「出す時の文字列は必ず `formatHomeAmount(額×レート, H)` と同じ」の性質テスト（33通貨の H × 33通貨の L × レートの格子）＋ INV-GX09-06b |
| INV-GX09-06b（第2版） | 値札の通貨の印の検査：①自分の通貨の記号・コードの行は隠さない ②他の通貨の固有・接頭の記号とコードの行は隠す【実装の検品で改訂：強い印〈記号・記号を含む形・数字に接した 円・원・บาท〉は必ず隠す。弱い印〈コード・Ft・RM・Rs・kr・Rp・zł・Kč・単独の 元・baht〉は、同じ行に L の印が数字に接してあれば隠さない。§4-7・R-GX09-6】 ③共有の記号（`$`・`¥`・`£`）は使う通貨のどれかが L なら隠さない ④印でない語（「元祖」「회원」「R2」「6 ft」）を印にしない ⑤メインカメラの候補・スマートカメラ・翻訳タブが同じ関数を通る | §6-7：33通貨×33通貨×4つの書き方（4,356件）で①②、実際の品書きの見本で④（候補の差0）、静的な検査で⑤ |
| INV-GX09-07 | 訳元と訳先が同じ言語の要求を出さない（**端末の識別子の形でも**：`zh-TW` を訳先にした時に `zh-Hant` を訳元にしない） | `resolveLineSource`・`primarySource` の全組（13×33×文字種）で、null でない戻り値が正規化した訳先と違う。§4-2 の `fromDeviceIdentifier` で正規化した訳先（端末の一覧の見本5つ）でも同じ（§6-5） |
| INV-GX09-07b（第2版） | 表示言語が現地の言語の1つで、利用者が現地の言語を選んでおらず、行く国・地域からの候補（§2-8）も無い時、表示言語と同じ文字種の行を訳さない（自分の言語の看板を別の言語として訳さない）。候補がある時は、選んだ時と同じに扱う（例：独語の利用者がフランスへ行くと fr から訳す。外れた時は行で選び直す）。U8 で選んだ時は、選んだ言語の文字種の行を選んだ言語として訳す | 全組（13×26×OCR が読む文字種）で「自分の言語の看板を別の言語として訳す」が0（U8 なし・あり）、「U8 で選んだのに落とす」が0（§6-1） |
| INV-GX09-08 | 「翻訳が要る」と行ごとの訳元が食い違わない（要る ⇔ 現地の言語の文字種のうち OCR が読む物のどれかで行ごとの訳元が null でない） | 性質テスト（13×33） |
| INV-GX09-08b（第2版） | スマートカメラは何もできない切り替えを出さない：`translate` を含む形は OCR が読む文字種に訳元がある時だけ、`convert` を含む形は値札を読める通貨（`ocrPriceReadingEnabled(L)`）の時だけ | 性質テスト（13×33×H）で、`smartCameraMode` が `translate`／`both` なら OCR が読む文字種の訳元がある、`convert`／`both` なら `ocrPriceReadingEnabled(L)` |
| INV-GX09-09 | 換算の入口は1つの関数を通る（スマートカメラ・翻訳タブ・カメラ翻訳） | 静的：今の `yen-only-conversion.test.mjs` の3つの入口の検査を、新しい関数の名前で書き直す（§6-4） |
| INV-GX09-10 | 新しい文言は辞書のキーで書く。日本語の直書きの件数を増やさない | 既存の `ja-literals.test.mjs`・`i18n-dict.test.mjs` |

---

## 4. 純粋関数の設計（`*-core.ts`。react-native・expo・ネイティブの module を import しない）

置き場：
- `src/lib/translation-plan-core.ts`（新規）：言語の表と、訳先・訳元・要否・スマートカメラの形の関数。import してよいのは `@/constants/currencies`（型と `CURRENCY_CODES`）・`@/lib/live-text-core`（`detectDominantScript`・`isSameLanguage`・`resolveSourceLanguageForText`。どれも純粋関数）・`@/i18n/i18n-core`（`AppLanguage` の型）・`@/config/ocr-languages`（`getOcrLanguagesForCurrency`。第2版で足した）だけ
- 値札の通貨の印（§4-7・U1b）は `src/lib/live-text-core.ts` の中（import を足さない。§1-7）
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

**（第2版で改めた：検品の重大2）端末の識別子とアプリの言語コードを分ける**

```ts
/** アプリの中の言語コード（正規化済み）：表示言語の13＋現地の言語（§4-1）。比べるのはこれどうしだけ */
export type TranslationLanguage = string & { readonly __kind: 'app' };
/** 端末の一覧（getSupportedLanguages）の識別子。翻訳の呼び出しに渡す時だけ使う */
export type DeviceLanguageId = string & { readonly __kind: 'device' };

/** 端末の識別子 → アプリの言語コード。zh は下の表だけ（前方一致しない）。表に無い zh-* は null */
export function fromDeviceIdentifier(id: string): TranslationLanguage | null;
/** アプリの言語コード → 端末の一覧の中の識別子（一覧の順で最初に写る物）。一覧が null・空ならコードそのもの。一覧に無ければ null */
export function toDeviceIdentifier(code: TranslationLanguage, supported: readonly string[] | null): DeviceLanguageId | null;
/** 翻訳の呼び出しに渡す識別子：toDeviceIdentifier が null の時もコードそのものを渡す（黙って落とさない。可否の確認が unsupported を返し、案内が出る） */
export function nativeLanguageId(code: TranslationLanguage, supported: readonly string[] | null): string;

export type TranslationTarget = { language: TranslationLanguage; deviceId: string; fallbackFrom: TranslationLanguage | null } | null;
export function resolveTranslationTarget(display: AppLanguage, supported: readonly string[] | null): TranslationTarget;

export type UnsupportedCause = 'source' | 'target' | 'pair' | 'unknown';
export function unsupportedCause(source: TranslationLanguage, target: TranslationLanguage, supported: readonly string[] | null): UnsupportedCause;
```

**写しの表（`fromDeviceIdentifier`）**

| 端末の識別子 | アプリの言語コード | 根拠 |
|---|---|---|
| `zh-Hant`・`zh-TW`・`zh-HK`・`zh-MO`・`zh-Hant-TW`・`zh-Hant-HK` | `zh-Hant` | `zh-TW` は実機で記録済み（`translation-language-names.ts:13-15`） |
| `zh-Hans`・`zh-CN`・`zh-SG`・`zh-Hans-CN`・`zh` | `zh-Hans` | **地域の無い `zh` を簡体とみなすのは推定**（§8 の実機確認 9） |
| 上の表に無い `zh-*` | null（使わない） | 前方一致で簡体・繁体をまたがないため |
| `pt`・`pt-BR`・`pt-PT` | `pt` | − |
| それ以外 | 言語の部分を小文字にした物（`en-GB`→`en`・`es-MX`→`es`・`fr-CA`→`fr`・`ja`→`ja`） | − |

`resolveTranslationTarget` の規則（上から順）：①display が `ja` → **常に** `{ language:'ja', deviceId:'ja', fallbackFrom:null }`（supported を見ない。今の `ja` の固定と同じ＝iOS 18 未満・取得の失敗でも ja の利用者の動きを変えない）②supported が null か空の配列（まだ読めていない・iOS 18 未満・取得の失敗・iOS 以外）→ `{ language: display, deviceId: display }`（訳は今と同じく翻訳の段階で `unsupported_os` 等になる）③supported の中で `fromDeviceIdentifier(id) === display` の最初の id → `{ language: display, deviceId: id }` ④同じく `'en'` に写る最初の id → `{ language:'en', deviceId: id, fallbackFrom: display }` ⑤それ以外 → null（翻訳しない）。第1版の「④言語の部分が同じ地域付きのコード」は、`zh-Hans` の利用者に `zh-TW` を返していたのでやめた。

**翻訳の呼び出しに渡す識別子**：訳先は `deviceId`、訳元は `nativeLanguageId(source, supported)`。訳元・訳先・要否・「同じ言語か」の比較（`scriptSource`・`resolveInitialLanguages` の降り方・INV-GX09-07）は**すべて `TranslationLanguage` どうしの完全一致**で行い、`isSameLanguage`（`live-text-core.ts:155-159`）は legacy の分岐（今の関数）の中でだけ使う。

| display | supported（端末の識別子） | 戻り値（language／deviceId／fallbackFrom） |
|---|---|---|
| ja | 任意（null・`[]`・`['de']` を含む） | ja／ja／null |
| ja 以外 | null・`[]` | display／display／null |
| ko | `['en','ko',…]` | ko／ko／null |
| zh-Hant | `['zh','zh-TW','en']` | zh-Hant／**zh-TW**／null（第1版の規則では `zh` を返し、簡体へ訳していた） |
| zh-Hans | `['zh-TW','zh','en']` | zh-Hans／**zh**／null（第1版は `zh-TW`） |
| zh-Hans | `['zh-HK','zh-CN','en']` | zh-Hans／zh-CN／null |
| zh-Hant | `['zh-SG','zh-MO','pt-PT']` | zh-Hant／zh-MO／null |
| pt | `['en','pt-BR']` | pt／pt-BR／null |
| es | `['zh-Hans','en-US','es-MX']` | es／es-MX／null |
| th | `['zh-TW','zh','en','ja','ko','pt','es']`（th が無い） | en／en／th |
| id | `['ja','ko']`（`en` も無い） | null（翻訳しない） |
| en | `['zh-SG','zh-MO','pt-PT','de']` | null |

`unsupportedCause`：supported が null・空 → `'unknown'`（今のキー）。`toDeviceIdentifier(source)` が null → `'source'`、`toDeviceIdentifier(target)` が null → `'target'`、どちらもある → `'pair'`（可否の確認が `unsupported` を返した時だけ呼ぶ）。訳先が `ja` の時、画面は原因に関係なく今のキーを出す（§2-5 の 7）。

U3 の hook は `getTranslationEnvironment()`（`text-translation-service.ts:65-70`：iOS 18 未満は `{ osSupported:false, supportedLanguages:[] }`）の結果を、`osSupported` が偽・例外の時は **null** として渡す（空の配列を「対応言語が無い」と読まない）。

**端末の一覧の読み直し（U4 の検品の中-1）**：読みはカメラのタブを開いた時（起動時）に始まる。入れ物は最初の読みの結果を覚える（失敗・一覧が空もそのまま）。そのため起動の直後に失敗すると、翻訳タブがその起動の間ずっと「一覧が空」になる。→ **翻訳タブを開いた時**（フォーカス）に1回、`shouldReloadSupportedLanguages`（core）が真の時だけ入れ物の `reloadIfNeeded` で読み直す。真になるのは「読み取りの失敗」「OS は対応なのに一覧が空」だけ（一覧がある・OS 非対応・読み込み中は読み直さない。読みの最中は重ねず結果を待つ）。読み直しの間も `ready` は変えない（表示 ja の翻訳を止めない）。**訳先が途中で変わる経路**：表示 ja の訳先は常に ja で一覧に左右されないので変わらない（`supported` が null→一覧になるのは general の訳元の識別子の写しだけ）。ja 以外は読み直しで英語への切り替え・null が起きうるので、**開発の版（`DEV_MULTILINGUAL_PREVIEW`）だけ**読み直す。正式の版で ja 以外を出す時（`SHOW_MULTILINGUAL_UI` を true にする時）に、この線をどうするか（読み直しを許す・起動時に待つ 等）は **Human が決める事**（HX の判断に含める）。言語を選ぶ画面（`translation-language-select`）は今も自分で読む（同じ入れ物に寄せていない）ので、起動時の読みが失敗して翻訳タブが読み直しで成功する前後は、一覧が食い違いうる（逆も）。

### 4-3. 訳元と要否 `resolveTranslationPlan`・`resolveLineSource`・`primarySource`

（第2版で改めた所：`general` に `local`・`chosen`・`readableScripts` を足した・`scriptSource` の規則〈自分の言語の文字種は訳さない〉・要否に OCR が読む文字種・`primarySource` の定義・`offersLocalLanguageChoice`・`memoSourceGroups` を足した）

```ts
export type TranslationPlan =
  | { kind: 'legacy'; local: CurrencyCode; primary: string | null; target: 'ja' }   // 表示 ja × 7通貨（§2-2 の 3）
  | {
      kind: 'general';
      local: CurrencyCode;
      languages: readonly TranslationLanguage[];   // CURRENCY_LOCAL_LANGUAGES[local]
      target: TranslationLanguage;                 // 正規化したコード（§4-2）
      chosen: TranslationLanguage | null;          // U8 で選んだ現地の言語（U8 の前・未選択は null）
      readableScripts: ReadonlySet<LineScript>;    // その旅行の OCR が読む文字種（OCR_LANGUAGE_SCRIPTS から）
    };

/** local は旅行の L（旅行なしは画面で選んだ通貨。index.tsx:290 の currencyForDisplay と同じ）。chosen は legacy では無視する */
export function resolveTranslationPlan(local: CurrencyCode, target: TranslationLanguage, chosen?: TranslationLanguage | null): TranslationPlan;

/** OCR の言語 → 読む文字種。表に無い言語は scriptOfLocalLanguage(言語の部分) */
export const OCR_LANGUAGE_SCRIPTS: Readonly<Record<string, readonly LineScript[]>> = {
  'ja-JP': ['kana', 'han', 'latin'], 'ko-KR': ['hangul'], 'zh-Hant': ['han'], 'zh-Hans': ['han'], 'th-TH': ['thai'], 'en-US': ['latin'],
};
/** getOcrLanguagesForCurrency(local) の言語の文字種の和 */
export function ocrReadableScripts(local: CurrencyCode): ReadonlySet<LineScript>;

/** general の文字種ごとの訳元（§2-2 の 2 の規則そのもの）。resolveLineSource・needsTranslation・primarySource がこれを使う */
export function scriptSource(script: LineScript, languages: readonly TranslationLanguage[], target: TranslationLanguage, chosen: TranslationLanguage | null): TranslationLanguage | null;

/** 1行の訳元。null＝訳さない。legacy は今の resolveSourceLanguageForText(text, primary, 'ja') をそのまま返す（primary が null なら null）。general は scriptSource(detectLineScript(text), …) */
export function resolveLineSource(text: string, plan: TranslationPlan): string | null;

/** 現地の言語（＋chosen）の文字種を、languages の並びの順に重複なしで */
export function scriptsOf(plan: Extract<TranslationPlan, { kind: 'general' }>): readonly LineScript[];

/** 翻訳が要るか。legacy：primary != null。general：scriptsOf のうち readableScripts にある文字種のどれかで scriptSource != null（INV-GX09-08） */
export function needsTranslation(plan: TranslationPlan): boolean;

/** 主な訳元（翻訳タブの初期値）。legacy は primary。general は scriptsOf の順で、まず readableScripts にある文字種の scriptSource の最初の非 null、
 *  無ければ OCR が読まない文字種も含めて最初の非 null、それも無ければ null（翻訳タブは打ち込み・貼り付けもあるので OCR に縛らない） */
export function primarySource(plan: TranslationPlan): string | null;

/** 「現地の言語を選ぶ」の案内を出すか：general・chosen が null・target が languages にある・target と同じ文字種の別の現地の言語がある・OCR がその文字種を読む */
export function offersLocalLanguageChoice(plan: TranslationPlan): boolean;

/** メモ候補の翻訳の組（§2-2 の 5）。legacy：primary が null なら []、それ以外は全行を primary の1組。
 *  general：needsTranslation が偽なら []。真なら行ごとの resolveLineSource で組に分け（最初に出た訳元の順）、null の行はどの組にも入れない */
export function memoSourceGroups(lines: readonly string[], plan: TranslationPlan): readonly { source: string; lineIndexes: readonly number[] }[];
```

`scriptSource(script, languages, target, chosen)` の規則（上から順。§2-2 の 2）：①`none` → null ②chosen があり、chosen の文字種が script（漢字の行は chosen＝`ja` も） → chosen が target なら null、違えば chosen ③`same`＝languages のうち文字種が script の言語（漢字の行は `ja` も）④`same` に target がある → null ⑤`same` がある → `same[0]` ⑥文字種の既定（hangul→`ko`・thai→`th`・kana→`ja`・latin→`en`・それ以外→null）が target でなければそれ、target なら null。

文字種：general の側だけ、今の `detectDominantScript` の結果（`hangul`・`thai`・`kana`・`han`・`latin`・`cyrillic`・`none`）に `arabic`（U+0600–06FF）・`hebrew`（U+0590–05FF）・`devanagari`（U+0900–097F）・`greek`（U+0370–03FF）を足した `detectLineScript(text): LineScript` を新しい core に置く（**`live-text-core.ts` の `detectDominantScript` は変えない**：legacy の結果を変えないため）。言語の文字種 `scriptOfLocalLanguage(code)`：`ko`→hangul・`th`→thai・`ja`→kana（漢字の行では `ja` も漢字を使う言語として数える）・`zh-*`→han・`ru`/`uk`/`bg`→cyrillic・`ar`→arabic・`he`→hebrew・`hi`→devanagari・`el`→greek・それ以外→latin。文字種の既定（現地の言語に無い文字種の行）：hangul→`ko`・thai→`th`・kana→`ja`・latin→`en`・han→null・それ以外→null（今の関数の既定と同じ）。

**`scriptSource` の入出力（代表。全組は §6 のテストで回す）**

| languages | target | script | chosen | 戻り値 | 規則 |
|---|---|---|---|---|---|
| `['fr','es','it','de','nl','pt']`（EUR） | en | latin | − | `fr` | ⑤ same の先頭（推定） |
| EUR | de | latin | − | null | ④ 自分の言語（第1版は `fr`） |
| EUR | fr | latin | − | null | ④ |
| EUR | de | latin | `it` | `it` | ② 選んだ言語 |
| EUR | de | latin | `de` | null | ② 選んだ言語＝訳先 |
| EUR | en | hangul | − | `ko` | ⑥ 既定 |
| EUR | ko | hangul | − | null | ⑥ 既定が訳先と同じ |
| `['en','fr']`（CAD） | en | latin | − | null | ④ |
| CAD | en | latin | `fr` | `fr` | ② |
| CAD | fr | latin | − | null | ④（第1版は `en`） |
| CAD | ja | latin | − | `en` | ⑤ |
| `['en','zh-Hans','ms']`（SGD） | en | han | − | `zh-Hans` | ⑤（OCR が漢字を読まないので要否には効かない） |
| SGD | en | latin | − | null | ④ |
| SGD | en | latin | `ms` | `ms` | ② |
| SGD | en | han | `ms` | `zh-Hans` | ② は文字種が違うので素通り → ⑤ |
| SGD | zh-Hans | han | − | null | ④ |
| `['ja']`（JPY） | en | kana | − | `ja` | ⑤ |
| JPY | en | han | − | `ja` | ⑤（漢字の行は ja を数える） |
| JPY | en | latin | − | null | ⑥ 既定 en＝訳先 |
| JPY | ko | latin | − | `en` | ⑥ |
| `['zh-Hant','en']`（HKD） | en | han | − | `zh-Hant` | ⑤ |
| HKD | en | latin | − | null | ④ |
| `['de','fr','it']`（CHF） | de | latin | − | null | ④ |
| CHF | ja | latin | − | `de` | ⑤（推定） |
| CHF | fr | latin | `de` | `de` | ② |
| `['ar','en']`（AED） | en | arabic | − | `ar` | ⑤ |
| AED | en | latin | − | null | ④ |
| `['en','hi']`（INR） | en | devanagari | − | `hi` | ⑤ |
| 任意 | 任意 | none | 任意 | null | ① |

**`resolveTranslationPlan`・`needsTranslation`・`primarySource`・`offersLocalLanguageChoice` の入出力（代表。§6-1 でこのままテストの表にする）**

| local | target | plan | needs | primary | 案内 |
|---|---|---|---|---|---|
| JPY | ja | legacy(null) | false | null | false |
| USD | ja | legacy(en) | true | en | false |
| EUR | ja | legacy(en) | true | en | false |
| TWD | ja | legacy(zh-Hant) | true | zh-Hant | false |
| CHF | ja | general(de,fr,it) | true | de | false |
| CNY | ja | general(zh-Hans) | true（H-X70 から。それまでは **false**） | zh-Hans | false |
| JPY | en | general(ja) | true | ja | false |
| USD | en | general(en) | false | null | false |
| GBP | en | general(en) | false | null | false |
| EUR | en | general(EUR) | true | fr | false |
| CAD | en | general(en,fr) | false | **null** | **true** |
| SGD | en | general(en,zh-Hans,ms) | **false** | zh-Hans | **true** |
| HKD | en | general(zh-Hant,en) | true（H-X68 から。それまでは **false**） | zh-Hant | false |
| INR | en | general(en,hi) | **false** | hi | false |
| MYR | en | general(en,ms,zh-Hans) | **false** | zh-Hans | **true** |
| KRW | ko | general(ko) | false | null | false |
| EUR | de | general(EUR) | **false** | **null** | **true** |
| EUR | fr | general(EUR) | false | **null** | **true** |
| CHF | de | general(de,fr,it) | false | **null** | **true** |
| TWD | zh-Hans | general(zh-Hant) | true | zh-Hant | false |
| TWD | zh-Hant | general(zh-Hant) | false | null | false |

（太字は第1版から変わった値。第1版は primary を「languages のうち訳先と違う最初の言語」と定義していたので、要否が偽の CAD・EUR(fr)・CHF(de) でも fr・es・fr を返していた）

注：`primarySource` は「要否」と独立に返す（翻訳タブの初期値には、要否が false でも訳先と違う言語を出したい。例：英語の利用者の中国〈人民元は今 en-US だけ＝漢字を読まない〉で、打ち込んだ中国語を訳す。香港ドルは H-X68 で要否も true になった）。スマートカメラ・メモの翻訳は `needsTranslation` が false なら翻訳しない。

**メモの組の例（`memoSourceGroups`）**：表示 en・L＝JPY、行 `['チーズ','CHEESE','牛肉','떡볶이']` → `[{ source:'ja', lineIndexes:[0,2] }, { source:'ko', lineIndexes:[3] }]`（`CHEESE` は英語＝訳先なので送らない）。表示 ko・L＝JPY → `[{ ja:[0,2] }, { en:[1] }]`（`떡볶이` は韓国語＝訳先なので送らない）。表示 en・L＝SGD → `[]`（要否が偽。第1版は英語の行も zh-Hans として送っていた）。legacy（表示 ja・L＝USD）→ 全行を `en` の1組（今と同じ）。

翻訳タブの初期値：`resolveInitialLanguages(hint, supported, preferredTarget?)`（`text-translation-core.ts:48`）に第3引数を足す。`hint = primarySource(plan)`。**`preferredTarget` を省いた時・`'ja'` の時は今の式を1文字も変えない**（訳先：`ja`→`list[0]`。`text-translation-core.test.mjs` の今の行がそのまま通る）。それ以外（第2版で書き足した）：
- 訳先：`toDeviceIdentifier(preferredTarget, list)` → 無ければ `toDeviceIdentifier('en', list)` → `list[0]` → `preferredTarget`
- 訳元：`hint` を `toDeviceIdentifier(hint, list)` で写した物（正規化して訳先と違う時）→ `'en'` を写した物（訳先が en でない時）→ `list` のうち**正規化して**訳先と違う最初の物 → `'en'`
- 比べるのは `fromDeviceIdentifier` で正規化したコード（`en` と `en-GB` を別の言語とみなさない）
- 旅行なしは今どおり `hint=null`
- 全組（13表示言語×33通貨×端末の一覧の見本5つ＝1,749組）で、言語が2つ以上ある一覧では訳元と訳先が同じ言語になる組は0（§6-5）。一覧に言語が1つしか無い時（`['ja']`・`['en','en-GB']`）は組を作れず、今の式と同じく同じ言語の2つになる（画面は今どおり選び直しの一覧を出す）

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
/** レートの行（第2版で改めた：検品の中1）。hidden → null。no_rate → labels.rateUnset（formatTripRate を呼ばない。no_rate は rate を持たない）。
 *  show → formatTripRate(plan.rate, plan.local, plan.home, labels) */
export function formatConversionRateLine(plan: ConversionDisplayPlan, labels: RateLabels): string | null;
```

**額が出せない時の表示（第2版で書き足した：検品の中2）**：plan が `show` でも `formatConversionAmount` が null（額×レートが有限でない・翻訳タブで0以下）の時は、今と同じく「レート未設定」の文を出す（スマートカメラとカメラ翻訳は `converter.rateUnset`、写真翻訳は `photoTranslation.price.noRate`）。今の式もこの時に同じ文を出している（`SmartCameraLayer.tsx:121-123`・`translation-price-format.ts:21` が null を返し `PhotoTranslationPanel.tsx:68` が `noRate` を出す）ので、ja×円の文字は変わらない（§6-2 で確かめる）。

**「約」の組み立て（第2版で書き足した：検品の中2）**：
- スマートカメラ・カメラ翻訳：`t('smartCamera.approxJpy', { amount: home })`（`home`＝`formatConversionAmount(...)` の戻り値）
- 写真翻訳：`t('photoTranslation.price.jpyWrap', { jpy: t('smartCamera.approxJpy', { amount: home }) })`。ja は「（」＋「約¥2,038」＋「）」＝今の「（約¥2,038）」と同じ文字列。en は今の「(約¥2,038)」が「(About ¥2,038)」になる（直書きの「約」をやめた意図した変更。表示 ja 以外だけ）

**レート＝Infinity**：`no_rate`（「レート未設定」）。今のスマートカメラは `convert(額, Infinity)` が0を返して「約¥0」を出していた。入力では作れない値（`decimal-input.ts:97`）なので、前後比較の格子からは外し、別の試験で「Infinity は no_rate」を固定する（§6-2）。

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
| スマートカメラ：H＝JPY → `rate` を渡す・`rate>0` で「約¥」・それ以外「レート未設定」 | show → 「約」＋額（requirePositive:false）・no_rate → 「レート未設定」 | 同じ（`rate>0` かつ有限＝show・それ以外＝no_rate。**違いは rate＝Infinity だけ**：今「約¥0」・新「レート未設定」。入力では作れない） |
| 翻訳タブ：L＝JPY → null・それ以外 `{currency, rate|0}`・額>0 で「約¥」 | L＝H（JPY）→ hidden・それ以外 show／no_rate・requirePositive:true | 同じ |
| カメラ翻訳のレートの行：`formatRate(rate, L)`（rate は不正なら0に正規化済み→「レート未設定」） | show → `formatTripRate(rate, L, 'JPY')`＝`formatRate(rate, L)`・no_rate → 「レート未設定」 | 同じ（第2版で全組を流し直して差0。第1版の書き方では NaN・Infinity・undefined で13種類の差があった） |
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
// supported を見ない（INV-GX09-01）。conversion は price の通貨＝L で planConversionDisplay した kind（show・no_rate は「換算あり」、hidden は「なし」）。
// （第2版）conversion は ocrPriceReadingEnabled(L) が偽なら null を渡す（値札を読めない通貨で、何も出さない「換算 ON」を出さない。INV-GX09-08b）。
// 7通貨はすべて読めるので、表示 ja×7通貨の形は変わらない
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

「現地の言語を選ぶ」の案内（U8）：`offersLocalLanguageChoice(plan)` が真の時、翻訳タブでは旅行の表示（`translation.tripBadge`）の隣に常に1つ、スマートカメラでは層が出ている（mode が `off` でない）時だけ層の案内（`smartCamera.hint*`）の下に1行出す（層を出すためだけに案内を出さない）。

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
| 13言語のどれか（pt・id も） | any_pair | 13言語から自分を除いた12（U9 で実装済み・定数は `'ja_pairs'` のまま。中継 `languages.mjs` の `TEXT_LANGUAGES` と同じ並びで、試験が中継のファイルを読んで突き合わせる） |

| self | partner | way | `toAiWire` |
|---|---|---|---|
| ja | en | self_to_partner | `{ direction:'from_ja', partnerLang:'en' }`（今の「日本語 → 相手」） |
| ja | en | partner_to_self | `{ direction:'to_ja', partnerLang:'en' }` |
| en | ja | self_to_partner | `{ direction:'to_ja', partnerLang:'en' }` |
| en | ja | partner_to_self | `{ direction:'from_ja', partnerLang:'en' }` |
| en | fr | 任意 | null（GX-10 の前は送れない） |
| ja | ja | 任意 | null |
| pt | ja | 任意 | null（`isSupportedPartnerLang('pt')` が偽） |

画面（`ai-translate.tsx`）の state：今の `direction`・`partner`（`:63-64`）を、利用者の選択 `way: AiWay`（初期 `'self_to_partner'`）と `uiPartner: string`（初期：自分が `ja` なら `'en'`、それ以外は `'ja'`）に置き換え、描画のたびに `const wire = toAiWire(self, uiPartner, way)` を作る。

**（第2版で改めた：検品の小5）wire が null の時も落とさない**：
```ts
const wire = toAiWire(self, uiPartner, way);
const direction: AiDirection = wire?.direction ?? 'from_ja';   // null の時の既定（送らないので値は使われない。型と既存の行を保つため）
const partner: string = wire?.partnerLang ?? 'en';
const aiBlocked = wire == null;                                 // pt・id・GX-10 の前の組
```
- `aiBlocked` が真なら：送信のボタンを押せなくし（`disabled`）、送信の関数の先頭でも `if (aiBlocked) return;`、**音声の開始の関数の先頭でも `if (aiBlocked) return;`**（音声のボタンも押せなくする）。`aiTranslate.selfUnsupported` を出す
- `const req = { text, direction, partnerLang: partner };`（`:132`）と冪等キーの行（`:139`）は**文字どおり変えない**（`gx07g-screens.test.mjs:454-455`）
- 自分が `ja` の時の初期値は今と同じ（`from_ja`・`en`）。結果の state（`:67`）も今の `{ direction, partner }` のまま
- テスト：`ai-translate.tsx` の静的な検査で、送信の関数と音声の開始の関数の両方に `aiBlocked` の早い return があること。`ai-language-core.test.mjs` で pt・id・ja 以外×ja 以外の組の `toAiWire` が null

### 4-7. 値札の通貨の印 `lineHasForeignCurrencyMarker`・`blankForeignCurrencyLines`（第2版で足した：検品の重大1・単位 U1b）

置き場：**`src/lib/live-text-core.ts` の中**（今の `detectCurrencyMarkers`〈`:1527-1541`〉を置き換えて消す）。理由：`live-text-core.ts` は import を1つも持たず、5つのテストのファイルが hook なしで直接 import している（§1-7）。印の表は通貨の表から**文字で**写して持ち、表と合っていることは hook を登録する新しいテストで確かめる（§6-7）。

```ts
/** 接頭の記号（固有）。長い順に見て、見つけた所は消してから短い記号を見る（`HK$` を `$` と二重に数えない）。`US$` は通貨の表に無い米ドルの書き方として足す */
export const PRICE_MARKER_PREFIXED: readonly (readonly [string, string])[] = [
  ['NT$','TWD'], ['CA$','CAD'], ['CN¥','CNY'], ['HK$','HKD'], ['MX$','MXN'], ['NZ$','NZD'], ['US$','USD'],
  ['A$','AUD'], ['R$','BRL'], ['E£','EGP'], ['S$','SGD'],
];
/** 1文字の記号と、その記号を使う通貨（接頭の記号の最後の1文字の持ち主を含む）。行のどこにあっても印 */
export const PRICE_MARKER_SINGLE: Readonly<Record<string, readonly string[]>> = {
  '$': ['USD','TWD','AUD','BRL','CAD','HKD','MXN','NZD','SGD'], '¥': ['JPY','CNY'], '￥': ['JPY','CNY'], '£': ['GBP','EGP'],
  '₩': ['KRW'], '￦': ['KRW'], '฿': ['THB'], '€': ['EUR'], '₪': ['ILS'], '₹': ['INR'], '₱': ['PHP'], '₺': ['TRY'], '₫': ['VND'],
};
/** 数字に接している時だけ印（前でも後ろでも・間に空白1つまで）。英字は大文字小文字を区別する（`kr` だけ区別しない） */
export const PRICE_MARKER_ADJACENT: readonly (readonly [string, readonly string[]])[] = [ // 【第2版・実装の検品で置き換え済み：実装は3つ目に 'strong'|'weak' を持つ3つ組。円・원・บาท だけ strong。下の「弱い印・強い印」を正とする】
  ['円',['JPY']], ['원',['KRW']], ['元',['TWD','CNY','HKD']], ['บาท',['THB']],
  ['Kč',['CZK']], ['Ft',['HUF']], ['Rp',['IDR']], ['RM',['MYR']], ['zł',['PLN']], ['kr',['DKK','NOK','SEK']], ['Rs',['INR']],
];
/** 7通貨のコード：今の検査と同じく行のどこでも・大文字小文字を区別しない（/\bUSD\b/i・/\bTHB\b|\bbaht\b/i・/\bNTD\b|\bTWD\b/i など） */
/** 26通貨のコード：大文字だけ・数字に接している時だけ（英語の語 `TRY`・`CAD` を印にしない） */
export const PRICE_MARKER_OTHER_CODES: readonly string[]; // AED AUD BRL CAD CHF CNY CZK DKK EGP HKD HUF IDR ILS INR MXN MYR NOK NZD PHP PLN SAR SEK SGD TRY VND ZAR

/** 行の印ごとの「その印を使う通貨」 */
export function lineCurrencyMarkerOwners(line: string): (readonly string[])[];
/** 行に、旅行の L ではありえない印があるか（どれかの印の持ち主に L が入っていなければ真） */
export function lineHasForeignCurrencyMarker(line: string, local: string): boolean;
/** 複数行の文（メインカメラの OCR の全文）で、他の通貨の印がある行を同じ長さの空白にする（改行・行の数・長さは保つ） */
export function blankForeignCurrencyLines(text: string, local: string): string;
```

- 印にしない物：1文字の英字の記号（ZAR の `R`）。記号が通貨コードそのもの（AED・CHF・DKK・NOK・SAR・SEK）はコードとして扱う
- **（実装の検品で足した：U1b-2）弱い印・強い印**。印の表の各印に強さを付け、1か所で持つ（`PRICE_MARKER_ADJACENT` の3つ目・コードの表は全部弱い）。
  - **強い印**＝通貨の記号（`€`・`₩`・`฿`・`£`・`₹`・`₫`・`₱`・`₺`・`₪`・`$`・`¥`）と、記号を含む形（`US$`・`HK$`・`NT$`・`S$`・`A$`・`CA$`・`CN¥`・`R$`・`E£` など）と、数字に接した `円`・`원`・`บาท`。普通の語と衝突しない。**同じ行に自分の通貨の印があっても、行ごと隠す**（`¥1,100 (US$7.50)` は隠れたまま＝§5-2 の④）
  - **弱い印**＝英字だけ・漢字1字の印：通貨のコード（7通貨のコードは行のどこにあっても・26通貨のコードは数字に接した時だけ）・`Ft`・`RM`・`Rs`・`kr`・`Rp`・`zł`・`Kč`・単独の `元`・`baht` の語。普通の語と衝突しやすい（`6 Ft HDMI Cable`・`TRY 2 FOR`・`CAD 2 drawings`・`元 1,000円`・`RM 12 号室`）。**同じ行に、旅行の現地通貨 L が持ち主の印が数字に接して付いている時は、印とみなさない**（その行は今までどおり出す）。自分の印が同じ行に無い時は、弱い印も今の実装のとおり隠す（USD の旅行の `CHF 12.50`・`SEK 120`・`1200 Ft`・`PHP 7 Hosting`）
  - 判定は `lineCurrencyMarkers(line)`（印ごとの `{ owners, weak, near }`）から：L ではありえない強い印が1つでもあれば隠す／弱い印だけなら、`near` で持ち主に L が入る印が同じ行に無い時だけ隠す。`near`＝その印が数字に接している（記号・コードは前後・空白1つまで）
  - 受け入れる残る危険（**メインカメラの候補とスマートカメラの話**）：自分の印と弱い印の両方がある2つの通貨の値札（`CAD 15 / $12`・`TRY 250 ($8)`・`$12 (EUR 11.50)`・`USD 4 ฿120`）では、弱い印の側の数字も候補に出る（今公開中〈`4f42394`〉のメインカメラ・スマートカメラと同じ）
  - **（実装の検品で足した：N-1）翻訳タブ（カメラ翻訳・写真翻訳の価格の入口）は変更前より悪くしない**。入口ごとの厳しさ `ForeignMarkerOptions.legacyAlwaysForeign`（`TRANSLATION_TAB_MARKER_OPTIONS`）を、`extractTranslationPrices` とカメラ翻訳の行の外し（`excludeForeignCurrencyLines`）だけが渡す。`4f42394` の翻訳タブが印として見ていた弱い印（**7通貨のコード・`NTD`・`baht`・数字に接した `元`**。表の `legacy` の印）で、L ではありえない物があれば、自分の印が同じ行にあっても行ごと隠す（`$12.00 (EUR 11.50)`・`₩12,000 (JPY 1,300)`・`EUR 14 £12`・`USD 4 ฿120`・`$12 / 8.50 元` は翻訳タブで額が出ない）。判断の基準：**他の通貨の額が現地通貨として出る危険がある形は旧と同じに隠し、危険が無い形（数字に接していない `元`・`円`・`원`・`บาท` の語の一部）は新のまま出す**。旧が見ていなかった弱い印（`Ft`・`RM`・`Rs`・`kr`・26通貨のコード）は、翻訳タブでも今の決めのまま（旧も出していた）。規則の表は1か所のまま（`lineCurrencyMarkers` の `legacy` の印だけが厳しさの対象）
- **（実装の検品で足した：U1b-1）他の通貨の印のある行を、組み立てる前に外す**。純粋関数 `excludeForeignCurrencyLines(lines, L)`（`live-text-core.ts`）。`SmartCameraLayer.tsx` の `buildSmartCameraEntries(excludeForeignCurrencyLines(tracked, currency), …)` と、`LiveTranslationCamera.tsx` の `buildTranslationPriceEntries(excludeForeignCurrencyLines(tracked, currency), …)`。外した行は、価格の行にも、近くの価格の品名（label）の候補にも、翻訳の対象にもならない（前の作り〈抽出だけで他の通貨の行を価格にしない〉では、`Pasta €12.50` の行が隣の `$9.99` の品名になり、翻訳へ送られた）。副作用：旅行の通貨が USD でない時、`Price in USD` のような見出し（7通貨のコードの語を含む行）は、文字の行としても訳されない。メインカメラの候補は行を空白にする `blankForeignCurrencyLines`（長さ・行の数を保つ）のまま
- `extractTranslationPrices`（`:1597-1600`）：`detectCurrencyMarkers` の for 文を `if (lineHasForeignCurrencyMarker(text, tripCurrency)) return [];` に置き換える（他は変えない）
- スマートカメラ（`SmartCameraLayer.tsx:83`）：【第2版・実装の検品で置き換え済み】抽出の中で行を捨てる形（`(text) => (lineHasForeignCurrencyMarker(text, currency) ? [] : …)`）は、他の通貨の行が隣の価格の品名・翻訳の対象になるため採らない。実装は `buildSmartCameraEntries(excludeForeignCurrencyLines(tracked, currency), …)`（下の「他の通貨の印のある行を、組み立てる前に外す」）
- メインカメラ（`index.tsx:641`）：`prices: extractPriceCandidates(blankForeignCurrencyLines(raw, readCurrency), readCurrency)`。`memoLines: extractMemoLines(raw)` は**今のまま `raw`**（メモの候補は変えない）
- 入れない所：`src/utils/ocr-benchmark.ts:131`（開発版の OCR の比べ方の道具。`index.tsx:670` 付近の比較の画面はこの道具を通る。価格の解析そのものを比べる物なので印の検査を挟まない。保存には入らない）
- 写しで確かめたこと（第2版を書く時に、`live-text-core.ts` の写しにこの関数を入れて流した）：`translation-price.test.mjs`・`live-text-*.test.mjs`（全部）・`extract-prices.test.mjs`・`extract-prices-gate.test.mjs` の450件がすべて通る

---

## 5. 実装の単位の分け方

1つの単位＝1人の担当が半日で終わる大きさ。どの単位も：`npx tsc --noEmit`・`npm test`（`node --test "src/**/*.test.mjs"`）・`npm run lint`（19 problems を増やさない）が通ること。辞書のキーを足す単位は **13言語すべて**に足す（`i18n-dict.test.mjs` が同じキーを求める。訳は GX-17 と同じく AI の訳で、ネイティブの確認は GX-12）。`git add .` を使わず明示のパスで stage する。

| 単位 | 中身 | 触るファイル | 辞書（名前空間） | 合格の線（機械で判定） | 依存 | 検品 | フラグの後ろか |
|---|---|---|---|---|---|---|---|
| **U1（最初）** 基準通貨での換算の表示（W-05 の仮の止めを外す） | §4-4 の core を作る。`yenOnlyConversionEnabled` の3つの入口を `planConversionDisplay` に置き換える。スマートカメラ・翻訳タブ・カメラ翻訳・写真翻訳の額を `formatHomeAmount`、レートの行を `formatTripRate` へ。翻訳タブの換算を `planConversionDisplay` へ替え、`resolveTripPriceConversion`・`TripPriceConversion`・`TranslationPriceConversion` を消す（部品の prop と配線は §4-4 の「画面への配線」のとおり）。`translation-price-format.ts` の「約」の直書きをやめ、部品で `t('smartCamera.approxJpy')`。§4-5 の `smartCameraMode`・`smartCameraLabels` も作り、スマートカメラの切り替え・案内の文言をそれで選ぶ。**スマートカメラを出す条件は今のまま**（`getTranslationSourceLanguage(currencyForDisplay) != null`。U4 で変える）なので、U1 で起きる形は `both`（換算あり）と `translate`（国内など換算なし。例：ja×L＝USD×H＝USD）だけ。`translate` の時に「翻訳・USD換算 ON」と出さないよう、`translateOnly` のキーもこの単位で足す（`convertOnly` は U4）。一覧の見出しは H＝JPY なら今のキー・他は `liveTranslation.list.pricesHome` | 新：`src/utils/conversion-display-core.ts`・`src/utils/conversion-display.test.mjs`。変更：`src/utils/home-currency-core.ts`（`yenOnlyConversionEnabled` を消す）・`src/utils/yen-only-conversion.test.mjs`（§6-4 の形へ書き直し・ファイル名は `conversion-display-entry.test.mjs` に変えてよい）・`src/utils/home-format-callers.test.mjs`（`PENDING` から `SmartCameraLayer.tsx`・`translation-price-format.ts`、`PENDING_RATE` から `LiveTranslationCamera.tsx` を消す）・`src/lib/live-text-core.ts:1511-1524`・`src/lib/translation-price.test.mjs`・`src/components/live-text/translation-price-format.ts`・`SmartCameraLayer.tsx`・`LiveTranslationCamera.tsx`・`PhotoTranslationPanel.tsx`・`src/components/camera/CameraPreview.native.tsx`・`CameraPreview.tsx`・`CameraPreview.web.tsx`（`smartCamera` に `homeCurrency` を足す）・`src/app/(tabs)/index.tsx:1005`・`src/app/(tabs)/translation.tsx:319-332`・`src/i18n/dict/*.ts`（13）・`src/i18n/ja-literals-baseline.json`（`--update` で下げる） | `smartCamera.toggle.{a11y,on,off}.home`・`smartCamera.hint.home`・`smartCamera.toggle.{a11y,on,off}.translateOnly`・`smartCamera.hint.translateOnly`・`liveTranslation.list.pricesHome`（新しいキーの訳は `i18n-glossary.test.mjs:78` の「換算」の訳語〈en は convert／conversion を含む・ko 환산・zh-Hant 換算〉を守る） | ①§6-2 の前後比較（7通貨×H＝JPY）が通る ②§6-3 の全組 ③`home-format-callers.test.mjs` の表が縮んだ状態で通る ④`yenOnlyConversionEnabled` が `src/` に無い（grep）⑤`ja-literals` の基準値が1下がる ⑥`git diff --stat src/db src/hooks/use-history* src/utils/save-values-core.ts` が空 ⑦（第2版）**合格の報告に「U1b が入るまで、U1 で新しく換算が出る組〈基準通貨が円でない旅行〉でも、値札の行の通貨の取り違え（§1-5b）が残る」と書く**（INV-GX09-06 は U1b の後で成り立つ） | なし（GX-10 を待たない）。**v8 の `resolveTripRate` の配線の単位は、この単位の後で両画面を同時に替える**（§2-4 の 7）。**U1 の次は続けて U1b**（間に他の単位を入れない） | **要**（金額の表示＝保護の領域。独立検品） | 後ろにしない（理由：H≠JPY の旅行でだけ変わり、ja×円の出力は前後比較で同じと固定する。H≠JPY は W-05 の基準通貨の選択で作れる。**基準通貨の選択の行は全員に出ている〈フラグの後ろではない〉ので、U1 は円以外を選んだ人に本番で効く**。だから U1b を続けて入れる） |
| **U1b（第2版で足した）** 値札の通貨の印の検査（全部の入口） | §4-7 の関数を `live-text-core.ts` に置き（import を足さない）、`detectCurrencyMarkers` を消す。`extractTranslationPrices` の中・スマートカメラとカメラ翻訳の価格の組み立ての前（`excludeForeignCurrencyLines`。【実装の検品で変更：当初は `SmartCameraLayer.tsx:83` の抽出の中】）・メインカメラの価格の候補（`index.tsx:641`）をこの関数に通す。`extractPriceReadings` は変えない。メモの候補・`ocr-benchmark.ts` は変えない。候補が全部消えた時の文言は今の `home.ocrFail.*`（新しいキーは無い） | 変更：`src/lib/live-text-core.ts`・`src/components/live-text/SmartCameraLayer.tsx`・`src/app/(tabs)/index.tsx:641`。新：`src/lib/price-currency-marker.test.mjs`（hook を登録して `@/constants/currencies` と照らす） | なし | ①今の `translation-price.test.mjs`・`live-text-*.test.mjs`・`extract-prices*.test.mjs` が1行も変えずに通る ②§6-7 の全組（33×33×4の書き方で、自分の通貨を隠す0・他の固有の印を出す0）・印の表が通貨の表と合う（記号・コード・接頭の記号の最後の1文字の持ち主）③実際の品書きの見本（「元祖ラーメン 980円」「회원가 12,000원」「R2 12.50」「6 ft cable 12.99」など）で候補の差0 ④§1-5b の表の行がすべて「出さない」になる ⑤静的：`index.tsx` の `extractPriceCandidates(` の引数が `blankForeignCurrencyLines(`・`SmartCameraLayer.tsx`・`LiveTranslationCamera.tsx` が組み立ての前に `excludeForeignCurrencyLines(` を通す〈実装の検品で変更。`SmartCameraLayer.tsx` に `lineHasForeignCurrencyMarker(` は無い〉・`detectCurrencyMarkers` が `src/` に無い ⑥`git diff --stat src/db src/hooks/use-history* src/utils/save-values-core.ts src/utils/extract-prices.ts` が空 | U1（続けて入れる） | **要**（保存に入る候補が変わる＝保護の領域。独立検品） | 後ろにしない（誤った額を止める直し。今の ja×円の利用者の表示も変わる〈§5-2〉ので単独で戻せる commit にする） |
| U2 言語の表と文字種の core | §4-1〜§4-3 の core（`CURRENCY_LOCAL_LANGUAGES`・`LEGACY_JA_SOURCE`・`detectLineScript`・`scriptOfLocalLanguage`・`OCR_LANGUAGE_SCRIPTS`・`ocrReadableScripts`・`scriptSource`・`resolveTranslationPlan`・`resolveLineSource`・`scriptsOf`・`primarySource`・`needsTranslation`・`offersLocalLanguageChoice`・`memoSourceGroups`）と §4-2 の `fromDeviceIdentifier`・`toDeviceIdentifier`・`nativeLanguageId`・`resolveTranslationTarget`・`unsupportedCause`。画面にはつながない | 新：`src/lib/translation-plan-core.ts`・`src/lib/translation-plan-core.test.mjs` | なし | §6-1・§6-5 の性質テスト（13×33×文字種）・`LEGACY_JA_SOURCE` が今の `translation-languages.ts:20-30` の値と同じ（テストに写しを持つ）・`CURRENCY_LOCAL_LANGUAGES` が33通貨を網羅 | なし | 不要（画面に出ない）。U5 の検品で一緒に見る | − |
| U3 訳先の読み込みの hook | 端末の対応言語（`getTranslationEnvironment()`・`src/lib/text-translation-service.ts:65`）を1回読んで覚え、`resolveTranslationTarget(useAppLanguage(), supported)` を返す hook。表示言語の変更で描き直す | 新：`src/hooks/use-translation-target.ts`（core は U2） | なし | `tsc`・U2 のテスト。hook は薄く（判断は core） | U2 | 不要 | − |
| U4 訳先・訳元・要否の配線（**訳先と訳元を同じ単位で替える**） | ①訳先：スマートカメラ（`index.tsx:1001`）・メモ候補（`index.tsx:591` の `translateMemoLines` に `targetLanguage` を渡す。`translation-service.ts:31` の既定は残す）・翻訳タブの初期の訳先（`resolveInitialLanguages` に第3引数・§4-3）を、`resolveTranslationPlan` の `target`（legacy は常に `'ja'`、general は U3 の値）へ ②訳元：`plan = resolveTranslationPlan(currencyForDisplay, target)`。スマートカメラを出す条件を `smartCameraMode`（§4-5。`convert` を含む）へ。`SmartCameraLayer` の prop `sourceLanguage: string` を `plan: TranslationPlan \| null`（`translate` が偽なら null）に替え、行ごとの訳元を `resolveLineSource(text, plan)` へ（legacy は今の関数そのもの）。`convert` の時は価格の行だけ ③メモ候補（`index.tsx:564-621`。第2版で改めた）：`groups = memoSourceGroups(memoLines, plan)`。空なら今の null の時と同じく翻訳しない。空でなければ、まず全行を原文の候補で出し（訳元の無い行は `{ originalText, translationStatus: 'idle' }`＝`requestedSourceLanguage` を持たない。今の空行と同じく原文1段で出る）、組を1つずつ**順に** `await translateMemoLines({ lines: 組の行, sourceLanguage: nativeLanguageId(組の訳元), targetLanguage: 訳先の deviceId, generation })` し、戻った候補を行の番号で元の並びへ戻して入れる。組ごとに世代を確かめ、古い世代なら残りの組を送らずに捨てる。legacy は1組なので今の呼び方と同じ ④翻訳タブの初期の訳元（`translation.tsx:308`）：旅行ありは `primarySource(resolveTranslationPlan(activeTrip.base_currency, 初期の訳先))`、旅行なしは今どおり null。`resolveInitialLanguages` の第3引数の比べ方は §4-3 ⑤英語への切り替えの1行（`translation.target.fallback`）を翻訳タブとスマートカメラの案内の場所に出す ⑥「対応していません」を原因ごとに分ける（§2-5 の 7・`unsupportedCause`。訳先 ja では今のキーだけ）⑦スマートカメラの `conversion` は `ocrPriceReadingEnabled(L)` が偽なら null（§4-5）⑧自分の言語の文字種は訳さない（§2-2。案内の文言は U8） | `src/app/(tabs)/index.tsx:564-621・994-1006`・`src/components/live-text/SmartCameraLayer.tsx`・`src/components/camera/CameraPreview*.tsx`・`src/app/(tabs)/translation.tsx:306-313`・`src/lib/text-translation-core.ts`・`src/lib/text-translation-core.test.mjs`（足すだけ。今の行は変えない）・`src/hooks/use-live-text-translation.ts:174-192`（原因の分け方）・`src/i18n/dict/*.ts` | `translation.target.fallback`・`smartCamera.toggle.{a11y,on,off}.convertOnly`・`smartCamera.hint.convertOnly`・`liveTranslation.notice.unsupportedTarget`・`liveTranslation.notice.unsupportedPair` | ①§6-2 の前後比較（表示 ja×7通貨×H＝JPY×supported∈{null・`[]`・一覧}で、層を出すか・形・訳先・主な訳元・行ごとの訳元・メモの組・キーが今と同じ）②`text-translation-core.test.mjs` の今の行が全部通る ③**同じ言語の要求を出さない配線の検査**（静的）：`index.tsx` の `translateMemoLines(` は `memoSourceGroups(` の組の for 文の中にあり（`Promise.all` を使わない）、`index.tsx` が `getTranslationSourceLanguage` と `DEFAULT_TARGET_LANGUAGE` を使わない ④`smartCameraMode` の表・INV-GX09-08b ⑤§6-8 のメモの組の試験 | U1・U1b・U2・U3 | 要（翻訳の出力が変わる。表示 ja で変わらないことを見る） | 後ろにしない（理由：ja×7通貨は前後比較で同じ。変わるのは26通貨〈未公開〉・H≠JPY（換算だけの形）・表示 ja 以外〈`SHOW_MULTILINGUAL_UI=false` の間は開発版だけ〉） |
| U5 言語の名前と旧い表の片付け | §4-1 の表に出る言語で名前の無い9コードの `language.name.*` を13言語に足し、`translation-language-names.ts:27-52` に登録。`src/config/translation-languages.ts`（呼ぶ所が無くなる）を消し、`src/constants/currencies.test.mjs:192-205` を直す（7通貨の値の検査は `LEGACY_JA_SOURCE` の検査として `translation-plan-core.test.mjs` へ移す・`Partial` の静的な検査の一覧から `translation-languages.ts` を外す）。`src/i18n/gx08b-names.test.mjs:88-89` は `KNOWN_LANGUAGE_CODES` を前の一覧と完全一致で固定しているので、期待の一覧に9コードを足す（**前の22コードの ja の名前は1文字も変えない**＝同じファイルの次の試験がそのまま通る）。OCR の `ocr-languages.ts` は触らない | `src/config/translation-language-names.ts`・`src/config/translation-languages.ts`（削除）・`src/constants/currencies.test.mjs`・`src/i18n/gx08b-names.test.mjs`・`src/i18n/dict/*.ts` | `language.name.{cs,da,he,hu,ms,nb,sv,fil,af}` | ①§4-1 の表に出る全言語に `language.name.*` がある（テスト）②`getTranslationSourceLanguage` が `src/` に無い（grep） | U4 | 不要（名前の追加と片付け） | − |
| U6 翻訳タブ・カメラ翻訳・写真翻訳の残り | カメラ翻訳・写真翻訳の行ごとの訳元は利用者の選んだ1つの訳元のまま（今の `resolveSourceLanguageForText`）。ここでは訳先が表示言語になった時の読み上げ（`resolveTtsVoiceLanguage`）・言語の名前・案内の確認と、`pt`→`pt-BR` の識別子の扱い（§4-2）の配線だけ | `src/app/(tabs)/translation.tsx`・`src/components/live-text/*`（必要な所だけ） | 必要な時だけ | U4 の表の再確認・`tsc` | U4 | 不要（U4 で見る） | U4 と同じ |
| U7 AI 翻訳の自分の言語（中継を変えない） | §4-6 の core。`ai-translate.tsx` の向きの選択を「自分（表示言語）⇄相手」へ。自分が ja 以外は相手＝日本語だけ、pt・id は使えない案内。**wire が null の時は既定の値で描き、送信と音声の開始の両方をアプリで止める**（§4-6。中継の音声は `lang` の形しか見ない） | 新：`src/lib/ai/ai-language-core.ts`・`ai-language-core.test.mjs`。変更：`src/app/proplus/ai-translate.tsx:63-64・132-155・244-248`（音声の開始の関数も）・`src/i18n/dict/*.ts` | `aiTranslate.selfUnsupported`（pt・id の案内） | ①§4-6 の2つの表 ②`gx07g-screens.test.mjs:454-455`（送る形と冪等キーの行）が**そのまま通る** ③表示 ja で向きのキーが今の `aiTranslate.direction.fromJa/toJa` ④静的：送信の関数と音声の開始の関数に `aiBlocked` の早い return | U2 は不要。GX-10 を**待たない** | 要（Pro+・送る内容） | Pro+ の入口のフラグ（`SHOW_PRO_PLUS=false`）の後ろ（今のまま） |
| U8 旅行ごとの「現地の言語」の選択（kv）＝**`SHOW_MULTILINGUAL_UI` を true にする前に必ず入れる**（第2版で改めた。実装はフラグの後ろで進め、公開の時に採るかを Human が決める＝H-GX09-2） | 多言語の通貨（表の言語が2つ以上）の旅行で、スマートカメラ・翻訳タブに「現地の言語：○○」の選択を出し、`expo-sqlite/kv-store` に旅行の id → 言語コードを保存（新しいキー `translation_local_language_v1`。`smart-camera-preferences.ts` と同じ置き場・DB の `travelrate.db` は触らない）。選んだら `resolveTranslationPlan(L, target, 選んだ言語)` の `chosen` に渡す（選んだ言語の文字種の行を選んだ言語として訳す。他の文字種は表のまま）。`offersLocalLanguageChoice` が真の時は「現地の言語を選ぶ」の案内を出す（§4-5）。**表示 ja×7通貨（legacy）では出さない**。保存するのは言語のコードだけ（翻訳の内容は保存しない）。消す経路：旅行の削除・データの全削除（`src/app/data-management.tsx`）で一緒に消す。**【2026-12-04・検品の反映（Human が決める）：本当の削除の経路が今のアプリに無いので、アーカイブ・記録の全削除では選択を消さない。旅行の「削除」の実体はアーカイブで元に戻せる（id は使い回されない）／もう1つのアーカイブの経路（`endCurrentAndCreateTrip`）も消していない／「データの全削除」が消すのは記録だけで旅行は残る。上の「消す経路」は行わず、`trip-edit.tsx`・`data-management.tsx` は変えない。読みが返らない時は、一定の時間（`LOCAL_LANGUAGE_READ_STALL_MS`・10秒）の後に選択なしで進め、後から返った読みを採る】** **【2026-12-04（単位 H）：①上限500件は書く側で収める。今選んだ旅行のキーは捨てず、ほかの旅行を id の小さい物から捨てる（書いた500行を読み戻すと同じ500行）。②最初の読みが失敗した後に選んだ時は、書く前にもう一度読む。読めたら、読めた物にこの起動で選んだ物を重ねて書く。それでも読めない時は書かない（kv に残っているほかの旅行の選択を消さない。選択は今の起動の間だけ効く）。後から読みが成功する時は、次に選んだ時にもう一度読み直し、読めたらたまった選択をまとめて書く。書き直しの読みが遅い・返らなくても、選択の反映（画面）は待たない。H-X32 と同じ Human の判断の候補】** **【2026-12-26：読めたが中身が壊れている時は、利用者が選んだ時にだけ入れ物を作り直す（メモリに良い写しが在ればそれを元にする）。読み取りそのものが失敗した時は上書きしない】**Web は翻訳が無い（iOS だけ）ので Web の置き場は作らない | 新：`src/lib/trip-local-language-preferences.ts`（kv の読み書き）＋純粋な部分は U2 の core に。変更：スマートカメラ・翻訳タブ・データの全削除の経路【2026-12-04：アーカイブ・記録の全削除では選択を消さない。H-X32（この経路は変更しない）】 | `translation.localLanguage.choose`（「現地の言語を選ぶ」）・`translation.localLanguage.current`（「現地の言語：{language}」）・`translation.localLanguage.title`（選ぶ画面の見出し） | ①kv のキーの読み書きの純粋な部分のテスト（壊れた JSON・知らない旅行 id・表に無い言語コード）②全削除・旅行の削除の後に kv にその旅行の行が無い【2026-12-04：アーカイブ・記録の全削除では選択を消さない。H-X32（②は行わない。代わりに、アーカイブ・全削除の画面が選択に触れない事を試験で固定）】 ③legacy で選択も案内も出ない ④§2-3 の「U8 で選んだ時」の全組（落とす組0・誤った訳元0） | U4 | 要（UI の追加・データの削除の経路）【2026-12-04：アーカイブ・記録の全削除では選択を消さない。H-X32（データの削除の経路は要らない）】【2026-12-06：H-X32 の Human 決定（2026-12-05）＝アーカイブでは保持・**旅行の完全な削除・アプリの全データの削除では関連の設定も消す**。その2つの機能は今のアプリに無く、正本の要求にも見当たらない（索引 H-X44 で作るかを Human が決める）。作る時は、その経路で DB の削除が成功した後に、該当の旅行の行（全データなら置き場のキー）を消す。今ある「すべての履歴を削除」「Pro+のデータを削除」は旅行を残すので選択を残す】 | 後ろにする（`SHOW_MULTILINGUAL_UI` の後ろ）。**フラグを true にする条件の1つ** |
| U9 AI 翻訳の任意の組・pt・id（GX-10 の後） | `AiRelayCaps` を `'any_pair'` にし、アプリの型を `{ source, target }` へ（GX-10 設計 §5-4：冪等キーの元を `source\|target\|text` へ・`gx07g-screens.test.mjs:454-455` の更新） | GX-10 設計 §5-4 のとおり | GX-10 設計のとおり | GX-10 設計 §9 | **実装済み（2026-12-04・アプリの側。突き合わせた中継の commit は `f75c5d1`（U9）・`17df6e7`（U9b で再確認）の両方）。`AI_RELAY_CAPS_NOW` は `'ja_pairs'` のまま＝今の Build の動きは変わらない**（38248db の写しとの突き合わせで本文・冪等キーの元・音声の URL・画面の判断が全組で同じ。送る組は20通り）。`'any_pair'` の時だけ：選択肢は13言語から自分を除いた12（`AI_RELAY_LANGUAGES`・中継と同じ並び）・本文は `{ source, target }` をそのまま・冪等キーの元は `source\|target\|text`・音声は**日本語を含む組は旧形式（`direction`・`lang`）・含まない組だけ `?target=<訳す先>`**（U9b。新旧を一緒に送らない＝中継が 400）・pt・id の案内（`aiTranslate.selfUnsupported`）は出ない。**定数を `'any_pair'` に替えるのは、中継 G1〜G3 の deploy・H-GX06 の承認・訳の質の確認・同意文の確認の後に Human が決める** | 要 | Pro+ のフラグの後ろ |

順（第2版で改めた）：**U1 → U1b（続けて）→ U2 → U3 → U4** →（U5・U6 は並べてよい）→ U8（`SHOW_MULTILINGUAL_UI` を true にする前に）。U2・U3 は U1・U1b と並べてもよい（画面につながない）が、**画面に入る順は U1 → U1b → U4 を崩さない**。U7 は U1 と並べてよい（依存なし）。U9 は GX-10 の後。**U4 の前に訳先だけを替える単位を作らない**（訳先＝表示言語・訳元＝旧い表の組み合わせだと、表示 en×USD で en→en の要求になる）。

**辞書を触る単位を並べる時（第2版で足した：検品の小6）**：U1・U4・U5・U7・U8 は13の辞書（`src/i18n/dict/*.ts`）を触る。①名前空間を分ける：U1 は `smartCamera.*`・`liveTranslation.list.*`、U4 は `translation.target.*`・`smartCamera.*.convertOnly`・`liveTranslation.notice.*`、U5 は `language.name.*`、U7 は `aiTranslate.*`、U8 は `translation.localLanguage.*` だけを足す（他の単位のキーを書き換えない）②各単位は自分の名前空間のキーの塊の末尾に足す（同じ行の近くを2つの単位が触らない）③並べた時は先に入った単位の後で merge（この repo は rebase を使わない） し、`i18n-dict.test.mjs`（13言語が同じキー）を流し直す。U1 と U7 を並べる時は U1 を先に入れる。U1b は辞書を触らない。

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
| `liveTranslation.notice.unsupportedTarget`（第2版） | {language}への翻訳には対応していません | U4 |
| `liveTranslation.notice.unsupportedPair`（第2版） | {source}から{target}への翻訳には対応していません | U4 |
| `translation.localLanguage.choose`（第2版） | 現地の言語を選ぶ | U8 |
| `translation.localLanguage.current`（第2版） | 現地の言語：{language} | U8 |
| `translation.localLanguage.title`（第2版） | この旅行の現地の言語 | U8 |

U1b は辞書を触らない（候補が全部消えた時は今の `home.ocrFail.*`）。

### 5-2. 日本語×円の今の利用者から見て変わること（第2版で足した）

対象：表示 ja・H＝JPY・L が7通貨の旅行（＋旅行なし）。`SHOW_MULTILINGUAL_UI=false` の今の版の利用者は全員これ。

| 単位 | 変わること | 変わらないこと（テストで固定） |
|---|---|---|
| U1 | **無し**（ただしレート＝Infinity の時のスマートカメラの「約¥0」が「レート未設定」に。入力では作れない値） | 換算の額・レートの行・文言のキー・「約」の付き方（§6-2 の前後比較 2,623件で差0） |
| **U1b** | **他の通貨の印がある行の額が出なくなる**：①スマートカメラの「約¥」（例：KRW の旅行の `¥1,280` の「約¥141」・USD の旅行の `€12.50`）②**メインカメラの価格の候補**（例：国内〈JPY〉の旅行の `US$ 1,200`・`₩12,000` が ¥ の候補に出なくなる。押して保存する誤りが無くなる）③翻訳タブで今は USD・TWD と読んで出していた `HK$`・`S$`・`A$`・`CHF 12.50`・`RM 12.50` などの行 ④**2つの通貨の行（`₩12,000 ($9)`・`¥1,100 (US$7.50)`）は正しい L の額も出なくなる**（翻訳タブは今もそう。スマートカメラ・候補では新しく出なくなる。見本8行すべて。**これは強い印〈記号・記号を含む形〉のある行の時**。弱い印〈コード・`Ft`・`RM`・`Rs`・`kr`・単独の `元`・`baht`〉は、同じ行に自分の通貨の印が数字に接してあれば隠さない〈`6 Ft HDMI Cable $12.99`・`元 1,000円`・`免税 ¥1,280 (USD 8.50)`〉。§4-7）⑤翻訳タブで、数字に接していない「元」「円」「원」「บาท」の語のために今は消えていた行（「地元 $90」「元祖 김밥 3,000원」。品書きの見本で14行）の額が出る（弱い印と自分の印が並ぶ行〈`元 1,000円`・`免税 ¥1,280 (USD 8.50)`・`baht bowl $9`〉は、翻訳タブでは今までどおり隠れる。メインカメラ・スマートカメラでは今までどおり出る） ⑥スマートカメラ・カメラ翻訳で、他の通貨の印のある行が、隣の価格の品名・翻訳の対象になることが無くなる | 印の無い行・L の印だけの行の額と候補（その通貨の旅行の実際の品書きの見本39行〈JPY 13・KRW 6・TWD 5・USD 7・THB 3・EUR 3・GBP 2。「元祖ラーメン 980円」「회원가 12,000원」「R2 12.50」「6 ft cable 12.99」などを含む〉で候補の差0）・メモの候補・保存の流れと保存済みの記録 |
| U2・U3 | 無し（画面につながない） | − |
| U4 | **無し**（legacy の分岐） | 層を出すか・形・訳先 `ja`・主な訳元・行ごとの訳元・メモの1組の送り方・文言のキー（§6-2：7通貨×文の見本17×端末の一覧5＝595件で差0。翻訳タブの初期値も差0） |
| U5 | 無し（言語の名前を足すだけ。前の22コードの ja の名前は変えない） | `gx08b-names.test.mjs` |
| U6 | 無し | − |
| U7 | 無し（表示 ja は今の向きのキー・今の送る形） | `gx07g-screens.test.mjs:454-455` |
| U8 | 無し（legacy に出さない・フラグの後ろ） | − |
| U9 | GX-10 の設計のとおり | − |

（26通貨の旅行は今の公開の版に無いので上の表の外。表示 ja×26通貨では U4 の後にスマートカメラが出る組がある：§2-3 #4）

**U4 の後に数えた値（表示 ja×今の7通貨以外の26通貨。`translation-wiring.test.mjs` で数を固定）と、言い方の区別**：
- 翻訳が始まる通貨：**22**（AED AUD BRL CAD CHF CZK DKK HKD HUF IDR INR MXN MYR NOK NZD PHP PLN SEK SGD TRY VND ZAR）。始まらない4通貨（CNY・EGP・ILS・SAR）は、現地の言語の文字種を OCR が読まないため。（追記：H-X70 で CNY の OCR に `zh-Hans` が入り、翻訳が始まる通貨は CNY を足した 23、始まらないのは EGP・ILS・SAR の 3 通貨）
- 「現地の言語が2つ以上ある」通貨：**9**（AED CAD CHF HKD INR MYR PHP SGD ZAR）。これは**推定で訳す通貨の数ではない**。
- **推定で訳す**（OCR が読む文字種の中に、同じ文字種の現地の言語が2つ以上あり、文字からは区別できず表の先頭で訳す）通貨：**6**（CAD・CHF・MYR・PHP・SGD・ZAR）。AED（ar・en）・HKD（zh-Hant・en）・INR（en・hi）は、ラテン文字の現地の言語が `en` だけなので、推定ではない（文字種で一意に決まる）。

---

## 6. テストの設計

### 6-1. 見本の組（13 × 33 × H）

- 全組の性質テスト（ループ）：表示13 × L 33 × H ∈ {`JPY`・L と同じ・`USD`・`EUR`・`KRW`（0桁）}。確かめる性質：INV-GX09-06・07・07b・08・08b、「plan が legacy ⇔ 表示 ja かつ L が7通貨」、`needsTranslation` と `smartCameraMode` の整合
- 名前つきの見本（期待値を書く）：§2-3 の表の29行・§4-2 の表・§4-3 の2つの表とメモの組の例・§4-4 の表・§4-6 の表をそのままテストの表にする
- 0桁・2桁・小さいレート：H＝KRW・VND（0桁）・USD（2桁）、レート 0.0073・1370・0.00073 で `formatConversionAmount` が `formatHomeAmount(額×レート, H)` と同じ
- 「誤った訳元で訳す組」「落とす組」「推定で訳す組」（§2-3 の表）を、U8 の選択なし・あり（表の各言語を選んだ時）の両方で数え、期待の数（0・14・76／0・0・0）と一覧を固定する

**第2版を書く時に流した全組の数（検品の写し〈`model.mjs`・`conv-check.mjs`・`lang-check.mjs`〉を自分の作業場所へ写し、第2版の規則に直して流した。HEAD `9fbd68f` の関数を使う）**

| 確かめた事 | 範囲 | 結果 |
|---|---|---|
| 換算：出す時は必ず「L の価格×その旅行のレート」を H の書式で | 33通貨の L × H の生の値42種（33通貨＋`''`・`'usd'`・`'XYZ'`・`' JPY'`・null・undefined・0・`{}`）× レート14種＝18,942組（うち「出す」10,592組）× 額9種 | 取り違え0 |
| 換算：ja×円の前後比較 | 7通貨×H＝`'JPY'`×レート14種×額9種＋旅行なし（スマートカメラ・翻訳タブ・レートの行）＝2,867件 | 差108件。すべてレート＝Infinity（今「約¥0」→新「レート未設定」）。Infinity を除く2,623件で差0。レートの行は差0（第1版の書き方では13種類の差） |
| 予備の円のレートを H≠JPY に使う | 33×33 | 0 |
| 訳元と訳先が同じ言語の要求 | 13表示言語×26の L（legacy 以外）×文字種11＝4,642組 | 0 |
| 同上（端末の識別子の形） | 端末の一覧の見本5つ×13表示言語×33通貨×文字種11＝20,691組 | 0（第1版の規則では `zh-TW`・`zh-HK`・`zh`・`zh-CN` を訳先にした時に10件） |
| 自分の言語の看板を別の言語として訳す | 上の4,642組のうち OCR が読む文字種 | 0（U8 なし・あり。第1版は7組） |
| 訳すべき言語の行を落とす | 同上 | U8 なし14組（全部で案内が出る）・U8 あり0 |
| 推定で訳す（同じ文字種の現地の言語が2つ以上・表示言語は入らない） | 同上 | U8 なし76組・U8 あり0 |
| 要否が第1版から変わる組 | 13×33 | 真→偽が63組（OCR が読まない56組＋自分の言語の7組）・偽→真0。**ja×7通貨は差0** |
| 「現地の言語を選ぶ」の案内が出る組 | 13×33 | 14組（表示 ja では0） |
| ja×7通貨の訳元・層・メモの組 | 7通貨×文の見本17×端末の一覧5＝595件 | 差0 |
| 翻訳タブの初期値（ja×7通貨と旅行なし） | 8×端末の一覧5 | 差0 |
| 翻訳タブの初期値で訳元＝訳先 | 13×33×端末の一覧5＝1,749組 | 言語が2つ以上ある一覧で0 |

### 6-2. 日本語×円の前後比較（今の出力と同じ）

テストの中に**今の式の写し**を凍結して持つ（今の関数を import せず、HEAD `9fbd68f` の式を文字どおり写す。今の関数は U1・U5 で消える／変わるため）：
- 旧いスマートカメラの換算：`rate > 0 && Number.isFinite(convert(a, rate)) ? '約' + formatJpy(convert(a, rate)) : null`（`SmartCameraLayer.tsx:116-123`。「約{amount}」の ja の値と合わせる）
- 旧い翻訳タブ：`resolveTripPriceConversion`（L＝JPY→null・レートの正規化）＋`formatTranslationPrice`（額>0 の条件）
- 旧いレートの行：`formatRate(rate, L)`
- 旧い訳元：`{USD:'en',GBP:'en',EUR:'en',KRW:'ko',TWD:'zh-Hant',THB:'th',JPY:null}` と、行ごとの `resolveSourceLanguageForText(text, primary, 'ja')`
- 旧いスマートカメラを出す条件：`iOS && 旧い訳元 != null`、訳先 `'ja'`、キー `smartCamera.toggle.*`

- （第2版）旧い写真翻訳の文字列：`price.jpy != null ? '（' + price.jpy + '）' : '（レート未設定）'`（`PhotoTranslationPanel.tsx:68` に ja の辞書の値を入れた物）と、新しい組み立て `t('photoTranslation.price.jpyWrap', { jpy: t('smartCamera.approxJpy', { amount: home }) })`（home が null なら `noRate`）を ja の辞書で比べる
- （第2版）旧いメモの組：`[{ source: 旧い訳元, 全行 }]`（旧い訳元が null なら `[]`）と `memoSourceGroups(lines, plan)`

比べる範囲：表示 ja × L ∈ 7通貨 × H＝`'JPY'`、と旅行なし（H＝JPY・予備の円のレート）。端末の対応言語 `supported` ∈ {null・`[]`（iOS 18 未満・取得の失敗）・`['en','ja','ko','th','zh-Hans','zh-Hant']`・`['en','ja','ko','th','zh','zh-TW']`（端末の識別子の形）・`['de','fr']`（ja が無い）} のどれでも、訳先が `'ja'`・スマートカメラの形が今と同じ（`both`／層なし）・「現地の言語を選ぶ」が出ないこと。額の格子：0・0.5・1・12.5・999.99・1,000,000・NaN・Infinity・-1。レート：0・-1・NaN・0.0073・0.11・4.5・150・175・null・undefined（**Infinity は格子に入れない**。別の試験で「Infinity → no_rate・「レート未設定」」を固定する＝意図した差）。文の見本（行ごとの訳元）：「CHEESE」「떡볶이」「ราคาปกติ」「會員價」「会员价」「本日特売」「チーズ」「$12.50」「」「Сыр」「Fromage frais」「مرحبا」「שלום」「नमस्ते」「Τυρί」「SALE 특가」「牛肉麺 Beef」。値札の文字列は**通貨の印の無い物か L の印だけの物**を使う（他の通貨の印の行は U1b の意図した差なので §6-7 で別に固定する）。**全部で `deepEqual`**。

### 6-3. 換算の門の全組

`planConversionDisplay` の §4-4 の表の全行＋：H の生の値 `['JPY', undefined, null, '', ' JPY', 'jpy', 'XYZ', 0, {}, []]`（`undefined`・`null`・`'JPY'` だけ JPY と読む）× L の7通貨 × レートの不正値。`rateAxis:'jpy_table'` で H≠JPY は必ず hidden。

### 6-4. 入口の静的な検査（`yen-only-conversion.test.mjs` の置き換え）

今の `:40-75` と同じ方式（コメントを除いたソースに正規表現）で：
- `index.tsx`：`smartCamera` の換算が `planConversionDisplay(` を通り、層へ渡すのは保存用の `rate` そのものでなく、門を通った値（今の `:46-47` の「`<SmartCameraLayer … rate={rate}` が無い」も残す）
- `translation.tsx`：換算が `planConversionDisplay(` を通る（`resolveTripPriceConversion` は消えている）・`useMemo` の依存に `target_currency` がある・`<LiveTranslationCamera` と `<PhotoTranslationPanel` に渡すのはその結果
- `LiveTranslationCamera.tsx`：レートの行が `formatConversionRateLine(` か `formatTripRate(` を通り、`formatRate(` を直接呼ばない（`home-format-callers.test.mjs` の `PENDING_RATE` からも消える）
- `SmartCameraLayer.tsx`・`translation-price-format.ts`：`formatJpy(` を呼ばない（`PENDING` から消える）

### 6-5. 対応しない言語の組

- `resolveTranslationTarget`：§4-2 の表（pt・id が無い端末・英語も無い端末・空の一覧・null・**端末の識別子の形の一覧5つ**：`['ar','zh','zh-TW','nl','en','en-GB','fr','de','hi','id','it','ja','ko','pl','pt','ru','es','th','tr','uk','vi']`・`['zh-TW','zh','en','ja','ko','pt','es']`・`['zh-Hans','zh-Hant','en-US','en-GB','ja','pt-BR','fr-CA','es-MX']`・`['zh-HK','zh-CN','en']`・`['zh-SG','zh-MO','pt-PT','de']`）
- `fromDeviceIdentifier`：§4-2 の写しの表の全行・表に無い `zh-*`（`zh-XX`）が null・`zh-TW` が `zh-Hans` に写らない
- INV-GX09-07 を端末の識別子の形でも：上の5つの一覧で `resolveTranslationTarget` した訳先（正規化）と、全部の L×文字種の訳元が同じにならない
- `unsupportedCause`：訳元だけ無い・訳先だけ無い・両方ある・一覧 null
- 翻訳タブの初期値（§4-3）：13×33×上の5つの一覧で、言語が2つ以上ある一覧なら訳元と訳先が正規化して違う
- 現地の言語が端末で非対応（`cs`・`fil` など）：core は訳元を返す。非対応の表示は今の可否の確認の経路（core の外）。core のテストは「訳元が訳先と同じにならない」だけを見る
- AI：`aiPartnerChoices`（pt・id は空）・`toAiWire`（ja を含まない組は null）・null の時に送信と音声の開始が止まる（静的）

### 6-6. レートが無い時

`no_rate` の時：額の文字列が null・レートの行は `formatConversionRateLine` が `labels.rateUnset` を返す（`formatTripRate` を呼ばない。rate が NaN・undefined・Infinity・0・-1 のどれでも「1 USD = ¥NaN」や例外にならない）・スマートカメラは「レート未設定」の文。H＝JPY の時の文字列が今と同じ（§6-2 に含む）。

### 6-7. 値札の通貨の印（第2版で足した。U1b）

新しいテスト `src/lib/price-currency-marker.test.mjs`（`ts-resolve-hook` を登録して `@/constants/currencies` と `@/lib/live-text-core` を import する）：
- **表が通貨の表と合う**：`CURRENCY_TABLE` の記号のうち、2文字以上で英字でない文字を含む物が `PRICE_MARKER_PREFIXED` に全部ある・1文字の記号と接頭の記号の最後の1文字の持ち主が `PRICE_MARKER_SINGLE` と同じ・英字の記号（`R` を除く）が `PRICE_MARKER_ADJACENT` にある・33のコードが7通貨のコードか `PRICE_MARKER_OTHER_CODES` にある（通貨を表に足したら、ここが落ちて印の表の更新を求める）
- **33×33×4つの書き方**（記号を前・記号と空白・コードを前・コードを後ろ。4,356件）：L＝その通貨なら隠さない（0件であること）。L が違い、印の持ち主に L が入らないなら隠す（出す0件。ZAR の `R` だけは印にしないので除く）
- **共有の記号**：`$12.50` は USD・TWD・AUD・BRL・CAD・HKD・MXN・NZD・SGD の旅行で隠さず、EUR・GBP・KRW・JPY・THB で隠す。`¥` は JPY・CNY、`£` は GBP・EGP
- **印でない語**（数字に接していない「元」「円」「원」「บาท」・`R2`・`6 ft`・`Kr. Smith`・`TRY OUR CAKE`）：その通貨の旅行の実際の品書きの見本39行で、`extractPriceCandidates(blankForeignCurrencyLines(行, L), L)` が `extractPriceCandidates(行, L)` と同じ
- **§1-5b の表の行**：すべて候補・スマートカメラの額・翻訳タブの額が空
- **意図した差の表**（INV-GX09-01 の「除く」）：7通貨の旅行×コーパス51行で、今の検査（`detectCurrencyMarkers` の写し）が出して新が隠す行の一覧（USD 25・KRW 18・TWD 25・THB 18・EUR 18・GBP 19・JPY 19）、今が隠して新が出す行の一覧（品書きの見本39行×7通貨で**14**：「地元 $90」「元祖 김밥 3,000원」「บาทเดียว 60」など。第2版の本文は 15 と書いたが、39行の見本での実測は 14〈プロトタイプも同じ 14〉。15 は別の26行の見本の数）を期待値として固定する。2つの通貨の行の見本8行（`₩12,000 ($9)`・`¥1,100 (US$7.50)`・`1,280円 / US$8.50`・`NT$300 (¥1,400)`・`฿120 / $3.50`・`€12.50 / £10.70`・`$9.99 / €9.20`・`£4.99 (€5.80)`）は候補もスマートカメラも空になることを固定する（R-GX09-2）
- 静的：`index.tsx` の `extractPriceCandidates(` の第1引数が `blankForeignCurrencyLines(`・`SmartCameraLayer.tsx` と `LiveTranslationCamera.tsx` が組み立ての前に `excludeForeignCurrencyLines(` を通す・`detectCurrencyMarkers` が `src/` に無い・`live-text-core.ts` に `import` の行が無い
- **（実装の検品で足した）弱い印・強い印**：検品者の例の22行を名前つきで（隠さない：`6 Ft HDMI Cable $12.99`・`TRY 2 FOR $5`・`BUY 2 TRY 1 FREE $9.99`・GBP の `6 Ft cable £9.99`・`TRY 2 £5`・JPY の `元 1,000円`・`元1,000円→800円`・`3元豚 1,480円`・`免税 ¥1,280 (USD 8.50)`・`USD OK ¥1,200`・`RM 12 Deluxe $189`・`12 Rs Burger $9`・`CAD 2 drawings $15`・`baht bowl $9`・KRW の `KR 2 3,000원`・受け入れる `CAD 15 / $12`・`TRY 250 ($8)`／隠す：`PHP 7 Hosting`・`CHF 12.50`・`SEK 120`・`1200 Ft`・`¥1,100 (US$7.50)`）。隠さない行は、メインカメラの候補・スマートカメラの価格の行が、印の検査を入れない時（`4f42394` のメインカメラ・スマートカメラ）と同じで、隠す行は3つとも空。翻訳タブの額は、`4f42394` の翻訳タブと同じ（旧が隠していた `元 1,000円`・`3元豚 1,480円`・`免税 ¥1,280 (USD 8.50)`・`USD OK ¥1,200`・`baht bowl $9` は隠れたまま。N-1）。33通貨×33通貨の2つの通貨の行の全組（自分の印 × 他の通貨の印・12,164件）で、強い印は隠す・弱い印は自分の印が同じ行にあれば隠さないの食い違いが0
- **翻訳タブの入口の試験は、画面が実際に使う `extractConfidentPriceCandidates` と、写真翻訳の段落分けが使う `extractPriceCandidates` の両方で**行う
- **N-1（翻訳タブは変更前より悪くしない）**：33通貨の自分の印 × 弱い印（33コード・小文字・`baht`・`NTD`・`元`・`Ft`・`RM`・`Rs`・`kr`・`Rp`・`Kč`・`zł`）× 並びの形7つ × 数3つの94,668組のうち、旧の検査（`oldMarkers` の写し）が隠していた35,637組は、翻訳タブの2つの入口とも空（旧が隠したのに新が出す組 0。**この 0 は、数字に接した `元` の形で数えた値**〈数字に接していない `元`〔人民元など語の中〕は印にならず、旧が隠した行を新が出す。§8 の残り〉）。「旧と同じに隠す形」19行・「新のまま出す形」16行の表。品書きの見本×7通貨の「旧は隠して新が出す」14行は、翻訳タブの厳しさでも同じ14行。メインカメラ・スマートカメラは `49437da` と1件も変わらない（静的：`index.tsx`・`SmartCameraLayer.tsx` が厳しさを渡さない）
- **コードが数字に付いた形**（`USD12.50`・`12.50USD`・`EUR12` など18行）：今は価格の解析が取らないので無害。3つの入口の出力が空であることを固定する（後で解析を変えた時に漏れが分かる）
- **スマートカメラ・カメラ翻訳の行の外し（U1b-1）**：`Pasta €12.50`（y 0.45）と `$9.99`（y 0.51）で `PRICE 9.99` の品名が `Pasta €12.50` にならない・7通貨×3,000枚（21,000枚）のランダムな画面で、品名・説明・翻訳の対象に「他の通貨の印のある行にしか無い語」が0

### 6-8. メモの組（第2版で足した。U4）

- `memoSourceGroups` の §4-3 の例・legacy の7通貨（全行1組・JPY は `[]`）・要否が偽の組（`[]`）・訳元が null の行がどの組にも入らない・行の番号が元の並び
- 配線の静的な検査：組を `for … of` で1つずつ `await` する（`Promise.all` が無い）・組ごとに世代を確かめる・訳元の無い行は `translationStatus: 'idle'`

---

## 7. Human の判断が要る点

| ID | 判断 | 選択肢 | 推奨 | 止まるもの | 止まらないもの |
|---|---|---|---|---|---|
| H-GX09-1 | 日本語の利用者の EUR の旅行の訳元を `en` のままにするか | ①`en` のまま（不変条件どおり）②新しい規則の `fr` へ（フランス語の値札が正しく訳される見込み・ドイツ・イタリアでは逆に悪くなる・今の利用者の訳が変わる） | ①（U8 の利用者の選択で補う） | ②を選んだ時だけ：`LEGACY_JA_SOURCE.EUR` を外す小さい単位 | すべて |
| H-GX09-2（第2版で書き直した） | **`SHOW_MULTILINGUAL_UI` を true にする時に、旅行ごとの「現地の言語」の選択（U8）を採るか**。U8 は実装をフラグの後ろで先に進め、公開の判断の時に決める | ①採る（kv に言語コードだけ・DB は変えない・画面に選択と案内が1つずつ増える）②採らない＝**その時は `SHOW_MULTILINGUAL_UI` を true にしない**（U8 が無いと、表示言語が現地の言語の1つの14組で別の現地の言語の行を落とし、76組で推定の訳元のまま直す手段が翻訳タブにしか無い。§2-3） | ① | `SHOW_MULTILINGUAL_UI` を true にすること（U8 を採るまで） | U1〜U8 の実装（U8 もフラグの後ろで実装してよい） |
| H-GX09-4 | 端末内の言語の自動判定（NaturalLanguage をネイティブで呼ぶ）を将来入れるか | ①入れる（ネイティブの関数の追加・実機の評価）②入れない | 実機の評価の後に決める | なし（本線は表＋選択） | すべて |
| H-GX09-5 | 通貨→現地の言語の表（§4-1）の値 | AI の推定のままでよいか・見直すか | 推定のまま進め、実機と利用者の声で直す（表は1か所・テストが網羅を固定） | なし | すべて |
| H-GX06（既存） | GX-10 の実装の承認 | − | GX-10 設計のとおり | U9 | U1〜U8 |
| HX（既存） | `SHOW_MULTILINGUAL_UI` を true にする時期 | − | GX-08・GX-12 の後（`feature-flags.ts:46-49`）。**第2版で条件を1つ足した：U8 が入っていること（H-GX09-2）** | 表示 ja 以外の利用者に U4〜U6・U8 が届く時期 | 実装・テスト |

**報告の項目（AI が決めた。Human の判断を待たずに進めるが、知らせる物。第2版で分けた）**

| ID | 中身 | 誰に何が起きるか | AI の決めの理由 | 戻し方 |
|---|---|---|---|---|
| R-GX09-1（重大1） | U1b で、値札の行に旅行の L ではありえない通貨の印がある時、換算の額と**メインカメラの価格の候補**を出さない | **今の ja×円の利用者も**：KRW の旅行で `¥1,280` に出ていた「約¥141」・国内（JPY）の旅行で `US$ 1,200` が ¥1,200 の候補に出ていた物などが**出なくなる**。翻訳タブで `HK$`・`S$`・`CHF 12.50` などの行の額も出なくなる。押して誤った額を保存することが無くなる | 誤った通貨の額を表示・保存するより出さない方が安全（INV-GX09-06）。保存の入口に同じ取り違えがあることを今のコードで確かめた（§1-5b） | U1b の commit だけを戻す（U1 と分けてある） |
| R-GX09-2 | 2つの通貨の行（`₩12,000 ($9)`・`¥1,100 (US$7.50)`）は行ごと出さない | スマートカメラ・メインカメラの候補で、その行の**正しい L の額も**出なくなる（見本8行すべて）。翻訳タブは今も同じ。利用者は手で打てる | 行の中のどの数字がどの印の物かを決める仕組みが今は無く、誤った額を候補に出す危険の方が重い | 別案：保存の候補にだけ「別の通貨の印に接する数字だけを消す」を足す小さい単位（§2-4 の退けた案⑤）。実機で2つの通貨の値札が多いと分かった時に Human が選ぶ |
| R-GX09-3（旧 H-GX09-3） | 表示言語の端末内の翻訳が無い時は英語へ切り替え、1行の案内を出す。英語も無ければ訳さない | 表示 ja 以外の利用者（フラグの後ろ） | 訳が全く出ないより役に立つ | `resolveTranslationTarget` の ④ を外す |
| R-GX09-4（小1） | レート＝Infinity の時、スマートカメラの「約¥0」を「レート未設定」にする | 入力では作れない値なので、実際の利用者には起きない見込み | 「約¥0」は誤った額 | − |
| R-GX09-5 | 翻訳タブで、数字に接していない「元」「円」「원」「บาท」の語を通貨の印とみなさない | 今は「地元 $90」（USD の旅行）・「元祖 김밥 3,000원」（KRW の旅行）の額が消えていたのが出る（見本の品書き39行×7通貨で14行） | メインカメラの候補で「元祖ラーメン 980円」の 980 を消さないため（全部の入口が同じ関数を通る） | − |
| R-GX09-6（実装の検品 U1b-2・発注者の決め） | **語と衝突しやすい弱い印は、同じ行に自分の通貨の印が数字に接してあれば印とみなさない**。強い印は自分の印があっても行ごと隠す | USD の旅行の `6 Ft HDMI Cable $12.99`・`TRY 2 FOR $5`、JPY の旅行の `元 1,000円`・`免税 ¥1,280 (USD 8.50)` などが今までどおり出る（`TRY 2 FOR $5` はメインカメラ・スマートカメラでは今も出ていた）。自分の印と弱い印が並ぶ2つの通貨の値札（`CAD 15 / $12`・`$12 (EUR 11.50)`）は弱い印の側の数字も候補に出る（今公開中と同じ。**メインカメラの候補とスマートカメラ**）。**翻訳タブ（カメラ翻訳・写真翻訳）は変更前より悪くしない**：旧が見ていた弱い印（7通貨のコード・`NTD`・`baht`・数字に接した `元`）は自分の印があっても行ごと隠す（N-1。`元 1,000円`・`免税 ¥1,280 (USD 8.50)`・`baht bowl $9` も翻訳タブでは隠れたまま） | 隠れるのは誤った額でなく正しい候補の方が今の利用者には痛い（誤りが出ない代わりに候補が消える）。強い印は普通の語と衝突しないので、2つの通貨の行の危険の方を重くみる | 印の表の強さ（`PRICE_MARKER_ADJACENT` の3つ目・`lineCurrencyMarkers` の `weak`）を変える。`lineHasForeignCurrencyMarker` の弱い印の分岐を外せば U1b の最初の版に戻る。翻訳タブの厳しさは `TRANSLATION_TAB_MARKER_OPTIONS` を `{}` にすれば外せる |
| R-GX09-7（実装の検品 U1b-1・発注者の決め） | スマートカメラ・カメラ翻訳で、他の通貨の印のある行は、価格の行にも、近くの価格の品名の候補にも、翻訳の対象にもしない（組み立てる前に外す） | `Pasta €12.50` の隣の `$9.99` の品名が `Pasta €12.50` になって端末内の翻訳へ送られることが無くなる。旅行の通貨が USD でない時、`Price in USD` のような見出しは訳されない。空いた枠に別の行が入ることがある | 別の品の名前に別の値段を付けて見せることと、外へ送る文を増やすことを止める | `excludeForeignCurrencyLines` を通さない形に戻す（層の2か所） |

AI が決めた物（理由は §2）：訳先＝表示言語と端末の識別子の写し（D1）・訳元の規則と legacy の例外の範囲・自分の言語の文字種は訳さない（D2）・要否の規則と OCR の条件（D3）・換算の門と「読めない H は出さない」・値札の通貨の印（D4）・文言の形と言語の名前・原因ごとの「対応していません」（D5）・AI の自分の言語の写しと null の時の止め方（D6）。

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
| 端末の識別子の形（第2版） | `zh-TW` が返ることは実機で記録済み | **地域の無い `zh` が簡体の意味か**（§4-2 の表は推定で簡体に写す）・`zh-HK`・`zh-MO`・`zh-SG`・`pt-PT` が一覧に出るか・訳元に `zh-Hant`（アプリのコード）を渡した時に端末が受けるか（今は受けて `zh-TW` に正規化している見込み） |
| メモの訳元ごとの順の送信（第2版） | ネイティブの窓口は設定を1つ持ち、組を切り替えると `invalidate()` で走り直す作り（`index.tsx:580-587` の注記） | 1回の OCR の結果で2つ以上の組（例：ja→en と ko→en）を順に送った時に、2つ目以降が「翻訳中…」で止まらないか |
| 2つの通貨の値札（第2版） | 2つの通貨の行は行ごと出さない（R-GX09-2） | 実際の旅先（免税店・観光地）でどれほど多いか |
| 実装の検品の後に残る点（1か所にまとめる） | ①印と数字が別の行に分かれる値札（下の行）②通貨の表に無い印（`C$`・`MOP`・`Fr`・`B`・`p`）は印として見ない ③コードが数字に付いた形（`USD12.50`・`12.50USD`）は今は価格の解析が取らないので無害（3つの入口の出力が空であることをテストで固定）④自分の印と弱い印が並ぶ2つの通貨の値札（`CAD 15 / $12`・`TRY 250 ($8)`・`$12 (EUR 11.50)`）は、**メインカメラの候補とスマートカメラ**で弱い印の側の数字も候補に出る（今公開中と同じ）。翻訳タブは旧の集合（7通貨のコード・`NTD`・`baht`・数字に接した `元`）を行のどこでも印として扱うので出ない（N-1）。旧が見ていなかった弱い印（`CAD 15 / $12`・`TRY 250 ($8)` など）は翻訳タブでも出る（今公開中と同じ）⑤読めない `target_currency`（`'XYZ'` など。画面からは作れない値）の旅行は、換算を出さなくなる（`4f42394` は円として出していた）⑥旅行の通貨が USD でない時、`Price in USD` のような見出しはスマートカメラ・カメラ翻訳で訳されない（R-GX09-7）⑦**数字に接していない `元` の語**（`USD:8.50 (人民元) / $12`）：旧の翻訳タブは `元` が行のどこにあっても隠したが、新は印にならないので `[8.5, 12]` を出す（受け入れる。数字に接した `元`〔`8.50 元`〕は旧と同じに隠す） | ①〜⑦は設計どおりの範囲。実際の旅先でどれほど起きるかは実機・利用者の声で |
| 印と数字が別の行に分かれる値札（第2版） | U1b の検査は OCR の1行の中だけ。印だけの行の下の数字の行は L の額とみなす（INV-GX09-06 の範囲の限り） | Vision OCR が `US$ 1,200` のような値札を2行に分けることがどれほどあるか（大きい通貨の記号と小さい数字など） |
| 通貨の印とみなさない語（第2版） | 見本の品書き39行で候補の差0 | 実際の品書き・看板で、数字に接した「元」（「3元」以外の使い方）・`Rs`・`kr`・26通貨のコードが通貨以外の意味で出ることがどれほどあるか |
| 文字種の判定の限り（U2 の検品の後に足した。U2 の core で確かめた事実） | ①`detectLineScript` は、**中黒（U+30FB）・長音符（U+30FC）・半角の長音符（U+FF70）だけではかなの行にしない**（韓国語の `김밥・라면`・台湾の `牛肉麵・水餃` を日本語として訳元に誤らない。かなの文字が1つ以上ある行だけ kana。今の `detectDominantScript` は legacy のため変えず、この3文字だけで kana にする）②数字だけの行は、アラビア・インドの数字（U+0660 台・U+0966 台）なら `arabic`・`devanagari` の行になり、`ar`・`hi` を訳元にしうる（OCR がまだ読まない文字種なので、今は効かない）③全角のラテン文字（`Ａ`）と声調記号などの結合記号（U+0300 台）だけの行は `none`（訳さない）④`×`（U+00D7）と `÷`（U+00F7）はラテン文字の範囲（U+00C0–024F）に入る（記号だけの行 `×2` は latin になる）⑤**「自分の言語の看板を別の言語として訳す」組は 0 にできない**：同じ文字種の言語は文字から区別できない。訳先がその文字種を使い、現地の言語には入らない組で、その文字種の行に訳元が付く組が、OCR が読む文字種で **234 件**（読まない文字種を入れて 242 件。検品者の数えた 235 件と1件違うのは数え方による）。例：表示 fr × USD の `CHEESE` は en として訳す（フランス語かもしれない）。設計上の限界で、U8 の「現地の言語を選ぶ」で選んだ言語の行だけは決まる | ①〜④は上のとおり確かめ済み（`translation-plan-core.test.mjs`）。⑤は実際の旅先で、利用者の言語の看板（同じ文字種の別の言語）がどれほど多いか |

**実機確認の項目の案（`TEST_CHECKLIST.md` に足す案。Human が行う）**

1. 開発版の「翻訳PoC」画面（`translation-poc.tsx:218-220`）で `supportedLanguages` を書き出し、13言語と §4-1 の言語がどの識別子で入っているかを記録する（iOS の版ごと）
2. 表示言語を en・ko・pt・id に切り替え（開発版のプレビュー）、USD の旅行でスマートカメラの訳が表示言語で出る・初めての組でダウンロードの案内が出る
3. 基準通貨 USD・現地 JPY の旅行（訪日）：スマートカメラが「翻訳・USD換算」で出て、¥1,000 の値札に USD の額が出る。翻訳タブの写真翻訳・カメラ翻訳にも USD の額とレートの行が出る
4. 基準通貨 GBP・現地 USD・表示 en：スマートカメラが「USD…」ではなく「GBP換算」だけ（翻訳の行が出ない）
5. 表示 ja・基準通貨 JPY・現地 USD／EUR／KRW／TWD／THB／JPY：スマートカメラ・メモの訳・翻訳タブの初期値・価格の「約¥」が更新の前の版と同じ（並べて比べる）
6. 英語の文を `fr` の訳元で訳した時の見え方（§2-2 の弱い所）
7. レート未設定の H≠JPY の旅行で「レート未設定」が出て額が出ない
8. Pro+ の AI 翻訳：表示 en で「English → 日本語」「日本語 → English」が送れる（模擬の中継と、DEV の中継）。表示 pt で案内が出て、**テキストも音声も**送らない
9. （第2版）実機確認 1 の一覧で、`zh`・`zh-TW`・`zh-HK`・`zh-CN`・`pt`・`pt-BR` のどれが出るかを記録し、表示 zh-Hans・zh-Hant・pt の訳先が §4-2 の表のとおりになる（簡体の利用者に繁体で出ない）
10. （第2版）表示 en・L＝JPY の旅行で、かな・漢字と韓国語が混ざる値札のメモ候補を読み、ja→en と ko→en の2つの組が両方とも訳される（「翻訳中…」で止まらない）
11. （第2版・U1b）KRW の旅行で `¥1,280` の値札、国内（JPY）の旅行で `US$ 12.00` の値札を読み、スマートカメラに換算が出ず、メインカメラの候補にも出ない。`₩12,000` だけの値札は今どおり出る
12. （第2版・U1b）2つの通貨の値札（`¥1,100 (US$7.50)` など）で、候補が出ず「読み取れなかった」の案内と手入力が出る
13. （第2版・U1b）通貨の記号と数字の大きさが違う値札（記号だけ小さい・別の行に見える物）を国内（JPY）の旅行で読み、開発版の OCR の行のログ（`[OCR Lines]`・`index.tsx:627`）で記号と数字が同じ行か別の行かを記録する（別の行なら INV-GX09-06 の範囲の外で、候補に出る）

---

## 9. GX-09 の範囲と単位の対応

| GX-09 の範囲 | 満たす単位 | 後回しにする物（理由） |
|---|---|---|
| 翻訳先＝表示言語 | U2（`resolveTranslationTarget`）・U3・U4（スマートカメラ・メモ・翻訳タブの初期値）・U6（読み上げ・識別子）・U7（AI の自分の言語） | AI の任意の組・pt・id は U9（中継の GX-10 と H-GX06 の承認が先） |
| 基準通貨が円でない旅行 | **U1**（換算の表示・文言・レートの行・訪日の旅行者の換算）・**U1b**（値札の通貨の印。U1 で新しく出る換算を正しい通貨の額だけにする。続けて入れる） | 26通貨の値札の換算は GX-19（W-20）で価格が読めるようになった時に自動で出る（GX-09 の追加の作業は無い。印の表は U1b で33通貨を知っている）。v8 の自動のレートは、`resolveTripRate` を画面へつなぐ単位で両画面を同時に替える |
| 「円の旅行なら翻訳不要」の一般化 | U2（規則・OCR が読む文字種・自分の言語の文字種）・U4（スマートカメラ・メモ〈行ごとの訳元〉・翻訳タブへの配線）・U5（言語の名前・旧い表の片付け）・**U8（現地の言語の選択。`SHOW_MULTILINGUAL_UI` を true にする前に必ず入れる）** | 端末内の言語の自動判定は H-GX09-4。アラビア文字・漢字（26通貨）などの行の OCR は GX-19（OCR の言語の表に足せば要否が自動で真になる） |
| スマートカメラの訳先 | U4（訳先・出す条件・形・端末の識別子）・U1（換算の文言）・U4（換算だけの文言） | − |

要求から削った物は無い。後回しの物は上の理由のとおり（外の単位・Human の判断・実機の評価を待つ物）。

---

## 10. 改訂の記録

冒頭の「版と改訂の記録」に書いた（第2版から冒頭へ移した）。

| 版 | 日付 | 内容 |
|---|---|---|
| 第1版 | 2026-12-03 | 初版（HEAD `9fbd68f` を読んで作成。コード・辞書・テストは変えていない） |
| 第2版 | 2026-12-03 | 独立検品の指摘（重大3・中4・小6・§7）を直した。冒頭の表のとおり。コード・辞書・テストは変えていない（全組の流し直しと U1b の試作は repo の外の作業場所で行った） |
| 追記 | 2026-12-27 | §2-8（行く国・地域からの候補）を足し、INV-GX09-07b と §2-3 を合わせた（実装あり） |
