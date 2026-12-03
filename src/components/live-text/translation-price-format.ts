// 翻訳ページ（カメラ翻訳・写真翻訳）の価格表示。現地通貨の価格と、旅行の基準通貨での換算額を組で作る。
// 換算は `planConversionDisplay` が出すと決めた物だけ（`conversion-display-core`）。額は保存・メインカメラと同じ丸め・書式の関数を使う。
// 「約」は部品が辞書のキー（`smartCamera.approxJpy`）で付ける（ここでは付けない）。
import { formatConversionAmount, type ShownConversion } from '@/utils/conversion-display-core';
import { formatForeign } from '@/utils/format';

export type TranslationPriceText = {
  /** 現地通貨の価格（例: "$12.50"） */
  foreign: string;
  /** 基準通貨での換算額（「約」を付ける前。例: "¥2,038"）。レート未設定・額が0以下ならnull */
  home: string | null;
};

export function formatTranslationPrice(amount: number, conversion: ShownConversion): TranslationPriceText {
  return {
    foreign: formatForeign(amount, conversion.local),
    home: formatConversionAmount(amount, conversion, { requirePositive: true }),
  };
}
