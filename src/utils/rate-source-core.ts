/**
 * レートの出所の表示の純粋な部分（W-07・設計書 `design/world-data-architecture-2026-12.md` §4-2-3「自動の値の表示」・§4-2-4）。
 * react-native・expo・辞書を import しない（文は呼び手が辞書から引いて渡す）。
 *
 * - `rateFormatSource`：レートの行を `formatShortRate`・`formatManualRate` の `source` 引数に渡す値にする
 *   （`resolved.provenance.source === 'auto'` の時だけ `'auto'`。それ以外は今までと同じ `'manual'`）
 * - `recordRateSourceView`：記録の詳細の「出所」の行。**保存された4列と、保存時の時差（H-X18）だけから作る**（今の為替・旅行の今の値は見ない：INV-02）。
 *   取得日時は、その記録の保存時の時差で現地の `MM/DD HH:mm` にする（記録の保存日時と同じ場所の時刻にそろえる。時差が無い記録は今までどおり端末の時刻帯）。
 *   出所が NULL（v8 より前・版 7 の DB・出所なしで保存した記録）・`none`（国内）・知らない値の時は null＝行を出さない。
 *   知らない `rate_provider`・読めない日付は「出典なし」・出さない（`rate_used` の表示・集計には影響しない）
 * - 時刻の形が2つある：`rate_fetched_at` は ISO 8601（`Z` つき）。`created_at`（`'YYYY-MM-DD HH:MM:SS'`・UTC・`Z` なし）とは比べない
 */
import { isRateSource } from '@/db/queries/history-provenance-core';
import { isFxProvider } from '@/lib/fx/fx-snapshot-core';
import { isoInstantToMs, ymdToUtcMs } from '@/lib/fx/fx-staleness-core';
import { deviceOffsetMinutesAt, localPartsOf, recordOffsetAt, type OffsetMinutesAt } from '@/utils/history-date-core';

/** `formatShortRate`・`formatManualRate` の `source` 引数（既定は `'manual'`＝今までと同じ出力） */
export type RateFormatSource = 'manual' | 'auto';

export function rateFormatSource(resolved: { provenance: { source: unknown } } | null | undefined): RateFormatSource {
  return resolved != null && resolved.provenance.source === 'auto' ? 'auto' : 'manual';
}

/** 出所の名前（固有名。翻訳しない） */
const PROVIDER_NAMES = { frankfurter: 'Frankfurter', ecb: 'ECB', mock: 'Mock' } as const;

export type RecordRateSourceView =
  | { kind: 'manual' }
  | {
      kind: 'auto';
      /** レート日付（`YYYY-MM-DD`）。読めなければ null */
      date: string | null;
      /** 出所の名前。知らない・無い時は null（「出典なし」） */
      providerName: string | null;
      /** 取得日時を、記録の保存時の時差（無ければ端末の時刻帯）で `MM/DD HH:mm` にした文字列。読めなければ null */
      fetched: string | null;
    };

/**
 * ISO 8601 の取得日時を、`offsetAt` の場所の `MM/DD HH:mm` にする（読めなければ null）。
 * **`offsetAt` を省略すると端末の時刻帯**（今までと同じ。H-X18 の前の呼び方は変わらない）。記録の詳細は、行の保存時の時差を渡す（`recordRateSourceView`）
 */
export function formatFetchedAt(iso: unknown, offsetAt: OffsetMinutesAt = deviceOffsetMinutesAt): string | null {
  const ms = isoInstantToMs(iso);
  if (ms === null) return null;
  const d = localPartsOf(ms, offsetAt);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.month)}/${p(d.day)} ${p(d.hours)}:${p(d.minutes)}`;
}

export function recordRateSourceView(row: {
  rate_source?: unknown;
  rate_date?: unknown;
  rate_provider?: unknown;
  rate_fetched_at?: unknown;
  /** H-X18：保存時の時差（分）。有効ならその場所の時刻で取得日時を出す。無い・無効なら端末の時刻帯 */
  created_utc_offset_min?: unknown;
}): RecordRateSourceView | null {
  const source = row.rate_source;
  if (!isRateSource(source) || source === 'none') return null;
  if (source === 'manual') return { kind: 'manual' };
  return {
    kind: 'auto',
    date: ymdToUtcMs(row.rate_date) === null ? null : (row.rate_date as string),
    providerName: isFxProvider(row.rate_provider) ? PROVIDER_NAMES[row.rate_provider] : null,
    fetched: formatFetchedAt(row.rate_fetched_at, recordOffsetAt(row, deviceOffsetMinutesAt)),
  };
}

/** 辞書から引いた文（呼び手が `t` で作る） */
export interface RecordRateSourceLabels {
  manual: string;
  auto: string;
  noProvider: string;
  /** 日付・出所・取得日時が全部ある時の文（`{date}`・`{provider}`・`{fetched}` を埋めて返す関数） */
  autoDetail: (parts: { date: string; provider: string; fetched: string }) => string;
}

/** 行の値の文字列。日付か取得日時が読めない時は、細部を捏造せず「自動」だけを出す */
export function recordRateSourceText(view: RecordRateSourceView, labels: RecordRateSourceLabels): string {
  if (view.kind === 'manual') return labels.manual;
  if (view.date === null || view.fetched === null) return labels.auto;
  return labels.autoDetail({ date: view.date, provider: view.providerName ?? labels.noProvider, fetched: view.fetched });
}

/**
 * 記録の詳細の「レートの出所」の行の値。**行を出さない時は null**（出所が NULL＝v8 より前・版 7 の DB・出所なしで保存した記録／国内の `none`／知らない値）。
 * 画面は `!= null` の時だけ行を描く（今の利用者の全記録に空の行を出さない）。保存された4列だけから作る（INV-02）
 */
export function recordRateSourceRowText(
  row: { rate_source?: unknown; rate_date?: unknown; rate_provider?: unknown; rate_fetched_at?: unknown; created_utc_offset_min?: unknown },
  labels: RecordRateSourceLabels,
): string | null {
  const view = recordRateSourceView(row);
  return view === null ? null : recordRateSourceText(view, labels);
}
