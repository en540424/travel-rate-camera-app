/** `marker-core.ts` の試験（設計書 §3-1・§3-6 の欄の表と読み方の表・§11-2「印」） */
import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';

import {
  ALL_DATA_DELETE_MARKER_KEY as ALL_KEY,
  TRIP_DELETE_MARKER_KEY as TRIP_KEY,
  CANCELLED_MARKER_VALUE,
  allDataGateAction,
  allDataMarkerHoldsProPlus,
  buildAllDataDeleteMarker,
  buildTripDeleteMarker,
  clearAllDataDeleteMarker,
  clearTripDeleteMarker,
  isPhotoFileName,
  mayClearAfterFailedConfirmation,
  readAllDataDeleteMarker,
  readTripDeleteMarker,
  stageAfterFailedStageWrite,
  stageForAllDataConfirmation,
  tripMarkerAction,
  writeAllDataDeleteMarker,
  writeTripDeleteMarker,
} from './marker-core.ts';

const AT = '2026-12-23T01:02:03.456Z';
const TRIP = { v: 1, tripId: 3, startedAt: AT, wasActive: true, photos: ['a.jpg'], done: false };
const ALL = { v: 1, startedAt: AT, stage: 'requested', maxTripId: 4, maxHistoryId: 9 };

/** 偽の kv。`fault` で呼び出しごとの壊れ方を足す */
function fakeKv(initial = {}, fault = {}) {
  const data = new Map(Object.entries(initial));
  const calls = [];
  return {
    data,
    calls,
    async get(key) {
      calls.push(['get', key]);
      if (fault.get) return fault.get(key, data);
      return data.has(key) ? data.get(key) : null;
    },
    async set(key, value) {
      calls.push(['set', key]);
      if (fault.set) return fault.set(key, value, data);
      data.set(key, value);
    },
    async remove(key) {
      calls.push(['remove', key]);
      if (fault.remove) return fault.remove(key, data);
      data.delete(key);
    },
  };
}
const boom = () => { throw new Error('boom'); };

const readTrip = (value) => readTripDeleteMarker(fakeKv({ [TRIP_KEY]: value }));
const readAll = (value) => readAllDataDeleteMarker(fakeKv({ [ALL_KEY]: value }));
const tripWith = (patch) => readTrip(JSON.stringify({ ...TRIP, ...patch }));
const allWith = (patch) => readAll(JSON.stringify({ ...ALL, ...patch }));

test('キーの名前', () => {
  equal(TRIP_KEY, 'trip_delete_pending_v1');
  equal(ALL_KEY, 'all_data_delete_pending_v1');
});

test('読み取り：無い・正しい・読めないを分ける', async () => {
  for (const read of [readTripDeleteMarker, readAllDataDeleteMarker]) {
    deepEqual(await read(fakeKv()), { kind: 'none' });
    deepEqual(await read(fakeKv({}, { get: () => undefined })), { kind: 'none' });
    deepEqual(await read(fakeKv({}, { get: boom })), { kind: 'unreadable' });
    deepEqual(await read(fakeKv({}, { get: () => Promise.reject(new Error('x')) })), { kind: 'unreadable' });
    deepEqual(await read(fakeKv({}, { get: () => 5 })), { kind: 'invalid' });
  }
  deepEqual(await readTrip(JSON.stringify(TRIP)), { kind: 'ok', marker: TRIP });
  deepEqual(await readAll(JSON.stringify(ALL)), { kind: 'ok', marker: ALL });
});

test('読み取り：空の文字・壊れた JSON・配列・null・素の値・cancelled は「形が違う」（「無い」にしない）', async () => {
  for (const value of ['', '{', 'null', '[]', '[1]', '1', '"a"', 'true', '{}', CANCELLED_MARKER_VALUE]) {
    deepEqual(await readTrip(value), { kind: 'invalid' }, value);
    deepEqual(await readAll(value), { kind: 'invalid' }, value);
  }
});

test('v：2 以上の整数は、ほかの欄が何でも「新しい版」。ほかは「形が違う」', async () => {
  for (const v of [2, 3, 1000]) {
    deepEqual(await tripWith({ v }), { kind: 'newer', version: v });
    deepEqual(await allWith({ v }), { kind: 'newer', version: v });
    deepEqual(await readTrip(JSON.stringify({ v })), { kind: 'newer', version: v });
  }
  for (const v of [0, -1, 1.5, 2.5, '1', '2', null, true, undefined]) {
    deepEqual(await tripWith({ v }), { kind: 'invalid' }, String(v));
    deepEqual(await allWith({ v }), { kind: 'invalid' }, String(v));
  }
});

const BAD_IDS = [-1, 1.5, Number.NaN, Infinity, Number.MAX_SAFE_INTEGER + 1, '3', null, undefined, true, [3]];

test('tripId：1 以上の安全な整数だけ', async () => {
  for (const tripId of [0, ...BAD_IDS]) {
    deepEqual(await tripWith({ tripId }), { kind: 'invalid' }, String(tripId));
    equal(buildTripDeleteMarker({ ...TRIP, tripId }), null, String(tripId));
  }
  for (const tripId of [1, Number.MAX_SAFE_INTEGER]) equal((await tripWith({ tripId })).marker.tripId, tripId);
});

test('maxTripId・maxHistoryId：0 以上の安全な整数だけ。組み立ての時の null（行が無い）は 0', async () => {
  for (const field of ['maxTripId', 'maxHistoryId']) {
    for (const bad of BAD_IDS) {
      deepEqual(await allWith({ [field]: bad }), { kind: 'invalid' }, `${field} ${bad}`);
      // 組み立ては null だけを 0 にする。undefined・NaN は断る
      if (bad !== null) equal(buildAllDataDeleteMarker({ ...ALL, [field]: bad }), null, `${field} ${bad}`);
    }
    equal((await allWith({ [field]: 0 })).marker[field], 0);
    equal((await allWith({ [field]: Number.MAX_SAFE_INTEGER })).marker[field], Number.MAX_SAFE_INTEGER);
  }
  // 旅行 0・記録 0
  deepEqual(buildAllDataDeleteMarker({ ...ALL, maxTripId: null, maxHistoryId: null }), { ...ALL, maxTripId: 0, maxHistoryId: 0 });
  // 旅行 0・trip_id が NULL の記録あり
  deepEqual(buildAllDataDeleteMarker({ ...ALL, maxTripId: null, maxHistoryId: 7 }), { ...ALL, maxTripId: 0, maxHistoryId: 7 });
});

test('startedAt・wasActive・done・stage', async () => {
  for (const startedAt of ['', '2026', '2026-12-23', '2026-12-23 01:02:03Z', '2026-13-01T00:00:00Z', 'abc', 0, null, undefined]) {
    deepEqual(await tripWith({ startedAt }), { kind: 'invalid' }, String(startedAt));
    deepEqual(await allWith({ startedAt }), { kind: 'invalid' }, String(startedAt));
  }
  for (const startedAt of [AT, '2026-12-23T10:02:03+09:00', '2026-12-23T10:02Z']) {
    equal((await tripWith({ startedAt })).kind, 'ok', startedAt);
  }
  for (const value of [0, 1, 'true', null, undefined]) {
    deepEqual(await tripWith({ wasActive: value }), { kind: 'invalid' });
    deepEqual(await tripWith({ done: value }), { kind: 'invalid' });
  }
  for (const stage of ['', 'Requested', 'done', null, undefined, 1]) deepEqual(await allWith({ stage }), { kind: 'invalid' });
  equal((await allWith({ stage: 'started' })).marker.stage, 'started');
});

test('photos：配列でなければ形が違う。正しくない名前はその名前だけ捨て、重なりを除く', async () => {
  for (const photos of [null, undefined, 'a.jpg', {}, 1]) deepEqual(await tripWith({ photos }), { kind: 'invalid' });
  const bad = ['a b.jpg', '#x.jpg', '?x', 'b.jpg?v=2', 'a.jpg#1', '\u304c.jpg', 'a:b', '%', '%2e%2e', '..%2Fa.jpg', 'a%20b.jpg', '', '.', '..', '../a.jpg', 'a/b.jpg', '/a.jpg', 'photos/a.jpg', 'a\\b.jpg', 'a\u0000.jpg', 'a\n.jpg', 'a\u007f', 'a\u0085', 1, null, {}];
  for (const name of bad) equal(isPhotoFileName(name), false, JSON.stringify(name));
  const long = `${'x'.repeat(300)}.jpg`;
  const good = ['a.jpg', '..a.jpg', '.hidden', 'A_b-1.JPG', long];
  const read = await tripWith({ photos: [...bad, ...good, 'a.jpg'] });
  deepEqual(read.marker.photos, good);
  deepEqual(buildTripDeleteMarker({ ...TRIP, photos: ['../x', 'b.jpg', 'b.jpg'] }).photos, ['b.jpg']);
});

test('知らない欄は無視し、書く時は持ち込まない', async () => {
  deepEqual(await tripWith({ extra: 1 }), { kind: 'ok', marker: TRIP });
  deepEqual(await allWith({ extra: { a: 1 } }), { kind: 'ok', marker: ALL });
  const kv = fakeKv();
  equal(await writeTripResult(kv, { ...TRIP, extra: 1 }), 'written');
  equal(await writeAllDataDeleteMarker(kv, { ...ALL, extra: 1 }), 'written');
  deepEqual(JSON.parse(kv.data.get(TRIP_KEY)), TRIP);
  deepEqual(JSON.parse(kv.data.get(ALL_KEY)), ALL);
});

const writeTripResult = async (kv, marker) => (await writeTripDeleteMarker(kv, marker)).result;

const WRITERS = [
  [writeTripResult, TRIP_KEY, TRIP],
  [writeAllDataDeleteMarker, ALL_KEY, ALL],
];

test('書き込み：読み直して確かめる', async () => {
  for (const [write, key, marker] of WRITERS) {
    const kv = fakeKv();
    equal(await write(kv, marker), 'written');
    deepEqual(kv.calls, [['set', key], ['get', key]]);

    // 書いたのに読み直しで違う（書かれない・違う値が残る）
    equal(await write(fakeKv({}, { set: () => {} }), marker), 'not_written');
    equal(await write(fakeKv({ [key]: 'old' }, { set: () => {} }), marker), 'not_written');
    equal(await write(fakeKv({}, { set: (k, v, data) => data.set(k, v.slice(0, -1)) }), marker), 'not_written');
    // 投げて書けていない
    equal(await write(fakeKv({}, { set: boom }), marker), 'not_written');
    // 効いたのに投げた
    const threw = fakeKv({}, { set: (k, v, data) => { data.set(k, v); boom(); } });
    equal(await write(threw, marker), 'written');
    // 読み直せない
    equal(await write(fakeKv({}, { get: boom }), marker), 'unknown');
    equal(await write(fakeKv({}, { set: boom, get: boom }), marker), 'unknown');
  }
});

test('書き込み：正しくない印は kv に触れない', async () => {
  const kv = fakeKv();
  equal(await writeTripResult(kv, { ...TRIP, tripId: Number.NaN }), 'not_written');
  equal(await writeTripResult(kv, { ...TRIP, startedAt: 'x' }), 'not_written');
  equal(await writeAllDataDeleteMarker(kv, { ...ALL, maxTripId: null }), 'not_written');
  equal(await writeAllDataDeleteMarker(kv, { ...ALL, maxHistoryId: Number.NaN }), 'not_written');
  deepEqual(kv.calls, []);
});

test('書き込み：捨てた写真の名前の数を返す（重なりは数えない）', async () => {
  const kv = fakeKv();
  deepEqual(await writeTripDeleteMarker(kv, TRIP), { result: 'written', droppedPhotos: 0 });
  const photos = ['a.jpg', 'a.jpg', '../x', 'b%20.jpg', '', 'b.jpg'];
  deepEqual(await writeTripDeleteMarker(kv, { ...TRIP, photos }), { result: 'written', droppedPhotos: 3 });
  deepEqual(JSON.parse(kv.data.get(TRIP_KEY)).photos, ['a.jpg', 'b.jpg']);
  deepEqual(await writeTripDeleteMarker(fakeKv({}, { set: boom }), { ...TRIP, photos }), { result: 'not_written', droppedPhotos: 3 });
  deepEqual(await writeTripDeleteMarker(kv, { ...TRIP, tripId: 0, photos }), { result: 'not_written', droppedPhotos: 3 });
});

test('消し方：消して読み直す。残る時は cancelled を上書きして確かめる', async () => {
  for (const [clear, key, read] of [
    [clearTripDeleteMarker, TRIP_KEY, readTripDeleteMarker],
    [clearAllDataDeleteMarker, ALL_KEY, readAllDataDeleteMarker],
  ]) {
    const seed = () => ({ [key]: 'x', other: 'keep' });
    let kv = fakeKv(seed());
    equal(await clear(kv), 'removed');
    deepEqual([...kv.data.keys()], ['other']);
    // 効いたのに投げた
    equal(await clear(fakeKv(seed(), { remove: (k, data) => { data.delete(k); boom(); } })), 'removed');
    // 消したのに残る／投げる
    for (const remove of [() => {}, boom]) {
      kv = fakeKv(seed(), { remove });
      equal(await clear(kv), 'overwritten');
      equal(kv.data.get(key), CANCELLED_MARKER_VALUE);
      deepEqual(await read(kv), { kind: 'invalid' });
    }
    // 上書きも駄目
    equal(await clear(fakeKv(seed(), { remove: boom, set: boom })), 'failed');
    equal(await clear(fakeKv(seed(), { remove: () => {}, set: () => {} })), 'failed');
    // 読み直せない
    equal(await clear(fakeKv(seed(), { get: boom })), 'failed');
  }
});

const ok = (marker) => ({ kind: 'ok', marker });
const NONE = { kind: 'none' };
const INVALID = { kind: 'invalid' };
const NEWER = { kind: 'newer', version: 2 };
const UNREADABLE = { kind: 'unreadable' };

test('§3-1 の表：読み取り × X が在る／無い／読めない', () => {
  for (const exists of [true, false, null]) {
    equal(tripMarkerAction(NONE, exists), 'nothing');
    equal(tripMarkerAction(INVALID, exists), 'clear');
    equal(tripMarkerAction(NEWER, exists), 'wait');
    equal(tripMarkerAction(UNREADABLE, exists), 'wait');
  }
  for (const done of [true, false]) {
    equal(tripMarkerAction(ok({ ...TRIP, done }), true), 'clear');
    equal(tripMarkerAction(ok({ ...TRIP, done }), null), 'wait');
  }
  equal(tripMarkerAction(ok({ ...TRIP, done: false }), false), 'resume');
  equal(tripMarkerAction(ok({ ...TRIP, done: true }), false), 'sweep');
});

test('§3-6 の表・中-1・小3：読み取りごとの門の動き・Pro+・次の確認の段階', () => {
  const rows = [
    // 読み取り, 門, Pro+ を止める, 次の確認の段階, 確認の失敗の後に消してよい
    [NONE, 'open', false, 'requested', true],
    [INVALID, 'clear_then_open', false, 'requested', true],
    [NEWER, 'open_untouched', false, null, false],
    [UNREADABLE, 'open_blocked', true, 'started', false],
    [ok(ALL), 'run', true, 'requested', true],
    [ok({ ...ALL, stage: 'started' }), 'run', true, 'started', false],
  ];
  for (const [read, gate, holds, stage, mayClear] of rows) {
    const label = JSON.stringify(read);
    equal(allDataGateAction(read), gate, label);
    equal(allDataMarkerHoldsProPlus(read), holds, label);
    equal(stageForAllDataConfirmation(read), stage, label);
    equal(mayClearAfterFailedConfirmation(read), mayClear, label);
  }
});

test('小5：段階の書き換えに失敗した後は、書く前の段階と読み直した結果で決め直す', async () => {
  const rows = [
    // 読み直し, 前が requested の時（前が started なら、いつも started）
    [ok(ALL), 'requested'],
    [ok({ ...ALL, stage: 'started' }), 'started'],
    [NONE, 'requested'],
    [INVALID, 'started'],
    [UNREADABLE, 'started'],
    [NEWER, 'started'],
  ];
  for (const [reread, expected] of rows) {
    equal(stageAfterFailedStageWrite('requested', reread), expected, JSON.stringify(reread));
    equal(stageAfterFailedStageWrite('started', reread), 'started', JSON.stringify(reread));
  }
  // 効いたのに投げて、読み直しも投げた後で、読めるようになった
  let broken = true;
  const kv = fakeKv({ [ALL_KEY]: JSON.stringify(ALL) }, {
    set: (k, v, data) => { data.set(k, v); boom(); },
    get: (k, data) => { if (broken) { broken = false; boom(); } return data.get(k) ?? null; },
  });
  equal(await writeAllDataDeleteMarker(kv, { ...ALL, stage: 'started' }), 'unknown');
  equal(stageAfterFailedStageWrite('requested', await readAllDataDeleteMarker(kv)), 'started');
});
