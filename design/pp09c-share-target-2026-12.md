# 共有拡張（PP-09-C の C2・下書き・まだ Build に入れていない）

正は `design/pp09-import-and-map-link-design-2026-12.md` §6。コンパイルと実機は未確認。
実物は `targets/share/`。**そのフォルダーに説明の文書を置かない**（plugin が target から除くのは Info.plist と設定ファイルだけなので、置くと拡張の中に入る見込み。試験で見ている）。

## 有効にする Build の前に必須の手順

### 前提条件
`modules/apple-companion`（AW-05）が先に在る事。無いとアプリは受け箱を読まず（`src/lib/proplus/apple-shared-location.ts`）、期限の片付けもしない。「保存しました」と出した物は登録できないまま残り、20 件でいっぱいになる。下のコードは、無い時は env が 1 でも止まる。

### 手順
1. 依存は版を固定する：`npm install --save-exact @bacons/apple-targets@5.0.0`（H-AW01。下書きは 5.0.0 の時点の README と source で書いた）
2. 依存を足すと、plugin の package の native module `ExtensionStorage` が本体に自動で入る。使わないので `package.json` に `"expo": { "autolinking": { "exclude": ["@bacons/apple-targets"] } }` を足す（config plugin は autolinking と別なので動く見込み。最初の Build で確かめる）
3. `app.config.js` に下のコードを足す
4. `eas.json`：開発の profile に `TABIRATE_SHARE_EXTENSION=1`、`production`・`preview` は `"0"` で固定（eas.json の env が expo.dev の値に勝つ）。`testflight-proplus-qa` は `production` を継ぐので、入れる時はそこで `"1"`
5. `ios.appleTeamId` を入れる（plugin が署名に使う。値は Human）
6. **1 回目の Build は Human が自分の PC で対話の `eas build`**（App ID・App Group・署名の登録）。2 回目以降に手元で prebuild する時は `npx expo prebuild --clean`
7. `src/lib/proplus/share-target-static.test.mjs` の「まだ Build の設定に入っていない」を、入れた形の確認に書き直す

### app.config.js に足すコード
`withShareExtension` は **variant を適用した後**（`withPermissionLocales` の前）に `out = withShareExtension(out, process.env);` で呼ぶ。`assertNoShareExtensionInReleaseProfile(process.env);` は他の `assert…` と並べて呼ぶ。

```js
// 共有拡張を公開用に入れない（H-AW12）。Pro+ を公開する Build で入れると Human が決めた日に、この一覧から production を外す
const SHARE_BLOCKED_PROFILES = ['production', 'preview'];

function assertNoShareExtensionInReleaseProfile(env) {
  const profile = env.EAS_BUILD_PROFILE;
  if (!SHARE_BLOCKED_PROFILES.includes(profile)) return;
  if (env.TABIRATE_SHARE_EXTENSION === '1') {
    throw new Error(`共有拡張の env（TABIRATE_SHARE_EXTENSION=1）が公開用の profile「${profile}」の Build に入っている。Build を止める（app.config.js）`);
  }
}

function withShareExtension(config, env) {
  if (env.TABIRATE_SHARE_EXTENSION !== '1') return config;
  const fs = require('node:fs');
  const path = require('node:path');
  if (!fs.existsSync(path.join(__dirname, 'modules', 'apple-companion', 'expo-module.config.json'))) {
    throw new Error('共有拡張には modules/apple-companion（AW-05）が要る。無いとアプリが受け箱を読めない（app.config.js）');
  }
  const key = 'com.apple.security.application-groups';
  const group = `group.${config.ios.bundleIdentifier}`;
  const groups = config.ios.entitlements?.[key] ?? [];
  const buildNumber = env.EAS_BUILD_IOS_BUILD_NUMBER;
  return {
    ...config,
    plugins: [...(config.plugins ?? []), ['@bacons/apple-targets', { match: 'share' }]],
    ios: {
      ...config.ios,
      // 拡張の Build 番号を本体にそろえる（下の「Build 番号」）
      ...(buildNumber ? { buildNumber } : {}),
      entitlements: { ...config.ios.entitlements, [key]: groups.includes(group) ? groups : [...groups, group] },
    },
  };
}
```

`match` を省くと `targets/*` の全部が入る。ウィジェットと一緒に入れる時は、共有を出さない Build で `share` が混ざらない指定にする。

### Build 番号（拡張と本体をそろえる）
- plugin 5.0.0 は拡張の `CURRENT_PROJECT_VERSION` を `config.ios.buildNumber || 1` にする（`build/with-widget.js`）。`EAS_BUILD_IOS_BUILD_NUMBER` を見るのは App Clip の設定だけ（`build/configuration-list.js`）
- `eas.json` は `appVersionSource: remote` なので、何もしないと本体は EAS の番号・拡張は 1 になり、App Store への提出で `CFBundleVersion` の不一致になる
- 公開 issue：[#186](https://github.com/EvanBacon/expo-apple-targets/issues/186)（ウィジェット）・[#215](https://github.com/EvanBacon/expo-apple-targets/issues/215)（App Clip）・[#147](https://github.com/EvanBacon/expo-apple-targets/issues/147)（Watch）
- できた ipa で確かめる（本体と `.appex` の番号が同じ事。版の文字も並べて見る）：

```sh
python -c "import zipfile,plistlib,re,sys; z=zipfile.ZipFile(sys.argv[1]); [print(n, p.get('CFBundleVersion'), p.get('CFBundleShortVersionString')) for n in z.namelist() if re.fullmatch(r'Payload/[^/]+[.]app/(PlugIns/[^/]+[.]appex/)?Info[.]plist', n) for p in [plistlib.loads(z.read(n))]]" app.ipa
```

- T32 の `scripts/release/check-ipa.mjs` に「`PlugIns/*.appex` の `CFBundleVersion` が本体と違えば不合格」を足す

| variant | 本体 | 共有拡張 | App Group |
|---|---|---|---|
| 正式 | `com.estep.travelratecamera` | `….travelratecamera.share` | `group.com.estep.travelratecamera` |
| DEV | `com.estep.travelratecamera.dev` | `….travelratecamera.dev.share` | `group.com.estep.travelratecamera.dev` |

## Human がする事
H-AW01（依存）・H-AW02（target と bundle ID）・H-AW03（App Group）・H-AW04（Apple Developer で ID・App Group を登録し、署名を作る）・H-AW12（公開の Build に入れる条件）。EAS Build の実行。

決める事：
- 共有メニューの名前はアプリの名前（`app.name`＝旅レートカメラ）にした（設計に値が無い）
- `SHOW_MULTILINGUAL_UI` が偽の間に入れると、拡張の文は端末の言語・アプリの本体は日本語のままになり得る。それでよいか、多言語の公開に合わせるか

## 最初の Build で確かめる事（未確認）
- Swift がコンパイルできる
- 拡張の 13 言語の `*.lproj` で、設定アプリの言語の一覧が増えないか（`app.config.js` の注釈の 1・4 は本番に 13 言語の宣言を出さないようにしている）
- `.appex` に 13 言語の `*.lproj` が入る（Xcode の `knownRegions`。下書きでは何もしていない）
- EAS の `appExtensions` の宣言は plugin 5.0.0 が足す（`build/with-eas-credentials.js`）。実際に拡張の署名が作られるか
- `.appex` の対象の端末は `"1,2"`（iPhone と iPad。plugin の固定値）。本体との違いが提出で問題にならないか
- iPad で、共有の画面を外側のタップで閉じた時も `viewDidDisappear` が来て要求が終わるか
- 本体の entitlements に `group.<bundle ID>` が入っている（拡張と同じ）
- `ExtensionStorage` が本体に入っていない
- 版の番号：plugin の `MARKETING_VERSION` は `1.0`、本体は `1.0.0`。提出の検査で警告にならないか

## 実機で確かめる事（確認表 #209 に足す）
- U9：Google マップ・Apple マップ・ブラウザの共有メニューに出るか（`NSExtensionActivationDictionaryVersion` は 2・設計 §6-3）
- 写真と文を一緒に共有すると出て、文だけが保存される（副作用）
- URL の読み取りに失敗した物は文として拾わない。URL と文を 1 つにまとめて渡すアプリで「保存できませんでした」にならないか
- URL の共有・文だけの共有 → アプリを開くと 1 件出る。Google マップで店名と URL の両方が渡る時、URL だけが残る事
- 長すぎる文・20 件いっぱい → 文が出て、ファイルが増えない
- 明暗・いちばん大きい文字・VoiceOver で文が最後まで読まれてから閉じる・下へ払って閉じる
- 端末の言語を 13 言語で切り替えて、名前と文が出る
- DEV と正式を並べた時、共有メニューの名前はどちらも「旅レートカメラ」になる見込み（`InfoPlist.strings` が勝つため）
