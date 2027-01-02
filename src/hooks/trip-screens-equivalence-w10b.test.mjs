/**
 * W-10b：**今の利用者に見える物を変えない**ことの固定。`ed9b431`（W-10a3）の `trip-edit.tsx`・`rate-setup.tsx` と、今の版を、同じ偽の部品・偽の依存で動かして比べる。
 *
 * 比べる軸：画面 2（trip-edit・rate-setup）× プラン 3（無料・Pro・Pro+）× 出所 2（無い・ある）× Web の本番 2 × 同意 3（無い・ある・版が古い）×
 * 旅行の状態 8（手動の外国・手動の国内・手動でレートなし・自動の値あり・自動で値なし・自動に手入力〈R3〉・アーカイブ済み・閲覧のみ）× 確認待ち 2 ×
 * 保存してあるスナップショット 2 × 操作の列（画面ごと 5〜6）。1 つの組・1 つの操作の後ごとに、見える物（文字・押せる物・入力欄・style）と
 * 呼び出し（editTrip・saveRate・router・Alert・Haptics）を比べる。
 *
 * - 入口を出せない（無料・出所が無い Build〈中継の URL が空〉・Web の本番）組の**手動・国内の旅行**：**旧い版と全部同じ**。さらに、置き場の読み書き 0・取得の契機 0・旅行の書き込み（自動への切り替えほか）0
 * - 入口を出せない組の**自動の旅行**は、PX-05（解約の後の手入力・設計 :608）で意図して変えた。旧い版とは比べず、読み書き 0・通信の契機 0 だけを見る（動きは `use-fx-lapse-px05.test.mjs`）
 * - 入口を出せる組：違いが許されるのは**この組だけ**。手動の旅行は「旧い版の見える物が、今の版の中にそのまま残る（追加だけ）」ことまで固定する
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';

const { makeEnv, loadScreen, effectsOf, tripRow, autoTripRow, snapshot, withLineIconStyles } = await import('../../tools/test-helpers/screen-env-w10b.mjs');

const { DICTIONARIES: DICT_ALL } = await import('../i18n/dict/index.ts');
const DICT = { ja: DICT_ALL.ja };
const OLD_REV = 'ed9b431';
const gitShow = (rel) => execFileSync('git', ['show', `${OLD_REV}:${rel}`], { encoding: 'utf8', maxBuffer: 1 << 24 });
// UX-03：「アクティブな旅行にする」は手作りのスイッチなので、役は「スイッチ」（旧い版の側へ同じ役を足して比べる）
const SWITCH_ROW = 'style={styles.activeToggle}>';
const OLD = { 'trip-edit': gitShow('src/app/trip-edit.tsx').replace(SWITCH_ROW, `accessibilityRole="switch" ${SWITCH_ROW}`), 'rate-setup': gitShow('src/app/rate-setup.tsx') };
ok(OLD['trip-edit'].includes('accessibilityRole="switch"'), '旧い版のスイッチの行が見つからない');
// H-X72 の案：保存のボタンは高さの固定→最小の高さ（文字が大きい時だけ伸びる）。旧い版の側へ同じ指定を当てて比べる
for (const name of Object.keys(OLD)) {
  ok(OLD[name].includes('saveBtn: { height: 52,'), `旧い版の保存のボタンの行が見つからない：${name}`);
  OLD[name] = OLD[name].replace('saveBtn: { height: 52,', 'saveBtn: { minHeight: 52,');
}
// 2027-01-02：記号を線のアイコンに替えた所の style も、旅行の編集の旧い版の側へ同じ直しを当てて比べる
OLD['trip-edit'] = withLineIconStyles(OLD['trip-edit']);
const readNow = async (name) => (await import('node:fs')).readFileSync(new URL(`../app/${name}.tsx`, import.meta.url), 'utf8');
const NEW = { 'trip-edit': await readNow('trip-edit'), 'rate-setup': await readNow('rate-setup') };

/** rate-setup の手動の旅行に足してよい文（ja の辞書：「自動にする」のボタンと、同意が無い間の理由の1行と、同意の画面へ進むリンク〈W-10c〉） */
const ADDED_OK = new Set([DICT.ja['fx.switch.toAutoButton'], DICT.ja['fx.switch.needsConsent'], DICT.ja['fx.consent.open']]);

const TRIPS = {
  'manual-foreign': () => tripRow(),
  'manual-domestic': () => tripRow({ base_currency: 'JPY', target_currency: 'JPY', manual_rate: 0 }),
  'manual-norate': () => tripRow({ manual_rate: 0 }),
  'auto-value': () => autoTripRow(),
  'auto-novalue': () => autoTripRow({ auto_rate: null, auto_rate_local: null, auto_rate_home: null, auto_rate_date: null, auto_rate_provider: null, auto_rate_fetched_at: null }),
  'auto-r3': () => autoTripRow({ manual_rate: 150 }),
  archived: () => tripRow({ archived_at: '2026-12-02 00:00:00', is_active: 0 }),
  readonly: () => tripRow({ is_active: 0 }),
};

const OPS = {
  'trip-edit': {
    open: [],
    name: [{ type: [0, '別の名前'] }, { press: '変更を保存' }],
    rate: [{ type: [1, '155'] }, { press: '変更を保存' }],
    currency: [{ press: 'EUR' }, { press: '変更を保存' }, { alert: 1 }, { alert: 1 }],
    implausible: [{ type: [1, '0.0001'] }, { press: '変更を保存' }, { alert: 1 }],
    active: [{ press: 'アクティブな旅行にする' }, { press: '変更を保存' }],
  },
  'rate-setup': {
    open: [],
    save: [{ press: '' }],
    rate: [{ type: [0, '160'] }, { press: '' }],
    implausible: [{ type: [0, '0.0001'] }, { press: '' }, { alert: 1 }],
    clear: [{ type: [0, ''] }, { press: '' }],
  },
};

/** 1 つの組・1 つの操作の列を動かして、各段階の見える物と呼び出しの記録を集める */
async function run(text, name, scn, ops) {
  // trip-edit は、編集する旅行が使用中でない形で動かす（「アクティブな旅行にする」→ 保存で旅行の切り替えが起きる）。rate-setup は使用中の旅行の画面
  const env = await makeEnv({ ...scn, screen: name, ...(name === 'trip-edit' ? { activeTripRow: tripRow({ id: 99, name: '別の旅行' }) } : {}) });
  const s = await loadScreen(text, env, `${name}.tsx`);
  const steps = [];
  const isOld = text === OLD[name];
  const mark = async (label) => {
    await s.settle();
    // UX-03 で足した役だけを許す：旧い版で役が無い Pressable は「ボタン」として比べる（今の版の役はそのまま比べる）
    const view = s.snapshot().map((x) => (isOld && x.t === 'Pressable' && x.role === null ? { ...x, role: 'button' } : x));
    steps.push({ label, view, effects: effectsOf(env) });
  };
  try {
    s.render();
    await mark('open');
    for (const op of ops) {
      try {
        if (op.type) await s.type(op.type[0], op.type[1]);
        else if (op.press !== undefined) {
          const ui = s.ui();
          const idx = op.press === '' ? ui.pressables.length - 1 : ui.pressables.findIndex((p) => p.label.includes(op.press));
          if (idx >= 0) await s.press(idx);
        } else if (op.alert !== undefined) await s.alertPress(op.alert);
      } catch (e) {
        steps.push({ label: `error:${e.message}`, view: [], effects: effectsOf(env) });
      }
      await mark(JSON.stringify(op));
    }
  } finally {
    s.unmount();
  }
  return { steps, env };
}

const isSubsequence = (small, big) => {
  const key = (x) => JSON.stringify(x);
  let j = 0;
  const b = big.map(key);
  for (const x of small.map(key)) {
    while (j < b.length && b[j] !== x) j += 1;
    if (j === b.length) return false;
    j += 1;
  }
  return true;
};

test(`W-10b 画面の同値：入口を出せない組は ${OLD_REV} と全部同じ・読み書き 0・取得の契機 0。出せる組だけ違いが許される（組数・違いの数を数える）`, async (t) => {
  const counts = { combos: 0, gateOff: 0, gateOn: 0, steps: 0, offIdentical: 0, onIdentical: 0, onDiffer: 0, manualOnAdditiveOnly: 0, manualOn: 0 };
  const diffKinds = new Map();
  for (const screen of ['trip-edit', 'rate-setup']) {
    for (const plan of ['free', 'pro', 'pro_plus']) {
      for (const sourceReady of [false, true]) {
        for (const web of [false, true]) {
          for (const consent of ['absent', 'present', 'outdated']) {
            for (const [tripName, mk] of Object.entries(TRIPS)) {
              for (const pending of [false, true]) {
                for (const withSnapshot of [false, true]) {
                  const trip = mk();
                  const scn = {
                    plan, sourceReady, web, consent, trip, isReadOnly: tripName === 'readonly',
                    snapshot: withSnapshot ? snapshot() : null,
                    pending: pending
                      ? { kind: 'confirm', tripId: trip.id, reason: 'surge', value: { rate: 170, local: 'USD', home: 'JPY', date: '2026-12-03', provider: 'frankfurter', fetchedAt: new Date().toISOString() }, previousRate: 150, guideRate: null }
                      : null,
                  };
                  const gateOn = plan !== 'free' && sourceReady && !web;
                  for (const [opName, ops] of Object.entries(OPS[screen])) {
                    counts.combos += 1;
                    const oldRun = await run(OLD[screen], screen, scn, ops);
                    const newRun = await run(NEW[screen], screen, scn, ops);
                    counts.steps += newRun.steps.length;
                    const label = `${screen}/${plan}/src=${sourceReady}/web=${web}/${consent}/${tripName}/pending=${pending}/snap=${withSnapshot}/${opName}`;
                    const same = JSON.stringify(oldRun.steps) === JSON.stringify(newRun.steps);
                    if (!gateOn) {
                      counts.gateOff += 1;
                      const autoRow = tripName.startsWith('auto');
                      if (!same && !autoRow) deepEqual(newRun.steps, oldRun.steps, `入口を出せない組で旧い版と違う：${label}`);
                      counts.offIdentical += 1;
                      const l = newRun.env.log;
                      equal(l.kvReads + l.kvWrites, 0, `置き場を読み書きした：${label}`);
                      equal(l.refresh.length, 0, `取得の契機を呼んだ：${label}`);
                      equal(l.switchToAuto.length + l.confirmWrites.length + l.confirmStale.length, 0, `旅行を書き換える入口を呼んだ：${label}`);
                      if (!autoRow) equal(l.switchToManual.length + l.changeLocal.length, 0, `手入力の切り替えを呼んだ：${label}`);
                      equal(l.clearPending, 0, `確認待ちを消した：${label}`);
                    } else {
                      counts.gateOn += 1;
                      if (same) counts.onIdentical += 1;
                      else {
                        counts.onDiffer += 1;
                        const k = `${screen}/${tripName}`;
                        diffKinds.set(k, (diffKinds.get(k) ?? 0) + 1);
                      }
                      if (!tripName.startsWith('auto')) {
                        counts.manualOn += 1;
                        // 手動・国内・閲覧のみ・アーカイブの旅行：旧い版の見える物は、今の版の中にそのまま残る（追加だけ）。効果（editTrip・saveRate ほか）は同じ
                        const additive = oldRun.steps.every((st, i) => {
                          const ns = newRun.steps[i];
                          return ns !== undefined && st.label === ns.label && JSON.stringify(st.effects) === JSON.stringify(ns.effects) && isSubsequence(st.view, ns.view);
                        });
                        // 追加できる物も固定する：trip-edit は手動の旅行に何も足さない（見える物は同じ）。rate-setup は「自動にする」の枠（ボタン・理由の1行）だけ
                        const addedTexts = newRun.steps.flatMap((ns, i) => {
                          const before = new Set(oldRun.steps[i].view.filter((x) => x.t === 'text').map((x) => x.v));
                          return ns.view.filter((x) => x.t === 'text' && !before.has(x.v)).map((x) => x.v);
                        });
                        if (screen === 'trip-edit') equal(JSON.stringify(newRun.steps.map((x) => x.view)), JSON.stringify(oldRun.steps.map((x) => x.view)), `trip-edit の手動の旅行は見える物が同じ：${label}`);
                        else for (const v of addedTexts) ok(ADDED_OK.has(v), `rate-setup の手動の旅行に足された文：${v}（${label}）`);
                        if (additive) counts.manualOnAdditiveOnly += 1;
                        else if (!(tripName === 'manual-foreign' || tripName === 'manual-norate')) ok(false, `入口を出せる組の手動の旅行（${tripName}）で、旧い版の見える物が消えた：${label}`);
                      }
                    }
                  }
                }
              }
            }
          }
        }
      }
    }
  }
  t.diagnostic(`[W-10b 同値] ${JSON.stringify(counts)} 違いの内訳（画面/旅行）=${JSON.stringify([...diffKinds])}`);
  equal(counts.gateOff, counts.offIdentical);
  ok(counts.gateOff > 1000 && counts.gateOn > 300, '組の数が足りている（空振りでない）');
});
