/**
 * PP-09-A：確認の画面（設計書 pp09 §5-5）。描くだけ。何を出すか・押せるかは `lib/proplus/itinerary-screen-core.ts`。
 * 保存の部品を持たない：「追加」は `onAdd` を呼ぶだけで、保存は画面が行う（§5-1）。
 */
import { useCallback, useState } from 'react';
import { View } from 'react-native';

import { ItineraryReadPanel } from '@/components/proplus/itinerary-read-panel';
import { ItineraryRowView } from '@/components/proplus/itinerary-row';
import { joinSubParts, Notice, pp, ProPlusError, ProPlusResultAnnounce } from '@/components/proplus/proplus-ui';
import { ThemedText } from '@/components/themed-text';
import { FormInput } from '@/components/ui/FormInput';
import { GhostButton } from '@/components/ui/GhostButton';
import { PrimaryButton } from '@/components/ui/PrimaryButton';
import { SecondaryButton } from '@/components/ui/SecondaryButton';
import { Announce } from '@/hooks/use-announce';
import type { ItineraryImport } from '@/hooks/use-itinerary-import';
import { useT, type TypedTranslator } from '@/i18n';
import { WEEKDAY_SHORT_KEYS } from '@/i18n/weekday-keys';
import {
  applyItineraryZone, itineraryAddEnabled, itineraryCanLoadContinuation, itineraryZonePending, loadItineraryContinuation, openItineraryZone, pressItinerarySelect, pressItineraryZoneOk, restartItinerary, toggleItineraryRow,
  typeItineraryZone, type ItineraryLine, type ItineraryReviewView,
} from '@/lib/proplus/itinerary-screen-core';
import type { Place } from '@/lib/proplus/places-core';
import { featureColor } from '@/theme/tokens';

function dayLabel(date: string, t: TypedTranslator): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) return t('proplus.itinerary.noDate');
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return t('date.yearMonthDayWeekday', { year, month, day, weekday: t(WEEKDAY_SHORT_KEYS[weekday]) });
}

type Props = {
  itinerary: ItineraryImport;
  view: ItineraryReviewView;
  places: readonly Place[];
  tripId: number;
  deviceTz: string;
  /** 「前の予定」の時刻帯の候補（開始と到着地） */
  previousZones: readonly string[];
  /** 書ける状態（Pro+ が失効・読み込みの停止などでは偽。下書きは残して、理由は画面が出す） */
  editable: boolean;
  busy: boolean;
  keyboardBarId: string;
  onAdd: () => void;
};

export function ItineraryReview({ itinerary, view, places, tripId, deviceTz, previousZones, editable, busy, keyboardBarId, onAdd }: Props) {
  const t = useT();
  const { screen, change, reading } = itinerary;
  const [showSource, setShowSource] = useState(false);
  const rowsEditable = editable && !busy;
  const onToggle = useCallback((key: string) => change((s, c) => toggleItineraryRow(s, key, c)), [change]);
  const onSelect = useCallback((key: string) => change((s, c) => pressItinerarySelect(s, key, c)), [change]);
  const { review, add } = view;
  const zoneSource = review.zoneSource === 'device' ? 'proplus.itinerary.tz.fromDevice' : review.zoneSource === 'previous' ? 'proplus.itinerary.tz.fromPrevious' : 'proplus.itinerary.tz.fromUser';

  const lines = (heading: string, list: readonly ItineraryLine[]) => list.length > 0 && (
    <>
      <ThemedText style={[pp.h2, { color: featureColor.schedule.onSoft }]} accessibilityRole="header">{heading}</ThemedText>
      {list.map((l) => <ThemedText key={`${l.rootTextId}:${l.line}`} style={pp.muted}>{`${l.line}  ${l.text}`}</ThemedText>)}
    </>
  );

  // 足せなかった行の知らせ（下の枠に出す文と同じ順）
  const held = screen.hold === null ? '' : [
    ...(screen.hold.applied ? [t('proplus.itinerary.held.applied')] : []),
    ...view.groups.flatMap((g) => g.rows).filter((r) => screen.hold?.keys.includes(r.key)).flatMap((r) => [
      ...(r.selected ? [] : [t('proplus.itinerary.held.unselected', { title: r.title })]),
      ...[...(r.marks.includes('duplicate') ? [t('proplus.itinerary.flag.duplicate')] : []), ...r.errors, ...r.warnings].map((w) => joinSubParts([r.title, w], t)),
    ]),
    ...(screen.hold.left ? [t('proplus.itinerary.held.left')] : []),
  ].join('\n');

  const rejected = view.count === 0 && screen.continuation.kind !== 'continue';
  // 追加を止める理由（下の枠に出す順）。読むのは、理由の種類が増えた時だけ
  const blockers = add.blocks.flatMap<{ kind: string; order: number; text: string }>((kind) => {
    if (kind === 'rowErrors') return [{ kind, order: 0, text: t('proplus.itinerary.block.rowErrors', { titles: view.errorTitles.reduce((a, b) => (a === '' ? b : joinSubParts([a, b], t)), '') }) }];
    if (kind === 'linkConflict') return [{ kind, order: 1, text: t('proplus.itinerary.linkConflict') }];
    if (kind === 'timeZoneUnconfirmed') return [{ kind, order: 2, text: t('proplus.itinerary.tz.check') }];
    return [];
  }).sort((a, b) => a.order - b.order);

  return (
    <>
      <ThemedText style={[pp.h2, { color: featureColor.schedule.onSoft }]} accessibilityRole="header" accessibilityLiveRegion="polite">{t('proplus.itinerary.result', { count: view.count })}</ThemedText>
      {rejected && (
        <>
          <Notice tone="danger">{t('proplus.itinerary.error.rejected')}</Notice>
          <SecondaryButton title={t('proplus.itinerary.restart')} disabled={!rowsEditable} onPress={() => change(restartItinerary)} />
        </>
      )}
      <GhostButton title={t(showSource ? 'proplus.itinerary.source.hide' : 'proplus.itinerary.source.show')} tone="primary" onPress={() => setShowSource(!showSource)} />
      {showSource && Object.entries(screen.texts).map(([textId, text]) => (
        <ThemedText key={textId} style={pp.muted} selectable>{text.lines.map((l, i) => `${text.lineNumbers[i] ?? i + 1}  ${l}`).join('\n')}</ThemedText>
      ))}

      <ThemedText>{joinSubParts([t('proplus.itinerary.tz.label', { tz: review.zone }), t(zoneSource)], t)}</ThemedText>
      <GhostButton title={t('proplus.itinerary.tz.change')} tone="primary" disabled={!rowsEditable} onPress={() => change(openItineraryZone)} />
      {screen.zoneInput !== null && (
        <>
          <FormInput label={t('proplus.event.tz.label')} accessibilityLabel={t('proplus.event.tz.label')} value={screen.zoneInput} onChangeText={(v) => change((s) => typeItineraryZone(s, v))}
            editable={rowsEditable} autoCapitalize="none" autoCorrect={false} placeholder={t('proplus.event.tz.placeholder')} inputAccessoryViewID={keyboardBarId}
            error={screen.zoneInvalid ? t('proplus.event.error.tzInvalid') : undefined} />
          <SecondaryButton title={t('proplus.event.tz.device', { tz: deviceTz })} disabled={!rowsEditable} onPress={() => change((s, c) => applyItineraryZone(s, deviceTz, c))} />
          {previousZones.map((z) => <SecondaryButton key={z} title={t('proplus.event.tz.previous', { tz: z })} disabled={!rowsEditable} onPress={() => change((s, c) => applyItineraryZone(s, z, c))} />)}
          <SecondaryButton title={t('proplus.itinerary.tz.apply')} disabled={!rowsEditable} onPress={() => change((s, c) => applyItineraryZone(s, s.zoneInput ?? '', c))} />
        </>
      )}
      {add.needsZoneCheck && (
        <>
          <Notice>{t('proplus.itinerary.tz.check')}</Notice>
          <SecondaryButton title={t('proplus.itinerary.tz.confirm')} disabled={!rowsEditable} onPress={() => change(pressItineraryZoneOk)} />
        </>
      )}

      {view.groups.map((g) => (
        <View key={g.date}>
          <ThemedText style={[pp.h2, { color: featureColor.schedule.onSoft }]} accessibilityRole="header">{dayLabel(g.date, t)}</ThemedText>
          {g.rows.map((row) => {
            const open = screen.editing?.key === row.key;
            return (
              <ItineraryRowView key={row.key} row={row} buffer={open ? screen.editing : null} places={open ? places : null} tripId={tripId} deviceTz={deviceTz}
                previousZones={open ? previousZones : null} editable={rowsEditable} keyboardBarId={keyboardBarId} onToggle={onToggle} onSelect={onSelect} change={change} />
            );
          })}
        </View>
      ))}

      {review.dropped > 0 && <Notice>{t('proplus.itinerary.dropped', { count: review.dropped })}</Notice>}
      {lines(t('proplus.itinerary.skipped'), screen.skipped)}
      {lines(t('proplus.itinerary.unused'), view.unused)}
      {screen.continuation.kind === 'unavailable' && <Notice>{t('proplus.itinerary.incomplete')}</Notice>}
      {screen.continuation.kind === 'unavailable' && lines(t('proplus.itinerary.remainder'), screen.remainder)}
      {screen.continuation.kind === 'continue' && itineraryCanLoadContinuation(screen) && !reading && (
        <>
          <Notice>{t('proplus.itinerary.continueFrom', { line: screen.continuation.origin.lineNumbers[screen.continuation.addedLines.length] ?? screen.continuation.startLine })}</Notice>
          <SecondaryButton title={t('proplus.itinerary.continueLoad')} disabled={!rowsEditable} onPress={() => change(loadItineraryContinuation)} />
        </>
      )}
      {screen.held !== null && (
        <FormInput label={t('proplus.itinerary.continueText')} accessibilityLabel={t('proplus.itinerary.continueText')} value={screen.held}
          onChangeText={(v) => itinerary.input({ kind: 'type', text: v })} editable={rowsEditable && !reading} multiline autoCapitalize="none" autoCorrect={false}
          inputAccessoryViewID={keyboardBarId} />
      )}
      <ItineraryReadPanel itinerary={itinerary} tripId={tripId} />

      <ThemedText style={pp.muted}>{t('proplus.itinerary.aiNote')}</ThemedText>
      {add.blocks.includes('nothingSelected') && <ThemedText style={pp.muted}>{t('proplus.itinerary.block.nothingSelected')}</ThemedText>}
      <ProPlusError quiet>{blockers.map((b) => b.text)}</ProPlusError>
      {/* 件数と止める理由は 1 つの知らせで読む。1 件も無くて断る時は、上の断りの文だけを読む */}
      <ProPlusResultAnnounce result={rejected ? '' : t('proplus.itinerary.result', { count: view.count })} lines={rejected ? [] : blockers.map((b) => b.text)} kinds={blockers.map((b) => b.kind)} />
      {screen.hold !== null && (
        <View accessibilityLiveRegion="polite">
          {screen.hold.applied && <Notice>{t('proplus.itinerary.held.applied')}</Notice>}
          {view.groups.flatMap((g) => g.rows).filter((r) => screen.hold?.keys.includes(r.key)).map((r) => (
            <View key={r.key}>
              {!r.selected && <ThemedText style={pp.warn}>{t('proplus.itinerary.held.unselected', { title: r.title })}</ThemedText>}
              {[...(r.marks.includes('duplicate') ? [t('proplus.itinerary.flag.duplicate')] : []), ...r.errors, ...r.warnings].map((w) => (
                <ThemedText key={w} style={pp.warn}>{joinSubParts([r.title, w], t)}</ThemedText>
              ))}
            </View>
          ))}
          {screen.hold.left && <Notice>{t('proplus.itinerary.held.left')}</Notice>}
          <Announce message={held} />
        </View>
      )}
      <PrimaryButton title={t('proplus.import.save', { count: add.selectedCount })} onPress={onAdd} loading={busy}
        disabled={!itineraryAddEnabled({ writable: editable, busy, reading, canAdd: add.canAdd, pending: screen.editing !== null || itineraryZonePending(screen) })} />
    </>
  );
}
