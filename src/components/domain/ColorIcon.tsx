import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import { StyleSheet, View } from 'react-native';

import { color } from '@/theme/tokens';

export interface ColorIconProps {
  name: SymbolViewProps['name'];
  background: string;
  /** 四角の1辺 */
  size?: number;
  tint?: string;
}

/** 色の付いた角丸の四角＋白いアイコン。意味は隣の文字が持つので読み上げない */
export function ColorIcon({ name, background, size = 30, tint = color.card }: ColorIconProps) {
  return (
    <View
      style={[styles.box, { width: size, height: size, borderRadius: Math.round((size * 8) / 30), backgroundColor: background }]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants">
      <SymbolView name={name} tintColor={tint} size={Math.round(size * 0.6)} />
    </View>
  );
}

const styles = StyleSheet.create({
  box: { alignItems: 'center', justifyContent: 'center' },
});
