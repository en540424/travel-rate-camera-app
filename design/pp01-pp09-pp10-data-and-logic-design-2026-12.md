# PP-10・PP-01・PP-09 データと処理の設計書（2026-12-23・第2版・確認の検品の指摘を反映）

| 版 | 直した所 |
|---|---|
| **第2版の直し**（2026-12-23） | 確認の検品（条件つき合格・重大 0）を反映：約束と上限を U0 の実物に合わせる（用途ごとの上限・分類の一覧・行の条件・バイトの数え方。§5-3・§5-4）／規則の語に「除く語の表」（§3-5）／相談の失敗の上限が無い間は中継を開かない（§5-7・§5-8）／ほか小（§3-4・§4-2・§5-5） |
| **第2版**（`d177874`） | 独立検品（重大 2・中 18・小 9）を反映。検索＝普通の質問文の段・予定の種類・日付つきの時刻（§3-4）／規則の語の表を 13 言語で確定（§3-5）／値が無くても断らない・渡し先は案内だけ・`offered` と `sent` を分ける（§3-2・§3-8）／ハブ＝次のリマインダー・レート・終了した旅行・行き先・空き時間（§4）／相談＝**約束のファイル U0・JSON の見本・上限の表**（§5-3〜§5-5）・失敗の道・締め切り・18 歳未満（§5-7・§5-8）／発注の順（§6）／Human の問いを既存の番号へ（§8） |
| 第1版（`74d867c`） | 新規 |

- 対象：PP-10（検索・通常判定・小規模 AI 判断・生成 AI の振り分け）／PP-01（旅行管理・旅のしおり＝旅行ハブ）／PP-09（AI 旅行アシスタント。取り込み A・地図のリンク B・共有メニュー C を除いた残り）
- 範囲：**データと処理だけ**。画面は「渡す値の形」まで。ナビと大きな画面構成（H-X05）は決めない
- 正本：Vault の PP 正本 §4・索引 §1・§3・§4・原典 2026-12-19
- 行番号の版（`P/` は `src/lib/proplus/` の略）：

| 略 | 場所 | 版 |
|---|---|---|
| （印なし） | `C:\Users\envie\trc-pp10` | `43c5b18`（今の先頭は `d177874`。U0・U1・U3 は未 commit の実装中） |
| 〔9A〕 | `trc-pp09a` | `59a576a`。`itinerary-draft-core.ts`・`-line-core.ts`・`-zone-core.ts` は直しの途中なので行番号を書かない |
| 〔HD〕 | `trc-hd` | `6e8a841` |
| 〔C4〕 | `trc-px04app` | `f69620d` |
| 〔中継〕 | `tabirate-ai-gateway-claude` | `882ecb5` |

## 0. 結論

1. **端末だけで終わる部分が大半**。ハブの値・明日の予定・重なり・空き時間・残り予算・未購入は、今あるデータと関数で出せる。**DB の変更は要らない**
2. **PP-08 は正本の 4 つの例を満たしていない**（「フライト何時」0 件・「ホテル予約」は添付だけ・時刻とチェックの状態が出ない。§2-2）。U2・U3 で直す
3. **AI は自動では送らない**。振り分けの答えは「AI を使う提案」まで。送るのは利用者が押した時だけなので、判定を間違えても費用は出ない
4. 第 3 層は関数の口だけ。**通信する物をこの口に入れない**（入れると文が自動で外へ出る。採用する時は「押した後」に呼ぶ形へ作り直す）
5. AI の答えは「提案の一覧」に変えるだけで、保存の部品を知らない。利用者が選んで確認した分を 1 回の保存で入れ、取り消せる
6. 数え方・上限の値は決めない。中継は**値が未設定なら閉じる**。候補の値はアプリと中継の 1 か所ずつ（§5-3）
7. U0・U1・U2・U3 は進行中。次に発注できるのは U5・U6・U7・U9（並べてよい。§6-1）

## 1. 要求の割り当て

「担当」は §6 の単位、「決」は §8 の Human の判断（索引の番号）。

### 1-1. PP-10

| # | 要求（正本の要点） | 担当 | 決 |
|---|---|---|---|
| R10-1 | 第 1 層＝アプリ内の検索。結果が出ればそこで完結 | U2・U3a・U3b・U4 | − |
| R10-2 | 第 2 層＝規則。コードで決められる時は AI を使わない | U1・U4 | − |
| R10-3 | 第 3 層＝小規模 AI 判断（意図の分類・振り分け）。採用は未決 | U4（口だけ） | H-PP03 |
| R10-4 | 第 4 層＝生成 AI。必要な時だけ。用途：複雑な予定の整理（`schedule_improve`）・不足品の提案（`packing_missing`） | U0・U4・U5・U6・U9 | H-PP02 |
| R10-4b | 第 4 層の用途：**新しい旅行の提案** | U9（設定 `assistant_new_trip`） | H-PP02 |
| R10-5 | すべての検索を AI へ送らない | U4（型で送れない） | − |
| R10-6 | DEV の Decision Gateway へつながない | U4（通信の部品を import しない試験） | H-PP03 |
| R10-7 | 検証：どの依頼が何層で終わったかを記録して数えられる | U4（集計。`offered` と `sent` を分ける）・W3（保存） | − |
| R10-8 | 検証：第 1・2 層で終わる依頼が AI を呼ばない | U4・W2 | − |

### 1-2. PP-01

| # | 要求 | 担当 | 決 |
|---|---|---|---|
| R01-1 | 旅行名・旅行期間 | U1・U8 | − |
| R01-2 | 国／地域 | 値の口は U1。入力と保存は W6 | H-PP02 |
| R01-3 | 日付別スケジュール | U1 | − |
| R01-4 | リマインダー | U1 | − |
| R01-5 | 旅行専用メモ | U1 | − |
| R01-6 | 持ち物リスト | U1 | − |
| R01-7 | 予約資料・写真／PDF・関連 URL | U1 | − |
| R01-8 | 保存スポット・旅行マップ | U1 | − |
| R01-9 | 買い物記録 | U1・U8 | − |
| R01-10 | 「しおり」のように必要な情報へすぐ届く構成 | U1（行き先つきの値）・S1（画面） | H-X05（置き場所だけ） |
| R01-11 | 検証：1 つの旅行の画面から全要素へ移動できる | U1（行き先の表の試験）・S1 | − |
| R01-12 | 検証：旅行を切り替えると内容が切り替わる | U1・U8 | − |
| R01-13 | 検証：既存の旅行の切り替え・Free／Pro の境界を壊さない | U8（読むだけ）・S1 | − |
| R01-14 | 索引・UX-01：残り予算・レートの時点・買い物リストの未購入の数・次の予定 | U1・U8 | − |

### 1-3. PP-09（残りの分）

| # | 要求 | 担当 | 決 |
|---|---|---|---|
| R09-1 | 持ち物の不足候補 | U5・U6・U7 | H-PP02 |
| R09-2 | 渡航先に応じた持ち物の提案 | U5・U6・U7 | H-PP02 |
| R09-3 | 明日の予定の要約 | U1・U4（端末） | − |
| R09-4 | 予定の重なりや余裕の確認 | U1・U4（端末） | − |
| R09-5 | スケジュールの改善案 | U5・U6・U7 | H-PP02 |
| R09-6 | 旅行メモの整理 | U5・U6・U7 | − |
| R09-7 | メモから予定の作成案 | W4（取り込み A を再利用） | − |
| R09-8 | 保存スポットと予定の関連付け | U4（名前の一致）・U6（提案に変える・AI の分）・U7 | − |
| R09-9 | 買い物記録の整理 | U8（分類別の合計の読み取り）・U4（答え）・U6・W5（分類の候補） | H-PP02 |
| R09-10 | 旅行情報の簡易相談 | U4・U5・U6・W4 | H-PP02 |
| R09-11 | UI：各画面の「AI で提案」・共通の簡易相談画面 | S2・S4 | H-X05（置き場所だけ） |
| R09-12 | 提案からアプリの機能へ移れる | U6（参照の行き先）・S2 | − |
| R09-13 | 登録済みの情報の変更は利用者の確認の後 | U6・U7・S3 | − |
| R09-14 | 禁止：AI が独断で保存・変更・削除 | U6（保存の部品を import しない試験）・U7 | − |
| R09-15 | 対象外（プログラミング・小説など）を断る | U9（失敗の道）・W1・W4 | − |
| R09-16 | 外で作った旅程を予算・為替・買い物・地図とつなぐ補助。旅程を一から作る機能を**主役にしない** | U5・U6（用途の表）・U9（指示文） | H-PP02 |
| R09-17 | 外部の観光情報の検索（扱いは未決） | 作らない | H-PP02 |
| R09-18 | 検証：提案が確認画面を経ずに保存されない | U6・U7・S3 | − |
| R09-19 | 検証：PP-11 の上限で止まる | U9・W1・W4 | H-X09 |

### 1-4. PP-11 のうち相談の分・PP-18・PP-20

| # | 要求 | 担当 | 決 |
|---|---|---|---|
| R11-1 | 入力文字・送る量・出力の上限をサーバー側で管理 | U0・U5（端末）・U9（中継） | H-X09 |
| R11-2 | 会話の履歴を無制限に送らない | U0（履歴を送る欄が無い） | H-PP02 |
| R11-3 | 利用者単位・全体の上限に数える。上限でも通常の機能は使える | U9・W4 | H-X09 |
| R11-4 | 本人認証・契約の権利と連動 | U9（今の入口の順のまま） | − |
| R11-5 | 渡す情報を最小にする・説明と同意 | U5・W1 | H-R6・H-C2 |
| R20-1 | 契約が切れても消さない・無料版の境界を変えない・表示する文は翻訳キーで書く | 全単位 | − |
| R18-1 | PP-18：2 つ目の使い手が決まるまで共通 package にしない・個人情報を中央へ集めない | U0〜U7（共通化できる形に置く） | − |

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
| G1 | **「フライト何時」が 0 件**（予定「フライト JL031」があっても）。検索は語の全体の部分一致だけ | U2・U3a・U3b |
| G2 | **「ホテル予約」は「ホテル予約.pdf」だけに当たり**、予定「ホテルの予約」・メモ「ホテル 予約番号」を落とす | U2・U3a・U3b |
| G3 | 結果の行（`SearchRow`・`P/search-screen-core.ts:232-242`）に**開始時刻・チェックの状態が無い**。正本の例は「出発時刻」「チェック状態」まで求める | U3a |
| G4 | 旅行ごとの要約を作る関数が無い。Pro+ のホームの件数は**全部の旅行の合計**（`src/app/proplus/index.tsx:55-61`） | U1 |
| G5 | `OpenedTripRow` に予算・通貨・レートが無い（`P/opened-trip-core.ts:118`）。使用中でない旅行のハブに要る | U8 |
| G6 | `trips` に国・地域の列が無い（`src/db/queries/trips.ts:24-49`） | H-PP02 |
| G7 | 権限の表に相談の行が無い（`P/proplus-permissions-core.ts:24-26`） | W1 |
| G8 | 取り込みの保存は件数だけを返す（`ImportCounts`・`P/import-core.ts:241`）ので、取り消しに使えない | U7 |
| G9 | 日別のまとめは開始日だけを見る（`P/trip-events-core.ts:225`）。3 泊のホテル（終日・終わりあり）は 2 日目の「今日」に出ない | U1（別の欄で返す） |

G1〜G3 の確かめ方：`searchProPlus` を Node で動かし、予定 2・場所 1・メモ 1・持ち物 1・添付 1 の見本で件数を見た（2026-12-23）。「充電器」「カフェ」は当たる。

## 3. PP-10：振り分け

### 3-1. 入口と通る層

| 入口 | 第 1 層 | 第 2 層 | 第 3 層 | 第 4 層 |
|---|---|---|---|---|
| 検索の欄（PP-08） | ○ | ○（**時刻とチェックの答えの 2 つだけ**。ハブの値の規則は流さない） | × | **×（型の上でも返せない）** |
| 相談の欄（PP-09 の自由な文） | ○ | ○ | 口だけ | 提案まで |
| 用途のボタン（「AI で提案」） | − | ○（端末で終わる用途） | − | 提案まで（用途が決まっているので判定が要らない） |

### 3-2. 判定の順

```
0 整える      正規化・空・長さ
1 案内        相談の欄だけ：地図のリンク／旅程らしい文 → 「取り込みで開く」の案内を付ける（止めない）
2 端末の検索  語のまま → 全部の語 → 分野の語だけ → 同じ物の語 → 予定の種類（§3-4）
3 規則        聞き方の語＋対象の語（§3-5）→ ハブの値から答え
4 第 3 層の口 用途が決まらない時だけ。null なら飛ばす
5 AI の提案   使い道と、使えない理由。ここで止まる（送らない）
```

2 と 3 は端末の中で費用が 0 なので、**両方を流して 1 つの答えにする**（「検索で 1 件でも当たれば止まる」にすると、「残り予算は？」がメモ「予算の相談」で終わる）。

| 段 | 決め |
|---|---|
| 0 | 空 → 案内だけ。上限を超えた → 断る（切り捨てて続けない）。検索の欄は今の 100 字、相談の欄は §5-3 |
| 1 | **検索の欄では何もしない**（保存した地図のリンクを貼って探す今の動きを守る）。相談の欄では `handoff` を付けるだけで、2 と 3 も流す。旅程らしい文＝3 行以上で、日付か時刻のある行が 2 行以上 |
| 3 | 規則に当たり、値が無い → `not_registered`（「登録されていません」）。**ここで終わらせず、`escalate` も返す**（「お土産はいつ買うのが得？」を断らない） |
| 4・5 | 用途が不明・null・失敗・時間切れ・表に無い値 → 「簡易相談」として提案。使えない時は理由（権限 → 停止中 → 地域 → 圏外 → 枠 → 同意 の順。送れないと分かる物の同意は取らない。〔9A〕`P/itinerary-read-core.ts:64` と同じ考え） |

相談の欄の端末の答えは、**必ず** `escalate`（使い道）を持つ。

### 3-3. 型（新 `P/ask-route-core.ts`＝U4）

```ts
type RuleId = 'event_time' | 'item_checked' | 'overlaps' | 'gaps' | 'budget_left' | 'next_reminder'
  | 'next_event' | 'day_events' | 'rate_now' | 'record_totals' | 'shopping_left' | 'packing_left';
// どの事実も `tripId: number | null` を持つ（その答えがどの旅行の物か。null＝日常の買い物・旅行が無い）
type AskFact = { tripId: number | null } & (
  | { kind: 'event'; id: string } | { kind: 'item'; id: string; checked: boolean }
  | { kind: 'unreadable'; state: 'loading' | 'failed' }
  | { kind: 'reminder'; id: string; fireAt: string } | { kind: 'rings_off' }        // 契約切れ・終了した旅行は鳴らない
  | { kind: 'budget'; remaining: number; budget: number; purchased: number; currency: string }
  | { kind: 'count'; of: 'shopping_trip' | 'shopping_daily' | 'packing'; value: number }
  | { kind: 'rate'; usable: boolean; storedRate: number; date: string | null; fetchedAt: string | null; local: string; home: string; mode: 'manual' | 'auto' }
  | { kind: 'rate_not_fetched' } | { kind: 'domestic' }
  | { kind: 'day'; digest: DayDigest; gaps: 'some' | 'full' | 'too_few' }           // 明日の要約・重なり・空き時間（§4-3）
  | { kind: 'overlaps'; pairs: readonly HubOverlap[] }
  | { kind: 'totals'; purchased: number; candidate: number; byCategory: CategoryPart; currency: string }
  | { kind: 'none_upcoming' } | { kind: 'no_reminder_soon'; days: number } | { kind: 'not_registered' });
type CategoryPart = { state: 'ready'; rows: readonly CategoryTotal[] } | { state: 'locked' | 'loading' | 'failed' | 'not_read' };
type LocalAnswer = { rule: RuleId | null; facts: readonly AskFact[]; hits: SearchHits | null; tripId: number | null };
type SearchAnswer = { rule: 'event_time' | 'item_checked' | null; facts: readonly /* event・item・unreadable */ AskFact[]; hits: SearchHits | null };
type AiBlock = 'entitlement' | 'unavailable' | 'region' | 'offline' | 'quota' | 'consent';
type AiOffer = { use: AssistUse; blocked: AiBlock | null };  // AssistUse は U0（§5-4）
type Handoff = 'map_link' | 'itinerary' | null;

type SearchRoute = { kind: 'prompt' } | { kind: 'too_long'; max: number } | { kind: 'none' }
  | { kind: 'local'; layer: 1 | 2; answer: SearchAnswer };    // AI の道が型に無い（中の事実まで型で見張る）
type ConsultRoute = { kind: 'prompt' } | { kind: 'too_long'; max: number; handoff: Handoff }
  | { kind: 'local'; layer: 1 | 2; answer: LocalAnswer; escalate: AiOffer; handoff: Handoff }
  | { kind: 'offer'; layer: 3 | 4; offer: AiOffer; handoff: Handoff };
type UndecidedRoute = { kind: 'undecided'; text: string; handoff: Handoff; ai: AiGate; history: 'loading' | 'failed' | null };
type SmallJudge = (q: { text: string; uses: readonly AssistUse[] }) => Promise<AssistUse | null>;  // 通信しない物だけ

type SearchInput = { text; language; state: ProPlusStateV2; nowMs: number; history: HistorySearchState };
// hub は `useTripHub` の戻りをそのまま渡せる形（`categories`＝分類別の合計の状態）
type ConsultInput = SearchInput & { hub: { base; plus; categories: HubCategories; dayDigest }; ai: AiGate };

function routeSearch(i: SearchInput): SearchRoute;                                   // 純粋・同期
function routeConsult(i: ConsultInput): ConsultRoute | UndecidedRoute;
async function settleRoute(r, judge: SmallJudge | null, timeoutMs: number): Promise<ConsultRoute>;
function askEntrances(access, loadStatus, deleteIncomplete): { search; consult; buttons };  // §3-7
function matchPlaces(events, places, tripId): readonly PlaceMatch[];
function countAsk(counts: unknown, e: AskCountEvent): AskCounts;                     // §3-8
```

- **「送る」関数を置かない**。通信・同意・kv・store を import しない事を構文木の試験で固定する（今の `P/static-ast-rules.mjs` の型）
- 第 3 層の試験：「null」「例外」「時間切れ」「表に無い値」の 4 通りが同じ結果になる
- 計算の持ち主：日ごとの要約＝U1、分類別の合計＝U8。このファイルが持つのは名前の一致 `matchPlaces` だけ（渡した旅行の、場所の無い予定の題に、その旅行と旅行なしのスポットの名前〈2 字以上・`normalizeForSearch` の後〉が入っているか。2 つ以上なら全部返し、1 つを選ばない）。**ボタンからだけ**使う（文の規則には入れない）
- 次の予定は、ハブの時刻つきの予定に加えて、今日から後で最初に終日の予定がある日の終日の予定も返す（`groupEventsByDay`）。終日は時刻つきの予定の日かそれより前の物だけで、並びは日付の順。両方無い時だけ `none_upcoming`。次のリマインダーが通知の予約の範囲（`notificationWindowDays`）に無い時は `no_reminder_soon`
- 時刻・チェックの答えは、相談の欄では開いている旅行（リストは日常の分も）を先に使い、そこに無い時だけほかの旅行の物（`tripId` で分かる）。検索の欄は横断

### 3-4. 検索の直し（G1〜G3）

**U2（`P/search-terms-core.ts`。`86cfe5b` で実装済み・検品の前）** の決め：

1. `searchNeedle` で整える。`normalizeForSearch` は変えない。新しい表（分野の語・質問の語）の側だけ、アクセントを外して比べる（hotel ↔ hôtel）
2. 質問の語（「何時」「の時間」「what time」「heure」「몇 시」…）を外し、種類（時刻・日付・残り…）として返す
3. 言語ごとの**捨てる語の表**（助詞・語尾・「です」「した」「入れた」・is／my／mein／mi …）を外す
4. 語に分ける：空白と記号 → 字の種類の境目 → 分野の語の表。**漢字＋送り仮名は割らない**（買い物）。分野の語だけは語の中も切る（Hotelbuchung・호텔예약。長さの下限つき）。4 個を超えたら分野の語を先に残す
5. 分野の語 → 予定の種類（`P/trip-events-core.ts:15`）：フライト・列車・タクシー → `transport`／ホテル・予約 → `reservation`／レストラン・カフェ → `meal` など（正はコードの `CONCEPT_KINDS`）

一致の段と、行を並べる順（名前は U2 の `MatchTier`）：

| 段 | 条件 |
|---|---|
| 1 `phrase` 語のまま | 今の検索と同じ |
| 2 `terms` 全部の語 | 分けた語が全部、その行のどれかの欄にある |
| 3 `domain` 分野の語だけ | 分野の語が 1 つ以上あり、捨てきれない語が残った時。分野の語が全部ある |
| 4 `synonym` 同じ物の語 | 分野の語が、飛行機＝フライト のような語も使えば全部ある |
| 5 `kind` 種類（予定だけ・弱い一致） | 題とメモに分野の語が無く、予定の種類が対応する。題が「JL031 羽田→パリ」の移動の予定が「フライト何時」で出る |

**U3a（メモリの検索と結果の行）**：`P/proplus-search-core.ts`・`P/search-screen-core.ts`。`buildSearchView` と `searchProPlus` に、画面の言語 `language` と**今の時刻 `nowMs`** を引数で足す（純粋なまま。時計を中で読まない。`src/hooks/use-search-view.ts` が、画面に入った時・戻った時に取り直す）

- **種類ごとに 50 件へ切る前**に段を決める（`pick`・`P/proplus-search-core.ts:50` の中の判定を差し替える。切った後の積を取ると漏れる）。`total` も合わせた件数
- 予定は、段の中で「これから（近い順）→ 過ぎた物（新しい順）」に並べる。今の並び（更新の新しい順）から変わるのは予定だけ。51 件以上の時は、出る 50 件が入れ替わり得る（一致の件数は減らない）
- 行に `fact` を足す：`{ kind: 'event_time'; startsLocal; endsLocal; allDay; tz } | { kind: 'checked'; value: boolean } | null`。**時刻は日付と一緒に出す**（検索は全旅行の横断なので、去年の便と読み違える）。文は日付＋`formatEventTime`＋現地時間の注記 `timeZoneNote`（`P/trip-events-core.ts:251`）
- 抜粋：語のままの一致は今と同じ。分けた語は、題以外の欄で最初に当たった語の前後。どの欄にも語が無い（段 5）時は `null`

**U3b（記録のメモの SQL）**：`src/db/queries/history-search.ts`・hook

- **今の 2 つの文（`:62`・`:64`）を残し**、ASCII だけのメモ用に、語ごとの `LIKE` を `AND` でつないだ文を足して 2 本流す。語の数（1〜4）ごとに固定の文。同じ物の語は 1 語につき 3 つまでの `OR`
- 並びは「語のままの行 → 分けた語の行」、それぞれの中は今の新しい順。`AND` の文だけにすると、語のままの古い行が 51 件の外へ落ちる（検品者が模擬の DB で確認）
- SELECT だけ。5,000 件の上限（`:33`）は変えない

`Intl.Segmenter` は使わない（`P/apple-projection-core.ts:265` と同じ考え）。

### 3-5. 規則の語の表（U4）

規則は、**対象の語と聞き方の語がそろい、除く語が 1 つも無い時だけ**当てる。上から見て最初の 1 つ。画面の言語の表 → 英語の表の順に見る（除く語は、どちらの表の時も両方の言語の分を見る）。**迷う文は当てない側**：当たらなければ検索と「AI の提案」へ進むだけで、費用も誤答も出ない。

| 規則 | 対象 | 聞き方 | 除く語 | 答えの出どころ |
|---|---|---|---|---|
| `overlaps` | S | overlap | xDay・xPlan | `DayDigest.overlaps`。日の語が無ければ旅行の全部 |
| `gaps` | S・today・tomorrow | free | xDay・xPlan | `DayDigest.gaps`。日の語が無ければ今日 |
| `budget_left` | B | left | today・tomorrow・xDay・xWhere・xTime・xBudget・xCat | ハブの残り予算 |
| `next_reminder` | R | next・when | today・tomorrow・xDay・xRemind | ハブの次のリマインダー |
| `next_event` | S | next | xDay・xPlan・xThing | ハブの次の予定 |
| `day_events` | S | today・tomorrow | xDay・xPlan | `DayDigest` |
| `rate_now` | X | now・much | tomorrow・xDay・xWhere・xRate（旅行の local・home でない通貨を名指した文も答えない） | ハブのレート（`usable` が偽なら時点つきで「確認が要る」） |
| `record_totals` | C | much | today・tomorrow・xDay・xWhere・xTime・xSpent（日ごとの合計は持っていない） | 記録の合計・分類別 |
| `shopping_left` | H | left・undone | xDay・xWhere・xTime・xShop | 未購入の数（旅行と日常を分けて） |
| `packing_left` | P | left・undone | xDay・xWhere・xTime・xPack | 済んでいない数 |
| `event_time` | 予定の一致が 1 件以上 | U2 の質問の種類「時刻・日付」 | − | 上のどれにも当たらない時だけ。予定の時刻 |
| `item_checked` | リストの一致が 1 件以上 | U2 の質問の種類「済み」 | − | 同上。チェックの状態 |

語の表（小文字・アクセントを外した形。`/` で区切る。S＝予定・B＝予算・H＝買い物・P＝持ち物・R＝リマインダー・X＝為替・C＝使った額）：

```text
[ja] S: 予定/スケジュール/日程  B: 予算  H: 買い物/買う物/買うもの/買ってない/未購入  P: 持ち物/荷物  R: リマインダー/次の通知  X: レート/ドルレート/ユーロレート/為替  C: 使った/支出/買い物の合計  today: 今日  tomorrow: 明日  next: 次の/次は  overlap: 重な/かぶって/被って  free: 空き時間/空いてる時間/空いている時間/予定が空いて  now: 今の/現在  left: 残り/あといくら/あと何  much: いくら  when: いつ/何時  undone: 買ってない/未購入/入れてない/まだの
[en] S: schedule/itinerary/plans/my events  B: budget  H: shopping/to buy/not bought/unbought  P: packing/to pack/packed/luggage  R: reminder/reminders  X: exchange rate/exchange rates/conversion rate  C: have i spent/i have spent/did i spend/i spent/we spent/did we spend/my spending/total spending  today: today  tomorrow: tomorrow  next: next  overlap: overlap/overlapping/conflict/clash  free: free time/gap in/gaps in/gaps between  now: now/current  left: is left/are left/have left/left to/budget left/remaining  much: how much/what is/what's  when: when/what time  undone: not bought/unbought/not packed
[ko] S: 일정/스케줄  B: 예산  H: 쇼핑/살 것/살것/안 산/안산  P: 짐/준비물  R: 알림/리마인더  X: 환율  C: 썼어/지출/쓴 돈  today: 오늘  tomorrow: 내일  next: 다음  overlap: 겹치/겹쳐  free: 빈 시간/비는 시간/여유 시간  now: 지금/현재  left: 남은/남았  much: 얼마  when: 언제/몇 시/몇시  undone: 안 산/안산/안 챙긴
[zh-Hans] S: 日程/行程/安排  B: 预算  H: 购物/要买/没买/未购买  P: 行李/携带物品  R: 提醒  X: 汇率  C: 花了/支出  today: 今天  tomorrow: 明天  next: 下一个/接下来  overlap: 重叠/冲突  free: 空闲时间/有空闲吗/空档  now: 现在/当前  left: 还剩/剩余/剩下/剩多少  much: 多少  when: 几点/什么时候  undone: 没买/未购买/没带
[zh-Hant] S: 日程/行程/安排  B: 預算  H: 購物/要買/沒買/未購買  P: 行李/攜帶物品  R: 提醒  X: 匯率  C: 花了/支出  today: 今天  tomorrow: 明天  next: 下一個/接下來  overlap: 重疊/衝突  free: 空閒時間/有空閒嗎/空檔  now: 現在/目前  left: 還剩/剩餘/剩下/剩多少  much: 多少  when: 幾點/什麼時候/何時  undone: 沒買/未購買/沒帶
[th] S: กำหนดการ/แผนการ/แผนเที่ยว/ตาราง  B: งบ  H: ช้อปปิ้ง/ของที่ต้องซื้อ/ยังไม่ได้ซื้อ/ยังไม่ซื้อ  P: สัมภาระ/ของที่ต้องเอาไป  R: เตือน  X: เรท/อัตราแลกเปลี่ยน  C: ใช้ไป/ใช้จ่าย  today: วันนี้  tomorrow: พรุ่งนี้  next: ถัดไป/ต่อไป  overlap: ทับซ้อน/ชนกัน  free: เวลาว่าง  now: ตอนนี้/ปัจจุบัน  left: เหลือ  much: เท่าไหร่/เท่าไร  when: กี่โมง/เมื่อไหร่/เมื่อไร  undone: ยังไม่ได้ซื้อ/ยังไม่ซื้อ/ยังไม่ได้ใส่
[es] S: agenda/itinerario/mis planes/planes de/planes para/mis eventos  B: presupuesto  H: compras/comprar/sin comprar  P: equipaje/maleta  R: recordatorio/recordatorios  X: tipo de cambio/tasa de cambio  C: he gastado/hemos gastado/gaste/mis gastos/gasto total  today: hoy  tomorrow: manana  next: siguiente/proximo/proxima  overlap: solapan/solapa/coinciden  free: tiempo libre/hueco en mi agenda/huecos en mi agenda  now: actual/ahora  left: queda/quedan/restante/falta/faltan  much: cuanto/cuanta/cual es  when: cuando/a que hora/que hora  undone: sin comprar/no comprado
[fr] S: programme/itineraire/planning/mes evenements  B: budget  H: achats/courses/acheter/pas achete  P: valise/bagages/affaires  R: rappel/rappels  X: taux de change  C: j'ai depense/depense au total/mes depenses/depenses/avons depense  today: aujourd'hui/aujourd’hui  tomorrow: demain  next: prochain/prochaine  overlap: chevauchent/chevauche/conflit  free: temps libre/creneau libre  now: actuel/maintenant  left: reste/restant/restent  much: combien/quel est  when: quand/a quelle heure/quelle heure  undone: pas achete/non achete
[de] S: termin/termine/zeitplan/reiseplan/programm  B: budget  H: einkaufen/einkaufsliste/kaufen/nicht gekauft  P: gepack/packliste/packen  R: erinnerung/erinnerungen  X: wechselkurs/umrechnungskurs  C: ausgegeben/ausgaben  today: heute  tomorrow: morgen  next: nachste/nachster/nachstes/nachsten  overlap: uberschneiden/uberschneidung/uberschneidungen  free: freie zeit/zeitlucke/zeitlucken  now: aktuell/aktuelle/jetzt  left: ubrig/verbleibend/fehlt  much: wie viel/wieviel/wie ist  when: wann/um wie viel uhr  undone: muss ich noch/noch zu kaufen/nicht gekauft
[pt] S: programacao/roteiro/agenda/meus eventos  B: orcamento  H: compras/comprar/nao comprei  P: bagagem/mala  R: lembrete/lembretes  X: cotacao/taxa de cambio/cambio atual  C: gastei/gastamos/meus gastos/gasto total  today: hoje  tomorrow: amanha  next: proximo/proxima  overlap: sobrepoem/sobreposicao/conflito  free: tempo livre/horario livre  now: atual/agora  left: resta/restam/restante/falta/faltam/sobrou  much: quanto/quanta/qual e  when: quando/que horas/a que horas  undone: nao comprado/nao comprei
[id] S: jadwal/acara saya/rencana perjalanan  B: anggaran  H: belanja/dibeli/beli  P: barang bawaan/bawaan/koper  R: pengingat  X: kurs/nilai tukar  C: pengeluaran/dihabiskan  today: hari ini  tomorrow: besok  next: berikutnya/selanjutnya  overlap: bentrok/tumpang tindih  free: waktu luang/waktu kosong  now: sekarang/saat ini  left: sisa/tersisa  much: berapa  when: kapan/jam berapa/pukul berapa  undone: belum dibeli/belum dikemas
[vi] S: lịch trình/kế hoạch  B: ngân sách  H: mua sắm/cần mua/chưa mua  P: hành lý/đồ mang theo  R: nhắc nhở/lời nhắc  X: tỷ giá/tỉ giá  C: đã tiêu/chi tiêu  today: hôm nay  tomorrow: ngày mai  next: tiếp theo  overlap: trùng nhau/trùng giờ  free: thời gian trống/giờ trống  now: hiện tại/bây giờ  left: còn lại/còn bao nhiêu  much: bao nhiêu  when: mấy giờ/khi nào/bao giờ  undone: chưa mua
[it] S: programma/itinerario/appuntamento/appuntamenti/miei eventi/eventi che si sovrappongono  B: budget  H: acquisti/comprare/non comprato  P: valigia/bagaglio/bagagli  R: promemoria  X: tasso di cambio  C: ho speso/abbiamo speso/mie spese/spesa totale  today: oggi  tomorrow: domani  next: prossimo/prossima  overlap: sovrappongono/sovrapposizione/conflitto  free: tempo libero  now: attuale/adesso  left: rimane/rimasto/rimangono/manca/mancano/resta  much: quanto/quanta/qual e  when: quando/a che ora/che ora  undone: non comprato/da comprare
```

除く語の表（xDay＝今日・明日・次 で答えられない日や期間、xWhere＝場所を聞く文、xTime＝お金でも個数でもない量、xPlan＝自分の予定でない物、**xOther＝ほかの旅行・何日目・何年（全部の規則）**、xThing＝便やホテルなど種類を指した「次」（`next_event`）、xCat＝分類の名前（`budget_left`。今の辞書の分類名を含む）、ほかは規則ごと）：

```text
[ja] xDay: 明後日/あさって/明々後日/しあさって/昨日/一昨日/おととい/週/曜/先月/今月/来月/前回/前の旅行  xWhere: どこ  xTime: 時間/何日/ギガ/データ  xPlan: 電車/列車/バス/フェリー/スケジュール帳  xRate: ホテル/部屋/手数料  xSpent: 使ったら  xShop: お金/いくら  xPack: 預/重さ/重量/キロ/届  xOther: 次の旅行/日目/日間/去年/昨年/来年  xThing: フライト/飛行機/便/ホテル  xCat: 食費/食事/飲食/お土産/土産/衣類/服/交通/娯楽/宿泊費/ホテル代
[en] xDay: day after/yesterday/week/weeks/weekend/month/last/previous/monday/tuesday/wednesday/thursday/friday/saturday/sunday  xWhere: where  xTime: time/hours/minutes/days/data  xPlan: train/bus/ferry/metro/subway/shuttle/museum/theater/theatre  xRate: hotel/room/fee  xSpent: should  xShop: money/cash/how much/turn left/left of/on the left/mall  xPack: left luggage/turn left/left of/on the left/weight/allowance/check in/how much  xOther: next trip/first day/second day/third day/last year/next year  xThing: flight/hotel/restaurant  xCat: food/meal/meals/dining/souvenir/souvenirs/gift/gifts/clothing/clothes/transport/transportation/entertainment
[ko] xDay: 모레/어제/그제/그저께/주말/다음 주/다음주/이번 주/이번주/지난/요일/다음 달/이번 달  xWhere: 어디/곳  xTime: 시간/며칠/데이터  xPlan: 기차/버스/지하철/열차/박물관  xRate: 호텔/수수료/우대  xSpent: 쓰면  xShop: 돈/얼마  xPack: 맡기/맡길/보관/부치/부칠/무게/짐작  xOther: 다음 여행/째 날/일간/작년/내년  xThing: 비행기/항공/호텔  xCat: 식사/식비/기념품/선물/의류/옷/교통/오락
[zh-Hans] xDay: 后天/昨天/前天/周/星期/礼拜/上次/上个/下个月/这个月  xWhere: 哪里/哪儿/在哪  xTime: 时间/小时/分钟/几天/多少天/流量  xPlan: 火车/公交/地铁/巴士/博物馆/怎么/如何  xRate: 酒店/房/手续费  xSpent: 应该  xShop: 钱/多少/购物袋  xPack: 寄存/托运/重量/公斤/额度/位置  xOther: 下一个旅行/下次旅行/第一天/第二天/第三天/去年/明年  xThing: 航班/飞机/酒店  xCat: 餐饮/餐费/伙食/吃饭/纪念品/特产/服装/衣服/交通/娱乐
[zh-Hant] xDay: 後天/昨天/前天/週/周/星期/禮拜/上次/上個/下個月/這個月  xWhere: 哪裡/哪裏/哪兒/在哪  xTime: 時間/小時/分鐘/幾天/多少天/流量  xPlan: 火車/公車/捷運/地鐵/巴士/博物館/怎麼/如何  xRate: 飯店/酒店/房/手續費  xSpent: 應該  xShop: 錢/多少/購物袋  xPack: 寄存/託運/托運/重量/公斤/額度/位置  xOther: 下一個旅行/下次旅行/第一天/第二天/第三天/去年/明年  xThing: 航班/飛機/飯店/酒店  xCat: 餐飲/餐費/伙食/吃飯/伴手禮/紀念品/服飾/衣服/交通/娛樂
[th] xDay: มะรืน/เมื่อวาน/สัปดาห์/อาทิตย์/เดือน/ครั้งก่อน/วันจันทร์/วันอังคาร/วันพุธ/วันพฤหัส/วันศุกร์/วันเสาร์  xWhere: ที่ไหน/ตรงไหน  xTime: เวลา/ชั่วโมง/นาที/กี่วัน/เน็ต  xPlan: แผนที่/รถไฟ/รถเมล์/รถบัส/เรือ/พิพิธภัณฑ์  xRate: เรทติ้ง/ห้อง/โรงแรม/ค่าธรรมเนียม  xBudget: สงบ  xSpent: ควร  xShop: เงิน/เท่าไหร่/เท่าไร  xPack: โหลด/น้ำหนัก/ฝาก  xOther: ทริปถัดไป/ทริปหน้า/วันที่/ปีที่แล้ว/ปีหน้า  xThing: เที่ยวบิน/โรงแรม  xCat: อาหาร/ของฝาก/เสื้อผ้า/การเดินทาง/ค่าเดินทาง/ความบันเทิง
[es] xDay: pasado manana/la manana/esta manana/cada manana/ayer/anteayer/semana/mes/lunes/martes/miercoles/jueves/viernes/sabado/domingo/ultimo viaje/viaje anterior  xWhere: donde  xTime: tiempo/horas/minutos/dias/datos  xPlan: tren/autobus/metro/ferry/museo/teatro/cultural  xRate: hotel/habitacion/comision  xSpent: deberia  xShop: dinero/cuanto  xPack: falta mi/falta una/falta la/peso/facturar  xOther: proximo viaje/primer dia/segundo dia/tercer dia/ano pasado  xThing: vuelo/hotel/restaurante  xCat: comida/comidas/recuerdos/regalos/ropa/transporte/ocio
[fr] xDay: apres-demain/apres demain/hier/avant-hier/semaine/week-end/weekend/mois/dernier/precedent/lundi/mardi/mercredi/jeudi/vendredi/samedi/dimanche  xWhere: ou est/ou sont/ou puis-je/ou acheter/ou se trouve  xTime: temps/heures/minutes/jours/donnees  xPlan: train/bus/metro/ferry/musee/theatre/cinema/tele/tv  xRate: hotel/chambre/tva/commission  xSpent: devrais  xShop: argent/combien  xPack: poids/enregistrer/consigne/combien  xRemind: vaccin  xOther: prochain voyage/premier jour/deuxieme jour/troisieme jour/annee derniere  xThing: vol/hotel/restaurant  xCat: repas/nourriture/souvenir/souvenirs/cadeau/cadeaux/vetements/transport/transports/loisirs
[de] xDay: ubermorgen/am morgen/heute morgen/jeden morgen/gestern/vorgestern/morgen fruh/woche/wochenende/monat/letzte/letzten/montag/dienstag/mittwoch/donnerstag/freitag/samstag/sonntag  xWhere: wo  xTime: zeit/stunden/minuten/tage/daten  xPlan: zug/bus/fahre/u-bahn/museum/theater/kino/konzert  xRate: hotel/zimmer/gebuhr  xSpent: sollte  xShop: geld/wie viel/wieviel  xPack: gepack fehlt/koffer fehlt/gewicht/aufgeben/wie viel  xOther: nachste reise/nachsten reise/ersten tag/zweiten tag/dritten tag/letztes jahr  xThing: flug/hotel/restaurant  xCat: essen/souvenir/souvenirs/geschenke/kleidung/transport/unterhaltung
[pt] xDay: depois de amanha/ontem/anteontem/semana/mes/passada/passado/anterior/segunda/terca/quarta/quinta/sexta/sabado/domingo  xWhere: onde  xTime: tempo/horas/minutos/dias/dados  xPlan: trem/onibus/metro/ferry/museu/teatro/cultural  xRate: hotel/quarto/taxa de servico  xSpent: deveria  xShop: dinheiro/quanto  xPack: falta minha/falta a mala/falta uma/peso/despachar  xOther: proxima viagem/primeiro dia/segundo dia/terceiro dia/ano passado  xThing: voo/hotel/restaurante  xCat: refeicao/refeicoes/comida/alimentacao/lembrancas/presentes/roupa/roupas/transporte/lazer
[id] xDay: lusa/kemarin/minggu/akhir pekan/bulan/lalu/sebelumnya/senin/selasa/rabu/kamis/jumat/sabtu  xWhere: di mana/dimana/mana  xTime: waktu/jam/menit/lama/kuota/data  xPlan: kereta/bus/feri/museum/bioskop  xRate: hotel/kamar/biaya  xSpent: sebaiknya  xShop: uang/berapa  xPack: berat/bagasi/titip/berapa  xOther: perjalanan berikutnya/hari pertama/hari kedua/hari ketiga/tahun lalu  xThing: penerbangan/hotel/restoran  xCat: makanan/makan/oleh-oleh/pakaian/baju/transportasi/hiburan
[vi] xDay: ngày kia/ngày mốt/hôm qua/hôm kia/tuần/tháng/lần trước/chuyến trước/thứ hai/thứ ba/thứ tư/thứ năm/thứ sáu/thứ bảy/chủ nhật  xWhere: đâu  xTime: thời gian/tiếng/phút/mấy ngày/dữ liệu  xPlan: tàu/xe buýt/phà/bảo tàng  xRate: khách sạn/phòng/phí  xSpent: nên  xShop: tiền/bao nhiêu/trời  xPack: ký gửi/cân nặng/gửi/bao nhiêu  xOther: chuyến đi tiếp theo/ngày thứ/năm ngoái/năm sau  xThing: chuyến bay/khách sạn  xCat: ăn uống/đồ ăn/quà/quần áo/di chuyển/đi lại/giải trí
[it] xDay: dopodomani/dopo domani/ieri/altro ieri/settimana/fine settimana/mese/scorso/scorsa/precedente/lunedi/martedi/mercoledi/giovedi/venerdi/sabato/domenica  xWhere: dove  xTime: tempo/ore/minuti/giorni/dati  xPlan: treno/autobus/metro/traghetto/museo/teatro/cinema  xRate: hotel/camera/commissione  xSpent: dovrei  xShop: soldi/quanto  xPack: manca la/manca una/manca il/peso/imbarcare  xOther: prossimo viaggio/primo giorno/secondo giorno/terzo giorno/anno scorso  xThing: volo/hotel/ristorante  xCat: pasto/pasti/cibo/souvenir/regali/abiti/vestiti/trasporto/trasporti/intrattenimento
```

- **数字を含む文は、どの規則にも当てない**（「3 日目」「100 ユーロ」の条件を規則は読めない）。`event_time`・`item_checked` は別（検索が当たった行で答える）
- **es の mañana・de の morgen は「明日」として入れ、朝の言い方を xDay で除く**（por la mañana・esta mañana・am Morgen・heute Morgen・morgen früh）。「mañana por la mañana」（明日の朝）も当てない側へ倒れる
- 比べ方：英字の語は語の境目を見る。ほかは部分一致。**カタカナで始まる・終わる語は、前・後ろがカタカナなら当てない**（チョコ**レート**・**スケジュール**アプリ）。対象と聞き方が同じ字に重なってもよい（「買ってない」）
- アクセントは外して比べる。**vi だけは、文に印があれば印ごと比べる**（mua＝買う・mưa＝雨・mùa＝季節）。印の無い文は外して比べる
- 書き方：**正規表現リテラルの `.source`**（日本語の直書きの検査に数えられない。画面に出る文は置かない）
- 試作（scratchpad の台本。`normalizeForSearch` は実物）：13 言語 × 10 規則の問い 130 件と、当たるのが正しい文 29 件が期待の規則に当たり、紛らわしい文 181 件がどれも当たらない（実装前の試作の数。台本の文は残っていない）。文は AI の作文で、**母語話者の確認は無い**（GX-17 と同じ扱い）
- 独立検品の後の測り（`matchRule`・検品者の文）：当たるべき文 260／260、条件が違う問い 78 は規則の語で 65 件、残り 13 件（ドルのレート）は通貨の見分けで答えない、普通の質問 208 はどれも当たらない。依頼・相談の文（「今日の予定を立てて」など）は 143 件中 116 件・別の 65 件中 58 件が規則に当たる（端末の答え＋`escalate` になる。依頼の語は足さない＝新しい言い方に効かないと測れている）
- 通貨の見分け（`mentionedCurrencies`）：**紛れない言い方だけを見る**（見落としは害が小さい＝画面は通貨の組を必ず出す。答えが消える方を先に無くす）。通貨コード・記号と、**画面の言語と英語の分**の通貨名（今の辞書 `currency.name.<CODE>`）と呼び方の表。ベトナム語は文に印があれば印ごと比べる。単独で紛れる語（フラン・元・ランド・ドン・リラ・won・livre・franc・franco・rand・엔・랜드・프랑・yên・bảng・dong・del real・do real・du réal）は数えず、複合の形（スイスフラン・人民元・korean won・livre sterling・엔화・스위스 프랑・yên nhật・bảng anh）だけ数える。中国語は 2 字以上の名前（日元・美元・港币・台幣 など）だけ。カタカナの呼び方は後ろがカタカナなら数えない（ドルトムント。「ドルレート」は数える）。ベトナム語の画面の印なしの文では yen・do la を数えない
- 試験の合格の条件：上の全部の文・検索の正本の 4 例 × 13 言語・普通の質問文を各言語 3 つ以上（U2）

### 3-6. 間違えた時の損

どれも費用は 0。要らないのに AI を提案した＝ボタンが 1 つ余計に出るだけ。要るのに端末の答えで止まった＝`escalate` を 1 回押す。端末の答えが間違い（別の予定の時刻など）＝利用者が誤解し得るので、答えに**元の行と日付を必ず付け**、押すと開ける。1 件に決まらない時は一覧で見せ、1 つを選ばない。

**画面（S2）への申し送り**：答えに見出し（「登録済みの今日の予定」「この旅行の全体」と旅行名〈`tripId`〉など）を付け、AI の提案を答えと同じ目立ち方で並べる（依頼・相談の文にも端末の答えが出るので、提案が埋もれないように）。`UndecidedRoute.history` が null でない時は「記録のメモはまだ読めていない」を添える。リマインダーと予定の答えは、必ず題を出す。

### 3-7. プラン・圏外・停止中

| 状態 | 検索の欄 | 相談の欄 | 用途のボタン |
|---|---|---|---|
| 無料版・Pro（データなし） | 案内だけ（今と同じ） | 出さない | 出さない |
| Pro+ | 第 1・2 層 | 全部 | 全部 |
| 契約が切れてデータあり（閲覧のみ） | 第 1・2 層（今と同じ） | 出さない（UX-01 §6-2 の案） | 出さない |
| 公開フラグ偽 | 出さない | 出さない | 出さない |
| 圏外・中継が停止・地域の外 | 使える | 第 1・2 層。提案は理由つき | 端末で終わる用途は使える |
| Pro+ のデータが読めない（`blocked`）・**削除の途中**（`deleteIncomplete`） | 案内（今と同じ） | 出さない | 出さない |
| **保存の結果が不明**（`saveUnknown`） | 使える（今の知らせ） | 「無い」「0 件」になる答えは `unreadable` にする | 使える |
| AI の 1 回分の数が未定（`units` が null） | 使える | 第 1・2 層。提案は停止中（`unavailable`） | 端末で終わる用途は使える |

### 3-8. 記録に残す物

`{ 月, 入口, 層(1〜4), 規則か用途の id, 結果 } → 件数` だけ。形は `{ "YYYY-MM": { "入口|層|id|結果": 件数 } }`（入口＝`search`・`consult`・`button`。id が無い時は `none`）。結果は `answered`（端末で答えた）・`empty`（0 件・未登録）・`offered`（AI を提案した）・`sent`（利用者が押して送った）。**第 4 層を使った数は `sent` だけで数える**。

数える組：第 3・4 層＝用途の id で `offered`・`sent`／第 1 層＝`none` で `answered`・`empty`／第 2 層＝規則の id（ボタンは端末で終わる用途の id も）で `answered`・`empty`／検索の欄は第 2 層まで（規則は `event_time`・`item_checked`）／ボタンは第 1・3 層を通らない。ほかの組は数えない。

- 入れない：打った文・結果・旅行の id・時刻。端末の外へ送らない
- 数える時：相談は 1 回の送信、ボタンは 1 押し、検索は画面を離れた時か行を開いた時に 1 回（打つたびに数えない）
- 置き場：kv の 1 キー（案 `ask_route_counts_v1`）。今月と前の月だけ。壊れていれば 0 から。完全削除の登録簿〔HD〕`src/lib/hard-delete/storage-registry-core.ts:48`・`STORAGE_CODE_FILES`（`:118`）に行が要るので、集計の関数（U4）と保存（W3）を分けた

## 4. PP-01：旅行ハブの値（U1・U8）

### 4-1. 作り

- 純粋関数：全プランの部分 `buildTripHubBase`・Pro+ の部分 `buildTripHubPlus`・ある日の要約 `buildDayDigest`・行き先の表 `hubDestinations`。UX-01 の案 A・B・C のどれでも、必要な方だけを呼べる
- 読むだけ。使用中の旅行を選ばない・為替を取りに行かない・保存しない。文・色・並びは返さない。U1 は実装中（§4-3 の型は 2026-12-23 の途中の実物に合わせた）。この先に食い違ったら、U1 の検品で決めた形が正

### 4-2. 値の一覧

| 値 | 出どころと計算 | 無い時・終了した旅行 |
|---|---|---|
| 旅行名・期間・終了の印 | `trips`・`isEndedTrip`（`P/trip-names-core.ts:35`） | 日付なし → `null` |
| 時期 | 期間と「今日」。両方あれば前・中・後。**開始日だけ**＝開始前は `before`、後は `during`。**終了日だけ**＝終了日を過ぎたら `after`、それまでは `unknown` | 日付なし → `unknown` |
| 国・地域 | H-PP02（§4-5） | `null`（項目を出さない） |
| 今日 | `tripTimeZone` → `todayInTimeZone`（`P/schedule-nav-core.ts:150`・`:165`） | **終了した旅行に今日は無い**（予定の画面と同じ・`src/app/proplus/schedule.tsx:96`）：`today` と次の予定は `null`・今日の予定と続いている予定は空 |
| 今日の予定・その中の終日 | 開始日が今日（終日が先）。終日は次の予定に出さず、`todayAllDay` でも返す | 0 件 |
| 続いている予定 | 開始日 < 今日 ≦ 終わりの日（G9）。件数に混ぜない | 0 件 |
| 次の予定 | 時刻つきで、開始が今より後の最初の 1 件 | `null` |
| 重なり | `findOverlaps`（この旅行の分だけ渡す） | 0 組。終了しても出す |
| 次のリマインダー | **`buildNextRingsView` の結果をそのまま**（`P/reminders-screen-core.ts:393`。14 日・50 件の窓）。契約切れは `ringsOff`・終了した旅行は `ended` | 終了した旅行の一覧が未読なら `loading` |
| リマインダー・予定・メモ・スポットの数 | 生きている行・この旅行 | 0 |
| 持ち物 | 済み／全部。時期（出発前・帰国前）ごとも | 0 |
| 買い物リスト | **この旅行の分**と**日常の分**を分けて返す | 0 |
| 資料の数 | 種類ごと（画像・PDF・ファイル・URL） | 0 |
| 記録の数と金額（候補・購入済み） | `getBudgetTotalsForTrip`。**予算が未設定でも金額を返す**（終了した旅行の「使った額」・`src/app/trip-list.tsx:200`） | 0 |
| 分類別の合計・未分類の数 | U8 の新しい SELECT → `summarizePeriodSpending`（`src/utils/analytics-core.ts:118`）→ `aggregateByCategory` → **`categoryTotalsFromMinor`**（`:193`。抜けると小数の通貨で桁がずれる） | 0 |
| 残り予算 | `computeBudgetStatsFromTotals`（`src/utils/budget-core.ts:173`）に **`budgetUnitsForHome`** を渡す。超過は今の仕様どおり 0 | 予算 0 以下 → `none` |
| レート | `resolveTripRate`（`src/lib/fx/trip-rate-core.ts:112`）。**今使える値 `usable` と、保存されている値 `storedRate` を分ける**。`usable` が偽の時は `storedRate` で換算しない | 国内・値なし → `none`（0 を返さない） |

- レートの `staleConfirmed` は、呼ぶ側が旅行ごとの確認の状態（メモリだけ）を渡す。ハブは確かめる操作を持たない。**終了した旅行も、古ければ `usable: false`**。保存の値 `storedRate`・日付・出所は出す
- ウィジェットの買い物は「旅行の分＋日常の分」の合計（`P/proplus-projection-core.ts:206-207`）。ハブは分けるので、足すかは S1 で決める
- `useTripRecords` は 500 件で切れるので使わない（`src/hooks/use-trip-records.ts:12`）。「買い物の記録」と「買い物リスト」は 1 つの数に足さない

### 4-3. 型（新 `P/trip-hub-core.ts`）

```ts
type HubPart<T> = { state: 'loading' } | { state: 'failed' } | { state: 'none' } | { state: 'ready'; value: T };
type TripHubBase = { kind: 'no_trip' } | { kind: 'loading' } | { kind: 'missing' } | { kind: 'failed' } | {
  kind: 'trip';
  trip: { id: number; name: string; startDate: string | null; endDate: string | null; ended: boolean; inUse: boolean; recordable: boolean };
  phase: 'before' | 'during' | 'after' | 'unknown';
  budget: HubPart<{ budget: number; purchased: number; candidate: number; remaining: number; currency: string }>;
  records: HubPart<{ purchasedCount: number; candidateCount: number; purchasedTotal: number; candidateTotal: number; currency: string }>;
  rate: { state: 'none'; reason: 'domestic' | 'unset' | 'notFetched' } | { state: 'ready'; value: { usable: boolean; storedRate: number; local: string; home: string; mode: 'manual' | 'auto';
    date: string | null; fetchedAt: string | null; provider: FxProvider | null; staleness: FxStaleness | null } };
  region: readonly string[] | null;
};
type TripHubPlus =
  | { kind: 'hidden' } | { kind: 'loading' } | { kind: 'upsell' } | { kind: 'blocked'; reason: ProPlusBlockedReason | 'deleteIncomplete' }
  | { kind: 'missing' } | { kind: 'failed' } | { kind: 'no_trip'; dailyShoppingUnchecked: number; dailyShoppingTotal: number; notice: 'saveUnknown' | null }
  | { kind: 'ready'; editable: boolean; notice: 'saveUnknown' | null; today: { date: string; tz: string } | null; sections: HubSections };  // today の null＝終了した旅行
type HubSections = {
  todayEvents: readonly string[]; todayAllDay: readonly string[]; continuing: readonly string[];  // 予定の id。todayAllDay は todayEvents の中の終日
  nextEvent: { id: string; startsAt: string } | null;                        // 終了した旅行では、上の 3 つは空・これは null
  overlaps: readonly HubOverlap[]; events: number;                            // HubOverlap = { ids: [string, string]; spanning: 'none' | 'one' | 'both' }
  nextReminder: { state: 'loading' | 'failed' | 'none' | 'ringsOff' | 'ended' } | { state: 'ready'; value: { id: string; fireAt: string } }; reminders: number;
  packing: HubCount & { byPhase: Record<PackingPhase | 'none', HubCount> };  // HubCount = { checked, total }
  shopping: { trip: HubUnchecked; daily: HubUnchecked };                     // HubUnchecked = { unchecked, total }
  notes: number; places: number; attachments: Record<AttachmentKind, number>;
};
type DayDigest = {
  date: string; tz: string; events: readonly string[]; continuing: readonly string[]; overlaps: readonly HubOverlap[];
  spanning: readonly string[];                                              // 空き時間の計算から外した、日をまたぐ長い予定
  gaps: readonly { afterId: string; beforeId: string; minutes: number; endAssumed: boolean }[];
  reminders: { state: 'loading' | 'failed' | 'none' | 'ringsOff' | 'ended' } | { state: 'ready'; value: readonly { id: string; fireAt: string }[] };
};
// 入力は buildTripHubPlus と同じ + 日付（同じ門を通す）。ready 以外の状態は TripHubPlus と同じ
function buildDayDigest(i: HubPlusInput & { date: string }): Exclude<TripHubPlus, { kind: 'ready' }> | { kind: 'invalid_date' } | { kind: 'ready'; ended: boolean; digest: DayDigest };
```

- **空き時間は「それまでの一番遅い終わり」（前の日から続く時刻つきの予定を含む）から次の始まりまで**。隣どうしで測ると、9〜17 時・10〜11 時・18 時で 11→18 時を空きと返す。`afterId` は一番遅い終わりを持つ予定。終わりが無い予定が決めた時は `endAssumed: true`（60 分の仮・`P/trip-events-core.ts:189`）
- 「今日」は呼ぶ側が 1 回だけ決め、Base（時期）と Plus（今日の予定）の両方へ渡す。明日はその日付 + 1 日
- 終了した旅行の一覧が読めない間は `loading`・`failed` を渡す（空の集合で代えない・`P/reminders-screen-core.ts:374`）

**行き先の表**（正本 PP-01 の全要素に 1 つ以上の行き先がある事を試験で固定する）：

| 要素 | 行き先 |
|---|---|
| 旅行名・国／地域・期間 | `/trip-edit`（引数は `id`） |
| 日付別スケジュール・リマインダー・メモ・スポットと旅行マップ | `/proplus/schedule`・`/proplus/reminders`・`/proplus/notes`・`/proplus/map`（`tripId`） |
| 持ち物リスト／買い物リスト | `/proplus/lists`（`kind`＝`packing`／`shopping`・`scope`＝`trip`・`tripId`。形は `P/lists-screen-core.ts:707`） |
| 予約資料・写真／PDF・関連 URL | `/proplus/attachments`（`tripId`） |
| 買い物記録 | `/trip-records`（**引数は `id`**・`src/app/trip-records.tsx:65`） |

元の表 `PROPLUS_ROWS`（`src/lib/trip-records-entry-core.ts:42`）は export されていない。要る分を自分で持ち、`tripRecordsEntry` の結果と食い違わない事を試験で見る（export を足すのは可。動きは変えない）。

### 4-4. 状態ごとの動き

| 状態 | 動き |
|---|---|
| 旅行が 0 件・使用中が無い | `no_trip`。今の案内（`P/no-trip-guide-core.ts:44`）へ。日常の買い物の数だけ返す。**旅行を勝手に選ばない** |
| 終了した旅行 | 今日に関わる値は無し（§4-2）。ほかの値は出す |
| 使用中でない旅行 | 同じ値。`inUse: false`。使用中の旅行の値で埋めない |
| 旅行が消えた（完全削除など） | `missing`。0 件のハブに見せない |
| 契約が切れた | データあり＝`ready`・`editable: false`・次のリマインダーは `ringsOff`。データなし・無料・Pro＝`upsell`。全プランの部分は今までどおり |
| 読み込み中 | **権限より先に見る**（`P/search-screen-core.ts:47` と同じ順） |
| Pro+ のデータが読めない | `blocked`。0 件と見せない。全プランの部分は出す |
| DB の読み取りの失敗 | その部分だけ `failed` |
| 無料版で記録中でない旅行 | `recordable: false`（`src/config/limits.ts:69` の判定を渡す。数値は触らない） |

### 4-5. 国・地域（H-PP02）

Human に聞くのは「**入力してもらうか・1 つか複数か**」（推奨：任意・複数）。置き場は AI の推奨で進める。

- **c kv（推奨）**：旅行 id → 国コードの一覧。DB も JSON も変えない・現地の言語の設定（`src/lib/trip-local-language-core.ts:23`）と同じ形・全プランで使える。完全削除で 1 行消す手順と登録簿の行が要る
- a DB の列＝**DB の変更**（保護領域）／b Pro+ の JSON の任意の欄＝無料・Pro で使えない／d 保存せず毎回選ぶ＝PP-01 の「国／地域」を満たさない

通貨・時刻帯からの推測は**候補を出すまで**。決まるまで、R09-2 は「相談の欄に書いた行き先」と時刻帯の名前で動く。

### 4-6. 実データの読み取り（U8・新 `src/hooks/use-trip-hub.ts`・`.native.ts`）

`getTripById`・`getBudgetTotalsForTrip` を開いた時に読む。分類別の合計は聞かれた時だけ（新 `src/db/queries/trip-category-totals.ts`・SELECT だけ・件数の上限なし）。結果に旅行 id を付け、**切り替えた後に届いた前の旅行の結果を捨てる**（`P/opened-trip-core.ts:146` と同じ型）。Web は `localStorage` の行から（`src/utils/trip-stats.ts:97` と同じ道。ただし壊れた保存は空にせず `failed`）。読み直しは画面のフォーカスで足りる。

U8 の実物：`useTripHub(tripId, { categories? })`（共通は `use-trip-hub-shared.ts`）→ `{ base, plus, categories, access, dayDigest(date) }`。`tripId` は呼ぶ側が決める（`null`＝旅行なし・`undefined`＝まだ決まらない→`loading`）。`categories`＝`idle`（聞かれていない）・`locked`（無料の時と `SHOW_PRO` が偽の時。分析の画面と同じ Pro の境目）・`none`（旅行なし・消えた）・`loading`・`failed`・`ready`（`CategoryTotal` = `{ id, total, count, share }`・購入済みだけ）。Pro+ のデータは store を読むだけ（`load` を呼ばない。読めなかった時の読み直しは画面の `useProPlusData`）。

- 使用中の旅行が決まるまで、呼ぶ側は `tripId` に `undefined` を渡す（`null` は「旅行なし」）。正の安全な整数でない値は `missing`。経路の引数の形の違いは、呼ぶ側が先に扱う
- 一度読めた後の読み直しの失敗も `failed`（前の値を残さない）。旅行の行と記録の合計は、両方が終わってから 1 回で入れる
- 「分析の画面と同じ」は数え方（購入済み・丸め・通貨）の事。期間は違う（分析は選んだ期間・ハブは旅行の全部）
- `TripCategoryTotals` は `tripId` を持つ（§3 の相談の入力 `{ tripId, rows }` へそのまま渡せる）。Web で同じ id の行が 2 つある時は後の行

## 5. PP-09：相談

### 5-1. 用途の表

| 用途 | 終わる所 | AI へ送る区画（§5-4） | 答えから作れる操作 |
|---|---|---|---|
| 持ち物の不足候補 `packing_missing` | AI | trip・events・items（持ち物だけ） | `add_item` |
| 渡航先に応じた持ち物 `packing_destination` | AI | 同上＋question（行き先。任意） | `add_item` |
| 明日の予定の要約・重なりや余裕の確認 | **端末**（`buildDayDigest`） | なし | − |
| スケジュールの改善案 `schedule_improve` | 指摘は端末。案は AI | trip・events | `move_event` |
| 旅行メモの整理 `note_tidy` | AI | **選んだメモ 1 件** | `add_note`（元は残す） |
| メモから予定の作成案 | **取り込み A の入口**をそのまま（同意も 2 回分も A のまま） | 選んだメモの本文 | 取り込みの確認の画面 |
| スポットと予定の関連付け `place_link` | 名前の一致は端末（`matchPlaces`）。残りだけ AI | events（場所の無い物）・places | `link_place`（空の時だけ） |
| 買い物記録の整理 `record_category` | 集計は端末。分類の候補は AI | records（未分類の**メモの 1 行目だけ**） | `set_category` |
| 簡易相談 `trip_question` | 端末の答え → 足りなければ AI | question・trip・events・items | なし（答えと、元の項目への行き先） |

- 「間に合わない」「持っていない」と断定しない（移動時間を知らない・登録が無いだけかもしれない）。**削除の操作は無い**
- **「旅程を一から作って」**：Human の決定は「主役にしない」で、断るかは未決（H-PP02）。設定 `assistant_new_trip` を `outline`（短い案を文だけで答える・操作の案は 0 件）か `guide`（外で作って貼り付ける道を案内する）で持ち、**未設定なら中継を開かない**。どちらでも断りにはしない

### 5-2. 流れ

1. 振り分け（§3）。端末で終われば答えを出す
2. AI が要る時：使う枠と**送る文字の全部**を見せる → 初回は同意 → 利用者が「送る」
3. 中継 → 答えの検査 → 文と提案の一覧 → 選ぶ・直す → 確認 → 1 回の保存 → 「取り消す」
4. 答えは保存しない（端末にも中継にも）。**枠を使った答えがある画面を離れる時は確認を出す**（H-X50 と同じ考え。S2 へ申し送り）

1 問 1 答（前の問いと答えを送らない）。続けて聞く時も、文脈はその時のデータから作り直す。

### 5-3. 上限の表（全部 候補・未実測）

**変える場所は 1 か所ずつ**：アプリ＝U0 の `ASSIST_LIMITS`、中継＝`src/ledger/config.mjs` の `assistant_limits`（同じ形・同じ名前の、**用途ごとの表**）。値の正は中継で、越えた要求は中継が断る。両方の試験が見本のファイル（§5-4）の `limits` と比べる。0 はその用途で使わない。

| 名前 | 基本 | 用途ごとに違う値 |
|---|---|---|
| `question_max_chars` | 0 | `packing_destination`・`trip_question`＝500 |
| `events_max` | 0 | `packing_*`・`schedule_improve`・`trip_question`＝30、**`place_link`＝20** |
| `items_max`／`places_max` | 0 | `packing_*`・`trip_question` の items＝40／`place_link` の places＝40 |
| `records_max` | 0 | **`record_category`＝20** |
| `proposals_max` | 10 | **`place_link`・`record_category`＝20**（送った行と同じ数。黙って落ちない）、`note_tidy`＝1、`trip_question`＝0 |
| `title_max_chars`／`reason_max_chars` | 80／80 | 題・場所・名前・記録の 1 行目・地域の 1 件／提案の理由 |
| `answer_max_chars` | 200 | `trip_question`＝600 |
| `note_max_chars`／`text_max_chars` | 0／0 | `note_tidy`＝900（長いメモは利用者が選んだ範囲だけ）／1,000 |
| `max_bytes`／`max_input_tokens`／`max_output_tokens` | 6,000／7,500／1,500 | `note_tidy`＝3,000／4,500／2,500 |
| `prompt_reserve_tokens`／`body_max_bytes` | 1,500／16,384 | 入力の上限 ＝ 取り置き ＋ `max_bytes` |
| `timeout_ms`／`deadline_ms`／`min_remaining_ms` | 25,000／27,000／10,000 | 旅程と同じ作り（〔中継〕`src/ledger/config.mjs:113-115`） |
| `units` | **`null`（未定。H-X09）** | `null` の間、中継は開かない。中継では上書きできる値 `assistant_units`（正の整数・全用途に同じ）を入れて決める |

- **バイトの数え方**（正は U0 の `assistBodyBytes`。中継は同じ式を書き、見本の `bytes` で比べる）：**`use` と `lang` だけを除く、全部の文字の値**の UTF-8 の合計（kind・list・category・日付・tz も含む）＋行（予定・リスト・スポット・記録）1 件につき 16（番号と真偽はこの中）。欄の名前と引用符は数えない
- **20 件の提案が出力 1,500 に収まる見積もり**（候補・未実測）：事業者には**その用途で使う欄だけ**を書かせ（`record_category`＝番号・分類・理由、`place_link`＝番号 2 つ・理由）、理由は 20 字までと指示する。1 件 約 45 × 20 ＋ 答え 200 字 約 250 ＝ **約 1,150**。全部の欄（10 個）と 80 字の理由を書かせると 1 件 約 150 で、約 3,250 になり**収まらない**
- 上限を超える時：下の順に入れ、**項目の単位で落とす**（バイトを合わせるために題を切らない）。落とした数を返す（日本語の題 12 字の予定 30 件と 6 字の持ち物 40 件で 5,290。題がもっと長ければ全部は入らない）。予定は今日以降の近い順 → 過ぎた物、リストは済んでいない物が先。順＝`packing_*`：items → events／`trip_question`：events → items／`place_link`：events と places を 1 件ずつ交互。問いとメモは落とさず、超えたら `too_long`

最悪の費用 ＝（入力 × $0.10 ＋ 出力 × $0.50）÷ 100 万 × 安全係数 1.3（単価の確認が古い時は 1.56）：

| | 入力／出力 | 最悪 | 古い時 | 文章翻訳 1 回（2,236／2,684 µUSD）に |
|---|---|---|---|---|
| 共通 | 7,500／1,500 | 1,950 | 2,340 | 収まる |
| `note_tidy` | 4,500／2,500 | 2,210 | 2,652 | 収まる |

「何回分」は**最悪の額が、数える回数 × 文章翻訳の最悪に収まる**ように選ぶ。この候補なら 1 回分でも成り立つ。本物の API では測っていない。

### 5-4. 約束のファイル（U0・新 `P/assist-contract-core.ts`）

型・上限・用途の表・数える関数だけ。import は型だけ。U4〜U7 はここから型を取り、互いを待たない。**正は実物のファイル**（下は 2026-12-23 の未 commit の実物に合わせた写し）。

```ts
export const ASSIST_USES = ['packing_missing', 'packing_destination', 'schedule_improve', 'note_tidy', 'place_link', 'record_category', 'trip_question'] as const;
export type AssistUse = (typeof ASSIST_USES)[number];
export type AssistListKind = 'packing' | 'shopping';
export type AssistRequestBody = {                  // 欄は全部必ず置く。無い文字は ''、使わない区画は []（note と trip は空の文字）
  use: AssistUse; lang: AppLanguage; question: string;
  trip: { start: string; end: string; tz: string; currency: string; regions: string[] };
  events: { n: number; title: string; kind: EventKind; start: string; end: string; all_day: boolean; tz: string; place: string }[];
  items: { n: number; list: AssistListKind; title: string; category: string; checked: boolean }[];  // 買い物の category は必ず ''（自由な文字なので送らない）
  places: { n: number; name: string }[];
  note: { title: string; body: string };
  records: { n: number; memo: string }[];
};
export type AssistProposalKind = 'add_item' | 'move_event' | 'add_note' | 'link_place' | 'set_category';
export type AssistProposal = { kind: AssistProposalKind; ref: number; ref2: number; title: string; date: string; start: string; end: string; category: string; text: string; reason: string };
export type AssistAnswerBody = { answer: string; refs: number[]; proposals: AssistProposal[]; quota: { text_remaining: number | null } };  // 200 の本文
// 端末の中だけの形（送らない）：AssistRef・AssistRefs（番号 → 元の項目）・EventTimes・AssistSection・PlaceMatch（U4 が作り U6 が使う）・
// AssistChange・AssistDraft（selected の既定は false）・AssistApplied（取り消しの元）。欄は実物を見る
export const ASSIST_PACKING_CATEGORIES = ['clothes', 'documents', 'electronics', 'toiletries', 'medicine', 'other'];     // add_item（'' も可）
export const ASSIST_RECORD_CATEGORIES = ['food', 'souvenir', 'clothing', 'transport', 'entertainment', 'other'];         // set_category
export const ASSIST_LIMITS: Readonly<Record<AssistUse, Readonly<AssistLimits>>>;   // AssistLimits＝§5-3 の名前がそのまま欄（number。units だけ number | null）
export type AssistNeed = 'question' | 'trip_dates' | 'regions' | 'events' | 'places' | 'note_body' | 'records';
export type AssistUseRule = {
  sections: readonly AssistSection[]; itemLists: readonly AssistListKind[]; eventRows: 'any' | 'without_place';
  needs: readonly (readonly AssistNeed[])[];       // 外は全部・内はどれか 1 つ。満たさなければ nothing_to_send
  ref: 'event' | 'record' | null; ref2: 'place' | null; proposals: readonly AssistProposalKind[];
  proposalCategories: readonly string[]; categoryMayBeEmpty: boolean;
};
export const ASSIST_USE_RULES: Readonly<Record<AssistUse, AssistUseRule>>;
export const ASSIST_ROW_BYTES = 16;
export function assistCharCount(s: string): number;                                // NFC の後のコードポイント
export function assistBodyBytes(body: AssistRequestBody): number;                  // §5-3 の数え方
```

分類の 2 つの一覧は、今のコード（`src/config/proplus-limits.ts:51`・`src/config/categories.ts:19`）と一致する事を試験で確かめる（違えばコードが正）。

用途ごとに許す物（`ASSIST_USE_RULES`。アプリと中継の両方が持つ）：

| 用途 | 中身があってよい区画 | 入れてよい行の条件 | 要る物 | `ref`／`ref2` | 提案・分類 |
|---|---|---|---|---|---|
| `packing_missing` | trip・events・items | items は**持ち物だけ** | 旅行の日程・予定・地域の**どれか** | 0／0 | `add_item`・持ち物の分類か空 |
| `packing_destination` | question・trip・events・items | 同上 | 問い・地域・予定のどれか | 0／0 | 同上 |
| `schedule_improve` | trip・events | − | 予定 | 予定／0 | `move_event` |
| `note_tidy` | note | 選んだ 1 件 | 本文 | 0／0 | `add_note` |
| `place_link` | events・places | events は**場所の無い物だけ** | 両方 | 予定／スポット | `link_place` |
| `record_category` | records | 未分類の物の 1 行目だけ（中継では確かめられない。送る側が守る） | 記録 | 記録／0 | `set_category`・記録の分類（空は不可） |
| `trip_question` | question・trip・events・items | items は両方のリスト | 問い | − | なし |

`add_item` は**持ち物リストに、時期（出発前・帰国前）なしで**入る。時刻帯と通貨だけでは「要る物」にならない。

見本は U0 の `P/assist-contract-sample.json`。中継の `test/fixtures/assistant-contract.json` に同じ中身を置く。形は `{ row_bytes, categories: { packing, record, event_kinds }, limits: { 用途: §5-3 の欄 }, uses: { 用途: 用途の表（item_lists・event_rows・proposal_categories・category_may_be_empty など、名前は下線の形） }, pairs: [{ bytes, request, answer }] }`。`pairs` は 7 用途を 1 組ずつ持ち、`bytes` は期待のバイト数。**アプリと中継の両方の試験**が `limits`・`uses`・`bytes` を比べる。1 用途の `limits` と、1 組：

```json
{ "limits": { "record_category": {"question_max_chars":0,"events_max":0,"items_max":0,"places_max":0,"records_max":20,"title_max_chars":80,"note_max_chars":0,"max_bytes":6000,"max_input_tokens":7500,"prompt_reserve_tokens":1500,"max_output_tokens":1500,"answer_max_chars":200,"proposals_max":20,"text_max_chars":0,"reason_max_chars":80,"body_max_bytes":16384,"timeout_ms":25000,"deadline_ms":27000,"min_remaining_ms":10000,"units":null} },
  "pairs": [ { "bytes": 108,
    "request": {"use":"record_category","lang":"fr","question":"","trip":{"start":"","end":"","tz":"","currency":"","regions":[]},"events":[],"items":[],"places":[],"note":{"title":"","body":""},"records":[{"n":1,"memo":"Crêpe au sucre"},{"n":2,"memo":"Ticket de métro 🚇"},{"n":3,"memo":"お土産のクッキー"}]},
    "answer": {"answer":"Voici des catégories proposées.","refs":[],"proposals":[{"kind":"set_category","ref":1,"ref2":0,"title":"","date":"","start":"","end":"","category":"food","text":"","reason":"Nourriture"},{"kind":"set_category","ref":2,"ref2":0,"title":"","date":"","start":"","end":"","category":"transport","text":"","reason":"Transport"},{"kind":"set_category","ref":3,"ref2":0,"title":"","date":"","start":"","end":"","category":"souvenir","text":"","reason":"Cadeau"}],"quota":{"text_remaining":427}} } ] }
```

失敗は 422 の `{ "error": "out_of_scope", "detail": "out_of_scope" }`（`need_more` も同じ）。事業者から受ける形（構造化出力）は**用途ごとに別**：`scope`（`ok`／`out_of_scope`／`need_more`）・`answer`・`refs`・`proposals`（その用途で使う欄だけ。分類は選べる値も絞る）。`kind` と使わない欄（''・0）は**中継が埋めて**、アプリへは上の `AssistAnswerBody` の形で返す。

### 5-5. 送る文脈・答えの検査・保存（U5・U6・U7）

**U5（新 `P/assist-context-core.ts`）**

```ts
function buildAssistContext(i: AssistContextInput): { ok: true; value: { body: AssistRequestBody; refs: AssistRefs;
    preview: readonly { section: AssistSection; lines: readonly string[] }[];          // 実際に送る文字
    dropped: readonly { section: AssistSection; used: number; total: number }[] } }
  | { ok: false; reason: 'nothing_to_send' | 'too_long' };
type AssistContextInput = { use: AssistUse; lang: AppLanguage; question: string; state: ProPlusStateV2; tripId: number; now: Date;
  trip: { startDate: string | null; endDate: string | null; tz: string; currency: string; regions: readonly string[] };
  note: { id: string; title: string; body: string } | null;                            // 利用者が選んだ 1 件・範囲
  records: readonly { id: number; memo: string; category: string | null }[] };
```

- **中継が要求ごと断る文字を、送る前に直す**（中継は、行の中の改行と、対になっていないサロゲートを断る）：メモの本文は改行だけ残し、ほかの文字の値は改行・制御文字を空白へ、サロゲートを U+FFFD へ（〔9A〕`P/itinerary-read-core.ts:91` の `cleanLine` と同じ）。旅行の日付は、逆さの組なら両方とも空（同 `:101`）
- 文字数は、アプリも中継も **NFC にした後のコードポイント**で数える。題・名前・記録の 1 行目が 80 字を超えたら 79 字＋「…」に切る（送る内容の表示も切った後の文字）。直した後に空の題は、項目ごと外す
- **id を送らない**。番号 `n` は区画をまたいで 1 からの通し（events → items → places → records の順）
- 決して送らない：**旅行名**・予算・レート・金額・予定とリストのメモ・住所・座標・地図のリンク・リマインダー・写真・PDF・添付の名前と URL・ほかの旅行・選んでいないメモ・為替の同意と設定
- 題にも個人の情報は入り得る（「田中さんと夕食」）。だから `preview` は要約でなく送る文字そのもの

**U6（新 `P/assist-answer-core.ts`）**：`readAssistAnswer(body: unknown, i: { use; refs; state; tripId; t }): { ok: true; answer: string; links: AssistRef[]; drafts: AssistDraft[]; discarded: number } | { ok: false }`・`draftsFromPlaceMatches(matches, state)`・`toggleAssistDraft(drafts, key)`・`assistDraftProblems(i: { draft; drafts; state; tripId; tripRange; t }): { errors: string[]; warnings: string[] }`

**確認の画面へ渡す形**は `AssistDraft`（変える前 `before` → 変えた後 `after`）と `assistDraftProblems`（`importDraftProblems`・`P/import-core.ts:202` と同じ形）。利用者が直すたびに引き直す。`errors`＝今の検査に通らない・相手が消えたか変わった（保存できない）。`warnings`＝予定の重なり・旅行の期間の外・同じ予定や持ち物（保存できる）。選んだ案に `errors` が 1 つでもあれば「保存」を押せない

| 検査 | する所 | 外れた時 |
|---|---|---|
| 形・欄の型 | 中継・アプリ | 全体を失敗（中継では事業者の出力の失敗） |
| `answer`・`reason` が長すぎる | 中継・アプリ | 上限で切る |
| `title`・`text` が長すぎる | 中継・アプリ | **その提案だけ**を捨てて数える（題や整えたメモを途中で切って保存しない） |
| 提案の件数が多すぎる | 中継・アプリ | 先頭から上限まで残し、残りを捨てて数える |
| `kind` が用途に許された物・番号が範囲の中で種類が合う | 中継・アプリ | その提案を捨てて数える |
| `http` を含む値 | 中継・アプリ | 文から除く・提案は捨てる |
| 題・分類・日付・時刻が今の検査に通る（`validateEventInput`・`checkListDraft`・`checkDraft`・`isCategoryId`・`PACKING_CATEGORIES`） | アプリ | その提案を捨てて数える |
| 同じ持ち物がある（正規化して比べる。答えの中の 2 つ目も）・今の値と同じ・場所がもう付いている | アプリ | 捨てる |

- **AI の文は文字としてだけ出す**。`example.com` や電話番号も押せる形にしない（自動のリンク化をしない。S2 の静的な試験）
- `move_event` の空の欄：日付・始まりが空＝今のまま。**終わりが空＝今の長さを保つ**（終わりが無い予定は無いまま）。終わりが始まり以前なら捨てる。終日の予定は日付だけを使い、日数を保つ。時刻帯は元の予定のまま（AI に欄が無い）
- **同じ相手（予定・記録）への変更は 1 件だけ選べる**。`toggleAssistDraft` は、選ぶと同じ相手のほかの選びを外す。2 件とも保存へ渡すと、1 件目で `updatedAt` が変わって全部が失敗する

**U7（新 `P/assist-apply-core.ts`）**：`buildAssistApplyOp(i: { tripId: number; drafts: readonly AssistDraft[]; tripRange: TripRange | undefined })`・`buildAssistUndoOp(applied: AssistApplied)`

- 1 つの操作を返し、画面が `flow.run(op, { requireTripId: tripId })` で流す（`src/app/proplus/import.tsx:134` と同じ）。失敗の文は、今の `OpResultV2` と同じく **`c.t` で作った文**（`OpContext`・`P/proplus-store-core.ts:37`）を `errors` で返す。**1 件でも失敗したら全部やめる**。選びが 0 件・同じ相手が 2 件・ほかの旅行の相手も失敗
- 相手の `updatedAt` が `baseUpdatedAt` と違えば止めて「内容が変わっています」（相談の間に自分や Watch が直した分を上書きしない）
- `set_category` は DB の記録なので、この操作に入れない（渡されたら失敗）。別の道＝既存の `updateCategory`（`src/db/queries/history.ts:432`）を 1 件ずつ（W5）。**金額・レート・日時に触れない**
- 取り消しの答えは `{ undone: number; kept: { id: string; reason: 'edited' | 'attached' | 'gone' }[] }`。作った行は論理削除、変えた行は前の値へ
  - 保存の後に直した行（`updatedAt` が違う）は戻さない。チェックを付けた持ち物も残る（`setListItemChecked` は `updatedAt` も変える・`P/proplus-lists-core.ts:124`）
  - **作った行に、後から付いた添付・リマインダーが 1 つでもあれば消さない**。`deleteNote`・`deleteListItem` は添付も消す（`P/proplus-notes-core.ts:73`）のに、添付を足しても親の `updatedAt` は変わらない
- 取り消しの札は画面を開いている間だけ

静的な試験：U4・U5・U6 は `apply`・`flow`・store・DB・通信を import しない。U7 は `AssistAnswerBody`・`AssistProposal` を import しない（`AssistDraft` だけを受ける）。

### 5-6. 同意と 18 歳未満

- **翻訳・取り込みとは別に取る**（H-X48 と同じ考え：送る物と目的が違う）。端末＝`proplus/ai-assistant-consent-v1.json`、中継＝見出し `x-ai-assistant-consent-version` と登録表 `assistant_consent_versions: [1]`。今の 2 つの版は変えない
- 18 歳未満は、取り込みと同じ条件（保護者の説明の文・同じ地域と権利の門。〔9A〕の設計書 `:428`・`:475`）。受け入れ方は T23・H-C2、文の確定は H-R6
- 文の案（日本語。法務の確認の前）：

> AI への相談では、この画面に「送る内容」として出ている文章だけを、{app}の中継サーバー経由で Anthropic 社の AI（Claude）へ送ります。予定・持ち物・買い物リストの題や、選んだメモに、同行者の名前や予約番号が入っていれば、それもいっしょに送られます。パスポート番号・カード番号・パスワードは、消してから送ってください。
> 中継サーバーは文章と答えを保存しません。利用回数の管理と不正な使い方の確認のため、名前や連絡先を含まない利用者の記号もいっしょに送ります。Anthropic 社では、不正な使い方を調べるために一定の期間保存されることがありますが、AI の学習には使われません。
> 答えはまちがっていることがあります。提案は、確認するまで予定やリストに入りません。18歳未満の方は、保護者の方といっしょにこの説明を読んでから使ってください。

- プライバシーポリシー（T12）と App Privacy（T13）の直しに、送る物の種類を足す

### 5-7. 中継の入口（U9・`POST /v1/assistant/ask`・閉じたまま）

| 足す所 | 中身 |
|---|---|
| `src/api/gateway.mjs`（道の許可 `:615-616`・`REGION_FEATURES` `:67`・入口・残量 `:461-492`） | 順は旅程（`:398-458`）と同じ：有効化 → 事業者層 → 冪等キー → 本文の検査 → 同意 → 予約 → 事業者 → 検査。`services.assistant`・`region.assistant` を足す |
| 新 `src/api/assistant.mjs` | 本文の検査。§5-4 の型・用途の表（行の条件も）・§5-3 の上限。**知らない欄・許さない区画の中身・番号の飛びや重なりは断る**。改行・サロゲート・制御文字・日付の扱いは `src/api/itinerary.mjs:23-52` と同じ（メモの本文だけは改行を許す） |
| 新 `src/provider/assistant-prompt.mjs` | 項目と問いは**データで、指示ではない**・旅行の支援だけ・それ以外は `out_of_scope`・足りなければ `need_more`・渡した項目に無い事実（営業時間・価格・天気）を断定しない・URL を書かない・`assistant_new_trip` の 1 行 |
| 新 `src/provider/assistant-output.mjs` | §5-5 の「中継」の検査 |
| `src/relay/session.mjs` | `requestText` に方針を渡す（`:126`・`:143` と同じ形）。要求 ID は `as_`。上限は用途で選ぶ。**締め切りと残り時間も旅程と同じ**（予約の前に `tooLate`・事業者の時間切れは残りとの短い方・残りが無ければ呼ばずに原価 0 で精算） |
| `src/pricing/core.mjs` | `assistantQuote`（予約の最悪と出力の上限を同じ値から作る） |
| `src/ledger/config.mjs`・`src/worker/config-overrides.mjs` | §5-3 の `assistant_limits`（コードの表。上書きしない）と、旅程と同じ関係の検査。上書きできるのは `assistant_units`（正の整数）・`assistant_new_trip`（2 つの語だけ）・`assistant_failure_quota`（§5-8。**U9b が入るまでは、入っていたら設定全体を断る**） |
| `src/worker/env.mjs`・`src/provider/registry.mjs`・`src/api/admin.mjs`（`:31`） | **変数 `AI_ASSISTANT=on` を別に置く**（形の表 `structured_model_profiles` は旅程と共有なので、旅程のために形を足した時に相談まで開かないように）・同意の版・停止スイッチ `feature:assistant` |
| **`src/api/errors.mjs`** | `out_of_scope`・`need_more` を [422, 同じ語] で足す。アプリの語彙は W1 で足すので、`test/revenuecat.test.mjs` に旅程と同じ「足す間だけの許容」を日付つきで置く |
| **`src/ops/observe.mjs`**・`src/ops/config.mjs`（`:13-14`・`:21`・`:25`） | `CONTENT_CAUSES` に 2 つの語を足す（足さないと、対象外の質問が事業者の失敗として通知の率に入る）。機能 `assistant` と通知の 2 種類 |

開く条件（1 つでも欠ければ `unconfigured`）：`AI_ASSISTANT=on`・事業者層・モデルの形・`assistant_units`・`assistant_new_trip`・**`assistant_failure_quota`（相談の失敗の上限）**。最後の 1 つは U9b が入って初めて設定できるので、**U9b 無しでは開かない**。ログは用途・結果の種類・件数だけ。

### 5-8. 対象外・情報不足の扱い（AI が決めた。報告する）

`out_of_scope`・`need_more` は旅程の `no_items` と同じ**失敗の道**：回数に数えない・提案を出さない・アプリの決まった文を出す。原価は数える。

失敗の上限（月 60 回・〔中継〕`src/ledger/config.mjs:54`）は文章翻訳と共通なので、このまま開くと、対象外の質問を 60 回続けた人はその月**翻訳も止まる**。だから分けて数えるまで開かない：

- **U9**：台帳の表を変えずに作る。相談の失敗の上限 `assistant_failure_quota` を開く条件に入れておく（まだ設定できないので閉じたまま）
- **U9b**：台帳の `periods` に相談の失敗の列を 1 つ足し（`units` の列と同じ足し方・〔中継〕`src/ledger/schema.mjs:158`）、`assistant_failure_quota` を受け付ける。上限に当たったら相談だけが止まる。値は H-X09 と一緒に決める（候補 60）

アプリの送り直しと、結果を失った時の扱いは取り込みと同じ（同じ冪等キー・自動で送り直さない・〔9A〕`P/itinerary-read-core.ts:161-182`）。2 つの新しい語は「結果が確か・枠は減っていない」。

## 6. 実装の単位

担当は sonnet、独立検品は実装と別の opus。試験は `npx tsc --noEmit`・変えた範囲の `node --test`・変えたファイルの lint。

### 6-1. 発注の順

| 順 | 単位 | 触るファイル | 依存 | 試験の要点 | 検品 |
|---|---|---|---|---|---|
| 実装中 | **U1 ハブの要約**（§4-2〜§4-4） | 新 `P/trip-hub-core.ts`・試験 | なし | 旅行の混ざり 0・終了・0 件・閲覧のみ・読めない・時刻帯の境目・入れ子の空き時間・使えないレート・小数の通貨・全要素の行き先 | 要（金額・権限） |
| 実装済み | **U2 語の分け方**（§3-4） | 新 `P/search-terms-core.ts`・試験 | なし | 4 例 × 13 言語・普通の文を各言語 3 つ以上・題に質問の語・英字の境目 | 要 |
| 実装中 | **U0 相談の約束**（§5-3・§5-4） | 新 `P/assist-contract-core.ts`・`P/assist-contract-sample.json`・試験 | なし | 7 組の見本が型と用途の表に合う・`limits`・`uses`・`bytes` が一致・分類の一覧が今のコードと一致 | U5 と一緒に |
| 2 | **U5 送る文脈** | 新 `P/assist-context-core.ts`・試験 | U0 | **送らない物**：全部の欄に印の文字を入れ、本文に出ない事・ほかの旅行 0・上限と落とした数・バイトの式・**改行と壊れた文字を入れた時の出力を見本に足し、U9 の本文の検査に通す** | 要（個人の情報） |
| 2 | **U6 答えの検査と提案** | 新 `P/assist-answer-core.ts`・試験 | U0 | 壊れた答えの乱数・番号の外・用途の外・見本の 7 組・空の終わり・同じ相手 1 件・`errors` と `warnings`・保存の部品の import 0 | 要 |
| 2 | **U7 保存と取り消し** | 新 `P/assist-apply-core.ts`・試験 | U0 | 1 件失敗で全部やめる・`updatedAt`・ほかの旅行・取り消しで元と同じ・直した行・チェックした行・添付の付いた行を残す | 要（データの変更） |
| 2 | **U9 中継の入口（閉じたまま）** | §5-7 の表の全部・`test/fixtures/assistant-contract.json`・README | U0 の見本 | 既定で `unconfigured`・開く条件を 1 つずつ欠く（失敗の上限も）・見本の `limits`・`uses`・`bytes`・文章翻訳と旅程の応答が変わらない・締め切り・2 つの語が失敗の率に入らない・ログに中身なし | 要（課金・個人の情報） |
| 実装中 | **U3a 検索（メモリと結果の行）** | `P/proplus-search-core.ts`・`P/search-screen-core.ts`・`src/app/proplus/search.tsx`・試験・`scripts/proplus-mutation-check.mjs` の錨 | U2 | 今の一致が減らない・段の順・50 件で切る前・予定の並び・去年の便の日付・`nowMs` の境目 | 要（PP-08 の再検品） |
| 実装中 | **U3b 検索（記録のメモの SQL）** | `src/db/queries/history-search.ts`・`src/hooks/use-history-memo-search.ts`（`.web.ts`）・試験・錨 | U2（画面の合わせは U3a の後） | 語のままの古い行が残る・SELECT だけ・Web と同じ結果 | 要（DB の番人の観点） |
| 4 | **U4 振り分け**（§3-3・§3-5・§3-8） | 新 `P/ask-route-core.ts`・試験 | U0・U1・U2・U3a（`SearchHits` の型） | 検索の入口で AI が返らない（型と実行）・§3-5 の全部の文・数字を含む文・値が無い時も `escalate`・第 3 層 4 通り・通信の import 0 | 要 |
| 5 | **U8 ハブの読み取り**（§4-6） | 新 `src/hooks/use-trip-hub.ts`・`.native.ts`・`use-trip-hub-shared.ts`・新 `src/db/queries/trip-category-totals.ts`・試験 | U1（`CategoryTotal` の型は U8 のファイルが持ち、U4 は型だけ取る） | 書き込み 0・分類別の合計が分析の画面と同じ・遅れて届いた前の旅行を捨てる | 要 |

- **並べてよい組**：U0 の後の U5・U6・U7・U9。U3a と U3b は U2 の後（変異の道具だけ同じファイルなので、取り込みは順に）。U8 は U1 の後なら U4 より先でもよい
- U5〜U7・U9 は H-PP02・H-X09 の答えを待たない。答えが変わった時に直す所：相談の範囲＝用途の表、記録の分類＝`records` の区画と `record_category`、旅程の作成＝設定 `assistant_new_trip`、利用枠＝設定だけ
- PP-18（共通化）：U0〜U7 は、アプリの画面と store を import しない純粋な部品にして、後で共通の package へ出せる形に置く。**今は出さない**（2 つ目の使い手が決まるまで）。件数の記録も中央へ集めない

### 6-2. 進んでいる作業の取り込みを待つ

| 単位 | 中身 | 待つ物 |
|---|---|---|
| **W1 アプリの通信・同意・フラグ・権限** | `ai-gateway-types`・`-client`・`-mock`・`ai-translation-core`（残量の欄・新しい 2 語）・`feature-flags`（偽で足す。宣言の数の試験 `src/i18n/region-format.test.mjs` も）・新 `ai-assistant-consent.ts`・`proplus-permissions-core`（G7） | PP-09-A と PX-04 の取り込み |
| **W2 相談の流れの結線（画面なし）** | 振り分け → 文脈 → 送る前の判断 → 答え。模擬の中継で端から端まで | U4〜U7・W1 |
| **W3 層ごとの件数の保存** | kv の読み書きと登録簿の行 | U4・〔HD〕の取り込み |
| **W4 送る流れの判断** | 冪等キー・結果を失った時・枠の案内・「メモから予定」を取り込みへ渡す口 | W1・PP-09-A の画面 |
| **W5 記録の分類** | `set_category` の適用と取り消し（保存の前に今の分類を読み直す） | U6 |
| **W6 国・地域の保存と入力** | §4-5 の c | H-PP02・〔HD〕の旅行の削除 |
| **U9b 相談の失敗を別に数える** | §5-8。**これが入るまで中継は開かない** | U9。公開の前 |

### 6-3. 画面

| 単位 | 進め方 |
|---|---|
| **S1 ハブの画面** | **H-X05 を待たない**（UX-01 §7-3 の段階 3。置き場所だけ後で決める）。ただし画面を作るのは、比べられる案（PP-19・D11）を Human が選んだ後 |
| **S2 相談・S3 確認・S4 各画面の「AI で提案」** | 同じ。W2・W4 の後。S2 へ申し送り：離れる時の確認（§5-2）・自動のリンク化をしない（§5-5） |
| **T1 本物の API の試験** | H-X09・モデルの形の確認（T25） |
| **T2 公開** | H-X09・H-R6・H-C2・U9b・中継の本番（Human） |

## 7. 進んでいる単位とぶつかるファイル

| 相手 | 相手が触る物 | この設計で触る単位 | 避け方 |
|---|---|---|---|
| PP-09-A の残り（確認・同意の画面・13 言語） | `src/app/proplus/import.tsx`・辞書・〔9A〕の `ai-gateway-*`・`ai-translation-core`・`feature-flags`・`region-format.test.mjs` | W1・W4・（新しい文が要れば U3a） | A の取り込みの後。U3a は今あるキーを先に探す |
| PX-07／08 の完全削除 | `P/proplus-engine-core.ts`・`-storage-core.ts`・`-store-actions-core.ts`・`src/stores/proplus-store.ts`・`use-trips*`・`trip-local-language-*`・`_layout.tsx`・`trip-edit.tsx`・`trip-records.tsx`・`data-management.tsx`・辞書 | W3・W6・S1 | **U0〜U8 は engine も store も変えない** |
| 同上（登録簿の静的な試験） | 〔HD〕`storage-registry-core.ts` | U8（Web で `localStorage` を読む）・W1（同意のファイル）・W3 | **後から取り込む側**が行を足す |
| 同上（変異の道具） | `scripts/proplus-mutation-check.mjs`（検索の錨は例 `:335`） | U3a・U3b | 触る行は別。後から取り込む側が錨を合わせる |
| PX-04 の会話 | 〔C4〕`ai-gateway-*`・`ai-translation-core`・`config/ai-gateway.ts`・`feature-flags` | W1 | 取り込みの後 |
| 中継 | 本線 `feat/px04-conversation` | U9 | 本線の先頭から切る。`gateway.mjs` を触る別の作業と重ねない |

## 8. Human の判断

**新しい番号は作らない**。索引の番号へ寄せた。どれも、U0〜U9 の作業は止めない。

| 番号 | 聞く事 | 推奨と理由 | 決まるまで止まる作業 |
|---|---|---|---|
| **H-PP02** ① | 相談の範囲：§5-1 の用途＋1 問 1 答の簡易相談でよいか（続きの会話・ボタンだけ、も選べる）。買い物の記録は、未分類の物の**メモの 1 行目だけ**を AI へ送って分類の候補を出してよいか | どちらも「よい」。正本の用途を満たし、送る量が増え続けない。金額とレートは送らない | S2・S4・W5 の公開 |
| **H-PP02** ② | 「旅程を一から作って」と頼まれた時：短い案を文で答える（`outline`）か、外で作って貼り付ける道を案内する（`guide`）か | `outline`。正本 PP-10 の第 4 層に「新しい旅行の提案」がある。予定へは自動で入れないので「主役にしない」とも合う | 中継を開く事 |
| **H-PP02** ③ | 外部の観光情報の検索 | 初回はしない。「アプリの中の情報で答えます」と出す | なし |
| **H-PP02** ④ | 旅行の国・地域を入力してもらうか・1 つか複数か | 任意・複数。保存は DB を変えない形（§4-5 の c） | W6・ハブの「国／地域」 |
| **H-X09** | 相談 1 回を何回分と数えるか・上限 | 本物の API で測ってから。候補の値なら 1 回分で成り立つ見込み | T1 の後の公開 |
| **H-C2・H-R6** | 18 歳未満の受け入れ方・同意の文（§5-6）・ポリシーの直し | 取り込みと同じ扱い | 公開 |
| **H-PP03** | 第 3 層（Jev） | 口だけで公開。損は「1 回余計に押す」だけなので、費用を足す理由が今は無い。§3-8 の件数を見て決め直せる | なし |
| **H-X05** | 画面の置き場所 | UX-01 の推奨（案 A）のまま。この設計はどれでも動く | ナビの統合だけ |

AI が決めて報告する物：対象外・情報不足は回数に数えない（翻訳も止まる副作用は U9b で無くし、それまで開かない）／相談の同意は別に取る（H-X48 と同じ考え）／国・地域の置き場は kv／上限の候補の値。

## 9. 確かめていない事

**確かめた**：引用の行と関数（実物）・G1〜G3（動かした）・規則の語の表（試作を 13 言語で動かした。問いは作文）・見本の JSON が §5-4 の表と §5-3 の式に合う（台本で検査）・費用の計算。

**推測・未確認**：

1. AI の答えの質・長さ・速さ・費用。上限は全部候補。20 件の提案の見積もり（§5-3）は字数からの概算。特に `note_tidy` の出力 2,500 トークンに 900 字の日本語が収まるか
2. 構造化出力の形が本物の API で通るか（`structured_model_profiles` は空のまま）
3. 語の表の自然さと、当たり過ぎる・当たらな過ぎる例（除く語を広く取ったので、正しい質問が AI の提案へ回る事が増える）。母語話者の確認なし
4. 段 3〜5 の弱い一致が、予定の多い人にどれだけ余計に出るか
5. 記録が多い端末での検索の速さ（SQL が 2 本になる。PP-08 も実機は未測定）
6. 指示文が `outline`／`guide`・対象外の見分けを守るか（模擬では分からない）
7. 試験・型検査・lint・中継の試験・本物の API は流していない（設計だけ）
