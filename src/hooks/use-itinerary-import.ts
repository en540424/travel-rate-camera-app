/**
 * PP-09-A 旅程の取り込みの、通信・同意・残り回数・冪等キーと画面の状態を結ぶ hook（設計書 pp09 §5）。
 * 判断は `lib/proplus/itinerary-screen-core.ts`・`itinerary-read-core.ts` の純粋関数にあり、ここは道具を渡すだけ。
 * - 保存の部品（apply・flow・store・`import-core` の値）を持たない。保存できる下書きは `pressAdd` が返すだけで、保存は画面が行う（§5-1）
 * - 送るのは利用者が押した時だけ（自動の再送はしない）。画面を離れた後に届いた答えは捨てる
 * - **同意の前は通信を 1 つもしない**（翻訳の画面と同じ。2026-11-25 検収 S4「利用者の ID を送るのは同意の後」）。同意の前の入口は、公開の門・書ける権利・対象の文だけで決める。
 *   残量と `services.itinerary`・地域の照会は同意の後（対象の文がある時に 1 回・読み取りを押した時）。使えないと分かっても、貼った文は残す
 * - 地域が 'unavailable' の間だけは、画面へ戻った時・前面へ戻った時・読み取りを押した時にも取り直す（対応する国へ移ったら、開き直さずに直る）
 * - 貼った文と結果はメモリにだけ持つ。端末に保存しない・ログに出さない
 */
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { DEV_PRO_PLUS_PREVIEW, PRO_PLUS_QA, SHOW_ITINERARY_IMPORT } from '@/config/feature-flags';
import { useOpenedTrip } from '@/hooks/use-opened-trip';
import { useAppLanguage, useT } from '@/i18n';
import { getAiGateway } from '@/lib/ai/ai-gateway-client';
import type { ItineraryExtractResult } from '@/lib/ai/ai-gateway-types';
import { hasAiItineraryConsent, saveAiItineraryConsent } from '@/lib/ai/ai-itinerary-consent';
import type { AiQuota, AiRegionStatus } from '@/lib/ai/ai-translation-core';
import { eventFormTrip, eventFormTripRoute, eventTripRange } from '@/lib/proplus/events-screen-core';
import type { importDraftProblems } from '@/lib/proplus/import-core';
import type { ItineraryContext } from '@/lib/proplus/itinerary-draft-core';
import { splitItineraryText } from '@/lib/proplus/itinerary-draft-core';
import {
  beginItineraryRead, buildItineraryRequest, finishItineraryRead, ITINERARY_READ_IDLE, itineraryEntrance, itineraryPreflight, judgeItineraryFailure,
  readItineraryResult, reusesItineraryKey,
} from '@/lib/proplus/itinerary-read-core';
import { createTapGate } from '@/lib/proplus/screen-flow-core';
import {
  closeItineraryConsent, ITINERARY_SCREEN_EMPTY, itineraryHasTakenLink, itineraryReadView, itineraryReviewView, itinerarySourceText, pressItineraryAdd, receiveItineraryAnswer,
  releaseItineraryText, routeItineraryInput, startItineraryRead, stopItineraryRead,
  type ItineraryForward, type ItineraryInput, type ItineraryMessage, type ItineraryScreen,
} from '@/lib/proplus/itinerary-screen-core';
import { ROUTE_TRIP_NONE, type OpenedTripLoad } from '@/lib/proplus/opened-trip-core';
import type { Place } from '@/lib/proplus/places-core';
import { newLocalId } from '@/lib/proplus/proplus-store-core';
import type { TripEvent } from '@/lib/proplus/trip-events-core';

/** 開発と検証用の Build は公開フラグが偽でも入口を出し得る。中継の `services.itinerary` はどの Build でも見る */
const GATE_OPEN = SHOW_ITINERARY_IMPORT || DEV_PRO_PLUS_PREVIEW || PRO_PLUS_QA;

type Quota = {
  /** 残量の照会に成功した（または、この中継では使えないと分かった） */
  loaded: boolean;
  service: boolean | undefined;
  region: AiRegionStatus | undefined;
  remaining: number | null;
  periodEnd: string | null;
  /** 照会に失敗した理由（押し直すまで入口を出せない） */
  failure: ItineraryMessage | null;
};

const QUOTA_UNKNOWN: Quota = { loaded: false, service: undefined, region: undefined, remaining: null, periodEnd: null, failure: null };

/** 照会の前（同意の前を含む）は公開の門だけで決める。照会の後は中継の答えも見る */
const entranceOf = (q: Quota) => itineraryEntrance({
  showFlag: SHOW_ITINERARY_IMPORT, devPreview: DEV_PRO_PLUS_PREVIEW, qa: PRO_PLUS_QA, service: q.loaded ? q.service : true, region: q.loaded ? q.region : 'available',
});

const merged = (q: Quota, next: Partial<AiQuota> | undefined): Quota => ({
  ...q,
  remaining: next?.textRemaining ?? q.remaining,
  periodEnd: next?.periodEnd ?? q.periodEnd,
});

export function useItineraryImport(args: {
  /** 書ける状態（権利が full・旅行と読み込みがそろっている） */
  writable: boolean;
  /** 保存の途中（読み取りを出さない・送らない） */
  saving: boolean;
  tripId: number | null;
  activeTrip: { id: number; started_at: string | null; ended_at: string | null } | null;
  openedLoad: OpenedTripLoad;
  /** 「貼り付けて追加」の欄にある文 */
  draft: { text: string; pasted: string; url: string | null };
  /** 「貼り付けて追加」の下書きへ渡す */
  forward: (input: NonNullable<ItineraryForward>) => void;
  events: readonly TripEvent[];
  places: readonly Place[];
  today: string;
  deviceTz: string;
  /** 保存の前の検査（画面が `importDraftProblems` を渡す。この hook は保存の部品を読み込まない） */
  check: typeof importDraftProblems;
}) {
  const { writable, saving, tripId, activeTrip, openedLoad, draft, forward, events, places, today, deviceTz, check } = args;
  const t = useT();
  const lang = useAppLanguage();
  const [screen, setScreen] = useState<ItineraryScreen>(ITINERARY_SCREEN_EMPTY);
  // 押した瞬間の判定と、後から届く答えは、再描画を待たずに最新の状態を使う（書くのは押した時・答えの中・受け箱の 1 件を画面が描画中に入れる `input` だけ）
  const screenRef = useRef(ITINERARY_SCREEN_EMPTY);
  const update = useCallback((next: (s: ItineraryScreen) => ItineraryScreen) => {
    screenRef.current = next(screenRef.current);
    setScreen(screenRef.current);
  }, []);
  const [quota, setQuota] = useState<Quota>(QUOTA_UNKNOWN);
  const quotaRef = useRef(QUOTA_UNKNOWN);
  function updateQuota(change: (q: Quota) => Quota) {
    quotaRef.current = change(quotaRef.current);
    setQuota(quotaRef.current);
  }
  const [reading, setReading] = useState(false);
  const readRef = useRef(ITINERARY_READ_IDLE);
  const busyRef = useRef(false);
  const askingRef = useRef<Promise<void> | null>(null);
  const [asking, setAsking] = useState(false);
  // 端末の同意の記録（null＝まだ読んでいない）。読むのは端末の中だけ
  const [consented, setConsented] = useState<boolean | null>(null);
  const consentAskedRef = useRef(false);
  const [retryTrip, setRetryTrip] = useState(false);
  const aliveRef = useRef(true);
  useEffect(() => {
    aliveRef.current = true;
    return () => { aliveRef.current = false; };
  }, []);

  // 旅行の日付は、開いた時の旅行の行から（途中で使用中の旅行が替わったら、その旅行の行を読み直す。読むだけ）
  const own = GATE_OPEN && tripId !== null;
  const reload = useOpenedTrip(own && !retryTrip ? eventFormTripRoute({ formTripId: tripId, activeTrip, loaded: openedLoad }) : ROUTE_TRIP_NONE);
  const formTrip = tripId === null ? null : eventFormTrip({ formTripId: tripId, activeTrip, loaded: openedLoad, also: reload });
  const range = tripId === null ? undefined : eventTripRange({ formTripId: tripId, activeTrip: formTrip });
  const startDate = range?.startDate ?? null;
  const endDate = range?.endDate ?? null;
  const tripReady = formTrip !== null;

  const ctx = useMemo<ItineraryContext>(() => {
    const tripRange = { startDate, endDate };
    const id = tripId ?? 0;
    return {
      tripId: id,
      events,
      places,
      trip: tripRange,
      today,
      problemsOf: (d, others) => check({ draft: d, otherDrafts: others, tripId: id, events, tripRange, t }),
    };
  }, [tripId, events, places, startDate, endDate, today, check, t]);
  // 答えが届いた時は、その時の予定と場所で下書きを作る
  const ctxRef = useRef(ctx);
  useEffect(() => { ctxRef.current = ctx; }, [ctx]);

  const open = GATE_OPEN && writable;
  // 送る直前に引き直す今の権利（`read` は押した時の描画の値を持ち続ける）
  const openRef = useRef(open);
  useEffect(() => { openRef.current = open; }, [open]);
  const entrance = entranceOf(quota);
  const active = open && entrance !== 'hidden';
  const source = open ? itinerarySourceText(screen, draft) : null;

  /** 中継への照会。利用者の記号を送るので、同意の後にだけ呼ぶ。`silent`＝「確認しています」を出さない（読み上げも増やさない） */
  function refreshQuota(silent = false): Promise<void> {
    if (askingRef.current !== null) return askingRef.current;
    updateQuota((q) => ({ ...q, failure: null }));
    if (!silent) setAsking(true);
    const asked = getAiGateway().getQuota().catch(() => ({ ok: false as const, code: 'offline' as const })).then((r) => {
      askingRef.current = null;
      if (!aliveRef.current) return;
      setAsking(false);
      if (r.ok) {
        // 使える地域へ戻ったら、前に出した地域の知らせは消す
        if (quotaRef.current.region === 'unavailable' && r.region?.itinerary !== 'unavailable') update((s) => (s.message?.notice === 'region' ? { ...s, message: null } : s));
        updateQuota((q) => merged({ ...q, loaded: true, service: r.services?.itinerary ?? false, region: r.region?.itinerary, failure: null }, r.quota));
      } else if (r.code === 'unconfigured') {
        updateQuota((q) => ({ ...q, loaded: true, service: false }));
      } else {
        const j = judgeItineraryFailure(r.code, undefined, false);
        updateQuota((q) => ({ ...q, failure: { notice: j.notice, retry: true, quota: 'unsaid' } }));
      }
    });
    askingRef.current = asked;
    return asked;
  }

  /** 地域で使えない間の、戻った時の取り直し（照会は利用者の記号を送るので、同意を読み直す。答えを待っていれば `refreshQuota` が同じ物を返す） */
  async function recheckRegion() {
    const blocked = () => aliveRef.current && openRef.current && quotaRef.current.region === 'unavailable';
    if (!blocked()) return;
    // 戻るたびの取り直しは、知らせを出さない
    if ((await hasAiItineraryConsent()) && blocked()) await refreshQuota(true);
  }
  const returnRef = useRef<() => Promise<void>>(async () => {});
  useEffect(() => { returnRef.current = recheckRegion; });
  useFocusEffect(useCallback(() => { void returnRef.current(); }, []));
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => { if (next === 'active') void returnRef.current(); });
    return () => sub.remove();
  }, []);

  /**
   * 利用者が「読み取る」を押していない所の照会（貼った後の 1 回・やり直し・答えの後の取り直し）。同意の記録を読み直し、
   * 画面がある・書ける・同意が在る時だけ。`first`＝待つ間にほかの道が照会していたら足さない
   */
  async function requery(first = false) {
    const agreed = await hasAiItineraryConsent();
    if (!aliveRef.current || !openRef.current) return;
    setConsented(agreed);
    // 同意が無ければ、前の照会の失敗の知らせは残さない（「もう一度」を押しても何も起きない形にしない）
    if (!agreed) updateQuota((q) => ({ ...q, failure: null }));
    if (agreed && !(first && (quotaRef.current.loaded || quotaRef.current.failure !== null))) await refreshQuota();
  }

  function handOver(next: { screen: ItineraryScreen; forward: ItineraryForward }) {
    update(() => next.screen);
    if (next.forward !== null) forward(next.forward);
  }

  const candidate = open && source !== null;
  useEffect(() => {
    if (!candidate || consentAskedRef.current) return;
    consentAskedRef.current = true;
    void hasAiItineraryConsent().then((ok) => { if (aliveRef.current) setConsented(ok); });
  }, [candidate]);
  // 同意の後、対象の文がある時に 1 回だけ照会する（打つたびには呼ばない。失敗した後は、利用者の「もう一度」で）
  const wantsQuota = candidate && consented === true && !quota.loaded;
  // この effect は描くたびに動くので、同意を読んでいる間は重ねない
  const firstQueryRef = useRef(false);
  useEffect(() => {
    if (!wantsQuota || quotaRef.current.failure !== null || firstQueryRef.current) return;
    firstQueryRef.current = true;
    void requery(true).finally(() => { firstQueryRef.current = false; });
  });

  // 「追加」の素早い二度押しで、止めた理由を読まないまま保存しない
  const addGate = useRef(createTapGate(Date.now));

  async function read() {
    if (busyRef.current || saving || !open || !tripReady) return;
    busyRef.current = true;
    setReading(true);
    try {
      const agreed = await hasAiItineraryConsent();
      if (!aliveRef.current) return;
      setConsented(agreed);
      if (agreed && (!quotaRef.current.loaded || quotaRef.current.region === 'unavailable')) {
        await refreshQuota();
        // 照会できなければ理由を出して止まる。使えないと分かった時の知らせは下の `entranceNotice`
        if (!aliveRef.current || !quotaRef.current.loaded) return;
      }
      const text = itinerarySourceText(screenRef.current, draft);
      if (text === null) return;
      const trip = { start: ctxRef.current.trip.startDate, end: ctxRef.current.trip.endDate };
      const request = buildItineraryRequest(splitItineraryText(text).lines, lang, trip);
      const pre = itineraryPreflight({
        entrance: entranceOf(quotaRef.current), sending: readRef.current.sending, text, remaining: quotaRef.current.remaining, consented: agreed,
        resend: reusesItineraryKey(readRef.current, request),
      });
      if (pre.action !== 'send') {
        update((s) => stopItineraryRead(s, pre));
        return;
      }
      // 同意・残量の照会を待つ間に失効していたら送らない（PX-05 A-6）。貼った文は残す
      if (!openRef.current) {
        update((s) => ({ ...s, consentOpen: false, message: { notice: 'pro_plus', retry: false, quota: 'unchanged' } }));
        return;
      }
      const begun = beginItineraryRead(readRef.current, request, newLocalId);
      if (begun === null) return;
      readRef.current = begun.state;
      update((s) => startItineraryRead(s, text));
      forward({ kind: 'type', text: '' });
      let result: ItineraryExtractResult | null = null;
      try {
        result = await getAiGateway().extractItinerary(request, begun.key);
      } catch {
        // 中継の口は例外を投げない作り。投げたら「届いたか分からない」として同じキーを残す
        result = null;
      }
      // 画面を離れた後の答えは捨てる（キーも画面と一緒に捨てる）
      if (!aliveRef.current) return;
      readRef.current = finishItineraryRead(readRef.current, result);
      const answer = result === null
        ? { ok: false as const, ...judgeItineraryFailure('offline', undefined, begun.state.lost) }
        : readItineraryResult(result, pre.lines.length, begun.state);
      if (result !== null) updateQuota((q) => merged(q, result.quota));
      if (answer.ok && answer.response.textRemaining !== null) {
        const remaining = answer.response.textRemaining;
        updateQuota((q) => ({ ...q, remaining }));
      }
      update((s) => receiveItineraryAnswer(s, { answer, sentText: text, lines: pre.lines, deviceTz }, ctxRef.current));
      // 結果を失った・届いたか分からない時は、残りを取り直す（§5-8）
      if (!answer.ok && (answer.notice === 'offline' || answer.notice === 'result_lost')) void requery();
    } finally {
      busyRef.current = false;
      if (aliveRef.current) setReading(false);
    }
  }

  /** 同意して読み取る。記録できなければ false（送らない） */
  async function agree(): Promise<boolean> {
    if (saving) return true;
    if (!(await saveAiItineraryConsent())) return false;
    if (!aliveRef.current) return true;
    update(closeItineraryConsent);
    setConsented(true);
    await read();
    return true;
  }

  // 一覧の行は memo なので、行へ渡す操作は作り直さない
  const change = useCallback((next: (s: ItineraryScreen, c: ItineraryContext) => ItineraryScreen) => update((s) => next(s, ctxRef.current)), [update]);

  const duplicateWarning = t('proplus.event.duplicate.title');
  const { review, texts, processed } = screen;
  const view = useMemo(() => itineraryReviewView({ review, texts, processed }, ctx, duplicateWarning), [review, texts, processed, ctx, duplicateWarning]);

  return {
    screen,
    view,
    reading,
    /** 打った文・貼った文を画面が持つ形にする（持たない時は「貼り付けて追加」へ渡る） */
    input: (input: ItineraryInput) => handOver(routeItineraryInput(screenRef.current, input, active, itineraryHasTakenLink(draft))),
    linksOnly: (at: number) => handOver(releaseItineraryText(screenRef.current, at)),
    readView: itineraryReadView({ screen, source, entrance, writable: open, reading, tripReady, saving, remaining: quota.remaining }),
    quota: { remaining: quota.remaining, periodEnd: quota.periodEnd },
    /** 照会に失敗した知らせ（読み取りの対象の文がある時だけ） */
    quotaFailure: source !== null && !quota.loaded ? quota.failure : null,
    retryQuota: () => { void requery(); },
    /** 中継へ照会している途中 */
    checking: source !== null && asking,
    /** 照会して、この中継では旅程を読めないと分かった（文は残す） */
    entranceNotice: candidate && quota.loaded && entrance === 'hidden' ? ({ notice: 'unavailable', retry: false, quota: 'unchanged' } as const) : null,
    /** フォームの旅行の行を読めていない（読み取りを押せない理由） */
    tripState: !candidate || tripReady ? null : reload.status === 'loading' || retryTrip ? ('loading' as const) : ('failed' as const),
    retryTripRead: () => {
      // 読む経路を 1 度外して、戻すと読み直す
      setRetryTrip(true);
      setTimeout(() => setRetryTrip(false), 0);
    },
    read,
    agree,
    closeConsent: () => update(closeItineraryConsent),
    /** 直す・選ぶ・時刻帯など（`itinerary-screen-core` の状態の関数を当てる） */
    change,
    /** 画面がこの中継で読み取りを出し得ると分かっている */
    offered: open && entrance !== 'hidden',
    /** 「追加」を押した。保存できる時だけ下書きを返す */
    pressAdd: () => {
      // 読み取りの途中は保存しない（画面を離れると、答えと回数を失う）
      if (busyRef.current) return null;
      // 直前の「追加」の直後は受けない（画面は変えないので、止めた理由は出たまま）
      if (!addGate.current.tap()) return null;
      const pressed = pressItineraryAdd(screenRef.current, ctxRef.current);
      update(() => pressed.screen);
      return pressed.drafts;
    },
    /** 期間の外の警告と保存に使う旅行の期間（画面の今の旅行の行から） */
    tripRange: range,
  };
}

export type ItineraryImport = ReturnType<typeof useItineraryImport>;
