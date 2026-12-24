/**
 * PP-07 添付の URL の規則（W-17 の検品の中 1・小 1 の直し）：保存する値＝開く値＝直した後の `href`。一覧・詳細に出すホスト名＝開く先のホスト名。
 * 元の文字列そのものを見て、`new URL` の解釈に任せない（`https://good.example\@evil.example/` のように、表示のホストと開く先が食い違うのを防ぐ）。
 * 期待はこのテストの中に独立に書く（表は受け入れる値 → href、断る値）。上限の数は `PROPLUS_LIMITS`（`Limits`）から引く。
 * 規則は core の1か所（`normalizeHttpsUrl`）。保存（`addAttachment`・操作）・下書きの検査・一覧・詳細・開く直前が全部同じ関数を通ることもここで確かめる。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';

import { Attachments, clock, deepFreeze, Limits, V2 } from './proplus-v2-fixtures.mjs';

const S = await import('./attachments-screen-core.ts');
const O = await import('./attachments-ops-core.ts');
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');
const { createTranslator } = await import('../../i18n/i18n-core.ts');

const tJa = createTranslator(DICTIONARIES, 'ja');
const BS = String.fromCharCode(92);
const cp = (n) => String.fromCodePoint(n);
const T0 = '2026-11-01T00:00:00.000Z';
const att = (id, over = {}) => ({
  id, createdAt: T0, updatedAt: T0, deletedAt: null, tripId: 1, owner: { type: 'trip' }, kind: 'url', title: id, relPath: null, url: 'https://example.com/', mime: null, byteSize: null, ...over,
});
const stateWith = (attachments) => ({ ...V2.EMPTY_PROPLUS_STATE_V2, attachments });

// 受け入れる値 → 保存する値（href）→ 一覧に出すホスト名
const ACCEPT = [
  ['https://example.com', 'https://example.com/', 'example.com'],
  ['https://example.com/', 'https://example.com/', 'example.com'],
  ['HTTPS://EXAMPLE.COM/Path', 'https://example.com/Path', 'example.com'],
  ['Https://Example.Com/a?b=C#D', 'https://example.com/a?b=C#D', 'example.com'],
  ['https://example.com:8443/x', 'https://example.com:8443/x', 'example.com:8443'],
  ['https://example.com:443/x', 'https://example.com/x', 'example.com'],
  ['https://example.com./x', 'https://example.com./x', 'example.com.'],
  ['https://1.2.3.4/', 'https://1.2.3.4/', '1.2.3.4'],
  ['https://192.168.0.1:8080/a', 'https://192.168.0.1:8080/a', '192.168.0.1:8080'],
  ['https://0177.0.0.1/', 'https://127.0.0.1/', '127.0.0.1'],
  ['https://xn--r8jz45g.jp/', 'https://xn--r8jz45g.jp/', 'xn--r8jz45g.jp'],
  ['https://a.b-c.example/', 'https://a.b-c.example/', 'a.b-c.example'],
  ['https://example.com/a b'.replace(' ', '%20'), 'https://example.com/a%20b', 'example.com'],
  [`https://example.com/${cp(0xfc)}`, 'https://example.com/%C3%BC', 'example.com'],
  ['https://example.com/a/../b', 'https://example.com/b', 'example.com'],
  ['https://example.com/#javascript:alert(1)', 'https://example.com/#javascript:alert(1)', 'example.com'],
  ['https://example.com/?u=http://evil.example/', 'https://example.com/?u=http://evil.example/', 'example.com'],
  ['https://example.com/?a@b', 'https://example.com/?a@b', 'example.com'],
  ['https://example.com/x@y', 'https://example.com/x@y', 'example.com'],
];

// 断る値（理由つき）
const REJECT = [
  ['空', ''],
  ['https: の後ろの / が無い', 'https:example.com'],
  ['https: の後ろの / が1つ', 'https:/x'],
  ['https: の後ろの / が3つ', 'https:///x'],
  ['https: の後ろが \\\\', `https:${BS}${BS}evil.example`],
  ['https: の後ろが \\', `https:${BS}evil.example`],
  ['https:// の後ろが無い', 'https://'],
  ['ホストが空（ポートだけ）', 'https://:443/'],
  ['https: の後ろが //// ', 'https:////evil.example/'],
  ['http', 'http://example.com/'],
  ['javascript', 'javascript:alert(1)'],
  ['# から始まる javascript', '#javascript:alert(1)'],
  ['相対', '/proplus'],
  ['// から始まる', '//example.com/'],
  ['スキームが無い', 'example.com'],
  ['全角のスキーム', `${cp(0xff48)}ttps://example.com/`],
  ['前に空白', ' https://example.com/'],
  ['後ろに空白', 'https://example.com/ '],
  ['ホストの中に空白', 'https://exa mple.com/'],
  ['パスの中に空白', 'https://example.com/a b'],
  ['パスの中にタブ', 'https://example.com/a\tb'],
  ['末尾にタブ', 'https://example.com/\t'],
  ['ホストの中に改行', 'https://exam\nple.com/'],
  ['パスの中に CRLF', 'https://example.com/a\r\nb'],
  ['末尾に改行', 'https://example.com/\n'],
  ['NUL', 'https://example.com/\u0000'],
  ['DEL', `https://example.com/${cp(0x7f)}`],
  ['C1 制御文字', `https://example.com/${cp(0x85)}`],
  ['NBSP', `https://example.com/${cp(0xa0)}`],
  ['全角の空白', `https://example.com/${cp(0x3000)}`],
  ['行の区切り U+2028', `https://example.com/${cp(0x2028)}`],
  ['幅の無い文字（ホスト）', `https://exa${cp(0x200b)}mple.com/`],
  ['幅の無い文字（パス）', `https://example.com/a${cp(0x200b)}b`],
  ['ZWJ', `https://exa${cp(0x200d)}mple.com/`],
  ['BOM', `https://exa${cp(0xfeff)}mple.com/`],
  ['ソフトハイフン', `https://exa${cp(0xad)}mple.com/`],
  ['右から左への上書き', `https://example.com/${cp(0x202e)}gpj.exe`],
  ['ソフトハイフン（パス）', `https://example.com/a${cp(0xad)}b`],
  ['BOM（パス）', `https://example.com/a${cp(0xfeff)}b`],
  ['ZWJ（パス）', `https://example.com/a${cp(0x200d)}b`],
  ['アラビア文字の印 U+061C（パス）', `https://example.com/a${cp(0x61c)}b`],
  ['モンゴル語の母音の区切り U+180E（パス）', `https://example.com/a${cp(0x180e)}b`],
  ['単語の結合子 U+2060（パス）', `https://example.com/a${cp(0x2060)}b`],
  ['方向の孤立 U+2066（パス）', `https://example.com/a${cp(0x2066)}b`],
  ['行の区切り U+2029（パス）', `https://example.com/a${cp(0x2029)}b`],
  ['ホストの最後が -（ラベル）', 'https://a-.example.com/'],
  ['ホストのラベルの先頭が -', 'https://example.-com/'],
  ['ホストが . だけ', 'https://./'],
  ['ホストが .. だけ', 'https://../'],
  ['\\ がパスにある', `https://example.com${BS}x`],
  ['\\ がパスの中にある', `https://example.com/a${BS}b`],
  ['userinfo（ユーザーとパスワード）', 'https://user:pass@host.example/'],
  ['userinfo（ユーザーだけ）', 'https://user@host.example/'],
  ['userinfo（@ だけ）', 'https://@example.com/'],
  ['見せかけのホスト（@）', 'https://good.example@evil.example/'],
  ['見せかけのホスト（\\@）', `https://good.example${BS}@evil.example/`],
  ['見せかけのホスト（:@）', 'https://good.example:80@evil.example/'],
  ['キリル文字のホスト', `https://ex${cp(0x430)}mple.com/`],
  ['日本語のホスト', `https://${cp(0x4f8b)}${cp(0x3048)}.jp/`],
  ['全角のピリオド', `https://example${cp(0x3002)}com/`],
  ['% を含むホスト', 'https://%65xample.com/'],
  ['% を含むホスト（2）', 'https://exam%70le.com/'],
  ['IPv6', 'https://[::1]/'],
  ['IPv6（ポートつき）', 'https://[2001:db8::1]:8443/'],
  ['空のポート', 'https://example.com:/'],
  ['ポートが数字でない', 'https://example.com:80a/'],
  ['ポートが大きすぎる', 'https://example.com:65536/'],
  ['ポートが 6 桁', 'https://example.com:000080/'],
  ['先頭が -', 'https://-example.com/'],
  ['末尾が -', 'https://example.com-/'],
  ['先頭が .', 'https://.example.com/'],
  ['.. を含むホスト', 'https://example..com/'],
  ['_ を含むホスト', 'https://exa_mple.com/'],
  ['* を含むホスト', 'https://*.example.com/'],
  ['文字列でない（null）', null],
  ['文字列でない（undefined）', undefined],
  ['文字列でない（数）', 42],
  ['文字列でない（オブジェクト）', {}],
  ['文字列でない（URL オブジェクト）', new URL('https://example.com/')],
];

test('URL の規則：受け入れる値の表（保存する値＝href）', () => {
  for (const [input, href] of ACCEPT) {
    assert.equal(Attachments.normalizeHttpsUrl(input), href, input);
    assert.equal(Attachments.isHttpsUrl(input), true, input);
    // href は何度通しても変わらない（保存した値を読み直して開いても同じ）
    assert.equal(Attachments.normalizeHttpsUrl(href), href, `冪等: ${href}`);
  }
});

test('URL の規則：断る値の表（検品の値：https:example.com・https:/x・https:///x・https:\\\\host・タブと改行・userinfo・見せかけのホスト・キリル文字・幅の無い文字・%65xample・IPv6・ポート・空白）', () => {
  for (const [why, input] of REJECT) {
    assert.equal(Attachments.normalizeHttpsUrl(input), null, why);
    assert.equal(Attachments.isHttpsUrl(input), false, why);
    assert.equal(Attachments.httpsUrlHost(input), null, why);
    assert.equal(S.urlHost(input), null, why);
  }
});

test('URL の規則：href を作り直しても規則に通る物だけが通る（href が userinfo・IPv6・% を持たない）', () => {
  for (const [input] of ACCEPT) {
    const href = Attachments.normalizeHttpsUrl(input);
    const u = new URL(href);
    assert.equal(u.protocol, 'https:');
    assert.equal(u.username, '');
    assert.equal(u.password, '');
    assert.equal(/^[A-Za-z0-9.-]+$/.test(u.hostname), true, `ホストが ASCII だけ: ${u.hostname}`);
    assert.equal(u.href, href);
  }
});

test('URL の長さ：上限は直した後の href で見る（ちょうどは通る・1つ超えは断る。元の文字数では見ない）', () => {
  const max = Limits.attachmentUrlMax;
  const head = 'https://example.com/';
  const ok = (u) => Attachments.isHttpsUrl(u);
  assert.equal(ok(head + 'a'.repeat(max - head.length)), true, 'ちょうど');
  assert.equal(ok(head + 'a'.repeat(max - head.length + 1)), false, '1つ超え');
  assert.equal(ok(head + 'a'.repeat(max - head.length - 1)), true, '1つ手前');
  // 元の文字列は上限を超えていても、直した後（既定のポート 443 が消える）で上限に収まれば通る
  const withPort = 'https://example.com:443/' + 'a'.repeat(max - head.length);
  assert.equal(withPort.length, max + 4);
  assert.equal(ok(withPort), true, '直した後で ちょうど');
  assert.equal(Attachments.normalizeHttpsUrl(withPort).length, max);
  assert.equal(ok(withPort + 'a'), false, '直した後で 1つ超え');
  // 絵文字は href で 12 文字（%F0%9F%98%80）に増える：元の文字列が上限以内でも、直した後が超えれば断る
  const fit = Math.floor((max - head.length) / 12);
  const emoji = (n) => head + cp(0x1f600).repeat(n);
  assert.equal(ok(emoji(fit)), true);
  assert.equal(Attachments.normalizeHttpsUrl(emoji(fit)).length, head.length + fit * 12);
  assert.equal(ok(emoji(fit + 1)), false);
  assert.equal(Array.from(emoji(fit + 1)).length < max, true, '元のコードポイント数は上限より少ない');
  // 巨大な文字列は断る（形の検査へ進まない）
  assert.equal(ok('https://example.com/' + 'a'.repeat(max * 20)), false);
});

test('保存する値＝開く値＝href：core の addAttachment・操作（trim して href）・詳細の開く先・開く直前（canOpen・open へ渡す値）が同じ', async () => {
  const s0 = deepFreeze(stateWith([]));
  const ctx = () => ({ ...clock(), t: tJa });
  for (const [input, href] of ACCEPT) {
    // core：href を保存する
    const r = Attachments.addAttachment(s0, { tripId: 1, owner: { type: 'trip' }, kind: 'url', title: 't', url: input }, clock());
    assert.equal(r.ok, true, input);
    assert.equal(r.value.url, href, `core の保存: ${input}`);
    // 操作：前後の空白を除いてから core へ。保存する値は href
    const op = O.buildSaveUrlOp({ tripId: 1, owner: { type: 'trip' }, draft: { title: 't', url: `  ${input}  ` } })(s0, ctx());
    assert.equal(op.ok, true, input);
    assert.equal(op.value.url, href, `操作の保存: ${input}`);
    // 下書きの検査（画面）：通る
    assert.equal(S.checkAttachmentDraft({ title: 't', url: `  ${input}  ` }, 'url').canSave, true, input);
    // 詳細：開く先 = href・出す文字 = href
    const d = S.buildAttachmentDetail(att('u', { url: op.value.url }), S.ATTACHMENT_ACTIONS_ALL);
    assert.equal(d.openUrl, href);
    assert.equal(d.urlText, href);
    assert.equal(d.openRefused, false);
    // 保存していない元の文字で詳細を作っても、開く先は href
    assert.equal(S.buildAttachmentDetail(att('u', { url: input }), S.ATTACHMENT_ACTIONS_ALL).openUrl, href);
    // 開く直前：canOpen・open へ渡すのは href
    const calls = [];
    const outcome = await S.openHttpsUrl({ canOpen: async (u) => { calls.push(['can', u]); return true; }, open: async (u) => { calls.push(['open', u]); } }, input);
    assert.equal(outcome, 'opened');
    assert.deepEqual(calls, [['can', href], ['open', href]], input);
  }
});

test('断る値は、保存も下書きも開く直前も同じく断る（理由は urlInvalid）', async () => {
  const s0 = deepFreeze(stateWith([]));
  const ctx = () => ({ ...clock(), t: tJa });
  for (const [why, input] of REJECT) {
    if (typeof input !== 'string') continue;
    const r = Attachments.addAttachment(s0, { tripId: 1, owner: { type: 'trip' }, kind: 'url', title: 't', url: input }, clock());
    assert.equal(r.ok, false, why);
    assert.deepEqual(r.issues.map((i) => i.code), ['attachment.urlInvalid'], why);
    const calls = [];
    assert.equal(await S.openHttpsUrl({ canOpen: async () => { calls.push('can'); return true; }, open: async () => { calls.push('open'); } }, input), 'invalid', why);
    assert.equal(calls.length, 0, `通らない値は canOpen も open も呼ばない: ${why}`);
    // 画面の下書き：前後の空白を除いても通らない物は断る（前後だけに空白がある物は下で別に確かめる）
    if (input === input.trim()) {
      const op = O.buildSaveUrlOp({ tripId: 1, owner: { type: 'trip' }, draft: { title: 't', url: input } })(s0, ctx());
      assert.equal(op.ok, false, why);
      assert.equal(S.checkAttachmentDraft({ title: 't', url: input }, 'url').canSave, input === '' ? false : false, why);
    }
  }
  // 前後だけの空白：core は断る（trim は画面の側）。下書き・操作は trim してから core の規則に当てる
  assert.equal(Attachments.isHttpsUrl('  https://example.com/  '), false);
  assert.equal(S.checkAttachmentDraft({ title: 't', url: '  https://example.com/  ' }, 'url').canSave, true);
  assert.equal(O.buildSaveUrlOp({ tripId: 1, owner: { type: 'trip' }, draft: { title: 't', url: '  https://example.com/  ' } })(s0, ctx()).value.url, 'https://example.com/');
  // trim しても断る物（中に空白）
  assert.equal(S.checkAttachmentDraft({ title: 't', url: '  https://exa mple.com/  ' }, 'url').canSave, false);
});

test('一覧・詳細のホスト名＝開く先（href）のホスト名：userinfo・\\・ポート・大文字・末尾のドット・IP の値', () => {
  for (const [input, href, host] of ACCEPT) {
    assert.equal(S.urlHost(input), host, input);
    assert.equal(S.urlHost(href), host, `href から: ${href}`);
    assert.equal(S.urlHost(input), new URL(href).host, `開く先のホスト名と同じ: ${input}`);
    const rows = S.buildAttachmentRows(stateWith([att('u', { url: input })]), 1, { type: 'trip' });
    assert.equal(rows[0].host, host, `一覧: ${input}`);
    assert.equal(rows[0].host, new URL(S.buildAttachmentDetail(att('u', { url: input }), S.ATTACHMENT_ACTIONS_ALL).openUrl).host, `一覧のホスト = 開く先のホスト: ${input}`);
  }
  // 大文字は小文字で出す（split('/')[2] の素の切り出しでは大文字のまま）
  assert.equal(S.urlHost('https://Example.COM/a'), 'example.com');
  // 既定のポート 443 は出さない（開く先の href にも無い）
  assert.equal(S.urlHost('https://example.com:443/a'), 'example.com');
  // ポートは出す
  assert.equal(S.urlHost('https://example.com:8443/a'), 'example.com:8443');
  // 末尾のドットはそのまま
  assert.equal(S.urlHost('https://example.com./a'), 'example.com.');
  // IP（10 進以外の書き方は href で 10 進になり、その host を出す）
  assert.equal(S.urlHost('https://0x7f.0.0.1/'), '127.0.0.1');
  assert.equal(S.urlHost('https://2130706433/'), '127.0.0.1');
  // userinfo・\\ で見せかけたホストは、ホスト名を出さない（そもそも保存も開くのも断る）
  for (const bad of ['https://good.example@evil.example/', `https://good.example${BS}@evil.example/`, 'https://good.example:80@evil.example/', `https://good.example${BS}.evil.example/`, 'https://user:pass@good.example/']) {
    assert.equal(S.urlHost(bad), null, bad);
    assert.equal(S.buildAttachmentRows(stateWith([att('u', { url: bad })]), 1, { type: 'trip' })[0].host, null, `一覧: ${bad}`);
  }
  // URL でない行・null
  assert.equal(S.buildAttachmentRows(stateWith([att('f', { kind: 'image', url: null, relPath: 'attachments/f.png', byteSize: 5 })]), 1, { type: 'trip' })[0].host, null);
  assert.equal(S.urlHost(null), null);
});

test('保存してある古い値（今の規則に通らない）：一覧・詳細には出るが、開くのは理由つきで断る（落ちない）', async () => {
  const LEGACY = [
    `https://good.example${BS}@evil.example/`, 'https://good.example@evil.example/', `https://ex${cp(0x430)}mple.com/`, 'https:///x', 'https:example.com',
    `https://${cp(0x4f8b)}${cp(0x3048)}.jp/`, 'https://exa mple.com/', 'https://%65xample.com/', 'http://example.com/', 'javascript:alert(1)', '',
  ];
  for (const url of LEGACY) {
    const a = att('old', { url });
    const row = S.buildAttachmentRows(stateWith([a]), 1, { type: 'trip' })[0];
    assert.equal(row.host, null, `ホストは出さない: ${url}`);
    assert.equal(row.attachment, a, '行は一覧に残る');
    const d = S.buildAttachmentDetail(a, S.ATTACHMENT_ACTIONS_ALL);
    assert.equal(d.openUrl, null, `開く先は無い: ${url}`);
    assert.equal(d.openRefused, true, url);
    assert.equal(d.urlText, url, '保存してある文字のまま出す');
    assert.equal(d.canDelete, true, '削除はできる');
    const calls = [];
    assert.equal(await S.openHttpsUrl({ canOpen: async () => { calls.push('can'); return true; }, open: async () => { calls.push('open'); } }, url), 'invalid');
    assert.equal(calls.length, 0);
  }
  // url が文字列でない壊れた行でも落ちない
  const broken = S.buildAttachmentDetail(att('b', { url: null }), S.ATTACHMENT_ACTIONS_ALL);
  assert.deepEqual([broken.openUrl, broken.urlText, broken.openRefused], [null, null, true]);
  // 種類が URL でない行は、URL の欄を持たない
  const image = S.buildAttachmentDetail(att('i', { kind: 'image', url: 'https://example.com/', relPath: 'attachments/i.png', byteSize: 5 }), S.ATTACHMENT_ACTIONS_ALL);
  assert.deepEqual([image.openUrl, image.urlText, image.openRefused], [null, null, false]);
  // 通る行は断らない
  assert.equal(S.buildAttachmentDetail(att('ok'), S.ATTACHMENT_ACTIONS_ALL).openRefused, false);
  // 断る理由の文は 13 言語にある
  for (const lang of Object.keys(DICTIONARIES)) {
    assert.equal(typeof DICTIONARIES[lang]['proplus.attachments.error.openRefused'], 'string', lang);
  }
});

test('文言：URL の言い方は ko・zh-Hans・zh-Hant でも「URL」（同じ画面の add.url・error.urlInvalid と揃える）。en の上限の文は「Up to {max} attachments per item」', () => {
  for (const lang of ['ko', 'zh-Hans', 'zh-Hant']) {
    assert.equal(DICTIONARIES[lang]['proplus.attachments.field.url'], 'URL', lang);
    assert.equal(DICTIONARIES[lang]['proplus.attachments.kind.url'], 'URL', lang);
  }
  assert.equal(DICTIONARIES.en['proplus.attachments.error.tooManyForOwner'], 'Up to {max} attachments per item');
});

test('詳細の画面：保存してある文字（urlText）を出し、開けない古い値には理由を出す（開くボタンは開く先がある時だけ）', () => {
  const text = fs.readFileSync('src/app/proplus/attachments-detail.tsx', 'utf8');
  assert.ok(text.includes("{detail.urlText !== null && <ThemedText selectable>{detail.urlText}</ThemedText>}"));
  assert.ok(text.includes("{detail.openRefused && <Notice tone=\"danger\">{t('proplus.attachments.error.openRefused')}</Notice>}"));
  assert.ok(text.includes("{openUrl !== null && <PrimaryButton"), '開くボタンは開く先がある時だけ');
});
