/**
 * 旅程の読み取りの入口が在り得る Build か（`hooks/use-itinerary-import.ts` の `GATE_OPEN` と同じ式。同じである事は `plus-welcome.test.mjs` が固定する）。
 * Pro+ の案内（`/proplus/welcome`）の文と行き先に使う。
 */
import { DEV_PRO_PLUS_PREVIEW, PRO_PLUS_QA, SHOW_ITINERARY_IMPORT } from './feature-flags';

export const ITINERARY_GATE_OPEN = SHOW_ITINERARY_IMPORT || DEV_PRO_PLUS_PREVIEW || PRO_PLUS_QA;
