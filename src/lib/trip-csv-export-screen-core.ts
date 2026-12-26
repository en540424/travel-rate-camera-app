/**
 * 旅行ごとの CSV の一覧の画面の決め（H-X55・設計書 `design/px07-08-hard-delete-design-2026-12.md` §15-2）。React を使わない純粋な部品：
 * 並び・件数・押せるか・読み込みの状態・書き出しの間の印。読み取りと書き出しは呼び手の口（ここは何も書かない・消さない）。
 */
import type { TripRow } from '../db/queries/trips';
import type { MessageKey } from '../i18n/dict/index';
import type { BudgetTotals } from '../utils/budget-core';
import type { ExportStatus } from './hard-delete/trip-delete-screen-core';

export type CsvTripRow = {
  key: string;
  /** `null` は「旅行に入っていない記録」の行（名前は画面が辞書から出す） */
  tripId: number | null;
  name: string;
  /** 終了した旅行（「終了」の印） */
  ended: boolean;
  count: number;
};

export type CsvScreenData = {
  trips: readonly TripRow[];
  totals: ReadonlyMap<number, BudgetTotals>;
  /** 旅行に入っていない記録の件数 */
  withoutTrip: number;
};

/** 旅行の一覧（`trip-list`）と同じ順：終了していない旅行（使用中が先）→ 終了した旅行。旅行に入っていない記録は、在る時だけ最後 */
export function csvTripRows({ trips, totals, withoutTrip }: CsvScreenData): CsvTripRow[] {
  const live = trips.filter((trip) => trip.archived_at == null).sort((a, b) => b.is_active - a.is_active);
  const ended = trips.filter((trip) => trip.archived_at != null);
  const rows: CsvTripRow[] = [...live, ...ended].map((trip) => {
    const sums = totals.get(trip.id);
    return {
      key: String(trip.id),
      tripId: trip.id,
      name: trip.name,
      ended: trip.archived_at != null,
      count: sums ? sums.candidateCount + sums.purchasedCount : 0,
    };
  });
  if (withoutTrip > 0) rows.push({ key: 'without-trip', tripId: null, name: '', ended: false, count: withoutTrip });
  return rows;
}

export type CsvScreenState = {
  status: 'loading' | 'error' | 'ready';
  rows: readonly CsvTripRow[];
  /** 書き出している行の `key` */
  exporting: string | null;
};

/** 0 件の行・ほかの書き出しの間は押せない */
export function canPressCsvRow(state: CsvScreenState, row: CsvTripRow): boolean {
  return state.status === 'ready' && state.exporting === null && row.count > 0;
}

export type CsvScreenPorts = {
  exportCsv(row: CsvTripRow): Promise<ExportStatus>;
  alert(title: MessageKey, body: MessageKey): void;
  /** `DATA_WORK_MARK`：0 でない間は、全データの削除が始まらない */
  mark: { current: number };
};

export function createTripCsvScreen() {
  let state: CsvScreenState = { status: 'loading', rows: [], exporting: null };
  let alive = true;
  let reads = 0;
  const listeners = new Set<() => void>();
  const set = (next: Partial<CsvScreenState>): void => {
    state = { ...state, ...next };
    listeners.forEach((l) => l());
  };

  return {
    getState: (): CsvScreenState => state,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    /** 読む（手前に来るたび・やり直し）。読めない時は一覧を出さない（0 件と見せない） */
    async load(read: () => Promise<CsvScreenData>): Promise<void> {
      const id = ++reads;
      if (state.status === 'error') set({ status: 'loading' });
      try {
        const rows = csvTripRows(await read());
        if (id === reads) set({ status: 'ready', rows });
      } catch (e) {
        console.warn('[trip csv export load]', e);
        if (id === reads) set({ status: 'error', rows: [] });
      }
    },

    /** 行を押した。「書き出し済み」の印は付けない（共有を取り消しても分からない） */
    async press(row: CsvTripRow, ports: CsvScreenPorts): Promise<void> {
      if (!alive || !canPressCsvRow(state, row)) return;
      // 呼ぶ前に同期で進める（連打で 2 回流さない）
      set({ exporting: row.key });
      ports.mark.current += 1;
      let status: ExportStatus;
      try {
        status = await ports.exportCsv(row);
      } catch {
        status = 'error';
      } finally {
        ports.mark.current -= 1;
        set({ exporting: null });
      }
      // 書き出しの途中で画面を離れても、失敗は知らせる（知らせは画面に結び付かない）
      if (status === 'shared') return;
      const kind = status === 'unavailable' ? 'unavailable' : 'exportFailed';
      ports.alert(`dataManagement.alert.${kind}.title`, `dataManagement.alert.${kind}.body`);
    },

    attach(): void {
      alive = true;
    },
    detach(): void {
      alive = false;
    },
  };
}
