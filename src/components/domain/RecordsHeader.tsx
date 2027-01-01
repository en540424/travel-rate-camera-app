/**
 * 記録タブの 3 つの面（履歴・カレンダー・分析）の一番上（UX-02 U5）。題「記録」と右上の歯車、面を替える 3 つの区切り。
 * 読み直しの回数を変えないため、旅行や記録の hook は呼ばない。見た目は履歴の候補等の区切りと同じ値。
 */
import { useNavigation } from 'expo-router';
import { TabActions } from 'expo-router/react-navigation';
import { StyleSheet, TouchableOpacity, useWindowDimensions, View } from 'react-native';

import { ProPlusSearchButton } from '@/components/domain/ProPlusSearchButton';
import { SettingsGearButton } from '@/components/domain/SettingsGearButton';
import { TripTag } from '@/components/domain/TripTag';
import { ThemedText } from '@/components/themed-text';
import { type MessageKey, useT } from '@/i18n';
import { color, radius, shadow } from '@/theme/tokens';
import type { RecordsFace } from '@/utils/records-tab-core';
import { triggerTabScrollReset } from '@/utils/tab-scroll-reset';

const FACES: { face: RecordsFace; labelKey: MessageKey }[] = [
  { face: 'history', labelKey: 'history.title' },
  { face: 'calendar', labelKey: 'calendar.backTitle' },
  { face: 'analytics', labelKey: 'analytics.title' },
];

/** 題と 2 つのボタンの間に旅行名が入らなくなる境（文字の大きさ・画面の幅）。この時は札を題の下の行へ置く */
const TAG_BELOW_FONT_SCALE = 1.2;
const TAG_BELOW_WIDTH = 360;

export function RecordsHeader({ face }: { face: RecordsFace }) {
  const t = useT();
  const navigation = useNavigation();
  const { width, fontScale } = useWindowDimensions();
  const tagBelow = width < TAG_BELOW_WIDTH || fontScale >= TAG_BELOW_FONT_SCALE;

  // 同じ面は先頭へ戻すだけ。違う面は、行き先を先頭にしてから替える（別の下タブを押した時と同じ）。
  // `router.navigate` は使わない（引数の `screen` が付いて、行き先で開いていた詳細が崩れる）
  function press(next: RecordsFace) {
    triggerTabScrollReset(next);
    if (next !== face) navigation.dispatch(TabActions.jumpTo(next));
  }

  return (
    <View style={styles.block}>
      <View style={styles.titleRow}>
        <ThemedText style={styles.title} accessibilityRole="header">
          {t('tabs.records')}
        </ThemedText>
        <View style={styles.tripTagSlot}>
          {!tagBelow && <TripTag />}
        </View>
        <ProPlusSearchButton />
        <SettingsGearButton />
      </View>
      {/* 旅行が無い時は何も描かないので、包む View を置かない（`gap` が 1 つ余分に付く） */}
      {tagBelow && <TripTag maxWidth="100%" />}
      <View style={styles.segment} accessibilityRole="tablist">
        {FACES.map((item) => {
          const active = item.face === face;
          return (
            <TouchableOpacity
              key={item.face}
              style={[styles.segmentBtn, active && styles.segmentBtnActive]}
              onPress={() => press(item.face)}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              hitSlop={{ top: 3, bottom: 3 }}
              activeOpacity={0.8}>
              <ThemedText
                style={[styles.segmentText, active && styles.segmentTextActive]}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.8}>
                {t(item.labelKey)}
              </ThemedText>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  block: { gap: 10 },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: {
    flexShrink: 1,
    fontSize: 23,
    fontWeight: '700',
    color: color.text,
    letterSpacing: -0.5,
    lineHeight: 29,
  },
  // 幅の残りだけを使う（題より先に、札の方が縮んで「…」になる）
  tripTagSlot: { flex: 1, minWidth: 0, flexDirection: 'row', justifyContent: 'flex-end', overflow: 'hidden', marginHorizontal: 6 },
  segment: {
    flexDirection: 'row',
    backgroundColor: color.line2,
    borderRadius: radius.chip,
    padding: 3,
    gap: 3,
  },
  segmentBtn: {
    flex: 1,
    paddingVertical: 8,
    alignItems: 'center',
    borderRadius: 8,
  },
  segmentBtnActive: {
    backgroundColor: color.card,
    ...shadow.card,
  },
  segmentText: { fontSize: 12.5, fontWeight: '600', color: color.muted },
  segmentTextActive: { color: color.text, fontWeight: '700' },
});
