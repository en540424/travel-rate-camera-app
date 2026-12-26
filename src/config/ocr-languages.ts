/**
 * 通貨からVision OCR（modules/vision-ocr）へ渡す言語セットを決める唯一の入口。
 * 通貨圏の言語を先頭に、価格・数字表記で混在しやすい英数字用にen-USを併記する
 * （USD/GBP/EURはもともと英語圏想定のためen-US単独）。
 * 表に無い通貨は `['en-US']`。通貨ごとの言語の値は推測で追加しない
 * （決めるのは GX-19・設計書 `design/world-data-architecture-2026-12.md` §2-7）。
 */
import type { CurrencyCode } from '@/constants/currencies';

const DEFAULT_OCR_LANGUAGES: string[] = ['en-US'];

/** `Partial`：値を決めていない通貨は `DEFAULT_OCR_LANGUAGES`（`en-US`）。値を足すのは GX-19 */
const CURRENCY_OCR_LANGUAGES: Partial<Record<CurrencyCode, string[]>> = {
  USD: ['en-US'],
  GBP: ['en-US'],
  EUR: ['en-US'],
  JPY: ['ja-JP', 'en-US'],
  KRW: ['ko-KR', 'en-US'],
  TWD: ['zh-Hant', 'en-US'],
  // 値札の読み取りの門（`OPEN_SPEC_CURRENCIES`）は閉じたまま。実機で読みと速さを確かめてから開ける（H-X68）
  HKD: ['zh-Hant', 'en-US'],
  THB: ['th-TH', 'en-US'],
  // 値札の読み取りの門（`OPEN_SPEC_CURRENCIES`）は閉じたまま。実機で読みと速さを確かめてから開ける（H-X70）
  CNY: ['zh-Hans', 'en-US'],
};

export function getOcrLanguagesForCurrency(currency: CurrencyCode): string[] {
  return Object.prototype.hasOwnProperty.call(CURRENCY_OCR_LANGUAGES, currency)
    ? (CURRENCY_OCR_LANGUAGES[currency] ?? DEFAULT_OCR_LANGUAGES)
    : DEFAULT_OCR_LANGUAGES;
}
