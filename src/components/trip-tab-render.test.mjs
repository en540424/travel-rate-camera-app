/**
 * UX-02 U6：「旅行」タブの画面（`src/app/(tabs)/trip.tsx`・まだ下タブに出さない）の行の並びと行き先。
 * 本物のソース（分けた部品を含む）を、設定タブの道具（`settings-tab-env-w10c.mjs`）で動かす。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';

const { tripRow } = await import('../../tools/test-helpers/screen-env-w10b.mjs');
const { readSrc, real, textOf } = await import('../../tools/test-helpers/screen-harness-w10b.mjs');
const { makeSettingsEnv, loadSettingsTab } = await import('../../tools/test-helpers/settings-tab-env-w10c.mjs');
const { DICTIONARIES } = await import('../i18n/dict/index.ts');

const RESET = await real('utils/tab-scroll-reset.ts');
const TRIP = readSrc('app/(tabs)/trip.tsx');
const ja = (key) => DICTIONARIES.ja[key];

/** `name` の部品（文字列の種類は文字列で、偽の部品は `displayName`）を順に集める */
function find(node, name, out = []) {
  if (node === null || typeof node !== 'object') return out;
  if (Array.isArray(node)) { node.forEach((n) => find(n, name, out)); return out; }
  if ((typeof node.type === 'string' ? node.type : node.type?.displayName) === name) out.push(node);
  return find(node.children, name, out);
}

async function open(scn, { trips } = {}) {
  const made = await makeSettingsEnv(scn);
  const { env, extra } = made;
  extra['@/utils/tab-scroll-reset'] = RESET;
  if (trips) extra['@/hooks/use-trips'] = { useTrips: () => trips };
  const s = await loadSettingsTab(TRIP, env, extra, 'trip.tsx');
  s.render();
  await s.settle();
  const rows = () => find(s.tree, 'SettingRow').map((n) => n.props);
  return {
    s, env, rows,
    async press(label) {
      const found = rows().filter((p) => p.label === label);
      equal(found.length, 1, `行：${label}`);
      found[0].onPress();
      await s.settle();
    },
    pushed: () => env.log.router.filter((r) => r[0] === 'push').map((r) => r[1]),
  };
}

test('U6 行の並びと行き先：無料・Pro × 旅行あり／なし × 為替の入口あり／なし', async () => {
  for (const plan of ['free', 'pro']) for (const trip of [tripRow(), null]) for (const fx of [false, true]) {
    const label = `${plan}/trip=${trip !== null}/fx=${fx}`;
    const app = await open({ plan, trip, sourceReady: fx, web: false, consent: 'present' });
    const expected = [
      [ja('settings.row.tripList'), '/trip-list'],
      [ja('settings.row.rateSetup'), '/rate-setup'],
      ...(fx ? [[ja('fx.settings.title'), '/fx-settings']] : []),
      ...(trip ? [[ja('nav.tripRecords'), { pathname: '/trip-records', params: { id: String(trip.id) } }]] : []),
      [ja('nav.tripCreate'), '/trip-create'],
    ];
    deepEqual(app.rows().map((p) => p.label), expected.map(([l]) => l), label);
    for (const [row] of expected) await app.press(row);
    deepEqual(app.pushed(), expected.map(([, to]) => to), label);
    // 題・節の題・カード・シート
    const sections = find(app.s.tree, 'SettingSection');
    deepEqual(sections.map((n) => n.props.title), [ja('settings.section.tripRate')], label);
    const texts = find(app.s.tree, 'ThemedText').map(textOf);
    equal(texts[0], ja('tabs.trip'), label);
    ok(texts.includes(ja('settings.currentTrip.label')), label);
    ok(texts.includes(trip ? ja('settings.hero.caption') : ja('settings.hero.empty.title')), label);
    // 通貨の説明は設定の物（この画面には通貨の行が無い）
    ok(!texts.includes(ja('settings.tripRate.caption')), label);
    equal(find(app.s.tree, 'ActiveTripSwitchSheet').length, 1, label);
    equal(find(app.s.tree, 'TripLimitSheet').length, 1, label);
    equal(app.env.log.kvWrites + app.env.log.refresh.length + app.env.log.consentWrites.length + app.env.log.periodicWrites.length, 0, label);
    app.s.unmount();
  }
});

test('U6 使用中の旅行を切り替えた直後の「旅行の記録」は、新しい旅行の id で開く', async () => {
  const first = tripRow();
  const second = tripRow({ id: 2, name: '台北' });
  const api = {
    activeTrip: first, hasAnyTripData: true,
    loadTrips: async () => [first, second],
    switchTrip: async (id) => { api.activeTrip = id === 2 ? second : first; return { blocked: false }; },
    endCurrentAndSwitchTrip: async () => {},
    isReadOnlyTrip: () => false,
  };
  const app = await open({ plan: 'pro', trip: first }, { trips: api });
  find(app.s.tree, 'ActiveTripSwitchSheet')[0].props.onSelect(2);
  await app.s.settle();
  app.s.render();
  await app.s.settle();
  await app.press(ja('nav.tripRecords'));
  deepEqual(app.pushed(), [{ pathname: '/trip-records', params: { id: '2' } }]);
  // 旅行管理の件数は、読み直した一覧の数
  equal(app.rows()[0].value, DICTIONARIES.ja['settings.row.tripCount'].other.replace('{count}', '2'));
  app.s.unmount();
});

test('U6 下タブの先頭戻しは、道の名前 `trip` で登録し、離れたら外す', async () => {
  const app = await open({ plan: 'free', trip: tripRow() });
  const [scroll] = find(app.s.tree, 'ScrollView');
  const calls = [];
  scroll.props.ref.current = { scrollTo: (x) => calls.push(x) };
  RESET.triggerTabScrollReset('trip');
  deepEqual(calls, [{ y: 0, animated: false }]);
  app.s.unmount();
  RESET.triggerTabScrollReset('trip');
  equal(calls.length, 1, '外した後は呼ばない');
});
