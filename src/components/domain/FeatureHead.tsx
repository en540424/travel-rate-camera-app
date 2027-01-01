/**
 * 機能の中の画面の配色（`design/app-colors-design-2026-12.md` §5-2）。文は画面が今まで出していた物を渡す（ここで文を足さない）。
 * - `FeatureBand`：画面の頭の帯（案内の 1 行）
 * - `FeatureCard`：頭だけ機能の淡い色のカード（見出し・最初の入力欄の名前）。中は白い地のまま＝誤りの赤い文字も読める
 * - `FeatureTile`：一覧の行の頭の淡い四角
 */
import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import type { ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { ColorIcon } from '@/components/domain/ColorIcon';
import { FEATURE_ICONS, type FeatureId } from '@/components/domain/feature-icons';
import { ThemedText } from '@/components/themed-text';
import { tripColorOf } from '@/config/trip-colors';
import { color, featureColor, radius, shadow, spacing, tripPalette } from '@/theme/tokens';

export interface FeatureBandProps {
  feature: FeatureId;
  text: string;
  /** 文に名前が出ている旅行。前に旅行の色の点を付ける（名前が文に在るので、点は読み上げない） */
  trip?: { id: number; color?: string | null } | null;
  style?: StyleProp<ViewStyle>;
}

export function FeatureBand({ feature, text, trip = null, style }: FeatureBandProps) {
  const tone = featureColor[feature];
  return (
    <View style={[styles.band, { backgroundColor: tone.soft }, style]}>
      <ColorIcon name={FEATURE_ICONS[feature]} background={tone.strong} size={32} />
      <View style={styles.bandText}>
        {trip !== null && <View style={[styles.dot, { backgroundColor: tripPalette[tripColorOf(trip)].base }]} />}
        <ThemedText style={[styles.text, { color: tone.onSoft }]}>{text}</ThemedText>
      </View>
    </View>
  );
}

export interface FeatureCardProps {
  feature: FeatureId;
  title: string;
  /** 題が見出しの時（入力欄の名前・件数の行では付けない） */
  heading?: boolean;
  /** 頭の四角のアイコン（渡さなければ機能の物）。同じ機能のカードが続く画面では `false` で外す */
  icon?: SymbolViewProps['name'] | false;
  /** 中の余白。行の区切り線を端まで引く時は 0 */
  padding?: number;
  children?: ReactNode;
}

export function FeatureCard({ feature, title, heading = false, icon = FEATURE_ICONS[feature], padding = spacing.lg, children }: FeatureCardProps) {
  const tone = featureColor[feature];
  return (
    <View style={styles.card}>
      <View style={[styles.head, { backgroundColor: tone.soft }]}>
        {icon !== false && <ColorIcon name={icon} background={tone.strong} size={28} />}
        <ThemedText style={[styles.title, { color: tone.onSoft }]} accessibilityRole={heading ? 'header' : undefined}>{title}</ThemedText>
      </View>
      <View style={[styles.body, { padding }]}>{children}</View>
    </View>
  );
}

/** 一覧の行の頭。意味は行の文が持つので読み上げない */
export function FeatureTile({ feature, name = FEATURE_ICONS[feature] }: { feature: FeatureId; name?: SymbolViewProps['name'] }) {
  const tone = featureColor[feature];
  return (
    <View style={[styles.tile, { backgroundColor: tone.soft }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <SymbolView name={name} tintColor={tone.strong} size={18} />
    </View>
  );
}

const styles = StyleSheet.create({
  band: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: radius.card, padding: spacing.md },
  bandText: { flex: 1, flexDirection: 'row', gap: 6 },
  dot: { width: 10, height: 10, borderRadius: 5, marginTop: 5 },
  text: { flex: 1, fontSize: 13, lineHeight: 20, fontWeight: '600' },
  card: { backgroundColor: color.card, borderWidth: 1, borderColor: color.line, borderRadius: radius.card, ...shadow.card },
  // 角はカードの内側の丸みに合わせる（影が消えるので、カードは overflow で切らない）
  head: {
    flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, paddingVertical: 8, minHeight: 40,
    borderTopLeftRadius: radius.card - 1, borderTopRightRadius: radius.card - 1,
  },
  title: { flex: 1, fontSize: 14, lineHeight: 20, fontWeight: '700' },
  body: { gap: spacing.sm },
  tile: { width: 32, height: 32, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
});
