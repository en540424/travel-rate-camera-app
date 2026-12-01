/**
 * 地図（Web）。Web では地図を出さず代替表示（`map-canvas-fallback.tsx`）を使う。iOS・Android は `map-canvas.native.tsx`。
 */
export { MapCanvasFallback as MapCanvas } from './map-canvas-fallback';
