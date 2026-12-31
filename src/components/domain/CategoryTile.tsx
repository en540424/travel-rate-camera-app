import { SymbolView } from 'expo-symbols';
import { StyleSheet, View } from 'react-native';

import { CATEGORY_ICONS } from '@/components/domain/category-icons';
import { normalizeCategoryId } from '@/config/categories';
import { categoryColor } from '@/theme/tokens';

export interface CategoryTileProps {
  category: string | null | undefined;
  size?: number;
}

/** カテゴリーの淡い四角＋アイコン。飾りなので読み上げない */
export function CategoryTile({ category, size = 48 }: CategoryTileProps) {
  const id = normalizeCategoryId(category) ?? 'none';
  return (
    <View
      style={[styles.tile, { width: size, height: size, borderRadius: Math.round(size / 4), backgroundColor: categoryColor[id].soft }]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants">
      <SymbolView name={CATEGORY_ICONS[id]} tintColor={categoryColor[id].strong} size={Math.round(size / 2)} />
    </View>
  );
}

const styles = StyleSheet.create({
  tile: { alignItems: 'center', justifyContent: 'center' },
});
