/**
 * GX-06 の C2 の画面：記録が 0 件の旅行の基準通貨の変更（`trip-edit.tsx`・`use-trip-home-change.ts`。設計書 §3-3・gx05 §14）。
 * 本物の画面と hook を、偽の依存（`screen-env-w10b.mjs`）で動かす。ここで固定する物：
 * - 基準通貨の行を出さない利用者（既存の円の利用者）の画面と呼び出しは、この単位の前（`397e00ce`）と同じ
 * - 記録が在る・件数が分からない旅行では変える操作を出さない／前の単位のレートと予算を黙って残さない
 * - 書く順（基準通貨・レート・予算の 1 文が先）と、断られた・途中で失敗した時の文
 * - INV-03・INV-09・INV-12・INV-21（この画面の経路。渡した引数を本物の C2 に流す）
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { register } from 'node:module';
import { test } from 'node:test';

register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const { makeEnv, loadScreen, effectsOf, snapshot, tripRow, autoTripRow, withLineIconStyles } = await import('../../tools/test-helpers/screen-env-w10b.mjs');
const { real, readSrc } = await import('../../tools/test-helpers/screen-harness-w10b.mjs');
const PICK = await real('lib/currency-picker-core.ts');

const OLD = withLineIconStyles(execFileSync('git', ['show', '397e00ce:src/app/trip-edit.tsx'], { encoding: 'utf8' }).replace(/\r\n/g, '\n'));
const NEW = readSrc('app/trip-edit.tsx');

const STORED = { home: 'JPY', source: 'stored' };
const DAY = 86400e3;
const ymd = (ms) => new Date(ms).toISOString().slice(0, 10);
const RATES = (date) => ({ USD: { rate: 1, date }, JPY: { rate: 150, date }, EUR: { rate: 0.9, date }, KRW: { rate: 1300, date } });
const fresh = (over = {}) => snapshot({ rates: RATES(ymd(Date.now())), ...over });
const aged = (days) => {
  const at = new Date(Date.now() - days * DAY).toISOString();
  return snapshot({ fetchedAt: at, receivedAt: at, rates: RATES(ymd(Date.now() - days * DAY)) });
};
const totals = (candidateCount, purchasedCount) => ({ candidateCount, candidateTotalJpy: 0, purchasedCount, purchasedTotalJpy: 0 });
const FX_ON = { plan: 'pro', sourceReady: true, consent: 'present' };

async function open(opts = {}) {
  const { text = NEW, modules: overrides = {}, ...scn } = opts;
  const env = await makeEnv({ screen: 'trip-edit', trip: tripRow(), ...scn });
  // この単位の偽物（旅行の行の読み直し・件数・基準通貨の書き込み）は、共用の道具でなくここで差し替える
  Object.assign(env.log, { changeHome: [], writes: [], reloads: 0, storeReads: [] });
  const world = { row: env.scn.trip, written: null };
  const trips = {
    ...env.tripOps,
    editTrip: async (...args) => {
      // 空の更新は行の読み直しだけ（本物が何も書かない事は、下の DB の試験で固定する）
      if (Object.keys(args[1]).length === 0) { env.log.storeReads.push(args[0]); return { ok: true }; }
      env.log.writes.push('editTrip'); await scn.editGate; if (scn.editThrows) throw new Error('edit failed'); return env.tripOps.editTrip(...args);
    },
    switchTrip: async (...args) => { env.log.writes.push('switchTrip'); return env.tripOps.switchTrip(...args); },
    changeTripHomeCurrency: async (id, input) => {
      env.log.changeHome.push({ id, input });
      env.log.writes.push('changeTripHomeCurrency');
      if (scn.changeHomeThrows === 'before') throw new Error('write failed');
      const out = scn.trips?.changeHome ?? { changed: true };
      if (out.changed) world.written = { ...world.row, target_currency: input.target_currency, manual_rate: input.autoRate ? 0 : input.manual_rate, budget_jpy: input.budget_jpy, rate_mode: input.autoRate ? 'auto' : world.row.rate_mode === null ? null : 'manual' };
      // 1 文は書けて、その後の読み直しで投げる形
      if (scn.changeHomeThrows === 'after') throw new Error('reload failed');
      return out;
    },
  };
  const screen = await loadScreen(text, env, 'trip-edit.tsx', {
    extraModules: {
      ...overrides,
      '@/hooks/use-trips': { useTrips: () => ({ activeTrip: env.state.activeTrip, ...trips }) },
      '@/hooks/use-all-history': {
        useAllHistory: () => ({
          tripMap: new Map([[world.row.id, world.row]]),
          totalsByTrip: new Map(scn.totals ? [[world.row.id, scn.totals]] : []),
          loaded: scn.historyLoaded !== false,
          reload: async () => { env.log.reloads += 1; if (world.written) world.row = world.written; env.rt.touch(); },
        }),
      },
      '@/lib/home-currency-default-load': { loadDefaultHome: async () => { if (scn.defaultHomeFails) throw new Error('kv'); return scn.defaultHome ?? STORED; } },
    },
  });
  screen.render();
  await screen.settle();
  const t = env.t;
  const ui = () => screen.ui();
  const input = (key) => ui().inputs.find((i) => i.accessibilityLabel === t(key));
  const api = {
    env, screen, t, input,
    has: (text) => ui().texts.some((x) => x.includes(text)),
    button: (label) => ui().pressables.find((p) => p.label === label),
    async press(p) { ok(p, '押す物が無い'); if (p.props.disabled === true) return false; p.props.onPress(); await screen.settle(); return true; },
    async type(key, value) { input(key).onChangeText(value); await screen.settle(); },
    rate: () => input('trip.form.rate.label'),
    budget: () => input('trip.form.budget.label'),
    changeButton: () => api.button(t('homeCurrency.change')),
    // 選ぶ画面から戻ると、画面はもう一度フォーカスされる（2 枚目を開ける）
    async pickHome(code) { await api.press(api.changeButton()); PICK.deliverCurrencyPick(code); await screen.settle(); await screen.refocus(); },
    async chip(code) { return api.press(api.button(code)); },
    saveButton: () => api.button(t('tripEdit.button.save')),
    canSave: () => api.saveButton().props.disabled !== true,
    async save() { return api.press(api.saveButton()); },
    get log() { return env.log; },
    alertTitles: () => env.log.alerts.map((a) => a.title),
  };
  return api;
}

/** 基準通貨を EUR にして、レート 0.9・予算 400 を入れる */
async function toEur(a) {
  await a.pickHome('EUR');
  await a.type('trip.form.rate.label', '0.9');
  await a.type('trip.form.budget.label', '400');
}
const EUR_INPUT = { target_currency: 'EUR', manual_rate: 0.9, budget_jpy: 400, autoRate: null };

/* ───────── 出す・出さない ───────── */

test('基準通貨の行を出さない利用者（既存の円の利用者・読み込めない）は、この単位の前と画面も呼び出しも同じ。C2 は呼ばない', async () => {
  const trips = [tripRow(), tripRow({ base_currency: 'JPY', manual_rate: 0 }), autoTripRow(), tripRow({ archived_at: '2026-12-02 00:00:00', is_active: 0 })];
  let compared = 0;
  for (const extra of [{ defaultHome: { home: 'JPY', source: 'legacy' } }, { defaultHomeFails: true }]) {
    for (const trip of trips) {
      for (const gate of [{ plan: 'free' }, FX_ON]) {
        for (const records of [{}, { totals: totals(0, 2) }, { historyLoaded: false }]) {
          const run = async (text) => {
            const a = await open({ text, trip, ...gate, ...extra, ...records, snapshot: fresh() });
            const steps = [{ view: a.screen.snapshot(), effects: effectsOf(a.env) }];
            if (a.rate()) await a.type('trip.form.rate.label', '155');
            await a.type('trip.form.name.label', '別');
            await a.save();
            steps.push({ view: a.screen.snapshot(), effects: effectsOf(a.env) });
            equal(a.log.changeHome.length, 0);
            return steps;
          };
          deepEqual(await run(NEW), await run(OLD), JSON.stringify({ extra, trip: trip.base_currency, gate: gate.plan, records }));
          compared += 1;
        }
      }
    }
  }
  ok(compared >= 48, `組の数 ${compared}`);
});

test('記録が 0 件で、作成の画面が基準通貨の行を出す利用者には「基準通貨」と「変更」を出す。開くだけでは何も書かない', async () => {
  for (const source of ['stored', 'device', 'none', 'unreadable', 'undetermined']) {
    const a = await open({ defaultHome: { home: source === 'none' ? null : 'JPY', source } });
    ok(a.has(a.t('homeCurrency.label')), source);
    ok(a.changeButton(), source);
    deepEqual(a.log.writes, []);
  }
});

test('記録が 1 件でも在る旅行（候補だけでも）は、変える操作が無く、理由の 1 行だけ', async () => {
  for (const counts of [totals(1, 0), totals(0, 1), totals(3, 2)]) {
    const a = await open({ totals: counts });
    equal(a.changeButton(), undefined);
    ok(a.has(a.t('tripEdit.home.hasRecords')));
  }
});

test('件数を読み終えていない・読めない間は、変えられない側', async () => {
  const a = await open({ historyLoaded: false });
  equal(a.changeButton(), undefined);
  ok(a.has(a.t('tripEdit.home.unknownRecords')));
});

/* ───────── 選んだ後の入力 ───────── */

test('選ぶ画面は purpose=home・旅行の説明つき。選ぶと前の単位のレートと予算は欄から消え、入れ直すまで保存できない。前の予算は前の通貨の額と分かる形で出す', async () => {
  const a = await open({ totals: totals(0, 0) });
  await a.pickHome('EUR');
  deepEqual(a.log.router.at(-1), ['push', { pathname: '/currency-select', params: { mode: 'pick', purpose: 'home', scope: 'trip', current: 'JPY', home: 'JPY' } }]);
  equal(a.rate().value, '');
  equal(a.budget().value, '');
  ok(a.has(a.t('tripEdit.home.reenter')));
  ok(a.has(a.t('tripEdit.home.previousBudget', { amount: 'sym:JPY60000', previous: 'JPY', home: 'EUR' })));
  equal(a.canSave(), false);
  await a.type('trip.form.rate.label', '0.9');
  equal(a.canSave(), false, '予算が空のまま');
  await a.type('trip.form.budget.label', '0');
  equal(a.canSave(), true, '予算なしは 0 を入れる');
  await a.type('trip.form.budget.label', '400');
  await a.type('trip.form.rate.label', '');
  equal(a.canSave(), false, 'レートが空のまま');
  deepEqual(a.log.writes, []);
});

test('前の予算が 0 の旅行は、予算の欄が空でも保存できる（0 のまま）', async () => {
  const a = await open({ trip: tripRow({ budget_jpy: 0 }) });
  await a.pickHome('EUR');
  await a.type('trip.form.rate.label', '0.9');
  await a.save();
  equal(a.log.changeHome[0].input.budget_jpy, 0);
});

test('元の基準通貨を選び直すと、レートと予算は元に戻り、C2 は呼ばない', async () => {
  const a = await open();
  await toEur(a);
  await a.pickHome('JPY');
  equal(a.rate().value, '150');
  equal(a.budget().value, '60000');
  await a.save();
  equal(a.log.changeHome.length, 0);
});

test('選んだ後で別の基準通貨を選び直すと、入れた数字はまた消える（前の単位の数字を次の単位で保存しない）', async () => {
  const a = await open();
  await toEur(a);
  await a.pickHome('KRW');
  equal(a.rate().value, '');
  equal(a.budget().value, '');
  equal(a.canSave(), false);
});

test('現地通貨と基準通貨は同時に変えない：理由を出して保存できない', async () => {
  const a = await open();
  await toEur(a);
  await a.chip('KRW');
  await a.type('trip.form.rate.label', '1400');
  ok(a.has(a.t('tripEdit.home.oneAtATime')));
  equal(a.canSave(), false);
  await a.chip('USD');
  equal(a.rate().value, '0.9', '通貨ごとの入力は残る');
  equal(a.canSave(), true);
});

test('国内になる基準通貨を選ぶと、レートを聞かずに 0 で書く', async () => {
  const a = await open();
  await a.pickHome('USD');
  equal(a.rate(), undefined);
  await a.type('trip.form.budget.label', '400');
  await a.save();
  deepEqual(a.log.changeHome, [{ id: 1, input: { target_currency: 'USD', manual_rate: 0, budget_jpy: 400, autoRate: null } }]);
  equal(a.log.saveRate.length, 0);
});

/* ───────── 保存 ───────── */

test('保存は、基準通貨・レート・予算の 1 文が先で、その後に名前・期間。使用中の切り替えは最後。予備のレート表は円の旅行だけ', async () => {
  const a = await open({ activeTripRow: tripRow({ id: 99 }), activeTripId: 99, trip: tripRow({ is_active: 0 }) });
  await toEur(a);
  await a.type('trip.form.name.label', '別の名前');
  await a.press(a.screen.ui().pressables.find((p) => p.label.includes(a.t('tripEdit.active.title'))));
  await a.save();
  deepEqual(a.log.writes, ['changeTripHomeCurrency', 'editTrip', 'switchTrip']);
  deepEqual(a.log.changeHome, [{ id: 1, input: EUR_INPUT }]);
  deepEqual(a.log.editTrip[0].fields, { name: '別の名前', budget_jpy: 400, base_currency: 'USD', manual_rate: 0.9, started_at: null, ended_at: null });
  equal(a.log.saveRate.length, 0);
  equal(a.log.router.at(-1), 'back');
});

test('基準通貨を円へ変えた時は、予備のレート表に新しいレートを書く', async () => {
  const a = await open({ trip: tripRow({ target_currency: 'EUR', manual_rate: 0.9 }) });
  await a.pickHome('JPY');
  await a.type('trip.form.rate.label', '150');
  await a.type('trip.form.budget.label', '60000');
  await a.save();
  deepEqual(a.log.saveRate, [['USD', 150]]);
});

test('2 度押しでも C2 は 1 回・戻るも 1 回', async () => {
  const a = await open();
  await toEur(a);
  const button = a.saveButton();
  button.props.onPress();
  button.props.onPress();
  await a.screen.settle();
  equal(a.log.changeHome.length, 1);
  equal(a.log.router.filter((x) => x === 'back').length, 1);
});

/* ───────── 断られた・失敗した ───────── */

test('記録が在って断られた（開いている間に増えた）時は、何も書かず、理由を伝えて、件数と欄を読み直す', async () => {
  const a = await open({ trips: { changeHome: { changed: false, reason: 'has_records' } } });
  await toEur(a);
  await a.save();
  deepEqual(a.log.writes, ['changeTripHomeCurrency']);
  deepEqual(a.alertTitles(), [a.t('tripEdit.home.refused.hasRecords')]);
  equal(a.log.reloads, 1);
  equal(a.log.router.includes('back'), false);
  equal(a.rate().value, '150');
  equal(a.budget().value, '60000');
});

test('旅行が無い・値が不正で断られた時も、何も書いていない事を伝える', async () => {
  for (const [reason, key] of [['not_found', 'tripEdit.home.refused.notFound'], ['invalid_rate', 'tripEdit.home.refused.other'], ['invalid_budget', 'tripEdit.home.refused.other'], ['invalid_currency', 'tripEdit.home.refused.other'], ['invalid_auto_rate', 'tripEdit.home.refused.other']]) {
    const a = await open({ trips: { changeHome: { changed: false, reason } } });
    await toEur(a);
    await a.save();
    deepEqual(a.log.writes, ['changeTripHomeCurrency'], reason);
    deepEqual(a.alertTitles(), [a.t(key)], reason);
    equal(a.log.router.includes('back'), false);
  }
});

test('基準通貨の書き込みが例外の時は、他を書かず、「確かめてください」（書いていないとは言い切らない）', async () => {
  const a = await open({ changeHomeThrows: 'before' });
  await toEur(a);
  await a.save();
  deepEqual(a.log.writes, ['changeTripHomeCurrency']);
  deepEqual(a.alertTitles(), [a.t('tripEdit.home.unconfirmed')]);
  equal(a.log.router.includes('back'), false);
});

test('基準通貨は書けて、名前・期間が書けなかった時は、その事を伝えて画面に残る。欄は書けた値のまま', async () => {
  for (const scn of [{ editThrows: true }, { trips: { editOutcome: { ok: false, reason: 'not_applied' } } }]) {
    const a = await open(scn);
    await toEur(a);
    await a.save();
    deepEqual(a.log.writes, ['changeTripHomeCurrency', 'editTrip']);
    deepEqual(a.alertTitles(), [a.t('tripEdit.home.partial')]);
    equal(a.log.router.includes('back'), false);
    equal(a.rate().value, '0.9');
    equal(a.budget().value, '400');
    equal(a.canSave(), true);
    // 書けた後は「選び直している間」の表示が残らない
    equal(a.has(a.t('tripEdit.home.reenter')), false);
  }
});

test('書けた後の読み直しで投げた時は、前の単位のレートと予算を欄に戻さない。もう一度保存しても前の単位の値は渡らない', async () => {
  const a = await open({ changeHomeThrows: 'after' });
  await toEur(a);
  await a.save();
  deepEqual(a.alertTitles(), [a.t('tripEdit.home.unconfirmed')]);
  deepEqual([a.rate().value, a.budget().value], ['0.9', '400']);
  await a.save();
  deepEqual(a.log.changeHome.map((x) => x.input), [EUR_INPUT, EUR_INPUT]);
  ok(a.log.editTrip.every((x) => x.fields.budget_jpy === 400 && x.fields.manual_rate === 0.9));
});

test('書けた後（旅行は EUR）に元の JPY を選ぶと新しい選択として欄は空。別の通貨を経て EUR へ戻すと、保存済みの EUR の値が出る（前の単位の写しを出さない）', async () => {
  const a = await open({ changeHomeThrows: 'after' });
  await toEur(a);
  await a.save();
  await a.pickHome('JPY');
  deepEqual([a.rate().value, a.budget().value, a.canSave()], ['', '', false]);
  await a.pickHome('EUR');
  deepEqual([a.rate().value, a.budget().value], ['0.9', '400']);
});

/* ───────── 自動の旅行 ───────── */

test('自動の旅行：新しい組の値が保存済みの値から作れれば自動のまま。通信せず、手入力の欄も出さない（INV-09・21）', async () => {
  const a = await open({ ...FX_ON, trip: autoTripRow(), snapshot: fresh() });
  await a.pickHome('EUR');
  equal(a.rate(), undefined);
  ok(a.has('0.9'));
  await a.type('trip.form.budget.label', '400');
  await a.save();
  const { input } = a.log.changeHome[0];
  deepEqual([input.manual_rate, input.autoRate.local, input.autoRate.home, input.autoRate.rate], [0, 'USD', 'EUR', 0.9]);
  deepEqual(Object.keys(a.log.editTrip[0].fields).sort(), ['budget_jpy', 'ended_at', 'name', 'started_at']);
  equal(a.log.refresh.filter((x) => x !== 'stored').length, 0);
  equal(a.log.saveRate.length + a.log.switchToManual.length + a.log.changeLocal.length, 0);
});

test('自動の旅行：値が作れない・7 日超・模擬・Pro でない時は、手入力を求めて手入力の旅行にする（黙って使わない）', async () => {
  const cases = {
    none: { ...FX_ON, snapshot: null },
    old: { ...FX_ON, snapshot: aged(9) },
    tooOld: { ...FX_ON, snapshot: aged(20) },
    mock: { ...FX_ON, snapshot: fresh({ provider: 'mock' }) },
    outOfGuide: { ...FX_ON, snapshot: fresh({ suspect: ['EUR'] }) },
    lapsed: { plan: 'free', sourceReady: true, consent: 'present', snapshot: fresh() },
    // 取得日時が DB へ書けない形（独立検品の低 9）
    nonZ: { ...FX_ON, snapshot: fresh({ fetchedAt: new Date(Date.now() - 600e3).toISOString().replace('Z', '+00:00') }) },
  };
  for (const [label, scn] of Object.entries(cases)) {
    const a = await open({ ...scn, trip: autoTripRow() });
    await a.pickHome('EUR');
    ok(a.rate(), label);
    equal(a.rate().value, '', label);
    ok(a.has(a.t('tripEdit.home.manualNeeded')), label);
    await a.type('trip.form.budget.label', '400');
    equal(a.canSave(), false, label);
    await a.type('trip.form.rate.label', '0.8');
    await a.save();
    deepEqual(a.log.changeHome[0].input, { target_currency: 'EUR', manual_rate: 0.8, budget_jpy: 400, autoRate: null }, label);
    deepEqual([a.log.editTrip[0].fields.manual_rate, a.log.switchToManual.length], [0.8, 0], label);
    equal(a.log.refresh.filter((x) => x !== 'stored').length, 0, label);
  }
});

test('画面を開いたままで値が 7 日を超えたら、その値では保存せず、手入力を求める', async (t) => {
  const a = await open({ ...FX_ON, trip: autoTripRow(), snapshot: fresh() });
  await a.pickHome('EUR');
  await a.type('trip.form.budget.label', '400');
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 8 * DAY });
  await a.save();
  deepEqual(a.log.writes, []);
  ok(a.rate());
});

/* ───────── DB まで（INV-03・12・21） ───────── */

test('INV-03・12・21：画面が渡した引数を本物の C2 に流す。記録 0 件なら 1 文で変わり、候補が 1 件でも在れば全部の列が不変・他の旅行も不変', async () => {
  const { openExpoSqliteCompat } = await import('../../tools/store-assets/engine/fixtures/expo-sqlite-node.mjs');
  const { migrateDatabase } = await real('db/schema.ts');
  const T = await real('db/queries/trips.ts');
  const FLOW = await real('db/queries/trip-write-flow.ts');
  const TRIP_RATE = await real('lib/fx/trip-rate-core.ts');
  const db = openExpoSqliteCompat(':memory:');
  await migrateDatabase(db, { allowV8: true });
  const other = await T.insertTrip(db, { name: '他', budget_jpy: 1, base_currency: 'KRW', manual_rate: 0.11 });
  const id = await T.insertTrip(db, { name: '欧州', budget_jpy: 60000, base_currency: 'USD', manual_rate: 150 });
  const row = (i) => db.getFirstAsync('SELECT * FROM trips WHERE id = ?', i);
  const stored = [];
  const ops = FLOW.createDbTripOps(db, { activeTripId: () => id, setActiveTrip: (trip) => stored.push(trip), setSelectedCurrency: () => { throw new Error('C2 は選択中の通貨を変えない'); } });

  const a = await open({ ...FX_ON, trip: autoTripRow({ id }), snapshot: fresh() });
  await a.pickHome('EUR');
  await a.type('trip.form.budget.label', '400');
  await a.save();
  const otherBefore = await row(other);
  deepEqual(await ops.changeTripHomeCurrency(id, a.log.changeHome[0].input), { changed: true });
  const changed = await row(id);
  // 使用中の旅行なら、store は新しい基準通貨の行になる
  deepEqual(stored.map((x) => [x.id, x.target_currency, x.budget_jpy]), [[id, 'EUR', 400]]);
  deepEqual([changed.target_currency, changed.rate_mode, changed.manual_rate, changed.auto_rate_home, changed.budget_jpy], ['EUR', 'auto', 0, 'EUR', 400]);
  equal(TRIP_RATE.resolveTripRate(changed, new Date(), false).rate, 0.9);
  deepEqual(await row(other), otherBefore);

  await db.runAsync("INSERT INTO conversion_history (trip_id, currency, foreign_amount, jpy_amount, rate_used, is_purchased) VALUES (?, 'USD', 1, 1, 1, 0)", id);
  const before = await row(id);
  deepEqual(await ops.changeTripHomeCurrency(id, { target_currency: 'KRW', manual_rate: 1300, budget_jpy: 1 }), { changed: false, reason: 'has_records' });
  deepEqual(await row(id), before);

  // 中-2：空の更新は何も書かず（全部の列が同じ。`updated_at` も）、行を読んで store へ入れる
  await db.runAsync("UPDATE trips SET updated_at = '2000-01-01 00:00:00' WHERE id = ?", id);
  const untouched = await row(id);
  stored.length = 0;
  deepEqual(await ops.editTrip(id, {}), { ok: true });
  deepEqual(await row(id), untouched);
  deepEqual(stored.map((x) => [x.id, x.target_currency]), [[id, 'EUR']]);
});

/* ───────── 独立検品の直し ───────── */

test('2 回選び直してから元へ戻すと、開いた時の数字に戻る（途中の空の欄を写しにしない）', async () => {
  const a = await open({ totals: totals(0, 0) });
  const opened = [a.rate().value, a.budget().value];
  await a.pickHome('EUR');
  await a.type('trip.form.budget.label', '400');
  await a.pickHome('KRW');
  await a.pickHome('JPY');
  deepEqual([a.rate().value, a.budget().value], opened);
});

test('手動の旅行は、保存してある値が使えても自動にしない', async () => {
  const a = await open({ ...FX_ON, snapshot: fresh() });
  await a.pickHome('EUR');
  ok(a.rate(), 'レートの欄が出る');
  equal(a.rate().value, '');
  ok(!a.has(a.t('tripEdit.home.manualNeeded')));
  await a.type('trip.form.rate.label', '0.8');
  await a.type('trip.form.budget.label', '400');
  await a.save();
  deepEqual(a.log.changeHome[0].input, { target_currency: 'EUR', manual_rate: 0.8, budget_jpy: 400, autoRate: null });
});

test('基準通貨を書けた後に現地通貨を変えても、前の基準通貨の下書きは出ない', async () => {
  const a = await open({ editThrows: true });
  await a.chip('EUR');
  await a.type('trip.form.rate.label', '162'); // 円の単位の下書き
  await a.chip('USD');
  await a.pickHome('GBP');
  await a.type('trip.form.rate.label', '0.8');
  await a.type('trip.form.budget.label', '400');
  await a.save();
  equal(a.log.changeHome.length, 1);
  await a.chip('EUR');
  equal(a.rate().value, '');
});

test('予算の記号とレートの単位は、選んだ基準通貨', async () => {
  const a = await open();
  await a.pickHome('EUR');
  const texts = a.screen.ui().texts;
  ok(texts.includes('sym:EUR'), texts.join('/'));
  ok(!texts.includes('sym:JPY') && !texts.includes(a.t('trip.form.rate.suffix.jpy')));
});

test('選び直した後に届いた、前の基準通貨の値は使わない', async () => {
  let release;
  const gate = new Promise((r) => { release = r; });
  const a = await open({ ...FX_ON, trip: autoTripRow(), snapshot: fresh() });
  const read = a.env.actions.readView;
  a.env.actions.readView = async () => { const view = await read(); await gate; return view; };
  await a.pickHome('EUR');
  a.env.actions.readView = async () => ({ ...(await read()), snapshot: null });
  await a.pickHome('KRW');
  release();
  await a.screen.settle();
  ok(a.has(a.t('tripEdit.home.manualNeeded')));
  ok(a.rate(), '手入力の欄のまま');
  await a.type('trip.form.rate.label', '1300');
  await a.type('trip.form.budget.label', '400');
  await a.save();
  equal(a.log.changeHome[0].input.autoRate, null);
});

test('基準通貨を変えた時は、開いた時と同じ文字のレートでも桁違いを確かめる', async () => {
  const flags = await real('config/feature-flags.ts');
  const a = await open({ modules: { '@/config/feature-flags': { ...flags, SHOW_MULTILINGUAL_UI: true } } });
  const openedRate = a.rate().value;
  await a.pickHome('EUR');
  await a.type('trip.form.rate.label', openedRate);
  await a.type('trip.form.budget.label', '400');
  await a.save();
  deepEqual(a.alertTitles(), [a.t('rateCheck.title')]);
  deepEqual(a.log.writes, []);
});

test('基準通貨を書けた後は、旅行の行を読み直す', async () => {
  const a = await open({ editThrows: true });
  await toEur(a);
  const before = a.log.reloads;
  await a.save();
  equal(a.log.reloads, before + 1);
});

test('中-2：基準通貨の書き込みが投げた時は、使用中の旅行の store を読み直す（空の更新）。投げない道では呼ばない', async () => {
  const thrown = await open({ changeHomeThrows: 'after' });
  await toEur(thrown);
  await thrown.save();
  deepEqual(thrown.log.storeReads, [thrown.env.scn.trip.id]);
  const good = await open();
  await toEur(good);
  await good.save();
  deepEqual(good.log.storeReads, []);
});

test('低-1：書けて欄を確定した後、旅行の保存の途中の押下は何もしない（保存と「戻る」は 1 回）', async () => {
  let release;
  const gate = new Promise((r) => { release = r; });
  const a = await open({ editGate: gate });
  await toEur(a);
  a.saveButton().props.onPress();
  await a.screen.settle();
  await a.save();
  release();
  await a.screen.settle();
  equal(a.log.writes.filter((w) => w === 'editTrip').length, 1);
  equal(a.log.router.filter((r) => r === 'back').length, 1);
  await a.save();
  equal(a.log.router.filter((r) => r === 'back').length, 1, '戻った後も');
});

test('低-1：保存が失敗した後は、もう一度押せる（基準通貨を変えない保存も同じ）', async () => {
  for (const change of [true, false]) {
    const a = await open({ editThrows: true });
    if (change) await toEur(a);
    await a.save();
    await a.save();
    equal(a.log.writes.filter((w) => w === 'editTrip').length, 2, `${change}`);
  }
});

test('低-2：保存の直前に値が使えなくなって手入力に替わる時は、1 行を出して読み上げる', async (t) => {
  const a = await open({ ...FX_ON, trip: autoTripRow(), snapshot: fresh() });
  await a.pickHome('EUR');
  await a.type('trip.form.budget.label', '400');
  const line = a.t('tripEdit.home.manualNeeded');
  ok(!(a.env.log.announced ?? []).includes(line));
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 8 * DAY });
  await a.save();
  ok(a.has(line));
  ok(a.env.log.announced.includes(line));
});

test('低-4：レートを聞かない時は予算だけの文。前の予算の文は、通貨が同じになったら出さない。現地通貨も変えている間は値の説明を出さない', async () => {
  const auto = await open({ ...FX_ON, trip: autoTripRow(), snapshot: fresh() });
  await auto.pickHome('EUR');
  ok(auto.has(auto.t('tripEdit.home.reenterBudget')));
  ok(!auto.has(auto.t('tripEdit.home.reenter')));
  ok(auto.has(auto.t('tripCreated.summary.rate')));
  await auto.chip('KRW');
  ok(!auto.has(auto.t('tripCreated.summary.rate')), '値の説明を出さない');

  const domestic = await open();
  await domestic.pickHome('USD');
  ok(domestic.has(domestic.t('tripEdit.home.reenterBudget')));

  const manual = await open();
  await manual.pickHome('EUR');
  ok(manual.has(manual.t('tripEdit.home.reenter')));
  ok(!manual.has(manual.t('tripEdit.home.reenterBudget')));

  // 書けた後に読み直しで投げた形：旅行の行は EUR・選んだ通貨も EUR
  const written = await open({ changeHomeThrows: 'after' });
  await toEur(written);
  const previous = () => written.screen.ui().texts.some((x) => x.includes('JPY') && x.includes('EUR') && x.includes('60'));
  ok(previous());
  await written.save();
  ok(!written.has(written.t('tripEdit.home.previousBudget', { amount: 'sym:EUR400', previous: 'EUR', home: 'EUR' })));
});

test('低-5：使用中の自動の旅行は、基準通貨を書いた後に前の組の確認待ちを捨てて、保存済みの値で組み直す。使用中でない旅行は触らない', async () => {
  for (const active of [true, false]) {
    const trip = autoTripRow({ is_active: active ? 1 : 0 }); // 使用中の印が立つ旅行は、保存で切り替わる
    const value = { rate: 150, local: 'USD', home: 'JPY', date: ymd(Date.now()), provider: 'frankfurter', fetchedAt: new Date().toISOString() };
    const pending = { kind: 'confirm', tripId: trip.id, value, reason: 'surge', previousRate: null };
    const a = await open({ ...FX_ON, trip, snapshot: fresh(), pending, activeTripId: active ? trip.id : trip.id + 1, activeTripRow: active ? trip : tripRow({ id: trip.id + 1 }) });
    await a.pickHome('EUR');
    await a.type('trip.form.budget.label', '400');
    const before = a.log.refresh.filter((x) => x === 'stored').length;
    await a.save();
    equal(a.log.refresh.filter((x) => x === 'stored').length - before, active ? 1 : 0, `${active}`);
    equal(a.env.state.pendingSurge, active ? null : pending, `${active}`);
  }
});

test('低-A：保存の後、戻る先が無い開き方（直リンク・再読み込み）では旅行の一覧へ移る。戻る先があれば戻る', async () => {
  for (const [canGoBack, moved] of [[true, ['back']], [false, [['replace', '/trip']]]]) {
    const a = await open({ canGoBack });
    await a.save();
    deepEqual(a.log.router, moved, `${canGoBack}`);
  }
});

test('低-B：別の旅行の確認待ちは捨てない', async () => {
  const trip = autoTripRow();
  const value = { rate: 150, local: 'USD', home: 'JPY', date: ymd(Date.now()), provider: 'frankfurter', fetchedAt: new Date().toISOString() };
  const pending = { kind: 'confirm', tripId: trip.id + 1, value, reason: 'surge', previousRate: null };
  const a = await open({ ...FX_ON, trip, snapshot: fresh(), pending });
  await a.pickHome('EUR');
  await a.type('trip.form.budget.label', '400');
  await a.save();
  equal(a.log.changeHome.length, 1);
  equal(a.env.state.pendingSurge, pending);
});

test('低-B：基準通貨の書き込みが投げた道でも、前の組の確認待ちを捨てて組み直す', async () => {
  const trip = autoTripRow();
  const value = { rate: 150, local: 'USD', home: 'JPY', date: ymd(Date.now()), provider: 'frankfurter', fetchedAt: new Date().toISOString() };
  const a = await open({ ...FX_ON, trip, snapshot: fresh(), pending: { kind: 'confirm', tripId: trip.id, value, reason: 'surge', previousRate: null }, changeHomeThrows: 'after' });
  await a.pickHome('EUR');
  await a.type('trip.form.budget.label', '400');
  const before = a.log.refresh.filter((x) => x === 'stored').length;
  await a.save();
  equal(a.env.state.pendingSurge, null);
  equal(a.log.refresh.filter((x) => x === 'stored').length - before, 1);
});

test('低-B：保存してある値を読んでいる途中は、「手入力してください」を出さず、読み上げない', async () => {
  let release;
  const gate = new Promise((r) => { release = r; });
  const a = await open({ ...FX_ON, trip: autoTripRow(), snapshot: fresh() });
  const read = a.env.actions.readView;
  a.env.actions.readView = async () => { const view = await read(); await gate; return view; };
  await a.pickHome('EUR');
  const line = a.t('tripEdit.home.manualNeeded');
  ok(!a.has(line));
  ok(!(a.env.log.announced ?? []).includes(line));
  release();
  await a.screen.settle();
  ok(!a.has(line));
});
