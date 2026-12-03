// 翻訳ページ（カメラ翻訳・写真翻訳）の価格表示。現地通貨の価格と、旅行の基準通貨での換算額を組で作る。
// 換算は `planConversionDisplay` が出すと決めた物だけ（`conversion-display-core`）。額は保存・メインカメラと同じ丸め・書式の関数を使う。
// 換算の文（「約」・括弧・「レート未設定」）は `conversionText` が作る（部品は組み立てず、出すだけ）。
import { type ConversionText, type ConversionTranslate, conversionText, type ShownConversion } from '@/utils/conversion-display-core';
import { formatForeign } from '@/utils/format';

export type TranslationPriceText = {
  /** 現地通貨の価格（例: "$12.50"） */
  foreign: string;
  /** 基準通貨での換算の文（例: "約¥2,038"・写真翻訳は "（約¥2,038）"。レート未設定・額が0以下は「レート未設定」の文） */
  home: ConversionText;
};

export function formatTranslationPrice(
  amount: number,
  conversion: ShownConversion,
  surface: 'liveTranslation' | 'photo',
  tr: ConversionTranslate,
): TranslationPriceText {
  // conversion は null でないので ConversionText は必ず返る
  return {
    foreign: formatForeign(amount, conversion.local),
    home: conversionText(amount, conversion, surface, tr) as ConversionText,
  };
}
