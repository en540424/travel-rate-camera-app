/**
 * GX-08 の Web 4言語確認（2026-12-01）で見つけた表示の不具合の修正を固定する。
 *   1. 分析の縦軸の円の短縮（「¥20万」）：表示言語の単位へ（ja「万・億」は今と1文字も同じ・ko「만・억」・zh-Hans「万・亿」・zh-Hant「萬・億」・en ほか9言語は3桁ごと）
 *   2. レートの表示の「変換なし」「レート未設定」：表示言語の文言を渡す（省略時と ja は今と同じ）。画面の呼び出しが必ず渡す
 *   3. en の辞書に「trip(s)」のような複数形の手抜きを残さない（`{count}` 以外の数は複数形を選べない）
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';

register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const { DICTIONARIES } = await import('./dict/index.ts');
const { APP_LANGUAGES, createTranslator } = await import('./i18n-core.ts');
const A = await import('../utils/analytics-core.ts');
const F = await import('../utils/format.ts');

const T = Object.fromEntries(APP_LANGUAGES.map((l) => [l, createTranslator(DICTIONARIES, l)]));
const unitsOf = (lang) => ({
  system: A.axisUnitSystemOf(lang),
  small: T[lang]('analytics.axis.unit.small'),
  medium: T[lang]('analytics.axis.unit.medium'),
});

// ─── 置き換え前の縦軸の実装（2026-12-01 の HEAD `20581f3` の `formatAxisValue`・`formatAxisLabels` を写す。1文字も変えない）──
function oldWithSep(n) {
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}
function oldFormatAxisValue(amount, unit) {
  if (!Number.isFinite(amount) || amount <= 0) return '¥0';
  if (unit === 'oku' || unit === 'man') {
    const scaled = amount / (unit === 'oku' ? 100_000_000 : 10_000);
    const rounded = Math.round(scaled * 10) / 10;
    const [int, frac] = String(rounded).split('.');
    return `¥${oldWithSep(Number(int))}${frac ? `.${frac}` : ''}${unit === 'oku' ? '億' : '万'}`;
  }
  if (amount < 10 && !Number.isInteger(amount)) return `¥${Number(amount.toPrecision(3))}`;
  return `¥${oldWithSep(Math.round(amount))}`;
}
function oldFormatAxisLabels(axisMax) {
  const top = Number.isFinite(axisMax) && axisMax > 0 ? axisMax : 0;
  const half = top / 2;
  const unit = half >= 100_000_000 ? 'oku' : top >= 100_000 ? 'man' : 'yen';
  return { top: oldFormatAxisValue(top, unit), half: oldFormatAxisValue(half, unit), zero: '¥0' };
}

// 縦軸の上端の候補：niceAxisMax の全刻み（1e-2〜1e13）＋境界・不正な値
const AXIS_MAXES = [0, -1, NaN, Infinity, 0.3, 1.5, 7, 99_999, 100_000, 199_999_999, 200_000_000, 1e15];
for (let e = -2; e <= 13; e++) for (const s of [1, 1.5, 2, 3, 4, 5, 6, 8]) AXIS_MAXES.push(s * 10 ** e);
for (let x = 1; x < 3e9; x *= 1.37) AXIS_MAXES.push(A.niceAxisMax(x));

test('縦軸：省略時・JA_AXIS_UNITS・ja の辞書の単位は、置き換え前の実装と1文字も違わない', () => {
  equal(A.axisUnitSystemOf('ja'), 'myriad');
  for (const m of AXIS_MAXES) {
    const old = oldFormatAxisLabels(m);
    deepEqual(A.formatAxisLabels(m), old, `省略 ${m}`);
    deepEqual(A.formatAxisLabels(m, A.JA_AXIS_UNITS), old, `JA ${m}`);
    deepEqual(A.formatAxisLabels(m, unitsOf('ja')), old, `ja 辞書 ${m}`);
    deepEqual(F.formatAxisLabelsForHome(m, 'JPY', unitsOf('ja')), old, `ForHome ja ${m}`);
  }
});

test('縦軸：ko・zh-Hans・zh-Hant は ja と同じ4桁ごとの数で、単位の文字だけが違う（仮名を出さない）', () => {
  const swap = { ko: { 万: '만', 億: '억' }, 'zh-Hans': { 万: '万', 億: '亿' }, 'zh-Hant': { 万: '萬', 億: '億' } };
  for (const lang of ['ko', 'zh-Hans', 'zh-Hant']) {
    equal(A.axisUnitSystemOf(lang), 'myriad');
    for (const m of AXIS_MAXES) {
      const ja = oldFormatAxisLabels(m);
      const expected = Object.fromEntries(Object.entries(ja).map(([k, v]) => [k, v.replace(/[万億]/g, (c) => swap[lang][c])]));
      const got = A.formatAxisLabels(m, unitsOf(lang));
      deepEqual(got, expected, `${lang} ${m}`);
      for (const v of Object.values(got)) ok(lang === 'zh-Hans' ? !/[぀-ヿ億]/.test(v) : !/[぀-ヿ万]/.test(v), `${lang} ${v}`);
    }
  }
});

test('縦軸：13言語の単位の体系（ja・ko・zh-Hans・zh-Hant は4桁ごと・ほかは3桁ごと）と、3桁ごとの言語の表記', () => {
  const MYRIAD = ['ja', 'ko', 'zh-Hans', 'zh-Hant'];
  for (const lang of APP_LANGUAGES) equal(A.axisUnitSystemOf(lang), MYRIAD.includes(lang) ? 'myriad' : 'thousands', lang);
  for (const lang of APP_LANGUAGES.filter((l) => !MYRIAD.includes(l))) {
    const u = unitsOf(lang);
    ok(u.small.trim() !== '' && u.medium.trim() !== '' && u.small !== u.medium, `${lang}: 単位`);
    ok(!/[぀-ヿ㐀-鿿]/.test(u.small + u.medium), `${lang}: 単位に日本語・漢字`);
    // 3桁ごと：15万円（150,000）は「150 + 千の単位」・2,000,000 は「2 + 百万の単位」
    deepEqual(A.formatAxisLabels(150_000, u), { top: `¥150${u.small}`, half: `¥75${u.small}`, zero: '¥0' }, lang);
    deepEqual(A.formatAxisLabels(2_000_000, u), { top: `¥2${u.medium}`, half: `¥1${u.medium}`, zero: '¥0' }, lang);
  }
});

test('縦軸：en は3桁ごと（K・M）。同じ軸の3つは同じ単位・値は丸めずに表せる・漢字を出さない', () => {
  equal(A.axisUnitSystemOf('en'), 'thousands');
  equal(A.axisUnitSystemOf('th'), 'thousands'); // 今後の言語の既定も3桁ごと
  const en = unitsOf('en');
  deepEqual(A.formatAxisLabels(40_000, en), { top: '¥40,000', half: '¥20,000', zero: '¥0' });
  deepEqual(A.formatAxisLabels(100_000, en), { top: '¥100K', half: '¥50K', zero: '¥0' });
  deepEqual(A.formatAxisLabels(150_000, en), { top: '¥150K', half: '¥75K', zero: '¥0' });
  deepEqual(A.formatAxisLabels(200_000, en), { top: '¥200K', half: '¥100K', zero: '¥0' });
  deepEqual(A.formatAxisLabels(1_500_000, en), { top: '¥1,500K', half: '¥750K', zero: '¥0' });
  deepEqual(A.formatAxisLabels(2_000_000, en), { top: '¥2M', half: '¥1M', zero: '¥0' });
  deepEqual(A.formatAxisLabels(15_000_000, en), { top: '¥15M', half: '¥7.5M', zero: '¥0' });
  deepEqual(A.formatAxisLabels(8e9, en), { top: '¥8,000M', half: '¥4,000M', zero: '¥0' });
  const unitValue = { K: 1e3, M: 1e6 };
  for (const m of AXIS_MAXES) {
    const got = A.formatAxisLabels(m, en);
    const units = new Set();
    for (const [k, v] of Object.entries(got)) {
      ok(!/[぀-ヿ一-鿿]/.test(v), `en ${m} ${v}`);
      const hit = /^¥([\d,]+(?:\.\d+)?)([KM])?$/.exec(v);
      ok(hit, `en の書式 ${m} ${v}`);
      if (k !== 'zero' && hit[2]) units.add(hit[2]);
      // niceAxisMax の刻みなら、表記から戻した値が元の値と一致する（丸めていない）
      if (hit[2] && k !== 'zero' && Number.isFinite(m) && m > 0 && A.niceAxisMax(m) === m) {
        const back = Number(hit[1].replace(/,/g, '')) * unitValue[hit[2]];
        const want = k === 'top' ? m : m / 2;
        ok(Math.abs(back - want) < 1e-6 * want, `en ${m} ${k} ${v}`);
      }
    }
    ok(units.size <= 1, `en ${m} 同じ単位 ${[...units]}`);
  }
});

test('縦軸：円以外の基準通貨は単位を受け取っても今と同じ（短縮しない）', () => {
  for (const home of ['USD', 'EUR', 'GBP', 'KRW', 'TWD', 'THB']) {
    for (const m of [0, 15, 0.3, 150_000, 1_000_000]) {
      deepEqual(F.formatAxisLabelsForHome(m, home, unitsOf('en')), F.formatAxisLabelsForHome(m, home), `${home} ${m}`);
    }
  }
});

// ─── レートの表示の文言 ─────────────────────────────────────────────
const CODES = ['JPY', 'USD', 'EUR', 'GBP', 'KRW', 'TWD', 'THB'];
const RATES = [0, -1, NaN, 0.0067, 0.004, 0.11, 1, 152.5, 1370.25];
const HOMES = ['JPY', undefined, 'XXX', 'USD', 'KRW', 'EUR'];
const labelsOf = (lang) => ({ noConversion: T[lang]('home.noConversion'), rateUnset: T[lang]('converter.rateUnset') });

test('レート：ja の辞書の文言は format.ts の省略時の文言と同じ（ja の表示は今と1文字も変わらない）', () => {
  deepEqual(labelsOf('ja'), { noConversion: '変換なし', rateUnset: 'レート未設定' });
  for (const c of CODES) {
    for (const r of RATES) {
      equal(F.formatRate(r, c, labelsOf('ja')), F.formatRate(r, c), `formatRate ${c} ${r}`);
      for (const h of HOMES) {
        equal(F.formatTripRate(r, c, h, labelsOf('ja')), F.formatTripRate(r, c, h), `trip ${c} ${r} ${h}`);
        equal(F.formatShortRate(r, c, h, labelsOf('ja')), F.formatShortRate(r, c, h), `short ${c} ${r} ${h}`);
        equal(F.formatManualRate(r, c, h, labelsOf('ja')), F.formatManualRate(r, c, h), `manual ${c} ${r} ${h}`);
      }
    }
  }
});

test('レート：ja 以外の12言語の文言を渡すと、どの組でも日本語（仮名）を出さない（漢字は zh-Hans・zh-Hant 以外で出さない）', () => {
  for (const lang of APP_LANGUAGES.filter((l) => l !== 'ja')) {
    const L = labelsOf(lang);
    for (const c of CODES) {
      for (const r of RATES) {
        const outs = [F.formatRate(r, c, L)];
        for (const h of HOMES) outs.push(F.formatTripRate(r, c, h, L), F.formatShortRate(r, c, h, L), F.formatManualRate(r, c, h, L));
        for (const s of outs) ok(!/[぀-ヿ]/.test(s) && (lang === 'zh-Hans' || lang === 'zh-Hant' || !/[一-鿿]/.test(s)), `${lang} ${c} ${r} ${s}`);
      }
    }
  }
});

/** 最上位のカンマで引数を分ける（括弧・波括弧・角括弧・文字列の中のカンマは無視） */
function splitTopLevelArgs(args) {
  const out = [];
  let depth = 0;
  let quote = null;
  let cur = '';
  for (const ch of args) {
    if (quote) {
      if (ch === quote) quote = null;
    } else if (ch === "'" || ch === '"' || ch === '`') quote = ch;
    else if ('([{'.includes(ch)) depth++;
    else if (')]}'.includes(ch)) depth--;
    else if (ch === ',' && depth === 0) {
      out.push(cur);
      cur = '';
      continue;
    }
    cur += ch;
  }
  if (cur.trim()) out.push(cur);
  return out.filter((a) => a.trim());
}

test('レート：画面・部品の呼び出しはすべて表示言語の文言（rateLabels）を渡す', () => {
  const files = execFileSync('git', ['ls-files', 'src/app', 'src/components'], { encoding: 'utf8' })
    .split('\n')
    .filter((f) => /\.tsx?$/.test(f) && !/\.test\./.test(f))
    ;
  const call = /\bformat(Trip|Short|Manual)?Rate\(/g;
  let checked = 0;
  for (const f of files) {
    const src = readFileSync(f, 'utf8');
    for (const m of src.matchAll(call)) {
      let i = m.index + m[0].length;
      let depth = 1;
      while (depth > 0 && i < src.length) {
        if (src[i] === '(') depth++;
        else if (src[i] === ')') depth--;
        i++;
      }
      const args = src.slice(m.index + m[0].length, i - 1);
      // 引数の個数も見る（`homeCurrency` は unknown 型なので、落としても tsc が止めない。Fable 監査 should-fix 2）
      const list = splitTopLevelArgs(args);
      const count = list.length;
      // formatShortRate・formatManualRate は、W-07 で省略できる最後の引数 `source`（'manual' | 'auto'）が付く。rateLabels は4番目のまま
      const isSourceTaker = m[1] === 'Short' || m[1] === 'Manual';
      if (isSourceTaker && count === 5) {
        ok(/^rateLabels$/.test(list[3].trim()), `${f}: ${m[0]}${args})`);
      } else {
        ok(/,\s*rateLabels\s*$/.test(args), `${f}: ${m[0]}${args})`);
        equal(count, m[1] === undefined ? 3 : 4, `${f}: 引数の個数 ${m[0]}${args})`);
      }
      checked++;
    }
    // 旅行一覧・切り替えの短いレートは `tripShortRateText(trip, now, labels)`（W-07）を通る。`labels` は省略できる引数なので、3番目に rateLabels を渡していることも見る
    for (const m of src.matchAll(/\btripShortRateText\(/g)) {
      let i = m.index + m[0].length;
      let depth = 1;
      while (depth > 0 && i < src.length) {
        if (src[i] === '(') depth++;
        else if (src[i] === ')') depth--;
        i++;
      }
      const list = splitTopLevelArgs(src.slice(m.index + m[0].length, i - 1));
      ok(list.length >= 3 && /^rateLabels$/.test(list[2].trim()), `${f}: tripShortRateText の3番目の引数は rateLabels（${list.join(',')}）`);
      checked++;
    }
  }
  ok(checked >= 20, `呼び出しを見つけられていない（${checked}）`);
});

test('画面が通る経路：分析の棒グラフは表示言語の単位を渡し、レートの文言は決まったキーから作る（Fable 監査 should-fix 1）', () => {
  // 円の基準通貨で en の単位を渡すと K 表記になる（ForHome が units を落とすと ja の「万」に戻る）
  deepEqual(F.formatAxisLabelsForHome(150_000, 'JPY', unitsOf('en')), { top: '¥150K', half: '¥75K', zero: '¥0' });
  deepEqual(F.formatAxisLabelsForHome(150_000, undefined, unitsOf('ko')), { top: '¥15만', half: '¥7.5만', zero: '¥0' });
  const chart = readFileSync('src/components/domain/SpendBarChart.tsx', 'utf8');
  ok(/formatAxisLabelsForHome\(axisMax, homeCurrency, \{\s*system: axisUnitSystemOf\(language\),\s*small: t\('analytics\.axis\.unit\.small'\),\s*medium: t\('analytics\.axis\.unit\.medium'\),\s*\}\)/.test(chart), 'SpendBarChart が表示言語の単位を渡していない');
  ok(/const language = useAppLanguage\(\);/.test(chart), 'SpendBarChart が表示言語を読んでいない');
  const hook = readFileSync('src/hooks/use-rate-labels.ts', 'utf8');
  ok(hook.includes("noConversion: t('home.noConversion')") && hook.includes("rateUnset: t('converter.rateUnset')"), 'useRateLabels のキーが違う');
});

test('13言語の辞書：「(s)」のような複数形の手抜きを残さない', () => {
  for (const lang of APP_LANGUAGES) {
    for (const [k, v] of Object.entries(DICTIONARIES[lang])) {
      const forms = typeof v === 'string' ? [v] : Object.values(v);
      for (const s of forms) ok(!/\w\((s|es)\)/.test(s), `${lang} ${k}: ${s}`);
    }
  }
});
