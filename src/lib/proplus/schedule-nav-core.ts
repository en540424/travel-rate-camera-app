/**
 * PP-02 予定の画面の日付の切り替えと、予定 ↔ 地図の導線の純粋関数（React・expo・時計・端末に依らない。`node --test` で検証）。
 *
 * - 日の並び（旅行の日程の日＋予定のある日）・最初に選ぶ日・前の日／次の日・選んだ日の予定
 * - 外から来る値（`date`・`event`・`place`。ウィジェット・Watch・他の画面のリンク）の検査：**信用しない**。形が違う・実在しない・今の旅行に無い値は「指定なし」と同じ（例外を投げない）
 * - 行き先（`pathname`・`params`）の組み立て：画面のファイルの中で文字列をつないで URL を作らない。画面は返った値を `router.push(internalHref(…))` へ渡すだけ
 * - 門（`navGate`）：閲覧できる状態か。**params を引数に取らない**（外から来る値が、門の判定に混ざらない）。門が閉じている時は、検査した結果も画面に出さない
 *
 * 時計は引数で受ける（`todayInTimeZone` の `nowMs`）。今日は**旅行の時刻帯**で決める（端末の時刻帯ではない。既存の `localDateIn`＝ウィジェットの「今日」と同じ式）。
 * 予定の保存の形（`TripEvent`・`Place`）・`trip-events-core` の既存の関数は変えない。
 */
import { WEEKDAY_SHORT_KEYS } from '@/i18n/weekday-keys';
import type { TypedTranslator } from '@/i18n';

import { eventFormTrip, eventTripRange, type EventFormTrip } from './events-screen-core';
import { routeAddParams, screenTripId, type OpenedTripGate, type OpenedTripLoad, type RouteTripId } from './opened-trip-core';
import { openableMapUrl } from './map-link-core';
import { proPlusCapability } from './proplus-permissions-core';
import { canViewProPlusData, type ProPlusAccess } from './proplus-access-core';
import { hasCoordinate, type Place } from './places-core';
import { localDateIn } from './proplus-projection-core';
import { isLive } from './proplus-v2-core';
import {
  continuesInto, continuingOn, endZone, eventRange, findOverlaps, groupEventsByDay, hasUsableEnd, isNotableOverlap, isValidTimeZone, localToDate, type EventDay, type TripEvent,
} from './trip-events-core';

// ─── 日付の表示 ───────────────────────────────────────────────────────────────────

/**
 * 日の見出し（例：「12月3日（水）」。英語の地域では日/月の並び＝`t` が決める）。予定の画面にあった `dayLabel` と同じ式（`YYYY-MM-DD` を UTC の日付として曜日を求める）。
 * 地域の書式（日付の並び）は辞書のキー `date.monthDayWeekday` を `t` が解決する（手書きの書式・`toLocale…` を使わない）
 */
export function formatDayLabel(date: string, t: TypedTranslator): string {
  const [y, m, d] = date.split('-').map(Number);
  const w = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return t('date.monthDayWeekday', { month: m, day: d, weekday: t(WEEKDAY_SHORT_KEYS[w]) });
}

// ─── 外から来る値の検査 ───────────────────────────────────────────────────────────

export const DATE_PARAM_MIN_YEAR = 1970;
export const DATE_PARAM_MAX_YEAR = 2100;

/** `YYYY-MM-DD`（半角数字 4-2-2・実在する日・1970〜2100 年）なら `true`。前後の空白・改行・全角・年月日の区切りの違いは偽 */
export function isRealDate(s: unknown): s is string {
  if (typeof s !== 'string') return false;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (y < DATE_PARAM_MIN_YEAR || y > DATE_PARAM_MAX_YEAR || mo < 1 || mo > 12 || d < 1) return false;
  return d <= new Date(Date.UTC(y, mo, 0)).getUTCDate();
}

/** `date` の検査。文字列 1 個で、`isRealDate` を満たす時だけその日。配列（`?date=a&date=b`）・数・未指定・不正は `null`（エラーにしない） */
export function parseDateParam(raw: unknown): string | null {
  return isRealDate(raw) ? raw : null;
}

/**
 * `event` の検査。今の旅行の、消されていない予定の id と**完全一致**した時だけその予定（前後の空白・大文字小文字の違い・配列・別の旅行・消された id は無視＝`null`）。
 * 旅行が決まっていない（`tripId` が `null`）時も `null`
 */
export function parseEventParam(raw: unknown, events: readonly TripEvent[], tripId: number | null): TripEvent | null {
  if (typeof raw !== 'string' || raw === '' || tripId === null) return null;
  return events.find((e) => e.id === raw && e.tripId === tripId && isLive(e)) ?? null;
}

/** `place` の検査。今の旅行の、消されていない場所の id と完全一致した時だけその場所（それ以外は `null`） */
export function parsePlaceParam(raw: unknown, places: readonly Place[], activeTripId: number | null): Place | null {
  if (typeof raw !== 'string' || raw === '' || activeTripId === null) return null;
  return places.find((p) => p.id === raw && p.tripId === activeTripId && isLive(p)) ?? null;
}

// ─── 門 ──────────────────────────────────────────────────────────────────────────

/**
 * 日の切り替え・外から来る値の反映・導線を出してよいか＝予定・場所を閲覧できる状態か（Pro+ の契約中か閲覧のみ・保存の読み込みが止まっていない）。
 * **params を受け取らない**：リンクの値があっても無くても、門の判定は同じ。閉じている時は、画面は検査の結果を使わない
 */
export function navGate(access: ProPlusAccess, blockedReason: string | null | undefined): { open: boolean } {
  return { open: canViewProPlusData(access) && !blockedReason };
}

/**
 * 予定・地図の画面で、案内だけを出す時（権限の表の入口が `upsell`）。順はほかの画面と同じ：読み込みの途中・読めない時は今の表示のまま、
 * 開いた旅行の判定より先。読み込みが済むまで決めない（契約切れの人も、読み込みの前はデータ無し＝`upsell` に見える）
 */
export function navUpsellOnly(a: { access: ProPlusAccess; status: string; blockedReason: string | null | undefined; deleteIncomplete: boolean | undefined }): boolean {
  return a.status === 'ready' && !a.blockedReason && !a.deleteIncomplete && proPlusCapability(a.access, 'event').entry === 'upsell';
}

// ─── 予定の行の短いメモと「地図で開く」（PP-09-B・設計書 pp09 §4-5） ──────────────────────

/** 地図のリンクを開ける場所（消されていない・`openableMapUrl` が値を返す）。旅行・座標は見ない（名前を出している場所と同じ引き方） */
export function openableLinkPlace(places: readonly Place[], placeId: string | null): Place | null {
  const place = placeId === null ? undefined : places.find((p) => p.id === placeId && isLive(p));
  return place !== undefined && openableMapUrl(place) !== null ? place : null;
}

/** メモの最初の空でない行（前後の空白は除く）。文字列でない・空なら null（保存ファイルの読み込みは memo の型まで確かめない） */
export function firstMemoLine(memo: unknown): string | null {
  if (typeof memo !== 'string') return null;
  return memo.split(/\r\n|\r|\n|\u2028|\u2029/).map((line) => line.trim()).find((line) => line !== '') ?? null;
}

/**
 * 予定の行に足すもの：短いメモ（予定のメモの最初の行 → 無ければ場所のメモの最初の行）と、「地図で開く」の場所。
 * 門（`navGate`）が閉じている時は、どちらも出さない（今までと同じ一覧）。アプリ内の「地図で見る」の条件（座標のある場所）とは別
 */
export function scheduleRowExtras(a: { open: boolean; placeId: string | null; memo: unknown; places: readonly Place[] }): { note: string | null; linkPlace: Place | null } {
  if (!a.open) return { note: null, linkPlace: null };
  const place = a.placeId === null ? undefined : a.places.find((p) => p.id === a.placeId && isLive(p));
  return { note: firstMemoLine(a.memo) ?? firstMemoLine(place?.memo), linkPlace: openableLinkPlace(a.places, a.placeId) };
}

// ─── 日の並び ─────────────────────────────────────────────────────────────────────

/** 旅行の日程をそのまま日の並びに足す日数の上限。これより長い旅行は、予定のある日だけを並べる（並びが長くなりすぎないように） */
export const TRIP_RANGE_MAX_DAYS = 60;

function addDays(date: string, n: number): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** 旅行の日程の日（`YYYY-MM-DD` が両方あり・実在し・開始 ≤ 終了・`TRIP_RANGE_MAX_DAYS` 日以内の時だけ。そうでなければ空） */
export function tripRangeDays(range: { startDate: string | null; endDate: string | null } | null): string[] {
  if (!range || !isRealDate(range.startDate) || !isRealDate(range.endDate) || range.startDate > range.endDate) return [];
  const out: string[] = [];
  for (let d = range.startDate; d <= range.endDate; d = addDays(d, 1)) {
    out.push(d);
    if (out.length > TRIP_RANGE_MAX_DAYS) return [];
  }
  return out;
}

/**
 * 1 件の予定が「続いている」日（始まりの日の次の日から）。出すかは `continuesInto` で決める（00:00 に終わる予定は、その日を足さない）。
 * 予定が始まりの日から `TRIP_RANGE_MAX_DAYS` 日を超える時は、続いている最後の日だけ（年の打ち間違いで並びが伸びないように）
 */
function continuingDates(e: TripEvent): string[] {
  const start = e.startsLocal.slice(0, 10);
  // 壊れた行（終わりが文字でない）でも落ちない
  const end = typeof e.endsLocal === 'string' ? e.endsLocal.slice(0, 10) : null;
  // 日をまたがない予定は、文字の比較だけで飛ばす（描画のたびに走るので、時刻帯の計算を増やさない）
  if (!end || end <= start || !isRealDateAnyYear(end)) return [];
  const last = continuesInto(e, end) ? end : addDays(end, -1);
  if (!continuesInto(e, last)) return [];
  if ((Date.parse(`${last}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86_400_000 > TRIP_RANGE_MAX_DAYS - 1) return [last];
  // 日数で止める（9999-12-31 の次の日は文字の大小が逆になるので、日付の比較だけでは止まらない）
  const out: string[] = [];
  for (let i = 1; i < TRIP_RANGE_MAX_DAYS; i += 1) {
    const d = addDays(start, i);
    if (!(d > start && d <= last)) break;
    out.push(d);
  }
  return out;
}

/** 日の並び：旅行の日程の日＋予定のある日（実在する日だけ）＋予定が続いている日。昇順・重複なし */
export function scheduleDayList(days: readonly EventDay[], range: { startDate: string | null; endDate: string | null } | null): string[] {
  const set = new Set<string>(tripRangeDays(range));
  for (const d of days) if (isRealDateAnyYear(d.date)) set.add(d.date);
  for (const event of days.flatMap((d) => d.events)) for (const date of continuingDates(event)) set.add(date);
  return [...set].sort();
}

/**
 * 日の並びに入れる予定の日の検査（年の範囲は見ない：1970 年より前・2100 年より後の予定も、日が実在すれば並べる）。
 * 既知の限界（直さない）：年 0000 の予定の一部（実測では 2 月 29 日）は日の並びに出ない（「すべて」の一覧には出る）。`Date.UTC` が 0〜99 年を 1900 年代として扱うため、日の実在の判定が合わない
 */
function isRealDateAnyYear(s: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  return mo >= 1 && mo <= 12 && d >= 1 && d <= new Date(Date.UTC(y, mo, 0)).getUTCDate();
}

/**
 * 「今日」を決める時刻帯：この旅行の、**今の時刻（`nowMs`）に一番近い予定**（開始の時刻で比べる。同じ距離なら id の小さい方）の時刻帯。
 * 予定が無い・その時刻帯の文字列が不正（`Intl` が受け付けない）な時は**端末の時刻帯**（`deviceTz`）。投げない。
 * 時刻帯が不正な予定の開始は、端末の時刻帯で求めて距離を比べる（その予定が一番近ければ、結果は端末の時刻帯）。開始の文字が読めない予定は比べない。
 * 作った順（配列の最後）には依らない（予定を後から足しても、今日の判断が不意に変わらない）。
 * 終わりの時刻帯が違う予定（H-X56）は、**終わりの瞬間とその時刻帯**の組も比べる（到着した後の「今日」を、出発地の日付にしない）。同じ予定で同じ距離なら始まりの側
 */
export function tripTimeZone(args: { events: readonly TripEvent[]; tripId: number | null; nowMs: number; deviceTz: string }): string {
  if (args.tripId === null) return args.deviceTz;
  let best: { tz: string; id: string; dist: number } | null = null;
  for (const e of args.events) {
    if (e.tripId !== args.tripId || !isLive(e)) continue;
    const valid = typeof e.tz === 'string' && isValidTimeZone(e.tz);
    const start = localToDate(e.startsLocal, valid ? e.tz : args.deviceTz, e.allDay);
    if (start === null) continue;
    const dist = Math.abs(start.getTime() - args.nowMs);
    if (best === null || dist < best.dist || (dist === best.dist && e.id < best.id)) best = { tz: valid ? e.tz : args.deviceTz, id: e.id, dist };
    const zone = endZone(e);
    if (zone === e.tz || !hasUsableEnd(e)) continue;
    const end = localToDate(e.endsLocal!, zone);
    if (end === null) continue;
    const endDist = Math.abs(end.getTime() - args.nowMs);
    if (endDist < best.dist || (endDist === best.dist && e.id < best.id)) best = { tz: zone, id: e.id, dist: endDist };
  }
  return best === null ? args.deviceTz : best.tz;
}

/** 今日（`YYYY-MM-DD`）を、旅行の時刻帯で決める。時計は引数。時刻帯が読めない時は UTC（ウィジェットの「今日」と同じ） */
export function todayInTimeZone(nowMs: number, tz: string | null | undefined): string {
  return localDateIn(nowMs, typeof tz === 'string' && isValidTimeZone(tz) ? tz : 'UTC');
}

/**
 * 契約中の、使用中の旅行の「今日」。旅行の「今日」は一番近い予定の時刻帯で決まるので、現地の時刻帯のホテルだけを先に入れると、
 * 家に居る間は、出発の日が来たかが 1 日ずれる。**開始日が来たかが端末の日付と食い違う間だけ**、端末の「今日」を使う。
 * 旅行ホーム・旅のしおり・「今日の流れ」は、この 1 つの値を見る（別々に決めると、同じ瞬間に違う日を出す）。予定の画面・「AI に相談」・ウィジェットは旅行の「今日」のまま
 */
export function departureToday(
  today: { date: string; tz: string }, startDate: string | null | undefined, nowMs: number, deviceTz: string,
): { date: string; tz: string } {
  if (startDate == null) return today;
  const date = todayInTimeZone(nowMs, deviceTz);
  return (today.date < startDate) === (date < startDate) ? today : { date, tz: deviceTz };
}

// ─── 選んだ日 ─────────────────────────────────────────────────────────────────────

export type DaySelection = { kind: 'all' } | { kind: 'day'; date: string };

export const ALL_DAYS: DaySelection = { kind: 'all' };

export function isSameSelection(a: DaySelection, b: DaySelection): boolean {
  return a.kind === b.kind && (a.kind === 'all' || (b.kind === 'day' && a.date === b.date));
}

/**
 * 最初に選ぶ日：予定の指定（`event` が有効＝その予定の日）→ `date` の指定が有効（日の並びに在る。その日に予定が無くても出す＝外から日を指定された時は、その日を見せる）
 * → **今日に予定が 1 件以上ある時だけ**今日 → 「すべて」（今日に予定が無い旅行中は、変更前と同じ一覧）。`date` と `event` の日が食い違う時は予定の日を優先する
 */
export function initialSelection(args: {
  dayList: readonly string[]; eventDay: string | null; dateParam: string | null; today: string | null;
  /** 予定のある日（`groupEventsByDay` の日）。今日を選ぶのは、今日に予定が 1 件以上ある時だけ */
  eventDays: readonly string[];
}): DaySelection {
  const { dayList } = args;
  for (const d of [args.eventDay, args.dateParam]) {
    if (d !== null && dayList.includes(d)) return { kind: 'day', date: d };
  }
  return autoSelection({ dayList, today: args.today, eventDays: args.eventDays });
}

/**
 * 自動の選び＝外から来る値が無い時に最初に選ぶ日：**今日に予定が 1 件以上ある時だけ**今日（日の並びに在る時）→ 「すべて」。
 * 画面はこの結果を、旅行と今日の組ごとに 1 回だけ決めて覚える（`buildScheduleView` の `settle`。予定の増減では動かさない）
 */
export function autoSelection(args: { dayList: readonly string[]; today: string | null; eventDays: readonly string[] }): DaySelection {
  if (args.today !== null && args.dayList.includes(args.today) && args.eventDays.includes(args.today)) return { kind: 'day', date: args.today };
  return ALL_DAYS;
}

/** 自動の選びを 1 回だけ決める組の印：旅行と今日（旅行の時刻帯の日付）。どちらかが変わったら新しい組＝決め直す（日付が変わった・旅行を切り替えた） */
export function scheduleAutoKey(tripId: number | null, today: string | null): string {
  return `trip:${tripId === null ? '-' : tripId}|today:${today === null ? '-' : today}`;
}

/** 自動で（利用者が選ぶ前に）選ばれた日のチップを見える所へ送る、1 回ごとの印：自動の選びの組と、外から来る値の組（どちらかが変わったら送り直す） */
export function scheduleRevealKey(autoKey: string, params: string): string {
  return `${autoKey}#${params}`;
}

/** 前の日・次の日。並びの端では止まる（`null`＝動けない。前の日の端から「すべて」へは戻らない）。「すべて」からは、次の日が先頭の日・前の日は無い */
export function stepSelection(dayList: readonly string[], sel: DaySelection, dir: -1 | 1): DaySelection | null {
  if (dayList.length === 0) return null;
  if (sel.kind === 'all') return dir === 1 ? { kind: 'day', date: dayList[0] } : null;
  const i = dayList.indexOf(sel.date);
  if (i >= 0) {
    const j = i + dir;
    return j >= 0 && j < dayList.length ? { kind: 'day', date: dayList[j] } : null;
  }
  // 並びに無い日（予定が消えた後など）：その日の前後で最も近い日へ
  const target = dir === 1 ? dayList.find((d) => d > sel.date) : [...dayList].reverse().find((d) => d < sel.date);
  return target === undefined ? null : { kind: 'day', date: target };
}

/** 重なりの注意を出す組（H-X56）。`findOverlaps` の組のうち、片方だけが長い滞在の組を外す。件数の知らせと行の印は、同じこの組から作る */
export function scheduleOverlaps(days: readonly EventDay[]): [TripEvent, TripEvent][] {
  // 予定ごとの範囲は 1 回だけ求める（重なる組が多い旅行で、同じ予定の時刻帯の計算を組の数だけ繰り返さない）
  const ranges = new Map<TripEvent, ReturnType<typeof eventRange>>();
  const rangeOf = (e: TripEvent) => {
    let r = ranges.get(e);
    if (r === undefined) ranges.set(e, (r = eventRange(e)));
    return r;
  };
  return findOverlaps(days.flatMap((d) => d.events)).filter(([a, b]) => isNotableOverlap(a, b, rangeOf));
}

export type ScheduleView = {
  /** 門が開いているか（`navGate`）。閉じている時は日の並び・選択・目立たせる予定を出さない（`dayList` は空・選択は「すべて」・`targetEventId` は null） */
  open: boolean;
  dayList: string[];
  selection: DaySelection;
  /** 出す日ごとの予定。**「すべて」の時は、渡された `days` そのもの**（今までの一覧と同じ中身・並び）。続いている予定だけの日は、予定が空のその日を 1 件返す */
  visibleDays: readonly EventDay[];
  /** 選んだ日に予定が無い（始まる予定も続いている予定も無い）時のその日（空の表示を出す）。それ以外は null */
  emptyDay: string | null;
  /** 選んだ日の「続いている予定」（始まりの日がその日より前。H-X56）。「すべて」と門が閉じている時は空 */
  continuing: readonly TripEvent[];
  /** 目立たせる予定の id（`event` が有効な時だけ） */
  targetEventId: string | null;
  prev: DaySelection | null;
  next: DaySelection | null;
  /**
   * 選びの出どころ。'picked'＝利用者が選んだ日・'params'＝外から来る値（`event`・`date`）の日・'auto'＝覚えた自動の選び（今日／すべて）・
   * 'live'＝まだ覚えていない自動の選び（読み込み中・決める直前。今の予定で決めた値）・'closed'＝門が閉じている
   */
  source: 'picked' | 'params' | 'auto' | 'live' | 'closed';
  /** 今の予定で決めた自動の選び（外から来る値は含まない）。`settle` が true の時に、画面が旅行と今日の組（`scheduleAutoKey`）といっしょに覚える */
  auto: DaySelection;
  /** 自動の選びを今、覚えてよい（門が開き・読み込みが済み・旅行があり・まだ覚えていない／覚えた日が日の並びから消えた）。画面は true の時に 1 回だけ覚える */
  settle: boolean;
};

/**
 * 予定の画面の表示を決める。`picked`：利用者が操作して選んだ日（無ければ null）。並びに無い日の選びは使わない（予定が消えた後など）。
 * 外から来る値（`rawDate`・`rawEvent`）は、**門が開いている時だけ**検査して使う。
 *
 * 選びの優先：利用者が選んだ日（`picked`）→ 外から来る値の日（毎回検査する。`event` は読み込みの後でないと引けない）→ **覚えた自動の選び**（`auto`）→ 今の予定で決めた自動の選び。
 * 自動の選び（今日／すべて）は、画面が**旅行と今日の組ごとに 1 回だけ**覚える（`settle`）：覚えた後は、予定が増えても減っても動かさない
 * （今日の予定を足した・消した・別の画面で変えて戻った、で選んだ日が勝手に変わらない）。**読み込みが済む前（`loaded` が false）は覚えない**
 * （予定がまだ空の間に「すべて」で決め打ちして、読み込み後の今日を逃さない）。覚えた日が日の並びから消えた時は、決め直す（`pickedOk` と同じ扱い）。
 * `auto`・`loaded` を渡さない呼び方は「覚えていない・読み込み前」（`settle` は false・選びは今の予定で決める）
 */
export function buildScheduleView(args: {
  open: boolean;
  /** `groupEventsByDay(events, tripId)` の結果（今までの画面と同じ式） */
  days: readonly EventDay[];
  events: readonly TripEvent[];
  tripId: number | null;
  range: { startDate: string | null; endDate: string | null } | null;
  rawDate: unknown;
  rawEvent: unknown;
  today: string | null;
  picked: DaySelection | null;
  /** 画面が覚えている自動の選び（今の旅行と今日の組のもの。組が違えば画面が null を渡す） */
  auto?: DaySelection | null;
  /** 保存の読み込みが済んでいるか（`status === 'ready'`） */
  loaded?: boolean;
}): ScheduleView {
  if (!args.open) {
    return { open: false, continuing: [], dayList: [], selection: ALL_DAYS, visibleDays: args.days, emptyDay: null, targetEventId: null, prev: null, next: null, source: 'closed', auto: ALL_DAYS, settle: false };
  }
  const dayList = scheduleDayList(args.days, args.range);
  const target = parseEventParam(args.rawEvent, args.events, args.tripId);
  const eventDay = target ? target.startsLocal.slice(0, 10) : null;
  const eventDays = args.days.map((d) => d.date);
  const dateParam = parseDateParam(args.rawDate);
  const initial = initialSelection({ dayList, eventDay, dateParam, today: args.today, eventDays });
  // 外から来る値だけで決まる日（決まらなければ「すべて」の値が返るが、`today` が null なので今日は混ざらない）。これが day の時は、自動の選びより優先する
  const fromParams = initialSelection({ dayList, eventDay, dateParam, today: null, eventDays: [] }).kind === 'day';
  const autoNow = fromParams ? autoSelection({ dayList, today: args.today, eventDays }) : initial;
  const stored = args.auto ?? null;
  const storedOk = stored !== null && (stored.kind === 'all' || dayList.includes(stored.date));
  const pickedOk = args.picked !== null && (args.picked.kind === 'all' || dayList.includes(args.picked.date));
  const selection = pickedOk ? (args.picked as DaySelection) : fromParams ? initial : storedOk ? (stored as DaySelection) : autoNow;
  const source = pickedOk ? 'picked' : fromParams ? 'params' : storedOk ? 'auto' : 'live';
  // 続いている予定は、日の並びと同じ `days`（開いている旅行の生きている予定）から決める
  const continuing = selection.kind === 'day' ? continuingOn(args.days.flatMap((d) => d.events), selection.date) : [];
  // 続いている予定だけの日は、予定が空のその日を 1 件返す（画面の描き方を 1 通りにする）
  const onlyContinuing = selection.kind === 'day' && continuing.length > 0 && args.days.every((d) => d.date !== selection.date);
  const visibleDays = selection.kind === 'all' ? args.days : onlyContinuing ? [{ date: selection.date, events: [] }] : args.days.filter((d) => d.date === selection.date);
  return {
    open: true,
    dayList,
    selection,
    visibleDays,
    emptyDay: selection.kind === 'day' && visibleDays.length === 0 ? selection.date : null,
    continuing,
    targetEventId: target ? target.id : null,
    prev: stepSelection(dayList, selection, -1),
    next: stepSelection(dayList, selection, 1),
    source,
    auto: autoNow,
    settle: args.loaded === true && args.tripId !== null && !storedOk,
  };
}

/**
 * 外から来る値の組（`date`・`event`）の変わり目の印。これが変わったら、前の操作の選びを使わない（同じ画面にリンクで入り直した時）。
 * H-X25 5-B B3b：`tripId`（出している旅行。省略＝旅行を数えない）が違えば別の組（旅行を変えて開き直しても、前の旅行で選んだ日を使わない）。省略した呼び出しの印は今まで通り
 */
export function paramKey(rawDate: unknown, rawEvent: unknown, tripId?: number | null): string {
  const one = (v: unknown) => (typeof v === 'string' ? `s:${v}` : v === undefined ? 'u' : 'x');
  const base = `${one(rawDate)}|${one(rawEvent)}`;
  return tripId === undefined ? base : `${base}|t:${tripId === null ? '-' : tripId}`;
}

// ─── 行き先（`router.push(internalHref(…))` へ渡す値） ────────────────────────────────

export const SCHEDULE_PATHNAME = '/proplus/schedule' as const;
export const MAP_PATHNAME = '/proplus/map' as const;

export type ScheduleHref = { pathname: typeof SCHEDULE_PATHNAME; params: { date: string; event: string; tripId?: string } };
export type MapHref = { pathname: typeof MAP_PATHNAME; params: { place: string; tripId?: string } };

/**
 * 予定の画面へ（その予定の日を選び、その予定を目立たせる）。ウィジェット・Watch が開く形（`/proplus/schedule?date=YYYY-MM-DD&event=<id>`）と同じ。
 * H-X25 5-B の通しの独立監査 中-2：`tripId`＝その予定の旅行・`activeTripId`＝使用中の旅行（省くと `tripId` と同じ）。予定の旅行が使用中の旅行と**違う**時だけ、行き先へ `tripId` を足す
 * （予定の画面が、使用中の旅行でなくその旅行の予定を選ぶための引数。足さないと、終了した旅行の予定は「見つからない」）。同じ時・`tripId` を渡さない時は今まで通り（`date`・`event` だけ）
 */
export function scheduleHref(e: Pick<TripEvent, 'id' | 'startsLocal'>, tripId: number | null = null, activeTripId: number | null = tripId): ScheduleHref {
  if (tripId !== null && tripId !== activeTripId) return { pathname: SCHEDULE_PATHNAME, params: { date: e.startsLocal.slice(0, 10), event: e.id, tripId: String(tripId) } };
  return { pathname: SCHEDULE_PATHNAME, params: { date: e.startsLocal.slice(0, 10), event: e.id } };
}

/**
 * 場所を地図で開く値。**座標のある・消されていない・`tripId` の旅行の場所だけ**（無ければ null＝導線を出さない）。
 * 地図の画面が受け取る時の検査（`parsePlaceParam`）と同じ旅行の場所。
 * H-X25 5-B：`tripId`＝予定の画面が開いている旅行（経路の旅行が先・無ければ使用中の旅行）。`activeTripId`＝使用中の旅行（省くと `tripId` と同じ）。
 * 開いている旅行が使用中の旅行と**違う**時だけ、行き先へ `tripId` を足す（地図が、使用中の旅行でなくその旅行の場所を選ぶための引数。地図の画面は B3b で `tripId` を読む）。同じ時は今まで通り `place` だけ
 */
export function placeMapHref(placeId: string | null, places: readonly Place[], tripId: number | null, activeTripId: number | null = tripId): MapHref | null {
  if (placeId === null) return null;
  const p = parsePlaceParam(placeId, places, tripId);
  if (p === null || !hasCoordinate(p)) return null;
  return tripId !== activeTripId && tripId !== null
    ? { pathname: MAP_PATHNAME, params: { place: p.id, tripId: String(tripId) } }
    : { pathname: MAP_PATHNAME, params: { place: p.id } };
}

/**
 * 予定の画面から場所を地図で開く値（H-X25 5-B B3b）。`placeMapHref` と同じ場所（座標のある・消されていない・`tripId` の旅行の場所）だけ。
 * **経路の引数 `tripId` で旅行を開いている時は、行き先へ `tripId` を足す**（`routeAddParams`。足さないと、地図は使用中の旅行の地図を開く）。
 * 経路が無い時は今まで通り `place` だけ。`tripId` は予定の画面が出している旅行（開いている旅行）。使用中の旅行は使わない
 */
export function routeMapHref(placeId: string | null, places: readonly Place[], route: RouteTripId, tripId: number): MapHref | null {
  const base = placeMapHref(placeId, places, tripId);
  return base === null ? null : { pathname: MAP_PATHNAME, params: routeAddParams(route, { place: base.params.place }) };
}

// ─── 開いている旅行（H-X25 5-B B3b：予定・地図の画面） ───────────────────────────────

/** 予定の画面の状態：旅行の行を読んでいる（`loading`）・見つからない旅行（`tripNotFound`：形が違う・消えた・読めない）・旅行なし（`noTrip`）・開く旅行（`ready`） */
export type ScheduleScreenState =
  | { kind: 'loading' }
  | { kind: 'tripNotFound' }
  | { kind: 'noTrip' }
  | { kind: 'ready'; tripId: number };

/**
 * 予定の画面の、旅行についての状態（上から順に最初に当たったもの）。`tripId`：一覧に出す旅行（`screenTripId`：経路の旅行 → 形が違えば null → 経路が無ければ使用中の旅行）。
 * `openedGate`：経路で開いた旅行の行を読み終えたか（`openedTripView().gate`。省略＝`ready`＝経路で旅行を開いていない）。
 * 旅行の行を読んでいる間・見つからない旅行は、使用中の旅行が無い案内（`noTrip`）より先（形が違う引数は `tripId` が null で来る。使用中の旅行へ落とさない）
 */
export function resolveScheduleScreen(i: { tripId: number | null; openedGate?: OpenedTripGate }): ScheduleScreenState {
  if (i.openedGate === 'loading') return { kind: 'loading' };
  if (i.openedGate === 'missing') return { kind: 'tripNotFound' };
  if (i.tripId === null) return { kind: 'noTrip' };
  return { kind: 'ready', tripId: i.tripId };
}

/**
 * 地図の画面の、旅行についての状態。予定の画面と違い、旅行が無くても地図は開く（今まで通り：使用中の旅行が無ければ「すべての旅行」の場所を出す）ので `noTrip` は無く、
 * `ready` の `tripId` は null がありうる。旅行の行を読んでいる間・見つからない旅行（形が違う引数を含む）は、地図も場所も出さない
 */
export type MapScreenState = { kind: 'loading' } | { kind: 'tripNotFound' } | { kind: 'ready'; tripId: number | null };

export function resolveMapScreen(i: { tripId: number | null; openedGate?: OpenedTripGate }): MapScreenState {
  if (i.openedGate === 'loading') return { kind: 'loading' };
  if (i.openedGate === 'missing') return { kind: 'tripNotFound' };
  return { kind: 'ready', tripId: i.tripId };
}

/**
 * 予定の画面が開いている旅行の、終了の印と期間（日程）。旅行は `screenTripId`（経路の旅行 → 形が違えば無し → 経路が無ければ使用中の旅行）。
 * 期間は `eventFormTrip`・`eventTripRange`（予定の編集と同じ式）：使用中の旅行と同じ id なら使用中の行・違えば読んだ行（読み終えていて id が同じ時だけ）。行が無ければ `range` は null。
 * **終了の印**（`ended`）：読んだ行が終了している時だけ（使用中の旅行と同じ id の時は、行を待たず使用中の旅行として扱う＝終了していない。`openedTripView` と同じ決め）。
 * 画面は `ended` の時、**今日の自動の選びと `scheduleAutoKey`**（今日の日付を含む）を切る（終了した旅行に「今日」は無い）
 */
export function scheduleTripSpan(args: { route: RouteTripId; activeTrip: EventFormTrip | null; loaded: OpenedTripLoad }): {
  ended: boolean; range: { startDate: string | null; endDate: string | null } | null;
} {
  const tripId = screenTripId(args.route, args.activeTrip?.id ?? null);
  if (tripId === null) return { ended: false, range: null };
  const row = eventFormTrip({ formTripId: tripId, activeTrip: args.activeTrip, loaded: args.loaded });
  const range = row === null ? null : eventTripRange({ formTripId: tripId, activeTrip: row }) ?? null;
  const sameAsActive = args.activeTrip !== null && args.activeTrip.id === tripId;
  const loadedRow = args.loaded.status === 'ready' ? args.loaded.trip : null;
  return { ended: !sameAsActive && loadedRow !== null && loadedRow.id === tripId && loadedRow.ended, range };
}

// ─── 場所 → 予定 ──────────────────────────────────────────────────────────────────

/** 場所の画面に出す予定の最大の件数（それより多い分は「さらに n 件」） */
export const PLACE_EVENTS_MAX = 5;

export type PlaceEventRow = { id: string; title: string; sub: string; href: ScheduleHref };

/**
 * 「この場所の予定」。今の旅行の、消されていない予定のうち、この場所を指すもの。**予定の画面の一覧（`groupEventsByDay`）と同じ順**（日 → 終日が先 → 始まりの瞬間 → 開始の文字 → 題）に最大 `PLACE_EVENTS_MAX` 件・残りは `more`。
 * 並びは `groupEventsByDay` の結果をそのまま使い、ここでは並べ直さない（比べる式を 2 つ持たない＝予定の画面とこの一覧の順が食い違わない）。始まりの瞬間も開始の文字も同じ予定の中は題の順（`localeCompare`＝端末の言語の規則）で、予定の画面と同じ。
 * 題も同じなら入力の配列の順（予定の画面も同じ）。比べ方を変える時は `groupEventsByDay` の 1 か所で変える（`schedule-nav-core.test.mjs` が両方の順を固定する）。
 * 0 件なら `total` が 0（画面は節を出さない）。行の題は予定の画面と同じ（時刻＋題）・副は日の見出し。
 * `activeTripId`：使用中の旅行。**数える旅行**は `placeTripId`（**場所自身の旅行**。H-X25 5-B の通しの独立監査 中-2：終了した旅行の場所を開いても、その旅行の予定が出る）。
 * `placeTripId` を省く・null（旅行を持たない場所）の時は使用中の旅行（今まで通り）。場所の旅行が使用中の旅行と違う時だけ、各行の行き先へ `tripId` を足す（`scheduleHref`）。
 * `timeOf`：予定の時刻の文字（画面が `formatEventTimeLocal(e, t, REGION_FORMAT.clock, language)` を渡す。表示用の書式の関数は `lib/proplus` から import しない＝保存・通知の計算へ入れない）
 */
export function placeEventsSection(args: {
  events: readonly TripEvent[]; placeId: string | null; activeTripId: number | null; placeTripId?: number | null;
  t: TypedTranslator; timeOf: (e: TripEvent) => string;
}): { total: number; rows: PlaceEventRow[]; more: number } {
  const tripId = args.placeTripId ?? args.activeTripId;
  if (args.placeId === null || tripId === null) return { total: 0, rows: [], more: 0 };
  // 生きている予定・場所の旅行だけを取り出し、日ごとにまとめる（`groupEventsByDay`）。並びはそのまま使う（予定の画面と同じ順。ここで並べ直さない）
  const list = groupEventsByDay(args.events.filter((e) => e.placeId === args.placeId), tripId).flatMap((d) => d.events);
  const rows = list.slice(0, PLACE_EVENTS_MAX).map((e) => ({
    id: e.id,
    title: args.t('proplus.event.rowTitle', { time: args.timeOf(e), title: e.title ?? '' }),
    sub: formatDayLabel(e.startsLocal.slice(0, 10), args.t),
    href: scheduleHref(e, tripId, args.activeTripId),
  }));
  return { total: list.length, rows, more: list.length - rows.length };
}
