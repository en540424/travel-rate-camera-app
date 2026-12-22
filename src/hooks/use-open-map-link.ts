/**
 * 場所の地図のリンクを外で開く（PP-09-B）。開くのは `openableMapUrl`（`map-link-core`）を通った値だけで、開き方は `openHttpsUrl`（`canOpenURL` → `openURL`）。
 * `https` のまま OS に渡す（地図のアプリがあればアプリ、無ければブラウザー）。開けない時は地図用の文を出す。URL・結果をログへ出さない。
 * この hook の本文は `hook-frozen-bodies.mjs` と文ごとに比べて固定している。
 */
import { useCallback } from 'react';
import { Alert, Linking } from 'react-native';

import { useT } from '@/i18n';
import { openHttpsUrl } from '@/lib/proplus/attachments-screen-core';
import { openableMapUrl } from '@/lib/proplus/map-link-core';

export function useOpenMapLink() {
  const t = useT();
  return useCallback((place: { mapUrl?: string | null }): void => {
    void openHttpsUrl({ canOpen: (u) => Linking.canOpenURL(u), open: (u) => Linking.openURL(u) }, openableMapUrl(place)).then((outcome) => {
      if (outcome !== 'opened') Alert.alert(t('proplus.map.openFailed'));
    });
  }, [t]);
}
