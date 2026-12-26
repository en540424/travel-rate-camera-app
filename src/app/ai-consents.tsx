/**
 * AI の同意を確かめて取り消す画面（H-X87）。設定の「AIの同意」から開く。同意はここでは書かない（同意は各機能の画面で取る）。
 * 作りは為替の設定の画面（`fx-settings.tsx`）に合わせる
 */
import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { useAiConsentEntrances } from '@/components/domain/AiConsentsRow';
import { ThemedText } from '@/components/themed-text';
import { useProPlusFeatures } from '@/hooks/use-proplus';
import { useT } from '@/i18n';
import { AI_CONSENT_KINDS, readAiConsentStates, revokeAiConsent, type AiConsentKind, type AiConsentState, type AiConsentStates } from '@/lib/ai/ai-consents';
import { color, radius } from '@/theme/tokens';

const NAME_KEYS = { translate: 'proplus.compare.aiTranslate', assistant: 'proplus.assist.title', itinerary: 'aiConsents.itinerary' } as const satisfies Record<AiConsentKind, string>;
const STATE_KEYS = { given: 'aiConsents.state.given', none: 'aiConsents.state.none', unknown: 'aiConsents.state.unknown' } as const satisfies Record<AiConsentState, string>;

export default function AiConsentsScreen() {
  const t = useT();
  const open = useAiConsentEntrances();
  // 翻訳の行の名前は、翻訳の画面の題と同じ分け方（`app/proplus/_layout.tsx`）
  const { hasVoice } = useProPlusFeatures();
  const nameKeys = { ...NAME_KEYS, translate: hasVoice ? NAME_KEYS.translate : 'proplus.feature.aiText.title' } as const;
  const [states, setStates] = useState<AiConsentStates | null>(null);
  // 開いてから 1 度でも記録が在った物。取り消した後も「同意していません」で並べたままにする（最後の 1 つを取り消した時に画面が空にならない）
  const [listed, setListed] = useState<readonly AiConsentKind[]>([]);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);

  useFocusEffect(useCallback(() => {
    let alive = true;
    void readAiConsentStates().then((s) => {
      if (!alive) return;
      setStates(s);
      setListed((before) => AI_CONSENT_KINDS.filter((k) => before.includes(k) || s[k] !== 'none'));
    });
    return () => { alive = false; };
  }, []));

  async function revoke(kind: AiConsentKind) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    const removed = await revokeAiConsent(kind);
    setStates(await readAiConsentStates());
    busyRef.current = false;
    setBusy(false);
    if (!removed) Alert.alert(t('aiConsents.failed.title'), t('aiConsents.failed.body'));
  }

  function confirm(kind: AiConsentKind) {
    Alert.alert(t('aiConsents.confirm.title'), t('aiConsents.confirm.body', { name: t(nameKeys[kind]) }), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('fx.settings.revoke'), style: 'destructive', onPress: () => { void revoke(kind); } },
    ]);
  }

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.scroll}>
        {states !== null && AI_CONSENT_KINDS.filter((kind) => listed.includes(kind) || states[kind] !== 'none' || open[kind]).map((kind) => (
          <View key={kind} style={styles.card}>
            <ThemedText style={styles.name}>{t(nameKeys[kind])}</ThemedText>
            <ThemedText style={styles.line}>{t(STATE_KEYS[states[kind]])}</ThemedText>
            {states[kind] !== 'none' && (
              <Pressable
                onPress={() => confirm(kind)}
                disabled={busy}
                accessibilityRole="button"
                accessibilityLabel={t('common.actionFor', { action: t('fx.settings.revoke'), name: t(nameKeys[kind]) })}
                style={[styles.button, busy && styles.disabled]}>
                <ThemedText style={styles.buttonText}>{t('fx.settings.revoke')}</ThemedText>
              </Pressable>
            )}
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bgScreen },
  scroll: { padding: 18, paddingBottom: 40, gap: 16, maxWidth: 480, width: '100%', alignSelf: 'center' },
  card: { backgroundColor: color.card, borderRadius: radius.card, borderWidth: 1, borderColor: color.line, padding: 16, gap: 10 },
  name: { fontSize: 15, fontWeight: '600', color: color.text, lineHeight: 21 },
  line: { fontSize: 13.5, fontWeight: '500', color: color.body, lineHeight: 20 },
  button: { alignSelf: 'flex-start', paddingHorizontal: 14, paddingVertical: 9, borderRadius: radius.pill, borderWidth: 1.5, borderColor: color.primary, backgroundColor: color.card },
  buttonText: { fontSize: 13, fontWeight: '700', color: color.primaryDark },
  disabled: { opacity: 0.45 },
});
