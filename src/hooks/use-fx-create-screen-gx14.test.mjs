/**
 * GX-14：旅行の作成画面の「参考レートを取得」（設計書 §4-4）。本物の `trip-create.tsx`・`use-fx-create-screen.ts`・`fx-create-screen-core.ts` を、
 * 偽の依存（`screen-env-w10b.mjs`）で動かす。ここで固定する物：
 * - 公開の形（出所が無い Build・無料・Web の本番）の画面と呼び出しは、GX-14 の前（`f9f77ac7`）と同じ。置き場の読み書き 0・通信の契機 0
 * - 押した時だけ通信する／組（L・H）の違う値・確認の要る値・古すぎる値で作らない／手入力の値を自動の旅行に渡さない
 * - INV-03・INV-09・INV-12・INV-21（この画面の経路。作成の引数を本物の `insertTrip` に流す）
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { register } from 'node:module';
import { test } from 'node:test';

register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const { makeEnv, loadScreen, snapshot, tripRow } = await import('../../tools/test-helpers/screen-env-w10b.mjs');
const { real, readSrc, loadModuleText, component, createElement } = await import('../../tools/test-helpers/screen-harness-w10b.mjs');
const [HOME_CORE, CREATE_CORE, PICK, TRIP_RATE, DECIMAL] = await Promise.all([
  real('lib/home-currency-default-core.ts'),
  real('utils/trip-create-core.ts'),
  real('lib/currency-picker-core.ts'),
  real('lib/fx/trip-rate-core.ts'),
  real('utils/decimal-input.ts'),
]);

// 欄の下の理由の部品は、本物を読み込む（`hasNumberInputError` を画面が呼ぶ）
const NUMBER_ERROR = loadModuleText(
  readSrc('components/number-input-error.tsx'),
  'number-input-error.tsx',
  {
    'react-native': { StyleSheet: { create: (x) => x } },
    '@/components/themed-text': { ThemedText: component('ThemedText') }, '@/components/ui/LineIcon': { LineIcon: () => null },
    '@/i18n': { useT: () => (key) => key },
    '@/theme/tokens': { color: {} },
    '@/utils/decimal-input': DECIMAL,
    '@/hooks/use-announce': { useAnnounce: () => {} },
  },
  { createElement },
);

const OLD = execFileSync('git', ['show', 'f9f77ac7:src/app/trip-create.tsx'], { encoding: 'utf8' }).replace(/\r\n/g, '\n');
const NEW = readSrc('app/trip-create.tsx');

const DAY = 86400e3;
const ymd = (ms) => new Date(ms).toISOString().slice(0, 10);
const RATES = (date, over = {}) => ({ USD: { rate: 1, date }, JPY: { rate: 150, date }, EUR: { rate: 0.9, date }, KRW: { rate: 1300, date }, ...over });
const fresh = (over = {}) => snapshot({ receivedAt: new Date(Date.now() - 600e3).toISOString(), rates: RATES(ymd(Date.now())), ...over });
const aged = (days, over = {}) => {
  const at = new Date(Date.now() - days * DAY).toISOString();
  return snapshot({ fetchedAt: at, receivedAt: at, rates: RATES(ymd(Date.now() - days * DAY)), ...over });
};
/** 受け取ったのは最近で、値の日付だけが古い（間隔の内側の `not_due`＝今の値） */
const oldRate = (days) => aged(days, { receivedAt: new Date(Date.now() - 600e3).toISOString() });
const FETCHED = { status: 'fetched', tripUpdate: { kind: 'skipped', reason: 'no_active_trip', tripId: null } };
const deferred = () => { let resolve; const promise = new Promise((r) => { resolve = r; }); return { promise, resolve }; };
const NOT_DUE = { status: 'skipped', reason: 'not_due' };

/** 画面を開く。`opts.home`＝既定の基準通貨の読み込みの結果（Promise でもよい） */
async function open(opts = {}) {
  const { text = NEW, home = { home: 'JPY', source: 'device' }, currency = 'USD', limit = false, ...scn } = opts;
  const env = await makeEnv({ screen: 'trip-edit', trip: tripRow(), plan: 'pro', sourceReady: true, consent: 'present', snapshot: fresh(), ...scn });
  env.React.useReducer = (reducer, init) => {
    const [value, set] = env.React.useState(init);
    return [value, (action) => set((v) => reducer(v, action))];
  };
  const created = [];
  let held = null;
  const trips = {
    activeTrip: null,
    hasAnyTripData: async () => false,
    createTrip: async (...args) => { created.push(['create', ...args]); await held; return limit ? null : { id: 9 }; },
    endCurrentAndCreateTrip: async (...args) => { created.push(['end', ...args]); return { id: 10 }; },
    editTrip: async () => ({ ok: true }),
  };
  const screen = await loadScreen(text, env, 'trip-create.tsx', {
    extraModules: {
      '@/hooks/use-trips': { useTrips: () => trips },
      // 一覧は届いている形（旅行の色は、id 1 の次の色が作成へ渡る）
      '@/hooks/use-all-history': { useAllHistory: () => ({ tripMap: new Map([[1, tripRow()]]), loaded: true }) },
      '@/stores/settings-store': { useSettingsStore: (select) => select({ selectedCurrency: currency }) },
      '@/lib/home-currency-default': { saveHomeCurrency: async () => true },
      '@/lib/home-currency-default-core': HOME_CORE,
      '@/lib/home-currency-default-load': { loadDefaultHome: () => Promise.resolve(home) },
      '@/utils/trip-create-core': CREATE_CORE,
      '@/components/number-input-error': NUMBER_ERROR,
    },
  });
  screen.render();
  await screen.settle();
  const t = env.t;
  const nodes = (name, node = screen.tree, out = []) => {
    if (Array.isArray(node)) node.forEach((n) => nodes(name, n, out));
    else if (node && typeof node === 'object') {
      if (node.type?.displayName === name) out.push(node);
      nodes(name, node.children, out);
    }
    return out;
  };
  const input = (label) => screen.ui().inputs.find((i) => i.accessibilityLabel === label);
  const api = {
    env, screen, created, t,
    input,
    hold(promise) { held = promise; },
    async type(key, value) { input(t(key)).onChangeText(value); await screen.settle(); },
    texts: () => screen.ui().texts,
    has: (text) => screen.ui().texts.some((x) => x.includes(text)),
    button: (label) => screen.ui().pressables.find((p) => p.label.includes(label)),
    fetchButton: () => screen.ui().pressables.find((p) => p.label === t('fx.create.fetch') || p.label === t('fx.create.fetching')),
    useButton: () => screen.ui().pressables.find((p) => p.label.startsWith(t('fx.create.useValue').split('（')[0])),
    manualButton: () => screen.ui().pressables.find((p) => p.label === t('fx.create.enterManually')),
    selected: () => api.useButton()?.props.accessibilityState.selected ?? null,
    async press(p) { ok(p, '押す物が無い'); if (p.props.disabled === true) return false; p.props.onPress(); await screen.settle(); return true; },
    async get() { return api.press(api.fetchButton()); },
    async chip(code) { return api.press(screen.ui().pressables.find((p) => p.label === code)); },
    async changeHome(code) { await api.press(api.button(t('homeCurrency.change'))); PICK.deliverCurrencyPick(code); await screen.settle(); },
    createButton: () => api.button(t('tripCreate.button.create')),
    async create() { return api.press(api.createButton()); },
    async endCurrent() { nodes('TripLimitSheet')[0].props.onEndCurrent(); await screen.settle(); },
    async open() { await api.type('trip.form.name.label', '旅'); },
  };
  return api;
}

const VALUE = (over = {}) => ({ rate: 150, local: 'USD', home: 'JPY', ...over });
/** 作成の呼び出し：[種類, 名前, 予算, 現地通貨, 手入力のレート, 基準通貨, 自動の値の { rate, local, home } | null] */
const calls = (a) => a.created.map(([kind, nm, bud, cur, r, home, auto]) => [kind, nm, bud, cur, r, home, auto ? { rate: auto.rate, local: auto.local, home: auto.home } : null]);
const AUTO = ['create', '旅', 0, 'USD', 0, 'JPY', VALUE()];
const manual = (rate, over = {}) => ['create', '旅', 0, over.cur ?? 'USD', rate, over.home ?? 'JPY', null];

/* ───────── 公開の形 ───────── */

test('公開の形：取得の入口を出せない組（出所が無い・無料・Web の本番・国内）は、GX-14 の前と画面も呼び出しも同じ。置き場の読み書き 0・通信の契機 0', async () => {
  const gates = [];
  for (const plan of ['free', 'pro', 'pro_plus']) {
    for (const sourceReady of [false, true]) {
      for (const web of [false, true]) {
        if (plan !== 'free' && sourceReady && !web) continue;
        gates.push({ plan, sourceReady, web });
      }
    }
  }
  // 門が開く組でも、国内の旅行には何も出ない
  gates.push({ plan: 'pro', sourceReady: true, web: false, currency: 'JPY', domestic: true });
  const homes = [{ home: 'JPY', source: 'legacy' }, { home: 'JPY', source: 'device' }, { home: 'USD', source: 'stored' }, { home: null, source: 'none' }];
  let compared = 0;
  for (const { domestic, ...gate } of gates) {
    for (const home of domestic ? homes.slice(0, 2) : homes) {
      for (const consent of ['absent', 'present']) {
        for (const limit of [false, true]) {
          const run = async (text) => {
            const a = await open({ ...gate, home, consent, limit, text });
            const steps = [];
            // 今の版は、後ろに「自動の値なし・旅行の色」が足される。前の版と比べるのはその手前まで
            const sent = () => a.created.map((c) => {
              if (text === OLD) return c;
              deepEqual(c.slice(6), [null, 'sunset']);
              return c.slice(0, 6);
            });
            const mark = () => steps.push({ view: a.screen.snapshot(), created: JSON.parse(JSON.stringify(sent())), router: [...a.env.log.router], alerts: a.env.log.alerts.map((x) => [x.title, x.message, x.buttons]) });
            mark();
            await a.open(); mark();
            if (a.input(a.t('trip.form.rate.label'))) await a.type('trip.form.rate.label', '155');
            mark();
            await a.create(); mark();
            if (limit && a.created.length > 0) { await a.endCurrent(); mark(); }
            await a.screen.refocus(); mark();
            equal(a.env.log.kvReads + a.env.log.kvWrites, 0, '置き場の読み書き');
            deepEqual(a.env.log.refresh, [], '通信の契機');
            a.screen.unmount();
            return steps;
          };
          const label = JSON.stringify({ gate, home, consent, limit });
          deepEqual(await run(NEW), await run(OLD), label);
          compared += 1;
        }
      }
    }
  }
  ok(compared > 150, `組の数 ${compared}`);
});

/* ───────── 通信は押した時だけ ───────── */

test('開く・通貨や基準通貨を選ぶ・戻って来る、だけでは通信せず値も出ない。「参考レートを取得」を押した時だけ create が 1 回（INV-09）', async () => {
  const a = await open();
  await a.open();
  await a.chip('EUR');
  await a.chip('USD');
  await a.changeHome('EUR');
  await a.changeHome('JPY');
  await a.screen.refocus();
  deepEqual(a.env.log.refresh, []);
  equal(a.useButton(), undefined);
  equal(a.fetchButton().label, a.t('fx.create.fetch'));
  await a.get();
  deepEqual(a.env.log.refresh, ['create']);
  equal(a.env.log.consentWrites.length, 0);
});

test('2 度押し：同じ描画の 2 回の押下でも通信は 1 回。取得中はボタンが押せず、作成の中も押せない', async () => {
  const gate = deferred();
  const a = await open({ refreshResult: () => gate.promise });
  const button = a.fetchButton();
  button.props.onPress();
  button.props.onPress();
  await a.screen.settle();
  deepEqual(a.env.log.refresh, ['create']);
  equal(a.fetchButton().label, a.t('fx.create.fetching'));
  equal(a.fetchButton().props.disabled, true);
  gate.resolve(NOT_DUE);
  await a.screen.settle();
  equal(a.selected(), true);
});

test('同意が無い：ボタンは押せず、理由と同意の画面への入口を出す。戻って同意があっても勝手に取得しない（自動にするのと同じ）', async () => {
  const a = await open({ consent: 'absent' });
  equal(a.fetchButton().props.disabled, true);
  ok(a.has(a.t('fx.switch.needsConsent')));
  a.fetchButton().props.onPress();
  await a.screen.settle();
  deepEqual(a.env.log.refresh, []);
  await a.press(a.button(a.t('fx.consent.open')));
  deepEqual(a.env.log.router.at(-1), ['push', '/fx-consent']);
  a.env.scn.consent = 'present';
  await a.screen.refocus();
  equal(a.fetchButton().props.disabled, false);
  ok(!a.has(a.t('fx.switch.needsConsent')));
  deepEqual(a.env.log.refresh, []);
});

test('取得の時に同意が無くなっていた：値を出さず、同意の理由に切り替える', async () => {
  const a = await open({ refreshResult: () => { a.env.scn.consent = 'absent'; return { status: 'skipped', reason: 'consent' }; } });
  await a.get();
  equal(a.useButton(), undefined);
  ok(a.has(a.t('fx.switch.needsConsent')));
});

/* ───────── 値を使って作る ───────── */

test('新しい値：値・出所・状態・参考値の注意を出し、「このレートを使う」を選んだ状態にする。作成は自動の値を渡し、手入力の値は渡さない（INV-21）', async () => {
  const a = await open();
  await a.open();
  await a.type('trip.form.rate.label', '999');
  await a.get();
  equal(a.selected(), true);
  equal(a.manualButton().props.accessibilityState.selected, false);
  equal(a.input(a.t('trip.form.rate.label')), undefined, '自動を選んでいる間は手入力の欄を出さない');
  for (const key of ['fx.state.fresh', 'fx.notice.reference', 'fx.notice.usage']) ok(a.has(a.t(key)), key);
  ok(a.has(a.t('fx.switch.toAutoValue', { local: 'USD', rate: '150', home: 'JPY', date: ymd(Date.now()) })));
  ok(a.has(a.t('fx.provenance.auto', { provider: a.t('fx.provider.frankfurter'), date: ymd(Date.now()) })));
  ok(a.has('home:1500:JPY'), 'プレビューは自動の値で');
  await a.create();
  deepEqual(calls(a), [AUTO]);
});

test('手で入力を選ぶと、打った文字が残っていて、手入力の値で作る（今までの 5 つの後ろは、自動の値なしと旅行の色）', async () => {
  const a = await open();
  await a.open();
  await a.type('trip.form.rate.label', '155');
  await a.get();
  await a.press(a.manualButton());
  equal(a.selected(), false);
  equal(a.input(a.t('trip.form.rate.label')).value, '155');
  await a.create();
  deepEqual(a.created, [['create', '旅', 0, 'USD', 155, 'JPY', null, 'sunset']]);
});

test('自動を選んでいる時は、手入力の欄の読めない文字・桁違いの値は、作成を止めず確認も出さない。取得だけして手入力が空でも作れる', async () => {
  for (const typed of ['abc', '0.0001', '']) {
    const a = await open();
    await a.open();
    await a.type('trip.form.rate.label', typed);
    await a.get();
    ok(!a.has(a.t('form.checkInput')), typed);
    await a.create();
    deepEqual(a.env.log.alerts, [], typed);
    deepEqual(calls(a), [AUTO], typed);
  }
});

test('無料版の上限のシートで終了を確かめた後も、同じ自動の値で作る', async () => {
  const a = await open({ limit: true });
  await a.open();
  await a.get();
  await a.create();
  await a.endCurrent();
  deepEqual(calls(a), [AUTO, ['end', '旅', 0, 'USD', 0, 'JPY', VALUE()]]);
});

test('選んだ後に入口の門が閉じた（解約など）：出ている値は残して、その値で作る。新しい取得の入口は消える', async () => {
  const a = await open({ snapshot: aged(2), refreshResult: () => FETCHED });
  await a.open();
  await a.get();
  ok(a.fetchButton(), '閉じる前は取り直せる');
  a.env.scn.sourceReady = false;
  a.env.rt.touch();
  await a.screen.settle();
  equal(a.fetchButton(), undefined);
  equal(a.selected(), true);
  await a.create();
  deepEqual(calls(a), [AUTO]);
});

/* ───────── 組の取り違えを作らない ───────── */

test('取得した後に現地通貨を変えた：値を消し、手入力で作る。元の通貨へ戻しても前の値は戻らない', async () => {
  const a = await open();
  await a.open();
  await a.get();
  await a.chip('EUR');
  equal(a.useButton(), undefined);
  equal(a.createButton().props.disabled, true, '前の値では作れない');
  await a.chip('USD');
  equal(a.useButton(), undefined, '戻しても消えたまま');
  equal(a.createButton().props.disabled, true);
  await a.chip('EUR');
  await a.type('trip.form.rate.label', '170');
  await a.create();
  deepEqual(calls(a), [manual(170, { cur: 'EUR' })]);
});

test('取得した後に基準通貨を変えた：値を消し、手入力で作る', async () => {
  const a = await open();
  await a.open();
  await a.get();
  await a.changeHome('EUR');
  equal(a.useButton(), undefined);
  await a.changeHome('JPY');
  equal(a.useButton(), undefined);
  await a.changeHome('EUR');
  await a.type('trip.form.rate.label', '0.95');
  await a.create();
  deepEqual(calls(a), [manual(0.95, { home: 'EUR' })]);
});

test('描画と同じ時に届いた前の組の値は使わない：通貨を変えた直後の描画に、前の値が出ない', async () => {
  const a = await open();
  await a.get();
  a.screen.ui().pressables.find((p) => p.label === 'EUR').props.onPress();
  a.screen.render();
  equal(a.useButton(), undefined);
});

for (const [name, change] of [
  ['現地通貨を変えた', async (a) => a.chip('EUR')],
  ['現地通貨を変えて戻した', async (a) => { await a.chip('EUR'); await a.chip('USD'); }],
  ['基準通貨を変えた', async (a) => a.changeHome('EUR')],
  ['基準通貨を変えて戻した', async (a) => { await a.changeHome('EUR'); await a.changeHome('JPY'); }],
  ['画面を離れた', async (a) => a.screen.refocus()],
]) {
  test(`取得の途中で${name}：届いた値は使わない。取得はもう一度押せる`, async () => {
    const gate = deferred();
    const a = await open({ refreshResult: () => gate.promise });
    await a.open();
    a.fetchButton().props.onPress();
    await a.screen.settle();
    await change(a);
    gate.resolve(NOT_DUE);
    await a.screen.settle();
    equal(a.useButton(), undefined);
    ok(!a.has(a.t('fx.create.failed')));
    equal(a.fetchButton().props.disabled, false);
    equal(a.createButton().props.disabled, true);
  });
}

test('取得の途中は「作成」を押せず、押しても作らない（独立検品の低 1）。届いた後は作れる', async () => {
  const gate = deferred();
  const a = await open({ refreshResult: () => gate.promise });
  await a.open();
  await a.type('trip.form.rate.label', '155');
  const before = a.createButton();
  a.fetchButton().props.onPress();
  before.props.onPress(); // 同じ描画の「作成」
  await a.screen.settle();
  equal(a.createButton().props.disabled, true);
  a.createButton().props.onPress();
  await a.screen.settle();
  deepEqual(a.created, []);
  gate.resolve(NOT_DUE);
  await a.screen.settle();
  equal(a.createButton().props.disabled, false);
  await a.create();
  deepEqual(calls(a), [AUTO]);
});

test('画面を閉じた後に届いた取得は、置き場も読み直さない', async () => {
  const gate = deferred();
  const a = await open({ refreshResult: () => gate.promise });
  a.fetchButton().props.onPress();
  await a.screen.settle();
  const reads = a.env.log.kvReads;
  a.screen.unmount();
  gate.resolve(NOT_DUE);
  await new Promise((r) => setImmediate(r));
  equal(a.env.log.kvReads, reads);
});

test('基準通貨の読み込みの前・未選択では入口を出さず、置き場も読まない', async () => {
  for (const home of [new Promise(() => {}), { home: null, source: 'none' }]) {
    const a = await open({ home });
    equal(a.fetchButton(), undefined);
    equal(a.env.log.kvReads, 0);
    a.screen.unmount();
  }
});

/* ───────── 確認の要る値・使えない値 ───────── */

for (const [name, snap] of [
  ['目安から大きく外れる値', () => fresh({ rates: RATES(ymd(Date.now()), { JPY: { rate: 5000, date: ymd(Date.now()) } }) })],
  ['急変の印が付いた値', () => fresh({ suspect: ['JPY'] })],
  ['8 日前の値', () => oldRate(8)],
]) {
  test(`${name}：見せるだけで選ばない。手入力が空なら作れず、「このレートを使う」を押してから自動の値で作る`, async () => {
    const a = await open({ snapshot: snap() });
    await a.open();
    await a.get();
    equal(a.selected(), false);
    equal(a.createButton().props.disabled, true);
    await a.create();
    deepEqual(a.created, []);
    await a.press(a.useButton());
    equal(a.selected(), true);
    await a.create();
    equal(a.created.length, 1);
    equal(a.created[0][6].local, 'USD');
    equal(a.created[0][4], 0);
  });
}

test('目安から外れる値は、確認の文を出す。確認を押さずに手入力があれば手入力の値で作る', async () => {
  const a = await open({ snapshot: fresh({ suspect: ['JPY'] }) });
  await a.open();
  await a.type('trip.form.rate.label', '152');
  await a.get();
  ok(a.has(a.t('fx.create.confirmFirst')));
  await a.create();
  deepEqual(calls(a), [manual(152)]);
});

for (const [name, scn, key] of [
  ['15 日前の値', { snapshot: oldRate(15) }, 'fx.create.unusable'],
  ['組の無い値', { snapshot: fresh({ rates: { USD: { rate: 1, date: ymd(Date.now()) } } }) }, 'fx.create.noPair'],
  ['模擬の値（模擬を許さない Build）', { snapshot: fresh({ provider: 'mock', via: 'mock' }), allowMock: false }, 'fx.create.noPair'],
]) {
  test(`${name}：使わず、理由を 1 行で出す。手入力で作れる`, async () => {
    const a = await open(scn);
    await a.open();
    await a.get();
    equal(a.useButton(), undefined);
    equal(a.texts().filter((x) => x === a.t(key)).length, 1);
    await a.type('trip.form.rate.label', '150');
    await a.create();
    deepEqual(calls(a), [manual(150)]);
  });
}

test('模擬の値は、模擬を許す Build だけが使う', async () => {
  const a = await open({ snapshot: fresh({ provider: 'mock', via: 'mock' }), allowMock: true });
  await a.get();
  equal(a.selected(), true);
});

test('取得の失敗・圏外で値が無い：1 回だけ知らせ（読み上げも）、打った内容は残り、手入力で作れる。Alert は出さない', async () => {
  const a = await open({ snapshot: null, refreshResult: () => ({ status: 'failed', error: 'network' }) });
  await a.open();
  await a.type('trip.form.rate.label', '151');
  await a.get();
  equal(a.texts().filter((x) => x === a.t('fx.create.failed')).length, 1);
  ok((a.env.log.announced ?? []).includes(a.t('fx.create.failed')));
  deepEqual(a.env.log.alerts, []);
  equal(a.input(a.t('trip.form.rate.label')).value, '151');
  equal(a.input(a.t('trip.form.name.label')).value, '旅');
  await a.create();
  deepEqual(calls(a), [manual(151)]);
});

test('取得の失敗で保存済みの値がある：知らせて値は見せるが、選ばない（古さの 1 行は 1 日以上の時だけ）', async () => {
  for (const [snap, days] of [[fresh(), 0], [aged(3), 3]]) {
    const a = await open({ snapshot: snap, refreshResult: () => ({ status: 'failed', error: 'network' }) });
    await a.get();
    equal(a.selected(), false, `${days}`);
    ok(a.has(a.t('fx.create.failed')));
    equal(a.has(a.t('fx.switch.toAutoStale', { count: days })), days > 0, `${days}`);
  }
});

test('失敗の直後の押し直し（間隔の内側の not_due）でも、取り直せていない値は選ばず、失敗を知らせる。受け取って 1 時間以内の値の not_due は今までどおり選ぶ（独立検品の低 8：古い値の not_due は別の契機の実行と重なった物なので、取得できた扱いにしない）', async () => {
  for (const [failures, snap, selected] of [[1, aged(3), false], [1, oldRate(3), false], [0, aged(3), false], [0, aged(2, { receivedAt: new Date(Date.now() - 600e3).toISOString() }), true]]) {
    const a = await open({ snapshot: snap, stateOver: { consecutiveFailures: failures }, refreshResult: () => NOT_DUE });
    await a.get();
    equal(a.selected(), selected, `${failures}`);
    equal(a.has(a.t('fx.create.failed')), !selected, `${failures}`);
    equal(a.has(a.t('fx.switch.toAutoStale', { count: 3 })), !selected, `${failures}`);

    a.screen.unmount();
  }
});

test('使用中の旅行への反映の結果（確認待ち・失敗）は、作成の画面では知らせない', async () => {
  const a = await open({ refreshResult: () => ({ status: 'fetched', tripUpdate: { kind: 'failed', tripId: 1, reason: 'write' } }) });
  await a.get();
  equal(a.selected(), true);
  deepEqual(a.env.log.alerts, []);
  ok(!a.has(a.t('fx.result.applyFailed')));
});

test('選んだ後、画面を開いたままで古くなった：作る直前に見直して止める（手入力へ黙って落とさない）', async (t) => {
  for (const [days, key] of [[8, null], [15, 'fx.create.unusable']]) {
    t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-27T03:00:00Z') });
    const a = await open();
    await a.open();
    await a.type('trip.form.rate.label', '155');
    await a.get();
    equal(a.selected(), true);
    const button = a.createButton();
    t.mock.timers.setTime(Date.parse('2026-12-27T03:00:00Z') + days * DAY);
    await a.press(button);
    deepEqual(a.created, [], `${days} 日`);
    if (key === null) {
      equal(a.selected(), false);
      await a.press(a.useButton());
      await a.create();
      equal(a.created[0][6].rate, 150);
    } else {
      equal(a.useButton(), undefined);
      ok(a.has(a.t(key)));
    }
    a.screen.unmount();
    t.mock.timers.reset();
  }
});

test('取り直しを押した時は、前の値と選択を消してから始める。失敗したら前の選択は戻らない（取り直しのボタンは、古くなった値の時だけ出る）', async () => {
  let gate = null;
  const a = await open({ snapshot: aged(2), refreshResult: () => (gate === null ? FETCHED : gate.promise) });
  await a.open();
  await a.get();
  equal(a.selected(), true);
  gate = deferred();
  a.fetchButton().props.onPress();
  await a.screen.settle();
  equal(a.useButton(), undefined);
  equal(a.createButton().props.disabled, true);
  gate.resolve({ status: 'failed', error: 'network' });
  await a.screen.settle();
  equal(a.selected(), false);
  equal(a.createButton().props.disabled, true);
});

test('作成の保存の間は、取得を押せない（押しても通信しない）', async () => {
  const gate = deferred();
  const a = await open();
  await a.open();
  await a.type('trip.form.rate.label', '155');
  a.hold(gate.promise);
  a.createButton().props.onPress();
  await a.screen.settle();
  equal(a.fetchButton().props.disabled, true);
  gate.resolve();
  await a.screen.settle();
});

/* ───────── 独立検品の直し（2026-12-27） ───────── */

test('中-3：8〜14 日の値を承知で選んでいる間は「作った後にレート設定で確かめるまで使われない」を出す。新しい値・手入力では出さない', async () => {
  const line = (a) => a.t('fx.create.oldUnused', { screen: a.t('settings.row.rateSetup'), button: a.t('fx.staleNotice.use') });
  const old = await open({ snapshot: oldRate(8) });
  await old.get();
  ok(!old.has(line(old)), '選ぶ前');
  await old.press(old.useButton());
  ok(old.has(line(old)));
  await old.press(old.manualButton());
  ok(!old.has(line(old)));
  const recent = await open();
  await recent.get();
  ok(!recent.has(line(recent)));
});

test('低 2：画面を開いたまま 7 日を超えて作成を止めた時は、理由の文を出して読み上げる', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-27T03:00:00Z') });
  const a = await open();
  await a.open();
  await a.get();
  const button = a.createButton();
  t.mock.timers.setTime(Date.parse('2026-12-27T03:00:00Z') + 8 * DAY);
  await a.press(button);
  const text = a.t('fx.create.becameOld', { button: a.t('fx.create.useValue') });
  ok(a.has(text));
  ok((a.env.log.announced ?? []).includes(text));
});

test('低 3：取得は成功して保存だけ失敗した時は、前の値を選ばず、失敗を知らせる。応答が古くて保存しなかった時は失敗にしない', async () => {
  for (const [run, selected] of [[{ ...FETCHED, snapshotSaved: false, snapshotOutdated: false }, false], [{ ...FETCHED, snapshotSaved: false, snapshotOutdated: true }, true], [{ ...FETCHED, snapshotSaved: true }, true]]) {
    const a = await open({ refreshResult: () => run });
    await a.get();
    equal(a.selected(), selected, JSON.stringify(run));
    equal(a.has(a.t('fx.create.failed')), !selected, JSON.stringify(run));
    a.screen.unmount();
  }
});

test('低 4：自動を選んでいる間の見出しは「（手入力）」でない。手入力に戻すと元の見出し。「このレートを使う」にレートの数字を重ねない。新しい値が取れた後は取り直しのボタンを出さない', async () => {
  const a = await open();
  await a.get();
  ok(!a.has(a.t('trip.form.rate.label')));
  ok(a.has(a.t('tripCreated.summary.rate')));
  equal(a.useButton().label, a.t('fx.create.useValue'));
  ok(!/\d/.test(a.useButton().label));
  equal(a.fetchButton(), undefined);
  await a.press(a.manualButton());
  ok(a.has(a.t('trip.form.rate.label')));
});

test('低 5：取得できた時も値の文を読み上げる', async () => {
  const a = await open();
  await a.get();
  ok((a.env.log.announced ?? []).includes(a.t('fx.switch.toAutoValue', { local: 'USD', rate: '150', home: 'JPY', date: ymd(Date.now()) })));
});

test('低 8：通信しないと決まった別の実行の結果（古い値のまま not_due・置き場が読めない）は、取得できた扱いにしない', async () => {
  for (const run of [NOT_DUE, { status: 'skipped', reason: 'storage' }]) {
    const a = await open({ snapshot: aged(2), refreshResult: () => run });
    await a.get();
    equal(a.selected(), false, run.reason);
    ok(a.has(a.t('fx.create.failed')), run.reason);
    ok(a.fetchButton(), 'もう一度押せる');
    a.screen.unmount();
  }
});

test('低 9：取得日時が Z でない形の値は「使えない」（選べるのに作成が必ず失敗する、を無くす）', async () => {
  const at = new Date(Date.now() - 600e3).toISOString().replace('Z', '+00:00');
  const a = await open({ snapshot: fresh({ fetchedAt: at }) });
  await a.get();
  equal(a.useButton(), undefined);
  ok(a.has(a.t('fx.create.unusable')));
});

test('低 9：作る画面の形の判定は、DB へ書く時の判定（isStrictFetchedAt）より緩くない', async () => {
  const { pickedFromValue } = await real('lib/fx/fx-create-screen-core.ts');
  const { isStrictFetchedAt } = await real('db/queries/trip-auto-rate.ts');
  for (const at of ['2026-12-27T01:02:03Z', '2026-12-27T01:02:03.456Z', '2026-12-27T01:02:03+00:00', '2026-12-27T01:02:03.4Z', '2026-12-27T01:02Z', '2026-02-30T01:02:03Z', '2026-12-27T24:00:00Z', '2026-12-27 01:02:03Z']) {
    const picked = pickedFromValue({ status: 'ok', staleness: 'fresh', value: { rate: 1, local: 'USD', home: 'JPY', date: '2026-12-27', provider: 'ecb', fetchedAt: at } }, false);
    equal(picked !== null, isStrictFetchedAt(at), at);
  }
});

test('試験の穴：レートは丸めずに渡す（割り切れない組）', async () => {
  const a = await open();
  await a.open();
  await a.chip('KRW');
  await a.get();
  await a.create();
  equal(a.created[0][6].rate, 150 / 1300);
});

test('試験の穴：端末の状態の読みを待つ間に組が変わった値は使わない。読みが投げたら知らせる', async () => {
  const a = await open();
  const read = a.env.actions.readView;
  const gate = deferred();
  a.env.actions.readView = async () => { const view = await read(); await gate.promise; return view; };
  a.fetchButton().props.onPress();
  await a.screen.settle();
  await a.chip('EUR');
  await a.chip('USD'); // 組を戻しても、前の取得の値は出ない
  gate.resolve();
  await a.screen.settle();
  equal(a.useButton(), undefined);

  a.env.actions.readView = async () => { throw new Error('kv'); };
  await a.get();
  equal(a.useButton(), undefined);
  ok(a.has(a.t('fx.create.failed')));
});

test('試験の穴：選ぶ前に 14 日を超えた値は、「このレートを使う」を押しても選ばない', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-27T03:00:00Z') });
  const a = await open({ snapshot: fresh({ suspect: ['JPY'] }) });
  await a.open();
  await a.get();
  const use = a.useButton();
  t.mock.timers.setTime(Date.parse('2026-12-27T03:00:00Z') + 15 * DAY);
  await a.press(use);
  equal(a.useButton(), undefined);
  ok(a.has(a.t('fx.create.unusable')));
});

test('試験の穴：自動を選んでいる時は、手入力の誤りを理由にしない（名前が空なら「未入力」の文）', async () => {
  const a = await open();
  await a.type('trip.form.rate.label', 'abc');
  await a.get();
  ok(a.has(a.t('tripCreate.footer.missing')));
  ok(!a.has(a.t('form.checkInput')));
});

test('取得の途中で画面を離れて戻り、捨てた取得が終わった後も、作成できる', async () => {
  const gate = deferred();
  const a = await open({ refreshResult: () => gate.promise });
  await a.open();
  await a.type('trip.form.rate.label', '155');
  a.fetchButton().props.onPress();
  await a.screen.settle();
  await a.screen.refocus();
  gate.resolve(NOT_DUE);
  await a.screen.settle();
  await a.create();
  deepEqual(calls(a), [manual(155)]);
});

test('捨てた取得が後から終わっても、押し直した取得の途中の扱いは解けない（作成できない）', async () => {
  const gates = [deferred(), deferred()];
  let n = 0;
  const a = await open({ refreshResult: () => gates[n++].promise });
  await a.open();
  await a.type('trip.form.rate.label', '155');
  a.fetchButton().props.onPress();
  await a.screen.settle();
  await a.screen.refocus();
  a.fetchButton().props.onPress();
  await a.screen.settle();
  gates[0].resolve(NOT_DUE);
  await a.screen.settle();
  equal(a.createButton().props.disabled, true);
  await a.create();
  deepEqual(a.created, []);
  gates[1].resolve(NOT_DUE);
  await a.screen.settle();
});

test('`not_due` でない `skipped` は、今の値が保存してあっても取得できた扱いにしない', async () => {
  for (const reason of ['storage', 'tier', 'trigger']) {
    const a = await open({ refreshResult: () => ({ status: 'skipped', reason }) });
    await a.get();
    equal(a.selected(), false, reason);
    ok(a.has(a.t('fx.create.failed')), reason);
    a.screen.unmount();
  }
});

/* ───────── 中-1：旅行の読みを増やさない ───────── */

/** 本物の `use-trips.native`・`use-fx-actions` で画面を動かし、旅行の一覧の SELECT の回数を数える（使用中の旅行が無い時） */
async function countTripReads(screenText, fileName, scn) {
  const KV = new Map();
  const env = await makeEnv({ screen: 'trip-edit', trip: tripRow(), ...scn });
  env.React.useReducer = (reducer, init) => {
    const [value, set] = env.React.useState(init);
    return [value, (action) => set((v) => reducer(v, action))];
  };
  let reads = 0;
  // zustand と同じく、描画をまたいで同じ関数（替わると `use-trips` の読み込みの効果が描画のたびに走り、読みの回数が描画の回数になる）
  const tripState = { activeTrip: null, setActiveTrip: () => {} };
  const tripStore = () => tripState;
  tripStore.getState = tripStore;
  const ACORE = await real('lib/fx/fx-actions-core.ts');
  const tripModules = {
    react: env.React,
    'expo-sqlite': { useSQLiteContext: () => env.db ??= {} },
    '@/config/limits': await real('config/limits.ts'),
    '@/db/queries/trips': { getActiveTrips: async () => { reads += 1; return []; }, hasAnyTripData: async () => { reads += 1; return true; } },
    '@/db/queries/trip-color': {},
    '@/db/queries/trip-auto-rate': {},
    '@/db/queries/trip-write-flow': { createDbTripOps: () => ({}) },
    '@/db/queries/trips-core': {},
    '@/hooks/use-purchases': { useIsPro: () => scn.plan !== 'free' },
    '@/lib/proplus/notification-signal': { requestNotificationSync: () => {} },
    '@/lib/hard-delete/active-after-removal-core': {},
    '@/stores/settings-store': { useSettingsStore: (select) => select({ selectedCurrency: 'USD' }) },
    '@/stores/trip-store': { useTripStore: tripStore },
    '@/utils/trip-recording-core': {},
  };
  const trips = loadModuleText(readSrc('hooks/use-trips.native.ts'), 'use-trips.native.ts', tripModules, env.React);
  const deps = { storage: env.storage, now: () => new Date(), available: () => !scn.web, trips: {}, source: { id: 'relay', configured: () => scn.sourceReady === true } };
  const actions = loadModuleText(readSrc('hooks/use-fx-actions.ts'), 'use-fx-actions.ts', {
    react: env.React,
    '@/hooks/use-fx-deps': { useFxDeps: () => deps },
    '@/hooks/use-purchases': { useHasTier: (tier) => (tier === 'pro' ? scn.plan !== 'free' : scn.plan === 'pro_plus') },
    '@/hooks/use-trips': trips,
    '@/lib/fx/fx-actions-core': ACORE,
    '@/stores/fx-store': env.modules['@/stores/fx-store'],
  }, env.React);
  const screen = await loadScreen(screenText, env, fileName, {
    extraModules: {
      '@/hooks/use-trips': trips,
      '@/hooks/use-fx-actions': actions,
      '@/stores/settings-store': tripModules['@/stores/settings-store'],
      '@/lib/home-currency-default': { saveHomeCurrency: async () => true },
      '@/lib/home-currency-default-core': HOME_CORE,
      '@/lib/home-currency-default-load': loadModuleText(readSrc('lib/home-currency-default-load.ts'), 'load.ts', {
        '@/i18n/device-currency': { deviceCurrencyCode: () => 'JPY' },
        '@/lib/home-currency-default': { readStoredHomeCurrency: async () => KV.get('home') ?? null },
        '@/lib/home-currency-default-core': HOME_CORE,
      }, env.React),
      '@/utils/trip-create-core': CREATE_CORE,
      '@/components/number-input-error': NUMBER_ERROR,
    },
  });
  screen.render();
  await screen.settle();
  screen.unmount();
  return reads;
}

test('中-1：使用中の旅行が無い時の旅行の読みは、作成の画面も編集の画面も、前の版より増えない', async () => {
  const oldEdit = execFileSync('git', ['show', '397e00ce:src/app/trip-edit.tsx'], { encoding: 'utf8' }).replace(/\r\n/g, '\n');
  for (const scn of [{ plan: 'free' }, { plan: 'pro', sourceReady: false }, { plan: 'pro', sourceReady: true, consent: 'present' }]) {
    for (const [name, before, after] of [['trip-create.tsx', OLD, NEW], ['trip-edit.tsx', oldEdit, readSrc('app/trip-edit.tsx')]]) {
      const was = await countTripReads(before, name, scn);
      equal(was, 2, '作成＝一覧と「旅行があるか」・編集＝一覧 2 回（画面と為替の hook）');
      equal(await countTripReads(after, name, scn), was, `${name} ${JSON.stringify(scn)}`);
    }
  }
});

/* ───────── DB まで（INV-03・12・21） ───────── */

test('INV-03・12・21：画面が渡した引数を本物の insertTrip に流すと、自動の旅行は手入力 0・組は行と同じ・画面の値で換算される。前の行の基準通貨は変わらない', async () => {
  const { openExpoSqliteCompat } = await import('../../tools/store-assets/engine/fixtures/expo-sqlite-node.mjs');
  const { migrateDatabase } = await real('db/schema.ts');
  const T = await real('db/queries/trips.ts');
  const db = openExpoSqliteCompat(':memory:');
  await migrateDatabase(db, { allowV8: true });
  await T.insertTrip(db, { name: '前', budget_jpy: 1, base_currency: 'KRW', manual_rate: 0.11 });
  const before = await db.getAllAsync('SELECT * FROM trips');

  const a = await open({ home: { home: 'EUR', source: 'stored' } });
  await a.open();
  await a.type('trip.form.rate.label', '7');
  await a.get();
  await a.create();
  const [, name, budget, currency, rate, home, autoRate] = a.created[0];
  const id = await T.insertTrip(db, { name, budget_jpy: budget, base_currency: currency, target_currency: home, manual_rate: rate, autoRate });
  const row = await db.getFirstAsync('SELECT * FROM trips WHERE id = ?', id);
  deepEqual([row.rate_mode, row.manual_rate, row.base_currency, row.target_currency, row.auto_rate_local, row.auto_rate_home], ['auto', 0, 'USD', 'EUR', 'USD', 'EUR']);
  equal(row.auto_rate, 0.9);
  const resolved = TRIP_RATE.resolveTripRate(row, new Date(), false);
  deepEqual([resolved.rate, resolved.provenance.source], [0.9, 'auto']);
  deepEqual(await db.getAllAsync('SELECT * FROM trips WHERE id <> ?', id), before);
});
