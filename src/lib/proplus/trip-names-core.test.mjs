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

// ─── 旅行の表の行 → 一覧の行（H-X25：終了した旅行の印 `ended`）。`useTripReader`（native・web）が使う純粋関数 ───────────────────

test('H-X25 終了の印：archived_at が null でも undefined（欠けた）でもなければ終了した旅行（DB の `archived_at IS NOT NULL` と同じ。空文字も終了）', () => {
  assert.equal(T.isEndedTrip(null), false, 'null：使用中');
  assert.equal(T.isEndedTrip(undefined), false, '欠けた：使用中');
  assert.equal(T.isEndedTrip('2026-12-03 10:00:00'), true, 'DB の datetime 文字');
  assert.equal(T.isEndedTrip('2026-12-03T10:00:00.000Z'), true, 'ISO 文字');
  assert.equal(T.isEndedTrip(''), true, '空文字：NULL ではないので終了（SQL の IS NOT NULL と同じ）');
});

test('H-X25 native の行（getAllTrips：archived_at は string | null）：null は使用中・文字は終了。id と名前はそのまま・他の列は持ち込まない', () => {
  const row = { id: 7, name: '東京', base_currency: 'JPY', archived_at: null, is_active: 1 };
  assert.deepEqual(T.tripNameRowOfDb(row), { id: 7, name: '東京', ended: false }, '使用中');
  assert.deepEqual(T.tripNameRowOfDb({ ...row, archived_at: '2026-12-03 10:00:00' }), { id: 7, name: '東京', ended: true }, '終了（アーカイブ済み）');
  assert.deepEqual(T.tripNameRowOfDb({ ...row, id: 8, name: '', archived_at: '' }), { id: 8, name: '', ended: true });
  // 一覧の変換（hook の `.map(tripNameRowOfDb)`）：行ごとに独立（前の行の印を持ち越さない）・順番を保つ
  const rows = [row, { ...row, id: 8, archived_at: '2026-01-01 00:00:00' }, { ...row, id: 9 }];
  assert.deepEqual(rows.map(T.tripNameRowOfDb).map((r) => [r.id, r.ended]), [[7, false], [8, true], [9, false]]);
});

test('H-X25 web の行（localStorage：何でも入りうる）：null・欠けた行は使用中、文字は終了。id が数でなければ 0・名前が文字でなければ空（既存の読み方）', () => {
  assert.deepEqual(T.tripNameRowOfStored({ id: 1, name: 'a', archived_at: null }), { id: 1, name: 'a', ended: false }, 'null');
  assert.deepEqual(T.tripNameRowOfStored({ id: 1, name: 'a' }), { id: 1, name: 'a', ended: false }, '欠けた（undefined）');
  assert.deepEqual(T.tripNameRowOfStored({ id: 1, name: 'a', archived_at: undefined }), { id: 1, name: 'a', ended: false }, '明示の undefined');
  assert.deepEqual(T.tripNameRowOfStored({ id: 1, name: 'a', archived_at: '2026-12-03T10:00:00.000Z' }), { id: 1, name: 'a', ended: true }, '文字');
  assert.deepEqual(T.tripNameRowOfStored({ id: '3', name: 5, archived_at: '2026-12-03' }), { id: 0, name: '', ended: true }, '型が違う id・名前は既存のまま 0・空。終了の印は別に決まる');
  assert.deepEqual(T.tripNameRowOfStored({}), { id: 0, name: '', ended: false });
  assert.deepEqual([{ id: 1, name: 'a', archived_at: null }, { id: 2, name: 'b', archived_at: 'x' }, { id: 3, name: 'c' }].map(T.tripNameRowOfStored).map((r) => r.ended), [false, true, false]);
});
