/**
 * 横断検索（W-12。設計書 §5-6）。
 */
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

register('./ts-resolve-hook.mjs', import.meta.url);
const Q = await import('./proplus-search-core.ts');
const { clock, Lists, Notes, Reminders, Attachments, seeded, Limits, V2 } = await import('./proplus-v2-fixtures.mjs');

function fixture() {
  const c = clock();
  let { s } = seeded(c);
  s = { ...s, places: [{ ...s.places[0], name: 'ＣＡＦÉ Ｍüller', memo: '' }], events: [{ ...s.events[0], title: 'Dinner', memo: 'ワイン🍷の店' }] };
  s = Notes.addNote(s, { tripId: 1, title: '行きたい所', body: '東京タワー\nＳｋｙ　Ｔｒｅｅ' }, c).state;
  s = Lists.addListItem(s, { listKind: 'shopping', tripId: null, title: 'チョコレート', memo: 'ＬＩＮＤＴ' }, c).state;
  s = Lists.addListItem(s, { listKind: 'packing', tripId: 2, title: 'Charger' }, c).state;
  s = Reminders.addReminder(s, { tripId: 1, target: { type: 'none' }, title: 'パスポートを確認', trigger: { kind: 'absolute', atLocal: '2026-12-20T09:00', tz: 'UTC' } }, c).state;
  s = Attachments.addAttachment(s, { tripId: 1, owner: { type: 'trip' }, kind: 'url', title: '公式サイト', url: 'https://Example.com/Paris', relPath: null }, c).state;
  return { s, c };
}
const ids = (g) => g.items.map((x) => x.id);

test('NFKC と大文字小文字：全角・半角・大小の違いで同じものが引ける', () => {
  const { s } = fixture();
  assert.equal(Q.searchProPlus(s, 'cafe').places.total, 0, 'é と e は別（アクセントは外さない）');
  assert.equal(Q.searchProPlus(s, 'cafÉ').places.total, 1, '大文字小文字を区別しない');
  assert.equal(Q.searchProPlus(s, 'CAFE'.replace('E', 'É')).places.total, 1);
  assert.equal(Q.searchProPlus(s, 'ｍüｌｌｅｒ').places.total, 1, '半角にした全角の語と、全角の入力');
  assert.equal(Q.searchProPlus(s, 'MÜLLER').places.total, 1);
  assert.equal(Q.searchProPlus(s, 'sky tree').notes.total, 1, '全角の空白・全角の英字');
  assert.equal(Q.searchProPlus(s, 'ｓｋｙ　ｔｒｅｅ').notes.total, 1);
  assert.equal(Q.searchProPlus(s, 'ﾁｮｺﾚｰﾄ').listItems.total, 1, '半角カナ');
  assert.equal(Q.searchProPlus(s, 'lindt').listItems.total, 1, 'メモも対象');
  assert.equal(Q.searchProPlus(s, '🍷').events.total, 1, '絵文字も部分一致');
  assert.equal(Q.searchProPlus(s, 'example.com/paris').attachments.total, 1, '添付は題名と URL');
  assert.equal(Q.searchProPlus(s, '公式').attachments.total, 1);
  assert.equal(Q.searchProPlus(s, 'パスポート').reminders.total, 1);
  assert.equal(Q.searchProPlus(s, '東京タワー').notes.total, 1, '本文');
});

test('空・空白だけの検索語は全部空・削除済みは出ない・旅行で絞れる', () => {
  const { s, c } = fixture();
  for (const q of ['', '   ', '　']) {
    const r = Q.searchProPlus(s, q);
    for (const g of Object.values(r)) assert.deepEqual(g, { items: [], total: 0 });
  }
  const note = s.notes[0];
  const deleted = { ...s, notes: s.notes.map((n) => ({ ...n, deletedAt: 'x' })) };
  assert.equal(Q.searchProPlus(deleted, '東京').notes.total, 0);
  assert.equal(Q.searchProPlus(s, 'charger').listItems.total, 1);
  assert.equal(Q.searchProPlus(s, 'charger', { tripId: 1 }).listItems.total, 0);
  assert.equal(Q.searchProPlus(s, 'charger', { tripId: 2 }).listItems.total, 1);
  assert.equal(Q.searchProPlus(s, 'チョコ', { tripId: 1 }).listItems.total, 0, '旅行に属さない買い物は旅行の絞りには出ない');
  void note; void c;
});

test('種類ごとに各50件まで・total は切る前の件数・新しい順', () => {
  assert.equal(Limits.searchPerKindMax, 50);
  const c = clock();
  let { s } = seeded(c);
  for (let i = 0; i < 70; i++) s = Lists.addListItem(s, { listKind: 'shopping', tripId: null, title: `item ${i}` }, c).state;
  const r = Q.searchProPlus(s, 'ITEM');
  assert.equal(r.listItems.total, 70);
  assert.equal(r.listItems.items.length, 50);
  const upd = r.listItems.items.map((i) => i.updatedAt);
  assert.deepEqual(upd, [...upd].sort().reverse());
  assert.equal(r.listItems.items[0].title, 'item 69');
  assert.deepEqual(ids(Q.searchProPlus(V2.EMPTY_PROPLUS_STATE_V2, 'x').events), []);
});

test('正規化の癖（独立検品 F・P4）：語末のシグマ ς は σ に揃え、i の後の結合ドット（İ の小文字化）は外す。設計に決めが無い点（ß と SS・アクセント）は変えない', () => {
  const N = Q.normalizeForSearch;
  assert.equal(N('ΟΣ'), 'οσ', '語末の Σ は ς に小文字化されるが σ に揃える');
  assert.equal(N('ος'), 'οσ');
  assert.equal(N('ΟΣΑ'), 'οσα');
  assert.ok(N('ΟΣΑ').includes(Q.searchNeedle('ΟΣ')), 'ΟΣ は ΟΣΑ に当たる');
  assert.ok(Q.searchNeedle('ος') === 'οσ');
  assert.equal(N('İSTANBUL'), 'istanbul', 'İ は i + U+0307 に小文字化される。結合ドットを外す');
  assert.ok(N('İstanbul trip').includes(Q.searchNeedle('istanbul')));
  assert.ok(N('istanbul').includes(Q.searchNeedle('İSTANBUL')), '語が İ でも当たる');
  assert.equal(N('i̇'), 'i');
  assert.equal(N('q̇'), 'q̇', 'i 以外の後の結合ドットは外さない（i の後だけ）');
  // 設計に決めが無いので変えない点（今の動きを保つ）
  assert.equal(N('STRASSE'), 'strasse');
  assert.equal(N('straße').includes('strasse'), false, 'ß と SS は同一視しない');
  assert.equal(N('Café').includes('cafe'), false, 'アクセントは同一視しない');
  assert.equal(N('café'), N('café'), 'é の合成・分解の違いは NFKC で同じ');
  const { s } = fixture();
  const s2 = { ...s, events: [{ ...s.events[0], title: 'İSTANBUL ΟΣΑ', memo: '' }] };
  assert.equal(Q.searchProPlus(s2, 'istanbul').events.total, 1);
  assert.equal(Q.searchProPlus(s2, 'ΟΣ').events.total, 1);
  assert.equal(Q.searchProPlus(s2, 'ος').events.total, 1);
});
