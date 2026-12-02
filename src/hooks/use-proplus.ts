/**
 * Pro+の入口・権利の判定と、Pro+のデータ（場所・予定）の読み込み。
 * 判定は `lib/proplus/proplus-access-core.ts`。公開フラグが無効なら、どのプランでも 'hidden'。
 */
import { useEffect } from 'react';

import { AI_VOICE_CAPTURE_READY } from '@/config/ai-gateway';
import { RESOLVED_AI_GATEWAY_URL } from '@/config/ai-gateway-resolved';
import { DEV_PRO_PLUS_PREVIEW, PRO_PLUS_QA, SHOW_PRO_PLUS } from '@/config/feature-flags';
import { FREE_LIMITS } from '@/config/limits';
import { useT } from '@/i18n';
import { useHasTier } from '@/hooks/use-purchases';
import { useDevPlanOverride } from '@/lib/dev-plan-override';
import { getProPlusAccess, resolveProPlusFlags, type ProPlusAccess } from '@/lib/proplus/proplus-access-core';
import { planComparison, proPlusFeatures, weakerStatus, type ComparisonRow, type ProPlusFeature } from '@/lib/proplus/proplus-purchase-core';
import { hasAnyProPlusData } from '@/lib/proplus/proplus-store-core';
import { useProPlusStore } from '@/stores/proplus-store';

const FLAGS = resolveProPlusFlags({ showProPlus: SHOW_PRO_PLUS, devPreview: DEV_PRO_PLUS_PREVIEW, qa: PRO_PLUS_QA });

/**
 * 開発ビルドで Pro+ の契約を装っているか（画面の注意書き用）。DEV版のプランの切り替えでプランを選んでいる間は装わない
 * （選んだプランで判定する。Free・Pro を選んだ時に Pro+ の案内・閲覧のみを確かめられるように・2026-12-02）
 */
export function useProPlusSimulated(): boolean {
  const devOverride = useDevPlanOverride();
  return FLAGS.simulateEntitlement && devOverride == null;
}

export function useProPlusAccess(): ProPlusAccess {
  const hasProPlus = useHasTier('pro_plus');
  const simulated = useProPlusSimulated();
  const data = useProPlusStore((s) => s.data);
  return getProPlusAccess({
    flagEnabled: FLAGS.flagEnabled,
    hasProPlus: hasProPlus || simulated,
    hasExistingData: hasAnyProPlusData(data),
  });
}

/**
 * Pro+ の入口（設定・Pro の画面の比較・カレンダーの予定への導線）を出すか。すべての新しい入口はこれを通す
 * （本番は `SHOW_PRO_PLUS=false`・`__DEV__` も QA も無いので、どのプランでも出ない＝本番の画面は変わらない）
 */
export function useProPlusEntryVisible(): boolean {
  return useProPlusAccess() !== 'hidden';
}

/**
 * Pro+ の機能と状態（使える／準備中／開発用の模擬）と3プランの比較。Pro+ のホーム・プラン・設定・Pro の画面で同じ値を使う
 * （画面ごとに書き分けない）。AI 翻訳の模擬は `lib/ai/ai-gateway-client.ts` の `getAiGateway` と同じ条件
 * （中継の URL が無く、開発の Build で Pro+ の入口を出している時）
 */
export function useProPlusFeatures(): { features: ProPlusFeature[]; comparison: ComparisonRow[] } {
  const t = useT();
  const features = proPlusFeatures(
    { aiGatewayConfigured: RESOLVED_AI_GATEWAY_URL !== null, voiceReady: AI_VOICE_CAPTURE_READY, devMockGateway: DEV_PRO_PLUS_PREVIEW },
    t,
  );
  // 比較表の「AI翻訳」はテキストと音声の弱い方（片方だけ使える時に「○」と見せない・監査 S4）
  return { features, comparison: planComparison(FREE_LIMITS, t, weakerStatus(features[2].status, features[3].status)) };
}

/** Pro+の画面で、データを1回だけ読み込む。 */
export function useProPlusData() {
  const status = useProPlusStore((s) => s.status);
  const load = useProPlusStore((s) => s.load);
  useEffect(() => {
    if (status === 'idle') void load();
  }, [status, load]);
  return useProPlusStore();
}
