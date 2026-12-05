/**
 * W-10c：設定タブ（`src/app/(tabs)/settings.tsx`）の入口が、**今の利用者に見える物を変えない**ことの固定。
 * `f224bf1`（W-10c の直前）の版と今の版を、同じ偽の部品・偽の依存で動かして比べる。
 *
 * - 入口を出せない（無料・出所が無い Build〈中継の URL が空〉・Web の本番）組：旧い版と**全部同じ**（見える物・押せる物・呼び出し）。置き場の読み書き 0・取得の契機 0
 * - 入口を出せる（Pro 以上・出所あり・ネイティブ）組：旧い版の見える物に、「為替の自動取得」の行が**1つだけ**増える（それを除くと旧い版と同じ）。押すと同意でなく設定の画面へ進む
 * - **`useTrips()` の呼び出しの数**（設定タブの描画が持つ DB の読みの数に当たる）も旧い版と同じ（為替の門が、無料版・本番の Build にも `useTrips()` を1つ足さない。W-10c 検品・小-1）。
 *   為替の門は本物の `hooks/use-fx-actions.ts` で動かす（`useFxActions().canShowFxUi()` の形に戻すと、数が増えて見つかる）
 * - 感度：「行を常に出す」変異は、出せない組で旧い版との違いとして見つかる
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const { effectsOf, tripRow, autoTripRow } = await import('../../tools/test-helpers/screen-env-w10b.mjs');
const { makeSettingsEnv, loadSettingsTab } = await import('../../tools/test-helpers/settings-tab-env-w10c.mjs');
const { DICTIONARIES } = await import('../i18n/dict/index.ts');

const OLD_REV = 'f224bf1';
const OLD = execFileSync('git', ['show', `${OLD_REV}:src/app/(tabs)/settings.tsx`], { encoding: 'utf8', maxBuffer: 1 << 24 }).replace(/\r\n/g, '\n');
const NEW = readFileSync(new URL('../app/(tabs)/settings.tsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const ROW_LABEL = DICTIONARIES.ja['fx.settings.title'];

const TRIPS = { none: () => null, manual: () => tripRow(), auto: () => autoTripRow() };

async function run(text, scn, ops) {
  const { env, extra, counts } = await makeSettingsEnv(scn);
  const s = await loadSettingsTab(text, env, extra);
  const steps = [];
  const mark = async (label) => { await s.settle(); steps.push({ label, view: s.snapshot(), effects: effectsOf(env) }); };
  try {
    s.render();
    await mark('open');
    for (const op of ops) {
      if (op.press !== undefined) {
        const ui = s.ui();
        const idx = ui.pressables.findIndex((p) => p.label === op.press);
        if (idx >= 0) await s.press(idx);
      }
      await mark(JSON.stringify(op));
    }
  } finally {
    s.unmount();
  }
  return { steps, env, useTrips: counts.useTrips };
}

const isFxRow = (x) => x.t === 'SettingRow' && x.label === ROW_LABEL;

test(`W-10c 設定タブの同値：入口を出せない組は ${OLD_REV} と全部同じ・読み書き 0・取得の契機 0。出せる組は為替の行が1つ増えるだけ`, async (t) => {
  const counts = { combos: 0, gateOff: 0, gateOn: 0, offIdentical: 0, onOneRow: 0, useTripsSame: 0 };
  for (const plan of ['free', 'pro', 'pro_plus']) {
    for (const sourceReady of [false, true]) {
      for (const web of [false, true]) {
        for (const consent of ['absent', 'present', 'outdated']) {
          for (const [tripName, mk] of Object.entries(TRIPS)) {
            for (const proPlusAccess of ['hidden', 'shown']) {
              const scn = { plan, sourceReady, web, consent, trip: mk(), proPlusAccess };
              const gateOn = plan !== 'free' && sourceReady && !web;
              const ops = [{ press: ROW_LABEL }];
              counts.combos += 1;
              const label = `${plan}/src=${sourceReady}/web=${web}/${consent}/${tripName}/${proPlusAccess}`;
              const oldRun = await run(OLD, scn, ops);
              const newRun = await run(NEW, scn, ops);
              const l = newRun.env.log;
              // 設定タブの描画が呼ぶ `useTrips()` の数は旧い版と同じ（入口を出せる組・出せない組のどちらでも）
              equal(newRun.useTrips, oldRun.useTrips, `useTrips() の呼び出しが増えた：${label}`);
              counts.useTripsSame += 1;
              // どの組でも、設定タブは置き場を読み書きせず・取得も起こさない（入口を出すかの判断は、端末の状態を読まない）
              equal(l.kvReads + l.kvWrites, 0, `置き場を読み書きした：${label}`);
              equal(l.refresh.length, 0, `取得の契機を呼んだ：${label}`);
              equal(l.consentWrites.length + l.periodicWrites.length, 0, `同意・定期更新を書いた：${label}`);
              if (!gateOn) {
                counts.gateOff += 1;
                deepEqual(newRun.steps, oldRun.steps, `入口を出せない組で旧い版と違う：${label}`);
                counts.offIdentical += 1;
              } else {
                counts.gateOn += 1;
                // 開いた段階：為替の行が1つだけ増え、それを除くと旧い版と同じ
                const rows = newRun.steps[0].view.filter(isFxRow);
                equal(rows.length, 1, `為替の行が1つ：${label}`);
                equal(rows[0].hasPress, true);
                deepEqual(newRun.steps[0].view.filter((x) => !isFxRow(x)), oldRun.steps[0].view, `行を除くと旧い版と同じ：${label}`);
                // 行の位置：通貨の行（SettingRow）の直後
                const view = newRun.steps[0].view;
                const at = view.findIndex(isFxRow);
                equal(view[at - 1].t, 'SettingRow', `為替の行は設定の行の並びの中：${label}`);
                // 押すと設定の画面へ進む（同意は書かない・取得しない）
                const pushed = newRun.steps[1].effects.router.filter((r) => Array.isArray(r) && r[0] === 'push' && r[1] === '/fx-settings');
                equal(pushed.length, 1, `為替の行を押すと /fx-settings へ：${label}`);
                counts.onOneRow += 1;
              }
            }
          }
        }
      }
    }
  }
  t.diagnostic(`[W-10c 設定タブ同値] ${JSON.stringify(counts)}`);
  equal(counts.gateOff, counts.offIdentical);
  equal(counts.useTripsSame, counts.combos, 'useTrips() の数は全部の組で比べた');
  ok(counts.gateOff > 100 && counts.gateOn > 30, '組の数が足りている（空振りでない）');
});

test('W-10c 設定タブの感度：「行を常に出す」変異は、入口を出せない組で旧い版との違いとして見つかる。「行を出さない」変異は、出せる組で見つかる', async () => {
  const GATE = 'fxEntryVisible && <SettingRow';
  ok(NEW.split(GATE).length === 2, '置き換える箇所が1つ');
  const always = NEW.replace(GATE, 'true && <SettingRow');
  const never = NEW.replace(GATE, 'false && <SettingRow');
  const off = { plan: 'free', sourceReady: false, web: false, consent: 'absent', trip: tripRow() };
  const on = { plan: 'pro', sourceReady: true, web: false, consent: 'absent', trip: tripRow() };
  const stepsOf = async (text, scn) => (await run(text, scn, [])).steps;
  deepEqual(await stepsOf(NEW, off), await stepsOf(OLD, off), '本物は出せない組で同じ');
  ok(JSON.stringify(await stepsOf(always, off)) !== JSON.stringify(await stepsOf(OLD, off)), '常に出す変異は見つかる');
  equal((await stepsOf(never, on))[0].view.filter(isFxRow).length, 0, '出さない変異は、出せる組で行が無い');
  equal((await stepsOf(NEW, on))[0].view.filter(isFxRow).length, 1, '本物は出せる組で行が1つ');
});

test('W-10c 設定タブの useTrips()（小-1）：d3dee1b の形（useFxActions().canShowFxUi()）は、入口が出ない無料版・本番の Build でも useTrips() を増やす＝数の比べで見つかる。本物は旧い版と同じ', async () => {
  const GATE_USE = 'const fxEntryVisible = useFxEntryVisible();';
  const GATE_IMPORT = "import { useFxEntryVisible } from '@/hooks/use-fx-actions';";
  ok(NEW.split(GATE_USE).length === 2 && NEW.split(GATE_IMPORT).length === 2, '置き換える箇所が1つ');
  const viaActions = NEW.replace(GATE_IMPORT, "import { useFxActions } from '@/hooks/use-fx-actions';").replace(GATE_USE, 'const fxEntryVisible = useFxActions().canShowFxUi();');
  for (const scn of [
    { plan: 'free', sourceReady: false, web: false, consent: 'absent', trip: tripRow() },
    { plan: 'pro_plus', sourceReady: false, web: false, consent: 'absent', trip: tripRow() },
    { plan: 'pro', sourceReady: true, web: true, consent: 'absent', trip: tripRow() },
    { plan: 'pro', sourceReady: true, web: false, consent: 'absent', trip: null },
  ]) {
    const label = JSON.stringify({ ...scn, trip: scn.trip === null });
    const old = await run(OLD, scn, []);
    ok(old.useTrips >= 1, `旧い版も useTrips() を呼ぶ（比べる土台がある）：${label}`);
    equal((await run(NEW, scn, [])).useTrips, old.useTrips, `本物は旧い版と同じ：${label}`);
    ok((await run(viaActions, scn, [])).useTrips > old.useTrips, `useFxActions() の形は useTrips() を増やす：${label}`);
  }
});
