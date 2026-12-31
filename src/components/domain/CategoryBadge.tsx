import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { categoryLabelKey, normalizeCategoryId } from '@/config/categories';
import { useT } from '@/i18n';
import { categoryColor, radius } from '@/theme/tokens';

export interface CategoryBadgeProps {
  category: string | null | undefined;
}

export function CategoryBadge({ category }: CategoryBadgeProps) {
  const t = useT();
  const { soft, onSoft } = categoryColor[normalizeCategoryId(category) ?? 'none'];
  return (
    <View style={[badgeStyles.badge, { backgroundColor: soft }]}>
      <ThemedText style={[badgeStyles.text, { color: onSoft }]}>{t(categoryLabelKey(category))}</ThemedText>
    </View>
  );
}

/** `StatusBadge` と同じ形（横に並べて折り返せる） */
export const badgeStyles = StyleSheet.create({
  badge: { alignSelf: 'flex-start', flexShrink: 1, maxWidth: '100%', paddingHorizontal: 8, paddingVertical: 3, borderRadius: radius.pill },
  text: { fontSize: 11, lineHeight: 15, fontWeight: '700' },
});
