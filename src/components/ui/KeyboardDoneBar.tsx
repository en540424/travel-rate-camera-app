/**
 * キーボードの上の「完了」の帯（iOS）。複数行の欄・数字と記号のキーボードには閉じるキーが無いので、入力を終える操作を明示する
 * （2026-12-02 DEV旅レートの実機：AI翻訳・旅行の予定の入力でキーボードを閉じにくかった）。
 * 入力欄に `inputAccessoryViewID={id}` を渡し、画面に1つ `<KeyboardDoneBar id={id} />` を置く。iOS 以外は何も描かない
 * （React Native 本体の `InputAccessoryView`。新しいネイティブのパッケージは使わない）
 */
import { InputAccessoryView, Keyboard, Platform, Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { useT } from '@/i18n';
import { color } from '@/theme/tokens';

export function KeyboardDoneBar({ id }: { id: string }) {
  const t = useT();
  if (Platform.OS !== 'ios') return null;
  return (
    <InputAccessoryView nativeID={id}>
      <View style={styles.bar}>
        <Pressable
          onPress={() => Keyboard.dismiss()}
          accessibilityRole="button"
          accessibilityLabel={t('home.manual.dismissKeyboard')}
          hitSlop={8}
          style={({ pressed }) => [styles.button, pressed && styles.pressed]}>
          <ThemedText style={styles.text}>{t('common.done')}</ThemedText>
        </Pressable>
      </View>
    </InputAccessoryView>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    backgroundColor: color.card,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: color.line,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  button: { paddingHorizontal: 8, paddingVertical: 4 },
  pressed: { opacity: 0.6 },
  text: { fontSize: 16, fontWeight: '700', color: color.primary },
});
