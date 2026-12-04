/**
 * AW-00 の試作（index.html）の検査。node だけで動く（依存を足さない）。
 *   node design/pp12-16-preview/check.mjs             node の上の検査（①〜④）＋ブラウザーでの検査（Playwright が repo にある時だけ）
 *   node design/pp12-16-preview/check.mjs --no-browser  node の上の検査だけ
 * ①外部の読み込み（http(s)://・// で始まる src／href・@import・url(・fetch(・XMLHttpRequest）が 0 件
 * ②状態の一覧の全件（面×変種×状態×データ×言語×明暗×Watch の幅）を、描く関数で描く：例外 0・空の出力 0・URL の # の往復が一致・タグの数が合う
 * ③locked（upsell・read_only・hidden・expired・nosnap・newer）と空の出力に、見本の Pro+ の中身が1つも出ない（探す側が働くことも、full の出力で確かめる）
 * ④13言語の全部で、未訳の印の数を表にする。DICT が辞書（src/i18n/dict）と一致すること、OWN・DICT_KEYS に使っていない物が無いこと
 * ⑤（任意）実際のブラウザー（Playwright の chromium）で全状態を開き、コンソールのエラーと描画の失敗が 0 であること
 * 結果は標準出力へ。1つでも失敗なら終了コード 1。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import vm from 'node:vm';

import { HTML_PATH, main as buildMain } from './build.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const out = (s) => process.stdout.write(`${s}\n`);
const fails = [];
const fail = (msg) => { fails.push(msg); out(`NG  ${msg}`); };
const ok = (msg) => out(`OK  ${msg}`);

const html = fs.readFileSync(HTML_PATH, 'utf8').replace(/\r\n/g, '\n');

// ─── ① 外部の読み込み ───
{
  const patterns = [
    ['http(s):// の文字列', /https?:\/\//i],
    ['// で始まる src・href', /\b(?:src|href|action|poster|data)\s*=\s*["']?\s*\/\//i],
    ['@import', /@import/i],
    ['url(', /url\s*\(/i],
    ['fetch(', /\bfetch\s*\(/],
    ['XMLHttpRequest', /XMLHttpRequest/],
    ['WebSocket', /\bWebSocket\b/],
    ['sendBeacon', /sendBeacon/],
    ['<link>', /<link\b/i],
    ['<img>・<iframe>・<script src>', /<(?:img|iframe|object|embed|video|audio|source)\b|<script[^>]*\bsrc\s*=/i],
    ['import(', /\bimport\s*\(/],
  ];
  const hits = patterns.map(([name, re]) => [name, (html.match(new RegExp(re.source, `${re.flags.replace('g', '')}g`)) || []).length]).filter(([, n]) => n > 0);
  if (hits.length === 0) ok(`①外部の読み込み 0 件（${patterns.length} 種類の形で検査）`);
  else hits.forEach(([name, n]) => fail(`①外部の読み込み：${name} が ${n} 件`));
}

// ─── core の取り出し ───
const coreMatch = /<script id="core">([\s\S]*?)<\/script>/.exec(html);
const uiMatch = /<script id="ui">([\s\S]*?)<\/script>/.exec(html);
if (!coreMatch || !uiMatch) { fail('core・ui の script が見つからない'); process.exit(1); }
try { new vm.Script(uiMatch[1], { filename: 'ui.js' }); ok('ui の script は構文として正しい'); } catch (e) { fail(`ui の script の構文：${e.message}`); }
const sandbox = { URLSearchParams };
vm.createContext(sandbox);
try { vm.runInContext(coreMatch[1], sandbox, { filename: 'core.js' }); } catch (e) { fail(`core の実行：${e.message}`); process.exit(1); }
const P = sandbox.PREVIEW;
if (!P) { fail('PREVIEW が出ていない'); process.exit(1); }

// ─── 状態の一覧 ───
const combos = P.allCombos();
const rows = P.stateRows();
const seen = new Set();
let dup = 0;
combos.forEach((c) => { const k = P.stateKeyOf(c); if (seen.has(k)) dup++; seen.add(k); });
if (dup === 0) ok(`状態の一覧：行 ${rows.length}（面×変種×状態×データ）・全部の組 ${combos.length} 件（重複 0）`);
else fail(`状態の一覧に重複 ${dup} 件`);
{
  const bySurface = {};
  rows.forEach((r) => { bySurface[r.surface] = (bySurface[r.surface] || 0) + 1; });
  out(`    面 ${P.SURFACES.length} 種類・行数の内訳：${Object.entries(bySurface).map(([k, v]) => `${k}=${v}`).join(' ')}`);
}

// ─── ② 全件を描く・往復・タグの数 ───
const tagCount = (s, re) => (s.match(re) || []).length;
const lockedStates = new Set(['upsell', 'read_only', 'hidden', 'expired', 'nosnap', 'newer']);
const secrets = P.sampleStrings();
const escHtml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
let renderErr = 0; let emptyOut = 0; let roundtrip = 0; let tagBad = 0; let leaks = 0; let lockedRendered = 0; let contentRendered = 0; let controlHits = 0;
const untrByLang = Object.fromEntries(P.LANGS.map((l) => [l, { marks: 0, renders: 0, keys: new Set(), total: 0 }]));
const usedDict = new Set(); const usedOwn = new Set();
const firstErrors = [];
for (const c of combos) {
  let r;
  try { r = P.renderSurface(c); } catch (e) { renderErr++; if (firstErrors.length < 5) firstErrors.push(`${P.stateKeyOf(c)}：${e.message}`); continue; }
  if (typeof r.html !== 'string' || r.html.length < 80) { emptyOut++; if (firstErrors.length < 5) firstErrors.push(`空の出力 ${P.stateKeyOf(c)}`); continue; }
  // URL の # の往復
  const back = P.parseHash(P.formatHash(c)).S;
  if (P.stateKeyOf(back) !== P.stateKeyOf(c)) { roundtrip++; if (firstErrors.length < 5) firstErrors.push(`# の往復が違う ${P.stateKeyOf(c)} → ${P.stateKeyOf(back)}`); }
  // タグの数（div・span・u・svg）
  for (const t of ['div', 'span', 'u', 'svg']) {
    const o = tagCount(r.html, new RegExp(`<${t}[\\s>]`, 'g')); const cl = tagCount(r.html, new RegExp(`</${t}>`, 'g'));
    if (o !== cl) { tagBad++; if (firstErrors.length < 5) firstErrors.push(`タグ ${t} が合わない ${P.stateKeyOf(c)}`); break; }
  }
  // 中身が出ない（locked・空）
  const visible = r.html + JSON.stringify(r.taps) + r.notes.join('');
  const mustBeEmpty = lockedStates.has(c.state) || c.state === 'empty';
  if (mustBeEmpty) {
    lockedRendered++;
    for (const sec of secrets) {
      if (visible.includes(sec) || visible.includes(escHtml(sec))) { leaks++; if (firstErrors.length < 5) firstErrors.push(`中身が出た「${sec}」 ${P.stateKeyOf(c)}`); break; }
    }
  } else {
    contentRendered++;
    // 探す側が働くことの確認（full・offline・partial の出力には、見本の中身が1つは出る：Watch の locked でない面・文字盤の一部は題名を出さない面もあるので、面ごとの許容は下で）
    if (secrets.some((sec) => r.html.includes(escHtml(sec)))) controlHits++;
  }
  // 未訳の印・使った文
  const u = untrByLang[c.lang]; u.total++;
  if (r.untr > 0) { u.marks += r.untr; u.renders++; r.untrKeys.forEach((k) => u.keys.add(k)); }
  r.usedDict.forEach((k) => usedDict.add(k)); r.usedOwn.forEach((k) => usedOwn.add(k));
}
if (renderErr === 0) ok(`②全 ${combos.length} 件を描いた：例外 0`); else fail(`②描く時の例外 ${renderErr} 件`);
if (emptyOut === 0) ok('②空の出力 0'); else fail(`②空の出力 ${emptyOut} 件`);
if (roundtrip === 0) ok('②URL の # の往復が全件で一致（全部が # で開ける）'); else fail(`②# の往復が合わない ${roundtrip} 件`);
if (tagBad === 0) ok('②タグの数が全件で合う'); else fail(`②タグの数が合わない ${tagBad} 件`);
if (leaks === 0) ok(`③locked（${[...lockedStates].join('・')}）と空の出力 ${lockedRendered} 件に、見本の Pro+ の中身（${secrets.length} 種類の文字列）が 0 件`);
else fail(`③Pro+ の中身が locked・空の出力に ${leaks} 件`);
if (controlHits > 0) ok(`③探す側の確認：中身ありの出力 ${contentRendered} 件のうち ${controlHits} 件で、同じ検索が中身を見つける（検索が働いている）`);
else fail('③探す側が働いていない（中身ありの出力でも1件も見つからない）');
firstErrors.forEach((e) => out(`    ${e}`));

// 中身ありの全部の面で、題名を出す面は見つかる・題名を出さない面（ロック画面・件数だけの面）は見つからないことを面ごとに確かめる
{
  const noTitleSurfaces = new Set(['ml-circular', 'td-rect', 'td-inline', 'wc-inline', 'qa-small', 'qa-medium', 'qa-circular', 'wp-days']);
  let wrongA = 0; let wrongB = 0;
  for (const c of combos.filter((x) => x.state === 'full' && x.lang === 'ja' && x.data === 'std' && x.theme === (P.themesFor(P.surfaceById[x.surface])[0]) && (x.size === 0 || x.size === 45))) {
    const r = P.renderSurface(c);
    const has = secrets.some((sec) => r.html.includes(escHtml(sec)));
    const countOnlyComp = c.surface === 'wc-circular' || c.surface === 'wc-corner';
    if (noTitleSurfaces.has(c.surface) || countOnlyComp) { if (has) { wrongA++; out(`    題名を出さないはずの面に中身が出た：${c.surface}`); } }
    else if (!has) { wrongB++; out(`    題名を出すはずの面に中身が出ない：${c.surface} ${c.variant}`); }
  }
  if (wrongA === 0 && wrongB === 0) ok('③面ごとの確認：題名を出さない面（ロック画面の3種類・クイック起動・件数だけの文字盤）は full でも題名を出さず、出す面は出す');
  else fail(`③面ごとの確認の食い違い ${wrongA + wrongB} 件`);
}

// ─── ④ 未訳の印の表・辞書との一致 ───
out('');
out('④13言語ごとの未訳の印の数（全部の出力にある、辞書に無い文で en を出した所。印の総数＝その言語の全 704 件の出力に付いた印の合計。AW-03 で全言語 0）');
out('    言語        | 描いた件数 | 印の総数 | 印のある出力 | 未訳の文の種類');
for (const l of P.LANGS) {
  const u = untrByLang[l];
  out(`    ${l.padEnd(10)}  | ${String(u.total).padStart(10)} | ${String(u.marks).padStart(8)} | ${String(u.renders).padStart(12)} | ${u.keys.size}`);
}
if (P.LANGS.every((l) => untrByLang[l].marks === 0 && untrByLang[l].renders === 0 && untrByLang[l].keys.size === 0)) ok(`④13言語の全部で未訳の印は 0（辞書に無かった17文を AW-03 で辞書へ足した）`); else fail('④未訳の印が残っている言語がある');
if (P.LANGS.length === 13 && Object.keys(P.DICT).length === 13) ok('④辞書は13言語の全部を持つ'); else fail('④辞書の言語の数が13でない');
{
  const ownKeys = Object.keys(P.OWN);
  const unusedOwn = ownKeys.filter((k) => !usedOwn.has(k));
  if (unusedOwn.length === 0) ok(`④OWN（試作の呼び名 → 辞書のキー）${ownKeys.length} 種類は全部どこかの出力で使われる`); else fail(`④OWN に使われない文：${unusedOwn.join(', ')}`);
  const ownDictMissing = Object.values(P.OWN).filter((k) => !P.DICT_KEYS.includes(k));
  if (ownDictMissing.length === 0 && new Set(Object.values(P.OWN)).size === ownKeys.length - 1) ok('④OWN の行き先の辞書のキーは全部 DICT_KEYS にあり、重なるのは未チェックの文（持ち物・買い物で同じ辞書の文）の1組だけ'); else fail(`④OWN の行き先の辞書のキーが DICT_KEYS に無い・重なる：${ownDictMissing.join(', ')}`);
  const unusedDict = P.DICT_KEYS.filter((k) => !usedDict.has(k));
  if (unusedDict.length === 0) ok(`④辞書から写したキー ${P.DICT_KEYS.length} 個は全部どこかの出力で使われる`); else fail(`④使われない辞書のキー：${unusedDict.join(', ')}`);
  const missing = [...usedDict].filter((k) => !P.DICT_KEYS.includes(k));
  if (missing.length === 0) ok('④使った辞書のキーは全部 DICT_KEYS にある'); else fail(`④DICT_KEYS に無いキーを使った：${missing.join(', ')}`);
  const dictOk = (await buildMain(['--check'])) === 0;
  if (dictOk) ok('④DICT は src/i18n/dict の辞書と一致（build.mjs --check）'); else fail('④DICT が辞書と違う（node design/pp12-16-preview/build.mjs を流す）');
  out(`    辞書から写した文：キー ${P.DICT_KEYS.length} 個×13言語（試作の呼び名の ${ownKeys.length} 種類を含む）。辞書に無い文：0`);
}

// ─── ⑤ ブラウザー（Playwright が repo に入っている時だけ） ───
if (!process.argv.includes('--no-browser')) {
  const pwDir = path.join(ROOT, 'node_modules', 'playwright');
  const pwTest = path.join(ROOT, 'node_modules', '@playwright', 'test');
  if (!fs.existsSync(pwDir) && !fs.existsSync(pwTest)) {
    out('⑤ブラウザーでの確認は未実施（node_modules に playwright も @playwright/test も無い。入れていない）');
  } else {
    let chromium = null;
    try {
      const mod = await import(pathToFileURL(path.join(fs.existsSync(pwDir) ? pwDir : path.join(pwTest, '..', 'playwright'), 'index.mjs')).href).catch(() => null);
      chromium = (mod && (mod.chromium || (mod.default && mod.default.chromium))) || null;
    } catch { chromium = null; }
    if (!chromium) out('⑤ブラウザーでの確認は未実施（playwright を読み込めなかった）');
    else {
      let browser = null;
      try { browser = await chromium.launch(); } catch (e) { out(`⑤ブラウザーでの確認は未実施（chromium を起動できなかった：${String(e.message).split('\n')[0]}）`); }
      if (browser) {
        const consoleErrors = []; const pageErrors = [];
        const page = await browser.newPage({ viewport: { width: 1500, height: 1000 } });
        page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') consoleErrors.push(`${m.type()}: ${m.text()}`); });
        page.on('pageerror', (e) => pageErrors.push(String(e.message)));
        const requests = [];
        page.on('request', (rq) => { if (!rq.url().startsWith('file:') && !rq.url().startsWith('data:') && !rq.url().startsWith('about:')) requests.push(rq.url()); });
        const url = pathToFileURL(HTML_PATH).href;
        await page.goto(url);
        // --one-line：矩形の文字盤の案内の2行の案を外して（1行・省略）測る（案の効果を見る用。既定は案のとおり）
        if (process.argv.includes('--one-line')) await page.addStyleTag({ content: '.face .rect .b2{white-space:nowrap!important;display:block!important;-webkit-line-clamp:none!important}' });
        const hashes = combos.map((c) => P.formatHash(c));
        const keys = combos.map((c) => P.stateKeyOf(c));
        const mustHide = combos.map((c) => lockedStates.has(c.state) || c.state === 'empty');
        const result = await page.evaluate(async ({ list, keyList, hide, secretList }) => {
          let bad = 0; let wrongKey = 0; let leak = 0; const examples = []; const cuts = [];
          for (let i = 0; i < list.length; i++) {
            location.hash = list[i];
            await new Promise((r) => setTimeout(r, 0));
            const stage = document.getElementById('stage');
            if (!stage || !stage.children.length || stage.querySelector('.err')) { bad++; if (examples.length < 5) examples.push(list[i]); continue; }
            if (stage.dataset.key !== keyList[i]) { wrongKey++; if (examples.length < 5) examples.push(list[i] + ' key=' + stage.dataset.key); continue; }
            // 文字切れ：「…」で省略される要素（横に溢れる1行・2行までの折り返しで縦に溢れる要素）の文字を集める（辞書の文かの判定は Node の側）
            for (const el of stage.querySelectorAll('*')) {
              if (el.children.length > 0) continue;
              const cs = getComputedStyle(el);
              if (cs.display === 'inline') continue;
              const clamp = cs.webkitLineClamp !== 'none' && cs.webkitLineClamp !== '';
              const over = clamp ? el.scrollHeight > el.clientHeight + 1 : (cs.textOverflow === 'ellipsis' && el.scrollWidth > el.clientWidth + 1);
              if (over) cuts.push([list[i], el.textContent.trim()]);
            }
            if (hide[i]) {
              const text = document.body.innerText;
              if (secretList.some((x) => text.includes(x))) { leak++; if (examples.length < 5) examples.push('leak ' + list[i]); }
            }
          }
          return { bad, wrongKey, leak, examples, cuts };
        }, { list: hashes, keyList: keys, hide: mustHide, secretList: secrets });
        await browser.close();
        // ⑥文字切れの一覧（落とさない）：「…」で切れた要素の文字が、辞書の固定の文（差し込みは何でもよいとして照合）と一致する物
        {
          const esc2 = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          const matchers = P.LANGS.map((l) => [l, Object.entries(P.DICT[l]).flatMap(([k, v]) => (typeof v === 'string' ? [[k, v]] : [[k, v.one], [k, v.other]])).filter(([, v]) => typeof v === 'string' && v.length >= 3).map(([k, v]) => [k, new RegExp('^' + v.split(/\{\w+\}/).map(esc2).join('.+') + '$')])]);
          const byLang = Object.fromEntries(matchers);
          const langOf = (h) => (/lang=([\w-]+)/.exec(h) || [])[1];
          const kinds = new Map(); const perLang = Object.fromEntries(P.LANGS.map((l) => [l, 0])); let total = 0;
          for (const [h, text] of result.cuts) {
            const lang = langOf(h) || 'ja';
            const hit = (byLang[lang] || []).find(([, re]) => re.test(text));
            if (!hit) continue;
            total++; perLang[lang]++;
            const id = hit[0]; const row = kinds.get(id) || { n: 0, langs: new Set() };
            row.n++; row.langs.add(lang); kinds.set(id, row);
          }
          out(`⑥文字切れ（辞書の固定の文が「…」で切れる所${process.argv.includes('--one-line') ? '・矩形の案内を1行にして測った' : '・矩形の案内は2行の案'}。**落とさない**：面の幅は実機で決める＝Human）：${total} 件・${kinds.size} 種類の文`);
          [...kinds.entries()].sort((a, b) => b[1].n - a[1].n).slice(0, 12).forEach(([k, r]) => out(`    ${k}：${r.n} 件・${r.langs.size} 言語`));
          out(`    言語ごと：${P.LANGS.map((l) => l + ' ' + perLang[l]).join('・')}`);
        }
        if (result.bad === 0 && result.wrongKey === 0) ok(`⑤ブラウザー（chromium）で全 ${hashes.length} 件を # で開いた：描画の失敗 0・開いた状態が # の指定と一致（stage の data-key を照合）`); else fail(`⑤ブラウザーで描画に失敗 ${result.bad} 件・状態の不一致 ${result.wrongKey} 件（例：${result.examples.join(' | ')}）`);
        if (result.leak === 0) ok(`⑤ブラウザーの画面の文字（document.body.innerText：側の注記・タップ先も含む）に、locked・空の ${mustHide.filter(Boolean).length} 件で Pro+ の中身 0`); else fail(`⑤ブラウザーの画面の文字に Pro+ の中身が ${result.leak} 件（例：${result.examples.join(' | ')}）`);
        if (consoleErrors.length === 0 && pageErrors.length === 0) ok('⑤コンソールのエラー・警告 0・ページの例外 0'); else fail(`⑤コンソール／ページのエラー ${consoleErrors.length + pageErrors.length} 件：${[...consoleErrors, ...pageErrors].slice(0, 3).join(' | ')}`);
        if (requests.length === 0) ok('⑤ネットワークへの要求 0（file:// だけ）'); else fail(`⑤ネットワークへの要求 ${requests.length} 件：${requests.slice(0, 3).join(' ')}`);
      }
    }
  }
} else out('⑤ブラウザーでの確認は --no-browser で省いた');

out('');
out(fails.length === 0 ? '全部の検査が通った' : `失敗 ${fails.length} 件`);
process.exitCode = fails.length === 0 ? 0 : 1;
