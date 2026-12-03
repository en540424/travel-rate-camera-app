// 文字の収まりの検査（見出し・ラベル・注記の はみ出し・省略（…）・行数・豆腐＝描けない文字）。
// 合成した HTML を Playwright で開き、`data-sa` を付けた文の要素を測って機械的に判定する。
//
// 判定は純粋関数（`judgeElement`・`resolveLimits`・`isTofu`・`textProblemLines`）に分け、ブラウザ側には関数の本文をそのまま渡す
// （そのため、ブラウザへ渡す関数は外の変数を使わない）。
//
// 長い言語で収まらない時の扱い（設定 i18n.layoutCheck.shrink）：
//   文字を `step` ずつ `minScale` まで小さくして収まるか試し、収まればその大きさで描く（記録に倍率を残す）。
//   下限まで小さくしても収まらなければ「訳を短くする」問題にする。勝手に文を切らない・省略（…）にしない。
//
// 限界：測るのは Chromium で描いた結果で、実行する PC のフォントで変わる（フォントの無い文字は豆腐として拾う）。
// 豆腐は「描いた形が、存在しない文字（未割当の符号位置）の形と同じ」か「何も描かれない」ことで見分ける（フォントの内部は読まない）。

/** 既定の検査の設定（profile の i18n.layoutCheck が無い時）。値は日本語の今の出力が収まる範囲に合わせてある。 */
export const DEFAULT_LAYOUT_CHECK = {
  maxLines: { label: 1, title: 4, headline: 4, sub: 4, note: 1, brand: 1, badge: 1, point: 2, chipPoint: 1, step: 2 },
  shrink: { title: { minScale: 0.8, step: 0.05 }, headline: { minScale: 0.8, step: 0.05 }, sub: { minScale: 0.85, step: 0.05 } },
  overflowTolerancePx: 1.5,
  maxBottomRatio: {},
  tofu: true,
};

const num = (v, d) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

/**
 * 言語・配置ごとの上限を決める（純粋関数）。優先順：locales.<言語> → layouts.<配置> → 全体 → 既定。
 * 返す値：{ [kind]: { maxLines, minScale|null, step, maxBottomRatio|null } } と { tolerancePx, tofu }
 */
export function resolveLimits(config, locale, layout) {
  const base = { ...DEFAULT_LAYOUT_CHECK, ...(config ?? {}) };
  const layers = [base, base.layouts?.[layout], base.locales?.[locale], base.localeLayouts?.[`${locale}|${layout}`]].filter(Boolean);
  const merged = { maxLines: {}, shrink: {}, maxBottomRatio: {} };
  for (const l of layers) {
    Object.assign(merged.maxLines, l.maxLines ?? {});
    for (const [k, v] of Object.entries(l.shrink ?? {})) merged.shrink[k] = v === null ? null : { ...(merged.shrink[k] ?? {}), ...v };
    Object.assign(merged.maxBottomRatio, l.maxBottomRatio ?? {});
  }
  const kinds = new Set([...Object.keys(merged.maxLines), ...Object.keys(merged.shrink), ...Object.keys(merged.maxBottomRatio)]);
  const per = {};
  for (const k of kinds) {
    const s = merged.shrink[k];
    per[k] = {
      maxLines: num(merged.maxLines[k], null),
      minScale: s ? num(s.minScale, 1) : null,
      step: s ? num(s.step, 0.05) : null,
      maxBottomRatio: num(merged.maxBottomRatio[k], null),
    };
  }
  return { per, tolerancePx: num(base.overflowTolerancePx, 1.5), tofu: base.tofu !== false };
}

/**
 * 1つの要素の測定値から違反の一覧を返す（純粋関数。ブラウザの中でも使うため外の変数に触れない）。
 * m: { kind, lines, scrollOverflowPx, parentOverflowPx, outsidePx, bottomRatio, truncated, tofu:[文字], blank:[文字] }
 * lim: { maxLines, maxBottomRatio }。tol: 許す誤差（px）。
 * 返す：[{ type, amount, detail }]。type は 'overflow'（枠からはみ出し）・'lines'（行数超過）・'ellipsis'（省略）・'bottom'（文が下へ伸びすぎ）・'tofu'（描けない文字）
 */
export function judgeElement(m, lim, tol) {
  const v = [];
  const over = Math.max(m.scrollOverflowPx ?? 0, m.parentOverflowPx ?? 0, m.outsidePx ?? 0);
  if (over > tol) v.push({ type: 'overflow', amount: Math.round(over * 10) / 10, detail: `枠から ${Math.round(over)}px はみ出している` });
  if (lim && lim.maxLines != null && m.lines > lim.maxLines) v.push({ type: 'lines', amount: m.lines - lim.maxLines, detail: `${m.lines} 行（上限 ${lim.maxLines} 行）` });
  if (m.truncated) v.push({ type: 'ellipsis', amount: 1, detail: '省略（…）または行数の切り詰めで文が切れている' });
  if (lim && lim.maxBottomRatio != null && m.bottomRatio > lim.maxBottomRatio) v.push({ type: 'bottom', amount: Math.round((m.bottomRatio - lim.maxBottomRatio) * 1000) / 10, detail: `文の下端が画像の ${Math.round(m.bottomRatio * 1000) / 10}%（上限 ${Math.round(lim.maxBottomRatio * 1000) / 10}%）` });
  if (m.tofu?.length) v.push({ type: 'tofu', amount: m.tofu.length, detail: `描けない文字（豆腐）：${m.tofu.join(' ')}` });
  if (m.blank?.length) v.push({ type: 'tofu', amount: m.blank.length, detail: `何も描かれない文字：${m.blank.join(' ')}` });
  return v;
}

/** 文字の形の指紋が、存在しない文字の形のどれかと同じか（豆腐）。 */
export function isTofu(fingerprint, referenceFingerprints) {
  return referenceFingerprints.some((r) => r === fingerprint);
}

/** 訳の文に、元の文（ja）に無い省略記号（…・...）が付いていないか。AI の訳が文を切って終えていないかの見張り。 */
export function literalEllipsis(text, sourceText = '') {
  const has = (s) => /…|\.\.\.|。。。/.test(s);
  return has(String(text ?? '')) && !has(String(sourceText ?? ''));
}

/** 問題を1行の文にする（一覧・コンソール用）。 */
export function textProblemLines(problems) {
  return problems.map((p) => `${p.locale} / ${p.target} / ${p.id}：${p.kind}「${String(p.text).replace(/\s+/g, ' ').slice(0, 40)}」 ${p.detail}${p.scale && p.scale < 1 ? `（倍率 ${p.scale}）` : ''}${p.needsShorter ? '→ 訳を短くする（文字を下限まで小さくしても収まらない）' : ''}`);
}

/**
 * ブラウザの中で動く本体。`page.evaluate` へ関数の本文として渡すため、外の変数に触れない。
 * args: { width, height, per, tolerancePx, tofu, judgeSrc, fingerprintRefs }
 */
function inPage(args) {
  const judge = (0, eval)(`(${args.judgeSrc})`);
  const W = args.width;
  const H = args.height;
  const tol = args.tolerancePx;
  const els = [...document.querySelectorAll('[data-sa]')];

  const lineCount = (el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const rects = [...range.getClientRects()].filter((r) => r.width > 0.5 && r.height > 0.5).sort((a, b) => a.top - b.top);
    const lines = [];
    for (const r of rects) {
      const last = lines[lines.length - 1];
      if (last && Math.abs(r.top - last.top) < Math.min(r.height, last.height) * 0.5) { last.left = Math.min(last.left, r.left); last.right = Math.max(last.right, r.right); last.bottom = Math.max(last.bottom, r.bottom); }
      else lines.push({ top: r.top, bottom: r.bottom, left: r.left, right: r.right, height: r.height });
    }
    const union = lines.length ? { left: Math.min(...lines.map((l) => l.left)), right: Math.max(...lines.map((l) => l.right)), top: lines[0].top, bottom: Math.max(...lines.map((l) => l.bottom)) } : null;
    return { n: lines.length, union };
  };

  const measure = (el) => {
    const cs = getComputedStyle(el);
    const { n, union } = lineCount(el);
    const parent = el.parentElement.getBoundingClientRect();
    const scrollOverflowPx = Math.max(0, el.scrollWidth - el.clientWidth);
    let parentOverflowPx = 0;
    let outsidePx = 0;
    if (union) {
      parentOverflowPx = Math.max(0, parent.left - union.left, union.right - parent.right);
      outsidePx = Math.max(0, -union.left, union.right - W, -union.top, union.bottom - H);
    }
    const clamp = cs.webkitLineClamp && cs.webkitLineClamp !== 'none';
    const ellipsisCss = cs.textOverflow === 'ellipsis';
    const truncated = (clamp || ellipsisCss) && (el.scrollWidth > el.clientWidth + tol || el.scrollHeight > el.clientHeight + tol);
    return { lines: n, scrollOverflowPx, parentOverflowPx, outsidePx, bottomRatio: union ? union.bottom / H : 0, truncated, fontPx: parseFloat(cs.fontSize) };
  };

  // 豆腐：要素の書体で、その文字を描いた形が、存在しない文字（未割当の符号位置）の形と同じ・または何も描かれないもの
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const fingerprint = (ch, font) => {
    ctx.clearRect(0, 0, 64, 64);
    ctx.font = font;
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#000';
    ctx.fillText(ch, 8, 46);
    const d = ctx.getImageData(0, 0, 64, 64).data;
    let s = '';
    let ink = 0;
    for (let y = 0; y < 64; y += 2) for (let x = 0; x < 64; x += 2) { const a = d[(y * 64 + x) * 4 + 3]; ink += a; s += a > 128 ? '1' : a > 16 ? '2' : '0'; }
    return { fp: s, ink };
  };
  const tofuOf = (el) => {
    const cs = getComputedStyle(el);
    const font = `${cs.fontStyle} ${cs.fontWeight} 40px ${cs.fontFamily}`;
    const refs = args.fingerprintRefs.map((cp) => fingerprint(String.fromCodePoint(cp), font).fp);
    const text = el.textContent.normalize('NFC');
    const seen = new Set();
    const tofu = [];
    const blank = [];
    for (const ch of text) {
      if (seen.has(ch)) continue;
      seen.add(ch);
      if (/[\p{Z}\p{Cc}\p{Cf}]/u.test(ch)) continue; // 空白・制御・書式（描かないのが正しい）
      const { fp, ink } = fingerprint(ch, font);
      if (refs.includes(fp)) tofu.push(ch);
      else if (ink === 0) blank.push(ch);
    }
    return { tofu, blank };
  };

  const report = [];
  for (const el of els) {
    const kind = el.getAttribute('data-sa');
    const lim = args.per[kind] ?? {};
    const base = parseFloat(getComputedStyle(el).fontSize);
    let scale = 1;
    let m = measure(el);
    let v = judge({ ...m, tofu: [], blank: [] }, lim, tol);
    if (v.length && lim.minScale != null && lim.minScale < 1) {
      const step = lim.step ?? 0.05;
      for (let s = 1 - step; s >= lim.minScale - 1e-9; s -= step) {
        scale = Math.round(s * 100) / 100;
        el.style.fontSize = `${base * scale}px`;
        m = measure(el);
        v = judge({ ...m, tofu: [], blank: [] }, lim, tol);
        if (!v.length) break;
      }
    }
    report.push({ el, kind, scale, base, m, v, lim });
  }
  // 小さくした後で、他の要素の位置が動くので、全部を測り直して最終の値にする
  const out = [];
  for (const r of report) {
    const m = measure(r.el);
    const t = args.tofu ? tofuOf(r.el) : { tofu: [], blank: [] };
    const violations = judge({ ...m, ...t }, r.lim, tol);
    const shrinkable = r.lim.minScale != null && r.lim.minScale < 1;
    out.push({
      kind: r.kind, text: r.el.innerText, scale: r.scale, fontPx: Math.round(m.fontPx * 100) / 100, lines: m.lines,
      violations, needsShorter: shrinkable && violations.some((x) => x.type !== 'tofu') && r.scale <= r.lim.minScale + 1e-9,
    });
  }
  return out;
}

/** 描けない文字の見本に使う、存在しない文字（未割当・私用面）。描いた形を比べる相手。 */
export const TOFU_REFERENCE_CODEPOINTS = [0x10fffd, 0x0378];

/**
 * 開いているページの文の要素を測り、必要なら文字を小さくして収め、結果を返す。
 * 返す：{ items:[{ kind, text, scale, fontPx, lines, violations, needsShorter }], problems:[...（context なし）] }
 */
export async function fitAndCheckText(page, { width, height, limits }) {
  const items = await page.evaluate(inPage, {
    width, height, per: limits.per, tolerancePx: limits.tolerancePx, tofu: limits.tofu,
    judgeSrc: judgeElement.toString(), fingerprintRefs: TOFU_REFERENCE_CODEPOINTS,
  });
  const problems = [];
  for (const it of items) {
    for (const x of it.violations) problems.push({ kind: it.kind, text: it.text, type: x.type, detail: x.detail, amount: x.amount, scale: it.scale, needsShorter: it.needsShorter && x.type !== 'tofu' });
  }
  return { items, problems };
}
