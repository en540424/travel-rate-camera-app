/**
 * 旅行の作成・編集で通貨を切り替えた時のレートの入力欄（`utils/trip-rate-input-core.ts`・2026-12-02 実機の不具合）。
 *   実機：旅行の編集で USD（162）→ KRW にすると「1 KRW = 162円」が残った。
 *   1. 切り替え先の通貨で、この画面でまだ入れていなければ空欄（入力例を出す）。前の通貨の数値を残さない
 *   2. 前に入れた通貨へ戻すと、その通貨で入れた文字列に戻る（編集では保存済みのレートを最初から覚えている）
 *   3. 国内（JPY）を経由しても、外貨の入力は混ざらない。未入力のまま切り替えても値を作らない
 *   4. 純粋関数で、渡した覚えの表（drafts）を書き換えない
 */
import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';

import { initialRateDrafts, rateTextOnCurrencyChange } from './trip-rate-input-core.ts';

function walk(start, startText, drafts, steps) {
  let currency = start;
  let text = startText;
  const seen = [];
  for (const step of steps) {
    if (step.type === 'type') {
      text = step.text;
    } else {
      const r = rateTextOnCurrencyChange({ drafts, from: currency, to: step.to, currentText: text });
      drafts = r.drafts;
      currency = step.to;
      text = r.text;
      seen.push([currency, text]);
    }
  }
  return seen;
}

test('実機の再現：編集で USD 162 → KRW は空欄（162 を残さない）、USD へ戻すと 162', () => {
  const drafts = initialRateDrafts('USD', '162');
  const seen = walk('USD', '162', drafts, [{ to: 'KRW' }, { to: 'TWD' }, { to: 'USD' }]);
  deepEqual(seen, [['KRW', ''], ['TWD', ''], ['USD', '162']]);
});

test('新しい通貨で入れた値は、その通貨へ戻った時だけ出る', () => {
  const seen = walk('USD', '162', initialRateDrafts('USD', '162'), [
    { to: 'KRW' },
    { type: 'type', text: '0.11' },
    { to: 'EUR' },
    { type: 'type', text: '175' },
    { to: 'KRW' },
    { to: 'EUR' },
    { to: 'USD' },
  ]);
  deepEqual(seen, [['KRW', ''], ['EUR', ''], ['KRW', '0.11'], ['EUR', '175'], ['USD', '162']]);
});

test('作成：最初は何も覚えていない。JPY（国内）を経由しても外貨の値は混ざらない', () => {
  const seen = walk('USD', '', {}, [
    { type: 'type', text: '150' },
    { to: 'JPY' },
    { to: 'THB' },
    { to: 'USD' },
  ]);
  deepEqual(seen, [['JPY', ''], ['THB', ''], ['USD', '150']]);
});

test('未入力のまま切り替えても値を作らない・同じ通貨は何も変えない', () => {
  const seen = walk('GBP', '', {}, [{ to: 'KRW' }, { to: 'GBP' }]);
  deepEqual(seen, [['KRW', ''], ['GBP', '']]);
  const same = rateTextOnCurrencyChange({ drafts: { USD: '1' }, from: 'USD', to: 'USD', currentText: '162' });
  deepEqual(same, { drafts: { USD: '1' }, text: '162' });
});

test('編集の最初の覚え：保存済みのレートが無い（国内・0）時は覚えない', () => {
  deepEqual(initialRateDrafts('USD', '162'), { USD: '162' });
  deepEqual(initialRateDrafts('JPY', ''), {});
});

test('渡した覚えの表を書き換えない', () => {
  const drafts = Object.freeze({ USD: '162' });
  const r = rateTextOnCurrencyChange({ drafts, from: 'USD', to: 'KRW', currentText: '160' });
  deepEqual(drafts, { USD: '162' });
  deepEqual(r.drafts, { USD: '160' });
  equal(r.text, '');
});
