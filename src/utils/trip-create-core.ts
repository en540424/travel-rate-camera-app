/**
 * 旅行の作成画面（`app/trip-create.tsx`）の判定の純粋な部分（W-05 の再確認の指摘）。
 * 画面のファイルに直書きすると、判定を壊す変更（国内の判定を `=== 'JPY'` に戻す・作成のボタンの条件から基準通貨を外す）が
 * テストで落ちないので、ここへ出して全組をテストする。react-native・expo・辞書を import しない。
 */
import type { CurrencyCode } from '@/constants/currencies';
import { isDomestic } from '@/utils/money-core';

/**
 * 新しい旅行が国内（現地通貨＝基準通貨。換算しない・レートを入れない）か。基準通貨が未選択（null）の間は false。
 * 基準通貨が円の旅行では、今の `currency === 'JPY'` と同じ値（設計書 §3-5）
 */
export function isDomesticNewTrip(currency: CurrencyCode, home: CurrencyCode | null): boolean {
  return home != null && isDomestic(currency, home);
}

export interface CanCreateTripInput {
  /** 既定の基準通貨の読み込みが終わったか */
  loaded: boolean;
  /** 選ばれている基準通貨（未選択は null） */
  home: CurrencyCode | null;
  name: string;
  /** `isDomesticNewTrip` の値 */
  domestic: boolean;
  /** 読めたレート（読めない・空は NaN） */
  rateNum: number;
  /** 予算の入力が読める（空欄を含む） */
  budgetOk: boolean;
}

/** 作成のボタンを押せるか。基準通貨が選ばれていること・読み込みが終わっていることが前提 */
export function canCreateTrip(input: CanCreateTripInput): boolean {
  return input.loaded && input.home != null && input.name.trim() !== '' && (input.domestic || input.rateNum > 0) && input.budgetOk;
}
