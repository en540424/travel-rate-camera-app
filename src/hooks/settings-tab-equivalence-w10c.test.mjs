/**
 * W-10c：設定タブ（`src/app/(tabs)/settings.tsx`）の入口が、**今の利用者に見える物を変えない**ことの固定。
 * `f224bf1`（W-10c の直前）の版と今の版を、同じ偽の部品・偽の依存で動かして比べる。
 *
 * - 入口を出せない（無料・出所が無い Build〈中継の URL が空〉・Web の本番）組：旧い版と**全部同じ**（見える物・押せる物・呼び出し）。置き場の読み書き 0・取得の契機 0
 * - 入口を出せる（Pro 以上・出所あり・ネイティブ）組：旧い版の見える物に、「為替の自動取得」の行が**1つだけ**増える（それを除くと旧い版と同じ）。押すと同意でなく設定の画面へ進む
 * - **無料版（出所あり・ネイティブ）の組（Human の決定 2026-12-05：Pro から下がった後も同意を撤回できる）**：同意の状態を**1回だけ読み**、同意が残っている（present）時だけ行が1つ増える
 *   （同意なし・版が古い・読めないは行なし＝旧い版と同じ）。**出所が無い Build（本番）・Web の本番では、無料版も読み書き 0**（「8593d45 の hook との比べ」が、本番の組を `8593d45` の版と全部同じと固定する）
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
/** 為替の門を2段にする前（W-10c の確認の検品の直しまで）の `hooks/use-fx-actions.ts`。本番の組はこの版と全部同じでなければならない */
const BASE_HOOK_REV = '8593d45';
const BASE_HOOK = execFileSync('git', ['show', `${BASE_HOOK_REV}:src/hooks/use-fx-actions.ts`], { encoding: 'utf8', maxBuffer: 1 << 24 }).replace(/\r\n/g, '\n');
const OLD = execFileSync('git', ['show', `${OLD_REV}:src/app/(tabs)/settings.tsx`], { encoding: 'utf8', maxBuffer: 1 << 24 }).replace(/\r\n/g, '\n');
const NEW = readFileSync(new URL('../app/(tabs)/settings.tsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const ROW_LABEL = DICTIONARIES.ja['fx.settings.title'];

const TRIPS = { none: () => null, manual: () => tripRow(), auto: () => autoTripRow() };

async function run(text, scn, ops, options) {
  const { env, extra, counts } = await makeSettingsEnv(scn, options);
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

test(`W-10c 設定タブの同値：入口を出せない組は ${OLD_REV} と全部同じ・読み書き 0・取得の契機 0。出せる組は為替の行が1つ増えるだけ（無料版は、同意が残っている時だけ。読みは1回）`, async (t) => {
  const counts = { combos: 0, gateOff: 0, gateOn: 0, offIdentical: 0, onOneRow: 0, useTripsSame: 0, freeRead: 0, freeRow: 0, freeNoRow: 0 };
  for (const plan of ['free', 'pro', 'pro_plus']) {
    for (const sourceReady of [false, true]) {
      for (const web of [false, true]) {
        for (const consent of ['absent', 'present', 'outdated']) {
          for (const [tripName, mk] of Object.entries(TRIPS)) {
            for (const proPlusAccess of ['hidden', 'shown']) {
              const scn = { plan, sourceReady, web, consent, trip: mk(), proPlusAccess };
              // 出せる環境（出所あり・Web の本番でない）：Pro 以上は読まずに出す／無料版は同意を1回読み、残っている時だけ出す
              const envOk = sourceReady && !web;
              const gateOn = plan !== 'free' && envOk;
              const freeRead = plan === 'free' && envOk;
              const freeRow = freeRead && consent === 'present';
              const ops = [{ press: ROW_LABEL }];
              counts.combos += 1;
              const label = `${plan}/src=${sourceReady}/web=${web}/${consent}/${tripName}/${proPlusAccess}`;
              const oldRun = await run(OLD, scn, ops);
              const newRun = await run(NEW, scn, ops);
              const l = newRun.env.log;
              // 設定タブの描画が呼ぶ `useTrips()` の数は旧い版と同じ（入口を出せる組・出せない組のどちらでも）
              equal(newRun.useTrips, oldRun.useTrips, `useTrips() の呼び出しが増えた：${label}`);
              counts.useTripsSame += 1;
              // どの組でも、設定タブは書かず・取得も起こさない。**読むのは、無料版で環境が出せる組の同意の1回だけ**（それ以外は 0。本番の Build・Web の本番は無料版も 0）
              equal(l.kvWrites, 0, `置き場へ書いた：${label}`);
              equal(l.kvReads, freeRead ? 1 : 0, `置き場の読みの数が違う：${label}`);
              equal(l.refresh.length, 0, `取得の契機を呼んだ：${label}`);
              equal(l.consentWrites.length + l.periodicWrites.length, 0, `同意・定期更新を書いた：${label}`);
              if (freeRead) counts.freeRead += 1;
              if (!gateOn && !freeRow) {
                counts.gateOff += 1;
                if (freeRead) counts.freeNoRow += 1;
                deepEqual(newRun.steps, oldRun.steps, `入口を出せない組で旧い版と違う：${label}`);
                counts.offIdentical += 1;
              } else {
                counts.gateOn += 1;
                if (freeRow) counts.freeRow += 1;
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
  ok(counts.freeRead >= 18 && counts.freeRow > 0 && counts.freeNoRow > 0, '無料版の組（行が出る・出ない）が数えられている');
});

test(`Human の決定 2026-12-05 設定タブ：本番の組・Pro 以上の組は ${BASE_HOOK_REV} の use-fx-actions と全部同じ（見える物・押せる物・呼び出し・useTrips の数・読み書き 0）。違うのは「無料版・出所あり・ネイティブ」の組だけ（読み1回・同意が present の時だけ行が1つ）`, async (t) => {
  const counts = { same: 0, freeDiff: 0 };
  for (const plan of ['free', 'pro', 'pro_plus']) for (const sourceReady of [false, true]) for (const web of [false, true]) for (const consent of ['absent', 'present', 'outdated', 'unreadable']) {
    for (const [tripName, mk] of Object.entries(TRIPS)) for (const proPlusAccess of ['hidden', 'shown']) {
      const scn = { plan, sourceReady, web, consent, trip: mk(), proPlusAccess };
      const label = `${plan}/src=${sourceReady}/web=${web}/${consent}/${tripName}/${proPlusAccess}`;
      const ops = [{ press: ROW_LABEL }];
      const base = await run(NEW, scn, ops, { fxActionsText: BASE_HOOK });
      const cur = await run(NEW, scn, ops);
      equal(cur.useTrips, base.useTrips, `useTrips() の数：${label}`);
      equal(cur.env.log.kvWrites, 0, label);
      equal(base.env.log.kvReads, 0, `土台の版は読まない：${label}`);
      const freeRead = plan === 'free' && sourceReady && !web;
      if (!freeRead) {
        // 無料版でも、出所が無い Build（本番）・Web の本番は 8593d45 と同じ＝読み 0
        equal(cur.env.log.kvReads, 0, `読みが増えた：${label}`);
        equal(cur.env.log.refresh.length, base.env.log.refresh.length, label);
        deepEqual(cur.steps, base.steps, `8593d45 の版と違う：${label}`);
        counts.same += 1;
      } else {
        equal(cur.env.log.kvReads, 1, `無料版は同意を1回読む：${label}`);
        if (consent === 'present') {
          equal(cur.steps[0].view.filter(isFxRow).length, 1, `同意が残っていれば行が1つ：${label}`);
          deepEqual(cur.steps[0].view.filter((x) => !isFxRow(x)), base.steps[0].view, `行を除くと土台の版と同じ：${label}`);
        } else {
          deepEqual(cur.steps, base.steps, `同意が無い・版が古い・読めない無料版は、行なし＝土台の版と同じ：${label}`);
        }
        counts.freeDiff += 1;
      }
    }
  }
  t.diagnostic(`[設定タブ・8593d45 の hook との比べ] ${JSON.stringify(counts)}`);
  ok(counts.same > 150 && counts.freeDiff > 20, '組の数が足りている');
});

test('Human の決定 2026-12-05 設定タブ（無料版）：同意が present の時だけ行を出す。読みは1回（描画のやり直しで増えない）。Pro→無料版へ下がった時に読み直す・Pro 以上は読まずに出す・版が古い・同意なし・読めない時は出さない', async () => {
  const FREE = { plan: 'free', sourceReady: true, web: false, consent: 'present', trip: tripRow(), proPlusAccess: 'hidden' };
  // Pro から下がった人：同意が残っている → 行が出る（撤回に届く）。読みは1回
  {
    const { env, extra } = await makeSettingsEnv({ ...FREE });
    const s = await loadSettingsTab(NEW, env, extra);
    s.render();
    await s.settle();
    equal(s.snapshot().filter(isFxRow).length, 1, '同意が残っている無料版は行が出る');
    equal(env.log.kvReads, 1);
    s.render();
    await s.settle();
    s.render();
    await s.settle();
    equal(env.log.kvReads, 1, '描画のやり直しでは読み直さない');
    equal(env.log.kvWrites + env.log.consentWrites.length + env.log.periodicWrites.length + env.log.refresh.length, 0, '読むだけ');
    await s.press(s.ui().pressables.findIndex((x) => x.label === ROW_LABEL));
    const pushed = env.log.router.filter((r) => Array.isArray(r) && r[0] === 'push').map((r) => r[1]);
    deepEqual(pushed, ['/fx-settings'], '押すと為替の設定の画面（同意の画面ではない）');
    s.unmount();
  }
  // プランの変化：Pro（読まずに出す）→ 無料版（読む・同意なしなら出ない）→ Pro（読まずに出す）→ 無料版（同意ありなら出る・前の読みを引き継がない）
  {
    const scn = { ...FREE, plan: 'pro', consent: 'absent' };
    const { env, extra } = await makeSettingsEnv(scn);
    const s = await loadSettingsTab(NEW, env, extra);
    s.render();
    await s.settle();
    equal(s.snapshot().filter(isFxRow).length, 1, 'Pro は出す');
    equal(env.log.kvReads, 0, 'Pro は読まない');
    scn.plan = 'free';
    s.render();
    await s.settle();
    equal(env.log.kvReads, 1, '無料版へ下がったら読む');
    equal(s.snapshot().filter(isFxRow).length, 0, '同意が無い無料版は出さない');
    scn.plan = 'pro';
    s.render();
    await s.settle();
    equal(s.snapshot().filter(isFxRow).length, 1);
    equal(env.log.kvReads, 1, 'Pro に戻っても読まない');
    env.scn.consent = 'present';
    scn.plan = 'free';
    s.render();
    await s.settle();
    equal(env.log.kvReads, 2, '無料版へもう一度下がったら読み直す');
    equal(s.snapshot().filter(isFxRow).length, 1, '読み直した同意あり');
    s.unmount();
  }
  // 版が古い・同意なし・読めない（置き場が返す）：出さない
  for (const consent of ['outdated', 'absent', 'unreadable']) {
    const { env, extra } = await makeSettingsEnv({ ...FREE, consent });
    const s = await loadSettingsTab(NEW, env, extra);
    s.render();
    await s.settle();
    equal(s.snapshot().filter(isFxRow).length, 0, consent);
    s.unmount();
  }
  // 置き場が投げた：出さない（通信もしない）
  {
    const { env, extra } = await makeSettingsEnv({ ...FREE });
    env.storage.readConsentStatus = async () => { env.log.kvReads += 1; throw new Error('boom'); };
    const s = await loadSettingsTab(NEW, env, extra);
    s.render();
    await s.settle();
    equal(s.snapshot().filter(isFxRow).length, 0, '読みが投げたら出さない');
    equal(env.log.refresh.length, 0);
    s.unmount();
  }
});

test('設定タブ（小-1：起動の直後は購入の状態の読み込み前でプランが free）：無料版で始まり Pro 以上に上がると、環境が出せる Build では同意を1回だけ読み（上がった後は読み直さない）、出所が無い Build（本番）・Web の本番は 0', async () => {
  for (const [label, sourceReady, web, reads] of [['出せる環境', true, false, 1], ['出所が無い Build（本番）', false, false, 0], ['Web の本番', true, true, 0]]) {
    for (const consent of ['present', 'absent']) {
      const scn = { plan: 'free', sourceReady, web, consent, trip: tripRow(), proPlusAccess: 'hidden' };
      const { env, extra } = await makeSettingsEnv(scn);
      const s = await loadSettingsTab(NEW, env, extra);
      s.render();
      await s.settle();
      equal(env.log.kvReads, reads, `起動の直後（free）の読み：${label}/${consent}`);
      for (const plan of ['pro', 'pro_plus']) {
        scn.plan = plan;
        s.render();
        await s.settle();
        equal(env.log.kvReads, reads, `${plan} に上がっても読み直さない：${label}/${consent}`);
        equal(s.snapshot().filter(isFxRow).length, sourceReady && !web ? 1 : 0, `${plan} の行：${label}/${consent}`);
      }
      equal(env.log.kvWrites + env.log.consentWrites.length + env.log.periodicWrites.length + env.log.refresh.length, 0, '読むだけ');
      s.unmount();
    }
  }
});

test('設定タブ（小-3(c)）：無料版（同意 present・行あり）→ Pro 以上 → 無料版へ戻った時、読みが返るまでは前の present を引き継がず、行を出さない（返ったら出す）', async () => {
  const scn = { plan: 'free', sourceReady: true, web: false, consent: 'present', trip: tripRow(), proPlusAccess: 'hidden' };
  const { env, extra } = await makeSettingsEnv(scn);
  const s = await loadSettingsTab(NEW, env, extra);
  s.render();
  await s.settle();
  equal(s.snapshot().filter(isFxRow).length, 1, '無料版で同意が残っている：行あり');
  scn.plan = 'pro';
  s.render();
  await s.settle();
  equal(s.snapshot().filter(isFxRow).length, 1, 'Pro：行あり（読まない）');
  equal(env.log.kvReads, 1);
  // 無料版へ戻る：読みを止めておく（返っていない間）
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  env.storage.readConsentStatus = () => { env.log.kvReads += 1; return held; };
  scn.plan = 'free';
  s.render();
  await s.settle();
  equal(env.log.kvReads, 2, '無料版へ戻ったら読み直す');
  equal(s.snapshot().filter(isFxRow).length, 0, '読みが返るまでは、前の present を引き継がず行を出さない');
  release('present');
  await s.settle();
  equal(s.snapshot().filter(isFxRow).length, 1, '読みが返ると（present）出す');
  s.unmount();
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
