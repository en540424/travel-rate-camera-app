import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { LineIcon } from '@/components/ui/LineIcon';
import { CurrencyFlagImage } from '@/components/domain';
import type { CurrencyCode } from '@/constants/currencies';
import { CURRENCIES, CURRENCY_CODES, getCurrencyLabel, isCurrencyCode } from '@/constants/currencies';
import { deliverCurrencyPick, pickerSections, pushRecentCurrency, searchCurrencyCodes } from '@/lib/currency-picker-core';
import { getRecentCurrencies, recordRecentCurrency } from '@/lib/currency-recent';
import { getSourceT, useAppLanguage, useT } from '@/i18n';
import { useSettingsStore } from '@/stores/settings-store';
import { color, radius } from '@/theme/tokens';

/** 地域の名前（表示言語）を返す関数。端末が `Intl.DisplayNames` を持たない・知らない地域は undefined（地域のコードでの検索は効く） */
function regionNameFor(language: string): ((region: string) => string | undefined) | undefined {
  try {
    const names = new Intl.DisplayNames([language], { type: 'region' });
    return (region) => {
      try {
        return names.of(region);
      } catch {
        return undefined;
      }
    };
  } catch {
    return undefined;
  }
}

export default function CurrencySelectScreen() {
  const t = useT();
  const language = useAppLanguage();
  // mode=pick：旅行の作成・編集の画面から開かれた時。選んだ通貨をその画面へ返し、全体の設定の通貨は書き換えない
  // home：「（国内）」を付ける基準通貨（旅行の作成画面が選んでいる基準通貨・旅行の編集画面のその旅行の基準通貨）。
  // home が無い時は 'JPY'。通常のモード（設定の「通貨選択」＝旅行の外で使う現地通貨の選択）もこれで、保存した既定の基準通貨には追従しない
  // （旅行の外の換算先は常に円〈index.tsx〉なので、「（国内）」は円に付ける。今の利用者は今までと同じ）
  // purpose=home：基準通貨を選ぶ画面（N10・設定の「基準通貨」から）。見出しと説明を出す
  const params = useLocalSearchParams<{ mode?: string; current?: string; home?: string; purpose?: string; scope?: string }>();
  const pickMode = params.mode === 'pick';
  const homePurpose = pickMode && params.purpose === 'home';
  const homeParam: CurrencyCode | null = isCurrencyCode(params.home) ? params.home : null;
  const labelHome: CurrencyCode = homeParam ?? 'JPY';
  const globalSelected = useSettingsStore((s) => s.selectedCurrency);
  const setSelected = useSettingsStore((s) => s.setSelectedCurrency);
  const selected: string = pickMode && isCurrencyCode(params.current) ? params.current : globalSelected;
  const [query, setQuery] = useState('');
  const [recent, setRecent] = useState<CurrencyCode[]>([]);

  useEffect(() => {
    let alive = true;
    void getRecentCurrencies().then((list) => {
      if (alive) setRecent(list);
    });
    return () => {
      alive = false;
    };
  }, []);

  const searching = query.trim() !== '';
  const sections = useMemo(() => pickerSections(recent), [recent]);
  const results = useMemo(() => {
    // コード・英語の正式名・表示言語の名前・日本語の名前・地域のどれでも当たる
    return searchCurrencyCodes(CURRENCY_CODES, query, { translators: [t, getSourceT()], regionName: regionNameFor(language) });
  }, [query, t, language]);

  function pick(code: CurrencyCode) {
    let used = true;
    if (pickMode) {
      // 受け取り口が無く渡せなかった（false）時は、何も選ばれていないので「最近使った通貨」に記録しない
      used = deliverCurrencyPick(code);
    } else {
      setSelected(code);
    }
    if (used) {
      setRecent((prev) => pushRecentCurrency(prev, code));
      void recordRecentCurrency(code);
    }
    router.back();
  }

  function renderRows(codes: readonly CurrencyCode[]) {
    return codes.map((code, i) => {
      const c = CURRENCIES[code];
      const isSel = selected === code;
      return (
        <View key={code}>
          {i > 0 && <View style={styles.sep} />}
          <Pressable onPress={() => pick(code)} accessibilityRole="button" style={({ pressed }) => [styles.row, pressed && styles.pressed]} accessibilityState={{ selected: isSel }}>
            <View style={styles.flagBox}>
              <CurrencyFlagImage currency={code} size={22} outlined />
            </View>
            <View style={styles.rowText}>
              <ThemedText style={styles.code}>{code}</ThemedText>
              <ThemedText style={styles.nameJa}>{getCurrencyLabel(code, labelHome, t)}</ThemedText>
            </View>
            <ThemedText style={styles.symbol}>{c.symbol}</ThemedText>
            {isSel && <ThemedText style={styles.check}>✓</ThemedText>}
          </Pressable>
        </View>
      );
    });
  }

  return (
    <View style={styles.screen}>
      {homePurpose && <Stack.Screen options={{ title: t('homeCurrency.picker.title') }} />}
      {homePurpose && <ThemedText style={styles.homeHint}>{t(params.scope === 'trip' ? 'homeCurrency.picker.hint.trip' : 'homeCurrency.picker.hint')}</ThemedText>}
      <View style={styles.searchWrap}>
        <View style={styles.searchBox}>
          <TextInput
            style={styles.search}
            value={query}
            accessibilityLabel={t('currencySelect.search.placeholder')}
            onChangeText={setQuery}
            placeholder={t('currencySelect.search.placeholder')}
            placeholderTextColor={color.faint2}
            autoCapitalize="characters"
            autoCorrect={false}
          />
          <View style={styles.searchIcon} pointerEvents="none">
            <LineIcon name={{ ios: 'magnifyingglass', android: 'search', web: 'search' }} color={color.faint2} size={16} />
          </View>
        </View>
      </View>
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        {searching ? (
          <>
            <ThemedText style={styles.sectionLabel}>{t('currencySelect.section.results')}</ThemedText>
            <View style={styles.card}>
              {renderRows(results)}
              {results.length === 0 && <ThemedText style={styles.noResult}>{t('currencySelect.noResult')}</ThemedText>}
            </View>
          </>
        ) : (
          <>
            {sections.recent.length > 0 && (
              <>
                <ThemedText style={styles.sectionLabel}>{t('currency.section.recent')}</ThemedText>
                <View style={styles.card}>{renderRows(sections.recent)}</View>
              </>
            )}
            <ThemedText style={styles.sectionLabel}>{t('currencySelect.section.popular')}</ThemedText>
            <View style={styles.card}>{renderRows(sections.popular)}</View>
            <ThemedText style={styles.sectionLabel}>{t('currency.section.all')}</ThemedText>
            <View style={styles.card}>{renderRows(sections.all)}</View>
          </>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bgScreen },
  homeHint: { fontSize: 12.5, fontWeight: '500', color: color.muted, lineHeight: 19, paddingHorizontal: 22, paddingTop: 14, maxWidth: 480, width: '100%', alignSelf: 'center' },
  searchWrap: { paddingHorizontal: 18, paddingTop: 14, paddingBottom: 8 },
  searchBox: { justifyContent: 'center' },
  searchIcon: { position: 'absolute', left: 14, top: 0, bottom: 0, justifyContent: 'center' },
  search: {
    backgroundColor: color.card,
    borderRadius: radius.chip,
    borderWidth: 1.5,
    borderColor: color.inputBorder,
    paddingLeft: 38,
    paddingRight: 14,
    paddingVertical: 12,
    fontSize: 15,
    color: color.text,
  },
  scroll: { paddingHorizontal: 18, paddingBottom: 60, gap: 8, maxWidth: 480, width: '100%', alignSelf: 'center' },
  sectionLabel: { fontSize: 12, fontWeight: '700', color: color.muted, paddingHorizontal: 4 },
  card: {
    backgroundColor: color.card,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: color.line,
    overflow: 'hidden',
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 13, paddingHorizontal: 14 },
  pressed: { backgroundColor: color.line3 },
  flagBox: { width: 36, height: 36, borderRadius: radius.chip, backgroundColor: color.bg, alignItems: 'center', justifyContent: 'center' },
  rowText: { flex: 1 },
  code: { fontSize: 15, fontWeight: '700', color: color.text },
  nameJa: { fontSize: 12, fontWeight: '500', color: color.muted },
  symbol: { fontSize: 15, fontWeight: '600', color: color.faint2 },
  check: { fontSize: 18, fontWeight: '800', color: color.primary, marginLeft: 4 },
  sep: { height: StyleSheet.hairlineWidth, backgroundColor: color.line2, marginLeft: 62 },
  noResult: { fontSize: 13, fontWeight: '500', color: color.muted, textAlign: 'center', paddingVertical: 20 },
});
