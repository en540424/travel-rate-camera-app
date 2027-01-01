/**
 * 予定の追加・編集・削除と、端末カレンダー／Googleカレンダーへの追加（片方向のコピー）。
 * 時刻は現地の壁時計＋タイムゾーンで持つ（端末の時刻設定に依存しない）。
 *
 * 状態の決め・下書き・保存の入力は `lib/proplus/events-screen-core.ts`・`events-ops-core.ts`、結果から「戻る・残って理由を出す」と二重の押下・
 * 「前面にある時だけ戻る」は `lib/proplus/screen-flow-core.ts`（`hooks/use-apply-flow.ts`）の純粋関数（メモ・リマインダー・添付と同じ型）。
 * この画面は描くだけで、`access` は案内の部品へ渡すだけ・`apply` の結果（`.ok`）は読まない（静的テストで固定）。
 * - 消えた予定の id を開くと「見つかりません」（追加フォームにしない）。他の旅行の予定を開いた時は、その旅行の名前を出す
 * - 追加は、**開いた時の旅行**へ保存する（途中で使用中の旅行が変わっても、別の旅行へ保存しない）
 * - カレンダーから直接「予定を追加」した時（この Stack の最初の画面）は、保存した予定が見える一覧へ置き換える（一覧から戻るとカレンダー）。
 *   一覧から開いた時は一覧へ戻る（`useApplyFlow({ fallback: '/proplus/schedule' })`）
 * - 旅行の期間の外の警告は、保存と同じ検査で保存の前に求め、保存を始めた時に出す（`eventSaveWarnings`）
 * - H-X25 5-B：経路の引数 `tripId` があれば、追加はその旅行（終了した旅行でもよい。使用中の旅行・「終了」は変えない）。形が違う・消えた旅行は「旅行が見つかりません」
 *   （使用中の旅行へ落とさない）。使用中と違う旅行へ追加する時は、上に「旅行『…』を開いています」。旅行の行は読むだけ（`useOpenedTrip`）。
 *   新しい予定の既定の日・旅行の期間の外の警告・地図の導線は、**フォームの旅行**（追加は開いている旅行・編集はその予定自身の旅行）から出す（使用中の旅行ではなく）。タイムゾーンの既定は、その旅行の最後の予定 → 端末
 *   （通しの独立監査 中-2：終了した旅行の予定を `{ id }` だけで開いても、予定自身の旅行で「地図で開く」〈使用中と違えば `tripId` つき〉と期間の外の警告が出る。使用中の旅行・経路の旅行の行と合わない時は、その旅行の行を読む＝読むだけ）
 */
import { router, useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { Alert, ScrollView, Switch, View } from 'react-native';

import { FeatureCard } from '@/components/domain/FeatureHead';
import { AttachmentEntry } from '@/components/proplus/attachment-entry';
import { NoTripGuide } from '@/components/proplus/no-trip-guide';
import { AccessNotice, Chip, joinSubParts, Notice, pp, ProPlusError } from '@/components/proplus/proplus-ui';
import { EventNotes } from '@/components/proplus/trip-links';
import { ThemedText } from '@/components/themed-text';
import { FormInput } from '@/components/ui/FormInput';
import { GhostButton } from '@/components/ui/GhostButton';
import { KeyboardDoneBar } from '@/components/ui/KeyboardDoneBar';
import { PrimaryButton } from '@/components/ui/PrimaryButton';
import { SecondaryButton } from '@/components/ui/SecondaryButton';
import { useAllTripNames } from '@/hooks/use-all-trip-names';
import { useApplyFlow, type ApplyFlow } from '@/hooks/use-apply-flow';
import { useEventCalendar } from '@/hooks/use-event-calendar';
import { useOpenMapLink } from '@/hooks/use-open-map-link';
import { useOpenedTrip } from '@/hooks/use-opened-trip';
import { useContractLapsed, useNoContract, useProPlusAccess, useProPlusData } from '@/hooks/use-proplus';
import { useT } from '@/i18n';
import { notAddedShown } from '@/lib/proplus/draft-notice-core';
import { eventDeleteMessage } from '@/lib/proplus/attachment-owner-core';
import { deviceTimeZone } from '@/lib/proplus/device-services';
import { applyReloadPatch, editOtherTripNotice, EDIT_WRITE_NOTICE_KEYS, reloadedDraft, type EditWriteNotice } from '@/lib/proplus/edit-screen-common-core';
import { buildRemoveEventOp, buildSaveEventOp } from '@/lib/proplus/events-ops-core';
import {
  applyEventDraftPatch, calendarAlertFor, duplicateParams, eventCalendarRequest, eventDuplicate, eventFormControls, eventFormTrip, eventLastTz, eventPlaceChoices,
  eventFormTripRoute, eventLengthLine, eventNeedsZoneCheck, eventPreviousZones, eventSaveWarnings, eventTripRange, eventZoneCheckAlert, GOOGLE_CALENDAR_FAILED_KEY, liveEventById, openEventDraft, resolveEventEdit, showEndZone, todayLocalDate,
  zoneCandidates,
  type EventDraft,
  sameEventDraft,
} from '@/lib/proplus/events-screen-core';
import {
  initialOpenedPin, openedTripBannerMessage, openedTripView, parseRouteTripId, routeTripParams, settleOpenedPin, type OpenedPin, type OpenedTripBanner, type OpenedTripLoad, type RouteTripId,
} from '@/lib/proplus/opened-trip-core';
import { openableLinkPlace, placeMapHref } from '@/lib/proplus/schedule-nav-core';
import { createTapGate, internalHref } from '@/lib/proplus/screen-flow-core';
import { EVENT_KIND_KEYS, EVENT_KINDS } from '@/lib/proplus/trip-events-core';
import { useTripStore } from '@/stores/trip-store';
import { featureColor } from '@/theme/tokens';

const KEYBOARD_BAR_ID = 'proplus-event-edit';

/** データの読み込みが終わってからフォームを作る（読み込み前の空の値で初期化して、保存で上書きしないため） */
export default function EventEditScreen() {
  const t = useT();
  const access = useProPlusAccess();
  // date：カレンダーで選んだ日から「予定を追加」した時の日付（新しい予定だけ・YYYY-MM-DD の形の時だけ使う）。tripId：追加する旅行（H-X25 5-B）
  const { id, date: dateParam, tripId: tripParam } = useLocalSearchParams<{ id?: string; date?: string; tripId?: string | string[] }>();
  const { data, loadStatus, deleteIncomplete, saveUnknown } = useProPlusData();
  const activeTrip = useTripStore((s) => s.activeTrip);
  const activeTripId = activeTrip?.id ?? null;
  // 経路の引数 tripId（H-X25 5-B）：追加の旅行はその旅行が先。形が違えば旅行なし（使用中の旅行へ落とさない）。旅行の行は読むだけ
  const route = parseRouteTripId(tripParam);
  const loadedTrip = useOpenedTrip(route);
  const opened = openedTripView({ route, activeTrip, loaded: loadedTrip });
  // 追加の旅行は、開いた時の旅行に固定する（途中で使用中の旅行が変わっても、別の旅行へ保存しない）。起動の直後で未決定なら、最初に決まった旅行。
  // 固定は経路の引数と組で持ち（`OpenedPin`）、開いたままで経路の引数が変わったら固定を捨てて作り直す（`settleOpenedPin`。案内・題は旅行B・保存先は最初の旅行A、にならない）。
  // 保存先 `openedTripId` は、毎回この描画の経路の引数から得た値。フォームの `key` にも同じ鍵を使い、未保存の下書きも捨てる。形は notes-edit.tsx と同じ
  const [pin, setPin] = useState<OpenedPin>(() => initialOpenedPin(activeTripId, route));
  const settledPin = settleOpenedPin(pin, activeTripId, route);
  if (settledPin !== pin) setPin(settledPin);
  const openedTripId = settledPin.tripId;
  // 追加の欄に何か入れた時の固定（契約が切れても、入力のあるフォームは畳まない）
  const [typedPin, setTypedPin] = useState<OpenedPin | null>(null);
  // 経路が別の旅行へ替わったら、入力の印も消す（元の経路へ戻っても、空のフォームを出し直さない）
  if (typedPin !== null && typedPin.key !== settledPin.key) setTypedPin(null);
  // 流れ（門・忙しい印・理由・削除中の印）は、フォームを畳む側（この親）が持つ。削除を保存している間は予定が一度「無い」状態になるが、
  // `flow.deleting` を状態の決めへ渡してフォームを畳まず、失敗の理由を残す。戻り先（一覧を経ずに直接開かれた時だけ使う）にも経路の旅行を持たせる
  const flow = useApplyFlow({ fallback: { pathname: '/proplus/schedule', params: routeTripParams(route) } });
  const state = resolveEventEdit({
    access, loadStatus, deleteIncomplete, saveUnknown, tripId: openedTripId, openedGate: opened.gate, eventId: id ?? null, events: data.events, deleting: flow.deleting,
    keepDraft: typedPin?.key === settledPin.key,
  });
  // 追加のフォームでなくなった（外れた・編集へ替わった）ら、下書きは無いので印も消す
  if (typedPin !== null && !(state.kind === 'form' && state.mode === 'create')) setTypedPin(null);

  switch (state.kind) {
    case 'hidden':
      return null;
    case 'loading':
      return <View style={pp.content}><ThemedText style={pp.muted}>{t('proplus.ui.loading')}</ThemedText></View>;
    case 'blocked':
      return <ScrollView style={pp.screen} contentContainerStyle={pp.content}><AccessNotice access={access} blocked={state.reason} /></ScrollView>;
    case 'upsell':
    case 'denied':
      return <ScrollView style={pp.screen} contentContainerStyle={pp.content}><AccessNotice access={access} /></ScrollView>;
    case 'writeBlocked':
      return (
        <ScrollView style={pp.screen} contentContainerStyle={pp.content}>
          <AccessNotice access={access} />
          <Notice tone="danger">{t(EDIT_WRITE_NOTICE_KEYS[state.notice])}</Notice>
        </ScrollView>
      );
    case 'noTrip':
      return (
        <View style={pp.content}>
          <NoTripGuide />
        </View>
      );
    case 'tripNotFound':
      return (
        <ScrollView style={pp.screen} contentContainerStyle={pp.content}>
          <AccessNotice access={access} />
          <Notice tone="danger">{t('proplus.openedTrip.notFound')}</Notice>
        </ScrollView>
      );
    case 'notFound':
      return (
        <ScrollView style={pp.screen} contentContainerStyle={pp.content}>
          <AccessNotice access={access} />
          <Notice tone="danger">{t('proplus.event.error.notFound')}</Notice>
        </ScrollView>
      );
    case 'form':
      return (
        <EventEditForm
          key={`${id ?? 'new'}:${settledPin.key}`}
          eventId={id ?? null}
          mode={state.mode}
          tripId={state.tripId}
          activeTripId={activeTripId}
          dateParam={dateParam}
          editable={state.editable}
          notice={state.notice}
          banner={opened.banner}
          openedLoad={loadedTrip}
          route={route}
          flow={flow}
          onTyped={(dirty) => setTypedPin(dirty ? settledPin : null)}
        />
      );
  }
}

type FormProps = {
  eventId: string | null;
  mode: 'create' | 'edit';
  /** このフォームの予定の旅行（追加は開いた時の旅行・編集はその予定自身の旅行） */
  tripId: number;
  activeTripId: number | null;
  dateParam: string | undefined;
  editable: boolean;
  notice: EditWriteNotice | null;
  /** 経路で開いた旅行の案内（追加の時だけ出す。編集は、その予定自身の旅行の案内〈`editOtherTripNotice`〉） */
  banner: OpenedTripBanner;
  /** 経路で開いた旅行の行の読み込み（フォームの旅行の行を作るのに使う。追加の時は、親が読み終えてから（gate が ready）フォームを出す） */
  openedLoad: OpenedTripLoad;
  /** 経路の旅行の指定（相手の画面へ引き継ぐ） */
  route: RouteTripId;
  flow: ApplyFlow;
  /** 欄・札で値を入れた */
  onTyped: (dirty: boolean) => void;
};

function EventEditForm({ eventId, mode, tripId, activeTripId, dateParam, editable, notice, banner, openedLoad, route, flow, onTyped }: FormProps) {
  const t = useT();
  const access = useProPlusAccess();
  const { data, saveUnknown } = useProPlusData();
  const activeTrip = useTripStore((s) => s.activeTrip);
  const calendar = useEventCalendar();
  const openMapLink = useOpenMapLink();
  // 警告の案内は、押しが続けて来ても（再描画の前の2回目）1回だけ出す（保存そのものの二重の押下は flow の門が止める）
  const warnGate = useRef(createTapGate(Date.now));
  // 時刻帯の確かめも 1 回だけ出す（保存の二重押し）
  const zoneAskGate = useRef(createTapGate(Date.now));

  // フォームの旅行の行（追加は開いている旅行・編集はその予定自身の旅行。使用中の旅行とは限らない）。新しい予定の既定の日・旅行の期間の外の警告は、この行から出す。
  // 使用中の旅行・経路の旅行の行がフォームの旅行と合わない時（終了した旅行の予定を id だけで開いた時）は、その予定自身の旅行の行を読む（読むだけ）
  const formTripLoad = useOpenedTrip(eventFormTripRoute({ formTripId: tripId, activeTrip, loaded: openedLoad }));
  const formTrip = eventFormTrip({ formTripId: tripId, activeTrip, loaded: openedLoad, also: formTripLoad });
  // 開いた時の端末の時刻帯。入力の途中で端末の時刻帯が変わっても、初めに入れた値と比べて確かめる
  const [openedDeviceTz] = useState(() => deviceTimeZone());
  // 開く時の変換。保存済みの値との比べも、これを通した物どうしで行う（時刻と時間帯は保存の文字のまま）
  const open = () => openEventDraft({
    event: liveEventById(data.events, eventId), dateParam, formTrip, lastTz: eventLastTz(data.events, tripId), deviceTz: openedDeviceTz, today: todayLocalDate(new Date()),
  });
  // 開いた時の値。以後、予定の有無には依らない（削除の保存の間に一度「無い」になる）
  const [draft, setDraft] = useState<EventDraft>(open);
  // 開いた時の形（追加は「何も打っていない」か、編集はほかで直されたかを比べる）
  const [original, setOriginal] = useState(draft);
  // 何も直していない間にほかで直されたら、描画の中で保存済みの値へそろえる（古い下書きの保存で、後の直しを上書きしない）。無い予定は読まない（`open` は追加の初期値を返すため）
  const stored = liveEventById(data.events, eventId) === null ? null : open();
  const reloaded = reloadedDraft({ mode, editable, busy: flow.busy, original, draft, stored }, sameEventDraft);
  if (reloaded !== null) {
    setOriginal(reloaded);
    setDraft((d) => applyReloadPatch(d, original, reloaded, sameEventDraft));
  }
  const controls = eventFormControls({ mode, editable, busy: flow.busy, draft });
  // 契約が切れている間は、欄を文字だけにする（質問票 78-5）。下書きはこの部品が持つので、契約が戻れば同じ値のまま書ける
  const lapsed = useContractLapsed();
  const noContract = useNoContract();
  // 追加の途中で残した下書きは、前のデータが無い人（案内だけの権利）にも文字だけで見せる
  const plain = lapsed || (mode === 'create' && noContract);
  // いちばん新しい下書き（描き直しを挟まずに入力が続いても、古い下書きと比べない）
  const latest = useRef(draft);
  const typed = () => { if (mode === 'create' && controls.fieldsEditable) onTyped(!sameEventDraft(latest.current, original)); };
  // 時刻帯が「この端末」の既定のままの新しい予定は、保存の前に 1 回確かめる（H-X87）。開いた時に決め、欄か札で時刻帯を変えたら聞かない
  const [deviceZoneDefault] = useState(() => eventId === null && eventLastTz(data.events, tripId) === undefined);
  const zoneChosen = useRef(false);
  const tzInput = useRef<{ focus(): void } | null>(null);
  const set = (patch: Partial<EventDraft>) => {
    if (patch.tz !== undefined) zoneChosen.current = true;
    latest.current = applyEventDraftPatch(latest.current, patch, controls.fieldsEditable);
    typed();
    setDraft((d) => applyEventDraftPatch(d, patch, controls.fieldsEditable));
  };
  const places = eventPlaceChoices(data.places, tripId, draft.placeId);
  const chosenPlace = places.find((p) => p.id === draft.placeId);
  // 選んだ場所を地図で開く導線（座標のある・フォームの旅行〈予定の保存先〉の場所だけ。フォームの旅行が使用中と違う時は行き先に tripId を足す。行き先は core が組む）
  const mapHref = placeMapHref(draft.placeId, data.places, tripId, activeTripId);
  // 選んだ場所の地図のリンクを外で開く（見るだけの人にも出す）
  const linkPlace = openableLinkPlace(data.places, draft.placeId);
  const deviceTz = deviceTimeZone();
  const previousZones = eventPreviousZones(data.events, tripId, deviceTz);
  const length = eventLengthLine(draft, t);
  // 旅行の期間の警告は、フォームの旅行の行があり、予定の旅行と同じ時だけ出す（別の旅行の期間で判定しない）。フォームの旅行の行は、使用中の旅行・経路の旅行の行・予定自身の旅行を読んだ行（上の `formTripLoad`）のどれか：
  // 経路が無く使用中と違う旅行の予定を id で開いた時も、予定自身の旅行の行を読み終えれば出す（読み終えるまでは出さない）
  const tripRange = eventTripRange({ formTripId: tripId, activeTrip: formTrip });
  // 他の旅行の予定を開いた時（id で直接）は、その旅行の名前を出す（終了した〈アーカイブ済み〉旅行でも名前を出す。旅行が消えていて名前を引けない時は名前なしの案内）
  const otherTrip = editOtherTripNotice({ formTripId: tripId, activeTripId, trips: useAllTripNames(tripId !== activeTripId).trips });
  // 経路で旅行を開いた追加の画面は、上の案内（「旅行『…』を開いています」）を出す。同じ内容の他の旅行の案内は二重に出さない
  const openedBanner = mode === 'create' ? openedTripBannerMessage(banner) : null;

  function commit() {
    if (!controls.saveEnabled) return;
    // 追加は、開いた時の旅行が保存の時にまだあるかを確かめる（無ければ別の旅行へ保存せず、理由を出して残る）
    flow.run(buildSaveEventOp({ eventId, tripId, draft, tripRange }), { leaveOnSuccess: true, requireTripId: mode === 'create' ? tripId : null });
    const warnings = eventSaveWarnings({ draft, tripId, tripRange, t });
    if (warnings.length > 0 && warnGate.current.tap()) Alert.alert(t('proplus.event.warning.title'), warnings.join('\n'));
  }

  function confirmSave() {
    if (!controls.saveEnabled) return;
    if (!eventNeedsZoneCheck({ deviceDefault: deviceZoneDefault, chosen: zoneChosen.current, draft, tripId, tripRange, deviceTz: openedDeviceTz, t })) {
      confirmDuplicate();
      return;
    }
    if (!zoneAskGate.current.tap()) return;
    const ask = eventZoneCheckAlert({
      tz: openedDeviceTz, t,
      // 欄を空にして入力の位置を移す（地名を打てば候補の札が出る。選ばずに保存すると、時刻帯の入力の誤りになる）
      onChoose: () => { set({ tz: '' }); tzInput.current?.focus(); },
      onKeep: () => { zoneChosen.current = true; confirmDuplicate(); },
    });
    Alert.alert(ask.title, ask.body, ask.buttons);
  }

  function confirmDuplicate() {
    const dup = eventDuplicate({ draft, tripId, events: data.events, eventId });
    if (dup === null) {
      commit();
      return;
    }
    Alert.alert(t('proplus.event.duplicate.title'), t('proplus.event.duplicate.body', duplicateParams(dup)), [
      { text: t('proplus.event.duplicate.cancel'), style: 'cancel' },
      { text: t('proplus.event.duplicate.confirm'), onPress: commit },
    ]);
  }

  function addToCalendar() {
    const request = eventCalendarRequest({ eventId, events: data.events, places: data.places, t });
    if (request.payload === null) return;
    calendar.addToDevice(request.payload, (status) => {
      const message = calendarAlertFor(status);
      if (message !== null) Alert.alert(t(message.title), t(message.body));
    });
  }

  function addToGoogle() {
    const request = eventCalendarRequest({ eventId, events: data.events, places: data.places, t });
    if (request.googleUrl === null) {
      Alert.alert(t(GOOGLE_CALENDAR_FAILED_KEY));
      return;
    }
    calendar.addToGoogle(request.googleUrl, (opened) => {
      if (!opened) Alert.alert(t(GOOGLE_CALENDAR_FAILED_KEY));
    });
  }

  function remove() {
    if (eventId === null) return;
    const body = eventDeleteMessage(data.attachments, eventId);
    Alert.alert(t('proplus.event.delete.title'), t(body.key, body.params), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('common.delete'), style: 'destructive', onPress: () => flow.run(buildRemoveEventOp(eventId), { leaveOnSuccess: true, intent: 'delete' }) },
    ]);
  }

  return (
    <>
    <ScrollView
      style={pp.screen}
      contentContainerStyle={pp.content}
      keyboardShouldPersistTaps="handled"
      // キーボードで入力中の欄・保存のボタンが隠れないように（iOS）。下へ引くとキーボードが閉じる（2026-12-02 実機）
      automaticallyAdjustKeyboardInsets
      keyboardDismissMode="interactive">
      <AccessNotice access={access} />
      {notice !== null && <Notice tone="danger">{t(EDIT_WRITE_NOTICE_KEYS[notice])}</Notice>}
      {openedBanner !== null && <Notice>{t(openedBanner.key, openedBanner.params)}</Notice>}
      {otherTrip !== null && openedBanner === null && (
        <Notice>{otherTrip.name !== null ? t('proplus.event.edit.otherTrip', { name: otherTrip.name }) : t('proplus.event.edit.otherTripUnknown')}</Notice>
      )}
      {mode === 'create' && notAddedShown({ plain, busy: flow.busy, saveUnknown }) && <Notice>{t('proplus.edit.notAdded')}</Notice>}
      <FeatureCard feature="schedule" title={t('proplus.event.title.label')}>
        <FormInput plain={plain} accessibilityLabel={t('proplus.event.title.label')} value={draft.title} onChangeText={(v) => set({ title: v })} editable={controls.fieldsEditable} placeholder={t('proplus.event.title.placeholder')} maxLength={80} returnKeyType="done" inputAccessoryViewID={KEYBOARD_BAR_ID} />
      </FeatureCard>
      {plain ? (
        <>
          <ThemedText>{t(EVENT_KIND_KEYS[draft.kind])}</ThemedText>
          {draft.allDay && <ThemedText>{t('proplus.event.allDay')}</ThemedText>}
        </>
      ) : (
        <>
          <View style={pp.chips}>
            {EVENT_KINDS.map((k) => <Chip key={k} label={t(EVENT_KIND_KEYS[k])} selected={draft.kind === k} disabled={!controls.fieldsEditable} onPress={() => set({ kind: k })} />)}
          </View>
          <View style={[pp.rowButtons, { alignItems: 'center' }]}>
            <ThemedText style={{ flex: 1 }}>{t('proplus.event.allDay')}</ThemedText>
            <Switch accessibilityLabel={t('proplus.event.allDay')} value={draft.allDay} onValueChange={(v) => set({ allDay: v })} disabled={!controls.fieldsEditable} />
          </View>
        </>
      )}
      <FormInput plain={plain} label={t(plain ? 'proplus.event.date.name' : 'proplus.event.date.label')} value={draft.date} onChangeText={(v) => set({ date: v })} editable={controls.fieldsEditable} keyboardType="numbers-and-punctuation" placeholder="YYYY-MM-DD" inputAccessoryViewID={KEYBOARD_BAR_ID} />
      {controls.showTimes && (
        <View style={pp.rowButtons}>
          <FormInput plain={plain} label={t(plain ? 'proplus.event.start.name' : 'proplus.event.start.label')} value={draft.time} onChangeText={(v) => set({ time: v })} editable={controls.fieldsEditable} keyboardType="numbers-and-punctuation" placeholder="HH:MM" containerStyle={{ flex: 1 }} inputAccessoryViewID={KEYBOARD_BAR_ID} />
          <FormInput plain={plain} label={t(plain ? 'proplus.event.end.name' : 'proplus.event.end.label')} value={draft.endTime} onChangeText={(v) => set({ endTime: v })} editable={controls.fieldsEditable} keyboardType="numbers-and-punctuation" placeholder="HH:MM" containerStyle={{ flex: 1 }} inputAccessoryViewID={KEYBOARD_BAR_ID} />
        </View>
      )}
      <FormInput plain={plain} label={t(plain ? 'proplus.event.endDate.name' : 'proplus.event.endDate.label')} accessibilityLabel={t(plain ? 'proplus.event.endDate.name' : 'proplus.event.endDate.label')} value={draft.endDate} onChangeText={(v) => set({ endDate: v })} editable={controls.fieldsEditable} keyboardType="numbers-and-punctuation" placeholder="YYYY-MM-DD" inputAccessoryViewID={KEYBOARD_BAR_ID} />
      <FormInput plain={plain} label={t('proplus.event.tz.label')} value={draft.tz} onChangeText={(v) => set({ tz: v })} editable={controls.fieldsEditable} autoCapitalize="none" placeholder={t('proplus.event.tz.placeholderPlace')} inputAccessoryViewID={KEYBOARD_BAR_ID} inputRef={tzInput} />
      {!plain && <View style={pp.chips}>
        {zoneCandidates(draft.tz).map((z) => <Chip key={`candidate:${z}`} label={t('proplus.event.tz.candidate', { place: draft.tz.trim(), tz: z })} selected={draft.tz === z} disabled={!controls.fieldsEditable} onPress={() => set({ tz: z })} />)}
        <Chip label={t('proplus.event.tz.device', { tz: deviceTz })} selected={draft.tz === deviceTz} disabled={!controls.fieldsEditable} onPress={() => set({ tz: deviceTz })} />
        {previousZones.map((z) => <Chip key={z} label={t('proplus.event.tz.previous', { tz: z })} selected={draft.tz === z} disabled={!controls.fieldsEditable} onPress={() => set({ tz: z })} />)}
      </View>}
      {controls.fieldsEditable && <ThemedText style={pp.muted}>{t('proplus.event.tz.hint')}</ThemedText>}
      {showEndZone(draft) && (
        <>
          <FormInput plain={plain} label={t(plain ? 'proplus.event.endTz.name' : 'proplus.event.endTz.label')} accessibilityLabel={t(plain ? 'proplus.event.endTz.name' : 'proplus.event.endTz.label')} value={draft.endsTz} onChangeText={(v) => set({ endsTz: v })} editable={controls.fieldsEditable} autoCapitalize="none" placeholder={t('proplus.event.tz.placeholderPlace')} inputAccessoryViewID={KEYBOARD_BAR_ID} />
          {!plain && <View style={pp.chips}>
            {zoneCandidates(draft.endsTz).map((z) => <Chip key={`candidate:${z}`} label={t('proplus.event.tz.candidate', { place: draft.endsTz.trim(), tz: z })} accessibilityLabel={joinSubParts([t('proplus.event.endTz.label'), t('proplus.event.tz.candidate', { place: draft.endsTz.trim(), tz: z })], t)} selected={draft.endsTz === z} disabled={!controls.fieldsEditable} onPress={() => set({ endsTz: z })} />)}
            <Chip label={t('proplus.event.endTz.same')} selected={draft.endsTz === ''} disabled={!controls.fieldsEditable} onPress={() => set({ endsTz: '' })} />
            <Chip label={t('proplus.event.tz.device', { tz: deviceTz })} accessibilityLabel={joinSubParts([t('proplus.event.endTz.label'), t('proplus.event.tz.device', { tz: deviceTz })], t)} selected={draft.endsTz === deviceTz} disabled={!controls.fieldsEditable} onPress={() => set({ endsTz: deviceTz })} />
            {previousZones.map((z) => <Chip key={z} label={t('proplus.event.tz.previous', { tz: z })} accessibilityLabel={joinSubParts([t('proplus.event.endTz.label'), t('proplus.event.tz.previous', { tz: z })], t)} selected={draft.endsTz === z} disabled={!controls.fieldsEditable} onPress={() => set({ endsTz: z })} />)}
          </View>}
        </>
      )}
      {length !== null && <ThemedText style={pp.muted}>{length}</ThemedText>}
      {/* 結んだ場所がほかで消えて候補が 0 件になっても、「なし」を選べるように出す（勝手には外さない）。文字だけの形は、候補が無ければ出さない */}
      {(places.length > 0 || (!plain && draft.placeId !== null)) && (
        <>
          <ThemedText style={[pp.h2, { color: featureColor.schedule.onSoft }]} accessibilityRole="header">{t(plain ? 'proplus.event.place.name' : 'proplus.event.place.heading')}</ThemedText>
          {plain ? (
            <ThemedText>{chosenPlace ? chosenPlace.name.trim() || t('proplus.place.record.move.unnamed') : t('proplus.event.place.none')}</ThemedText>
          ) : (
            <View style={pp.chips}>
              <Chip label={t('proplus.event.place.none')} selected={draft.placeId === null} disabled={!controls.fieldsEditable} onPress={() => set({ placeId: null })} />
              {places.map((p) => <Chip key={p.id} label={p.name} selected={draft.placeId === p.id} disabled={!controls.fieldsEditable} onPress={() => set({ placeId: p.id })} />)}
            </View>
          )}
          {mapHref !== null && <GhostButton title={t('proplus.schedule.openMap')} tone="primary" onPress={() => router.push(internalHref(mapHref))} />}
          {linkPlace !== null && (
            <GhostButton title={t('proplus.mapLink.open')} accessibilityLabel={t('proplus.mapLink.open.a11y', { name: linkPlace.name })} tone="primary" onPress={() => openMapLink(linkPlace)} />
          )}
        </>
      )}
      <FormInput plain={plain} label={t('proplus.place.memo.label')} value={draft.memo} onChangeText={(v) => set({ memo: v })} editable={controls.fieldsEditable} multiline inputAccessoryViewID={KEYBOARD_BAR_ID} />
      {/* 保存・削除に失敗した時は、入力を残したまま理由を出す（この部品は削除の保存の間も畳まれない） */}
      <ProPlusError quiet={notice !== null} token={flow.errors}>{flow.errors}</ProPlusError>
      {controls.showSave && <PrimaryButton title={t(controls.saveLabel)} onPress={confirmSave} loading={flow.busy} disabled={!controls.saveEnabled} />}
      <AttachmentEntry ownerType="event" ownerId={eventId} locked={flow.busy} />
      <EventNotes eventId={eventId} linkTripId={tripId} route={route} locked={flow.busy} />
      {controls.showCalendar && (
        <>
          <SecondaryButton title={t('proplus.event.calendar.addDevice')} onPress={addToCalendar} />
          <GhostButton title={t('proplus.event.calendar.addGoogle')} tone="primary" onPress={addToGoogle} />
          <ThemedText style={pp.muted}>{t('proplus.event.calendar.copyNote')}</ThemedText>
          {controls.showDelete && <GhostButton title={t('proplus.event.delete.button')} tone="danger" disabled={!controls.deleteEnabled} onPress={remove} />}
        </>
      )}
    </ScrollView>
    <KeyboardDoneBar id={KEYBOARD_BAR_ID} />
    </>
  );
}
