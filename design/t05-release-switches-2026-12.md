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
| 2. Pro+（AI なし） | `SHOW_PRO_PLUS` | Pro+ の商品が App Store Connect と RevenueCat に在る（T02〜T04・H-R4）／購入・復元・失効の Sandbox（T10・#88）／価格（PP-17）／Pro+ の各画面の実機／画面の構成（H-X05）／**リマインダーの通知の予約（W-16b）が入っている事**（画面に「次に鳴る」と出るが、今はまだ鳴らない） | 「記録はすべて端末内」などの文は、AI が無い間はそのまま正しい |
| 3. 為替の自動取得 | `FX_RELAY_URL` | 中継の本番（T07）／同意の画面の確認（GX-14 の 4 点）／実機 #150〜#162・#203 | プライバシーポリシー・App Privacy・FAQ の「通信」の箇条 |
| 4. AI テキスト翻訳 | `AI_GATEWAY_URL` | 中継の本番・予算・停止スイッチ（T07・T27）／**審査の購入（Sandbox）を受ける設定**（T18 §3）／訳の質（T25）／利用枠（H-X09）／18 歳未満の扱い（T23）／地域の制限（T48・#133） | 「端末内」の言い切り・プライバシーポリシー・App Privacy・審査メモの AI の段落 |
| 5. 旅程の読み取り | `SHOW_ITINERARY_IMPORT` | 4 が済み／中継の `services.itinerary`／同意の文の法務の確認（H-R6・H-C2）／実機 #181〜#185 | 比較表の行 |
| 6. AI の相談 | `SHOW_AI_ASSISTANT` | 4 が済み／中継の `services.assistant`／実機 #197〜#201 | 比較表の行 |
| 7. AI の会話 | `AI_CONVERSATION_READY` | 4 が済み／端末の中の音声の認識の言語の確認／同意の文と版（音声）／実機 #195 | 同意の文の「準備中」・比較表 |

- **1 と 2 は順を入れ替えてよい**（互いに頼らない）。3 と 4 は中継の本番が要るので後になる
- **未完成の入口は公開版に出さない**（H-R2・決定済み）。今の作りは、2 を 4 より先に開けると、Pro+ のホーム・プランの比較・設定に「準備中」の AI の行が残る。**2 を開ける前に、公開用の Build では動かない機能の行を出さない形へ直す**（T09。開発と検証用の Build では今のまま見せる）
- 値札の通貨（`OPEN_SPEC_CURRENCIES`）は、どの段とも別に、検品と実機の結果で 1 通貨ずつ開ける

## 3. 開ける時の手順（1 段ごと）

1. 設定を 1 つ変えた commit を作る（ほかの直しを混ぜない）。同じ commit で決めの表 `scripts/release/release-scope.json` の値も直し、Human の承認を取り直す（Build の前に commit・push。提出の前の検査は Build の commit の中身を読む。`RELEASE_PREP.md` §3-1）
   拡張（ウィジェット・共有の拡張・Watch・App Clip）を有効にする時は、同じ表の `allowedExtensions` にその bundle ID を足す（`check-ipa` が過不足を見る。承認は取り直し）
2. `npm test`。**設定を開けると落ちる試験が在る**：「端末内だけ」などの文が事実と合わなくなると知らせる試験・2 つの設定の組の試験・写しの試験。落ちた試験は消さず、文や写しを直す

   公開の値に変えると落ちる試験（2026-12-24 に写しで値を変え、設定に関わる試験の 45 ファイルを流して確かめた。全体の試験は流していない）：

   | 開ける物 | 落ちる試験 | 直し方 |
   |---|---|---|
   | Pro+（`SHOW_PRO_PLUS`） | `src/i18n/gx07g-screens.test.mjs` | 保存と通信の 4 つの文を事実に合わせて 13 言語で直し、試験の `SHOW_PRO_PLUS = false` の行を直す |
   | | `src/i18n/region-format.test.mjs`・`src/lib/proplus/proplus-entry.test.mjs` | 「公開フラグは false」を固定している行を新しい値にする |
   | 為替（`FX_RELAY_URL`） | `src/config/fx.test.mjs`・`src/hooks/use-fx-wiring-w10b.test.mjs`・`src/lib/fx/fx-static-w09.test.mjs` | 「URL は空」を固定している行を、決めた URL にする |
   | | `src/lib/fx/fx-source-w09.test.mjs`（2 件） | 同上。「URL が空なら通信しない」の試験は、空の URL を明示して渡す形にして残す |
   | | `src/i18n/gx07g-screens.test.mjs` | 「外部と通信する機能」の文に為替を足し（13 言語）、試験の行を直す |
   | 多言語（`SHOW_MULTILINGUAL_UI`・写し・`SHOW_REGIONAL_FORMATS`） | `src/i18n/region-format.test.mjs`・`src/i18n/device-number-format.test.mjs`・`src/utils/rate-check-core.test.mjs` | 「公開フラグは false」を固定している行を新しい値にする |
   | | `src/lib/csv-export-i18n.test.mjs` | 「本番の表示言語は常に ja」が前提の試験。CSV の互換（H-GX12）をどうするかを確かめてから直す |

3. 全体の試験・型・lint（基準 19）
4. Build（Human の GO）→ 表の実機の項目 → 結果を `TEST_CHECKLIST.md` へ
5. 前の版からの更新で、記録・旅行・写真が残る事を実機で見る
6. ストアの文・審査メモ・プライバシーポリシー・App Privacy が、開けた物と合う事を見る（T09・T12・T13・T14・T18）

## 4. 戻し方

| 設定 | 戻すと |
|---|---|
| Pro+・多言語・書式・旅程・相談・会話 | 設定を閉じた版を出し直す（審査が要る）。保存したデータは消えない。Pro+ を買った人が居る時は、閉じると使えなくなるので**閉じない**（中の機能だけを止める） |
| AI（翻訳・旅程・相談） | **中継の停止スイッチで、アプリを出し直さずに止められる**（T27） |
| 為替の自動取得 | 今は中継の側の停止だけ（アプリは手動のレートで動き続ける）。環境ごとの停止は H-X34 の残り |

## 5. 決めてもらう事（どれも前からの未決。新しい物は無い）

H-X05（画面の構成）・H-X08（母語話者の確認の範囲）・H-X09（利用枠）・H-X12（通貨の決め）・H-R4（商品の登録）・H-R6（文書と素材）・H-C2（未成年と AI の同意の文の法務の確認）・審査の購入を中継が受けるか（中継の運用の手順書 D10）
