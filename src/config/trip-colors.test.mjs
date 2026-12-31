/**
 * 旅行の色の読み方（`trip-colors.ts`）。id の並び・作った順の n 番目・行に色が無い時の仮の色・次の旅行の色。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';

const C = await import('./trip-colors.ts');

test('id は 6 つで並びは固定（作った順の割り当ての順。後から並べ替えない）', () => {
  deepEqual([...C.TRIP_COLOR_IDS], ['sea', 'sunset', 'forest', 'sakura', 'night', 'sand']);
});

test('isTripColorId：6 つの id だけ。大文字・空・ほかの型は違う', () => {
  for (const id of C.TRIP_COLOR_IDS) ok(C.isTripColorId(id), id);
  for (const v of ['', 'Sea', 'sea ', 'red', null, undefined, 0, {}]) equal(C.isTripColorId(v), false, String(v));
});

test('tripColorLabelKey は辞書の鍵', () => {
  equal(C.tripColorLabelKey('night'), 'trip.color.night');
});

test('tripColorAt：7 番目で 1 色目へ戻る。負の数・小数・数でない値でも 6 つのどれか', () => {
  deepEqual([0, 1, 5, 6, 7, 12].map(C.tripColorAt), ['sea', 'sunset', 'sand', 'sea', 'sunset', 'sea']);
  equal(C.tripColorAt(-1), 'sand');
  equal(C.tripColorAt(2.9), 'forest');
  equal(C.tripColorAt(NaN), 'sea');
});

test('tripColorOf：行の色が正しければそれ。無い・知らない値の時だけ id から決まる色。旅行が無ければ最初の色', () => {
  equal(C.tripColorOf({ id: 1, color: 'sand' }), 'sand');
  equal(C.tripColorOf({ id: 2 }), 'sunset');
  equal(C.tripColorOf({ id: 2, color: null }), 'sunset');
  equal(C.tripColorOf({ id: 8, color: 'red' }), 'sunset');
  equal(C.tripColorOf(null), 'sea');
});

test('nextTripColor：id がいちばん大きい旅行の次の色（並びは問わない）。最後の色の次は最初。旅行が無ければ最初', () => {
  equal(C.nextTripColor([]), 'sea');
  equal(C.nextTripColor([{ id: 3, color: 'night' }, { id: 1, color: 'sea' }]), 'sand');
  equal(C.nextTripColor([{ id: 1, color: 'sea' }, { id: 2, color: 'sand' }]), 'sea');
  equal(C.nextTripColor([{ id: 2 }]), 'forest', '色の無い行は仮の色の次');
});
