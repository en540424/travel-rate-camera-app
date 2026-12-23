/**
 * PX-08 の画面の部品（HD-10。設計書 §6-2）：データ管理の一番下の節と赤い行 → 確認（Alert）→ 語を入力するシート → 案内か結果。
 * 決めは `lib/hard-delete/all-delete-screen-core.ts`。ここは口を結んで描くだけ。
 * 消すのは起動の門（`confirm` が印を書いて読み直した後）。確認の後に中を覆うのも門（流れの `handoff`）。
 */
import { router, useNavigation } from 'expo-router';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { AccessibilityInfo, ActivityIndicator, Alert, Keyboard, Pressable, ScrollView, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { ActionSheet, FormInput, SettingRow, SettingSection } from '@/components/ui';
import { useHardDeleteDb } from '@/hooks/use-hard-delete-db';
import { useT } from '@/i18n';
import { allDeleteFor } from '@/lib/hard-delete/all-delete';
import { createAllDeleteScreen, sheetTexts, type AllDeleteScreenPorts, type AllDeleteTarget } from '@/lib/hard-delete/all-delete-screen-core';
import { CONFIRM_WORD_KEY, matchesConfirmWord } from '@/lib/hard-delete/confirm-word-core';
import { button, color, spacing, typography } from '@/theme/tokens';

/** `busy`：ほかの保存・削除・CSV の書き出しが動いているか（押した時に呼ぶ） */
export function AllDataDelete({ busy, ...target }: AllDeleteTarget & { busy: () => boolean }) {
  const t = useT();
  // Web は null（DB は無い。流れは localStorage を使う）
  const db = useHardDeleteDb();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const [screen] = useState(createAllDeleteScreen);
  const state = useSyncExternalStore(screen.subscribe, screen.getState, screen.getState);
  const { phase, input } = state;
  const word = t(CONFIRM_WORD_KEY);
  const prompt = t('hardDelete.all.prompt', { word });
  const matched = matchesConfirmWord(input, word);
  const visible = phase === 'second' || phase === 'running' || phase === 'reload' || phase === 'result';

  useEffect(() => {
    screen.attach();
    return () => screen.detach();
  }, [screen]);

  // 検査の間（押した事が分かるように、行に回る印を出して読み上げる）
  const checking = phase === 'checking' ? t('hardDelete.all.gate.checking') : '';
  useEffect(() => {
    if (checking) AccessibilityInfo.announceForAccessibility(checking);
  }, [checking]);

  // 結果の読み上げ。進行の文は、中を覆う門が読み上げる
  const result = phase === 'result' && state.message ? t(state.message) : '';
  useEffect(() => {
    if (result) AccessibilityInfo.announceForAccessibility(result);
  }, [result]);

  const ports = (): AllDeleteScreenPorts => ({
    alert: (title, body, buttons, onDismiss) =>
      Alert.alert(
        t(title),
        body.map((key) => t(key)).join('\n\n'),
        buttons.map((b) => ({ text: t(b.label), style: b.style, onPress: b.onPress })),
        onDismiss ? { onDismiss } : undefined,
      ),
    focused: () => navigation.isFocused(),
    busy,
    precheck: () => allDeleteFor(db!).precheck(),
    confirm: (onSlow) => allDeleteFor(db!).confirm(onSlow),
    openCsv: () => router.push('/trip-csv-export'),
  });

  return (
    <>
      <SettingSection title={t('hardDelete.all.section')}>
        <SettingRow label={t('hardDelete.all.row')} danger busy={phase === 'checking'} onPress={() => void screen.open(target, ports())} />
      </SettingSection>
      {/* 背景と Android の戻るでは閉じない（閉じるのは「キャンセル」だけ） */}
      <ActionSheet visible={visible} onClose={() => {}} closeOnBackdropPress={false} avoidKeyboard style={[styles.sheet, { marginTop: insets.top }]}>
        <ScrollView style={styles.scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <ThemedText style={styles.title} accessibilityRole="header">
            {t(phase === 'second' ? 'hardDelete.all.second.title' : 'hardDelete.all.row')}
          </ThemedText>
          {phase === 'running' && <ActivityIndicator size="large" color={color.primary} />}
          {sheetTexts(state).map((key) => (
            <ThemedText key={key} style={styles.text}>{t(key)}</ThemedText>
          ))}
          {phase === 'second' && (
            <>
              <ThemedText style={styles.prompt}>{prompt}</ThemedText>
              {/* iOS の長押しは Text の全文を写すので、写せる語は語だけの行にする */}
              <ThemedText style={styles.word} selectable>{word}</ThemedText>
              <FormInput
                value={input}
                onChangeText={(text) => screen.type(text)}
                autoCorrect={false}
                autoCapitalize="none"
                returnKeyType="done"
                accessibilityLabel={prompt}
              />
              <SheetButton
                title={t('hardDelete.all.confirm')}
                tone="danger"
                disabled={!matched}
                onPress={() => {
                  Keyboard.dismiss();
                  void screen.submit(word, ports());
                }}
              />
              <SheetButton title={t('common.cancel')} tone="secondary" onPress={() => screen.cancel()} />
            </>
          )}
          {phase === 'result' && <SheetButton title={t('common.close')} tone="secondary" onPress={() => screen.close()} />}
        </ScrollView>
      </ActionSheet>
    </>
  );
}

/** 共通のボタンは高さが固定で 1 行なので、大きい文字で切れない折り返すボタンにする（値は `button` のトークン。門の画面と同じ） */
function SheetButton({ title, tone, disabled = false, onPress }: { title: string; tone: 'danger' | 'secondary'; disabled?: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled }}
      style={({ pressed }) => [styles.button, styles[tone], disabled && styles.disabled, pressed && !disabled && styles.pressed]}>
      <ThemedText style={[styles.label, { color: disabled ? button.disabled.fg : button[tone].fg }]}>{title}</ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // 大きい文字・小さい画面・キーボードの上でも、中をスクロールして全部に届く
  sheet: { flexShrink: 1 },
  scroll: { flexGrow: 0 },
  content: { gap: spacing.md, paddingBottom: spacing.sm },
  title: { ...typography.title, color: color.text, textAlign: 'center' },
  text: { ...typography.bodyLg, color: color.body },
  prompt: { ...typography.bodyLg, color: color.text },
  word: { ...typography.title, color: color.text, textAlign: 'center' },
  button: {
    minHeight: button.primary.height,
    borderRadius: button.primary.radius,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondary: { backgroundColor: button.secondary.bg, borderWidth: button.secondary.borderWidth, borderColor: button.secondary.borderColor },
  danger: { backgroundColor: button.danger.bg },
  disabled: { backgroundColor: button.disabled.bg },
  pressed: { opacity: 0.8 },
  label: { ...typography.title, textAlign: 'center' },
});
