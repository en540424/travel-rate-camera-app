/**
 * 設定（下タブの外の画面・UX-02 U7a）。開くのは記録・旅行の右上の歯車。旅行のカード・旅行管理・レート設定・為替の行は「旅行」タブに在る。
 */
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { SettingRow, SettingSection } from '@/components/ui';
import { AiConsentsRow, useAiConsentsRowVisible } from '@/components/domain/AiConsentsRow';
import { CurrentPlanCard } from '@/components/domain/CurrentPlanCard';
import { DevPlanSection } from '@/components/domain/DevPlanSection';
import { LanguagePreviewSection } from '@/components/domain/LanguagePreviewSection';
import { SHOW_PRO } from '@/config/feature-flags';
import { useProPlusAccess, useProPlusDataDelete } from '@/hooks/use-proplus';
import { useHistory } from '@/hooks/use-history';
import { useTrips } from '@/hooks/use-trips';
import { requestCurrencyPick } from '@/lib/currency-picker-core';
import { loadDefaultHome } from '@/lib/home-currency-default-load';
import { saveHomeCurrency } from '@/lib/home-currency-default';
import { defaultHomeAfterSave, type DefaultHome } from '@/lib/home-currency-default-core';
import { useSettingsStore } from '@/stores/settings-store';
import { color, settingIconColor } from '@/theme/tokens';
import { useT } from '@/i18n';
import { EMPTY_BUDGET_TOTALS } from '@/utils/budget-core';

export default function SettingsScreen() {
  const proPlusAccess = useProPlusAccess();
  const proPlusDelete = useProPlusDataDelete();
  const { selectedCurrency } = useSettingsStore();
  // `useTrips()` は基準通貨の初期値（`hasAnyTripData`）、`useHistory()` はデータ管理の件数に使う
  const { hasAnyTripData } = useTrips();
  const t = useT();
  const showAiConsents = useAiConsentsRowVisible();
  // 合計が始めの値のままの間は読めていない（件数の 0 を「0 件」と出さない）
  const { totalCount, budgetTotals } = useHistory();
  const countLoaded = budgetTotals !== EMPTY_BUDGET_TOTALS;

  // 新しい旅行の既定の基準通貨（W-05・設計書 §3-1）。変えても今ある旅行の基準通貨は変わらない（次に作る旅行だけ）
  const [defaultHome, setDefaultHome] = useState<DefaultHome | null>(null);
  const cancelHomePickRef = useRef<(() => void) | null>(null);
  useFocusEffect(
    useCallback(() => {
      let alive = true;
      loadDefaultHome(hasAnyTripData)
        .then((h) => {
          if (alive) setDefaultHome(h);
        })
        .catch(() => {});
      return () => {
        alive = false;
      };
    }, [hasAnyTripData]),
  );
  useEffect(() => () => cancelHomePickRef.current?.(), []);
  /** 基準通貨を選ぶ画面（N10）を開く。選んだ通貨は既定として保存する（利用者が選んだ時だけ書く） */
  function openHomePicker() {
    cancelHomePickRef.current?.();
    cancelHomePickRef.current = requestCurrencyPick((code) => {
      void saveHomeCurrency(code).then((saved) => {
        // 保存できた時だけ選んだ通貨を出す（失敗した時は今の表示のまま・成功に見せない）
        setDefaultHome((cur) => defaultHomeAfterSave(saved, code, cur));
      });
    });
    const current = defaultHome?.home;
    router.push({
      pathname: '/currency-select',
      params: current != null ? { mode: 'pick', purpose: 'home', current, home: current } : { mode: 'pick', purpose: 'home' },
    });
  }

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        {/* 現在のプラン（無料/Pro）。設定の一番上。無料/Proとも同じ場所・単一表示。 */}
        {SHOW_PRO && <CurrentPlanCard />}

        {/* 通貨 */}
        <View style={styles.group}>
          <SettingSection title={t('trip.form.currency.label')} iconRows>
            <SettingRow
              label={t('homeCurrency.label')}
              value={defaultHome == null ? undefined : (defaultHome.home ?? t('tripCreated.unset'))}
              onPress={openHomePicker}
              icon={{ name: { ios: 'banknote', android: 'payments', web: 'payments' }, background: settingIconColor.currency }}
            />
            <SettingRow
              label={t('settings.row.currencySelect')}
              value={selectedCurrency}
              onPress={() => router.push('/currency-select')}
              icon={{ name: { ios: 'dollarsign.circle', android: 'attach_money', web: 'attach_money' }, background: settingIconColor.currency }}
            />
          </SettingSection>
          <ThemedText style={styles.groupCaption}>
            {t('settings.currency.caption')}
          </ThemedText>
        </View>

        {/* データ */}
        <SettingSection title={t('settings.section.data')} iconRows>
          <SettingRow
            label={t('settings.row.dataManagement')}
            wrapLabel
            value={countLoaded ? t('settings.row.savedCount', { count: totalCount }) : undefined}
            onPress={() => router.push('/data-management')}
            icon={{ name: { ios: 'externaldrive', android: 'storage', web: 'storage' }, background: settingIconColor.data }}
          />
          {/* AI の同意の取り消し（H-X87）。同意が残っている人か AI の機能が開いている人にだけ出る */}
          {showAiConsents && <AiConsentsRow />}
          {/* Pro+ のデータの削除。公開の門が開で、消せる物が在る時（見るだけ・期限切れの人も） */}
          {proPlusAccess !== 'hidden' && proPlusDelete.visible && <SettingRow label={t('proplus.dataDelete.row')} onPress={proPlusDelete.run} icon={{ name: { ios: 'trash', android: 'delete', web: 'delete' }, background: settingIconColor.plan }} />}
        </SettingSection>

        {/* サポート */}
        <SettingSection title={t('settings.section.support')} iconRows>
          <SettingRow label={t('settings.row.help')} onPress={() => router.push('/help')} icon={{ name: { ios: 'questionmark.circle', android: 'help', web: 'help' }, background: settingIconColor.help }} />
        </SettingSection>

        {/* 表示言語（GX-02）：多言語を出す iPhone は「iOS の設定を開く」、開発と Web はアプリ内の切り替え。多言語を出さない間の本番は何も出さない */}
        <LanguagePreviewSection />

        {/* アプリ情報 */}
        <SettingSection title={t('settings.section.appInfo')} iconRows>
          <SettingRow label={t('settings.row.about')} onPress={() => router.push('/app-info')} icon={{ name: { ios: 'info.circle', android: 'info', web: 'info' }, background: settingIconColor.about }} />
        </SettingSection>

        {/* [検証] 開発用。本番ユーザーには一切表示しない（__DEV__ビルドのみ）。
            Apple Translation Frameworkの実機PoC画面への入口。本番のOCR・保存処理とは無関係。 */}
        {__DEV__ && (
          <SettingSection title="開発用" iconRows>
            <SettingRow label="翻訳PoC（開発用）" onPress={() => router.push('/translation-poc')} icon={{ name: { ios: 'hammer', android: 'build', web: 'build' }, background: settingIconColor.about }} />
          </SettingSection>
        )}

        {/* DEV版のプランの切り替え（DEV旅レートの開発の Build だけ。それ以外では何も描かない・2026-12-02） */}
        <DevPlanSection />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bgScreen },
  scroll: {
    paddingHorizontal: 18,
    paddingTop: 8,
    paddingBottom: 96,
    gap: 18,
    maxWidth: 480,
    width: '100%',
    alignSelf: 'center',
  },

  // ── セクションのまとまり（見出し／カード／補足文を1ブロックとして扱う） ──
  group: { gap: 8 },
  groupCaption: {
    fontSize: 12,
    fontWeight: '500',
    color: color.muted,
    lineHeight: 17,
    paddingHorizontal: 4,
  },
});
