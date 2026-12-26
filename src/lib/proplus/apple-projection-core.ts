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
 *   最後の手段として**後ろから**削る。順は「持ち物と買い物を**同じ割合**で（片方だけが先に 0 になる事は、もう片方も 1 件ずつしか残らない時だけ）
 *   → それでも超える時はリマインダー → 予定」（設計に無い最後の手段。値は案：H-AW11）。削った時は `labels` に「一部だけ表示」の文を入れ、
 *   **どの種類が削られたかを `trimmed`（種類ごとの真偽）で渡す**。`trimmed.events` は件数の上限で予定が落ちた時も true（下の型の注釈）。Watch は全件数を `totals` に持つ（削っても残る欄）ので、受け手は「空」と「削られた」を見分けられる
 * - 時刻：`validUntil` は W-12 の `projectionValidUntil`。`timelineHints` は、これから先の予定の開始・次の日付の変わり目・`validUntil`
 *   （昇順・重複なし・最大24。切る時も次の日付の変わり目と `validUntil` は残す）。日付・時刻は引数の時刻帯で求める（実行環境の時刻帯に依らない）
 * - 全域：`access` が `full` でない時の locked の射影は、どんな `labels`・`now`・`lang`・`variant`・`loadStatus`・`ack`・入力そのもの（null・投げる getter・Proxy）でも
 *   **例外を投げず、必ず locked の形を返す**（呼び手が例外を握りつぶして前の full の射影が外に残る事を防ぐ）。`full` の道も、入力の形が不正（`now` が不正・
 *   `loadStatus` が読めない・`state` が壊れている）なら例外にせず `write: false`（前の射影を残す）で返す。`lang`・`variant` は一覧に無い値なら既定（`en`・`prod`）へ倒す
 *
 * ■ 呼び手（AW-04）への申し送り（このファイルでは守れない所）
 * - 権利がまだ分からない起動直後の `access` で呼ぶと、locked を書いてから full に戻る（ウィジェットが一瞬 locked になる）。**権利が確定してから呼ぶ**
 * - ロック画面ウィジェットで題名を出さない（H-AW09）のは Swift の側の決め。射影は題名を持っているので、Swift が出さない事を守る
 * - 端末の時計を戻すと `validUntil` が効かない（受け手は端末の時計で期限を見る）。端末の時計が正しい前提（設計 §9 の限界）
 *
 * ■ 文字の切り方の限界（`clipChars`）
 * コードポイント単位で切り、切った境目が絵文字・結合文字の途中なら、その連なりごと手前へ戻す（末尾に ZWJ・片方だけの国旗・半端なキーキャップ・肌色の修飾だけ・
 * 結合記号だけ、を残さない）。`Intl.Segmenter` は Hermes に無い見込みなので使わない。**落とし切れない形**：下の範囲表に無い結合文字
 * （他の文字体系の結合記号・インド系の連結子・一部の絵文字の並びなど）は、境目で切れる事がある（表示が少し崩れるだけで、JSON は壊れない）
 */
import { APPLE_COMPANION, APPLE_EXTERNAL_LINK } from '@/config/apple-companion';
import { DEFAULT_LANGUAGE, isAppLanguage, type AppLanguage } from '@/i18n/i18n-core';

import { proPlusCapability } from './proplus-permissions-core';
import type { ProPlusAccess } from './proplus-access-core';
import { buildWidgetSnapshot, lockedReasonOf, projectionValidUntil, projectionWriteMode, PROJECTION_VERSION } from './proplus-projection-core';
import type { ProjectionLocked } from './proplus-projection-core';
import { isReminderActive, reminderFireAt } from './proplus-reminders-core';
import type { WatchOpAck, WatchOpResult } from './proplus-watch-ops-core';
import { endZone, eventRange, hasUsableEnd, isValidTimeZone, localToDate, parseLocal, type EventTimes, type TripEvent } from './trip-events-core';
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
  'list.packing', 'list.shopping', 'list.packing.unchecked', 'list.shopping.unchecked', 'today.title', 'today.next',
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
/** 未チェックの件数の文：リストごと（持ち物・買い物）。件数 `{count}` はそのリストの未チェックの数（2つのリストの合計は渡さない） */
const UNCHECKED_KEYS = ['list.packing.unchecked', 'list.shopping.unchecked'] as const satisfies readonly LabelKey[];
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
    ? [...QUICK_KEYS, ...WIDGET_CONTENT_KEYS, ...UNCHECKED_KEYS, ...EMPTY_KEYS, 'trimmed.partial']
    : [...WATCH_CONTENT_KEYS, ...UNCHECKED_KEYS, ...EMPTY_KEYS, 'trimmed.partial'];
}

export type ProjEvent = {
  id: string;
  title: string;
  startsAt: string;
  endsAt: string | null;
  allDay: boolean;
  /** 旅行先の時刻帯での表示（`formatEventTime` の結果）。ウィジェットでは、今日でない予定は空の文字（終日を除く。`null`・欄なしは不可：Swift が全体を読めなくなる） */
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
  /**
   * このリマインダーが指す予定の id。**null は「予定に結びついていない」と「結びついているが、その予定がこの射影に載っていない」の両方**
   * （ウィジェットは予定を10件までしか載せないので、載らなかった予定を指す `eventId` は null に落とす：`linkReminders`）。
   * Swift は null を「予定に結びついていない」と読んではならない（タップ先を予定でなくリマインダーの画面へ送る程度に留める）。
   * Watch は予定を全部（200件まで）載せるので、載っていない予定を指す事は、期間外・200件の上限・大きさの上限で削った時に限る
   */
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

/**
 * 大きさの上限のために**削った**種類（locked・削っていない時は全部 false）。件数の上限〈リマインダー・持ち物・買い物〉で切れた分は含めない（Watch は `totals` と比べる）。
 * **`events` だけは件数の上限で切れた時も true**（受け手は、後の日の一覧が全部そろっているかをこれで決める）。ウィジェットは `validUntil` を含む日（`today.tz`）の
 * 終わりより前に始まる予定が落ちた時、Watch は件数の上限で1件でも落ちた時
 */
export type TrimmedKinds = {
  events: boolean; reminders: boolean; packing: boolean; shopping: boolean;
  /** 作った時刻より後に始まる予定が、射影に載っていない（理由は件数・大きさの上限・Watch の日付の窓のどれでも）。受け手が「次の予定は無い」と言えるかを決める */
  upcoming: boolean;
};
export type WatchTrimmed = TrimmedKinds & { memo: boolean };

/** Watch：種類ごとの全件数（件数の上限・大きさの削りの前の数。削っても残る欄。locked の時は入れない＝件数も Pro+ の中身） */
export type WatchTotals = {
  events: number;
  reminders: number;
  packing: { total: number; unchecked: number };
  shopping: { total: number; unchecked: number };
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
  /** 作った日（`today`）より後で、最初に鳴るリマインダーの時刻（`validUntil` を含む日の終わりまで）。無ければ null。受け手は、この日より前の後の日を「ありません」と言える */
  laterReminderAt: string | null;
  trimmed: TrimmedKinds;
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
  /** locked の時は null（件数も Pro+ の中身） */
  totals: WatchTotals | null;
  trimmed: WatchTrimmed;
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
  /**
   * 終了した（アーカイブ済み）旅行の id（DB の `archived_at IS NOT NULL`。H-X25）。**必須**（渡し忘れを型で止める）。
   * その旅行のリマインダーは鳴らないので、ウィジェットの「次のリマインダー」にも Watch の鳴る物にも出さない（通知の予約と同じ規則）。`trip` がある時だけ使う
   */
  endedTripIds: ReadonlySet<number>;
  lang: AppLanguage;
  variant: ProjectionVariant;
  labels: LabelSource;
  /** 予定の時刻の表示（`formatEventTime` を辞書の `t` で包んだもの） */
  formatEventTime: (e: EventTimes) => string;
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
  | { write: false; reason: 'load_not_ok' | 'too_large' | 'invalid_input' }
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

/**
 * 結合文字・連なりの続き（これが切った境目の次に来る時は、境目が連なりの途中）。範囲は注釈のとおり（網羅ではない）。
 * **`Intl.Segmenter`（書記素の正式な切り方）を使わない理由**：Hermes（React Native の実行環境）に無く、使える端末と使えない端末で切れる場所が変わる。
 * この core は node の試験と端末で同じ出力にしたい（純粋・決定的）ので、静的な範囲の表で近似する。
 * 範囲に入れた物：絵文字の連なり・結合記号・日本語の濁点・ハングルの中声終声・タイ文字・ラオ文字・デーヴァナーガリー・ベンガル文字・タミル文字・
 * アラビア文字の母音記号・ヘブライ文字の点。**入れていない物**（切る場所がずれうる）：上の文字以外のインド系・東南アジア系の文字（クメール・ビルマ・シンハラ・
 * テルグ・カンナダ・マラヤーラム・グジャラート・グルムキー・オリヤー等）の結合記号と、絵文字以外の拡張書記素（Indic の子音の連なりはヴィラーマの後だけ別に扱う：`isViramaJoin`）
 */
function isClusterExtender(cp: number): boolean {
  return cp === 0x200d // ZWJ
    || (cp >= 0xfe00 && cp <= 0xfe0f) // 異体字選択子（絵文字表示 FE0F を含む）
    || cp === 0x20e3 // keycap
    || (cp >= 0x1f3fb && cp <= 0x1f3ff) // 肌色の修飾
    || (cp >= 0xe0020 && cp <= 0xe007f) // タグ（旗の連なり）
    || (cp >= 0xe0100 && cp <= 0xe01ef) // 異体字選択子の補助
    || (cp >= 0x0300 && cp <= 0x036f) || (cp >= 0x1ab0 && cp <= 0x1aff) || (cp >= 0x1dc0 && cp <= 0x1dff) || (cp >= 0x20d0 && cp <= 0x20ff) || (cp >= 0xfe20 && cp <= 0xfe2f) // 結合する記号
    || cp === 0x3099 || cp === 0x309a || (cp >= 0x302a && cp <= 0x302f) // 日本語の濁点・半濁点（結合）・漢字の声調記号
    || (cp >= 0x1160 && cp <= 0x11ff) // ハングルの中声・終声（NFD の音節）
    || cp === 0x0e31 || (cp >= 0x0e34 && cp <= 0x0e3a) || (cp >= 0x0e47 && cp <= 0x0e4e) // タイ文字の結合
    || (cp >= 0x0900 && cp <= 0x0903) || (cp >= 0x093a && cp <= 0x094f) // デーヴァナーガリーの結合
    || (cp >= 0x0951 && cp <= 0x0957) || cp === 0x0962 || cp === 0x0963 // デーヴァナーガリーの声調記号・母音記号（続き）
    || cp === 0x0e33 // タイ文字の SARA AM（結合記号ではないが書記素の続き：SpacingMark）
    || cp === 0x0eb1 || cp === 0x0eb3 || (cp >= 0x0eb4 && cp <= 0x0ebc) || (cp >= 0x0ec8 && cp <= 0x0ecd) // ラオ文字の結合
    || (cp >= 0x064b && cp <= 0x065f) || cp === 0x0670 || (cp >= 0x06d6 && cp <= 0x06dc) || (cp >= 0x06df && cp <= 0x06e4) || cp === 0x06e7 || cp === 0x06e8 || (cp >= 0x06ea && cp <= 0x06ed) // アラビア文字の母音記号
    || (cp >= 0x0591 && cp <= 0x05bd) || cp === 0x05bf || cp === 0x05c1 || cp === 0x05c2 || cp === 0x05c4 || cp === 0x05c5 || cp === 0x05c7 // ヘブライ文字の点
    || (cp >= 0x0981 && cp <= 0x0983) || cp === 0x09bc || (cp >= 0x09be && cp <= 0x09cd) || cp === 0x09d7 || cp === 0x09e2 || cp === 0x09e3 // ベンガル文字の結合
    || cp === 0x0b82 || (cp >= 0x0bbe && cp <= 0x0bcd) || cp === 0x0bd7; // タミル文字の結合
}

/** ヴィラーマ（子音の母音を消す記号）。この直後の子音は、前の子音と1つの連なり（合字）になる */
const VIRAMAS: ReadonlySet<number> = new Set([0x094d, 0x09cd, 0x0a4d, 0x0acd, 0x0b4d, 0x0c4d, 0x0ccd, 0x0d4d]);

/** ヴィラーマの直後に来る、インド系の文字（子音）か */
function isViramaJoin(prev: number, next: number): boolean {
  return VIRAMAS.has(prev) && next >= 0x0900 && next <= 0x0dff;
}

function isRegionalIndicator(cp: number): boolean {
  return cp >= 0x1f1e6 && cp <= 0x1f1ff;
}

/** 半端なサロゲート（対にならない片方）を U+FFFD にする。残すと受け手の JSON の読み取りが射影の全体を失敗にする（`u` 付きの範囲は対を1文字と読むので、当たるのは片方だけ） */
function wellFormed(s: string): string {
  return s.replace(/[\ud800-\udfff]/gu, '\ufffd');
}

/**
 * 先頭から `max` コードポイントまで。絵文字・サロゲート対を途中で切らず、切った境目が連なり（ZWJ の絵文字・国旗・keycap・肌色・結合記号）の途中なら、
 * その連なりごと手前へ戻す（短くなる）。全体が `max` 以内なら切らない。半端なサロゲートは、切る・切らないに依らず U+FFFD にする。
 */
export function clipChars(s: unknown, max: number): string {
  return typeof s === 'string' ? wellFormed(clipRaw(s, max)) : '';
}

function clipRaw(s: string, max: number): string {
  const limit = max === Infinity ? Infinity : Math.max(0, Math.floor(Number.isFinite(max) ? max : 0));
  if (s.length <= limit) return s;
  const cps: string[] = [];
  for (const ch of s) {
    cps.push(ch);
    if (cps.length > limit) break; // 先頭の limit + 1 個だけ集める（巨大な文字列を全部は数えない）
  }
  if (cps.length <= limit) return cps.join('');
  let cut = limit;
  while (cut > 0) {
    const prev = cps[cut - 1].codePointAt(0) as number;
    const next = cps[cut].codePointAt(0) as number;
    if (isClusterExtender(next) || prev === 0x200d || isViramaJoin(prev, next)) { cut--; continue; }
    if (isRegionalIndicator(prev) && isRegionalIndicator(next)) {
      let run = 0; // 境目の手前に並ぶ国旗の文字の数（奇数なら、対の片方で切れている）
      for (let i = cut - 1; i >= 0 && isRegionalIndicator(cps[i].codePointAt(0) as number); i--) run++;
      if (run % 2 === 1) { cut--; continue; }
    }
    break;
  }
  if (cut > 0) return cps.slice(0, cut).join('');
  // 最初の連なりが上限より長く、戻り切って空になる時は、連なりを割ってでも上限までのコードポイントで切る（空にしない）。
  // ただし**壊れた形は返さない**：末尾の ZWJ（続きの絵文字が無い）と、対の片方だけの国旗の文字は落とす。
  // 国旗の片方を落とすと手前の ZWJ が末尾に出る事があるので、落とせる物が無くなるまで繰り返す（AW-01e 新-4）。
  // その結果が空になる時（先頭から続く ZWJ・国旗の字が上限を覆い、収まる形が無い。例：上限が1で最初が国旗の字・ZWJ）は、空を返す
  // （「上限 1 以上なら空にならない」は、収まる形がある時に限る。普通の字で始まる入力は空にならない）
  const head = cps.slice(0, limit);
  for (let again = true; again; ) {
    while (head.length > 0 && head[head.length - 1].codePointAt(0) === 0x200d) head.pop();
    let run = 0; // 末尾に並ぶ国旗の文字の数（奇数なら、対の片方で切れている）
    for (let i = head.length - 1; i >= 0 && isRegionalIndicator(head[i].codePointAt(0) as number); i--) run++;
    again = run % 2 === 1;
    if (again) head.pop();
  }
  return head.join('');
}

/** 例外を握りつぶして値を取る（投げる getter・Proxy・不正な入力から読む時の入口） */
function read<T>(f: () => T): T | undefined {
  try {
    return f();
  } catch {
    return undefined;
  }
}

/** 文字を作る関数・表の呼び出し。投げる・文字でない時は代わりの文字 */
function textOr(f: () => unknown, fallback: string, max: number): string {
  const v = read(f);
  return clipChars(typeof v === 'string' ? v : fallback, max);
}

function validId(id: unknown): id is string {
  return typeof id === 'string' && id.length > 0 && id.length <= APPLE_COMPANION.projIdMaxChars;
}

const ACK_OP_ID_RE = new RegExp(APPLE_COMPANION.ackOpIdPattern);

/** 時刻の入力（`Date`）の中身（ミリ秒）。`Date` でない・不正（Invalid Date）・投げる物は null。`getTime` の上書きは見ない（`Date.prototype` の物を直接使う） */
function msOf(d: unknown): number | null {
  const ms = read(() => Date.prototype.getTime.call(d));
  return typeof ms === 'number' && Number.isFinite(ms) ? ms : null;
}

/** 一覧に無い言語は既定（`en`）へ倒す */
function safeLang(lang: unknown): AppLanguage {
  return isAppLanguage(lang) ? lang : DEFAULT_LANGUAGE;
}

/** 一覧に無い variant は `prod` へ倒す */
function safeVariant(variant: unknown): ProjectionVariant {
  return variant === 'dev-isolated' ? 'dev-isolated' : 'prod';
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

function shiftDate(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

function nextDate(date: string): string {
  return shiftDate(date, 1);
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

/**
 * 1つの文。投げる・文字でない・空・表に無い時は**キーの名前**へ倒す（例外にしない）。
 * full の射影で `labels` が投げる・null の時、文の欄にキーの名前（`today.title` など）がそのまま入る。
 * **その射影を書く（前の射影を残さない）か、前の射影を残すかは Human の判断（H-X38 ⑬）**。今は書く側（locked の射影は、文が引けなくても必ず locked の形を返す事を優先）。
 * 呼び手（AW-04）は、辞書を引く関数が投げない事（`buildAppleLabels`）を前提にしてよい
 */
function resolveLabel(source: unknown, key: LabelKey, params?: LabelParams): string {
  const text = read<unknown>(() => {
    if (typeof source === 'function') return (source as (k: LabelKey, p?: LabelParams) => unknown)(key, params);
    if (typeof source !== 'object' || source === null) return undefined;
    const own = Object.prototype.hasOwnProperty.call(source, key) ? (source as Record<string, unknown>)[key] : undefined;
    return typeof own === 'string' && params
      ? own.replace(/\{(\w+)\}/g, (m, name: string) => (Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : m))
      : own;
  });
  return clipChars(typeof text === 'string' && text.length > 0 ? text : key, APPLE_COMPANION.labelMaxChars);
}

function pickLabels(source: unknown, keys: readonly LabelKey[], params: Partial<Record<LabelKey, LabelParams>> = {}): ProjectionLabels {
  const out: ProjectionLabels = {};
  for (const key of keys) out[key] = resolveLabel(source, key, params[key]);
  return out;
}

// ─── locked の外枠 ────────────────────────────────────────────────────────────────────

type Mode = 'locked' | 'content' | 'empty';

/**
 * 書く種類を決める。`full` でなければ読み込みの状態を見ずに locked（`loadStatus` が壊れていても投げない）。
 * `full` で `loadStatus` が読めない時は書かない（前の射影を残す）
 */
function modeOf(access: ProPlusAccess, loadStatus: unknown, kind: 'widget' | 'watch'): Mode | 'skip' {
  if (access !== 'full') return 'locked';
  let mode: ReturnType<typeof projectionWriteMode>;
  try {
    mode = projectionWriteMode(access, loadStatus as ProPlusLoadStatus);
  } catch {
    return 'skip';
  }
  if (mode === 'skip') return 'skip';
  // 表の側の二重の確認：中身を出してよい（`deliver`）のは `full` だけ。そうでなければ読み込みの状態に依らず locked
  if (mode === 'locked' || !proPlusCapability(access, kind).deliver) return 'locked';
  return mode;
}

/** locked の外枠。入力が壊れていても（null・投げる getter・Proxy・不正な `now`・`labels`）投げず、必ず locked の形を返す */
function lockedEnvelope(input: unknown, access: ProPlusAccess, kind: 'widget' | 'watch'): ProjectionEnvelope {
  const reason = lockedReasonOf(access) ?? 'hidden';
  const key = LOCKED_KEY[reason === 'none' ? 'hidden' : reason];
  const keys = kind === 'widget' ? [...QUICK_KEYS, key] : [key];
  const rec = (typeof input === 'object' && input !== null ? input : {}) as Partial<AppleProjectionInput>;
  const variant = safeVariant(read(() => rec.variant));
  return {
    version: PROJECTION_VERSION, generatedAt: new Date(msOf(read(() => rec.now)) ?? 0).toISOString(), validUntil: null, access,
    locked: true, lockedReason: reason === 'none' ? 'hidden' : reason, lang: safeLang(read(() => rec.lang)), variant,
    links: buildDeepLinks(variant), labels: pickLabels(read(() => rec.labels), keys),
  };
}

// ─── timelineHints ───────────────────────────────────────────────────────────────────

/**
 * ウィジェットが entry を置く時刻（UTC ISO・昇順・重複なし・最大 `timelineHintsMax`）。
 * 入れるもの：これから（`now` より後・`validUntil` より前）の予定の開始・次の日付の変わり目（旅行先の時刻帯の次の 0:00）・`validUntil`。
 * 数が多い時は予定を早い方から残し、**次の日付の変わり目と `validUntil` は必ず残す**（受け手が日付を替える・locked の表示へ切り替える時刻）。
 * `now`・`validUntil` が読めない時は空（投げない）。
 */
export function buildTimelineHints(now: Date, validUntilIso: string, eventStartsAt: readonly string[], tz: string): string[] {
  try {
    const nowMs = msOf(now);
    const untilMs = typeof validUntilIso === 'string' ? Date.parse(validUntilIso) : Number.NaN;
    if (nowMs === null || !Number.isFinite(untilMs)) return [];
    const inRange = (ms: unknown): ms is number => typeof ms === 'number' && Number.isFinite(ms) && ms > nowMs && ms < untilMs;
    const starts = new Set<number>();
    for (const s of Array.isArray(eventStartsAt) ? eventStartsAt : []) {
      const ms = Date.parse(s);
      if (inRange(ms)) starts.add(ms);
    }
    const zone = typeof tz === 'string' && isValidTimeZone(tz) ? tz : 'UTC';
    const rollover = localToDate(`${nextDate(localDateIn(nowMs, zone))}T00:00`, zone)?.getTime();
    const required = inRange(rollover) ? [rollover] : [];
    starts.delete(required[0] as number);
    const slots = Math.max(0, APPLE_COMPANION.timelineHintsMax - 1 - required.length); // validUntil の分と、変わり目の分を先に取っておく
    const picked = [...starts].sort((a, b) => a - b).slice(0, slots);
    const all = [...required, ...picked].sort((a, b) => a - b);
    return [...all, untilMs].map((ms) => new Date(ms).toISOString());
  } catch {
    return [];
  }
}

// ─── 中身の部品 ───────────────────────────────────────────────────────────────────────

function categoryOf(item: { listKind: 'packing' | 'shopping'; category: string | null }, categoryLabel?: (key: string) => string): string | null {
  if (item.category === null || item.category === undefined) return null;
  if (item.listKind === 'packing') {
    const key = item.category;
    // 訳す関数が投げる・文字でない・空の文字を返す時は、分類の鍵のまま（空の分類を出さない）
    return textOr(() => {
      const text = categoryLabel ? categoryLabel(key) : key;
      return typeof text === 'string' && text.length > 0 ? text : key;
    }, key, APPLE_COMPANION.projCategoryMaxChars);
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

/**
 * 後ろから削る1段。`cuts` が1つなら、その種類だけを後ろから削る。**2つ以上なら同じ割合で削る**（長い方を `P` として、各リストの残す数を
 * `ceil(長さ × p / P)` にそろえ、収まる最大の `p` を二分探索で探し、最後に余りを1件ずつ足す）。1つが先に 0 になるのは `p = 0`（全部空）の時だけ
 */
type TailCut = { get: () => readonly unknown[]; set: (rows: never[]) => void };
type Tail = readonly TailCut[];

function fitToLimit(render: (trimmed: boolean) => unknown, max: number, steps: readonly (() => void)[], tails: readonly Tail[]): 'fits' | 'trimmed' | 'too_large' {
  const fits = () => projectionBytes(render(true)) <= max;
  if (projectionBytes(render(false)) <= max) return 'fits';
  for (const step of steps) {
    step();
    if (fits()) return 'trimmed';
  }
  for (const tail of tails) {
    const all = tail.map((c) => c.get());
    const apply = (keeps: readonly number[]) => tail.forEach((c, i) => c.set(all[i].slice(0, keeps[i]) as never[]));
    apply(all.map(() => 0));
    if (!fits()) continue; // 空にしても収まらない：次の段へ
    const peak = Math.max(...all.map((a) => a.length));
    const keepsAt = (p: number) => all.map((a) => (peak === 0 ? 0 : Math.floor((a.length * p + peak - 1) / peak)));
    let lo = 0;
    let hi = peak;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      apply(keepsAt(mid));
      if (fits()) lo = mid;
      else hi = mid - 1;
    }
    const keeps = keepsAt(lo);
    if (tail.length > 1 && lo > 0) {
      // 割合でそろえた後の余り：各リストに1件ずつ足せるだけ足す（`ceil` の刻みで、各リスト高々1件）。全部空（lo = 0）の時は足さない（片方だけが残る形を作らない）
      for (let i = 0; i < keeps.length; i++) {
        if (keeps[i] >= all[i].length) continue;
        keeps[i]++;
        apply(keeps);
        if (!fits()) keeps[i]--;
      }
    }
    apply(keeps);
    return 'trimmed';
  }
  return 'too_large';
}

/** `eventId` が、この射影に載っている予定を指す時だけ残す（削った・載せなかった予定を指す `eventId` は null） */
function linkReminders(reminders: readonly ProjReminder[], events: readonly { id: string }[]): ProjReminder[] {
  const ids = new Set(events.map((e) => e.id));
  return reminders.map((r) => (r.eventId !== null && !ids.has(r.eventId) ? { ...r, eventId: null } : r));
}

const NONE_TRIMMED: TrimmedKinds = { events: false, reminders: false, packing: false, shopping: false, upcoming: false };

/** 入力の欄を読む（入力が null・オブジェクトでない時は空の入れ物。投げる getter は undefined） */
function recordOf(input: unknown): Partial<AppleProjectionInput> & { ack?: unknown } {
  return (typeof input === 'object' && input !== null ? input : {}) as Partial<AppleProjectionInput> & { ack?: unknown };
}

/** 入口の確認：`full` でない・読み込みが落ちる時は、この先（中身を読む道）に進まない。`access` は知らない値なら `hidden`（locked） */
function entry(input: unknown, kind: 'widget' | 'watch'): { rec: Partial<AppleProjectionInput> & { ack?: unknown }; access: ProPlusAccess; mode: Mode | 'skip' } {
  const rec = recordOf(input);
  const access = safeAccess(read(() => rec.access));
  return { rec, access, mode: modeOf(access, read(() => rec.loadStatus), kind) };
}

// ─── ウィジェット ─────────────────────────────────────────────────────────────────────

/**
 * ウィジェットの射影（`widget-snapshot-v1.json` の中身。pp12-16 §3-2）。W-12 の `buildWidgetSnapshot` の結果に、広げた欄を足す。
 * `access !== 'full'` は読み込みの状態に依らず locked（`state`・`trip` を読まない。どんな入力でも投げない）。`full` で `blocked`・読み込み中は書かない。
 * `full` で入力の形が不正（`now` が不正・`state` が壊れている・コールバックが投げる）なら、投げずに `write: false`（前の射影を残す）
 */
export function buildAppleWidgetSnapshot(input: AppleProjectionInput): AppleProjectionResult<WidgetSnapshotV1> {
  const { rec, access, mode } = entry(input, 'widget');
  if (mode === 'skip') return { write: false, reason: 'load_not_ok' };

  if (mode === 'locked') {
    const snapshot: WidgetSnapshotV1 = {
      ...lockedEnvelope(input, access, 'widget'), kind: 'widget', quickLaunch: true, trip: null, today: null,
      events: [], reminders: [], packing: { items: [], total: 0, unchecked: 0 }, shopping: { items: [], total: 0, unchecked: 0 }, timelineHints: [], laterReminderAt: null,
      trimmed: { ...NONE_TRIMMED },
    };
    return { write: true, snapshot, trimmed: false };
  }
  try {
    return widgetContent(rec as AppleProjectionInput, access, mode);
  } catch {
    return { write: false, reason: 'invalid_input' };
  }
}

function widgetContent(input: AppleProjectionInput, access: ProPlusAccess, mode: 'content' | 'empty'): AppleProjectionResult<WidgetSnapshotV1> {
  if (msOf(input.now) === null) return { write: false, reason: 'invalid_input' };
  const max = sizeLimit(input, 'widget');
  const lang = safeLang(input.lang);
  const variant = safeVariant(input.variant);

  const baseResult = buildWidgetSnapshot({
    state: input.state, access, loadStatus: input.loadStatus, now: input.now, tz: input.tz,
    trip: input.trip ? { id: input.trip.id, name: input.trip.name } : null, entitlementExpiresAt: input.entitlementExpiresAt, endedTripIds: input.endedTripIds,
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
      // 今日（旅行先の時刻帯）でない予定は日付だけ＝時刻の文は空（質問票 73-8 A）。当日は Swift が開始の時刻から作る。欄は必ず文字で渡す。終日の文は残す
      timeText: !pe.allDay && localDateIn(Date.parse(pe.startsAt), tz) !== base.today?.dateLocal ? ''
        : textOr(() => input.formatEventTime({ startsLocal: src.startsLocal, endsLocal: src.endsLocal, allDay: src.allDay, tz: src.tz, endsTz: src.endsTz }), '', APPLE_COMPANION.labelMaxChars),
      dateLocal: pe.dateLocal, tz: pe.tz, link: buildEventLink(variant, pe.dateLocal, pe.id),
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
  const before = { events: work.events.length, reminders: work.reminders.length, packing: work.packing.items.length, shopping: work.shopping.items.length };
  const validUntil = base.validUntil ?? projectionValidUntil(input.now, input.entitlementExpiresAt);
  const todayDate = base.today?.dateLocal ?? '';
  const dayStart = localToDate(`${todayDate}T00:00`, tz)?.getTime() ?? input.now.getTime();
  // 件数の上限などで載らなかった予定。比べる境目は `validUntil` を含む日の終わり（期限の日の一覧も「全部そろっている」と言えるようにするため）
  const shownIds = new Set(work.events.map((e) => e.id));
  const lastDayEnd = localToDate(`${nextDate(localDateIn(Date.parse(validUntil), tz))}T00:00`, tz)?.getTime() ?? Date.parse(validUntil);
  const tripStarts = base.trip === null ? [] : state.events
    .filter((e: TripEvent) => isLive(e) && e.tripId === base.trip!.id)
    .map((e: TripEvent) => ({ id: e.id, start: eventRange(e)?.start.getTime() ?? Number.NaN }));
  const eventsCut = tripStarts.some((e) => !shownIds.has(e.id) && e.start >= dayStart && e.start < lastDayEnd);
  const nowMs = input.now.getTime();
  const upcomingTotal = tripStarts.filter((e) => e.start > nowMs).length;
  // 後の日に鳴る最初のリマインダー（鳴るかの判定は W-12 の「今日の分」と同じ）
  const dayEnd = localToDate(`${nextDate(todayDate)}T00:00`, tz)?.getTime() ?? dayStart + 86_400_000;
  const later = base.trip === null || input.endedTripIds.has(base.trip.id) ? [] : state.reminders
    .filter((r) => r.tripId === base.trip!.id && isReminderActive(state, r))
    .map((r) => reminderFireAt(state, r)?.getTime() ?? Number.NaN)
    .filter((ms) => ms >= dayEnd && ms < lastDayEnd);
  const laterReminderAt = later.length > 0 ? new Date(Math.min(...later)).toISOString() : null;
  const labelParams = (): Partial<Record<LabelKey, LabelParams>> => ({
    'list.packing.unchecked': { count: base.packing.unchecked }, 'list.shopping.unchecked': { count: base.shopping.unchecked },
  });
  const contentKeys: LabelKey[] = [...QUICK_KEYS, ...WIDGET_CONTENT_KEYS, ...UNCHECKED_KEYS, ...EMPTY_KEYS];
  const baseLabels = pickLabels(input.labels, contentKeys, labelParams());
  const partial = pickLabels(input.labels, ['trimmed.partial']);

  const render = (trimmed: boolean): WidgetSnapshotV1 => ({
    version: PROJECTION_VERSION, generatedAt: base.generatedAt, validUntil, access, locked: false, lockedReason: 'none',
    lang, variant, links: buildDeepLinks(variant),
    labels: trimmed || eventsCut ? { ...baseLabels, ...partial } : baseLabels,
    kind: 'widget', quickLaunch: true,
    trip: base.trip ? { id: base.trip.id, name: clipChars(base.trip.name, APPLE_COMPANION.projTitleMaxChars) } : null,
    today: base.today,
    events: work.events, reminders: linkReminders(work.reminders, work.events), packing: work.packing, shopping: work.shopping,
    timelineHints: buildTimelineHints(input.now, validUntil, work.events.map((e) => e.startsAt), tz),
    laterReminderAt,
    trimmed: {
      upcoming: work.events.filter((e) => Date.parse(e.startsAt) > nowMs).length < upcomingTotal,
      events: eventsCut || work.events.length < before.events, reminders: work.reminders.length < before.reminders,
      packing: work.packing.items.length < before.packing, shopping: work.shopping.items.length < before.shopping,
    },
  });

  const outcome = fitToLimit(render, max, [
    () => { work.events = work.events.filter((e) => Date.parse(e.startsAt) >= dayStart); },
    () => { work.reminders = work.reminders.filter((r) => !r.done); },
    () => {
      work.packing = { ...work.packing, items: work.packing.items.filter((i) => !i.checked) };
      work.shopping = { ...work.shopping, items: work.shopping.items.filter((i) => !i.checked) };
    },
  ], [
    // 持ち物と買い物は同じ割合で削る（片方だけが先に空になる事を避ける）。その後、リマインダー・予定の順
    [
      { get: () => work.packing.items, set: (rows) => { work.packing = { ...work.packing, items: rows }; } },
      { get: () => work.shopping.items, set: (rows) => { work.shopping = { ...work.shopping, items: rows }; } },
    ],
    [{ get: () => work.reminders, set: (rows) => { work.reminders = rows; } }],
    [{ get: () => work.events, set: (rows) => { work.events = rows; } }],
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

/**
 * Watch の日付の窓：最大 `max` 日。**日の候補は連続した範囲ではなく集合**：「旅行の期間の日 ∪ 期間の外で予定のある日」
 * （期間が無い旅行は「予定のある日」だけ）。その集合から、**今日以降を先に最大 `max` 日**、足りない分を**今日より前の新しい方から**足す。
 * - 期間の外の予定（出発の前日・帰国の翌日・年を間違えた予定）が1件あっても、その日と期間の日だけが候補になり、間の空の日は入らない
 *   （窓が1件の予定に引っ張られて期間の日が押し出されない）。期間が `max` 日より長く今日が途中なら「今日から `max` 日」
 * - 戻りは昇順・重複なし・**連続とは限らない**（受け手は連続を仮定しない）。今日が期間の中か予定のある日なら、今日は含まれる
 * - `eventDates` は呼び手が決める：予定の日付（`dateLocal`）と、足す日。足す日は「予定の日付が（その時点の）窓に無く、予定の日付が今日より前で開始が今日の始まり以降」の予定の**端末の日付**
 *   （ウィジェットが今日の予定として出す物を窓に残すため。足す日は今日か明日だけ・最大2日で、その日にはその予定が並ぶ。足したら窓が変わるので、呼び手は新しい窓でもう一度確かめる。AW-01e 新-2・AW-01f 小〜中-1・AW-01g A）
 * - 期間の日は `max` 日分までしか数えない（期間が何年あっても重くならない）。入力の日付は `YYYY-MM-DD` の形（呼び手が検査する）
 */
export function watchWindowDays(todayDate: string, startDate: string | null, endDate: string | null, eventDates: readonly string[], max: number): string[] {
  if (max <= 0) return [];
  const period = startDate !== null && endDate !== null && startDate <= endDate ? { start: startDate, end: endDate } : null;
  const extras = [...new Set(eventDates)].filter((d) => period === null || d < period.start || d > period.end).sort();
  // 今日以降：期間の今日以降の日（最大 max 日）と期間の外の予定の日を合わせて、先頭の max 日
  const upPeriod = period && period.end >= todayDate ? enumerateDays(todayDate > period.start ? todayDate : period.start, period.end, max) : [];
  const upcoming = [...new Set([...upPeriod, ...extras.filter((d) => d >= todayDate)])].sort().slice(0, max);
  // 今日より前：足りない分だけ、新しい方から
  const room = max - upcoming.length;
  if (room <= 0) return upcoming;
  const backPeriod: string[] = [];
  if (period && period.start < todayDate) {
    const last = period.end < todayDate ? period.end : shiftDate(todayDate, -1);
    for (let d = last; d >= period.start && backPeriod.length < room; d = shiftDate(d, -1)) backPeriod.unshift(d);
  }
  const back = [...new Set([...backPeriod, ...extras.filter((d) => d < todayDate)])].sort().slice(-room);
  return [...back, ...upcoming];
}

function sanitizeAck(ack: unknown): WatchAck[] {
  const results: readonly string[] = ['applied', 'stale', 'rejected_locked', 'missing'];
  const out: WatchAck[] = [];
  try {
    if (!Array.isArray(ack)) return [];
    // 後ろから見て、形の合う物を `watchMaxAck` 件まで。見る行数にも上限がある（巨大な配列・形の合わない行が続く配列を最後まで見ない）
    const lowest = Math.max(0, ack.length - APPLE_COMPANION.watchAckScanMax);
    for (let i = ack.length - 1; i >= lowest && out.length < APPLE_COMPANION.watchMaxAck; i--) {
      const a = read(() => {
        const row = ack[i] as { opId?: unknown; result?: unknown } | null;
        const opId = row?.opId;
        const result = row?.result;
        return typeof opId === 'string' && ACK_OP_ID_RE.test(opId) && typeof result === 'string' && results.includes(result) ? { opId, result: result as WatchOpResult } : null;
      });
      if (a) out.unshift(a);
    }
  } catch {
    return out;
  }
  return out;
}

/**
 * Watch の context（`updateApplicationContext` に JSON の文字列1つで入れる形。pp12-16 §3-2）。
 * locked の時も `ack` は残す（操作の結果 `rejected_locked` を返すため。操作の id と結果の語だけで、Pro+ の中身を含まない）。
 * locked は、どんな入力でも投げない（件数 `totals` も入れない）。`full` で入力の形が不正なら、投げずに `write: false`
 */
export function buildWatchContext(input: AppleWatchInput): AppleProjectionResult<WatchContextV1> {
  const { rec, access, mode } = entry(input, 'watch');
  if (mode === 'skip') return { write: false, reason: 'load_not_ok' };

  if (mode === 'locked') {
    const snapshot: WatchContextV1 = {
      ...lockedEnvelope(input, access, 'watch'), kind: 'watch', trip: null, days: [], events: [], reminders: [], packing: [], shopping: [],
      ack: sanitizeAck(read(() => rec.ack)), totals: null, trimmed: { ...NONE_TRIMMED, memo: false },
    };
    return { write: true, snapshot, trimmed: false };
  }
  try {
    return watchContent(rec as AppleWatchInput, access, mode);
  } catch {
    return { write: false, reason: 'invalid_input' };
  }
}

function watchContent(input: AppleWatchInput, access: ProPlusAccess, mode: 'content' | 'empty'): AppleProjectionResult<WatchContextV1> {
  if (msOf(input.now) === null) return { write: false, reason: 'invalid_input' };
  const max = sizeLimit(input, 'watch');
  const ack = sanitizeAck(input.ack);
  const lang = safeLang(input.lang);
  const variant = safeVariant(input.variant);

  const state = mode === 'empty' ? EMPTY_PROPLUS_STATE_V2 : input.state;
  const trip = mode === 'empty' ? null : input.trip;
  const tz = input.tz && isValidTimeZone(input.tz) ? input.tz : 'UTC';
  const nowMs = input.now.getTime();
  const todayDate = localDateIn(nowMs, tz);
  const dayStart = localToDate(`${todayDate}T00:00`, tz)?.getTime() ?? nowMs;
  const dayEnd = localToDate(`${nextDate(todayDate)}T00:00`, tz)?.getTime() ?? dayStart + 86_400_000;
  const validUntil = projectionValidUntil(input.now, input.entitlementExpiresAt);
  const dayLabel = (d: string) => textOr(() => (input.formatDayLabel ? input.formatDayLabel(d) : d), d, APPLE_COMPANION.labelMaxChars);

  // 旅行の期間の予定と日付の一覧
  type EventRow = { e: TripEvent; startMs: number; endIso: string | null; dev?: string };
  let days: { dateLocal: string; label: string }[] = [];
  let eventRows: EventRow[] = [];
  let eventsTotal = 0;
  let upcomingTotal = 0; // 作った時刻より後に始まる予定（日付の窓の外も数える）
  let startDate: string | null = null;
  let endDate: string | null = null;
  const dateOnlyIds = new Set<string>(); // 窓の外から足した日の予定
  if (trip) {
    let farDay: string | null = null; // 窓の外から足した日
    startDate = validDate(trip.startDate) ? trip.startDate : null;
    endDate = validDate(trip.endDate) ? trip.endDate : null;
    if (startDate && endDate && startDate > endDate) { startDate = null; endDate = null; }
    const rows: EventRow[] = [];
    for (const e of state.events) {
      if (!isLive(e) || e.tripId !== trip.id || !validId(e.id)) continue;
      const r = eventRange(e);
      if (!r) continue;
      const endIso = e.endsLocal && hasUsableEnd(e) ? (localToDate(e.endsLocal, endZone(e), e.allDay)?.toISOString() ?? null) : null;
      // 夏時間で無い時刻の始まりは先の時刻へ進むので、終わりを始まりより前にしない（`eventRange` と同じ）
      rows.push({ e, startMs: r.start.getTime(), endIso: endIso !== null && Date.parse(endIso) < r.start.getTime() ? r.start.toISOString() : endIso });
    }
    upcomingTotal = rows.filter((x) => x.startMs > nowMs).length;
    const dateOf = (x: EventRow) => x.e.startsLocal.slice(0, 10);
    // この端末の時刻帯での開始の日付。行ごとに1回だけ求める（呼ぶたびに `Intl.DateTimeFormat` を作るので、呼ぶ数を増やさない）
    const deviceDateOf = (x: EventRow): string => {
      if (x.dev === undefined) x.dev = localDateIn(x.startMs, tz);
      return x.dev;
    };
    // 窓の候補は、まず予定の日付だけで一度求める。ウィジェットが「今日・次の予定」に出す予定（開始が今日の始まり以降）のうち、
    // 予定の日付が今日より前で、その日が窓に残らなかった予定だけ、予定の端末の日付（今日か明日）を足して窓を求め直す（AW-01e 新-2）。
    // 予定の日付が窓に残る予定には足さない：足しても予定は予定の日付の日に並ぶので、足した日が空の日になり、古い日を押し出す（AW-01f 小〜中-1）。
    // 足すと窓が変わり、別の予定の予定の日付の日が押し出される事がある（過去の日が窓の端の時）ので、求め直した窓で同じ確かめを繰り返す（AW-01g A）。
    // 足す日は今日と明日の2つだけ（予定の日付が今日より前で開始が今日の始まり以降の予定の端末の日付。時刻帯の差は最大26時間）なので、新しく足す日が出るのは最大2回。
    // 2回で止める：2日とも足した後は、その条件の予定の端末の日付は必ず足した日のどれかで、足した日は窓の先頭に入る（今日以降の先頭の2日）
    const dateLocals = rows.map(dateOf);
    let dayList = watchWindowDays(todayDate, startDate, endDate, dateLocals, APPLE_COMPANION.watchMaxDays);
    let daySet = new Set(dayList);
    const addedDates = new Set<string>();
    for (let round = 0; round < 2; round++) {
      const before = addedDates.size;
      for (const x of rows) if (dateOf(x) < todayDate && x.startMs >= dayStart && !daySet.has(dateOf(x))) addedDates.add(deviceDateOf(x));
      if (addedDates.size === before) break;
      dayList = watchWindowDays(todayDate, startDate, endDate, [...dateLocals, ...addedDates], APPLE_COMPANION.watchMaxDays);
      daySet = new Set(dayList);
    }
    // 窓の中にこれから始まる予定が 1 件も無い時（旅行の期間が窓より長い時）は、窓の最後の日を、いちばん近い先の予定の日へ替える（H-X82 ⑧）。
    // その日の予定は日付と題だけを渡す（時刻の文・終わり・場所・メモは渡さない。`startsAt` は「次」を選ぶのに要る）
    // 窓に入れるか：予定の日付が窓の中、または**この端末の時刻帯での日付**（ウィジェットの「今日」の決め方）が窓の中
    const inWindow = (x: EventRow) => daySet.has(dateOf(x)) || daySet.has(deviceDateOf(x));
    if (!rows.some((x) => x.startMs > nowMs && inWindow(x))) {
      const far = rows.filter((x) => x.startMs > nowMs).sort((a, b) => a.startMs - b.startMs || a.e.id.localeCompare(b.e.id))[0];
      if (far) {
        dayList = [...dayList.slice(0, APPLE_COMPANION.watchMaxDays - 1), dateOf(far)].sort();
        daySet = new Set(dayList);
        farDay = dateOf(far);
      }
    }
    days = dayList.map((d) => ({ dateLocal: d, label: dayLabel(d) }));
    const inPeriod = rows.filter(inWindow).sort((a, b) => a.startMs - b.startMs || a.e.id.localeCompare(b.e.id));
    eventsTotal = inPeriod.length;
    if (farDay !== null) for (const x of inPeriod) if (dateOf(x) === farDay || deviceDateOf(x) === farDay) dateOnlyIds.add(x.e.id);
    if (inPeriod.length <= APPLE_COMPANION.watchMaxEvents) eventRows = inPeriod;
    else {
      // 多い時は今日以降（ウィジェットと同じ：開始の時刻が今日の始まり以降）を先に残し、足りない分を今日より前の新しい方から足す
      const upcoming = inPeriod.filter((x) => x.startMs >= dayStart).slice(0, APPLE_COMPANION.watchMaxEvents);
      const past = inPeriod.filter((x) => x.startMs < dayStart).slice(-(APPLE_COMPANION.watchMaxEvents - upcoming.length));
      eventRows = [...(APPLE_COMPANION.watchMaxEvents - upcoming.length > 0 ? past : []), ...upcoming];
    }
  }
  const placeNames = new Map<string, string>();
  for (const p of state.places) if (isLive(p) && typeof p.name === 'string') placeNames.set(p.id, clipChars(p.name, APPLE_COMPANION.projTitleMaxChars));
  const baseEvents = eventRows.map(({ e, endIso }) => ({
    id: e.id, title: clipChars(e.title, APPLE_COMPANION.projTitleMaxChars), startsAt: localToDate(e.startsLocal, e.tz, e.allDay)!.toISOString(), endsAt: endIso, allDay: e.allDay,
    timeText: textOr(() => input.formatEventTime({ startsLocal: e.startsLocal, endsLocal: e.endsLocal, allDay: e.allDay, tz: e.tz, endsTz: e.endsTz }), '', APPLE_COMPANION.labelMaxChars),
    dateLocal: e.startsLocal.slice(0, 10), tz: e.tz, link: buildEventLink(variant, e.startsLocal.slice(0, 10), e.id),
    placeName: e.placeId !== null ? (placeNames.get(e.placeId) ?? null) : null,
    memo: clipChars(e.memo, APPLE_COMPANION.watchMemoMaxChars),
  }));
  // 窓の外から足した日の予定は、日付と題だけ（H-X82 ⑧）
  for (const b of baseEvents) if (dateOnlyIds.has(b.id)) Object.assign(b, { timeText: '', endsAt: null, placeName: null, memo: '' });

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
        if (input.endedTripIds.has(r.tripId)) continue; // 終了した旅行の「鳴る物」は出さない（H-X25。今日完了した物は上の枝で、鳴る物ではないので残す）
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
  const before = { events: work.events.length, reminders: work.reminders.length, packing: work.packing.length, shopping: work.shopping.length };
  const eventsCut = eventsTotal > before.events; // 件数の上限で落ちた予定
  const uncheckedOf = (rows: readonly ListItem[]) => rows.filter((i) => !i.checked).length;
  // 削っても残る全件数（件数の上限・大きさの削りの前の数）
  const totals: WatchTotals = {
    events: eventsTotal,
    reminders: remRows.length,
    packing: { total: packingRows.length, unchecked: uncheckedOf(packingRows) },
    shopping: { total: shoppingRows.length, unchecked: uncheckedOf(shoppingRows) },
  };
  const baseLabels = pickLabels(input.labels, [...WATCH_CONTENT_KEYS, ...UNCHECKED_KEYS, ...EMPTY_KEYS], {
    'list.packing.unchecked': { count: totals.packing.unchecked }, 'list.shopping.unchecked': { count: totals.shopping.unchecked },
  });
  const partial = pickLabels(input.labels, ['trimmed.partial']);

  const render = (trimmed: boolean): WatchContextV1 => {
    const remIds = new Map<string, string[]>();
    for (const r of work.reminders) if (r.eventId !== null) remIds.set(r.eventId, [...(remIds.get(r.eventId) ?? []), r.id]);
    const events = work.events.map((e) => ({ ...e, memo: clipChars(e.memo, work.memoChars), reminderIds: remIds.get(e.id) ?? [] }));
    return {
      version: PROJECTION_VERSION, generatedAt: input.now.toISOString(), validUntil, access, locked: false, lockedReason: 'none',
      lang, variant, links: buildDeepLinks(variant),
      labels: trimmed || eventsCut ? { ...baseLabels, ...partial } : baseLabels,
      kind: 'watch',
      trip: trip ? { id: trip.id, name: clipChars(trip.name, APPLE_COMPANION.projTitleMaxChars), startDate, endDate } : null,
      days,
      events,
      reminders: linkReminders(work.reminders, work.events), packing: work.packing, shopping: work.shopping, ack,
      totals,
      trimmed: {
        upcoming: work.events.filter((e) => Date.parse(e.startsAt) > nowMs).length < upcomingTotal,
        events: eventsCut || work.events.length < before.events, reminders: work.reminders.length < before.reminders,
        packing: work.packing.length < before.packing, shopping: work.shopping.length < before.shopping,
        memo: events.some((e, i) => e.memo !== work.events[i].memo),
      },
    };
  };

  const outcome = fitToLimit(render, max, [
    () => { work.memoChars = Math.min(work.memoChars, APPLE_COMPANION.watchMemoTrimmedChars); },
    () => { work.events = work.events.filter((e) => Date.parse(e.startsAt) >= dayStart); },
    () => { work.reminders = work.reminders.filter((r) => !r.done); },
    () => {
      work.packing = work.packing.filter((i) => !i.checked);
      work.shopping = work.shopping.filter((i) => !i.checked);
    },
  ], [
    // 持ち物と買い物は同じ割合で削る（買い物だけが先に空になる事を避ける）。その後、リマインダー・予定の順
    [
      { get: () => work.packing, set: (rows) => { work.packing = rows; } },
      { get: () => work.shopping, set: (rows) => { work.shopping = rows; } },
    ],
    [{ get: () => work.reminders, set: (rows) => { work.reminders = rows; } }],
    [{ get: () => work.events, set: (rows) => { work.events = rows; } }],
  ]);
  if (outcome === 'too_large') return { write: false, reason: 'too_large' };
  return { write: true, snapshot: render(outcome === 'trimmed'), trimmed: outcome === 'trimmed' };
}
