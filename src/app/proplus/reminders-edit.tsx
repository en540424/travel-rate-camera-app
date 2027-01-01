/**
 * リマインダーの追加・編集・削除（PP-03・W-16a。**通知は予約しない**：W-16b）。状態・入力の検査・文字数の残り・部品の出し分け・鳴る時刻のプレビュー・保存の入力は
 * `lib/proplus/reminders-screen-core.ts`・`reminders-ops-core.ts`、結果から「戻る・残って理由を出す」と二重の押下・「前面にある時だけ戻る」は
 * `lib/proplus/screen-flow-core.ts`（`hooks/use-apply-flow.ts`）の純粋関数。この画面は描くだけで、`access` は案内の部品へ渡すだけ・
 * store の `apply` は持たない（`flow.run(buildXxxOp(...))` だけ）・結果は読まない（静的テストで固定）。メモ・リストの編集の画面と同じ形。
 * - 相対：予定（終日でない）の何分前・何時間前・何日前。絶対：日付・時刻・時刻帯（現地の壁時計）。鳴る時刻は核の `reminderFireAt` で、入力の下に出す
 * - 見るだけ（`read_only`）：入力欄を出さず、題名・内容を**選んでコピーできる文字**として出す。保存・削除は出さない
 * - 削除を保存している間は、リマインダーが一度「無い」状態になる。フォームを畳まず（`deleting`）、失敗した時に理由を出す
 * - 追加は、**開いた時の旅行**へ保存する。別の旅行のものを開いた時は、その旅行の名前を出す
 * - H-X25 5-B：経路の引数 `tripId` があれば、追加はその旅行（終了した旅行でもよい。使用中の旅行・「終了」は変えない）。形が違う・消えた旅行は「旅行が見つかりません」
 *   （使用中の旅行へ落とさない）。使用中と違う旅行へ追加する時は、上に「旅行『…』を開いています」。旅行の行は読むだけ（`useOpenedTrip`）。
 *   **終了した旅行のリマインダーは追加・編集できるが、鳴らない**（D7）ので、そのフォームの旅行が終了している時は「鳴りません」と案内する（判定は 5-A の `endedTripIdsOf` と同じ1つ）
 * - 経路の引数 `eventId`（追加だけ）：その予定を選んだ形で開く（`newReminderDraft`）
 * - **対象（予定・項目）が消えたリマインダーは、画面が「対象なし」へ直さない**。選び直すまで保存を押せない（削除・完了は押せる）
 */
import { useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { Alert, ScrollView, Switch, View } from 'react-native';

import { FeatureCard } from '@/components/domain/FeatureHead';
import { NoTripGuide } from '@/components/proplus/no-trip-guide';
import { AccessNotice, Chip, joinSubParts, Notice, pp, ProPlusError } from '@/components/proplus/proplus-ui';
import { ThemedText } from '@/components/themed-text';
import { FormInput } from '@/components/ui/FormInput';
import { GhostButton } from '@/components/ui/GhostButton';
import { KeyboardDoneBar } from '@/components/ui/KeyboardDoneBar';
import { PrimaryButton } from '@/components/ui/PrimaryButton';
import { PROPLUS_LIMITS } from '@/config/proplus-limits';
import { useAllTripNames } from '@/hooks/use-all-trip-names';
import { useApplyFlow, type ApplyFlow } from '@/hooks/use-apply-flow';
import { useNow } from '@/hooks/use-now';
import { useOpenedTrip } from '@/hooks/use-opened-trip';
import { useNoContract, useProPlusAccess, useProPlusData } from '@/hooks/use-proplus';
import { useT } from '@/i18n';
import { WEEKDAY_SHORT_KEYS } from '@/i18n/weekday-keys';
import { notAddedShown } from '@/lib/proplus/draft-notice-core';
import { deviceTimeZone } from '@/lib/proplus/device-services';
import { applyReloadPatch, reloadedDraft } from '@/lib/proplus/edit-screen-common-core';
import {
  initialOpenedPin, openedTripBannerMessage, openedTripView, parseRouteTripId, routeTripParams, settleOpenedPin, type OpenedPin, type OpenedTripBanner,
} from '@/lib/proplus/opened-trip-core';
import { buildRemoveReminderOp, buildSaveReminderOp } from '@/lib/proplus/reminders-ops-core';
import {
  allDayRelativeMessageKey, applyReminderDraftPatch, checkReminderDraft, localYmd, noTripMessageKey, OFFSET_UNIT_KEYS, OFFSET_UNITS, openReminderDraft, openReminderRow, reminderPreviousZones,
  previewReminderFire, REMINDER_ITEM_KIND_KEYS, REMINDER_STATUS_KEYS, reminderEventChoices, reminderFormControls, reminderItemChoices, reminderOtherTripNotice, reminderPartTexts, reminderTripEnded,
  REMINDERS_WRITE_NOTICE_KEYS, resolveReminderEdit, selectedTargetChoice, newReminderDraft, offsetUnitMax,
  type ReminderActions, type ReminderDefaults, type ReminderDraft, type RemindersWriteNotice,
  sameReminderDraft,
} from '@/lib/proplus/reminders-screen-core';
import { useTripStore } from '@/stores/trip-store';
import { color, featureColor } from '@/theme/tokens';

const KEYBOARD_BAR_ID = 'proplus-reminders-edit';

/** データの読み込みが終わってからフォームを作る（読み込み前の空の値で初期化して、保存で上書きしないため） */
export default function ReminderEditScreen() {
  const { id, eventId } = useLocalSearchParams<{ id?: string; eventId?: string | string[] }>();
  const eventKey = id === undefined && typeof eventId === 'string' ? eventId : '';
  // 追加の初めの予定が替わったら、下書き・入力の印・旅行の固定ごと作り直す（前の下書きを残さない）
  return <ReminderEditBody key={eventKey} eventId={eventKey} />;
}

function ReminderEditBody({ eventId }: { eventId: string }) {
  const t = useT();
  const access = useProPlusAccess();
  const { id, tripId: tripParam } = useLocalSearchParams<{ id?: string; tripId?: string | string[] }>();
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
  // 流れ（門・忙しい印・理由・削除中の印）は、フォームを畳む側（この親）が持つ。削除を保存している間は一度「無い」状態になるが、
  // `flow.deleting` を状態の決めへ渡してフォームを畳まず、失敗の理由を残す。戻り先（一覧を経ずに直接開かれた時だけ使う）にも経路の旅行を持たせる
  const flow = useApplyFlow({ fallback: { pathname: '/proplus/reminders', params: routeTripParams(route) } });
  const state = resolveReminderEdit({
    keepDraft: typedPin?.key === settledPin.key,
    access, loadStatus, deleteIncomplete, saveUnknown, tripId: openedTripId, openedGate: opened.gate, reminderId: id ?? null, reminders: data.reminders, deleting: flow.deleting,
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
          <Notice tone="danger">{t(REMINDERS_WRITE_NOTICE_KEYS[state.notice])}</Notice>
        </ScrollView>
      );
    case 'noTrip':
      return (
        <View style={pp.content}>
          <NoTripGuide messageKey={noTripMessageKey(true)} />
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
          <Notice tone="danger">{t('proplus.reminders.error.notFound')}</Notice>
        </ScrollView>
      );
    case 'form':
      return (
        <ReminderEditForm
          key={`${id ?? 'new'}:${settledPin.key}`}
          reminderId={id ?? null}
          eventId={eventId}
          mode={state.mode}
          tripId={state.tripId}
          editable={state.editable}
          actions={state.actions}
          notice={state.notice}
          banner={opened.banner}
          flow={flow}
          onTyped={(dirty) => setTypedPin(dirty ? settledPin : null)}
        />
      );
  }
}

type FormProps = {
  reminderId: string | null;
  /** 追加の初めに選ぶ予定（経路の引数。無ければ空） */
  eventId: string;
  mode: 'create' | 'edit';
  /** このフォームのリマインダーの旅行（追加は開いた時の旅行・編集はそのリマインダー自身の旅行） */
  tripId: number;
  editable: boolean;
  actions: ReminderActions;
  notice: RemindersWriteNotice | null;
  /** 経路で開いた旅行の案内（追加の時だけ出す。編集は、そのリマインダー自身の旅行の案内〈`reminderOtherTripNotice`〉） */
  banner: OpenedTripBanner;
  flow: ApplyFlow;
  /** 欄・札で値を入れた */
  onTyped: (dirty: boolean) => void;
};

function ReminderEditForm({ reminderId, eventId, mode, tripId, editable, actions, notice, banner, flow, onTyped }: FormProps) {
  const t = useT();
  const access = useProPlusAccess();
  const { data, saveUnknown } = useProPlusData();
  const now = useNow();
  const activeTrip = useTripStore((s) => s.activeTrip);

  // 端末の今日・時刻帯（追加の下書きの初期値）。開いた時に1回だけ決める
  const [defaults] = useState<ReminderDefaults>(() => ({ todayYmd: localYmd(new Date()), deviceTz: deviceTimeZone() }));
  // 開いた時の値（編集：そのリマインダー。対象が消えていても、そのまま）。以後、リマインダーの有無には依らない（削除の保存の間に一度「無い」になる）
  const [original, setOriginal] = useState<ReminderDraft | null>(() => openReminderDraft({ reminderId, state: data, defaults }));
  const [draft, setDraft] = useState<ReminderDraft>(() => original ?? newReminderDraft({ state: data, tripId, defaults, eventId }));
  // 開いた時の形（追加で「何も打っていない」かを比べる）
  const [blank] = useState(draft);
  // いちばん新しい下書き。描き直しを挟まずに入力が続いても、印は古い下書きと比べない
  const latest = useRef(draft);
  // 見るだけの時に内容を文字で出すための行（開いた時の値。読み直した時は入れ直す）
  const [summary, setSummary] = useState(() => openReminderRow({ reminderId, state: data, now }));

  // 何も直していない間にほかで直されたら、描画の中で保存済みの値へそろえる（古い下書きの保存で、後の直しを上書きしない）。開く時と同じ変換を通した物どうしで比べる
  const reloaded = reloadedDraft({ mode, editable, busy: flow.busy, original, draft, stored: openReminderDraft({ reminderId, state: data, defaults }) }, sameReminderDraft);
  if (reloaded !== null) {
    setOriginal(reloaded);
    setSummary(openReminderRow({ reminderId, state: data, now }));
    setDraft((d) => applyReloadPatch(d, original, reloaded, sameReminderDraft));
  }

  const check = checkReminderDraft(draft, { state: data, tripId });
  const allDayKey = allDayRelativeMessageKey({ allDayRelative: check.allDayRelative, mode });
  const controls = reminderFormControls({ mode, editable, actions, busy: flow.busy, draft, original, state: data, tripId });
  // 追加の途中で残した下書き：契約が無いと言い切れる間は、欄を文字だけにする（予定・場所と同じ。確認中・確かめられない間は欄の形を変えない）
  const noContract = useNoContract();
  const plain = mode === 'create' && noContract;
  // 追加の途中で残した下書き（書けない）：鳴る時刻の見込みと、選び方の案内は出さない
  const kept = mode === 'create' && !controls.fieldsEditable;
  // 全部消して初めの形に戻ったら、残す下書きは無い
  const set = (patch: Partial<ReminderDraft>) => {
    latest.current = applyReminderDraftPatch(latest.current, patch, controls.fieldsEditable);
    if (mode === 'create' && controls.fieldsEditable) onTyped(!sameReminderDraft(latest.current, blank));
    setDraft((d) => applyReminderDraftPatch(d, patch, controls.fieldsEditable));
  };
  const preview = previewReminderFire({ draft, state: data, tripId, now });
  const events = reminderEventChoices(data.events, tripId, draft.trigger === 'relative');
  const items = reminderItemChoices({ state: data, tripId });
  const selectedTarget = selectedTargetChoice(draft, events, items);
  const previousZones = reminderPreviousZones(data.events, tripId, defaults.deviceTz);

  // 別の旅行のものを開いた時（id で直接）は、その旅行の名前を出す（名前を引けない〈消えた〉時は名前なしの案内）。
  // 同じ読み込みから、このフォームの旅行が終了しているかも決める（D7：終了した旅行のリマインダーは追加・編集できるが鳴らない。使用中の旅行と同じ旅行は読まない＝終了していない）
  const names = useAllTripNames(tripId !== activeTrip?.id);
  const otherTrip = reminderOtherTripNotice({ formTripId: tripId, activeTripId: activeTrip?.id ?? null, trips: names.trips });
  const tripEnded = reminderTripEnded({ formTripId: tripId, names });
  // 経路で旅行を開いた追加の画面は、上の案内（「旅行『…』を開いています」）を出す。同じ内容の他の旅行の案内は二重に出さない
  const openedBanner = mode === 'create' ? openedTripBannerMessage(banner) : null;

  function save() {
    if (!controls.saveEnabled) return;
    // 追加は、開いた時の旅行が保存の時にまだあるかを確かめる（無ければ別の旅行へ保存せず、理由を出して残る）
    flow.run(buildSaveReminderOp({ reminderId, tripId, draft }), { leaveOnSuccess: true, requireTripId: mode === 'create' ? tripId : null });
  }

  function remove() {
    if (reminderId === null) return;
    Alert.alert(t('proplus.reminders.delete.title'), t('proplus.reminders.delete.body'), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('common.delete'), style: 'destructive', onPress: () => flow.run(buildRemoveReminderOp(reminderId), { leaveOnSuccess: true, intent: 'delete' }) },
    ]);
  }

  const counter = (remaining: number) => (remaining >= 0 ? t('proplus.notes.counter.left', { count: remaining }) : t('proplus.notes.counter.over', { count: -remaining }));
  const showNone = controls.targetTypes.includes('none');
  const showItems = controls.targetTypes.includes('listItem');

  return (
    <>
      <ScrollView
        style={pp.screen}
        contentContainerStyle={pp.content}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        keyboardDismissMode="interactive">
        <AccessNotice access={access} />
        {notice !== null && <Notice tone="danger">{t(REMINDERS_WRITE_NOTICE_KEYS[notice])}</Notice>}
        {openedBanner !== null && <Notice>{t(openedBanner.key, openedBanner.params)}</Notice>}
        {otherTrip !== null && openedBanner === null && (
          <Notice>{otherTrip.name !== null ? t('proplus.reminders.edit.otherTrip', { name: otherTrip.name }) : t('proplus.reminders.edit.otherTripUnknown')}</Notice>
        )}
        {tripEnded && <Notice>{t('proplus.reminders.edit.tripEnded')}</Notice>}
        {notAddedShown({ plain, busy: flow.busy, saveUnknown }) && <Notice>{t('proplus.edit.notAdded')}</Notice>}
        {controls.asText ? (
          <FeatureCard feature="reminder" title={t('proplus.reminders.field.title')}>
            <ThemedText selectable style={{ fontWeight: '700', color: color.text }}>{draft.title}</ThemedText>
            {summary !== null && <ThemedText selectable style={pp.muted}>{joinSubParts(reminderPartTexts(summary.parts, t), t)}</ThemedText>}
          </FeatureCard>
        ) : (
          <>
            {/* 文字数は核と同じコードポイントで数える。RN の maxLength は UTF-16 の長さで数えて絵文字を早く止めるので使わない */}
            <FeatureCard feature="reminder" title={t('proplus.reminders.field.title')}>
              <FormInput
                plain={plain}
                editable={controls.fieldsEditable}
                accessibilityLabel={t('proplus.reminders.field.title')}
                value={draft.title}
                onChangeText={(v) => set({ title: v })}
                returnKeyType="done"
                inputAccessoryViewID={KEYBOARD_BAR_ID}
                error={check.titleOver ? counter(check.titleRemaining) : undefined}
              />
              {controls.showCounters && !check.titleOver && <ThemedText style={pp.muted}>{counter(check.titleRemaining)}</ThemedText>}
            </FeatureCard>
            <ThemedText style={[pp.h2, { color: featureColor.reminder.onSoft }]} accessibilityRole="header">{t('proplus.reminders.field.trigger')}</ThemedText>
            {plain ? (
              <ThemedText>{t(draft.trigger === 'relative' ? 'proplus.reminders.trigger.relative' : 'proplus.reminders.trigger.absolute')}</ThemedText>
            ) : (
              <View style={pp.chips}>
                <Chip label={t('proplus.reminders.trigger.relative')} selected={draft.trigger === 'relative'} disabled={!controls.fieldsEditable} onPress={() => set({ trigger: 'relative' })} />
                <Chip label={t('proplus.reminders.trigger.absolute')} selected={draft.trigger === 'absolute'} disabled={!controls.fieldsEditable} onPress={() => set({ trigger: 'absolute' })} />
              </View>
            )}
            <ThemedText style={[pp.h2, { color: featureColor.reminder.onSoft }]} accessibilityRole="header">{draft.trigger === 'relative' ? t('proplus.reminders.field.event') : t('proplus.reminders.field.target')}</ThemedText>
            {plain ? (
              <ThemedText>{events.find((c) => c.id === selectedTarget)?.title ?? items.find((i) => i.id === selectedTarget)?.title ?? (draft.targetType === 'none' ? t('proplus.reminders.target.none') : '—')}</ThemedText>
            ) : (
              <View style={pp.chips}>
                {showNone && <Chip label={t('proplus.reminders.target.none')} selected={draft.targetType === 'none'} disabled={!controls.fieldsEditable} onPress={() => set({ targetType: 'none', targetId: null })} />}
                {events.map((c) => (
                  <Chip
                    key={c.id}
                    label={joinSubParts([t('date.monthDayWeekday', { month: c.month, day: c.day, weekday: t(WEEKDAY_SHORT_KEYS[c.weekday]) }), c.title, c.allDay ? t('proplus.event.allDay') : null], t)}
                    selected={selectedTarget === c.id}
                    disabled={!controls.fieldsEditable}
                    onPress={() => set({ targetType: 'event', targetId: c.id })}
                  />
                ))}
                {showItems && items.map((i) => (
                  <Chip
                    key={i.id}
                    label={joinSubParts([t(REMINDER_ITEM_KIND_KEYS[i.listKind]), i.title], t)}
                    selected={selectedTarget === i.id}
                    disabled={!controls.fieldsEditable}
                    onPress={() => set({ targetType: 'listItem', targetId: i.id })}
                  />
                ))}
              </View>
            )}
            {check.targetGone && <Notice tone="danger">{t('proplus.reminders.edit.targetGone')}</Notice>}
            {!kept && draft.trigger === 'relative' && events.length === 0 && <Notice>{t('proplus.reminders.edit.noEvents')}</Notice>}
            {!kept && draft.trigger === 'relative' && !check.targetGone && draft.targetId === null && events.length > 0 && <ThemedText style={pp.muted}>{t('proplus.reminders.edit.pickEvent')}</ThemedText>}
            {allDayKey !== null && <ProPlusError onAppear>{t(allDayKey)}</ProPlusError>}
            {controls.showRelative && (
              <>
                <FormInput
                  plain={plain}
                  editable={controls.fieldsEditable}
                  label={t('proplus.reminders.field.amount')}
                  accessibilityLabel={t('proplus.reminders.field.amount')}
                  value={draft.amountText}
                  onChangeText={(v) => set({ amountText: v })}
                  keyboardType="number-pad"
                  inputAccessoryViewID={KEYBOARD_BAR_ID}
                  error={check.offsetInvalid ? t('proplus.reminders.error.offsetInvalid', { max: PROPLUS_LIMITS.reminderOffsetMaxMinutes, days: offsetUnitMax('day') }) : undefined}
                />
                {plain ? (
                  <ThemedText>{t(OFFSET_UNIT_KEYS[draft.unit])}</ThemedText>
                ) : (
                  <View style={pp.chips}>
                    {OFFSET_UNITS.map((u) => <Chip key={u} label={t(OFFSET_UNIT_KEYS[u])} selected={draft.unit === u} disabled={!controls.fieldsEditable} onPress={() => set({ unit: u })} />)}
                  </View>
                )}
                {controls.fieldsEditable && <ThemedText style={pp.muted}>{t('proplus.reminders.field.amount.hint', { days: offsetUnitMax('day') })}</ThemedText>}
              </>
            )}
            {controls.showAbsolute && (
              <>
                <FormInput
                  plain={plain}
                  editable={controls.fieldsEditable}
                  label={t(plain ? 'proplus.event.date.name' : 'proplus.event.date.label')}
                  accessibilityLabel={t(plain ? 'proplus.event.date.name' : 'proplus.event.date.label')}
                  value={draft.date}
                  onChangeText={(v) => set({ date: v })}
                  keyboardType="numbers-and-punctuation"
                  placeholder="YYYY-MM-DD"
                  inputAccessoryViewID={KEYBOARD_BAR_ID}
                  error={check.atLocalInvalid ? t('proplus.reminders.error.atLocalInvalid') : undefined}
                />
                <FormInput
                  plain={plain}
                  editable={controls.fieldsEditable}
                  label={t('proplus.reminders.field.time')}
                  accessibilityLabel={t('proplus.reminders.field.time')}
                  value={draft.time}
                  onChangeText={(v) => set({ time: v })}
                  keyboardType="numbers-and-punctuation"
                  placeholder="HH:MM"
                  inputAccessoryViewID={KEYBOARD_BAR_ID}
                />
                <FormInput
                  plain={plain}
                  editable={controls.fieldsEditable}
                  label={t('proplus.event.tz.label')}
                  accessibilityLabel={t('proplus.event.tz.label')}
                  value={draft.tz}
                  onChangeText={(v) => set({ tz: v })}
                  autoCapitalize="none"
                  placeholder={t('proplus.event.tz.placeholder')}
                  inputAccessoryViewID={KEYBOARD_BAR_ID}
                  error={check.tzInvalid ? t('proplus.reminders.error.tzInvalid') : undefined}
                />
                {!plain && <View style={pp.chips}>
                  <Chip label={t('proplus.event.tz.device', { tz: defaults.deviceTz })} selected={draft.tz === defaults.deviceTz} disabled={!controls.fieldsEditable} onPress={() => set({ tz: defaults.deviceTz })} />
                  {previousZones.map((z) => <Chip key={z} label={t('proplus.event.tz.previous', { tz: z })} selected={draft.tz === z} disabled={!controls.fieldsEditable} onPress={() => set({ tz: z })} />)}
                </View>}
              </>
            )}
            {plain ? (
              <ThemedText>{t(draft.enabled ? 'proplus.reminders.field.enabled' : REMINDER_STATUS_KEYS.disabled)}</ThemedText>
            ) : (
              <View style={[pp.rowButtons, { alignItems: 'center' }]}>
                <ThemedText style={{ flex: 1 }}>{t('proplus.reminders.field.enabled')}</ThemedText>
                <Switch accessibilityLabel={t('proplus.reminders.field.enabled')} value={draft.enabled} onValueChange={(v) => set({ enabled: v })} disabled={!controls.fieldsEditable} />
              </View>
            )}
            {!kept && preview.kind === 'fire' && (
              <>
                <ThemedText style={pp.muted}>{t('proplus.reminders.preview', { date: preview.fire.date, time: preview.fire.time, tz: preview.fire.zone })}</ThemedText>
                {preview.past && <ThemedText style={pp.warn}>{t('proplus.reminders.preview.past')}</ThemedText>}
                {preview.allDayBase && <ThemedText style={pp.warn}>{t('proplus.reminders.row.allDayBase')}</ThemedText>}
              </>
            )}
          </>
        )}
        {/* 保存・削除に失敗した時は、入力を残したまま理由を出す（この部品は削除の保存の間も畳まれない） */}
        <ProPlusError quiet={notice !== null} token={flow.errors}>{flow.errors}</ProPlusError>
        {controls.showSave && <PrimaryButton title={t(controls.saveLabel)} onPress={save} loading={flow.busy} disabled={!controls.saveEnabled} />}
        {controls.showDelete && <GhostButton title={t('proplus.reminders.delete.button')} tone="danger" disabled={!controls.deleteEnabled} onPress={remove} />}
      </ScrollView>
      <KeyboardDoneBar id={KEYBOARD_BAR_ID} />
    </>
  );
}
