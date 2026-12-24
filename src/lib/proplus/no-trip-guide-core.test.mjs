/**
 * H-X28 3-A：進行中（使用中）の旅行が無い時の Pro+ の画面の案内と道（`no-trip-guide-core.ts`・`components/proplus/no-trip-guide.tsx`・各画面の `noTrip` の枝・Pro+ のホーム）。
 * 決定（2026-12-05）：旅行が無い時は、その旨の案内・新しい旅行の作成への道・既存と過去の旅行への道を出す。**過去の旅行を勝手に選ばない**（この単位の中の話。行き先の `/trip-list`・`/trip-create` が開いた時にする自動の選択〈`useTrips()` の初回マウント〉は今までの仕組みのまま・発注書 §3-1 の論点）。具体の UI は実機の確認の後に調整する。
 * ここが固定すること：
 * - 純粋関数の出す物（文のキー・道の行き先と順）・ホームの出し分け（旅行が無い時だけ。id が 0 でも「ある」）
 * - 辞書（13言語）の3つの文と、使わなくなった旧い文が辞書に残っていないこと
 * - 各 core の `noTripMessageKey`（4つ）が、権限（`editable`）に依らず同じ新しい文のキーを返すこと。`noTrip` の判定の順は今まで通り（詳しい全組は各 core の試験）
 * - 静的：12画面の `noTrip` の枝が共通の部品を使い、古い道（`/trip-list` だけの1ボタン）・古い文のキーが残っていないこと／ホームは門の中で、使用中の旅行を読むだけで出し分けること
 * - **選ばない・書かない**：新しい core・部品・ホーム・14画面が、旅行を選ぶ・store や DB へ書く・通貨に触れる道を持たないこと（`useTripStore` は `(s) => s.activeTrip` を読むだけ）
 * 部品が画面に描く様子（ボタンの見た目）は実機の確認の後。変異は `scripts/proplus-mutation-check.mjs` の `HX28-`。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';

import { readSource, stripComments } from './proplus-static-sources.mjs';

register('./ts-resolve-hook.mjs', import.meta.url);
const G = await import('./no-trip-guide-core.ts');
const NOTES = await import('./notes-screen-core.ts');
const REMINDERS = await import('./reminders-screen-core.ts');
const LISTS = await import('./lists-screen-core.ts');
const ATTACHMENTS = await import('./attachments-screen-core.ts');
const BOOT = await import('./active-trip-boot-core.ts');
const FLOW = await import('./screen-flow-core.ts');
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');
const { APP_LANGUAGES, createTranslator, placeholdersOf } = await import('../../i18n/i18n-core.ts');

const tJa = createTranslator(DICTIONARIES, 'ja');
const codeOf = (p) => stripComments(readSource(p));

// ─── 純粋関数 ───────────────────────────────────────────────────────────────

test('案内：文のキーと、道（作る・一覧の順）。行き先は今のアプリの作成・一覧の画面', () => {
  const g = G.noTripGuide();
  assert.equal(g.messageKey, 'proplus.ui.noTrip.message');
  assert.deepEqual(g.actions.map((a) => [a.id, a.labelKey, a.href]), [
    ['create', 'proplus.ui.noTrip.create', '/trip-create'],
    ['list', 'proplus.ui.noTrip.list', '/trip-list'],
  ]);
  assert.equal(G.NO_TRIP_MESSAGE_KEY, g.messageKey);
  // 行き先の画面が実在する（経路の綴りの取り違え・画面の改名で、押すと行き止まりになるのを防ぐ）。作る画面は root の Stack にも登録されている
  for (const a of g.actions) assert.ok(fs.existsSync(`src/app${a.href}.tsx`), `${a.href} の画面`);
  assert.match(codeOf('src/app/_layout.tsx'), /<Stack\.Screen name="trip-create"/);
  // アプリの中のパス（`internalHref` が外のパス・不正なパスのとき差し替える fallback にならない）
  for (const a of g.actions) assert.equal(FLOW.internalHref(a.href), a.href, a.href);
});

test('案内：呼ぶたびに同じ物・道の表は書き換えられない・入力を取らない（権限・旅行の有無に依らない）', () => {
  assert.deepEqual(G.noTripGuide(), G.noTripGuide());
  assert.equal(G.noTripGuide.length, 0);
  assert.ok(Object.isFrozen(G.NO_TRIP_ACTIONS));
  for (const a of G.NO_TRIP_ACTIONS) assert.ok(Object.isFrozen(a));
  assert.throws(() => { 'use strict'; G.NO_TRIP_ACTIONS.push({ id: 'create', labelKey: 'x', href: '/' }); }, TypeError);
  assert.equal(G.NO_TRIP_ACTIONS.length, 2);
});

test('ホーム：使用中の旅行が無い（null）時だけ出す。id があれば（0 を含め）出さない', () => {
  assert.equal(G.showHomeNoTripGuide(null), true);
  for (const id of [1, 2, 0, 9999]) assert.equal(G.showHomeNoTripGuide(id), false, String(id));
  // 引数は旅行の id だけ（門の状態・権限を取らない：読み込み中に出さない保証は構造の側＝下の「ホームは門の中」）
  assert.equal(G.showHomeNoTripGuide.length, 1);
});

test('門：読み込み中・読めなかった時は画面（ホーム）を描かない。描かれた時点で読み込みは終わっている', () => {
  assert.equal(BOOT.tripGateView('loading'), 'loading');
  assert.equal(BOOT.tripGateView('failed'), 'failed');
  assert.equal(BOOT.tripGateView('ready'), 'content');
  // 旅行が無くても（`none`）門は ready にする。そこで初めてホームが「進行中の旅行がありません」を出す（旅行は選ばない）
  assert.equal(BOOT.bootStatusOf('none'), 'ready');
  assert.equal(BOOT.bootStatusOf('failed'), 'failed');
  assert.equal(BOOT.initialBootStatus(null), 'loading', 'store が空なら、読むまで読み込み中');
  // 使用中の旅行が無い（アーカイブ済みだけ・使用中の印が無い）時は、旅行を選ばない
  const rows = [
    { id: 2, is_active: 0, archived_at: null, base_currency: 'USD' },
    { id: 1, is_active: 1, archived_at: '2026-01-01T00:00:00Z', base_currency: 'EUR' },
  ];
  assert.equal(BOOT.pickActiveTrip(rows), null, '旅行を勝手に選ばない（先頭・使用中の印のある終了した旅行も選ばない）');
  assert.deepEqual(BOOT.planBoot(null, rows), { kind: 'none' });
});

test('ホームは門の中：layout の門の children だけにホームの Stack.Screen があり、門は content の時だけ children を描く。ホームから useTripBoot を呼ばない', () => {
  const layout = codeOf('src/app/proplus/_layout.tsx');
  const gateAt = layout.indexOf('<ProPlusTripGate>');
  const gateEnd = layout.indexOf('</ProPlusTripGate>');
  const homeAt = layout.indexOf('<Stack.Screen name="index"');
  assert.ok(gateAt >= 0 && gateEnd > gateAt && homeAt > gateAt && homeAt < gateEnd, 'ホームは門の中');
  // 門は本物の部品（layout の中で素通しの部品に作り直して、ホームを門の外と同じにしない）。門の名前は import・開く・閉じるの3か所だけ
  assert.match(layout, /import \{ ProPlusTripGate \} from '@\/components\/proplus\/proplus-trip-gate';/, '門は本物の部品を import する');
  assert.equal((layout.match(/ProPlusTripGate/g) ?? []).length, 3, '門の名前は import・開く・閉じるの3か所だけ');
  assert.match(codeOf('src/components/proplus/proplus-trip-gate.tsx'), /if \(view === 'content'\) return <>\{children\}<\/>;/);
  const home = codeOf('src/app/proplus/index.tsx');
  assert.equal(/use-trip-boot|useTripBoot|use-trips|useTrips\b/.test(home), false, 'ホームは読み込みを起こさない（門だけが起こす）');
});

test('「旅行の一覧（終了した旅行を含む）」の約束：道の行き先の一覧の画面は、終了した旅行（archived_at がある旅行）も読み、並びに入れ、終了の印を付けて出す', () => {
  // 案内の一覧のボタンの行き先は /trip-list（辞書の文が「終了した旅行を含む」と言う相手）
  assert.equal(G.NO_TRIP_ACTIONS.find((a) => a.id === 'list').href, '/trip-list');
  const hist = codeOf('src/hooks/use-all-history.ts');
  const list = codeOf('src/app/trip-list.tsx');
  // 読み込み：終了した旅行も含む全旅行（getAllTrips）。終了していない旅行だけの getActiveTrips ではない
  assert.match(hist, /getAllTrips\(db\),/);
  assert.equal(/getActiveTrips/.test(hist), false, '一覧の旅行の読み込みは終了した旅行を落とさない');
  // 一覧の画面はその全旅行（tripMap）を使い、終了していない旅行の後ろへ終了した旅行を続ける（落とさない）
  assert.match(list, /const \{ tripMap, totalsByTrip, reload \} = useAllHistory\(\);/);
  assert.match(list, /const live = all\.filter\(\(t\) => t\.archived_at == null\)[^;]*;\s*const archived = all\.filter\(\(t\) => t\.archived_at != null\);\s*return \[\.\.\.live, \.\.\.archived\];/);
  assert.match(list, /const others = trips\.filter\(\(t\) => t\.id !== active\?\.id\);/);
  // 終了した旅行には終了の印（trip.badge.ended）を付け、押すと記録の一覧へ行ける（辞書の「終了」の語の元）
  assert.match(list, /archived && <View style=\{styles\.endBadge\}><ThemedText style=\{styles\.endBadgeText\}>\{tr\('trip\.badge\.ended'\)\}<\/ThemedText><\/View>/);
  assert.match(list, /if \(t\.archived_at != null \|\| isReadOnlyTrip\(t\.id\)\) \{\s*router\.push\(\{ pathname: '\/trip-records'/);
});

// ─── 辞書 ─────────────────────────────────────────────────────────────────

const NEW_KEYS = ['proplus.ui.noTrip.message', 'proplus.ui.noTrip.create', 'proplus.ui.noTrip.list'];
/** 共通の案内へ替えて辞書から消した旧い文（H-X28 3-A）。画面・core のどこにも、辞書にも残さない */
const RETIRED_KEYS = [
  'proplus.schedule.pickTrip.action', 'proplus.schedule.pickTrip', 'proplus.event.needTrip',
  'proplus.notes.pickTrip', 'proplus.notes.pickTrip.readOnly', 'proplus.lists.pickTrip', 'proplus.lists.pickTrip.readOnly',
  'proplus.reminders.pickTrip', 'proplus.reminders.pickTrip.readOnly', 'proplus.attachments.pickTrip', 'proplus.attachments.pickTrip.readOnly',
];

test('辞書：新しい3つの文が13言語にあり、差し込みが無く、空でない。ja の文は決めた文言・案内の文とボタンは別の文', () => {
  assert.equal(APP_LANGUAGES.length, 13);
  assert.equal(tJa('proplus.ui.noTrip.message'), '進行中（使用中）の旅行がありません。');
  assert.equal(tJa('proplus.ui.noTrip.create'), '新しい旅行を作る');
  assert.equal(tJa('proplus.ui.noTrip.list'), '旅行の一覧（終了した旅行を含む）');
  for (const lang of APP_LANGUAGES) {
    const texts = NEW_KEYS.map((k) => DICTIONARIES[lang][k]);
    for (const [i, v] of texts.entries()) {
      assert.equal(typeof v, 'string', `${lang} ${NEW_KEYS[i]}`);
      assert.ok(v.trim().length > 0, `${lang} ${NEW_KEYS[i]}: 空`);
      assert.deepEqual([...placeholdersOf(v)], [], `${lang} ${NEW_KEYS[i]}: 差し込みが無い`);
    }
    assert.equal(new Set(texts).size, 3, `${lang}: 3つの文はすべて別`);
    if (lang !== 'ja') for (const [i, v] of texts.entries()) assert.notEqual(v, DICTIONARIES.ja[NEW_KEYS[i]], `${lang} ${NEW_KEYS[i]}: ja のまま`);
  }
  // 一覧のボタンは「終了した旅行を含む」と言う（決定の文言）。en は文そのものを固定する
  assert.equal(DICTIONARIES.en['proplus.ui.noTrip.list'], 'Trip list (including ended trips)');
  assert.equal(DICTIONARIES.en['proplus.ui.noTrip.create'], 'Create a new trip');
  assert.equal(DICTIONARIES.en['proplus.ui.noTrip.message'], 'There is no trip in progress (in use).');
});

test('辞書：「終了」の語（旅行の一覧の終了の印 trip.badge.ended の語）は、13言語とも一覧のボタンの文だけにあり、案内の文と作るボタンの文には無い', () => {
  // 語尾が性・数で変わる言語（it：Terminato → terminati）は語幹で比べる。語幹は印の語の先頭であること（印の語から外れていないこと）も確かめる
  const ENDED_STEM = { it: 'terminat' };
  const norm = (s) => s.normalize('NFC').toLowerCase();
  for (const lang of APP_LANGUAGES) {
    const badge = norm(DICTIONARIES[lang]['trip.badge.ended']);
    const stem = ENDED_STEM[lang] ?? badge;
    assert.ok(stem.length >= 2 && badge.startsWith(stem), `${lang}: 語幹「${stem}」は終了の印「${badge}」の先頭`);
    const [message, create, list] = NEW_KEYS.map((k) => norm(DICTIONARIES[lang][k]));
    assert.equal(message.includes(stem), false, `${lang}: 案内の文に「終了」の語が混ざらない`);
    assert.equal(create.includes(stem), false, `${lang}: 作るボタンの文に「終了」の語が混ざらない`);
    assert.equal(list.includes(stem), true, `${lang}: 一覧のボタンの文は「終了した旅行を含む」と言う（${stem}）`);
  }
});

test('辞書：旧い「旅行を選ぶ」系の文は13言語から消えていて、画面・core・試験の表のどこにも参照が残っていない', () => {
  for (const lang of APP_LANGUAGES) for (const k of RETIRED_KEYS) assert.equal(Object.hasOwn(DICTIONARIES[lang], k), false, `${lang} ${k}`);
  const files = [...SCREEN_FILES, HOME, 'src/lib/proplus/notes-screen-core.ts', 'src/lib/proplus/reminders-screen-core.ts', 'src/lib/proplus/lists-screen-core.ts', 'src/lib/proplus/attachments-screen-core.ts', COMPONENT, CORE];
  for (const f of files) for (const k of RETIRED_KEYS) assert.equal(codeOf(f).includes(`'${k}'`), false, `${f}: ${k}`);
});

test('辞書：新しい3キーは core が使っている（使われない文を辞書に残さない）', () => {
  const core = codeOf(CORE);
  for (const k of NEW_KEYS) assert.ok(core.includes(`'${k}'`), k);
});

// ─── 各 core ───────────────────────────────────────────────────────────────

test('各 core の noTripMessageKey（メモ・リマインダー・リスト・添付）は、editable に依らず同じ新しい文のキー。画面の noTrip の判定は今まで通り（権限・読み込みが先、旅行が無ければ noTrip）', () => {
  for (const [name, fn] of [['notes', NOTES.noTripMessageKey], ['reminders', REMINDERS.noTripMessageKey], ['lists', LISTS.noTripMessageKey], ['attachments', ATTACHMENTS.attachmentsNoTripMessageKey]]) {
    assert.equal(fn(true), G.NO_TRIP_MESSAGE_KEY, `${name} true`);
    assert.equal(fn(false), G.NO_TRIP_MESSAGE_KEY, `${name} false`);
  }
  const ok = { status: 'ok' };
  const base = { loadStatus: ok, deleteIncomplete: false, saveUnknown: false, tripId: null };
  // H-X25 5-B（B3a）：リストの一覧の入力の名前を activeTripId から tripId へ替えた（一覧に出す旅行は使用中の旅行とは限らない）。意味は同じ（旅行が無い）
  const lbase = { loadStatus: ok, deleteIncomplete: false, saveUnknown: false, tripId: null };
  // 旅行が無い時：full・read_only は noTrip（editable は権限の上で書けるか）、upsell は旅行の有無に依らず upsell、読み込み中は loading
  assert.deepEqual(NOTES.resolveNotesScreen({ ...base, access: 'full' }), { kind: 'noTrip', editable: true });
  assert.deepEqual(NOTES.resolveNotesScreen({ ...base, access: 'read_only' }), { kind: 'noTrip', editable: false });
  assert.equal(NOTES.resolveNotesScreen({ ...base, access: 'upsell' }).kind, 'upsell');
  assert.equal(NOTES.resolveNotesScreen({ ...base, access: 'full', loadStatus: { status: 'loading' } }).kind, 'loading');
  assert.deepEqual(REMINDERS.resolveRemindersScreen({ ...base, access: 'full' }), { kind: 'noTrip', editable: true });
  assert.equal(REMINDERS.resolveRemindersScreen({ ...base, access: 'upsell' }).kind, 'upsell');
  assert.equal(ATTACHMENTS.resolveAttachmentsScreen({ ...base, access: 'full', target: { kind: 'trip' } }).kind, 'noTrip');
  assert.equal(ATTACHMENTS.resolveAttachmentsScreen({ ...base, access: 'upsell', target: { kind: 'trip' } }).kind, 'upsell');
  assert.equal(LISTS.resolveListsScreen({ ...lbase, access: 'full', list: 'packing', scope: 'trip' }).kind, 'noTrip');
  assert.equal(LISTS.resolveListsScreen({ ...lbase, access: 'upsell', list: 'packing', scope: 'trip' }).kind, 'upsell');
  // 日常の買い物は旅行を要らない（旅行が無くても案内を出さず一覧）
  assert.equal(LISTS.resolveListsScreen({ ...lbase, access: 'full', list: 'shopping', scope: 'daily' }).kind, 'ready');
});

// ─── 静的：画面・部品 ──────────────────────────────────────────────────────

const A = 'src/app/proplus/';
/** `noTrip` の枝（案内）を持つ12画面と、文のキーを core から受ける画面（`messageKey` を渡す）／渡さない画面 */
const WITH_CORE_KEY = {
  [`${A}notes.tsx`]: 'noTripMessageKey(screen.editable)',
  [`${A}reminders.tsx`]: 'noTripMessageKey(screen.editable)',
  [`${A}lists.tsx`]: 'noTripMessageKey(screen.editable)',
  [`${A}attachments.tsx`]: 'attachmentsNoTripMessageKey(screen.editable)',
  [`${A}lists-copy.tsx`]: 'noTripMessageKey(true)',
  [`${A}lists-edit.tsx`]: 'noTripMessageKey(true)',
  [`${A}reminders-edit.tsx`]: 'noTripMessageKey(true)',
};
const WITHOUT_KEY = [`${A}schedule.tsx`, `${A}event-edit.tsx`, `${A}attachments-add.tsx`, `${A}attachments-detail.tsx`, `${A}notes-edit.tsx`, `${A}import.tsx`, `${A}trip-hub.tsx`, `${A}assist.tsx`];
const SCREEN_FILES = [...Object.keys(WITH_CORE_KEY), ...WITHOUT_KEY];
const HOME = `${A}index.tsx`;
const COMPONENT = 'src/components/proplus/no-trip-guide.tsx';
const CORE = 'src/lib/proplus/no-trip-guide-core.ts';

// 期待の変更の理由（PP-09-B）：「貼り付けて追加」（`import.tsx`）も旅行が要る画面なので、同じ案内の部品を使う（12 → 13）
// PP-01 の旅行ハブ（`trip-hub.tsx`）の「使用中の旅行が無い」も同じ案内の部品（13 → 14）
// PP-09 の「AI に相談」（`assist.tsx`）も同じ（14 → 15）
test('15画面の noTrip の枝は共通の部品 NoTripGuide を使う（core の文のキーを持つ画面は messageKey で渡し、持たない画面は渡さない）。古い1ボタンの道・古い文のキーは残らない', () => {
  assert.equal(SCREEN_FILES.length, 15);
  for (const f of SCREEN_FILES) {
    const code = codeOf(f);
    assert.match(code, /import \{ NoTripGuide \} from '@\/components\/proplus\/no-trip-guide';/, f);
    const uses = [...code.matchAll(/<NoTripGuide\b[^>]*\/>/g)].map((m) => m[0]);
    assert.equal(uses.length, 1, `${f}: 案内は noTrip の枝に1つ`);
    const want = WITH_CORE_KEY[f];
    assert.equal(uses[0], want === undefined ? '<NoTripGuide />' : `<NoTripGuide messageKey={${want}} />`, f);
    // 古い道・古い文：「旅行を選ぶ・作る」の1ボタンで /trip-list へ行く書き方、画面に直接書いた文のキー
    assert.equal(/router\.push\('\/trip-list'\)|router\.push\('\/trip-create'\)/.test(code), false, `${f}: 道の行き先は画面に書かない（core の値）`);
    assert.equal(/pickTrip|needTrip/.test(code), false, `${f}: 古い文のキー`);
    // 案内の枝は `noTrip` の状態の中にある。期待の変更の理由（H-X25 5-B B3b）：予定の一覧も状態の型（`resolveScheduleScreen`：loading・tripNotFound・noTrip・ready）を持つようになり、
    // 案内の枝は `screen.kind === 'noTrip'` の中（以前は状態の型を持たず `!activeTrip` の枝だった）。経路で開いた旅行が見つからない時は、この案内ではなく別の案内（旅行が見つかりません）
    const at = code.indexOf('<NoTripGuide');
    const before = code.slice(Math.max(0, at - 700), at);
    assert.ok(/'noTrip'/.test(before), `${f}: noTrip の枝の中`);
  }
});

test('部品 NoTripGuide：文は core の文のキー（messageKey があればそれ）・ボタンは core の道を順に並べ、押すと internalHref を通した行き先へ push する。行き先を直書きしない', () => {
  const code = codeOf(COMPONENT);
  assert.match(code, /const guide = noTripGuide\(\);/);
  assert.match(code, /<Notice>\{t\(messageKey \?\? guide\.messageKey\)\}<\/Notice>/);
  assert.match(code, /\{guide\.actions\.map\(\(action\) => \(\s*<SecondaryButton key=\{action\.id\} title=\{t\(action\.labelKey\)\} onPress=\{\(\) => router\.push\(internalHref\(action\.href\)\)\} \/>\s*\)\)\}/);
  assert.equal(/'\/trip-(?:list|create)'/.test(code), false, '行き先は core の値だけ');
  assert.equal((code.match(/router\./g) ?? []).length, 1, 'router は押された道への push の1か所だけ');
  // ボタンの使う部品：文の部品も道のボタンも既存の Pro+ の部品
  assert.match(code, /import \{ Notice \} from '@\/components\/proplus\/proplus-ui';/);
  assert.match(code, /import \{ SecondaryButton \} from '@\/components\/ui\/SecondaryButton';/);
});

test('Pro+ のホーム：使用中の旅行が無い時だけ、案内を feature の一覧より上（AccessNotice の後）に出す。旅行は読むだけ', () => {
  const code = codeOf(HOME);
  assert.match(code, /import \{ NoTripGuide \} from '@\/components\/proplus\/no-trip-guide';/);
  assert.match(code, /import \{ showHomeNoTripGuide \} from '@\/lib\/proplus\/no-trip-guide-core';/);
  assert.match(code, /const activeTrip = useTripStore\(\(s\) => s\.activeTrip\);/);
  const guide = "{showHomeNoTripGuide(activeTrip?.id ?? null) && <NoTripGuide />}";
  assert.equal(code.split(guide).length - 1, 1, '案内はホームに1つ・旅行が無い時だけの条件つき');
  const at = code.indexOf(guide);
  assert.ok(code.indexOf('<AccessNotice') < at, 'AccessNotice の後');
  assert.ok(at < code.indexOf("t('proplusHome.section.features')"), '機能の一覧より上');
  // PP-01：案内より上に、使用中の旅行がある時だけの「旅のしおり」のカードがある（案内とは同時に出ない）。件数の一覧は地図の行で見分ける
  assert.ok(at < code.indexOf("t('proplus.feature.map.title')"), '件数の一覧より上');
});

test('選ばない・書かない：新しい core・部品・ホーム・15画面は、旅行を選ぶ・store や DB へ書く・通貨に触れる道を持たない（useTripStore は activeTrip を読むだけ）', () => {
  const FORBIDDEN = /\buseTrips\b|hooks\/use-trips|use-trip-boot|\buseTripBoot\b|\bsetActiveTrip\b|\bswitchTrip\b|settings-store|\buseSettingsStore\b|\bsetSelectedCurrency\b|\.runAsync|\.execAsync|\bINSERT\b|\bUPDATE |\bDELETE |localStorage\.setItem|\.getState\(\)|\bapply\(/;
  for (const f of [CORE, COMPONENT, HOME, ...SCREEN_FILES]) {
    const code = codeOf(f);
    assert.equal(FORBIDDEN.test(code), false, `${f}: ${FORBIDDEN.exec(code)?.[0]}`);
    // useTripStore は import の後は `(s) => s.activeTrip` の形だけ（セレクターで読むだけ。set・getState・別のセレクターを書かない）
    const rest = code.replace(/import \{ useTripStore \} from '@\/stores\/trip-store';/, '');
    for (const m of rest.matchAll(/useTripStore/g)) assert.ok(rest.slice(m.index).startsWith('useTripStore((s) => s.activeTrip)'), `${f}: useTripStore の使い方`);
  }
  // core と部品は trip-store を import すらしない（旅行の id はホームが読んで渡す）
  for (const f of [CORE, COMPONENT]) assert.equal(/trip-store/.test(codeOf(f)), false, f);
  // 案内の部品を使うのは、ホームと14画面だけ（旅行を選ぶ・書く道に使われない）
  const importers = [];
  const walk = (dir) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = `${dir}/${ent.name}`;
      if (ent.isDirectory()) walk(p);
      else if (/\.(ts|tsx)$/.test(ent.name) && !/no-trip-guide\.tsx$/.test(ent.name) && /@\/components\/proplus\/no-trip-guide'/.test(fs.readFileSync(p, 'utf8'))) importers.push(p);
    }
  };
  walk('src');
  assert.deepEqual(importers.sort(), [HOME, ...SCREEN_FILES].sort());
});

test('辞書の外に日本語を書かない：新しい core・部品に日本語の直書きが無い（文は辞書のキー）', () => {
  for (const f of [CORE, COMPONENT]) assert.equal(/[぀-ヿ一-鿿]/.test(codeOf(f)), false, f);
});
