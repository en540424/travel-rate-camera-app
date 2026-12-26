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
const { planComparison, proPlusFeatures, weakerStatus } = await import('./proplus-purchase-core.ts');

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
  // 比較の画面は callout だけを足す（判定は callout の中）
  const features = read('src/app/pro-features.tsx');
  ok(features.includes('<ProPlusPlanCallout />'));
  ok(!/proplus\/plans|useProPlusAccess|useProPlusEntryVisible/.test(features.replace(/import[^\n]*\n/g, '')), 'pro-features は判定を自分で持たない');
  // プランの画面（UX-02 U10）：門の判定は入口の 1 か所だけ。閉の版の画面（`ProOnlyScreen`）には Pro+ の物を置かない
  const pro = read('src/app/pro.tsx').replaceAll('\r\n', '\n').replace(/import[^\n]*\n/g, '');
  ok(/const plusOpen = useProPlusEntryVisible\(\);[\s\S]*?return plusOpen \? <PlansWithHeader \/> : <ProOnlyScreen \/>;/.test(pro));
  deepEqual(pro.match(/useProPlusAccess|useProPlusEntryVisible/g), ['useProPlusEntryVisible']);
  const closed = pro.slice(pro.indexOf('function ProOnlyScreen'));
  ok(closed.length > 500);
  ok(!/ProPlusPlanCallout|ProPlusPlansScreen|proplus\/plans|plans\.proCta/.test(closed), '閉の版の画面に Pro+ の物がある');
  ok(closed.includes("router.push('/purchase-confirm')"));
  // カレンダーの導線
  const cal = read('src/app/(tabs)/(records)/calendar/index.tsx');
  ok(/\{proPlusEntryVisible && \([\s\S]*?\/proplus\/schedule/.test(cal));
  // 設定の Pro+ の節は無い（UX-02 U9b）。残る「Pro+のデータを削除」は入口の判定の中
  const settings = read('src/app/settings.tsx');
  ok(settings.includes("{proPlusAccess !== 'hidden' && proPlusDelete.visible && <SettingRow label={t('proplus.dataDelete.row')} onPress={proPlusDelete.run} />}"));
  ok(!/'\/proplus|title="Pro\+"/.test(settings));
  // Pro+ の画面群は入口の判定が 'hidden' なら最初の画面へ戻す（ディープリンクでも本番で開けない）
  ok(/if \(access === 'hidden'\) return <ForwardToTab href="\/" \/>;/.test(read('src/app/proplus/_layout.tsx')));
});

const TOOL_KEYS = ['notes', 'packing', 'shopping', 'reminders', 'attachments', 'search'];

test('機能一覧から開く画面は実在する（機能の鍵で引く：地図・予定・メモなど・AI テキスト・AI 音声）', () => {
  const compare = read('src/components/proplus/plan-compare.tsx');
  const m = /PRO_PLUS_FEATURE_ROUTES: Readonly<Record<ProPlusFeatureKey, Href>> = \{([\s\S]*?)\n\};/.exec(compare.replaceAll('\r\n', '\n'));
  ok(m);
  const routes = Object.fromEntries([...m[1].matchAll(/^\s+(\w+): (?:\{ pathname: )?'([^']+)'/gm)].map((x) => [x[1], x[2]]));
  deepEqual(routes, {
    map: '/proplus/map', schedule: '/proplus/schedule', notes: '/proplus/notes', packing: '/proplus/lists', shopping: '/proplus/lists',
    reminders: '/proplus/reminders', attachments: '/proplus/attachments', search: '/proplus/search', aiText: '/proplus/ai-translate', aiVoice: '/proplus/ai-translate',
  });
  for (const r of Object.values(routes)) ok(existsSync(new URL(`src/app${r}.tsx`, root)), r);
});

test('新しい文言に料金・枠の数値を書かない（4言語）', () => {
  const keys = ['proplusCallout.title', 'proplusCallout.body', 'proplusCallout.devNote', 'proplusCallout.button', 'proplusCallout.bodyAllAvailable', 'proplusPlans.hero.bodyNoAi', 'proplusPlans.hero.bodyTextOnly', 'calendar.proPlusSchedule', 'proplusPlans.badge.devMock'];
  for (const [lang, dict] of Object.entries(DICTIONARIES)) {
    for (const k of keys) {
      const v = dict[k];
      ok(typeof v === 'string' && v.length > 0, `${lang} ${k}`);
      ok(!/[¥$€£₩฿]|\d|月額|年額|monthly|annual|per month/i.test(v), `${lang} ${k}: ${v}`);
    }
  }
});

test('機能の並びと鍵：地図・予定・メモなど 6 つ・AI テキスト・AI 音声', () => {
  const t = createTranslator(DICTIONARIES, 'ja');
  const f = proPlusFeatures({ aiGatewayConfigured: false, voiceReady: false }, t);
  deepEqual(f.map((x) => x.label), [t('proplus.feature.map.title'), t('proplus.feature.schedule.title'), t('proplus.notes.title'), t('proplus.lists.packing.title'), t('proplus.lists.shopping.title'), t('proplus.reminders.title'), t('proplus.attachments.title'), t('proplus.search.title'), t('proplus.feature.aiText.title'), t('proplus.feature.aiVoice.title')]);
  deepEqual(f.map((x) => x.key), ['map', 'schedule', ...TOOL_KEYS, 'aiText', 'aiVoice']);
});

test('比較表の AI 翻訳はテキストと音声の弱い方：片方だけ使える時に ○ にしない（4言語の「準備中」）', () => {
  equal(weakerStatus('available', 'available'), 'available');
  equal(weakerStatus('available', 'preparing'), 'preparing');
  equal(weakerStatus('devMock', 'available'), 'devMock');
  equal(weakerStatus('devMock', 'preparing'), 'preparing');
  for (const lang of Object.keys(DICTIONARIES)) {
    const t = createTranslator(DICTIONARIES, lang);
    const f = proPlusFeatures({ aiGatewayConfigured: true, voiceReady: false }, t);
    const row = planComparison({ saves: 10, trips: 1 }, t, weakerStatus(f.at(-2).status, f.at(-1).status)).at(-1);
    equal(row.proPlus, t('proplusPlans.badge.preparing'), lang);
  }
});

test('「開発用の模擬」の条件は AI の中継の選び方（getAiGateway）と同じ：URL が無く DEV_PRO_PLUS_PREVIEW', () => {
  ok(/else if \(DEV_PRO_PLUS_PREVIEW\) cached = createMockGateway\(\);/.test(read('src/lib/ai/ai-gateway-client.ts')));
  ok(/aiGatewayConfigured: RESOLVED_AI_GATEWAY_URL !== null, voiceReady: AI_CONVERSATION_READY, devMockGateway: DEV_PRO_PLUS_PREVIEW/.test(read('src/hooks/use-proplus.ts')));
});

test('Free・Pro の時の Pro+ の案内からプラン画面へ移れる（行き止まりにしない・監査 S1）', () => {
  ok(/access === 'read_only' \|\| access === 'upsell'[\s\S]*?router\.push\('\/pro'\)/.test(read('src/components/proplus/proplus-ui.tsx')));
});

test('戻る：入れ子の Stack の最初の画面だけ独自の戻るボタン。戻り先は履歴があれば直前、無ければ近い下タブ（2026-12-02 実機）', async () => {
  const N = await import('./proplus-nav-core.ts');
  equal(N.isFirstInStack({ routes: [{ key: 'a' }, { key: 'b' }] }, 'a'), true);
  equal(N.isFirstInStack({ routes: [{ key: 'a' }, { key: 'b' }] }, 'b'), false);
  equal(N.isFirstInStack(undefined, 'a'), true);
  equal(N.isFirstInStack({ routes: [] }, 'a'), true);
  equal(N.proPlusExitFallback('schedule'), '/calendar');
  equal(N.proPlusExitFallback('event-edit'), '/calendar');
  equal(N.proPlusExitFallback('map'), '/history');
  equal(N.proPlusExitFallback('place-edit'), '/history');
  // 買い物マップから開く記録の詳細・編集（2026-12-02）も、直接開かれた時は履歴へ
  equal(N.proPlusExitFallback('item-detail'), '/history');
  equal(N.proPlusExitFallback('item-edit'), '/history');
  for (const r of ['index', 'ai-translate', 'plans', 'unknown']) equal(N.proPlusExitFallback(r), '/trip');
  // 戻り先の下タブは実在する
  for (const tab of ['(records)/calendar/index', '(records)/history/index', 'trip']) ok(existsSync(new URL(`src/app/(tabs)/${tab}.tsx`, root)), tab);
  // 画面群の layout は最初の画面にだけ headerLeft を足す（2つ目以降は標準の戻るボタン）・戻るは router.back を先に試す
  const layout = read('src/app/proplus/_layout.tsx');
  ok(/isFirstInStack\(navigation\.getState\(\), route\.key\)\s*\?\s*\{ headerLeft:/.test(layout));
  ok(/if \(router\.canGoBack\(\)\) router\.back\(\);\s*else router\.replace\(internalHref\(proPlusExitFallback\(routeName\)\)\);/.test(read('src/components/proplus/proplus-back-button.tsx')));
});

test('地図で選んだ地点の受け渡し：範囲外・数でない値は使わない', async () => {
  const N = await import('./proplus-nav-core.ts');
  deepEqual(N.parsePickedCoord('35.681200', '139.767100'), { lat: 35.6812, lng: 139.7671 });
  deepEqual(N.parsePickedCoord('-33.8688', '151.2093'), { lat: -33.8688, lng: 151.2093 });
  for (const [a, b] of [[undefined, '1'], ['', '1'], ['91', '0'], ['0', '181'], ['abc', '1'], ['1', 'NaN'], [['1'], '1']]) equal(N.parsePickedCoord(a, b), null, `${a} ${b}`);
  equal(N.coordText(35.68123456), '35.681235');
});

test('普段の画面の Pro+ の入口（カレンダー・履歴・記録の詳細）は、どれも Pro+ の入口の判定の内側（本番は出ない）', () => {
  const cal = read('src/app/(tabs)/(records)/calendar/index.tsx');
  ok(/\{proPlusEntryVisible && \(\s*<ProPlusShortcut[\s\S]*?\/proplus\/schedule[\s\S]*?\/proplus\/event-edit/.test(cal));
  // 予定の追加は Pro+ の時だけ
  ok(/const proPlusCanAdd = useProPlusAccess\(\) === 'full';/.test(cal) && /\.\.\.\(proPlusCanAdd\s*\?/.test(cal));
  const hist = read('src/app/(tabs)/(records)/history/index.tsx');
  ok(/\{proPlusEntryVisible && \(\s*<ProPlusShortcut[\s\S]*?\/proplus\/map/.test(hist));
  const detail = read('src/app/(tabs)/(records)/history/item-detail.tsx');
  ok(/\{proPlusEntryVisible && <RecordPlaceRow /.test(detail));
  // 下タブは増やさない（UX-02 U5 から 5 つ。U7a で 5 つ目は「旅行」。trip-tab-shown.test.mjs）
  const tabs = read('src/app/(tabs)/_layout.tsx');
  equal((tabs.match(/<Tabs\.Screen\b/g) ?? []).length, 5);
});

test('地図の長押し：Pro+ の時だけ受け付け、長押しだけでは保存しない（確認のカード → 場所の追加の画面）', () => {
  const map = read('src/app/proplus/map.tsx');
  ok(/onLongPress=\{editable \? setDraft : undefined\}/.test(map));
  // 期待の変更の理由（H-X25 5-B B3b）：場所の追加の画面へ渡す引数の組み立てを `routeAddParams(route, { lat, lng })` にした（経路で旅行を開いている時だけ `tripId` が足される。
  // 経路が無ければ今まで通り `{ lat, lng }` だけ。実行して確かめるのは b3b-opened-trip-nav.test.mjs の B3b-12）
  ok(/function registerDraft\(\)[\s\S]*?const draftParams = routeAddParams\(route, \{ lat: coordText\(d\.lat\), lng: coordText\(d\.lng\) \}\);\s*router\.push\(\{ pathname: '\/proplus\/place-edit', params: draftParams \}\)/.test(map));
  ok(!/apply\(/.test(map), '地図の画面は保存しない');
  const edit = read('src/app/proplus/place-edit.tsx');
  // 単位3：書けるかは core の `controls.fieldsEditable`（`placeFormControls`）・下書きは core の `applyPlaceDraftPatch` を通す
  ok(/onLongPress=\{controls\.fieldsEditable \? pickOnMap : undefined\}/.test(edit));
  // 地図で選んだ座標の種類は増やさない（'manual'）。座標と種類は core の `pickedCoordPatch` が組む
  ok(/function pickOnMap[\s\S]*?set\(pickedCoordPatch\(c\)\)/.test(edit));
  ok(/export function pickedCoordPatch[\s\S]*?coordSource: 'manual'/.test(read('src/lib/proplus/places-screen-core.ts')));
  ok(/export type CoordSource = 'device_gps' \| 'manual';/.test(read('src/lib/proplus/places-core.ts')));
});

test('買い物マップの場所のカード（2026-12-02）：場所の段は場所の画面、記録の段は Pro+ の中の記録の詳細（履歴の URL へ行かない）', () => {
  const map = read('src/app/proplus/map.tsx');
  // 今までの入口：場所の名前の段を押すと場所の画面（名前・メモ・位置・記録の紐付け）
  ok(/router\.push\(\{ pathname: '\/proplus\/place-edit', params: \{ id: place\.id \} \}\)/.test(map));
  // 記録の行は Pro+ の Stack の詳細（戻ると地図）。下タブの Stack の URL は使わない
  ok(map.includes("router.push({ pathname: '/proplus/item-detail', params: { id: String(record.id) } })"));
  ok(!map.includes("'/history/item-detail'"));
  // 押す所ごとに文言で分ける
  ok(map.includes("t(viewOnly ? 'proplus.map.card.view' : 'proplus.map.card.edit')") && map.includes("t('proplus.map.card.viewRecord')"));
  // カテゴリーは既知の値の時だけ（「未分類」を名前にしない）
  ok(map.includes('recordNameSource(record.memo, normalizeCategoryId(record.category))'));
  // ピンの色と一覧は同じ要約から
  ok(/summarizePlaceRecords\(p\.id, data\.links, byId\)/.test(map) && /kind: s \? pinKindForSummary\(s\) : 'place'/.test(map));
  // 選択中：ピンを押す・選択が外れる
  ok(map.includes('onSelect={selectFromMap}') && map.includes('onDeselect={deselectFromMap}'));
  const canvas = read('src/components/proplus/map-canvas.native.tsx');
  ok(/opacity=\{selectedId != null && p\.id !== selectedId \? 0\.45 : 1\}/.test(canvas), '選択中はどの種類のピンでも分かる');
  ok(!/p\.id === selectedId \? '#0A766E'/.test(canvas));
  // Pro+ の Stack に詳細・編集（履歴と同じ画面の再export）
  ok(/export \{ default \} from '\.\.\/\(tabs\)\/\(records\)\/history\/item-detail';/.test(read('src/app/proplus/item-detail.tsx')));
  ok(/export \{ default \} from '\.\.\/\(tabs\)\/\(records\)\/history\/item-edit';/.test(read('src/app/proplus/item-edit.tsx')));
  const layout = read('src/app/proplus/_layout.tsx');
  ok(layout.includes(`<Stack.Screen name="item-detail" options={{ title: t('itemDetail.title') }} />`));
  ok(/<Stack\.Screen name="item-edit" options=\{\{ title: t\('common\.edit'\)/.test(layout));
});

test('入力欄（FormInput）：1行の欄は lineHeight を当てない（iOS の日本語の変換確定直後に文字が下へずれる・2026-12-02）', () => {
  const src = read('src/components/ui/FormInput.tsx');
  const input = /  input: \{([^}]*)\}/.exec(src);
  ok(input, 'input のスタイル');
  ok(!/lineHeight/.test(input[1]) && !/\.\.\.typography\.bodyLg/.test(input[1]), '1行の欄に lineHeight が無い');
  ok(/inputMultiline: \{\s*lineHeight: typography\.bodyLg\.lineHeight/.test(src), '複数行の欄は今までどおり');
  ok(src.includes('style={[styles.input, multiline && styles.inputMultiline,'));
  ok(src.includes('multiline={multiline}'), 'multiline は TextInput へそのまま渡す');
});
