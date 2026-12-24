/**
 * W-10b：旅行の画面（`trip-edit.tsx`・`rate-setup.tsx`）と hook（`use-fx-trip-screen.ts`）の、**検品の線 1〜8**（発注書の「検品の指摘」）を1つずつ固定する。
 * 本物のソースを TypeScript から CommonJS にして、偽の React・偽の部品・偽の依存（呼び出しの記録つき）で動かす（`tools/test-helpers/screen-env-w10b.mjs`）。
 * 式を試験の中に写さない：描画の結果（見える文字・押せる物）と、呼び出しの記録（置き場の読み書き・取得の契機・旅行の書き込み・Alert）で確かめる。
 *
 *  線1 `refresh('stored')`：画面を開いた時・使用中の旅行が変わった時・L を変えた後・旅行を切り替えた後（国内になる L の変更では呼ばない・入口が出せない間は呼ばない）
 *  線2 国内の旅行に「自動にする」を出さない（L・H を渡して決める）。アーカイブ済みも出さない
 *  線3 `pairValueForCreate` へ急変の印つきの保存済みの値を渡す・`need_consent` は `phase` で決める・`allowMock` は Build の設定だけ
 *  線4 `runFxAndApply` が `stored` へ plan を渡す・`use-fx-actions` の配線（`sourceReady`・`allowMock`）  → use-fx-wiring-w10b.test.mjs
 *  線5 画面・hook が `io`・`createFxStorage` を作らない・禁止の import を取り込まない（型でも）                → fx-static-w10b.test.mjs
 *  線6 確認の「使う」は hook の `confirmTripAutoRate` だけ・`describeConfirm().shown` のときだけ出す・`changed`/`write_error` で `refresh('stored')`・旅行が変わったら閉じる
 *  線7 画面は保存済みの値で換算しない・`skipped/storage`・`skipped/trip_changed` を失敗として出さない
 *  線8 同意が無い時の「自動にする」：押せない（理由つき）・同意を保存しない（`saveConsent` は W-10c）
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const { makeEnv, loadScreen, tripRow, autoTripRow, snapshot, CORES } = await import('../../tools/test-helpers/screen-env-w10b.mjs');

const SRC = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
const SCREENS = { 'trip-edit': SRC('app/trip-edit.tsx'), 'rate-setup': SRC('app/rate-setup.tsx') };

const PLUS = { plan: 'pro_plus', sourceReady: true, consent: 'present', snapshot: snapshot() };

async function open(name, scn, options) {
  const env = await makeEnv({ ...scn, screen: name });
  const s = await loadScreen(SCREENS[name], env, `${name}.tsx`, options);
  s.render();
  await s.settle();
  return { env, s };
}
const labels = (s) => s.ui().pressables.map((p) => p.label);
const L = (env, key, params) => env.t(key, params);

/* ───────────── 線1：refresh('stored') ───────────── */

test('線1-a 画面を開いた時：Pro+・出所あり・同意ありで、rate-setup・trip-edit とも refresh は stored を1回だけ（手動の取得 manual は呼ばない）', async () => {
  for (const name of ['rate-setup', 'trip-edit']) {
    const { env, s } = await open(name, PLUS);
    deepEqual(env.log.refresh, ['stored'], name);
    s.unmount();
  }
});

test('線1-b 入口を出せない間（無料・出所なし・Web の本番）は refresh を呼ばない・置き場を読まない（今の利用者に何も起きない）', async () => {
  for (const name of ['rate-setup', 'trip-edit']) {
    for (const scn of [{ ...PLUS, plan: 'free' }, { ...PLUS, sourceReady: false }, { ...PLUS, web: true }]) {
      const { env, s } = await open(name, scn);
      deepEqual(env.log.refresh, [], `${name} ${JSON.stringify({ p: scn.plan, s: scn.sourceReady, w: scn.web })}`);
      equal(env.log.kvReads + env.log.kvWrites, 0);
      s.unmount();
    }
  }
});

test('線1-c 使用中の旅行が変わった時（rate-setup）：stored をもう1回。同じ旅行のままの再描画では増えない', async () => {
  const { env, s } = await open('rate-setup', PLUS);
  deepEqual(env.log.refresh, ['stored']);
  s.render();
  await s.settle();
  deepEqual(env.log.refresh, ['stored'], '同じ旅行の再描画では呼ばない');
  env.state.activeTrip = tripRow({ id: 2, name: '台湾', base_currency: 'TWD' });
  s.render();
  await s.settle();
  deepEqual(env.log.refresh, ['stored', 'stored']);
  s.unmount();
});

test('線1-d 旅行を切り替えた後（trip-edit の「アクティブな旅行にする」で保存）：stored がもう1回。切り替えない保存では増えない', async () => {
  const other = tripRow({ is_active: 0 });
  {
    const { env, s } = await open('trip-edit', { ...PLUS, trip: other, activeTripId: 99 });
    deepEqual(env.log.refresh, ['stored']);
    await s.type(0, '別の名前');
    await s.press('変更を保存');
    equal(env.log.editTrip.length, 1, '保存は通る');
    deepEqual(env.log.switchTrip, [], '切り替えを選ばない保存では switchTrip を呼ばない');
    deepEqual(env.log.refresh, ['stored'], '増えない');
    s.unmount();
  }
  {
    const env = await makeEnv({ ...PLUS, trip: other, activeTripId: 99, screen: 'trip-edit' });
    env.state.activeTrip = tripRow({ id: 99, name: '別の旅行' });
    const s = await loadScreen(SCREENS['trip-edit'], env, 'trip-edit.tsx');
    s.render();
    await s.settle();
    await s.press('アクティブな旅行にする');
    await s.press('変更を保存');
    deepEqual(env.log.switchTrip, [1]);
    deepEqual(env.log.refresh, ['stored', 'stored'], '切り替えた後に1回');
    s.unmount();
  }
});

test('線1-e L を変えた後（自動の旅行・trip-edit）：外国の通貨へ変えると stored をもう1回・国内の通貨（基準通貨と同じ）へ変える時は呼ばない。値は null（古い L の値を新しい L に使わない）', async () => {
  for (const [target, expectRefresh] of [['EUR', true], ['JPY', false]]) {
    const { env, s } = await open('trip-edit', { ...PLUS, trip: autoTripRow() });
    deepEqual(env.log.refresh, ['stored']);
    await s.press(target);
    await s.press('変更を保存');
    // 通貨を変えたので確認の Alert（「変更する」）が出る
    if (env.state.lastAlert) await s.alertPress(1);
    equal(env.log.changeLocal.length, 1, target);
    equal(env.log.changeLocal[0].local, target);
    equal(env.log.changeLocal[0].value, null, '自動の値は消す');
    deepEqual(env.log.refresh, expectRefresh ? ['stored', 'stored'] : ['stored'], target);
    // 自動の旅行は、レートも通貨も editTrip へ送らない（auto_trip_rate_locked を踏まない）
    for (const e of env.log.editTrip) ok(!('manual_rate' in e.fields) && !('base_currency' in e.fields), 'editTrip は L・レートを送らない');
    s.unmount();
  }
});

/* ───────────── 線2：国内の旅行・アーカイブ済みに「自動にする」を出さない ───────────── */

test('線2-a rate-setup：外国の手動の旅行には「自動にする」が出る。国内（基準通貨＝端末の通貨）・アーカイブ済みの旅行には出ない', async () => {
  const label = (env) => L(env, 'fx.switch.toAutoButton');
  {
    const { env, s } = await open('rate-setup', { ...PLUS });
    ok(labels(s).some((x) => x.includes(label(env))), '外国：出る');
    s.unmount();
  }
  for (const [name, trip] of [
    ['国内', tripRow({ base_currency: 'JPY', target_currency: 'JPY', manual_rate: 0 })],
    ['アーカイブ済み', tripRow({ archived_at: '2026-12-02 00:00:00', is_active: 0 })],
  ]) {
    const { env, s } = await open('rate-setup', { ...PLUS, trip });
    ok(!labels(s).some((x) => x.includes(label(env))), `${name}：出さない`);
    s.unmount();
  }
});

test('線2-b describeSwitchEntry は L・H を渡して決める：同じ通貨の組（国内）は隠す。外国は出す。ホーム通貨が円でない旅行でも、L＝H の時は隠す', () => {
  const { TCORE } = CORES;
  const base = { enabled: true, loaded: true, busy: false, plan: 'pro_plus', consent: 'accepted', device: 'ios', manualRate: 150 };
  const entry = (trip) => TCORE.describeSwitchEntry({ ...base, trip });
  equal(entry(tripRow()).shown, true);
  equal(entry(tripRow({ base_currency: 'JPY', target_currency: 'JPY', manual_rate: 0 })).shown, false);
  equal(entry(tripRow({ base_currency: 'KRW', target_currency: 'KRW', manual_rate: 0 })).shown, false);
  equal(entry(tripRow({ base_currency: 'KRW', target_currency: 'USD' })).shown, true);
  equal(entry(tripRow({ archived_at: '2026-12-02 00:00:00' })).shown, false);
  equal(entry(null).shown, false);
  equal(TCORE.describeSwitchEntry({ ...base, trip: tripRow(), enabled: false }).shown, false);
  equal(TCORE.describeSwitchEntry({ ...base, trip: tripRow(), loaded: false }).shown, false);
});

/* ───────────── 線3：pairValueForCreate・phase・allowMock ───────────── */

async function pressSwitch(env, s) {
  await s.press(L(env, 'fx.switch.toAutoButton'));
  return env.state.lastAlert ?? null;
}

test('線3-a pairValueForCreate へは、急変の印（suspect）つきの保存済みの値をそのまま渡す：印のある L は「確認が先」の行が付く。印が無ければ付かない', async () => {
  const confirmFirst = (env) => L(env, 'fx.create.confirmFirst');
  {
    const { env, s } = await open('rate-setup', { ...PLUS, snapshot: snapshot({ suspect: ['USD'] }) });
    const a = await pressSwitch(env, s);
    ok(a !== null, 'Alert が出る');
    ok(a.message.includes(confirmFirst(env)), `印あり：確認が先 ${a.message}`);
    deepEqual(env.log.refresh, ['stored'], '保存済みの値が使えるので手動の取得は呼ばない');
    s.unmount();
  }
  {
    const { env, s } = await open('rate-setup', { ...PLUS });
    const a = await pressSwitch(env, s);
    ok(a !== null);
    ok(!a.message.includes(confirmFirst(env)), '印なし：付かない');
    ok(a.message.includes(L(env, 'fx.switch.toAutoConfirm', { local: 'USD', rate: 150, home: 'JPY' })), '前に入力したレートは使わなくなる、の行');
    ok(a.message.includes(L(env, 'fx.switch.toAutoValue', { local: 'USD', rate: 150, home: 'JPY', date: '2026-12-03' })), '取得したレートの行');
    s.unmount();
  }
});

test('線3-b 「自動にする」の確認 → 「自動にする」で switchTripToAuto へ渡る値は、保存済みの値から pairValueForCreate が作った組の値（画面が換算に使わない）', async () => {
  const { env, s } = await open('rate-setup', { ...PLUS });
  await pressSwitch(env, s);
  await s.alertPress(1);
  equal(env.log.switchToAuto.length, 1);
  const { id, value } = env.log.switchToAuto[0];
  equal(id, 1);
  equal(value.local, 'USD');
  equal(value.home, 'JPY');
  equal(value.rate, 150);
  equal(value.date, '2026-12-03');
  equal(value.provider, 'frankfurter');
  s.unmount();
});

test('線3-c allowMock は Build の設定だけ（画面・hook に true を書かない）：模擬のスナップショットは allowMock が偽なら使わず（組が無いと出す・書かない）・真なら使う', async () => {
  const mock = snapshot({ provider: 'mock', via: 'mock' });
  {
    const { env, s } = await open('rate-setup', { ...PLUS, snapshot: mock, allowMock: false });
    const a = await pressSwitch(env, s);
    ok(a !== null && (a.title + (a.message ?? '')).includes(L(env, 'fx.create.noPair')), '模擬を許さない Build：使えない値として出す');
    ok(!(a.title ?? '').includes(L(env, 'trip.alert.saveFailed.title')), '失敗の題は付けない（組が無いだけ）');
    equal(env.log.switchToAuto.length, 0, '書かない');
    s.unmount();
  }
  {
    const { env, s } = await open('rate-setup', { ...PLUS, snapshot: mock, allowMock: true });
    const a = await pressSwitch(env, s);
    ok(a !== null && a.buttons.length === 2, '模擬を許す Build（開発用）：確認へ進む');
    await s.alertPress(1);
    equal(env.log.switchToAuto.length, 1);
    s.unmount();
  }
  const hook = SRC('hooks/use-fx-trip-screen.ts');
  ok(/actions\.allowMock\(\)/.test(hook), 'hook は actions.allowMock() から取る');
  ok(!/allowMock\s*:\s*true|allowMock\s*=\s*true/.test(hook + SCREENS['rate-setup'] + SCREENS['trip-edit']), '真の直書きは無い');
});

test('線3-d 同意が無い時の取得の可否は describeCreateFlow の phase（need_consent）で決まる：同意あり＝押せる・同意なし＝押せない（理由つき）。押しても通信しない・書かない', async () => {
  {
    const { env, s } = await open('rate-setup', { ...PLUS, consent: 'absent' });
    const btn = s.ui().pressables.find((p) => p.label.includes(L(env, 'fx.switch.toAutoButton')));
    ok(btn, '出す（理由を見せるため）');
    equal(btn.props.disabled, true, '押せない');
    ok(s.snapshot().some((x) => x.t === 'text' && x.v === L(env, 'fx.switch.needsConsent') || (x.t === 'ThemedText')), '描画はある');
    ok(JSON.stringify(s.snapshot()).includes(L(env, 'fx.switch.needsConsent')), '理由の文が出る');
    s.unmount();
  }
  {
    const { env, s } = await open('rate-setup', { ...PLUS });
    const btn = s.ui().pressables.find((p) => p.label.includes(L(env, 'fx.switch.toAutoButton')));
    equal(btn.props.disabled, false, '同意ありは押せる');
    s.unmount();
  }
  // 核の側：phase が need_consent の時は blocked（同意を勝手に取らない）
  const { TCORE, CORE } = CORES;
  const flow = CORE.describeCreateFlow({ plan: 'pro_plus', consent: 'none', device: 'ios', fetch: 'value', value: null });
  equal(flow.phase, 'need_consent');
  // W-10b2・小-4：同意が途中で無くなった時は、何も起きないように見せず、理由の文を出す
  deepEqual(TCORE.planSwitchPrepared({ flow, value: null, previousManualRate: null, local: 'USD', home: 'JPY' }), { kind: 'blocked', notice: { key: 'fx.switch.needsConsent' } });
});

/* ───────────── 線8：同意を保存しない ───────────── */

test('線8 同意が無い時：「自動にする」は押せず（理由 fx.switch.needsConsent）、押しても同意を保存しない・取得もしない・旅行も書かない。同意を書くのは W-10c の「同意する」だけ', async () => {
  const { env, s } = await open('rate-setup', { ...PLUS, consent: 'absent' });
  const before = { writes: env.log.kvWrites, refresh: [...env.log.refresh] };
  const pressed = await s.press(L(env, 'fx.switch.toAutoButton'));
  equal(pressed, false, '押せない（disabled）');
  equal(env.log.kvWrites, before.writes, '同意を書かない');
  deepEqual(env.log.refresh, before.refresh, '取得しない');
  equal(env.log.switchToAuto.length, 0);
  equal(env.state.lastAlert ?? null, null);
  // どの画面・hook にも saveConsent・revokeConsent の呼び出しが無い
  const code = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\/\/ .*$/gm, '');
  for (const text of [SCREENS['rate-setup'], SCREENS['trip-edit'], SRC('hooks/use-fx-trip-screen.ts')]) ok(!/saveConsent|revokeConsent|writeConsent/.test(code(text)));
  s.unmount();
});

/* ───────────── 線6：確認（急変・目安から外れる値） ───────────── */

const pendingFor = (tripId, over = {}) => ({
  kind: 'confirm', tripId, reason: 'surge', previousRate: 150, guideRate: null,
  value: { rate: 170, local: 'USD', home: 'JPY', date: '2026-12-03', provider: 'frankfurter', fetchedAt: new Date().toISOString() }, ...over,
});

test('線6-a 確認は、確認待ちが今の使用中の旅行のもので・入口が出せる時だけ出る（describeConfirm().shown）。違う旅行・無料版・同意なしでは出ない', async () => {
  const useNew = (env) => L(env, 'fx.confirm.useNew');
  {
    const { env, s } = await open('rate-setup', { ...PLUS, trip: autoTripRow(), pending: pendingFor(1) });
    ok(labels(s).some((x) => x.includes(useNew(env))), '出る');
    s.unmount();
  }
  {
    // 同意が無い時は、確認は出ても「使う」は押せない（`describeConfirm` の access）
    const { env, s } = await open('rate-setup', { ...PLUS, consent: 'absent', trip: autoTripRow(), pending: pendingFor(1) });
    const btn = s.ui().pressables.find((p) => p.label.includes(useNew(env)));
    ok(btn && btn.props.disabled === true, '同意なし：使うは押せない');
    s.unmount();
  }
  for (const [name, scn] of [
    ['別の旅行の待ち', { ...PLUS, trip: autoTripRow(), pending: pendingFor(2) }],
    ['無料版', { ...PLUS, plan: 'free', trip: autoTripRow(), pending: pendingFor(1) }],
    ['出所なし', { ...PLUS, sourceReady: false, trip: autoTripRow(), pending: pendingFor(1) }],
  ]) {
    const { env, s } = await open('rate-setup', scn);
    ok(!labels(s).some((x) => x.includes(useNew(env))), `${name}：出さない`);
    s.unmount();
  }
});

test('線6-b 「新しい値を使う」は hook の decideConfirm → confirmTripAutoRate（1回）だけで書く。画面は setTripAutoRate を持たない', async () => {
  const { env, s } = await open('rate-setup', { ...PLUS, trip: autoTripRow(), pending: pendingFor(1) });
  deepEqual(env.log.refresh, ['stored']);
  await s.press(L(env, 'fx.confirm.useNew'));
  equal(env.log.confirmWrites.length, 1, 'confirmTripAutoRate を1回');
  equal(env.log.confirmWrites[0].id, 1);
  equal(env.log.confirmWrites[0].value.rate, 170);
  deepEqual(env.log.switchToAuto, []);
  deepEqual(env.log.refresh, ['stored'], '書けた時は confirmTripAutoRate が store を読み直すので refresh は足さない（changed・write_error の時だけ足す：6-c）');
  equal(env.state.pendingSurge, null, '確認待ちを消す');
  ok(!labels(s).some((x) => x.includes(L(env, 'fx.confirm.useNew'))), '閉じる');
  s.unmount();
  for (const text of [SCREENS['rate-setup'], SCREENS['trip-edit']]) ok(!/setTripAutoRate|confirmTripAutoRate|setActiveTripAutoRate/.test(text), '画面は書き込みの関数を持たない');
});

test('線6-c 書き込みが条件で外れた（changed＝今の状態が変わった）・投げた（write_error）時：画面に文を出し、refresh(stored) で今の状態へ組み直す。確認は閉じる', async () => {
  for (const [name, trips, key] of [
    ['changed', { confirm: false }, 'fx.confirm.changed'],
    ['write_error', {}, 'fx.confirm.writeError'],
  ]) {
    const env = await makeEnv({ ...PLUS, trip: autoTripRow(), pending: pendingFor(1), screen: 'rate-setup', trips, confirmThrows: name === 'write_error' });
    const s = await loadScreen(SCREENS['rate-setup'], env, 'rate-setup.tsx');
    s.render();
    await s.settle();
    await s.press(L(env, 'fx.confirm.useNew'));
    equal(env.log.confirmWrites.length, 1, name);
    ok(env.log.refresh.filter((r) => r === 'stored').length >= 2, `${name}：stored で組み直す`);
    equal(env.log.alerts.length, 1, `${name}：文を1つ出す`);
    ok(env.log.alerts[0].title.includes(L(env, key)) || (env.log.alerts[0].message ?? '').includes(L(env, key)), `${name}：${key}`);
    s.unmount();
  }
});

test('線6-d 確認を出している間に使用中の旅行が別の旅行に変わったら、確認は閉じる（描画ごとに describeConfirm の shown を見る）。元の旅行に戻れば出る', async () => {
  const { env, s } = await open('rate-setup', { ...PLUS, trip: autoTripRow(), pending: pendingFor(1) });
  const useNew = L(env, 'fx.confirm.useNew');
  ok(labels(s).some((x) => x.includes(useNew)));
  env.state.activeTrip = autoTripRow({ id: 2, name: '台湾' });
  s.render();
  await s.settle();
  ok(!labels(s).some((x) => x.includes(useNew)), '別の旅行になったら閉じる');
  env.state.activeTrip = autoTripRow();
  s.render();
  await s.settle();
  ok(labels(s).some((x) => x.includes(useNew)), '確認待ちの旅行に戻れば出る（確認待ち自体は消えていない）');
  s.unmount();
});

/* ───────────── 線7：換算に使わない・失敗として出さない ───────────── */

test('線7-a 画面・hook は保存済みの値（snapshot）で換算しない：snapshot の値を読む語（rates・fetchedAt の算術・convert）が画面に無く、「自動にする」で書く値は describeCreateFlow を通った組の値だけ', () => {
  for (const [n, text] of [['rate-setup', SCREENS['rate-setup']], ['trip-edit', SCREENS['trip-edit']], ['hook', SRC('hooks/use-fx-trip-screen.ts')]]) {
    ok(!/\.rates\b|snapshot\.rates|convertWith|convertAmount|toHome\(|rate\s*\*\s*amount/.test(text), `${n}：換算しない`);
    ok(!/fx-snapshot-core'/.test(text.replace(/import type[^\n]*\n/g, '')), `${n}：値としては snapshot の部品を取り込まない`);
  }
});

test('線7-b skipped/storage・skipped/trip_changed は失敗として出さない：手動の取得（自動にする）の結果が skipped なら、保存済みの値があれば確認へ進み、失敗の Alert（保存できませんでした）を出さない', async () => {
  for (const reason of ['storage', 'trip_changed', 'not_due', 'platform', 'tier']) {
    const { env, s } = await open('rate-setup', {
      ...PLUS, snapshot: snapshot({ fetchedAt: new Date(Date.now() - 20 * 86400e3).toISOString(), receivedAt: new Date(Date.now() - 20 * 86400e3).toISOString() }),
      refreshResult: (trigger) => (trigger === 'manual' ? { status: 'skipped', reason } : { status: 'skipped', reason: 'not_due' }),
    });
    await pressSwitch(env, s);
    ok(env.log.refresh.includes('manual'), `${reason}：古いので手動の取得`);
    for (const a of env.log.alerts) ok(!a.title.includes(L(env, 'trip.alert.saveFailed.title')), `${reason}：失敗の題を出さない`);
    equal(env.log.switchToAuto.length, 0, '書かない');
    s.unmount();
  }
});

test('線7-c fetchStatusAfterRun：failed・error と、値が1つも無い時だけ failed。skipped（storage・trip_changed ほか）で値があれば value＝失敗にしない', () => {
  const { TCORE } = CORES;
  equal(TCORE.fetchStatusAfterRun('failed', true), 'failed');
  equal(TCORE.fetchStatusAfterRun('error', true), 'failed');
  equal(TCORE.fetchStatusAfterRun('skipped', true), 'value');
  equal(TCORE.fetchStatusAfterRun('fetched', true), 'value');
  equal(TCORE.fetchStatusAfterRun('skipped', false), 'failed');
});

/* ───────────── その他：hook の約束 ───────────── */

test('hook：入口が出せない間は、どの操作も何もしない（読まない・書かない・取得しない）', async () => {
  const { env, s } = await open('rate-setup', { ...PLUS, plan: 'free' });
  equal(env.log.kvReads + env.log.kvWrites + env.log.refresh.length, 0);
  ok(!labels(s).some((x) => x.includes(L(env, 'fx.switch.toAutoButton'))));
  s.unmount();
});

test('自動の旅行（rate-setup）：出所の行を出し、手入力の欄は「手動に切り替える」を押すまで出ない。押して保存すると switchTripToManual へ渡り、editTrip の manual_rate は使わない', async () => {
  const { env, s } = await open('rate-setup', { ...PLUS, trip: autoTripRow() });
  const toManual = L(env, 'fx.switch.toManualButton');
  ok(labels(s).some((x) => x.includes(toManual)), '「手動に切り替える」がある');
  equal(s.ui().inputs.length, 0, '手入力の欄は無い');
  await s.press(toManual);
  equal(s.ui().inputs.length, 1, '押したら欄が出る');
  await s.type(0, '152.5');
  await s.press(-1 + s.ui().pressables.length);
  deepEqual(env.log.switchToManual, [{ id: 1, rate: 152.5 }]);
  deepEqual(env.log.editTrip, [], 'editTrip の manual_rate は使わない');
  s.unmount();
});

/* ───────────── 追加：読み終えるまで・7日超・R3・自動の旅行の編集・文の組み立て ───────────── */

const DAY = 86400e3;
const daysAgoIso = (n) => new Date(Date.now() - n * DAY).toISOString();

test('読み終えるまで（端末の状態を読む前）は「自動にする」を出さない（同意の有無が分からない間に押させない）。読み終えたら出る', async () => {
  const env = await makeEnv({ ...PLUS, screen: 'rate-setup' });
  const s = await loadScreen(SCREENS['rate-setup'], env, 'rate-setup.tsx');
  s.render();
  ok(!labels(s).some((x) => x.includes(L(env, 'fx.switch.toAutoButton'))), '最初の描画では出さない');
  await s.settle();
  ok(labels(s).some((x) => x.includes(L(env, 'fx.switch.toAutoButton'))), '読み終えたら出る');
  s.unmount();
});

// PX-05（設計 :608「Pro → 無料版：値が7日を超えたら確認の後に使え」）：「古いことを承知で使う」は通信しないので、無料版・出所なしでも効く。
// 前は入口が出せる時だけ真にしていて、下がった人は確かめても使えなかった。印が無ければ偽のまま
test('7日超を確かめて使う：確かめた印は、プランにも出所にも依らず効く', async () => {
  for (const [name, scn, expected] of [
    ['Pro+', { ...PLUS, staleConfirmed: true, trip: autoTripRow() }, true],
    ['無料版', { ...PLUS, plan: 'free', staleConfirmed: true, trip: autoTripRow() }, true],
    ['出所なし', { ...PLUS, sourceReady: false, staleConfirmed: true, trip: autoTripRow() }, true],
    ['確かめていない', { ...PLUS, staleConfirmed: false, trip: autoTripRow() }, false],
  ]) {
    const { env, s } = await open('rate-setup', scn);
    const last = env.log.hooks.filter((h) => h[0] === 'resolved').at(-1);
    equal(last[1], expected, name);
    s.unmount();
  }
});

test('「古いことを承知で使う」：取得から7日を超えた自動の旅行にだけ出て、押すとその旅行・その取得日時で確かめを記録する（hook の confirmStale）', async () => {
  const fetchedAt = daysAgoIso(10);
  const { env, s } = await open('rate-setup', { ...PLUS, trip: autoTripRow({ auto_rate_fetched_at: fetchedAt }) });
  const use = L(env, 'fx.staleNotice.use');
  ok(labels(s).some((x) => x.includes(use)), '出る');
  await s.press(use);
  deepEqual(env.log.confirmStale, [[1, fetchedAt]]);
  s.unmount();
  const fresh = await open('rate-setup', { ...PLUS, trip: autoTripRow() });
  ok(!labels(fresh.s).some((x) => x.includes(L(fresh.env, 'fx.staleNotice.use'))), '新しい値には出さない');
  fresh.s.unmount();
});

test('R3（自動の行に手入力の値）：「自動に戻す」「手動のまま使う」を出し、手入力の欄を出す。同意が無い間「自動に戻す」は押せない。「自動にする」の通常の入口は出さない', async () => {
  const r3 = autoTripRow({ manual_rate: 150 });
  {
    const { env, s } = await open('rate-setup', { ...PLUS, trip: r3 });
    ok(labels(s).some((x) => x.includes(L(env, 'fx.mixed.backToAuto'))));
    ok(labels(s).some((x) => x.includes(L(env, 'fx.mixed.keepManual'))));
    ok(!labels(s).some((x) => x.includes(L(env, 'fx.switch.toAutoButton'))), '通常の入口は出さない');
    equal(s.ui().inputs.length, 1, '手入力の欄がある');
    const back = s.ui().pressables.find((p) => p.label.includes(L(env, 'fx.mixed.backToAuto')));
    equal(back.props.disabled, false);
    s.unmount();
  }
  {
    const { env, s } = await open('rate-setup', { ...PLUS, consent: 'absent', trip: r3 });
    const back = s.ui().pressables.find((p) => p.label.includes(L(env, 'fx.mixed.backToAuto')));
    equal(back.props.disabled, true, '同意が無い間は押せない');
    s.unmount();
  }
});

test('確認で「手動で入力」：手入力の欄が出て空になる（rate-setup の自動の旅行）', async () => {
  const { env, s } = await open('rate-setup', { ...PLUS, trip: autoTripRow(), pending: pendingFor(1) });
  equal(s.ui().inputs.length, 0);
  await s.press(L(env, 'fx.confirm.manual'));
  equal(s.ui().inputs.length, 1, '欄が出る');
  equal(s.ui().inputs[0].value ?? '', '');
  s.unmount();
});

test('自動の旅行の編集（trip-edit）：レートの入力欄を出さず、自動の値の1行を出す。「レートの設定へ」は使用中の旅行だけ。押すと /rate-setup へ', async () => {
  const manual = await open('trip-edit', { ...PLUS });
  const manualInputs = manual.s.ui().inputs.length;
  manual.s.unmount();
  {
    const { env, s } = await open('trip-edit', { ...PLUS, trip: autoTripRow() });
    equal(s.ui().inputs.length, manualInputs - 1, 'レートの欄が1つ減る');
    ok(JSON.stringify(s.snapshot()).includes(L(env, 'fx.edit.autoSummary', { local: 'USD', home: 'JPY' })), '自動の値の1行');
    await s.press(L(env, 'fx.edit.toRateSetup'));
    deepEqual(env.log.router, [['push', '/rate-setup']]);
    s.unmount();
  }
  {
    const { env, s } = await open('trip-edit', { ...PLUS, trip: autoTripRow({ is_active: 0 }), activeTripId: 99 });
    const env2 = env;
    env2.state.activeTrip = tripRow({ id: 99 });
    s.render();
    await s.settle();
    ok(!labels(s).some((x) => x.includes(L(env, 'fx.edit.toRateSetup'))), '使用中でない旅行には出さない');
    s.unmount();
  }
});

test('自動の旅行の保存：名前・予算・日付だけを送り、保存の結果が「レートは変えられない」「壊れた値」なら文を出して閉じない。L を変える確認は自動の旅行の文', async () => {
  for (const [name, outcome, key] of [
    ['locked', { ok: false, reason: 'auto_trip_rate_locked' }, 'fx.edit.rateLocked'],
    ['invalid', { ok: false, reason: 'invalid_auto_rate' }, 'fx.edit.invalidAutoRate'],
    ['broken', null, 'fx.edit.brokenValue'],
  ]) {
    const { env, s } = await open('trip-edit', { ...PLUS, trip: autoTripRow(), trips: { editOutcome: outcome } });
    await s.type(0, '別の名前');
    await s.press('変更を保存');
    equal(env.log.editTrip.length, 1, name);
    deepEqual(Object.keys(env.log.editTrip[0].fields).sort(), ['budget_jpy', 'ended_at', 'name', 'started_at'], name);
    equal(env.log.alerts.length, 1, name);
    ok((env.log.alerts[0].message ?? '').includes(L(env, key)), `${name}：${key}`);
    ok(!env.log.router.includes('back'), `${name}：閉じない`);
    s.unmount();
  }
  const { env, s } = await open('trip-edit', { ...PLUS, trip: autoTripRow() });
  await s.press('EUR');
  await s.press('変更を保存');
  ok((env.state.lastAlert?.message ?? '').includes(L(env, 'fx.edit.localChangeConfirm')), 'L を変える確認は自動の旅行の文');
  s.unmount();
});

test('文の組み立て（fxTextToString）：rate は端末の小数点で書き、keyParams（出所の名前）は表示言語へ訳してから差し込む。ほかの値はそのまま', async () => {
  const { FXTEXT } = await import('../../tools/test-helpers/screen-env-w10b.mjs').then((m) => ({ FXTEXT: m.CORES.FXTEXT }));
  const env = await makeEnv({ ...PLUS });
  equal(FXTEXT.fxTextToString(env.t, { key: 'fx.switch.toAutoValue', params: { local: 'USD', rate: 1234.5, home: 'JPY', date: '2026-12-03' } }, ','), L(env, 'fx.switch.toAutoValue', { local: 'USD', rate: '1234,5', home: 'JPY', date: '2026-12-03' }));
  const prov = FXTEXT.fxTextToString(env.t, { key: 'fx.provenance.auto', params: { date: '2026-12-03' }, keyParams: { provider: 'fx.provider.ecb' } }, '.');
  ok(prov.includes(L(env, 'fx.provider.ecb')) && prov.includes('2026-12-03'), prov);
  ok(!prov.includes('fx.provider.ecb'), '訳してから差し込む');
});

/* ───────────── 追加（変異検査で見つかった穴） ───────────── */

test('「自動にする」の手動の取得：失敗は「保存できませんでした」の題つきで出す（失敗として）・取得できても値が無ければ失敗。書かない', async () => {
  for (const result of [{ status: 'failed', error: 'network' }, { status: 'error' }]) {
    const { env, s } = await open('rate-setup', { ...PLUS, snapshot: null, refreshResult: (t) => (t === 'manual' ? result : { status: 'skipped', reason: 'not_due' }) });
    await pressSwitch(env, s);
    ok(env.log.refresh.includes('manual'), '保存済みの値が無いので手動の取得');
    equal(env.log.alerts.length, 1, JSON.stringify(result));
    equal(env.log.alerts[0].title, L(env, 'trip.alert.saveFailed.title'), '失敗の題');
    ok((env.log.alerts[0].message ?? '').includes(L(env, 'fx.create.failed')));
    equal(env.log.switchToAuto.length, 0);
    s.unmount();
  }
});

test('「自動にする」の手動の取得の最中に同意が無くなった（結果が skipped/consent）：失敗にせず「同意が要る」の文だけ出す。書かない', async () => {
  const { env, s } = await open('rate-setup', { ...PLUS, snapshot: null, refreshResult: (t) => (t === 'manual' ? { status: 'skipped', reason: 'consent' } : { status: 'skipped', reason: 'not_due' }) });
  await pressSwitch(env, s);
  equal(env.log.alerts.length, 1);
  equal(env.log.alerts[0].title, L(env, 'fx.switch.needsConsent'), '同意が要る（失敗の題ではない）');
  equal(env.log.switchToAuto.length, 0);
  s.unmount();
});

test('通信しない反映が投げても、画面は何も投げない（確認の決めの後・開いた時。unhandledRejection が出ない）', async () => {
  const seen = [];
  const on = (e) => seen.push(e);
  process.on('unhandledRejection', on);
  try {
    const { env, s } = await open('rate-setup', { ...PLUS, trip: autoTripRow(), pending: pendingFor(1), trips: { confirm: false }, refreshResult: () => { throw new Error('boom'); } });
    await s.press(L(env, 'fx.confirm.useNew'));
    await new Promise((r) => setTimeout(r, 20));
    s.unmount();
  } finally {
    process.off('unhandledRejection', on);
  }
  deepEqual(seen.map(String), []);
});

test('出所の行の古さ：7日を超えた値は「◯日前」の日数を差し込んだ文で出る', async () => {
  const { env, s } = await open('rate-setup', { ...PLUS, trip: autoTripRow({ auto_rate_fetched_at: daysAgoIso(10) }) });
  ok(JSON.stringify(s.snapshot()).includes(JSON.stringify(L(env, 'fx.staleNotice.needsConfirmation', { count: 10 })).slice(1, -1)), '10日前');
  s.unmount();
});

test('自動の旅行（手入力の欄が無い間）：下のボタンは「戻る」で押せる。押すと何も書かずに戻る（保存の条件に進まない）', async () => {
  const { env, s } = await open('rate-setup', { ...PLUS, trip: autoTripRow() });
  const last = s.ui().pressables.at(-1);
  ok(last.label.includes(L(env, 'common.back')), last.label);
  equal(last.props.disabled === true, false, '押せる');
  await s.press(s.ui().pressables.length - 1);
  deepEqual(env.log.router, ['back']);
  deepEqual(env.log.switchToManual, []);
  deepEqual(env.log.editTrip, []);
  s.unmount();
});
