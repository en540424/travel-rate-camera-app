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
 */
import { router, useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { Alert, ScrollView, Switch, View } from 'react-native';

import { NoTripGuide } from '@/components/proplus/no-trip-guide';
import { AccessNotice, Chip, Notice, pp } from '@/components/proplus/proplus-ui';
import { ThemedText } from '@/components/themed-text';
import { FormInput } from '@/components/ui/FormInput';
import { GhostButton } from '@/components/ui/GhostButton';
import { KeyboardDoneBar } from '@/components/ui/KeyboardDoneBar';
import { PrimaryButton } from '@/components/ui/PrimaryButton';
import { SecondaryButton } from '@/components/ui/SecondaryButton';
import { useAllTripNames } from '@/hooks/use-all-trip-names';
import { useApplyFlow, type ApplyFlow } from '@/hooks/use-apply-flow';
import { useEventCalendar } from '@/hooks/use-event-calendar';
import { useProPlusAccess, useProPlusData } from '@/hooks/use-proplus';
import { useT } from '@/i18n';
import { deviceTimeZone } from '@/lib/proplus/device-services';
import { editOtherTripNotice, EDIT_WRITE_NOTICE_KEYS, pinOpenedTripId, type EditWriteNotice } from '@/lib/proplus/edit-screen-common-core';
import { buildRemoveEventOp, buildSaveEventOp } from '@/lib/proplus/events-ops-core';
import {
  applyEventDraftPatch, calendarAlertFor, duplicateParams, eventCalendarRequest, eventDuplicate, eventFormControls, eventLastTz, eventPlaceChoices,
  eventSaveWarnings, eventTripRange, GOOGLE_CALENDAR_FAILED_KEY, liveEventById, openEventDraft, resolveEventEdit, todayLocalDate,
  type EventDraft,
} from '@/lib/proplus/events-screen-core';
import { ROUTE_TRIP_NONE } from '@/lib/proplus/opened-trip-core';
import { placeMapHref } from '@/lib/proplus/schedule-nav-core';
import { createTapGate, internalHref } from '@/lib/proplus/screen-flow-core';
import { EVENT_KIND_KEYS, EVENT_KINDS } from '@/lib/proplus/trip-events-core';
import { useTripStore } from '@/stores/trip-store';

const KEYBOARD_BAR_ID = 'proplus-event-edit';

/** データの読み込みが終わってからフォームを作る（読み込み前の空の値で初期化して、保存で上書きしないため） */
export default function EventEditScreen() {
  const t = useT();
  const access = useProPlusAccess();
  // date：カレンダーで選んだ日から「予定を追加」した時の日付（新しい予定だけ・YYYY-MM-DD の形の時だけ使う）
  const { id, date: dateParam } = useLocalSearchParams<{ id?: string; date?: string }>();
  const { data, loadStatus, deleteIncomplete, saveUnknown } = useProPlusData();
  const activeTrip = useTripStore((s) => s.activeTrip);
  const activeTripId = activeTrip?.id ?? null;
  // 追加の旅行は、開いた時の旅行に固定する（途中で使用中の旅行が変わっても、別の旅行へ保存しない）。起動の直後で未決定なら、最初に決まった旅行
  // 経路の引数 tripId（H-X25 5-B）は、この画面ではまだ読まない（none＝今まで通り、開いた時の使用中の旅行に固定する）。形は notes-edit.tsx と同じ
  const route = ROUTE_TRIP_NONE;
  const [openedTripId, setOpenedTripId] = useState<number | null>(() => pinOpenedTripId(null, activeTripId, route));
  const pinnedTripId = pinOpenedTripId(openedTripId, activeTripId, route);
  if (openedTripId === null && pinnedTripId !== null) setOpenedTripId(pinnedTripId);
  // 流れ（門・忙しい印・理由・削除中の印）は、フォームを畳む側（この親）が持つ。削除を保存している間は予定が一度「無い」状態になるが、
  // `flow.deleting` を状態の決めへ渡してフォームを畳まず、失敗の理由を残す
  const flow = useApplyFlow({ fallback: '/proplus/schedule' });
  const state = resolveEventEdit({
    access, loadStatus, deleteIncomplete, saveUnknown, tripId: openedTripId, eventId: id ?? null, events: data.events, deleting: flow.deleting,
  });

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
          key={id ?? 'new'}
          eventId={id ?? null}
          mode={state.mode}
          tripId={state.tripId}
          activeTripId={activeTripId}
          dateParam={dateParam}
          editable={state.editable}
          notice={state.notice}
          flow={flow}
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
  flow: ApplyFlow;
};

function EventEditForm({ eventId, mode, tripId, activeTripId, dateParam, editable, notice, flow }: FormProps) {
  const t = useT();
  const access = useProPlusAccess();
  const { data } = useProPlusData();
  const activeTrip = useTripStore((s) => s.activeTrip);
  const calendar = useEventCalendar();
  // 警告の案内は、押しが続けて来ても（再描画の前の2回目）1回だけ出す（保存そのものの二重の押下は flow の門が止める）
  const warnGate = useRef(createTapGate(Date.now));

  // 開いた時の値。以後、予定の有無には依らない（削除の保存の間に一度「無い」になる）
  const [draft, setDraft] = useState<EventDraft>(() => openEventDraft({
    event: liveEventById(data.events, eventId), dateParam, activeTrip, lastTz: eventLastTz(data.events, tripId), deviceTz: deviceTimeZone(), today: todayLocalDate(new Date()),
  }));
  const controls = eventFormControls({ mode, editable, busy: flow.busy, draft });
  const set = (patch: Partial<EventDraft>) => setDraft((d) => applyEventDraftPatch(d, patch, controls.fieldsEditable));
  const places = eventPlaceChoices(data.places, tripId, draft.placeId);
  // 選んだ場所を地図で開く導線（座標のある・今の旅行の場所だけ。行き先は core が組む）
  const mapHref = placeMapHref(draft.placeId, data.places, activeTripId);
  const deviceTz = deviceTimeZone();
  const lastTz = eventLastTz(data.events, tripId);
  // 旅行の期間の警告は、予定の旅行が使用中の旅行と同じ時だけ出す（別の旅行の期間で判定しない）
  const tripRange = eventTripRange({ formTripId: tripId, activeTrip });
  // 他の旅行の予定を開いた時（id で直接）は、その旅行の名前を出す（終了した〈アーカイブ済み〉旅行でも名前を出す。旅行が消えていて名前を引けない時は名前なしの案内）
  const otherTrip = editOtherTripNotice({ formTripId: tripId, activeTripId, trips: useAllTripNames(tripId !== activeTripId).trips });

  function commit() {
    if (!controls.saveEnabled) return;
    // 追加は、開いた時の旅行が保存の時にまだあるかを確かめる（無ければ別の旅行へ保存せず、理由を出して残る）
    flow.run(buildSaveEventOp({ eventId, tripId, draft, tripRange }), { leaveOnSuccess: true, requireTripId: mode === 'create' ? tripId : null });
    const warnings = eventSaveWarnings({ draft, tripId, tripRange, t });
    if (warnings.length > 0 && warnGate.current.tap()) Alert.alert(t('proplus.event.warning.title'), warnings.join('\n'));
  }

  function confirmSave() {
    if (!controls.saveEnabled) return;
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
    Alert.alert(t('proplus.event.delete.title'), t('proplus.event.delete.body'), [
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
      {otherTrip !== null && (
        <Notice>{otherTrip.name !== null ? t('proplus.event.edit.otherTrip', { name: otherTrip.name }) : t('proplus.event.edit.otherTripUnknown')}</Notice>
      )}
      <FormInput label={t('proplus.event.title.label')} value={draft.title} onChangeText={(v) => set({ title: v })} editable={controls.fieldsEditable} placeholder={t('proplus.event.title.placeholder')} maxLength={80} returnKeyType="done" inputAccessoryViewID={KEYBOARD_BAR_ID} />
      <View style={pp.chips}>
        {EVENT_KINDS.map((k) => <Chip key={k} label={t(EVENT_KIND_KEYS[k])} selected={draft.kind === k} onPress={() => set({ kind: k })} />)}
      </View>
      <View style={[pp.rowButtons, { alignItems: 'center' }]}>
        <ThemedText style={{ flex: 1 }}>{t('proplus.event.allDay')}</ThemedText>
        <Switch value={draft.allDay} onValueChange={(v) => set({ allDay: v })} disabled={!controls.fieldsEditable} />
      </View>
      <FormInput label={t('proplus.event.date.label')} value={draft.date} onChangeText={(v) => set({ date: v })} editable={controls.fieldsEditable} keyboardType="numbers-and-punctuation" placeholder="YYYY-MM-DD" inputAccessoryViewID={KEYBOARD_BAR_ID} />
      {controls.showTimes && (
        <View style={pp.rowButtons}>
          <FormInput label={t('proplus.event.start.label')} value={draft.time} onChangeText={(v) => set({ time: v })} editable={controls.fieldsEditable} keyboardType="numbers-and-punctuation" placeholder="HH:MM" containerStyle={{ flex: 1 }} inputAccessoryViewID={KEYBOARD_BAR_ID} />
          <FormInput label={t('proplus.event.end.label')} value={draft.endTime} onChangeText={(v) => set({ endTime: v })} editable={controls.fieldsEditable} keyboardType="numbers-and-punctuation" placeholder="HH:MM" containerStyle={{ flex: 1 }} inputAccessoryViewID={KEYBOARD_BAR_ID} />
        </View>
      )}
      <FormInput label={t('proplus.event.tz.label')} value={draft.tz} onChangeText={(v) => set({ tz: v })} editable={controls.fieldsEditable} autoCapitalize="none" placeholder={t('proplus.event.tz.placeholder')} inputAccessoryViewID={KEYBOARD_BAR_ID} />
      <View style={pp.chips}>
        <Chip label={t('proplus.event.tz.device', { tz: deviceTz })} selected={draft.tz === deviceTz} onPress={() => set({ tz: deviceTz })} />
        {lastTz && lastTz !== deviceTz && <Chip label={t('proplus.event.tz.previous', { tz: lastTz })} selected={draft.tz === lastTz} onPress={() => set({ tz: lastTz })} />}
      </View>
      {places.length > 0 && (
        <>
          <ThemedText style={pp.h2}>{t('proplus.event.place.heading')}</ThemedText>
          <View style={pp.chips}>
            <Chip label={t('proplus.event.place.none')} selected={draft.placeId === null} onPress={() => set({ placeId: null })} />
            {places.map((p) => <Chip key={p.id} label={p.name} selected={draft.placeId === p.id} onPress={() => set({ placeId: p.id })} />)}
          </View>
          {mapHref !== null && <GhostButton title={t('proplus.schedule.openMap')} tone="primary" onPress={() => router.push(internalHref(mapHref))} />}
        </>
      )}
      <FormInput label={t('proplus.place.memo.label')} value={draft.memo} onChangeText={(v) => set({ memo: v })} editable={controls.fieldsEditable} multiline inputAccessoryViewID={KEYBOARD_BAR_ID} />
      {/* 保存・削除に失敗した時は、入力を残したまま理由を出す（この部品は削除の保存の間も畳まれない） */}
      {flow.errors.map((e) => <ThemedText key={e} style={pp.error}>{e}</ThemedText>)}
      {controls.showSave && <PrimaryButton title={t(controls.saveLabel)} onPress={confirmSave} loading={flow.busy} disabled={!controls.saveEnabled} />}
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
