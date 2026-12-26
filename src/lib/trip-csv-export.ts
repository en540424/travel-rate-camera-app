/**
 * 旅行 1 件の記録の CSV を組み立てて共有する（PX-07 の単位 HD-08・`design/px07-08-hard-delete-design-2026-12.md` §6-1・§12）。
 * 旅行の削除の前の書き出しと、旅行ごとの一覧（H-X55。データ管理の CSV の行と全データの削除の前）が同じ道を通る。ここは画面を出さない（Alert は呼び手）。Pro の判定も呼び手がする。
 * CSV の文字列の決めは `csv-export-core.ts`、ファイルと共有は `csv-export-service.ts`。
 */
import type { SQLiteDatabase } from 'expo-sqlite';

import { categoryLabelKey } from '@/config/categories';
import { getHistoryForTrip, getHistoryWithoutTrip, type HistoryRow } from '@/db/queries/history';
import type { TypedTranslator } from '@/i18n';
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
import { savedLocalCsvCells } from '@/utils/history-date-core';
import { roundInHomeCurrency } from '@/utils/home-currency-core';

/** SQLite の LIMIT は負の値なら上限なし。`getHistoryForTrip` の表示用の上限を掛けずに、旅行の全件を読む */
const ALL_ROWS = -1;

/** 端末のローカル日付を "YYYY-MM-DD" で返す（ファイル名用。UTCへ寄せない） */
function todayDateKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * 渡された行をそのまま CSV にして共有する（行は読み直さない・絞らない）。
 * 失敗は投げずに `{ status: 'error' }` にする。
 */
export async function shareHistoryCsv(
  history: readonly HistoryRow[],
  tripName: string,
  t: TypedTranslator,
  format: CsvFormat,
): Promise<CsvShareResult> {
  // CSV の組み立て・共有の失敗（基準通貨の配線漏れの throw を含む）は「書き出せませんでした」へ流す
  // （未処理の Promise にして、利用者に何も出ないまま終わらせない。GX-06 段階 c-3）
  let result: CsvShareResult;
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
          ...savedLocalCsvCells(row),
        })),
        // CSV の言語＝表示言語（H-GX12・Human 決定A）。見出し・状態・円以外の基準通貨の見出し・分類名を、
        // すべて同じ表示言語の t から引く（混在させない）。多言語が無効な本番では t は常に ja＝出力は以前と同じ。
        // カテゴリー名は config/categories.ts の labelKey を唯一の正とする（別mapを作らない）
        {
          tripName,
          categoryLabelOf: (slug) => t(categoryLabelKey(slug)),
          ...csvLabelsFromTranslator(t),
          roundInHome: roundInHomeCurrency,
          format,
        },
      ),
    );
    result = await shareCsv(buildCsvFilename(tripName, todayDateKey()), csv, t('dataManagement.export.dialogTitle'));
  } catch (e) {
    console.warn('[csv export]', e);
    result = { status: 'error' };
  }
  return result;
}

/**
 * 旅行を指定して、その旅行の**全件**（終了した旅行も・表示用の上限なし）を CSV にして共有する。読み取りだけ。
 * 形式はデータ管理の画面と同じ決め方（端末の選び）。読み取りの失敗も投げずに `{ status: 'error' }` にする。
 */
export async function exportTripCsv(
  db: SQLiteDatabase,
  trip: { id: number; name: string },
  t: TypedTranslator,
): Promise<CsvShareResult> {
  return readAndShare(() => getHistoryForTrip(db, trip.id, ALL_ROWS), trip.name, t);
}

/** 旅行に入っていない記録（H-X55）の全件を CSV にして共有する。`name` はファイル名と「旅行名」の列に出る。読み取りだけ */
export async function exportWithoutTripCsv(db: SQLiteDatabase, name: string, t: TypedTranslator): Promise<CsvShareResult> {
  return readAndShare(() => getHistoryWithoutTrip(db), name, t);
}

async function readAndShare(read: () => Promise<HistoryRow[]>, name: string, t: TypedTranslator): Promise<CsvShareResult> {
  const choice = createCsvFormatChoice(REGIONAL_FORMATS, REGION_FORMAT.separators.decimal);
  void choice.load();
  const format = await choice.formatForExport();
  let history: HistoryRow[];
  try {
    history = await read();
  } catch (e) {
    console.warn('[csv export]', e);
    return { status: 'error' };
  }
  return shareHistoryCsv(history, name, t, format);
}
