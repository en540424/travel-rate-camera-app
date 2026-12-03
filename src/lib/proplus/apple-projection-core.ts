/**
 * ウィジェット・Watch へ渡す射影の「形の広げ」（単位 AW-01）。設計書 pp12-16 §3-2〜§3-5・world-data §5-5・INV-19・INV-23。
 * 純粋関数だけ（react-native・expo・通信・async・時計の直読み・乱数を使わない）。時刻（`now`）と表示の文字（`labels`・`formatEventTime`・
 * `formatDayLabel`・`categoryLabel`）は引数で受ける。辞書（`src/i18n/dict`）には触らない（辞書のキーの追加は AW-03）。
 *
 * ■ W-12 の上に足す（W-12 の中身は作り直さない・出力を変えない）
 * 中身の選び方（今日・今日以降の予定・リマインダー・持ち物・買い物の10件）は `proplus-projection-core.ts` の `buildWidgetSnapshot` が決める。
 * ここはその結果に、`lang`・`variant`・`links`・`labels`・`timelineHints`・予定の `timeText`・`link`・分類の訳・大きさの上限と削り方を足す。
 * Watch の context（`WatchContextV1`）は、旅行の期間の予定・日付の一覧・リマインダー100件・持ち物と買い物の全部（各300件）・`ack` を持つ。
 *
 * ■ 守ること
 * - 権限（INV-19）：`access` が `full` でない時は、読み込みの状態に依らず locked の射影を作る。**locked の射影は `state`・`trip` を一切読まない**
 *   （題名・メモ・場所・金額の入る余地を無くす）。`labels` は案内の文だけ（件数などの引数も入れない）。`links` は残す（プランの画面へ行ける）。
 *   `full` で読み込みが `blocked`・読み込み中の時は書かない（前の射影を残す：INV-23）。`full` × `empty` は中身が空で `locked: false`
 * - 入れないもの：金額・レート・記録・写真・添付・位置の座標・旅行メモ・AI の内容・利用者 ID。予定のメモは Watch にだけ先頭300文字まで。
 *   場所は名前だけ（Watch の予定）。持ち物・買い物のメモ・数量は入れない
 * - 大きさ：UTF-8 の JSON（`JSON.stringify` の空白なし）のバイト数が上限以下。超える時は §3-4 の順で削る
 *   （Watch の `memo` を100文字へ → 今日より前の予定 → 完了したリマインダー → チェック済みの項目）。それでも超える時は、
 *   大事でない順（買い物 → 持ち物 → リマインダー → 予定）に後ろから削る（設計に無い最後の手段）。削った時は `labels` に「一部だけ表示」の文を入れる
 * - 時刻：`validUntil` は W-12 の `projectionValidUntil`。`timelineHints` は、これから先の予定の開始・次の日付の変わり目・`validUntil`
 *   （昇順・重複なし・最大24。切る時も `validUntil` は残す）。日付・時刻は引数の時刻帯で求める（実行環境の時刻帯に依らない）
 */
import { APPLE_COMPANION, APPLE_EXTERNAL_LINK } from '@/config/apple-companion';
import type { AppLanguage } from '@/i18n/i18n-core';

import { proPlusCapability } from './proplus-permissions-core';
import type { ProPlusAccess } from './proplus-access-core';
import { buildWidgetSnapshot, lockedReasonOf, projectionValidUntil, projectionWriteMode, PROJECTION_VERSION } from './proplus-projection-core';
import type { ProjectionLocked } from './proplus-projection-core';
import { isReminderActive, reminderFireAt } from './proplus-reminders-core';
import type { WatchOpAck, WatchOpResult } from './proplus-watch-ops-core';
import { eventRange, isValidTimeZone, localToDate, parseLocal, type TripEvent } from './trip-events-core';
import { EMPTY_PROPLUS_STATE_V2, isLive, type ListItem, type ProPlusLoadStatus, type ProPlusStateV2 } from './proplus-v2-core';

export { PROJECTION_VERSION };
export type { ProjectionLocked };

// ─── 型（pp12-16 §3-2。W-12 の同名の型より欄が多い） ──────────────────────────────────────

export type ProjectionVariant = 'prod' | 'dev-isolated';

export const DEEP_LINK_KEYS = ['camera', 'translate', 'history', 'calendar', 'plans', 'schedule', 'reminders', 'packing', 'shopping'] as const;
export type DeepLinks = Record<(typeof DEEP_LINK_KEYS)[number], string>;

/** `labels` のキー。名前空間は辞書の `proplus.widget.*`・`proplus.watch.*`（辞書への足し方は AW-03）。件数の引数は `{count}` */
export const LABEL_KEYS = [
  'quick.camera', 'quick.translate', 'quick.history', 'quick.calendar',
  'list.packing', 'list.shopping', 'list.uncheckedCount', 'today.title', 'today.next',
  'empty.events', 'empty.reminders', 'empty.packing', 'empty.shopping',
  'watch.today', 'watch.schedule', 'watch.reminders', 'watch.packing', 'watch.shopping',
  'locked.upsell', 'locked.expired', 'locked.hidden', 'trimmed.partial',
] as const;
export type LabelKey = (typeof LABEL_KEYS)[number];
export type LabelParams = Readonly<Record<string, string | number>>;
/** 文字を返す関数（辞書の `translate` を包んだもの）か、文字の表（`{count}` を置き換える）。どちらも文は `labelMaxChars` で切る */
export type LabelSource = ((key: LabelKey, params?: LabelParams) => string) | Readonly<Partial<Record<LabelKey, string>>>;
export type ProjectionLabels = Partial<Record<LabelKey, string>>;

const QUICK_KEYS = ['quick.camera', 'quick.translate', 'quick.history', 'quick.calendar'] as const satisfies readonly LabelKey[];
const EMPTY_KEYS = ['empty.events', 'empty.reminders', 'empty.packing', 'empty.shopping'] as const satisfies readonly LabelKey[];
const WIDGET_CONTENT_KEYS = ['list.packing', 'list.shopping', 'today.title', 'today.next'] as const satisfies readonly LabelKey[];
const WATCH_CONTENT_KEYS = ['watch.today', 'watch.schedule', 'watch.reminders', 'watch.packing', 'watch.shopping'] as const satisfies readonly LabelKey[];
const LOCKED_KEY: Record<Exclude<ProjectionLocked, 'none'>, LabelKey> = {
  not_proplus: 'locked.upsell', expired_view_only: 'locked.expired', hidden: 'locked.hidden',
};

/** 状態ごとに `labels` に入れてよいキー（試験が、これ以外のキーが入らないことを確かめる） */
export function allowedLabelKeys(kind: 'widget' | 'watch', locked: boolean, reason: ProjectionLocked = 'none'): readonly LabelKey[] {
  if (locked) {
    const key = LOCKED_KEY[reason === 'none' ? 'hidden' : reason];
    return kind === 'widget' ? [...QUICK_KEYS, key, 'trimmed.partial'] : [key, 'trimmed.partial'];
  }
  return kind === 'widget'
    ? [...QUICK_KEYS, ...WIDGET_CONTENT_KEYS, 'list.uncheckedCount', ...EMPTY_KEYS, 'trimmed.partial']
    : [...WATCH_CONTENT_KEYS, 'list.uncheckedCount', ...EMPTY_KEYS, 'trimmed.partial'];
}

export type ProjEvent = {
  id: string;
  title: string;
  startsAt: string;
  endsAt: string | null;
  allDay: boolean;
  /** 旅行先の時刻帯での表示（`formatEventTime` の結果） */
  timeText: string;
  dateLocal: string;
  tz: string;
  /** 予定（その日）を開く URL（scheme まで含む） */
  link: string;
};

export type ProjReminder = {
  id: string;
  title: string;
  /** 鳴る時刻（UTC ISO）。求められない時は null */
  fireAt: string | null;
  /** 旅行先の時刻帯の `HH:mm`。`fireAt` が null なら null */
  timeText: string | null;
  done: boolean;
  eventId: string | null;
};

export type ProjListItem = {
  id: string;
  title: string;
  listKind: 'packing' | 'shopping';
  checked: boolean;
  /** 持ち物は固定のキーを `categoryLabel` で訳した文字・買い物は自由な文字（30文字まで） */
  category: string | null;
  phase: 'before_departure' | 'before_return' | null;
  tripId: number | null;
};

export type ProjList = { items: ProjListItem[]; total: number; unchecked: number };

export type ProjectionEnvelope = {
  version: 1;
  generatedAt: string;
  /** locked の時は null */
  validUntil: string | null;
  access: ProPlusAccess;
  /** `access !== 'full'`（INV-19） */
  locked: boolean;
  lockedReason: ProjectionLocked;
  lang: AppLanguage;
  variant: ProjectionVariant;
  links: DeepLinks;
  labels: ProjectionLabels;
};

export type WidgetSnapshotV1 = ProjectionEnvelope & {
  kind: 'widget';
  quickLaunch: true;
  trip: { id: number; name: string } | null;
  today: { dateLocal: string; tz: string } | null;
  events: ProjEvent[];
  reminders: ProjReminder[];
  packing: ProjList;
  shopping: ProjList;
  timelineHints: string[];
};

export type WatchEvent = ProjEvent & { placeName: string | null; memo: string; reminderIds: string[] };
export type WatchAck = { opId: string; result: WatchOpResult };

export type WatchContextV1 = ProjectionEnvelope & {
  kind: 'watch';
  trip: { id: number; name: string; startDate: string | null; endDate: string | null } | null;
  days: { dateLocal: string; label: string }[];
  events: WatchEvent[];
  reminders: ProjReminder[];
  packing: ProjListItem[];
  shopping: ProjListItem[];
  ack: WatchAck[];
};

// ─── 入力 ──────────────────────────────────────────────────────────────────────────────

export type AppleProjectionTrip = { id: number; name: string; startDate?: string | null; endDate?: string | null };

/** 大きさの上限（既定は設定の値）。試験が小さい値を渡して削り方を確かめるために受ける */
export type AppleProjectionLimits = { widgetMaxBytes?: number; watchMaxBytes?: number };

export type AppleProjectionInput = {
  state: ProPlusStateV2;
  access: ProPlusAccess;
  loadStatus: ProPlusLoadStatus;
  now: Date;
  /** 使用中の旅行。無ければ null */
  trip: AppleProjectionTrip | null;
  /** 「今日」を決める旅行先の IANA 時刻帯。読めない・無ければ UTC */
  tz: string | null;
  /** 権利の期限（RevenueCat の `expirationDate`）。今より後の時だけ `validUntil` に効く */
  entitlementExpiresAt?: string | null;
  lang: AppLanguage;
  variant: ProjectionVariant;
  labels: LabelSource;
  /** 予定の時刻の表示（`formatEventTime` を辞書の `t` で包んだもの） */
  formatEventTime: (e: { startsLocal: string; endsLocal: string | null; allDay: boolean }) => string;
  /** 持ち物の分類のキー → 訳した文字。無ければキーのまま */
  categoryLabel?: (key: string) => string;
  /** Watch の日付の切り替えの表示。無ければ `YYYY-MM-DD` のまま */
  formatDayLabel?: (dateLocal: string) => string;
  limits?: AppleProjectionLimits;
};

export type AppleWatchInput = AppleProjectionInput & {
  /** 直近の操作の結果（古い順）。末尾から `watchMaxAck` 件を入れる */
  ack?: readonly WatchOpAck[];
};

export type AppleProjectionResult<T> =
  | { write: false; reason: 'load_not_ok' | 'too_large' }
  | { write: true; snapshot: T; /** 大きさの上限のために削った */ trimmed: boolean };

// ─── 小さな道具 ───────────────────────────────────────────────────────────────────────

/** UTF-8 のバイト数（`Buffer`・`TextEncoder` を使わない。対にならない半端なサロゲートは JSON が6文字の逃げ字にするので6と数える） */
export function utf8Length(s: string): number {
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length && s.charCodeAt(i + 1) >= 0xdc00 && s.charCodeAt(i + 1) <= 0xdfff) {
      n += 4;
      i++;
    } else if (c >= 0xd800 && c <= 0xdfff) n += 6;
    else n += 3;
  }
  return n;
}

/** 射影の大きさ（`JSON.stringify` の空白なしの UTF-8 のバイト数）。上限の判定は全部これ */
export function projectionBytes(value: unknown): number {
  return utf8Length(JSON.stringify(value));
}

/** 先頭から `max` コードポイントまで（絵文字・サロゲート対を途中で切らない） */
export function clipChars(s: unknown, max: number): string {
  if (typeof s !== 'string') return '';
  if (s.length <= max) return s;
  let out = '';
  let n = 0;
  for (const ch of s) {
    if (n >= max) break;
    out += ch;
    n++;
  }
  return out;
}

function validId(id: unknown): id is string {
  return typeof id === 'string' && id.length > 0 && id.length <= APPLE_COMPANION.projIdMaxChars;
}

const EVENT_ID_RE = new RegExp(APPLE_EXTERNAL_LINK.eventIdPattern);

function validDate(s: unknown): s is string {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && parseLocal(s, true) !== null;
}

/** 予定の link の `date=` に入れてよいか：暦にあり、入口 `deep-link-core.ts` が通す年の範囲（`APPLE_EXTERNAL_LINK.dateYearMin`〜`dateYearMax`）の中 */
function linkDateOk(s: unknown): s is string {
  if (!validDate(s)) return false;
  const y = Number(s.slice(0, 4));
  return y >= APPLE_EXTERNAL_LINK.dateYearMin && y <= APPLE_EXTERNAL_LINK.dateYearMax;
}

function nextDate(date: string): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
}

function localDateIn(ms: number, tz: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
}

/** 旅行先の時刻帯の `HH:mm`（24時間・0埋め） */
function hhmmIn(ms: number, tz: string): string {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(ms));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '00';
  return `${get('hour').padStart(2, '0')}:${get('minute').padStart(2, '0')}`;
}

const ACCESS_VALUES: readonly string[] = ['hidden', 'upsell', 'read_only', 'full'];

/** 知らない `access` は `hidden`（中身を出さない側）へ倒す */
function safeAccess(access: unknown): ProPlusAccess {
  return typeof access === 'string' && ACCESS_VALUES.includes(access) ? (access as ProPlusAccess) : 'hidden';
}

// ─── links・labels ────────────────────────────────────────────────────────────────────

const LINK_PATHS: Record<(typeof DEEP_LINK_KEYS)[number], string> = {
  camera: 'camera', translate: 'translate', history: 'history', calendar: 'calendar', plans: 'plans',
  schedule: 'trip/schedule', reminders: 'trip/reminders', packing: 'trip/packing', shopping: 'trip/shopping',
};

function schemeOf(variant: ProjectionVariant): string {
  return variant === 'dev-isolated' ? APPLE_EXTERNAL_LINK.schemes['dev-isolated'] : APPLE_EXTERNAL_LINK.schemes.prod;
}

/** 外の道の URL（pp12-16 §4-5・scheme まで含む）。Swift 側で組み立てない */
export function buildDeepLinks(variant: ProjectionVariant): DeepLinks {
  const scheme = schemeOf(variant);
  const out = {} as DeepLinks;
  for (const key of DEEP_LINK_KEYS) out[key] = `${scheme}://x/${LINK_PATHS[key]}`;
  return out;
}

/** 予定（その日）を開く URL。形の合わない日付・id は URL に入れない（入口 `deep-link-core.ts` が同じ形で検査する） */
export function buildEventLink(variant: ProjectionVariant, dateLocal: string, eventId: string): string {
  const query: string[] = [];
  if (linkDateOk(dateLocal)) query.push(`date=${dateLocal}`);
  if (EVENT_ID_RE.test(eventId)) query.push(`event=${eventId}`);
  return `${schemeOf(variant)}://x/${LINK_PATHS.schedule}${query.length > 0 ? `?${query.join('&')}` : ''}`;
}

function resolveLabel(source: LabelSource, key: LabelKey, params?: LabelParams): string {
  let text: unknown;
  if (typeof source === 'function') {
    text = source(key, params);
  } else {
    const own = Object.prototype.hasOwnProperty.call(source, key) ? source[key] : undefined;
    text = typeof own === 'string' && params
      ? own.replace(/\{(\w+)\}/g, (m, name: string) => (Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : m))
      : own;
  }
  return clipChars(typeof text === 'string' && text.length > 0 ? text : key, APPLE_COMPANION.labelMaxChars);
}

function pickLabels(source: LabelSource, keys: readonly LabelKey[], params: Partial<Record<LabelKey, LabelParams>> = {}): ProjectionLabels {
  const out: ProjectionLabels = {};
  for (const key of keys) out[key] = resolveLabel(source, key, params[key]);
  return out;
}

// ─── locked の外枠 ────────────────────────────────────────────────────────────────────

type Mode = 'locked' | 'content' | 'empty';

function modeOf(access: ProPlusAccess, loadStatus: ProPlusLoadStatus, kind: 'widget' | 'watch'): Mode | 'skip' {
  const mode = projectionWriteMode(access, loadStatus);
  if (mode === 'skip') return 'skip';
  // 表の側の二重の確認：中身を出してよい（`deliver`）のは `full` だけ。そうでなければ読み込みの状態に依らず locked
  if (mode === 'locked' || !proPlusCapability(access, kind).deliver) return 'locked';
  return mode;
}

function lockedEnvelope(input: AppleProjectionInput, access: ProPlusAccess, kind: 'widget' | 'watch'): ProjectionEnvelope {
  const reason = lockedReasonOf(access) ?? 'hidden';
  const key = LOCKED_KEY[reason === 'none' ? 'hidden' : reason];
  const keys = kind === 'widget' ? [...QUICK_KEYS, key] : [key];
  return {
    version: PROJECTION_VERSION, generatedAt: input.now.toISOString(), validUntil: null, access,
    locked: true, lockedReason: reason === 'none' ? 'hidden' : reason, lang: input.lang, variant: input.variant,
    links: buildDeepLinks(input.variant), labels: pickLabels(input.labels, keys),
  };
}

// ─── timelineHints ───────────────────────────────────────────────────────────────────

/**
 * ウィジェットが entry を置く時刻（UTC ISO・昇順・重複なし・最大 `timelineHintsMax`）。
 * 入れるもの：これから（`now` より後・`validUntil` より前）の予定の開始・次の日付の変わり目（旅行先の時刻帯の次の 0:00）・`validUntil`。
 * 数が多い時は早い方から残し、**`validUntil` は必ず残す**（受け手が locked の表示へ切り替える時刻）。
 */
export function buildTimelineHints(now: Date, validUntilIso: string, eventStartsAt: readonly string[], tz: string): string[] {
  const nowMs = now.getTime();
  const untilMs = Date.parse(validUntilIso);
  const set = new Set<number>();
  const consider = (ms: number | null | undefined) => {
    if (typeof ms === 'number' && Number.isFinite(ms) && ms > nowMs && ms < untilMs) set.add(ms);
  };
  for (const s of eventStartsAt) consider(Date.parse(s));
  const zone = isValidTimeZone(tz) ? tz : 'UTC';
  const today = localDateIn(nowMs, zone);
  consider(localToDate(`${nextDate(today)}T00:00`, zone)?.getTime());
  const sorted = [...set].sort((a, b) => a - b).slice(0, Math.max(0, APPLE_COMPANION.timelineHintsMax - 1));
  return [...sorted, untilMs].map((ms) => new Date(ms).toISOString());
}

// ─── 中身の部品 ───────────────────────────────────────────────────────────────────────

function categoryOf(item: { listKind: 'packing' | 'shopping'; category: string | null }, categoryLabel?: (key: string) => string): string | null {
  if (item.category === null || item.category === undefined) return null;
  if (item.listKind === 'packing') {
    const text = categoryLabel ? categoryLabel(item.category) : item.category;
    return clipChars(typeof text === 'string' ? text : item.category, APPLE_COMPANION.projCategoryMaxChars);
  }
  return clipChars(item.category, APPLE_COMPANION.projCategoryMaxChars);
}

function toProjItem(i: ListItem, categoryLabel?: (key: string) => string): ProjListItem {
  return {
    id: i.id, title: clipChars(i.title, APPLE_COMPANION.projTitleMaxChars), listKind: i.listKind, checked: i.checked,
    category: categoryOf(i, categoryLabel), phase: i.phase, tripId: i.tripId,
  };
}

function sortedLive(rows: ListItem[]): ListItem[] {
  return rows.filter((i) => isLive(i) && validId(i.id)).sort((a, b) => Number(a.checked) - Number(b.checked) || a.sortKey - b.sortKey || a.id.localeCompare(b.id));
}

function sizeLimit(input: AppleProjectionInput, kind: 'widget' | 'watch'): number {
  const given = kind === 'widget' ? input.limits?.widgetMaxBytes : input.limits?.watchMaxBytes;
  return typeof given === 'number' && given >= 0 ? given : kind === 'widget' ? APPLE_COMPANION.widgetMaxBytes : APPLE_COMPANION.watchMaxBytes;
}

/** 大きさに収まるまで、段を1つずつ当てる。最後の段（後ろから削る）は二分探索で、収まる最大の件数を残す */
type TailCut = { get: () => readonly unknown[]; set: (rows: never[]) => void };

function fitToLimit(render: (trimmed: boolean) => unknown, max: number, steps: readonly (() => void)[], tails: readonly TailCut[]): 'fits' | 'trimmed' | 'too_large' {
  if (projectionBytes(render(false)) <= max) return 'fits';
  for (const step of steps) {
    step();
    if (projectionBytes(render(true)) <= max) return 'trimmed';
  }
  for (const tail of tails) {
    const all = tail.get();
    tail.set([]);
    if (projectionBytes(render(true)) > max) continue; // 空にしても収まらない：次の種類へ
    let lo = 0;
    let hi = all.length;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      tail.set(all.slice(0, mid) as never[]);
      if (projectionBytes(render(true)) <= max) lo = mid;
      else hi = mid - 1;
    }
    tail.set(all.slice(0, lo) as never[]);
    return 'trimmed';
  }
  return 'too_large';
}

// ─── ウィジェット ─────────────────────────────────────────────────────────────────────

/**
 * ウィジェットの射影（`widget-snapshot-v1.json` の中身。pp12-16 §3-2）。W-12 の `buildWidgetSnapshot` の結果に、広げた欄を足す。
 * `access !== 'full'` は読み込みの状態に依らず locked（`state`・`trip` を読まない）。`full` で `blocked`・読み込み中は書かない。
 */
export function buildAppleWidgetSnapshot(input: AppleProjectionInput): AppleProjectionResult<WidgetSnapshotV1> {
  const access = safeAccess(input.access);
  const mode = modeOf(access, input.loadStatus, 'widget');
  if (mode === 'skip') return { write: false, reason: 'load_not_ok' };
  const max = sizeLimit(input, 'widget');

  if (mode === 'locked') {
    const snapshot: WidgetSnapshotV1 = {
      ...lockedEnvelope(input, access, 'widget'), kind: 'widget', quickLaunch: true, trip: null, today: null,
      events: [], reminders: [], packing: { items: [], total: 0, unchecked: 0 }, shopping: { items: [], total: 0, unchecked: 0 }, timelineHints: [],
    };
    return { write: true, snapshot, trimmed: false };
  }

  const baseResult = buildWidgetSnapshot({
    state: input.state, access, loadStatus: input.loadStatus, now: input.now, tz: input.tz,
    trip: input.trip ? { id: input.trip.id, name: input.trip.name } : null, entitlementExpiresAt: input.entitlementExpiresAt,
  });
  if (!baseResult.write) return { write: false, reason: 'load_not_ok' };
  const base = baseResult.snapshot;
  const state = mode === 'empty' ? EMPTY_PROPLUS_STATE_V2 : input.state;
  const tz = base.today?.tz ?? 'UTC';

  const events: ProjEvent[] = [];
  for (const pe of base.events) {
    const src = state.events.find((e: TripEvent) => e.id === pe.id && isLive(e));
    if (!src || !validId(pe.id)) continue;
    events.push({
      id: pe.id, title: clipChars(pe.title, APPLE_COMPANION.projTitleMaxChars), startsAt: pe.startsAt, endsAt: pe.endsAt, allDay: pe.allDay,
      timeText: clipChars(input.formatEventTime({ startsLocal: src.startsLocal, endsLocal: src.endsLocal, allDay: src.allDay }), APPLE_COMPANION.labelMaxChars),
      dateLocal: pe.dateLocal, tz: pe.tz, link: buildEventLink(input.variant, pe.dateLocal, pe.id),
    });
  }
  const reminders: ProjReminder[] = base.reminders.filter((r) => validId(r.id)).map((r) => ({
    id: r.id, title: clipChars(r.title, APPLE_COMPANION.projTitleMaxChars), fireAt: r.fireAt, timeText: hhmmIn(Date.parse(r.fireAt), tz), done: r.done, eventId: validId(r.eventId) ? r.eventId : null,
  }));
  const lists = (list: typeof base.packing, rows: ListItem[]): ProjList => {
    const known = new Set(rows.map((r) => r.id));
    return { items: list.items.filter((i) => known.has(i.id) && validId(i.id)).map((i) => ({ ...i, title: clipChars(i.title, APPLE_COMPANION.projTitleMaxChars), category: categoryOf(i, input.categoryLabel) })), total: list.total, unchecked: list.unchecked };
  };
  const work = {
    events,
    reminders,
    packing: lists(base.packing, state.listItems),
    shopping: lists(base.shopping, state.listItems),
  };
  const validUntil = base.validUntil ?? projectionValidUntil(input.now, input.entitlementExpiresAt);
  const labelParams = (): Partial<Record<LabelKey, LabelParams>> => ({ 'list.uncheckedCount': { count: base.packing.unchecked + base.shopping.unchecked } });
  const contentKeys: LabelKey[] = [...QUICK_KEYS, ...WIDGET_CONTENT_KEYS, 'list.uncheckedCount', ...EMPTY_KEYS];
  const baseLabels = pickLabels(input.labels, contentKeys, labelParams());
  const partial = pickLabels(input.labels, ['trimmed.partial']);

  const render = (trimmed: boolean): WidgetSnapshotV1 => ({
    version: PROJECTION_VERSION, generatedAt: base.generatedAt, validUntil, access, locked: false, lockedReason: 'none',
    lang: input.lang, variant: input.variant, links: buildDeepLinks(input.variant),
    labels: trimmed ? { ...baseLabels, ...partial } : baseLabels,
    kind: 'widget', quickLaunch: true,
    trip: base.trip ? { id: base.trip.id, name: clipChars(base.trip.name, APPLE_COMPANION.projTitleMaxChars) } : null,
    today: base.today,
    events: work.events, reminders: work.reminders, packing: work.packing, shopping: work.shopping,
    timelineHints: buildTimelineHints(input.now, validUntil, work.events.map((e) => e.startsAt), tz),
  });

  const todayDate = base.today?.dateLocal ?? '';
  const outcome = fitToLimit(render, max, [
    () => { work.events = work.events.filter((e) => e.dateLocal >= todayDate); },
    () => { work.reminders = work.reminders.filter((r) => !r.done); },
    () => {
      work.packing = { ...work.packing, items: work.packing.items.filter((i) => !i.checked) };
      work.shopping = { ...work.shopping, items: work.shopping.items.filter((i) => !i.checked) };
    },
  ], [
    { get: () => work.shopping.items, set: (rows) => { work.shopping = { ...work.shopping, items: rows }; } },
    { get: () => work.packing.items, set: (rows) => { work.packing = { ...work.packing, items: rows }; } },
    { get: () => work.reminders, set: (rows) => { work.reminders = rows; } },
    { get: () => work.events, set: (rows) => { work.events = rows; } },
  ]);
  if (outcome === 'too_large') return { write: false, reason: 'too_large' };
  return { write: true, snapshot: render(outcome === 'trimmed'), trimmed: outcome === 'trimmed' };
}

// ─── Watch ────────────────────────────────────────────────────────────────────────────

function enumerateDays(start: string, end: string, max: number): string[] {
  const out: string[] = [];
  for (let d = start; d <= end && out.length < max; d = nextDate(d)) out.push(d);
  return out;
}

function sanitizeAck(ack: readonly WatchOpAck[] | undefined): WatchAck[] {
  const results: readonly string[] = ['applied', 'stale', 'rejected_locked', 'missing'];
  const out: WatchAck[] = [];
  for (const a of Array.isArray(ack) ? ack : []) {
    if (a && validId(a.opId) && typeof a.result === 'string' && results.includes(a.result)) out.push({ opId: a.opId, result: a.result });
  }
  return out.slice(-APPLE_COMPANION.watchMaxAck);
}

/**
 * Watch の context（`updateApplicationContext` に JSON の文字列1つで入れる形。pp12-16 §3-2）。
 * locked の時も `ack` は残す（操作の結果 `rejected_locked` を返すため。操作の id と結果の語だけで、Pro+ の中身を含まない）。
 */
export function buildWatchContext(input: AppleWatchInput): AppleProjectionResult<WatchContextV1> {
  const access = safeAccess(input.access);
  const mode = modeOf(access, input.loadStatus, 'watch');
  if (mode === 'skip') return { write: false, reason: 'load_not_ok' };
  const max = sizeLimit(input, 'watch');
  const ack = sanitizeAck(input.ack);

  if (mode === 'locked') {
    const snapshot: WatchContextV1 = {
      ...lockedEnvelope(input, access, 'watch'), kind: 'watch', trip: null, days: [], events: [], reminders: [], packing: [], shopping: [], ack,
    };
    return { write: true, snapshot, trimmed: false };
  }

  const state = mode === 'empty' ? EMPTY_PROPLUS_STATE_V2 : input.state;
  const trip = mode === 'empty' ? null : input.trip;
  const tz = input.tz && isValidTimeZone(input.tz) ? input.tz : 'UTC';
  const nowMs = input.now.getTime();
  const todayDate = localDateIn(nowMs, tz);
  const dayStart = localToDate(`${todayDate}T00:00`, tz)?.getTime() ?? nowMs;
  const dayEnd = localToDate(`${nextDate(todayDate)}T00:00`, tz)?.getTime() ?? dayStart + 86_400_000;
  const validUntil = projectionValidUntil(input.now, input.entitlementExpiresAt);
  const dayLabel = (d: string) => clipChars(input.formatDayLabel ? input.formatDayLabel(d) : d, APPLE_COMPANION.labelMaxChars);

  // 旅行の期間の予定と日付の一覧
  type EventRow = { e: TripEvent; startMs: number; endIso: string | null };
  let days: { dateLocal: string; label: string }[] = [];
  let eventRows: EventRow[] = [];
  let startDate: string | null = null;
  let endDate: string | null = null;
  if (trip) {
    startDate = validDate(trip.startDate) ? trip.startDate : null;
    endDate = validDate(trip.endDate) ? trip.endDate : null;
    if (startDate && endDate && startDate > endDate) { startDate = null; endDate = null; }
    const rows: EventRow[] = [];
    for (const e of state.events) {
      if (!isLive(e) || e.tripId !== trip.id || !validId(e.id)) continue;
      const r = eventRange(e);
      if (!r) continue;
      rows.push({ e, startMs: r.start.getTime(), endIso: e.endsLocal ? (localToDate(e.endsLocal, e.tz, e.allDay)?.toISOString() ?? null) : null });
    }
    const dateOf = (x: EventRow) => x.e.startsLocal.slice(0, 10);
    const dayList = startDate && endDate
      ? enumerateDays(startDate, endDate, APPLE_COMPANION.watchMaxDays)
      : [...new Set(rows.map(dateOf))].sort().slice(0, APPLE_COMPANION.watchMaxDays);
    const daySet = new Set(dayList);
    days = dayList.map((d) => ({ dateLocal: d, label: dayLabel(d) }));
    const inPeriod = rows.filter((x) => daySet.has(dateOf(x))).sort((a, b) => a.startMs - b.startMs || a.e.id.localeCompare(b.e.id));
    if (inPeriod.length <= APPLE_COMPANION.watchMaxEvents) eventRows = inPeriod;
    else {
      // 多い時は今日以降を先に残し、足りない分を今日より前の新しい方から足す
      const upcoming = inPeriod.filter((x) => dateOf(x) >= todayDate).slice(0, APPLE_COMPANION.watchMaxEvents);
      const past = inPeriod.filter((x) => dateOf(x) < todayDate).slice(-(APPLE_COMPANION.watchMaxEvents - upcoming.length));
      eventRows = [...(APPLE_COMPANION.watchMaxEvents - upcoming.length > 0 ? past : []), ...upcoming];
    }
  }
  const placeNames = new Map<string, string>();
  for (const p of state.places) if (isLive(p) && typeof p.name === 'string') placeNames.set(p.id, clipChars(p.name, APPLE_COMPANION.projTitleMaxChars));
  const baseEvents = eventRows.map(({ e, endIso }) => ({
    id: e.id, title: clipChars(e.title, APPLE_COMPANION.projTitleMaxChars), startsAt: localToDate(e.startsLocal, e.tz, e.allDay)!.toISOString(), endsAt: endIso, allDay: e.allDay,
    timeText: clipChars(input.formatEventTime({ startsLocal: e.startsLocal, endsLocal: e.endsLocal, allDay: e.allDay }), APPLE_COMPANION.labelMaxChars),
    dateLocal: e.startsLocal.slice(0, 10), tz: e.tz, link: buildEventLink(input.variant, e.startsLocal.slice(0, 10), e.id),
    placeName: e.placeId !== null ? (placeNames.get(e.placeId) ?? null) : null,
    memo: clipChars(e.memo, APPLE_COMPANION.watchMemoMaxChars),
  }));

  // リマインダー：今日以降の鳴るものと、今日完了したもの
  const remRows: { r: ProjReminder; sortMs: number }[] = [];
  if (trip) {
    for (const r of state.reminders) {
      if (!isLive(r) || !r.enabled || r.tripId !== trip.id || !validId(r.id)) continue;
      const fire = reminderFireAt(state, r);
      let done: boolean;
      let sortMs: number;
      if (r.doneAt !== null) {
        const doneMs = Date.parse(r.doneAt);
        if (Number.isNaN(doneMs) || doneMs < dayStart || doneMs >= dayEnd) continue;
        done = true;
        sortMs = fire ? fire.getTime() : doneMs;
      } else {
        if (!isReminderActive(state, r) || !fire || fire.getTime() < dayStart) continue;
        done = false;
        sortMs = fire.getTime();
      }
      remRows.push({
        sortMs,
        r: {
          id: r.id, title: clipChars(r.title, APPLE_COMPANION.projTitleMaxChars), fireAt: fire ? fire.toISOString() : null,
          timeText: fire ? hhmmIn(fire.getTime(), tz) : null, done, eventId: r.target.type === 'event' && validId(r.target.eventId) ? r.target.eventId : null,
        },
      });
    }
  }
  const allReminders = remRows.sort((a, b) => a.sortMs - b.sortMs || a.r.id.localeCompare(b.r.id)).slice(0, APPLE_COMPANION.watchMaxReminders).map((x) => x.r);

  const packingRows = trip ? sortedLive(state.listItems.filter((i) => i.listKind === 'packing' && i.tripId === trip.id)) : [];
  const shoppingRows = sortedLive(state.listItems.filter((i) => i.listKind === 'shopping' && (i.tripId === null || (trip !== null && i.tripId === trip.id))));
  const work = {
    events: baseEvents,
    reminders: allReminders,
    packing: packingRows.slice(0, APPLE_COMPANION.watchMaxListItems).map((i) => toProjItem(i, input.categoryLabel)),
    shopping: shoppingRows.slice(0, APPLE_COMPANION.watchMaxListItems).map((i) => toProjItem(i, input.categoryLabel)),
    memoChars: APPLE_COMPANION.watchMemoMaxChars as number,
  };
  const uncheckedAll = packingRows.filter((i) => !i.checked).length + shoppingRows.filter((i) => !i.checked).length;
  const baseLabels = pickLabels(input.labels, [...WATCH_CONTENT_KEYS, 'list.uncheckedCount', ...EMPTY_KEYS], { 'list.uncheckedCount': { count: uncheckedAll } });
  const partial = pickLabels(input.labels, ['trimmed.partial']);

  const render = (trimmed: boolean): WatchContextV1 => {
    const remIds = new Map<string, string[]>();
    for (const r of work.reminders) if (r.eventId !== null) remIds.set(r.eventId, [...(remIds.get(r.eventId) ?? []), r.id]);
    return {
      version: PROJECTION_VERSION, generatedAt: input.now.toISOString(), validUntil, access, locked: false, lockedReason: 'none',
      lang: input.lang, variant: input.variant, links: buildDeepLinks(input.variant),
      labels: trimmed ? { ...baseLabels, ...partial } : baseLabels,
      kind: 'watch',
      trip: trip ? { id: trip.id, name: clipChars(trip.name, APPLE_COMPANION.projTitleMaxChars), startDate, endDate } : null,
      days,
      events: work.events.map((e) => ({ ...e, memo: clipChars(e.memo, work.memoChars), reminderIds: remIds.get(e.id) ?? [] })),
      reminders: work.reminders, packing: work.packing, shopping: work.shopping, ack,
    };
  };

  const outcome = fitToLimit(render, max, [
    () => { work.memoChars = Math.min(work.memoChars, APPLE_COMPANION.watchMemoTrimmedChars); },
    () => { work.events = work.events.filter((e) => e.dateLocal >= todayDate); },
    () => { work.reminders = work.reminders.filter((r) => !r.done); },
    () => {
      work.packing = work.packing.filter((i) => !i.checked);
      work.shopping = work.shopping.filter((i) => !i.checked);
    },
  ], [
    { get: () => work.shopping, set: (rows) => { work.shopping = rows; } },
    { get: () => work.packing, set: (rows) => { work.packing = rows; } },
    { get: () => work.reminders, set: (rows) => { work.reminders = rows; } },
    { get: () => work.events, set: (rows) => { work.events = rows; } },
  ]);
  if (outcome === 'too_large') return { write: false, reason: 'too_large' };
  return { write: true, snapshot: render(outcome === 'trimmed'), trimmed: outcome === 'trimmed' };
}
