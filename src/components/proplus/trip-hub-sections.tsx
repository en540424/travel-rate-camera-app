/**
 * 旅のしおりの、節ごとの描画（しおりの画面 `app/proplus/trip-hub.tsx` から移した物）。出す物は `lib/proplus/trip-hub-screen-core.ts` が決め、ここは描くだけ。
 * hook を持たない（画面の描画の中で呼ぶ）。
 */
import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { ColorIcon } from '@/components/domain/ColorIcon';
import { FEATURE_ICONS, RECORDS_ICON, type FeatureId } from '@/components/domain/feature-icons';
import { AccessNotice, LinkRow, Notice, pp } from '@/components/proplus/proplus-ui';
import { ThemedText } from '@/components/themed-text';
import { LineIcon } from '@/components/ui/LineIcon';
import { SecondaryButton } from '@/components/ui/SecondaryButton';
import { SectionCard } from '@/components/ui/SectionCard';
import { SettingRow } from '@/components/ui/SettingRow';
import { tripColorOf } from '@/config/trip-colors';
import type { TypedTranslator } from '@/i18n';
import type { ProPlusAccess } from '@/lib/proplus/proplus-access-core';
import { internalHref } from '@/lib/proplus/screen-flow-core';
import type { HubHero, HubHref, HubNavRow, HubSection } from '@/lib/proplus/trip-hub-screen-core';
import { color, featureColor, onTripBase, radius, spacing, tripPalette } from '@/theme/tokens';

const open = (href: HubHref) => router.push(internalHref(href));

/** 行の鍵 → 機能。AI に相談は決めた色が無いので、四角を付けない */
const ROW_FEATURES: Partial<Record<string, FeatureId>> = {
  schedule: 'schedule', reminders: 'reminder', lists: 'packing', shopping: 'shopping', daily: 'shopping', notes: 'note', attachments: 'attachment', map: 'map',
};

function rowIcon(key: string) {
  // 記録は旅行ホームの行と同じアイコンと色
  if (key === 'records') return { name: RECORDS_ICON, background: featureColor.shopping.strong };
  const feature = ROW_FEATURES[key];
  return feature && { name: FEATURE_ICONS[feature], background: featureColor[feature].strong };
}

export function tripHubRenderers({ t, hub, settled, onHideIntro, onSwitch, tint }: {
  t: TypedTranslator;
  hub: { access: ProPlusAccess };
  /** 権利の確認が済んだか（`useRightsSettled()`） */
  settled: boolean;
  onHideIntro: () => void;
  onSwitch: () => void;
  /** 渡すと配色を付ける（しおりの画面）。`trip`＝表示中の旅行（頭の色。まだ無ければ null）。旅行タブは渡さない */
  tint?: { trip: { id: number; color?: string | null } | null };
}) {
  // 淡い地の上では `pp.muted` の色が薄い
  const boxLabel = tint ? [pp.muted, { color: color.body }] : pp.muted;

  const navRow = (row: HubNavRow) => {
    const icon = tint && rowIcon(row.key);
    return (
      <View key={row.key}>
        <SettingRow label={row.label} value={row.value ?? undefined} shrinkValue onPress={() => open(row.href)} {...(icon && { icon })} />
        {row.sub !== null && <ThemedText style={icon ? [pp.muted, styles.rowSub, styles.rowSubIcon] : [pp.muted, styles.rowSub]}>{row.sub}</ThemedText>}
      </View>
    );
  };

  const hero = (h: HubHero) => {
    if (h.kind === 'loading' || h.kind === 'failed') return <ThemedText style={pp.muted}>{h.text}</ThemedText>;
    if (h.kind === 'money') {
      const body = (
        <>
          <ThemedText style={pp.muted}>{h.label}</ThemedText>
          <ThemedText style={h.big ? styles.star : pp.muted}>{h.value}</ThemedText>
          {h.sub !== null && <ThemedText style={pp.muted}>{h.sub}</ThemedText>}
        </>
      );
      const href = h.href;
      return href === null ? <View>{body}</View> : <Pressable accessibilityRole="button" onPress={() => open(href)}>{body}</Pressable>;
    }
    const reminder = h.reminder;
    const href = reminder?.href ?? null;
    const reminderLine = reminder === null ? null : (
      <Pressable accessibilityRole={href === null ? undefined : 'button'} disabled={href === null} onPress={() => { if (href !== null) open(href); }}>
        {/* 押せない時は「読み込み中」か失敗の文なので、機能の色にしない */}
        <ThemedText style={tint && href !== null ? [pp.muted, styles.reminder, { color: featureColor.reminder.onSoft }] : [pp.muted, styles.reminder]}>{reminder.text}</ThemedText>
      </Pressable>
    );
    if (h.kind === 'next') {
      return (
        <>
          <Pressable accessibilityRole="button" onPress={() => open(h.href)}>
            <ThemedText style={pp.muted}>{h.label}</ThemedText>
            <ThemedText style={styles.star}>{h.time}</ThemedText>
            <ThemedText style={styles.heroTitle}>{h.title}</ThemedText>
            {h.sub !== '' && <ThemedText style={pp.muted}>{h.sub}</ThemedText>}
          </Pressable>
          {reminderLine}
        </>
      );
    }
    return (
      <>
        <ThemedText style={styles.heroTitle}>{h.title}</ThemedText>
        {h.body !== null && <ThemedText style={pp.muted}>{h.body}</ThemedText>}
        <SecondaryButton title={h.button.label} onPress={() => open(h.button.href)} style={styles.heroButton} />
        {reminderLine}
      </>
    );
  };

  const section = (s: HubSection) => {
    switch (s.kind) {
      case 'head': {
        const edit = s.edit;
        const trip = tint?.trip ?? null;
        const tripColor = trip === null ? null : tripPalette[tripColorOf(trip)].base;
        const onTrip = tripColor === null ? null : { color: onTripBase.text };
        const title = (
          <>
            <View style={styles.nameRow}>
              <ThemedText style={onTrip ? [styles.name, onTrip] : styles.name}>{s.name}</ThemedText>
              {s.badge !== null && (
                <View style={tripColor === null ? [styles.badge, s.badge.live && styles.badgeLive] : [styles.badge, styles.badgeOnTrip]}>
                  <ThemedText style={tripColor === null ? [styles.badgeText, s.badge.live && styles.badgeTextLive] : [styles.badgeText, { color: tripColor }]}>{s.badge.text}</ThemedText>
                </View>
              )}
            </View>
            {s.meta !== '' && <ThemedText style={onTrip ? [pp.muted, onTrip] : pp.muted}>{s.meta}</ThemedText>}
          </>
        );
        const body = (
          <>
            <View style={styles.hero}>{hero(s.hero)}</View>
            {edit !== null && <SecondaryButton title={edit.label} onPress={() => open(edit.href)} />}
            {s.canSwitch && <SecondaryButton title={t('settings.hero.switch')} onPress={onSwitch} />}
          </>
        );
        if (tripColor === null) {
          return (
            <SectionCard key={s.kind} style={styles.card}>
              {title}
              {body}
            </SectionCard>
          );
        }
        return (
          <SectionCard key={s.kind} padding={0}>
            <View style={[styles.headTrip, { backgroundColor: tripColor }]}>{title}</View>
            <View style={styles.headBody}>{body}</View>
          </SectionCard>
        );
      }
      case 'readOnly':
        return <Notice key={s.kind}>{s.text}</Notice>;
      case 'today':
        return (
          <View key={s.kind}>
            <ThemedText style={tint ? [pp.h2, { color: featureColor.schedule.onSoft }] : pp.h2} accessibilityRole="header">{s.heading}</ThemedText>
            <SectionCard>
              {s.rows.map((row) => <LinkRow key={row.id} title={row.title} sub={row.sub} onPress={() => open(row.href)} />)}
              <LinkRow title={s.count.label} onPress={() => open(s.count.href)} />
            </SectionCard>
          </View>
        );
      case 'packing':
        return (
          <Pressable key={s.kind} accessibilityRole="button" onPress={() => open(s.href)}>
            <SectionCard style={styles.card}>
              {tint ? (
                <View style={styles.packingHead}>
                  <ColorIcon name={FEATURE_ICONS.packing} background={featureColor.packing.strong} size={28} />
                  <ThemedText style={[styles.heroTitle, styles.packingText]}>{s.text}</ThemedText>
                </View>
              ) : <ThemedText style={styles.heroTitle}>{s.text}</ThemedText>}
              <View style={styles.track}>
                <View style={tint ? [styles.fill, { width: `${Math.round(s.ratio * 100)}%`, backgroundColor: featureColor.packing.strong }] : [styles.fill, { width: `${Math.round(s.ratio * 100)}%` }]} />
              </View>
            </SectionCard>
          </Pressable>
        );
      case 'money':
        return (
          <View key={s.kind}>
            <ThemedText style={tint ? [pp.h2, { color: featureColor.schedule.onSoft }] : pp.h2} accessibilityRole="header">{s.heading}</ThemedText>
            <SectionCard style={styles.card}>
              {s.budget !== null && (
                <View style={styles.line}>
                  <ThemedText style={pp.muted}>{s.budget.label}</ThemedText>
                  <ThemedText style={styles.heroTitle}>{s.budget.value}</ThemedText>
                </View>
              )}
              {s.records.kind === 'note' ? <ThemedText style={pp.muted}>{s.records.text}</ThemedText> : (
                <View style={styles.boxes}>
                  <View style={[styles.box, { backgroundColor: color.candidateSoft }]}>
                    <ThemedText style={boxLabel}>{s.records.candidate.label}</ThemedText>
                    <ThemedText style={[styles.boxValue, { color: tint ? color.candidateTextOnSoft : color.candidateText }]}>{s.records.candidate.value}</ThemedText>
                  </View>
                  <View style={[styles.box, { backgroundColor: color.primarySoft }]}>
                    <ThemedText style={boxLabel}>{s.records.purchased.label}</ThemedText>
                    <ThemedText style={[styles.boxValue, { color: color.purchasedText }]}>{s.records.purchased.value}</ThemedText>
                  </View>
                </View>
              )}
              {s.rate.map((text) => <ThemedText key={text} style={pp.muted}>{text}</ThemedText>)}
            </SectionCard>
          </View>
        );
      case 'intro':
        // 確認中・失敗の帯（再試行）は `AccessNotice` が描く
        if (!settled) return <AccessNotice key={s.kind} access={hub.access} />;
        return (
          <SectionCard key={s.kind}>
            <View style={styles.intro}>
              <Pressable accessibilityRole="button" style={styles.introText} onPress={() => open(s.href)}>
                <ThemedText style={styles.introLabel}>{s.text} ›</ThemedText>
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel={t('common.close')} hitSlop={12} style={styles.close} onPress={onHideIntro}>
                <LineIcon name={{ ios: 'xmark', android: 'close', web: 'close' }} color={color.muted} size={16} />
              </Pressable>
            </View>
          </SectionCard>
        );
      case 'rows':
        return (
          <View key={s.kind}>
            <ThemedText style={tint ? [pp.h2, { color: featureColor.schedule.onSoft }] : pp.h2} accessibilityRole="header">{s.heading}</ThemedText>
            {s.loading !== null && <ThemedText style={pp.muted}>{s.loading}</ThemedText>}
            <SectionCard padding={0}>{s.rows.map(navRow)}</SectionCard>
          </View>
        );
    }
  };

  return { navRow, hero, section };
}

const styles = StyleSheet.create({
  card: { gap: spacing.sm },
  nameRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.sm },
  name: { fontSize: 17, fontWeight: '700', color: color.text, flexShrink: 1 },
  badge: { backgroundColor: color.line2, borderRadius: radius.pill, paddingHorizontal: 8, paddingVertical: 2 },
  badgeLive: { backgroundColor: color.primarySoft },
  badgeText: { fontSize: 11, fontWeight: '700', color: color.muted },
  badgeTextLive: { color: color.primaryDark },
  // 角はカードの内側の丸みに合わせる（影が消えるので、カードは overflow で切らない）
  headTrip: { padding: spacing.lg, gap: spacing.sm, borderTopLeftRadius: radius.card - 1, borderTopRightRadius: radius.card - 1 },
  headBody: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm, paddingBottom: spacing.lg, gap: spacing.sm },
  badgeOnTrip: { backgroundColor: color.card },
  packingHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  packingText: { flex: 1 },
  hero: { paddingVertical: spacing.sm, gap: spacing.sm },
  star: { fontSize: 30, lineHeight: 38, fontWeight: '700', color: color.text, fontVariant: ['tabular-nums'] },
  heroTitle: { fontSize: 15, fontWeight: '700', color: color.text },
  heroButton: { marginTop: spacing.sm },
  reminder: { paddingVertical: spacing.sm },
  track: { height: 6, borderRadius: radius.pill, backgroundColor: color.line2, overflow: 'hidden' },
  fill: { height: '100%', backgroundColor: color.primary },
  line: { gap: 2 },
  boxes: { flexDirection: 'row', gap: spacing.sm },
  box: { flex: 1, borderRadius: radius.chip, padding: spacing.md, gap: 2 },
  boxValue: { fontSize: 15, fontWeight: '700', fontVariant: ['tabular-nums'] },
  rowSub: { paddingHorizontal: 16, paddingBottom: spacing.sm },
  // 行の四角（30）と間（12）の分、題の左端にそろえる
  rowSubIcon: { paddingLeft: 58 },
  intro: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  introText: { flex: 1 },
  introLabel: { fontSize: 13, color: color.primaryDark, lineHeight: 19 },
  close: { minWidth: 24, minHeight: 24, alignItems: 'center', justifyContent: 'center' },
});
