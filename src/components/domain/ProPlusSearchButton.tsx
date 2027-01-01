/**
 * 右上の虫眼鏡（UX-02 U9a）：横断検索（`/proplus/search`）の入口。歯車の左に置く（記録の 3 つの面の `RecordsHeader` と旅行タブ）。
 * 出すのは、Pro+ の人と、契約が切れて見るだけの人（`full`・`read_only`。検索の画面は見るだけでも使える）。それ以外と、公開の門が閉の間は何も描かない。
 * 権利の判定はこの部品の中だけで呼ぶ（置く側の描き直し・読み直しを増やさない）。Pro+ の保存は読みに行かない。
 */
import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { type StyleProp, StyleSheet, TouchableOpacity, type ViewStyle } from 'react-native';

import { useProPlusAccess } from '@/hooks/use-proplus';
import { useT } from '@/i18n';
import { canViewProPlusData } from '@/lib/proplus/proplus-access-core';
import { color } from '@/theme/tokens';

export function ProPlusSearchButton({ tint = color.text, boxStyle }: { tint?: string; boxStyle?: StyleProp<ViewStyle> } = {}) {
  const t = useT();
  const access = useProPlusAccess();
  if (!canViewProPlusData(access)) return null;
  return (
    <TouchableOpacity
      style={boxStyle === undefined ? styles.button : [styles.button, boxStyle]}
      // `navigate`：続けて速く押しても、検索は 2 枚にならない
      onPress={() => router.navigate('/proplus/search')}
      accessibilityRole="button"
      accessibilityLabel={t('proplus.search.title')}
      activeOpacity={0.6}>
      <SymbolView name={{ ios: 'magnifyingglass', android: 'search', web: 'search' }} tintColor={tint} size={24} />
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  // `marginLeft: 'auto'`：題の行は両端寄せなので、歯車の側へ寄せる
  button: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginLeft: 'auto' },
});
