# UX-02 実装の計画：下のタブを 5 つにする（案 A）

**U1〜U11 実装済み（2026-12-26）。** 実機の確認（`TEST_CHECKLIST.md` の #225・#229・#231〜#234）は未実施。この下の本文は、作る前の計画のまま（行番号・消した名前も当時の物）。

計画から変えた所：
- U8b：旅行なし・旅行が読めない時も、権利が未確定なら帯を 1 つ出す
- U9a：未保存の「破棄」を流す条件は、前面かではなく、画面がまだ並びに在るか。「続ける」で渡す途中の品名を捨てる
- U9b：旅行なしの時の地図（全部の場所）と日常の買い物の行を旅行タブへ／門が閉の時の `/proplus/*` も同じ転送の部品／翻訳タブの無い端末は区画の最後に AI 翻訳の行
- U10：契約を確かめられない間は Pro+ の購入を始めない／直接開いた `/pro` にも戻るボタン

- 決定：Human 2026-12-25「案 A。全プラン同じ 5 つ（カメラ・翻訳・換算・記録・旅行）。設定は右上の歯車、カレンダーと分析は『記録』の中へ。プランの画面は 1 つにまとめ、『旅行』に Pro+ の紹介を 1 行（閉じられる）」
- 読んだコード：`C:/Users/envie/trc-rev-hd4`（`feat/next-stage2`）。**行番号は `2fe6ab4a` の物**。書いている間に、`5635615e`（H-X72「文字が切れる所の直し」・決定表の 14 番の取り込み）まで進んだ。差を見て、この計画に効く所は §0 の 5 に書いた
- この計画は、コードと expo-router の実装を**読んで**作った。試験・型・lint・実機は流していない。「〜のはず」と書いた所は単位 U1 の試験か実機で確かめる
- 言葉：**面**＝記録タブの中の「履歴・カレンダー・分析」。**門**＝Pro+ の公開の門（`useProPlusAccess() === 'hidden'` なら閉）。**root**＝下タブの外の Stack（`src/app/_layout.tsx`）

---

## 0. 始める前に

1. **`feat/answers-texts`（`C:/Users/envie/trc-pp09a`）を先に入れる。** 未 commit で、13 の辞書・`src/app/purchase-restore.tsx`・`src/app/help.tsx`・`scripts/web-check/shapes.mjs`・`src/i18n/gx07g-screens.test.mjs`・`src/lib/fx/fx-static-w10c.test.mjs` を変えている。全部 UX-02 も触る
2. `design/proposals/` の patch は、ほとんどが今の版に入っている（`git apply --check` と commit の記録で見た）。まだの物は `hx75-1`（翻訳の価格）と `hx87-4b`（AI の窓口と `ai-translate.tsx`）。UX-02 と重なるのは `ai-translate.tsx` だけで、U9a が 2 行直す所。先に当てるなら U9a の前に
3. **道の書き間違いを `tsc` は見つけない。** `app.json:96-97` の `typedRoutes` は有効だが、型のファイル `.expo/types/router.d.ts` は開発サーバーを動かした時だけ作られ、`trc-*` の作業ツリーには無い（git にも入らない）。U1 の静的な試験で守る。`router.d.ts` が在る作業ツリー（`travel-rate-camera-app`）では、道を変えた後に `npx expo start` を 1 回動かして作り直すまで `tsc` が古い道で落ちる
4. 実装者は、変えたファイルのパス・行・語・キーを待っている試験を毎回 `src`・`scripts`・`tools` から探して流す（`scratchpad/related.mjs <作業ツリー> <始めの commit> 4`）。パスを分けて書いた読み方（`read('app', '(tabs)', 'history', …)`）は普通の検索で漏れるので、`'(tabs)'` でも探す
5. **`5635615e` までに変わった所**（形は同じで、行が数行ずれる。行番号より語で探す）
   - `settings.tsx` の行に `wrapLabel` が付いた（旅行とレート・Pro+ の節）。部品へ移す時・行を並べ直す時に、**そのまま持って行く**
   - `history/index.tsx`・`calendar/index.tsx`・`item-detail.tsx`・`trip-list.tsx`・`TripLimitSheet.tsx` の金額とボタンの形（`src/utils/text-fit.ts`・`src/hooks/use-stack-when-wrapped.ts`）。中身は触らない
   - `(tabs)/history` のパスを書いた試験が 1 本増えた：`src/utils/text-fit.test.mjs:13,14`（U2 で直す。付録 A に足した）。`proplus-shape-screens-render` もパスの行が増えた（:84,157,729,734,742）
   - `/settings` へ行く所の行：`history/index.tsx:336`・`(tabs)/index.tsx:1123`（ほかの 2 つは同じ）
   - 「直す前の版と比べる」試験の相手は、`2fe6ab4a` ではなく**その単位を始める直前の commit** にする

---

## 1. 今の画面・道・入口（事実）

### 1-1. 下タブ
| 事実 | 場所 |
|---|---|
| 7 つ：`index`（:69）・`translation`（:86。iOS 以外は `href: null`）・`converter`（:99）・`history`（:111）・`calendar`（:120）・`analytics`（:129）・`settings`（:138） | `src/app/(tabs)/_layout.tsx` |
| タブを押した時（`screenListeners.tabPress` :40-67）：未保存なし→`triggerTabScrollReset(route.name)`。未保存あり→止めて確認→`discardHandler()`→旗を下ろす→`navigation.navigate(route.name)` | 同上 |
| スクロールの登録簿。キーは `index`・`history`・`calendar`・`analytics`・`settings` | `src/utils/tab-scroll-reset.ts` |
| 詳細を開いたまま同じタブを押すと一覧へ戻る動きは、expo-router の中の Stack が**すぐ上の親**の `tabPress` を聞いて行う | `node_modules/expo-router/build/fork/native-stack/createNativeStackNavigator.js:60-82` |
| root の Stack は `(tabs)` を含め 23 画面。`settings` は無い | `src/app/_layout.tsx:47-78` |
| `(tabs)` という名前は `src/components/trip-delete.tsx:43` の RESET が使う。**変えない** | |

### 1-2. 記録になる 3 つの面
| 面 | 場所 | 残す物 |
|---|---|---|
| 履歴 | `(tabs)/history/{_layout,index,item-detail,item-edit}.tsx` | 絞り込み `index.tsx:79-81`・戻った時の読み直し :134-138・見出し（旅行名とレート札）:196-208・候補等の区切り :253-276（見た目 :496-516）・カテゴリー札 :280-312・旅行なし :324-336 |
| カレンダー | `(tabs)/calendar/{_layout,index,item-detail,item-edit}.tsx`（後ろの 2 つは履歴の再 export・`_layout` に `anchor: 'index'`） | 表示月・選んだ日・スクロールの登録 :98 付近・予定カード :251-266・見出し「買い物カレンダー」:238 |
| 分析 | `(tabs)/analytics.tsx`（1 枚・Stack 無し） | 期間・スクロールの登録 :67-71・見出し :263-265・期間の切り替え :268-291・Pro の案内 :249 |

- 記録の詳細・編集の戻り先は `src/utils/item-route-core.ts` が**見えている道**（`/history/…`・`/calendar/…`・`/proplus/…`）で決める。`(tabs)`・`(records)` のような括弧の名前は道に入らないので、道を変えなければ直さなくてよい
- 同じ画面を別の所から再 export：`src/app/proplus/item-detail.tsx:8`・`item-edit.tsx:7`・`src/app/trip-record-edit.tsx:8`

### 1-3. 設定（`src/app/(tabs)/settings.tsx`・548 行）
| 今の中身 | 行 | 行き先 |
|---|---|---|
| 現在の旅行のカード | :198-286 | 旅行タブ |
| 旅行とレート：旅行管理・レート設定・為替の自動取得（`useFxEntryVisible` が真の時だけ） | :288-317 | 旅行タブ |
| 同じ節の「基準通貨」「通貨選択」 | :300-309 | 設定に残す |
| 切り替えのシート 2 枚と処理（`handleSwitch` ほか） | :136-187・:383-400 | 旅行タブ（**1 行も変えずに移す**） |
| データ：データ管理・AI の同意（`AiConsentsRow`） | :319-328 | 設定に残す |
| Pro+：地図・予定・AI 翻訳・比べる・Pro+ のホーム・Pro+ のデータを削除 | :330-352 | 下の 1-5 |
| サポート・表示言語（開発と Web だけ）・アプリ情報・開発用・開発のプラン切り替え・現在のプラン | :354-379 | 設定に残す |

設定へ行く道：`converter.tsx:217`・`history/index.tsx:333`・`(tabs)/index.tsx:1114`・`index.web.tsx:376`（4 つとも**旅行を作る・選ぶため**）、`purchase-complete.tsx:22`、`<Redirect href="/(tabs)/settings" />` 5 か所（`pro.tsx:65`・`pro-features.tsx:40`・`purchase-complete.tsx:26`・`purchase-confirm.tsx:57`・`purchase-restore.tsx:19`）、`src/lib/proplus/proplus-nav-core.ts:18-22`、使われていない `src/components/app-tabs.web.tsx:22`

### 1-4. プランの画面（今は 2 つ）
- `/pro`＝`src/app/pro.tsx`（286 行）：契約中は契約の管理、未契約は Pro の案内→`/purchase-confirm`・`/pro-features`・`/purchase-restore`。最後に門が開の時だけ `ProPlusPlanCallout`
- `/proplus/plans`＝`src/app/proplus/plans.tsx`：3 プランの比較・Pro+ の購入・復元・契約の管理。**Pro を買う道が無い**。「Pro+の機能を使う」は `router.replace('/proplus')`（:149）
- `/pro` を開く所 14：`analytics:249`・`converter:503`・`history/index:237`・`index:2350`・`index.web:419`・`settings:395`・`data-management:70`・`pro-features:72-73`・`trip-create:449`・`trip-edit:546`・`trip-list:238`・`trip-records:327`・`CurrentPlanCard`・`trip-hub-switch:103`
- `/proplus/plans` を開く所 8：`settings:344`・`proplus/index:81`・`itinerary-read-panel:40`・`plan-compare:118`・`proplus-shortcut:76`・`proplus-ui:28`・`trip-hub-screen-core:391`・`deep-link-core:65`

### 1-5. Pro+ のホーム（`/proplus`）が無くなる時に、入口の移し先が要る物
| 今の入口 | 新しい入口 | 単位 |
|---|---|---|
| 旅のしおり・予定・リマインダー・持ち物・買い物リスト・メモ・資料・地図 | 旅行タブの Pro+ の区画（しおりの行と同じ物） | U8b |
| AI に相談（`canConsult` が真の時） | 同じ区画の行 | U8b |
| 共有されたお店の知らせ（`ShareInboxNotice`） | 旅行タブの Pro+ の区画の一番上（予定の画面 `schedule.tsx:302` にも在る。残す） | U8b |
| **横断検索**（`/proplus/search`。**入口はここだけ**） | 記録・旅行の右上の虫眼鏡 | U9a |
| **AI 翻訳**（入口は設定とホームだけ） | 翻訳タブの行 | U9a |
| 旅行が無い時の案内（`NoTripGuide`） | 旅行タブのカードの「旅行なし」の形（`settings.hero.empty.*`）と「旅行管理」の行が同じ役目 | U6 |
| プランの行・「比べる」 | 設定の「現在のプラン」→ `/pro` | U7b・U10 |
| Pro+ のデータを削除 | 設定 → データ | U9b |
| 開発用・検証用の注意書き（`proplus.home.devNotice`・`qaNotice`・開発のプラン） | 旅行タブの Pro+ の区画の一番上（開発・検証の Build だけ） | U8b |
| `/proplus` へ戻す所：`ai-translate.tsx:59`・`assist.tsx:72`・`lists.tsx:66`・`reminders.tsx:54`・`use-apply-flow.ts:52-54`（本文が `hook-frozen-bodies.mjs:22` で固定）・`screen-flow-core.ts:145` | **直さない**。`/proplus` を転送の道として残す | U9b |

### 1-6. 外からの道
- `src/app/+native-intent.tsx` → `src/lib/deep-link-core.ts:60-72` の表（`/x/camera` など 10 本）。Pro+ の行き先は門が閉なら `/`
- 通知 `src/hooks/use-notification-sync.ts:174`（`/x/trip/reminders`）・共有 `share-inbox-notice.tsx:20`（`/proplus/import`）・ウィジェットと Watch（`/x/…` だけ。Swift の側に道は無い）
- 見本の絵の道具 `tools/store-assets/apps/tabirate/profile.json:416-505`（`/history`・`/calendar`・`/analytics`・`/proplus/map` ほか）

---

## 2. 新しい道

### 2-1. ファイルの形
```
src/app/
├─ _layout.tsx                 root の Stack。settings を足す（24 画面）
├─ settings.tsx                ← (tabs)/settings.tsx（道は /settings のまま）
├─ pro.tsx                     プランの画面（門が開なら 3 プラン・閉なら今の形）
├─ proplus/index.tsx           旅行タブへの転送だけ
└─ (tabs)/
   ├─ _layout.tsx              5 つ：index・translation・converter・(records)・trip
   ├─ index・translation・converter
   ├─ (records)/
   │  ├─ _layout.tsx           Tabs（下のバーを描かない）：history・calendar・analytics
   │  ├─ history/…  calendar/…  analytics.tsx      ← git mv（中身はそのまま）
   └─ trip.tsx                 新しい画面（道は /trip）
```

**記録タブの作り方（決めた事）**：`(records)` の中を、下のバーを描かない `Tabs` にする。
- 道が 1 本も変わらない（`/history`・`/calendar`・`/analytics`・`/calendar/item-detail`）。ウィジェット・見本の絵・戻り先・`item-route-core.ts` を直さずに済む
- 面ごとに画面が残る：絞り込み・表示月・スクロール・開いていた詳細が、面を行き来しても消えない（今の別々のタブと同じ）
- 採らなかった形：①`history/index.tsx` を 3 面の入れ物にする（カレンダーの詳細の戻り先と、道 `/calendar` を作り直す事になる）②カレンダーと分析を `href: null` の隠しタブのままにする（面を開いている間、下のバーで「記録」が選ばれない）③上に置くタブ（`tabBarPosition: 'top'`。詳細へ進む時に帯が消えて画面が跳ねる）

### 2-2. 道の表
| 古い道 | 新しい道 | 転送 |
|---|---|---|
| `/`・`/translation`・`/converter` | 同じ | 要らない |
| `/history`・`/history/item-detail`・`/history/item-edit` | 同じ（中の場所だけ変わる） | 要らない |
| `/calendar`・`/calendar/item-*`・`/analytics` | 同じ | 要らない |
| `/settings` | 同じ（下タブの外の画面になる） | 要らない。`/(tabs)/settings` と書いた 5 か所だけ `/settings` へ直す |
| —（新しい） | `/trip` | — |
| `/pro` | 同じ。プランの正の道 | 要らない |
| `/proplus/plans` | `/pro` と同じ部品を出す薄い道として残す | 要らない。アプリの中の開く所は全部 `/pro` へ |
| `/proplus` | `/trip` | 画面が前に来た時に `router.dismissTo('/trip')` |
| `/proplus/map`・`schedule`・`lists`・`notes`・`reminders`・`attachments`・`search`・`assist`・`ai-translate`・`import`・各編集 | 同じ | 要らない |
| `/proplus/trip-hub?tripId=N` | 同じ（終了した旅行の記録から開く） | 要らない |
| `/proplus/trip-hub`（引数なし） | 同じまま残す（アプリの中の入口は無くなる） | 下の「決めた事」 |
| `/pro-features`・`/purchase-*` | 同じ | 要らない |

外からの道（`EXTERNAL_ROUTES`）で変えるのは 1 行だけ：`plans` の行き先を `/proplus/plans` → `/pro`（`proPlus: true` の守りは残す。門が閉なら今と同じ `/`）。通知・共有・ウィジェット・Watch は変えない。

### 2-3. 転送のしかたと、`(tabs)` を 2 枚にしない決まり
**`(tabs)` が 2 枚になると、カメラも 2 つになる。** root の画面からの移り方を、この表に限る。

| 今いる所 → 行き先 | 使う物 | 理由（実装で確かめた） |
|---|---|---|
| 下タブの中 → 下タブの中 | `router.push`・`router.navigate`（今と同じ） | タブを選ぶだけ |
| 下タブの中 → `/settings`（歯車） | `router.navigate('/settings')` | 二重に押しても 1 枚（いま開いている画面と名前が同じなら積まない） |
| root の画面 → 下タブの中 | `router.dismissTo('/trip')`、または `router.dismissAll()` の後に `router.navigate(…)`（前例：`trip-list.tsx:168`・`trip-created.tsx:35-44`・`purchase-complete.tsx:21-22`） | `navigate` だけだと新しく積む（`layouts/StackClient.js:80-180`）。`<Redirect>`・`replace` は今の画面を新しい `(tabs)` に置き換える＝下に在る分と 2 枚 |
| root の画面 → root の画面 | `push`・`replace`・`<Redirect>` | 問題ない |
| 直接開かれて戻る先が無い時 | `router.replace('/trip')` など | 下に `(tabs)` が無いので 1 枚 |

移り方の部品：`src/components/navigation/`（新しい）の `open-tab.ts`（`openTab(href)`＝`router.dismissTo(href)`。渡すのは下タブの中の道だけ。直書きの道は U1 の静的な試験が見る）と `forward-to-tab.tsx`（前に来た時に `openTab('/trip')`）。**`src/components/proplus/` の中に置かない**：静的な決まり P4b（`proplus-screens-static.test.mjs:962-1021`）が `src/app/proplus/` と `src/components/proplus/` での `router.dismissTo` を禁じている。決まりは緩めない。

### 2-4. expo-router（SDK 56・`expo-router` 56.2.7）で確かめた事
| 事 | 根拠 |
|---|---|
| `href: null` のタブは、バーに出ないが link では開ける。`_layout` の無いフォルダーの画面は、近い `_layout` の名前（例 `(records)/history`）で並ぶ | 公式「Tabs」（docs.expo.dev/router/advanced/tabs）・`build/getRoutesCore.js:17-18,443-485` |
| タブの中に Stack を入れる形・タブごとに履歴が残る形 | 公式「Common navigation patterns」（docs.expo.dev/router/basics/common-navigation-patterns） |
| `(tabs)` に置いた画面のファイルは、`Tabs.Screen` を書かなくてもタブに出る（隠すなら `href: null` を書く） | 同上・`build/useScreens.js:63-131` |
| 中の Stack が「もう一度押し」を聞くのは**すぐ上の親**だけ。間に `(records)` の Tabs が入ると届かない → U5 で自分で書く | `createNativeStackNavigator.js:60-82` |
| `TabActions.jumpTo(name)`・`StackActions.popToTop()` は `expo-router/react-navigation` から取れる（前例 `src/hooks/use-discard-guard.ts:11`） | `react-navigation/routers/index.d.ts:7,9` |
| Tabs の `backBehavior` の既定は `firstRoute`（戻るで最初のタブへ）。中の Tabs で既定のままだと「カレンダー→戻る→履歴→戻る→カメラ」になる → `none` にする | `routers/TabRouter.js:96` |
| 届いた引数（`screen`）は 1 回だけ使われる（`CONSUMED_PARAMS`） | `core/useNavigationBuilder.js:82,216,455` |
| `dismissTo`＝`POP_TO`。下に在ればそこまで戻る。無ければ今の画面を置き換える | `layouts/StackClient.js`・`routers/StackRouter.js` |

---

## 3. 単位への分け方

大きさは 小＜中＜大。どれも発注の「1〜3 時間ぶん」に入るように切った（時間は測っていない）。

| 単位 | 中身 | 大きさ | 先に要る物 | 同時に進められる物 |
|---|---|---|---|---|
| U1 | 道の試験の土台（製品は変えない） | 中 | — | U2・U3・U4・U8a |
| U2 | 3 つの面を `(records)/` へ動かすだけ（7 タブのまま） | 中 | — | U1・U3・U4・U8a |
| U3 | 現在の旅行のカードと切り替えを部品にする（見た目は同じ） | 中 | — | U1・U2・U4・U8a |
| U4 | 新しい文のキーを足す（13 言語） | 小 | `feat/answers-texts` | U1・U2・U3・U8a |
| U5 | 「記録」タブ（7 → 5 タブ：カメラ・翻訳・換算・記録・設定） | 大 | U1・U2・U4 | U8a |
| U6 | 「旅行」タブの画面を作る（隠したまま）と、為替の行の守りの引き継ぎ | 大 | U3・U4・U5 | U8a |
| U7a | 旅行タブを出し、設定を下タブの外へ（歯車・行き先・7 つの文） | 大 | U6 | U8a |
| U7b | 設定の中身を並べ直す | 中 | U7a | U8a |
| U8a | 旅のしおりの描画を部品にし、旅行タブ用の核を作る（見た目は同じ） | 中 | — | U1〜U7b |
| U8b | 旅行タブの Pro+ の区画と、紹介の 1 行 | 大 | U7a・U8a | — |
| U9a | 残りの新しい入口を足す（検索・AI 翻訳）と、下タブへの移り方の直し | 中 | U1・U8b | — |
| U9b | Pro+ のホームを転送にし、古い入口を消す | 大 | U7b・U9a | — |
| U10 | プランの画面を 1 つに | 中 | U9b | — |
| U11 | 仕上げ（確かめの表・使われていない物・通しの検品） | 小 | 全部 | — |

- **どの単位の終わりでも、今の公開の形（門が閉）として使える状態**にする（行き止まりと、消えた入口を作らない）。新しい入口を足す（U8b・U9a）→ 古い入口を消す（U9b）の順を守る
- 並べて進められるのは、はじめの U1〜U4 と、U8a（`trip-hub.tsx` と新しいファイルだけを触る）。U5 からは同じ `(tabs)/_layout.tsx`・`gx07g-screens.test.mjs`・`proplus-entry.test.mjs`・`scripts/web-check/screens.mjs`・`web-check-script.test.mjs` を順に変えるので、1 つずつ
- U1〜U4 を並べる時に行が近い試験：`proplus-entry`・`history-budget-home`・`use-fx-lapse-px05`・`screen-wiring-w07`（U2 と U3 が別の行を直す）・`gx07g-screens`（U2 と U4）
- 独立した検品：U5（未保存の守り）・U6 と U7a（切り替え・為替の行の守り）・U10（購入）は、実装と別の担当が必ず見る

### U1 道の試験の土台
**足す物**（試験だけ）
1. `src/lib/app-routes-static.test.mjs`：`src/app`・`src/components`・`src/hooks`・`src/lib` の `router.push／replace／navigate／dismissTo('…')`・`{ pathname: '…' }`・`<Redirect href="…">`・`EXTERNAL_ROUTES` の `to` を全部集め、`src/app` に画面のファイルが在るかを見る（括弧のフォルダーは道から外す。`/x/…` は外の道なので外す）。**`(tabs)/` を書いた道は不合格**にする（今は 5 か所が当たる。その 5 か所だけ、U7a で空にする一覧として持つ）
2. `src/utils/records-tab-nested.test.mjs`：**本物の** expo-router の `core`・`routers` で「root の Stack →（tabs）→（records）→ Stack」を組み、state を比べる。前例は `src/components/trip-delete-navigation.test.mjs`（同じ道具 `tools/test-helpers/mini-render.mjs`）

**入れ子の試験で確かめる組**（結果は必ず「`(tabs)` が 1 枚か」と「前に出ている画面」の両方を見る）
| # | 操作 | 待つ結果 |
|---|---|---|
| N1 | 記録を初めて押す | 履歴の一覧 |
| N2 | `/history` へ移る → 面をカレンダーに → カメラ → 「記録」 | **カレンダーに戻る**（前の `screen: 'history'` の引数が、もう一度効かない） |
| N3 | カレンダーの詳細を開く → カメラ → 「記録」 | 詳細のまま |
| N4 | 履歴の詳細を開いたまま面の中で `jumpTo('calendar')` → `jumpTo('history')` | 履歴の詳細が残る |
| N5 | カレンダーの面で「戻る」 | 履歴へは行かない（`backBehavior: 'none'`） |
| N6 | 設定（root）の上で `dismissTo('/trip')` | 設定が閉じ、旅行タブ |
| N7 | `/proplus` → 転送、`/proplus/schedule` → `/proplus` へ置き換え → 転送 | 旅行タブ・`proplus` は残らない |
| N8 | 冷えた起動で `/proplus` だけが在る → 転送 | `(tabs)` が 1 枚で旅行タブ |
| N9 | 旅行の一覧の `dismissAll()` → `navigate('/history')` | 履歴の一覧 |
| N10 | 旅行の完全削除の RESET（`trip-delete.tsx:43`） | 今の試験と同じ |
| N11 | 起動中に外の道 `/calendar`（`pop: true` つき） | カレンダーの面 |
| N12 | **今から在る動き**：root の画面から下タブの中へ：買い物リストの「記録として保存」（`lists.tsx:144` の `navigate`）・AI 翻訳の「翻訳を開く」（`ai-translate.tsx:499,512` の `push`）・言語の選択（`translation-language-select.tsx:59` の `navigate`） | 2 枚になるかを**記録する**（`push` は 2 枚になる見込みが高い）。2 枚なら、買い物リストと AI 翻訳は U9a で直す。言語の選択は引数を返す仕組みなので別に扱う（§6 の 1） |

**注意**：素の `StackRouter` は expo-router の Stack と `NAVIGATE` の動きが違う。`layouts/StackClient.js` の `stackRouterOverride`（:51-349）を使う。このファイルは読み込みの時に react-native を要るので、偽の `react-native` を渡して読むか、関数の本文だけを取り出して動かす。
**道から action への変換も本物を通す**：`router.dismissTo('/trip')` などを手で書いた action にすると、自分の思い込みを確かめるだけになる。`expo-router/build/global-state/routing.js`（`linkTo`・`dismissTo`・`navigate`・`push`・`replace`）を動かす。上のどちらかができない時は、N6〜N9・N11・N12 を合格と書かず、§8 の実機へ回す。
**先に落ちる試験**：1 は「`(tabs)/` を書いた道は 0」で今 5 件落ちる事を見てから、一覧に入れて通す。2 は製品を変えないので「落ちる」は無い。代わりに `backBehavior` を既定にすると N5 が、`navigate(route)` に古い引数を付け直すと N2 が落ちる事を確かめる。

### U2 3 つの面を `(records)/` へ動かすだけ
**変える所**
- `git mv`：`(tabs)/history/`・`(tabs)/calendar/`・`(tabs)/analytics.tsx` → `(tabs)/(records)/` の下へ。`(records)/_layout.tsx` は**まだ作らない**。`calendar/item-*` の `'../history/item-*'` は同じ並びで動くので変えない
- `(tabs)/_layout.tsx`：`Tabs.Screen` の名前を `(records)/history`・`(records)/calendar`・`(records)/analytics` に。`triggerTabScrollReset(route.name)` は、最後の `/` の後ろだけを渡す（登録簿のキーは変えない）
- 製品の import：`proplus/item-detail.tsx:8`・`proplus/item-edit.tsx:7`・`trip-record-edit.tsx:8` の `'(tabs)/history/…'` → `'(tabs)/(records)/history/…'`
- 製品の中に在るパスの文字：`src/lib/hard-delete/storage-registry-core.ts:144`（`fileSystem` 欄の `history/item-edit.tsx`）
- 見本の絵の道具：`tools/store-assets/apps/tabirate/fixture.test.mjs:94` の `isTab` に `(tabs)/(records)/` も見せる（`npm run test:store-assets`。`npm test` には入っていない）・`profile.json:274` の `$note`

**変えない所**：画面の中身・道・見た目・タブの数。`git diff -M` で、動かした 9 ファイルの中身の差が 0 行である事を報告に書く
**先に落ちる試験**：`src/utils/item-route-core.test.mjs:67-71` に「`(tabs)/history`・`(tabs)/calendar`・`(tabs)/analytics.tsx` が残っていない・`(records)` の下に在る」を足す
**直す今の試験**：付録 A の「履歴」「カレンダー」「分析」の全部（パスだけ）と、タブの名前を待つ 3 本：`gx07g-screens.test.mjs:21-37` と :382-391（絵の正規表現 `name="([a-z]+)"` は括弧と `/` を拾わないので直す）・`item-route-core.test.mjs:77`
**壊して確かめる守り**：`gx18-g3b`・`gx18-g5`・`gx18-g6`・`gx18-r`・`hx67` の mutation-check を `--check`（当て先のパスが全部見つかる事）
**確かめ**：`npm run test:store-assets` も流す

### U3 現在の旅行のカードと切り替えを部品にする
**変える所**（設定の見た目と動きは同じ）
- `src/hooks/use-active-trip-switch.ts`（新）：`settings.tsx:71-84` の state と ref・:136-187 の処理を**そのまま**移す。`useTrips()` は中で呼ばず、画面が呼んだ物を引数でもらう（呼ぶ回数を増やさない）
- `src/components/domain/CurrentTripCard.tsx`（新）：:198-286 の描画
- `src/components/domain/ActiveTripSwitchSheets.tsx`（新）：:383-400 のシート 2 枚。スクロールの外に置く（今と同じ）
- `settings.tsx`：上の 3 つを使う形に

**変えない所**：文・色・`console.warn` の文字・切り替えの順（iOS は切り替えのシートが閉じ切ってから上限のシート）・`useTrips()` が 1 画面 1 回。**`trip-hub-switch.tsx` とは、まとめない**（一覧の読み方と、終わらせた後の件数の読み直しが違う。まとめるのは UX-02 の後の片付け）
**先に落ちる試験**：`src/components/current-trip-card-render.test.mjs`（新）：①使用中あり／なし／予算なし／国内／自動レートの 5 形を、`git show <この単位の直前の commit>:src/app/(tabs)/settings.tsx` の描画と比べる ②無料版で記録中でない旅行を選ぶ→切り替えず、シートが閉じ切ってから上限のシートが 1 回 ③「終了して切り替える」の 2 度押しで 1 回だけ
**直す今の試験**：`history-budget-home.test.mjs:288`・`screen-wiring-w07.test.mjs:87`・`trip-period-core.test.mjs:106`・`use-fx-lapse-px05.test.mjs:331`・`trips-core.test.mjs:191`（カードの行を待つ分は、新しい部品のファイルを読む）、`settings-tab-equivalence-w10c.test.mjs`（道具 `settings-tab-env-w10c.mjs` に新しい部品を**本物**で通す。比べる中身は変えない）、`proplus-public-build-render.test.mjs:179`
**壊して確かめる守り**：`isReadOnlyTrip` の枝を外す・`endingRef` を外す・`onDismiss` を待たない、の 3 つが上の試験で落ちる

### U4 文とキー（13 言語）
§7 の「新しいキー」4 つと `settings.currency.caption` を、13 の辞書に**足すだけ**。今の文は変えない・消さない（まだ使っているため）。
**変えない所**：`tabs.history`・`tabs.calendar` は**消さない・値を変えない**（ウィジェットの札 `apple-labels-core.ts:28-29` と `aw-mutation-check` が使う）。`tabs.analytics`・`tabs.settings` は U11 で片付ける
**先に落ちる試験**：`gx07g-screens.test.mjs` に、新しい 5 つの ja の値・`tabs.trip` が 13 言語とも `tripList.title` と同じ・`tabs.records` が 13 言語とも空でなく §4 の表の語、を足す
**直す今の試験・道具**：用語集 `src/i18n/glossary/fr.mjs`（`tabs.records` の「Registre」を例外に足す。書き方は同じファイルの今の例外に合わせる）・`src/i18n/i18n-glossary.test.mjs`
**注意**：場所が変わって嘘になる 7 つの文は、行き先（`/settings`→`/trip`）と同じ U7a の commit で直す。U4 では 13 言語の案を報告に書くまでにする（先に入れると、間の版で文と行き先がずれる） 案は `design/ux02-u7a-texts-draft.json`（AI の下訳。U7a で辞書へ入れたら消す）

### U5 「記録」タブ（7 → 5 タブ：カメラ・翻訳・換算・記録・設定）
**変える所**
1. `src/app/(tabs)/(records)/_layout.tsx`（新）：
```tsx
import { Tabs } from 'expo-router';

/** 記録タブの中の 3 つの面。下のバーは外側の (tabs) だけが描く。面の切り替えは各面の一番上の `RecordsHeader` */
export default function RecordsLayout() {
  return (
    <Tabs tabBar={() => null} backBehavior="none" screenOptions={{ headerShown: false }}>
      <Tabs.Screen name="history" />
      <Tabs.Screen name="calendar" />
      <Tabs.Screen name="analytics" />
    </Tabs>
  );
}
```
2. `src/utils/records-tab-core.ts`（新・純粋関数・import 0）：
```ts
export const RECORDS_ROUTE = '(records)';
export const RECORDS_FACES = ['history', 'calendar', 'analytics'] as const;
export type RecordsFace = (typeof RECORDS_FACES)[number];

/** 前に出ている面と、一覧へ戻す Stack の key（詳細・編集を開いている時だけ）。まだ開いていない時は履歴 */
export function recordsFront(tabs: NavState | undefined, recordsRouteKey: string): { face: RecordsFace; popKey: string | null };
```
   中の state が無い→`{ face: 'history', popKey: null }`。面の名前が 3 つのどれでもない→`history`。`popKey` は、面の state が `type: 'stack'`・`index > 0`・`key` 在りの時だけ
3. `(tabs)/_layout.tsx`：`Tabs.Screen` の 3 つを `name="(records)"`・`title: t('tabs.records')` の 1 つに（絵は今の履歴の `clock`／Android・Web も今の履歴と同じ）。`tabPress` の「未保存なし」の枝：
```tsx
if (route.name === RECORDS_ROUTE) {
  const { face, popKey } = recordsFront(navigation.getState(), route.key);
  // 中の Stack は、すぐ上の親（中の Tabs）の tabPress しか聞かない。選んでいる時だけ、一覧へ戻す
  if (navigation.isFocused() && popKey) navigation.dispatch({ ...StackActions.popToTop(), target: popKey });
  triggerTabScrollReset(face);
} else triggerTabScrollReset(route.name);
```
   **未保存ありの枝は 1 文字も変えない**（止める→確認→破棄→旗を下ろす→`navigate(route.name)`。同じタブを押して「破棄」しても編集の画面に残る、も今と同じ）
4. `src/components/domain/RecordsHeader.tsx`（新）：`face` を受け取り、上の段に「記録」（`tabs.records`・`accessibilityRole="header"`）、下の段に 3 つの区切り（`history.title`・`calendar.backTitle`・`analytics.title`）
   - 見た目は履歴の候補等の区切り（`history/index.tsx:496-516`）の値をそのまま使う。新しい色・数字を作らない
   - 読み上げは分析の期間の切り替え（`analytics.tsx:268`）と同じ `tablist`／`tab`／`selected`。`hitSlop` を足して高さ 44pt 以上に
   - 3 つの語は `numberOfLines={1}`・`adjustsFontSizeToFit`・`minimumFontScale={0.8}`
   - 押した時：同じ面なら `triggerTabScrollReset(face)` だけ。違う面なら `triggerTabScrollReset(行き先)` → `navigation.dispatch(TabActions.jumpTo(行き先))`（今、別のタブを押した時と同じ「先頭から」）。**`router.navigate('/calendar')` は使わない**（引数の `screen` が付き、開いていた詳細が崩れる）
5. 各面の `index` の、スクロールの中の一番上に `RecordsHeader` を置く。詳細・編集には置かない
   - 履歴：今の見出し（旅行名とレート札）はその下に残す。旅行なしの形（:324-336・スクロール無し）にも置く
   - カレンダー：「買い物カレンダー」の行と旅行の札は残す（2026-12-02 に「予定」と見分けが付かなかった所）。文字の大きさだけ、画面の題から小見出しの値（`tokens.ts`）へ下げる
   - 分析：題「分析」は区切りと同じ語なので消す

**変えない所**：3 面の中身・絞り込み・読み直し・`registerTabScrollReset` のキー・詳細と編集・カレンダーの `anchor`
**決めた事と理由**
- 区切りは固定せず、今の題と同じくスクロールの中に置く。文字を大きくした時に読む場所が減らない。下へ送った後は「記録」をもう一度押すと先頭へ戻る（2 回で面を替えられる）
- 最後に見た面は**動いている間だけ**覚える（中の Tabs が持つ state）。起動し直したら履歴。端末に覚えない理由：設計の文は「最後に見た面を覚える」だけで、保存の置き場を増やすほどの事ではない。足すなら後から 1 か所で足せる

**先に落ちる試験**
- `src/utils/records-tab-core.test.mjs`（新）：未訪問・面の一覧・詳細あり・編集あり・壊れた state・知らない名前
- `src/components/tab-press-render.test.mjs`（新）：本物の `(tabs)/_layout.tsx` を偽の Tabs で動かし、`tabPress` を呼ぶ。①カレンダーの詳細で「記録」→ `popToTop` の `target` がカレンダーの Stack ②カメラから「記録」→ `popToTop` を呼ばない・その面の先頭戻しが 1 回 ③未保存あり→止めて確認・破棄で `discardHandler` が 1 回・`popToTop` は 0 回
- `src/components/records-header-render.test.mjs`（新）：13 言語の 3 つの語・選択の印・押した時の `jumpTo`
- U1 の N1〜N5・N9・N11 を、手で書いた形から**本物の `(records)/_layout.tsx` の props** を読む形に替える

**直す今の試験**：`gx07g-screens.test.mjs:21-37`（5 つの名前と順）・:382-391（絵）・`item-route-core.test.mjs:77`・`proplus-entry.test.mjs:158` 付近（`Tabs.Screen` が 7 → 5。U6 で 6、U7a で 5）・`history-limit-render`・`proplus-shape-screens-render`・`photo-in-use-render`（偽の部品の表に `RecordsHeader` を足す）・`a11y-static.test.mjs` と `a11y-values.expected.json`（区切りの読み上げの行）・`web-check-script.test.mjs` と `scripts/web-check/screens.mjs`（`(records)/_layout` は画面でない・3 面が待つ文に `tabs.records` を足す）
**壊して確かめる守り**：①`target: popKey` を外す ②`isFocused()` を外す（別のタブから戻った時に詳細が閉じてしまう）③`preventDefault` を記録だけ外す ④`backBehavior` を既定に ⑤`jumpTo` を `router.navigate` に、の 5 つが試験で落ちる

### U6 「旅行」タブの画面を作る（まだ見せない）と、為替の行の守りの引き継ぎ
**U6 以降の注意**：`anchor` は `router.push` には効かない。未訪問の面の詳細を、ほかの画面から push で開くと下に一覧が無い。新しい入口は一覧を先に置くか、リンクの形で開く

**変える所**
- `src/app/(tabs)/trip.tsx`（新）。上から：①題 `tabs.trip` ②現在の旅行のカード（U3 の部品。見出し `settings.currentTrip.label`・注記 `settings.hero.caption`）③節 `settings.section.tripRate`「旅行とレート」
  | 行 | 語 | 行き先 | 出す時 |
  |---|---|---|---|
  | 旅行の一覧 | `settings.row.tripList`・件数 | `/trip-list` | いつも |
  | レート設定 | `settings.row.rateSetup`・今のレート | `/rate-setup` | いつも |
  | 為替の自動取得 | `fx.settings.title` | `/fx-settings` | `useFxEntryVisible()` が真 |
  | この旅行の記録 | `nav.tripRecords` | `/trip-records?id=今の旅行` | 使用中の旅行が在る時 |
  | 新しい旅行 | `nav.tripCreate` | `/trip-create` | いつも |
- `useTrips()` は 1 回・`useHistory()`・前に来た時の一覧の読み直し・`registerTabScrollReset('trip', …)`・④切り替えのシート
- `(tabs)/_layout.tsx`：`<Tabs.Screen name="trip" options={{ href: null, title: t('tabs.trip') }} />`（**書かないと 6 つ目のタブとして出てしまう**）

**変えない所**：設定の画面（まだ同じ物が 2 か所に在る）。`useFxActions()` は使わない（中で `useTrips()` を呼び、DB の読みが増える。今の設定と同じ理由）
**足さない物**：無料版で終わった旅行の入れ忘れの案内（決定表の 50 は未決）
**先に落ちる試験**
- `src/components/trip-tab-render.test.mjs`（新）：無料・Pro × 旅行あり／なし × 為替の入口あり／なしで、行の並び・行き先
- `src/hooks/trip-tab-equivalence-ux02.test.mjs`（新。**`settings-tab-equivalence-w10c` の守りの引き継ぎ**）：この単位では設定と旅行タブが両方在るので、**同じ偽の環境で 2 つを直接比べられる**。①カードと「旅行とレート」の節の、同じ行の見える物・押した先が、設定と同じ ②入口を出せない組では `useTrips()` 1 回・読み書き 0・取得 0 ③無料版の同意の読みは 1 回、プランが上がって下がった時は読み直すまで行を出さない（今の :155〜:247 の 4 本を旅行タブへ写す）④「行を常に出す」「`useFxActions().canShowFxUi()` を使う」の変異が見つかる（:274・:288 と同じ）

**直す今の試験**：`gx07g-screens.test.mjs:382`（`href:` の数が 1 → 2。U7a で 1 に戻す）・`proplus-entry.test.mjs:158`（5 → 6）・`item-route-core.test.mjs:77`・`web-check-script.test.mjs`＋`screens.mjs`（`trip`・`trip-notrip` の行）・`settings-tab-env-w10c.mjs`（旅行タブも読めるように）
**壊して確かめる守り**：為替の門を外す・`useTrips()` を 2 回にする・使用中の旅行が無い時に記録の行を出す

### U7a 旅行タブを出し、設定を下タブの外へ
**変える所**
1. `git mv src/app/(tabs)/settings.tsx src/app/settings.tsx`。root の `_layout.tsx` に `<Stack.Screen name="settings" options={{ headerShown: true, title: t('settings.title') }} />`（`(tabs)` のすぐ後）。画面の中の題・`SafeAreaView`・`registerTabScrollReset('settings')` は外す
2. 設定から、旅行タブへ移った物を外す：現在の旅行のカード・旅行管理・レート設定・為替の行・シート 2 枚と `useActiveTripSwitch`・`useFxEntryVisible`。**ほかの節の順はまだ変えない**
   - 設定に残る読み取り：`useTrips()` は**1 回のまま残す**（使うのは `hasAnyTripData` だけ。基準通貨の `loadDefaultHome(hasAnyTripData)` が要る）。`useHistory()` も残す（データ管理の件数 `totalCount`）。どちらも消すと、基準通貨の初期値と件数が変わる
3. 直接開かれて戻る先が無い時だけ（`!router.canGoBack()`）、左上に戻るボタン（`HeaderBackButton`・`common.back`）→ `router.replace('/trip')`
4. `(tabs)/_layout.tsx`：`settings` を消し、`trip` の `href: null` を外して最後に置く。絵は `suitcase`（iOS）／`luggage`（Android・Web）
5. 歯車 `src/components/domain/SettingsGearButton.tsx`（新）：`gearshape`（今の設定タブと同じ絵）・読み上げは `settings.title`・44pt・`router.navigate('/settings')`。`RecordsHeader` の右と、旅行タブの題の右に置く。履歴・カレンダー・分析・旅行の 4 画面だけ（カメラ・翻訳・換算には置かない）
6. 行き先：`converter.tsx:217`・`history/index.tsx:333`・`(tabs)/index.tsx:1114`・`index.web.tsx:376` を `/settings` → `/trip`。`<Redirect href="/(tabs)/settings" />` 5 か所を `/settings` へ。`proplus-nav-core.ts:21` の `/settings` → `/trip`
7. §7 の「値を直す」7 つ（13 言語）と、`settings.tripRate.caption` を消して `settings.currency.caption` に替えるのを、この commit に入れる。用語集の例外（`fr.mjs`・`th.mjs`・`vi.mjs` が `converter.empty.body` を持つ）・`scripts/web-check/screens.mjs`・`tools/store-assets/README.md` の `converter.empty` も見直す。**`feat/answers-texts` が入った後の ja の辞書で、「設定」「〜タブ」「Pro+ のホーム」を探し直し、場所を言う文が増えていないか数える**（今の版では 7 つ）
8. `src/i18n/ja-literals-baseline.json:3` のパスを直す（ファイルを動かしたので `--update --allow-increase`。数は増えない事を commit に書く）

**変えない所**：`switchTrip`・`endCurrentAndSwitchTrip`・`createTrip`・`saveHomeCurrency`・購入の完了の「設定へ」（`dismissAll()` → `navigate('/settings')` のまま正しく動く）・文「設定の『Pro+のデータを削除』」（`hardDelete.*`。設定に残すので正しいまま）
**先に落ちる試験**：道の試験（U1）の「`(tabs)/` を書いた道」の一覧を空にする・`src/components/settings-screen-render.test.mjs`（新：旅行のカードとレートの行が**無い**・`useTrips()` 1 回・基準通貨の初期値と件数が今と同じ・戻る先が無い時の戻るボタン）・N6・`gx07g-screens.test.mjs` に「ja の辞書で『設定』を含むキーの**全部の一覧**」を固定する（知っている 7 つだけを見ると、8 つ目に気付けない）と、「直した 7 つのキーに、13 言語とも `settings.title` の語が残っていない」
**直す今の試験**（付録 A「設定」の全部。どちらの画面を見るかで分ける）
| 試験 | 見る先 |
|---|---|
| `hx87-ai-consents:213`・`gx02-prep:57`・`trip-create-screen:53`・`proplus-boot-core:144`・`proplus-entry:58-63` | `src/app/settings.tsx` |
| `fx-static-w10c:92,135,150`・`fx-w10c-mutation-check.mjs:60`（TAB）・`use-fx-lapse-px05:331`・`screen-wiring-w07:87`・`history-budget-home:288`・`trip-period-core:106` | `src/app/(tabs)/trip.tsx`（または U3 の部品） |
| `trips-core:191`（切り替えの直書きが無い事） | 両方 |
| `current-trip-card-render`（U3 の描画と切り替えの流れ。今は設定の画面を読む） | `src/app/(tabs)/trip.tsx` へ移す |
| `proplus-entry:130-132`（戻り先と実在）・`gate-core:679`（root の一覧に `settings`）・`gx07g-screens:21-37,382`・`gx07g-screens:58-88`（root の題） | 新しい形 |
| `settings-tab-equivalence-w10c`（7 本） | 下 |
| `proplus-public-build-render:179` ほか（直す前の版 `652b7c0` と比べる） | 比べるのを「Pro+ の節の行」だけに絞る。13 言語で「準備中」「AI」が無い事は残す |

`settings-tab-equivalence-w10c`：今は「`f224bf1` の設定と**全部同じ**」を守っている。設定から行が減るので、この比べは成り立たなくなる。守っていた中身は U6 の新しい試験に移してあるので、ここでは①設定に為替の行が 0・読み書き 0・`useTrips()` 1 回、を残し ②「画面まるごと同じ」の比べだけを消す。**消した 1 本ずつに、代わりの試験の名前を書いた対応の表**を報告に付ける
**壊して確かめる守り**：無料版の上限のシート・`(tabs)/settings.tsx` を残す（二重）・歯車を `push` に・戻る先が無い時のボタンを外す・設定の `hasAnyTripData` を偽に固定。`fx-w10c-mutation-check` を `--check`

### U7b 設定の中身を並べ直す
**変える所**：見本と設計 §6-7 の順に：現在のプラン（`SHOW_PRO`）→ 通貨（基準通貨・通貨選択・注記 `settings.currency.caption`。見出しは `trip.form.currency.label`）→ データ（データ管理・AI の同意）→ Pro+ の節（**今のまま。U9b で外す**）→ サポート → 表示言語 → アプリ情報 → 開発用
**変えない所**：各行の中身・行き先・出す条件。`SettingSection` は子の数で区切り線を引くので、条件つきの行は `{条件 && <SettingRow/>}` で書く（中で null を返す部品にすると線が残る。`AiConsentsRow.tsx:4` の注意と同じ）
**先に落ちる試験**：`settings-screen-render` に節の順（門が閉・開 × 無料・Pro）
**直す今の試験**：`proplus-public-build-render`・`web-check` の設定の行（順を見ている物が在れば）
**壊して確かめる守り**：`SHOW_PRO` の条件・AI の同意の条件を外す

### U8a 旅のしおりの描画を部品にし、旅行タブ用の核を作る（見た目は同じ）
**変える所**
1. `src/components/proplus/trip-hub-sections.tsx`（新）：`trip-hub.tsx` の節ごとの描画をそのまま移し、しおりの画面はこれを使う
2. `src/lib/proplus/trip-tab-hub-core.ts`（新・純粋関数）：`buildTripHubScreen(...)` の**出来た物**を受け取り、旅行タブに出す物だけにする
   | しおりの部分 | 旅行タブ | 理由 |
   |---|---|---|
   | 名前・期間・編集・切り替え | 出さない | カードに在る |
   | 大きい 1 枚（`hero`）：次の予定・予定なし・読み込み中 | 出す | |
   | `hero` のお金の形・`money` の節 | 出さない | 残り予算とレートはカードに在る |
   | `readOnly`（この旅行は見るだけ） | 出さない | カードにも今まで無い |
   | 今日の予定・持ち物の進み | 出す | |
   | 紹介（`intro`） | 出す | U8b |
   | 行（予定・リマインダー・持ち物・買い物・メモ・資料・地図） | 出す。`records` の行だけ除く。空になったら節ごと無し | 記録は「旅行とレート」に在る |
   | `accessNotice`・`blocked`・`saveUnknown` | そのまま渡す | |
   | 旅行なし（`noTrip`） | 日常の買い物の行だけ | 案内はカードに在る |
   | 読み込み中（`loading`） | `full`・`read_only` だけ `proplus.ui.loading` の 1 行。`upsell` は何も出さない | 無料・Pro の人に、使えない物の読み込みを見せない |
   | 読めない（`failed`） | `full`・`read_only` だけ、今の文と「やり直し」。`upsell` は何も出さない | 同じ |
   | 見つからない（`notFound`） | 何も出さない | 使用中の旅行を消した直後だけ起きる。カードが次の旅行に変わる |

上の表の「旅行なし」と「読めない」は、権利が決まった人の形。確認中・確かめられない間で、帯も紹介も出ない時は、旅行タブが `AccessNotice`（確認中／再試行）を 1 つ出す（U8b の検品の直し。§5-2）。

**変えない所**：`trip-hub-core.ts`・`trip-hub-screen-core.ts`・`use-trip-hub*`・しおりの画面の見た目
**先に落ちる試験**：`trip-tab-hub-core.test.mjs`（新・6 つの権利 × 上の表の形）。部品化は `trip-hub-screen-run` が、直す前と同じ描画である事を見る
**直す今の試験**：`trip-hub-screen-run`（部品の表に新しい部品を本物で足す）・`proplus-screens-static`（新しい部品も P4b の決まりの中）・`proplus-mutation-check.mjs`（`trip-hub.tsx` の描画を当て先にしている物のパス）・`use-apple-companion.test`・`use-fx-lapse-px05`・`schedule-screen-harness`・`b4-trip-records-entry`・`assist-screen-core`・`assist-screen-run`（`trip-hub.tsx` を読む物）
**壊して確かめる守り**：`records` の行を除くのを外す・`upsell` に読み込み中を出す

### U8b 旅行タブの Pro+ の区画と、紹介の 1 行
**変える所**
1. `src/components/proplus/trip-tab-plus.tsx`（新）：上から、開発・検証の注意書き → **`{screen.accessNotice && <AccessNotice … />}`**（`trip-hub.tsx:235` と同じ条件）→ `saveUnknown` の文 → `ShareInboxNotice` → U8a の物 → AI に相談（`canConsult` が真の時）。`trip.tsx` は `{proPlusEntryVisible && <TripTabPlus … />}` を、カードと「旅行とレート」の間に置く
   - **門が閉の時は部品を置かない＝Pro+ の保存も読まない**
   - `AccessNotice` を条件なしで置かない：この部品は `upsell` の人にも案内とプランへのリンクを描く（×が無い）。置くと、紹介が 2 つになり、決定の「1 行（閉じられる）」に反する
2. 紹介の 1 行（文は今の `proplus.hub.upsell`・行き先は `/proplus/plans`〈U10 で `/pro`〉・×の読み上げは `common.close`）
   - 閉じた事を覚える（設計 §6-3「×で閉じると、その旅行では再び出さない」）：`src/lib/proplus/trip-intro-closed.ts`（新）＋純粋な核。`expo-sqlite/kv-store`・キー `proplus_intro_closed_v1`・中身は旅行の id の並び（最大 500・古い物から捨てる）。前例は `src/lib/trip-local-language-core.ts`。読めない時は「閉じていない」、書けなくても画面では閉じたまま。Web は覚えない（`.web.ts` は何もしない）
   - 核へ渡す値：**`introHidden = settled && (まだ読めていない || この旅行で閉じた)`**。確認中と、確かめられない時は隠さない：その場所に「確認中」「確認できませんでした＋再試行」の帯が出る作り（`trip-hub.tsx:206-207`）なので、隠すと、×を押した後に Pro+ を買った人（まだデータが無い）から再試行も消える。まだ読めていない間に隠すのは、紹介が一瞬見えて消えるのを防ぐため
   - 登録簿：`storage-registry-core.ts` の `STORAGE_REGISTRY` に `kv('proplus_intro_closed_v1', 'gate', …)`、`STORAGE_CODE_FILES.kvStore` にファイル。全データの削除で消える。旅行 1 件の完全削除には**足さない**（§6 の「決めた事」）
3. `useProPlusData()` は「画面を作った時に 1 回」だけ読む（`use-proplus.ts:185-197`）。旅行タブは作ったまま残るので、読めなかった後に戻っても読み直さない。`useProPlusDataOnFocus()`（新・同じファイル）を足し、**前に来るたびに** `shouldLoadOnScreenOpen(今の store の値)` を見て読む。store の値を依存に入れない（入れると失敗のたびに読み続ける）。時計 `useNow` は前に在る間だけ動くので、そのままでよい

**変えない所**：しおりの画面・予定などの各画面・`useTrips()` の数（区画は旅行を選ばない）・設定の Pro+ の節（まだ残す）
**先に落ちる試験**
- `trip-tab-plus-render.test.mjs`（新）：門が閉なら部品も読みも 0・`upsell` は**紹介がちょうど 1 つ**で帯は 0・×の後は描き直しても 0・別の旅行では出る・確認中／失敗では紹介 0 で帯 1・**閉じた旅行 × 確認中／失敗でも帯は出る**・見るだけは帯 1 つと行
- `trip-intro-closed.test.mjs`（新：壊れた中身・500 件・書けない）
- `useProPlusDataOnFocus`（読めない→別のタブ→戻る、で 1 回だけ読み直す）

**直す今の試験**：`storage-registry.test.mjs`・`proplus-screens-static`・`share-inbox.test.mjs`（知らせを置く画面が増える）・`trip-tab-render`・`web-check` の `trip` の行
**壊して確かめる守り**：門を外す・`accessNotice` の条件を外す・`introHidden` の `settled` を外す・閉じた旅行の判定を外す・まだ読めていない間に出す

### U9a 残りの新しい入口を足す（検索・AI 翻訳）と、下タブへの移り方の直し
**変える所**
1. 虫眼鏡：`RecordsHeader` と旅行タブの題の右（歯車の左）に `/proplus/search`。出すのは `full` と `read_only`（検索の画面は見るだけの人も使える：`search.tsx:8`。見本は Pro+ だけだが、今使えている人から入口を取り上げない）。読み上げは `proplus.search.title`
2. 翻訳タブ（`translation.tsx`）に「AI 翻訳」の行：門が開・`aiText` の機能が在る時だけ。語は今の設定と同じ決め（音声も使えるなら `proplus.compare.aiTranslate`、無ければ機能の名前）。右に、準備中ならその語・`full` 以外なら `Pro+`。**この端末で翻訳が使えない時の形（:771-786）にも置く**（AI 翻訳は端末の翻訳が無くても使える。今は設定から開けている）。言語の選択と入力は動かさない
3. `src/components/navigation/open-tab.ts`（新）：`openTab(href)`＝`router.dismissTo(href)`。**N12 で 2 枚になると分かったら**、`lists.tsx:144`（`openTab(internalHref(h))`）と `ai-translate.tsx:499,512`（`openTab('/translation')`）をこれに替える。2 で AI 翻訳の入口が翻訳タブに出来ると、「翻訳タブ → AI 翻訳 → 翻訳を開く」が普通の道になるので、2 枚のままにしない。`proplus/` の画面では `router.dismissTo` を直に書けない（P4b）ので関数を通す

**変えない所**：古い入口（ホーム・設定の Pro+ の節）・買い物リストの名前の渡し方（`putRecordName`）・AI の同意・言語の選択の引数の返し方
**先に落ちる試験**：「入口の表」の試験（新）：1-5 の表の行き先が、どれも `src/app/proplus/` と設定の**外**の画面から 1 つ以上開ける（`/proplus/search`・`/proplus/ai-translate` が今は無いので落ちる）・N12 の 3 組（2 枚なら落ちる形で書く）
**直す今の試験**：`records-header-render`・`trip-tab-render`・`lists-screen-view` と `ai-conversation-render` ほか（`navigate`・`push` を待っている物）・`a11y-values.expected.json`・`web-check` の表
**壊して確かめる守り**：検索を `upsell` にも出す・AI 翻訳の行を門の外に・`dismissTo` を `push` に戻す

### U9b Pro+ のホームを転送にし、古い入口を消す
**変える所**
1. `src/components/navigation/forward-to-tab.tsx`（新）：前に来た時（`useFocusEffect`）に `openTab('/trip')`。`proplus/index.tsx` は中身をこれだけに。`proplus/_layout.tsx` の門（`hidden` → `/`）と `ProPlusTripGate` はそのまま
2. 設定：Pro+ の節を消し、`proplus.dataDelete.row` を「データ」の最後へ（門が開・`proPlusDelete.visible` の時だけ。今と同じ条件）
3. 使われなくなる物を消す：`src/lib/proplus/home-counts-core.ts` と試験・`proplusHome.*`・`settings.row.proPlus*` のうち、どこからも使われないキー（13 言語）。`proplus.home.*Count` は、しおりの行も使うので残す
4. `src/lib/deep-link-core.ts:59` の説明「UX-02 の後は旅行タブの下へ付け替える」を、決めた事（`/proplus/*` は root のまま。§6）に合わせて直す

**変えない所**：`/proplus` へ戻す 6 か所（1-5 の表の最後）・`use-apply-flow.ts`・`INTERNAL_HREF_FALLBACK`・Pro+ のデータの削除の処理
**先に落ちる試験**：`forward-to-tab.test.mjs`（新）＋U1 の N7・N8
**直す今の試験**（`proplus/index.tsx` を読む 12 本）：`proplus-public-build-render`・`assist-screen-core`・`attachments-screen-core`・`hx87-home-counts`・`lists-screen-view`・`no-trip-guide-core`・`notes-screen-core`・`proplus-screens-static`・`reminders-screen-view`・`share-inbox`・`trip-hub-screen-run`・`web-check-script`。ホームの行を見ている分は旅行タブの区画へ、件数が使用中の旅行の物である事（H-X87）は `trip-tab-hub-core` の試験へ引き継ぐ。ほかに `proplus-entry:58-63`・`proplus-boot-core:144`・`proplus-mutation-check.mjs`・`aw-mutation-check.mjs`・`scripts/web-check/shapes.mjs:52,65,97,131`（`expectPath: '/proplus'` → `/trip`）・`screens.mjs:12,90,103`
**壊して確かめる守り**：`dismissTo` を `replace` に（`(tabs)` が 2 枚＝N7 で落ちる）・削除の行の条件を外す・ホームの行を 1 つ移し忘れる（「入口の表」で落ちる）

### U10 プランの画面を 1 つに
**変える所**
1. `src/app/pro.tsx`：今の中身を同じファイルの中の `ProOnlyScreen` にし、入口を
```tsx
export default function ProScreen() {
  const t = useT();
  const plusOpen = useProPlusEntryVisible(); // 公開フラグで決まり、起動中は変わらない
  if (!SHOW_PRO) return <Redirect href="/settings" />;
  if (!plusOpen) return <ProOnlyScreen />;            // 今の公開の形：1 文字も変わらない
  return (<><Stack.Screen options={{ title: t('nav.plans') }} /><ProPlusPlansScreen /></>);
}
```
   `ProPlusPlansScreen` は `src/app/proplus/plans.tsx` の画面（再 export の前例：`trip-record-edit.tsx`）。`ProOnlyScreen` の `ProPlusPlanCallout` は、門が閉では何も描かないので外す
2. `proplus/plans.tsx`：①無料の人にだけ、Pro+ の購入ボタンの下に「Proの購入へ進む」（`plans.proCta`・今の `SecondaryButton`）→ `/purchase-confirm`（**今の Pro の購入の画面をそのまま使う**）②「Pro+の機能を使う」の `router.replace('/proplus')` → 旅行タブ。U9a の `openTab('/trip')` を呼ぶ
3. その時点で残っている、アプリの中の `/proplus/plans` を開く所を全部（1-4 の 8 つのうち、設定とホームは U9b で消えている。型 `trip-hub-screen-core.ts:32` も）と、`EXTERNAL_ROUTES` の `plans` → `/pro`。`/proplus/plans` の道は残す

**変えない所（1 行も）**：`purchase(pkg)`・`restore()`・`handleAction`・`handleRestore`・`planActionFor`・`classifyPlanChange`・`src/config/revenuecat.ts`・`use-purchases.ts`・`purchase-confirm.tsx`（U7a の Redirect の 1 行のほか）・`purchase-complete`・`purchase-restore`・価格の出し方。報告に `git diff` でこの範囲の差が 0 である事を書く
**決めた事と理由**：`/proplus/plans` は `/pro` へ飛ばさず同じ部品を出す（転送を 1 つ減らす。どちらから開いても同じ画面なので、利用者には 1 つに見える）。`/pro-features` は門が閉の `ProOnlyScreen` からだけ開く（門が開なら比べる表が代わり）
**先に落ちる試験**：`src/components/plans-screen-render.test.mjs`（新）：①門が閉の `/pro` が、この単位の直前の commit の版と全部同じ（無料・Pro・Pro+・確認中・価格なし × 13 言語）②門が開の `/pro` に 3 プランの表・無料は Pro と Pro+ の 2 つの道・Pro は Pro+ の道だけ・Pro+ は管理 ③「機能を使う」で `(tabs)` が 1 枚
**直す今の試験**：`proplus-plan-label-render`（`pro.tsx`・`plans`:419）・`proplus-public-build-render:120,143,430`・`proplus-entry:42-52,63,113-114`・`deep-link-core.test:50,63,91,134,186,192,473`・`trip-hub-screen-core.test:283`・`trip-hub-screen-run:220`・`history-date-gx18:578`（日付の関数を使うファイルの一覧）・`ai-region:180`・`a11y-values.expected.json`・`aw-mutation-check.mjs:230`・`a11y-common-parts`（`pro-features`）・`proplus-error-announce-render`・`proplus-shape-screens-render`
**壊して確かめる守り**：門の判定を逆に・無料の人の Pro の道を消す・契約中の人に Pro の道を出す・外の道 `plans` の `proPlus: true` を外す

### U11 仕上げ
- `TEST_CHECKLIST.md`：下タブ・設定・カレンダーの場所を書いた所を、§8 の表に合わせる（「設定タブ」「カレンダータブ」「分析タブ」で探す）
- 使われていない `src/components/app-tabs.web.tsx` と `tabs.web.camera`・`tabs.settings`・`tabs.analytics`、`gx07g-screens.test.mjs:48-56` を消す（どこからも import されていない事を、消す前にもう一度見る）
- `src/utils/tab-scroll-reset.ts` の説明の文（キーの一覧）・`AI_CONTEXT.md:77` の「固定の下タブ構成」（数は書いていないので、5 つである事を足す）
- `npm test` の全件・`npx tsc --noEmit`・`npm run lint`（19 problems から増やさない）・mutation-check の `--check` を通す
- Web の確かめ（`scripts/web-check/`）：375 と 320 の幅 × 13 言語で、5 つのタブ・記録の 3 面・旅行・設定・プラン

---

## 4. 守る事

| 守る事 | 今の仕組み | この変更でどうなるか・確かめ方 |
|---|---|---|
| 未保存の確認（記録の編集） | 下タブ：`tabPress` の確認。戻る：`beforeRemove`。横に払う戻り：未保存の間は切る（`item-edit.tsx:295-347`） | 外側の `tabPress` の未保存の枝は変えない。面の区切りは一覧にだけ在り、編集の画面には無いので、面の切り替えで捨てられる道は無い（U5 の試験③・実機 3） |
| 未保存の確認（メモ・予定・リスト・旅程・相談） | root の画面。`use-discard-guard.ts`（`usePreventRemove`）など | root のまま動かさない。転送 `/proplus` は、確認を通った後の戻り先にだけ使う（N7） |
| カメラの開始と停止 | `(tabs)/index.tsx:288-293` の前に来た・離れた。翻訳は `translation.tsx:192,200,247` | 触らない。**`(tabs)` を 2 枚にしない事**が条件（2-3 の表・N6〜N12・実機 1） |
| 旅行の切り替え | `use-trips.*`・シート 2 枚 | 処理は 1 行も変えず、置き場所だけ動く（U3 の比べる試験） |
| 「使用中の旅行が無い時、先頭の旅行を選ぶ」 | `use-trips.native.ts:48-57`（`useTrips()` を呼ぶ画面を開いた時） | 旅行タブも `useTrips()` を呼ぶので、今の設定と同じ動き。Pro+ の区画は旅行を選ばない |
| 絞り込みの引き継ぎ | 履歴の state（:79-81） | 面を替えても、別のタブへ行っても残る（今と同じ）。起動し直すと消える（今と同じ） |
| 読み直し | 前に来た時（履歴 :134-138・カレンダー :116・分析 :96-102） | 入れ子でも「前に来た」は親を含めて決まる。面を替えた時も読み直す（U5 の試験に足す） |
| スクロールの位置 | 詳細から戻った時は残り、タブを押した時は先頭 | 同じ。面を押した時も先頭（今、別のタブを押すのと同じ） |
| もう一度押し | 詳細→一覧・一覧→先頭 | 自分で書いた処理に替わる（U5 の 3） |
| 読み上げ | タブ「履歴、7 個中 4 個目」 | 「記録、5 個中 4 個目」。区切りは「選択中、履歴、3 個中 1 個目」。替えた後の読み上げの位置は動かさず、実機 6 で決める |
| 文字の拡大 | タブの字は拡大しない（iOS の決まり。`BottomTabItem.js`）・画面の字は拡大する | 区切りは 1 行のまま縮む（0.8 まで）。旅行・設定は行が伸びるだけ。最大の文字で、横にはみ出さない事を Web の 320 と実機 7 で見る |
| 13 言語のタブの名前 | 今は 320 の幅で 1 つ 45.7pt | 64pt に広がる。下の表 |
| Web 版 | `index.web.tsx`・`trip-record-add.web.tsx` | 新しい画面（`trip`・`settings`・`(records)/_layout`）に `.web` は要らない。ブラウザーの戻る・`/calendar` を直に開く・再読み込みを Web の確かめに足す |
| 縦だけ | `app.json` の `portrait` | 変えない |
| 日本語の直書き | `ja-literals.test.mjs` | 増やさない。`settings.tsx` の 2 件（開発用の節）はパスだけ移る |

### 13 言語のタブの名前（10pt の字。Arial／Tahoma の字幅で計算した見積もり。iPhone の字は 4〜5% 広い見込み）
字に使える幅：375 の幅で約 65pt・320 の幅で約 54pt（iOS 16.4 以上なので、320 は SE 2・3 などの「拡大表示」の時だけ）。

| 言語 | カメラ | 翻訳 | 換算 | 記録（新） | 旅行（新） | 一番広い語 |
|---|---|---|---|---|---|---|
| ja | カメラ | 翻訳 | 換算 | 記録 | 旅行 | 30 |
| en | Camera | Translate | Convert | Records | Trips | 41.7 |
| de | Kamera | Übersetzen | Umrechnen | Einträge | Reisen | **51.7** |
| fr | Caméra | Traduction | Conversion | Registre | Voyages | 50.6 |
| es | Cámara | Traducir | Convertir | Registros | Viajes | 42.2 |
| it | Fotocamera | Traduci | Converti | Registro | Viaggi | **53.4** |
| pt | Câmera | Traduzir | Converter | Registros | Viagens | 43.9 |
| id | Kamera | Terjemahan | Konversi | Catatan | Perjalanan | **53.4** |
| vi | Camera | Dịch | Quy đổi | Bản ghi | Chuyến đi | 45 |
| th | กล้อง | แปล | แปลงค่า | รายการ | ทริป | 34.3 |
| ko | 카메라 | 번역 | 환산 | 기록 | 여행 | 30 |
| zh-Hans・zh-Hant | 相机・相機 | 翻译・翻譯 | 换算・換算 | 记录・記錄 | 旅行 | 20 |

- 375 では全部入る。**新しい 2 つの語は、320 でも全部入る**
- 320 で境目なのは、今から在る語（独 Umrechnen・伊 Fotocamera・尼 Terjemahan）。今は 1 つ約 36pt しか無くて切れているので、**良くなる方向**。実機 8 で見て、切れる物が在れば辞書の語を短くする（この計画では変えない）
- 仏の「記録」は用語集（`fr.mjs`）が `enregistr` を求めるが、Enregistrements は約 73pt で入らない。「Registre」にして用語集に例外を 1 行足す。母語話者の確認の表へ回す
- 韓国語と繁体字は、タブの「記録」と面の「履歴」が同じ語（기록・記錄）になる。意味は通るので止めない。同じく母語話者の確認の表へ

---

## 5. プランごとの見え方

### 5-1. 門が閉（**今の公開の形**：`SHOW_PRO=true`・`SHOW_PRO_PLUS=false`）
| | 無料 | Pro | Pro+ の契約者・確認中・確かめられない |
|---|---|---|---|
| 下タブ | 5 つ | 同じ | 同じ |
| 記録 | 3 つの面・歯車。虫眼鏡なし・地図と予定のカードなし（今と同じ） | ＋カテゴリー札（今と同じ） | 今と同じ決まり |
| 旅行 | カード・旅行管理・レート設定・旅行の記録・新しい旅行 | 同じ | 同じ |
| 為替の自動取得の行 | 出ない（取得元が未設定の Build） | 出ない | 出ない |
| Pro+ の紹介・区画 | **出ない・部品も置かない・保存も読まない** | 同じ | 同じ |
| 翻訳タブの AI 翻訳 | 出ない | 出ない | 出ない |
| 設定 | プラン（無料）・通貨・データ・サポート・アプリ情報 | プラン（Pro） | 今のカードの文（確認中・再試行） |
| `/pro` | 今と 1 文字も同じ | 同じ | 同じ |

**今の公開の形で、利用者に変わる事（これだけ）**
1. 下タブが 7 → 5。カレンダーと分析は「記録」の中（1 回多く押す。続けて使う間は最後の面のまま）
2. 設定は、記録・旅行の画面の右上の歯車
3. 現在の旅行・旅行管理・レート設定は「旅行」タブ。設定には通貨・データ・プランなどだけが残り、現在のプランが一番上になる
4. 「旅行の記録」「新しい旅行」が旅行タブから 1 回で開ける（今までは旅行管理を通る）
5. 旅行が無い時の案内のボタンが、設定でなく旅行タブへ行く

### 5-2. 門が開（開発・検証・公開の後）
| | 無料・Pro（データなし） | Pro+ | 見るだけ（契約切れ・データあり） | 確認中 | 確かめられない |
|---|---|---|---|---|---|
| 旅行タブの Pro+ の所 | 紹介の 1 行（×で、その旅行では出ない） | 次の予定・今日・持ち物・7 つの行・AI に相談 | 「見るだけ」の帯 1 つ＋同じ行。AI に相談は無し | 「確認中」。紹介は出さない | 「確認できませんでした」＋再試行。紹介は出さない |
| 虫眼鏡 | 無し | 在り | 在り | 権利の値のとおり（データが在れば見るだけの扱い） | 同じ |
| 翻訳タブの AI 翻訳 | 行に `Pro+` の印→説明の画面 | 使える | `Pro+` の印 | 印 | 印 |
| 記録の地図・予定のカード | 案内（今と同じ） | 使える | 今と同じ | 今と同じ | 今と同じ |
| 設定のデータ | — | ＋Pro+ のデータを削除 | 同じ | 今と同じ条件 | 今と同じ条件 |
| `/pro` | 3 プランの比較・無料は Pro と Pro+ の道・Pro は Pro+ の道 | 契約の管理 | 比較と購入 | 確認中・買えない | 再試行・買えない |

### 5-3. 13 言語の公開
- 閉（`SHOW_MULTILINGUAL_UI=false`。今の公開の形）：いつも日本語。新しい文も日本語だけが見える。タブは一番広くて 30pt
- 開：端末の言語。タブの幅は §4 の表。表示言語の区画（GX-02・2026-12-27 に更新）：多言語を出す iPhone（`SHOW_MULTILINGUAL_UI`）は、今の言語の名前と「iOS の設定を開く」行を出す。開発と Web はアプリ内の切り替え。偽の間の本番と Android は出さない
- 13 言語が閉でも、辞書は 13 個とも同じキーが要る（型と試験が落ちる）

---

## 6. 危ない所と、聞く事

### 危ない所（大きい順）
1. **`(tabs)` が 2 枚になる**（カメラが 2 つ動く・戻ると古いタブが出る）。転送と root の画面からの移り方で起きる。守り：2-3 の表だけを使う・N6〜N12・道の静的な試験。**今の版にも、root の画面から下タブへ `navigate`・`push` する所が 4 つ在る**（N12）。U1 で 2 枚になると分かったら、買い物リストと AI 翻訳の 3 か所は U9a で直す。翻訳の言語の選択は、選んだ言語を引数で返す仕組みなので、U9a では触らず、結果を親へ報告して別の項目にする
2. **もう一度押しと未保存の確認が、入れ子で黙って効かなくなる**。自動では動かず、自分で書く処理に替わる。守り：U5 の 3 本の試験と、壊して落ちる 5 つ・独立した検品
3. **プランの統合で、購入・復元に触る**。守り：処理のファイルの差 0・門が閉の `/pro` は旧い版と全部同じ・無料の人の Pro の道は今の購入の画面へ・独立した検品・Sandbox の実機
4. **設定を 2 つに分けて、守りの試験が中身を失う**（`settings-tab-equivalence-w10c` ほか 13 本）。パスだけ直すと、見る相手が無い画面を見て通る事がある（「〜が無い」を見る試験は特に）。守り：U6 で、設定と旅行タブが両方在る間に直接比べる・U7a の「見る先」の表・対応の表を報告に付ける・mutation-check の `--check`
5. **パスと語の直し漏れと、並行の作業とのぶつかり**（付録 A の 49 ファイル・13 の辞書・`feat/answers-texts`）。守り：U2 に閉じ込める・`'(tabs)'` でも探す・先に `feat/answers-texts` を入れる

### Human に聞かないと決められない事
**無い。**止まらずに作れる。

次は案を決めた（理由は各単位）。見た目の最終 OK を実機で出す時に、変えたければ言ってもらう：
| 決めた事 | 理由 |
|---|---|
| 「設定は右上の歯車へ移りました」の 1 回の知らせは**足さない** | 設計の案（§8-2 Q2）には在るが、決定の文に無い。勝手に仕様を足さない |
| 紹介の×は旅行ごとに覚える | 設計 §6-3 の文のとおり |
| 区切りは固定せず、スクロールの中の一番上 | 今の題と同じ。大きい文字で場所を取らない |
| 最後の面は起動し直すと履歴に戻る | 保存の置き場を増やさない |
| 虫眼鏡は見るだけの人にも出す | 今使えている物を取り上げない |
| 記録の地図・予定のカードは残す | カレンダーで選んだ日を渡して予定を足せるのは、ここだけ |
| 設定の「現在のプラン」は一番上 | 見本と設計 §6-7 の順 |
| 選んだタブの色は今のまま | 決定に無い |
| `/proplus/*` の画面は下タブの外（root）のまま | 設計 §6-1 の地図と `deep-link-core.ts:59` の説明は「旅行タブの下へ」だが、動かすと、未保存の確認・戻り先・外からの道・静的な決まり P4b を 20 画面ぶん作り直す事になる。決定の文は入口の場所だけ。旅行タブから 1 回で開ける |
| 紹介を閉じた印は、旅行 1 件の完全削除では消さない（全データの削除では消す） | 残るのは旅行の番号だけで、番号は使い回されない（`schema.ts:35` の AUTOINCREMENT）。完全削除の処理は保護領域に近く、手を入れない方が安全。現地の言語の選択（H-X32）と同じに消すなら、後から `remove(tripId)` を足せる |
| 引数の無い `/proplus/trip-hub` は残す | 消すと切り替えの部品と試験が大きく動く。UX-02 の後の片付けの候補（`trip-hub-switch.tsx` を U3 の部品とまとめる事と一緒に） |

---

## 7. 文

### 新しいキー（13 言語）
| キー | 日本語 | 使う所 |
|---|---|---|
| `tabs.records` | 記録 | 下タブ・記録の題（各言語の語は §4 の表） |
| `tabs.trip` | 旅行 | 下タブ・旅行の題（13 言語とも今の `tripList.title` と同じ語） |
| `nav.plans` | プラン | 門が開の時の `/pro` の題 |
| `plans.proCta` | Proの購入へ進む | 門が開・無料の人の Pro の道 |

### 入れ替えるキー
| 古い | 新しい | 日本語 |
|---|---|---|
| `settings.tripRate.caption`（レートと通貨の 2 文。節が分かれて、レートの文が要らなくなる） | `settings.currency.caption` | 通貨選択は新規旅行作成時などの初期通貨で、今の旅行の通貨は変わりません（変えるには「旅行を編集」から）。 |

各言語とも、今の訳の 2 文目をそのまま使える（タイ語は 1 文につながっているので、後ろの半分）。

### 値を直すキー（場所が変わって、嘘になる文。U7a の commit に入れる）
| キー | 今 | 新しい日本語 |
|---|---|---|
| `converter.empty.body` | 設定タブで旅行を作成すると、… | 旅行タブで旅行を作成すると、\nここで手入力の記録ができます |
| `converter.empty.action` | 設定を開く | 旅行タブを開く |
| `home.noTrip.body` | 設定で旅行を作成するか、… | 旅行タブで旅行を作成するか、既存の旅行を選択すると、レートや予算に合わせて記録できます。 |
| `home.noTrip.action` | 設定で旅行を作成・選択 | 旅行タブで作成・選択 |
| `home.web.noTrip.link` | 設定で旅行を作成する → | 旅行タブで旅行を作成する → |
| `history.noTrip.action` | 設定で旅行を作成・選択 | 旅行タブで作成・選択 |
| `tripCreated.rateHint` | レートはあとから設定画面で変更できます。 | レートはあとから旅行タブで変更できます。 |

`home.noTrip.chip`「旅行を設定」・`hardDelete.*` の「設定の『Pro+のデータを削除』」・`purchaseComplete.toSettings`・`dataManagement.back`・ヘルプの文は、正しいままなので変えない。

### そのまま使えるキー
記録の面：`history.title`・`calendar.backTitle`・`analytics.title`／歯車と設定の題：`settings.title`／虫眼鏡：`proplus.search.title`／紹介：`proplus.hub.upsell`・閉じる `common.close`／旅行タブ：`settings.currentTrip.label`・`settings.hero.*`・`settings.section.tripRate`・`settings.row.tripList`・`settings.row.tripCount`・`settings.row.rateSetup`・`fx.settings.title`・`nav.tripRecords`・`nav.tripCreate`／しおりの行：`proplus.*` の今のキー／設定の通貨の節の見出し：`trip.form.currency.label`（通貨）

---

## 8. 実機で見る事（iPhone・DEV の Build）

| # | 見る事 | 待つ結果 |
|---|---|---|
| 1 | カメラ → 記録 → 旅行 → 歯車 → 戻る → カメラ。続けて、買い物リストの「記録として保存」・AI 翻訳の「翻訳を開く」の後にカメラ。別に、翻訳の言語の選択の後（今から在る動き。U1 の N12 の結果と合わせて見る） | 映像は 1 つ。戻るで古いタブが出ない。緑の点（カメラ使用中）が、カメラを離れると消える |
| 2 | 記録の一覧を下へ → 「記録」を押す。詳細・編集（変更なし）で「記録」を押す | 先頭へ・一覧へ |
| 3 | 記録の編集で値を変える → 「旅行」「記録」・左上の戻る・横に払う | どれも確認が出る。「続ける」で値が残る。「破棄」で元の値 |
| 4 | カレンダーの面で詳細を開く → カメラ → 記録 | 詳細のまま。戻るとカレンダー（「カレンダー」の戻る） |
| 5 | 履歴で「候補」に絞る → 分析 → 履歴 → カメラ → 記録 | 絞り込みが残る |
| 6 | 読み上げ：記録タブ・3 つの区切り・歯車・虫眼鏡・紹介の× | 名前・選択中・順が読まれる。面を替えた後に、読み上げの位置が画面の外へ飛ばない |
| 7 | 文字を最大：記録・旅行・設定・プラン | 区切りの語が読める。ボタンが押せる |
| 8 | SE（拡大表示）で 13 言語のタブ | 切れない（特に独・伊・尼） |
| 9 | 旅行タブ：切り替え・無料版で記録中でない旅行を選ぶ・「終了して切り替える」・旅行が 1 つも無い | 今の設定と同じ動き。上限のシートがちゃんと出る |
| 10 | 旅行の一覧から完全削除・使用中の旅行を終了 | 旅行の一覧へ戻る。旅行タブに消した旅行が残らない |
| 11 | ウィジェット（カメラ・翻訳・履歴・カレンダー）・通知・共有メニューから。アプリが閉じている時と、別の画面を開いている時 | 行き先の画面。`(tabs)` は 1 枚。戻る先が在る |
| 12 | 門が閉の Build：Pro+ の語・虫眼鏡・AI 翻訳の行・紹介 | どこにも無い |
| 13 | 門が開：無料で紹介 → × → 別のタブ → 起動し直す → 旅行を替える | 同じ旅行では出ない。別の旅行では出る |
| 14 | 門が開・機内モードで起動（Pro+ の契約者） | 紹介は出ない。確認できない旨と再試行。戻すと区画が出る |
| 15 | プラン（Sandbox）：無料 → Pro、無料 → Pro+、Pro → Pro+、復元、「Pro+の機能を使う」 | 今と同じ購入の流れ。最後に旅行タブ。戻るでプランの画面に戻らない |
| 16 | カメラ・旅行・記録を速く行き来・歯車を 2 回続けて押す | 落ちない。設定は 1 枚 |
| 17 | 見た目（えんさんの最終 OK）：記録の題と区切り、履歴の「候補」の区切りとの重なり、旅行タブの並び、設定の並び | — |

---

## 付録 A：パスや名前を書いている試験・道具（全部）

`src/`・`scripts/`・`tools/` を `(tabs)/<名前>` と `'(tabs)', '<名前>'` の両方の書き方で探した結果。**太字**は分けて書いた読み方（普通の検索で漏れる）。

**履歴**（U2）：`scripts/`＝`gx18-g6-mutation-check`・`gx18-r-mutation-check`・`hx67-mutation-check`・`i18n/permission-uses-core`・`web-check/screens`。`src/components/`＝`deleted-trip-records-render`・`history-limit-render`・`photo-delete-shared-render`・`photo-in-use-render`・`proplus-shape-screens-render`。`src/constants/`＝`currencies-w03`・`currencies-w03-fix`。`src/db/queries/history-budget-home`。`src/hooks/use-fx-lapse-px05`。`src/i18n/`＝`device-number-format`・`permission-strings`。`src/lib/`＝`proplus/attachments-screen-core`（文字の例。直さなくてよい）・`proplus/proplus-entry`・`web-check-script`。`src/utils/`＝**`decimal-input-gx18:485`**・`edit-amount-home`・**`history-date-gx18:404,405`**・`history-date-hx18`・**`locale-date-g6:336,348,349`**・`rate-source-w07`・`screen-wiring-w07`・`text-fit:13,14`（`5635615e` で増えた）。試験でない物：`calendar/item-*`・`proplus/item-*`・`trip-record-edit`・`storage-registry-core`、コメントだけ：`src/app/_layout.tsx`・`item-route-core.ts`

**カレンダー**（U2）：`scripts/`＝`gx18-g3b-mutation-check`・`gx18-g5-mutation-check`・`web-check/screens`。`src/components/`＝`a11y-static`・`a11y-values.expected.json`・`photo-delete-shared-render`・`proplus-shape-screens-render`。`src/constants/`＝`currencies`・`currencies-w03`。`src/lib/proplus/proplus-entry`。`src/utils/`＝**`format-g3b:226`**・`history-date-hx18`・`item-route-core`（`TABS` からの相対で読む :65-105）・**`locale-date-core:354`**

**分析**（U2）：`scripts/`＝`gx18-g6-mutation-check`・`gx18-r-mutation-check`。`src/db/queries/trip-category-totals`・`src/lib/web-check-script`・**`history-date-gx18:417,422`**・`history-date-hx18`・**`locale-date-g6:336,350`**・`tools/store-assets/apps/tabirate/profile.json:274`

**設定**（U3・U6・U7a）：`scripts/fx-w10c-mutation-check:60`・`tools/test-helpers/settings-tab-env-w10c.mjs`・`src/components/proplus-public-build-render:179`・`src/components/current-trip-card-render`（U7a で見る先を `trip.tsx` へ）・`src/db/queries/history-budget-home:288`・`src/db/queries/trips-core:191`・`src/hooks/settings-tab-equivalence-w10c`・`src/hooks/use-fx-lapse-px05:331`・`src/i18n/gx02-prep:57`・`src/i18n/ja-literals-baseline.json:3`・`src/lib/ai/hx87-ai-consents:213`・`src/lib/fx/fx-static-w10c:92,135,150`・`src/lib/proplus/proplus-boot-core:144`・`src/lib/proplus/proplus-entry:58`・`src/lib/trip-create-screen:53`・`src/utils/screen-wiring-w07:87`・`src/utils/trip-period-core:106`

**タブの名前と数**（U2・U5・U6・U7a）：`src/i18n/gx07g-screens:21-37,48-56,382-391`・`src/utils/item-route-core.test:77`・`src/lib/proplus/proplus-entry` の `Tabs.Screen` の数・`tools/store-assets/apps/tabirate/fixture.test.mjs:94`（`npm test` に入らない）

**root の画面の一覧**（U7a）：`src/lib/hard-delete/gate-core.test:679`・`gx07g-screens:58-88`

**直さなくてよい物**（`(tabs)` という名前だけを使う）：`trip-delete-edit-render`・`trip-delete-navigation`・`trip-delete-records-render`・`trip-delete-render`・`import-screen:480-484`・`device-number-format:294` と `format-g3b:231`・`history-date-gx18:415`（カメラの画面）
