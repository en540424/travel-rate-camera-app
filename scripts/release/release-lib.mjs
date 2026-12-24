/**
 * 公開の前の検査（T32）の本体。読むだけで、何も書かず、外部へ接続しない。
 * 「分からない」は全部「よい」にしない（読めない・欄が無い・git が失敗 → problems に入る）。
 * よい、は problems が空の時だけ。最後に審査へ出すかを決めるのは Human。
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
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
  const done = (row) => ({ problems, notes, row });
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

  const found = [];
  let unclear = 0;
  for (const row of list) {
    if (lower(row.platform) === 'android') continue;
    const n = buildNumber(row.appBuildVersion);
    const v = versionKey(row.appVersion);
    if (n === want && v === wantVersion) found.push(row);
    else if ((n === null || n === want) && (v === null || v === wantVersion)) {
      // 失敗・取り消しの Build には成果物が無いので、審査に出せない
      if (!['errored', 'canceled'].includes(lower(row.status))) unclear += 1;
    } else if (n === want) notes.push(`同じ番号で別の版の Build があります（版 ${row.appVersion}・profile ${row.buildProfile}）。審査の画面で版を取り違えないこと`);
  }
  if (unclear > 0) problems.push(`番号か版が読めない行が ${unclear} つあり、指定の Build と区別できません`);
  if (found.length === 0) {
    problems.push(`Build ${build}（版 ${version}）は一覧に無い（もっと前の Build かもしれない。--offset で続きを書き出してください）`);
    return done();
  }
  if (found.length > 1) {
    problems.push(`番号と版の合う行が ${found.length} つあります（profile：${found.map((r) => r.buildProfile ?? '不明').join('、')}）`);
    return done();
  }

  const row = found[0];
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
    let env;
    try {
      const shown = git(['show', `${hash}:eas.json`]);
      if (shown.ok) env = JSON.parse(shown.out).build.production.env;
    } catch {
      env = undefined;
    }
    need(env?.EXPO_PUBLIC_PRO_PLUS_QA === '0' && env?.EXPO_PUBLIC_AI_GATEWAY_QA_URL === 'off', 'その commit の eas.json の production が中立（"0"・"off"）だと確かめられません', hash);
    need(isPushed(git, hash), 'その commit が push 済みだと確かめられません', hash);
  }
  return done(row);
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

const canon = (v) => JSON.stringify(Array.isArray(v) ? [...v].sort() : v);

/** TypeScript を実行せずに `export const NAME = <直書き>;` を読む。直書きでない・1 回でない時は undefined（読めない） */
export function readSetting(source, name) {
  const body = source
    .replace(/\r\n/g, '\n')
    .replace(/('(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`)|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, (_, str) => str ?? '');
  const declared = [...body.matchAll(new RegExp(`export\\s+(?:const|let|var)\\s+${name}\\b`, 'g'))];
  const m = new RegExp(`^export const ${name}\\b[^=\\n]*=([^;]*);[ \\t]*$`, 'm').exec(body);
  if (declared.length !== 1 || !m) return undefined;
  const text = m[1].trim();
  if (text === 'true' || text === 'false' || text === 'null') return JSON.parse(text);
  const str = "'[^'\\\\\\n]*'";
  if (new RegExp(`^${str}$`).test(text)) return text.slice(1, -1);
  if (new RegExp(`^\\[\\s*(?:${str}\\s*(?:,\\s*${str}\\s*)*,?\\s*)?\\]$`).test(text)) return [...text.matchAll(new RegExp(str, 'g'))].map((x) => x[0].slice(1, -1));
  return undefined;
}

/** 決めの表とコードの値の比べ（承認と git は見ない。npm test でも走る） */
export function compareScope(root) {
  const problems = [];
  let scope;
  try {
    scope = readJson(root, 'scripts/release/release-scope.json');
  } catch {
    return { problems: ['決めのファイル release-scope.json が読めません'], scope: null };
  }
  const table = scope?.settings;
  if (typeof scope?.version !== 'string' || table === null || typeof table !== 'object') return { problems: ['release-scope.json に version か settings がありません'], scope: null };
  const names = SETTINGS.map(([name]) => name);
  for (const key of Object.keys(table)) if (!names.includes(key)) problems.push(`release-scope.json に知らない設定 ${key} があります`);
  const actual = {};
  for (const [name, file, shape] of SETTINGS) {
    let value;
    try {
      value = readSetting(readText(root, file), name);
    } catch {
      value = undefined;
    }
    actual[name] = value;
    if (value === undefined || !SHAPE[shape](value)) problems.push(`${name}：${file} の値が読めません`);
    else if (!Object.hasOwn(table, name) || !SHAPE[shape](table[name])) problems.push(`${name}：release-scope.json に正しい形の値がありません`);
    else if (canon(value) !== canon(table[name])) problems.push(`${name}：決め ${canon(table[name])} とコード ${canon(value)} が違います`);
  }
  try {
    if (readJson(root, 'src/config/multilingual-ui-flag.json').SHOW_MULTILINGUAL_UI !== actual.SHOW_MULTILINGUAL_UI) problems.push('写し multilingual-ui-flag.json の値が SHOW_MULTILINGUAL_UI と違います');
  } catch {
    problems.push('写し multilingual-ui-flag.json が読めません');
  }
  return { problems, scope };
}

/** 承認した中身の指紋。版か値を変えると、前の承認は使えない */
export function scopeFingerprint(scope) {
  const values = SETTINGS.map(([name]) => `${name}=${canon(scope.settings[name])}`);
  return createHash('sha256').update([scope.version, ...values].join('\n')).digest('hex').slice(0, 16);
}

export function checkReleaseConfig({ root, git }) {
  const { problems, scope } = compareScope(root);
  const notes = [];
  try {
    const app = readJson(root, 'app.json').expo;
    if (scope && app.version !== scope.version) problems.push(`app.json の版 ${app.version} が決めの版 ${scope.version} と違います`);
    if (app.ios.bundleIdentifier !== BUNDLE_ID) problems.push(`app.json の bundle ID が ${BUNDLE_ID} ではありません`);
  } catch {
    problems.push('app.json が読めません');
  }

  const status = git(['status', '--porcelain', '--untracked-files=all']);
  if (!status.ok) problems.push('git status が失敗しました');
  else if (status.out.trim() !== '') problems.push(`未 commit・未追跡の変更があります（${status.out.trim().split('\n').length} 件）`);
  if (!isPushed(git, 'HEAD')) problems.push('HEAD が push 済みだと確かめられません');
  const files = git(['ls-files', '-z']);
  if (!files.ok || files.out === '') problems.push('git の追跡ファイルの一覧が読めません');
  else {
    // 名前だけを見る（中身は読まない）。.env.example は意図して追跡している見本
    const env = files.out.split('\0').filter((f) => /(^|\/)\.env[^/]*(\/|$)/i.test(f) && !/(^|\/)\.env\.example$/.test(f));
    if (env.length > 0) problems.push(`.env のファイルが追跡されています：${env.join('、')}`);
  }
  try {
    if (readJson(root, 'eas.json').cli?.requireCommit !== true) notes.push('注意：eas.json に cli.requireCommit がありません（未 commit の変更が Build に入り得る。入れるかは Human＝E10）');
  } catch {
    problems.push('eas.json が読めません');
  }

  if (scope && SETTINGS.every(([name]) => Object.hasOwn(scope.settings, name))) {
    const a = scope.humanApproval;
    const print = scopeFingerprint(scope);
    const approved = a?.status === '済' && typeof a.by === 'string' && a.by.trim() !== '' && /^\d{4}-\d{2}-\d{2}$/.test(a.date) && a.fingerprint === print;
    if (!approved) problems.push(`${problems.length === 0 ? '合っているが、' : ''}まだ Human の承認が無い（承認する時は humanApproval を status "済"・by・date・fingerprint "${print}" にする）`);
  }
  return { problems, notes };
}
