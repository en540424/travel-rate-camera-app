/**
 * 旅行を作る・編集の画面の「表紙」の下書き（`design/trip-cover-design-2027-01.md` §2・§4）。
 * 写真を選ぶ→位置を決める画面→保存の流れと、選んだ写し（キャッシュ）の片付けを持つ。判断は `trip-cover-core.ts`。
 */
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Keyboard } from 'react-native';

import type { TripCoverFields } from '@/config/trip-cover';
import { useDiscardUnsavedPhoto } from '@/hooks/use-discard-unsaved-photo';
import { useTrips } from '@/hooks/use-trips';
import { useT, type TypedTranslator } from '@/i18n';
import { openCoverPosition } from '@/lib/cover-position-session';
import { tryBeginPick } from '@/lib/currency-picker-core';
import { removePickedImageCopy } from '@/lib/proplus/attachment-share';
import { imageShrinkBridge } from '@/lib/proplus/image-shrink-bridge';
import { coverDraftOf, newCoverPhotoName, sameCoverDraft, saveTripCover, type CoverDraft, type CoverPickError } from '@/lib/trip-cover-core';
import { coverPhotoUri, storeCoverPhoto } from '@/lib/trip-cover-files';
import { pickTripCoverPhoto } from '@/lib/trip-cover-pick';

/** 選んだ写しを消す（選ぶ部品の写しと、小さくした写し。どちらでもない物には触れない） */
export function removeCoverCopy(uri: string): void {
  void removePickedImageCopy(uri);
  void imageShrinkBridge()?.discard(uri);
}

export function alertCoverPickError(t: TypedTranslator, error: CoverPickError): void {
  Alert.alert(t('trip.cover.label'), t(error.key, { maxMb: 'maxMb' in error ? error.maxMb : 0 }), [{ text: t('common.ok') }]);
}

/** 位置を決める画面の写真に重ねる文 */
export type CoverPreviewText = { name: string; meta: string };

type Edited = { tripId: number | null; draft: CoverDraft | null; undo: CoverDraft | null };
/** この画面で最後に保存した内容。`result` が無いのは書けなかった時（DB の中身が分からない） */
type Written = { tripId: number; input: CoverDraft | null; result?: CoverDraft | null };

export function useTripCoverDraft(trip: (TripCoverFields & { id: number }) | null | undefined) {
  const t = useT();
  const { setTripCover, readTripCoverPhoto, tripCoverSupported } = useTrips();
  const discardUnsavedPhoto = useDiscardUnsavedPhoto();
  const tripId = trip?.id ?? null;
  // 触るまでは保存してある表紙を出す（行が後から届く・別の旅行に替わる）
  const [edited, setEdited] = useState<Edited | null>(null);
  const current = edited !== null && edited.tripId === tripId ? edited : null;
  const draft = current !== null ? current.draft : coverDraftOf(trip);

  const [supported, setSupported] = useState(false);
  const [checkSupported] = useState(() => tripCoverSupported);
  const [saving, setSaving] = useState(false);
  /** 選ぶ画面を開いてから、結果を受け終わるまで（写真の読み込みに時間がかかる間、画面を覆う） */
  const [picking, setPicking] = useState(false);

  const aliveRef = useRef(true);
  const savingRef = useRef(false);
  const writtenRef = useRef<Written | null>(null);
  const copiesRef = useRef(new Set<string>());
  /** 選ぶ画面か位置の画面を開いている間は、2 つ目を開かない */
  const openRef = useRef(false);
  const cancelRequestRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    aliveRef.current = true;
    const copies = copiesRef.current;
    return () => {
      aliveRef.current = false;
      cancelRequestRef.current?.();
      // 保存の途中なら、写し終えた後に保存の側が消す
      if (!savingRef.current) copies.forEach(removeCoverCopy);
    };
  }, []);

  useEffect(() => {
    let alive = true;
    void checkSupported().then((ok) => { if (alive) setSupported(ok === true); }).catch(() => undefined);
    return () => { alive = false; };
  }, [checkSupported]);

  useFocusEffect(
    useCallback(() => {
      openRef.current = false;
      cancelRequestRef.current?.();
    }, []),
  );

  function openPosition(from: CoverDraft, preview: CoverPreviewText) {
    cancelRequestRef.current?.();
    cancelRequestRef.current = openCoverPosition({
      draft: from,
      ...preview,
      onDone: (next) => {
        if (next.source.kind === 'picked') copiesRef.current.add(next.source.uri);
        setEdited({ tripId, draft: next, undo: null });
      },
    });
    router.push('/trip-cover-position');
  }

  async function pick(preview: CoverPreviewText) {
    if (savingRef.current || !tryBeginPick(openRef)) return;
    Keyboard.dismiss();
    setPicking(true);
    let picked: Awaited<ReturnType<typeof pickTripCoverPhoto>>;
    try {
      picked = await pickTripCoverPhoto();
    } catch (error) {
      openRef.current = false;
      throw error;
    } finally {
      if (aliveRef.current) setPicking(false);
    }
    if (!aliveRef.current) {
      if (picked.kind === 'picked') removeCoverCopy(picked.uri);
      return;
    }
    if (picked.kind !== 'picked') {
      // 選ぶ画面が閉じても画面の focus は変わらないので、ここで戻す
      openRef.current = false;
      if (picked.kind === 'failed') alertCoverPickError(t, picked.error);
      return;
    }
    copiesRef.current.add(picked.uri);
    openPosition({ source: { kind: 'picked', uri: picked.uri, ext: picked.ext }, x: 0.5, y: 0.5, scale: 1 }, preview);
  }

  function adjust(preview: CoverPreviewText) {
    if (draft === null || savingRef.current || !tryBeginPick(openRef)) return;
    openPosition(draft, preview);
  }

  /**
   * 画面の保存の始めに呼ぶ。写真か位置の画面を開いている間と、もう止めている間は null（保存を始めない）。
   * 返す関数を呼ぶまで、表紙の操作を受けず、画面が離れても写しを残す。`leaving`：呼んだ後に画面を閉じる
   */
  function hold(): ((leaving?: boolean) => void) | null {
    if (openRef.current || savingRef.current) return null;
    savingRef.current = true;
    setSaving(true);
    return (leaving = false) => {
      savingRef.current = false;
      if (!aliveRef.current) copiesRef.current.forEach(removeCoverCopy);
      else if (!leaving) setSaving(false);
    };
  }

  const remove = () => {
    if (!savingRef.current) setEdited({ tripId, draft: null, undo: draft });
  };
  const undo = () => {
    if (!savingRef.current && current?.undo) setEdited({ tripId, draft: current.undo, undo: null });
  };

  /** 旅行 `id` の表紙を保存する。書く物が無ければ何もしないで true。投げない */
  async function save(id: number): Promise<boolean> {
    const written = writtenRef.current?.tripId === id ? writtenRef.current : null;
    let next = draft;
    if (written === null) {
      if (sameCoverDraft(draft, trip?.id === id ? coverDraftOf(trip) : null)) return true;
    } else if (written.result !== undefined) {
      if (sameCoverDraft(draft, written.input)) return true;
      // 位置だけを直した写真は、写し直さない
      if (draft?.source.kind === 'picked' && written.input?.source.kind === 'picked' && draft.source.uri === written.input.source.uri && written.result !== null) {
        next = { ...draft, source: written.result.source };
      }
    }
    const result = await saveTripCover(
      {
        readPhoto: readTripCoverPhoto,
        store: storeCoverPhoto,
        write: setTripCover,
        discard: (photo) => discardUnsavedPhoto(coverPhotoUri(photo) ?? undefined),
        newName: (ext) => newCoverPhotoName(ext, Date.now(), Math.random()),
      },
      id,
      next,
    );
    writtenRef.current = result.ok ? { tripId: id, input: draft, result: result.draft } : { tripId: id, input: draft };
    // 保存した後は、消えた写真へ戻せないようにする
    if (aliveRef.current && result.ok) setEdited((prev) => (prev === null ? null : { ...prev, undo: null }));
    return result.ok;
  }

  return { supported, saving, draft, removed: current !== null && current.draft === null && current.undo !== null, picking, pick, adjust, remove, undo, save, hold };
}

export type TripCoverDraftState = ReturnType<typeof useTripCoverDraft>;
