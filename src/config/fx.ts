/**
 * 為替の自動取得の設定（W-06・設計書 `design/world-data-architecture-2026-12.md` §4-6〜§4-9・§4-11）。
 *
 * - **import を一切持たない**。間隔・しきい値・出所の選び方・URL の数値と文字列は、このファイルの1か所にだけ置く
 *   （`lib/fx/*-core.ts` が読む。core の中に数値を書かない）
 * - しきい値は調査の推奨値。実測で直す時はここだけを変える（設計書 §9-2「為替の閾値は Human ではない」）
 * - 通信の実装（`FxSource`・`fx-service`）は W-09。ここは値だけを持つ
 */

/** 出所の種類（`FxSource.id` と同じ。§4-6） */
export type FxSourceKind = 'relay' | 'frankfurter_direct' | 'mock';

declare const __DEV__: boolean | undefined;

/**
 * 出所の決め方（純粋関数。`FX_SOURCE` はこれに「開発か」を渡した結果）。
 * - `true`（開発）：`mock`（固定の値を返す。通信しない）
 * - `false`・未定義・`true` 以外のすべて：自社の中継 `relay`（開発かどうかが分からない時に模擬へ倒さない）
 */
export function fxSourceFor(isDev: boolean | undefined): FxSourceKind {
  return isDev === true ? 'mock' : 'relay';
}

/**
 * Build で選ぶ出所（§4-6）。実行中に切り替えない・失敗した時に別の出所へ落ちない。
 * - 開発（`__DEV__`）と、PC の要らない DEV旅レート（`feature-flags.ts` の `STANDALONE_DEV` と同じ印。import しないので env を直に読む）：`mock`（固定の値を返す。通信しない）
 * - それ以外：自社の中継。中継の URL が空の間は `unconfigured`（取得の失敗）になり、通信しない（HX-2 の確定まで）
 * `__DEV__` が無い環境（`node --test`）では開発として扱わない。
 */
export const FX_SOURCE: FxSourceKind = fxSourceFor((typeof __DEV__ !== 'undefined' && __DEV__) || process.env.EXPO_PUBLIC_TABIRATE_STANDALONE === '1');

/** 自社の中継の `GET /v1/fx/latest` の URL。**空＝未設定**（値は HX-2 の確定と W-11 の後。ここへ本番の値を推測で書かない） */
export const FX_RELAY_URL = '';

/**
 * Frankfurter v2 への直接取得の URL（`quotes` は通貨の表から作るので W-09 が足す）。
 * 例：`${FRANKFURTER_RATES_URL}?base=${FRANKFURTER_BASE}&quotes=…`
 */
export const FRANKFURTER_RATES_URL = 'https://api.frankfurter.dev/v2/rates';
export const FRANKFURTER_BASE = 'USD';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

export const FX_TIME = {
  HOUR_MS,
  DAY_MS,
} as const;

/** 古さの4状態の境目（§4-8）。判定は「より大きい」＝境目ちょうどは軽い方の状態 */
export const FX_STALENESS = {
  /** 取得から36時間を超えたら stale（古い・使用可） */
  staleAfterMs: 36 * HOUR_MS,
  /** レート日付が今日（UTC）から5日を超えて古ければ stale */
  staleRateDateDays: 5,
  /** 取得から7日を超えたら needs_confirmation（既定は使わない） */
  needsConfirmationAfterMs: 7 * DAY_MS,
  /** 取得から14日を超えたら unavailable（使わない） */
  unavailableAfterMs: 14 * DAY_MS,
} as const;

/** スナップショットの検査（§4-7） */
export const FX_VALIDATION = {
  /** 急変：`|新 / 旧 − 1|` がこれを超えたら急変（30%） */
  surgeThreshold: 0.3,
  /** レート日付は端末の UTC の今日の何日後まで許すか（翌日まで） */
  rateDateMaxFutureDays: 1,
  /** レート日付は今日から何日前までを有効とするか（30日より前は落とす） */
  rateDateMaxAgeDays: 30,
  /**
   * 取得日時（`fetchedAt`）・受け取り日時（`receivedAt`）が端末の今より先でも許す幅（6時間。ちょうどは許す）。
   * - 理由：出所（中継・Frankfurter）の時刻と端末の時刻は数分〜数十分ずれ得る。時刻を手で合わせている端末で時刻帯を
   *   間違えると、数時間（日本から見て UTC は9時間など）ずれる。この幅の内側は「古さ 0」として今までどおり扱う
   * - 幅より先：新しい取得は `invalid`（捨てる。最後の成功を上書きしない）。保存済みの値・旅行の行は捨てずに、
   *   古さを `needs_confirmation`（既定は使わない・利用者が確かめれば使える）にする（`fresh` にしない）。
   *   端末の時計を戻した時に正常な値が `fresh` のまま居座る・未来の取得日時の値が期限なしで使われ続けるのを防ぐ
   * - 幅を大きくするほど、時計のずれを `fresh` と読む窓が広がる（6時間なら最大でも 36 時間 + 6 時間）
   */
  futureToleranceMs: 6 * HOUR_MS,
} as const;

/**
 * 値の大きさの現実の範囲（両端を含む。この外は落とす／「値なし」）。`NaN`・無限・0 以下は範囲の前に落ちる。
 * - `perUsd*`：USD 基準で、1 通貨単位あたりの値（`rates[code].rate`）。最も弱い通貨（1 USD あたり 数万〜百万単位：
 *   VND・IRR・LBP など）にも、最も強い通貨（1 USD あたり 0.3 前後：KWD・BHD）にも、桁で 10〜100 倍以上の余裕を持たせた
 *   1e-7〜1e7。桁違いの値（`1e308`・`5e-324`・`1e-320` など、割り算で無限・0 になる値）を通さないための外枠
 * - `cross*`：クロスレート（1 L あたりの H）。最も強い通貨 → 最も弱い通貨で 3e6 前後・逆で 3e-7 前後なので、
 *   余裕を持たせて 1e-9〜1e9。旅行の自動の値（`auto_rate`）の読み出し（`readAutoRate`）と `crossRate` が使う
 */
export const FX_RATE_RANGE = {
  perUsdMin: 1e-7,
  perUsdMax: 1e7,
  crossMin: 1e-9,
  crossMax: 1e9,
} as const;

/** 取得の契機と間隔（§4-9）。通信は Pro 以上・同意済み・決まった契機だけ */
export const FX_SCHEDULE = {
  /** `create`・`manual`：キャッシュ（スナップショットの `receivedAt`）からこの時間が過ぎるまでは通信しない（1時間） */
  cacheMinAgeMs: 1 * HOUR_MS,
  /**
   * `create`・`manual`：最後の試みからこの時間（60秒）は通信しない（連打の防止。失敗が続く間もキャッシュは古いままなので、
   * この間隔が無いと `create` が失敗のたびに連続で通信する）
   */
  manualMinGapMs: 60 * 1000,
  /** `launch`・`foreground`：最後の成功からこの時間（12時間）が過ぎるまでは通信しない */
  periodicMinAgeMs: 12 * HOUR_MS,
  /** 失敗の後の自動の契機の間隔（時間）。`n` 回目の失敗は `[min(n−1, 3)]` 番目。手動の契機には効かない */
  failureBackoffHours: [1, 3, 6, 24],
  /** 1回の取得の打ち切り（10秒。`timeout`） */
  fetchTimeoutMs: 10 * 1000,
} as const;

/**
 * 目安のレート（通貨表の `rateExampleJpy`＝桁感だけの例で実勢ではない）との比べ方（設計書 §4-7-6）。
 * **候補の値で、Human 未確定**（確定した値として扱わない）。同じ組の前の値が旅行に無い時（初めての取得・別の組の値しか無い時）、
 * 新しい値が目安の `factor` 倍より大きい・`1/factor` 倍より小さい（ちょうどは通す）なら、確認なしに書かず利用者の確認へ回す。
 */
export const FX_PLAUSIBILITY = {
  /** 目安の何倍までを許すか（候補：10。Human 未確定） */
  guideFactor: 10,
} as const;

/** 同意の説明の版（§4-10）。上げたら次の取得の前にまた同意を取る */
export const FX_CONSENT_VERSION = 1;

/**
 * 端末の置き場（`fx_settings_v1`）への書き込みの打ち切り（W-10a2）。**候補の値で、Human 未確定**（確定した値として扱わない）。
 * 設定の書き込み（同意・取り消し・定期更新）は1本の列に並ぶので、返らない書き込みが1件あると、後の書き込み（特に取り消し）が永久に実行されない。
 * 1件にこの時間の打ち切りを置き、過ぎたら「書けていない」（false）を返して列を進める。置き場（kv）の書き込みは端末の中で終わり、普通は数ミリ秒。
 * 5秒は、遅い端末・起動直後の混雑でも通常の書き込みを切らず、画面（`revokeConsent()` の待ち）を固めない長さ
 */
export const FX_STORAGE = {
  settingsWriteTimeoutMs: 5 * 1000,
} as const;

/**
 * 画面の表示の規則（W-10a3・小-22）。**候補の値で、Human 未確定**（確定した値として扱わない）。
 * 旅行の値の取得日時が端末の今より先でも、この幅の内側（出所の時刻と端末の時刻の数分のずれ）は「先」の文を出さず、今までどおり古さを数える（0 日前）。
 * 幅を超えて先の時だけ「取得日時が今より先」の文を出す（時計が戻った跡・壊れた値）。`FX_VALIDATION.futureToleranceMs`（6 時間）は値を捨てる・古さを決める側の幅で、
 * この幅は「画面が注意を出すか」だけを決める（古さの判定は変えない）
 */
export const FX_DISPLAY = {
  /** 取得日時が今より先でも「先」の文を出さない幅（候補：5 分。Human 未確定） */
  futureNoticeToleranceMs: 5 * 60 * 1000,
} as const;
