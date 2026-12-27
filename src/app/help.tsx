import { useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { DEV_PRO_PLUS_PREVIEW, PRO_PLUS_QA, SHOW_MULTILINGUAL_UI, SHOW_PRO_PLUS } from '@/config/feature-flags';
import { FREE_LIMITS } from '@/config/limits';
import { useT, type MessageKey } from '@/i18n';
import { color, radius, shadow } from '@/theme/tokens';

// 6ステップの軽いオンボーディング（説明は短く）。文言は辞書のキー（help.*）で持つ
const STEPS: { title: MessageKey; body: MessageKey }[] = [
  { title: 'help.step1.title', body: 'help.step1.body' },
  { title: 'help.step2.title', body: 'help.step2.body' },
  { title: 'help.step3.title', body: 'help.step3.body' },
  { title: 'help.step4.title', body: 'help.step4.body' },
  { title: 'help.step5.title', body: 'help.step5.body' },
  { title: 'help.step6.title', body: 'help.step6.body' },
];

interface FaqItem {
  q: MessageKey;
  a: MessageKey;
}

/**
 * 文言は実装事実に合わせる（公開プライバシーポリシーとも整合させる）。
 * - 残り予算＝予算 − 購入済み合計（候補は差し引かない。`utils/budget-core.ts`）
 * - 記録・写真・旅行は端末内に保存し、開発元のサーバーへは送らない。ただし端末のバックアップ（iCloudなど）には入り得るので「のみ」と書かない
 *   （保存先は`Documents`で、バックアップから外す設定はしていない）。OCR（Apple Vision）・翻訳（Apple Translation）は端末上で処理
 * - 外部との通信は、契約と価格の確認（起動時・復帰時。無料版でも）・購入と復元・音声入力（端末内で処理できない場合はAppleのサーバー）・
 *   翻訳の言語データ・CSVの共有・外部ページ。AI・為替の取得・Pro+を公開する時は、保存と通信の文も直す（`gx07g-screens.test.mjs`が見る）
 * - 無料版の上限は「1つの旅行につきFREE_LIMITS.saves件」「記録中の旅行FREE_LIMITS.trips件」（2026-09-11 Human確定、
 *   2026-10-20に「終了した旅行は閲覧のみ・再開不可」を追加）。端末全体の保存上限・累積の旅行数と誤読させない。
 *   数値は`config/limits.ts`から取る
 */
const FAQ: FaqItem[] = [
  { q: 'help.faq.status.q', a: 'help.faq.status.a' },
  { q: 'help.faq.rate.q', a: 'help.faq.rate.a' },
  { q: 'help.faq.data.q', a: 'help.faq.data.a' },
  { q: 'help.faq.plans.q', a: 'help.faq.plans.a' },
  { q: 'help.faq.network.q', a: 'help.faq.network.a' },
  // 言葉の変え方は、多言語を出す iPhone だけ（Web はアプリの中の切り替え・公開版は日本語だけ）。末尾に足す
  ...(SHOW_MULTILINGUAL_UI && Platform.OS === 'ios' ? ([{ q: 'help.faq.language.q', a: 'help.faq.language.a' }] as const) : []),
];

// Pro+ の入口が有効な Build だけ、無料版と Pro の違いの答えに Pro+ の 1 文を足す（公開版は今の文のまま。質問票 74-2）
const PRO_PLUS_OPEN = SHOW_PRO_PLUS || DEV_PRO_PLUS_PREVIEW || PRO_PLUS_QA;

export default function HelpScreen() {
  const t = useT();
  const [openFaq, setOpenFaq] = useState<number | null>(null);

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <ThemedText style={styles.lead}>{t('help.lead')}</ThemedText>

        <View style={styles.steps}>
          {STEPS.map((s, i) => (
            <View key={s.title} style={styles.stepCard}>
              <View style={styles.stepNum}>
                <ThemedText style={styles.stepNumText}>{i + 1}</ThemedText>
              </View>
              <View style={styles.stepText}>
                <ThemedText style={styles.stepTitle}>{t(s.title)}</ThemedText>
                <ThemedText style={styles.stepBody}>{t(s.body)}</ThemedText>
              </View>
            </View>
          ))}
        </View>

        {/* FAQ（下部導線） */}
        <ThemedText style={styles.faqLead}>{t('help.faqLead')}</ThemedText>
        <View style={styles.faqCard}>
          {FAQ.map((item, i) => (
            <View key={item.q}>
              {i > 0 && <View style={styles.sep} />}
              <Pressable
                onPress={() => setOpenFaq((cur) => (cur === i ? null : i))}
                accessibilityRole="button"
                accessibilityState={{ expanded: openFaq === i }}
                style={({ pressed }) => [styles.faqRow, pressed && styles.pressed]}>
                <View style={styles.faqQRow}>
                  <ThemedText style={styles.faqQ}>{t(item.q)}</ThemedText>
                  <ThemedText style={styles.faqChevron}>{openFaq === i ? '−' : '+'}</ThemedText>
                </View>
                {openFaq === i && (
                  <ThemedText style={styles.faqA}>
                    {t(item.a, { saves: FREE_LIMITS.saves, trips: FREE_LIMITS.trips })}
                    {PRO_PLUS_OPEN && item.a === 'help.faq.plans.a' && `\n${t('help.faq.plans.proPlus')}`}
                  </ThemedText>
                )}
              </Pressable>
            </View>
          ))}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bgScreen },
  scroll: {
    paddingHorizontal: 18,
    paddingTop: 18,
    paddingBottom: 60,
    gap: 12,
    maxWidth: 480,
    width: '100%',
    alignSelf: 'center',
  },
  lead: { fontSize: 13, fontWeight: '700', color: color.muted, letterSpacing: 0.3, paddingHorizontal: 4 },
  steps: { gap: 10 },
  stepCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    backgroundColor: color.card,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: color.line,
    padding: 14,
    ...shadow.card,
  },
  stepNum: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: color.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepNumText: { fontSize: 14, fontWeight: '800', color: '#FFFFFF' },
  stepText: { flex: 1, gap: 2 },
  stepTitle: { fontSize: 15, fontWeight: '700', color: color.text },
  stepBody: { fontSize: 12.5, fontWeight: '500', color: color.muted, lineHeight: 18 },
  faqLead: {
    fontSize: 13,
    fontWeight: '700',
    color: color.muted,
    letterSpacing: 0.3,
    paddingHorizontal: 4,
    marginTop: 12,
  },
  faqCard: {
    backgroundColor: color.card,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: color.line,
    overflow: 'hidden',
    ...shadow.card,
  },
  faqRow: { paddingVertical: 14, paddingHorizontal: 16, gap: 8 },
  pressed: { backgroundColor: color.line3 },
  faqQRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  faqQ: { flex: 1, fontSize: 14.5, fontWeight: '700', color: color.text },
  faqChevron: { fontSize: 19, fontWeight: '600', color: color.faint },
  faqA: { fontSize: 13, fontWeight: '500', color: color.body, lineHeight: 21 },
  sep: { height: StyleSheet.hairlineWidth, backgroundColor: color.line2, marginLeft: 16 },
});
