import { StyleSheet, type StyleProp, type TextStyle } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { type TypedTranslator, useT } from '@/i18n';
import { color } from '@/theme/tokens';
import { ambiguousExample, type NumberInputResult } from '@/utils/decimal-input';

/**
 * 数値入力の検証エラーの文（Human 決定 H-GX10・2026-11-30）。空欄と「レートが0」は今までどおり文を出さない
 * （保存ボタンが押せないだけ）。それ以外の読めない入力は、なぜ読めないかを1文で出す
 */
export function numberInputErrorMessage(result: NumberInputResult, text: string, t: TypedTranslator): string | null {
  if (result.ok) return null;
  switch (result.error) {
    case 'ambiguous':
      return t('numberInput.error.ambiguous', { example: ambiguousExample(text) });
    case 'invalid':
      return t('numberInput.error.invalid');
    case 'negative':
      return t('numberInput.error.negative');
    case 'tooPrecise':
      return t('numberInput.error.tooPrecise');
    default:
      return null;
  }
}

/** 入力欄の下の1行（読めない入力の時だけ出る） */
export function NumberInputError({
  result,
  text,
  style,
}: {
  result: NumberInputResult;
  text: string;
  style?: StyleProp<TextStyle>;
}) {
  const t = useT();
  const message = numberInputErrorMessage(result, text, t);
  if (message == null) return null;
  return <ThemedText style={[styles.error, style]}>{message}</ThemedText>;
}

const styles = StyleSheet.create({
  error: { fontSize: 12, lineHeight: 17, fontWeight: '600', color: color.danger, marginTop: 6 },
});
