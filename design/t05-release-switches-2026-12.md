# T05 公開の設定を開ける順と、開ける前に要る事（2026-12-24・案）

完成した機能から順に入口を出し、**未完成の入口は出さない**ための表。今の公開用の設定では、Pro+・AI・多言語・為替の自動取得は全部閉じている。**設定を開けるのは Human の決定**（索引 §1 D10）。この文書は、何を・どの順で・何を確かめてから開けるかだけを決める。

## 1. 今の設定（公開用の Build）

| 設定 | 場所 | 今 | 開けると出る物 |
|---|---|---|---|
| `SHOW_PRO_PLUS` | `src/config/feature-flags.ts` | 閉 | 設定の「Pro+」の節と、Pro+ の全部の画面・3 プランの比較と購入 |
| `AI_GATEWAY_URL` | `src/config/ai-gateway.ts` | 空 | AI テキスト翻訳（空の間は「準備中」）。旅程・相談も、ここが空なら動かない |
| `SHOW_ITINERARY_IMPORT` | `feature-flags.ts` | 閉 | 旅程の読み取り（中継の `services.itinerary` も要る） |
| `SHOW_AI_ASSISTANT` | `feature-flags.ts` | 閉 | AI の相談と「AI で提案」（中継の `services.assistant` も要る） |
| `AI_CONVERSATION_READY` | `ai-gateway.ts` | 閉 | AI 音声翻訳の会話 |
| `AI_VOICE_CAPTURE_READY` | `ai-gateway.ts` | 閉 | どの画面も使わない。**開けない** |
| `SHOW_MULTILINGUAL_UI` ＋ 写しの `multilingual-ui-flag.json` | `src/config/` | 閉 | 13 言語の画面・小数点が「,」の入力・権限の文の 13 言語 |
| `SHOW_REGIONAL_FORMATS` | `feature-flags.ts` | 閉 | 地域の数・日付・週の書式。**上と必ず同じ値**（試験が守る） |
| `FX_RELAY_URL` | `src/config/fx.ts` | 空 | 為替の自動取得（Pro 以上） |
| `OPEN_SPEC_CURRENCIES` | `src/utils/price-reading-spec.ts` | 一部 | 値札の読み取りの通貨 |
| `SHOW_PRO` | `feature-flags.ts` | 開 | （公開中） |

開発の Build と検証用の Build（`testflight-proplus-qa`）では、上が閉じていても入口が出る。**検証用の Build を審査に出さない**（T32）。

## 2. 開ける順（案）

前の段が済んでいなくても、後の段の準備は進めてよい。**開けるのは、上から 1 段ずつ**。1 段ごとに Build を作り、実機で確かめる。

| 段 | 開ける設定 | 開ける前に要る事 | 一緒に直す物 |
|---|---|---|---|
| 1. 多言語と書式 | `SHOW_MULTILINGUAL_UI`・写し・`SHOW_REGIONAL_FORMATS`（同時） | 実機 #106・#114・#117〜#120・#132・#142・#149（手順は `gx12-language-qa-2026-12.md`）／母語話者の確認の範囲（H-X08）／通貨の決めの確認（H-X12） | アプリ名（T49）・ストアの文 |
| 2. Pro+（AI なし） | `SHOW_PRO_PLUS` | Pro+ の商品が App Store Connect と RevenueCat に在る（T02〜T04・H-R4）／購入・復元・失効の Sandbox（T10・#88）／価格（PP-17）／Pro+ の各画面の実機／画面の構成（H-X05）／**リマインダーの通知の予約（W-16b）が入っている事**（部品は 2026-12-27 に入った。次の組み立てから動く。実機で鳴る事は未確認） | 「記録はすべて端末内」などの文は、AI が無い間はそのまま正しい。料金の FAQ・「通信」の箇条・現在のプランの表示は直す（下の「文の行ごとの一覧」） |
| 3. 為替の自動取得 | `FX_RELAY_URL` | HX-1＝DB 版 8 の守り（`src/components/db-provider.native.tsx` の `HX-1-GUARD`）を外す（残っていると公開前の検査が止める）／中継の本番（T07）／同意の画面の確認（GX-14 の 4 点）／実機 #150〜#162・#203 | プライバシーポリシー・App Privacy・FAQ の「通信」の箇条・レートと料金の FAQ・購入画面の「含まれる機能」（下の「文の行ごとの一覧」） |
| 4. AI テキスト翻訳 | `AI_GATEWAY_URL` | 中継の本番・予算・停止スイッチ（T07・T27）／**審査の購入（Sandbox）を受ける設定**（T18 §3）／訳の質（T25）／利用枠（H-X09）／18 歳未満の扱い（T23）／地域の制限（T48・#133） | 「端末内」の言い切り・プライバシーポリシー・App Privacy・審査メモの AI の段落 |
| 5. 旅程の読み取り | `SHOW_ITINERARY_IMPORT` | 4 が済み／中継の `services.itinerary`／同意の文の法務の確認（H-R6・H-C2）／実機 #181〜#185 | 比較表の行 |
| 6. AI の相談 | `SHOW_AI_ASSISTANT` | 4 が済み／中継の `services.assistant`／実機 #197〜#201 | 比較表の行 |
| 7. AI の会話 | `AI_CONVERSATION_READY` | 4 が済み／端末の中の音声の認識の言語の確認／同意の文と版（音声）／実機 #195 | 同意の文の「準備中」・比較表 |

- **1 と 2 は順を入れ替えてよい**（互いに頼らない）。3 と 4 は中継の本番が要るので後になる
- **未完成の入口は公開版に出さない**（H-R2・決定済み）。今の作りは、2 を 4 より先に開けると、Pro+ のホーム・プランの比較・設定に「準備中」の AI の行が残る。**2 を開ける前に、公開用の Build では動かない機能の行を出さない形へ直す**（T09。開発と検証用の Build では今のまま見せる）
- 値札の通貨（`OPEN_SPEC_CURRENCIES`）は、どの段とも別に、検品と実機の結果で 1 通貨ずつ開ける

### 文の行ごとの一覧（開ける commit で一緒に直す）

今の設定（全部閉）では今の文のままでよい。**辞書と画面はまだ変えていない**。13 言語の案は `design/fx-release-copy-2026-12.md`（印はその中の見出し）。`ja.ts` の文はキーの名前で指す（行の番号は使わない。ほかのファイルの行の番号は 2026-12-25 の時点）。

| 開ける設定 | 鍵・ファイルと行 | 今の文（ja） | 直した後の案 |
|---|---|---|---|
| `FX_RELAY_URL` | `help.faq.rate.a`（`src/app/help.tsx:37`） | 旅行ごとに手入力したレートで換算します。… | 付録の `rate` |
| `FX_RELAY_URL` | `help.faq.network.a` | 為替の取得の行が無い | 付録の `net`。行が 8→9 になるので試験の行数も直す |
| `FX_RELAY_URL` | `help.faq.plans.a`（`help.tsx:39`） | 為替の自動取得が無い | 付録の `plansFx`（Pro+ も開いていれば `plansBoth`） |
| `FX_RELAY_URL` | 購入画面の `INCLUDED`（`src/app/purchase-confirm.tsx:40-46`） | 為替の行が無い（コメントの「未実装」も直す） | `{ labelKey: 'fx.settings.title', valueKey: 'plan.value.available' }` を足す |
| `FX_RELAY_URL` | 購入の完了 `UNLOCKED`（`src/app/purchase-complete.tsx:11-16`）・`purchaseComplete.body` | 為替が無い | 同じ項目を足す。本文に足すかは Human |
| `FX_RELAY_URL` | Pro の紹介 `FEATURES`（`src/app/pro.tsx`）・比較表 `ROWS`（`src/app/pro-features.tsx`）・Pro+ の比較表 `planComparison`（`src/lib/proplus/proplus-purchase-core.ts`） | 為替の行が無い | `fx.settings.title` の行（無料は —、Pro 以上は ○） |
| `FX_RELAY_URL` | `currentPlan.pro.body`・`bodyMonthly`・`bodyAnnual` | 保存無制限・複数の旅行を同時に管理、カテゴリー分析・CSV | 為替を足すかは Human（漏れで、誤りではない） |
| `FX_RELAY_URL` | `plan.scopeNote` | 高性能OCRなどのクラウド機能は、今回のProには含まれません。 | 通信する為替が Pro に入るので、紛らわしくないかを Human が確認 |
| `FX_RELAY_URL` が開で `SHOW_PRO_PLUS` が閉 | `fx.settings.periodicProPlusOnly`（`src/lib/fx/fx-screen-core.ts:894`） | 定期的な自動更新は Pro+ で使えます。 | 買えないプランの案内になる。Pro の人に出さない形へ直すか、段 2 を先に開ける |
| `SHOW_PRO_PLUS` | `help.faq.plans.q`・`.a` | 無料版とProの違いは？（Pro+ が無い） | 付録の `plansPlusQ`・`plansPlus` |
| `SHOW_PRO_PLUS` | `help.faq.network.a` | 地図・カレンダーの通信が無い | 案は未作成（どの通信が起きるかを確かめてから書く） |
| `SHOW_PRO_PLUS` | `proFeatures.lead`・`purchaseRestore.alert.restored.body` | 無料版とProの違い／Proが有効になりました。 | 復元の知らせは直り済み（Pro+ は `purchaseRestore.alert.restored.bodyProPlus`）。`proFeatures.lead`（Pro の比較の画面の題）に Pro+ を触れるかは Human（誤りではない） |
| `SHOW_PRO_PLUS` | `currentPlan.pro.*`・`pro.active.*`（`src/components/domain/CurrentPlanCard.tsx`・`src/app/pro.tsx`） | Proをご利用中／Proは有効です（Pro の説明） | **直り済み**：Pro+ の契約者には `currentPlan.proPlus.title`・`.body*`（本文は Pro+ の画面が開いている時だけ。閉じている間は Pro の本文）、`pro.active.proPlus.title` と `proplus.result.success.body` を出す |
| `AI_GATEWAY_URL` | `help.faq.data.a`・`.network.a` | 値札の文字認識や翻訳も端末上で処理します。／AI の通信の行が無い | AI 翻訳は入力した文を中継へ送る事を書く（案は未作成） |
| `SHOW_ITINERARY_IMPORT` | `help.faq.network.a`・`.data.a` | 旅程の読み取りの通信が無い | 貼り付けた文を中継へ送る事を足す（案は未作成） |
| `SHOW_AI_ASSISTANT` | `help.faq.data.a`・`help.faq.network.a`・`dataManagement.note.local.body` | 旅行・記録…開発元のサーバーへは送りません。 | `network.a` には相談の通信の行を足す。相談では題・名前・選んだメモ・未分類の記録のメモの 1 行目を送る（`proplus.assist.confirm.notSentRecords`）。言い切りを直す（案は未作成） |
| `SHOW_PRO_PLUS` | `purchaseRestore.body` | 同じ Apple ID で購入した Pro を復元できます。 | Pro+ の復元にも触れる（案は未作成） |
| `SHOW_PRO_PLUS` | `currentPlan.a11y.*` | 旅レートカメラ Pro。… | **直り済み**：Pro+ の契約者には `currentPlan.proPlus.a11y.withAction`・`.titleOnly` |
| `SHOW_PRO_PLUS` | `dataManagement.note.backup.body`・`.note.local.body`・`help.faq.data.a` | 旅行・履歴・写真（記録）の話だけ | 予定や場所も端末の中に保存し、アプリを削除すると失われる事が抜けている（案は未作成） |
| `SHOW_PRO_PLUS` | `proplus.avail.notRegistered` | Pro+は現在準備中です。… | 公開の後も、商品が読めないと「準備中」と出る。文を分ける（案は未作成） |
| `AI_GATEWAY_URL` | 付録の `plansPlus`（`help.faq.plans.a`） | — | AI を開ける前の範囲（地図・予定）の文。AI も開ける時は AI を足す（案は未作成） |
| `AI_GATEWAY_URL` | `aiTranslate.consent.body` | リアルタイム音声は準備中です。…通常の翻訳（翻訳タブ）は端末内で動き、送信しません。 | 音声の入口を隠した公開版でも「準備中」と出る。「送信しません」は、音声入力が Apple のサーバーで処理される事がある FAQ の文と食い違う（`src/lib/speech-recognition-service.ts:420-435`）。**同意の文なので、直すのは Human** |
| `AI_CONVERSATION_READY` | `aiTranslate.consent.body` | 同上 | 音声の送り先を書く。**同意の文なので、直すのは Human** |
| `AI_CONVERSATION_READY` | `aiTranslate.diff.ai` | 通信が必要で、回数の上限があります | 音声は残り時間の枠なので、回数と残り時間の両方に合う文へ直す（案は未作成） |
| `SHOW_ITINERARY_IMPORT`・`SHOW_AI_ASSISTANT` | Pro+ の比較表と機能の一覧（`src/lib/proplus/proplus-purchase-core.ts`） | 旅程の読み取り・相談の行が無い | 行を足す（案は未作成） |
| `FX_RELAY_URL` | `fx.state.fresh` | 最新です | 取得から 36 時間以内・レート日付が 5 日以内で出るので言い過ぎ。言い方を直す（案は未作成） |
| `FX_RELAY_URL` | `pro.hero.body`・`pro.active.body` | 保存件数の上限と複数の旅行だけ | 為替を足すかは Human（漏れで、誤りではない） |
| `SHOW_MULTILINGUAL_UI` | `help.step2.title`・`.body`・`appInfo.tagline` | 日本円で確認／円で見て | 基準通貨が円でない人に合わない（案は未作成） |

`help.`・`plan`・`purchase`・`settings`・`rate` の鍵には、通貨の拡張の印で事実と違ってくる文は見つからなかった（読んだ範囲）。`help.step2.*` の「日本円」は、基準通貨の選択が公開フラグの後ろに無いので、設定を開ける前から合わない可能性がある（実機では確かめていない）。

文の試験を置いていない設定（試験なし・理由）：`SHOW_PRO`（公開中で、直す文の行が無い）・`SHOW_REGIONAL_FORMATS`（書式だけで専用の文が無い。`SHOW_MULTILINGUAL_UI` と必ず同じ値なので、円の文は多言語の目印が見る）・`AI_VOICE_CAPTURE_READY`（開けない）・`OPEN_SPEC_CURRENCIES`（直す文の行が無い）。`AI_GATEWAY_URL` は「保存と通信の 4 つの文の根拠」の試験が閉を固定している。

## 3. 開ける時の手順（1 段ごと）

1. 設定を 1 つ変えた commit を作る（ほかの直しを混ぜない）。同じ commit で決めの表 `scripts/release/release-scope.json` の値も直し、Human の承認を取り直す（Build の前に commit・push。提出の前の検査は Build の commit の中身を読む。`RELEASE_PREP.md` §3-1）
   拡張（ウィジェット・共有の拡張・Watch・App Clip）を有効にする時は、同じ表の `allowedExtensions` にその bundle ID を足す（`check-ipa` が過不足を見る。承認は取り直し）
2. `npm test`。**設定を開けると落ちる試験が在る**：「端末内だけ」などの文が事実と合わなくなると知らせる試験・2 つの設定の組の試験・写しの試験。落ちた試験は消さず、文や写しを直す

   公開の値に変えると落ちる試験（2026-12-24 に写しで値を変え、設定に関わる試験の 45 ファイルを流して確かめた。全体の試験は流していない）：

   | 開ける物 | 落ちる試験 | 直し方 |
   |---|---|---|
   | Pro+（`SHOW_PRO_PLUS`） | `src/i18n/gx07g-screens.test.mjs` | 保存と通信の 4 つの文を事実に合わせて 13 言語で直し、試験の `SHOW_PRO_PLUS = false` の行を直す。「料金とレートの文と購入の画面の項目も直す」の試験も、料金の FAQ を直すまで落ちる |
   | | `src/i18n/region-format.test.mjs`・`src/lib/proplus/proplus-entry.test.mjs` | 「公開フラグは false」を固定している行を新しい値にする |
   | 相談・旅程・会話・多言語（`SHOW_AI_ASSISTANT`・`SHOW_ITINERARY_IMPORT`・`AI_CONVERSATION_READY`・`SHOW_MULTILINGUAL_UI`） | `src/i18n/gx07g-screens.test.mjs` | 上の「文の行ごとの一覧」の文（相談：FAQ の保存と通信・`dataManagement.note.local.body`／旅程：FAQ の保存と通信／会話：`aiTranslate.consent.body` の「準備中」／多言語：`help.step2.*`・`appInfo.tagline` の円）を直すと通る。目印の語で見るので、言い方を変えたら意味を確かめる。`help.faq.network.a` に行を足す時は、同じファイルの「行数 8」（と `slice(1, 7)`）と ja の固定も直す（`help.faq.data.a` の ja も固定されている） |
   | 為替（`FX_RELAY_URL`） | `src/config/fx.test.mjs`・`src/hooks/use-fx-wiring-w10b.test.mjs`・`src/lib/fx/fx-static-w09.test.mjs` | 「URL は空」を固定している行を、決めた URL にする |
   | | `src/lib/fx/fx-source-w09.test.mjs`（2 件） | 同上。「URL が空なら通信しない」の試験は、空の URL を明示して渡す形にして残す |
   | | `src/i18n/gx07g-screens.test.mjs` | 「外部と通信する機能」の文に為替を足し（13 言語）、試験の行を直す。「料金とレートの文と購入の画面の項目も直す」の試験（2026-12-25 追加）も落ちる（文と `INCLUDED`・`UNLOCKED` を直すと通る）。同じファイルの、ja の `help.faq.rate.a`・`plans.q`・`plans.a`・`network.a` を丸ごと固定した行、行数 8 と `slice(1, 7)`、閉の値を固定した行も同じ commit で直す |
   | 多言語（`SHOW_MULTILINGUAL_UI`・写し・`SHOW_REGIONAL_FORMATS`） | `src/i18n/region-format.test.mjs`・`src/i18n/device-number-format.test.mjs`・`src/utils/rate-check-core.test.mjs` | 「公開フラグは false」を固定している行を新しい値にする |
   | | `src/lib/csv-export-i18n.test.mjs` | 「本番の表示言語は常に ja」が前提の試験。CSV の互換（H-GX12）をどうするかを確かめてから直す |

3. 全体の試験・型・lint（基準 19）
4. Build（Human の GO）→ 表の実機の項目 → 結果を `TEST_CHECKLIST.md` へ
5. 前の版からの更新で、記録・旅行・写真が残る事を実機で見る
6. ストアの文・審査メモ・プライバシーポリシー・App Privacy が、開けた物と合う事を見る（T09・T12・T13・T14・T18）
7. AI の同意の版を上げる時は、中継を先に出す（中継の登録表が新しい版を知らない間は、最新のアプリも `consent_required` で断られる。`src/lib/ai/ai-consent.ts` の冒頭）

## 4. 戻し方

| 設定 | 戻すと |
|---|---|
| Pro+・多言語・書式・旅程・相談・会話 | 設定を閉じた版を出し直す（審査が要る）。保存したデータは消えない。Pro+ を買った人が居る時は、閉じると使えなくなるので**閉じない**（中の機能だけを止める） |
| AI（翻訳・旅程・相談） | **中継の停止スイッチで、アプリを出し直さずに止められる**（T27） |
| 為替の自動取得 | 今は中継の側の停止だけ（アプリは手動のレートで動き続ける）。環境ごとの停止は H-X34 の残り |

## 5. 決めてもらう事（どれも前からの未決。新しい物は無い）

H-X05（画面の構成）・H-X08（母語話者の確認の範囲）・H-X09（利用枠）・H-X12（通貨の決め）・H-R4（商品の登録）・H-R6（文書と素材）・H-C2（未成年と AI の同意の文の法務の確認）・審査の購入を中継が受けるか（中継の運用の手順書 D10）
