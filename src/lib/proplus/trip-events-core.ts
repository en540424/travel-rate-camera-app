/**
 * Pro+ 旅行スケジュール：予定の純粋ロジック（import 0件・`node --test`で検証）。
 *
 * 既存の「買い物カレンダー」（記録＝過去の買い物を日付で表示）とは別物で、これから行く予定を管理する。
 * 予定は記録（conversion_history）に入れない（保存上限・分析・CSV・予算集計に影響させないため。設計書§3-1）。
 *
 * 時刻の規則（設計書§3-2）：現地の壁時計（`YYYY-MM-DDTHH:mm`）＋IANAタイムゾーンで持つ。
 * 端末の時刻設定・現在地に依存しない。絶対時刻が要る時（端末カレンダーへの追加）だけ変換する。
 *
 * 利用者に見せる文（検証のエラー・警告、時間の表示、端末カレンダーのメモ）は、呼び出し側が渡す翻訳関数 `t` で作る
 * （GX-07。ここは `useT`・`getT` を呼ばない。型だけを import するので、実行時の import は 0 件のまま）。
 */
import type { MessageKey, TypedTranslator } from '@/i18n';

export const EVENT_KINDS = ['sightseeing', 'shopping', 'meal', 'reservation', 'transport', 'other'] as const;
export type EventKind = (typeof EVENT_KINDS)[number];

/** 予定の種類の表示名の辞書キー。画面では `t(EVENT_KIND_KEYS[kind])`（`eventKindLabel` でも引ける） */
export const EVENT_KIND_KEYS: Record<EventKind, MessageKey> = {
  sightseeing: 'proplus.event.kind.sightseeing',
  shopping: 'proplus.event.kind.shopping',
  meal: 'proplus.event.kind.meal',
  reservation: 'proplus.event.kind.reservation',
  transport: 'proplus.event.kind.transport',
  other: 'proplus.event.kind.other',
};

export function eventKindLabel(kind: EventKind, t: TypedTranslator): string {
  return t(EVENT_KIND_KEYS[kind]);
}

export type TripEvent = {
  id: string;
  tripId: number;
  kind: EventKind;
  title: string;
  /** 終日なら `YYYY-MM-DD`、時刻ありなら `YYYY-MM-DDTHH:mm`（現地の壁時計） */
  startsLocal: string;
  /** 終了（任意）。形式はstartsLocalと同じ */
  endsLocal: string | null;
  /** IANAタイムゾーン（例：Europe/Paris）。始まりの時刻帯 */
  tz: string;
  /** 終わりの IANA タイムゾーン（H-X56）。無い・null は `tz` と同じ。値がある時だけ書く（古い行には欄が無い） */
  endsTz?: string | null;
  allDay: boolean;
  placeId: string | null;
  memo: string;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
};

/**
 * 時刻の計算・表示へ渡す、組み立てた値の形。`endsTz` の欄は**必須**（値は null・undefined でもよい）：
 * 保存の行（`TripEvent`）はそのまま渡せ、組み立てた値で `endsTz` を落とすと型で止まる。
 */
export type EventTimes = Pick<TripEvent, 'startsLocal' | 'endsLocal' | 'allDay' | 'tz'> & { endsTz: string | null | undefined };

export const EVENT_TITLE_MAX = 80;
export const EVENT_MEMO_MAX = 1000;
export const DEFAULT_DURATION_MIN = 60;

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DATETIME_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;

type Parts = { y: number; mo: number; d: number; h: number; mi: number };

function validCalendarDate(y: number, mo: number, d: number): boolean {
  if (mo < 1 || mo > 12 || d < 1) return false;
  const days = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  return d <= days;
}

/** 現地時刻の文字列を分解する。形式・日付が不正ならnull。allDayなら日付だけを受け付ける。 */
export function parseLocal(s: string, allDay: boolean): Parts | null {
  if (allDay) {
    const m = DATE_RE.exec(s);
    if (!m) return null;
    const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    return validCalendarDate(y, mo, d) ? { y, mo, d, h: 0, mi: 0 } : null;
  }
  const m = DATETIME_RE.exec(s);
  if (!m) return null;
  const [y, mo, d, h, mi] = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4]), Number(m[5])];
  if (!validCalendarDate(y, mo, d) || h > 23 || mi > 59) return null;
  return { y, mo, d, h, mi };
}

/** 時刻帯ごとの整形器。作るのが重いので 1 回だけ作る（時刻帯を名指しするので、端末の時刻帯が変わっても答えは同じ） */
const formatters = new Map<string, Intl.DateTimeFormat>();

/** 読めない時刻帯は投げる（覚えない） */
function formatterOf(tz: string): Intl.DateTimeFormat {
  let f = formatters.get(tz);
  if (f === undefined) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
    });
    formatters.set(tz, f);
  }
  return f;
}

export function isValidTimeZone(tz: string): boolean {
  if (!tz) return false;
  try {
    formatterOf(tz);
    return true;
  } catch {
    return false;
  }
}

/** あるUTC時刻における、そのタイムゾーンの壁時計（分単位）をUTCのミリ秒として表したもの。 */
function wallClockMs(utcMs: number, tz: string): number {
  const p: Record<string, number> = {};
  for (const part of formatterOf(tz).formatToParts(new Date(utcMs))) if (part.type !== 'literal') p[part.type] = Number(part.value);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
}

/**
 * 現地の壁時計＋タイムゾーン → 絶対時刻（Date）。
 * 夏時間の開始で存在しない時刻（例：02:30）は、その直後の有効な時刻へ進める。重複する時刻は早い方。
 */
export function localToDate(local: string, tz: string, allDay = false): Date | null {
  const p = parseLocal(local, allDay);
  if (!p || !isValidTimeZone(tz)) return null;
  const target = Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi);
  // 境界の前後（±1日）のオフセットで候補を2つ作る。夏時間の切替は1日に高々1回なので、どちらかが正しいオフセット
  const offsetAt = (ms: number) => wallClockMs(ms, tz) - ms;
  const candidates = [target - offsetAt(target - 86400_000), target - offsetAt(target + 86400_000)];
  const valid = candidates.filter((c) => wallClockMs(c, tz) === target);
  // 重複する時刻（秋）は早い方。存在しない時刻（春）は、切替前のオフセットで求めた方（＝直後の有効な時刻）
  return new Date(valid.length ? Math.min(...valid) : Math.max(...candidates));
}

export type EventInput = {
  tripId: number;
  kind?: EventKind;
  title: string;
  startsLocal: string;
  endsLocal?: string | null;
  tz: string;
  /** 終わりのタイムゾーン（H-X56）。**必須**（渡し忘れを型で止める）。始まりと同じなら null */
  endsTz: string | null;
  allDay?: boolean;
  placeId?: string | null;
  memo?: string;
};

export type EventValidation =
  /** `value.endsTz` は正規化した値（要らない時は null）。行へ欄を書くかは保存の側（`addEvent`・`updateEvent`）が決める */
  | { ok: true; value: Omit<TripEvent, 'id' | 'createdAt' | 'updatedAt' | 'deletedAt' | 'endsTz'> & { endsTz: string | null }; warnings: string[] }
  | { ok: false; errors: string[] };

/**
 * 予定の入力を検証する。
 * trip（任意）を渡すと、旅行の期間（`YYYY-MM-DD`）から外れた予定に警告を出す（保存は止めない）。
 */
export function validateEventInput(
  input: EventInput,
  t: TypedTranslator,
  trip?: { startDate: string | null; endDate: string | null },
): EventValidation {
  const errors: string[] = [];
  const allDay = input.allDay ?? false;
  const title = titleText(input).trim();
  if (title === '') errors.push(t('proplus.event.error.titleRequired'));
  if (title.length > EVENT_TITLE_MAX) errors.push(t('proplus.event.error.titleTooLong', { max: EVENT_TITLE_MAX }));
  const memo = (input.memo ?? '').trim();
  if (memo.length > EVENT_MEMO_MAX) errors.push(t('proplus.place.error.memoTooLong', { max: EVENT_MEMO_MAX }));
  const kind = input.kind ?? 'other';
  if (!EVENT_KINDS.includes(kind)) errors.push(t('proplus.event.error.kindInvalid'));
  if (!isValidTimeZone(input.tz)) errors.push(t('proplus.event.error.tzInvalid'));
  const start = parseLocal(input.startsLocal, allDay);
  let endsLocal = input.endsLocal?.trim() ? input.endsLocal.trim() : null;
  const rawEndsTz = input.endsTz?.trim() || null;
  // 終日・終わりなし・始まりと同じ時刻帯は null に揃える（H-X56 §2-1）。大文字小文字だけの違いも同じ時刻帯（別名〈Asia/Kolkata と Asia/Calcutta〉は揃えない）
  const sameZone = rawEndsTz !== null && rawEndsTz.toLowerCase() === input.tz?.toLowerCase();
  const endsTz = allDay || endsLocal === null || sameZone ? null : rawEndsTz;
  if (!start) {
    // 開始の時刻だけが空（`日付T`）で終わりの時刻がある時は、形の文の代わりに理由を出す
    const startTimeMissing = !allDay && input.startsLocal.endsWith('T') && /T./.test(endsLocal ?? '');
    errors.push(allDay ? t('proplus.event.error.dateFormat') : startTimeMissing ? t('proplus.event.error.startTimeRequired') : t('proplus.event.error.startFormat'));
  }
  if (endsTz !== null && !isValidTimeZone(endsTz)) errors.push(t('proplus.event.error.endTzInvalid'));
  if (endsLocal !== null) {
    const end = parseLocal(endsLocal, allDay);
    if (!end) {
      // `日付T`＝終了日か終了のタイムゾーンがあるのに、終了の時刻が空（0:00 などを補わない）
      const timeMissing = !allDay && endsLocal.endsWith('T');
      const cut = allDay ? -1 : endsLocal.lastIndexOf('T');
      const endDate = cut < 0 ? endsLocal : endsLocal.slice(0, cut);
      const startDate = input.startsLocal.split('T')[0];
      if (timeMissing) errors.push(t('proplus.event.error.endTimeRequiredSwitch'));
      // 開始と同じ日付の誤りは、開始の側の文だけ（入れていない終了日の誤りを出さない）
      // 日付の部分を持たない形（時刻ありで `T` が無い）は、形の文のまま
      if ((allDay || cut >= 0) && parseLocal(endDate, true) === null && endDate !== startDate) errors.push(t('proplus.event.error.endDateFormat'));
      else if (!timeMissing) errors.push(t('proplus.event.error.endFormat'));
    } else if (start) {
      if (endsTz === null) {
        // 同じ時刻帯は文字で比べる（翌日へ送らない）
        if (endsLocal < input.startsLocal) errors.push(!allDay && rawEndsTz === null ? t('proplus.event.error.endBeforeStartHint') : t('proplus.event.error.endBeforeStart'));
      } else {
        // 時刻帯が違う時は瞬間で比べる（前の日の日付に着く便がある）
        const from = localToDate(input.startsLocal, input.tz);
        const to = localToDate(endsLocal, endsTz);
        // 終わりの日付が始まりと同じなら、終了日の入れ忘れが多い（東京 23:55 → バンコク 05:00）ので、終了日の案内を出す
        if (from && to && to.getTime() < from.getTime()) {
          errors.push(endsLocal.slice(0, 10) === input.startsLocal.slice(0, 10) ? t('proplus.event.error.endBeforeStartHint') : t('proplus.event.error.endBeforeStart'));
        }
      }
    }
  }
  if (errors.length) return { ok: false, errors };
  // 終日の終了日が開始日と同じなら、終了日なしと同じ
  if (allDay && endsLocal === input.startsLocal) endsLocal = null;

  const warnings: string[] = [];
  const day = input.startsLocal.slice(0, 10);
  if (trip?.startDate && day < trip.startDate) warnings.push(t('proplus.event.warning.beforeTrip'));
  // 終わりの現地の日が旅行の後でも同じ文（二重には出さない）
  if (trip?.endDate && (day > trip.endDate || (endsLocal !== null && endsLocal.slice(0, 10) > trip.endDate))) warnings.push(t('proplus.event.warning.afterTrip'));
  return {
    ok: true,
    warnings,
    value: {
      tripId: input.tripId, kind, title, startsLocal: input.startsLocal, endsLocal, tz: input.tz, endsTz, allDay,
      placeId: input.placeId ?? null, memo,
    },
  };
}

/** 並び・重複の確認に使う題。保存のファイルの題が欠けた・文字でない予定でも落とさない（値は直さず、そのまま保存し直せる） */
function titleText(e: Pick<TripEvent, 'title'>): string {
  return typeof e.title === 'string' ? e.title : '';
}

function normalizeTitle(s: string): string {
  return s.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ');
}

/** 同じ旅行・同じ開始・同じタイトル（表記ゆれを除く）の予定。重複登録の確認に使う。 */
export function findDuplicate(events: TripEvent[], candidate: Pick<TripEvent, 'tripId' | 'title' | 'startsLocal' | 'tz'>, excludeId?: string): TripEvent | null {
  const t = normalizeTitle(titleText(candidate));
  return events.find((e) =>
    e.deletedAt === null && e.id !== excludeId && e.tripId === candidate.tripId &&
    e.startsLocal === candidate.startsLocal && e.tz === candidate.tz && normalizeTitle(titleText(e)) === t) ?? null;
}

/** 終わりの時刻帯。終日は `tz`（行に `endsTz` が残っていても見ない）。終わりの変換は全部これを通す */
export function endZone(e: TripEvent | EventTimes): string {
  return e.allDay ? e.tz : e.endsTz ?? e.tz;
}

/** 予定の開始・終了（絶対時刻）。終了が無ければ時刻ありは既定の長さ、終日は翌日0時。読めない値（終わりの時刻帯を含む）は null */
export function eventRange(e: TripEvent | EventTimes): { start: Date; end: Date } | null {
  const start = localToDate(e.startsLocal, e.tz, e.allDay);
  if (!start) return null;
  if (e.allDay) {
    const last = e.endsLocal ?? e.startsLocal;
    const lastStart = localToDate(last, e.tz, true);
    if (!lastStart) return null;
    const [y, mo, d] = last.split('-').map(Number);
    const next = new Date(Date.UTC(y, mo - 1, d + 1)).toISOString().slice(0, 10);
    return { start, end: localToDate(next, e.tz, true) ?? new Date(lastStart.getTime() + 86400_000) };
  }
  const end = e.endsLocal ? localToDate(e.endsLocal, endZone(e)) : new Date(start.getTime() + DEFAULT_DURATION_MIN * 60_000);
  // 夏時間で無い時刻に始まる予定は、始まりが先の時刻へ進む（02:30 → 03:30）。壁時計では順の正しい終わり（03:00）が始まりより前になる時は、長さ 0 にする。
  // 壁時計でも逆の行（`hasUsableEnd` が false）はそのまま＝「終わりが分からない」の扱いを変えない
  return end ? { start, end: end < start && hasUsableEnd(e) ? start : end } : null;
}

/** 終わりが読めて、始まりより前でない。欄が無い・壊れた値・逆順は「終わりが分からない」 */
export function hasUsableEnd(e: TripEvent | EventTimes): boolean {
  if (typeof e.endsLocal !== 'string' || parseLocal(e.endsLocal, e.allDay) === null) return false;
  const zone = endZone(e);
  if (zone === e.tz) return e.endsLocal >= e.startsLocal;
  const start = localToDate(e.startsLocal, e.tz);
  const end = localToDate(e.endsLocal, zone);
  return start !== null && end !== null && end.getTime() >= start.getTime();
}

/** 始まりの日が `date` より前で、その日に続いているか。時刻ありは、その日の 00:00 より後に終わる物だけ（終日は最後の日も） */
export function continuesInto(e: TripEvent | EventTimes, date: string): boolean {
  if (parseLocal(e.startsLocal, e.allDay) === null || e.startsLocal.slice(0, 10) >= date || typeof e.endsLocal !== 'string') return false;
  // 文字の比較（終わりが `date` に届くか）を先にする。届かない予定では時刻帯の計算（`hasUsableEnd`）をしない（予定の画面は日を選ぶたびに全部の予定を見る）
  const reaches = e.allDay ? e.endsLocal >= date : e.endsLocal > `${date}T00:00`;
  return reaches && hasUsableEnd(e);
}

/** その日の「続いている予定」（始まりの順）。削除済みは除く */
export function continuingOn(events: readonly TripEvent[], date: string, tripId?: number): TripEvent[] {
  return events
    .filter((e) => e.deletedAt === null && (tripId === undefined || e.tripId === tripId) && continuesInto(e, date))
    .sort((x, y) => x.startsLocal.localeCompare(y.startsLocal) || titleText(x).localeCompare(titleText(y)));
}

/** 日をまたぐ長い滞在（宿泊など）と数える長さ（時間） */
export const LONG_STAY_MIN_HOURS = 16;

type RangeOf = (e: TripEvent) => ReturnType<typeof eventRange>;

/** 日をまたぐ 16 時間以上の、移動でない時刻つきの予定 */
export function isLongStay(e: TripEvent, rangeOf: RangeOf = eventRange): boolean {
  if (e.allDay || e.kind === 'transport' || !hasUsableEnd(e) || e.endsLocal!.slice(0, 10) <= e.startsLocal.slice(0, 10)) return false;
  const r = rangeOf(e);
  return r !== null && r.end.getTime() - r.start.getTime() >= LONG_STAY_MIN_HOURS * 3_600_000;
}

/** 重なりの注意を出す組か。片方だけが長い滞在の組は出さない（両方・どちらでもない組は出す） */
export function isNotableOverlap(a: TripEvent, b: TripEvent, rangeOf: RangeOf = eventRange): boolean {
  return isLongStay(a, rangeOf) === isLongStay(b, rangeOf);
}

/** 絶対時刻を、その時刻帯の壁時計（`YYYY-MM-DDTHH:mm`）にする。時刻帯は呼ぶ側が確かめる */
export function wallTextAt(ms: number, tz: string): string {
  return new Date(wallClockMs(ms, tz)).toISOString().slice(0, 16);
}

/** 終わりを、始まりの時刻帯の壁時計に直す（同じ時刻帯なら値のまま）。終わりが無い・読めない時は null */
export function endInStartZone(e: TripEvent | EventTimes): string | null {
  if (!e.endsLocal) return null;
  const zone = endZone(e);
  if (zone === e.tz) return e.endsLocal;
  const end = localToDate(e.endsLocal, zone);
  return end && isValidTimeZone(e.tz) ? wallTextAt(end.getTime(), e.tz) : null;
}

/** 時間が重なる予定の組（終日の予定は除く）。予定一覧で注意を出す用。 */
export function findOverlaps(events: TripEvent[]): [TripEvent, TripEvent][] {
  const timed = events
    .filter((e) => e.deletedAt === null && !e.allDay)
    .map((e) => ({ e, r: eventRange(e) }))
    .filter((x): x is { e: TripEvent; r: { start: Date; end: Date } } => x.r !== null)
    .sort((a, b) => a.r.start.getTime() - b.r.start.getTime());
  const pairs: [TripEvent, TripEvent][] = [];
  for (let i = 0; i < timed.length; i++) {
    for (let j = i + 1; j < timed.length && timed[j].r.start < timed[i].r.end; j++) pairs.push([timed[i].e, timed[j].e]);
  }
  return pairs;
}

export type EventDay = { date: string; events: TripEvent[] };

/**
 * 日別（現地の日付）にまとめる。日付の昇順、各日の中は終日→始まりの**瞬間**の順（日ごとの流れと同じ。読めない始まりは最後）。削除済みは除く。
 * 見出しは現地の日付のまま（日を選ぶ・旅行の日程との対応が日付で決まる）で、同じ日付は 1 つにまとめ、昇順に並べる。
 * そのため日付変更線を東へ越えて前の日付に着く旅（東京 2/10 00:30 発 → ホノルル 2/9 着）では、見出しをまたぐ順は瞬間の順にならない。
 */
export function groupEventsByDay(events: TripEvent[], tripId?: number): EventDay[] {
  const map = new Map<string, TripEvent[]>();
  for (const e of events) {
    if (e.deletedAt !== null || (tripId !== undefined && e.tripId !== tripId)) continue;
    const day = e.startsLocal.slice(0, 10);
    const list = map.get(day) ?? [];
    list.push(e);
    map.set(day, list);
  }
  return [...map.keys()].sort().map((date) => {
    const list = map.get(date)!;
    // 時刻帯の計算は重いので 1 予定につき 1 回。比べる相手の無い日と終日の予定は計算しない
    const at = new Map(list.map((e) => [e, list.length < 2 || e.allDay ? 0 : localToDate(e.startsLocal, e.tz)?.getTime() ?? Number.MAX_SAFE_INTEGER]));
    return {
      date,
      events: list.sort((a, b) =>
        Number(b.allDay) - Number(a.allDay) || at.get(a)! - at.get(b)! || a.startsLocal.localeCompare(b.startsLocal) || titleText(a).localeCompare(titleText(b))),
    };
  });
}

/** 時刻帯の表示に使う地名（IANA の最後の区切りの後ろ。`_` は空白） */
export function zoneName(tz: string): string {
  return tz.slice(tz.lastIndexOf('/') + 1).replace(/_/g, ' ');
}

/** 月日（並びは辞書 `date.monthDayShort`。0 埋めの「06」「15」は文字列のまま渡す） */
function monthDay(local: string, t: TypedTranslator): string {
  return t('date.monthDayShort', { month: local.slice(5, 7), day: local.slice(8, 10) });
}

/**
 * 表示用の時刻（例：「10:00〜11:30」「終日」「終日（12/22まで）」。ja の場合）。終わりの時刻帯が違う時は終わりに地名を付ける。
 * 終わりの時刻帯が読めない時は、終わりを出さない。
 */
export function formatEventTime(e: TripEvent | EventTimes, t: TypedTranslator): string {
  if (e.allDay) {
    const last = e.endsLocal;
    const several = !!last && parseLocal(last, true) !== null && parseLocal(e.startsLocal, true) !== null && last > e.startsLocal;
    return several ? t('proplus.event.allDayUntil', { date: monthDay(last, t) }) : t('proplus.event.allDay');
  }
  const s = e.startsLocal.slice(11, 16);
  if (!e.endsLocal) return s;
  const zone = endZone(e);
  if (zone !== e.tz && !isValidTimeZone(zone)) return s;
  const sameDay = e.endsLocal.slice(0, 10) === e.startsLocal.slice(0, 10);
  // 日をまたぐ終了は「月日 時刻」
  const end = sameDay ? e.endsLocal.slice(11, 16) : `${monthDay(e.endsLocal, t)} ${e.endsLocal.slice(11, 16)}`;
  return t('proplus.event.timeRange', { start: s, end: zone === e.tz ? end : t('proplus.event.endZoned', { end, zone: zoneName(zone) }) });
}

/** 端末のタイムゾーンと予定のタイムゾーンが違う時に出す注記（例：「現地時間（Europe/Paris）」）。 */
export function timeZoneNote(eventTz: string, deviceTz: string, t: TypedTranslator): string | null {
  return eventTz === deviceTz ? null : t('proplus.event.timeZoneNote', { tz: eventTz });
}

/** 予定の行の時刻帯の補足。終わりの時刻帯が違う予定は、端末の時刻帯に関わらず開始と終了の両方を出す */
export function eventZoneNote(e: TripEvent | EventTimes, deviceTz: string, t: TypedTranslator): string | null {
  const zone = endZone(e);
  return e.endsLocal && zone !== e.tz && isValidTimeZone(zone) ? t('proplus.event.timeZonesNote', { start: e.tz, end: zone }) : timeZoneNote(e.tz, deviceTz, t);
}

/** 到着側の時刻帯のうち、候補に足す物（終日・始まりと同じ・読めない値は null） */
function otherEndZone(e: TripEvent): string | null {
  const zone = endZone(e);
  return zone !== e.tz && isValidTimeZone(zone) ? zone : null;
}

/** 「前の予定」のチップの候補：その予定の開始と終了の時刻帯（端末の時刻帯と重なる物は除く） */
export function previousZoneChoices(last: TripEvent | null, deviceTz: string): string[] {
  if (last === null) return [];
  return [...new Set([last.tz, otherEndZone(last)])].filter((z): z is string => !!z && z !== deviceTz);
}

export type CalendarPayload = {
  title: string;
  startDate: Date;
  endDate: Date;
  allDay: boolean;
  /** 時刻ありの予定のタイムゾーン。終日はnull（端末の日付として扱う） */
  timeZone: string | null;
  location: string | null;
  notes: string;
};

/**
 * 端末カレンダーへ追加する内容（OSの追加画面へ渡す）。追加後の変更はアプリへ戻らない（片方向）。
 *
 * 終日の予定は、EventKitでは端末のタイムゾーンに属さない「日付」として扱われ、終了日を含む（end-inclusive）。
 * そのため絶対時刻へ変換せず、端末の現地時刻で「開始日の0時」〜「最終日の0時」を渡し、タイムゾーンは付けない
 * （予定のタイムゾーンの0時を渡すと、端末が西側にあると前日にずれ、翌日0時を終了にすると2日間になる）。
 * 実機での確認はTEST_CHECKLIST #92。
 */
export function toCalendarPayload(e: TripEvent, placeName: string | null, t: TypedTranslator): CalendarPayload | null {
  const r = eventRange(e);
  if (!r) return null;
  let startDate = r.start;
  let endDate = r.end;
  if (e.allDay) {
    const s = parseLocal(e.startsLocal, true);
    const l = parseLocal(e.endsLocal ?? e.startsLocal, true);
    if (!s || !l) return null;
    startDate = new Date(s.y, s.mo - 1, s.d);
    endDate = new Date(l.y, l.mo - 1, l.d);
  }
  // 端末のカレンダーは時刻帯が 1 つ（iOS）なので、終わりの現地の時刻はメモに残す
  const zone = endZone(e);
  const endNote = e.endsLocal && zone !== e.tz
    ? t('proplus.event.calendarEndNote', { end: `${monthDay(e.endsLocal, t)} ${e.endsLocal.slice(11, 16)}`, tz: zone })
    : '';
  return {
    title: titleText(e),
    startDate,
    endDate,
    allDay: e.allDay,
    timeZone: e.allDay ? null : e.tz,
    location: placeName,
    notes: [e.memo, endNote, t('proplus.event.calendarNotes', { app: t('app.name'), kind: eventKindLabel(e.kind, t) })].filter(Boolean).join('\n'),
  };
}

function compact(local: string, allDay: boolean): string {
  return allDay ? local.replace(/-/g, '') : `${local.replace(/[-:]/g, '')}00`;
}

/**
 * Googleカレンダーの予定作成画面を開くURL（ログイン・鍵不要・片方向）。時刻は現地の壁時計＋ctz で渡す。
 * 公式の仕様書は見つかっていない（設計書§3-4「1b」）。実機での動作確認が前提。
 */
export function googleCalendarUrl(e: TripEvent, placeName: string | null): string | null {
  const r = eventRange(e);
  if (!r) return null;
  let endLocal: string;
  if (e.allDay) {
    const last = e.endsLocal ?? e.startsLocal;
    const [y, mo, d] = last.split('-').map(Number);
    endLocal = new Date(Date.UTC(y, mo - 1, d + 1)).toISOString().slice(0, 10);
  } else if (e.endsLocal) {
    // `ctz` は 1 つなので、終わりは始まりの時刻帯の壁時計に直して渡す
    const end = endInStartZone(e);
    if (end === null) return null;
    endLocal = end;
  } else {
    // 壁時計どうしの足し算（UTCの計算器として使うだけで、タイムゾーンの変換はしない）
    const p = parseLocal(e.startsLocal, false)!;
    endLocal = new Date(Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi + DEFAULT_DURATION_MIN)).toISOString().slice(0, 16);
  }
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: titleText(e),
    dates: `${compact(e.startsLocal, e.allDay)}/${compact(endLocal, e.allDay)}`,
    ctz: e.tz,
  });
  if (e.memo) params.set('details', e.memo);
  if (placeName) params.set('location', placeName);
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}
