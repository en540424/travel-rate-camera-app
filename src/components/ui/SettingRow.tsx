import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { color, radius } from '@/theme/tokens';

export interface SettingRowProps {
  label: string;
  /** 右側の補助値（例: "3つの旅行" / "USD"） */
  value?: string;
  /** Proバッジなどの小ラベル */
  badge?: string;
  /** 左アイコン（任意・線画SVG等。未指定なら省略） */
  icon?: ReactNode;
  onPress?: () => void;
  /** 破壊的アクション（全削除など）は赤字に */
  danger?: boolean;
  /** 押した後の待ち：回る印を出し、押せなくして、読み上げの状態も busy にする */
  busy?: boolean;
  /** 長い値の時、題を切らずに値の側を折り返す（どちらも切らない） */
  shrinkValue?: boolean;
  /** 長い題の時だけ題を折り返す（値は今の幅のまま。入る行は見た目が変わらない） */
  wrapLabel?: boolean;
  /** 押すと下に開く行：開いているかを読み上げへ渡す */
  expanded?: boolean;
  /** 並びの中から 1 つ選ぶ行：選ばれているかを読み上げへ渡す */
  selected?: boolean;
}

/** 設定・データ管理の1行（左ラベル / 右に値・バッジ・シェブロン）。SettingSection 内で使用。 */
export function SettingRow({ label, value, badge, icon, onPress, danger, busy = false, shrinkValue = false, wrapLabel = false, expanded, selected }: SettingRowProps) {
  const narrow = useWindowDimensions().width < 360;
  return (
    <Pressable
      onPress={onPress}
      disabled={onPress == null || busy}
      accessibilityRole={onPress != null ? 'button' : undefined}
      accessibilityState={busy ? { busy: true, disabled: true } : expanded !== undefined ? { expanded } : selected === undefined ? undefined : { selected }}
      style={({ pressed }) => [styles.row, pressed && onPress != null && styles.pressed]}>
      {icon != null && <View style={styles.icon}>{icon}</View>}
      <ThemedText style={[styles.label, shrinkValue && styles.labelWhole, shrinkValue && !!value && narrow && styles.labelBesideValue, danger && styles.labelDanger]} numberOfLines={shrinkValue || wrapLabel ? undefined : 1}>
        {label}
      </ThemedText>
      <View style={[styles.right, shrinkValue && styles.rightShrink]}>
        {busy && <ActivityIndicator size="small" color={color.primary} />}
        {badge != null && (
          <View style={styles.badge}>
            <ThemedText style={styles.badgeText}>{badge}</ThemedText>
          </View>
        )}
        {value != null && value !== '' && (
          <ThemedText style={[styles.value, shrinkValue && styles.valueShrink]} numberOfLines={shrinkValue ? undefined : 1}>
            {value}
          </ThemedText>
        )}
        {onPress != null && !danger && <ThemedText style={styles.chevron} accessibilityElementsHidden>›</ThemedText>}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 15,
    paddingHorizontal: 16,
    minHeight: 54,
  },
  pressed: {
    backgroundColor: color.line3,
  },
  icon: {
    width: 34,
    height: 34,
    borderRadius: radius.chip,
    backgroundColor: color.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    flex: 1,
    fontSize: 15,
    fontWeight: '600',
    color: color.text,
  },
  labelWhole: {
    flexGrow: 1,
    flexShrink: 0,
    flexBasis: 'auto',
    maxWidth: '70%',
  },
  // 狭い画面で値がある時は、値の長い 1 語と「›」が収まる幅を右に残す（360 以上は今のまま）
  labelBesideValue: { maxWidth: '66%' },
  labelDanger: {
    color: color.danger,
  },
  right: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexShrink: 0,
  },
  rightShrink: {
    flexShrink: 1,
  },
  valueShrink: {
    flexShrink: 1,
    textAlign: 'right',
  },
  value: {
    fontSize: 13,
    fontWeight: '500',
    color: color.muted,
    fontVariant: ['tabular-nums'],
  },
  chevron: {
    fontSize: 20,
    fontWeight: '400',
    color: color.faint2,
    marginTop: -2,
  },
  badge: {
    backgroundColor: color.proSoft,
    borderRadius: radius.pill,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  badgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: color.pro,
  },
});
