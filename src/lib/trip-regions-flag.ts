/**
 * 「行く国・地域」の欄を出すかの、**フラグを見る唯一の場所**。使う所が旅のしおりと相談だけなので、Pro+ の公開の門と同じにする
 * （プランでは絞らない）。偽の間は欄を出さず、kv も読まず・書かない。フラグの値はここで変えない。
 */
import { DEV_PRO_PLUS_PREVIEW, PRO_PLUS_QA, SHOW_PRO_PLUS } from '@/config/feature-flags';

export const TRIP_REGIONS_ACTIVE = SHOW_PRO_PLUS || DEV_PRO_PLUS_PREVIEW || PRO_PLUS_QA;
