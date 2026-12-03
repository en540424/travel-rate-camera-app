#!/usr/bin/env node
// E-NEXUS共通 ストア・広告素材生成 CLI。使い方は tools/store-assets/README.md。
//
//   node tools/store-assets/engine/cli.mjs all       --profile <profile.json> [--build] [--mode draft|final]
//   node tools/store-assets/engine/cli.mjs capture-web --profile <p> --run <dir> [--export <dir>] [--build]
//   node tools/store-assets/engine/cli.mjs plan-ios  --profile <p> --run <dir> [--device <name>] [--locale ja]
//   node tools/store-assets/engine/cli.mjs import    --profile <p> --run <dir> --from <dir> --source device|ios-simulator [--locale ja]
//   node tools/store-assets/engine/cli.mjs compose   --profile <p> --run <dir> [--mode draft|final] [--crop-top 0.06]（上端を全ての撮影で同じ割合だけ隠す）
//   node tools/store-assets/engine/cli.mjs validate  --run <dir>
//   node tools/store-assets/engine/cli.mjs derive    --profile <p> --from <前のrun> [--run <dir>] [--mode draft|final]（前のrunの撮影を照合して複製し、新しいrunで合成。前のrunは変えない）
//   node tools/store-assets/engine/cli.mjs job-create|job-validate|job-run|job-dispatch|job-fetch|job-ingest|job-status|job-list|job-cleanup|job-ci-resolve …（遠隔撮影。job-commands.mjs）
//
// 外部への送信・アップロードはしない（ストア・LPへの反映は人が行う）。例外は job-dispatch／job-fetch に --execute を付けた時の
// GitHub Actions への依頼と成果物の取得だけ（gh を使う。付けなければ内容を表示するだけ）。
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { bundleId, captureWeb, exportWeb } from './drivers/web-preview.mjs';
import { planIosCapture, planToShellScript } from './drivers/ios-simulator.mjs';
import { compareHtml, completenessProblems, excludeDraftJobCaptures, galleryHtml, planOutputs, renderPlan, sha256, storeSetProblems, storeSetsFor, summarizeTextChecks, textCheckProblems, validateOutputs, verifyCaptures } from './pipeline.mjs';
import { defaultRunDir, gitInfo, projectRootOf, readCaptures, writeCaptures } from './runs.mjs';
import { cmdJobCiResolve, cmdJobCleanup, cmdJobCreate, cmdJobDispatch, cmdJobFetch, cmdJobIngest, cmdJobList, cmdJobRun, cmdJobStatus, cmdJobValidate } from './job-commands.mjs';
import { ascCodesFor, loadCopies, reviewStatus, selectLocales } from './i18n.mjs';
import { loadProfile, nativeScreens } from './profile.mjs';
import { textProblemLines } from './textfit.mjs';
import { SOURCES } from './provenance.mjs';

const ENGINE_DIR = path.dirname(fileURLToPath(import.meta.url));

function parseArgs(argv) {
  const [command, ...rest] = argv;
  const args = { _: command };
  for (let i = 0; i < rest.length; i++) {
    const k = rest[i];
    if (!k.startsWith('--')) continue;
    const key = k.slice(2);
    const next = rest[i + 1];
    if (next === undefined || next.startsWith('--')) args[key] = true;
    else { args[key] = next; i++; }
  }
  return args;
}

function loadPlaywright(projectRoot) {
  for (const base of [path.join(projectRoot, 'package.json'), path.join(ENGINE_DIR, 'cli.mjs')]) {
    try { return createRequire(base)('playwright'); } catch { /* 次の候補 */ }
  }
  throw new Error('playwright が見つかりません（アプリのdevDependenciesに入れるか、エンジンと同じ場所へ入れてください）');
}

/**
 * Web版の撮影。言語・画面ごとに必要な bundle が違う：
 *   - 正本の言語（ja）の画面は、アプリのそのままの bundle（多言語の公開フラグが false のまま＝日本語）
 *   - それ以外の言語は、設定の capture.web.languageBundle（多言語の公開フラグだけを撮影用の複製で true にした bundle）。アプリの src/ は変えない
 *   - 画面ごとに capture.web.bundle を指定できる（公開前の機能の画面の下書き。例 proplus-preview）
 * bundle は組み合わせごとに別の書き出し先（_web-export[-名前]）へ作る。Web 版は draft 専用（final の素材には使えない）。
 */
async function cmdCaptureWeb(profile, args, runDir) {
  const root = projectRootOf(profile);
  const web = profile.capture.web ?? {};
  const source = profile.i18n?.sourceLocale ?? 'ja';
  const locales = selectLocales(profile, args.locale);
  const screens = profile.capture.screens.filter((s) => s.route && (s.web?.enabled ?? true));
  const groups = new Map();
  for (const locale of locales) {
    for (const screen of screens) {
      const names = [];
      if (locale !== source) {
        if (!web.languageBundle) throw new Error(`言語 ${locale} の Web 版の撮影には capture.web.languageBundle（言語を切り替える撮影用の bundle）が要る`);
        names.push(web.languageBundle);
      }
      if (screen.web?.bundle) names.push(screen.web.bundle);
      const id = bundleId(names);
      if (!groups.has(id)) groups.set(id, { names: [...new Set(names)], items: new Map() });
      const g = groups.get(id);
      g.items.set(locale, [...(g.items.get(locale) ?? []), screen]);
    }
  }
  const records = [];
  const playwright = loadPlaywright(root);
  for (const [id, g] of groups) {
    const exportRoot = args['export-root'] ? path.resolve(args['export-root']) : runDir;
    const exportDir = !id && args.export ? path.resolve(args.export) : path.join(exportRoot, `_web-export${id ? `-${id}` : ''}`);
    if (args.build || !fs.existsSync(path.join(exportDir, 'index.html'))) {
      const replaces = g.names.flatMap((n) => web.bundles[n].replace);
      exportWeb(root, exportDir, console.log, { replaces: replaces.length ? replaces : null, shimDir: path.join(runDir, '_web-shim', id || 'plain') });
    }
    for (const [locale, list] of g.items) {
      const got = await captureWeb({
        playwright, exportDir,
        viewport: web.viewport ?? { width: 440, height: 956, scale: 3 },
        clock: profile.capture.clock,
        timezone: profile.capture.timezone ?? 'Asia/Tokyo',
        locales: [locale], localeTags: profile.localeTags,
        screens: list,
        outDir: path.join(runDir, 'captures', 'web-preview'),
      });
      for (const r of got) records.push(id ? { ...r, webBundle: id } : r);
    }
  }
  for (const r of records) if (r.pageErrors.length) console.warn(`[web-preview] ${r.screen} ${r.locale}: ページのエラー ${r.pageErrors.join(' / ')}`);
  writeCaptures(runDir, records);
  console.log(`[capture-web] ${records.length}枚（言語 ${locales.join(',')}）→ ${path.join(runDir, 'captures', 'web-preview')}`);
}

function cmdPlanIos(profile, args, runDir) {
  const ios = profile.capture.ios ?? {};
  const devices = args.device ? [args.device] : (ios.devices ?? []);
  if (!devices.length) throw new Error('capture.ios.devices が空です');
  // テストデータDBはrunディレクトリへ置き、手順からは相対パスで参照する（runディレクトリごとMacへ持って行けるように）
  let fixtureRel = null;
  if (ios.fixtureBuild) {
    const dbName = path.basename(ios.dbRelPath ?? 'app.db');
    const dest = path.join(runDir, 'fixture', dbName);
    if (!fs.existsSync(dest)) {
      execFileSync(process.execPath, [path.resolve(profile._dir, ios.fixtureBuild), dest], { stdio: ['ignore', 'inherit', 'inherit'] });
    }
    fixtureRel = `./fixture/${dbName}`;
  }
  for (const device of devices) {
    for (const locale of selectLocales(profile, args.locale)) {
      const outDir = `./captures/ios-simulator/${device.replace(/[^a-z0-9]+/gi, '-')}/${locale}`;
      const steps = planIosCapture({
        device, bundleId: profile.app.bundleId, scheme: profile.app.scheme, locale: profile.localeTags?.[locale] ?? locale, outDir,
        screens: nativeScreens(profile),
        statusBar: ios.statusBar, appearance: ios.appearance,
        fixtureDb: fixtureRel, dbRelPath: ios.dbRelPath,
      });
      const file = path.join(runDir, `ios-capture_${device.replace(/[^a-z0-9]+/gi, '-')}_${locale}.sh`);
      const header = `# 実行：Macで run ディレクトリへ移動して bash ${path.basename(file)}\n# 撮影後：cli.mjs import --from ${outDir} --source ios-simulator --locale ${locale}`;
      fs.writeFileSync(file, planToShellScript(steps, header));
      console.log(`[plan-ios] ${file}`);
    }
  }
}

function cmdImport(profile, args, runDir) {
  const source = args.source;
  if (!SOURCES[source] || source === 'web-preview') throw new Error('--source は device / ios-simulator / android-emulator');
  const from = path.resolve(args.from);
  const [locale] = args.locale ? selectLocales(profile, args.locale) : [profile.locales[0]];
  const screenIds = new Set(profile.capture.screens.map((s) => s.id));
  const dest = path.join(runDir, 'captures', source, locale);
  fs.mkdirSync(dest, { recursive: true });
  // Web版プレビューの画像を実機・シミュレーターとして取り込み直すことを防ぐ（同じ内容のものを拒否）
  const webHashes = new Set(readCaptures(runDir).filter((c) => c.source === 'web-preview').map((c) => c.sha256));
  const added = [];
  for (const name of fs.readdirSync(from)) {
    const id = path.basename(name, path.extname(name));
    if (path.extname(name).toLowerCase() !== '.png' || !screenIds.has(id)) continue;
    if (webHashes.has(sha256(fs.readFileSync(path.join(from, name))))) {
      throw new Error(`${name} はWeb版プレビューの撮影と同じ画像です。${source}として取り込めません`);
    }
    const file = path.join(dest, name);
    fs.copyFileSync(path.join(from, name), file);
    added.push({ screen: id, locale, source, file, importedFrom: path.join(from, name) });
  }
  if (!added.length) throw new Error(`取り込める画像がありません（ファイル名を画面ID.pngにする：${[...screenIds].join(', ')}）`);
  writeCaptures(runDir, added);
  console.log(`[import] ${added.length}枚（${source}・${locale}）`);
}

async function cmdCompose(profile, args, runDir, extra = {}) {
  const mode = args.mode === 'final' ? 'final' : 'draft';
  const verified = excludeDraftJobCaptures(mode, verifyCaptures(readCaptures(runDir).map((c) => ({ ...c, file: path.join(runDir, c.file) }))));
  for (const r of verified.rejected) console.warn(`[compose] 使わない撮影：${r.screen} ${r.locale} ${r.source}（${r.reason}）`);
  const cropTop = args['crop-top'] === undefined ? 0 : Number(args['crop-top']);
  const locales = selectLocales(profile, args.locale);
  const plan = planOutputs(profile, verified.ok, { mode, locales, cropTop });
  const root = projectRootOf(profile);
  const textChecks = [];
  const outputs = await renderPlan(profile, plan, runDir, loadPlaywright(root), console.log, { textChecks });
  const manifest = {
    app: { id: profile.app.id, profile: path.relative(root, profile._file) },
    generatedAt: new Date().toISOString(), mode, git: gitInfo(root), storeTargets: profile.outputs?.store ?? [],
    captures: readCaptures(runDir), outputs, skipped: plan.skipped, ...extra,
    ...(cropTop ? { presentation: { cropTop, note: '全ての撮影の上端から同じ割合を表示の枠で隠した（ステータスバーを揃える比較用。撮影の画素は変えていない）' } } : {}),
  };
  manifest.rejectedCaptures = verified.rejected;
  manifest.storeSets = storeSetsFor(profile, outputs, locales);
  manifest.textCheck = summarizeTextChecks(textChecks);
  if (profile.i18n) {
    manifest.i18n = {
      sourceLocale: profile.i18n.sourceLocale ?? 'ja', composedLocales: locales,
      asc: Object.fromEntries(locales.map((l) => [l, ascCodesFor(profile, l)])), ascStatus: profile.i18n.asc?.status ?? null,
      translation: reviewStatus(loadCopies(profile, profile._dir)).filter((r) => locales.includes(r.locale)),
    };
  }
  fs.writeFileSync(path.join(runDir, 'text-check.json'), JSON.stringify({ summary: manifest.textCheck, files: textChecks }, null, 2));
  manifest.validation = validateOutputs(runDir, outputs);
  const incomplete = [...completenessProblems(mode, manifest.storeTargets, plan.skipped, outputs), ...storeSetProblems(mode, manifest.storeSets), ...textCheckProblems(mode, manifest.textCheck)];
  if (incomplete.length) manifest.validation = { ok: false, problems: [...manifest.validation.problems, ...incomplete] };
  fs.writeFileSync(path.join(runDir, 'manifest.json'), JSON.stringify(manifest, null, 2));
  fs.writeFileSync(path.join(runDir, 'index.html'), galleryHtml(manifest));
  console.log(`[compose] 出力 ${outputs.length}枚・作らなかったもの ${plan.skipped.length}件・検証 ${manifest.validation.ok ? 'OK' : `問題${manifest.validation.problems.length}件`}`);
  const lines = textProblemLines(manifest.textCheck.problems);
  console.log(`[compose] 文字の収まりの検査：${manifest.textCheck.checked}枚を測定・問題 ${lines.length}件・文字を小さくして収めたもの ${manifest.textCheck.adjusted.length}件（${mode === 'final' ? 'final：問題は失敗' : 'draft：問題は警告'}）`);
  for (const l of lines) console[mode === 'final' ? 'error' : 'warn'](`[text-check] ${l}`);
  if (manifest.i18n?.translation.some((t) => t.nativeReview !== 'done')) console.warn(`[compose] 注意：母語話者の確認が済んでいない言語の訳を含む（${manifest.i18n.translation.filter((t) => t.nativeReview !== 'done').map((t) => t.locale).join(',')}）。提出前に Human が確認する`);
  console.log(`[compose] 一覧：${path.join(runDir, 'index.html')}`);
  if (mode === 'final' && !manifest.validation.ok) process.exitCode = 1;
  return manifest;
}

/**
 * 前の run の撮影（captures.json に記録された sha256 と一致するものだけ）を新しい run へ複製し、合成する。
 * 撮影の記録（撮影元・ジョブ・GitHub の run）はそのまま引き継ぎ、どの run から複製したかを copiedFrom に残す。
 * 前の run は読むだけで変えない（新旧を比べられるように）。比較の一覧は compare.html。
 */
async function cmdDerive(profile, args, runDir) {
  if (!args.from) throw new Error('--from（前の run）が必要です');
  const from = path.resolve(args.from);
  if (path.resolve(runDir) === from) throw new Error('--run は前の run と別の場所にする（前の run を上書きしない）');
  if (fs.existsSync(path.join(runDir, 'captures.json'))) throw new Error(`新しい run に撮影の記録が既にあります：${runDir}`);
  const prev = readCaptures(from);
  const verified = verifyCaptures(prev.map((c) => ({ ...c, file: path.join(from, c.file) })));
  for (const r of verified.rejected) console.warn(`[derive] 複製しない撮影：${r.screen} ${r.locale} ${r.source}（${r.reason}）`);
  if (!verified.ok.length) throw new Error('複製できる撮影がありません');
  const copied = [];
  for (const c of verified.ok) {
    const rel = path.relative(from, c.file);
    const dest = path.join(runDir, rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(c.file, dest);
    if (sha256(fs.readFileSync(dest)) !== c.sha256) throw new Error(`複製の後に内容が違う：${rel}`);
    copied.push({ ...c, file: rel, copiedFrom: path.basename(from) });
  }
  fs.writeFileSync(path.join(runDir, 'captures.json'), JSON.stringify(copied, null, 2));
  console.log(`[derive] 撮影 ${copied.length}枚を照合して複製（${path.basename(from)} → ${path.basename(runDir)}）`);
  const manifest = await cmdCompose(profile, args, runDir, { parentRun: path.basename(from) });
  const parentManifest = path.join(from, 'manifest.json');
  if (fs.existsSync(parentManifest)) {
    const rel = path.relative(runDir, from).replace(/\\/g, '/');
    fs.writeFileSync(path.join(runDir, 'compare.html'), compareHtml(JSON.parse(fs.readFileSync(parentManifest, 'utf8')), manifest, rel));
    console.log(`[derive] 新旧比較：${path.join(runDir, 'compare.html')}`);
  }
}

function cmdValidate(runDir) {
  const manifest = JSON.parse(fs.readFileSync(path.join(runDir, 'manifest.json'), 'utf8'));
  const base = validateOutputs(runDir, manifest.outputs);
  const incomplete = [...completenessProblems(manifest.mode, manifest.storeTargets ?? [], manifest.skipped ?? [], manifest.outputs), ...storeSetProblems(manifest.mode, manifest.storeSets), ...textCheckProblems(manifest.mode, manifest.textCheck)];
  const v ={ ok: base.ok && incomplete.length === 0, problems: [...base.problems, ...incomplete] };
  for (const p of v.problems) console.log(`NG ${p}`);
  console.log(v.ok ? 'OK' : `問題 ${v.problems.length}件`);
  return v.ok;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args._ || args._ === 'help' || args.help) {
    console.log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1, 12).join('\n'));
    return;
  }
  if (args._ === 'validate') { process.exitCode = cmdValidate(path.resolve(args.run)) ? 0 : 1; return; }
  // 遠隔撮影のジョブ（使い方は job-commands.mjs の冒頭）
  const needJob = { 'job-validate': cmdJobValidate, 'job-run': cmdJobRun, 'job-dispatch': cmdJobDispatch, 'job-fetch': cmdJobFetch, 'job-ingest': cmdJobIngest, 'job-status': cmdJobStatus, 'job-cleanup': cmdJobCleanup };
  if (args._ === 'job-ci-resolve') { cmdJobCiResolve(args); return; }
  if (needJob[args._]) {
    if (!args.job) throw new Error('--job が必要です');
    const r = await needJob[args._](args);
    if (args._ === 'job-validate' && r === false) process.exitCode = 1;
    return;
  }
  if (args._ === 'job-create' || args._ === 'job-list') {
    if (!args.profile) throw new Error('--profile が必要です');
    const profile = loadProfile(args.profile);
    if (args._ === 'job-create') { if (!args.target) throw new Error('--target が必要です'); cmdJobCreate(profile, args); } else cmdJobList(profile);
    return;
  }
  if (!args.profile) throw new Error('--profile が必要です');
  const profile = loadProfile(args.profile);
  const runDir = path.resolve(args.run ?? defaultRunDir(profile));
  fs.mkdirSync(runDir, { recursive: true });
  switch (args._) {
    case 'capture-web': await cmdCaptureWeb(profile, args, runDir); break;
    case 'plan-ios': cmdPlanIos(profile, args, runDir); break;
    case 'import': cmdImport(profile, args, runDir); break;
    case 'compose': await cmdCompose(profile, args, runDir); break;
    case 'derive': await cmdDerive(profile, args, runDir); break;
    case 'all': {
      await cmdCaptureWeb(profile, args, runDir);
      cmdPlanIos(profile, args, runDir);
      const m = await cmdCompose(profile, args, runDir);
      if (args.mode === 'final' && !m.validation.ok) process.exitCode = 1;
      break;
    }
    default: throw new Error(`未知のコマンド: ${args._}`);
  }
}

main().catch((e) => { console.error(e.message ?? e); process.exitCode = 1; });
