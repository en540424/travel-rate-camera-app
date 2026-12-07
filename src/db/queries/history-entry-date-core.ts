/**
 * 記録の「買った日」（`conversion_history.entry_date`・`YYYY-MM-DD`）を INSERT と同じ1文に書くための純粋な部分
 * （H-X25 5-B・B5。設計 `hx25-5b-design` §2-5・H-X18 設計 §2-2）。react-native・expo・DB を import しない（`node --test` から直接 import できる）。
 *
 * - `entry_date` は**利用者が決める日**（時刻なし）。表示・まとめは「`entry_date` があればそれが最優先」（`utils/history-date-core.ts`）。
 *   保存した瞬間の `created_at`・時差・名前（H-X18）とは**別の物**で、`entry_date` を渡しても `created_at` 等は保存した瞬間の端末の値のまま
 * - 渡さない（`undefined`）呼び出しは、文も引数も今までと同じ（`entry_date` は NULL のまま）
 * - 渡す時は、既存の INSERT の文の**列の並びと値の並びの末尾に1つ足すだけ**（別の UPDATE を後から流さない＝同じ1文）。
 *   文は `history.ts` の2つの INSERT（版 7 の10列・版 8 の17列）のまま置き、ここの関数が実行時に足す
 */

/** 買った日として書いてよい形：`YYYY-MM-DD`（暦に実在する日。年は 0001〜9999。時刻・空白・別の区切りは通さない） */
const ENTRY_DATE_SHAPE = /^(\d{4})-(\d{2})-(\d{2})$/;

const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/** 書いてよい買った日ならそのままの文字列、それ以外（形が違う・暦に無い日・文字でない値）は null */
export function normalizeEntryDate(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const m = ENTRY_DATE_SHAPE.exec(value);
  if (m === null) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (year < 1 || month < 1 || month > 12) return null;
  const last = month === 2 && isLeapYear(year) ? 29 : DAYS_IN_MONTH[month - 1];
  if (day < 1 || day > last) return null;
  return value;
}

/** 書く前の検査：書いてよい形ならそのまま返し、そうでなければ何も書かずに投げる（同期） */
export function assertEntryDate(value: unknown): string {
  const text = normalizeEntryDate(value);
  if (text === null) throw new Error('entry_date must be a real calendar date as YYYY-MM-DD');
  return text;
}

/** `INSERT INTO 表 (列, …, 列) VALUES (?, …, ?)` の形（列にも値にもかっこを含まない1文）。表の名前はここに書かない */
const INSERT_SHAPE = /^(INSERT INTO \w+ \([^()]*)(\)\s*VALUES \()([^()]*)\)$/;

/**
 * INSERT の文に `entry_date` の列と `?` を1つずつ末尾に足した文。`entryDate` が `undefined` なら文をそのまま返す（文字まで同じ）。
 * 文の形が違えば（列・値にかっこがある等）投げる：形の違う文に黙って列を足さない
 */
export function withEntryDateColumn(sql: string, entryDate: string | undefined): string {
  if (entryDate === undefined) return sql;
  const m = INSERT_SHAPE.exec(sql);
  if (m === null) throw new Error('entry_date: unexpected INSERT statement shape');
  return `${m[1]}, entry_date${m[2]}${m[3]}, ?)`;
}

/** `withEntryDateColumn` が足した `?` に渡す値（足していない時は空）。引数の末尾に展開して渡す */
export function entryDateParams(entryDate: string | undefined): string[] {
  return entryDate === undefined ? [] : [entryDate];
}
