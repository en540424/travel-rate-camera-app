/**
 * レートの目安との大きな食い違いの確認（GX-18 G1b・設計書 §2-3-3・§4-9）。純粋関数。**import を持たない**。
 *
 * 目的：レート欄に、貼り付けなどで桁区切りを読み違えた値（1000倍・1000分の1）が入った時に、保存の前に「このレートで合っていますか」と
 * 確認する。**確認を出すだけで、レートの値を直さない・保存を止めない**（利用者が「このまま保存」を選べば今までどおり保存する）。
 * 目安は端末の中の表（通貨の表の `rateExampleJpy` から作る入力例＝`getRateInputExampleForHome`）だけ。為替の取得・外部への通信はしない。
 *
 * **公開フラグの後ろ**（発注者の決め：`SHOW_MULTILINGUAL_UI || DEV_MULTILINGUAL_PREVIEW`）。`enabled` が真でない時は常に null
 * （今の本番の利用者の画面に、要求に無い確認を足さない）。フラグの値は画面が渡す（このファイルは設定を import しない）。
 */

/** 入力例からの倍率の閾値（候補値・§2-3-3）。桁区切りの読み違いは必ず1000倍の差になるので、100倍を線にする。実機と利用者の声で見直す */
export const RATE_CHECK_FACTOR = 100;

export type RateCheck = 'farAbove' | 'farBelow' | null;

/**
 * 入力したレート `value` と、その欄の入力例 `exampleText`（placeholder と同じ文字列）を比べる。
 * `value`・例のどちらかが有限の正の数でなければ null。`value / 例 >= factor` → 'farAbove'・`<= 1 / factor` → 'farBelow'（境目を含む）
 */
export function checkRateAgainstExample(value: number, exampleText: string | null | undefined, factor: number = RATE_CHECK_FACTOR): RateCheck {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return null;
  if (typeof exampleText !== 'string') return null;
  const e = Number(exampleText);
  if (!Number.isFinite(e) || e <= 0) return null;
  if (typeof factor !== 'number' || !Number.isFinite(factor) || factor <= 1) return null;
  const r = value / e;
  if (r >= factor) return 'farAbove';
  if (r <= 1 / factor) return 'farBelow';
  return null;
}

/**
 * 保存のボタンで、確認の判定そのものを行うか（レートを触ったか）。保存済みのレートを触らずに保存する時（欄の文字列と通貨が、
 * 画面を開いた時のまま）は、桁違いに見えても利用者が入れた値ではないので確認しない（rate-setup・trip-edit で同じ扱い）。
 * 文字列で比べる（`11` と `11.0` は別。1文字でも変えたら触った扱い）。変えて元に戻した時は「触っていない」。
 * 通貨は trip-edit では利用者が切り替えられ、rate-setup では旅行の通貨のまま（変わるのは旅行が差し替わった時だけ）。
 */
export function shouldCheckRate(args: {
  rateText: string;
  openedRateText: string;
  currency: string;
  openedCurrency: string;
}): boolean {
  return args.rateText !== args.openedRateText || args.currency !== args.openedCurrency;
}

export type RateCheckPrompt = {
  check: 'farAbove' | 'farBelow';
  /** 比べた入力例（`getRateInputExampleForHome` の文字列。確認の文に出す） */
  example: string;
};

/**
 * 保存のボタンで、確認を出すか。出さない時は null（保存はそのまま進む）。
 * - `enabled` が真（`true`）でない時（多言語の公開フラグが偽＝今の本番）は null
 * - 現地通貨・基準通貨のどちらかが通貨の表に無い／同じ通貨（国内）の時は null（目安が無い）
 * - 入力例は `exampleFor(local, home)`（通貨の表だけから作る端末の中の値）。作れない・例外の時は null
 */
export function rateCheckPromptFor<C extends string = string>(args: {
  enabled: boolean;
  value: number;
  local: string | null | undefined;
  home: string | null | undefined;
  isKnownCurrency: (code: string) => code is C;
  exampleFor: (local: C, home: C) => string;
}): RateCheckPrompt | null {
  if (args.enabled !== true) return null;
  const { local, home } = args;
  if (typeof local !== 'string' || typeof home !== 'string' || local === home) return null;
  if (!args.isKnownCurrency(local) || !args.isKnownCurrency(home)) return null;
  let example: string;
  try {
    example = args.exampleFor(local, home);
  } catch {
    return null;
  }
  const check = checkRateAgainstExample(args.value, example);
  return check === null ? null : { check, example };
}
