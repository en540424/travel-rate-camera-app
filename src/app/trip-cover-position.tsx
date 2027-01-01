/** 表紙の「位置を決める」画面。渡す物と結果は `lib/cover-position-session.ts`、切り方の計算は `utils/cover-crop-core.ts` */
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View, type AccessibilityActionEvent } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CoverPhoto, CoverShade, CoverTopShade, lockLoadedImage } from '@/components/domain/TripCover';
import { ThemedText } from '@/components/themed-text';
import { COVER_ASPECT, COVER_HOME, COVER_SCALE, type CoverPlacement } from '@/config/trip-cover';
import { useProPlusAccess } from '@/hooks/use-proplus';
import { alertCoverPickError, removeCoverCopy } from '@/hooks/use-trip-cover-draft';
import { useT } from '@/i18n';
import { currentCoverPosition, deliverCoverPosition, type CoverPositionRequest } from '@/lib/cover-position-session';
import { tryBeginPick } from '@/lib/currency-picker-core';
import type { CoverDraft } from '@/lib/trip-cover-core';
import { coverPhotoUri } from '@/lib/trip-cover-files';
import { pickTripCoverPhoto } from '@/lib/trip-cover-pick';
import { color, coverColor, onTripBase, radius } from '@/theme/tokens';
import { coverRect, moveCover, zoomCover, type CoverSize } from '@/utils/cover-crop-core';

/** 読み上げの上下と、1 回で変える大きさ */
const ZOOM_STEP = 0.25;
const KNOB = 28;
/** 枠の中の文は見え方の見本なので、枠からあふれない大きさで止める */
const FRAME_TEXT_SCALE = 1.35;

/**
 * 下書きと、指の動きの始まり。動かし始めた時の値からの差で計算し、続けて届いても順に当たるよう 1 つの state に持つ。
 * `pan` が null の間に指の位置が届いたら、そこを始まりにする（つまんだ後に 1 本残った時に跳ねない）
 */
type Edit = { draft: CoverDraft; pan: { from: CoverPlacement; tx: number; ty: number } | null; pinch: CoverPlacement | null };
const still = (draft: CoverDraft): Edit => ({ draft, pan: null, pinch: null });

function leave() {
  if (router.canGoBack()) router.back();
  else router.replace('/trip');
}

export default function TripCoverPositionScreen() {
  const [request] = useState(currentCoverPosition);
  useEffect(() => {
    if (request === null) leave();
  }, [request]);
  if (request === null) return <View style={styles.screen} />;
  return <Position request={request} />;
}

function Position({ request }: { request: CoverPositionRequest }) {
  const t = useT();
  const insets = useSafeAreaInsets();
  const large = useWindowDimensions().fontScale >= 1.35;
  const proPlus = useProPlusAccess() === 'full';

  const [edit, setEdit] = useState<Edit>(() => still(request.draft));
  const { draft } = edit;
  const uri = draft.source.kind === 'picked' ? draft.source.uri : coverPhotoUri(draft.source.photo);
  const [measured, setMeasured] = useState<{ uri: string; size: CoverSize } | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  /** 「別の写真」を選んで、読み込みが終わるまで（前の写真に決めて、選んだ写真を失わない） */
  const [picking, setPicking] = useState(false);
  const [area, setArea] = useState<CoverSize | null>(null);
  const [track, setTrack] = useState(0);
  const unreadable = uri === null || failed === uri;
  const size = !unreadable && measured?.uri === uri ? measured.size : null;

  // 高さが足りない時は幅を詰める（下のボタンは動かさない）
  const width = area === null ? 0 : Math.max(0, Math.min(area.width - 32, 480, (area.height - 16) * COVER_ASPECT));
  const frame: CoverSize = { width, height: width / COVER_ASPECT };
  const origin = area === null ? { left: 0, top: 0 } : { left: (area.width - frame.width) / 2, top: (area.height - frame.height) / 2 };
  const behind = size === null ? null : coverRect(frame, size, draft);

  /** この画面で選んだ写し。渡さなかった物は閉じる時に消す */
  const ownRef = useRef(new Set<string>());
  const deliveredRef = useRef<string | null>(null);
  const leavingRef = useRef(false);
  const pickingRef = useRef(false);
  const aliveRef = useRef(true);
  const behindRef = useRef<Image>(null);
  // 「これにする」を押せない理由を、写真ごとに 1 回知らせる
  const toldRef = useRef<string | null>(null);
  useEffect(() => {
    if (!unreadable || toldRef.current === (uri ?? '')) return;
    toldRef.current = uri ?? '';
    alertCoverPickError(t, { key: 'proplus.attachments.error.pickFailed' });
  }, [unreadable, uri, t]);
  useEffect(() => {
    aliveRef.current = true;
    const own = ownRef.current;
    return () => {
      aliveRef.current = false;
      own.forEach((copy) => { if (copy !== deliveredRef.current) removeCoverCopy(copy); });
    };
  }, []);

  const place = (move: (from: Edit, size: CoverSize) => CoverPlacement) => {
    if (size === null) return;
    setEdit((prev) => {
      const { x, y, scale } = move(prev, size);
      return { ...prev, draft: { ...prev.draft, x, y, scale } };
    });
  };
  const zoomTo = (next: (scale: number) => number) => place((from, photo) => zoomCover(frame, photo, from.draft, next(from.draft.scale)));

  // 2 本の指の間は、1 本の指の動きを当てない（大きさと中心を取り合わない）
  const pan = Gesture.Pan()
    .maxPointers(1)
    .runOnJS(true)
    .enabled(size !== null)
    .onStart(() => setEdit((prev) => ({ ...prev, pan: { from: prev.draft, tx: 0, ty: 0 } })))
    .onUpdate(({ translationX, translationY }) => {
      if (size === null) return;
      setEdit((prev) => {
        if (prev.pinch !== null) return prev;
        if (prev.pan === null) return { ...prev, pan: { from: prev.draft, tx: translationX, ty: translationY } };
        const { from, tx, ty } = prev.pan;
        const { x, y } = moveCover(frame, size, from, translationX - tx, translationY - ty);
        return { ...prev, draft: { ...prev.draft, x, y } };
      });
    });
  const pinch = Gesture.Pinch()
    .runOnJS(true)
    .enabled(size !== null)
    .onStart(() => setEdit((prev) => ({ ...prev, pinch: prev.draft })))
    .onUpdate((event) => place((from, photo) => zoomCover(frame, photo, from.pinch ?? from.draft, (from.pinch ?? from.draft).scale * event.scale)))
    .onFinalize(() => setEdit((prev) => (prev.pinch === null ? prev : still(prev.draft))));
  const slideTo = (x: number) => {
    const length = track - KNOB;
    if (length <= 0) return;
    const ratio = Math.min(1, Math.max(0, (x - KNOB / 2) / length));
    zoomTo(() => COVER_SCALE.min + ratio * (COVER_SCALE.max - COVER_SCALE.min));
  };
  const slide = Gesture.Pan()
    .minDistance(0)
    .runOnJS(true)
    .enabled(size !== null)
    .onStart((event) => slideTo(event.x))
    .onUpdate((event) => slideTo(event.x));

  async function another() {
    if (leavingRef.current || !tryBeginPick(pickingRef)) return;
    setPicking(true);
    const picked = await pickTripCoverPhoto().finally(() => {
      pickingRef.current = false;
      if (aliveRef.current) setPicking(false);
    });
    if (!aliveRef.current || leavingRef.current) {
      if (picked.kind === 'picked') removeCoverCopy(picked.uri);
      return;
    }
    if (picked.kind === 'failed') alertCoverPickError(t, picked.error);
    if (picked.kind !== 'picked') return;
    ownRef.current.add(picked.uri);
    const next: CoverDraft = { source: { kind: 'picked', uri: picked.uri, ext: picked.ext }, x: 0.5, y: 0.5, scale: 1 };
    setEdit(still(next));
  }

  function cancel() {
    if (leavingRef.current) return;
    leavingRef.current = true;
    leave();
  }

  function use() {
    if (leavingRef.current || pickingRef.current || size === null) return;
    leavingRef.current = true;
    if (deliverCoverPosition(draft) && draft.source.kind === 'picked') deliveredRef.current = draft.source.uri;
    leave();
  }

  function onAccessibilityAction({ nativeEvent: { actionName } }: AccessibilityActionEvent) {
    if (actionName === 'increment') zoomTo((scale) => scale + ZOOM_STEP);
    if (actionName === 'decrement') zoomTo((scale) => scale - ZOOM_STEP);
  }

  const knobLeft = Math.max(0, track - KNOB) * ((draft.scale - COVER_SCALE.min) / (COVER_SCALE.max - COVER_SCALE.min));

  return (
    <View style={[styles.screen, { paddingTop: insets.top, paddingBottom: insets.bottom + 12 }]}>
      <StatusBar style="light" />
      <View style={large ? styles.headerLarge : styles.header}>
        <Pressable onPress={cancel} accessibilityRole="button" style={styles.cancel}>
          <ThemedText style={styles.cancelText}>{t('trip.cover.position.cancel')}</ThemedText>
        </Pressable>
        <ThemedText style={[styles.title, !large && styles.titleInRow]} accessibilityRole="header">{t('trip.cover.position.title')}</ThemedText>
        {/* 題を真ん中に置くための、左の「やめる」と同じ幅の空き */}
        {!large && <View style={styles.cancel} />}
      </View>

      <GestureDetector gesture={Gesture.Simultaneous(pan, pinch)}>
        <View
          collapsable={false}
          style={styles.area}
          onLayout={({ nativeEvent: { layout } }) => setArea({ width: layout.width, height: layout.height })}
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel={t('trip.cover.position.zoom')}
          accessibilityValue={{ text: `${Math.round(draft.scale * 100)}%` }}
          accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
          onAccessibilityAction={onAccessibilityAction}>
          {behind !== null && uri !== null && (
            <Image
              key={uri}
              ref={behindRef}
              source={{ uri }}
              contentFit="fill"
              allowDownscaling={false}
              onLoad={() => lockLoadedImage(behindRef.current)}
              style={[styles.behind, behind, { left: origin.left + behind.left, top: origin.top + behind.top }]}
            />
          )}
          {width > 0 && (
            <View style={[styles.frame, origin, frame]}>
              {uri !== null && !unreadable && (
                <CoverPhoto
                  uri={uri}
                  x={draft.x}
                  y={draft.y}
                  scale={draft.scale}
                  live
                  onSize={(next) => setMeasured((prev) => (prev?.uri === uri ? prev : { uri, size: next }))}
                  onError={() => setFailed(uri)}
                />
              )}
              <CoverTopShade />
              <CoverShade fade={COVER_HOME.fade} style={styles.shade}>
                <View style={styles.texts}>
                  {request.name !== '' && (
                    <ThemedText style={styles.name} numberOfLines={2} maxFontSizeMultiplier={FRAME_TEXT_SCALE}>{request.name}</ThemedText>
                  )}
                  <ThemedText style={styles.meta} maxFontSizeMultiplier={FRAME_TEXT_SCALE}>{request.meta}</ThemedText>
                </View>
                {proPlus && (
                  // 旅行ホームで「次の予定」が重なる高さ（幅 390 の時の値を枠に合わせる）
                  <View style={{ minHeight: (COVER_HOME.overlap * width) / 390 }}>
                    <View style={styles.dotted} />
                    <ThemedText style={styles.cardHint} maxFontSizeMultiplier={FRAME_TEXT_SCALE}>{t('trip.cover.position.cardHint')}</ThemedText>
                  </View>
                )}
              </CoverShade>
              {/* 枠の線は上に重ねる（写真の置き場の大きさを変えない） */}
              <View pointerEvents="none" style={styles.border} />
            </View>
          )}
        </View>
      </GestureDetector>

      {/* 大きさのつまみ。読み上げは上の枠が持つ */}
      <View style={styles.sliderRow} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <GestureDetector gesture={slide}>
          <View collapsable={false} style={styles.slider} onLayout={({ nativeEvent: { layout } }) => setTrack(layout.width)}>
            <View style={styles.track} />
            <View style={[styles.knob, { left: knobLeft }]} />
          </View>
        </GestureDetector>
      </View>

      <View style={large ? styles.footerLarge : styles.footer}>
        <Pressable
          onPress={() => { void another(); }}
          disabled={picking}
          accessibilityRole="button"
          accessibilityState={{ disabled: picking, busy: picking }}
          style={({ pressed }) => [styles.btn, !large && styles.btnShare, styles.another, pressed && styles.pressed, picking && styles.disabled]}>
          <ThemedText style={styles.btnText}>{t(picking ? 'proplus.ui.loading' : 'trip.cover.position.another')}</ThemedText>
        </Pressable>
        <Pressable
          onPress={use}
          disabled={size === null || picking}
          accessibilityRole="button"
          accessibilityState={{ disabled: size === null || picking }}
          style={({ pressed }) => [styles.btn, !large && styles.btnShare, styles.use, pressed && styles.pressed, (size === null || picking) && styles.disabled]}>
          <ThemedText style={styles.btnText}>{t('trip.cover.position.use')}</ThemedText>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: coverColor.base },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, gap: 8 },
  headerLarge: { paddingHorizontal: 12, alignItems: 'flex-start' },
  cancel: { minWidth: 72, minHeight: 44, justifyContent: 'center' },
  cancelText: { fontSize: 15, fontWeight: '600', color: onTripBase.text },
  title: { fontSize: 16, fontWeight: '700', color: onTripBase.text },
  titleInRow: { flex: 1, textAlign: 'center' },
  area: { flex: 1, overflow: 'hidden' },
  behind: { position: 'absolute', opacity: 0.35 },
  frame: { position: 'absolute', borderRadius: 14, overflow: 'hidden', justifyContent: 'flex-end' },
  shade: { paddingHorizontal: 16 },
  texts: { paddingBottom: COVER_HOME.textGap, gap: 2 },
  name: { fontSize: COVER_HOME.nameSize, lineHeight: COVER_HOME.nameLine, fontWeight: '700', color: onTripBase.text },
  meta: { fontSize: 13, lineHeight: 18, fontWeight: '500', color: onTripBase.text },
  dotted: { height: 2, borderWidth: 1, borderStyle: 'dashed', borderColor: onTripBase.text },
  cardHint: { fontSize: 11, lineHeight: 15, fontWeight: '600', color: onTripBase.text, textAlign: 'center', paddingVertical: 4 },
  border: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, borderWidth: 2, borderRadius: 14, borderColor: onTripBase.text },
  sliderRow: { paddingHorizontal: 32, paddingVertical: 4 },
  slider: { height: 44, justifyContent: 'center' },
  track: { height: 4, borderRadius: 2, backgroundColor: coverColor.buttonLine },
  knob: { position: 'absolute', top: (44 - KNOB) / 2, width: KNOB, height: KNOB, borderRadius: KNOB / 2, backgroundColor: onTripBase.text },
  footer: { flexDirection: 'row', gap: 10, paddingHorizontal: 18 },
  footerLarge: { gap: 10, paddingHorizontal: 18 },
  btn: { minHeight: 50, borderRadius: radius.button, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12, paddingVertical: 10 },
  btnShare: { flex: 1, minWidth: 0 },
  another: { borderWidth: 1.5, borderColor: coverColor.buttonLine },
  use: { backgroundColor: color.primary },
  btnText: { fontSize: 15, fontWeight: '700', color: onTripBase.text, textAlign: 'center' },
  pressed: { opacity: 0.85 },
  disabled: { opacity: 0.4 },
});
