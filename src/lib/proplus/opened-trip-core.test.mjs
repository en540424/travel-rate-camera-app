/**
 * H-X25 5-B（B0）：開いている旅行の核（`opened-trip-core.ts`）と、旅行の行を読むだけの hook。
 * 経路の引数 `tripId` の読み方・固定・一覧の旅行・読み込みの状態・画面の見え方・案内の文を、独立に書いた表で確かめる（実装の表を import して比べない）。
 * 守ること：形が違う引数を「引数なし」と同じに読まない（使用中の旅行へ落とさない）・経路の旅行が先・使用中と同じ旅行なら案内を出さない・hook は読むだけ。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';

register('./ts-resolve-hook.mjs', import.meta.url);

const Core = await import('./opened-trip-core.ts');
const Notes = await import('./notes-screen-core.ts');
const Common = await import('./edit-screen-common-core.ts');
const Att = await import('./attachments-screen-core.ts');
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');
const { APP_LANGUAGES, placeholdersOf } = await import('../../i18n/i18n-core.ts');
const { tripNameRowOfDb, tripNameRowOfStored } = await import('./trip-names-core.ts');
const { importedBindings } = await import('./static-ast-rules.mjs');

const NONE = { kind: 'none' };
const INVALID = { kind: 'invalid' };
const id = (n) => ({ kind: 'id', id: n });
const read = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

// ─── 経路の引数の読み方 ────────────────────────────────────────────────────────────

test('B0-1 parseRouteTripId：読み方の表（正しい形だけが id・形が違えば invalid・無いだけが none）', () => {
  const table = [
    // [入力, 読み結果, 理由]
    [undefined, NONE, '引数が無い'],
    ['1', id(1), '最小'],
    ['7', id(7), '1桁'],
    ['42', id(42), '2桁'],
    ['1234567890', id(1234567890), '10桁'],
    ['99999999999', id(99999999999), '11桁'],
    ['1766480000000', id(1766480000000), '13桁（Web の採番＝Date.now()）'],
    ['9007199254740991', id(9007199254740991), '16桁の最大の安全な整数'],
    ['0', INVALID, '0 は旅行の id ではない'],
    ['00', INVALID, '先頭 0'],
    ['01', INVALID, '先頭 0'],
    ['-1', INVALID, '符号'],
    ['+1', INVALID, '符号'],
    ['1.0', INVALID, '小数'],
    ['1.5', INVALID, '小数'],
    [' 1', INVALID, '先頭の空白'],
    ['1 ', INVALID, '末尾の空白'],
    ['1\n', INVALID, '末尾の改行（`$` が改行の前で終わらない）'],
    ['\n1', INVALID, '先頭の改行'],
    ['1e3', INVALID, '指数'],
    ['0x10', INVALID, '16進'],
    ['１', INVALID, '全角の数字'],
    ['０１', INVALID, '全角の数字（先頭 0 つき）'],
    ['١', INVALID, 'アラビア・インドの数字'],
    ['١٢', INVALID, 'アラビア・インドの数字'],
    ['9007199254740992', INVALID, '16桁で安全な整数でない'],
    ['9007199254740993', INVALID, '16桁で安全な整数でない（丸めると別の id になる）'],
    ['10000000000000000', INVALID, '17桁（桁あふれ）'],
    ['99999999999999999', INVALID, '17桁（桁あふれ）'],
    ['123456789012345678901234567890', INVALID, '安全な整数を超える'],
    ['', INVALID, '空文字'],
    ['abc', INVALID, '文字'],
    ['1,2', INVALID, '区切り'],
    ['1a', INVALID, '数字の後に文字'],
    [['1'], INVALID, '配列（1つでも）'],
    [['1', '2'], INVALID, '配列（2つ）'],
    [[], INVALID, '空の配列'],
    [null, INVALID, 'null は「引数が無い」ではない（fail closed）'],
    [1, INVALID, '数の型'],
    [NaN, INVALID, 'NaN'],
    [{}, INVALID, 'オブジェクト'],
    [true, INVALID, '真偽値'],
  ];
  for (const [input, want, why] of table) assert.deepEqual(Core.parseRouteTripId(input), want, `${JSON.stringify(input)}：${why}`);
  assert.ok(table.length >= 30);
});

test('B0-2 parseRouteTripId：invalid を none と同じに読まない（none は undefined だけ）', () => {
  const nones = [undefined, '1', '0', '', null, ['1'], '-1', '99999999999999999', '9007199254740992'].filter((x) => Core.parseRouteTripId(x).kind === 'none');
  assert.deepEqual(nones, [undefined]);
});

test('B0-3 ROUTE_TRIP_NONE は none（凍っている）', () => {
  assert.deepEqual(Core.ROUTE_TRIP_NONE, NONE);
  assert.ok(Object.isFrozen(Core.ROUTE_TRIP_NONE));
});

// ─── 追加・写す画面の旅行（pinOpenedTripId） ───────────────────────────────────────

test('B0-4 pinOpenedTripId：優先は経路の旅行 → 形が違えば null（使用中へ落とさない）→ 引数が無ければ今まで通り（固定した旅行 ?? 使用中の旅行）', () => {
  const table = [
    // [pinned, active, route, 期待]
    [null, 5, NONE, 5],
    [3, 5, NONE, 3],
    [3, null, NONE, 3],
    [null, null, NONE, null],
    [null, 5, id(9), 9],
    [3, 5, id(9), 9],
    [null, null, id(9), 9],
    [null, 9, id(9), 9],
    [3, 5, INVALID, null],
    [null, 5, INVALID, null],
    [null, null, INVALID, null],
    [5, 5, INVALID, null],
  ];
  for (const [pinned, active, route, want] of table) assert.equal(Core.pinOpenedTripId(pinned, active, route), want, `${pinned}/${active}/${JSON.stringify(route)}`);
  // 経路の引数を省いた呼び出し（今までの2つの引数）は、none と同じ
  assert.equal(Core.pinOpenedTripId(null, 5), 5);
  assert.equal(Core.pinOpenedTripId(3, 5), 3);
  assert.equal(Core.pinOpenedTripId(null, null), null);
});

test('B0-5 pinOpenedTripId：3か所の定義（メモ・予定場所の共通・添付）は、opened-trip-core の1つの再 export（同じ関数）', () => {
  assert.equal(Notes.pinOpenedTripId, Core.pinOpenedTripId);
  assert.equal(Common.pinOpenedTripId, Core.pinOpenedTripId);
  assert.equal(Att.pinOpenedTripId, Core.pinOpenedTripId);
  for (const f of ['notes-screen-core.ts', 'edit-screen-common-core.ts', 'attachments-screen-core.ts']) {
    const code = stripComments(read(`./${f}`));
    assert.ok(code.includes("export { pinOpenedTripId } from './opened-trip-core';"), `${f}: 再 export`);
    assert.equal(/function pinOpenedTripId/.test(code), false, `${f}: 自分の定義を持たない`);
  }
});

// ─── 一覧の画面の旅行・追加の画面へ渡す引数 ──────────────────────────────────────────

test('B0-6 screenTripId：経路の旅行 → 形が違えば null → 引数が無ければ使用中の旅行', () => {
  const table = [
    [NONE, 5, 5], [NONE, null, null],
    [id(9), 5, 9], [id(9), null, 9], [id(5), 5, 5],
    [INVALID, 5, null], [INVALID, null, null],
  ];
  for (const [route, active, want] of table) assert.equal(Core.screenTripId(route, active), want, `${JSON.stringify(route)}/${active}`);
});

test('B0-7 routeTripParams：経路で旅行を開いた時だけ tripId を文字で渡す（追加の画面が使用中の旅行へ書かない）。引数が無い・形が違う時は付けない', () => {
  assert.deepEqual(Core.routeTripParams(id(9)), { tripId: '9' });
  assert.deepEqual(Core.routeTripParams(id(1234567890)), { tripId: '1234567890' });
  assert.equal(Core.routeTripParams(NONE), undefined);
  assert.equal(Core.routeTripParams(INVALID), undefined);
  // 渡した引数を、追加の画面が同じ旅行に読み戻す
  for (const n of [1, 9, 42, 1234567890, 9999999999]) assert.deepEqual(Core.parseRouteTripId(Core.routeTripParams(id(n)).tripId), id(n));
});

// ─── hook の状態の決め（読むだけ） ────────────────────────────────────────────────

test('B0-8 resolveOpenedTripLoad：読む旅行が無ければ idle・結果が今の id のものでなければ loading・届いていればその結果', () => {
  const trip = { id: 9, name: 'ローマ', ended: true };
  assert.deepEqual(Core.resolveOpenedTripLoad({ id: null, result: null }), { status: 'idle', trip: null });
  assert.deepEqual(Core.resolveOpenedTripLoad({ id: null, result: { id: 9, status: 'ready', trip } }), { status: 'idle', trip: null }, '読まない時は前の結果を使わない');
  assert.deepEqual(Core.resolveOpenedTripLoad({ id: 9, result: null }), { status: 'loading', trip: null });
  assert.deepEqual(Core.resolveOpenedTripLoad({ id: 9, result: { id: 8, status: 'ready', trip: { ...trip, id: 8 } } }), { status: 'loading', trip: null }, '別の旅行の結果は使わない');
  assert.deepEqual(Core.resolveOpenedTripLoad({ id: 9, result: { id: 9, status: 'ready', trip } }), { status: 'ready', trip });
  assert.deepEqual(Core.resolveOpenedTripLoad({ id: 9, result: { id: 9, status: 'ready', trip: null } }), { status: 'ready', trip: null });
  assert.deepEqual(Core.resolveOpenedTripLoad({ id: 9, result: { id: 9, status: 'failed', trip: null } }), { status: 'failed', trip: null });
});

test('B0-9 routeTripToRead：経路で旅行を開いている時だけ読む', () => {
  assert.equal(Core.routeTripToRead(id(9)), 9);
  assert.equal(Core.routeTripToRead(NONE), null);
  assert.equal(Core.routeTripToRead(INVALID), null);
});

test('B0-10 openedTripOfStoredRows（Web の localStorage の行）：id が一致する行・終了の印は isEndedTrip と同じ・行が無ければ ready で trip なし・読めなければ failed', () => {
  const rows = JSON.stringify([
    { id: 1, name: 'A', archived_at: null },
    { id: 2, name: 'B', archived_at: '2026-01-01T00:00:00.000Z' },
    { id: 3, name: 'C' },
    { id: 4, name: 7, archived_at: '' },
    null, 'x', { id: '5', name: 'D' },
    { id: 6, name: 'E', archived_at: null, started_at: '2026-12-01T09:00:00', ended_at: '2026-12-31' },
    { id: 7, name: 'F', started_at: 5, ended_at: null },
  ]);
  const r = (n) => Core.openedTripOfStoredRows(rows, n);
  // H-X25 5-B（B2b）：開く旅行の行が `started_at`・`ended_at` を持つようになった（予定の画面が、開いている旅行の期間から既定の日・期間の外の警告を出す）。
  // 旧い期待（id・name・ended の3つだけ）に、日付の2つ（無い・文字でない値は null）を足した。名前・終了の印の決めは変えていない
  assert.deepEqual(r(1), { id: 1, status: 'ready', trip: { id: 1, name: 'A', ended: false, started_at: null, ended_at: null } });
  assert.deepEqual(r(2), { id: 2, status: 'ready', trip: { id: 2, name: 'B', ended: true, started_at: null, ended_at: null } });
  assert.deepEqual(r(3), { id: 3, status: 'ready', trip: { id: 3, name: 'C', ended: false, started_at: null, ended_at: null } }, 'archived_at が欠けた行は使用中');
  assert.deepEqual(r(4), { id: 4, status: 'ready', trip: { id: 4, name: '', ended: true, started_at: null, ended_at: null } }, '空文字の archived_at も終了（DB の IS NOT NULL と同じ）・名前が文字でなければ空');
  assert.deepEqual(r(6), { id: 6, status: 'ready', trip: { id: 6, name: 'E', ended: false, started_at: '2026-12-01T09:00:00', ended_at: '2026-12-31' } }, '日付は文字のまま');
  assert.deepEqual(r(7), { id: 7, status: 'ready', trip: { id: 7, name: 'F', ended: false, started_at: null, ended_at: null } }, '文字でない日付は null');
  assert.deepEqual(r(5), { id: 5, status: 'ready', trip: null }, '文字の id の行は一致しない');
  assert.deepEqual(r(99), { id: 99, status: 'ready', trip: null });
  assert.deepEqual(Core.openedTripOfStoredRows(null, 1), { id: 1, status: 'ready', trip: null }, '旅行の表が無い');
  assert.deepEqual(Core.openedTripOfStoredRows('', 1), { id: 1, status: 'ready', trip: null });
  assert.deepEqual(Core.openedTripOfStoredRows('{', 1), { id: 1, status: 'failed', trip: null }, '壊れた JSON');
  assert.deepEqual(Core.openedTripOfStoredRows('{"a":1}', 1), { id: 1, status: 'failed', trip: null }, '配列でない');
  // 終了の決めは native・web とも trip-names-core の isEndedTrip の1つ
  for (const archived of [null, undefined, '', '2026-01-01', 0, false]) {
    const dbEnded = tripNameRowOfDb({ id: 1, name: 'x', archived_at: archived ?? null }).ended;
    const storedEnded = tripNameRowOfStored({ id: 1, name: 'x', archived_at: archived }).ended;
    const opened = Core.openedTripOfStoredRows(JSON.stringify([{ id: 1, name: 'x', archived_at: archived }]), 1).trip.ended;
    if (archived !== undefined) assert.equal(opened, storedEnded, `web: ${JSON.stringify(archived)}`);
    if (typeof archived === 'string' || archived === null) assert.equal(opened, dbEnded, `native と同じ: ${JSON.stringify(archived)}`);
  }
});

// ─── 画面の見え方・案内 ────────────────────────────────────────────────────────────

const ACTIVE = { id: 5, name: '使用中の旅' };
const LOADED_ENDED = { status: 'ready', trip: { id: 9, name: 'ローマ', ended: true } };
const LOADED_OPEN = { status: 'ready', trip: { id: 9, name: 'パリ', ended: false } };
const IDLE = { status: 'idle', trip: null };
const view = (route, activeTrip, loaded) => Core.openedTripView({ route, activeTrip, loaded });

test('B0-11 openedTripBanner：見つからない → notFound・使用中と同じ → なし・違う旅行は終了していれば ended・していなければ other', () => {
  assert.deepEqual(Core.openedTripBanner({ missing: true, sameAsActive: false, ended: true, name: 'x' }), { kind: 'notFound' });
  assert.deepEqual(Core.openedTripBanner({ missing: true, sameAsActive: true, ended: false, name: 'x' }), { kind: 'notFound' }, '見つからないが先');
  assert.deepEqual(Core.openedTripBanner({ missing: false, sameAsActive: true, ended: true, name: 'x' }), { kind: 'none' });
  assert.deepEqual(Core.openedTripBanner({ missing: false, sameAsActive: true, ended: false, name: 'x' }), { kind: 'none' });
  assert.deepEqual(Core.openedTripBanner({ missing: false, sameAsActive: false, ended: true, name: 'ローマ' }), { kind: 'ended', name: 'ローマ' });
  assert.deepEqual(Core.openedTripBanner({ missing: false, sameAsActive: false, ended: false, name: 'パリ' }), { kind: 'other', name: 'パリ' });
});

test('B0-12 openedTripView：引数が無い → 使用中の旅行（案内なし）・形が違う → 見つからない・使用中と同じ → 待たずに案内なし・別の旅行 → 読んでいる間は loading', () => {
  // 引数が無い
  assert.deepEqual(view(NONE, ACTIVE, IDLE), { gate: 'ready', name: '使用中の旅', banner: { kind: 'none' } });
  assert.deepEqual(view(NONE, null, IDLE), { gate: 'ready', name: null, banner: { kind: 'none' } }, '使用中の旅行が無ければ名前なし（noTrip の案内は画面の状態が決める）');
  // 形が違う
  assert.deepEqual(view(INVALID, ACTIVE, IDLE), { gate: 'missing', name: null, banner: { kind: 'notFound' } }, '使用中の旅行へ落とさない');
  assert.deepEqual(view(INVALID, null, IDLE), { gate: 'missing', name: null, banner: { kind: 'notFound' } });
  // 使用中と同じ旅行（行を待たない・案内なし・名前は使用中の旅行から）
  for (const loaded of [IDLE, { status: 'loading', trip: null }, { status: 'failed', trip: null }]) {
    assert.deepEqual(view(id(5), ACTIVE, loaded), { gate: 'ready', name: '使用中の旅', banner: { kind: 'none' } }, loaded.status);
  }
  // 別の旅行：読んでいる間
  for (const loaded of [IDLE, { status: 'loading', trip: null }]) {
    assert.deepEqual(view(id(9), ACTIVE, loaded), { gate: 'loading', name: null, banner: { kind: 'none' } }, loaded.status);
    assert.deepEqual(view(id(9), null, loaded), { gate: 'loading', name: null, banner: { kind: 'none' } }, `使用中なし/${loaded.status}`);
  }
  // 別の旅行：読めた
  assert.deepEqual(view(id(9), ACTIVE, LOADED_ENDED), { gate: 'ready', name: 'ローマ', banner: { kind: 'ended', name: 'ローマ' } });
  assert.deepEqual(view(id(9), null, LOADED_ENDED), { gate: 'ready', name: 'ローマ', banner: { kind: 'ended', name: 'ローマ' } }, '使用中の旅行が無くても開ける');
  assert.deepEqual(view(id(9), ACTIVE, LOADED_OPEN), { gate: 'ready', name: 'パリ', banner: { kind: 'other', name: 'パリ' } });
  // 別の旅行：行が無い・読めない・別の id の行
  assert.deepEqual(view(id(9), ACTIVE, { status: 'ready', trip: null }), { gate: 'missing', name: null, banner: { kind: 'notFound' } }, '消えた旅行');
  assert.deepEqual(view(id(9), ACTIVE, { status: 'failed', trip: null }), { gate: 'missing', name: null, banner: { kind: 'notFound' } }, '読めない');
  assert.deepEqual(view(id(9), ACTIVE, { status: 'ready', trip: { id: 8, name: '別', ended: true } }), { gate: 'missing', name: null, banner: { kind: 'notFound' } }, '別の id の行は使わない');
});

test('B0-13 openedTripBannerMessage：案内ごとの辞書のキーと値。キーは13言語にあり、{name} を持つのは ended・other だけ', () => {
  assert.equal(Core.openedTripBannerMessage({ kind: 'none' }), null);
  assert.deepEqual(Core.openedTripBannerMessage({ kind: 'ended', name: 'ローマ' }), { key: 'proplus.openedTrip.ended', params: { name: 'ローマ' } });
  assert.deepEqual(Core.openedTripBannerMessage({ kind: 'other', name: 'パリ' }), { key: 'proplus.openedTrip.other', params: { name: 'パリ' } });
  assert.deepEqual(Core.openedTripBannerMessage({ kind: 'notFound' }), { key: 'proplus.openedTrip.notFound' });
  const keys = ['proplus.openedTrip.ended', 'proplus.openedTrip.other', 'proplus.openedTrip.notFound'];
  for (const lang of APP_LANGUAGES) {
    for (const key of keys) {
      const v = DICTIONARIES[lang][key];
      assert.equal(typeof v, 'string', `${lang} ${key}`);
      assert.deepEqual(placeholdersOf(v), key.endsWith('notFound') ? [] : ['name'], `${lang} ${key}`);
    }
  }
  // 終了した旅行の文は、終了していない旅行の文に「終了」の印を足した形（ja 以外の12言語。印が無い・別の文になっていると、終了の有無が伝わらない。ja は下で別に確かめる：印が文の途中に入る）
  for (const lang of APP_LANGUAGES.filter((l) => l !== 'ja')) {
    const ended = DICTIONARIES[lang]['proplus.openedTrip.ended'];
    const other = DICTIONARIES[lang]['proplus.openedTrip.other'];
    assert.equal(ended.startsWith(other) && ended.length > other.length, true, `${lang}: ended は other の後ろへ終了の印を足した形`);
  }
  // 英語は「表示中」の意味（検品 小-2：Open trip は「旅行を開け」という命令にも読め、open と ended もぶつかる）
  assert.equal(DICTIONARIES.en['proplus.openedTrip.ended'], 'Viewing trip “{name}” (ended)');
  assert.equal(DICTIONARIES.en['proplus.openedTrip.other'], 'Viewing trip “{name}”');
  // 日本語の文（終了した旅行を開いている時は「（終了）」を言う。終了していない旅行には言わない）
  assert.equal(DICTIONARIES.ja['proplus.openedTrip.ended'].includes('（終了）'), true);
  assert.equal(DICTIONARIES.ja['proplus.openedTrip.other'].includes('終了'), false);
  assert.equal(DICTIONARIES.ja['proplus.openedTrip.notFound'].includes('見つかりません'), true);
});

// ─── 核は純粋・hook は読むだけ ────────────────────────────────────────────────────

test('B0-14 核（opened-trip-core.ts）は純粋：async・await・console・store・DB・通貨の設定を持たない', () => {
  const code = stripComments(read('./opened-trip-core.ts'));
  assert.equal(/\basync\b|\bawait\b|\bconsole\b|\bsetActiveTrip\b|\buseTripStore\b|settings-store|\bexpo-sqlite\b|@\/db\b|\buseTrips\b|localStorage\.(?:set|remove)Item/.test(code), false);
  assert.deepEqual(importedBindings(code, 'opened-trip-core.ts').map((b) => `${b.module}:${b.names.join(',')}`).sort(), ['./trip-names-core:isEndedTrip,tripNameRowOfDb', '@/i18n:MessageKey']);
  // H-X25 5-B（B2b）：核が `openedTripRowOfDb`（native の行 → 開く旅行の行。名前・終了の印は 5-A と共有の tripNameRowOfDb）を持つようになったので、
  // 旧い期待（isEndedTrip だけ）に tripNameRowOfDb を足した。意味は同じ：純粋で、DB・store・設定を持たない
});

test('B0-15 hook（use-opened-trip.native.ts・.ts）は旅行の行を読むだけ：書き込み・使用中の旅行を選ぶ・設定を変える・旅行の操作を import しない。SQL を書かない', () => {
  const WRITERS = /\b(?:setActiveTrip|useTripStore|useSettingsStore|setSelectedCurrency|useTrips|switchTrip|restoreTrip|archiveTrip|editTrip|updateTrip|insertTrip|deleteTrip|createTrip|setTripAutoRate|confirmTripAutoRate|useFx\w*|useProPlusStore|useApplyFlow|getAllTrips|getActiveTrips)\b/;
  for (const f of ['../../hooks/use-opened-trip.native.ts', '../../hooks/use-opened-trip.ts']) {
    const code = stripComments(read(f));
    assert.equal(WRITERS.test(code), false, `${f}: 書く・選ぶ・為替の操作を持たない`);
    assert.equal(/\.runAsync|\.execAsync|\bINSERT\b|\bUPDATE\b|\bDELETE\b|\bSELECT\b|setItem|removeItem|\.clear\(\)/.test(code), false, `${f}: DB・localStorage へ書かない・SQL を書かない`);
    assert.equal(/\bconsole\b|\bfetch\b|\bglobalThis\b/.test(code), false, `${f}: ログ・通信なし`);
    // 取り出す名前は、旅行を1件読む getTripById（native）と、核の関数だけ
    const mods = importedBindings(code, f);
    assert.deepEqual(mods.filter((b) => b.module.startsWith('@/stores') || b.module.includes('settings') || b.module.includes('use-trips') || b.module.includes('use-fx')), [], `${f}: store・設定・useTrips・為替を import しない`);
  }
  const native = importedBindings(stripComments(read('../../hooks/use-opened-trip.native.ts')), 'n.ts');
  assert.deepEqual(native.filter((b) => b.module === '@/db/queries/trips').map((b) => b.names), [['getTripById']], '旅行の表からは getTripById（1件）だけ');
  assert.match(stripComments(read('../../hooks/use-opened-trip.native.ts')), /\.catch\(\(\) => alive && setResult\(\{ id, status: 'failed', trip: null \}\)\)/, '読み取りの失敗を握って failed にする');
  assert.equal(importedBindings(stripComments(read('../../hooks/use-opened-trip.ts')), 'w.ts').some((b) => b.module.startsWith('@/db') || b.module === 'expo-sqlite'), false, 'web は DB を使わない');
  // 古い結果を捨てる（alive）・旅行の id が変わったら読み直す（依存配列）・経路の旅行が無い時は読まない（id が null なら effect が何もしない）
  const nativeCode = stripComments(read('../../hooks/use-opened-trip.native.ts'));
  assert.match(nativeCode, /if \(id === null\) return;/, '経路の旅行が無い時は読まない');
  assert.match(nativeCode, /return \(\) => \{ alive = false; \};/, '古い結果を捨てる');
  assert.match(nativeCode, /\}, \[db, id\]\);/, '旅行の id が変わったら読み直す');
  assert.match(nativeCode, /getTripById\(db, id\)/, 'アーカイブ済み（終了）の旅行も読む既存の1件の読み取り');
  assert.match(stripComments(read('../../hooks/use-opened-trip.ts')), /\), \[id\]\);/, 'web も旅行の id が変わったら読み直す');
  assert.match(stripComments(read('../../hooks/use-opened-trip.ts')), /localStorage\.getItem\(TRIPS_KEY\)/, 'web は旅行の表を読むだけ');
});

// ─── 開いたままで経路の引数が変わった時：案内の旅行と保存先が食い違う描画を作らない（固定は経路の引数と組） ─────────────────

test('B0-16 routeTripKey：同じ旅行を指す読み結果は同じ鍵・違えば違う鍵（画面のフォームの key と固定の作り直しの判定に使う）', () => {
  assert.equal(Core.routeTripKey(NONE), 'none');
  assert.equal(Core.routeTripKey(INVALID), 'invalid');
  assert.equal(Core.routeTripKey(id(9)), 'id:9');
  assert.equal(Core.routeTripKey(id(1234567890)), 'id:1234567890');
  const routes = [NONE, INVALID, id(1), id(9), id(10), id(19)];
  for (const a of routes) for (const b of routes) {
    const same = a.kind === b.kind && (a.kind !== 'id' || a.id === b.id);
    assert.equal(Core.routeTripKey(a) === Core.routeTripKey(b), same, `${JSON.stringify(a)} / ${JSON.stringify(b)}`);
  }
  // 同じ引数を読み直した結果（別のオブジェクト）も同じ鍵
  assert.equal(Core.routeTripKey(Core.parseRouteTripId('9')), Core.routeTripKey(Core.parseRouteTripId('9')));
  assert.notEqual(Core.routeTripKey(Core.parseRouteTripId('9')), Core.routeTripKey(Core.parseRouteTripId('90')));
});

test('B0-17 settleOpenedPin：経路の引数が同じなら固定を残し（同じ物を返す）、変わったら固定を捨てて作り直す。形が違う引数は null', () => {
  const pin = (key, tripId) => ({ key, tripId });
  const routes = [NONE, INVALID, id(9), id(7)];
  const key = (r) => (r.kind === 'id' ? `id:${r.id}` : r.kind);
  const pins = [pin('none', null), pin('none', 3), pin('id:9', 9), pin('id:7', 7), pin('invalid', null), pin('id:9', 5) /* 壊れた組：保存先が鍵と合わない */, pin('id:7', null)];
  let n = 0;
  for (const p of pins) for (const route of routes) for (const active of [null, 5]) {
    n++;
    const got = Core.settleOpenedPin(p, active, route);
    // 独立に書いた期待：経路の旅行が先・形が違えば null・引数が無ければ「前も引数が無かった時の固定 ?? 使用中の旅行」
    const trip = route.kind === 'id' ? route.id : route.kind === 'invalid' ? null : (p.key === 'none' ? p.tripId : null) ?? active;
    const want = { key: key(route), tripId: trip };
    assert.deepEqual(got, want, `${JSON.stringify(p)}/${JSON.stringify(route)}/${active}`);
    if (p.key === want.key && p.tripId === want.tripId) assert.equal(got, p, '変わらなければ同じ物（描画中の set が止まる）');
    assert.equal(Core.settleOpenedPin(got, active, route), got, '作り直した後はもう変わらない（固定点・描画中の set が繰り返さない）');
  }
  assert.equal(n, 7 * 4 * 2);
  // 作り直し：旅行Aの固定のまま旅行Bの経路にならない・none へ戻っても旧い旅行を保存先に残さない
  assert.deepEqual(Core.settleOpenedPin(pin('id:9', 9), 5, id(7)), pin('id:7', 7));
  assert.deepEqual(Core.settleOpenedPin(pin('id:9', 9), 5, NONE), pin('none', 5), '引数が無くなったら使用中の旅行（旧い 9 を残さない）');
  assert.deepEqual(Core.settleOpenedPin(pin('id:9', 9), 5, INVALID), pin('invalid', null));
  assert.deepEqual(Core.settleOpenedPin(pin('invalid', null), 5, id(7)), pin('id:7', 7), '形が違う引数から正しい引数へ');
  assert.deepEqual(Core.settleOpenedPin(pin('none', 3), 5, id(9)), pin('id:9', 9));
  // 引数が変わらない間は、使用中の旅行が変わっても保存先は動かない（今まで通りの固定）・未決定なら最初に決まった旅行
  assert.deepEqual(Core.settleOpenedPin(pin('none', 3), 5, NONE), pin('none', 3));
  assert.deepEqual(Core.settleOpenedPin(pin('none', null), 5, NONE), pin('none', 5));
  assert.deepEqual(Core.settleOpenedPin(pin('none', null), null, NONE), pin('none', null));
  assert.deepEqual(Core.initialOpenedPin(5, NONE), pin('none', 5));
  assert.deepEqual(Core.initialOpenedPin(null, NONE), pin('none', null));
  assert.deepEqual(Core.initialOpenedPin(5, id(9)), pin('id:9', 9));
  assert.deepEqual(Core.initialOpenedPin(5, INVALID), pin('invalid', null));
});

test('B0-18 画面の描画の通し：経路の引数・使用中の旅行が何度変わっても、描画ごとに保存先が案内の旅行と一致する（4回の描画の全順序）', () => {
  // 画面（メモの追加）の描き方をそのまま写したモデル：固定を覚えた state を持ち、毎回 settleOpenedPin の結果を保存先として描き、違えば覚え直す
  const routes = [NONE, INVALID, id(9), id(7)];
  const actives = [null, 5];
  const steps = routes.flatMap((route) => actives.map((active) => ({ route, active })));
  let sequences = 0;
  let renders = 0;
  const walk = (history) => {
    if (history.length === 4) return;
    for (const step of steps) {
      const next = [...history, step];
      sequences++;
      // 先頭の描画（マウント）から、この順に描いた時の全描画を検査する
      let state = Core.initialOpenedPin(next[0].active, next[0].route);
      let prevRender = null;
      for (const { route, active } of next) {
        const settled = Core.settleOpenedPin(state, active, route);
        if (settled !== state) state = settled; // 描画中の set（覚え直し）
        const rendered = { route, active, saveTo: settled.tripId, formKey: settled.key };
        renders++;
        // 案内・題が指す旅行と保存先の一致（経路で旅行を指している時は、必ずその旅行）
        if (route.kind === 'id') assert.equal(rendered.saveTo, route.id, '案内の旅行と保存先が一致');
        if (route.kind === 'invalid') assert.equal(rendered.saveTo, null, '形が違う引数は保存先なし');
        if (route.kind === 'none') {
          const keep = prevRender !== null && prevRender.route.kind === 'none' && prevRender.saveTo !== null;
          assert.equal(rendered.saveTo, keep ? prevRender.saveTo : active, '引数が無い間は固定（変わった直後は使用中の旅行）');
        }
        // フォームの鍵は、経路の引数が変わったら必ず変わる（未保存の下書きを別の旅行へ持ち越さない）
        if (prevRender !== null) assert.equal(rendered.formKey === prevRender.formKey, Core.routeTripKey(route) === Core.routeTripKey(prevRender.route));
        // 覚え直した後に同じ入力で描き直しても、もう変わらない（描画中の set が繰り返さない）
        assert.equal(Core.settleOpenedPin(state, active, route), state);
        prevRender = rendered;
      }
      walk(next);
    }
  };
  walk([]);
  assert.equal(sequences, 8 + 64 + 512 + 4096);
  assert.equal(renders, 8 * 1 + 64 * 2 + 512 * 3 + 4096 * 4);
});

test('旅行の色：読んだ行が色の id を持つ（native・Web とも文字の時だけ）。openedTripTint は、画面に名前が出ている旅行の色だけを返す', () => {
  const db = { id: 9, name: 'ローマ', archived_at: null, started_at: null, ended_at: null };
  assert.equal(Core.openedTripRowOfDb({ ...db, color: 'sand' }).color, 'sand');
  assert.equal('color' in Core.openedTripRowOfDb({ ...db, color: null }), false);
  assert.equal('color' in Core.openedTripRowOfDb(db), false);
  const stored = JSON.stringify([{ id: 1, name: 'A', color: 'night' }, { id: 2, name: 'B', color: 5 }]);
  assert.equal(Core.openedTripOfStoredRows(stored, 1).trip.color, 'night');
  assert.equal('color' in Core.openedTripOfStoredRows(stored, 2).trip, false);

  const active = { id: 5, name: '使用中の旅', color: 'sea' };
  const loaded = { status: 'ready', trip: { id: 9, name: 'ローマ', ended: true, color: 'sand' } };
  const loading = { status: 'loading', trip: null };
  for (const [route, a, l, want, why] of [
    [NONE, active, IDLE, { id: 5, color: 'sea' }, '引数が無い：使用中の旅行'],
    [NONE, { id: 5, name: 'x' }, IDLE, { id: 5, color: null }, '色の無い行は null（id の色になる）'],
    [NONE, null, IDLE, null, '使用中の旅行が無い'],
    [INVALID, active, IDLE, null, '形が違う引数：使用中の旅行の色を出さない'],
    [id(5), active, loading, { id: 5, color: 'sea' }, '使用中と同じ旅行は待たない'],
    [id(9), active, loaded, { id: 9, color: 'sand' }, '別の旅行は読んだ行の色'],
    [id(9), active, loading, null, '読んでいる間は出さない'],
    [id(9), active, { status: 'failed', trip: null }, null, '読めない時は出さない'],
    [id(9), active, { status: 'ready', trip: null }, null, '旅行が無い'],
    [id(8), active, loaded, null, '別の id の行は使わない'],
  ]) {
    assert.deepEqual(Core.openedTripTint({ route, activeTrip: a, loaded: l }), want, why);
    assert.equal(Core.openedTripTint({ route, activeTrip: a, loaded: l }) === null, view(route, a, l).name === null, `名前と色はいっしょに出る：${why}`);
  }
});
