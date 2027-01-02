# 次の検証用アプリ（ウィジェット・Apple Watch）を組み立てる手順（2026-12-26・準備の段）

**2026-12-29：組み立てを始めると決まった（Human・2026-12-28）。** Mac の検査（§2）は GitHub の Mac で流した（合格）。
**2026-12-30（Human）：今回は iPhone だけで組み立てる。** Apple Watch の登録と Watch の確認は後日。中身は変えない（ウィジェット・Watch アプリ・文字盤は入れたまま。署名に入れる端末が iPhone だけ）。流し方は §3 の 4-1、後日に Watch を足す時は §3 の 6。
**2026-12-30 の結果：出来た**（EAS `2402ff16`・commit `e0b39a1c`・6 分 53 秒）。1 回目（`ad2fc926`）は始めの `npm ci` で落ちた（§5 の表の 1 行。直した）。出来た物の中を見て、4 つの部品の名前・版・番号・App Group・署名の iPhone がそろっている事を確かめた。**実機に入れる事・動く事は、まだ確かめていない**。
§3 の対話の命令は、Apple へのログイン（パスワードと 2 段階の確認）だけを Human が打つ。ログインの記録がこの PC に残った後の質問への返事は、Claude Code が流してよい（パスワードの欄が出たら止める）。

- 作る物：いつものアプリの隣に並ぶ「DEV旅レート」（`com.estep.travelratecamera.dev`・profile `development-isolated`）。中にウィジェット 3 種類・Apple Watch アプリ・文字盤が入る（ほかに、全部の profile に入る部品：§9 の通知・§10 の端末の中だけの音声認識）
- ウィジェット・Watch については、公開用・いつものアプリ・ほかの profile は変わらない（印 `TABIRATE_APPLE_COMPANION` の無い組み立てには、部品も設定も入らない。通知の部品は §9 のとおり全部に入る）
- 見た目は仮（質問票 22 が未決）。値は `apple-shared/Look/TabirateLook.swift` の 1 つのファイルに集めてあり、決まったらそこだけを直す

## 0. 先に Human に聞く事：使える Mac が在るか

Apple Watch に入れるには、**組み立ての前に** Watch の UDID（端末の番号）が要る見込みで、それを調べるのに Mac が要る見込み（根拠は §3 の 3）。

- **① Mac が在る**（借りた物でもよい。ただし iPhone と Watch をその場でつなげる物。画面だけ借りる遠くの Mac では調べられない）：Watch の watchOS に合う版の Xcode を入れる → Watch の UDID とデベロッパモードの準備ができる。
  **Swift のコンパイルの検査もその Mac でできるので、§2 の GitHub の Mac は使わなくてよい**。検査までするなら Xcode 26.4 以上（Expo SDK 56 の下限）＝ macOS Tahoe 26.2 以上が入る Mac。UDID を調べるだけなら、もっと古くてもよい見込み
- **② Mac が無い**：iPhone の側（ウィジェット 3 種類・ロック画面）だけの確かめになる。Watch アプリ・文字盤・Watch との受け渡しは確かめられないまま残る

## 1. 始める前に決める事・書く事（未記入が残っていると道具が止まる）

| # | だれが | 事 | 今 |
|---|---|---|---|
| 1 | Human | 組み立ててよいか・Apple への登録をしてよいか（質問票 70） | **決定済み**（2026-12-28 に始めると決まった。検証用だけ） |
| 2 | Claude Code | EAS の今月の残りの回数（`eas account:usage`） | iOS は 3 / 15（残り 12・2026-12-30 の組み立ての後に見た。始めの `npm ci` で落ちた回は、まだ数に入っていない。1 月 1 日に戻る。超えた分の料金 0） |
| 3 | Claude Code | expo.dev の `development` に置いてよい変数の**名前**の一覧 → `scripts/build-prep/build-scope.json` の `expoDevNames.development`（無ければ `[]`）。値は書かない。**書いた後に commit・push する**（保存していない変更が在ると、道具が止める） | **0 個**（2026-12-29 に、値を画面に出さない形で名前だけを見た）→ `[]` と書いた |
| 4 | Human | 組み立ての記録を残す所（番号・profile・commit） | EAS の一覧で足りる見込み |
| 5 | Human | 入れる iPhone と Apple Watch（初代 Ultra 49mm・watchOS 10 以上）。**Watch の登録は、組み立ての前に必ず済ませる**（§3 の 3。後から足すと作り直しになり、回数がもう 1 回減る） | iPhone は登録済み（番号の終わり `001C`）。Watch は**未登録**（使う Mac は Mac mini）。**2026-12-30：今回は Watch を登録しないで組み立てる**（Human）。後日に足す時は、作り直しか署名のやり直しが要る（§3 の 6） |
| 6 | Human | `eas-cli` の版を 1 つに決め、登録から組み立てまで同じ版を使う。下の命令は `28.5.0`（2026-12-26 の最新。ここに書いた画面の動きも、この版の公開のソースで確かめた） | 流す日に確かめる |

気をつける事：
- **組み立ては失敗しても回数が減ると見ておく**。Expo の文書が「数えない」と書いているのは、作業が始まる前に取り消した物だけ
- **登録した端末は、年 100 台の枠を 1 台分使う。消しても・無効にしても、その年は戻らない**（Apple の文書。枠は iPhone・Apple Watch などの種類ごと。EAS の一覧から消しても同じ）

Apple のチーム ID は書かなくてよい見込み：plugin は「無い」と注意を出すが、EAS は組み立ての時に target ごとに署名とチームを割り当てる（EAS の公開のソースで確かめた。実際の組み立ては未確認）。

## 2. 先に無料の Mac の検査で、Swift の誤りを探す

使える Mac が在れば（§0 の ①）、GitHub の代わりにその Mac で、下のファイルの `run:` の命令を上から同じ順で流す（組み立て用の作業フォルダーで。`$RUNNER_TEMP` は空のフォルダー、`>> "$GITHUB_ENV"` の所は自分の画面の `export` に読み替える）。

`.github/workflows/apple-companion-compile.yml`（手で押した時だけ動く・秘密を使わない・4 つの仕事を同時に流す：論理の試験 10 分・ウィジェットと Watch 25 分・共有メニュー 25 分・本体 75 分が上限）。**main へ入れた（2026-12-29・`96062cd4`・このファイルだけ）**。流す時に選んだ branch の中身が使われるので、直しは main へ入れなくてよい。

**2026-12-29 の結果**（Xcode 26.6）：共通の論理の試験 24 件 失敗 0・ウィジェット／文字盤／Watch の 3 つとも 1 回目で通った（自分たちの Swift への注意 0）。本体のアプリ（手元の部品を含む。PDF の部品が入る前の `06f9443f`）も 1 回目で通った。共有メニューの部品（組み立てには入らない）も通った。その後、EAS の既定と同じ Xcode 26.4（17E202）・実機向け（Apple Watch Ultra 初代の `arm64_32` を含む）に合わせた。

1. 流す前に、この repo が公開のままかを見る（公開なら標準のランナーは無料。private なら仕事が始まらない守りも付けてある）：`gh repo view --json visibility`
2. 流す：`gh workflow run apple-companion-compile.yml --ref <branch> -f full_app=true`（同じ branch で続けて 2 回流すと、前の回が取り消される）
3. branch は、組み立てに出す commit と同じ物。部品や Swift を変えたら、流し直す
4. 見る物：①共通の論理の試験 ②ウィジェット・文字盤・Watch の 3 つが「通った」。落ちたら、画面に出る `error:` の行を Claude Code に渡す → 直す → もう一度
5. `full_app` の仕事も通す（橋渡しの部品 `modules/apple-companion`、§10 の `modules/on-device-speech`、§12 の `modules/pdf-preview` は、ここで初めてコンパイルされる。**② が通っても、この 3 つの確かめにはならない**）

ここが通るまで §3 へ進まない（EAS の回数を使わないため）。署名と Apple の登録は、この検査では分からない。

## 3. 組み立て（⚠ Human）

組み立て用の作業フォルダーを 1 つ作る。**ほかと共有の `node_modules` では作れない**（eas は手元で設定を読み、そこに plugin が無いと `Failed to resolve plugin` で止まる）。

1. 用意（Claude Code が用意してよい。`npm ci` はこのフォルダーの中だけ）
   - `build-scope.json` を埋めた commit を push しておく（§1 の 3） → その commit の作業フォルダーで `npm ci`
2. 検査（Claude Code が流してよい）
   - `npx eas-cli@28.5.0 env:list --environment development` で名前を見て（値を画面や記録に残さない形で。2026-12-29 は 0 個）、**名前だけ**を 1 行に 1 つ `names.txt`（repo の外）へ書く。1 つも無ければ「なし」と 1 行だけ書く（空のファイルは止まる）。値は貼らない・送らない（間違えて貼っても、道具は行の番号だけを出す）
   - `node scripts/build-prep/check-build.mjs --profile development-isolated --env-names <names.txt>` → 「合格」。不合格なら進まない
   - `npm test`・`npm run lint`・`npx tsc --noEmit`
3. ⚠ Human：**端末の登録（組み立ての前に必ず済ませる）**
   1. `npx eas-cli@28.5.0 device:list` で、iPhone が在るかを見る
   2. Mac で Watch の UDID を調べる：Watch とペアリングした iPhone を Mac につなぐ → Xcode の Window →「Devices and Simulators」（新しい版は「Device Hub」）→ Watch を選び「Identifier」を写す
   3. `npx eas-cli@28.5.0 device:create` → 手で入れる方法（Input）→ UDID・名前（例「Watch Ultra」）→ 種類は **「Not sure (leave empty)」**（Watch の選択肢は無い）
   4. Watch の「設定」→「プライバシーとセキュリティ」→「デベロッパモード」を入れる（Mac とのペアリングを始めた後に出る）

   | 確かな事（公式の文書か、`eas-cli` 28.5.0 の公開のソース） | 推測（組み立てるまで分からない） |
   |---|---|
   | 内部配布で入れられるのは、組み立ての時に profile に入っていた端末だけ（Expo） | Watch アプリと文字盤の profile には、**Watch の UDID** も要る。iPhone の登録だけでは Watch に入らない |
   | Apple Watch も、登録して内部配布に使える端末の種類の 1 つ（Apple） | 「Not sure」で登録した Watch を、Apple が Watch として受け付ける |
   | EAS の端末の種類は iPhone・iPad・Mac・Not sure だけ。UDID は 25 文字か 40 文字で、端末の種類とは照らさない | — |
   | Watch の UDID の調べ方として Apple が書いているのは、Mac の Xcode を使う方法だけ | Mac 無しで調べる方法は無い |
   | デベロッパモードは、Mac とのペアリングを始めた時か、前にした事が在る時だけ設定に出る（Apple） | 内部配布の Watch アプリを開くのに、Watch の側でもデベロッパモードが要る（iPhone は要る：Expo） |
4. ⚠ Human：`npx eas-cli@28.5.0 build --platform ios --profile development-isolated`（**対話で**。`--non-interactive` を付けない）
   - Apple へのサインインを聞かれる。App Group の登録と割り当ては、手元で対話で流した時だけ自動でできる（Expo の文書）
   - **端末を選ぶ画面では、4 つの名前の全部で、iPhone と Watch の両方に印を付ける**。本体（`….dev`）は前の profile が残っているので「The provisioning profile is missing the following devices」と出る → 「choose the devices to provision again?」に Yes → **Watch には印が付いていない**ので付ける
   - 対話でない流し方では、Watch は選ばれない（profile を直さないか、直しても選ぶのは iPhone と iPad だけ）
   - Apple の会員になったばかり・更新したばかりの時は、新しい端末の処理に 24〜72 時間かかる事が在る（Expo の文書）
   - 出てくる名前がこの 4 つだけである事を見る：`com.estep.travelratecamera.dev`・`….dev.widgets`・`….dev.watchkitapp`・`….dev.watchkitapp.widgets`。**`.dev` の付かない名前が出たら、作らずに止める**
   **4-1. iPhone だけで組み立てる時（2026-12-30 に、この形で流した）**
   - 作れる理由（`eas-cli` 28.5.0 の公開のソース）：4 つの部品とも、同じ「iOS の内部配布（ad hoc）」の署名で、端末は 1 台以上在ればよい。Watch の番号が在るかは、どこも見ていない
   - 先に `npx eas-cli@28.5.0 credentials -p ios` → `development-isolated` →「Build Credentials」→「All: Set up all the required credentials」で、**署名だけを用意する（組み立ての回数を使わない。処理は組み立てと同じ）**。iPhone には初めから印が付いているので、押さずに Enter（Space を押すと外れる）
   - 前から在った `….dev` の署名は、App Group を付けた時に Apple の側で無効になり、自動で作り直された
   - その後の `build` では、4 つとも「Would you like to reuse the profile?」に Yes
5. 記録：EAS の番号・commit・「検証用・審査に出さない」
6. **後日に Apple Watch を足す時**：3 の手順で Watch を登録 → 上の `credentials` の画面で、4 つの全部に iPhone と Watch の両方の印を付ける → もう一度 `build`（回数が 1 回減る）。組み立てずに署名だけをやり直す `eas build:resign` も在るが、部品が 4 つの物で通るかは確かめていない

見込みの回数：**2〜4 回**（1 回目は署名・登録で落ち得る。落ちた回も数に入れて、§1 の 2 の残りと比べる）。2 回続けて同じ所で落ちたら止めて調べる。

## 4. 確かめ方

- 入った：ホーム画面に「旅レートカメラ」と「DEV旅レート」が**並ぶ**。1 つに置き換わったら、すぐ止める
- 動かす：PC で `npm run start:dev-isolated`（印は付けない。JS の側に要らない）→ DEV旅レートを開く → 設定の「DEV版：プランの切り替え」で Pro+
- ウィジェットの一覧に 3 つ出る・Watch に「DEV旅レート」が入る・文字盤の一覧に出る
- 確かめる項目は設計 `pp12-16-widgets-watch-design-2026-12.md` §6-4（W-1〜W-8・A-1〜A-6）。足す物：
  - 先の日の「次の予定」は**日付だけ**（時刻も残り時間も出ない）。その日になれば時刻が出る
  - 小さいウィジェットの印は押せない（押すとアプリが開く）。中と大は、iOS 17 以上で押せる
  - iOS 16 の端末（無ければ、Mac の Simulator。Xcode 26 は iOS 15 以上の Simulator を動かせる）：**3 種類を置いて、落ちずに中身が出る**。印を押せる部品（`Button(intent:)`）は iOS 17 からの物で、版の分け方は Apple の例と同じ形（`if #available(iOS 17.0, *)` の中だけ）にしてあるが、iOS 16 で動く事は確かめていない。設定では選べない（リストは「両方」・クイック起動はカメラ）
  - Watch：iPhone の機内モードで印を付ける → 戻すと iPhone に入る。Watch のアプリを閉じていても文字盤が変わる
  - Watch：Watch アプリを消して入れ直し、iPhone のアプリを開くと、また中身が届く（同じ中身でも省かれないように、送るたびに変わる印を付けてある。届く事は未確認）
  - 腕を下ろした時・ロック中に、題名が伏せられる。ロック中のウィジェットで、VoiceOver が持ち物・買い物の題名を読み上げない

## 5. うまくいかない時の戻し方

| 起きた事 | する事 |
|---|---|
| EAS が設定を読む所で止まる（`Failed to resolve plugin`） | 共有の `node_modules` で流している。組み立て用のフォルダーで `npm ci` |
| 始めの `npm ci` で落ちた（`Missing: … from lock file`。2026-12-30 の 1 回目） | EAS は npm 10、この PC は npm 11 で、lock の読み方が違う。`npx npm@10.9.4 install --package-lock-only` で lock を直し、増えた物と版の変わった物を見る。`src/config/lock-eas-npm.test.mjs` が、同じ形を手元で見つける |
| 署名・provisioning で落ちた | 同じ命令をもう一度、対話で。続くなら EAS の credentials の画面で 4 つ並ぶかを見る |
| App Group の登録で落ちた | Apple Developer の画面で `group.com.estep.travelratecamera.dev` を作り、4 つの ID に付ける（Human） |
| Swift のコンパイルで落ちた | §2 が抜けている。EAS で直しながら試さない |
| iPhone には入るが Watch に入らない | expo.dev の Build の画面で、Watch の UDID が入っているかを見る。無ければ §3 の 3 → 4 の端末を選ぶ画面からやり直す（作り直しになる） |
| 入れたら DEV旅レートが起動しない | **消さずに**止めて知らせる（消すと、中の試しの旅行と記録も消える）。前の DEV の Build（EAS `35223105…`）は期限切れ（2026-12-15）で、入れ直せない見込み。直して組み立て直す。いつものアプリには影響が無い |
| ウィジェット・Watch だけがおかしい | `eas.json` の `development-isolated` から `TABIRATE_APPLE_COMPANION` を外せば、前と同じ中身で作れる。その時は `build-scope.json` の印の一覧も一緒に直す |

## 6. 検証用と公開用を取り違えない決まり（決定 21）

- 検証用は内部の人だけに配る。TestFlight の外部のグループへ入れない。審査に出さない
- 使い終えた検証用は期限切れにする（TestFlight の画面・Human。`development-isolated` は TestFlight に載らないので、EAS の Build のページから消す）
- 保存していない変更が在る時は作らない（`check-build.mjs` が止める）
- 公開用に置く変数の一覧を `build-scope.json` の `expoDevNames.production` に決める（**未記入**）。検証用の印は、一覧に書いてあっても道具が止める
- 公開用は、上に加えて `npm run check:release`（`RELEASE_PREP.md` §3-1）
- `eas.json` に `cli.requireCommit: true` を入れた（決定 21 の「保存していない変更が在る時は作れない」・2026-12-26）。EAS は、最後の commit の中身だけを送る。未 commit の変更が在ると、対話では「commit するか」を聞く（**そこで commit させず、止めて見直す**）。対話でない時は止まる。公開の承認の指紋は `eas.json` の中身を含まない。`check:release` は作業フォルダーの、Build の番号の照合は Build の commit の `eas.json` に、同じ検査を通す。見るのは、`build.production` の形（違えば不合格。決まった形の定義は指紋に入る）と `cli.requireCommit`（無ければ注意だけ）

## 7. 後で足す物

- **共有メニュー（地図などから送る）**：入れるのは 13 言語の公開と同時（決定 28）。その時に ①`eas.json` の profile に `TABIRATE_SHARE_EXTENSION` を `"1"` で足す ②`build-scope.json` の印の一覧に足す ③`src/lib/proplus/share-target-static.test.mjs` の「まだ入れていない」の試験を、入れた形へ書き直す。名前はアプリの名前になる
- **公開用に入れる日**：Human が決めてから ①`app.config.js` の `appleTargetDirs`（`dev-isolated` 以外では止まる守り）②`eas.json` の `production` ③`scripts/release/release-scope.json` の `allowedExtensions` ④承認の取り直し、を一緒に変える

## 8. この PC で確かめた事・確かめていない事

- 確かめた：別のフォルダーに写した模型で `expo prebuild` を流し、①ウィジェットは本体の中・Watch アプリは本体の `Watch/` の中・文字盤は Watch アプリの中へ入る ②下限は iOS 16.4・watchOS 10.0 ③4 つの名前と App Group ④Watch アプリの親が `….dev` である事。Swift は文字の検査（括弧・名前・版の守り・題名を出さない所）だけ
- 確かめていない：Swift のコンパイル・署名・Apple への登録・端末への入り方・見た目・Watch との受け渡し・文字盤の更新の速さ・電池
- 気をつける事：手元で prebuild すると `targets/watch/Assets.xcassets` が出来る（plugin が作る絵）。commit しない。模型では本体の番号の欄（`CURRENT_PROJECT_VERSION`）が 1 のままだった。EAS は番号を target ごとに入れ直す（ソースで確かめた）が、できた物で本体と拡張の番号が同じかを見る

## 9. 通知の部品（H-X04・PP-03・決定 18。2026-12-27）

- `expo-notifications` 56.0.15 を入れ、口をつないだ（設計 `world-data-architecture-2026-12.md` §5-4 の追記）。**次の組み立てから、全部の profile に入る**。前の開発用アプリで新しい JS を動かしても、本体は読まず、何も変わらない
- **Apple への登録は増えない見込み**：端末の中の通知だけなので、プッシュ通知の印（`aps-environment`）を `modules/local-notifications` の plugin が全部の設定で外す。§3 の 4 で Apple の画面に Push Notifications の capability や鍵の登録が出たら、進めずに止める
- 確かめた：`expo config --type introspect` を、直す前（`b5174609`）と後で、`eas.json` の 5 つの profile と env なしの 6 通りで比べた。iOS と Android の結果（Info.plist・entitlements・manifest ほか）は同じ。違いは plugin の一覧・plugin の版の記録・autolink の一覧（`expo-notifications`・`expo-application`・`expo-document-picker`）だけ
- 確かめていない：組み立て・署名・実機での予約と表示と許可と押した時の画面の移り方。
- **プッシュ通知の鍵は作らない**：`eas.json` に `cli.promptToConfigurePushNotifications: false` を足した。Expo の文書では、`expo-notifications` が依存に在ると、iOS の署名を用意する時に、プッシュ通知の鍵を作るかを聞かれる。`false` で聞かれない。それでも聞かれたら、作らずに止める。この欄は公開の承認の指紋にも `check:release` の検査にも入らない（`scripts/release/release-lib.mjs`）
- 提出の後に Apple から「プッシュ通知の印が無い」（ITMS-90078）の知らせが来ても、`aps-environment` を足さない（端末の中の通知だけのため。知らせが来るかは未確認）

## 10. 端末の中だけの音声認識の部品（PX-04 A2・2026-12-27）

- `modules/on-device-speech`（pod の名前 `TabirateOnDeviceSpeech`・使う framework は Speech と AVFoundation・下限 iOS 16.4）。会話の翻訳だけが使う。詳しくは、その `README.md`
- **次の組み立てから、全部の profile に入る**（`production` も。`modules/` は自動で拾われ、印では分けられない）。公開の形の画面は変わらない（`AI_CONVERSATION_READY = false`）。部品の無い前の開発用アプリで新しい JS を動かしても、今と同じ「確認できない」になる見込み
- 会話を公開する条件の実機の確かめ（決定 76）は、この部品が入った組み立てが要る。手順は README の「実機の確認」
- 許可の文・依存・entitlements・Apple の登録は増えない（マイクと音声認識の文は前から在る）
- privacy manifest は足さない：Apple の「理由の要る API」（ファイルの日時・起動からの時間・空き容量・使っているキーボード・UserDefaults）を、この部品の Swift は使っていない（文字で確かめた）
- `scripts/release/`・`scripts/build-prep/` の道具は、手元の部品の一覧を持っていない（この部品を数える所は無い）。許可の API を使ってよいファイルは `scripts/i18n/permission-uses-core.mjs` の `NATIVE_PERMISSION_FILES` が見る（`npm test`）
- **Mac の検査**：§2 の 5（`full_app`）だけがこの部品をコンパイルする
- **組み立てがこの部品で落ちた時**（`error:` の行が `modules/on-device-speech/` の時）：直せなければ、**取り込みの merge の commit を 1 つだけ戻す**：`git log --merges --oneline --grep="feat/a2-module" -1` で番号を見て、`git revert -m 1 <番号>`（フォルダー・入口・試験・文書が一緒に戻り、会話は前の「確認できない」に戻る。翻訳タブ・DB は関係しない）。そのために、`feat/a2-module` にほかの変更を混ぜない
- 検品の記録：`StartError` の値を消すような、組めない Swift でも試験は通る。**試験の合格は、コンパイルの保証にならない**
- 確かめた：`expo-modules-autolinking search --platform apple` がこのフォルダーを拾う。Swift は読み直しと文字の検査だけ
- 確かめていない：Swift のコンパイル・署名・実機の動き

## 11. 次の組み立てから入る物（2026-12-27・添付の写真）

- 写真を小さくする部品 `expo-image-manipulator` 56.0.15（全部の profile。許可・plugin・Info.plist の変更は無い）。前の開発用アプリで新しい JS を動かすと、部品は読まず、写真はそのまま保存する
- 「写真へ追加」の許可の文 `NSPhotoLibraryAddUsageDescription`（`app.json` の `ios.infoPlist`＝全部の profile。13 言語の文は `locales/ios/`）。アプリが許可を求める所は増えない：共有の窓で「画像を保存」を選んだ時に、iOS が使う
- `CFBundleAllowMixedLocalizations: true`（`app.config.js` が `locales` を足す時だけ。今の公開用の設定は変わらない）
- 実機で確かめる（未確認）：大きい写真を付けて開き、小さい字と QR コードが読める／48MP の写真で落ちない／「ファイルを追加」で画像を付けて、詳細の共有 →「画像を保存」を押して落ちず、確認の文が出る

## 12. PDF をアプリの中で見る部品（PP-07・2026-12-28 Human）

- `modules/pdf-preview`（pod の名前 `TabiratePdfPreview`・使う framework は QuickLook と UIKit・下限 iOS 16.4）。添付の詳細の「PDFを見る」だけが使う。詳しくは、その `README.md`
- **次の組み立てから、全部の profile に入る**（`production` も。`modules/` は自動で拾われ、印では分けられない）。部品の無い前の開発用アプリで新しい JS を動かすと、今の「ほかのアプリで開く・共有」だけになる
- 許可の文・依存・entitlements・Apple の登録は増えない
- privacy manifest は足さない：Apple の「理由の要る API」（ファイルの日時・起動からの時間・空き容量・使っているキーボード・UserDefaults）を、この部品の Swift は使っていない（文字で確かめた）
- **Mac の検査**：§2 の 5（`full_app`）だけがこの部品をコンパイルする
- **組み立てがこの部品で落ちた時**（`error:` の行が `modules/pdf-preview/` の時）：直せなければ、**取り込みの merge の commit を 1 つだけ戻す**：`git log --merges --oneline --grep="Merge branch 'feat/pdf-preview' into" -1` で番号を見る。出てきた 1 行が `into feat/next-stage2` で終わる事を見てから、`git revert -m 1 <番号>`（部品・画面・文・試験・文書が一緒に戻り、詳細の画面は今の「ほかのアプリで開く・共有」に戻る。DB と保存した添付は関係しない）。そのために、`feat/pdf-preview` にほかの変更を混ぜない
- 確かめた：`expo-modules-autolinking search --platform apple` がこのフォルダーを拾う。Swift は読み直しと文字の検査だけ
- 確かめていない：Swift のコンパイル・署名・実機の動き

## 13. PC の配信が要らない DEV旅レート（2027-01-02 Human 決定）

- **何か**：いつもの DEV旅レートは、画面の中身（JS）を PC の配信から読む。この版は中身をアプリに入れた Release の組み立てで、PC が無くても開く。profile は `standalone-isolated`
- **データ**：Bundle ID・チーム・App Group がいつもの DEV旅レートと同じ。**消さずに上から入れると、旅行・記録・表紙が残る**（同じアプリの更新になる）。別の Bundle ID で並べて入れる形は、今のデータが入らないので取らなかった
- **入れ替わりになる**：いつもの DEV旅レート（PC につながる版）と同じアプリなので、両方は入らない。PC につながる版へ戻す時は、`development-isolated` の組み立てを上から入れる。データの置き場は同じだが、**戻す向きはまだ試していない**：Build 番号 1 の前の版（`2402ff16`）は番号が下がる上書きになる。入らない時は、消さずに組み立て直す（枠を 1 回使う）
- **印**：`EXPO_PUBLIC_TABIRATE_STANDALONE=1`（`src/config/feature-flags.ts` の `STANDALONE_DEV`）。Release では `__DEV__` が false になるので、検証に要る物だけをこの印で開く：Pro+ の入口・プランの切り替え・無料版の上限を外す・13 言語・見本の AI と為替。開発の道具（OCR の比較・翻訳の PoC・ログ・開発用の中継の URL）は出ない
- **公開用へ漏れない守り**：①ほかの profile か、`TABIRATE_APP_VARIANT` の無い組み立てに印が入っていたら、`app.config.js` が止める ②expo.dev の環境に印が在れば `check-build.mjs` が止める ③プランの切り替えは、埋め込みの Bundle ID の鍵も要る ④公開用の検査（`scripts/release/`）が、フラグの式と、production の env に知らない欄が無い事を見る
- **DB の守り（HX-1）は外していない**。鍵 2 つ（埋め込みの `extra.appVariant` と Bundle ID）が合うので開く
- **組み立て番号**：この profile だけ `autoIncrement` を付ける。今までの DEV旅レートは全部 Build 1 で、同じ番号の物を上から入れる形だった（入りはするが、どちらが入っているかを番号で見分けられない）。この版は 2 から
- **上から入れて残るかを確かめた範囲**：シミュレーター（Mac の検査）で、旅行・表紙・記録・写真のファイルを入れてから上から入れ直し、残る事まで。開発用クライアントの上に Release を入れる形は、コードで確かめた（DB・設定・写真・表紙の置き場は `__DEV__` でも印でも分かれない。開発の部品も置き場に触らない。記録の写真は表示の時に今の置き場へ組み直し、表紙はファイル名だけを持つ）。**iPhone の実機では、入れて見るまで分からない** → 入れる前に iPhone のバックアップを取る。入らない時に、今の DEV旅レートを消さない（消すとデータも消える）
- **歯車のボタン**：右上の灰色の丸い歯車は、開発の部品（`expo-dev-menu`）が画面に浮かべる物で、公開用にも、この版にも入らない。PC につながる版では、次の組み立てから `EXDevMenuShowFloatingActionButton: false` で出さない（メニューは端末を振るか、3 本の指の長押し）

**組み立てる前の確かめ**（無料。EAS の枠を使わない）：Mac の検査を `standalone=true` で流す。Release で実機向けとシミュレーター向けに組み、シミュレーターで開いて、動き続ける事・DB が版 8 になる事・上から入れ直しても旅行が残る事を見る

```
gh workflow run apple-companion-compile.yml --ref <branch> -f full_app=false -f standalone=true
```

**組み立て**：署名は 4 つの名前とも用意が済んでいるので、対話は要らない

```
node scripts/build-prep/check-build.mjs --profile standalone-isolated --env-names <names.txt>
npx eas-cli@28.5.0 build --platform ios --profile standalone-isolated --non-interactive --freeze-credentials
```

**出来た ipa の確かめ**：zip として開き、`node tools/native-check/standalone-app.mjs "Payload/<名前>.app"`。入れるページの期限は、組み立てから 14 日
