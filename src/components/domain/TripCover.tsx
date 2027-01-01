/**
 * 旅行の表紙の写真を出す部品（`design/trip-cover-design-2027-01.md` §4）。切り方は `utils/cover-crop-core.ts`。
 * 置く側は、まず `useTripCover` で「写真を出すか」を決め、出す時だけ高さを写真の形にする（読み込みを待って高さを変えない）。
 */
import { Image } from 'expo-image';
import { useRef, useState, type ReactNode } from 'react';
import { Platform, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { tripCoverOf, type CoverPlacement, type TripCoverFields } from '@/config/trip-cover';
import { coverPhotoUri } from '@/lib/trip-cover-files';
import { coverColor } from '@/theme/tokens';
import { coverRect, type CoverSize } from '@/utils/cover-crop-core';

export type CoverView = CoverPlacement & { uri: string };

/** 読み込んだ写真の縦横。同じ写真を次に出す時、測り直しを待たない */
const SIZES = new Map<string, CoverSize>();

/** この旅行の表紙（無い・ファイルが読めない時は null＝旅行の色を出す）。`onError` は `CoverPhoto` へ渡す */
export function useTripCover(trip: TripCoverFields | null | undefined): { cover: CoverView | null; onError: () => void } {
  const cover = tripCoverOf(trip);
  const uri = cover === null ? null : coverPhotoUri(cover.photo);
  // 読めなかった写真の名前で持つ（別の写真へ替えたら、また出してみる）
  const [failed, setFailed] = useState<string | null>(null);
  const shown = cover !== null && uri !== null && failed !== uri ? { uri, x: cover.x, y: cover.y, scale: cover.scale } : null;
  return { cover: shown, onError: () => setFailed(uri) };
}

/** 読み込んだ写真を固定する：置く大きさが変わるたびの読み直しを止める（iPhone。Web の部品には無い） */
export function lockLoadedImage(image: { lockResourceAsync?: () => Promise<void> } | null): void {
  try {
    void image?.lockResourceAsync?.()?.catch(() => undefined);
  } catch {
    // 固定できなくても、写真は出る
  }
}

/** 写真だけ。親の形いっぱいに置く（親は `overflow: 'hidden'` と、読み込むまでの地の色を持つ）。写真は飾りなので読み上げない */
export function CoverPhoto({ uri, x, y, scale, onError, onSize, live = false }: CoverView & {
  onError?: () => void;
  /** 指で動かし続ける画面：置く大きさに合わせて縮めず、読み込んだら固定する */
  live?: boolean;
  /** 写真の縦横が分かった時（位置を決める画面が、指の動きの計算に使う） */
  onSize?: (size: CoverSize) => void;
}) {
  const [frame, setFrame] = useState<CoverSize | null>(null);
  const image = useRef<Image>(null);
  const [measured, setMeasured] = useState<{ uri: string; size: CoverSize } | null>(null);
  const size = measured?.uri === uri ? measured.size : (SIZES.get(uri) ?? null);
  const rect = frame !== null && size !== null ? coverRect(frame, size, { x, y, scale }) : null;
  return (
    <View
      pointerEvents="none"
      style={styles.fill}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      onLayout={({ nativeEvent: { layout } }) =>
        setFrame((prev) => (prev?.width === layout.width && prev.height === layout.height ? prev : { width: layout.width, height: layout.height }))}>
      <Image
        // 写真が替わったら作り直す（固定を外し、前の写真の遅れた知らせを受けない）
        key={uri}
        ref={image}
        source={{ uri }}
        // 縦横が分かるまでは見せない（中心がずれた写真を一瞬出さない）
        style={rect === null ? styles.measuring : [styles.photo, rect]}
        contentFit="fill"
        allowDownscaling={!live}
        onLoad={({ source }) => {
          const next = { width: source.width, height: source.height };
          if (!(next.width > 0 && next.height > 0)) return;
          SIZES.set(uri, next);
          // 置く大きさが変わるたびに届くので、同じ写真なら作り直さない
          setMeasured((prev) => (prev?.uri === uri ? prev : { uri, size: next }));
          onSize?.(next);
          if (live) lockLoadedImage(image.current);
        }}
        onError={onError}
      />
    </View>
  );
}

/** だんだん薄くなる重ね。Web は `backgroundImage`、iPhone は React Native の同じ書き方の別の名前 */
function gradient(value: string): ViewStyle {
  return Platform.OS === 'web' ? ({ backgroundImage: value } as ViewStyle) : { experimental_backgroundImage: value };
}

/** 文字の後ろの 60% と、その上の薄くなる帯（高さ `fade`）。中身の高さに合わせて伸びる */
export function CoverShade({ fade, style, children }: { fade: number; style?: StyleProp<ViewStyle>; children: ReactNode }) {
  return (
    <View style={[styles.shade, style]}>
      <View pointerEvents="none" style={[styles.fade, { top: -fade, height: fade }, FADE_UP]} />
      {children}
    </View>
  );
}

/** 時計の後ろ（旅行ホームの写真の上の端）：43pt までは 60%、92pt で透明 */
export function CoverTopShade() {
  return (
    <View pointerEvents="none" style={styles.top}>
      <View style={styles.topSolid} />
      <View style={[styles.topFade, FADE_DOWN]} />
    </View>
  );
}

const TOP_SOLID = 43;
const TOP_END = 92;
// 途中の 22% は、仕様の「66pt の帯の 32pt の所」
const FADE_UP = gradient(`linear-gradient(to top, ${coverColor.shade} 0%, ${coverColor.fadeMid} 48%, ${coverColor.fadeEnd} 100%)`);
const FADE_DOWN = gradient(`linear-gradient(to bottom, ${coverColor.shade} 0%, ${coverColor.fadeEnd} 100%)`);

const styles = StyleSheet.create({
  fill: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, overflow: 'hidden' },
  photo: { position: 'absolute' },
  measuring: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, opacity: 0 },
  shade: { backgroundColor: coverColor.shade },
  fade: { position: 'absolute', left: 0, right: 0 },
  top: { position: 'absolute', left: 0, right: 0, top: 0 },
  topSolid: { height: TOP_SOLID, backgroundColor: coverColor.shade },
  topFade: { height: TOP_END - TOP_SOLID },
});
