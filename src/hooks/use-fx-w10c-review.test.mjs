/**
 * W-10c 独立検品への対応の試験（中-1・中-2・中-4・中-5・中-6・小-2・小-3・小-4・小-5・小-8）。
 * `use-fx-w10c.test.mjs` と同じ土台（本物の画面・hook・核を、偽の React・部品・依存・数える置き場で動かす）。
 *
 *  中-1  同意の画面：書き込みの最中に閉じられても `router.back()` を二重に呼ばない／「同意しない」は書いている間は押せない
 *  中-2・小-3  設定の画面：書き込みの結果の文は、読み直した状態と食い違ったら消える（取り消しの失敗→同意し直した・定期更新の失敗→値が変わった）
 *  中-4  設定の hook の押した時の門・同じ tick の2度押し・書き込み中の disabled／設定の画面の各行（最後の取得・次の自動更新・取得元・状態・プランの注・出典）／
 *        旅行の画面の同意への道（再取得のリンク・R3 のバナー・手動に切り替えた後のヒント）／本物の `use-fx-line`／書き込みの始めに前の文を消す
 *  中-5  同意の画面にも出典（Frankfurter・ECB の2行それぞれ）を出す
 *  中-6  H-2：同意が済んでいて定期更新が未設定の Pro+ は、設定の画面から同意の画面へ進んで設定できる
 *  小-2  読みの世代：古い読みの結果が、書いた直後の状態を上書きしない（設定・同意）
 *  小-4  同意が無い時の「自動で取得する」off は何も書かない／小-8 定期更新の `not_allowed` は「定期更新は Pro+ だけ」の文
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';

const { makeEnv, loadScreen, tripRow, autoTripRow, snapshot, CORES } = await import('../../tools/test-helpers/screen-env-w10b.mjs');
const { real, loadModuleText, readSrc } = await import('../../tools/test-helpers/screen-harness-w10b.mjs');
const { FX_KEYS } = CORES.CORE;

const SCREENS = { 'fx-consent': readSrc('app/fx-consent.tsx'), 'fx-settings': readSrc('app/fx-settings.tsx'), 'rate-setup': readSrc('app/rate-setup.tsx') };
const sleep = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const HOUR = 3600e3;
const ON = { plan: 'pro_plus', sourceReady: true, consent: 'absent', snapshot: snapshot() };

async function open(name, scn, options) {
  const env = await makeEnv({ trip: tripRow(), ...scn, screen: name });
  const s = await loadScreen(options?.text ?? SCREENS[name], env, `${name}.tsx`, options);
  s.render();
  await s.settle();
  return { env, s };
}
const L = (env, key, params) => env.t(key, params);
const shown = (s, text) => JSON.stringify(s.snapshot()).includes(JSON.stringify(text).slice(1, -1));
const switches = (s) => s.ui().switches ?? [];
const pressable = (s, text) => s.ui().pressables.find((p) => p.label.includes(text));
const pushes = (env) => env.log.router.filter((r) => Array.isArray(r) && r[0] === 'push').map((r) => r[1]);
const backs = (env) => env.log.router.filter((r) => r === 'back').length;
/** `env.actions` の関数を、解放されるまで止める（`await held` の後で元の関数を呼ぶ） */
function hold(env, name) {
  let release;
  const held = new Promise((r) => { release = r; });
  const orig = env.actions[name];
  env.actions[name] = async (...args) => { await held; return orig(...args); };
  return release;
}
/** 次の読み（`readView`）を1回だけ、値を取った後で止める（遅れて届く古い読みを作る） */
function holdNextRead(env) {
  let release;
  const held = new Promise((r) => { release = r; });
  const orig = env.actions.readView;
  let armed = true;
  env.actions.readView = async (...args) => {
    const v = await orig(...args);
    if (armed) { armed = false; await held; }
    return v;
  };
  return release;
}
const fmt = (env, iso) => CORES.INSTANT.formatInstantText(iso, { now: new Date(), t: env.t, clock: '24h', language: 'ja', offsetAt: () => 540 });

const PROBE_CONSENT = `
import { useFxConsentScreen } from '@/hooks/use-fx-consent-screen';
export const box = { current: null };
export default function Probe() { box.current = useFxConsentScreen(); return null; }
`;
const PROBE_SETTINGS = `
import { useFxSettingsScreen } from '@/hooks/use-fx-settings-screen';
export const box = { current: null };
export default function Probe() { box.current = useFxSettingsScreen(); return null; }
`;

/* ───────────── 中-1：同意の画面を書き込みの最中に閉じる ───────────── */

test('中-1 同意の画面：書き込みの最中に閉じられても（unmount）、書けた後に router.back() をもう一度呼ばない。「同意しない」は書いている間は押せない（2026-12-06：Pro+ の同意は常に明示の選び（H-X42 §3 の同意の管理）：選んでから押す）', async () => {
  const { env, s } = await open('fx-consent', ON);
  await s.press(L(env, 'fx.consent.periodicUse')); // 2026-12-06：Pro+ の同意は常に明示の選び（H-X42 §3 の同意の管理）：選んでから押す
  const release = hold(env, 'saveConsent');
  pressable(s, L(env, 'fx.consent.accept')).props.onPress();
  await s.settle();
  equal(pressable(s, L(env, 'fx.consent.decline')).props.disabled, true, '書いている間は「同意しない」を押せない');
  equal(await s.press(L(env, 'fx.consent.decline')), false);
  equal(backs(env), 0);
  equal(pressable(s, L(env, 'fx.consent.periodicUse')).props.disabled, true, '定期更新の選びも、書いている間は動かせない');
  equal(pressable(s, L(env, 'fx.consent.periodicSkip')).props.disabled, true, '定期更新の選びも、書いている間は動かせない');
  // OS の戻る・スワイプで画面が閉じられた
  s.unmount();
  release();
  await sleep(30);
  equal(env.log.consentWrites.length, 1, '書き込みは1回');
  equal(backs(env), 0, '閉じた画面からもう一度 back を呼ばない');
});

test('中-1b 同意の画面の hook：閉じた後に書けても done を返さない（画面が開いている時は、書けた時だけ done）（2026-12-06：Pro+ の同意は常に明示の選び（H-X42 §3 の同意の管理）：選んでから押す）', async () => {
  const closed = await open('fx-consent', ON, { text: PROBE_CONSENT });
  closed.s.mod.box.current.setPeriodic(true); // 2026-12-06：Pro+ の同意は常に明示の選び（H-X42 §3 の同意の管理）：選んでから押す
  await closed.s.settle();
  const release = hold(closed.env, 'saveConsent');
  const pending = closed.s.mod.box.current.accept();
  await closed.s.settle();
  closed.s.unmount();
  release();
  deepEqual(await pending, { done: false });
  const live = await open('fx-consent', ON, { text: PROBE_CONSENT });
  live.s.mod.box.current.setPeriodic(true);
  await live.s.settle();
  deepEqual(await live.s.mod.box.current.accept(), { done: true });
  live.s.unmount();
});

/* ───────────── 中-2・小-3：書き込みの文は、読み直した状態と食い違ったら消える ───────────── */

test('中-2 設定の画面：取り消しの失敗の文は、同意の画面で同意し直して戻ったら消える（何も変わっていなければ残る）', async () => {
  const { env, s } = await open('fx-settings', { ...ON, consent: 'present', periodicUpdate: true, writeFails: { revoke: true } });
  await s.press(L(env, 'fx.settings.revoke'));
  ok(shown(s, L(env, 'fx.consent.revokeFailed')), '失敗の文');
  equal(switches(s)[0].value, false, '読み直した結果：同意なし（このアプリが動いている間）');
  await s.refocus();
  ok(shown(s, L(env, 'fx.consent.revokeFailed')), '何も変わらずに戻っただけなら文は残る');
  // 同意の画面で「同意する」を押した（取り消しの失敗の印は、書けた同意で上書きされる）
  env.scn.writeFails = {};
  await env.storage.writeConsent({ version: 1, acceptedAt: new Date().toISOString() }, true);
  await s.refocus();
  equal(switches(s)[0].value, true, '同意が戻った');
  ok(!shown(s, L(env, 'fx.consent.revokeFailed')), '同意し直したら、取り消しを保存できなかったという文は消える');
  s.unmount();
});

test('小-3 設定の画面：定期更新の失敗の文は、値が変わったら（遅れて書き込みが届いた・別の道で変わった）消える。変わっていなければ残る', async () => {
  const { env, s } = await open('fx-settings', { ...ON, consent: 'present', periodicUpdate: true, writeFails: { periodic: true } });
  await s.toggle(1, false);
  ok(shown(s, L(env, 'fx.consent.periodicSaveFailed')), '失敗の文');
  equal(switches(s)[1].value, true, '書けていないので前の値');
  await s.refocus();
  ok(shown(s, L(env, 'fx.consent.periodicSaveFailed')), '値が変わっていなければ残る');
  env.scn.writeFails = {};
  await env.storage.writePeriodicUpdate(false);
  await s.refocus();
  equal(switches(s)[1].value, false, '読み直した値');
  ok(!shown(s, L(env, 'fx.consent.periodicSaveFailed')), '値が変わったら、保存できなかったという文は消える');
  s.unmount();
});

test('中-4 S07 設定の画面：次の書き込みを始めた時点で前の結果の文を消す（書き込みの最中に、前の失敗の文を出し続けない）', async () => {
  const { env, s } = await open('fx-settings', { ...ON, consent: 'present', periodicUpdate: true, writeFails: { periodic: true } });
  await s.toggle(1, false);
  ok(shown(s, L(env, 'fx.consent.periodicSaveFailed')), '1回目は失敗');
  env.scn.writeFails = {};
  const release = hold(env, 'setPeriodicUpdate');
  switches(s)[1].onValueChange(false);
  await s.settle();
  ok(!shown(s, L(env, 'fx.consent.periodicSaveFailed')), '2回目の書き込みの最中は、前の失敗の文を消している');
  release();
  await s.settle();
  ok(!shown(s, L(env, 'fx.consent.periodicSaveFailed')));
  equal(switches(s)[1].value, false);
  s.unmount();
});

test('小-8 設定の画面：定期更新の書き込みが not_allowed の時は、「自動取得は Pro 以上」ではなく「定期更新は Pro+ だけ」の文を出す', async () => {
  const { env, s } = await open('fx-settings', { ...ON, consent: 'present', periodicUpdate: true });
  // 切り替えの最中にプランが変わった形：書き込みは not_allowed。読み直した時は、Pro+ に戻れば切り替えられるようになるので、ここでは値が読めない（スイッチなし）形にして文を見る
  env.actions.setPeriodicUpdate = async () => { env.scn.periodicUpdate = null; return { ok: false, reason: 'not_allowed' }; };
  await s.toggle(1, false);
  // Pro+ の公開の門が閉じている間は、どちらの文も出さない（質問票 74-7）。開いている時は、下の核の試験と use-fx-w10c の S9
  ok(!shown(s, L(env, 'fx.settings.periodicProPlusOnly')), '閉じている間は出さない');
  ok(!shown(s, L(env, 'fx.result.needsPlan')), '「自動取得は Pro 以上」は出さない');
  s.unmount();
});

test('小-8 設定の画面：Pro+ の公開の門が開いていれば、書き込みが断られた時に「定期更新は Pro+ だけ」と出す（3 つの開き方のどれでも）', async () => {
  for (const open_ of ['SHOW_PRO_PLUS', 'DEV_PRO_PLUS_PREVIEW', 'PRO_PLUS_QA']) {
    const flags = { SHOW_PRO_PLUS: false, DEV_PRO_PLUS_PREVIEW: false, PRO_PLUS_QA: false, [open_]: true };
    const { env, s } = await open('fx-settings', { ...ON, consent: 'present', periodicUpdate: true }, { extraModules: { '@/config/feature-flags': flags } });
    env.actions.setPeriodicUpdate = async () => { env.scn.periodicUpdate = null; return { ok: false, reason: 'not_allowed' }; };
    await s.toggle(1, false);
    ok(shown(s, L(env, 'fx.settings.periodicProPlusOnly')), open_);
    s.unmount();
  }
});

/* ───────────── 小-2：読みの世代 ───────────── */

test('小-2 設定の画面：遅れて届いた古い読みで、書いた直後の状態を上書きしない', async () => {
  const { env, s } = await open('fx-settings', { ...ON, consent: 'present', periodicUpdate: true });
  const release = holdNextRead(env);
  await s.refocus(); // 古い読み：同意あり。値を取って止まる
  await s.press(L(env, 'fx.settings.revoke')); // 取り消し→読み直し（新しい読み：同意なし）
  equal(switches(s)[0].value, false, '取り消した後の状態');
  release();
  await s.settle();
  equal(switches(s)[0].value, false, '古い読み（同意あり）が後から届いても戻さない');
  equal(pressable(s, L(env, 'fx.settings.revoke')), undefined);
  s.unmount();
});

test('小-2 同意の画面：遅れて届いた古い読み（同意なし）で、同意を書いた直後の「同意済みです」を戻さない（2026-12-06：Pro+ の同意は常に明示の選び（H-X42 §3 の同意の管理）：選んでから押す）', async () => {
  const { env, s } = await open('fx-consent', ON, { text: PROBE_CONSENT });
  const box = s.mod.box;
  ok(box.current.view.show, '同意の説明が出ている');
  const release = holdNextRead(env);
  const stale = box.current.reload(); // 古い読み：まだ同意なし。値を取って止まる
  await sleep(5);
  box.current.setPeriodic(true); // 2026-12-06：Pro+ の同意は常に明示の選び（H-X42 §3 の同意の管理）：選んでから押す
  await s.settle();
  deepEqual(await box.current.accept(), { done: true });
  await s.settle();
  equal(box.current.view.already, true);
  release();
  await stale;
  await s.settle();
  equal(box.current.view.already, true, '古い読みが後から届いても戻さない');
  equal(box.current.view.show, false);
  s.unmount();
});

/* ───────────── 小-4・中-4：設定の hook の門・2度押し・書き込み中の disabled ───────────── */

test('小-4 設定の hook：同意が無い時の「自動で取得する」off は何も書かない（blocked）', async () => {
  const { env, s } = await open('fx-settings', { ...ON, consent: 'absent' }, { text: PROBE_SETTINGS });
  equal(await s.mod.box.current.toggleAutoFetch(false), 'blocked');
  equal(env.log.consentWrites.length, 0);
  equal(env.log.kvWrites, 0);
  s.unmount();
});

test('中-4 A1・A2 設定の hook：押した時にも入口の門を見る（読み込みの後に出所が外れた時は、取り消しも定期更新も書かない）', async () => {
  const { env, s } = await open('fx-settings', { ...ON, consent: 'present', periodicUpdate: true }, { text: PROBE_SETTINGS });
  const hook = s.mod.box.current;
  equal(hook.view.periodic.control, 'switch');
  env.scn.sourceReady = false; // 描画の後に出所が外れた（画面はまだ前の見え方）
  equal(await hook.toggleAutoFetch(false), 'blocked');
  equal(await hook.setPeriodic(false), 'blocked');
  equal(env.log.consentWrites.length, 0, '取り消しを書かない');
  equal(env.log.periodicWrites.length, 0, '定期更新を書かない');
  s.unmount();
});

test('中-4 A5 設定の hook：定期更新のスイッチが無い時（保存してある値が無い・読めない）は、setPeriodic を直に呼んでも書かない', async () => {
  const { env, s } = await open('fx-settings', { ...ON, consent: 'present', periodicUpdate: null }, { text: PROBE_SETTINGS });
  equal(s.mod.box.current.view.periodic.control, 'none');
  equal(await s.mod.box.current.setPeriodic(true), 'blocked');
  equal(env.log.periodicWrites.length, 0);
  s.unmount();
});

test('中-4 C3 同意の hook：同意の説明を出していない時（同意済み）は、accept() を直に呼んでも書かない（accept.enabled が show の時だけ真＝重ねた守りで、変異としては等しい）', async () => {
  const { env, s } = await open('fx-consent', { ...ON, consent: 'present', periodicUpdate: true }, { text: PROBE_CONSENT });
  equal(s.mod.box.current.view.show, false);
  deepEqual(await s.mod.box.current.accept(), { done: false });
  equal(env.log.consentWrites.length, 0);
  s.unmount();
});

test('中-4 A3 設定の画面：定期更新のスイッチの同じ tick の2度押しでも書き込みは1回', async () => {
  const { env, s } = await open('fx-settings', { ...ON, consent: 'present', periodicUpdate: true });
  const sw = switches(s)[1];
  sw.onValueChange(false);
  sw.onValueChange(false);
  await s.settle();
  equal(env.log.periodicWrites.length, 1);
  s.unmount();
});

test('中-4 B1・B2 設定の画面：書き込みの間は、取り消しのボタン・自動取得のスイッチ・定期更新のスイッチを押せない（disabled）。終われば押せる', async () => {
  const { env, s } = await open('fx-settings', { ...ON, consent: 'present', periodicUpdate: true });
  const release = hold(env, 'setPeriodicUpdate');
  switches(s)[1].onValueChange(false);
  await s.settle();
  equal(pressable(s, L(env, 'fx.settings.revoke')).props.disabled, true, '取り消しのボタン');
  equal(switches(s)[0].disabled, true, '自動取得のスイッチ');
  equal(switches(s)[1].disabled, true, '定期更新のスイッチ');
  release();
  await s.settle();
  equal(pressable(s, L(env, 'fx.settings.revoke')).props.disabled, false);
  equal(switches(s)[0].disabled, false);
  equal(switches(s)[1].disabled, false);
  s.unmount();
});

/* ───────────── 中-5：同意の画面にも出典 ───────────── */

test('中-5 a・中-4 V07 同意の画面：出典の2行（Frankfurter・ECB）を、それぞれの文で出す。同意済みの時は出さない', async () => {
  const { env, s } = await open('fx-consent', ON);
  ok(shown(s, L(env, 'fx.attribution.frankfurter')), 'Frankfurter の行');
  ok(shown(s, L(env, 'fx.attribution.ecb')), 'ECB の行');
  s.unmount();
  const done = await open('fx-consent', { ...ON, consent: 'present', periodicUpdate: true });
  ok(!shown(done.s, L(done.env, 'fx.attribution.frankfurter')));
  done.s.unmount();
});

test('中-4 V07 設定の画面：出典の2行（Frankfurter・ECB）を、それぞれの文で出す（取得元が Frankfurter でも ECB の行を出す）', async () => {
  const { env, s } = await open('fx-settings', { ...ON, consent: 'present', periodicUpdate: true });
  ok(shown(s, L(env, 'fx.attribution.frankfurter')), 'Frankfurter の行');
  ok(shown(s, L(env, 'fx.attribution.ecb')), 'ECB の行');
  s.unmount();
});

/* ───────────── 中-4：設定の画面の各行 ───────────── */

test('中-4 B3・B5 設定の画面：最後の取得・次の自動更新・取得元・状態・取り消しの説明を出す', async () => {
  const ok1 = new Date(Date.now() - HOUR).toISOString();
  const { env, s } = await open('fx-settings', {
    ...ON, consent: 'present', periodicUpdate: true, trip: autoTripRow(), snapshot: snapshot(), stateOver: { lastAttemptAt: ok1, lastSuccessAt: ok1 },
  });
  ok(shown(s, L(env, 'fx.settings.lastFetch', { time: fmt(env, ok1) })), '最後の取得');
  const next = new Date(Date.parse(ok1) + 12 * HOUR).toISOString();
  ok(shown(s, L(env, 'fx.settings.nextAuto', { time: fmt(env, next) })), '次の自動更新（最後の成功から12時間後）');
  ok(shown(s, L(env, 'fx.settings.provider', { provider: L(env, FX_KEYS.providerFrankfurter) })), '取得元');
  ok(shown(s, L(env, FX_KEYS.settingsStatusOk)), '状態');
  ok(shown(s, L(env, 'fx.settings.revokeBody')), '取り消しの説明');
  s.unmount();
  // Pro で定期更新の設定が残っている：プランの注
  const pro = await open('fx-settings', { ...ON, plan: 'pro', consent: 'present', periodicUpdate: true });
  ok(shown(pro.s, L(pro.env, 'fx.settings.periodicStopped')), 'プランの注');
  pro.s.unmount();
});

test('小-6 設定の画面：「次の自動更新」は、過ぎた時刻（次に開いた時に試す）の時は出さない', async () => {
  const old = new Date(Date.now() - 20 * HOUR).toISOString();
  const { env, s } = await open('fx-settings', { ...ON, consent: 'present', periodicUpdate: true, trip: autoTripRow(), snapshot: snapshot(), stateOver: { lastAttemptAt: old, lastSuccessAt: old } });
  ok(shown(s, L(env, 'fx.settings.lastFetch', { time: fmt(env, old) })), '最後の取得は出す');
  ok(!shown(s, L(env, 'fx.settings.nextAuto', { time: fmt(env, new Date(Date.parse(old) + 12 * HOUR).toISOString()) })), '過ぎた時刻は出さない');
  equal(JSON.stringify(s.snapshot()).includes(L(env, 'fx.settings.nextAuto', { time: '' }).split('：')[0]), false, '次の自動更新の行そのものが無い');
  s.unmount();
});

/* ───────────── 中-6：H-2 ───────────── */

test('中-6 H-2 設定の画面：同意があり定期更新が未設定の Pro+ は「設定されていません」と「定期更新を設定する」を出す。押すと同意の画面へ進む（書かない）', async () => {
  const scn = { ...ON, consent: 'present', periodicUpdate: null };
  const { env, s } = await open('fx-settings', scn);
  ok(shown(s, L(env, 'fx.settings.periodicUnset')), '設定されていません');
  equal(switches(s).length, 1, '定期更新のスイッチは出さない');
  ok(pressable(s, L(env, 'fx.settings.periodicSetup')), '設定するボタン');
  await s.press(L(env, 'fx.settings.periodicSetup'));
  deepEqual(pushes(env), ['/fx-consent']);
  equal(env.log.kvWrites, 0, '押しただけでは書かない');
  s.unmount();
  // 出さない組：値がある・Pro・同意なし
  for (const over of [{ periodicUpdate: true }, { periodicUpdate: false }, { plan: 'pro' }, { consent: 'absent' }]) {
    const w = await open('fx-settings', { ...scn, ...over });
    equal(pressable(w.s, L(w.env, 'fx.settings.periodicSetup')), undefined, JSON.stringify(over));
    w.s.unmount();
  }
});

test('中-6 H-2 設定の hook：「定期更新を設定する」の門（出している時だけ consent・書き込み中や出所が外れた時は blocked）', async () => {
  const { env, s } = await open('fx-settings', { ...ON, consent: 'present', periodicUpdate: null }, { text: PROBE_SETTINGS });
  const hook = s.mod.box.current;
  equal(hook.openPeriodicSetup(), 'consent');
  env.scn.sourceReady = false;
  equal(hook.openPeriodicSetup(), 'blocked');
  s.unmount();
  const known = await open('fx-settings', { ...ON, consent: 'present', periodicUpdate: true }, { text: PROBE_SETTINGS });
  equal(known.s.mod.box.current.openPeriodicSetup(), 'blocked', '値がある時は出していない');
  known.s.unmount();
});

test('小-3(a) 同意の hook（2026-12-06：Pro+ の同意は常に明示の選び＝H-X42 §3 の同意の管理）：選ぶ前（未選択）は、accept() を直に呼んでも書かない。選んだ後は書く（押せない見た目だけでなく、hook の守り）', async () => {
  for (const [label, scn] of [['初めての同意', { ...ON, consent: 'absent' }], ['取り消しの後・再同意（保存してある値なし）', { ...ON, consent: 'absent', periodicUpdate: null }], ['版が古い再同意', { ...ON, consent: 'outdated', periodicUpdate: false }], ['定期更新を設定する', { ...ON, consent: 'present', periodicUpdate: null }]]) {
    const { env, s } = await open('fx-consent', scn, { text: PROBE_CONSENT });
    const hook = () => s.mod.box.current;
    equal(hook().view.show, true, label);
    equal(hook().view.accept.enabled, false, `${label}：未選択の間は押せない`);
    deepEqual(await hook().accept(), { done: false }, `${label}：直に呼んでも書かない`);
    equal(env.log.consentWrites.length, 0, label);
    equal(env.log.kvWrites, 0, label);
    hook().setPeriodic(false);
    await s.settle();
    equal(hook().view.accept.enabled, true, `${label}：選んだら押せる`);
    deepEqual(await hook().accept(), { done: true }, label);
    equal(env.log.consentWrites.length, 1, label);
    equal(env.log.consentWrites[0].periodic, false, `${label}：選んだ値（使わない）を書く`);
    s.unmount();
  }
});

test('中-6 H-2 同意の画面：同意があり定期更新が未設定の Pro+ には説明と選び（未選択から・Human の決定 2026-12-05）を見せ、選ぶまで押せない。「定期更新を設定する」が同意と定期更新を1回で書く。「同意しない」は書かない', async () => {
  const scn = { ...ON, consent: 'present', periodicUpdate: null };
  const { env, s } = await open('fx-consent', scn);
  // 小-D：同意の画面をそのまま見せない。題・説明は「定期更新の設定」・「同意しない」の代わりに「キャンセル」・「同意する」の代わりに「定期更新を設定する」
  ok(shown(s, L(env, 'fx.consent.periodicTitle')), '題');
  ok(shown(s, L(env, 'fx.consent.periodicBody')), '説明（定期更新の設定）');
  ok(!shown(s, L(env, 'fx.consent.body')), '同意の説明（取得先・送る情報）をもう一度出さない');
  ok(!shown(s, L(env, 'fx.consent.decline')) && !shown(s, L(env, 'fx.consent.accept')), '「同意しない」「同意する」は出さない');
  ok(pressable(s, L(env, 'common.cancel')), 'キャンセル');
  ok(pressable(s, L(env, 'fx.settings.periodicSetup')), '定期更新を設定する');
  ok(!shown(s, L(env, 'fx.consent.already')), '「同意済みです」ではない');
  deepEqual(switches(s), [], '既定の on のスイッチではなく、明示の選び（2つのボタン）');
  ok(pressable(s, L(env, 'fx.consent.periodicUse')) && pressable(s, L(env, 'fx.consent.periodicSkip')), '使う・使わない');
  equal(pressable(s, L(env, 'fx.settings.periodicSetup')).props.disabled, true, '選ぶまで押せない');
  equal(env.log.kvWrites, 0, '開いただけでは書かない');
  equal(await s.press(L(env, 'fx.settings.periodicSetup')), false);
  equal(env.log.consentWrites.length, 0, '選ぶ前は書かない');
  await s.press(L(env, 'fx.consent.periodicUse'));
  equal(env.log.kvWrites, 0, '選んだだけでは書かない');
  await s.press(L(env, 'fx.settings.periodicSetup'));
  equal(env.log.consentWrites.length, 1, '同意を書くのは「同意する」だけ・1回');
  equal(env.log.consentWrites[0].periodic, true, '選んだ値を、同じ1回で');
  equal(backs(env), 1);
  s.unmount();
  // 「使わない」を選べば off を書く
  const skip = await open('fx-consent', scn);
  await skip.s.press(L(skip.env, 'fx.consent.periodicSkip'));
  await skip.s.press(L(skip.env, 'fx.settings.periodicSetup'));
  equal(skip.env.log.consentWrites[0].periodic, false);
  skip.s.unmount();
  const decline = await open('fx-consent', scn);
  await decline.s.press(L(decline.env, 'common.cancel'));
  equal(decline.env.log.kvWrites, 0, 'キャンセルは何も書かない');
  equal(backs(decline.env), 1);
  decline.s.unmount();
  // 値がある時は「同意済みです」
  const known = await open('fx-consent', { ...scn, periodicUpdate: false });
  ok(shown(known.s, L(known.env, 'fx.consent.already')));
  known.s.unmount();
  // 同意が無い時は、従来どおり同意の説明・「同意する」「同意しない」・出典（定期更新の設定の画面にしない）
  const fresh = await open('fx-consent', { ...ON, consent: 'absent' });
  ok(shown(fresh.s, L(fresh.env, 'fx.consent.body')) && pressable(fresh.s, L(fresh.env, 'fx.consent.accept')) && pressable(fresh.s, L(fresh.env, 'fx.consent.decline')));
  ok(!shown(fresh.s, L(fresh.env, 'fx.consent.periodicTitle')));
  fresh.s.unmount();
});

/* ───────────── 無料版の撤回（Human の決定 2026-12-05）：設定の hook の門 ───────────── */

const FREE_WITH_CONSENT = { plan: 'free', sourceReady: true, consent: 'present', periodicUpdate: true };

test('無料版 設定の hook：取り消し（off）は書ける・on にする操作と定期更新は書かない（無料版は新たに同意しない・Pro+ の操作）。画面が出ている間に出所が外れたら、取り消しも書かない', async () => {
  const { env, s } = await open('fx-settings', FREE_WITH_CONSENT, { text: PROBE_SETTINGS });
  const hook = s.mod.box.current;
  equal(hook.enabled, true, '無料版でも画面は出る');
  equal(hook.view.revoke.shown, true);
  equal(await hook.toggleAutoFetch(true), 'blocked', '無料版は on にする道（同意の画面へ進む）を持たない');
  equal(await hook.setPeriodic(true), 'blocked');
  equal(hook.openPeriodicSetup(), 'blocked');
  equal(env.log.kvWrites, 0, '何も書かない');
  // 出所が外れた（描画の後）：取り消しも書かない（画面の門）
  env.scn.sourceReady = false;
  equal(await hook.toggleAutoFetch(false), 'blocked');
  equal(env.log.consentWrites.length, 0);
  env.scn.sourceReady = true;
  equal(await hook.toggleAutoFetch(false), 'done', '出所が戻れば取り消しは書ける');
  equal(env.log.consentWrites.length, 1);
  equal(env.log.consentWrites[0].consent, null);
  s.unmount();
});

test('無料版 設定の hook：同意が無い時の off は書かない（取り消す物が無い）。取り消しの失敗の文を出している間だけ、同意が none と読まれても再試行できる（小-E を無料版にも）', async () => {
  const none = await open('fx-settings', { ...FREE_WITH_CONSENT, consent: 'absent' }, { text: PROBE_SETTINGS });
  equal(await none.s.mod.box.current.toggleAutoFetch(false), 'blocked');
  equal(none.env.log.kvWrites, 0);
  none.s.unmount();
  const { env, s } = await open('fx-settings', { ...FREE_WITH_CONSENT, writeFails: { revoke: true } }, { text: PROBE_SETTINGS });
  equal(await s.mod.box.current.toggleAutoFetch(false), 'failed', '1回目：書けない');
  equal(s.mod.box.current.view.revoke.shown, true, '再試行の取り消しを出し直している');
  equal(s.mod.box.current.view.autoFetch.shown, true, '無料版でも、取り消しを載せる枠を出している');
  equal(await s.mod.box.current.toggleAutoFetch(false), 'failed', '2回目も書き込みに届く');
  equal(env.log.consentWrites.length, 2);
  env.scn.writeFails = {};
  equal(await s.mod.box.current.toggleAutoFetch(false), 'done');
  await s.settle();
  equal(await s.mod.box.current.toggleAutoFetch(false), 'blocked', '書けた後は取り消す物が無い');
  equal(env.log.consentWrites.length, 3);
  s.unmount();
});

test('無料版 設定の hook：出所が設定されていない Build・Web の本番は、無料版の画面も空で何も読まない（読み 0）。読み直しも何もしない', async () => {
  for (const g of [{ sourceReady: false }, { web: true }]) {
    const { env, s } = await open('fx-settings', { ...FREE_WITH_CONSENT, ...g }, { text: PROBE_SETTINGS });
    equal(s.mod.box.current.enabled, false, JSON.stringify(g));
    equal(s.mod.box.current.view.available, false);
    await s.mod.box.current.reload();
    equal(env.log.kvReads + env.log.kvWrites, 0, JSON.stringify(g));
    equal(await s.mod.box.current.toggleAutoFetch(false), 'blocked');
    equal(env.log.consentWrites.length, 0);
    s.unmount();
  }
});

/* ───────────── 中-4：旅行の画面の同意への道（再取得のリンク・R3 のバナー・手動に切り替えた後のヒント） ───────────── */

test('中-4 R1・R2 自動の旅行の「再取得」：同意が無い間は、理由の一言と同意の画面へのリンクを出す。リンクは同意の画面へ進む（書かない）', async () => {
  const { env, s } = await open('rate-setup', { ...ON, consent: 'absent', trip: autoTripRow() });
  equal(pressable(s, L(env, 'fx.refetch.button')).props.disabled, true, '押せない');
  ok(shown(s, L(env, 'fx.switch.needsConsent')), '理由の一言');
  ok(pressable(s, L(env, 'fx.consent.open')), '同意の画面へのリンク');
  await s.press(L(env, 'fx.consent.open'));
  deepEqual(pushes(env), ['/fx-consent']);
  equal(env.log.kvWrites, 0);
  s.unmount();
});

test('中-4 R3 の旅行（自動の行に手入力の値）のバナー：同意が無い間は、理由の一言と同意の画面へのリンクを出す', async () => {
  const { env, s } = await open('rate-setup', { ...ON, consent: 'absent', trip: autoTripRow({ manual_rate: 150 }) });
  ok(shown(s, L(env, 'fx.mixed.backToAuto')), 'R3 のバナー');
  ok(shown(s, L(env, 'fx.switch.needsConsent')), '理由の一言');
  ok(pressable(s, L(env, 'fx.consent.open')), '同意の画面へのリンク');
  await s.press(L(env, 'fx.consent.open'));
  deepEqual(pushes(env), ['/fx-consent']);
  s.unmount();
});

test('中-4 R4 手動の入力に切り替えた後は、「再取得」のボタンだけでなく、理由の一言・同意へのリンクも出さない', async () => {
  const { env, s } = await open('rate-setup', { ...ON, consent: 'absent', trip: autoTripRow() });
  ok(shown(s, L(env, 'fx.switch.needsConsent')), '切り替える前は理由を出す');
  ok(pressable(s, L(env, 'fx.consent.open')), '切り替える前はリンクを出す');
  await s.press(L(env, 'fx.switch.toManualButton'));
  ok(!shown(s, L(env, 'fx.switch.needsConsent')), '手動に切り替えた後は理由を出さない');
  equal(pressable(s, L(env, 'fx.consent.open')), undefined, '手動に切り替えた後はリンクを出さない');
  s.unmount();
});

/* ───────────── 中-4 L1・L2：本物の use-fx-line ───────────── */

test('中-4 L1・L2 本物の use-fx-line：{time} を、端末の時差・時計の書き方にして差し込む（ISO のまま・時差0 のままにしない）', async () => {
  const env = await makeEnv({ trip: tripRow(), plan: 'pro_plus', sourceReady: true });
  const map = {
    react: env.React,
    '@/i18n': { useT: () => env.t, useAppLanguage: () => 'ja' },
    '@/i18n/device-number-format': await real('i18n/device-number-format.ts'),
    '@/i18n/fx-text': CORES.FXTEXT,
    '@/i18n/region-format': { REGION_FORMAT: { clock: '24h' } },
    // 端末の時差は日本時間（+540 分）に固定する（本物は端末の設定）
    '@/utils/history-date-core': { deviceOffsetMinutesAt: () => 540 },
    '@/utils/instant-text-core': CORES.INSTANT,
  };
  const realLine = loadModuleText(readSrc('i18n/use-fx-line.ts'), 'use-fx-line.ts', map, env.React);
  const probe = `
import { useFxLine } from '@/i18n/use-fx-line';
export const box = { current: null };
export default function Probe() { box.current = useFxLine(); return null; }
`;
  const s = await loadScreen(probe, env, 'probe.tsx', { extraModules: { '@/i18n/use-fx-line': realLine } });
  s.render();
  await s.settle();
  const iso = new Date(Date.now() - 2 * 60e3).toISOString();
  const line = s.mod.box.current({ key: 'fx.settings.lastFetch', params: { time: iso } });
  const expected = env.t('fx.settings.lastFetch', { time: fmt(env, iso) });
  equal(line, expected, '端末の書き方（日本時間・24時間）の時刻');
  ok(!line.includes(iso), 'ISO のまま出さない');
  s.unmount();
});

/* ───────────── W-10c 検品（b40ec7f）の確認の対応：小-A・小-B・小-C・小-E ───────────── */

test('小-A 設定の画面：置き場が読めなくなった時、定期更新の失敗の文を消さない（「読めない」を「同意なし」と丸めて、何も言わずに終わらせない）', async () => {
  const { env, s } = await open('fx-settings', { ...ON, consent: 'present', periodicUpdate: true, writeFails: { periodic: true } });
  equal(switches(s)[1].value, true);
  env.scn.consent = 'unreadable'; // 開いた後に、置き場が読めなくなった
  await s.toggle(1, false);
  ok(shown(s, L(env, 'fx.consent.periodicSaveFailed')), '読めない時も、保存できなかった文を出す');
  await s.refocus();
  ok(shown(s, L(env, 'fx.consent.periodicSaveFailed')), '読み直しても（まだ読めない）消さない');
  // 読めるようになって、同意が無いと読めたら消す（状態が食い違うので）
  env.scn.consent = 'absent';
  await s.refocus();
  ok(!shown(s, L(env, 'fx.consent.periodicSaveFailed')), '同意が無いと読めたら消える');
  s.unmount();
});

test('小-B 設定の画面：「次の自動更新」は、使用中の旅行が自動の時だけ出す（手動の旅行では定期更新は通信しない）。最後の取得は出す', async () => {
  const ok1 = new Date(Date.now() - HOUR).toISOString();
  const base = { ...ON, consent: 'present', periodicUpdate: true, snapshot: snapshot(), stateOver: { lastAttemptAt: ok1, lastSuccessAt: ok1 } };
  const nextText = (env) => L(env, 'fx.settings.nextAuto', { time: fmt(env, new Date(Date.parse(ok1) + 12 * HOUR).toISOString()) });
  const manual = await open('fx-settings', { ...base, trip: tripRow() });
  ok(shown(manual.s, L(manual.env, 'fx.settings.lastFetch', { time: fmt(manual.env, ok1) })), '最後の取得は出す');
  ok(!shown(manual.s, nextText(manual.env)), '手動の旅行：次の自動更新は出さない');
  manual.s.unmount();
  const auto = await open('fx-settings', { ...base, trip: autoTripRow() });
  ok(shown(auto.s, nextText(auto.env)), '自動の旅行：出す');
  auto.s.unmount();
});

test('小-C 設定の hook：「定期更新を設定する」の門は、書き込み中は blocked（取り消しの書き込みの最中は進ませない）。終われば、出していなければ blocked', async () => {
  const { env, s } = await open('fx-settings', { ...ON, consent: 'present', periodicUpdate: null }, { text: PROBE_SETTINGS });
  const hook = () => s.mod.box.current;
  equal(hook().openPeriodicSetup(), 'consent', '何も書いていない時は進める');
  const release = hold(env, 'revokeConsent');
  const pending = hook().toggleAutoFetch(false);
  await s.settle();
  equal(hook().busy, true);
  equal(hook().openPeriodicSetup(), 'blocked', '書き込みの最中は進ませない');
  release();
  equal(await pending, 'done');
  await s.settle();
  equal(hook().openPeriodicSetup(), 'blocked', '取り消した後は（同意が無いので）出していない');
  s.unmount();
});

test('小-E 設定の画面：取り消しの保存に失敗した後は、「同意を取り消す」を出し直す（文は「もう一度お試しください」）。もう一度押せて、書けたら文もボタンも消える。書けない間は残る', async () => {
  const { env, s } = await open('fx-settings', { ...ON, consent: 'present', periodicUpdate: true, writeFails: { revoke: true } });
  await s.press(L(env, 'fx.settings.revoke'));
  ok(shown(s, L(env, 'fx.consent.revokeFailed')), '失敗の文');
  equal(switches(s)[0].value, false, '読み直した結果：同意なし（このアプリが動いている間）');
  const again = pressable(s, L(env, 'fx.settings.revoke'));
  ok(again, '「同意を取り消す」を出し直す');
  equal(again.props.disabled, false);
  // もう一度押す：まだ書けない → 文もボタンも残る（書き込みは2回目）
  await s.press(L(env, 'fx.settings.revoke'));
  equal(env.log.consentWrites.length, 2, '2回目の取り消しを書こうとした');
  ok(shown(s, L(env, 'fx.consent.revokeFailed')), 'まだ書けないので文は残る');
  ok(pressable(s, L(env, 'fx.settings.revoke')), 'ボタンも残る');
  // 書けるようになってもう一度押す：文もボタンも消える
  env.scn.writeFails = {};
  await s.press(L(env, 'fx.settings.revoke'));
  equal(env.log.consentWrites.length, 3);
  ok(!shown(s, L(env, 'fx.consent.revokeFailed')), '書けたら文は消える');
  equal(pressable(s, L(env, 'fx.settings.revoke')), undefined, 'ボタンも消える（同意が無い）');
  s.unmount();
  // 失敗が無かった時・同意が最初から無い時は、同意が無ければボタンを出さない（小-4 のまま）
  const none = await open('fx-settings', { ...ON, consent: 'absent' });
  equal(pressable(none.s, L(none.env, 'fx.settings.revoke')), undefined);
  none.s.unmount();
});
