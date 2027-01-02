/**
 * 公開の前の検査（T32）の本体。読むだけで、何も書かず、外部へ接続しない。
 * 「分からない」は全部「よい」にしない（読めない・欄が無い・git が失敗 → problems に入る）。
 * よい、は problems が空の時だけ。warnings は合格でも目立つ形で出す。最後に審査へ出すかを決めるのは Human。
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = fileURLToPath(new URL('../../', import.meta.url));
export const BUNDLE_ID = 'com.estep.travelratecamera';

export function gitRunner(root) {
  return (args) => {
    try {
      return { ok: true, out: execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 32 * 1024 * 1024 }) };
    } catch {
      return { ok: false, out: '' };
    }
  };
}

/** UTF-8（BOM 可）か UTF-16LE（PowerShell 5.1 の `>`）。化けた文字があれば投げる */
export function decodeText(buf) {
  const utf16 = buf[0] === 0xff && buf[1] === 0xfe;
  return new TextDecoder(utf16 ? 'utf-16le' : 'utf-8', { fatal: true }).decode(buf);
}

export const readText = (root, file) => decodeText(readFileSync(join(root, file)));
export const readJson = (root, file) => JSON.parse(readText(root, file));

const isPushed = (git, rev) => {
  const r = git(['branch', '-r', '--contains', rev]);
  return r.ok && r.out.trim() !== '';
};
const NOT_PUSHED = '（手元の origin の記録で見ている。git fetch してから流し直す）';

// Expo は app.config.ts を app.config.js より先に読む（在れば、今の守りごと置き換わる）
const OTHER_APP_CONFIGS = ['ts', 'mts', 'cts', 'mjs', 'cjs'].map((ext) => `app.config.${ext}`);
const LISTED_DIRS = ['src/config', 'src/utils'];

/** 検査が読む元：作業フォルダーか、ある commit の中身。読めない時は投げる。一覧はファイルだけ（commit の一覧と同じ） */
const workSource = (root) => ({
  read: (file) => readText(root, file),
  list: () => [
    ...LISTED_DIRS.flatMap((dir) =>
      readdirSync(join(root, dir), { recursive: true, withFileTypes: true })
        .filter((e) => !e.isDirectory())
        .map((e) => relative(root, join(e.parentPath, e.name)).replaceAll('\\', '/')),
    ),
    ...OTHER_APP_CONFIGS.filter((file) => existsSync(join(root, file))),
  ],
});
const commitSource = (git, hash) => {
  const run = (args) => {
    const r = git(args);
    if (!r.ok || r.out === '') throw new Error('commit の中身が読めません');
    return r.out;
  };
  return {
    read: (file) => run(['show', `${hash}:${file}`]).replace(/^\uFEFF/, ''),
    list: () => run(['ls-tree', '-r', '-z', '--name-only', hash, '--', ...LISTED_DIRS, ...OTHER_APP_CONFIGS]).split('\0').filter(Boolean),
  };
};

// ---- 1. Build 番号 ----

const lower = (v) => (typeof v === 'string' ? v.trim().toLowerCase() : null);

/** 12・"12"・"012" は同じ番号。数字だけでない物は null（分からない） */
function buildNumber(v) {
  const s = typeof v === 'number' ? String(v) : typeof v === 'string' ? v.trim() : '';
  return /^\d+$/.test(s) ? s.replace(/^0+(?=\d)/, '') : null;
}

/** 1.0 と 1.0.0 は同じ版の候補にする（候補が増える側＝止まる側） */
function versionKey(v) {
  if (typeof v !== 'string' || !/^\d+(\.\d+)*$/.test(v.trim())) return null;
  const parts = v.trim().split('.').map(Number);
  while (parts.length > 1 && parts.at(-1) === 0) parts.pop();
  return parts.join('.');
}

export function checkBuildNumber({ list, build, version, git }) {
  const problems = [];
  const notes = [];
  const warnings = [];
  const done = (row) => ({ problems, notes, warnings, row });
  const want = buildNumber(build);
  const wantVersion = versionKey(version);
  if (want === null || wantVersion === null) {
    problems.push('--build は数字、--version は 1.0.0 の形で指定してください');
    return done();
  }
  if (!Array.isArray(list) || list.some((r) => r === null || typeof r !== 'object')) {
    problems.push('一覧の形が違います（eas build:list --json の配列ではありません）');
    return done();
  }
  // eas build:list は --limit が無ければ 10 件、多くても 50 件
  if (list.length === 10 || list.length === 50) notes.push(`注意：一覧がちょうど ${list.length} 件です。続きがあるかもしれません（--limit 50 と --app-build-version ${build} で絞って書き出し直す）`);

  // 内部配布・シミュレーター用・失敗・取り消しの Build は審査に出せない
  const notForStore = (r) => ['internal', 'simulator'].includes(lower(r.distribution)) || r.isForIosSimulator === true;
  const cannotSubmit = (r) => notForStore(r) || ['errored', 'canceled'].includes(lower(r.status));
  const found = [];
  const unclear = [];
  for (const row of list) {
    if (lower(row.platform) === 'android') continue;
    const n = buildNumber(row.appBuildVersion);
    const v = versionKey(row.appVersion);
    if (n === want && v === wantVersion) found.push(row);
    else if ((n === null || n === want) && (v === null || v === wantVersion)) {
      if (!['errored', 'canceled'].includes(lower(row.status))) unclear.push(row);
    } else if (n === want) notes.push(`同じ番号で別の版の Build があります（版 ${row.appVersion}・profile ${row.buildProfile}）。審査の画面で版を取り違えないこと`);
  }
  const main = found.filter((r) => !cannotSubmit(r));
  const single = main.length === 1 && lower(main[0].distribution) === 'store';
  // 出せる STORE の行がちょうど 1 つの時だけ、内部配布・シミュレーター用の「読めない行」を外す
  const blocking = unclear.filter((r) => !(single && notForStore(r)));
  if (blocking.length > 0) problems.push(`番号か版が読めない行が ${blocking.length} つあり、指定の Build と区別できません`);
  if (found.length === 0) {
    problems.push(`Build ${build}（版 ${version}）は一覧に無い（もっと前の Build かもしれない。--offset で続きを書き出してください）`);
    return done();
  }
  if (main.length === 0) {
    problems.push('番号と版の合う行は、内部配布・シミュレーター用・失敗・取り消しの Build だけです');
    return done();
  }
  if (main.length > 1) {
    problems.push(`番号と版の合う行が ${main.length} つあります（profile：${main.map((r) => r.buildProfile ?? '不明').join('、')}）`);
    return done();
  }
  const others = found.length - main.length + unclear.length - blocking.length;
  if (others > 0) notes.push(`注意：同じ番号の内部配布・シミュレーター用・失敗・取り消しの Build が ${others} つあります（審査には出せない物）`);

  const row = main[0];
  const need = (ok, label, value) => {
    if (!ok) problems.push(`${label}（今の値：${value === undefined || value === null || value === '' ? '不明' : JSON.stringify(value)}）`);
  };
  need(typeof row.id === 'string' && row.id !== '', 'id が読めません', row.id);
  need(typeof row.completedAt === 'string' && row.completedAt !== '', '完了の日時 completedAt が読めません', row.completedAt);
  need(String(row.appVersion).trim() === String(version).trim(), '版の書き方が指定と違います', row.appVersion);
  need(lower(row.platform) === 'ios', 'platform が iOS ではありません', row.platform);
  need(lower(row.status) === 'finished', 'status が完了（FINISHED）ではありません', row.status);
  need(row.buildProfile === 'production', 'buildProfile が production ではありません', row.buildProfile);
  need(lower(row.distribution) === 'store', 'distribution が store ではありません', row.distribution);
  need(row.isForIosSimulator === false, 'シミュレーター用でないと確かめられません', row.isForIosSimulator);

  const hash = row.gitCommitHash;
  if (typeof hash !== 'string' || !/^[0-9a-f]{40}$/i.test(hash)) need(false, 'gitCommitHash が読めません', hash);
  else if (!git(['cat-file', '-e', `${hash}^{commit}`]).ok) need(false, 'gitCommitHash の commit がこの repo に在りません', hash);
  else {
    // その commit の中身に、check:release と同じ検査を通す
    const source = commitSource(git, hash);
    const release = checkRelease(source);
    for (const p of release.problems) problems.push(`Build の commit ${hash.slice(0, 7)}：${p}`);
    if (release.scope && release.scope.version !== String(version).trim()) problems.push(`Build の commit の決めの版 ${release.scope.version} が --version ${version} と違います`);
    need(isPushed(git, hash), `その commit が push 済みだと確かめられません${NOT_PUSHED}`, hash);
    if (requiresCommit(source)) notes.push('確かめた：その commit の eas.json に cli.requireCommit: true があります（未 commit の変更が在ると Build できない設定）');
    else warnings.push('この合格は、未 commit の変更が入っていない証拠ではない（E10）。eas.json に cli.requireCommit が無い commit の Build は、手元の作業フォルダーの中身がそのまま送られる');
  }
  return done(row);
}

function requiresCommit(source) {
  try {
    return JSON.parse(source.read('eas.json')).cli?.requireCommit === true;
  } catch {
    return false;
  }
}

// ---- 2. 公開の設定 ----

const FLAGS = 'src/config/feature-flags.ts';
const GATEWAY = 'src/config/ai-gateway.ts';

/** design/t05-release-switches-2026-12.md の表の 11 個：[名前, ファイル, 値の形] */
export const SETTINGS = [
  ['SHOW_PRO', FLAGS, 'bool'],
  ['SHOW_PRO_PLUS', FLAGS, 'bool'],
  ['AI_GATEWAY_URL', GATEWAY, 'url'],
  ['SHOW_ITINERARY_IMPORT', FLAGS, 'bool'],
  ['SHOW_AI_ASSISTANT', FLAGS, 'bool'],
  ['AI_CONVERSATION_READY', GATEWAY, 'bool'],
  ['AI_VOICE_CAPTURE_READY', GATEWAY, 'bool'],
  ['SHOW_MULTILINGUAL_UI', FLAGS, 'bool'],
  ['SHOW_REGIONAL_FORMATS', FLAGS, 'bool'],
  ['FX_RELAY_URL', 'src/config/fx.ts', 'url'],
  ['OPEN_SPEC_CURRENCIES', 'src/utils/price-reading-spec.ts', 'list'],
];

const SHAPE = {
  bool: (v) => typeof v === 'boolean',
  url: (v) => v === null || typeof v === 'string',
  list: (v) => Array.isArray(v) && v.every((x) => typeof x === 'string') && new Set(v).size === v.length,
};

/** 公開版に入れてよい拡張（appex・Watch・App Clip）の bundle ID の一覧の形 */
export const isExtensionList = (v) => SHAPE.list(v) && v.every((id) => id !== '');

const canon = (v) => JSON.stringify(Array.isArray(v) ? [...v].sort() : v);

/** TypeScript を実行せずに `export const NAME = <式>;` の式を読む。1 回でない時は undefined */
function declaration(source, name) {
  const body = stripComments(source);
  const declared = [...body.matchAll(new RegExp(`export\\s+(?:const|let|var)\\s+${name}\\b`, 'g'))];
  const m = new RegExp(`^export const ${name}\\b[^=\\n]*=([^;]*);[ \\t]*$`, 'm').exec(body);
  return declared.length === 1 && m ? m[1].trim() : undefined;
}

const stripComments = (source) =>
  source
    .replace(/\r\n/g, '\n')
    .replace(/('(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`)|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, (_, str) => str ?? '');

/** 直書き（true・false・null・'文字'・['文字']）だけを値にする。ほかは undefined（読めない） */
export function readSetting(source, name) {
  const text = declaration(source, name);
  if (text === undefined) return undefined;
  if (text === 'true' || text === 'false' || text === 'null') return JSON.parse(text);
  const str = "'[^'\\\\\\n]*'";
  if (new RegExp(`^${str}$`).test(text)) return text.slice(1, -1);
  if (new RegExp(`^\\[\\s*(?:${str}\\s*(?:,\\s*${str}\\s*)*,?\\s*)?\\]$`).test(text)) return [...text.matchAll(new RegExp(str, 'g'))].map((x) => x[0].slice(1, -1));
  return undefined;
}

const RESOLVED = 'src/config/ai-gateway-resolved.ts';

/**
 * 11 個の外で、公開の範囲を変え得る物の固定の一覧：[名前, ファイル, 式]。式を変える時・公開フラグを足す時は、ここを直す
 * （公開の範囲そのものなら、SETTINGS・release-scope.json・design/t05 の表も）。
 */
export const FIXED = [
  // PC の要らない DEV旅レートの印。公開用の profile に入っていたら app.config.js が Build を止める
  ['STANDALONE_DEV', FLAGS, "process.env.EXPO_PUBLIC_TABIRATE_STANDALONE === '1'"],
  ['DEV_BYPASS_FREE_LIMITS', FLAGS, '__DEV__ || STANDALONE_DEV'],
  ['DEV_PRO_PLUS_PREVIEW', FLAGS, '__DEV__ || STANDALONE_DEV'],
  ['DEV_MULTILINGUAL_PREVIEW', FLAGS, '__DEV__ || STANDALONE_DEV'],
  ['PRO_PLUS_QA', FLAGS, "process.env.EXPO_PUBLIC_PRO_PLUS_QA === '1'"],
  ['FX_SOURCE', 'src/config/fx.ts', "fxSourceFor((typeof __DEV__ !== 'undefined' && __DEV__) || process.env.EXPO_PUBLIC_TABIRATE_STANDALONE === '1')"],
  ['FRANKFURTER_RATES_URL', 'src/config/fx.ts', "'https://api.frankfurter.dev/v2/rates'"],
  ['AI_VOICE_HALF_DUPLEX', GATEWAY, 'true'],
  ['ASSIST_GATE_OPEN', 'src/config/assist-gate.ts', 'SHOW_AI_ASSISTANT || DEV_PRO_PLUS_PREVIEW || PRO_PLUS_QA'],
  ['ITINERARY_GATE_OPEN', 'src/config/itinerary-gate.ts', 'SHOW_ITINERARY_IMPORT || DEV_PRO_PLUS_PREVIEW || PRO_PLUS_QA'],
  ['RESOLVED_AI_GATEWAY_URL', RESOLVED, 'AI_GATEWAY_URL ?? DEV_GATEWAY_URL_OVERRIDE ?? QA_GATEWAY_URL_OVERRIDE'],
  // 値札の読み取りの入口の通貨。`OPEN_SPEC_CURRENCIES` を通さずに直接足すと公開の範囲が変わる
  ['OCR_PRICE_READING_CURRENCIES', 'src/utils/extract-prices.ts', "[ 'USD', 'KRW', 'TWD', 'THB', 'EUR', 'GBP', 'JPY', ...OPEN_SPEC_CURRENCIES, ]"],
];
/** 文ごと固定する物（空白をつめて比べる）：[名前, ファイル, 文]。export しない __DEV__・env の式も、ここに無ければ不合格 */
export const FIXED_STATEMENTS = [
  ['fxSourceFor', 'src/config/fx.ts', "return isDev === true ? 'mock' : 'relay';"],
  [
    'DEV_GATEWAY_URL_OVERRIDE',
    RESOLVED,
    'const DEV_GATEWAY_URL_OVERRIDE: string | null = resolveDevGatewayUrl({ isDev: __DEV__, variant: APP_VARIANT, raw: process.env.EXPO_PUBLIC_AI_GATEWAY_DEV_URL, });',
  ],
  [
    'QA_GATEWAY_URL_OVERRIDE',
    RESOLVED,
    'const QA_GATEWAY_URL_OVERRIDE: string | null = resolveQaGatewayUrl({ qa: PRO_PLUS_QA, isDev: __DEV__, variant: APP_VARIANT, raw: process.env.EXPO_PUBLIC_AI_GATEWAY_QA_URL, });',
  ],
  // 値札の読み取りの入口：固定した一覧から作った集まりと、判定の本体
  ['OCR_PRICE_READING_SET', 'src/utils/extract-prices.ts', 'const OCR_PRICE_READING_SET: ReadonlySet<string> = new Set(OCR_PRICE_READING_CURRENCIES);'],
  [
    'ocrPriceReadingEnabled',
    'src/utils/extract-prices.ts',
    "export function ocrPriceReadingEnabled(currency: unknown): boolean { return typeof currency === 'string' && OCR_PRICE_READING_SET.has(currency); }",
  ],
];
/** 名前は公開フラグに似るが、公開の範囲を変えない物 */
const NOT_A_GATE = ['DEV_ISOLATED_VARIANT'];
const GATE_NAME = /^(?:SHOW|DEV|ENABLE|PREVIEW)_|_(?:READY|OPEN|QA|ENABLED|SOURCE|URL|PREVIEW)$/;
const HOW_TO_FIX =
  'わざと変えたのなら scripts/release/release-lib.mjs の FIXED・FIXED_STATEMENTS（固定の一覧）を直し、src/config/release-check.test.mjs を流す。公開の範囲が変わるなら Human の決定のうえで、SETTINGS・release-scope.json・design/t05 の表にも足す（承認は取り直し）';

/** 固定の式・知らない公開フラグ・設定ファイルの横のファイル（.native などは実機でそちらが使われる） */
function checkFixed(source) {
  const problems = [];
  let files;
  try {
    files = source.list();
  } catch {
    return ['src/config の一覧が読めません'];
  }
  const known = new Set([...SETTINGS, ...FIXED].map(([name, file]) => `${file}:${name}`));
  for (const [name, file, expected] of FIXED) {
    let text;
    try {
      text = declaration(source.read(file), name);
    } catch {
      text = undefined;
    }
    if (text?.replace(/\s+/g, ' ') !== expected) problems.push(`${name}：${file} の式が固定の「${expected}」と違うか読めません。${HOW_TO_FIX}`);
  }
  for (const [name, file, statement] of FIXED_STATEMENTS) {
    known.add(`${file}:${name}`);
    let body = '';
    try {
      body = stripComments(source.read(file)).replace(/\s+/g, ' ');
    } catch {
      // 読めない時は、下の「違う」に入る
    }
    if (!body.includes(statement)) problems.push(`${name}：${file} の文が固定と違うか読めません。${HOW_TO_FIX}`);
  }
  for (const file of files.filter((f) => OTHER_APP_CONFIGS.includes(f))) problems.push(`${file}：app.config.js の代わりに読まれ得る設定があります（消す）`);
  for (const file of files) {
    const side = /^src\/config\//.test(file) ? !/(?:\.test\.mjs|(?<!\.(?:ios|android|native|web))\.(?:ts|json))$/.test(file) : /^src\/utils\/(?:price-reading-spec|extract-prices)\.(?!ts$|test\.mjs$)/.test(file);
    if (side) problems.push(`${file}：設定の横のファイルがあります（.ios・.native・.android・.js などは、実機でそちらが使われ得る）。${HOW_TO_FIX}`);
    if (!/^src\/config\/.*(?<!\.test)\.ts$/.test(file)) continue;
    let body;
    try {
      body = stripComments(source.read(file));
    } catch {
      problems.push(`${file} が読めません`);
      continue;
    }
    if (/^\s*export\s*(?:\{|\*|default\b)/m.test(body)) problems.push(`${file}：export {…}・export *・export default は、中の公開フラグを確かめられません（export const で書く）`);
    for (const [, exported, name, rest] of body.matchAll(/^(export\s+)?(?:const|let|var)\s+(\w+)([^;]*)/gm)) {
      if (known.has(`${file}:${name}`) || NOT_A_GATE.includes(name)) continue;
      // export しない物は __DEV__・env を読む時だけ（手元の状態の変数は数えない）
      if (/__DEV__|process\.env/.test(rest) || (exported && (GATE_NAME.test(name) || /=\s*(?:true|false)\s*$/.test(rest)))) problems.push(`${name}：${file} に知らない公開フラグがあります。${HOW_TO_FIX}`);
    }
  }
  return problems;
}

const SCOPE = 'scripts/release/release-scope.json';

/** 決めの表とコードの値の比べと固定の一覧（承認と git は見ない。npm test でも走る） */
export function compareScope(root) {
  return compareSource(workSource(root));
}

function compareSource(source) {
  const json = (file) => JSON.parse(source.read(file));
  let scope;
  try {
    scope = json(SCOPE);
  } catch {
    return { problems: ['決めのファイル release-scope.json が読めません'], scope: null };
  }
  const table = scope?.settings;
  if (typeof scope?.version !== 'string' || table === null || typeof table !== 'object') return { problems: ['release-scope.json に version か settings がありません'], scope: null };
  const problems = [];
  const names = SETTINGS.map(([name]) => name);
  for (const key of Object.keys(table)) if (!names.includes(key)) problems.push(`release-scope.json に知らない設定 ${key} があります`);
  if (!isExtensionList(scope.allowedExtensions)) problems.push('release-scope.json の allowedExtensions が、重複の無い bundle ID の一覧ではありません');
  const actual = {};
  for (const [name, file, shape] of SETTINGS) {
    let value;
    try {
      value = readSetting(source.read(file), name);
    } catch {
      value = undefined;
    }
    actual[name] = value;
    if (value === undefined || !SHAPE[shape](value)) problems.push(`${name}：${file} の値が読めません`);
    else if (!Object.hasOwn(table, name) || !SHAPE[shape](table[name])) problems.push(`${name}：release-scope.json に正しい形の値がありません`);
    else if (canon(value) !== canon(table[name])) problems.push(`${name}：決め（${SCOPE}）${canon(table[name])} とコード（${file}）${canon(value)} が違います`);
  }
  try {
    if (json('src/config/multilingual-ui-flag.json').SHOW_MULTILINGUAL_UI !== actual.SHOW_MULTILINGUAL_UI) problems.push('写し multilingual-ui-flag.json の値が SHOW_MULTILINGUAL_UI と違います');
  } catch {
    problems.push('写し multilingual-ui-flag.json が読めません');
  }
  problems.push(...checkFixed(source));
  return { problems, scope };
}

/** eas.json の build.production に許す物 */
const PRODUCTION_RULE = {
  keys: ['distribution', 'autoIncrement', 'env', 'ios'],
  ios: ['resourceClass'],
  distribution: 'store',
  env: { EXPO_PUBLIC_PRO_PLUS_QA: '0', EXPO_PUBLIC_AI_GATEWAY_QA_URL: 'off' },
};

/** eas.json の build.production は、知っている欄だけ。違えば理由 */
function productionProblem(source) {
  const only = (o, keys) => o !== null && typeof o === 'object' && Object.keys(o).every((k) => keys.includes(k));
  let p;
  try {
    p = JSON.parse(source.read('eas.json')).build.production;
  } catch {
    p = undefined;
  }
  const ok =
    only(p, PRODUCTION_RULE.keys) &&
    p.distribution === PRODUCTION_RULE.distribution &&
    (p.ios === undefined || only(p.ios, PRODUCTION_RULE.ios)) &&
    only(p.env, Object.keys(PRODUCTION_RULE.env)) &&
    Object.entries(PRODUCTION_RULE.env).every(([name, value]) => p.env[name] === value);
  return ok
    ? null
    : 'eas.json の production が決まった形ではありません（distribution "store"・env は QA の 2 つが "0" と "off" だけ・知らない欄は不可。欄を足すのなら scripts/release/release-lib.mjs の PRODUCTION_RULE を直す）';
}

function isDate(text) {
  if (typeof text !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const date = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(text);
}

/** 承認した中身の指紋。版・値・この道具が持つ決め（固定の一覧など）のどれを変えても、前の承認は使えない */
export function scopeFingerprint(scope) {
  const values = SETTINGS.map(([name]) => `${name}=${canon(scope.settings[name])}`);
  const rules = JSON.stringify([BUNDLE_ID, SETTINGS, FIXED, FIXED_STATEMENTS, NOT_A_GATE, GATE_NAME.source, PRODUCTION_RULE, OTHER_APP_CONFIGS]);
  return createHash('sha256').update([scope.version, ...values, `allowedExtensions=${canon(scope.allowedExtensions)}`, rules].join('\n')).digest('hex').slice(0, 16);
}

/** 為替の中継の URL を入れるのは、DB 版 8 の守り（`HX-1-GUARD`）を外してから（t05 の段 3）。URL が空の間は見ない */
function fxGuardProblem(source) {
  const guard = 'src/components/db-provider.native.tsx';
  try {
    if (!readSetting(source.read('src/config/fx.ts'), 'FX_RELAY_URL')) return null;
    // 注釈の印だけを消しても通らないように、守りの実体（版 8 を開くかの判定と、その引き渡し）も見る
    return /HX-1-GUARD|ALLOW_V8|isV8Allowed|allowV8|v8-guard-core/.test(source.read(guard)) ? `FX_RELAY_URL が空でないのに、${guard} に HX-1-GUARD の守りが残っています（先に外す）` : null;
  } catch {
    return `FX_RELAY_URL の前提（${guard} の HX-1-GUARD）が確かめられません`;
  }
}

/** 公開の中身の検査（作業フォルダーにも、Build の commit にも同じ物を通す） */
function checkRelease(source) {
  const { problems, scope } = compareSource(source);
  try {
    const app = JSON.parse(source.read('app.json')).expo;
    if (scope && app.version !== scope.version) problems.push(`app.json の版 ${app.version} が決めの版 ${scope.version} と違います`);
    if (app.ios.bundleIdentifier !== BUNDLE_ID) problems.push(`app.json の bundle ID が ${BUNDLE_ID} ではありません`);
  } catch {
    problems.push('app.json が読めません');
  }
  const production = productionProblem(source);
  if (production) problems.push(production);
  const fxGuard = fxGuardProblem(source);
  if (fxGuard) problems.push(fxGuard);
  if (scope && SETTINGS.every(([name]) => Object.hasOwn(scope.settings, name))) {
    const a = scope.humanApproval;
    const print = scopeFingerprint(scope);
    const approved = a?.status === '済' && typeof a.by === 'string' && [...a.by.trim()].length >= 2 && isDate(a.date) && a.fingerprint === print;
    if (!approved) problems.push(`${problems.length === 0 ? '合っているが、' : ''}まだ Human の承認が無い（承認する時は humanApproval を status "済"・by（2 文字以上）・date（在る日付）・fingerprint "${print}" にする。書いたら commit・push し、その commit から Build を作る。承認の前の commit の Build は、後で承認しても不合格のまま）`);
  }
  return { problems, scope };
}

export function checkReleaseConfig({ root, git }) {
  const notes = [];
  const problems = [];

  const status = git(['status', '--porcelain', '--untracked-files=all']);
  if (!status.ok) problems.push('git status が失敗しました');
  else if (status.out.trim() !== '') problems.push(`未 commit・未追跡の変更があります（${status.out.trim().split('\n').length} 件）`);
  if (!isPushed(git, 'HEAD')) problems.push(`HEAD が push 済みだと確かめられません${NOT_PUSHED}`);
  const files = git(['ls-files', '-v', '-z']);
  if (!files.ok || files.out === '') problems.push('git の追跡ファイルの一覧が読めません');
  else {
    const tracked = files.out.split('\0').filter(Boolean);
    // 小文字の印は assume-unchanged、S は skip-worktree（どちらも git status に変更が出ない）
    const hidden = tracked.filter((line) => /^[a-zS] /.test(line)).map((line) => line.slice(2));
    if (hidden.length > 0) problems.push(`変更が隠れる印（skip-worktree・assume-unchanged）の付いたファイルがあります：${hidden.join('、')}（git update-index --no-skip-worktree / --no-assume-unchanged）`);
    // 名前だけを見る（中身は読まない）。.env.example は意図して追跡している見本
    const env = tracked.map((line) => line.slice(2)).filter((f) => /(^|\/)\.env[^/]*(\/|$)/i.test(f) && !/(^|\/)\.env\.example$/.test(f));
    if (env.length > 0) problems.push(`.env のファイルが追跡されています：${env.join('、')}`);
  }
  // .gitignore に無いのに git status に出ない物（.git/info/exclude・手元の除外の設定）。eas-cli は Build に送り得る
  const others = git(['ls-files', '--others', '--exclude-per-directory=.gitignore', '-z']);
  if (!others.ok) problems.push('隠れたファイルの有無が確かめられません');
  else {
    const names = others.out.split('\0').filter(Boolean);
    if (names.length > 0 && status.ok && status.out.trim() === '') problems.push(`除外の設定で隠れた未追跡のファイルがあります（.git/info/exclude か core.excludesFile）：${names.slice(0, 5).join('、')}${names.length > 5 ? ` ほか ${names.length - 5} 件` : ''}`);
  }
  try {
    if (readJson(root, 'eas.json').cli?.requireCommit !== true) notes.push('注意：eas.json に cli.requireCommit がありません（未 commit の変更が Build に入り得る。入れるかは Human＝E10）');
  } catch {
    problems.push('eas.json が読めません');
  }

  // git の問題が無く中身も合う時だけ「合っているが」と言う
  const release = checkRelease(workSource(root)).problems;
  if (problems.length > 0) for (let i = 0; i < release.length; i += 1) release[i] = release[i].replace(/^合っているが、/, '');
  problems.push(...release);
  return { problems, notes };
}
