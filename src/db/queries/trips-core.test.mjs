/**
 * W-05：旅行の行を書き換える規則の純粋な部分（`trips-core.ts`）と、Web・ネイティブの配線。
 * Web の localStorage の書き換えは `use-trips.ts` の中の純粋な関数（`applyTripFieldsToRows`・`changeTripHomeInRows`）に集めてあり、
 * ここで本物の関数を実行する。React のフック本体は node で動かせないので、配線はソースの静的な検査で確かめる。
 */
import { deepEqual, equal, ok, throws } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';

globalThis.__DEV__ = false;
register('../../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const TC = await import('./trips-core.ts');
const { CURRENCY_CODES } = await import('../../constants/currencies.ts');

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const strip = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/.*$/gm, '');

const trip = (over = {}) => ({
  id: 1, name: 't', base_currency: 'USD', target_currency: 'JPY', manual_rate: 150, budget_jpy: 100,
  started_at: null, ended_at: null, is_active: 1, created_at: 'c', updated_at: 'u', archived_at: null, ...over,
});

test('assertUpdatableTripFields：許可リストの列は通し、それ以外は1つでも投げる（v8 の列・target_currency・id などを入れない）', () => {
  deepEqual(TC.assertUpdatableTripFields({ name: 'a', manual_rate: 1 }), ['name', 'manual_rate']);
  deepEqual(TC.assertUpdatableTripFields({}), []);
  for (const k of ['target_currency', 'rate_mode', 'auto_rate', 'auto_rate_local', 'auto_rate_home', 'auto_rate_date', 'auto_rate_provider', 'auto_rate_fetched_at', 'id', 'created_at', 'archived_at', 'toString', '__proto__x']) {
    throws(() => TC.assertUpdatableTripFields({ [k]: 1 }), /not updatable/, k);
    throws(() => TC.assertUpdatableTripFields({ name: 'a', [k]: 1 }), /not updatable/, `name+${k}`);
  }
});

test('assertNewTripHome：33通貨は通し、表に無い値は投げる', () => {
  for (const code of CURRENCY_CODES) equal(TC.assertNewTripHome(code), code);
  for (const bad of ['usd', 'XXX', '', null, undefined, 5, 'toString']) throws(() => TC.assertNewTripHome(bad), /not a supported currency/, String(bad));
});

test('Web の editTrip：許可リストの列だけを写し、updated_at を付ける。許可リストに無い列は投げて何も変えない（target_currency を黙って書き換えない）', () => {
  const rows = [trip(), trip({ id: 2, name: 'other' })];
  const snapshot = JSON.stringify(rows);
  const out = TC.applyTripFieldsToRows(rows, 1, { name: 'new', manual_rate: 160, started_at: '2026-01-01' }, 'NOW');
  deepEqual(out[0], trip({ name: 'new', manual_rate: 160, started_at: '2026-01-01', updated_at: 'NOW' }));
  deepEqual(out[1], rows[1]);
  for (const k of ['target_currency', 'rate_mode', 'auto_rate', 'id', 'archived_at']) {
    throws(() => TC.applyTripFieldsToRows(rows, 1, { name: 'x', [k]: 'USD' }, 'NOW'), /not updatable/, k);
  }
  equal(JSON.stringify(rows), snapshot, '入力の配列は変えない');
  // 今の呼び出し元の列の組（trip-create の期間・trip-edit の6列・rate-setup のレート）は通る
  TC.applyTripFieldsToRows(rows, 1, { started_at: 'a', ended_at: null }, 'NOW');
  TC.applyTripFieldsToRows(rows, 1, { name: 'a', budget_jpy: 1, base_currency: 'KRW', manual_rate: 1, started_at: null, ended_at: null }, 'NOW');
  TC.applyTripFieldsToRows(rows, 1, { manual_rate: 2 }, 'NOW');
});

test('Web の C2：記録が0件の旅行だけ基準通貨・レート・予算が変わる。記録が1件でもあれば・記録が読めなければ・旅行が無ければ何も変えない', () => {
  const trips = [trip(), trip({ id: 2, name: 'other' })];
  const values = { target_currency: 'KRW', manual_rate: 0.11, budget_jpy: 9 };
  let r = TC.changeTripHomeInRows(trips, [], 1, values, 'NOW');
  equal(r.changed, true);
  deepEqual(r.trips[0], trip({ target_currency: 'KRW', manual_rate: 0.11, budget_jpy: 9, updated_at: 'NOW' }));
  deepEqual(r.trips[1], trips[1], '他の旅行は不変');
  // 別の旅行の記録は数えない
  equal(TC.changeTripHomeInRows(trips, [{ trip_id: 2 }, { trip_id: null }], 1, values, 'NOW').changed, true);
  // その旅行の記録が1件でもあれば不変
  r = TC.changeTripHomeInRows(trips, [{ trip_id: 2 }, { trip_id: 1 }], 1, values, 'NOW');
  equal(r.changed, false);
  deepEqual(r.trips, trips);
  // 記録が読めない（null）なら不変
  r = TC.changeTripHomeInRows(trips, null, 1, values, 'NOW');
  equal(r.changed, false);
  deepEqual(r.trips, trips);
  equal(TC.changeTripHomeInRows(trips, [], 99, values, 'NOW').changed, false);
  throws(() => TC.changeTripHomeInRows(trips, [], 1, { target_currency: 'XXX', manual_rate: 1, budget_jpy: 0 }, 'NOW'), /invalid values/);
});

test('B3 Web：既存の利用者の判定（hasAnyTripDataFromWeb）。旅行・記録のどちらかがあれば既存。記録の保存先が読めない時（取り出しで投げる・壊れた JSON）も既存とみなす', () => {
  const never = () => { throw new Error('旅行があるので記録は読まない'); };
  equal(TC.hasAnyTripDataFromWeb(1, never), true, '旅行だけ（アーカイブ済みを含む行数）');
  equal(TC.hasAnyTripDataFromWeb(0, () => '[{"trip_id":null}]'), true, '旅行なしで記録だけ');
  equal(TC.hasAnyTripDataFromWeb(0, () => '[]'), false, '何も無い新しい利用者');
  equal(TC.hasAnyTripDataFromWeb(0, () => null), false);
  equal(TC.hasAnyTripDataFromWeb(0, () => ''), false);
  equal(TC.hasAnyTripDataFromWeb(0, () => '{bad'), true, '壊れた JSON は既存とみなす');
  equal(TC.hasAnyTripDataFromWeb(0, () => '{"a":1}'), true, '配列でない値も既存とみなす');
  equal(TC.hasAnyTripDataFromWeb(0, () => { throw new Error('SecurityError'); }), true, '取り出しで投げる（保存先が使えない）時は既存とみなす');
});

test('Web：記録の読み込み（readHistoryRowsForCount）。空は0件・壊れた JSON や配列でない値は null（記録があるかもしれないので変えない）', () => {
  deepEqual(TC.readHistoryRowsForCount(null), []);
  deepEqual(TC.readHistoryRowsForCount(''), []);
  deepEqual(TC.readHistoryRowsForCount('[]'), []);
  deepEqual(TC.readHistoryRowsForCount('[{"trip_id":3},{"trip_id":null},{},null]'), [{ trip_id: 3 }, { trip_id: null }, { trip_id: null }, { trip_id: null }]);
  equal(TC.readHistoryRowsForCount('{bad'), null);
  equal(TC.readHistoryRowsForCount('{"a":1}'), null);
  equal(TC.readHistoryRowsForCount('"x"'), null);
});

test('SF4：checkHomeUnchanged は表に無い値を JPY と読んで比べる。実際に違う時・旅行が読めない時は止め、assertHomeUnchanged が専用のエラーを投げる', () => {
  equal(TC.checkHomeUnchanged('JPY', 'JPY'), 'ok');
  equal(TC.checkHomeUnchanged('JPY', 'XXX'), 'ok');
  equal(TC.checkHomeUnchanged('XXX', 'JPY'), 'ok');
  equal(TC.checkHomeUnchanged('JPY', 'USD'), 'changed');
  equal(TC.checkHomeUnchanged('USD', 'JPY'), 'changed');
  equal(TC.checkHomeUnchanged('USD', null), 'missing');
  equal(TC.checkHomeUnchanged('USD', undefined), 'missing');
  TC.assertHomeUnchanged('KRW', 'KRW');
  for (const [exp, act, reason] of [['JPY', 'USD', 'changed'], ['JPY', null, 'missing']]) {
    try {
      TC.assertHomeUnchanged(exp, act);
      ok(false, 'throw されなかった');
    } catch (e) {
      ok(e instanceof TC.TripHomeCurrencyChangedError);
      equal(e.code, 'trip_home_changed');
      equal(e.reason, reason);
    }
  }
});

test('配線（C4）：作成の4経路すべてが基準通貨を書く。ネイティブは insertTrip に target_currency を渡し、Web は直書きの JPY をやめて検査した値を書く', () => {
  const native = strip(read('../../hooks/use-trips.native.ts'));
  equal((native.match(/insertTrip\(db, \{/g) ?? []).length, 2);
  equal((native.match(/target_currency: targetCurrency,/g) ?? []).length, 2, 'createTrip・endCurrentAndCreateTrip');
  ok(!/target_currency: home/.test(native), 'ネイティブが検査していない home を書いている（undefined が黙って JPY になる）');
  equal((native.match(/home: CurrencyCode,/g) ?? []).length, 2);
  const web = strip(read('../../hooks/use-trips.ts'));
  ok(!/target_currency: 'JPY'/.test(web.replace("target_currency: t.target_currency ?? 'JPY'", '')), 'Web の作成に JPY の直書きが残っている');
  equal((web.match(/target_currency: targetCurrency,/g) ?? []).length, 2, 'Web の createTrip・endCurrentAndCreateTrip');
  equal((web.match(/assertNewTripHome\(home\)/g) ?? []).length, 2);
  ok(/hasAnyTripDataFromWeb\(loadAll\(\)\.length,/.test(web), 'Web の hasAnyTripData が判定の関数を通る（読めない時の catch を画面側に持たない）');

  // B1：基準通貨の検査は両関数の先頭（「全旅行を非アクティブ化」・transaction・DB の読み書きより前）。
  // 後ろにあると、表に無い値で投げた時に「使用中の旅行が無い状態」が残る
  for (const name of ['createTrip', 'endCurrentAndCreateTrip']) {
    const start = native.indexOf(`async function ${name}(`);
    ok(start >= 0, name);
    const body = native.slice(start, native.indexOf('\n  }', start));
    const assertAt = body.indexOf('assertNewTripHome(home)');
    ok(assertAt >= 0, `${name} が assertNewTripHome(home) を呼ばない`);
    for (const effect of ['getActiveTrips(', 'withTransactionAsync(', 'runAsync(', 'insertTrip(']) {
      const at = body.indexOf(effect);
      ok(at < 0 || assertAt < at, `${name}：${effect} より前に assertNewTripHome(home) が要る`);
    }
  }
  equal((web.match(/home: CurrencyCode,/g) ?? []).length, 2);
  // 画面（旅行の作成）が両方の経路へ同じ基準通貨を渡す
  const screen = strip(read('../../app/trip-create.tsx'));
  ok(screen.includes('endCurrentAndCreateTrip(nm, bud, cur, r, home, null, colorToSave)'));
  ok(screen.includes('await createTrip(nm, bud, cur, r, home, null, colorToSave)'));
  // 呼び出し元は trip-create だけ（他に旅行を作る経路が無い）
  for (const rel of ['../../app/rate-setup.tsx', '../../app/trip-edit.tsx']) {
    ok(!/createTrip|endCurrentAndCreateTrip/.test(read(rel)), rel);
  }
});

test('配線（許可リスト）：ネイティブは updateTrip の許可リスト、Web の editTrip は applyTripFieldsToRows を通る（{ ...t, ...fields } を残さない）', () => {
  const q = strip(read('./trips.ts'));
  ok(q.includes('assertUpdatableTripFields(trip)'));
  ok(!/Object\.keys\(trip\)/.test(q), '許可リストを通さずに列名を作っている');
  const web = strip(read('../../hooks/use-trips.ts'));
  // W-08：Web の editTrip は（`trip-write-flow.ts` の流れの中で）自動の行の拒否つきの editTripInRows を通り、その中で（拒否しなかった時に）許可リストの applyTripFieldsToRows を通る
  ok(strip(read('./trip-write-flow.ts')).includes('editTripInRows(io.load(), id, fields, io.now())'));
  ok(web.includes('editTrip: tripOps.editTrip,'));
  ok(!/\.\.\.fields/.test(web), 'Web の editTrip が列を検査せずに写している');
  const auto = strip(read('./trip-auto-rate.ts'));
  ok(auto.includes('assertUpdatableTripFields(fields)') && auto.includes('applyTripFieldsToRows(rows, id, fields, now)'));
  ok(!/\.\.\.fields/.test(auto), 'editTripInRows が列を検査せずに写している');
});

test('配線（SF4）：addEntry は INSERT の直前に基準通貨を読み直す（ネイティブ・Web とも、保存の関数より前）。画面の既存の呼び出しは引数を変えずに通る', () => {
  const native = strip(read('../../hooks/use-history.ts')) + strip(read('./history-save-flow.ts')); // 組み立ては history-save-flow.ts（hook は結ぶだけ）
  // 流れ（件数 → 読み直し → INSERT）と拒否の規則は use-history-core.ts の runSaveEntryFlow（use-history-core.test.mjs が本物の DB で確かめる）。
  // ここではフックがそれを通ることと、core の中の順序だけを見る
  ok(native.includes('runSaveEntryFlow('));
  ok(native.includes('expectedHome?: string'));
  ok(native.includes('{ expectedHome: input.expectedHome, activeTripHome: activeTrip.target_currency'), '省略時は使用中の旅行（画面が換算に使った行）の基準通貨');
  const core = strip(read('../../hooks/use-history-core.ts'));
  const iCheck = core.indexOf('checkHomeUnchanged(input.expectedHome ?? input.activeTripHome');
  const iInsert = core.indexOf('await deps.insert()');
  ok(iCheck > 0 && iInsert > iCheck, 'core：読み直しが INSERT の前にある');
  ok(core.includes('throw new TripHomeCurrencyChangedError(verdict)'));
  const web = strip(read('../../hooks/use-history.web.ts'));
  ok(web.includes('runSaveEntryFlow(') && web.includes('persistAll([entry, ...loadAll()])'), 'Web：保存は流れの insert の中');
  // 4つの値の並びと既存の引数は変えない（末尾に省略可能な引数を足しただけ）
  ok(/addEntry\(\s*currency: CurrencyCode,\s*foreignAmount: number,\s*jpyAmount: number,\s*rateUsed: number,\s*memo\?: string,\s*imageUri\?: string,\s*isPurchased\?: boolean,\s*category\?: string \| null,\s*expectedHome\?: string,/.test(native));
});

test('配線（C2）：基準通貨を変える関数は両方のフックが持ち、呼ぶ画面は旅行の編集だけ（GX-06 の C2 の画面を出した・2026-12-27）', () => {
  ok(read('../../app/trip-edit.tsx').includes('changeTripHomeCurrency(id, {'));
  // 本体は trip-write-flow.ts（DB 版・Web 版）にあり、両方のフックがそれを返す
  equal((strip(read('./trip-write-flow.ts')).match(/async function changeTripHomeCurrency\(/g) ?? []).length, 2);
  ok(strip(read('../../hooks/use-trips.native.ts')).includes('changeTripHomeCurrency: tripOps.changeTripHomeCurrency,'));
  ok(strip(read('../../hooks/use-trips.ts')).includes('changeTripHomeCurrency: tripOps.changeTripHomeCurrency,'));
  for (const rel of ['../../app/trip-create.tsx', '../../app/rate-setup.tsx', '../../app/settings.tsx', '../../app/(tabs)/trip.tsx', '../../components/domain/CurrentTripCard.tsx', '../../components/domain/ActiveTripSwitchSheets.tsx', '../../hooks/use-active-trip-switch.ts', '../../app/trip-list.tsx']) {
    ok(!/changeTripHomeCurrency/.test(read(rel)), `${rel} が基準通貨の変更を呼んでいる`);
  }
});
