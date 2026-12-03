/**
 * 記録の出所の4列（`conversion_history` の `rate_source`・`rate_date`・`rate_provider`・`rate_fetched_at`）の純粋な部分
 * （W-07・設計書 `design/world-data-architecture-2026-12.md` §4-2-4・§7-1 の #8〜#11・INV-01・INV-12）。
 * react-native・expo・DB を import しない。
 *
 * - 書くのは `history.ts` の `insertHistory` の INSERT だけ。このファイルは「書いてよい形か」を検査して、列の値に直すだけ
 * - 知らない `rate_source` は NULL と同じ（出所は不明）。知らない `rate_provider` は「出典なし」（表示は `utils/rate-source-core.ts`）。
 *   どちらも `rate_used`（保存値）の表示・集計・CSV には影響しない（INV-02）
 * - 時刻の形が2つある：`rate_fetched_at` は ISO 8601（`Z` つき）、`created_at` は `'YYYY-MM-DD HH:MM:SS'`（UTC・`Z` なし）。ここは時刻を比べない
 */
import { isFxProvider } from '@/lib/fx/fx-snapshot-core';
import { isoInstantToMs, ymdToUtcMs } from '@/lib/fx/fx-staleness-core';

/** v8 で `conversion_history` に足した4列（設計書 §7-1 の #8〜#11）。`V8_COLUMNS` の後半と同じ並び */
export const HISTORY_V8_COLUMNS = ['rate_source', 'rate_date', 'rate_provider', 'rate_fetched_at'] as const;

export type RateSource = 'manual' | 'auto' | 'none';

/** 記録の出所として知っている値か（これ以外は NULL と同じ＝出所は不明） */
export function isRateSource(value: unknown): value is RateSource {
  return value === 'manual' || value === 'auto' || value === 'none';
}

/** 4列の値（DB の列・Web の欄に同じ形で書く） */
export interface ProvenanceColumns {
  rate_source: RateSource;
  rate_date: string | null;
  rate_provider: string | null;
  rate_fetched_at: string | null;
}

/**
 * 出所を4列の値にする。**書いてよい形でなければ投げる**（何も書かない。呼び手は INSERT の前に呼ぶ）。
 * - `manual`・`none`：日付・出所・取得日時は全部 null
 * - `auto`：日付は実在の `YYYY-MM-DD`・取得日時は時刻帯つきの ISO 8601・出所は null（知らない出所で保存された値の写し）か知っている値。
 *   `rate_used` は有限で >0（自動の値で 0 や NaN の記録を作らない）
 * 渡されたオブジェクトの余分なキーは使わない（4つだけ取り出す）。
 */
export function provenanceColumns(provenance: unknown, rateUsed: unknown): ProvenanceColumns {
  if (typeof provenance !== 'object' || provenance === null) throw new Error('rate provenance is invalid');
  // 各項目は1回だけ読み、検査した値の写しを書く（検査と書き込みで読み直さない。getter・Proxy が2回目に別の値を返しても、検査した値だけが書かれる。
  // `trip-auto-rate.ts` の `parseAutoRateValue` と同じ考え）
  const p = provenance as Record<string, unknown>;
  const source = p.source;
  const date = p.date;
  const provider = p.provider;
  const fetchedAt = p.fetchedAt;
  if (!isRateSource(source)) throw new Error('rate provenance source is unknown');
  if (source !== 'auto') {
    if (date !== null || provider !== null || fetchedAt !== null) throw new Error('rate provenance has details for a non-auto source');
    return { rate_source: source, rate_date: null, rate_provider: null, rate_fetched_at: null };
  }
  if (typeof rateUsed !== 'number' || !Number.isFinite(rateUsed) || rateUsed <= 0) throw new Error('auto rate provenance needs a positive rate');
  if (typeof date !== 'string' || ymdToUtcMs(date) === null) throw new Error('rate date is invalid');
  if (typeof fetchedAt !== 'string' || isoInstantToMs(fetchedAt) === null) throw new Error('rate fetchedAt is invalid');
  if (provider !== null && !isFxProvider(provider)) throw new Error('rate provider is unknown');
  return { rate_source: 'auto', rate_date: date, rate_provider: provider, rate_fetched_at: fetchedAt };
}
