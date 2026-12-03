// 掲載素材の多言語化（言語の登録・文の辞書・書体・文字数の上限）。アプリに依存しない共通部分で、判定は純粋関数。
//
// 設定（profile.json の i18n）の形：
//   sourceLocale   文の正本の言語（ja）。profile.json の中に直接書く（shots[].caption.ja など）
//   supported      登録する言語（アプリの APP_LANGUAGES と同じコード。アプリ側との一致は apps/<app>/ のテストが確かめる）
//   copyDir        正本以外の言語の文の辞書の置き場（設定ファイルからの相対）。<言語>.json を1言語1ファイルで持つ
//   asc            App Store Connect の掲載言語のコードとの対応表（Apple の公式の一覧で確認できたかを status に残す）
//   fonts / wrap   言語ごとの font-family の並び（OS に入っているフォントだけ）・改行の規則（CSS）
//   charLimits     文字数の上限（言語ごとに上書きできる）
//   layoutCheck    はみ出し・行数・豆腐の検査の設定と、長い言語で文字を小さくする下限（textfit.mjs）
//   forbiddenClaims  文に入れない宣伝の言い回し（順位・No.1・保証など）の正規表現
//
// 文の辞書 <言語>.json の形：
//   { locale, review:{translation,nativeReview,...}, appName, disclaimer,
//     capture:{ waitForText:{ <画面ID>: 文字 } },
//     shots:{ <shot ID>:{ label?, title, sub? } },
//     ads:{ <ad ID>:{ headline, sub?, badge?, points?:[文字], steps?:[文字] } } }
//   正本（ja）が持つ項目は全ての言語が持つ（欠けた言語・項目は検査で失敗）。辞書に正本の言語は書かない。
import fs from 'node:fs';
import path from 'node:path';

import { DEFAULT_FONT_STACK, DEFAULT_TEXT_WRAP } from './templates.mjs';
import { literalEllipsis } from './textfit.mjs';

const LOCALE_CODE = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;
const FONT_SAFE = /^[A-Za-z0-9 ,"'._\-]+$/;
const CSS_SAFE = /^[a-z0-9;:\-\s]+$/;

/** 作る言語の選び方。spec が無ければ設定の locales（既定の言語）、'all' なら登録した全ての言語、'a,b' なら指定した言語。 */
export function selectLocales(profile, spec) {
  const allowed = allowedLocales(profile);
  if (spec === undefined || spec === null || spec === false) return profile.locales;
  if (spec === true) throw new Error('--locale には言語（例 ja,de）か all を指定する');
  const list = spec === 'all' ? allowed : String(spec).split(',').map((s) => s.trim()).filter(Boolean);
  if (!list.length) throw new Error('--locale が空です');
  for (const l of list) if (!allowed.includes(l)) throw new Error(`言語 ${l} は登録に無い（${allowed.join(', ')}）`);
  return [...new Set(list)];
}

/** 設定で使える言語（既定の locales と、i18n.supported の和）。 */
export function allowedLocales(profile) {
  return [...new Set([...(profile.locales ?? []), ...(profile.i18n?.supported ?? [])])];
}

/** 言語ごとの書体と改行の規則。設定が無い言語は今までの日本語向けの値のまま。 */
export function typographyFor(profile, locale) {
  const fonts = profile.i18n?.fonts ?? {};
  const wrap = profile.i18n?.wrap ?? {};
  return { fontFamily: fonts[locale] ?? fonts.default ?? DEFAULT_FONT_STACK, textWrap: wrap[locale] ?? wrap.default ?? DEFAULT_TEXT_WRAP };
}

/** 文字数の上限（言語ごとの上書きがあればそれ、無ければ default、設定も無ければ fallback）。 */
export function charLimit(profile, name, locale, fallback) {
  const c = profile.i18n?.charLimits?.[name];
  return c?.perLocale?.[locale] ?? c?.default ?? fallback;
}

/** アプリの掲載言語（ASC）のコード。対応表に無い言語は null。 */
export function ascCodesFor(profile, locale) {
  return profile.i18n?.asc?.map?.[locale]?.codes ?? null;
}

// ---- 文の辞書の読み込みと統合 -------------------------------------------------------------------

/** 辞書の置き場から、正本以外の言語の辞書を読む（無い言語は null）。 */
export function loadCopies(profile, dir, readFile = fs.readFileSync, exists = fs.existsSync) {
  const i = profile.i18n;
  const copies = {};
  if (!i?.copyDir) return copies;
  for (const loc of i.supported ?? []) {
    if (loc === (i.sourceLocale ?? 'ja')) continue;
    const file = path.join(dir, i.copyDir, `${loc}.json`);
    copies[loc] = exists(file) ? JSON.parse(readFile(file, 'utf8')) : null;
  }
  return copies;
}

const COPY_KEYS = ['$comment', 'locale', 'review', 'appName', 'disclaimer', 'capture', 'shots', 'ads'];

/**
 * 辞書を設定へ統合する（純粋関数）。設定の中の言語ごとの文（caption.<言語> など）へ置くので、
 * 合成・検査は今までと同じ場所を読む。返す：{ profile, errors }。errors は辞書の形の不備（読み込みを止める）。
 */
export function mergeCopy(p, copies) {
  const i = p.i18n;
  const errors = [];
  if (!i?.copyDir) return { profile: p, errors };
  const src = i.sourceLocale ?? 'ja';
  const out = structuredClone(p);
  const shotById = new Map((out.shots ?? []).map((s) => [s.id, s]));
  const adById = new Map((out.ads ?? []).map((a) => [a.id, a]));
  const screenById = new Map((out.capture?.screens ?? []).map((s) => [s.id, s]));
  for (const loc of i.supported ?? []) {
    if (loc === src) continue;
    const c = copies[loc];
    const at = (m) => errors.push(`${loc}.json: ${m}`);
    if (!c) { at('文の辞書が無い（言語を登録したら辞書も置く）'); continue; }
    for (const k of Object.keys(c)) if (!COPY_KEYS.includes(k)) at(`未知の項目 ${k}`);
    if (c.locale !== loc) at(`locale は ${loc}`);
    if (typeof c.appName !== 'string' || !c.appName) at('appName が無い');
    else { out.app.name = { ...out.app.name, [loc]: c.appName }; }
    if (typeof c.disclaimer === 'string' && c.disclaimer) out.disclaimer = { ...out.disclaimer, [loc]: c.disclaimer };
    else at('disclaimer が無い');
    for (const [id, cap] of Object.entries(c.shots ?? {})) {
      const shot = shotById.get(id);
      if (!shot) { at(`shots.${id} は設定に無い shot`); continue; }
      for (const k of Object.keys(cap)) if (!['label', 'title', 'sub'].includes(k)) at(`shots.${id}.${k} は未知の項目`);
      shot.caption = { ...shot.caption, [loc]: { ...cap } };
    }
    for (const [id, a] of Object.entries(c.ads ?? {})) {
      const ad = adById.get(id);
      if (!ad) { at(`ads.${id} は設定に無い広告`); continue; }
      for (const k of Object.keys(a)) if (!['headline', 'sub', 'badge', 'points', 'steps'].includes(k)) at(`ads.${id}.${k} は未知の項目`);
      ad.headline = { ...ad.headline, [loc]: a.headline };
      if (a.sub !== undefined) ad.sub = { ...ad.sub, [loc]: a.sub };
      if (a.badge !== undefined) ad.badge = { ...ad.badge, [loc]: a.badge };
      for (const [list, key] of [['points', 'points'], ['steps', 'steps']]) {
        if (a[list] === undefined) continue;
        const target = ad[key] ?? [];
        if (!Array.isArray(a[list]) || a[list].length !== target.length) { at(`ads.${id}.${list} は正本と同じ ${target.length} 件の配列`); continue; }
        target.forEach((entry, n) => { entry.text = { ...entry.text, [loc]: a[list][n] }; });
      }
    }
    for (const [id, text] of Object.entries(c.capture?.waitForText ?? {})) {
      const sc = screenById.get(id);
      if (!sc) { at(`capture.waitForText.${id} は設定に無い画面`); continue; }
      const base = typeof sc.waitForText === 'string' ? { [src]: sc.waitForText } : { ...(sc.waitForText ?? {}) };
      sc.waitForText = { ...base, [loc]: text };
    }
  }
  return { profile: out, errors };
}

// ---- 検査 ---------------------------------------------------------------------------------------

/** 文の辞書の中の全ての文を (言語, 場所, 文) の一覧にする。 */
export function allTexts(p, locale) {
  const out = [];
  const push = (where, text) => { if (typeof text === 'string') out.push({ where, text }); };
  push('app.name', p.app?.name?.[locale]);
  push('disclaimer', p.disclaimer?.[locale]);
  for (const s of p.shots ?? []) for (const k of ['label', 'title', 'sub']) push(`shots.${s.id}.${k}`, s.caption?.[locale]?.[k]);
  for (const a of p.ads ?? []) {
    push(`ads.${a.id}.headline`, a.headline?.[locale]);
    push(`ads.${a.id}.sub`, a.sub?.[locale]);
    push(`ads.${a.id}.badge`, a.badge?.[locale]);
    (a.points ?? []).forEach((pt, n) => push(`ads.${a.id}.points[${n}]`, pt.text?.[locale]));
    (a.steps ?? []).forEach((st, n) => push(`ads.${a.id}.steps[${n}]`, st.text?.[locale]));
  }
  return out;
}

/** 言語の登録・対応表・書体・文の辞書がそろっているか（統合した後の設定を検査する）。問題の一覧を返す（空なら合格）。 */
export function validateI18n(p) {
  const i = p.i18n;
  if (!i) return [];
  const errors = [];
  const need = (c, m) => { if (!c) errors.push(`i18n: ${m}`); };
  const src = i.sourceLocale ?? 'ja';
  const supported = i.supported;
  need(Array.isArray(supported) && supported.length > 0 && new Set(supported).size === supported.length, 'supported は重複の無い言語コードの配列');
  if (!Array.isArray(supported)) return errors;
  for (const l of supported) need(LOCALE_CODE.test(l), `言語コード ${l} の形が違う`);
  need(supported.includes(src), `supported に正本の言語 ${src} が無い`);
  for (const l of p.locales ?? []) need(supported.includes(l), `locales の ${l} が supported に無い`);
  for (const l of i.defaultLocales ?? []) need(supported.includes(l), `defaultLocales の ${l} が supported に無い`);

  // App Store Connect の掲載言語との対応表
  const map = i.asc?.map ?? {};
  need(typeof i.asc?.status === 'string' && i.asc.status.length > 0, 'asc.status（Apple の一覧で確認できた範囲・未確認の点）を書く');
  for (const l of supported) {
    const e = map[l];
    need(e && Array.isArray(e.codes) && e.codes.length > 0 && e.codes.every((c) => typeof c === 'string' && LOCALE_CODE.test(c)), `asc.map.${l}.codes は ASC の言語コードの配列`);
    need(typeof e?.appleName === 'string' && e.appleName.length > 0, `asc.map.${l}.appleName（Apple の一覧での言語名）が無い`);
  }
  for (const l of Object.keys(map)) need(supported.includes(l), `asc.map.${l} は supported に無い`);
  const ascAll = Object.values(map).flatMap((e) => e.codes ?? []);
  need(new Set(ascAll).size === ascAll.length, 'asc.map の ASC のコードが言語をまたいで重複している');

  // 書体・改行（OS に入っているフォントの並び。外部のフォントを取りに行かない・値は CSS に入るので文字を絞る）
  for (const l of supported) {
    const f = i.fonts?.[l] ?? i.fonts?.default;
    need(typeof f === 'string' && FONT_SAFE.test(f) && /sans-serif\s*$/.test(f), `fonts.${l}（または fonts.default）は font-family の並びで、末尾が sans-serif`);
    need(typeof (p.localeTags?.[l]) === 'string' && LOCALE_CODE.test(p.localeTags[l]), `localeTags.${l}（<html lang>・撮影の言語）が無い`);
  }
  for (const [k, v] of Object.entries(i.fonts ?? {}).filter(([k]) => !k.startsWith('$'))) {
    need(k === 'default' || supported.includes(k), `fonts.${k} は supported に無い`);
    need(typeof v === 'string' && FONT_SAFE.test(v), `fonts.${k} に使えない文字がある`);
  }
  for (const [k, v] of Object.entries(i.wrap ?? {}).filter(([k]) => !k.startsWith('$'))) need(typeof v === 'string' && CSS_SAFE.test(v), `wrap.${k} は CSS の宣言だけ（英小文字・数字・; : -）`);

  // 文の辞書がそろっている（正本が持つ項目は全ての言語が持つ）
  const forbidden = (i.forbiddenClaims ?? []).map((s) => new RegExp(s, 'iu'));
  const discMax = (l) => charLimit(p, 'disclaimer', l, 40);
  const stepMax = (l) => charLimit(p, 'stepText', l, 20);
  for (const l of supported) {
    if (l === src) continue;
    const at = (m) => errors.push(`i18n(${l}): ${m}`);
    need(typeof p.app?.name?.[l] === 'string' && p.app.name[l].length > 0, `${l}: app.name が無い`);
    const d = p.disclaimer?.[l];
    if (typeof d !== 'string' || !d) at('disclaimer が無い');
    else if ([...d].length > discMax(l)) at(`disclaimer は ${discMax(l)} 文字以内（今 ${[...d].length}）`);
    for (const s of p.shots ?? []) {
      const ja = s.caption?.[src] ?? {};
      const c = s.caption?.[l];
      if (!c) { at(`shot ${s.id}: caption が無い`); continue; }
      if (typeof c.title !== 'string' || !c.title) at(`shot ${s.id}: title が無い`);
      for (const k of ['label', 'sub']) {
        if (ja[k] !== undefined && (typeof c[k] !== 'string' || !c[k])) at(`shot ${s.id}: ${k} が無い（正本にある項目）`);
        if (ja[k] === undefined && c[k] !== undefined) at(`shot ${s.id}: ${k} は正本に無い項目`);
      }
    }
    for (const a of p.ads ?? []) {
      if (typeof a.headline?.[l] !== 'string' || !a.headline[l]) at(`ad ${a.id}: headline が無い`);
      for (const k of ['sub', 'badge']) {
        if (a[k]?.[src] !== undefined && (typeof a[k]?.[l] !== 'string' || !a[k][l])) at(`ad ${a.id}: ${k} が無い（正本にある項目）`);
        if (a[k]?.[src] === undefined && a[k]?.[l] !== undefined) at(`ad ${a.id}: ${k} は正本に無い項目`);
      }
      (a.points ?? []).forEach((pt, n) => { if (typeof pt.text?.[l] !== 'string' || !pt.text[l]) at(`ad ${a.id}: points[${n}] が無い`); });
      (a.steps ?? []).forEach((st, n) => {
        const t = st.text?.[l];
        if (typeof t !== 'string' || !t) at(`ad ${a.id}: steps[${n}] が無い`);
        else if ([...t].length > stepMax(l)) at(`ad ${a.id}: steps[${n}] は ${stepMax(l)} 文字以内（今 ${[...t].length}）`);
      });
    }
    for (const s of p.capture?.screens ?? []) {
      if (s.waitForText !== undefined && !(typeof s.waitForText === 'object' && typeof s.waitForText[l] === 'string' && s.waitForText[l])) at(`screen ${s.id}: waitForText.${l}（Web 版の撮影で、その言語の画面の文字を待つ）が無い`);
    }
  }
  // 全ての言語（正本も）：省略記号・宣伝の言い回し
  for (const l of supported) {
    for (const { where, text } of allTexts(p, l)) {
      const ja = allTexts(p, src).find((x) => x.where === where)?.text ?? '';
      if (l !== src && literalEllipsis(text, ja)) errors.push(`i18n(${l}): ${where} に正本に無い省略記号（…）がある（文を切って終えない）`);
      for (const re of forbidden) if (re.test(text)) errors.push(`i18n(${l}): ${where} に使えない宣伝の言い回し（${re.source}）：「${text.slice(0, 30)}」`);
      if (/[\ufeff\u200b-\u200d\u2060]/.test(text)) errors.push(`i18n(${l}): ${where} に見えない文字（ゼロ幅など）がある`);
    }
  }
  const lc = i.layoutCheck;
  if (lc !== undefined) {
    need(lc && typeof lc === 'object', 'layoutCheck はオブジェクト');
    for (const [k, v] of Object.entries(lc?.maxLines ?? {})) need(Number.isInteger(v) && v >= 1 && v <= 12, `layoutCheck.maxLines.${k} は 1〜12 の整数`);
    for (const [k, v] of Object.entries(lc?.shrink ?? {})) if (v) need(v.minScale > 0 && v.minScale <= 1 && (v.step ?? 0.05) > 0 && (v.step ?? 0.05) <= 0.5, `layoutCheck.shrink.${k} は minScale（0〜1）と step（0〜0.5）`);
  }
  return errors;
}

/** 文の辞書の審査の状態（AI の訳・母語話者の確認）の一覧。manifest と README の根拠。 */
export function reviewStatus(copies) {
  return Object.entries(copies).map(([locale, c]) => ({ locale, translation: c?.review?.translation ?? null, nativeReview: c?.review?.nativeReview ?? null }));
}
