/**
 * 外からの入口の「行き先の表」（AW-02・pp12-16 §4-5）：`deep-link-core.ts` の `resolveExternalPath` と `src/app/+native-intent.tsx`。
 * 標準出力へ直接書かない（出す時は `t.diagnostic`）。ネットワークを使わない。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { register } from 'node:module';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import ts from 'typescript';

import { pureCoreImportViolations, pureCoreViolations } from './proplus/apple-pure-rules.mjs';

register('./proplus/ts-resolve-hook.mjs', import.meta.url);
const D = await import('./deep-link-core.ts');
const P = await import('./proplus/apple-projection-core.ts');
const { APPLE_EXTERNAL_LINK } = await import('../config/apple-companion.ts');

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const APP_DIR = path.join(ROOT, 'src', 'app');
const PROD = APPLE_EXTERNAL_LINK.schemes.prod;
const DEV = APPLE_EXTERNAL_LINK.schemes['dev-isolated'];
const ON = { proPlusEnabled: true };
const OFF = { proPlusEnabled: false };
const same = (a, b) => Object.is(a, b);

// ─── 今あるルート（src/app のファイルから作る。固定の一覧を持たない） ───────────────────────────────────────────

/** `src/app` の下のファイルから、ルートの道（`/proplus/plans` など）の一覧を作る。`+`・`_` で始まるファイル・`(group)` の括弧は道に出ない */
function listRoutes() {
  const out = new Set();
  const walk = (dir, segs) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.isDirectory()) { walk(path.join(dir, e.name), [...segs, e.name]); continue; }
      const m = /^(.+?)(\.web|\.native|\.ios|\.android)?\.(tsx|ts|jsx|js)$/.exec(e.name);
      if (!m || m[1].startsWith('+') || m[1].startsWith('_')) continue;
      const parts = [...segs.filter((s) => !/^\(.+\)$/.test(s)), ...(m[1] === 'index' ? [] : [m[1]])];
      out.add(`/${parts.join('/')}`);
    }
  };
  walk(APP_DIR, []);
  return [...out].sort();
}
const ROUTES = listRoutes();

test('前提：ルートの一覧は src/app から作る（空でない・主な道を含む・`/x` で始まる道が無い）', () => {
  assert.ok(ROUTES.length >= 40, `ルート ${ROUTES.length} 件`);
  for (const r of ['/', '/translation', '/history', '/calendar', '/proplus/plans', '/proplus/schedule', '/proplus/reminders', '/proplus/lists', '/pro', '/trip-list']) assert.ok(ROUTES.includes(r), r);
  assert.ok(ROUTES.every((r) => r === '/' || !/^\/x(\/|$)/.test(r)), '`/x` で始まるルートがあると外の道とぶつかる');
});

test('外の道の行き先は、今あるルートの道だけ（表の `to` が src/app にある）', async () => {
  for (const r of D.EXTERNAL_ROUTES) assert.ok(ROUTES.includes(r.to), `${r.path} → ${r.to} が src/app に無い`);
  assert.ok(ROUTES.includes(D.HOME_ROUTE));
  // 固定の表（設計 §4-5）：道と Pro+ の印・読めるクエリ
  assert.deepEqual(D.EXTERNAL_ROUTES.map((r) => [r.path, r.to, r.fixedQuery, r.proPlus, [...r.query]]), [
    ['camera', '/', '', false, []],
    ['translate', '/translation', '', false, []],
    ['history', '/history', '', false, []],
    ['calendar', '/calendar', '', false, []],
    ['plans', '/pro', '', true, []],
    ['trip/schedule', '/proplus/schedule', '', true, ['date', 'event']],
    ['trip/import', '/proplus/import', 'from=share', true, []],
    ['trip/reminders', '/proplus/reminders', '', true, []],
    ['trip/packing', '/proplus/lists', 'kind=packing', true, []],
    ['trip/shopping', '/proplus/lists', 'kind=shopping', true, ['list']],
  ]);
  // Pro+ の行き先は proplus の下と、プランの画面 `/pro`（UX-02 U10。外の道 `plans` は Pro+ の公開の門が開の時だけ）
  for (const r of D.EXTERNAL_ROUTES) assert.equal(r.proPlus, r.to.startsWith('/proplus/') || r.to === '/pro', r.path);
  // `lists` の画面が読む `kind`・`scope` の語（画面のソースにある）
  const lists = fs.readFileSync(path.join(APP_DIR, 'proplus', 'lists.tsx'), 'utf8');
  for (const w of ['kind', 'scope', 'parseListKind', 'parseListScope']) assert.ok(lists.includes(w), `lists.tsx に ${w} が無い`);
  const L = await import('./proplus/lists-screen-core.ts');
  assert.equal(L.parseListKind('packing'), 'packing');
  assert.equal(L.parseListKind('shopping'), 'shopping');
  assert.deepEqual(L.LIST_SCOPES, ['trip', 'daily']);
  assert.equal(L.parseListScope('daily'), 'daily');
  assert.equal(L.parseListScope('trip'), 'trip');
});

// ─── 1. 外の道でない入力は同じ物のまま ───────────────────────────────────────────────────────────────────────

test('外の道でない入力は同じ値で返る：今の全ルート・クエリ・ハッシュ・末尾の `/`・scheme つき（他の ctx でも）', () => {
  let n = 0;
  for (const r of ROUTES) {
    const variants = [r, `${r}/`, `${r}?a=1`, `${r}?date=2026-12-20&event=e1`, `${r}#h`, `${r}?`, `${r}?x=/x/camera`];
    for (const s of variants) {
      for (const scheme of ['', `${PROD}://`, `${DEV}://`, 'https://example.com', 'exp://192.168.0.1:8081/--']) {
        // `scheme://` + 先頭の `/` を取った道（`travelratecameraapp://proplus/plans`）と、`scheme:///道`
        const inputs = scheme === '' ? [s] : [`${scheme}${s.replace(/^\//, '')}`, `${scheme}${s}`];
        for (const input of inputs) {
          // 例外：`/x/` や `scheme://x/` で始まるものは外の道（今のルートに `x` は無いので、ここには来ない）
          for (const ctx of [ON, OFF, undefined, null]) {
            assert.ok(same(D.resolveExternalPath(input, ctx), input), `${input} が変わった`);
            n++;
          }
        }
      }
    }
  }
  assert.ok(n > 2000, `確かめた件数 ${n}`);
});

test('外の道でない入力：空・`/`・`/x`（`/x/` でない）・`x/`・`//x/`・他の scheme・壊れた文字列・非常に長い文字列は同じ値で返る', () => {
  const inputs = [
    '', ' ', '/', '//', '///', '/x', '/x?a=1', '/x#h', 'x/camera', '/X/camera', '/xx/camera', '/ x/camera', ' /x/camera', '//x/camera', '/./x/camera', '/proplus/../x/camera',
    `${PROD}://x`, `${PROD}://X/camera`, `${PROD}:/x/camera`, `${PROD}:x/camera`, `${PROD}//x/camera`, `${PROD}://xcamera`, `${PROD}://x`, `${PROD}://`,
    `${PROD}://a/x/camera`, `${PROD}x://x/camera`, `x${PROD}://x/camera`, `${PROD}.evil://x/camera`, `${PROD}-evil://x/camera`, `https://x/camera`, `https://example.com/x/camera`,
    'http://localhost/x/camera', 'javascript:alert(1)', 'javascript://x/camera', 'data:text/html,<script>1</script>', 'file:///x/camera', 'exp://x/camera', 'intent://x/camera#Intent;end',
    '%2Fx%2Fcamera', '/%78/camera', '\\x\\camera', '/x\\camera', 'あいう', '😀', '\u0000', '\ud800', '/'.repeat(5000), 'a'.repeat(100_000), `/proplus/plans?${'a=1&'.repeat(5000)}`,
  ];
  for (const s of inputs) for (const ctx of [ON, OFF, undefined, null, {}]) assert.ok(same(D.resolveExternalPath(s, ctx), s), JSON.stringify(s).slice(0, 80));
});

test('文字列でない入力は同じ値（参照）のまま返る。例外を投げない', () => {
  const obj = { a: 1 };
  const arr = ['/x/camera'];
  const fn = () => 1;
  const sym = Symbol('x');
  for (const v of [null, undefined, 0, 1, NaN, true, false, obj, arr, fn, sym, 10n, new String('/x/camera')]) {
    for (const ctx of [ON, undefined]) assert.ok(same(D.resolveExternalPath(v, ctx), v));
  }
  // toString を持つ入れ物（文字へ変えない）
  const sneaky = { toString() { throw new Error('boom'); }, valueOf() { throw new Error('boom'); } };
  assert.ok(same(D.resolveExternalPath(sneaky, ON), sneaky));
});

// ─── 2. 行き先の表（外の道の全部・両 scheme・三つの形） ──────────────────────────────────────────────────────

const EXPECT_ON = {
  camera: '/', translate: '/translation', history: '/history', calendar: '/calendar',
  plans: '/pro', 'trip/import': '/proplus/import?from=share', 'trip/schedule': '/proplus/schedule', 'trip/reminders': '/proplus/reminders',
  'trip/packing': '/proplus/lists?kind=packing', 'trip/shopping': '/proplus/lists?kind=shopping',
};
const PLUS = new Set(['plans', 'trip/import', 'trip/schedule', 'trip/reminders', 'trip/packing', 'trip/shopping']);
const forms = (p) => [`/x/${p}`, `${PROD}://x/${p}`, `${DEV}://x/${p}`, `${PROD}:///x/${p}`, `${DEV}:///x/${p}`, `${PROD.toUpperCase()}://x/${p}`];

test('行き先の表：全部の外の道が、3つの形（道だけ・scheme://x/・scheme:///x/）・2つの scheme・大文字の scheme で同じ行き先へ', () => {
  for (const [p, to] of Object.entries(EXPECT_ON)) {
    for (const input of forms(p)) {
      assert.equal(D.resolveExternalPath(input, ON), to, `${input} （Pro+ 可）`);
      assert.equal(D.resolveExternalPath(input, OFF), PLUS.has(p) ? '/' : to, `${input} （Pro+ 不可）`);
    }
  }
});

test('Pro+ の行き先：フラグが偽・ctx が無い・読めない時は、必ずホーム（`/`）。真（`true` そのもの）の時だけ Pro+ の画面', () => {
  for (const p of PLUS) {
    const input = `/x/${p}`;
    assert.equal(D.resolveExternalPath(input, ON), EXPECT_ON[p]);
    for (const ctx of [OFF, undefined, null, {}, { proPlusEnabled: undefined }, { proPlusEnabled: null }, { proPlusEnabled: 0 }, { proPlusEnabled: 1 }, { proPlusEnabled: 'true' }, { proPlusEnabled: 'yes' }, { proPlusEnabled: {} }, { proPlusEnabled: [] }, 'true', 1, true]) {
      assert.equal(D.resolveExternalPath(input, ctx), '/', `${p} ${JSON.stringify(ctx)}`);
    }
  }
  // Pro+ でない行き先は、フラグに関係しない
  for (const p of Object.keys(EXPECT_ON).filter((k) => !PLUS.has(k))) {
    for (const ctx of [ON, OFF, undefined, null, {}]) assert.equal(D.resolveExternalPath(`/x/${p}`, ctx), EXPECT_ON[p]);
  }
  // フラグが偽の時は、クエリがあっても Pro+ の画面の道は一切出ない
  for (const input of ['/x/trip/schedule?date=2026-12-20&event=e1', '/x/trip/shopping?list=daily', '/x/plans?x=1', '/x/trip/packing#h']) assert.equal(D.resolveExternalPath(input, OFF), '/');
});

test('ctx の読み出しが例外を投げても core は例外を投げず、入力をそのまま返す', () => {
  const evil = { get proPlusEnabled() { throw new Error('boom'); } };
  assert.equal(D.resolveExternalPath('/x/plans', evil), '/x/plans');
  assert.equal(D.resolveExternalPath('/x/camera', evil), '/'); // Pro+ でない行き先は ctx を読まない
  const proxy = new Proxy({}, { get() { throw new Error('boom'); } });
  assert.equal(D.resolveExternalPath('/x/trip/reminders', proxy), '/x/trip/reminders');
});

// ─── 3. 知らない `/x/...` は決めた1か所（null）。許可リストの外へ出ない ─────────────────────────────────────

const ALLOWED_RE = [
  /^\/$/, /^\/translation$/, /^\/history$/, /^\/calendar$/, /^\/pro$/, /^\/proplus\/reminders$/,
  /^\/proplus\/import\?from=share$/,
  /^\/proplus\/schedule(\?date=\d{4}-\d{2}-\d{2})?(&event=[A-Za-z0-9_-]{1,64}|\?event=[A-Za-z0-9_-]{1,64})?$/,
  /^\/proplus\/lists\?kind=packing$/, /^\/proplus\/lists\?kind=shopping(&scope=(trip|daily))?$/,
];
const isAllowedDestination = (r) => typeof r === 'string' && ALLOWED_RE.some((re) => re.test(r));
const PLUS_RE = /^\/(proplus\/|pro$)/;

test('知らない `/x/...` は null（1か所）。`..`・`//`・符号化した区切り・大文字・末尾の `/`・空白・NUL・別の scheme・javascript: は一覧に無い', () => {
  const unknown = [
    '/x/', '/x//', '/x/unknown', '/x/camera/', '/x//camera', '/x/./camera', '/x/camera/.', '/x/../camera', '/x/../../proplus/plans', '/x/trip/../camera', '/x/trip/schedule/..',
    '/x/..', '/x/.', '/x/%2e%2e/camera', '/x/%2E%2E%2Fcamera', '/x/..%2Fcamera', '/x/camera%2F', '/x/trip%2Fschedule', '/x/trip%2fschedule', '/x/%63amera', '/x/camera%00', '/x/camera%0a',
    '/x/CAMERA', '/x/Camera', '/x/Trip/Schedule', '/x/trip/Schedule', '/x/ camera', '/x/camera ', '/x/camera\u0000', '/x/camera\n', '/x/camera\t', '/x/\\camera', '/x/trip\\schedule', '/x/camera\\',
    '/x/camera;x=1', '/x/camera:80', '/x/camera@evil', '/x/@evil/camera', '/x/https://evil.example', '/x/http://evil.example/camera', '/x//evil.example/camera', '/x/javascript:alert(1)', '/x/JaVaScRiPt:alert(1)',
    '/x/data:text/html,1', '/x/file:///etc/passwd', '/x/travelratecameraapp://x/camera', `/x/${PROD}://x/plans`, '/x/trip', '/x/trip/', '/x/trip/unknown', '/x/trip/schedule/extra', '/x/plans/x', '/x/proplus/plans',
    '/x/(tabs)/index', '/x/_layout', '/x/+native-intent', '/x/pro', '/x/trip-list', '/x/あ', '/x/😀', '/x/\ud800', `/x/${'a'.repeat(3000)}`, '/x/camera\u200b', '/x/ｃamera', '/x/camera\u3000',
    `${PROD}://x/`, `${PROD}://x/unknown`, `${PROD}://x//camera`, `${PROD}://x/../camera`, `${PROD}://x/camera/`, `${PROD}://x/%2e%2e/proplus/plans`, `${DEV}://x/javascript:alert(1)`, `${PROD}:///x/`, `${PROD}:///x/unknown`,
  ];
  for (const s of unknown) {
    for (const ctx of [ON, OFF, undefined]) assert.equal(D.resolveExternalPath(s, ctx), null, JSON.stringify(s).slice(0, 80));
  }
});

test('外の道の結果は、固定の許可リストの形の行き先か null だけ（任意の文字列を流さない）。クエリの値が行き先に漏れない', () => {
  const evilValues = ['javascript:alert(1)', '//evil.example', 'https://evil.example', '../../x', '%2e%2e%2f', '<script>', "'; drop table--", '${1+1}', '{{x}}', '\n', '\r\nSet-Cookie:x=1', '%00', 'a b', 'a/b', 'a?b', 'a#b', 'a&b=c', 'a=b'];
  for (const p of Object.keys(EXPECT_ON)) {
    for (const k of ['date', 'event', 'list', 'kind', 'scope', 'redirect', 'url', 'to', 'next', 'path', 'returnTo']) {
      for (const v of evilValues) {
        for (const ctx of [ON, OFF]) {
          const r = D.resolveExternalPath(`/x/${p}?${k}=${v}`, ctx);
          assert.ok(isAllowedDestination(r), `${p}?${k}=${v} → ${r}`);
          assert.ok(!/evil|javascript|script|%|<|>|\n|\r|\.\./i.test(r), `${p}?${k}=${v} → ${r} に入力の文字が漏れた`);
        }
      }
    }
  }
});

// ─── 4. クエリの値の形の検査 ─────────────────────────────────────────────────────────────────────────────────

test('クエリ：date は暦にある YYYY-MM-DD だけ。合わない値は落とす（行き先は残る）', () => {
  const ok = ['2026-12-20', '2028-02-29', '2000-02-29', '1999-12-31', '1970-01-01', '2100-12-31', '2100-01-01', '2026-01-31', '2026-04-30'];
  for (const d of ok) assert.equal(D.resolveExternalPath(`/x/trip/schedule?date=${d}`, ON), `/proplus/schedule?date=${d}`, d);
  // 年の範囲は 1970〜2100（両端を含む）。外の年は暦にあっても落とす（0000-02-29・0001-01-01・9999-12-31 も）
  assert.deepEqual([APPLE_EXTERNAL_LINK.dateYearMin, APPLE_EXTERNAL_LINK.dateYearMax], [1970, 2100]);
  for (const d of ['1969-12-31', '1900-01-01', '1904-02-29', '0000-01-01', '0000-02-29', '0001-01-01', '9999-12-31', '2101-01-01', '2101-12-31']) {
    assert.equal(D.resolveExternalPath(`/x/trip/schedule?date=${d}`, ON), '/proplus/schedule', `年の範囲の外 ${d}`);
  }
  const bad = ['2027-02-29', '2100-02-29', '2026-02-30', '2026-04-31', '2026-13-01', '2026-00-10', '2026-12-00', '2026-12-32', '2026-1-5', '26-12-20', '2026/12/20', '20261220', '2026-12-20T00:00', '2026-12-20 ', ' 2026-12-20',
    '2026-12-2', '02026-12-20', '２０２６-12-20', '2026-12-20%20', '2026-12-20Z', '', 'today', 'null', 'undefined', '-1', '2026-12-20-', '2026–12–20', '+2026-12-20'];
  for (const d of bad) assert.equal(D.resolveExternalPath(`/x/trip/schedule?date=${d}`, ON), '/proplus/schedule', JSON.stringify(d));
});

test('クエリ：event は [A-Za-z0-9_-]{1,64}。65文字・空・記号・符号化した文字・空白は落とす', () => {
  const ok = ['a', 'A', '0', '_', '-', 'ev_1', 'e-1', 'a'.repeat(64), 'Z9_-z0'];
  for (const e of ok) assert.equal(D.resolveExternalPath(`/x/trip/schedule?event=${e}`, ON), `/proplus/schedule?event=${e}`, e);
  const bad = ['a'.repeat(65), '', 'a b', 'a/b', 'a.b', 'a%2Fb', 'a%20b', '%41', 'a+b', 'a:b', 'a;b', 'ä', 'あ', '😀', 'a\u0000', 'a\n', '..', '.', 'a,b', "a'b", 'a"b', 'a<b', 'a\\b', 'a=b', 'a?b'];
  for (const e of bad) assert.equal(D.resolveExternalPath(`/x/trip/schedule?event=${e}`, ON), '/proplus/schedule', JSON.stringify(e));
});

test('クエリ：date・event・list の値に改行・復帰・タブ・NUL・他の制御文字が混ざったら、その値は落とす（複数行の一致で後ろが流れない）', () => {
  const CTRL = ['\n', '\r', '\r\n', '\t', '\u0000', '\u000b', '\u000c', '\u0085', '\u2028', '\u2029'];
  const GOOD = { date: '2026-12-20', event: 'ev_1', list: 'daily' };
  const PATH = { date: '/x/trip/schedule', event: '/x/trip/schedule', list: '/x/trip/shopping' };
  const BASE = { date: '/proplus/schedule', event: '/proplus/schedule', list: '/proplus/lists?kind=shopping' };
  const TAIL = ['/../../data-management', '/../..', 'x', 'javascript:alert(1)', '\n2026-12-20', '2026-12-20'];
  let n = 0;
  for (const key of ['date', 'event', 'list']) {
    for (const c of CTRL) {
      for (const tail of TAIL) {
        // 値の後ろ・前・間に制御文字。前後に別の行（正しい値の行）があっても、全体が1つの値として検査される
        for (const v of [`${GOOD[key]}${c}${tail}`, `${c}${GOOD[key]}`, `${GOOD[key]}${c}`, `${tail}${c}${GOOD[key]}`]) {
          const r = D.resolveExternalPath(`${PATH[key]}?${key}=${v}`, ON);
          assert.equal(r, BASE[key], `${key}=${JSON.stringify(v)} → ${r}`);
          assert.ok(!/[\n\r\t\u0000\u000b\u000c\u0085\u2028\u2029]/.test(r), '行き先に制御文字が出た');
          n++;
        }
      }
    }
  }
  // 制御文字の無い正しい値は通る（上の落とす側が、正しい値まで落としていない）
  for (const key of ['date', 'event', 'list']) assert.notEqual(D.resolveExternalPath(`${PATH[key]}?${key}=${GOOD[key]}`, ON), BASE[key], key);
  // 設計の例：`date` に改行と `/../../data-management`（複数行の一致で後ろごと流れた）
  assert.equal(D.resolveExternalPath('/x/trip/schedule?date=2026-12-20\n/../../data-management', ON), '/proplus/schedule');
  assert.equal(D.resolveExternalPath('/x/trip/schedule?date=2026-12-20\r\n/../../data-management&event=ev_1', ON), '/proplus/schedule?event=ev_1');
  assert.equal(D.resolveExternalPath('/x/trip/shopping?list=daily\n/../../x', ON), '/proplus/lists?kind=shopping');
  assert.ok(n > 400, `件数 ${n}`);
});

test('道・キー・ハッシュ・`=` の読み方の表：道の `//` を畳まない・キーの空白を取らない・最初の `#` と最初の `=` で切る（一覧に一致しない物は null・値は落とす）', () => {
  const S = '/proplus/schedule';
  const rows = [
    // 道：`//` を畳まない（`/x/trip//schedule` は一覧に無い）・`/` の数を変えない
    ['/x/trip//schedule', null], ['/x//trip/schedule', null], ['/x/trip/schedule//', null], ['/x/trip///schedule', null], ['/x/trip//shopping?list=daily', null], ['/x/trip//schedule?date=2026-12-20', null],
    [`${PROD}://x/trip//schedule`, null], [`${PROD}:///x/trip//schedule`, null], ['/x/camera//', null], ['/x//camera', null],
    // キーの空白を取らない（`? date=…`・`date =…`・`&date=…` の前後）。取らない時は知らないキー＝落ちる
    ['/x/trip/schedule? date=2026-12-20', S], ['/x/trip/schedule?date =2026-12-20', S], ['/x/trip/schedule?\tdate=2026-12-20', S], ['/x/trip/schedule?date=2026-12-20& event=ev_1', S + '?date=2026-12-20'],
    ['/x/trip/schedule?date=2026-12-20&event =ev_1', S + '?date=2026-12-20'], ['/x/trip/schedule?\ndate=2026-12-20', S], ['/x/trip/schedule?date\u0000=2026-12-20', S],
    // ハッシュは最初の `#` で切る（後ろの `#` は捨てた側の中）
    ['/x/camera#a#b', '/'], ['/x/camera##', '/'], ['/x/camera#', '/'], ['/x/trip/schedule?date=2026-12-20#a#b', S + '?date=2026-12-20'], ['/x/trip/schedule?date=2026-12-20##event=ev_1', S + '?date=2026-12-20'],
    ['/x/trip/schedule?date=2026-12-20#a?event=ev_1', S + '?date=2026-12-20'], ['/x/trip/schedule#a#?date=2026-12-20', S], ['/x/trip/shopping?list=daily#x#y', '/proplus/lists?kind=shopping&scope=daily'],
    // `=` は最初の `=` で切る（値に `=` が入れば、その値は形に合わず落ちる）。最後の `=` で切ると 2つ目の `event=c` が生きてしまう
    ['/x/trip/schedule?event=a=b&event=c', S], ['/x/trip/schedule?event=a=b', S], ['/x/trip/schedule?event==a', S], ['/x/trip/schedule?event=a==', S],
    ['/x/trip/schedule?date=2026-12-20=x&date=2026-12-21', S], ['/x/trip/schedule?a=event=ev_1', S], ['/x/trip/shopping?list=daily=x&list=trip', '/proplus/lists?kind=shopping'],
    ['/x/trip/schedule?date=2026-12-20&event=a=b&event=c', S + '?date=2026-12-20'],
  ];
  for (const [input, want] of rows) for (const ctx of [ON]) assert.equal(D.resolveExternalPath(input, ctx), want, JSON.stringify(input));
  // Pro+ 不可なら、どの形でもホーム（null の物は null のまま：知らない道）
  for (const [input, want] of rows) assert.equal(D.resolveExternalPath(input, OFF), want === null ? null : '/', JSON.stringify(input));
});

test('クエリ：date と event の組み合わせ・順序・重複・知らないキー・値の無いキー。同じキーが2つなら先の方だけ（先が不正なら落とす）', () => {
  const S = '/proplus/schedule';
  const cases = [
    ['date=2026-12-20&event=e1', `${S}?date=2026-12-20&event=e1`],
    ['event=e1&date=2026-12-20', `${S}?date=2026-12-20&event=e1`],
    ['date=2026-12-20&event=bad id', `${S}?date=2026-12-20`],
    ['date=bad&event=e1', `${S}?event=e1`],
    ['date=bad&event=bad!', S],
    ['date=2026-12-20&date=2026-12-21', `${S}?date=2026-12-20`],
    ['date=bad&date=2026-12-21', S],
    ['event=e1&event=e2', `${S}?event=e1`],
    ['event=!&event=e2', S],
    ['foo=bar&date=2026-12-20', `${S}?date=2026-12-20`],
    ['date=2026-12-20&foo=bar&foo2=bar2', `${S}?date=2026-12-20`],
    ['Date=2026-12-20', S], ['DATE=2026-12-20', S], ['date', S], ['date&event', S], ['=2026-12-20', S], ['&&&', S], ['', S], ['date==2026-12-20', S], ['date=2026-12-20=', S],
    ['__proto__=x&constructor=y&date=2026-12-20', `${S}?date=2026-12-20`], ['toString=1&hasOwnProperty=2', S],
    ['kind=shopping&date=2026-12-20', `${S}?date=2026-12-20`],
  ];
  for (const [q, want] of cases) assert.equal(D.resolveExternalPath(`/x/trip/schedule?${q}`, ON), want, q);
  // ハッシュは捨てる（値に混ざらない）
  assert.equal(D.resolveExternalPath('/x/trip/schedule?date=2026-12-20#event=e1', ON), `${S}?date=2026-12-20`);
  assert.equal(D.resolveExternalPath('/x/trip/schedule#?date=2026-12-20', ON), S);
  assert.equal(D.resolveExternalPath('/x/camera#h', ON), '/');
});

test('クエリ：list は trip・daily だけ（買い物のみ）。他の行き先では読まない。固定の kind は変えられない', () => {
  assert.equal(D.resolveExternalPath('/x/trip/shopping?list=daily', ON), '/proplus/lists?kind=shopping&scope=daily');
  assert.equal(D.resolveExternalPath('/x/trip/shopping?list=trip', ON), '/proplus/lists?kind=shopping&scope=trip');
  for (const v of ['', 'Daily', 'DAILY', 'all', 'daily ', 'trip,daily', 'packing', 'daily%20', 'null']) assert.equal(D.resolveExternalPath(`/x/trip/shopping?list=${v}`, ON), '/proplus/lists?kind=shopping', v);
  assert.equal(D.resolveExternalPath('/x/trip/packing?list=daily', ON), '/proplus/lists?kind=packing');
  assert.equal(D.resolveExternalPath('/x/trip/shopping?kind=packing', ON), '/proplus/lists?kind=shopping');
  assert.equal(D.resolveExternalPath('/x/trip/shopping?scope=daily', ON), '/proplus/lists?kind=shopping');
  assert.equal(D.resolveExternalPath('/x/trip/shopping?list=daily&list=trip', ON), '/proplus/lists?kind=shopping&scope=daily');
  assert.equal(D.resolveExternalPath('/x/trip/shopping?list=bad&list=daily', ON), '/proplus/lists?kind=shopping');
  for (const p of ['camera', 'translate', 'history', 'calendar', 'plans', 'trip/reminders', 'trip/packing']) {
    assert.equal(D.resolveExternalPath(`/x/${p}?date=2026-12-20&event=e1&list=daily`, ON), p === 'trip/packing' ? '/proplus/lists?kind=packing' : EXPECT_ON[p], p);
  }
});

test('クエリの組が多い時は先の32組だけを見る（それ以降は読まない）', () => {
  const junk = (n) => Array.from({ length: n }, (_, i) => `k${i}=v`).join('&');
  assert.equal(D.resolveExternalPath(`/x/trip/schedule?${junk(31)}&date=2026-12-20`, ON), '/proplus/schedule?date=2026-12-20');
  assert.equal(D.resolveExternalPath(`/x/trip/schedule?${junk(32)}&date=2026-12-20`, ON), '/proplus/schedule');
});

test('長さ：2048文字ちょうどまでは通常どおり・2049文字以上の外の道は null', () => {
  const base = '/x/camera?';
  assert.equal(D.MAX_EXTERNAL_PATH_LENGTH, 2048);
  assert.equal(D.resolveExternalPath(base + 'a'.repeat(2048 - base.length), ON), '/');
  assert.equal(D.resolveExternalPath(base + 'a'.repeat(2049 - base.length), ON), null);
  const sbase = `${PROD}://x/camera?`;
  assert.equal(D.resolveExternalPath(sbase + 'a'.repeat(2048 - sbase.length), ON), '/');
  assert.equal(D.resolveExternalPath(sbase + 'a'.repeat(2049 - sbase.length), ON), null);
  assert.equal(D.resolveExternalPath(`/x/trip/schedule?date=2026-12-20&${'a'.repeat(100_000)}`, ON), null);
});

// ─── 5. 射影の links との突き合わせ（ウィジェット・Watch が渡す全ての link が、今のルートへつながる） ──────────

test('射影の links・予定の link（両 variant）が全部、非 null の許可リストの行き先へ。Pro+ 不可ならホーム', () => {
  for (const variant of ['prod', 'dev-isolated']) {
    const links = P.buildDeepLinks(variant);
    const want = { camera: 'camera', translate: 'translate', history: 'history', calendar: 'calendar', plans: 'plans', schedule: 'trip/schedule', reminders: 'trip/reminders', packing: 'trip/packing', shopping: 'trip/shopping' };
    assert.deepEqual(Object.keys(links).sort(), Object.keys(want).sort());
    for (const [key, ext] of Object.entries(want)) {
      assert.equal(D.resolveExternalPath(links[key], ON), EXPECT_ON[ext], `${variant} ${key}`);
      assert.equal(D.resolveExternalPath(links[key], OFF), PLUS.has(ext) ? '/' : EXPECT_ON[ext], `${variant} ${key} 不可`);
    }
    const ev = P.buildEventLink(variant, '2026-12-20', 'ev_1');
    assert.equal(D.resolveExternalPath(ev, ON), '/proplus/schedule?date=2026-12-20&event=ev_1');
    assert.equal(D.resolveExternalPath(ev, OFF), '/');
    assert.equal(D.resolveExternalPath(P.buildEventLink(variant, '2026-12-20', 'a'.repeat(64)), ON), `/proplus/schedule?date=2026-12-20&event=${'a'.repeat(64)}`);
  }
});

test('射影の予定の link：date の年の範囲も入口と同じ（範囲の外の年は date を入れない＝入口が落とす物を作らない）', () => {
  for (const variant of ['prod', 'dev-isolated']) {
    for (const d of ['1970-01-01', '2100-12-31', '2026-12-20']) {
      assert.ok(P.buildEventLink(variant, d, 'ev_1').includes(`date=${d}`), d);
      assert.equal(D.resolveExternalPath(P.buildEventLink(variant, d, 'ev_1'), ON), `/proplus/schedule?date=${d}&event=ev_1`);
    }
    for (const d of ['1969-12-31', '2101-01-01', '0001-01-01', '9999-12-31', '0000-02-29']) {
      const link = P.buildEventLink(variant, d, 'ev_1');
      assert.ok(!link.includes('date='), `${d}：範囲の外の年は入れない`);
      assert.equal(D.resolveExternalPath(link, ON), '/proplus/schedule?event=ev_1');
    }
  }
});

test('scheme は app.json（正式）と app.config.js（DEV）の値と一致する', () => {
  const appJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'app.json'), 'utf8'));
  assert.equal(appJson.expo.scheme, PROD);
  assert.ok(fs.readFileSync(path.join(ROOT, 'app.config.js'), 'utf8').includes(`scheme: '${DEV}'`));
  assert.notEqual(PROD, DEV);
});

// ─── 6. 例外を投げない：2000件以上・固定の種 ─────────────────────────────────────────────────────────────────

/** 固定の種の乱数（mulberry32） */
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const PIECES = [
  '/x/', '/x', 'x/', '//', '/', '..', '.', '?', '&', '=', '#', '%2F', '%2e', '%00', '%', '+', ':', ';', '@', '\\', ' ', '\n', '\u0000', 'あ', '😀', '\ud800', '\udc00',
  'camera', 'translate', 'history', 'calendar', 'plans', 'trip', 'trip/schedule', 'trip/reminders', 'trip/packing', 'trip/shopping', 'schedule', 'proplus',
  'date', 'event', 'list', 'kind', 'scope', '2026-12-20', '2026-02-30', 'ev_1', 'daily', 'a', 'Z', '0', '-', '_',
  `${PROD}://`, `${DEV}://`, `${PROD}:///`, 'http://', 'https://', 'javascript:', 'data:', 'file://', '__proto__', 'constructor', 'toString',
];
const PREFIXES = ['', '', '/x/', '/x/', `${PROD}://x/`, `${DEV}://x/`, `${PROD}:///x/`, '/x/trip/schedule?', '/x/trip/shopping?', '/x/camera?'];
const CTXS = [ON, OFF, undefined, null, {}, 'str', 5, { proPlusEnabled: 'true' }, () => 1];

test('例外を投げない：固定の種の 3000 件（外の道に近い文字列・壊れた文字列・文字列でない値・奇妙な ctx）。外の道でなければ同じ値、外の道なら null か許可リストの行き先', () => {
  const rand = rng(20261203);
  const pick = (arr) => arr[Math.floor(rand() * arr.length)];
  const isExternalOracle = (s) => s.startsWith('/x/') || new RegExp(`^(${PROD}|${DEV}):\\/\\/(\\/x\\/|x\\/)`, 'i').test(s);
  let cases = 0;
  let external = 0;
  let nulls = 0;
  let dests = 0;
  const evilCtx = { get proPlusEnabled() { throw new Error('boom'); } };
  for (let i = 0; i < 3000; i++) {
    const n = 1 + Math.floor(rand() * 12);
    let s = pick(PREFIXES);
    for (let j = 0; j < n; j++) s += pick(PIECES);
    const ctx = pick(CTXS);
    let r;
    assert.doesNotThrow(() => { r = D.resolveExternalPath(s, ctx); }, JSON.stringify(s));
    assert.doesNotThrow(() => D.resolveExternalPath(s, evilCtx), JSON.stringify(s));
    cases++;
    if (!isExternalOracle(s)) {
      assert.ok(same(r, s), `外の道でないのに変わった：${JSON.stringify(s)} → ${JSON.stringify(r)}`);
      continue;
    }
    external++;
    if (r === null) { nulls++; continue; }
    dests++;
    assert.ok(isAllowedDestination(r), `許可の外：${JSON.stringify(s)} → ${JSON.stringify(r)}`);
    const proPlusOk = ctx !== null && typeof ctx === 'object' && ctx.proPlusEnabled === true;
    if (!proPlusOk) assert.ok(!PLUS_RE.test(r), `Pro+ 不可なのに Pro+ の画面：${JSON.stringify(s)} → ${r}`);
  }
  // 文字列でない値
  const weird = [null, undefined, 0, -1, 1.5, NaN, Infinity, true, false, {}, [], [1], () => 1, Symbol('x'), 5n, new Date(0), /x/, new Map(), Object.create(null), new Proxy({}, { get() { throw new Error('boom'); } })];
  for (const v of weird) for (const ctx of CTXS) { assert.doesNotThrow(() => D.resolveExternalPath(v, ctx)); cases++; }
  // 引数の個数
  assert.doesNotThrow(() => D.resolveExternalPath());
  assert.equal(D.resolveExternalPath(), undefined);
  assert.ok(cases >= 2000, `件数 ${cases}`);
  assert.ok(external > 600 && nulls > 100 && dests > 200, `外の道 ${external}・null ${nulls}・行き先 ${dests}（偏り）`);
});

// ─── 7. +native-intent.tsx ───────────────────────────────────────────────────────────────────────────────────

const NI_PATH = path.join(APP_DIR, '+native-intent.tsx');
const NI_SRC = fs.readFileSync(NI_PATH, 'utf8');

/** `+native-intent.tsx` を CommonJS へ変換し、`@/...` の取り込みを差し替えて読み込む（react-native・expo を読まずに動きを確かめる） */
function loadNativeIntent(given) {
  // 未保存の確認は、ここでは素通し（聞く動きは `src/utils/unsaved-link.test.mjs`）
  const stubs = { '@/lib/discard-confirm': { holdLinkIfUnsaved: (to) => to }, ...given };
  const out = ts.transpileModule(NI_SRC, { fileName: '+native-intent.tsx', compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.Preserve } });
  const exports = {};
  const req = (name) => {
    if (!Object.prototype.hasOwnProperty.call(stubs, name)) throw new Error(`許可していない取り込み：${name}`);
    return stubs[name];
  };
  new Function('require', 'exports', 'module', out.outputText)(req, exports, { exports });
  return exports;
}
const FLAGS = (a, b, c) => ({ SHOW_PRO_PLUS: a, DEV_PRO_PLUS_PREVIEW: b, PRO_PLUS_QA: c });

test('+native-intent.tsx：export は externalPath と redirectSystemPath だけ。core の結果をそのまま返す（外の道・外でない入力）', () => {
  const real = { resolveExternalPath: D.resolveExternalPath };
  const ni = loadNativeIntent({ '@/config/feature-flags': FLAGS(true, false, false), '@/lib/deep-link-core': real });
  assert.deepEqual(Object.keys(ni).sort(), ['externalPath', 'redirectSystemPath']);
  const call = (p, initial = false) => ni.redirectSystemPath({ path: p, initial });
  assert.equal(call(`${PROD}://x/trip/reminders`, true), '/proplus/reminders');
  assert.equal(call('/x/camera'), '/');
  assert.equal(call('/x/unknown'), null);
  assert.equal(call('/x/trip/schedule?date=2026-12-20&event=e1'), '/proplus/schedule?date=2026-12-20&event=e1');
  assert.equal(call('/x/trip/schedule?event=AbC_1'), '/proplus/schedule?event=AbC_1', '入力の大文字・小文字を変えない');
  assert.equal(call('/Proplus/Plans?A=B'), '/Proplus/Plans?A=B');
  for (const r of ROUTES) assert.equal(call(r), r);
  for (const s of ['', 'https://example.com', `${PROD}://proplus/plans`, 'javascript:alert(1)']) assert.equal(call(s), s);
});

test('+native-intent.tsx：Pro+ を出してよいかは3つのフラグの OR（公開・開発の Build・検証用の Build）。全部偽なら Pro+ の道はホーム', () => {
  const real = { resolveExternalPath: D.resolveExternalPath };
  for (let mask = 0; mask < 8; mask++) {
    const [a, b, c] = [Boolean(mask & 1), Boolean(mask & 2), Boolean(mask & 4)];
    const ni = loadNativeIntent({ '@/config/feature-flags': FLAGS(a, b, c), '@/lib/deep-link-core': real });
    // `initial`（起動の時）でも開いている時でも同じ：フラグが全部偽なら、起動の時も Pro+ の道へ行かない（R02-36：起動の時だけ許す変異を止める）
    for (const initial of [false, true]) {
      for (const p of ['/x/plans', '/x/trip/schedule?date=2026-12-20&event=e1', '/x/trip/reminders', '/x/trip/packing', '/x/trip/shopping?list=daily', `${PROD}://x/plans`, `${DEV}:///x/trip/reminders`]) {
        const r = ni.redirectSystemPath({ path: p, initial });
        const open = D.resolveExternalPath(p, ON);
        assert.equal(r, a || b || c ? open : '/', `${a} ${b} ${c} initial=${initial} ${p}`);
        if (!(a || b || c)) assert.ok(!/^\/proplus\//.test(r), `フラグ全部偽・initial=${initial} で Pro+ の画面へ：${p} → ${r}`);
      }
      assert.equal(ni.redirectSystemPath({ path: '/x/camera', initial }), '/');
      assert.equal(ni.redirectSystemPath({ path: '/x/unknown', initial }), null);
    }
    // `initial` が真・偽以外（undefined・文字・1・null）でも、フラグが全部偽なら Pro+ の道へ行かない
    if (!(a || b || c)) for (const initial of [undefined, null, 1, 'true', {}, [], 'yes']) assert.equal(ni.redirectSystemPath({ path: '/x/plans', initial }), '/', String(initial));
  }
  // 渡す ctx は { proPlusEnabled: boolean } だけ
  const seen = [];
  const rec = { resolveExternalPath: (p, ctx) => { seen.push([p, ctx]); return 'R'; } };
  const ni = loadNativeIntent({ '@/config/feature-flags': FLAGS(false, false, true), '@/lib/deep-link-core': rec });
  assert.equal(ni.redirectSystemPath({ path: '/x/plans', initial: true }), 'R');
  assert.deepEqual(seen, [['/x/plans', { proPlusEnabled: true }]]);
});

test('+native-intent.tsx：core が例外を投げても、入力をそのまま返す（例外を外へ出さない）', () => {
  const boom = { resolveExternalPath: () => { throw new Error('boom'); } };
  const ni = loadNativeIntent({ '@/config/feature-flags': FLAGS(true, true, true), '@/lib/deep-link-core': boom });
  for (const p of ['/x/camera', '/x/plans', 'https://example.com', '', `${PROD}://x/camera`]) {
    let r;
    assert.doesNotThrow(() => { r = ni.redirectSystemPath({ path: p, initial: true }); });
    assert.equal(r, p);
  }
  // フラグの読み出しの例外も外へ出さない
  const flagsThrow = { get SHOW_PRO_PLUS() { throw new Error('boom'); }, DEV_PRO_PLUS_PREVIEW: false, PRO_PLUS_QA: false };
  const ni2 = loadNativeIntent({ '@/config/feature-flags': flagsThrow, '@/lib/deep-link-core': { resolveExternalPath: D.resolveExternalPath } });
  assert.equal(ni2.redirectSystemPath({ path: '/x/plans', initial: false }), '/x/plans');
});

test('+native-intent.tsx：未保存の確認を通すのは、開いている時で行き先が在る時だけ。起動の時と null は通さない', () => {
  const held = [];
  const ni = loadNativeIntent({
    '@/config/feature-flags': FLAGS(true, false, false),
    '@/lib/deep-link-core': { resolveExternalPath: D.resolveExternalPath },
    '@/lib/discard-confirm': { holdLinkIfUnsaved: (to) => (held.push(to), 'HELD') },
  });
  assert.equal(ni.redirectSystemPath({ path: '/x/camera', initial: false }), 'HELD');
  assert.equal(ni.redirectSystemPath({ path: '/history', initial: false }), 'HELD');
  assert.equal(ni.redirectSystemPath({ path: '/x/camera', initial: true }), '/');
  assert.equal(ni.redirectSystemPath({ path: '/x/unknown', initial: false }), null);
  assert.equal(ni.externalPath('/x/camera'), '/');
  assert.deepEqual(held, ['/', '/history']);
});

test('静的：+native-intent.tsx の取り込みは core・フラグの定義・未保存の確認だけ。async・await・Date・通信・react-native・expo を使わない。try/catch を持つ', () => {
  assert.deepEqual(pureCoreImportViolations(NI_SRC, {
    '@/config/feature-flags': ['DEV_PRO_PLUS_PREVIEW', 'PRO_PLUS_QA', 'SHOW_PRO_PLUS'],
    '@/lib/deep-link-core': ['resolveExternalPath'],
    '@/lib/discard-confirm': ['holdLinkIfUnsaved'],
  }, '+native-intent.tsx'), []);
  assert.deepEqual(pureCoreViolations(NI_SRC, '+native-intent.tsx'), []);
  // 取り込みの文の数は3つだけ（全部の取り込みが許可リストの中にある）
  const sf = ts.createSourceFile('+native-intent.tsx', NI_SRC.replace(/\r\n/g, '\n'), ts.ScriptTarget.ES2022, true, ts.ScriptKind.TSX);
  assert.equal(sf.statements.filter((s) => ts.isImportDeclaration(s)).length, 3);
  // export は2関数だけ。行き先を決める `externalPath` は try/catch を持ち、catch は入力（path）を返す
  const exported = sf.statements.filter((s) => (ts.canHaveModifiers(s) ? ts.getModifiers(s) ?? [] : []).some((m) => m.kind === ts.SyntaxKind.ExportKeyword));
  assert.deepEqual(exported.map((s) => s.name?.text), ['externalPath', 'redirectSystemPath']);
  const [fn, redirect] = exported;
  assert.ok(ts.isFunctionDeclaration(fn) && ts.isFunctionDeclaration(redirect));
  // `redirectSystemPath` は async でなく（聞かない時は同期で返す）、行き先を決めて確認へ渡すだけ
  assert.ok(!(ts.getModifiers(redirect) ?? []).some((m) => m.kind === ts.SyntaxKind.AsyncKeyword));
  assert.deepEqual(redirect.body.statements.map((s) => s.getText(sf)), ['const to = externalPath(path);', 'return initial || to === null ? to : holdLinkIfUnsaved(to);']);
  const tries = [];
  const visit = (n) => { if (ts.isTryStatement(n)) tries.push(n); ts.forEachChild(n, visit); };
  visit(fn);
  assert.equal(tries.length, 1);
  assert.ok(tries[0].catchClause, 'catch が無い');
  const ret = tries[0].catchClause.block.statements;
  assert.equal(ret.length, 1);
  assert.ok(ts.isReturnStatement(ret[0]) && ret[0].expression && ts.isIdentifier(ret[0].expression) && ret[0].expression.text === 'path');
  // 関数の本体は try/catch だけ（core の外で何かをしない）
  assert.equal(fn.body.statements.length, 1);
  assert.ok(ts.isTryStatement(fn.body.statements[0]));
  // 起動の時（`initial`）は規則に使わない：本体に `initial` の名前が1つも出ない。引数の分割で取り出すのも `path` だけ（R02-36）
  const idents = [];
  const walkIdent = (n) => { if (ts.isIdentifier(n)) idents.push(n.text); ts.forEachChild(n, walkIdent); };
  walkIdent(fn.body);
  assert.ok(!idents.includes('initial'), '本体が initial を読んでいる');
  assert.deepEqual(fn.parameters.map((p) => p.name.getText(sf)), ['path'], '引数は path だけ');
  // flag の式は3つの OR だけ（呼び出しの第2引数は { proPlusEnabled: SHOW_PRO_PLUS || DEV_PRO_PLUS_PREVIEW || PRO_PLUS_QA }）
  assert.deepEqual([...new Set(idents.filter((x) => /PRO_PLUS/.test(x)))].sort(), ['DEV_PRO_PLUS_PREVIEW', 'PRO_PLUS_QA', 'SHOW_PRO_PLUS']);
});

test('静的：deep-link-core.ts は純粋（async・await・通信・時計の直読み・乱数・react-native・expo を使わない）。取り込みは設定の定数だけ', () => {
  const source = fs.readFileSync(path.join(ROOT, 'src', 'lib', 'deep-link-core.ts'), 'utf8');
  assert.deepEqual(pureCoreViolations(source, 'deep-link-core.ts'), []);
  assert.deepEqual(pureCoreImportViolations(source, { '@/config/apple-companion': ['APPLE_EXTERNAL_LINK'] }, 'deep-link-core.ts'), []);
  for (const bad of ['const x = Date.now();', 'async function f() {}', 'import { Linking } from "react-native";', 'fetch("u");']) {
    assert.ok(pureCoreViolations(bad).length > 0 || pureCoreImportViolations(bad, {}).length > 0, bad);
  }
});

test('静的：+native-intent.tsx は src/app の直下（ルートにならない `+` ファイル）。他に `+` で始まる Expo Router の特殊ファイルを足していない', () => {
  assert.ok(fs.existsSync(NI_PATH));
  const specials = fs.readdirSync(APP_DIR).filter((f) => f.startsWith('+'));
  assert.deepEqual(specials, ['+native-intent.tsx']);
  assert.ok(!ROUTES.some((r) => r.includes('native-intent')));
});
