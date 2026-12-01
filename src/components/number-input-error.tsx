import { StyleSheet, type StyleProp, type TextStyle } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { type TypedTranslator, useT } from '@/i18n';
import { color } from '@/theme/tokens';
import { ambiguousExample, type NumberInputResult } from '@/utils/decimal-input';

/**
 * 数値入力の検証エラーの文（Human 決定 H-GX10・2026-11-30）。空欄と「レートが0」は今までどおり文を出さない
 * （保存ボタンが押せないだけ）。それ以外の読めない入力は、なぜ読めないかを1文で出す
 */
export function numberInputErrorMessage(
  result: NumberInputResult,
  text: string,
  t: TypedTranslator,
  /** 整数だけの欄（円・ウォン等の金額・予算）。曖昧な時に「小数なら」の例を出さない（ui 審査 S1） */
  integerOnly = false,
): string | null {
  if (result.ok) return null;
  switch (result.error) {
    case 'ambiguous':
      return integerOnly
        ? t('numberInput.error.ambiguousInteger')
        : t('numberInput.error.ambiguous', { example: ambiguousExample(text) });
    case 'invalid':
      return t('numberInput.error.invalid');
    case 'negative':
      return t('numberInput.error.negative');
    case 'tooPrecise':
      return t('numberInput.error.tooPrecise');
    case 'tooManyDecimals':
      // 入れる通貨の桁（円・ウォン・台湾ドルは 0 桁）。2026-12-02 の実機の不整合（12.345 USD）の修正
      return (result.maxFractionDigits ?? 0) === 0
        ? t('numberInput.error.noDecimals')
        : t('numberInput.error.tooManyDecimals', { digits: result.maxFractionDigits ?? 0 });
    default:
      return null;
  }
}

/** 読めない入力か（空欄・レートの 0 は含まない。文を出す時だけ true） */
export function hasNumberInputError(result: NumberInputResult): boolean {
  return !result.ok && result.error !== 'empty' && result.error !== 'nonPositive';
}

/** 入力欄の下の1行（読めない入力の時だけ出る） */
export function NumberInputError({
  result,
  text,
  integerOnly = false,
  style,
}: {
  result: NumberInputResult;
  text: string;
  integerOnly?: boolean;
  style?: StyleProp<TextStyle>;
}) {
  const t = useT();
  const message = numberInputErrorMessage(result, text, t, integerOnly);
  if (message == null) return null;
  return <ThemedText style={[styles.error, style]}>{message}</ThemedText>;
}

const styles = StyleSheet.create({
  error: { fontSize: 12, lineHeight: 17, fontWeight: '500', color: color.danger, marginTop: 6 },
});
