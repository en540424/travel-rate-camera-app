/**
 * PP-09 記録の分類を付ける・戻す時の決め（H-X63・W5・設計書 pp09 §4）。純粋：DB・store を読まず、口（`AssistRecordIo`）を受け取る。
 * - 1 件ずつ書く。途中で失敗しても、入った物は「入った」と数える
 * - 書く直前に毎回 `mayWrite` を見る
 * - 例外は「書けていない」ではない（書いた後にも投げ得る）。読み直して決め、読み直せなければ `unknown`（付いたとも付かないとも言わない）
 */
import { isCategoryId } from '@/config/categories';

export type AssistRecordRow = { id: number; trip_id: number | null; memo: string | null; category: string | null };

export type AssistRecordIo = {
  /** この旅行の記録（新しい順） */
  list: (tripId: number) => Promise<AssistRecordRow[]>;
  read: (id: number) => Promise<{ trip_id: number | null; category: string | null; updated_at: string | null } | null>;
  /** 返すのは変わった行の数 */
  set: (id: number, tripId: number, category: string, stamp: string) => Promise<number>;
  clear: (id: number, tripId: number, category: string, stamp: string) => Promise<number>;
};

export type AssistRecordItem = { id: number; category: string };

/**
 * `done`＝この操作で付いた・戻った。`already`＝付ける前からもう分類が付いていた／`changed`＝戻す前に分類が変わっていた。
 * `gone`＝この旅行の記録に無い。`failed`＝書けなかった。`blocked`＝今は書いてはいけないので書いていない。`unknown`＝書けたか分からない。
 * `unsure`＝書く呼び出しが投げた後で記録が変わっていて、もう確かめられない（決まった結果。`unknown` と違い、次の操作を止めない）
 */
export type AssistRecordStatus = 'done' | 'already' | 'changed' | 'gone' | 'failed' | 'blocked' | 'unknown' | 'unsure';
export type AssistRecordOutcome = AssistRecordItem & { status: AssistRecordStatus; stamp: string };
export type AssistRecordKind = 'add' | 'undo';

/** `updateCategory` と同じ形の時刻 */
export const assistRecordStamp = (now: Date): string => now.toISOString().replace('T', ' ').slice(0, 19);

const empty = (v: string | null): boolean => v === null || v === '';

/** 書いた後（または例外の後）の行を読み直して決める。`threw`＝書く呼び出しが投げた（書けたかもしれない） */
export async function settleRecord(
  io: AssistRecordIo, kind: AssistRecordKind, tripId: number, item: AssistRecordItem, stamp: string, threw: boolean,
): Promise<AssistRecordStatus> {
  let row: Awaited<ReturnType<AssistRecordIo['read']>>;
  try {
    row = await io.read(item.id);
  } catch {
    // 0 行と返ってきた時は、書けていないと分かっている
    return threw ? 'unknown' : 'failed';
  }
  if (row === null || row.trip_id !== tripId) return 'gone';
  // 書く前のまま（付ける側は空・戻す側は付けた値）なら、書けていない
  if (kind === 'add' ? empty(row.category) : row.category === item.category) return 'failed';
  if (!threw) return kind === 'add' ? 'already' : 'changed';
  // この操作の時刻でなければ、書いた後に直されたのか、書けずにほかで変わったのかは分からない
  if (row.updated_at !== stamp) return 'unsure';
  if (kind === 'add') return row.category === item.category ? 'done' : 'already';
  return empty(row.category) ? 'done' : 'changed';
}

export async function writeRecordCategories(
  io: AssistRecordIo, kind: AssistRecordKind, tripId: number, items: readonly AssistRecordItem[],
  mayWrite: () => boolean, now: () => Date = () => new Date(),
): Promise<AssistRecordOutcome[]> {
  const out: AssistRecordOutcome[] = [];
  for (const { id, category } of items) {
    const item = { id, category };
    const stamp = assistRecordStamp(now());
    let status: AssistRecordStatus;
    if (!mayWrite()) status = 'blocked';
    else if (!isCategoryId(category)) status = 'failed';
    else {
      try {
        const changes = kind === 'add' ? await io.set(id, tripId, category, stamp) : await io.clear(id, tripId, category, stamp);
        status = changes > 0 ? 'done' : await settleRecord(io, kind, tripId, item, stamp, false);
      } catch {
        status = await settleRecord(io, kind, tripId, item, stamp, true);
      }
    }
    out.push({ ...item, status, stamp });
  }
  return out;
}

/** 結果の分からなかった物を、後で読み直せた時に決め直す（書かない） */
export async function settleUnknownRecords(
  io: AssistRecordIo, kind: AssistRecordKind, tripId: number, outcomes: readonly AssistRecordOutcome[],
): Promise<AssistRecordOutcome[]> {
  const out: AssistRecordOutcome[] = [];
  for (const o of outcomes) {
    out.push(o.status === 'unknown' ? { ...o, status: await settleRecord(io, kind, tripId, o, o.stamp, true) } : o);
  }
  return out;
}

/** 送る内容の組み立て（`assist-context-core`）へ渡す形 */
export const assistContextRecords = (rows: readonly AssistRecordRow[]) =>
  rows.map((r) => ({ id: r.id, tripId: r.trip_id, memo: r.memo ?? '', category: r.category }));

/** この画面の 1 つの答えで付けた物と、最後の操作の結果 */
export type AssistRecordLog = {
  /** 保存 1 回ごとの、付いた物（新しい物が後ろ） */
  batches: readonly (readonly (AssistRecordItem & { key: string })[])[];
  last: { kind: AssistRecordKind; outcomes: readonly AssistRecordOutcome[] } | null;
};

export const EMPTY_RECORD_LOG: AssistRecordLog = { batches: [], last: null };

/**
 * 今も付けたままの物か。`rows` が null（読めていない）の間は、付けた時の結果を信じる
 */
export function recordStillOurs(item: AssistRecordItem, rows: readonly AssistRecordRow[] | null): boolean {
  return rows === null || rows.some((r) => r.id === item.id && r.category === item.category);
}

/** 保存の結果を控えに足す。`keys`＝記録の id → 案の key（同じ記録への案は 1 件しか選べない） */
export function addRecordSave(
  log: AssistRecordLog, outcomes: readonly AssistRecordOutcome[], keys: ReadonlyMap<string, string>,
): AssistRecordLog {
  const batch = outcomes.filter((o) => o.status === 'done')
    .map((o) => ({ id: o.id, category: o.category, key: keys.get(`${o.id}:${o.category}`) ?? '' }));
  return { batches: batch.length > 0 ? [...log.batches, batch] : log.batches, last: { kind: 'add', outcomes } };
}

/** 取り消しの結果を控えへ。戻った・直された・消えた・確かめられない物は、もう取り消しの対象にしない */
export function addRecordUndo(log: AssistRecordLog, outcomes: readonly AssistRecordOutcome[]): AssistRecordLog {
  const over = new Set(outcomes.filter((o) => o.status === 'done' || o.status === 'changed' || o.status === 'gone' || o.status === 'unsure').map((o) => `${o.id}:${o.category}`));
  const batches = log.batches.map((b) => b.filter((x) => !over.has(`${x.id}:${x.category}`))).filter((b) => b.length > 0);
  return { batches, last: { kind: 'undo', outcomes } };
}

/** 最後の操作に、書けたか分からない物が残っている（その間は次の「付ける」「取り消す」を受けない） */
export const recordResultUnknown = (log: AssistRecordLog): boolean => log.last?.outcomes.some((o) => o.status === 'unknown') ?? false;

/**
 * 決め直した結果を控えへ。`before`＝決め直す前の `log.last.outcomes`。前に入れた物は入れ直さず、新しく分かった物だけを足す。
 * 追加で分かった物は、**その保存と同じ 1 回分**に入れる（不明の間は次の操作を受けないので、最後の 1 回分がその保存）
 */
export function addRecordSettled(
  log: AssistRecordLog, outcomes: readonly AssistRecordOutcome[], keys: ReadonlyMap<string, string>,
): AssistRecordLog {
  const last = log.last;
  if (last === null) return log;
  const found = outcomes.filter((_, n) => last.outcomes[n].status === 'unknown');
  const settled = { kind: last.kind, outcomes };
  if (last.kind === 'undo') return { ...addRecordUndo(log, found), last: settled };
  const added = addRecordSave(EMPTY_RECORD_LOG, found, keys).batches.flat();
  const own = last.outcomes.some((o) => o.status === 'done');
  const batches = added.length === 0 ? log.batches
    : own ? [...log.batches.slice(0, -1), [...log.batches[log.batches.length - 1], ...added]] : [...log.batches, added];
  return { batches, last: settled };
}

/** 「取り消す」で戻る、一番新しい保存 1 回分のうち、今も付けたままの物 */
export function undoableRecords(log: AssistRecordLog, rows: readonly AssistRecordRow[] | null): AssistRecordItem[] {
  for (let n = log.batches.length - 1; n >= 0; n -= 1) {
    const live = log.batches[n].filter((x) => recordStillOurs(x, rows));
    if (live.length > 0) return live.map(({ id, category }) => ({ id, category }));
  }
  return [];
}
