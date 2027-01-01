/**
 * 普段の画面（カレンダー・履歴・記録の詳細）に置く Pro+ の機能への入口（2026-12-02 DEV旅レートの実機：Pro+ の機能が設定の奥にあり、
 * 普段の画面からどこを押せば開くか分からなかった）。
 * 呼び出し側は必ず `useProPlusEntryVisible()` の内側で描く（本番＝公開フラグが無効の時は出さない）。下タブは増やさない
 */
import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { ColorIcon } from '@/components/domain/ColorIcon';
import { FEATURE_ICONS } from '@/components/domain/feature-icons';
import { ThemedText } from '@/components/themed-text';
import { useProPlusAccess, useProPlusData, useRightsState } from '@/hooks/use-proplus';
import { useStackWhenWrapped } from '@/hooks/use-stack-when-wrapped';
import { useT } from '@/i18n';
import { placeForRecord } from '@/lib/proplus/places-core';
import { color, featureColor, radius } from '@/theme/tokens';

export type ShortcutAction = { label: string; onPress: () => void; primary?: boolean };

/** 見出し（Pro+ の印つき）・1行の説明・ボタン1〜2個のカード */
export function ProPlusShortcut({ title, body, actions }: { title: string; body: string; actions: ShortcutAction[] }) {
  // ボタンの字は省略しない：どれかが 1 行に入らない時だけ縦に並べる
  const stack = useStackWhenWrapped(actions.map((a) => a.label));
  return (
    <View style={styles.card}>
      <View style={styles.headRow}>
        <View style={styles.badge}>
          <ThemedText style={styles.badgeText}>Pro+</ThemedText>
        </View>
        <ThemedText style={styles.title} numberOfLines={1}>{title}</ThemedText>
      </View>
      <ThemedText style={styles.body}>{body}</ThemedText>
      <View style={[styles.actions, stack.rowStyle]}>
        {actions.map((a) => (
          <Pressable
            key={a.label}
            onPress={a.onPress}
            accessibilityRole="button"
            style={({ pressed }) => [styles.action, stack.buttonStyle({ flex: 1 }), a.primary ? styles.actionPrimary : styles.actionSecondary, pressed && styles.pressed]}>
            <ThemedText style={[styles.actionText, a.primary && styles.actionTextPrimary]} onLayout={stack.onTitleLayout}>
              {a.label}
            </ThemedText>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

/**
 * 記録の詳細の「場所（Pro+）」の行。紐付いた場所があればその場所（地図・経路・紐付け）へ、無ければ Pro+ の時だけ
 * この記録の場所として登録する画面へ。Free・Pro は Pro+ の案内（場所の画面の案内からプランへ）。
 * 呼び出し側は `useProPlusEntryVisible()` の内側で描く（本番は Pro+ のデータを読み込みもしない）
 */
export function RecordPlaceRow({ historyId, tripId }: { historyId: number; tripId: number | null }) {
  const t = useT();
  const access = useProPlusAccess();
  const { data, status } = useProPlusData();
  const rights = useRightsState();
  if (status !== 'ready') return null;
  const place = placeForRecord(historyId, data.links, data.places);
  // 閲覧のみ（以前の Pro+ のデータ）で場所が無い記録は、行を出さない（登録できないため）
  if (!place && access === 'read_only') return null;
  // 権利の確認が済むまでは、契約中の人も案内の対象に見える：「Pro+ の機能」と言わず、プラン画面へも進ませない
  const unsettled = !place && access !== 'full' && rights !== 'settled';
  const value = place
    ? place.name
    : access === 'full'
      ? t('itemDetail.place.add')
      : unsettled
        ? t(rights === 'checking' ? 'currentPlan.checking' : 'currentPlan.failed.title')
        : t('itemDetail.place.upsell');
  return (
    <Pressable
      disabled={unsettled}
      onPress={() =>
        place
          ? router.push({ pathname: '/proplus/place-edit', params: { id: place.id } })
          : access === 'full'
            ? router.push({ pathname: '/proplus/place-edit', params: { linkHistoryId: String(historyId), ...(tripId != null ? { tripId: String(tripId) } : {}) } })
            : router.push('/pro')
      }
      accessibilityRole="button"
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
      <View style={styles.rowLabelWrap}>
        <ColorIcon name={FEATURE_ICONS.map} background={featureColor.map.strong} size={24} />
        <ThemedText style={styles.rowLabel}>{t('itemDetail.place.label')}</ThemedText>
        <View style={styles.badge}>
          <ThemedText style={styles.badgeText}>Pro+</ThemedText>
        </View>
      </View>
      <ThemedText style={[styles.rowValue, !place && styles.rowValueAction]} numberOfLines={2}>
        {value}{unsettled ? '' : ' ›'}
      </ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: color.card,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: color.primaryBorder,
    padding: 14,
    gap: 8,
  },
  headRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  badge: { backgroundColor: color.primarySoft, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 },
  badgeText: { fontSize: 11, fontWeight: '800', color: color.primaryDark },
  title: { fontSize: 15, fontWeight: '700', color: color.text, flexShrink: 1 },
  body: { fontSize: 12, lineHeight: 17, color: color.body },
  actions: { flexDirection: 'row', gap: 8 },
  action: { minHeight: 40, borderRadius: radius.button, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10 },
  actionPrimary: { backgroundColor: color.primary },
  actionSecondary: { backgroundColor: color.primarySoft },
  actionText: { fontSize: 14, fontWeight: '700', color: color.primaryDark, textAlign: 'center' },
  actionTextPrimary: { color: '#FFFFFF' },
  pressed: { opacity: 0.7 },
  // 値が項目名の横に入らない時は、下の行へ送る
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    columnGap: 12,
    rowGap: 4,
    paddingVertical: 14,
    paddingHorizontal: 16,
    backgroundColor: color.card,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: color.line,
  },
  rowLabelWrap: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  rowLabel: { fontSize: 13, fontWeight: '600', color: color.muted },
  rowValue: { fontSize: 14, fontWeight: '600', color: color.text, flexShrink: 1, marginLeft: 'auto', textAlign: 'right' },
  rowValueAction: { color: color.primaryDark },
});
