/**
 * 為替のスナップショット（kv の `fx_snapshot_v1`）の型・検査・クロスレート・急変の判定（W-06・設計書 §4-2-1・§4-7）。
 * 純粋関数。react-native・expo・辞書を import しない。数値は `config/fx.ts`。
 *
 * - 通貨コードは文字列（ISO 4217 の英大文字3字）として扱う。通貨の表（`constants/currencies`）は import しない：
 *   「表に無い通貨を捨てる」は、呼び手が `isKnownCurrency`（例：`isCurrencyCode`）を**必ず**渡して決める（省略できない型にして、渡し忘れで表に無い通貨が通らないようにする）
 * - 値の大きさ：USD 基準の値は `FX_RATE_RANGE.perUsd*`・クロスレートは `crossMin〜crossMax` の中だけ（外は落とす／null）
 * - **クロスレートは1つのスナップショットの値だけで作る**（INV-11）。`crossRate`・`pairFromSnapshot` はスナップショットを
 *   1つだけ受け取り、組（`local`・`home`）は値と同じ戻り値に入る。別のスナップショット・出所の値を混ぜる口が無い
 */
import { FX_RATE_RANGE, FX_VALIDATION } from '../../config/fx';
import { isoInstantToMs, rateDateAgeDays, ymdToUtcMs } from './fx-staleness-core';

export type FxProvider = 'frankfurter' | 'ecb' | 'mock';
export type FxVia = 'relay' | 'direct' | 'mock';

export type FxRateEntry = { rate: number; date: string /* YYYY-MM-DD */ };

export type FxSnapshot = {
  schema: 1;
  base: 'USD'; // レートは「1 USD あたりのその通貨」。USD 自身は 1
  provider: FxProvider; // 値の出所（中継が予備へ切り替えたら 'ecb'）
  via: FxVia; // どこから受け取ったか
  fetchedAt: string; // 出所から値を取った日時（ISO 8601・UTC）
  receivedAt: string; // 端末が受け取った日時（ISO 8601・UTC。間隔の判定に使う）
  rates: Record<string, FxRateEntry | undefined>; // 通貨コード → 値（USD を含む）
  suspect: string[]; // 前回のスナップショットとの比較で急変した通貨
};

/** 旅行の自動の値（`trips` の6列の中身）。`pairFromSnapshot` だけが作る（§4-7-4） */
export type AutoRateValue = {
  rate: number; // 1 L あたりの H（丸めない）
  local: string; // L
  home: string; // H
  date: string; // 2つの通貨のレート日付の古い方
  provider: FxProvider;
  fetchedAt: string; // 元のスナップショットの fetchedAt
};

const FX_PROVIDERS: readonly string[] = ['frankfurter', 'ecb', 'mock'];
const FX_VIAS: readonly string[] = ['relay', 'direct', 'mock'];
const CODE_SHAPE = /^[A-Z]{3}$/;

/** ISO 4217 の形（英大文字3字）か。表にあるかは見ない */
export function isFxCurrencyCode(value: unknown): value is string {
  return typeof value === 'string' && CODE_SHAPE.test(value);
}

export function isFxProvider(value: unknown): value is FxProvider {
  return typeof value === 'string' && FX_PROVIDERS.includes(value);
}

function isFxVia(value: unknown): value is FxVia {
  return typeof value === 'string' && FX_VIAS.includes(value);
}

function isPositiveFinite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

/** USD 基準の値（1 USD あたりのその通貨）として使える数か：有限・>0・現実の範囲の中（両端を含む） */
function isPerUsdRate(value: unknown): value is number {
  return isPositiveFinite(value) && value >= FX_RATE_RANGE.perUsdMin && value <= FX_RATE_RANGE.perUsdMax;
}

/** クロスレート（1 L あたりの H）として使える数か：有限・>0・現実の範囲の中（両端を含む）。`readAutoRate` も使う */
export function isCrossRateInRange(value: unknown): value is number {
  return isPositiveFinite(value) && value >= FX_RATE_RANGE.crossMin && value <= FX_RATE_RANGE.crossMax;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// ---------------------------------------------------------------------------------------------------------------------
// 急変
// ---------------------------------------------------------------------------------------------------------------------

/**
 * 急変か：`|新 / 旧 − 1| > しきい値`（既定は `config/fx.ts` の30%。**ちょうど30%は急変でない**）。
 * 旧が使えない（有限で >0 でない）時は比べるものが無いので false。新が使えない時は true（使えない値を黙って通さない）。
 */
export function exceedsSurgeThreshold(
  previousRate: number,
  nextRate: number,
  threshold: number = FX_VALIDATION.surgeThreshold,
): boolean {
  if (!isPositiveFinite(previousRate)) return false;
  if (!isPositiveFinite(nextRate)) return true;
  // `|新 / 旧 − 1| > しきい値` を、割り算の丸めで境目（ちょうど30%）がずれないよう旧を掛けた形で比べる（旧 > 0 なので同じ式）
  return Math.abs(nextRate - previousRate) > threshold * previousRate;
}

/** 前回のスナップショットと比べて急変した通貨（USD を除く）。前回に無い通貨・前回の値が使えない通貨は入れない */
export function detectSuspectCurrencies(
  previous: FxSnapshot | null | undefined,
  rates: Readonly<Record<string, FxRateEntry | undefined>>,
): string[] {
  if (!previous || !isRecord(previous.rates)) return [];
  const suspect: string[] = [];
  for (const code of Object.keys(rates)) {
    if (code === 'USD') continue;
    const next = rates[code];
    const prev = Object.prototype.hasOwnProperty.call(previous.rates, code) ? previous.rates[code] : undefined;
    if (!next || !prev) continue;
    if (exceedsSurgeThreshold(prev.rate, next.rate)) suspect.push(code);
  }
  return suspect;
}

/** 旅行へ入れる自動の値の確認の要否（§4-7-3）。`'confirm'`＝入れる前に利用者へ新旧を見せて確かめる */
export type TripAutoUpdateDecision = 'apply' | 'confirm';

/**
 * 旅行の今の自動の値と、新しい値（`pairFromSnapshot` の結果）を比べる（§4-7-3）。
 * - 旅行に**同じ組（local・home が新しい値と同じ）**の有効な値がある → 急変（>30%）なら `confirm`、でなければ `apply`
 * - 同じ組の有効な値が無い（別の組の値とは比べない：単位が違う）→ 新しい値の組の通貨（local・home）が `suspect` なら
 *   `confirm`、でなければ `apply`
 */
export function decideTripAutoUpdate(
  current: { rate: number; local: string; home: string } | null | undefined,
  next: Pick<AutoRateValue, 'rate' | 'local' | 'home'>,
  suspect: readonly string[],
): TripAutoUpdateDecision {
  if (
    current &&
    current.local === next.local &&
    current.home === next.home &&
    isPositiveFinite(current.rate)
  ) {
    return exceedsSurgeThreshold(current.rate, next.rate) ? 'confirm' : 'apply';
  }
  return suspect.includes(next.local) || suspect.includes(next.home) ? 'confirm' : 'apply';
}

// ---------------------------------------------------------------------------------------------------------------------
// 検査
// ---------------------------------------------------------------------------------------------------------------------

export type ValidateSnapshotOptions = {
  /** 検査の基準の時刻（端末の UTC の今日を決める） */
  now: Date;
  /** 前回のスナップショット（急変の通貨 `suspect` を作る）。無ければ `suspect` は空 */
  previous?: FxSnapshot | null;
  /** 表にある通貨か（必須）。表に無い通貨を捨てる。形だけを見たい時（テスト）は `() => true` を渡す */
  isKnownCurrency: (code: string) => boolean;
  /**
   * 模擬の出所（`provider: 'mock'`・`via: 'mock'`）を許すか。**省略時は偽**：本番の Build に模擬の値が入り込まない。
   * 開発の Build（`FX_SOURCE === 'mock'`）の呼び手だけが真を渡す
   */
  allowMock?: boolean;
};

/**
 * 端末に保存してあるスナップショットを旅行・作成の値に使ってよいか（W-10a2・小-4）。**取得の経路の `allowMock` と同じ線**：
 * 出所が模擬（`provider`・`via` が `mock`）の値は、`allowMock` が真の Build（`FX_SOURCE === 'mock'`）だけが使える。
 * 通信しない反映と作成の値が、取得の検査（`validateSnapshot`）を通らずに、保存済みの模擬の値を本番の旅行へ入れない
 */
export function isAllowedSnapshot(snapshot: { provider: string; via: string }, allowMock: boolean): boolean {
  return allowMock === true || (snapshot.provider !== 'mock' && snapshot.via !== 'mock');
}

export type ValidateSnapshotResult =
  | { ok: true; snapshot: FxSnapshot; dropped: string[] } // dropped：検査で落とした通貨（USD 以外）
  | { ok: false; error: 'invalid' };

/**
 * 取得した値の形の検査（§4-7-1）。
 * - `schema === 1`・`base === 'USD'`・出所・受け取り方・日時が正しくなければ全体を `invalid`
 * - 模擬の出所（`provider`・`via` が `mock`）は `allowMock` が真の時だけ通す（省略時は偽＝`invalid`）
 * - `fetchedAt`・`receivedAt` が `now` より `FX_VALIDATION.futureToleranceMs` を超えて先なら全体を `invalid`
 *   （その取得を捨てる。最後の成功を上書きしない。時計のずれの幅の内側は通す）
 * - 通貨ごとに `rate` が有限で >0 かつ `FX_RATE_RANGE.perUsd*` の中・`date` が実在の `YYYY-MM-DD` で、端末の UTC の今日の
 *   翌日より後でなく、30日より前でない。合わない通貨は**その通貨だけ落とす**（取得不可になる）。表に無い通貨は捨てる
 * - USD は `rate = 1` を補う（日付は値の中の USD の日付が使えればそれ、無ければ残った通貨の最も新しい日付）
 * - 残りが USD だけなら `invalid`
 * - 前回のスナップショットがあれば、急変の通貨を `suspect` に入れる（値は捨てない）。入力の `suspect` は読まない
 */
export function validateSnapshot(raw: unknown, options: ValidateSnapshotOptions): ValidateSnapshotResult {
  const invalid: ValidateSnapshotResult = { ok: false, error: 'invalid' };
  if (!isRecord(raw)) return invalid;
  if (raw.schema !== 1 || raw.base !== 'USD') return invalid;
  if (!isFxProvider(raw.provider) || !isFxVia(raw.via)) return invalid;
  const { now, previous = null, isKnownCurrency, allowMock = false } = options;
  if (allowMock !== true && (raw.provider === 'mock' || raw.via === 'mock')) return invalid;
  const fetchedMs = isoInstantToMs(raw.fetchedAt);
  const receivedMs = isoInstantToMs(raw.receivedAt);
  if (fetchedMs === null || receivedMs === null) return invalid;
  const nowMs = now instanceof Date ? now.getTime() : NaN;
  if (!Number.isFinite(nowMs)) return invalid;
  // 未来の取得日時・受け取り日時（端末の時計が戻っている・出所の時刻が壊れている）：幅の外は捨てる
  if (fetchedMs - nowMs > FX_VALIDATION.futureToleranceMs || receivedMs - nowMs > FX_VALIDATION.futureToleranceMs) {
    return invalid;
  }
  if (!isRecord(raw.rates)) return invalid;

  const kept: Record<string, FxRateEntry> = {};
  const dropped: string[] = [];
  let latest: string | null = null;

  const entryOk = (entry: unknown): entry is FxRateEntry => {
    if (!isRecord(entry) || !isPerUsdRate(entry.rate)) return false;
    const age = rateDateAgeDays(entry.date, now);
    if (age === null) return false;
    // 翌日より後（age < −1）でも、30日より前（age > 30）でもない
    return age >= -FX_VALIDATION.rateDateMaxFutureDays && age <= FX_VALIDATION.rateDateMaxAgeDays;
  };

  for (const code of Object.keys(raw.rates)) {
    if (code === 'USD') continue;
    if (!isFxCurrencyCode(code)) continue; // 形が違うキーは通貨ではない（落とした通貨にも数えない）
    if (!isKnownCurrency(code)) continue; // 表に無い通貨は捨てる
    const entry = raw.rates[code];
    if (!entryOk(entry)) {
      dropped.push(code);
      continue;
    }
    kept[code] = { rate: entry.rate, date: entry.date };
    if (latest === null || entry.date > latest) latest = entry.date;
  }
  if (latest === null) return invalid; // 残りが USD だけ

  const rawUsd = raw.rates.USD;
  const usdDate =
    isRecord(rawUsd) && entryOk({ rate: 1, date: rawUsd.date }) ? (rawUsd.date as string) : latest;
  const rates: Record<string, FxRateEntry | undefined> = { USD: { rate: 1, date: usdDate }, ...kept };

  return {
    ok: true,
    dropped,
    snapshot: {
      schema: 1,
      base: 'USD',
      provider: raw.provider,
      via: raw.via,
      fetchedAt: raw.fetchedAt as string,
      receivedAt: raw.receivedAt as string,
      rates,
      suspect: detectSuspectCurrencies(previous, rates),
    },
  };
}

export type ParseStoredSnapshotOptions = {
  /**
   * 表にある通貨か（省略可）。**渡された時だけ**、表に無い通貨を落とす（`suspect` からも外す）。
   * 省略時は形（英大文字3字）が正しければ表に無い通貨も残す（表の変更で、保存済みの値を丸ごと失わないため）
   */
  isKnownCurrency?: (code: string) => boolean;
};

/**
 * kv から読んだ値をスナップショットとして読む（§4-2-1「読み込みで `schema !== 1`・形が違う時は『スナップショットなし』」）。
 * 日付の新旧・取得日時が未来かは見ない（捨てずに残し、古さは `fxStaleness` が決める。時計を戻しただけで保存済みの値を失わない）。
 * 1通貨でも形が壊れていれば全体を null（壊れた値で計算しない）。`validateSnapshot` と同じ規則：
 * - USD は常に 1：USD の行が無ければ 1 を補う（日付は残った通貨の最も新しい日付）。USD の値が 1 でなければ null
 * - 値は有限で >0 かつ `FX_RATE_RANGE.perUsd*` の中。範囲の外は null
 * - USD 以外の通貨が1つも残らなければ null（`validateSnapshot` の「残りが USD だけなら `invalid`」と同じ）
 */
export function parseStoredSnapshot(raw: unknown, options: ParseStoredSnapshotOptions = {}): FxSnapshot | null {
  if (!isRecord(raw)) return null;
  if (raw.schema !== 1 || raw.base !== 'USD') return null;
  if (!isFxProvider(raw.provider) || !isFxVia(raw.via)) return null;
  if (isoInstantToMs(raw.fetchedAt) === null || isoInstantToMs(raw.receivedAt) === null) return null;
  if (!isRecord(raw.rates)) return null;
  if (!Array.isArray(raw.suspect) || !raw.suspect.every(isFxCurrencyCode)) return null;
  const isKnownCurrency = options?.isKnownCurrency;
  const kept: Record<string, FxRateEntry> = {};
  let usd: FxRateEntry | null = null;
  let latest: string | null = null;
  for (const code of Object.keys(raw.rates)) {
    const entry = raw.rates[code];
    if (!isFxCurrencyCode(code) || !isRecord(entry) || ymdToUtcMs(entry.date) === null) return null;
    const date = entry.date as string;
    if (code === 'USD') {
      if (entry.rate !== 1) return null;
      usd = { rate: 1, date };
      continue;
    }
    if (!isPerUsdRate(entry.rate)) return null;
    if (typeof isKnownCurrency === 'function' && !isKnownCurrency(code)) continue; // 渡された時だけ、表に無い通貨を落とす
    kept[code] = { rate: entry.rate, date };
    if (latest === null || date > latest) latest = date;
  }
  if (latest === null) return null; // USD 以外が1つも無い
  const rates: Record<string, FxRateEntry | undefined> = { USD: usd ?? { rate: 1, date: latest }, ...kept };
  const suspect = typeof isKnownCurrency === 'function' ? raw.suspect.filter((c) => isKnownCurrency(c)) : [...raw.suspect];
  return {
    schema: 1,
    base: 'USD',
    provider: raw.provider,
    via: raw.via,
    fetchedAt: raw.fetchedAt as string,
    receivedAt: raw.receivedAt as string,
    rates,
    suspect,
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// クロスレート（1つのスナップショットだけから）
// ---------------------------------------------------------------------------------------------------------------------

function entryOf(snapshot: FxSnapshot, code: string): FxRateEntry | null {
  if (!isFxCurrencyCode(code) || !isRecord(snapshot.rates)) return null;
  if (!Object.prototype.hasOwnProperty.call(snapshot.rates, code)) return null;
  const entry = snapshot.rates[code];
  if (!entry || !isPerUsdRate(entry.rate)) return null;
  return entry;
}

/** 1 USD あたりのその通貨。USD は常に 1。表に無い・値が使えない通貨は null */
function perUsd(snapshot: FxSnapshot, code: string): number | null {
  if (code === 'USD') return 1;
  return entryOf(snapshot, code)?.rate ?? null;
}

/**
 * 1 `local` あたりの `home`（`rates[home] / rates[local]`）。どちらかが無い・使えない・結果が現実の範囲（`crossMin〜crossMax`）の外の時は null。
 * 性質：`crossRate(s, L, H) × crossRate(s, H, L) ≈ 1`・`crossRate(s, L, L) = 1`。
 */
export function crossRate(snapshot: FxSnapshot, local: string, home: string): number | null {
  const l = perUsd(snapshot, local);
  const h = perUsd(snapshot, home);
  if (l === null || h === null) return null;
  const rate = h / l;
  return isCrossRateInRange(rate) ? rate : null;
}

/**
 * 旅行の自動の値を作る（§4-7-4）。`AutoRateValue` の組（`local`・`home`）は値と同じ戻り値に入り、§4-3 の関数はそれを
 * そのまま6列に書く（呼び手が組を別に渡さない）。
 * - 日付：2つの通貨のレート日付の古い方（USD は値の中の USD の日付。無ければ相手の日付）
 * - `provider`・`fetchedAt` は**このスナップショット**のもの
 * - `local === home`（国内）・どちらかが無い・日付が読めない時は null（取得不可）
 */
export function pairFromSnapshot(snapshot: FxSnapshot, local: string, home: string): AutoRateValue | null {
  if (!isFxCurrencyCode(local) || !isFxCurrencyCode(home) || local === home) return null;
  if (!isFxProvider(snapshot.provider) || isoInstantToMs(snapshot.fetchedAt) === null) return null;
  const rate = crossRate(snapshot, local, home);
  if (rate === null) return null;
  const dates = [local, home]
    .map((code) => entryOf(snapshot, code)?.date ?? null)
    .filter((d): d is string => d !== null);
  if (dates.length === 0 || dates.some((d) => ymdToUtcMs(d) === null)) return null;
  const date = dates.reduce((oldest, d) => (d < oldest ? d : oldest));
  return { rate, local, home, date, provider: snapshot.provider, fetchedAt: snapshot.fetchedAt };
}
