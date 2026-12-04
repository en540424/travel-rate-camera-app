/**
 * 買い物マップの地図（iOS：Apple地図。`provider` 未指定・鍵不要）。
 * 表示するのは保存済みの場所（端末GPS・手入力の座標）だけ。地図検索の結果は保存しない（Apple DPLA §2.5）。
 *
 * react-native-mapsは描画の時に読み込む。地図のnativeを含まない古いBuild（development client等）で
 * 読み込みに失敗しても、アプリ全体を落とさず代替表示（`map-canvas-fallback.tsx`）にする。
 */
import { Component, type ComponentType, type ReactNode } from 'react';
import { StyleSheet } from 'react-native';

import { initialMapRegion } from '@/lib/proplus/places-core';
import { color } from '@/theme/tokens';

// 代替表示は拡張子の無い共通のファイルから（`./map-canvas` は iOS では自分自身に解決される＝PP-Q1）
import { MapCanvasFallback as FallbackCanvas } from './map-canvas-fallback';
import type { MapCanvasProps, MapPin } from './map-canvas.types';

type MapsModule = { default: ComponentType<Record<string, unknown>>; Marker: ComponentType<Record<string, unknown>> };
let maps: MapsModule | null | undefined;

function loadMaps(): MapsModule | null {
  if (maps !== undefined) return maps;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    maps = require('react-native-maps') as MapsModule;
  } catch (e) {
    if (__DEV__) console.warn('[proplus] react-native-maps unavailable', e);
    maps = null;
  }
  return maps;
}

/** 描画時にnativeの地図が見つからない（古いBuild）場合も、代替表示へ切り替える */
class MapErrorBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(e: unknown) {
    if (__DEV__) console.warn('[proplus] map render failed', e);
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

export function MapCanvas(props: MapCanvasProps) {
  const { pins, here, selectedId, onSelect, onDeselect, height = 280, onLongPress, draftPin, focus, center } = props;
  const m = loadMaps();
  if (!m) return <FallbackCanvas {...props} />;
  const MapView = m.default;
  const Marker = m.Marker;
  const points = pins.map((p) => ({ lat: p.lat, lng: p.lng }));
  if (here) points.push({ lat: here.lat, lng: here.lng });
  if (focus) points.push({ lat: focus.lat, lng: focus.lng });
  // 場所の指定で開いた時（center）は、その点のまわりの狭い範囲。無ければ今までと同じ（全部のピンが入る範囲）
  const region = initialMapRegion(points, center);
  return (
    <MapErrorBoundary fallback={<FallbackCanvas {...props} />}>
    <MapView
      // 「現在地」を取り直したら表示範囲を作り直す（initialRegionは初回しか効かないため）
      key={`${here ? `${here.lat.toFixed(4)},${here.lng.toFixed(4)}` : 'no-here'}|${center ? `${center.lat.toFixed(5)},${center.lng.toFixed(5)}` : 'no-center'}`}
      style={[styles.map, { height }]}
      initialRegion={region}
      showsUserLocation={here != null}
      // 長押しで地点を選ぶ（保存はしない。画面が確認してから場所の追加へ）。座標は nativeEvent.coordinate（react-native-maps 1.27 の型）
      onLongPress={
        onLongPress
          ? (e: { nativeEvent: { coordinate: { latitude: number; longitude: number } } }) =>
              onLongPress({ lat: e.nativeEvent.coordinate.latitude, lng: e.nativeEvent.coordinate.longitude })
          : undefined
      }
    >
      {pins.map((p) => (
        <Marker
          key={p.id}
          coordinate={{ latitude: p.lat, longitude: p.lng }}
          title={p.title}
          description={p.subtitle}
          // 色は記録の状態（購入済み・候補・記録なし）のまま。選択中はどの種類でも、ほかのピンを薄くして前面に出す
          // （以前は選択中の色が「記録なし」のピンにしか効かず、購入済み・候補のピンは選んでも見分けが付かなかった・2026-12-02）
          pinColor={PIN_COLOR[p.kind]}
          opacity={selectedId != null && p.id !== selectedId ? 0.45 : 1}
          zIndex={p.id === selectedId ? 10 : 0}
          onPress={() => onSelect?.(p.id)}
          onDeselect={() => onDeselect?.(p.id)}
        />
      ))}
      {draftPin && (
        <Marker
          key="draft"
          coordinate={{ latitude: draftPin.lat, longitude: draftPin.lng }}
          title={draftPin.title}
          pinColor="#2F6FDE"
        />
      )}
    </MapView>
    </MapErrorBoundary>
  );
}

/** ピンの色（`theme/tokens.ts` の purchased・candidate・muted と同じ値。一覧のカードの印もこの3色） */
const PIN_COLOR: Record<MapPin['kind'], string> = { purchased: color.purchased, candidate: color.candidate, place: color.muted };

const styles = StyleSheet.create({ map: { width: '100%', borderRadius: 16 } });
