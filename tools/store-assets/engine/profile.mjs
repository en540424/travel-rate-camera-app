// アプリ設定（profile.json）の読み込みと検証。アプリ固有の値はすべて設定側に置き、エンジンには書かない。
// 設定の形はREADME「アプリ設定」を参照。
import fs from 'node:fs';
import path from 'node:path';

import { checkClaims, SOURCES } from './provenance.mjs';
import { TARGETS } from './specs.mjs';
import { AD_LAYOUTS, STORE_LAYOUTS, TONES } from './templates.mjs';
import { checkExpectText, checkStepValue, INTERACT_COMMANDS } from './drivers/interact.mjs';
import { charLimit, loadCopies, mergeCopy, validateI18n } from './i18n.mjs';

const FEATURE_STATUSES = ['released', 'flagged', 'planned'];
// ブランドの色は <style> へそのまま入るので、色の書き方だけを受ける（独立検収 S4）
const COLOR = /^(#[0-9A-Fa-f]{3,8}|rgba?\(\s*[\d.]+\s*,\s*[\d.]+\s*,\s*[\d.]+\s*(,\s*[\d.]+\s*)?\))$/;

function validRect(r) {
  return Array.isArray(r) && r.length === 4 && r.every((v) => typeof v === 'number' && v >= 0 && v <= 1)
    && r[2] > 0 && r[3] > 0 && r[0] + r[2] <= 1 + 1e-9 && r[1] + r[3] <= 1 + 1e-9;
}

/** 画面の操作（interact）の形。操作の道具に渡す命令は許可した名前だけ。 */
export function validateInteract(it) {
  const errors = [];
  if (!it || typeof it !== 'object') return ['interact がオブジェクトでない'];
  if (it.driver !== 'maestro') errors.push('interact.driver は maestro');
  if (!Array.isArray(it.steps) || it.steps.length === 0) errors.push('interact.steps が空');
  for (const [i, st] of (Array.isArray(it.steps) ? it.steps : []).entries()) {
    const keys = st && typeof st === 'object' ? Object.keys(st) : [];
    if (keys.length !== 1 || !INTERACT_COMMANDS.includes(keys[0])) { errors.push(`interact.steps[${i}] は ${INTERACT_COMMANDS.join('|')} のどれか1つ`); continue; }
    const bad = checkStepValue(keys[0], st[keys[0]]);
    if (bad) errors.push(`interact.steps[${i}]：${bad}`);
  }
  // 文字のまま書くと1文字ずつの確認になり、必ず通ってしまう（独立検収 S4）。配列だけを受ける
  for (const k of ['expectVisible', 'expectNotVisible']) {
    if (it[k] !== undefined && !Array.isArray(it[k])) errors.push(`interact.${k} は文字の配列`);
  }
  const arr = (x) => (Array.isArray(x) ? x : []);
  if (!arr(it.expectVisible).length) errors.push('interact.expectVisible が空（操作の結果を確かめずに撮らない）');
  for (const x of [...arr(it.expectVisible), ...arr(it.expectNotVisible)]) {
    const bad = checkExpectText(x);
    if (bad) { errors.push(`interact.expect*：${bad}`); break; }
  }
  if (it.timeoutSeconds !== undefined && !(Number.isInteger(it.timeoutSeconds) && it.timeoutSeconds > 0 && it.timeoutSeconds <= 900)) errors.push('interact.timeoutSeconds は1〜900の整数');
  return errors;
}

/** 設定の不備を一覧で返す（空なら合格）。読み込み前の純粋な検証。 */
export function validateProfile(p) {
  const errors = [];
  const need = (cond, msg) => { if (!cond) errors.push(msg); };
  need(p && typeof p === 'object', '設定がオブジェクトでない');
  if (errors.length) return errors;

  need(typeof p.app?.id === 'string' && /^[a-z0-9-]+$/.test(p.app.id), 'app.id は英小文字・数字・ハイフン');
  need(Array.isArray(p.locales) && p.locales.length > 0, 'locales が空');
  need(p.brand && typeof p.brand.primary === 'string', 'brand.primary が無い');
  if (p.disclaimer !== undefined) {
    for (const loc of p.locales ?? []) need(typeof p.disclaimer?.[loc] === 'string' && p.disclaimer[loc].length > 0 && p.disclaimer[loc].length <= charLimit(p, 'disclaimer', loc, 40), `disclaimer.${loc} は${charLimit(p, 'disclaimer', loc, 40)}文字以内の文字`);
  }
  for (const [k, v] of Object.entries(p.brand ?? {})) {
    if (k === 'icon') need(typeof v === 'string' && /\.png$/i.test(v), 'brand.icon は PNG のパス');
    else need(typeof v === 'string' && COLOR.test(v), `brand.${k} は色（#RRGGBB・rgb()・rgba()）`);
  }

  const features = p.features ?? {};
  for (const [id, f] of Object.entries(features)) {
    need(FEATURE_STATUSES.includes(f?.status), `features.${id}.status は ${FEATURE_STATUSES.join('|')}`);
  }

  const screens = new Map((p.capture?.screens ?? []).map((s) => [s.id, s]));
  need(screens.size > 0, 'capture.screens が空');
  for (const s of screens.values()) {
    need(typeof s.route === 'string' || typeof s.deepLink === 'string' || typeof s.deepLinkWhenReleased === 'string', `screen ${s.id}: route か deepLink が必要`);
    // 公開前の機能の画面：機能がすべて released になるまで、実機・シミュレーターの撮影（ディープリンク）に入れない（本番の bundle にはその画面が無い）
    if (s.deepLinkWhenReleased !== undefined) {
      need(typeof s.deepLinkWhenReleased === 'string' && s.deepLink === undefined, `screen ${s.id}: deepLinkWhenReleased は deepLink と同時に書かない文字`);
      need(Array.isArray(s.requiresFeatures) && s.requiresFeatures.length > 0, `screen ${s.id}: deepLinkWhenReleased には requiresFeatures（公開を待つ機能）が要る`);
    }
    if (s.requiresFeatures !== undefined) need(Array.isArray(s.requiresFeatures) && s.requiresFeatures.every((f) => features[f]), `screen ${s.id}: requiresFeatures は登録済みの機能の配列`);
    if (s.web?.bundle !== undefined) need(typeof s.web.bundle === 'string' && p.capture?.web?.bundles?.[s.web.bundle], `screen ${s.id}: web.bundle ${s.web.bundle} は capture.web.bundles に無い`);
    if (s.interact !== undefined) for (const e of validateInteract(s.interact)) errors.push(`screen ${s.id}: ${e}`);
    // 撮った後の内容の確認（含むで照合）。操作の画面は interact の中で確かめるので、ここには書かない
    for (const k of ['expectVisible', 'expectNotVisible']) {
      if (s[k] === undefined) continue;
      need(Array.isArray(s[k]) && s[k].length > 0 && s[k].every((x) => checkExpectText(x) === null), `screen ${s.id}: ${k} は文字の配列`);
      need(!s.interact, `screen ${s.id}: 操作の画面の確認は interact.${k} に書く`);
    }
  }

  for (const [name, b] of Object.entries(p.capture?.web?.bundles ?? {})) {
    need(/^[a-z0-9-]+$/.test(name), `capture.web.bundles.${name}: 名前は英小文字・数字・ハイフン`);
    need(Array.isArray(b?.replace) && b.replace.length > 0 && b.replace.every((r) => typeof r?.file === 'string' && !path.isAbsolute(r.file) && !r.file.includes('..') && typeof r.from === 'string' && r.from.length > 0 && typeof r.to === 'string'), `capture.web.bundles.${name}.replace は { file（アプリの repo 内の相対パス）, from, to } の配列`);
  }
  if (p.capture?.web?.languageBundle !== undefined) need(p.capture.web.bundles?.[p.capture.web.languageBundle], 'capture.web.languageBundle は capture.web.bundles のどれか');

  const shotIds = new Set();
  for (const shot of p.shots ?? []) {
    need(!shotIds.has(shot.id), `shot ${shot.id} が重複`);
    shotIds.add(shot.id);
    need(screens.has(shot.screen), `shot ${shot.id}: 未定義の screen ${shot.screen}`);
    if (shot.pendingRelease !== undefined) need(typeof shot.pendingRelease === 'boolean', `shot ${shot.id}: pendingRelease は true／false`);
    for (const e of checkClaims(shot.features, features, { pending: shot.pendingRelease === true })) errors.push(`shot ${shot.id}: ${e}`);
    for (const loc of p.locales) {
      need(typeof shot.caption?.[loc]?.title === 'string', `shot ${shot.id}: caption.${loc}.title が無い`);
    }
    if (shot.layout !== undefined) need(STORE_LAYOUTS.includes(shot.layout), `shot ${shot.id}: layout は ${STORE_LAYOUTS.join('|')}`);
    if (shot.tone !== undefined) need(TONES.includes(shot.tone), `shot ${shot.id}: tone は ${TONES.join('|')}`);
    if (shot.callout !== undefined) {
      const c = shot.callout;
      need(validRect(c?.rect), `shot ${shot.id}: callout.rect は [x,y,w,h]（0〜1・画面の内側）`);
      need(typeof c?.device === 'string' && c.device.length > 0, `shot ${shot.id}: callout.device（rect を測った端末。別の端末の撮影には重ねない）が無い`);
      if (c?.width !== undefined) need(typeof c.width === 'number' && c.width > 0, `shot ${shot.id}: callout.width は正の数`);
      if (c?.shiftY !== undefined) need(typeof c.shiftY === 'number' && Math.abs(c.shiftY) <= 0.5, `shot ${shot.id}: callout.shiftY は -0.5〜0.5`);
    }
    // 使ってよい撮影元を絞る（例：カメラの画面は実機だけ。シミュレーターには実カメラが無い）
    if (shot.sources !== undefined) need(Array.isArray(shot.sources) && shot.sources.length > 0 && shot.sources.every((s) => SOURCES[s]), `shot ${shot.id}: sources は ${Object.keys(SOURCES).join('|')} の配列`);
  }

  for (const ad of p.ads ?? []) {
    for (const e of checkClaims(ad.features, features)) errors.push(`ad ${ad.id}: ${e}`);
    for (const sid of ad.shots ?? []) need(shotIds.has(sid), `ad ${ad.id}: 未定義の shot ${sid}`);
    for (const t of ad.targets ?? []) need(TARGETS[t]?.kind === 'ad', `ad ${ad.id}: ${t} は広告の出力先でない`);
    for (const loc of p.locales) need(typeof ad.headline?.[loc] === 'string', `ad ${ad.id}: headline.${loc} が無い`);
    need(Array.isArray(ad.shots) && ad.shots.length > 0, `ad ${ad.id}: shots（優先順の候補）が空`);
    for (const [t, l] of Object.entries(ad.layout ?? {})) {
      need((ad.targets ?? []).includes(t), `ad ${ad.id}: layout の ${t} は targets に無い`);
      need(AD_LAYOUTS.includes(l), `ad ${ad.id}: layout.${t} は ${AD_LAYOUTS.join('|')}`);
    }
    for (const [t, v] of Object.entries(ad.tone ?? {})) {
      need(t === 'default' || (ad.targets ?? []).includes(t), `ad ${ad.id}: tone の ${t} は default か targets のどれか`);
      need(TONES.includes(v), `ad ${ad.id}: tone.${t} は ${TONES.join('|')}`);
    }
    if (ad.maxPhones !== undefined) need(Number.isInteger(ad.maxPhones) && ad.maxPhones >= 1 && ad.maxPhones <= 2, `ad ${ad.id}: maxPhones は 1〜2`);
    // 要点（箇条書き）も文言なので、それぞれ公開済みの機能を根拠に持ち、その根拠は広告の根拠に含まれる
    // 手順の流れ（layout: flow）：手順ごとに画面（shot）・切り出す範囲（rect・省略で全体）・文言。文言は公開済みの機能が根拠
    const usesFlow = Object.values(ad.layout ?? {}).includes('flow');
    if (usesFlow || ad.steps !== undefined) {
      need(usesFlow, `ad ${ad.id}: steps は layout が flow の時だけ`);
      need(Array.isArray(ad.steps) && ad.steps.length >= 2 && ad.steps.length <= 4, `ad ${ad.id}: steps は2〜4件`);
      for (const [i, st] of (Array.isArray(ad.steps) ? ad.steps : []).entries()) {
        need(shotIds.has(st?.shot), `ad ${ad.id}: steps[${i}] の shot ${st?.shot} が未定義`);
        if (st?.rect !== undefined) need(validRect(st.rect), `ad ${ad.id}: steps[${i}].rect は [x,y,w,h]（0〜1・画面の内側）`);
        for (const loc of p.locales) need(typeof st?.text?.[loc] === 'string' && st.text[loc].length > 0 && st.text[loc].length <= charLimit(p, 'stepText', loc, 20), `ad ${ad.id}: steps[${i}].text.${loc} は${charLimit(p, 'stepText', loc, 20)}文字以内`);
        for (const e of checkClaims(st?.features, features)) errors.push(`ad ${ad.id}: steps[${i}]: ${e}`);
        for (const f of st?.features ?? []) need((ad.features ?? []).includes(f), `ad ${ad.id}: steps[${i}] の根拠 ${f} が広告の features に無い`);
      }
    }
    for (const [i, pt] of (ad.points ?? []).entries()) {
      for (const e of checkClaims(pt.features, features)) errors.push(`ad ${ad.id}: points[${i}]: ${e}`);
      for (const f of pt.features ?? []) need((ad.features ?? []).includes(f), `ad ${ad.id}: points[${i}] の根拠 ${f} が広告の features に無い`);
      for (const loc of p.locales) need(typeof pt.text?.[loc] === 'string', `ad ${ad.id}: points[${i}].text.${loc} が無い`);
    }
  }

  for (const t of p.outputs?.store ?? []) need(TARGETS[t]?.kind === 'store', `outputs.store: ${t} はストアの出力先でない`);

  // 掲載の並び（ストア用の出力のうち、提出の候補として並べる順と理由）。画像は増やさず、出力の部分集合を指す
  const setIds = new Set();
  for (const set of p.storeSets ?? []) {
    need(typeof set?.id === 'string' && /^[a-z0-9-]+$/.test(set.id) && !setIds.has(set.id), `storeSets: id は英小文字・数字・ハイフン（重複なし）：${set?.id}`);
    setIds.add(set?.id);
    const entries = Array.isArray(set?.shots) ? set.shots : [];
    need(entries.length >= 1 && entries.length <= 10, `storeSet ${set?.id}: shots は1〜10件（Apple の1サイズの上限）`);
    const seen = new Set();
    for (const e of entries) {
      need(shotIds.has(e?.shot), `storeSet ${set?.id}: 未定義の shot ${e?.shot}`);
      need(!seen.has(e?.shot), `storeSet ${set?.id}: shot ${e?.shot} が重複`);
      seen.add(e?.shot);
      // 並びの理由は人が読む内部のメモ。多言語の設定では正本の言語（ja）だけを必須にし、他の言語は ja の理由を使う（pipeline.storeSetsFor）
      for (const loc of p.i18n ? [p.i18n.sourceLocale ?? 'ja'] : p.locales) need(typeof e?.reason?.[loc] === 'string' && e.reason[loc].length > 0, `storeSet ${set?.id}: ${e?.shot} の reason.${loc}（並びの理由）が無い`);
    }
  }
  return errors;
}

/**
 * 設定の継承（`$extends`）。同じフォルダの別の設定を読み、こちらに書いた最上位の項目だけを置き換える（深い併合はしない：
 * 例えば capture を書けば capture 全体が置き換わる）。見出し・広告を二重に持たずに、撮影のテストデータだけを変える用途。
 * 継承は1段だけ（継承元がさらに $extends を持つと拒否）。返す値は継承元の値と、継承元のファイル名（`$extendsFile`）。
 */
export function resolveExtends(raw, dir) {
  if (raw?.$extends === undefined) return raw;
  const rel = raw.$extends;
  if (typeof rel !== 'string' || !/^[A-Za-z0-9._-]+\.json$/.test(rel)) throw new Error('$extends は同じフォルダの設定ファイルの名前（例 profile.json）');
  const base = JSON.parse(fs.readFileSync(path.join(dir, rel), 'utf8'));
  if (base.$extends !== undefined) throw new Error('$extends は1段だけ（継承元がさらに継承している）');
  const { $extends: _drop, ...own } = raw;
  return { ...base, ...own, $extendsFile: rel };
}

/** 実機・シミュレーターで開ける画面（ディープリンクを持つ画面。公開前の機能の画面は、機能が released になってから入る）。 */
export function nativeScreens(profile) {
  const features = profile.features ?? {};
  return (profile.capture?.screens ?? []).flatMap((s) => {
    if (s.deepLink) return [s];
    if (s.deepLinkWhenReleased && (s.requiresFeatures ?? []).every((f) => features[f]?.status === 'released')) return [{ ...s, deepLink: s.deepLinkWhenReleased }];
    return [];
  });
}

/**
 * profile.json を読み、文の辞書を統合して検証し、返す。不備があれば例外。相対パスは設定ファイルの場所から解決する。
 * 設定の locales は既定で作る言語（正本の ja）。i18n.supported の言語の文は辞書（i18n.copyDir）から統合し、全ての言語がそろっていなければ止める。
 */
export function loadProfile(file) {
  const abs = path.resolve(file);
  const dir = path.dirname(abs);
  const raw = resolveExtends(JSON.parse(fs.readFileSync(abs, 'utf8')), dir);
  const { profile: p, errors: copyErrors } = mergeCopy(raw, loadCopies(raw, dir));
  const errors = [...validateProfile(p), ...copyErrors, ...(copyErrors.length ? [] : validateI18n(p))];
  if (errors.length) throw new Error(`設定の不備（${abs}）:\n- ${errors.join('\n- ')}`);
  return { ...p, _dir: dir, _file: abs };
}
