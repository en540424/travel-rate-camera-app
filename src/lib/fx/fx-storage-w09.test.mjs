/**
 * W-09：kv の読み書き（`fx-storage-core.ts`）。設計書 §4-2-1・§7-3。
 * 確かめる：キーの名前／読みは `parseStoredSnapshot` を通す／壊れた値は「無い」・例外を外へ出さない／設定は厳密（同意の形・`periodicUpdate === true`）／
 * 状態は項目ごとに壊れた値を初期値へ戻す・旧い5項目だけの保存も読める／書きは失敗を boolean で返す（握りつぶして成功にしない）／
 * 作っただけでは kv に触れない。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';

import { CUR, MOCK, NOW, SNAP, ST, memoryKv, settingsJson } from './fx-w09-kit.test.mjs';

const store = (kv, opts = { isKnownCurrency: CUR.isCurrencyCode }) => ST.createFxStorage(kv.io, opts);
const goodSnapshot = () => ({
  schema: 1,
  base: 'USD',
  provider: 'frankfurter',
  via: 'relay',
  fetchedAt: '2026-12-03T11:55:00.000Z',
  receivedAt: '2026-12-03T12:00:00.000Z',
  rates: { USD: { rate: 1, date: '2026-12-03' }, JPY: { rate: 150, date: '2026-12-03' }, KRW: { rate: 1400, date: '2026-12-03' } },
  suspect: [],
});

test('キーの名前は設計書のとおり。作っただけでは kv に触れない', async () => {
  deepEqual(ST.FX_KV_KEYS, { snapshot: 'fx_snapshot_v1', state: 'fx_state_v1', settings: 'fx_settings_v1' });
  const kv = memoryKv();
  store(kv);
  equal(kv.gets + kv.sets, 0);
});

test('設定：無い・壊れた JSON・配列・文字列は null。同意の形が違えば同意なし（version が数でない・acceptedAt が日時でない・欠け）', async () => {
  for (const raw of [undefined, null, '', '{', '[]', '"x"', '1', 'null', 'true']) {
    const kv = memoryKv(raw === undefined ? {} : { fx_settings_v1: raw });
    equal(await store(kv).readSettings(), null, String(raw));
  }
  const read = async (obj) => store(memoryKv({ fx_settings_v1: JSON.stringify(obj) })).readSettings();
  deepEqual(await read({ consent: { version: 1, acceptedAt: '2026-12-01T00:00:00.000Z' }, periodicUpdate: true }), {
    consent: { version: 1, acceptedAt: '2026-12-01T00:00:00.000Z' },
    periodicUpdate: true,
  });
  for (const consent of [null, undefined, {}, { version: 1 }, { acceptedAt: '2026-12-01T00:00:00.000Z' }, { version: '1', acceptedAt: '2026-12-01T00:00:00.000Z' }, { version: 1, acceptedAt: 'yesterday' }, { version: 1, acceptedAt: 5 }, { version: null, acceptedAt: '2026-12-01T00:00:00.000Z' }, [], 'x', 1]) {
    const r = await read({ consent, periodicUpdate: true });
    equal(r.consent, null, JSON.stringify(consent));
    equal(SCH_has(r), false);
  }
  // periodicUpdate は true だけが true
  for (const p of [false, 'true', 1, null, undefined, 'yes', [], {}]) equal((await read({ consent: null, periodicUpdate: p })).periodicUpdate, false, String(p));
  equal((await read({ consent: null, periodicUpdate: true })).periodicUpdate, true);
});
const SCH_has = (settings) => {
  const consent = settings?.consent;
  return consent != null && typeof consent.version === 'number' && consent.version >= 1;
};

test('状態：無い・壊れた JSON は初期値。項目ごとに壊れた値は初期値へ戻す。旧い5項目だけの保存も読める', async () => {
  for (const raw of [undefined, '', '{', '[]', 'null', '"x"']) {
    const kv = memoryKv(raw === undefined ? {} : { fx_state_v1: raw });
    deepEqual(await store(kv).readState(), ST.INITIAL_FX_STORED_STATE, String(raw));
  }
  const good = { lastAttemptAt: '2026-12-03T11:00:00.000Z', lastSuccessAt: '2026-12-03T10:00:00.000Z', lastError: 'http', consecutiveFailures: 2, nextAutoAttemptAt: '2026-12-03T14:00:00.000Z' };
  deepEqual(await store(memoryKv({ fx_state_v1: JSON.stringify(good) })).readState(), { ...good, tripUpdateFailure: null }, '設計書の5項目だけ');
  const bad = { lastAttemptAt: 'x', lastSuccessAt: 5, lastError: 'boom', consecutiveFailures: -1, nextAutoAttemptAt: [] };
  deepEqual(await store(memoryKv({ fx_state_v1: JSON.stringify(bad) })).readState(), ST.INITIAL_FX_STORED_STATE);
  equal((await store(memoryKv({ fx_state_v1: JSON.stringify({ ...good, consecutiveFailures: 2.9 }) })).readState()).consecutiveFailures, 2);
  equal((await store(memoryKv({ fx_state_v1: JSON.stringify({ ...good, consecutiveFailures: 'x' }) })).readState()).consecutiveFailures, 0);
  for (const e of ['network', 'timeout', 'http', 'invalid', 'unconfigured']) equal((await store(memoryKv({ fx_state_v1: JSON.stringify({ ...good, lastError: e }) })).readState()).lastError, e);
  // 旅行への反映の失敗の記録
  const failure = { at: '2026-12-03T12:00:00.000Z', tripId: 7, reason: 'not_applied' };
  deepEqual((await store(memoryKv({ fx_state_v1: JSON.stringify({ ...good, tripUpdateFailure: failure }) })).readState()).tripUpdateFailure, failure);
  deepEqual((await store(memoryKv({ fx_state_v1: JSON.stringify({ ...good, tripUpdateFailure: { ...failure, tripId: null, reason: 'write_error' } }) })).readState()).tripUpdateFailure, { ...failure, tripId: null, reason: 'write_error' });
  for (const f of [{ ...failure, reason: 'boom' }, { ...failure, at: 'x' }, { ...failure, tripId: 1.5 }, { ...failure, tripId: '7' }, [], 'x', 3]) {
    equal((await store(memoryKv({ fx_state_v1: JSON.stringify({ ...good, tripUpdateFailure: f }) })).readState()).tripUpdateFailure, null, JSON.stringify(f));
  }
  ok(Object.isFrozen(ST.INITIAL_FX_STORED_STATE));
});

test('スナップショット：parseStoredSnapshot を通す（壊れた値・schema 違い・USD が 1 でない・範囲外は null）。取得日時が未来・日付が古くても捨てない。表に無い通貨は落とす', async () => {
  const kv = memoryKv({ fx_snapshot_v1: JSON.stringify(goodSnapshot()) });
  const s = await store(kv).readSnapshot();
  deepEqual(s.rates.JPY, { rate: 150, date: '2026-12-03' });
  for (const mutate of [
    (x) => { x.schema = 2; },
    (x) => { x.rates.USD.rate = 2; },
    (x) => { x.rates.JPY.rate = -1; },
    (x) => { x.rates.JPY.rate = 1e30; },
    (x) => { x.rates = { USD: x.rates.USD }; },
    (x) => { x.provider = 'xe'; },
    (x) => { x.fetchedAt = 'x'; },
    (x) => { delete x.suspect; },
  ]) {
    const x = goodSnapshot();
    mutate(x);
    equal(await store(memoryKv({ fx_snapshot_v1: JSON.stringify(x) })).readSnapshot(), null);
  }
  for (const raw of ['{', '[]', 'null', '"x"', '']) equal(await store(memoryKv({ fx_snapshot_v1: raw })).readSnapshot(), null, raw);
  equal(await store(memoryKv()).readSnapshot(), null);
  // 未来・古い日付は捨てない（時計を戻しただけで保存済みの値を失わない）
  const future = goodSnapshot();
  future.fetchedAt = '2099-01-01T00:00:00.000Z';
  future.rates.JPY.date = '2001-01-01';
  ok(await store(memoryKv({ fx_snapshot_v1: JSON.stringify(future) })).readSnapshot());
  // 表に無い通貨は、表を渡した時だけ落とす
  const odd = goodSnapshot();
  odd.rates.XXX = { rate: 3, date: '2026-12-03' };
  const withTable = await store(memoryKv({ fx_snapshot_v1: JSON.stringify(odd) })).readSnapshot();
  const withoutTable = await store(memoryKv({ fx_snapshot_v1: JSON.stringify(odd) }), {}).readSnapshot();
  ok(!('XXX' in withTable.rates));
  ok('XXX' in withoutTable.rates);
});

test('保存先が投げても読みは例外を出さない（無い扱い）。書きは失敗を false で返す（成功にしない）・成功は JSON をキーへ書く', async () => {
  const kv = memoryKv({ fx_settings_v1: settingsJson() });
  kv.failGet = true;
  const s = store(kv);
  equal(await s.readSettings(), null);
  deepEqual(await s.readState(), ST.INITIAL_FX_STORED_STATE);
  equal(await s.readSnapshot(), null);
  kv.failGet = false;
  kv.failSet = true;
  equal(await s.writeSnapshot(goodSnapshot()), false);
  equal(await s.writeState(ST.INITIAL_FX_STORED_STATE), false);
  equal(await s.writeConsent(null), false);
  equal(await s.writePeriodicUpdate(false), false);
  kv.failSet = false;
  equal(await s.writeSnapshot(goodSnapshot()), true);
  equal(await s.writeState({ ...ST.INITIAL_FX_STORED_STATE, consecutiveFailures: 3 }), true);
  equal(await s.writeConsent({ version: 1, acceptedAt: NOW.toISOString() }), true);
  equal(await s.writePeriodicUpdate(true), true);
  deepEqual(JSON.parse(kv.data.get('fx_snapshot_v1')), goodSnapshot());
  equal(JSON.parse(kv.data.get('fx_state_v1')).consecutiveFailures, 3);
  equal(JSON.parse(kv.data.get('fx_settings_v1')).periodicUpdate, true);
  // 書いた値を読み直せる
  deepEqual(await s.readSettings(), { consent: { version: 1, acceptedAt: NOW.toISOString() }, periodicUpdate: true });
  equal((await s.readState()).consecutiveFailures, 3);
  // JSON にできない値（循環）でも投げない
  const circular = {};
  circular.self = circular;
  equal(await s.writeState(circular), false);
  // 保存先が文字列以外を返しても無い扱い
  const weird = ST.createFxStorage({ get: async () => 5, set: async () => undefined });
  equal(await weird.readSettings(), null);
  equal(await weird.readSnapshot(), null);
  void MOCK; void SNAP;
});
