/** .ipa の中身の検査（T32）。zip はメモリの中で読み、何も取り出して書かない。依存なし */
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { crc32, inflateRawSync } from 'node:zlib';

import { BUNDLE_ID, isExtensionList, readJson } from './release-lib.mjs';

export const LIMITS = { file: 500 * 1024 * 1024, entry: 100 * 1024 * 1024, entries: 60000 };

const fail = (message) => {
  throw new Error(message);
};

/** 中央ディレクトリを読む。おかしな形は全部投げる */
export function openZip(buf) {
  let end = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 0xffff); i -= 1) {
    if (buf.readUInt32LE(i) === 0x06054b50 && i + 22 + buf.readUInt16LE(i + 20) === buf.length) {
      end = i;
      break;
    }
  }
  if (end < 0) fail('zip の終わりが見つかりません（壊れているか zip ではない）');
  const count = buf.readUInt16LE(end + 10);
  const size = buf.readUInt32LE(end + 12);
  const start = buf.readUInt32LE(end + 16);
  if (buf.readUInt32LE(end + 4) !== 0 || buf.readUInt16LE(end + 8) !== count) fail('分割された zip は読めません');
  if (count === 0xffff || size === 0xffffffff || start === 0xffffffff) fail('zip64 は読めません');
  if (start + size !== end) fail('zip の目次の位置が合いません');
  if (count > LIMITS.entries) fail('zip の中のファイルが多すぎます');
  const entries = new Map();
  let p = start;
  for (let i = 0; i < count; i += 1) {
    if (p + 46 > end || buf.readUInt32LE(p) !== 0x02014b50) fail('zip の目次が壊れています');
    const nameLength = buf.readUInt16LE(p + 28);
    const next = p + 46 + nameLength + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32);
    if (next > end) fail('zip の目次が壊れています');
    const name = buf.toString('utf8', p + 46, p + 46 + nameLength);
    if (name.startsWith('/') || /[\\\0]|^[A-Za-z]:/.test(name) || name.split('/').includes('..')) fail('zip の中に不審な名前があります');
    if (entries.has(name)) fail(`zip の中に同じ名前が 2 つあります：${name}`);
    entries.set(name, {
      name,
      flags: buf.readUInt16LE(p + 8),
      method: buf.readUInt16LE(p + 10),
      crc: buf.readUInt32LE(p + 16),
      packed: buf.readUInt32LE(p + 20),
      size: buf.readUInt32LE(p + 24),
      offset: buf.readUInt32LE(p + 42),
    });
    p = next;
  }
  if (p !== end) fail('zip の目次の数が合いません');

  const read = (name, limit = LIMITS.entry) => {
    const e = entries.get(name);
    if (!e) return null;
    if (e.flags & 1) fail(`暗号化されたファイルは読めません：${name}`);
    if (e.size > limit) fail(`大きすぎます：${name}`);
    const o = e.offset;
    if (o + 30 > start || buf.readUInt32LE(o) !== 0x04034b50) fail(`zip の中身が壊れています：${name}`);
    const nameEnd = o + 30 + buf.readUInt16LE(o + 26);
    const data = nameEnd + buf.readUInt16LE(o + 28);
    if (buf.toString('utf8', o + 30, nameEnd) !== name || data + e.packed > start) fail(`zip の中身が目次と合いません：${name}`);
    const packed = buf.subarray(data, data + e.packed);
    const out = e.method === 0 ? packed : e.method === 8 ? inflateRawSync(packed, { maxOutputLength: limit }) : fail(`読めない圧縮の形です：${name}`);
    if (out.length !== e.size || crc32(out) !== e.crc) fail(`zip の中身が壊れています：${name}`);
    return out;
  };
  return { names: [...entries.keys()], read };
}

// ---- plist ----

function addKey(dict, key, value) {
  if (typeof key !== 'string' || dict.has(key)) fail('plist の key がおかしい');
  dict.set(key, value);
}

function parseBinaryPlist(buf) {
  if (buf.length < 40) fail('plist が短すぎます');
  const t = buf.subarray(buf.length - 32);
  const [offsetSize, refSize] = [t[6], t[7]];
  const count = Number(t.readBigUInt64BE(8));
  const top = Number(t.readBigUInt64BE(16));
  const table = Number(t.readBigUInt64BE(24));
  if (!offsetSize || offsetSize > 8 || !refSize || refSize > 8 || count > 100000 || table + count * offsetSize > buf.length - 32) fail('plist の末尾がおかしい');
  const uint = (p, n, limit = table) => {
    if (p + n > limit) fail('plist の範囲の外を指しています');
    let v = 0;
    for (let i = 0; i < n; i += 1) v = v * 256 + buf[p + i];
    return v;
  };
  const open = new Set();
  let visits = 0;
  const object = (index) => {
    if (index >= count || open.has(index) || open.size > 32 || (visits += 1) > 100000) fail('plist の参照がおかしい');
    let p = uint(table + index * offsetSize, offsetSize, buf.length);
    const marker = uint(p, 1);
    const [type, low] = [marker >> 4, marker & 15];
    p += 1;
    if (type === 0) return marker === 8 ? false : marker === 9 ? true : marker === 0 ? null : fail('plist の型が読めません');
    if (type === 1) return uint(p, 2 ** low);
    if (type === 2 || type === 3) {
      uint(p, 2 ** low); // 実数・日付：見る欄には使わないので値は作らない
      return null;
    }
    let length = low;
    if (low === 15 && type !== 8) {
      const m = uint(p, 1);
      if (m >> 4 !== 1) fail('plist の長さが読めません');
      length = uint(p + 1, 2 ** (m & 15));
      p += 1 + 2 ** (m & 15);
    }
    const bytes = (n) => (p + n <= table ? buf.subarray(p, p + n) : fail('plist の範囲の外を指しています'));
    if (type === 4) return bytes(length).length;
    if (type === 5) return bytes(length).toString('latin1');
    if (type === 6) return Buffer.from(bytes(length * 2)).swap16().toString('utf16le');
    if (type === 8) return uint(p, low + 1);
    if (type !== 10 && type !== 13) fail('plist の型が読めません');
    open.add(index);
    const ref = (i) => object(uint(p + i * refSize, refSize));
    let out;
    if (type === 10) {
      bytes(length * refSize);
      out = Array.from({ length }, (_, i) => ref(i));
    } else {
      bytes(length * refSize * 2);
      const dict = new Map();
      for (let i = 0; i < length; i += 1) addKey(dict, ref(i), ref(length + i));
      out = Object.fromEntries(dict);
    }
    open.delete(index);
    return out;
  };
  return object(top);
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unescapeXml = (s) =>
  s.replace(/&([^;&]*;?)/g, (_, e) => {
    const m = /^(?:#(\d+)|#x([0-9a-fA-F]+)|(amp|lt|gt|quot|apos));$/.exec(e);
    if (!m) fail('plist の文字の参照が読めません');
    return m[3] ? ENTITIES[m[3]] : String.fromCodePoint(m[1] ? Number(m[1]) : parseInt(m[2], 16));
  });

function parseXmlPlist(text) {
  const token = /<\?xml[^>]*\?>|<!DOCTYPE[^>[]*>|<!--[\s\S]*?-->|<(\/?)([a-z]+)(?: version="1\.0")?\s*(\/?)>|([^<]+)/y;
  const tokens = [];
  while (token.lastIndex < text.length) {
    const m = token.exec(text) ?? fail('plist の XML が読めません');
    if (m[2]) tokens.push({ tag: m[2], close: m[1] === '/', empty: m[3] === '/' });
    else if (m[4] !== undefined) tokens.push({ text: m[4] });
  }
  let i = 0;
  const skip = () => {
    while (tokens[i]?.text !== undefined && tokens[i].text.trim() === '') i += 1;
  };
  const next = () => {
    skip();
    return tokens[i++] ?? fail('plist の XML が途中で終わっています');
  };
  const closes = (tag) => {
    skip();
    return tokens[i]?.tag === tag && tokens[i].close;
  };
  const inner = (tag) => {
    const s = tokens[i]?.text !== undefined ? tokens[i++].text : '';
    const end = tokens[i++];
    if (end?.tag !== tag || !end.close) fail('plist の XML の閉じが合いません');
    return unescapeXml(s);
  };
  const value = (depth) => {
    const t = next();
    if (!t.tag || t.close || depth > 32) fail('plist の XML の形が違います');
    const { tag, empty } = t;
    if (tag === 'true' || tag === 'false') {
      if (!empty) inner(tag);
      return tag === 'true';
    }
    if (['string', 'integer', 'real', 'date', 'data', 'key'].includes(tag)) {
      const s = empty ? '' : inner(tag);
      return tag === 'integer' ? Number(s) : s;
    }
    if (tag === 'array') {
      const out = [];
      if (!empty) {
        while (!closes('array')) out.push(value(depth + 1));
        i += 1;
      }
      return out;
    }
    if (tag === 'dict') {
      const dict = new Map();
      if (!empty) {
        while (!closes('dict')) {
          const k = next();
          if (k.tag !== 'key' || k.close) fail('plist の dict の key がありません');
          addKey(dict, k.empty ? '' : inner('key'), value(depth + 1));
        }
        i += 1;
      }
      return Object.fromEntries(dict);
    }
    return fail(`plist の知らない型 ${tag}`);
  };
  if (next().tag !== 'plist') fail('plist ではありません');
  const out = value(0);
  const end = next();
  if (end.tag !== 'plist' || !end.close) fail('plist の XML の形が違います');
  return out;
}

export function parsePlist(buf) {
  const out = buf.subarray(0, 8).toString('latin1') === 'bplist00' ? parseBinaryPlist(buf) : parseXmlPlist(new TextDecoder('utf-8', { fatal: true }).decode(buf));
  if (out === null || typeof out !== 'object' || Array.isArray(out)) fail('plist の一番上が dict ではありません');
  return out;
}

// ---- 検査 ----

/** 本体の中の拡張の置き場。大文字小文字は区別しない */
const EXTENSION_DIRS = /^(?:PlugIns|Watch|Extensions|AppClips)\//i;
const APP_GROUPS = 'com.apple.security.application-groups';
// プッシュ通知の印。署名の権利（XML）の形だけを見る：名前の文字だけは、プロファイルを読む部品（expo-application）の実行ファイルにも在る
const PUSH_KEY = '<key>aps-environment</key>';
const SIGNED_KEY = '<key>application-identifier</key>';
/** DER の権利の形：UTF8String（0x0C・長さ 15）の key と、続く UTF8String の値。実行ファイルが持つ C の文字列には、この前後の byte は無い */
const DER_PUSH_KEY = '\x0c\x0faps-environment\x0c';

/** 本体 `dir` の外の束（`.appex`・`.app`。深さと場所は問わない）を全部、許す一覧の bundle ID と比べる。許した束は版と Build 番号が本体 `app` と同じ事。返すのは束の数 */
function checkExtensions(zip, dir, app, allowed, problems) {
  const bundles = new Set();
  const loose = [];
  for (const name of zip.names) {
    const parts = name.split('/');
    let inBundle = false;
    for (let i = 1; i < parts.length; i += 1) {
      if (!/\.(?:appex|app)$/i.test(parts[i - 1])) continue;
      const path = `${parts.slice(0, i).join('/')}/`;
      if (path === dir) continue;
      bundles.add(path);
      inBundle = true;
    }
    if (!inBundle && !name.endsWith('/') && name.startsWith(dir) && EXTENSION_DIRS.test(name.slice(dir.length))) loose.push(name);
  }
  if (loose.length > 0) problems.push(`拡張の置き場に、拡張の形でないファイルがあります：${loose.join('、')}`);
  const found = new Map();
  const unknown = [];
  for (const path of bundles) {
    let plist;
    let id;
    try {
      plist = parsePlist(zip.read(`${path}Info.plist`) ?? fail('ありません'));
      id = plist.CFBundleIdentifier;
      if (typeof id !== 'string') fail('CFBundleIdentifier がありません');
    } catch (e) {
      problems.push(`拡張の Info.plist が読めません：${path}（${e.message}）`);
      continue;
    }
    if (found.has(id)) problems.push(`同じ bundle ID の拡張が 2 つあります：${found.get(id)}、${path}`);
    found.set(id, path);
    if (!allowed.includes(id)) {
      unknown.push(`${path}（${id}）`);
      continue;
    }
    for (const key of ['CFBundleShortVersionString', 'CFBundleVersion']) {
      if (typeof plist[key] !== 'string' || plist[key] !== app[key]) problems.push(`拡張の版が本体と違います：${path} の ${key}（拡張：${JSON.stringify(plist[key]) ?? '無し'}・本体：${JSON.stringify(app[key]) ?? '無し'}）`);
    }
  }
  if (unknown.length > 0) problems.push(`許していない拡張があります：${unknown.join('、')}`);
  const missing = allowed.filter((id) => !found.has(id));
  if (missing.length > 0) problems.push(`allowedExtensions に在る拡張が ipa にありません：${missing.join('、')}`);
  return bundles.size;
}

/** 本体と拡張の束の実行ファイル（署名の権利）に、プッシュ通知の印が無い事。権利が読めない束は確かめていないので不合格。プロファイルは「許される物」なので参考 */
function checkPushEntitlement(zip, problems, notes) {
  for (const name of zip.names) {
    const bundle = /^(Payload\/(?:[^/]+\/)*?[^/]+\.(?:app|appex)\/)Info\.plist$/i.exec(name)?.[1];
    if (bundle === undefined) continue;
    let executable;
    try {
      executable = parsePlist(zip.read(name)).CFBundleExecutable;
    } catch {
      executable = undefined;
    }
    let signed;
    try {
      signed = typeof executable === 'string' ? zip.read(`${bundle}${executable}`) : null;
    } catch {
      signed = null;
    }
    if (signed?.includes(PUSH_KEY) || signed?.includes(DER_PUSH_KEY)) problems.push(`プッシュ通知の印（aps-environment）が付いています：${bundle}${executable}`);
    else if (!signed?.includes(SIGNED_KEY)) problems.push(`署名の権利が読めないので、プッシュ通知の印（aps-environment）が無い事を確かめられません：${bundle}`);
    try {
      if (zip.read(`${bundle}embedded.mobileprovision`)?.includes(PUSH_KEY)) notes.push(`参考：${bundle}embedded.mobileprovision がプッシュ通知（aps-environment）を許しています（Apple の画面の capability を確かめる）`);
    } catch {
      notes.push(`参考：${bundle}embedded.mobileprovision が読めないので、プッシュ通知の印は見ていません`);
    }
  }
}

export function checkIpa({ buf, root }) {
  const problems = [];
  const notes = [];
  const info = {};
  try {
    if (buf.length > LIMITS.file) fail('ファイルが大きすぎます');
    const app = readJson(root, 'app.json').expo;
    const scope = readJson(root, 'scripts/release/release-scope.json');
    const multilingual = scope.settings.SHOW_MULTILINGUAL_UI;
    if (typeof multilingual !== 'boolean') fail('release-scope.json の SHOW_MULTILINGUAL_UI が読めません');
    if (!isExtensionList(scope.allowedExtensions)) fail('release-scope.json の allowedExtensions が読めません');
    const languages = readdirSync(join(root, 'locales/ios')).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)).sort();

    const zip = openZip(buf);
    const plists = zip.names.filter((n) => /^Payload\/[^/]+\.app\/Info\.plist$/.test(n));
    if (plists.length !== 1) fail(`Payload/*.app/Info.plist が ${plists.length} 個です（1 個でなければならない）`);
    const dir = plists[0].slice(0, -'Info.plist'.length);
    const plist = parsePlist(zip.read(plists[0]));
    const keys = ['CFBundleIdentifier', 'CFBundleShortVersionString', 'CFBundleVersion', 'CFBundleDisplayName', 'CFBundleLocalizations', 'UIBackgroundModes'];
    for (const key of keys) info[key] = plist[key];
    const need = (ok, label, value) => {
      if (!ok) problems.push(`${label}（今の値：${value === undefined ? '無し' : JSON.stringify(value)}）`);
    };
    need(info.CFBundleIdentifier === BUNDLE_ID, 'bundle ID が正式の物ではありません', info.CFBundleIdentifier);
    need(info.CFBundleShortVersionString === app.version, `版が app.json の ${app.version} と違います`, info.CFBundleShortVersionString);
    need(typeof info.CFBundleVersion === 'string' && /^\d+$/.test(info.CFBundleVersion), 'Build 番号が読めません', info.CFBundleVersion);
    need(info.CFBundleDisplayName === app.name, `表示の名前が「${app.name}」ではありません（DEV の Build かもしれない）`, info.CFBundleDisplayName);
    const modes = info.UIBackgroundModes;
    need(modes === undefined || (Array.isArray(modes) && modes.length === 0), 'UIBackgroundModes があります（今の設定は背景の動作を使わない）', modes);

    const declared = info.CFBundleLocalizations;
    const lproj = zip.names.filter((n) => n.startsWith(dir)).map((n) => /^([^/]+)\.lproj\/InfoPlist\.strings$/.exec(n.slice(dir.length))?.[1]).filter(Boolean);
    if (multilingual) {
      // app.config.js は locales（13 言語の InfoPlist.strings）を足す。CFBundleLocalizations を本番で宣言するかは未決（RELEASE_PREP）
      const all = (list) => Array.isArray(list) && JSON.stringify([...list].sort()) === JSON.stringify(languages);
      need(all(lproj), 'InfoPlist.strings が 13 言語そろっていません', lproj);
      need(declared === undefined || all(declared), '言語の宣言（CFBundleLocalizations）が 13 言語と違います', declared);
    } else {
      // 閉じている時の本番の Build は、app.config.js が locales も CFBundleLocalizations も足さない
      need(declared === undefined, '多言語を閉じているのに言語の宣言があります', declared);
      need(lproj.length === 0, '多言語を閉じているのに InfoPlist.strings があります', lproj);
    }
    // 内部配布（ad hoc）の profile には端末の一覧がある。preview・開発の Build は設定が本番と同じことがある
    if (zip.read(`${dir}embedded.mobileprovision`)?.includes('<key>ProvisionedDevices</key>')) problems.push('内部配布（ad hoc）の ipa です（preview・開発の Build かもしれない）。審査に出せる物ではありません');

    checkPushEntitlement(zip, problems, notes);

    if (checkExtensions(zip, dir, plist, scope.allowedExtensions, problems) === 0) {
      // 拡張が無いのに App Group の権限が残っていないか（参考。profile と実行ファイルの署名の中の文字を探すだけ）
      for (const file of ['embedded.mobileprovision', plist.CFBundleExecutable]) {
        try {
          if (typeof file === 'string' && zip.read(`${dir}${file}`)?.includes(APP_GROUPS)) notes.push(`参考：拡張が無いのに、${file} に App Group の権限（${APP_GROUPS}）があります`);
        } catch {
          notes.push(`参考：${file} が読めないので、App Group の権限は見ていません`);
        }
      }
    }

    const config = zip.read(`${dir}EXConstants.bundle/app.config`);
    if (config === null) notes.push('参考：埋め込みの設定 app.config はありません（appVariant は見ていません）');
    else {
      const parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(config));
      if (parsed === null || typeof parsed !== 'object') fail('埋め込みの設定 app.config の形が違います');
      need(parsed.extra?.appVariant === undefined, '開発の版の印 extra.appVariant があります', parsed.extra?.appVariant);
    }

    const bundle = zip.read(`${dir}main.jsbundle`);
    if (bundle === null) fail('JS の束 main.jsbundle がありません（開発の Build かもしれない）');
    let url;
    try {
      url = readJson(root, 'eas.json').build['testflight-proplus-qa'].env.EXPO_PUBLIC_AI_GATEWAY_QA_URL;
    } catch {
      url = undefined;
    }
    if (typeof url !== 'string' || !url.startsWith('https://')) problems.push('eas.json から検証用の接続先が読めないので、束を確かめられません');
    else if (bundle.includes(url) || bundle.includes(Buffer.from(url, 'utf16le'))) problems.push('検証用の接続先の URL が JS の束に見つかった（検証用の Build です）');
    else notes.push('参考：検証用の接続先の URL は束に見つからない（検証用でない証拠にはなりません）');
  } catch (e) {
    problems.push(`読めません：${e.message}`);
  }
  return { problems, notes, info };
}
