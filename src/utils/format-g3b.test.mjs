/**
 * GX-18 G3b「書式の関数を通らない数字」の検証（設計書 §5 G3b・§6-2・INV-GX18-03）。
 *   (A) 公開フラグが偽の今の本番：`formatPlainAmount`・`formatFixed2Amount`・`formatDisplayNumberText` が、今の式（引数なしの `toLocaleString()`・`toFixed(2)`・
 *       文字のまま）と1文字も変わらない。端末の既定のロケールを差し替えても（de-DE・fr-FR・ar-EG・hi-IN・タイ数字 など）今の式と同じ
 *   (B) フラグが真：数の部分だけを表示の区切りへ。ロケールを渡さない `toLocaleString()` を通らない。記号・単位・桁区切りを含む文字には触れない
 *   (C) 静的：画面の4か所（カレンダー・レートの設定・OCR の価格・Pro+ の地図の距離）の式。`toLocaleString(`・`toFixed(`・`toPrecision(` を含む行の許可の表
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { register } from 'node:module';
import { join, relative } from 'node:path';
import { afterEach, test } from 'node:test';

register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const F = await import('./format.ts');
const R = await import('./region-format-core.ts');
const M = await import('./money-core.ts');
const C = await import('../constants/currencies.ts');

const SRC = join(import.meta.dirname, '..');
const lf = (s) => s.replace(/\r\n/g, '\n');
const read = (...p) => lf(readFileSync(join(SRC, ...p), 'utf8'));
const code = (s) => lf(s).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const NNBSP = ' ';
const sep = (decimal, grouping) => ({ decimal, grouping });
const DE = sep(',', '.');
const CH = sep('.', '’');
const FR = sep(',', NNBSP);
const SEP4 = [R.DEFAULT_SEPARATORS, DE, CH, R.normalizeSeparators(',', ' ')];

afterEach(() => {
  F.setDisplaySeparators(R.DEFAULT_SEPARATORS);
  F.setRegionalFormatsEnabled(false);
});

const NUMS = [0, -0, 1, 12, 12.5, 12.99, 99.995, 999.5, 1000, 1234.5, 1234.5678, 1234.56789, 15000, 152500, 1e6, 1234567.891, 1e9, 1e15, 1e21, 1e-7, 0.001, 0.0005, -1, -12.5, -1234.5, NaN, Infinity, -Infinity, 5e-324, Number.MAX_VALUE];

/** 端末の既定のロケールを差し替える（引数なしの `toLocaleString()` が使うロケール）。戻り値：元へ戻す関数と、引数なしの呼び出しの回数 */
function patchDefaultLocale(loc) {
  const orig = Number.prototype.toLocaleString;
  const counter = { argless: 0 };
  // eslint-disable-next-line no-extend-native -- 端末の既定のロケールを差し替える試験用（終わりに restore で戻す）
  Number.prototype.toLocaleString = function (locales, opts) {
    if (locales === undefined) {
      counter.argless++;
      return orig.call(this, loc, opts);
    }
    return orig.call(this, locales, opts);
  };
  // eslint-disable-next-line no-extend-native -- 元へ戻す
  return { restore: () => { Number.prototype.toLocaleString = orig; }, counter, orig };
}

const DEFAULT_LOCALES = ['en-US', 'ja-JP', 'de-DE', 'fr-FR', 'de-CH', 'ar-EG', 'hi-IN', 'en-IN', 'th-TH-u-nu-thai', 'ru-RU', 'es-ES', 'pt-BR', 'sv-SE', 'ko-KR', 'zh-CN', 'fa-IR'];

// ─── (A) フラグが偽：今の式と同じ ──────────────────────────────────────────

test('(A) フラグが偽：formatPlainAmount(n) は n.toLocaleString()（引数なし）と同じ。端末の既定のロケールを16通りに差し替えても', (t) => {
  let n = 0;
  for (const loc of DEFAULT_LOCALES) {
    const p = patchDefaultLocale(loc);
    try {
      for (const x of NUMS) {
        // 今の式（変更前の画面が直に呼んでいた式）
        const oldExpr = x.toLocaleString();
        equal(F.formatPlainAmount(x), oldExpr, `${loc} ${Object.is(x, -0) ? '-0' : x}`);
        n++;
      }
    } finally {
      p.restore();
    }
  }
  t.diagnostic(`formatPlainAmount（フラグ偽）：${n} 通り（既定のロケール${DEFAULT_LOCALES.length}×値${NUMS.length}）で今の式と違い 0`);
});

test('(A) フラグが偽：formatPlainAmount は引数なしの toLocaleString() を1回だけ呼ぶ（今の式のまま。ロケール指定の式へ置き換えていない）', () => {
  const p = patchDefaultLocale('de-DE');
  try {
    F.formatPlainAmount(1234.5);
    equal(p.counter.argless, 1);
  } finally {
    p.restore();
  }
});

test('(A) フラグが偽：formatFixed2Amount(n) は n.toFixed(2)・formatDisplayNumberText(s) は s のまま（区切りが既定＝恒等写像）', () => {
  for (const x of NUMS) equal(F.formatFixed2Amount(x), x.toFixed(2), String(x));
  for (const s of ['12.50', '1234', '0.5', '$12.50', '1.2 km', '850 m', '1,234', '1,234.5', '', 'abc', '-3.2', '12.50.3', '１２', '12,5', '€1.234,50']) {
    equal(F.formatDisplayNumberText(s), s, JSON.stringify(s));
  }
});

test('(A) フラグが偽：表示の区切りが既定のまま・有効の印が立っていない（region-format.ts が呼ばれない間）', () => {
  equal(F.getRegionalFormatsEnabled(), false);
  deepEqual(F.getDisplaySeparators(), R.DEFAULT_SEPARATORS);
});

test('(A) 区切りだけを設定しても（フラグの印を立てない）formatPlainAmount は今の式のまま（印が分岐を決める）', () => {
  F.setDisplaySeparators(DE);
  const p = patchDefaultLocale('en-US');
  try {
    equal(F.formatPlainAmount(1234.5), '1,234.5');
  } finally {
    p.restore();
  }
});

// ─── (B) フラグが真 ─────────────────────────────────────────────────────

test('(B) フラグが真：formatPlainAmount は en-US（小数3桁まで）の数の部分を表示の区切りへ。表（既定・ドイツ・スイス・フランス）', () => {
  const rows = [
    // [値, 既定, ドイツ, スイス独語, フランス]
    [0, '0', '0', '0', '0'],
    [12.5, '12.5', '12,5', '12.5', '12,5'],
    [12.99, '12.99', '12,99', '12.99', '12,99'],
    [1234.5, '1,234.5', '1.234,5', '1’234.5', `1${NNBSP}234,5`],
    [1234.5678, '1,234.568', '1.234,568', '1’234.568', `1${NNBSP}234,568`],
    [15000, '15,000', '15.000', '15’000', `15${NNBSP}000`],
    [1e6, '1,000,000', '1.000.000', '1’000’000', `1${NNBSP}000${NNBSP}000`],
    [-1234.5, '-1,234.5', '-1.234,5', '-1’234.5', `-1${NNBSP}234,5`],
    [0.0005, '0.001', '0,001', '0.001', '0,001'],
  ];
  F.setRegionalFormatsEnabled(true);
  for (const [x, def, de, ch, fr] of rows) {
    for (const [s, want] of [[R.DEFAULT_SEPARATORS, def], [DE, de], [CH, ch], [FR, fr]]) {
      F.setDisplaySeparators(s);
      equal(F.formatPlainAmount(x), want, `${x} ${JSON.stringify(s)}`);
    }
  }
  // NaN・Infinity は区切りに触れない
  F.setDisplaySeparators(DE);
  equal(F.formatPlainAmount(NaN), 'NaN');
  equal(F.formatPlainAmount(Infinity), '∞');
});

test('(B) フラグが真：formatPlainAmount はロケールを渡さない toLocaleString() を通らない。端末の既定のロケールに左右されない', () => {
  F.setRegionalFormatsEnabled(true);
  const base = NUMS.map((x) => F.formatPlainAmount(x));
  for (const loc of DEFAULT_LOCALES) {
    const p = patchDefaultLocale(loc);
    try {
      deepEqual(NUMS.map((x) => F.formatPlainAmount(x)), base, loc);
      equal(p.counter.argless, 0, `${loc}: 引数なしの toLocaleString() を呼ばない`);
    } finally {
      p.restore();
    }
  }
});

test('(B) フラグが真・既定の区切り：formatPlainAmount は n.toLocaleString("en-US", { maximumFractionDigits: 3 }) と同じ（日本の地域で今と同じ。U6 の前提）', () => {
  F.setRegionalFormatsEnabled(true);
  for (const x of NUMS) equal(F.formatPlainAmount(x), x.toLocaleString('en-US', { maximumFractionDigits: 3 }), String(x));
});

test('(B) フラグが真：区切りを既定へ戻すと en-US の出力に戻る（数の部分以外が変わっていない）。4種×値', () => {
  F.setRegionalFormatsEnabled(true);
  for (const s of SEP4) {
    F.setDisplaySeparators(s);
    for (const x of NUMS.filter(Number.isFinite)) {
      const shown = F.formatPlainAmount(x);
      const back = [...shown].map((ch) => (ch === s.grouping ? ',' : ch === s.decimal ? '.' : ch)).join('');
      // 小数点と桁区切りが入れ替わる組（ドイツ）でも、1回の走査で戻せる
      equal(back, x.toLocaleString('en-US', { maximumFractionDigits: 3 }), `${x} ${JSON.stringify(s)}`);
    }
  }
});

test('(B) formatFixed2Amount：小数点だけが変わる（桁区切りを付けない）', () => {
  F.setRegionalFormatsEnabled(true);
  const rows = [[12.5, '12.50', '12,50'], [1234.5, '1234.50', '1234,50'], [0, '0.00', '0,00'], [-3.456, '-3.46', '-3,46']];
  for (const [x, def, de] of rows) {
    F.setDisplaySeparators(R.DEFAULT_SEPARATORS);
    equal(F.formatFixed2Amount(x), def);
    F.setDisplaySeparators(DE);
    equal(F.formatFixed2Amount(x), de);
    F.setDisplaySeparators(CH);
    equal(F.formatFixed2Amount(x), def);
  }
});

test('(B) formatDisplayNumberText：OCR の価格（12.50）・Pro+ の距離（1.2 km）の数の部分だけを置き換える。桁区切りを含む文字・数でない文字には触れない', () => {
  F.setRegionalFormatsEnabled(true);
  F.setDisplaySeparators(DE);
  const rows = [
    ['12.50', '12,50'], ['1234', '1234'], ['0.5', '0,5'], ['12.5', '12,5'], ['99999.99', '99999,99'],
    ['1.2 km', '1,2 km'], ['24 km', '24 km'], ['850 m', '850 m'], ['$12.50', '$12,50'], ['-3.2', '-3,2'],
    // 触れない
    ['1,234', '1,234'], ['1,234.5', '1,234.5'], ['1.234,5', '1.234,5'], ['12.50.3', '12.50.3'], ['', ''], ['abc', 'abc'], ['12,5', '12,5'], ['１２', '１２'], ['1.2 km 3', '1.2 km 3'],
  ];
  for (const [input, want] of rows) equal(F.formatDisplayNumberText(input), want, JSON.stringify(input));
  F.setDisplaySeparators(FR);
  equal(F.formatDisplayNumberText('12.50'), '12,50');
  F.setDisplaySeparators(CH);
  equal(F.formatDisplayNumberText('12.50'), '12.50');
  equal(F.formatDisplayNumberText('1.2 km'), '1.2 km');
});

test('(B) 記号と一緒に出しても、記号の位置・空白は今のまま（joinSymbolAndAmount）。33通貨 × 区切り4種で、数の部分だけが変わる', () => {
  F.setRegionalFormatsEnabled(true);
  for (const code of C.CURRENCY_CODES) {
    const c = C.CURRENCIES[code];
    for (const s of SEP4) {
      F.setDisplaySeparators(s);
      const shown = M.joinSymbolAndAmount(c, F.formatPlainAmount(1234.5));
      F.setDisplaySeparators(R.DEFAULT_SEPARATORS);
      const base = M.joinSymbolAndAmount(c, F.formatPlainAmount(1234.5));
      equal(shown.length, base.length, `${code} ${JSON.stringify(s)}`);
      ok(shown.includes(c.symbol), `${code}: 記号が残る`);
      equal(shown.startsWith(c.symbol), base.startsWith(c.symbol), `${code}: 記号の位置`);
    }
  }
});

// ─── (C) 静的 ────────────────────────────────────────────────────────────

test('(C) 静的：format.ts の formatPlainAmount は、フラグが偽の分岐が引数なしの toLocaleString()・真の分岐が en-US の3桁＋表示の区切り', () => {
  const src = code(read('utils', 'format.ts'));
  ok(/export function formatPlainAmount\(n: number\): string \{\n {2}if \(!regionalFormatsEnabled\) return n\.toLocaleString\(\);\n {2}return applySeparators\(n\.toLocaleString\('en-US', \{ maximumFractionDigits: 3 \}\), displaySeparators\);\n\}/.test(src));
  ok(/export function formatFixed2Amount\(n: number\): string \{\n {2}return applySeparators\(n\.toFixed\(2\), displaySeparators\);\n\}/.test(src));
  ok(/export function setRegionalFormatsEnabled\(enabled: boolean\): void \{\n {2}regionalFormatsEnabled = enabled === true;\n\}/.test(src));
  ok(/^let regionalFormatsEnabled = false;$/m.test(src), '初期値は偽（今の式）');
  ok(!/@\/config\/feature-flags/.test(src), 'format.ts は feature-flags を import しない（__DEV__ を使うので node のテストから読めなくなる）');
});

test('(C) 静的：画面の4か所が書式の関数を通る（カレンダーの外貨・レートの設定の換算の例・OCR の価格・Pro+ の地図の距離）', () => {
  const cal = read('app', '(tabs)', '(records)', 'calendar', 'index.tsx');
  ok(cal.includes('joinSymbolAndAmount(c, formatPlainAmount(item.foreign_amount))'));
  ok(/import \{ formatHomeAmount, formatPlainAmount, formatTripRate \} from '@\/utils\/format';/.test(cal));
  const setup = read('app', 'rate-setup.tsx');
  ok(setup.includes('joinSymbolAndAmount(c, c.decimals > 0 ? formatFixed2Amount(amt) : formatPlainAmount(amt))'));
  const home = read('app', '(tabs)', 'index.tsx');
  ok(home.includes('joinSymbolAndAmount(c, formatDisplayNumberText(selectedPrice))'));
  ok(home.includes("{isSelected ? '✓ ' : ''}{joinSymbolAndAmount(c, formatDisplayNumberText(p))}"));
  // OCR の価格を条件の判定・選択の比べに使う所は文字列のまま（表示の変換を通さない）
  ok(/const isSelected = p === selectedPrice;/.test(home));
  ok(/setSelectedPrice\(price\)/.test(home) && !/setSelectedPrice\([^)]*formatDisplayNumberText/.test(home));
  const map = read('app', 'proplus', 'map.tsx');
  ok(map.includes('place.distanceM != null ? formatDisplayNumberText(formatDistance(place.distanceM)) : null'));
});

/** `toLocaleString(`・`toFixed(`・`toPrecision(` を含む行の許可の表（ファイル・行に含まれる文字の形の組。行番号では書かない）。数を金額・レート・距離として利用者に見せない所と、書式の関数の中 */
const ALLOWED = [
  ['app/(tabs)/index.tsx', /l\.confidence\.toFixed\(/, '開発用の OCR の表示'],
  ['app/(tabs)/index.tsx', /nativeElapsedMs\.toFixed\(/, '開発用の OCR の表示'],
  ['app/translation-poc.tsx', /elapsedMs\.toFixed\(/, '開発用'],
  ['components/camera/CameraPreview.native.tsx', /zoomToMultiplier\(z\)\.toFixed\(/, 'ズームの倍率（1.5x。カメラの慣習で地域に依らない形）'],
  ['app/proplus/place-edit.tsx', /\.(?:lat|lng)\.toFixed\(/, '座標（入力欄と URL に入れる値。国際的に . の形）'],
  ['components/proplus/map-canvas.native.tsx', /\.(?:lat|lng)\.toFixed\(/, '座標（地図の key）'],
  ['lib/proplus/proplus-nav-core.ts', /v\.toFixed\(6\)/, '座標（外部の地図アプリの URL）'],
  ['lib/proplus/places-core.ts', /\(m \/ 1000\)\.toFixed\(1\)/, '距離（formatDistance の中。呼ぶ proplus/map.tsx が formatDisplayNumberText で小数点を置き換える）'],
  ['lib/proplus/attachments-screen-core.ts', /\(Math\.ceil\(\(bytes \/ BYTES_PER_MIB\) \* 10\) \/ 10\)\.toFixed\(1\)/, '添付の大きさ（formatMegabytes の中の MB の数。出す画面 proplus/attachments.tsx・attachments-detail.tsx が formatDisplayNumberText で小数点を置き換える）'],
];

function listFiles(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...listFiles(p));
    else if (/\.(ts|tsx)$/.test(name) && !/\.test\./.test(name)) out.push(p);
  }
  return out;
}

/** 許可の表に当たらない行を返す */
export function formatCallViolations(files) {
  const bad = [];
  for (const [rel, text] of files) {
    code(text).split('\n').forEach((line, i) => {
      if (!/toLocaleString\(|toFixed\(|toPrecision\(/.test(line)) return;
      if (!ALLOWED.some(([f, re]) => f === rel && re.test(line))) bad.push(`${rel}: ${line.trim()}`);
    });
  }
  return bad;
}

const SCAN_DIRS = ['app', 'components', 'lib'];
const realFiles = () => SCAN_DIRS.flatMap((d) => listFiles(join(SRC, d))).map((f) => [relative(SRC, f).replace(/\\/g, '/'), readFileSync(f, 'utf8')]);

test('(C) 静的：src/app・src/components・src/lib（テストを除く）で toLocaleString(・toFixed(・toPrecision( を含む行は、許可の表のどれかに当たる', () => {
  deepEqual(formatCallViolations(realFiles()), []);
});

test('(C) 静的：許可の表の行が実際にある（表が古くならない）。画面に引数なしの toLocaleString() が無い', () => {
  const files = realFiles();
  for (const [rel, re] of ALLOWED) {
    const hit = files.some(([f, text]) => f === rel && code(text).split('\n').some((l) => /toLocaleString\(|toFixed\(|toPrecision\(/.test(l) && re.test(l)));
    ok(hit, `${rel} ${re}`);
  }
  for (const [rel, text] of files) ok(!/toLocaleString\(\s*\)/.test(code(text)), `${rel}: 引数なしの toLocaleString()`);
});

test('(C) 静的：許可の表を抜ける書き換えを止める（画面に toLocaleString・toFixed・toPrecision を足す・元の式へ戻す）', () => {
  const files = realFiles();
  const withEdit = (rel, f) => files.map(([r, t]) => [r, r === rel ? f(lf(t)) : t]);
  const cases = [
    ['calendar：元の式（引数なし）へ戻す', 'app/(tabs)/(records)/calendar/index.tsx', (t) => t.replace('formatPlainAmount(item.foreign_amount)', 'item.foreign_amount.toLocaleString()')],
    ['calendar：ロケール指定の式を足す', 'app/(tabs)/(records)/calendar/index.tsx', (t) => t.replace('formatPlainAmount(item.foreign_amount)', "item.foreign_amount.toLocaleString('en-US')")],
    ['rate-setup：元の式へ戻す（toFixed）', 'app/rate-setup.tsx', (t) => t.replace('formatFixed2Amount(amt)', 'amt.toFixed(2)')],
    ['rate-setup：元の式へ戻す（toLocaleString）', 'app/rate-setup.tsx', (t) => t.replace('formatPlainAmount(amt)', 'amt.toLocaleString()')],
    ['index：価格を toFixed で整える', 'app/(tabs)/index.tsx', (t) => t.replace('formatDisplayNumberText(selectedPrice)', 'Number(selectedPrice).toFixed(2)')],
    ['map：距離を toFixed で作る', 'app/proplus/map.tsx', (t) => t.replace('formatDistance(place.distanceM)', '(place.distanceM / 1000).toFixed(1)')],
    ['components に toPrecision を足す', 'components/camera/CameraPreview.native.tsx', (t) => `${t}\nconst x = (1).toPrecision(3);`],
    ['lib に toLocaleString を足す', 'lib/proplus/places-core.ts', (t) => `${t}\nconst y = (1).toLocaleString();`],
  ];
  for (const [name, rel, f] of cases) {
    const before = files.find(([r]) => r === rel)[1];
    ok(lf(before) !== f(lf(before)), `${name}: 書き換えが当たっている`);
    ok(formatCallViolations(withEdit(rel, f)).length > 0, `${name}: 検出される`);
  }
});

test('(C) 静的：添付の大きさ（sizeMb）を出すのは proplus/attachments.tsx・attachments-detail.tsx だけで、必ず formatDisplayNumberText を通す（GX-18 と添付の画面の取り込みの時に足した）', () => {
  const core = 'lib/proplus/attachments-screen-core.ts';
  const users = realFiles().filter(([rel, text]) => /\.sizeMb\b/.test(code(text)) && rel !== core).map(([rel]) => rel).sort();
  // 期待の変更の理由（PP-07・決定18）：PDF・ファイルの大きさを、追加の画面（選んだ物）と検索の行にも出す。どれも formatDisplayNumberText を通す（下で確かめる）
  deepEqual(users, ['app/proplus/attachments-detail.tsx', 'app/proplus/attachments.tsx', 'lib/proplus/search-screen-core.ts']);
  // 画面で sizeMb を使うのは「null でないかの確認」と「formatDisplayNumberText へ渡す」の2通りだけ
  for (const [name, v] of [['attachments.tsx', 'row'], ['attachments-detail.tsx', 'detail']]) {
    const text = code(read('app', 'proplus', name));
    ok(text.includes(`t('proplus.attachments.row.size', { mb: formatDisplayNumberText(${v}.sizeMb) })`), `${name}: 大きさの文は formatDisplayNumberText を通した値で作る`);
    const uses = text.split('.sizeMb').length - 1;
    const guarded = text.split(`${v}.sizeMb !== null`).length - 1;
    const wrapped = text.split(`formatDisplayNumberText(${v}.sizeMb)`).length - 1;
    equal(wrapped, 1, `${name}: formatDisplayNumberText を通す所が1つ`);
    equal(uses, guarded + wrapped, `${name}: sizeMb をそのまま出す所が無い`);
  }
  const callers = realFiles().filter(([rel, text]) => /\bformatMegabytes\(/.test(code(text)) && rel !== core).map(([rel]) => rel);
  deepEqual(callers.sort(), ['app/proplus/attachments-add.tsx', 'lib/proplus/search-screen-core.ts'], 'formatMegabytes を core の外から直に呼ぶのは、追加の画面と検索の行だけ');
  const addScreen = code(read('app', 'proplus', 'attachments-add.tsx'));
  ok(addScreen.includes("t('proplus.attachments.row.size', { mb: formatDisplayNumberText(formatMegabytes(picked.byteSize)) })"), '追加の画面の大きさ');
  equal(addScreen.split('formatMegabytes(').length, addScreen.split('formatDisplayNumberText(formatMegabytes(').length, '追加の画面に、書式を通さない formatMegabytes が無い');
  ok(code(read('lib', 'proplus', 'search-screen-core.ts')).includes("t('proplus.attachments.row.size', { mb: opts.numberText?.(fact.sizeMb) ?? fact.sizeMb })"), '検索の行の大きさ');
  ok(code(read('app', 'proplus', 'search.tsx')).includes('numberText: formatDisplayNumberText }'), '検索の画面は数の書式を渡す');
  ok(code(read('lib', 'proplus', 'attachments-screen-core.ts')).includes('return (Math.ceil((bytes / BYTES_PER_MIB) * 10) / 10).toFixed(1);'), 'MB の数の式（切り上げ・小数1桁）');
});

test('(C) 静的：formatDistance を呼ぶのは proplus/map.tsx だけで、必ず formatDisplayNumberText を通す。places-core.ts は変えていない', () => {
  const users = realFiles().filter(([rel, text]) => /\bformatDistance\(/.test(code(text)) && rel !== 'lib/proplus/places-core.ts').map(([rel]) => rel);
  deepEqual(users, ['app/proplus/map.tsx']);
  const places = code(read('lib', 'proplus', 'places-core.ts'));
  ok(places.includes('if (m < 10000) return `${(m / 1000).toFixed(1)} km`;'), 'places-core.ts の距離の式は変えない（立入禁止の領域）');
});
