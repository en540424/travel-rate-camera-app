/**
 * GX-18 U4B「入力と表示の公開フラグの組の守り」の静的な試験（`node --test src/config/feature-flags-pair.test.mjs`）。
 *
 * 入力の小数点（と G2 の貼り付けの書式）は `SHOW_MULTILINGUAL_UI`、表示の桁区切り・小数点は `SHOW_REGIONAL_FORMATS` の後ろにある。
 * **片方だけ true にすると、表示が `1.234,56` で入力欄は `.`、またはその逆になる**（設計書 §2-14・N5 と同じ種類の食い違い）。
 * 2つの公開フラグは**同じ値**でなければならない（同時に切り替える）。ここはその守り。**フラグの値は変えない**（読むだけ。両方 true にする時も通る）。
 *
 *   U4B-1  2つのフラグが、真偽値の直書きで1回ずつ宣言され、同じ値
 *   U4B-2  効く条件の形が対になっている：入力側 `SHOW_MULTILINGUAL_UI || DEV_MULTILINGUAL_PREVIEW`・表示側 `SHOW_REGIONAL_FORMATS || DEV_MULTILINGUAL_PREVIEW`
 *          （開発の Build の条件〈`DEV_MULTILINGUAL_PREVIEW`〉も同じ）
 *   U4B-3  表示の条件の入口は `region-format.ts` の1か所（フラグを別に読む所が無い）
 *   U4B-4  検査の関数が、食い違いを実際に検出する（片方だけ true・宣言が無い・直書きでない）
 *
 * 加えて「前の段が済んでいる事」の守り（段は `design/t05-release-switches-2026-12.md` の §2。値は変えない・読むだけ）。
 *   PRE-1  旅程の読み取り・相談を開けるなら、中継の公開値 `AI_GATEWAY_URL` が入っている（段 4 が先）。公開値に開発用の中継の URL を入れない
 *   PRE-2  Pro+ を開けるなら、通知の部品が入っている（段 2）：`createNotificationPort()` を代役の部品で実際に呼んで口が返り、`expo-notifications` が依存に在る。
 *          native の側は node で動かせないので、依存に在る事（autolinking で Build に入る）だけを見る
 *   PRE-3  検査の関数が、足りない組を実際に検出する
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { test } from 'node:test';

import { load } from '../../tools/test-helpers/mini-render.mjs';
import { QA_GATEWAY_HOST } from './ai-gateway-dev-url-core.ts';

const SRC = join(import.meta.dirname, '..');
const lf = (s) => s.replace(/\r\n/g, '\n');
const read = (...p) => lf(readFileSync(join(SRC, ...p), 'utf8'));
/** コメントを除いたコード */
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

function listFiles(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...listFiles(p));
    else if (/\.(ts|tsx)$/.test(name)) out.push(p);
  }
  return out;
}

/** `feature-flags.ts` の本文から、2つのフラグの値を読む。直書きの真偽値でない・宣言が1回でない時は理由を返す */
function readPairedFlags(flagsSource) {
  const body = code(lf(flagsSource));
  const read1 = (name) => {
    const decls = [...body.matchAll(new RegExp(`export const ${name}\\s*=\\s*([^;]+);`, 'g'))];
    if (decls.length !== 1) return { error: `${name} の宣言が ${decls.length} 回` };
    const value = decls[0][1].trim();
    if (value !== 'true' && value !== 'false') return { error: `${name} が真偽値の直書きでない（${value}）` };
    return { value: value === 'true' };
  };
  const multilingual = read1('SHOW_MULTILINGUAL_UI');
  const regional = read1('SHOW_REGIONAL_FORMATS');
  if (multilingual.error || regional.error) return { error: multilingual.error ?? regional.error };
  return { multilingual: multilingual.value, regional: regional.value, paired: multilingual.value === regional.value };
}

test('U4B-1 SHOW_REGIONAL_FORMATS と SHOW_MULTILINGUAL_UI は、真偽値の直書きで1回ずつ宣言され、同じ値（同時に切り替える）', () => {
  const r = readPairedFlags(read('config', 'feature-flags.ts'));
  ok(!r.error, r.error);
  ok(r.paired, `SHOW_MULTILINGUAL_UI=${r.multilingual} と SHOW_REGIONAL_FORMATS=${r.regional} が食い違っている（入力と表示の小数点がずれる）`);
  // 開発の Build の条件は1つの定数（両方の条件が同じ DEV_MULTILINGUAL_PREVIEW を使う）
  ok(/export const DEV_MULTILINGUAL_PREVIEW = __DEV__ \|\| STANDALONE_DEV;/.test(read('config', 'feature-flags.ts')));
});

/** 効く条件の式（`NAME = FLAG || DEV_MULTILINGUAL_PREVIEW;`）の FLAG を返す */
function effectiveFlagOf(source, name) {
  const m = new RegExp(`(?:export )?const ${name} = (\\w+) \\|\\| DEV_MULTILINGUAL_PREVIEW;`).exec(code(lf(source)));
  return m ? m[1] : null;
}

test('U4B-2 効く条件の形が対になっている：入力側は SHOW_MULTILINGUAL_UI || DEV_MULTILINGUAL_PREVIEW・表示側は SHOW_REGIONAL_FORMATS || DEV_MULTILINGUAL_PREVIEW', () => {
  // 入力の小数点（と G2）の条件：端末の小数点を読む所（`src/i18n/index.ts` の `MULTILINGUAL` と同じ式）
  equal(effectiveFlagOf(read('i18n', 'device-number-format.native.ts'), 'MULTILINGUAL'), 'SHOW_MULTILINGUAL_UI');
  equal(effectiveFlagOf(read('i18n', 'index.ts'), 'MULTILINGUAL'), 'SHOW_MULTILINGUAL_UI');
  // 表示の条件：地域の書式（桁区切り・小数点・日付・時計・週・CSV の形）
  equal(effectiveFlagOf(read('i18n', 'region-format.ts'), 'REGIONAL_FORMATS'), 'SHOW_REGIONAL_FORMATS');
  // 入力側にも表示側にも、フラグを単独（`|| DEV_MULTILINGUAL_PREVIEW` なし）で条件にした式を足していない
  for (const [file, flag] of [
    [['i18n', 'device-number-format.native.ts'], 'SHOW_MULTILINGUAL_UI'],
    [['i18n', 'region-format.ts'], 'SHOW_REGIONAL_FORMATS'],
  ]) {
    const body = code(read(...file));
    const uses = [...body.matchAll(new RegExp(`\\b${flag}\\b`, 'g'))].length;
    equal(uses, 2, `${file.join('/')}: ${flag} は import と効く条件の式の2か所だけ（${uses}）`);
  }
});

test('U4B-3 表示の公開フラグ SHOW_REGIONAL_FORMATS をコードで読むのは region-format.ts だけ（表示の条件の入口は1か所）', () => {
  const readers = listFiles(SRC)
    .filter((f) => !/\.test\./.test(f))
    .filter((f) => /\bSHOW_REGIONAL_FORMATS\b/.test(code(lf(readFileSync(f, 'utf8')))))
    .map((f) => relative(SRC, f).split(sep).join('/'))
    .sort();
  deepEqual(readers, ['config/feature-flags.ts', 'i18n/region-format.ts']);
});

test('U4B-4 検査の関数が食い違いを検出する（片方だけ true・宣言なし・直書きでない・両方 true は通る）', () => {
  const flags = (m, r) => `export const SHOW_MULTILINGUAL_UI = ${m};\nexport const SHOW_REGIONAL_FORMATS = ${r};\n`;
  equal(readPairedFlags(flags('false', 'false')).paired, true);
  equal(readPairedFlags(flags('true', 'true')).paired, true); // 同時に切り替えれば通る（値は変えない試験ではない）
  equal(readPairedFlags(flags('true', 'false')).paired, false);
  equal(readPairedFlags(flags('false', 'true')).paired, false);
  ok(readPairedFlags(flags('false', '!__DEV__')).error?.includes('直書き'));
  ok(readPairedFlags('export const SHOW_MULTILINGUAL_UI = false;\n').error?.includes('SHOW_REGIONAL_FORMATS'));
  ok(readPairedFlags(`${flags('false', 'false')}export const SHOW_REGIONAL_FORMATS = false;\n`).error?.includes('2 回'));
  // コメントの中の宣言は数えない
  equal(readPairedFlags(`// export const SHOW_REGIONAL_FORMATS = true;\n${flags('false', 'false')}`).paired, true);
});

/** `export const NAME`（型の注記つきも可）の右辺。宣言が 1 回でない時は null */
function declaredValue(source, name) {
  const decls = [...code(lf(source)).matchAll(new RegExp(`export const ${name}\\b\\s*(?::[^=;]+)?=\\s*([^;]+);`, 'g'))];
  return decls.length === 1 ? decls[0][1].trim() : null;
}

/** 公開値に入れてはいけない URL の理由（開発用の中継・手元の機械・一時のトンネル）。公開に使える URL なら null */
function nonPublicUrlReason(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    return 'URL として読めない';
  }
  const host = url.hostname;
  if (url.protocol !== 'https:') return 'https でない';
  if (url.username !== '' || url.password !== '' || url.port !== '') return '認証情報かポートが付いている';
  if (host === QA_GATEWAY_HOST || /(^|\.)[a-z0-9-]*-dev\./.test(host)) return '開発用の中継の host';
  if (host === 'localhost' || /\.(local|internal)$/.test(host) || /^[0-9.]+$/.test(host) || host.startsWith('[')) return '手元の機械の host';
  if (/\.(trycloudflare\.com|ngrok(-free)?\.(app|io|dev))$/.test(host)) return '一時のトンネルの host';
  return null;
}

/** AI の段の食い違い（空なら良い）。直書きの `false` でない旗は「開いている」と扱う */
function gatewayProblems(flagsSource, gatewaySource) {
  const opened = ['SHOW_ITINERARY_IMPORT', 'SHOW_AI_ASSISTANT'].filter((name) => declaredValue(flagsSource, name) !== 'false');
  const url = declaredValue(gatewaySource, 'AI_GATEWAY_URL');
  const literal = /^(['"`])([^'"`$]*)\1$/.exec(url ?? '')?.[2];
  const found = [];
  // 公開値は、旗が閉じていても確かめる（AI 翻訳は中継だけで開く）。出す文に URL は入れない
  if (url !== 'null') {
    const reason = literal === undefined ? '直書きの文字列でも null でもない' : nonPublicUrlReason(literal);
    if (reason) found.push(`src/config/ai-gateway.ts の AI_GATEWAY_URL に、公開に使えない値が入っている（${reason}）。本番の中継の URL を入れる（段 4）`);
  }
  if (opened.length > 0 && url === 'null') found.push(`${opened.join('・')} を開ける前に、中継の本番の URL を src/config/ai-gateway.ts の AI_GATEWAY_URL へ入れる。順は design/t05-release-switches-2026-12.md の段 4（AI テキスト翻訳）→ 段 5（旅程の読み取り）・段 6（AI の相談）`);
  return found;
}

const PORT_METHODS = ['schedule', 'cancel', 'cancelAll', 'listScheduled', 'listPresented', 'dismiss', 'getPermission', 'requestPermission', 'addTapListener'];

/** 通知の口を、代役の部品で実際に作る（作れない・欠けていれば false） */
function makesPort(adapterSource) {
  const notifications = new Proxy({}, { get: (_t, k) => (k === '__esModule' ? true : () => ({ remove() {} })) });
  try {
    const port = load('lib/proplus/notification-adapter.ts', { 'expo-notifications': notifications, 'react-native': { Platform: { OS: 'ios' } } }, adapterSource).createNotificationPort();
    return port !== null && typeof port === 'object' && PORT_METHODS.every((name) => typeof port[name] === 'function');
  } catch {
    return false;
  }
}

/** Pro+ の段の食い違い（空なら良い） */
function notificationProblems(flagsSource, pkg, adapterSource) {
  if (declaredValue(flagsSource, 'SHOW_PRO_PLUS') === 'false') return [];
  const missing = [
    'expo-notifications' in (pkg.dependencies ?? {}) ? null : 'package.json の依存 expo-notifications',
    makesPort(adapterSource) ? null : 'createNotificationPort() の実体（口が返らない。口の中で expo-notifications と react-native の Platform 以外を import しても、代役が無くてここで落ちる）',
  ].filter(Boolean);
  if (missing.length === 0) return [];
  return [`SHOW_PRO_PLUS を開ける前に、リマインダーの通知の予約（W-16b・H-X04）を入れる。足りない物：${missing.join('・')}。design/t05-release-switches-2026-12.md の段 2（Pro+）の「開ける前に要る事」・口の実体は src/lib/proplus/notification-adapter.ts（決めは design/world-data-architecture-2026-12.md §5-4 の追記）`];
}

const pkgJson = () => JSON.parse(readFileSync(join(SRC, '..', 'package.json'), 'utf8'));

test('PRE-1 旅程の読み取り・相談を開けるなら、AI_GATEWAY_URL が入っている', () => {
  const flags = read('config', 'feature-flags.ts');
  for (const name of ['SHOW_ITINERARY_IMPORT', 'SHOW_AI_ASSISTANT']) ok(declaredValue(flags, name) !== null, `${name} の宣言が読めない`);
  ok(declaredValue(read('config', 'ai-gateway.ts'), 'AI_GATEWAY_URL') !== null, 'AI_GATEWAY_URL の宣言が読めない');
  deepEqual(gatewayProblems(flags, read('config', 'ai-gateway.ts')), []);
});

test('PRE-2 Pro+ を開けるなら、通知の部品が入っている', () => {
  const flags = read('config', 'feature-flags.ts');
  ok(declaredValue(flags, 'SHOW_PRO_PLUS') !== null, 'SHOW_PRO_PLUS の宣言が読めない');
  deepEqual(notificationProblems(flags, pkgJson(), read('lib', 'proplus', 'notification-adapter.ts')), []);
});

test('PRE-3 検査の関数が、足りない組を検出する', () => {
  const flags = (itinerary, assistant, plus = 'false') =>
    `export const SHOW_ITINERARY_IMPORT = ${itinerary};\nexport const SHOW_AI_ASSISTANT = ${assistant};\nexport const SHOW_PRO_PLUS = ${plus};\n`;
  const url = (value) => `export const AI_GATEWAY_URL: string | null = ${value};\n`;
  equal(gatewayProblems(flags('false', 'false'), url('null')).length, 0);
  for (const [i, a] of [['true', 'false'], ['false', 'true'], ['true', 'true'], ['!__DEV__', 'false']]) {
    const found = gatewayProblems(flags(i, a), url('null'));
    equal(found.length, 1, `${i}/${a}`);
    ok(found[0].includes('AI_GATEWAY_URL') && found[0].includes('段 4'), found[0]);
    deepEqual(gatewayProblems(flags(i, a), url("'https://relay.example'")), []);
  }
  equal(gatewayProblems(flags('true', 'false'), url("''")).length, 1);
  // 公開値に開発用の URL が入る形（見本。実際の設定の値は読まない）
  for (const bad of [`https://${QA_GATEWAY_HOST}`, 'https://tabirate-ai-gateway-dev.example.workers.dev', 'http://relay.example', 'https://localhost', 'https://192.168.0.2', 'https://abc.trycloudflare.com', 'https://relay.example:8787']) {
    for (const source of [flags('false', 'false'), flags('true', 'true')]) equal(gatewayProblems(source, url(`'${bad}'`)).length, 1, bad);
  }
  equal(gatewayProblems(flags('false', 'false'), url('process.env.EXPO_PUBLIC_AI_GATEWAY_DEV_URL ?? null')).length, 1);
  const port = (result) => `export function createNotificationPort(): NotificationPort | null {\n  ${result}\n}\n`;
  const none = port('return null;');
  const methods = PORT_METHODS.map((name) => `${name}: () => null`).join(', ');
  const real = `import * as Notifications from 'expo-notifications';\n${port(`Notifications.setNotificationHandler({}); return { ${methods} };`)}`;
  const dep = { dependencies: { 'expo-notifications': '1' } };
  const opened = flags('false', 'false', 'true');
  deepEqual(notificationProblems(flags('false', 'false'), {}, none), []);
  deepEqual(notificationProblems(opened, dep, real), []);
  for (const [pkg, adapter] of [
    [{}, real],
    [dep, none],
    [{ dependencies: {} }, none],
    [dep, port('return undefined;')],
    [dep, port('const port = null; return port;')],
    [dep, port('if (Math.PI > 3) return null; return null;')],
    [dep, port('return { schedule: () => null };')],
    [dep, `import Constants from 'expo-constants';\n${real.replace('return {', 'Constants.load(); return {')}`],
    [dep, `// from 'expo-notifications'\n${none}`],
  ]) {
    const found = notificationProblems(opened, pkg, adapter);
    equal(found.length, 1, adapter);
    ok(found[0].includes('段 2'), found[0]);
  }
});
