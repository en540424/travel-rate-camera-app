/**
 * 為替の自動取得の同意：Human の決定（2026-12-05）に今のコードを合わせた変更の、核（React・DB・kv を使わない部分）の試験。
 *
 *  1 門を2段に分ける：`canShowFxSettings`（プランを見ない）・`fxEntryGate`（設定のタブの行の門。評価の順は available → sourceReady → Pro 以上）・`fxEntryVisibleFor`
 *    ・**`canShowFxUi`（旅行の画面・同意の画面の門）は Pro 以上のまま変えない**（無料版は新たに同意しない）
 *  2 Pro+ の同意は常に明示の選び（2026-12-06：Pro+ の同意は常に明示の選び（H-X42 §3 の同意の管理））：`describeConsentPrompt().periodicChoice`（Pro+ だけ `{ shown: true }`。既定の on も「明示かどうか」の分岐も無い）・
 *    `describeConsentScreen().explicitPeriodic`（初めての同意・再同意・取り消しの後の再同意・「定期更新を設定する」の全部で、未選択から始める・選ぶまで「同意する」を押せない）・`consentSaveOptions`（null を渡さない）
 *  3 無料版で取り消しの保存に失敗した間も、取り消しの操作を載せる枠を出す（`describeSettingsScreen` の `revokeRetry`）
 *
 * 式を試験の中に写さず、表の定める値と突き合わせる。画面・hook の動き（描画・押す）は `src/hooks/use-fx-w10c*.test.mjs`・`settings-tab-equivalence-w10c.test.mjs` が見る。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';

// `.ts` の読み込み（拡張子なしの import の解決）を登録する土台
import { CUR, NOW, ST } from './fx-w09-kit.test.mjs';

const ACT = await import('./fx-actions-core.ts');
const FS = await import('./fx-screen-core.ts');
const S = await import('./fx-settings-screen-core.ts');
const { FX_KEYS } = FS;

const PLANS = ['free', 'pro', 'pro_plus'];
const CONSENTS = ['none', 'present', 'old_version'];
const PERIODICS = [null, true, false];
const consentInput = (over = {}) => ({ enabled: true, loaded: true, busy: false, plan: 'pro_plus', consent: 'none', device: 'native', periodicUpdate: null, chosenPeriodic: null, ...over });
const keysOf = (lines) => lines.map((l) => l.key);

/* ───────────── 1 門を2段に分ける ───────────── */

test('canShowFxSettings：この環境で取得を使え・出所が設定されている時だけ真。プランを見ない（Free でも真）。投げたら偽。出所の判断が無い（省略）時は真', () => {
  const t = (available, sourceReady) => ACT.canShowFxSettings({ available: () => available, ...(sourceReady === undefined ? {} : { sourceReady: () => sourceReady }) });
  equal(t(true, true), true);
  equal(t(true, undefined), true, '省略は真（試験用）');
  equal(t(true, false), false, '出所が設定されていない＝本番の Build');
  equal(t(false, true), false, 'Web の本番');
  equal(t(false, false), false);
  equal(ACT.canShowFxSettings({ available: () => { throw new Error('x'); } }), false, 'available が投げたら偽');
  equal(ACT.canShowFxSettings({ available: () => true, sourceReady: () => { throw new Error('x'); } }), false, 'sourceReady が投げたら偽');
  // 真偽でない値は真とみなさない（sourceReady は `=== true` だけ）
  equal(ACT.canShowFxSettings({ available: () => true, sourceReady: () => 1 }), false);
});

test('canShowFxSettings と canShowFxUi の違いはプランだけ：Free は設定の画面の門だけ真・旅行の画面と同意の画面の門（canShowFxUi）は偽のまま。Pro 以上は両方真', () => {
  const mk = (tier, over = {}) => ACT.createFxActions({
    storage: {}, tier, now: () => new Date(), available: () => true, parseValue: (v) => v, readTrip: async () => null, confirmTripAutoRate: async () => true,
    pending: { get: () => null, clear: () => {} }, sourceReady: () => true, ...over,
  });
  equal(mk('free').canShowFxSettings(), true);
  equal(mk('free').canShowFxUi(), false, '無料版は新たに同意しない（同意の画面・旅行の画面の門は変えない）');
  for (const tier of ['pro', 'pro_plus']) {
    equal(mk(tier).canShowFxSettings(), true, tier);
    equal(mk(tier).canShowFxUi(), true, tier);
  }
  // 環境が出せない時は、プランに依らず両方偽
  for (const tier of PLANS) {
    equal(mk(tier, { available: () => false }).canShowFxSettings(), false, `Web の本番：${tier}`);
    equal(mk(tier, { sourceReady: () => false }).canShowFxSettings(), false, `出所なし：${tier}`);
    equal(mk(tier, { available: () => false }).canShowFxUi(), false);
    equal(mk(tier, { sourceReady: () => false }).canShowFxUi(), false);
  }
});

test('fxEntryGate：評価の順は available → sourceReady → Pro 以上。偽になったらそこで止める（出所が設定されていない本番の Build・Web の本番は closed＝何も読まない）', () => {
  const calls = [];
  const gate = (tier, available, sourceReady) => {
    calls.length = 0;
    return ACT.fxEntryGate({
      available: () => { calls.push('available'); return available; },
      tier,
      sourceReady: () => { calls.push('sourceReady'); return sourceReady; },
    });
  };
  // Web の本番：available で止まる（sourceReady を呼ばない）
  for (const tier of PLANS) {
    equal(gate(tier, false, true), 'closed', tier);
    deepEqual(calls, ['available'], `${tier}：available が偽なら sourceReady を見ない`);
  }
  // 出所が設定されていない（本番の Build）：closed（プランに依らず）
  for (const tier of PLANS) {
    equal(gate(tier, true, false), 'closed', tier);
    deepEqual(calls, ['available', 'sourceReady'], tier);
  }
  // 出せる環境：Pro 以上は open（読まずに出す）・無料版は needs_consent_read（同意が残っている時だけ出す）
  equal(gate('free', true, true), 'needs_consent_read');
  equal(gate('pro', true, true), 'open');
  equal(gate('pro_plus', true, true), 'open');
  // 投げたら closed
  equal(ACT.fxEntryGate({ available: () => { throw new Error('x'); }, tier: 'free' }), 'closed');
  equal(ACT.fxEntryGate({ available: () => true, tier: 'free', sourceReady: () => { throw new Error('x'); } }), 'closed');
  // 出所の判断が無い（省略）時は、出せる環境とみなす（`canShowFxEntry` と同じ）
  equal(ACT.fxEntryGate({ available: () => true, tier: 'free' }), 'needs_consent_read');
});

test('fxEntryGate の open は、旧い canShowFxEntry（Pro 以上かつ出せる環境）と全部の組で一致する：Pro 以上の利用者の画面は変わらない', () => {
  for (const tier of PLANS) for (const available of [true, false]) for (const sourceReady of [true, false, undefined]) {
    const deps = { available: () => available, tier, ...(sourceReady === undefined ? {} : { sourceReady: () => sourceReady }) };
    const old = ACT.canShowFxEntry(deps);
    const gate = ACT.fxEntryGate(deps);
    equal(gate === 'open', old, JSON.stringify({ tier, available, sourceReady }));
    if (tier === 'free') ok(gate !== 'open', '無料版は open にならない');
  }
});

test('fxEntryVisibleFor：open は常に出す・closed は常に出さない・無料版（needs_consent_read）は同意が present の時だけ。読んでいない（null）・読めない・版が古い・無しは出さない', () => {
  const statuses = [null, 'present', 'outdated', 'none', 'unreadable'];
  for (const c of statuses) {
    equal(ACT.fxEntryVisibleFor('open', c), true, `open ${c}`);
    equal(ACT.fxEntryVisibleFor('closed', c), false, `closed ${c}`);
    equal(ACT.fxEntryVisibleFor('needs_consent_read', c), c === 'present', `needs_consent_read ${c}`);
  }
});

/* ───────────── 2 再同意で定期更新を明示的に選ぶ ───────────── */

test('describeConsentPrompt（2026-12-06：Pro+ の同意は常に明示の選び（H-X42 §3 の同意の管理））：定期更新の選びは Pro+ だけが出す。初めての同意・再同意・取り消しの後の再同意の全部で同じ形。既定の on も「明示かどうか」の分岐（periodicExplicit）も持たない', () => {
  for (const plan of PLANS) for (const consent of CONSENTS) for (const cur of PERIODICS) {
    // 4つ目の引数（保存してある値）は、選びの形に影響しない（旧い呼び方でも同じ）
    const p = FS.describeConsentPrompt(plan, consent, 'native', cur);
    const label = JSON.stringify({ plan, consent, cur });
    const expectedShown = plan === 'pro_plus' && p.show;
    deepEqual(p.periodicChoice, { shown: expectedShown }, label);
    equal('periodicExplicit' in p, false, label);
    if (p.show) equal(p.keys.includes(FX_KEYS.consentPeriodic), plan === 'pro_plus', label);
  }
  // 出さない組（Web の本番・無料版・同意済み）は選びも出さない
  deepEqual(FS.describeConsentPrompt('pro_plus', 'old_version', 'web_production').periodicChoice, { shown: false });
  deepEqual(FS.describeConsentPrompt('free', 'none', 'native').periodicChoice, { shown: false });
  deepEqual(FS.describeConsentPrompt('pro_plus', 'present', 'native').periodicChoice, { shown: false });
});
test('describeConsentScreen（2026-12-06：Pro+ の同意は常に明示の選び（H-X42 §3 の同意の管理））：初めての同意（保存してある値が無い）も、定期更新を未選択（使う・使わない）から始める。既定の on のスイッチは無い。選ぶまで「同意する」を押せない。Pro は選びなしで同意だけ', () => {
  const v = S.describeConsentScreen(consentInput({ periodicUpdate: null }));
  ok(v.explicitPeriodic !== null, '明示の選び');
  equal(v.explicitPeriodic.chosen, false);
  equal(v.periodic.shown, true);
  equal(v.periodic.on, false, '既定の on は無い');
  equal(v.accept.enabled, false, '選ぶまで押せない');
  equal(S.describeConsentScreen(consentInput({ periodicUpdate: null, chosenPeriodic: false })).periodic.on, false, '選んだ値（使わない）');
  const picked = S.describeConsentScreen(consentInput({ periodicUpdate: null, chosenPeriodic: true }));
  equal(picked.periodic.on, true, '選んだ値（使う）');
  equal(picked.accept.enabled, true, '選んだら押せる');
  deepEqual(S.consentSaveOptions(picked), { periodicUpdate: true });
  // Pro は選びを出さず、すぐ押せて、同意だけ書く
  const pro = S.describeConsentScreen(consentInput({ plan: 'pro', periodicUpdate: null }));
  equal(pro.explicitPeriodic, null);
  equal(pro.periodic.shown, false);
  equal(pro.accept.enabled, true);
  deepEqual(S.consentSaveOptions(pro), {});
});
test('describeConsentScreen：再同意（版が古い）・取り消しの後の再同意は、定期更新を未選択から始める（on と見せない）。選ぶまで「同意する」を押せない。選んだ値が先。Pro・無料版は選びを出さない', () => {
  const cases = [
    { name: '版が古い・保存値なし', over: { consent: 'old_version', periodicUpdate: null } },
    { name: '版が古い・保存値 on', over: { consent: 'old_version', periodicUpdate: true } },
    { name: '版が古い・保存値 off', over: { consent: 'old_version', periodicUpdate: false } },
    { name: '取り消しの後・保存値 on', over: { consent: 'none', periodicUpdate: true } },
    { name: '取り消しの後・保存値 off', over: { consent: 'none', periodicUpdate: false } },
  ];
  for (const { name, over } of cases) {
    const un = S.describeConsentScreen(consentInput(over));
    ok(un.explicitPeriodic !== null, `${name}：明示の選び`);
    equal(un.explicitPeriodic.chosen, false, `${name}：未選択`);
    equal(un.periodic.on, false, `${name}：on と見せない`);
    equal(un.accept.enabled, false, `${name}：選ぶまで押せない`);
    deepEqual([un.explicitPeriodic.pick.key, un.explicitPeriodic.useLabel.key, un.explicitPeriodic.skipLabel.key], [FX_KEYS.consentPeriodicPick, FX_KEYS.consentPeriodicUse, FX_KEYS.consentPeriodicSkip]);
    equal(un.periodic.shown, true);
    equal(un.show, true);
    for (const chosen of [true, false]) {
      const c = S.describeConsentScreen(consentInput({ ...over, chosenPeriodic: chosen }));
      equal(c.explicitPeriodic.chosen, true, `${name}：選んだ`);
      equal(c.periodic.on, chosen, `${name}：選んだ値`);
      equal(c.accept.enabled, true, `${name}：選んだら押せる`);
      deepEqual(S.consentSaveOptions(c), { periodicUpdate: chosen }, `${name}：選んだ値を渡す`);
      equal(S.describeConsentScreen(consentInput({ ...over, chosenPeriodic: chosen, busy: true })).accept.enabled, false, `${name}：書き込み中は押せない`);
    }
  }
  // 再同意の一言は版が古い時だけ
  ok(keysOf(S.describeConsentScreen(consentInput({ consent: 'old_version' })).lines).includes(FX_KEYS.consentUpdated));
  ok(!keysOf(S.describeConsentScreen(consentInput({ consent: 'none', periodicUpdate: true })).lines).includes(FX_KEYS.consentUpdated));
  // Pro は選びを出さず、再同意でも「同意する」は押せる。無料版は画面を出さない
  for (const consent of ['old_version', 'none']) for (const periodicUpdate of PERIODICS) {
    const pro = S.describeConsentScreen(consentInput({ plan: 'pro', consent, periodicUpdate }));
    equal(pro.explicitPeriodic, null);
    equal(pro.periodic.shown, false);
    equal(pro.accept.enabled, true);
    deepEqual(S.consentSaveOptions(pro), {});
    const free = S.describeConsentScreen(consentInput({ plan: 'free', consent, periodicUpdate }));
    equal(free.show, false);
    equal(free.explicitPeriodic, null);
  }
});

test('describeConsentScreen：「定期更新を設定する」（同意済みで未設定の Pro+）も明示の選び。選ぶまで押せず、選んだ値を渡す。値がある時・Pro は「同意済みです」', () => {
  const un = S.describeConsentScreen(consentInput({ consent: 'present', periodicUpdate: null }));
  equal(un.periodicSetup, true);
  ok(un.explicitPeriodic !== null);
  equal(un.explicitPeriodic.chosen, false);
  equal(un.periodic.on, false);
  equal(un.accept.enabled, false);
  equal(un.accept.label.key, FX_KEYS.settingsPeriodicSetup);
  for (const chosen of [true, false]) {
    const c = S.describeConsentScreen(consentInput({ consent: 'present', periodicUpdate: null, chosenPeriodic: chosen }));
    equal(c.accept.enabled, true);
    deepEqual(S.consentSaveOptions(c), { periodicUpdate: chosen });
  }
  for (const over of [{ periodicUpdate: true }, { periodicUpdate: false }, { plan: 'pro', periodicUpdate: null }]) {
    const known = S.describeConsentScreen(consentInput({ consent: 'present', ...over }));
    equal(known.already, true, JSON.stringify(over));
    equal(known.explicitPeriodic, null);
  }
});

test('consentSaveOptions は null・undefined を値として渡さない：全部の組で、渡すなら真偽。明示の選びで未選択の間（押せない）は、渡しても off（on を書かない）', () => {
  for (const plan of PLANS) for (const consent of CONSENTS) for (const periodicUpdate of PERIODICS) for (const chosenPeriodic of [null, true, false]) {
    const view = S.describeConsentScreen(consentInput({ plan, consent, periodicUpdate, chosenPeriodic }));
    const options = S.consentSaveOptions(view);
    const label = JSON.stringify({ plan, consent, periodicUpdate, chosenPeriodic });
    if ('periodicUpdate' in options) equal(typeof options.periodicUpdate, 'boolean', label);
    if (view.explicitPeriodic !== null && !view.explicitPeriodic.chosen) {
      equal(view.accept.enabled, false, label);
      ok(options.periodicUpdate !== true, `未選択のまま on を渡さない：${label}`);
    }
  }
});

/* ───────────── 3 無料版で取り消しの保存に失敗した間 ───────────── */

const settingsInput = (over = {}) => ({
  enabled: true, loaded: true, plan: 'free', consent: 'present', device: 'native', periodicUpdate: true, state: null, snapshot: null, now: new Date('2026-12-05T03:00:00.000Z'), activeTrip: null, revokeRetry: false, ...over,
});

test('describeSettingsScreen（無料版）：同意が残っていれば、自動取得 on・取り消し・プランの注・無料版の案内を出す（定期更新は出さない）。同意が無ければ取り消しは出さず、案内だけ', () => {
  const on = S.describeSettingsScreen(settingsInput());
  equal(on.available, true);
  equal(on.autoFetch.shown, true);
  equal(on.autoFetch.on, true);
  equal(on.autoFetch.enabled, true);
  equal(on.revoke.shown, true);
  equal(on.planNotice.key, FX_KEYS.settingsPlanDropped);
  equal(on.guide.key, FX_KEYS.settingsFreeGuide);
  equal(on.periodic.shown, false);
  equal(on.autoFetch.turnsOnWith, null, '無料版は on にする道を持たない（新たに同意しない）');
  const none = S.describeSettingsScreen(settingsInput({ consent: 'none' }));
  equal(none.available, true);
  equal(none.autoFetch.shown, false);
  equal(none.revoke.shown, false);
  equal(none.guide.key, FX_KEYS.settingsFreeGuide);
});

test('describeSettingsScreen（無料版・revokeRetry）：取り消しの保存に失敗して同意が none と読まれる間も、取り消しの操作を載せる枠（autoFetch）と取り消しを出す。スイッチは操作できない。無料版でなければ今までと同じ', () => {
  const retry = S.describeSettingsScreen(settingsInput({ consent: 'none', revokeRetry: true }));
  equal(retry.autoFetch.shown, true, '枠を出す');
  ok(retry.autoFetch.label !== null && retry.autoFetch.label.key === FX_KEYS.settingsAutoFetch, '枠の題');
  equal(retry.autoFetch.on, false);
  equal(retry.autoFetch.enabled, false, 'スイッチは操作できない');
  equal(retry.revoke.shown, true, '取り消しの再試行');
  // revokeRetry が偽なら、同意が無い無料版は枠を出さない
  equal(S.describeSettingsScreen(settingsInput({ consent: 'none', revokeRetry: false })).autoFetch.shown, false);
  // Pro 以上は revokeRetry の有無で枠の見え方が変わらない（今までどおり）
  for (const plan of ['pro', 'pro_plus']) for (const consent of ['none', 'present']) {
    const a = S.describeSettingsScreen(settingsInput({ plan, consent, revokeRetry: false }));
    const b = S.describeSettingsScreen(settingsInput({ plan, consent, revokeRetry: true }));
    deepEqual(a.autoFetch, b.autoFetch, `${plan}/${consent}`);
  }
  // 入口が出せない時は何も出さない
  equal(S.describeSettingsScreen(settingsInput({ enabled: false, consent: 'none', revokeRetry: true })).autoFetch.shown, false);
});

/* ───────────── 本物の置き場（createFxStorage）で通す：同意（定期更新 on）→ 取り消し → 同じ起動のまま同意の画面を開く ───────────── */

function memoryIo(initial = {}, { failSet = false } = {}) {
  const data = new Map(Object.entries(initial));
  let failing = failSet;
  return { data, setFailing: (v) => { failing = v; }, io: { get: async (k) => data.get(k) ?? null, set: async (k, v) => { if (failing) throw new Error('書けない'); data.set(k, v); } } };
}

test('本物の置き場（2026-12-06：取り消しと Pro の同意は定期更新の欄を消す（Human の決定 2026-12-05 §3・検品の中-1））：Pro+ が同意（定期更新 on）→ 取り消し（書けた）→ 同じ起動で同意の画面を開くと、保存してある値は無く（null）、未選択から始める（既定の on にしない）', async () => {
  const mem = memoryIo();
  const storage = ST.createFxStorage(mem.io, { isKnownCurrency: CUR.isCurrencyCode, now: () => NOW });
  equal(await storage.writeConsent({ version: 1, acceptedAt: NOW.toISOString() }, true), true);
  equal(await storage.readConsentStatus(), 'present');
  equal(await storage.writeConsent(null), true, '取り消しが書けた');
  // 取り消しが書けた後：同意は none・定期更新の欄は消えている（取り消しは定期更新の欄も消す）
  equal(await storage.readConsentStatus(), 'none');
  equal(await storage.readPeriodicUpdate(), null, '書けた取り消しの後は、保存してある値が無い（null）');
  equal('periodicUpdate' in JSON.parse(mem.data.get('fx_settings_v1')), false, '置き場にも定期更新の欄が無い');
  const view = S.describeConsentScreen(consentInput({ consent: 'none', periodicUpdate: await storage.readPeriodicUpdate() }));
  ok(view.explicitPeriodic !== null, '取り消しの後の再同意は、明示の選び');
  equal(view.periodic.on, false, '未選択（on と見せない）');
  equal(view.accept.enabled, false, '選ぶまで押せない');
  // 選んだ値で同意し直せる：置き場の値が選んだ値に変わる
  const chosen = S.describeConsentScreen(consentInput({ consent: 'none', periodicUpdate: true, chosenPeriodic: false }));
  equal(await storage.writeConsent({ version: 1, acceptedAt: NOW.toISOString() }, S.consentSaveOptions(chosen).periodicUpdate), true);
  equal(await storage.readConsentStatus(), 'present');
  equal(await storage.readPeriodicUpdate(), false, '選んだ値（使わない）が保存された');
});

test('本物の置き場（2026-12-06：Pro+ の同意は常に明示の選び（H-X42 §3 の同意の管理））：取り消しの保存が失敗している間（メモリの印で定期更新が null と読める間）の同意の画面も、初めての同意と同じ明示の選び（既定の on に戻る端の場合を残さない）。書けた後に保存してある値が戻っても同じ', async () => {
  const mem = memoryIo();
  const storage = ST.createFxStorage(mem.io, { isKnownCurrency: CUR.isCurrencyCode, now: () => NOW });
  await storage.writeConsent({ version: 1, acceptedAt: NOW.toISOString() }, false);
  mem.setFailing(true);
  equal(await storage.writeConsent(null), false, '取り消しが書けない');
  equal(await storage.readConsentStatus(), 'none', 'メモリの印：通信しない側');
  equal(await storage.readPeriodicUpdate(), null, '印が効いている間は null');
  const during = S.describeConsentScreen(consentInput({ consent: 'none', periodicUpdate: await storage.readPeriodicUpdate() }));
  ok(during.explicitPeriodic !== null, '保留中・未確認の間も明示の選び');
  equal(during.periodic.on, false, '既定の on にならない');
  equal(during.accept.enabled, false);
  // 書けなかった取り消しは何も消さない（置き場には元の同意と元の定期更新の欄が残る＝取り消しが書かれていない）
  const kept = JSON.parse(mem.data.get('fx_settings_v1'));
  equal(kept.periodicUpdate, false, '取り消しが書けなかった間は、置き場の定期更新の欄は元のまま');
  ok(kept.consent !== null && kept.consent !== undefined, '置き場の同意も元のまま');
  mem.setFailing(false);
  equal(await storage.writeConsent(null), true, '取り消しが書けた');
  equal(await storage.readPeriodicUpdate(), null, '書けた後は定期更新の欄が消えている（null。元の値 off が戻らない）');
  const after = S.describeConsentScreen(consentInput({ consent: 'none', periodicUpdate: await storage.readPeriodicUpdate() }));
  equal(after.periodic.on, false, '初めの選びにしない');
  ok(after.explicitPeriodic !== null);
  // 保存してある値が on でも、初めの選びにしない
  const proToPlus = S.describeConsentScreen(consentInput({ consent: 'none', periodicUpdate: true }));
  equal(proToPlus.periodic.on, false);
  equal(proToPlus.accept.enabled, false);
});
/* ───────────── 検品の中-1：取り消しと Pro の同意は定期更新の欄を消す（Pro+ の「使う」→ 取り消し → Pro で同意 → Pro+ で、選ばないまま定期取得が再開しない） ───────────── */

const SCH = await import('./fx-schedule-core.ts');
const TAG_M1 = '2026-12-06：取り消しと Pro の同意は定期更新の欄を消す（Human の決定 2026-12-05 §3・検品の中-1）';
const actionsOf = (storage, tier) => ACT.createFxActions({
  storage, tier, now: () => NOW, available: () => true, parseValue: (v) => v, readTrip: async () => null, confirmTripAutoRate: async () => true,
  pending: { get: () => null, clear: () => {} }, sourceReady: () => true,
});
const fetchCtx = (settings, tier) => ({ tier, settings, state: SCH.INITIAL_FX_STATE, snapshot: null, activeTripAuto: true, now: NOW });
const rawSettings = (mem) => JSON.parse(mem.data.get('fx_settings_v1'));

test(`本物の置き場（${TAG_M1}）：Pro+ で「使う」→ 取り消し → Pro で同意し直す → Pro+ に上がる。定期更新の値は残らず（null）、同意の画面は「定期更新を設定する」の明示の選びになり、選ぶまで定期取得は再開しない`, async () => {
  const mem = memoryIo();
  const storage = ST.createFxStorage(mem.io, { isKnownCurrency: CUR.isCurrencyCode, now: () => NOW });
  const plus = actionsOf(storage, 'pro_plus');
  const pro = actionsOf(storage, 'pro');
  deepEqual(await plus.saveConsent({ periodicUpdate: true }), { ok: true });
  equal(await storage.readPeriodicUpdate(), true);
  // 対照：「使う」を選んでいる間は、定期取得（起動・前面）が通る
  const chosenSettings = await storage.readSettings();
  equal(SCH.shouldFetch('launch', fetchCtx(chosenSettings, 'pro_plus')), true, '対照：選んだ間は通る');
  equal(SCH.shouldFetch('foreground', fetchCtx(chosenSettings, 'pro_plus')), true);
  // 取り消し（書けた）：定期更新の欄も消える
  deepEqual(await plus.revokeConsent(), { ok: true });
  equal(await storage.readPeriodicUpdate(), null, '取り消しで定期更新の値が消える（null）');
  equal('periodicUpdate' in rawSettings(mem), false, '置き場にも無い');
  // Pro に下がって同意し直す（Pro は定期更新の選びが無い＝同意だけ）
  deepEqual(await pro.saveConsent(), { ok: true });
  equal(await storage.readConsentStatus(), 'present');
  equal(await storage.readPeriodicUpdate(), null, 'Pro の同意でも定期更新の値は無いまま');
  // Pro+ に上がる：同意は在り、定期更新は未設定
  const settings = await storage.readSettings();
  equal(SCH.hasFxConsent(settings), true);
  const view = await plus.readView();
  equal(view.consent, 'present');
  equal(view.periodicUpdate, null);
  equal(SCH.shouldFetch('launch', fetchCtx(settings, 'pro_plus')), false, '選ばないまま起動の定期取得が再開しない');
  equal(SCH.shouldFetch('foreground', fetchCtx(settings, 'pro_plus')), false, '選ばないまま前面の定期取得が再開しない');
  const screen = S.describeConsentScreen(consentInput({ consent: view.consent, periodicUpdate: view.periodicUpdate }));
  equal(screen.periodicSetup, true, '「定期更新を設定する」の明示の選びに入る');
  ok(screen.explicitPeriodic !== null);
  equal(screen.periodic.on, false, '未選択（on と見せない）');
  equal(screen.accept.enabled, false, '選ぶまで押せない');
  // 選ぶと（使う）定期取得が通る
  deepEqual(await plus.setPeriodicUpdate(true), { ok: true });
  equal(SCH.shouldFetch('launch', fetchCtx(await storage.readSettings(), 'pro_plus')), true, '選んだ後は通る');
});

test(`本物の置き場（${TAG_M1}）：取り消しを挟まなくても、選びが無い同意（Pro の同意・Pro+ で選びを渡さない同意）は定期更新の欄を消す。選びを渡せば、その値を書く`, async () => {
  const mem = memoryIo();
  const storage = ST.createFxStorage(mem.io, { isKnownCurrency: CUR.isCurrencyCode, now: () => NOW });
  const plus = actionsOf(storage, 'pro_plus');
  const pro = actionsOf(storage, 'pro');
  // Pro+ で「使う」→ Pro で同意し直す（版が古い再同意など。取り消しなし）
  deepEqual(await plus.saveConsent({ periodicUpdate: true }), { ok: true });
  equal(await storage.readPeriodicUpdate(), true);
  deepEqual(await pro.saveConsent(), { ok: true });
  equal(await storage.readPeriodicUpdate(), null, 'Pro の同意は定期更新の欄を消す');
  equal('periodicUpdate' in rawSettings(mem), false);
  equal(SCH.shouldFetch('launch', fetchCtx(await storage.readSettings(), 'pro_plus')), false);
  // 選びを渡す同意は、その値を書く（使わない・使う）
  deepEqual(await plus.saveConsent({ periodicUpdate: false }), { ok: true });
  equal(await storage.readPeriodicUpdate(), false);
  deepEqual(await plus.saveConsent({ periodicUpdate: true }), { ok: true });
  equal(await storage.readPeriodicUpdate(), true);
  // Pro+ でも選びを渡さない同意は消す（選びの無い同意は、前の値を引き継がない）
  deepEqual(await plus.saveConsent(), { ok: true });
  equal(await storage.readPeriodicUpdate(), null);
  // Pro が選びを渡しても書かない（Pro は定期更新を選べない）
  deepEqual(await pro.saveConsent({ periodicUpdate: true }), { ok: true });
  equal(await storage.readPeriodicUpdate(), null);
});

test(`本物の置き場（${TAG_M1}）：取り消しの保存が失敗した間は置き場の同意も定期更新の欄も元のまま（メモリの印で null と読む）。その後 Pro が同意し直すと、元の値は残らない`, async () => {
  const mem = memoryIo();
  const storage = ST.createFxStorage(mem.io, { isKnownCurrency: CUR.isCurrencyCode, now: () => NOW });
  const plus = actionsOf(storage, 'pro_plus');
  const pro = actionsOf(storage, 'pro');
  deepEqual(await plus.saveConsent({ periodicUpdate: true }), { ok: true });
  mem.setFailing(true);
  deepEqual(await plus.revokeConsent(), { ok: false, reason: 'write_failed' });
  equal(await storage.readPeriodicUpdate(), null, 'メモリの印が効いている間は null');
  equal(rawSettings(mem).periodicUpdate, true, '置き場の定期更新の欄は元のまま（取り消しが書かれていない）');
  ok(rawSettings(mem).consent !== null);
  mem.setFailing(false);
  deepEqual(await pro.saveConsent(), { ok: true });
  equal(await storage.readPeriodicUpdate(), null, '同意し直した後も、元の値（on）は戻らない');
  equal('periodicUpdate' in rawSettings(mem), false);
  const settings = await storage.readSettings();
  equal(SCH.shouldFetch('launch', fetchCtx(settings, 'pro_plus')), false);
});
