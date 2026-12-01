/**
 * Pro+ の入口と説明（2026-12-02 Pro+ の実装実体・導線の総点検）。
 *   1. 本番の組み合わせ（SHOW_PRO_PLUS=false・__DEV__ なし・QA なし）では、どのプラン・データの有無でも Pro+ は 'hidden'
 *      （新しい入口はすべて `useProPlusEntryVisible`＝`useProPlusAccess() !== 'hidden'` を通る＝本番の画面は変わらない）
 *   2. 新しい入口（設定の行・Pro の画面の比較・カレンダーの導線・Pro+ のホームの機能一覧）が、その判定を通っている（ソースの検査）
 *   3. 機能一覧から開く画面のファイルが実在する（ダミーの行き先にしない）
 *   4. 新しい文言に料金・枠の数値を書かない（4言語）
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';

register('./ts-resolve-hook.mjs', import.meta.url);
const { getProPlusAccess, resolveProPlusFlags } = await import('./proplus-access-core.ts');
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');
const { createTranslator } = await import('../../i18n/i18n-core.ts');
const { PRO_PLUS_FEATURE_ORDER, planComparison, proPlusFeatures, weakerStatus } = await import('./proplus-purchase-core.ts');

const root = new URL('../../../', import.meta.url);
const read = (f) => readFileSync(new URL(f, root), 'utf8');

test('本番の組み合わせでは、どのプランでも Pro+ の入口は出ない', () => {
  const flags = resolveProPlusFlags({ showProPlus: false, devPreview: false, qa: false });
  deepEqual(flags, { flagEnabled: false, simulateEntitlement: false });
  for (const hasProPlus of [false, true]) {
    for (const hasExistingData of [false, true]) {
      equal(getProPlusAccess({ flagEnabled: flags.flagEnabled, hasProPlus, hasExistingData }), 'hidden');
    }
  }
  // 公開フラグは false のまま（本番で Pro+ を出す判断は Human）
  ok(/export const SHOW_PRO_PLUS = false;/.test(read('src/config/feature-flags.ts')));
});

test('開発の Build（DEV_PRO_PLUS_PREVIEW）では入口が出て、Free・Pro は案内、Pro+ は全機能、以前のデータは閲覧のみ', () => {
  const flags = resolveProPlusFlags({ showProPlus: false, devPreview: true, qa: false });
  equal(getProPlusAccess({ flagEnabled: flags.flagEnabled, hasProPlus: false, hasExistingData: false }), 'upsell');
  equal(getProPlusAccess({ flagEnabled: flags.flagEnabled, hasProPlus: false, hasExistingData: true }), 'read_only');
  equal(getProPlusAccess({ flagEnabled: flags.flagEnabled, hasProPlus: true, hasExistingData: false }), 'full');
});

test('新しい入口はすべて Pro+ の入口の判定を通る（ソースの検査）', () => {
  const hooks = read('src/hooks/use-proplus.ts');
  ok(/export function useProPlusEntryVisible\(\): boolean \{\s*return useProPlusAccess\(\) !== 'hidden';/.test(hooks));
  const compare = read('src/components/proplus/plan-compare.tsx');
  ok(/export function ProPlusPlanCallout\(\) \{[\s\S]*?const visible = useProPlusEntryVisible\(\);[\s\S]*?if \(!visible\) return null;/.test(compare));
  // Pro の画面は callout だけを足す（Pro の購入のボタン・処理は今のまま）
  for (const f of ['src/app/pro.tsx', 'src/app/pro-features.tsx']) {
    const src = read(f);
    ok(src.includes('<ProPlusPlanCallout />'), f);
    ok(!/proplus\/plans|useProPlusAccess|useProPlusEntryVisible/.test(src.replace(/import[^\n]*\n/g, '')), `${f} は判定を自分で持たない`);
  }
  ok(read('src/app/pro.tsx').includes("router.push('/purchase-confirm')"));
  // カレンダーの導線
  const cal = read('src/app/(tabs)/calendar/index.tsx');
  ok(/\{proPlusEntryVisible && \([\s\S]*?\/proplus\/schedule/.test(cal));
  // 設定の Pro+ の節（行はすべて同じ判定の中）
  const settings = read('src/app/(tabs)/settings.tsx');
  const i = settings.indexOf("{proPlusAccess !== 'hidden' && (");
  const j = settings.indexOf('</SettingSection>', i);
  ok(i > 0 && j > i);
  const section = settings.slice(i, j);
  for (const route of ['/proplus/map', '/proplus/schedule', '/proplus/ai-translate', '/proplus/plans', "'/proplus'"]) ok(section.includes(route), route);
  // Pro+ の画面群は入口の判定が 'hidden' なら最初の画面へ戻す（ディープリンクでも本番で開けない）
  ok(/if \(access === 'hidden'\) return <Redirect href="\/" \/>;/.test(read('src/app/proplus/_layout.tsx')));
});

test('機能一覧から開く画面は実在する（並びは proPlusFeatures と同じ：地図・予定・AI テキスト・AI 音声）', () => {
  const compare = read('src/components/proplus/plan-compare.tsx');
  const m = /PRO_PLUS_FEATURE_ROUTES: readonly Href\[\] = \[([^\]]+)\]/.exec(compare);
  ok(m);
  const routes = [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]);
  deepEqual(routes, ['/proplus/map', '/proplus/schedule', '/proplus/ai-translate', '/proplus/ai-translate']);
  for (const r of routes) ok(existsSync(new URL(`src/app${r}.tsx`, root)), r);
});

test('新しい文言に料金・枠の数値を書かない（4言語）', () => {
  const keys = ['proplusCallout.title', 'proplusCallout.body', 'proplusCallout.devNote', 'proplusCallout.button', 'proplusHome.section.features', 'proplusHome.compare', 'proplusHome.intro', 'calendar.proPlusSchedule', 'proplusPlans.badge.devMock', 'settings.row.proPlus'];
  for (const [lang, dict] of Object.entries(DICTIONARIES)) {
    for (const k of keys) {
      const v = dict[k];
      ok(typeof v === 'string' && v.length > 0, `${lang} ${k}`);
      ok(!/[¥$€£₩฿]|\d|月額|年額|monthly|annual|per month/i.test(v), `${lang} ${k}: ${v}`);
    }
  }
});

test('機能の並び（添字）：地図・予定・AI テキスト・AI 音声。画面の行き先と比較表の AI の行がこの添字に依存する', () => {
  deepEqual([...PRO_PLUS_FEATURE_ORDER], ['map', 'schedule', 'aiText', 'aiVoice']);
  const t = createTranslator(DICTIONARIES, 'ja');
  const f = proPlusFeatures({ aiGatewayConfigured: false, voiceReady: false }, t);
  deepEqual(f.map((x) => x.label), [t('proplus.feature.map.title'), t('proplus.feature.schedule.title'), t('proplus.feature.aiText.title'), t('proplus.feature.aiVoice.title')]);
  // hook は features[2]（テキスト）と features[3]（音声）の弱い方を比較表へ渡す
  ok(/weakerStatus\(features\[2\]\.status, features\[3\]\.status\)/.test(read('src/hooks/use-proplus.ts')));
});

test('比較表の AI 翻訳はテキストと音声の弱い方：片方だけ使える時に ○ にしない（4言語の「準備中」）', () => {
  equal(weakerStatus('available', 'available'), 'available');
  equal(weakerStatus('available', 'preparing'), 'preparing');
  equal(weakerStatus('devMock', 'available'), 'devMock');
  equal(weakerStatus('devMock', 'preparing'), 'preparing');
  for (const lang of Object.keys(DICTIONARIES)) {
    const t = createTranslator(DICTIONARIES, lang);
    const f = proPlusFeatures({ aiGatewayConfigured: true, voiceReady: false }, t);
    const row = planComparison({ saves: 10, trips: 1 }, t, weakerStatus(f[2].status, f[3].status))[5];
    equal(row.proPlus, t('proplusPlans.badge.preparing'), lang);
  }
});

test('「開発用の模擬」の条件は AI の中継の選び方（getAiGateway）と同じ：URL が無く DEV_PRO_PLUS_PREVIEW', () => {
  ok(/else if \(DEV_PRO_PLUS_PREVIEW\) cached = createMockGateway\(\);/.test(read('src/lib/ai/ai-gateway-client.ts')));
  ok(/aiGatewayConfigured: AI_GATEWAY_URL !== null, voiceReady: AI_VOICE_CAPTURE_READY, devMockGateway: DEV_PRO_PLUS_PREVIEW/.test(read('src/hooks/use-proplus.ts')));
});

test('Free・Pro の時の Pro+ の案内からプラン画面へ移れる（行き止まりにしない・監査 S1）', () => {
  ok(/access === 'read_only' \|\| access === 'upsell'[\s\S]*?router\.push\('\/proplus\/plans'\)/.test(read('src/components/proplus/proplus-ui.tsx')));
});
