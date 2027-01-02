/**
 * PP-09-A：確認の画面の 1 行と、その場で直す欄（設計書 pp09 §5-5）。描くだけ（状態は core。保存の部品を持たない）。
 * 選ぶ部品と直す部品は入れ子にしない（読み上げで両方に届く）。印は色だけでなく文字で出す。文字は省略しない（大きい文字でも全部読める）。
 */
import { memo } from 'react';
import { Pressable, StyleSheet, Switch, View } from 'react-native';

import { Chip, joinSubParts, pp, ProPlusError } from '@/components/proplus/proplus-ui';
import { ThemedText } from '@/components/themed-text';
import { FormInput } from '@/components/ui/FormInput';
import { LineIcon } from '@/components/ui/LineIcon';
import { PrimaryButton } from '@/components/ui/PrimaryButton';
import { SecondaryButton } from '@/components/ui/SecondaryButton';
import { useAppLanguage, useT } from '@/i18n';
import { REGION_FORMAT } from '@/i18n/region-format';
import { eventLengthLine, showEndZone } from '@/lib/proplus/events-screen-core';
import type { ItineraryContext } from '@/lib/proplus/itinerary-draft-core';
import {
  chooseItineraryLink, chooseItineraryPlace, ITINERARY_MARK_KEYS, itineraryPlaceOptions, typeItineraryEdit, updateItineraryEdit,
  type ItineraryEditBuffer, type ItineraryRow, type ItineraryScreen,
} from '@/lib/proplus/itinerary-screen-core';
import type { Place } from '@/lib/proplus/places-core';
import { EVENT_KIND_KEYS, EVENT_KINDS, eventZoneNote, parseLocal } from '@/lib/proplus/trip-events-core';
import { formatEventTimeLocal } from '@/utils/locale-date-core';
import { color, featureColor, spacing } from '@/theme/tokens';

export type ItineraryChange = (next: (s: ItineraryScreen, c: ItineraryContext) => ItineraryScreen) => void;

type Props = {
  row: ItineraryRow;
  /** この行を直している時だけ（打っている間も、ほかの行は描き直さない） */
  buffer: ItineraryEditBuffer | null;
  places: readonly Place[] | null;
  tripId: number;
  deviceTz: string;
  /** 「前の予定」のチップの候補（直している行にだけ渡す） */
  previousZones: readonly string[] | null;
  editable: boolean;
  keyboardBarId: string;
  onToggle: (key: string) => void;
  onSelect: (key: string) => void;
  change: ItineraryChange;
};

function Row({ row, buffer, places, tripId, deviceTz, previousZones, editable, keyboardBarId, onToggle, onSelect, change }: Props) {
  const t = useT();
  const language = useAppLanguage();
  // 日付の無い行も時刻は出す（仮の日を置く。終了日は、日付がある時だけ使う）
  const dated = parseLocal(row.date, true) !== null;
  const day = dated ? row.date : '2000-01-01';
  const endDay = dated && parseLocal(row.endDate, true) !== null ? row.endDate : '';
  const { allDay } = row;
  const times = {
    startsLocal: allDay ? day : `${day}T${row.time}`,
    endsLocal: allDay ? endDay || null : row.endTime !== '' ? `${endDay || day}T${row.endTime}` : endDay ? `${endDay}T` : null,
    allDay, tz: row.tz, endsTz: row.endsTz || null,
  };
  const clock = (value: string) => (value === '' ? '' : formatEventTimeLocal({ ...times, startsLocal: `${day}T${value}`, endsLocal: null }, t, REGION_FORMAT.clock, language));
  // 開始か終了の時刻が欠けた行は、入っている値だけを出す（終日とは出さない）
  const missing = !allDay && (row.time === '' || (row.endTime === '' && endDay !== ''));
  const endText = [endDay === '' ? '' : t('date.monthDayShort', { month: endDay.slice(5, 7), day: endDay.slice(8, 10) }), clock(row.endTime)].filter(Boolean).join(' ');
  const time = !missing ? formatEventTimeLocal(times, t, REGION_FORMAT.clock, language)
    : endText === '' ? '' : t('proplus.event.timeRange', { start: clock(row.time), end: endText });
  const startZone = row.sharedZone ? t('proplus.itinerary.tz.shared', { tz: row.tz }) : row.tz;
  // 終わりの時刻帯が違う行は、開始と終了の両方を出す
  const endNote = eventZoneNote(times, row.tz, t);
  const zone = row.allDay ? null : endNote === null ? startZone : row.sharedZone ? joinSubParts([startZone, endNote], t) : endNote;
  let placeText: string | null = null;
  if (row.place.mode === 'new') placeText = joinSubParts([t('proplus.itinerary.place.new'), row.place.name], t);
  else if (row.place.mode === 'existing') placeText = joinSubParts([t('proplus.itinerary.place.existing'), row.place.name], t);

  return (
    <View style={[styles.row, row.selected && styles.rowOn]}>
      <View style={styles.head}>
        <Pressable
          onPress={() => onSelect(row.key)}
          disabled={!editable}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: row.selected, disabled: !editable }}
          accessibilityLabel={t('proplus.itinerary.row.select', { title: row.title })}
          style={styles.check}>
          {row.selected
            ? <LineIcon name={{ ios: 'checkmark.square.fill', android: 'check_box', web: 'check_box' }} color={color.primaryDark} size={22} />
            : <LineIcon name={{ ios: 'square', android: 'check_box_outline_blank', web: 'check_box_outline_blank' }} color={color.primaryDark} size={22} />}
        </Pressable>
        <Pressable
          onPress={() => onToggle(row.key)}
          disabled={!editable}
          accessibilityRole="button"
          accessibilityHint={t('proplus.itinerary.row.edit')}
          accessibilityState={{ expanded: buffer !== null, disabled: !editable }}
          style={({ pressed }) => [styles.body, pressed && styles.pressed]}>
          <ThemedText style={styles.title}>{joinSubParts([time, row.title], t)}</ThemedText>
          <ThemedText style={pp.muted}>{joinSubParts([t(EVENT_KIND_KEYS[row.kind]), zone], t)}</ThemedText>
          {placeText !== null && <ThemedText style={pp.muted}>{placeText}</ThemedText>}
          {row.place.mode !== 'none' && row.place.addsLink && <ThemedText style={pp.muted}>{t('proplus.itinerary.place.addLink')}</ThemedText>}
          {row.place.mode === 'existing' && row.place.otherLink && <ThemedText style={pp.warn}>{t('proplus.itinerary.place.otherLink')}</ThemedText>}
          {row.marks.map((m) => warnLine(m, t(ITINERARY_MARK_KEYS[m])))}
          {row.partners.map((p, i) => <ThemedText key={i} style={pp.muted}>{t('proplus.itinerary.partner', { title: p.title, start: p.start })}</ThemedText>)}
          <ProPlusError quiet>{row.errors}</ProPlusError>
          {row.warnings.map((w) => warnLine(w, w))}
          {row.linkConflict && <ProPlusError quiet>{t('proplus.itinerary.linkConflict')}</ProPlusError>}
          {row.editedUnselected && <ThemedText style={pp.muted}>{t('proplus.itinerary.editedUnselected')}</ThemedText>}
          {row.source.map((s) => <ThemedText key={s.line} style={styles.source}>{`${s.line}  ${s.text}`}</ThemedText>)}
        </Pressable>
      </View>
      {buffer !== null && places !== null && (
        <Editor buffer={buffer} row={row} places={places} tripId={tripId} deviceTz={deviceTz} previousZones={previousZones} editable={editable}
          keyboardBarId={keyboardBarId} onToggle={onToggle} change={change} />
      )}
    </View>
  );
}

export const ItineraryRowView = memo(Row);

type EditorProps = Omit<Props, 'buffer' | 'places' | 'onSelect'> & { buffer: ItineraryEditBuffer; places: readonly Place[] };

/** 打った文字は手元に持つだけ。下書きへの反映（「同じ予定」の計算）は、閉じる時・選ぶ時・追加の時 */
function Editor({ buffer, row, places, tripId, deviceTz, previousZones, editable, keyboardBarId, onToggle, change }: EditorProps) {
  const t = useT();
  const set = (patch: Partial<Omit<ItineraryEditBuffer, 'key'>>) => change((s) => typeItineraryEdit(s, patch));
  const options = itineraryPlaceOptions({ buffer, links: row.links, places, tripId });
  const choose = (choice: Parameters<typeof chooseItineraryPlace>[1]) => change((s) => updateItineraryEdit(s, (b) => chooseItineraryPlace(b, choice, { links: row.links, places })));
  const input = { editable, inputAccessoryViewID: keyboardBarId };
  const zones = previousZones ?? [];
  const length = eventLengthLine(buffer, t);

  return (
    <View style={styles.editor}>
      <FormInput label={t('proplus.event.title.label')} accessibilityLabel={t('proplus.event.title.label')} value={buffer.title} onChangeText={(v) => set({ title: v })} maxLength={80} {...input} />
      <FormInput label={t('proplus.event.date.label')} accessibilityLabel={t('proplus.event.date.label')} value={buffer.date} onChangeText={(v) => set({ date: v })}
        keyboardType="numbers-and-punctuation" placeholder="YYYY-MM-DD" {...input} />
      <View style={[pp.rowButtons, styles.center]}>
        <ThemedText style={styles.grow}>{t('proplus.event.allDay')}</ThemedText>
        <Switch value={buffer.allDay} onValueChange={(v) => set({ allDay: v })} disabled={!editable} accessibilityLabel={t('proplus.event.allDay')} />
      </View>
      {!buffer.allDay && (
        <>
          <FormInput label={t('proplus.event.start.label')} accessibilityLabel={t('proplus.event.start.label')} value={buffer.time} onChangeText={(v) => set({ time: v })}
            keyboardType="numbers-and-punctuation" placeholder="HH:MM" {...input} />
          <FormInput label={t('proplus.event.end.label')} accessibilityLabel={t('proplus.event.end.label')} value={buffer.endTime} onChangeText={(v) => set({ endTime: v })}
            keyboardType="numbers-and-punctuation" placeholder="HH:MM" {...input} />
        </>
      )}
      <FormInput label={t('proplus.event.endDate.label')} accessibilityLabel={t('proplus.event.endDate.label')} value={buffer.endDate} onChangeText={(v) => set({ endDate: v })}
        keyboardType="numbers-and-punctuation" placeholder="YYYY-MM-DD" {...input} />
      <View style={pp.chips}>
        {EVENT_KINDS.map((k) => <Chip key={k} label={t(EVENT_KIND_KEYS[k])} selected={buffer.kind === k} onPress={() => set({ kind: k })} />)}
      </View>
      <FormInput label={t('proplus.event.tz.label')} accessibilityLabel={t('proplus.event.tz.label')} value={buffer.tz} onChangeText={(v) => set({ tz: v })}
        autoCapitalize="none" placeholder={t('proplus.event.tz.placeholder')} {...input} />
      <View style={pp.chips}>
        <Chip label={t('proplus.event.tz.device', { tz: deviceTz })} selected={buffer.tz === deviceTz} onPress={() => set({ tz: deviceTz })} />
        {zones.map((z) => <Chip key={z} label={t('proplus.event.tz.previous', { tz: z })} selected={buffer.tz === z} onPress={() => set({ tz: z })} />)}
      </View>
      {showEndZone(buffer) && (
        <>
          <FormInput label={t('proplus.event.endTz.label')} accessibilityLabel={t('proplus.event.endTz.label')} value={buffer.endsTz} onChangeText={(v) => set({ endsTz: v })}
            autoCapitalize="none" placeholder={t('proplus.event.tz.placeholder')} {...input} />
          <View style={pp.chips}>
            <Chip label={t('proplus.event.endTz.same')} selected={buffer.endsTz === ''} onPress={() => set({ endsTz: '' })} />
            <Chip label={t('proplus.event.tz.device', { tz: deviceTz })} accessibilityLabel={joinSubParts([t('proplus.event.endTz.label'), t('proplus.event.tz.device', { tz: deviceTz })], t)} selected={buffer.endsTz === deviceTz} onPress={() => set({ endsTz: deviceTz })} />
            {zones.map((z) => <Chip key={z} label={t('proplus.event.tz.previous', { tz: z })} accessibilityLabel={joinSubParts([t('proplus.event.endTz.label'), t('proplus.event.tz.previous', { tz: z })], t)} selected={buffer.endsTz === z} onPress={() => set({ endsTz: z })} />)}
          </View>
        </>
      )}
      {length !== null && <ThemedText style={pp.muted}>{length}</ThemedText>}
      <FormInput label={t('proplus.place.memo.label')} accessibilityLabel={t('proplus.place.memo.label')} value={buffer.memo} onChangeText={(v) => set({ memo: v })} multiline {...input} />
      <ThemedText style={[pp.h2, { color: featureColor.schedule.onSoft }]} accessibilityRole="header">{t('proplus.event.place.heading')}</ThemedText>
      <View style={pp.chips}>
        <Chip label={t('proplus.event.place.none')} selected={buffer.place.mode === 'none'} onPress={() => choose({ mode: 'none' })} />
        <Chip label={t('proplus.itinerary.place.new')} selected={buffer.place.mode === 'new'} onPress={() => choose({ mode: 'new' })} />
        {options.existing.map((p) => (
          <Chip key={p.id} label={p.name} selected={buffer.place.mode === 'existing' && buffer.place.placeId === p.id} onPress={() => choose({ mode: 'existing', placeId: p.id })} />
        ))}
      </View>
      {buffer.place.mode === 'new' && (
        <FormInput label={t('proplus.place.name.label')} accessibilityLabel={t('proplus.place.name.label')} value={buffer.place.name}
          onChangeText={(v) => change((s) => updateItineraryEdit(s, (b) => (b.place.mode === 'new' ? { ...b, place: { ...b.place, name: v } } : b)))}
          maxLength={60} placeholder={t('proplus.place.name.placeholder')} {...input} />
      )}
      {options.links.length > 0 && (
        <>
          <ThemedText style={pp.muted}>{t('proplus.itinerary.place.addLink')}</ThemedText>
          <View style={pp.chips}>
            {options.links.map((l) => (
              <Chip key={l.url} label={joinSubParts([String(l.number), t(l.app === 'google' ? 'proplus.mapLink.found.google' : 'proplus.mapLink.found.apple')], t)}
                selected={options.selectedLink === l.url} onPress={() => change((s) => updateItineraryEdit(s, (b) => chooseItineraryLink(b, l.url)))} />
            ))}
          </View>
        </>
      )}
      {options.otherLink && <ThemedText style={pp.warn}>{t('proplus.itinerary.place.otherLink')}</ThemedText>}
      <PrimaryButton title={t('proplus.itinerary.edit.apply')} onPress={() => onToggle(row.key)} disabled={!editable} />
      <SecondaryButton title={t('common.cancel')} onPress={() => change((s) => ({ ...s, editing: null }))} />
    </View>
  );
}

/** 注意の 1 行：左に注意のアイコン（読み上げない。意味は文が持つ） */
function warnLine(key: string, text: string) {
  return (
    <View key={key} style={styles.warnLine}>
      <LineIcon name={{ ios: 'exclamationmark.triangle', android: 'warning', web: 'warning' }} color={color.candidateText} size={14} style={styles.warnIcon} />
      <ThemedText style={[pp.warn, styles.warnText]}>{text}</ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { borderBottomWidth: 1, borderBottomColor: color.line3, paddingVertical: spacing.sm },
  rowOn: { backgroundColor: color.primarySoft2 },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  check: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  warnLine: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.xs },
  warnText: { flexShrink: 1 },
  // 文の行の高さ 24（ThemedText の既定）の中央に 14 のアイコンを置く
  warnIcon: { marginTop: 5 },
  body: { flex: 1, gap: spacing.xs, minHeight: 44 },
  pressed: { opacity: 0.6 },
  title: { fontSize: 15, fontWeight: '600', color: color.text },
  source: { fontSize: 12, color: color.body },
  editor: { gap: spacing.md, paddingTop: spacing.md },
  center: { alignItems: 'center' },
  grow: { flex: 1 },
});
