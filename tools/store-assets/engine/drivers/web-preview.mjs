// 撮影ドライバ：Web版プレビュー（Windowsでも動く）。
// 実アプリのコードをWeb向けにbundleし、Playwright（Chromium）で指定画面へ遷移して撮る。
// 撮影元は 'web-preview' と記録する。iOSの見た目ではないので、ストア提出・公開用の素材には使えない（provenance.mjs）。
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ttf': 'font/ttf', '.otf': 'font/otf',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.ico': 'image/x-icon',
};

/** 静的ファイル（`expo export --platform web` の出力）をlocalhostの空きポートで配る。外部へは公開しない。 */
export function serveStatic(root) {
  const server = http.createServer((req, res) => {
    const urlPath = decodeURIComponent((req.url ?? '/').split('?')[0]);
    let file = path.join(root, urlPath);
    if (!file.startsWith(path.resolve(root))) { res.writeHead(403).end(); return; }
    if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
    if (!fs.existsSync(file) && fs.existsSync(`${file}.html`)) file = `${file}.html`;
    if (!fs.existsSync(file)) file = path.join(root, 'index.html');
    res.setHeader('content-type', MIME[path.extname(file)] ?? 'application/octet-stream');
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({ port: server.address().port, close: () => server.close() }));
  });
}

const PRELOAD = path.join(path.dirname(fileURLToPath(import.meta.url)), 'metro-override.cjs');

/** 撮影用の bundle の名前の組から、書き出し先の名前の印を作る（空＝アプリのそのままの bundle）。 */
export function bundleId(names) {
  return [...new Set(names)].sort().join('+');
}

/**
 * ファイルの文字列に、{ from, to } の置き換えを順に当てる（純粋関数）。from は 1 回だけ現れること
 * （アプリ側の書き方が変わって黙って効かなくなる・別の所まで変わるのを防ぐ。見つからなければ例外）。
 */
export function applyReplacements(text, replaces, label = '') {
  let out = text;
  for (const r of replaces) {
    const n = out.split(r.from).length - 1;
    if (n !== 1) throw new Error(`撮影用の bundle の置き換えが効かない${label ? `（${label}）` : ''}：「${r.from}」が ${n} 回ある（1 回であること。アプリ側の書き方が変わった時は設定の from を直す）`);
    out = out.replace(r.from, () => r.to);
  }
  return out;
}

/**
 * 撮影用 bundle の差し替えファイルを作る（アプリの src/ は読むだけ。複製を shimDir に置き、metro-override.cjs が解決先を向け替える）。
 * replaces：[{ file（アプリの repo 内の相対パス）, from, to }]。返す：{ specFile, usedFile, targets:[複製のパス] }
 */
export function prepareShims(projectRoot, replaces, shimDir) {
  fs.mkdirSync(shimDir, { recursive: true });
  const byFile = new Map();
  for (const r of replaces) byFile.set(r.file, [...(byFile.get(r.file) ?? []), r]);
  const overrides = [];
  let n = 0;
  for (const [file, list] of byFile) {
    const from = path.resolve(projectRoot, file);
    if (!from.startsWith(path.resolve(projectRoot) + path.sep)) throw new Error(`差し替え元がアプリの repo の外：${file}`);
    const text = fs.readFileSync(from, 'utf8');
    // 複製は別の場所に置くので、相対の import は解決できない（アプリのファイルを読むだけで、複製の中身は定数の行の置き換えだけにする）
    if (/from\s+['"]\.{1,2}\//.test(text) || /require\(\s*['"]\.{1,2}\//.test(text)) throw new Error(`相対 import を持つファイルは差し替えられない：${file}`);
    const to = path.join(shimDir, `${n++}-${path.basename(file)}`);
    fs.writeFileSync(to, applyReplacements(text, list, file));
    overrides.push({ from, to });
  }
  const usedFile = path.join(shimDir, 'used.txt');
  fs.rmSync(usedFile, { force: true });
  const specFile = path.join(shimDir, 'spec.json');
  fs.writeFileSync(specFile, JSON.stringify({ overrides, usedFile }, null, 2));
  return { specFile, usedFile, targets: overrides.map((o) => o.to) };
}

/** Web版をbundleする。projectRootはアプリのrepo。bundle を渡すと、撮影用の差し替えを入れた bundle を作る（draft 専用）。 */
export function exportWeb(projectRoot, outDir, log = console.log, { replaces = null, shimDir = null } = {}) {
  log(`[web-preview] expo export --platform web → ${outDir}${replaces ? '（撮影用の差し替えあり）' : ''}`);
  // Windowsはshell経由で実行するため、空白を含むパスを引用符で囲む
  const dir = process.platform === 'win32' ? `"${outDir}"` : outDir;
  const env = { ...process.env };
  let shims = null;
  if (replaces) {
    shims = prepareShims(projectRoot, replaces, shimDir);
    env.NODE_OPTIONS = `${process.env.NODE_OPTIONS ?? ''} --require "${PRELOAD.replace(/\\/g, '/')}"`.trim();
    env.STORE_ASSETS_METRO_OVERRIDES = shims.specFile;
  }
  const r = spawnSync('npx', ['expo', 'export', '--platform', 'web', '--output-dir', dir], {
    cwd: projectRoot, stdio: 'inherit', shell: process.platform === 'win32', env,
  });
  if (r.status !== 0) throw new Error(`expo export が失敗しました（exit ${r.status}）`);
  if (shims) {
    // 差し替えが実際に効いたことを確かめる（効かない bundle を、言語を切り替えた撮影に使わない）
    const used = fs.existsSync(shims.usedFile) ? fs.readFileSync(shims.usedFile, 'utf8') : '';
    for (const t of shims.targets) if (!used.includes(t)) throw new Error(`撮影用の差し替えが bundle に効かなかった：${t}（expo の metro 設定の読み込みが変わった可能性。bundle を使わない）`);
  }
}

/**
 * 画面を撮る。返り値は撮影記録の配列（ファイルの書き込みは呼び出し側が渡したoutDir配下だけ）。
 * opts: { exportDir, viewport:{width,height,scale}, clock, timezone, locales, screens, outDir, chromium }
 */
export async function captureWeb(opts) {
  const { chromium } = opts.playwright;
  const server = await serveStatic(opts.exportDir);
  const browser = await chromium.launch();
  const records = [];
  try {
    for (const locale of opts.locales) {
      const context = await browser.newContext({
        viewport: { width: opts.viewport.width, height: opts.viewport.height },
        deviceScaleFactor: opts.viewport.scale ?? 3,
        locale: opts.localeTags?.[locale] ?? locale,
        timezoneId: opts.timezone,
        colorScheme: 'light',
        isMobile: true,
        hasTouch: true,
      });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
      // 「今日」が日によって変わらないよう時刻を固定する（再実行で同じ画像になるように）
      if (opts.clock) await page.clock.setFixedTime(new Date(opts.clock));
      for (const screen of opts.screens) {
        if (!screen.route) continue;
        await page.goto(`http://127.0.0.1:${server.port}${screen.route}`, { waitUntil: 'networkidle' });
        // 言語ごとの画面の文字（waitForText が { 言語: 文字 } の時）。その言語の文字が出るまで待つので、言語が切り替わっていない bundle はここで止まる
        const waitText = typeof screen.waitForText === 'object' && screen.waitForText !== null ? screen.waitForText[locale] : screen.waitForText;
        if (typeof screen.waitForText === 'object' && screen.waitForText !== null && !waitText) throw new Error(`画面 ${screen.id}: waitForText に言語 ${locale} の文字が無い`);
        if (waitText) await page.getByText(waitText, { exact: false }).first().waitFor({ timeout: 15000 });
        await page.waitForTimeout(screen.settleMs ?? 800);
        const dir = path.join(opts.outDir, locale);
        fs.mkdirSync(dir, { recursive: true });
        const file = path.join(dir, `${screen.id}.png`);
        await page.screenshot({ path: file });
        records.push({ screen: screen.id, locale, source: 'web-preview', file, route: screen.route, pageErrors: [...errors] });
        errors.length = 0;
      }
      await context.close();
    }
  } finally {
    await browser.close();
    server.close();
  }
  return records;
}
