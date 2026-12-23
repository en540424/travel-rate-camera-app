/**
 * PP-09 AI の相談の入口を出すかの、1 か所だけの判定。hook・相談の画面・Pro+ のホーム・旅のしおりが同じ関数を引く（門の条件を分けて書かない）。
 */
import { askEntrances } from '@/lib/proplus/ask-route-core';
import type { ProPlusAccess } from '@/lib/proplus/proplus-access-core';
import type { ProPlusLoadStatus } from '@/lib/proplus/proplus-v2-core';

import { DEV_PRO_PLUS_PREVIEW, PRO_PLUS_QA, SHOW_AI_ASSISTANT } from './feature-flags';

/** 開発と検証用の Build は公開フラグが偽でも入口を出し得る。中継の `services.assistant` はどの Build でも別に見る */
export const ASSIST_GATE_OPEN = SHOW_AI_ASSISTANT || DEV_PRO_PLUS_PREVIEW || PRO_PLUS_QA;

export function canConsult(access: ProPlusAccess, loadStatus: ProPlusLoadStatus, deleteIncomplete: boolean): boolean {
  return ASSIST_GATE_OPEN && askEntrances(access, loadStatus, deleteIncomplete).consult;
}
