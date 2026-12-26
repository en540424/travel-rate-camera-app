import { Tabs, useNavigation, useNavigationContainerRef } from 'expo-router';
import { CommonActions, Label, StackActions } from 'expo-router/react-navigation';
import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import { useEffect } from 'react';
import { Platform, StyleSheet, type ColorValue } from 'react-native';

import { DT } from '@/constants/designTokens';
import { useT } from '@/i18n';
import { confirmDiscard } from '@/lib/discard-confirm';
import { color, typography } from '@/theme/tokens';
import { useUnsavedChangesStore } from '@/stores/unsaved-changes-store';
import { RECORDS_ROUTE, recordsFront } from '@/utils/records-tab-core';
import { triggerTabScrollReset } from '@/utils/tab-scroll-reset';

type IconName = NonNullable<SymbolViewProps['name']>;

function TabIcon({ name, color }: { name: IconName; color: ColorValue }) {
  return <SymbolView name={name} tintColor={color} size={24} />;
}

/**
 * 下タブの字（iPhone だけ）。ライブラリの字と同じ形（10pt・medium・中央・1 行・拡大しない）で、入らない語だけ、入るまで縮む
 * （幅 320 の独 Umrechnen・伊 Fotocamera・尼 Terjemahan）。iPhone の React Native は `minimumFontScale` を見ないので、0.8 の下限は効かない
 */
function TabLabel({ color, children }: { color: ColorValue; children: string }) {
  return (
    <Label tintColor={color} style={styles.tabLabel} allowFontScaling={false} adjustsFontSizeToFit minimumFontScale={0.8}>
      {children}
    </Label>
  );
}

/** 下タブの数（読み上げの「5 個中」） */
const TAB_COUNT = 5;

/**
 * 字を関数にすると、ライブラリの iOS の読み上げ「名前, tab, n of m」が付かないので、同じ形を付ける。
 * iPhone 以外は今のまま（Web の横並びの字の形を変えない）
 */
function tabName(title: string, position: number) {
  return Platform.OS === 'ios' ? { title, tabBarAccessibilityLabel: `${title}, tab, ${position} of ${TAB_COUNT}` } : { title };
}

/**
 * 下タブが並びに在るなら、いちばん下にする。ウィジェット・外のリンクで下タブの外の画面を直接開いた後は、下タブがその画面の上に積まれ、
 * 戻る・`dismissAll` で下タブや書きかけが消える。下タブが現れた時に 1 回だけ、下に残った画面を外す（下タブは同じ key・同じ中身のまま）。
 * 書きかけ・保存の途中の画面が在る時は外さない（確認も出さない）。root に `anchor` を置かないのは、起動の途中に届くリンクの行き先が消えるため
 */
function useTabsAtBottom() {
  const navigation = useNavigation();
  useEffect(() => {
    const state = navigation.getState();
    const at = state?.routes.findIndex((route) => route.name === '(tabs)') ?? -1;
    if (!state || at <= 0) return;
    const unsaved = useUnsavedChangesStore.getState();
    if (unsaved.hasDirtyScreen() || unsaved.isHolding()) return;
    navigation.dispatch({ ...CommonActions.reset({ ...state, index: state.routes.length - 1 - at, routes: state.routes.slice(at) }), target: state.key });
  }, [navigation]);
}

export default function TabsLayout() {
  const t = useT();
  const container = useNavigationContainerRef();
  useTabsAtBottom();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        ...(Platform.OS === 'ios' ? { tabBarLabel: TabLabel } : {}),
        tabBarActiveTintColor: DT.colors.primary,
        // 視認性改善（2段階目）: textMuted(#9CA3AF)→textSecondary(#6B7280)でも
        // Human実機評価で「まだ背景と同化する」との指摘があったため、黒(textPrimary)には
        // 寄せずcolor.tabInactive(#4F5865、中濃度neutral gray)へ変更。
        // font weight変更・selected背景追加はしない（見やすさだけの最小変更）。
        tabBarInactiveTintColor: color.tabInactive,
        tabBarStyle: {
          backgroundColor: DT.colors.surface,
          borderTopColor: DT.colors.border,
          borderTopWidth: StyleSheet.hairlineWidth,
        },
      }}
      // 商品編集画面で未保存の変更がある間だけ、下タブ移動の前に確認Alertを出す。
      // 編集画面の戻るボタン（headerBackTitle）はこの対象外（タブ切替のみガードする）。
      // 未保存の変更が無い通常のタブ切替時は、切替先タブのスクロールを先頭へ戻す
      // （tabPressはタブバー押下時のみ発火し、タブ内の詳細/編集画面から戻る操作では
      // 発火しないため、そちらのスクロール位置維持には影響しない）。
      screenListeners={({ navigation, route }) => ({
        tabPress: (e) => {
          if (!useUnsavedChangesStore.getState().hasUnsavedChanges) {
            if (route.name === RECORDS_ROUTE) {
              // `navigation.getState()` の中の state は、リンクで開いた直後は key の無い途中の物のまま。丸ごとの state から読む
              const { face, popKey } = recordsFront(container.getRootState(), route.key);
              // 中の Stack は、すぐ上の親（中の Tabs）の tabPress しか聞かない。選んでいる時だけ、一覧へ戻す
              if (navigation.isFocused() && popKey) navigation.dispatch({ ...StackActions.popToTop(), target: popKey });
              triggerTabScrollReset(face);
            } else triggerTabScrollReset(route.name);
            return;
          }
          e.preventDefault();
          // 「破棄して移動」なら下書きを戻してから移る（`lib/discard-confirm.ts`）
          confirmDiscard(t, () => navigation.navigate(route.name));
        },
      })}>
      <Tabs.Screen
        name="index"
        options={{
          ...tabName(t('tabs.camera'), 1),
          tabBarIcon: ({ color }) => (
            <TabIcon color={color} name={{ ios: 'camera', android: 'photo_camera', web: 'photo_camera' }} />
          ),
        }}
      />
      {/*
        専用翻訳ページ。カメラの右隣に置く（旅行中の使用頻度が高い「値段を読む」と「翻訳」を隣接させる）。
        `href: null`でiOS以外はタブを表示しない（Apple TranslationはiOS専用で、
        Android/Webにはnative実体が無いため）。routeは登録されたまま残るのでlinkは壊れない。
        **iOSでは`href`キー自体を渡さないこと。** 現行のexpo-routerは`href !== undefined`で
        分岐したうえで`href == null`を判定しており、`href: undefined`を渡すと将来の実装差で
        iOSのタブまで消えうる。条件付きスプレッドでキーごと落とす。
      */}
      <Tabs.Screen
        name="translation"
        options={{
          ...tabName(t('tabs.translation'), 2),
          tabBarIcon: ({ color }) => (
            // `character.bubble`はSF Symbols 2.2 = iOS 14.5+。
            // deployment targetが16.4（podspecでTranslationをweak link）のため、
            // iOS 17.4+で追加された`translate`は使わない（16.4〜17.3でアイコンが空になる）。
            <TabIcon color={color} name={{ ios: 'character.bubble', android: 'translate', web: 'translate' }} />
          ),
          ...(Platform.OS !== 'ios' ? { href: null } : {}),
        }}
      />
      <Tabs.Screen
        name="converter"
        options={{
          ...tabName(t('tabs.converter'), 3),
          tabBarIcon: ({ color }) => (
            <TabIcon
              color={color}
              name={{ ios: 'arrow.left.arrow.right', android: 'currency_exchange', web: 'currency_exchange' }}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="(records)"
        options={{
          ...tabName(t('tabs.records'), 4),
          tabBarIcon: ({ color }) => (
            <TabIcon color={color} name={{ ios: 'clock', android: 'history', web: 'history' }} />
          ),
        }}
      />
      <Tabs.Screen
        name="trip"
        options={{
          ...tabName(t('tabs.trip'), 5),
          tabBarIcon: ({ color }) => (
            <TabIcon color={color} name={{ ios: 'suitcase', android: 'luggage', web: 'luggage' }} />
          ),
        }}
      />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  // `alignSelf` は、縮める幅をタブの幅にするため
  tabLabel: { fontSize: typography.overline.fontSize, fontWeight: '500', alignSelf: 'stretch' },
});
