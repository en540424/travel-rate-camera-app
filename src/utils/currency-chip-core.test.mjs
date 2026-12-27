/**
 * H-GX11（2026-12-01 Human 決定B＝A 案）：ホームの通貨チップ。
 *   - 旅行中は押しても通貨を回さず、旅行の設定（trip-edit）へ案内する（旅行の通貨・全体の設定・保存済みの記録を変えない）
 *   - 旅行なし（Web のホームだけ）は通貨の選択の画面（currency-select・検索つき）を開く（W-03：通貨が33になり、順に回す形は使えない）
 *   - ネイティブ・Web の両方が同じ関数を使い、チップのハンドラが保存・旅行・レートの書き込みを呼ばない
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';

register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const { currencyChipAction } = await import('./currency-chip-core.ts');
const { FOREIGN_CURRENCY_CODES } = await import('../constants/currencies.ts');
const { DICTIONARIES } = await import('../i18n/dict/index.ts');

test('旅行中：どの全体の設定・どの旅行 ID でも trip-edit へ案内する（通貨を回さない）', () => {
  for (const id of [1, 2, 42, 0]) {
    for (const sel of [...FOREIGN_CURRENCY_CODES, 'JPY', 'XYZ']) {
      deepEqual(currencyChipAction(id), { kind: 'openTripSettings', tripId: id });
      // 余分な引数（以前の全体の設定・外貨の一覧）を渡しても動きは同じ
      deepEqual(currencyChipAction(id, sel, FOREIGN_CURRENCY_CODES), { kind: 'openTripSettings', tripId: id });
    }
  }
});

test('旅行なし：通貨の選択の画面を開く（32の外貨を順に回さない・通貨は書き換えない）', () => {
  equal(FOREIGN_CURRENCY_CODES.length, 32);
  for (const tripId of [null, undefined]) {
    deepEqual(currencyChipAction(tripId), { kind: 'openCurrencySelect' });
    for (const sel of [...FOREIGN_CURRENCY_CODES, 'JPY', 'XYZ']) {
      deepEqual(currencyChipAction(tripId, sel, FOREIGN_CURRENCY_CODES), { kind: 'openCurrencySelect' });
    }
  }
});

function handlerOf(src) {
  const start = src.indexOf('function handleCurrencyChip()');
  ok(start > 0, 'handleCurrencyChip がある');
  return src.slice(start, src.indexOf('\n  }\n', start) > 0 ? src.indexOf('\n  }\n', start) : src.indexOf('\n  }\r\n', start));
}

for (const file of ['index.tsx', 'index.web.tsx']) {
  test(`配線（${file}）：チップは currencyChipAction を通し、旅行中は trip-edit へ・旅行なしは currency-select へ。通貨の書き込みはここでしない`, () => {
    const src = readFileSync(new URL(`../app/(tabs)/${file}`, import.meta.url), 'utf8');
    ok(!src.includes('function cycleCurrency'), '以前の cycleCurrency を残さない');
    ok(src.includes('onPress={handleCurrencyChip}'));
    const h = handlerOf(src);
    ok(h.includes('currencyChipAction(activeTrip?.id)'));
    ok(h.includes("router.push({ pathname: '/trip-edit', params: { id: String(action.tripId) } })"));
    // 2つの分岐はどちらも画面の移動だけ（分岐の中身を完全一致で固定）。W-03：旅行なしは currency-select を開く。選んだ通貨は
    // 選択の画面が全体の設定へ書く（このハンドラは何も書かない）
    const body = h.replace(/\s+/g, ' ');
    ok(
      body.includes("if (action.kind === 'openTripSettings') { router.push({ pathname: '/trip-edit', params: { id: String(action.tripId) } }); } else { router.push('/currency-select'); }"),
      `${file} の分岐`,
    );
    equal((h.match(/\b[a-z]\w*\(/g) ?? []).filter((c) => !['handleCurrencyChip(', 'currencyChipAction(', 'push(', 'String('].includes(c)).join(','), '', `${file} のハンドラが呼ぶ関数`);
    equal((h.match(/setSelectedCurrency\(/g) ?? []).length, 0);
    // 旅行・記録・レート・全体の設定を書き換える関数を呼ばない（呼ぶのは画面の移動だけ）
    for (const w of ['editTrip', 'switchTrip', 'addEntry', 'saveRate', 'updateTrip', 'setActiveTrip', 'base_currency', 'target_currency', 'setSelectedCurrency']) {
      ok(!h.includes(w), `${file} のハンドラが ${w} に触れない`);
    }
    ok(src.includes("accessibilityHint={") && src.includes("t('home.rateChip.openTripSettingsHint')"));
  });
}

test('trip-edit が基準通貨（target_currency）を書くのは C2 の関数の呼び出し 1 か所だけ（GX-06 の C2 の画面を出した・2026-12-27。旅行の更新には渡さない）', () => {
  const src = readFileSync(new URL('../app/trip-edit.tsx', import.meta.url), 'utf8');
  const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  equal((code.match(/target_currency\s*:/g) ?? []).length, 1);
  ok(/changeTripHomeCurrency\(id, \{ target_currency: homeCurrency,/.test(code));
});

test('案内の文は13言語にある（旅行・通貨・レートの訳語は用語の対応表どおり）', () => {
  const k = 'home.rateChip.openTripSettingsHint';
  equal(DICTIONARIES.ja[k], '旅行を編集する画面を開きます（通貨・レートなど）');
  // 移動先の画面の名前（trip.action.edit）を含め、「レート設定」画面・全体の設定と混同させない（ui-reviewer N3）
  for (const lang of ['en', 'ko', 'zh-Hant']) ok(DICTIONARIES[lang][k].includes(DICTIONARIES[lang]['trip.action.edit']), `${lang} は画面の名前を含む`);
  // GX-17 で足した言語のうち、名前をそのまま含むもの。de・vi・id・it・pt は文の中で画面の名前を言い換えている
  // （de「Reise bearbeiten」と「Bearbeiten」・it「la modifica del viaggio」と「Modifica viaggio」・pt「a edição da viagem」と「Editar viagem」など）ので
  // ここでは見ない（訳の確認 H-GX07 で直す・今回の仕事の対象外）
  for (const lang of ['zh-Hans', 'th', 'es', 'fr']) ok(DICTIONARIES[lang][k].includes(DICTIONARIES[lang]['trip.action.edit']), `${lang} は画面の名前を含む`);
  ok(/currenc/i.test(DICTIONARIES.en[k]) && /rate/i.test(DICTIONARIES.en[k]));
  ok(DICTIONARIES.ko[k].includes('통화') && DICTIONARIES.ko[k].includes('환율'));
  ok(DICTIONARIES['zh-Hant'][k].includes('幣別') && DICTIONARIES['zh-Hant'][k].includes('匯率'));
});
