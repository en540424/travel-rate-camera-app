/**
 * 単位 5：「記録として保存」で渡す名前の受け口（PP-06）。判断は `record-name-handoff-core.ts`・置き場は `stores/record-name-handoff.ts`・
 * カメラのタブ（`app/(tabs)/index.tsx`）は取り出して `setMemo` へ渡す配線だけ。
 * 確かめること（期待の値はこの試験の中に独立に書く）：
 *  - 名前の形：改行・制御文字・方向の制御文字・上限・絵文字・`=` 始まり・空・文字列でない値
 *  - 値あり・なし × 利用者の入力あり・なし × 1回目・2回目 × タブを離れて戻る の全組（1回で読み捨て・上書きしない・古い値は入らない）
 *  - 値が無い時、カメラのタブの動きが変更前の式と同じ（変更前の本文の写しと比べる・初期値・effect の数）
 *  - 受け口へ値を入れる入口を import するのは Pro+ のリストの画面だけ・永続の置き場に触れない
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

import { rng } from '../lib/proplus/proplus-v2-fixtures.mjs';
import { importedBindings } from '../lib/proplus/static-ast-rules.mjs';

const C = await import('./record-name-handoff-core.ts');
const Store = await import('../stores/record-name-handoff.ts');
const { MEMO_MAX_LENGTH } = await import('./memo-text.ts');

const ch = (n) => String.fromCharCode(n);
/** 👨‍👩‍👧：男・ZWJ・女・ZWJ・女の子（ソースに見えない文字を書かないため、コード番号で組む） */
const familyEmoji = ['👨', ch(0x200d), '👩', ch(0x200d), '👧'].join('');
const NOW = 1_000_000;

// ─── 名前の形 ──────────────────────────────────────────────────────────────────────

test('名前の形：独立に書いた表（普通・前後と途中の空白・改行・タブ・制御文字・方向の制御文字・`=` 始まり・絵文字・空）', () => {
  const rows = [
    ['りんご', 'りんご'],
    ['  りんご  ', 'りんご'],
    ['a   b', 'a b'],
    ['a\nb', 'a b'],
    ['a\r\nb', 'a b'],
    ['a\tb', 'a b'],
    [`a${ch(0)}b`, 'a b'],
    [`a${ch(0x1f)}b`, 'a b'],
    [`a${ch(0x7f)}b`, 'a b'],
    [`a${ch(0x85)}b`, 'a b'],
    [`a${ch(0x9f)}b`, 'a b'],
    [`a${ch(0xa0)}b`, 'a b'], // 改行なしの空白は \s に含まれ、畳まれる
    [`a${ch(0x2028)}b`, 'a b'],
    [`a${ch(0x2029)}b`, 'a b'],
    [`${ch(0x202e)}abc`, 'abc'], // RLO を取り除く
    [`ab${ch(0x200f)}c`, 'abc'],
    [`ab${ch(0x2066)}c${ch(0x2069)}`, 'abc'],
    [`ab${ch(0x061c)}c`, 'abc'],
    ['=SUM(A1)', '=SUM(A1)'],
    ['@cmd', '@cmd'],
    ['+1', '+1'],
    ['-1', '-1'],
    ['😀 パン', '😀 パン'],
    ['', null],
    ['   ', null],
    ['\n\t', null],
    [`${ch(0x202e)}`, null],
    [`  ${ch(0x200e)}  `, null],
    // 幅の無い文字（U+200B・200C・200D・2060・FEFF）だけの名前は、見える文字が無いので渡さない
    [ch(0x200b), null],
    [ch(0x200c), null],
    [ch(0x200d), null],
    [ch(0x2060), null],
    [ch(0xfeff), null],
    [` ${ch(0x200b)}${ch(0x200d)}${ch(0x2060)}${ch(0xfeff)} `, null],
    [`${ch(0x200b)}${ch(0x202e)}${ch(0)}`, null],
    // 先頭と末尾の幅の無い文字は落とす。名前の中は消さない（絵文字の ZWJ の並び・単語の途中）
    [`${ch(0x200b)}りんご${ch(0xfeff)}`, 'りんご'],
    [` ${ch(0x200d)} りんご ${ch(0x2060)} `, 'りんご'],
    [`a${ch(0x200b)}b`, `a${ch(0x200b)}b`],
    [`a${ch(0x200c)}b${ch(0x200d)}c${ch(0x2060)}d`, `a${ch(0x200c)}b${ch(0x200d)}c${ch(0x2060)}d`],
    [`d${ch(0xfeff)}e`, 'd e'], // U+FEFF は JS の空白（s）なので、途中にあれば今までどおり空白1つになる
    [familyEmoji, familyEmoji], // 👨‍👩‍👧（ZWJ でつないだ並び）が壊れない
    [`${ch(0x200d)}${familyEmoji}${ch(0x200d)}`, familyEmoji],
    [`パン ${familyEmoji} 2個`, `パン ${familyEmoji} 2個`],
    // 対になっていないサロゲートは落とす（対のものは残る）
    [`a${ch(0xd800)}b`, 'ab'],
    [`a${ch(0xdc00)}b`, 'ab'],
    [`a${ch(0xdbff)}`, 'a'],
    [`${ch(0xdfff)}a`, 'a'],
    [`a${ch(0xdc00)}${ch(0xd800)}b`, 'ab'], // 下位・上位の順は対ではない
    [`a${ch(0xd800)}${ch(0xd800)}${ch(0xdc00)}b`, `a${ch(0xd800)}${ch(0xdc00)}b`], // 先の上位だけを落とし、後の対は残す
    [`${ch(0xd800)}`, null],
    [`${ch(0xd83d)}${ch(0xde00)}`, '😀'],
  ];
  for (const [raw, want] of rows) assert.equal(C.sanitizeHandoffName(raw), want, JSON.stringify(raw));
  for (const raw of [null, undefined, 5, true, {}, ['a'], Symbol.iterator]) assert.equal(C.sanitizeHandoffName(raw), null, String(typeof raw));
});

test('名前の長さ：上限はメモの欄と同じ（UTF-16 で100）。ちょうど100は全部・101以上は100まで・絵文字の対の途中では切らない・切った後の末尾の空白は除く', () => {
  assert.equal(MEMO_MAX_LENGTH, 100);
  assert.equal(C.sanitizeHandoffName('a'.repeat(100)), 'a'.repeat(100));
  assert.equal(C.sanitizeHandoffName('a'.repeat(101)), 'a'.repeat(100));
  assert.equal(C.sanitizeHandoffName('a'.repeat(5000)), 'a'.repeat(100));
  const emoji = '😀';
  assert.equal(emoji.length, 2);
  assert.equal(C.sanitizeHandoffName(emoji.repeat(50)), emoji.repeat(50), '100 ちょうど');
  assert.equal(C.sanitizeHandoffName(emoji.repeat(60)), emoji.repeat(50), '120 → 100（対の境目）');
  assert.equal(C.sanitizeHandoffName(`a${emoji.repeat(50)}`), `a${emoji.repeat(49)}`, '101：100 番目が上位だけになるので、対の前（99）で切る');
  assert.equal(C.sanitizeHandoffName(`${'a'.repeat(99)} b`), 'a'.repeat(99), '切った後の末尾が空白なら除く');
  // コードポイントで100切ってある送り側の値（絵文字100個＝200）も、受け口で100に収まる
  assert.equal(C.sanitizeHandoffName(emoji.repeat(100)).length, 100);
});

test('名前の形（ランダム 2000 件）：結果は null か「制御文字・方向の制御文字・改行を含まず・前後が空白でなく・100 以下・対の文字が壊れていない」', () => {
  const r = rng(20261204);
  const pool = ['a', 'Z', '0', ' ', '\n', '\t', '=', '😀', 'あ', ch(0), ch(0x7f), ch(0x85), ch(0x2028), ch(0x202e), ch(0x200f), ch(0x2066), ch(0xd83d), ch(0xde00), 'é', '\r', ch(0x200b), ch(0x200d), ch(0xfeff), ch(0x2060), ch(0xd800), ch(0xdc00)];
  let nonNull = 0;
  for (let i = 0; i < 2000; i++) {
    let s = '';
    const n = Math.floor(r() * 140);
    for (let k = 0; k < n; k++) s += pool[Math.floor(r() * pool.length)];
    const out = C.sanitizeHandoffName(s);
    if (out === null) continue;
    nonNull++;
    assert.ok(out.length >= 1 && out.length <= 100, `長さ ${out.length}`);
    assert.equal(out, out.trim());
    assert.equal(C.hasVisibleChar(out), true, '見える文字がある');
    assert.equal(/^[\u200b-\u200d\u2060\ufeff]|[\u200b-\u200d\u2060\ufeff]$/.test(out), false, '前後に幅の無い文字が無い');
    assert.equal(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/.test(out), false, '対になっていないサロゲートが無い');
    assert.equal(/\s\s/.test(out), false, '連続した空白が無い');
    for (let k = 0; k < out.length; k++) {
      const c = out.charCodeAt(k);
      assert.ok(!(c <= 0x1f || (c >= 0x7f && c <= 0x9f) || c === 0x2028 || c === 0x2029 || c === 0x200e || c === 0x200f || (c >= 0x202a && c <= 0x202e) || (c >= 0x2066 && c <= 0x2069)), `禁止の文字 ${c.toString(16)}`);
    }
    // 切ったことで生まれた末尾の上位サロゲート（対の片割れ）が無い。元から途中で切れている入力は、その形のまま（この試験の入力は対を壊さない並びを含む）
    const last = out.charCodeAt(out.length - 1);
    if (s.length > 100 && last >= 0xd800 && last <= 0xdbff) {
      assert.ok(out.length < 100 || s.charCodeAt(99) === last, '切り口が対の途中にならない');
    }
  }
  assert.ok(nonNull > 1000);
});

// ─── 置き場・読み捨て・古い値 ─────────────────────────────────────────────────────────────

test('古い値の判定：置いた時刻から30秒まで有効（ちょうど30秒は有効・1ms 過ぎたら捨てる）。時計が戻った値も捨てる', () => {
  assert.equal(C.HANDOFF_TTL_MS, 30_000);
  const p = C.makePendingRecordName('りんご', NOW);
  assert.deepEqual(p, { name: 'りんご', at: NOW });
  assert.equal(C.freshRecordName(p, NOW), 'りんご');
  assert.equal(C.freshRecordName(p, NOW + 29_999), 'りんご');
  assert.equal(C.freshRecordName(p, NOW + 30_000), 'りんご');
  assert.equal(C.freshRecordName(p, NOW + 30_001), null);
  assert.equal(C.freshRecordName(p, NOW - 1), null);
  assert.equal(C.freshRecordName(null, NOW), null);
  assert.equal(C.makePendingRecordName('   ', NOW), null);
  assert.equal(C.makePendingRecordName(5, NOW), null);
});

test('メモの欄への入れ方：空・空白だけなら名前・入力があれば今の値のまま（上書きしない）', () => {
  assert.equal(C.applyHandoffToMemo('', 'りんご'), 'りんご');
  assert.equal(C.applyHandoffToMemo('   ', 'りんご'), 'りんご');
  assert.equal(C.applyHandoffToMemo('\n', 'りんご'), 'りんご');
  // 幅の無い文字だけのメモも「空」（名前を入れる）。見える文字が1つでもあれば今の値のまま
  assert.equal(C.applyHandoffToMemo(ch(0x200b), 'りんご'), 'りんご');
  assert.equal(C.applyHandoffToMemo(` ${ch(0x200d)}${ch(0x2060)}${ch(0xfeff)}${ch(0x200c)} `, 'りんご'), 'りんご');
  assert.equal(C.applyHandoffToMemo(`${ch(0x200b)}パン`, 'りんご'), `${ch(0x200b)}パン`);
  assert.equal(C.applyHandoffToMemo('パン', 'りんご'), 'パン');
  assert.equal(C.applyHandoffToMemo(' パン ', 'りんご'), ' パン ');
  assert.equal(C.applyHandoffToMemo('a', 'a'), 'a');
});

/** カメラのタブが前面に来る度の動き（タブの配線と同じ式）：取り出して、メモの欄へ入れる。メモの欄の値を返す */
function focusTab(memo, now) {
  const name = Store.takeRecordName(now);
  return name === null ? memo : C.applyHandoffToMemo(memo, name);
}

test('全組：値あり・なし × 利用者の入力（なし・空白だけ・あり・あとで消した）× 1回目・2回目・タブを離れて戻る（3回目）。1回で読み捨て・入力済みは上書きしない', () => {
  let n = 0;
  for (const put of [false, true]) for (const typed of ['', '  ', '手入力']) {
    Store.takeRecordName(NOW); // 前の組の残りを空にする
    n++;
    let memo = typed;
    if (put) Store.putRecordName('りんご', NOW);
    // 1回目：値あり＆入力なし（空白だけを含む）だけ名前が入る
    memo = focusTab(memo, NOW + 1_000);
    const first = put && typed.trim() === '' ? 'りんご' : typed;
    assert.equal(memo, first, `1回目 put=${put} typed=${JSON.stringify(typed)}`);
    // 利用者がメモを全部消す → タブを離れて戻る（2回目）：古い名前は入らない
    memo = '';
    memo = focusTab(memo, NOW + 2_000);
    assert.equal(memo, '', `2回目：古い名前は入らない put=${put}`);
    // 3回目（もう一度離れて戻る）も同じ
    memo = focusTab(memo, NOW + 60_000);
    assert.equal(memo, '', '3回目');
    assert.equal(Store.takeRecordName(NOW + 61_000), null, '置き場は空');
  }
  assert.equal(n, 6);
});

test('置き場：1回取り出すと空・入力済みで捨てた名前も次には入らない・2回置いたら後の方・空の名前を置くと置き場は空になる（前の名前を残さない）・30秒を過ぎたら入らない・メモリの中だけ', () => {
  Store.takeRecordName(NOW);
  // 入力済みで捨てられた名前は、後で入力を消しても入らない
  Store.putRecordName('りんご', NOW);
  assert.equal(focusTab('手入力', NOW + 100), '手入力');
  assert.equal(focusTab('', NOW + 200), '');
  // 後に置いた方
  Store.putRecordName('りんご', NOW);
  Store.putRecordName('みかん', NOW + 10);
  assert.equal(Store.takeRecordName(NOW + 20), 'みかん');
  assert.equal(Store.takeRecordName(NOW + 30), null);
  // 整えて空になる値・文字列でない値を置くと、前に置いた物は消える（残らない）
  for (const bad of ['   ', undefined, 123, null, ch(0x202e), ch(0), ch(0x200b), ch(0xd800), `${ch(0x2060)}${ch(0xfeff)}`]) {
    Store.putRecordName('りんご', NOW);
    Store.putRecordName(bad, NOW + 5);
    assert.equal(Store.takeRecordName(NOW + 6), null, `前の名前が残らない ${JSON.stringify(bad)}`);
  }
  // 古い値は入らない・取り出した時に置き場は空になる（古くても）
  Store.putRecordName('りんご', NOW);
  assert.equal(Store.takeRecordName(NOW + 30_001), null);
  assert.equal(Store.takeRecordName(NOW + 30_002), null);
  // 置く時に名前の形が整う
  Store.putRecordName(`  =SUM(A1)\n${'x'.repeat(200)}`, NOW);
  const got = Store.takeRecordName(NOW + 1);
  assert.equal(got.length, 100);
  assert.ok(got.startsWith('=SUM(A1) xxx'));
});

// ─── カメラのタブ：値が無い時は今と同じ ────────────────────────────────────────────────────

const read = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const TAB_PATH = '../app/(tabs)/index.tsx';

/** 変更前（単位 5 の前）の、カメラのタブが前面に来た時の本文の文（コメントを除く）。式の写し */
const OLD_FOCUS_STATEMENTS = [
  'reload();',
  'const { pendingCameraAmount, setPendingCameraAmount } = useSettingsStore.getState();',
  'if (pendingCameraAmount) {',
  'setNativeAmount(localizeForInputField(pendingCameraAmount, deviceDecimalSeparator()));',
  'setPendingCameraAmount(null);',
  "setInputMode('TO_JPY');",
  '}',
];
const NEW_FOCUS_STATEMENTS = [
  'const handoffName = takeRecordName();',
  'if (handoffName !== null) setMemo((cur) => applyHandoffToMemo(cur, handoffName));',
];

/** タブの最初の `useFocusEffect`（`reload` を呼ぶもの）の本文の文（コメント行・空行を除く） */
function focusBody(src) {
  const start = src.indexOf('useFocusEffect(\n    useCallback(() => {\n      reload();');
  assert.ok(start >= 0, 'reload を呼ぶ useFocusEffect がある');
  const bodyStart = src.indexOf('{', src.indexOf('useCallback(() => {', start)) + 1;
  const end = src.indexOf('}, [reload]),', bodyStart);
  assert.ok(end > bodyStart);
  return src.slice(bodyStart, end).split('\n').map((l) => l.trim()).filter((l) => l !== '' && !l.startsWith('//'));
}

test('カメラのタブ（変更前の式の写しと比べる）：前面に来た時の本文は、変更前の文のあとに受け口の2文だけを足したもの。値が無い時の呼び出しの列は変更前と同じ', () => {
  const src = read(TAB_PATH);
  assert.deepEqual(focusBody(src), [...OLD_FOCUS_STATEMENTS, ...NEW_FOCUS_STATEMENTS]);
  // 本文を、変更前（写し）と今で、同じ道具（偽）の上で動かして、呼び出しの列を比べる
  const run = (statements, { pending, taken, memo = '' }) => {
    const log = [];
    const sandbox = {
      reload: () => log.push(['reload']),
      useSettingsStore: { getState: () => ({ pendingCameraAmount: pending, setPendingCameraAmount: (v) => log.push(['setPending', v]) }) },
      setNativeAmount: (v) => log.push(['setNativeAmount', v]),
      localizeForInputField: (v, sep) => `${v}|${sep}`,
      deviceDecimalSeparator: () => '.',
      setInputMode: (v) => log.push(['setInputMode', v]),
      takeRecordName: () => taken,
      applyHandoffToMemo: C.applyHandoffToMemo,
      setMemo: (f) => log.push(['setMemo', f(memo)]),
    };
    vm.runInNewContext(`(() => {\n${statements.join('\n')}\n})()`, sandbox);
    return log;
  };
  for (const pending of [null, '', '12.5']) {
    const old = run(OLD_FOCUS_STATEMENTS, { pending, taken: null });
    const now = run([...OLD_FOCUS_STATEMENTS, ...NEW_FOCUS_STATEMENTS], { pending, taken: null });
    assert.deepEqual(now, old, `値が無い時は変更前と同じ（換算タブからの金額 ${JSON.stringify(pending)}）`);
    assert.equal(now.some((x) => x[0] === 'setMemo'), false);
  }
  // 値がある時だけ、メモの欄の更新が1回増える（入力済みなら今の値のまま）
  const withName = run([...OLD_FOCUS_STATEMENTS, ...NEW_FOCUS_STATEMENTS], { pending: null, taken: 'りんご', memo: '' });
  assert.deepEqual(withName, [['reload'], ['setMemo', 'りんご']]);
  const typed = run([...OLD_FOCUS_STATEMENTS, ...NEW_FOCUS_STATEMENTS], { pending: null, taken: 'りんご', memo: '手入力' });
  assert.deepEqual(typed, [['reload'], ['setMemo', '手入力']]);
});

test('カメラのタブ：メモの初期値・effect の数と順・保存の呼び出し・受け口の import は変更前と同じ（受け口は取り出すだけ）', () => {
  const src = read(TAB_PATH);
  assert.equal((src.match(/const \[memo, setMemo\] = useState\(''\);/g) ?? []).length, 1, 'メモの初期値は空');
  // effect の数（変更前：useEffect 2・useFocusEffect 3。他の単位が足した時はここを直す）
  assert.equal((src.match(/\buseEffect\(/g) ?? []).length, 2);
  assert.equal((src.match(/\buseFocusEffect\(/g) ?? []).length, 3);
  // 順（3つの useFocusEffect の先頭の文）
  const heads = [...src.matchAll(/useFocusEffect\(\n    useCallback\(\(\) => \{\n\s+([^\n]+)\n/g)].map((m) => m[1].trim());
  assert.deepEqual(heads, ['reload();', 'if (!isTranslationPlatformSupported) return;', 'setIsCameraFocused(true);']);
  // 保存の呼び出しは1か所のまま・受け口の名前は保存の式に出てこない
  assert.equal((src.match(/\baddEntry\(/g) ?? []).length, 1);
  assert.equal((src.match(/takeRecordName/g) ?? []).length, 2, 'import と呼び出しの2か所だけ');
  assert.equal((src.match(/applyHandoffToMemo/g) ?? []).length, 2);
  assert.equal((src.match(/handoffName/g) ?? []).length, 3);
  const imports = importedBindings(src, 'index.tsx').filter((b) => /record-name-handoff/.test(b.module));
  assert.deepEqual(imports.map((b) => [b.module, b.names]), [['@/stores/record-name-handoff', ['takeRecordName']], ['@/utils/record-name-handoff-core', ['applyHandoffToMemo']]]);
  // 保存へ渡す値の式には触れていない
  for (const name of ['nativeHomeSaveValues', 'converterSaveValues', 'deriveEntryAmounts']) assert.equal(src.includes(`${name}(handoff`), false);
});

// ─── 入口は Pro+ の画面だけ・永続の置き場に触れない ───────────────────────────────────────────

function sourceFiles(dir, out = []) {
  for (const e of fs.readdirSync(new URL(dir, import.meta.url), { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
    const rel = `${dir}${e.name}`;
    if (e.isDirectory()) sourceFiles(`${rel}/`, out);
    else if (/\.(ts|tsx)$/.test(e.name) && !/\.test\./.test(e.name) && !e.name.endsWith('.d.ts')) out.push(rel);
  }
  return out;
}

test('静的：受け口へ値を入れる入口（putRecordName）を import するのは Pro+ のリストの画面だけ。取り出す入口（takeRecordName）はカメラのタブだけ。置き場の文字列を他で参照しない', () => {
  const files = sourceFiles('../');
  const putters = [];
  const takers = [];
  const mentions = [];
  for (const f of files) {
    const src = read(f);
    if (/record-name-handoff/.test(src)) mentions.push(f);
    for (const b of importedBindings(src, f)) {
      if (!/record-name-handoff$/.test(b.module)) continue;
      if (b.names.includes('putRecordName')) putters.push(f);
      if (b.names.includes('takeRecordName')) takers.push(f);
    }
  }
  assert.deepEqual(putters, ['../app/proplus/lists.tsx'], '入れられるのは Pro+ の画面だけ（公開フラグが偽の間は、その画面に入れない）');
  assert.deepEqual(takers, ['../app/(tabs)/index.tsx']);
  // 送り側の核（lists-screen-core）は、受け口と同じ整え方（sanitizeHandoffName）を使う：置く・取り出す入口は import しない
 // `use-discard-guard` は、移らなかった時の取り消し（`recordNameDropper`）だけ
  assert.deepEqual(mentions.sort(), ['../app/(tabs)/index.tsx', '../app/proplus/lists.tsx', '../hooks/use-discard-guard.ts', '../lib/proplus/lists-screen-core.ts', '../stores/record-name-handoff.ts', '../utils/record-name-handoff-core.ts'].sort());
  assert.deepEqual(importedBindings(read('../hooks/use-discard-guard.ts'), 'use-discard-guard.ts').filter((b) => /record-name-handoff/.test(b.module)).map((b) => b.names), [['recordNameDropper']]);
  const sender = importedBindings(read('../lib/proplus/lists-screen-core.ts'), 'lists-screen-core.ts').filter((b) => /record-name-handoff/.test(b.module));
  assert.deepEqual(sender.map((b) => [b.module, b.names]), [['@/utils/record-name-handoff-core', ['sanitizeHandoffName']]]);
  // Pro+ の画面は src/app/proplus の下だけ（レイアウトが公開フラグで入口を閉じる）
  assert.ok(read('../app/proplus/_layout.tsx').includes('SHOW_PRO_PLUS') || read('../app/proplus/_layout.tsx').includes('useProPlusAccess'), 'Pro+ の画面の入口は、公開フラグ・権利で閉じる');
  // 送る側：タップの門の後・移動の前に、核が作った名前だけを置く
  const lists = read('../app/proplus/lists.tsx').replace(/\/\/[^\n]*/g, '');
  assert.ok(/const openSave = \(h: RecordSaveHandoff\) => \{\s*if \(!tapGate\.current\.tap\(\)\) return;\s*putRecordName\(h\.params\.memo\);\s*openTab\(internalHref\(h\)\);\s*\};/.test(lists));
  assert.equal((lists.match(/putRecordName\(/g) ?? []).length, 1);
});

test('静的：核と置き場はメモリだけ（kv・DB・ファイル・通信・非同期・ログ・乱数・時計の自前の読みが無い）。核が import するのはメモの上限だけ', () => {
  for (const f of ['../utils/record-name-handoff-core.ts', '../stores/record-name-handoff.ts']) {
    const code = read(f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    assert.equal(/\basync\b|\bawait\b|\bconsole\b|\bfetch\b|Math\.random|\bsetTimeout\b|\bsetInterval\b|\bsetImmediate\b|\brequestAnimationFrame\b|\bqueueMicrotask\b|new Date|localStorage|AsyncStorage|SecureStore|expo-file-system|expo-sqlite|kv|@\/db|@\/lib\/proplus\/proplus-storage/.test(code), false, f);
  }
  const core = importedBindings(read('../utils/record-name-handoff-core.ts'), 'core.ts').map((b) => [b.module, b.names]);
  assert.deepEqual(core, [['./memo-text', ['MEMO_MAX_LENGTH']]]);
  const store = importedBindings(read('../stores/record-name-handoff.ts'), 'store.ts').map((b) => [b.module, b.names]);
  assert.deepEqual(store, [['@/utils/record-name-handoff-core', ['freshRecordName', 'makePendingRecordName', 'PendingRecordName']]]);
  // 置き場の変数は1つ・モジュールの外へ出さない。時計は引数の既定値だけ（置く・取り出すの2か所）で、核は時計を読まない
  const storeSrc = read('../stores/record-name-handoff.ts');
  assert.equal((storeSrc.replace(/\/\*[\s\S]*?\*\//g, '').match(/Date\.now\(\)/g) ?? []).length, 2);
  assert.equal(/Date\.now/.test(read('../utils/record-name-handoff-core.ts').replace(/\/\*[\s\S]*?\*\//g, '')), false);
  assert.equal((storeSrc.match(/^let pending/gm) ?? []).length, 1);
  assert.equal((storeSrc.match(/^export /gm) ?? []).length, 3, '置く・取り出す・取り消す（値を読まない）');
});

test('送る側の核（lists-screen-core）は今のまま：名前だけを作る（買い物のチェック済み・題名あり）。価格・数量・場所は渡さない', async () => {
  const L = await import('../lib/proplus/lists-screen-core.ts');
  assert.deepEqual(L.buildRecordSaveHandoff({ listKind: 'shopping', title: ' りんご ' }), { pathname: '/', params: { memo: 'りんご' } });
  assert.equal(L.buildRecordSaveHandoff({ listKind: 'packing', title: 'x' }), null);
  assert.equal(L.buildRecordSaveHandoff({ listKind: 'shopping', title: '  ' }), null);
  const h = L.buildRecordSaveHandoff({ listKind: 'shopping', title: 'x', quantity: 3, placeId: 'pl1', category: 'food' });
  assert.deepEqual(Object.keys(h.params), ['memo'], '渡すのは名前だけ');
  // 送り側→受け口を通した結果は、メモの欄の上限に収まる
  for (const title of ['😀'.repeat(150), `=1+1${'a'.repeat(300)}`, `a\nb`]) {
    const sent = L.buildRecordSaveHandoff({ listKind: 'shopping', title });
    Store.takeRecordName(NOW);
    Store.putRecordName(sent.params.memo, NOW);
    const got = Store.takeRecordName(NOW + 1);
    assert.ok(got !== null && got.length <= MEMO_MAX_LENGTH && !/[\n\r]/.test(got), title.slice(0, 8));
  }
});

// ─── 単位 6：独立検品の小さい指摘（小-A・小-B・小-C・N30） ─────────────────────────────────────

test('小-A（検品の再現）：A を置く → 整えて空になる名前（RLO だけ）を置く → 取り出すと null（前の A が残らない）', () => {
  Store.takeRecordName(NOW);
  Store.putRecordName('A', NOW);
  Store.putRecordName(ch(0x202e), NOW + 5);
  assert.equal(Store.takeRecordName(NOW + 6), null);
  // 空にした後で、有効な名前をもう一度置けば入る
  Store.putRecordName('A', NOW);
  Store.putRecordName(ch(0x202e), NOW + 5);
  Store.putRecordName('B', NOW + 7);
  assert.equal(Store.takeRecordName(NOW + 8), 'B');
});

test('N30：古い値・時計が戻った値は、取り出した時に必ず置き場を空にする（新しい時だけ空にするのではない）', () => {
  Store.takeRecordName(NOW);
  // 時計が戻った：置いた時刻より前に取り出す → 捨てる。その後、時計が進んでも（置いた時刻から30秒以内でも）入らない
  Store.putRecordName('りんご', NOW);
  assert.equal(Store.takeRecordName(NOW - 1), null);
  assert.equal(Store.takeRecordName(NOW + 1), null, '捨てた値は戻らない');
  // 古い（30秒超）：捨てる → 時計が戻っても入らない
  Store.putRecordName('みかん', NOW);
  assert.equal(Store.takeRecordName(NOW + 30_001), null);
  assert.equal(Store.takeRecordName(NOW + 1), null);
  assert.equal(Store.takeRecordName(NOW), null);
});

test('小-B・小-C：送り側（lists-screen-core）と受け口は同じ整え方。結果に見える文字が無い題名は導線を出さない・幅の無い文字・対になっていないサロゲートを扱う', async () => {
  const L = await import('../lib/proplus/lists-screen-core.ts');
  const h = (title) => L.buildRecordSaveHandoff({ listKind: 'shopping', title });
  for (const title of [ch(0x202e), ch(0), ch(0x200b), ch(0x200d), ch(0x2060), ch(0xfeff), ch(0xd800), ch(0xdc00), ` ${ch(0x200b)}${ch(0x202e)}${ch(0)} `]) {
    assert.equal(h(title), null, JSON.stringify(title));
  }
  assert.deepEqual(h(`${ch(0x200b)}りんご${ch(0xfeff)}`), { pathname: '/', params: { memo: 'りんご' } });
  assert.deepEqual(h(familyEmoji), { pathname: '/', params: { memo: familyEmoji } });
  assert.deepEqual(h(`a${ch(0xd800)}b`), { pathname: '/', params: { memo: 'ab' } });
  // 同じ入力で、送り側の名前 = 受け口の名前（整え方が二重にならない）。長さは UTF-16 で100（メモの欄の maxLength）
  const r = rng(20261205);
  const pool = ['a', 'あ', '😀', ' ', '\n', ch(0), ch(0x202e), ch(0x200b), ch(0x200d), ch(0xd800), ch(0xdc00), familyEmoji, '=', 'é'];
  for (let i = 0; i < 1500; i++) {
    let s = '';
    const n = Math.floor(r() * 130);
    for (let k = 0; k < n; k++) s += pool[Math.floor(r() * pool.length)];
    const want = C.sanitizeHandoffName(s);
    const sent = h(s);
    if (want === null) assert.equal(sent, null);
    else {
      assert.equal(sent.params.memo, want);
      assert.ok(sent.params.memo.length <= MEMO_MAX_LENGTH);
      // 受け口は、送り側が作った名前をもう一度整えても変えない（冪等）
      assert.equal(C.sanitizeHandoffName(sent.params.memo), want);
    }
  }
});
