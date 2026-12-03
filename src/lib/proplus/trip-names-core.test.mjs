/**
 * `useAllTripNames` の状態の決め（`trip-names-core.ts`）：`enabled` の切り替えで前の結果を残さず `loading` へ戻る（独立検品 D）。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import './proplus-v2-fixtures.mjs'; // `.ts` を読む登録

const T = await import('./trip-names-core.ts');
const READY = (epoch, trips) => ({ epoch, status: 'ready', trips });

test('enabled が偽の間は idle（前の結果が残っていても出さない）', () => {
  assert.deepEqual(T.resolveTripNames({ enabled: false, epoch: 1, result: READY(1, [{ id: 1, name: 'a' }]) }), { status: 'idle', trips: [] });
});

test('今の世代の結果は使う（ready・failed）。読み込みを始めたばかり（loading）は loading', () => {
  assert.deepEqual(T.resolveTripNames({ enabled: true, epoch: 1, result: READY(1, [{ id: 1, name: 'a' }]) }), { status: 'ready', trips: [{ id: 1, name: 'a' }] });
  assert.deepEqual(T.resolveTripNames({ enabled: true, epoch: 1, result: { epoch: 1, status: 'failed', trips: [] } }), { status: 'failed', trips: [] });
  assert.deepEqual(T.resolveTripNames({ enabled: true, epoch: 0, result: { epoch: 0, status: 'loading', trips: [] } }), { status: 'loading', trips: [] });
});

test('enabled を偽 → 真へ切り替えると、前の結果（古い世代）は使わず loading へ戻る', () => {
  // 世代 1 で読み込み済み → 偽にする → 真へ戻す（世代 2）。新しい結果が届くまで、前の一覧を出さない
  const before = { epoch: 1, result: READY(1, [{ id: 1, name: '古い' }]) };
  assert.equal(T.resolveTripNames({ enabled: true, ...before }).status, 'ready');
  const epoch2 = T.nextTripNamesEpoch({ prevEnabled: false, enabled: true, epoch: 1 });
  assert.equal(epoch2, 2);
  assert.deepEqual(T.resolveTripNames({ enabled: true, epoch: epoch2, result: before.result }), { status: 'loading', trips: [] });
  assert.equal(T.resolveTripNames({ enabled: true, epoch: epoch2, result: READY(2, [{ id: 2, name: '新しい' }]) }).trips[0].name, '新しい');
  // 失敗した結果も、切り替えた後は残さない
  assert.equal(T.resolveTripNames({ enabled: true, epoch: epoch2, result: { epoch: 1, status: 'failed', trips: [] } }).status, 'loading');
});

test('世代を進めるのは、偽 → 真の時だけ', () => {
  const next = (prevEnabled, enabled) => T.nextTripNamesEpoch({ prevEnabled, enabled, epoch: 5 });
  assert.deepEqual([next(false, true), next(true, true), next(true, false), next(false, false)], [6, 5, 5, 5]);
});

test('hook は判断を持たず、純粋関数へ渡すだけ（読み取りの失敗は握る・使用中の旅行を選ばない）', async () => {
  const { readSource, stripComments } = await import('./proplus-static-sources.mjs');
  const code = stripComments(readSource('src/hooks/use-all-trip-names.ts'));
  assert.match(code, /resolveTripNames\(\{ enabled, epoch, result \}\)/);
  assert.match(code, /nextTripNamesEpoch\(\{ prevEnabled, enabled, epoch \}\)/);
  assert.match(code, /\.catch\(/);
  assert.equal(/useTrips|setActiveTrip|setSelectedCurrency/.test(code), false);
});
