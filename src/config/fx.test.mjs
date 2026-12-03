/**
 * `config/fx.ts`（為替の間隔・しきい値・出所）の検証。設計書 §4-6〜§4-9 の値をここに直接書いて固定する。
 * 数値を変える時は設計書と一緒にこのテストを直す（実測で直す想定の値：設計書 §9-2）。
 */
import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';

import * as C from './fx.ts';

const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;

test('古さの境目：36時間・レート日付5日・7日・14日', () => {
  equal(C.FX_STALENESS.staleAfterMs, 36 * HOUR);
  equal(C.FX_STALENESS.staleRateDateDays, 5);
  equal(C.FX_STALENESS.needsConfirmationAfterMs, 7 * DAY);
  equal(C.FX_STALENESS.unavailableAfterMs, 14 * DAY);
});

test('検査：急変30%・レート日付は翌日まで・30日前まで', () => {
  equal(C.FX_VALIDATION.surgeThreshold, 0.3);
  equal(C.FX_VALIDATION.rateDateMaxFutureDays, 1);
  equal(C.FX_VALIDATION.rateDateMaxAgeDays, 30);
});

test('契機の間隔：1時間・60秒・12時間・失敗 1・3・6・24 時間・打ち切り10秒', () => {
  equal(C.FX_SCHEDULE.cacheMinAgeMs, HOUR);
  equal(C.FX_SCHEDULE.manualMinGapMs, 60 * 1000);
  equal(C.FX_SCHEDULE.periodicMinAgeMs, 12 * HOUR);
  deepEqual([...C.FX_SCHEDULE.failureBackoffHours], [1, 3, 6, 24]);
  equal(C.FX_SCHEDULE.fetchTimeoutMs, 10 * 1000);
});

test('出所：`__DEV__` の無い環境（テスト）では中継・中継の URL は未設定（推測の値を書かない）', () => {
  equal(C.FX_SOURCE, 'relay');
  equal(C.FX_RELAY_URL, '');
  equal(C.FRANKFURTER_RATES_URL, 'https://api.frankfurter.dev/v2/rates');
  equal(C.FRANKFURTER_BASE, 'USD');
  equal(C.FX_CONSENT_VERSION, 1);
});
