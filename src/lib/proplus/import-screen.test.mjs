/**
 * PP-09-B「貼り付けて追加」の画面（設計書 pp09 §4-1・§7）。純粋関数（`import-screen-core`）の分かれ道と、画面を偽の部品で実行した結線・入口。
 * 期待の値はこのテストの中に独立に書く。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { allowListViolations, readSource as readRepo, stripComments } from './proplus-static-sources.mjs';
import { findAll, mountScreen, readSource, textOf } from './schedule-screen-harness.mjs';
import { clock, seeded } from './proplus-v2-fixtures.mjs';

const S = await import('./import-screen-core.ts');
const C = await import('./import-core.ts');
const Opened = await import('./opened-trip-core.ts');
const Flow = await import('./screen-flow-core.ts');
const Events = await import('./events-screen-core.ts');
const TripEvents = await import('./trip-events-core.ts');
const Common = await import('./edit-screen-common-core.ts');
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');
const { createTranslator, APP_LANGUAGES } = await import('../../i18n/i18n-core.ts');

const t = createTranslator(DICTIONARIES, 'ja');
const ctx = () => ({ ...clock(), t });
const G = 'https://maps.app.goo.gl/AbC123';
const G2 = 'https://maps.app.goo.gl/Zz9';
const A = 'https://maps.apple.com/place?id=1';

const BASE = { title: '', kind: 'sightseeing', allDay: false, date: '2026-12-08', time: '10:00', endTime: '', tz: 'Asia/Tokyo', placeId: null, memo: '' };
const place = (id, o = {}) => ({
  id, name: o.name ?? `場所${id}`, lat: null, lng: null, coordSource: null, applePlaceId: null, memo: '', tripId: o.tripId ?? 1,
  createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z', deletedAt: o.deletedAt ?? null, mapUrl: o.mapUrl ?? null,
});
const context = (o = {}) => ({ entry: o.entry ?? 'schedule', eventBase: BASE, tripId: 1, places: o.places ?? [] });
const paste = (d, text, o) => S.applyImportPatch(d, { kind: 'paste', text, context: context(o) }, true);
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
  assert.equal(S.importNameCandidate(`${G}\n後ろの店名`, G), '後ろの店名');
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
  assert.equal(S.applyImportPatch(S.EMPTY_IMPORT_DRAFT, { kind: 'paste', text: G, context: null }, true), S.EMPTY_IMPORT_DRAFT);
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
  assert.deepEqual([bad.url, bad.text, bad.form.name], [null, '駅前', '名前']);
  assert.equal(S.importActiveForm(bad), null);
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
  for (const patch of [{ kind: 'type', text: 'x' }, { kind: 'paste', text: A, context: context() }, { kind: 'commit', context: context() }, { kind: 'pick', url: G, context: context() }, { kind: 'form', patch: { name: 'x' } }]) {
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
  assert.deepEqual(S.importControls({ editable: true, busy: false, hasWork: true }), { fieldsEditable: true, saveEnabled: true });
  assert.equal(S.importControls({ editable: false, busy: false, hasWork: true }).saveEnabled, false);
  assert.equal(S.importControls({ editable: true, busy: true, hasWork: true }).saveEnabled, false);
  assert.equal(S.importControls({ editable: true, busy: false, hasWork: false }).saveEnabled, false);
  assert.equal(S.importControls({ editable: false, busy: false, hasWork: true }).fieldsEditable, false);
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

test('貼り付けボタンが項目ごとに何度も呼ばれても、後のリンクの無い文で先のリンクを消さない・店名のある文を残す', () => {
  const first = pasted(`寿司A\n${G}`);
  for (const later of ['寿司A', 'https://example.com/', 'http://maps.app.goo.gl/x', '']) assert.equal(paste(first, later), first, later);
  assert.equal(paste(first, G).pasted, first.pasted);
  const many = pasted(`${G}\n${A}`);
  assert.equal(paste(many, '店'), many);
  // 先にリンクの無い文、後からリンク
  const late = paste(pasted('寿司A'), G);
  assert.deepEqual([late.url, late.text], [G, '']);
});

test('手がかりと名前の候補に URL の文字を出さない（前の行・後の行が URL でも）', () => {
  for (const other of ['https://example.com/a', 'http://maps.app.goo.gl/x', 'HTTPS://EXAMPLE.COM/a', 'www.example.com', '店 https://example.com/a']) {
    for (const text of [`${other}\n${G}\n${A}`, `${other}\n${G}`, `${other} ${G}`, `${G}\n${other}`]) {
      const shown = [...S.linkChoices(text).map((c) => c.hint), S.importNameCandidate(text, G)].filter((v) => v !== null);
      assert.equal(shown.some((v) => /https?:|www\.|example/i.test(v)), false, JSON.stringify([text, shown]));
    }
  }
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
    params: o.params ?? {}, access: o.access ?? 'full', busy: false, errors: [], deviceTz: 'Asia/Tokyo',
    data: o.data ?? { events: [], places: [] },
    activeTrip: 'activeTrip' in o ? o.activeTrip : { id: 1, name: '旅', started_at: '2026-12-08T00:00:00', ended_at: null },
    openedRows: o.openedRows,
  };
  const names = (...n) => Object.fromEntries(n.map((x) => [x, x]));
  state.requireOverrides = {
    'react-native': { ...names('ScrollView', 'View', 'Switch'), Alert: { alert: (...a) => alerts.push(a) } },
    '@/components/proplus/map-link-paste-button': names('MapLinkPasteButton'),
    '@/components/proplus/proplus-ui': { ...names('AccessNotice', 'Chip', 'Notice'), pp: { h2: 'h2', muted: 'muted', error: 'error' }, joinSubParts: (p) => p.filter(Boolean).join('・') },
    '@/components/ui/FormInput': names('FormInput'),
    '@/components/ui/KeyboardDoneBar': names('KeyboardDoneBar'),
    '@/hooks/use-proplus': { useProPlusAccess: () => state.access, useProPlusData: () => ({ data: state.data, loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown: false }) },
    '@/hooks/use-apply-flow': { useApplyFlow: () => ({ busy: state.busy, errors: state.errors, deleting: false, run: (op, opts) => runs.push({ op, opts }) }) },
    '@/lib/proplus/edit-screen-common-core': Common,
    '@/lib/proplus/events-screen-core': Events,
    '@/lib/proplus/import-core': C,
    '@/lib/proplus/import-screen-core': S,
    '@/lib/proplus/opened-trip-core': Opened,
    '@/lib/proplus/screen-flow-core': Flow,
    '@/lib/proplus/trip-events-core': TripEvents,
  };
  const m = mountScreen(EXPANDED, state);
  const view = {
    state, runs, alerts,
    tree: () => m.render(),
    one: (type, key, value) => findAll(m.render(), type).find((n) => n.props[key] === value),
    input: (key) => view.one('FormInput', 'label', t(key)),
    chip: (label) => view.one('Chip', 'label', label),
    addButton: () => view.one('PrimaryButton', 'title', t('proplus.ui.add')),
    paste: (text) => { findAll(m.render(), 'MapLinkPasteButton')[0].props.onPaste(text); },
    texts: () => findAll(m.render(), 'ThemedText').map(textOf),
  };
  return view;
}

test('画面：開いただけでは確認の欄も追加も出ない。閲覧のみ・旅行なし・見つからない旅行には、貼る欄も追加も出ない', () => {
  const s = screen();
  assert.ok(s.input('proplus.import.input.label'));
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
  assert.equal(s.runs.length, 1);
  assert.deepEqual(s.runs[0].opts, { leaveOnSuccess: true, requireTripId: 1 });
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
  for (const i of inputs) assert.equal(i.props.accessibilityLabel, i.props.label);
});

test('画面：確認の欄が隠れても、保存に失敗した理由は残る', () => {
  const s = screen();
  s.paste(G);
  s.state.errors = [t('proplus.mapLink.kept')];
  s.input('proplus.import.input.label').props.onChangeText('打ち直し');
  assert.equal(s.addButton(), undefined);
  assert.ok(s.texts().includes(t('proplus.mapLink.kept')));
});

test('画面：経路で開いた旅行へ追加する。from=map は予定を入れない', () => {
  const s = screen({ params: { tripId: '7', from: 'map' }, openedRows: { 7: { id: 7, name: '昔', ended: true, started_at: '2026-01-05T00:00:00', ended_at: '2026-01-09T00:00:00' } } });
  s.paste(G);
  assert.equal(findAll(s.tree(), 'Switch')[0].props.value, false);
  findAll(s.tree(), 'Switch')[0].props.onValueChange(true);
  assert.equal(s.input('proplus.event.date.label').props.value, '2026-01-05');
  s.input('proplus.place.name.label').props.onChangeText('店');
  s.addButton().props.onPress();
  assert.equal(s.runs[0].opts.requireTripId, 7);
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
    'import.entry': [], 'import.input.label': [], 'import.input.placeholder': [], 'import.alreadySaved': [], 'import.toAttachment': [],
    'mapLink.many': [], 'mapLink.useAsName': ['{text}'], 'mapLink.alsoEvent': [], 'mapLink.duplicate.title': [], 'mapLink.duplicate.useExisting': [], 'mapLink.duplicate.createNew': [],
  };
  assert.equal(APP_LANGUAGES.length, 13);
  for (const lang of APP_LANGUAGES) for (const [key, vars] of Object.entries(keys)) {
    const v = DICTIONARIES[lang][`proplus.${key}`];
    assert.ok(typeof v === 'string' && v !== '', `${lang}: ${key}`);
    assert.deepEqual((v.match(/\{\w+\}/g) ?? []).sort(), vars, `${lang}: ${key}`);
  }
});
