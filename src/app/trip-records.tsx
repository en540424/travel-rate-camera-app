import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useRef, useState } from 'react';
import { Alert, FlatList, Platform, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';

import { CurrencyFlagImage } from '@/components/domain';
import { CategoryTile } from '@/components/domain/CategoryTile';
import { PhotoModal } from '@/components/photo-modal';
import { ResilientPhoto } from '@/components/resilient-photo';
import { ThemedText } from '@/components/themed-text';
import { useTripDelete } from '@/components/trip-delete';
import { PrimaryButton, SecondaryButton, SettingRow, SettingSection } from '@/components/ui';
import { tripColorOf } from '@/config/trip-colors';
import type { HistoryRow } from '@/db/queries/history';
import {
  deleteHistory,
  getBudgetTotalsForTrip,
  getHistoryCountForTrip,
  getHistoryForTrip,
  markPurchased,
} from '@/db/queries/history';
import type { TripRow } from '@/db/queries/trips';
import { getTripById } from '@/db/queries/trips';
import { useDiscardUnsavedPhoto } from '@/hooks/use-discard-unsaved-photo';
import { useProPlusAccess } from '@/hooks/use-proplus';
import { useIsPro } from '@/hooks/use-purchases';
import { useTrips } from '@/hooks/use-trips';
import { TRIP_RECORD_ADD_PATHNAME, tripRecordsEntry } from '@/lib/trip-records-entry-core';
import { useDeletedTripsStore } from '@/stores/deleted-trips-store';
import { color, radius, shadow, statusColor, tripPalette } from '@/theme/tokens';
import { EMPTY_BUDGET_TOTALS, type BudgetTotals } from '@/utils/budget-core';
import { formatForeign, formatHomeAmount } from '@/utils/format';
import { deviceOffsetMinutesAt, recordDateKey } from '@/utils/history-date-core';
import { isDomesticRecord, isDomesticTrip, normalizeHomeCurrency, tripHomeCurrency } from '@/utils/home-currency-core';
import { type TypedTranslator, useT } from '@/i18n';
import { formatTripPeriod } from '@/utils/trip-period-core';

/** 表示する記録の上限（履歴の面と同じ500件。合計はSQL集計で全件から出す） */
const RECORDS_LIMIT = 500;

/** 旅行の削除に渡す合計が無い（読めていない・読めなかった） */
const NO_TOTALS: ReadonlyMap<number, BudgetTotals> = new Map();

/** 記録の日付（「6月12日」）。保存日の指定があればそれを使う（履歴の面のカード副題と同じ基準） */
function formatRecordDate(row: HistoryRow, t: TypedTranslator): string {
  // 記録の日付キー（`YYYY-MM-DD`）から月日を読む。日付キーは `history-date-core.ts` の1か所（GX-18 G4）
  const [, m, d] = recordDateKey(row, deviceOffsetMinutesAt).split('-').map(Number);
  return t('history.date.monthDay', { month: m, day: d });
}

/** 旅行の期間の月日の並びは辞書（`date.monthDayShort`）が持つ（日→月の言語で他の日付と並びが食い違わない・GX-17） */
function formatPeriod(trip: TripRow, t: TypedTranslator): string | null {
  return formatTripPeriod(trip.started_at, trip.ended_at, t);
}

/**
 * 旅行の記録一覧（終了済みの旅行・無料版で閲覧のみの旅行を見るための画面）。
 *
 * 履歴の面は使用中の旅行に固定され、終了済みの旅行は使用中にできないため、ここで旅行ごとに見せる。
 * 無料版で記録対象以外の旅行に許す操作は、閲覧・保存済みの記録の編集（訂正）・削除・候補/購入済みの切替
 * （2026-10-20 Human確定。同日「既存記録の編集はOK・新しい記録を増やすのはNG」へ更新）。無料版は新しい記録の追加・再開をここに置かない
 * （H-X25 D1：無料版で終了した旅行へ記録を足せるかは Human の判断待ち。決まるまで今のまま不可）。
 * H-X25 5-B：Pro・Pro+ は、終了した旅行でも「終了」を解かず、その旅行の記録・Pro+ のデータ（メモ・予定・場所〈買い物マップ〉・リスト・リマインダー・添付）を開いて編集・追加できる。
 * Pro+ の行は旅行の id（`tripId`）を経路の引数で渡して開く（旅行を勝手に選ばない・使用中の旅行は変えない）。出す・出さないの判断は
 * `lib/trip-records-entry-core.ts`（公開フラグが無効の本番は Pro+ の行を出さない）。手入力の「記録を追加」（B6 の画面 `trip-record-add`）は、核の `entry.canAddRecord`
 * （Pro・Pro+ で終了した旅行だけ。無料版は常に出さない＝D1）が真の時だけ出し、旅行の id（`tripId`）を経路の引数で渡して開く（終了を解かない・使用中の旅行を選ばない）。
 * 記録の編集は履歴の面と同じ編集画面を、ルートStackの`trip-record-edit`として開く（履歴のStackへは遷移しない）。
 * 写真の拡大・切替・削除はこの画面で完結させる。
 * 閲覧のみの旅行は、一覧の一番下に旅行の完全削除の行を置く（H-X52。部品と流れは編集画面と同じ `useTripDelete`。閲覧のみでない旅行は編集画面だけ）。
 * 注意（既存・H-X25 §1-6）：`useTrips()` を呼ぶ（初回の描画で使用中の旅行が無ければ、生きている旅行を store へ入れる）。ここは変えない。
 */
export default function TripRecordsScreen() {
  const params = useLocalSearchParams<{ id?: string }>();
  const id = params.id != null ? parseInt(params.id, 10) : NaN;
  const db = useSQLiteContext();
  const discardUnsavedPhoto = useDiscardUnsavedPhoto(); // 写真は、どの記録も使っていない時だけ消す（H-X69）
  const { isReadOnlyTrip } = useTrips();
  // Pro+ の行（H-X25 5-B B4）：Pro+ の見え方と Pro 以上かを核へ渡すだけ（出す・出さないの判断は `lib/trip-records-entry-core.ts`）
  const proPlusAccess = useProPlusAccess();
  const isPro = useIsPro();
  const t = useT();
  // 文字が大きい時は、記録の札の文を切らず、額を次の行へ送る
  const large = useWindowDimensions().fontScale >= 1.35;

  /** undefined＝読み込み中、null＝見つからない */
  const [trip, setTrip] = useState<TripRow | null | undefined>(undefined);
  const [rows, setRows] = useState<HistoryRow[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [totals, setTotals] = useState<BudgetTotals>(EMPTY_BUDGET_TOTALS);
  const [photoUri, setPhotoUri] = useState<string | null>(null);
  // 切替・削除の連打で同じ記録へ並行して書き込まない
  const busyRef = useRef(false);
  // この画面の合計が読めるまで、旅行の削除の赤い行を出さない（確認の件数は、押した時に `useTripDelete` が読み直す）
  const [deleteTotals, setDeleteTotals] = useState(NO_TOTALS);

  const load = useCallback(async () => {
    if (Number.isNaN(id)) {
      setTrip(null);
      return;
    }
    try {
      const [t, list, count, sums] = await Promise.all([
        getTripById(db, id),
        getHistoryForTrip(db, id, RECORDS_LIMIT),
        getHistoryCountForTrip(db, id),
        getBudgetTotalsForTrip(db, id),
      ]);
      setTrip(t);
      setRows(list);
      setTotalCount(count);
      setTotals(sums);
      setDeleteTotals(t ? new Map([[t.id, sums]]) : NO_TOTALS);
    } catch (e) {
      setDeleteTotals(NO_TOTALS);
      throw e;
    }
  }, [db, id]);

  const tripDelete = useTripDelete({ reload: load, busy: () => busyRef.current });
  const isDeleted = useDeletedTripsStore((s) => s.ids.has(id));

  useFocusEffect(
    useCallback(() => {
      load().catch((e) => console.warn('[trip-records load]', e));
    }, [load]),
  );

  async function handleToggle(item: HistoryRow) {
    if (busyRef.current) return;
    busyRef.current = true;
    try {
      await markPurchased(db, item.id, (item.is_purchased ?? 0) === 0);
    } catch (err) {
      console.warn('[trip-records toggle error]', err);
      Alert.alert(t('tripRecords.alert.toggleFailed.title'), t('tripEdit.alert.tryAgain'), [{ text: t('common.ok') }]);
      return;
    } finally {
      busyRef.current = false;
    }
    try { await load(); } catch (e) { console.warn('[trip-records reload]', e); }
  }

  function handleDelete(item: HistoryRow) {
    Alert.alert(t('itemDetail.alert.delete.title'), t('itemDetail.alert.delete.body'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('common.delete'),
        style: 'destructive',
        onPress: async () => {
          if (busyRef.current) return;
          busyRef.current = true;
          // DB削除が成功してから写真fileを消す（逆順だとDB削除失敗時に記録だけ残り写真が消える）
          try {
            await deleteHistory(db, item.id);
          } catch (err) {
            console.warn('[trip-records delete error]', err);
            Alert.alert(t('itemDetail.alert.deleteFailed.title'), t('itemDetail.alert.deleteFailed.body'), [{ text: t('common.ok') }]);
            return;
          } finally {
            busyRef.current = false;
          }
          if (item.image_uri && Platform.OS !== 'web') {
            try { await discardUnsavedPhoto(item.image_uri); } catch {}
          }
          try { await load(); } catch (e) { console.warn('[trip-records reload]', e); }
        },
      },
    ]);
  }

  if (trip === undefined) {
    return <View style={styles.screen} />;
  }

  if (trip === null || (isDeleted && !tripDelete.leaving)) {
    return (
      <View style={[styles.screen, styles.center]}>
        <ThemedText style={styles.missingText}>{t('tripEdit.notFound')}</ThemedText>
        <Pressable onPress={() => router.back()} accessibilityRole="button" style={styles.missingBtn}>
          <ThemedText style={styles.missingBtnText}>{t('common.back')}</ThemedText>
        </Pressable>
        {tripDelete.overlay}
      </View>
    );
  }

  const archived = trip.archived_at != null;
  const readOnly = isReadOnlyTrip(trip.id);
  // 開いている旅行は DB の行の `trip.id`（経路の引数 `params.id` ではない）。手入力の「記録を追加」は `entry.canAddRecord` が真の時だけ置く（B6）
  const entry = tripRecordsEntry({ access: proPlusAccess, tripId: trip.id, ended: archived, readOnly, isPro });
  const period = formatPeriod(trip, t);
  const place = isDomesticTrip(trip) ? t('rateSetup.hero.domestic') : trip.base_currency;

  function renderItem({ item }: { item: HistoryRow }) {
    const isPurchased = (item.is_purchased ?? 0) === 1;
    const tone = isPurchased ? statusColor.purchased : statusColor.candidate;
    const hasMemo = !!item.memo?.trim();
    const sub = !isDomesticRecord(item)
      ? t('history.cardSub.foreign', { foreign: formatForeign(item.foreign_amount, item.currency), date: formatRecordDate(item, t) })
      : formatRecordDate(item, t);
    // 読み上げ用：同じ名前のボタンが並ぶので、どの記録かを足す（メモが無ければ金額）
    const recordName = hasMemo ? item.memo!.trim() : formatHomeAmount(item.jpy_amount, item.home_currency);
    const actionFor = (action: string) => t('common.actionFor', { action, name: recordName });

    return (
      <View style={[styles.card, large && styles.cardLarge, { borderLeftColor: tone.dot }]}>
        <Pressable
          style={styles.thumb}
          disabled={!item.image_uri}
          onPress={() => item.image_uri && setPhotoUri(item.image_uri)}
          accessibilityRole={item.image_uri ? 'button' : undefined}
          accessibilityLabel={item.image_uri ? actionFor(t('photoTranslation.zoom.a11y')) : t('history.noPhoto')}>
          {item.image_uri ? (
            <ResilientPhoto uri={item.image_uri} style={styles.thumbImage} contentFit="cover" />
          ) : (
            <CategoryTile category={item.category} size={styles.thumb.width} />
          )}
        </Pressable>

        <View style={styles.cardMid}>
          <ThemedText style={[styles.cardTitle, !hasMemo && styles.cardTitleMuted]} numberOfLines={large ? undefined : 1}>
            {hasMemo ? item.memo!.trim() : t('history.noMemo')}
          </ThemedText>
          <ThemedText style={styles.cardSub} numberOfLines={large ? undefined : 1}>{sub}</ThemedText>
          <View style={[styles.cardActions, large && styles.cardActionsLarge]}>
            <Pressable
              onPress={() => { void handleToggle(item); }}
              accessibilityRole="button"
              accessibilityLabel={actionFor(isPurchased ? t('calendar.badge.purchased') : t('converter.status.candidate'))}
              hitSlop={6}
              style={[styles.statusBtn, { backgroundColor: tone.badgeBg }]}>
              {/* 候補の `tone.text` は淡い琥珀の上で 4.5:1 に届かない */}
              <ThemedText style={[styles.statusBtnText, { color: isPurchased ? tone.text : color.candidateTextOnSoft }]}>
                {isPurchased ? t('calendar.badge.purchased') : t('converter.status.candidate')}
              </ThemedText>
            </Pressable>
            <Pressable
              onPress={() => router.push({ pathname: '/trip-record-edit', params: { id: String(item.id) } })}
              accessibilityRole="button"
              accessibilityLabel={actionFor(t('common.edit'))}
              hitSlop={8}>
              <ThemedText style={styles.editLink}>{t('common.edit')}</ThemedText>
            </Pressable>
            <Pressable onPress={() => handleDelete(item)} accessibilityRole="button" hitSlop={8} accessibilityLabel={actionFor(t('common.delete'))}>
              <ThemedText style={styles.deleteLink}>{t('common.delete')}</ThemedText>
            </Pressable>
          </View>
        </View>

        <View style={[styles.cardRight, large && styles.cardRightLarge]}>
          <ThemedText style={styles.cardJpy} numberOfLines={large ? undefined : 1}>{formatHomeAmount(item.jpy_amount, item.home_currency)}</ThemedText>
          <ThemedText style={styles.cardJpyLabel}>
            {normalizeHomeCurrency(item.home_currency) === 'JPY' ? t('history.cardHome.jpy') : item.home_currency}
          </ThemedText>
        </View>
      </View>
    );
  }

  const header = (
    <View style={styles.headerWrap}>
      <View style={styles.summary}>
        <View style={styles.summaryTop}>
          <View style={[styles.colorDot, { backgroundColor: tripPalette[tripColorOf(trip)].base }]} />
          <ThemedText style={styles.tripName} numberOfLines={1}>{trip.name}</ThemedText>
          <View style={[styles.badge, !archived && !readOnly && styles.badgeLive]}>
            <ThemedText style={[styles.badgeText, !archived && !readOnly && styles.badgeTextLive]}>
              {archived ? t('trip.badge.ended') : readOnly ? t('tripRecords.badge.readOnly') : t('tripRecords.badge.recording')}
            </ThemedText>
          </View>
        </View>
        <View style={styles.summaryMeta}>
          <CurrencyFlagImage currency={trip.base_currency} size={13} outlined />
          <ThemedText style={styles.summaryMetaText}>
            {period != null
              ? t('tripRecords.placePeriod', { place, period })
              : place}
          </ThemedText>
        </View>
        <View style={styles.statBoxes}>
          <View style={[styles.statBox, { backgroundColor: color.candidateSoft }]}>
            <ThemedText style={styles.statBoxLabel}>{t('trip.stat.candidate', { count: totals.candidateCount })}</ThemedText>
            <ThemedText style={[styles.statBoxValue, { color: color.candidateTextOnSoft }]}>{formatHomeAmount(totals.candidateTotalJpy, tripHomeCurrency(trip))}</ThemedText>
          </View>
          <View style={[styles.statBox, { backgroundColor: color.primarySoft }]}>
            <ThemedText style={styles.statBoxLabel}>{t('trip.stat.purchased', { count: totals.purchasedCount })}</ThemedText>
            <ThemedText style={[styles.statBoxValue, { color: color.purchasedText }]}>{formatHomeAmount(totals.purchasedTotalJpy, tripHomeCurrency(trip))}</ThemedText>
          </View>
        </View>
      </View>
      {entry.proPlusRows.length > 0 && (
        <SettingSection title="Pro+">
          {entry.proPlusRows.map((row) => (
            <SettingRow key={row.key} label={t(row.labelKey)} onPress={() => router.push(row.href)} />
          ))}
        </SettingSection>
      )}
      {entry.canAddRecord && (
        <SecondaryButton
          title={t('tripRecordAdd.button')}
          onPress={() => router.push({ pathname: TRIP_RECORD_ADD_PATHNAME, params: { tripId: String(trip.id) } })}
        />
      )}
      {readOnly && (
        <ThemedText style={styles.note}>
          {t('itemDetail.readOnlyNote')}
        </ThemedText>
      )}
      {totalCount > rows.length && (
        <ThemedText style={styles.note}>{t('tripRecords.limitNote', { shown: rows.length, total: totalCount })}</ThemedText>
      )}
    </View>
  );

  return (
    <View style={styles.screen}>
      <FlatList
        {...tripDelete.behind}
        data={rows}
        keyExtractor={(r) => String(r.id)}
        renderItem={renderItem}
        ListHeaderComponent={header}
        ListEmptyComponent={<ThemedText style={styles.empty}>{t('tripRecords.empty')}</ThemedText>}
        ListFooterComponent={<>{readOnly && deleteTotals.has(trip.id) && tripDelete.row(trip, { readOnly })}</>}
        ItemSeparatorComponent={() => <View style={styles.cardGap} />}
        contentContainerStyle={styles.list}
      />

      <View {...tripDelete.behind} style={styles.footer}>
        {readOnly ? (
          <SecondaryButton title={t('tripRecords.proCta')} onPress={() => router.push('/pro')} />
        ) : (
          <PrimaryButton
            title={archived ? t('tripRecords.button.editResume') : t('trip.action.edit')}
            onPress={() => router.push({ pathname: '/trip-edit', params: { id: String(trip.id) } })}
          />
        )}
      </View>

      <PhotoModal uri={photoUri} onClose={() => setPhotoUri(null)} />
      {tripDelete.overlay}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bgScreen },
  center: { alignItems: 'center', justifyContent: 'center', gap: 16 },
  missingText: { fontSize: 15, fontWeight: '600', color: color.muted },
  missingBtn: { paddingHorizontal: 20, paddingVertical: 10, borderRadius: radius.button, borderWidth: 1.5, borderColor: color.inputBorder },
  missingBtnText: { fontSize: 15, fontWeight: '700', color: color.body },
  list: { padding: 18, paddingBottom: 32, maxWidth: 480, width: '100%', alignSelf: 'center' },
  headerWrap: { gap: 10, marginBottom: 14 },
  summary: { backgroundColor: color.card, borderRadius: radius.card, borderWidth: 1, borderColor: color.line, padding: 14, gap: 10, ...shadow.card },
  summaryTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  colorDot: { width: 10, height: 10, borderRadius: 5, flexShrink: 0 },
  tripName: { fontSize: 17, fontWeight: '700', color: color.text, flexShrink: 1 },
  badge: { backgroundColor: color.line2, borderRadius: radius.pill, paddingHorizontal: 8, paddingVertical: 2 },
  badgeLive: { backgroundColor: color.primarySoft },
  badgeText: { fontSize: 11, fontWeight: '700', color: color.muted },
  badgeTextLive: { color: color.primaryDark },
  summaryMeta: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  summaryMetaText: { fontSize: 12.5, fontWeight: '500', color: color.muted, fontVariant: ['tabular-nums'] },
  statBoxes: { flexDirection: 'row', gap: 10 },
  statBox: { flex: 1, borderRadius: radius.chip, paddingVertical: 10, paddingHorizontal: 12, gap: 2 },
  statBoxLabel: { fontSize: 11.5, fontWeight: '700', color: color.body },
  statBoxValue: { fontSize: 15, lineHeight: 20, fontWeight: '700', fontVariant: ['tabular-nums'] },
  note: { fontSize: 12, fontWeight: '500', color: color.muted, lineHeight: 18, paddingHorizontal: 4 },
  empty: { fontSize: 13, fontWeight: '600', color: color.muted, textAlign: 'center', paddingTop: 32 },
  cardGap: { height: 10 },
  // 履歴の面のカードと同じ見た目（白カード＋左端の購入済み/候補アクセント）
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    backgroundColor: color.card,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: color.line,
    borderLeftWidth: 3,
    paddingVertical: 9,
    paddingHorizontal: 9,
    ...shadow.card,
  },
  cardLarge: { flexWrap: 'wrap' },
  thumb: { width: 58, height: 58, borderRadius: radius.chip, overflow: 'hidden', flexShrink: 0 },
  thumbImage: { width: '100%', height: '100%', backgroundColor: color.line2 },
  cardMid: { flex: 1, minWidth: 0, gap: 3 },
  cardTitle: { fontSize: 13, fontWeight: '600', color: color.text, letterSpacing: -0.2 },
  cardTitleMuted: { color: color.faint },
  cardSub: { fontSize: 11, fontWeight: '500', color: color.muted, fontVariant: ['tabular-nums'] },
  cardActions: { flexDirection: 'row', alignItems: 'center', gap: 14, marginTop: 3 },
  cardActionsLarge: { flexWrap: 'wrap', rowGap: 10 },
  statusBtn: { borderRadius: radius.pill, paddingHorizontal: 9, paddingVertical: 3 },
  statusBtnText: { fontSize: 11, fontWeight: '700' },
  editLink: { fontSize: 12, fontWeight: '600', color: color.primaryDark },
  deleteLink: { fontSize: 12, fontWeight: '600', color: color.danger },
  cardRight: { alignItems: 'flex-end', flexShrink: 0 },
  cardRightLarge: { flexBasis: '100%' },
  cardJpy: { fontSize: 17, fontWeight: '700', color: color.text, letterSpacing: -0.4, fontVariant: ['tabular-nums'] },
  cardJpyLabel: { fontSize: 10, fontWeight: '500', color: color.faint2, marginTop: 1 },
  footer: { paddingHorizontal: 18, paddingTop: 12, paddingBottom: 28, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line2, backgroundColor: color.card },
});
