/**
 * PP-09 記録の分類の読み書き（Web。localStorage の記録）。条件は SQLite の 1 文と同じ：この旅行の・分類が空の記録だけに付ける／
 * 付けた値のままの記録だけを戻す。書く直前に読み直し、`category` と `updated_at` だけを差し替える（ほかの欄は元の値のまま）
 */
import { useAssistRecordsFrom, type AssistRecords } from '@/hooks/use-assist-records-shared';
import type { AssistRecordIo } from '@/lib/proplus/assist-records-core';

export type { AssistRecords } from '@/hooks/use-assist-records-shared';

const HISTORY_KEY = 'travelrate:history';

type Stored = Record<string, unknown>;

/** 読めない（JSON でない・一覧でない）は投げる（0 件にしない） */
function stored(): Stored[] {
  const raw = localStorage.getItem(HISTORY_KEY);
  if (!raw) return [];
  const rows: unknown = JSON.parse(raw);
  if (!Array.isArray(rows)) throw new Error('unreadable history');
  return rows as Stored[];
}

const text = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const tripOf = (r: Stored): number | null => (typeof r.trip_id === 'number' ? r.trip_id : null);

function patch(id: number, matches: (r: Stored) => boolean, next: Stored): number {
  let changes = 0;
  const rows = stored().map((r) => {
    if (r.id !== id || !matches(r)) return r;
    changes += 1;
    return { ...r, ...next };
  });
  if (changes > 0) localStorage.setItem(HISTORY_KEY, JSON.stringify(rows));
  return changes;
}

const IO: AssistRecordIo = {
  list: async (tripId) => stored()
    .filter((r) => r.trip_id === tripId)
    .sort((a, b) => String(b.created_at ?? '').localeCompare(String(a.created_at ?? '')) || Number(b.id) - Number(a.id))
    .map((r) => ({ id: Number(r.id), trip_id: tripOf(r), memo: text(r.memo), category: text(r.category) })),
  read: async (id) => {
    const r = stored().find((x) => x.id === id);
    return r ? { trip_id: tripOf(r), category: text(r.category), updated_at: text(r.updated_at) } : null;
  },
  set: async (id, tripId, category, stamp) => patch(id, (r) => r.trip_id === tripId && !r.category, { category, updated_at: stamp }),
  clear: async (id, tripId, category, stamp) => patch(id, (r) => r.trip_id === tripId && r.category === category, { category: null, updated_at: stamp }),
};

export function useAssistRecords(tripId: number): AssistRecords {
  return useAssistRecordsFrom(IO, tripId);
}
