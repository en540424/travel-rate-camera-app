/**
 * DEV版だけのプランの切り替え（実行時の層）。判定の中身は `dev-plan-override-core.ts`（純粋関数・単体テスト済み）。
 *
 * - 有効か（`DEV_PLAN_SWITCH_ALLOWED`）は起動時に1回だけ決める。開発の版でない（`__DEV__` も `STANDALONE_DEV` も false＝本番・preview・TestFlight）なら
 *   埋め込まれた設定も読まずに false
 * - 選んだプランは `expo-sqlite/kv-store`（アプリ本体の DB `travelrate.db`・schema・migration とは別）に保存する。
 *   iOS はアプリごとに保存領域が分かれるので、正式版（com.estep.travelratecamera）とは共有しない。有効でない Build では読み書きしない
 * - 機能の制限の判定（`useIsPro`・`useHasTier`）だけがこの値を使う。RevenueCat・購入・復元・`purchases-store` には触れない
 */
import { reloadAppAsync, requireOptionalNativeModule } from 'expo';
import { Storage } from 'expo-sqlite/kv-store';
import { Platform } from 'react-native';
import { create } from 'zustand';

import { PRO_PLUS_QA, STANDALONE_DEV } from '@/config/feature-flags';
import { setDevLimitBypassSuspended } from '@/config/limits';
import {
  DEV_PLAN_STORAGE_KEY,
  embeddedIosBundleId,
  isDevPlanSwitchAllowed,
  parseDevPlanOverride,
  type DevPlanOverride,
} from '@/lib/dev-plan-override-core';

/** 開発の版か（PC の配信で動く Build と、PC の要らない DEV旅レート） */
const IS_DEV_BUILD: boolean = __DEV__ || STANDALONE_DEV;

/** アプリ本体に埋め込まれた設定の iOS の Bundle ID（開発の版の時だけ読む。読めなければ null） */
function readEmbeddedBundleId(): string | null {
  if (!IS_DEV_BUILD) return null;
  try {
    const constants = requireOptionalNativeModule<{ manifest?: unknown }>('ExponentConstants');
    return embeddedIosBundleId(constants?.manifest, Platform.OS);
  } catch {
    return null;
  }
}

/** 埋め込まれた Bundle ID（設定の画面に出して、どの Build で動いているかを見えるようにする） */
export const DEV_PLAN_EMBEDDED_BUNDLE_ID: string | null = readEmbeddedBundleId();

/** DEV版のプランの切り替えが有効か（DEV旅レートの開発の版だけ true） */
export const DEV_PLAN_SWITCH_ALLOWED: boolean = isDevPlanSwitchAllowed({
  isDev: IS_DEV_BUILD,
  embeddedBundleId: DEV_PLAN_EMBEDDED_BUNDLE_ID,
  proPlusQa: PRO_PLUS_QA,
});

/**
 * 起動時に、前回選んだプランを**同期で**読む（最初の描画から選んだプランで判定する）。有効でない Build では読まない。
 * 無料版の上限の解除を止めるかもここで1回だけ決める（React Compiler は `canSaveEntry(isPro, count)` 等を引数だけで
 * 覚えるので、開いている画面の途中で切り替えると古い判定が残る。だから切り替えはアプリを読み直す・監査 S1）
 */
function readStoredOverrideSync(): DevPlanOverride {
  if (!DEV_PLAN_SWITCH_ALLOWED) return null;
  try {
    return parseDevPlanOverride(Storage.getItemSync(DEV_PLAN_STORAGE_KEY));
  } catch {
    return null; // 読めなければ本物の契約のまま
  }
}

const INITIAL_OVERRIDE: DevPlanOverride = readStoredOverrideSync();
if (DEV_PLAN_SWITCH_ALLOWED) setDevLimitBypassSuspended(INITIAL_OVERRIDE != null);

interface DevPlanStore {
  /** 選んだプラン（null＝切り替えない＝本物の契約）。起動の時に決まり、切り替えるとアプリを読み直す */
  override: DevPlanOverride;
  /** プランを選び直す：保存してからアプリを読み直す（開いている画面の判定を残さない）。有効でない Build では何もしない */
  setOverride: (override: DevPlanOverride) => Promise<void>;
}

export const useDevPlanStore = create<DevPlanStore>((set) => ({
  override: INITIAL_OVERRIDE,
  setOverride: async (override) => {
    if (!DEV_PLAN_SWITCH_ALLOWED) return;
    try {
      if (override == null) Storage.removeItemSync(DEV_PLAN_STORAGE_KEY);
      else Storage.setItemSync(DEV_PLAN_STORAGE_KEY, override);
    } catch {
      // 保存できなくても、読み直さずにこの起動中だけ選んだプランで動かす（次の起動で前の値へ戻る）
      setDevLimitBypassSuspended(override != null);
      set({ override });
      return;
    }
    try {
      await reloadAppAsync('DEV plan switch');
    } catch {
      // 読み直せない時だけ、この場で切り替える（開いている画面は開き直すと新しい判定になる）
      setDevLimitBypassSuspended(override != null);
      set({ override });
    }
  },
}));

/** 機能の制限に使う、選んだプラン（有効でない Build では常に null） */
export function useDevPlanOverride(): DevPlanOverride {
  const override = useDevPlanStore((s) => s.override);
  return DEV_PLAN_SWITCH_ALLOWED ? override : null;
}
