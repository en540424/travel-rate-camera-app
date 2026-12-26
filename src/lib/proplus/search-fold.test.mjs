/**
 * H-X82 ④：`cafe` と `Café`・`ß` と `ss` を同じ物として探す。記号は片方に無い時だけ同じにする。日本語の濁点・ハングル・タイ文字は変えない。
 */
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

register('./ts-resolve-hook.mjs', import.meta.url);
globalThis.__DEV__ = false;
const Q = await import('./proplus-search-core.ts');
const T = await import('./search-terms-core.ts');
const S = await import('./search-screen-core.ts');
const V = await import('./proplus-v2-core.ts');
const H = await import('../../db/queries/history-search.ts');

const hit = (q, text, lang = 'en') => T.matchSearchFields([text], Q.parseSearchQuery(q, lang)) !== null;

test('片方に記号が無ければ同じ（前後どちらの向きも）。違う記号どうしは別のまま', () => {
  const same = [['cafe', 'Café'], ['Café', 'cafe'], ['cafe', 'CAFE\u0301'], ['strasse', 'Straße'], ['Straße', 'STRASSE'], ['muller', 'Müller'], ['garcon', 'garçon'], ['ma', 'má'], ['má', 'ma'], ['pho', 'phở'], ['ha noi', 'Hà Nội'], ['da nang', 'Đà Nẵng'], ['Đà Nẵng', 'da nang'], ['thu duc', 'Thủ Đức'], ['ha noi', 'HA\u0300 NO\u0323\u0302I']];
  for (const [q, text] of same) assert.equal(hit(q, text), true, `${q} ${text}`);
  const different = [['má', 'mà'], ['bán', 'bàn'], ['pêche', 'péché'], ['がいど', 'かいと'], ['パン', 'ハン'], ['ハン', 'パン'], ['ป่า', 'ป้า'], ['까게', '가게'], ['ve', 'vx'], ['soren', 'søren'], ['phổ', 'phở'], ['Đà', 'Dả'], ['е', 'ё'], ['и', 'й'], ['α', 'ά'], ['ا', 'أ']];
  for (const [q, text] of different) assert.equal(hit(q, text), false, `${q} ${text}`);
});

test('語に分けた時も同じ（3 字以上の語）。語のままで当たる物は前のとおり', () => {
  assert.equal(hit('cafe paris', 'Café de Paris'), true);
  assert.equal(hit('paris strasse', 'Straße (Paris)'), true);
  assert.equal(hit('paris où', 'ou Paris'), false, '短い語は畳まない');
});

const T0 = '2026-12-20T00:00:00.000Z';
const note = (id, title, updatedAt = T0) => ({ id, tripId: 1, eventId: null, title, body: '', createdAt: T0, updatedAt, deletedAt: null });

test('並び：打ったとおりの行が、畳んで当たる行より先（件数の上限で前の行を押し出さない）', () => {
  const s = { ...V.EMPTY_PROPLUS_STATE_V2, notes: [note('old', 'cafe', T0), note('new', 'Café', '2026-12-21T00:00:00.000Z')] };
  assert.deepEqual(Q.searchProPlus(s, 'cafe', { language: 'en' }).notes.items.map((n) => n.id), ['old', 'new']);
});

test('抜粋の位置がずれない（前の ß・ss の途中で終わる・分解した é・絵文字）', () => {
  const pad = 'x'.repeat(20);
  const at = (text, q) => S.buildExcerpt(text, Q.searchNeedle(q));
  assert.equal(at(`${'ß'.repeat(20)} target tail`, 'target'), `…${'ß'.repeat(11)} target tail`);
  assert.equal(at(`${'ß'.repeat(20)} Café tail`, 'cafe'), `…${'ß'.repeat(11)} Café tail`);
  assert.equal(at(`${pad}Fuß${'y'.repeat(40)}`, 'fus'), `…${'x'.repeat(12)}Fuß${'y'.repeat(28)}…`);
  assert.equal(at(`${pad} cafe\u0301 ${'y'.repeat(40)}`, 'cafe').includes('cafe\u0301'), true);
  assert.equal(at(`🍷🍷 Straße`, 'strasse'), '🍷🍷 Straße');
  // 語に分けた抜粋（表に無い語＝アクセントを外す比べ方が付かない語）
  const span = S.buildTermExcerpt(`${'ß'.repeat(30)} Müller ${'y'.repeat(40)}`, Q.parseSearchQuery('zzz muller', 'en'));
  assert.equal(span, `…${'ß'.repeat(11)} Müller ${'y'.repeat(27)}…`);
});

test('記録のメモ：畳んで当たる行を足す。打ったとおりの行が先。SQL の下読みは畳んだ語', async () => {
  const row = (id, memo, created = `2026-01-01 00:00:${String(id).padStart(2, '0')}`) => ({ id, memo, trip_id: null, created_at: created, entry_date: null });
  const rows = [row(1, 'cafe'), row(2, 'Café'), row(3, 'CAFÉ crème')];
  assert.deepEqual(H.selectHistoryMemoHits(rows, 'cafe', 10, false).rows.map((r) => r.id), [1, 3, 2]);
  assert.deepEqual(H.selectHistoryMemoHits(rows, 'café', 10, false).rows.map((r) => r.id), [3, 2, 1]);
  assert.deepEqual(H.selectHistoryMemoHits(rows, 'cafe', 1, false).rows.map((r) => r.id), [1]);
  const likes = [];
  const db = { getAllAsync: async (sql, ...p) => { if (sql === H.HISTORY_MEMO_LIKE_SQL) likes.push(p[0]); return []; } };
  for (const q of ['café', 'Straße', 'cafe', '渋谷']) await H.searchHistoryMemo(db, q);
  assert.deepEqual(likes, ['%cafe%', '%strasse%', '%cafe%', '%渋谷%']);
});

const event = (id, kind, title) => ({ id, tripId: 1, kind, title, startsLocal: '2026-12-29T10:00', endsLocal: null, tz: 'Europe/Paris', allDay: false, placeId: null, memo: '', createdAt: T0, updatedAt: T0, deletedAt: null });
const NOW_MS = Date.parse('2026-12-20T00:00:00.000Z');

test('畳んだ一致が増えても、種類だけで出ていた予定は消えない（一覧の全体）', () => {
  for (const [q, lang, kind, word] of [['train', 'ja', 'transport', 'Entraînement'], ['train', 'en', 'transport', 'Entraînement'], ['cafe', 'en', 'meal', 'Caféhaus'], ['cafe', 'ja', 'meal', 'Caféhaus']]) {
    const events = [event('a', kind, '移動と食事'), event('b', kind, 'xyz')];
    const run = (list) => Q.searchProPlus({ ...V.EMPTY_PROPLUS_STATE_V2, events: list }, q, { language: lang, nowMs: NOW_MS }).events;
    const before = run(events);
    assert.deepEqual(before.items.map((e) => e.id), ['a', 'b'], `${q} ${lang}`);
    const after = run([...events, event('z', 'other', word)]);
    assert.deepEqual(after.items.map((e) => e.id), ['a', 'b', 'z'], `${q} ${lang}`);
    assert.equal(after.kindOnly, before.kindOnly);
  }
});

test('畳んで当たるだけの行は、分けた語で当たる行より後ろ（記録のメモ・Pro+ のデータ）', async () => {
  const row = (id, memo) => ({ id, memo, trip_id: 1, created_at: `2026-01-01 00:00:${String(id).padStart(2, '0')}`, entry_date: null });
  const rows = [row(1, 'Ticket museum'), row(2, 'travel pass'), row(3, 'beverage')];
  assert.deepEqual(H.selectHistoryMemoHits(rows, 'vé', 50, false, 'vi').rows.map((r) => r.id), [1, 3, 2]);
  const s = { ...V.EMPTY_PROPLUS_STATE_V2, notes: [note('t', 'Ticket museum'), note('p', 'travel pass', '2026-12-21T00:00:00.000Z')] };
  assert.deepEqual(Q.searchProPlus(s, 'vé', { language: 'vi' }).notes.items.map((n) => n.id), ['t', 'p']);
  // 60 件の畳んだだけの行が在っても、分けた語の行は 50 件から落ちない
  const many = [...Array.from({ length: 60 }, (_, i) => ({ ...row(1, `travel pass ${i}`), id: 100 + i, created_at: '2026-02-01 00:00:00' })), row(1, 'Ticket museum')];
  const db = {
    getAllAsync: async (sql, ...p) => {
      const like = (memo, x) => memo.toLowerCase().includes(x.replace(/^%|%$/g, ''));
      if (sql === H.HISTORY_MEMO_SCAN_SQL) return [];
      if (sql === H.HISTORY_MEMO_LIKE_SQL) return many.filter((r) => like(r.memo, p[0])).slice(0, p[1]);
      return many.filter((r) => p.slice(0, -1).some((x) => like(r.memo, x)));
    },
  };
  const found = await H.searchHistoryMemo(db, 'vé', 50, 'vi');
  assert.deepEqual([found.rows.length, found.rows[0].memo, found.hasMore], [50, 'Ticket museum', true]);
});

test('ベトナム語など（ơ・ư・đ・U+1E00〜）：記録のメモ・Pro+ のデータ・抜粋の位置。ラテン文字でない字は畳まない', async () => {
  const row = (id, memo) => ({ id, memo, trip_id: null, created_at: `2026-01-01 00:00:0${id}`, entry_date: null });
  const rows = [row(1, 'Phở bò ở Đà Nẵng'), row(2, 'pho bo'), row(3, 'Hà Nội')];
  assert.deepEqual(H.selectHistoryMemoHits(rows, Q.searchNeedle('pho'), 10, false).rows.map((r) => r.id), [2, 1]);
  assert.deepEqual(H.selectHistoryMemoHits(rows, Q.searchNeedle('da nang'), 10, false, 'vi').rows.map((r) => r.id), [1]);
  const likes = [];
  await H.searchHistoryMemo({ getAllAsync: async (sql, ...p) => { if (sql === H.HISTORY_MEMO_LIKE_SQL) likes.push(p[0]); return []; } }, 'Đà Nẵng');
  assert.deepEqual(likes, ['%da nang%']);
  const s = { ...V.EMPTY_PROPLUS_STATE_V2, notes: [note('v', 'Hà Nội')] };
  assert.equal(Q.searchProPlus(s, 'ha noi', { language: 'vi' }).notes.total, 1);
  // 打ったとおりの語で抜き出した物と同じ（位置がずれない）
  const long = `${'ở'.repeat(30)} Đà Nẵng ${'y'.repeat(40)}`;
  const excerpt = S.buildExcerpt(long, Q.searchNeedle('da nang'));
  assert.equal(excerpt, S.buildExcerpt(long, Q.searchNeedle('Đà Nẵng')));
  assert.ok(excerpt.startsWith(`…${'ở'.repeat(11)} Đà Nẵng y`), excerpt);
  const N = await import('./search-normalize-core.ts');
  for (const x of ['がぎぐげごぱ', '한국어', 'ภาษาไทย', 'مرحبا أإآ', 'άέήίόύώϊ', 'ёйії', 'øłæ']) assert.equal(N.foldForSearch(x.normalize('NFC')), x.normalize('NFC'), x);
});

test('畳んで当たるだけの予定しか無い時は「種類だけの一致」と扱わない（「zurich」で当たる「Zürich」は後ろへ回さない）', () => {
  const events = [event('a', 'other', 'Zürich HB'), event('b', 'meal', 'Zürich dinner')];
  const found = Q.searchProPlus({ ...V.EMPTY_PROPLUS_STATE_V2, events }, 'zurich', { language: 'en', nowMs: NOW_MS }).events;
  assert.equal(found.total, 2);
  assert.equal(found.kindOnly, undefined);
});

test('ơ・ư を畳む（tho→Cần Thơ・thu→Thư viện・uong→ƯƠNG）', () => {
  for (const [q, text] of [['tho', 'Cần Thơ'], ['thu', 'Thư viện'], ['uong', 'ƯƠNG'], ['can tho', 'CẦN THƠ']]) assert.equal(hit(q, text, 'vi'), true, `${q} ${text}`);
});

test('分解した文の抜粋は、端の字と記号を離さない（合成した文と同じ所で同じ字になる）', () => {
  for (const [head, tail] of [['ệ'.repeat(30), 'ồ'.repeat(40)], ['ở'.repeat(17), `x${'ấ'.repeat(33)}`], ['x' + 'ệ'.repeat(30), `xx${'ồ'.repeat(40)}`]]) {
    const whole = `${head} target ${tail}`;
    const apart = whole.normalize('NFD');
    const got = S.buildExcerpt(apart, Q.searchNeedle('target'));
    const inner = got.replace(/^…|…$/g, '');
    const at = apart.indexOf(inner);
    assert.ok(at >= 0);
    assert.ok(!/^\p{M}/u.test(inner), JSON.stringify(inner.slice(0, 3)));
    assert.ok(!/^\p{M}/u.test(apart.slice(at + inner.length)), 'ends inside a character');
  }
});
