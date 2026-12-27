/**
 * 「現地の言語」の選択の行（GX-09 U8・設計書 §4-5）。多言語の通貨（表の言語が2つ以上）の旅行で、翻訳タブ（旅行の表示の隣）と
 * スマートカメラの層（層の案内の下）に出す。未選択は「現地の言語を選ぶ」・選択済みは「現地の言語：○○」（行く国・地域からの候補は印を足す）。押すと選べる言語の一覧
 * （その旅行の現地の言語の表）を出す。出すかどうか・選べる言語は core（`trip-local-language-core.ts`）が決める。ここは描いて、選んだコードを返すだけ。
 * 保存するのは言語のコードだけ（翻訳の内容は扱わない）。
 */
import { Alert, Pressable, StyleSheet } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { getLanguageDisplayName } from '@/config/translation-language-names';
import { useT } from '@/i18n';
import type { LocalLanguageChoice } from '@/lib/trip-local-language-core';
import { color, radius } from '@/theme/tokens';

export type LocalLanguageRowProps = {
  choice: LocalLanguageChoice;
  onChoose: (code: string) => void;
  /** tab＝翻訳タブの淡いバッジ・camera＝スマートカメラの層（暗い帯の上） */
  variant: 'tab' | 'camera';
};

export function LocalLanguageRow({ choice, onChoose, variant }: LocalLanguageRowProps) {
  const t = useT();
  const label =
    choice.chosen != null
      ? t(choice.fromRegions ? 'translation.localLanguage.fromRegion' : 'translation.localLanguage.current', { language: getLanguageDisplayName(choice.chosen, t) })
      : t('translation.localLanguage.choose');
  function open() {
    Alert.alert(t('translation.localLanguage.title'), undefined, [
      ...choice.choices.map((code) => ({
        text: `${code === choice.chosen ? '✓ ' : ''}${getLanguageDisplayName(code, t)}`,
        onPress: () => onChoose(code),
      })),
      { text: t('common.cancel'), style: 'cancel' as const },
    ]);
  }
  const camera = variant === 'camera';
  return (
    <Pressable
      style={({ pressed }) => [camera ? styles.camera : styles.tab, pressed && styles.pressed]}
      onPress={open}
      // かざす画面の中（枠が overflow: 'hidden'）は広げない
      hitSlop={camera ? undefined : { top: 7, bottom: 7 }}
      accessibilityRole="button"
      accessibilityLabel={label}>
      <ThemedText style={camera ? styles.cameraText : styles.tabText} numberOfLines={choice.fromRegions ? 2 : 1}>
        {label}
      </ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  tab: {
    alignSelf: 'flex-start',
    backgroundColor: color.primarySoft,
    borderRadius: radius.pill,
    paddingVertical: 5,
    paddingHorizontal: 12,
  },
  tabText: { fontSize: 12, fontWeight: '600', color: color.primaryDark },
  camera: {
    alignSelf: 'center',
    backgroundColor: 'rgba(17,32,30,0.82)',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(127,216,204,0.45)',
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  cameraText: { color: '#fff', fontSize: 12, fontWeight: '600', textAlign: 'center' },
  pressed: { opacity: 0.7 },
});
