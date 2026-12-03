/**
 * 版 2 の core のテスト用の部品（テストではない。`*.test.mjs` から import する）。
 * コアどうしの import（`./x` と `@/`）を解決するため、読み込む側が先に `register('./ts-resolve-hook.mjs', import.meta.url)` を呼ぶ。
 */
import { register } from 'node:module';

register('./ts-resolve-hook.mjs', import.meta.url);

export const V2 = await import('./proplus-v2-core.ts');
export const Store = await import('./proplus-store-core.ts');
export const Notes = await import('./proplus-notes-core.ts');
export const Lists = await import('./proplus-lists-core.ts');
export const Reminders = await import('./proplus-reminders-core.ts');
export const Attachments = await import('./proplus-attachments-core.ts');
export const SortKey = await import('./proplus-sortkey-core.ts');
export const Limits = (await import('../../config/proplus-limits.ts')).PROPLUS_LIMITS;

/** 決まった時刻を1秒ずつ進める時計と、連番の id */
export function clock(startIso = '2026-12-01T00:00:00.000Z') {
  let ms = Date.parse(startIso);
  let n = 0;
  return {
    now: () => { const v = new Date(ms).toISOString(); ms += 1000; return v; },
    newId: () => `id-${++n}`,
  };
}

/** 空の版 2 の状態に、予定1件（旅行1）・場所1件を足したもの */
export function seeded(c = clock()) {
  let s = V2.EMPTY_PROPLUS_STATE_V2;
  s = {
    ...s,
    places: [{ id: 'pl1', name: 'Bakery', lat: null, lng: null, coordSource: null, applePlaceId: null, memo: '', tripId: 1, createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z', deletedAt: null }],
    events: [{
      id: 'ev1', tripId: 1, kind: 'meal', title: 'Dinner', startsLocal: '2026-12-20T19:00', endsLocal: null, tz: 'Europe/Paris', allDay: false,
      placeId: null, memo: '', createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z', deletedAt: null,
    }],
  };
  return { s, c };
}

/** 深く凍らせる（入力を書き換える実装を見つけるため） */
export function deepFreeze(o) {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o);
    for (const k of Object.keys(o)) deepFreeze(o[k]);
  }
  return o;
}

/** 乱数（再現できる）。mulberry32 */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
