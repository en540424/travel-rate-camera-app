/**
 * 旅行の「行く国・地域」（PP-01・H-PP02・Human 決定 2026-12-25：任意・複数）。純粋な部分と、保存の入れ物（読み書きの関数は引数）。
 *
 * - 保存するのは **旅行の id → 国コードの一覧** だけ。置き場は `expo-sqlite/kv-store`（設計 §4-5 の c。SQLite の形・移行・Pro+ の JSON は変えない）
 * - 名前は辞書（`region.name.<コード>`）から引く。端末の Hermes に `Intl.DisplayNames` は無いので使わない
 * - 読めない時は何も書かない（ほかの旅行の行を消さない）。書けたかは読み直して確かめて返す
 */
import { CURRENCIES, type CurrencyCode } from '@/constants/currencies';
import type { MessageKey } from '@/i18n/dict/index';

export const TRIP_REGIONS_STORAGE_KEY = 'trip_regions_v1';
/** 1 つの旅行に入れられる数（相談の `regions_max` 以下） */
export const MAX_TRIP_REGIONS = 10;
/** 覚える旅行の数（超えたら id の小さい物から捨てる） */
export const MAX_STORED_TRIPS = 500;
export const MAX_STORED_LENGTH = 100_000;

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

/** 名前（渡した言語のどれか）かコードに当たる国。空の検索は全部 */
export function searchRegions(query: string, names: readonly ((code: RegionCode) => string)[]): RegionCode[] {
  const q = query.trim().toLocaleLowerCase();
  if (q === '') return [...REGION_CODES];
  return REGION_CODES.filter((code) => code.toLowerCase() === q || names.some((name) => name(code).toLocaleLowerCase().includes(q)));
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

/** 壊れた物は何があっても空（例外を出さない） */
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

/** 1 つのキーの読み書き */
export type TripRegionsKv = { get(): Promise<string | null | undefined>; set(value: string): Promise<void> };

/** `failed`＝最後の読みが失敗した（空とは扱わない） */
export type TripRegionsSnapshot = { status: 'idle' | 'ready' | 'failed'; map: TripRegionsMap };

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

export function createTripRegionsStore(kv: TripRegionsKv): TripRegionsStore {
  let snapshot: TripRegionsSnapshot = { status: 'idle', map: EMPTY_MAP };
  /** 読み書きは 1 つずつ（読んで書くまでの間に、ほかの書き込みを挟まない） */
  let queue: Promise<unknown> = Promise.resolve();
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
  const read = async () => parseTripRegions(await kv.get());

  const save = (tripId: number | null | undefined, codes: readonly string[]): Promise<boolean> => {
    const key = tripRegionsKey(tripId);
    if (key == null) return Promise.resolve(false);
    const wanted = normalizeRegions(codes);
    return run(async () => {
      let map = await read();
      if ((map.get(key) ?? NONE).join() !== wanted.join()) {
        if (wanted.length > 0) map.set(key, wanted);
        else map.delete(key);
        trimToLimit(map, key);
        try {
          await kv.set(JSON.stringify(Object.fromEntries(map)));
        } catch {
          // 効いたのに投げる事がある。下の読み直しで決める
        }
        map = await read();
      }
      publish({ status: 'ready', map });
      return (map.get(key) ?? NONE).join() === wanted.join();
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
    load: () =>
      run(async () => publish({ status: 'ready', map: await read() })).catch(() => publish({ ...snapshot, status: 'failed' })),
    save,
    remove: (tripId) => save(tripId, []),
  };
}
