import type { CurrencyCode } from './currencies';

/**
 * 通貨ごとの国旗PNG。カレンダー画面で使われていたPNGを正本とし、
 * アプリ内の他画面（カレンダー画面を含む）もこのマップを共通で参照する（絵文字国旗・別画像との混在を解消するため）。
 * PNGファイル自体（assets/flags/*.png）は編集・追加しない。
 *
 * `Partial`：画像の無い通貨は `undefined`。その時の表示は `CurrencyFlagImage`（`components/domain/CurrencyFlagImage.tsx`）が
 * コードの文字の小さな札で出す（絵文字の `flag` は端末で見た目が揃わないので使わない）。PNG を足すかは画面の設計（UX-01）の判断。
 * 設計書 `design/world-data-architecture-2026-12.md` §2-4。
 */
export const FLAG_IMAGES: Partial<Record<CurrencyCode, number>> = {
  USD: require('@/assets/flags/us.png') as number,
  KRW: require('@/assets/flags/kr.png') as number,
  TWD: require('@/assets/flags/tw.png') as number,
  THB: require('@/assets/flags/th.png') as number,
  EUR: require('@/assets/flags/eu.png') as number,
  GBP: require('@/assets/flags/gb.png') as number,
  JPY: require('@/assets/flags/jp.png') as number,
};
