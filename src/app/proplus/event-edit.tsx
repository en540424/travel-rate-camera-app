/**
 * 予定の追加・編集・削除と、端末カレンダー／Googleカレンダーへの追加（片方向のコピー）。
 * 時刻は現地の壁時計＋タイムゾーンで持つ（端末の時刻設定に依存しない）。
 */
import { router, useLocalSearchParams, useNavigation } from 'expo-router';
import { useState } from 'react';
import { Alert, ScrollView, Switch, View } from 'react-native';

import { AccessNotice, Chip, Notice, pp } from '@/components/proplus/proplus-ui';
import { ThemedText } from '@/components/themed-text';
import { FormInput } from '@/components/ui/FormInput';
import { KeyboardDoneBar } from '@/components/ui/KeyboardDoneBar';
import { GhostButton } from '@/components/ui/GhostButton';
import { PrimaryButton } from '@/components/ui/PrimaryButton';
import { SecondaryButton } from '@/components/ui/SecondaryButton';
import { useProPlusAccess, useProPlusData } from '@/hooks/use-proplus';
import { useT } from '@/i18n';
import { canEditProPlusData } from '@/lib/proplus/proplus-access-core';
import { addToDeviceCalendar, deviceTimeZone, openExternalUrl } from '@/lib/proplus/device-services';
import {
  EVENT_KIND_KEYS, EVENT_KINDS, findDuplicate, googleCalendarUrl, toCalendarPayload, type EventKind, type TripEvent,
} from '@/lib/proplus/trip-events-core';
import { proPlusOps } from '@/stores/proplus-store';
import { useTripStore } from '@/stores/trip-store';

function todayLocal(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** データの読み込みが終わってからフォームを作る（読み込み前の空の値で初期化して、保存で上書きしないため） */
export default function EventEditScreen() {
  const t = useT();
  const { status } = useProPlusData();
  if (status === 'idle' || status === 'loading') return <View style={pp.content}><ThemedText style={pp.muted}>{t('proplus.ui.loading')}</ThemedText></View>;
  return <EventEditForm />;
}

const KEYBOARD_BAR_ID = 'proplus-event-edit';

function EventEditForm() {
  const t = useT();
  // date：カレンダーで選んだ日から「予定を追加」した時の日付（新しい予定だけ・YYYY-MM-DD の形の時だけ使う）
  const { id, date: dateParam } = useLocalSearchParams<{ id?: string; date?: string }>();
  const navigation = useNavigation();
  const initialDate = !id && dateParam && /^\d{4}-\d{2}-\d{2}$/.test(dateParam) ? dateParam : null;
  const access = useProPlusAccess();
  const { data, apply, blockedReason } = useProPlusData();
  const activeTrip = useTripStore((s) => s.activeTrip);
  const current = id ? data.events.find((e) => e.id === id && e.deletedAt === null) ?? null : null;
  const editable = canEditProPlusData(access) && !blockedReason;
  const tripId = current?.tripId ?? activeTrip?.id ?? null;
  const lastTz = data.events.filter((e) => e.tripId === tripId && e.deletedAt === null).at(-1)?.tz;

  const [title, setTitle] = useState(current?.title ?? '');
  const [kind, setKind] = useState<EventKind>(current?.kind ?? 'sightseeing');
  const [allDay, setAllDay] = useState(current?.allDay ?? false);
  const [date, setDate] = useState(current?.startsLocal.slice(0, 10) ?? initialDate ?? activeTrip?.started_at?.slice(0, 10) ?? todayLocal());
  const [time, setTime] = useState(current && !current.allDay ? current.startsLocal.slice(11, 16) : '10:00');
  const [endTime, setEndTime] = useState(current?.endsLocal && !current.allDay ? current.endsLocal.slice(11, 16) : '');
  const [tz, setTz] = useState(current?.tz ?? lastTz ?? deviceTimeZone());
  const [placeId, setPlaceId] = useState<string | null>(current?.placeId ?? null);
  const [memo, setMemo] = useState(current?.memo ?? '');
  const [errors, setErrors] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const places = data.places.filter((p) => p.deletedAt === null && (p.tripId === tripId || p.id === placeId));

  // 旅行の期間の警告は、予定の旅行が使用中の旅行と同じ時だけ出す（別の旅行の期間で判定しない）
  const tripRange = activeTrip && activeTrip.id === tripId ? { startDate: activeTrip.started_at?.slice(0, 10) ?? null, endDate: activeTrip.ended_at?.slice(0, 10) ?? null } : undefined;

  function buildInput() {
    const startsLocal = allDay ? date.trim() : `${date.trim()}T${time.trim()}`;
    const endsLocal = allDay || !endTime.trim() ? null : `${date.trim()}T${endTime.trim()}`;
    return { tripId: tripId ?? -1, kind, title, startsLocal, endsLocal, tz: tz.trim(), allDay, placeId, memo };
  }

  async function persist(): Promise<TripEvent | null> {
    const input = buildInput();
    const r = current
      ? await apply((s, c) => proPlusOps.updateEvent(s, current.id, input, c, tripRange))
      : await apply((s, c) => proPlusOps.addEvent(s, input, c, tripRange));
    if (!r.ok) { setErrors(r.errors); return null; }
    if (r.warnings?.length) Alert.alert(t('proplus.event.warning.title'), r.warnings.join('\n'));
    return r.value;
  }

  async function save() {
    if (saving || tripId == null) return;
    const input = buildInput();
    const dup = findDuplicate(data.events, input, current?.id);
    const go = async () => {
      setSaving(true);
      const saved = await persist();
      setSaving(false);
      if (!saved) return;
      // カレンダーから直接「予定を追加」した時（この Stack の最初の画面）は、保存した予定が見える一覧へ置き換える
      // （一覧から戻るとカレンダー）。一覧から開いた時は今までどおり一覧へ戻る
      if (navigation.getState()?.index === 0) router.replace('/proplus/schedule');
      else router.back();
    };
    if (dup) {
      Alert.alert(t('proplus.event.duplicate.title'), t('proplus.event.duplicate.body', { title: dup.title, start: dup.startsLocal.replace('T', ' ') }), [
        { text: t('proplus.event.duplicate.cancel'), style: 'cancel' },
        { text: t('proplus.event.duplicate.confirm'), onPress: go },
      ]);
    } else {
      await go();
    }
  }

  function placeName(pid: string | null) {
    return pid ? data.places.find((p) => p.id === pid)?.name ?? null : null;
  }

  async function addToCalendar() {
    if (!current) return;
    const payload = toCalendarPayload(current, placeName(current.placeId), t);
    if (!payload) return;
    const r = await addToDeviceCalendar(payload);
    if (r.status === 'denied') Alert.alert(t('proplus.event.calendar.denied.title'), t('proplus.event.calendar.denied.body'));
    else if (r.status === 'unavailable' || r.status === 'error') Alert.alert(t('proplus.event.calendar.failed.title'), t('proplus.event.calendar.failed.body'));
  }

  async function addToGoogle() {
    if (!current) return;
    const url = googleCalendarUrl(current, placeName(current.placeId));
    if (!url || !(await openExternalUrl(url))) Alert.alert(t('proplus.event.google.failed'));
  }

  function remove() {
    if (!current) return;
    Alert.alert(t('proplus.event.delete.title'), t('proplus.event.delete.body'), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('common.delete'), style: 'destructive', onPress: async () => {
        const r = await apply((s, c) => proPlusOps.deleteEvent(s, current.id, c));
        if (r.ok) router.back(); else setErrors(r.errors);
      } },
    ]);
  }

  if (tripId == null) {
    return (
      <View style={pp.content}>
        <Notice>{t('proplus.event.needTrip')}</Notice>
        <SecondaryButton title={t('proplus.schedule.pickTrip.action')} onPress={() => router.push('/trip-list')} />
      </View>
    );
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
      <AccessNotice access={access} blocked={blockedReason} />
      <FormInput label={t('proplus.event.title.label')} value={title} onChangeText={setTitle} editable={editable} placeholder={t('proplus.event.title.placeholder')} maxLength={80} returnKeyType="done" inputAccessoryViewID={KEYBOARD_BAR_ID} />
      <View style={pp.chips}>
        {EVENT_KINDS.map((k) => <Chip key={k} label={t(EVENT_KIND_KEYS[k])} selected={kind === k} onPress={() => editable && setKind(k)} />)}
      </View>
      <View style={[pp.rowButtons, { alignItems: 'center' }]}>
        <ThemedText style={{ flex: 1 }}>{t('proplus.event.allDay')}</ThemedText>
        <Switch value={allDay} onValueChange={setAllDay} disabled={!editable} />
      </View>
      <FormInput label={t('proplus.event.date.label')} value={date} onChangeText={setDate} editable={editable} keyboardType="numbers-and-punctuation" placeholder="YYYY-MM-DD" inputAccessoryViewID={KEYBOARD_BAR_ID} />
      {!allDay && (
        <View style={pp.rowButtons}>
          <FormInput label={t('proplus.event.start.label')} value={time} onChangeText={setTime} editable={editable} keyboardType="numbers-and-punctuation" placeholder="HH:MM" containerStyle={{ flex: 1 }} inputAccessoryViewID={KEYBOARD_BAR_ID} />
          <FormInput label={t('proplus.event.end.label')} value={endTime} onChangeText={setEndTime} editable={editable} keyboardType="numbers-and-punctuation" placeholder="HH:MM" containerStyle={{ flex: 1 }} inputAccessoryViewID={KEYBOARD_BAR_ID} />
        </View>
      )}
      <FormInput label={t('proplus.event.tz.label')} value={tz} onChangeText={setTz} editable={editable} autoCapitalize="none" placeholder={t('proplus.event.tz.placeholder')} inputAccessoryViewID={KEYBOARD_BAR_ID} />
      <View style={pp.chips}>
        <Chip label={t('proplus.event.tz.device', { tz: deviceTimeZone() })} selected={tz === deviceTimeZone()} onPress={() => editable && setTz(deviceTimeZone())} />
        {lastTz && lastTz !== deviceTimeZone() && <Chip label={t('proplus.event.tz.previous', { tz: lastTz })} selected={tz === lastTz} onPress={() => editable && setTz(lastTz)} />}
      </View>
      {places.length > 0 && (
        <>
          <ThemedText style={pp.h2}>{t('proplus.event.place.heading')}</ThemedText>
          <View style={pp.chips}>
            <Chip label={t('proplus.event.place.none')} selected={placeId === null} onPress={() => editable && setPlaceId(null)} />
            {places.map((p) => <Chip key={p.id} label={p.name} selected={placeId === p.id} onPress={() => editable && setPlaceId(p.id)} />)}
          </View>
        </>
      )}
      <FormInput label={t('proplus.place.memo.label')} value={memo} onChangeText={setMemo} editable={editable} multiline inputAccessoryViewID={KEYBOARD_BAR_ID} />
      {errors.map((e) => <ThemedText key={e} style={pp.error}>{e}</ThemedText>)}
      {editable && <PrimaryButton title={current ? t('common.save') : t('proplus.ui.add')} onPress={save} loading={saving} />}
      {current && (
        <>
          <SecondaryButton title={t('proplus.event.calendar.addDevice')} onPress={addToCalendar} />
          <GhostButton title={t('proplus.event.calendar.addGoogle')} tone="primary" onPress={addToGoogle} />
          <ThemedText style={pp.muted}>{t('proplus.event.calendar.copyNote')}</ThemedText>
          {editable && <GhostButton title={t('proplus.event.delete.button')} tone="danger" onPress={remove} />}
        </>
      )}
    </ScrollView>
    <KeyboardDoneBar id={KEYBOARD_BAR_ID} />
    </>
  );
}
