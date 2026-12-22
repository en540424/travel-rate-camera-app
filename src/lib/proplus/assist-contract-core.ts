/**
 * AI 旅行アシスタント（PP-09）の相談の約束（U0）：型・上限・用途の表・本文のバイトの数え方。
 * 設計：`design/pp01-pp09-pp10-data-and-logic-design-2026-12.md` §5-1・§5-3〜§5-5・§5-7。
 *
 * 純粋。import は型だけ（画面・store・DB・通信を読まない）。U4〜U7 はここから型を取る。
 * 中継（別の repo）は同じ値を持つ。突き合わせは `assist-contract-sample.json`（`limits`・`uses`・`categories`・`pairs`）で行う。
 * ここの値・表・数え方を変える時は、見本の JSON と中継も同じに直す。値の正は中継で、越えた要求は中継が断る。
 */
import type { CategoryId } from '@/config/categories';
import type { PACKING_CATEGORIES } from '@/config/proplus-limits';
import type { AppLanguage } from '@/i18n/i18n-core';
import type { EventKind } from './trip-events-core';

export const ASSIST_USES = [
  'packing_missing', 'packing_destination', 'schedule_improve', 'note_tidy', 'place_link', 'record_category', 'trip_question',
] as const;
export type AssistUse = (typeof ASSIST_USES)[number];

// ─── 分類の一覧（今のコードと一致する事を試験で確かめる。違えばコードが正） ───

export type AssistPackingCategory = (typeof PACKING_CATEGORIES)[number];
export const ASSIST_PACKING_CATEGORIES = [
  'clothes', 'documents', 'electronics', 'toiletries', 'medicine', 'other',
] as const satisfies readonly AssistPackingCategory[];
export const ASSIST_RECORD_CATEGORIES = [
  'food', 'souvenir', 'clothing', 'transport', 'entertainment', 'other',
] as const satisfies readonly CategoryId[];
export const ASSIST_EVENT_KINDS = [
  'sightseeing', 'shopping', 'meal', 'reservation', 'transport', 'other',
] as const satisfies readonly EventKind[];

// ─── 送る形・答えの形 ───

export type AssistListKind = 'packing' | 'shopping';

/**
 * 欄は全部必ず置く。無い文字は ''、使わない区画は []（note と trip は中の文字が空・regions は []）。
 * `n` は区画をまたいで 1 からの通し（events → items → places → records の順）。id は送らない。
 * `events[].start`・`end` は現地の壁時計（終日は `YYYY-MM-DD`・時刻ありは `YYYY-MM-DDTHH:mm`。終わりが無ければ ''）。
 * 文字の値は、改行・制御文字・対になっていないサロゲートを含めない（`note.body` だけは改行 `\n` を許す）。送る側が直し、中継は断る。
 * `trip.today` は旅行の時刻帯の今日（`YYYY-MM-DD`。時刻帯が読めなければ UTC の日付）。`trip` を使う用途では必ず入れ、ほかの用途では ''。
 * `trip.tz`・`events[].tz` は `assistIsTz`、`trip.currency` は `assistIsCurrency` を通る値。
 * 送る側は、どの文字の値からも `assistStripInvisible` が除く文字を除き、`assistHasVisible` でない値は '' にする。
 * 中継は、除く表の文字（ゼロ幅・向きの制御・タグなど）が残る値・見える文字の無い値・URL が残る値（`assistHasUrl`）を断る。
 * **自由な文字の欄は全部**（`question`・予定の `title`・`place`・持ち物や買い物の `title`・スポットの `name`・記録の `memo`・`regions`・`note` の `title`・`body`）、
 * URL を印（下の「URL の印」）にして送る。印にした後の値は必ず `assistHasUrl` が false（`http` だけ等の残った当たりも、送る側が印にするか除く）。
 * `items[].category`：持ち物は `ASSIST_PACKING_CATEGORIES` か ''。買い物は必ず ''（分類が自由な文字なので送らない）。
 */
export type AssistRequestBody = {
  use: AssistUse;
  lang: AppLanguage;
  question: string;
  trip: { start: string; end: string; today: string; tz: string; currency: string; regions: string[] };
  events: { n: number; title: string; kind: EventKind; start: string; end: string; all_day: boolean; tz: string; place: string }[];
  items: { n: number; list: AssistListKind; title: string; category: string; checked: boolean }[];
  places: { n: number; name: string }[];
  note: { title: string; body: string };
  records: { n: number; memo: string }[];
};

export const ASSIST_PROPOSAL_KINDS = ['add_item', 'move_event', 'add_note', 'link_place', 'set_category'] as const;
export type AssistProposalKind = (typeof ASSIST_PROPOSAL_KINDS)[number];

/** 欄は全部必ず置く。使わない文字は ''、使わない番号は 0 */
export type AssistProposal = {
  kind: AssistProposalKind; ref: number; ref2: number; title: string; date: string; start: string; end: string;
  category: string; text: string; reason: string;
};

/** 200 の本文。失敗は 422 の `{ error, detail }`（`out_of_scope`・`need_more`） */
export type AssistAnswerBody = {
  answer: string; refs: number[]; proposals: AssistProposal[];
  /** 中継が捨てた提案の数（アプリは自分が捨てた数を足して見せる） */
  discarded: number;
  quota: { text_remaining: number | null };
};

/**
 * 提案の種類ごとに使う欄（`kind` のほか）。事業者にはこの欄だけを書かせ、残り（''・0）と `kind` は中継が埋める。
 */
export const ASSIST_PROPOSAL_FIELDS = {
  add_item: ['title', 'category', 'reason'],
  move_event: ['ref', 'date', 'start', 'end', 'reason'],
  add_note: ['title', 'text', 'reason'],
  link_place: ['ref', 'ref2', 'reason'],
  set_category: ['ref', 'category', 'reason'],
} as const satisfies Record<AssistProposalKind, readonly (keyof AssistProposal)[]>;

// ─── 端末の中だけの形（送らない） ───

/** 番号 → 元の項目 */
export type AssistRef =
  | { kind: 'event' | 'listItem' | 'place'; id: string; updatedAt: string }
  | { kind: 'record'; id: number; category: string | null };
export type AssistRefs = { byNumber: ReadonlyMap<number, AssistRef>; noteId: string | null; links: AssistLinks };
export type EventTimes = { startsLocal: string; endsLocal: string | null };
export type AssistSection = 'question' | 'trip' | 'events' | 'items' | 'places' | 'note' | 'records';
/** U4 が作り、U6 が使う */
export type PlaceMatch = { eventId: string; placeIds: readonly string[] };
export type AssistChange =
  | { kind: 'add_item'; title: string; category: string | null }
  | { kind: 'add_note'; fromNoteId: string; title: string; body: string }
  | { kind: 'move_event'; eventId: string; before: EventTimes; after: EventTimes; baseUpdatedAt: string }
  | { kind: 'link_place'; eventId: string; placeId: string; baseUpdatedAt: string }
  | { kind: 'set_category'; historyId: number; before: string | null; after: string };
/** `selected` の既定は false。`missingLinks` は、送る前に印にした URL のうち、この案の文に戻らなかった物（画面が知らせる） */
export type AssistDraft = { key: string; selected: boolean; reason: string; change: AssistChange; missingLinks?: readonly string[] };
/** 保存の答え＝取り消しの元 */
export type AssistApplied = {
  tripId: number;
  created: readonly { kind: 'listItem' | 'note'; id: string; updatedAt: string }[];
  changed: readonly { eventId: string; before: EventTimes & { placeId: string | null }; updatedAt: string }[];
};

// ─── 上限 ───

/**
 * 文字数（`*_chars`）は NFC にした後のコードポイントの数（`assistCharCount`）。0 はその用途で使わない（送らない・返さない）。
 * `title_max_chars`：送る値の、予定の題と場所・持ち物や買い物の題・スポットの名前・記録の 1 行目・メモの題・地域の 1 件（URL は印にした後で数える）。
 * `proposal_title_max_chars`：提案の題。`title`・`text` が長すぎる提案は捨てる（切らない）。`answer`・`reason` は切る。
 * `regions_max`：`trip.regions` の件数。越える分は送る側が落とし、落とした数を知らせる。
 * `max_bytes` は `assistBodyBytes` の値の上限。`body_max_bytes` は HTTP の本文。
 */
export type AssistLimits = {
  question_max_chars: number;
  events_max: number;
  items_max: number;
  places_max: number;
  records_max: number;
  regions_max: number;
  title_max_chars: number;
  note_max_chars: number;
  max_bytes: number;
  max_input_tokens: number;
  prompt_reserve_tokens: number;
  max_output_tokens: number;
  answer_max_chars: number;
  proposals_max: number;
  proposal_title_max_chars: number;
  text_max_chars: number;
  reason_max_chars: number;
  body_max_bytes: number;
  timeout_ms: number;
  deadline_ms: number;
  min_remaining_ms: number;
  /** 何回分として数えるか。未定（H-X09）。null の間、中継は開かない */
  units: number | null;
};

const BASE_LIMITS: AssistLimits = {
  question_max_chars: 0,
  events_max: 0,
  items_max: 0,
  places_max: 0,
  records_max: 0,
  regions_max: 0,
  title_max_chars: 80,
  note_max_chars: 0,
  max_bytes: 6000,
  max_input_tokens: 7500,
  prompt_reserve_tokens: 1500,
  max_output_tokens: 1500,
  answer_max_chars: 200,
  proposals_max: 0,
  proposal_title_max_chars: 0,
  text_max_chars: 0,
  reason_max_chars: 80,
  body_max_bytes: 16384,
  timeout_ms: 25000,
  deadline_ms: 27000,
  min_remaining_ms: 10000,
  units: null,
};

const PACKING_LIMITS = {
  events_max: 30, items_max: 40, regions_max: 20, proposals_max: 7, answer_max_chars: 60, proposal_title_max_chars: 50, reason_max_chars: 20,
} as const;

/**
 * 用途ごとの上限。**アプリで上限を変える場所はここだけ**。値は全部候補で、本物の API では未実測。
 * `place_link`・`record_category` は提案が 15 件で、1 件ずつ対になる送る行（予定・記録）も 15 件（送った物が黙って落ちない）。
 * 出力は `assistWorstOutputTokens`（見積もり）が `max_output_tokens` 以下になる組にする。件数・字数を上げる時は試験で確かめる。
 */
export const ASSIST_LIMITS: Readonly<Record<AssistUse, Readonly<AssistLimits>>> = {
  packing_missing: { ...BASE_LIMITS, ...PACKING_LIMITS },
  packing_destination: { ...BASE_LIMITS, ...PACKING_LIMITS, question_max_chars: 500 },
  schedule_improve: { ...BASE_LIMITS, events_max: 30, regions_max: 20, proposals_max: 8, reason_max_chars: 40 },
  note_tidy: {
    ...BASE_LIMITS,
    note_max_chars: 900, max_bytes: 3000, max_input_tokens: 4500, max_output_tokens: 2500, answer_max_chars: 60,
    proposals_max: 1, proposal_title_max_chars: 80, text_max_chars: 1000,
  },
  place_link: { ...BASE_LIMITS, events_max: 15, places_max: 40, proposals_max: 15, answer_max_chars: 60, reason_max_chars: 20 },
  record_category: { ...BASE_LIMITS, records_max: 15, proposals_max: 15, answer_max_chars: 60, reason_max_chars: 20 },
  trip_question: {
    ...BASE_LIMITS, question_max_chars: 500, events_max: 30, items_max: 40, regions_max: 20, answer_max_chars: 600,
  },
};

// ─── 用途の表 ───

/**
 * 「送る物がある」の条件の 1 つ。
 * `trip_dates`＝`trip.start` か `trip.end` が空でない・`regions`＝`trip.regions` が 1 件以上・`note_body`＝`note.body` が空でない・
 * ほかは同じ名前の欄・区画が空でない。`tz`・`currency` だけでは「ある」にならない。
 */
export type AssistNeed = 'question' | 'trip_dates' | 'regions' | 'events' | 'places' | 'note_body' | 'records';

export type AssistUseRule = {
  /** 中身があってよい区画。ほかは空にする（中継は中身があれば断る） */
  sections: readonly AssistSection[];
  /** `items` に入れてよいリスト */
  itemLists: readonly AssistListKind[];
  /** `events` に入れてよい行。`without_place`＝`place` が '' の予定だけ */
  eventRows: 'any' | 'without_place';
  /** 要る物。外の配列は全部（AND）・内の配列はどれか 1 つ（OR）。満たさなければ送らない（`nothing_to_send`） */
  needs: readonly (readonly AssistNeed[])[];
  /** 提案の `ref` が指す行の種類。null は 0 */
  ref: 'event' | 'record' | null;
  /** 提案の `ref2` が指す行の種類。null は 0 */
  ref2: 'place' | null;
  /** 許す提案の種類 */
  proposals: readonly AssistProposalKind[];
  /** 提案の `category` で選べる値。空の配列は '' だけ */
  proposalCategories: readonly string[];
  /** 提案の `category` が '' でもよいか */
  categoryMayBeEmpty: boolean;
};

const NO_PROPOSAL_CATEGORY = { proposalCategories: [], categoryMayBeEmpty: true } as const;
const PACKING_RULE = {
  itemLists: ['packing'],
  eventRows: 'any',
  ref: null,
  ref2: null,
  proposals: ['add_item'],
  proposalCategories: ASSIST_PACKING_CATEGORIES,
  categoryMayBeEmpty: true,
} as const;

/**
 * `add_item` は持ち物のリストに、時期（出発前・帰国前）なしで入る。
 * `record_category` の records は**未分類の記録のメモの 1 行目だけ**。分類の欄は送らないので、この条件は中継では確かめられない（送る側が守る）。
 */
export const ASSIST_USE_RULES: Readonly<Record<AssistUse, AssistUseRule>> = {
  packing_missing: { ...PACKING_RULE, sections: ['trip', 'events', 'items'], needs: [['trip_dates', 'events', 'regions']] },
  packing_destination: {
    ...PACKING_RULE, sections: ['question', 'trip', 'events', 'items'], needs: [['question', 'regions', 'events']],
  },
  schedule_improve: {
    ...NO_PROPOSAL_CATEGORY,
    sections: ['trip', 'events'], itemLists: [], eventRows: 'any', needs: [['events']], ref: 'event', ref2: null,
    proposals: ['move_event'],
  },
  note_tidy: {
    ...NO_PROPOSAL_CATEGORY,
    sections: ['note'], itemLists: [], eventRows: 'any', needs: [['note_body']], ref: null, ref2: null, proposals: ['add_note'],
  },
  place_link: {
    ...NO_PROPOSAL_CATEGORY,
    sections: ['events', 'places'], itemLists: [], eventRows: 'without_place', needs: [['events'], ['places']],
    ref: 'event', ref2: 'place', proposals: ['link_place'],
  },
  record_category: {
    sections: ['records'], itemLists: [], eventRows: 'any', needs: [['records']], ref: 'record', ref2: null,
    proposals: ['set_category'], proposalCategories: ASSIST_RECORD_CATEGORIES, categoryMayBeEmpty: false,
  },
  trip_question: {
    ...NO_PROPOSAL_CATEGORY,
    sections: ['question', 'trip', 'events', 'items'], itemLists: ['packing', 'shopping'], eventRows: 'any',
    needs: [['question']], ref: null, ref2: null, proposals: [],
  },
};

// ─── 数え方（アプリと中継で同じにする） ───

/** 行（予定・持ち物や買い物・スポット・記録）1 件につき足す数 */
export const ASSIST_ROW_BYTES = 16;

/** 上限の文字数の数え方：NFC にした後のコードポイントの数 */
export function assistCharCount(s: string): number {
  return Array.from(s.normalize('NFC')).length;
}

/** UTF-8 のバイト数。対になっていないサロゲートは U+FFFD と同じ 3（中継の `Buffer.byteLength` と同じ） */
function utf8Bytes(s: string): number {
  let n = 0;
  for (const ch of s) {
    const c = ch.codePointAt(0) as number;
    n += c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4;
  }
  return n;
}

/**
 * 本文のバイト数。決まり：
 * 1. **`use` と `lang` を除く全部の文字の値**の UTF-8 のバイト数を足す。`question`・`trip` の `start`・`end`・`today`・`tz`・`currency`・
 *    `regions` の各要素・`events` の `title`・`kind`・`start`・`end`・`tz`・`place`・`items` の `list`・`title`・`category`・
 *    `places` の `name`・`note` の `title`・`body`・`records` の `memo`。
 * 2. 行（`events`・`items`・`places`・`records`）1 件につき 16 を足す。番号 `n` と真偽（`all_day`・`checked`）はこの 16 に含み、別に足さない。
 *    `regions` の要素・`trip`・`note` は行に数えない。
 * 3. 欄の名前・引用符・区切りは数えない。
 * 4. 値は受け取ったまま数える（ここでは NFC にしない・前後の空白も削らない）。
 */
export function assistBodyBytes(body: AssistRequestBody): number {
  const { trip, note } = body;
  const values: string[] = [body.question, trip.start, trip.end, trip.today, trip.tz, trip.currency, ...trip.regions, note.title, note.body];
  for (const e of body.events) values.push(e.title, e.kind, e.start, e.end, e.tz, e.place);
  for (const i of body.items) values.push(i.list, i.title, i.category);
  for (const p of body.places) values.push(p.name);
  for (const r of body.records) values.push(r.memo);
  const rows = body.events.length + body.items.length + body.places.length + body.records.length;
  return values.reduce((sum, v) => sum + utf8Bytes(v), rows * ASSIST_ROW_BYTES);
}

// ─── 出力の見積もり（中継も同じ式） ───

/** 見積もりの仮定：文章の欄は 1 文字 2 トークン・JSON の残り（ASCII）は 2 文字で 1 トークン。本物の API では未実測 */
export const ASSIST_TOKENS_PER_CHAR = 2;
export const ASSIST_ASCII_CHARS_PER_TOKEN = 2;

/**
 * 事業者の答え（空白の無い JSON）が一番長い時の出力トークンの見積もり。
 * 前提：`scope`・`answer`・`refs`（送る行を 1 回ずつ）・`proposals`（`ASSIST_PROPOSAL_FIELDS` の欄だけ）を書かせ、
 * 件数と文章の欄はどれも上限いっぱい。
 */
export function assistWorstOutputTokens(use: AssistUse, limits: Readonly<AssistLimits> = ASSIST_LIMITS[use]): number {
  const rule = ASSIST_USE_RULES[use];
  const kind = rule.proposals[0];
  const fields: readonly (keyof AssistProposal)[] = kind === undefined ? [] : ASSIST_PROPOSAL_FIELDS[kind];
  const category = rule.proposalCategories.reduce((a, b) => (b.length > a.length ? b : a), '');
  const fixed = { ref: 99, ref2: 99, date: '0000-00-00', start: '00:00', end: '00:00', category, title: '', text: '', reason: '', kind: '' };
  const freeMax = { title: limits.proposal_title_max_chars, text: limits.text_max_chars, reason: limits.reason_max_chars };
  const row = Object.fromEntries(fields.map((f) => [f, fixed[f]]));
  const rows = limits.events_max + limits.items_max + limits.places_max + limits.records_max;
  const skeleton = JSON.stringify({
    scope: 'need_more', answer: '', refs: Array<number>(rows).fill(99), proposals: Array<object>(limits.proposals_max).fill(row),
  });
  const perProposal = (['title', 'text', 'reason'] as const).reduce((sum, f) => sum + (fields.includes(f) ? freeMax[f] : 0), 0);
  const free = limits.answer_max_chars + limits.proposals_max * perProposal;
  return Math.ceil(skeleton.length / ASSIST_ASCII_CHARS_PER_TOKEN) + free * ASSIST_TOKENS_PER_CHAR;
}

// ─── 時刻帯と通貨の形 ───

export const ASSIST_TZ_MAX_CHARS = 64;
/** 時刻帯の名前の形（`UTC`・`Europe/Paris`・`America/Argentina/Buenos_Aires`・`Etc/GMT+9`） */
export const ASSIST_TZ_PATTERN = '^[A-Za-z][A-Za-z0-9_+-]*(/[A-Za-z0-9_+-]+)*$';
export const ASSIST_CURRENCY_PATTERN = '^[A-Z]{3}$';

export function assistIsTz(s: string): boolean {
  return s === '' || (s.length <= ASSIST_TZ_MAX_CHARS && new RegExp(ASSIST_TZ_PATTERN).test(s));
}

export function assistIsCurrency(s: string): boolean {
  return s === '' || new RegExp(ASSIST_CURRENCY_PATTERN).test(s);
}

// ─── 見えない文字（アプリと中継で同じ表） ───

export type AssistRanges = readonly (readonly [number, number])[];

/**
 * 除く文字（コードポイントの範囲・両端を含む）：ゼロ幅・向きの制御・タグ（U+E0000 台）・ほかの書式の文字。
 * 絵文字に要る ZWJ（U+200D）と異体字セレクタは入れない。タグを使う旗の絵文字は黒い旗になる。
 * 改行・制御文字はここでは扱わない（空白に直すのは送る側）。
 */
export const ASSIST_REMOVE_RANGES: AssistRanges = [
  [0x00ad, 0x00ad], [0x0600, 0x0605], [0x061c, 0x061c], [0x06dd, 0x06dd], [0x070f, 0x070f], [0x0890, 0x0891], [0x08e2, 0x08e2],
  [0x180e, 0x180e], [0x200b, 0x200c], [0x200e, 0x200f], [0x202a, 0x202e], [0x2060, 0x2064], [0x2066, 0x206f], [0xfeff, 0xfeff],
  [0xfff9, 0xfffb], [0x110bd, 0x110bd], [0x110cd, 0x110cd], [0x13430, 0x1343f], [0x1bca0, 0x1bca3], [0x1d173, 0x1d17a],
  [0xe0000, 0xe007f],
];

/** 字のつなぎと形の選び（残す。URL の判定では間に挟まっていても無いものとして読む） */
export const ASSIST_JOINER_RANGES: AssistRanges = [
  [0x034f, 0x034f], [0x180b, 0x180d], [0x180f, 0x180f], [0x200d, 0x200d], [0xfe00, 0xfe0f], [0xe0100, 0xe01ef],
];

/** 残すが、それだけでは何も見えない文字：空白・制御・結合の記号・空の字（`ASSIST_JOINER_RANGES` も同じ扱い） */
export const ASSIST_BLANK_RANGES: AssistRanges = [
  [0x0000, 0x0020], [0x007f, 0x00a0], [0x0300, 0x036f], [0x115f, 0x1160], [0x1680, 0x1680], [0x17b4, 0x17b5], [0x1ab0, 0x1aff],
  [0x1dc0, 0x1dff], [0x2000, 0x200a], [0x2028, 0x2029], [0x202f, 0x202f], [0x205f, 0x205f], [0x2065, 0x2065], [0x20d0, 0x20ff],
  [0x2800, 0x2800], [0x3000, 0x3000], [0x3099, 0x309a], [0x3164, 0x3164], [0xfe20, 0xfe2f], [0xffa0, 0xffa0], [0xfff0, 0xfff8],
];

function inRanges(ch: string, ranges: AssistRanges): boolean {
  const c = ch.codePointAt(0) as number;
  return ranges.some(([from, to]) => c >= from && c <= to);
}

export function assistStripInvisible(s: string): string {
  return Array.from(s).filter((ch) => !inRanges(ch, ASSIST_REMOVE_RANGES)).join('');
}

/** 見える文字が 1 つでもあるか */
export function assistHasVisible(s: string): boolean {
  return Array.from(s).some(
    (ch) => !inRanges(ch, ASSIST_REMOVE_RANGES) && !inRanges(ch, ASSIST_JOINER_RANGES) && !inRanges(ch, ASSIST_BLANK_RANGES),
  );
}

// ─── URL の判定と印 ───

/** 大文字・小文字を区別しない */
export const ASSIST_URL_PATTERN = 'http|://|www\\.';

/** 見えない文字とつなぎを除き、NFKC（全角を半角に）にしてから判定する。答えの提案はこれに当たれば捨てる */
export function assistHasUrl(s: string): boolean {
  const plain = Array.from(assistStripInvisible(s)).filter((ch) => !inRanges(ch, ASSIST_JOINER_RANGES)).join('');
  return new RegExp(ASSIST_URL_PATTERN, 'i').test(plain.normalize('NFKC'));
}

/**
 * URL は送らず `[link1]` の印に置き換え、答えの印をアプリが戻す。番号は 1 からで、**送る前の文に元から書いてある印の番号は使わない**。
 * 元から書いてある印は `literal` に覚え、戻す時にそのまま残す。
 */
export const ASSIST_LINK_MARK_PATTERN = '\\[link([1-9][0-9]{0,2})\\]';
export const assistLinkMark = (n: number): string => `[link${n}]`;
/** 端末だけが持つ */
export type AssistLinks = { urls: ReadonlyMap<number, string>; literal: ReadonlySet<number> };
/** 実装は U5。`texts` は 1 回の相談で送る URL の入り得る値（番号は通し）。返す `texts` は同じ順 */
export type AssistMaskLinks = (texts: readonly string[]) => { texts: string[]; links: AssistLinks };
/**
 * 実装は U6。`urls` の番号は URL に戻す・`literal` はそのまま・どちらでもない印は外す。返す `texts` は同じ順。
 * `missing` は `urls` のうち、渡した `texts` の**どれにも**印が無い物。印が欠けても増えても案は捨てない。
 * `add_note` は `[title, text]` をまとめて渡す。`missing` を使うのは `add_note` だけ（ほかの文は `missing` を見ない）。
 */
export type AssistRestoreLinks = (texts: readonly string[], links: AssistLinks) => { texts: string[]; missing: string[] };
