/** 「表紙」の欄（旅行を作る・編集）。下書きと保存は `hooks/use-trip-cover-draft.ts` */
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';

import { CoverPhoto, CoverShade } from '@/components/domain/TripCover';
import { ThemedText } from '@/components/themed-text';
import type { TripColorId } from '@/config/trip-colors';
import { useAnnounce } from '@/hooks/use-announce';
import { useStackWhenWrapped } from '@/hooks/use-stack-when-wrapped';
import type { TripCoverDraftState } from '@/hooks/use-trip-cover-draft';
import { useT } from '@/i18n';
import { coverPhotoUri } from '@/lib/trip-cover-files';
import { color, coverColor, onTripBase, radius, tripPalette } from '@/theme/tokens';
import { formatTripPeriod } from '@/utils/trip-period-core';

export interface TripCoverFieldProps {
  cover: TripCoverDraftState;
  name: string;
  /** 旅行の色（写真が無い時の見本の地） */
  color: TripColorId;
  currency: string;
  /** 基準通貨（新しい利用者がまだ選んでいない時は null） */
  home: string | null;
  /** 期間の欄の文字。日付として読めない間は `saved` を出す */
  startDate: string;
  endDate: string;
  saved?: { start: string | null; end: string | null };
  disabled?: boolean;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function TripCoverField({ cover, name, color: colorId, currency, home, startDate, endDate, saved, disabled = false }: TripCoverFieldProps) {
  const t = useT();
  const large = useWindowDimensions().fontScale >= 1.35;
  const [failed, setFailed] = useState<string | null>(null);
  // 文字が小さくても、長い言語の題は 3 つ並ぶ幅に入らない事がある
  const stack = useStackWhenWrapped([t('trip.cover.replace'), t('trip.cover.adjust'), t('trip.cover.remove')]);
  useAnnounce(cover.removed ? `${t('trip.cover.removed')} ${t('trip.cover.removedBody')}` : null);
  if (!cover.supported) return null;

  const s = startDate.trim();
  const e = endDate.trim();
  const typed = (s === '' || DATE_RE.test(s)) && (e === '' || (DATE_RE.test(e) && s !== '' && e >= s));
  const period = typed ? formatTripPeriod(s, e, t) : formatTripPeriod(saved?.start, saved?.end, t);
  const money = home === null ? currency : currency === home ? t('rateSetup.hero.domestic') : `${currency} → ${home}`;
  // 旅行ホームの帯と同じつなぎ方
  const meta = period === null ? money : t('proplus.ui.listJoin', { a: period, b: money });
  const preview = { name: name.trim(), meta };

  const { draft } = cover;
  const uri = draft === null ? null : draft.source.kind === 'picked' ? draft.source.uri : coverPhotoUri(draft.source.photo);
  const locked = disabled || cover.saving;

  const button = (label: string, a11y: string, onPress: () => void, tone: 'soft' | 'plain' | 'remove') => (
    <Pressable
      onPress={onPress}
      disabled={locked}
      accessibilityRole="button"
      accessibilityLabel={a11y}
      accessibilityState={{ disabled: locked }}
      style={({ pressed }) => [styles.btn, !large && stack.buttonStyle(styles.btnShare), tone === 'soft' ? styles.btnSoft : styles.btnPlain, pressed && styles.pressed, locked && styles.disabled]}>
      <ThemedText onLayout={stack.onTitleLayout} style={[styles.btnText, tone === 'soft' && styles.btnTextSoft, tone === 'remove' && styles.btnTextRemove]}>{label}</ThemedText>
    </Pressable>
  );

  return (
    <View style={styles.field}>
      <ThemedText style={styles.label}>{t('trip.cover.label')}</ThemedText>
      {/* 見本は下の欄の値の写しなので読み上げない */}
      <View style={[styles.preview, { backgroundColor: tripPalette[colorId].base }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {draft !== null && uri !== null && failed !== uri && (
          <CoverPhoto uri={uri} x={draft.x} y={draft.y} scale={draft.scale} onError={() => setFailed(uri)} />
        )}
        <CoverShade fade={46} style={styles.shade}>
          {preview.name !== '' && <ThemedText style={styles.name} numberOfLines={2}>{preview.name}</ThemedText>}
          <ThemedText style={styles.meta}>{meta}</ThemedText>
        </CoverShade>
      </View>

      {cover.removed && (
        <View style={styles.removed}>
          <View style={styles.removedText}>
            <ThemedText style={styles.removedTitle}>{t('trip.cover.removed')}</ThemedText>
            <ThemedText style={styles.removedBody}>{t('trip.cover.removedBody')}</ThemedText>
          </View>
          <Pressable
            onPress={cover.undo}
            disabled={locked}
            accessibilityRole="button"
            style={({ pressed }) => [styles.undo, pressed && styles.pressed, locked && styles.disabled]}>
            <ThemedText style={styles.btnTextSoft}>{t('trip.cover.undo')}</ThemedText>
          </Pressable>
        </View>
      )}

      {draft === null ? (
        <View style={large ? styles.column : [styles.row, stack.rowStyle]}>
          {button(t('trip.cover.pick'), t('trip.cover.pick'), () => { void cover.pick(preview); }, 'soft')}
        </View>
      ) : (
        <View style={large ? styles.column : [styles.row, stack.rowStyle]}>
          {button(t('trip.cover.replace'), t('trip.cover.replaceA11y'), () => { void cover.pick(preview); }, 'soft')}
          {button(t('trip.cover.adjust'), t('trip.cover.adjustA11y'), () => cover.adjust(preview), 'plain')}
          {button(t('trip.cover.remove'), t('trip.cover.removeA11y'), cover.remove, 'remove')}
        </View>
      )}
    </View>
  );
}

/** 写真を読み込んでいる間、作る・編集の画面の中身を覆う（保存などを押して、写真が失われないように） */
export function TripCoverBusy({ cover }: { cover: TripCoverDraftState }) {
  const t = useT();
  if (!cover.picking) return null;
  return (
    <View style={styles.busy} accessibilityViewIsModal>
      <View style={styles.busyBack} />
      <View style={styles.busyBox} accessible accessibilityLabel={t('proplus.ui.loading')}>
        <ActivityIndicator size="large" color={color.primary} />
        <ThemedText style={styles.busyText}>{t('proplus.ui.loading')}</ThemedText>
      </View>
    </View>
  );
}

/** 旅行の色の欄の下に置く説明 */
export function TripCoverHint({ cover }: { cover: TripCoverDraftState }) {
  const t = useT();
  if (!cover.supported) return null;
  return <ThemedText style={styles.hint}>{t(cover.draft === null ? 'trip.cover.hintNone' : 'trip.cover.hintPhoto')}</ThemedText>;
}

const styles = StyleSheet.create({
  field: { gap: 8 },
  label: { fontSize: 13, fontWeight: '700', color: color.body },
  preview: { minHeight: 172, borderRadius: 16, overflow: 'hidden', justifyContent: 'flex-end' },
  // 上の薄くなる帯が見本の上に出る分を空けておく
  shade: { marginTop: 46, paddingHorizontal: 14, paddingBottom: 12, paddingTop: 2, gap: 2 },
  name: { fontSize: 20, lineHeight: 26, fontWeight: '700', color: onTripBase.text },
  meta: { fontSize: 12, lineHeight: 17, fontWeight: '500', color: onTripBase.text },
  row: { flexDirection: 'row', gap: 8 },
  column: { gap: 8 },
  btn: { minHeight: 46, borderRadius: radius.chip, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8, paddingVertical: 10 },
  btnShare: { flex: 1, minWidth: 0 },
  btnSoft: { backgroundColor: color.primarySoft },
  btnPlain: { backgroundColor: color.card, borderWidth: 1.5, borderColor: color.inputBorder },
  btnText: { fontSize: 14, lineHeight: 20, fontWeight: '700', color: color.body, textAlign: 'center' },
  btnTextSoft: { fontSize: 14, lineHeight: 20, fontWeight: '700', color: color.primaryDark, textAlign: 'center' },
  btnTextRemove: { color: coverColor.remove },
  removed: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8, backgroundColor: color.card, borderRadius: radius.chip, borderWidth: 1, borderColor: color.inputBorder, padding: 12 },
  removedText: { flexShrink: 1, gap: 2 },
  removedTitle: { fontSize: 13, fontWeight: '700', color: color.text },
  removedBody: { fontSize: 12, fontWeight: '500', color: color.muted },
  undo: { minHeight: 44, minWidth: 44, justifyContent: 'center', paddingHorizontal: 12, borderRadius: radius.chip, backgroundColor: color.primarySoft },
  // 色の欄との間を詰める（画面の欄どうしの間は 18）
  hint: { marginTop: -10, fontSize: 12, fontWeight: '500', color: color.muted },
  busy: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  busyBack: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, backgroundColor: color.bgScreen, opacity: 0.85 },
  busyBox: { alignItems: 'center', gap: 12, padding: 24 },
  busyText: { fontSize: 14, fontWeight: '700', color: color.text, textAlign: 'center' },
  pressed: { opacity: 0.85 },
  disabled: { opacity: 0.5 },
});
