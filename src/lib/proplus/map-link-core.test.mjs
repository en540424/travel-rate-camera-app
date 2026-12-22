/**
 * PP-09-B 地図のリンクの見分け（設計書 pp09 §4-2・§10）。期待はこのテストの中に独立に書く。
 * 「断る」は、1 つの条件だけを変えると受ける形と組にする（別の理由で断っている空振りを防ぐ）。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';

import './proplus-v2-fixtures.mjs';

const { parseMapLink, findMapLinks, hasHttpMapLink, openableMapUrl, GOOGLE_MAP_TLDS } = await import('./map-link-core.ts');

const G = 'google';
const A = 'apple';
const urls = (text) => findMapLinks(text).map((l) => l.url);

test('Google の TLD の表：187 件・重複なし・小文字だけ', () => {
  assert.equal(GOOGLE_MAP_TLDS.length, 187);
  assert.equal(new Set(GOOGLE_MAP_TLDS).size, 187);
  for (const tld of GOOGLE_MAP_TLDS) assert.match(tld, /^[a-z]+(\.[a-z]+)?$/);
});

test('表の全部の TLD で、3 つのホストを受ける', () => {
  for (const tld of GOOGLE_MAP_TLDS) {
    for (const u of [`https://google.${tld}/maps`, `https://www.google.${tld}/maps/place/x`, `https://maps.google.${tld}/?q=x`]) {
      assert.deepEqual(parseMapLink(u), { app: G, url: u });
    }
  }
});

const ACCEPT = [
  [G, 'https://google.com/maps'],
  [G, 'https://google.com/maps/'],
  [G, 'https://www.google.co.jp/maps/search/?api=1&query=x'],
  [G, 'https://www.google.com/maps?q=1,2'],
  [G, 'https://maps.google.com/?q=x'],
  [G, 'https://maps.google.com/maps?ll=1,2'],
  [G, 'https://maps.google.co.kr/maps/place/x'],
  [G, 'https://goo.gl/maps/AbC123'],
  [G, 'https://goo.gl/maps/AbC123?g_st=ic'],
  [G, 'https://goo.gl/maps/Ab-C_1'],
  [G, 'https://maps.app.goo.gl/AbC-1_2'],
  [G, 'https://maps.app.goo.gl/AbC123?g_st=ic'],
  [A, 'https://maps.apple.com/'],
  [A, 'https://maps.apple.com/place?place-id=I123'],
  [A, 'https://maps.apple.com/?ll=1,2&q=x'],
  [A, 'https://maps.apple/p/AbC123'],
  [A, 'https://guide.maps.apple/x?y=1'],
  [A, 'https://a.b.maps.apple/x'],
  // 今の共有の実際の形（`@`・`%`・`!` はパスにあってよい）
  [G, 'https://www.google.com/maps/place/%E7%AF%89%E5%9C%B0/@35.6,139.7,17z/data=!3m1!4b1'],
  [G, 'https://www.google.com/maps/place/x/data=!3m1!1s0x1:0x2'],
  [A, 'https://maps.apple.com/?q=a:b'],
  [G, 'https://www.google.com/maps/place/A%2FB'],
  [G, 'https://www.google.com/maps/place/a..b/.x/%2E%2E%2E'],
];

test('受ける：各ホストの通常・短縮・引数つき。返り値の URL はもう一度通る', () => {
  for (const [app, u] of ACCEPT) {
    const r = parseMapLink(u);
    assert.deepEqual(r, { app, url: u }, u);
    assert.deepEqual(parseMapLink(r.url), r, u);
  }
});

test('受ける：大文字のホスト・日本語のパスは直した後の形で返す', () => {
  for (const [raw, app, url] of [
    ['HTTPS://WWW.GOOGLE.COM/maps/place/X', G, 'https://www.google.com/maps/place/X'],
    ['https://Maps.App.Goo.Gl/AbC', G, 'https://maps.app.goo.gl/AbC'],
    ['https://MAPS.APPLE/p/x', A, 'https://maps.apple/p/x'],
    ['https://www.google.com/maps/place/築地/@35.6,139.7,17z', G, 'https://www.google.com/maps/place/%E7%AF%89%E5%9C%B0/@35.6,139.7,17z'],
    ['https://maps.apple.com/?q=寿司', A, 'https://maps.apple.com/?q=%E5%AF%BF%E5%8F%B8'],
    ['https://www.google.com/url/../maps/x', G, 'https://www.google.com/maps/x'],
    ['https://maps.apple.com?q=a:b', A, 'https://maps.apple.com/?q=a:b'],
  ]) {
    assert.deepEqual(parseMapLink(raw), { app, url }, raw);
    assert.deepEqual(parseMapLink(url), { app, url }, url);
  }
});

// [受ける形, 1 つの条件だけを変えた断る形]
const REJECT_PAIRS = [
  ['https://www.google.com/maps', 'https://www.google.com./maps'],
  ['https://maps.apple/p/x', 'https://maps.apple./p/x'],
  ['https://a.maps.apple/x', 'https://a.maps.apple./x'],
  ['https://www.google.com/maps', 'https://www.google.com:443/maps'],
  ['https://www.google.com/maps', 'https://www.google.com:8443/maps'],
  ['https://maps.apple.com/p', 'https://maps.apple.com:443/p'],
  ['https://maps.app.goo.gl/x', 'https://maps.app.goo.gl:443/x'],
  ['https://www.google.com/maps?q=x', 'https://www.google.com/url?q=x'],
  ['https://maps.google.com/?q=x', 'https://maps.google.com/url?q=x'],
  ['https://maps.google.com/?q=x', 'https://maps.google.com/'],
  ['https://maps.google.com/?q=x', 'https://maps.google.com/?'],
  ['https://maps.google.com/?q=x', 'https://maps.google.com/#x'],
  ['https://maps.google.com/?q=x', 'https://google.com/?q=x'],
  ['https://google.com/maps/?q=x', 'https://google.com/maps/../?q=x'],
  ['https://www.google.com/maps/url?q=x', 'https://www.google.com/maps/../url?q=x'],
  ['https://www.google.com/maps/url?q=x', 'https://www.google.com/maps/%2e%2e/url?q=x'],
  ['https://maps.google.com/maps/url?q=x', 'https://maps.google.com/maps/.%2E/url?q=x'],
  ['https://www.google.com/maps/evil', 'https://www.google.com/mapsevil'],
  ['https://www.google.com/maps', 'https://www.google.com/Maps'],
  ['https://maps.app.goo.gl/x', 'https://maps.app.goo.gl.evil.example/x'],
  ['https://google.com/maps', 'https://evil-google.com/maps'],
  ['https://google.com/maps', 'https://google.com@evil.example/maps'],
  ['https://google.com/maps', 'https://evil.example@google.com/maps'],
  ['https://google.com/maps', 'https://google.com.evil.example/maps'],
  ['https://google.com/maps', 'https://mail.google.com/maps'],
  ['https://google.co.jp/maps', 'https://google.co.zz/maps'],
  ['https://google.de/maps', 'https://google.xx/maps'],
  ['https://maps.apple/p', 'https://evilmaps.apple/p'],
  ['https://maps.apple/p', 'https://maps.apple.evil.example/p'],
  ['https://maps.apple.com/p', 'https://x.maps.apple.com/p'],
  ['https://goo.gl/maps/x', 'https://goo.gl/x'],
  ['https://goo.gl/maps/x', 'https://goo.gl/maps/'],
  ['https://goo.gl/maps/x', 'https://goo.gl/maps'],
  ['https://goo.gl/maps/x', 'https://www.goo.gl/maps/x'],
  ['https://maps.app.goo.gl/x', 'https://maps.app.goo.gl/'],
  ['https://maps.app.goo.gl/x', 'https://maps.app.goo.gl/x/y'],
  ['https://maps.app.goo.gl/x', 'https://maps.app.goo.gl/x.y'],
  ['https://maps.apple.com/p', 'http://maps.apple.com/p'],
  ['https://maps.apple.com/p', 'maps://maps.apple.com/p'],
  ['https://www.google.com/maps', 'comgooglemaps://www.google.com/maps'],
  ['https://www.google.com/maps', 'https:www.google.com/maps'],
  ['https://www.google.com/maps', 'https://[::1]/maps'],
  ['https://www.google.com/maps', 'https://www.google.com/ma ps'],
  ['https://www.google.com/maps', ' https://www.google.com/maps'],
  ['https://www.google.com/maps', 'https://www.google.com/maps\n'],
  ['https://www.google.com/maps', 'https://www.google.com/maps\u0000'],
  ['https://www.google.com/maps', 'https://www.google.com/maps\u200b'],
  ['https://www.google.com/maps', 'https://www.google.com\\maps'],
  ['https://www.google.com/maps', 'https://www%2egoogle.com/maps'],
  ['https://maps.google.com/?q=x', 'https://maps.google.com.evil.example/?q=x'],
  ['https://maps.google.com/?q=x', 'https://evilmaps.google.com/?q=x'],
  ['https://maps.app.goo.gl/x', 'https://evilmaps.app.goo.gl/x'],
  ['https://www.google.com/maps/url/?q=x', 'https://www.google.com/url/maps/?q=x'],
  ['https://goo.gl/maps/x', 'https://goo.gl/maps/x/'],
  ['https://goo.gl/maps/x', 'https://goo.gl/maps/x/y'],
  ['https://goo.gl/maps/x', 'https://goo.gl/maps/..%2Fx'],
  ['https://www.google.com/maps/a%2Furl?q=x', 'https://www.google.com/maps/..%2Furl?q=x'],
  ['https://www.google.com/maps/a%2furl', 'https://www.google.com/maps/%2e%2e%2furl'],
  ['https://www.google.com/maps/a%2Furl', 'https://www.google.com/maps/.%2Furl'],
  ['https://www.google.com/maps/a%2Fb', 'https://www.google.com/maps/a%2F..'],
  ['https://maps.google.com/maps/a%2Furl', 'https://maps.google.com/maps/..%2Furl'],
  ['https://www.google.com/maps/a%5Curl', 'https://www.google.com/maps/..%5Curl'],
  ['https://www.google.com/maps/a%5curl', 'https://www.google.com/maps/%2e%2e%5curl'],
  ['https://maps.google.com/maps/a%5Cb', 'https://maps.google.com/maps/a%5C.'],
  ['https://www.google.com/maps/a%2Furl', 'https://www.google.com/maps/%2E%2E%2Furl'],
];

test('断る：受ける形と 1 条件だけ違う組', () => {
  for (const [ok, ng] of REJECT_PAIRS) {
    assert.notEqual(parseMapLink(ok), null, `受ける形：${ok}`);
    assert.equal(parseMapLink(ng), null, `断る形：${JSON.stringify(ng)}`);
  }
});

test('断る：長さは 2,048 字まで。文字列でない値は例外を投げない', () => {
  const base = 'https://www.google.com/maps/';
  const max = base + 'a'.repeat(2048 - base.length);
  assert.equal(parseMapLink(max)?.url, max);
  assert.equal(parseMapLink(`${max}a`), null);
  const throwing = { toString() { throw new Error('x'); } };
  for (const v of [undefined, null, 0, 1n, true, {}, [], ['https://maps.apple/p'], new URL('https://maps.apple/p'), Symbol('x'), throwing, '', 'https://']) {
    assert.equal(parseMapLink(v), null);
    assert.deepEqual(findMapLinks(v), []);
  }
});

test('長さ：`..` で短くなる URL は受け、上限の 4 倍を超える文字は直さずに断る', () => {
  const base = 'https://www.google.com/maps/';
  const short = `${base}y`;
  const longish = `${base}${'x/../'.repeat(500)}y`;
  assert.ok(longish.length > 2048 && longish.length < 8192);
  assert.equal(parseMapLink(longish)?.url, short);
  const huge = `${base}${'x/../'.repeat(2000)}y`;
  assert.equal(new URL(huge).href, short);
  assert.equal(parseMapLink(huge), null);
});

test('取り出さない事：座標・店名・住所の入った URL 30 種で、返り値のキーは app と url だけ', () => {
  const places = ['35.6654,139.7707', '-33.8568,151.2153', '48.8584,2.2945', '%E7%AF%89%E5%9C%B0', 'Tokyo+Tower'];
  const forms = [
    (p) => `https://www.google.com/maps/place/${p}/@35.6,139.7,17z`,
    (p) => `https://www.google.co.jp/maps/search/?api=1&query=${p}`,
    (p) => `https://maps.google.com/?ll=${p}&q=${p}`,
    (p) => `https://maps.apple.com/?ll=${p}&q=${p}&address=${p}`,
    (p) => `https://maps.apple.com/place?coordinate=${p}&name=${p}`,
    (p) => `https://maps.apple/p/x?ll=${p}`,
  ];
  const all = places.flatMap((p) => forms.map((f) => f(p)));
  assert.equal(all.length, 30);
  for (const u of all) {
    assert.deepEqual(Object.keys(parseMapLink(u)).sort(), ['app', 'url'], u);
    assert.deepEqual(Object.keys(findMapLinks(u)[0]).sort(), ['app', 'url'], u);
  }
});

test('静的：通信・ブラウザー・外を開く部品とログが無く、読み込みは URL の検査だけ', () => {
  const src = fs.readFileSync(new URL('./map-link-core.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /fetch|XMLHttpRequest|WebBrowser|Linking|getResolvedSharedPayloads|useIncomingShare|console\./);
  assert.deepEqual([...src.matchAll(/from\s+'([^']+)'/g)].map((m) => m[1]), ['@/config/proplus-limits', './proplus-attachments-core']);
});

const S1 = 'https://maps.app.goo.gl/AbC123';
const S2 = 'https://goo.gl/maps/XyZ_9';
const AP = 'https://maps.apple/p/q1';

test('切り出し：店名＋住所＋URL・区切りの文字・前後の括弧と句読点', () => {
  assert.deepEqual(findMapLinks(`築地の寿司屋\n東京都中央区築地1-1\n${S1}`), [{ app: G, url: S1 }]);
  for (const d of [' ', '\u3000', '\t', '\r\n', '<', '>', '"', '「', '」', '『', '』']) assert.deepEqual(urls(`a${d}${AP}${d}b`), [AP], JSON.stringify(d));
  for (const t of [...')）】、。，．,.!！?？:;']) assert.deepEqual(urls(`${AP}${t}`), [AP], t);
  assert.deepEqual(urls(`(${AP})。`), [AP]);
  assert.deepEqual(urls(`（${S1}）`), [S1]);
  assert.deepEqual(urls(`【${AP}】!?`), [AP]);
  assert.deepEqual(urls(`場所:${AP}`), [AP]);
  assert.deepEqual(urls('HTTPS://MAPS.APPLE/p/q1'), [AP]);
});

test('切り出し：短縮の形は、直後に日本語が続いたら切る（引数は残す）', () => {
  assert.deepEqual(urls(`${S1}築地`), [S1]);
  assert.deepEqual(urls(`${S2}です。`), [S2]);
  assert.deepEqual(urls(`${S1}?g_st=ic築地`), [`${S1}?g_st=ic`]);
  assert.deepEqual(urls(`${S1})から`), [S1]);
  assert.deepEqual(urls(`${S1}😀`), [S1]);
  assert.deepEqual(urls(`${S1}、${S2}、${AP}`), [S1, S2, AP]);
  assert.deepEqual(urls(`${S1}と${S2}`), [S1, S2]);
  // ASCII が続く形は切り詰めて受けない
  assert.deepEqual(urls(`${S1}/evil築地`), []);
  assert.deepEqual(urls(`${S1}.evil`), []);
});

test('切り出し：2 つの別のリンク・同じリンク・地図でないリンク・URL の中の URL', () => {
  assert.deepEqual(urls(`${S1}\n${AP}`), [S1, AP]);
  assert.deepEqual(urls(`${S1}\n${S1}。\nHTTPS://MAPS.APP.GOO.GL/AbC123`), [S1]);
  assert.deepEqual(urls(`https://example.com/ ${AP} http://maps.apple/p/no`), [AP]);
  assert.deepEqual(urls(`https://evil.example/?u=${S1}`), []);
  assert.deepEqual(urls('https://www.google.com/url?q=https://maps.apple/p/q1'), []);
  assert.deepEqual(urls(''), []);
});

const LONG = 'https://maps.apple.com/p';

test('切り出し：幅の無い文字・方向の制御文字で区切る（長い形）', () => {
  for (const d of ['\u200b', '\u200e', '\u200f', '\u202a', '\u202b', '\u202c', '\u202d', '\u202e', '\u2060', '\u2066', '\u2067', '\u2068', '\u2069', '\ufeff', '」', '「']) {
    assert.deepEqual(urls(`${LONG}${d}b`), [LONG], d.codePointAt(0).toString(16));
  }
});

test('切り出し：U+200C・U+200D では切らず、途中にある URL は断る', () => {
  for (const d of ['\u200c', '\u200d']) assert.deepEqual(urls(`${LONG}/a${d}b`), [], d.codePointAt(0).toString(16));
});

test('切り出し：短縮の形を日本語の前で切った時は、残る書き出しの記号も外す', () => {
  for (const [text, url] of [
    [`${AP}(築地店)`, AP], [`${AP}[築地]`, AP], [`${AP}&築地`, AP], [`${AP}(&=築地`, AP], [`${AP})(築地`, AP],
    [`${S1}(築地店)`, S1], [`${S1}?g_st=ic(築地店)`, `${S1}?g_st=ic`], [`${S1}?築地`, S1], [`${S1}?g_st=築地`, `${S1}?g_st`],
    [`${S1}#築地`, S1],
  ]) assert.deepEqual(urls(text), [url], text);
  // 切っていない時は外さない
  assert.deepEqual(urls('https://maps.apple.com/?q= x'), ['https://maps.apple.com/?q=']);
  assert.deepEqual(urls(`${AP}?q= x`), [`${AP}?q=`]);
  assert.deepEqual(urls(`${S1}?g_st= x`), [`${S1}?g_st=`]);
  assert.deepEqual(urls('https://maps.apple.com/?q=「x」'), ['https://maps.apple.com/?q=']);
  // 境目で日本語の前で切った時も同じ
  assert.deepEqual(urls(`${'あ'.repeat(10_000 - AP.length - 2)} ${AP}(築地`), [AP]);
});

test('切り出し：全角の丸かっこは、対が無い時だけ外す', () => {
  const full = 'https://maps.apple.com/?q=築地（本店）';
  const url = new URL(full).href;
  assert.deepEqual(urls(full), [url]);
  assert.deepEqual(urls(`（${full}）。`), [url]);
  assert.deepEqual(urls(`${full}）`), [url]);
  for (const t of ['）', '，', '．', '！', '？']) assert.deepEqual(urls(`${LONG}${t}`), [LONG], t);
  // 半角と全角の対は別に数える
  assert.deepEqual(urls(`${LONG}（a)`), [new URL(`${LONG}（a`).href]);
  // 境目の後の閉じ：開いていれば途中、対が済んでいれば区切り
  const at = (u) => `${'あ'.repeat(10_000 - u.length - 1)} ${u}`;
  assert.deepEqual(urls(`${at('https://maps.apple.com/?q=a（b')}）`), []);
  assert.deepEqual(urls(`${at(LONG)}）`), [LONG]);
});

test('切り出し：日本語のパスの長い形と次の短縮・下のラベルのある Apple の短縮', () => {
  assert.deepEqual(urls(`https://www.google.com/maps/place/築地/@1,2 ${S1}`), ['https://www.google.com/maps/place/%E7%AF%89%E5%9C%B0/@1,2', S1]);
  assert.deepEqual(urls('https://a.b.maps.apple/x築地'), ['https://a.b.maps.apple/x']);
});

test('切り出し：閉じの括弧と引用符は、末尾だけ外して途中では切らない', () => {
  for (const d of ['》', '〉', '】', '］', '’', '”']) {
    assert.deepEqual(urls(`${LONG}${d}`), [LONG], d);
    assert.deepEqual(urls(`${LONG}${d}${d} next`), [LONG], d);
    assert.deepEqual(urls(`${LONG}/a${d}b`), [new URL(`${LONG}/a${d}b`).href], d);
  }
  for (const u of ['https://www.google.com/maps/place/L’Arpège', 'https://www.google.com/maps/place/【公式】店/@1,2']) {
    assert.deepEqual(urls(`見る ${u} です`), [new URL(u).href], u);
  }
});

test('切り出し：Apple の短縮は、パスの日本語の前でだけ切る（引数の後ろは残す）', () => {
  for (const u of ['https://maps.apple/?q=寿司', 'https://guide.maps.apple/p/x?name=築地&z=1', 'https://maps.apple/p/x#地図']) {
    assert.deepEqual(urls(`${u} です`), [new URL(u).href], u);
  }
  assert.deepEqual(urls(`${AP}築地?x=1`), [AP]);
  assert.deepEqual(urls(`https://maps.apple/?q=寿司、${AP}`), [new URL('https://maps.apple/?q=寿司').href, AP]);
  // 大文字の始まりも、http の始まりも同じ切り方
  assert.deepEqual(urls('HTTPS://MAPS.APPLE/p/q1です'), [AP]);
  const at = `${'あ'.repeat(10_000 - 'http://maps.apple/p/q1'.length - 1)} http://maps.apple/p/q1`;
  assert.equal(hasHttpMapLink(`${at}です`), true);
  // Google の短縮は、引数の後ろでも切る
  assert.deepEqual(urls(`${S2}?g_st=icです`), [`${S2}?g_st=ic`]);
  // 前の URL が引数を持つ形でも、次の短縮はパスの日本語で切る
  assert.deepEqual(urls(`${AP}?a=1 ${AP}です`), [`${AP}?a=1`, AP]);
});

test('切り出し：末尾の記号と、対のある括弧', () => {
  for (const t of [']', "'", '*', '…', '|', ')', '.', ',', '!', '?', ':', ';', '、', '。', '，', '．', '！', '？', '）']) assert.deepEqual(urls(`${LONG}${t}`), [LONG], t);
  assert.deepEqual(urls(`[${LONG}]`), [LONG]);
  assert.deepEqual(urls(`*${LONG}*`), [LONG]);
  const bar = 'https://maps.apple.com/?q=Bar(Tokyo)';
  assert.deepEqual(urls(bar), [bar]);
  assert.deepEqual(urls(`(${bar})。`), [bar]);
  assert.deepEqual(urls(`${bar}))`), [bar]);
  assert.deepEqual(urls(`(${LONG})`), [LONG]);
});

test('切り出し：Apple の短縮も日本語の前で切る・長い形は日本語のパスを保つ', () => {
  assert.deepEqual(urls(`${AP}です。`), [AP]);
  assert.deepEqual(urls('https://guide.maps.apple/x築地'), ['https://guide.maps.apple/x']);
  assert.deepEqual(urls(`${AP}、${S1}`), [AP, S1]);
  assert.deepEqual(urls('HTTPS://MAPS.APP.GOO.GL/AbC123築地'), [S1]);
  assert.deepEqual(urls('見る https://www.google.com/maps/place/築地/@1,2 です'), ['https://www.google.com/maps/place/%E7%AF%89%E5%9C%B0/@1,2']);
});

test('切り出し：URL の途中の次の URL は、日本語か区切りの記号の直後だけ分ける', () => {
  for (const d of [...',;|)]、。']) {
    assert.deepEqual(urls(`https://example.com/a${d}${AP}`), [AP], d);
    assert.deepEqual(urls(`${LONG}${d}${AP}`), [LONG, AP], d);
  }
  assert.deepEqual(urls(`${LONG}、HTTPS://MAPS.APPLE/p/q1`), [LONG, AP]);
  // 日本語の直後も分ける。長い形の前の URL には日本語が残る
  assert.deepEqual(urls(`https://example.com/aあ${AP}`), [AP]);
  assert.deepEqual(urls(`${LONG}あ${AP}`), [`${LONG}%E3%81%82`, AP]);
  assert.deepEqual(urls('https://example.com/a。https://maps.app.goo.gl/x'), ['https://maps.app.goo.gl/x']);
  for (const d of [...'=&/?%#a1']) assert.deepEqual(urls(`https://evil.example/${d}${AP}`), [], d);
  assert.deepEqual(urls(`https://example.com/。see`), []);
});

test('切り出し：http の塊は 1 つの URL として読み飛ばす', () => {
  assert.deepEqual(urls(`http://evil.example/?u=${AP}`), []);
  assert.deepEqual(urls(`HTTP://evil.example/?u=${AP}`), []);
  assert.deepEqual(urls(`http://example.com/、${AP}`), [AP]);
});

test('hasHttpMapLink：https に替えれば受ける http のリンクだけ true', () => {
  for (const x of [
    'http://maps.apple/p/q1', 'HTTP://MAPS.APPLE.COM/p', '場所は http://maps.app.goo.gl/AbC123築地', '(http://www.google.com/maps)。',
    'https://example.com/、http://maps.apple/p/x', `http://example.com/ http://maps.google.com/?q=x`,
  ]) assert.equal(hasHttpMapLink(x), true, x);
  for (const x of [
    '', AP, 'http://example.com/', 'http://www.google.com/url?q=x', 'http://maps.apple:80/p', 'maps.apple/p/q1',
    `http://evil.example/?u=http://maps.apple/p/q1`, 'https://evil.example/?u=http://maps.apple/p/q1',
    `${'a '.repeat(5000)}http://maps.apple/p/q1`, undefined, null, 1, {},
  ]) assert.equal(hasHttpMapLink(x), false, String(x).slice(-40));
  // 20 個の後ろも見る（数の上限は返すリンクの数）
  assert.equal(hasHttpMapLink(`${Array.from({ length: 25 }, (_, i) => `https://maps.apple/p/n${i}`).join(' ')} http://maps.apple/p/q`), true);
});

test('切り出し：リンクは 20 個まで（同じ URL と地図でない URL は数えない）', () => {
  const many = Array.from({ length: 25 }, (_, i) => `https://maps.apple/p/n${i}`);
  assert.deepEqual(urls(many.join('\n')), many.slice(0, 20));
  const mixed = `${`https://example.com/x ${many[0]} `.repeat(30)}${many.slice(1).join(' ')}`;
  assert.deepEqual(urls(mixed), many.slice(0, 20));
});

test('切り出し：先頭 10,000 字（コードポイント）まで。境目で切れた URL は返さない', () => {
  const pad = (n, c = 'あ') => c.repeat(n - 1) + ' ';
  assert.deepEqual(urls(pad(10_000 - AP.length) + AP), [AP]);
  assert.deepEqual(urls(`${pad(10_000 - AP.length)}${AP}。 next`), [AP]);
  assert.deepEqual(urls(`${pad(10_000 - AP.length)}${AP}23`), []);
  assert.deepEqual(urls(pad(10_000 - AP.length + 1) + AP), []);
  assert.deepEqual(urls(`${pad(10_000)}${AP}`), []);
  assert.deepEqual(urls(`${pad(10_000 - S1.length)}${S1}築地`), [S1]);
  assert.deepEqual(urls(`${pad(10_000 - S1.length)}${S1}4`), []);
  // 短縮の後の日本語が境目をまたぐ
  assert.deepEqual(urls(`${pad(10_000 - S1.length - 10)}${S1}${'あ'.repeat(10)}abc`), [S1]);
  // Apple の短縮がちょうど境目で終わる
  assert.deepEqual(urls(`${pad(10_000 - AP.length)}${AP}築地`), [AP]);
  assert.deepEqual(urls(`${pad(10_000 - AP.length)}${AP}abc`), []);
  assert.deepEqual(urls(`${pad(10_000 - AP.length)}${AP}) x`), [AP]);
  assert.deepEqual(urls(`${pad(10_000 - LONG.length)}${LONG}築地`), []);
  // 境目の後の `)`：URL の中の `(` の対なら、途中で切れている
  const open = 'https://maps.apple.com/?q=Bar(Tokyo';
  assert.deepEqual(urls(`${pad(10_000 - open.length)}${open})`), []);
  assert.deepEqual(urls(`${pad(10_000 - LONG.length)}${LONG})`), [LONG]);
  // 絵文字は 1 字と数える。文の途中で絵文字が割れても例外を投げない
  assert.deepEqual(urls(pad(10_000 - AP.length, '😀') + AP), [AP]);
  assert.doesNotThrow(() => findMapLinks(`a${'😀'.repeat(15_000)}`));
  assert.doesNotThrow(() => findMapLinks(`${AP}\ud83d`));
});

test('切り出し・見分け：悪い入力でも遅くならない', () => {
  const inputs = [
    `${AP}${')'.repeat(10_000)}a`,
    'https://'.repeat(1_300),
    `${S1}。`.repeat(400),
    `https://${'a-'.repeat(5_000)}!`,
    `https://${'a.'.repeat(5_000)}`,
    `https://www.google.com/maps/${'../'.repeat(3_000)}`,
    `${'h'.repeat(10_000)}`,
    'https://goo.gl/maps/a。'.repeat(500),
    'https://'.repeat(1_200),
    'https://a,'.repeat(1_200),
    `https://${'a.'.repeat(5_000)}maps.apple/`,
    `https://x/${'('.repeat(5_000)}${')'.repeat(5_000)}`,
  ];
  for (const input of inputs) {
    const t0 = performance.now();
    findMapLinks(input);
    hasHttpMapLink(input);
    parseMapLink(input);
    assert.ok(performance.now() - t0 < 1_000, `${input.slice(0, 30)} ${performance.now() - t0}ms`);
  }
});

test('openableMapUrl：通る値だけ返し、欄なし・null・許可の外・文字列でない値は null', () => {
  assert.equal(openableMapUrl({ id: 'p', mapUrl: S1 }), S1);
  assert.equal(openableMapUrl({ mapUrl: 'https://MAPS.APPLE/p/q1' }), AP);
  for (const place of [{}, { id: 'p' }, { mapUrl: null }, { mapUrl: undefined }, { mapUrl: '' }, { mapUrl: 'https://example.com/' },
    { mapUrl: 'http://maps.apple/p/q1' }, { mapUrl: 'javascript:alert(1)' }, { mapUrl: 1 }, { mapUrl: {} }, { mapUrl: [S1] }, null, undefined]) {
    assert.equal(openableMapUrl(place), null);
  }
});
