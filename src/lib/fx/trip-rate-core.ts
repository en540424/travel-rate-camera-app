/**
 * 旅行の「今使うレート」を決める純粋関数 `resolveTripRate`（W-06・設計書 §4-2-3・§7-7・INV-12・INV-22）。
 * react-native・expo・辞書を import しない。
 *
 * - 入力は自前の型 `TripRateInput`（v8 の7欄は省略可。無い＝NULL＝手動）。**既存の `TripRow` の型は広げない**
 *   （W-04 が `TripRow` に7欄を足せば、`TripRow` はそのままこの型へ渡せる）
 * - 通貨コードは文字列として扱う（`base_currency: string`）。基準通貨 H の読み方（表に無い・NULL は 'JPY'）だけは、
 *   画面・記録の読み出しと同じ `normalizeHomeCurrency`（`utils/home-currency-core`）を使って食い違いを作らない
 * - 規則は上から順（R1→R2→R3→R4→R5。最初に当たったものを使う）。**別の通貨の組の値を自動の値として返す経路は無い**：
 *   R5 に入る条件が「`auto_rate_local`・`auto_rate_home` が旅行の今の（L・H）と同じ」だけ（INV-22）
 * - 画面は描画ごとに1回呼んで `resolved` を作り、換算の表示・保存可否・保存の全部にその同じ値を使う（INV-12）
 */
import type { CurrencyCode } from '../../constants/currencies';
import { normalizeHomeCurrency } from '../../utils/home-currency-core';
import { fxStaleness, isoInstantToMs, ymdToUtcMs, type FxStaleness } from './fx-staleness-core';
import { isCrossRateInRange, isFxCurrencyCode, isFxProvider, type FxProvider } from './fx-snapshot-core';

export type { FxStaleness } from './fx-staleness-core';

export type RateProvenance = {
  source: 'manual' | 'auto' | 'none';
  date: string | null; // 自動の時のレート日付
  provider: FxProvider | null; // 自動の時の出所
  fetchedAt: string | null; // 自動の時の取得日時
};

export type ResolvedTripRate = {
  rate: number; // 画面の換算と保存に使う値。使えない時は 0（＝今の「レート未設定」と同じ扱い）
  provenance: RateProvenance;
  mode: 'domestic' | 'manual' | 'auto';
  staleness: FxStaleness | null; // 自動の時だけ
  manualEnteredWhileAuto: boolean; // R3（自動の行に、v8 を知らない書き手が手入力の値を入れた）
  // この結果を作った時の旅行の組（保存の直前の照合に使う）。H は `normalizeHomeCurrency` の結果なので `CurrencyCode`、
  // L は入力の `base_currency`（`TripRateInput` では string）のまま
  basis: { tripId: number; local: string; home: CurrencyCode };
};

/**
 * W-06 は今の branch（v7）で作るので、`TripRow` を広げずに自前の入力の型を持つ。v8 の7欄は省略可（無い＝NULL＝手動）。
 * `base_currency`・`target_currency` は DB の TEXT をそのまま受ける（表に無い値も来うる）。
 */
export type TripRateInput = {
  id: number;
  base_currency: string;
  target_currency?: string | null;
  manual_rate: number | null;
  rate_mode?: string | null;
  auto_rate?: number | null;
  auto_rate_local?: string | null;
  auto_rate_home?: string | null;
  auto_rate_date?: string | null;
  auto_rate_provider?: string | null;
  auto_rate_fetched_at?: string | null;
};

/** 方式の読み方：`'auto'` だけが自動。NULL・'manual'・それ以外はすべて手動 */
export function rateModeOf(value: unknown): 'auto' | 'manual' {
  return value === 'auto' ? 'auto' : 'manual';
}

/** `readAutoRate` が返す、旅行の行に書かれていた自動の値（出所が知らない値なら `provider` は null＝「出典なし」） */
export type StoredAutoRate = {
  rate: number;
  local: string;
  home: string;
  date: string;
  provider: FxProvider | null;
  fetchedAt: string;
};

/**
 * 旅行の自動の値の6列を読む。**`auto_rate`・`auto_rate_local`・`auto_rate_home`・`auto_rate_date`・`auto_rate_fetched_at` が
 * すべて有効な時だけ**値を返し、1つでも欠ければ null（値なし）。出所は知らない値でも無効にしない（null＝出典なし）。
 * `auto_rate` は有限で >0 に加えて、クロスレートとして現実の範囲（`FX_RATE_RANGE.crossMin〜crossMax`）の中だけ有効
 * （`1e308`・`5e-324` のような桁違いの値は「値なし」）。
 * 組が旅行の今の（L・H）と同じかは見ない（`resolveTripRate` の R4・R5 が見る）。
 */
export function readAutoRate(
  trip: Pick<
    TripRateInput,
    'auto_rate' | 'auto_rate_local' | 'auto_rate_home' | 'auto_rate_date' | 'auto_rate_provider' | 'auto_rate_fetched_at'
  >,
): StoredAutoRate | null {
  const { auto_rate: rate, auto_rate_local: local, auto_rate_home: home } = trip;
  if (!isCrossRateInRange(rate)) return null;
  if (!isFxCurrencyCode(local) || !isFxCurrencyCode(home)) return null;
  if (ymdToUtcMs(trip.auto_rate_date) === null || isoInstantToMs(trip.auto_rate_fetched_at) === null) return null;
  return {
    rate,
    local,
    home,
    date: trip.auto_rate_date as string,
    provider: isFxProvider(trip.auto_rate_provider) ? trip.auto_rate_provider : null,
    fetchedAt: trip.auto_rate_fetched_at as string,
  };
}

const NO_PROVENANCE: RateProvenance = { source: 'none', date: null, provider: null, fetchedAt: null };

/**
 * 使うレートを決める（§4-2-3 の表）。
 *
 * | # | 旅行の状態 | mode | rate | provenance.source |
 * | R1 | 国内（L＝H。`rate_mode` に依らない） | domestic | `manual_rate ?? 0` | none |
 * | R2 | 方式が手動 | manual | `manual_rate ?? 0` | manual |
 * | R3 | 自動で `manual_rate` が有限で >0 | manual（manualEnteredWhileAuto） | `manual_rate` | manual |
 * | R4 | 自動で値なし、または組が今の（L・H）と違う | auto（unavailable） | 0 | auto（日付・出所・取得日時は null） |
 * | R5 | 自動で組が一致し値が有効 | auto | fresh・stale→auto_rate／needs_confirmation→`staleConfirmed` なら auto_rate、でなければ 0／unavailable→0 | auto |
 *
 * @param staleConfirmed 7日超の値を使うと利用者が確かめたか（メモリだけ・旅行ごと）
 */
export function resolveTripRate(trip: TripRateInput, now: Date, staleConfirmed: boolean): ResolvedTripRate {
  const local = trip.base_currency;
  const home = normalizeHomeCurrency(trip.target_currency);
  const basis = { tripId: trip.id, local, home };

  // R1：国内（今の画面の値 `manual_rate ?? 0` と同じ。国内の 1 は保存の4つの値の関数が決める）
  if (local === home) {
    return {
      rate: trip.manual_rate ?? 0,
      provenance: { ...NO_PROVENANCE },
      mode: 'domestic',
      staleness: null,
      manualEnteredWhileAuto: false,
      basis,
    };
  }

  // R2：手動（今の画面の `activeTrip?.manual_rate ?? 0` と同じ値）
  if (rateModeOf(trip.rate_mode) === 'manual') {
    return {
      rate: trip.manual_rate ?? 0,
      provenance: { source: 'manual', date: null, provider: null, fetchedAt: null },
      mode: 'manual',
      staleness: null,
      manualEnteredWhileAuto: false,
      basis,
    };
  }

  // R3：自動の行に、旧 Build が手入力の値を書いた（利用者が最後にはっきり入れた値を、出所 manual として使う）
  const manual = trip.manual_rate;
  if (typeof manual === 'number' && Number.isFinite(manual) && manual > 0) {
    return {
      rate: manual,
      provenance: { source: 'manual', date: null, provider: null, fetchedAt: null },
      mode: 'manual',
      staleness: null,
      manualEnteredWhileAuto: true,
      basis,
    };
  }

  // R4：自動で、値なし／組が違う（別の組の値は単位が違うので、どの経路で行が変わっても使わない：INV-22）
  const stored = readAutoRate(trip);
  if (stored === null || stored.local !== local || stored.home !== home) {
    return {
      rate: 0,
      provenance: { source: 'auto', date: null, provider: null, fetchedAt: null },
      mode: 'auto',
      staleness: 'unavailable',
      manualEnteredWhileAuto: false,
      basis,
    };
  }

  // R5：自動で、組が一致し値が有効
  const staleness = fxStaleness(stored.fetchedAt, stored.date, now);
  const usable = staleness === 'fresh' || staleness === 'stale' || (staleness === 'needs_confirmation' && staleConfirmed === true);
  return {
    rate: usable ? stored.rate : 0,
    provenance: { source: 'auto', date: stored.date, provider: stored.provider, fetchedAt: stored.fetchedAt },
    mode: 'auto',
    staleness,
    manualEnteredWhileAuto: false,
    basis,
  };
}

/**
 * 予備のレート（`exchange_rates`）に落ちてよいか（§4-2-4）。**`resolved.mode` が `manual` の時だけ**予備の値を返し、
 * 自動（R4・R5）・国内は `undefined`（自動と手入力の表の値を黙って混ぜない）。
 * 呼び手は `fallbackRate` にこの結果を渡す。core の式は変えない。
 */
export function fallbackRateForResolved(
  resolved: Pick<ResolvedTripRate, 'mode'>,
  exchangeRate: number | undefined,
): number | undefined {
  return resolved.mode === 'manual' ? exchangeRate : undefined;
}
