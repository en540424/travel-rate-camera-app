import { StyleSheet, type StyleProp, type TextStyle } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { useAnnounce } from '@/hooks/use-announce';
import { type TypedTranslator, useT } from '@/i18n';
import { color } from '@/theme/tokens';
import type { NumberInputResult } from '@/utils/decimal-input';

/**
 * 数値入力の検証エラーの文（Human 決定 H-GX10・2026-11-30）。空欄と「レートが0」は今までどおり文を出さない
 * （保存ボタンが押せないだけ）。それ以外の読めない入力は、なぜ読めないかを1文で出す。
 *
 * GX-18 G1 commit A（決め D16・設計書 §2-3-2）：桁区切りの形の入力は、読める2通り（`result.readings`）を出して
 * 直し方が分かる文にする。2通りの目に見える形は `readings.decimal` の有無で分かれる（整数だけの欄の判定は要らない）
 */
export function numberInputErrorMessage(
  result: NumberInputResult,
  t: TypedTranslator,
  /** 整数だけの欄（円・ウォン等の金額・予算）。小数の読み（`{decimal}`）を勧めない（予算欄の `1,980` に「1.98」を勧めない） */
  integerOnly = false,
): string | null {
  if (result.ok) return null;
  const readings = result.readings;
  switch (result.error) {
    case 'ambiguous':
      // 曖昧は桁区切りの形の時だけ起きる（`readings` は必ず付く）。付いていない時は読めない入力と同じ文にする
      if (readings == null) return t('numberInput.error.invalid');
      return readings.decimal == null || integerOnly
        ? t('numberInput.error.ambiguousInteger', { integer: readings.integer })
        : t('numberInput.error.ambiguous', { integer: readings.integer, decimal: readings.decimal });
    case 'invalid':
      return t('numberInput.error.invalid');
    case 'separatorMismatch':
      // GX-18 G2：貼り付けた書式の小数点・桁区切りが、この欄（端末）の小数点と合わない。この欄が小数点として読む記号を伝える
      return t('numberInput.error.separatorMismatch', { decimal: result.decimalSeparator ?? '.' });
    case 'negative':
      return t('numberInput.error.negative');
    case 'tooPrecise':
      return t('numberInput.error.tooPrecise');
    case 'tooManyDecimals': {
      // 入れる通貨の桁（円・ウォン・台湾ドルは 0 桁）。2026-12-02 の実機の不整合（12.345 USD）の修正
      const message =
        (result.maxFractionDigits ?? 0) === 0
          ? t('numberInput.error.noDecimals')
          : t('numberInput.error.tooManyDecimals', { digits: result.maxFractionDigits ?? 0 });
      // 桁区切りの形（`1.234`）の時は、桁区切りのつもりだった場合の直し方を続ける（改行で分ける：言語ごとの句点の違いを避ける）
      return readings == null ? message : `${message}
${t('numberInput.error.groupingHint', { integer: readings.integer })}`;
    }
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
  integerOnly = false,
  style,
}: {
  result: NumberInputResult;
  /** 使わない（文は `result.readings` で決まる）。呼び手の書き換えを避けるため型に残す */
  text?: string;
  /** 整数だけの欄。小数の読みを勧めない */
  integerOnly?: boolean;
  style?: StyleProp<TextStyle>;
}) {
  const t = useT();
  const message = numberInputErrorMessage(result, t, integerOnly);
  useAnnounce(message, { onAppear: true });
  if (message == null) return null;
  return <ThemedText style={[styles.error, style]}>{message}</ThemedText>;
}

const styles = StyleSheet.create({
  error: { fontSize: 12, lineHeight: 17, fontWeight: '500', color: color.danger, marginTop: 6 },
});
