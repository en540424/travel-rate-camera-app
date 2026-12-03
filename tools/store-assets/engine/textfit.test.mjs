// 文字の収まりの検査の判定（純粋関数）のテスト。ブラウザは使わない（実際に測る部分は compose の実行で確かめる）。
// 実行：npm run test:store-assets（アプリの npm test には入っていない）
import assert from 'node:assert/strict';
import test from 'node:test';

import { DEFAULT_LAYOUT_CHECK, isTofu, judgeElement, literalEllipsis, resolveLimits, textProblemLines } from './textfit.mjs';

const ok = { kind: 'title', lines: 2, scrollOverflowPx: 0, parentOverflowPx: 0, outsidePx: 0, bottomRatio: 0.3, truncated: false, tofu: [], blank: [] };

test('judgeElement: 収まっている文は問題なし', () => {
  assert.deepEqual(judgeElement(ok, { maxLines: 4, maxBottomRatio: null }, 1.5), []);
});

test('judgeElement: 枠からのはみ出しは、誤差を超えた時だけ・どれだけかを返す', () => {
  assert.deepEqual(judgeElement({ ...ok, scrollOverflowPx: 1.5 }, { maxLines: 4 }, 1.5), [], '誤差ちょうどは許す');
  const v = judgeElement({ ...ok, parentOverflowPx: 12.34 }, { maxLines: 4 }, 1.5);
  assert.equal(v.length, 1);
  assert.equal(v[0].type, 'overflow');
  assert.equal(v[0].amount, 12.3);
  // 画像の外へ出る分も数える
  assert.equal(judgeElement({ ...ok, outsidePx: 30 }, { maxLines: 4 }, 1.5)[0].type, 'overflow');
});

test('judgeElement: 行数の超過は何行超えたかを返し、上限が無ければ見ない', () => {
  const v = judgeElement({ ...ok, lines: 6 }, { maxLines: 4 }, 1.5);
  assert.equal(v[0].type, 'lines');
  assert.equal(v[0].amount, 2);
  assert.deepEqual(judgeElement({ ...ok, lines: 6 }, { maxLines: null }, 1.5), []);
  assert.deepEqual(judgeElement({ ...ok, lines: 4 }, { maxLines: 4 }, 1.5), [], '上限ちょうどは許す');
});

test('judgeElement: 省略（…・行数の切り詰め）と、文の下端の行き過ぎ', () => {
  assert.equal(judgeElement({ ...ok, truncated: true }, { maxLines: 4 }, 1.5)[0].type, 'ellipsis');
  const v = judgeElement({ ...ok, bottomRatio: 0.9 }, { maxLines: 4, maxBottomRatio: 0.8 }, 1.5);
  assert.equal(v[0].type, 'bottom');
  assert.equal(v[0].amount, 10);
  assert.deepEqual(judgeElement({ ...ok, bottomRatio: 0.9 }, { maxLines: 4, maxBottomRatio: null }, 1.5), []);
});

test('judgeElement: 豆腐（描けない文字）と何も描かれない文字を別々に拾う', () => {
  const v = judgeElement({ ...ok, tofu: ['ก'], blank: ['x', 'y'] }, { maxLines: 4 }, 1.5);
  assert.deepEqual(v.map((x) => x.type), ['tofu', 'tofu']);
  assert.deepEqual(v.map((x) => x.amount), [1, 2]);
  assert.ok(v[0].detail.includes('ก'));
});

test('judgeElement: 複数の違反は全て返す（1つで止めない）', () => {
  const v = judgeElement({ ...ok, lines: 9, parentOverflowPx: 40, truncated: true }, { maxLines: 4 }, 1.5);
  assert.deepEqual(v.map((x) => x.type).sort(), ['ellipsis', 'lines', 'overflow']);
});

test('judgeElement: ブラウザへ渡せる（関数の本文だけで動き、外の変数に触れない）', () => {
  const src = judgeElement.toString();
  const copy = (0, eval)(`(${src})`);
  assert.deepEqual(copy({ ...ok, lines: 9 }, { maxLines: 4 }, 1.5), judgeElement({ ...ok, lines: 9 }, { maxLines: 4 }, 1.5));
});

test('resolveLimits: 既定・配置・言語・言語×配置の順に重ねる', () => {
  const base = resolveLimits(undefined, 'ja', 'showcase');
  assert.equal(base.per.title.maxLines, DEFAULT_LAYOUT_CHECK.maxLines.title);
  assert.equal(base.per.title.minScale, 0.8);
  assert.equal(base.per.label.minScale, null, '縮める設定が無い項目は縮めない');
  assert.equal(base.tolerancePx, 1.5);
  assert.equal(base.tofu, true);
  const cfg = {
    maxLines: { title: 3 },
    layouts: { banner: { maxLines: { headline: 2 } } },
    locales: { de: { maxLines: { title: 5 }, shrink: { title: { minScale: 0.7 } } } },
    localeLayouts: { 'de|showcase': { maxLines: { title: 6 } } },
    overflowTolerancePx: 3,
    tofu: false,
  };
  assert.equal(resolveLimits(cfg, 'ja', 'showcase').per.title.maxLines, 3);
  assert.equal(resolveLimits(cfg, 'ja', 'banner').per.headline.maxLines, 2);
  assert.equal(resolveLimits(cfg, 'de', 'banner').per.title.maxLines, 5);
  assert.equal(resolveLimits(cfg, 'de', 'banner').per.title.minScale, 0.7);
  assert.equal(resolveLimits(cfg, 'de', 'banner').per.title.step, 0.05, 'step は下の層から引き継ぐ');
  assert.equal(resolveLimits(cfg, 'de', 'showcase').per.title.maxLines, 6);
  const r = resolveLimits(cfg, 'ja', 'showcase');
  assert.equal(r.tolerancePx, 3);
  assert.equal(r.tofu, false);
});

test('resolveLimits: shrink を null にすると、その項目は縮めない（既定の縮小を外せる）', () => {
  const r = resolveLimits({ locales: { ja: { shrink: { title: null } } } }, 'ja', 'showcase');
  assert.equal(r.per.title.minScale, null);
});

test('isTofu: 存在しない文字の形と同じ指紋だけが豆腐', () => {
  assert.equal(isTofu('abc', ['xyz', 'abc']), true);
  assert.equal(isTofu('abc', ['xyz']), false);
  assert.equal(isTofu('abc', []), false);
});

test('literalEllipsis: 正本に無い省略記号を付けた訳だけを拾う', () => {
  assert.equal(literalEllipsis('Hello…', 'こんにちは'), true);
  assert.equal(literalEllipsis('Hello...', 'こんにちは'), true);
  assert.equal(literalEllipsis('Hello…', 'こんにちは…'), false, '正本にも有るなら許す');
  assert.equal(literalEllipsis('Hello', 'こんにちは'), false);
  assert.equal(literalEllipsis(undefined), false);
});

test('textProblemLines: 言語・出力先・どの文か・どれだけかを1行にし、下限でも収まらない時は「訳を短くする」', () => {
  const lines = textProblemLines([
    { locale: 'de', target: 'lp-hero', id: 'lp-hero', kind: 'headline', text: 'Preisschilder im Ausland\nin Yen prüfen', detail: '5 行（上限 4 行）', scale: 0.8, needsShorter: true },
    { locale: 'th', target: 'store', id: '01-camera', kind: 'title', text: 'x', detail: '枠から 3px はみ出している' },
  ]);
  assert.equal(lines.length, 2);
  assert.ok(lines[0].startsWith('de / lp-hero / lp-hero：headline'));
  assert.ok(lines[0].includes('訳を短くする'));
  assert.ok(lines[0].includes('倍率 0.8'));
  assert.ok(!lines[0].includes('\n'));
  assert.ok(!lines[1].includes('訳を短くする'));
});

test('summarizeTextChecks / textCheckProblems: final は問題を失敗にし、draft は失敗にしない。縮めた文は倍率つきで残る', async () => {
  const { summarizeTextChecks, textCheckProblems } = await import('./pipeline.mjs');
  const checks = [
    { file: 'a.png', locale: 'de', target: 'appstore-iphone-6.9', kind: 'store', id: '09-analytics', layout: 'showcase',
      items: [{ kind: 'title', text: 't', scale: 0.8, lines: 8 }, { kind: 'sub', text: 's', scale: 1, lines: 2 }],
      problems: [{ kind: 'title', text: 't', type: 'lines', detail: '8 行（上限 4 行）', scale: 0.8, needsShorter: true }] },
    { file: 'b.png', locale: 'ja', target: 'sns-square', kind: 'ad', id: 'x', layout: 'square', items: [{ kind: 'headline', text: 'h', scale: 1, lines: 2 }], problems: [] },
  ];
  const sum = summarizeTextChecks(checks);
  assert.equal(sum.checked, 2);
  assert.equal(sum.problems.length, 1);
  assert.equal(sum.problems[0].locale, 'de');
  assert.deepEqual(sum.adjusted.map((a) => [a.locale, a.kind, a.scale]), [['de', 'title', 0.8]]);
  assert.deepEqual(textCheckProblems('draft', sum), []);
  const fin = textCheckProblems('final', sum);
  assert.equal(fin.length, 1);
  assert.ok(fin[0].includes('訳を短くする') && fin[0].includes('de / appstore-iphone-6.9 / 09-analytics'));
  assert.deepEqual(textCheckProblems('final', summarizeTextChecks([checks[1]])), []);
});
