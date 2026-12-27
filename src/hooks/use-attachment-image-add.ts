/**
 * 添付の画像の追加の流れ（W-17・PP-07 のカメラ）を React の状態・画像を選ぶ道具と撮る道具・store の `addAttachmentFile`・画面遷移に結ぶ**薄い** hook。
 * **判断は `lib/proplus/attachments-screen-core.ts` の `runImageAdd`（題名の確かめ・選ぶ・依頼を作る・追加・失敗の文）と、
 * `screen-flow-core.ts` の `runApplyFlow`（門・忙しい印・旅行の確かめ・結果での分岐）にあり、ここは道具を渡すだけ**（`use-apply-flow.ts` と同じ作り。
 * 違いは、`apply` の代わりに画像を選んで `addAttachmentFile` を呼ぶこと）。この hook の本文は `hook-frozen-bodies.mjs` と文ごとに比べて固定している
 * （直す時は `node src/lib/proplus/hook-freeze.mjs` の出力を見て期待値も直す）。
 *
 * 撮って追加（`capture`）も同じ流れで、`pick` だけが違う（`pickFromCamera`：許可 → 撮る）。撮った写真は「写真」アプリへ保存しない（部品は `cache` に置くだけ）。
 * 撮ったのに足せなかった 1 枚は、この画面に居る間だけ持ち、撮らずにもう一度追加できる（`retry`）。画面が前面でなくなる・別の写真を足せた・撮り直しで足せなかった時は入れ替わる（もう一度が失敗した時は、持ったまま）。
 * 足せた後は、その 1 つの写し（`cache/ImagePicker`）を消す。
 *
 * 画像は、`quality: 1`・編集なし・1枚で選び、保存の前に 1 回だけ小さくする（`shrinkImage`。部品が無い時はそのまま）。iOS の写真の選択は PHPicker で、写真へのアクセスの許可を求めない見込み（実機では未確認＝TEST_CHECKLIST #149 確認⑧）。
 * ただし Info.plist には写真の文（`NSPhotoLibraryUsageDescription`）が要る（App Store の静的な確認）ので、`app.json` の `photosPermission` と
 * `locales/ios/*.json` の写真の文は、この用途（旅行の添付）も言う（GX-17p 中②。`scripts/i18n/permission-uses-core.mjs` の用途の表が、この hook の行を固定している）。
 * 選んだ画像のファイル名・URI・中身をログへ出さない。
 */
import { launchCameraAsync, launchImageLibraryAsync, requestCameraPermissionsAsync, type ImagePickerOptions } from 'expo-image-picker';
import { router, useFocusEffect, useNavigation, type Href } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';

import { useTripReader } from '@/hooks/use-trip-reader';
import { useT } from '@/i18n';
import { showCameraDeniedAlert } from '@/lib/camera-denied-alert';
import { removePickedImageCopy } from '@/lib/proplus/attachment-share';
import { keptShotKey, pickFromCamera, runImageAdd, type KeptShot, type PickImageResult } from '@/lib/proplus/attachments-screen-core';
import { shrinkImage } from '@/lib/proplus/attachments-shrink-core';
import { imageShrinkBridge } from '@/lib/proplus/image-shrink-bridge';
import type { AttachmentOwner } from '@/lib/proplus/proplus-v2-core';
import { buildApplyFlowDeps, createBusyGate, createLeaveDeferral, resumeDeferredLeave, runApplyFlow, type FlowTools } from '@/lib/proplus/screen-flow-core';
import { useProPlusStore } from '@/stores/proplus-store';

/** 編集しない・1枚。`quality` は 1（ここで作り直さず、小さくするのは保存の前の 1 回だけ） */
const PICKER_OPTIONS: ImagePickerOptions = { mediaTypes: ['images'], allowsMultipleSelection: false, allowsEditing: false, quality: 1 };
/** 後で小さくできる時は 1（二重に圧縮しない）。できない時は、1 だと 10MB を超えて断られやすいので、ほかの撮影と同じ 0.8 */
function cameraOptions(): ImagePickerOptions {
  return { mediaTypes: ['images'], quality: imageShrinkBridge() === null ? 0.8 : 1, allowsEditing: false };
}

/** 撮って追加する入口を出すか。Web は画像を保存できないので出さない */
export function cameraAddAvailable(): boolean {
  return Platform.OS !== 'web';
}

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
  const [source, setSource] = useState<'library' | 'camera' | 'kept'>('library');
  const [shot, setShot] = useState<KeptShot | null>(null);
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

  // 前面でなくなったら、持っている 1 枚は捨てる
  useFocusEffect(useCallback(() => () => setShot(null), []));

  /** 選ぶ・撮る・撮った写真をもう一度、で同じ流れ（違うのは `pick` だけ）。`from` は回る印を出すボタン（門を通った時だけ変わる） */
  const run = useCallback((req: { tripId: number; owner: AttachmentOwner; title: string }, pick: () => Promise<PickImageResult>, from: 'library' | 'camera' | 'kept'): void => {
    void runApplyFlow(buildApplyFlowDeps(
      tools(),
      () => {
        setSource(from);
        const bridge = imageShrinkBridge();
        const shrink = bridge === null ? undefined : (source: Parameters<typeof shrinkImage>[1]) => shrinkImage(bridge, source);
        const settled = async (picked: PickImageResult, sourceUri: string, added: boolean) => {
          if (added) {
            setShot(null);
            await removePickedImageCopy(sourceUri);
          } else if (from === 'camera' && navigation.isFocused()) {
            setShot({ picked, key: keptShotKey(req.tripId, req.owner) });
          }
        };
        return runImageAdd({ pick, add: addAttachmentFile, shrink, settled }, req, t);
      },
      { leaveOnSuccess: true, requireTripId: req.tripId },
    ));
  }, [addAttachmentFile, navigation, tools, t]);

  const add = useCallback((req: { tripId: number; owner: AttachmentOwner; title: string }): void => {
    run(req, () => launchImageLibraryAsync(PICKER_OPTIONS), 'library');
  }, [run]);

  const capture = useCallback((req: { tripId: number; owner: AttachmentOwner; title: string }): void => {
    run(req, () => pickFromCamera({
      request: () => requestCameraPermissionsAsync(),
      launch: () => launchCameraAsync(cameraOptions()),
      onDenied: (canAskAgain) => showCameraDeniedAlert(t, canAskAgain),
    }), 'camera');
  }, [run, t]);

  const retry = useCallback((req: { tripId: number; owner: AttachmentOwner; title: string }): void => {
    if (shot === null || shot.key !== keptShotKey(req.tripId, req.owner)) return;
    run(req, () => Promise.resolve(shot.picked), 'kept');
  }, [run, shot]);

  return { busy, capturing: source === 'camera', retrying: source === 'kept', keptKey: shot?.key ?? null, errors, add, capture, retry };
}
