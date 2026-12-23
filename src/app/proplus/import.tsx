/**
 * PP-09-B「貼り付けて追加」：地図のリンクを貼り、確認して、場所（と予定）を 1 回の保存で登録する。旅程の読み取りは無い。
 * - 経路の引数は `tripId` と入り口の固定の値 `from=map` だけ。貼る文・URL は経路で受けない
 * - クリップボードは公式の貼り付けボタンを押した時だけ受ける（開いただけでは読まない）。URL の文字は、取り込んだ後は画面に出さない
 * - 状態・入力の直し方・押せるかは `lib/proplus/import-screen-core.ts`、保存の形は `import-core.ts`、結果から「戻る・残って理由を出す」は `useApplyFlow`
 * - 旅行の決め方は予定の追加と同じ（経路の旅行が先・開いた時の旅行に固定・終了した旅行にも追加できる）
 * - 入力がある間は、権利の失効・読み込みの停止などでもフォームを畳まない
 * - 入力がある時に戻ると「破棄しますか？」を聞く（H-X50・`useDiscardGuard`）
 */
import { useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { Alert, ScrollView, Switch, View } from 'react-native';

import { MapLinkPasteButton } from '@/components/proplus/map-link-paste-button';
import { NoTripGuide } from '@/components/proplus/no-trip-guide';
import { AccessNotice, Chip, joinSubParts, Notice, pp } from '@/components/proplus/proplus-ui';
import { ThemedText } from '@/components/themed-text';
import { FormInput } from '@/components/ui/FormInput';
import { KeyboardDoneBar } from '@/components/ui/KeyboardDoneBar';
import { PrimaryButton } from '@/components/ui/PrimaryButton';
import { useApplyFlow, type ApplyFlow } from '@/hooks/use-apply-flow';
import { useDiscardGuard } from '@/hooks/use-discard-guard';
import { useOpenedTrip } from '@/hooks/use-opened-trip';
import { useProPlusAccess, useProPlusData } from '@/hooks/use-proplus';
import { useT } from '@/i18n';
import { deviceTimeZone } from '@/lib/proplus/device-services';
import { EDIT_WRITE_NOTICE_KEYS } from '@/lib/proplus/edit-screen-common-core';
import { eventFormTrip, eventLastTz, eventLengthLine, eventPreviousZones, eventTripRange, openEventDraft, showEndZone, todayLocalDate } from '@/lib/proplus/events-screen-core';
import { buildImportOp, linkFormAllDay, linkFormHasMemo, linkFormTimes, linkFormTitle, type ImportEntry } from '@/lib/proplus/import-core';
import {
  applyImportPatch, EMPTY_IMPORT_DRAFT, importActiveForm, importControls, importHasInput, importLeaveNeedsConfirm, importNameCandidate, importPlaceView, importScreenView, importSubmit, importTextIssues,
  linkChoices, parseImportEntry, resolveImportEdit, type ImportEditState, type ImportPatch, type ImportScreenDraft,
} from '@/lib/proplus/import-screen-core';
import {
  initialOpenedPin, openedTripBannerMessage, openedTripView, parseRouteTripId, routeTripParams, settleOpenedPin, type OpenedPin, type OpenedTripBanner, type OpenedTripLoad,
} from '@/lib/proplus/opened-trip-core';
import { createTapGate } from '@/lib/proplus/screen-flow-core';
import { EVENT_KIND_KEYS, EVENT_KINDS } from '@/lib/proplus/trip-events-core';
import { useTripStore } from '@/stores/trip-store';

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

  return (
    <ImportForm
      key={`import:${settledPin.key}`}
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
};

function ImportForm({ state, tripId, entry, banner, openedLoad, flow }: FormProps) {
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
  const view = importScreenView(state, importHasInput(draft));
  // 下の早い return より前で呼ぶ（書けなくなって入力を残している間も確認する）
  useDiscardGuard(importLeaveNeedsConfirm(draft, flow.busy), { title: 'proplus.import.discard.title', body: 'proplus.import.discard.body' });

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
  const form = importActiveForm(draft);
  const previousZones = eventPreviousZones(data.events, tripId, deviceTz);
  // 終わりの欄の出し分けと長さの行は、下書きと同じ「終日かどうか」で見る
  const times = form === null ? null : linkFormTimes(form);
  const length = times === null ? null : eventLengthLine(times, t);
  const submit = form === null || tripId === null ? null : importSubmit({ form, tripId, places: data.places, events: data.events, tripRange, t });
  const placeView = form === null || tripId === null ? null : importPlaceView(form, data.places, tripId, flow.busy);
  const controls = importControls({ editable: view.editable, busy: flow.busy, hasWork: submit?.hasWork === true, blocked: placeView !== null && placeView.issue !== null });
  const change = (patch: ImportPatch) => setDraft((d) => applyImportPatch(d, patch, controls.fieldsEditable));
  const choices = linkChoices(draft.pasted);
  const candidate = importNameCandidate(draft.pasted, draft.url);
  const openedBanner = openedTripBannerMessage(banner);

  function commit() {
    if (!controls.saveEnabled) return;
    if (tripId === null || submit === null) return;
    const drafts = submit.drafts;
    flow.run(buildImportOp({ tripId, drafts, tripRange }), { leaveOnSuccess: true, requireTripId: tripId });
    if (submit.warnings.length > 0 && warnGate.current.tap()) Alert.alert(t('proplus.event.warning.title'), submit.warnings.join('\n'));
  }

  function confirmSave() {
    if (!controls.saveEnabled || submit === null) return;
    setChecked(true);
    if (submit.errors.length > 0) return;
    if (submit.duplicate === null) {
      commit();
      return;
    }
    Alert.alert(t('proplus.event.duplicate.title'), t('proplus.event.duplicate.body', submit.duplicate), [
      { text: t('proplus.event.duplicate.cancel'), style: 'cancel' },
      { text: t('proplus.event.duplicate.confirm'), onPress: commit },
    ]);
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
      <FormInput label={t('proplus.import.input.label')} accessibilityLabel={t('proplus.import.input.label')} value={draft.text} onChangeText={(v) => change({ kind: 'type', text: v })} onBlur={() => change({ kind: 'commit', context })}
        editable={controls.fieldsEditable} placeholder={t('proplus.import.input.placeholder')} multiline autoCapitalize="none" autoCorrect={false} inputAccessoryViewID={KEYBOARD_BAR_ID} />
      {controls.fieldsEditable && <MapLinkPasteButton onPaste={(text) => change({ kind: 'paste', text, context, at: Date.now() })} />}
      {importTextIssues(draft).map((k) => <ThemedText key={k} style={pp.error}>{t(k)}</ThemedText>)}
      {draft.notices.map((k) => <ThemedText key={k} style={pp.muted}>{t(k)}</ThemedText>)}
      {draft.text.trim() === '' && choices.length > 1 && (
        <>
          <ThemedText style={pp.h2}>{t('proplus.mapLink.many')}</ThemedText>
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
              <ThemedText style={pp.h2}>{t('proplus.mapLink.duplicate.title')}</ThemedText>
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
              {placeView.issue !== null && <ThemedText style={pp.error}>{t(placeView.issue)}</ThemedText>}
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
                autoCapitalize="none" placeholder={t('proplus.event.tz.placeholder')} inputAccessoryViewID={KEYBOARD_BAR_ID} />
              <View style={pp.chips}>
                <Chip label={t('proplus.event.tz.device', { tz: deviceTz })} selected={form.tz === deviceTz} onPress={() => change({ kind: 'form', patch: { tz: deviceTz } })} />
                {previousZones.map((z) => <Chip key={z} label={t('proplus.event.tz.previous', { tz: z })} selected={form.tz === z} onPress={() => change({ kind: 'form', patch: { tz: z } })} />)}
              </View>
              {times !== null && showEndZone(times) && (
                <>
                  <FormInput label={t('proplus.event.endTz.label')} accessibilityLabel={t('proplus.event.endTz.label')} value={form.endsTz} onChangeText={(v) => change({ kind: 'form', patch: { endsTz: v } })} editable={controls.fieldsEditable}
                    autoCapitalize="none" placeholder={t('proplus.event.tz.placeholder')} inputAccessoryViewID={KEYBOARD_BAR_ID} />
                  <View style={pp.chips}>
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
          {checked && submit !== null && submit.errors.map((e) => <ThemedText key={e} style={pp.error}>{e}</ThemedText>)}
          {submit !== null && submit.nothingKey !== null && !flow.busy && <ThemedText style={pp.muted}>{t(submit.nothingKey)}</ThemedText>}
        </>
      )}
      {/* 保存に失敗した理由は、押せなくなっても・確認の欄が隠れても残す */}
      {flow.errors.map((e) => <ThemedText key={e} style={pp.error}>{e}</ThemedText>)}
      {form !== null && <PrimaryButton title={t('proplus.ui.add')} onPress={confirmSave} loading={flow.busy} disabled={!controls.saveEnabled} />}
    </ScrollView>
    <KeyboardDoneBar id={KEYBOARD_BAR_ID} />
    </>
  );
}
