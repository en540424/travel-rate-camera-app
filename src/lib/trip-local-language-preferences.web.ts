/**
 * Web は「現地の言語」の選択の置き場を作らない（翻訳は iOS だけ。GX-09 U8）。読まず・書かず、いつも空で loaded。
 */
import { createTripLocalLanguageStore } from '@/lib/trip-local-language-core';

export const tripLocalLanguageStore = createTripLocalLanguageStore(null);
