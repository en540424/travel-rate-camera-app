/**
 * Pro+の画面群。公開フラグが無効（本番の初期値）なら、ディープリンクで来ても最初の画面へ戻す。
 *
 * 戻る（2026-12-02 DEV旅レートの実機）：この Stack は入れ子なので、設定・カレンダー・記録の詳細から直接開いた画面は
 * この Stack の最初の画面になり、標準の戻るボタンが出なかった（Pro+ のホーム・旅行の予定から戻れなかった）。
 * 最初の画面にだけ `ProPlusBackButton`（直前の画面へ。無ければ近い下タブへ）を出す。2つ目以降は標準の戻るボタンのまま
 *
 * 使用中の旅行（独立検品の指摘 A）：アプリを閉じた状態から Pro+ の画面を直接開く（リンク・通知）と、タブの `useTrips()` が走らず `activeTrip` が null のままで
 * 「旅行がありません」になっていた。**公開フラグの確かめの後**に、`ProPlusTripGate`（`hooks/use-trip-boot.ts`）で使用中の旅行を**読むだけで** store へ入れる
 * （旅行を選び直さない・DB へ書かない。旅行を入れる時だけ、その旅行の通貨も組で入れる＝単位 G。入れない時は通貨に触れない）。読み込みの間は「読み込み中」、読めなかった時はやり直しを出す。フラグが偽の間は、ここへ来る前に戻すので何も読まない
 */
import { Stack } from 'expo-router';
import type { ColorValue } from 'react-native';

import { ForwardToTab } from '@/components/navigation/forward-to-tab';
import { ProPlusBackButton } from '@/components/proplus/proplus-back-button';
import { ProPlusTripGate } from '@/components/proplus/proplus-trip-gate';
import { useProPlusAccess, useProPlusFeatures } from '@/hooks/use-proplus';
import { useT } from '@/i18n';
import { isFirstInStack } from '@/lib/proplus/proplus-nav-core';

export default function ProPlusLayout() {
  const access = useProPlusAccess();
  // 音声翻訳を出さない版では、AI翻訳の画面の題を「AI翻訳」の行と同じ名前（AIテキスト翻訳）にする
  const { hasVoice } = useProPlusFeatures();
  const t = useT();
  if (access === 'hidden') return <ForwardToTab href="/" />;
  return (
    <ProPlusTripGate>
      <Stack
        screenOptions={({ navigation, route }) => ({
          headerShown: true,
          headerBackTitle: t('common.back'),
          ...(isFirstInStack(navigation.getState(), route.key)
            ? { headerLeft: ({ tintColor }: { tintColor?: ColorValue }) => <ProPlusBackButton routeName={route.name} tintColor={tintColor} /> }
            : {}),
        })}>
        <Stack.Screen name="index" options={{ title: 'Pro+' }} />
        <Stack.Screen name="welcome" options={{ title: 'Pro+' }} />
        <Stack.Screen name="trip-hub" options={{ title: t('proplus.hub.title') }} />
        <Stack.Screen name="map" options={{ title: t('proplus.feature.map.title') }} />
        <Stack.Screen name="place-edit" options={{ title: t('nav.proplus.place') }} />
        <Stack.Screen name="schedule" options={{ title: t('proplus.feature.schedule.title') }} />
        <Stack.Screen name="event-edit" options={{ title: t('nav.proplus.event') }} />
        <Stack.Screen name="import" options={{ title: t('proplus.import.entry') }} />
        <Stack.Screen name="notes" options={{ title: t('proplus.notes.title') }} />
        <Stack.Screen name="notes-edit" options={{ title: t('proplus.notes.edit.title') }} />
        <Stack.Screen name="lists" options={{ title: t('proplus.lists.title') }} />
        <Stack.Screen name="lists-edit" options={{ title: t('proplus.lists.edit.title') }} />
        <Stack.Screen name="lists-copy" options={{ title: t('proplus.lists.copy.title') }} />
        <Stack.Screen name="reminders" options={{ title: t('proplus.reminders.title') }} />
        <Stack.Screen name="reminders-edit" options={{ title: t('proplus.reminders.edit.title') }} />
        <Stack.Screen name="attachments" options={{ title: t('proplus.attachments.title') }} />
        <Stack.Screen name="attachments-add" options={{ title: t('proplus.attachments.add.title') }} />
        <Stack.Screen name="attachments-detail" options={{ title: t('proplus.attachments.detail.title') }} />
        <Stack.Screen name="assist" options={{ title: t('proplus.assist.title') }} />
        <Stack.Screen name="search" options={{ title: t('proplus.search.title') }} />
        <Stack.Screen name="ai-translate" options={{ title: t(hasVoice ? 'proplus.compare.aiTranslate' : 'proplus.feature.aiText.title') }} />
        <Stack.Screen name="plans" options={{ title: t('nav.plans') }} />
        {/* 買い物マップの場所の一覧から開く記録の詳細・編集（履歴の面と同じ画面の再export。戻ると買い物マップ・2026-12-02） */}
        <Stack.Screen name="item-detail" options={{ title: t('itemDetail.title') }} />
        <Stack.Screen name="item-edit" options={{ title: t('common.edit'), headerBackTitle: t('itemDetail.title') }} />
      </Stack>
    </ProPlusTripGate>
  );
}
