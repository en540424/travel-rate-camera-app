/**
 * PP-09-B B3「地図で開く」の画面（設計書 pp09 §4-3・§4-5・§7）。純粋関数（欄の値・保存の入力・予定の行の出し分け）と、予定の画面の実行、画面の結線。
 * 期待の表はこのテストの中に独立に書く。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { allowListViolations, readSource, stripComments } from './proplus-static-sources.mjs';
import { findAll, mountScreen, readSource as readUrl } from './schedule-screen-harness.mjs';
import { clock, seeded } from './proplus-v2-fixtures.mjs';

const S = await import('./places-screen-core.ts');
const O = await import('./places-ops-core.ts');
const Nav = await import('./schedule-nav-core.ts');
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');
const { createTranslator, APP_LANGUAGES } = await import('../../i18n/i18n-core.ts');

const ctx = () => ({ ...clock(), t: createTranslator(DICTIONARIES, 'ja') });
const G = 'https://maps.app.goo.gl/AbC123';
const APPLE = 'https://maps.apple.com/place?id=1';
/** この Build の許可の表に無い値（新しい版の Build が保存した、など） */
const UNKNOWN = 'https://maps.example.com/x';

const withLink = (mapUrl) => {
  const { s } = seeded();
  return { ...s, places: [{ ...s.places[0], ...(mapUrl === undefined ? {} : { mapUrl }) }] };
};
const save = (state, draftPatch) => {
  const draft = { ...S.openPlaceDraft(state.places[0], null), ...draftPatch };
  return O.buildSavePlaceOp({ placeId: 'pl1', tripId: 1, draft, linkHistoryId: null })(state, ctx());
};
const hasKey = (draft) => Object.hasOwn(S.placeFormInput(draft, 1), 'mapUrl');

test('欄を触らなければ mapUrl を渡さない：許可の表に無いリンクの場所も名前を直せて、リンクは残る（INV-PP09-01）', () => {
  for (const stored of [UNKNOWN, G, undefined, null]) {
    const s = withLink(stored);
    const draft = S.openPlaceDraft(s.places[0], null);
    assert.equal(hasKey(draft), false);
    const r = save(s, { name: '新しい名前' });
    assert.equal(r.ok, true);
    assert.equal(r.state.places[0].name, '新しい名前');
    assert.equal(r.state.places[0].mapUrl, stored);
  }
});

test('打って消しただけ（空の入力欄）は「消す」ではない', () => {
  for (const text of ['', '  ', '\n']) assert.equal(hasKey({ ...S.openPlaceDraft(null, null), linkText: text }), false, JSON.stringify(text));
  assert.equal(save(withLink(G), { linkText: '' }).state.places[0].mapUrl, G);
});

test('1 つのリンクは登録・「リンクを消す」は null・保存済みが無ければ触っていない状態へ戻る', () => {
  assert.equal(save(withLink(undefined), { linkText: `お店 ${G}` }).state.places[0].mapUrl, G);
  assert.equal(save(withLink(G), S.pastedLinkPatch(APPLE)).state.places[0].mapUrl, APPLE);
  assert.equal(save(withLink(G), S.clearedLinkPatch(G)).state.places[0].mapUrl, null);
  assert.equal(save(withLink(UNKNOWN), S.clearedLinkPatch(UNKNOWN)).state.places[0].mapUrl, null);
  assert.equal(hasKey({ ...S.openPlaceDraft(null, null), ...S.clearedLinkPatch(undefined) }), false);
  // 新しい場所の追加でも同じ形
  const draft = { ...S.openPlaceDraft(null, null), name: '店', ...S.pastedLinkPatch(G) };
  const added = O.buildSavePlaceOp({ placeId: null, tripId: 1, draft, linkHistoryId: null })(withLink(undefined), ctx());
  assert.equal(added.ok, true);
  assert.equal(added.value.mapUrl, G);
});

test('1 つに決まらない文字は、案内を出して保存を失敗にする（黙って捨てない・どれかを選ばない）', () => {
  const cases = [
    [`${G}\n${APPLE}`, 'proplus.mapLink.onlyOne'],
    [`${APPLE},${G}`, 'proplus.mapLink.onlyOne'],
    ['http://maps.app.goo.gl/AbC123', 'proplus.mapLink.http'],
    ['https://example.com/', 'proplus.mapLink.none'],
    ['駅前の店', 'proplus.mapLink.none'],
  ];
  for (const [text, issue] of cases) {
    for (const patch of [{ linkText: text }, S.pastedLinkPatch(text)]) {
      assert.equal(S.mapLinkEntry(patch).issue, issue, text);
      const s = withLink(G);
      const r = save(s, patch);
      assert.equal(r.ok, false, text);
      // 案内の間も、出すのは保存済みのリンク
      assert.equal(S.placeLinkView(patch, G).openUrl, G);
    }
  }
  assert.deepEqual(S.pastedLinkPatch('  '), {});
});

test('欄の見え方：種類と開く値は openableMapUrl を通った値だけ・開けない保存済みの値は消せる', () => {
  const view = (patch, stored) => S.placeLinkView(patch, stored);
  assert.deepEqual(view({}, G), { app: 'google', openUrl: G, issue: null, canClear: true });
  assert.deepEqual(view({}, APPLE), { app: 'apple', openUrl: APPLE, issue: null, canClear: true });
  assert.deepEqual(view({}, UNKNOWN), { app: null, openUrl: null, issue: null, canClear: true });
  for (const none of [undefined, null, '']) assert.deepEqual(view({}, none), { app: null, openUrl: null, issue: null, canClear: false });
  assert.deepEqual(view(S.clearedLinkPatch(G), G), { app: null, openUrl: null, issue: null, canClear: false });
  assert.equal(view(S.pastedLinkPatch(APPLE), G).app, 'apple');
});

const place = (id, o = {}) => ({
  id, name: `場所${id}`, lat: o.lat ?? null, lng: o.lng ?? null, coordSource: null, applePlaceId: null, memo: o.memo ?? '', tripId: 1,
  createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z', deletedAt: o.deletedAt ?? null, ...(o.mapUrl === undefined ? {} : { mapUrl: o.mapUrl }),
});

test('予定の行の短いメモ：予定のメモの最初の空でない行 → 場所のメモの最初の行 → 無し', () => {
  const places = [place('p', { memo: '\n 場所の1行目 \n場所の2行目' })];
  const note = (memo, placeId = 'p') => Nav.scheduleRowExtras({ open: true, placeId, memo, places }).note;
  assert.equal(note('\r\n　予約は2名\r\n現金だけ'), '予約は2名');
  assert.equal(note(''), '場所の1行目');
  assert.equal(note(' \n '), '場所の1行目');
  assert.equal(note(undefined, null), null);
  assert.equal(note('', 'nope'), null);
  assert.equal(Nav.firstMemoLine(123), null);
});

const EVENT = (id, placeId, memo = '') => ({
  id, tripId: 1, kind: 'meal', title: `予定${id}`, startsLocal: '2026-12-08T10:00', endsLocal: null, tz: 'Asia/Tokyo', allDay: false, placeId, memo,
  createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z', deletedAt: null,
});

test('予定の画面：2 つの地図の出し分け（§4-5 の 5 通り）・閲覧のみでも「地図で開く」は出る・門が閉じていれば何も足さない', () => {
  const places = [
    place('coord', { lat: 35, lng: 139 }),
    place('link', { mapUrl: G }),
    place('both', { lat: 35, lng: 139, mapUrl: APPLE }),
    place('none', { mapUrl: UNKNOWN }),
    place('dead', { mapUrl: G, deletedAt: '2026-12-02T00:00:00.000Z' }),
  ];
  // [場所, 右の「地図で見る」, 下の「地図で開く」]
  const table = [[null, false, false], ['coord', true, false], ['link', false, true], ['both', true, true], ['none', false, false], ['dead', false, false]];
  const events = table.map(([placeId], i) => EVENT(`e${i}`, placeId, i === 2 ? '予約は2名\n現金だけ' : ''));
  const src = readUrl(new URL('../../app/proplus/schedule.tsx', import.meta.url));
  const state = (o) => ({
    access: 'full', blocked: null, status: 'ready', deviceTz: 'Asia/Tokyo', nowMs: Date.parse('2026-12-08T10:00:00+09:00'),
    activeTrip: { id: 1, name: '旅', started_at: null, ended_at: null }, params: {}, data: { events, places }, ...o,
  });
  for (const access of ['full', 'read_only']) {
    const m = mountScreen(src, state({ access }));
    const rows = findAll(m.render(), 'LinkRow');
    assert.deepEqual(rows.map((r) => [Boolean(r.props.action), Boolean(r.props.footer)]), table.map(([, a, f]) => [a, f]), access);
    assert.deepEqual(rows.map((r) => r.props.note), [undefined, undefined, '予約は2名', undefined, undefined, undefined]);
    assert.equal(rows[2].props.footer.label, '地図で開く');
    assert.equal(rows[2].props.footer.accessibilityLabel, '場所linkを地図アプリで開く');
    rows[2].props.footer.onPress();
    assert.deepEqual(m.mapLinkOpens.map((p) => p.id), ['link']);
    assert.deepEqual(m.pushes, [], '外の地図は画面の移動ではない');
  }
  for (const closed of [{ access: 'upsell' }, { blocked: 'read_error' }]) {
    const rows = findAll(mountScreen(src, state(closed)).render(), 'LinkRow');
    assert.ok(rows.length > 0);
    assert.ok(rows.every((r) => r.props.footer === undefined && r.props.note === undefined && r.props.action === undefined), JSON.stringify(closed));
  }
});

test('画面の結線：開く値は openableMapUrl・登録と消すは書ける時だけ・クリップボードを読む関数は使わない・hook はログを出さない', () => {
  const code = (p) => stripComments(readSource(p));
  const HOOK = 'src/hooks/use-open-map-link.ts';
  const PASTE = 'src/components/proplus/map-link-paste-button.tsx';
  for (const p of [HOOK, PASTE, 'src/app/proplus/place-edit.tsx', 'src/app/proplus/event-edit.tsx', 'src/app/proplus/schedule.tsx', 'src/app/proplus/map.tsx']) {
    assert.deepEqual(allowListViolations(code(p), p), [], p);
    assert.equal(/getStringAsync|getUrlAsync|hasStringAsync|hasUrlAsync|addClipboardListener|WebBrowser|comgooglemaps|console\./.test(code(p)), false, p);
  }
  assert.ok(allowListViolations(`import { getStringAsync } from 'expo-clipboard';\n${code(PASTE)}`, PASTE).some((v) => v.rule === 'import'));
  assert.ok(code(HOOK).includes('openableMapUrl(place)).then('));
  const edit = code('src/app/proplus/place-edit.tsx');
  assert.ok(/\{controls\.fieldsEditable \? \(\s*<>\s*<FormInput label=\{t\('proplus\.mapLink\.label'\)\}/.test(edit), '入力欄と貼り付けは書ける時だけ');
  assert.equal((edit.match(/<MapLinkPasteButton/g) ?? []).length, 1);
  // 手で貼った文は、欄を離れた時だけ取り込む（打っている途中では畳まない）。古い下書きで上書きしない形
  assert.ok(edit.includes("onBlur={() => setDraft((d) => applyPlaceDraftPatch(d, pastedLinkPatch(d.linkText ?? ''), controls.fieldsEditable))}"));
  assert.ok(edit.includes('onChangeText={(v) => set({ linkText: v })}'));
  assert.ok(edit.includes('{controls.fieldsEditable && link.canClear && <GhostButton'), '消すは書ける時だけ');
  assert.ok(edit.includes('{link.openUrl !== null && ('), '開くは閲覧のみでも出る');
  assert.ok(code('src/app/proplus/map.tsx').includes('onOpenLink={gate.open && openableMapUrl(p) !== null ? () => openMapLink(p) : null}'));
  assert.ok(code('src/app/proplus/event-edit.tsx').includes('const linkPlace = openableLinkPlace(data.places, draft.placeId);'));
});

test('辞書：地図のリンクのキーは 13 言語すべてにあり、差し込みの名前が同じ', () => {
  const keys = ['open', 'open.a11y', 'label', 'clear', 'found.google', 'found.apple', 'none', 'http', 'onlyOne', 'note'].map((k) => `proplus.mapLink.${k}`);
  assert.equal(APP_LANGUAGES.length, 13);
  for (const lang of APP_LANGUAGES) for (const key of keys) {
    const v = DICTIONARIES[lang][key];
    assert.ok(typeof v === 'string' && v !== '', `${lang}: ${key}`);
    assert.deepEqual(v.match(/\{\w+\}/g) ?? [], key.endsWith('a11y') ? ['{name}'] : [], `${lang}: ${key}`);
  }
});
