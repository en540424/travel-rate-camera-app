/**
 * W-10b2：W-10b の独立検品（`w10b-review.md`）の指摘の直しを固定する。W-10b の試験（`use-fx-trip-screen-w10b.test.mjs`）の続き。
 * 本物のソースを偽の React・偽の部品・偽の依存で動かす（`tools/test-helpers/screen-env-w10b.mjs`）。式を試験の中に写さず、描画の結果と呼び出しの記録で確かめる。
 *
 *  中-1  R3 の「手動のまま使う」は `switchTripToManual(今の manual_rate)` を1回呼ぶ（書けなければ文を出す）
 *  中-2  自動へ切り替えた後の「戻る」は何も書かない（`|| backOnly`・`handleSavePress` の `!backOnly`）
 *  中-3  保存済みの値が 8〜13日前（`needs_confirmation`）の「自動にする」は1回取り直す（失敗なら保存済みの値で確認を出す）。1〜7日前は取らない
 *  中-5  自動の旅行の「再取得」（rate-setup）：1回押して1回だけ通信・間隔の内側／同意なし／取得中は押せない・結果の文
 *  中-6  書き込みが失敗した道・確認のボタンの配線・出所の行の中身（検品の変異 N01〜N51 をそれぞれ止める）
 *  小    丸め・同じ tick の2度押し・同意が途中で無くなる・trip-edit の1行・使用中でない旅行の注・「0日前」・閉じた画面に文を出さない・
 *        L の変更だけが書けない時の文・`stored` の直列
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const { makeEnv, loadScreen, tripRow, autoTripRow, snapshot, CORES } = await import('../../tools/test-helpers/screen-env-w10b.mjs');
const { TCORE, CORE, CLOCK } = CORES;
const { FX_KEYS } = CORE;

const SRC = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
const SCREENS = { 'trip-edit': SRC('app/trip-edit.tsx'), 'rate-setup': SRC('app/rate-setup.tsx') };

const PLUS = { plan: 'pro_plus', sourceReady: true, consent: 'present', snapshot: snapshot() };

const HOUR = 3600e3;
const DAY = 86400e3;
const hoursAgo = (n) => new Date(Date.now() - n * HOUR).toISOString();
const daysAgo = (n) => new Date(Date.now() - n * DAY).toISOString();
const sleep = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const gate = () => {
  let release;
  const p = new Promise((r) => { release = r; });
  return { p, release };
};

/** USD 基準のスナップショットで、JPY のレートだけ差し替える */
const withJpy = (rate, over = {}) => {
  const s = snapshot(over);
  s.rates = { ...s.rates, JPY: { rate, date: s.rates.JPY.date } };
  return s;
};
const aged = (days, over = {}) => withJpy(150, { fetchedAt: daysAgo(days), receivedAt: daysAgo(days), ...over });

const STATE_STUB = { lastAttemptAt: null, lastSuccessAt: null, lastError: null, consecutiveFailures: 0, nextAutoAttemptAt: null, tripUpdateFailure: null };
const fetchedResult = (over = {}) => ({
  status: 'fetched', snapshot: snapshot(), snapshotSaved: true, snapshotOutdated: false, state: STATE_STUB, stateSaved: true,
  tripUpdate: { kind: 'applied', tripId: 1 }, updatedTripIds: [1], ...over,
});
const NOT_DUE = { status: 'skipped', reason: 'not_due' };

const pendingFor = (tripId, over = {}) => ({
  kind: 'confirm', tripId, reason: 'surge', previousRate: 150, guideRate: null,
  value: { rate: 170, local: 'USD', home: 'JPY', date: '2026-12-03', provider: 'frankfurter', fetchedAt: new Date().toISOString() }, ...over,
});

async function open(name, scn, options) {
  const env = await makeEnv({ ...scn, screen: name });
  const s = await loadScreen(SCREENS[name], env, `${name}.tsx`, options);
  s.render();
  await s.settle();
  return { env, s };
}
const labels = (s) => s.ui().pressables.map((p) => p.label);
const L = (env, key, params) => env.t(key, params);
const find = (s, text) => s.ui().pressables.find((p) => p.label.includes(text));
const shown = (s, text) => JSON.stringify(s.snapshot()).includes(JSON.stringify(text).slice(1, -1));

/** 例外が外へ漏れない（unhandledRejection が出ない）ことを確かめながら動かす */
async function noUnhandled(fn) {
  const seen = [];
  const on = (e) => seen.push(e);
  process.on('unhandledRejection', on);
  try {
    await fn();
    await sleep(20);
  } finally {
    process.off('unhandledRejection', on);
  }
  deepEqual(seen.map(String), [], 'unhandledRejection が出ていない');
}

/** hook を直に呼ぶための小さな部品（画面を経由せず、`prepareSwitchToAuto` などを呼ぶ） */
const PROBE = `
import { useFxTripScreen } from '@/hooks/use-fx-trip-screen';
import { useTrips } from '@/hooks/use-trips';
export const box = { current: null };
export default function Probe() {
  const { activeTrip, switchTripToAuto, switchTripToManual, changeAutoTripLocalCurrency } = useTrips();
  box.current = useFxTripScreen({
    trip: activeTrip ?? null,
    activeTripId: activeTrip?.id ?? null,
    manualRate: activeTrip?.manual_rate,
    ops: { switchTripToAuto, switchTripToManual, changeAutoTripLocalCurrency },
  });
  return null;
}
`;
async function probe(scn, prepare) {
  const env = await makeEnv({ ...scn, screen: 'rate-setup' });
  if (prepare) prepare(env);
  const s = await loadScreen(PROBE, env, 'probe.tsx');
  s.render();
  await s.settle();
  return { env, s, fxs: () => s.mod.box.current };
}

/* ───────────── 中-1：R3 の「手動のまま使う」（N36） ───────────── */

test('中-1 R3「手動のまま使う」：押すと switchTripToManual(今の manual_rate) を1回だけ呼ぶ（画面が値を渡す・hook は読まない）。成功なら文は出さない', async () => {
  const { env, s } = await open('rate-setup', { ...PLUS, trip: autoTripRow({ manual_rate: 137.5 }) });
  await s.type(0, '999');
  await s.press(L(env, 'fx.mixed.keepManual'));
  deepEqual(env.log.switchToManual, [{ id: 1, rate: 137.5 }], '欄に入れかけの値でなく、今の manual_rate');
  deepEqual(env.log.alerts, []);
  deepEqual(env.log.switchToAuto, []);
  deepEqual(env.log.editTrip, [], 'editTrip の manual_rate は使わない（自動の行では拒まれる）');
  s.unmount();
});

test('中-1 R3「手動のまま使う」：書けなかった（false）・投げた時は「保存できませんでした」の題で、書けなかった文を出す。unhandledRejection は出ない', async () => {
  const failed = CORE.describeEditOutcome({ ok: false, reason: 'not_applied' });
  ok(failed.noticeKey !== null && failed.failure === true);
  {
    const { env, s } = await open('rate-setup', { ...PLUS, trip: autoTripRow({ manual_rate: 150 }), trips: { switchToManual: false } });
    await s.press(L(env, 'fx.mixed.keepManual'));
    equal(env.log.switchToManual.length, 1);
    equal(env.log.alerts.length, 1);
    equal(env.log.alerts[0].title, L(env, 'trip.alert.saveFailed.title'));
    ok((env.log.alerts[0].message ?? '').includes(L(env, failed.noticeKey)));
    s.unmount();
  }
  await noUnhandled(async () => {
    const env = await makeEnv({ ...PLUS, trip: autoTripRow({ manual_rate: 150 }), screen: 'rate-setup' });
    env.tripOps.switchTripToManual = async () => { throw new Error('boom'); };
    const s = await loadScreen(SCREENS['rate-setup'], env, 'rate-setup.tsx');
    s.render();
    await s.settle();
    await s.press(L(env, 'fx.mixed.keepManual'));
    equal(env.log.alerts.length, 1);
    equal(env.log.alerts[0].title, L(env, 'trip.alert.saveFailed.title'));
    s.unmount();
  });
});

test('中-1 R3「自動に戻す」：押すと切り替えの確認が出て、「自動にする」で switchTripToAuto へ渡る（N37）。前に入力したレートの行が出る', async () => {
  const { env, s } = await open('rate-setup', { ...PLUS, trip: autoTripRow({ manual_rate: 150 }) });
  await s.press(L(env, 'fx.mixed.backToAuto'));
  ok(env.state.lastAlert, '確認が出る');
  ok(env.state.lastAlert.message.includes(L(env, 'fx.switch.toAutoConfirm', { local: 'USD', rate: 150, home: 'JPY' })), '前に入力したレートは使わなくなる、の行');
  await s.alertPress(1);
  equal(env.log.switchToAuto.length, 1);
  equal(env.log.switchToAuto[0].value.rate, 150);
  s.unmount();
});

/* ───────────── 中-2：自動へ切り替えた後の「戻る」は何も書かない（N35・U2） ───────────── */

/** 手動の旅行で「自動にする」まで進め、使用中の旅行が自動の行に変わった状態にする（偽の `switchTripToAuto` は記録だけなので、試験が状態を差し替える） */
async function switchedToAuto(scn, typed) {
  const { env, s } = await open('rate-setup', scn);
  if (typed !== undefined) await s.type(0, typed);
  await s.press(L(env, 'fx.switch.toAutoButton'));
  await s.alertPress(1);
  equal(env.log.switchToAuto.length, 1, '自動へ切り替えた');
  env.state.activeTrip = autoTripRow();
  s.render();
  await s.settle();
  return { env, s };
}

test('中-2 手動 →「自動にする」→「戻る」：saveRate・switchTripToManual・editTrip を呼ばない（欄に残った手入力の値で自動の切り替えを上書きしない）。戻るだけ', async () => {
  const { env, s } = await switchedToAuto({ ...PLUS });
  const last = s.ui().pressables.at(-1);
  ok(last.label.includes(L(env, 'common.back')), `下のボタンは「戻る」: ${last.label}`);
  await s.press(s.ui().pressables.length - 1);
  deepEqual(env.log.saveRate, [], 'saveRate を呼ばない');
  deepEqual(env.log.switchToManual, [], 'switchTripToManual を呼ばない');
  deepEqual(env.log.editTrip, []);
  deepEqual(env.log.router, ['back']);
  s.unmount();
});

test('中-2（U2）公開フラグが真でも、手入力の欄が無い間の「戻る」は桁違いの確認を出さない（handleSavePress が backOnly を見る）。確認なしで戻るだけ', async () => {
  const env = await makeEnv({ ...PLUS, screen: 'rate-setup' });
  env.modules['@/config/feature-flags'] = { ...env.modules['@/config/feature-flags'], DEV_MULTILINGUAL_PREVIEW: true };
  const s = await loadScreen(SCREENS['rate-setup'], env, 'rate-setup.tsx');
  s.render();
  await s.settle();
  // 手動の旅行：桁違いの値（目安の100倍以上）を入れると、保存の前に確認が出る（旗が真の時の今の動き）
  await s.type(0, '150000');
  await s.press(s.ui().pressables.length - 1);
  equal(env.log.alerts.at(-1)?.title, L(env, 'rateCheck.title'), '手動の旅行では確認が出る（旗が効いている）');
  env.log.alerts.length = 0;
  env.state.lastAlert = null;
  // 欄に 150000 が残ったまま「自動にする」→ 自動の旅行へ
  await s.press(L(env, 'fx.switch.toAutoButton'));
  await s.alertPress(1);
  env.state.activeTrip = autoTripRow();
  s.render();
  await s.settle();
  env.log.alerts.length = 0;
  await s.press(s.ui().pressables.length - 1);
  deepEqual(env.log.alerts, [], '確認は出ない');
  deepEqual(env.log.saveRate, []);
  deepEqual(env.log.switchToManual, []);
  deepEqual(env.log.router, ['back']);
  s.unmount();
});

test('中-2 自動の旅行で「手動に切り替える」→ 入力 → 保存は switchTripToManual（今までどおり）。入力した値を渡す', async () => {
  const { env, s } = await open('rate-setup', { ...PLUS, trip: autoTripRow() });
  await s.press(L(env, 'fx.switch.toManualButton'));
  await s.type(0, '151');
  await s.press(s.ui().pressables.length - 1);
  deepEqual(env.log.switchToManual, [{ id: 1, rate: 151 }]);
  deepEqual(env.log.router, ['back']);
  s.unmount();
});

/* ───────────── 中-3：古い保存済みの値で「自動にする」（U3） ───────────── */

test('中-3 保存済みの値が 8〜13日前（needs_confirmation）：手動の取得を1回して、取れたら新しい値で確認を出す（switchTripToAuto へも新しい値が渡る）', async () => {
  const { env, s } = await open('rate-setup', { ...PLUS, snapshot: aged(10) });
  env.scn.refreshResult = (trigger) => {
    if (trigger !== 'manual') return NOT_DUE;
    env.scn.snapshot = withJpy(151);
    return fetchedResult({ tripUpdate: { kind: 'skipped', reason: 'not_auto', tripId: 1 }, updatedTripIds: [] });
  };
  await s.press(L(env, 'fx.switch.toAutoButton'));
  equal(env.log.refresh.filter((r) => r === 'manual').length, 1, '手動の取得は1回');
  const a = env.state.lastAlert;
  ok(a.message.includes(L(env, 'fx.switch.toAutoValue', { local: 'USD', rate: 151, home: 'JPY', date: '2026-12-03' })), `新しい値: ${a.message}`);
  ok(!a.message.includes(L(env, 'fx.switch.toAutoValue', { local: 'USD', rate: 150, home: 'JPY', date: '2026-12-03' })), '古い値は出さない');
  await s.alertPress(1);
  equal(env.log.switchToAuto[0].value.rate, 151);
  s.unmount();
});

test('中-3 8〜13日前の値で取得が失敗しても、保存済みの値で今までどおり確認を出す（失敗の文は出さない）。確認の後は保存済みの値へ切り替わる', async () => {
  for (const result of [{ status: 'failed', error: 'network', state: STATE_STUB, stateSaved: true }, { status: 'error' }]) {
    const { env, s } = await open('rate-setup', { ...PLUS, snapshot: aged(10), refreshResult: (t) => (t === 'manual' ? result : NOT_DUE) });
    await s.press(L(env, 'fx.switch.toAutoButton'));
    equal(env.log.refresh.filter((r) => r === 'manual').length, 1, `${result.status}：手動の取得は1回`);
    equal(env.log.alerts.length, 1);
    const a = env.log.alerts[0];
    ok(a.title !== L(env, 'trip.alert.saveFailed.title'), '失敗の題は付けない');
    ok(a.message.includes(L(env, 'fx.switch.toAutoValue', { local: 'USD', rate: 150, home: 'JPY', date: '2026-12-03' })), '保存済みの値で確認');
    await s.alertPress(1);
    equal(env.log.switchToAuto.length, 1);
    equal(env.log.switchToAuto[0].value.rate, 150);
    s.unmount();
  }
});

test('中-3 取得の最中に同意が無くなっていた（skipped/consent）：「同意が要る」の文だけ出す。保存済みの値でも切り替えない', async () => {
  const { env, s } = await open('rate-setup', { ...PLUS, snapshot: aged(10), refreshResult: (t) => (t === 'manual' ? { status: 'skipped', reason: 'consent' } : NOT_DUE) });
  await s.press(L(env, 'fx.switch.toAutoButton'));
  equal(env.log.alerts.length, 1);
  equal(env.log.alerts[0].title, L(env, 'fx.switch.needsConsent'));
  deepEqual(env.log.switchToAuto, []);
  s.unmount();
});

test('中-3 1〜7日前（stale）の保存済みの値は取得しない（通信なし）。14日超は今までどおり取得する。最新も取得しない', async () => {
  for (const [days, fetches] of [[0, 0], [3, 0], [6, 0], [10, 1], [13, 1], [15, 1]]) {
    const { env, s } = await open('rate-setup', { ...PLUS, snapshot: aged(days) });
    await s.press(L(env, 'fx.switch.toAutoButton'));
    equal(env.log.refresh.filter((r) => r === 'manual').length, fetches, `${days}日前`);
    s.unmount();
  }
});

test('中-3 核：needsFetchForSwitch は値なし・使えない・8〜13日前だけ真。keepsStoredValueOnFetchFailure は取得の前に使える値があった時だけ真', () => {
  const val = { rate: 150, local: 'USD', home: 'JPY', date: '2026-12-03', provider: 'frankfurter', fetchedAt: hoursAgo(1) };
  const ok1 = (staleness) => ({ status: 'ok', value: val, staleness });
  equal(TCORE.needsFetchForSwitch(null), true);
  equal(TCORE.needsFetchForSwitch({ status: 'unusable' }), true);
  equal(TCORE.needsFetchForSwitch({ status: 'no_pair' }), false);
  equal(TCORE.needsFetchForSwitch(ok1('fresh')), false);
  equal(TCORE.needsFetchForSwitch(ok1('stale')), false);
  equal(TCORE.needsFetchForSwitch(ok1('needs_confirmation')), true);
  equal(TCORE.needsFetchForSwitch({ status: 'confirm', value: val, guideRate: 150, staleness: 'needs_confirmation' }), true);
  equal(TCORE.needsFetchForSwitch({ status: 'confirm', value: val, guideRate: 150, staleness: 'fresh' }), false);
  equal(TCORE.keepsStoredValueOnFetchFailure(null), false);
  equal(TCORE.keepsStoredValueOnFetchFailure({ status: 'unusable' }), false);
  equal(TCORE.keepsStoredValueOnFetchFailure({ status: 'no_pair' }), false);
  equal(TCORE.keepsStoredValueOnFetchFailure(ok1('needs_confirmation')), true);
  equal(TCORE.keepsStoredValueOnFetchFailure({ status: 'confirm', value: val, guideRate: 150, staleness: 'needs_confirmation' }), true);
});

/* ───────────── 検品の変異（N02〜N06・N17・N19・N05・N04・小-3・小-4）：「自動にする」の準備 ───────────── */

test('N02・N03・N17 同意が無い・入口が出せない間に hook の操作を直に呼んでも、取得も書き込みもしない。同意が無い時は理由の文（fx.switch.needsConsent）を返す', async () => {
  {
    const { env, fxs } = await probe({ ...PLUS, consent: 'absent', snapshot: null });
    const r = await fxs().prepareSwitchToAuto();
    deepEqual(r, { kind: 'blocked', notice: { key: 'fx.switch.needsConsent' } });
    deepEqual(env.log.refresh.filter((x) => x === 'manual'), [], '取得しない');
  }
  {
    // 確認待ちがある状態で：入口が出せない間は、確認の決めを actions へ渡さない（待ちを消さない・書かない：検品 W16・N17）
    const { env, fxs } = await probe({ ...PLUS, plan: 'free', snapshot: null, pending: pendingFor(1) });
    equal(fxs().enabled, false);
    const r = await fxs().prepareSwitchToAuto();
    equal(r.kind, 'blocked');
    deepEqual(env.log.refresh, []);
    equal(env.log.kvReads + env.log.kvWrites, 0, '置き場を読まない');
    await fxs().decideConfirm('use');
    equal(env.log.confirmWrites.length, 0, '確認の「使う」も何もしない');
    equal(env.log.clearPending, 0, '確認待ちを消さない（hook の入口の可否の確認を外すと、actions が待ちを先に消す）');
    await fxs().decideConfirm('keep');
    equal(env.log.clearPending, 0, '「そのまま使う」も待ちを消さない');
    ok(env.state.pendingSurge !== null, '確認待ちが残っている');
    await fxs().refetch();
    deepEqual(env.log.refresh, [], '再取得も何もしない');
    await fxs().confirmSwitchToAuto({ rate: 150, local: 'USD', home: 'JPY', date: '2026-12-03', provider: 'frankfurter', fetchedAt: hoursAgo(1) });
    await fxs().switchToManual(150);
    deepEqual(env.log.switchToAuto, []);
    deepEqual(env.log.switchToManual, []);
  }
});

test('小-3 同じ tick の2度押し：準備は1回だけ進む（2回目は何もしない）。取得は1回・Alert は1枚', async () => {
  const { env, fxs } = await probe({ ...PLUS, snapshot: null });
  const g = gate();
  env.scn.refreshResult = async (t) => {
    if (t !== 'manual') return NOT_DUE;
    await g.p;
    env.scn.snapshot = snapshot();
    return fetchedResult({ tripUpdate: { kind: 'skipped', reason: 'not_auto', tripId: 1 }, updatedTripIds: [] });
  };
  const first = fxs().prepareSwitchToAuto();
  const second = fxs().prepareSwitchToAuto();
  await sleep(10);
  g.release();
  const [a, b] = await Promise.all([first, second]);
  equal(a.kind, 'confirm');
  deepEqual(b, { kind: 'blocked', notice: null });
  equal(env.log.refresh.filter((x) => x === 'manual').length, 1);
});

test('N04 「自動にする」の準備の間は押せない（disabled）。準備が終われば押せる。画面で2度押しても取得は1回・Alert は1枚', async () => {
  const { env, s } = await open('rate-setup', { ...PLUS, snapshot: null });
  const g = gate();
  env.scn.refreshResult = async (t) => {
    if (t !== 'manual') return NOT_DUE;
    await g.p;
    env.scn.snapshot = snapshot();
    return fetchedResult({ tripUpdate: { kind: 'skipped', reason: 'not_auto', tripId: 1 }, updatedTripIds: [] });
  };
  const label = L(env, 'fx.switch.toAutoButton');
  const btn = () => find(s, label);
  btn().props.onPress();
  btn().props.onPress();
  s.render();
  equal(btn().props.disabled, true, '準備の間は押せない');
  await sleep(10);
  g.release();
  await s.settle();
  equal(env.log.refresh.filter((r) => r === 'manual').length, 1);
  equal(env.log.alerts.length, 1);
  equal(btn().props.disabled, false, '終われば押せる');
  await s.press(label);
  equal(env.log.alerts.length, 2, '終わった後はもう一度押せる（再入の印を残さない）');
  equal(env.log.refresh.filter((r) => r === 'manual').length, 1, '保存済みの値ができたので、取得は増えない');
  s.unmount();
});

test('N05・小-4 画面を開いた後に同意が無くなった：押すと「同意が要る」の文を出す（確認へ進まない・取得しない・書かない）', async () => {
  const { env, s } = await open('rate-setup', { ...PLUS });
  equal(find(s, L(env, 'fx.switch.toAutoButton')).props.disabled, false, '開いた時は押せる');
  env.scn.consent = 'absent';
  await s.press(L(env, 'fx.switch.toAutoButton'));
  equal(env.log.alerts.length, 1);
  equal(env.log.alerts[0].title, L(env, 'fx.switch.needsConsent'));
  // 行き止まりにしない（W-10c・必須 11）：閉じる＋「同意の画面へ」の2つ。確認（キャンセル／自動にする）ではない
  deepEqual(env.log.alerts[0].buttons, [env.t('common.ok'), L(env, 'fx.consent.open')]);
  deepEqual(env.log.refresh.filter((r) => r === 'manual'), []);
  deepEqual(env.log.switchToAuto, []);
  deepEqual(env.log.router, [], '押すまでは動かない');
  await s.alertPress(1);
  deepEqual(env.log.router, [['push', '/fx-consent']], '「同意の画面へ」で同意の画面へ進む');
  deepEqual(env.log.consentWrites, [], '同意は書かない（同意を書くのは同意の画面の「同意する」だけ）');
  s.unmount();
});

test('N06 保存済みの値が無い時：手動の取得の後に読み直した値で確認を出し、その値が switchTripToAuto へ渡る', async () => {
  const { env, s } = await open('rate-setup', { ...PLUS, snapshot: null });
  env.scn.refreshResult = (t) => {
    if (t !== 'manual') return NOT_DUE;
    env.scn.snapshot = withJpy(152);
    return fetchedResult({ tripUpdate: { kind: 'skipped', reason: 'not_auto', tripId: 1 }, updatedTripIds: [] });
  };
  await s.press(L(env, 'fx.switch.toAutoButton'));
  ok(env.state.lastAlert.message.includes(L(env, 'fx.switch.toAutoValue', { local: 'USD', rate: 152, home: 'JPY', date: '2026-12-03' })));
  await s.alertPress(1);
  equal(env.log.switchToAuto[0].value.rate, 152);
  s.unmount();
});

test('N19 describeSwitchEntry：準備の間（busy）は押せない（enabled が偽）。同意が無い時も押せない。読み終えて同意があれば押せる', () => {
  const base = { enabled: true, loaded: true, busy: false, trip: tripRow(), plan: 'pro_plus', consent: 'present', device: 'ios', manualRate: 150 };
  equal(TCORE.describeSwitchEntry(base).enabled, true);
  equal(TCORE.describeSwitchEntry({ ...base, busy: true }).enabled, false);
  equal(TCORE.describeSwitchEntry({ ...base, busy: true }).shown, true, '見せたまま押せなくする');
  equal(TCORE.describeSwitchEntry({ ...base, consent: 'none' }).enabled, false);
  deepEqual(TCORE.describeSwitchEntry({ ...base, consent: 'none' }).reason, { key: 'fx.switch.needsConsent' });
});

test('N01 旅行 A → B を素早く替えても、A の遅い読みの結果が B の同意の表示を上書きしない', async () => {
  const env = await makeEnv({ ...PLUS, screen: 'rate-setup' });
  const g = gate();
  let calls = 0;
  env.storage.readConsentStatus = async () => {
    calls += 1;
    if (calls === 1) {
      await g.p;
      return 'absent';
    }
    return 'present';
  };
  const s = await loadScreen(SCREENS['rate-setup'], env, 'rate-setup.tsx');
  s.render();
  await s.settle();
  equal(calls, 1, 'A の読みが遅れている');
  env.state.activeTrip = tripRow({ id: 2, name: '台湾', base_currency: 'TWD' });
  s.render();
  await s.settle();
  equal(calls, 2, 'B の読み');
  g.release();
  await s.settle();
  const btn = find(s, L(env, 'fx.switch.toAutoButton'));
  ok(btn, '出ている');
  equal(btn.props.disabled, false, 'B の同意（あり）のまま（A の遅い「なし」で上書きされない）');
  s.unmount();
});

test('N14 確認の決めの最中にプランが Free へ下がった：決めの後の stored を呼ばない（最新の actions を見る）', async () => {
  const env = await makeEnv({ ...PLUS, trip: autoTripRow(), pending: pendingFor(1), screen: 'rate-setup', trips: { confirm: false } });
  const real = env.actions;
  const dropped = { ...real, canShowFxUi: () => false };
  let current = real;
  env.modules['@/hooks/use-fx-actions'] = { useFxActions: () => current };
  const s = await loadScreen(SCREENS['rate-setup'], env, 'rate-setup.tsx');
  const decide = real.decideConfirm;
  real.decideConfirm = async (d) => {
    const r = await decide(d);
    current = dropped;
    s.render();
    return r;
  };
  s.render();
  await s.settle();
  deepEqual(env.log.refresh, ['stored']);
  await s.press(L(env, 'fx.confirm.useNew'));
  equal(env.log.confirmWrites.length, 1);
  deepEqual(env.log.refresh, ['stored'], 'Free に下がった後は stored を呼ばない');
  s.unmount();
});

test('N15 refresh が差し替わった後は、新しい refresh を呼ぶ（描画のたびに最新へ）', async () => {
  const env = await makeEnv({ ...PLUS, trip: autoTripRow() });
  let gen = 0;
  const calls = [];
  env.modules['@/hooks/use-fx'] = {
    useFx: () => {
      gen += 1;
      const mine = gen;
      return { tier: 'pro_plus', refresh: async (t) => { calls.push([t, mine]); return NOT_DUE; } };
    },
  };
  const s = await loadScreen(PROBE, env, 'probe.tsx');
  s.render();
  await s.settle();
  s.render();
  s.render();
  const latest = gen;
  await s.mod.box.current.refreshStored();
  equal(calls.at(-1)[0], 'stored');
  equal(calls.at(-1)[1], latest, '最新の描画の refresh');
});

test('小-13 通信しない反映（stored）は直列：動いている間に次を頼んでも、前が終わってから始める（サービスの合流で取りこぼさない）', async () => {
  const g = gate();
  const events = [];
  const { env, fxs } = await probe({ ...PLUS, trip: autoTripRow() }, (e) => {
    e.modules['@/hooks/use-fx'] = {
      useFx: () => ({
        tier: 'pro_plus',
        refresh: async (t) => {
          events.push(`start:${t}`);
          if (events.length === 1) await g.p;
          events.push(`end:${t}`);
          return NOT_DUE;
        },
      }),
    };
  });
  deepEqual(events, ['start:stored'], '最初の1つが動いている（待っている）');
  const second = fxs().refreshStored();
  await sleep(20);
  deepEqual(events, ['start:stored'], '2つ目は前が終わるまで始めない');
  g.release();
  await second;
  deepEqual(events, ['start:stored', 'end:stored', 'start:stored', 'end:stored']);
  void env;
});

test('小-13 サービスの runFxStored は動いている間の2回目を同じ実行へ合流させる（hook が直列にする理由）。終わった後は新しい実行', async () => {
  const kit = await import('../lib/fx/fx-w09-kit.test.mjs');
  const { SVC, newV8, memoryKv, settingsJson, makeDeps, fakeFetch } = kit;
  const db = await newV8();
  const kv = memoryKv({ fx_settings_v1: settingsJson() });
  const base = makeDeps({ db, kv, fetch: fakeFetch() });
  const g = gate();
  const deps = { ...base, storage: { ...base.storage, readSettingsChecked: async () => { await g.p; return base.storage.readSettingsChecked(); } } };
  const p1 = SVC.runFxStored(deps, { tier: 'pro_plus' });
  const p2 = SVC.runFxStored(deps, { tier: 'pro_plus' });
  ok(p1 === p2, '動いている間の2回目は同じ実行を待つ（合流）');
  g.release();
  await p1;
  const p3 = SVC.runFxStored({ ...deps, storage: base.storage }, { tier: 'pro_plus' });
  ok(p3 !== p1, '終わった後は新しい実行');
  await p3;
});

/* ───────────── 書き込みが失敗した道（N07〜N11・N41・N50）・確認のボタンの配線（N39・N40） ───────────── */

test('N07 「自動にする」の確認 → switchTripToAuto が false：書けなかった文を「保存できませんでした」の題で出す', async () => {
  const failed = CORE.describeEditOutcome({ ok: false, reason: 'not_applied' });
  const { env, s } = await open('rate-setup', { ...PLUS, trips: { switchToAuto: false } });
  await s.press(L(env, 'fx.switch.toAutoButton'));
  env.log.alerts.length = 0;
  await s.alertPress(1);
  equal(env.log.switchToAuto.length, 1);
  equal(env.log.alerts.length, 1);
  equal(env.log.alerts[0].title, L(env, 'trip.alert.saveFailed.title'));
  ok((env.log.alerts[0].message ?? '').includes(L(env, failed.noticeKey)));
  s.unmount();
});

test('N08 「自動にする」の確認 → switchTripToAuto が投げる：書けなかった文を出す・unhandledRejection は出ない', async () => {
  await noUnhandled(async () => {
    const env = await makeEnv({ ...PLUS, screen: 'rate-setup' });
    env.tripOps.switchTripToAuto = async () => { throw new Error('boom'); };
    const s = await loadScreen(SCREENS['rate-setup'], env, 'rate-setup.tsx');
    s.render();
    await s.settle();
    await s.press(L(env, 'fx.switch.toAutoButton'));
    env.log.alerts.length = 0;
    await s.alertPress(1);
    equal(env.log.alerts.length, 1);
    equal(env.log.alerts[0].title, L(env, 'trip.alert.saveFailed.title'));
    s.unmount();
  });
});

test('N11・N41 自動の旅行の保存で switchTripToManual が false：文を出して閉じない（戻らない・成功の触覚も出さない）。投げても同じ', async () => {
  for (const mode of ['false', 'throw']) {
    const env = await makeEnv({ ...PLUS, trip: autoTripRow(), screen: 'rate-setup', trips: { switchToManual: false } });
    if (mode === 'throw') env.tripOps.switchTripToManual = async () => { throw new Error('boom'); };
    const s = await loadScreen(SCREENS['rate-setup'], env, 'rate-setup.tsx');
    s.render();
    await s.settle();
    await s.press(L(env, 'fx.switch.toManualButton'));
    await s.type(0, '152.5');
    await s.press(s.ui().pressables.length - 1);
    equal(env.log.alerts.length, 1, mode);
    equal(env.log.alerts[0].title, L(env, 'trip.alert.saveFailed.title'), mode);
    ok(!env.log.router.includes('back'), `${mode}：閉じない`);
    equal(env.log.haptics, 0, `${mode}：成功の触覚を出さない`);
    s.unmount();
  }
});

test('N39 確認の「今のまま」は decideConfirm(keep)：旅行へ書かず（confirmTripAutoRate 0回）、確認待ちを消す。「使う」は書く（1回）', async () => {
  {
    const { env, s } = await open('rate-setup', { ...PLUS, trip: autoTripRow(), pending: pendingFor(1) });
    await s.press(L(env, 'fx.confirm.keep'));
    equal(env.log.confirmWrites.length, 0, '書かない');
    equal(env.log.clearPending, 1);
    equal(env.state.pendingSurge, null);
    s.unmount();
  }
  {
    const { env, s } = await open('rate-setup', { ...PLUS, trip: autoTripRow(), pending: pendingFor(1) });
    await s.press(L(env, 'fx.confirm.useNew'));
    equal(env.log.confirmWrites.length, 1);
    s.unmount();
  }
});

test('N40 確認の文には新しい値（previous でない）を出す。急変は前の値でなく取得した値、レートは表示用に丸める（書く値は丸めない）', async () => {
  const { env, s } = await open('rate-setup', { ...PLUS, trip: autoTripRow(), pending: pendingFor(1, { value: { rate: 152.37894736842105, local: 'USD', home: 'JPY', date: '2026-12-03', provider: 'frankfurter', fetchedAt: new Date().toISOString() } }) });
  ok(shown(s, L(env, 'fx.confirm.surge', { local: 'USD', rate: 152.38, home: 'JPY' })), '新しい値（丸めた）が出る');
  ok(!JSON.stringify(s.snapshot()).includes('152.378947'), '丸める前の桁は出さない');
  ok(!shown(s, L(env, 'fx.confirm.surge', { local: 'USD', rate: 150, home: 'JPY' })), '前の値は出さない');
  await s.press(L(env, 'fx.confirm.useNew'));
  equal(env.log.confirmWrites[0].value.rate, 152.37894736842105, '書く値は丸めない');
  s.unmount();
});

test('N09・N50 trip-edit：自動の旅行の L の変更が書けない（false）時は、実態の文（名前などは保存済み・通貨だけ変えられなかった）を出して閉じない・切り替えもしない・stored も呼ばない。投げても同じ', async () => {
  for (const mode of ['false', 'throw']) {
    const env = await makeEnv({ ...PLUS, trip: autoTripRow({ is_active: 0 }), activeTripId: 99, screen: 'trip-edit', trips: { changeLocal: false } });
    env.state.activeTrip = tripRow({ id: 99, name: '別の旅行' });
    if (mode === 'throw') env.tripOps.changeAutoTripLocalCurrency = async () => { throw new Error('boom'); };
    const s = await loadScreen(SCREENS['trip-edit'], env, 'trip-edit.tsx');
    s.render();
    await s.settle();
    await s.press('アクティブな旅行にする');
    await s.press('EUR');
    await s.type(0, '別の名前');
    await s.press('変更を保存');
    if (env.state.lastAlert?.buttons?.length === 2) await s.alertPress(1);
    equal(env.log.editTrip.length, 1, `${mode}：名前などは保存済み`);
    equal(env.log.changeLocal.length, mode === 'false' ? 1 : 0, mode);
    const last = env.log.alerts.at(-1);
    equal(last.title, L(env, 'fx.edit.localNotApplied'), `${mode}：通貨だけ変えられなかった文（「保存できませんでした」と言い切らない）`);
    ok(!env.log.router.includes('back'), `${mode}：閉じない`);
    deepEqual(env.log.switchTrip, [], `${mode}：切り替えない`);
    deepEqual(env.log.refresh, ['stored'], `${mode}：stored は開いた時の1回だけ`);
    s.unmount();
  }
});

test('N49 trip-edit：自動の旅行の名前だけの保存では changeAutoTripLocalCurrency を呼ばない（自動の値を消さない）。閉じる', async () => {
  const { env, s } = await open('trip-edit', { ...PLUS, trip: autoTripRow() });
  await s.type(0, '別の名前');
  await s.press('変更を保存');
  equal(env.log.editTrip.length, 1);
  deepEqual(env.log.changeLocal, []);
  deepEqual(env.log.router, ['back']);
  deepEqual(env.log.alerts, []);
  s.unmount();
});

test('N51 trip-edit：L を変えた後は、入れ直しの文（使用中の旅行）・使用中にした後の文（使用中でない旅行）・国内の文を出す', async () => {
  const lastNotice = (env) => env.log.alerts.at(-1);
  {
    const { env, s } = await open('trip-edit', { ...PLUS, trip: autoTripRow() });
    await s.press('EUR');
    await s.press('変更を保存');
    await s.alertPress(1);
    equal(env.log.changeLocal.length, 1);
    equal(lastNotice(env).title, L(env, 'tripEdit.alert.currencyChange.title'));
    equal(lastNotice(env).message, L(env, 'fx.edit.localChangeRefetch'), '使用中の旅行：保存してあるレートから入れ直します');
    s.unmount();
  }
  {
    const env = await makeEnv({ ...PLUS, trip: autoTripRow({ is_active: 0 }), activeTripId: 99, screen: 'trip-edit' });
    env.state.activeTrip = tripRow({ id: 99 });
    const s = await loadScreen(SCREENS['trip-edit'], env, 'trip-edit.tsx');
    s.render();
    await s.settle();
    await s.press('EUR');
    await s.press('変更を保存');
    await s.alertPress(1);
    equal(lastNotice(env).message, L(env, 'fx.edit.localChangeLater'), '使用中でない旅行：使用中にした後に入れ直す');
    s.unmount();
  }
  {
    const env = await makeEnv({ ...PLUS, trip: autoTripRow({ is_active: 0 }), activeTripId: 99, screen: 'trip-edit' });
    env.state.activeTrip = tripRow({ id: 99 });
    const s = await loadScreen(SCREENS['trip-edit'], env, 'trip-edit.tsx');
    s.render();
    await s.settle();
    await s.press('アクティブな旅行にする');
    await s.press('EUR');
    await s.press('変更を保存');
    await s.alertPress(1);
    equal(lastNotice(env).message, L(env, 'fx.edit.localChangeRefetch'), 'この保存で使用中にする旅行：入れ直す');
    s.unmount();
  }
});

test('N10 trip-edit：L を基準通貨と同じ通貨へ変える（国内になる）時は、基準通貨で判断する（円固定でない）：stored を呼ばず、国内の文を出す', async () => {
  const { env, s } = await open('trip-edit', { ...PLUS, trip: autoTripRow({ base_currency: 'EUR', target_currency: 'USD' }) });
  await s.press('USD');
  await s.press('変更を保存');
  if (env.state.lastAlert?.buttons?.length === 2) await s.alertPress(1);
  equal(env.log.changeLocal.length, 1);
  equal(env.log.changeLocal[0].local, 'USD');
  deepEqual(env.log.refresh, ['stored'], '国内になる変更では stored を呼ばない');
  ok(!env.log.alerts.some((a) => (a.message ?? '') === L(env, 'fx.edit.localChangeRefetch')), '入れ直しの文は出さない');
  s.unmount();
});

/* ───────────── 出所の行・状態の行・帰属（N13・N21〜N26・N29・小-8） ───────────── */

const NOW = () => new Date();
const resolvedOf = (over, staleConfirmed = false) => CLOCK.resolveForRender(autoTripRow(over), NOW(), staleConfirmed);

test('N21〜N26 出所の行：出所の名前（訳した後）と日付・状態の行・参考値の注意・使い道・帰属が、出所と古さごとに出る', () => {
  for (const [provider, attribution] of [['frankfurter', FX_KEYS.attributionFrankfurter], ['ecb', FX_KEYS.attributionEcb], ['mock', null]]) {
    for (const [days, stateKey, noticeKey] of [
      [0, FX_KEYS.stateFresh, null],
      [3, FX_KEYS.stateStale, FX_KEYS.noticeStale],
      [10, FX_KEYS.stateNeedsConfirmation, FX_KEYS.noticeNeedsConfirmation],
    ]) {
      const resolved = resolvedOf({ auto_rate_provider: provider, auto_rate_fetched_at: daysAgo(days), auto_rate_date: new Date().toISOString().slice(0, 10) });
      const lines = TCORE.describeProvenanceLines(resolved, { now: NOW(), staleConfirmed: false }).lines;
      const keys = lines.map((l) => l.key);
      const label = `${provider}/${days}日前`;
      const date = new Date().toISOString().slice(0, 10);
      deepEqual(lines[0], { key: FX_KEYS.provenanceAuto, params: { date }, keyParams: { provider: CORE.providerKeyOf(provider) } }, `${label}：出所の行に日付と出所の名前`);
      ok(keys.includes(stateKey), `${label}：状態の行`);
      equal(keys.includes(noticeKey ?? '__none__'), noticeKey !== null, `${label}：古さの注意`);
      ok(keys.includes(FX_KEYS.noticeReference), `${label}：参考値の注意`);
      ok(keys.includes(FX_KEYS.noticeUsage), `${label}：使い道`);
      equal(keys.includes(FX_KEYS.attributionFrankfurter), attribution === FX_KEYS.attributionFrankfurter, `${label}：Frankfurter の帰属`);
      equal(keys.includes(FX_KEYS.attributionEcb), attribution === FX_KEYS.attributionEcb, `${label}：ECB の帰属`);
    }
  }
  // 14日超（使えない）
  const unavailable = TCORE.describeProvenanceLines(resolvedOf({ auto_rate_fetched_at: daysAgo(20) }), { now: NOW(), staleConfirmed: false }).lines.map((l) => l.key);
  ok(unavailable.includes(FX_KEYS.stateUnavailable));
  ok(unavailable.includes(FX_KEYS.noticeUnavailable));
  // 値が無い自動の行
  const missing = TCORE.describeProvenanceLines(resolvedOf({ auto_rate: null, auto_rate_date: null, auto_rate_provider: null, auto_rate_fetched_at: null }), { now: NOW(), staleConfirmed: false }).lines;
  equal(missing[0].key, FX_KEYS.provenanceAutoMissing);
  // 手動・国内の旅行は文を出さない（今までの画面のまま）
  deepEqual(TCORE.describeProvenanceLines(CLOCK.resolveForRender(tripRow(), NOW(), false), { now: NOW(), staleConfirmed: false }).lines, []);
});

test('N21〜N26 画面：自動の旅行（rate-setup）の出所の行に、参考値の注意・使い道・Frankfurter の帰属・出所の名前・状態の行が見える', async () => {
  const { env, s } = await open('rate-setup', { ...PLUS, trip: autoTripRow() });
  const date = new Date().toISOString().slice(0, 10);
  for (const text of [
    L(env, 'fx.provenance.auto', { date, provider: L(env, 'fx.provider.frankfurter') }),
    L(env, 'fx.state.fresh'),
    L(env, 'fx.notice.reference'),
    L(env, 'fx.notice.usage'),
    L(env, 'fx.attribution.frankfurter'),
  ]) ok(shown(s, text), text);
  s.unmount();
  const ecb = await open('rate-setup', { ...PLUS, trip: autoTripRow({ auto_rate_provider: 'ecb' }) });
  ok(shown(ecb.s, L(ecb.env, 'fx.attribution.ecb')));
  ok(!shown(ecb.s, L(ecb.env, 'fx.attribution.frankfurter')));
  ecb.s.unmount();
});

test('N13 7日超を確かめて使っている時は、「古いことを承知で使う」を出さず、使っている状態の注を出す', async () => {
  const trip = autoTripRow({ auto_rate_fetched_at: daysAgo(10) });
  const confirmed = await open('rate-setup', { ...PLUS, trip, staleConfirmed: true });
  ok(!labels(confirmed.s).some((x) => x.includes(L(confirmed.env, 'fx.staleNotice.use'))), '確かめ済みなら出さない');
  confirmed.s.unmount();
  const notYet = await open('rate-setup', { ...PLUS, trip, staleConfirmed: false });
  ok(labels(notYet.s).some((x) => x.includes(L(notYet.env, 'fx.staleNotice.use'))), '確かめていなければ出る');
  notYet.s.unmount();
});

test('小-8 古さの日数は取得日時とレート日付の古い方（取得は1時間前でもレート日付が20日前なら「20日前」。「0日前」と出さない）', () => {
  const now = NOW();
  const old = new Date(now.getTime() - 20 * DAY).toISOString().slice(0, 10);
  const resolved = CLOCK.resolveForRender(autoTripRow({ auto_rate_date: old, auto_rate_fetched_at: hoursAgo(1) }), now, false);
  const lines = TCORE.describeProvenanceLines(resolved, { now, staleConfirmed: false }).lines;
  const notice = lines.find((l) => l.key === FX_KEYS.noticeStale || l.key === FX_KEYS.noticeNeedsConfirmation || l.key === FX_KEYS.noticeUnavailable);
  ok(notice, '古さの注意が出る');
  equal(notice.params.count, 20);
  // 取得日時の方が古ければそちら
  // `now` を先に取っているので、取得日時も `now` から数える（`daysAgo` は後の時刻から数えるので、境目で 9 日になる）。1時間の余裕を足す
  const resolved2 = CLOCK.resolveForRender(autoTripRow({ auto_rate_fetched_at: new Date(now.getTime() - 10 * DAY - 3600e3).toISOString() }), now, false);
  const n2 = TCORE.describeProvenanceLines(resolved2, { now, staleConfirmed: false }).lines.find((l) => l.key === FX_KEYS.noticeNeedsConfirmation);
  equal(n2.params.count, 10);
});

test('小-9 lastFailure は hook から外した（前回の値の注は為替の設定画面〈W-10c〉の仕事）：hook・核の出所の行に lastFailure・previousValue が無い', () => {
  const strip = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\/\/ .*$/gm, '');
  for (const rel of ['hooks/use-fx-trip-screen.ts', 'lib/fx/fx-trip-screen-core.ts']) ok(!/lastFailure|provenancePreviousValue/.test(strip(SRC(rel))), rel);
});

/* ───────────── 丸め（小-1・小-2）・trip-edit の1行（小-5・小-7） ───────────── */

test('小-1 roundRateForDisplay：100以上は小数2桁・1以上100未満は小数4桁・1未満は有効数字4桁。使えない数・0以下はそのまま', () => {
  const r = TCORE.roundRateForDisplay;
  equal(r(152.37894736842105), 152.38);
  equal(r(1234.5678), 1234.57);
  equal(r(1.23456789), 1.2346);
  equal(r(0.0067123456), 0.006712);
  equal(r(150), 150);
  equal(r(0), 0);
  equal(r(-3.14159), -3.14159);
  ok(Number.isNaN(r(Number.NaN)));
  equal(r(Number.POSITIVE_INFINITY), Number.POSITIVE_INFINITY);
});

test('小-1 「自動にする」の確認：取得したレートは丸めて見せ、旅行へ書く値（switchTripToAuto の値）は丸めない。前に入力したレートは入れた桁のまま', async () => {
  const { env, s } = await open('rate-setup', { ...PLUS, trip: tripRow({ manual_rate: 148.123456 }), snapshot: withJpy(152.37894736842105) });
  await s.press(L(env, 'fx.switch.toAutoButton'));
  const a = env.state.lastAlert;
  ok(a.message.includes(L(env, 'fx.switch.toAutoValue', { local: 'USD', rate: 152.38, home: 'JPY', date: '2026-12-03' })), a.message);
  ok(!a.message.includes('152.378947'), '丸める前の桁は出さない');
  ok(a.message.includes(L(env, 'fx.switch.toAutoConfirm', { local: 'USD', rate: 148.123456, home: 'JPY' })), '利用者が入れた値は入れた桁のまま');
  await s.alertPress(1);
  equal(env.log.switchToAuto[0].value.rate, 152.37894736842105, '書く値は丸めない');
  s.unmount();
});

test('N29 manual_rate が 0 の手動の旅行の「自動にする」：前の値の行は出さず、前の値が無い文を出す', async () => {
  const { env, s } = await open('rate-setup', { ...PLUS, trip: tripRow({ manual_rate: 0 }) });
  await s.press(L(env, 'fx.switch.toAutoButton'));
  const a = env.state.lastAlert;
  ok(a.message.includes(L(env, 'fx.switch.toAutoConfirmNoPrevious')), a.message);
  ok(!a.message.includes(L(env, 'fx.switch.toAutoConfirm', { local: 'USD', rate: 0, home: 'JPY' })));
  s.unmount();
});

test('小-2 「手動に切り替える」：欄の初期値は自動のレートを丸めた値（桁の長い数を欄へ入れない）。N42', async () => {
  const { env, s } = await open('rate-setup', { ...PLUS, trip: autoTripRow({ auto_rate: 152.37894736842105 }) });
  await s.press(L(env, 'fx.switch.toManualButton'));
  equal(s.ui().inputs[0].value, '152.38');
  s.unmount();
});

test('小-5 trip-edit：自動の旅行の1行は、選び直した通貨で出す（国内になる通貨は「レートは不要」）。ラベルは「（手入力）」でない', async () => {
  const { env, s } = await open('trip-edit', { ...PLUS, trip: autoTripRow() });
  const label = L(env, 'tripCreated.summary.rate');
  ok(shown(s, label), 'ラベル');
  ok(!shown(s, L(env, 'trip.form.rate.label')), '手入力のラベルは出さない');
  ok(shown(s, L(env, 'fx.edit.autoSummary', { local: 'USD', home: 'JPY' })), '保存済みの L');
  await s.press('EUR');
  ok(shown(s, L(env, 'fx.edit.autoSummary', { local: 'EUR', home: 'JPY' })), '選び直した通貨');
  ok(!shown(s, L(env, 'fx.edit.autoSummary', { local: 'USD', home: 'JPY' })));
  await s.press('JPY');
  ok(shown(s, L(env, 'fx.edit.toDomestic')), '国内になる');
  s.unmount();
});

test('小-7 trip-edit：R3（自動の行に手入力の値）の1行は「自動で取得します」でなく、手入力の値を使っている事を言う', async () => {
  const { env, s } = await open('trip-edit', { ...PLUS, trip: autoTripRow({ manual_rate: 150 }) });
  ok(shown(s, L(env, 'fx.mixed.title')));
  ok(!shown(s, L(env, 'fx.edit.autoSummary', { local: 'USD', home: 'JPY' })));
  s.unmount();
});

test('小-5・小-6・小-7 核：describeEditSummary・describeLocalChangeNotice・describeTripEditAuto', () => {
  deepEqual(TCORE.describeEditSummary({ local: 'EUR', home: 'JPY', mixed: false }), { key: 'fx.edit.autoSummary', params: { local: 'EUR', home: 'JPY' } });
  deepEqual(TCORE.describeEditSummary({ local: 'JPY', home: 'JPY', mixed: false }), { key: 'fx.edit.toDomestic' });
  deepEqual(TCORE.describeEditSummary({ local: 'EUR', home: 'JPY', mixed: true }), { key: 'fx.mixed.title' });
  deepEqual(TCORE.describeLocalChangeNotice(null, true), null);
  deepEqual(TCORE.describeLocalChangeNotice(FX_KEYS.editLocalChangeRefetch, true), { key: 'fx.edit.localChangeRefetch' });
  deepEqual(TCORE.describeLocalChangeNotice(FX_KEYS.editLocalChangeRefetch, false), { key: 'fx.edit.localChangeLater' });
  deepEqual(TCORE.describeLocalChangeNotice(FX_KEYS.editToDomestic, false), { key: 'fx.edit.toDomestic' }, '国内の文は使用中かどうかで変えない');
  const auto = (over) => TCORE.describeTripEditAuto({ enabled: true, trip: autoTripRow(), isActive: true, manualRate: 0, ...over });
  equal(auto({}).mixed, false);
  equal(auto({ manualRate: 150 }).mixed, true);
  deepEqual(auto({ manualRate: 150 }).summary, { key: 'fx.mixed.title' });
  deepEqual(auto({ trip: autoTripRow({ base_currency: 'EUR' }) }).summary, { key: 'fx.edit.autoSummary', params: { local: 'EUR', home: 'JPY' } }, '1行の現地通貨は旅行の L（基準通貨と取り違えない：検品 T18）');
  equal(auto({ isActive: false }).toRateSetup, null);
  equal(auto({ enabled: false }).auto, false);
  equal(TCORE.describeTripEditAuto({ enabled: true, trip: tripRow(), isActive: true, manualRate: 150 }).auto, false);
  equal(TCORE.isMixedRow({ rate_mode: 'auto' }, 150), true);
  equal(TCORE.isMixedRow({ rate_mode: 'auto' }, 0), false);
  equal(TCORE.isMixedRow({ rate_mode: 'auto' }, Number.NaN), false);
  equal(TCORE.isMixedRow({ rate_mode: null }, 150), false);
});

test('N19・N29・小-4 核：planSwitchPrepared の前の値の行・同意が無い時の文・値が無い時は何もしない', () => {
  const flow = (phase, over = {}) => ({ phase, noticeKey: null, ...over });
  const val = { rate: 152.37894736842105, local: 'USD', home: 'JPY', date: '2026-12-03', provider: 'frankfurter', fetchedAt: hoursAgo(1) };
  const ready = { status: 'ok', value: val, staleness: 'fresh' };
  const base = { value: ready, previousManualRate: 148.5, local: 'USD', home: 'JPY' };
  const withPrev = TCORE.planSwitchPrepared({ ...base, flow: flow('value_ready') });
  equal(withPrev.kind, 'confirm');
  deepEqual(withPrev.lines[0], { key: 'fx.switch.toAutoConfirm', params: { local: 'USD', rate: 148.5, home: 'JPY' } });
  deepEqual(withPrev.lines[1], { key: 'fx.switch.toAutoValue', params: { local: 'USD', rate: 152.38, home: 'JPY', date: '2026-12-03' } });
  equal(withPrev.value.rate, 152.37894736842105, '書く値は丸めない');
  const noPrev = TCORE.planSwitchPrepared({ ...base, previousManualRate: null, flow: flow('value_ready') });
  deepEqual(noPrev.lines[0], { key: 'fx.switch.toAutoConfirmNoPrevious' });
  const conf = TCORE.planSwitchPrepared({ ...base, flow: flow('confirm', { noticeKey: FX_KEYS.createConfirmFirst }) });
  deepEqual(conf.lines.at(-1), { key: FX_KEYS.createConfirmFirst });
  deepEqual(TCORE.planSwitchPrepared({ ...base, flow: flow('need_consent') }), { kind: 'blocked', notice: { key: 'fx.switch.needsConsent' } });
  deepEqual(TCORE.planSwitchPrepared({ ...base, value: null, flow: flow('value_ready') }), { kind: 'blocked', notice: null });
  deepEqual(TCORE.planSwitchPrepared({ ...base, flow: flow('failed', { noticeKey: FX_KEYS.createFailed }) }), { kind: 'notice', notice: { key: FX_KEYS.createFailed }, failure: true });
  deepEqual(TCORE.planSwitchPrepared({ ...base, flow: flow('no_pair', { noticeKey: FX_KEYS.createNoPair }) }), { kind: 'notice', notice: { key: FX_KEYS.createNoPair }, failure: false });
  deepEqual(TCORE.planSwitchPrepared({ ...base, flow: flow('unusable', { noticeKey: FX_KEYS.createUnusable }) }), { kind: 'notice', notice: { key: FX_KEYS.createUnusable }, failure: false });
  for (const phase of ['manual_only', 'idle', 'fetching']) deepEqual(TCORE.planSwitchPrepared({ ...base, flow: flow(phase) }), { kind: 'blocked', notice: null }, phase);
});

/* ───────────── 中-5：自動の旅行の「再取得」 ───────────── */

const refetchLabel = (env) => L(env, 'fx.refetch.button');
/** 「{time}以降に再取得できます」（時刻は次に押せる時刻を端末の書き方にした物。日本時間・24時間の偽の `useFxLine`）。W-10c・小-2 */
const waitAt = (env, nextIso) => L(env, 'fx.refetch.wait', { time: CORES.INSTANT.formatInstantText(nextIso, { now: new Date(), t: env.t, clock: '24h', language: 'ja', offsetAt: () => 540 }) });
const HOUR_MS = 3600e3;

test('H-X87 再取得：返ってきた値の取得日時が古い時は「更新しました」と出さず、いつの値かを出す（取得の後・保存してある値の反映）', async () => {
  const at = daysAgo(3);
  const old = snapshot({ fetchedAt: at, receivedAt: at });
  const cases = [
    fetchedResult({ snapshot: old }),
    { status: 'skipped', reason: 'not_due', stored: { snapshot: old, tripUpdate: { kind: 'applied', tripId: 1 }, updatedTripIds: [1] } },
  ];
  for (const result of cases) {
    const { env, s } = await open('rate-setup', { ...PLUS, trip: autoTripRow(), snapshot: snapshot({ fetchedAt: hoursAgo(3), receivedAt: hoursAgo(3) }), refreshResult: (t) => (t === 'manual' ? result : NOT_DUE) });
    await s.press(refetchLabel(env));
    equal(env.log.alerts.length, 1);
    const time = CORES.INSTANT.formatInstantText(at, { now: new Date(), t: env.t, clock: '24h', language: 'ja', offsetAt: () => 540 });
    equal(env.log.alerts[0].title, L(env, 'fx.result.appliedOld', { time }), result.status);
    ok(!env.log.alerts[0].title.includes(at), '日時は端末の書き方');
    s.unmount();
  }
});

test('中-5 再取得：自動の旅行で、取得から1時間以上たっていれば押せる。押すと手動の取得を1回だけ呼び（stored は増えない）、結果の文を出す', async () => {
  const { env, s } = await open('rate-setup', { ...PLUS, trip: autoTripRow(), snapshot: snapshot({ fetchedAt: hoursAgo(3), receivedAt: hoursAgo(3) }), refreshResult: (t) => (t === 'manual' ? fetchedResult() : NOT_DUE) });
  const btn = find(s, refetchLabel(env));
  ok(btn, '出る');
  equal(btn.props.disabled, false, '押せる');
  await s.press(refetchLabel(env));
  deepEqual(env.log.refresh, ['stored', 'manual'], '押した時の手動の取得が1回');
  equal(env.log.alerts.length, 1);
  equal(env.log.alerts[0].title, L(env, 'fx.result.updated'));
  deepEqual(env.log.switchToAuto, []);
  deepEqual(env.log.switchToManual, []);
  deepEqual(env.log.editTrip, []);
  s.unmount();
});

test('中-5 再取得：間隔の内側（取得から1時間未満）は押せない・押しても通信しない。「しばらくしてから」の1行を出す', async () => {
  const { env, s } = await open('rate-setup', { ...PLUS, trip: autoTripRow(), snapshot: snapshot({ fetchedAt: hoursAgo(0.1), receivedAt: hoursAgo(0.1) }) });
  const btn = find(s, refetchLabel(env));
  ok(btn);
  equal(btn.props.disabled, true);
  // 次に押せる時刻＝保存済みの値の受け取り＋1時間（サービスの `shouldFetch` と同じ間隔）を、{time} に入れて出す
  const next = new Date(Date.parse(env.scn.snapshot.receivedAt) + HOUR_MS).toISOString();
  ok(shown(s, waitAt(env, next)), '理由の1行（時刻つき）');
  ok(!shown(s, L(env, 'fx.refetch.waitGeneric')), '時刻が分かる時は、時刻なしの文を出さない');
  equal(await s.press(refetchLabel(env)), false);
  deepEqual(env.log.refresh, ['stored']);
  s.unmount();
});

test('中-5 再取得：同意が無い間は押せない（理由 fx.switch.needsConsent。同意を取る道は W-10c）・押しても通信しない・同意を書かない', async () => {
  const { env, s } = await open('rate-setup', { ...PLUS, consent: 'absent', trip: autoTripRow(), snapshot: snapshot({ fetchedAt: hoursAgo(3), receivedAt: hoursAgo(3) }) });
  const btn = find(s, refetchLabel(env));
  ok(btn);
  equal(btn.props.disabled, true);
  ok(shown(s, L(env, 'fx.switch.needsConsent')));
  equal(await s.press(refetchLabel(env)), false);
  deepEqual(env.log.refresh, ['stored']);
  equal(env.log.kvWrites, 0);
  s.unmount();
});

test('中-5 再取得：出さない場合（無料版・出所なし・Web の本番・手動の旅行・国内・アーカイブ済み）', async () => {
  const old = snapshot({ fetchedAt: hoursAgo(3), receivedAt: hoursAgo(3) });
  const cases = [
    ['無料版', { ...PLUS, plan: 'free', trip: autoTripRow() }],
    ['出所なし', { ...PLUS, sourceReady: false, trip: autoTripRow() }],
    ['Web の本番', { ...PLUS, web: true, trip: autoTripRow() }],
    ['手動の旅行', { ...PLUS, trip: tripRow() }],
  ];
  for (const [name, scn] of cases) {
    const { env, s } = await open('rate-setup', { snapshot: old, ...scn });
    ok(!find(s, refetchLabel(env)), name);
    s.unmount();
  }
  // 核：アーカイブ済み・国内（自動の行でも）・読む前・trip なし
  const base = { enabled: true, loaded: true, busy: false, trip: autoTripRow(), plan: 'pro_plus', consent: 'present', device: 'ios', snapshot: { provider: 'frankfurter', fetchedAt: hoursAgo(3), receivedAt: hoursAgo(3) }, lastAttemptAt: null, now: new Date() };
  equal(TCORE.describeRefetchEntry(base).shown, true);
  equal(TCORE.describeRefetchEntry({ ...base, trip: autoTripRow({ archived_at: '2026-12-02 00:00:00' }) }).shown, false);
  equal(TCORE.describeRefetchEntry({ ...base, loaded: false }).shown, false);
  equal(TCORE.describeRefetchEntry({ ...base, enabled: false }).shown, false);
  equal(TCORE.describeRefetchEntry({ ...base, trip: null }).shown, false);
  equal(TCORE.describeRefetchEntry({ ...base, trip: tripRow() }).shown, false);
});

test('中-5 再取得：取得の間は「取得中」で押せない。2度押し（同じ tick を含む）でも手動の取得は1回', async () => {
  const { env, s } = await open('rate-setup', { ...PLUS, trip: autoTripRow(), snapshot: snapshot({ fetchedAt: hoursAgo(3), receivedAt: hoursAgo(3) }) });
  const g = gate();
  env.scn.refreshResult = async (t) => {
    if (t !== 'manual') return NOT_DUE;
    await g.p;
    return fetchedResult();
  };
  const btn = () => find(s, refetchLabel(env)) ?? find(s, L(env, 'fx.refetch.fetching'));
  btn().props.onPress();
  btn().props.onPress();
  s.render();
  equal(btn().label.includes(L(env, 'fx.refetch.fetching')), true, '取得中の表示');
  equal(btn().props.disabled, true);
  await sleep(10);
  g.release();
  await s.settle();
  equal(env.log.refresh.filter((r) => r === 'manual').length, 1);
  equal(env.log.alerts.length, 1);
  s.unmount();
});

test('中-5 再取得の結果の文：更新・変わらず・失敗（保存できませんでした）・同意なし・しばらくしてから・確認が要る（文なし＝確認のカード）', async () => {
  const cases = [
    ['更新', fetchedResult(), L, 'fx.result.updated', false],
    ['変わらず', fetchedResult({ tripUpdate: { kind: 'skipped', reason: 'not_newer', tripId: 1 }, updatedTripIds: [] }), L, 'fx.result.noUpdate', false],
    ['通信の失敗', { status: 'failed', error: 'network', state: STATE_STUB, stateSaved: true }, L, 'fx.create.failed', true],
    ['内部の例外', { status: 'error' }, L, 'fx.create.failed', true],
    // 題（保存できませんでした）と本文（レートを旅行に反映できませんでした）を分ける（W-10c・小-7。本文に題の文を重ねない）
    ['反映の失敗', fetchedResult({ tripUpdate: { kind: 'failed', tripId: 1, reason: 'write_error' } }), L, 'fx.result.applyFailed', true],
    ['同意なし', { status: 'skipped', reason: 'consent' }, L, 'fx.switch.needsConsent', false],
    // 次に押せる時刻が分からない（間隔の外側へ出ている）時は、時刻なしの文（W-10c・小-2）
    ['間隔の内側（時刻なし）', { status: 'skipped', reason: 'not_due' }, L, 'fx.refetch.waitGeneric', false],
  ];
  for (const [name, result, , key, failure] of cases) {
    const { env, s } = await open('rate-setup', { ...PLUS, trip: autoTripRow(), snapshot: snapshot({ fetchedAt: hoursAgo(3), receivedAt: hoursAgo(3) }), refreshResult: (t) => (t === 'manual' ? result : NOT_DUE) });
    await s.press(refetchLabel(env));
    equal(env.log.alerts.length, 1, name);
    const a = env.log.alerts[0];
    if (failure) {
      equal(a.title, L(env, 'trip.alert.saveFailed.title'), `${name}：失敗の題`);
      ok((a.message ?? '').includes(L(env, key)), `${name}：${key}`);
      if (key === 'fx.result.applyFailed') equal(a.message, L(env, key), `${name}：本文は題と別の文だけ`);
    } else {
      equal(a.title, L(env, key), name);
    }
    s.unmount();
  }
  const confirm = fetchedResult({ tripUpdate: { kind: 'confirm', tripId: 1, value: pendingFor(1).value, previousRate: 150, reason: 'surge', guideRate: null } });
  const { env, s } = await open('rate-setup', { ...PLUS, trip: autoTripRow(), snapshot: snapshot({ fetchedAt: hoursAgo(3), receivedAt: hoursAgo(3) }), refreshResult: (t) => (t === 'manual' ? confirm : NOT_DUE) });
  await s.press(refetchLabel(env));
  deepEqual(env.log.alerts, [], '確認が要る時は文を出さない（確認のカードが出る）');
  s.unmount();
});

test('中-5 再取得が投げても何も漏れない：失敗の文を出す。再取得の後は端末の状態を読み直して間隔の表示が変わる', async () => {
  await noUnhandled(async () => {
    const { env, s } = await open('rate-setup', { ...PLUS, trip: autoTripRow(), snapshot: snapshot({ fetchedAt: hoursAgo(3), receivedAt: hoursAgo(3) }), refreshResult: (t) => { if (t === 'manual') throw new Error('boom'); return NOT_DUE; } });
    await s.press(refetchLabel(env));
    equal(env.log.alerts.length, 1);
    equal(env.log.alerts[0].title, L(env, 'trip.alert.saveFailed.title'));
    s.unmount();
  });
  const { env, s } = await open('rate-setup', { ...PLUS, trip: autoTripRow(), snapshot: snapshot({ fetchedAt: hoursAgo(3), receivedAt: hoursAgo(3) }) });
  env.scn.refreshResult = (t) => {
    if (t !== 'manual') return NOT_DUE;
    env.scn.snapshot = snapshot({ fetchedAt: hoursAgo(0), receivedAt: hoursAgo(0) });
    return fetchedResult();
  };
  await s.press(refetchLabel(env));
  equal(find(s, refetchLabel(env)).props.disabled, true, '取得した後は間隔の内側（読み直した値で判断する）');
  ok(shown(s, waitAt(env, new Date(Date.parse(env.scn.snapshot.receivedAt) + HOUR_MS).toISOString())));
  s.unmount();
});

/* ───────────── 小-10：閉じた画面に Alert を出さない・state を書かない ───────────── */

test('小-10 準備・再取得の途中で画面が閉じた：Alert を出さない・何も書かない', async () => {
  {
    const { env, s } = await open('rate-setup', { ...PLUS, snapshot: null });
    const g = gate();
    env.scn.refreshResult = async (t) => {
      if (t !== 'manual') return NOT_DUE;
      await g.p;
      env.scn.snapshot = snapshot();
      return fetchedResult({ tripUpdate: { kind: 'skipped', reason: 'not_auto', tripId: 1 }, updatedTripIds: [] });
    };
    find(s, L(env, 'fx.switch.toAutoButton')).props.onPress();
    await sleep(10);
    s.unmount();
    g.release();
    await sleep(30);
    deepEqual(env.log.alerts, [], '準備の結果を閉じた画面に出さない');
    deepEqual(env.log.switchToAuto, []);
  }
  {
    const { env, s } = await open('rate-setup', { ...PLUS, trip: autoTripRow(), snapshot: snapshot({ fetchedAt: hoursAgo(3), receivedAt: hoursAgo(3) }) });
    const g = gate();
    env.scn.refreshResult = async (t) => {
      if (t !== 'manual') return NOT_DUE;
      await g.p;
      return fetchedResult();
    };
    find(s, refetchLabel(env)).props.onPress();
    await sleep(10);
    s.unmount();
    g.release();
    await sleep(30);
    deepEqual(env.log.alerts, [], '再取得の結果を閉じた画面に出さない');
  }
  {
    // 取得しない準備（保存済みの値が使える）でも、端末の状態を読んでいる最中に閉じたら確認を出さない
    const { env, s } = await open('rate-setup', { ...PLUS });
    const g = gate();
    const readSnapshot = env.storage.readSnapshot;
    env.storage.readSnapshot = async () => { await g.p; return readSnapshot(); };
    find(s, L(env, 'fx.switch.toAutoButton')).props.onPress();
    await sleep(10);
    s.unmount();
    g.release();
    await sleep(30);
    deepEqual(env.log.alerts, [], '取得しない準備の結果も、閉じた画面に出さない');
    deepEqual(env.log.refresh.filter((r) => r === 'manual'), []);
  }
});

/* ───────────── 辞書（小-22・N55〜N57）・配線の読み ───────────── */

test('小-22 de：fx の文に「gesicherten」を使わない（保存してあるレートは「gespeicherten」）', () => {
  const de = readFileSync(new URL('../i18n/dict/de.ts', import.meta.url), 'utf8');
  const fxLines = de.split('\n').filter((l) => l.includes("'fx."));
  ok(fxLines.length > 50);
  for (const l of fxLines) ok(!/gesicherten/i.test(l), l);
  for (const key of ['fx.edit.localChangeRefetch', 'fx.create.noPair', 'fx.create.unusable']) ok(fxLines.some((l) => l.includes(`'${key}'`) && l.includes('gespeicherten')), key);
});

test('中-5 再取得：終われば、もう一度押せる（再入の印を残さない）。間隔の内側かは、読み直した値で決まる', async () => {
  const { env, s } = await open('rate-setup', { ...PLUS, trip: autoTripRow(), snapshot: snapshot({ fetchedAt: hoursAgo(3), receivedAt: hoursAgo(3) }), refreshResult: (t) => (t === 'manual' ? fetchedResult() : NOT_DUE) });
  await s.press(refetchLabel(env));
  await s.press(refetchLabel(env));
  equal(env.log.refresh.filter((r) => r === 'manual').length, 2);
  equal(env.log.alerts.length, 2);
  s.unmount();
});

test('中-5 hook の refetch は、押せない状態（間隔の内側・同意なし・手動の旅行）では何もしない（画面の disabled だけに頼らない）', async () => {
  const old = snapshot({ fetchedAt: hoursAgo(3), receivedAt: hoursAgo(3) });
  for (const [name, scn] of [
    ['間隔の内側', { ...PLUS, trip: autoTripRow(), snapshot: snapshot({ fetchedAt: hoursAgo(0.1), receivedAt: hoursAgo(0.1) }) }],
    ['同意なし', { ...PLUS, consent: 'absent', trip: autoTripRow(), snapshot: old }],
    ['手動の旅行', { ...PLUS, trip: tripRow(), snapshot: old }],
  ]) {
    const { env, fxs } = await probe(scn);
    const r = await fxs().refetch();
    deepEqual(r, { notice: null, failure: false }, name);
    deepEqual(env.log.refresh.filter((x) => x === 'manual'), [], name);
  }
  const ready = await probe({ ...PLUS, trip: autoTripRow(), snapshot: old, refreshResult: (t) => (t === 'manual' ? fetchedResult() : NOT_DUE) });
  const r = await ready.fxs().refetch();
  deepEqual(r, { notice: { key: 'fx.result.updated' }, failure: false });
  deepEqual(ready.env.log.refresh.filter((x) => x === 'manual'), ['manual']);
});
