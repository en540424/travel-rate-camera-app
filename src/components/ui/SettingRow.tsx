import type { SymbolViewProps } from 'expo-symbols';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { ColorIcon } from '@/components/domain/ColorIcon';
import { ThemedText } from '@/components/themed-text';
import { color, radius } from '@/theme/tokens';

export interface SettingRowProps {
  label: string;
  /** 右側の補助値（例: "3つの旅行" / "USD"） */
  value?: string;
  /** Proバッジなどの小ラベル */
  badge?: string;
  /** 頭の色の四角（色は `settingIconColor`）。飾りで、読み上げない。渡した行は、入らない題・値を「…」にせず折り返す */
  icon?: { name: SymbolViewProps['name']; background: string };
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
  const spinner = busy && <ActivityIndicator size="small" color={color.primary} />;
  const badgeView = badge != null && (
    <View style={styles.badge}>
      <ThemedText style={styles.badgeText}>{badge}</ThemedText>
    </View>
  );
  const hasValue = value != null && value !== '';
  const chevron = onPress != null && !danger && <ThemedText style={[styles.chevron, icon != null && styles.iconChevron]} accessibilityElementsHidden>›</ThemedText>;

  return (
    <Pressable
      onPress={onPress}
      disabled={onPress == null || busy}
      accessibilityRole={onPress != null ? 'button' : undefined}
      accessibilityState={busy ? { busy: true, disabled: true } : expanded !== undefined ? { expanded } : selected === undefined ? undefined : { selected }}
      style={({ pressed }) => [styles.row, pressed && onPress != null && styles.pressed]}>
      {icon != null ? (
        <>
          <View style={styles.icon}>
            <ColorIcon name={icon.name} background={icon.background} />
          </View>
          {/* 四角の分だけ幅が狭い。題と値が 1 行に入らない時は、値を次の行へ送る */}
          <View style={styles.body}>
            <ThemedText style={[styles.bodyLabel, danger && styles.labelDanger]}>{label}</ThemedText>
            {(busy || badge != null || hasValue) && (
              <View style={styles.bodyRight}>
                {spinner}
                {badgeView}
                {hasValue && <ThemedText style={[styles.value, styles.valueShrink]}>{value}</ThemedText>}
              </View>
            )}
          </View>
          {chevron}
        </>
      ) : (
        <>
          <ThemedText style={[styles.label, shrinkValue && styles.labelWhole, danger && styles.labelDanger]} numberOfLines={shrinkValue || wrapLabel ? undefined : 1}>
            {label}
          </ThemedText>
          <View style={[styles.right, shrinkValue && styles.rightShrink]}>
            {spinner}
            {badgeView}
            {hasValue && (
              <ThemedText style={[styles.value, shrinkValue && styles.valueShrink]} numberOfLines={shrinkValue ? undefined : 1}>
                {value}
              </ThemedText>
            )}
            {chevron}
          </View>
        </>
      )}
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
  // 30pt の四角で行が高くならないように（行の高さは題の 24pt で決まる）
  icon: { marginVertical: -3 },
  body: {
    flex: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 12,
  },
  bodyLabel: {
    flexGrow: 1,
    flexShrink: 1,
    fontSize: 15,
    fontWeight: '600',
    color: color.text,
  },
  bodyRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexShrink: 1,
    marginLeft: 'auto',
  },
  iconChevron: { marginLeft: -4 },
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
    // 狭い画面で、長い題（フランス語）の時も、値の 1 語と「›」が入る幅を残す
    maxWidth: '60%',
  },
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
    // 題は上の幅で止まるので、残りの空きは左へ寄せる（「›」が行ごとにずれない）
    marginLeft: 'auto',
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
