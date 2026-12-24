/**
 * 添付の画像の追加の流れ（W-17）を React の状態・画像を選ぶ道具・store の `addAttachmentFile`・画面遷移に結ぶ**薄い** hook。
 * **判断は `lib/proplus/attachments-screen-core.ts` の `runImageAdd`（題名の確かめ・選ぶ・依頼を作る・追加・失敗の文）と、
 * `screen-flow-core.ts` の `runApplyFlow`（門・忙しい印・旅行の確かめ・結果での分岐）にあり、ここは道具を渡すだけ**（`use-apply-flow.ts` と同じ作り。
 * 違いは、`apply` の代わりに画像を選んで `addAttachmentFile` を呼ぶこと）。この hook の本文は `hook-frozen-bodies.mjs` と文ごとに比べて固定している
 * （直す時は `node src/lib/proplus/hook-freeze.mjs` の出力を見て期待値も直す）。
 *
 * 画像は**縮めずそのまま**（`quality: 1`・編集なし・1枚）選ぶ。iOS の写真の選択は PHPicker で、写真へのアクセスの許可を求めない見込み（実機では未確認＝TEST_CHECKLIST #149 確認⑧）。
 * ただし Info.plist には写真の文（`NSPhotoLibraryUsageDescription`）が要る（App Store の静的な確認）ので、`app.json` の `photosPermission` と
 * `locales/ios/*.json` の写真の文は、この用途（旅行の添付）も言う（GX-17p 中②。`scripts/i18n/permission-uses-core.mjs` の用途の表が、この hook の行を固定している）。
 * 選んだ画像のファイル名・URI・中身をログへ出さない。
 */
import { launchImageLibraryAsync, type ImagePickerOptions } from 'expo-image-picker';
import { router, useFocusEffect, useNavigation, type Href } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';

import { useTripReader } from '@/hooks/use-trip-reader';
import { useT } from '@/i18n';
import { runImageAdd } from '@/lib/proplus/attachments-screen-core';
import type { AttachmentOwner } from '@/lib/proplus/proplus-v2-core';
import { buildApplyFlowDeps, createBusyGate, createLeaveDeferral, resumeDeferredLeave, runApplyFlow, type FlowTools } from '@/lib/proplus/screen-flow-core';
import { useProPlusStore } from '@/stores/proplus-store';

/** 縮めない・編集しない・1枚（`quality` を下げると画像を作り直す＝縮めることになる） */
const PICKER_OPTIONS: ImagePickerOptions = { mediaTypes: ['images'], allowsMultipleSelection: false, allowsEditing: false, quality: 1 };

export function useAttachmentImageAdd(args: { fallback?: Href } = {}) {
  const t = useT();
  const navigation = useNavigation();
  const addAttachmentFile = useProPlusStore((s) => s.addAttachmentFile);
  const { readAllTrips } = useTripReader();
  const gate = useRef(createBusyGate());
  const deferral = useRef(createLeaveDeferral());
  const fallback = useRef<Href>('/proplus/attachments');
  useEffect(() => {
    fallback.current = args.fallback ?? '/proplus/attachments';
  });
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [, setDeleting] = useState(false);
  const fallbackError = t('proplus.error.saveFailed');
  const unavailableError = t('proplus.error.tripGone');

  const tools = useCallback((): FlowTools<Href> => ({
    gate: gate.current,
    deferral: deferral.current,
    readTrips: readAllTrips,
    isFocused: () => navigation.isFocused(),
    getStackIndex: () => navigation.getState()?.index,
    getFallback: () => fallback.current,
    back: () => router.back(),
    replace: (href) => router.replace(href),
    fallbackError,
    unavailableError,
    setBusy,
    setErrors,
    setDeleting,
    consumeShared: () => {}, // 共有の受け箱は使わない（`sharedItemId` を渡さない）
  }), [readAllTrips, navigation, fallbackError, unavailableError]);

  useFocusEffect(useCallback(() => {
    resumeDeferredLeave(tools());
  }, [tools]));

  const add = useCallback((req: { tripId: number; owner: AttachmentOwner; title: string }): void => {
    void runApplyFlow(buildApplyFlowDeps(
      tools(),
      () => runImageAdd({ pick: () => launchImageLibraryAsync(PICKER_OPTIONS), add: addAttachmentFile }, req, t),
      { leaveOnSuccess: true, requireTripId: req.tripId },
    ));
  }, [addAttachmentFile, tools, t]);

  return { busy, errors, add };
}
