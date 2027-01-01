/**
 * W-10c：為替の自動取得の入口の固定。行は UX-02 U7a で設定の画面から旅行タブ（`src/app/(tabs)/trip.tsx`）へ移った。
 *
 * - 設定の画面（`src/app/settings.tsx`）：どの組でも為替の行は 0・置き場の読み書き 0・取得の契機 0・`useTrips()` は 1 回の描画で 1 回
 *   （以前は行が出て読みが 1 回あった「無料版・出所あり・同意あり」の組も含む）
 * - 旅行タブ：本番の組・Pro 以上の組は `8593d45` の `use-fx-actions` と全部同じ。違うのは「無料版・出所あり・ネイティブ」の組だけ
 * - 旧い版（`f224bf1`）との画面まるごとの比べは、行が移って成り立たない。守っていた中身は `trip-tab-equivalence-ux02.test.mjs` と `trip-tab-render.test.mjs`
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

/** 表紙の無い旅行（カードが読む物だけ。表紙のある形は trip-cover の試験） */
const NO_COVER = { useTripCover: () => ({ cover: null, onError: () => {} }), CoverPhoto: () => null, CoverShade: () => null };

const { effectsOf, tripRow, autoTripRow } = await import('../../tools/test-helpers/screen-env-w10b.mjs');
const { makeSettingsEnv, loadSettingsTab } = await import('../../tools/test-helpers/settings-tab-env-w10c.mjs');
const { DICTIONARIES } = await import('../i18n/dict/index.ts');

/** 為替の門を2段にする前（W-10c の確認の検品の直しまで）の `hooks/use-fx-actions.ts`。本番の組はこの版と全部同じでなければならない */
const BASE_HOOK_REV = '8593d45';
const BASE_HOOK = execFileSync('git', ['show', `${BASE_HOOK_REV}:src/hooks/use-fx-actions.ts`], { encoding: 'utf8', maxBuffer: 1 << 24 }).replace(/\r\n/g, '\n');
const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const SETTINGS = read('../app/settings.tsx');
const TRIP = read('../app/(tabs)/trip.tsx');
const ROW_LABEL = DICTIONARIES.ja['fx.settings.title'];

const TRIPS = { none: () => null, manual: () => tripRow(), auto: () => autoTripRow() };

/** 木の中の、`name` という名前の偽の部品の数 */
function countParts(node, name) {
  if (node === null || typeof node !== 'object') return 0;
  if (Array.isArray(node)) return node.reduce((n, child) => n + countParts(child, name), 0);
  return (node.type?.displayName === name ? 1 : 0) + countParts(node.children, name);
}

async function run(text, scn, ops, options) {
  const { env, extra, counts } = await makeSettingsEnv(scn, options);
  extra['@/components/domain/TripCover'] = NO_COVER;
  extra['react-native'] = { ...extra['react-native'], useWindowDimensions: () => ({ width: 390, height: 844, fontScale: 1 }), Animated: { Value: class { setValue() {} } } };
  // 画面の 1 回の描画は `useHistory()` を 1 回呼ぶので、描画の数の目印にする
  const history = extra['@/hooks/use-history'].useHistory;
  let renders = 0;
  extra['@/hooks/use-history'] = { useHistory: () => { renders += 1; return history(); } };
  const s = await loadSettingsTab(text, env, extra);
  const steps = [];
  let plusParts = 0;
  const mark = async (label) => { await s.settle(); steps.push({ label, view: s.snapshot(), effects: effectsOf(env) }); };
  try {
    s.render();
    await mark('open');
    plusParts = countParts(s.tree, 'TripTabPlus');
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
  return { steps, env, useTrips: counts.useTrips, renders, plusParts };
}

const isFxRow = (x) => x.t === 'SettingRow' && x.label === ROW_LABEL;

test('UX-02 U7a 設定の画面：どの組でも為替の行は 0・読み書き 0・取得の契機 0・`useTrips()` は 1 回の描画で 1 回', async () => {
  let combos = 0;
  for (const plan of ['free', 'pro', 'pro_plus']) for (const sourceReady of [false, true]) for (const web of [false, true]) for (const consent of ['absent', 'present', 'outdated']) {
    for (const [tripName, mk] of Object.entries(TRIPS)) for (const proPlusAccess of ['hidden', 'shown']) {
      const label = `${plan}/src=${sourceReady}/web=${web}/${consent}/${tripName}/${proPlusAccess}`;
      const app = await run(SETTINGS, { plan, sourceReady, web, consent, trip: mk(), proPlusAccess }, []);
      const l = app.env.log;
      equal(app.steps[0].view.filter(isFxRow).length, 0, label);
      ok(app.steps[0].view.some((x) => x.t === 'SettingRow'), `行は描けている：${label}`);
      equal(l.kvReads + l.kvWrites + l.consentWrites.length + l.periodicWrites.length + l.refresh.length, 0, label);
      ok(app.renders >= 1, label);
      equal(app.useTrips, app.renders, label);
      combos += 1;
    }
  }
  equal(combos, 216);
});

test(`Human の決定 2026-12-05 旅行タブ：本番の組・Pro 以上の組は ${BASE_HOOK_REV} の use-fx-actions と全部同じ（見える物・押せる物・呼び出し・useTrips の数・読み書き 0）。違うのは「無料版・出所あり・ネイティブ」の組だけ（読み1回・同意が present の時だけ行が1つ）`, async (t) => {
  const counts = { same: 0, freeDiff: 0 };
  for (const plan of ['free', 'pro', 'pro_plus']) for (const sourceReady of [false, true]) for (const web of [false, true]) for (const consent of ['absent', 'present', 'outdated', 'unreadable']) {
    for (const [tripName, mk] of Object.entries(TRIPS)) for (const proPlusAccess of ['hidden', 'shown']) {
      const scn = { plan, sourceReady, web, consent, trip: mk(), proPlusAccess };
      const label = `${plan}/src=${sourceReady}/web=${web}/${consent}/${tripName}/${proPlusAccess}`;
      const ops = [{ press: ROW_LABEL }];
      const base = await run(TRIP, scn, ops, { fxActionsText: BASE_HOOK });
      const cur = await run(TRIP, scn, ops);
      equal(cur.useTrips, base.useTrips, `useTrips() の数：${label}`);
      equal(cur.env.log.kvWrites, 0, label);
      // Pro+ の区画（UX-02 U8b）：公開の門が閉の組は置かない・開の組は 1 つ
      equal(cur.plusParts, proPlusAccess === 'hidden' ? 0 : 1, label);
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
  t.diagnostic(`[旅行タブ・8593d45 の hook との比べ] ${JSON.stringify(counts)}`);
  ok(counts.same > 150 && counts.freeDiff > 20, '組の数が足りている');
});
