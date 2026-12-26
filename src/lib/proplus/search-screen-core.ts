/**
 * PP-08 横断検索の画面の純粋関数（W-18。React・expo・DB・辞書の値に依らない。`node --test` で検証）。
 * 設計書 §5-6（横断検索）・§6-2（権限の表の「横断検索」の行）・D-19（端末の中・AI なし・Pro+ の機能）。
 *
 * 画面（`app/proplus/search.tsx`）は結果を描くだけ。画面の判断（状態の決め・結果のまとめ・抜粋の切り出し・行き先・旅行の名前・古い結果を捨てる門）は、ここへ置く。
 * **書き込みは1つも無い**（検索は読むだけ）：store の `apply`・`flow.run` を使わない。通信なし・AI なし。
 *
 * 画面の状態（`resolveSearchScreen`・上から順に最初に当たったもの。メモ・リスト・リマインダーの `resolveXxxScreen` と同じ考え）：
 * 1. `hidden`：公開フラグ off。何も出さない（layout が戻す）
 * 2. `loading`：読み込み中。**アクセスより先に見る**（読み込み中の失効した利用者は一時的に `upsell` に見える：§6-3 の 4）
 * 3. `blocked`：読み込めない（理由つき）。PX-06 の途中（`deleteIncomplete`）も同じ扱い。中身は検索しない
 * 4. `upsell`：Pro+ でなくデータも無い。画面を出さず、案内だけ（**検索の読み取りもしない**）
 * 5. `ready`：検索できる。`full` と `read_only` の両方（検索は見るだけの機能：§6-2）。**保存の結果が分からない間（`saveUnknown`）も検索は止めない**
 *    （メモリはひとつ前の状態に戻してあるので読める）。ただし最新の変更が反映されていない場合があるので、理由の案内（`notice`）を出す
 *
 * 範囲：**全部の旅行を横断する**（`searchProPlus` を `tripId` なしで呼ぶ）。結果の行に旅行の名前を出す（アーカイブ済みの旅行も `useAllTripNames` が引く）。
 * 旅行に属さない日常の買い物は「日常」と出す。場所は旅行に固定されない（`Place.tripId` は最初に登録した旅行）ので、あれば名前を出し、無ければ出さない。
 */
import type { AppLanguage, MessageKey, TypedTranslator } from '@/i18n';

import { WEEKDAY_SHORT_KEYS } from '../../i18n/weekday-keys';

import { ATTACHMENT_KIND_KEYS, formatMegabytes } from './attachments-screen-core';
import type { ProPlusAccess } from './proplus-access-core';
import { proPlusCapability } from './proplus-permissions-core';
import { foldTries, normalizeForSearch, parseSearchQuery, SEARCH_FIELDS, searchNeedle, searchProPlus, type SearchGroup } from './proplus-search-core';
import type { Attachment, ProPlusBlockedReason, ProPlusLoadStatus, ProPlusStateV2 } from './proplus-v2-core';
import { findTermSpan, type ParsedSearch } from './search-terms-core';
import { eventZoneNote, isValidTimeZone, parseLocal, type EventTimes } from './trip-events-core';

// ─── 画面の状態 ────────────────────────────────────────────────────────────────────

export type SearchScreenInput = {
  access: ProPlusAccess;
  loadStatus: ProPlusLoadStatus;
  /** store の `deleteIncomplete`（PX-06 の途中。データを使わない） */
  deleteIncomplete: boolean;
  /** store の `saveUnknown`（直前の保存の結果が分からない。メモリは前の状態） */
  saveUnknown: boolean;
};

export type SearchNotice = 'saveUnknown';
export const SEARCH_NOTICE_KEYS: Record<SearchNotice, MessageKey> = { saveUnknown: 'proplus.search.saveUnknown' };

export type SearchScreenState =
  | { kind: 'hidden' }
  | { kind: 'loading' }
  | { kind: 'blocked'; reason: ProPlusBlockedReason }
  | { kind: 'upsell' }
  | { kind: 'ready'; notice: SearchNotice | null };

export function resolveSearchScreen(i: SearchScreenInput): SearchScreenState {
  if (i.access === 'hidden') return { kind: 'hidden' };
  if (i.loadStatus.status === 'loading') return { kind: 'loading' };
  if (i.loadStatus.status === 'blocked') return { kind: 'blocked', reason: i.loadStatus.reason };
  if (i.deleteIncomplete) return { kind: 'blocked', reason: 'read_error' };
  if (!proPlusCapability(i.access, 'search').view) return { kind: 'upsell' };
  return { kind: 'ready', notice: i.saveUnknown ? 'saveUnknown' : null };
}

// ─── 入力の間引きと、古い結果を捨てる門 ────────────────────────────────────────────────

/** 入力の間引き（ミリ秒）。打つたびに全件を走査して固まらないよう、最後の入力からこの時間だけ待ってから検索する */
export const SEARCH_DEBOUNCE_MS = 250;
/** 検索欄の最大の文字数（コードポイントではなく UTF-16 の長さ。巨大な語で走査が重くならないための上限） */
export const SEARCH_QUERY_MAX_LENGTH = 100;

/**
 * 画面が検索に使う語。**空・空白だけの語は、間引きを待たずに今すぐ空（検索しない）**にする（消した直後に前の結果が残らない）。
 * それ以外は、間引きが終わった語（`settled`）
 */
export function pickSearchTerm(typed: string, settled: string): string {
  return searchNeedle(typed) === '' ? '' : settled;
}

/** 記録のメモの読み取りをするか：画面が `ready`（`enabled`）で、語が空でない時だけ。`upsell` などでは DB を読まない */
export function shouldSearchHistory(i: { enabled: boolean; term: string }): boolean {
  return i.enabled && searchNeedle(i.term) !== '';
}

/**
 * 最新の読み取りだけを受け取る門。`begin()` で券を受け取り、読み取りが終わった時に `isLatest(券)` が真の時だけ結果を使う
 * （語が変わった後に、前の語の結果が遅れて届いても捨てる：A → B → A の入れ替わりでも、古い A の結果は B・新しい A の後に使わない）。
 * `cancel()` は、語が空になった・画面を離れた時に、飛んでいる読み取りを全部無効にする
 */
export type LatestGate = { begin: () => number; isLatest: (ticket: number) => boolean; cancel: () => void };

export function createLatestGate(): LatestGate {
  let current = 0;
  return {
    begin: () => ++current,
    isLatest: (ticket) => ticket === current,
    cancel: () => { current++; },
  };
}

/** 記録のメモの検索の結果（hook が持つ。画面へは `resolveHistorySearch` の形で渡す） */
export type HistoryHit = { id: number; memo: string; trip_id: number | null; created_at: string; entry_date: string | null };
export type HistoryDone =
  | { term: string; ok: true; rows: HistoryHit[]; hasMore: boolean; scanCapped: boolean }
  | { term: string; ok: false };

export type HistorySearchState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'failed' }
  | { status: 'ready'; rows: HistoryHit[]; hasMore: boolean; scanCapped: boolean };

export const HISTORY_IDLE: HistorySearchState = { status: 'idle' };

/**
 * hook が覚えている「最後に使った結果」（`done`）と、今の語から、画面に渡す状態を決める。
 * 読み取りをしない（`enabled` が偽・語が空）なら `idle`（前の結果を残さない）。今の語と同じ語の結果があれば `ready`／`failed`、無ければ `loading`
 */
export function resolveHistorySearch(i: { enabled: boolean; term: string; done: HistoryDone | null }): HistorySearchState {
  if (!shouldSearchHistory(i)) return HISTORY_IDLE;
  if (i.done === null || i.done.term !== i.term) return { status: 'loading' };
  if (!i.done.ok) return { status: 'failed' };
  return { status: 'ready', rows: i.done.rows, hasMore: i.done.hasMore, scanCapped: i.done.scanCapped };
}

// ─── 一致した所の前後の抜粋 ───────────────────────────────────────────────────────────

/** 一致した所の前（コードポイント）・後ろ（一致の終わりから） */
export const EXCERPT_BEFORE = 12;
export const EXCERPT_AFTER = 28;

/**
 * `text` の、語（`needle`＝`searchNeedle` の結果）に一致した所の前後の短い抜粋。一致しなければ `null`。
 * 一致の位置は**正規化した文字列**で見つかるが、正規化で長さが変わる（`㌔` は2文字・半角の `ｶﾞ` は1文字・`İ` の小文字は2文字）ので、
 * そのまま元の文字列の位置にはできない。元の文字列の「先頭から k 文字」を正規化した長さは k に対して減らない（足した文字が前の文字に合わさっても減らない）ので、
 * それを二分探索して、一致の始まり・終わりに当たる元のコードポイントの位置を求める。切り出しはコードポイント単位（絵文字を割らない）。
 * 改行・連続する空白は1つの空白にし、切り出した端に `…` を付ける
 */
export function buildExcerpt(text: string, needle: string): string | null {
  if (needle === '' || typeof text !== 'string') return null;
  const at = normalizeForSearch(text).indexOf(needle);
  if (at >= 0) return excerptAt(text, at, needle.length, normalizeForSearch);
  for (const [fold, word] of foldTries(needle)) {
    const normalize = (t: string): string => fold(normalizeForSearch(t));
    const foldedAt = normalize(text).indexOf(word);
    if (foldedAt >= 0) return excerptAt(text, foldedAt, word.length, normalize);
  }
  return null;
}

/** 畳めば当たるか（`cafe` と `Café`・`ss` と `ß`） */
const foldedHit = (s: string, needle: string): boolean => {
  const n = normalizeForSearch(s);
  return foldTries(needle).some(([fold, word]) => fold(n).includes(word));
};

/** 語のままの一致が無い行の抜粋：分けた語（無ければ同じ物の語）が最初に当たる所の前後 */
export function buildTermExcerpt(text: string, parsed: ParsedSearch): string | null {
  if (typeof text !== 'string') return null;
  const span = findTermSpan(normalizeForSearch(text), parsed);
  return span === null ? null : excerptAt(text, span.at, span.length, span.fold ? (t) => span.fold!(normalizeForSearch(t)) : normalizeForSearch);
}

/** `normalize` を通した文字列の位置 `at` から `length` 文字の一致を、元の文字列の位置に直して切り出す */
function excerptAt(text: string, at: number, length: number, normalize: (s: string) => string): string {
  const cps = Array.from(text);
  const lengthAt = (k: number): number => normalize(cps.slice(0, k).join('')).length;
  const smallest = (reached: (len: number) => boolean): number => {
    let lo = 0;
    let hi = cps.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (reached(lengthAt(mid))) hi = mid;
      else lo = mid + 1;
    }
    return lo;
  };
  const startCp = Math.max(0, smallest((len) => len > at) - 1);
  const endCp = Math.max(startCp + 1, smallest((len) => len >= at + length));
  let from = Math.max(0, startCp - EXCERPT_BEFORE);
  let to = Math.min(cps.length, endCp + EXCERPT_AFTER);
  // 分解した文は、端で字と結合文字を離さない
  while (from > 0 && /\p{M}/u.test(cps[from])) from -= 1;
  while (to < cps.length && /\p{M}/u.test(cps[to])) to += 1;
  const body = cps.slice(from, to).join('').replace(/\s+/g, ' ').trim();
  return `${from > 0 ? '…' : ''}${body}${to < cps.length ? '…' : ''}`;
}

// ─── 結果の行 ──────────────────────────────────────────────────────────────────────

export type SearchGroupKind = 'events' | 'places' | 'notes' | 'listItems' | 'reminders' | 'attachments' | 'history';
/** 結果の並び：設計書 §5-6 の対象の並び（予定・場所・メモ・持ち物と買い物・リマインダー・添付）の後に、記録のメモ */
export const SEARCH_GROUP_ORDER: readonly SearchGroupKind[] = ['events', 'places', 'notes', 'listItems', 'reminders', 'attachments', 'history'];

export const SEARCH_GROUP_HEADINGS: Record<SearchGroupKind, MessageKey> = {
  events: 'proplus.search.group.events',
  places: 'proplus.search.group.places',
  notes: 'proplus.search.group.notes',
  listItems: 'proplus.search.group.listItems',
  reminders: 'proplus.search.group.reminders',
  attachments: 'proplus.search.group.attachments',
  history: 'proplus.search.group.history',
};

/** 行を押した時の行き先。`none`＝押せない行（今の `searchTargetFor` はどの種類にも行き先を返す）。添付は添付の詳細（`attachments-detail`。W-17） */
export type SearchTarget =
  | { kind: 'none' }
  | { kind: 'route'; pathname: SearchRoutePath; params: { id: string } };
export type SearchRoutePath =
  | '/proplus/notes-edit' | '/proplus/lists-edit' | '/proplus/reminders-edit' | '/proplus/attachments-detail' | '/proplus/item-detail'
  | '/proplus/event-edit' | '/proplus/place-edit';

/**
 * 行き先の表。メモ → `notes-edit`・リスト（持ち物・買い物）→ `lists-edit`・リマインダー → `reminders-edit`。
 * 記録のメモ → 記録の詳細（`map.tsx` と同じ `/proplus/item-detail`：Pro+ の Stack の中で開き、戻ると検索）。
 * 添付 → 添付の詳細（`attachments-detail`。W-17。画面は共通の型（`useApplyFlow`）に乗り、消えた id は `notFound`・別の旅行のものは案内を出す）。
 * 予定 → `event-edit`・場所 → `place-edit`（単位3：画面は共通の型〈`useApplyFlow`〉に乗り、消えた id は `notFound`〈空の追加フォームにしない〉・別の旅行のものは案内を出す・
 * 見るだけ・案内の利用者は書き込みの操作が出ない）。以前は、消えた id を開くと「追加」の画面になり使用中の旅行へ新しく作ってしまうので、押せない行（`none`）にしていた。
 */
export function searchTargetFor(kind: SearchGroupKind, id: string | number): SearchTarget {
  const key = String(id);
  switch (kind) {
    case 'notes': return { kind: 'route', pathname: '/proplus/notes-edit', params: { id: key } };
    case 'listItems': return { kind: 'route', pathname: '/proplus/lists-edit', params: { id: key } };
    case 'reminders': return { kind: 'route', pathname: '/proplus/reminders-edit', params: { id: key } };
    case 'attachments': return { kind: 'route', pathname: '/proplus/attachments-detail', params: { id: key } };
    case 'history': return { kind: 'route', pathname: '/proplus/item-detail', params: { id: key } };
    case 'events': return { kind: 'route', pathname: '/proplus/event-edit', params: { id: key } };
    case 'places': return { kind: 'route', pathname: '/proplus/place-edit', params: { id: key } };
  }
}

/** 旅行の名前の引き当て（`useAllTripNames` の形。`ready` の時だけ名前を引く） */
export type TripNamesInput = { status: 'idle' | 'loading' | 'ready' | 'failed'; trips: readonly { id: number; name: string }[] };

/** 行に出す所属。`none`＝出さない（旅行を持たない場所・旅行の名前がまだ読めていない） */
export type SearchScope =
  | { kind: 'trip'; name: string }
  | { kind: 'daily' }
  | { kind: 'unknownTrip' }
  | { kind: 'none' };

/**
 * 行の所属。**その行の `tripId` だけ**で旅行の名前を引く（使用中の旅行・別の行の旅行は使わない）。
 * - `tripId` が null：日常の買い物（`listItems`）は「日常」。それ以外（旅行を持たない場所・記録）は出さない
 * - 旅行の名前が読めていない（`loading`・`failed`・`idle`）間は出さない（名前を推測しない）
 * - 読めていて一覧に無い（旅行が削除された）ときは「旅行が見つかりません」
 */
export function scopeOf(kind: SearchGroupKind, tripId: number | null, names: TripNamesInput): SearchScope {
  if (tripId === null) return kind === 'listItems' ? { kind: 'daily' } : { kind: 'none' };
  if (names.status !== 'ready') return { kind: 'none' };
  const trip = names.trips.find((x) => x.id === tripId);
  return trip ? { kind: 'trip', name: trip.name } : { kind: 'unknownTrip' };
}

/** 所属の文（行の補足の1つ）。出さない時は null */
export function scopeText(scope: SearchScope, t: TypedTranslator): string | null {
  switch (scope.kind) {
    case 'trip': return t('proplus.search.scope.trip', { name: scope.name });
    case 'daily': return t('proplus.lists.scope.daily');
    case 'unknownTrip': return t('proplus.search.scope.unknownTrip');
    case 'none': return null;
  }
}

export type SearchRow = {
  /** 一覧の key（種類＋id） */
  key: string;
  kind: SearchGroupKind;
  /** 題名（記録のメモは、メモの一致した所の前後） */
  title: string;
  /** 題名以外の欄で一致した所の前後。無ければ null */
  excerpt: string | null;
  scope: SearchScope;
  target: SearchTarget;
  /** 予定の日付と時刻・持ち物と買い物のチェックの状態。ほかの種類は null */
  fact: SearchFact | null;
};

export type SearchFact =
  | ({ kind: 'event_time' } & EventTimes)
  | { kind: 'checked'; value: boolean }
  /** PDF・ファイルの添付（種類の名前と大きさ）。画像・URL の行は補足を足さない */
  | { kind: 'attachment'; kindKey: MessageKey; sizeMb: string | null };

/**
 * `YYYY-MM-DD…` の日付の文（年つき。検索は全部の旅行にまたがるので、去年の予定と読み違えないように）。読めなければ null
 * （読み込みの検査は開始が文字列である事だけを見る。終わりは文字列でない事もある）
 */
function factDate(local: unknown, t: TypedTranslator): string | null {
  const parts = typeof local === 'string' ? parseLocal(local.slice(0, 10), true) : null;
  if (parts === null) return null;
  const { y: year, mo: month, d: day } = parts;
  return t('date.yearMonthDayWeekday', { year, month, day, weekday: t(WEEKDAY_SHORT_KEYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()]) });
}

/**
 * 行の補足の先頭に足す文（無ければ null）。予定は「日付・時刻（予定の時刻帯の現地の時刻）・端末と時刻帯が違えば現地時間の注記（終わりの時刻帯が違えば開始と終了の両方）」。
 * 時刻の文は画面が作る（`timeOf`＝`formatEventTimeLocal`。表示用の書式は `lib/proplus` から import しない）
 */
export function factText(
  fact: SearchFact | null, t: TypedTranslator,
  opts: { deviceTz: string; timeOf: (e: EventTimes) => string; numberText?: (n: string) => string },
): string | null {
  if (fact === null) return null;
  if (fact.kind === 'attachment') {
    const kind = t(fact.kindKey as 'proplus.attachments.kind.pdf');
    if (fact.sizeMb === null) return kind;
    return t('proplus.ui.listJoin', { a: kind, b: t('proplus.attachments.row.size', { mb: opts.numberText?.(fact.sizeMb) ?? fact.sizeMb }) });
  }
  if (fact.kind === 'checked') return t(fact.value ? 'proplus.lists.row.checked' : 'proplus.lists.row.unchecked');
  const date = factDate(fact.startsLocal, t);
  if (date === null) return null;
  const lastDay = fact.allDay && factDate(fact.endsLocal, t) !== null && fact.endsLocal?.slice(0, 10) !== fact.startsLocal.slice(0, 10)
    ? factDate(fact.endsLocal, t) : null;
  // 読めない所は出さない：時刻が壊れていれば日付だけ・終わりが壊れていれば開始だけ・時刻帯が壊れていれば注記なし
  const timed = fact.allDay || parseLocal(fact.startsLocal, false) !== null;
  const endsLocal = typeof fact.endsLocal === 'string' && parseLocal(fact.endsLocal, fact.allDay === true) !== null ? fact.endsLocal : null;
  const times = { startsLocal: fact.startsLocal, endsLocal, allDay: fact.allDay, tz: fact.tz, endsTz: fact.endsTz };
  // 終日の複数日は日付の側で「開始日〜終了日」を出すので、時刻の文へは終わりを渡さない
  const time = timed ? opts.timeOf(fact.allDay ? { ...times, endsLocal: null } : times) : null;
  const note = typeof fact.tz === 'string' && isValidTimeZone(fact.tz) ? eventZoneNote(times, opts.deviceTz, t) : null;
  const dates = lastDay === null ? date : t('proplus.event.timeRange', { start: date, end: lastDay });
  return [dates, time, note].reduce<string>((text, part) => (part === null ? text : text === '' ? part : t('proplus.ui.listJoin', { a: text, b: part })), '');
}

export type SearchMore = { kind: 'none' } | { kind: 'count'; count: number } | { kind: 'unknown' };

export type SearchGroupView = {
  kind: SearchGroupKind;
  /** 見出しの件数（一致した件数。上限で切る前。記録のメモは、見えている件数） */
  count: number;
  /**
   * `count` が「それ以上ある」の意味（記録のメモで「ほか」がある時だけ真。`count` は見えている件数＝上限の 50）。見出しは「50件以上」と出し、
   * 他の種類の「一致した全部の件数」と意味を混ぜない（独立検品 P の指摘）。他の種類は常に偽（`total` は上限で切る前の本当の件数）
   */
  countIsLowerBound: boolean;
  rows: SearchRow[];
  /** 「ほか n 件」（上限を超えた分。記録のメモは件数を数えないので `unknown`） */
  more: SearchMore;
};

/** 見出しの文言のキー：件数が「以上」の意味の時は `countMore`、それ以外は `count` */
export function groupHeadingCountKey(g: Pick<SearchGroupView, 'countIsLowerBound'>): MessageKey {
  return g.countIsLowerBound ? 'proplus.search.group.countMore' : 'proplus.search.group.count';
}

export type SearchView =
  /** 語が空・空白だけ：検索しない。「結果なし」ではなく「語を入れてください」 */
  | { kind: 'prompt' }
  | {
    kind: 'results';
    groups: SearchGroupView[];
    /** 記録のメモの読み取りの状態（読み込み中・失敗は、メモリの結果とは別に出す） */
    history: { status: HistorySearchState['status']; scanCapped: boolean };
    /** メモリの結果も記録のメモも0件で、記録のメモの読み取りも終わっている（「見つかりません」を出す） */
    empty: boolean;
  };

type Field = string | null | undefined;

/** 題名以外の欄のうち、最初に語へ当たるものの前後の抜粋 */
function excerptFrom(fields: Field[], needle: string): string | null {
  for (const f of fields) {
    if (typeof f !== 'string') continue;
    const x = buildExcerpt(f, needle);
    if (x !== null) return x;
  }
  return null;
}

/** 題名以外の欄の抜粋。語のままの一致がある行は今までどおり。無い行は、分けた語が当たった所 */
function rowExcerpt(fields: Field[], others: Field[], parsed: ParsedSearch): string | null {
  if (fields.some((f) => typeof f === 'string' && normalizeForSearch(f).includes(parsed.phrase))) return excerptFrom(others, parsed.phrase);
  if (fields.some((f) => typeof f === 'string' && foldedHit(f, parsed.phrase))) return excerptFrom(others, parsed.phrase);
  for (const f of others) {
    if (typeof f !== 'string') continue;
    const x = buildTermExcerpt(f, parsed);
    if (x !== null) return x;
  }
  return null;
}

function rowOf(
  kind: SearchGroupKind, id: string | number, title: string, fields: Field[], others: Field[], tripId: number | null, names: TripNamesInput, parsed: ParsedSearch,
  fact: SearchFact | null = null,
): SearchRow {
  return {
    key: `${kind}:${id}`,
    kind,
    title,
    excerpt: rowExcerpt(fields, others, parsed),
    scope: scopeOf(kind, tripId, names),
    target: searchTargetFor(kind, id),
    fact,
  };
}

function attachmentFact(a: Attachment): SearchFact | null {
  if (a.kind !== 'pdf' && a.kind !== 'file') return null;
  return { kind: 'attachment', kindKey: ATTACHMENT_KIND_KEYS[a.kind], sizeMb: typeof a.byteSize === 'number' ? formatMegabytes(a.byteSize) : null };
}

function groupOf(kind: SearchGroupKind, g: SearchGroup<unknown>, rows: SearchRow[]): SearchGroupView {
  const rest = g.total - rows.length;
  return { kind, count: g.total, countIsLowerBound: false, rows, more: rest > 0 ? { kind: 'count', count: rest } : { kind: 'none' } };
}

/**
 * 検索の結果の見せ方。Pro+ のデータは `searchProPlus(state, term)`（**`tripId` を渡さない＝全部の旅行を横断**。削除済みは出ない）、
 * 記録のメモは `history`（hook が読んだ結果。`HistorySearchState`）。語は `searchNeedle` で作る（検索の本体と同じ1つの関数）。
 * 語が空・空白だけなら `prompt`（検索も読み取りもしない）。`language` は画面の言語（分けた語の表）、`nowMs` は今の時刻（これからの予定を先に）
 */
export function buildSearchView(i: {
  state: ProPlusStateV2; term: string; names: TripNamesInput; history: HistorySearchState; language: AppLanguage; nowMs: number;
}): SearchView {
  const needle = searchNeedle(i.term);
  if (needle === '') return { kind: 'prompt' };
  const r = searchProPlus(i.state, i.term, { language: i.language, nowMs: i.nowMs });
  const parsed = parseSearchQuery(i.term, i.language);
  const names = i.names;
  const F = SEARCH_FIELDS;
  const byKind: Record<Exclude<SearchGroupKind, 'history'>, SearchGroupView> = {
    events: groupOf('events', r.events, r.events.items.map((e) => rowOf('events', e.id, e.title ?? '', F.events(e), [e.memo], e.tripId, names, parsed,
      { kind: 'event_time', startsLocal: e.startsLocal, endsLocal: e.endsLocal, allDay: e.allDay, tz: e.tz, endsTz: e.endsTz }))),
    places: groupOf('places', r.places, r.places.items.map((p) => rowOf('places', p.id, p.name, F.places(p), [p.memo], p.tripId, names, parsed))),
    notes: groupOf('notes', r.notes, r.notes.items.map((n) => rowOf('notes', n.id, n.title, F.notes(n), [n.body], n.tripId, names, parsed))),
    listItems: groupOf('listItems', r.listItems, r.listItems.items.map((x) => rowOf('listItems', x.id, x.title, F.listItems(x), [x.memo], x.tripId, names, parsed,
      { kind: 'checked', value: x.checked }))),
    reminders: groupOf('reminders', r.reminders, r.reminders.items.map((x) => rowOf('reminders', x.id, x.title, F.reminders(x), [], x.tripId, names, parsed))),
    attachments: groupOf('attachments', r.attachments, r.attachments.items.map((a) => rowOf('attachments', a.id, a.title, F.attachments(a), [a.url], a.tripId, names, parsed, attachmentFact(a)))),
  };
  const groups: SearchGroupView[] = [];
  for (const kind of SEARCH_GROUP_ORDER) {
    if (kind === 'history') {
      if (i.history.status !== 'ready' || i.history.rows.length === 0) continue;
      const rows = i.history.rows.map((h): SearchRow => ({
        key: `history:${h.id}`,
        kind: 'history',
        title: buildExcerpt(h.memo, needle) ?? buildTermExcerpt(h.memo, parsed) ?? h.memo,
        excerpt: null,
        scope: scopeOf('history', h.trip_id, names),
        target: searchTargetFor('history', h.id),
        fact: null,
      }));
      groups.push({ kind, count: rows.length, countIsLowerBound: i.history.hasMore, rows, more: i.history.hasMore ? { kind: 'unknown' } : { kind: 'none' } });
    } else if (byKind[kind].rows.length > 0) {
      groups.push(byKind[kind]);
    }
  }
  // 狭い語で、予定の当たりが種類だけの時は、ほかの種類の後ろに置く（何も隠さない）
  const weak = r.events.kindOnly ? groups.findIndex((g) => g.kind === 'events') : -1;
  if (weak !== -1) groups.push(...groups.splice(weak, 1));
  return {
    kind: 'results',
    groups,
    history: { status: i.history.status, scanCapped: i.history.status === 'ready' && i.history.scanCapped },
    empty: groups.length === 0 && i.history.status === 'ready',
  };
}
