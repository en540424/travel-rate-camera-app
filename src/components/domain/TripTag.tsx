import { StyleSheet, View, type DimensionValue } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { tripColorOf } from '@/config/trip-colors';
import { useT } from '@/i18n';
import { useTripStore } from '@/stores/trip-store';
import { onTripBase, radius, tripPalette } from '@/theme/tokens';

export interface TripTagProps {
  /** 省略すると使用中の旅行。`null` は何も描かない */
  trip?: { id: number; name: string; color?: string | null } | null;
  maxWidth?: DimensionValue;
  /** 旅行名の代わりに出す文（旅行名を含む物）。読み上げもこの文になる */
  label?: string;
  /** 省略せず、入らない名前を折り返す（中身の欄で使う。既定は 1 行） */
  wrap?: boolean;
}

/** 今の旅行の札。読み込みは呼ばず、store に在る旅行を映すだけ（`RecordsHeader` に置くため） */
export function TripTag({ trip, maxWidth = 160, label, wrap = false }: TripTagProps) {
  const t = useT();
  const active = useTripStore((s) => s.activeTrip);
  const shown = trip === undefined ? active : trip;
  if (shown == null) return null;
  return (
    <View
      style={[styles.tag, { maxWidth, backgroundColor: tripPalette[tripColorOf(shown)].base }, wrap && styles.tagWrap]}
      accessible
      accessibilityRole="text"
      accessibilityLabel={label ?? `${t('settings.currentTrip.label')} ${shown.name}`}>
      <ThemedText style={styles.text} numberOfLines={wrap ? undefined : 1}>
        {label ?? shown.name}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  // 縦に並べた所でも、旅行名の長さの分だけの幅にする
  tag: { alignSelf: 'flex-start', flexShrink: 1, paddingHorizontal: 10, paddingVertical: 4, borderRadius: radius.pill },
  // 2 行以上で、字が丸い角に掛からない丸み
  tagWrap: { borderRadius: radius.chip },
  text: { fontSize: 12.5, lineHeight: 18, fontWeight: '700', color: onTripBase.text },
});
