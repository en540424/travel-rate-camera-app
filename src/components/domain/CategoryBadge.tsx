import { SymbolView } from 'expo-symbols';
import { StyleSheet, View } from 'react-native';

import { CATEGORY_ICONS } from '@/components/domain/category-icons';
import { ThemedText } from '@/components/themed-text';
import { categoryLabelKey, normalizeCategoryId } from '@/config/categories';
import { useT } from '@/i18n';
import { categoryColor, radius } from '@/theme/tokens';

export interface CategoryBadgeProps {
  category: string | null | undefined;
  /** 名前の前にカテゴリーのアイコンを出す（`CategoryTile` を並べない行で使う） */
  withIcon?: boolean;
}

export function CategoryBadge({ category, withIcon = false }: CategoryBadgeProps) {
  const t = useT();
  const id = normalizeCategoryId(category) ?? 'none';
  const { soft, onSoft } = categoryColor[id];
  return (
    <View style={[badgeStyles.badge, withIcon && badgeStyles.withIcon, { backgroundColor: soft }]}>
      {withIcon && (
        // 隣の名前と同じ意味なので読み上げない
        <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <SymbolView name={CATEGORY_ICONS[id]} tintColor={onSoft} size={13} />
        </View>
      )}
      <ThemedText style={[badgeStyles.text, { color: onSoft }]}>{t(categoryLabelKey(category))}</ThemedText>
    </View>
  );
}

/** `StatusBadge` と同じ形（横に並べて折り返せる） */
export const badgeStyles = StyleSheet.create({
  badge: { alignSelf: 'flex-start', flexShrink: 1, maxWidth: '100%', paddingHorizontal: 8, paddingVertical: 3, borderRadius: radius.pill },
  withIcon: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  text: { flexShrink: 1, fontSize: 11, lineHeight: 15, fontWeight: '700' },
});
