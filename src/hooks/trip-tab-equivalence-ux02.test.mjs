/**
 * UX-02 U6・U7a：**`settings-tab-equivalence-w10c` の守りの引き継ぎ**。行を移す直前（`3179094a`）の設定タブと今の旅行タブを、同じ偽の環境で直接比べる。
 * - カードと「旅行とレート」の節の、同じ行（旅行管理・レート設定・為替の自動取得）の見える物・押した先が、設定と同じ
 * - `useTrips()` は 1 回の描画で 1 回（為替の門が DB の読みを足さない）。入口を出せない組は読み書き 0・取得の契機 0
 * - 無料版（出所あり・ネイティブ）は同意を 1 回だけ読み、残っている時だけ行を出す。プランが上がって下がった時は、読み直すまで行を出さない
 * - 感度：「行を常に出す」「`useFxActions().canShowFxUi()` を使う」の変異が見つかる
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';

/** 表紙の無い旅行（カードが読む物だけ。表紙のある形は trip-cover の試験） */
const NO_COVER = { useTripCover: () => ({ cover: null, onError: () => {} }), CoverPhoto: () => null, CoverShade: () => null };

const { tripRow, autoTripRow } = await import('../../tools/test-helpers/screen-env-w10b.mjs');
const { readSrc } = await import('../../tools/test-helpers/screen-harness-w10b.mjs');
const { makeSettingsEnv, loadSettingsTab } = await import('../../tools/test-helpers/settings-tab-env-w10c.mjs');
const { DICTIONARIES } = await import('../i18n/dict/index.ts');

/** 旅行の行がまだ設定に在った版（U7a の直前） */
const SETTINGS = execFileSync('git', ['show', '3179094a:src/app/(tabs)/settings.tsx'], { encoding: 'utf8', maxBuffer: 1 << 24 }).replace(/\r\n/g, '\n');
const TRIP = readSrc('app/(tabs)/trip.tsx');
const ROW_LABEL = DICTIONARIES.ja['fx.settings.title'];
const SHARED_ROWS = ['settings.row.tripList', 'settings.row.rateSetup', 'fx.settings.title'].map((k) => DICTIONARIES.ja[k]);
const TRIPS = {
  none: () => null,
  manual: () => tripRow(),
  auto: () => autoTripRow(),
  domestic: () => tripRow({ base_currency: 'JPY', manual_rate: 1 }),
  eurHome: () => tripRow({ target_currency: 'EUR' }),
  rateZero: () => tripRow({ manual_rate: 0 }),
};
/** 短いレートの偽に、渡った出所も残す（道具の偽は出所を捨てる） */
const withSource = (extra) => {
  extra['@/utils/format'] = { ...extra['@/utils/format'], formatShortRate: (rate, local, home, _labels, source) => `short:${rate}:${local}:${home}:${JSON.stringify(source ?? null)}` };
};
const writes = (l) => l.kvWrites + l.consentWrites.length + l.periodicWrites.length + l.refresh.length;

const nameOf = (node) => (typeof node.type === 'string' ? node.type : (node.type?.displayName ?? 'Fragment'));
function find(node, name, out = []) {
  if (node === null || typeof node !== 'object') return out;
  if (Array.isArray(node)) { node.forEach((n) => find(n, name, out)); return out; }
  if (nameOf(node) === name) out.push(node);
  return find(node.children, name, out);
}
/** 木を、比べられる形にする（部品の名前・属性・中身。関数は「関数」とだけ残す） */
function tree(node) {
  if (node === null || node === undefined || typeof node === 'boolean') return null;
  if (typeof node !== 'object') return String(node);
  if (Array.isArray(node)) return node.map(tree).filter((x) => x !== null);
  const { children: _children, ...props } = node.props;
  return { name: nameOf(node), props: JSON.parse(JSON.stringify(props, (_, v) => (typeof v === 'function' ? '関数' : v))), children: tree(node.children) };
}

async function open(text, scn, { fileName = 'trip.tsx' } = {}) {
  const { env, extra, counts } = await makeSettingsEnv(scn);
  extra['@/components/domain/TripCover'] = NO_COVER;
  extra['react-native'] = { ...extra['react-native'], useWindowDimensions: () => ({ width: 390, height: 844, fontScale: 1 }), Animated: { Value: class { setValue() {} } } };
  withSource(extra);
  // 画面の 1 回の描画は `useHistory()` を 1 回呼ぶので、描画の数の目印にする
  const history = extra['@/hooks/use-history'].useHistory;
  let renders = 0;
  extra['@/hooks/use-history'] = { useHistory: () => { renders += 1; return history(); } };
  const s = await loadSettingsTab(text, env, extra, fileName);
  s.render();
  await s.settle();
  const rows = () => find(s.tree, 'SettingRow').map((n) => n.props);
  const fxRows = () => rows().filter((p) => p.label === ROW_LABEL).length;
  return { s, env, counts, rows, fxRows, renders: () => renders };
}

/** 画面の中の、設定と旅行タブで同じはずの物（カード・シート・同じ 3 行） */
async function shared(text, fileName, scn) {
  const app = await open(text, scn, { fileName });
  const groups = find(app.s.tree, 'View').filter((n) => find(n, 'ThemedText').length > 0);
  const card = groups.find((n) => find(n, 'ThemedText')[0].children.join('') === DICTIONARIES.ja['settings.currentTrip.label']);
  const rows = app.rows().filter((p) => SHARED_ROWS.includes(p.label));
  const view = {
    card: tree(card),
    sheets: tree([...find(app.s.tree, 'ActiveTripSwitchSheet'), ...find(app.s.tree, 'TripLimitSheet')]),
    section: find(app.s.tree, 'SettingSection')[0].props.title,
    // 頭の四角（`icon`）は旅行タブにだけ足した見た目（形と色は trip-tab-render.test.mjs）
    rows: rows.map(({ onPress, icon: _icon, ...p }) => ({ ...p, hasPress: typeof onPress === 'function' })),
  };
  for (const row of rows) row.onPress();
  view.pushed = app.env.log.router.filter((r) => r[0] === 'push').map((r) => r[1]);
  app.s.unmount();
  return view;
}

test('U6 直接の比べ：カードと「旅行とレート」の同じ行の見える物・押した先が、設定と同じ', async () => {
  let combos = 0;
  let withFx = 0;
  for (const plan of ['free', 'pro', 'pro_plus']) for (const sourceReady of [false, true]) for (const web of [false, true]) for (const consent of ['absent', 'present']) {
    for (const [tripName, mk] of Object.entries(TRIPS)) {
      const scn = { plan, sourceReady, web, consent, trip: mk() };
      const label = `${plan}/src=${sourceReady}/web=${web}/${consent}/${tripName}`;
      const a = await shared(SETTINGS, 'settings.tsx', scn);
      const b = await shared(TRIP, 'trip.tsx', scn);
      deepEqual(b, a, label);
      ok(b.card !== null && b.sheets.length === 2 && b.rows.length >= 2, `空どうしを比べていない：${label}`);
      combos += 1;
      if (b.rows.length === 3) withFx += 1;
    }
  }
  equal(combos, 144);
  ok(withFx >= 24, '為替の行が在る組も比べている');
  // 出所が比べに入っている（自動の旅行）
  const auto = await shared(TRIP, 'trip.tsx', { plan: 'pro', sourceReady: true, trip: autoTripRow() });
  ok(String(auto.rows[1].value).includes('"auto"'), String(auto.rows[1].value));
});

test('U6 `useTrips()` は 1 回の描画で 1 回。どの組も書かない・取得しない。読むのは無料版で環境が出せる組の同意の 1 回だけ', async () => {
  for (const plan of ['free', 'pro', 'pro_plus']) for (const sourceReady of [false, true]) for (const web of [false, true]) for (const consent of ['absent', 'present', 'outdated']) {
    for (const [tripName, mk] of Object.entries(TRIPS)) {
      const label = `${plan}/src=${sourceReady}/web=${web}/${consent}/${tripName}`;
      const app = await open(TRIP, { plan, sourceReady, web, consent, trip: mk() });
      const l = app.env.log;
      const freeRead = plan === 'free' && sourceReady && !web;
      ok(app.renders() >= 1, label);
      equal(app.counts.useTrips, app.renders(), `useTrips() は 1 回：${label}`);
      equal(l.kvReads, freeRead ? 1 : 0, `読みの数：${label}`);
      // 公開の門が閉（この道具の既定）：Pro+ の区画は置かない（UX-02 U8b。区画の読みは部品の中だけ）
      equal(find(app.s.tree, 'TripTabPlus').length, 0, `Pro+ の区画：${label}`);
      equal(l.kvWrites + l.consentWrites.length + l.periodicWrites.length + l.refresh.length, 0, `書かない・取得しない：${label}`);
      const gateOn = plan !== 'free' && sourceReady && !web;
      equal(app.fxRows(), gateOn || (freeRead && consent === 'present') ? 1 : 0, `為替の行：${label}`);
      app.s.unmount();
    }
  }
});

test('U6 無料版：読みは 1 回。Pro → 無料版へ下がったら読み直す。Pro 以上は読まずに出す', async () => {
  const scn = { plan: 'free', sourceReady: true, web: false, consent: 'present', trip: tripRow() };
  {
    const app = await open(TRIP, { ...scn });
    equal(app.fxRows(), 1, '同意が残っている無料版は行が出る');
    app.s.render();
    await app.s.settle();
    app.s.render();
    await app.s.settle();
    equal(app.env.log.kvReads, 1, '描画のやり直しでは読み直さない');
    equal(writes(app.env.log), 0, '読むだけ');
    app.s.unmount();
  }
  {
    const live = { ...scn, plan: 'pro', consent: 'absent' };
    const app = await open(TRIP, live);
    const again = async () => { app.s.render(); await app.s.settle(); };
    equal(app.fxRows(), 1, 'Pro は出す');
    equal(app.env.log.kvReads, 0, 'Pro は読まない');
    live.plan = 'free';
    await again();
    equal(app.env.log.kvReads, 1);
    equal(app.fxRows(), 0, '同意が無い無料版は出さない');
    live.plan = 'pro';
    await again();
    equal(app.fxRows(), 1);
    equal(app.env.log.kvReads, 1);
    app.env.scn.consent = 'present';
    live.plan = 'free';
    await again();
    equal(app.env.log.kvReads, 2, '無料版へもう一度下がったら読み直す');
    equal(app.fxRows(), 1);
    equal(writes(app.env.log), 0, 'プランが変わっても書かない・取得しない');
    app.s.unmount();
  }
  for (const consent of ['outdated', 'absent', 'unreadable']) {
    const app = await open(TRIP, { ...scn, consent });
    equal(app.fxRows(), 0, consent);
    app.s.unmount();
  }
  {
    const { env, extra } = await makeSettingsEnv({ ...scn });
    extra['@/components/domain/TripCover'] = NO_COVER;
    extra['react-native'] = { ...extra['react-native'], useWindowDimensions: () => ({ width: 390, height: 844, fontScale: 1 }), Animated: { Value: class { setValue() {} } } };
    env.storage.readConsentStatus = async () => { env.log.kvReads += 1; throw new Error('boom'); };
    const s = await loadSettingsTab(TRIP, env, extra, 'trip.tsx');
    s.render();
    await s.settle();
    equal(find(s.tree, 'SettingRow').filter((n) => n.props.label === ROW_LABEL).length, 0, '読みが投げたら出さない');
    equal(env.log.refresh.length, 0);
    s.unmount();
  }
});

test('U6 起動の直後（free）から Pro 以上に上がる：出せる Build は同意を 1 回だけ読み、本番の Build・Web の本番は 0', async () => {
  for (const [label, sourceReady, web, reads] of [['出せる環境', true, false, 1], ['出所が無い Build', false, false, 0], ['Web の本番', true, true, 0]]) {
    for (const consent of ['present', 'absent']) {
      const scn = { plan: 'free', sourceReady, web, consent, trip: tripRow() };
      const app = await open(TRIP, scn);
      equal(app.env.log.kvReads, reads, `起動の直後：${label}/${consent}`);
      for (const plan of ['pro', 'pro_plus']) {
        scn.plan = plan;
        app.s.render();
        await app.s.settle();
        equal(app.env.log.kvReads, reads, `${plan} に上がっても読み直さない：${label}/${consent}`);
        equal(app.fxRows(), sourceReady && !web ? 1 : 0, `${plan} の行：${label}/${consent}`);
      }
      equal(writes(app.env.log), 0, `読むだけ：${label}/${consent}`);
      app.s.unmount();
    }
  }
});

test('U6 無料版へ戻った時、読みが返るまでは前の present を引き継がず、行を出さない', async () => {
  const scn = { plan: 'free', sourceReady: true, web: false, consent: 'present', trip: tripRow() };
  const app = await open(TRIP, scn);
  const again = async () => { app.s.render(); await app.s.settle(); };
  equal(app.fxRows(), 1);
  scn.plan = 'pro';
  await again();
  equal(app.fxRows(), 1);
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  app.env.storage.readConsentStatus = () => { app.env.log.kvReads += 1; return held; };
  scn.plan = 'free';
  await again();
  equal(app.env.log.kvReads, 2);
  equal(app.fxRows(), 0, '読みが返るまでは出さない');
  release('present');
  await app.s.settle();
  equal(app.fxRows(), 1);
  equal(writes(app.env.log), 0, 'プランが変わっても書かない・取得しない');
  app.s.unmount();
});

test('U6 感度：「行を常に出す」「useFxActions().canShowFxUi()」の変異は見つかる', async () => {
  const GATE = 'fxEntryVisible && <SettingRow';
  const GATE_USE = 'const fxEntryVisible = useFxEntryVisible();';
  const GATE_IMPORT = "import { useFxEntryVisible } from '@/hooks/use-fx-actions';";
  for (const part of [GATE, GATE_USE, GATE_IMPORT]) equal(TRIP.split(part).length, 2, `当て先が 1 つ：${part}`);
  const off = { plan: 'free', sourceReady: false, web: false, consent: 'absent', trip: tripRow() };
  const always = await open(TRIP.replace(GATE, 'true && <SettingRow'), off);
  equal(always.fxRows(), 1, '常に出す変異は、出せない組で行が出る');
  always.s.unmount();
  const viaActions = TRIP.replace(GATE_IMPORT, "import { useFxActions } from '@/hooks/use-fx-actions';").replace(GATE_USE, 'const fxEntryVisible = useFxActions().canShowFxUi();');
  const extraRead = await open(viaActions, off);
  ok(extraRead.counts.useTrips > extraRead.renders(), 'useFxActions() の形は useTrips() を増やす');
  extraRead.s.unmount();
});
