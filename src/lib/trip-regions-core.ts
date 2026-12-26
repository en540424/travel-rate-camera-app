/**
 * 旅行の「行く国・地域」（PP-01・H-PP02・Human 決定 2026-12-25：任意・複数）。純粋な部分と、保存の入れ物（読み書きの関数は引数）。
 *
 * - 保存するのは **旅行の id → 国コードの一覧** だけ。置き場は `expo-sqlite/kv-store`（設計 §4-5 の c。SQLite の形・移行・Pro+ の JSON は変えない）
 * - 名前は辞書（`region.name.<コード>`）から引く。端末の Hermes に `Intl.DisplayNames` は無いので使わない
 * - 読み取りが失敗した（例外）時は何も書かない（ほかの旅行の行を消さない）。書けたかは読み直して確かめて返す
 * - 入れ物の中身が壊れている時は、空とも読み取りの失敗とも分ける。選んで保存した時だけ作り直す（メモリに良い写しが在ればそれを元にする）
 * - 形の違う行は、ほかの旅行の保存・削除では生のまま残す。完全削除した旅行の値は、書き戻さない
 */
import { CURRENCIES, type CurrencyCode } from '@/constants/currencies';
import type { MessageKey } from '@/i18n/dict/index';

import { foldTries, normalizeForSearch, searchNeedle } from './proplus/search-normalize-core';

export const TRIP_REGIONS_STORAGE_KEY = 'trip_regions_v1';
/** 1 つの旅行に入れられる数（相談の `regions_max` 以下） */
export const MAX_TRIP_REGIONS = 10;
/** 覚える旅行の数（超えたら id の小さい物から捨てる） */
export const MAX_STORED_TRIPS = 500;
export const MAX_STORED_LENGTH = 100_000;
/** 読みがこれだけ返らなければ「読めない」として先へ進める（現地の言語の読みと同じ 10 秒） */
export const REGIONS_READ_STALL_MS = 10_000;

/**
 * CLDR が名前を持つ 2 字の符号のうち、今の国と地域の全部（CLDR 48 で 244 件）。名前は `scripts/i18n/region-names.mjs` で辞書へ作る。
 * 除いた符号：まとまり（EU・EZ・UN・QO）／試験用（XA・XB・ZZ）／もう使わない古い符号と別名（AN・BU・CS・DD・DY・FX・HV・NH・RH・SU・TP・UK・VD・YD・YU・ZR）／
 * 定住する人のいない所・本国や親の符号の一部の予備の符号（BV・HM・AC・CP・CQ・DG・TA・UM・GS・TF・IO）／本国の符号で足りる物（EA・IC）。
 * XK（コソボ）は入れる。南極（AQ）は旅の行き先になるので入れる
 */
export const REGION_CODES = [
  'AD', 'AE', 'AF', 'AG', 'AI', 'AL', 'AM', 'AO', 'AQ', 'AR', 'AS', 'AT', 'AU', 'AW', 'AX', 'AZ', 'BA', 'BB', 'BD', 'BE', 'BF', 'BG', 'BH', 'BI',
  'BJ', 'BL', 'BM', 'BN', 'BO', 'BQ', 'BR', 'BS', 'BT', 'BW', 'BY', 'BZ', 'CA', 'CC', 'CD', 'CF', 'CG', 'CH', 'CI', 'CK', 'CL', 'CM', 'CN', 'CO',
  'CR', 'CU', 'CV', 'CW', 'CX', 'CY', 'CZ', 'DE', 'DJ', 'DK', 'DM', 'DO', 'DZ', 'EC', 'EE', 'EG', 'EH', 'ER', 'ES', 'ET', 'FI', 'FJ', 'FK', 'FM',
  'FO', 'FR', 'GA', 'GB', 'GD', 'GE', 'GF', 'GG', 'GH', 'GI', 'GL', 'GM', 'GN', 'GP', 'GQ', 'GR', 'GT', 'GU', 'GW', 'GY', 'HK', 'HN', 'HR', 'HT',
  'HU', 'ID', 'IE', 'IL', 'IM', 'IN', 'IQ', 'IR', 'IS', 'IT', 'JE', 'JM', 'JO', 'JP', 'KE', 'KG', 'KH', 'KI', 'KM', 'KN', 'KP', 'KR', 'KW', 'KY',
  'KZ', 'LA', 'LB', 'LC', 'LI', 'LK', 'LR', 'LS', 'LT', 'LU', 'LV', 'LY', 'MA', 'MC', 'MD', 'ME', 'MF', 'MG', 'MH', 'MK', 'ML', 'MM', 'MN', 'MO',
  'MP', 'MQ', 'MR', 'MS', 'MT', 'MU', 'MV', 'MW', 'MX', 'MY', 'MZ', 'NA', 'NC', 'NE', 'NF', 'NG', 'NI', 'NL', 'NO', 'NP', 'NR', 'NU', 'NZ', 'OM',
  'PA', 'PE', 'PF', 'PG', 'PH', 'PK', 'PL', 'PM', 'PN', 'PR', 'PS', 'PT', 'PW', 'PY', 'QA', 'RE', 'RO', 'RS', 'RU', 'RW', 'SA', 'SB', 'SC', 'SD',
  'SE', 'SG', 'SH', 'SI', 'SJ', 'SK', 'SL', 'SM', 'SN', 'SO', 'SR', 'SS', 'ST', 'SV', 'SX', 'SY', 'SZ', 'TC', 'TD', 'TG', 'TH', 'TJ', 'TK', 'TL',
  'TM', 'TN', 'TO', 'TR', 'TT', 'TV', 'TW', 'TZ', 'UA', 'UG', 'US', 'UY', 'UZ', 'VA', 'VC', 'VE', 'VG', 'VI', 'VN', 'VU', 'WF', 'WS', 'XK', 'YE',
  'YT', 'ZA', 'ZM', 'ZW',
] as const;
export type RegionCode = (typeof REGION_CODES)[number];

export const EUROZONE_REGIONS: readonly RegionCode[] = [
  'AT', 'BE', 'BG', 'CY', 'DE', 'EE', 'ES', 'FI', 'FR', 'GR', 'HR', 'IE', 'IT', 'LT', 'LU', 'LV', 'MT', 'NL', 'PT', 'SI', 'SK',
];

const KNOWN: ReadonlySet<string> = new Set(REGION_CODES);
export const isRegionCode = (value: unknown): value is RegionCode => typeof value === 'string' && KNOWN.has(value);
export const regionNameKey = (code: RegionCode): MessageKey => `region.name.${code}`;

/** 知らないコードと重複を捨てて、上限の数まで（並びは入れた順） */
export function normalizeRegions(input: unknown): RegionCode[] {
  if (!Array.isArray(input)) return [];
  return [...new Set(input.filter(isRegionCode))].slice(0, MAX_TRIP_REGIONS);
}

/** 通貨からの候補（上に出すだけで、勝手に入れない） */
export function suggestedRegions(currency: string): RegionCode[] {
  const region = CURRENCIES[currency as CurrencyCode]?.region;
  if (region === 'EU') return [...EUROZONE_REGIONS];
  return isRegionCode(region) ? [region] : [];
}

/** よく打たれる別の呼び方（辞書の名前と違う物だけ。どの表示の言語でも当てる） */
const ALIASES: Partial<Record<RegionCode, readonly string[]>> = {
  AE: ['uae'],
  BA: ['herzegovina', 'ヘルツェゴビナ'],
  CI: ['ivory coast'],
  CV: ['cabo verde'],
  CZ: ['czech republic'],
  GB: ['英国', 'uk', 'great britain', 'britain', 'england', 'イングランド', 'anh'],
  KR: ['한국', '남한'],
  MK: ['macedonia'],
  MM: ['burma', 'ビルマ'],
  MO: ['macau'],
  NL: ['holland'],
  SZ: ['swaziland'],
  TL: ['east timor'],
  TR: ['turkey', 'turkiye'],
  US: ['米国', 'usa', 'u.s.a.', 'america', 'mỹ', 'eeuu', 'ee. uu.', 'eua'],
};

/** 比べる形（全角・大文字小文字は `normalizeForSearch`、アポストロフィの形はそろえる。アクセントは `foldTries`） */
const plain = (text: string): string => normalizeForSearch(text).replace(/\u2019/g, "'");

/**
 * 名前（渡した言語のどれか）・別の呼び方・符号に当たる国。空の検索は全部。並びは `order` の順で、
 * 符号か別の呼び方か名前が**丸ごと**一致した国は先頭に出す
 */
export function searchRegions(query: string, names: readonly ((code: RegionCode) => string)[], order: readonly RegionCode[] = REGION_CODES): RegionCode[] {
  const needle = searchNeedle(query).replace(/\u2019/g, "'");
  if (needle === '') return [...order];
  const tries = foldTries(needle);
  const same = (text: string) => text === needle || tries.some(([fold, word]) => fold(text) === word);
  const part = (text: string) => text.includes(needle) || tries.some(([fold, word]) => fold(text).includes(word));
  const exact: RegionCode[] = [];
  const rest: RegionCode[] = [];
  for (const code of order) {
    const texts = [...names.map((name) => plain(name(code))), ...(ALIASES[code] ?? []).map(plain)];
    if (code.toLowerCase() === needle || texts.some(same)) exact.push(code);
    else if (texts.some(part)) rest.push(code);
  }
  return [...exact, ...rest];
}

/**
 * 名前の順に並べる。名前は 1 回だけ引き、比べる道具（`Intl.Collator`。Hermes の Intl の一覧に在る）は 1 つだけ作る。
 * 作れない端末では文字の順にする
 */
export function sortRegionsByName(codes: readonly RegionCode[], name: (code: RegionCode) => string, language: string): RegionCode[] {
  let compare: (a: string, b: string) => number = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  try {
    compare = new Intl.Collator(language).compare;
  } catch {
    // 文字の順のまま
  }
  return codes.map((code) => [code, name(code)] as const).sort((a, b) => compare(a[1], b[1])).map(([code]) => code);
}

export type TripRegionsMap = ReadonlyMap<string, readonly RegionCode[]>;
const EMPTY_MAP: TripRegionsMap = new Map();
const NONE: readonly RegionCode[] = [];
const TRIP_KEY = /^[0-9]{1,15}$/;

export function tripRegionsKey(tripId: number | null | undefined): string | null {
  if (typeof tripId !== 'number' || !Number.isSafeInteger(tripId) || tripId < 0) return null;
  return String(tripId);
}

export function regionsOf(map: TripRegionsMap, tripId: number | null | undefined): readonly RegionCode[] {
  const key = tripRegionsKey(tripId);
  return (key == null ? undefined : map.get(key)) ?? NONE;
}

/** 入れ物として読めるか（無い・空は読める。長すぎる・JSON でない・オブジェクトでない物は読めない＝中の旅行の行が分からない） */
export function isReadableTripRegions(raw: unknown): boolean {
  if (raw === null || raw === undefined || raw === '') return true;
  if (typeof raw !== 'string' || raw.length > MAX_STORED_LENGTH) return false;
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed);
  } catch {
    return false;
  }
}

/** 旅行の行を JSON のままで取り出す（形の違う行も持つ）。読めない入れ物は null */
function tripRows(raw: unknown): Map<string, unknown> | null {
  if (!isReadableTripRegions(raw)) return null;
  const parsed = typeof raw === 'string' && raw !== '' ? (JSON.parse(raw) as object) : {};
  return new Map(Object.entries(parsed).filter(([key]) => TRIP_KEY.test(key)));
}

/** 使える行だけ（国のコードを 1 つ以上持つ物） */
function validRows(rows: ReadonlyMap<string, unknown>): Map<string, RegionCode[]> {
  return new Map([...rows].flatMap(([key, value]) => {
    const codes = normalizeRegions(value);
    return codes.length > 0 ? [[key, codes] as [string, RegionCode[]]] : [];
  }));
}

/** 書く文字列。上限（旅行の数・長さ）を超える時は、形の違う行から捨てる（超えたまま書くと入れ物ごと読めなくなる） */
function serializeRows(rows: ReadonlyMap<string, unknown>, keep: string): string {
  const text = JSON.stringify(Object.fromEntries(rows));
  if (rows.size <= MAX_STORED_TRIPS && text.length <= MAX_STORED_LENGTH) return text;
  const valid = validRows(rows);
  trimToLimit(valid, keep);
  return JSON.stringify(Object.fromEntries(valid));
}

/** 壊れた物は何があっても空（例外を出さない）。置き場は `isReadableTripRegions` を先に見る */
export function parseTripRegions(raw: unknown): Map<string, RegionCode[]> {
  const map = new Map<string, RegionCode[]>();
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > MAX_STORED_LENGTH) return map;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return map;
  }
  if (parsed == null || typeof parsed !== 'object' || Array.isArray(parsed)) return map;
  for (const [key, value] of Object.entries(parsed)) {
    if (!TRIP_KEY.test(key)) continue;
    const codes = normalizeRegions(value);
    if (codes.length > 0) map.set(key, codes);
  }
  trimToLimit(map);
  return map;
}

/** `keep`（今書く旅行）は捨てない */
function trimToLimit(map: Map<string, RegionCode[]>, keep: string | null = null): void {
  const excess = map.size - MAX_STORED_TRIPS;
  if (excess <= 0) return;
  const oldest = [...map.keys()].filter((key) => key !== keep).sort((a, b) => Number(a) - Number(b));
  for (const key of oldest.slice(0, excess)) map.delete(key);
}

const timeoutScheduler = (callback: () => void, ms: number) => {
  const id = setTimeout(callback, ms);
  return () => clearTimeout(id);
};

/** 1 つのキーの読み書き */
export type TripRegionsKv = {
  get(): Promise<string | null | undefined>;
  set(value: string): Promise<void>;
  /** キーごと消す（壊れた入れ物の時の、旅行の完全な削除だけが使う） */
  remove(): Promise<void>;
};

/**
 * `failed`＝最後の読み取りそのものが失敗した（開き直すと直る見込み。空とは扱わない）。
 * `broken`＝読めたが中身が壊れている（選んで保存すると作り直す。`map` はメモリの良い写し）
 */
export type TripRegionsSnapshot = {
  status: 'idle' | 'ready' | 'failed' | 'broken';
  map: TripRegionsMap;
  /** 行は在るが形が違う旅行（「まだ入れていない」と分ける。選べば置き換わる） */
  brokenTrips: ReadonlySet<string>;
};

export type TripRegionsStore = {
  getSnapshot(): TripRegionsSnapshot;
  subscribe(listener: () => void): () => void;
  /** 読み直す（失敗の後も呼び直せる。例外は出さない） */
  load(): Promise<void>;
  /** その旅行の一覧を置き換える（空は行を消す）。kv を読み直して書けたと確かめられたら true。例外は出さない */
  save(tripId: number | null | undefined, codes: readonly string[]): Promise<boolean>;
  /** 旅行の完全削除。無い事を確かめられたら true */
  remove(tripId: number): Promise<boolean>;
};

export function createTripRegionsStore(kv: TripRegionsKv, schedule: (callback: () => void, ms: number) => () => void = timeoutScheduler): TripRegionsStore {
  let snapshot: TripRegionsSnapshot = { status: 'idle', map: EMPTY_MAP, brokenTrips: new Set() };
  /** 読み書きは 1 つずつ（読んで書くまでの間に、ほかの書き込みを挟まない） */
  let queue: Promise<unknown> = Promise.resolve();
  /** 最後に読めた行（入れ物が壊れた時の作り直しの元） */
  let good = new Map<string, unknown>();
  /** この起動で完全削除した旅行（どの書き込みでも戻さない） */
  const deleted = new Set<string>();
  const listeners = new Set<() => void>();
  const publish = (next: TripRegionsSnapshot) => {
    snapshot = next;
    for (const listener of [...listeners]) listener();
  };
  const run = <T>(work: () => Promise<T>): Promise<T> => {
    const result = queue.then(work);
    queue = result.catch(() => undefined);
    return result;
  };
  const view = (rows: ReadonlyMap<string, unknown>) => {
    const map = validRows(rows);
    trimToLimit(map);
    return map;
  };
  /** 読み取りの例外は投げる。null は壊れた中身 */
  const read = async () => {
    const rows = tripRows(await kv.get());
    if (rows != null) good = new Map(rows);
    const shown = rows ?? good;
    const brokenTrips = new Set([...shown].filter(([, value]) => normalizeRegions(value).length === 0).map(([key]) => key));
    publish({ status: rows != null ? 'ready' : 'broken', map: view(shown), brokenTrips });
    return rows;
  };
  /** 書いて読み直す。壊れたままなら null */
  const write = async (rows: Map<string, unknown>, keep: string) => {
    for (const key of deleted) rows.delete(key);
    try {
      await kv.set(serializeRows(rows, keep));
    } catch {
      // 効いたのに投げる事がある。下の読み直しで決める
    }
    return read();
  };

  const save = (tripId: number | null | undefined, codes: readonly string[]): Promise<boolean> => {
    const key = tripRegionsKey(tripId);
    if (key == null || deleted.has(key)) return Promise.resolve(false);
    const wanted = normalizeRegions(codes);
    // 空は「行が無い」こと（形の違う行が残っていれば消す）
    const stored = (rows: ReadonlyMap<string, unknown>) => (wanted.length > 0 ? normalizeRegions(rows.get(key)).join() === wanted.join() : !rows.has(key));
    return run(async () => {
      let rows = await read();
      // 壊れた中身は、選んだ時だけ作り直す（作成の画面は、未選択でも空で保存する）
      if (rows == null && wanted.length === 0 && !good.has(key)) return false;
      if (rows == null || !stored(rows)) {
        const next = new Map(rows ?? good);
        if (wanted.length > 0) next.set(key, wanted);
        else next.delete(key);
        rows = await write(next, key);
      }
      return rows != null && stored(rows);
    }).catch(() => false);
  };

  /**
   * 旅行の完全な削除。行の有無は、絞った表でなく JSON のままのキーで見る。入れ物の中身が壊れている時は、良い写しが在れば
   * その旅行を除いて書き戻し、無ければキーを丸ごと消す。kv が読めない（例外）時は何も消さず false。消せた事は読み直して確かめる
   */
  const remove = (tripId: number): Promise<boolean> => {
    const key = tripRegionsKey(tripId);
    if (key == null) return Promise.resolve(false);
    deleted.add(key);
    return run(async () => {
      let rows = await read();
      good.delete(key);
      if (rows == null) {
        if (good.size > 0) rows = await write(new Map(good), key);
        else {
          try {
            await kv.remove();
          } catch {
            // 効いたのに投げる事がある。下の読み直しで決める
          }
          rows = await read();
        }
      } else if (rows.has(key)) rows = await write(rows, key);
      return rows != null && !rows.has(key);
    }).catch(() => false);
  };

  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    load: () => {
      const cancel = schedule(() => {
        if (snapshot.status === 'idle') publish({ ...snapshot, status: 'failed' });
      }, REGIONS_READ_STALL_MS);
      return run(read)
        .then(() => undefined)
        .catch(() => publish({ ...snapshot, status: 'failed' }))
        .finally(cancel);
    },
    save,
    remove,
  };
}
