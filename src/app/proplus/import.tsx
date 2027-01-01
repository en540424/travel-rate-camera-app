/**
 * PP-09-B「貼り付けて追加」：地図のリンクを貼り、確認して、場所（と予定）を 1 回の保存で登録する。
 * PP-09-A の旅程の読み取り（AI）は `hooks/use-itinerary-import.ts`・`components/proplus/itinerary-*.tsx`。公開の門（`SHOW_ITINERARY_IMPORT`）が閉じた Build では、この画面の動きは変わらない。
 * 読み取った下書きの保存も、ここの `flow.run` だけ（利用者が「追加」を押した時）
 * - 経路の引数は `tripId` と入り口の固定の値 `from=map` だけ。貼る文・URL は経路で受けない
 * - クリップボードは公式の貼り付けボタンを押した時だけ受ける（開いただけでは読まない）。URL の文字は、取り込んだ後は画面に出さない
 * - 状態・入力の直し方・押せるかは `lib/proplus/import-screen-core.ts`、保存の形は `import-core.ts`、結果から「戻る・残って理由を出す」は `useApplyFlow`
 * - 旅行の決め方は予定の追加と同じ（経路の旅行が先・開いた時の旅行に固定・終了した旅行にも追加できる）
 * - 入力がある間は、権利の失効・読み込みの停止などでもフォームを畳まない
 * - 入力がある時に戻ると「破棄しますか？」を聞く（H-X50・`useDiscardGuard`）
 * - 共有の受け箱から開いた時（`from=share`・PP-09-C）は、1 件目を貼り付けと同じ道で入れる。その 1 件は、中身を全部保存した後か「捨てる」で消して次へ（残りがある保存では消さずに戻る）。別の画面の保存で作り直すのは、利用者が変えていないフォームだけ
 */
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Alert, ScrollView, Switch, View } from 'react-native';

import { FeatureCard } from '@/components/domain/FeatureHead';
import { ItineraryReadPanel } from '@/components/proplus/itinerary-read-panel';
import { ItineraryReview } from '@/components/proplus/itinerary-review';
import { MapLinkPasteButton } from '@/components/proplus/map-link-paste-button';
import { NoTripGuide } from '@/components/proplus/no-trip-guide';
import { AccessNotice, Chip, joinSubParts, Notice, pp, ProPlusError } from '@/components/proplus/proplus-ui';
import { ThemedText } from '@/components/themed-text';
import { FormInput } from '@/components/ui/FormInput';
import { KeyboardDoneBar } from '@/components/ui/KeyboardDoneBar';
import { PrimaryButton } from '@/components/ui/PrimaryButton';
import { SecondaryButton } from '@/components/ui/SecondaryButton';
import { useApplyFlow, type ApplyFlow } from '@/hooks/use-apply-flow';
import { useDiscardGuard } from '@/hooks/use-discard-guard';
import { useItineraryImport } from '@/hooks/use-itinerary-import';
import { useOpenedTrip } from '@/hooks/use-opened-trip';
import { useProPlusAccess, useProPlusData } from '@/hooks/use-proplus';
import { useT } from '@/i18n';
import { deviceTimeZone } from '@/lib/proplus/device-services';
import { EDIT_WRITE_NOTICE_KEYS } from '@/lib/proplus/edit-screen-common-core';
import { eventFormTrip, eventLastTz, eventLengthLine, eventNeedsZoneCheck, eventPreviousZones, eventTripRange, eventZoneCheckAlert, openEventDraft, showEndZone, todayLocalDate, zoneCandidates } from '@/lib/proplus/events-screen-core';
import { buildImportOp, importDraftProblems, linkFormAllDay, linkFormHasMemo, linkFormTimes, linkFormTitle, type ImportEntry } from '@/lib/proplus/import-core';
import {
  applyImportPatch, EMPTY_IMPORT_DRAFT, importActiveForm, importControls, importHasInput, importLeaveNeedsConfirm, importNameCandidate, importPlaceView, importScreenView, importSubmit, importTextIssues,
  linkChoices, parseImportEntry, resolveImportEdit, type ImportEditState, type ImportPatch, type ImportScreenDraft,
} from '@/lib/proplus/import-screen-core';
import { itineraryHasWork, itineraryLeaveGuard, itineraryTookAll, type ItineraryForward } from '@/lib/proplus/itinerary-screen-core';
import {
  initialOpenedPin, openedTripBannerMessage, openedTripView, parseRouteTripId, routeTripParams, settleOpenedPin, type OpenedPin, type OpenedTripBanner, type OpenedTripLoad,
} from '@/lib/proplus/opened-trip-core';
import { createTapGate } from '@/lib/proplus/screen-flow-core';
import { inboxInputText, inboxItemLinks, inboxLinkCompletes, isShareEntry, type InboxItem } from '@/lib/proplus/share-inbox-core';
import { EVENT_KIND_KEYS, EVENT_KINDS } from '@/lib/proplus/trip-events-core';
import { consumeSharedItem, useShareInboxStore } from '@/stores/share-inbox-store';
import { useTripStore } from '@/stores/trip-store';
import { featureColor } from '@/theme/tokens';

const KEYBOARD_BAR_ID = 'proplus-import';

export default function ImportScreen() {
  const access = useProPlusAccess();
  const { tripId: tripParam, from } = useLocalSearchParams<{ tripId?: string | string[]; from?: string | string[] }>();
  const { loadStatus, deleteIncomplete, saveUnknown } = useProPlusData();
  const activeTrip = useTripStore((s) => s.activeTrip);
  const activeTripId = activeTrip?.id ?? null;
  const route = parseRouteTripId(tripParam);
  const loadedTrip = useOpenedTrip(route);
  const opened = openedTripView({ route, activeTrip, loaded: loadedTrip });
  // 追加先は開いた時の旅行に固定する（予定の追加と同じ）。経路の引数が変わったら、固定も入力も捨てる
  const [pin, setPin] = useState<OpenedPin>(() => initialOpenedPin(activeTripId, route));
  const settledPin = settleOpenedPin(pin, activeTripId, route);
  if (settledPin !== pin) setPin(settledPin);
  const openedTripId = settledPin.tripId;
  const flow = useApplyFlow({ fallback: { pathname: '/proplus/schedule', params: routeTripParams(route) } });
  const state = resolveImportEdit({ access, loadStatus, deleteIncomplete, saveUnknown, tripId: openedTripId, openedGate: opened.gate });
  // 受け箱の 1 件が消えたら、フォームを作り直して次へ進む（別の画面で保存された時も同じ）。最後の 1 件をこの画面で保存して戻る間（`busy` のまま）は作り直さない
  const fromShare = isShareEntry(from);
  const consumedCount = useShareInboxStore((s) => s.consumed.size);
  const sharedLeft = useShareInboxStore((s) => s.items.length);
  const consumedIds = useShareInboxStore((s) => s.consumed);
  const [round, setRound] = useState({ consumed: consumedCount, form: 0 });
  // `own`：このフォームの保存・破棄で消す 1 件。`touched`：このフォームを利用者が変えた
  const [own, setOwn] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);
  const ownDone = own !== null && consumedIds.has(own);
  // 保存が失敗した：このフォームが消す物は無い
  if (own !== null && !ownDone && !flow.busy) setOwn(null);
  if (fromShare && round.consumed !== consumedCount && (sharedLeft > 0 || !flow.busy)) {
    const redo = ownDone || !touched;
    setRound({ consumed: consumedCount, form: redo ? round.form + 1 : round.form });
    if (redo) {
      setOwn(null);
      setTouched(false);
    }
  }

  // 外からのリンクで「破棄」した時は、フォームを作り直す（共有の受け箱から開いた時は、1 件目が入り直す）
  function discardForm() {
    flow.clearErrors();
    setRound({ consumed: consumedCount, form: round.form + 1 });
    setOwn(null);
    setTouched(false);
  }

  return (
    <ImportForm
      onDiscard={discardForm}
      key={`import:${settledPin.key}:${round.form}`}
      fromShare={fromShare}
      onOwn={setOwn}
      onTouched={setTouched}
      state={state}
      tripId={openedTripId}
      entry={parseImportEntry(from)}
      banner={opened.banner}
      openedLoad={loadedTrip}
      flow={flow}
    />
  );
}

type FormProps = {
  state: ImportEditState;
  tripId: number | null;
  entry: ImportEntry;
  banner: OpenedTripBanner;
  openedLoad: OpenedTripLoad;
  flow: ApplyFlow;
  fromShare: boolean;
  onOwn: (id: string) => void;
  onTouched: (touched: true) => void;
  onDiscard: () => void;
};

function ImportForm({ state, tripId: openedTripId, entry, banner, openedLoad, flow, fromShare, onOwn, onTouched, onDiscard }: FormProps) {
  // 開いた時に固定した旅行。下の部品へは `openedTripId` の名前のまま渡す
  const tripId = openedTripId;
  const t = useT();
  const access = useProPlusAccess();
  const { data } = useProPlusData();
  const activeTrip = useTripStore((s) => s.activeTrip);
  const warnGate = useRef(createTapGate(Date.now));
  // 予定の日付の初期値に使う今日（画面を開いた時）
  const [today] = useState(() => todayLocalDate(new Date()));
  const [draft, setDraft] = useState<ImportScreenDraft>(EMPTY_IMPORT_DRAFT);
  // 一度「追加」を押した後は、足りない所の理由を出し続ける
  const [checked, setChecked] = useState(false);
  // このフォームに入れた受け箱の 1 件と、その後に利用者が欄を打ち替えたか
  const [shared, setShared] = useState<InboxItem | null>(null);
  const [retyped, setRetyped] = useState(false);
  // 欄・候補・予定の項目を利用者が変えた
  const [edited, setEdited] = useState(false);
  const sharedItems = useShareInboxStore((s) => s.items);
  const sharedNext = sharedItems[0];
  const consumed = useShareInboxStore((s) => s.consumed);
  const sharedWaiting = shared !== null && !consumed.has(shared.id);
  const savedLinks = useShareInboxStore((s) => s.savedLinks);
  const formTrip = tripId === null ? null : eventFormTrip({ formTripId: tripId, activeTrip, loaded: openedLoad });
  const tripRange = tripId === null ? undefined : eventTripRange({ formTripId: tripId, activeTrip: formTrip });
  const deviceTz = deviceTimeZone();
  const lastTz = eventLastTz(data.events, tripId);
  const context = tripId === null ? null : {
    entry,
    eventBase: openEventDraft({ event: null, dateParam: undefined, formTrip, lastTz, deviceTz, today }),
    tripId,
    places: data.places,
  };
  // 時刻帯の確かめ（予定の画面と同じ決まり。H-X87）。リンクの確認の欄ができた時に、引き継ぐ前の予定が無ければ、そこに入った端末の時刻帯を控える（null＝引き継ぎ）
  const [zoneBase, setZoneBase] = useState<string | null>();
  if (zoneBase === undefined && draft.form !== null) setZoneBase(lastTz === undefined ? draft.form.tz : null);
  const zoneChosen = useRef(false);
  const zoneAskGate = useRef(createTapGate(Date.now));
  const tzInput = useRef<{ focus(): void } | null>(null);
  const writable = state.kind === 'form' && state.editable;
  const itinerary = useItineraryImport({
    writable, saving: flow.busy, tripId, activeTrip, openedLoad, draft, forward, events: data.events, places: data.places, today, deviceTz, check: importDraftProblems,
  });
  const view = importScreenView(state, importHasInput(draft) || itineraryHasWork(itinerary.screen));
  // 下の早い return より前で呼ぶ（書けなくなって入力を残している間も確認する）
  const guard = itineraryLeaveGuard(itinerary.screen, importLeaveNeedsConfirm(draft, flow.busy), flow.busy, itinerary.reading);
  // 共有の 1 件を開いて何も変えていない間は聞かない（戻っても受け箱に残る）
  const untouched = sharedWaiting && !retyped && !edited && !flow.busy && !itinerary.reading && itinerary.screen.review === null;
  useDiscardGuard(guard.active && !untouched, guard.keys, onDiscard, flow.isRunning);
  const touched = edited || retyped || itinerary.reading || itinerary.screen.review !== null;
  useEffect(() => {
    if (touched) onTouched(true);
  }, [touched, onTouched]);

  /** 読み取りの対象でない文は、今までどおり「貼り付けて追加」の下書きへ */
  function forward(input: NonNullable<ItineraryForward>) {
    if (input.kind === 'type') setDraft((d) => applyImportPatch(d, { kind: 'type', text: input.text }, writable));
    else setDraft((d) => applyImportPatch(d, { kind: 'paste', text: input.text, context, at: input.at }, writable));
  }

  // 書けるようになってから、貼り付けと同じ道で 1 回だけ入れる。利用者の入力がある時は入れない
  if (fromShare && shared === null && sharedNext !== undefined && writable && context !== null && !flow.busy && !importHasInput(draft) && !itineraryHasWork(itinerary.screen)) {
    setShared(sharedNext);
    itinerary.input({ kind: 'paste', text: inboxInputText(sharedNext), at: 0 });
  }

  /** この保存で消す受け箱の 1 件（入れた物でない内容の保存では null） */
  function sharedIdFor(matches: boolean): string | null {
    return shared !== null && sharedWaiting && matches ? shared.id : null;
  }

  /** 次の 1 件があれば、戻らずにこの画面で続ける */
  function moreShared(id: string | null): boolean {
    return id !== null && sharedItems.some((i) => i.id !== id);
  }

  function confirmDiscard() {
    if (shared === null || flow.busy || itinerary.reading || !writable) return;
    const id = shared.id;
    Alert.alert(t('shareInbox.discard.title'), t('shareInbox.discard.body'), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('shareInbox.discard'), style: 'destructive', onPress: () => { onOwn(id); consumeSharedItem(id); flow.clearErrors(); } },
    ]);
  }

  if (view.kind === 'hidden') return null;
  if (view.kind === 'loading') return <View style={pp.content}><ThemedText style={pp.muted}>{t('proplus.ui.loading')}</ThemedText></View>;
  if (view.kind === 'noTrip') return <View style={pp.content}><NoTripGuide /></View>;
  if (view.kind !== 'form') {
    return (
      <ScrollView style={pp.screen} contentContainerStyle={pp.content}>
        {view.kind === 'blocked' ? <AccessNotice access={access} blocked={view.reason} /> : <AccessNotice access={access} />}
        {view.kind === 'writeBlocked' && <Notice tone="danger">{t(EDIT_WRITE_NOTICE_KEYS[view.notice])}</Notice>}
        {view.kind === 'tripNotFound' && <Notice tone="danger">{t('proplus.openedTrip.notFound')}</Notice>}
      </ScrollView>
    );
  }

  const lock = view.lock;
  // 画面が読み取りの対象の文を持っている間は、リンクの登録の欄を出さない
  const held = itinerary.screen.held;
  const form = held === null ? importActiveForm(draft) : null;
  const previousZones = eventPreviousZones(data.events, tripId, deviceTz);
  // 終わりの欄の出し分けと長さの行は、下書きと同じ「終日かどうか」で見る
  const times = form === null ? null : linkFormTimes(form);
  const length = times === null ? null : eventLengthLine(times, t);
  const submit = form === null || tripId === null ? null : importSubmit({ form, tripId, places: data.places, events: data.events, tripRange, t });
  const placeView = form === null || tripId === null ? null : importPlaceView(form, data.places, tripId, flow.busy);
  const controls = importControls({ editable: view.editable, busy: flow.busy, hasWork: submit?.hasWork === true, blocked: placeView !== null && placeView.issue !== null });
  const change = (patch: ImportPatch) => {
    if (patch.kind !== 'commit') setEdited(true);
    if (patch.kind === 'form' && patch.patch.tz !== undefined) zoneChosen.current = true;
    setDraft((d) => applyImportPatch(d, patch, controls.fieldsEditable));
  };
  const choices = linkChoices(draft.pasted);
  const candidate = importNameCandidate(draft.pasted, draft.url);
  const openedBanner = openedTripBannerMessage(banner);
  const inputLabel = t(itinerary.offered ? 'proplus.itinerary.input.label' : 'proplus.import.input.label');
  const inputEditable = controls.fieldsEditable && !itinerary.reading;
  // 旅程として読み取れる時は、「地図のリンクが見つかりません」を出さない
  const textIssues = held === null ? importTextIssues(draft).filter((k) => !(itinerary.readView.show && k === 'proplus.mapLink.none')) : [];

  function commit() {
    if (!controls.saveEnabled) return;
    if (tripId === null || submit === null) return;
    const drafts = submit.drafts;
    // この 1 件のリンクなら覚える（`sharedLink`）。全部そろう保存だけが、覚えずに消す
    const sharedLink = form !== null && shared !== null && inboxItemLinks(shared).includes(form.link.url) ? form.link.url : null;
    const sharedItemId = sharedIdFor(sharedLink !== null);
    const done = sharedItemId !== null && shared !== null && sharedLink !== null && inboxLinkCompletes(shared, sharedLink, savedLinks.get(shared.id)) ? sharedItemId : null;
    const leaveOnSuccess = !moreShared(done);
    if (done !== null) onOwn(done);
    flow.run(buildImportOp({ tripId, drafts, tripRange }), { leaveOnSuccess, requireTripId: tripId, sharedItemId, sharedLink: done === null ? sharedLink : null });
    if (submit.warnings.length > 0 && warnGate.current.tap()) Alert.alert(t('proplus.event.warning.title'), submit.warnings.join('\n'));
  }

  function confirmSave() {
    if (!controls.saveEnabled || submit === null) return;
    setChecked(true);
    if (submit.errors.length > 0) return;
    const event = submit.drafts[0].event;
    if (event === null || tripId === null || !zoneBase || !eventNeedsZoneCheck({ deviceDefault: true, chosen: zoneChosen.current, draft: event, tripId, tripRange, deviceTz: zoneBase, t })) {
      confirmDuplicate();
      return;
    }
    if (!zoneAskGate.current.tap()) return;
    const ask = eventZoneCheckAlert({
      tz: zoneBase, t,
      onChoose: () => { change({ kind: 'form', patch: { tz: '' } }); tzInput.current?.focus(); },
      onKeep: () => { zoneChosen.current = true; confirmDuplicate(); },
    });
    Alert.alert(ask.title, ask.body, ask.buttons);
  }

  function confirmDuplicate() {
    if (submit === null) return;
    if (submit.duplicate === null) {
      commit();
      return;
    }
    Alert.alert(t('proplus.event.duplicate.title'), t('proplus.event.duplicate.body', submit.duplicate), [
      { text: t('proplus.event.duplicate.cancel'), style: 'cancel' },
      { text: t('proplus.event.duplicate.confirm'), onPress: commit },
    ]);
  }

  /** 読み取った下書きの追加。直している行の反映と、押せるかの確かめは `pressAdd` */
  function addItinerary() {
    if (!writable || flow.busy || tripId === null) return;
    const drafts = itinerary.pressAdd();
    if (drafts === null) return;
    const sharedItemId = sharedIdFor(!retyped && itineraryTookAll(itinerary.screen, drafts));
    const leaveOnSuccess = !moreShared(sharedItemId);
    if (sharedItemId !== null) onOwn(sharedItemId);
    flow.run(buildImportOp({ tripId, drafts, tripRange: itinerary.tripRange }), { leaveOnSuccess, requireTripId: tripId, sharedItemId });
  }

  // 書けない間（失効・閲覧のみ・読めない）は出さない（期限のほかは何も消さない）
  const discardButton = sharedWaiting && writable && <SecondaryButton title={t('shareInbox.discard')} onPress={confirmDiscard} disabled={flow.busy || itinerary.reading} />;

  if (itinerary.view !== null && openedTripId !== null) {
    return (
      <>
      <ScrollView
        style={pp.screen}
        contentContainerStyle={pp.content}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        keyboardDismissMode="interactive">
        {lock?.kind === 'blocked' ? <AccessNotice access={access} blocked={lock.reason} /> : <AccessNotice access={access} />}
        {lock?.kind === 'writeBlocked' && <Notice tone="danger">{t(EDIT_WRITE_NOTICE_KEYS[lock.notice])}</Notice>}
        {lock?.kind === 'tripNotFound' && <Notice tone="danger">{t('proplus.openedTrip.notFound')}</Notice>}
        {openedBanner !== null && <Notice>{t(openedBanner.key, openedBanner.params)}</Notice>}
        <ItineraryReview itinerary={itinerary} view={itinerary.view} places={data.places} tripId={openedTripId} deviceTz={deviceTz} previousZones={previousZones}
          editable={writable} busy={flow.busy} keyboardBarId={KEYBOARD_BAR_ID} onAdd={addItinerary} />
        <ProPlusError quiet={lock?.kind === 'writeBlocked'} token={flow.errors}>{flow.errors}</ProPlusError>
        {discardButton}
      </ScrollView>
      <KeyboardDoneBar id={KEYBOARD_BAR_ID} />
      </>
    );
  }

  return (
    <>
    <ScrollView
      style={pp.screen}
      contentContainerStyle={pp.content}
      keyboardShouldPersistTaps="handled"
      automaticallyAdjustKeyboardInsets
      keyboardDismissMode="interactive">
      {lock?.kind === 'blocked' ? <AccessNotice access={access} blocked={lock.reason} /> : <AccessNotice access={access} />}
      {lock?.kind === 'writeBlocked' && <Notice tone="danger">{t(EDIT_WRITE_NOTICE_KEYS[lock.notice])}</Notice>}
      {lock?.kind === 'tripNotFound' && <Notice tone="danger">{t('proplus.openedTrip.notFound')}</Notice>}
      {openedBanner !== null && <Notice>{t(openedBanner.key, openedBanner.params)}</Notice>}
      <FeatureCard feature="schedule" title={inputLabel}>
        <FormInput accessibilityLabel={inputLabel} value={held ?? draft.text} onChangeText={(v) => { setRetyped(true); itinerary.input({ kind: 'type', text: v }); }} onBlur={() => { if (held === null) change({ kind: 'commit', context }); }}
          editable={inputEditable} placeholder={t('proplus.import.input.placeholder')} multiline autoCapitalize="none" autoCorrect={false} inputAccessoryViewID={KEYBOARD_BAR_ID} />
      </FeatureCard>
      {inputEditable && <MapLinkPasteButton onPaste={(text) => { setRetyped(true); itinerary.input({ kind: 'paste', text, at: Date.now() }); }} />}
      <ItineraryReadPanel itinerary={itinerary} tripId={openedTripId} />
      <ProPlusError onAppear>{textIssues.map((k) => t(k))}</ProPlusError>
      {held === null && draft.notices.map((k) => <ThemedText key={k} style={pp.muted}>{t(k)}</ThemedText>)}
      {held === null && draft.text.trim() === '' && choices.length > 1 && (
        <>
          <ThemedText style={[pp.h2, { color: featureColor.schedule.onSoft }]} accessibilityRole="header">{t('proplus.mapLink.many')}</ThemedText>
          <View style={pp.chips}>
            {choices.map((c) => (
              <Chip
                key={c.url}
                label={joinSubParts([String(c.number), t(c.app === 'google' ? 'proplus.mapLink.found.google' : 'proplus.mapLink.found.apple'), c.hint], t)}
                selected={draft.url === c.url}
                onPress={() => change({ kind: 'pick', url: c.url, context })}
              />
            ))}
          </View>
        </>
      )}
      {form !== null && (
        <>
          <ThemedText>{t(form.link.app === 'google' ? 'proplus.mapLink.found.google' : 'proplus.mapLink.found.apple')}</ThemedText>
          {placeView !== null && placeView.show && (
            <>
              <ThemedText style={[pp.h2, { color: featureColor.schedule.onSoft }]} accessibilityRole="header">{t('proplus.mapLink.duplicate.title')}</ThemedText>
              {placeView.existing !== null && <ThemedText>{placeView.existing.name}</ThemedText>}
              <View style={pp.chips}>
                {placeView.existing !== null && (
                  <Chip
                    label={t('proplus.mapLink.duplicate.useExisting')}
                    accessibilityLabel={joinSubParts([t('proplus.mapLink.duplicate.useExisting'), placeView.existing.name], t)}
                    selected={form.placeChoice.kind === 'existing'}
                    onPress={() => { if (placeView.existing !== null) change({ kind: 'form', patch: { placeChoice: { kind: 'existing', placeId: placeView.existing.id } } }); }}
                  />
                )}
                <Chip label={t('proplus.mapLink.duplicate.createNew')} selected={form.placeChoice.kind === 'new'} onPress={() => change({ kind: 'form', patch: { placeChoice: { kind: 'new' } } })} />
              </View>
              {placeView.issue !== null && <ProPlusError onAppear>{t(placeView.issue)}</ProPlusError>}
            </>
          )}
          {form.placeChoice.kind === 'new' && (
            <>
              <FormInput label={t('proplus.place.name.label')} accessibilityLabel={t('proplus.place.name.label')} value={form.name} onChangeText={(v) => change({ kind: 'form', patch: { name: v } })} editable={controls.fieldsEditable}
                placeholder={t('proplus.place.name.placeholder')} maxLength={60} returnKeyType="done" inputAccessoryViewID={KEYBOARD_BAR_ID} />
              {candidate !== null && candidate !== form.name && (
                <View style={pp.chips}>
                  <Chip label={t('proplus.mapLink.useAsName', { text: candidate })} onPress={() => change({ kind: 'useName', name: candidate })} />
                </View>
              )}
            </>
          )}
          {linkFormHasMemo(form) && (
            <FormInput label={t('proplus.place.memo.label')} accessibilityLabel={t('proplus.place.memo.label')} value={form.memo} onChangeText={(v) => change({ kind: 'form', patch: { memo: v } })} editable={controls.fieldsEditable} multiline inputAccessoryViewID={KEYBOARD_BAR_ID} />
          )}
          <View style={[pp.rowButtons, { alignItems: 'center' }]}>
            <ThemedText style={{ flex: 1 }}>{t('proplus.mapLink.alsoEvent')}</ThemedText>
            <Switch value={form.useEvent} onValueChange={(v) => change({ kind: 'form', patch: { useEvent: v } })} disabled={!controls.fieldsEditable} accessibilityLabel={t('proplus.mapLink.alsoEvent')} />
          </View>
          {form.useEvent && (
            <>
              <FormInput label={t('proplus.event.title.label')} accessibilityLabel={t('proplus.event.title.label')} value={linkFormTitle(form, data.places)} onChangeText={(v) => change({ kind: 'form', patch: { title: v } })} editable={controls.fieldsEditable}
                placeholder={t('proplus.event.title.placeholder')} maxLength={80} returnKeyType="done" inputAccessoryViewID={KEYBOARD_BAR_ID} />
              <View style={pp.chips}>
                {EVENT_KINDS.map((k) => <Chip key={k} label={t(EVENT_KIND_KEYS[k])} selected={form.kind === k} onPress={() => change({ kind: 'form', patch: { kind: k } })} />)}
              </View>
              <FormInput label={t('proplus.event.date.label')} accessibilityLabel={t('proplus.event.date.label')} value={form.date} onChangeText={(v) => change({ kind: 'form', patch: { date: v } })} editable={controls.fieldsEditable}
                keyboardType="numbers-and-punctuation" placeholder="YYYY-MM-DD" inputAccessoryViewID={KEYBOARD_BAR_ID} />
              <View style={pp.rowButtons}>
                <FormInput label={t('proplus.event.start.label')} accessibilityLabel={t('proplus.event.start.label')} value={form.time} onChangeText={(v) => change({ kind: 'form', patch: { time: v } })} editable={controls.fieldsEditable}
                  keyboardType="numbers-and-punctuation" placeholder="HH:MM" containerStyle={{ flex: 1 }} inputAccessoryViewID={KEYBOARD_BAR_ID} />
                {!linkFormAllDay(form) && (
                  <FormInput label={t('proplus.event.end.label')} accessibilityLabel={t('proplus.event.end.label')} value={form.endTime} onChangeText={(v) => change({ kind: 'form', patch: { endTime: v } })} editable={controls.fieldsEditable}
                    keyboardType="numbers-and-punctuation" placeholder="HH:MM" containerStyle={{ flex: 1 }} inputAccessoryViewID={KEYBOARD_BAR_ID} />
                )}
              </View>
              <FormInput label={t('proplus.event.endDate.label')} accessibilityLabel={t('proplus.event.endDate.label')} value={form.endDate} onChangeText={(v) => change({ kind: 'form', patch: { endDate: v } })} editable={controls.fieldsEditable}
                keyboardType="numbers-and-punctuation" placeholder="YYYY-MM-DD" inputAccessoryViewID={KEYBOARD_BAR_ID} />
              <FormInput label={t('proplus.event.tz.label')} accessibilityLabel={t('proplus.event.tz.label')} value={form.tz} onChangeText={(v) => change({ kind: 'form', patch: { tz: v } })} editable={controls.fieldsEditable}
                autoCapitalize="none" placeholder={t('proplus.event.tz.placeholderPlace')} inputAccessoryViewID={KEYBOARD_BAR_ID} inputRef={tzInput} />
              <View style={pp.chips}>
                {zoneCandidates(form.tz).map((z) => <Chip key={`candidate:${z}`} label={t('proplus.event.tz.candidate', { place: form.tz.trim(), tz: z })} selected={form.tz === z} onPress={() => change({ kind: 'form', patch: { tz: z } })} />)}
                <Chip label={t('proplus.event.tz.device', { tz: deviceTz })} selected={form.tz === deviceTz} onPress={() => change({ kind: 'form', patch: { tz: deviceTz } })} />
                {previousZones.map((z) => <Chip key={z} label={t('proplus.event.tz.previous', { tz: z })} selected={form.tz === z} onPress={() => change({ kind: 'form', patch: { tz: z } })} />)}
              </View>
              {controls.fieldsEditable && <ThemedText style={pp.muted}>{t('proplus.event.tz.hint')}</ThemedText>}
              {times !== null && showEndZone(times) && (
                <>
                  <FormInput label={t('proplus.event.endTz.label')} accessibilityLabel={t('proplus.event.endTz.label')} value={form.endsTz} onChangeText={(v) => change({ kind: 'form', patch: { endsTz: v } })} editable={controls.fieldsEditable}
                    autoCapitalize="none" placeholder={t('proplus.event.tz.placeholderPlace')} inputAccessoryViewID={KEYBOARD_BAR_ID} />
                  <View style={pp.chips}>
                    {zoneCandidates(form.endsTz).map((z) => <Chip key={`candidate:${z}`} label={t('proplus.event.tz.candidate', { place: form.endsTz.trim(), tz: z })} accessibilityLabel={joinSubParts([t('proplus.event.endTz.label'), t('proplus.event.tz.candidate', { place: form.endsTz.trim(), tz: z })], t)} selected={form.endsTz === z} onPress={() => change({ kind: 'form', patch: { endsTz: z } })} />)}
                    <Chip label={t('proplus.event.endTz.same')} selected={form.endsTz === ''} onPress={() => change({ kind: 'form', patch: { endsTz: '' } })} />
                    <Chip label={t('proplus.event.tz.device', { tz: deviceTz })} accessibilityLabel={joinSubParts([t('proplus.event.endTz.label'), t('proplus.event.tz.device', { tz: deviceTz })], t)} selected={form.endsTz === deviceTz} onPress={() => change({ kind: 'form', patch: { endsTz: deviceTz } })} />
                    {previousZones.map((z) => <Chip key={z} label={t('proplus.event.tz.previous', { tz: z })} accessibilityLabel={joinSubParts([t('proplus.event.endTz.label'), t('proplus.event.tz.previous', { tz: z })], t)} selected={form.endsTz === z} onPress={() => change({ kind: 'form', patch: { endsTz: z } })} />)}
                  </View>
                </>
              )}
              {length !== null && <ThemedText style={pp.muted}>{length}</ThemedText>}
            </>
          )}
          <ThemedText style={pp.muted}>{t('proplus.mapLink.note')}</ThemedText>
          {checked && submit !== null && <ProPlusError onAppear>{submit.errors}</ProPlusError>}
          {submit !== null && submit.nothingKey !== null && !flow.busy && <ThemedText style={pp.muted}>{t(submit.nothingKey)}</ThemedText>}
        </>
      )}
      {/* 保存に失敗した理由は、押せなくなっても・確認の欄が隠れても残す */}
      <ProPlusError quiet={lock?.kind === 'writeBlocked'} token={flow.errors}>{flow.errors}</ProPlusError>
      {form !== null && <PrimaryButton title={t('proplus.ui.add')} onPress={confirmSave} loading={flow.busy} disabled={!controls.saveEnabled} />}
      {discardButton}
    </ScrollView>
    <KeyboardDoneBar id={KEYBOARD_BAR_ID} />
    </>
  );
}
