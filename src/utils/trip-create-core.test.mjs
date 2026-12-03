/**
 * 旅行の作成画面の判定（`trip-create-core.ts`）：国内（現地通貨＝基準通貨）の判定と、作成のボタンを押せる条件の全組。
 * 画面の挙動は変えていない：基準通貨が円の旅行では、国内の判定は今の `currency === 'JPY'` と同じ値。
 */
import { equal } from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const { isDomesticNewTrip, canCreateTrip } = await import('./trip-create-core.ts');
const { CURRENCY_CODES } = await import('../constants/currencies.ts');

test('isDomesticNewTrip：現地通貨＝基準通貨の時だけ国内。基準通貨が未選択（null）の間は国内にしない', () => {
  for (const currency of CURRENCY_CODES) {
    for (const home of CURRENCY_CODES) equal(isDomesticNewTrip(currency, home), currency === home, `${currency}/${home}`);
    equal(isDomesticNewTrip(currency, null), false, `${currency}/null`);
  }
});

test('isDomesticNewTrip：基準通貨が円の旅行は今の `currency === JPY` と同じ値（今の利用者の挙動）。円以外の基準通貨では円が国内にならない', () => {
  for (const currency of CURRENCY_CODES) equal(isDomesticNewTrip(currency, 'JPY'), currency === 'JPY', currency);
  // 基準通貨が USD の旅行：JPY は国内ではない（`currency === 'JPY'` に戻す変異で落ちる）・USD が国内
  equal(isDomesticNewTrip('JPY', 'USD'), false);
  equal(isDomesticNewTrip('USD', 'USD'), true);
  // 基準通貨が未選択の時、JPY を国内にしない
  equal(isDomesticNewTrip('JPY', null), false);
});

const OK = { loaded: true, home: 'JPY', name: '台湾', domestic: false, rateNum: 4.7, budgetOk: true };

test('canCreateTrip：全部そろえば押せる（外貨はレートが必要・国内はレート不要）', () => {
  equal(canCreateTrip(OK), true);
  equal(canCreateTrip({ ...OK, domestic: true, rateNum: NaN }), true);
  equal(canCreateTrip({ ...OK, rateNum: 0.0001 }), true);
});

test('canCreateTrip：読み込み前・基準通貨が未選択・旅行名が空・外貨でレートが無い／0以下／読めない・予算が読めない、のどれかなら押せない', () => {
  equal(canCreateTrip({ ...OK, loaded: false }), false, '読み込み前');
  equal(canCreateTrip({ ...OK, home: null }), false, '基準通貨が未選択（外貨・レートあり）');
  equal(canCreateTrip({ ...OK, home: null, domestic: true, rateNum: NaN }), false, '基準通貨が未選択（国内の形）');
  for (const name of ['', '  ', '\t\n']) equal(canCreateTrip({ ...OK, name }), false, JSON.stringify(name));
  for (const rateNum of [NaN, 0, -1]) equal(canCreateTrip({ ...OK, rateNum }), false, `rate ${rateNum}`);
  equal(canCreateTrip({ ...OK, budgetOk: false }), false, '予算が読めない');
  equal(canCreateTrip({ ...OK, domestic: true, budgetOk: false }), false, '国内でも予算が読めない');
  // 全組（2^5）：押せるのは「読み込み済み・基準通貨あり・名前あり・（国内か rate>0）・予算 OK」の時だけ
  for (const loaded of [true, false])
    for (const home of ['JPY', null])
      for (const name of ['x', ''])
        for (const domestic of [true, false])
          for (const budgetOk of [true, false]) {
            const expected = loaded && home != null && name !== '' && budgetOk;
            equal(canCreateTrip({ loaded, home, name, domestic, rateNum: domestic ? NaN : 1, budgetOk }), expected, JSON.stringify({ loaded, home, name, domestic, budgetOk }));
          }
});
