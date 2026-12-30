# PP-20 端末に保存する物のまとめ（2026-12-24）

新しい機能（Pro+・為替・多言語）で増えた保存物を、**どこに在り・誰が消し・何が見張るか**で 1 枚にした。登録の正は `src/lib/hard-delete/storage-registry-core.ts`。この文書は読むための写しで、ずれたら登録の方が正しい。端末の外へ送る物は、この文書の対象外。

## 1. 保存物

「名前」は登録表の名前（`storage-registry-core.ts`）。登録表の物がこの表に無いと、試験が落ちる（名前の照合だけ。中身の列は人が直す）。

| 機能 | 物 | 名前 | 場所 | 「すべてのデータを削除」 | 「Pro+ のデータを削除」 |
|---|---|---|---|---|---|
| 旅行・記録・レート | 旅行・記録・予備のレート | `trips`・`conversion_history`・`exchange_rates` | DB | 消す | 触れない |
| 番号の控え | DB の本体と、番号の控え（同じ番号を使い回さないため） | `travelrate.db`・`sqlite_sequence` | DB | 残す | 触れない |
| Web 版の旅行・記録・レート | 上と同じ中身 | `travelrate:trips`・`travelrate:history`・`travelrate:rates` | localStorage | 消す | 触れない |
| 記録の写真 | 写真 | `photos/` | 書類 | 消す（残る記録が使う写真は消さない） | 触れない |
| Pro+（予定・場所・メモ・リスト・リマインダー） | 本体と、前の状態 2 つ | `proplus/proplus-v2.json`・`proplus/proplus-v2.json.tmp`・`proplus/proplus-v2.json.bak` | 書類 | 消す | 消す |
| Pro+ の移行の前の控え | 本体と、前の状態 2 つ | `proplus/proplus-v1.json`・`proplus/proplus-v1.json.tmp`・`proplus/proplus-v1.json.bak` | 書類 | 消す | 消す |
| Pro+ の添付 | 添付のファイル | `proplus/attachments/` | 書類 | 消す | 消す |
| AI の同意（翻訳・旅程・相談） | 同意の版と日時 | `proplus/ai-consent-v1.json`・`proplus/ai-itinerary-consent-v1.json`・`proplus/ai-assistant-consent-v1.json` | 書類 | 消す | 残る（端末の同意なので） |
| 為替の自動取得 | レートの控え・取得の状態・同意と設定 | `FX_KV_KEYS.snapshot`・`FX_KV_KEYS.state`・`FX_KV_KEYS.settings` | kv | 消す | 触れない |
| 端末の設定 | 最近の通貨・基準通貨・CSV の形・スマートカメラ・読み上げの声・旅行ごとの現地の言語・旅行ごとの行く国と地域 | `currency_recent_v1`・`home_currency_v1`・`csv_format_v1`・`smart_camera_enabled_v1`・`tts_voice_preferences_v1`・`translation_local_language_v1`・`trip_regions_v1` | kv | 消す | 触れない |
| AI の相談の振り分け | 種類ごとの回数だけ（聞いた文は入れない） | `ask_route_counts_v1` | kv | 消す | 触れない |
| 紹介を閉じた印 | 旅行タブの Pro+ の紹介を×で閉じた旅行の番号だけ | `proplus_intro_closed_v1` | kv | 消す | 触れない |
| Pro+ の案内を見た印 | Pro+ になった時の案内を開いたかだけ | `proplus_welcome_seen_v1` | kv | 消す | 触れない |
| OS の通知の予約 | リマインダーの題と予定の名前が入る | `scheduled notifications` | OS | 消す | 消す |
| 通知の対応表 | 取り消すための通知の番号 | `proplus_notifications_v1` | kv | 消す | 消す |
| Watch の操作の番号 | 取り込んだ操作の番号 | `proplus_watch_ops_v1` | kv | 消す | 消す |
| App Group と Watch の写し | ウィジェットと Watch に渡した写し | `app group and watch copies` | OS | 消す | 消す |
| ウィジェットの控え | App Group の中の 1 ファイル | `widget-snapshot-v1.json` | OS | 消す | 消す |
| 共有メニューの受け箱 | 共有された地図のリンク（取り込みを待つ間） | `share-inbox` | OS | 消す | 消す |
| 削除の途中の印 | 旅行の削除・全データの削除・Pro+ の削除 | `trip_delete_pending_v1`・`all_data_delete_pending_v1`・`proplus_delete_pending_v1` | kv | 消す（全データの削除の印は一番最後） | 自分の印だけ消す |
| 一時の写し | CSV・撮った写真・選んだ写真・表示の控え・添付に選んだファイルの写し・共有に渡した添付の写し・小さくした添付の写真の写し | `*.csv`・`Camera`・`ImagePicker`・`expo-image`・`DocumentPicker`・`AttachmentShare`・`ImageManipulator` | 一時の場所 | 消す | 添付の写し（`DocumentPicker`・`AttachmentShare`・`ImageManipulator`）だけ消す。ほかは触れない |
| 開発の Build だけ | プランを装う設定（利用者のデータではない） | `dev_plan_override_v1` | kv | 残す | 触れない |

- **AI へ相談した文・答え・会話・翻訳の結果は、端末に保存しない**（登録に無い。保存の仕組みを新しく使うと試験が落ちる）
- 文字認識に使った写真は、今までどおり DB に入れない
- 旅行の添付は、その場で撮って付けられる（PP-07・2026-12-27）。撮った写真と選んだ写真は、保存の前に小さくして（長辺 2048px・JPEG。形ごとの扱いは `pp07-owner-attachments` の設計）、添付のファイルとして `proplus/attachments/` に置く。部品が無い・できない時は元のまま置く。小さくして作り直した写真には撮影場所などの情報（EXIF）が残らず、元のまま置いた写真には残り得る。写真の詳細には共有のボタンが無く、端末の外へ出るのは「ファイルを追加」で付けた画像（小さくしないので EXIF が残る）。撮影の `quality` は、小さくできる時は 1、できない時は 0.8。「写真」アプリへは保存しない。部品の写しは上の表の `ImagePicker`。添付に足せた後は、その 1 つだけを消す（足せなかった時は残る）
- 文字認識や翻訳の中身をログに出すのは、開発の Build だけ

## 2. プランが変わった時

| 時 | 動き |
|---|---|
| Pro+ が切れた | データは消えない。見るだけになる。消す事はできる |
| もう一度 Pro+ になった | そのまま編集できる |
| 一度も Pro+ でない | Pro+ のファイルを作らない |
| 読めない・壊れている・新しい版のファイル | **空として扱わない**。書き込みを止め、案内を出す（空で上書きしない） |

## 3. 見張り

| 守る事 | 見張る試験 |
|---|---|
| 保存物を足したら登録も足す（kv・ファイル・DB の表・Web の両方向） | `src/lib/hard-delete/storage-registry.test.mjs`（この文書の §1 との名前の照合も） |
| 削除が途中で止まっても、次に続きから消える | 同じフォルダーの `all-delete-*`・`trip-delete-*` |
| 残る記録の写真を消さない | `src/components/photo-in-use-render.test.mjs` |
| 保存の途中で落ちても前の状態に戻る | `src/lib/proplus/` の保存の試験（故障の総当たり） |

## 4. 残っている事

- **実機の確認**：`TEST_CHECKLIST.md` #136（今のデータが全部見える・全データの削除）
- **Human の判断待ち**：H-X20（Pro+ で 1 件だけ消した時に、本文の欄も空にするか。今は行が残り、全データの削除で消える）
- 保存の場所のうち「書類」は、iPhone の標準の動きでは端末のバックアップ（iCloud を含む）に入る。アプリの側で除く設定は入れていない。機種を変えた時に記録が戻るので、**今のままでよい**と考えるが、プライバシーの文を直す時（T12）に合わせて確かめる
