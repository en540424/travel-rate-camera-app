/**
 * 開発の Build（__DEV__=true）の無料版の上限と、DEV版のプランの切り替え（2026-12-02）。
 *   - 切り替えでプランを選んでいない間は、今までどおり上限を無視する（`DEV_BYPASS_FREE_LIMITS`）
 *   - プランを選んでいる間は上限の解除を止める（Free を選んだ時に無料版の上限・案内を確かめられる。Pro・Pro+ は isPro で無制限）
 * 本番（__DEV__=false）は `lib/dev-plan-override.test.mjs` と `limits.test.mjs`。このファイルは別のプロセスで __DEV__ を true にして読む
 */
import { deepEqual, equal } from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

globalThis.__DEV__ = true;
register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const L = await import('./limits.ts');

test('開発の Build：選んでいない間は今までどおり上限を無視する', () => {
  L.setDevLimitBypassSuspended(false);
  equal(L.canSaveEntry(false, 10), true);
  equal(L.canCreateTrip(false, 1), true);
  equal(L.canRestoreTrip(false), true);
  equal(L.canSwitchTrip(false, 2, 1), true);
  equal(L.isTripReadOnly(false, 2, 1), false);
});

test('開発の Build：プランを選んでいる間は上限の解除を止める（数値は変えない）', () => {
  L.setDevLimitBypassSuspended(true);
  deepEqual({ ...L.FREE_LIMITS }, { trips: 1, saves: 10 });
  equal(L.canSaveEntry(false, 9), true);
  equal(L.canSaveEntry(false, 10), false);
  equal(L.canCreateTrip(false, 0), true);
  equal(L.canCreateTrip(false, 1), false);
  equal(L.canRestoreTrip(false), false);
  equal(L.canSwitchTrip(false, 2, 1), false);
  equal(L.isTripReadOnly(false, 2, 1), true);
  // Pro・Pro+ を選んだ時（isPro=true）は無制限
  equal(L.canSaveEntry(true, 10_000), true);
  equal(L.canCreateTrip(true, 5), true);
  equal(L.canRestoreTrip(true), true);
  L.setDevLimitBypassSuspended(false);
  equal(L.canSaveEntry(false, 10), true);
});
