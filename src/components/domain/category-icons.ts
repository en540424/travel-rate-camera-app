import type { SymbolViewProps } from 'expo-symbols';

import type { CategoryId } from '@/config/categories';

/** カテゴリーのアイコン（none＝未分類）。SF Symbols は iOS 16.4 に在る物だけを使う */
export const CATEGORY_ICONS: Record<CategoryId | 'none', SymbolViewProps['name']> = {
  food: { ios: 'fork.knife', android: 'restaurant', web: 'restaurant' },
  souvenir: { ios: 'gift', android: 'redeem', web: 'redeem' },
  clothing: { ios: 'tshirt', android: 'checkroom', web: 'checkroom' },
  transport: { ios: 'tram', android: 'tram', web: 'tram' },
  entertainment: { ios: 'ticket', android: 'local_activity', web: 'local_activity' },
  other: { ios: 'bag', android: 'shopping_bag', web: 'shopping_bag' },
  none: { ios: 'tag', android: 'sell', web: 'sell' },
};
