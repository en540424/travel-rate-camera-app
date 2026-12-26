/**
 * W-10c：同意の画面（`app/fx-consent.tsx`）・為替の設定の画面（`app/fx-settings.tsx`）・旅行の画面の同意への道（rate-setup）・W-10b2 検品の小の直し。
 * 本物のソース（画面・hook・核）を、偽の React・部品・依存・数える置き場で動かす（`tools/test-helpers/screen-env-w10b.mjs`）。
 * 式を試験の中に写さず、描画の結果・置き場への書き込みの記録・画面の遷移の記録で確かめる。
 *
 *  同意の画面   C1 入口を出せない組は空・読み書き 0／C2〜C4 同意を書くのは「同意する」だけ／C5 失敗の後も押し直せる／C6 遅れて届いた同意と文を食い違わせない／C7 2度押し／C8 押した時にも門を見る
 *  設定の画面   S1 空／S2 定期更新の切り替え／S3 値が読めない時／S4〜S5 取り消し（失敗の後は読み直す）／S6 定期更新の失敗／S7 on は同意の画面へ／S8 戻った時に読み直す／S9 Pro／S10 2度押し
 *  旅行の画面   R1 同意の画面へのリンク／R2 同意の画面から戻ったら読み直す（読みが増え続けない）
 *  小の直し     1 取得の後に stored を更新／3 古い値の取得失敗の一言／4 runStored の門／5 R3 の2度押し／7 反映失敗の題と本文／8 再取得は手動の確認の後に出さない
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const { makeEnv, loadScreen, tripRow, autoTripRow, snapshot, CORES } = await import('../../tools/test-helpers/screen-env-w10b.mjs');
const { CORE } = CORES;
const { FX_KEYS } = CORE;

// 改行は LF にそろえて読む（CRLF の checkout でも、改行を含む文字列の置き換え・一致が同じに動く。W-10c 検品・中-3）
const SRC = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const SCREENS = { 'fx-consent': SRC('app/fx-consent.tsx'), 'fx-settings': SRC('app/fx-settings.tsx'), 'rate-setup': SRC('app/rate-setup.tsx') };
const HOOK = SRC('hooks/use-fx-trip-screen.ts');

const sleep = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const DAY = 86400e3;
const daysAgo = (n) => new Date(Date.now() - n * DAY).toISOString();
const withJpy = (rate, over = {}) => {
  const s = snapshot(over);
  s.rates = { ...s.rates, JPY: { rate, date: s.rates.JPY.date } };
  return s;
};
// 全部の通貨のレートの日付も、取得日時と同じ日にする：見本の固定の日付（2026-12-03）が1つでも残ると、2つの通貨の古い方・取得日時とレートの日付の古い方を数える規則で、実行した日が進むと日数が変わって落ちる
const aged = (days, over = {}) => {
  const at = daysAgo(days);
  const s = withJpy(150, { fetchedAt: at, receivedAt: at, ...over });
  s.rates = Object.fromEntries(Object.entries(s.rates).map(([code, r]) => [code, { ...r, date: at.slice(0, 10) }]));
  return s;
};
const STATE_STUB = { lastAttemptAt: null, lastSuccessAt: null, lastError: null, consecutiveFailures: 0, nextAutoAttemptAt: null, tripUpdateFailure: null };
const NOT_DUE = { status: 'skipped', reason: 'not_due' };
const fetchedResult = (over = {}) => ({
  status: 'fetched', snapshot: snapshot(), snapshotSaved: true, snapshotOutdated: false, state: STATE_STUB, stateSaved: true,
  tripUpdate: { kind: 'applied', tripId: 1 }, updatedTripIds: [1], ...over,
});

/** 入口を出せる（Pro+・出所あり・ネイティブ）の土台。同意の有無は組ごとに変える */
const ON = { plan: 'pro_plus', sourceReady: true, consent: 'absent', snapshot: snapshot() };

const PRO_PLUS_OPEN = { '@/config/feature-flags': { SHOW_PRO_PLUS: true, DEV_PRO_PLUS_PREVIEW: false, PRO_PLUS_QA: false } };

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
/** 2026-12-06：Pro+ の同意は常に明示の選び（H-X42 §3 の同意の管理）：Pro+ の同意の画面は、選び（使う・使わない）を選ぶまで「同意する」を押せない */
const pick = (env, s, use = true) => s.press(L(env, use ? 'fx.consent.periodicUse' : 'fx.consent.periodicSkip'));
const pushes = (env) => env.log.router.filter((r) => Array.isArray(r) && r[0] === 'push').map((r) => r[1]);
const backs = (env) => env.log.router.filter((r) => r === 'back').length;
/** 画面に出ている文字（ThemedText）の全部。何も出ていない＝空の画面 */
const textsOf = (s) => s.ui().texts;

/* ───────────── 同意の画面 ───────────── */

test('C1 同意の画面：入口を出せない組（無料・出所なし・Web の本番）は空の画面。置き場の読み書き 0・取得の契機 0・同意の書き込み 0', async () => {
  const gates = [
    { plan: 'free', sourceReady: true, web: false },
    { plan: 'pro', sourceReady: false, web: false },
    { plan: 'pro_plus', sourceReady: false, web: false },
    { plan: 'pro_plus', sourceReady: true, web: true },
  ];
  for (const g of gates) for (const consent of ['absent', 'present', 'outdated']) {
    const { env, s } = await open('fx-consent', { ...g, consent });
    const label = JSON.stringify({ ...g, consent });
    deepEqual(textsOf(s), [], `空の画面：${label}`);
    deepEqual(s.ui().pressables, [], label);
    deepEqual(switches(s), [], label);
    equal(env.log.kvReads + env.log.kvWrites, 0, `置き場を触った：${label}`);
    equal(env.log.refresh.length, 0, label);
    deepEqual(env.log.consentWrites, [], label);
    deepEqual(env.log.router, [], label);
    s.unmount();
  }
});

test('C2 同意の画面（必須 7・2026-12-06：Pro+ の同意は常に明示の選び（H-X42 §3 の同意の管理））：Pro+ で同意が無い時は、説明・参考値・使い道・使い方の限りを出し、定期更新は未選択の「使う」「使わない」（既定の on のスイッチは無い）。選ぶまで「同意する」を押せない。開いただけでは何も書かない', async () => {
  const { env, s } = await open('fx-consent', ON);
  for (const key of ['fx.consent.title', 'fx.consent.body', 'fx.notice.reference', 'fx.notice.usage', 'fx.notice.noAdvice']) ok(shown(s, L(env, key)), key);
  deepEqual(switches(s), [], '既定の on のスイッチは無い');
  ok(pressable(s, L(env, 'fx.consent.periodicUse')) && pressable(s, L(env, 'fx.consent.periodicSkip')), '使う・使わない');
  equal(pressable(s, L(env, 'fx.consent.periodicUse')).props.accessibilityState.selected, false, '未選択');
  equal(pressable(s, L(env, 'fx.consent.periodicSkip')).props.accessibilityState.selected, false, '未選択');
  ok(shown(s, L(env, 'fx.consent.periodicPick')), '選びの案内');
  ok(pressable(s, L(env, 'fx.consent.accept')), '「同意する」');
  ok(pressable(s, L(env, 'fx.consent.decline')), '「同意しない」');
  equal(pressable(s, L(env, 'fx.consent.accept')).props.disabled, true, '選ぶまで押せない');
  ok(env.log.kvReads > 0, '開いた時に状態を読む');
  deepEqual(env.log.consentWrites, [], '書かない');
  equal(env.log.kvWrites, 0);
  s.unmount();
});
test('C3 同意の画面（必須 4）：「同意する」で同意を1回だけ書く（Pro+ は定期更新の選びも同じ1回で）。書けたら画面を閉じ、書いた後に状態を読み直す（2026-12-06：Pro+ の同意は常に明示の選び（H-X42 §3 の同意の管理）：選んでから押す）', async () => {
  const { env, s } = await open('fx-consent', ON);
  const reads = env.log.kvReads;
  await pick(env, s);
  await s.press(L(env, 'fx.consent.accept'));
  equal(env.log.consentWrites.length, 1);
  const w = env.log.consentWrites[0];
  equal(w.consent.version, 1, '説明の版');
  ok(typeof w.consent.acceptedAt === 'string' && w.consent.acceptedAt.length > 0);
  equal(w.periodic, true, '選んだ値（使う）を一緒に書く');
  equal(env.log.periodicWrites.length, 0, '定期更新だけの書き込みは無い');
  equal(backs(env), 1, '書けたので閉じる');
  ok(env.log.kvReads > reads, '書いた後に読み直す');
  s.unmount();
});

test('C3b 同意の画面：定期更新を「使わない」にして「同意する」なら off を書く。Pro は同意だけ（選びを渡さない）（2026-12-06：Pro+ の同意は常に明示の選び（H-X42 §3 の同意の管理）：選んでから押す）', async () => {
  {
    const { env, s } = await open('fx-consent', ON);
    await pick(env, s, false);
    deepEqual(env.log.consentWrites, [], '選んだだけでは書かない');
    equal(env.log.kvWrites, 0, '置き場への書き込みも無い（定期更新だけの書き込みも無い）');
    equal(pressable(s, L(env, 'fx.consent.periodicSkip')).props.accessibilityState.selected, true);
    await s.press(L(env, 'fx.consent.accept'));
    equal(env.log.consentWrites.length, 1);
    equal(env.log.consentWrites[0].periodic, false);
    s.unmount();
  }
  {
    const { env, s } = await open('fx-consent', { ...ON, plan: 'pro' });
    deepEqual(switches(s), [], 'Pro は選びを出さない');
    equal(pressable(s, L(env, 'fx.consent.periodicUse')), undefined, 'Pro は選びを出さない');
    await s.press(L(env, 'fx.consent.accept'));
    equal(env.log.consentWrites.length, 1);
    equal(env.log.consentWrites[0].periodic, null, 'Pro は同意だけ書き、定期更新の欄は消す（null。' + '2026-12-06：前の値を残すと Pro+ に上がった時に選ばないまま再開する）');
    s.unmount();
  }
});
test('C3c 同意の画面（Human の決定 2026-12-05）：取り消しの後の再同意（同意が無く、保存してある定期更新の値が残っている）は、定期更新を未選択から始める。選ぶまで「同意する」を押せない。残っていた値を書き戻さず、選んだ値を書く', async () => {
  for (const saved of [true, false]) {
    for (const choose of [true, false]) {
      const { env, s } = await open('fx-consent', { ...ON, periodicUpdate: saved });
      const label = `保存してある値 ${saved}・選ぶ値 ${choose}`;
      deepEqual(switches(s), [], `スイッチではなく2つのボタン：${label}`);
      ok(pressable(s, L(env, 'fx.consent.periodicUse')) && pressable(s, L(env, 'fx.consent.periodicSkip')), `使う・使わない：${label}`);
      ok(shown(s, L(env, 'fx.consent.periodicPick')), `選びの案内：${label}`);
      equal(pressable(s, L(env, 'fx.consent.periodicUse')).props.accessibilityState.selected, false, '未選択');
      equal(pressable(s, L(env, 'fx.consent.periodicSkip')).props.accessibilityState.selected, false, '未選択');
      equal(pressable(s, L(env, 'fx.consent.accept')).props.disabled, true, `選ぶまで押せない：${label}`);
      equal(await s.press(L(env, 'fx.consent.accept')), false, '押しても何も起きない');
      deepEqual(env.log.consentWrites, [], '書かない');
      equal(backs(env), 0);
      // 選ぶ：まだ書かない・「同意する」が押せる
      await s.press(L(env, choose ? 'fx.consent.periodicUse' : 'fx.consent.periodicSkip'));
      deepEqual(env.log.consentWrites, [], '選んだだけでは書かない');
      equal(env.log.kvWrites, 0);
      equal(pressable(s, L(env, choose ? 'fx.consent.periodicUse' : 'fx.consent.periodicSkip')).props.accessibilityState.selected, true, '選んだ方が選ばれている');
      equal(pressable(s, L(env, choose ? 'fx.consent.periodicSkip' : 'fx.consent.periodicUse')).props.accessibilityState.selected, false);
      ok(!shown(s, L(env, 'fx.consent.periodicPick')), '選んだら案内は消える');
      equal(pressable(s, L(env, 'fx.consent.accept')).props.disabled, false, `選んだら押せる：${label}`);
      await s.press(L(env, 'fx.consent.accept'));
      equal(env.log.consentWrites.length, 1, label);
      equal(env.log.consentWrites[0].periodic, choose, `選んだ値を書く（残っていた値でない）：${label}`);
      equal(backs(env), 1);
      s.unmount();
    }
  }
});

test('C3d 同意の画面（Human の決定 2026-12-05）：説明の版が古い再同意は、保存してある値が何であっても（無い・on・off）、定期更新を未選択から始める。再同意の一言も出す。選ぶまで押せない', async () => {
  for (const saved of [null, true, false]) {
    const { env, s } = await open('fx-consent', { ...ON, consent: 'outdated', periodicUpdate: saved });
    const label = `保存してある値 ${saved}`;
    ok(shown(s, L(env, 'fx.consent.updated')), `再同意の一言：${label}`);
    deepEqual(switches(s), [], label);
    equal(pressable(s, L(env, 'fx.consent.accept')).props.disabled, true, `選ぶまで押せない：${label}`);
    equal(await s.press(L(env, 'fx.consent.accept')), false);
    deepEqual(env.log.consentWrites, [], '書かない');
    await s.press(L(env, 'fx.consent.periodicSkip'));
    await s.press(L(env, 'fx.consent.accept'));
    equal(env.log.consentWrites.length, 1, label);
    equal(env.log.consentWrites[0].periodic, false, `選んだ値（使わない）を書く：${label}`);
    s.unmount();
  }
});

test('C3e 同意の画面（2026-12-06：Pro+ の同意は常に明示の選び（H-X42 §3 の同意の管理））：選び直せる（使う→使わない）。最後に選んだ値を書く。初めての同意も、未選択から始まり、選ぶまで押せない（既定の on のスイッチは無い）', async () => {
  {
    const { env, s } = await open('fx-consent', { ...ON, consent: 'outdated', periodicUpdate: true });
    await s.press(L(env, 'fx.consent.periodicUse'));
    await s.press(L(env, 'fx.consent.periodicSkip'));
    await s.press(L(env, 'fx.consent.accept'));
    equal(env.log.consentWrites[0].periodic, false, '最後に選んだ値');
    s.unmount();
  }
  {
    const { env, s } = await open('fx-consent', { ...ON, consent: 'outdated', periodicUpdate: true, writeFails: { consent: true } });
    await s.press(L(env, 'fx.consent.periodicUse'));
    await s.press(L(env, 'fx.consent.accept'));
    ok(shown(s, L(env, 'fx.consent.saveFailed')), '失敗の文');
    equal(pressable(s, L(env, 'fx.consent.accept')).props.disabled, false, '失敗の後も、選びを保ったまま押し直せる');
    equal(pressable(s, L(env, 'fx.consent.periodicUse')).props.accessibilityState.selected, true, '選びは残る');
    await s.press(L(env, 'fx.consent.accept'));
    equal(env.log.consentWrites.length, 2);
    equal(env.log.consentWrites[1].periodic, true);
    s.unmount();
  }
  {
    // 初めての同意（同意も保存してある値も無い）：スイッチではなく未選択の2つのボタン。選ぶまで押せない
    const { env, s } = await open('fx-consent', { ...ON, consent: 'absent', periodicUpdate: null });
    deepEqual(switches(s), [], '既定の on のスイッチは無い');
    ok(pressable(s, L(env, 'fx.consent.periodicUse')) && pressable(s, L(env, 'fx.consent.periodicSkip')), '2つのボタン');
    equal(pressable(s, L(env, 'fx.consent.accept')).props.disabled, true, '選ぶまで押せない');
    equal(await s.press(L(env, 'fx.consent.accept')), false);
    deepEqual(env.log.consentWrites, []);
    await pick(env, s, false);
    equal(pressable(s, L(env, 'fx.consent.accept')).props.disabled, false);
    await s.press(L(env, 'fx.consent.accept'));
    equal(env.log.consentWrites[0].periodic, false);
    s.unmount();
  }
});

test('C3f 同意の画面：Pro の再同意（版が古い・取り消しの後）は定期更新の選びを出さず、「同意する」はすぐ押せて同意だけ書く（Pro は選べない）', async () => {
  for (const consent of ['outdated', 'absent']) {
    const { env, s } = await open('fx-consent', { ...ON, plan: 'pro', consent, periodicUpdate: true });
    deepEqual(switches(s), [], consent);
    equal(pressable(s, L(env, 'fx.consent.periodicUse')), undefined, consent);
    equal(pressable(s, L(env, 'fx.consent.accept')).props.disabled, false, consent);
    await s.press(L(env, 'fx.consent.accept'));
    equal(env.log.consentWrites[0].periodic, null, 'Pro は同意だけ書き、定期更新の欄は消す（null。' + '2026-12-06：前の値を残すと Pro+ に上がった時に選ばないまま再開する）');
    s.unmount();
  }
});

test('C4 同意の画面：「同意しない」は何も書かずに閉じる。説明版が古い時は再同意の一言を出す', async () => {
  const { env, s } = await open('fx-consent', ON);
  await s.press(L(env, 'fx.consent.decline'));
  equal(backs(env), 1);
  equal(env.log.kvWrites, 0);
  deepEqual(env.log.consentWrites, []);
  s.unmount();
  const re = await open('fx-consent', { ...ON, consent: 'outdated' });
  ok(shown(re.s, L(re.env, 'fx.consent.updated')), '再同意の一言');
  re.s.unmount();
});

test('C5 同意の画面（必須 9）：保存に失敗しても画面に残り、失敗の文と「遅れて反映される場合があります」を出す。もう一度押せて、書けたら閉じる（2026-12-06：Pro+ の同意は常に明示の選び（H-X42 §3 の同意の管理）：選んでから押す）', async () => {
  const { env, s } = await open('fx-consent', { ...ON, writeFails: { consent: true } });
  await pick(env, s);
  await s.press(L(env, 'fx.consent.accept'));
  equal(backs(env), 0, '閉じない');
  ok(shown(s, L(env, 'fx.consent.saveFailed')), '失敗の文');
  ok(shown(s, L(env, 'fx.consent.mayApplyLater')), '遅れて反映の一言');
  const btn = pressable(s, L(env, 'fx.consent.accept'));
  ok(btn, '「同意する」がまだある');
  equal(btn.props.disabled, false, 'もう一度押せる');
  env.scn.writeFails = {};
  await s.press(L(env, 'fx.consent.accept'));
  equal(env.log.consentWrites.length, 2);
  equal(backs(env), 1, '書けたので閉じる');
  s.unmount();
});

test('C5b 同意の画面：保存が投げても何も漏れない（unhandledRejection なし）・失敗として扱い、画面に残る（2026-12-06：Pro+ の同意は常に明示の選び（H-X42 §3 の同意の管理）：選んでから押す）', async () => {
  const seen = [];
  const on = (e) => seen.push(e);
  process.on('unhandledRejection', on);
  try {
    const { env, s } = await open('fx-consent', ON);
    env.actions.saveConsent = async () => { throw new Error('boom'); };
    await pick(env, s);
    await s.press(L(env, 'fx.consent.accept'));
    await sleep(20);
    equal(backs(env), 0);
    ok(shown(s, L(env, 'fx.consent.saveFailed')));
    s.unmount();
  } finally {
    process.off('unhandledRejection', on);
  }
  deepEqual(seen.map(String), []);
});

test('C6 同意の画面（必須 3）：失敗と言ったのに後から同意が届いていた時、読み直した結果は「同意済みです」。失敗の文は出さない（文と状態を揃える）。説明・同意するボタンは出さない（2026-12-06：Pro+ の同意は常に明示の選び（H-X42 §3 の同意の管理）：選んでから押す）', async () => {
  const { env, s } = await open('fx-consent', { ...ON, writeFails: { consent: true }, lateConsent: true });
  await pick(env, s);
  await s.press(L(env, 'fx.consent.accept'));
  ok(shown(s, L(env, 'fx.consent.already')), '同意済みです');
  ok(!shown(s, L(env, 'fx.consent.saveFailed')), '失敗の文は出さない');
  ok(!shown(s, L(env, 'fx.consent.mayApplyLater')), '遅れての一言も出さない');
  equal(pressable(s, L(env, 'fx.consent.accept')), undefined, '「同意する」を出さない');
  ok(!shown(s, L(env, 'fx.consent.body')), '説明も出さない');
  ok(pressable(s, L(env, 'common.close')), '閉じるだけ');
  await s.press(L(env, 'common.close'));
  equal(backs(env), 1);
  equal(env.log.consentWrites.length, 1, '書き込みは1回だけ（読み直しで書き足さない）');
  s.unmount();
});

test('C6b 同意の画面：同意が既にある状態で開くと「同意済みです」（説明を出さない・書かない）', async () => {
  const { env, s } = await open('fx-consent', { ...ON, consent: 'present', periodicUpdate: true });
  ok(shown(s, L(env, 'fx.consent.already')));
  equal(pressable(s, L(env, 'fx.consent.accept')), undefined);
  equal(env.log.kvWrites, 0);
  s.unmount();
});

test('C7 同意の画面：同じ tick の2度押しでも、同意の書き込みは1回（2026-12-06：Pro+ の同意は常に明示の選び（H-X42 §3 の同意の管理）：選んでから押す）', async () => {
  const { env, s } = await open('fx-consent', ON);
  await pick(env, s);
  const btn = pressable(s, L(env, 'fx.consent.accept'));
  const a = btn.props.onPress();
  const b = btn.props.onPress();
  await Promise.all([a, b]);
  await s.settle();
  equal(env.log.consentWrites.length, 1);
  s.unmount();
});

test('C7b 同意の画面：書き込みの間は「同意する」を押せない（disabled）。終われば押せる（2026-12-06：Pro+ の同意は常に明示の選び（H-X42 §3 の同意の管理）：選んでから押す）', async () => {
  const { env, s } = await open('fx-consent', ON);
  await pick(env, s);
  let release;
  const held = new Promise((r) => { release = r; });
  const save = env.actions.saveConsent;
  env.actions.saveConsent = async (o) => { await held; return save(o); };
  const btn = pressable(s, L(env, 'fx.consent.accept'));
  const pending = btn.props.onPress();
  await s.settle();
  equal(pressable(s, L(env, 'fx.consent.accept')).props.disabled, true, '書いている間は押せない');
  release();
  await pending;
  await s.settle();
  equal(env.log.consentWrites.length, 1);
  s.unmount();
});

test('C8 同意の画面（必須 4）：押した時にも入口の門を見る。読み込みの後に出所が外れた（sourceReady が偽になった）なら、押しても書かない。直接開かれて sourceReady が偽の組は C1 で書き込み 0', async () => {
  // 押せる状態にしてから外す：Pro+ は選ぶまで押せない（2026-12-06）ので、選ばずに押すと「押せない」の守りで止まり、入口の門を見張らない（2026-12-22 の変異の検査で C03 が生き残った）
  for (const plan of ['pro_plus', 'pro']) {
    const { env, s } = await open('fx-consent', { ...ON, plan });
    if (plan === 'pro_plus') await pick(env, s);
    const btn = pressable(s, L(env, 'fx.consent.accept'));
    equal(btn.props.disabled, false, `出所が外れる前は押せる：${plan}`);
    env.scn.sourceReady = false;
    await btn.props.onPress();
    await s.settle();
    deepEqual(env.log.consentWrites, [], plan);
    equal(env.log.kvWrites, 0, plan);
    equal(backs(env), 0, plan);
    s.unmount();
  }
});

/* ───────────── 為替の設定の画面 ───────────── */

test('S1 設定の画面：画面を出せない組（出所が設定されていない Build・Web の本番）は、プランに依らず空の画面。置き場の読み書き 0（Human の決定 2026-12-05 で、無料版は出所があれば空にならない＝S11）', async () => {
  for (const g of [{ plan: 'free', sourceReady: false, web: false }, { plan: 'pro', sourceReady: false, web: false }, { plan: 'pro_plus', sourceReady: false, web: false }, { plan: 'pro_plus', sourceReady: true, web: true }, { plan: 'free', sourceReady: true, web: true }]) {
    const { env, s } = await open('fx-settings', { ...g, consent: 'present' });
    deepEqual(textsOf(s), [], JSON.stringify(g));
    deepEqual(switches(s), []);
    equal(env.log.kvReads + env.log.kvWrites, 0);
    deepEqual(env.log.consentWrites, []);
    s.unmount();
  }
});

test('S2 設定の画面：同意がある Pro+ は、自動取得（on）・取り消し・定期更新のスイッチ・参考値/使い道/使い方の限り/出典を出す。定期更新を切り替えると書いて、読み直した値を出す', async () => {
  const { env, s } = await open('fx-settings', { ...ON, consent: 'present', periodicUpdate: true });
  equal(env.log.kvReads, 4, '開いた時の読みは1回（readView 1回＝置き場の読み4）。戻った時の読み直しが開いた直後に重ならない');
  equal(switches(s).length, 2);
  equal(switches(s)[0].value, true, '自動取得 on');
  equal(switches(s)[1].value, true, '定期更新 on');
  ok(pressable(s, L(env, 'fx.settings.revoke')), '取り消し');
  for (const key of ['fx.notice.reference', 'fx.notice.usage', 'fx.notice.noAdvice']) ok(shown(s, L(env, key)), key);
  ok(shown(s, 'Frankfurter') || shown(s, 'ECB') || shown(s, 'frankfurter'), '出典');
  const reads = env.log.kvReads;
  await s.toggle(1, false);
  deepEqual(env.log.periodicWrites, [false]);
  ok(env.log.kvReads > reads, '書いた後に読み直す');
  equal(switches(s)[1].value, false, '読み直した値');
  equal(env.log.consentWrites.length, 0, '同意は書かない');
  s.unmount();
});

test('S3 設定の画面（必須 7）：保存してある定期更新の値が読めない（null）時は、値を出さず・スイッチを出さず操作もさせない。理由の一言を出す', async () => {
  const { env, s } = await open('fx-settings', { ...ON, consent: 'present', periodicUpdate: null });
  equal(switches(s).length, 1, '自動取得のスイッチだけ');
  ok(shown(s, L(env, 'fx.settings.periodicUnset')));
  equal(env.log.periodicWrites.length, 0);
  s.unmount();
});

test('S4 設定の画面：取り消しは書いてから読み直し、自動取得 off・取り消しボタンなしになる。定期更新の値は書き換えない', async () => {
  const { env, s } = await open('fx-settings', { ...ON, consent: 'present', periodicUpdate: true });
  const reads = env.log.kvReads;
  await s.press(L(env, 'fx.settings.revoke'));
  equal(env.log.consentWrites.length, 1);
  equal(env.log.consentWrites[0].consent, null, '取り消し');
  equal(env.log.periodicWrites.length, 0);
  ok(env.log.kvReads > reads);
  equal(switches(s)[0].value, false, '読み直した結果：自動取得 off');
  equal(pressable(s, L(env, 'fx.settings.revoke')), undefined);
  s.unmount();
});

test('S5 設定の画面（必須 2・12）：取り消しが書けなかった時は「このアプリを開いている間は取得しません」を含む文を出し、結果に関わらず読み直す（このアプリが動いている間は同意なし）', async () => {
  const { env, s } = await open('fx-settings', { ...ON, consent: 'present', periodicUpdate: true, writeFails: { revoke: true } });
  const reads = env.log.kvReads;
  await s.press(L(env, 'fx.settings.revoke'));
  ok(env.log.kvReads > reads, '失敗しても読み直す');
  ok(shown(s, L(env, 'fx.consent.revokeFailed')), '失敗の文');
  ok(L(env, 'fx.consent.revokeFailed').length > 0);
  equal(switches(s)[0].value, false, '読み直した結果に合わせて off');
  s.unmount();
});

test('S6 設定の画面：定期更新が書けなかった時は専用の文を出し、読み直した（前の）値のまま', async () => {
  const { env, s } = await open('fx-settings', { ...ON, consent: 'present', periodicUpdate: true, writeFails: { periodic: true } });
  await s.toggle(1, false);
  ok(shown(s, L(env, 'fx.consent.periodicSaveFailed')));
  equal(switches(s)[1].value, true, '書けていないので前の値');
  s.unmount();
});

test('S6b 設定の画面：定期更新の書き込みが投げても何も漏れず、失敗の文を出して読み直す。後の成功で古い失敗の文は消える', async () => {
  const seen = [];
  const on = (e) => seen.push(e);
  process.on('unhandledRejection', on);
  try {
    const { env, s } = await open('fx-settings', { ...ON, consent: 'present', periodicUpdate: true });
    const orig = env.actions.setPeriodicUpdate;
    env.actions.setPeriodicUpdate = async () => { throw new Error('boom'); };
    const reads = env.log.kvReads;
    await s.toggle(1, false);
    await sleep(20);
    ok(shown(s, L(env, 'fx.consent.periodicSaveFailed')), '失敗の文');
    ok(env.log.kvReads > reads, '投げても読み直す');
    env.actions.setPeriodicUpdate = orig;
    await s.toggle(1, false);
    ok(!shown(s, L(env, 'fx.consent.periodicSaveFailed')), '後の成功で古い失敗の文は消える');
    equal(switches(s)[1].value, false);
    s.unmount();
  } finally {
    process.off('unhandledRejection', on);
  }
  deepEqual(seen.map(String), []);
});

test('S7 設定の画面（必須 4）：「自動で取得する」を on にする操作は書かない。同意の画面へ進むだけ', async () => {
  const { env, s } = await open('fx-settings', { ...ON, consent: 'absent' });
  equal(switches(s)[0].value, false);
  await s.toggle(0, true);
  deepEqual(pushes(env), ['/fx-consent']);
  equal(env.log.kvWrites, 0);
  deepEqual(env.log.consentWrites, []);
  s.unmount();
});

test('S8 設定の画面（必須 11）：同意の画面から戻ったら読み直す（同意が書かれていれば on になる）。読みが増え続けない', async () => {
  const { env, s } = await open('fx-settings', { ...ON, consent: 'absent' });
  equal(switches(s)[0].value, false);
  env.scn.consent = 'present';
  env.scn.periodicUpdate = true;
  await s.refocus();
  equal(switches(s)[0].value, true, '戻った時に読み直した');
  const reads = env.log.kvReads;
  s.render();
  await s.settle();
  s.render();
  await s.settle();
  equal(env.log.kvReads, reads, '描画だけでは読み直さない（コールバックが安定している）');
  s.unmount();
});

test('S9 設定の画面：Pro は定期更新を切り替えられない（スイッチなし・Pro+ だけの一言）', async () => {
  const { env, s } = await open('fx-settings', { ...ON, plan: 'pro', consent: 'present', periodicUpdate: true });
  equal(switches(s).length, 1);
  // Pro+ の公開の門が閉じている間は、この一言を出さない（質問票 74-7）
  ok(!shown(s, L(env, 'fx.settings.periodicProPlusOnly')));
  s.unmount();
  const opened = await open('fx-settings', { ...ON, plan: 'pro', consent: 'present', periodicUpdate: true }, { extraModules: PRO_PLUS_OPEN });
  ok(shown(opened.s, L(opened.env, 'fx.settings.periodicProPlusOnly')));
  opened.s.unmount();
});

test('S10 設定の画面：取り消しの同じ tick の2度押しでも書き込みは1回', async () => {
  const { env, s } = await open('fx-settings', { ...ON, consent: 'present', periodicUpdate: true });
  const btn = pressable(s, L(env, 'fx.settings.revoke'));
  const a = btn.props.onPress();
  const b = btn.props.onPress();
  await Promise.all([a, b]);
  await s.settle();
  equal(env.log.consentWrites.length, 1);
  s.unmount();
});

/* ───────────── 為替の設定の画面：無料版（Pro から下がった人）の撤回（Human の決定 2026-12-05） ───────────── */

/** 無料版（Pro から下がった人）で、同意だけが残っている */
const FREE_WITH_CONSENT = { plan: 'free', sourceReady: true, consent: 'present', periodicUpdate: true };

test('S11 設定の画面（Human の決定 2026-12-05）：無料版で同意が残っていれば、画面は空にならず、自動取得（on）・取り消し・プランの注・無料版の案内を出す。定期更新は出さない。同意の画面へ進む道は無い。開いても書かない・取得しない', async () => {
  const { env, s } = await open('fx-settings', FREE_WITH_CONSENT);
  ok(textsOf(s).length > 0, '空でない');
  ok(shown(s, L(env, 'fx.settings.freeGuide')), '無料版の案内');
  ok(shown(s, L(env, 'fx.settings.planDropped')), 'プランが変わったため自動取得は使えません');
  equal(switches(s).length, 1, '自動取得のスイッチだけ（定期更新は出さない）');
  equal(switches(s)[0].value, true, '自動取得 on');
  ok(pressable(s, L(env, 'fx.settings.revoke')), '取り消し');
  ok(!shown(s, L(env, 'fx.settings.periodic')), '定期更新の行は無い');
  ok(!shown(s, L(env, 'fx.settings.periodicSetup')), '定期更新を設定するは無い');
  equal(env.log.kvWrites, 0, '開いただけでは書かない');
  equal(env.log.refresh.length, 0, '取得しない');
  deepEqual(pushes(env), []);
  s.unmount();
});

test('S12 設定の画面（Human の決定 2026-12-05）：無料版でも同意を取り消せる。書いてから読み直し、画面は空にならず（無料版の案内を出す）、取り消しのボタンは消える。定期更新・取得は動かない', async () => {
  const { env, s } = await open('fx-settings', FREE_WITH_CONSENT);
  const reads = env.log.kvReads;
  await s.press(L(env, 'fx.settings.revoke'));
  equal(env.log.consentWrites.length, 1);
  equal(env.log.consentWrites[0].consent, null, '取り消し');
  equal(env.log.periodicWrites.length, 0);
  ok(env.log.kvReads > reads, '書いた後に読み直す');
  ok(textsOf(s).length > 0, '取り消しが書けた瞬間に画面が空にならない');
  ok(shown(s, L(env, 'fx.settings.freeGuide')), '無料版の案内');
  equal(pressable(s, L(env, 'fx.settings.revoke')), undefined, '取り消しのボタンは消える');
  equal(switches(s).length, 0, '自動取得のスイッチも消える（無料版は新たに同意しない）');
  ok(!shown(s, L(env, 'fx.consent.revokeFailed')), '失敗の文は出ない');
  equal(env.log.refresh.length, 0);
  // 戻ってきても（再フォーカス）読むだけ
  await s.refocus();
  equal(env.log.kvWrites, 1, '書いたのは取り消しの1回だけ');
  equal(env.log.consentWrites.length, 1);
  s.unmount();
});

test('S13 設定の画面（Human の決定 2026-12-05）：無料版で取り消しの保存に失敗しても（同意は none と読まれる）、失敗の文と取り消しの再試行を出し続ける。もう一度押せて、書けたら消える', async () => {
  const { env, s } = await open('fx-settings', { ...FREE_WITH_CONSENT, writeFails: { revoke: true } });
  await s.press(L(env, 'fx.settings.revoke'));
  equal(env.log.consentWrites.length, 1);
  ok(shown(s, L(env, 'fx.consent.revokeFailed')), '失敗の文（このアプリを開いている間は取得しません）');
  const retry = pressable(s, L(env, 'fx.settings.revoke'));
  ok(retry, '取り消しの再試行が残る（同意が none と読まれても、無料版の枠が消えない）');
  equal(retry.props.disabled, false);
  ok(textsOf(s).length > 0, '空にならない');
  // もう一度（まだ書けない）：2回目の書き込みに届く
  await s.press(L(env, 'fx.settings.revoke'));
  equal(env.log.consentWrites.length, 2, '再試行が書き込みに届く');
  ok(shown(s, L(env, 'fx.consent.revokeFailed')));
  // 書けるようになった：取り消しが書け、失敗の文と再試行は消える
  env.scn.writeFails = {};
  await s.press(L(env, 'fx.settings.revoke'));
  equal(env.log.consentWrites.length, 3);
  ok(!shown(s, L(env, 'fx.consent.revokeFailed')), '失敗の文が消える');
  equal(pressable(s, L(env, 'fx.settings.revoke')), undefined, '再試行も消える');
  ok(shown(s, L(env, 'fx.settings.freeGuide')), '無料版の案内は残る');
  equal(env.log.refresh.length, 0);
  s.unmount();
});

test('S14 設定の画面：無料版で同意が無い時（出所はある）は、無料版の案内と参考値・出典だけ。取り消しも自動取得のスイッチも出さず、書かない・取得しない（無料版は新たに同意しない）', async () => {
  for (const consent of ['absent', 'outdated']) {
    const { env, s } = await open('fx-settings', { ...FREE_WITH_CONSENT, consent });
    ok(shown(s, L(env, 'fx.settings.freeGuide')), consent);
    equal(switches(s).length, 0, consent);
    equal(pressable(s, L(env, 'fx.settings.revoke')), undefined, consent);
    equal(pressable(s, L(env, 'fx.settings.periodicSetup')), undefined, consent);
    equal(env.log.kvWrites, 0, consent);
    equal(env.log.refresh.length, 0, consent);
    s.unmount();
  }
});

/* ───────────── 旅行の画面（rate-setup）：同意への道 ───────────── */

test('R1 旅行の画面（必須 11）：同意が無い間の行き止まりをなくす。「同意の画面を開く」で同意の画面へ進む（書かない）。入口を出せない組には出さない', async () => {
  const { env, s } = await open('rate-setup', { ...ON, consent: 'absent' });
  equal(pressable(s, L(env, 'fx.switch.toAutoButton')).props.disabled, true, '同意が無い間は押せない');
  ok(shown(s, L(env, 'fx.switch.needsConsent')), '理由の1行');
  const link = pressable(s, L(env, 'fx.consent.open'));
  ok(link, '同意の画面へのリンク');
  await s.press(L(env, 'fx.consent.open'));
  deepEqual(pushes(env), ['/fx-consent']);
  equal(env.log.kvWrites, 0, '書かない');
  s.unmount();
  for (const g of [{ plan: 'free' }, { sourceReady: false }, { web: true }]) {
    const off = await open('rate-setup', { ...ON, consent: 'absent', ...g });
    equal(pressable(off.s, L(off.env, 'fx.consent.open')), undefined, `出さない：${JSON.stringify(g)}`);
    off.s.unmount();
  }
});

test('R2 旅行の画面（必須 11）：同意の画面から戻ったら読み直して、「自動にする」が押せる・リンクが消える。読みが増え続けない', async () => {
  const { env, s } = await open('rate-setup', { ...ON, consent: 'absent' });
  equal(env.log.kvReads, 4, '開いた時の読みは1回（readView 1回）。最初のフォーカスでは読み直さない');
  env.scn.consent = 'present';
  await s.refocus();
  equal(pressable(s, L(env, 'fx.consent.open')), undefined, 'リンクが消える');
  equal(pressable(s, L(env, 'fx.switch.toAutoButton')).props.disabled, false, '押せる');
  const reads = env.log.kvReads;
  s.render();
  await s.settle();
  s.render();
  await s.settle();
  equal(env.log.kvReads, reads, '描画だけでは読み直さない');
  s.unmount();
});

test('R3 旅行の画面：「同意が要る」の文（押した時に同意が無くなっていた）は行き止まりにしない（閉じる・同意の画面へ）', async () => {
  const { env, s } = await open('rate-setup', ON);
  env.scn.consent = 'present';
  await s.refocus();
  env.scn.consent = 'absent';
  await s.press(L(env, 'fx.switch.toAutoButton'));
  deepEqual(env.log.alerts[0].buttons, [env.t('common.ok'), L(env, 'fx.consent.open')]);
  await s.alertPress(1);
  deepEqual(pushes(env), ['/fx-consent']);
  s.unmount();
});

/* ───────────── W-10b2 検品の小の直し ───────────── */

const PROBE = `
import { useFxTripScreen } from '@/hooks/use-fx-trip-screen';
import { useTrips } from '@/hooks/use-trips';
export const box = { current: null };
export default function Probe() {
  const { activeTrip, switchTripToAuto, switchTripToManual, changeAutoTripLocalCurrency } = useTrips();
  box.current = useFxTripScreen({ trip: activeTrip ?? null, activeTripId: activeTrip?.id ?? null, manualRate: activeTrip?.manual_rate, ops: { switchTripToAuto, switchTripToManual, changeAutoTripLocalCurrency } });
  return null;
}
`;

test('小-1 「自動にする」で取得した直後は、保存済みの値を読み直す：切り替えた後の「再取得」は間隔の内側として押せない（取得は増えない）', async () => {
  for (const [hookText, expectDisabled] of [[undefined, true], [HOOK.replace('setStored(storedFrom(view));\n        consent = consentStateOf(view.consent);', 'consent = consentStateOf(view.consent);'), false]]) {
    const { env, s } = await open('rate-setup', { ...ON, consent: 'present', snapshot: null }, { hookText });
    ok(hookText === undefined || hookText !== HOOK, '変異は当たっている');
    env.scn.refreshResult = (t) => {
      if (t !== 'manual') return NOT_DUE;
      // 今取ったばかりの値（受け取りが今）：間隔（1時間）の内側
      const now = new Date().toISOString();
      env.scn.snapshot = snapshot({ fetchedAt: now, receivedAt: now });
      return fetchedResult({ tripUpdate: { kind: 'skipped', reason: 'not_auto', tripId: 1 }, updatedTripIds: [] });
    };
    await s.press(L(env, 'fx.switch.toAutoButton'));
    await s.alertPress(1);
    equal(env.log.switchToAuto.length, 1);
    // 切り替わった後の旅行（自動）を画面へ渡す
    env.state.activeTrip = autoTripRow();
    env.rt.touch();
    await s.settle();
    const btn = pressable(s, L(env, 'fx.refetch.button'));
    if (expectDisabled) {
      ok(btn, '再取得の行がある');
      equal(btn.props.disabled, true, '取得した直後は押せない');
    } else {
      // 直す前は、画面が持つ保存済みの値が取得の前のまま（値なし）で、取った直後の値に合わせた表示にならない
      ok(btn === undefined || btn.props.disabled === false, `直す前は、取った直後の値で間隔の内側と判断できない：${btn === undefined ? '行なし' : '押せる'}`);
    }
    s.unmount();
  }
});

test('小-1b 「自動にする」の取得の最中に同意が取り消された（取得は成功）：読み直した同意で決め、「同意が要る」の文を出す（確認へ進まない・切り替えない）', async () => {
  const { env, s } = await open('rate-setup', { ...ON, consent: 'present', snapshot: null });
  env.scn.refreshResult = (t) => {
    if (t !== 'manual') return NOT_DUE;
    env.scn.consent = 'absent';
    env.scn.snapshot = snapshot();
    return fetchedResult({ tripUpdate: { kind: 'skipped', reason: 'not_auto', tripId: 1 }, updatedTripIds: [] });
  };
  await s.press(L(env, 'fx.switch.toAutoButton'));
  equal(env.log.alerts.length, 1);
  equal(env.log.alerts[0].title, L(env, 'fx.switch.needsConsent'));
  deepEqual(env.log.switchToAuto, []);
  s.unmount();
});

test('小-3 8〜13日前の値で取得が失敗した時は、確認の文に「N 日前の値です」の一言を足す（取れた時・新しい値の時は足さない）', async () => {
  const { env, s } = await open('rate-setup', { ...ON, consent: 'present', snapshot: aged(10), refreshResult: (t) => (t === 'manual' ? { status: 'failed', error: 'network', state: STATE_STUB, stateSaved: true } : NOT_DUE) });
  await s.press(L(env, 'fx.switch.toAutoButton'));
  const a = env.log.alerts[0];
  ok(a.message.includes(L(env, 'fx.switch.toAutoStale', { count: 10 })), `古さの一言：${a.message}`);
  s.unmount();
  const ok2 = await open('rate-setup', { ...ON, consent: 'present', snapshot: aged(10) });
  ok2.env.scn.refreshResult = (t) => {
    if (t !== 'manual') return NOT_DUE;
    ok2.env.scn.snapshot = withJpy(151);
    return fetchedResult({ tripUpdate: { kind: 'skipped', reason: 'not_auto', tripId: 1 }, updatedTripIds: [] });
  };
  await ok2.s.press(L(ok2.env, 'fx.switch.toAutoButton'));
  ok(!ok2.env.log.alerts[0].message.includes(L(ok2.env, 'fx.switch.toAutoStale', { count: 10 })), '取れた時は足さない');
  ok2.s.unmount();
});

test('小-4 runStored は canShowFxUi が投げても鎖を壊さない：呼び手へ漏らさず、次の stored も動く', async () => {
  for (const [hookText, expectOk] of [[undefined, true], [HOOK.replace("try {\n        // `canShowFxUi()` も try の中（投げても列を止めない・呼び手へ漏らさない：W-10c・小-4）\n        if (!actionsRef.current.canShowFxUi()) return;\n        await refreshRef.current('stored');\n      } catch {\n        // 投げない\n      }", "if (!actionsRef.current.canShowFxUi()) return;\n      try {\n        await refreshRef.current('stored');\n      } catch {\n        // 投げない\n      }"), false]]) {
    const env = await makeEnv({ ...ON, consent: 'present', trip: tripRow() });
    const s = await loadScreen(PROBE, env, 'probe.tsx', { hookText });
    s.render();
    await s.settle();
    const orig = env.actions.canShowFxUi;
    let armed = true;
    env.actions.canShowFxUi = () => { if (armed) { armed = false; throw new Error('boom'); } return orig(); };
    let rejected = false;
    try { await s.mod.box.current.refreshStored(); } catch { rejected = true; }
    const before = env.log.refresh.length;
    try { await s.mod.box.current.refreshStored(); } catch { rejected = true; }
    if (expectOk) {
      equal(rejected, false, '呼び手へ漏らさない');
      ok(env.log.refresh.length > before, '次の stored が動く');
    } else {
      equal(rejected, true, '直す前は鎖が拒否のまま残る');
    }
    s.unmount();
  }
});

test('小-5 R3「手動のまま使う」の同じ tick の2度押しでも、手動への切り替えは1回', async () => {
  const guarded = SCREENS['rate-setup'];
  const unguarded = guarded.replace('if (keepManualBusy.current) return;', '');
  ok(unguarded !== guarded, '変異は当たっている');
  for (const [text, calls] of [[guarded, 1], [unguarded, 2]]) {
    const { env, s } = await open('rate-setup', { ...ON, consent: 'present', trip: autoTripRow({ manual_rate: 150 }) }, { text });
    const btn = pressable(s, L(env, 'fx.mixed.keepManual'));
    const a = btn.props.onPress();
    const b = btn.props.onPress();
    await Promise.all([a, b]);
    await s.settle();
    equal(env.log.switchToManual.length, calls);
    s.unmount();
  }
});

test('小-7 再取得で反映できなかった時：題は「保存できませんでした」・本文は反映できなかった旨だけ（題と同じ文を重ねない）', async () => {
  const { env, s } = await open('rate-setup', { ...ON, consent: 'present', trip: autoTripRow(), snapshot: snapshot({ fetchedAt: daysAgo(1), receivedAt: daysAgo(1) }), refreshResult: (t) => (t === 'manual' ? fetchedResult({ tripUpdate: { kind: 'failed', tripId: 1, reason: 'write_error' } }) : NOT_DUE) });
  await s.press(L(env, 'fx.refetch.button'));
  const a = env.log.alerts[0];
  equal(a.title, L(env, 'trip.alert.saveFailed.title'));
  equal(a.message, L(env, 'fx.result.applyFailed'));
  ok(L(env, 'fx.result.applyFailed') !== L(env, 'trip.alert.saveFailed.title'));
  s.unmount();
});

test('小-8 手動の入力に切り替えた後（「手動に切り替える」・確認の「手動で入力」）は「再取得」を出さない', async () => {
  const { env, s } = await open('rate-setup', { ...ON, consent: 'present', trip: autoTripRow() });
  ok(pressable(s, L(env, 'fx.refetch.button')), '自動の旅行には出る');
  await s.press(L(env, 'fx.switch.toManualButton'));
  equal(pressable(s, L(env, 'fx.refetch.button')), undefined, '手動の入力に切り替えた後は出さない');
  s.unmount();
  const manual = await open('rate-setup', { ...ON, consent: 'present', trip: tripRow() });
  equal(pressable(manual.s, L(manual.env, 'fx.refetch.button')), undefined, '手動の旅行には出ない');
  manual.s.unmount();
});

/* ───────────── 再取得の待ちの文 ───────────── */

test('小-2b 再取得の結果が「間隔の内側」の時：次に押せる時刻が分かれば {time} つきの文、押した後の状態から分かる（最後の試み＋60秒）', async () => {
  const attempt = new Date().toISOString();
  const { env, s } = await open('rate-setup', { ...ON, consent: 'present', trip: autoTripRow(), snapshot: snapshot({ fetchedAt: daysAgo(1), receivedAt: daysAgo(1) }) });
  env.scn.refreshResult = (t) => {
    if (t === 'manual') env.scn.stateOver = { lastAttemptAt: attempt };
    return t === 'manual' ? NOT_DUE : NOT_DUE;
  };
  await s.press(L(env, 'fx.refetch.button'));
  const a = env.log.alerts[0];
  const next = new Date(Date.parse(attempt) + 60e3).toISOString();
  equal(a.title, L(env, 'fx.refetch.wait', { time: CORES.INSTANT.formatInstantText(next, { now: new Date(), t: env.t, clock: '24h', language: 'ja', offsetAt: () => 540 }) }));
  ok(a.title !== L(env, 'fx.refetch.waitGeneric'));
  s.unmount();
});

test('小-2 再取得：次に押せる時刻が分かる時は {time} つきの文・分からない時は時刻なしの文。時刻は端末の書き方（日本時間・24時間）で出る', async () => {
  const { env, s } = await open('rate-setup', { ...ON, consent: 'present', trip: autoTripRow(), snapshot: snapshot({ fetchedAt: new Date(Date.now() - 600e3).toISOString(), receivedAt: new Date(Date.now() - 600e3).toISOString() }) });
  const btn = pressable(s, L(env, 'fx.refetch.button'));
  equal(btn.props.disabled, true);
  const texts = textsOf(s).join('|');
  ok(!texts.includes('{time}'), '差し込みが残らない');
  ok(/\d{1,2}:\d{2}/.test(texts), `時刻が出ている：${texts}`);
  ok(!texts.includes(L(env, 'fx.refetch.waitGeneric')), '時刻なしの文は出さない');
  s.unmount();
});

void FX_KEYS;

/* ───────────── 入口を出せない組：同意の画面から戻ったように再フォーカスされても、置き場を読まない ───────────── */

test('R4 入口を出せない組（無料・出所なし・Web の本番）：再フォーカス（同意の画面から戻る形）でも置き場を読み書きしない・取得しない（旅行の画面・設定の画面・同意の画面）', async () => {
  for (const name of ['rate-setup', 'fx-settings', 'fx-consent']) {
    // 為替の設定の画面は、プランを見ない（Human の決定 2026-12-05：無料版でも同意の撤回に届く）。無料版でも、出所が無い Build では何も読まない
    const gates = name === 'fx-settings' ? [{ plan: 'free', sourceReady: false }, { sourceReady: false }, { web: true }] : [{ plan: 'free' }, { sourceReady: false }, { web: true }];
    for (const g of gates) {
      const { env, s } = await open(name, { ...ON, consent: 'present', ...g });
      await s.refocus();
      await s.refocus();
      equal(env.log.kvReads + env.log.kvWrites, 0, `${name} ${JSON.stringify(g)}`);
      equal(env.log.refresh.length, 0, `${name} ${JSON.stringify(g)}`);
      s.unmount();
    }
  }
});

test('R5 出せる組：画面の戻りで読み直すのは「読むだけ」。同意・定期更新を書かず、取得の契機も呼ばない（旅行の画面・設定の画面。設定の画面は無料版も）', async () => {
  for (const [name, plan] of [['rate-setup', 'pro_plus'], ['fx-settings', 'pro_plus'], ['fx-settings', 'free']]) {
    const { env, s } = await open(name, { ...ON, plan, consent: 'present', periodicUpdate: true });
    const refreshes = env.log.refresh.length;
    await s.refocus();
    await s.refocus();
    equal(env.log.kvWrites, 0, name);
    deepEqual(env.log.consentWrites, [], name);
    deepEqual(env.log.periodicWrites, [], name);
    equal(env.log.refresh.length, refreshes, `${name}/${plan}：戻っても取得の契機を増やさない`);
    s.unmount();
  }
});
