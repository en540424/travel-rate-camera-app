# 次の検証用アプリ（ウィジェット・Apple Watch）を組み立てる手順（2026-12-26・準備の段）

**まだ何も流していない。** Swift は一度もコンパイルしていない。組み立てる事と Apple への登録は、えんさんの返事（質問票 70）を待つ。
ここの命令は書いてあるだけで、流すのは Human（⚠ の行は、Claude Code は打たない）。

- 作る物：いつものアプリの隣に並ぶ「DEV旅レート」（`com.estep.travelratecamera.dev`・profile `development-isolated`）。中にウィジェット 3 種類・Apple Watch アプリ・文字盤が入る
- 公開用・いつものアプリ・ほかの profile は変わらない（印 `TABIRATE_APPLE_COMPANION` の無い組み立てには、部品も設定も入らない）
- 見た目は仮（質問票 22 が未決）。値は `apple-shared/Look/TabirateLook.swift` の 1 つのファイルに集めてあり、決まったらそこだけを直す

## 1. 始める前に決める事・書く事（未記入が残っていると道具が止まる）

| # | だれが | 事 | 今 |
|---|---|---|---|
| 1 | Human | 組み立ててよいか・Apple への登録をしてよいか（質問票 70） | **未決** |
| 2 | Human | EAS の今月の残りの回数（expo.dev の Usage の画面） | **未記入** |
| 3 | Human | expo.dev の `development` に置いてよい変数の**名前**の一覧 → `scripts/build-prep/build-scope.json` の `expoDevNames.development`（無ければ `[]`）。値は書かない | **未記入** |
| 4 | Human | 組み立ての記録を残す所（番号・profile・commit） | EAS の一覧で足りる見込み |
| 5 | Human | 入れる iPhone と Apple Watch（初代 Ultra 49mm・watchOS 10 以上） | Watch の端末の登録が要るかは**未確認**（§3 の 3） |

Apple のチーム ID は書かなくてよい見込み：plugin は「無い」と注意を出すが、EAS は組み立ての時に target ごとに署名とチームを割り当てる（EAS の公開のソースで確かめた。実際の組み立ては未確認）。

## 2. 先に無料の Mac の検査で、Swift の誤りを探す

`.github/workflows/apple-companion-compile.yml`（手で押した時だけ動く・秘密を使わない・上限 40 分）。

1. Human：GitHub の Billing の画面で、①この repo が公開のまま（公開なら標準のランナーは無料）②課金の上限（spending limit）が 0、を確かめる。**確かめるまで動かさない**
2. Human：このファイルを既定の branch に入れる（手で押す形は、既定の branch に在る時だけ画面に出る）
3. Human：Actions → `apple-companion-compile` → Run workflow。branch は `feat/aw-native` の中身が入った物。1 回目は `full_app` を切る
4. 見る物：①共通の論理の試験 ②ウィジェット・文字盤・Watch の 3 つが「通った」。落ちたら、画面に出る `error:` の行を Claude Code に渡す → 直す → もう一度
5. 3 つとも通ったら、`full_app` を入れてもう 1 回（橋渡しの部品 `modules/apple-companion` は、ここで初めてコンパイルされる）

見込み：1 回目は誤りが出る。2〜5 回。ここが通るまで §3 へ進まない（EAS の回数を使わないため）。署名と Apple の登録は、この検査では分からない。

## 3. 組み立て（⚠ Human）

組み立て用の作業フォルダーを 1 つ作る。**ほかと共有の `node_modules` では作れない**（eas は手元で設定を読み、そこに plugin が無いと `Failed to resolve plugin` で止まる）。

1. 用意（Claude Code が用意してよい。`npm ci` はこのフォルダーの中だけ）
   - 作る commit を決め、push しておく → その commit の作業フォルダーで `npm ci`
2. 検査（Claude Code が流してよい）
   - Human：`npx eas-cli env:list --environment development` を自分の画面で見て、**名前だけ**を 1 行に 1 つ `names.txt`（repo の外）へ書く。値は貼らない・送らない
   - `node scripts/build-prep/check-build.mjs --profile development-isolated --env-names <names.txt>` → 「合格」。不合格なら進まない
   - `npm test`・`npm run lint`・`npx tsc --noEmit`
3. ⚠ Human：端末の登録を確かめる `npx eas-cli device:list`。無ければ `npx eas-cli device:create`。
   登録した端末だけが、その後に作った物を入れられる。Apple Watch の登録が別に要るかは未確認。1 回目に「Watch に入らない」時は、ここを疑う
4. ⚠ Human：`npx eas-cli build --platform ios --profile development-isolated`（**対話で**。`--non-interactive` を付けない）
   - Apple へのサインインを聞かれる。App Group の登録と割り当ては、手元で対話で流した時だけ自動でできる（Expo の文書）
   - 出てくる名前がこの 4 つだけである事を見る：`com.estep.travelratecamera.dev`・`….dev.widgets`・`….dev.watchkitapp`・`….dev.watchkitapp.widgets`。**`.dev` の付かない名前が出たら、作らずに止める**
5. 記録：EAS の番号・commit・「検証用・審査に出さない」

見込みの回数：**2〜4 回**（1 回目は署名・登録で落ち得る）。2 回続けて同じ所で落ちたら止めて調べる。

## 4. 確かめ方

- 入った：ホーム画面に「旅レートカメラ」と「DEV旅レート」が**並ぶ**。1 つに置き換わったら、すぐ止める
- 動かす：PC で `npm run start:dev-isolated`（印は付けない。JS の側に要らない）→ DEV旅レートを開く → 設定の「DEV版：プランの切り替え」で Pro+
- ウィジェットの一覧に 3 つ出る・Watch に「DEV旅レート」が入る・文字盤の一覧に出る
- 確かめる項目は設計 `pp12-16-widgets-watch-design-2026-12.md` §6-4（W-1〜W-8・A-1〜A-6）。足す物：
  - 先の日の「次の予定」は**日付だけ**（時刻も残り時間も出ない）。その日になれば時刻が出る
  - 小さいウィジェットの印は押せない（押すとアプリが開く）。中と大は、iOS 17 以上で押せる
  - iOS 16 の端末：設定で選べない（リストは「両方」・クイック起動はカメラ）
  - Watch：iPhone の機内モードで印を付ける → 戻すと iPhone に入る。Watch のアプリを閉じていても文字盤が変わる
  - 腕を下ろした時・ロック中に、題名が伏せられる

## 5. うまくいかない時の戻し方

| 起きた事 | する事 |
|---|---|
| EAS が設定を読む所で止まる（`Failed to resolve plugin`） | 共有の `node_modules` で流している。組み立て用のフォルダーで `npm ci` |
| 署名・provisioning で落ちた | 同じ命令をもう一度、対話で。続くなら EAS の credentials の画面で 4 つ並ぶかを見る |
| App Group の登録で落ちた | Apple Developer の画面で `group.com.estep.travelratecamera.dev` を作り、4 つの ID に付ける（Human） |
| Swift のコンパイルで落ちた | §2 が抜けている。EAS で直しながら試さない |
| 入れたら DEV旅レートが起動しない | 前の DEV の Build（EAS `35223105…`）を入れ直す。いつものアプリには影響が無い |
| ウィジェット・Watch だけがおかしい | `eas.json` の `development-isolated` から `TABIRATE_APPLE_COMPANION` を外せば、前と同じ中身で作れる。その時は `build-scope.json` の印の一覧も一緒に直す |

## 6. 検証用と公開用を取り違えない決まり（決定 21）

- 検証用は内部の人だけに配る。TestFlight の外部のグループへ入れない。審査に出さない
- 使い終えた検証用は期限切れにする（TestFlight の画面・Human。`development-isolated` は TestFlight に載らないので、EAS の Build のページから消す）
- 保存していない変更が在る時は作らない（`check-build.mjs` が止める）
- 公開用に置く変数の一覧を `build-scope.json` の `expoDevNames.production` に決める（**未記入**）。検証用の印は、一覧に書いてあっても道具が止める
- 公開用は、上に加えて `npm run check:release`（`RELEASE_PREP.md` §3-1）
- 提案（まだ入れていない）：`eas.json` の `cli.requireCommit: true`。EAS の側でも未保存の変更を止められる。`eas.json` は公開の承認の対象なので、入れるかは Human

## 7. 後で足す物

- **共有メニュー（地図などから送る）**：入れるのは 13 言語の公開と同時（決定 28）。その時に ①`eas.json` の profile に `TABIRATE_SHARE_EXTENSION` を `"1"` で足す ②`build-scope.json` の印の一覧に足す ③`src/lib/proplus/share-target-static.test.mjs` の「まだ入れていない」の試験を、入れた形へ書き直す。名前はアプリの名前になる
- **公開用に入れる日**：Human が決めてから ①`app.config.js` の `appleTargetDirs`（`dev-isolated` 以外では止まる守り）②`eas.json` の `production` ③`scripts/release/release-scope.json` の `allowedExtensions` ④承認の取り直し、を一緒に変える

## 8. この PC で確かめた事・確かめていない事

- 確かめた：別のフォルダーに写した模型で `expo prebuild` を流し、①ウィジェットは本体の中・Watch アプリは本体の `Watch/` の中・文字盤は Watch アプリの中へ入る ②下限は iOS 16.4・watchOS 10.0 ③4 つの名前と App Group ④Watch アプリの親が `….dev` である事。Swift は文字の検査（括弧・名前・版の守り・題名を出さない所）だけ
- 確かめていない：Swift のコンパイル・署名・Apple への登録・端末への入り方・見た目・Watch との受け渡し・文字盤の更新の速さ・電池
- 気をつける事：手元で prebuild すると `targets/watch/Assets.xcassets` が出来る（plugin が作る絵）。commit しない。模型では本体の番号の欄（`CURRENT_PROJECT_VERSION`）が 1 のままだった。EAS は番号を target ごとに入れ直す（ソースで確かめた）が、できた物で本体と拡張の番号が同じかを見る
