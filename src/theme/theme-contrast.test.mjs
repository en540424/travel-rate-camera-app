/**
 * アプリ全体の配色（`design/app-colors-design-2026-12.md`）：文字と地の差は 4.5:1 以上、アイコンだけの所は 3:1 以上（WCAG の式）。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';

import { CATEGORIES } from '../config/categories.ts';
import { TRIP_COLOR_IDS } from '../config/trip-colors.ts';
import {
  categoryColor,
  color,
  featureColor,
  onTripBase,
  onTripSoft,
  settingIconColor,
  translationColor,
  tripPalette,
} from './tokens.ts';

const WHITE = '#FFFFFF';

function luminance(hex) {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex.length === 4 ? `#${[...hex.slice(1)].map((c) => c + c).join('')}` : hex);
  ok(m, `色の形：${hex}`);
  const [r, g, b] = m.slice(1).map((x) => {
    const v = parseInt(x, 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function ratio(a, b) {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
}

const atLeast = (min, fg, bg, name) => ok(ratio(fg, bg) >= min, `${name}：${fg} / ${bg} = ${ratio(fg, bg).toFixed(3)}（${min} 以上）`);

test('式：黒と白は 21:1・同じ色は 1:1', () => {
  equal(Math.round(ratio('#000000', WHITE) * 100) / 100, 21);
  equal(ratio(WHITE, WHITE), 1);
});

test('機能の色：淡い地の文字・白い地の見出し・濃い地の白', () => {
  for (const [id, c] of Object.entries(featureColor)) {
    atLeast(4.5, c.onSoft, c.soft, `${id} onSoft/soft`);
    atLeast(4.5, c.strong, WHITE, `${id} strong/白`);
    atLeast(4.5, WHITE, c.strong, `${id} 白/strong`);
    atLeast(4.5, c.onSoft, color.bgScreen, `${id} 見出し/画面の地`);
    atLeast(4.5, color.body, c.soft, `${id} 補足/soft`);
    atLeast(3, c.strong, c.soft, `${id} アイコン/soft`);
  }
});

test('旅行の色：6 色の id がそろい、濃い地の白と薄い地の文字が読める', () => {
  deepEqual(Object.keys(tripPalette), [...TRIP_COLOR_IDS]);
  for (const [id, c] of Object.entries(tripPalette)) {
    atLeast(4.5, onTripBase.text, c.base, `${id} 白/base`);
    atLeast(4.5, color.text, c.soft, `${id} text/soft`);
    atLeast(4.5, color.body, c.soft, `${id} body/soft`);
    atLeast(4.5, onTripSoft.sunday, c.soft, `${id} 日曜/soft`);
    atLeast(4.5, onTripSoft.saturday, c.soft, `${id} 土曜/soft`);
  }
});

test('カテゴリーの色：id がそろい、札の文字と白い地の上の色が読める', () => {
  deepEqual(Object.keys(categoryColor), [...CATEGORIES.map((c) => c.id), 'none']);
  for (const [id, c] of Object.entries(categoryColor)) {
    atLeast(4.5, c.onSoft, c.soft, `${id} onSoft/soft`);
    atLeast(4.5, c.strong, WHITE, `${id} strong/白`);
  }
});

test('翻訳・状態の札・下タブ', () => {
  atLeast(4.5, translationColor.ink, featureColor.translation.soft, '訳文');
  atLeast(4.5, color.candidateTextOnSoft, color.candidateSoft, '候補');
  atLeast(4.5, color.purchasedText, color.primarySoft, '購入済み');
  atLeast(4.5, color.candidateTextOnSoft, color.proSoft, 'Pro の金の札');
  atLeast(4.5, color.body, color.proSoft, '金の地の補足');
  atLeast(4.5, color.tabInactive, WHITE, '下タブ');
  atLeast(4.5, color.primaryDark, color.tabActivePill, '今いる下タブ');
});

test('設定の四角の白いアイコンは 3:1 以上', () => {
  for (const [id, background] of Object.entries(settingIconColor)) atLeast(3, WHITE, background, id);
});

test('色の値は Human の決定（2026-12-31・H-X98）のまま', () => {
  const pairs = (table) => Object.fromEntries(Object.entries(table).map(([id, c]) => [id, `${c.strong} ${c.soft}`]));
  deepEqual(pairs(featureColor), {
    schedule: '#0A766E #E7F5F2', shopping: '#9A6516 #FBF1DE', map: '#1F6FA8 #E6F1F9', packing: '#5E7019 #F1F4E1',
    reminder: '#B4472F #FBEDEA', note: '#6650A8 #F0ECFA', attachment: '#4A5875 #EDF0F5', translation: '#3F55B8 #ECEFFB',
  });
  deepEqual(pairs(categoryColor), {
    food: '#B4472F #FBEDEA', souvenir: '#9A6516 #FBF1DE', clothing: '#6650A8 #F0ECFA', transport: '#1F6FA8 #E6F1F9',
    entertainment: '#A63E64 #FBECF2', other: '#4A5875 #EDF0F5', none: '#4A5875 #EDF0F5',
  });
  // グラフの塗りは、お土産だけ明るい琥珀。ほかは濃い色と同じ
  for (const [id, c] of Object.entries(categoryColor)) equal(c.chart, id === 'souvenir' ? '#E0A53B' : c.strong, id);
  deepEqual(Object.fromEntries(Object.entries(tripPalette).map(([id, c]) => [id, c.base])), {
    sea: '#1F6FA8', sunset: '#B84E28', forest: '#2E7D57', sakura: '#B8466F', night: '#3B4790', sand: '#8A672A',
  });
  equal(tripPalette.sea.soft, '#DCEBF6');
  deepEqual(translationColor, { border: '#D4DBF5', ink: '#1E2A66' });
  deepEqual([color.primary, color.primaryDark, color.tabActivePill, color.tabInactive], ['#0E9488', '#0A766E', '#D9F0EA', '#3E4652']);
});
