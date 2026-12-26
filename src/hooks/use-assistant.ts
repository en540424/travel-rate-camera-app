/**
 * PP-09 AI への相談の、振り分け・通信・同意・残り回数・冪等キー・保存の口を画面の状態に結ぶ hook（W2。設計書 pp09 §3・§5-2）。
 * 判断は `lib/proplus/assist-flow-core.ts`・`assist-read-core.ts` の純粋関数にあり、ここは道具を渡すだけ。
 * - 保存は自分でしない：`assist-apply-core` の操作を作って、呼ぶ側の `save`（`flow.run`）へ渡すだけ。利用者の「選ぶ → 確認 → 追加」からだけ
 * - 記録の分類（用途 `record_category`）の答えは、同じ確認を通して `recordStore`（条件つきの 1 文）へ渡す。Pro+ のデータの保存とは混ぜない
 * - 送るのは利用者が押した時だけ（自動の再送はしない）。画面を離れた後に届いた答えは捨てる
 * - **同意の前は通信を 1 つもしない**。照会は同意の後で、送る内容の確認へ進んだ時と送る時だけ（端末の答えでは通信しない）
 * - 地域が 'unavailable' の間だけは、画面へ戻った時・前面へ戻った時・送る時にも取り直す（対応する国へ移ったら、開き直さずに直る）
 * - 公開の門が閉じている Build では、何も読まず・通信せず・数えない
 * - 問いと答えはメモリにだけ持つ。端末に保存しない・ログに出さない
 */
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { canConsult } from '@/config/assist-gate';
import { DEV_PRO_PLUS_PREVIEW, PRO_PLUS_QA, SHOW_AI_ASSISTANT } from '@/config/feature-flags';
import type { ApplyFlow } from '@/hooks/use-apply-flow';
import type { AssistRecords } from '@/hooks/use-assist-records-shared';
import { useNow } from '@/hooks/use-now';
import { useAppLanguage, useT, type TypedTranslator } from '@/i18n';
import { hasAiAssistantConsent, saveAiAssistantConsent } from '@/lib/ai/ai-assistant-consent';
import { getAiGateway } from '@/lib/ai/ai-gateway-client';
import type { AssistAskResult } from '@/lib/ai/ai-gateway-types';
import type { AiQuota } from '@/lib/ai/ai-translation-core';
import type { AskCount } from '@/lib/proplus/ask-count-events-core';
import { recordAskCount } from '@/lib/proplus/ask-count-storage';
import { matchPlaces, routeConsult, settleRoute, withoutMatchedEvents, type AskHub } from '@/lib/proplus/ask-route-core';
import { assistDraftProblems, draftsFromPlaceMatches } from '@/lib/proplus/assist-answer-core';
import { buildAssistApplyOp, buildAssistUndoOp, savedAssistKeys, type AssistSaveLedger, type AssistUndone } from '@/lib/proplus/assist-apply-core';
import { assistMemoLine, buildAssistContext, type AssistContextInput } from '@/lib/proplus/assist-context-core';
import type { AssistDraft, AssistUse } from '@/lib/proplus/assist-contract-core';
import {
  addApplied, addRebased, ASSIST_FLOW_START, ASSIST_QUOTA_UNKNOWN, ASSIST_WRITE_BLOCK_KEYS, assistDrafts, assistGateOf, assistOfferBlock, assistWriteBlock,
  backToConfirm, beginSend, chosenDrafts, closeConsent, addKept, closeSaveConfirm, contextFailed, deselectDrafts, editDraft, listedApplied, isSavableDraft, needsLeaveConfirm, openConsent,
  openSaveConfirm, receiveAnswer, releaseSend, resetAssist, retryNeedsConfirm, sendablePlan, showConfirm, showMatches, stopSend, submitQuestion,
  syncAssist, reached, toggleDraft, undoableApplied, type AssistDraftPatch, type AssistFlow, type AssistGateInput, type AssistPlan, type AssistQuota, type LastWrite,
} from '@/lib/proplus/assist-flow-core';
import { assistPreflight, judgeAssistFailure, reusesAssistKey } from '@/lib/proplus/assist-read-core';
import {
  addRecordSave, addRecordSettled, addRecordUndo, recordResultUnknown, EMPTY_RECORD_LOG, recordStillOurs, undoableRecords, type AssistRecordLog, type AssistRecordOutcome,
} from '@/lib/proplus/assist-records-core';
import type { ProPlusAccess } from '@/lib/proplus/proplus-access-core';
import { newLocalId } from '@/lib/proplus/proplus-store-core';
import type { ProPlusLoadStatus, ProPlusStateV2 } from '@/lib/proplus/proplus-v2-core';
import { createTapGate } from '@/lib/proplus/screen-flow-core';
import type { HistorySearchState } from '@/lib/proplus/search-screen-core';
import { useDeletedTripsStore } from '@/stores/deleted-trips-store';

const FLAGS = { showFlag: SHOW_AI_ASSISTANT, devPreview: DEV_PRO_PLUS_PREVIEW, qa: PRO_PLUS_QA };

export type AssistantArgs = {
  access: ProPlusAccess;
  loadStatus: ProPlusLoadStatus;
  deleteIncomplete: boolean;
  data: ProPlusStateV2;
  /** 開いている旅行 */
  tripId: number | null;
  /** その旅行の行の値。読めていない間は null（送る内容を作らない） */
  trip: AssistContextInput['trip'] | null;
  tripEnded: boolean;
  /** 書ける状態（権利と旅行）。権利があるのに false は、保存の結果が不明 */
  editable: boolean;
  records: AssistContextInput['records'];
  hub: AskHub;
  /** いま打っている文の、記録のメモの検索の状態 */
  history: HistorySearchState;
  /** 分からなければ省く（送った結果が `offline` になる） */
  online?: boolean;
  /** 保存の途中 */
  saving: boolean;
  /** 書き込みの結果が不明（読み直すまで、入ったかは分からない） */
  saveUnknown: boolean;
  /** `useApplyFlow().run` */
  save: ApplyFlow['run'];
};

/** 記録の id → 案の横に出すメモの 1 行目（今の値。読めなければ送った物） */
function recordLinesOf(plan: AssistPlan, rows: AssistRecords['rows'] | null): Map<number, string> {
  const lines = new Map<number, string>();
  for (const sent of plan.body.records) {
    const ref = plan.refs.byNumber.get(sent.n);
    if (ref?.kind === 'record') lines.set(ref.id, sent.memo);
  }
  for (const r of rows ?? []) {
    if (!lines.has(r.id)) continue;
    const line = assistMemoLine(r.memo);
    if (line !== '') lines.set(r.id, line);
  }
  return lines;
}

export function useAssistant(args: AssistantArgs, recordStore?: AssistRecords) {
  const { access, tripId } = args;
  // 本物の `apply` は、ファイルへ書く前に状態を替える。書いている間は押した時のデータを見せ続ける（「追加済み」を先に言わない・確認を閉じない）
  const [held, setHeld] = useState<AssistantArgs['data'] | null>(null);
  const data = args.saving && held !== null ? held : args.data;
  /** 最後に押したのが取り消しか（失敗の文を分ける） */
  const [undoing, setUndoing] = useState(false);
  const t = useT();
  const lang = useAppLanguage();
  const now = useNow();
  const deleted = useDeletedTripsStore((s) => s.ids);
  const open = canConsult(access, args.loadStatus, args.deleteIncomplete) && !(tripId !== null && deleted.has(tripId));
  const online = args.online ?? true;
  const blockOf = (a: AssistantArgs, gone: ReadonlySet<number>) => assistWriteBlock({
    access: a.access, loadStatus: a.loadStatus, deleteIncomplete: a.deleteIncomplete, tripGone: a.tripId !== null && gone.has(a.tripId),
    saveUnknown: !a.editable, tripReady: a.trip !== null,
  });
  const [recordBusy, setRecordBusy] = useState(false);
  const recordBusyRef = useRef(false);
  /** 答え 1 つ分の、記録に付けた物の控え（`id`＝`epoch:answerNo`） */
  const [recordState, setRecordState] = useState<{ id: string; log: AssistRecordLog; wrote: boolean }>({ id: '', log: EMPTY_RECORD_LOG, wrote: false });

  const [flow, setFlow] = useState<AssistFlow>(ASSIST_FLOW_START);
  // 押した瞬間の判定と、後から届く答えは、再描画を待たずに最新の状態を使う
  const flowRef = useRef(ASSIST_FLOW_START);
  const update = useCallback((next: (s: AssistFlow) => AssistFlow) => {
    const value = next(flowRef.current);
    if (value === flowRef.current) return;
    flowRef.current = value;
    setFlow(value);
  }, []);
  const [quota, setQuota] = useState<AssistQuota>(ASSIST_QUOTA_UNKNOWN);
  const quotaRef = useRef(ASSIST_QUOTA_UNKNOWN);
  function updateQuota(change: (q: AssistQuota) => AssistQuota) {
    quotaRef.current = change(quotaRef.current);
    setQuota(quotaRef.current);
  }
  const [consented, setConsented] = useState<boolean | null>(null);
  const askingRef = useRef<Promise<void> | null>(null);
  const [checking, setChecking] = useState(false);
  /** 今の確認の段は、照会せずに開いた（経路から） */
  const [quiet, setQuiet] = useState(false);
  const busyRef = useRef(false);
  const aliveRef = useRef(true);
  useEffect(() => {
    aliveRef.current = true;
    return () => { aliveRef.current = false; };
  }, []);
  const latest = useRef({ args, open, online, deleted });
  useEffect(() => { latest.current = { args, open, online, deleted }; });
  // 旅行・権利が変わったら、前の答えと確認を捨てる
  useEffect(() => { update((s) => syncAssist(s, { tripId, open })); }, [tripId, open, update]);
  // 答え（名前の一致）1 つにつき 1 つの台帳（`key` は答えが変わると同じ物がまた出る）。選び直しで段の物は作り直るので、`epoch` と答えの番号で分ける
  const [ledgers] = useState(() => new Map<string, AssistSaveLedger>());
  const ledgerOf = (s: AssistFlow): AssistSaveLedger => {
    const id = `${s.epoch}:${s.answerNo}`;
    let found = ledgers.get(id);
    if (!found) ledgers.set(id, (found = new Map()));
    return found;
  };
  // 端末の同意の記録（端末の中を読むだけ）。始めの段では読まない
  const started = open && flow.stage.at !== 'start';
  useEffect(() => {
    if (started && consented === null) void hasAiAssistantConsent().then((ok) => { if (aliveRef.current) setConsented(ok); });
  }, [started, consented]);
  const saveGate = useRef(createTapGate(Date.now));

  function count(event: AskCount | null) {
    if (event !== null) void recordAskCount(event);
  }

  /** 中継への照会。利用者の記号を送るので、同意の後にだけ呼ぶ */
  function refreshQuota(): Promise<void> {
    if (askingRef.current !== null) return askingRef.current;
    updateQuota((q) => ({ ...q, failure: null }));
    setChecking(true);
    const asked = getAiGateway().getQuota().catch(() => ({ ok: false as const, code: 'offline' as const })).then((r) => {
      askingRef.current = null;
      if (!aliveRef.current) return;
      setChecking(false);
      if (r.ok) {
        // 使える地域へ戻ったら、前に出した地域の知らせは消す
        if (quotaRef.current.region === 'unavailable' && r.region?.assistant !== 'unavailable') {
          update((s) => (s.notice?.kind === 'block' && s.notice.block === 'region' ? { ...s, notice: null } : s));
        }
        updateQuota((q) => merged({
          ...q, loaded: true, service: r.services?.assistant ?? false, region: r.region?.assistant, units: r.services?.assistantUnits ?? null, failure: null,
        }, r.quota));
      } else if (r.code === 'unconfigured') {
        updateQuota((q) => ({ ...q, loaded: true, service: false }));
      } else {
        const failure = judgeAssistFailure(r.code, undefined, false);
        updateQuota((q) => (q.loaded ? q : { ...q, failure }));
      }
    });
    askingRef.current = asked;
    return asked;
  }

  /** 送る内容の確認へ進んだ：同意済みなら、回数と残りを出すために照会する */
  async function prepare() {
    const agreed = await hasAiAssistantConsent();
    if (!aliveRef.current) return;
    setConsented(agreed);
    if (agreed && flowRef.current.stage.at === 'confirm') await refreshQuota();
  }

  /** 地域で使えない間の、戻った時の取り直し（照会は利用者の記号を送るので、同意を読み直す。答えを待っていれば `refreshQuota` が同じ物を返す） */
  async function recheckRegion() {
    const blocked = () => aliveRef.current && latest.current.open && quotaRef.current.region === 'unavailable';
    if (!blocked()) return;
    if ((await hasAiAssistantConsent()) && blocked()) await refreshQuota();
  }
  const returnRef = useRef<() => Promise<void>>(async () => {});
  useEffect(() => { returnRef.current = recheckRegion; });
  useFocusEffect(useCallback(() => { void returnRef.current(); }, []));
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => { if (next === 'active') void returnRef.current(); });
    return () => sub.remove();
  }, []);

  function ready(): boolean {
    // 保存の途中は、案も段も動かさない（保存の控え・取り消しが消える・押した内容と食い違う）
    if (!open || latest.current.args.saving || args.saving || recordBusyRef.current) return false;
    update((s) => syncAssist(s, { tripId, open }));
    return flowRef.current.stage.at !== 'sending';
  }

  function contextOf(use: AssistUse, tripId: number, trip: NonNullable<AssistantArgs['trip']>, o: { question?: string; note?: AssistContextInput['note'] }) {
    // 名前が一致した予定は端末で足りるので、残りだけを送る
    const state = use === 'place_link' ? withoutMatchedEvents(data, tripId) : data;
    return buildAssistContext({
      use, lang, question: o.question ?? '', state, tripId, now: new Date(), trip, note: o.note ?? null, records: args.records,
    });
  }

  /** 確認の段を作った時の頼み（「行く国・地域を外す」で作り直す） */
  const askedRef = useRef<{ use: AssistUse; o: Parameters<typeof toConfirm>[1] } | null>(null);

  function toConfirm(use: AssistUse, o: { question?: string; note?: AssistContextInput['note']; entry: 'consult' | 'button'; layer: 3 | 4; pressed: boolean; quiet?: boolean; withoutRegions?: boolean }) {
    if (tripId === null || args.trip === null) return;
    const built = contextOf(use, tripId, o.withoutRegions === true ? { ...args.trip, regions: [] } : args.trip, o);
    if (!built.ok) {
      update((s) => contextFailed(s, built.reason));
      return;
    }
    const { body, refs, preview, dropped } = built.value;
    const plan: AssistPlan = { use, tripId, entry: o.entry, layer: o.layer, body, refs, preview, dropped };
    askedRef.current = { use, o };
    const next = showConfirm(flowRef.current, plan, o.pressed);
    update(() => next.state);
    count(next.count);
    setQuiet(o.quiet === true);
    // 開いただけでは照会しない。同意の記録（端末の中）は `started` の effect が読む
    if (o.quiet !== true) void prepare();
  }

  /** 外した後の頼み。行き先の欄の文からは、外す国・地域の名前だけを取り除く（ほかの文字は残す。前後に残った区切りは除く） */
  function withoutRegionsOf(use: AssistUse, o: Parameters<typeof toConfirm>[1], names: readonly string[]): Parameters<typeof toConfirm>[1] {
    let question = o.question;
    if (use === 'packing_destination' && question !== undefined) {
      const stripped = [...names].sort((a, b) => b.length - a.length).reduce((text, name) => text.split(name).join(''), question);
      if (stripped !== question) question = stripped.replace(/^[\s,、，・·/／]+|[\s,、，・·/／]+$/g, '');
    }
    return { ...o, question, pressed: false, withoutRegions: true };
  }

  /** 送る内容に国・地域が在り、外しても送る物が残る時だけ */
  function canDropRegions(): boolean {
    const { stage } = flowRef.current;
    const asked = askedRef.current;
    if (stage.at !== 'confirm' || stage.plan.body.trip.regions.length === 0 || asked === null || asked.use !== stage.plan.use) return false;
    return tripId !== null && args.trip !== null && contextOf(asked.use, tripId, { ...args.trip, regions: [] }, withoutRegionsOf(asked.use, asked.o, args.trip.regions)).ok;
  }

  /** この送信だけ、行く国・地域を入れずに確認の段を作り直す（旅行に入れた物は変えない） */
  function dropRegions() {
    if (!ready() || !canDropRegions() || askedRef.current === null || args.trip === null) return;
    const { use, o } = askedRef.current;
    toConfirm(use, withoutRegionsOf(use, o, args.trip.regions));
  }

  /** 自由な文を送った。端末で振り分けるだけで、通信しない */
  async function submit(text: string) {
    if (!ready()) return;
    const epoch = flowRef.current.epoch;
    const gate = { access, available: true, regionAllowed: true, online, remaining: null, consented: consented === true };
    const route = await settleRoute(
      routeConsult({ text, language: lang, state: data, nowMs: new Date().getTime(), history: args.history, hub: args.hub, ai: gate }), null, 0,
    );
    if (!aliveRef.current || flowRef.current.epoch !== epoch) return;
    const next = submitQuestion(flowRef.current, route, text.trim());
    update(() => next.state);
    count(next.count);
  }

  /** 用途のボタン */
  function start(use: AssistUse, o: { question?: string; note?: AssistContextInput['note']; quiet?: boolean } = {}) {
    if (!ready() || tripId === null) return;
    // 記録を読めていない間は、送る物が「無い」と言わない
    if (use === 'record_category' && recordStore?.status !== 'ready') return;
    if (use === 'place_link') {
      const next = showMatches(flowRef.current, draftsFromPlaceMatches(matchPlaces(data.events, data.places, tripId), data));
      if (next.state !== flowRef.current) {
        update(() => next.state);
        count(next.count);
        return;
      }
    }
    toConfirm(use, { ...o, entry: 'button', layer: 4, pressed: true });
  }

  /** 端末の答え・名前の一致の後の「AI で提案」 */
  function escalate() {
    if (!ready()) return;
    const { stage } = flowRef.current;
    if (stage.at === 'matches') toConfirm('place_link', { entry: 'button', layer: 4, pressed: false });
    else if (stage.at === 'local') {
      const { route, question } = stage;
      const use = route.kind === 'local' ? route.escalate.use : route.offer.use;
      toConfirm(use, { question, entry: 'consult', layer: route.kind === 'offer' ? route.layer : 4, pressed: false });
    }
  }

  async function send() {
    if (busyRef.current || !ready() || sendablePlan(flowRef.current) === null) return;
    // 同じキーで送れない「もう一度」は、確認からやり直す
    if (retryNeedsConfirm(flowRef.current)) {
      update(backToConfirm);
      void prepare();
      return;
    }
    busyRef.current = true;
    try {
      const stage = flowRef.current.stage;
      const agreed = await hasAiAssistantConsent();
      if (!aliveRef.current || flowRef.current.stage !== stage) return;
      setConsented(agreed);
      if (!agreed) {
        update(openConsent);
        return;
      }
      if (!quotaRef.current.loaded || quotaRef.current.region === 'unavailable') await refreshQuota();
      const plan = sendablePlan(flowRef.current);
      // 照会できなければ理由（`quotaFailure`）を出して止まる
      if (!aliveRef.current || flowRef.current.stage !== stage || plan === null || !quotaRef.current.loaded) return;
      const now = latest.current;
      const { entrance, gate, units } = assistGateOf({ flags: FLAGS, access: now.args.access, online: now.online, consented: agreed, quota: quotaRef.current });
      const pre = assistPreflight({
        entrance, sending: flowRef.current.read.sending, gate, use: plan.use, units, resend: reusesAssistKey(flowRef.current.read, plan.body),
      });
      if (pre.action !== 'send') {
        update((s) => stopSend(s, pre));
        return;
      }
      const sent = beginSend(flowRef.current, newLocalId);
      if (sent === null) return;
      update(() => sent.state);
      count(sent.count);
      let result: AssistAskResult | null = null;
      try {
        result = await getAiGateway().askAssistant(sent.plan.body, sent.key);
      } catch {
        // 中継の口は例外を投げない作り。投げたら「届いたか分からない」として同じキーを残す
        result = null;
      }
      // 画面を離れた後の答えは捨てる
      if (!aliveRef.current) return;
      const current = latest.current;
      update((s) => receiveAnswer(syncAssist(s, { tripId: current.args.tripId, open: current.open }), sent, result, {
        // 案を作れるか（権利がある）と、保存できるか（`editable`）は分ける。保存の結果が不明の間に送っても、答えの案は捨てない
        state: current.args.data, editable: current.open, t,
      }));
      if (result !== null) updateQuota((q) => merged(q, result.quota));
      // 届いたか分からない・結果を失った・数えていないと確かめられない・成功の形が合わない時は、残りを取り直す（§5-8）
      const failed = result === null || (result.ok ? flowRef.current.stage.at === 'failed'
        : result.code === 'offline' || result.code === 'already_processed'
          || ((result.code === 'out_of_scope' || result.code === 'need_more') && result.counted !== false));
      if (failed) void requery(null);
    } finally {
      busyRef.current = false;
    }
  }

  /** 同意する。記録できなければ false。送らずに確認へ戻り、回数と残りを見せてから「送る」を押してもらう */
  async function agree(): Promise<boolean> {
    if (!ready() || !flowRef.current.consentOpen) return true;
    if (!(await saveAiAssistantConsent())) return false;
    if (!aliveRef.current) return true;
    setConsented(true);
    update(closeConsent);
    await refreshQuota();
    return true;
  }

  /**
   * 利用者が「送る」を押していない所の照会（やり直し・答えの後の取り直し）。同意のファイルを読み直し、
   * 画面がある・門が開いている・同意が在る時だけ（読めなければしない）。`stage`＝待つ間に段が替わったらやめる
   */
  async function requery(stage: AssistFlow['stage'] | null) {
    const agreed = await hasAiAssistantConsent();
    if (!aliveRef.current || !latest.current.open || (stage !== null && flowRef.current.stage !== stage)) return;
    setConsented(agreed);
    if (agreed) await refreshQuota();
  }

  /** 照会のやり直し */
  async function retryQuota() {
    if (ready()) await requery(flowRef.current.stage);
  }

  const current = syncAssist(flow, { tripId, open });
  const drafts = assistDrafts(current, data);
  const ledger = ledgerOf(current);
  const saved = savedAssistKeys(ledger, data);
  // 記録の分類の答え。記録の今の値を読めていない間（書いた後の読み直しを含む）は null
  const recordPlan = current.stage.at === 'answer' && current.stage.plan.use === 'record_category' ? current.stage.plan : null;
  const answerId = `${current.epoch}:${current.answerNo}`;
  const recordLog = recordState.id === answerId ? recordState.log : EMPTY_RECORD_LOG;
  const recordRows = recordPlan !== null && !recordBusy && recordStore?.status === 'ready' ? recordStore.rows : null;
  // 記録の分類の答えでない間は undefined（画面の表示の材料を、打つたびに作り直さない）
  const recordLines = recordPlan === null ? undefined : recordLinesOf(recordPlan, recordRows);
  /** 付けられない記録の理由（今の値で決める） */
  const unavailable = new Map<string, 'already' | 'gone'>();
  if (recordPlan !== null) {
    for (const batch of recordLog.batches) for (const x of batch) if (recordStillOurs(x, recordRows)) saved.add(x.key);
    for (const { key, change } of drafts) {
      if (change.kind !== 'set_category' || saved.has(key) || recordRows === null) continue;
      const row = recordRows.find((r) => r.id === change.historyId);
      if (!row) unavailable.set(key, 'gone');
      else if (row.category !== null && row.category !== '') unavailable.set(key, 'already');
    }
  }
  const writeBlock = blockOf(args, deleted) ?? (recordPlan !== null && recordStore?.readOnly ? 'tripReadOnly' as const : null);
  const tripRange = args.trip === null ? undefined : { startDate: args.trip.startDate, endDate: args.trip.endDate };
  // 書けない理由は案ごとには言わない（`writeBlock` の 1 つだけ）。ここの検査は案の中身だけ
  const problemsOf = (draft: AssistDraft, all: readonly AssistDraft[], state: ProPlusStateV2, at: Date) => assistDraftProblems({
    draft, drafts: all.filter((d) => d.key === draft.key || !saved.has(d.key)), state, tripId: tripId ?? 0, tripRange, editable: true,
    now: at, tripEnded: args.tripEnded, t,
  });
  const checkOf = (draft: AssistDraft) => {
    const check = problemsOf(draft, drafts, data, now);
    // 一度保存した後で相手が直された案は、「相談のあとで」ではなく、その通りに言う
    if (!current.written.has(draft.key) || current.rebased.has(draft.key)) return check;
    return { ...check, errors: check.errors.map((e) => (e === t('proplus.assist.error.changed') ? t('proplus.assist.error.changedAfterSave') : e)) };
  };
  const rows = drafts.map((draft) => ({
    draft,
    savable: !unavailable.has(draft.key),
    saved: saved.has(draft.key),
    unavailable: unavailable.get(draft.key),
    check: saved.has(draft.key) || unavailable.has(draft.key) ? null : checkOf(draft),
  }));
  // 保存できた案と、付けられなくなった記録の案は、選びを外す
  const justSaved = args.saving || recordBusy ? ''
    : drafts.filter((d) => d.selected && (saved.has(d.key) || unavailable.has(d.key))).map((d) => d.key).join('\n');
  useEffect(() => {
    if (justSaved === '') return;
    update((s) => deselectDrafts(s, new Set(justSaved.split('\n'))));
  }, [justSaved, update]);
  const chosen = chosenDrafts(drafts, saved).filter((d) => !unavailable.has(d.key));
  // 記録を書けたか分からない間（決め直しの途中も）は、次の「付ける」「取り消す」を受けない
  const recordUnknown = recordPlan !== null && recordResultUnknown(recordLog);
  const writable = open && writeBlock === null;
  const saving = args.saving || recordBusy;
  const canAsk = writable && !saving && !recordUnknown && chosen.length > 0;
  const canSave = canAsk && rows.every((r) => !chosen.includes(r.draft) || r.check?.errors.length === 0);
  // 確認の画面は、エラーが在っても出す（直すため）。書けない・選んだ案が無くなったら閉じる
  const confirmShown = current.saveConfirm && writable && (chosen.length > 0 || recordBusy);
  useEffect(() => { if (flow.saveConfirm && !confirmShown) update(closeSaveConfirm); }, [flow.saveConfirm, confirmShown, update]);
  const undoable = undoableApplied(current, data);

  /** 保存の前の確認を開く */
  function askSave() {
    if (ready() && canAsk && unknownRef.current !== answerId) update(openSaveConfirm);
  }

  /** 保存の前の確認で直す。描いた時と答えが違えば捨てる */
  function edit(key: string, patch: AssistDraftPatch) {
    const { epoch, answerNo } = current;
    if (!ready() || flowRef.current.epoch !== epoch || flowRef.current.answerNo !== answerNo) return;
    update((s) => editDraft(s, key, patch, saved));
  }

  /** 記録の分類を付ける・戻す。書いている間は、ほかの操作を受けない */
  async function writeRecords(kind: 'add' | 'undo', items: readonly { id: number; category: string }[], keys: ReadonlyMap<string, string>) {
    if (!recordStore) return;
    const id = answerId;
    const before = recordLog;
    recordBusyRef.current = true;
    setRecordBusy(true);
    setRecordState({ id, log: { ...before, last: null }, wrote: true });
    // 追加の間は確認の画面のまま。取り消しは、開いたままの確認を閉じる
    if (kind === 'undo') update(closeSaveConfirm);
    try {
      const outcomes = await recordStore.write(kind, items);
      const log = kind === 'add' ? addRecordSave(before, outcomes, keys) : addRecordUndo(before, outcomes);
      // 描き直しの前に押されても受けないように、ここで印を付ける
      if (recordResultUnknown(log)) unknownRef.current = id;
      setRecordState({ id, log, wrote: true });
    } finally {
      recordBusyRef.current = false;
      setRecordBusy(false);
      update(closeSaveConfirm);
    }
  }
  // 結果の分からなかった物は、記録を読み直せた時に決め直す（書かない）
  const settling = useRef(false);
  /** 書けたか分からない物が残る答えの `answerId` */
  const unknownRef = useRef<string | null>(null);
  useEffect(() => {
    const { last } = recordLog;
    if (!recordStore || recordRows === null || settling.current || !last || !recordResultUnknown(recordLog)) return;
    settling.current = true;
    void recordStore.settle(last.kind, last.outcomes).then((outcomes: AssistRecordOutcome[]) => {
      settling.current = false;
      if (!aliveRef.current || outcomes.every((o, n) => o.status === last.outcomes[n].status)) return;
      const keys = new Map(drafts.flatMap((d) => (d.change.kind === 'set_category' ? [[`${d.change.historyId}:${d.change.after}`, d.key] as const] : [])));
      setRecordState((s) => {
        if (s.id !== answerId || s.log.last !== last) return s;
        const next = addRecordSettled(s.log, outcomes, keys);
        if (!recordResultUnknown(next)) unknownRef.current = null;
        return { ...s, log: next };
      });
    });
  });

  /** 書く直前の確かめ。断る理由の文。null なら書いてよい */
  function refusal(epoch: number, stage: AssistFlow['stage'], target: number, say: TypedTranslator): string | null {
    const still = flowRef.current;
    const block = blockOf(latest.current.args, latest.current.deleted);
    if (block !== null) return say(ASSIST_WRITE_BLOCK_KEYS[block]);
    if (still.epoch !== epoch || still.stage !== stage || latest.current.args.tripId !== target) return say('proplus.assist.error.changed');
    return null;
  }

  /** 確認の「追加」。今のデータで引き直し、押した後に案や旅行が変わっていれば保存しない */
  function confirmSave() {
    if (!ready() || !canSave) return;
    const s = flowRef.current;
    if (!s.saveConfirm || tripId === null) return;
    if (recordPlan !== null) {
      if (unknownRef.current === answerId) return;
      // 記録の分類の答えは、記録の分類の案だけ。混ざっていたら何も書かない
      const picked = chosenDrafts(assistDrafts(s, data), saved).filter((d) => !unavailable.has(d.key));
      if (picked.length === 0 || picked.some((d) => d.change.kind !== 'set_category') || !saveGate.current.tap()) return;
      const items = picked.flatMap((d) => (d.change.kind === 'set_category' ? [{ id: d.change.historyId, category: d.change.after, key: d.key }] : []));
      void writeRecords('add', items, new Map(items.map((x) => [`${x.id}:${x.category}`, x.key])));
      return;
    }
    const now = assistDrafts(s, data);
    const picked = chosenDrafts(now, saved);
    const at = new Date();
    if (picked.length === 0 || picked.some((d) => problemsOf(d, now, data, at).errors.length > 0)) return;
    if (!saveGate.current.tap()) return;
    setHeld(args.data);
    setUndoing(false);
    const { epoch, stage } = s;
    // 選んでいない案も渡す（同じ予定への別の案が、取り消した後にまた使える）。足す・変えるのは選んだ物だけ
    const op = buildAssistApplyOp({ tripId, drafts: now.filter((d) => isSavableDraft(d) && !saved.has(d.key)), tripRange, saved: ledgerOf(s) });
    // 記録の分類の案はこの道に来ない（上で分けている）
    args.save((state, c) => {
      const no = refusal(epoch, stage, tripId, c.t);
      if (no !== null) return { ok: false, errors: [no] };
      const r = op(state, c);
      if (r.ok) {
        update((f) => addApplied(f, epoch, r.value));
        setLastWrite({ kind: 'add', applied: r.value, landed: null });
      }
      return r;
    }, { requireTripId: tripId });
  }

  const [lastWrite, setLastWrite] = useState<LastWrite<Pick<AssistUndone, 'undone' | 'kept'>> | null>(null);
  if (lastWrite !== null && lastWrite.landed === null && !args.saving && !args.saveUnknown) setLastWrite({ ...lastWrite, landed: reached(lastWrite, args.data) });
  function undo() {
    if (!ready() || !writable || tripId === null) return;
    const s = flowRef.current;
    if (recordPlan !== null) {
      if (unknownRef.current === answerId) return;
      const items = undoableRecords(recordLog, recordRows);
      if (items.length > 0 && saveGate.current.tap()) void writeRecords('undo', items, new Map());
      return;
    }
    const applied = undoableApplied(s, data);
    if (applied === null || !saveGate.current.tap()) return;
    const { epoch, answerNo } = s;
    // 取り消すと保存できる状態に戻る。開いたままの「保存の前の確認」は閉じる
    update(closeSaveConfirm);
    setLastWrite(null);
    setHeld(args.data);
    setUndoing(true);
    const { stage } = flowRef.current;
    const op = buildAssistUndoOp(applied, ledgerOf(s));
    args.save((state, c) => {
      const no = refusal(epoch, stage, applied.tripId, c.t);
      if (no !== null) return { ok: false, errors: [no] };
      const r = op(state, c);
      if (r.ok) {
        update((f) => addKept(addRebased(f, epoch, r.value.rebased), epoch, applied, r.value.kept.map((k) => k.id)));
        setLastWrite({ kind: 'undo', epoch, answerNo, applied, result: { undone: r.value.undone, kept: r.value.kept }, landed: null });
      }
      return r;
    }, { requireTripId: applied.tripId });
  }

  const gateInput: AssistGateInput = { flags: FLAGS, access, online, consented, quota };
  const { stage } = current;
  const offeredUse: AssistUse | null = stage.at === 'local' ? (stage.route.kind === 'local' ? stage.route.escalate.use : stage.route.offer.use)
    : stage.at === 'matches' ? 'place_link' : stage.at === 'confirm' || stage.at === 'failed' ? stage.plan.use : null;

  // 名前の一致の「残りを AI に聞く」で、送る物が在るか（無ければ、選びを捨てる確認を出さない）
  const restReady = () => tripId === null || args.trip === null || contextOf('place_link', tripId, args.trip, {}).ok;

  return {
    /** 画面が見せるデータ（書いている間は、押した時の物） */
    data,
    restReady,
    canDropRegions,
    dropRegions,
    undoing,
    /** 件数を言う保存 1 回分 */
    listed: listedApplied(current, data),
    /** 入口を出すか（偽の間は何もしない） */
    offered: open,
    stage,
    notice: current.notice,
    consentOpen: current.consentOpen,
    checking,
    /** 経路から開いて、回数をまだ照会していない（`reading`＝同意の記録を読んでいる間） */
    unasked: !quiet || consented === false || quota.loaded || checking || quota.failure !== null ? null
      : consented === null ? 'reading' as const : 'ready' as const,
    quota: { units: quota.units, remaining: quota.remaining, periodEnd: quota.periodEnd },
    quotaFailure: quota.loaded ? null : quota.failure,
    /** AI の提案・「送る」が使えない理由（`consent` は押すと同意へ進む） */
    block: offeredUse === null ? null : assistOfferBlock(gateInput, offeredUse),
    drafts: rows,
    /** 保存できない理由（画面はこれ 1 つだけを出す） */
    writeBlock,
    /** 選んだ・まだ保存していない案の数 */
    chosenCount: chosen.length,
    canAsk,
    canSave,
    saveConfirm: confirmShown,
    savedCount: rows.filter((r) => r.saved).length,
    /** 「取り消す」で戻る、一番新しい保存 1 回分 */
    undoable,
    canUndo: writable && !saving && !recordUnknown && (undoable !== null || (recordPlan !== null && undoableRecords(recordLog, recordRows).length > 0)),
    /** 記録を書けたか分からないまま。一覧を読み直せると決め直す */
    recordUnknown,
    reloadRecords: () => recordStore?.reload(),
    /** 記録の分類を書いている */
    recordBusy,
    /** 描き直しを待たずに読む版（書き始めた直後の、保存の途中の印に使う） */
    isRecordBusy: () => recordBusyRef.current,
    /** この画面で記録へ書いた（ほかの読み取りは古いかもしれない） */
    recordWrote: recordState.wrote,
    /** 記録の分類の、最後の追加・取り消しの結果 */
    recordResult: recordPlan === null || recordBusy ? null : recordLog.last,
    recordLines,
    /** この答えの取り消しの結果。戻ったと分かった時だけ */
    undone: lastWrite?.kind === 'undo' && lastWrite.landed && lastWrite.epoch === current.epoch && lastWrite.answerNo === current.answerNo ? lastWrite.result : null,
    /** 最後に押した追加・取り消しが入らなかった（失敗の文を残す） */
    lost: lastWrite?.landed === false,
    /** 捨てた前の要求の返事を、まだ待っている（その間は送れない） */
    waitingPrevious: current.read.sending && stage.at !== 'sending',
    needsLeaveConfirm: needsLeaveConfirm(current) || chosen.length > 0,
    submit,
    start,
    escalate,
    send,
    agree,
    closeConsent: () => update(closeConsent),
    retryQuota,
    toggle: (key: string) => { if (ready() && !saved.has(key)) update((s) => toggleDraft(s, key)); },
    edit,
    askSave,
    cancelSave: () => { if (ready()) update(closeSaveConfirm); },
    confirmSave,
    undo,
    reset: () => { if (ready()) update(resetAssist); },
    /** 送っている間の「やめる」 */
    release: () => update(releaseSend),
  };
}

const merged = (q: AssistQuota, next: Partial<AiQuota> | undefined): AssistQuota => ({
  ...q,
  remaining: next?.textRemaining ?? q.remaining,
  periodEnd: next?.periodEnd ?? q.periodEnd,
});

export type Assistant = ReturnType<typeof useAssistant>;
