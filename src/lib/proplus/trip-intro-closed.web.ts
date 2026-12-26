/**
 * Web は閉じた旅行を覚えない（画面を開いている間だけ効く）。読まず・書かない。
 */
import { createIntroClosedStore } from './trip-intro-closed-core';

export const tripIntroClosedStore = createIntroClosedStore(null);
