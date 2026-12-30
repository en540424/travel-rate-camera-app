# Pro+ の旅行ホームの作り直し（PP-01・PP-02）設計書

- 元の決定：Human（えんさん）2026-12-30。Vault の索引 §4 と PP 正本に番号を付けて残す（原典は Vault `05 Sources/`）
- **直し（Human 2026-12-31）**：「次の予定」は日をまたいで出す（H-X58 のとおり。「今日の分だけ」は指示文の書き違い）。§4-2・§4-5・§10 に反映済み
- 見た目の元：claude.ai の Design 作品「旅レートカメラ Pro+ 旅行ホームの案」（案A・案B の今日の流れ・案内）。**色・角・余白・部品は `src/theme/tokens.ts` と今の部品**を使い、新しい色を作らない
- 前の設計：`pp01-hub-screen-and-pp02-day-flow-design-2026-12.md`・`ux01-information-architecture-2026-12.md`・`ux02-five-tabs-plan-2026-12.md`

## 1. 変える物・変えない物

| 変える | 変えない |
|---|---|
| 旅行タブの、**Pro+ の契約中（`access === 'full'`）で、使用中の旅行が終了していない**時の見せ方 | 無料・Pro・契約切れ（`read_only`）・`upsell`・公開の門が閉（`hidden`）の旅行タブ |
| 旅のしおり（`/proplus/trip-hub`）に「今日の流れ」を足す（`full`・旅行中・終了していない時） | 終了した旅行・ほかの旅行のしおり、契約切れのしおり |
| Pro+ になった時の案内（1 回だけ）`/proplus/welcome` | 購入の処理・プランの画面 |
| リマインダーの追加の画面に、予定を選んだ形で開く引数 `eventId` を足す | リマインダーの保存・鳴る時刻の計算・通知の予約 |
| | `schedule.tsx`（旅行の予定）・`buildTripHubScreen`・`buildTripTabHub`・`trip-hub-core.ts`・`schedule-day-flow-core.ts`・下タブ・DB・保存・為替・OCR |

- **既存の核は直さず、新しい核を足す**（変異の検査・同じ事を見る試験が今の核に付いている）
- 新しいデータ・新しい許可（位置情報など）・ネイティブの部品を足さない。アイコンは今と同じ `expo-symbols` の `SymbolView`（`{ ios, android, web }`）

## 2. 旅行の時期と見せ方

`base.phase`（`trip-hub-core`）で決める。ただし**出発前か旅行中かの切り替わりと「あと◯日」は端末の日付**で決める（独立検品 1・2026-12-30）：旅行の「今日」は今に一番近い予定の時刻帯なので、現地の時刻帯のホテルだけを先に入れると、家に居る間は 1 日ずれる。決めるのは 1 か所（`departureToday`。`use-trip-hub-shared.ts` が、旅行ホームとしおり〈`departureByDevice`〉の、契約中の使用中の旅行にだけ当てる）：開始日が来たかが端末の日付と食い違う間だけ、端末の「今日」を使う。ホーム・しおりの全部の節・「今日の流れ」が同じ値を見る。終了日の後の判断・旅行の途中の「今日」・日付の無い旅行は今のまま

| 時期 | 見せ方 |
|---|---|
| `before`（開始日より前） | 出発前のホーム |
| `during`（開始日〜終了日。終了日が無ければ開始日から後） | 旅行中のホーム（「旅行中 ◯日目」） |
| `unknown`（日付なし・終了日だけ・前後が逆） | 旅行中のホームの並び。「◯日目」のバッジは出さない（模型に決めが無い。報告に書く） |
| `after`（終了日を過ぎた・まだ「終了」を押していない）・終了した旅行 | **今のまま**（「終了した旅行の表示は今のまま」。報告に書く） |

次の時は、今の見せ方（`classic`）をそのまま出す：使用中の旅行が無い・旅行の行が読めない／無い（`failed`・`missing`）・Pro+ の保存が読めない（`blocked`）。
読み込み中（`base` か `plus` が `loading`）は、新しいホームの見出しだけ＋「読み込み中…」（今の一覧が一瞬見えてから入れ替わるのを防ぐ）。

## 3. ファイルと担当

| 担当 | ファイル |
|---|---|
| 親 | `src/i18n/dict/ja.ts`（キーの追加）・この設計書・git・Vault |
| W1 | `src/lib/proplus/plus-home-core.ts`・`plus-home-core.test.mjs` |
| W2 | `src/lib/proplus/today-flow-core.ts`・`today-flow-core.test.mjs`・`src/components/proplus/today-flow.tsx`・`src/app/proplus/trip-hub.tsx`・関係する今の試験 |
| W3 | `src/lib/proplus/plus-welcome-core.ts`・`plus-welcome.ts`・`plus-welcome.web.ts`・`src/hooks/use-plus-welcome.ts`・`src/app/proplus/welcome.tsx`・`_layout.tsx`・登録簿・`reminders-edit.tsx`・`reminders-screen-core.ts` と試験 |
| W4 | `src/i18n/dict/` の ja 以外の 12 言語 |
| W5（W1 の後） | `src/components/proplus/plus-home.tsx`・`plus-home-parts.tsx`・`src/app/(tabs)/trip.tsx` と画面の試験 |
| W6（全部の後） | `scripts/web-check/`（見本・画面の表）・`scripts/proplus-mutation-check.mjs` の足し |

## 4. 値と文の核 `plus-home-core.ts`（純粋関数）

```ts
export type PlusHomeInput = {
  base: Extract<TripHubBase, { kind: 'trip' }>;
  plus: Extract<TripHubPlus, { kind: 'ready' }>;
  data: ProPlusStateV2;
  now: Date;
  deviceTz: string;
  consult: boolean;
  t: TypedTranslator;
  rateLabels: RateLabels;
  /** 予定の時刻の文（`formatEventTimeLocal`）・「〜まで」（`continuingUntil`）・壁時計 `YYYY-MM-DDTHH:mm` の時刻だけの文。書式の核は画面が渡す */
  eventTime: (e: TripEvent) => string;
  untilText: (e: TripEvent, date: string) => string;
  clockText: (local: string) => string;
};

export type PlusHomeButton = { label: string; a11y: string | null; href: HubHref };
export type HomeIcon = 'schedule' | 'shopping' | 'map' | 'packing' | 'reminder' | 'note' | 'attachment' | 'records';

export type PlusHomeHero =
  /** 次の予定（日をまたいで一番近い物）。`big`＝時刻だけの時に真（日付か「終日」が付く時は偽） */
  | { kind: 'next'; label: string; left: string | null; time: string; big: boolean; until: string | null; title: string; sub: string; a11y: string; href: HubHref;
      /** 地図のリンクが在る場所だけ（`openableMapUrl` を通る物） */
      map: { label: string; a11y: string; place: { mapUrl: string } } | null;
      remind: PlusHomeButton | null }
  /** 次の予定が旅行の終わりまで 1 件も無い。`ongoing`＝いま行われている・続いている予定（最大 3 件） */
  | { kind: 'none'; title: string; ongoing: { id: string; title: string; sub: string; a11y: string; href: HubHref }[]; add: PlusHomeButton; paste: PlusHomeButton }
  /** 出発前 */
  | { kind: 'countdown'; label: string; days: string; departure: string | null; departureHref: HubHref | null;
      packing: { heading: string; value: string | null; ratio: number; left: string | null; a11y: string; href: HubHref } };

export type PlusHomeBudget = {
  heading: string;             // 旅行中＝残り予算、出発前＝予算
  value: string;               // 額・「予算未設定」・読み込み中・読めない
  big: boolean;                // 額の時だけ真
  bar: { ratio: number } | null;   // 旅行中で、予算が在って読めた時だけ
  stats: { label: string; value: string; failed: boolean; tone: 'purchased' | 'candidate' | 'plain' }[];  // 旅行中だけ
  rate: string[];              // 出発前だけ（`hubRateLines`。国内・未設定の文も）
  a11y: string;                // 見出し・額・使った割合・件数と額を 1 つに読む
  href: HubHref | null;        // 予算未設定の時だけ旅行の編集
};

export type PlusHomeCard = {
  key: 'guide' | 'shopping' | 'map' | 'packing' | 'reminders' | 'notes' | 'attachments';
  icon: HomeIcon; tone: 'teal' | 'amber' | 'gray';
  title: string; main: string; lines: string[]; ratio: number | null; a11y: string; href: HubHref;
};

export type PlusHome = {
  header: { name: string; badge: { text: string; live: boolean } | null; meta: string };
  hero: PlusHomeHero;
  budget: PlusHomeBudget;
  /** 予算のカードの場所（旅行中＝濃いカードのすぐ下、出発前＝カードの後ろ） */
  budgetPlace: 'afterHero' | 'afterCards';
  heading: string;
  cards: PlusHomeCard[];       // 2 列
  rows: { key: 'attachments' | 'records'; icon: HomeIcon; label: string; value: string; a11y: string; href: HubHref }[];
  note: string | null;         // 出発前の案内
  more: { heading: string; rows: HubNavRow[] };
};
export function buildPlusHome(i: PlusHomeInput): PlusHome;
```

### 4-1 見出し
- `meta`＝期間・通貨の組（`trip-hub-screen-core` の `headOf` と同じ決め。国内は `rateSetup.hero.domestic`）
- バッジ：`during`＝`badge.day`（`plus.today.date` − 開始日 ＋1。出発の日に `plus.today` がまだ前の日の間は端末の日付）、`before`＝`proplus.lists.phase.before_departure`（live は偽）、`unknown`＝null

### 4-2 濃いカード（旅行中・`unknown`）
1. 次の予定が在れば → `next`。**選び方はしおりの頭（`trip-hub-core.ts`。H-X58）と同じ**：始まりの実際の時刻が一番早い時刻つきの予定。それより前の日（明日以降）に始まる終日の予定が在れば、そちら。時刻つきの次が無ければ、今日以降の一番早い終日。終了日より後の日付の予定も入る（旅行に入れた予定が在るのに「もうありません」と言わない）。同じ時刻の順だけは、今日の流れと同じ「題の順」
   - 見出し：今日の日付なら「次の予定・今日」、ほかは「次の予定」
   - `left`＝始まりの**絶対時刻** − `now`。切り上げの分。60 分未満「あと◯分」・ちょうどの時間「あと◯時間」・ほか「あと◯時間◯分」。終日と、今日の日付でない 24 時間以上先の予定には出さない
   - `time`＝始まりだけの文。今日でなければ「明日 10:00」、その先（と、日付変更線をこえる便の途中の前の日）は「3/14（日）09:00」。終日は「終日」。時刻だけの時は大きい字の 1 行、日付か「終日」が付く時は小さい字で折り返す
   - `until`＝使える終わり（`hasUsableEnd`）が在る時だけ「〜16:30」：`eventTime(e)`（始まり〜終わり）と同じ終わりの表し方（日またぎ・時刻帯の違いを落とさない）
   - `sub`＝場所の名前・場所のメモの 1 行目・予定のメモの 1 行目（在る物だけ・重なりの印と時刻帯の注記も落とさない）
   - `href`＝`scheduleHref`（今の次の予定と同じ行き先）
   - `map`＝場所が生きていて `openableMapUrl(place)` が在る時だけ
   - `remind`：この予定に付いた、鳴る（`isReminderActive`）これから鳴るリマインダーが在れば、一番早い物の時刻で「{time}に知らせます」→ その編集へ。無ければ、始まりの `DEFAULT_RELATIVE_AMOUNT_TEXT` 分前（既定 30）の時刻で「{time}に知らせる」→ `/proplus/reminders-edit?tripId=…&eventId=…`。その時刻をもう過ぎていれば null。時刻は予定の時刻帯の壁時計。日をまたいだ予定でも同じ。終日の予定には新しく足すボタンを出さない（前に付けた物は出す）
2. 次の予定が 1 件も無ければ `none`
   - 題：この旅行の予定が 0 件＝`proplus.schedule.empty.title`（「予定はまだありません」）／まだ済んでいない予定が在る（いま・続いている・終わりの無い予定の仮の 1 時間）＝`proplus.hub.noUpcoming`（「これから始まる予定はありません」）／ほか＝`none.trip`（「この旅行の予定はもうありません」）
   - `ongoing`＝いま（`todayNow`）→ 続いている予定（`continuingNow`）の順に 3 件まで（題と「〜まで」）。**済んでいない予定が在るのに「もうありません」と言わない**
   - ボタン：`予定を足す` → `/proplus/event-edit?tripId=…&date=今日`、`貼り付けて追加` → `/proplus/import?tripId=…`

### 4-3 濃いカード（出発前）
- `days`＝開始日 − 今日（`plus.today.date`）。`departure`＝開始日の、種類が「移動」の時刻つきの予定の一番早い物：「3/10（水）23:00　題」。無ければ開始日だけ。区間の専用の欄は無いので題で代える（報告に書く）
- 持ち物：`byPhase.before_departure`。0 件の時は `value` null・「持ち物リストを作る」。残りは未チェックの題を 3 件まで＋「ほか◯件」。全部済みなら `before.packingDone`

### 4-4 予算
- 旅行中：残り・棒（購入済み ÷ 予算。0〜1 で止める）・購入済み／候補／予算。**未設定・読み込み中・読めないを分け、0 円にしない**。未設定でも購入済み・候補は出す
- 出発前：予算の額と、今のレート（`hubRateLines`）

### 4-5 カード
旅行中の順：しおり・買い物リスト・買い物マップ・持ち物・リマインダー・旅行メモ。出発前の順：しおり・リマインダー・添付・買い物リスト・行きたい場所（買い物マップ）・旅行メモ。

| カード | 主の文 | 補足 |
|---|---|---|
| しおり（旅行中）→ `/proplus/trip-hub` | 今日の日付の、まだ始まっていない予定が 1 件以上＝`eventsLeft`。0 で予定が在る＝全部の件数。0 件＝`card.none` | 濃いカードに出た予定を**除いて** 2 件（今日の残り → 明日から後。今日の終日が濃いカードに出ている時は、今日のほかの終日も）。明日＝「明日 10:00 題」・その先＝「3/13 10:00 題」・終日は「終日」 |
| しおり（出発前） | 全部の件数 | 「1日目：題・題」、`freeDays`（開始日〜終了日のうち、始まる予定も続く予定も無い日。終了日が無い・90 日を超える期間なら出さない） |
| 買い物リスト | 登録 0＝`card.none`、ほか `toBuy` | 未購入の題を 3 件まで（`listItemsOf` の順）。日常が在れば `proplus.hub.shoppingDaily`（**足さない**） |
| 買い物マップ／行きたい場所 | 0＝`card.none`、ほか `saved` | 新しい順に場所の名前 2 件。出発前は「買い物マップで見る」 |
| 持ち物（旅行中） | 帰国前が在る＝`beforeReturn` と棒。無ければ全部の ◯/◯ と棒。登録 0＝`card.none` | 出発前の分：全部済み／残り◯件 |
| リマインダー | `ready`＝「次は 15:00」（今日でなければ月日つき。`reminderFireView`）。`none`＝件数（0＝`card.none`）。読み込み中・読めない・`ringsOff`・`ended` は今の文 | 題。`unscheduled` が在れば `proplus.hub.remindersUnscheduled` |
| 旅行メモ | 0＝`card.none`、ほか件数 | 「最新：題」（`updatedAt` の新しい物。題が空なら `notePreview`） |
| 添付（出発前） | 0＝`card.none`、ほか件数 | 題を 2 件まで（新しい順。題が空なら種類） |

横長の行（旅行中）：添付（種類ごとの数。0 の種類は出さない。全部 0＝`card.none`）・この旅行の記録（`tripList.meta`。読み込み中・読めないを分ける）。

### 4-6 そのほかの機能（入口を減らさない）
`more.rows`：旅行の予定（件数）・日常の買い物（未購入の数。登録 0 でも出す）・買い物マップ以外で今の旅行タブの一覧に在ってカードに無い物（出発前の「持ち物」は濃いカード・「旅行の記録」は下の「旅行とレート」に在る）・AI に相談（`consult` の時）。旅行の編集・旅行の切り替えは画面が 2 つのボタンで出す（切り替えはシートなので行き先が無い）。
画面の下の「旅行とレート」の節（旅行管理・レート設定・為替の自動取得・旅行の記録・新しい旅行）は今のまま。

### 4-7 読み上げ
- カード・濃いカードは 1 つの押す物にまとめ、`a11y` に題・主の文・補足を順に入れる（棒は飾り。数は文に在る）
- 濃いカードの中のボタンは、押せる本文の**中に入れず横に並べる**（iOS の読み上げで中のボタンが消えるため）

## 5. 画面 `plus-home.tsx`・`trip.tsx`

```tsx
// trip.tsx
const access = useProPlusAccess();
const showPlusHome = access === 'full' && activeTrip != null && activeTrip.archived_at == null;
const classic = (<>今の題の行・CurrentTripCard・TripTabPlus</>);
{showPlusHome ? <PlusHome classic={classic} trip={activeTrip} onSwitch={() => setShowSwitch(true)} /> : classic}
{/* 「旅行とレート」の節は今のまま */}
```

- `PlusHome` は `useTripHub(activeTripId)`・`useProPlusDataOnFocus()`・`canConsult`。§2 の「今の見せ方」の時は `classic` をそのまま返す
- 並び：見出し（旅行名・バッジ・期間と通貨／右に虫眼鏡 `ProPlusSearchButton` と歯車 `SettingsGearButton`）→ 知らせ（`useProPlusSimulated`・`useDevPlanNoticeText`・`PRO_PLUS_QA`・保存の結果が不明・`ShareInboxNotice`）→ 濃いカード →（旅行中：予算）→ 見出し＋Pro+ の印 → 2 列のカード → 横長の行 →（出発前：予算・案内）→ そのほかの機能 → iOS 以外の `AiTranslateEntry`
- 2 列：幅 320pt・文字の大きさの設定が大きい時に切れない事を先にする。カードは高さを固定しない（同じ行は高さを揃える）。**文字の大きさが大きい時（`fontScale` ≥ 1.35）は 1 列**。題・主の文は折り返す（`numberOfLines` で切らない。補足だけ 3 行まで）。「あと◯日」は長い言語で字を小さくする。予算の 3 つの額は、桁が多い時・文字が大きい時・読めなかった時に 1 行に 1 つ（額は 1 行に縮める。読めなかった時の文は縮めずに折り返す）
- 押せる物は 44pt 以上・`accessibilityRole="button"`・`accessibilityLabel`
- 額と時刻は `tabular-nums`。大きい時刻は `adjustsFontSizeToFit`

## 6. 今日の流れ（しおりの中）`today-flow-core.ts`・`today-flow.tsx`

`buildScheduleDayFlow`（今の日ごとの流れ）を使い、済み・今・次を足す。

```ts
export type TodayFlowRow =
  | { kind: 'allDay' | 'continuing'; id: string; time: string; title: string; sub: string; a11y: string; href: HubHref }
  | { kind: 'event'; id: string; state: 'done' | 'now' | 'next' | 'later'; time: string; title: string; sub: string; a11y: string; href: HubHref }
  | { kind: 'reminder'; id: string; time: string; title: string; done: boolean; a11y: string; href: HubHref }
  | { kind: 'gap'; key: string; text: string }
  | { kind: 'nowLine'; text: string };
export type TodayFlow = { heading: string; byDay: PlusHomeButton; rows: TodayFlowRow[]; empty: string | null; remindersFailed: string | null; add: PlusHomeButton; paste: PlusHomeButton };
export function buildTodayFlow(i): TodayFlow | null;   // 流れが作れない（読み込み中など）は null → 今の「今日」の節を出す
```

- 済み＝終わり（`eventRange`。終わりが無ければ仮の 1 時間）≦ 今。今＝始まり ≦ 今 ＜ 終わり。次＝これから始まる最初の予定
- 「今 13:20」の線は、始まりが今より後の最初の行の前（無ければ最後）。時刻は今日の計算の時刻帯
- 予定に付いたリマインダーは、予定の行の補足「15:00に知らせます」にまとめ、流れの別の行にはしない。予定に付かない物だけ行にする
- 空きは今の決め（60 分以上・`proplus.schedule.gap.*` の文）のまま
- 済みは打ち消し線と薄い色に加え、`a11y` に「済み」を入れる（打ち消し線は読まれない）。次は `a11y` に「次の予定」
- 出すのは `access === 'full'`・終了していない・今日の日付が在る・`phase` が `during` か `unknown` の時。その時は今の「今日」の節を置き換える（二重に出さない）。それ以外は今のまま
- 「日ごとに見る」→ `/proplus/schedule?date=今日&tripId=…`

## 7. Pro+ になった時の案内 `/proplus/welcome`

- 出す時：旅行タブが前面・`full`・権利の確認が済んだ（`useRightsSettled`）・新しいホームを出せる（終了日の後など、今の見せ方の人の 1 回きりの印を使わない）・Pro+ の保存が読めた・印を**読めて**まだ見ていない。旅行タブの外からは出さない（入力の途中の画面を覆わない）
- 印は**開いた時に**付ける（閉じ方に依らない）。印が読めない・書けない時は出さない
- 保存：kv `proplus_welcome_seen_v1`（`'1'`）。`storage-registry-core.ts` に `gate`（全データ削除で消える）。Web は自動では出さない（道 `/proplus/welcome` を直に開けば見える）
- 中身：札・題・本文（今の旅行の名前）・3 行・「ほかにも使えるもの」・「旅行ホームを見る」・「あとで」（どちらも旅行タブへ戻る）
- 模型の文のうち、事実と違う物は言い換える（報告に書く）
  - 「予約メールを貼るだけで…」は、旅程の読み取りの門が開いている Build だけ（行き先は `/proplus/import`）。閉じた Build では「予定を日ごと・時刻の順に並べられます」（行き先は `/proplus/schedule`）
  - 「よく使うものが最初から入っています」→ 初めから入る品は無いので「出発前と帰国前に分けて、チェックしながら準備できます」
  - 「その場で円に」→ 基準通貨は円とは限らないので「その場で自分の通貨に換算できます」

## 8. リマインダーの追加に予定を渡す

`/proplus/reminders-edit?tripId=…&eventId=…`：追加の時だけ効く。`eventId` は、その旅行の生きている・終日でない予定の時だけ使い、下書きの初めの形を「対象＝その予定・題＝予定の題（`PROPLUS_LIMITS.reminderTitleMax` で切る）・何分前＝既定の 30」にする。違えば今の初めの形。保存は今の流れのまま（ホームから直に保存しない＝通知の許可の説明も今のまま）。

## 9. 確かめ方

- 核：時期・時計・時刻帯・日またぎ・終わりなし・0 件・読み込み中・読めない・予算超え・日常の買い物を足さない・13 言語で空の文が無い
- 画面：`full` だけが新しいホーム。`free`・`pro`・`read_only`・`upsell`・`hidden` は 1 文字も変わらない。今の行き先（予定・リマインダー・持ち物・買い物・日常の買い物・メモ・添付・地図・記録・AI に相談・検索・設定・編集・切り替え・旅行管理・レート・為替・新しい旅行）が全部届く
- Web 点検：見本に「出発前」「旅行中（後ろに予定あり）」「次は明日」「次は明後日」「この後の予定が無い」を足し、13 言語 × 幅 320・393

## 10. 前の決定との違い（報告に書く）

- H-X58：「今日」の欄は旅行タブから無くなり、しおりの「今日の流れ」になる。「次の予定」を今日の分だけにしたのは指示文の書き違いで、2026-12-31 に H-X58（日をまたいで出す）へ戻した
- H-X05 案A：契約が切れた人は今の見せ方に戻る（中身の行・入口は今のまま）
- 発注書の「終了した旅行は H-X45 どおり」：H-X45 は無料版の人が終了した旅行へ記録を足さない決め。終了した旅行の表示の決めは H-X58・前の設計書 §2-1。指示（今のまま）はそのまま守る

## 11. 独立検品（Opus・2026-12-30）の始末

- 直した：時期と「あと◯日」のずれ（§2）／日付変更線をこえる便の途中で次の予定が消える（日付が今日までの、まだ始まっていない予定を全部拾う。日付が違えば月日を付ける）／予算のカードの読み上げを 1 つにまとめる／設計書と実装の文の違い
- 決めどおりで変えない：次の予定が在る間は、いま行われている予定と今日の終日の予定をホームに出さない（しおりの「今日の流れ」に出る）／終了日の無い旅行は「◯日目」が増え続ける／始まりまで 30 分を切った予定に「知らせる」は出ない
- 旅程の読み取りの門（`SHOW_ITINERARY_IMPORT`）を公開で開ける時に見直す：案内の「予約メールを貼るだけ」は門だけを見て、AI の対応地域は見ない（対応していない地域の人には言い過ぎになる）
- 直しの確認の検品（同日）の始末：出発の日の前後で、ホームとしおりが違う「今日」を見ていた → 「今日」を 1 か所で決める形へ（§2）／同じ時刻の予定の順を、今日の流れと同じ「題の順」に／「今日 あと◯件」は今日の日付の予定だけ（日付変更線の途中の、前の日付の予定は濃いカードだけに出す。今日の流れには出ない）
- 決めどおりで変えない（続き）：旅行の切り替えのシートが開いている間に案内が下で開く道（見えるのはシートを閉じた後。実機で確かめる＝`TEST_CHECKLIST.md` #247）／過ぎた予定の `eventId` を直に渡すと、その予定を選んだ形で開く（ホームのボタンからは届かない）
- 直しの確認の検品 2 回目（同日）の始末：「AI に相談」は、送る本文の「今日」（旅行の「今日」）と食い違わないように、今までの決め方へ戻した。予定の画面・「AI に相談」・ウィジェット・Watch は旅行の「今日」のままなので、**出発の日の前後の数時間だけ、旅行ホームと違う日を今日と見る事が在る**（「日ごとに見る」は日付を渡すので合う）
- 残す（小さい）：しおりの頭の「次の予定」は、同じ時刻に 2 件在る時だけ id の順（`trip-hub-core.ts`。今までのまま）。今日の流れとホームは題の順
