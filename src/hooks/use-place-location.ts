/**
 * 現在地を1回取る（場所の画面の「現在地を入れる」）。**判断は `lib/proplus/places-screen-core.ts` の `locationOutcome`**（取れた座標・案内の文のキー）。
 * ここは `device-services` の非同期の呼び出しを、結果を渡す関数にするだけ（画面は `async`・`await`・`.then` を書かない：静的な規則）。
 * 座標・結果をログへ出さない・保存しない（画面が下書きへ入れるだけ。保存は「追加」「保存」を押した時だけ）。この hook の本文は `hook-frozen-bodies.mjs` と文ごとに比べて固定している。
 */
import { useCallback } from 'react';

import { getCurrentLocation } from '@/lib/proplus/device-services';
import { locationOutcome, type LocationOutcome } from '@/lib/proplus/places-screen-core';

export function usePlaceLocation() {
  const locate = useCallback((done: (outcome: LocationOutcome) => void): void => {
    void getCurrentLocation().then((r) => done(locationOutcome(r)));
  }, []);

  return { locate };
}
