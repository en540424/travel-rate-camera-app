/** Pro+の画面で共通に使う小さな部品（注意書き・チップ・行）。既存の `theme/tokens.ts` の値だけを使う。 */
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View, type PressableProps } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { useT, type TypedTranslator } from '@/i18n';
import type { ProPlusAccess } from '@/lib/proplus/proplus-access-core';
import { color, radius, spacing } from '@/theme/tokens';

export function AccessNotice({ access, blocked }: { access: ProPlusAccess; blocked?: string | null }) {
  const t = useT();
  if (blocked) {
    return <Notice tone="danger">{t('proplus.ui.access.blocked', { reason: blocked })}</Notice>;
  }
  if (access === 'read_only' || access === 'upsell') {
    // 案内から Pro+ のプラン画面へ移れるようにする（カレンダー・設定から来た時の行き止まりを防ぐ・2026-12-02 監査 S1）
    return (
      <View style={styles.notice}>
        <ThemedText style={styles.noticeText}>{t(access === 'read_only' ? 'proplus.ui.access.readOnly' : 'proplus.ui.access.upsell')}</ThemedText>
        <Pressable onPress={() => router.push('/proplus/plans')} accessibilityRole="button" hitSlop={6}>
          <ThemedText style={styles.noticeLink}>{t('nav.proplus.plans')} ›</ThemedText>
        </Pressable>
      </View>
    );
  }
  return null;
}

/** 行の補足を「A・B・C」の形に連ねる。空（null・空文字）は飛ばし、1つ以上あれば連ねた文、無ければ空文字。区切りは辞書の `proplus.ui.listJoin`（言語ごと） */
export function joinSubParts(parts: (string | null | undefined)[], t: TypedTranslator): string {
  const items = parts.filter((x): x is string => Boolean(x));
  return items.length === 0 ? '' : items.reduce((acc, part) => t('proplus.ui.listJoin', { a: acc, b: part }));
}

export function Notice({ children, tone = 'info' }: { children: ReactNode; tone?: 'info' | 'danger' }) {
  return (
    <View style={[styles.notice, tone === 'danger' && styles.noticeDanger]}>
      <ThemedText style={[styles.noticeText, tone === 'danger' && { color: color.danger }]}>{children}</ThemedText>
    </View>
  );
}

/**
 * `accessibilityLabel`・`hitSlop` は省略できる（省略した画面の見た目・動きは変わらない）。同じ文字の小さなボタンが並ぶ一覧（メモの固定・上へ・下へ）で、
 * 読み上げに対象の名前を足し、押せる範囲を広げる時に使う
 */
export function Chip({ label, selected, onPress, accessibilityLabel, hitSlop }: {
  label: string; selected?: boolean; onPress: () => void; accessibilityLabel?: string; hitSlop?: PressableProps['hitSlop'];
}) {
  return (
    <Pressable
      onPress={onPress}
      style={[styles.chip, selected && styles.chipOn]}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ selected }}
      hitSlop={hitSlop}>
      <ThemedText style={[styles.chipText, selected && styles.chipTextOn]}>{label}</ThemedText>
    </Pressable>
  );
}

export function Row({ title, sub, right, onPress }: { title: string; sub?: string; right?: ReactNode; onPress?: () => void }) {
  return (
    <Pressable onPress={onPress} disabled={!onPress} style={({ pressed }) => [styles.row, pressed && { opacity: 0.6 }]}>
      <View style={{ flex: 1 }}>
        <ThemedText style={styles.rowTitle} numberOfLines={1}>{title}</ThemedText>
        {sub ? <ThemedText style={styles.rowSub} numberOfLines={2}>{sub}</ThemedText> : null}
      </View>
      {right}
    </Pressable>
  );
}

export const pp = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bgScreen },
  content: { padding: spacing.lg, gap: spacing.md, paddingBottom: 48 },
  h2: { fontSize: 15, fontWeight: '700', color: color.text, marginTop: spacing.sm },
  muted: { fontSize: 12, color: color.muted },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  rowButtons: { flexDirection: 'row', gap: spacing.sm },
  error: { color: color.danger, fontSize: 13 },
  warn: { color: color.candidateText, fontSize: 13 },
});

const styles = StyleSheet.create({
  notice: { backgroundColor: color.primarySoft, borderRadius: radius.card, padding: spacing.md },
  noticeDanger: { backgroundColor: color.dangerSoft },
  noticeText: { fontSize: 13, color: color.primaryDark, lineHeight: 19 },
  noticeLink: { fontSize: 13, fontWeight: '700', color: color.primaryDark, marginTop: 6, textDecorationLine: 'underline' },
  chip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: radius.chip, borderWidth: 1, borderColor: color.inputBorder, backgroundColor: color.card },
  chipOn: { backgroundColor: color.primary, borderColor: color.primary },
  chipText: { fontSize: 13, color: color.body },
  chipTextOn: { color: '#fff', fontWeight: '700' },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: color.line3 },
  rowTitle: { fontSize: 15, color: color.text, fontWeight: '600' },
  rowSub: { fontSize: 12, color: color.muted, marginTop: 2 },
});
