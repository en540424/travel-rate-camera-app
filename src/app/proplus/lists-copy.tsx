/**
 * 前の旅行の持ち物を、今の旅行へ写す（PP-05・W-15）。選んだ旅行の生きている持ち物を、新しい項目（チェックは外れた状態）として今の旅行へ足す。
 * 元の旅行の持ち物は変えない（設計書 §5-2。操作は `proplus-lists-core.ts` の `copyPackingFromTrip`）。
 * 状態・写せる旅行の一覧・写す操作の入力は `lib/proplus/lists-screen-core.ts`・`lists-ops-core.ts`、結果から「戻る・残って理由を出す」と二重の押下は
 * `lib/proplus/screen-flow-core.ts`（`hooks/use-apply-flow.ts`）の純粋関数。この画面は描くだけで、`access` は案内の部品へ渡すだけ・
 * store の `apply` は持たない（`flow.run(buildXxxOp(...))` だけ）・結果は読まない（静的テストで固定）。写す先は、**開いた時の旅行に固定する**（途中で使用中の旅行が変わっても、別の旅行へ写さない）。
 * 見るだけの人・保存の結果が分からない間は、写す操作を押せない。
 * H-X25 5-B（B3a）：経路の引数 `tripId` があれば、写す先はその旅行（使用中の旅行・「終了」は変えない・旅行を勝手に選ばない）。使用中と違う（終了していない）旅行へ写す時は、上に
 * 「旅行『…』を開いています」。**終了した旅行へは写さない**（D6：入口は一覧が出さない。直接開いても、フォームを出さず「終了した旅行へは写せません」の案内だけ）。
 * 形が違う・消えた旅行は「旅行が見つかりません」（使用中の旅行へ写さない）。旅行の行は読むだけ（`useOpenedTrip`）。形は `lists-edit.tsx` と同じ（固定は経路の引数と組：`settleOpenedPin`）。
 * 写した後・直接開かれた時の戻り先は、開いている旅行の一覧（`tripId` を足す。種類・範囲の引数は無くても持ち物の一覧〈`packing`・`trip`〉が開く）
 */
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, ScrollView, View } from 'react-native';

import { FeatureBand } from '@/components/domain/FeatureHead';
import { NoTripGuide } from '@/components/proplus/no-trip-guide';
import { AccessNotice, Notice, pp, ProPlusError, Row } from '@/components/proplus/proplus-ui';
import { ThemedText } from '@/components/themed-text';
import { SectionCard } from '@/components/ui/SectionCard';
import { useAllTripNames } from '@/hooks/use-all-trip-names';
import { useApplyFlow } from '@/hooks/use-apply-flow';
import { useOpenedTrip } from '@/hooks/use-opened-trip';
import { useProPlusAccess, useProPlusData } from '@/hooks/use-proplus';
import { useT } from '@/i18n';
import { copySourcesHaveAttachments } from '@/lib/proplus/attachment-owner-core';
import { buildCopyPackingOp } from '@/lib/proplus/lists-ops-core';
import { buildCopyView, canPickCopySource, copyConfirmMessage, copyDestName, copyIntroMessage, LISTS_WRITE_NOTICE_KEYS, noTripMessageKey, resolveListCopy, type CopySource, type ListsWriteNotice } from '@/lib/proplus/lists-screen-core';
import {
  initialOpenedPin, openedTripBannerMessage, openedTripTint, openedTripView, parseRouteTripId, routeTripParams, settleOpenedPin, type OpenedPin, type OpenedTripBanner, type RouteTripId,
} from '@/lib/proplus/opened-trip-core';
import { useTripStore } from '@/stores/trip-store';

export default function ListCopyScreen() {
  const t = useT();
  const access = useProPlusAccess();
  const { tripId: tripParam } = useLocalSearchParams<{ tripId?: string | string[] }>();
  const { loadStatus, deleteIncomplete, saveUnknown } = useProPlusData();
  const activeTrip = useTripStore((s) => s.activeTrip);
  const activeTripId = activeTrip?.id ?? null;
  // 経路の引数 tripId（H-X25 5-B）：写す先はその旅行が先。形が違えば旅行なし（使用中の旅行へ落とさない）。旅行の行は読むだけ
  const route = parseRouteTripId(tripParam);
  const loadedTrip = useOpenedTrip(route);
  const opened = openedTripView({ route, activeTrip, loaded: loadedTrip });
  // 写す先は、開いた時の旅行に固定する（途中で使用中の旅行が変わっても、別の旅行へ写さない）。起動の直後で未決定なら、最初に決まった旅行。
  // 固定は経路の引数と組で持ち（`OpenedPin`）、開いたままで経路の引数が変わったら固定を捨てて作り直す（`settleOpenedPin`）。写す先 `openedTripId` は、毎回この描画の経路の引数から得た値。
  // フォームの `key` にも同じ鍵を使う。形は lists-edit.tsx と同じ
  const [pin, setPin] = useState<OpenedPin>(() => initialOpenedPin(activeTripId, route));
  const settledPin = settleOpenedPin(pin, activeTripId, route);
  if (settledPin !== pin) setPin(settledPin);
  const openedTripId = settledPin.tripId;
  const state = resolveListCopy({ access, loadStatus, deleteIncomplete, saveUnknown, activeTripId: openedTripId, openedGate: opened.gate, openedBanner: opened.banner });

  switch (state.kind) {
    case 'hidden':
      return null;
    case 'loading':
      return <View style={pp.content}><ThemedText style={pp.muted}>{t('proplus.ui.loading')}</ThemedText></View>;
    case 'blocked':
      return <ScrollView style={pp.screen} contentContainerStyle={pp.content}><AccessNotice access={access} blocked={state.reason} /></ScrollView>;
    case 'upsell':
    case 'denied':
      return <ScrollView style={pp.screen} contentContainerStyle={pp.content}><AccessNotice access={access} /></ScrollView>;
    case 'writeBlocked':
      return (
        <ScrollView style={pp.screen} contentContainerStyle={pp.content}>
          <AccessNotice access={access} />
          <Notice tone="danger">{t(LISTS_WRITE_NOTICE_KEYS[state.notice])}</Notice>
        </ScrollView>
      );
    case 'tripNotFound':
      return (
        <ScrollView style={pp.screen} contentContainerStyle={pp.content}>
          <AccessNotice access={access} />
          <Notice tone="danger">{t('proplus.openedTrip.notFound')}</Notice>
        </ScrollView>
      );
    case 'ended': {
      // D6：終了した旅行へは写さない。`AccessNotice` は書ける人には何も出さないので、理由の案内を出す（どの旅行を開いているかも）
      const endedBanner = openedTripBannerMessage(opened.banner);
      return (
        <ScrollView style={pp.screen} contentContainerStyle={pp.content}>
          <AccessNotice access={access} />
          {endedBanner !== null && <Notice>{t(endedBanner.key, endedBanner.params)}</Notice>}
          <Notice>{t('proplus.lists.copy.endedTrip')}</Notice>
        </ScrollView>
      );
    }
    case 'noTrip':
      return (
        <View style={pp.content}>
          <NoTripGuide messageKey={noTripMessageKey(true)} />
        </View>
      );
    case 'form':
      return <ListCopyForm key={`copy:${settledPin.key}`} tripId={state.tripId} editable={state.editable} notice={state.notice} banner={opened.banner} tint={openedTripTint({ route, activeTrip, loaded: loadedTrip })} route={route} />;
  }
}

type CopyFormProps = {
  tripId: number;
  editable: boolean;
  notice: ListsWriteNotice | null;
  /** 開いた旅行の案内（使用中と違う〈終了していない〉旅行へ写す時に、どの旅行へ写すかを上に出す。終了した旅行はフォームを出さない） */
  banner: OpenedTripBanner;
  /** 開いた旅行の色を引く行（説明の文に旅行名が入る時だけ使う） */
  tint: ReturnType<typeof openedTripTint>;
  /** 経路の引数の読み結果（戻り先に、開いている旅行を持たせる） */
  route: RouteTripId;
};

function ListCopyForm({ tripId, editable, notice, banner, tint, route }: CopyFormProps) {
  const t = useT();
  const access = useProPlusAccess();
  const { data } = useProPlusData();
  // 写した後・直接開かれた時の戻り先：開いている旅行の一覧（`tripId` を足す。経路が無ければ引数なし＝持ち物・この旅行の一覧）
  const flow = useApplyFlow({ fallback: { pathname: '/proplus/lists', params: routeTripParams(route) } });
  const openedBanner = openedTripBannerMessage(banner);
  // 写す先の旅行の名前：使用中と違う旅行へ写す時だけ文に入れる（「今の旅行」は使用中の旅行と読めるため）。使用中の旅行へ写す時は今まで通りの文
  const destName = copyDestName(banner);
  const intro = copyIntroMessage(destName);
  // 終了した旅行も含む（前の旅行は、たいてい終了している）。読めなかった時は「読めなかった」を出す（「読み込み中」のまま止めない）
  const names = useAllTripNames();
  const view = buildCopyView({ state: data, toTripId: tripId, trips: names.trips, status: names.status });

  function copyFrom(source: CopySource) {
    if (!canPickCopySource(editable, flow.busy)) return;
    // 写し済みの件数があれば、確認の文に出す（防がない・知らせるだけ）
    const message = copyConfirmMessage(source, destName);
    Alert.alert(
      t('proplus.lists.copy.confirm.title'),
      t(message.key, message.params),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('proplus.lists.copy.confirm.button'),
          // 写す先の旅行が保存の時にまだあるかを確かめる（無ければ写さず、理由を出して残る）
          onPress: () => flow.run(buildCopyPackingOp({ fromTripId: source.tripId, toTripId: tripId }), { leaveOnSuccess: true, requireTripId: tripId }),
        },
      ],
    );
  }

  return (
    <ScrollView style={pp.screen} contentContainerStyle={pp.content}>
      <AccessNotice access={access} />
      {notice !== null && <Notice tone="danger">{t(LISTS_WRITE_NOTICE_KEYS[notice])}</Notice>}
      {openedBanner !== null && <Notice>{t(openedBanner.key, openedBanner.params)}</Notice>}
      <FeatureBand feature="packing" text={t(intro.key, intro.params)} trip={destName === null ? null : tint} />
      {copySourcesHaveAttachments({ state: data, sources: view.sources }) && <ThemedText style={pp.muted}>{t('proplus.lists.copy.noAttachments')}</ThemedText>}
      <ProPlusError quiet={notice !== null} token={flow.errors}>{flow.errors}</ProPlusError>
      {!view.loaded && !view.failed && <ThemedText style={pp.muted}>{t('proplus.ui.loading')}</ThemedText>}
      {view.failed && <Notice tone="danger">{t('proplus.lists.copy.loadFailed')}</Notice>}
      {view.empty && <Notice>{t('proplus.lists.copy.none')}</Notice>}
      {view.sources.length > 0 && (
        <SectionCard>
          {view.sources.map((s) => (
            <Row
              key={s.tripId}
              title={s.name}
              sub={t('proplus.lists.copy.count', { count: s.count })}
              onPress={canPickCopySource(editable, flow.busy) ? () => copyFrom(s) : undefined}
            />
          ))}
        </SectionCard>
      )}
    </ScrollView>
  );
}
