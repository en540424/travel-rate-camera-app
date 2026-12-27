/**
 * 旅行の作成画面（trip-create.tsx）の W-05 の指摘 B7・B8 の配線（画面本体は React なので静的に確かめる）。
 * - B7：既定の基準通貨の読み込みに期限（`watchDefaultHomeLoad`・`reduceHomeLoad`）。期限・失敗は「選んでください」の状態（候補なし・既定として保存しない）。期限の後に届いた結果は、まだ選んでいなければ使う
 * - B8：基準通貨が未選択の時は予算の記号を出さない。予算の入力例は基準通貨が円の時だけ「60000」
 */
import { equal, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const src = readFileSync(new URL('../app/trip-create.tsx', import.meta.url), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/^\s*\/\/.*$/gm, '')
  .replace(/\s\/\/.*$/gm, '');

test('B7：読み込みは期限つきの監視（watchDefaultHomeLoad）を通り、直接 loadDefaultHome を待たない。期限・失敗は reduceHomeLoad が「選んでください」にする', () => {
  ok(/watchDefaultHomeLoad\(\(\) => loadDefaultHome\(hasAnyTripData\), dispatchHomeLoad\)/.test(src));
  equal((src.match(/loadDefaultHome\(/g) ?? []).length, 1, 'loadDefaultHome を期限なしで呼んでいる');
  ok(/useReducer\(reduceHomeLoad, INITIAL_HOME_LOAD_STATE\)/.test(src));
  // 画面の外（useEffect の戻り値）で監視を止める
  ok(/useEffect\(\s*\(\) => watchDefaultHomeLoad\(/.test(src));
  // 期限が来る前に結果を待つ古い作り（結果を捨てる）には戻さない
  ok(!/loadDefaultHomeWithDeadline/.test(src));
  // 候補なし（none）・読めなかった（unreadable）・期限（undetermined）は選ぶ行を出す
  ok(/shouldShowHomeChooser\(homeLoad\.source\)/.test(src));
  ok(/const home: CurrencyCode \| null = homeLoad\.chosen \?\? homeLoad\.home;/.test(src));
  // 利用者の選択は reducer へ（期限の後に届いた結果が選択を覆さない）
  ok(/dispatchHomeLoad\(\{ type: 'chose', code \}\)/.test(src));
});

test('期限が来て選んだ基準通貨は既定として保存しない：保存の判定は読み込みの状態の source・resolved をそのまま渡す', () => {
  ok(/shouldPersistHome\(\{ source: homeLoad\.source, resolved: homeLoad\.home, chosen: home \}\)/.test(src));
  equal((src.match(/saveHomeCurrency\(/g) ?? []).length, 1, '既定の保存は shouldPersistHome の中の1か所だけ');
  ok(/if \(shouldPersistHome\([^)]*\)\) \{\s*await saveHomeCurrency\(home\);/.test(src));
});

test('国内の判定は isDomesticNewTrip を通る（currency === JPY・cur === JPY に戻さない）', () => {
  ok(/const isDomesticNew = isDomesticNewTrip\(currency, home\);/.test(src));
  ok(/const domestic = isDomesticNewTrip\(cur, home\);/.test(src));
  ok(!/\b(currency|cur|code) === 'JPY'/.test(src), '現地通貨が JPY かで国内を決めている');
  ok(!/currency === home/.test(src) && !/cur === home/.test(src), '判定を画面に直書きしている');
});

test('作成のボタンを押せる条件は canCreateTrip を通り、基準通貨・読み込み済みを渡す。ボタンは canCreate で止める（独立検品の低 1：参考レートの取得の途中も止める）', () => {
  ok(/const canCreate = canCreateTrip\(\{ loaded: homeLoad\.loaded, home, name, domestic: isDomesticNew, rateNum, budgetOk \}\);/.test(src));
  ok(/disabled=\{!canCreate \|\| isCreating \|\| fxc\.busy\}/.test(src));
  // 押した後の関数も、基準通貨が無い・読み込み前なら何もしない（二重の備え）
  ok(/if \(!homeLoad\.loaded \|\| home == null\) return;/.test(src));
  // canCreate を直書きの式に戻さない
  ok(!/const canCreate = homeLoad\.loaded/.test(src) && !/const canCreate = [^;]*name\.trim\(\)/.test(src));
});

test('設定の画面：基準通貨の保存の結果（成功・失敗）は defaultHomeAfterSave を通り、失敗を成功に見せない', () => {
  const settings = readFileSync(new URL('../app/settings.tsx', import.meta.url), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '')
    .replace(/\s\/\/.*$/gm, '');
  ok(/void saveHomeCurrency\(code\)\.then\(\(saved\) => \{\s*setDefaultHome\(\(cur\) => defaultHomeAfterSave\(saved, code, cur\)\);/.test(settings));
  equal((settings.match(/setDefaultHome\(\{/g) ?? []).length, 0, '保存の結果を見ずに選んだ通貨を出している');
  ok(/import \{ defaultHomeAfterSave, type DefaultHome \} from '@\/lib\/home-currency-default-core';/.test(settings));
});

test('B8：予算の記号は基準通貨が未選択なら出さない（円に落とさない）。入力例は円の時だけ 60000、円以外・未選択は空', () => {
  ok(/\{home != null \? homeSymbol\(home\) : ''\}/.test(src));
  ok(!/homeSymbol\(home \?\? 'JPY'\)/.test(src), '未選択でも円の記号を出している');
  ok(/placeholder=\{home === 'JPY' \? '60000' : ''\}/.test(src));
  ok(!/placeholder="60000"/.test(src));
});
