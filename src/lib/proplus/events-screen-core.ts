/**
 * PP-02 予定の編集の画面（`app/proplus/event-edit.tsx`）の純粋関数（React・expo・辞書の値に依らない。`node --test` で検証）。
 * メモ・リマインダー・添付の編集の画面（`notes-screen-core.ts` など）と同じ「操作の流れ」の型（`useApplyFlow`）に乗せるための、状態の決め・下書き・入力の組み立て。
 *
 * 今までの画面（`apply` を直接呼ぶ）からの変更点は2つだけ：
 * - **消えた id（削除済み・古い検索結果）を開くと `notFound`**（今までは「使用中の旅行への追加フォーム」になっていた）
 * - 追加は**開いた時の旅行**へ保存する（途中で使用中の旅行が変わっても、別の旅行へ保存しない）。他の旅行の予定を id で直接開いた時は、その旅行の名前を出す
 * H-X25 5-B（B2b）：追加の旅行は、経路の引数 `tripId` で開いた旅行（終了した旅行でもよい）が先。その旅行の行が見つからない（形が違う・消えた・読めない）時は `tripNotFound`
 * （使用中の旅行へ落とさない）。新しい予定の既定の日・旅行の期間の外の警告は、**フォームの旅行の行**（`eventFormTrip`）から出す（使用中の旅行の行ではなく）
 * 予定の保存・削除・値（`trip-events-core`・engine・保存の形）は今までと同じ。入力の組み立て（`eventFormInput`）は、H-X56 で終了日と終了のタイムゾーンを足した（どちらも空なら今までの画面の式と同じ結果）
 * （`events-screen-core.test.mjs` が、昔の式を写して同じ結果になることを確かめる）。
 */
import type { MessageKey, TypedTranslator } from '@/i18n';

import { resolveEditGate, type EditWriteNotice } from './edit-screen-common-core';
import { OPENED_TRIP_IDLE, ROUTE_TRIP_NONE, type OpenedTripGate, type OpenedTripLoad, type RouteTripId } from './opened-trip-core';
import type { ProPlusAccess } from './proplus-access-core';
import { zoneCandidates } from './itinerary-zone-core';
import { isLive, type ProPlusBlockedReason, type ProPlusLoadStatus } from './proplus-v2-core';
import type { Place } from './places-core';
import {
  eventRange, findDuplicate, googleCalendarUrl, hasUsableEnd, parseLocal, previousZoneChoices, toCalendarPayload, validateEventInput,
  type CalendarPayload, type EventInput, type EventKind, type TripEvent,
} from './trip-events-core';

export { zoneCandidates };

// ─── 画面の状態 ────────────────────────────────────────────────────────────────────

export type EventEditState =
  | { kind: 'hidden' } | { kind: 'loading' } | { kind: 'blocked'; reason: ProPlusBlockedReason } | { kind: 'upsell' }
  /** 追加は旅行が要る（使用中の旅行が無い）。旅行を選ぶ案内を出す */
  | { kind: 'noTrip' }
  /** 追加の旅行（経路の引数 `tripId` で開いた旅行）が見つからない（形が違う・消えた・読めない。H-X25 5-B）。`noTrip` とは別。使用中の旅行へ落とさない */
  | { kind: 'tripNotFound' }
  /** `id` を渡した時に予定が無い（削除された・別の端末で消えた）。空の追加フォームにしない */
  | { kind: 'notFound' }
  /** 見るだけの利用者が追加の画面を直接開いた（ディープリンク）。**旅行の有無より先に判定する**。フォームを出さず、閲覧のみの案内だけ */
  | { kind: 'denied' }
  /** 書ける人が追加の画面を開いたが、保存の結果が分からない間は書き込みが止まっている。入力欄の無い空のフォームを出さず、理由の案内だけ */
  | { kind: 'writeBlocked'; notice: EditWriteNotice }
  /** `tripId`：追加は開いた時の旅行・編集はその予定自身の旅行 */
  | { kind: 'form'; mode: 'create' | 'edit'; tripId: number; editable: boolean; notice: EditWriteNotice | null };

export type EventEditInput = {
  access: ProPlusAccess;
  loadStatus: ProPlusLoadStatus;
  deleteIncomplete: boolean;
  saveUnknown: boolean;
  /** 開いた時に固定した旅行（`settleOpenedPin` の結果。経路の旅行が先・使用中の旅行を直接渡さない） */
  tripId: number | null;
  /**
   * 経路で開いた追加先の旅行の行を読み終えたか（H-X25 5-B。`openedTripView().gate`）。**追加の時だけ**見る（編集はその予定自身の旅行を使う）。
   * 型は必須（画面が渡し忘れない）。値が無い（試験など）時は `ready` と同じ（経路で旅行を開いていない：今まで通り）
   */
  openedGate: OpenedTripGate;
  eventId: string | null;
  events: readonly TripEvent[];
  /** この予定の削除を保存している最中。保存の途中で予定は一度「無い」状態になるので、削除済みの行も同じ予定として扱い、フォームを保つ（失敗した時の理由が消えない） */
  deleting: boolean;
  /** 追加の画面で、もう何か入力した（途中で契約が切れても、フォームを畳まない） */
  keepDraft?: boolean;
};

export function resolveEventEdit(i: EventEditInput): EventEditState {
  const gate = resolveEditGate('event', i);
  // 追加の途中で書けなくなった（契約が切れた・確かめ直し）：入力のあるフォームは、書けない形で残す（契約が戻れば続けて書ける）
  const noWrite = gate.kind === 'upsell' || (gate.kind === 'open' && !gate.canWrite);
  if (i.eventId === null && i.keepDraft === true && noWrite && i.tripId !== null) return { kind: 'form', mode: 'create', tripId: i.tripId, editable: false, notice: null };
  if (gate.kind !== 'open') return gate;
  if (i.eventId === null) {
    if (!gate.canWrite) return { kind: 'denied' };
    if (gate.notice !== null) return { kind: 'writeBlocked', notice: gate.notice };
    // 経路で開いた旅行の行を読んでいる間・見つからない旅行は、使用中の旅行が無い案内（noTrip）より先（形が違う引数は旅行なし〈null〉で来る）
    if (i.openedGate === 'loading') return { kind: 'loading' };
    if (i.openedGate === 'missing') return { kind: 'tripNotFound' };
    if (i.tripId === null) return { kind: 'noTrip' };
    return { kind: 'form', mode: 'create', tripId: i.tripId, editable: true, notice: null };
  }
  // 編集：その予定自身の旅行を使う（使用中の旅行が未選択でも開ける）。保存の結果が分からない間は、フォームを残して書けない・理由を出す
  const cur = i.events.find((e) => e.id === i.eventId && (isLive(e) || i.deleting));
  if (!cur) return { kind: 'notFound' };
  return { kind: 'form', mode: 'edit', tripId: cur.tripId, editable: gate.editable, notice: gate.notice };
}

// ─── 下書き ───────────────────────────────────────────────────────────────────────

export type EventDraft = {
  title: string; kind: EventKind; allDay: boolean; date: string; time: string; endTime: string; tz: string; placeId: string | null; memo: string;
  /** 終了日（空＝開始と同じ日。H-X56） */
  endDate: string;
  /** 終了のタイムゾーン（空＝開始と同じ） */
  endsTz: string;
};

/** 旅行の期間（日付の初期値・期間の外の警告だけに使う。旅行の選び直し・通貨には触れない）。使用中の旅行の行も、開いている旅行の行（`OpenedTripRow`）もこの形 */
export type TripDates = { started_at?: string | null; ended_at?: string | null };

/** フォームの旅行の行：id と期間 */
export type EventFormTrip = TripDates & { id: number };

/**
 * **フォームの旅行の行**（H-X25 5-B）：予定の旅行（`formTripId`＝追加は開いた旅行・編集はその予定自身の旅行）の期間を出す行。
 * 順は 使用中の旅行の行（id が同じなら。経路が使用中と同じ旅行の時は行を待たない）→ 読んだ経路の旅行の行（`loaded`。読み終えていて id が同じ時だけ）→
 * 予定自身の旅行を読んだ行（`also`。`eventFormTripRoute` の経路で読む。読み終えていて id が同じ時だけ。省くと読まない）→ 無ければ null。
 * 経路が無く、`also` を渡さない利用は今まで通り：使用中の旅行の予定なら使用中の旅行の行・別の旅行の予定を id で開いた時は行なし（期間は出さない）
 */
export function eventFormTrip(args: {
  formTripId: number; activeTrip: EventFormTrip | null; loaded: OpenedTripLoad; also?: OpenedTripLoad;
}): EventFormTrip | null {
  if (args.activeTrip !== null && args.activeTrip.id === args.formTripId) return args.activeTrip;
  for (const load of [args.loaded, args.also ?? OPENED_TRIP_IDLE]) {
    const row = load.status === 'ready' ? load.trip : null;
    if (row !== null && row.id === args.formTripId) return { id: row.id, started_at: row.started_at, ended_at: row.ended_at };
  }
  return null;
}

/**
 * フォームの旅行の行をもう1回読む経路（H-X25 5-B の通しの独立監査 中-2）。使用中の旅行の行・経路の旅行の行がフォームの旅行と合う時は、行はもうあるので読まない（`none`）。
 * 合わない時（終了した旅行の予定を `{ id }` だけで開いた時など。経路の引数が無く、使用中の旅行とも違う）は、**予定自身の旅行**を読む（読むだけ。`useOpenedTrip`）。
 * 読んだ行は `eventFormTrip` の `also` へ渡す（新しい予定の既定の日ではなく、旅行の期間の外の警告を出すのに要る）。追加の時は、親が経路の旅行を読み終えてから
 * フォームを出すので、フォームの旅行の行は最初から揃っていて、ここは `none`
 */
export function eventFormTripRoute(args: { formTripId: number; activeTrip: EventFormTrip | null; loaded: OpenedTripLoad }): RouteTripId {
  return eventFormTrip(args) !== null ? ROUTE_TRIP_NONE : { kind: 'id', id: args.formTripId };
}

const DATE_PARAM = /^\d{4}-\d{2}-\d{2}$/;

/** カレンダーで選んだ日から「予定を追加」した時の日付（`date`）。新しい予定だけ・`YYYY-MM-DD` の形の時だけ使う */
export function parseEventDateParam(dateParam: string | undefined, eventId: string | null): string | null {
  return eventId === null && dateParam && DATE_PARAM.test(dateParam) ? dateParam : null;
}

/** 端末の今日（現地の日付 `YYYY-MM-DD`）。時計は渡す */
export function todayLocalDate(now: Date): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

/** この旅行の生きている予定のうち、最後に登録したもののタイムゾーン（無ければ undefined）。新しい予定のタイムゾーンの初期値 */
export function eventLastTz(events: readonly TripEvent[], tripId: number | null): string | undefined {
  return events.filter((e) => e.tripId === tripId && isLive(e)).at(-1)?.tz;
}

/**
 * タイムゾーンの欄の「前の予定」のチップの候補（`eventLastTz` と同じ予定の、開始と終了の時刻帯。H-X56）。
 * **欄の初期値は `eventLastTz` のまま**（到着地は候補に足すだけ）
 */
export function eventPreviousZones(events: readonly TripEvent[], tripId: number | null, deviceTz: string): string[] {
  return previousZoneChoices(events.filter((x) => x.tripId === tripId && isLive(x)).at(-1) ?? null, deviceTz);
}

/** 生きている予定（無ければ null） */
export function liveEventById(events: readonly TripEvent[], eventId: string | null): TripEvent | null {
  return eventId === null ? null : events.find((e) => e.id === eventId && isLive(e)) ?? null;
}

/**
 * フォームを開いた時の下書き。編集はその予定の値、追加は初期値（日付：カレンダーで選んだ日 → **フォームの旅行の開始日**〈開いている旅行。使用中の旅行とは限らない〉→ 今日。
 * タイムゾーン：この旅行の最後の予定 → 端末。終了した旅行も同じ）。**開いた後は、予定の有無に依らず下書きを保つ**（削除の保存の間に一度「無い」状態になる）
 */
export function openEventDraft(args: {
  event: TripEvent | null; dateParam: string | undefined; formTrip: TripDates | null; lastTz: string | undefined; deviceTz: string; today: string;
}): EventDraft {
  const cur = args.event;
  const initialDate = parseEventDateParam(args.dateParam, cur === null ? null : cur.id);
  // 終わりの日は、始まりの日と違う時だけ欄に出す（保存で始まりの日に付け直して捨てないように、ここで保つ）
  const endDate = cur?.endsLocal?.slice(0, 10) ?? '';
  return {
    title: typeof cur?.title === 'string' ? cur.title : '',
    kind: cur?.kind ?? 'sightseeing',
    allDay: cur?.allDay ?? false,
    date: cur?.startsLocal.slice(0, 10) ?? initialDate ?? args.formTrip?.started_at?.slice(0, 10) ?? args.today,
    time: cur && !cur.allDay ? cur.startsLocal.slice(11, 16) : '10:00',
    endTime: cur?.endsLocal && !cur.allDay ? cur.endsLocal.slice(11, 16) : '',
    tz: cur?.tz ?? args.lastTz ?? args.deviceTz,
    placeId: cur?.placeId ?? null,
    memo: cur?.memo ?? '',
    endDate: cur && endDate !== cur.startsLocal.slice(0, 10) ? endDate : '',
    endsTz: cur?.endsLocal && !cur.allDay ? cur.endsTz ?? '' : '',
  };
}

/** 下書きが同じか（追加の画面で「何も打っていない」かを比べる） */
export function sameEventDraft(a: EventDraft, b: EventDraft): boolean {
  return (Object.keys(a) as (keyof EventDraft)[]).every((k) => a[k] === b[k]);
}

/** 下書きを変える（入力・スイッチ・チップは全部これを通る）。**触れない時は変えない**（見るだけで、どこかの部品から値が変わらないように） */
export function applyEventDraftPatch(draft: EventDraft, patch: Partial<EventDraft>, fieldsEditable: boolean): EventDraft {
  return fieldsEditable ? { ...draft, ...patch } : draft;
}

// ─── 入力の組み立て ──────────────────────────────────────────────────────────────

/**
 * 保存する入力。日付と時刻と tz の前後の空白は除く。終日は日付だけ（終了日があれば終わりにする）。
 * 時刻ありの終わりは「終了日（空なら開始の日）＋終了の時刻」。終了日か終了のタイムゾーンがあるのに終了の時刻が空なら `日付T` を渡し、検査で理由を出す（黙って捨てない）
 */
export function eventFormInput(draft: EventDraft, tripId: number): EventInput {
  const date = draft.date.trim();
  const endDate = draft.endDate.trim();
  const startsLocal = draft.allDay ? date : `${date}T${draft.time.trim()}`;
  const endTime = draft.endTime.trim();
  const endsTz = draft.allDay ? null : draft.endsTz.trim() || null;
  let endsLocal: string | null;
  if (draft.allDay) endsLocal = endDate || null;
  else endsLocal = endTime || endDate || endsTz !== null ? `${endDate || date}T${endTime}` : null;
  return {
    tripId, kind: draft.kind, title: draft.title, startsLocal, endsLocal, tz: draft.tz.trim(), endsTz, allDay: draft.allDay, placeId: draft.placeId, memo: draft.memo,
  };
}

/**
 * 旅行の期間（`YYYY-MM-DD`）。**予定の旅行と同じ旅行の行の時だけ**（別の旅行の期間で警告を出さない）。
 * `activeTrip`：期間を出す旅行の行。予定の画面は**フォームの旅行の行**（`eventFormTrip`。使用中の旅行とは限らない）を渡し、旅行の一覧の画面は使用中の旅行の行を渡す
 */
export function eventTripRange(args: {
  formTripId: number; activeTrip: EventFormTrip | null;
}): { startDate: string | null; endDate: string | null } | undefined {
  const trip = args.activeTrip;
  return trip && trip.id === args.formTripId
    ? { startDate: trip.started_at?.slice(0, 10) ?? null, endDate: trip.ended_at?.slice(0, 10) ?? null }
    : undefined;
}

/** 同じ旅行・同じ開始・同じタイトル（表記ゆれを除く）の別の予定。保存の前の確認に使う（編集中の予定自身は除く） */
export function eventDuplicate(args: { draft: EventDraft; tripId: number; events: readonly TripEvent[]; eventId: string | null }): TripEvent | null {
  return findDuplicate([...args.events], eventFormInput(args.draft, args.tripId), args.eventId ?? undefined);
}

/** 重複の確認の文の値（開始は `T` を空白にして出す） */
export function duplicateParams(dup: Pick<TripEvent, 'title' | 'startsLocal'>): { title: string; start: string } {
  return { title: dup.title ?? '', start: dup.startsLocal.replace('T', ' ') };
}

/**
 * 保存した後に出す警告（旅行の期間の外）。`flow.run` は結果を返さないので、保存の前に、保存と同じ検査（`validateEventInput`）で求める
 * （保存の core が返す `warnings` と同じ）。入力に誤りがあれば空（誤りがあれば保存は失敗し、警告は出ない）
 */
export function eventSaveWarnings(args: {
  draft: EventDraft; tripId: number; tripRange: { startDate: string | null; endDate: string | null } | undefined; t: TypedTranslator;
}): string[] {
  const v = validateEventInput(eventFormInput(args.draft, args.tripId), args.t, args.tripRange);
  return v.ok ? v.warnings : [];
}

/**
 * 保存の前に時刻帯を 1 回確かめるか（H-X87）。出発の前に日本で入れると日本の時刻で保存され、リマインダーが現地の夜中に鳴る。
 * 聞くのは、時刻帯が「この端末」の既定のままの新しい予定（`deviceDefault`：開いた時に新規で、引き継ぐ前の予定が無い）で、利用者が欄にも札にも触っていない（`chosen` でない）時だけ。
 * 入力に誤りがある時は聞かない（先に保存の理由を出す）
 */
export function eventNeedsZoneCheck(args: {
  deviceDefault: boolean; chosen: boolean; draft: EventDraft; tripId: number; tripRange: { startDate: string | null; endDate: string | null } | undefined;
  deviceTz: string; t: TypedTranslator;
}): boolean {
  if (!args.deviceDefault || args.chosen || args.draft.tz.trim() !== args.deviceTz) return false;
  return validateEventInput(eventFormInput(args.draft, args.tripId), args.t, args.tripRange).ok;
}

/** 時刻帯の確かめの 1 枚（予定の画面と「貼り付けて追加」で同じ） */
export function eventZoneCheckAlert(args: { tz: string; t: TypedTranslator; onChoose: () => void; onKeep: () => void }): { title: string; body: string; buttons: { text: string; style?: 'cancel'; onPress: () => void }[] } {
  const { tz, t } = args;
  return {
    title: t('proplus.event.tzCheck.title'),
    body: t('proplus.event.tzCheck.body', { tz }),
    buttons: [
      { text: t('proplus.event.tzCheck.choose'), style: 'cancel', onPress: args.onChoose },
      { text: t('proplus.event.tzCheck.keep'), onPress: args.onKeep },
    ],
  };
}

// ─── 終わりの欄（H-X56） ──────────────────────────────────────────────────────────────

/** 終了のタイムゾーンの欄を出すか：時刻ありで、終了の時刻か終了のタイムゾーンに値がある時 */
export function showEndZone(draft: Pick<EventDraft, 'allDay' | 'endTime' | 'endsTz'>): boolean {
  return !draft.allDay && (draft.endTime.trim() !== '' || draft.endsTz.trim() !== '');
}

/**
 * 確かめの 1 行（長さ）。終了日か終了のタイムゾーンが入り、終わりが使え、**瞬間の長さが 0 以上の時だけ**（それ以外は null）。
 * 時刻ありは「長さ n時間m分」・終日は「n日間」
 */
export function eventLengthLine(draft: Pick<EventDraft, 'allDay' | 'date' | 'time' | 'endTime' | 'endDate' | 'tz' | 'endsTz'>, t: TypedTranslator): string | null {
  if (draft.endDate.trim() === '' && (draft.allDay || draft.endsTz.trim() === '')) return null;
  const input = eventFormInput({ ...draft, title: '', kind: 'other', placeId: null, memo: '' }, 0);
  const range = {
    startsLocal: input.startsLocal, endsLocal: input.endsLocal ?? null, allDay: draft.allDay, tz: input.tz,
    endsTz: input.endsTz === input.tz ? null : input.endsTz,
  };
  if (range.endsLocal === null || parseLocal(range.startsLocal, range.allDay) === null || !hasUsableEnd(range)) return null;
  if (range.allDay) {
    const count = (Date.parse(`${range.endsLocal}T00:00:00Z`) - Date.parse(`${range.startsLocal}T00:00:00Z`)) / 86_400_000 + 1;
    return t('proplus.event.length.days', { count });
  }
  const r = eventRange(range);
  if (r === null) return null;
  const minutes = Math.round((r.end.getTime() - r.start.getTime()) / 60_000);
  // 夏時間で無い時刻に始まる予定は `eventRange` が長さ 0 にする。違う時刻を入れたのに「0 分」とは出さない
  const collapsed = minutes === 0 && range.endsTz === null && range.endsLocal !== range.startsLocal;
  return minutes < 0 || collapsed ? null : t('proplus.event.length.time', { hours: Math.floor(minutes / 60), minutes: minutes % 60 });
}

// ─── 部品の出し分け ───────────────────────────────────────────────────────────────────

export type EventFormControls = {
  /** 入力欄・スイッチ・チップを触れるか（見るだけ・保存の結果が分からない間は触れない） */
  fieldsEditable: boolean;
  /** 時刻の欄を出すか（終日でない時） */
  showTimes: boolean;
  showSave: boolean;
  /** 保存の押せる・押せない：書ける・保存中でない（入力の誤りは、押した後に理由を出す＝今までと同じ） */
  saveEnabled: boolean;
  /** 保存ボタンの名前：編集は「保存」、追加は「追加」 */
  saveLabel: MessageKey;
  showDelete: boolean;
  deleteEnabled: boolean;
  /** 端末カレンダー・Google への追加は、編集の画面で出す（書けない人にも出す：今までと同じ。片方向のコピーで、このアプリのデータは変えない） */
  showCalendar: boolean;
};

export function eventFormControls(a: { mode: 'create' | 'edit'; editable: boolean; busy: boolean; draft: Pick<EventDraft, 'allDay'> }): EventFormControls {
  return {
    fieldsEditable: a.editable,
    showTimes: !a.draft.allDay,
    showSave: a.editable,
    saveEnabled: a.editable && !a.busy,
    saveLabel: a.mode === 'edit' ? 'common.save' : 'proplus.ui.add',
    showDelete: a.mode === 'edit' && a.editable,
    deleteEnabled: !a.busy,
    showCalendar: a.mode === 'edit',
  };
}

/** 場所のチップ：この旅行の生きている場所と、今選んでいる場所（別の旅行の場所を選んでいても、選びを見せる） */
export function eventPlaceChoices(places: readonly Place[], tripId: number, selectedPlaceId: string | null): Place[] {
  return places.filter((p) => isLive(p) && (p.tripId === tripId || p.id === selectedPlaceId));
}

/** 場所の名前（無ければ null。カレンダーの場所の欄に使う） */
export function eventPlaceName(places: readonly Place[], placeId: string | null): string | null {
  return placeId ? places.find((p) => p.id === placeId)?.name ?? null : null;
}

// ─── 端末カレンダー・Google カレンダーへの追加（片方向のコピー。このアプリのデータは変えない） ──────────────────────

/** 追加する内容（予定が無い・日時を読めない時は null）。`payload`：端末のカレンダー・`googleUrl`：Google カレンダーの作成画面 */
export function eventCalendarRequest(args: {
  eventId: string | null; events: readonly TripEvent[]; places: readonly Place[]; t: TypedTranslator;
}): { payload: CalendarPayload | null; googleUrl: string | null } {
  const cur = liveEventById(args.events, args.eventId);
  if (!cur) return { payload: null, googleUrl: null };
  const placeName = eventPlaceName(args.places, cur.placeId);
  return { payload: toCalendarPayload(cur, placeName, args.t), googleUrl: googleCalendarUrl(cur, placeName) };
}

export type CalendarOutcomeStatus = 'saved' | 'canceled' | 'done' | 'denied' | 'unavailable' | 'error';

/** 端末のカレンダーへ追加した結果で出す案内（追加できた・取りやめた時は何も出さない＝null） */
export function calendarAlertFor(status: CalendarOutcomeStatus): { title: MessageKey; body: MessageKey } | null {
  if (status === 'denied') return { title: 'proplus.event.calendar.denied.title', body: 'proplus.event.calendar.denied.body' };
  if (status === 'unavailable' || status === 'error') return { title: 'proplus.event.calendar.failed.title', body: 'proplus.event.calendar.failed.body' };
  return null;
}

/** Google カレンダーを開けなかった時の案内の文（URL を作れなかった時も同じ） */
export const GOOGLE_CALENDAR_FAILED_KEY: MessageKey = 'proplus.event.google.failed';
