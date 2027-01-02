import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import { View, type StyleProp, type ViewStyle } from 'react-native';

export interface LineIconProps {
  name: SymbolViewProps['name'];
  color: string;
  size: number;
  /** 置き場所の調整（複数行の文の 1 行目に高さをそろえる時の余白など） */
  style?: StyleProp<ViewStyle>;
}

/** 文の隣やボタンの中の線のアイコン。意味は隣の文字（か親の accessibilityLabel）が持つので読み上げず、押す操作も受けない */
export function LineIcon({ name, color, size, style }: LineIconProps) {
  return (
    <View style={style} accessible={false} aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants" pointerEvents="none">
      <SymbolView name={name} tintColor={color} size={size} />
    </View>
  );
}
