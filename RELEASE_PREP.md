# 旅レートカメラ production Build前 技術設定監査（2026-09-12）

Preview Build `fa58940a-03c5-4d70-8d4b-16bc588cc1a5`（commit `ba2153a`）時点での、
**repo／EAS側の技術設定**の監査結果。

> **【2026-12-24】§1〜§8 は 2026-09-12 の版（Free・Pro だけ）の監査の記録。** 3 プランの初回公開の判定と Build の前提は、Vault の `旅レートカメラ_3プラン初回公開_準備状況・公開判定・Human判断_2026-12-02` と索引（`…全要求追跡索引_2026-12-03`）の §0・§4 が正。次の本番の Build の前に、`app.config.js`・`eas.json`・権限の文・ネイティブの部品で §2・§6〜§8 をやり直す（この文書の「合格」を引き継がない）。§9 は今も有効。

## このファイルの位置づけ（重要）

**App Store提出文言の正本はここではない。**

| 内容 | 正本 |
|---|---|
| アプリ名・サブタイトル・説明文・キーワード・スクショ構成／文言・App Privacy申告事実・ASC入力値・審査注意事項 | Vault `AI-Workflow-System/07_project-kits/tabirate-camera/旅レートカメラ_AppStore提出パッケージ_2026-09-12.md`（**2026-09-12新設**。旧`…提出文書セット_2026-09-11.md`はsuperseded） |
| 公開URL・連絡先 | Vault `旅レートカメラ_公開用連絡先・URL管理メモ.md`（アプリ側の実体は `src/config/external-links.ts`） |
| 実機／Sandbox確認手順 | 本repo `TEST_CHECKLIST.md` |
| 仕様 | `design/旅レートカメラ_実装引き継ぎ資料.md` |

本ファイルが扱うのは、上記のどれにも属さない **`app.json`／`eas.json`／EAS credentials／
環境変数といったrepo側の技術設定**に限る。重複正本を作らないため、文言類はここに書かない。

> **【2026-09-12更新】buildNumber方針はHuman確定済み・`eas.json`へ適用済み。**
> 詳細は§1参照。`app.json`は今回も変更していない（`version`・`ios.buildNumber`とも無変更）。

---

## 1. buildNumber（【2026-09-12更新】Human確定・適用済み）

**決定：案A（EAS `autoIncrement`）を採用。** `eas.json` production profileへ
`"autoIncrement": true`を追加済み（他profileには追加していない）。目的は、App Store提出のたびに
同一CFBundleVersionが再利用されて2回目以降のupload/submissionが詰まるのを防ぐこと。

| 項目 | 現状 |
|---|---|
| `expo.version` | `1.0.0`（無変更） |
| `expo.ios.buildNumber` | 無変更（`app.json`にキー自体が無い） |
| `eas.json` production の `autoIncrement` | **`true`（設定済み）** |
| `cli.appVersionSource` | 無変更（今回Human承認外のため未設定のまま） |
| 今回のPreview Buildの buildNumber | `1`（EASが既定値として付与。このBuildより前の状態） |

`eas config --profile production --platform ios` で解決結果を確認済み：
`{"credentialsSource":"remote","distribution":"store","autoIncrement":true,"resourceClass":"default"}`。
`preview`／`development`profileには`autoIncrement`は付いていないことも確認済み。

### 何が起きるか（背景・参考）

App Storeは、**同一`version`内で`buildNumber`（CFBundleVersion）が一意かつ増加**していることを要求する。
`autoIncrement`により、EASがリモート側でbuildNumberを保持し、production Buildのたびに自動で+1する。
`app.json`に数値を書かないため、手で上げ忘れる事故が構造的に起きない。`version`（`1.0.0`）は
この変更では変わらない（マーケティング版数はHumanが上げたいときだけ上げる）。

---

## 2. production config 監査結果

| 項目 | 現状 | 判定 |
|---|---|---|
| bundle identifier | `com.estep.travelratecamera` | OK（preview Buildで実績あり） |
| Apple Team | `2R4LUXPDQ2`（Mitsunari Endo・Individual） | OK |
| Distribution Certificate | 有効・期限 2027-06-05 | OK |
| Provisioning Profile | active・期限 2027-06-05（**ad hoc**） | preview用。store配信用はEASが別途作る |
| 登録デバイス | 1台（`00008140-...001C`） | preview用。production(store)には不要 |
| `ITSAppUsesNonExemptEncryption` | `false` を明示済み | OK（輸出コンプライアンス質問に自動回答） |
| icon | `./assets/images/icon.png`（**2026-10-01に正式採用iconへ置換：1024×1024 / colortype 2 = RGB・alphaなし**） | 実機の見え方はPreview `be61a603`でHuman確認待ち（§7-1） |
| splash（iOS） | 画像なし・背景色`#0E9488`（アプリの緑）のみ | OK（§7-2。2026-12-28 Human の決定で青から緑へ） |
| SDK / RN | Expo 56.0.0 / RN 0.85.3 | OK |
| `eas.json` の `submit.production` | **空 `{}`** | 要設定（§3） |
| EAS環境変数 `preview` | `EXPO_PUBLIC_REVENUECAT_IOS_KEY` 設定済み（sensitive） | OK（値は未表示） |
| EAS環境変数 `production` | 同上 設定済み（sensitive） | OK（値は未表示） |

### 権限（Info.plist usage description）

4種すべて日本語で設定済み。審査で理由不足を指摘されにくい記述になっている。
ただし**設定されている経路が2通りある**（2026-09-12実測で判明）。最終的な有無は
**ビルド後のIPAのInfo.plistでしか確認できない**点に注意。

| 権限 | 文言 | 設定経路 |
|---|---|---|
| カメラ | カメラで値札やメニューを読み取り、通貨の換算や翻訳、商品の写真の撮影、旅行の添付の撮影に使用します（**PP-07：旅行の添付の写真をその場で撮る入口を足したので「旅行の添付の撮影」を足した。次の Build の Info.plist の文が変わる**。以前の履歴：2026-10-05：スマートカメラ・カメラ翻訳追加に伴い更新。**2026-12-05（GX-17p）：H-GX17p-4 の承認で商品の写真の撮影を足し、H-X41 ①の承認（「実際の機能に合わせる」。①は「カメラに『円換算』が在る」を名指ししていた。H-GX17p-1 の番号での個別の承認ではない）に含まれるものとして「円換算」を基準通貨によらない「通貨の換算」にした。旧い文は「…円換算や翻訳に使用します」。次の Build の Info.plist の文が変わる**） | `expo-camera` plugin props → **prebuild時に注入** |
| フォトライブラリ | 写真ライブラリで選んだ画像を、記録の写真や旅行の添付として追加したり、写真の文章を翻訳したりするために使用します（2026-10-05：写真翻訳追加に伴い更新。**2026-12-05（GX-17p 中②）：写真ライブラリを選ぶ用途の全部＝記録の写真・Pro+ の添付・写真翻訳に合わせて書き直した。`app.json` の `photosPermission` を直したので、次の Build の Info.plist の文が変わる**。`expo-image-picker` は iOS 14 以降 PHPicker で開き写真の確認は出ない見込み＝TEST_CHECKLIST #149 確認⑧） | `expo-image-picker` plugin props → **prebuild時に注入** |
| マイク | 音声入力で話した内容を翻訳するためにマイクを使用します | `expo-speech-recognition` plugin → **評価済みconfigに出現**（`eas config`で実測確認済み） |
| 音声認識 | 話した内容を文字に変換して翻訳するために音声認識を使用します | 同上 |

> マイク権限は「自動注入されていないか」を心配する対象ではなく、**翻訳ページの音声入力のために
> 意図して注入している**もの（用途文言つき）。旧チェック項目の懸念はこれで解消している。

---

## 3. `eas submit` 設定（未設定・要Human情報）

`eas.json`の`submit.production`が空のため、`eas submit`実行時にApple ID等を毎回対話で聞かれる。
設定には以下が必要（**いずれも本repoに書かない・Secret扱い**）:

- Apple ID（App Store Connect アカウント）
- **App Store Connect の App ID（`ascAppId`）** ← ASC上でアプリレコードを作成して初めて確定する
- Apple Team ID：`2R4LUXPDQ2`（判明済み）

**ASC上のアプリレコードが未作成なら、それがHuman作業の最初の1歩。**

> **2026-10-25追記（現状）**：ASCアプリレコードは**作成済み**（2026-10-22 Human確認：Apple ID／`ascAppId` **6788988252**・SKU `travelratecamera-ios`・iOSバージョン「1.0」提出準備中）。Production Build 1.0.0 (4)（`619c292d`）はASCへアップロード済みでTestFlight配布中。`submit.production` は空のまま（記載はHuman GO）。上の「未作成」は2026-09-12時点の記述。提出物・残作業の現在地はVault `旅レートカメラ_AppStore提出パッケージ_2026-09-12.md` §0・§G

---

### 3-1. 検証用の Build を審査に出さないための検査（T32・読むだけ）

`testflight-proplus-qa` の Build は、正式版と同じ bundle ID・同じ Build 番号の列に並ぶ。

**上から順に流す。** 命令の中の版 `1.0.0`・番号 `12` は例。その時の値に置き換える。

1. 出したい中身を commit・push し、`git fetch` → `npm test` → `npm run check:release`。**1 回目は不合格で正しい**。理由が「まだ Human の承認が無い」だけになるまで直し、出た指紋（16 文字）を `scripts/release/release-scope.json` の `humanApproval` に Human の決定として書く。記入例：

   ```json
   "humanApproval": { "status": "済", "by": "えん", "date": "2026-12-24", "fingerprint": "0123456789abcdef" }
   ```

2. 承認を commit・push し、もう一度 `git fetch` → `npm run check:release`。合格になる事
3. 合格の結果と `git rev-parse HEAD` の commit の番号を作業ログに残す
4. **その commit から** Build する（Human）。承認の前の commit で作った Build は、後で承認しても不合格のまま。版・値・`allowedExtensions`・道具の固定の一覧のどれかを変えたら、1 からやり直す
5. 提出の前の検査は、**Build の commit を開いたフォルダー**で流す（Build に使ったフォルダーを動かしていなければそのまま。進めた後なら `git switch --detach` に 3 の番号を付けて戻す）
6. 一覧を repo の外へ書き出して照合する（Human。Git Bash で。`--limit` を付けないと 10 件しか出ない）

   ```sh
   git fetch
   npx eas-cli build:list -p ios --limit 50 --json > ~/trc-build-list.json
   node scripts/release/check-build-number.mjs ~/trc-build-list.json --build 12 --version 1.0.0
   ```

7. 「一覧に無い」か「ちょうど 50 件」の時は、番号で絞って書き出し直し、6 の照合をもう一度流す（`--app-build-version` は手元の eas-cli 20.0.0 の `eas build:list --help` で確かめた。`npx` で別の版が動く時はその版の `--help` で確かめる）

   ```sh
   npx eas-cli build:list -p ios --app-build-version 12 --limit 50 --json > ~/trc-build-list.json
   ```

8. ipa が手元にある時は `node scripts/release/check-ipa.mjs` にそのファイルを渡す（出た `CFBundleVersion` が 6 の番号と同じ事も見る）。内部配布（ad hoc）の ipa は不合格

見る物：

- `check:release`：公開の設定 11 個が決めの表と一致・開発と検証用でだけ開く物が固定の式のまま・`src/config/` に知らない公開フラグや `export {…}`・`.native` などの横のファイルが無い・`app.config.ts` などの別の設定ファイルが無い・`eas.json` の production が決まった形・版と bundle ID・未 commit や隠れた変更（skip-worktree・assume-unchanged・`.git/info/exclude`）が無い・push 済み・承認
- `check-build-number`：一覧の行（production・store・完了）に加えて、**その Build の commit の中身に `check:release` と同じ中身の検査**（承認を含む）を通す。この道具が入る前の commit の Build は不合格になる
- `check-ipa`：bundle ID・版・表示の名前・言語・背景の動作・開発の版の印・JS の束の中の検証用の接続先（在れば不合格）・内部配布でない事・拡張（`.appex`・Watch・App Clip）が決めの表の `allowedExtensions`（今は空）と過不足なく同じ事（拡張を有効にする時は、bundle ID をこの一覧に足す。承認は取り直し）・許した拡張の版と Build 番号が本体と同じ事
- `check-ipa` のプッシュ通知の検査：本体と拡張の実行ファイルの署名の権利に `aps-environment` があれば不合格（XML と DER）。署名の権利が読めない時も不合格。プロファイル（`embedded.mobileprovision`）だけに在る・読めない時は参考。

結果の読み方：

- 不合格（終了コード 1）なら、その Build は作らない・出さない。理由の行を直して流し直す。「読めない」「不明」も不合格
- `check-build-number` の合格に「未 commit の変更が入っていない証拠ではない（E10）」の注意が出たら、Build の直前の `git status` が空だった事を Human が別に確かめる
- 固定の一覧で落ちた時（普段の開発）：わざと変えたなら `scripts/release/release-lib.mjs` の `FIXED`・`FIXED_STATEMENTS`（eas.json の欄は `PRODUCTION_RULE`）を直し、`src/config/release-check.test.mjs` を流す。公開の範囲が変わるなら Human の決定のうえで `SETTINGS`・決めの表・`design/t05` の表にも足す（どれを直しても承認は取り直し）
- `check-ipa` の合格は、検証用の Build ではない証拠ではない。見分けるのは `check-build-number`
- **全部合格でも、審査に出すのは Human**（TestFlight の実機の確認も省かない）

## 4. RevenueCat（コード側の定義・実設定はHuman確認）

`src/config/revenuecat.ts`:

| 項目 | 値 |
|---|---|
| Entitlement ID | `pro` |
| Offering ID | `default` |
| 月額 Product ID | `com.estep.travelratecamera.pro.monthly` |
| 年額 Product ID | `com.estep.travelratecamera.pro.yearly` |
| iOS API Key | 環境変数 `EXPO_PUBLIC_REVENUECAT_IOS_KEY`（preview/production両方に設定済み） |

**アプリ内の価格表示はRevenueCatの`priceString`を使い、コードに固定値を持たない。**
したがって表示金額の正しさは RevenueCat Dashboard と App Store Connect の設定で決まる。

Human側で一致を確認する項目（Dashboard操作はHuman-only）:

- ASCに上記2つのProduct IDが**同じ綴りで**登録されている
- 価格が **月額 ¥500 / 年額 ¥4,000**
- RevenueCatのEntitlement `pro` に両Product IDが紐付いている
- Offering `default` に月額・年額のPackageが入っている

→ 実機での確認手順は `TEST_CHECKLIST.md` **#27〜#29, #30〜#36**。

---

## 5. 提出に必要な公開URL（**充足済み**）

LPはVercelで公開済み。2026-09-12 時点で全URL **HTTP 200** を確認:

| 用途 | URL | 状態 |
|---|---|---|
| プライバシーポリシー | `https://travel-rate-camera-lp.vercel.app/privacy` | 200 |
| 利用規約 | `https://travel-rate-camera-lp.vercel.app/terms` | 200 |
| サポート | `https://travel-rate-camera-lp.vercel.app/contact` | 200 |
| ライセンス | `https://travel-rate-camera-lp.vercel.app/licenses` | 200 |

アプリ側の参照は `src/config/external-links.ts`（単一ソース）。

> **注意**：LP repoの`master`へのpushはVercelの自動デプロイに直結する。
> 2026-09-12のLP全面再構築commit（`b24451b`）は、push時点で**本番へ反映済み**。

---

## 6. production Build 実行の前提条件（現状）

| # | 条件 | 状態 |
|---|---|---|
| 1 | 最新Preview Buildが成功している | **✅ 完了**（`fa58940a` / `ba2153a`） |
| 2 | Human実機確認でrelease blockerなし | ⬜ **未**（`TEST_CHECKLIST.md` 54項目） |
| 3 | Sandbox購入／復元がOK | ⬜ **未**（同 #27〜#36） |
| 4 | production config確認完了 | **✅ 本ファイルで完了**（残りは#5） |
| 5 | buildNumber方針確定・`eas.json`適用 | **✅ 完了**（本ファイル§1・2026-09-12） |

**1〜5がすべて揃い、HumanがGOを出すまで production Build は実行しない。**
App Store submission も同様にHuman承認後。

> **GX-02 の iOS の対応言語（2026-12-01 追加）**：`CFBundleLocalizations`（iOS の「設定 → 旅レートカメラ → 言語」）は `eas.json` の `development` の env `TABIRATE_IOS_LANGUAGE_MENU=1` の時だけ `app.config.js` が足す。production・preview・`testflight-proplus-qa` は Build 9 と同じく宣言しない（`SHOW_MULTILINGUAL_UI=false` の間に言語のメニューを出すと「英語を選んでも画面は日本語」になるため）。**多言語を公開する production Build の前に**、本番にも宣言するか（権限の説明文・アプリ名の他言語＝`locales` と一緒に）を決める。`expo-localization` 自体は全プロファイルに入るが、本番の JS は端末の言語を読まない（`src/i18n/index.ts` の `deviceTags`）。

---

## 7. icon / splash / 権限の詳細監査（2026-09-12 追加）

### 7-1. icon のalpha（**release blockerではないが要IPA確認**）

> **2026-10-01更新**：正式採用iconへ置換し、元ファイル自体を**RGB（colortype 2）・alphaなし**にした。下記の「Expoがalphaを除去する想定」に依存しなくなった（IPAでの最終確認項目としては残す）。

- 実測：`assets/images/icon.png` は **1024×1024・PNG colortype 6（RGBA）＝alphaチャンネルあり**
- App Storeは**alpha付きのApp Iconを受け付けない**（アップロード時に弾かれる）
- ただしこのprojectは **CNG（`ios/`ディレクトリを持たない managed構成）** のため、
  prebuild時にExpoがicon生成処理でalphaを合成・除去する。**そのまま提出できる想定**
- **判定：blockerではない。** ただし「想定」であって実測ではないため、
  production Build後のIPAで最終確認する（下記7-4）

### 7-2. iOS splashに画像が設定されていない（**決定済み：案A・2026-12-28**）

> **2026-12-29更新**：Human の決定（2026-12-28）で案A（色だけ緑 `#0E9488` へ）。`app.json` と、起動の直後にアプリの中で重ねる板（`src/components/animated-icon.tsx`。前は同じ青を別に持っていた）の両方を直した。2 つの色がそろっている事は `src/config/launch-color.test.mjs` が見る。次の組み立てから入る。以下は決める前の記録。

実測で判明した事実：

- `app.json` の `expo-splash-screen` 設定は `backgroundColor: "#208AEF"` と **`android.image`** のみ
- iOS側の解決ロジック（`node_modules/expo-splash-screen/plugin/build/getIosSplashConfig.js`）は
  `{ ios = {}, ...rest }` をマージする。**top-levelに`image`が無く`ios`ブロックも無い**ため、
  `root.image` は `undefined` → **iOSのsplashは「画像なし・単色背景」になる**
- さらにその背景色 `#208AEF` は**青**だが、アプリのブランド色は
  `src/theme/tokens.ts` の `primary: '#0E9488'`（**ティール**）
- LPは2026-09-12に「旧LPは青で別ブランドだった」として**ティールへ統一済み**。
  splashの青は、その**旧ブランドの取り残し**と考えられる

**影響**：起動時に最初に見える画面が、ロゴなしの青一色になる。審査でのリジェクト要因ではないが、
第一印象とブランド一貫性の問題。

**判定：release blockerではないため、今回は変更していない**（`AGENTS.md`：確定済みUIの破壊的変更・
デザイン変更を勝手に行わない）。Humanが選ぶ:

| 案 | 変更内容 | 影響 |
|---|---|---|
| A（最小） | `backgroundColor` を `#208AEF` → `#0E9488` | 1行。ブランド色に統一されるがロゴは出ない |
| B | 上記に加え `image`（または `ios.image`）へ `splash-icon.png` を指定 | ロゴが出る。ただし現行`splash-icon.png`は**228×213**でExpoロゴ相当の素材のため、**専用素材の用意が要る** |
| C | 現状維持 | 起動画面は青一色のまま |

### 7-3. PrivacyInfo.xcprivacy（CNG構成での扱い）

- 本repoに `ios/` ディレクトリは**存在しない**（CNG＝prebuildで都度生成）。
  したがって**repo内にアプリ側の`PrivacyInfo.xcprivacy`が無いのは正常**で、欠落ではない
- `package.json` の `dependencies` から入る package の中の `PrivacyInfo.xcprivacy` は**14件**（2026-12-27 に `node_modules` を数えた）：
  `expo-application` / `expo-constants` / `expo-device` / `expo-file-system` / `expo-localization` / `expo-notifications` / `expo-system-ui` /
  `react-native`（5件：React・cxxreact・boost・glog・RCT-Folly） /
  `react-native-maps`（2件：`ios/` の直下と、Google Maps 用。`react-native-maps.podspec` が束ねると書いているのは Google の subspec の分だけで、既定は `Maps`。IPA に入るかは 7-4 で見る）
- **通知の部品で、集めるデータの申告は増えない**：`expo-notifications`・`expo-application` の `NSPrivacyCollectedDataTypes` は空。
  中身が在るのは前から入っている `react-native-maps` の 2 件だけ（正確な位置・クラッシュの記録）
- **`react-native-purchases`（RevenueCat）と `expo-text-extractor` は同梱していない**
- → Appleの要求対象SDKに該当するかは**Humanが公式資料で確認**する
  （Vault提出パッケージ §B-3-3 / §B-3-4 と同じ項目）

### 7-4. IPAでしか確認できない項目（production Build後にHumanが確認）

- [ ] App Iconにalphaが残っていない（7-1）
- [ ] Info.plistに4種の権限文言が入っている（カメラ／フォト／マイク／音声認識）
- [ ] `ITSAppUsesNonExemptEncryption: false` が入っている
- [ ] アプリ側`PrivacyInfo.xcprivacy`が生成されている（7-3）

---

## 8. 「いま production Build を実行したら詰まる要因」（2026-09-12 実測）

production Buildは**未実行**。実行前に詰まる要因だけを洗い出した結果：

| 項目 | 実測値 | Buildが通るか | submitが通るか |
|---|---|---|---|
| `eas.json` production profile | `distribution: store` / `autoIncrement: true` / `resourceClass: default` / `credentialsSource: remote` | ✅ 通る | ✅ |
| buildNumber | `autoIncrement: true`（§1） | ✅ | ✅ 2回目以降も詰まらない |
| `app.json` version | `1.0.0` | ✅ | ✅ |
| bundle identifier | `com.estep.travelratecamera` | ✅ | ✅ |
| Distribution Certificate | 有効（2027-06-05まで） | ✅ | ✅ |
| store用 Provisioning Profile | **未作成**（現存はad hoc＝preview用） | ✅ **EASが自動生成する** | ✅ |
| EAS環境変数 `production` | `EXPO_PUBLIC_REVENUECAT_IOS_KEY` 設定済み（sensitive・値は未表示） | ✅ | ✅ |
| 暗号申告 | `ITSAppUsesNonExemptEncryption: false` | ✅ | ✅ 質問されない想定 |
| **`submit.production`** | **空 `{}`** | ✅ Buildには無関係 | ⚠️ **`eas submit`が対話で Apple ID・`ascAppId` を聞く** |
| **ASCアプリレコード** | **未作成**（2026-09-12時点）→ **2026-10-22作成済みを確認（ascAppId 6788988252）** | ✅ Buildには無関係 | ✅ 2026-10-24にBuild 4をsubmit済み |

### 結論

- **production Build 自体は、いま実行しても技術的に詰まる要因は無い。**
  止めているのは技術要因ではなく、§6の前提条件2・3（Human実機／Sandbox確認）
- **submitは、ASCアプリレコードが作られるまで実行できない。** これが
  Human作業のクリティカルパス（§3）

`eas config --profile production --platform ios` の解決結果（read-only・2026-09-12実測）:

```json
{ "credentialsSource": "remote", "distribution": "store", "autoIncrement": true, "resourceClass": "default" }
```

---

## 9. 権限の理由の文の13言語（GX-17p・2026-12-04 追加。**① は文のファイルと検査だけ（どこにも配線しない）。Build に効くのは、② ＝ `expo.locales` の配線（`app.config.js` が条件つきで足す）を入れた Build から。② は H-X41 で決まり、入った（2026-12-06・下の「② の入れ方は H-X41 で決まった」の段落）**）

**① と ② の区別**：① ＝ `locales/ios/<言語>.json`（13言語）・検査・試験・変異・この文書（TEST_CHECKLIST #149 と §9）。`app.json` も `app.config.js` も変えず、どこからも参照しないので、**今の Build の権限の文は変わらない**。② ＝ `app.json` に `expo.locales` を足す配線と、その配線の試験。**② は ① に入っていない**（別の commit。入れ方・時期は H-X41 で決まった＝下の段落）。以下 §9-1 の `expo.locales`・`InfoPlist.strings` の話は「② を入れた時にどうなるか」を、読んだ実装から書いた物で、**配線は入った（2026-12-06）が、Build での確認は未実施**。

**② の入れ方は H-X41 で決まった（Human 承認 2026-12-05・実装 2026-12-06。上の「`app.json` に `expo.locales` を足す」は旧い案で、次の形に替わった。以下の §9-1 の「`app.json` に書く」は「`app.config.js` が足す」と読み替える）**：`app.json` には `locales` を書かず、`app.config.js` が「多言語の公開フラグ（`SHOW_MULTILINGUAL_UI`）が真」か「開発の版の環境（`TABIRATE_IOS_LANGUAGE_MENU=1`＝`eas.json` の development・development-isolated、または `TABIRATE_APP_VARIANT`）」の時だけ、13言語の `locales` を足す。**今の本番・preview・Pro+ の検証用の Build（フラグが偽）には入らない＝今の利用者に変わりは無い**（GX-02 の守りを残す）。expo.dev の環境変数の誤設定などで、本番相当の profile（production・preview・testflight-proplus-qa）に開発の印（`TABIRATE_IOS_LANGUAGE_MENU=1`・`TABIRATE_APP_VARIANT`）が入っていたら、`app.config.js` が Build を止める（`assertNoDevelopmentMarkInReleaseProfile`。QA の env の守りと同じ形。EAS の Build でない手元の `expo start` などは止めない）。フラグの値は TS の定数なので、`app.config.js` は同じ値の写し（`src/config/multilingual-ui-flag.json`）を読む。**`SHOW_MULTILINGUAL_UI` を true にする時は写しも true にする**（食い違うと `src/i18n/permission-strings-wiring.test.mjs` が落ちる。フラグも写しも今は false のまま）。`CFBundleAllowMixedLocalizations: true` は、`locales` を足す時（同じ条件・同じ関数）だけ `app.config.js` が足す（2026-12-27。それまでは足していなかった。`app.json` には書かないので、今の公開用の設定は変わらない）。**Build で確かめる事（Human・未実施）**：開発の Build で、①設定アプリの言語の一覧に13言語が出るか・②各言語で権限の確認の文がその言語で出るか（日本語の端末は今と同じ文）。TEST_CHECKLIST #149 の確認①〜⑤・⑦は、この開発の Build で行える（確認⑥＝本番の設定アプリの言語の一覧は、フラグが偽の本番では今までどおり13言語が出ない事を本番相当の Build で確かめ、13言語が出る事の確認はフラグを true にした Build で行う）。フラグを true にして本番に入れる時は、設定アプリの言語のメニュー（`CFBundleLocalizations`）は今までどおり言語のメニューの印だけで決まる点も合わせて決める（上の §6 の GX-02 の注記）。

### 9-1. 方式（読んだ実装。Expo SDK 56・`@expo/config-plugins` 56.0.15）

- **設定の形**（② で `app.json` に書く形。① では書いていない）：`expo.locales` に「言語コード → JSON ファイルのパス」を書く（`node_modules/@expo/config-types/build/ExpoConfig.d.ts` 179 行：`locales?: { [k: string]: string | { [k: string]: any } }`。文字列＝projectRoot からのパス・オブジェクトならその場の中身）。読むのは `node_modules/@expo/config-plugins/build/ios/Locales.js`（`withLocales` 44 行・`getLocales` 94〜95 行 `config.locales`・`writeStringsFile` 54 行〜・`InfoPlist.strings` は 117 行）と `build/utils/locales.js`（`getResolvedLocalesAsync` 33 行〜）。iOS の既定の plugin 列に入っている（`@expo/prebuild-config/build/plugins/withDefaultPlugins.js` 134 行。Android は 161 行）
- **ファイルの形**：`locales/ios/<言語>.json` ＝ `{ "ios": { "NSCameraUsageDescription": "…", … } }`。`locales.js` 44〜68 行：最上位のキーは iOS・Android の**両方**、`ios` の下は iOS だけ、`android` の下は Android だけ。**最上位に置くと Android の `strings.xml` に同じ名前の文字列が出る**ので、権限の文は `ios` の下にだけ置く（検査①が最上位に `ios` 以外のキーがあると落とす）。② を入れた Build の時 `ios/<アプリ名>/Supporting/<言語>.lproj/InfoPlist.strings` に `キー = "値";` で書かれる（`Locales.js` 63・117 行。**値はエスケープされない**ので、`"`・`\`・改行を入れない＝検査③）
- **言語コードの書き方**：`<言語>.lproj` のフォルダー名になる（`Locales.js` 63 行）。Expo の文書（https://docs.expo.dev/guides/localization/ ）の例は `ja`・`en-US`。このアプリは `src/i18n/i18n-core.ts` の `APP_LANGUAGES` と同じ **`ja`・`en`・`ko`・`zh-Hans`・`zh-Hant`・`th`・`es`・`fr`・`de`・`pt`・`id`・`vi`・`it`**（`app.config.js` の `IOS_APP_LANGUAGES` と同じ並び）。`zh-Hans`・`zh-Hant` は iOS の言語のコードどおり。**`pt` は `pt-BR` にしていない**：アプリは `pt` を `pt-BR`（ブラジル）として扱い（`i18n-core.ts` 54 行）、文もブラジルの言い方で書いた。`pt` だけだと、ポルトガル（`pt-PT`）の端末にも同じ文が出るはず（【未確認】② を入れた Build で確かめる＝TEST_CHECKLIST #149 確認④。`pt-BR` に替えるかは Human＝H-GX17p-2）。`id` はインドネシア語の iOS のコード
- **plugin の引数の日本語の文と `locales` のどちらが勝つか**：plugin の引数（`app.json` の日本語）は Info.plist の**基の値**になり（`@expo/config-plugins/build/ios/Permissions.js` 32 行 `permissions[key] || infoPlist[key] || 既定`）、`locales` の文は `<言語>.lproj/InfoPlist.strings` として、**端末の言語がその言語の時に Info.plist の同じキーの値を置き換える**（Expo の文書：「Config plugins set the default value … add the matching usage-description key to the `ios` object in each locale file」）。このアプリは `ja` も13言語のファイルに入れた（`ja.json` ＝ `app.json` の日本語の文と1字も違わない＝検査④）ので、② を入れた後も日本語の端末は今と同じ文が出る見込み（【未確認】② を入れた Build で確かめる＝#149 確認①。① だけの Build は `locales` を参照しないので、元から `app.json` の文のまま）。**`ja` を入れないと**、開発の言語が日本語でない時に日本語の端末で日本語が出なくなる恐れがあるため必須
- **開発の言語 `CFBundleDevelopmentRegion`**：`withIosBaseMods.js` 117 行で `$(DEVELOPMENT_LANGUAGE)`。実際の値は prebuild のテンプレート側で、`node_modules/expo/template.tgz` の `project.pbxproj` は `developmentRegion = en`（`Info.plist` は `$(DEVELOPMENT_LANGUAGE)`）。13言語に無い端末の言語（ロシア語など）で出るのは、**推測**では開発の言語 `en` の物＝権限の文は英語・名前は `Travel Rate Camera`（開発専用の版はどちらでも `DEV旅レート`）。Build では確かめていない（#149 確認⑤・名前の項）
- **`CFBundleAllowMixedLocalizations: true`**：Expo の文書（https://docs.expo.dev/guides/localization/ の Translating app metadata）のとおり、`app.config.js` が `locales` と一緒に足す（2026-12-27。それまでは「入れていない」）。組み立てた物での確かめは未実施
- **② の時の注（中③）**（**H-X41 で変更 2026-12-05：本番・preview には入らない**。`app.config.js` が多言語の公開フラグか開発の版の時だけ足す。上の H-X41 の段落が今の形）：`expo.locales` を入れると、production・preview を含む**全 profile の Build に13の `<言語>.lproj/InfoPlist.strings` が出来る**（`app.json` の `expo.locales` には profile ごとの切り分けが無い。`app.config.js` で profile ごとに `locales` を外す作りは技術的には出来る＝H-X41 の選択肢。`TABIRATE_IOS_LANGUAGE_MENU` の切り分けは `expo.locales` には掛かっていない）。これは **GX-02 の守り（本番・preview・Pro+ の検証用の Build は言語を宣言しない。上の §6 の GX-02 の注記）を越える**。設定アプリの言語の一覧に13言語が出るか・「英語を選んでも画面は日本語」になるかは【未確認】（TEST_CHECKLIST #149 確認⑥）。`src/i18n/gx02-prep.test.mjs` の「`locales` はまだ入れない」の試験は、② を入れた commit（2026-12-06）で、H-X41 の決定に従って直した：`app.json` に `locales` を書かない（`equal(app.locales, undefined)` は残る）・印が無い本番の条件ではフラグが偽の間は何も足さない・言語のメニューの印がある開発の版では13言語、の形（「本番の条件では宣言しない」という意味は変えていない）。解決の試験は `src/i18n/permission-strings-wiring.test.mjs`
- **アプリ名（`CFBundleDisplayName`）の言語別も、同じ `locales` の JSON に入れた**（H-W7＝A）：日本語・英語・韓国語・簡体字・繁体字はその言葉、ほかの 8 言語は `Travel Rate Camera`（辞書の `app.name` と同じ。`src/config/app-display-name.test.mjs`）。`locales` を足す条件は権限の文と同じなので、今の公開用（フラグが偽）は変わらない。開発専用の版（`TABIRATE_APP_VARIANT`）は、どの言語でも `DEV旅レート`（`app.config.js` の `withVariantDisplayName`）。`development` は正式の Bundle ID なので言語別の名前が付く

### 9-2. 文のファイル・検査

- `locales/ios/*.json`（13言語×権限の文の8キー。ほかにアプリの名前 `CFBundleDisplayName`：`NSCameraUsageDescription`・`NSPhotoLibraryUsageDescription`・`NSPhotoLibraryAddUsageDescription`・`NSMicrophoneUsageDescription`・`NSSpeechRecognitionUsageDescription`・`NSLocationWhenInUseUsageDescription`・`NSCalendarsWriteOnlyAccessUsageDescription`・`NSCalendarsUsageDescription`）。`NSPhotoLibraryAddUsageDescription` は `app.json` の `ios.infoPlist` に直に書いた文（2026-12-27。全部の profile に入る。アプリは許可を求めない：添付の共有の窓〈`UIActivityViewController`〉で「画像を保存」を選んだ時に iOS が使う。無いと落ちる見込み・実機では未確認。共有の窓のほかの使い手は CSV の書き出しで、画像は渡さない）。`SHOW_PRO_PLUS=false` のまま提出する時は、カメラの文の「旅行の添付」とこの「写真へ追加」の文が、押せる場所の無い用途になる（3 プラン同時の公開なら合う）。残りの7つは `app.json` の plugin の引数（文字列の物）から導く（`scripts/i18n/permission-strings-core.mjs` の対応表。plugin の実装と合っている事は `src/i18n/permission-strings.test.mjs` (D) が見る）。引数が増える・`false` になる・日本語の文が変わると、検査が落ちる
- 検査：`node scripts/i18n/check-permission-strings.mjs`（項目①〜⑫は core の冒頭。⑩〜⑫は `src/` と `modules/` のコードを読む）・`node --test src/i18n/permission-strings.test.mjs`・変異 `node scripts/gx17p-mutation-check.mjs`（171件。うち配線 W-01〜W-36・H-X41）。13言語（ja を含む）とも通貨を言い切らない（基準通貨は利用者が選ぶ。ja の「円換算」は「通貨の換算」にした＝H-X41 ①の承認に含まれる（H-GX17p-1。番号での個別の承認ではない）。他の12言語は「自分の通貨への換算」に当たる言い方）。機能の名前は辞書（`src/i18n/dict/<言語>.ts`）の語・用語表（`src/i18n/glossary/`）にそろえた
- ① の検査・試験は、文のファイルと `app.json` の権限の引数を突き合わせるだけで、`expo.locales` は見ない（配線の検査は ② の範囲）。`permission-strings-core.mjs` には配線を見る関数 `checkLocalesWiring` が在るが、① では呼んでいない（② の試験が呼ぶ物）
- **ja の写真の文は GX-17p 中②（2026-12-05）で変えた**（上の §2 の表。`app.json` の `photosPermission` と `locales/ios/ja.json` を一緒に変え、検査④で1字も違わない事を保つ）。新しい文：「写真ライブラリで選んだ画像を、記録の写真や旅行の添付として追加したり、写真の文章を翻訳したりするために使用します」。**今の Build の Info.plist に出る文が変わる**（② の配線とは別に、次の Build から）。コードが写真ライブラリを使う5か所（ホームの「写真ライブラリから選ぶ」・記録の編集・手入力の記録・写真翻訳・Pro+ の旅行の添付）の全部を言い、旧い文の「買い物候補に紐付け」は「記録の写真」に含めた。「カメラロール」は、アプリの画面の言葉（「写真ライブラリから選ぶ」）に合わせて「写真ライブラリ」にした
- **写真・カメラを使う用途の一覧（コードの走査で固定。`scripts/i18n/permission-uses-core.mjs` の `PERMISSION_USES`）**：写真ライブラリ（`launchImageLibraryAsync`）＝`index.tsx`・`history/item-edit.tsx`・`converter.tsx`（記録の写真）・`translation.tsx`（写真の文章を翻訳）・`hooks/use-attachment-image-add.ts`（Pro+ の添付）／カメラ＝`CameraPreview.native.tsx`（値札・メニュー）・`LiveTranslationCamera.tsx`（ライブ翻訳）・`index.tsx`・`history/item-edit.tsx`（商品の写真を撮る：`launchCameraAsync`）・`translation.tsx`（写真翻訳の撮影）。5か所とも `mediaTypes: ['images']`・編集なし＝PHPicker（`ImagePickerModule.swift` の `launchMultiSelectPicker`。Expo の文書も「写真ライブラリを開くだけなら権限の要求は要らない」）なので、**iOS 14 以降は写真の確認が出ない見込み**＝写真の文は「Info.plist に要る」ためのもの（App Store の静的な確認）で、端末では見えない可能性が高い。動画・編集を足すと出うる（検査⑩が止める）
- **検査の穴を埋めた（中④）**：(a) `app.json` の `ios.infoPlist` に直に書いた `NS…UsageDescription` もキーの集合に入れる（優先順位は plugin の実装に合わせ、plugin の文字列が勝つ・plugin が false のキーは消されるので infoPlist の文は効かない＝問題にする）。(b) 読むだけのカレンダーの API（`getEventsAsync` など。**画面を開く・直す `editEventInCalendarAsync`・`openEventInCalendarAsync` も含む**＝実装では iOS の版に関係なく `checkCalendarPermissions()` を通りフルアクセスが要る）・直に書く API・権限の要求の hook（`useCalendarPermissions`・`useRemindersPermissions`）を使うなら `NSCalendarsFullAccessUsageDescription` が要る／使わないなら要らない（⑪。`expo-calendar` は `legacy` だけ＝`expo-calendar/legacy`・`expo-calendar/build/legacy/…`。iOS 17 以降の `requestCalendarPermissionsAsync`・`useCalendarPermissions` はフルアクセスを求めるので、`if (… < 17) { … }` の**ブロックの中**だけで呼ぶ＝外側の `{` を順にさかのぼって見る。権限なしで開けるのは `createEventInCalendarAsync` だけ・iOS 17 以降）。(c) 常時・バックグラウンドの位置情報（`NSLocationAlways…`・plugin の引数が false でない・`isIosBackgroundLocationEnabled`・`UIBackgroundModes: location`・Android の `ACCESS_BACKGROUND_LOCATION`・API・`expo-task-manager`）が無い事（⑫）。(d) 写真の選択の前提（⑩d）：`allowsEditing` が `false` の字面でない（true・変数・省略形）・動画・ライブフォト・`MediaTypeOptions.All/Videos`・画像だけと読めない `mediaTypes`・写真の許可を求める呼び出し（`requestMediaLibraryPermissionsAsync`・`useMediaLibraryPermissions`）は、#149 確認⑧「写真の確認は出ない見込み」の前提を変えるので止める。(e) `ios.infoPlist` は `NS` で始まらない `…UsageDescription`（`NFCReaderUsageDescription`）も拾う。(f) plugin の `false` と別の plugin の文字列が同じキーに当たる時（例：`expo-camera` の `microphonePermission: false` と `expo-speech-recognition` の文字列）は「矛盾する指定」として止める（②。どちらが Build に残るかは plugin の mod の実行の順＝後から登録した物が先に走る、と読んだが**Build では確かめていない**ので、検査は残る側を推測しない）。(g) plugins の引数なしの `"expo-location"`（plugin の英語の既定の文で常時のキーが入る）も止める（⑫）。**検査の限界（どれも素通りする。直さない物）**：名前（API・import）の文字列を見る検査で、動的に作った名前・別名の import・`import` しないファイルでの呼び出し（引数で受けた `Calendar.getEventsAsync(...)`）は見えない（⑪ は `expo-calendar` を import するファイルだけを見る）／包んだ関数の呼び手は見ない（新しい画面が `getCurrentLocation()` や `useAttachmentImageAdd()` を別の用途で呼んでも、用途の表の `map.tsx`・`use-place-location.ts` の行は手書きのまま＝用途の足し忘れは人が見直す）／⑩d はファイル単位（同じファイルの `launchCameraAsync` の `allowsEditing: true` も止める＝安全側。`options` を別のファイルで作る・`...spread` で足すと見えない）／位置情報は `expo-location` の import だけを見る（新しいファイルの `<MapView showsUserLocation />` は見えない。今は `map-canvas.native.tsx` が現在地を持つ時だけ使い、用途は文と合う）／自作のネイティブは代表の名前だけ（`AVCaptureSession`・`DataScannerViewController`・`AVAudioEngine`・`CMMotionManager` は含めていない。`AVCaptureSession` は expo-camera の session へ出力を足す `modules/live-text` が使うので、含めると今の正しい使い方を止める）／`NSLocationTemporaryUsageDescriptionDictionary` など `UsageDescription` で終わらないキーは見ない／`getSourcesAsync`・`getSourceAsync` は実装では `checkCalendarPermissions()` を通らない（読む側へ入れたのは安全側）。「読む API にフルアクセスが要る」は `expo-calendar` の実装の読み（`CalendarModule.swift`）で、実機では確かめていない
- **ja のカメラの文は GX-17p で2点変えた：「商品の写真の撮影」を足した（H-GX17p-4・Human 承認 2026-12-05）・「円換算」を「通貨の換算」にした（H-GX17p-1。H-X41 ①の承認〈Human 2026-12-05・AI の推奨「①広げる」と同じ〉に含まれる。①は「カメラに『円換算』が在る」を名指ししていた。**H-GX17p-1 の番号での個別の承認ではない**）**（`app.json` の `cameraPermission` と `locales/ios/ja.json` を一緒に変え、検査④で1字も違わない事を保つ。**今の Build の Info.plist に出る文が変わる**＝次の Build から）。前：「カメラで値札やメニューを読み取り、円換算や翻訳に使用します」→後：「カメラで値札やメニューを読み取り、通貨の換算や翻訳、商品の写真の撮影に使用します」（途中の文は「…円換算や翻訳、商品の写真の撮影に使用します」）。コードは商品の写真を撮る（`launchCameraAsync`：ホーム・記録の編集）ので、文が用途を言う。他の12言語のカメラの文は元から「商品の写真を撮る」を言っていた（意味はそろっている。変えたのは id だけ：用語表の「写真＝foto」が ja の文の「写真」で要るようになったので「memotret produk」→「mengambil foto produk」）。**「円換算」は実際の機能に合わない**（基準通貨は利用者が選ぶ＝正本 D6。円に決め打たない）ので「通貨の換算」にした。他の12言語のカメラの文に円の言い切りは無い（「自分の通貨への換算」に当たる言い方）。検査⑥は ja も見る（円・JPY・yen・通貨記号・通貨コードが13言語の文に無い）ので、「円換算」が戻ると落ちる（`app.json` と `locales/ios/ja.json` を一緒に変える・検査④）

### 9-3. Build で確かめる事（TEST_CHECKLIST #149。**② を入れた Build でだけ確かめられる**＝① だけの Build には `InfoPlist.strings` が出来ない）

`InfoPlist.strings` が Build で作られる事・端末の言語ごとに確認の文が切り替わる事・`ja` が今のまま・`pt`（ブラジル／ポルトガル）・13言語に無い言語・`CFBundleAllowMixedLocalizations` が組み立てた物の Info.plist に入る事・**本番の Build で設定アプリの言語の一覧に13言語が出るか**・Android の prebuild の副作用。

### 9-4. Human が決める事

| 番号 | 問い | 備考 |
|---|---|---|
| H-GX17p-1 **反映済み（2026-12-05）。根拠は H-X41 ①の承認（①が「円換算」を名指し・推奨「広げる」と同じ）。番号での個別の承認ではない** | カメラの文の ja の「円換算」を変えるか | 決着：「通貨の換算」にした（基準通貨は利用者が選ぶ）。`app.json` の `cameraPermission` と `locales/ios/ja.json` を一緒に変えた＝今の Build の Info.plist のカメラの文が変わる（次の Build から）。検査⑥は ja も見る。変異 P-132〜P-135。Human が戻すと決めた時の範囲：`app.json` の `cameraPermission`・`locales/ios/ja.json`・検査⑥（ja を外す）・変異 P-132〜P-135・本表と TEST_CHECKLIST #149 の文 |
| H-GX17p-2 | `pt` を `pt-BR` に替えるか（ポルトガルの端末の表示の結果を見て） | ファイル名と（② を入れた後は）`expo.locales` のキーを一緒に変える |
| H-GX17p-3 | `expo.locales` を入れる Build の時期（＝② を入れる時期）：本番の設定アプリの言語の一覧に13言語が出るなら、`SHOW_MULTILINGUAL_UI=false` の間は入れないか | **Human の判断の番号 H-X41 で決着（承認 2026-12-05）：多言語の公開フラグが真か開発の版の時だけ、`app.config.js` が足す（上の §9）**。§6 の GX-02 の注記と同じ論点。入れなければ今の利用者に変わりは無い |
| H-GX17p-4（番号は仮・索引 §4 で振る）**承認済み・反映済み（2026-12-05・Human 承認）** | ja のカメラの文に「商品の写真を撮る」を足すか（12言語の文には書いてあり、ja だけ無かった。コードは商品の写真を撮る：`launchCameraAsync`） | 反映した：`app.json` の `cameraPermission` と `locales/ios/ja.json` を一緒に変えた（今の Build の Info.plist に出る文が次の Build から変わる）。試験（`src/i18n/permission-strings.test.mjs`）は、`product-photo/ja` の既知の差を固定していたのを、「13言語のカメラの文すべてに商品の写真の語がある（差は0件）」を確かめる形に直した。「円換算」の言い方（H-GX17p-1）は、H-X41 ①の承認に含まれるとして同時に変えた（上の行。番号での個別の承認ではない） |
| H-GX17p-5（番号は仮）**承認済み（2026-12-05・Human 承認）** | 写真の文の ja を変えた事（上の §9-2）を、② と別に次の Build から出してよいか | 承認された：`app.json` の `photosPermission` を変えたので、② を入れなくても次の Build の Info.plist の文が変わる（旧い文は「カメラロールの画像を買い物候補に紐付けたり、写真の文章を翻訳したりするために使用します」）。戻す時は `app.json` と `ja.json` を旧い文に戻し、他の12言語の写真の文も旧い意味に戻す |
| H-X08 | 12言語の文（AI の案）を母語の人が確認する | 自信の低い文は報告に挙げた。**写真の文の12言語は 2026-12-05 に書き直した（確認が要る）。確認点：fr「enregistrement」・it「registrazione」は「録音」とも読める語（アプリの用語表どおりの訳）なので、写真の文では「…de prix」「…di prezzo」を添えて曖昧さを減らした（「記録」＝価格の記録。購入前の候補も含むので「購入」とは書いていない）。その言い方が自然か・他の言語の「記録の写真」の訳が自然かを母語の人に見てもらう** |
