import { router } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Switch, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { useFxConsentScreen } from '@/hooks/use-fx-consent-screen';
import { useT } from '@/i18n';
import { useFxLine } from '@/i18n/use-fx-line';
import { color, radius } from '@/theme/tokens';

/**
 * 為替の自動取得の同意の画面（W-10c・GX-14）。**同意を書くのは「同意する」だけ**（`useFxConsentScreen().accept`）。「同意しない」・閉じるは何も書かない。
 * 入口を出せない Build・無料版・Web の本番（`enabled` が偽）では、画面は空（外からのリンクで直接開かれても何も読まず・書かず・通信しない）。
 */
export default function FxConsentScreen() {
  const t = useT();
  const fxLine = useFxLine();
  const fxc = useFxConsentScreen();
  const { view } = fxc;

  async function handleAccept() {
    const r = await fxc.accept();
    // 書けた時だけ閉じる。書けなかった時は画面に残して、もう一度押せる（失敗の文と「遅れて反映される場合があります」を出す）。
    // 画面がもう閉じていれば hook が `done: false` を返す（書き込みの最中に閉じられても、`back` を二重に呼ばない）
    if (r.done) router.back();
  }

  if (!view.available) return <View style={styles.screen} />;

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.card}>
          {view.lines.map((line, i) => (
            <ThemedText key={`${line.key}:${i}`} style={i === 0 ? styles.title : styles.line}>
              {fxLine(line)}
            </ThemedText>
          ))}
        </View>

        {view.show && view.periodic.shown && view.periodic.label !== null && (
          <View style={styles.switchRow}>
            <ThemedText style={styles.switchLabel}>{fxLine(view.periodic.label)}</ThemedText>
            <Switch
              value={view.periodic.on}
              onValueChange={fxc.setPeriodic}
              disabled={fxc.busy}
              accessibilityLabel={fxLine(view.periodic.label)}
            />
          </View>
        )}

        {fxc.notice.lines.length > 0 && (
          <View style={styles.card}>
            {fxc.notice.lines.map((line, i) => (
              <ThemedText key={`${line.key}:${i}`} style={fxc.notice.failure ? styles.failure : styles.line}>
                {fxLine(line)}
              </ThemedText>
            ))}
          </View>
        )}

        {view.show && view.attribution.length > 0 && (
          <View style={styles.card}>
            {view.attribution.map((line, i) => (
              <ThemedText key={`${line.key}:${i}`} style={styles.note}>{fxLine(line)}</ThemedText>
            ))}
          </View>
        )}

        {view.show && (
          <View style={styles.buttons}>
            <Pressable
              onPress={() => { void handleAccept(); }}
              disabled={!view.accept.enabled}
              accessibilityRole="button"
              style={[styles.primary, !view.accept.enabled && styles.disabled]}>
              <ThemedText style={styles.primaryText}>{fxLine(view.accept.label)}</ThemedText>
            </Pressable>
            <Pressable onPress={() => router.back()} disabled={fxc.busy} accessibilityRole="button" style={[styles.secondary, fxc.busy && styles.disabled]}>
              <ThemedText style={styles.secondaryText}>{fxLine(view.decline.label)}</ThemedText>
            </Pressable>
          </View>
        )}

        {view.already && (
          <View style={styles.buttons}>
            <Pressable onPress={() => router.back()} accessibilityRole="button" style={styles.secondary}>
              <ThemedText style={styles.secondaryText}>{t('common.close')}</ThemedText>
            </Pressable>
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bgScreen },
  scroll: { padding: 18, paddingBottom: 40, gap: 16, maxWidth: 480, width: '100%', alignSelf: 'center' },
  card: { backgroundColor: color.card, borderRadius: radius.card, borderWidth: 1, borderColor: color.line, padding: 16, gap: 10 },
  title: { fontSize: 18, fontWeight: '700', color: color.text },
  line: { fontSize: 14, fontWeight: '500', color: color.body, lineHeight: 21 },
  note: { fontSize: 12, fontWeight: '500', color: color.muted, lineHeight: 18 },
  failure: { fontSize: 14, fontWeight: '600', color: color.body, lineHeight: 21 },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingHorizontal: 4 },
  switchLabel: { flex: 1, fontSize: 14, fontWeight: '600', color: color.text, lineHeight: 20 },
  buttons: { gap: 10 },
  primary: { alignItems: 'center', paddingVertical: 14, borderRadius: radius.pill, backgroundColor: color.primary },
  primaryText: { fontSize: 15, fontWeight: '700', color: '#FFFFFF' },
  secondary: { alignItems: 'center', paddingVertical: 13, borderRadius: radius.pill, borderWidth: 1.5, borderColor: color.primary, backgroundColor: color.card },
  secondaryText: { fontSize: 14, fontWeight: '700', color: color.primaryDark },
  disabled: { opacity: 0.45 },
});
