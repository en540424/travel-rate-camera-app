# AI_CONTEXT — 旅レートカメラ AI運用索引

このファイルは**索引**です。制約の内容そのものをここに複製せず、どの文書が正かだけを示します。
内容を確認したいときは、必ずリンク先の原本を読んでください。

## 最初に読むべき文書（この順）

1. `design/旅レートカメラ_実装引き継ぎ資料.md` — 最上位仕様（MVP範囲・Pro範囲・全画面仕様・designTokens・実装順序）
2. `.claude/design-sync-v2-plan.md` — 現行デザイン移行方針（v2トークン移行・触ってはいけないロジック一覧・ロールアウト計画）
3. このファイルの「絶対に勝手に触らないもの」「作業前に確認すること」

## 開発ブランチ

**今どの branch・どの commit が基準かは、Vault の索引 `旅レートカメラ_全正式仕様完成_Human決定の反映・全要求追跡索引_2026-12-03` の §0（現在地）だけが正**（ここに commit の番号を写さない。古くなるため）。2026-12-24 の形：

- 統合用＝`feat/next-integration`。新しい機能は 1 単位ずつ別の branch（worktree）で作り、独立検品に合格してから統合用へ入れる
- `feat/i18n-multicurrency`・`feat/fx-db-v8` は、統合用の元になった版。変異の検査が終わるまで動かさない
- main は公開済みの Build の版。取り込みは Human の判断（H-P12）

### 2026-11-28 の決め（経緯。上と食い違う所は上が正）

- **旅レートカメラの開発（Pro+・多言語・多通貨とも）は `feat/i18n-multicurrency` を基準にする**（H-GX01 の結果）。この branch は `feat/proplus-core-and-store-assets`（`bba5ccb`）の全 commit を含む直系の子孫で、merge は不要だった（Fable 5.2 の独立検証・blocker 0）
- `feat/proplus-core-and-store-assets` は **`bba5ccb` で凍結・保持**（削除しない・commit しない）。そこから作業を再開しない。もし誰かが commit した時は、`feat/i18n-multicurrency` から `integrate/proplus-i18n` を作って取り込む
- `integrate/build6-live-text-fix`（Build 9 の基準・`c83e392`）は保護。コードは内容として本 branch に含まれる（`a18afb9`）。Build 6〜9 の EAS・Submit・ASC の記録はその branch の `.claude/mvp-tasks.md` にだけあるので branch を残す
- Pro+ の作業と画面の多言語化（GX-07）は**同じ branch で直列**に行う（同じ画面ファイル・`src/i18n/ja-literals-baseline.json`・日本語を確かめるテストで衝突するため。2つの worktree で別々に進めない）
- 正本：Vault `旅レートカメラ_多言語多通貨海外展開_機能正本・実装追跡表_2026-11-28` §6（H-GX01）

## 領域別の正本

| 領域 | 正となる文書 |
|---|---|
| 最上位仕様（MVP/Pro/全画面） | `design/旅レートカメラ_実装引き継ぎ資料.md` |
| 現行デザイン移行方針 | `.claude/design-sync-v2-plan.md` |
| DB保護 | `.claude/agents/db-guardian.md` |
| リリース判断 | `.claude/agents/release-reviewer.md` |
| 実機QA | `TEST_CHECKLIST.md`（確認順の優先度は同ファイル「確認順の優先度（P0先行）」。項目番号は不変） |
| App Store提出文言・App Privacy・ASC入力値・スクショ設計 | Vault `AI-Workflow-System/07_project-kits/tabirate-camera/旅レートカメラ_AppStore提出パッケージ_2026-09-12.md`（**2026-09-12新設・コピペ可能な確定版**。旧`…提出文書セット_2026-09-11.md`／`_2026-07-07.md`はsuperseded） |
| repo側の技術設定（`app.json`／`eas.json`／credentials／環境変数／icon・splash・権限・production前提） | `RELEASE_PREP.md` |
| 現行デザイントークン（実コード） | `src/theme/tokens.ts` |
| 無料版上限・Pro回数（実コード） | `src/config/limits.ts`（現行値は `trips = 1` / `saves = 10`。2026-08-28のFree/Pro設計再整理でsavesを30→10へ変更済み。2026-09-11に`design/旅レートカメラ_実装引き継ぎ資料.md`・`.claude/design-sync-v2-plan.md`・`design-handoff/`各資料の記載も10へ整合済み。**数値は必ず`src/config/limits.ts`を正とする**）。**scope（2026-09-11 Human確定）：`saves`は「1つの旅行につき10件」（旅行ごと。端末全体ではない。判定は`getHistoryCountForTrip`）、`trips`は「同時に管理できる旅行1件」（非アーカイブ数で判定。アーカイブ後の新規作成・復元は同じ境界）。UI文言もこの表現へ整合済み**。**【2026-10-20 Human確定で更新】`trips`は「記録中の旅行1件」：無料版の記録対象は非アーカイブ旅行のうち使用中の1件（判定は`src/utils/trip-recording-core.ts`・`config/limits.ts`の`canSwitchTrip`／`isTripReadOnly`）。終了（アーカイブ）した旅行は何件でも残り閲覧できるが、無料版では再開不可（記録中が0件でも不可）・新規記録不可・許可は閲覧／記録の削除／候補⇔購入済みの切替のみ。無料版は記録対象から別の旅行へ切り替えられない（Proから戻って記録中の旅行が複数ある場合も、データは書き換えず使用中の1件だけを記録対象にし、他は閲覧のみ）。Proは複数の旅行を記録中のまま切り替えて記録・再開できる** |
| Free・Pro・Pro+の商品構成（方針・2026-11-04 Human決定） | Vault `AI-Workflow-System/07_project-kits/tabirate-camera/旅レートカメラ_ProPlus・高性能OCR・クラウド機能_構想設計書_v1.md` 冒頭（Human決定の正本）。調査結果・工程・未確定事項は同フォルダ `旅レートカメラ_Free-Pro-ProPlus_3プラン実現調査_2026-11-04.md`（判断材料）。**Pro+の中核はGPS買い物マップ・旅行スケジュール・AI翻訳（2026-11-04続報でHuman決定）。価格・利用枠・事業者・Freeの制限値は未確定で、実装はHuman承認後**（Tier基盤のみ例外として`feat/plan-tier-foundation`に実装済み・下行） |
| Pro+中核3機能の技術設計・原価制御（設計案・2026-11-04） | Vault `AI-Workflow-System/07_project-kits/tabirate-camera/旅レートカメラ_ProPlus中核3機能_技術設計・原価制御_2026-11-04.md`。音声の累計制御・サーバー中継・利用枠の主キー・地図の保存区分・カレンダー方式・収益試算・工程。**既存の端末内OCR・翻訳は変更しない。AI翻訳は別のサービス層として足す** |
| 契約プラン（free／pro／pro_plus）の判定（実コード・2026-11-04・`feat/plan-tier-foundation`・未Build） | `src/lib/plan-tier-core.ts`（純粋関数・テスト`plan-tier-core.test.mjs`）＋`src/lib/plan-tier.ts`。**「Pro以上か」を決める唯一の入口**で、store（`isPro`）・購入成否・復元結果の3か所が共有する。**例外（2026-12-02）：DEV旅レート（`com.estep.travelratecamera.dev`）の開発の Build だけ、`src/lib/dev-plan-override*.ts`（設定の「DEV版：プランの切り替え」）が機能の制限（`useIsPro`・`useHasTier`）を上書きする。`usePlanTier`・購入・復元・store・RevenueCat は本物の契約のまま。本番・preview・TestFlight では常に無効**。`pro_plus`はProを包含。`pro_plus`のEntitlement識別子は暫定・Dashboard未登録。**Pro+の価格・機能・商品・購入画面は含まない** |
| Pro+ 買い物マップ・旅行の予定・AI翻訳（実コード・2026-11-21・`feat/proplus-core-and-store-assets`→2026-11-28 から `feat/i18n-multicurrency`・未Build・フラグで非表示） | 純ロジック `src/lib/proplus/`（場所・予定・権利・データ操作）・`src/lib/ai/`（AI翻訳の入力検査・残量表示・エラー・音声セッション・中継の口）、画面 `src/app/proplus/`、公開フラグ `SHOW_PRO_PLUS`（false）・`DEV_PRO_PLUS_PREVIEW`（__DEV__）、中継URL `src/config/ai-gateway.ts`（null）。**保存は既存DBと別のJSONファイル**で、DB v8は `design/proplus-db-v8-draft.md`（下書き・未適用・H-P5） |
| Pro+ 実装状況・3プラン同時公開の残工程（2026-11-25・Human 正式決定で再開） | Vault `AI-Workflow-System/07_project-kits/tabirate-camera/旅レートカメラ_ProPlus実装状況再統合と3プラン同時公開の残工程_2026-11-25.md`（A〜F の判定・残工程・Work に任せる ASC/RevenueCat の作業・実機確認の準備・Build 9 との統合）。購入の判定は `src/lib/revenuecat-purchase-core.ts` の `resolveTierPurchaseOutcome`（目標のプラン）、プラン変更は `src/lib/plan-change-core.ts`、Pro+ の商品 ID・Offering は `src/config/revenuecat.ts`（**暫定・未登録**）、検証用ビルドは eas.json `testflight-proplus-qa`（審査に出さない）。**Build 9 は初回提出 Build ではない**。Pro+ のプラン画面（購入・アップグレード・復元・現在の契約）は `src/app/proplus/plans.tsx`、その判定は `src/lib/proplus/proplus-purchase-core.ts`（2026-11-25続き）。AI 中継の外部入口・サーバー側の RevenueCat 照会・原価制御 L3〜L5 は別repo `tabirate-ai-gateway`（`feat/cost-cap`・README「外部の入口」） |
| 3プラン初回公開の判定・Human 判断（2026-12-02・最新） | Vault `AI-Workflow-System/07_project-kits/tabirate-camera/旅レートカメラ_3プラン初回公開_準備状況・公開判定・Human判断_2026-12-02.md`（公開を阻む事項・AI翻訳の Human Required と費用・Pro+ の価格の試算・TEST_CHECKLIST の分類・提出素材の一覧と撮影計画・審査メモの案・E-NEXUS Guard）。**2026-12-02 時点で3プランの公開は可と判定していない** |
| Pro+ AI テキスト翻訳：品質の修正・事業者の交換に備えた構造・DEV の経路（2026-12-02 夜・**最新**） | Vault `AI-Workflow-System/07_project-kits/tabirate-camera/旅レートカメラ_ProPlus_AIテキスト翻訳_品質修正・事業者交換構造・DEV経路_2026-12-02.md`。中継 `feat/text-provider-claude-haiku`：共通の指示文 `src/provider/translation-prompt.mjs`（Q1 料理名を置き換えない・Q2 タイ語の語尾）・事業者の登録表 `src/provider/registry.mjs`（**Gemini は未採用**・採用と同意の版はコードでだけ変わる）・`x-ai-consent-version` の検査（`consent_required`）・理由の印 `text_unconfigured`／`GET /admin/v1/status` の `text_provider`・契約の試験 `test/provider-contract.test.mjs`・試験の道具の `--via-gateway`。アプリは `ai-gateway-client.ts` が同意の版（`AI_CONSENT_VERSION`＝2）を送る。**同意の版を上げる時は中継の登録表の `consent_versions` も変える**。タイ語の再試験は Human 待ち。公開は不可 |
| Pro+ AI テキスト翻訳：本物の Claude Haiku 5.5 の検証の準備・自動の全体予算・Console の上限との関係（2026-12-02） | Vault `AI-Workflow-System/07_project-kits/tabirate-camera/旅レートカメラ_ProPlus_AIテキスト翻訳_実API検証準備・自動予算・Console上限_2026-12-02.md`。**本物の API は事業者層だけで成功7件**（2026-12-02 Human の PC：中継 `scripts/run-text-provider-probe.ps1`・8回＝成功7・意図した打ち切り1・再試行0・長文 ja→th 4.9秒・成功7件で $0.00107。結果は正本 §7。中継の全体の経路・iPhone は未検証）。中継 `feat/text-provider-claude-haiku` に本番の予算の方針（`POST /admin/v1/budget-policy`・min(天井, 底＋有料の人数×許容額)・値は Human が入れる）と検証用の中継の設定 `wrangler.dev-deploy.toml`。アプリは DEV旅レートだけで効く中継の URL の差し替え（`src/config/ai-gateway-resolved.ts`・`EXPO_PUBLIC_AI_GATEWAY_DEV_URL`・公開の `AI_GATEWAY_URL` は null のまま）。実機は TEST_CHECKLIST #130 |
| Pro+ AI テキスト翻訳：Claude Haiku 5.5 への切り替え・費用・未成年向けの条件・Human 判断（2026-12-02 深夜） | Vault `AI-Workflow-System/07_project-kits/tabirate-camera/旅レートカメラ_ProPlus_AIテキスト翻訳_ClaudeHaiku55接続・費用・未成年条件・Human判断_2026-12-02.md`（変えた実体・費用試算〔通常・長文・最大・利用者数・価格ごとの表〕・データの扱いとプライバシーポリシーの追記案・未成年向けの条件の対応表・H-C1〜H-C11）。**事業者の第一候補は Claude Haiku 5.5・Gemini は本番の接続先にしない（Human 決定）**。中継 `tabirate-ai-gateway` の `feat/text-provider-claude-haiku`（`src/provider/anthropic-text.mjs`・`output-check.mjs`・既定の事業者 anthropic）。アプリの同意の版は 2（`src/lib/ai/ai-consent.ts`）。**本物の Claude では未検証・公開は不可** |
| Pro+ AI テキスト翻訳の本番接続・費用・Human 判断（2026-12-02・Gemini 版。事業者以外の §2 は有効） | Vault `AI-Workflow-System/07_project-kits/tabirate-camera/旅レートカメラ_ProPlus_AIテキスト翻訳_本番接続の実装・費用試算・Human判断_2026-12-02.md`（実装の範囲・未検証・各言語の状況・1回／1人／全体の費用・利用枠と全体の予算の運用案・規約とログ・H-T1〜H-T8）。中継 `tabirate-ai-gateway` の `feat/text-provider-gemini`（Gemini `gemini-3.5-flash-lite` の事業者層・対応言語の一覧・1分6回と同時1件・失敗の分類・管理の入口 `/admin/v1/`）。アプリの語彙 `unsupported_language`・`translation_rejected` は中継の `APP_ERROR_CODES` と同じ。**本物の API では未検証・`AI_GATEWAY_URL` は null のまま・公開は不可と判定**。実機は TEST_CHECKLIST #129 |
| E-NEXUS共通 ストア・広告素材生成（2026-11-21） | `tools/store-assets/README.md`（エンジンはアプリ非依存・旅レートの設定は `apps/tabirate/profile.json`）。撮影元の規則：Web版はfinal不可、未公開機能を文言に使わない。遠隔撮影のジョブ（`job-*`・README「遠隔撮影」）：どの端末からでも作成・検証・取り込み。撮影はmacOSの実行先（GitHub Actions：`.github/workflows/store-assets-ios.yml`。4回目（2026-11-23）で原因＝expo-location の事前コンパイル版と expo-modules-core の版の不整合を特定し修正、5回目で実際のアプリの画面を3枚撮影・下書き10枚を生成、6回目（run 45169001221）で8画面を撮影・Maestro が CI で実動作・下書き16枚（カレンダーは誤撮影で除外・撮り直しジョブは承認待ち）。カメラOCR・ライブ翻訳など実機だけの画面は `import --source device` で取り込む（採用はHuman判断）。現在地は `.claude/mvp-tasks.md` 冒頭） |
| Pro+ リアルタイム音声・本人認証（実コード・2026-11-26・未Build・実機未確認） | 端末：`src/lib/ai/voice-pcm-core.ts`（PCM・区画・歩調）・`voice-protocol-core.ts`（中継との手順）・`voice-audio.native.ts`（`react-native-audio-api` 1.0.1）・`src/hooks/use-voice-session.ts`・本人認証 `ai-auth-core.ts`・`ai-auth-client.ts`・`modules/storekit-proof`。中継 `tabirate-ai-gateway`（`feat/cost-cap`）の README「独立検収（2026-11-26）」。**release は `AI_VOICE_CAPTURE_READY=false` で準備中。本人認証は 2026-11-26 に B1 を根本修正（主体・権利・枠は証拠の購読から）、残課題（RS-2・RS-5・RS-6・NX-2・NY-1・Webhook の HMAC）も修正（中継 `2d63c43`・アプリ `dc3fb72` まで）、独立検収でコード上の blocker 0。ただし方式の採用（Human）と Sandbox の実測の前は有効にしない（公開できる水準と判定していない）**。実機は TEST_CHECKLIST #100〜#105 |
| Pro+ 収益シミュレーション・価格とAI枠の判断材料（2026-11-21） | エンジン `tools/revenue-sim/README.md`（公開repoなので式と中立な例だけ）。旅レートの前提・全表・結論は Vault `AI-Workflow-System/07_project-kits/tabirate-camera/旅レートカメラ_ProPlus収益性・AI利用枠の検証_2026-11-21.md` と同フォルダ `revenue-sim/`。**価格・枠の決定はHuman** |
| Pro購入・復元・課金設定（実コード） | `src/config/revenuecat.ts`・`src/config/feature-flags.ts`（実装済み・`SHOW_PRO = true`。外部ダッシュボード設定はVault `旅レートカメラ_RevenueCat・AppStoreConnect課金設定メモ.md`。**ただし同メモの価格欄は旧価格（¥480/¥3,800）。確定価格は月額¥500／年額¥4,000で、正本はVault提出パッケージ2026-09-12 §C-4**） |
| 多言語OCR・翻訳・テキスト入力（中核構想） | Vault `AI-Workflow-System/07_project-kits/tabirate-camera/旅レートカメラ_多言語OCR・翻訳・テキスト入力_中核構想設計書_v1.md`（2026-07-22決定済み構想。2026-08-14時点：Apple TranslationをRelease正式経路へ接続済み。Release build実証・iOS16.4〜17.x weak-link実証は未実施。オンデバイス方式が第一候補、無料/Pro境界は未決定。詳細な現在地は`.claude/mvp-tasks.md`の該当節を参照） |
| スマートカメラ・写真翻訳・カメラ翻訳（実コード・2026-10-05追加） | 共有ロジック`src/lib/live-text-core.ts`（追跡・価格と商品名の組立・位置合わせ・段落分割・文字種→翻訳元・LRU・言語ペア状態・翻訳ページの価格と円換算〔2026-10-24〕。`live-text-core.test.mjs`・`translation-price.test.mjs`）／翻訳`src/lib/scene-translation-service.ts`（既存Apple Translation・既存`TranslationHost`を共有）／iOS native `modules/live-text`（expo-cameraのsessionへ映像フレーム出力を1つ追加しVisionで約1秒ごとに認識。**撮影経路・写真出力には触れない**）。メインカメラは`CameraPreview.native.tsx`の`SmartCameraLayer`（**シャッター→価格OCR→保存は不変**）、翻訳タブは`translation.tsx`の入力方法（テキスト・音声／写真／カメラ）。有料API・クラウドなし。現在地は`.claude/mvp-tasks.md`、実機確認は`TEST_CHECKLIST.md` #57〜#65 |
| KRW/JPY価格OCR改善（実コード） | `src/utils/extract-prices.ts`・`src/utils/extract-prices.test.mjs`。2026-08-15時点：**条件付き合格・Release候補として採用**（`.claude/mvp-tasks.md`の該当節を参照。OCR完全解決・100%認識という位置づけではない） |

## 旧資料として扱うもの（現行の正ではない）

- `.claude/getdesign.md` — 旧デザイン覚書。配色が現行 `src/theme/tokens.ts` と一致しない
- `.claude/design-references/token-comparison.md` — 旧トークン（`src/constants/designTokens.ts` / DT）を基準にした比較表
- `src/constants/designTokens.ts`（DT） — `design-sync-v2-plan.md` と `src/theme/tokens.ts` のヘッダーコメントの両方で「段階移行中の旧トークン」と明記されている
- `design-handoff-v1-before-sync/` 一式（独自の `CLAUDE.md` を含む） — v2同期前のv1スナップショット。比較材料として保持されており、廃止物ではないが現行の正でもない
- Vault `旅レートカメラ_AppStore提出文書セット_2026-09-11.md` / `_2026-07-07.md` — **どちらもsuperseded（2026-09-12）**。09-11版は説明文・キーワード・スクショを07-07版へ委譲した差分文書で、その07-07版は「純無料・課金なし・Pro露出ゼロ・保存30件」という**現在と逆の前提**。提出には必ず `旅レートカメラ_AppStore提出パッケージ_2026-09-12.md` を使う
- Vault `旅レートカメラ_RevenueCat・AppStoreConnect課金設定メモ.md` の**価格欄のみ旧価格**（¥480/¥3,800）。設定手順としては有効だが、**価格は提出パッケージ§C-4（月額¥500／年額¥4,000）が正**

## 絶対に勝手に触らないもの

実装変更時は、変更前に必ず以下に該当しないか確認すること。詳細・根拠は各リンク先を参照。

- DBスキーマ／migration（`.claude/agents/db-guardian.md`）
- OCR処理・価格候補抽出処理
- 保存処理、保存時レート固定（`activeTrip.manual_rate` / `activeTrip.base_currency`）
- 写真の保存処理・保存先
- 旅行切り替えロジック
- 固定の下タブ構成（`(tabs)` 単一構成）
  - 5 つ：カメラ・翻訳・換算・記録（履歴・カレンダー・分析）・旅行（iOS 以外は翻訳が無い）。設定は下タブの外の root の画面
  - `(tabs)` は常に 1 枚：root の画面から下タブの中へは `openTab`（`components/navigation/open-tab.ts`）で移る
- `FREE_LIMITS`（`trips = 1` / `saves = 10`、`src/config/limits.ts`）の数値そのもの、および保存上限のscope（旅行ごと＝`getHistoryCountForTrip`で数える。2026-09-11 Human確定）と旅行のscope（記録中の旅行1件・終了した旅行は無料版で新規記録・再開不可、保存済みの記録の編集・削除は可。2026-10-20 Human確定・同日編集可へ更新）
- RevenueCat購入・復元・Entitlement判定（`SHOW_PRO = true`、`src/config/feature-flags.ts`）は実装済み。Entitlement ID／Offering ID／Product ID（`src/config/revenuecat.ts`）・購入/復元フローを動作確認なしに変更しない
- `design-handoff-v1-before-sync/` の内容（削除・上書き禁止、比較材料として保持）

（一覧の根拠・詳細は `.claude/design-sync-v2-plan.md` §6、`.claude/agents/db-guardian.md`、`.claude/agents/release-reviewer.md`、`design/旅レートカメラ_実装引き継ぎ資料.md` §10/§12 を参照）

コードレビュー（`common-code-review` 等）を行う際も、この一覧を重点チェック観点として使う。

## 作業前に確認すること

1. 今回の変更が上記「絶対に勝手に触らないもの」に該当しないか
2. 該当する場合は、対応する正本（db-guardian.md / release-reviewer.md / design-sync-v2-plan.md）の判定手順に従う
3. デザイン変更は `src/theme/tokens.ts` を正として行い、`getdesign.md` や旧 `designTokens.ts`（DT）を基準にしない
4. 無料版の上限・回数を変更しない（変更が必要な場合は `src/config/limits.ts` の数値変更が必要であることを明示し、承認を得る）

## 作業後に報告すること

1. 変更したファイル一覧
2. 各変更の理由
3. 「絶対に勝手に触らないもの」に抵触していないことの確認結果
4. 実行したコマンド・テスト結果（型チェック等）
5. git操作を行った場合はその内容（行っていない場合は「git操作なし」と明記）
6. `common-dev-log` 等のログ系Skillを使う場合、ログファイルはこのリポジトリに作成せず、内容をチャット上に出力する（リポジトリへのログファイル追加は明示的に依頼された場合のみ行う）
