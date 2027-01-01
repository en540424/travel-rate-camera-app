/**
 * 旅のしおりの「今日の流れ」の描画。出す物・順・文は `lib/proplus/today-flow-core.ts` が決め、ここは描くだけ。
 * 時刻の列は固定の幅にしない（12 時間の書式・長い言語で切れないように折り返す）。下の 2 つのボタンは縦に積む（幅 320 で文が切れないように）。
 */
import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { ColorIcon } from '@/components/domain/ColorIcon';
import { FEATURE_ICONS } from '@/components/domain/feature-icons';
import { ThemedText } from '@/components/themed-text';
import { PrimaryButton } from '@/components/ui/PrimaryButton';
import { SecondaryButton } from '@/components/ui/SecondaryButton';
import { internalHref } from '@/lib/proplus/screen-flow-core';
import type { TodayFlow, TodayFlowHref, TodayFlowRow } from '@/lib/proplus/today-flow-core';
import { color, featureColor, radius, spacing } from '@/theme/tokens';

const open = (href: TodayFlowHref) => router.push(internalHref(href));

export function TodayFlowSection({ flow }: { flow: TodayFlow }) {
  const row = (r: TodayFlowRow) => {
    if (r.kind === 'nowLine') {
      return (
        <View key="now" accessible accessibilityLabel={r.text} style={styles.now}>
          <View style={styles.nowDot} />
          <ThemedText style={styles.nowText}>{r.text}</ThemedText>
          <View style={styles.nowRule} />
        </View>
      );
    }
    if (r.kind === 'gap') {
      return (
        <View key={`gap-${r.key}`} accessible style={styles.gap}>
          <ThemedText style={styles.sub}>{r.text}</ThemedText>
        </View>
      );
    }
    const state = r.kind === 'event' ? r.state : r.kind === 'reminder' && r.done ? 'done' : null;
    const done = state === 'done';
    const upcoming = state === 'next' || state === 'later';
    return (
      <Pressable
        key={`${r.kind}-${r.id}`}
        accessibilityRole="button"
        accessibilityLabel={r.a11y}
        onPress={() => open(r.href)}
        style={({ pressed }) => [styles.row, state === 'next' && styles.rowNext, pressed && styles.pressed]}>
        <ThemedText style={[styles.time, upcoming && styles.timeUpcoming, done && styles.done]}>{r.time}</ThemedText>
        <View style={styles.body}>
          <ThemedText style={[styles.title, upcoming && styles.titleUpcoming, state === 'now' && styles.titleNow, done && styles.done]}>{r.title}</ThemedText>
          {r.sub !== '' && <ThemedText style={styles.sub}>{r.sub}</ThemedText>}
        </View>
      </Pressable>
    );
  };

  return (
    <View style={styles.section}>
      <View style={styles.head}>
        <View style={styles.headTitle}>
          <ColorIcon name={FEATURE_ICONS.schedule} background={featureColor.schedule.strong} size={28} />
          <ThemedText style={styles.heading} accessibilityRole="header">{flow.heading}</ThemedText>
        </View>
        <Pressable accessibilityRole="button" style={styles.byDay} onPress={() => open(flow.byDay.href)}>
          <ThemedText style={styles.byDayText}>{flow.byDay.label} ›</ThemedText>
        </Pressable>
      </View>
      {(flow.rows.length > 0 || flow.empty !== null) && (
        <View style={styles.card}>
          {flow.empty !== null && <ThemedText style={styles.note}>{flow.empty}</ThemedText>}
          {flow.rows.map(row)}
        </View>
      )}
      {flow.remindersFailed !== null && <ThemedText style={styles.sub}>{flow.remindersFailed}</ThemedText>}
      <PrimaryButton title={flow.add.label} onPress={() => open(flow.add.href)} />
      <SecondaryButton title={flow.paste.label} onPress={() => open(flow.paste.href)} />
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: spacing.sm },
  head: {
    flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: spacing.sm,
    backgroundColor: featureColor.schedule.soft, borderRadius: radius.card, paddingHorizontal: spacing.md,
  },
  headTitle: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexShrink: 1, paddingVertical: spacing.sm },
  heading: { fontSize: 16, fontWeight: '700', color: featureColor.schedule.onSoft, flexShrink: 1 },
  byDay: { minHeight: 44, minWidth: 44, justifyContent: 'center' },
  byDayText: { fontSize: 13, fontWeight: '700', color: color.primaryDark },
  card: { backgroundColor: color.card, borderWidth: 1, borderColor: color.line, borderRadius: radius.cardLg, overflow: 'hidden' },
  note: { fontSize: 13, color: color.body, padding: spacing.md },
  row: { flexDirection: 'row', gap: spacing.md, padding: spacing.md, minHeight: 44, borderBottomWidth: 1, borderBottomColor: color.line3 },
  rowNext: { backgroundColor: color.primarySoft2 },
  pressed: { opacity: 0.6 },
  time: { minWidth: 56, maxWidth: '38%', fontSize: 13, color: color.body, fontVariant: ['tabular-nums'] },
  timeUpcoming: { color: color.primaryDark },
  body: { flex: 1, gap: 2 },
  title: { fontSize: 14, color: color.text },
  titleUpcoming: { fontSize: 15, fontWeight: '700' },
  titleNow: { fontWeight: '700' },
  done: { color: color.body, textDecorationLine: 'line-through' },
  sub: { fontSize: 12, color: color.muted },
  now: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.md, paddingVertical: spacing.xs },
  nowDot: { width: 8, height: 8, borderRadius: radius.pill, backgroundColor: color.danger },
  nowText: { fontSize: 12, fontWeight: '700', color: color.danger, flexShrink: 1, fontVariant: ['tabular-nums'] },
  nowRule: { flexGrow: 1, minWidth: spacing.lg, height: 2, backgroundColor: color.danger },
  gap: { backgroundColor: color.bgScreen, borderRadius: 10, padding: spacing.md, marginHorizontal: spacing.sm, marginVertical: spacing.xs },
});
