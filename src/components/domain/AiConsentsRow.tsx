/**
 * 設定の「AIの同意」の行（H-X87）。どれかに同意している人（記録を読めない時を含む）か、AI の機能が開いている人に出す。
 * 契約が切れた人も、同意が残っていれば取り消せる。Web では出さない。
 * **出すかは呼ぶ側（設定の画面）が `useAiConsentsRowVisible` で決める**（`SettingSection` は子の数で区切り線を引くので、中で null を返すと線が残る）
 */
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Platform } from 'react-native';

import { SettingRow } from '@/components/ui';
import { ASSIST_GATE_OPEN } from '@/config/assist-gate';
import { DEV_PRO_PLUS_PREVIEW, PRO_PLUS_QA, SHOW_ITINERARY_IMPORT } from '@/config/feature-flags';
import { useProPlusAccess, useProPlusFeatures } from '@/hooks/use-proplus';
import { useT } from '@/i18n';
import { AI_CONSENT_KINDS, readAiConsentStates, type AiConsentKind } from '@/lib/ai/ai-consents';
import { settingIconColor } from '@/theme/tokens';

/** 機能の入口が開いている同意（記録が無い物は、これが真の物だけを画面に並べる） */
export function useAiConsentEntrances(): Record<AiConsentKind, boolean> {
  const full = useProPlusAccess() === 'full';
  const { hasAi } = useProPlusFeatures();
  return { translate: full && hasAi, assistant: full && ASSIST_GATE_OPEN, itinerary: full && (SHOW_ITINERARY_IMPORT || DEV_PRO_PLUS_PREVIEW || PRO_PLUS_QA) };
}

export function useAiConsentsRowVisible(): boolean {
  const open = useAiConsentEntrances();
  const [recorded, setRecorded] = useState(false);
  useFocusEffect(useCallback(() => {
    let alive = true;
    void readAiConsentStates().then((s) => { if (alive) setRecorded(AI_CONSENT_KINDS.some((k) => s[k] !== 'none')); });
    return () => { alive = false; };
  }, []));
  return Platform.OS !== 'web' && (recorded || AI_CONSENT_KINDS.some((k) => open[k]));
}

export function AiConsentsRow() {
  const t = useT();
  return <SettingRow label={t('aiConsents.title')} onPress={() => router.push('/ai-consents')} icon={{ name: { ios: 'hand.raised', android: 'front_hand', web: 'front_hand' }, background: settingIconColor.consent }} />;
}
