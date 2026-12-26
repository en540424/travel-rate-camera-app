/**
 * PP-09「AI に相談」（設計書 design/pp09-consult-screen-design-2026-12.md §2・§3-1〜3-8）。
 * - 状態・通信・同意・回数・冪等キーは `use-assistant`、何を出すかは `lib/proplus/assist-screen-core.ts`。ここは配線と描くだけ
 * - 経路の引数は `tripId` と、各画面の「AI で提案」の `use`（4 つの用途だけ）・`noteId`。問い・メモの文は経路で受けない。旅行の決め方は「貼り付けて追加」と同じ
 * - `use` で開いた時は、旅行の値がそろってから 1 回だけ送る内容の確認の段を開く（照会も送信もしない）。そこの「やめる」は元の画面へ戻る
 * - 門が閉じている・権利が無い時は `/proplus` へ戻す。旅行・記録を読む部品は、その後でだけ置く（閉じた Build では何も読まない）
 * - 記録のメモは「相談する」を押した文だけを読む（打っている途中は読まない）。読み終えてから（遅ければ読み込み中のまま）`submit` へ渡す
 * - 問い・答え・送る内容を、端末に保存しない・ログに出さない・経路に入れない
 * - 案の保存・取り消しは hook（`use-assistant`）が操作を作る。ここは `useApplyFlow` の `run` を渡すだけで、自分では流さない（離れる動きも付けない）
 * - 記録の分類は `useAssistRecords`（読み書き）を hook へ渡すだけ。書いた後の「別の相談をする」は本体を作り直す（分類別の合計を読み直す）
 */
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Keyboard, ScrollView, View } from 'react-native';

import {
  AssistAskBox, AssistConsentBox, AssistDraftList, AssistLines, AssistOfferBox, AssistPreviewList, AssistSaveConfirm, AssistSavedBox, AssistSendBox,
} from '@/components/proplus/assist-parts';
import { NoTripGuide } from '@/components/proplus/no-trip-guide';
import { AccessNotice, joinSubParts, Notice, pp, ProPlusAnnounce, Row } from '@/components/proplus/proplus-ui';
import { ThemedText } from '@/components/themed-text';
import { FormInput } from '@/components/ui/FormInput';
import { GhostButton } from '@/components/ui/GhostButton';
import { KeyboardDoneBar } from '@/components/ui/KeyboardDoneBar';
import { PrimaryButton } from '@/components/ui/PrimaryButton';
import { SecondaryButton } from '@/components/ui/SecondaryButton';
import { SectionCard } from '@/components/ui/SectionCard';
import { SettingRow } from '@/components/ui/SettingRow';
import { ASSIST_GATE_OPEN } from '@/config/assist-gate';
import { useAllTripNames } from '@/hooks/use-all-trip-names';
import { useAssistRecords } from '@/hooks/use-assist-records';
import { Announce } from '@/hooks/use-announce';
import { useApplyFlow } from '@/hooks/use-apply-flow';
import { useAssistant } from '@/hooks/use-assistant';
import { useDiscardGuard } from '@/hooks/use-discard-guard';
import { useHistoryMemoSearch } from '@/hooks/use-history-memo-search';
import { useNow } from '@/hooks/use-now';
import { useOpenedTrip } from '@/hooks/use-opened-trip';
import { useProPlusAccess, useProPlusData } from '@/hooks/use-proplus';
import { useRateLabels } from '@/hooks/use-rate-labels';
import { useTripHub } from '@/hooks/use-trip-hub';
import { useAppLanguage, useT, type MessageKey } from '@/i18n';
import { REGION_FORMAT } from '@/i18n/region-format';
import { matchRule, routeConsult } from '@/lib/proplus/ask-route-core';
import { assistRecordTargets } from '@/lib/proplus/assist-context-core';
import { assistContextRecords } from '@/lib/proplus/assist-records-core';
import {
  appliedLines, assistOpenedKind, assistScreenGate, assistTripOf, assistTripSettled, parseAssistRouteEntry, routeStartOptions, blocksAsk, blockText, draftViews, dropKeys, failureView, handoffRow, leaveKeys, linkLines,
  localView, noteChoices, noticeText, offerBlock, previewView, recordResultLines, remainingText, saveLabelKey, savedDestinations, sendView, startHead, startUseRows, undoneLines,
  writeBlockText, type AssistRouteEntry, type AssistStartUse, type AssistViewContext,
} from '@/lib/proplus/assist-screen-core';
import { ASSIST_USE_RULES } from '@/lib/proplus/assist-contract-core';
import { deviceTimeZone } from '@/lib/proplus/device-services';
import { useTripRegions } from '@/hooks/use-trip-regions';
import { regionNameKey } from '@/lib/trip-regions-core';
import { TRIP_REGIONS_ACTIVE } from '@/lib/trip-regions-flag';
import { EDIT_WRITE_NOTICE_KEYS } from '@/lib/proplus/edit-screen-common-core';
import {
  initialOpenedPin, openedTripBannerMessage, openedTripView, parseRouteTripId, settleOpenedPin, type OpenedPin, type OpenedTripBanner,
} from '@/lib/proplus/opened-trip-core';
import { useTripStore } from '@/stores/trip-store';
import { spacing } from '@/theme/tokens';
import { formatEventTimeLocal } from '@/utils/locale-date-core';

const KEYBOARD_BAR_ID = 'proplus-assist';
/** 記録のメモの読み取りを待つ上限。越えたら「読み込み中」のまま端末の答えを出す */
const HISTORY_WAIT_MS = 1500;

export default function AssistScreen() {
  const t = useT();
  const access = useProPlusAccess();
  const { loadStatus, deleteIncomplete } = useProPlusData();
  // 経路の用途を始め終えた印。門が一度閉じて開いても（本体は作り直される）、引数が同じなら 2 回始めない
  const [handled, setHandled] = useState<readonly string[]>([]);
  const gate = assistScreenGate({ gateOpen: ASSIST_GATE_OPEN, access, loadStatus, deleteIncomplete });
  if (gate.kind === 'redirect') return <Redirect href="/proplus" />;
  if (gate.kind === 'loading') return <View style={pp.content}><ThemedText style={pp.muted}>{t('proplus.ui.loading')}</ThemedText></View>;
  if (gate.kind === 'blocked') {
    return (
      <ScrollView style={pp.screen} contentContainerStyle={pp.content}>
        <AccessNotice access={access} blocked={gate.reason} />
      </ScrollView>
    );
  }
  return <AssistTrip handled={handled} onEntry={(key) => setHandled((keys) => keys.concat(key))} />;
}

/** 開く旅行を決める（経路の旅行が先・開いた時の旅行に固定・終了した旅行も開ける） */
function AssistTrip({ handled, onEntry }: { handled: readonly string[]; onEntry: (key: string) => void }) {
  const t = useT();
  const { tripId: tripParam, use: useParam, noteId: noteParam } = useLocalSearchParams<{ tripId?: string | string[]; use?: string | string[]; noteId?: string | string[] }>();
  const activeTrip = useTripStore((s) => s.activeTrip);
  const activeTripId = activeTrip?.id ?? null;
  const route = parseRouteTripId(tripParam);
  const loaded = useOpenedTrip(route);
  const opened = openedTripView({ route, activeTrip, loaded });
  const [pin, setPin] = useState<OpenedPin>(() => initialOpenedPin(activeTripId, route));
  const settled = settleOpenedPin(pin, activeTripId, route);
  if (settled !== pin) setPin(settled);
  // 「やり直し」は本体を作り直して読み直す
  const [attempt, setAttempt] = useState(0);
  const notFound = <View style={pp.content}><Notice tone="danger">{t('proplus.openedTrip.notFound')}</Notice></View>;
  const kind = assistOpenedKind({ invalid: route.kind === 'invalid', openedGate: opened.gate, tripId: settled.tripId });
  if (kind === 'loading') return <View style={pp.content}><ThemedText style={pp.muted}>{t('proplus.ui.loading')}</ThemedText></View>;
  if (kind === 'noTrip') return <View style={pp.content}><NoTripGuide /></View>;
  if (kind === 'notFound' || settled.tripId === null) return notFound;
  const parsed = parseAssistRouteEntry(settled.tripId, useParam, noteParam);
  const entry = parsed !== null && !handled.includes(parsed.key) ? parsed : null;
  return (
    <AssistBody key={`${settled.key}:${settled.tripId}:${attempt}`} tripId={settled.tripId} banner={opened.banner} onRetry={() => setAttempt(attempt + 1)}
      entry={entry} onEntry={onEntry} />
  );
}

type BodyProps = {
  tripId: number; banner: OpenedTripBanner; onRetry: () => void;
  /** まだ始めていない、経路の用途 */
  entry: AssistRouteEntry | null;
  onEntry: (key: string) => void;
};

function AssistBody({ tripId, banner, onRetry, entry, onEntry }: BodyProps) {
  const t = useT();
  const language = useAppLanguage();
  const access = useProPlusAccess();
  const { data, loadStatus, deleteIncomplete, saveUnknown } = useProPlusData();
  const activeTripId = useTripStore((s) => s.activeTrip)?.id ?? null;
  const rateLabels = useRateLabels();
  const now = useNow();
  const nowMs = now.getTime();
  const flow = useApplyFlow();
  const recordStore = useAssistRecords(tripId);
  // 打つたびに全部の記録を作り直さない・数え直さない
  const records = useMemo(() => assistContextRecords(recordStore.rows), [recordStore.rows]);
  const uncategorized = useMemo(() => assistRecordTargets(records, tripId).length, [records, tripId]);

  // 押した文。記録のメモの読み取りはこの文だけ
  const [asked, setAsked] = useState<{ text: string; n: number } | null>(null);
  const [pending, setPending] = useState<number | null>(null);
  const [slow, setSlow] = useState<number | null>(null);
  const [unread, setUnread] = useState(false);
  const [capped, setCapped] = useState(false);
  const [typed, setTyped] = useState('');
  const [destination, setDestination] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  // 同意の保存に失敗した回数（0 は失敗なし。同じ文の 2 回目からも読み上げるため）
  const [consentFailures, setConsentFailures] = useState(0);

  const hub = useTripHub(tripId, { categories: asked !== null && matchRule(asked.text, language)?.rule === 'record_totals' });
  const history = useHistoryMemoSearch(asked?.text ?? '', asked !== null && [...asked.text].length <= 500, asked?.n);
  const names = useAllTripNames();
  // 旅行に入れた「行く国・地域」。読み終えるまでは送る内容を組まない
  const tripRegions = useTripRegions(tripId, TRIP_REGIONS_ACTIVE);
  const regionNames = useMemo(() => tripRegions.codes.map((code) => t(regionNameKey(code))), [tripRegions.codes, t]);
  // 行き先の欄の初めの値
  const regionText = regionNames.reduce((a, b) => (a === '' ? b : t('proplus.ui.listJoin', { a, b })), '');
  // 端末の時刻帯はこの中で読む（描画の直下に置くと、React Compiler が最初の値に固める）
  const { trip, deviceTz } = useMemo(() => {
    const tz = deviceTimeZone();
    return { deviceTz: tz, trip: tripRegions.pending ? null : assistTripOf(hub.base, tripId, data.events, nowMs, tz, regionNames) };
  }, [hub.base, tripId, data.events, nowMs, tripRegions.pending, regionNames]);
  const ended = hub.base.kind === 'trip' && hub.base.trip.ended;
  const assistant = useAssistant({
    access, loadStatus, deleteIncomplete, data, tripId, trip, tripEnded: ended, editable: access === 'full' && !saveUnknown, saveUnknown,
    records, hub, history, saving: flow.busy, save: flow.run,
  }, recordStore);
  const { stage, recordLines } = assistant;
  // Pro+ のデータか記録を書いている
  const busy = flow.busy || assistant.recordBusy;

  useEffect(() => {
    if (pending === null) return undefined;
    const id = setTimeout(() => setSlow(pending), HISTORY_WAIT_MS);
    return () => clearTimeout(id);
  }, [pending]);
  const sent = useRef(0);
  useEffect(() => {
    if (pending === null || asked === null || asked.n !== pending || sent.current === pending) return;
    // 待っている間に確認などへ進んでいたら、後から端末の答えで上書きしない
    if (stage.at !== 'start' && stage.at !== 'local') return;
    // 下見の振り分け：読み込み中の値で答えない。記録のメモを待つのは検索になる答えだけ
    const probe = slow !== pending ? routeConsult({
      text: asked.text, language, state: data, nowMs: Date.now(), history: { status: 'idle' }, hub,
      ai: { access, available: true, regionAllowed: true, online: true, remaining: null, consented: false },
    }) : null;
    const waitsHub = probe?.kind === 'local' && probe.answer.facts.some((f) => f.kind === 'unreadable' && f.state === 'loading');
    const needsHistory = probe !== null && (probe.kind === 'undecided' || (probe.kind === 'local' && probe.answer.rule === null));
    if (slow !== pending && (waitsHub || (needsHistory && history.status === 'loading') || hub.categories.state === 'loading')) return;
    sent.current = pending;
    const missing = history.status === 'loading' || history.status === 'failed';
    const cut = history.status === 'ready' && history.scanCapped;
    void assistant.submit(asked.text).then(() => {
      setUnread(missing);
      setCapped(cut);
      setPending((current) => (current === asked.n ? null : current));
    });
  });

  const asks = useRef(0);
  function ask() {
    const text = typed.trim();
    if (text === '') return;
    Keyboard.dismiss();
    asks.current += 1;
    setAsked({ text, n: asks.current });
    setPending(asks.current);
  }

  // 経路の用途は、旅行の値がそろってから 1 回だけ。先に利用者が何かを始めていたら、始めずに終える
  // この確認の段を経路から開いた（押した時にだけ読む）
  const fromEntry = useRef(false);
  const settledTrip = trip !== null && assistTripSettled(hub.base);
  // 一度でも最初の画面へ来たら（始められなかった時も）、その後の「やめる」は最初の画面へ。下の「始める」より先に流す
  useEffect(() => { if (stage.at === 'start') fromEntry.current = false; });
  useEffect(() => {
    if (entry === null || !settledTrip) return;
    onEntry(entry.key);
    // 質問の欄に打っていたら、その文を置いて別の段へ移らない
    if (stage.at !== 'start' || pending !== null || typed.trim() !== '') return;
    const options = routeStartOptions(entry, assistant.data, tripId);
    if (options === null) return;
    fromEntry.current = true;
    assistant.start(entry.use, options);
  });

  // 端末の答えが出たら、続けて聞く欄は空にする
  const localRoute = stage.at === 'local' ? stage.route : null;
  const [seenRoute, setSeenRoute] = useState(localRoute);
  if (seenRoute !== localRoute) {
    setSeenRoute(localRoute);
    if (localRoute !== null) setTyped('');
  }

  const scroll = useRef<ScrollView>(null);
  const place = `${stage.at}:${stage.at === 'local' ? stage.question : ''}:${assistant.consentOpen}:${assistant.saveConfirm}`;
  useEffect(() => { scroll.current?.scrollTo({ y: 0, animated: false }); }, [place]);

  // 案や段が替わったら、前の保存の失敗の理由を消す
  const { clearErrors } = flow;
  useEffect(() => { clearErrors(); }, [stage, clearErrors]);
  // 結果が不明だった保存は、読み直しで決まる。入っていた・戻っていた時は、前の失敗の文を残さない
  const { lost } = assistant;
  useEffect(() => { if (!saveUnknown && !lost) clearErrors(); }, [saveUnknown, lost, clearErrors]);

  // 保存の途中は、離れる確認を重ねない（途中の印だけを伝える＝外からのリンクで画面を外さない）
  const { isRunning } = flow;
  const { isRecordBusy } = assistant;
  useDiscardGuard(assistant.needsLeaveConfirm && !busy, leaveKeys(stage.at), () => {
    // 外からのリンクで「破棄」して画面が残る時：送っている間は待つのをやめてから、最初の画面へ
    assistant.release();
    reset();
  }, () => isRunning() || isRecordBusy());

  function reset() {
    // 記録へ書いた後は、本体を作り直して読み直す（分類別の合計が、書く前の値のまま答えに出ないように）
    if (assistant.recordWrote) {
      onRetry();
      return;
    }
    assistant.reset();
    setAsked(null);
    setPending(null);
    setTyped('');
    setDestination(null);
    setPicking(false);
  }
  /** 送る内容の確認の「やめる」。経路から開いた時は、元の画面へ戻る */
  function cancelSend() {
    if (fromEntry.current && router.canGoBack()) router.back();
    else reset();
  }
  function confirmDrop(keys: { title: MessageKey; body: MessageKey; keep: MessageKey; leave: MessageKey }, run: () => void) {
    Alert.alert(t(keys.title), t(keys.body), [
      { text: t(keys.keep), style: 'cancel' },
      { text: t(keys.leave), style: 'destructive', onPress: run },
    ]);
  }
  /** 答えは残らないので、捨てる前に 1 回確かめる */
  function another() {
    if (stage.at === 'matches' && assistant.canUndo) confirmDrop(dropKeys(assistant.chosenCount > 0, true), reset);
    else if (assistant.needsLeaveConfirm) confirmDrop(leaveKeys(stage.at), reset);
    else reset();
  }

  /** ほかの道を押したら、待っている質問は取り下げる */
  function leaveAsk(run: () => void) {
    setPending(null);
    run();
  }

  /** 名前の一致の後の「残りを AI に聞く」は、選びを捨てる */
  function askRest() {
    const run = () => leaveAsk(assistant.escalate);
    // 送る物が無ければ、何も捨てないので確かめない
    if (assistant.restReady() && (assistant.chosenCount > 0 || assistant.canUndo)) confirmDrop(dropKeys(assistant.chosenCount > 0, assistant.canUndo), run);
    else run();
  }

  function start(use: AssistStartUse) {
    if (use === 'packing_destination') {
      setPending(null);
      // 国・地域を入れていれば、行き先の初めの値にする（直せる）
      setDestination((v) => (v === null ? regionText : null));
      return;
    }
    if (use === 'note_tidy' && noteChoices(data, tripId).length > 0) {
      setPending(null);
      setPicking((v) => !v);
      return;
    }
    leaveAsk(() => assistant.start(use));
  }

  const hubRate = hub.base.kind === 'trip' && hub.base.rate.state === 'ready' ? hub.base.rate.value : null;
  const tripName = hub.base.kind === 'trip' ? hub.base.trip.name : null;
  const today = hub.plus.kind === 'ready' ? hub.plus.today?.date ?? null : null;
  const { categories } = hub;
  // 案と保存の結果は、hook が見ているデータで描く（書いている間は、押した時の物）
  const shown = assistant.data;
  const view = useMemo<AssistViewContext>(() => ({
    data: shown, tripId, activeTripId, t, language, deviceTz, nowMs, rateLabels, names: { status: names.status, trips: names.trips },
    timeOf: (e: Parameters<typeof formatEventTimeLocal>[0]) => formatEventTimeLocal(e, t, REGION_FORMAT.clock, language),
    tripName, today, hubRate, categories, recordLines,
  }), [shown, tripId, activeTripId, t, language, deviceTz, nowMs, rateLabels, names.status, names.trips, tripName, today, hubRate, categories, recordLines]);
  // 打つたびには作り直さない
  const answerView = useMemo(
    () => (stage.at === 'local' && stage.route.kind === 'local' ? localView(view, stage.question, stage.route.answer, unread) : null),
    [view, stage, unread],
  );

  if (hub.base.kind === 'missing') return <View style={pp.content}><Notice tone="danger">{t('proplus.openedTrip.notFound')}</Notice></View>;

  const openedBanner = openedTripBannerMessage(banner);
  const offered = offerBlock(assistant.block, assistant.quotaFailure);
  // 旅行の行が読めるまでは、送る内容を作れない。押せない理由も出す
  const offerDisabled = trip === null || blocksAsk(offered);
  const reason = blockText(offered, t)
    ?? (trip !== null ? null : t(hub.base.kind === 'failed' ? 'proplus.ask.unreadable' : 'proplus.ui.loading'));
  // 前の相談の返事を待っている・届いた後は、「まだ何も送っていません」と言わない
  const untouched = !assistant.waitingPrevious && assistant.notice?.kind !== 'discarded';
  const notice = assistant.notice;
  // 使えない理由の文をその段が出している時だけ、同じ知らせを重ねない
  const reasonShown = stage.at === 'local' || stage.at === 'matches' || stage.at === 'confirm';
  const noticeLine = notice === null || (reasonShown && notice.kind === 'block' && notice.block === assistant.block) ? null : noticeText(notice, t);
  const noticeBox = noticeLine === null ? null : (
    <View accessibilityLiveRegion="polite">
      <Notice>{noticeLine}</Notice>
    </View>
  );
  // 質問の欄のある段は、欄の近くに出す
  const askShown = !assistant.consentOpen && (stage.at === 'start' || stage.at === 'local');
  const askBox = (label: string) => (
    <AssistAskBox label={label} value={typed} onChange={setTyped} onAsk={ask} busy={pending !== null} blank={typed.trim() === ''} keyboardBarId={KEYBOARD_BAR_ID} />
  );
  const again = <GhostButton title={t('proplus.assist.another')} tone="primary" onPress={another} disabled={busy} />;
  // 保存の結果が不明の間は、知らせは画面の上の 1 つだけ
  // 読むのは下の 1 か所（何件でも 1 回。置き場が替わっても読み直さない）
  const saveLines = saveUnknown ? [] : flow.errors.map((e) => (assistant.undoing && e === t('proplus.error.saveFailed') ? t('proplus.assist.undo.failed') : e));
  const saveErrors = saveLines.map((line, n) => <Notice key={`${n}:${line}`} tone="danger" quiet>{line}</Notice>);
  // 書いている間・結果が不明の間は、入ったとも戻ったとも言わない
  const unsettled = saveUnknown || busy;

  /** 案の一覧と、その下の保存の道（答え・名前の一致で同じ） */
  function proposals() {
    const rows = assistant.drafts;
    const views = draftViews(view, rows, unsettled);
    const selectable = views.some((v) => v.selectable);
    const reason = selectable || assistant.savedCount > 0 ? writeBlockText(assistant.writeBlock, t) : null;
    const { listed, undone, recordResult } = assistant;
    const recordText = recordResult === null ? null : recordResultLines(recordResult, t);
    return (
      <>
        {!unsettled && (
          <AssistSavedBox
            added={recordResult?.kind === 'add' ? recordText ?? [] : listed === null ? [] : appliedLines(view, listed)}
            canUndo={assistant.canUndo}
            destinations={savedDestinations(rows, tripId, t)}
            undone={recordResult?.kind === 'undo' ? recordText ?? [] : undone === null ? [] : undoneLines(view, undone)}
            onUndo={() => { clearErrors(); assistant.undo(); }}
          />
        )}
        {saveErrors}
        {assistant.recordUnknown && <SecondaryButton title={t('proplus.ui.tripLoadRetry')} onPress={assistant.reloadRecords} />}
        <AssistDraftList drafts={views} onToggle={(key) => { clearErrors(); assistant.toggle(key); }} />
        {reason !== null && <Notice tone="danger">{reason}</Notice>}
        {selectable && (
          <PrimaryButton title={t('proplus.assist.save.review', { count: assistant.chosenCount })} onPress={() => { clearErrors(); assistant.askSave(); }} disabled={!assistant.canAsk} />
        )}
      </>
    );
  }

  function body() {
    if (assistant.consentOpen) {
      return (
        <AssistConsentBox
          failed={consentFailures > 0}
          attempt={consentFailures}
          onAgree={() => { void assistant.agree().then((ok) => setConsentFailures((n) => (ok ? 0 : n + 1))); }}
          onDecline={() => { setConsentFailures(0); assistant.closeConsent(); }}
        />
      );
    }
    if (assistant.saveConfirm) {
      const rows = assistant.drafts.filter((r) => r.draft.selected && r.savable && !r.saved);
      return (
        <>
          {openedBanner === null && tripId !== activeTripId && tripName !== null && <Notice>{t('proplus.openedTrip.other', { name: tripName })}</Notice>}
          {saveErrors}
          <AssistSaveConfirm
            drafts={draftViews(view, rows, unsettled)}
            saveLabel={t(saveLabelKey(rows))}
            canSave={assistant.canSave}
            busy={busy}
            keyboardBarId={KEYBOARD_BAR_ID}
            onEdit={(key, patch) => { clearErrors(); assistant.edit(key, patch); }}
            onSave={assistant.confirmSave}
            onBack={() => { clearErrors(); assistant.cancelSave(); }}
          />
        </>
      );
    }
    switch (stage.at) {
      case 'start': {
        // 経路の用途を始める前に、最初の画面を見せない（読めない時は、下の失敗と「もう一度」）
        if (entry !== null && (hub.base.kind === 'loading' || (hub.base.kind === 'trip' && !settledTrip))) {
          return <ThemedText style={pp.muted}>{t('proplus.ui.loading')}</ThemedText>;
        }
        const head = startHead(hub.base, tripId, t);
        const remaining = remainingText(assistant.quota, t);
        return (
          <>
            {head !== null && (
              <SectionCard>
                <ThemedText>{head.name}</ThemedText>
                <ThemedText style={pp.muted}>{joinSubParts([head.period, head.badge], t)}</ThemedText>
              </SectionCard>
            )}
            {hub.base.kind === 'loading' && <ThemedText style={pp.muted}>{t('proplus.ui.loading')}</ThemedText>}
            {hub.base.kind === 'failed' && (
              <>
                <Notice tone="danger">{t('tripCsvExport.failed')}</Notice>
                <SecondaryButton title={t('tripCsvExport.retry')} onPress={onRetry} />
              </>
            )}
            <ThemedText style={pp.h2} accessibilityRole="header">{t('proplus.assist.intro.heading')}</ThemedText>
            <ThemedText style={pp.muted}>{t('proplus.assist.intro.scope')}</ThemedText>
            <ThemedText style={pp.muted}>{t('proplus.assist.intro.newTrip')}</ThemedText>
            <SectionCard padding={0}>
              {startUseRows(hub.plus, data, tripId, t, { status: recordStore.status, count: uncategorized, readOnly: recordStore.readOnly }).map((row) => (
                <View key={row.use}>
                  <SettingRow label={row.label} shrinkValue onPress={trip === null || row.disabled ? undefined : () => start(row.use)}
                    expanded={row.use === 'packing_destination' ? destination !== null
                      : row.use === 'note_tidy' && noteChoices(data, tripId).length > 0 ? picking : undefined} />
                  {row.sub !== null && <ThemedText style={[pp.muted, { paddingHorizontal: spacing.lg }]}>{row.sub}</ThemedText>}
                  {row.use === 'packing_destination' && destination !== null && (
                    <View style={pp.content}>
                      <FormInput label={t('proplus.assist.start.destinationLabel')} accessibilityLabel={t('proplus.assist.start.destinationLabel')} value={destination}
                        onChangeText={setDestination} maxLength={500} inputAccessoryViewID={KEYBOARD_BAR_ID} />
                      <PrimaryButton title={t('proplus.assist.start.destinationSend')} onPress={() => { Keyboard.dismiss(); leaveAsk(() => assistant.start('packing_destination', { question: destination })); }} />
                    </View>
                  )}
                  {row.use === 'note_tidy' && picking && (
                    <View style={pp.content}>
                      {noteChoices(data, tripId).map((n) => <Row key={n.id} title={n.title} onPress={() => leaveAsk(() => assistant.start('note_tidy', { note: { id: n.id } }))} />)}
                    </View>
                  )}
                </View>
              ))}
            </SectionCard>
            {noticeBox}
            {askBox(t('proplus.assist.ask.heading'))}
            {remaining !== null && <ThemedText style={pp.muted}>{remaining}</ThemedText>}
          </>
        );
      }
      case 'local': {
        const { route, question } = stage;
        const answer = answerView;
        const searched = route.kind !== 'local' || route.answer.rule === null;
        const handoff = handoffRow(route.handoff, tripId, t);
        return (
          <>
            <ThemedText>{question}</ThemedText>
            <SectionCard>
              {answer === null ? (
                <>
                  <ThemedText style={pp.h2} accessibilityRole="header">{t('proplus.assist.local.offerNone')}</ThemedText>
                  {unread && <ThemedText style={pp.muted}>{t('proplus.assist.local.historyUnread')}</ThemedText>}
                </>
              ) : (
                <>
                  <ThemedText style={pp.h2} accessibilityRole="header">{answer.heading}</ThemedText>
                  <ThemedText style={pp.muted}>{joinSubParts([answer.tripName, answer.scope], t)}</ThemedText>
                  <AssistLines lines={answer.lines} />
                </>
              )}
              {capped && searched && <ThemedText style={pp.muted}>{t('proplus.search.history.scanCapped')}</ThemedText>}
            </SectionCard>
            <AssistOfferBox button={t('proplus.assist.offer.button')} untouched={untouched} reason={reason} disabled={offerDisabled} onPress={() => leaveAsk(assistant.escalate)} />
            {handoff !== null && <AssistLines lines={[handoff]} />}
            {noticeBox}
            {askBox(t('proplus.assist.ask.followUp'))}
            {again}
          </>
        );
      }
      case 'matches':
        return (
          <>
            <ThemedText style={pp.h2} accessibilityRole="header">{t('proplus.assist.matches.heading')}</ThemedText>
            {proposals()}
            <AssistOfferBox button={t('proplus.assist.matches.rest')} untouched={untouched} reason={reason} disabled={offerDisabled || busy} onPress={askRest} />
            {again}
          </>
        );
      case 'confirm': {
        const send = sendView({ block: assistant.block, quota: assistant.quota, quotaFailure: assistant.quotaFailure, waitingPrevious: assistant.waitingPrevious, unasked: assistant.unasked, t });
        return (
          <>
            <ThemedText style={pp.h2} accessibilityRole="header">{t('proplus.assist.confirm.heading')}</ThemedText>
            <ThemedText style={pp.muted}>{t('proplus.assist.confirm.only')}</ThemedText>
            <AssistPreviewList view={previewView(stage.plan, t)} />
            {tripRegions.failed && ASSIST_USE_RULES[stage.plan.use].sections.includes('trip') && <ThemedText style={pp.muted}>{t('tripRegions.loadFailed')}</ThemedText>}
            {assistant.canDropRegions() && <SecondaryButton title={t('proplus.assist.confirm.dropRegions')} onPress={assistant.dropRegions} />}
            <AssistSendBox view={send} onCancel={cancelSend} onSend={() => { void assistant.send(); }} onRetryQuota={() => { void assistant.retryQuota(); }} />
          </>
        );
      }
      case 'sending':
        return (
          <SectionCard>
            <View accessibilityLiveRegion="polite">
              <ThemedText style={pp.h2}>{t('proplus.assist.sending.thinking')}</ThemedText>
              <ThemedText style={pp.muted}>{t('proplus.assist.sending.wait')}</ThemedText>
              <Announce message={`${t('proplus.assist.sending.thinking')}\n${t('proplus.assist.sending.wait')}`} />
            </View>
            <ThemedText style={pp.muted}>{t('proplus.assist.sending.charge')}</ThemedText>
            <SecondaryButton title={t('proplus.assist.stop')} onPress={assistant.release} />
          </SectionCard>
        );
      case 'failed': {
        const failure = failureView(stage.judgement, t);
        return (
          <>
            <View accessibilityLiveRegion="polite">
              <Notice tone="danger" quiet>{failure.text}</Notice>
              <Announce message={failure.text} />
            </View>
            {failure.charge !== null && <ThemedText style={pp.muted}>{failure.charge}</ThemedText>}
            {assistant.waitingPrevious && <ThemedText style={pp.muted}>{t('proplus.assist.error.busy')}</ThemedText>}
            {failure.retry && <PrimaryButton title={t('aiTranslate.recovery.retry')} onPress={() => { void assistant.send(); }} disabled={assistant.waitingPrevious} />}
            {again}
          </>
        );
      }
      case 'answer': {
        const links = linkLines(view, stage.links);
        return (
          <>
            <SectionCard>
              <ThemedText style={pp.h2} accessibilityRole="header">{t('proplus.assist.answer.heading')}</ThemedText>
              <ThemedText>{stage.answer}</ThemedText>
            </SectionCard>
            {links.length > 0 && (
              <>
                <ThemedText style={pp.h2} accessibilityRole="header">{t('proplus.assist.answer.links')}</ThemedText>
                <SectionCard><AssistLines lines={links} /></SectionCard>
              </>
            )}
            {proposals()}
            {stage.discarded > 0 && <ThemedText style={pp.muted}>{t('proplus.assist.answer.discarded', { count: stage.discarded })}</ThemedText>}
            <ThemedText style={pp.muted}>{t('proplus.assist.answer.mayBeWrong')}</ThemedText>
            {again}
          </>
        );
      }
    }
  }

  return (
    <>
      <ScrollView
        ref={scroll}
        style={pp.screen}
        contentContainerStyle={pp.content}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        keyboardDismissMode="interactive">
        {saveUnknown && <Notice tone="danger">{t(EDIT_WRITE_NOTICE_KEYS.saveUnknown)}</Notice>}
        {openedBanner !== null && <Notice>{t(openedBanner.key, openedBanner.params)}</Notice>}
        {/* 置き場は段で替わるので、読むのはここの 1 か所（置き場ごとに読むと、同じ文を読み直す） */}
        <Announce message={noticeLine} />
        <ProPlusAnnounce lines={saveLines} token={flow.errors} />
        {!askShown && noticeBox}
        {body()}
      </ScrollView>
      <KeyboardDoneBar id={KEYBOARD_BAR_ID} />
    </>
  );
}
