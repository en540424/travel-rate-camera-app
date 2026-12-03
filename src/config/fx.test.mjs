/**
 * `config/fx.ts`（為替の間隔・しきい値・出所）の検証。設計書 §4-6〜§4-9 の値をここに直接書いて固定する。
 * 数値を変える時は設計書と一緒にこのテストを直す（実測で直す想定の値：設計書 §9-2）。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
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

test('検査：急変30%・レート日付は翌日まで・30日前まで・未来の取得日時は6時間まで', () => {
  equal(C.FX_VALIDATION.surgeThreshold, 0.3);
  equal(C.FX_VALIDATION.rateDateMaxFutureDays, 1);
  equal(C.FX_VALIDATION.rateDateMaxAgeDays, 30);
  equal(C.FX_VALIDATION.futureToleranceMs, 6 * HOUR);
});

test('値の大きさの範囲：USD 基準 1e-7〜1e7・クロスレート 1e-9〜1e9（弱い通貨・強い通貨に余裕を持たせた外枠）', () => {
  equal(C.FX_RATE_RANGE.perUsdMin, 1e-7);
  equal(C.FX_RATE_RANGE.perUsdMax, 1e7);
  equal(C.FX_RATE_RANGE.crossMin, 1e-9);
  equal(C.FX_RATE_RANGE.crossMax, 1e9);
  // 現実の最も弱い通貨（1 USD あたり 約 100万）・最も強い通貨（約 0.3）が範囲に入る
  ok(C.FX_RATE_RANGE.perUsdMax >= 10 * 1e6 && C.FX_RATE_RANGE.perUsdMin <= 0.3 / 1e6);
  // 強い通貨 → 弱い通貨（約 3e6）・逆（約 3e-7）が、クロスレートの範囲に入る
  ok(C.FX_RATE_RANGE.crossMax >= 100 * 3e6 && C.FX_RATE_RANGE.crossMin <= 3e-7 / 100);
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

test('出所の決め方 fxSourceFor：true → mock・false → relay・未定義 → relay（true 以外は中継）', () => {
  equal(C.fxSourceFor(true), 'mock');
  equal(C.fxSourceFor(false), 'relay');
  equal(C.fxSourceFor(undefined), 'relay');
  // 型の外の値（`__DEV__` の置き換えの誤り）でも模擬へ倒さない
  for (const v of [null, 1, 0, 'true', 'mock', {}, [], NaN]) equal(C.fxSourceFor(v), 'relay', String(v));
  // FX_SOURCE は `__DEV__` の無い環境（node --test）では fxSourceFor(undefined) と同じ
  equal(C.FX_SOURCE, C.fxSourceFor(undefined));
});
