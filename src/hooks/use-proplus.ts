/**
 * Pro+の入口・権利の判定と、Pro+のデータ（場所・予定）の読み込み。
 * 判定は `lib/proplus/proplus-access-core.ts`。公開フラグが無効なら、どのプランでも 'hidden'。
 */
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert } from 'react-native';

import { AI_CONVERSATION_READY } from '@/config/ai-gateway';
import { RESOLVED_AI_GATEWAY_URL } from '@/config/ai-gateway-resolved';
import { DEV_PRO_PLUS_PREVIEW, PRO_PLUS_QA, SHOW_PRO_PLUS } from '@/config/feature-flags';
import { FREE_LIMITS } from '@/config/limits';
import { useT, type MessageKey } from '@/i18n';
import { useHasTier, usePurchases } from '@/hooks/use-purchases';
import { useDevPlanOverride } from '@/lib/dev-plan-override';
import { canEditProPlusData, canViewProPlusData, resolveProPlusFlags, type ProPlusAccess } from '@/lib/proplus/proplus-access-core';
import { deleteFailureMessageKey, proPlusDataDeleteRow, shouldLoadOnScreenOpen, shouldLoadProPlusOnBoot, shouldRunCleanupOnBoot } from '@/lib/proplus/proplus-boot-core';
import { resolveProPlusAccess } from '@/lib/proplus/proplus-permissions-core';
import { planComparison, proPlusFeatures, shownProPlusFeatures, type ComparisonRow, type ProPlusFeature } from '@/lib/proplus/proplus-purchase-core';
import { hasAnyProPlusData } from '@/lib/proplus/proplus-store-core';
import { rightsSettled, rightsState, type RightsState } from '@/lib/rights-settled-core';
import { useProPlusStore } from '@/stores/proplus-store';
import { usePurchasesStore } from '@/stores/purchases-store';

const FLAGS = resolveProPlusFlags({ showProPlus: SHOW_PRO_PLUS, devPreview: DEV_PRO_PLUS_PREVIEW, qa: PRO_PLUS_QA });

/**
 * 開発ビルドで Pro+ の契約を装っているか（画面の注意書き用）。DEV版のプランの切り替えでプランを選んでいる間は装わない
 * （選んだプランで判定する。Free・Pro を選んだ時に Pro+ の案内・閲覧のみを確かめられるように・2026-12-02）
 */
export function useProPlusSimulated(): boolean {
  const devOverride = useDevPlanOverride();
  return FLAGS.simulateEntitlement && devOverride == null;
}

/**
 * Pro+ の権利の状態。データの有無は `hasAnyProPlusData`（版 2 の全種類）。**読み込みが `blocked` の時は「データあり」とみなす**
 * （中身が読めないだけでデータはある。そうしないと失効した利用者が 'upsell' になり、PX-06 の削除に届かない：設計書 §6-3 の 4）
 */
export function useProPlusAccess(): ProPlusAccess {
  const hasProPlus = useHasTier('pro_plus');
  const simulated = useProPlusSimulated();
  const data = useProPlusStore((s) => s.data);
  const loadStatus = useProPlusStore((s) => s.loadStatus);
  return resolveProPlusAccess({
    flagEnabled: FLAGS.flagEnabled,
    hasProPlus: hasProPlus || simulated,
    hasData: hasAnyProPlusData(data),
    loadStatus,
  });
}

/** 起動の片付け（`cache` の添付の写し）を済ませたか。部品が作り直されても、選んでいる途中・共有している途中の写しを消さないため */
let bootCopiesRemoved = false;

/**
 * ルートの layout に1つだけ置く（`<ProPlusBoot />`・何も描かない）。
 * ① `useProPlusAccess()` の値を store の `access` に入れる（書き込みの入口の検査が使う。入れるまでは `hidden`：設計書 §6-3 の 1）
 * ② 公開フラグが有効な Build だけ（`shouldLoadProPlusOnBoot`）、起動の時に Pro+ のデータを読み込む（PX-06 の途中の印があれば、読み込みの前に続きを流す）。
 *    読み込みが `ok` で出所が版 2 の本体の時だけ、添付の掃除を1回流す（`shouldRunCleanupOnBoot`。移行・復旧した起動では流れない：M-2）。
 * ③ 同じ条件で起動の 1 回だけ、`cache` の添付の写し（1 件ずつ消した添付の写し・落ちた後の残り）を片付ける。画面の操作より前に流れる
 *    **どれも失敗しても、アプリの起動・ほかの機能は止めない**。公開フラグが無効の本番では何もしない（ファイルを読まない・作らない・フォルダーを作らない）
 */
export function ProPlusBoot(): null {
  const access = useProPlusAccess();
  const setAccess = useProPlusStore((s) => s.setAccess);
  const load = useProPlusStore((s) => s.load);
  const runCleanup = useProPlusStore((s) => s.runCleanup);
  const loadState = useProPlusStore((s) => s.loadStatus.status);
  const source = useProPlusStore((s) => s.source);
  useEffect(() => {
    setAccess(access);
  }, [access, setAccess]);
  useEffect(() => {
    if (shouldLoadProPlusOnBoot({ flagEnabled: FLAGS.flagEnabled })) void load().catch(() => undefined);
  }, [load]);
  useEffect(() => {
    if (bootCopiesRemoved || !shouldLoadProPlusOnBoot({ flagEnabled: FLAGS.flagEnabled })) return;
    bootCopiesRemoved = true;
    void import('@/lib/proplus/attachment-share').then((m) => m.removeAttachmentCopies()).catch(() => undefined);
  }, []);
  useEffect(() => {
    if (shouldRunCleanupOnBoot({ loadStatus: loadState, source })) void runCleanup().catch(() => undefined);
  }, [loadState, source, runCleanup]);
  return null;
}

/**
 * 設定の「Pro+ のデータを削除」（PX-06）。`visible`・押した時の動きは `proPlusDataDeleteRow`（生きた行・Pro+ のファイル・添付のフォルダーの中身・読めない・
 * 削除の途中のどれかがあり、`canDeleteProPlusDataNow` の組か `newer_version`。`upsell` でもファイルが残っていれば出す）。`run`：確認の画面を出し、利用者が「削除する」を押した時だけ削除する
 * （自動では動かない）。失敗の文は状況別（`deleteFailureMessageKey`：途中まで進んだ／始められなかった／今は削除できない）。
 */
export function useProPlusDataDelete(): { visible: boolean; run: () => void } {
  const t = useT();
  const access = useProPlusAccess();
  const data = useProPlusStore((s) => s.data);
  const loadStatus = useProPlusStore((s) => s.loadStatus);
  const filesPresent = useProPlusStore((s) => s.filesPresent);
  const deleteIncomplete = useProPlusStore((s) => s.deleteIncomplete);
  const deleteAllData = useProPlusStore((s) => s.deleteAllData);
  const row = proPlusDataDeleteRow({ access, loadStatus, hasLiveData: hasAnyProPlusData(data), filesPresent, deleteIncomplete });
  const run = () => {
    if (row.press === 'newer_version') {
      Alert.alert(t('proplus.dataDelete.row'), t('proplus.dataDelete.newerVersion'));
      return;
    }
    Alert.alert(t('proplus.dataDelete.confirm.title'), t('proplus.dataDelete.confirm.body'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('proplus.dataDelete.confirm.action'),
        style: 'destructive',
        onPress: () => {
          void deleteAllData({ confirmed: true }).then(
            (r) => {
              if (r.ok) Alert.alert(t('proplus.dataDelete.done'));
              else Alert.alert(t(deleteFailureMessageKey(r.reason)));
            },
            () => Alert.alert(t('proplus.dataDelete.failed')),
          );
        },
      },
    ]);
  };
  return { visible: row.visible, run };
}

/**
 * Pro+ の入口（設定・Pro の画面の比較・カレンダーの予定への導線）を出すか。すべての新しい入口はこれを通す
 * （本番は `SHOW_PRO_PLUS=false`・`__DEV__` も QA も無いので、どのプランでも出ない＝本番の画面は変わらない）
 */
export function useProPlusEntryVisible(): boolean {
  return useProPlusAccess() !== 'hidden';
}

/** 購入の権利の確認が済んだか。済む前は契約中の人も `free` に見えるので、契約の有無を言う文は出さない（書き込みの守りには使わない） */
export function useRightsSettled(): boolean {
  return usePurchasesStore(rightsSettled);
}

/** 契約が無いと言い切れる（権利の確認が済み、書ける人でない）。確認中・確かめられない間は偽（見せ方を選ぶ用。書き込みの守りには使わない） */
export function useNoContract(): boolean {
  const access = useProPlusAccess();
  const settled = useRightsSettled();
  return settled && !canEditProPlusData(access);
}

/** 契約が切れて見るだけ（以前のデータがある）と言い切れる。確認中・確かめられない間は偽 */
export function useContractLapsed(): boolean {
  const access = useProPlusAccess();
  return useNoContract() && canViewProPlusData(access);
}

/** 確認中・取得の失敗・確認済みの言い分け（画面の文を選ぶ用） */
export function useRightsState(): RightsState {
  return usePurchasesStore(rightsState);
}

/** 契約の情報の取り直し（設定の「現在のプラン」の札の再試行と同じ呼び出し）。失敗の文を出している部品の中だけで使う */
export function useRetryRights(): { busy: boolean; retry: () => void } {
  const { refreshCustomerInfo } = usePurchases();
  const [busy, setBusy] = useState(false);
  const running = useRef(false); // 描き直しの前の 2 回目の押下でも、取得を重ねない
  const retry = () => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    void Promise.resolve(refreshCustomerInfo()).finally(() => {
      running.current = false;
      setBusy(false);
    });
  };
  return { busy, retry };
}

/**
 * 記録（履歴・カレンダー）の Pro+ の入口のカードの説明。書ける人は画面の文のまま。見るだけの人には閲覧のみの文・権利もデータも無い人には
 * 「Pro+ の機能」（できない事を「できます」と言わない）。購入の権利の確認（契約中の人も届く前は `free`）と Pro+ のデータの読み込みが済むまでは、画面の文のまま（ここからは読み込まない）
 */
/** 書けない人の文。カレンダーは、下のカレンダーが何かも言う（質問票 78-7）。ほかは共通の 2 つ */
const SHORTCUT_BODY: Partial<Record<MessageKey, { readOnly: MessageKey; upsell: MessageKey }>> = {
  'calendar.proPlus.body': { readOnly: 'calendar.proPlus.readOnly', upsell: 'calendar.proPlus.upsell' },
};

export function useProPlusShortcutBodyKey(editKey: MessageKey): MessageKey {
  const access = useProPlusAccess();
  const status = useProPlusStore((s) => s.status);
  const settled = usePurchasesStore(rightsSettled);
  if (canEditProPlusData(access) || !settled || status === 'idle' || status === 'loading') return editKey;
  const keys = SHORTCUT_BODY[editKey] ?? { readOnly: 'proplus.ui.access.readOnly', upsell: 'itemDetail.place.upsell' };
  return canViewProPlusData(access) ? keys.readOnly : keys.upsell;
}

/**
 * Pro+ の機能と状態（使える／準備中／開発用の模擬）と3プランの比較。プランの画面・「AI翻訳」の行・Pro の画面などで同じ値を使う
 * （画面ごとに書き分けない）。公開用の Build で準備中の機能を外すのは、ここで1回だけ（`shownProPlusFeatures`）。AI 翻訳の模擬は `lib/ai/ai-gateway-client.ts` の `getAiGateway` と同じ条件
 * （中継の URL が無く、開発の Build で Pro+ の入口を出している時）
 */
export function useProPlusFeatures(): { features: ProPlusFeature[]; comparison: ComparisonRow[]; hasAi: boolean; hasVoice: boolean; hasPreparing: boolean } {
  const t = useT();
  const features = proPlusFeatures(
    { aiGatewayConfigured: RESOLVED_AI_GATEWAY_URL !== null, voiceReady: AI_CONVERSATION_READY, devMockGateway: DEV_PRO_PLUS_PREVIEW },
    t,
  );
  const shown = shownProPlusFeatures(features, { devPreview: DEV_PRO_PLUS_PREVIEW, qa: PRO_PLUS_QA }, t);
  // 比較表の AI の行は、出す機能の弱い方（使えない物まで「○」と見せない・監査 S4）
  const comparison = planComparison(FREE_LIMITS, t, shown.ai?.status ?? null, shown.ai?.label);
  return { features: shown.features, comparison, hasAi: shown.hasAi, hasVoice: shown.hasVoice, hasPreparing: shown.hasPreparing };
}

/**
 * Pro+の画面で、データを読み込む。最初の1回（`idle`）に加えて、**画面を開いた時に `blocked(read_error)`・保存の結果が分からない（`saveUnknown`）なら読み直す**（S-5・N-2。
 * 開いている間に失敗を繰り返しても読み直しの連打にならないよう、開いた時の1回だけ）。公開フラグが無効の Build では読まない（`shouldLoadOnScreenOpen`）
 */
export function useProPlusData() {
  const status = useProPlusStore((s) => s.status);
  const blockedReason = useProPlusStore((s) => s.blockedReason);
  const saveUnknown = useProPlusStore((s) => s.saveUnknown);
  const load = useProPlusStore((s) => s.load);
  const retried = useRef(false);
  useEffect(() => {
    if (retried.current) return; // 開いた時の1回だけ（読み込みが失敗しても、続けて読み直さない）
    retried.current = true;
    if (shouldLoadOnScreenOpen({ flagEnabled: FLAGS.flagEnabled, status, blockedReason, saveUnknown })) void load();
  }, [status, blockedReason, saveUnknown, load]);
  return useProPlusStore();
}

/**
 * 作ったまま残る画面（下タブの旅行）用の `useProPlusData`：**前に来るたびに 1 回**、その時の store の値を見て読む（条件は同じ `shouldLoadOnScreenOpen`）。
 * store の値を依存に入れない（入れると、読み込みが失敗するたびに読み続ける）
 */
export function useProPlusDataOnFocus() {
  const load = useProPlusStore((s) => s.load);
  useFocusEffect(
    useCallback(() => {
      const now = useProPlusStore.getState();
      const open = { flagEnabled: FLAGS.flagEnabled, status: now.status, blockedReason: now.blockedReason, saveUnknown: now.saveUnknown };
      if (shouldLoadOnScreenOpen(open)) void load();
    }, [load]),
  );
  return useProPlusStore();
}
