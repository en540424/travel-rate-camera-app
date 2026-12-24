# 共有拡張（PP-09-C の C2・下書き・まだ Build に入れていない）

正は `design/pp09-import-and-map-link-design-2026-12.md` §6。コンパイルと実機は未確認。
実物は `targets/share/`。**そのフォルダーに説明の文書を置かない**（plugin が target から除くのは Info.plist と設定ファイルだけなので、置くと拡張の中に入る見込み。試験で見ている）。

## 有効にする時の差分（H-X04 の承認の後）

1. 依存：`npx expo install @bacons/apple-targets`（H-AW01。下書きは 5.0.0 の時点の README と source で書いた）
2. `app.config.js`：env `TABIRATE_SHARE_EXTENSION=1` の時だけ、**variant を適用した後に**次を足す
   - `plugins` に `['@bacons/apple-targets', { match: 'share' }]`。`match` を省くと `targets/*` の全部が入る。ウィジェットと一緒に入れる時は、共有を出さない Build で `share` が混ざらない指定にする
   - `ios.entitlements['com.apple.security.application-groups']` に `group.<bundle ID>`（無いと `expo-target.config.js` が止める）
   - `ios.appleTeamId`（plugin が署名に使う。値は Human）
3. `eas.json`：Pro+ を公開する Build と同じ profile に env を足す（H-AW12。JS のフラグでは共有メニューから隠せない）。開発の Build は先に入れてよい
4. `src/lib/proplus/share-target-static.test.mjs` の「まだ Build の設定に入っていない」を、入れた形の確認に書き直す
5. 受け箱を読むには `modules/apple-companion`（AW-05）も要る（`src/lib/proplus/apple-shared-location.ts`。無ければアプリは何も読まない）

| variant | 本体 | 共有拡張 | App Group |
|---|---|---|---|
| 正式 | `com.estep.travelratecamera` | `….travelratecamera.share` | `group.com.estep.travelratecamera` |
| DEV | `com.estep.travelratecamera.dev` | `….travelratecamera.dev.share` | `group.com.estep.travelratecamera.dev` |

## Human がする事
H-AW01（依存）・H-AW02（target と bundle ID）・H-AW03（App Group）・H-AW04（Apple Developer で ID・App Group を登録し、署名を作る）・H-AW12（公開の Build に入れる条件）。EAS Build の実行。

決める事：
- 共有メニューの名前はアプリの名前（`app.name`＝旅レートカメラ）にした（設計に値が無い）
- `SHOW_MULTILINGUAL_UI` が偽の間に入れると、拡張の文は端末の言語・アプリの本体は日本語のままになり得る。それでよいか、多言語の公開に合わせるか

## Build の時に確かめる事（未確認）
- Swift がコンパイルできる
- 拡張の 13 言語の `*.lproj` で、設定アプリの言語の一覧が増えないか（`app.config.js` の注釈の 1・4 は本番に 13 言語の宣言を出さないようにしている）
- `.appex` に 13 言語の `*.lproj` が入る（Xcode の `knownRegions`。下書きでは何もしていない）
- EAS が拡張の署名を作るのに `extra.eas.build.experimental.ios.appExtensions` の宣言が要るか、plugin が足すか
- 版の番号：plugin の `MARKETING_VERSION` は `1.0`、本体は `1.0.0`。提出の検査で警告にならないか

## 実機で確かめる事（確認表 #209 に足す）
- U9：Google マップ・Apple マップ・ブラウザの共有メニューに出るか。出なければ `NSExtensionActivationDictionaryVersion` を 2 にする（設計 §6-3）
- URL の共有・文だけの共有 → アプリを開くと 1 件出る。Google マップで店名と URL の両方が渡る時、URL だけが残る事
- 長すぎる文・20 件いっぱい → 文が出て、ファイルが増えない
- 明暗・いちばん大きい文字・VoiceOver で文が最後まで読まれてから閉じる・下へ払って閉じる
- 端末の言語を 13 言語で切り替えて、名前と文が出る
- DEV と正式を並べた時、共有メニューの名前はどちらも「旅レートカメラ」になる見込み（`InfoPlist.strings` が勝つため）
