/**
 * GX-18 G1b「レートの入力が、入力例と桁違いの時の確認」の検証（設計書 §2-3-3・§4-9。発注者の決め：多言語の公開フラグの後ろ）。
 *
 * 守る物：
 *   (1) 判定の表（§4-9 の表を全部）と、通貨の表の全組（33×33）・倍率の全組での判定
 *   (2) 公開フラグが偽（今の本番）では確認が1つも出ない（全組）。画面の保存の流れは確認の分だけが足されていて、
 *       フラグが偽なら今までと同じ（静的）
 *   (3) 確認を出すだけ：レートの値・保存する値・保存済みの記録・旅行の manual_rate を書き換える処理が無い。保存を止めない（「このまま保存」で保存する）
 *   (4) 文言は辞書のキー（13言語）・為替の取得（src/lib/fx/）・外部への通信を足さない（目安は端末の中の表だけ）
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { register } from 'node:module';
import { join } from 'node:path';
import { test } from 'node:test';

register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const R = await import('./rate-check-core.ts');
const C = await import('../constants/currencies.ts');
const { DICTIONARIES } = await import('../i18n/dict/index.ts');

const { checkRateAgainstExample: check, rateCheckPromptFor: promptFor, RATE_CHECK_FACTOR } = R;

// ─── (1) §4-9 の表 ─────────────────────────────────────────────────────

test('§4-9 の表：checkRateAgainstExample（全行）', () => {
  equal(RATE_CHECK_FACTOR, 100);
  const rows = [
    [152.5, '150', null],
    [15, '150', null],
    [1.5, '150', 'farBelow'], // 比 0.01・境目
    [11, '0.11', 'farAbove'], // 比 100・境目（Node で 11 / 0.11 === 100）
    [0.0011, '0.11', 'farBelow'],
    [17.25, '18000', 'farBelow'],
    [17250, '18000', null],
    [1.45, '1400', 'farBelow'],
  ];
  equal(11 / 0.11, 100, '設計書の前提：境目の割り算');
  for (const [v, e, want] of rows) equal(check(v, e), want, `${v} / ${e}`);
  for (const v of [0, -1, NaN, Infinity, -Infinity]) equal(check(v, '150'), null, `value=${v}`);
  for (const e of [null, undefined, '', 'abc', '0', '-1', ' ', 'NaN', 'Infinity']) equal(check(5, e), null, `example=${JSON.stringify(e)}`);
  equal(check(5, '150', 10), 'farBelow', '比 0.033 ≤ 0.1');
  // 値の型が違う呼び出しでも落ちない
  for (const v of ['5', null, undefined, {}, []]) equal(check(v, '150'), null);
  // 閾値が不正（1 以下・非数）なら確認を出さない（全部に確認が出る事故を避ける）
  for (const f of [1, 0, -5, NaN, Infinity]) equal(check(1000, '150', f), null, `factor=${f}`);
});

test('境目：ちょうど 100 倍・1/100（含む）と、その内側・外側', () => {
  equal(check(100, '1'), 'farAbove');
  equal(check(99.99, '1'), null);
  equal(check(0.01, '1'), 'farBelow');
  equal(check(0.0101, '1'), null);
  equal(check(1, '1'), null);
  equal(check(1, '0.01'), 'farAbove');
  equal(check(1, '100'), 'farBelow');
});

// ─── 通貨の表の全組 ──────────────────────────────────────────────────────

const CODES = Object.keys(C.CURRENCIES);
const HOMES = (local) => CODES.filter((h) => h !== local);

test('全組：33 通貨 × 33 通貨（国内を除く）× 倍率。入力例は通貨の表から。判定は倍率どおり（境目を避けた倍率）', (t) => {
  ok(CODES.length >= 33);
  // 境目（ちょうど 100 倍）を避けた倍率。期待値は倍率から直接決める（判定の式とは別に）
  const FACTORS = [
    [1000, 'farAbove'], [101, 'farAbove'], [300, 'farAbove'],
    [99, null], [50, null], [10, null], [2, null], [1, null], [0.5, null], [0.1, null], [1 / 50, null], [1 / 99, null],
    [1 / 101, 'farBelow'], [1 / 300, 'farBelow'], [1 / 1000, 'farBelow'], [1 / 1e6, 'farBelow'],
  ];
  let n = 0;
  for (const local of CODES) {
    for (const home of HOMES(local)) {
      const example = C.getRateInputExampleForHome(local, home);
      const e = Number(example);
      ok(Number.isFinite(e) && e > 0, `${local}→${home} の入力例 ${example}`);
      for (const [k, want] of FACTORS) {
        const p = promptFor({
          enabled: true, value: e * k, local, home, isKnownCurrency: C.isCurrencyCode, exampleFor: C.getRateInputExampleForHome,
        });
        equal(p === null ? null : p.check, want, `${local}→${home} 入力例 ${example} × ${k}`);
        if (p) equal(p.example, example);
        n++;
      }
    }
  }
  equal(n, CODES.length * (CODES.length - 1) * FACTORS.length);
  t.diagnostic(`ℹ 全組：${n} 件`);
});

test('§2-3-3 の例（通貨の表の今の値）：USD→JPY・KRW→JPY・EUR→IDR・USD→KRW', () => {
  const run = (local, home, value) =>
    promptFor({ enabled: true, value, local, home, isKnownCurrency: C.isCurrencyCode, exampleFor: C.getRateInputExampleForHome });
  equal(run('USD', 'JPY', 152.5), null);
  equal(run('USD', 'JPY', 1.5).check, 'farBelow');
  equal(run('USD', 'JPY', 1.5).example, '150');
  equal(run('KRW', 'JPY', 11).check, 'farAbove');
  equal(run('KRW', 'JPY', 11).example, '0.11');
  equal(C.getRateInputExampleForHome('EUR', 'IDR'), '18000', '設計書：175 ÷ 0.0095 を有効数字2桁');
  equal(run('EUR', 'IDR', 17.25).check, 'farBelow');
  equal(run('EUR', 'IDR', 17250), null);
  equal(C.getRateInputExampleForHome('USD', 'KRW'), '1400', '設計書：150 ÷ 0.11');
  equal(run('USD', 'KRW', 1.45).check, 'farBelow');
});

test('目安を使わない時は null：同じ通貨（国内）・表に無い通貨・どちらかが無い', () => {
  const base = { enabled: true, value: 1e9, isKnownCurrency: C.isCurrencyCode, exampleFor: C.getRateInputExampleForHome };
  equal(promptFor({ ...base, local: 'USD', home: 'USD' }), null);
  equal(promptFor({ ...base, local: 'JPY', home: 'JPY' }), null);
  equal(promptFor({ ...base, local: 'XXX', home: 'JPY' }), null);
  equal(promptFor({ ...base, local: 'USD', home: 'XXX' }), null);
  equal(promptFor({ ...base, local: null, home: 'JPY' }), null);
  equal(promptFor({ ...base, local: 'USD', home: undefined }), null);
  equal(promptFor({ ...base, local: 'USD', home: 'JPY' })?.check, 'farAbove', '対照：通貨が揃えば出る');
  // 入力例を作る関数が例外・不正な文字列を返す時は出さない
  equal(promptFor({ ...base, local: 'USD', home: 'JPY', exampleFor: () => { throw new Error('x'); } }), null);
  equal(promptFor({ ...base, local: 'USD', home: 'JPY', exampleFor: () => 'abc' }), null);
  equal(promptFor({ ...base, local: 'USD', home: 'JPY', exampleFor: () => '0' }), null);
});

// ─── (2) 公開フラグが偽なら確認は1つも出ない ─────────────────────────────

test('公開フラグが偽（enabled が true でない）：全組で確認が出ない（桁違いの値でも）', (t) => {
  let n = 0;
  for (const enabled of [false, undefined, null, 0, 1, 'true', {}]) {
    for (const local of CODES) {
      for (const home of HOMES(local)) {
        const e = Number(C.getRateInputExampleForHome(local, home));
        for (const k of [1000, 1 / 1000, 1e9, 1e-9]) {
          equal(
            promptFor({ enabled, value: e * k, local, home, isKnownCurrency: C.isCurrencyCode, exampleFor: C.getRateInputExampleForHome }),
            null,
            `enabled=${String(enabled)} ${local}→${home}`,
          );
          n++;
        }
      }
    }
  }
  t.diagnostic(`ℹ フラグが偽の全組：${n} 件で確認 0`);
  equal(n, 7 * CODES.length * (CODES.length - 1) * 4);
});

// ─── 静的：画面 ─────────────────────────────────────────────────────────

const SRC = join(import.meta.dirname, '..');
const lf = (s) => s.replace(/\r\n/g, '\n');
const code = (s) => lf(s).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const readCode = (...p) => code(readFileSync(join(SRC, ...p), 'utf8'));
function listFiles(dir) {
  const out = [];
  for (const d of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, d.name);
    if (d.isDirectory()) out.push(...listFiles(p));
    else if (/\.(ts|tsx)$/.test(d.name) && !/\.d\.ts$/.test(d.name)) out.push(p);
  }
  return out;
}
const rel = (f) => f.replace(/\\/g, '/').split('/src/')[1];

const SCREENS = ['rate-setup.tsx', 'trip-create.tsx', 'trip-edit.tsx'];

test('静的：3画面の確認は多言語の公開フラグの後ろ（enabled は SHOW_MULTILINGUAL_UI || DEV_MULTILINGUAL_PREVIEW）', () => {
  for (const f of SCREENS) {
    const src = readCode('app', f);
    ok(src.includes("import { DEV_MULTILINGUAL_PREVIEW, SHOW_MULTILINGUAL_UI } from '@/config/feature-flags';"), f);
    ok(src.includes('const RATE_CHECK_ENABLED = SHOW_MULTILINGUAL_UI || DEV_MULTILINGUAL_PREVIEW;'), `${f}: src/i18n/index.ts の MULTILINGUAL と同じ式`);
    equal(src.match(/rateCheckPromptFor</g).length, 1, `${f}: 確認を決める呼び出しは1か所`);
    ok(/enabled: RATE_CHECK_ENABLED,/.test(src), `${f}: enabled はフラグ`);
    ok(!/enabled:\s*true/.test(src), `${f}: enabled を真に固定しない`);
  }
  // フラグ自体は読むだけ（値を変えない）
  const flags = readCode('config', 'feature-flags.ts');
  ok(/export const SHOW_MULTILINGUAL_UI = false;/.test(flags));
  ok(/export const DEV_MULTILINGUAL_PREVIEW = __DEV__ \|\| STANDALONE_DEV;/.test(flags));
});

test('静的：確認は保存の前（保存の DB の関数より前）にあり、確認の中で値・保存を書き換えない。「このまま保存」は今の保存の処理を呼ぶ', () => {
  const body = (src, from, to) => {
    const i = src.indexOf(from);
    ok(i >= 0, from);
    const j = src.indexOf(to, i);
    ok(j > i, to);
    return src.slice(i, j);
  };
  const setup = readCode('app', 'rate-setup.tsx');
  const create = readCode('app', 'trip-create.tsx');
  const edit = readCode('app', 'trip-edit.tsx');
  // 確認の前の本文（保存の DB の関数の呼び出しが無い）
  const before = [
    body(setup, 'function handleSavePress()', 'async function handleSave()'),
    body(create, 'async function handleCreate(', 'creatingRef.current = true;'),
    body(edit, 'async function doSave(', 'try {'),
  ];
  for (const b of before) {
    ok(/rateCheckPromptFor</.test(b), '確認を決める呼び出しが保存より前にある');
    ok(!/\b(saveRate|editTrip|createTrip|endCurrentAndCreateTrip|switchTrip)\(/.test(b.replace(/void handle(Save|Create)\([^)]*\)|void doSave\([^)]*\)/g, '')), '保存の DB の関数をここで呼ばない');
  }
  // 確認の Alert の中身（prompt の判定から return まで）：値・保存を書き換える処理が無い
  const alerts = [
    body(setup, 'if (prompt) {', 'return;'),
    body(create, 'if (prompt) {', 'return;'),
    body(edit, 'if (prompt) {', 'return;'),
  ];
  for (const a of alerts) {
    ok(/t\('rateCheck\.title'\)/.test(a) && /t\('rateCheck\.fix'\)/.test(a) && /t\('rateCheck\.saveAnyway'\)/.test(a));
    ok(/style: 'cancel'/.test(a), '「直す」は何もしないで閉じる');
    ok(!/setRate\(|setBudget\(|setCurrency\(|saveRate\(|editTrip\(|createTrip\(|manual_rate|router\./.test(a), '値・保存済みの値を書き換えない');
  }
  ok(/onPress: \(\) => \{ void handleSave\(\); \}/.test(alerts[0]), 'rate-setup：このまま保存＝今の handleSave');
  ok(/onPress: \(\) => \{ void handleCreate\(endCurrent, true\); \}/.test(alerts[1]), 'trip-create：このまま保存＝確認済みで handleCreate（無料版の終了の経路 endCurrent も引き継ぐ）');
  ok(/onPress: \(\) => \{ void doSave\(true\); \}/.test(alerts[2]), 'trip-edit：このまま保存＝確認済みで doSave');
  // 判定には画面が持つ値（入力したレート r・rateNum）をそのまま渡す（直した値ではない）
  ok(/value: rateNum,/.test(setup));
  ok(/value: r,/.test(create) && /value: r,/.test(edit));
  // 確認済みの再入では確認を出さない・国内（レートが無い）では出さない
  ok(/if \(!rateConfirmed && !domestic\) \{/.test(create));
  // PX-05：自動の旅行は、手で入れた値を書く時（入口が出せない間）だけ確認を出す。自動の値の1行だけの時は出さない
  ok(/if \(\(!autoTrip \|\| manualEntry\) && !rateConfirmed && cur !== homeCurrency && /.test(edit));
  // ボタンから呼ばれるのは確認を通る関数（rate-setup）。trip-create・trip-edit は呼び出しの形が今まで通り
  ok(/onPress=\{handleSavePress\}/.test(setup));
  ok(/onPress=\{\(\) => \{ void handleCreate\(\); \}\}/.test(create));
  // 無料版の上限のシートに着いた時は、レートの確認は済んでいる（確認を通った・確認済みで進んだ）ので、同じ確認を二度出さない
  ok(/onEndCurrent=\{\(\) => \{ setShowTripLimitSheet\(false\); void handleCreate\(true, true\); \}\}/.test(create));
  ok(/onPress=\{handleSave\}/.test(edit));
  ok(/function handleSave\(\) \{\s*if \(!canSave\) return;/.test(edit), 'trip-edit の handleSave は今のまま');
  // フラグが偽の時：確認の分岐は rateCheckPromptFor が null を返すだけで、保存の関数は今と同じ引数なしで呼ばれる
  ok(/return handleSave\(\);/.test(setup));
});

test('静的：trip-edit は保存済みのレートを触っていない時（開いた時の文字列・通貨のまま）は確認を出さない', () => {
  const edit = readCode('app', 'trip-edit.tsx');
  ok(/const initialRateTextRef = useRef\(''\);/.test(edit));
  ok(/initialRateTextRef\.current = savedRateText;/.test(edit));
  ok(/shouldCheckRate\(\{ rateText: rate, openedRateText: initialRateTextRef\.current, currency: cur, openedCurrency: origCurrencyRef\.current \}\)/.test(edit));
});

// ─── 触っていないレートは確認しない（rate-setup も trip-edit と同じ扱い） ──────────────

test('shouldCheckRate の表：開いた時のまま／1文字でも変えた／空→入力／変えて戻した／通貨が変わった', () => {
  const { shouldCheckRate: should } = R;
  const rows = [
    // [開いた時の欄, 今の欄, 開いた時の通貨, 今の通貨, 期待, 説明]
    ['11', '11', 'KRW', 'KRW', false, '開いた時のまま（保存済みのレート 11 を触らずに保存）'],
    ['11', '110', 'KRW', 'KRW', true, '1文字足した'],
    ['11', '1', 'KRW', 'KRW', true, '1文字消した'],
    ['11', '12', 'KRW', 'KRW', true, '1文字変えた'],
    ['11', '11.0', 'KRW', 'KRW', true, '値は同じでも文字列が違えば触った扱い'],
    ['', '', 'USD', 'USD', false, '空のまま（保存できない欄。確認の判定の対象外）'],
    ['', '1.5', 'USD', 'USD', true, '空→入力'],
    ['11', '', 'KRW', 'KRW', true, '入力→空'],
    ['11', '110', 'KRW', 'KRW', true, '変えた'],
    ['11', '11', 'KRW', 'USD', true, '文字列は同じでも通貨が変わった（trip-edit）'],
    ['', '', 'USD', 'EUR', true, '空のままでも通貨が変わった'],
    ['4,825', '4,825', 'EUR', 'EUR', false, '端末の小数点で書いた初期値のまま'],
    ['11', '11 ', 'KRW', 'KRW', true, '末尾に空白を足した（空白を除いて比べない。文字列が違えば触った扱い）'],
    ['11', ' 11', 'KRW', 'KRW', true, '先頭に空白を足した'],
    ['11 ', '11', 'KRW', 'KRW', true, '空白を消した'],
    ['', ' ', 'USD', 'USD', true, '空 → 空白だけ'],
    ['11', '11 ', 'KRW', 'KRW', true, '末尾に改行しない空白を足した'],
  ];
  for (const [o, r, oc, c, want, why] of rows) {
    equal(should({ rateText: r, openedRateText: o, currency: c, openedCurrency: oc }), want, why);
  }
  // 変えて元に戻したら触っていない
  let text = '11';
  const opened = text;
  text = '110';
  equal(should({ rateText: text, openedRateText: opened, currency: 'KRW', openedCurrency: 'KRW' }), true);
  text = '11';
  equal(should({ rateText: text, openedRateText: opened, currency: 'KRW', openedCurrency: 'KRW' }), false);
});

test('保存済みのレートを触らずに保存：フラグが真でも確認なし。触って桁違いにした時は確認あり／フラグが偽は常に確認なし（rate-setup の流れを純粋関数で再現）', () => {
  // rate-setup の handleSavePress の判定：shouldCheckRate && rateCheckPromptFor。KRW の旅行（基準 JPY）の保存済みのレート 11（100ウォンあたり。目安 0.11 の 100 倍）
  const flow = (enabled, openedText, text, local = 'KRW', home = 'JPY') => {
    const value = Number(text);
    if (!R.shouldCheckRate({ rateText: text, openedRateText: openedText, currency: local, openedCurrency: local })) return null;
    return promptFor({ enabled, value, local, home, isKnownCurrency: C.isCurrencyCode, exampleFor: C.getRateInputExampleForHome });
  };
  ok(promptFor({ enabled: true, value: 11, local: 'KRW', home: 'JPY', isKnownCurrency: C.isCurrencyCode, exampleFor: C.getRateInputExampleForHome }), '前提：11 は桁違いの値（触れば確認が出る）');
  equal(flow(true, '11', '11'), null, '触らずに保存：確認なし');
  ok(flow(true, '11', '110'), '触って（110）桁違い：確認あり');
  ok(flow(true, '', '11'), '空→11：確認あり');
  equal(flow(true, '0.11', '0.11'), null);
  for (const [o, t] of [['11', '11'], ['11', '110'], ['', '11'], ['11', '0.0011']]) equal(flow(false, o, t), null, `フラグが偽：${o}→${t} は常に確認なし`);
});

test('静的：rate-setup は開いた時の文字列・通貨と比べる（通貨はこの画面では変わらない）。フラグが偽の時の流れは今のまま', () => {
  const setup = readCode('app', 'rate-setup.tsx');
  ok(/import \{ rateCheckPromptFor, shouldCheckRate \} from '@\/utils\/rate-check-core';/.test(setup));
  ok(/const \[openedRateText\] = useState\(\s*activeTrip && activeTrip\.manual_rate > 0 \? formatNumberForInput\(activeTrip\.manual_rate, deviceDecimalSeparator\(\)\) : '',?\s*\);/.test(setup), '開いた時の文字列は、欄の初期値と同じ式');
  ok(/const \[rate, setRate\] = useState\(openedRateText\);/.test(setup));
  ok(/const \[openedCurrency\] = useState<string>\(currency\);/.test(setup));
  // W-10b2・小-15：手入力の欄が無い間（`backOnly`＝国内か、自動の旅行で欄を出さない間）は確認を出さない。入口を出せない間の `backOnly` は `isJpy` と同じ（`!isJpy` が既にあるので同じ流れ）
  ok(/if \(activeTrip && !isJpy && !backOnly && validRate && shouldCheckRate\(\{ rateText: rate, openedRateText, currency, openedCurrency \}\)\) \{/.test(setup));
  // 通貨はこの画面では切り替えない：旅行の通貨から決まる値だけ
  ok(/const currency = activeTrip\?\.base_currency \?\? 'USD';/.test(setup));
  ok(!/setCurrency|requestCurrencyPick|currency-select|handleCurrencyChange/.test(setup), '通貨を変える手段が無い');
  // 欄を書き換える所は setRate だけ（開いた時の文字列は state のまま変えない）
  // W-10b：欄を書き換える呼び出しは、自動の旅行を手動へ切り替える時の初期値（handleDecide・handleShowManual）だけ。それ以外は onChangeText={setRate} の参照だけ
  const fxStart = setup.indexOf('function showNotice(');
  const fxEnd = setup.indexOf('if (!activeTrip) {\n    return (');
  ok(fxStart > 0 && fxEnd > fxStart, 'W-10b の関数のかたまりが見つかる');
  equal((setup.slice(fxStart, fxEnd).match(/\bsetRate\(/g) ?? []).length, 2, 'setRate の呼び出しは handleDecide・handleShowManual の2つ');
  equal(((setup.slice(0, fxStart) + setup.slice(fxEnd)).match(/\bsetRate\(/g) ?? []).length, 0, 'それ以外に setRate の呼び出しは無い');
  ok(/onChangeText=\{setRate\}/.test(setup));
  equal((setup.match(/\bsetOpenedRateText\b|\bsetOpenedCurrency\b/g) ?? []).length, 0, '開いた時の値を後から書き換えない');
  // フラグが偽の流れ：確認が無ければ今の保存の関数をそのまま呼ぶ
  ok(/return handleSave\(\);/.test(setup));
});

// ─── 保存のボタンの処理の形（確認の前に保存しない・保存の関数を呼ぶ所の数を固定） ───────────────

/**
 * 画面の保存の流れの形の違反を数える（違反の説明の配列。空なら合格）。
 *  - `fn`：確認を通る保存の関数の名前（rate-setup＝handleSave・trip-create＝handleCreate・trip-edit＝doSave）
 *  - `head`：確認を決める関数の先頭の印（この印から最初の `rateCheckPromptFor<` までが「確認の前」）
 *  - `calls`：`fn(` の呼び出し（定義を除く）の数。内訳は `shapes`（呼び出しの文字列と数）で固定する
 */
function saveFlowViolations(src, { fn, head, shapes }) {
  const out = [];
  const callRe = new RegExp(`(?<!function )\\b${fn}\\(`, 'g');
  const total = (src.match(callRe) ?? []).length;
  const want = shapes.reduce((a, [, n]) => a + n, 0);
  if (total !== want) out.push(`${fn}( の呼び出しが ${total} か所（期待 ${want}）`);
  for (const [text, n] of shapes) {
    const got = src.split(text).length - 1;
    if (got !== n) out.push(`「${text}」が ${got} か所（期待 ${n}）`);
  }
  // 確認の前（関数の先頭から最初の rateCheckPromptFor< まで）に保存の関数を呼ばない
  const h = src.indexOf(head);
  const p = src.indexOf('rateCheckPromptFor<', h);
  if (h < 0 || p < 0) out.push(`${head} または rateCheckPromptFor< が無い`);
  else if (new RegExp(callRe.source).test(src.slice(h + head.length, p))) out.push(`確認の前（${head} から rateCheckPromptFor< の間）で ${fn}( を呼んでいる`);
  // 確認が出る時は、Alert を出したら return する（保存に落ちない）
  if (!/if \(prompt\) \{[\s\S]*?\],\s*\);\s*return;\s*\}/.test(src)) out.push('if (prompt) { … Alert.alert(…); return; } の形が無い');
  return out;
}

const FLOWS = {
  'rate-setup.tsx': {
    fn: 'handleSave',
    head: 'function handleSavePress() {',
    // 確認なしの道（return handleSave();）1・「このまま保存」の道 1
    shapes: [['return handleSave();', 1], ['{ void handleSave(); }', 1]],
  },
  'trip-create.tsx': {
    fn: 'handleCreate',
    head: 'async function handleCreate(',
    // ボタン 1・「このまま保存」（endCurrent を引き継ぐ）1・無料版の上限の「終了して作成」（確認は済み）1
    shapes: [['onPress={() => { void handleCreate(); }}', 1], ['{ void handleCreate(endCurrent, true); }', 1], ['void handleCreate(true, true);', 1]],
  },
  'trip-edit.tsx': {
    fn: 'doSave',
    head: 'async function doSave(',
    // 「このまま保存」1・通貨の変更の確認の「はい」1・通貨が同じ時 1
    shapes: [['{ void doSave(true); }', 1], ['{ void doSave(); }', 1], ['      void doSave();', 1]],
  },
};

test('静的：保存のボタンの処理は、確認の前に保存の関数を呼ばない。保存の関数を呼ぶ所の数（確認なしの道・「このまま保存」の道）を固定', () => {
  for (const f of SCREENS) {
    const v = saveFlowViolations(readCode('app', f), FLOWS[f]);
    deepEqual(v, [], `${f}: ${v.join(' / ')}`);
  }
});

test('変異：確認の前に保存する・保存を二重にする・確認で止めない書き換えは、3画面とも検査が落ちる', (t) => {
  const rows = [];
  const mutations = {
    'rate-setup.tsx': [
      ['handleSavePress の先頭に void handleSave();', (s) => s.replace('function handleSavePress() {', 'function handleSavePress() {\n    void handleSave();')],
      ['確認なしの道を二重に', (s) => s.replace('return handleSave();', 'void handleSave();\n    return handleSave();')],
      ['「このまま保存」で二重に', (s) => s.replace('{ void handleSave(); }', '{ void handleSave(); void handleSave(); }')],
      ['確認を出した後に return しない', (s) => s.replace(/(\],\s*\);)\s*return;(\s*\})/, '$1$2')],
      ['確認の判定の前に確認なしの保存', (s) => s.replace('if (activeTrip && !isJpy && !backOnly && validRate &&', 'if (!validRate) void handleSave();\n    if (activeTrip && !isJpy && validRate &&')],
    ],
    'trip-create.tsx': [
      ['handleCreate の先頭に void handleCreate(endCurrent, true);（確認済みで再入＝確認を飛ばして作成）', (s) => s.replace('const nm = name.trim();\n    if (!nm) return;\n    const cur = currency;\n    if (!homeLoad', 'void handleCreate(endCurrent, true);\n    const nm = name.trim();\n    if (!nm) return;\n    const cur = currency;\n    if (!homeLoad')],
      ['ボタンから二重に', (s) => s.replace('onPress={() => { void handleCreate(); }}', 'onPress={() => { void handleCreate(); void handleCreate(true, true); }}')],
      ['確認を出した後に return しない', (s) => s.replace(/(\],\s*\);)\s*return;(\s*\})/, '$1$2')],
      ['「このまま保存」で確認済みを引き継がない', (s) => s.replace('{ void handleCreate(endCurrent, true); }', '{ void handleCreate(endCurrent); }')],
    ],
    'trip-edit.tsx': [
      ['doSave の先頭に void doSave(true);', (s) => s.replace('async function doSave(rateConfirmed = false) {', 'async function doSave(rateConfirmed = false) {\n    void doSave(true);')],
      ['handleSave の通貨が同じ道を二重に', (s) => s.replace('      void doSave();', '      void doSave();\n      void doSave(true);')],
      ['確認を出した後に return しない', (s) => s.replace(/(\],\s*\);)\s*return;(\s*\})/, '$1$2')],
    ],
  };
  for (const f of SCREENS) {
    const src = readCode('app', f);
    deepEqual(saveFlowViolations(src, FLOWS[f]), [], `${f}: 元の形は合格`);
    for (const [name, mutate] of mutations[f]) {
      const mutated = mutate(src);
      ok(mutated !== src, `${f}: 変異「${name}」が当たっていない（置換の元の文字列が無い）`);
      const v = saveFlowViolations(mutated, FLOWS[f]);
      rows.push(`${f} | ${name} | ${v.length > 0 ? '止まった' : '抜けた'}`);
      ok(v.length > 0, `${f}: 変異「${name}」で検査が落ちない`);
    }
  }
  t.diagnostic(`ℹ 保存の流れの変異 ${rows.length} 件\n${rows.map((r) => `  ${r}`).join('\n')}`);
});

test('変異：trip-edit・rate-setup で、触っていない時の確認の抜けを戻す書き換えは静的検査が落ちる', () => {
  const edit = readCode('app', 'trip-edit.tsx');
  const setup = readCode('app', 'rate-setup.tsx');
  const mutants = [
    ['rate-setup：shouldCheckRate を外して毎回確認の判定に入る', setup.replace(' && shouldCheckRate({ rateText: rate, openedRateText, currency, openedCurrency })', '')],
    ['rate-setup：開いた時の文字列を欄の今の値にする', setup.replace('shouldCheckRate({ rateText: rate, openedRateText, currency, openedCurrency })', 'shouldCheckRate({ rateText: rate, openedRateText: rate, currency, openedCurrency })')],
    ['trip-edit：通貨の比べを落とす', edit.replace('currency: cur, openedCurrency: origCurrencyRef.current', 'currency: cur, openedCurrency: cur')],
  ];
  const patterns = [
    /if \(activeTrip && !isJpy && validRate && shouldCheckRate\(\{ rateText: rate, openedRateText, currency, openedCurrency \}\)\) \{/,
    /if \(activeTrip && !isJpy && validRate && shouldCheckRate\(\{ rateText: rate, openedRateText, currency, openedCurrency \}\)\) \{/,
    /shouldCheckRate\(\{ rateText: rate, openedRateText: initialRateTextRef\.current, currency: cur, openedCurrency: origCurrencyRef\.current \}\)/,
  ];
  mutants.forEach(([name, src], i) => {
    const orig = i < 2 ? setup : edit;
    ok(src !== orig, `${name}: 当たっている`);
    ok(!patterns[i].test(src), `${name}: 静的検査が落ちる`);
  });
});

test('静的：確認の値・目安は端末の小数点で書く（入力欄と同じ形）。文言は辞書のキー（日本語の直書きが無い）', () => {
  for (const f of SCREENS) {
    const src = readCode('app', f);
    ok(/value: localizeNumberText\(String\((rateNum|r)\), deviceDecimalSeparator\(\)\),/.test(src), f);
    ok(/example: localizeNumberText\(prompt\.example, deviceDecimalSeparator\(\)\),/.test(src), f);
    // 追加した確認のブロックに日本語の文字が無い
    const i = src.indexOf('rateCheckPromptFor<');
    const block = src.slice(i, i + 1200);
    ok(!/[぀-ヿ一-鿿]/.test(block), `${f}: 確認の所に日本語の直書きが無い`);
  }
});

test('静的：為替の取得（src/lib/fx/）・外部への通信を足していない。純粋のファイルは import を持たない', () => {
  const core = readCode('utils', 'rate-check-core.ts');
  ok(!/^import\s/m.test(core), 'rate-check-core.ts は import を持たない');
  ok(!/\bfetch\s*\(|XMLHttpRequest|WebSocket|@\/lib\/fx|https?:\/\//.test(core));
  for (const f of SCREENS) {
    const src = readCode('app', f);
    // W-10b：旅行の画面が取り込める為替の部品は、画面の状態を決める純粋な核2つだけ（取得・保存の側は取り込まない）
    const fxImports = [...src.matchAll(/from '(@\/lib\/fx\/[^']+)'/g)].map((m) => m[1]);
    for (const spec of fxImports) ok(['@/lib/fx/fx-screen-core', '@/lib/fx/fx-trip-screen-core'].includes(spec), `${f}: ${spec} を取り込まない`);
    ok(!/lib\/fx\//.test(src.replace(/from '@\/lib\/fx\/[^']+'/g, '')), `${f}: 為替の取得を使わない`);
    ok(!/\bfetch\s*\(/.test(src), `${f}: 通信しない`);
  }
  // rate-check-core を使うのは3画面だけ（他の保存の経路・ストア・DB に入れていない）
  const users = listFiles(SRC)
    .filter((f) => !/\.test\./.test(f) && /rate-check-core/.test(lf(readFileSync(f, 'utf8'))))
    .map(rel)
    .sort();
  deepEqual(users, ['app/rate-setup.tsx', 'app/trip-create.tsx', 'app/trip-edit.tsx']);
});

// ─── 文言：13言語 ───────────────────────────────────────────────────────

test('辞書：rateCheck の4キーが13言語にあり、body は {value}・{example} を持つ（全言語で同じ引数）', () => {
  const langs = Object.keys(DICTIONARIES);
  equal(langs.length, 13);
  for (const lang of langs) {
    const d = DICTIONARIES[lang];
    for (const k of ['title', 'body', 'fix', 'saveAnyway']) {
      ok(typeof d[`rateCheck.${k}`] === 'string' && d[`rateCheck.${k}`].trim() !== '', `${lang} rateCheck.${k}`);
    }
    const body = d['rateCheck.body'];
    equal((body.match(/\{value\}/g) ?? []).length, 1, `${lang} {value}`);
    equal((body.match(/\{example\}/g) ?? []).length, 1, `${lang} {example}`);
    equal(body.replace(/\{value\}|\{example\}/g, '').match(/\{[^}]*\}/g), null, `${lang}: 他の引数が無い`);
  }
  // 確認は「直す」「このまま保存」の2択：ja の文
  equal(DICTIONARIES.ja['rateCheck.fix'], '直す');
  equal(DICTIONARIES.ja['rateCheck.saveAnyway'], 'このまま保存');
});

test('辞書：rateCheck のキーは各言語の辞書の末尾の区切り「// --- rateCheck (GX18-G1b) ---」の下にだけある', () => {
  const dir = join(SRC, 'i18n', 'dict');
  for (const lang of Object.keys(DICTIONARIES)) {
    const src = lf(readFileSync(join(dir, `${lang}.ts`), 'utf8'));
    const i = src.indexOf('// --- rateCheck (GX18-G1b) ---');
    ok(i > 0, lang);
    const after = src.slice(i);
    equal((after.match(/'rateCheck\./g) ?? []).length, 4, lang);
    equal((src.match(/'rateCheck\./g) ?? []).length, 4, `${lang}: 区切りの外にキーが無い`);
  }
});
