/**
 * 地図の代替表示（Web と、nativeの地図が読めない環境）。react-native-mapsはWebに対応しないため、ここでは読み込まない。
 * 一覧・外部地図アプリでの経路案内は地図が無くても使える。
 *
 * ■ プラットフォームの拡張子を持たないファイル名にしている理由（PP-Q1・2026-12-01）
 *   以前は `map-canvas.native.tsx` が `./map-canvas` から代替表示を import していた。iOS の Metro は
 *   `.ios.tsx` → `.native.tsx` → `.tsx` の順に解決するので、それは自分自身になり、地図が読めない時に
 *   `MapCanvas` が自分を描き続ける（スタック溢れ）。代替表示はこの共通のファイルから import する
 */
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { useT } from '@/i18n';
import { color } from '@/theme/tokens';

import type { MapCanvasProps } from './map-canvas.types';

export function MapCanvasFallback({ pins, height = 160 }: MapCanvasProps) {
  const t = useT();
  return (
    <View style={[styles.box, { height }]}>
      <ThemedText style={styles.text}>{t('proplus.map.canvas.unavailable', { count: pins.length })}</ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { borderRadius: 16, backgroundColor: color.primarySoft, alignItems: 'center', justifyContent: 'center', padding: 16 },
  text: { color: color.body, fontSize: 13, textAlign: 'center' },
});
