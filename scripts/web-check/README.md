# 画面を Web のプレビューで見る台本（PP-19）

Web は配布していない検証用の画面。実機の前に、画面（`src/app/`）が開ける事と、13 言語で文がはみ出さない事を見る。Web は購入の SDK が無いので無料の扱い。`--dev` の書き出しでは Pro+ だけ契約を装う。

## 流す前の約束（メモリ）

空きメモリ 3GB 以上・ほかの画面なしブラウザが 0 個の時だけ流す（`scripts/heavy/mem.ps1` で確かめる）。

## 使い方

1. 書き出す（約 1 分。`--dev` なので Pro+ と多言語の開発用の印が真）。出力は repo の外に置く。
   `npx expo export --platform web --dev --max-workers 2 --output-dir <書き出す場所>`
   Metro のキャッシュ（`%TEMP%` の下）はほかの worktree と共有で、直したファイルが古い中身で書き出された事がある（2026-12-25）。専用の場所を使う（bash なら `TEMP=<専用> TMP=<専用> npx expo export …`）。
   直後に、元の commit を書き出しの場所へ残す（結果に入り、違う版が混ざると知らせる。忘れると「不明」）。
   `node scripts/web-check/stamp.mjs <書き出した場所>`
2. 見る（1 回は 1 言語×1 幅を基本にする）。
   `node scripts/web-check/run.mjs --dist <書き出した場所> --out <結果の場所> --lang ja --width 393`
3. まとめる。
   `node scripts/web-check/merge.mjs --out <結果の場所>`

| 指定 | 意味 |
| --- | --- |
| `--lang ja,en` | 言語（省くと 13 言語） |
| `--width 320` | 幅（省くと 320 と 393） |
| `--group core` | 画面の組 `proplus`・`core`・`states`・`home`・`all`（省くと `proplus`） |
| `--screens notes,lists` | 画面（名前は `screens.mjs`。省くと選んだ組の全部。`--group` が無ければ全部の組から選べる） |
| `--part 1/3` | 画面を分けたうちの 1 つ |
| `--limit-ms 55000` | 1 回の時間の上限。超えそうなら止め、残りは未実施 |
| `--shots` | 画面写真を `<結果の場所>/shots/` に撮る |

終了コード：0 全部合格／1 失敗あり／2 指定や準備の誤り・流す画面が 0／3 失敗は無いが未実施がある（または違う版が混ざった：書き出しの時刻・道具の commit・書き出しの commit）／4 失敗も未実施も無いが「要確認」がある。
`merge.mjs` は、指定の外で数えていない行があれば、その中の失敗の数と一緒に知らせる。
印（道具・書き出しの commit）がどの行も「不明」なら知らせる。commit していない変更がある時の印は `<commit>+未commit:<中身の指紋>`。
書き出し直したら、結果の場所は新しくする。`merge.mjs` は同じ 言語×幅×画面 の新しい方を使う。

`run.mjs` と `merge.mjs` の既定は `proplus`（前からの 24 画面・25 行。名前と順は同じ。結果の行は 2026-12-24 に `omitted`・`hidden`・`timedOut`・`tool`・`source` を足し、合否の見方も変えたので、前の合否の数とは比べない）。全部をまとめる時は `merge.mjs --group all`。

## 画面の組と、流す命令

| 組 | 中身 | 行数 | 1 言語×1 幅の実測（2026-12-24） |
| --- | --- | --- | --- |
| `proplus` | `src/app/proplus/`（データがある） | 25 | 約 30 秒 |
| `core` | Pro+ の外の画面（無料の扱い） | 24 | 約 30 秒 |
| `states` | 持ち主つきの添付・空・旅行が 1 つも無い | 27 | 約 30 秒 |
| `home` | Pro+ の旅行ホーム・しおりの今日の流れ・案内・予定を渡したリマインダーの追加 | 11 | 約 10 秒（2026-12-30。13 言語×320・393 の 234 件 失敗 0） |

`home` の行は、時計を固定して見る（`screens.mjs` の `clock`。端末の時刻帯の今日の `HH:MM`）。`--shape` では `P1` だけで見る。

待ちの列へ入れる命令は、次で出す（何も流さない）。13 言語×4 組で 52 行（1 行に幅 2 つ。1 本 1 分前後）。`--lang`・`--width`・`--group` で絞れる。

`node scripts/web-check/commands.mjs --dist <書き出した場所> --out <結果の場所>`

## 公開する形（`--shape`・開発の印なし）

`--dev` の書き出しは開発の印が真で契約を装うので、公開する形は別に見る。写し（`git archive HEAD`・repo の外）を書き替えて、`--dev` を付けずに書き出す。アプリの中身（`src/`）は変えない。

| 形 | 写し | 書き替え | 見本 |
| --- | --- | --- | --- |
| `P0` 今のままの公開の形・無料 | `public` | なし（表示は日本語だけ） | 行のまま |
| `P1` Pro+ の契約中 | `contract` | 印 4 つ＋契約 | 行のまま |
| `P2` 契約切れ（データあり） | `open` | 印 4 つ | `full`・`owners` |
| `P3` 無料・データなし | `open`（P2 と同じ書き出し） | 同上 | `empty`・`noTrip` |
| `PR` Pro の契約中・データなし | `pro` | 印 4 つ＋契約 | `empty`・`noTrip` |

- 書き替えは `variants.mjs`（当て先が 1 回だけ在る事を試験が見張る）。印 4 つ＝`feature-flags.ts` の `SHOW_PRO_PLUS`・`SHOW_MULTILINGUAL_UI`・`SHOW_REGIONAL_FORMATS` と `multilingual-ui-flag.json`。AI の相談・旅程の取り込みの印は閉じたまま
- 契約＝`stores/purchases-store.ts` の初期値 `planTier`・`isPro`（Web は購入の SDK が無く、初期値が残る）。**差し替えた所（購入の SDK からの権利の取得）は見ていない**。`customerInfo` は無いので、契約の期間・更新日の表示も見ていない
- `P3`・`PR` の Pro+ の画面と Pro+ の外の画面は、見本の `travelrate:proplus_v2` を消す（`freshProPlus`。空の状態を書くと「ファイルがある」扱いになり、データ削除の行が出る）
- `EXPO_PUBLIC_PRO_PLUS_QA=1` は使わない（AI の相談・旅程の取り込みの門と検証用の札が出て、公開の形にならない）
- 「出るはず」「出てはいけない」の表は `shapes.mjs`。出てはいけない文・押せるボタンは `forbidden`（失敗）、押せる物が無い画面・書き込めない形で書き込める入力欄は「要確認」。結果の行に画面の全文（`text`）と押せる物（`controls`）が残る

1. `node scripts/web-check/variant.mjs <public|contract|open|pro> <写しの場所>`
2. 写しの場所で `npx expo export --platform web --max-workers 2 --output-dir <書き出す場所>`（専用の `TEMP`/`TMP`）
3. `node scripts/web-check/stamp.mjs <書き出す場所> --variant <写しの場所>`
4. `node scripts/web-check/run.mjs --dist <書き出す場所> --out <形ごとの結果の場所> --shape P1 --lang ja --width 393`（`--group` を省くと全部の組）
5. `node scripts/web-check/merge.mjs --out <結果の場所> --shape P1`

写しを消す時は、先に `node_modules` の junction だけを外す（中身を再帰で消すと、本物の `node_modules` が消える）。

## 1 画面ごとに見る物

- 落ちていない（`crashed`）・「見つかりません」でない（`notFound`）・外への通信 0（`external`。通信は止める）
- 出ているはずの物（画面の題・見本の文）がある（`missing`）・違う画面へ転送されていない（`wrongPath`）
- 翻訳のキーの形（先頭が辞書の名前空間の `a.b.c`。辞書に無いキーも）や `{名前}` がそのまま出ていない（`rawKeys`）
- 画面の幅を越える部品（`overflow`。横に送る列の中は除く）
- 省略の指定が無いまま切れている文（`clipped`：自分の箱が切る時の `scrollWidth > clientWidth`、`kind: hiddenByParent` は横を切る親の外）。`overflow: visible` の文は、親の枠か画面を越えた時だけ数える
- 文が親の枠（ボタン・カードなど）を左右に越えている所（`clipped` の `kind: outsideParent`。横に送る列の中と、重ねて置く部品は除く）
- 画面全体が透明・覆いの下で、本文の字が 1 つも見えない（`hidden`）
- 渡した URL の引数が落ちていない（`wrongPath`）
- 出るはずの文そのものが見えている（覆いの下・透明なら `missing` に「（隠れている）」。画面の外の物は送ってから、行の真ん中を見る）

合格にも失敗にも数えない「要確認」：省略（…・行数の上限）された文のうち、見本の長い名前（`long`）を含む物と「タブ」でない物（`omitted`）と、出るはずの物の待ちの時間切れ（`timedOut`）。下のタブの帯（画面の下の端の `tablist`）の名前と上の帯の戻るの字（`Back`）の省略は、別の区分「タブ」に出す（合格のまま）。

`console` は参考（合否に入れない）。

## 画面を足した時

`src/app/` の全部の画面が `screens.mjs` の `SCREENS`（見る）か `UNSUPPORTED`（開けない・理由つき）の片方に無いと、台本と試験（`src/lib/web-check-script.test.mjs`）が落ちる。`_layout` と `+native-intent` は画面でない。表に足し、見本が要れば `seed.mjs` に足す。

## Web だけで出る物・実機でも起きる物（2026-12-24 の de 320 で見た物）

- 画面の上の見出しの題が長いと、Web では右へはみ出す（例：`lists-copy` の de）。見出しは Web だけの部品で、実機は iOS の見出しが「…」に切る見込みなので、台本は `overflow`・`clipped` から外している（上の 64px の中の、題と同じ文だけ）。題が切れて読めるかは実機で見る
- 入力欄の最小の幅は Web だけに在るので、台本が外している
- ボタンの中の 1 行の文（`SecondaryButton` は `numberOfLines={1}`）や、折り返さない横並びのリンクは、Web で左右にはみ出す時、実機でも「…」かはみ出しになる見込み。実際の不具合として扱う

## 見られない物（実機でしか分からない物）

- 端末の DB を直に読む画面（記録の一覧・詳細・編集）と、`UNSUPPORTED` のほかの画面（理由は `screens.mjs`。`translation-poc` は開発用の確かめの画面なので対象外）
- カメラの画面（`camera-web` は Web だけの別の実装）・翻訳タブと翻訳の言語の一覧の中身（Web は端末の対応言語が無く、「使えない」「取得できない」の表示だけ見る）
- 失効・無料の時と Pro の契約中の画面は、下の「公開する形」で見る（`--dev` の書き出しでは見られない）
- 無料版の上限の案内（押すと出る。台本は押さない）
- 地図そのもの（Web は代わりの表示）・位置・外の地図アプリ
- 写真の選択・ファイルの添付・文字の読み取り・音声・読み上げ
- 通知の予約・Apple Watch・端末のカレンダー・ウィジェット
- 購入・復元・価格（StoreKit／RevenueCat）・本物の権利
- 保存・削除などの操作と、押して開くシート（台本はボタンを押さない。`Alert.alert` は Web では何も出ない）
- iOS の字体での幅・折り返し・文字の大きさの設定・セーフエリア・キーボード・戻る操作
- 省略された文の中身が足りるか（「要確認」に出るだけ）・縦に隠れた文（高さで切れた物）
- 部品どうしの重なり・文でない部品が親の枠を越える事・入力欄の中で切れた値や例の文
- 別の言語の文が出ている事（キーの形でない固定の文。例：de の画面の日本語の誤り）・訳の意味
- 一部の部品だけが消えた・隠れた事（分かるのは、題と `expect` に書いた文、本文が全部見えない時だけ。同じ文が別の所にも出ていれば、片方が隠れても分からない。文の一部だけに掛かる覆いも分からない）
- 1 文字ずつ折り返して縦に長くなった文（はみ出しも省略も起きないので見ない）
- `adjustsFontSizeToFit` の文は Web では縮まないので、実機では収まる物も「要確認」に出る
- `attachments-add-event` は画面に持ち主の表示が無いので、引数が URL に残ったままアプリが `owner` を無視しても分からない
- 画面の下の方（393×852 の外）に隠れている物の重なりと覆い
- 読み込みに失敗した状態
