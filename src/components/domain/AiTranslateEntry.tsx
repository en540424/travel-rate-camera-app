/**
 * 翻訳タブの「AI 翻訳」の行（UX-02 U9a）。出すのは、公開の門が開いていて AI テキスト翻訳の機能が在る時だけ（門が閉の間は何も描かない）。
 * 語と「準備中」の出し方は、設定に在った行（UX-02 U9b で無くした）と同じ。使える物でも Pro+ の契約（`full`）が無い人には `Pro+` の印を付ける（押した先の画面が案内する）。
 * 端末の翻訳が使えない形にも置く（AI 翻訳は端末の翻訳が無くても使える）。
 */
import { router } from 'expo-router';
import { type StyleProp, View, type ViewStyle } from 'react-native';

import { useFeatureStatusLabel } from '@/components/proplus/plan-compare';
import { SettingRow } from '@/components/ui/SettingRow';
import { SettingSection } from '@/components/ui/SettingSection';
import { useProPlusAccess, useProPlusFeatures } from '@/hooks/use-proplus';
import { useT } from '@/i18n';

export function AiTranslateEntry({ style }: { style?: StyleProp<ViewStyle> }) {
  const access = useProPlusAccess();
  return access === 'hidden' ? null : <AiTranslateRow full={access === 'full'} style={style} />;
}

function AiTranslateRow({ full, style }: { full: boolean; style?: StyleProp<ViewStyle> }) {
  const t = useT();
  const { features, hasVoice } = useProPlusFeatures();
  const statusLabel = useFeatureStatusLabel();
  const feature = features.find((f) => f.key === 'aiText');
  if (!feature) return null;
  const ready = feature.status === 'available';
  return (
    <View style={style}>
      <SettingSection>
        <SettingRow
          label={hasVoice ? t('proplus.compare.aiTranslate') : feature.label}
          wrapLabel
          value={ready ? undefined : statusLabel(feature.status)}
          badge={ready && !full ? 'Pro+' : undefined}
          // `navigate`：続けて速く押しても、AI 翻訳は 2 枚にならない
          onPress={() => router.navigate('/proplus/ai-translate')}
        />
      </SettingSection>
    </View>
  );
}
