import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { useT } from '@/i18n';
import { color, radius } from '@/theme/tokens';

/**
 * 記録の追加（H-X25 5-B・B6）の Web 版：使えない案内だけ（H-X25 D8：この画面はアプリ〈iOS・Android〉専用）。
 * 本体（`trip-record-add.tsx`）は expo-sqlite・写真の選択・端末のファイルを使うので、Web の bundle に入れない
 * （Metro は Web で `.web.tsx` を先に読む。経路は両方に同じ名前で存在する＝ディープリンクが壊れない）。DB・旅行・設定へは何も触れない。
 */
export default function TripRecordAddWebScreen() {
  const t = useT();
  return (
    <View style={styles.screen}>
      <ThemedText style={styles.text}>{t('tripRecordAdd.web.unsupported')}</ThemedText>
      <Pressable onPress={() => router.back()} style={styles.btn}>
        <ThemedText style={styles.btnText}>{t('common.back')}</ThemedText>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bgScreen, alignItems: 'center', justifyContent: 'center', gap: 16, padding: 24 },
  text: { fontSize: 15, fontWeight: '600', color: color.muted, textAlign: 'center', lineHeight: 22 },
  btn: { paddingHorizontal: 20, paddingVertical: 10, borderRadius: radius.button, borderWidth: 1.5, borderColor: color.inputBorder },
  btnText: { fontSize: 15, fontWeight: '700', color: color.body },
});
