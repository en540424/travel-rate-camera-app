/**
 * 分析（`analytics.tsx`）・カレンダー（`calendar.tsx`）の「日付キー」と取得範囲の判定（純粋関数）。
 *
 * **react-native・nativeモジュール・値のimportを一切持たない自己完結モジュール。**
 * `node --test`から直接importして検証できる状態を保つ（`budget-core.ts`等と同じ規律）。
 *
 * ■ 日付キー（`YYYY-MM-DD`）の決め方（両画面で従来から同じ規則。ここへ移しただけで変えていない）
 *   - `entry_date`が入っていればそれをそのまま使う（`YYYY-MM-DD`）。
 *   - 無ければ`created_at`（SQLiteの`datetime('now')`＝UTC、`YYYY-MM-DD HH:MM:SS`）を**端末ローカル**の
 *     日付へ変換する。つまり同じ`created_at`でも端末のタイムゾーンで日付が前後1日ずれ得る。
 *   - **例外（H-X18・DB v8）**：行に**保存時の時差**（`created_utc_offset_min`。分。保存した瞬間の端末の時刻帯の UTC との時差）が有効な値で入っていれば、
 *     端末ではなく**その時差**で現地の日付・時刻へ直す（旅行中に保存した日時を、帰国・端末の時刻帯の変更で別の日付・時刻に変えない）。
 *     時差が無い（NULL・欠け）・範囲外（−720〜+840 の外・整数でない・文字）の行は今までの規則（見ている端末の時刻帯）。**名前（`created_time_zone`）は計算に使わない**。
 *
 * ■ なぜ取得範囲（`DateKeyRange`）が必要か（2026-09-18・既知不具合修正 候補C）
 *   旧実装は`useAllHistory()`が全旅行の履歴を`ORDER BY created_at DESC LIMIT 2000`で取得し、分析の
 *   合計・グラフ・旅行別・カテゴリー別と、カレンダーの日付マップ・月合計を**その2000件の配列**からJS側で
 *   集計していた。2001件目以降（`created_at`が古い側）は黙って落ち、分析の合計が不足し、カレンダーの
 *   古い月で記録が見えなくなる。しかも切り落としは`created_at`順・表示は`entry_date ?? created_at`のため、
 *   「後から日付を古い日に直した最近の記録は残るのに、古い記録は消える」という説明できない欠け方になる。
 *
 *   修正は「画面が実際に見る期間（分析：今日／月／年、カレンダー：表示月）の行だけをDBから取得する」。
 *   件数上限を撤廃しつつ、取得量は**期間内の件数**で決まり、生涯の総件数に比例して増えない。
 *
 * ■ SQL側の範囲条件（`createdAtBoundsForRange`）は**広め**に取り、正確な判定はJS側の`rowToDateKey`に任せる
 *   `created_at`はUTC、日付キーは端末ローカルなので、同じ日付キーになる`created_at`のUTC日付は
 *   キーの前後1日に収まる（オフセットは±14時間以内）。そこでSQLは`created_at`を「from−1日 ≦ … ＜ to+2日」
 *   で切り、画面側が従来どおり`rowToDateKey`で厳密に絞る。SQLでローカル日付を再現しない
 *   （SQLiteの`localtime`とJSの`Date`で日付境界の解釈が食い違う余地を作らない）ので、
 *   2000件窓の撤廃で日付の割り当てが1件も変わらない。`entry_date`は`YYYY-MM-DD`の文字列比較で厳密に絞れる。
 */

/** `YYYY-MM-DD` の閉区間 */
export interface DateKeyRange {
  from: string;
  to: string;
}

/** 分析画面の期間種別（`analytics.tsx`と同じ） */
export type AnalyticsPeriod = 'today' | 'month' | 'year';

/** 日付キーの判定に必要な列だけ（`HistoryRow`の部分型） */
export interface DateKeySource {
  entry_date: string | null;
  created_at: string;
  /** H-X18：保存時の時差（分）。無い・無効なら端末の時差（`recordOffsetAt`） */
  created_utc_offset_min?: unknown;
}

const pad2 = (n: number) => String(n).padStart(2, '0');

/** 端末ローカルの`Date`→`YYYY-MM-DD` */
export function toDateKey(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

// ─── 記録の日時（GX-18 G4。設計書 §4-7）──────────────────────────────
// 「記録の日時（`created_at`＝UTC）を、見ている端末の日付・時刻へ直す」処理を1か所にまとめる。
// 規則は今までと同じ（`entry_date`優先・無ければ`created_at`を端末の今のタイムゾーンの日付へ）。
// 端末の時差は引数（`OffsetMinutesAt`）で受けるので、テストは固定の表で時差を作れる。

/** あるUTCの時刻（ミリ秒）でのその場所の時差（分。東京は +540） */
export type OffsetMinutesAt = (utcMs: number) => number;

/** 端末の今のタイムゾーンの時差（アプリが使う既定）。`Date`の端末ローカルと同じ時差になる */
export const deviceOffsetMinutesAt: OffsetMinutesAt = (utcMs) => -new Date(utcMs).getTimezoneOffset();

/**
 * `created_at`（`YYYY-MM-DD HH:MM:SS`＝UTC・Zなし、または ISO 8601）→ UTCのミリ秒。読めなければ NaN。
 * 以前に5か所へ書き写されていた式と同じ。
 */
export function parseStoredUtc(createdAt: string): number {
  const iso = createdAt.includes('T') ? createdAt : `${createdAt.replace(' ', 'T')}Z`;
  return Date.parse(iso);
}

export type LocalParts = {
  year: number;
  month: number;
  day: number;
  hours: number;
  minutes: number;
  dateKey: string;
};

/** UTCのミリ秒→その場所の年月日・時分。読めない値（NaN）は各値が NaN・`dateKey`は`NaN-NaN-NaN`（今の`toDateKey(new Date('不正'))`と同じ） */
export function localPartsOf(utcMs: number, offsetAt: OffsetMinutesAt): LocalParts {
  const d = new Date(utcMs + offsetAt(utcMs) * 60_000);
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth() + 1;
  const day = d.getUTCDate();
  return {
    year,
    month,
    day,
    hours: d.getUTCHours(),
    minutes: d.getUTCMinutes(),
    dateKey: `${year}-${pad2(month)}-${pad2(day)}`,
  };
}

/** UTC−12:00 〜 UTC+14:00（分）。SQL の広めの窓（下の「from−1日 ≦ … ＜ to+2日」）が足りる範囲でもある（広げると窓が足りなくなる） */
export const UTC_OFFSET_MIN_LOWER = -720;
export const UTC_OFFSET_MIN_UPPER = 840;

/**
 * 保存時の時差（分）として使ってよい値か（H-X18）。**整数**で −720 以上 +840 以下（15 の倍数は求めない：+05:45・+08:45 を通す）。
 * NaN・小数・範囲外・文字（`'540'`）・null・undefined は偽。書く時（`db/queries/history-local-time-core.ts`）・読む時（ここ）の両方がこの1つの検査を使う
 */
export function isValidUtcOffsetMin(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= UTC_OFFSET_MIN_LOWER && value <= UTC_OFFSET_MIN_UPPER;
}

/** 行の保存時の時差（分）。有効（整数・−720〜+840）な時だけ。無い・範囲外・整数でない・文字は null（＝分からない） */
export function savedUtcOffsetMin(row: { created_utc_offset_min?: unknown }): number | null {
  const value = row.created_utc_offset_min;
  return isValidUtcOffsetMin(value) ? value : null;
}

/**
 * 行の時差の関数（H-X18）：**保存時の時差が有効ならその定数**（夏時間の切り替えを跨いでも保存した瞬間の値のまま）、無ければ `fallback`
 * （呼び手は `deviceOffsetMinutesAt`＝見ている端末の時刻帯を渡す。今までの規則）。名前（`created_time_zone`）は見ない
 */
export function recordOffsetAt(row: { created_utc_offset_min?: unknown }, fallback: OffsetMinutesAt): OffsetMinutesAt {
  const saved = savedUtcOffsetMin(row);
  return saved === null ? fallback : () => saved;
}

/**
 * 記録の日付キー。`entry_date`優先（空文字・nullは無し）、無ければ`created_at`をその場所の日付へ。
 * **その場所＝行の保存時の時差（有効なら）、無ければ `offsetAt`**（第2引数は「保存時の時差が無い行に使う時差」。呼び手の式は今のまま端末の時差を渡す）
 */
export function recordDateKey(row: DateKeySource, offsetAt: OffsetMinutesAt): string {
  if (row.entry_date) return row.entry_date;
  return localPartsOf(parseStoredUtc(row.created_at), recordOffsetAt(row, offsetAt)).dateKey;
}

/** 記録の時刻（`created_at`をその場所の時分へ。`entry_date`があっても時刻は`created_at`から：今と同じ。その場所は `recordDateKey` と同じ規則） */
export function recordClock(
  row: { created_at: string; created_utc_offset_min?: unknown },
  offsetAt: OffsetMinutesAt,
): { hours: number; minutes: number } {
  const { hours, minutes } = localPartsOf(parseStoredUtc(row.created_at), recordOffsetAt(row, offsetAt));
  return { hours, minutes };
}

/**
 * CSV の「保存日時(現地)」（H-X17・H-X18）：保存時の時差が有効な行だけ、`created_at`（UTC）＋その時差を `YYYY-MM-DD HH:MM:SS` にして返す（「保存日時」と同じ形）。
 * 時差が無い・無効・`created_at` が読めない行は null（**補わない・端末の時刻帯を使わない**）。
 */
export function savedLocalDateTimeText(row: { created_at: string; created_utc_offset_min?: unknown }): string | null {
  const offset = savedUtcOffsetMin(row);
  if (offset === null) return null;
  const ms = parseStoredUtc(row.created_at);
  if (!Number.isFinite(ms)) return null;
  const d = new Date(ms + offset * 60_000);
  if (Number.isNaN(d.getTime())) return null;
  const year = String(d.getUTCFullYear()).padStart(4, '0');
  return `${year}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())} ${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}:${pad2(d.getUTCSeconds())}`;
}

/**
 * 時差（分）→ `UTC+09:00`・`UTC-10:00`・`UTC+05:45`・`UTC+00:00`（CSV の「UTCとの時差」）。**先頭が `U`**：`+09:00` だと表計算の数式の守りで `'` が付く。
 * 有効でない値は null
 */
export function utcOffsetText(minutes: unknown): string | null {
  if (!isValidUtcOffsetMin(minutes)) return null;
  const abs = Math.abs(minutes);
  return `UTC${minutes < 0 ? '-' : '+'}${pad2(Math.floor(abs / 60))}:${pad2(abs % 60)}`;
}

/**
 * CSV の行に足す2つのセル（H-X18・H-X17）：現地の保存日時（`savedAtLocal`）と「UTCとの時差」（`utcOffset`）。**保存時の時差が無い行（NULL・範囲外）は両方 null**（空のセル。補わない・端末の時刻帯を使わない）。
 * **名前（`created_time_zone`）は渡さない**（CSV に出さない）。呼び手は `data-management.tsx`（行から `...savedLocalCsvCells(row)`）。
 */
export function savedLocalCsvCells(row: { created_at: string; created_utc_offset_min?: unknown }): { savedAtLocal: string | null; utcOffset: string | null } {
  return { savedAtLocal: savedLocalDateTimeText(row), utcOffset: utcOffsetText(savedUtcOffsetMin(row)) };
}

function keyToUtcDay(dateKey: string): number {
  const [y, m, d] = dateKey.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

/** 今日・昨日・それ以外（日付キーの暦の日数の差。未来・読めないキーは other）。夏時間の影響を受けない */
export function relativeDay(todayKey: string, dateKey: string): 'today' | 'yesterday' | 'other' {
  const diff = Math.round((keyToUtcDay(todayKey) - keyToUtcDay(dateKey)) / 86_400_000);
  if (diff === 0) return 'today';
  if (diff === 1) return 'yesterday';
  return 'other';
}

/**
 * 日付キーの月・日（`Date`で正規化する。`2026-02-31`は3月3日）。
 * 履歴のカード・記録の詳細が今まで`new Date(y, m - 1, d)`の`getMonth()`・`getDate()`で読んでいた値と同じ。
 */
export function monthDayOfKey(dateKey: string): { month: number; day: number } {
  const d = new Date(keyToUtcDay(dateKey));
  return { month: d.getUTCMonth() + 1, day: d.getUTCDate() };
}

/**
 * 2つの日付キーが同じ日か。各部分を`parseInt`で読んで数で比べる（`2026-6-5`と`2026-06-05`は同じ日）。
 * ホームの「今日」の件数が`entry_date`を`parseInt`で読んで比べていた読み方に合わせる（設計書 冒頭の追記の2）。
 */
export function isSameDateKey(a: string, b: string): boolean {
  const pa = a.split('-').slice(0, 3).map((v) => parseInt(v, 10));
  const pb = b.split('-').slice(0, 3).map((v) => parseInt(v, 10));
  if (pa.length < 3 || pb.length < 3) return false;
  return pa.every((v, i) => v === pb[i]);
}

/**
 * Pro・Pro+ の購入の期限（RevenueCat の `expirationDate`＝ISO 8601）→ その場所の日付 `YYYY-MM-DD`（GX-18 G4b。設計書 §4-10）。
 *
 * 今まで画面は `iso.split('T')[0]`（＝UTC の日付）を出していたため、日本では期限が日本時間の 0:00〜8:59
 * （UTC の 15:00〜23:59）の時に1日前の日付に見えた。端末の日付にそろえる。**表示の文字列を作るだけ**で、
 * 期限が切れたかの判定（`expirationDate` を瞬間として比べる所）には使わない。
 *
 * 読めない値は今の式（`split('T')[0]`）の結果のまま（画面の動きを壊さない）：
 *   - `Date.parse` が読めない（`abc`・空）／時刻の部分が無い（`2027-01-03`。瞬間でなく日付なので動かさない）
 *   - 日付に直せない遠い値（`Date` の範囲の外）
 */
export function isoToLocalDateKey(iso: string, offsetAt: OffsetMinutesAt): string {
  if (typeof iso !== 'string') return '';
  const fallback = iso.split('T')[0];
  if (!iso.includes('T')) return fallback;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return fallback;
  const key = localPartsOf(ms, offsetAt).dateKey;
  return key.includes('NaN') ? fallback : key;
}

/** 履歴行の表示日付キー。`entry_date`優先、無ければ`created_at`（UTC）を端末ローカル日付へ */
export function rowToDateKey(row: DateKeySource): string {
  return recordDateKey(row, deviceOffsetMinutesAt);
}

/** `month`は1〜12 */
export function daysInMonth(year: number, month: number): number {
  return new Date(year, month, 0).getDate();
}

/** `month`は1〜12。その月の1日〜末日 */
export function monthDateKeyRange(year: number, month: number): DateKeyRange {
  return {
    from: `${year}-${pad2(month)}-01`,
    to: `${year}-${pad2(month)}-${pad2(daysInMonth(year, month))}`,
  };
}

export function yearDateKeyRange(year: number): DateKeyRange {
  return { from: `${year}-01-01`, to: `${year}-12-31` };
}

/** 分析画面が集計に使う期間。`matchesPeriod`が真になり得る日付キーを全て含む */
export function dateKeyRangeForPeriod(
  period: AnalyticsPeriod,
  anchorYear: number,
  anchorMonth: number,
  todayKey: string,
): DateKeyRange {
  if (period === 'today') return { from: todayKey, to: todayKey };
  if (period === 'year') return yearDateKeyRange(anchorYear);
  return monthDateKeyRange(anchorYear, anchorMonth);
}

/** 分析画面の期間判定（従来`analytics.tsx`内にあったものをそのまま移動） */
export function matchesPeriod(
  dateKey: string,
  period: AnalyticsPeriod,
  anchorYear: number,
  anchorMonth: number,
  todayKey: string,
): boolean {
  if (period === 'today') return dateKey === todayKey;
  const [ry, rm] = dateKey.split('-').map(Number);
  if (period === 'year') return ry === anchorYear;
  return ry === anchorYear && rm === anchorMonth;
}

export function isDateKeyInRange(dateKey: string, range: DateKeyRange): boolean {
  return dateKey >= range.from && dateKey <= range.to;
}

/** 日付キーを`days`日ずらす（ローカル日付の加減算。DSTの影響を受けないよう正午基準で計算） */
export function shiftDateKey(dateKey: string, days: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  return toDateKey(new Date(y, m - 1, d + days, 12));
}

/**
 * SQLの`created_at`（UTC文字列）に掛ける広めの範囲。
 * `created_at >= from AND created_at < toExclusive` の文字列比較で使う
 * （`YYYY-MM-DD`は`YYYY-MM-DD HH:MM:SS`・`YYYY-MM-DDTHH:MM:SS.sssZ`のどちらの接頭辞にもなる）。
 * 詳細はファイル先頭の「SQL側の範囲条件」。
 */
export function createdAtBoundsForRange(range: DateKeyRange): { from: string; toExclusive: string } {
  return { from: shiftDateKey(range.from, -1), toExclusive: shiftDateKey(range.to, 2) };
}

/**
 * `getHistoryInDateKeyRange`のWHERE句（bind順：entryFrom, entryTo, createdFrom, createdToExclusive）。
 * `entry_date`の空文字は`rowToDateKey`と同じく「無し」扱い。
 */
export const HISTORY_DATE_KEY_RANGE_WHERE_SQL = `
  (COALESCE(entry_date, '') <> '' AND entry_date >= ? AND entry_date <= ?)
  OR (COALESCE(entry_date, '') = '' AND created_at >= ? AND created_at < ?)`;

/** `HISTORY_DATE_KEY_RANGE_WHERE_SQL`へ渡すbind値 */
export function historyDateKeyRangeParams(range: DateKeyRange): [string, string, string, string] {
  const bounds = createdAtBoundsForRange(range);
  return [range.from, range.to, bounds.from, bounds.toExclusive];
}
