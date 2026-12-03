/**
 * `lib/fx/fx-schedule-core.ts`（取得の契機の判定・設計書 §4-9・§4-10・INV-09）の検証。
 * 数値（1時間・60秒・12時間・失敗の間隔）は設計書の値をここに直接書いて固定する。
 */
import { deepEqual, doesNotThrow, equal, notEqual, throws } from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

register('../proplus/ts-resolve-hook.mjs', import.meta.url);
const S = await import('./fx-schedule-core.ts');

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const NOW = new Date('2026-12-03T12:00:00.000Z');
const ago = (ms) => new Date(NOW.getTime() - ms).toISOString();
const later = (ms) => new Date(NOW.getTime() + ms).toISOString();

const TIERS = ['free', 'pro', 'pro_plus'];
const TRIGGERS = ['create', 'manual', 'launch', 'foreground'];
const CONSENTED = { consent: { version: 1, acceptedAt: '2026-12-01T00:00:00.000Z' }, periodicUpdate: true };
const SETTINGS_LIST = [
  { name: 'consent+periodic', value: CONSENTED },
  { name: 'consent only', value: { ...CONSENTED, periodicUpdate: false } },
  { name: 'no consent', value: { consent: null, periodicUpdate: true } },
  { name: 'no consent, no periodic', value: { consent: null, periodicUpdate: false } },
  { name: 'undefined', value: undefined },
  { name: 'null', value: null },
  { name: 'empty object', value: {} },
  { name: 'consent version 0 (old)', value: { consent: { version: 0, acceptedAt: 'x' }, periodicUpdate: true } },
  { name: 'consent version string', value: { consent: { version: '1', acceptedAt: 'x' }, periodicUpdate: true } },
  { name: 'consent version NaN', value: { consent: { version: NaN, acceptedAt: 'x' }, periodicUpdate: true } },
  { name: 'consent is a string', value: { consent: 'yes', periodicUpdate: true } },
];
const STATES = [
  S.INITIAL_FX_STATE,
  { ...S.INITIAL_FX_STATE, lastSuccessAt: ago(100 * HOUR), lastAttemptAt: ago(100 * HOUR) },
  { ...S.INITIAL_FX_STATE, lastSuccessAt: ago(1 * MIN), lastAttemptAt: ago(1 * MIN) },
  { ...S.INITIAL_FX_STATE, consecutiveFailures: 3, lastAttemptAt: ago(100 * HOUR), nextAutoAttemptAt: later(HOUR) },
  undefined,
  null,
];
const SNAPSHOTS = [null, undefined, { receivedAt: ago(10 * HOUR) }, { receivedAt: ago(1 * MIN) }, { receivedAt: 'junk' }];

const ctx = (over = {}) => ({
  tier: 'pro_plus',
  settings: CONSENTED,
  state: { ...S.INITIAL_FX_STATE, lastSuccessAt: ago(13 * HOUR), lastAttemptAt: ago(13 * HOUR) },
  snapshot: { receivedAt: ago(13 * HOUR) },
  activeTripAuto: true,
  now: NOW,
  ...over,
});

// ---- INV-09：無料版・未同意は常に偽 ----------------------------------------------------------------------------------

test('INV-09：無料版は、全契機 × 全設定 × 全状態 × 全キャッシュ × 旅行の自動の有無で、必ず偽', () => {
  let n = 0;
  for (const trigger of TRIGGERS)
    for (const { value: settings } of SETTINGS_LIST)
      for (const state of STATES)
        for (const snapshot of SNAPSHOTS)
          for (const activeTripAuto of [true, false]) {
            equal(S.shouldFetch(trigger, ctx({ tier: 'free', settings, state, snapshot, activeTripAuto })), false);
            n++;
          }
  equal(n, 4 * SETTINGS_LIST.length * STATES.length * SNAPSHOTS.length * 2);
});

test('INV-09：同意なし（未選択・取り消し・版が古い・形が壊れている）は、全契機 × 全プラン × 全状態で必ず偽', () => {
  const noConsent = SETTINGS_LIST.filter(({ name }) => !name.startsWith('consent+') && name !== 'consent only');
  equal(noConsent.length, SETTINGS_LIST.length - 2);
  for (const trigger of TRIGGERS)
    for (const tier of [...TIERS, 'unknown', undefined])
      for (const { value: settings } of noConsent)
        for (const state of STATES)
          for (const snapshot of SNAPSHOTS)
            equal(S.shouldFetch(trigger, ctx({ tier, settings, state, snapshot })), false);
});

test('INV-10：契機の一覧に無いもの（換算・保存・OCR・表示・カメラ・未知の値）は、全部が揃っていても偽', () => {
  for (const trigger of ['convert', 'save', 'ocr', 'display', 'camera', 'render', '', undefined, null, 'CREATE', 'Manual', 0]) {
    equal(S.shouldFetch(trigger, ctx()), false, String(trigger));
    equal(S.shouldFetch(trigger, ctx({ snapshot: null, state: S.INITIAL_FX_STATE })), false, String(trigger));
  }
});

test('プランが分からない・未知の値は偽（権利を与えない）', () => {
  for (const tier of ['unknown', '', undefined, null, 'PRO', 'proplus'])
    for (const trigger of TRIGGERS) equal(S.shouldFetch(trigger, ctx({ tier })), false, `${String(tier)}/${trigger}`);
});

// ---- create ----------------------------------------------------------------------------------------------------------

test('create：Pro 以上・同意あり・キャッシュから1時間以上（ちょうど1時間は通す・未満は通さない）', () => {
  for (const tier of ['pro', 'pro_plus']) {
    equal(S.shouldFetch('create', ctx({ tier, snapshot: null })), true); // キャッシュなし
    equal(S.shouldFetch('create', ctx({ tier, snapshot: { receivedAt: ago(1 * HOUR) } })), true);
    equal(S.shouldFetch('create', ctx({ tier, snapshot: { receivedAt: ago(1 * HOUR - 1) } })), false);
    equal(S.shouldFetch('create', ctx({ tier, snapshot: { receivedAt: ago(1 * MIN) } })), false);
    equal(S.shouldFetch('create', ctx({ tier, snapshot: { receivedAt: ago(30 * 24 * HOUR) } })), true);
  }
});

test('create：失敗が続く間も、最後の試みから60秒は通信しない（manual と同じ最小の間隔。ちょうど60秒は通す）', () => {
  const old = { receivedAt: ago(2 * HOUR) }; // キャッシュは古いまま（失敗では書き換わらない）
  const state = (attemptAgo) => ({
    ...S.INITIAL_FX_STATE,
    consecutiveFailures: attemptAgo === null ? 0 : 5,
    lastAttemptAt: attemptAgo === null ? null : ago(attemptAgo),
  });
  for (const tier of ['pro', 'pro_plus']) {
    equal(S.shouldFetch('create', ctx({ tier, snapshot: old, state: state(null) })), true);
    equal(S.shouldFetch('create', ctx({ tier, snapshot: old, state: state(60 * 1000) })), true); // ちょうど60秒
    equal(S.shouldFetch('create', ctx({ tier, snapshot: old, state: state(60 * 1000 - 1) })), false);
    equal(S.shouldFetch('create', ctx({ tier, snapshot: old, state: state(1000) })), false);
    equal(S.shouldFetch('create', ctx({ tier, snapshot: null, state: state(1000) })), false); // キャッシュなしでも
    equal(S.shouldFetch('create', ctx({ tier, snapshot: null, state: state(60 * 1000) })), true);
  }
  // 失敗の直後の連続の create：失敗の状態を作った直後は偽、60秒後は真
  const failed = S.stateAfterFailure(S.INITIAL_FX_STATE, 'network', NOW);
  equal(S.shouldFetch('create', ctx({ tier: 'pro', snapshot: null, state: failed })), false);
  equal(S.shouldFetch('create', ctx({ tier: 'pro', snapshot: null, state: failed, now: new Date(NOW.getTime() + 60 * 1000) })), true);
  // 手動と同じ間隔：どちらも同じ境目
  for (const ms of [0, 1, 59999, 60000, 60001, 3600000]) {
    const st = { ...S.INITIAL_FX_STATE, lastAttemptAt: ago(ms) };
    equal(
      S.shouldFetch('create', ctx({ tier: 'pro', snapshot: null, state: st })),
      S.shouldFetch('manual', ctx({ tier: 'pro', snapshot: null, state: st })),
      `${ms}ms`,
    );
  }
});

test('create：定期更新の設定・旅行の自動・最後の成功・失敗の間隔には左右されない', () => {
  const base = { settings: { ...CONSENTED, periodicUpdate: false }, activeTripAuto: false, snapshot: null };
  equal(S.shouldFetch('create', ctx({ ...base, tier: 'pro' })), true);
  equal(
    S.shouldFetch('create', ctx({ ...base, tier: 'pro', state: { ...S.INITIAL_FX_STATE, lastSuccessAt: ago(1 * MIN), nextAutoAttemptAt: later(24 * HOUR) } })),
    true,
  );
});

// ---- manual ----------------------------------------------------------------------------------------------------------

test('manual：Pro 以上・同意あり・キャッシュから1時間以上・最後の試みから60秒以上', () => {
  const old = { receivedAt: ago(2 * HOUR) };
  const state = (attemptAgo) => ({ ...S.INITIAL_FX_STATE, lastAttemptAt: attemptAgo === null ? null : ago(attemptAgo) });
  for (const tier of ['pro', 'pro_plus']) {
    equal(S.shouldFetch('manual', ctx({ tier, snapshot: old, state: state(null) })), true);
    equal(S.shouldFetch('manual', ctx({ tier, snapshot: old, state: state(60 * 1000) })), true); // ちょうど60秒
    equal(S.shouldFetch('manual', ctx({ tier, snapshot: old, state: state(60 * 1000 - 1) })), false); // 連打
    equal(S.shouldFetch('manual', ctx({ tier, snapshot: old, state: state(1000) })), false);
    equal(S.shouldFetch('manual', ctx({ tier, snapshot: { receivedAt: ago(1 * HOUR - 1) }, state: state(null) })), false); // キャッシュが新しい
    equal(S.shouldFetch('manual', ctx({ tier, snapshot: { receivedAt: ago(1 * HOUR) }, state: state(null) })), true);
    equal(S.shouldFetch('manual', ctx({ tier, snapshot: null, state: state(null) })), true);
  }
});

test('manual：失敗の後の間隔（nextAutoAttemptAt）は手動に効かない（60秒の間隔だけ）', () => {
  const state = { ...S.INITIAL_FX_STATE, consecutiveFailures: 4, lastAttemptAt: ago(2 * MIN), nextAutoAttemptAt: later(20 * HOUR) };
  equal(S.shouldFetch('manual', ctx({ tier: 'pro', snapshot: { receivedAt: ago(5 * HOUR) }, state })), true);
});

// ---- launch / foreground -----------------------------------------------------------------------------------------------

test('launch・foreground：Pro+・同意あり・定期更新が on・使用中の旅行が自動・最後の成功から12時間以上・間隔を過ぎた', () => {
  for (const trigger of ['launch', 'foreground']) {
    equal(S.shouldFetch(trigger, ctx()), true);
    equal(S.shouldFetch(trigger, ctx({ tier: 'pro' })), false); // Pro は定期の更新なし
    equal(S.shouldFetch(trigger, ctx({ tier: 'free' })), false);
    equal(S.shouldFetch(trigger, ctx({ settings: { ...CONSENTED, periodicUpdate: false } })), false);
    equal(S.shouldFetch(trigger, ctx({ settings: { consent: CONSENTED.consent } })), false); // periodicUpdate が無い
    equal(S.shouldFetch(trigger, ctx({ activeTripAuto: false })), false); // 国内・手動・R3
    equal(S.shouldFetch(trigger, ctx({ activeTripAuto: undefined })), false);
  }
});

test('launch・foreground：最後の成功から12時間（ちょうどは通す・未満は通さない・成功が無ければ通す）', () => {
  const st = (successAgo) => ({ ...S.INITIAL_FX_STATE, lastSuccessAt: successAgo === null ? null : ago(successAgo) });
  for (const trigger of ['launch', 'foreground']) {
    equal(S.shouldFetch(trigger, ctx({ state: st(12 * HOUR) })), true);
    equal(S.shouldFetch(trigger, ctx({ state: st(12 * HOUR - 1) })), false);
    equal(S.shouldFetch(trigger, ctx({ state: st(1 * MIN) })), false);
    equal(S.shouldFetch(trigger, ctx({ state: st(null) })), true);
    equal(S.shouldFetch(trigger, ctx({ state: undefined })), true);
  }
});

test('launch・foreground：nextAutoAttemptAt を過ぎるまでは通さない（その時刻ちょうどは通す）', () => {
  const st = (next) => ({ ...S.INITIAL_FX_STATE, lastSuccessAt: ago(100 * HOUR), nextAutoAttemptAt: next });
  for (const trigger of ['launch', 'foreground']) {
    equal(S.shouldFetch(trigger, ctx({ state: st(later(1)) })), false);
    equal(S.shouldFetch(trigger, ctx({ state: st(later(HOUR)) })), false);
    equal(S.shouldFetch(trigger, ctx({ state: st(NOW.toISOString()) })), true);
    equal(S.shouldFetch(trigger, ctx({ state: st(ago(1)) })), true);
    equal(S.shouldFetch(trigger, ctx({ state: st(null) })), true);
  }
});

test('launch・foreground：キャッシュの新しさは見ない（最後の成功で決める）', () => {
  for (const trigger of ['launch', 'foreground']) {
    equal(S.shouldFetch(trigger, ctx({ snapshot: { receivedAt: ago(1 * MIN) }, state: { ...S.INITIAL_FX_STATE, lastSuccessAt: ago(13 * HOUR) } })), true);
  }
});

// ---- 端末の時計のずれ ------------------------------------------------------------------------------------------------

test('端末の時計が戻って、記録の時刻が未来になっていても、止まり続けない（失敗の間隔の最大 24 時間より先は無視）', () => {
  const st = (next) => ({ ...S.INITIAL_FX_STATE, lastSuccessAt: ago(100 * HOUR), nextAutoAttemptAt: next });
  equal(S.shouldFetch('launch', ctx({ state: st(later(24 * HOUR)) })), false); // 最大の間隔ちょうど：まだ待つ
  equal(S.shouldFetch('launch', ctx({ state: st(later(24 * HOUR + 1)) })), true); // それより先：時計のずれ
  equal(S.shouldFetch('create', ctx({ tier: 'pro', snapshot: { receivedAt: later(10 * 24 * HOUR) } })), true);
  equal(
    S.shouldFetch('manual', ctx({ tier: 'pro', snapshot: null, state: { ...S.INITIAL_FX_STATE, lastAttemptAt: later(10 * 24 * HOUR) } })),
    true,
  );
  equal(S.shouldFetch('launch', ctx({ state: { ...S.INITIAL_FX_STATE, lastSuccessAt: later(10 * 24 * HOUR) } })), true);
});

test('now が不正（Invalid Date）なら偽', () => {
  for (const trigger of TRIGGERS) equal(S.shouldFetch(trigger, ctx({ now: new Date(NaN) })), false);
});

test('shouldFetch は例外を投げない：ctx が null・now が Date でない・不正な Date は偽', () => {
  for (const trigger of [...TRIGGERS, 'convert', undefined]) {
    for (const badCtx of [null, undefined, 0, 'x', true]) {
      doesNotThrow(() => S.shouldFetch(trigger, badCtx));
      equal(S.shouldFetch(trigger, badCtx), false, `ctx=${String(badCtx)}`);
    }
    for (const now of [undefined, null, '2026-12-03T12:00:00.000Z', NOW.getTime(), {}, { getTime: () => NOW.getTime() }, new Date(NaN), new Date('x')]) {
      doesNotThrow(() => S.shouldFetch(trigger, ctx({ now })));
      equal(S.shouldFetch(trigger, ctx({ now })), false, `now=${String(now)}`);
    }
    // now が無いオブジェクト
    const { now: _now, ...noNow } = ctx();
    equal(S.shouldFetch(trigger, noNow), false);
  }
  // 正しい入力は今までどおり真になる（上の偽が全部の偽ではないことの確認）
  equal(S.shouldFetch('launch', ctx()), true);
});

// ---- 同意 ------------------------------------------------------------------------------------------------------------

test('同意：今の説明の版以上の時だけ有効（版を上げたら次の取得の前にまた同意を取る）', () => {
  equal(S.hasFxConsent(CONSENTED), true);
  equal(S.hasFxConsent({ consent: { version: 2, acceptedAt: 'x' }, periodicUpdate: false }), true);
  equal(S.hasFxConsent({ consent: { version: 0, acceptedAt: 'x' }, periodicUpdate: true }), false);
  equal(S.hasFxConsent({ consent: null, periodicUpdate: true }), false);
  equal(S.hasFxConsent(undefined), false);
  equal(S.hasFxConsent(null), false);
});

// ---- 失敗の間隔 ------------------------------------------------------------------------------------------------------

test('失敗の間隔：[1, 3, 6, 24] 時間・n 回目は [min(n−1, 3)]・n<1 は 1 回目と同じ', () => {
  deepEqual([1, 2, 3, 4, 5, 6, 100].map(S.failureBackoffHours), [1, 3, 6, 24, 24, 24, 24]);
  deepEqual([0, -1, NaN, 1.9].map(S.failureBackoffHours), [1, 1, 1, 1]);
});

test('失敗の後の状態：失敗の数を足し、nextAutoAttemptAt を 1・3・6・24 時間後にする（成功で 0 に戻る）', () => {
  let state = S.INITIAL_FX_STATE;
  const expectHours = [1, 3, 6, 24, 24];
  expectHours.forEach((h, i) => {
    state = S.stateAfterFailure(state, 'network', NOW);
    equal(state.consecutiveFailures, i + 1);
    equal(state.lastError, 'network');
    equal(state.lastAttemptAt, NOW.toISOString());
    equal(state.nextAutoAttemptAt, new Date(NOW.getTime() + h * HOUR).toISOString());
    equal(state.lastSuccessAt, null); // 失敗は最後の成功を変えない
  });
  const ok = S.stateAfterSuccess(state, NOW);
  deepEqual(ok, {
    lastAttemptAt: NOW.toISOString(),
    lastSuccessAt: NOW.toISOString(),
    lastError: null,
    consecutiveFailures: 0,
    nextAutoAttemptAt: null,
  });
});

test('失敗の後の自動の契機は、間隔を過ぎるまで通信しない（組み合わせ）', () => {
  const failed = S.stateAfterFailure({ ...S.INITIAL_FX_STATE, lastSuccessAt: ago(100 * HOUR) }, 'timeout', NOW);
  equal(S.shouldFetch('launch', ctx({ state: failed })), false);
  const afterOneHour = new Date(NOW.getTime() + HOUR);
  equal(S.shouldFetch('launch', ctx({ state: failed, now: afterOneHour })), true);
});

test('stateAfterFailure・stateAfterSuccess は不正な Date で例外を投げず、入力の状態をそのまま返す', () => {
  const state = { ...S.INITIAL_FX_STATE, lastSuccessAt: ago(2 * HOUR), consecutiveFailures: 2, lastError: 'http', nextAutoAttemptAt: later(HOUR) };
  const before = JSON.stringify(state);
  for (const bad of [new Date(NaN), new Date('x'), undefined, null, 'x', 123, {}]) {
    doesNotThrow(() => S.stateAfterFailure(state, 'network', bad), String(bad));
    doesNotThrow(() => S.stateAfterSuccess(state, bad), String(bad));
    equal(S.stateAfterFailure(state, 'network', bad), state, `failure now=${String(bad)}`); // 同じ入力をそのまま
    equal(S.stateAfterSuccess(state, bad), state, `success now=${String(bad)}`);
  }
  equal(JSON.stringify(state), before); // 入力は変わらない
  // 日付の範囲の端（足すと範囲を超えて ISO にできない）でも投げない
  const edge = new Date(8.64e15);
  doesNotThrow(() => S.stateAfterFailure(state, 'network', edge));
  equal(S.stateAfterFailure(state, 'network', edge), state);
  // 状態が無い（null・undefined）でも投げず、初期の状態として扱う
  doesNotThrow(() => S.stateAfterFailure(null, 'network', NOW));
  equal(S.stateAfterFailure(null, 'network', NOW).consecutiveFailures, 1);
  equal(S.stateAfterSuccess(undefined, NOW).lastSuccessAt, NOW.toISOString());
  equal(S.stateAfterFailure(undefined, 'network', new Date(NaN)), S.INITIAL_FX_STATE);
  // 正しい Date では今までどおり（上の「そのまま」が常にではないことの確認）
  notEqual(S.stateAfterFailure(state, 'network', NOW), state);
  equal(S.stateAfterFailure(state, 'network', NOW).consecutiveFailures, 3);
});

test('INITIAL_FX_STATE は凍結されている（書き換えようとすると投げる・値は変わらない）', () => {
  equal(Object.isFrozen(S.INITIAL_FX_STATE), true);
  const before = JSON.stringify(S.INITIAL_FX_STATE);
  throws(() => {
    S.INITIAL_FX_STATE.consecutiveFailures = 9;
  }, TypeError);
  throws(() => {
    S.INITIAL_FX_STATE.lastError = 'http';
  }, TypeError);
  throws(() => {
    delete S.INITIAL_FX_STATE.lastAttemptAt;
  }, TypeError);
  equal(JSON.stringify(S.INITIAL_FX_STATE), before);
  // 更新の関数は凍結された値を受け取って、新しいオブジェクトを返す（凍結されていない）
  const next = S.stateAfterFailure(S.INITIAL_FX_STATE, 'http', NOW);
  equal(Object.isFrozen(next), false);
  notEqual(next, S.INITIAL_FX_STATE);
});

test('INITIAL_FX_STATE は書き換えられた値を返さない（共有の状態を壊さない）', () => {
  const before = JSON.stringify(S.INITIAL_FX_STATE);
  S.stateAfterFailure(S.INITIAL_FX_STATE, 'http', NOW);
  S.stateAfterSuccess(S.INITIAL_FX_STATE, NOW);
  equal(JSON.stringify(S.INITIAL_FX_STATE), before);
});
