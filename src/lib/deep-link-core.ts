/**
 * 外からの入口の「行き先の表」（単位 AW-02）。設計書 pp12-16 §4-5・§7-1 AW-02。純粋関数だけ（react-native・expo・通信・async・時計・乱数を使わない・例外を投げない）。
 *
 * ■ 役目
 * ウィジェット・Watch・文字盤が開く外の道（`/x/` で始まる固定の一覧）を、アプリの今のルートへつなぐ。
 * 入口は `src/app/+native-intent.tsx` の `redirectSystemPath`（Expo Router）で、中身はここの `resolveExternalPath` を呼ぶだけ。
 *
 * ■ 入力の形（Expo Router の実装で確かめた：`node_modules/expo-router/build/getLinkingConfig.js`・`link/linking.js`）
 * `redirectSystemPath` に渡る `path` は、名前に反して **URL そのもの** が来る（端末が渡した `travelratecameraapp://x/camera` など）。
 * 道だけ（`/x/camera`）の形も来うる。だから次の2つだけを「外の道」として扱う：
 *   1. `/x/` で始まる文字列
 *   2. このアプリの scheme（`APPLE_EXTERNAL_LINK.schemes` の2つ）の URL で、`scheme://x/...`（または `scheme:///x/...`）の形のもの
 * **これ以外は全部、入力と同じ物（同じ値）をそのまま返す**：今あるルート・空・`/`・クエリ・ハッシュつき・他の scheme の URL（https・javascript・
 * このアプリの scheme の今のルート）・知らない道・壊れた文字列・非常に長い文字列・文字列でない値（null・undefined・数・オブジェクト）。
 *
 * ■ 外の道の扱い
 * - 道は固定の一覧と**完全に一致**した時だけ行き先へ（`..`・`//`・符号化した区切り・大文字・末尾の `/`・別の scheme・`javascript:` などは一覧に無い＝知らない道）
 * - 知らない `/x/...` は **`null`**（設計 §4-5 の決め：今の画面のまま。起動の時は普通に開く）。長すぎる（2048文字超）外の道も `null`
 * - Pro+ の行き先（`plans`・`trip/*`）は、`ctx.proPlusEnabled` が真の時だけ Pro+ の画面へ。偽ならホーム（`/`）へ（Pro+ の画面は `proplus/_layout` がフラグ off でホームへ戻す。ここは入口でも止める）。
 *   `ctx` が無い・読めない時は偽（中身を出さない側）
 * - クエリは行き先ごとの許可のキーだけを読み、**形を検査し、合わない値は落とす**（`date`：暦にある `YYYY-MM-DD`・`event`：`[A-Za-z0-9_-]{1,64}`・`list`：`trip`/`daily`）。
 *   値は符号化しない・復号しない・そのまま流さない（検査を通った文字だけから、行き先の URL を固定の形で組み立てる）。同じキーが2つあれば先の方だけ
 * - 行き先は、固定の表にある行き先の URL だけ（利用者の入力から道を組み立てない）
 * - 例外を投げない（どんな入力でも）。万一の例外は入力をそのまま返す
 *
 * ■ 変えないと決めた所・この入口が守らない所（注釈）
 * - `/x`（末尾の `/` 無し）と `scheme://x` は「外の道でない」＝入力をそのまま返す（Expo Router の Unmatched Route になる）。
 *   外の道の一覧は `/x/` から始まる物だけにして、今の利用者の道（今あるルートの解釈）を1つも変えない線を優先した。変えるなら外の道の一覧と一緒に決める
 * - 検査は**この入口を通る道（`/x/...`）にだけ**効く。直接の道 `scheme://proplus/schedule?date=…&event=…`（今のルートへ直接）には効かない。
 *   予定の画面が `date`・`event` を読むようにする時は、**画面の側でも同じ検査（`validDate`・`eventIdPattern`・年の範囲）を通す**こと
 * - `date` の年は `APPLE_EXTERNAL_LINK.dateYearMin`〜`dateYearMax`（1970〜2100）。画面が今は読まないので害は無いが、読むようにする時の守り
 */
import { APPLE_EXTERNAL_LINK } from '@/config/apple-companion';

export type ExternalPathContext = {
  /** Pro+ の画面を出してよいか（`SHOW_PRO_PLUS` など公開フラグの結果。`+native-intent.tsx` が渡す） */
  proPlusEnabled: boolean;
};

/** 外の道の最大の長さ。これを超える外の道は `null` */
export const MAX_EXTERNAL_PATH_LENGTH = 2048;
/** 行き先が決められない時・Pro+ が出せない時の行き先（ホーム＝カメラ） */
export const HOME_ROUTE = '/';

type QueryKey = 'date' | 'event' | 'list';
type ExternalRoute = {
  /** 外の道（`/x/` の後ろ） */
  path: string;
  /** 行き先の道（アプリの今のルート） */
  to: string;
  /** 固定のクエリ（行き先の `?` の後ろ。無ければ空） */
  fixedQuery: string;
  /** Pro+ の画面か（フラグ off ならホームへ） */
  proPlus: boolean;
  /** 読んでよい外の道のクエリのキー */
  query: readonly QueryKey[];
};

/** 外の道の固定の一覧（pp12-16 §4-5）。行き先は今のルート。Pro+ の画面（`/proplus/...`）は UX-02 の後も最上位のまま（下タブの下へ付け替えない。UX-02 計画 §6） */
export const EXTERNAL_ROUTES: readonly ExternalRoute[] = [
  { path: 'camera', to: '/', fixedQuery: '', proPlus: false, query: [] },
  { path: 'translate', to: '/translation', fixedQuery: '', proPlus: false, query: [] },
  { path: 'history', to: '/history', fixedQuery: '', proPlus: false, query: [] },
  { path: 'calendar', to: '/calendar', fixedQuery: '', proPlus: false, query: [] },
  { path: 'plans', to: '/proplus/plans', fixedQuery: '', proPlus: true, query: [] },
  { path: 'trip/schedule', to: '/proplus/schedule', fixedQuery: '', proPlus: true, query: ['date', 'event'] },
  // 共有メニューの受け箱の確認（PP-09-C）。中身は受け取らず、画面が受け箱から読む
  { path: 'trip/import', to: '/proplus/import', fixedQuery: 'from=share', proPlus: true, query: [] },
  { path: 'trip/reminders', to: '/proplus/reminders', fixedQuery: '', proPlus: true, query: [] },
  { path: 'trip/packing', to: '/proplus/lists', fixedQuery: 'kind=packing', proPlus: true, query: [] },
  { path: 'trip/shopping', to: '/proplus/lists', fixedQuery: 'kind=shopping', proPlus: true, query: ['list'] },
];

const ROUTE_BY_PATH: ReadonlyMap<string, ExternalRoute> = new Map(EXTERNAL_ROUTES.map((r) => [r.path, r]));
const OWN_SCHEMES: readonly string[] = [APPLE_EXTERNAL_LINK.schemes.prod, APPLE_EXTERNAL_LINK.schemes['dev-isolated']];
const EVENT_ID_RE = new RegExp(APPLE_EXTERNAL_LINK.eventIdPattern);
const SCHEME_RE = /^([A-Za-z][A-Za-z0-9+.-]{0,31}):\/\//;
const MAX_QUERY_PAIRS = 32;

function validDate(v: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (y < APPLE_EXTERNAL_LINK.dateYearMin || y > APPLE_EXTERNAL_LINK.dateYearMax) return false;
  return mo >= 1 && mo <= 12 && d >= 1 && d <= new Date(Date.UTC(y, mo, 0)).getUTCDate();
}

/** クエリの値の形の検査（合う時だけ true）。符号化した文字（`%`）・空白・区切りは、どの形にも合わない */
function validValue(key: QueryKey, v: string): boolean {
  if (key === 'date') return validDate(v);
  if (key === 'event') return EVENT_ID_RE.test(v);
  return v === 'trip' || v === 'daily';
}

/** 外の道の中身（`/x/` の後ろ。ハッシュは捨てる）から行き先を決める。決められない時は null */
function resolveRest(rest: string, ctx: Partial<ExternalPathContext> | null | undefined): string | null {
  const hash = rest.indexOf('#');
  const noHash = hash >= 0 ? rest.slice(0, hash) : rest;
  const q = noHash.indexOf('?');
  const route = ROUTE_BY_PATH.get(q >= 0 ? noHash.slice(0, q) : noHash);
  if (!route) return null;
  if (route.proPlus && ctx?.proPlusEnabled !== true) return HOME_ROUTE;

  const wanted = new Map<QueryKey, string>();
  if (q >= 0 && route.query.length > 0) {
    const pairs = noHash.slice(q + 1).split('&', MAX_QUERY_PAIRS);
    for (const pair of pairs) {
      const eq = pair.indexOf('=');
      if (eq < 0) continue;
      const key = pair.slice(0, eq);
      const value = pair.slice(eq + 1);
      const known = route.query.find((k) => k === key);
      if (known === undefined || wanted.has(known)) continue; // 許可のキーだけ・同じキーは先の方だけ
      if (validValue(known, value)) wanted.set(known, value);
      else wanted.set(known, ''); // 形が合わない値は落とす（後ろの同じキーに入れ替えさせない）
    }
  }
  const query: string[] = route.fixedQuery ? [route.fixedQuery] : [];
  for (const key of route.query) {
    const value = wanted.get(key);
    if (value) query.push(key === 'list' ? `scope=${value}` : `${key}=${value}`);
  }
  return query.length > 0 ? `${route.to}?${query.join('&')}` : route.to;
}

/**
 * 外の道なら行き先の道（アプリの今のルート）を返す。外の道でなければ**入力をそのまま返す**。知らない外の道は `null`。
 * どんな入力でも例外を投げない。
 */
export function resolveExternalPath<T>(path: T, ctx?: Partial<ExternalPathContext> | null): T | string | null {
  try {
    if (typeof path !== 'string') return path;
    // 外の道の中身（`/x/` の後ろ）が始まる位置を決める。外の道でなければ入力のまま
    let start = -1;
    if (path.startsWith('/x/')) {
      start = 3;
    } else {
      const m = SCHEME_RE.exec(path);
      if (m && OWN_SCHEMES.includes(m[1].toLowerCase())) {
        const k = m[0].length;
        if (path.startsWith('/x/', k)) start = k + 3; // scheme:///x/...
        else if (path.startsWith('x/', k)) start = k + 2; // scheme://x/...
      }
    }
    if (start < 0) return path;
    if (path.length > MAX_EXTERNAL_PATH_LENGTH) return null;
    return resolveRest(path.slice(start), ctx);
  } catch {
    return path;
  }
}
