import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, Platform, ScrollView, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { SettingRow, SettingSection } from '@/components/ui';
import { categoryLabelKey } from '@/config/categories';
import { SHOW_PRO } from '@/config/feature-flags';
import { useHistory } from '@/hooks/use-history';
import { useIsPro } from '@/hooks/use-purchases';
import { useTrips } from '@/hooks/use-trips';
import { useT } from '@/i18n';
import { REGION_FORMAT, REGIONAL_FORMATS } from '@/i18n/region-format';
import {
  buildCsvFilename,
  buildHistoryCsv,
  type CsvFormat,
  csvLabelsFromTranslator,
  withUtf8Bom,
} from '@/lib/csv-export-core';
import { createCsvFormatChoice } from '@/lib/csv-format-preference';
import { shareCsv, type CsvShareResult } from '@/lib/csv-export-service';
import { color, radius, shadow } from '@/theme/tokens';
import { savedLocalDateTimeText, savedUtcOffsetMin, utcOffsetText } from '@/utils/history-date-core';
import { roundInHomeCurrency } from '@/utils/home-currency-core';
import { deleteStoredPhotoFile } from '@/utils/resolve-image-uri';

function StatCard({ label, value, tone }: { label: string; value: string; tone?: 'candidate' | 'purchased' }) {
  const valueColor = tone === 'candidate' ? color.candidateText : tone === 'purchased' ? color.purchasedText : color.text;
  return (
    <View style={styles.statCard}>
      <ThemedText style={[styles.statValue, { color: valueColor }]}>{value}</ThemedText>
      <ThemedText style={styles.statLabel}>{label}</ThemedText>
    </View>
  );
}

/** 端末のローカル日付を "YYYY-MM-DD" で返す（ファイル名用。UTCへ寄せない） */
function todayDateKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export default function DataManagementScreen() {
  const { history, totalCount, budgetTotals, clearAll, reload } = useHistory();
  const { activeTrip, loadTrips } = useTrips();
  const t = useT();
  const isPro = useIsPro();
  const [tripCount, setTripCount] = useState(0);
  const [isExporting, setIsExporting] = useState(false);
  // CSV の形式（G7）。公開フラグが偽の間は選びを出さず・kv を読まず・待たず、いつも comma（今のバイト）
  const [csvChoice] = useState(() => createCsvFormatChoice(REGIONAL_FORMATS, REGION_FORMAT.separators.decimal));
  const [csvFormat, setCsvFormat] = useState<CsvFormat>(() => csvChoice.current());

  useFocusEffect(
    useCallback(() => {
      reload();
      loadTrips().then((list) => setTripCount(list.length)).catch(() => {});
      if (REGIONAL_FORMATS) void csvChoice.load().then(() => setCsvFormat(csvChoice.current()));
    }, [csvChoice, loadTrips, reload]),
  );

  // 件数は表示用の最新500件（`history`）ではなく、DB集計の全件（`budgetTotals`）から出す。
  // 「保存件数」`totalCount`と同じ母集団に揃え、501件目以降が黙って落ちないようにする。
  const { candidateCount, purchasedCount } = budgetTotals;

  /**
   * 削除済み記録の写真fileを片付ける。**DB削除が成功した後**にだけ呼ぶ
   * （先にfileを消してDB削除が失敗すると、記録は残るのに写真だけ無い状態になる）。
   * 対象URIは表示用に読み込んだ500件ではなく、`clearAll`がDBから集めた削除対象全件のもの。
   */
  async function deleteHistoryPhotos(uris: string[]) {
    if (Platform.OS === 'web') return;
    await Promise.all(
      uris.map(async (uri) => {
        try {
          await deleteStoredPhotoFile(uri);
        } catch {}
      }),
    );
  }

  /**
   * CSV書き出し（Pro専用）。
   *
   * ■ 書き出す範囲
   * `useHistory()`が読み込んでいる**現在の旅行の保存記録**をそのまま出す。
   * 分析画面の「購入済みかつ期間内」という絞り込みは**流用しない**
   * （CSVは履歴データの書き出しが目的なので、候補も含めて全件出し、
   * 購入/候補は「状態」列として持たせ、受け取った側が自由に絞れる形にする）。
   *
   * ■ 読み込み上限との関係
   * `useHistory()`は表示用に最大500件しか読み込まない。保存件数がそれを超えている場合、
   * **黙って足りないCSVを渡さない**（完全な書き出しに見えて実際は欠けている状態が一番危ない）。
   * 件数が食い違う時は何件書き出すのかを明示し、ユーザーの了解を取ってから続行する。
   *
   * ■ Free時
   * ボタンは隠さず、押したらPro画面へ送る（何が得られるか分かる導線を優先）。
   */
  function handleExportCsv() {
    if (!isPro) {
      router.push('/pro');
      return;
    }
    if (activeTrip == null || history.length === 0) {
      Alert.alert(t('dataManagement.alert.noRecords.title'), t('dataManagement.alert.noRecords.body'), [
        { text: t('common.ok') },
      ]);
      return;
    }

    if (history.length < totalCount) {
      Alert.alert(
        t('dataManagement.alert.partial.title'),
        t('dataManagement.alert.partial.body', { total: totalCount, shown: history.length }),
        [
          { text: t('common.cancel'), style: 'cancel' },
          {
            text: t('dataManagement.alert.partial.confirm', { count: history.length }),
            onPress: () => void runCsvExport(),
          },
        ],
      );
      return;
    }

    void runCsvExport();
  }

  /** CSV の形式を選ぶ（公開フラグが真の時だけ呼ばれる。保存は端末の kv に1つ） */
  function chooseCsvFormat(format: CsvFormat) {
    csvChoice.choose(format);
    setCsvFormat(csvChoice.current());
  }

  /** 実際の書き出し・共有。件数の確認は`handleExportCsv`側で済ませてから呼ぶ */
  async function runCsvExport() {
    if (activeTrip == null) return;

    setIsExporting(true);
    try {
      // CSV の組み立て・共有の失敗（基準通貨の配線漏れの throw を含む）は「書き出せませんでした」へ流す
      // （未処理の Promise にして、利用者に何も出ないまま終わらせない。GX-06 段階 c-3）
      let result: CsvShareResult;
      // 形式：フラグが偽なら待たずに comma。真なら、選びの読み込みが終わっていなければ終わりを待ってから決める（読みは失敗しても例外にならない）
      const format = REGIONAL_FORMATS ? await csvChoice.formatForExport() : csvChoice.current();
      try {
        const csv = withUtf8Bom(
          buildHistoryCsv(
            history.map((row) => ({
              createdAt: row.created_at,
              entryDate: row.entry_date,
              category: row.category,
              memo: row.memo,
              isPurchased: (row.is_purchased ?? 0) === 1,
              currency: row.currency,
              foreignAmount: row.foreign_amount,
              jpyAmount: row.jpy_amount,
              rateUsed: row.rate_used,
              // 記録の基準通貨（読み出し時に付く）。全記録が 'JPY' なら CSV は今と同じ（GX-06 段階 c-3）
              homeCurrency: row.home_currency,
              // 保存時の時差（H-X18）のある記録だけ、現地の保存日時と時差を渡す（無い記録は null＝空のセル。補わない）。全部 null なら CSV は今と同じ
              savedAtLocal: savedLocalDateTimeText(row),
              utcOffset: utcOffsetText(savedUtcOffsetMin(row)),
            })),
            // CSV の言語＝表示言語（H-GX12・Human 決定A）。見出し・状態・円以外の基準通貨の見出し・分類名を、
            // すべて同じ表示言語の t から引く（混在させない）。多言語が無効な本番では t は常に ja＝出力は以前と同じ。
            // カテゴリー名は config/categories.ts の labelKey を唯一の正とする（別mapを作らない）
            {
              tripName: activeTrip.name,
              categoryLabelOf: (slug) => t(categoryLabelKey(slug)),
              ...csvLabelsFromTranslator(t),
              roundInHome: roundInHomeCurrency,
              format,
            },
          ),
        );
        result = await shareCsv(buildCsvFilename(activeTrip.name, todayDateKey()), csv, t('dataManagement.export.dialogTitle'));
      } catch (e) {
        console.warn('[csv export]', e);
        result = { status: 'error' };
      }
      if (result.status === 'unavailable') {
        Alert.alert(t('dataManagement.alert.unavailable.title'), t('dataManagement.alert.unavailable.body'), [
          { text: t('common.ok') },
        ]);
      } else if (result.status === 'error') {
        Alert.alert(t('dataManagement.alert.exportFailed.title'), t('dataManagement.alert.exportFailed.body'), [
          { text: t('common.ok') },
        ]);
      }
    } finally {
      setIsExporting(false);
    }
  }

  function handleClearAll() {
    const scoped = activeTrip != null;
    Alert.alert(
      scoped ? t('dataManagement.alert.clear.title.trip') : t('dataManagement.alert.clear.title.all'),
      t('dataManagement.alert.clear.body'),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('common.delete'),
          style: 'destructive',
          onPress: async () => {
            try {
              const { imageUris } = await clearAll();
              await deleteHistoryPhotos(imageUris);
            } catch (err) {
              console.warn('[data-management clear error]', err);
              Alert.alert(t('dataManagement.alert.clearFailed.title'), t('dataManagement.alert.clearFailed.body'), [
                { text: t('common.ok') },
              ]);
            }
          },
        },
      ],
    );
  }

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.scroll}>
        {/* 数値統計 */}
        <View style={styles.statsGrid}>
          <StatCard label={t('analytics.summary.totalCount')} value={`${totalCount}`} />
          <StatCard label={t('tripList.title')} value={`${tripCount}`} />
          <StatCard label={t('converter.status.candidate')} value={`${candidateCount}`} tone="candidate" />
          <StatCard label={t('converter.status.purchased')} value={`${purchasedCount}`} tone="purchased" />
        </View>

        {/* この端末に保存 */}
        <View style={styles.noteCard}>
          <ThemedText style={styles.noteTitle}>{t('dataManagement.note.local.title')}</ThemedText>
          <ThemedText style={styles.noteBody}>{t('dataManagement.note.local.body')}</ThemedText>
        </View>

        {/* バックアップなしの告知（P0-07） */}
        <View style={styles.noteCard}>
          <ThemedText style={styles.noteTitle}>{t('dataManagement.note.backup.title')}</ThemedText>
          <ThemedText style={styles.noteBody}>{t('dataManagement.note.backup.body')}</ThemedText>
        </View>

        {/* 書き出し（Pro）。「バックアップについて」の直後に置き、
            端末内だけに残るデータを手元へ持ち出す手段としてつなげる。
            CSV導線はアプリ内でここ1か所だけにする（複数画面へ重複配置しない）。 */}
        {SHOW_PRO && Platform.OS !== 'web' && (
          <SettingSection title={t('dataManagement.section.export')}>
            <SettingRow
              label={isExporting ? t('dataManagement.export.running') : t('dataManagement.export.button')}
              value={activeTrip != null ? t('dataManagement.export.count', { count: history.length }) : undefined}
              badge={isPro ? undefined : 'Pro'}
              onPress={isExporting ? undefined : handleExportCsv}
            />
          </SettingSection>
        )}

        {/* CSV の形式（G7）。公開フラグが真の時だけ出す（偽の時は選びも kv の読み書きも無い＝今と同じ） */}
        {REGIONAL_FORMATS && SHOW_PRO && Platform.OS !== 'web' && (
          <View>
            <SettingSection title={t('dataManagement.csvFormat.title')}>
              <SettingRow
                label={t('dataManagement.csvFormat.comma')}
                value={csvFormat === 'comma' ? '✓' : undefined}
                onPress={() => chooseCsvFormat('comma')}
              />
              <SettingRow
                label={t('dataManagement.csvFormat.semicolon')}
                value={csvFormat === 'semicolon' ? '✓' : undefined}
                onPress={() => chooseCsvFormat('semicolon')}
              />
            </SettingSection>
            <ThemedText style={styles.csvHint}>{t('dataManagement.csvFormat.hint')}</ThemedText>
          </View>
        )}

        {/* 危険な操作 */}
        <SettingSection title={t('dataManagement.section.danger')}>
          <SettingRow
            label={activeTrip != null ? t('dataManagement.clear.row.trip') : t('dataManagement.clear.row.all')}
            danger
            onPress={handleClearAll}
          />
        </SettingSection>

        <ThemedText style={styles.footerHint} onPress={() => router.back()}>
          {t('dataManagement.back')}
        </ThemedText>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bgScreen },
  scroll: {
    paddingHorizontal: 18,
    paddingTop: 18,
    paddingBottom: 60,
    gap: 18,
    maxWidth: 480,
    width: '100%',
    alignSelf: 'center',
  },
  statsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  statCard: {
    flexGrow: 1,
    flexBasis: '47%',
    backgroundColor: color.card,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: color.line,
    paddingVertical: 16,
    paddingHorizontal: 16,
    gap: 4,
    ...shadow.card,
  },
  statValue: {
    fontSize: 26,
    lineHeight: 32,
    fontWeight: '700',
    letterSpacing: -0.5,
    fontVariant: ['tabular-nums'],
  },
  statLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: color.muted,
  },
  noteCard: {
    backgroundColor: color.primarySoft2,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: color.primaryBorder,
    padding: 14,
    gap: 4,
  },
  noteTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: color.primaryDark,
  },
  noteBody: {
    fontSize: 13,
    fontWeight: '500',
    color: color.body,
    lineHeight: 20,
  },
  csvHint: {
    fontSize: 12,
    fontWeight: '500',
    color: color.muted,
    lineHeight: 18,
    paddingHorizontal: 4,
    paddingTop: 6,
  },
  footerHint: {
    fontSize: 14,
    fontWeight: '600',
    color: color.muted,
    paddingVertical: 8,
  },
});
