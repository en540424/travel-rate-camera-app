/** H-X72：金額の列の最小の幅が、大きな文字でもカードの中の幅を超えない */
import { ok, equal } from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';

import { AMOUNT_BOXES, cardInnerWidth, shrinkFloorWidth } from './text-fit.ts';

const SCALES = [1.0, 1.353, 1.786, 2.143, 2.643, 3.12];
const WIDTHS = [320, 375, 393, 430];
const AMOUNTS = ['¥1,234,567', '¥12,345,678', '¥123,456,789'];
// [箱, 画面のファイル, 金額の字の大きさ]
const SITES = [
  ['historySummary', 'app/(tabs)/(records)/history/index.tsx', 33],
  ['itemDetailHero', 'app/(tabs)/(records)/history/item-detail.tsx', 38],
  ['tripListActive', 'app/trip-list.tsx', 30],
];

test('金額（7〜9 桁）と 13 言語の「未設定」の枠は、カードの中の幅を超えない', () => {
  const dict = new URL('../i18n/dict/', import.meta.url);
  const unset = readdirSync(dict).filter((f) => f.endsWith('.ts') && f !== 'index.ts')
    .map((f) => /'trip\.budgetUnset':\s*(['"`])(.*?)\1/.exec(readFileSync(new URL(f, dict), 'utf8'))?.[2]);
  equal(unset.length, 13);
  ok(unset.every((s) => typeof s === 'string' && s.length > 0));
  for (const [box, , fontSize] of SITES) {
    for (const width of WIDTHS) {
      const inner = cardInnerWidth(width, ...AMOUNT_BOXES[box]);
      ok(inner > 0 && inner < width);
      for (const scale of SCALES) {
        for (const text of [...AMOUNTS, ...unset]) {
          const w = shrinkFloorWidth(text, fontSize, scale, inner);
          ok(w <= inner, `${box} ${width} ${scale} ${text}: ${w} > ${inner}`);
        }
      }
    }
  }
});

test('入る時の見積もりは頭打ちの前と同じ', () => {
  equal(shrinkFloorWidth('¥1,234,567', 30, 1, 333), 108);
});

test('使う 3 か所は、その画面の箱の中の幅を渡し、字の大きさは画面の指定と同じ', () => {
  for (const [box, path, fontSize] of SITES) {
    const src = readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
    ok(src.includes(`fontScale, cardInnerWidth(width, ...AMOUNT_BOXES.${box}))`), path);
    const style = box === 'itemDetailHero' ? 'heroJpy' : 'budgetValue';
    ok(new RegExp(`  ${style}: \\{[^}]*fontSize: ${fontSize}\\b`).test(src), `${path} ${style}`);
  }
});
