/**
 * PP-09-A 旅程の取り込みの画面の判断（どの文・どのボタン・押せるか・次の状態）。React・expo・通信・端末のファイルを持たない。設計書 pp09 §5-1・§5-5・§5-8。
 *
 * 下書き・続き・冪等キー・知らせの種類は `itinerary-draft-core.ts`・`itinerary-read-core.ts` が決める。ここは、その上の画面の状態だけ。
 * 保存の部品（apply・flow・store・端末のファイル・`import-core` の値）を import しない：AI の答えから保存へ直接つながる道を作らない（§5-1）。
 * 保存できる下書きは、利用者が押した時の `pressItineraryAdd` が返すだけで、保存は呼ぶ側（画面）が `flow.run` で行う。
 * 貼った文と結果は、この状態（メモリ）にだけ持つ。端末に保存しない・ログに出さない。
 */
import type { MessageKey } from '@/i18n';
import { ITINERARY_TEXT_UNITS } from '@/lib/ai/ai-translation-core';

import { eventDuplicate, eventFormInput, type EventDraft } from './events-screen-core';
import type { ImportPlace } from './import-core';
import {
  addItineraryRead, confirmItineraryZone, ITINERARY_LIMITS, editItineraryDraft, itineraryAddState, itineraryContinuation, itineraryMarks, keptContinuation, openItineraryReview,
  selectItineraryDraft, setItineraryZone,
  type ItineraryAddState, type ItineraryContext, type ItineraryContinuation, type ItineraryDraft, type ItineraryMark, type ItineraryPatch, type ItineraryReview,
} from './itinerary-draft-core';
import { readLine } from './itinerary-line-core';
import type { ItineraryAnswer, ItineraryCharge, ItineraryEntrance, ItineraryNotice, ItineraryPreflight } from './itinerary-read-core';
import { findMapLinks, hasHttpMapLink, openableMapUrl, parseMapLink, type MapLink } from './map-link-core';
import type { Place } from './places-core';
import { isLive } from './proplus-v2-core';
import { isValidTimeZone, validateEventInput, type EventKind } from './trip-events-core';

// ─── A の対象の文 ─────────────────────────────────────────────────────────────

/** 「リンクが 1 つだけの短い文」（§5-1。地図のアプリの共有の形：店名・住所・リンクなど）の上限。超えたら旅程かもしれないので、読み取りも出す */
export const SHORT_LINK_TEXT = { maxLines: 6, maxChars: 300 } as const;

/**
 * 旅程として読み取る対象の文か。偽の文は、今までどおり「貼り付けて追加」（地図のリンク）が扱う：
 * 空・URL だけ・`http:` の地図のリンクだけ・地図のリンクが 1 つだけの短い文
 */
export function isItineraryText(text: string): boolean {
  const body = text.trim();
  if (body === '') return false;
  if (!/[\p{L}\p{N}]/u.test(body.replace(/https?:\/\/\S*/gi, ''))) return false;
  const links = findMapLinks(body);
  if (links.length === 0) return !hasHttpMapLink(body);
  if (links.length > 1) return true;
  const lines = body.split(/\r\n|\r|\n|\u2028|\u2029/).filter((l) => l.trim() !== '').length;
  return lines > SHORT_LINK_TEXT.maxLines || [...body].length > SHORT_LINK_TEXT.maxChars;
}

// ─── 状態 ─────────────────────────────────────────────────────────────────────

export type ItineraryMessage =
  | { notice: ItineraryNotice; retry: boolean; quota: ItineraryCharge; chars?: number; maxChars?: number; issues?: readonly string[] };

export type ItineraryLine = { rootTextId: string; line: number; text: string };

export type ItineraryEditBuffer = {
  key: string;
  title: string;
  date: string;
  time: string;
  endTime: string;
  endDate: string;
  endsTz: string;
  allDay: boolean;
  kind: EventKind;
  tz: string;
  memo: string;
  place: ImportPlace;
};

export type ItineraryScreen = {
  /** 読み取りの対象として画面の入力欄に持っている文。null＝入力欄は「貼り付けて追加」の物 */
  held: string | null;
  review: ItineraryReview | null;
  message: ItineraryMessage | null;
  consentOpen: boolean;
  /** 読み取った文（textId → 送った行と、最初の文との対応） */
  texts: Readonly<Record<string, { lines: readonly string[]; rootTextId: string; lineNumbers: readonly number[] }>>;
  textCount: number;
  /** 最後の読み取りの続き */
  continuation: ItineraryContinuation;
  /** 続きを作れない時に並べる元の行（最後に読めた予定の行そのものから） */
  remainder: readonly ItineraryLine[];
  /** 続きが次の行から始まって飛ばした行（何回分もためる） */
  skipped: readonly ItineraryLine[];
  /** 読み終えたはずの行（「予定にしなかった行」の母数。最初の文の行番号） */
  processed: readonly ItineraryLine[];
  editing: ItineraryEditBuffer | null;
  /** 「この旅程の時刻帯」を直している欄の文字。null＝閉じている */
  zoneInput: string | null;
  zoneInvalid: boolean;
  /** 直前の「追加」を保存せずに止めた理由（次の操作で消える） */
  hold: ItineraryHold | null;
  /** 続きが残っている事を 1 度伝えた（続きの読み取りで戻す） */
  leftAck: boolean;
};

/** `applied`＝打っただけの直しを反映した。`keys`＝直した行と、選びが変わった行。`left`＝続きが残っている */
export type ItineraryHold = { applied: boolean; keys: readonly string[]; left: boolean };

export const ITINERARY_SCREEN_EMPTY: ItineraryScreen = Object.freeze({
  held: null, review: null, message: null, consentOpen: false, texts: {}, textCount: 0, continuation: { kind: 'none' } as const,
  remainder: [], skipped: [], processed: [], editing: null, zoneInput: null, zoneInvalid: false, hold: null, leftAck: false,
});

// ─── 入力欄の文の行き先 ───────────────────────────────────────────────────────

/** `at`＝貼り付けボタンを押した時刻（1 回の押しが分かれて届くのをまとめるのに使う） */
export type ItineraryInput = { kind: 'type'; text: string } | { kind: 'paste'; text: string; at: number };

/** 「貼り付けて追加」の下書きへ渡す操作。null＝渡さない */
export type ItineraryForward = ItineraryInput | null;

/** 「貼り付けて追加」が地図のリンクを取り込み済みか */
export function itineraryHasTakenLink(draft: { url: string | null; pasted: string }): boolean {
  return draft.url !== null || findMapLinks(draft.pasted).length > 0;
}

/** 店名・住所のような短くて日時の無い文 */
function isShortUndated(text: string): boolean {
  const lines = text.trim().split(/\r\n|\r|\n|\u2028|\u2029/).filter((l) => l.trim() !== '');
  if (lines.length > SHORT_LINK_TEXT.maxLines || [...text.trim()].length > SHORT_LINK_TEXT.maxChars) return false;
  return lines.every((l) => {
    const read = readLine(l);
    return read.times.length === 0 && read.dates.length === 0 && read.nth.length === 0 && !read.unknown;
  });
}

/**
 * 打った文・貼った文をどちらが持つか。`active`＝読み取りの入口を出し得る（偽なら、全部そのまま「貼り付けて追加」へ渡す）。
 * `linkTaken`＝「貼り付けて追加」がリンクを取り込み済み：短くて日時の無い文は、確認の欄の店名なのでそちらへ渡す。
 * 貼り付けボタンは 1 回の押しで項目が何回かに分かれて届くので、持っている文の中のリンクだけの項目で、持っている文を捨てない
 */
export function routeItineraryInput(screen: ItineraryScreen, input: ItineraryInput, active: boolean, linkTaken: boolean): { screen: ItineraryScreen; forward: ItineraryForward } {
  const { kind, text } = input;
  const forLink = linkTaken && screen.held === null && screen.review === null && isShortUndated(text);
  if (active && !forLink && isItineraryText(text)) {
    // 「貼り付けて追加」の欄には残さない（同じ欄に 2 つの持ち主を作らない）
    return { screen: { ...screen, held: text, message: null }, forward: { kind: 'type', text: '' } };
  }
  if (active && kind === 'paste' && screen.held !== null) {
    const links = findMapLinks(text);
    const mine = new Set(findMapLinks(screen.held).map((l) => l.url));
    if (links.length > 0 && links.every((l) => mine.has(l.url))) return { screen, forward: null };
  }
  // 確認の画面では、入力欄は続きの文だけ（「貼り付けて追加」へは渡さない）
  if (screen.review !== null) return { screen: { ...screen, held: text, message: null }, forward: null };
  if (screen.held === null && screen.message === null) return { screen, forward: input };
  // 店名が先・リンクが後：持っていた店名を捨てずに、いっしょに「貼り付けて追加」へ渡す（名前の候補になる）
  const name = kind === 'paste' && screen.held !== null && isShortUndated(screen.held) && findMapLinks(screen.held).length === 0 && findMapLinks(text).length > 0
    ? screen.held : null;
  return { screen: { ...screen, held: null, message: null, consentOpen: false }, forward: name === null ? input : { ...input, text: `${name}\n${text}` } };
}

/** 持っている文を「貼り付けて追加」へ返す（「リンクだけ登録する」） */
export function releaseItineraryText(screen: ItineraryScreen, at: number): { screen: ItineraryScreen; forward: ItineraryForward } {
  if (screen.held === null || screen.review !== null) return { screen, forward: null };
  return { screen: { ...screen, held: null, message: null, consentOpen: false }, forward: { kind: 'paste', text: screen.held, at } };
}

/**
 * 読み取る文。画面が持つ文が先。無ければ、「貼り付けて追加」が先に受けた文（入口が分かる前に貼った・打った時）。確認の画面では、続きの欄の文だけ
 */
export function itinerarySourceText(screen: ItineraryScreen, b: { text: string; pasted: string }): string | null {
  if (screen.held !== null) return screen.held.trim() === '' ? null : screen.held;
  if (screen.review !== null) return null;
  const own = b.text.trim() !== '' ? b.text : b.pasted;
  return isItineraryText(own) ? own : null;
}

// ─── 読み取りの欄 ─────────────────────────────────────────────────────────────

export type ItineraryReadView = {
  /** 「旅程として読み取る（AI）」と使う枠を出すか */
  show: boolean;
  enabled: boolean;
  /** 「リンクだけ登録する」を出すか（文に地図のリンクがあり、まだ画面が持っている） */
  linksOnly: boolean;
  units: number;
  remaining: number | null;
};

export function itineraryReadView(args: {
  screen: ItineraryScreen;
  source: string | null;
  entrance: ItineraryEntrance;
  writable: boolean;
  reading: boolean;
  /** フォームの旅行の行を読み終えたか（旅行の日付を添えて送る） */
  tripReady: boolean;
  /** 保存の途中（保存できると画面を離れ、読み取りの答えと回数を失う） */
  saving: boolean;
  remaining: number | null;
}): ItineraryReadView {
  const { screen, source, entrance, writable, reading, tripReady, saving, remaining } = args;
  const show = writable && entrance !== 'hidden' && source !== null;
  return {
    show,
    enabled: show && !reading && !saving && tripReady,
    linksOnly: screen.review === null && screen.held !== null && !reading && findMapLinks(screen.held).length > 0,
    units: ITINERARY_TEXT_UNITS,
    remaining,
  };
}

/** 送る前の判断の結果を画面へ。`send`・`ignore` は変えない */
export function stopItineraryRead(screen: ItineraryScreen, pre: ItineraryPreflight): ItineraryScreen {
  if (pre.action === 'consent') return { ...screen, consentOpen: true, message: null };
  if (pre.action !== 'stop') return screen;
  const message: ItineraryMessage = pre.notice === 'too_long'
    ? { notice: 'too_long', retry: false, quota: 'unchanged', chars: pre.chars, maxChars: pre.maxChars, issues: pre.issues }
    : { notice: pre.notice, retry: false, quota: 'unchanged' };
  return { ...screen, consentOpen: false, message };
}

export function closeItineraryConsent(screen: ItineraryScreen): ItineraryScreen {
  return { ...screen, consentOpen: false };
}

export function startItineraryRead(screen: ItineraryScreen, text: string): ItineraryScreen {
  return { ...screen, held: text, consentOpen: false, message: null };
}

// ─── 答え ─────────────────────────────────────────────────────────────────────

export type ItineraryReceived = {
  answer: ItineraryAnswer;
  /** 送った文（画面の欄の文。成功したら、欄がこの文のままなら空にする） */
  sentText: string;
  /** 送った行（`splitItineraryText` の `lines`） */
  lines: readonly string[];
  deviceTz: string;
};

/** 中継の答えを画面へ足す。失敗は知らせだけ（文も下書きも残す）。下書きは「送った行」に対して作る（今の欄の文は使わない） */
export function receiveItineraryAnswer(screen: ItineraryScreen, got: ItineraryReceived, ctx: ItineraryContext): ItineraryScreen {
  const { answer, sentText, lines, deviceTz } = got;
  if (!answer.ok) return { ...screen, message: { notice: answer.notice, retry: answer.retry, quota: answer.quota } };
  const { response } = answer;
  const origin = screen.review === null ? null : keptContinuation(screen.continuation, lines);
  const carried = origin !== null && screen.continuation.kind === 'continue' ? screen.continuation.addedLines.length : 0;
  const textCount = screen.textCount + 1;
  const textId = `t${textCount}`;
  const review = addItineraryRead(
    screen.review ?? openItineraryReview({ events: ctx.events, tripId: ctx.tripId, deviceTz }),
    { textId, lines, origin, items: response.items, dropped: response.dropped },
    ctx,
  );
  const continuation = itineraryContinuation({
    lines, items: response.items, more: response.more, lastLine: response.lastLine, carried, textId, origin, trip: ctx.trip, today: ctx.today,
  });
  const rootTextId = origin?.rootTextId ?? textId;
  const lineNumbers = origin?.lineNumbers ?? lines.map((_, i) => i + 1);
  const row = (n: number): ItineraryLine => ({ rootTextId, line: lineNumbers[n - 1] ?? n, text: lines[n - 1] ?? '' });
  /** 今の文で、この行より前が「読み終えた行」 */
  let end = lines.length + 1;
  let remainder: ItineraryLine[] = [];
  const skipped = [...screen.skipped];
  if (continuation.kind === 'continue') {
    end = continuation.startLine;
    if (continuation.skippedLine !== undefined) {
      skipped.push(row(continuation.skippedLine));
      end = continuation.skippedLine;
    }
  } else if (continuation.kind === 'unavailable') {
    const numbered = response.items.filter((i) => i.from >= 1 && i.from <= i.to && i.to <= lines.length);
    end = numbered.length > 0 ? numbered[numbered.length - 1].from : 1;
    for (let n = end; n <= lines.length; n += 1) if (lines[n - 1].trim() !== '') remainder.push(row(n));
  }
  const processed = [...screen.processed];
  const seen = new Set(processed.map((p) => `${p.rootTextId}:${p.line}`));
  for (let n = carried + 1; n < end; n += 1) {
    const p = row(n);
    if (p.text.trim() !== '' && !seen.has(`${p.rootTextId}:${p.line}`)) processed.push(p);
  }
  return {
    ...screen,
    held: screen.held === sentText ? null : screen.held,
    hold: null,
    leftAck: false,
    review,
    message: null,
    consentOpen: false,
    texts: { ...screen.texts, [textId]: { lines, rootTextId, lineNumbers } },
    textCount,
    continuation,
    remainder,
    skipped,
    processed,
  };
}

/** 続きの文を入力欄へ入れる（送るのは、利用者が「読み取る」を押した時だけ） */
export function loadItineraryContinuation(screen: ItineraryScreen): ItineraryScreen {
  if (screen.continuation.kind !== 'continue') return screen;
  return { ...screen, held: screen.continuation.text, message: null };
}

/** 「続きの文を入力欄に入れる」を出すか。欄の文を全部消した後も、もう一度入れられる */
export function itineraryCanLoadContinuation(screen: ItineraryScreen): boolean {
  return screen.continuation.kind === 'continue' && (screen.held === null || screen.held.trim() === '');
}

// ─── 予定にしなかった行 ───────────────────────────────────────────────────────

/** 下書きの元の行（最初の文の行番号）。予定の行と、日付の根拠の行 */
function draftLines(screen: Pick<ItineraryScreen, 'texts'>, d: ItineraryDraft): { own: readonly number[]; date: number | null } {
  const source = d.lines === null ? undefined : screen.texts[d.lines.textId];
  const date = d.lines?.dateLine ?? null;
  return { own: d.itinerary.originLines, date: date === null || source === undefined ? null : source.lineNumbers[date - 1] ?? date };
}

/**
 * どの下書きにも入らなかった行と、下書きに入っているが時刻がどの下書きにも使われていない行（§5-5）。
 * これから続きで読む行は入れない
 */
export function itineraryUnusedLines(screen: Pick<ItineraryScreen, 'texts' | 'processed'>, drafts: readonly ItineraryDraft[]): ItineraryLine[] {
  const used = new Map<string, Set<string>>();
  for (const d of drafts) {
    const { own, date } = draftLines(screen, d);
    for (const n of date === null ? own : [...own, date]) {
      const key = `${d.itinerary.rootTextId}:${n}`;
      const times = used.get(key) ?? new Set<string>();
      for (const v of [d.itinerary.readStart, d.event.time, d.event.endTime]) if (v !== '') times.add(v);
      used.set(key, times);
    }
  }
  return screen.processed
    .filter((p) => {
      const times = used.get(`${p.rootTextId}:${p.line}`);
      if (times === undefined) return true;
      const written = readLine(p.text).times.filter((x) => x.strong);
      return written.length > 0 && !written.some((x) => times.has(x.value));
    })
    .sort((a, b) => (a.rootTextId === b.rootTextId ? a.line - b.line : 0));
}

/** 読み取った行を全部追加するか：全部の下書きが選ばれていて、続き・飛ばした行・予定にしなかった行が無い（受け箱の 1 件を消してよいか） */
export function itineraryTookAll(screen: Pick<ItineraryScreen, 'texts' | 'processed' | 'continuation' | 'remainder' | 'skipped'>, drafts: readonly ItineraryDraft[]): boolean {
  return drafts.every((d) => d.selected) && screen.continuation.kind === 'none' && screen.remainder.length === 0 && screen.skipped.length === 0
    && itineraryUnusedLines(screen, drafts).length === 0;
}

// ─── 場所 ─────────────────────────────────────────────────────────────────────

const noLink = (p: Pick<Place, 'mapUrl'>) => p.mapUrl === null || p.mapUrl === undefined;

/**
 * 場所の側が後から変わった下書きを直す：消えた場所は「場所なし」に、もうリンクがある場所へは足さない
 * （足そうとすると保存の全体が `mapLink.kept` で失敗し、何度押しても通らない）
 */
export function syncItineraryPlaces(review: ItineraryReview, places: readonly Place[], tripId: number): ItineraryReview {
  let changed = false;
  const drafts = review.drafts.map((d) => {
    const place = d.place;
    if (place.mode !== 'existing') return d;
    const cur = places.find((p) => p.id === place.placeId && isLive(p) && p.tripId === tripId);
    if (cur === undefined) {
      changed = true;
      return { ...d, place: { mode: 'none' } as const };
    }
    if (place.addMapUrl === null || noLink(cur)) return d;
    changed = true;
    return { ...d, place: { ...place, addMapUrl: null } };
  });
  return changed ? { ...review, drafts } : review;
}

export type ItineraryLinkChoice = { url: string; number: number; app: MapLink['app'] };

const linkChoicesOf = (links: readonly string[]): ItineraryLinkChoice[] =>
  links.flatMap((url, i) => {
    const link = parseMapLink(url);
    return link === null ? [] : [{ url: link.url, number: i + 1, app: link.app }];
  });

/** 直す欄の場所の選び */
export function itineraryPlaceOptions(args: { buffer: ItineraryEditBuffer; links: readonly string[]; places: readonly Place[]; tripId: number }): {
  existing: readonly Place[];
  /** 付ける・足すリンクの選び（空なら出さない） */
  links: ItineraryLinkChoice[];
  selectedLink: string | null;
  /** 選んだ今ある場所に、行のリンクとは別のリンクがある */
  otherLink: boolean;
} {
  const { buffer, places, tripId } = args;
  const existing = places.filter((p) => isLive(p) && p.tripId === tripId);
  const all = linkChoicesOf(args.links);
  const place = buffer.place;
  if (place.mode === 'new') return { existing, links: all, selectedLink: place.mapUrl, otherLink: false };
  if (place.mode === 'none') return { existing, links: [], selectedLink: null, otherLink: false };
  const cur = existing.find((p) => p.id === place.placeId);
  if (cur === undefined || all.length === 0) return { existing, links: [], selectedLink: null, otherLink: false };
  if (noLink(cur)) return { existing, links: all, selectedLink: place.addMapUrl, otherLink: false };
  const has = openableMapUrl(cur);
  return { existing, links: [], selectedLink: null, otherLink: !all.some((l) => l.url === has) };
}

/** 場所の選びを替える。打った名前は残す。リンクは 1 つだけの時に初期値にする */
export function chooseItineraryPlace(
  buffer: ItineraryEditBuffer,
  choice: { mode: 'none' } | { mode: 'new' } | { mode: 'existing'; placeId: string },
  args: { links: readonly string[]; places: readonly Place[] },
): ItineraryEditBuffer {
  const only = linkChoicesOf(args.links).length === 1 ? linkChoicesOf(args.links)[0].url : null;
  if (choice.mode === 'none') return { ...buffer, place: { mode: 'none' } };
  if (choice.mode === 'new') {
    if (buffer.place.mode === 'new') return buffer;
    const prev = buffer.place.mode === 'existing' ? args.places.find((p) => p.id === (buffer.place as { placeId: string }).placeId)?.name : undefined;
    return { ...buffer, place: { mode: 'new', name: prev ?? '', mapUrl: only, memo: '' } };
  }
  const cur = args.places.find((p) => p.id === choice.placeId);
  return { ...buffer, place: { mode: 'existing', placeId: choice.placeId, addMapUrl: cur !== undefined && noLink(cur) ? only : null } };
}

/** リンクを選ぶ。もう一度押すと外す */
export function chooseItineraryLink(buffer: ItineraryEditBuffer, url: string): ItineraryEditBuffer {
  const place = buffer.place;
  if (place.mode === 'new') return { ...buffer, place: { ...place, mapUrl: place.mapUrl === url ? null : url } };
  if (place.mode === 'existing') return { ...buffer, place: { ...place, addMapUrl: place.addMapUrl === url ? null : url } };
  return buffer;
}

// ─── 直す ─────────────────────────────────────────────────────────────────────

const bufferOf = (d: ItineraryDraft): ItineraryEditBuffer => ({
  key: d.key, title: d.event.title, date: d.event.date, time: d.event.time, endTime: d.event.endTime, endDate: d.event.endDate, endsTz: d.event.endsTz,
  allDay: d.event.allDay, kind: d.event.kind,
  tz: d.event.tz, memo: d.event.memo, place: d.place,
});

const EDIT_FIELDS = ['title', 'date', 'time', 'endTime', 'endDate', 'endsTz', 'allDay', 'kind', 'tz', 'memo'] as const;

/**
 * 利用者が変えた欄だけ（変えていない欄の印は消さない）。終日のスイッチと 2 つの時刻は、どれかが変わったら 3 つとも欄のとおりに渡す
 * （下書きの側で終日を決め直さない。スイッチが OFF で時刻が空なら、検査の誤りで止まる）
 */
function patchOf(d: ItineraryDraft, buffer: ItineraryEditBuffer): ItineraryPatch {
  const before = bufferOf(d);
  const changed: Record<string, unknown> = {};
  for (const f of EDIT_FIELDS) if (buffer[f] !== before[f]) changed[f] = buffer[f];
  if (['time', 'endTime', 'allDay'].some((f) => f in changed)) Object.assign(changed, { time: buffer.time, endTime: buffer.endTime, allDay: buffer.allDay });
  if (JSON.stringify(buffer.place) !== JSON.stringify(before.place)) changed.place = buffer.place;
  return changed as ItineraryPatch;
}

/**
 * 直している行を下書きへ反映して閉じる。「同じ予定」の計算はここ（確定の時）でだけ走る（1 文字ごとに呼ばない）。
 * 何も変えていなければ下書きはそのまま
 */
export function commitItineraryEdit(from: ItineraryScreen, ctx: ItineraryContext): ItineraryScreen {
  // どの操作もここを通る：直前に「追加」を止めた理由は消す
  const screen = from.hold === null ? from : { ...from, hold: null };
  const { editing, review } = screen;
  if (editing === null || review === null) return screen;
  const draft = review.drafts.find((d) => d.key === editing.key);
  if (draft === undefined) return { ...screen, editing: null };
  const patch = patchOf(draft, editing);
  return { ...screen, editing: null, review: Object.keys(patch).length === 0 ? review : editItineraryDraft(review, editing.key, patch, ctx) };
}

/** 行を開く（開いている行は先に反映する）。同じ行なら反映して閉じる */
export function toggleItineraryRow(screen: ItineraryScreen, key: string, ctx: ItineraryContext): ItineraryScreen {
  const next = commitItineraryEdit(screen, ctx);
  if (screen.editing?.key === key) return next;
  const draft = next.review?.drafts.find((d) => d.key === key);
  return draft === undefined ? next : { ...next, editing: bufferOf(draft) };
}

export function cancelItineraryEdit(screen: ItineraryScreen): ItineraryScreen {
  return { ...screen, editing: null };
}

/** 直す欄へ打つ（下書きは変えない）。時刻を打ったら終日でなくなる。打って空にしても終日にはしない（終日にするのはスイッチだけ）。終日のスイッチでは時刻も終了日も消さない（OFF に戻すと元のまま。反映の時に時刻を外す） */
export function typeItineraryEdit(screen: ItineraryScreen, patch: Partial<Omit<ItineraryEditBuffer, 'key'>>): ItineraryScreen {
  if (screen.editing === null) return screen;
  let editing = { ...screen.editing, ...patch };
  if (patch.allDay === undefined && (patch.time?.trim() || patch.endTime?.trim())) editing = { ...editing, allDay: false };
  return { ...screen, editing };
}

export function updateItineraryEdit(screen: ItineraryScreen, update: (buffer: ItineraryEditBuffer) => ItineraryEditBuffer): ItineraryScreen {
  return screen.editing === null ? screen : { ...screen, editing: update(screen.editing) };
}

export function pressItinerarySelect(screen: ItineraryScreen, key: string, ctx: ItineraryContext): ItineraryScreen {
  // 押した時に見えていた向きに従う（反映で選びが外れた行を、もう一度選ばない）
  const wanted = !(screen.review?.drafts.find((d) => d.key === key)?.selected ?? false);
  const next = commitItineraryEdit(screen, ctx);
  return next.review === null ? next : { ...next, review: selectItineraryDraft(next.review, key, wanted) };
}

// ─── 時刻帯 ───────────────────────────────────────────────────────────────────

export function openItineraryZone(screen: ItineraryScreen, ctx: ItineraryContext): ItineraryScreen {
  const next = commitItineraryEdit(screen, ctx);
  return next.review === null ? next : { ...next, zoneInput: next.zoneInput === null ? next.review.zone : null, zoneInvalid: false };
}

export function typeItineraryZone(screen: ItineraryScreen, tz: string): ItineraryScreen {
  return { ...screen, zoneInput: tz, zoneInvalid: false };
}

/** この時刻帯にする。使えない名前は欄を残して知らせる */
export function applyItineraryZone(screen: ItineraryScreen, tz: string, ctx: ItineraryContext): ItineraryScreen {
  const next = commitItineraryEdit(screen, ctx);
  if (next.review === null) return next;
  const name = tz.trim();
  if (!isValidTimeZone(name)) return { ...next, zoneInput: tz, zoneInvalid: true };
  return { ...next, review: setItineraryZone(next.review, name, ctx), zoneInput: null, zoneInvalid: false };
}

/** 時刻帯の欄に打っただけで、まだ反映していない値がある */
export function itineraryZonePending(screen: Pick<ItineraryScreen, 'zoneInput' | 'review'>): boolean {
  return screen.review !== null && screen.zoneInput !== null && screen.zoneInput.trim() !== screen.review.zone;
}

export function pressItineraryZoneOk(screen: ItineraryScreen, ctx: ItineraryContext): ItineraryScreen {
  // 打っただけの値がある時は、反映するだけ（今の時刻帯で合っているとは扱わない）
  if (itineraryZonePending(screen)) return applyItineraryZone(screen, screen.zoneInput ?? '', ctx);
  const next = commitItineraryEdit(screen, ctx);
  return next.review === null ? next : { ...next, review: confirmItineraryZone(next.review) };
}

// ─── 追加 ─────────────────────────────────────────────────────────────────────

/**
 * 「追加」を押した。打っただけの直し（行・時刻帯）がある時は反映だけにして、何が変わったかを見せる（もう一度で保存）。
 * 続きが残っている時も 1 度伝えてから。`drafts` が null なら保存しない（理由は画面に出る）
 */
export function pressItineraryAdd(screen: ItineraryScreen, ctx: ItineraryContext): { screen: ItineraryScreen; drafts: readonly ItineraryDraft[] | null } {
  const before = screen.review;
  if (before === null) return { screen, drafts: null };
  const edited = screen.editing === null ? undefined : before.drafts.find((d) => d.key === screen.editing?.key);
  const pendingEdit = edited !== undefined && screen.editing !== null && Object.keys(patchOf(edited, screen.editing)).length > 0;
  const pendingZone = itineraryZonePending(screen);
  let next = commitItineraryEdit(screen, ctx);
  if (pendingZone) {
    next = applyItineraryZone(next, screen.zoneInput ?? '', ctx);
    if (next.zoneInvalid) return { screen: next, drafts: null };
  } else if (next.zoneInput !== null) next = { ...next, zoneInput: null, zoneInvalid: false };
  if (next.review === null) return { screen: next, drafts: null };
  const review = syncItineraryPlaces(next.review, ctx.places, ctx.tripId);
  const applied = pendingEdit || pendingZone;
  const state = itineraryAddState(review, ctx);
  const left = state.canAdd && next.continuation.kind !== 'none' && !next.leftAck;
  if (applied || left) {
    const keys = review.drafts
      .filter((d) => (pendingEdit && d.key === edited?.key) || d.selected !== before.drafts.find((o) => o.key === d.key)?.selected)
      .map((d) => d.key);
    return { screen: { ...next, review, hold: { applied, keys, left }, leftAck: next.leftAck || left }, drafts: null };
  }
  return { screen: { ...next, review }, drafts: state.canAdd ? review.drafts : null };
}

/**
 * 直している行がある間は、今の下書きが通らなくても押せる（押すと反映してから確かめる）。
 * 読み取りの途中は押せない（保存できると画面を離れ、2 回分を使った答えを捨てる）
 */
export function itineraryAddEnabled(a: { writable: boolean; busy: boolean; reading: boolean; canAdd: boolean; pending: boolean }): boolean {
  return a.writable && !a.busy && !a.reading && (a.pending || a.canAdd);
}

export function itineraryHasWork(screen: ItineraryScreen): boolean {
  return screen.review !== null || (screen.held !== null && screen.held.trim() !== '');
}

// ─── 一覧 ─────────────────────────────────────────────────────────────────────

export type ItineraryRow = {
  key: string;
  selected: boolean;
  title: string;
  allDay: boolean;
  /** 日付が無ければ '' */
  date: string;
  time: string;
  endTime: string;
  /** 終了日（'' は開始と同じ日） */
  endDate: string;
  tz: string;
  /** 終了のタイムゾーン（'' は開始と同じ） */
  endsTz: string;
  /** 「この旅程の時刻帯」に付いて行く行 */
  sharedZone: boolean;
  kind: EventKind;
  place: { mode: 'none' } | { mode: 'new' | 'existing'; name: string; addsLink: boolean; otherLink: boolean };
  links: readonly string[];
  marks: ItineraryMark[];
  errors: readonly string[];
  warnings: readonly string[];
  /** 「同じ予定」の相手 */
  partners: readonly { title: string; start: string }[];
  editedUnselected: boolean;
  linkConflict: boolean;
  /** 元の文の行（範囲の全部と、日付の根拠の行） */
  source: readonly { line: number; text: string }[];
};

export type ItineraryGroup = { date: string; rows: ItineraryRow[] };

const startText = (e: Pick<EventDraft, 'date' | 'time' | 'allDay'>) => (e.allDay || e.time === '' ? e.date : `${e.date} ${e.time}`);

/** 同じ予定の相手。保存済みの予定と、先に読んだ下書き（題と時刻。または元の文の同じ行と同じ開始） */
function duplicatePartners(d: ItineraryDraft, drafts: readonly ItineraryDraft[], ctx: ItineraryContext): { title: string; start: string }[] {
  const out: { title: string; start: string }[] = [];
  const saved = eventDuplicate({ draft: d.event, tripId: ctx.tripId, events: ctx.events, eventId: null });
  if (saved !== null) out.push({ title: saved.title, start: saved.startsLocal.replace('T', ' ') });
  for (const o of drafts) {
    if (o.itinerary.seq >= d.itinerary.seq) continue;
    const v = validateEventInput(eventFormInput(o.event, ctx.tripId), () => '');
    const sameText = v.ok && eventDuplicate({ draft: d.event, tripId: ctx.tripId, events: [{ ...v.value, id: o.key, createdAt: '', updatedAt: '', deletedAt: null }], eventId: null }) !== null;
    const sameLine = o.itinerary.rootTextId === d.itinerary.rootTextId && o.itinerary.readStart === d.itinerary.readStart
      && d.itinerary.originLines.some((n) => o.itinerary.originLines.includes(n));
    if (sameText || sameLine) out.push({ title: o.event.title, start: startText(o.event) });
  }
  return out.slice(0, 3);
}

export type ItineraryReviewView = {
  review: ItineraryReview;
  add: ItineraryAddState;
  /** 日付の順。日付の無い行は最後（`date` が ''） */
  groups: ItineraryGroup[];
  count: number;
  /** 追加を止めている行の題 */
  errorTitles: readonly string[];
  unused: readonly ItineraryLine[];
};

/** 確認の画面に出す物の全部。下書き・予定・場所が変わった時だけ呼ぶ（直す欄の 1 文字ごとには呼ばない） */
export function itineraryReviewView(screen: Pick<ItineraryScreen, 'review' | 'texts' | 'processed'>, ctx: ItineraryContext, duplicateWarning: string): ItineraryReviewView | null {
  if (screen.review === null) return null;
  const review = syncItineraryPlaces(screen.review, ctx.places, ctx.tripId);
  const add = itineraryAddState(review, ctx);
  const rows = review.drafts.map((d): ItineraryRow => {
    const marks = itineraryMarks(d);
    const found = add.problems[d.key];
    let place: ItineraryRow['place'] = { mode: 'none' };
    if (d.place.mode === 'new') place = { mode: 'new', name: d.place.name, addsLink: d.place.mapUrl !== null, otherLink: false };
    else if (d.place.mode === 'existing') {
      const id = d.place.placeId;
      const cur = ctx.places.find((p) => p.id === id);
      const has = cur === undefined ? null : openableMapUrl(cur);
      place = {
        mode: 'existing', name: cur?.name ?? '', addsLink: d.place.addMapUrl !== null,
        otherLink: cur !== undefined && !noLink(cur) && d.itinerary.links.length > 0 && !d.itinerary.links.some((l) => parseMapLink(l)?.url === has),
      };
    }
    const source = d.lines === null ? undefined : screen.texts[d.lines.textId];
    const numbers = new Set<number>();
    if (d.lines !== null) {
      for (let n = d.lines.from; n <= d.lines.to; n += 1) numbers.add(n);
      if (d.lines.dateLine !== null) numbers.add(d.lines.dateLine);
    }
    return {
      key: d.key, selected: d.selected, title: d.event.title, allDay: d.event.allDay, time: d.event.time, endTime: d.event.endTime,
      endDate: d.event.endDate, tz: d.event.tz, endsTz: d.event.endsTz,
      sharedZone: d.itinerary.zoneSource === 'shared', kind: d.event.kind, place, links: d.itinerary.links, marks,
      errors: found.errors,
      // 「同じ予定」は印で出すので、警告の同じ文は重ねない
      warnings: marks.includes('duplicate') ? found.warnings.filter((w) => w !== duplicateWarning) : found.warnings,
      partners: marks.includes('duplicate') ? duplicatePartners(d, review.drafts, ctx) : [],
      editedUnselected: add.editedUnselectedKeys.includes(d.key),
      linkConflict: add.linkConflictKeys.includes(d.key),
      source: [...numbers].sort((a, b) => a - b).flatMap((n) => (source?.lines[n - 1] === undefined ? [] : [{ line: source.lineNumbers[n - 1] ?? n, text: source.lines[n - 1] }])),
      date: d.event.date,
    };
  });
  const dates = [...new Set(rows.map((r) => r.date))].sort((a, b) => (a === '' ? 1 : b === '' ? -1 : a < b ? -1 : 1));
  return {
    review,
    add,
    groups: dates.map((date) => ({ date, rows: rows.filter((r) => r.date === date) })),
    count: rows.length,
    errorTitles: rows.filter((r) => add.errorKeys.includes(r.key)).map((r) => r.title),
    unused: itineraryUnusedLines(screen, review.drafts),
  };
}

// ─── 知らせ ───────────────────────────────────────────────────────────────────

export const ITINERARY_NOTICE_KEYS: Record<ItineraryNotice, MessageKey> = {
  region: 'proplus.itinerary.error.region',
  // 端末の同意が有効なのに中継が断った：同意を取り直さず、アプリの更新を案内する
  consent: 'proplus.itinerary.error.update',
  offline: 'proplus.itinerary.error.offline',
  busy: 'proplus.itinerary.error.busy',
  rate_limited: 'proplus.itinerary.error.rateLimited',
  result_lost: 'proplus.itinerary.error.resultLost',
  not_read: 'proplus.itinerary.error.notRead',
  pro_plus: 'proplus.itinerary.error.proPlus',
  pending_link: 'proplus.itinerary.error.pendingLink',
  quota_short: 'proplus.itinerary.error.quotaShort',
  too_long: 'proplus.itinerary.error.tooLong',
  empty: 'proplus.itinerary.error.empty',
  no_items: 'proplus.itinerary.error.noItems',
  rejected: 'proplus.itinerary.error.rejected',
  temporary: 'proplus.itinerary.error.temporary',
  unavailable: 'proplus.itinerary.error.unavailable',
  unknown: 'proplus.itinerary.error.unknown',
};

export const ITINERARY_MARK_KEYS: Record<ItineraryMark, MessageKey> = {
  yearEstimated: 'proplus.itinerary.flag.yearEstimated',
  timeZoneCandidate: 'proplus.itinerary.flag.timeZoneCandidate',
  dateMissing: 'proplus.itinerary.flag.dateMissing',
  dateCheck: 'proplus.itinerary.flag.dateCheck',
  endCheck: 'proplus.itinerary.flag.endCheck',
  sourceUnverified: 'proplus.itinerary.flag.sourceUnverified',
  titleFromPlace: 'proplus.itinerary.flag.titleFromPlace',
  duplicate: 'proplus.itinerary.flag.duplicate',
  timeCheck: 'proplus.itinerary.flag.timeCheck',
};

export type ItineraryNoticeView = {
  key: MessageKey;
  params: Record<string, string | number>;
  /** もう一度押すボタン（送るのは利用者が押した時だけ） */
  retry: boolean;
  /** 「手で予定を足せます・地図のリンクは登録できます」の道 */
  manual: boolean;
  restore: boolean;
};

export function itineraryNoticeView(message: ItineraryMessage, quota: { remaining: number | null; periodEnd: string | null }): ItineraryNoticeView {
  let key = ITINERARY_NOTICE_KEYS[message.notice];
  const params: Record<string, string | number> = {};
  if (message.notice === 'result_lost') params.units = ITINERARY_TEXT_UNITS;
  if (message.notice === 'quota_short') {
    params.units = ITINERARY_TEXT_UNITS;
    const next = quota.periodEnd === null ? null : new Date(quota.periodEnd);
    if (next !== null && !Number.isNaN(next.getTime())) {
      key = 'proplus.itinerary.error.quotaShortDate';
      params.month = next.getMonth() + 1;
      params.day = next.getDate();
    }
  }
  if (message.notice === 'too_long') {
    // 中継が断った時は字数が無い
    if (message.chars !== undefined && message.maxChars !== undefined && message.issues?.includes('tooManyChars')) {
      params.count = message.chars;
      params.max = message.maxChars;
    } else if (message.issues?.includes('tooManyLines')) {
      key = 'proplus.itinerary.error.tooManyLines';
      params.max = ITINERARY_LIMITS.maxLines;
    } else key = 'proplus.itinerary.error.tooLongServer';
  }
  return { key, params, retry: message.retry, manual: message.notice !== 'empty', restore: message.notice === 'pro_plus' };
}

// ─── 戻る時の確認 ─────────────────────────────────────────────────────────────

/** 下書きが 1 件も無く続きも無い時：読んだ文を欄へ戻してやり直す（短く分けられるように） */
export function restartItinerary(screen: ItineraryScreen): ItineraryScreen {
  if (screen.review === null || screen.review.drafts.length > 0) return screen;
  const first = screen.texts.t1;
  return { ...ITINERARY_SCREEN_EMPTY, held: first === undefined ? null : first.lines.join('\n') };
}

/**
 * 戻る時に確認するか（H-X50・§5-1 の 6）と、その文。読み取った下書きがあれば「読み取った内容は残りません」、
 * 入力だけなら今の「入力を破棄しますか？」。保存の途中は聞かない。`inputNeeds` は「貼り付けて追加」の欄の判断
 */
export function itineraryLeaveGuard(screen: ItineraryScreen, inputNeeds: boolean, busy: boolean, reading: boolean): { active: boolean; keys: { title: MessageKey; body: MessageKey } } {
  // 読み取りの途中：戻ると答えを受け取れず、使った回数が戻らない事がある
  if (reading) return { active: true, keys: { title: 'proplus.import.leave.title', body: 'proplus.itinerary.leaveReading' } };
  if (screen.review !== null) return { active: !busy, keys: { title: 'proplus.import.leave.title', body: 'proplus.import.leave.body' } };
  return { active: inputNeeds || (!busy && itineraryHasWork(screen)), keys: { title: 'proplus.import.discard.title', body: 'proplus.import.discard.body' } };
}
