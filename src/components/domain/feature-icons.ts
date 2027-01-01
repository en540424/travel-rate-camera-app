import type { SymbolViewProps } from 'expo-symbols';

import type { featureColor } from '@/theme/tokens';

/** 機能の id（`featureColor` の鍵） */
export type FeatureId = keyof typeof featureColor;

/** 記録（機能の色は無い。買い物の色と組む） */
export const RECORDS_ICON: SymbolViewProps['name'] = { ios: 'list.bullet.rectangle', android: 'receipt_long', web: 'receipt_long' };

/** Pro／Pro+ の印（`settingIconColor.plan` の金の四角と組む） */
export const PLAN_ICON: SymbolViewProps['name'] = { ios: 'crown.fill', android: 'workspace_premium', web: 'workspace_premium' };

/** 機能のアイコン。旅行ホームのカードと、機能の中の画面で同じ物を使う。SF Symbols は iOS 16.4 に在る物だけを使う */
export const FEATURE_ICONS: Record<FeatureId, SymbolViewProps['name']> = {
  schedule: { ios: 'calendar', android: 'calendar_month', web: 'calendar_month' },
  shopping: { ios: 'cart', android: 'shopping_cart', web: 'shopping_cart' },
  map: { ios: 'map', android: 'map', web: 'map' },
  packing: { ios: 'checkmark.square', android: 'check_box', web: 'check_box' },
  reminder: { ios: 'bell', android: 'notifications', web: 'notifications' },
  note: { ios: 'note.text', android: 'description', web: 'description' },
  attachment: { ios: 'paperclip', android: 'attach_file', web: 'attach_file' },
  translation: { ios: 'character.bubble', android: 'translate', web: 'translate' },
};
