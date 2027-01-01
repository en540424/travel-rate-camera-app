/**
 * 添付の一覧（PP-07・W-17）。使用中の旅行の添付を、作った順に出す。画像・URL・PDF とファイルを足せる（ファイルの入口は部品がある時だけ）。
 * 状態・行の見え方・上限の判断・権限ごとの出し分けは `lib/proplus/attachments-screen-core.ts`。この画面は描くだけで、`access` は案内の部品へ渡すだけ・
 * store の `apply` は持たない・保存はしない（追加・削除は `attachments-add.tsx`・`attachments-detail.tsx`）。静的テストで固定：`proplus-static-sources.mjs`。
 * 見るだけ（`read_only`）では追加の入口が出ない（行を押して開くことはできる）。`upsell` では中身を出さず案内だけ。添付の題名・URL・ファイルをログへ出さない。
 * H-X25 5-B（B3a）：経路の引数 `tripId` があれば、その旅行（終了した旅行でもよい）の添付を出す。使用中の旅行・「終了」は変えない・旅行を勝手に選ばない。
 * 題名はその旅行の名前・使用中と違う旅行を開いている時は上に案内（「旅行『…』（終了）を開いています」）・形が違う／消えた旅行は「旅行が見つかりません」。
 * 追加の画面へは、経路で開いた時に `tripId` を渡す（`ownerAddParams`。渡さないと追加が使用中の旅行へ入る）。添付の詳細は添付自身の旅行を使う（`{ id }` だけ）
 * PP-07：経路の引数 `owner=<種類>:<id>`（`tripId` と組）があれば、その予定・メモ・項目の添付だけを出し、追加の画面へも `owner` を渡す。
 * 持ち主が正しくない・消えた・旅行と合わない時は「付ける先が見つかりません」（旅行の添付の一覧へ落とさない：`attachment-owner-core.ts`）
 */
import { router, useLocalSearchParams } from 'expo-router';
import { useRef } from 'react';
import { ScrollView, View } from 'react-native';

import { FeatureBand, FeatureTile } from '@/components/domain/FeatureHead';
import { NoTripGuide } from '@/components/proplus/no-trip-guide';
import { AccessNotice, joinSubParts, Notice, pp, Row } from '@/components/proplus/proplus-ui';
import { ThemedText } from '@/components/themed-text';
import { EmptyState } from '@/components/ui/EmptyState';
import { PrimaryButton } from '@/components/ui/PrimaryButton';
import { SectionCard } from '@/components/ui/SectionCard';
import { documentAddAvailable } from '@/hooks/use-attachment-document-add';
import { useOpenedTrip } from '@/hooks/use-opened-trip';
import { useProPlusAccess, useProPlusData } from '@/hooks/use-proplus';
import { useStackWhenWrapped } from '@/hooks/use-stack-when-wrapped';
import { useT } from '@/i18n';
import { ownerAddParams, parseRouteOwner, resolveAttachmentTarget } from '@/lib/proplus/attachment-owner-core';
import {
  ATTACHMENT_WRITE_NOTICE_KEYS, attachmentBlockParams, attachmentsNoTripMessageKey, buildAttachmentsListView, resolveAttachmentsScreen,
} from '@/lib/proplus/attachments-screen-core';
import { openedTripBannerMessage, openedTripTint, openedTripView, parseRouteTripId, screenTripId } from '@/lib/proplus/opened-trip-core';
import type { AttachmentKind } from '@/lib/proplus/proplus-v2-core';
import { createTapGate } from '@/lib/proplus/screen-flow-core';
import { useTripStore } from '@/stores/trip-store';
import { formatDisplayNumberText } from '@/utils/format';

const DOC_ICON = { ios: 'doc', android: 'description', web: 'description' } as const;
/** 行の頭の四角は、添付の種類のアイコン */
const KIND_ICONS = {
  image: { ios: 'photo', android: 'image', web: 'image' },
  url: { ios: 'link', android: 'link', web: 'link' },
  pdf: DOC_ICON,
  file: DOC_ICON,
} as const satisfies Record<AttachmentKind, unknown>;

export default function AttachmentsScreen() {
  const t = useT();
  const filesAvailable = documentAddAvailable();
  const baseTitles = [t('proplus.attachments.add.image'), t('proplus.attachments.add.url')];
  const addStack = useStackWhenWrapped(baseTitles);
  // 3 つの時は初めから縦に並べる（一瞬だけ横に並ばないように）
  const addRowStyle = filesAvailable ? ({ flexDirection: 'column' } as const) : addStack.rowStyle;
  const addButtonStyle = filesAvailable ? undefined : addStack.buttonStyle({ flex: 1 });
  const access = useProPlusAccess();
  const { tripId: tripParam, owner: ownerParam } = useLocalSearchParams<{ tripId?: string | string[]; owner?: string | string[] }>();
  const { data, loadStatus, deleteIncomplete, saveUnknown, source } = useProPlusData();
  const activeTrip = useTripStore((s) => s.activeTrip);
  const activeTripId = activeTrip?.id ?? null;
  // 経路の引数 tripId（H-X25 5-B）：一覧に出す旅行はその旅行が先。形が違えば旅行なし（使用中の旅行へ落とさない）。旅行の行は読むだけ
  const route = parseRouteTripId(tripParam);
  const listTripId = screenTripId(route, activeTripId);
  const loadedTrip = useOpenedTrip(route);
  const opened = openedTripView({ route, activeTrip, loaded: loadedTrip });
  // 持ち主（予定・メモ・項目）：経路の引数 `owner` が無ければ旅行。使用中の旅行で補った id ではなく、経路の引数そのもので確かめる
  const ownerRoute = parseRouteOwner(ownerParam);
  const target = resolveAttachmentTarget({ state: data, route, ownerRoute });
  // 追加の画面へ渡す引数（画像・URL の種類 `mode` に、経路で開いた時は `tripId`、持ち主がある時は `owner` を足す）
  const imageAddParams = ownerAddParams(route, ownerRoute, { mode: 'image' });
  const urlAddParams = ownerAddParams(route, ownerRoute, { mode: 'url' });
  const fileAddParams = ownerAddParams(route, ownerRoute, { mode: 'file' });
  // 画面を開く操作の連打を止める（同じ画面が2枚重ならない）。押された時の処理の中でだけ触る
  const tapGate = useRef(createTapGate(Date.now));

  const screen = resolveAttachmentsScreen({ access, loadStatus, deleteIncomplete, saveUnknown, tripId: listTripId, openedGate: opened.gate, target });

  if (screen.kind === 'hidden') return null;
  if (screen.kind === 'loading') {
    return <View style={pp.content}><ThemedText style={pp.muted}>{t('proplus.ui.loading')}</ThemedText></View>;
  }
  if (screen.kind === 'blocked') {
    return <ScrollView style={pp.screen} contentContainerStyle={pp.content}><AccessNotice access={access} blocked={screen.reason} /></ScrollView>;
  }
  if (screen.kind === 'upsell') {
    return <ScrollView style={pp.screen} contentContainerStyle={pp.content}><AccessNotice access={access} /></ScrollView>;
  }
  if (screen.kind === 'tripNotFound') {
    // 経路で開いた旅行が見つからない（形が違う・消えた・読めない）。「使用中の旅行がありません」の案内（noTrip）とは別
    return (
      <ScrollView style={pp.screen} contentContainerStyle={pp.content}>
        <AccessNotice access={access} />
        <Notice tone="danger">{t('proplus.openedTrip.notFound')}</Notice>
      </ScrollView>
    );
  }
  if (screen.kind === 'ownerNotFound') {
    return (
      <ScrollView style={pp.screen} contentContainerStyle={pp.content}>
        <AccessNotice access={access} />
        <Notice tone="danger">{t('proplus.attachments.error.ownerNotFound')}</Notice>
      </ScrollView>
    );
  }
  if (screen.kind === 'noTrip') {
    return (
      <ScrollView style={pp.screen} contentContainerStyle={pp.content}>
        <AccessNotice access={access} />
        {/* 行き止まりにしない：新しい旅行を作る・旅行の一覧（終了した旅行を含む）へ。旅行は選ばない（H-X28 3-A） */}
        <NoTripGuide messageKey={attachmentsNoTripMessageKey(screen.editable)} />
      </ScrollView>
    );
  }

  const view = buildAttachmentsListView({ state: data, tripId: screen.tripId, actions: screen.actions, owner: screen.owner });
  const openImageAdd = () => {
    if (tapGate.current.tap()) router.push({ pathname: '/proplus/attachments-add', params: imageAddParams });
  };
  const openUrlAdd = () => {
    if (tapGate.current.tap()) router.push({ pathname: '/proplus/attachments-add', params: urlAddParams });
  };
  const openFileAdd = () => {
    if (tapGate.current.tap()) router.push({ pathname: '/proplus/attachments-add', params: fileAddParams });
  };
  const openDetail = (id: string) => {
    if (tapGate.current.tap()) router.push({ pathname: '/proplus/attachments-detail', params: { id } });
  };

  const banner = openedTripBannerMessage(opened.banner);
  return (
    <ScrollView style={pp.screen} contentContainerStyle={pp.content}>
      <AccessNotice access={access} />
      {screen.notice !== null && <Notice tone="danger">{t(ATTACHMENT_WRITE_NOTICE_KEYS[screen.notice])}</Notice>}
      {banner !== null && <Notice>{t(banner.key, banner.params)}</Notice>}
      {/* 本体が無く控え（`.bak`）から読んだ時だけ（H-X82 ①）。`.tmp` は確かめ済みの最新・版 1 は移行なので出さない */}
      {source === 'v2_bak' && <Notice tone="danger">{t('proplus.attachments.restored')}</Notice>}
      {view.subtitle === null && opened.name !== null && <FeatureBand feature="attachment" text={t('proplus.attachments.subtitle', { name: opened.name })} trip={openedTripTint({ route, activeTrip, loaded: loadedTrip })} />}
      {view.subtitle !== null && <FeatureBand feature="attachment" text={t(view.subtitle.key, view.subtitle.params)} />}
      {view.showAdd && (
        <View style={[pp.rowButtons, addRowStyle]}>
          <PrimaryButton title={t('proplus.attachments.add.image')} onPress={openImageAdd} disabled={view.addBlock !== null} style={addButtonStyle} onTitleLayout={addStack.onTitleLayout} />
          <PrimaryButton title={t('proplus.attachments.add.url')} onPress={openUrlAdd} disabled={view.addBlock !== null} style={addButtonStyle} onTitleLayout={addStack.onTitleLayout} />
          {filesAvailable && <PrimaryButton title={t('proplus.attachments.add.file')} onPress={openFileAdd} disabled={view.addBlock !== null} style={addButtonStyle} onTitleLayout={addStack.onTitleLayout} />}
        </View>
      )}
      {view.addBlock !== null && <Notice>{t(view.limit.blockKeys[view.addBlock], attachmentBlockParams(view.limit, view.addBlock))}</Notice>}
      {view.empty !== null ? (
        <EmptyState title={t('proplus.attachments.empty.title')} body={view.empty === 'invite' ? t('proplus.attachments.empty.body') : t(view.readOnlyEmptyKey)} />
      ) : (
        <SectionCard>
          {view.rows.map((row) => (
            <Row
              key={row.attachment.id}
              title={row.attachment.title}
              sub={joinSubParts([
                t(row.kindKey),
                row.host,
                row.sizeMb !== null ? t('proplus.attachments.row.size', { mb: formatDisplayNumberText(row.sizeMb) }) : null,
                row.ownerKey !== null ? t(row.ownerKey, row.ownerParams) : null,
              ], t)}
              left={<FeatureTile feature="attachment" name={KIND_ICONS[row.attachment.kind]} />}
              onPress={() => openDetail(row.attachment.id)}
            />
          ))}
        </SectionCard>
      )}
    </ScrollView>
  );
}
