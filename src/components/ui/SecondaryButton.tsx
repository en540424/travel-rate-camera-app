import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native';

import { button, color, typography } from '@/theme/tokens';

export interface SecondaryButtonProps {
  title: string;
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
  /** 付けた時は文を 3 行まで出す（`PrimaryButton` と同じ理由） */
  icon?: ReactNode;
  style?: StyleProp<ViewStyle>;
  /** 題の文の大きさを知る（横並びで 2 行になったら縦に積むため） */
  onTitleLayout?: (e: LayoutChangeEvent) => void;
}

/** 副アクション（白＋枠）。枠1.5・inputBorder */
export function SecondaryButton({ title, onPress, loading = false, disabled = false, icon, style, onTitleLayout }: SecondaryButtonProps) {
  const isDisabled = disabled || loading;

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
          backgroundColor: button.secondary.bg,
          minHeight: button.secondary.height,
          borderRadius: button.secondary.radius,
          borderWidth: button.secondary.borderWidth,
          borderColor: button.secondary.borderColor,
        },
        isDisabled && styles.disabled,
        pressed && !isDisabled && styles.pressed,
        style,
      ]}>
      {loading ? (
        <ActivityIndicator color={color.text} />
      ) : (
        <View style={styles.content}>
          {icon}
          <Text
            style={[styles.label, { color: isDisabled ? color.faint2 : button.secondary.fg }]}
            numberOfLines={icon ? 3 : 2}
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
    opacity: 0.7,
  },
  disabled: {
    opacity: 0.5,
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
