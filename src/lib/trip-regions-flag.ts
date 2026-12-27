/**
 * 「行く国・地域」の欄を出すかの、**フラグを見る唯一の場所**。Pro+ の公開の門と同じにする（プランでは絞らない）。
 * 現地の言語の候補（GX-09・`use-screen-translation.ts`）もこの値を見る。偽の間は欄を出さず、画面は kv を読まず・書かない
 * （旅行の完全な削除だけは、門に関係なく読み、その旅行の行が在れば消す）。フラグの値はここで変えない。
 */
import { DEV_PRO_PLUS_PREVIEW, PRO_PLUS_QA, SHOW_PRO_PLUS } from '@/config/feature-flags';

export const TRIP_REGIONS_ACTIVE = SHOW_PRO_PLUS || DEV_PRO_PLUS_PREVIEW || PRO_PLUS_QA;
