/**
 * 買い物マップ：保存した場所（店・地点）を地図と一覧で見る。現在地から近い順・外部地図アプリで経路案内。
 * 位置情報は「現在地」を押した時だけ求める。許可しなくても一覧・手入力・経路案内は使える。
 * 地図を長押しすると、その地点を仮のピンで示し、確かめてから場所の追加へ進む（長押しだけでは保存しない・2026-12-02）。
 *
 * 場所の一覧（2026-12-02 DEV旅レートの実機の要望）：場所ごとのカード。上の段（場所の名前・メモ）を押すと場所の画面
 * （名前・メモ・位置・記録の紐付けの編集。今までの入口）、下の段の記録を押すとその記録の詳細（履歴と同じ画面を Pro+ の
 * Stack に再export した `/proplus/item-detail`。戻ると地図）。押す所ごとに「場所を編集 ›」「記録を見る ›」と書いて分ける。
 * 記録を表す名前は実際にある列から（メモ → カテゴリー → メモなし。`places-core.ts` の `recordNameSource`）。
 * 地図のピンを押すと、一覧のその場所のカードを「地図で選択中」にしてそこまで送る
 *
 * 予定から開く（PP-02）：`place`（場所の id）を受け取ると、その場所を選んだ状態で開く（地図の表示範囲にも入れ、一覧のカードまで送る）。
 * 外から来る値は信用しない：`parsePlaceParam`（`lib/proplus/schedule-nav-core.ts`）が、今の旅行の消されていない場所と完全一致した時だけ使う。門（`navGate`）が閉じている時は使わない。
 * 利用者がピンを押して選び直したら、そちらを優先する（同じ画面にリンクで入り直した時は、新しいリンクの値）
 *
 * H-X25 5-B（B3b）：経路の引数 `tripId` があれば、その旅行（終了した旅行でもよい）の地図を開く。使用中の旅行・「終了」は変えない・旅行を勝手に選ばない。
 * 「この旅行」の絞り込み・`place` の検査（`parsePlaceParam`）・題（「この旅行（名前）」）は**開いている旅行**で求める（予定の編集・予定の画面から `tripId` つきで開く道が、その旅行の場所を選ぶ）。
 * 使用中と違う旅行を開いている時は上に案内（「旅行『…』（終了）を開いています」）・形が違う／消えた旅行は「旅行が見つかりません」（地図も場所も出さない。使用中の旅行へ落とさない）。
 * 経路が無い時は今まで通り（使用中の旅行・旅行が無ければすべての旅行の場所）。場所の追加（長押し・「場所を追加」）へは、経路で開いた時に `tripId` を渡す（渡さないと使用中の旅行へ入る）
 */
import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { AssistEntry } from '@/components/proplus/assist-entry';
import { MapCanvas } from '@/components/proplus/map-canvas';
import type { MapPin } from '@/components/proplus/map-canvas.types';
import { AccessNotice, Chip, joinSubParts, Notice, pp } from '@/components/proplus/proplus-ui';
import { ThemedText } from '@/components/themed-text';
import { EmptyState } from '@/components/ui/EmptyState';
import { GhostButton } from '@/components/ui/GhostButton';
import { PrimaryButton } from '@/components/ui/PrimaryButton';
import { SecondaryButton } from '@/components/ui/SecondaryButton';
import { SectionCard } from '@/components/ui/SectionCard';
import { categoryLabelKey, normalizeCategoryId } from '@/config/categories';
import type { HistoryRow } from '@/db/queries/history';
import { useOpenMapLink } from '@/hooks/use-open-map-link';
import { useOpenedTrip } from '@/hooks/use-opened-trip';
import { useProPlusAccess, useProPlusData } from '@/hooks/use-proplus';
import { useStackWhenWrapped } from '@/hooks/use-stack-when-wrapped';
import { useTripRecords } from '@/hooks/use-trip-records';
import { useT } from '@/i18n';
import { canEditProPlusData, canViewProPlusData } from '@/lib/proplus/proplus-access-core';
import { getCurrentLocation, openExternalUrl } from '@/lib/proplus/device-services';
import { openableMapUrl } from '@/lib/proplus/map-link-core';
import { openedTripBannerMessage, openedTripView, parseRouteTripId, routeAddParams, routeTripParams, screenTripId } from '@/lib/proplus/opened-trip-core';
import {
  externalNavigationUrl, formatDistance, hasCoordinate, pinKindForSummary, recordNameSource, sortPlaces, summarizePlaceRecords,
  type Place, type PlaceRecordSummary, type PlaceWithDistance,
} from '@/lib/proplus/places-core';
import { coordText } from '@/lib/proplus/proplus-nav-core';
import { navGate, navUpsellOnly, parsePlaceParam, resolveMapScreen } from '@/lib/proplus/schedule-nav-core';
import { useTripStore } from '@/stores/trip-store';
import { color, featureColor, radius, spacing } from '@/theme/tokens';
import { formatDisplayNumberText, formatHomeAmount } from '@/utils/format';

/** カードに並べる記録の数（それより多い時は「ほか n件」） */
const RECORDS_PER_CARD = 2;

/** カードの印の色（地図のピンと同じ：購入済み・候補・記録なし） */
const KIND_DOT: Record<MapPin['kind'], string> = { purchased: color.purchased, candidate: color.candidate, place: color.muted };

export default function ShoppingMapScreen() {
  const t = useT();
  const draftStack = useStackWhenWrapped([t('proplus.map.draft.cancel'), t('proplus.map.draft.use')]);
  const mapStack = useStackWhenWrapped([t('proplus.map.here'), t('proplus.map.add')]);
  const access = useProPlusAccess();
  const { data, blockedReason, status, deleteIncomplete } = useProPlusData();
  const activeTrip = useTripStore((s) => s.activeTrip);
  const activeTripId = activeTrip?.id ?? null;
  const [here, setHere] = useState<{ lat: number; lng: number } | null>(null);
  const [locating, setLocating] = useState(false);
  const [onlyThisTrip, setOnlyThisTrip] = useState(true);
  // 予定から開いた場所（`place`）。利用者が選び直した時は、そちらを優先する（`userSel`＝どの `place` の値の下での選びか＋選んだ場所）
  const params = useLocalSearchParams<{ place?: string | string[]; tripId?: string | string[] }>();
  // 経路の引数 tripId（H-X25 5-B B3b）：出す旅行はその旅行が先。形が違えば旅行なし（使用中の旅行へ落とさない）。旅行の行は読むだけ（終了した旅行も読む）。
  // 旅行の行を読み終えるまで・見つからない旅行の間は、地図も場所も出さない（`shownTripId` が null で、場所の一覧も空）。使用中の旅行（`activeTrip`）は、この決めの入力にだけ使う
  const route = parseRouteTripId(params.tripId);
  const listTripId = screenTripId(route, activeTripId);
  const loadedTrip = useOpenedTrip(route);
  const opened = openedTripView({ route, activeTrip, loaded: loadedTrip });
  const screen = useMemo(() => resolveMapScreen({ tripId: listTripId, openedGate: opened.gate }), [listTripId, opened.gate]);
  const shownTripId = screen.kind === 'ready' ? screen.tripId : null;
  const addParams = routeTripParams(route);
  // 「貼り付けて追加」の入り口が買い物マップである事だけを、固定の値で伝える
  const importParams = routeAddParams(route, { from: 'map' });
  const banner = openedTripBannerMessage(opened.banner);
  const gate = navGate(access, blockedReason);
  const linkedPlace = gate.open ? parsePlaceParam(params.place, data.places, shownTripId) : null;
  const linkedPlaceId = linkedPlace ? linkedPlace.id : null;
  const [userSel, setUserSel] = useState<{ forLinked: string | null; id: string | null } | null>(null);
  const selectedId = userSel !== null && userSel.forLinked === linkedPlaceId ? userSel.id : linkedPlaceId;
  // 長押しで選んだ、まだ保存していない地点
  const [draft, setDraft] = useState<{ lat: number; lng: number } | null>(null);
  const editable = canEditProPlusData(access) && !blockedReason;
  const openMapLink = useOpenMapLink();

  const tripFilter = onlyThisTrip && shownTripId !== null ? shownTripId : null;
  const places = useMemo(() => (screen.kind === 'ready' ? sortPlaces(data.places, here, tripFilter) : []), [screen.kind, data.places, here, tripFilter]);
  // ピンの色・一覧の記録の要約のため、表示中の場所が属する旅行の記録を読む
  const history = useTripRecords(places.map((p) => p.tripId).filter((id): id is number => id != null));

  // 場所ごとの記録の要約。ピンの色（購入済み／候補だけ／記録なし）と一覧のカードは、この同じ結果から作る
  const summaries = useMemo(() => {
    const byId = new Map(history.map((h) => [h.id, h]));
    return new Map(places.map((p) => [p.id, summarizePlaceRecords(p.id, data.links, byId)]));
  }, [places, data.links, history]);

  const pins: MapPin[] = useMemo(
    () =>
      places.filter(hasCoordinate).map((p) => {
        const s = summaries.get(p.id);
        const total = s?.total ?? 0;
        return {
          id: p.id, lat: p.lat as number, lng: p.lng as number, title: p.name,
          subtitle: total ? t('proplus.map.pin.records', { count: total }) : p.memo,
          kind: s ? pinKindForSummary(s) : 'place',
        };
      }),
    [places, summaries, t],
  );

  // ピンを押した時、一覧のその場所のカードが画面に見えていなければ、見える所まで最小限だけ送る
  // （地図がなるべく画面に残るように。カードの位置・高さは onLayout、今のスクロール位置は onScroll で覚える）
  const scrollRef = useRef<ScrollView>(null);
  const listY = useRef(0);
  const cardBox = useRef(new Map<string, { y: number; h: number }>());
  const viewport = useRef({ y: 0, h: 0 });
  const listReady = useRef(false);
  // 予定から開いた場所のカードまで、一覧と画面の大きさが分かった時に1回だけ送る（描き終わる順に依らないよう、3か所の onLayout から呼ぶ）
  const revealedFor = useRef<string | null>(null);
  function tryReveal() {
    const id = linkedPlaceId;
    if (id === null || revealedFor.current === id || !listReady.current || viewport.current.h <= 0 || !cardBox.current.has(id)) return;
    revealedFor.current = id;
    scrollToCard(id);
  }
  function selectFromMap(id: string) {
    setUserSel({ forLinked: linkedPlaceId, id });
    scrollToCard(id);
  }
  function scrollToCard(id: string) {
    const box = cardBox.current.get(id);
    const { y: top, h: viewH } = viewport.current;
    if (!box || viewH <= 0) return;
    const cardTop = listY.current + box.y;
    const cardBottom = cardTop + box.h;
    const margin = spacing.md;
    if (cardTop >= top + margin && cardBottom <= top + viewH - margin) return;
    // 下に隠れている時はカードの下端を画面の下へ、上に隠れている・画面より高い時はカードの上端を画面の上へ
    const target = cardTop < top || box.h + margin * 2 > viewH ? cardTop - margin : cardBottom - viewH + margin;
    scrollRef.current?.scrollTo({ y: Math.max(0, target), animated: true });
  }
  // 選択が外れたピンだけを消す（別のピンを押した時に、新しい選択を消さないように）
  function deselectFromMap(id: string) {
    if (selectedId === id) setUserSel({ forLinked: linkedPlaceId, id: null });
  }

  async function locate() {
    setLocating(true);
    const r = await getCurrentLocation();
    setLocating(false);
    if (r.status === 'ok') setHere({ lat: r.lat, lng: r.lng });
    else if (r.status === 'denied') Alert.alert(t('proplus.ui.location.denied.title'), t('proplus.map.locationDenied.body'));
    else Alert.alert(t('proplus.ui.location.failed.title'), t('proplus.map.locationFailed.body'));
  }

  function registerDraft() {
    if (!draft) return;
    const d = draft;
    setDraft(null);
    const draftParams = routeAddParams(route, { lat: coordText(d.lat), lng: coordText(d.lng) });
    router.push({ pathname: '/proplus/place-edit', params: draftParams });
  }

  async function navigate(p: Place, app: 'apple' | 'google') {
    const ok = await openExternalUrl(externalNavigationUrl(p, app));
    if (!ok) Alert.alert(t('proplus.map.openFailed'));
  }

  if (navUpsellOnly({ access, status, blockedReason, deleteIncomplete })) {
    return <ScrollView style={pp.screen} contentContainerStyle={pp.content}><AccessNotice access={access} /></ScrollView>;
  }
  if (screen.kind === 'loading') {
    return <View style={pp.content}><ThemedText style={pp.muted}>{t('proplus.ui.loading')}</ThemedText></View>;
  }
  if (screen.kind === 'tripNotFound') {
    // 経路で開いた旅行が見つからない（形が違う・消えた・読めない）。使用中の旅行の地図へ落とさない
    return (
      <ScrollView style={pp.screen} contentContainerStyle={pp.content}>
        <AccessNotice access={access} blocked={blockedReason} />
        <Notice tone="danger">{t('proplus.openedTrip.notFound')}</Notice>
      </ScrollView>
    );
  }

  return (
    <ScrollView
      ref={scrollRef}
      style={pp.screen}
      contentContainerStyle={pp.content}
      scrollEventThrottle={64}
      onScroll={(e) => { viewport.current.y = e.nativeEvent.contentOffset.y; }}
      onLayout={(e) => { viewport.current.h = e.nativeEvent.layout.height; tryReveal(); }}>
      <AccessNotice access={access} blocked={blockedReason} />
      {banner !== null && <Notice>{t(banner.key, banner.params)}</Notice>}
      <MapCanvas
        pins={pins}
        here={here}
        selectedId={selectedId}
        onSelect={selectFromMap}
        onDeselect={deselectFromMap}
        onLongPress={editable ? setDraft : undefined}
        draftPin={draft ? { ...draft, title: t('proplus.map.draft.pin') } : null}
        center={linkedPlace && hasCoordinate(linkedPlace) ? { lat: linkedPlace.lat, lng: linkedPlace.lng } : null}
      />
      {draft ? (
        <SectionCard>
          <ThemedText style={pp.h2} accessibilityRole="header">{t('proplus.map.draft.title')}</ThemedText>
          <ThemedText style={pp.muted}>{t('proplus.map.draft.body', { lat: coordText(draft.lat), lng: coordText(draft.lng) })}</ThemedText>
          <View style={[pp.rowButtons, draftStack.rowStyle]}>
            <SecondaryButton title={t('proplus.map.draft.cancel')} onPress={() => setDraft(null)} style={draftStack.buttonStyle({ flex: 1 })} onTitleLayout={draftStack.onTitleLayout} />
            <PrimaryButton title={t('proplus.map.draft.use')} onPress={registerDraft} style={draftStack.buttonStyle({ flex: 1 })} onTitleLayout={draftStack.onTitleLayout} />
          </View>
        </SectionCard>
      ) : (
        editable && <ThemedText style={pp.muted}>{t('proplus.map.longPressHint')}</ThemedText>
      )}
      <View style={[pp.rowButtons, mapStack.rowStyle]}>
        <SecondaryButton title={locating ? t('proplus.map.locating') : t('proplus.map.here')} onPress={locate} disabled={locating} style={mapStack.buttonStyle({ flex: 1 })} onTitleLayout={locating ? undefined : mapStack.onTitleLayout} />
        {editable && <PrimaryButton title={t('proplus.map.add')} onPress={() => router.push({ pathname: '/proplus/place-edit', params: addParams })} style={mapStack.buttonStyle({ flex: 1 })} onTitleLayout={mapStack.onTitleLayout} />}
      </View>
      {editable && <SecondaryButton title={t('proplus.import.entry')} onPress={() => router.push({ pathname: '/proplus/import', params: importParams })} />}
      {/* 相談は開いている旅行の分だけ。「すべての旅行」の表示中は出さない */}
      <AssistEntry consultTripId={tripFilter} use="place_link" />
      <View style={pp.chips}>
        <Chip label={opened.name !== null ? t('proplus.map.filter.thisTripNamed', { name: opened.name }) : t('proplus.map.filter.thisTrip')} selected={onlyThisTrip} onPress={() => setOnlyThisTrip(true)} />
        <Chip label={t('proplus.map.filter.allTrips')} selected={!onlyThisTrip} onPress={() => setOnlyThisTrip(false)} />
      </View>
      {here && <ThemedText style={pp.muted}>{t('proplus.map.sortedByDistance')}</ThemedText>}
      {places.length === 0 ? (
        // 読み込みの途中は「ありません」と言わない。読めなかった時は上の知らせだけ。書けない時は促さない（メモ・リストと同じ形）
        blockedReason ? null : status !== 'ready' ? (
          <ThemedText style={pp.muted}>{t('proplus.ui.loading')}</ThemedText>
        ) : (
          <EmptyState
            title={t('proplus.map.empty.title')}
            body={t(editable ? 'proplus.map.empty.body' : 'proplus.map.empty.readOnly')}
            primary={editable ? { title: t('proplus.map.add'), onPress: () => router.push({ pathname: '/proplus/place-edit', params: addParams }) } : undefined}
          />
        )
      ) : (
        <View style={styles.list} onLayout={(e) => { listY.current = e.nativeEvent.layout.y; listReady.current = true; tryReveal(); }}>
          {places.map((p) => (
            <View key={p.id} onLayout={(e) => { cardBox.current.set(p.id, { y: e.nativeEvent.layout.y, h: e.nativeEvent.layout.height }); tryReveal(); }}>
              <PlaceCard
                place={p}
                summary={summaries.get(p.id) ?? null}
                hasLinks={data.links.some((l) => l.placeId === p.id)}
                viewOnly={!editable && canViewProPlusData(access)}
                selected={p.id === selectedId}
                onNavigate={(app) => navigate(p, app)}
                onOpenLink={gate.open && openableMapUrl(p) !== null ? () => openMapLink(p) : null}
              />
            </View>
          ))}
        </View>
      )}
      <Notice>{t('proplus.map.notice')}</Notice>
    </ScrollView>
  );
}

/**
 * 場所のカード。上の段＝場所（押すと場所の画面＝編集）、下の段＝紐付いた記録（押すと記録の詳細）、最後に経路案内。
 * 文字が大きい設定でも崩れないよう、高さは決めず、行は折り返す（名前・メモは2行まで）
 */
function PlaceCard({
  place,
  summary,
  hasLinks,
  selected,
  viewOnly,
  onNavigate,
  onOpenLink,
}: {
  place: PlaceWithDistance;
  summary: PlaceRecordSummary<HistoryRow> | null;
  /** 紐付きが在る（読む上限の外などで記録を出せない時も真） */
  hasLinks: boolean;
  selected: boolean;
  /** 見られるが書けない時は「編集」と言わない（場所の画面は読むだけ） */
  viewOnly: boolean;
  onNavigate: (app: 'apple' | 'google') => void;
  /** 登録した地図のリンクを開く（開けるリンクが無ければ null） */
  onOpenLink: (() => void) | null;
}) {
  const t = useT();
  const kind = summary ? pinKindForSummary(summary) : 'place';
  const total = summary?.total ?? 0;
  const sub = joinSubParts([place.distanceM != null ? formatDisplayNumberText(formatDistance(place.distanceM)) : null, hasCoordinate(place) ? null : t('proplus.map.noCoord')], t);
  // 保存ファイルの読み込み（`parseProPlusState`）は memo の型までは確かめないので、文字列でない時も落ちないように
  const memo = typeof place.memo === 'string' ? place.memo.trim() : '';
  const shown = summary ? summary.items.slice(0, RECORDS_PER_CARD) : [];
  return (
    <View style={[styles.card, selected && styles.cardSelected]}>
      <Pressable
        onPress={() => router.push({ pathname: '/proplus/place-edit', params: { id: place.id } })}
        accessibilityRole="button"
        accessibilityLabel={viewOnly ? t('common.actionFor', { action: t('proplus.map.card.view'), name: place.name }) : t('proplus.map.card.editA11y', { name: place.name })}
        style={({ pressed }) => [styles.head, pressed && styles.pressed]}>
        <View style={styles.headRow}>
          <View style={[styles.dot, { backgroundColor: KIND_DOT[kind] }]} />
          <ThemedText style={styles.name} numberOfLines={2}>{place.name}</ThemedText>
          <ThemedText style={styles.editLink}>{t(viewOnly ? 'proplus.map.card.view' : 'proplus.map.card.edit')} ›</ThemedText>
        </View>
        {(selected || sub !== '' || memo !== '') && (
          <View style={styles.headBody}>
            {selected && (
              <View style={styles.selectedBadge}>
                <ThemedText style={styles.selectedBadgeText}>{t('proplus.map.card.selected')}</ThemedText>
              </View>
            )}
            {sub ? <ThemedText style={styles.sub}>{sub}</ThemedText> : null}
            {memo ? <ThemedText style={styles.memo} numberOfLines={2}>{memo}</ThemedText> : null}
          </View>
        )}
      </Pressable>

      <View style={styles.records}>
        {total === 0 ? (
          hasLinks ? null : <ThemedText style={styles.recordsEmpty}>{t('proplus.map.card.noRecords')}</ThemedText>
        ) : (
          <>
            <ThemedText style={styles.recordsHead}>
              {joinSubParts([t('proplus.map.pin.records', { count: total }), t('proplus.map.card.breakdown', { purchased: summary!.purchased, candidate: summary!.candidate })], t)}
            </ThemedText>
            {shown.map((h, i) => (
              <RecordLine key={h.id} record={h} divider={i > 0} />
            ))}
            {total > shown.length && (
              <ThemedText style={styles.more}>{t(viewOnly ? 'proplus.place.events.more' : 'proplus.map.card.more', { count: total - shown.length })}</ThemedText>
            )}
          </>
        )}
      </View>

      <View style={styles.navRow}>
        {onOpenLink !== null && (
          <GhostButton title={t('proplus.mapLink.open')} accessibilityLabel={t('proplus.mapLink.open.a11y', { name: place.name })} tone="primary" onPress={onOpenLink} />
        )}
        <GhostButton title={t('proplus.map.navApple')} accessibilityLabel={t('common.actionFor', { action: t('proplus.map.navApple'), name: place.name })} tone="primary" onPress={() => onNavigate('apple')} />
        <GhostButton title={t('proplus.map.navGoogle')} accessibilityLabel={t('common.actionFor', { action: t('proplus.map.navGoogle'), name: place.name })} onPress={() => onNavigate('google')} />
      </View>
    </View>
  );
}

/** 紐付いた記録の1行：名前（メモ → カテゴリー → メモなし）・購入済み/候補・金額。押すと記録の詳細 */
function RecordLine({ record, divider }: { record: HistoryRow; divider: boolean }) {
  const t = useT();
  const src = recordNameSource(record.memo, normalizeCategoryId(record.category));
  const name = src.kind === 'memo' ? src.text : src.kind === 'category' ? t(categoryLabelKey(src.id)) : t('proplus.place.record.noMemo');
  const purchased = record.is_purchased === 1;
  const status = purchased ? t('converter.status.purchased') : t('converter.status.candidate');
  const amount = formatHomeAmount(record.jpy_amount, record.home_currency);
  return (
    <Pressable
      onPress={() => router.push({ pathname: '/proplus/item-detail', params: { id: String(record.id) } })}
      accessibilityRole="button"
      accessibilityLabel={t('proplus.map.card.recordA11y', { name, status, amount })}
      style={({ pressed }) => [styles.recordRow, divider && styles.recordDivider, pressed && styles.pressed]}>
      <View style={styles.recordMain}>
        <ThemedText style={[styles.recordName, src.kind !== 'memo' && styles.recordNameFallback]} numberOfLines={2}>{name}</ThemedText>
        <View style={styles.recordMeta}>
          <View style={[styles.statusPill, purchased ? styles.statusPurchased : styles.statusCandidate]}>
            <ThemedText style={[styles.statusText, { color: purchased ? color.purchasedText : color.candidateTextOnSoft }]}>{status}</ThemedText>
          </View>
          <ThemedText style={styles.amount}>{amount}</ThemedText>
        </View>
      </View>
      <ThemedText style={styles.viewLink}>{t('proplus.map.card.viewRecord')} ›</ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  list: { gap: spacing.md },
  card: { backgroundColor: color.card, borderRadius: radius.card, borderWidth: 1, borderColor: color.line3, overflow: 'hidden' },
  cardSelected: { borderColor: color.primary, borderWidth: 2, backgroundColor: color.primarySoft2 },
  pressed: { opacity: 0.6 },
  head: { paddingBottom: spacing.sm, gap: 4 },
  // 場所のカードの頭は `FeatureCard` と同じ淡い地。頭ごと押せて、選んだ枠も付くので、部品は使わずここで塗る
  headRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, backgroundColor: featureColor.map.soft },
  headBody: { paddingHorizontal: spacing.md, gap: 4 },
  dot: { width: 10, height: 10, borderRadius: 5, marginTop: 7 },
  name: { flex: 1, fontSize: 17, fontWeight: '700', color: featureColor.map.onSoft, lineHeight: 24 },
  editLink: { fontSize: 13, fontWeight: '700', color: color.primaryDark, marginTop: 3, flexShrink: 0 },
  selectedBadge: { alignSelf: 'flex-start', marginLeft: 18, backgroundColor: color.primary, borderRadius: radius.pill, paddingHorizontal: 8, paddingVertical: 2 },
  selectedBadgeText: { fontSize: 11, fontWeight: '700', color: '#fff' },
  sub: { fontSize: 12, color: color.muted, marginLeft: 18 },
  memo: { fontSize: 13, color: color.body, marginLeft: 18, lineHeight: 19 },
  records: { borderTopWidth: 1, borderTopColor: color.line3, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, gap: 2 },
  recordsHead: { fontSize: 12, fontWeight: '600', color: color.muted },
  recordsEmpty: { fontSize: 12, color: color.muted },
  recordRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.sm },
  recordDivider: { borderTopWidth: 1, borderTopColor: color.line3 },
  recordMain: { flex: 1, gap: 4 },
  recordName: { fontSize: 14, fontWeight: '600', color: color.text },
  recordNameFallback: { color: color.body, fontWeight: '500' },
  recordMeta: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  statusPill: { borderRadius: radius.pill, paddingHorizontal: 8, paddingVertical: 2 },
  statusPurchased: { backgroundColor: color.primarySoft },
  statusCandidate: { backgroundColor: color.candidateSoft },
  statusText: { fontSize: 11, fontWeight: '700' },
  amount: { fontSize: 14, fontWeight: '700', color: color.text, fontVariant: ['tabular-nums'] },
  viewLink: { fontSize: 13, fontWeight: '700', color: color.primaryDark, flexShrink: 0 },
  more: { fontSize: 12, color: color.muted, paddingTop: 4 },
  navRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, paddingHorizontal: spacing.sm, borderTopWidth: 1, borderTopColor: color.line3 },
});
