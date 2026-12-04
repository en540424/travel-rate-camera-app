/**
 * 「返らない」読みの判定に使う時計（GX-09 G。単位 E の対応言語の読みと、U8 の現地の言語の読みで共通）。
 * 端末の時計（`Date.now`）は利用者が戻すことがあり、戻すと「返らない」の判定が遅れる。**単調に進む時計**（`performance.now`。
 * React Native の Hermes・node の両方にある）を使い、無い環境だけ `Date.now` へ戻る。
 * 時計が戻った（今 < 始めた時刻）と分かった時も「返らない」とみなす（待ち続けない側へ倒す）。
 */
export function monotonicNow(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now();
}

/** 読みを始めた時刻から `stallMs` 以上たった（または時計が戻った）か */
export function hasStalled(startedAt: number, now: number, stallMs: number): boolean {
  return now < startedAt || now - startedAt >= stallMs;
}
