/**
 * PP-09-B「貼り付けて追加」の画面（`app/proplus/import.tsx`）の判断（純粋関数。画面の部品・通信・ログを持たない）。設計書 pp09 §4-1・§7。
 * 保存の形と検査は `import-core.ts`、リンクの見分けは `map-link-core.ts`。ここは、状態の出し分け・貼った文の読み方・入力の直し方・押せるかを決める。
 */
import type { MessageKey, TypedTranslator } from '@/i18n';

import { resolveEventEdit, duplicateParams, eventDuplicate, eventSaveWarnings, type EventDraft, type EventEditInput, type EventEditState } from './events-screen-core';
import {
  canOfferAddMapUrl, importDraftProblems, importHasWork, linkFormDraft, nameCandidate, openLinkForm, placesWithSameLink,
  type ImportDraft, type ImportEntry, type LinkForm,
} from './import-core';
import { findMapLinks, hasHttpMapLink, openableMapUrl, type MapLink } from './map-link-core';
import type { Place } from './places-core';
import { nextPasteBurst, pasteNotice, type PasteBurst } from './places-screen-core';
import { isHttpsUrl } from './proplus-attachments-core';
import { isLive } from './proplus-v2-core';
import type { TripEvent } from './trip-events-core';

// ─── 経路の引数 ───────────────────────────────────────────────────────────────────

/** 入り口。固定の値 `map` だけが買い物マップ。ほか（無い・配列・別の文字）は全部スケジュール扱い（経路から中身は受けない） */
export function parseImportEntry(from: unknown): ImportEntry {
  return from === 'map' ? 'map' : 'schedule';
}

// ─── 画面の状態 ────────────────────────────────────────────────────────────────────

export type ImportEditState = EventEditState;

/** 旅行と権限と読み込みからの状態。予定の新規追加と同じ規則（終了した旅行・閲覧のみ・旅行なし・保存の結果が分からない） */
export function resolveImportEdit(i: Omit<EventEditInput, 'eventId' | 'events' | 'deleting'>): ImportEditState {
  return resolveEventEdit({ ...i, eventId: null, events: [], deleting: false });
}

export type ImportScreenView =
  | { kind: 'hidden' }
  /** `lock`：入力の途中で書けなくなった理由。null なら使える */
  | { kind: 'form'; editable: boolean; lock: Exclude<ImportEditState, { kind: 'hidden' | 'form' }> | null }
  | Exclude<ImportEditState, { kind: 'hidden' | 'form' }>;

/** 入力がある間は、書けなくなってもフォームを畳まない（入力を残し、触れない形にして理由を出す） */
export function importScreenView(state: ImportEditState, hasInput: boolean): ImportScreenView {
  if (state.kind === 'hidden') return state;
  if (state.kind === 'form') return { kind: 'form', editable: state.editable, lock: null };
  return hasInput ? { kind: 'form', editable: false, lock: state } : state;
}

// ─── 貼った文 ─────────────────────────────────────────────────────────────────────

export type PastedKind = 'empty' | 'none' | 'http' | 'one' | 'many';

export function analyzePasted(text: string): { kind: PastedKind; links: MapLink[] } {
  if (text.trim() === '') return { kind: 'empty', links: [] };
  const links = findMapLinks(text);
  if (links.length > 0) return { kind: links.length === 1 ? 'one' : 'many', links };
  return { kind: hasHttpMapLink(text) ? 'http' : 'none', links };
}

/** 手がかりを読むのは先頭のこの文字数まで */
const HINT_SCAN_MAX = 10_000;
/** 文の中の URL の塊（空白と全角の区切りまで） */
const URL_TOKEN = /https?:\/\/[^\s\u3000、。，「」『』【】（）]*/gi;
/** URL の始まり・塊の終わり（空白・`<>"`・かぎかっこ・区切りの記号の直後の次の URL） */
const URL_START_AT = /https?:\/\//gi;
const CHUNK_END = /[\s<>"「」『』]|[,;|)\]\u0080-\uffff](?=https?:\/\/)/i;
/** 頭に `http` の無い URL の行 */
const BARE_URL = /www\./i;
/** 文の前から外す物（区切りと閉じかっこ）・後ろから外す物（区切りと開きかっこ）。店名のかっこ（支店名・【公式】）は壊さない */
const LEAD_MARK = /[\s、。，,・;；|/\-:：)）\]】」』〉》>}]/;
const TAIL_MARK = /[\s、。，,・;；|/\-:：(（[【「『〈《<{]/;

/** 前後の区切りの記号を外した文から、名前にできる文を取る */
function hintText(segment: string): string | null {
  let start = 0;
  let end = segment.length;
  while (start < end && LEAD_MARK.test(segment[start])) start += 1;
  while (end > start && TAIL_MARK.test(segment[end - 1])) end -= 1;
  const body = segment.slice(start, end);
  return BARE_URL.test(body) ? null : nameCandidate(body);
}

/**
 * `chunk` の頭から、見分けたリンク `url` になる最も短い長さ（これより後ろは URL ではなく文）。
 * 合う・合わないは単調でない（短縮の形は、後ろに日本語がある時だけ残った `(`・`&` などを外すので、`…x1` は合う・`…x1(` は合わない・`…x1(そ` は合う）。
 * 二分探索が伸び過ぎるので、見つけた所の 3 字前までに合う所があれば下げる（記号が 2 つ続く所まで。3 つ以上は保証しない。先頭からの総当たりは遅いのでしない）
 */
function linkLength(chunk: string, url: string): number {
  let low = 1;
  let high = chunk.length;
  const matches = (length: number) => findMapLinks(chunk.slice(0, length))[0]?.url === url;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (matches(mid)) high = mid;
    else low = mid + 1;
  }
  let shortest = low;
  for (let length = low - 1; length > 0 && length >= shortest - 3; length -= 1) {
    if (matches(length)) shortest = length;
  }
  return shortest;
}

/** 行の中の URL：始まり・終わりと、地図のリンクなら値。見分けたリンクの中の `https://` は数えない */
function lineUrls(line: string): { start: number; end: number; link: string | null }[] {
  const out: { start: number; end: number; link: string | null }[] = [];
  let end = 0;
  for (const m of line.matchAll(URL_START_AT)) {
    if (m.index < end) continue;
    const rest = line.slice(m.index);
    const stop = rest.search(CHUNK_END);
    // 区切りの記号の直後で切る時は、その記号も塊に入れる
    const chunk = stop === -1 ? rest : rest.slice(0, /[\s<>"「」『』]/.test(rest[stop]) ? stop : stop + 1);
    const link = findMapLinks(chunk)[0]?.url ?? null;
    end = m.index + (link === null ? chunk.length : linkLength(chunk, link));
    out.push({ start: m.index, end, link });
  }
  return out;
}

/**
 * リンクごとの手がかり。**迷う時は出さない**。
 * - 手がかりは、そのリンクの前の文だけ。同じ行に複数ある時は、前のリンクの終わりからそのリンクまで
 * - 地図でない URL が挟まったら、溜めた文を捨てる（どの店の文か分からない）
 * - 最初のリンクの前に文が無い並びは、後ろの文がどのリンクの物か分からないので、全部出さない
 * - リンクが複数で、最後のリンクより後ろに文がある並びも、全部出さない（見出し＋「リンクが先」の並びかもしれない）
 */
function linkHints(pasted: string): Map<string, string | null> {
  const hints = new Map<string, string | null>();
  let pending: string | null = null;
  let firstHint: string | null | undefined;
  let trailing = false;
  for (const line of pasted.slice(0, HINT_SCAN_MAX).split(/\r\n|\r|\n|\u2028|\u2029/)) {
    const urls = lineUrls(line);
    if (urls.length === 0) {
      if (BARE_URL.test(line)) pending = null;
      else pending ??= hintText(line);
      trailing ||= hintText(line) !== null;
      continue;
    }
    let from = 0;
    for (const { start, end, link } of urls) {
      const segment = line.slice(from, start);
      if (link !== null) {
        const hint = BARE_URL.test(segment) ? null : hintText(segment) ?? (from === 0 ? pending : null);
        if (firstHint === undefined) firstHint = hint;
        if (!hints.has(link)) hints.set(link, hint);
        trailing = false;
      }
      pending = null;
      from = end;
    }
    trailing ||= hintText(line.slice(from)) !== null;
  }
  return firstHint && !(hints.size > 1 && trailing) ? hints : new Map();
}

/** 選ぶための一覧。URL の中の文字は出さない */
export function linkChoices(pasted: string): { number: number; url: string; app: MapLink['app']; hint: string | null }[] {
  const hints = linkHints(pasted);
  return findMapLinks(pasted).map((l, i) => ({ number: i + 1, url: l.url, app: l.app, hint: hints.get(l.url) ?? null }));
}

/** 名前に使う候補＝選んだリンクの手がかり */
export function importNameCandidate(pasted: string, url: string | null): string | null {
  return url === null ? null : linkHints(pasted).get(url) ?? null;
}

// ─── 画面の入力 ───────────────────────────────────────────────────────────────────

export type ImportScreenDraft = {
  /** 入力欄の文字（まだ取り込んでいない） */
  text: string;
  /** リンクを取り込んだ文 */
  pasted: string;
  /** 選んでいるリンク。null＝無い・まだ選んでいない */
  url: string | null;
  /** 確認の欄の入力。一度できたら、貼り直しても捨てない */
  form: LinkForm | null;
  /** 入力欄の文を貼り終えた・欄を離れた（打っている間は案内を出さない） */
  settled: boolean;
  /** 「名前に使う」で入れた名前（手で直したら null）。別のリンクへ替えたら外す */
  chipName: string | null;
  /** 貼り付けボタンの直前の 1 回の押し */
  burst: PasteBurst | null;
  /** 貼った後の知らせ */
  notices: MessageKey[];
};

export const EMPTY_IMPORT_DRAFT: ImportScreenDraft = Object.freeze({ text: '', pasted: '', url: null, form: null, settled: false, chipName: null, burst: null, notices: [] });

export type ImportContext = { entry: ImportEntry; eventBase: EventDraft; tripId: number; places: readonly Place[] };

export type ImportPatch =
  | { kind: 'type'; text: string }
  /** 貼り付けボタン。`at`：受けた時刻 */
  | { kind: 'paste'; text: string; context: ImportContext | null; at: number }
  /** 入力欄を離れた */
  | { kind: 'commit'; context: ImportContext | null }
  | { kind: 'pick'; url: string; context: ImportContext | null }
  /** 「○○を名前に使う」 */
  | { kind: 'useName'; name: string }
  | { kind: 'form'; patch: Partial<Omit<LinkForm, 'link'>> };

/** 別のリンクへ替える。替えるのはリンクと場所の選びだけ（書いた物は残す）。同じリンクなら何も替えない */
export function relinkForm(form: LinkForm, link: MapLink, context: Pick<ImportContext, 'tripId' | 'places'>): LinkForm {
  if (form.link.url === link.url) return form;
  const same = placesWithSameLink(context.places, context.tripId, link.url)[0];
  return { ...form, link, placeChoice: same ? { kind: 'existing', placeId: same.id } : { kind: 'new' } };
}

function choose(d: ImportScreenDraft, link: MapLink, context: ImportContext): ImportScreenDraft {
  if (d.form === null) {
    return { ...d, url: link.url, form: openLinkForm({ link, entry: context.entry, eventBase: context.eventBase, tripId: context.tripId, places: context.places }) };
  }
  const form = relinkForm(d.form, link, context);
  // 前のリンクの候補から入れた名前は、別の店の名前になるので外す（手で打った名前は残す）
  const drop = form !== d.form && d.chipName !== null && form.name === d.chipName;
  return { ...d, url: link.url, form: drop ? { ...form, name: '' } : form, chipName: drop ? null : d.chipName };
}

/** 入力欄の文に出す案内。打っている間は出さない。添付が受ける URL があれば、添付へ保存できる事も知らせる（添付は旅行に付ける） */
export function importTextIssues(d: ImportScreenDraft): MessageKey[] {
  if (!d.settled) return [];
  const { kind } = analyzePasted(d.text);
  if (kind === 'http') return ['proplus.mapLink.http'];
  if (kind !== 'none') return [];
  return hasAttachableUrl(d.text) ? ['proplus.mapLink.none', 'proplus.import.toAttachment'] : ['proplus.mapLink.none'];
}

/** 添付の URL の検査（`isHttpsUrl`）を通る塊があるか */
function hasAttachableUrl(text: string): boolean {
  return (text.slice(0, HINT_SCAN_MAX).match(URL_TOKEN) ?? []).some((u) => isHttpsUrl(u));
}

function takeText(d: ImportScreenDraft, text: string, context: ImportContext | null): ImportScreenDraft {
  const { kind, links } = analyzePasted(text);
  if (kind === 'empty' || context === null) return d;
  // 見つからない文は入力欄に残して直せるようにする。欄に文字がある間は前のリンクの確認を出さず、空に戻せば戻る
  if (links.length === 0) return { ...d, text, settled: true };
  const taken = { ...d, text: '', pasted: text, settled: true };
  // 同じリンクだけの項目が後から来ても、店名のある先の文を残す
  if (links.length === 1 && d.url === links[0].url && importNameCandidate(text, links[0].url) === null) return { ...d, text: '' };
  if (links.length === 1) return choose(taken, links[0], context);
  const kept = links.find((l) => l.url === d.form?.link.url);
  return kept ? choose(taken, kept, context) : { ...taken, url: null };
}

/** 今のリンクの印（複数から選ぶ前は一覧そのもの）。何も取り込んでいなければ null */
function linkMark(d: ImportScreenDraft): string | null {
  return d.url ?? (d.pasted === '' ? null : 'list');
}

function takePaste(d: ImportScreenDraft, text: string, context: ImportContext | null, at: number): ImportScreenDraft {
  const { kind, links } = analyzePasted(text);
  if (kind === 'empty' || context === null) return d;
  // リンクの無い文を貼る時、欄に打ったままのリンクは先に取り込む（消さない）
  const base = links.length === 0 && analyzePasted(d.text).links.length > 0 ? takeText(d, d.text, context) : d;
  // 押す前のリンクがあればそれと比べる（打ったリンクを取り込んで替わった時は「替えた」）
  const before = linkMark(d);
  const current = before ?? linkMark(base);
  const typedReplaced = before !== null && linkMark(base) !== before;
  // 前のリンクを残す時は、欄に残ったリンクの無い文字を消して、確認の欄を戻す
  const next = links.length === 0 && current !== null ? { ...base, text: '' } : takeText(base, text, context);
  const burst = nextPasteBurst(base.burst, at, current, links.length > 0 || typedReplaced, links.length === 0 && hasHttpMapLink(text));
  const now = linkMark(next);
  // 複数のリンクからまだ選んでいない間は「替えました」を出さない
  const note = now === 'list' && burst.got ? null : pasteNotice(burst, now);
  if (note === null) return { ...next, burst, notices: [] };
  const kept = note === 'proplus.mapLink.pasteKept';
  const extra: MessageKey[] = [];
  if (kept && burst.http) extra.push('proplus.mapLink.http');
  if (kept && hasAttachableUrl(text)) extra.push('proplus.import.toAttachment');
  return { ...next, burst, notices: [note, ...extra] };
}

function takeTyped(d: ImportScreenDraft, context: ImportContext | null): ImportScreenDraft {
  const next = takeText(d, d.text, context);
  if (next === d) return d;
  const from = linkMark(d);
  const replaced = next.text === '' && from !== null && linkMark(next) !== from && linkMark(next) !== 'list';
  return { ...next, notices: replaced ? ['proplus.mapLink.replaced'] : [] };
}

/** 下書きを変える。触れない時は変えない */
export function applyImportPatch(d: ImportScreenDraft, patch: ImportPatch, editable: boolean): ImportScreenDraft {
  if (!editable) return d;
  switch (patch.kind) {
    case 'type':
      return { ...d, text: patch.text, settled: false, notices: [] };
    case 'paste':
      return takePaste(d, patch.text, patch.context, patch.at);
    case 'commit':
      return takeTyped(d, patch.context);
    case 'pick': {
      const link = analyzePasted(d.pasted).links.find((l) => l.url === patch.url);
      return link && patch.context ? { ...choose(d, link, patch.context), notices: [] } : d;
    }
    case 'useName':
      return d.form === null ? d : { ...d, form: { ...d.form, name: patch.name }, chipName: patch.name };
    case 'form':
      return d.form === null ? d : { ...d, form: { ...d.form, ...patch.patch }, chipName: patch.patch.name === undefined ? d.chipName : null };
  }
}

export function importHasInput(d: ImportScreenDraft): boolean {
  return d.text.trim() !== '' || d.pasted !== '';
}

/** 戻る時に確認するか（H-X50）。保存の途中と、保存できて自分で戻る時（どちらも `busy` のまま）は確認しない */
export function importLeaveNeedsConfirm(d: ImportScreenDraft, busy: boolean): boolean {
  return !busy && importHasInput(d);
}

/** 確認の欄を出す入力（選んだリンクがあり、入力欄に取り込んでいない文が無い） */
export function importActiveForm(d: ImportScreenDraft): LinkForm | null {
  return d.url !== null && d.text.trim() === '' && d.form?.link.url === d.url ? d.form : null;
}

// ─── 場所の選び ───────────────────────────────────────────────────────────────────

export type ImportPlaceView = {
  /** 「今ある場所を使う／新しく作る」を出すか。今ある場所を選んでいる間は、候補が無くなっても出す */
  show: boolean;
  /** 「今ある場所を使う」で選ぶ場所（選んでいる場所 → 同じリンクの最初の場所）。無ければ null */
  existing: Place | null;
  /** 選んでいる今ある場所についての理由（消えた・別のリンクに替わった） */
  issue: MessageKey | null;
};

export function importPlaceView(form: LinkForm, places: readonly Place[], tripId: number, busy = false): ImportPlaceView {
  // 保存中は、今足した場所を「同じリンクの場所」と出さない
  if (busy) return { show: false, existing: null, issue: null };
  const same = placesWithSameLink(places, tripId, form.link.url);
  const choice = form.placeChoice;
  if (choice.kind === 'new') return { show: same.length > 0, existing: same[0] ?? null, issue: null };
  const chosen = places.find((p) => p.id === choice.placeId && isLive(p) && p.tripId === tripId);
  if (!chosen) return { show: true, existing: same[0] ?? null, issue: 'proplus.error.placeNotFound' };
  const replaced = !canOfferAddMapUrl(chosen) && openableMapUrl(chosen) !== form.link.url;
  return { show: true, existing: chosen, issue: replaced ? 'proplus.mapLink.kept' : null };
}

// ─── 押した時 ─────────────────────────────────────────────────────────────────────

export type ImportSubmit = {
  drafts: ImportDraft[];
  /** 保存できない理由（あれば保存しない） */
  errors: string[];
  /** 旅行の期間の外などの知らせ（保存はできる） */
  warnings: string[];
  /** 同じ予定（あれば「追加しますか？」を聞く） */
  duplicate: { title: string; start: string } | null;
  /** 保存しても何も変わらない時の理由（ボタンを押せなくする）。場所の理由が出ている時は null（二重に出さない） */
  nothingKey: MessageKey | null;
  hasWork: boolean;
};

/** 今の場所の一覧から下書きを作り直して調べる（古い下書きを持ち回らない） */
export function importSubmit(args: {
  form: LinkForm; tripId: number; places: readonly Place[]; events: readonly TripEvent[];
  tripRange: { startDate: string | null; endDate: string | null } | undefined; t: TypedTranslator;
}): ImportSubmit {
  const { form, tripId, places, events, tripRange, t } = args;
  const draft = linkFormDraft(form, { key: 'link', places });
  const drafts = [draft];
  const problems = importDraftProblems({ draft, otherDrafts: drafts, tripId, events, tripRange, t });
  // 題が名前に付いて行く間に名前が空なら、直すのは名前だけなので、題の誤りは重ねない
  const followsEmptyName = draft.place.mode === 'new' && form.title === null && form.name.trim() === '';
  // 貼り付けの画面には終日のスイッチが無く、時刻を空にすれば終日になるので、案内の文を替える
  const errors = (followsEmptyName ? problems.errors.filter((e) => e !== t('proplus.event.error.titleRequired')) : problems.errors)
    .map((e) => (e === t('proplus.event.error.endTimeRequiredSwitch') ? t('proplus.event.error.endTimeRequired') : e));
  const event = draft.event;
  const dup = event === null ? null : eventDuplicate({ draft: event, tripId, events, eventId: null });
  const hasWork = importHasWork(drafts);
  const placeIssue = importPlaceView(form, places, tripId).issue;
  return {
    drafts,
    errors,
    warnings: event === null ? [] : eventSaveWarnings({ draft: event, tripId, tripRange, t }),
    duplicate: dup === null ? null : duplicateParams(dup),
    nothingKey: !hasWork && placeIssue === null ? 'proplus.import.alreadySaved' : null,
    hasWork,
  };
}

/** `blocked`：選んだ今ある場所が消えた・別のリンクに替わった（このまま押すと失敗する） */
export function importControls(a: { editable: boolean; busy: boolean; hasWork: boolean; blocked: boolean }): { fieldsEditable: boolean; saveEnabled: boolean } {
  return { fieldsEditable: a.editable, saveEnabled: a.editable && !a.busy && a.hasWork && !a.blocked };
}
