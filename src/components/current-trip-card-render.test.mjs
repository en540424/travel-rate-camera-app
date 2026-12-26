/**
 * UX-02 U3・U7a：設定タブから分けた「現在の旅行のカード」（`CurrentTripCard`）と切り替え（`use-active-trip-switch`・`ActiveTripSwitchSheets`）が、
 * 旅行タブ（`trip.tsx`）で、分ける前（`8cc0017a` の `settings.tsx`）と**同じ描画・同じ動き**である事の固定。
 * 本物のソース（分けた 3 本を含む）を、設定タブの道具（`settings-tab-env-w10c.mjs`）で動かす。カードとシート 2 枚の木は、押せる物の中身・属性・文まで全部比べる（ほかの行は画面が違うので比べない）。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';

const { effectsOf, tripRow, autoTripRow } = await import('../../tools/test-helpers/screen-env-w10b.mjs');
const { readSrc } = await import('../../tools/test-helpers/screen-harness-w10b.mjs');
const { makeSettingsEnv, loadSettingsTab } = await import('../../tools/test-helpers/settings-tab-env-w10c.mjs');

const BASE_REV = '8cc0017a';
const git = (path) => execFileSync('git', ['show', `${BASE_REV}:${path}`], { encoding: 'utf8', maxBuffer: 1 << 24 }).replace(/\r\n/g, '\n');
const OLD = git('src/app/(tabs)/settings.tsx');
const NEW = readSrc('app/(tabs)/trip.tsx');
const HOOK_SPEC = '@/hooks/use-active-trip-switch';
const HOOK = readSrc('hooks/use-active-trip-switch.ts');

/** 木を、比べられる形にする（部品の名前・属性・中身。関数は「関数」とだけ残す） */
function tree(node) {
  if (node === null || node === undefined || typeof node === 'boolean') return null;
  if (typeof node !== 'object') return String(node);
  if (Array.isArray(node)) return node.map(tree).filter((x) => x !== null);
  const { children: _children, ...props } = node.props;
  return {
    name: typeof node.type === 'string' ? node.type : (node.type?.displayName ?? 'Fragment'),
    props: JSON.parse(JSON.stringify(props, (_, v) => (typeof v === 'function' ? '関数' : v))),
    children: tree(node.children),
  };
}
/** `name` の部品を順に集める */
function find(node, name, out = []) {
  if (node === null || typeof node !== 'object') return out;
  if (Array.isArray(node)) { node.forEach((n) => find(n, name, out)); return out; }
  if (node.type?.displayName === name) out.push(node);
  return find(node.children, name, out);
}
const textIn = (node) => (node === null || node === undefined || typeof node === 'boolean' ? '' : typeof node !== 'object' ? String(node) : Array.isArray(node) ? node.map(textIn).join('') : textIn(node.children));

/** 現在の旅行のカードのまとまり（見出しが最初の文の `View`） */
function card(node) {
  const found = find(node, 'View').filter((n) => { const [first] = find(n, 'ThemedText'); return first !== undefined && textIn(first) === '現在の旅行'; });
  equal(found.length, 1, 'カードは 1 つ');
  return found[0];
}

async function open(text, scn = {}, { trips, splitTexts } = {}) {
  const made = await makeSettingsEnv({ plan: 'free', ...scn });
  const { env, extra } = made;
  const calls = [];
  const activeTrip = made.env.state.activeTrip;
  const list = activeTrip ? [activeTrip, tripRow({ id: 2, name: '台北' })] : [];
  const api = {
    activeTrip, hasAnyTripData: activeTrip !== null,
    loadTrips: async () => { calls.push(['loadTrips']); return list; },
    switchTrip: async (id) => { calls.push(['switchTrip', id]); return { blocked: false }; },
    endCurrentAndSwitchTrip: async (id) => { calls.push(['endCurrentAndSwitchTrip', id]); },
    isReadOnlyTrip: () => false,
    ...trips?.(calls),
  };
  extra['@/hooks/use-trips'] = { useTrips: () => api };
  const s = await loadSettingsTab(text, env, extra, 'screen.tsx', { splitTexts });
  s.render();
  await s.settle();
  const one = (name) => { const found = find(s.tree, name); equal(found.length, 1, `${name} は 1 つ`); return found[0]; };
  const button = (label) => {
    const found = find(s.tree, 'TouchableOpacity').filter((n) => textIn(n) === label);
    equal(found.length, 1, `押せる物：${label}`);
    return found[0];
  };
  return {
    s, env, calls,
    sheet: () => one('ActiveTripSwitchSheet').props,
    limit: () => one('TripLimitSheet').props,
    async press(label) { button(label).props.onPress(); await s.settle(); },
    async act(fn) { fn(); await s.settle(); },
    state: () => ({ card: tree(card(s.tree)), sheets: tree([...find(s.tree, 'ActiveTripSwitchSheet'), ...find(s.tree, 'TripLimitSheet')]), effects: effectsOf(env), calls: [...calls], alerts: env.log.alerts }),
  };
}

const FORMS = [
  ['使用中の旅行あり', { trip: tripRow({ started_at: '2026-12-01', ended_at: '2026-12-10' }) }],
  ['使用中の旅行なし', { trip: null }],
  ['予算なし', { trip: tripRow({ budget_jpy: 0 }) }],
  ['国内の旅行', { trip: tripRow({ base_currency: 'JPY', manual_rate: 1 }) }],
  ['自動レートの旅行', { trip: autoTripRow(), plan: 'pro', sourceReady: true }],
];

test(`U3 描画の同値：5 つの形で、${BASE_REV} の設定タブと、カード・シートの木が全部同じ`, async () => {
  for (const [label, scn] of FORMS) {
    const old = await open(OLD, scn);
    const cur = await open(NEW, scn);
    deepEqual(cur.state(), old.state(), label);
    // 空の画面どうしを比べていない
    const body = JSON.stringify(cur.state().card);
    ok(body.includes('現在の旅行') && find(cur.s.tree, 'ActiveTripSwitchSheet').length === 1 && find(cur.s.tree, 'TripLimitSheet').length === 1, label);
    ok(body.includes(scn.trip === null ? '旅行を作成' : '旅行を切り替える'), label);
    old.s.unmount();
    cur.s.unmount();
  }
});

/** 同じ操作を前の版と今の版で動かし、各段の描画と呼び出しが同じである事を見て、今の版の段を返す */
async function both(scn, options, ops) {
  const runs = [];
  for (const text of [OLD, NEW]) {
    const app = await open(text, scn, options);
    const steps = [app.state()];
    for (const op of ops) { await op(app); steps.push(app.state()); }
    runs.push({ app, steps });
  }
  deepEqual(runs[1].steps, runs[0].steps);
  return runs[1];
}

const BLOCKED = { trips: () => ({ isReadOnlyTrip: (id) => id === 2 }) };

/** 無料版で記録中でない旅行を選ぶ → 切り替えず、閉じ切った後に上限のシート */
async function blockedFlow(app) {
  await app.press('旅行を切り替える');
  equal(app.sheet().visible, true);
  await app.act(() => app.sheet().onSelect(2));
  equal(app.sheet().visible, false);
  equal(app.limit().visible, false, '切り替えのシートが閉じ切る前は、上限のシートを出さない');
  await app.act(() => app.sheet().onDismiss());
  equal(app.limit().visible, true);
  await app.act(() => app.sheet().onDismiss());
  equal(app.calls.filter(([n]) => n === 'switchTrip').length, 0, '切り替えない');
}

test('U3 無料版で記録中でない旅行を選ぶ：切り替えず、シートが閉じ切ってから上限のシート', async () => {
  await both({}, BLOCKED, [blockedFlow]);
});

const HELD = {
  trips: (calls) => ({
    isReadOnlyTrip: (id) => id === 2,
    endCurrentAndSwitchTrip: (id) => { calls.push(['endCurrentAndSwitchTrip', id]); return new Promise((resolve) => setImmediate(resolve)); },
  }),
};

/** 「終了して切り替える」を 2 度押す */
async function doublePress(app) {
  await app.press('旅行を切り替える');
  await app.act(() => app.sheet().onSelect(2));
  await app.act(() => app.sheet().onDismiss());
  const { onEndCurrent } = app.limit();
  await app.act(() => { onEndCurrent(); onEndCurrent(); });
  equal(app.calls.filter(([n]) => n === 'endCurrentAndSwitchTrip').length, 1, '終了して切り替えるのは 1 回');
  equal(app.limit().visible, false);
}

test('U3「終了して切り替える」の 2 度押し：1 回だけ', async () => {
  await both({}, HELD, [doublePress]);
});

test('U3 切り替え・失敗・上限の返り・プランの画面：呼び出しと文が前の版と同じ', async () => {
  const select = async (app) => { await app.press('旅行を切り替える'); await app.act(() => app.sheet().onSelect(2)); };
  await both({}, {}, [select]);
  await both({}, { trips: () => ({ switchTrip: async () => ({ blocked: true }) }) }, [select]);
  const failed = await both({}, { trips: () => ({ switchTrip: async () => { throw new Error('x'); } }) }, [select]);
  equal(failed.app.env.log.alerts.length, 1);
  const endFailed = await both({}, {
    trips: () => ({ isReadOnlyTrip: (id) => id === 2, endCurrentAndSwitchTrip: async () => { throw new Error('x'); } }),
  }, [select, async (app) => app.act(() => app.sheet().onDismiss()), async (app) => app.act(() => app.limit().onEndCurrent())]);
  equal(endFailed.app.env.log.alerts.length, 1);
  const upgrade = await both({}, BLOCKED, [blockedFlow, async (app) => app.act(() => app.limit().onUpgrade())]);
  deepEqual(upgrade.app.env.log.router, [['push', '/pro']]);
  const edit = await both({}, {}, [async (app) => app.press('旅行を編集')]);
  deepEqual(edit.app.env.log.router, [['push', { pathname: '/trip-edit', params: { id: '1' } }]]);
  const create = await both({ trip: null }, {}, [async (app) => app.press('＋ 旅行を作成')]);
  deepEqual(create.app.env.log.router, [['push', '/trip-create']]);
});

test('U3 感度：守りを外した版は、上の流れで落ちる（読み取り専用の枝・2 度押しの印・閉じ切りの待ち）', async () => {
  const mutants = [
    ['isReadOnlyTrip の枝を外す', 'if (isReadOnlyTrip(id)) {', 'if (false) {', BLOCKED, blockedFlow],
    ['endingRef を外す', 'if (endingRef.current) return;', '', HELD, doublePress],
    ['onDismiss を待たない', "if (Platform.OS === 'ios') {", 'if (false) {', BLOCKED, blockedFlow],
  ];
  for (const [label, from, to, options, flow] of mutants) {
    equal(HOOK.split(from).length, 2, `当て先が 1 つ：${label}`);
    const app = await open(NEW, {}, { ...options, splitTexts: { [HOOK_SPEC]: HOOK.replace(from, to) } });
    let failed = false;
    try { await flow(app); } catch (err) { failed = err.name === 'AssertionError'; }
    ok(failed, `変異が見つからない：${label}`);
  }
});
