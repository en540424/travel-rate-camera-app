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
 * ■ 上限に達した時の並び（独立検品 P2）：②は新しい順に上限までしか読まないが、①（ASCII だけ）は全部から探す。そのまま合わせると、
 *   「②で読めた一番古い行」より古い①の行が混ざり、**その間にあるはずの②の行（読んでいない）が抜けた並び**になる（出した古い ASCII の記録より、新しい全角のメモが無い）。
 *   そこで上限に達した時は、**②で読んだ一番古い行より古い①の行を捨てる**（`capHistoryMemoRows`）。結果は常に「見た範囲の、本当の新しい順の先頭」になり、
 *   注意の文「古い記録のメモは対象に入っていない場合があります」と意味が合う。
 * ■ 上限の判定（P3）：②は上限 + 1 件まで読み、**上限より多く読めた時だけ**「上限に達した」とする（ちょうど上限の件数なら落ちていないので注意を出さない）。
 * ■ 分けた語（画面の言語を渡した時。PP-08）：**語のままの結果は上の手順のまま作り**、その後ろに、分けた語で当たる記録（新しい順・同じ記録は 1 回）を足す。
 *   ② は読んだ行をそのまま使う。① は SELECT を 1 本足す（語の組ごとに `LIKE` の OR を、組の間は AND。組の数 1〜4 ごとの固定の文・値は bind）。
 *   組は、分野の語があれば分野の語ごとの「語か同じ物の語」、無ければ全部の語（分けた語の段の上位集合。段は JS の `matchSearchFields` が決める）。
 *   `LIKE` は語の境目を見ないので、件数の上限で先に切らない（`HISTORY_MEMO_SCAN_MAX + 1` まで読んで JS で絞る。超えたら `scanCapped`）。
 * 全角と半角の英数は NFKC で同じになる。ひらがなとカタカナは NFKC では同じにならず、同一視しない（設計どおり）。
 */
import type { SQLiteDatabase } from 'expo-sqlite';

import type { AppLanguage } from '@/i18n';
import { foldForSearch, foldTries, normalizeForSearch, searchNeedle } from '@/lib/proplus/proplus-search-core';
import { matchSearchFields, parseSearchTerms, SEARCH_TERMS_MAX, stripAccents, type ParsedSearch, type TermMatcher } from '@/lib/proplus/search-terms-core';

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
/** ②：ASCII の外の文字（改行などの制御文字を含む）を含むメモ。第1引数は読む最大の件数（呼び手は `HISTORY_MEMO_SCAN_MAX + 1` を渡す：上限を超えたかを判定するため） */
export const HISTORY_MEMO_SCAN_SQL = `SELECT ${COLUMNS} FROM conversion_history WHERE memo GLOB '*[^ -~]*' ${ORDER} LIMIT ?`;

/** `a` が `b` より古い（新しい順の並び：`created_at` の降順・同じなら `id` の降順の、後ろ側） */
export function isOlderHistoryRow(a: Pick<HistoryMemoHit, 'created_at' | 'id'>, b: Pick<HistoryMemoHit, 'created_at' | 'id'>): boolean {
  return a.created_at < b.created_at || (a.created_at === b.created_at && a.id < b.id);
}

/**
 * ①（ASCII だけ）と②（ASCII の外を含む）で読んだ行を、比べる候補にまとめる。②は `scanMax + 1` 件まで読んだ前提で、**`scanMax` 件を超えて読めた時だけ上限に達した**とする。
 * 上限に達した時は、②の候補を `scanMax` 件に切り、**②で読んだ一番古い行より古い①の行を捨てる**（見ていない②の行の抜けを、①の古い行で隠さない）
 */
export function capHistoryMemoRows(
  asciiRows: readonly HistoryMemoHit[], otherRowsRead: readonly HistoryMemoHit[], scanMax: number,
): { rows: HistoryMemoHit[]; scanCapped: boolean } {
  const scanCapped = otherRowsRead.length > scanMax;
  const other = scanCapped ? otherRowsRead.slice(0, scanMax) : [...otherRowsRead];
  if (!scanCapped || other.length === 0) return { rows: [...asciiRows, ...other], scanCapped };
  const oldest = other[other.length - 1];
  return { rows: [...asciiRows.filter((r) => !isOlderHistoryRow(r, oldest)), ...other], scanCapped };
}

/** 分けた語の文で、1 つの組に並べる `LIKE` の数（足りない分は同じ値で埋める） */
export const HISTORY_MEMO_TERM_SLOTS = 12;

/** 分けた語の ① の文（組の数 1〜`SEARCH_TERMS_MAX` ごとの固定の文。添字は組の数 − 1）。引数は組ごとに `HISTORY_MEMO_TERM_SLOTS` 個、最後に件数 */
export const HISTORY_MEMO_TERM_SQL: readonly string[] = Array.from({ length: SEARCH_TERMS_MAX }, (_, i) => {
  const group = `(${Array.from({ length: HISTORY_MEMO_TERM_SLOTS }, () => "memo LIKE ? ESCAPE '\\'").join(' OR ')})`;
  return `SELECT ${COLUMNS} FROM conversion_history WHERE memo NOT GLOB '*[^ -~]*' AND ${Array.from({ length: i + 1 }, () => group).join(' AND ')} ${ORDER} LIMIT ?`;
});

/**
 * 分けた語の ① の引数（組ごとの `LIKE` の値を並べた物）。印字できる ASCII だけのメモに当たり得ない組がある時は null（読まない）。
 * 組の値が枠を超える時は、その組では絞らない（`%%`。絞りは JS がするので漏れない）
 */
export function historyTermParams(parsed: ParsedSearch): string[] | null {
  const domain = parsed.terms.filter((t) => t.domain);
  const groups: TermMatcher[][] = domain.length > 0 ? domain.map((t) => [t, ...t.synonyms]) : parsed.terms.map((t) => [t]);
  if (groups.length === 0) return null;
  const params: string[] = [];
  for (const group of groups) {
    const texts = [...new Set(group.flatMap((m) => {
      const plain = m.loose ? stripAccents(m.text) : m.text;
      return [plain, m.text.length >= 3 ? foldForSearch(plain) : plain];
    }).filter((x) => /^[ -~]+$/.test(x)))];
    // ほかの値を含む長い値は要らない（`airplane` は `plane` の LIKE が拾う）
    const needed = texts.filter((x) => !texts.some((y) => y !== x && x.includes(y)));
    if (needed.length === 0) return null;
    const values = needed.length > HISTORY_MEMO_TERM_SLOTS ? ['%%'] : needed.map((x) => `%${escapeLike(x)}%`);
    params.push(...Array.from({ length: HISTORY_MEMO_TERM_SLOTS }, (_, i) => values[i] ?? values[0]));
  }
  return params;
}

/** 分けた語で、語のままの一致より多く当たり得るか（1 語で、入力そのまま・言い換え無しなら、増えない） */
function addsMatches(parsed: ParsedSearch): boolean {
  const [first, ...rest] = parsed.terms;
  return first !== undefined && (rest.length > 0 || first.text !== parsed.phrase || first.loose === true || first.synonyms.length > 0);
}

/** 条件に当たる行（同じ id は 1 件）を新しい順に */
function newestMatches(rows: readonly HistoryMemoHit[], match: (memo: string) => boolean): HistoryMemoHit[] {
  const seen = new Set<number>();
  const hits: HistoryMemoHit[] = [];
  for (const r of rows) {
    if (typeof r.memo !== 'string' || seen.has(r.id)) continue;
    if (!match(r.memo)) continue;
    seen.add(r.id);
    hits.push(r);
  }
  return hits.sort((a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : b.id - a.id));
}

const includesExact = (memo: string, needle: string) => normalizeForSearch(memo).includes(needle);
/** 語のままの一致（`cafe` と `Café`・`ß` と `ss` を畳んだ一致も含む） */
const includesPhrase = (memo: string, needle: string) => {
  if (includesExact(memo, needle)) return true;
  const n = normalizeForSearch(memo);
  return foldTries(needle).some(([fold, word]) => fold(n).includes(word));
};

/** 畳む比べ方まで当てて、当たり得る行だけにする（大半の当たらない行を、組ごとに比べ直さない。畳まずに当たる行は、畳んでも当たる） */
function candidates(rows: readonly HistoryMemoHit[], needle: string, parsed: ParsedSearch | null): HistoryMemoHit[] {
  return rows.filter((r) => typeof r.memo === 'string' && (includesPhrase(r.memo, needle) || (parsed !== null && matchSearchFields([r.memo], parsed) !== null)));
}

/** 語のままではないが、分けた語で当たる行（新しい順）。`taken` の記録は入れない（読む間に書き換わると、両方に当たり得る） */
function termMatches(rows: readonly HistoryMemoHit[], parsed: ParsedSearch, taken: readonly HistoryMemoHit[]): HistoryMemoHit[] {
  const ids = new Set(taken.map((r) => r.id));
  return newestMatches(rows, (memo) => !includesExact(memo, parsed.phrase) && matchSearchFields([memo], parsed, undefined, false) !== null).filter((r) => !ids.has(r.id));
}

/** 畳んではじめて当たる行（新しい順。H-X82 ④）。いつも語のまま・分けた語の行の後ろに足す */
function foldedMatches(rows: readonly HistoryMemoHit[], needle: string, parsed: ParsedSearch | null, taken: readonly HistoryMemoHit[]): HistoryMemoHit[] {
  const ids = new Set(taken.map((r) => r.id));
  // `rows` は `candidates` を通した物（畳めば当たる）
  return newestMatches(rows, (memo) => !includesExact(memo, needle) && (parsed === null || matchSearchFields([memo], parsed, undefined, false) === null))
    .filter((r) => !ids.has(r.id));
}

/**
 * 読んだ行の中から、正規化した語に当たるものを新しい順に `limit` 件まで選ぶ（SQL の結果も Web の localStorage の行も同じ関数で比べる）。
 * `language`（画面の言語）を渡すと、その後ろに分けた語で当たる行を新しい順に足す
 */
export function selectHistoryMemoHits(
  rows: readonly HistoryMemoHit[], needle: string, limit: number, scanCapped: boolean, language?: AppLanguage,
): HistoryMemoSearchResult {
  if (needle === '') return { rows: [], hasMore: false, scanCapped: false };
  const parsed = language === undefined ? null : parseSearchTerms(needle, language);
  const terms = parsed !== null && addsMatches(parsed) ? parsed : null;
  const found = candidates(rows, needle, terms);
  const hits = newestMatches(found, (memo) => includesExact(memo, needle));
  if (terms !== null) hits.push(...termMatches(found, terms, hits));
  hits.push(...foldedMatches(found, needle, terms, hits));
  return { rows: hits.slice(0, limit), hasMore: hits.length > limit, scanCapped };
}

/** 件数の引数を、安全な整数にする（0 以下・整数でない・巨大な値は既定・上限へ） */
export function clampHistoryMemoLimit(limit: unknown): number {
  if (typeof limit !== 'number' || !Number.isInteger(limit) || limit <= 0) return HISTORY_MEMO_LIMIT_DEFAULT;
  return Math.min(limit, HISTORY_MEMO_LIMIT_CEILING);
}

/**
 * 記録のメモを検索する（読み取りだけ）。語は `searchNeedle`（NFKC → 小文字 → 前後の空白を除く）で作り、空なら何も読まない。
 * 結果は語のままの一致（新しい順）→ 分けた語の一致（新しい順。`language` を渡した時だけ）→ 畳んで当たるだけの行（新しい順）の順で `limit` 件まで（`limit + 1` 件目があれば `hasMore`）
 */
export async function searchHistoryMemo(
  db: Pick<SQLiteDatabase, 'getAllAsync'>, query: string, limit: number = HISTORY_MEMO_LIMIT_DEFAULT, language?: AppLanguage,
): Promise<HistoryMemoSearchResult> {
  const needle = searchNeedle(query);
  if (needle === '') return { rows: [], hasMore: false, scanCapped: false };
  const max = clampHistoryMemoLimit(limit);
  // ASCII だけのメモは、畳んだ語で読む（`café`・`straße` はそのままでは `cafe`・`strasse` に当たらない）。畳んで変わる語は ASCII のメモにそのままは無い
  const asciiRows = await db.getAllAsync<HistoryMemoHit>(HISTORY_MEMO_LIKE_SQL, `%${escapeLike(foldForSearch(needle))}%`, max + 1);
  const otherRows = await db.getAllAsync<HistoryMemoHit>(HISTORY_MEMO_SCAN_SQL, HISTORY_MEMO_SCAN_MAX + 1);
  const merged = capHistoryMemoRows(asciiRows, otherRows, HISTORY_MEMO_SCAN_MAX);
  const exact = newestMatches(merged.rows, (memo) => includesExact(memo, needle));
  const parsed = language === undefined ? null : parseSearchTerms(needle, language);
  // 打ったとおりの行だけで上限を超えるなら、分けた語は読まない。畳んで当たる行は後ろなので、ここでは数えない
  if (parsed === null || !addsMatches(parsed) || exact.length > max) return selectHistoryMemoHits(merged.rows, needle, max, merged.scanCapped, language);

  const params = historyTermParams(parsed);
  const read = params === null
    ? []
    : await db.getAllAsync<HistoryMemoHit>(HISTORY_MEMO_TERM_SQL[params.length / HISTORY_MEMO_TERM_SLOTS - 1], ...params, HISTORY_MEMO_SCAN_MAX + 1);
  // ① の分けた語の行も上限まで。超えた時は、読んだ一番古い行より古い ② の行も捨てる（見た範囲の新しい順を保つ）
  const truncated = read.length > HISTORY_MEMO_SCAN_MAX;
  const ascii = truncated ? read.slice(0, HISTORY_MEMO_SCAN_MAX) : read;
  const pool = capHistoryMemoRows(ascii, otherRows, HISTORY_MEMO_SCAN_MAX);
  const rows = truncated ? pool.rows.filter((r) => !isOlderHistoryRow(r, ascii[ascii.length - 1])) : pool.rows;
  const found = candidates(rows, needle, parsed);
  const all = [...exact, ...termMatches(found, parsed, exact)];
  const seenFrom = truncated ? merged.rows.filter((r) => !isOlderHistoryRow(r, ascii[ascii.length - 1])) : merged.rows;
  all.push(...foldedMatches([...candidates(seenFrom, needle, parsed), ...found], needle, parsed, all));
  return { rows: all.slice(0, max), hasMore: all.length > max, scanCapped: merged.scanCapped || truncated };
}
