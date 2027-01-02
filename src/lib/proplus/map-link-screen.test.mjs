/**
 * PP-09-B B3「地図で開く」の画面（設計書 pp09 §4-3・§4-5・§7）。純粋関数（欄の値・保存の入力・予定の行の出し分け）と、予定の画面の実行、画面の結線。
 * 期待の表はこのテストの中に独立に書く。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { allowListViolations, readSource, stripComments } from './proplus-static-sources.mjs';
import { findAll, loadExports, mountScreen, readSource as readUrl, ProPlusErrorStub } from './schedule-screen-harness.mjs';
import { clock, seeded } from './proplus-v2-fixtures.mjs';

const S = await import('./places-screen-core.ts');
const PlacesCore = await import('./places-core.ts');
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
  assert.equal(save(withLink(G), S.pastedLinkPatch({}, APPLE, 0, null)).state.places[0].mapUrl, APPLE);
  assert.equal(save(withLink(G), S.clearedLinkPatch({}, G)).state.places[0].mapUrl, null);
  assert.equal(save(withLink(UNKNOWN), S.clearedLinkPatch({}, UNKNOWN)).state.places[0].mapUrl, null);
  assert.equal(hasKey({ ...S.openPlaceDraft(null, null), ...S.clearedLinkPatch({}, undefined) }), false);
  // 新しい場所の追加でも同じ形
  const draft = { ...S.openPlaceDraft(null, null), name: '店', ...S.pastedLinkPatch({}, G, 0, null) };
  const added = O.buildSavePlaceOp({ placeId: null, tripId: 1, draft, linkHistoryId: null })(withLink(undefined), ctx());
  assert.equal(added.ok, true);
  assert.equal(added.value.mapUrl, G);
});

test('1 つに決まらない文字は、案内を出して保存を失敗にする（黙って捨てない・どれかを選ばない）。保存の理由は欄の案内と同じ文', () => {
  const cases = [
    [`${G}\n${APPLE}`, 'proplus.mapLink.onlyOne'],
    [`${APPLE},${G}`, 'proplus.mapLink.onlyOne'],
    ['http://maps.app.goo.gl/AbC123', 'proplus.mapLink.http'],
    ['https://example.com/', 'proplus.mapLink.none'],
    ['駅前の店', 'proplus.mapLink.none'],
  ];
  for (const [text, issue] of cases) {
    for (const patch of [{ linkText: text }, S.pastedLinkPatch({}, text, 0, null), S.blurredLinkPatch({ linkText: text })]) {
      assert.equal(S.mapLinkEntry(patch).issue, issue, text);
      const r = save(withLink(G), patch);
      assert.equal(r.ok, false, text);
      assert.deepEqual(r.errors, [ctx().t(issue)], text);
      // 案内の間は、保存済みのリンクの名前を出さない（貼った物と取り違えない）。入力は捨てられる
      assert.deepEqual(S.placeLinkView(patch, G), { app: null, openUrl: null, issue: patch.linkChecked ? issue : null, canClear: true });
    }
  }
  assert.deepEqual(S.pastedLinkPatch({}, '  ', 0, null), {});
  // ほかの欄の誤りは、そのまま出す
  const r = save(withLink(G), { name: '', linkText: '駅前' });
  assert.ok(r.errors.includes(ctx().t('proplus.place.error.nameRequired')) && r.errors.includes(ctx().t('proplus.mapLink.none')));
});

test('「リンクを消す」：入力・未保存の貼り付けがある時はそれだけを捨てる。保存済みを出している時だけ消す指定にする', () => {
  const untouched = { linkText: '', linkPick: undefined, linkChecked: false, linkBurst: null, linkNotice: null };
  for (const draft of [{ linkText: '駅前' }, { linkPick: APPLE }, { linkText: G }, { linkText: '駅前', linkPick: null }]) {
    assert.deepEqual(S.clearedLinkPatch(draft, G), untouched, JSON.stringify(draft));
    assert.equal(save(withLink(G), { ...draft, ...S.clearedLinkPatch(draft, G) }).state.places[0].mapUrl, G);
  }
  assert.deepEqual(S.clearedLinkPatch({ linkText: '  ' }, G), { linkText: '', linkPick: null, linkChecked: false, linkBurst: null, linkNotice: null });
  // 消す指定の後に欄へ打っても、保存済みの名前は戻らない
  assert.equal(S.placeLinkView({ linkPick: null, linkText: '駅' }, G).app, null);
});

test('貼り付けボタンが項目ごとに何度も呼ばれても、決めたリンクを後の「リンクの無い文」で消さない', () => {
  const apply = (texts) => texts.reduce((d, text) => ({ ...d, ...S.pastedLinkPatch(d, text, 0, null) }), {});
  for (const texts of [[G, '駅前の店'], ['駅前の店', G], [G, G], [G, 'https://example.com/']]) {
    const d = apply(texts);
    assert.deepEqual([d.linkText, d.linkPick], ['', G], JSON.stringify(texts));
  }
  // 手で打っている文がある時は、貼った文で置き換える
  assert.equal(S.pastedLinkPatch({ linkPick: G, linkText: 'x' }, '駅前', 0, null).linkText, '駅前');
});

test('欄の見え方：種類と開く値は openableMapUrl を通った値だけ・開けない保存済みの値は消せる', () => {
  const view = (patch, stored) => S.placeLinkView(patch, stored);
  assert.deepEqual(view({}, G), { app: 'google', openUrl: G, issue: null, canClear: true });
  assert.deepEqual(view({}, APPLE), { app: 'apple', openUrl: APPLE, issue: null, canClear: true });
  assert.deepEqual(view({}, UNKNOWN), { app: null, openUrl: null, issue: null, canClear: true });
  for (const none of [undefined, null, '']) assert.deepEqual(view({}, none), { app: null, openUrl: null, issue: null, canClear: false });
  assert.deepEqual(view(S.clearedLinkPatch({}, G), G), { app: null, openUrl: null, issue: null, canClear: false });
  assert.equal(view(S.pastedLinkPatch({}, APPLE, 0, null), G).app, 'apple');
});

test('場所の編集：後から貼ったリンクの無い文は、今のリンクを残して知らせる。別のリンクに替わった時も知らせる。続けて呼ばれる分は 1 回の押し', () => {
  const KEPT = 'proplus.mapLink.pasteKept';
  const REPLACED = 'proplus.mapLink.replaced';
  const press = (d, text, at, stored = null) => ({ ...d, ...S.pastedLinkPatch(d, text, at, stored) });
  for (const later of ['駅前の店', 'http://maps.app.goo.gl/x', 'https://example.com/']) {
    const picked = press(press({}, G, 0), later, 5000);
    assert.deepEqual([picked.linkPick, picked.linkText, picked.linkNotice], [G, '', KEPT], later);
    const stored = press({}, later, 0, G);
    assert.deepEqual([stored.linkPick, stored.linkText ?? '', stored.linkNotice], [undefined, '', KEPT], later);
    assert.equal(S.placeLinkView(stored, G).openUrl, G);
  }
  assert.equal(press({ linkPick: G }, APPLE, 0).linkNotice, REPLACED);
  assert.equal(press({}, APPLE, 0, G).linkNotice, REPLACED);
  assert.equal(press({}, G, 0, G).linkNotice, null);
  assert.equal(press({}, G, 0).linkNotice, null, '初めての貼り付け');
  // 1 回の押し：文の項目とリンクの項目。どちらの順でも「前のまま」と言わない
  assert.equal(press(press({ linkPick: G }, '店', 100), APPLE, 200).linkNotice, REPLACED);
  assert.equal(press(press({ linkPick: G }, APPLE, 100), '店', 200).linkNotice, REPLACED);
  assert.equal(press(press({}, G, 100), '店', 200).linkNotice, null);
  assert.equal(press(press({}, G, 100), '店', 1100).linkNotice, KEPT, '1 秒たてば別の押し');
  assert.equal(press(press({}, G, 5000), '店', 100).linkNotice, KEPT, '時刻が戻ったら別の押し');
  const http = press(press({ linkPick: G }, 'http://maps.app.goo.gl/x', 100), '店', 200);
  assert.deepEqual([http.linkNotice, http.linkBurst.http], [KEPT, true]);
  assert.equal(press(http, '店', 5000).linkBurst.http, false);
  // 欄に打ったままのリンクは取り込む
  const typed = press({ linkText: APPLE }, '店', 0);
  assert.deepEqual([typed.linkPick, typed.linkText, typed.linkNotice], [APPLE, '', KEPT]);
  for (const [draft, stored] of [[{ linkText: APPLE }, G], [{ linkText: APPLE, linkPick: G }, null]]) {
    const d = press(draft, '店', 0, stored);
    assert.deepEqual([d.linkPick, d.linkNotice], [APPLE, REPLACED]);
    assert.equal(press(d, '住所', 100, stored).linkNotice, REPLACED);
  }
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
  // 期待の変更：権利もデータも無い人には案内だけ（予定の行そのものを出さない）
  assert.equal(findAll(mountScreen(src, state({ access: 'upsell' })).render(), 'LinkRow').length, 0);
  for (const closed of [{ blocked: 'read_error' }]) {
    const rows = findAll(mountScreen(src, state(closed)).render(), 'LinkRow');
    assert.ok(rows.length > 0);
    assert.ok(rows.every((r) => r.props.footer === undefined && r.props.note === undefined && r.props.action === undefined), JSON.stringify(closed));
  }
});

test('画面の結線：クリップボードを読む関数は使わない・hook はログを出さない', () => {
  const code = (p) => stripComments(readSource(p));
  const HOOK = 'src/hooks/use-open-map-link.ts';
  const PASTE = 'src/components/proplus/map-link-paste-button.tsx';
  for (const p of [HOOK, PASTE, 'src/app/proplus/place-edit.tsx', 'src/app/proplus/event-edit.tsx', 'src/app/proplus/schedule.tsx', 'src/app/proplus/map.tsx']) {
    assert.deepEqual(allowListViolations(code(p), p), [], p);
    assert.equal(/getStringAsync|getUrlAsync|hasStringAsync|hasUrlAsync|addClipboardListener|WebBrowser|comgooglemaps|console\./.test(code(p)), false, p);
  }
  assert.ok(allowListViolations(`import { getStringAsync } from 'expo-clipboard';\n${code(PASTE)}`, PASTE).some((v) => v.rule === 'import'));
  assert.ok(code(HOOK).includes('openableMapUrl(place)).then('));
  // 欄を離れた時・貼った時は、今の下書きから決めて、書ける時だけ変える
  const edit = code('src/app/proplus/place-edit.tsx');
  assert.ok(edit.includes('onBlur={() => { latest.current = applyPlaceDraftPatch(latest.current, blurredLinkPatch(latest.current), controls.fieldsEditable); setDraft((d) => applyPlaceDraftPatch(d, blurredLinkPatch(d), controls.fieldsEditable)); }}'));
  assert.ok(edit.includes('onPaste={(text) => { const at = receivedAt(); latest.current = applyPlaceDraftPatch(latest.current, pastedLinkPatch(latest.current, text, at, storedLink), controls.fieldsEditable); typed(); setDraft((d) => applyPlaceDraftPatch(d, pastedLinkPatch(d, text, at, storedLink), controls.fieldsEditable)); }}'));
  // 貼った後の下書きを先に作ってから、入力の印を付ける（`typed()`）
  assert.ok(edit.includes('onPaste={(text) => { const at = receivedAt(); latest.current = applyPlaceDraftPatch(latest.current, pastedLinkPatch(latest.current, text, at, storedLink), controls.fieldsEditable); typed(); setDraft('));
  assert.ok(edit.includes('{controls.fieldsEditable && draft.linkNotice != null && <ThemedText style={pp.muted}>{t(draft.linkNotice)}</ThemedText>}'));
  assert.ok(edit.includes('set({ linkText: v, linkChecked: false, linkNotice: null })'));
  assert.ok(edit.includes("{controls.fieldsEditable && draft.linkNotice === 'proplus.mapLink.pasteKept' && draft.linkBurst?.http === true && <ThemedText style={pp.muted}>{t('proplus.mapLink.http')}</ThemedText>}"));
});

// ─── 部品と画面を偽の部品で実行する ──────────────────────────────────────────────

const SRC = (p) => readUrl(new URL(`../../${p}`, import.meta.url));
const Tokens = await import('../../theme/tokens.ts');
const t = createTranslator(DICTIONARIES, 'ja');
const names = (...n) => Object.fromEntries(n.map((x) => [x, x]));
const styleSheet = { create: (x) => x };

test('LinkRow：footer の有無・入れ子なし・押した先・本体の flex・note', () => {
  const { LinkRow } = loadExports(SRC('components/proplus/proplus-ui.tsx'), {
    'expo-router': { router: {} },
    '@/hooks/use-proplus': { useRightsSettled: () => true, useRightsState: () => 'settled' },
    '@/hooks/use-announce': { useAnnounce: () => {} },
    'react-native': { ...names('Pressable', 'View'), StyleSheet: styleSheet },
    '@/components/themed-text': names('ThemedText'), '@/components/ui/LineIcon': { LineIcon: () => null },
    '@/i18n': { useT: () => t },
    '@/theme/tokens': Tokens,
  });
  const pressed = [];
  const action = { label: 'A', accessibilityLabel: 'a11y-A', onPress: () => pressed.push('action') };
  const footer = { label: 'F', accessibilityLabel: 'a11y-F', onPress: () => pressed.push('footer') };
  const base = { title: '題', note: 'メモ行', onPress: () => pressed.push('main'), action };
  const flat = (node) => Object.assign({}, ...[node.props.style({ pressed: false })].flat().filter(Boolean));
  for (const withFooter of [false, true]) {
    const tree = LinkRow({ ...base, footer: withFooter ? footer : undefined });
    const buttons = findAll(tree, 'Pressable');
    assert.equal(buttons.length, withFooter ? 3 : 2);
    for (const b of buttons) assert.equal(findAll(b, 'Pressable').length, 1, '押せる部品を入れ子にしない');
    pressed.length = 0;
    buttons.forEach((b) => b.props.onPress());
    assert.deepEqual(pressed, withFooter ? ['main', 'footer', 'action'] : ['main', 'action']);
    assert.equal(flat(buttons[0]).flex, withFooter ? undefined : 1);
    if (!withFooter) assert.equal(tree.children[0], buttons[0], 'footer が無ければ本体は行の直下');
    else assert.equal(buttons[1].props.accessibilityLabel, 'a11y-F');
    const texts = findAll(buttons[0], 'ThemedText').map((n) => n.children.join(''));
    assert.deepEqual(texts, ['題', 'メモ行']);
  }
});

test('GhostButton は読み上げの文を渡す・貼り付けボタンは文の時だけ受け取る', () => {
  const { GhostButton } = loadExports(SRC('components/ui/GhostButton.tsx'), {
    'react-native': { ...names('Pressable', 'Text'), StyleSheet: styleSheet }, '@/theme/tokens': Tokens,
  });
  assert.equal(GhostButton({ title: 'x', onPress() {}, accessibilityLabel: '読み上げ' }).props.accessibilityLabel, '読み上げ');
  const { MapLinkPasteButton } = loadExports(SRC('components/proplus/map-link-paste-button.tsx'), {
    'expo-clipboard': { ClipboardPasteButton: 'Paste', isPasteButtonAvailable: true }, 'react-native': { StyleSheet: styleSheet }, '@/theme/tokens': Tokens,
  });
  const got = [];
  const button = MapLinkPasteButton({ onPaste: (x) => got.push(x) });
  button.props.onPress({ type: 'image', data: 'data:', text: 'だめ' });
  button.props.onPress({ type: 'text', text: null });
  button.props.onPress({ type: 'text', text: G });
  assert.deepEqual(got, [G]);
});

/** 画面の部品を、状態を持つ最小の偽の React で実行する。`instance` は部品 1 つ分の状態を持ち、呼ぶたびに描き直す */
function rig() {
  let slots = [];
  let cursor = 0;
  const slot = (init) => { const s = slots; const i = cursor++; if (!(i in s)) s[i] = init(); return [s, i]; };
  return {
    react: {
      useState(init) {
        const [s, i] = slot(() => (typeof init === 'function' ? init() : init));
        return [s[i], (next) => { s[i] = typeof next === 'function' ? next(s[i]) : next; }];
      },
      useRef(init) { const [s, i] = slot(() => ({ current: init })); return s[i]; },
      useEffect() {},
    },
    instance(Component, props) {
      const own = [];
      return () => { slots = own; cursor = 0; return Component(props); };
    },
  };
}

const [Edit, Opened, Flow, EventsOps, EventsScreen, TripEvents, LocaleDate] = await Promise.all([
  './edit-screen-common-core.ts', './opened-trip-core.ts', './screen-flow-core.ts', './events-ops-core.ts', './events-screen-core.ts', './trip-events-core.ts', '../../utils/locale-date-core.ts',
].map((p) => import(p)));

const AttachmentOwner = await import('./attachment-owner-core.ts');
const DraftNotice = await import('./draft-notice-core.ts');

/** 予定・場所の編集の画面を開く。返す `render` はフォームを描き直す */
function openForm(path, { data, params, access = 'full' }) {
  const r = rig();
  const ops = [];
  const opens = [];
  const requireMap = {
    '@/components/domain/FeatureHead': { FeatureCard: 'FeatureCard' },
    '@/theme/tokens': Tokens,
    react: r.react,
    'react-native': names('Alert', 'ScrollView', 'Switch', 'View'),
    'expo-router': { router: { push() {} }, useLocalSearchParams: () => params },
    '@/components/proplus/map-canvas': names('MapCanvas'),
    '@/components/proplus/map-link-paste-button': names('MapLinkPasteButton'),
    '@/components/proplus/attachment-entry': names('AttachmentEntry'),
    '@/components/proplus/trip-links': names('NoteEventLink', 'EventNotes'),
    '@/lib/proplus/attachment-owner-core': AttachmentOwner,
    '@/components/proplus/no-trip-guide': names('NoTripGuide'),
    '@/components/proplus/proplus-ui': { ProPlusError: ProPlusErrorStub, ...names('AccessNotice', 'Chip', 'Notice', 'Row'), pp: {} },
    '@/components/themed-text': names('ThemedText'), '@/components/ui/LineIcon': { LineIcon: () => null },
    '@/components/ui/FormInput': names('FormInput'),
    '@/components/ui/GhostButton': names('GhostButton'),
    '@/components/ui/KeyboardDoneBar': names('KeyboardDoneBar'),
    '@/components/ui/PrimaryButton': names('PrimaryButton'),
    '@/components/ui/SecondaryButton': names('SecondaryButton'),
    '@/hooks/use-all-trip-names': { useAllTripNames: () => ({ trips: [] }) },
    '@/hooks/use-apply-flow': { useApplyFlow: () => ({ busy: false, deleting: false, errors: [], run: (op) => ops.push(op) }) },
    '@/hooks/use-event-calendar': { useEventCalendar: () => ({}) },
    '@/hooks/use-open-map-link': { useOpenMapLink: () => (p) => opens.push(p) },
    '@/hooks/use-opened-trip': { useOpenedTrip: () => Opened.OPENED_TRIP_IDLE },
    '@/hooks/use-place-location': { usePlaceLocation: () => ({ locate() {} }) },
    '@/hooks/use-proplus': { useContractLapsed: () => access === 'read_only', useNoContract: () => access !== 'full', useProPlusAccess: () => access, useProPlusData: () => ({ data, loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown: false }) },
    '@/hooks/use-trip-records': { useTripRecords: () => [] },
    '@/hooks/use-stack-when-wrapped': { useStackWhenWrapped: () => ({ rowStyle: null, buttonStyle: (s) => s, onTitleLayout: () => {} }) },
    '@/i18n': { useT: () => t, useAppLanguage: () => 'ja' },
    '@/i18n/region-format': { REGION_FORMAT: { clock: '24h' } },
    '@/lib/proplus/device-services': { deviceTimeZone: () => 'Asia/Tokyo' },
    '@/lib/proplus/edit-screen-common-core': Edit,
    '@/lib/proplus/events-ops-core': EventsOps,
    '@/lib/proplus/events-screen-core': EventsScreen,
    '@/lib/proplus/opened-trip-core': Opened,
    '@/lib/proplus/places-core': PlacesCore,
    '@/lib/proplus/places-ops-core': O,
    '@/lib/proplus/places-screen-core': S,
    '@/lib/proplus/schedule-nav-core': Nav,
    '@/lib/proplus/screen-flow-core': Flow,
    '@/lib/proplus/draft-notice-core': DraftNotice,
    '@/lib/proplus/trip-events-core': TripEvents,
    '@/stores/trip-store': { useTripStore: (sel) => sel({ activeTrip: { id: 1, name: '旅', started_at: null, ended_at: null } }) },
    '@/utils/format': { formatHomeAmount: () => '' },
    '@/utils/locale-date-core': LocaleDate,
  };
  const { default: Screen } = loadExports(SRC(path), requireMap);
  const outer = r.instance(Screen, {})();
  return { render: r.instance(outer.type, outer.props), ops, opens };
}

const ghost = (tree, key) => findAll(tree, 'GhostButton').find((n) => n.props.title === t(key));
const shown = (tree) => findAll(tree, 'ThemedText').map((n) => n.children.join(''));
const linkInput = (tree) => findAll(tree, 'FormInput').find((n) => n.props.label === t('proplus.mapLink.label'));

test('場所の編集：保存済みの名前・開く・貼る・案内の出る時・消す・保存の結線', () => {
  for (const [stored, key] of [[G, 'proplus.mapLink.found.google'], [APPLE, 'proplus.mapLink.found.apple']]) {
    const data = withLink(stored);
    const m = openForm('app/proplus/place-edit.tsx', { data, params: { id: 'pl1' } });
    const has = () => shown(m.render()).includes(t(key));
    assert.ok(has(), '保存済みの値を欄の見え方へ渡す');
    assert.equal(linkInput(m.render()).props.value, '', '保存済みの URL の文字は出さない');
    assert.equal(linkInput(m.render()).props.accessibilityLabel, t('proplus.mapLink.label'));
    assert.ok(shown(m.render()).includes(t('proplus.mapLink.note.place')));
    const open = ghost(m.render(), 'proplus.mapLink.open');
    assert.equal(open.props.accessibilityLabel, 'Bakeryを地図アプリで開く');
    open.props.onPress();
    assert.deepEqual(m.opens, [{ mapUrl: stored }]);
    // 打っている途中は案内を出さない → 離れると出す
    linkInput(m.render()).props.onChangeText('駅前');
    assert.equal(shown(m.render()).includes(t('proplus.mapLink.none')), false);
    linkInput(m.render()).props.onBlur();
    assert.ok(shown(m.render()).includes(t('proplus.mapLink.none')));
    assert.equal(has(), false, '案内の間は保存済みの名前を出さない');
    // 消す：入力だけを捨てる → もう一度で保存済みを消す指定
    ghost(m.render(), 'proplus.mapLink.clear').props.onPress();
    assert.ok(has());
    ghost(m.render(), 'proplus.mapLink.clear').props.onPress();
    assert.equal(has(), false);
    assert.equal(ghost(m.render(), 'proplus.mapLink.clear'), undefined);
    findAll(m.render(), 'PrimaryButton')[0].props.onPress();
    assert.equal(m.ops.at(-1)(data, ctx()).state.places[0].mapUrl, null);
  }
  // 貼り付けボタン（項目ごとに 2 回）・保存を押すと案内が出る
  const data = withLink(G);
  const m = openForm('app/proplus/place-edit.tsx', { data, params: { id: 'pl1' } });
  const paste = (text) => findAll(m.render(), 'MapLinkPasteButton')[0].props.onPaste(text);
  paste(APPLE);
  paste('店の名前');
  assert.ok(shown(m.render()).includes(t('proplus.mapLink.found.apple')));
  assert.equal(linkInput(m.render()).props.value, '');
  findAll(m.render(), 'PrimaryButton')[0].props.onPress();
  assert.equal(m.ops.at(-1)(data, ctx()).state.places[0].mapUrl, APPLE);
  linkInput(m.render()).props.onChangeText('駅前');
  findAll(m.render(), 'PrimaryButton')[0].props.onPress();
  assert.ok(shown(m.render()).includes(t('proplus.mapLink.none')), '保存を押した後は案内');
});

test('場所の編集（閲覧のみ）：名前と「開く」だけ。予定の編集：開けるリンクの場所を選んでいれば出て、押すと開く（座標は要らない）', () => {
  const data = withLink(G);
  const ro = openForm('app/proplus/place-edit.tsx', { data, params: { id: 'pl1' }, access: 'read_only' }).render();
  assert.equal(linkInput(ro), undefined);
  assert.equal(findAll(ro, 'MapLinkPasteButton').length, 0);
  assert.equal(ghost(ro, 'proplus.mapLink.clear'), undefined);
  assert.ok(ghost(ro, 'proplus.mapLink.open') && shown(ro).includes(t('proplus.mapLink.found.google')));
  const events = { ...data, events: [{ ...data.events[0], placeId: 'pl1' }] };
  for (const access of ['full', 'read_only']) {
    const m = openForm('app/proplus/event-edit.tsx', { data: events, params: { id: 'ev1' }, access });
    const open = ghost(m.render(), 'proplus.mapLink.open');
    assert.equal(open.props.accessibilityLabel, 'Bakeryを地図アプリで開く', access);
    open.props.onPress();
    assert.deepEqual(m.opens.map((p) => p.id), ['pl1']);
  }
  const none = openForm('app/proplus/event-edit.tsx', { data: { ...events, places: [{ ...data.places[0], mapUrl: UNKNOWN }] }, params: { id: 'ev1' } });
  assert.equal(ghost(none.render(), 'proplus.mapLink.open'), undefined);
});

const Places = await import('./places-core.ts');
const Categories = await import('../../config/categories.ts');

test('買い物マップのカード：開けるリンクの場所だけに「地図で開く」。押すとその場所を開く・門が閉じていれば出さない', () => {
  const places = [place('link', { mapUrl: G }), place('plain', {})];
  const source = SRC('app/proplus/map.tsx');
  for (const [access, expected] of [['full', ['link']], ['read_only', ['link']], ['upsell', []]]) {
    const m = mountScreen(source, {
      access, deviceTz: 'Asia/Tokyo', nowMs: 0, activeTrip: { id: 1, name: '旅', started_at: null, ended_at: null }, params: {}, data: { places, links: [], events: [] },
      requireOverrides: {
        'react-native': { ...names('Alert', 'Pressable', 'ScrollView', 'View'), StyleSheet: styleSheet },
        '@/components/proplus/map-canvas': names('MapCanvas'),
        '@/components/ui/GhostButton': names('GhostButton'),
        '@/config/categories': Categories,
        '@/hooks/use-trip-records': { useTripRecords: () => [] },
        '@/hooks/use-stack-when-wrapped': { useStackWhenWrapped: () => ({ rowStyle: null, buttonStyle: (s) => s, onTitleLayout: () => {} }) },
        '@/lib/proplus/device-services': { getCurrentLocation: async () => ({ status: 'denied' }), openExternalUrl: async () => true },
        '@/lib/proplus/places-core': Places,
        '@/theme/tokens': Tokens,
        '@/utils/format': { formatDisplayNumberText: (x) => x, formatHomeAmount: () => '' },
      },
    });
    const cards = [];
    const walk = (n) => {
      if (n === null || typeof n !== 'object') return;
      if (typeof n.type === 'function' && n.type.name === 'PlaceCard') cards.push(n);
      (n.children ?? []).forEach(walk);
    };
    walk(m.render());
    const opened = [];
    for (const c of cards) {
      const b = ghost(c.type(c.props), 'proplus.mapLink.open');
      if (b === undefined) continue;
      opened.push(c.props.place.id);
      assert.equal(b.props.accessibilityLabel, `場所${c.props.place.id}を地図アプリで開く`);
      b.props.onPress();
    }
    assert.deepEqual(opened, expected, access);
    assert.deepEqual(m.mapLinkOpens.map((p) => p.id), expected, access);
  }
});

test('辞書：地図のリンクのキーは 13 言語すべてにあり、差し込みの名前が同じ', () => {
  const keys = ['open', 'open.a11y', 'label', 'clear', 'found.google', 'found.apple', 'none', 'http', 'onlyOne', 'note', 'note.place'].map((k) => `proplus.mapLink.${k}`);
  assert.equal(APP_LANGUAGES.length, 13);
  for (const lang of APP_LANGUAGES) for (const key of keys) {
    const v = DICTIONARIES[lang][key];
    assert.ok(typeof v === 'string' && v !== '', `${lang}: ${key}`);
    assert.deepEqual(v.match(/\{\w+\}/g) ?? [], key.endsWith('a11y') ? ['{name}'] : [], `${lang}: ${key}`);
  }
});
