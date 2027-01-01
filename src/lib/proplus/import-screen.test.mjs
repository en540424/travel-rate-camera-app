/**
 * PP-09-B「貼り付けて追加」の画面（設計書 pp09 §4-1・§7）。純粋関数（`import-screen-core`）の分かれ道と、画面を偽の部品で実行した結線・入口。
 * 期待の値はこのテストの中に独立に書く。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire, register } from 'node:module';
import { test } from 'node:test';

import { allowListViolations, readSource as readRepo, stripComments } from './proplus-static-sources.mjs';
import { findAll, loadExports, mountScreen, readSource, textOf, ProPlusErrorStub } from './schedule-screen-harness.mjs';
import { clock, seeded } from './proplus-v2-fixtures.mjs';

register('./ts-resolve-hook.mjs', import.meta.url);
const S = await import('./import-screen-core.ts');
const C = await import('./import-core.ts');
const Opened = await import('./opened-trip-core.ts');
const Flow = await import('./screen-flow-core.ts');
const Events = await import('./events-screen-core.ts');
const TripEvents = await import('./trip-events-core.ts');
const Common = await import('./edit-screen-common-core.ts');
const ItineraryScreen = await import('./itinerary-screen-core.ts');
const ItineraryDraft = await import('./itinerary-draft-core.ts');
const ItineraryRead = await import('./itinerary-read-core.ts');
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');
const { createTranslator, APP_LANGUAGES } = await import('../../i18n/i18n-core.ts');

const t = createTranslator(DICTIONARIES, 'ja');
const ctx = () => ({ ...clock(), t });
const G = 'https://maps.app.goo.gl/AbC123';
const G2 = 'https://maps.app.goo.gl/Zz9';
const A = 'https://maps.apple.com/place?id=1';

const BASE = { title: '', kind: 'sightseeing', allDay: false, date: '2026-12-08', time: '10:00', endTime: '', endDate: '', endsTz: '', tz: 'Asia/Tokyo', placeId: null, memo: '' };
const place = (id, o = {}) => ({
  id, name: o.name ?? `場所${id}`, lat: null, lng: null, coordSource: null, applePlaceId: null, memo: '', tripId: o.tripId ?? 1,
  createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z', deletedAt: o.deletedAt ?? null, mapUrl: o.mapUrl ?? null,
});
const context = (o = {}) => ({ entry: o.entry ?? 'schedule', eventBase: BASE, tripId: 1, places: o.places ?? [] });
const paste = (d, text, o, at = 0) => S.applyImportPatch(d, { kind: 'paste', text, context: context(o), at }, true);
const KEPT = 'proplus.mapLink.pasteKept';
const REPLACED = 'proplus.mapLink.replaced';
const use = (d, name) => S.applyImportPatch(d, { kind: 'useName', name }, true);
// 押しただけの記録を除いた下書き
const core = ({ burst, notices, ...rest }) => rest;
const edit = (d, patch) => S.applyImportPatch(d, { kind: 'form', patch }, true);
const pasted = (text = G, o) => paste(S.EMPTY_IMPORT_DRAFT, text, o);

test('入り口は固定の値 map だけが買い物マップ', () => {
  assert.equal(S.parseImportEntry('map'), 'map');
  for (const v of [undefined, null, '', 'MAP', 'schedule', ['map'], ['map', 'map'], 1]) assert.equal(S.parseImportEntry(v), 'schedule', JSON.stringify(v));
});

test('状態：予定の新規追加と同じ規則', () => {
  const base = { access: 'full', loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown: false, tripId: 1, openedGate: 'ready' };
  const kind = (o) => S.resolveImportEdit({ ...base, ...o }).kind;
  assert.equal(kind({}), 'form');
  assert.equal(kind({ access: 'hidden' }), 'hidden');
  assert.equal(kind({ access: 'upsell' }), 'upsell');
  assert.equal(kind({ access: 'read_only' }), 'denied');
  assert.equal(kind({ loadStatus: { status: 'loading' } }), 'loading');
  assert.equal(kind({ loadStatus: { status: 'blocked', reason: 'read_error' } }), 'blocked');
  assert.equal(kind({ deleteIncomplete: true }), 'blocked');
  assert.equal(kind({ saveUnknown: true }), 'writeBlocked');
  assert.equal(kind({ tripId: null }), 'noTrip');
  assert.equal(kind({ openedGate: 'loading' }), 'loading');
  assert.equal(kind({ openedGate: 'missing', tripId: null }), 'tripNotFound');
});

test('入力がある間は、書けなくなってもフォームを畳まない（触れない形にする）', () => {
  const form = { kind: 'form', mode: 'create', tripId: 1, editable: true, notice: null };
  assert.deepEqual(S.importScreenView(form, false), { kind: 'form', editable: true, lock: null });
  assert.deepEqual(S.importScreenView({ kind: 'hidden' }, true), { kind: 'hidden' });
  for (const kind of ['loading', 'blocked', 'upsell', 'denied', 'writeBlocked', 'tripNotFound', 'noTrip']) {
    assert.deepEqual(S.importScreenView({ kind }, false), { kind }, kind);
    assert.deepEqual(S.importScreenView({ kind }, true), { kind: 'form', editable: false, lock: { kind } }, kind);
  }
});

test('貼った文：無い／http／1 つ／複数', () => {
  const kind = (s) => S.analyzePasted(s).kind;
  assert.equal(kind('  \n'), 'empty');
  assert.equal(kind('駅前の店 https://example.com/'), 'none');
  assert.equal(kind('http://maps.app.goo.gl/AbC123'), 'http');
  assert.equal(kind(`店\n${G}`), 'one');
  assert.equal(kind(`${G} ${G}`), 'one');
  assert.equal(kind(`${G}\n${A}`), 'many');
  assert.equal(kind(`http://maps.app.goo.gl/x ${G}`), 'one');
});

test('複数の一覧：番号と手がかり（URL の文字を含まない）・名前の候補は選んだリンクの物', () => {
  const text = `寿司A\n東京都\n${G}\n${G2}\nそば屋B ${A}`;
  const list = S.linkChoices(text);
  assert.deepEqual(list.map((c) => [c.number, c.url, c.app, c.hint]), [[1, G, 'google', '寿司A'], [2, G2, 'google', null], [3, A, 'apple', 'そば屋B']]);
  assert.equal(list.some((c) => (c.hint ?? '').includes('http')), false);
  assert.equal(S.importNameCandidate(text, A), 'そば屋B');
  assert.equal(S.importNameCandidate(text, G2), null, '別の店の名前を出さない');
  assert.equal(S.importNameCandidate(text, null), null);
  assert.equal(S.importNameCandidate(`${G}\n後ろの店名`, G), null, 'リンクが先の並びは推測しない');
});

test('取り込み：1 つなら確認の欄・入力欄は空・名前は空で始まる・入り口で予定の既定が変わる', () => {
  const d = pasted(`店\n${G}`);
  assert.deepEqual([d.text, d.url, d.form.name, d.form.time, d.form.useEvent], ['', G, '', '', true]);
  assert.equal(S.importActiveForm(d), d.form);
  assert.equal(pasted(G, { entry: 'map' }).form.useEvent, false);
});

test('取り込み：手で打った文は離れた時だけ読む・打っている間は確認の欄を出さない・空のまま離れても消えない', () => {
  const typed = S.applyImportPatch(S.EMPTY_IMPORT_DRAFT, { kind: 'type', text: G }, true);
  assert.equal(typed.url, null);
  const done = S.applyImportPatch(typed, { kind: 'commit', context: context() }, true);
  assert.deepEqual([done.url, done.text], [G, '']);
  const retype = S.applyImportPatch(done, { kind: 'type', text: 'https://ma' }, true);
  assert.equal(S.importActiveForm(retype), null);
  assert.equal(S.applyImportPatch(done, { kind: 'commit', context: context() }, true), done);
  assert.equal(S.applyImportPatch(S.EMPTY_IMPORT_DRAFT, { kind: 'paste', text: G, context: null, at: 0 }, true), S.EMPTY_IMPORT_DRAFT);
});

test('貼り直し・選び直し：書いた物は残る。替わるのはリンクと場所の選びだけ', () => {
  const places = [place('p1', { mapUrl: A })];
  let d = pasted(G, { places });
  d = edit(d, { name: '名前', memo: 'メモ', time: '12:00', title: '題', useEvent: true, date: '2026-12-09' });
  const next = paste(d, A, { places });
  assert.deepEqual(next.form.placeChoice, { kind: 'existing', placeId: 'p1' });
  assert.equal(next.form.link.url, A);
  for (const k of ['name', 'memo', 'time', 'title', 'date']) assert.equal(next.form[k], d.form[k], k);
  // 見つからない文：前のリンクは登録できない。入力は残り、次に貼れば戻る
  const bad = S.applyImportPatch(S.applyImportPatch(next, { kind: 'type', text: '駅前' }, true), { kind: 'commit', context: context({ places }) }, true);
  assert.deepEqual([bad.url, bad.text, bad.form.name], [A, '駅前', '名前']);
  assert.equal(S.importActiveForm(bad), null);
  const emptied = S.applyImportPatch(S.applyImportPatch(bad, { kind: 'type', text: '' }, true), { kind: 'commit', context: context({ places }) }, true);
  assert.equal(S.importActiveForm(emptied), emptied.form, '欄を空に戻せば確認の欄が戻る');
  assert.equal(paste(bad, G, { places }).form.name, '名前');
  // 複数：今のリンクが入っていればそのまま、無ければ選ぶまで出さない
  assert.equal(paste(next, `${G2}\n${A}`, { places }).url, A);
  const many = paste(next, `${G}\n${G2}`, { places });
  assert.equal(many.url, null);
  const picked = S.applyImportPatch(many, { kind: 'pick', url: G2, context: context({ places }) }, true);
  assert.deepEqual([picked.url, picked.form.name, picked.form.memo, picked.form.placeChoice.kind], [G2, '名前', 'メモ', 'new']);
  assert.equal(S.applyImportPatch(many, { kind: 'pick', url: A, context: context() }, true), many, '文に無いリンクは選べない');
  // 同じリンクなら場所の選びを戻さない
  const keep = edit(pasted(A, { places }), { placeChoice: { kind: 'new' } });
  assert.equal(S.relinkForm(keep.form, keep.form.link, { tripId: 1, places }), keep.form);
});

test('触れない時は何も変えない', () => {
  const d = pasted(G);
  for (const patch of [{ kind: 'type', text: 'x' }, { kind: 'paste', text: A, context: context(), at: 0 }, { kind: 'commit', context: context() }, { kind: 'pick', url: G, context: context() }, { kind: 'form', patch: { name: 'x' } }]) {
    assert.equal(S.applyImportPatch(d, patch, false), d, patch.kind);
  }
  assert.equal(S.importHasInput(S.EMPTY_IMPORT_DRAFT), false);
  assert.equal(S.importHasInput({ ...S.EMPTY_IMPORT_DRAFT, text: ' ' }), false);
  assert.equal(S.importHasInput({ ...S.EMPTY_IMPORT_DRAFT, text: 'a' }), true);
  assert.equal(S.importHasInput(d), true);
});

const submitOf = (form, places = [], events = [], tripRange) => S.importSubmit({ form, tripId: 1, places, events, tripRange, t });

test('場所の選び：候補が消えても「今ある場所」を選んでいる間は出す・替わったリンクは理由を出す', () => {
  const places = [place('p1', { mapUrl: G, name: '元の店' })];
  const form = pasted(G, { places }).form;
  assert.deepEqual(S.importPlaceView(form, places, 1), { show: true, existing: places[0], issue: null });
  for (const gone of [[], [place('p1', { mapUrl: G, deletedAt: '2026-12-02T00:00:00.000Z' })], [place('p1', { mapUrl: G, tripId: 2 })]]) {
    assert.deepEqual(S.importPlaceView(form, gone, 1), { show: true, existing: null, issue: 'proplus.error.placeNotFound' });
    assert.equal(submitOf({ ...form, useEvent: false }, gone).nothingKey, null, '消えた時に「登録済み」と言わない');
  }
  const replaced = [place('p1', { mapUrl: A })];
  assert.equal(S.importPlaceView(form, replaced, 1).issue, 'proplus.mapLink.kept');
  assert.equal(S.importPlaceView(form, [place('p1')], 1).issue, null, 'リンクが消えただけなら足せる');
  assert.deepEqual(S.importPlaceView({ ...form, placeChoice: { kind: 'new' } }, [], 1), { show: false, existing: null, issue: null });
  assert.equal(S.importPlaceView({ ...form, placeChoice: { kind: 'new' } }, places, 1).show, true);
});

test('押した時：足りない所・同じ予定・期間の外・変わらない時', () => {
  const form = edit(pasted(G), { name: '' }).form;
  assert.ok(submitOf(form).errors.length > 0);
  const named = { ...form, name: '店' };
  assert.deepEqual([submitOf(named).errors, submitOf(named).duplicate, submitOf(named).warnings, submitOf(named).hasWork], [[], null, [], true]);
  const events = [{ id: 'e', tripId: 1, kind: 'meal', title: '店', startsLocal: '2026-12-08', endsLocal: null, tz: 'Asia/Tokyo', allDay: true, placeId: null, memo: '', createdAt: '', updatedAt: '', deletedAt: null }];
  assert.deepEqual(submitOf(named, [], events).duplicate, { title: '店', start: '2026-12-08' });
  assert.equal(submitOf({ ...named, useEvent: false }, [], events).duplicate, null);
  const range = { startDate: '2026-12-10', endDate: '2026-12-12' };
  assert.equal(submitOf(named, [], [], range).warnings.length, 1);
  assert.equal(submitOf({ ...named, useEvent: false }, [], [], range).warnings.length, 0);
  const places = [place('p1', { mapUrl: G })];
  const same = pasted(G, { places, entry: 'map' }).form;
  const r = submitOf(same, places);
  assert.deepEqual([r.hasWork, r.nothingKey], [false, 'proplus.import.alreadySaved']);
  assert.equal(submitOf({ ...same, useEvent: true }, places).nothingKey, null);
});

test('押せる条件：書ける・忙しくない・変わる物がある', () => {
  assert.deepEqual(S.importControls({ editable: true, busy: false, hasWork: true, blocked: false }), { fieldsEditable: true, saveEnabled: true });
  assert.equal(S.importControls({ editable: false, busy: false, hasWork: true, blocked: false }).saveEnabled, false);
  assert.equal(S.importControls({ editable: true, busy: true, hasWork: true, blocked: false }).saveEnabled, false);
  assert.equal(S.importControls({ editable: true, busy: false, hasWork: false, blocked: false }).saveEnabled, false);
  assert.equal(S.importControls({ editable: false, busy: false, hasWork: true, blocked: false }).fieldsEditable, false);
});

test('案内は打っている間は出さない。欄を離れた後・貼った後に出す。地図でない https の URL は添付も知らせる', () => {
  const issues = (d) => S.importTextIssues(d);
  const typed = S.applyImportPatch(S.EMPTY_IMPORT_DRAFT, { kind: 'type', text: 'https://example.com/menu' }, true);
  assert.deepEqual(issues(typed), []);
  const left = S.applyImportPatch(typed, { kind: 'commit', context: context() }, true);
  assert.deepEqual(issues(left), ['proplus.mapLink.none', 'proplus.import.toAttachment']);
  assert.deepEqual(issues(S.applyImportPatch(left, { kind: 'type', text: 'https://example.com/menus' }, true)), []);
  assert.deepEqual(issues(pasted('駅前の店')), ['proplus.mapLink.none']);
  assert.deepEqual(issues(pasted('http://maps.app.goo.gl/x')), ['proplus.mapLink.http']);
  assert.deepEqual(issues(pasted(G)), []);
});

test('貼り付けボタンが項目ごとに何度も呼ばれても、後のリンクの無い文で先のリンクを消さない・店名のある文を残す・1 回の押しの内は知らせない', () => {
  const first = pasted(`寿司A\n${G}`);
  for (const later of ['寿司A', 'https://example.com/', 'http://maps.app.goo.gl/x', '']) {
    const next = paste(first, later, undefined, 999);
    assert.deepEqual(core(next), core(first), later);
    assert.deepEqual(next.notices, [], later);
  }
  assert.equal(paste(first, G, undefined, 10).pasted, first.pasted);
  const many = pasted(`${G}\n${A}`);
  assert.deepEqual(core(paste(many, '店', undefined, 10)), core(many));
  // 先にリンクの無い文、後からリンク
  const late = paste(pasted('寿司A'), G, undefined, 10);
  assert.deepEqual([late.url, late.text, late.notices], [G, '', []]);
});

test('2 回目の貼り付け：前のリンクのまま・替えた、を知らせる', () => {
  const first = pasted(G);
  assert.deepEqual(first.notices, []);
  assert.deepEqual(paste(first, '駅前の店', undefined, 1000).notices, [KEPT]);
  const http = paste(first, 'http://maps.app.goo.gl/x', undefined, 1000);
  assert.deepEqual(http.notices, [KEPT, 'proplus.mapLink.http']);
  assert.deepEqual(paste(http, '店', undefined, 1100).notices, [KEPT, 'proplus.mapLink.http'], '1 回の押しの次の項目でも残る');
  assert.deepEqual(paste(first, 'https://example.com/', undefined, 5000).notices, [KEPT, 'proplus.import.toAttachment']);
  const other = paste(first, A, undefined, 5000);
  assert.deepEqual([other.url, other.notices], [A, [REPLACED]]);
  const list = paste(first, `${G2}\n${A}`, undefined, 5000);
  assert.deepEqual([list.url, list.notices], [null, []], 'まだ選んでいない間は「替えた」と言わない');
  assert.deepEqual(paste(list, '店', undefined, 5100).notices, []);
  const typedList = S.applyImportPatch(S.applyImportPatch(first, { kind: 'type', text: `${G2}\n${A}` }, true), { kind: 'commit', context: context() }, true);
  assert.deepEqual(typedList.notices, []);
  assert.deepEqual(paste(first, G, undefined, 5000).notices, []);
  // 1 回の押しの項目は、どちらの順でも「替えた」
  assert.deepEqual(paste(paste(first, '店', undefined, 5000), A, undefined, 5100).notices, [REPLACED]);
  assert.deepEqual(paste(paste(first, A, undefined, 5000), '店', undefined, 5100).notices, [REPLACED]);
  // 打ち始めたら消す
  assert.deepEqual(S.applyImportPatch(other, { kind: 'type', text: 'a' }, true).notices, []);
  const typed = S.applyImportPatch(S.applyImportPatch(first, { kind: 'type', text: A }, true), { kind: 'commit', context: context() }, true);
  assert.deepEqual(typed.notices, [REPLACED]);
  assert.deepEqual(S.applyImportPatch(pasted(`${G}\n${A}`), { kind: 'pick', url: A, context: context() }, true).notices, []);
});

test('欄に打ったままのリンクは、後からリンクの無い文を貼っても取り込む', () => {
  for (const start of [S.EMPTY_IMPORT_DRAFT, pasted(G)]) {
    const typed = S.applyImportPatch(start, { kind: 'type', text: A }, true);
    const next = paste(typed, '駅前の店', undefined, 5000);
    assert.deepEqual([next.url, next.text], [A, '']);
    // 前のリンクから替わった時は「替えた」、前のリンクが無ければ「そのまま」
    assert.deepEqual(next.notices, [start.url === null ? KEPT : REPLACED]);
    assert.deepEqual(paste(next, '住所', undefined, 5100).notices, next.notices, '1 回の押しの次の項目でも同じ');
  }
});

test('手がかりは迷う時は出さない：同じ行の複数・リンクが先・地図でない URL を挟む', () => {
  const hints = (text) => S.linkChoices(text).map((c) => c.hint);
  assert.deepEqual(hints(`寿司A ${G}、そば屋B ${G2}`), ['寿司A', 'そば屋B']);
  assert.deepEqual(hints(`寿司A ${G} ${G2}`), ['寿司A', null]);
  assert.deepEqual(hints(`${G}\n寿司A\n${G2}\nそば屋B`), [null, null]);
  assert.deepEqual(hints(`寿司A\nhttps://tabelog.example/1\nそば屋B\n${G}`), ['そば屋B']);
  assert.equal(S.importNameCandidate(`寿司A\nhttps://tabelog.example/1\nそば屋B\n${G}`, G), 'そば屋B');
  assert.deepEqual(hints(`寿司A\nhttps://tabelog.example/1\n${G}`), [null]);
  assert.deepEqual(hints(`寿司A https://tabelog.example/1 ${G}`), [null]);
  assert.deepEqual(hints(`寿司A\nwww.tabelog.example/1\n${G}`), [null]);
  assert.deepEqual(hints(`寿司A\n${G}\nhttps://tabelog.example/1\n${G2}`), ['寿司A', null]);
  assert.deepEqual(hints(`寿司A\n${G} 予約済み\n${G2}`), ['寿司A', null]);
});

test('手がかり：短縮リンクの直後に記号と日本語が続いても、次の店の頭の字が欠けない', () => {
  const second = (text) => S.linkChoices(text)[1]?.hint;
  for (const first of ['https://maps.apple/p/x1', G]) {
    for (const head of ['(そば屋B)', '（そば屋B）', '&そば屋B', '(&そば屋B', 'そば屋B']) {
      assert.equal(second(`寿司A ${first}${head} ${G2}`), head, `${first} ${head}`);
    }
  }
});

test('手がかり：長い URL は途中で切らない（URL の一部が次の手がかりにならない）', () => {
  for (const long of [
    'https://www.google.com/maps/place/%E5%AF%BF%E5%8F%B8/@35.681236,139.767125,17z/data=!3m1!4b1!4m6!3m5',
    'https://www.google.com/maps/search/?api=1&query=sushi(shibuya)&query_place_id=ChIJ_abc',
    'https://maps.apple.com/?q=%E5%AF%BF&ll=35.6,139.7&z=16',
  ]) {
    assert.deepEqual(S.linkChoices(`寿司A ${long} そば屋B ${G2}`).map((c) => c.hint), ['寿司A', 'そば屋B'], long);
  }
});

test('手がかり：リンクの中の https は数えない・区切りの記号で次の URL と分ける', () => {
  const hints = (text) => S.linkChoices(text).map((c) => c.hint);
  // URL の中の URL を別の 1 本と数えると、後から同じリンクの店名が付かない
  assert.deepEqual(hints(`寿司A https://www.google.com/maps?x=${G}\nそば屋B ${G}`), ['寿司A', 'そば屋B']);
  // 区切りの記号は前の塊に入れる（短縮の形は後ろの日本語を見て、残った `(` を外す）
  assert.deepEqual(hints(`寿司A https://maps.apple/p/x1(・${G2}`), ['寿司A', null]);
  // 地図でない URL の直後の URL は別の 1 本。飲み込むと、後ろの店名だけが出る
  assert.deepEqual(hints(`寿司A https://example.com/a,${G}\nそば屋B ${G2}`), [null, null]);
});

test('貼り付けの知らせ：選ぶ前の一覧でも「そのまま」は出る。http の案内は「そのまま」の時だけ', () => {
  const list = pasted(`${G}\n${G2}`);
  assert.deepEqual(paste(list, '駅前の店', undefined, 5000).notices, [KEPT]);
  const http = paste(pasted(G), 'http://maps.app.goo.gl/x', undefined, 5000);
  assert.deepEqual(paste(http, A, undefined, 5100).notices, [REPLACED]);
});

test('手がかりは店名のかっこを壊さない', () => {
  for (const name of ['Cafe X (Shibuya)', '寿司A（新宿店）', '【公式】寿司A']) assert.equal(S.importNameCandidate(`${name}\n${G}`, G), name);
  assert.deepEqual(S.linkChoices(`寿司A（新宿） ${G}、そば屋B（渋谷） ${G2}`).map((c) => c.hint), ['寿司A（新宿）', 'そば屋B（渋谷）']);
  assert.deepEqual(S.linkChoices(`寿司A <${G}> そば屋B <${G2}>`).map((c) => c.hint), ['寿司A', 'そば屋B']);
});

test('手がかり：見出しの付いた「リンクが先」の並びは出さない。1 つだけのリンクは後ろに文があっても出す', () => {
  assert.deepEqual(S.linkChoices(`行きたい店\n${G}\n寿司A\n${G2}\nそば屋B`).map((c) => c.hint), [null, null]);
  assert.deepEqual(S.linkChoices(`寿司A ${G}\nそば屋B ${G2} よろしく`).map((c) => c.hint), [null, null]);
  assert.equal(S.importNameCandidate(`店名\n${G}\n住所`, G), '店名');
});

test('欄にリンクの無い文字が残っていても、前のリンクを残す時は欄を空にして確認の欄を戻す', () => {
  const typed = S.applyImportPatch(S.applyImportPatch(pasted(G), { kind: 'type', text: '駅前' }, true), { kind: 'commit', context: context() }, true);
  const next = paste(typed, '住所', undefined, 5000);
  assert.deepEqual([next.text, next.url, next.notices], ['', G, [KEPT]]);
  assert.equal(S.importActiveForm(next), next.form);
  assert.equal(paste(pasted('駅前'), '住所', undefined, 5000).text, '住所', '前のリンクが無い時は欄に出す');
});

test('手がかり：URL の後ろに続く文は「後ろに文がある」・URL の一部は出さない', () => {
  const hints = (text) => S.linkChoices(text).map((c) => c.hint);
  assert.deepEqual(hints(`店リスト\n${G}\n寿司A\n${G2}そば屋B`), [null, null]);
  assert.deepEqual(hints(`店リスト\n${G}\n寿司A\n${G2},そば屋B`), [null, null]);
  assert.deepEqual(hints(`寿司A ${G},そば屋B ${G2}`), ['寿司A', 'そば屋B']);
  assert.deepEqual(hints(`寿司A ${G},${G2}`), ['寿司A', null]);
  assert.deepEqual(hints(`${G}\n寿司A\n${G2}`), [null, null]);
  assert.deepEqual(hints(`寿司A https://tabelog.example/1 そば屋B ${G}`), ['そば屋B']);
  const long = 'https://www.google.com/maps/place/寿司（駅前）/@35.6,139.7';
  assert.deepEqual(hints(`寿司A ${long} そば屋B ${G2}`), ['寿司A', 'そば屋B']);
  assert.equal(S.linkChoices(`寿司A ${long} そば屋B ${G2}`).length, 2);
});

test('場所の選び：旅行 1 に固定しない', () => {
  const places = [place('p7', { mapUrl: G, tripId: 7 })];
  const form = pasted(G, { places: [] }).form;
  assert.equal(S.importPlaceView(form, places, 7).existing, places[0]);
  assert.equal(S.importPlaceView({ ...form, placeChoice: { kind: 'existing', placeId: 'p7' } }, places, 7).issue, null);
});

test('手がかりは先頭 10,000 字だけを見る', () => {
  assert.deepEqual(S.linkChoices(`寿司A\n${G}`).map((c) => c.hint), ['寿司A']);
  assert.equal(S.importNameCandidate(`${'\n'.repeat(10000)}寿司A\n${G}`, G), null);
});

test('チップで入れた名前は別のリンクへ替えたら外す・手で打った名前は残す・題も付いて行く', () => {
  const places = [];
  const chip = use(pasted(`寿司A\n${G}`), '寿司A');
  assert.equal(C.linkFormTitle(chip.form, places), '寿司A');
  for (const next of [paste(chip, A, undefined, 5000), paste(paste(chip, `${G2}\n${A}`, undefined, 5000), A, undefined, 9000)]) {
    assert.deepEqual([next.form.link.url, next.form.name, C.linkFormTitle(next.form, places)], [A, '', '']);
  }
  const many = paste(chip, `${G2}\n${A}`, undefined, 5000);
  assert.equal(S.applyImportPatch(many, { kind: 'pick', url: G2, context: context() }, true).form.name, '');
  assert.equal(paste(chip, G, undefined, 5000).form.name, '寿司A', '同じリンクなら残す');
  const hand = edit(chip, { name: '手で打った名前' });
  assert.equal(paste(hand, A, undefined, 5000).form.name, '手で打った名前');
  assert.equal(paste(edit(edit(chip, { name: 'x' }), { name: '寿司A' }), A, undefined, 5000).form.name, '寿司A', '打ち直した名前は手の物');
});

test('添付の案内は、添付が受ける URL の時だけ', () => {
  const issues = (text) => S.importTextIssues(pasted(text));
  assert.deepEqual(issues('https://example.com/menu'), ['proplus.mapLink.none', 'proplus.import.toAttachment']);
  for (const text of ['https://', 'https://user:pw@example.com/', 'https:// example.com']) assert.deepEqual(issues(text), ['proplus.mapLink.none'], text);
});

test('名前が空で題が付いて行く間は、名前の誤りだけ', () => {
  const required = t('proplus.event.error.titleRequired');
  const form = pasted(G).form;
  assert.equal(submitOf(form).errors.length, 1);
  assert.equal(submitOf(form).errors.includes(required), false);
  assert.ok(submitOf({ ...form, title: '' }).errors.includes(required), '題を直して空にした時は出す');
});

test('保存中は場所の選びを出さない・理由がある間は押せない', () => {
  const places = [place('p1', { mapUrl: G })];
  const form = pasted(G, { places }).form;
  assert.deepEqual(S.importPlaceView(form, places, 1, true), { show: false, existing: null, issue: null });
  assert.equal(S.importControls({ editable: true, busy: false, hasWork: true, blocked: true }).saveEnabled, false);
});

// ─── 戻る時の確認（H-X50）───

const GUARD_SRC = readSource(new URL('../../hooks/use-discard-guard.ts', import.meta.url));
const KEYS = { title: 'proplus.import.discard.title', body: 'proplus.import.discard.body' };

/** 本物の hook を、偽の `usePreventRemove`・`Alert`・`navigation` で読み込む。呼ばれた引数を記録する */
function loadGuard(alerts) {
  const calls = [];
  const dispatched = [];
  const screenState = { focused: true };
  const module = loadExports(GUARD_SRC, {
    'expo-router': { useNavigation: () => ({ isFocused: () => screenState.focused, dispatch: (a) => dispatched.push(a) }) },
    'expo-router/react-navigation': { usePreventRemove: (active, callback) => calls.push({ active, callback }) },
    // 描かずに呼ぶので、外れた後の確かめ（unmount の後始末）は動かない。本物の動きは `src/utils/records-tab-nested.test.mjs`
    react: { useRef: (current) => ({ current }), useEffect: () => {} },
    '@/stores/record-name-handoff': { recordNameDropper: () => () => {} },
    'react-native': { Alert: { alert: (...a) => alerts.push(a) } },
    '@/i18n': { useT: () => t },
    // 外からのリンク向けの登録（描かずに呼ぶので、ここでは何もしない。動きは `src/utils/unsaved-link.test.mjs`）
    '@/hooks/use-unsaved-screen': { useUnsavedScreen: () => {} },
    // 確認は本物を、同じ偽の Alert で動かす（`[title, body, buttons]` を見る）
    '@/lib/discard-confirm': loadExports(readSource(new URL('../discard-confirm.ts', import.meta.url)), {
      'react-native': { Alert: { alert: (...a) => alerts.push(a) } },
      '@/i18n': { getT: () => t },
      '@/stores/unsaved-changes-store': { useUnsavedChangesStore: { getState: () => ({}) } },
    }),
  });
  return { module, calls, dispatched, screenState };
}

test('戻る時の確認：入力がある時だけ。空・空白だけ・保存の途中は出さない', () => {
  const need = (d, busy = false) => S.importLeaveNeedsConfirm(d, busy);
  const typed = (text) => S.applyImportPatch(S.EMPTY_IMPORT_DRAFT, { kind: 'type', text }, true);
  assert.equal(need(S.EMPTY_IMPORT_DRAFT), false);
  assert.equal(need(typed(' \n\u3000')), false);
  assert.equal(need(typed('駅前')), true, '打っただけで、リンクは未取り込み');
  assert.equal(need(typed(G)), true);
  assert.equal(need(pasted(G)), true);
  assert.equal(need(pasted(`${G}\n${G2}`)), true, '複数から選ぶ前');
  assert.equal(need(pasted(G), true), false);
  assert.equal(need(S.EMPTY_IMPORT_DRAFT, true), false);
});

test('戻る時の確認の hook：止めるかはそのまま渡す。呼ばれたら 1 回聞き、「破棄」だけが受け取った action を流す', () => {
  const alerts = [];
  const g = loadGuard(alerts);
  g.module.useDiscardGuard(false, KEYS);
  g.module.useDiscardGuard(true, KEYS);
  assert.deepEqual(g.calls.map((c) => c.active), [false, true]);
  assert.equal(alerts.length, 0, '呼んだだけでは聞かない');
  const action = { type: 'GO_BACK' };
  g.calls[1].callback({ data: { action } });
  assert.equal(alerts.length, 1);
  const [title, body, buttons] = alerts[0];
  assert.equal(title, '入力を破棄しますか？');
  assert.equal(body, t('proplus.import.discard.body'));
  assert.deepEqual(buttons.map((b) => [b.text, b.style]), [[t('itemEdit.alert.discard.keep'), 'cancel'], [t('itemEdit.alert.discard.confirm'), 'destructive']]);
  buttons[0].onPress?.();
  assert.equal(g.dispatched.length, 0, '「続ける」は何もしない');
  // 答えた後の Alert は閉じている。もう一度戻ると、新しい Alert が出る
  g.calls[1].callback({ data: { action } });
  alerts[1][2][1].onPress();
  assert.equal(g.dispatched.length, 1);
  assert.deepEqual(g.dispatched[0], { type: 'GO_BACK', source: undefined });
  assert.ok(Object.hasOwn(g.dispatched[0], 'source'), 'source の欄を明示して渡す（無いと画面の key が足される）');
});

test('戻る時の確認の hook：前面でない時の「破棄」は流さない（確認が重なっても 2 画面戻らない）', () => {
  const alerts = [];
  const g = loadGuard(alerts);
  g.module.useDiscardGuard(true, KEYS);
  g.calls[0].callback({ data: { action: { type: 'GO_BACK' } } });
  g.screenState.focused = false;
  alerts[0][2][1].onPress();
  assert.equal(g.dispatched.length, 0);
});

test('戻る時の確認のボタンの文：渡した画面だけ替わる（動きは同じ）', () => {
  const alerts = [];
  const g = loadGuard(alerts);
  g.module.useDiscardGuard(true, { ...KEYS, keep: 'common.cancel', leave: 'common.ok' });
  g.calls[0].callback({ data: { action: { type: 'GO_BACK' } } });
  const buttons = alerts[0][2];
  assert.deepEqual(buttons.map((b) => [b.text, b.style]), [[t('common.cancel'), 'cancel'], [t('common.ok'), 'destructive']]);
  buttons[1].onPress();
  assert.equal(g.dispatched.length, 1);
});

test('戻る時の確認の「破棄」：元の source はそのまま。聞いた後で前面でなくなった時は流さない。前面でない時に聞いた移りは流す', () => {
  const alerts = [];
  const g = loadGuard(alerts);
  g.module.useDiscardGuard(true, KEYS);
  const discard = (action) => { g.calls[0].callback({ data: { action } }); alerts.at(-1)[2][1].onPress(); };
  const pop = { type: 'POP', payload: { count: 1 }, source: 'import-key', target: 'stack-key' };
  discard(pop);
  assert.deepEqual(g.dispatched, [pop]);
  g.calls[0].callback({ data: { action: pop } });
  g.screenState.focused = false;
  alerts.at(-1)[2][1].onPress();
  assert.equal(g.dispatched.length, 1, '前面で聞いた後、前面でなくなったら何もしない');
  discard(pop);
  assert.equal(g.dispatched.length, 2, '上の画面から下タブへ移る時（聞いた時に前面でない）');
});

test('戻る時の確認の前提（本物の StackRouter）：直接開いた時の replace は、source が無ければ効き、画面の key が付くと変わらない', () => {
  const require = createRequire(import.meta.url);
  // 画面の dispatch は、渡した action の前に画面の key を source として足す。ライブラリが変わったら hook の直し方を見直す
  const cache = fs.readFileSync(require.resolve('expo-router/build/react-navigation/core/useNavigationCache.js'), 'utf8');
  assert.ok(cache.includes('navigation.dispatch({ source: route.key, ...action });'), 'expo-router の dispatch の形が変わった。use-discard-guard.ts の source: undefined を見直す');
  const { StackRouter } = require('expo-router/build/react-navigation/routers/StackRouter.js');
  const outer = { type: 'stack', key: 'root', index: 0, routeNames: ['(tabs)', 'proplus'], routes: [{ key: 'proplus-key', name: 'proplus' }], preloadedRoutes: [], stale: false };
  const apply = (passed) => StackRouter({}).getStateForAction(outer, { source: 'import-key', ...passed }, { routeNames: outer.routeNames, routeParamList: {}, routeGetIdList: {} });
  const replace = { type: 'REPLACE', target: 'root', payload: { name: '(tabs)', params: {} } };
  assert.equal(apply(replace), null, '画面の key が付くと、何も変わらない');
  assert.deepEqual(apply({ source: undefined, ...replace }).routes.map((r) => r.name), ['(tabs)']);
});

test('戻る時の確認と操作の流れ：戻る瞬間・保存の途中は聞かない。失敗した後は聞く', async () => {
  const draft = pasted(G);
  const flow = (o = {}) => {
    const log = { busy: false, backs: [] };
    const back = () => {
      log.backs.push(S.importLeaveNeedsConfirm(draft, log.busy));
      if (o.backThrows) throw new Error('back');
    };
    const tools = {
      gate: Flow.createBusyGate(), deferral: Flow.createLeaveDeferral(), readTrips: async () => [{ id: 1 }], isFocused: () => o.focused !== false,
      getStackIndex: () => 1, getFallback: () => '/proplus', back, replace: back, fallbackError: 'x', unavailableError: 'y',
      setBusy: (v) => { log.busy = v; }, setErrors: () => {}, setDeleting: () => {},
    };
    const run = (apply) => Flow.runApplyFlow(Flow.buildApplyFlowDeps(tools, apply, { leaveOnSuccess: true, requireTripId: 1 }));
    return { log, tools, run, need: () => S.importLeaveNeedsConfirm(draft, log.busy) };
  };
  const ok = flow();
  assert.equal(await ok.run(async () => ({ ok: true })), 'leave');
  assert.deepEqual([ok.log.backs, ok.need()], [[false], false], '成功：戻る瞬間も後も聞かない');

  const away = flow({ focused: false });
  assert.equal(await away.run(async () => ({ ok: true })), 'none');
  assert.deepEqual([away.log.backs, away.need()], [[], false], '預かり');
  Flow.resumeDeferredLeave(away.tools);
  assert.deepEqual(away.log.backs, [false], '前面に来て戻る時も聞かない');

  const failed = flow();
  assert.equal(await failed.run(async () => ({ ok: false })), 'failed');
  assert.deepEqual([failed.log.backs, failed.need()], [[], true]);

  const threw = flow({ backThrows: true });
  assert.equal(await threw.run(async () => ({ ok: true })), 'failed');
  assert.equal(threw.need(), true, '戻れずに残った時は聞く');

  const pending = flow();
  let finish;
  const running = pending.run(() => new Promise((r) => { finish = r; }));
  await new Promise((r) => setImmediate(r));
  assert.equal(pending.need(), false, '保存の途中');
  finish({ ok: false });
  await running;
  assert.equal(pending.need(), true);
});

// ─── 画面を実行する ───────────────────────────────────────────────────────────────

const SCREEN_PATH = 'src/app/proplus/import.tsx';
const SRC = readSource(new URL('../../app/proplus/import.tsx', import.meta.url));
// ハーネスは部品を展開しないので、親の返す `ImportForm` をそのまま呼ぶ入口に替える（フックは同じ並びで数える）
const EXPANDED = `${SRC.replace('export default function ImportScreen', 'function ImportScreen')}
export default function Expanded() { const el = ImportScreen(); return el.type(el.props); }
`;

function screen(o = {}) {
  const runs = [];
  const alerts = [];
  const state = {
    params: o.params ?? {}, access: o.access ?? 'full', busy: false, errors: [], deviceTz: 'Asia/Tokyo', nowMs: 1_000_000,
    data: o.data ?? { events: [], places: [] },
    activeTrip: 'activeTrip' in o ? o.activeTrip : { id: 1, name: '旅', started_at: '2026-12-08T00:00:00', ended_at: null },
    openedRows: o.openedRows,
  };
  const names = (...n) => Object.fromEntries(n.map((x) => [x, x]));
  const guard = loadGuard(alerts);
  state.requireOverrides = {
    '@/hooks/use-discard-guard': guard.module,
    'react-native': { ...names('ScrollView', 'View', 'Switch'), Alert: { alert: (...a) => alerts.push(a) } },
    '@/components/proplus/map-link-paste-button': names('MapLinkPasteButton'),
    '@/components/proplus/proplus-ui': { ProPlusError: ProPlusErrorStub, ...names('AccessNotice', 'Chip', 'Notice'), pp: { h2: 'h2', muted: 'muted', error: 'error' }, joinSubParts: (p) => p.filter(Boolean).join('・') },
    '@/components/ui/FormInput': names('FormInput'),
    '@/components/ui/KeyboardDoneBar': names('KeyboardDoneBar'),
    '@/hooks/use-proplus': { useProPlusAccess: () => state.access, useProPlusData: () => ({ data: state.data, loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown: state.saveUnknown === true }) },
    '@/hooks/use-apply-flow': { useApplyFlow: () => ({ busy: state.busy, errors: state.errors, deleting: false, run: (op, opts) => runs.push({ op, opts }) }) },
    '@/lib/proplus/edit-screen-common-core': Common,
    '@/lib/proplus/events-screen-core': Events,
    '@/lib/proplus/import-core': C,
    '@/lib/proplus/import-screen-core': S,
    '@/lib/proplus/opened-trip-core': Opened,
    '@/lib/proplus/screen-flow-core': Flow,
    '@/lib/proplus/trip-events-core': TripEvents,
    '@/components/proplus/itinerary-read-panel': names('ItineraryReadPanel'),
    '@/components/proplus/itinerary-review': names('ItineraryReview'),
    '@/lib/proplus/itinerary-screen-core': ItineraryScreen,
  };
  // PP-09-A の hook は本物を、公開フラグが偽の Build として動かす：中継も同意も呼ばれたら失敗する
  const forbidden = () => { throw new Error('公開フラグが偽の時は呼ばない'); };
  state.extendRequire = (map) => ({
    '@/hooks/use-itinerary-import': loadExports(readSource(new URL('../../hooks/use-itinerary-import.ts', import.meta.url)), {
      ...map,
      'react-native': { AppState: { addEventListener: () => ({ remove() {} }) } },
      '@/config/feature-flags': { SHOW_ITINERARY_IMPORT: false, DEV_PRO_PLUS_PREVIEW: false, PRO_PLUS_QA: false },
      '@/lib/ai/ai-gateway-client': { getAiGateway: forbidden },
      '@/lib/ai/ai-itinerary-consent': { hasAiItineraryConsent: forbidden, saveAiItineraryConsent: forbidden },
      '@/lib/proplus/itinerary-draft-core': ItineraryDraft,
      '@/lib/proplus/itinerary-read-core': ItineraryRead,
      '@/lib/proplus/itinerary-screen-core': ItineraryScreen,
      '@/lib/proplus/proplus-store-core': { newLocalId: forbidden },
    }),
  });
  const m = mountScreen(EXPANDED, state);
  const view = {
    state, runs, alerts, guard,
    // 描き直して、戻るを止めるかの今の値を返す
    guarding: () => { m.render(); return guard.calls.at(-1).active; },
    tree: () => m.render(),
    one: (type, key, value) => findAll(m.render(), type).find((n) => n.props[key] === value),
    // 最初の欄は、欄の名前がカードの題へ移り、`accessibilityLabel` だけを持つ
    input: (key) => findAll(m.render(), 'FormInput').find((n) => (n.props.label ?? n.props.accessibilityLabel) === t(key)),
    chip: (label) => view.one('Chip', 'label', label),
    addButton: () => view.one('PrimaryButton', 'title', t('proplus.ui.add')),
    // 引き継ぐ前の予定が無い時の、時刻帯の確かめ（H-X87）に「このまま保存」
    keepZone: () => { const i = alerts.findIndex((a) => a[0] === t('proplus.event.tzCheck.title')); assert.ok(i >= 0, '時刻帯の確かめが出ていない'); alerts.splice(i, 1)[0][2][1].onPress(); },
    paste: (text) => { findAll(m.render(), 'MapLinkPasteButton')[0].props.onPaste(text); },
    texts: () => findAll(m.render(), 'ThemedText').map(textOf),
  };
  return view;
}

test('画面：開いただけでは確認の欄も追加も出ない。閲覧のみ・旅行なし・見つからない旅行には、貼る欄も追加も出ない', () => {
  const s = screen();
  assert.ok(s.input('proplus.import.input.label'));
  assert.equal(findAll(s.tree(), 'FeatureCard')[0].props.title, t('proplus.import.input.label'));
  assert.equal(s.addButton(), undefined);
  assert.equal(s.runs.length, 0);
  for (const o of [{ access: 'read_only' }, { access: 'upsell' }, { activeTrip: null }, { params: { tripId: 'abc' } }]) {
    const tree = screen(o).tree();
    for (const type of ['FormInput', 'PrimaryButton', 'MapLinkPasteButton']) assert.equal(findAll(tree, type).length, 0, `${JSON.stringify(o)} ${type}`);
  }
});

test('画面：貼る → 名前を足す → 追加は 1 回・requireTripId は開いた旅行・予定と場所が入る。経路の余分な引数は使わない', () => {
  const s = screen({ params: { from: 'x', url: G, text: G, name: '差し込み' } });
  assert.equal(s.input('proplus.import.input.label').props.value, '');
  s.paste(`寿司A\n${G}`);
  assert.equal(s.input('proplus.place.name.label').props.value, '');
  assert.equal(s.input('proplus.import.input.label').props.value, '');
  s.addButton().props.onPress();
  assert.equal(s.runs.length, 0, '名前が無いので保存しない');
  assert.ok(findAll(s.tree(), 'ThemedText').some((n) => n.props.style === 'error'));
  s.chip(t('proplus.mapLink.useAsName', { text: '寿司A' })).props.onPress();
  assert.equal(s.input('proplus.event.end.label'), undefined, '時刻が空の間は終わりを出さない');
  s.addButton().props.onPress();
  s.keepZone();
  assert.equal(s.runs.length, 1);
  assert.deepEqual(s.runs[0].opts, { leaveOnSuccess: true, requireTripId: 1, sharedItemId: null, sharedLink: null });
  const r = s.runs[0].op(seeded().s, ctx());
  assert.equal(r.ok, true);
  assert.deepEqual(r.value, { places: 1, events: 1, linksAdded: 0 });
  assert.equal(r.state.places.at(-1).lat, null);
  assert.equal(s.alerts.length, 0);
});

test('画面：入力欄には読み上げの名前がある。打っている間は赤字を出さず、欄を離れた後に出す', () => {
  const s = screen();
  const errors = () => findAll(s.tree(), 'ThemedText').filter((n) => n.props.style === 'error').map(textOf);
  s.input('proplus.import.input.label').props.onChangeText('https://example.com/');
  assert.deepEqual(errors(), []);
  s.input('proplus.import.input.label').props.onBlur();
  assert.deepEqual(errors(), [t('proplus.mapLink.none'), t('proplus.import.toAttachment')]);
  s.paste(G);
  const inputs = findAll(s.tree(), 'FormInput');
  assert.ok(inputs.length >= 6);
  // 見える欄の名前を持たないのは、カードの題が欄の名前になる最初の欄だけ
  assert.equal(inputs.filter((i) => i.props.label === undefined).length, 1);
  for (const i of inputs) assert.equal(i.props.accessibilityLabel, i.props.label ?? t('proplus.import.input.label'));
});

test('画面：確認の欄が隠れても、保存に失敗した理由は残る', () => {
  const s = screen();
  s.paste(G);
  s.state.errors = [t('proplus.mapLink.kept')];
  s.input('proplus.import.input.label').props.onChangeText('打ち直し');
  assert.equal(s.addButton(), undefined);
  assert.ok(s.texts().includes(t('proplus.mapLink.kept')));
});

test('画面：状態の理由と案内を出す（読み込みの途中の旅行・見つからない結果の保存・終了した旅行・前の予定のタイムゾーン）', () => {
  const loading = screen({ params: { tripId: '7' }, openedRows: {} });
  assert.equal(findAll(loading.tree(), 'FormInput').length, 0);
  const unknown = screen();
  unknown.state.saveUnknown = true;
  const notice = findAll(unknown.tree(), 'Notice');
  assert.equal(notice.length, 1);
  assert.equal(findAll(unknown.tree(), 'FormInput').length, 0);
  unknown.state.saveUnknown = false;
  unknown.paste(G);
  unknown.state.saveUnknown = true;
  assert.equal(findAll(unknown.tree(), 'Notice').length, 1, '入力の後でも理由を出す');
  const ended = screen({ params: { tripId: '7' }, openedRows: { 7: { id: 7, name: '昔', ended: true, started_at: '2026-01-05T00:00:00', ended_at: '2026-01-09T00:00:00' } } });
  assert.equal(findAll(ended.tree(), 'Notice').length, 1);
  const prev = { id: 'e', tripId: 1, kind: 'meal', title: '前', startsLocal: '2026-12-08T09:00', endsLocal: null, tz: 'Europe/Paris', allDay: false, placeId: null, memo: '', createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z', deletedAt: null };
  const tz = screen({ data: { events: [prev], places: [] } });
  tz.paste(G);
  assert.equal(tz.input('proplus.event.tz.label').props.value, 'Europe/Paris');
});

test('画面：押す前は誤りを出さない・期間の知らせは続けて押しても 1 回', () => {
  const s = screen({ activeTrip: { id: 1, name: '旅', started_at: '2026-12-08T00:00:00', ended_at: '2026-12-09T00:00:00' } });
  s.paste(G);
  const errors = () => findAll(s.tree(), 'ThemedText').filter((n) => n.props.style === 'error');
  assert.equal(errors().length, 0);
  s.input('proplus.place.name.label').props.onChangeText('店');
  s.input('proplus.event.date.label').props.onChangeText('2027-01-01');
  s.addButton().props.onPress();
  s.addButton().props.onPress();
  assert.equal(s.alerts.length, 1, JSON.stringify(s.alerts.map((a) => a[0])));
});

test('画面：経路で開いた旅行の場所を「今ある場所」にする（旅行の取り違えをしない）', () => {
  const s = screen({ params: { tripId: '7' }, openedRows: { 7: { id: 7, name: '昔', ended: true, started_at: '2026-01-05T00:00:00', ended_at: '2026-01-09T00:00:00' } }, data: { events: [], places: [place('p7', { mapUrl: G, tripId: 7, name: '七の店' })] } });
  s.paste(G);
  assert.ok(s.texts().includes('七の店'));
  assert.equal(s.texts().includes(t('proplus.error.placeNotFound')), false);
});

test('画面：欄に打っただけの時も、書けなくなったら入力を残す', () => {
  const s = screen();
  s.input('proplus.import.input.label').props.onChangeText('打ちかけ');
  s.state.access = 'read_only';
  assert.equal(s.input('proplus.import.input.label').props.value, '打ちかけ');
  const chip = screen();
  chip.paste(G);
  chip.input('proplus.import.input.label').props.onChangeText('');
  chip.state.access = 'read_only';
  assert.ok(chip.input('proplus.place.name.label'));
});

test('画面：保存中は「同じリンクの場所があります」も「登録済み」も出さない。別のリンクになった場所は押せず、新しく作れる', () => {
  const s = screen({ params: { from: 'map' }, data: { events: [], places: [place('p1', { mapUrl: G })] } });
  s.paste(G);
  s.state.busy = true;
  assert.equal(s.texts().includes(t('proplus.mapLink.duplicate.title')), false);
  assert.equal(s.texts().includes(t('proplus.import.alreadySaved')), false);
  s.state.busy = false;
  s.state.data = { events: [], places: [place('p1', { mapUrl: A })] };
  findAll(s.tree(), 'Switch')[0].props.onValueChange(true);
  assert.equal(s.addButton().props.disabled, true);
  s.chip(t('proplus.mapLink.duplicate.createNew')).props.onPress();
  assert.equal(s.addButton().props.disabled, false);
});

test('画面：貼り直しの知らせを出し、チップの名前は別のリンクで外れる', () => {
  const s = screen();
  s.paste(`寿司A\n${G}`);
  s.chip(t('proplus.mapLink.useAsName', { text: '寿司A' })).props.onPress();
  s.state.nowMs += 5000;
  s.paste('駅前');
  assert.ok(s.texts().includes(t(KEPT)));
  s.state.nowMs += 5000;
  s.paste(A);
  assert.ok(s.texts().includes(t(REPLACED)));
  assert.equal(s.input('proplus.place.name.label').props.value, '');
});

test('画面：経路で開いた旅行へ追加する。from=map は予定を入れない', () => {
  const s = screen({ params: { tripId: '7', from: 'map' }, openedRows: { 7: { id: 7, name: '昔', ended: true, started_at: '2026-01-05T00:00:00', ended_at: '2026-01-09T00:00:00' } } });
  s.paste(G);
  assert.equal(findAll(s.tree(), 'Switch')[0].props.value, false);
  findAll(s.tree(), 'Switch')[0].props.onValueChange(true);
  assert.equal(s.input('proplus.event.date.label').props.value, '2026-01-05');
  s.input('proplus.place.name.label').props.onChangeText('店');
  s.addButton().props.onPress();
  s.keepZone();
  assert.equal(s.runs[0].opts.requireTripId, 7);
});

test('画面：時刻帯の確かめの「このまま保存」は、重複の確かめを飛ばさない', () => {
  const dup = { id: 'e', tripId: 1, kind: 'meal', title: '店', startsLocal: '2026-12-08', endsLocal: null, tz: 'Asia/Tokyo', allDay: true, placeId: null, memo: '', createdAt: '', updatedAt: '', deletedAt: null };
  const s = screen();
  s.paste(G);
  s.input('proplus.place.name.label').props.onChangeText('店');
  s.tree();
  // 確認の欄を出した後に、同じ予定が入った
  s.state.data = { events: [dup], places: [] };
  s.addButton().props.onPress();
  s.keepZone();
  assert.equal(s.runs.length, 0);
  assert.equal(s.alerts[0][0], t('proplus.event.duplicate.title'));
});

test('画面：時刻帯の案内は、見るだけの間は出さない', () => {
  const s = screen();
  s.paste(G);
  assert.ok(s.texts().includes(t('proplus.event.tz.hint')));
  s.state.access = 'read_only';
  assert.equal(s.texts().includes(t('proplus.event.tz.hint')), false);
});

test('画面：同じ予定があれば聞く（押しただけでは保存しない）・期間の外は知らせる', () => {
  const dup = { id: 'e', tripId: 1, kind: 'meal', title: '店', startsLocal: '2026-12-08', endsLocal: null, tz: 'Asia/Tokyo', allDay: true, placeId: null, memo: '', createdAt: '', updatedAt: '', deletedAt: null };
  const s = screen({ data: { events: [dup], places: [] } });
  s.paste(G);
  s.input('proplus.place.name.label').props.onChangeText('店');
  s.addButton().props.onPress();
  assert.equal(s.runs.length, 0);
  assert.equal(s.alerts[0][0], t('proplus.event.duplicate.title'));
  s.alerts[0][2][1].onPress();
  assert.equal(s.runs.length, 1);
  const w = screen({ activeTrip: { id: 1, name: '旅', started_at: '2026-12-08T00:00:00', ended_at: '2026-12-09T00:00:00' } });
  w.paste(G);
  w.input('proplus.place.name.label').props.onChangeText('店');
  w.input('proplus.event.date.label').props.onChangeText('2027-01-01');
  w.addButton().props.onPress();
  w.keepZone();
  assert.equal(w.runs.length, 1);
  assert.equal(w.alerts[0][0], t('proplus.event.warning.title'));
});

test('画面：保存の途中・変わらない時は押せず、押しても保存しない。失敗の文は残る', () => {
  const s = screen({ params: { from: 'map' }, data: { events: [], places: [place('p1', { mapUrl: G })] } });
  s.paste(G);
  assert.equal(s.addButton().props.disabled, true);
  assert.ok(s.texts().includes(t('proplus.import.alreadySaved')));
  s.addButton().props.onPress();
  assert.equal(s.runs.length, 0);
  s.state.errors = [t('proplus.mapLink.kept')];
  assert.ok(s.texts().includes(t('proplus.mapLink.kept')));
  s.chip(t('proplus.mapLink.duplicate.createNew')).props.onPress();
  s.input('proplus.place.name.label').props.onChangeText('店');
  s.state.busy = true;
  s.addButton().props.onPress();
  assert.equal(s.runs.length, 0);
  assert.equal(s.addButton().props.disabled, true);
});

test('画面：途中で権利が失効しても、入力を残して触れない形にする・戻れば続けられる。場所が消えても選び直せる', () => {
  const s = screen({ data: { events: [], places: [place('p1', { mapUrl: G, name: '元の店' })] } });
  s.paste(G);
  s.input('proplus.place.memo.label').props.onChangeText('予約は2名');
  s.state.access = 'read_only';
  assert.equal(s.input('proplus.place.memo.label').props.value, '予約は2名');
  assert.equal(s.input('proplus.place.memo.label').props.editable, false);
  assert.equal(s.addButton().props.disabled, true);
  assert.equal(findAll(s.tree(), 'MapLinkPasteButton').length, 0);
  s.state.access = 'full';
  s.state.data = { events: [], places: [] };
  assert.ok(s.texts().includes(t('proplus.error.placeNotFound')));
  s.chip(t('proplus.mapLink.duplicate.createNew')).props.onPress();
  assert.equal(s.input('proplus.place.memo.label').props.value, '予約は2名');
  assert.ok(s.input('proplus.place.name.label'));
});

test('画面：複数のリンクは選ぶまで追加を出さない。選び直しても名前は残る。表示にも読み上げにも URL を出さない', () => {
  const s = screen();
  s.paste(`寿司A\n${G}\nそば屋B\n${A}`);
  assert.equal(s.addButton(), undefined);
  const chips = () => findAll(s.tree(), 'Chip');
  assert.deepEqual(chips().map((c) => c.props.label), [`1・${t('proplus.mapLink.found.google')}・寿司A`, `2・${t('proplus.mapLink.found.apple')}・そば屋B`]);
  chips()[0].props.onPress();
  s.input('proplus.place.name.label').props.onChangeText('自分の名前');
  chips()[1].props.onPress();
  assert.equal(s.input('proplus.place.name.label').props.value, '自分の名前');
  const shown = [];
  const walk = (n) => {
    if (typeof n === 'string') { shown.push(n); return; }
    for (const [k, v] of Object.entries(n.props)) if (k !== 'key' && typeof v === 'string') shown.push(v);
    n.children.forEach(walk);
  };
  walk(s.tree());
  assert.equal(shown.some((x) => /https?:|goo\.gl|maps\.apple/.test(x)), false);
});

// ─── 結線と入口・辞書 ─────────────────────────────────────────────────────────────

test('画面：戻る時の確認は入力がある時だけ。保存の途中は止めず、失敗の後と書けなくなった後は止める', () => {
  const s = screen();
  assert.equal(s.guarding(), false);
  s.input('proplus.import.input.label').props.onChangeText('  ');
  assert.equal(s.guarding(), false, '空白だけ');
  s.input('proplus.import.input.label').props.onChangeText('駅前');
  assert.equal(s.guarding(), true, '打っただけ');
  s.input('proplus.import.input.label').props.onChangeText('');
  assert.equal(s.guarding(), false);
  s.paste(G);
  assert.equal(s.guarding(), true);
  s.state.busy = true;
  assert.equal(s.guarding(), false);
  s.state.busy = false;
  s.state.errors = ['失敗'];
  assert.equal(s.guarding(), true);
  s.state.access = 'read_only';
  assert.equal(s.guarding(), true);
  assert.equal(s.alerts.length, 0);
  s.guard.calls.at(-1).callback({ data: { action: { type: 'GO_BACK' } } });
  assert.equal(s.alerts[0][0], '入力を破棄しますか？');
});

test('画面：戻る時の確認の hook は、早い return より前で呼ぶ（どの状態でも呼ぶ）', () => {
  for (const o of [{ access: 'read_only' }, { access: 'upsell' }, { activeTrip: null }, { params: { tripId: 'abc' } }, { access: 'hidden' }]) {
    const s = screen(o);
    s.tree();
    assert.deepEqual([s.guard.calls.length > 0, s.guard.calls.at(-1)?.active], [true, false], JSON.stringify(o));
  }
});

test('画面の結線：許可した import だけ・クリップボードを読まない・通信しない・ログを出さない', () => {
  for (const p of [SCREEN_PATH, 'src/lib/proplus/import-screen-core.ts']) {
    const code = stripComments(readRepo(p));
    assert.equal(/getStringAsync|getUrlAsync|hasStringAsync|hasUrlAsync|addClipboardListener|\bfetch\b|XMLHttpRequest|WebBrowser|\bLinking\b|console\./.test(code), false, p);
  }
  assert.deepEqual(allowListViolations(stripComments(readRepo(SCREEN_PATH)), SCREEN_PATH), []);
});

test('入口：スケジュールは編集できる時だけ・旅行を渡す。買い物マップは from=map を足す', () => {
  const src = readSource(new URL('../../app/proplus/schedule.tsx', import.meta.url));
  const state = (o) => ({ access: 'full', deviceTz: 'Asia/Tokyo', nowMs: Date.parse('2026-12-08T10:00:00+09:00'), activeTrip: { id: 1, name: '旅', started_at: null, ended_at: null }, params: {}, data: { events: [], places: [] }, ...o });
  const entry = (tree) => findAll(tree, 'SecondaryButton').find((b) => b.props.title === t('proplus.import.entry'));
  for (const o of [{ access: 'read_only' }, { access: 'upsell' }, { blocked: 'read_error' }, { activeTrip: null }]) assert.equal(entry(mountScreen(src, state(o)).render()), undefined, JSON.stringify(o));
  const m = mountScreen(src, state({}));
  entry(m.render()).props.onPress();
  assert.deepEqual(m.pushes, [{ pathname: '/proplus/import', params: undefined }]);
  const r = mountScreen(src, state({ params: { tripId: '7' }, openedRows: { 7: { id: 7, name: '昔', ended: true, started_at: null, ended_at: null } } }));
  entry(r.render()).props.onPress();
  assert.deepEqual(r.pushes, [{ pathname: '/proplus/import', params: { tripId: '7' } }]);
  const map = stripComments(readRepo('src/app/proplus/map.tsx'));
  assert.ok(map.includes("const importParams = routeAddParams(route, { from: 'map' });"));
  assert.ok(map.includes("{editable && <SecondaryButton title={t('proplus.import.entry')} onPress={() => router.push({ pathname: '/proplus/import', params: importParams })} />}"));
});

test('辞書：足したキーは 13 言語すべてにあり、差し込みの名前が同じ', () => {
  const keys = {
    'import.entry': [], 'import.input.label': [], 'import.input.placeholder': [], 'import.alreadySaved': [], 'import.toAttachment': [], 'import.discard.title': [], 'import.discard.body': [], 'mapLink.pasteKept': [], 'mapLink.replaced': [],
    'mapLink.many': [], 'mapLink.useAsName': ['{text}'], 'mapLink.alsoEvent': [], 'mapLink.duplicate.title': [], 'mapLink.duplicate.useExisting': [], 'mapLink.duplicate.createNew': [],
  };
  assert.equal(APP_LANGUAGES.length, 13);
  for (const lang of APP_LANGUAGES) for (const [key, vars] of Object.entries(keys)) {
    const v = DICTIONARIES[lang][`proplus.${key}`];
    assert.ok(typeof v === 'string' && v !== '', `${lang}: ${key}`);
    assert.deepEqual((v.match(/\{\w+\}/g) ?? []).sort(), vars, `${lang}: ${key}`);
  }
});

// ─── 時刻帯の確かめと地名の札（H-X87。予定の画面と同じ決まり） ─────────────────────

const CHECK = t('proplus.event.tzCheck.title');
const named = (o) => { const s = screen(o); s.paste(G); s.input('proplus.place.name.label').props.onChangeText('店'); return s; };
const titles = (s) => s.alerts.map((a) => a[0]);
const tzValue = (s) => s.input('proplus.event.tz.label').props.value;
const paris = t('proplus.event.tz.candidate', { place: 'パリ', tz: 'Europe/Paris' });
const before = (o = {}) => ({ id: 'e', tripId: 1, kind: 'meal', title: '前', startsLocal: '2026-12-08T09:00', endsLocal: null, tz: 'Asia/Tokyo', allDay: false, placeId: null, memo: '', createdAt: '', updatedAt: '', deletedAt: null, ...o });

test('画面：最初の 1 件は、端末の時刻帯のままなら保存の前に聞く。［このまま保存］で 1 回保存する。二重押しでも確かめは 1 枚', () => {
  const s = named();
  s.addButton().props.onPress();
  s.addButton().props.onPress();
  assert.deepEqual([titles(s), s.runs.length], [[CHECK], 0]);
  assert.equal(s.alerts[0][1], t('proplus.event.tzCheck.body', { tz: 'Asia/Tokyo' }));
  s.alerts[0][2][1].onPress();
  assert.equal(s.runs.length, 1);
});

test('画面：［場所を選ぶ］は保存せず、欄を空にする。地名の札（開始と終了）を押して入り、聞かずに保存する', () => {
  const s = named();
  s.addButton().props.onPress();
  const focused = [];
  s.input('proplus.event.tz.label').props.inputRef.current = { focus: () => focused.push('tz') };
  s.alerts[0][2][0].onPress();
  assert.deepEqual([s.runs.length, tzValue(s), focused], [0, '', ['tz']]);
  s.input('proplus.event.tz.label').props.onChangeText('パリ');
  s.chip(paris).props.onPress();
  assert.equal(tzValue(s), 'Europe/Paris');
  s.input('proplus.event.start.label').props.onChangeText('10:00');
  s.input('proplus.event.end.label').props.onChangeText('23:00');
  s.input('proplus.event.endTz.label').props.onChangeText('ソウル');
  s.chip(t('proplus.event.tz.candidate', { place: 'ソウル', tz: 'Asia/Seoul' })).props.onPress();
  assert.equal(s.input('proplus.event.endTz.label').props.value, 'Asia/Seoul');
  assert.ok(s.texts().includes(t('proplus.event.tz.hint')));
  s.addButton().props.onPress();
  assert.deepEqual([titles(s).filter((x) => x === CHECK).length, s.runs.length], [1, 1]);
});

test('画面：時刻帯を聞かない時（引き継ぎ・自分で選んだ・予定に入れない）。聞かない時も重複は確かめる', () => {
  for (const [name, o, act] of [
    ['引き継ぎ', { data: { events: [before()], places: [] } }, null],
    ['札', {}, (s) => s.chip(t('proplus.event.tz.device', { tz: 'Asia/Tokyo' })).props.onPress()],
    ['予定に入れない', { params: { from: 'map' } }, null],
  ]) {
    const s = named(o);
    act?.(s);
    s.addButton().props.onPress();
    assert.deepEqual([titles(s).includes(CHECK), s.runs.length], [false, 1], name);
  }
  const d = named({ data: { events: [before({ title: '店', startsLocal: '2026-12-08', allDay: true })], places: [] } });
  d.addButton().props.onPress();
  assert.deepEqual([titles(d), d.runs.length], [[t('proplus.event.duplicate.title')], 0]);
});

test('画面：確かめた後に重複を聞く。途中で端末の時刻帯が変わっても、入れた時刻帯と比べて聞く', () => {
  const s = named();
  s.state.deviceTz = 'Europe/Paris';
  assert.equal(tzValue(s), 'Asia/Tokyo');
  s.addButton().props.onPress();
  assert.deepEqual([titles(s), s.alerts[0][1], s.runs.length], [[CHECK], t('proplus.event.tzCheck.body', { tz: 'Asia/Tokyo' }), 0]);
});
