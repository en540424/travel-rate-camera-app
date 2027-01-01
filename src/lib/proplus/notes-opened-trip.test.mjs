/**
 * H-X25 5-B（B1）：メモの一覧・追加の画面が、経路の引数 `tripId` で開いた旅行（終了した旅行でもよい）を出す道。
 * 状態の表（`resolveNotesScreen`・`resolveNoteEdit` の `openedGate`）・経路 → 見え方 → 状態の通し（独立に書いた表）・2つの画面の結線（静的）を確かめる。
 * 守ること：形が違う引数は使用中の旅行へ落とさない・旅行の行が見つからない/読めない時は noTrip と別の状態・読んでいる間は loading・
 * 追加の画面へは経路で開いた旅行を渡す・題名は開いた旅行の名前・使用中と同じ旅行なら案内を出さない。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';

register('./ts-resolve-hook.mjs', import.meta.url);

const S = await import('./notes-screen-core.ts');
const Core = await import('./opened-trip-core.ts');
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');

const read = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
const LIST = stripComments(read('../../app/proplus/notes.tsx'));
const EDIT = stripComments(read('../../app/proplus/notes-edit.tsx'));

const ACCESS = ['hidden', 'upsell', 'read_only', 'full'];
const LOADS = [{ status: 'loading' }, { status: 'ok' }, { status: 'empty' }, { status: 'blocked', reason: 'invalid' }, { status: 'blocked', reason: 'read_error' }];
const GATES = [undefined, 'ready', 'loading', 'missing'];

// ─── 一覧の状態：openedGate ─────────────────────────────────────────────────────────

test('B1-1 一覧の状態：openedGate（旅行の行の読み込み）× アクセス × 読み込みの状態 × 旅行の有無の全組が、独立に書いた表と同じ', () => {
  let n = 0;
  for (const access of ACCESS) for (const loadStatus of LOADS) for (const deleteIncomplete of [false, true]) for (const saveUnknown of [false, true]) for (const tripId of [null, 7]) for (const openedGate of GATES) {
    n++;
    const got = S.resolveNotesScreen({ access, loadStatus, deleteIncomplete, saveUnknown, tripId, openedGate });
    const label = `${access}/${loadStatus.status}${loadStatus.reason ?? ''}/${deleteIncomplete}/${saveUnknown}/${tripId}/${openedGate}`;
    const editable = access === 'full' && (loadStatus.status === 'ok' || loadStatus.status === 'empty') && !deleteIncomplete && !saveUnknown;
    let want;
    if (access === 'hidden') want = { kind: 'hidden' };
    else if (loadStatus.status === 'loading') want = { kind: 'loading' };
    else if (loadStatus.status === 'blocked') want = { kind: 'blocked', reason: loadStatus.reason };
    else if (deleteIncomplete) want = { kind: 'blocked', reason: 'read_error' };
    else if (access === 'upsell') want = { kind: 'upsell' };
    else if (openedGate === 'loading') want = { kind: 'loading' }; // 旅行の行を読んでいる間（upsell の中身は見せない・権限の判断が先）
    else if (openedGate === 'missing') want = { kind: 'tripNotFound' }; // noTrip（旅行が無い）とは別
    else if (tripId === null) want = { kind: 'noTrip', editable: access === 'full' && (loadStatus.status === 'ok' || loadStatus.status === 'empty') && !deleteIncomplete };
    else want = { kind: 'ready', tripId, editable, actions: editable ? S.NOTE_ACTIONS_ALL : S.NOTE_ACTIONS_NONE, notice: saveUnknown ? 'saveUnknown' : null };
    assert.deepEqual(got, want, label);
  }
  assert.equal(n, 4 * 5 * 2 * 2 * 2 * 4);
});

test('B1-2 一覧の状態：openedGate を省いた呼び出し（今までの呼び方）は、ready と同じ', () => {
  for (const access of ACCESS) for (const tripId of [null, 7]) {
    const base = { access, loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown: false, tripId };
    assert.deepEqual(S.resolveNotesScreen(base), S.resolveNotesScreen({ ...base, openedGate: 'ready' }));
  }
});

// ─── 追加の画面の状態：openedGate ───────────────────────────────────────────────────────

test('B1-3 追加の画面の状態：追加では openedGate が noTrip より先・見るだけは denied・保存の結果が分からない間は writeBlocked が先。編集は openedGate を見ない', () => {
  const mk = (over) => ({ access: 'full', loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown: false, tripId: 7, notes: [], deleting: false, noteId: null, openedGate: 'ready', ...over });
  // 追加
  assert.deepEqual(S.resolveNoteEdit(mk({ openedGate: 'loading' })), { kind: 'loading' });
  assert.deepEqual(S.resolveNoteEdit(mk({ openedGate: 'missing' })), { kind: 'tripNotFound' });
  assert.deepEqual(S.resolveNoteEdit(mk({ openedGate: 'missing', tripId: null })), { kind: 'tripNotFound' }, '形が違う引数は旅行なし（null）で来る。noTrip でなく見つからない');
  assert.deepEqual(S.resolveNoteEdit(mk({ openedGate: 'loading', tripId: null })), { kind: 'loading' });
  assert.deepEqual(S.resolveNoteEdit(mk({ tripId: null })), { kind: 'noTrip' }, '引数が無く使用中の旅行も無い');
  assert.equal(S.resolveNoteEdit(mk({})).kind, 'form');
  assert.equal(S.resolveNoteEdit(mk({ openedGate: undefined })).kind, 'form', '省いた呼び出しは今まで通り');
  // 見るだけは旅行の有無・読み込みに依らず denied（書けない人に「見つかりません」を見せない順は、一覧の upsell と同じく権限が先）
  for (const openedGate of GATES) assert.deepEqual(S.resolveNoteEdit(mk({ access: 'read_only', openedGate })), { kind: 'denied' }, `read_only/${openedGate}`);
  // 保存の結果が分からない間は、旅行の読み込みより先に理由の案内
  for (const openedGate of GATES) assert.deepEqual(S.resolveNoteEdit(mk({ saveUnknown: true, openedGate })), { kind: 'writeBlocked', notice: 'saveUnknown' }, `saveUnknown/${openedGate}`);
  // 一覧と同じ上の状態（hidden・loading・blocked・upsell）は、openedGate に依らない
  for (const openedGate of GATES) {
    assert.deepEqual(S.resolveNoteEdit(mk({ access: 'hidden', openedGate })), { kind: 'hidden' });
    assert.deepEqual(S.resolveNoteEdit(mk({ access: 'upsell', openedGate })), { kind: 'upsell' });
    assert.deepEqual(S.resolveNoteEdit(mk({ loadStatus: { status: 'loading' }, openedGate })), { kind: 'loading' });
    assert.deepEqual(S.resolveNoteEdit(mk({ loadStatus: { status: 'blocked', reason: 'invalid' }, openedGate })), { kind: 'blocked', reason: 'invalid' });
  }
  // 編集：開くメモ自身の旅行を使う。openedGate は見ない（見つからない・読み込み中でも開ける）
  const note = { id: 'n1', tripId: 3, deletedAt: null };
  const live = S.resolveNoteEdit(mk({ noteId: 'n1', notes: [note], openedGate: 'ready', tripId: 7 }));
  for (const openedGate of ['loading', 'missing']) assert.deepEqual(S.resolveNoteEdit(mk({ noteId: 'n1', notes: [note], openedGate, tripId: 7 })), live, `edit/${openedGate}`);
  assert.equal(live.kind === 'form' ? live.tripId : null, 3, '編集はメモ自身の旅行');
});

// ─── 経路 → 見え方 → 状態の通し ──────────────────────────────────────────────────────────

const A5 = { id: 5, name: '使用中の旅' };
const ENDED9 = { status: 'ready', trip: { id: 9, name: 'ローマ', ended: true } };
const OPEN9 = { status: 'ready', trip: { id: 9, name: 'パリ', ended: false } };
const IDLE = { status: 'idle', trip: null };
const LOAD = { status: 'loading', trip: null };

/** 画面（メモの一覧）が組む通りに、経路の引数から状態を決める（画面の中の式をここに独立に書き直したもの。静的テストが画面と同じ形かを見る） */
function listOf(raw, activeTrip, loaded, access = 'full') {
  const route = Core.parseRouteTripId(raw);
  const activeTripId = activeTrip?.id ?? null;
  const opened = Core.openedTripView({ route, activeTrip, loaded });
  const screen = S.resolveNotesScreen({ access, loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown: false, tripId: Core.screenTripId(route, activeTripId), openedGate: opened.gate });
  return { kind: screen.kind, tripId: screen.kind === 'ready' ? screen.tripId : null, editable: screen.kind === 'ready' ? screen.editable : null, name: opened.name, banner: Core.openedTripBannerMessage(opened.banner), addParams: Core.routeTripParams(route) };
}

test('B1-4 通し（メモの一覧）：引数なし・終了した旅行・終了していない別の旅行・使用中と同じ旅行・読み込み中・消えた旅行・読めない・形が違う引数', () => {
  const E = { key: 'proplus.openedTrip.ended', params: { name: 'ローマ' } };
  const O = { key: 'proplus.openedTrip.other', params: { name: 'パリ' } };
  const NF = { key: 'proplus.openedTrip.notFound' };
  const table = [
    // [名前, 引数, 使用中, 読み込み, 期待]
    ['引数なし・使用中あり', undefined, A5, IDLE, { kind: 'ready', tripId: 5, name: '使用中の旅', banner: null, addParams: undefined }],
    ['引数なし・使用中なし', undefined, null, IDLE, { kind: 'noTrip', tripId: null, name: null, banner: null, addParams: undefined }],
    ['終了した旅行を開く', '9', A5, ENDED9, { kind: 'ready', tripId: 9, name: 'ローマ', banner: E, addParams: { tripId: '9' } }],
    ['終了した旅行を開く・使用中の旅行が無い', '9', null, ENDED9, { kind: 'ready', tripId: 9, name: 'ローマ', banner: E, addParams: { tripId: '9' } }],
    ['終了していない別の旅行を開く', '9', A5, OPEN9, { kind: 'ready', tripId: 9, name: 'パリ', banner: O, addParams: { tripId: '9' } }],
    ['使用中と同じ旅行を開く（行は待たない・案内なし）', '5', A5, IDLE, { kind: 'ready', tripId: 5, name: '使用中の旅', banner: null, addParams: { tripId: '5' } }],
    ['別の旅行・読み込み中', '9', A5, LOAD, { kind: 'loading', tripId: null, name: null, banner: null, addParams: { tripId: '9' } }],
    ['別の旅行・読み込みの前（idle）', '9', A5, IDLE, { kind: 'loading', tripId: null, name: null, banner: null, addParams: { tripId: '9' } }],
    ['消えた旅行（行が無い）', '9', A5, { status: 'ready', trip: null }, { kind: 'tripNotFound', tripId: null, name: null, banner: NF, addParams: { tripId: '9' } }],
    ['読めない', '9', A5, { status: 'failed', trip: null }, { kind: 'tripNotFound', tripId: null, name: null, banner: NF, addParams: { tripId: '9' } }],
    ['0', '0', A5, IDLE, { kind: 'tripNotFound', tripId: null, name: null, banner: NF, addParams: undefined }],
    ['負の数', '-1', A5, IDLE, { kind: 'tripNotFound', tripId: null, name: null, banner: NF, addParams: undefined }],
    ['小数', '1.0', A5, IDLE, { kind: 'tripNotFound', tripId: null, name: null, banner: NF, addParams: undefined }],
    ['配列', ['5'], A5, IDLE, { kind: 'tripNotFound', tripId: null, name: null, banner: NF, addParams: undefined }],
    ['空文字', '', A5, IDLE, { kind: 'tripNotFound', tripId: null, name: null, banner: NF, addParams: undefined }],
    ['桁あふれ', '99999999999999999', A5, IDLE, { kind: 'tripNotFound', tripId: null, name: null, banner: NF, addParams: undefined }],
    ['安全な整数を超える', '9007199254740992', A5, IDLE, { kind: 'tripNotFound', tripId: null, name: null, banner: NF, addParams: undefined }],
    ['形が違う・使用中なし', 'x', null, IDLE, { kind: 'tripNotFound', tripId: null, name: null, banner: NF, addParams: undefined }],
  ];
  for (const [name, raw, active, loaded, want] of table) {
    const got = listOf(raw, active, loaded);
    assert.deepEqual({ kind: got.kind, tripId: got.tripId, name: got.name, banner: got.banner, addParams: got.addParams }, want, name);
  }
  // 形が違う引数は、使用中の旅行のメモを出さない（どの権限でも ready にならない）
  for (const raw of ['0', '-1', '1.0', ' 1', '1e3', '１', '', null, ['5'], '99999999999999999', '9007199254740992']) for (const access of ['read_only', 'full']) {
    assert.notEqual(listOf(raw, A5, IDLE, access).kind, 'ready', `${JSON.stringify(raw)}/${access}`);
  }
  // 見るだけの人も終了した旅行のメモを見られる（書けない）
  assert.deepEqual([listOf('9', A5, ENDED9, 'read_only').kind, listOf('9', A5, ENDED9, 'read_only').editable], ['ready', false]);
  assert.deepEqual([listOf('9', A5, ENDED9, 'full').kind, listOf('9', A5, ENDED9, 'full').editable], ['ready', true]);
  // upsell は中身を出さない（旅行の読み込みの状態に依らない）
  for (const loaded of [IDLE, LOAD, ENDED9, { status: 'failed', trip: null }]) assert.equal(listOf('9', A5, loaded, 'upsell').kind, 'upsell');
});

test('B1-5 通し（追加の画面）：経路で開いた旅行へ追加する・使用中の旅行へは書かない・形が違う引数は追加の入口を出さない', () => {
  const pin = (raw, active) => Core.pinOpenedTripId(null, active?.id ?? null, Core.parseRouteTripId(raw));
  // 一覧が渡した引数（routeTripParams）を、追加の画面が同じ旅行に読み戻す
  for (const n of [1, 9, 42, 1234567890]) {
    const params = Core.routeTripParams({ kind: 'id', id: n });
    assert.equal(pin(params.tripId, A5), n);
  }
  assert.equal(pin(undefined, A5), 5, '引数なしは使用中の旅行（今まで通り）');
  assert.equal(pin(undefined, null), null);
  for (const raw of ['0', '-1', 'x', '', null, ['9'], '1.5']) assert.equal(pin(raw, A5), null, `形が違う ${JSON.stringify(raw)} は使用中の旅行へ落とさない`);
  // 追加の画面の状態：読み込み・見つからない・フォーム（追加先の旅行 id）
  const state = (raw, active, loaded) => {
    const route = Core.parseRouteTripId(raw);
    const opened = Core.openedTripView({ route, activeTrip: active, loaded });
    return S.resolveNoteEdit({ access: 'full', loadStatus: { status: 'ok' }, deleteIncomplete: false, saveUnknown: false, tripId: Core.pinOpenedTripId(null, active?.id ?? null, route), openedGate: opened.gate, noteId: null, notes: [], deleting: false });
  };
  assert.equal(state('9', A5, ENDED9).tripId, 9);
  assert.deepEqual(state('9', A5, LOAD), { kind: 'loading' });
  assert.deepEqual(state('9', A5, { status: 'ready', trip: null }), { kind: 'tripNotFound' });
  assert.deepEqual(state('0', A5, IDLE), { kind: 'tripNotFound' });
  assert.deepEqual(state(['9'], null, IDLE), { kind: 'tripNotFound' });
  assert.equal(state(undefined, A5, IDLE).tripId, 5);
  assert.deepEqual(state(undefined, null, IDLE), { kind: 'noTrip' });
});

// ─── 画面の結線（静的） ────────────────────────────────────────────────────────────────

test('B1-6 メモの一覧の画面：経路の引数 tripId を1回だけ厳密に読み・一覧の旅行・題名・案内・追加の画面への引数が、開いた旅行から決まる', () => {
  assert.match(LIST, /const \{ tripId: tripParam \} = useLocalSearchParams<\{ tripId\?: string \| string\[\] \}>\(\);/);
  assert.equal((LIST.match(/parseRouteTripId\(/g) ?? []).length, 1, '経路の引数を読むのは1回');
  assert.match(LIST, /const route = parseRouteTripId\(tripParam\);/);
  assert.match(LIST, /const listTripId = screenTripId\(route, activeTripId\);/);
  assert.match(LIST, /const loadedTrip = useOpenedTrip\(route\);/);
  assert.match(LIST, /const opened = openedTripView\(\{ route, activeTrip, loaded: loadedTrip \}\);/);
  assert.match(LIST, /const addParams = routeTripParams\(route\);/);
  assert.match(LIST, /resolveNotesScreen\(\{ access, loadStatus, deleteIncomplete, saveUnknown, tripId: listTripId, openedGate: opened\.gate \}\)/);
  assert.match(LIST, /router\.push\(\{ pathname: '\/proplus\/notes-edit', params: addParams \}\)/, '経路で開いた時は追加の画面へ tripId を渡す');
  assert.match(LIST, /router\.push\(\{ pathname: '\/proplus\/notes-edit', params: \{ id \} \}\)/, 'メモを開くのは id だけ');
  // 題名は開いた旅行の名前（使用中の旅行の名前を出さない）
  assert.match(LIST, /t\('proplus\.notes\.subtitle', \{ name: opened\.name \}\)/);
  assert.equal(/activeTrip\.name|activeTrip\?\.name/.test(LIST), false);
  // 案内と見つからない旅行
  assert.match(LIST, /const banner = openedTripBannerMessage\(opened\.banner\);/);
  assert.match(LIST, /\{banner !== null && <Notice>\{t\(banner\.key, banner\.params\)\}<\/Notice>\}/);
  assert.match(LIST, /if \(screen\.kind === 'tripNotFound'\)[\s\S]*?t\('proplus\.openedTrip\.notFound'\)[\s\S]*?if \(screen\.kind === 'noTrip'\)/, '見つからないは noTrip より前・別の文');
  // 使用中の旅行は、取り方・一覧の旅行・見え方の3か所だけ
  const rest = LIST.replace(/import[\s\S]*?;\n/g, '').replace(/const activeTrip = useTripStore\(\(s\) => s\.activeTrip\);\n/, '').replace(/const activeTripId = activeTrip\?\.id \?\? null;\n/, '')
    .replace('screenTripId(route, activeTripId)', '').replace('openedTripView({ route, activeTrip, loaded: loadedTrip })', '')
    // 帯の旅行の色の点（画面に名前を出している旅行と同じ旅行の色だけを返す）
    .replace('trip={openedTripTint({ route, activeTrip, loaded: loadedTrip })}', '');
  assert.equal(/\bactiveTrip(?:Id)?\b/.test(rest), false, '使用中の旅行を他の所で使わない');
  // 書き込み・選択・設定の変更をしない
  assert.equal(/setActiveTrip|useTrips\b|setSelectedCurrency|useSettingsStore/.test(LIST), false);
});

test('B1-7 メモの追加の画面：経路の引数 tripId で追加先の旅行を開き、初期値と固定し直しに route を渡し、無効な引数で描き直しを繰り返さない。案内は追加の時だけ', () => {
  assert.match(EDIT, /const \{ id, tripId: tripParam \} = useLocalSearchParams<\{ id\?: string; tripId\?: string \| string\[\] \}>\(\);/);
  assert.equal((EDIT.match(/parseRouteTripId\(/g) ?? []).length, 1);
  assert.match(EDIT, /const route = parseRouteTripId\(tripParam\);/);
  assert.match(EDIT, /const loadedTrip = useOpenedTrip\(route\);/);
  assert.match(EDIT, /const opened = openedTripView\(\{ route, activeTrip, loaded: loadedTrip \}\);/);
  // 開いた旅行の固定：経路の引数と組（OpenedPin）。初期値は経路の旅行が先。保存先 openedTripId は、毎回この描画の経路の引数から得る（settleOpenedPin）。
  // 経路の引数が変わった描画でも、案内・題の旅行（route）と保存先（openedTripId）が食い違わない（覚えた古い値を使わない）
  assert.match(EDIT, /const \[pin, setPin\] = useState<OpenedPin>\(\(\) => initialOpenedPin\(activeTripId, route\)\);/);
  assert.match(EDIT, /const settledPin = settleOpenedPin\(pin, activeTripId, route\);/);
  // 同じ物の時は set しない（描画中の set が止まる）
  assert.match(EDIT, /if \(settledPin !== pin\) setPin\(settledPin\);/);
  assert.match(EDIT, /const openedTripId = settledPin\.tripId;/);
  assert.equal(/\bsetOpenedTripId\b|\bpinnedTripId\b/.test(EDIT), false, '旧い形（経路の引数と組にしない固定）を持たない');
  // フォームは経路の引数の鍵でも作り直す（未保存の下書きを別の旅行へ持ち越さない）
  assert.match(EDIT, /<NoteEditForm\s+key=\{`\$\{id \?\? 'new'\}:\$\{settledPin\.key\}`\}/);
  assert.match(EDIT, /tripId: openedTripId, openedGate: opened\.gate, noteId: id \?\? null/);
  assert.match(EDIT, /case 'tripNotFound':[\s\S]*?t\('proplus\.openedTrip\.notFound'\)/);
  assert.match(EDIT, /banner=\{opened\.banner\}/);
  // 案内：追加の時だけ（編集はメモ自身の旅行の案内）・同じ内容の他の旅行の案内を二重に出さない
  assert.match(EDIT, /const openedBanner = mode === 'create' \? openedTripBannerMessage\(banner\) : null;/);
  assert.match(EDIT, /\{openedBanner !== null && <Notice>\{t\(openedBanner\.key, openedBanner\.params\)\}<\/Notice>\}/);
  assert.match(EDIT, /\{otherTrip !== null && openedBanner === null && \(/);
  assert.equal(/setActiveTrip|useTrips\b|setSelectedCurrency|useSettingsStore/.test(EDIT), false);
  // 追加の旅行の読み取り（otherTrip）は、今まで通り開いた旅行が使用中と違う時に旅行の名前を引く
  assert.match(EDIT, /useAllTripNames\(tripId !== activeTripId\)/);
});

test('B1-8 辞書：メモの題名・案内の文は旅行の名前を差し込む（{name}）。見つからない文は名前を持たない（日本語）', () => {
  assert.match(DICTIONARIES.ja['proplus.notes.subtitle'], /\{name\}/);
  assert.match(DICTIONARIES.ja['proplus.openedTrip.ended'], /\{name\}/);
  assert.match(DICTIONARIES.ja['proplus.openedTrip.other'], /\{name\}/);
  assert.equal(/\{name\}/.test(DICTIONARIES.ja['proplus.openedTrip.notFound']), false);
});
