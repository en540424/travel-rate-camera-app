/**
 * 旅行の作成・編集で、通貨を切り替えた時のレートの入力欄（2026-12-02 DEV旅レートの実機の不具合の修正）。
 *
 * ■ 不具合
 *   旅行の編集で USD（1 USD = 162円）から KRW へ切り替えると、入力欄の文字列がそのまま残り「1 KRW = 162円」と出た。
 *   そのまま保存すると KRW の旅行のレートが 162 になり（実勢の約1,500倍）、基準通貨が円の旅行では予備のレート表
 *   （`exchange_rates`）の KRW にも 162 が書かれ得た。旅行の作成も同じ（入力欄は通貨ごとではなく1つ）。
 *
 * ■ 方針（通貨ごとの値を混ぜない・DB へは書かない）
 *   - 入力欄の文字列は**通貨ごと**に覚える（この画面の中だけ）。切り替える前の通貨の文字列を覚え、切り替え先の通貨の文字列を出す
 *   - 切り替え先の通貨で、この画面でまだ何も入れていなければ**空欄**（入力例を出す。利用者が新しい通貨のレートを明示的に入れる）
 *   - 編集では、旅行に保存済みの通貨（元の通貨）には保存済みのレートを最初から覚えておく（元の通貨へ戻すと元の値に戻る）
 *   - 予備のレート表（`exchange_rates`）からは埋めない：過去の誤った保存（上の 162）や古い値を、確かめずに新しい旅行のレートとして
 *     使わせないため（入力例と同じく、実勢のレートは利用者が入れる）
 *   - 通貨のボタンを押しただけでは何も保存しない（保存は今までどおり保存ボタン・通貨を変えた時は確認の後）
 */
import type { CurrencyCode } from '@/constants/currencies';

/** 通貨ごとのレートの入力欄の文字列（この画面の中だけ） */
export type RateDrafts = Partial<Record<CurrencyCode, string>>;

/** 通貨を切り替えた後の入力欄の文字列と、覚えておく文字列 */
export function rateTextOnCurrencyChange(input: {
  drafts: RateDrafts;
  from: CurrencyCode;
  to: CurrencyCode;
  /** 切り替える前の入力欄の文字列（`from` の通貨のもの） */
  currentText: string;
}): { drafts: RateDrafts; text: string } {
  const { from, to, currentText } = input;
  if (from === to) return { drafts: input.drafts, text: currentText };
  const drafts: RateDrafts = { ...input.drafts, [from]: currentText };
  return { drafts, text: drafts[to] ?? '' };
}

/** 編集の最初に覚えておく文字列（旅行に保存済みの通貨とレート。レートが無い〈0・国内〉時は覚えない） */
export function initialRateDrafts(currency: CurrencyCode, savedRateText: string): RateDrafts {
  return savedRateText === '' ? {} : { [currency]: savedRateText };
}
