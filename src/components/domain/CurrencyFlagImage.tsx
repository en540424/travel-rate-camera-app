import { Image, type ImageStyle } from 'expo-image';
import { StyleSheet, Text, View, type StyleProp } from 'react-native';

import type { CurrencyCode } from '@/constants/currencies';
import { FLAG_IMAGES } from '@/constants/flags';

export interface CurrencyFlagImageProps {
  currency: CurrencyCode;
  /** 表示の高さ（px）。widthは元PNGの横縦比に合わせて自動計算する */
  size?: number;
  /** JPY/KRWなど白背景部分が多い国旗向けに、白い背景上でも四角形が分かるよう薄い枠を付ける */
  outlined?: boolean;
  style?: StyleProp<ImageStyle>;
}

/**
 * 通貨ごとの国旗PNG表示。カレンダー画面を含む全画面が共通の画像ソース（`FLAG_IMAGES`）を使う単一の表示コンポーネント。
 * 絵文字国旗（CURRENCIES[code].flag）の置き換え用。
 * 画像の無い通貨（`FLAG_IMAGES` に無い通貨）は、同じ大きさの札に通貨コードの文字を出す
 * （絵文字の旗は端末で見た目が揃わないので使わない。設計書 `design/world-data-architecture-2026-12.md` §2-4）。
 */
export function CurrencyFlagImage({ currency, size = 18, outlined = false, style }: CurrencyFlagImageProps) {
  const width = Math.round(size * 1.5);
  const source = FLAG_IMAGES[currency];
  if (source == null) {
    return (
      <View
        style={[styles.codeBadge, { width, height: size }, outlined && styles.outlined]}
        accessibilityLabel={currency}>
        <Text style={[styles.codeText, { fontSize: Math.max(7, Math.round(size * 0.46)) }]} numberOfLines={1}>
          {currency}
        </Text>
      </View>
    );
  }
  return (
    <Image
      source={source}
      style={[styles.image, { width, height: size }, outlined && styles.outlined, style]}
      contentFit="cover"
    />
  );
}

const styles = StyleSheet.create({
  image: {
    borderRadius: 2,
  },
  outlined: {
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(0,0,0,0.18)',
  },
  codeBadge: {
    borderRadius: 2,
    backgroundColor: '#F3F6F5',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  codeText: {
    fontWeight: '700',
    color: '#4B5C58',
    letterSpacing: 0.2,
  },
});
