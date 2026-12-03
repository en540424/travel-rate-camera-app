/**
 * 記録のメモ（`conversion_history.memo`）の検索（PP-08 横断検索・W-18。設計書 §5-6）。**読み取りだけ**：SELECT だけで、書き込み・PRAGMA の書き込み・
 * テーブルの作成をしない。使う列は版 7 の DB にある列（`id`・`memo`・`trip_id`・`created_at`・`entry_date`）だけで、v8 の列を使わない。
 * 既存の `history.ts`・`trips.ts` は変えない（新しいファイル）。
 *
 * ■ 「NFKC で正規化して小文字にし、部分一致」を記録のメモで満たす方法
 *   SQLite の LIKE は **ASCII の英字だけ**大文字小文字を区別せず、NFKC の正規化もしない（`ＡＢＣ`・`㌔`・半角の `ｶﾞ`・分解した濁点は、`abc`・`キロ`・`ガ` に当たらない）。
 *   そこで記録を2つに分け、どちらも最後は JS の `normalizeForSearch`（メモリの検索と同じ関数）で確かめる：
 *   ① **メモが印字できる ASCII だけ**（`NOT GLOB '*[^ -~]*'`）の行は、NFKC が何も変えず、小文字化も ASCII だけ。したがって LIKE（ESCAPE つき）が
 *      そのまま正しい比べ方になり、SQL だけで足りる（`limit + 1` 件まで読む。古い記録も落ちない）。
 *   ② **ASCII の外の文字を1つでも含む**行（日本語のメモなど。正規化で並びが変わり得るので LIKE では絞れない）は、新しい順に **最大 `HISTORY_MEMO_SCAN_MAX` 件**だけ読み、
 *      JS で正規化して比べる。
 *   **全件を読まず、②の件数に上限を置く理由**：「1利用者で数千件程度」の想定（設計書 §5-6）でも、画面の入力のたびに全部のメモを読むと、古い端末で固まる。
 *   5000 件は想定の量を十分に超える値で、1行は短い列（メモは最大 `MEMO_MAX_LENGTH` 文字）だけなので、読む量は数 MB に収まる。
 *   **上限に達した時は `scanCapped` を返し**、画面が「古い記録は含まれない場合があります」と出す（落ちたことを黙らない）。上限の値は設計書にも `src/config/` にも無い
 *   （`src/config/` は触らない）ので、ここに置いて報告に書く（確定した値ではなく、変えてよい）。
 * 全角と半角の英数は NFKC で同じになる。ひらがなとカタカナは NFKC では同じにならず、同一視しない（設計どおり）。
 */
import type { SQLiteDatabase } from 'expo-sqlite';

import { normalizeForSearch, searchNeedle } from '@/lib/proplus/proplus-search-core';

/** 画面に出す記録のメモの件数の既定（種類ごとに各 50 件。`PROPLUS_LIMITS.searchPerKindMax` と同じ値） */
export const HISTORY_MEMO_LIMIT_DEFAULT = 50;
/** 1回に呼べる上限（呼び手の間違いで巨大な件数を読まない） */
export const HISTORY_MEMO_LIMIT_CEILING = 200;
/** ②（ASCII の外の文字を含むメモ）を JS で比べるために読む最大の件数（新しい順）。理由は上の説明 */
export const HISTORY_MEMO_SCAN_MAX = 5000;

/** 記録のメモの検索で返す1行（必要な列だけ。`SELECT *` にしない） */
export type HistoryMemoHit = {
  id: number;
  memo: string;
  trip_id: number | null;
  created_at: string;
  entry_date: string | null;
};

export type HistoryMemoSearchResult = {
  /** 新しい順・`limit` 件まで */
  rows: HistoryMemoHit[];
  /** `limit` 件より多く一致した（「ほか」がある）。件数そのものは数えない */
  hasMore: boolean;
  /** ②の読み込みが上限に達した（それより古い、ASCII の外の文字を含むメモは見ていない） */
  scanCapped: boolean;
};

/** LIKE の `%`・`_` と、逃がす印の `\` を、文字として扱わせる（`ESCAPE '\'` と組で使う） */
export function escapeLike(s: string): string {
  return s.replace(/[\\%_]/g, (c) => `\\${c}`);
}

const COLUMNS = 'id, memo, trip_id, created_at, entry_date';
const ORDER = 'ORDER BY created_at DESC, id DESC';

/** ①：印字できる ASCII だけのメモ。第1引数は `%<逃がした語>%`、第2引数は件数 */
export const HISTORY_MEMO_LIKE_SQL = `SELECT ${COLUMNS} FROM conversion_history WHERE memo LIKE ? ESCAPE '\\' AND memo NOT GLOB '*[^ -~]*' ${ORDER} LIMIT ?`;
/** ②：ASCII の外の文字（改行などの制御文字を含む）を含むメモ。第1引数は読む最大の件数 */
export const HISTORY_MEMO_SCAN_SQL = `SELECT ${COLUMNS} FROM conversion_history WHERE memo GLOB '*[^ -~]*' ${ORDER} LIMIT ?`;

/** 読んだ行の中から、正規化した語に当たるものだけを新しい順に `limit` 件まで選ぶ（SQL の結果も Web の localStorage の行も同じ関数で比べる） */
export function selectHistoryMemoHits(
  rows: readonly HistoryMemoHit[], needle: string, limit: number, scanCapped: boolean,
): HistoryMemoSearchResult {
  if (needle === '') return { rows: [], hasMore: false, scanCapped: false };
  const seen = new Set<number>();
  const hits: HistoryMemoHit[] = [];
  for (const r of rows) {
    if (typeof r.memo !== 'string' || seen.has(r.id)) continue;
    if (!normalizeForSearch(r.memo).includes(needle)) continue;
    seen.add(r.id);
    hits.push(r);
  }
  hits.sort((a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : b.id - a.id));
  return { rows: hits.slice(0, limit), hasMore: hits.length > limit, scanCapped };
}

/** 件数の引数を、安全な整数にする（0 以下・整数でない・巨大な値は既定・上限へ） */
export function clampHistoryMemoLimit(limit: unknown): number {
  if (typeof limit !== 'number' || !Number.isInteger(limit) || limit <= 0) return HISTORY_MEMO_LIMIT_DEFAULT;
  return Math.min(limit, HISTORY_MEMO_LIMIT_CEILING);
}

/**
 * 記録のメモを検索する（読み取りだけ）。語は `searchNeedle`（NFKC → 小文字 → 前後の空白を除く）で作り、空なら何も読まない。
 * 結果は新しい順で `limit` 件まで（`limit + 1` 件目があれば `hasMore`）
 */
export async function searchHistoryMemo(
  db: Pick<SQLiteDatabase, 'getAllAsync'>, query: string, limit: number = HISTORY_MEMO_LIMIT_DEFAULT,
): Promise<HistoryMemoSearchResult> {
  const needle = searchNeedle(query);
  if (needle === '') return { rows: [], hasMore: false, scanCapped: false };
  const max = clampHistoryMemoLimit(limit);
  const asciiRows = await db.getAllAsync<HistoryMemoHit>(HISTORY_MEMO_LIKE_SQL, `%${escapeLike(needle)}%`, max + 1);
  const otherRows = await db.getAllAsync<HistoryMemoHit>(HISTORY_MEMO_SCAN_SQL, HISTORY_MEMO_SCAN_MAX);
  return selectHistoryMemoHits([...asciiRows, ...otherRows], needle, max, otherRows.length >= HISTORY_MEMO_SCAN_MAX);
}
