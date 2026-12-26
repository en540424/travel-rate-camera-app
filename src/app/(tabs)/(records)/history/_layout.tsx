import { Stack } from 'expo-router';

import { useT } from '@/i18n';

// 履歴タブ専用のスタック。一覧→詳細→編集をプッシュにし、下タブ（Tabsレイアウト）は
// このスタックの外側にあるため、詳細・編集の表示中も常に表示され続ける。
export const unstable_settings = {
  // 直接のリンクで詳細・編集を開いても、下に一覧を置く（無いと「記録」の中で行き止まりになる。カレンダーと同じ）
  anchor: 'index',
};

export default function HistoryStackLayout() {
  const t = useT();
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="index" />
      <Stack.Screen
        name="item-detail"
        options={{ headerShown: true, title: t('itemDetail.title'), headerBackTitle: t('history.title') }}
      />
      <Stack.Screen
        name="item-edit"
        options={{ headerShown: true, title: t('common.edit'), headerBackTitle: t('itemDetail.title') }}
      />
    </Stack>
  );
}
