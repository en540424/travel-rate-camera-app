import { router, useFocusEffect, useLocalSearchParams, usePathname } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { SymbolView } from 'expo-symbols';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Platform, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';

import { FitPhoto } from '@/components/fit-photo';
import { PhotoModal } from '@/components/photo-modal';
import { ThemedText } from '@/components/themed-text';
import { CurrencyFlagImage } from '@/components/domain';
import { CategoryBadge } from '@/components/domain/CategoryBadge';
import { CategoryTile } from '@/components/domain/CategoryTile';
import { TripTag } from '@/components/domain/TripTag';
import { normalizeCategoryId } from '@/config/categories';
import { getRecordCurrencyText } from '@/constants/currencies';
import type { HistoryRow } from '@/db/queries/history';
import { getHistoryById } from '@/db/queries/history';
import { RecordPlaceRow } from '@/components/proplus/proplus-shortcut';
import { useDiscardUnsavedPhoto } from '@/hooks/use-discard-unsaved-photo';
import { useHistory } from '@/hooks/use-history';
import { useProPlusEntryVisible } from '@/hooks/use-proplus';
import { useTrips } from '@/hooks/use-trips';
import { useDeletedTripsStore } from '@/stores/deleted-trips-store';
import { categoryColor, color, radius, shadow } from '@/theme/tokens';
import { useRateLabels } from '@/hooks/use-rate-labels';
import { formatForeign, formatHomeAmount, formatTripRate } from '@/utils/format';
import { type AppLanguage, type TypedTranslator, useAppLanguage, useT } from '@/i18n';
import { REGION_FORMAT } from '@/i18n/region-format';
import { deviceOffsetMinutesAt, monthDayOfKey, recordClock, recordDateKey, relativeDay, toDateKey } from '@/utils/history-date-core';
import { formatClockTime } from '@/utils/locale-date-core';
import { isDomesticRecord, normalizeHomeCurrency } from '@/utils/home-currency-core';
import { itemEditPathnameFor, itemExitPathFor } from '@/utils/item-route-core';
import { recordRateSourceRowText } from '@/utils/rate-source-core';
import { AMOUNT_BOXES, cardInnerWidth, MIN_AMOUNT_SCALE, shrinkFloorWidth } from '@/utils/text-fit';

// `t` は画面の useT() から渡す（React Compiler のメモ化が言語の変化を見られるように。Fable 5.2 の監査 SF）
function formatSavedAt(row: HistoryRow, t: TypedTranslator, language: AppLanguage): string {
  // 記録の日時の読み方は `history-date-core.ts` の1か所（GX-18 G4）
  const { hours, minutes } = recordClock(row, deviceOffsetMinutesAt);
  // 時刻の文字は `locale-date-core.ts` の `formatClockTime`（24時間は今の `HH:MM`・12時間は端末の設定のとき。G6）
  const time = formatClockTime(hours, minutes, REGION_FORMAT.clock, language, t);
  const dateKey = recordDateKey(row, deviceOffsetMinutesAt);
  const rel = relativeDay(toDateKey(new Date()), dateKey);
  if (rel === 'today') return t('itemDetail.savedAt.today', { time });
  if (rel === 'yesterday') return t('itemDetail.savedAt.yesterday', { time });
  const { month, day } = monthDayOfKey(dateKey);
  return t('itemDetail.savedAt.monthDay', { month, day, time });
}

export default function ItemDetailScreen() {
  const t = useT();
  const { fontScale, width } = useWindowDimensions();
  const language = useAppLanguage();
  const rateLabels = useRateLabels();
  const params = useLocalSearchParams<{ id?: string }>();
  const id = params.id != null ? parseInt(params.id, 10) : NaN;
  // この画面は履歴の面とカレンダーの面の両方のStackにある（`utils/item-route-core.ts`）。
  // 編集・戻れない時の戻り先は、いま開いているタブのStackの中で決める（別のタブへ移らない）
  const pathname = usePathname();
  const { history, reload, removeEntry } = useHistory();
  const { activeTrip, isReadOnlyTrip } = useTrips();
  const db = useSQLiteContext();
  const discardUnsavedPhoto = useDiscardUnsavedPhoto(); // 写真は、どの記録も使っていない時だけ消す（H-X69）
  const [photoOpen, setPhotoOpen] = useState(false);
  const proPlusEntryVisible = useProPlusEntryVisible();
  /**
   * activeTrip外の旅行の記録用fallback。
   *
   * `useHistory()`はactiveTripで絞り込まれるため、カレンダー（`useAllHistory()`＝全旅行）
   * からactiveTrip以外の記録を開くと`history`側では見つからない。その場合だけ
   * `getHistoryById`で1件読み直す（`useAllHistory()`を丸ごと使わず、見つからなかった
   * ときだけの単発クエリに留める）。`history`が変わる度（＝下のuseFocusEffectでreload
   * される度）に再評価するため、フォーカスを跨いでも最新状態を反映する。
   */
  const [fallbackItem, setFallbackItem] = useState<HistoryRow | null>(null);
  // 取得済みidを覚えておき、`history`の参照が変わる（reload毎）たびに再クエリしない
  // （見つからなかった場合もnullを結果として記録済み扱いにし、無駄な再取得を防ぐ）。
  const fetchedFallbackIdRef = useRef<number | null>(null);
  // ScrollView自体の表示可能高さとcontentContainerの実測高さを比較し、
  // 本当に収まっている時だけscrollEnabledをfalseにする（bounces/overScrollModeだけでは
  // 実測の僅かなオーバーフロー分はスクロールできてしまうため、実測ベースで止める）。
  const [scrollAreaHeight, setScrollAreaHeight] = useState(0);
  const [contentHeight, setContentHeight] = useState(0);
  const canScroll = contentHeight > scrollAreaHeight + 1;

  useFocusEffect(
    useCallback(() => {
      // フォーカスのたびにfallbackの「取得済み」印を外す。編集画面から戻った時に
      // 他旅行の記録が古い金額・写真のまま表示され続けないようにする（Codex S2-8）。
      // 続くreload()でhistoryの参照が変わり、下のeffectが1回だけ再取得する。
      fetchedFallbackIdRef.current = null;
      reload();
    }, [reload]),
  );

  useEffect(() => {
    // activeTrip内で見つかる通常経路では取得不要（`??`のショートサーキットでfallbackItemは
    // 使われないため、古い値が残っていても実害はなく、明示的にリセットする必要もない）。
    if (Number.isNaN(id) || history.some((r) => r.id === id)) return;
    // 同じidを既に取得済み（結果がnullだった場合を含む）なら、`history`の参照が
    // reload毎に変わっても再クエリしない（取得済み印はフォーカス時に外す）。
    if (fetchedFallbackIdRef.current === id) return;
    fetchedFallbackIdRef.current = id;
    let cancelled = false;
    void getHistoryById(db, id).then((row) => {
      if (!cancelled) setFallbackItem(row);
    });
    return () => {
      cancelled = true;
      // 完了前に取り消した場合は「取得済み」印を残さない（次の評価で取り直せるようにする）
      if (fetchedFallbackIdRef.current === id) fetchedFallbackIdRef.current = null;
    };
  }, [id, history, db]);

  const deletedTripIds = useDeletedTripsStore((s) => s.ids);
  const found = history.find((r) => r.id === id) ?? fallbackItem ?? undefined;
  // 完全削除した旅行の記録は「見つかりません」にする（読んだ記録を画面が持ち続けるため。設計書 §6-1）
  const item = found?.trip_id != null && deletedTripIds.has(found.trip_id) ? undefined : found;

  if (!item) {
    return (
      <View style={[styles.screen, styles.center]}>
        <ThemedText style={styles.missingText}>{t('itemDetail.notFound')}</ThemedText>
        <Pressable
          onPress={() => (router.canGoBack() ? router.back() : router.replace(itemExitPathFor(pathname)))}
          accessibilityRole="button"
          style={styles.missingBtn}>
          <ThemedText style={styles.missingBtnText}>{t('common.back')}</ThemedText>
        </Pressable>
      </View>
    );
  }

  const isPurchased = (item.is_purchased ?? 0) === 1;
  const isForeign = !isDomesticRecord(item);
  const statusLabel = isPurchased ? t('converter.status.purchased') : t('converter.status.candidate');
  const statusBg = isPurchased ? color.primarySoft : color.candidateSoft;
  const statusFg = isPurchased ? color.purchasedText : color.candidateTextOnSoft;
  const categoryTone = categoryColor[normalizeCategoryId(item.category) ?? 'none'];
  const title = item.memo?.trim() ? item.memo.trim() : t('itemDetail.noMemo');
  // 無料版で記録対象以外の旅行（終了済み等）の記録も、保存済みの記録は通常どおり編集できる。
  // 新しい記録を追加できないことだけを案内する（2026-10-20 Human確定）
  const readOnly = isReadOnlyTrip(item.trip_id);
  // レートの出所の行（設計書 §4-2-4）。保存された4列だけから作る（今の為替・旅行の今の値は見ない：INV-02）。
  // 出所が NULL（v8 より前・版 7 の DB で保存した記録）・国内（none）・知らない値の時は null＝行を出さない（今の表示のまま）
  const rateSourceText = recordRateSourceRowText(item, {
    manual: t('record.rateSource.manual'),
    auto: t('record.rateSource.auto'),
    noProvider: t('record.rateSource.noProvider'),
    autoDetail: ({ date, provider, fetched }) => t('record.rateSource.autoDetail', { date, provider, fetched }),
  });

  function handleDelete() {
    if (!item) return;
    Alert.alert(t('itemDetail.alert.delete.title'), t('itemDetail.alert.delete.body'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('common.delete'),
        style: 'destructive',
        onPress: async () => {
          // DB削除が成功してから写真fileを消す（逆順だとDB削除失敗時に記録だけ残り写真が消える）
          try {
            await removeEntry(item.id);
          } catch (err) {
            console.warn('[item-detail delete error]', err);
            Alert.alert(t('itemDetail.alert.deleteFailed.title'), t('itemDetail.alert.deleteFailed.body'), [{ text: t('common.ok') }]);
            return;
          }
          if (item.image_uri && Platform.OS !== 'web') {
            try { await discardUnsavedPhoto(item.image_uri); } catch {}
          }
          if (router.canGoBack()) router.back();
          else router.replace(itemExitPathFor(pathname));
        },
      },
    ]);
  }

  return (
    <View style={styles.screen}>
      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scroll}
        onLayout={(e) => setScrollAreaHeight(e.nativeEvent.layout.height)}
        onContentSizeChange={(_w, h) => setContentHeight(h)}
        scrollEnabled={canScroll}
        bounces={canScroll}
        overScrollMode={canScroll ? 'auto' : 'never'}>
        {/* 大判写真。保存写真全体を、写真そのものの縦横比の枠で見せる＝保存前のプレビュー（カメラ画面）と同じ範囲・同じ形。
            旧：全幅×220の枠（cover＝中央帯だけ → contain＝縦撮りは左右に大きな余白）。
            大きさの上限は utils/photo-preview-layout.ts。タップで拡大。写真なしの表示は従来どおり。 */}
        {item.image_uri ? (
          <FitPhoto
            uri={item.image_uri}
            surface="detail"
            saved
            borderRadius={radius.cardLg}
            onPress={() => setPhotoOpen(true)}
            accessibilityLabel={t('photoTranslation.zoom.a11y')}
          />
        ) : (
          <View style={[styles.photo, { backgroundColor: categoryTone.soft }]}>
            <View style={styles.photoPlaceholder}>
              <CategoryTile category={item.category} size={72} />
              <ThemedText style={[styles.photoPlaceholderText, { color: categoryTone.onSoft }]}>{t('itemDetail.noPhoto')}</ThemedText>
            </View>
          </View>
        )}

        {/* タイトル＋状態 */}
        <View style={styles.titleRow}>
          <ThemedText style={[styles.title, !item.memo?.trim() && styles.titleMuted]} numberOfLines={2}>
            {title}
          </ThemedText>
          <View style={[styles.statusChip, { backgroundColor: statusBg }]}>
            <ThemedText style={[styles.statusChipText, { color: statusFg }]}>{statusLabel}</ThemedText>
          </View>
        </View>

        {/* 円換算ヒーロー */}
        <View style={styles.heroRow}>
          <View style={[styles.heroLeft, { minWidth: shrinkFloorWidth(formatHomeAmount(item.jpy_amount, item.home_currency), styles.heroJpy.fontSize, fontScale, cardInnerWidth(width, ...AMOUNT_BOXES.itemDetailHero)) }]}>
            <ThemedText style={styles.heroLabel}>
              {normalizeHomeCurrency(item.home_currency) === 'JPY'
                ? t('itemDetail.hero.jpy')
                : t('home.convertedLabel', { currency: normalizeHomeCurrency(item.home_currency) })}
            </ThemedText>
            <ThemedText style={styles.heroJpy} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={MIN_AMOUNT_SCALE}>{formatHomeAmount(item.jpy_amount, item.home_currency)}</ThemedText>
          </View>
          {isForeign && (
            <View style={styles.heroRight}>
              <ThemedText style={styles.heroForeign}>
                {formatForeign(item.foreign_amount, item.currency)}
              </ThemedText>
              <ThemedText style={styles.heroRate}>{formatTripRate(item.rate_used, item.currency, item.home_currency, rateLabels)}</ThemedText>
            </View>
          )}
        </View>

        {/* 情報行 */}
        <View style={styles.infoCard}>
          <View style={styles.infoRow}>
            <ThemedText style={styles.infoLabel}>{t('itemDetail.info.currency')}</ThemedText>
            <View style={styles.infoValueRow}>
              <CurrencyFlagImage currency={item.currency} size={14} outlined />
              <ThemedText style={styles.infoValue}>
                {getRecordCurrencyText(item.currency, normalizeHomeCurrency(item.home_currency), t)}
              </ThemedText>
            </View>
          </View>
          <View style={styles.infoSep} />
          <View style={[styles.infoRow, styles.infoRowWrap]}>
            <ThemedText style={styles.infoLabel}>{t('itemDetail.info.trip')}</ThemedText>
            {/* fallback取得（他旅行のレコード）ではactiveTripの名前と色を出すと誤情報になるため、
                trip_idが一致する場合のみ旅行の札を出す。 */}
            {activeTrip != null && item.trip_id === activeTrip.id ? (
              <View style={styles.infoBadge}>
                {/* label：読み上げを「項目名、旅行名」のままにする */}
                <TripTag trip={activeTrip} label={activeTrip.name} maxWidth="100%" wrap />
              </View>
            ) : (
              <ThemedText style={styles.infoValue}>—</ThemedText>
            )}
          </View>
          <View style={styles.infoSep} />
          <View style={[styles.infoRow, styles.infoRowWrap]}>
            <ThemedText style={styles.infoLabel}>{t('itemDetail.info.category')}</ThemedText>
            {/* 未設定・未知の値はどちらも「未分類」と表示する（CategoryBadgeが正規化する） */}
            <View style={styles.infoBadge}>
              <CategoryBadge category={item.category} />
            </View>
          </View>
          {rateSourceText != null && (
            <>
              <View style={styles.infoSep} />
              <View style={styles.infoRow}>
                <ThemedText style={styles.infoLabel}>{t('record.rateSource.label')}</ThemedText>
                <ThemedText style={styles.infoValue}>{rateSourceText}</ThemedText>
              </View>
            </>
          )}
          <View style={styles.infoSep} />
          <View style={styles.infoRow}>
            <ThemedText style={styles.infoLabel}>{t('itemDetail.info.savedAt')}</ThemedText>
            <ThemedText style={styles.infoValue}>{formatSavedAt(item, t, language)}</ThemedText>
          </View>
        </View>
        {/* Pro+ の場所（この記録を買った・見た場所）。表示と画面の移動だけで、記録の保存・DB には触れない。本番は出ない（2026-12-02） */}
        {proPlusEntryVisible && <RecordPlaceRow historyId={item.id} tripId={item.trip_id} />}
        {readOnly && (
          <ThemedText style={styles.readOnlyNote}>
            {t('itemDetail.readOnlyNote')}
          </ThemedText>
        )}
      </ScrollView>

      {/* 固定フッター：削除（控えめ）＋ 編集する（主導線） */}
      <View style={styles.footer}>
        <Pressable
          onPress={handleDelete}
          accessibilityRole="button"
          accessibilityLabel={t('common.delete')}
          style={({ pressed }) => [styles.deleteBtn, pressed && styles.pressed]}>
          <SymbolView name={{ ios: 'trash', android: 'delete', web: 'delete' }} tintColor={color.danger} size={18} />
        </Pressable>
        <Pressable
          onPress={() => router.push({ pathname: itemEditPathnameFor(pathname), params: { id: String(item.id) } })}
          accessibilityRole="button"
          style={({ pressed }) => [styles.editBtn, pressed && styles.pressed]}>
          <ThemedText style={styles.editBtnText}>{t('itemDetail.edit')}</ThemedText>
        </Pressable>
      </View>

      <PhotoModal uri={photoOpen ? item.image_uri : null} onClose={() => setPhotoOpen(false)} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bgScreen },
  center: { alignItems: 'center', justifyContent: 'center', gap: 16 },
  missingText: { fontSize: 15, fontWeight: '600', color: color.muted },
  missingBtn: {
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: radius.button,
    borderWidth: 1.5,
    borderColor: color.inputBorder,
  },
  missingBtnText: { fontSize: 15, fontWeight: '700', color: color.body },
  // ScrollView本体に明示flex:1を与え、screen内の利用可能高さを正しく確定させる
  // （これが無いとcontentに合わせて自分自身の高さを決めてしまい、実測との比較がずれる）。
  scrollView: { flex: 1 },
  scroll: {
    padding: 18,
    // 固定フッターは兄弟View（下に別途ある）なので、ここでクリア用の大きい余白は不要。
    // 小さい端末で実際に入り切らない時の最低限の余白として小さめに残す。
    paddingBottom: 24,
    gap: 16,
    maxWidth: 480,
    width: '100%',
    alignSelf: 'center',
  },
  photo: {
    width: '100%',
    height: 220,
    borderRadius: radius.cardLg,
    overflow: 'hidden',
  },
  photoPlaceholder: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 4 },
  photoPlaceholderText: { fontSize: 13, fontWeight: '600' },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  title: { flex: 1, fontSize: 20, fontWeight: '700', color: color.text, letterSpacing: -0.3 },
  titleMuted: { fontWeight: '600', color: color.faint },
  statusChip: { borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 4, marginTop: 2 },
  statusChipText: { fontSize: 12, fontWeight: '700' },
  heroRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 12,
  },
  heroLeft: { flexGrow: 1, flexShrink: 1, flexBasis: 0 },
  heroLabel: { fontSize: 12, fontWeight: '700', color: color.primary, marginBottom: 2 },
  heroJpy: {
    fontSize: 38,
    lineHeight: 46,
    fontWeight: '700',
    color: color.text,
    letterSpacing: -1.2,
    fontVariant: ['tabular-nums'],
  },
  heroRight: { alignItems: 'flex-end', gap: 2, paddingBottom: 6, marginLeft: 'auto' },
  heroForeign: {
    fontSize: 16,
    fontWeight: '700',
    color: color.body,
    fontVariant: ['tabular-nums'],
  },
  heroRate: { fontSize: 12, fontWeight: '500', color: color.muted, fontVariant: ['tabular-nums'] },
  infoCard: {
    backgroundColor: color.card,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: color.line,
    ...shadow.card,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingVertical: 14,
    paddingHorizontal: 16,
  },
  infoLabel: { fontSize: 13, fontWeight: '600', color: color.muted },
  infoValueRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  infoValue: { fontSize: 14, fontWeight: '600', color: color.text, flexShrink: 1, textAlign: 'right' },
  // 長い旅行名や大きい文字では、札を項目名の下の行へ送る
  infoRowWrap: { flexWrap: 'wrap' },
  infoBadge: { flexGrow: 1, flexShrink: 1, maxWidth: '100%', flexDirection: 'row', justifyContent: 'flex-end' },
  infoSep: { height: StyleSheet.hairlineWidth, backgroundColor: color.line2, marginLeft: 16 },
  footer: {
    flexDirection: 'row',
    gap: 12,
    paddingHorizontal: 18,
    paddingTop: 12,
    paddingBottom: 28,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: color.line2,
    backgroundColor: color.card,
  },
  deleteBtn: {
    width: 56,
    borderRadius: radius.button,
    borderWidth: 1.5,
    borderColor: color.dangerBorder,
    backgroundColor: color.dangerSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  editBtn: {
    flex: 1,
    minHeight: 52,
    borderRadius: radius.button,
    backgroundColor: color.primary,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadow.cta,
  },
  editBtnText: { fontSize: 16, fontWeight: '700', color: '#FFFFFF' },
  readOnlyNote: { fontSize: 12, fontWeight: '500', color: color.muted, lineHeight: 18, paddingHorizontal: 4 },
  pressed: { opacity: 0.85 },
});
