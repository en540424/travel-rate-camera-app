/**
 * Pro+ になった時の案内（1 回だけ開くのは `hooks/use-plus-welcome.ts`。直に開いても見える）。文と行き先は `lib/proplus/plus-welcome-core.ts`。
 * 何も保存しない。
 */
import { router } from 'expo-router';
import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { openTab } from '@/components/navigation/open-tab';
import { NoTripGuide } from '@/components/proplus/no-trip-guide';
import { AccessNotice, pp } from '@/components/proplus/proplus-ui';
import { ThemedText } from '@/components/themed-text';
import { GhostButton } from '@/components/ui/GhostButton';
import { PrimaryButton } from '@/components/ui/PrimaryButton';
import { ITINERARY_GATE_OPEN } from '@/config/itinerary-gate';
import { useProPlusAccess } from '@/hooks/use-proplus';
import { useT } from '@/i18n';
import { buildPlusWelcome, type PlusWelcomeHref, type PlusWelcomeRow } from '@/lib/proplus/plus-welcome-core';
import { internalHref } from '@/lib/proplus/screen-flow-core';
import { useTripStore } from '@/stores/trip-store';
import { color, radius, spacing } from '@/theme/tokens';

const ICONS: Record<PlusWelcomeRow['key'], { name: SymbolViewProps['name']; tint: string; bg: string }> = {
  schedule: { name: { ios: 'calendar', android: 'calendar_month', web: 'calendar_month' }, tint: color.primaryDark, bg: color.primarySoft },
  packing: { name: { ios: 'briefcase', android: 'luggage', web: 'luggage' }, tint: color.primaryDark, bg: color.primarySoft },
  shopping: { name: { ios: 'cart', android: 'shopping_cart', web: 'shopping_cart' }, tint: color.candidateStrong, bg: color.candidateSoft },
};

// `navigate`：続けて速く押しても、同じ画面は 2 枚にならない
const open = (href: PlusWelcomeHref) => router.navigate(internalHref(href));

export default function PlusWelcomeScreen() {
  const t = useT();
  const access = useProPlusAccess();
  const trip = useTripStore((s) => s.activeTrip);
  const view = buildPlusWelcome({ access, trip, itineraryOpen: ITINERARY_GATE_OPEN, t });

  if (view.kind === 'denied') {
    return <ScrollView style={pp.screen} contentContainerStyle={pp.content}><AccessNotice access={access} /></ScrollView>;
  }
  if (view.kind === 'noTrip') {
    return (
      <ScrollView style={pp.screen} contentContainerStyle={pp.content}>
        <NoTripGuide />
      </ScrollView>
    );
  }

  return (
    <ScrollView style={pp.screen} contentContainerStyle={pp.content}>
      <View style={styles.tag}>
        <ThemedText style={styles.tagText}>{view.tag}</ThemedText>
      </View>
      <ThemedText style={styles.title} accessibilityRole="header">{view.title}</ThemedText>
      <ThemedText style={styles.body}>{view.body}</ThemedText>
      {view.rows.map((row) => (
        <Pressable
          key={row.key}
          onPress={() => open(row.href)}
          accessibilityRole="button"
          accessibilityLabel={row.a11y}
          style={({ pressed }) => [styles.card, styles.row, pressed && styles.pressed]}>
          <View style={[styles.icon, { backgroundColor: ICONS[row.key].bg }]}>
            <SymbolView name={ICONS[row.key].name} tintColor={ICONS[row.key].tint} size={24} />
          </View>
          <View style={styles.rowText}>
            <ThemedText style={styles.rowTitle}>{row.title}</ThemedText>
            <ThemedText style={styles.rowSub}>{row.sub}</ThemedText>
          </View>
          <ThemedText style={styles.chevron}>›</ThemedText>
        </Pressable>
      ))}
      <View style={[styles.card, styles.more]}>
        <ThemedText style={styles.rowTitle}>{view.more.title}</ThemedText>
        <ThemedText style={styles.rowSub}>{view.more.text}</ThemedText>
      </View>
      <PrimaryButton title={view.open} onPress={() => openTab('/trip')} />
      <GhostButton title={view.later} onPress={() => openTab('/trip')} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  tag: { alignSelf: 'flex-start', backgroundColor: color.primarySoft, borderRadius: radius.pill, paddingVertical: spacing.xs, paddingHorizontal: spacing.md },
  tagText: { color: color.primaryDark, fontSize: 12, lineHeight: 18, fontWeight: '700' },
  title: { fontSize: 26, lineHeight: 34, fontWeight: '700' },
  body: { color: color.body, fontSize: 14, lineHeight: 22 },
  card: { backgroundColor: color.card, borderWidth: 1, borderColor: color.line, borderRadius: radius.cardLg, padding: spacing.lg },
  row: { minHeight: 76, flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  pressed: { opacity: 0.6 },
  icon: { width: 44, height: 44, borderRadius: radius.chip, alignItems: 'center', justifyContent: 'center' },
  rowText: { flex: 1, gap: 2 },
  rowTitle: { fontSize: 16, lineHeight: 22, fontWeight: '700' },
  rowSub: { color: color.body, fontSize: 13, lineHeight: 19 },
  chevron: { color: color.muted, fontSize: 20 },
  more: { gap: spacing.xs },
});
