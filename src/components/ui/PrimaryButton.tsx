import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native';

import { button, typography } from '@/theme/tokens';

export interface PrimaryButtonProps {
  title: string;
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
  /** アイコンは全部の行の幅を狭めるので、付けた時は文を 3 行まで出す（2 行だと大きい文字で「…」になる） */
  icon?: ReactNode;
  style?: StyleProp<ViewStyle>;
  /** 題の文の大きさを知る（横並びで 2 行になったら縦に積むため） */
  onTitleLayout?: (e: LayoutChangeEvent) => void;
}

/** 主アクション（ティール塗り＋影）。高さ52（2 行の題の時は伸びる）・radius15・shadow.cta。disabled時はbutton.disabled */
export function PrimaryButton({ title, onPress, loading = false, disabled = false, icon, style, onTitleLayout }: PrimaryButtonProps) {
  const isDisabled = disabled || loading;
  const tokens = isDisabled ? button.disabled : button.primary;

  return (
    <Pressable
      onPress={onPress}
      disabled={isDisabled}
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      style={({ pressed }) => [
        styles.base,
        {
          backgroundColor: tokens.bg,
          minHeight: tokens.height,
          borderRadius: tokens.radius,
        },
        !isDisabled && button.primary.shadow,
        pressed && !isDisabled && styles.pressed,
        style,
      ]}>
      {loading ? (
        <ActivityIndicator color={tokens.fg} />
      ) : (
        <View style={styles.content}>
          {icon}
          <Text style={[styles.label, { color: tokens.fg }]} numberOfLines={icon ? 3 : 2}
            onLayout={onTitleLayout}>
            {title}
          </Text>
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
    paddingVertical: 4,
  },
  pressed: {
    opacity: 0.85,
  },
  content: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    maxWidth: '100%',
  },
  label: {
    ...typography.title,
    flexShrink: 1,
    textAlign: 'center',
  },
});
