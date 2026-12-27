/**
 * 行く国・地域 → 現地の言語の候補（GX-09・H-X22・2026-12-05 一括判断 §10）。純粋な関数だけ。
 * 決める順は ①利用者が選んだ現地の言語（U8）②行く国・地域から 1 つに決まる候補 ③今の通貨からの推定（`translation-plan-core.ts`）。
 * 候補は保存しない（毎回計算）。断定しない：国が 2 つ以上で言語が割れる・表に無い国が混ざる・通貨の表に無い言語は、候補を出さない。
 * 設計：`design/gx09-translation-generalize-design-2026-12.md` §2-8。
 */
import type { CurrencyCode } from '@/constants/currencies';
import { CURRENCY_LOCAL_LANGUAGES, type TranslationLanguage } from '@/lib/translation-plan-core';
import type { LocalLanguageChoice } from '@/lib/trip-local-language-core';
import type { RegionCode } from '@/lib/trip-regions-core';

/**
 * 公用語が 1 つの国だけ（出典：EU 公式サイトの加盟国の紹介 `european-union.europa.eu/principles-countries-history/eu-countries/<国>_en` の
 * "Official EU language(s)"。2026-12-27 に確認）。公用語が 2 つ以上の国・迷う国は入れない（③になるだけ）
 */
export const REGION_LOCAL_LANGUAGE: Readonly<Partial<Record<RegionCode, string>>> = {
  AT: 'de',
  DE: 'de',
  ES: 'es',
  FR: 'fr',
  IT: 'it',
  NL: 'nl',
  PT: 'pt',
};

export function regionLanguageCandidate(codes: readonly RegionCode[], local: CurrencyCode): TranslationLanguage | null {
  const found = new Set(codes.map((code) => REGION_LOCAL_LANGUAGE[code]));
  if (found.size !== 1) return null;
  const [language] = found;
  return CURRENCY_LOCAL_LANGUAGES[local].find((item) => item === language) ?? null;
}

/** 国・地域を読むのは、現地の言語の選択を使う旅行（`localLanguageNeeded`）で、「行く国・地域」の門が開いている時だけ */
export function regionLanguageNeeded(wanted: boolean, active: boolean): boolean {
  return wanted && active;
}

/** `localLanguageState` の結果に候補を足す。利用者の選択が在れば国を待たない。国の読み込み中は `pending`（途中で言語が替わらない） */
export function withRegionLanguage(
  picked: { chosen: string | null; pending: boolean },
  region: { active: boolean; pending: boolean; codes: readonly RegionCode[]; local: CurrencyCode | null },
): { chosen: string | null; pending: boolean; fromRegions?: true } {
  if (!region.active || picked.pending || picked.chosen != null) return picked;
  if (region.pending) return { chosen: null, pending: true };
  const candidate = region.local == null ? null : regionLanguageCandidate(region.codes, region.local);
  return candidate == null ? picked : { chosen: candidate, pending: false, fromRegions: true };
}

/** 選択の行に、国・地域からの候補の印を付ける */
export function markRegionChoice(choice: LocalLanguageChoice | null, fromRegions: true | undefined): LocalLanguageChoice | null {
  return choice == null || !fromRegions ? choice : { ...choice, fromRegions };
}
