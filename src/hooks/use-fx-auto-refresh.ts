/**
 * 為替の自動更新の契機（W-09・設計書 §4-9）：**起動**（`launch`）と**前面復帰**（`foreground`＝`AppState` が 'active' になった時）。
 * ルートの layout で1回だけ置く（`<FxAutoRefresh />`・何も描かない。`DbProvider` の中：ネイティブは DB を使う）。背景の取得（Background Fetch・BGTask）は使わない。
 *
 * 通信するかは `fx-service` の `shouldFetch` が決める（Pro+・同意あり・定期更新 on・使用中の旅行が自動・最後の成功から12時間以上・失敗の間隔の後）。
 * **本番の今の Build は同意の画面が無い（W-10）ので、同意が無く、どの契機でも通信・DB の書き込み・kv の書き込みは0回**（プランが Pro 未満なら kv の読みも0回）。
 * **失敗しても、アプリの起動・ほかの機能を止めない**：契機は投げない `refresh` を呼ぶだけで、`AppState` が無い環境・購読が投げる環境では何もしない
 * （`subscribeForeground`）。プランは RevenueCat の読み込みの後に変わるので、プランが変わったら起動の契機をもう一度流す（間隔の判定は同じ）。
 */
import { useEffect } from 'react';
import { AppState } from 'react-native';

import { useFx } from '@/hooks/use-fx';
import { subscribeForeground } from '@/lib/fx/trip-rate-clock-core';

export function useFxAutoRefresh(): void {
  const { refresh } = useFx();
  useEffect(() => {
    void refresh('launch').catch(() => undefined);
  }, [refresh]);
  useEffect(
    () =>
      subscribeForeground(AppState, () => {
        void refresh('foreground').catch(() => undefined);
      }),
    [refresh],
  );
}

/** ルートの layout に1つだけ置く（何も描かない） */
export function FxAutoRefresh(): null {
  useFxAutoRefresh();
  return null;
}
