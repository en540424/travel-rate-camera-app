/**
 * T32「検証用の Build を間違えて審査に出さない」ための検査（scripts/release/）。
 * 一番守る性質：分からない時に「よい」と言わない。
 * 公開の設定を変えたら、決めの表 scripts/release/release-scope.json も直す（下の 1 つ目が見る。承認の有無はここでは見ない）。
 */
import { deepEqual, equal, match, ok, throws } from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { crc32, deflateRawSync } from 'node:zlib';

import { checkIpa, openZip, parsePlist } from '../../scripts/release/ipa-lib.mjs';
import { checkBuildNumber, checkReleaseConfig, compareScope, decodeText, gitRunner, readSetting, ROOT, scopeFingerprint, SETTINGS } from '../../scripts/release/release-lib.mjs';

const temps = [];
const temp = () => {
  const dir = mkdtempSync(join(tmpdir(), 'trc-release-'));
  temps.push(dir);
  return dir;
};
after(() => temps.forEach((d) => rmSync(d, { recursive: true, force: true })));

const put = (root, file, text) => {
  mkdirSync(dirname(join(root, file)), { recursive: true });
  writeFileSync(join(root, file), text);
};
const get = (root, file) => readFileSync(join(root, file), 'utf8');
const edit = (root, file, from, to) => {
  const text = get(root, file);
  ok(text.includes(from), `${file} に ${from} がある`);
  put(root, file, text.replace(from, to));
};

/*
 * 以下の試験の土台は、repo の今の値を写さない固定の見本（公開の設定を開ける・版を上げる・Human が承認する、で落ちないように）。
 * repo の実物を見るのは、最初の「決めの表とコードの値が合う」と、最後の命令の合格の 1 件だけ。
 */
const LANGUAGES = ['de', 'en', 'es', 'fr', 'id', 'it', 'ja', 'ko', 'pt', 'th', 'vi', 'zh-Hans', 'zh-Hant'];
const VALUES = {
  SHOW_PRO: true,
  SHOW_PRO_PLUS: false,
  AI_GATEWAY_URL: null,
  SHOW_ITINERARY_IMPORT: false,
  SHOW_AI_ASSISTANT: false,
  AI_CONVERSATION_READY: false,
  AI_VOICE_CAPTURE_READY: false,
  SHOW_MULTILINGUAL_UI: false,
  SHOW_REGIONAL_FORMATS: false,
  FX_RELAY_URL: '',
  OPEN_SPEC_CURRENCIES: ['AUD', 'CAD'],
};
const QA_URL = 'https://qa.example.invalid';
const NEUTRAL = { EXPO_PUBLIC_PRO_PLUS_QA: '0', EXPO_PUBLIC_AI_GATEWAY_QA_URL: 'off' };
const EAS = JSON.stringify({ build: { production: { env: NEUTRAL }, 'testflight-proplus-qa': { env: { EXPO_PUBLIC_PRO_PLUS_QA: '1', EXPO_PUBLIC_AI_GATEWAY_QA_URL: QA_URL } } } });
const literal = (v) => (Array.isArray(v) ? `[${v.map(literal).join(', ')}]` : typeof v === 'string' ? `'${v}'` : String(v));

function fixture() {
  const root = temp();
  put(root, 'app.json', '{ "expo": { "name": "旅レートカメラ", "version": "1.0.0", "ios": { "bundleIdentifier": "com.estep.travelratecamera" } } }');
  put(root, 'eas.json', EAS);
  put(root, 'scripts/release/release-scope.json', JSON.stringify({ version: '1.0.0', humanApproval: { status: '未', by: '', date: '', fingerprint: '' }, settings: VALUES }, null, 1));
  put(root, 'src/config/multilingual-ui-flag.json', '{ "SHOW_MULTILINGUAL_UI": false }');
  for (const file of new Set(SETTINGS.map(([, f]) => f))) {
    put(root, file, SETTINGS.filter(([, f]) => f === file).map(([name]) => `export const ${name} = ${literal(VALUES[name])};\n`).join(''));
  }
  for (const lang of LANGUAGES) put(root, `locales/ios/${lang}.json`, '{}');
  return root;
}

const scopeOf = (root) => JSON.parse(get(root, 'scripts/release/release-scope.json'));
const putScope = (root, scope) => put(root, 'scripts/release/release-scope.json', JSON.stringify(scope));
function approve(root, over = {}) {
  const scope = scopeOf(root);
  scope.humanApproval = { status: '済', by: 'えん', date: '2026-12-24', fingerprint: scopeFingerprint(scope), ...over };
  putScope(root, scope);
}

/** git の命令の偽物。上書きしない命令は「きれいで push 済み」 */
const fakeGit = (over = {}) => (args) => {
  const answers = { status: '', branch: '  origin/main\n', 'ls-files': 'app.json\0.env.example\0', 'cat-file': '', show: EAS, ...over };
  const out = answers[args[0]];
  return typeof out === 'string' ? { ok: true, out } : { ok: false, out: '' };
};

// ---- 決めの表 ----

test('決めの表とコードの値が合う（公開の設定を変えたら表も直す）', () => {
  deepEqual(compareScope(ROOT).problems, []);
  equal(SETTINGS.length, 11);
});

test('11 個を 1 つずつ食い違わせると、その名前で落ちる', () => {
  const other = { bool: (v) => !v, url: (v) => (v ? null : 'https://example.invalid'), list: (v) => v.slice(1) };
  for (const [name, , shape] of SETTINGS) {
    const root = fixture();
    const scope = scopeOf(root);
    scope.settings[name] = other[shape](scope.settings[name]);
    putScope(root, scope);
    const { problems } = compareScope(root);
    equal(problems.length, 1, name);
    match(problems[0], new RegExp(`^${name}：`));
  }
});

test('コードの側を変える・写しだけが違う・表に欠けや余り・読めない形は落ちる', () => {
  const cases = [
    ['src/config/fx.ts', "export const FX_RELAY_URL = '';", "export const FX_RELAY_URL = 'https://relay.example/v1';", /FX_RELAY_URL：決め/],
    ['src/config/feature-flags.ts', 'export const SHOW_PRO_PLUS = false;', 'export const SHOW_PRO_PLUS = !__DEV__;', /SHOW_PRO_PLUS：.*読めません/],
    ['src/config/feature-flags.ts', 'export const SHOW_PRO_PLUS = false;', 'export const SHOW_PRO_PLUS = false\n  || true;', /SHOW_PRO_PLUS：.*読めません/],
    ['src/config/multilingual-ui-flag.json', 'false', 'true', /写し/],
    ['scripts/release/release-scope.json', '"SHOW_PRO": true,', '', /SHOW_PRO：release-scope/],
    ['scripts/release/release-scope.json', '"SHOW_PRO": true,', '"SHOW_PRO": true, "SHOW_NEW": true,', /知らない設定 SHOW_NEW/],
    ['scripts/release/release-scope.json', '"SHOW_PRO": true,', '"SHOW_PRO": "true",', /SHOW_PRO：release-scope/],
  ];
  for (const [file, from, to, expected] of cases) {
    const root = fixture();
    edit(root, file, from, to);
    match(compareScope(root).problems.join('\n'), expected, to);
  }
});

test('直書きの読み方：型の注釈・文字の中の //・コメントの宣言・2 回の宣言', () => {
  equal(readSetting("export const U: string | null = 'https://a.example/x'; // 注\n", 'U'), 'https://a.example/x');
  equal(readSetting('// export const F = true;\nexport const F = false;\n', 'F'), false);
  equal(readSetting('/*\nexport const F = false;\n*/\n', 'F'), undefined);
  equal(readSetting('export const F = false;\nif (x) {\n  export const F = true;\n}\n', 'F'), undefined);
  equal(readSetting('export let F = false;\n', 'F'), undefined);
  equal(readSetting("export const L: readonly string[] = ['A', B];\n", 'L'), undefined);
  deepEqual(readSetting("export const L: readonly string[] = [\n  'A',\n  'B',\n];\n", 'L'), ['A', 'B']);
});

// ---- 版を作る前の検査 ----

const config = (root, over) => checkReleaseConfig({ root, git: fakeGit(over) }).problems;

test('承認が未の間は不合格。指紋まで合う承認がある時だけ合格', () => {
  const root = fixture();
  let problems = config(root);
  equal(problems.length, 1);
  match(problems[0], /^合っているが、まだ Human の承認が無い/);
  approve(root);
  deepEqual(config(root), []);
  for (const over of [{ status: '未' }, { status: true }, { by: '' }, { date: '' }, { fingerprint: '' }]) {
    approve(root, over);
    match(config(root).join(), /承認が無い/, JSON.stringify(over));
  }
});

test('承認の後で版か値を変えると、前の承認は使えない', () => {
  const root = fixture();
  approve(root);
  edit(root, 'src/config/feature-flags.ts', 'export const SHOW_PRO_PLUS = false;', 'export const SHOW_PRO_PLUS = true;');
  const scope = scopeOf(root);
  scope.settings.SHOW_PRO_PLUS = true;
  putScope(root, scope);
  match(config(root).join(), /承認が無い/);
});

test('版・bundle ID・git の状態・追跡された .env', () => {
  const root = fixture();
  approve(root);
  match(config(root, { status: ' M a.ts\n' }).join(), /未 commit/);
  match(config(root, { status: '?? new.ts\n' }).join(), /未追跡/);
  match(config(root, { status: null }).join(), /git status が失敗/);
  match(config(root, { branch: '' }).join(), /push 済み/);
  match(config(root, { branch: null }).join(), /push 済み/);
  match(config(root, { 'ls-files': null }).join(), /一覧が読めません/);
  match(config(root, { 'ls-files': '' }).join(), /一覧が読めません/);
  for (const name of ['.env', 'sub/.env.local', '.ENV.production', '.env.example.local', '.env.d/key']) match(config(root, { 'ls-files': `app.json\0${name}\0` }).join(), /追跡されています/, name);
  edit(root, 'app.json', '"version": "1.0.0"', '"version": "1.0.1"');
  match(config(root).join(), /版 1\.0\.1/);
  edit(root, 'app.json', '"com.estep.travelratecamera"', '"com.estep.travelratecamera.dev"');
  match(config(root).join(), /bundle ID/);
});

test('requireCommit が無いのは注意（合否に入れない）', () => {
  const root = fixture();
  approve(root);
  const r = checkReleaseConfig({ root, git: fakeGit() });
  deepEqual(r.problems, []);
  match(r.notes.join(), /requireCommit/);
});

test('本物の git：未追跡と push していない HEAD を見つける', () => {
  const root = fixture();
  approve(root);
  const empty = join(temp(), 'gitconfig');
  writeFileSync(empty, '');
  const saved = { ...process.env };
  // git の hook の中などで入る変数があると、-C を越えて本物の repo に当たる
  for (const k of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE']) delete process.env[k];
  Object.assign(process.env, { GIT_CONFIG_GLOBAL: empty, GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.invalid', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.invalid' });
  try {
    const g = (...args) => execFileSync('git', ['-C', root, ...args], { stdio: 'pipe' });
    const run = () => checkReleaseConfig({ root, git: gitRunner(root) }).problems.join('\n');
    g('init', '-q');
    g('add', '--', 'app.json', 'eas.json', 'locales', 'scripts', 'src');
    g('commit', '-q', '-m', 'x');
    match(run(), /push 済み/);
    g('update-ref', 'refs/remotes/origin/main', 'HEAD');
    equal(run(), '');
    put(root, 'new.txt', 'x');
    match(run(), /未追跡/);
  } finally {
    for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
    Object.assign(process.env, saved);
  }
  equal(gitRunner(join(root, 'no-such'))(['status']).ok, false);
});

// ---- Build 番号 ----

const HASH = 'a'.repeat(40);
const row = (over = {}) => ({
  id: 'id-1',
  status: 'FINISHED',
  platform: 'IOS',
  distribution: 'STORE',
  buildProfile: 'production',
  appVersion: '1.0.0',
  appBuildVersion: '12',
  gitCommitHash: HASH,
  isForIosSimulator: false,
  completedAt: '2026-12-24T00:00:00.000Z',
  ...over,
});
const qa = (over = {}) => row({ id: 'id-qa', buildProfile: 'testflight-proplus-qa', appBuildVersion: '11', ...over });
const build = (list, git = fakeGit(), want = '12', version = '1.0.0') => checkBuildNumber({ list, build: want, version, git }).problems;

test('production と検証用が同じ番号の列に並ぶ：production だけよい', () => {
  const list = [row(), qa(), row({ platform: 'ANDROID' })];
  deepEqual(build(list), []);
  match(build(list, fakeGit(), '11').join(), /buildProfile が production ではありません/);
  match(build(list, fakeGit(), '13').join(), /一覧に無い（もっと前の Build かもしれない/);
  match(build([]).join(), /一覧に無い/);
});

test('番号の頭の 0・数と文字の違い・大文字小文字', () => {
  deepEqual(build([row({ appBuildVersion: 12, status: 'finished', platform: 'ios', distribution: 'store' })], fakeGit(), '012'), []);
  match(build([row(), qa({ appBuildVersion: 12 })]).join(), /2 つあります/);
  match(build([row(), qa({ appBuildVersion: '012' })]).join(), /2 つあります/);
  match(build([row(), qa({ appBuildVersion: '12', appVersion: '1.0' })]).join(), /2 つあります/);
  match(build([row({ appVersion: '1.0' })]).join(), /版の書き方/);
  deepEqual(build([row(), qa({ appBuildVersion: '12', appVersion: '1.1.0' })]), []);
  match(build([row({ appVersion: '1.1.0' })]).join(), /一覧に無い/);
});

test('欄が無い・違う値はどれも不合格', () => {
  for (const key of Object.keys(row())) {
    const r = row();
    delete r[key];
    ok(build([r]).length > 0, `${key} が無い`);
  }
  const bad = [
    { status: 'IN_PROGRESS' }, { status: 'ERRORED' }, { status: 'CANCELED' }, { status: 'NEW' }, { platform: 'ANDROID' },
    { distribution: 'INTERNAL' }, { buildProfile: 'preview' }, { isForIosSimulator: true }, { isForIosSimulator: 'false' },
    { gitCommitHash: 'HEAD' }, { gitCommitHash: HASH.slice(0, 7) },
  ];
  for (const over of bad) ok(build([row(over)]).length > 0, JSON.stringify(over));
});

test('番号か版が読めない別の行があれば不合格（失敗・取り消しの行は除く）', () => {
  for (const over of [{ appBuildVersion: undefined }, { appBuildVersion: '12', appVersion: undefined }, { appBuildVersion: '12a' }, { appBuildVersion: undefined, appVersion: undefined }]) {
    match(build([row(), qa(over)]).join(), /区別できません/, JSON.stringify(over));
  }
  deepEqual(build([row(), qa({ appBuildVersion: undefined, status: 'ERRORED' })]), []);
});

test('commit：repo に無い・eas.json が中立でない・push していない・git の失敗', () => {
  match(build([row()], fakeGit({ 'cat-file': null })).join(), /この repo に在りません/);
  match(build([row()], fakeGit({ show: null })).join(), /中立/);
  match(build([row()], fakeGit({ show: '{' })).join(), /中立/);
  for (const env of [undefined, {}, { ...NEUTRAL, EXPO_PUBLIC_PRO_PLUS_QA: '1' }, { ...NEUTRAL, EXPO_PUBLIC_AI_GATEWAY_QA_URL: 'https://x.example' }, { EXPO_PUBLIC_PRO_PLUS_QA: '0' }]) {
    match(build([row()], fakeGit({ show: JSON.stringify({ build: { production: { env } } }) })).join(), /中立/, JSON.stringify(env));
  }
  match(build([row()], fakeGit({ branch: '' })).join(), /push 済み/);
  match(build([row()], fakeGit({ branch: null })).join(), /push 済み/);
});

test('一覧や指定の形が違う・文字の形', () => {
  ok(build({ builds: [row()] }).length > 0);
  ok(build([row(), null]).length > 0);
  ok(build([row()], fakeGit(), 'abc').length > 0);
  ok(build([row()], fakeGit(), '12', '').length > 0);
  const text = JSON.stringify([row({ gitCommitMessage: '日本語' })]);
  for (const buf of [Buffer.from(text), Buffer.from(`\ufeff${text}`), Buffer.from(`\ufeff${text}`, 'utf16le')]) equal(decodeText(buf), text);
  throws(() => decodeText(Buffer.from([0x5b, 0x93, 0xfa, 0x5d])));
});

// ---- ipa ----

function zip(files, { method = 8 } = {}) {
  const locals = [];
  const central = [];
  let offset = 0;
  for (const [name, content] of files) {
    const data = Buffer.from(content);
    const packed = method === 8 ? deflateRawSync(data) : data;
    const n = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(n.length, 26);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0);
    c.writeUInt16LE(method, 10);
    c.writeUInt32LE(crc32(data), 16);
    c.writeUInt32LE(packed.length, 20);
    c.writeUInt32LE(data.length, 24);
    c.writeUInt16LE(n.length, 28);
    c.writeUInt32LE(offset, 42);
    locals.push(local, n, packed);
    central.push(c, n);
    offset += 30 + n.length + packed.length;
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, dir, end]);
}

const xml = (v) =>
  typeof v === 'string'
    ? `<string>${v.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</string>`
    : typeof v === 'boolean'
      ? `<${v}/>`
      : Array.isArray(v)
        ? `<array>${v.map(xml).join('')}</array>`
        : `<dict>${Object.entries(v).map(([k, x]) => `<key>${k}</key>${xml(x)}`).join('')}</dict>`;
const xmlPlist = (v) => `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0">\n${xml(v)}\n</plist>\n`;

/** bplist00 の小さい書き手（文字・真偽・配列・dict） */
function binaryPlist(value) {
  const objects = [];
  const head = (type, n) => (n < 15 ? [(type << 4) | n] : [(type << 4) | 15, 0x11, n >> 8, n & 255]);
  const add = (v) => {
    const i = objects.push(null) - 1;
    if (typeof v === 'boolean') objects[i] = Buffer.from([v ? 9 : 8]);
    else if (typeof v === 'string') {
      const wide = /[^\x00-\x7f]/.test(v);
      objects[i] = Buffer.concat([Buffer.from(head(wide ? 6 : 5, v.length)), wide ? Buffer.from(v, 'utf16le').swap16() : Buffer.from(v)]);
    } else {
      const list = Array.isArray(v);
      const refs = (list ? v : [...Object.keys(v), ...Object.values(v)]).map(add);
      objects[i] = Buffer.from([...head(list ? 10 : 13, list ? refs.length : refs.length / 2), ...refs]);
    }
    return i;
  };
  add(value);
  const offsets = [];
  let at = 8;
  for (const o of objects) {
    offsets.push(at >> 8, at & 255);
    at += o.length;
  }
  const trailer = Buffer.alloc(32);
  trailer[6] = 2;
  trailer[7] = 1;
  trailer.writeBigUInt64BE(BigInt(objects.length), 8);
  trailer.writeBigUInt64BE(BigInt(at), 24);
  return Buffer.concat([Buffer.from('bplist00'), ...objects, Buffer.from(offsets), trailer]);
}

const APP = 'Payload/app.app/';
const BASE = fixture();
const info = (over = {}) => ({
  CFBundleIdentifier: 'com.estep.travelratecamera',
  CFBundleShortVersionString: '1.0.0',
  CFBundleVersion: '12',
  CFBundleDisplayName: '旅レートカメラ',
  ...over,
});
function ipa({ plist = info(), encode = binaryPlist, appConfig = { extra: {} }, bundle = 'hermes', extra = [] } = {}) {
  const files = [[`${APP}Info.plist`, encode(plist)]];
  if (appConfig !== null) files.push([`${APP}EXConstants.bundle/app.config`, typeof appConfig === 'string' ? appConfig : JSON.stringify(appConfig)]);
  if (bundle !== null) files.push([`${APP}main.jsbundle`, bundle]);
  return zip([...files, ...extra]);
}
const inspect = (buf, root = BASE) => checkIpa({ buf, root });

test('正しい ipa は二進でも XML でもよい（値も読める）', () => {
  for (const encode of [binaryPlist, xmlPlist]) {
    const r = inspect(ipa({ encode, plist: info({ UIBackgroundModes: [] }) }));
    deepEqual(r.problems, []);
    equal(r.info.CFBundleDisplayName, '旅レートカメラ');
    equal(r.info.CFBundleVersion, '12');
  }
  deepEqual(parsePlist(binaryPlist({ a: 'x'.repeat(300), 'b&<': [true, false] })), { a: 'x'.repeat(300), 'b&<': [true, false] });
  deepEqual(parsePlist(Buffer.from(xmlPlist({ 'k&amp;': 'a&<b' }))), { 'k&': 'a&<b' });
});

test('plist の値が違う・無いと不合格', () => {
  const bad = [
    info({ CFBundleIdentifier: 'com.estep.travelratecamera.dev' }),
    info({ CFBundleDisplayName: 'DEV旅レート' }),
    info({ CFBundleShortVersionString: '0.9.0' }),
    info({ CFBundleVersion: '' }),
    info({ CFBundleLocalizations: ['ja', 'en'] }),
    info({ UIBackgroundModes: ['audio'] }),
  ];
  for (const key of Object.keys(info())) {
    const p = info();
    delete p[key];
    bad.push(p);
  }
  for (const plist of bad) for (const encode of [binaryPlist, xmlPlist]) ok(inspect(ipa({ plist, encode })).problems.length > 0, JSON.stringify(plist));
});

test('言語：閉じている時の lproj・開いた時は 13 言語の宣言', () => {
  match(inspect(ipa({ extra: [[`${APP}en.lproj/InfoPlist.strings`, 'x']] })).problems.join(), /InfoPlist\.strings/);
  const root = fixture();
  const scope = scopeOf(root);
  scope.settings.SHOW_MULTILINGUAL_UI = true;
  putScope(root, scope);
  const languages = LANGUAGES;
  deepEqual(inspect(ipa({ plist: info({ CFBundleLocalizations: languages }) }), root).problems, []);
  for (const CFBundleLocalizations of [undefined, ['ja'], languages.slice(1)]) {
    const p = CFBundleLocalizations ? info({ CFBundleLocalizations }) : info();
    match(inspect(ipa({ plist: p }), root).problems.join(), /13 言語/);
  }
});

test('埋め込みの設定と JS の束', () => {
  match(inspect(ipa({ appConfig: { extra: { appVariant: 'dev-isolated' } } })).problems.join(), /appVariant/);
  ok(inspect(ipa({ appConfig: '{' })).problems.length > 0);
  ok(inspect(ipa({ appConfig: 'null' })).problems.length > 0);
  const none = inspect(ipa({ appConfig: null }));
  deepEqual(none.problems, []);
  match(none.notes.join(), /app\.config はありません/);
  match(inspect(ipa({ bundle: null })).problems.join(), /main\.jsbundle/);
  for (const bundle of [`..${QA_URL}..`, Buffer.from(QA_URL, 'utf16le')]) {
    const r = inspect(ipa({ bundle }));
    deepEqual(r.problems, [], '参考は合否に入れない');
    match(r.notes.join(), /束に見つかった/);
  }
  match(inspect(ipa()).notes.join(), /見つからない/);
});

test('壊れた zip・不審な名前・大きすぎる物・2 つの app', () => {
  const good = ipa();
  const broken = Buffer.from(good);
  broken[30 + `${APP}Info.plist`.length + 4] ^= 0xff;
  // 無圧縮の中身の 1 byte 違い（CRC だけが見つける）
  const flipped = zip([[`${APP}Info.plist`, binaryPlist(info())], [`${APP}main.jsbundle`, 'hermes']], { method: 0 });
  flipped[flipped.indexOf('hermes')] ^= 1;
  const huge = Buffer.from(good);
  huge.writeUInt32LE(0x7fffffff, huge.indexOf(Buffer.from([0x50, 0x4b, 1, 2])) + 24);
  const cases = [
    broken,
    flipped,
    huge,
    good.subarray(0, good.length - 1),
    good.subarray(10),
    Buffer.concat([good, Buffer.from('x')]),
    Buffer.from('not a zip'),
    Buffer.alloc(0),
    ipa({ extra: [['Payload/../x', 'x']] }),
    ipa({ extra: [['/abs', 'x']] }),
    ipa({ extra: [['a\\b', 'x']] }),
    ipa({ extra: [[`${APP}Info.plist`, binaryPlist(info())]] }),
    ipa({ extra: [['Payload/two.app/Info.plist', binaryPlist(info())]] }),
    zip([['x', 'y']]),
  ];
  cases.forEach((buf, i) => ok(inspect(buf).problems.length > 0, `case ${i}`));
  deepEqual(inspect(zip([[`${APP}Info.plist`, binaryPlist(info())], [`${APP}main.jsbundle`, 'x']], { method: 0 })).problems, []);
  throws(() => openZip(good).read(`${APP}Info.plist`, 4), /大きすぎ/);
});

test('壊れた plist は読まない', () => {
  const loop = binaryPlist(['a']);
  loop[9] = 0; // 配列が自分を指す
  throws(() => parsePlist(loop));
  throws(() => parsePlist(binaryPlist({ a: 'b' }).subarray(0, 30)));
  throws(() => parsePlist(Buffer.from('<plist><dict><key>a</key><string>1</string><key>a</key><string>2</string></dict></plist>')), /key/);
  throws(() => parsePlist(Buffer.from('<plist><dict><key>a</key><string>1</string></plist>')));
  throws(() => parsePlist(Buffer.from('<plist><string>a</string></plist>')), /dict/);
});

// ---- 命令の終了コード ----

test('命令は、引数なし・読めないファイル・余分な引数で終了コード 1', () => {
  const dir = temp();
  put(dir, 'broken.json', '{');
  put(dir, 'empty.json', '[]');
  const cli = (name, ...args) => spawnSync(process.execPath, [join(ROOT, 'scripts/release', name), ...args], { encoding: 'utf8' });
  const cases = [
    ['check-build-number.mjs'],
    ['check-build-number.mjs', join(dir, 'broken.json'), '--build', '1', '--version', '1.0.0'],
    ['check-build-number.mjs', join(dir, 'empty.json'), '--build', '1', '--version', '1.0.0'],
    ['check-build-number.mjs', join(dir, 'empty.json'), '--build', '1', '--build', '2', '--version', '1.0.0'],
    ['check-release-config.mjs', '--force'],
    ['check-ipa.mjs'],
    ['check-ipa.mjs', join(dir, 'none.ipa')],
    ['check-ipa.mjs', join(dir, 'broken.json')],
  ];
  for (const [name, ...args] of cases) {
    const r = cli(name, ...args);
    equal(r.status, 1, `${name} ${args.join(' ')}`);
    match(r.stdout, /不合格/);
  }
  // 命令は repo の実物を読むので、合格の見本は今の版・名前・言語の公開に合わせて作る
  const app = JSON.parse(get(ROOT, 'app.json')).expo;
  const open = JSON.parse(get(ROOT, 'scripts/release/release-scope.json')).settings.SHOW_MULTILINGUAL_UI;
  const plist = info({ CFBundleShortVersionString: app.version, CFBundleDisplayName: app.name, ...(open ? { CFBundleLocalizations: LANGUAGES } : {}) });
  writeFileSync(join(dir, 'good.ipa'), ipa({ plist }));
  equal(cli('check-ipa.mjs', join(dir, 'good.ipa')).status, 0);
});
