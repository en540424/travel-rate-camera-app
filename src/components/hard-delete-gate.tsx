/**
 * 起動の門の部品と画面（HD-07。設計書 §3-6〜§3-11）。Stack の外側に置き、開くまで中（`children`）を描かない。**一度描いた中は外さない**。
 * 全データの削除の確認の後（HD-10。流れの `handoff`）は、中を外さずに覆う。
 * 印が無い普通の起動では何も描かず、そのまま中を描く。スプラッシュは最初の commit で消えている（expo-router の `ExpoRoot` の中身自体が
 * navigator。DB の準備より前）ので、その間は空の画面。開くまで 1 秒を超えたら、回る印と「確認しています。」を出す（`GATE_NOTICE_MS`）。
 * `Modal` は使わず、画面の代わりに描く。ボタンは折り返して全部を読めるようにし、スクロールで必ず届く（大きい文字・小さい画面）。
 */
import { SplashScreen } from 'expo-router';
import { useEffect, type ReactNode } from 'react';
import { AccessibilityInfo, ActivityIndicator, BackHandler, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useHardDeleteResume } from '@/hooks/use-hard-delete-resume';
import { useT } from '@/i18n';
import { gateShown, type GateTone } from '@/lib/hard-delete/gate-core';
import { button, color, spacing, typography } from '@/theme/tokens';

export function HardDeleteGate({ children }: { children: ReactNode }) {
  const t = useT();
  const { view, lastAction, mounted, notice, press } = useHardDeleteResume();
  const screen = gateShown({ view, lastAction, mounted, notice });
  const message = screen ? screen.texts.map((text) => t(text.key, { count: text.count ?? 0 })).join('\n') : '';
  const blocking = screen !== null;

  // 念のため：スプラッシュが残っていても、門の画面が隠れないように（普通はルーターが最初の commit で消している）
  useEffect(() => {
    if (blocking) void SplashScreen.hideAsync();
  }, [blocking]);
  // 画面が替わった事を読み上げる
  useEffect(() => {
    if (message) AccessibilityInfo.announceForAccessibility(message);
  }, [message]);
  // Android の戻るで抜けさせない
  useEffect(() => {
    if (!blocking || Platform.OS !== 'android') return undefined;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => subscription.remove();
  }, [blocking]);

  const face = screen && (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.content}>
        {screen.busy && <ActivityIndicator size="large" color={color.primary} />}
        {screen.texts.map((text, i) => (
          <Text key={text.key} style={i === 0 ? styles.lead : styles.body}>
            {t(text.key, { count: text.count ?? 0 })}
          </Text>
        ))}
        {screen.buttons.map((b) => (
          <GateButton key={b.action} title={t(b.labelKey)} tone={b.tone} onPress={() => press(b.action)} />
        ))}
      </ScrollView>
    </SafeAreaView>
  );
  if (!mounted) return face;
  // 中の包みはいつも同じ形（覆う・外すで中を作り直さない）。覆いの下は触れない・読み上げない
  return (
    <>
      <View
        style={styles.inner}
        // 平らにさせない：覆う時に属性が付くと、native の木が付け直しになる（Fabric。開いているシートと画面がちらつく）
        collapsable={false}
        pointerEvents={screen ? 'none' : 'auto'}
        accessibilityElementsHidden={screen !== null}
        importantForAccessibility={screen ? 'no-hide-descendants' : 'auto'}>
        {children}
      </View>
      {screen && (
        <View style={StyleSheet.absoluteFill} accessibilityViewIsModal>
          {face}
        </View>
      )}
    </>
  );
}

/** 共通のボタンは高さが固定で 1 行なので、門では折り返すボタンを使う（値は `button` のトークン） */
function GateButton({ title, tone, onPress }: { title: string; tone: GateTone; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={title}
      style={({ pressed }) => [styles.button, styles[tone], pressed && styles.pressed]}>
      <Text style={[styles.label, { color: button[tone].fg }]}>{title}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  inner: { flex: 1 },
  safe: { flex: 1, backgroundColor: color.bgScreen },
  content: { flexGrow: 1, justifyContent: 'center', padding: spacing.xxl, gap: spacing.lg },
  lead: { ...typography.bodyLg, color: color.text, textAlign: 'center' },
  body: { ...typography.bodyLg, color: color.body, textAlign: 'center' },
  button: {
    minHeight: button.primary.height,
    borderRadius: button.primary.radius,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primary: { backgroundColor: button.primary.bg },
  secondary: { backgroundColor: button.secondary.bg, borderWidth: button.secondary.borderWidth, borderColor: button.secondary.borderColor },
  danger: { backgroundColor: button.danger.bg },
  pressed: { opacity: 0.8 },
  label: { ...typography.title, textAlign: 'center' },
});
