/**
 * 旅行の作成画面（trip-create.tsx）の W-05 の指摘 B7・B8 の配線（画面本体は React なので静的に確かめる）。
 * - B7：既定の基準通貨の読み込みに期限（`loadDefaultHomeWithDeadline`）。期限・失敗は「選んでください」の状態（候補なし）
 * - B8：基準通貨が未選択の時は予算の記号を出さない。予算の入力例は基準通貨が円の時だけ「60000」
 */
import { equal, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const src = readFileSync(new URL('../app/trip-create.tsx', import.meta.url), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/^\s*\/\/.*$/gm, '')
  .replace(/\s\/\/.*$/gm, '');

test('B7：読み込みは期限つきの関数を通り、直接 loadDefaultHome を待たない。失敗は候補なし', () => {
  ok(/loadDefaultHomeWithDeadline\(\(\) => loadDefaultHome\(hasAnyTripData\)\)/.test(src));
  equal((src.match(/loadDefaultHome\(/g) ?? []).length, 1, 'loadDefaultHome を期限なしで呼んでいる');
  ok(/\.catch\(\(\) => \{\s*if \(alive\) setHomeState\(\{ home: null, source: 'none', loaded: true \}\);/.test(src));
  // 候補なし（none）・読めなかった（unreadable）は選ぶ行を出す
  ok(/shouldShowHomeChooser\(homeState\.source\)/.test(src));
});

test('B8：予算の記号は基準通貨が未選択なら出さない（円に落とさない）。入力例は円の時だけ 60000、円以外・未選択は空', () => {
  ok(/\{home != null \? homeSymbol\(home\) : ''\}/.test(src));
  ok(!/homeSymbol\(home \?\? 'JPY'\)/.test(src), '未選択でも円の記号を出している');
  ok(/placeholder=\{home === 'JPY' \? '60000' : ''\}/.test(src));
  ok(!/placeholder="60000"/.test(src));
});
