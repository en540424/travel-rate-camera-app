# PP-10・PP-01・PP-09 データと処理の設計書（2026-12-23・第1版・独立検品の前）

- 対象：PP-10（検索・通常判定・小規模 AI 判断・生成 AI の振り分け）／PP-01（旅行管理・旅のしおり＝旅行ハブ）／PP-09（AI 旅行アシスタント。取り込み A・地図のリンク B・共有メニュー C を除いた残り）
- 範囲：**データと処理だけ**。画面は「渡す値の形」まで。ナビと大きな画面構成（H-X05）は決めない。コードは書いていない
- 正本：Vault の PP 正本 §4（採用範囲・検証条件）・索引 §1・§3・§4（決定と状態）・原典 2026-12-19（PP-09 の範囲）
- 行番号の版：

| 略 | 場所 | 版 |
|---|---|---|
| （印なし） | `C:\Users\envie\trc-pp10` | `43c5b18` |
| 〔9A〕 | `trc-pp09a` | `59a576a`。ただし `itinerary-draft-core.ts`・`itinerary-line-core.ts`・`itinerary-zone-core.ts` は未 commit の変更があり、行番号を書かない |
| 〔HD〕 | `trc-hd` | `805782f` |
| 〔C4〕 | `trc-px04app` | `f69620d` |
| 〔中継〕 | `tabirate-ai-gateway-claude` | `882ecb5` |

`P/` は `src/lib/proplus/` の略。

## 0. 結論

1. **端末だけで終わる部分が大半**。ハブの値・予定の重なり・残り予算・未購入・持ち物は、今あるデータと関数で出せる。AI は呼ばない。**DB の変更は要らない**（例外の候補は「国・地域」だけ。§4-5 に DB を変えない案を並べた）
2. **食い違いを 1 つ見つけた**：PP-08 は「独立検品済み」だが、正本の 4 つの例のうち「フライト何時」は 0 件、「ホテル予約」は予定とメモを落とす。結果の行に開始時刻とチェックの状態も無い（§2-2。実際に動かして確かめた）。PP-10 の第 1 層・第 2 層として直す
3. **AI は自動では絶対に送らない**。振り分けの最後の答えは「AI を使う提案」までで、送るのは利用者がボタンを押した時だけ。だから判定を間違えても費用は出ない
4. 第 3 層は関数の口だけ。`null` を渡すと飛ばす。無い時と、失敗・時間切れ・知らない値の時は同じ結果になる
5. AI の答えは「提案の一覧」に変えるだけで、保存の部品を知らない。利用者が選んで確認した分を、1 回の保存で入れる。取り消しも持つ
6. 相談の回数の数え方・上限は決めない。中継は**値が未設定なら閉じる**
7. 今すぐ作れる単位は 9 個（§6-1）。画面・本物の API・Human の判断を待たない

## 1. 要求の割り当て

「担当」は §6 の単位、「決」は §8 の Human の判断。

### 1-1. PP-10

| # | 要求（正本の要点） | 担当 | 決 |
|---|---|---|---|
| R10-1 | 第 1 層＝アプリ内の検索。結果が出ればそこで完結 | U2・U3・U4 | − |
| R10-2 | 第 2 層＝規則。コードで決められる時は AI を使わない | U1・U4 | − |
| R10-3 | 第 3 層＝小規模 AI 判断（意図の分類・振り分け）。採用は未決 | U4（口だけ） | 決-8 |
| R10-4 | 第 4 層＝生成 AI。必要な時だけ | U4・U5・U6・U9 | 決-1 |
| R10-5 | すべての検索を AI へ送らない | U4（型で送れない） | − |
| R10-6 | DEV の Decision Gateway へつながない | U4（通信の部品を import しない試験） | 決-8 |
| R10-7 | 検証：どの依頼が何層で終わったかを記録して数えられる | U4（集計）・W3（保存） | − |
| R10-8 | 検証：第 1・2 層で終わる依頼が AI を呼ばない | U4・W2 | − |

### 1-2. PP-01

| # | 要求 | 担当 | 決 |
|---|---|---|---|
| R01-1 | 旅行名・旅行期間 | U1・U8 | − |
| R01-2 | 国／地域 | 値の口は U1。入力と保存は W6 | 決-5 |
| R01-3 | 日付別スケジュール | U1 | − |
| R01-4 | リマインダー | U1 | − |
| R01-5 | 旅行専用メモ | U1 | − |
| R01-6 | 持ち物リスト | U1 | − |
| R01-7 | 予約資料・写真／PDF・関連 URL | U1 | − |
| R01-8 | 保存スポット・旅行マップ | U1 | − |
| R01-9 | 買い物記録 | U1・U8 | − |
| R01-10 | 「しおり」のように必要な情報へすぐ届く構成 | U1（行き先つきの値）・S1（画面） | 決-9 |
| R01-11 | 検証：1 つの旅行の画面から全要素へ移動できる | U1（行き先の表の試験）・S1 | 決-9 |
| R01-12 | 検証：旅行を切り替えると内容が切り替わる | U1・U8 | − |
| R01-13 | 検証：既存の旅行の切り替え・Free／Pro の境界を壊さない | U8（読むだけ）・S1 | − |
| R01-14 | 索引・UX-01：残り予算・レートの時点・買い物リストの未購入の数・次の予定 | U1・U8 | − |

### 1-3. PP-09（残りの分）

| # | 要求 | 担当 | 決 |
|---|---|---|---|
| R09-1 | 持ち物の不足候補 | U5・U6・U7 | 決-1 |
| R09-2 | 渡航先に応じた持ち物の提案 | U5・U6・U7 | 決-5 |
| R09-3 | 明日の予定の要約 | U1・U4（端末） | − |
| R09-4 | 予定の重なりや余裕の確認 | U1・U4（端末） | − |
| R09-5 | スケジュールの改善案 | U5・U6・U7 | 決-1 |
| R09-6 | 旅行メモの整理 | U5・U6・U7 | 決-3 |
| R09-7 | メモから予定の作成案 | W4（取り込み A を再利用） | − |
| R09-8 | 保存スポットと予定の関連付け | U4（名前の一致）・U6（提案に変える・AI の分）・U7 | − |
| R09-9 | 買い物記録の整理 | U8（分類別の合計の読み取り）・U4（答え）・U6・W5（分類の候補） | 決-4 |
| R09-10 | 旅行情報の簡易相談 | U4・U5・U6・W4 | 決-1 |
| R09-11 | UI：各画面の「AI で提案」・共通の簡易相談画面 | S2・S4 | 決-9 |
| R09-12 | 提案からアプリの機能へ移れる | U6（参照の行き先）・S2 | − |
| R09-13 | 登録済みの情報の変更は利用者の確認の後 | U6・U7・S3 | − |
| R09-14 | 禁止：AI が独断で保存・変更・削除 | U6（保存の部品を import しない試験）・U7 | − |
| R09-15 | 対象外（プログラミング・小説など）を断る | U6・U9 | 決-6 |
| R09-16 | 外で作った旅程を予算・為替・買い物・地図とつなぐ補助。旅程を一から作らない | U5・U6（使い道の表）・U9（指示文） | − |
| R09-17 | 外部の観光情報の検索（扱いは未決） | 作らない | 決-7 |
| R09-18 | 検証：提案が確認画面を経ずに保存されない | U6・U7・S3 | − |
| R09-19 | 検証：PP-11 の上限で止まる | U9・W1・W4 | 決-2 |

### 1-4. PP-11 のうち相談の分・PP-20

| # | 要求 | 担当 | 決 |
|---|---|---|---|
| R11-1 | 入力文字・送る量・出力の上限をサーバー側で管理 | U5（端末）・U9（中継） | 決-2 |
| R11-2 | 会話の履歴を無制限に送らない | U5（履歴を送る欄が無い） | 決-1 |
| R11-3 | 利用者単位・全体の上限に数える。上限でも通常の機能は使える | U9・W4 | 決-2 |
| R11-4 | 本人認証・契約の権利と連動 | U9（今の入口の順のまま） | − |
| R11-5 | 渡す情報を最小にする・説明と同意 | U5・W1 | 決-3 |
| R20-1 | 契約が切れても消さない・無料版の境界を変えない・表示する文は翻訳キーで書く | 全単位 | − |

## 2. 今ある部品

### 2-1. 足りる物

| 物 | 場所 |
|---|---|
| Pro+ のデータの検索（部分一致・旅行で絞る引数あり） | `P/proplus-search-core.ts:69`（正規化 `:28`・検索語 `:36`） |
| 記録のメモの検索（SELECT だけ） | `src/db/queries/history-search.ts:112` |
| 検索の画面の状態・結果の行・行き先 | `P/search-screen-core.ts:47`・`:232`・`:186`・`:312` |
| 予定：日別・重なり・同じ予定・時刻の文・検査 | `P/trip-events-core.ts:221`・`:205`・`:181`・`:238`・`:137` |
| 旅行の「今日」と時刻帯 | `P/schedule-nav-core.ts:150`（`tripTimeZone`）・`:165`（`todayInTimeZone`） |
| 持ち物・買い物の一覧と進み具合 | `P/proplus-lists-core.ts:190`・`P/lists-screen-core.ts:400` |
| 次に鳴るリマインダー（終了した旅行を除く） | `P/reminders-screen-core.ts:393` |
| 開いている旅行（引数・終了の印・見つからない） | `P/opened-trip-core.ts:118`・`:232` |
| 旅行ごとの全 Pro+ 画面への行き先（6 つとも `tripId` を受ける） | `src/lib/trip-records-entry-core.ts:42`・`:59` |
| 記録の件数・合計（全件・終了した旅行も可） | `src/db/queries/history.ts:217`（`getBudgetTotalsForTrip`） |
| 残り予算（予算 − 購入済み。0 で止まる） | `src/utils/budget-core.ts:173` |
| 使うレートと時点・古さ | `src/lib/fx/trip-rate-core.ts:112`（型 `:27`） |
| 権限（見る・編集） | `P/proplus-permissions-core.ts:48`・`P/proplus-access-core.ts:39` |
| 下書き → 検査 → 1 回の保存の型 | `P/import-core.ts:202`・`:263`。保存は `flow.run(…, { requireTripId })`（`src/app/proplus/import.tsx:134`） |
| 旅程の読み取りの通信・別の同意・冪等キーの判断 | 〔9A〕`P/itinerary-read-core.ts:22`・`:68`・`:169`・`:182`、`src/lib/ai/ai-itinerary-consent.ts:10` |
| 中継：本人・地域・同意・台帳・全体予算・精算の順 | 〔中継〕`src/api/gateway.mjs:398-458`、`src/relay/session.mjs:143-159` |
| 中継：何回分かの列 | 〔中継〕`src/ledger/schema.mjs:158`・`src/ledger/core.mjs:228` |

### 2-2. 足りない物

| # | 事実 | 直す単位 |
|---|---|---|
| G1 | **「フライト何時」が 0 件**（予定「フライト JL031」があっても）。検索は語の全体の部分一致だけ | U2・U3 |
| G2 | **「ホテル予約」は「ホテル予約.pdf」だけに当たり**、予定「ホテルの予約」・メモ「ホテル 予約番号」を落とす | U2・U3 |
| G3 | 結果の行（`SearchRow`・`P/search-screen-core.ts:232-242`）に**開始時刻・チェックの状態が無い**。正本の例は「出発時刻」「チェック状態」まで求める | U3 |
| G4 | 旅行ごとの要約を作る関数が無い。Pro+ のホームの件数は**全部の旅行の合計**（`src/app/proplus/index.tsx:55-61`） | U1 |
| G5 | `OpenedTripRow` に予算・通貨・レートが無い（`P/opened-trip-core.ts:118`）。使用中でない旅行のハブに要る | U8 |
| G6 | `trips` に国・地域の列が無い（`src/db/queries/trips.ts:24-49`） | 決-5 |
| G7 | 権限の表に相談の行が無い（`P/proplus-permissions-core.ts:24-26`） | W1 |
| G8 | 取り込みの保存は件数だけを返す（`ImportCounts`・`P/import-core.ts:241`）ので、取り消しに使えない | U7 |
| G9 | 日別のまとめは開始日だけを見る（`P/trip-events-core.ts:225`）。3 泊のホテル（終日・終わりあり）は 2 日目の「今日」に出ない | U1（別の欄で返す） |

G1〜G3 の確かめ方：`searchProPlus` を Node で動かし、予定 2・場所 1・メモ 1・持ち物 1・添付 1 の見本で件数を見た（2026-12-23）。「充電器」「カフェ」は当たる。

## 3. PP-10：振り分け

### 3-1. 入口と通る層

| 入口 | 第 1 層 | 第 2 層 | 第 3 層 | 第 4 層 |
|---|---|---|---|---|
| 検索の欄（PP-08） | ○ | ○（時刻・チェックの答え） | × | **×（型の上でも返せない）** |
| 相談の欄（PP-09 の自由な文） | ○ | ○ | 口だけ | 提案まで |
| 用途のボタン（「AI で提案」） | − | ○（端末で終わる用途） | − | 提案まで（用途が決まっているので判定が要らない） |
| 貼り付けた旅程・地図のリンク | − | ○（形で見分ける） | × | 取り込みの画面へ渡す（PP-09-A・B のまま） |

### 3-2. 判定の順

```
0 整える      正規化・空・長さ
1 渡し先      地図のリンク／旅程らしい長い文 → 取り込みの画面へ
2 端末の検索  語のままの一致 ＋ 語に分けた全部一致
3 規則        質問の語（いつ・残り・未購入 …）→ ハブの値と検索の結果から答え
4 第 3 層の口 用途が決まらない時だけ。null なら飛ばす
5 AI の提案   使い道と、使えない理由。ここで止まる（送らない）
```

2 と 3 はどちらも端末の中で費用が 0 なので、**両方を流してから 1 つの答えにする**。「検索で 1 件でも当たれば止まる」にすると、「残り予算は？」がメモ「予算の相談」に当たって終わり、「ホテル予約」も添付 1 件で終わる（G2）。

| 段 | 決まった | 決まらない（次へ） | 断る |
|---|---|---|---|
| 0 | 空 → 案内だけ | 文がある | 上限を超えた（切り捨てて続けない） |
| 1 | `findMapLinks`（`P/map-link-core.ts:162`）が 1 つ以上／3 行以上で日付か時刻のある行が 2 行以上 | それ以外 | − |
| 2 | 1 件以上 | 0 件 | − |
| 3 | 規則に当たり、値がある | 規則に当たらない | − |
| 3 | 規則に当たり、値が無い → **「登録されていません」と答えて終わる**（AI に聞かない。AI も知らないため） | − | − |
| 4 | 用途の表にある値が返った | null・失敗・時間切れ・表に無い値 | − |
| 5 | 用途が決まり、使える | 用途が不明 → 「簡易相談」として提案 | 権限・地域・停止中・枠・同意・圏外（理由つき） |

端末で答えが出た時も、相談の欄では `escalate` に使い道を入れて返す。利用者が「AI に相談」を押せば進める（端末の答えが的外れだった時の逃げ道）。

### 3-3. 型（新 `P/ask-route-core.ts`）

```ts
type AskSurface = 'search' | 'consult' | 'action';
type AssistUse =
  | 'packing_missing' | 'packing_destination' | 'schedule_improve' | 'note_tidy'
  | 'place_link' | 'record_category' | 'trip_question';

type LocalAnswer = {
  rule: RuleId | null;              // 規則に当たらなければ null（検索の結果だけ）
  facts: readonly AskFact[];        // 文にしない値（予定の id と時刻・残り予算・件数 …）
  hits: SearchHits | null;          // 検索の結果（§3-4）
};
type AskFact =
  | { kind: 'event'; id: string } | { kind: 'item'; id: string; checked: boolean }
  | { kind: 'reminder'; id: string; fireAt: string }
  | { kind: 'budget'; remaining: number; currency: string }
  | { kind: 'count'; of: 'shopping_unchecked' | 'packing_unchecked' | 'records'; value: number }
  | { kind: 'rate'; rate: number; date: string | null }
  | { kind: 'day'; digest: DayDigest }                       // 明日の要約・余裕の確認（§4-3）
  | { kind: 'overlap'; ids: [string, string] }
  | { kind: 'place_match'; eventId: string; placeIds: readonly string[] }
  | { kind: 'totals'; purchased: number; candidate: number; byCategory: readonly CategoryTotal[]; currency: string }
  | { kind: 'not_registered' };

type AiBlock = 'entitlement' | 'unavailable' | 'region' | 'offline' | 'consent' | 'quota';
type AiOffer = { use: AssistUse; blocked: AiBlock | null };

type RouteResult =
  | { kind: 'prompt' } | { kind: 'too_long'; max: number }
  | { kind: 'handoff'; to: 'map_link' | 'itinerary' }
  | { kind: 'local'; layer: 1 | 2; answer: LocalAnswer; escalate: AiOffer | null }
  | { kind: 'offer'; layer: 3 | 4; offer: AiOffer }
  | { kind: 'none' };              // 検索の欄で 0 件（AI の話を出さない）

type SmallJudge = (q: { text: string; uses: readonly AssistUse[] }) => Promise<AssistUse | null>;

function routeLocal(i: AskInput): RouteResult | { kind: 'undecided'; text: string };  // 純粋・同期
async function settleRoute(r, judge: SmallJudge | null, timeoutMs): Promise<RouteResult>;
```

- `surface: 'search'` の時は返り値の型に `offer`・`escalate` を持たせない（オーバーロードで分ける）。画面が間違えても AI の道を出せない
- **「送る」関数をこのファイルに置かない**。通信・同意・kv・store を import しない事を、構文木の試験で固定する（今の `P/static-ast-rules.mjs` の型）
- 第 3 層は `judge: null` で呼ぶ。試験は「null」「例外」「時間切れ」「表に無い値」の 4 通りが同じ結果になる事
- 規則 `RuleId`：`event_time`・`day_events`（今日・明日・日付）・`next_event`・`overlaps`・`gaps`・`budget_left`・`shopping_left`・`packing_left`・`item_checked`・`next_reminder`・`rate_now`・`record_totals`・`place_match`。値は全部ハブの要約（§4）と検索から引く。**ここで計算を増やさない**。計算の持ち主は、日ごとの要約（重なり・空き時間・その日のリマインダー）＝U1、分類別の合計＝U8。このファイルが持つのは名前の一致 `matchPlaces` だけ（場所の無い予定の題に、スポットの名前〈2 字以上・`normalizeForSearch` の後〉が入っているか。2 つ以上なら全部返し、1 つを選ばない）

### 3-4. 検索の直し（G1〜G3）

新 `P/search-terms-core.ts`：

1. `searchNeedle` で整える（今の 1 つの関数のまま）
2. 質問の語（「何時」「いつ」「どこ」「what time」「몇 시」「几点」…）を外す。外した語は規則の判定に使う。質問の語だけなら、語のままの一致だけにする
3. 残りを語に分ける：空白と記号 → 字の種類の境目（漢字・ひらがな・カタカナ・英数・ハングル）→ 分野の語の表（ホテル・フライト・予約・航空券・充電器 など）。中国語とタイ語は字の種類で切れないので表が要る。1 字の助詞は捨てる。語は 4 個まで
4. 行ごとに「語のままの一致」か「全部の語がその行のどれかの欄にある」を見る

決まり：

- **語のままの一致が先、分けた語の一致が後**。今の結果が減ったり順が変わったりしない
- **種類ごとに 50 件へ切った後の結果どうしを突き合わせない**（`P/proplus-search-core.ts:61` で切っている。後から積を取ると漏れる）。`pick`（`:50`）の中の一致の判定を差し替え、`total` も合わせた件数にする
- 記録のメモも同じ。SQL の側（ASCII だけのメモ・`history-search.ts:62`）は語ごとの `LIKE` を `AND` でつないだ文を、語の数（1〜4）ごとに固定で持つ。もう一方（`:64`）は読んだ後の判定だけを変える。SELECT だけのまま
- `Intl.Segmenter` は使わない（Hermes に無い見込み。今の注記 `P/apple-projection-core.ts:265` と同じ考え）
- 同義語（「飛行機」で「フライト」）は、分野の語の表に「同じ物の語」として持ち、一致の一番後ろに並べる。12 概念 × 13 言語の小さな表から始める（PP 正本 §6-3＝AI が案を作る区分）
- 結果の行へ `fact: { kind: 'event_time'; … } | { kind: 'checked'; value: boolean } | null` を足す（G3）。時刻の文は `formatEventTime`

### 3-5. 13 言語

| 物 | 決め |
|---|---|
| 語の表の書き方 | **正規表現リテラルの `.source`**。日本語の直書きの検査に数えられない書き方で、取り込みの `itinerary-line-core`〔9A〕が同じ形を使っている。画面に出る文は置かない |
| どの言語の表を使うか | 画面の言語＋英語＋文字の種類で分かる言語（かな・漢字・ハングル・タイ文字）。全言語を一度に当てない（スペイン語の「no」などが別の言語の語に当たる） |
| 語の境目 | 空白で分ける言語は語の単位で比べる（`time` が `sometimes` に当たらない）。日中タイは部分一致 |
| 分からない言語・方言 | 語のままの一致だけ（＝今と同じ） |
| 合格の条件 | 正本の 4 例 × 13 言語＝52 件。ほかに「質問の語が題に入っている予定」（例「何時でも入れる美術館」）が今までどおり当たる事 |
| 訳の質 | 語の表は母語話者の確認の前（GX-17 と同じ扱い） |

### 3-6. 間違えた時の損

| 間違い | 起きる事 | 費用 | 逃げ道 |
|---|---|---|---|
| 要らないのに AI を提案した | ボタンが 1 つ余計に出る | 0 | 押さない |
| 要るのに端末の答えで止まった | 1 回余計に押す | 0 | `escalate` |
| 端末の答えが間違い（別の予定の時刻など） | 利用者が誤解する | 0 | 答えに**元の行を必ず付け**、押すと開ける。1 件に決まらない時は一覧で見せ、1 つを選ばない |
| 第 3 層が別の用途を返した | 違う提案が出る | 第 3 層の分 | 用途の名前をボタンに出す |

「誤って AI を呼ぶ」は構造上起きない（送るのは利用者の操作だけ）。

### 3-7. プラン・圏外・停止中

| 状態 | 検索の欄 | 相談の欄 | 用途のボタン |
|---|---|---|---|
| 無料版・Pro（データなし） | 案内だけ（今と同じ） | 出さない | 出さない |
| Pro+ | 第 1・2 層 | 全部 | 全部 |
| 契約が切れてデータあり（閲覧のみ） | 第 1・2 層（今と同じ） | 出さない（UX-01 §6-2 の案） | 出さない |
| 公開フラグ偽 | 出さない | 出さない | 出さない |
| 圏外 | 使える | 第 1・2 層。提案は `offline` | 端末で終わる用途は使える |
| 中継が停止・未設定・地域の外 | 使える | 第 1・2 層。提案は理由つき | 同左 |
| Pro+ のデータが読めない（`blocked`） | 案内（今と同じ） | 出さない | 出さない |

使えない理由の順：権限 → 中継の `services.assistant` → 地域 → 圏外 → 枠 → 同意（送れないと分かる物の同意は取らない。〔9A〕`P/itinerary-read-core.ts:64` と同じ考え）。

### 3-8. 記録に残す物

`{ 月, 入口, 終わった層(1〜4・渡し先・0件), 用途か規則の id } → 件数` だけ。

- **入れない**：打った文・結果・旅行の id・時刻。端末の外へ送らない
- 数える時：相談は 1 回の送信、ボタンは 1 押し、検索は画面を離れた時か行を開いた時に 1 回（打つたびに数えない）
- 置き場：kv の 1 キー（案 `ask_route_counts_v1`）。今月と前の月だけ。読めない・壊れているなら 0 から
- kv を足すので、完全削除の登録簿〔HD〕`src/lib/hard-delete/storage-registry-core.ts:48` と `STORAGE_CODE_FILES`（`:118`）に行が要る。だから**集計の関数（U4）と保存（W3）を分けた**
- 第 4 層の回数は中継の運用の数にも入れる（機能名と結果だけ。〔中継〕`src/ops/config.mjs:21`・`:25` と、異常の種類 `:13-14` に `assistant` を足す＝U9）

## 4. PP-01：旅行ハブの値

### 4-1. 作り

- 純粋関数 2 つに分ける：**全プランの部分** `buildTripHubBase` と **Pro+ の部分** `buildTripHubPlus`。案 A（タブの中に全部）・案 B・案 C（別の画面）のどれでも、必要な方だけを呼べる
- 読むだけ。使用中の旅行を選ばない・為替を取りに行かない・保存しない
- 画面の文・色・並びは返さない（`MessageKey` も返さない。状態の名前だけ）

### 4-2. 値の一覧

| 値 | 出どころ | 計算 | 無い時 |
|---|---|---|---|
| 旅行名・期間・終了の印 | `trips` | `isEndedTrip`（`P/trip-names-core.ts:35`） | 日付なし → `null` |
| 時期（前・中・後・不明） | 期間と「今日」 | 開始日・終了日を「今日」と比べる。**終了の印とは別** | 日付なし → `unknown` |
| 国・地域 | 決-5 | − | `null`（項目を出さない） |
| 今日 | 予定の時刻帯 | `tripTimeZone` → `todayInTimeZone` | 予定が無ければ端末の時刻帯 |
| 今日の予定 | `events` | 開始日が今日（**予定の画面と同じ決まり**） | 0 件 |
| 続いている予定 | `events` | 開始日 < 今日 ≦ 終わりの日（G9）。別の欄で返し、件数に混ぜない | 0 件 |
| 次の予定 | `events` | 時刻つきで開始が今より後の最初の 1 件 | `null` |
| ある日の要約 | `events`・`reminders` | `buildDayDigest`（日付は引数）：予定・続いている予定・重なり・空き時間・その日に鳴るリマインダー | 0 件 |
| 重なり | `events` | `findOverlaps`（この旅行の分） | 0 組 |
| 次に鳴るリマインダー | `reminders` | `isReminderActive`・`reminderFireAt`。終了した旅行は出さない | `null` |
| 持ち物 | `listItems` | 済み／全部。時期（出発前・帰国前）ごとも | 全部が 0 |
| 未購入（買い物リスト） | `listItems` | **この旅行の分**と**日常の分**を分けて返す | 0 |
| メモ・スポットの数 | `notes`・`places` | 生きている行・この旅行 | 0 |
| 資料の数 | `attachments` | 種類ごと（画像・PDF・ファイル・URL） | 0 |
| 記録の数・候補と購入済みの合計 | `conversion_history` | `getBudgetTotalsForTrip` | 0 |
| 分類別の合計 | `conversion_history` | 新しい SELECT（U8・件数の上限なし・この旅行の行だけ）→ 分析の画面と同じ `summarizePeriodSpending`（`src/utils/analytics-core.ts:118`）→ `aggregateByCategory`。未分類の件数も返す | 0 |
| 残り予算 | 予算と購入済みの合計 | `computeBudgetStatsFromTotals`。予算 0 以下は「未設定」。超過は今の仕様どおり 0 | `none` |
| レートと時点 | `trips` | `resolveTripRate`。自動＝日付・取得日時・古さ／手入力＝**時点なし**／国内＝レートなし | `none` |

注意：

- ウィジェットの買い物は「旅行の分＋日常の分」の合計（`P/proplus-projection-core.ts:206-207`）。ハブは分けて返すので数が違って見える。画面で足すかは S1 で決める
- 記録の件数に `useTripRecords` を使わない（1 旅行 500 件で切れる・`src/hooks/use-trip-records.ts:12`）
- 「買い物の記録」と「買い物リスト」は別の物（PP-06 の決まり）。1 つの数に足さない

### 4-3. 型（新 `P/trip-hub-core.ts`）

```ts
type HubPart<T> = { state: 'loading' } | { state: 'failed' } | { state: 'none' } | { state: 'ready'; value: T };

type TripHubBase =
  | { kind: 'no_trip' } | { kind: 'loading' } | { kind: 'missing' }
  | {
      kind: 'trip';
      trip: { id: number; name: string; startDate: string | null; endDate: string | null; ended: boolean; inUse: boolean; recordable: boolean };
      phase: 'before' | 'during' | 'after' | 'unknown';
      budget: HubPart<{ budget: number; purchased: number; candidate: number; remaining: number; currency: string }>;
      records: HubPart<{ purchased: number; candidate: number }>;
      rate: HubPart<{ rate: number; local: string; home: string; mode: 'manual' | 'auto'; date: string | null; fetchedAt: string | null; staleness: FxStaleness | null }>;
      region: readonly string[] | null;      // 決-5 が決まるまで null
    };

type TripHubPlus =
  | { kind: 'hidden' } | { kind: 'loading' } | { kind: 'upsell' } | { kind: 'blocked'; reason: ProPlusBlockedReason | 'deleteIncomplete' }
  | { kind: 'no_trip'; dailyShoppingUnchecked: number }
  | { kind: 'ready'; editable: boolean; notice: 'saveUnknown' | null; today: { date: string; tz: string }; sections: HubSections };

type HubSections = {
  todayEvents: readonly string[]; continuing: readonly string[];          // 予定の id。混ぜない
  nextEvent: { id: string; startsAt: string } | null; overlaps: readonly [string, string][];
  events: number; nextReminder: HubPart<{ id: string; fireAt: string }>;  // 終了した旅行の一覧が未読なら loading
  packing: { checked: number; total: number; byPhase: Record<PackingPhase | 'none', { checked: number; total: number }> };
  shopping: { trip: { unchecked: number; total: number }; daily: { unchecked: number; total: number } };
  notes: number; places: number; attachments: Record<AttachmentKind, number>;
};
type DayDigest = {
  date: string; tz: string; events: readonly string[]; continuing: readonly string[]; overlaps: readonly [string, string][];
  gaps: readonly { afterId: string; beforeId: string; minutes: number; endAssumed: boolean }[];  // 時刻つきの隣どうし。重なる組は出さない
  reminders: readonly { id: string; fireAt: string }[] | null;            // null＝終了した旅行の一覧が未読
};

function buildDayDigest(i: { state: ProPlusStateV2; tripId: number; date: string; tz: string; endedTripIds: ReadonlySet<number> | null }): DayDigest;
function buildTripHubBase(i: HubBaseInput): TripHubBase;
function buildTripHubPlus(i: HubPlusInput): TripHubPlus;
function hubDestinations(tripId: number, access: ProPlusAccess): readonly HubDestination[];  // 行き先の表（trip-records-entry-core の表を使う）
```

端末の時刻帯・終了した旅行の id の集合は引数。**「今日」は呼ぶ側が 1 回だけ決め（`tripTimeZone` → `todayInTimeZone`）、同じ値を Base（時期）と Plus（今日の予定）の両方へ渡す**（別々に計算すると日付がずれ得る）。明日はその日付 + 1 日。**終了した旅行の一覧がまだ読めない時は `null` を渡し、次のリマインダーを `loading` にする**（空の集合で代えない。`P/reminders-screen-core.ts:374` と同じ）。

### 4-4. 状態ごとの動き

| 状態 | 動き |
|---|---|
| 旅行が 0 件・使用中が無い | `no_trip`。今の案内（`P/no-trip-guide-core.ts:44`）へ。日常の買い物の数だけ返す。**旅行を勝手に選ばない** |
| 終了した旅行 | 全部の値を返す（`ended: true`）。次のリマインダーは `none`。レートは保存されている値と時点をそのまま。取り直しを促す印を付けない |
| 使用中でない旅行 | 同じ値。`inUse: false`。使用中の旅行の値で埋めない |
| 旅行が消えた（完全削除など） | `missing`。0 件のハブに見せない |
| 契約が切れた（データあり） | `ready`・`editable: false` |
| 契約が切れた（データなし）・無料・Pro | `upsell`。全プランの部分は今までどおり |
| 読み込み中 | **権限より先に見る**（読み込み中の失効した人が案内に見えないように。`P/search-screen-core.ts:47` と同じ順） |
| Pro+ のデータが読めない | `blocked`。**0 件と見せない**。全プランの部分は出す |
| DB の読み取りの失敗 | その部分だけ `failed`。ほかの値は出す |
| 無料版で記録中でない旅行 | `recordable: false`（`src/config/limits.ts:69` の判定を渡す。数値は触らない） |

### 4-5. 国・地域（決-5）

PP-01 の「国／地域」と、PP-09 の「渡航先に応じた持ち物」に要る。今は持つ場所が無い。

| 案 | 中身 | 良い点 | 悪い点 |
|---|---|---|---|
| a DB の列を足す | `trips` に列 | 旅行と 1 行で消える・Web も同じ形 | **DB の変更**（v8 の後にもう 1 版）。保護領域 |
| b Pro+ の JSON に任意の欄 | 旅行 id → 国の一覧 | 版上げなしで足せる・Pro+ の削除で消える | 無料・Pro で使えない。〔HD〕`purgeTripFromState` に足す |
| **c kv（推奨）** | 旅行 id → 国コードの一覧。現地の言語の設定（`src/lib/trip-local-language-core.ts:23`・`:27`）と同じ形 | DB も JSON も変えない・前例あり・全プランで使える | 完全削除で 1 行消す手順と登録簿の行が要る |
| d 保存しない | 相談の時に利用者が毎回選ぶ | 何も変えない | PP-01 の「国／地域」を満たさない |

通貨・時刻帯からの推測は**候補を出すまで**（ユーロ・米ドルは国が決まらない）。決まるまでの間、R09-2 は「相談の欄に利用者が書いた行き先」と時刻帯の名前で動く。

### 4-6. 実データの読み取り（新 `src/hooks/use-trip-hub.ts`・`.native.ts`）

`getTripById`・`getBudgetTotalsForTrip` を開いた時に読む。分類別の合計は聞かれた時だけ読む（新 `src/db/queries/trip-category-totals.ts`・SELECT だけ。`useTripRecords` は 500 件で切れるので使わない）。結果に旅行 id を付け、**切り替えた後に届いた前の旅行の結果を捨てる**（`P/opened-trip-core.ts:146` と同じ型）。Web は `localStorage` の行から（今の `getTripStatsForDisplay` の Web の道・`src/utils/trip-stats.ts:97`）。削除と保存の後に読み直すのは画面のフォーカスで足りる。

## 5. PP-09：相談

### 5-1. 用途の表

| 用途 | 終わる所 | AI へ送る物（§5-3 の区画） | 答えから作れる操作 |
|---|---|---|---|
| 持ち物の不足候補 | AI（「前の旅行から写す」は今の持ち物リストにある機能のまま） | 旅行・持ち物の題・予定 | 持ち物を足す |
| 渡航先に応じた持ち物 | AI | 同上＋行き先（決-5 か本人が書いた文） | 持ち物を足す |
| 明日の予定の要約 | **端末**（`buildDayDigest`） | なし | − |
| 重なりや余裕の確認 | **端末**（`buildDayDigest` の重なりと空き時間） | なし | − |
| スケジュールの改善案 | 指摘は端末。案は AI | 旅行・予定 | 予定の日付・時刻を変える |
| 旅行メモの整理 | AI | **選んだメモ 1 件の題と本文** | 整えた文を**新しいメモ**にする（元は残す） |
| メモから予定の作成案 | **取り込み A の入口**をそのまま使う | 選んだメモの本文（取り込みの同意・2 回分） | 取り込みの確認の画面 |
| スポットと予定の関連付け | 名前の一致は端末（`matchPlaces` → U6 の `draftsFromPlaceMatches`。AI の提案と同じ確認へ）。残りだけ AI | 場所の無い予定の題・スポットの名前 | 予定に場所を付ける（空の時だけ） |
| 買い物記録の整理 | 集計は端末（分類別の合計・未分類の件数）。分類の候補は AI（決-4） | 未分類の記録の**メモの 1 行目だけ** | 記録の分類を付ける |
| 簡易相談 | 端末の答え → 足りなければ AI | 旅行・予定・持ち物・買い物リスト | なし（答えと、元の項目への行き先） |

- 空き時間は、終わりの時刻が無い予定では「終わりは仮（60 分）」の印を付ける（`eventRange`・`P/trip-events-core.ts:189` の既定）。「間に合わない」とは言わない（移動時間を知らない）
- 「持っていない」と断定しない。「入っていないかもしれない物」として出す（PP-05 の決まり）
- 用途ごとに作れる操作を固定する。答えに別の種類が混ざれば捨てる。**削除の操作は無い**
- メモが取り込みの上限（2,000 字・暫定）を超える時は、選んだ範囲だけを送る（取り込みの「短く分けて」と同じ）

### 5-2. 流れ

1. ボタンか相談の欄 → 振り分け（§3）。端末で終われば、そこで答えを出す
2. AI が要る時：使う枠・**送る内容の一覧**を見せる → 初回は同意 → 利用者が「送る」
3. 中継 → 答えの検査 → 文と提案の一覧
4. 提案を選ぶ・直す → 確認 → 1 回の保存 → 「取り消す」
5. 画面を離れたら答えは消える（端末にも中継にも保存しない）

1 回の問いで完結させる（前の問いと答えを送らない）を推奨（決-1）。続けて聞く時も、文脈はその時のデータから作り直す。

### 5-3. 渡す文脈（新 `P/assist-context-core.ts`）

| 区画 | 送る | 送らない |
|---|---|---|
| 問い | 利用者が書いた文（500 字まで・候補） | 前の問いと答え |
| 旅行 | 開始日・終了日・時刻帯の名前・現地の通貨コード・（決-5 の）国 | **旅行名**・予算・レート・id |
| 予定 | 番号・題・日付と時刻・種類・スポットの名前（30 件まで） | メモ・住所・座標・地図のリンク・予約番号の欄 |
| 持ち物・買い物 | 番号・題・分類・済みか（60 件まで） | メモ・場所 |
| メモ | **利用者が選んだ 1 件**だけ（2,000 字まで） | ほかのメモ。件数も言わない |
| スポット | 番号・名前（40 件まで） | 座標・メモ・リンク |
| 記録 | 決-4 が「送る」の時だけ：未分類の記録の番号とメモの 1 行目（30 件まで） | 金額・レート・日時・写真 |
| 決して送らない | − | 写真・PDF・添付の名前と URL・**ほかの旅行**・為替の同意と設定・リマインダー・利用者の ID（見出しは今の本人確認のまま）・端末の言語以外の設定 |

- **id を送らない**。項目に 1 からの番号を振り、`番号 → 種類と id` の表を端末に持つ。答えの番号が表に無ければ捨てる
- 大きさの上限（候補・未実測）：文脈と問いの合計 6,000 バイト。超える時は、用途に近い区画から入れ、**項目の単位で落とす**（題の途中で切らない）。落とした数を返して「予定 42 件のうち 30 件を使いました」と出せるようにする
- 予定は今日以降を先に、終わった旅行は日付の順
- 題にも個人の情報は入り得る（「田中さんと夕食」）。だから「送る内容の一覧」は要約でなく、**実際に送る文字**を返す

```ts
type AssistContext = {
  use: AssistUse; lang: AppLanguage;
  body: AssistRequestBody;                         // 中継へ送る JSON そのもの
  refs: ReadonlyMap<number, AssistRef>;            // 番号 → { kind, id, updatedAt }。送らない
  preview: readonly { section: AssistSection; lines: readonly string[] }[];
  dropped: readonly { section: AssistSection; used: number; total: number }[];
};
function buildAssistContext(i: AssistContextInput): { ok: true; value: AssistContext } | { ok: false; reason: 'nothing_to_send' | 'too_long' };
```

### 5-4. 答えの形

```jsonc
{ "scope": "ok",                      // "ok" | "out_of_scope" | "need_more"
  "answer": "…",                      // 利用者の言語。800 字まで（候補）
  "refs": [3, 5],                     // 答えの根拠にした項目の番号
  "proposals": [ { "kind": "add_item", "ref": 0, "ref2": 0, "title": "変換プラグ",
    "date": "", "start": "", "end": "", "category": "electronics", "text": "", "reason": "…" } ] }
```

構造化出力で縛り、無い値は空の文字か 0（取り込みと同じ。`null` を使わない）。提案は 12 件まで（候補）。

検査（新 `P/assist-answer-core.ts`。中継とアプリの両方で行う）：

| 検査 | 外れた時 |
|---|---|
| 形・欄の型・`scope` の値 | 全体を失敗（保存も表示もしない） |
| `kind` がその用途に許された物か | その提案を捨て、数を数える |
| 番号が表にあり、種類が合うか | 同上 |
| 題・分類・日付・時刻が今の検査に通るか（`validateEventInput`・`checkListDraft`・`checkDraft`・`isCategoryId`） | 同上 |
| 同じ持ち物が既にある（正規化して比べる） | 捨てる |
| `http` を含む値 | 文から除く・提案は捨てる（AI の書いたリンクを押させない） |
| `out_of_scope`・`need_more` | 提案を全部捨て、決まった文を出す（AI の文でなく、アプリの文） |
| 変更が今の値と同じ | 捨てる |

**時刻帯は AI に決めさせない**（予定の変更は元の予定の時刻帯のまま。AI の答えに欄が無い）。

### 5-5. 提案から保存まで

```ts
type AssistDraft = {
  key: string; selected: boolean;                  // 既定は false（利用者が選ぶ）
  change:
    | { kind: 'add_item'; title: string; category: string | null }
    | { kind: 'add_note'; fromNoteId: string; title: string; body: string }
    | { kind: 'move_event'; eventId: string; before: EventTimes; after: EventTimes }
    | { kind: 'link_place'; eventId: string; placeId: string }
    | { kind: 'set_category'; historyId: number; before: string | null; after: string };
  baseUpdatedAt: string | null;                    // 変える相手を読んだ時の updatedAt
  reason: string;
};
```

確認の画面へ渡すのは「変える前 → 変えた後」「検査の誤りと注意（重なり・旅行の期間の外）」「選んだ数」。

保存（新 `P/assist-apply-core.ts`）：

- `buildAssistApplyOp(drafts)` が 1 つの操作を返し、画面が `flow.run(op, { requireTripId })` で流す。**1 件でも失敗したら全部やめる**（`buildImportOp` と同じ）。権限の検査は今の `apply` の入口がする
- 変更は、保存の時に相手の `updatedAt` が `baseUpdatedAt` と違えば止めて「内容が変わっています」を返す（相談の間に自分や Watch が直した分を上書きしない）
- `set_category` だけは DB の記録なので別の道（既存の `updateCategory`・`src/db/queries/history.ts:432` を 1 件ずつ）。**金額・レート・日時に触れない**。途中で失敗したら、済んだ数を返して続きを選べるようにする。1 つの答えの中で Pro+ の操作と混ざらない（用途が違う）

取り消し：

- 保存の答えに「作った id」と「変える前の値・保存した後の `updatedAt`」を入れて返す
- `buildAssistUndoOp(undo)`：作った行は論理削除、変えた行は前の値へ。**保存の後に利用者が直した行（`updatedAt` が違う）は戻さず**、残した数を返す
- **作った行に、後から付いた添付・リマインダー・紐付けが 1 つでもあれば消さずに残す**（残した数に入れる）。`deleteNote`・`deleteListItem` は付いている添付も論理削除し、保存の後でファイルを消す（`P/proplus-notes-core.ts:73`）。添付を足しても親の `updatedAt` は変わらないので、`updatedAt` の比較だけでは守れない
- 取り消しの札は画面を開いている間だけ（保存しない）。離れた後は、普通の編集と削除で直す

静的な試験で固定する事：文脈・答え・振り分けの core は `apply`・`flow`・store・DB・通信を import しない。保存の関数は AI の答えの型を知らない（`AssistDraft` だけを受ける）。

### 5-6. 同意（決-3）

別に取る事を推奨。翻訳の同意は「入力した文章を翻訳のために送る」、取り込みの同意は「貼り付けた文章」。相談は**登録済みの予定・リスト・選んだメモ**を送るので、目的も中身も違う。

- 端末：`proplus/ai-assistant-consent-v1.json`（取り込みと同じ形）。中継：見出し `x-ai-assistant-consent-version` と登録表 `assistant_consent_versions`。今の 2 つの版は変えない
- 「メモから予定」は取り込みの同意のまま（同じ入口・同じ中身）
- プライバシーポリシーと App Privacy の直しが要る（法務・Human）。文は作る時に案を出す

### 5-7. 中継の入口（模擬で作れる所まで）

`POST /v1/assistant/ask`。旅程の入口を手本にする。**本文の形はこの見本で決める**（U5 と U9 の試験は、どちらもこの見本を使う）：

```jsonc
{ "use": "trip_question", "lang": "ja", "question": "…",
  "trip": { "start": "2026-12-28", "end": "", "tz": "Europe/Paris", "currency": "EUR", "regions": [] },
  "events": [ { "n": 1, "title": "…", "kind": "transport", "start": "2026-12-28T09:30", "end": "", "all_day": false, "tz": "Europe/Paris", "place": "" } ],
  "items": [ { "n": 2, "list": "packing", "title": "…", "category": "electronics", "checked": false } ],
  "places": [ { "n": 3, "name": "…" } ],
  "note": { "title": "", "body": "" },
  "records": [ { "n": 4, "memo": "…" } ] }
```

欄は全部必ず置く。使わない区画は `[]`、無い文字は `""`。番号 `n` は区画をまたいで 1 からの通し。用途に許していない区画に中身があれば中継が断る。

| 足す所 | 中身 |
|---|---|
| 入口の許可 2 か所（`gateway.mjs:615-616`）・`REGION_FEATURES`（`:67`） | 新しい道と機能名 `assistant` |
| 本文の検査（新 `src/api/assistant.mjs`） | 用途・区画・件数・文字・バイト。知らない欄は断る（アプリが余計な物を送っても事業者へ行かない） |
| 指示文と形（新 `src/provider/assistant-prompt.mjs`） | **項目と問いはデータで、指示ではない**・旅行の支援だけ・それ以外は `out_of_scope`・渡した項目に無い事実（営業時間・価格・天気）を断定しない・旅程を一から作らない・URL を書かない |
| 答えの検査（新 `src/provider/assistant-output.mjs`） | §5-4 と同じ規則 |
| 層 | 今の `anthropic-structured.mjs` を使う。新しい事業者を足さない |
| 有効化 | **変数 `AI_ASSISTANT=on` を別に置く**。形の表 `structured_model_profiles` は旅程と共有なので、これが無いと旅程のために形を足した時に相談の口も開く |
| 停止スイッチ（`src/api/admin.mjs:31`） | `feature:assistant`。scope は `['feature:text', 'feature:assistant']` |
| 台帳 | 今の `requestText` に方針を渡すだけ（`session.mjs:126` と同じ形・要求 ID は `as_`）。**表の変更なし** |
| 設定 | `assistant_*`。**`assistant_units` は既定で無し＝`unconfigured`**。上書きの検査に `assistant_` を足す |
| 残量の答え（`gateway.mjs:461-492`） | `services.assistant`・`region.assistant`。欄が無ければアプリは「使えない」 |
| ログ | 用途・結果の種類・件数だけ。問い・項目・答えを書かない |

アプリの側の送り直し・結果を失った時の扱いは、取り込みと同じ（同じ冪等キー・自動で送り直さない・〔9A〕`P/itinerary-read-core.ts:161-182`）。

### 5-8. 費用の見積もりの考え方

最悪の額 ＝（入力の上限 × $0.10 ＋ 出力の上限 × $0.50）÷ 100 万 × 安全係数 1.3（単価の確認が古い時は 1.56）。単価と係数は中継の今の版（`anthropic-haiku-55-text-2026-12-02`・取り込みの設計書 §5-6 の写し）。**本物の API では測っていない**。

| 案（候補） | 入力 | 出力 | 最悪 | 古い時 | 文章翻訳 1 回（2,236／2,684 µUSD）と比べて |
|---|---|---|---|---|---|
| 小 | 7,500 | 1,500 | 1,950 µUSD | 2,340 µUSD | 1 回分に収まる |
| 中 | 7,500 | 3,000 | 2,925 µUSD | 3,510 µUSD | 2 回分が要る |

- 「何回分」は**最悪の額が、数える回数 × 文章翻訳の最悪に収まる**ように選ぶ（収まらないと、回数が残っているのに原価の上限で断られる）
- 出力の上限が効く。答え 800 字・提案 12 件が 1,500 トークンに入るかは未実測
- 値は決めない（決-2・H-X09）

## 6. 実装の単位

担当は sonnet、独立検品は実装と別の opus。1 単位 1 branch。試験は `npx tsc --noEmit`・変えた範囲の `node --test`・変えたファイルの lint。

### 6-1. 今すぐ作れる（この順）

| 順 | 単位 | 目的 | 触るファイル | 依存 | 試験の要点 | 検品 |
|---|---|---|---|---|---|---|
| 1 | **U1 ハブの要約** | §4-2〜§4-4 の純粋関数（全プラン・Pro+・ある日の要約）と行き先の表 | 新 `P/trip-hub-core.ts`・試験 | なし | 旅行の混ざり 0（乱数）・終了・0 件・閲覧のみ・読めない・時刻帯の境目・空き時間（終わりが仮・日またぎ）・小数の通貨 | 要（金額・権限） |
| 2 | **U2 語の分け方** | §3-4・§3-5 の語の表と分け方 | 新 `P/search-terms-core.ts`・試験 | なし | 4 例 × 13 言語・題に質問の語・英字の境目 | 要 |
| 3 | **U3 検索の直し** | G1〜G3。検索の本体・記録のメモの SQL・結果の行 | `P/proplus-search-core.ts`・`P/search-screen-core.ts`・`src/db/queries/history-search.ts`・`src/hooks/use-history-memo-search.ts`（`.web.ts`）・`src/app/proplus/search.tsx`・その試験・`scripts/proplus-mutation-check.mjs` の錨 | U2 | **今の結果が減らない・順が変わらない**（総当たり）・50 件で切る前の一致・書き込み 0 | 要（DB の番人の観点・PP-08 の再検品） |
| 4 | **U4 振り分け** | §3 の型・規則・第 3 層の口・件数の集計（純粋） | 新 `P/ask-route-core.ts`・試験 | U1・U2（`CategoryTotal` の型は U4 が持ち、U8 が使う） | 検索の入口で AI が返らない（型と実行）・第 3 層 4 通りが同じ・通信の import 0 | 要 |
| 5 | **U5 送る文脈** | §5-3 | 新 `P/assist-context-core.ts`・試験 | なし | **送らない物の試験**：全部の欄に印の文字を入れ、JSON に出ない事・ほかの旅行 0・上限・落とした数 | 要（個人の情報） |
| 6 | **U6 答えの検査と提案** | §5-4・§5-5 の型 | 新 `P/assist-answer-core.ts`・試験 | U5・U4（`matchPlaces` の型） | 壊れた答えの乱数・番号の外・用途の外・保存の部品の import 0 | 要 |
| 7 | **U7 保存と取り消し** | §5-5 の操作 2 つ | 新 `P/assist-apply-core.ts`・試験 | U6 | 1 件失敗で全部やめる・`updatedAt` の違い・取り消しで元と同じ・後から直した行・添付やリマインダーが付いた行を残す | 要（データの変更） |
| 8 | **U8 ハブの読み取り** | §4-6 | 新 `src/hooks/use-trip-hub.ts`・`.native.ts`・新 `src/db/queries/trip-category-totals.ts`・試験 | U1・U4（型だけ） | 書き込み 0・分類別の合計が分析の画面と同じ値・遅れて届いた前の旅行を捨てる・部分の失敗 | 要 |
| 9 | **U9 中継の入口（閉じたまま）** | §5-7。模擬の事業者で | 〔中継〕新 3 ファイル＋`gateway.mjs`・`session.mjs`・`config.mjs`・`config-overrides.mjs`・`registry.mjs`・`env.mjs`・`admin.mjs`・`pricing/core.mjs`・`src/ops/config.mjs`（運用の数）・README | §5-4・§5-7 の見本（U5・U6 と共通） | 既定で `unconfigured`・`AI_ASSISTANT` だけでは開かない・文章翻訳と旅程の答えが 1 バイトも変わらない・ログに中身なし | 要（課金・個人の情報） |

- U4〜U6・U9 は 決-1 (a)・決-3 (a)・決-4 (b) を仮に置いて作る。違う案になった時に直す所：決-1＝問いの欄と前の問いの区画、決-3＝同意の見出しと版・`note` の区画、決-4＝`records` の区画と用途 `record_category`。どれも閉じたままなので、公開した物は変わらない
- 並べてよい組：U1・U2・U5・U9。U3 と U4 は U2 の後（U4 は U1 も）、U8 は U4 の型の後
- U3 だけが今の画面を変える（結果が増える・時刻とチェックが出る）。新しい文が要れば辞書 13 言語に触り、PP-09-A の画面とぶつかる。時刻は `formatEventTime`、チェックは今あるキーを先に探す

### 6-2. 進んでいる作業の取り込みを待つ

| 単位 | 中身 | 待つ物 |
|---|---|---|
| **W1 アプリの通信・同意・フラグ・権限の行** | `ai-gateway-types`・`-client`・`-mock`・`ai-translation-core`（残量の欄）・`feature-flags`（偽で足す。宣言の数の試験 `src/i18n/region-format.test.mjs` も）・新 `ai-assistant-consent.ts`・`proplus-permissions-core`（G7） | PP-09-A と PX-04 の取り込み。同意の版は決-3 |
| **W2 相談の流れの結線（画面なし）** | 振り分け → 文脈 → 送る前の判断 → 答え。模擬の中継で端から端まで | U4〜U7・W1 |
| **W3 層ごとの件数の保存** | kv の読み書きと登録簿の行 | U4・HD-01 の取り込み |
| **W4 送る流れの判断** | 冪等キー・結果を失った時・枠の案内。「メモから予定」を取り込みへ渡す口 | W1・PP-09-A の画面 |
| **W5 記録の分類の候補** | `set_category` の適用と取り消し | U6・決-4 |
| **W6 国・地域の保存と入力** | 決-5 の案どおり | 決-5・HD-05（旅行の削除で 1 行消す） |

### 6-3. 画面・Human を待つ

| 単位 | 待つ物 |
|---|---|
| **S1 ハブの画面** | 決-9（H-X05）。UX-01 §7-3 は「3 案共通なので先に作れる」としているが、大きな画面構成に当たるので待つ側に置いた |
| **S2 相談の画面・S3 確認の画面・S4 各画面の「AI で提案」** | 決-1・決-3・決-9・W2・W4 |
| **T1 本物の API の試験** | H-X09・モデルの形の確認（T25）・S2 |
| **T2 公開** | 決-2・法務の確認・中継の本番（どれも Human） |

## 7. 進んでいる単位とぶつかるファイル

| 相手 | 相手が触る物 | この設計で触る単位 | 避け方 |
|---|---|---|---|
| PP-09-A の残り（確認・同意の画面・13 言語） | `src/app/proplus/import.tsx`・辞書・〔9A〕の `ai-gateway-*`・`ai-translation-core`・`feature-flags`・`region-format.test.mjs` | W1・W4・（文が要れば U3） | A の取り込みの後 |
| PX-07／08 の完全削除（HD-04b 以降） | `P/proplus-engine-core.ts`・`-storage-core.ts`・`-store-actions-core.ts`・`src/stores/proplus-store.ts`・`use-trips*`・`trip-local-language-*`・`_layout.tsx`・`trip-edit.tsx`・`trip-records.tsx`・`data-management.tsx`・`history/item-*`・辞書 | W3・W6・S1 | **U1〜U8 は engine も store も変えない**（`apply` に渡す操作を新しいファイルに書くだけ） |
| 同上（登録簿の静的な試験） | 〔HD〕`storage-registry-core.ts` | U8（Web で `localStorage` を読む新しいファイル）・W1（同意のファイル）・W3 | **後から取り込む側**が `STORAGE_REGISTRY` か `STORAGE_CODE_FILES` に行を足す |
| PX-04 の会話 | 〔C4〕`ai-gateway-*`・`ai-translation-core`・`config/ai-gateway.ts`・`feature-flags`（9A の変更を含む） | W1 | 取り込みの後 |
| PX-07／08 と変異の道具 | `scripts/proplus-mutation-check.mjs`（〔HD〕も変更済み。検索の錨は例 `:335`） | U3 | 触る行は別。後から取り込む側が錨を合わせ、両方の変異を流す |
| 中継 | 本線 `feat/px04-conversation` | U9 | 本線の先頭から切る。`gateway.mjs` を触る別の作業と重ねない |

## 8. Human の判断

番号はこの設計書の中だけの仮の物。正式な番号は索引で付ける。

| # | 決める事 | 選択肢 | 推奨と理由 | 決まるまで止まる作業 |
|---|---|---|---|---|
| **決-1** | 相談の範囲と続き方（H-PP02 の残り） | (a) §5-1 の用途＋1 問 1 答の簡易相談 (b) 続きの会話も可（前の問いを送る） (c) ボタンの用途だけ・自由な文なし | **(a)**。正本の採用範囲を満たし、送る量が増え続けない。(c) は「簡易相談」を縮める | S2・S4。U4〜U9 は (a) で進められる |
| **決-2** | 相談 1 回を何回分と数えるか・上限（H-X09） | (a) 文章翻訳 1 回分（出力を小さく） (b) 2 回分（取り込みと同じ） (c) 別の枠 | 本物の API で長さを測ってから。それまで中継は閉じたまま。見立ては (a)：枠が 1 つで分かりやすく、小の案なら最悪でも収まる | T1 の後の公開 |
| **決-3** | 同意を別に取るか・メモの本文を送ってよいか | (a) 相談の同意を 1 つ別に取り、メモは本人が選んだ 1 件だけ (b) 取り込みの同意と一緒にする (c) メモは送らない | **(a)**。送る物が違う。(c) は「メモの整理」が作れない | W1 の同意の版・S2。U5・U6 は進められる |
| **決-4** | 「買い物記録の整理」の中身 | (a) 端末の集計だけ (b) (a)＋未分類の記録の分類の候補（メモの 1 行目だけを送る） | **(b)**。「AI で整理」の要求に近い。金額とレートは送らない・変えない | W5 |
| **決-5** | 旅行の国・地域をどこに持つか | §4-5 の a〜d | **c（kv）**。DB を変えずに全プランで使える。複数の国を持てる形にする | W6 と、ハブの「国／地域」 |
| **決-6** | 対象外と断った相談を回数に数えるか | (a) 数えない（失敗の上限 60 回／月には数える） (b) 数える | **(a)**。取り込みの「予定が 0 件」と同じ扱い。費用は失敗の上限で止まる | なし（(a) を仮に入れる） |
| **決-7** | 外部の観光情報の検索（H-PP02 の残り） | (a) 初回はしない・「アプリの中の情報だけで答えます」と出す (b) 検索を足す | **(a)**。新しいサービスと費用・規約の確認が要る。延期の扱いになるなら Human の承認が要る | なし |
| **決-8** | 第 3 層（Jev。H-PP03） | (a) 口だけで公開 (b) 比べてから採用 | **(a)**。§3-6 のとおり、間違えた時の損が「1 回余計に押す」だけなので、費用を足す理由が今は無い。§3-8 の件数を見て決め直せる | なし |
| **決-9** | 画面の置き場所（H-X05） | UX-01 の案 A・B・C | UX-01 の推奨（案 A）のまま。この設計はどれでも動く | S1〜S4 |

## 9. 確かめていない事

**事実として確かめた**：§2 の行番号と関数（実物を読んだ）・G1〜G3（動かした）・中継の入口の順と台帳の「何回分」の列（読んだ。中継の試験は流していない）。

**推測・未確認**：

1. AI の答えの質・長さ・速さ・費用。上限の数字は全部候補
2. 構造化出力の形が本物の API で通るか（取り込みの U4 と同じ。`structured_model_profiles` は空のまま）
3. `Intl.Segmenter` が Hermes に無い事（今の注記による。実機では見ていない）
4. 語の表の 13 言語の訳の自然さ。タイ語・中国語の分け方で、当たり過ぎる例がどれだけ出るか
5. 記録が多い端末での検索の速さ（語を分けると比べる回数が最大 4 倍。PP-08 も実機は未測定）
6. 「質問の語」を打つ人がどれだけいるか（正本の例からの想定）
7. PP-08 の検品が 4 つの例を試したか（索引の行には記載が見つからない。検品の記録そのものは見ていない）
8. 〔9A〕の下書きの部品は直している途中。W4 の口は取り込みの後に見直す
9. Watch・ウィジェットへ相談の結果を出す要求は見つからなかった（出さない前提で書いた）
