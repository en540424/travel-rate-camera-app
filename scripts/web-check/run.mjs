// 書き出した Web（`dist`）を localhost で配り、画面なしの Chromium で画面（`src/app/`）を開いて見る。書き出しはしない。使い方は README.md
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

import {
  BROWSER_LOCALES, NOT_FOUND_KEYS, exitCodeOf, findRawKeys, normalizePath, parseArgs, partOf, problemsOf, reportLines, reviewOf, routeFiles,
  routeOf, screenMismatch, summarize, urlPathOf,
} from './core.mjs';
import { APP_LANGUAGES, DICTIONARIES, exportCommit, exportShapes, toolCommit, translate } from './load.mjs';
import { SCREENS, UNSUPPORTED } from './screens.mjs';
import { AI_WORDS, SHAPES, shapeRows } from './shapes.mjs';
import { USER_TEXTS, buildSeed, fixedTime } from './seed.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const TIME_ZONE = 'Asia/Tokyo';
const SCREEN_TIMEOUT_MS = 8000;
/** 開いた直後に読み直す画面（`settle`）：この間読み込みが無ければ落ち着いたと見る */
const SETTLE_MS = 2000;
/** 上の見出し（ナビゲーションの帯）の下の端。Web の見出しは 64px */
const HEADER_BOTTOM = 64;
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.json': 'application/json',
  '.wasm': 'application/wasm', '.png': 'image/png', '.ico': 'image/x-icon', '.ttf': 'font/ttf',
};

function stop(message) {
  console.error(message);
  process.exit(2);
}

const mismatch = screenMismatch(routeFiles(fs.readdirSync(path.join(REPO, 'src/app'), { recursive: true })), SCREENS, UNSUPPORTED);
if (Object.values(mismatch).some((v) => v.length > 0)) stop(`画面の表が src/app/ と食い違う: ${JSON.stringify(mismatch)}`);

let args;
try {
  args = parseArgs(process.argv.slice(2), { languages: APP_LANGUAGES, screens: SCREENS, shapeRows });
} catch (e) {
  stop(e.message);
}
if (!args.dist || !args.out) stop('使い方: node scripts/web-check/run.mjs --dist <書き出した場所> --out <結果を置く場所> [--lang ja,en] [--width 320,393] [--group proplus,core,states,home|all] [--screens notes,lists] [--part 1/3] [--shots] [--limit-ms 55000] [--shape P0|P1|P2|P3|PR]');
const DIST = path.resolve(args.dist);
const OUT = path.resolve(args.out);
if (!fs.existsSync(path.join(DIST, 'index.html'))) stop(`書き出しが無い: ${path.join(DIST, 'index.html')}`);
const fromRepo = path.relative(REPO, OUT);
if (!fromRepo.startsWith('..') && !path.isAbsolute(fromRepo)) stop('--out は repo の外に置く');
fs.mkdirSync(path.join(OUT, args.shots ? 'shots' : '.'), { recursive: true });

const isFile = (p) => fs.existsSync(p) && fs.statSync(p).isFile();
const server = http.createServer((req, res) => {
  const asked = path.join(DIST, decodeURIComponent((req.url ?? '/').split('?')[0]));
  if (asked !== DIST && !asked.startsWith(DIST + path.sep)) return void res.writeHead(403).end();
  const file = [asked, path.join(asked, 'index.html'), `${asked}.html`].find(isFile) ?? path.join(DIST, 'index.html');
  res.setHeader('content-type', MIME[path.extname(file)] ?? 'application/octet-stream');
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}`;

const build = String(Math.round(fs.statSync(path.join(DIST, 'index.html')).mtimeMs));
const today = new Date(new Date().toLocaleString('en-US', { timeZone: TIME_ZONE }));
const dictKeys = new Set(Object.keys(DICTIONARIES.ja));
const tool = toolCommit();
const shape = args.shape;
// 形は、その形の写しを書き出した場所でだけ流せる（`stamp.mjs --variant` が書いた一覧）。違う形が混ざると `source` が違うので `merge.mjs` が知らせる
if (shape && !exportShapes(DIST).includes(shape)) stop(`この書き出しは ${shape} の形でない（${exportShapes(DIST).join(',') || '形の印が無い'}）`);
const source = shape ? `${exportCommit(DIST)}@${shape}` : exportCommit(DIST);
const screens = partOf(args.screens, args.part).map((name) => args.rows.find((s) => s.name === name));
if (screens.length === 0) stop('流す画面が 0（--part の分けを確かめる）');
const resultFile = path.join(OUT, `result-${Date.now()}-${process.pid}.json`);
const rows = [];
const save = () => fs.writeFileSync(resultFile, JSON.stringify({ build, unsupported: UNSUPPORTED, rows }, null, 2));

/** ページの中で見る：読める文・幅を越える部品・省略の指定が無いまま切れている文 */
function measure({ headerTitle, headerBottom, backBottom, wanted, withControls }) {
  // 上の見出しの帯の中の、画面の題そのもの。Web だけの見出しの部品で、実機は iOS の見出しが長い題を「…」に切る（はみ出しに数えない）。
  // 文が同じで、帯の中に収まる物だけ（本文の同じ文・本文の見出しは数える）
  const isHeaderTitle = (el) => headerTitle !== null && el.getBoundingClientRect().bottom <= headerBottom
    && (el.innerText ?? '').replace(/\s+/g, ' ').trim() === headerTitle;
  const viewport = document.documentElement.clientWidth;
  const hidden = (el) => el.closest('[aria-hidden="true"]') !== null || getComputedStyle(el).visibility === 'hidden';
  const inSideScroller = (el) => {
    for (let p = el.parentElement; p; p = p.parentElement) {
      const s = getComputedStyle(p);
      if ((s.overflowX === 'auto' || s.overflowX === 'scroll') && s.overflowY === 'hidden') return true;
    }
    return false;
  };
  const outside = (el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && (r.right > viewport + 1 || r.left < -1);
  };
  // 枠で切って見せる写真（旅行の表紙）：字の無い絵で、画面の中に収まる親が切っていれば、はみ出しではない
  const croppedPicture = (el) => {
    if ((el.innerText ?? '').trim() !== '' || (el.tagName !== 'IMG' && el.querySelector('img') === null)) return false;
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      const s = getComputedStyle(p);
      // 縦に送る画面の入れ物も `overflowX: hidden`：そこまで枠が無ければ、ただのはみ出し
      if (/^(auto|scroll)$/.test(s.overflowY)) return false;
      if (/^(hidden|clip)$/.test(s.overflowX) && !outside(p)) return p.getBoundingClientRect().width > 0;
    }
    return false;
  };
  const label = (el) => (el.innerText || el.value || el.getAttribute('aria-label') || el.tagName).replace(/\s+/g, ' ').slice(0, 80);
  // 文の部品そのものは広がっていても、親の枠（ボタン・カード）を左右に越えていれば切れて見える。横に送る列と、重ねて置く部品（absolute）はそこで終わり
  const framedBy = (el, r) => {
    for (let child = el, p = el.parentElement; p && p !== document.body; child = p, p = p.parentElement) {
      const c = getComputedStyle(child);
      if (c.position === 'absolute') return null;
      // 左右の負の余白で親より広く敷いた帯（写真・旅行の色）は、その帯が枠。画面からはみ出せば `overflow` が数える
      if (child !== el && parseFloat(c.marginLeft) < 0 && parseFloat(c.marginRight) < 0) return null;
      const s = getComputedStyle(p);
      if ((s.overflowX === 'auto' || s.overflowX === 'scroll') && s.overflowY === 'hidden') return null;
      const box = p.getBoundingClientRect();
      if (box.width > 0 && (r.right > box.right + 1 || r.left < box.left - 1)) return box;
    }
    return null;
  };
  const overflow = [];
  const clipped = [];
  const omitted = [];
  const extra = [];
  const aria = [];
  const flat = (t) => (t ?? '').replace(/\s+/g, ' ').trim();
  // 文そのものの広がり（部品の箱より外に出た字も含む）と、部品の箱を合わせた四角
  const inkOf = (el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const a = el.getBoundingClientRect();
    const b = range.getBoundingClientRect();
    const left = Math.min(a.left, b.left);
    const right = Math.max(a.right, b.right);
    return { left, right, width: right - left, height: a.height };
  };
  const omits = (s) => s.textOverflow === 'ellipsis' || (s.webkitLineClamp !== '' && s.webkitLineClamp !== 'none');
  // 省略の指定が無いまま、横を切る親（`overflow: hidden`）の外に出ている文。横に送る列と、省略の指定の在る親はそこで終わり
  const cutByParent = (el, r) => {
    for (let p = el; p && p !== document.body; p = p.parentElement) {
      const s = getComputedStyle(p);
      if (omits(s) || s.overflowX === 'auto' || s.overflowX === 'scroll') return null;
      if (p === el || (s.overflowX !== 'hidden' && s.overflowX !== 'clip')) continue;
      const box = p.getBoundingClientRect();
      if (box.width > 0 && (r.right > box.right + 1 || r.left < box.left - 1)) return box;
    }
    return null;
  };
  // 本文（上の見出しの帯より下）の文のうち、実際に見えている物（透明でなく、上に何も重なっていない）が 1 つも無ければ「隠れている」
  const seenByUser = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0 || r.bottom <= headerBottom || r.top >= window.innerHeight) return false;
    let opacity = 1;
    for (let p = el; p; p = p.parentElement) opacity *= Number(getComputedStyle(p).opacity);
    if (opacity < 0.05) return false;
    const hit = document.elementFromPoint(Math.min(Math.max(r.left + r.width / 2, 0), viewport - 1), Math.min(Math.max(r.top + r.height / 2, 0), window.innerHeight - 1));
    return hit !== null && (el.contains(hit) || hit.contains(el));
  };
  // 下のタブの帯：画面の下の端に付いた、低い `tablist` だけ（本文の中の `tablist` は、下の方に在っても数えない）
  const inBottomBar = (el) => {
    const bar = el.closest('[role="tablist"]');
    if (bar === null) return false;
    const b = bar.getBoundingClientRect();
    return b.bottom >= window.innerHeight - 2 && b.height <= 100;
  };
  let visibleTexts = 0;
  for (const el of document.body.querySelectorAll('*')) {
    if (el.tagName === 'SCRIPT' || el.tagName === 'STYLE' || el.getClientRects().length === 0 || hidden(el)) continue;
    const isInput = el.tagName === 'INPUT' || el.tagName === 'TEXTAREA';
    if (isInput) extra.push(el.value, el.getAttribute('placeholder') ?? '');
    const label2 = el.getAttribute('aria-label');
    if (label2) aria.push(label2);
    if (outside(el) && !(el.parentElement && outside(el.parentElement)) && !inSideScroller(el) && !isHeaderTitle(el) && !croppedPicture(el)) {
      const r = el.getBoundingClientRect();
      overflow.push({ text: label(el), left: Math.round(r.left), right: Math.round(r.right), viewport });
    }
    if (isHeaderTitle(el) || isInput) continue;
    const s = getComputedStyle(el);
    // 省略（…）された文。子が別の部品（入れ子の Text）でも数える
    if ((s.textOverflow === 'ellipsis' && el.scrollWidth > el.clientWidth + 1)
      || (s.webkitLineClamp !== '' && s.webkitLineClamp !== 'none' && el.scrollHeight > el.clientHeight + 1)) {
      const r = el.getBoundingClientRect();
      // 下のタブと、上の見出しの帯の戻るの字（`Back`）は、Web の字の幅・部品が実機と違うので別の区分
      omitted.push({ text: flat(el.innerText).slice(0, 200), tab: inBottomBar(el) || (r.bottom <= backBottom && flat(el.innerText) === 'Back') });
    }
    if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim() !== '')) continue;
    if (seenByUser(el)) visibleTexts += 1;
    // `overflow: visible` の文は、自分の箱を越えただけでは切れない：親の枠を越えた時だけ数える
    const spills = s.overflowX === 'visible' && s.display !== 'inline' && el.scrollWidth > el.clientWidth + 1;
    if (s.display !== 'inline' && !omits(s) && s.overflowX !== 'visible' && el.scrollWidth > el.clientWidth + 1) {
      clipped.push({ text: label(el), scrollWidth: el.scrollWidth, clientWidth: el.clientWidth, viewport });
    }
    const box = spills ? inkOf(el) : el.getBoundingClientRect();
    if (spills && (box.right > viewport + 1 || box.left < -1) && !outside(el) && !inSideScroller(el)) {
      overflow.push({ text: label(el), left: Math.round(box.left), right: Math.round(box.right), viewport });
    }
    const frame = s.display === 'inline' ? null : framedBy(el, box);
    if (frame !== null) {
      clipped.push({ kind: 'outsideParent', text: label(el), width: Math.round(box.width), parentWidth: Math.round(frame.width), viewport });
    }
    // 折り返す文の字の広がりは、行末の空白まで含んで箱より広く出るので、折り返さない文だけ字で見る
    const cut = cutByParent(el, /^(nowrap|pre)$/.test(s.whiteSpace) ? inkOf(el) : el.getBoundingClientRect());
    if (cut !== null) clipped.push({ kind: 'hiddenByParent', text: label(el), parentWidth: Math.round(cut.width), viewport });
  }
  // 出るはずの文そのものが見えているか（覆いの下・透明なら見えていない）。画面の外の物は送ってから確かめる。ほかの測りの後に行う（送ると位置が変わる）
  const low = (t) => flat(t).toLowerCase();
  const textsOf = (el) => (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' ? [el.value, el.getAttribute('placeholder') ?? ''] : [el.innerText ?? '']);
  const shows = (el) => {
    if (el.getClientRects().length === 0 || hidden(el)) return false;
    let opacity = 1;
    for (let p = el; p; p = p.parentElement) opacity *= Number(getComputedStyle(p).opacity);
    if (opacity < 0.05) return false;
    el.scrollIntoView({ block: 'center', inline: 'nearest' });
    // 字の行ごとの真ん中を見る（1 行でも出ていれば見えている）
    let rects = [el.getBoundingClientRect()];
    if (el.tagName !== 'INPUT' && el.tagName !== 'TEXTAREA') {
      const range = document.createRange();
      range.selectNodeContents(el);
      rects = [...range.getClientRects()];
    }
    return rects.some((r) => {
      if (r.width === 0 || r.height === 0) return false;
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return hit !== null && (el.contains(hit) || hit.contains(el));
    });
  };
  const has = (el, n) => textsOf(el).some((t) => low(t).includes(n));
  const all = [...document.body.querySelectorAll('*')].filter((el) => el.tagName !== 'SCRIPT' && el.tagName !== 'STYLE');
  const scrolled = [document.scrollingElement, ...all].filter(Boolean).map((el) => [el, el.scrollLeft, el.scrollTop]);
  const covered = wanted.filter((w) => {
    const n = low(w);
    const smallest = all.filter((el) => has(el, n) && ![...el.children].some((c) => has(c, n)));
    return smallest.length > 0 && !smallest.some(shows);
  });
  for (const [el, left, top] of scrolled) {
    if (el.scrollLeft !== left) el.scrollLeft = left;
    if (el.scrollTop !== top) el.scrollTop = top;
  }
  // `--shape` の時だけ：押せる物と、書き込める入力欄（上の見出しの帯と下のタブは除く）
  let controls = [];
  let editableInputs = [];
  if (withControls) {
    const inBody = (el) => el.getClientRects().length > 0 && !hidden(el) && el.getBoundingClientRect().bottom > headerBottom && !inBottomBar(el) && el.closest('[role="tablist"]') === null;
    const off = (el) => el.closest('[aria-disabled="true"], [disabled]') !== null;
    controls = [...document.body.querySelectorAll('button, a[href], [role="button"], [role="link"], [role="switch"], [tabindex="0"]')]
      .filter((el) => el.tagName !== 'INPUT' && el.tagName !== 'TEXTAREA' && inBody(el))
      .map((el) => ({ name: flat(el.innerText).slice(0, 120), aria: flat(el.getAttribute('aria-label')).slice(0, 120), disabled: off(el) }));
    editableInputs = [...document.body.querySelectorAll('input, textarea')]
      .filter((el) => inBody(el) && !el.readOnly && !off(el))
      .map((el) => flat(el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.value).slice(0, 60));
  }
  return {
    controls, editableInputs,
    covered,
    text: document.body.innerText, extra: extra.filter(Boolean).join('\n'), aria: aria.join('\n'),
    overflow: overflow.slice(0, 20), clipped: clipped.slice(0, 20), omitted: omitted.slice(0, 60), hidden: visibleTexts === 0,
  };
}

const plain = (s) => s.replace(/\s+/g, ' ').toLowerCase();

async function look(context, lang, width, screen, external) {
  // 画面の言語（形が固定の言語を持つ時は、ブラウザの言語でなくそれ）
  const shown = (shape && SHAPES[shape].lang) || lang;
  const t = (key, params) => translate(DICTIONARIES, shown, key, params);
  const textOf = (e) => (typeof e === 'string' ? e : t(e.key, e.params));
  const wanted = [
    ...(screen.titleKey === null ? [] : [t(screen.titleKey)]),
    ...screen.expect.map(textOf),
  ];
  const pathname = urlPathOf(routeOf(screen));
  const query = new URLSearchParams(screen.query).toString();
  const started = Date.now();
  const page = await context.newPage();
  const crashed = [];
  const consoleErrors = [];
  const before = external.length;
  let loadedAt = Date.now();
  page.on('load', () => { loadedAt = Date.now(); });
  page.on('pageerror', (e) => crashed.push(String(e).slice(0, 300)));
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 200)); });
  page.on('websocket', (ws) => { if (!ws.url().startsWith(BASE.replace('http', 'ws'))) external.push(ws.url().slice(0, 120)); });
  let seen = { text: '', extra: '', aria: '', overflow: [], clipped: [], omitted: [], covered: [], hidden: false, controls: [], editableInputs: [] };
  let timedOut = false;
  let url = '';
  try {
    await page.goto(`${BASE}${pathname}${query ? `?${query}` : ''}`, { waitUntil: 'load', timeout: SCREEN_TIMEOUT_MS * 2 });
    // Web の翻訳の画面は開いた直後に何度も読み直す。読み直しの途中で測らない
    while (screen.settle && Date.now() - loadedAt < SETTLE_MS && Date.now() - started < SCREEN_TIMEOUT_MS * 2) await page.waitForTimeout(200);
    // 押してから見る画面（カレンダーの今日の升）：読み上げの名前にその言語の文が入った最初の物を押す
    if (screen.press) await page.locator(`[aria-label*=${JSON.stringify(t(screen.press.key))}]`).first().click({ timeout: SCREEN_TIMEOUT_MS });
    // 最初の描画は必ず日本語なので、その言語の文が出て「読み込み中」が消えるまで待つ。時間切れは下の `missing` に出る
    await page.waitForFunction(({ need, loading }) => {
      const all = [document.body.innerText, ...[...document.querySelectorAll('input, textarea')].flatMap((el) => [el.value, el.placeholder])].join(' ').replace(/\s+/g, ' ').toLowerCase();
      return need.every((n) => all.includes(n)) && !all.includes(loading);
    }, { need: wanted.map(plain), loading: plain(t('proplus.ui.loading')) }, { timeout: SCREEN_TIMEOUT_MS }).catch((e) => { if (e.name === 'TimeoutError') timedOut = true; });
    // Web の入力欄だけが持つ「中身に合わせた最小の幅」を外す（実機の並べ方〈Yoga〉には無く、`flex: 1` の欄は親の幅まで縮む）。アプリが決めた最小の幅は class なので残る
    // 行末の全角の括弧の空白を詰めるのも Chromium だけ（実機の文字組みには無い。詰めた分が「はみ出し」に数えられる）
    await page.addStyleTag({ content: 'input, textarea { min-width: 0 } * { text-spacing-trim: space-all }' });
    await page.waitForTimeout(300);
    const headerTitle = screen.titleKey === null ? null : t(screen.titleKey).replace(/\s+/g, ' ').trim();
    seen = await page.evaluate(measure, { headerTitle, headerBottom: headerTitle === null ? 0 : HEADER_BOTTOM, backBottom: HEADER_BOTTOM, wanted, withControls: shape !== null });
    url = page.url();
    if (args.shots) await page.screenshot({ path: path.join(OUT, 'shots', `${lang}-${width}-${screen.name}.png`) });
  } catch (e) {
    crashed.push(`check: ${String(e).slice(0, 300)}`);
  } finally {
    await page.close();
  }
  // 出るはずの物は、画面の字と入力欄だけで見る（読み上げの名前だけに在っても、画面には出ていない）
  const all = plain(`${seen.text}\n${seen.extra}`);
  if (/must be used within|Uncaught \w*Error/.test(seen.text)) crashed.push(seen.text.slice(0, 300));
  const missing = wanted.filter((n) => !all.includes(plain(n)));
  // 文は在るが見えていない（覆い・透明）
  missing.push(...seen.covered.filter((n) => !missing.includes(n)).map((n) => `${n}（隠れている）`));
  if (all.includes(plain(t('proplus.ui.loading')))) missing.push('(読み込み中のまま)');
  const opened = url ? new URL(url) : null;
  const at = opened ? normalizePath(opened.pathname) : '';
  // 道と、渡した引数の両方が残っている事（引数が落ちると、同じ画面の別の中身になる）
  const lostQuery = opened !== null && Object.entries(screen.query).some(([k, v]) => opened.searchParams.get(k) !== v);
  const expectedPath = screen.expectPath ?? pathname;
  const extraFields = shape === null ? {} : shapeFields({ screen, seen, shown, textOf, t });
  return {
    ...extraFields,
    lang, width, screen: screen.name, file: screen.file, at: Date.now(), build, tool, source, ms: Date.now() - started,
    crashed,
    notFound: NOT_FOUND_KEYS.map((k) => t(k)).filter((n) => all.includes(plain(n))),
    external: external.slice(before),
    missing,
    wrongPath: at !== expectedPath ? at : lostQuery && screen.expectPath === undefined ? `${at}${opened.search}` : null,
    rawKeys: findRawKeys(`${seen.text}\n${seen.extra}\n${seen.aria}`, dictKeys),
    overflow: seen.overflow,
    clipped: seen.clipped,
    hidden: seen.hidden,
    omitted: seen.omitted.map((o) => ({ ...o, name: USER_TEXTS.some((n) => o.text.includes(n)) })),
    timedOut,
    console: consoleErrors.slice(0, 10),
  };
}

/** `--shape` の行だけの見方：出てはいけない文とボタン・行き止まり・書き込める入力欄。全文と押せる物も残す（後で読む） */
function shapeFields({ screen, seen, shown, textOf, t }) {
  const everything = `${seen.text}\n${seen.extra}\n${seen.aria}`;
  const lower = plain(everything);
  const forbidden = screen.forbid.map(textOf).filter((n) => lower.includes(plain(n)));
  for (const word of AI_WORDS[shown] ?? []) {
    const hit = everything.split('\n').find((line) => (/^[A-Z]+$/.test(word) ? new RegExp(`(?<![A-Za-z])${word}(?![A-Za-z])`).test(line) : line.includes(word)));
    if (hit !== undefined) forbidden.push(`語「${word}」: ${hit.slice(0, 100)}`);
  }
  const banned = screen.forbidControls.map((key) => plain(t(key)));
  for (const c of seen.controls) {
    const names = [c.name.replace(/\s*›$/, ''), c.aria].map(plain);
    if (!c.disabled && names.some((n) => banned.includes(n))) forbidden.push(`押せる: ${c.name || c.aria}`);
  }
  // 書き込みが出来ない形（閲覧のみ・案内）の Pro+ の画面だけ、入力欄を見る（検索の欄は見るだけの機能）
  const locked = screen.forbidControls.includes('common.save') && screen.file !== 'search';
  return {
    shape, forbidden: [...new Set(forbidden)], deadEnd: !seen.controls.some((c) => !c.disabled),
    editableInputs: locked ? seen.editableInputs : [], controls: seen.controls, text: seen.text,
  };
}

/** 見本を localStorage に入れた context（言語×幅×見本×時計ごと） */
async function openContext(lang, width, seed, external, clock) {
  const context = await browser.newContext({ viewport: { width, height: 852 }, locale: BROWSER_LOCALES[lang], timezoneId: TIME_ZONE });
  // 後に足した route が先に効く：外への通信は止めて数え、見本を入れる空のページだけ自分で返す
  await context.route('**/*', (route) => {
    const u = route.request().url();
    if (!/^https?:/.test(u) || u.startsWith(`${BASE}/`)) return route.continue();
    external.push(u.slice(0, 120));
    return route.abort();
  });
  await context.route('**/__seed', (route) => route.fulfill({ contentType: 'text/html', body: '<html></html>' }));
  const first = await context.newPage();
  await first.goto(`${BASE}/__seed`);
  await first.evaluate((s) => { localStorage.clear(); for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v); }, seed.storage);
  await first.close();
  // 今の時刻だけを固定する（タイマーは動いたまま）
  if (clock) await context.clock.setFixedTime(fixedTime(today, clock));
  return context;
}

const require = createRequire(path.join(REPO, 'package.json'));
const { chromium } = require('playwright');
const startedAll = Date.now();
let slowest = 0;
let stopped = false;
const browser = await chromium.launch({ args: ['--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1'] });
try {
  for (const lang of args.langs) {
    for (const width of args.widths) {
      if (stopped) break;
      let context = null;
      let seeded = null;
      const external = [];
      for (const screen of screens) {
        // 1 回を `--limit-ms` の中で終える：次の 1 画面が収まらなさそうなら止める（残りは「未実施」）
        if (rows.length > 0 && Date.now() - startedAll + slowest > args.limitMs) { stopped = true; break; }
        // 見本の種類か時計が変わる時は context を作り直す（前の見本の localStorage と時計を残さない）
        const variant = screen.seed ?? 'full';
        const kind = `${screen.freshProPlus ? `${variant}+fresh` : variant}@${screen.clock ?? ''}`;
        if (kind !== seeded) {
          await context?.close();
          const seed = buildSeed(today, variant);
          if (screen.freshProPlus) delete seed.storage['travelrate:proplus_v2'];
          context = await openContext(lang, width, seed, external, screen.clock);
          seeded = kind;
        }
        const row = await look(context, lang, width, screen, external);
        slowest = Math.max(slowest, row.ms);
        rows.push(row);
        save();
        const problems = problemsOf(row);
        const mark = problems.length > 0 ? 'NG  ' : reviewOf(row).length > 0 ? '??  ' : 'ok  ';
        console.log(`${mark}${lang} ${width} ${screen.name} ${row.ms}ms ${problems.join(',')}`);
      }
      await context?.close();
    }
  }
} finally {
  await browser.close();
  server.close();
  save();
}

const summary = summarize(rows, { langs: args.langs, widths: args.widths, screens: screens.map((s) => s.name) });
console.log(`\n${reportLines(summary).join('\n')}`);
if (stopped) console.log(`時間の上限で止めた。残り: ${summary.notRun.map((n) => `${n.lang}/${n.width}/${n.screen}`).join(' ')}`);
console.log(`Web では開かない画面（合格に数えない）: ${UNSUPPORTED.map((u) => u.file).join(', ')}`);
console.log(`結果: ${resultFile}`);
process.exit(exitCodeOf(summary));
