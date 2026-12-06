/**
 * 進行中（使用中）の旅行が無い時の案内（H-X28 3-A）：文と、2つの道（新しい旅行を作る・旅行の一覧）。
 * 何を出すか（文のキー・道の行き先と順）は `lib/proplus/no-trip-guide-core.ts` の純粋関数が決め、ここは描いて、押された道へ `router.push` するだけ。
 * 行き先が変数なので、他の Pro+ の部品（`plan-compare.tsx`）と同じく `internalHref` を通す（静的な規則 P4b）。
 * この部品は旅行を選ぶ・store や DB へ書く・通貨に触れることはしない。行き先の画面（`/trip-list`・`/trip-create`）は今までの仕組みで `useTrips()` を呼び、開いた時に使用中の旅行が無ければ
 * 終了していない旅行から（使用中の印のある旅行、無ければ先頭の旅行を）選びうる（`hooks/use-trips.native.ts`。ここでは変えていない。発注書 §3-1 の論点＝Human の確認）。
 * 呼び出しは Pro+ のホームと、旅行に縛られる各画面の `noTrip` の枝。`messageKey`（省略できる）は、画面の core が決めた文のキー（`noTripMessageKey`）。
 * 具体の UI は実機の確認の後に調整する（H-X28）。
 */
import { router } from 'expo-router';

import { Notice } from '@/components/proplus/proplus-ui';
import { SecondaryButton } from '@/components/ui/SecondaryButton';
import { useT, type MessageKey } from '@/i18n';
import { noTripGuide } from '@/lib/proplus/no-trip-guide-core';
import { internalHref } from '@/lib/proplus/screen-flow-core';

export function NoTripGuide({ messageKey }: { messageKey?: MessageKey }) {
  const t = useT();
  const guide = noTripGuide();
  return (
    <>
      <Notice>{t(messageKey ?? guide.messageKey)}</Notice>
      {guide.actions.map((action) => (
        <SecondaryButton key={action.id} title={t(action.labelKey)} onPress={() => router.push(internalHref(action.href))} />
      ))}
    </>
  );
}
