/**
 * 通貨の選択の画面の純粋な部分（W-03・設計書 `design/world-data-architecture-2026-12.md` §2-4・§7-3）。
 * react-native・expo・辞書の値を import しない（node のテストから直接読む）。
 *
 * - **よく使う通貨**（`popularCurrencyCodes`）：先頭に既存の7通貨が今の順（USD・KRW・TWD・THB・EUR・GBP・JPY）で並び、
 *   その後ろに「今選んでいる通貨・使用中の旅行の通貨・既定の基準通貨・端末の地域の通貨」と「最近使った通貨」のうち
 *   7通貨に無いものだけが続く。今の7通貨しか使わない利用者は、一覧の中身も順番も今までと同じ
 * - **最近使った通貨**（kv の `currency_recent_v1`・最大8件）：先頭へ寄せ・重複を除き・8件で切る。壊れた値は空
 * - **検索**（`searchCurrencyCodes`）：通貨コード・英語の名前・表示言語の名前（と日本語の名前）・地域（ISO 3166 の国コード、
 *   と、渡された時は地域の名前）で当たる
 * - **選んだ通貨を呼び元へ返す**（`requestCurrencyPick`・`deliverCurrencyPick`）：旅行の作成・編集の画面が「他の通貨」から選択の画面を
 *   開いた時、選んだ通貨をその画面へ返す1回限りの経路。全体の設定（`selectedCurrency`）は書かない
 */
import type { MessageKey } from '@/i18n/dict/index';
import { CURRENCIES, CURRENCY_CODES, isCurrencyCode, matchesCurrencyQuery, type CurrencyCode } from '@/constants/currencies';

/** 「よく使う通貨」の先頭に並ぶ既存の7通貨（一度公開した順。変えない：INV-06） */
export const BASE_POPULAR_CURRENCIES = ['USD', 'KRW', 'TWD', 'THB', 'EUR', 'GBP', 'JPY'] as const satisfies readonly CurrencyCode[];

/** 最近使った通貨の最大件数（設計書 §7-3） */
export const MAX_RECENT_CURRENCIES = 8;

/** kv のキー（設計書 §7-3。値は通貨コードの JSON の配列） */
export const CURRENCY_RECENT_KEY = 'currency_recent_v1';

const BASE_SET: ReadonlySet<string> = new Set(BASE_POPULAR_CURRENCIES);

/** 重複と表に無い値を除いた通貨コードの並び（最初に出た順）。配列でない値は空 */
export function uniqueCurrencyCodes(values: unknown): CurrencyCode[] {
  if (!Array.isArray(values)) return [];
  const seen = new Set<CurrencyCode>();
  const out: CurrencyCode[] = [];
  for (const v of values) {
    if (isCurrencyCode(v) && !seen.has(v)) {
      seen.add(v);
      out.push(v);
    }
  }
  return out;
}

/** 保存された文字列（JSON の配列）→ 最近使った通貨。壊れている・配列でない・表に無いコードは落とし、8件で切る */
export function parseRecentCurrencies(raw: string | null | undefined): CurrencyCode[] {
  if (typeof raw !== 'string' || raw === '') return [];
  try {
    return uniqueCurrencyCodes(JSON.parse(raw) as unknown).slice(0, MAX_RECENT_CURRENCIES);
  } catch {
    return [];
  }
}

/** 最近使った通貨 → 保存する文字列 */
export function serializeRecentCurrencies(recent: readonly CurrencyCode[]): string {
  return JSON.stringify(uniqueCurrencyCodes(recent).slice(0, MAX_RECENT_CURRENCIES));
}

/**
 * 通貨を1つ選んだ後の「最近使った通貨」。先頭へ寄せ・重複を除き・8件で切る。表に無い値は何も足さない
 * （渡された一覧を正規化して返す）
 */
export function pushRecentCurrency(recent: readonly CurrencyCode[], code: unknown): CurrencyCode[] {
  const base = uniqueCurrencyCodes(recent);
  if (!isCurrencyCode(code)) return base.slice(0, MAX_RECENT_CURRENCIES);
  return [code, ...base.filter((c) => c !== code)].slice(0, MAX_RECENT_CURRENCIES);
}

export interface PopularCurrencyInput {
  /** 今その画面で選んでいる通貨（旅行の作成・編集の画面の通貨）。7通貨に無ければ必ず一覧に出す */
  selected?: unknown;
  /** 使用中の旅行の現地通貨・基準通貨、既定の基準通貨、端末の地域の通貨など（先に挙げた順に並べる） */
  pinned?: readonly unknown[];
  /** 最近使った通貨（新しい順） */
  recent?: readonly unknown[];
}

/**
 * 「よく使う通貨」。既存の7通貨が今の順で先頭、その後ろに「選んでいる通貨 → 固定で出す通貨 → 最近使った通貨」のうち
 * 7通貨に無いもの（重複なし・表に無い値は除く）。
 */
export function popularCurrencyCodes(input: PopularCurrencyInput = {}): CurrencyCode[] {
  const extras = uniqueCurrencyCodes([input.selected, ...(input.pinned ?? []), ...(input.recent ?? [])]).filter((c) => !BASE_SET.has(c));
  return [...BASE_POPULAR_CURRENCIES, ...extras];
}

export interface CurrencySearchOptions {
  /** 表示言語の名前・日本語の名前を引く `t`（`matchesCurrencyQuery` の `translators`）。コードの検索だけなら空でよい */
  translators?: readonly ((key: MessageKey) => string)[];
  /** 地域の名前（表示言語）を返す関数。無い・知らない地域は undefined を返す。地域のコード（`US`・`JP`・`EU`）は渡さなくても当たる */
  regionName?: (region: string) => string | undefined;
}

/** 通貨の地域（ISO 3166 の国コード。EUR は 'EU'）で当たるか。コードの完全一致、または地域の名前（渡された時）の部分一致 */
export function matchesCurrencyRegion(code: CurrencyCode, rawQuery: string, regionName?: (region: string) => string | undefined): boolean {
  const q = rawQuery.trim().toLowerCase();
  if (q === '') return true;
  const region = CURRENCIES[code].region;
  if (region === '') return false;
  if (region.toLowerCase() === q) return true;
  const name = regionName?.(region);
  return typeof name === 'string' && name !== '' && name.toLowerCase().includes(q);
}

/** 検索：通貨コード・英語の名前・表示言語（と日本語）の名前・地域のどれかに当たる通貨だけを、渡された順のまま返す。空の検索は全件 */
export function searchCurrencyCodes(
  codes: readonly CurrencyCode[],
  rawQuery: string,
  options: CurrencySearchOptions = {},
): CurrencyCode[] {
  const translators = options.translators ?? [];
  return codes.filter(
    (code) => matchesCurrencyQuery(code, rawQuery, ...translators) || matchesCurrencyRegion(code, rawQuery, options.regionName),
  );
}

export interface CurrencyPickerSections {
  /** 最近使った通貨のうち7通貨に無いもの（新しい順。7通貨は「よく使う通貨」に常にあるので重ねない） */
  recent: CurrencyCode[];
  /** よく使う通貨＝既存の7通貨（今の順） */
  popular: CurrencyCode[];
  /** すべての通貨のうち、上の2つに無いもの（表の順） */
  all: CurrencyCode[];
}

/**
 * 通貨選択の画面の、検索していない時の3つの区分。同じ通貨が2つの区分に出ない。
 * 最近使った通貨が無ければ `recent` は空（＝今の7通貨だけの利用者は今までと同じ「よく使う通貨」の先頭から始まる）。
 */
export function pickerSections(recentInput: readonly unknown[] = []): CurrencyPickerSections {
  const recent = uniqueCurrencyCodes(recentInput)
    .filter((c) => !BASE_SET.has(c))
    .slice(0, MAX_RECENT_CURRENCIES);
  const recentSet = new Set<CurrencyCode>(recent);
  const popular = [...BASE_POPULAR_CURRENCIES] as CurrencyCode[];
  const all = CURRENCY_CODES.filter((c) => !BASE_SET.has(c) && !recentSet.has(c));
  return { recent, popular, all };
}

/* ───────────── 選んだ通貨を呼び元へ返す1回限りの経路 ─────────────
 * 画面の移動（expo-router）の戻り値の受け渡しに頼らず、モジュールの中の1つの受け取り口で返す。
 * 呼び元は `requestCurrencyPick` で受け取り口を置いてから選択の画面を開き、画面が消える時に返された解除の関数を呼ぶ。
 * 選択の画面は選んだ通貨を `deliverCurrencyPick` で渡す（受け取り口が無ければ false）。受け取り口は1回使うと空になる。
 */
type PickListener = (code: CurrencyCode) => void;
let pendingPick: PickListener | null = null;

export function requestCurrencyPick(listener: PickListener): () => void {
  pendingPick = listener;
  return () => {
    if (pendingPick === listener) pendingPick = null;
  };
}

export function deliverCurrencyPick(code: unknown): boolean {
  const listener = pendingPick;
  if (listener == null || !isCurrencyCode(code)) return false;
  pendingPick = null;
  listener(code);
  return true;
}

/**
 * 選択の画面を開いている間は、同じ画面から2つ目の選択の画面を開かせない（「他の通貨」を2回押すと選択の画面が2枚重なり、
 * 下の画面の選択が黙って捨てられた：受け取り口は1つで、上の画面の選択で空になるため）。
 * 呼び元の画面が ref のフラグを持ち、開く前にこれを呼ぶ。真なら開いてよい（フラグを立てる）・偽なら何もしない。
 * フラグは画面に戻った時（フォーカス）に呼び元が `current = false` に戻す。
 */
export function tryBeginPick(flag: { current: boolean }): boolean {
  if (flag.current) return false;
  flag.current = true;
  return true;
}

export function hasPendingCurrencyPick(): boolean {
  return pendingPick != null;
}
