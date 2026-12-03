# Expo HAS CHANGED

Read the exact versioned docs at https://docs.expo.dev/versions/v56.0.0/ before writing any code.

# プロジェクト固有の制約

作業前に `AI_CONTEXT.md` を読み、現行の正となる文書・触ってはいけない領域を確認してください。

---

# Claude Code / Codex 共通ルール（2026-07-15追加）

このrepoは、Claude CodeとCodexのどちらでも実装・レビューを担当できる。**役割は固定しない**。実装前後にどちらのSkillを使うか（`common-safe-implementation`／`common-code-review`／`tabirate-safe-review`／`tabirate-ui-review`）も固定せず、作業内容に応じて自動選択してよい。

## プロジェクト種別

Expo（v56系）／React Native／TypeScript／expo-router。

## 正本・現在地

- Vault側Project Kit入口：`旅レートカメラ_Kit概要_2026-07-14`（Vault: `AI-Workflow-System/07_project-kits/tabirate-camera/`）
- **全要求の状態の正本（2026-12-03〜）**：Vault `AI-Workflow-System/07_project-kits/tabirate-camera/旅レートカメラ_全正式仕様完成_Human決定の反映・全要求追跡索引_2026-12-03.md`（PP・GX・T・PX・UX・MG の全要求の状態・テスト・実機・Git の根拠・Human Required）。**作業の開始時と各完了単位の後に、下の「正本連動ループ」を回す**
- repo内索引：`AI_CONTEXT.md`（既存記載のとおり最優先）
- プロダクト最上位仕様：`design/旅レートカメラ_実装引き継ぎ資料.md`
- UIビジュアル正本：`design/*-v4.png`（v4が最新・唯一の完全網羅セット）
- 実装ハンドオフ：`design-handoff/{screen}/`（`-v2`が現行、無印はv1相当）
- 現行デザイントークン：`src/theme/tokens.ts`（`src/constants/designTokens.ts`は旧トークン、正ではない）
- 無料/Pro上限値：`src/config/limits.ts`（`FREE_LIMITS`の単一ソース）
- 実装タスク管理：`.claude/mvp-tasks.md`
- Vaultから読めない環境（Vault未接続でCodex単独稼働時等）でも、少なくとも本ファイルと`AI_CONTEXT.md`・`.claude/mvp-tasks.md`の3点だけで安全に停止・報告できる状態を保つ

## 正本連動ループ（2026-12-03 Human 正式承認・毎セッション）

直前に話した機能だけを見て再開しない。全要求に対する位置を先に確かめる。

1. **開始時**：この repo と中継 repo（`tabirate-ai-gateway`）の Git の実体（branch・HEAD・未 commit・未 push）→ `node "C:/Obsidian/EN-Knowledge-Vault/AI-Workflow-System/07_project-kits/tabirate-camera/tools/trace-check.mjs"`（正本の ID・索引・Product Hub の照合と、次の実装対象の一覧）→ 索引の §0（現在地）・§4（Human Required）と最新の作業ログの「次回」→ Product Hub の `sync-pull`
2. **選ぶ**：`trace-check` の「次の実装対象」から、依存と Human Required を見て選ぶ。Human の判断待ちの行は止めず、準備（コード・設定案・手順・検証方法）を進め、関係しない行を続ける
3. **作る**：仕様は各正本（PP 正本 §4・GX 正本 §4・総合監査 §6）。正本に無い機能を足さない。正式な要求を AI の判断だけで縮小・削除・公開後へ延期しない
4. **確かめる**：自動テスト・型・lint。保護領域と課金・金額・権限は独立した検品を通す。していない確認を合格にしない
5. **残す**：索引 §3 の行（状態・テスト・実機・根拠＝commit や文書・次の作業）を書き換える → commit・push（明示パス）→ Product Hub（`sync-add` → `sync-out` → `sync-push`）→ 作業ログ → もう一度 `trace-check`（合格で終わる）
6. **状態の語**：未着手／設計完了／実装中／実装済み／自動テスト済み／独立検品済み／Human実機確認待ち／外部設定・契約待ち／完成／承認済み延期。**コードがあるだけで「完成」にしない**（実機・外部設定・Human の確認が要るものは、その待ちの状態に置く）
7. **包括承認に含まれない行為**（索引 §1 D10）：新規の有料サービスの契約・従量課金 API の無断利用・予算や課金上限の本番変更・本番 Secret の取得や変更・承認の範囲を越えた本番 deploy・破壊的なデータ変更・ASC と RevenueCat の設定変更・販売価格と販売地域の正式変更・審査提出と一般公開・外部公開する法務文書の最終承認

## 触ってはいけない領域

- DBスキーマ・migration
- 保存処理・保存時レート固定・過去履歴の再計算
- OCRパイプライン（OCR写真は現行仕様としてDBに保存しない。保存するよう変更しない）
- 旅行切替ロジック
- `FREE_LIMITS`の数値そのもの（RevenueCat連携ロジック自体は対象外）
- 下タブ構成（二重生成禁止）
- 既存の1画面主義・確定済みUIの破壊的変更

UI修正がこれらへ波及しそうな場合は、実装せず変更案の提示に留め、確認を取る。

## Git・テスト・検収

- commit・push運用は`AI-Workflow-System/01_harness/ChatGPT共同作業ルール正本`（Vault側正本）の共通条件＋アプリ・プロダクトrepo追加条件に従う
- 変更前に必ず現在のbranch・HEAD・upstream・working tree状態を確認する
- 検収コマンド：`npx tsc --noEmit`、`npm test`（`node --test "src/**/*.test.mjs"`）、`npm run lint`（`expo lint`）
- 日本語の直書きの検査（2026-11-28・GX-03／GX-13＝Pro+ を含む新しい画面はキー前提）：`npm test` に含まれる `src/i18n/ja-literals.test.mjs` が、画面に出る日本語の件数をファイルごとの基準値（`src/i18n/ja-literals-baseline.json`）と比べる。**新しい文言は翻訳キー（`useT()`・`src/i18n/dict/`）で書く**。キー化で減ったら `node scripts/i18n/ja-literals.mjs --update` で基準値を下げる。増やす必要がある時（ファイルの改名・移動を含む）だけ `--update --allow-increase` を付ける（理由を commit に書く）。正本は Vault `旅レートカメラ_多言語多通貨海外展開_機能正本・実装追跡表_2026-11-28`
  - 対象：`src/` と `modules/*/src/` の `.ts`・`.tsx`・`.js`・`.jsx`・`.mjs`・`.cjs`・`.mts`・`.cts`（文字列・テンプレート・JSX のテキストと属性・型の文字列・Error の文も数える）。対象外は辞書（`src/i18n/dict/` 直下の、登録した言語〈`APP_LANGUAGES`〉と `index` の `.ts`。`scripts/i18n/ja-literals.mjs` の `SKIP` は `i18n-core.ts` の `APP_LANGUAGES` から読むので、言語を足す時に `SKIP` を直す必要は無い。言語を足す時に直す場所は `i18n-core.ts` 冒頭のコメントに従う）・`*.test.mjs`・型宣言（`.d.ts` 等）・コメント・`console.*` と `dbg(...)` の引数・正規表現だけ
  - **限界（検査が止めないもの。レビューで見る）**：①数だけを比べるので、基準値のある既存ファイル（`index.tsx` の `__DEV__` など）では直書きの入れ替えが通る ②日本語の文字だけを見るので、英字（`<Text>Save</Text>`・Alert の "OK"）やハングルの直書きは止めない ③`npm test` を実行しないと効かない（CI・hook での強制は無い）
- `npm test`は`src/`配下の`*.test.mjs`（純ロジックのユニットテスト）を実行する。**`node --test src/`はNode 24ではテストを発見できない**ためglob指定を使う。lintのbaselineは**19 problems（15 errors / 4 warnings）**で、これを増やさないことを条件とする（2026-11-28 GX-06 で `index.tsx` の `react-hooks/purity` の誤検知1件が消えた。それ以前は 20 problems〈16 errors / 4 warnings〉・2026-09-12実測。2026-11-30 GX-06 S2・S3 で同じ規則の誤検知が `index.tsx` の保存の非同期関数の中の `Date.now()` に再び出たため、`eslint-disable-next-line react-hooks/purity` の1行で抑止して 19 を保っている。旧記載の「23 problems（16 errors / 7 warnings）」はwarning 3件が解消済みで古い）
- UI・DB・課金・OCRなどユニットテスト不可能な領域は引き続き実機確認で担保する（`TEST_CHECKLIST.md`）
- 変更範囲は指定されたファイル・機能に限定する

## Human-only（このrepoでは自動実行しない）

- RevenueCat Dashboard設定、App Store Connect商品登録、Sandboxアカウント操作
- EAS production build、TestFlight配信、App Store提出
- 課金・契約・銀行情報・本番デプロイ
- `.env`・APIキー・認証情報の読み書き

## Expo MCP・Hookについて

- Expo MCPが未認証・未接続の状態でも、通常のコード読み取り・実装・レビュー作業は止めない
- Expo由来のHook・自動承認設定を勝手に信頼・有効化しない

## Claude Code ⇄ Codex 移管

作業を途中で他方のエージェントへ引き継ぐ場合は、Vault側正本`AI-Workflow-System/01_harness/Claude-Code_Codex_双方向移管_正本`の移管パック形式（対象repo・branch・commit・完了/未完了作業・次の1工程・変更禁止領域・Secret/Human-only項目等）に従う。

## 作業ログ（EN-Knowledge-Vaultへのcross-repo記録）

このrepoでの開発作業の記録先は、このrepo内ではなく**EN-Knowledge-Vaultの`02_Development-Logs/YYYY-MM/`**である。
`.claude/mvp-tasks.md`・`AI_CONTEXT.md`の更新は現在地docsの更新であり、作業ログを書いたことにはならない。

共通ルールは`.claude/en-devlog-cross-repo.md`（EN-Knowledge-Vaultから配布。このrepo内で編集しない）を参照する。
判断基準の正本はVault側`AI-Workflow-System/01_harness/作業ログ自動運用_正本.md`。

`git commit`前に`.claude/hooks/guard-devlog-before-commit.js`が機械的にログの有無を確認し、
コード・設定・Skillの変更に対応するVault側ログが無い場合はcommitを拒否する（Hookの無効化・迂回はHuman-only）。
