// 画面に出る日本語の直書きを数える（GX-03・GX-13・2026-11-28／2026-12-01 に対象を広げた）。
//   node scripts/i18n/ja-literals.mjs                            … ファイルごとの件数と基準値との差を出す（増えていても exit 0）
//   node scripts/i18n/ja-literals.mjs --update                   … 基準値を今の件数で書き直す（増えたファイルがあれば exit 1 で書き換えない）
//   node scripts/i18n/ja-literals.mjs --update --allow-increase  … 増えた分も基準値に入れる（理由を commit に書く。改名・移動の時も要る）
// 対象：src/ と modules/*/src/ の .ts・.tsx・.js・.jsx・.mjs・.cjs・.mts・.cts（.js・.jsx・.mjs・.cjs は JSX として読む）。
// 限界（AGENTS.md）：数だけを比べる（基準値のある既存ファイルでは直書きの入れ替えが通る）・日本語の文字だけを見る（英字の直書きは止めない）。
// 数え方：TypeScript の字句解析で、文字列・テンプレート・JSX のテキストのうち日本語（かな・漢字）を含むもの。
// コメントは数えない。console.*／dbg の引数（開発者向けのログ）だけは数えない（Error の message は画面に出る経路があるので数える）。
// 対象外は辞書（src/i18n/dict/ 直下の言語ごとの .ts と index.ts）とテスト（*.test.mjs）だけ。
// 日本語＝かな・漢字・CJK の句読点（「」・。〜）・全角の記号（（）！）。console.* の引数は4階層まで見て対象外にする。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SRC = path.join(ROOT, 'src');
export const BASELINE_PATH = path.join(SRC, 'i18n', 'ja-literals-baseline.json');
// CJK の記号と句読点 U+3000–303F・かな U+3040–30FF・漢字 U+4E00–9FFF・全角の記号 U+FF00–FFEF
const JA_RANGES = [[0x3000, 0x303f], [0x3040, 0x30ff], [0x4e00, 0x9fff], [0xff00, 0xffef]];
const JA = new RegExp(`[${JA_RANGES.map(([a, b]) => String.fromCharCode(a) + '-' + String.fromCharCode(b)).join('')}]`);
// 辞書は dict 直下の「登録した言語」の .ts と index.ts だけ（dict の中の .tsx・下のフォルダー・登録されていない名前〈ui・fmt・helper・pt-BR など〉は数える）。テストは *.test.mjs だけ
// 登録した言語は src/i18n/i18n-core.ts の APP_LANGUAGES から読む（言語を足してもここは直さない。読めなければ止まる＝安全側）
const REGISTERED_LANGUAGES = (() => {
  const src = fs.readFileSync(path.join(SRC, 'i18n', 'i18n-core.ts'), 'utf8');
  const m = src.match(/export const APP_LANGUAGES = \[([^\]]*)\] as const;/);
  const langs = m ? [...m[1].matchAll(/'([A-Za-z-]+)'/g)].map((x) => x[1]) : [];
  if (langs.length === 0) throw new Error('src/i18n/i18n-core.ts の APP_LANGUAGES を読めない（ja-literals.mjs の SKIP）');
  return langs;
})();
// 用語表（src/i18n/glossary/<言語>.mjs）も数えない：ja の語（正規表現）を持つ検査用のデータで、画面には出ない（GX-17）
const SKIP = [
  new RegExp(`^i18n/dict/(${[...REGISTERED_LANGUAGES, 'index'].join('|')})\\.ts$`),
  /^i18n\/glossary\/[^/]+\.mjs$/,
  /\.test\.mjs$/,
];
const CODE_FILE = /\.[cm]?[jt]sx?$/;

/** 数えないファイルか（src/ からの相対パス） */
export function isSkipped(rel) {
  return SKIP.some((re) => re.test(rel));
}

function listFiles(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) listFiles(p, out);
    else if (CODE_FILE.test(e.name) && !/\.d\.[cm]?ts$/.test(e.name)) out.push(p);
  }
  return out;
}

function isDeveloperMessage(node, sf) {
  let p = node.parent;
  for (let i = 0; i < 4 && p; i++, p = p.parent) {
    if (ts.isCallExpression(p) || ts.isNewExpression(p)) {
      return /^(console\.[a-z]+|dbg)$/.test(p.expression.getText(sf));
    }
  }
  return false;
}

export function countFile(file) {
  const src = fs.readFileSync(file, 'utf8');
  // .tsx は TSX、JavaScript（.js・.jsx・.mjs・.cjs）は JSX を含みうるので JSX、それ以外（.ts・.mts・.cts）は TS として読む
  const kind = file.endsWith('.tsx') ? ts.ScriptKind.TSX : /\.[cm]?jsx?$/.test(file) ? ts.ScriptKind.JSX : ts.ScriptKind.TS;
  const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true, kind);
  let n = 0;
  (function visit(node) {
    let text = null;
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) text = node.text;
    else if (ts.isTemplateExpression(node)) text = node.head.text + node.templateSpans.map((s) => s.literal.text).join('');
    else if (ts.isJsxText(node)) text = node.text;
    if (text !== null && JA.test(text)) {
      if (!isDeveloperMessage(node, sf)) n++;
      if (ts.isTemplateExpression(node)) {
        // 埋め込み式の中の文言も数える（`${x ? '購入済み' : '候補'}`）
        for (const span of node.templateSpans) visit(span.expression);
        return;
      }
    }
    ts.forEachChild(node, visit);
  })(sf);
  return n;
}

/** 数える全ファイル（`root` の src/ と、ネイティブモジュールの JS 側 modules/<名前>/src/）。テストは一時ディレクトリを渡す */
export function listTargets(root = ROOT) {
  const files = listFiles(path.join(root, 'src'));
  const modules = path.join(root, 'modules');
  if (fs.existsSync(modules)) {
    for (const e of fs.readdirSync(modules, { withFileTypes: true })) {
      const dir = path.join(modules, e.name, 'src');
      if (e.isDirectory() && fs.existsSync(dir)) listFiles(dir, files);
    }
  }
  return files;
}

export function scan() {
  const counts = {};
  for (const f of listTargets()) {
    // キーは src/ からの相対パス（modules は「../modules/…」）
    const rel = path.relative(SRC, f).split(path.sep).join('/');
    if (isSkipped(rel)) continue;
    const n = countFile(f);
    if (n > 0) counts[rel] = n;
  }
  return Object.fromEntries(Object.entries(counts).sort(([a], [b]) => a.localeCompare(b)));
}

export function readBaseline() {
  return fs.existsSync(BASELINE_PATH) ? JSON.parse(fs.readFileSync(BASELINE_PATH, 'utf8')) : {};
}

/** 基準値より増えたファイル（新しいファイルの直書きを含む） */
export function regressions(current, baseline) {
  return Object.entries(current)
    .filter(([f, n]) => n > (baseline[f] ?? 0))
    .map(([f, n]) => ({ file: f, count: n, baseline: baseline[f] ?? 0 }));
}

/** 基準値より減ったのに基準値を下げていないファイル（下げ忘れると、その分の新しい直書きが通ってしまう） */
export function staleBaselines(current, baseline) {
  return Object.entries(baseline)
    .filter(([f, n]) => (current[f] ?? 0) < n)
    .map(([f, n]) => ({ file: f, count: current[f] ?? 0, baseline: n }));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const current = scan();
  if (process.argv.includes('--update')) {
    const up = regressions(current, readBaseline());
    if (up.length > 0 && !process.argv.includes('--allow-increase')) {
      for (const r of up) console.error(`増えた：${r.file} ${r.baseline} → ${r.count}`);
      console.error('基準値を上げるには --allow-increase が要る（新しい文言は翻訳キーで書く）');
      process.exit(1);
    }
    fs.writeFileSync(BASELINE_PATH, JSON.stringify(current, null, 2) + '\n');
    console.log(`基準値を更新：${Object.keys(current).length}ファイル・${Object.values(current).reduce((a, b) => a + b, 0)}か所`);
  } else {
    const base = readBaseline();
    const total = Object.values(current).reduce((a, b) => a + b, 0);
    const baseTotal = Object.values(base).reduce((a, b) => a + b, 0);
    console.log(`日本語の直書き：${total}か所（基準値 ${baseTotal}）`);
    for (const r of regressions(current, base)) console.log(`  増えた：${r.file} ${r.baseline} → ${r.count}`);
    for (const r of staleBaselines(current, base)) console.log(`  減った（--update で基準値を下げる）：${r.file} ${r.baseline} → ${r.count}`);
  }
}
