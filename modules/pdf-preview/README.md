# 添付の PDF をアプリの中で見る（PP-07）

**Swift は未コンパイル・実機で動かしていない。** `modules/` に在るので、次の組み立てから全部の profile に入る。

- iOS の Quick Look（`QLPreviewController`）を全画面で出すだけ。拡大・検索・パスワード付き・壊れた PDF の表示は Quick Look に任せる
- `preview(uri, title)`：端末のファイル（`file://`）だけ。出し終わった時に返る。出せない時（すでに出ている・出し入れの途中・読めない・見せられない）は断る
- 書き込みの編集はできない形（`.disabled`）。URI と題名はログへ出さない
- 渡すのは、題名の名前を付けた写し（`cache/AttachmentShare/<添付の id>/`。`src/lib/proplus/attachments-file-core.ts` の `previewAttachmentPdf`）
- 部品の無い Build・Android・Web では null。画面は「ほかのアプリで開く・共有」だけになる（`src/lib/proplus/pdf-preview-bridge.ts`）
- 作りの検査は `src/lib/proplus/pdf-preview.test.mjs`（文字の検査。コンパイルの保証にはならない）
