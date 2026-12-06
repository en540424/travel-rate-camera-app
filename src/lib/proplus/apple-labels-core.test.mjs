/**
 * ウィジェット・Watch・文字盤の文の13言語（AW-03・pp12-16 §3-6）。`labels` を作る純粋な関数 `buildAppleLabels` と、辞書の `proplus.companion.*`・`apple.*`。
 * 射影の core が実際に引く鍵を機械で出し、辞書のキーと過不足なく対応する事・13言語の全部で欠け・空・差し込みの残りが無い事・locked の文が固定の文だけな事を確かめる。
 * 訳の正しさ（意味・自然さ）は見ない（母語の確認は Human：H-X08）。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';

import { pureCoreImportViolations, pureCoreViolations } from './apple-pure-rules.mjs';

register('./ts-resolve-hook.mjs', import.meta.url);
const P = await import('./apple-projection-core.ts');
const L = await import('./apple-labels-core.ts');
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');
const { APP_LANGUAGES, translate, placeholdersOf } = await import('../../i18n/i18n-core.ts');
const { APPLE_COMPANION } = await import('../../config/apple-companion.ts');

const ROOT = new URL('../../../', import.meta.url);
const MK = (s) => `MK-${s}`;
const NOW = new Date('2026-12-20T12:00:00.000Z');
const TRIP = { id: 1, name: MK('TRIP'), startDate: '2026-12-18', endDate: '2026-12-22' };
const T0 = '2026-11-01T00:00:00.000Z';
const row = { createdAt: T0, updatedAt: T0, deletedAt: null };
const STATE = {
  version: 2, places: [], links: [], notes: [], attachments: [],
  events: [{ id: 'e1', tripId: 1, kind: 'other', title: MK('EVT'), startsLocal: '2026-12-20T10:00', endsLocal: null, tz: 'Europe/Paris', allDay: false, placeId: null, memo: MK('MEMO'), ...row }],
  reminders: [{ id: 'r1', tripId: 1, target: { type: 'none' }, title: MK('REM'), trigger: { kind: 'absolute', atLocal: '2026-12-20T15:00', tz: 'Europe/Paris' }, enabled: true, doneAt: null, ...row }],
  listItems: [
    { id: 'p1', listKind: 'packing', tripId: 1, title: MK('PACK'), quantity: null, category: null, phase: 'before_departure', checked: false, checkedAt: null, placeId: null, memo: '', sortKey: 1, sourceItemId: null, ...row },
    { id: 's1', listKind: 'shopping', tripId: null, title: MK('SHOP'), quantity: null, category: null, phase: null, checked: false, checkedAt: null, placeId: null, memo: '', sortKey: 1, sourceItemId: null, ...row },
  ],
};
const EMPTY_STATE = { ...STATE, events: [], reminders: [], listItems: [] };

const tFor = (lang) => (key, params) => translate(DICTIONARIES, lang, key, params);
const base = (o = {}) => ({
  // endedTripIds：終了した旅行の id（H-X25）は必須の入力。ここは「終了した旅行が無い」
  state: STATE, access: 'full', loadStatus: { status: 'ok' }, now: NOW, trip: TRIP, tz: 'Europe/Paris', endedTripIds: new Set(), lang: 'ja', variant: 'prod',
  labels: L.buildAppleLabels(tFor('ja')), formatEventTime: () => '09:30', ...o,
});
const widget = (o) => P.buildAppleWidgetSnapshot(base(o));
const watch = (o) => P.buildWatchContext(base(o));

/** 射影の core が `labels` から引く鍵を、いろいろな状態で作って集める（記録する LabelSource を渡す） */
function requestedKeys() {
  const seen = new Set();
  const rec = (inner) => (key, params) => { seen.add(key); return inner(key, params); };
  const labels = rec(L.buildAppleLabels(tFor('en')));
  const states = [
    { access: 'full' }, { access: 'full', state: EMPTY_STATE, loadStatus: { status: 'empty' } },
    { access: 'full', limits: { widgetMaxBytes: 3500, watchMaxBytes: 3500 } },
    { access: 'upsell' }, { access: 'read_only' }, { access: 'hidden' },
  ];
  for (const s of states) {
    for (const build of [widget, watch]) build({ labels, ...s });
  }
  return seen;
}

// ─── 1. 鍵と辞書のキーの対応 ──────────────────────────────────────────────────────────

test('AW-03：core が実際に引く鍵（機械で出す）は LABEL_KEYS の23個の全部・LABEL_DICT_KEYS と過不足なく対応する', () => {
  const requested = requestedKeys();
  assert.deepEqual([...requested].sort(), [...P.LABEL_KEYS].sort(), 'いろいろな状態で作ると、core は LABEL_KEYS の全部を引く（引かない鍵も、足りない鍵も無い）');
  assert.equal(P.LABEL_KEYS.length, 23);
  assert.ok(!P.LABEL_KEYS.includes('list.uncheckedCount'), '2つのリストの合計の鍵は無い（試作の面は全部リストごとの件数）');
  assert.deepEqual(Object.keys(L.LABEL_DICT_KEYS).sort(), [...P.LABEL_KEYS].sort(), '対応表は全部の鍵に1つずつ');
  const ja = DICTIONARIES.ja;
  for (const [key, dictKey] of Object.entries(L.LABEL_DICT_KEYS)) {
    assert.ok(Object.hasOwn(ja, dictKey), `${key} → ${dictKey} が辞書に無い`);
    assert.notEqual(dictKey, key, '鍵の名前そのものを辞書のキーにしない（辞書に無い時に鍵の名前が出ると区別できない）');
  }
});

test('AW-03：鍵 → 辞書のキーの対応を1つずつ固定する（23個。どれか1つを別のキーへ変えると落ちる）', () => {
  assert.deepEqual({ ...L.LABEL_DICT_KEYS }, {
    'quick.camera': 'tabs.camera', 'quick.translate': 'tabs.translation', 'quick.history': 'tabs.history', 'quick.calendar': 'tabs.calendar',
    'list.packing': 'proplus.lists.packing.title', 'list.shopping': 'proplus.lists.shopping.title', 'list.packing.unchecked': 'proplus.companion.uncheckedCount', 'list.shopping.unchecked': 'proplus.companion.uncheckedCount',
    'today.title': 'proplus.companion.todayTitle', 'today.next': 'proplus.companion.nextEvent',
    'empty.events': 'proplus.companion.emptyEvents', 'empty.reminders': 'proplus.reminders.empty.title', 'empty.packing': 'proplus.companion.emptyPacking', 'empty.shopping': 'proplus.companion.emptyShopping',
    'watch.today': 'date.today', 'watch.schedule': 'proplus.search.group.events', 'watch.reminders': 'proplus.reminders.title', 'watch.packing': 'proplus.lists.packing.title', 'watch.shopping': 'proplus.lists.shopping.title',
    'locked.upsell': 'proplus.companion.lockedUpsell', 'locked.expired': 'proplus.companion.lockedExpired', 'locked.hidden': 'proplusPlans.badge.preparing', 'trimmed.partial': 'proplus.companion.partial',
  });
  assert.deepEqual([...L.NATIVE_DICT_KEYS], ['apple.inMinutes', 'apple.inHoursMinutes', 'apple.noSnapshot', 'apple.expired', 'apple.newerVersion', 'apple.tripPrep', 'apple.lastSync', 'apple.editInApp']);
  // 日本語の文（試作で決めた案）。用語はアプリの今の文（履歴・持ち物リスト・買い物リスト）にそろう
  const ja = L.buildAppleLabels(tFor('ja'));
  assert.deepEqual(P.LABEL_KEYS.map((k) => ja(k, { count: 3 })), [
    'カメラ', '翻訳', '履歴', 'カレンダー', '持ち物リスト', '買い物リスト', '未チェック 3', '未チェック 3', '今日の確認', '次の予定',
    '今日の予定はありません', 'リマインダーはまだありません', '持ち物はまだありません', '買い物はまだありません',
    '今日', '予定', 'リマインダー', '持ち物リスト', '買い物リスト', 'Pro+で使えます', 'アプリでPro+のデータを見られます', '準備中', '一部だけ表示',
  ]);
});

test('AW-03：辞書の proplus.companion.*（射影の labels に入る文）は全部が対応表で使われ、apple.*（ネイティブが出す文）は NATIVE_DICT_KEYS と過不足なく一致する（使われない文・足りない文が無い）', () => {
  const ja = DICTIONARIES.ja;
  const companion = Object.keys(ja).filter((k) => k.startsWith('proplus.companion.')).sort();
  const used = new Set(Object.values(L.LABEL_DICT_KEYS));
  assert.deepEqual(companion, [...used].filter((k) => k.startsWith('proplus.companion.')).sort(), 'companion.* は全部が labels で使われる');
  const apple = Object.keys(ja).filter((k) => k.startsWith('apple.')).sort();
  assert.deepEqual(apple, [...L.NATIVE_DICT_KEYS].sort());
  assert.equal(companion.length + apple.length, 17, '試作で「辞書に無い」と分かった17文');
  for (const k of apple) assert.ok(!used.has(k), `${k}：ネイティブの文は JS の labels に入れない`);
  // 既にある文で足りる物は新しく作らない：対応表の辞書のキーのうち、companion.* でない物は元からあるキー
  const reused = [...used].filter((k) => !k.startsWith('proplus.companion.')).sort();
  assert.deepEqual(reused, ['date.today', 'proplus.lists.packing.title', 'proplus.lists.shopping.title', 'proplus.reminders.empty.title', 'proplus.reminders.title', 'proplus.search.group.events', 'proplusPlans.badge.preparing', 'tabs.calendar', 'tabs.camera', 'tabs.history', 'tabs.translation']);
});

// ─── 2. 13言語の全部 ───────────────────────────────────────────────────────────────────

const COUNT_KEYS = ['list.packing.unchecked', 'list.shopping.unchecked'];
const ALL_DICT_KEYS = [...new Set([...Object.values(L.LABEL_DICT_KEYS), ...L.NATIVE_DICT_KEYS])];

for (const lang of APP_LANGUAGES) {
  test(`AW-03：${lang}：全部の鍵の文がある・空でない・鍵の名前でない・差し込みが残らない・上限以下`, () => {
    const t = tFor(lang);
    const labels = L.buildAppleLabels(t);
    for (const key of P.LABEL_KEYS) {
      for (const count of COUNT_KEYS.includes(key) ? [0, 1, 2, 5, 13, 100] : [undefined]) {
        const text = labels(key, count === undefined ? undefined : { count });
        const label = `${lang} ${key} ${count}`;
        assert.equal(typeof text, 'string', label);
        assert.ok(text.trim().length > 0, `${label}：空`);
        assert.notEqual(text, key, `${label}：鍵の名前のまま（辞書に無い）`);
        assert.ok(!/[{}]/.test(text), `${label}：差し込みが残っている ${text}`);
        assert.ok([...text].length <= APPLE_COMPANION.labelMaxChars, `${label}：core が切る長さを超える`);
        if (count !== undefined) assert.ok(text.includes(String(count)), `${label}：件数が文に入っていない ${text}`);
      }
    }
    // ネイティブの文：差し込みの名前が過不足なく、全部入れると残らない
    const sample = { count: 25, h: 3, m: 40, time: '12:34' };
    const need = { 'apple.inMinutes': ['count'], 'apple.inHoursMinutes': ['h', 'm'], 'apple.lastSync': ['time'], 'apple.noSnapshot': [], 'apple.expired': [], 'apple.newerVersion': [], 'apple.tripPrep': [], 'apple.editInApp': [] };
    for (const key of L.NATIVE_DICT_KEYS) {
      const value = DICTIONARIES[lang][key];
      assert.deepEqual(placeholdersOf(value), [...need[key]].sort(), `${lang} ${key}：差し込みの名前`);
      const text = t(key, sample);
      assert.ok(!/[{}]/.test(text) && text.trim().length > 0, `${lang} ${key}：${text}`);
      for (const name of need[key]) assert.ok(text.includes(String(sample[name])), `${lang} ${key}：${name} が文に入っていない ${text}`);
      assert.equal(typeof value, 'string', `${key}：数で語形が変わらない書き方（単数・複数の別を持たない）`);
    }
    // 辞書の全部の文（17 + 既存の再利用）に、仮名・英語の取り残しなどの言語ごとの検査は check-dict が見る。ここは空でない事だけ
    for (const k of ALL_DICT_KEYS) assert.ok(String(DICTIONARIES[lang][k]).trim().length >= 2, `${lang} ${k}`);
  });

  test(`AW-03：${lang}：射影に入れると labels は辞書の固定の文だけ。locked は Pro+ の中身が文に入らない・状態（件数・題名）に依らない`, () => {
    const labels = L.buildAppleLabels(tFor(lang));
    for (const access of ['upsell', 'read_only', 'hidden']) {
      for (const [kind, build] of [['widget', widget], ['watch', watch]]) {
        const a = build({ access, labels, lang }).snapshot;
        const b = build({ access, labels, lang, state: { ...STATE, events: [], reminders: [], listItems: [] }, trip: null }).snapshot;
        assert.deepEqual(a.labels, b.labels, `${lang} ${kind} ${access}：状態に依らない`);
        const json = JSON.stringify(a);
        assert.ok(!json.includes('MK-'), `${lang} ${kind} ${access}：中身`);
        const allowed = P.allowedLabelKeys(kind, true, a.lockedReason);
        for (const [k, v] of Object.entries(a.labels)) {
          assert.ok(allowed.includes(k), `${lang} ${kind} ${access}：許可の無い鍵 ${k}`);
          assert.equal(v, translate(DICTIONARIES, lang, L.LABEL_DICT_KEYS[k]), `${lang} ${kind} ${k}：辞書の固定の文のまま`);
        }
        assert.equal(a.lang, lang);
      }
    }
    // full：全部の鍵の文が入る。未チェックの件数はリストごと（持ち物 2・買い物 3：合計の 5 を渡さない）
    const mk = (kind, i, checked) => ({ ...STATE.listItems[0], id: `${kind[0]}${i}`, listKind: kind, tripId: kind === 'packing' ? 1 : null, phase: kind === 'packing' ? 'before_departure' : null, checked, title: MK(`${kind}${i}`), sortKey: i });
    const counted = { ...STATE, listItems: [mk('packing', 1, false), mk('packing', 2, false), mk('packing', 3, true), mk('shopping', 1, false), mk('shopping', 2, false), mk('shopping', 3, false), mk('shopping', 4, true)] };
    for (const build of [widget, watch]) {
      const s = build({ labels, lang, state: counted }).snapshot;
      const want = { 'list.packing.unchecked': 2, 'list.shopping.unchecked': 3 };
      for (const [k, v] of Object.entries(s.labels)) {
        assert.equal(v, k in want ? translate(DICTIONARIES, lang, L.LABEL_DICT_KEYS[k], { count: want[k] }) : translate(DICTIONARIES, lang, L.LABEL_DICT_KEYS[k]), `${lang} ${k}`);
      }
      assert.ok(s.labels['list.packing.unchecked'].includes('2') && !s.labels['list.packing.unchecked'].includes('5'));
      assert.ok(s.labels['list.shopping.unchecked'].includes('3') && !s.labels['list.shopping.unchecked'].includes('5'));
      assert.ok(!JSON.stringify(s.labels).includes('MK-'), '文に利用者の入力が入らない（題名は labels に入らない）');
    }
    // 削った時の「一部だけ表示」も入る
    const many = { ...STATE, listItems: Array.from({ length: 150 }, (_, i) => ({ ...STATE.listItems[0], id: `p${i}`, title: `MK-PACK-${i}-${'x'.repeat(40)}`, sortKey: i })) };
    const tiny = watch({ labels, lang, state: many, limits: { watchMaxBytes: 6000 } });
    assert.equal(tiny.trimmed, true);
    assert.equal(tiny.write, true);
    assert.equal(tiny.snapshot.labels['trimmed.partial'], translate(DICTIONARIES, lang, 'proplus.companion.partial'));
  });
}

// ─── 3. 文の中身の約束 ─────────────────────────────────────────────────────────────────

test('AW-03：「今日の確認」は「今日」と同じ文にならない（13言語）。見出しの文どうしも言語の中で重ならない', () => {
  for (const lang of APP_LANGUAGES) {
    const d = DICTIONARIES[lang];
    assert.notEqual(d['proplus.companion.todayTitle'], d['date.today'], `${lang}：今日の確認と今日が同じ文`);
    const heads = ['proplus.companion.todayTitle', 'proplus.companion.nextEvent', 'date.today', 'proplus.search.group.events', 'proplus.reminders.title', 'tabs.history', 'tabs.calendar'].map((k) => d[k]);
    assert.equal(new Set(heads).size, heads.length, `${lang}：見出しの文が重なる ${heads.join('・')}`);
  }
  assert.equal(DICTIONARIES.en['proplus.companion.todayTitle'], 'Today at a glance');
  assert.equal(DICTIONARIES.ja['tabs.history'], '履歴', '記録でなくタブ名の「履歴」（H-X38 ①）');
  assert.equal(L.buildAppleLabels(tFor('ja'))('quick.history'), '履歴');
});

test('AW-03：時間の言い方（あと n 分・あと n 時間 m 分）と最終同期の語順：差し込みの位置が言語ごとに違い、全部の言語で名前が過不足なく入る', () => {
  const pos = {};
  for (const lang of APP_LANGUAGES) {
    const min = DICTIONARIES[lang]['apple.inMinutes'];
    const hm = DICTIONARIES[lang]['apple.inHoursMinutes'];
    assert.equal(min.split('{count}').length, 2, `${lang} 分：{count} が1つ`);
    assert.ok(hm.indexOf('{h}') >= 0 && hm.indexOf('{m}') > hm.indexOf('{h}') && hm.split('{h}').length === 2 && hm.split('{m}').length === 2, `${lang} 時間・分：{h} の後に {m}`);
    pos[lang] = min.startsWith('{count}') ? 'first' : min.endsWith('{count}') ? 'last' : 'middle';
    const text = translate(DICTIONARIES, lang, 'apple.inHoursMinutes', { h: 1, m: 5 });
    assert.ok(/1\D+5/.test(text), `${lang}：${text}`);
  }
  assert.equal(pos.ja, 'middle', 'ja：あと{count}分');
  assert.equal(pos.ko, 'first', 'ko：{count}分 後');
  assert.equal(pos.en, 'middle');
  assert.equal(pos.id, 'first', 'id：{count} menit lagi');
  assert.ok(new Set(Object.values(pos)).size >= 2, '位置は言語ごとに違う');
});

// 表示の幅（全角・ハングル・かな・漢字は2・結合記号は0・そのほかは1）。差し込みは2桁の数・00:00 として数える
const width = (s) => {
  let w = 0;
  for (const ch of s.replace(/\{(count|h|m)\}/g, '00').replace(/\{time\}/g, '00:00')) {
    const c = ch.codePointAt(0);
    if ((c >= 0x0e31 && c <= 0x0e3a && c !== 0x0e32 && c !== 0x0e33) || (c >= 0x0e47 && c <= 0x0e4e)) continue;
    w += (c >= 0x1100 && c <= 0x115f) || (c >= 0x2e80 && c <= 0xa4cf) || (c >= 0xac00 && c <= 0xd7a3) || (c >= 0xf900 && c <= 0xfaff) || (c >= 0xfe30 && c <= 0xfe6f) || (c >= 0xff00 && c <= 0xff60) ? 2 : 1;
  }
  return w;
};
/** 字数の目安（表示の幅）：見出し・短い文 24・文 32・locked の案内 40（ウィジェット・Watch の幅が狭い。設計 §3-6・UX-03 の格子で実機の前に見る） */
const BUDGET = {
  short: { max: 24, keys: ['proplus.companion.todayTitle', 'proplus.companion.nextEvent', 'proplus.companion.uncheckedCount', 'proplus.companion.partial', 'apple.inMinutes', 'apple.inHoursMinutes', 'apple.tripPrep', 'tabs.camera', 'tabs.translation', 'tabs.history', 'tabs.calendar', 'proplus.lists.packing.title', 'proplus.lists.shopping.title', 'date.today', 'proplus.search.group.events', 'proplus.reminders.title', 'proplusPlans.badge.preparing'] },
  sentence: { max: 32, keys: ['proplus.companion.emptyEvents', 'proplus.companion.emptyPacking', 'proplus.companion.emptyShopping', 'proplus.companion.lockedUpsell', 'proplus.reminders.empty.title', 'apple.lastSync', 'apple.noSnapshot', 'apple.expired', 'apple.newerVersion', 'apple.editInApp'] },
  locked: { max: 40, keys: ['proplus.companion.lockedExpired'] },
};

test('AW-03：字数の目安（表示の幅）を、13言語の全部の文が守る（見出し 24・文 32・locked の案内 40）。英語の1.6倍を超える物は check-dict の警告に出る（報告に一覧）', () => {
  const over = [];
  let checked = 0;
  for (const [cls, { max, keys }] of Object.entries(BUDGET)) {
    for (const k of keys) {
      for (const lang of APP_LANGUAGES) {
        checked++;
        const w = width(String(DICTIONARIES[lang][k]));
        if (w > max) over.push(`${lang} ${k} ${w}>${max}（${cls}）`);
      }
    }
  }
  assert.deepEqual(over, []);
  assert.equal(checked, (BUDGET.short.keys.length + BUDGET.sentence.keys.length + BUDGET.locked.keys.length) * 13);
  // 目安の一覧は、使う文の全部を覆う（足した文が目安の外に出ない）
  const covered = new Set(Object.values(BUDGET).flatMap((b) => b.keys));
  for (const k of ALL_DICT_KEYS) assert.ok(covered.has(k), `${k} が字数の目安に入っていない`);
});

// ─── 4. 関数の形 ───────────────────────────────────────────────────────────────────────

test('AW-03：buildAppleLabels：固定の文は引数を渡さずに引く（引数・利用者の入力が文に入る道が無い）・件数だけ整数に直して渡す・知らない鍵は鍵の名前', () => {
  const calls = [];
  const labels = L.buildAppleLabels((key, params) => { calls.push([key, params]); return `[${key}]`; });
  assert.equal(labels('locked.upsell', { count: 5, title: MK('TITLE') }), '[proplus.companion.lockedUpsell]');
  assert.deepEqual(calls.at(-1), ['proplus.companion.lockedUpsell', undefined], 'locked の文は引数なし');
  for (const key of P.LABEL_KEYS) {
    if (COUNT_KEYS.includes(key)) continue;
    calls.length = 0;
    labels(key, { count: 7, title: MK('X') });
    assert.deepEqual(calls[0], [L.LABEL_DICT_KEYS[key], undefined], `${key}：引数なし`);
  }
  assert.deepEqual([[3], [3.9], [-2], [Number.NaN], [Number.POSITIVE_INFINITY], ['5'], [undefined], [null]].map(([c]) => { calls.length = 0; labels('list.shopping.unchecked', { count: c }); return calls[0][1]; }),
    [{ count: 3 }, { count: 3 }, { count: 0 }, { count: 0 }, { count: 0 }, { count: 0 }, { count: 0 }, { count: 0 }]);
  calls.length = 0;
  labels('list.packing.unchecked');
  assert.deepEqual(calls[0], ['proplus.companion.uncheckedCount', { count: 0 }]);
  // params が null・数でない件数・読むと投げる物でも投げず、0 にする（AW-01d 小-2）
  for (const bad of [null, undefined, {}, { count: 'x' }, { count: null }, { count: {} }, { count: [3] }, new Proxy({}, { get() { throw new Error('boom'); } })]) {
    for (const key of COUNT_KEYS) {
      calls.length = 0;
      assert.doesNotThrow(() => labels(key, bad));
      assert.deepEqual(calls[0], ['proplus.companion.uncheckedCount', { count: 0 }], `${key} ${typeof bad}`);
    }
  }
  // 件数の鍵でも、件数のほかの引数は辞書へ渡さない（L22）
  for (const key of COUNT_KEYS) {
    calls.length = 0;
    labels(key, { count: 4, title: MK('T'), extra: 1 });
    assert.deepEqual(calls[0], ['proplus.companion.uncheckedCount', { count: 4 }], '件数だけ');
  }
  assert.equal(labels('nope', undefined), 'nope');
  assert.equal(labels('toString', undefined), 'toString', 'プロトタイプの名前を鍵と取り違えない');
  assert.equal(labels('__proto__', undefined), '__proto__');
  assert.equal(labels('constructor', undefined), 'constructor');
});

test('AW-03：辞書を引く関数が投げても射影は書かれる（core が鍵の名前へ倒す）。文は locked の案内にも入らない', () => {
  const labels = L.buildAppleLabels(() => { throw new Error('boom'); });
  const w = widget({ labels });
  assert.equal(w.write, true);
  assert.equal(w.snapshot.labels['today.title'], 'today.title');
  const lk = watch({ labels, access: 'upsell' });
  assert.equal(lk.write, true);
  assert.deepEqual(lk.snapshot.labels, { 'locked.upsell': 'locked.upsell' });
  const mixed = widget({ labels: L.buildAppleLabels((k) => (k === 'tabs.camera' ? '' : k)) });
  assert.equal(mixed.snapshot.labels['quick.camera'], 'quick.camera', '空の文は鍵の名前');
});

test('AW-03：静的：apple-labels-core.ts は純粋（async・await・通信・時計・乱数・react-native・expo・辞書の import を持たない）。取り込みは apple-projection-core だけ', () => {
  const source = fs.readFileSync(new URL('src/lib/proplus/apple-labels-core.ts', ROOT), 'utf8');
  assert.deepEqual(pureCoreViolations(source, 'apple-labels-core.ts'), []);
  assert.deepEqual(pureCoreImportViolations(source, { './apple-projection-core': ['LabelKey', 'LabelParams', 'LabelSource'] }, 'apple-labels-core.ts'), []);
  assert.ok(!/from '@\/i18n/.test(source), '辞書・言語の表を import しない（呼び手が translate を渡す）');
  assert.ok(!/[ぁ-んァ-ヶ一-龥]/.test(source.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '')), 'コードの中に日本語の文字列を書かない（文は辞書にだけ）');
  for (const bad of ['import { DICTIONARIES } from "@/i18n/dict";', 'const x = Date.now();', 'async function f() {}']) {
    assert.ok(pureCoreViolations(bad).length > 0 || pureCoreImportViolations(bad, { './apple-projection-core': ['LABEL_KEYS'] }).length > 0, bad);
  }
});

// ─── 5. AW-01d：文の直し・17文の質の検査 ─────────────────────────────────────────────────

const NEW_KEYS = [...new Set(ALL_DICT_KEYS)].filter((k) => k.startsWith('proplus.companion.') || k.startsWith('apple.'));

test('AW-01d：AW-03 で足した17文のうち直した値（言語 × キー）を固定する。既存の辞書の値には触れない', () => {
  const fixed = {
    vi: { 'proplus.companion.uncheckedCount': '{count} chưa đánh dấu' },
    fr: { 'apple.lastSync': 'Dernière synchronisation {time}' },
    de: { 'apple.lastSync': 'Letzte Synchronisierung {time}' },
    it: { 'apple.lastSync': 'Ultima sincronizzazione {time}', 'proplus.companion.lockedExpired': 'Apri l’app per vedere i dati di Pro+' },
    'zh-Hant': { 'apple.expired': '開啟 App 以重新整理' },
    ja: { 'proplus.companion.lockedUpsell': 'Pro+で使えます', 'proplus.companion.lockedExpired': 'アプリでPro+のデータを見られます', 'apple.editInApp': 'iPhoneのアプリで編集' },
    en: { 'proplus.companion.todayTitle': 'Today at a glance', 'proplus.companion.partial': 'Showing some items' },
  };
  let n = 0;
  for (const [lang, rows] of Object.entries(fixed)) for (const [k, v] of Object.entries(rows)) { assert.equal(DICTIONARIES[lang][k], v, `${lang} ${k}`); n++; }
  assert.equal(n, 11);
  // 「更新」（アプリの更新）と「重新整理」（情報の更新）は分ける：zh-Hant の newerVersion の「更新」と expired が同じ語にならない
  assert.notEqual(DICTIONARIES['zh-Hant']['apple.expired'], DICTIONARIES['zh-Hant']['apple.newerVersion']);
  assert.ok(!/check/i.test(DICTIONARIES.en['proplus.companion.todayTitle']), 'check は米語で「勘定」の意味にもなる');
  assert.equal(NEW_KEYS.length, 17);
});

test('AW-01d：17文は ja・en 以外で en と同じ値のまま（翻訳し忘れ）になっていない（固有名・記号だけの文は除く）', () => {
  const untranslatable = (v) => !/[A-Za-z]{3,}/.test(String(v).replace(/\{\w+\}/g, '').replace(/Pro\+/g, ''));
  let checked = 0;
  for (const lang of APP_LANGUAGES) {
    if (lang === 'en') continue;
    for (const k of NEW_KEYS) {
      const v = DICTIONARIES[lang][k]; const en = DICTIONARIES.en[k];
      if (untranslatable(en)) continue;
      assert.notEqual(v, en, `${lang} ${k} が英語のまま`);
      checked++;
    }
  }
  assert.ok(checked >= 17 * 12 - 12, `検査 ${checked}`);
  // 英語の語（3文字以上の英字）は、日本語・中国語・韓国語・タイ語の文に残さない（Pro+・App・iPhone などの固有名だけ）
  for (const lang of ['ja', 'ko', 'zh-Hans', 'zh-Hant', 'th']) {
    for (const k of NEW_KEYS) {
      const words = String(DICTIONARIES[lang][k]).replace(/\{\w+\}/g, '').match(/[A-Za-z]{3,}/g) ?? [];
      assert.deepEqual(words.filter((w) => !['App', 'iPhone', 'Pro'].includes(w)), [], `${lang} ${k}：英語の語が残っている`);
    }
  }
});

test('AW-01d：zh-Hant に簡体字だけの字・zh-Hans に繁体字だけの字が無い（17文。代表の字の表）', () => {
  // [簡体字だけ, 繁体字だけ]
  const PAIRS = ['开開', '关關', '应應', '设設', '数數', '点點', '时時', '间間', '页頁', '个個', '们們', '这這', '为為', '无無', '还還', '没沒', '项項', '确確', '单單', '习習', '买買', '记記', '录錄', '当當', '发發', '过過', '览覽', '户戶', '务務', '办辦', '华華', '会會', '动動', '现現', '种種', '网網', '请請', '样樣', '显顯', '载載', '备備', '组組', '图圖', '体體', '资資', '线線', '权權', '续續', '导導', '选選', '获獲', '让讓', '气氣', '实實', '车車', '见見', '观觀', '词詞', '读讀', '说說', '该該', '运運', '边邊', '达達', '远遠', '连連'];
  const simp = new Set(); const trad = new Set();
  for (const p of PAIRS) { const [a, b] = [...p]; if (a !== b) { simp.add(a); trad.add(b); } }
  assert.ok(simp.size >= 45);
  for (const k of NEW_KEYS) {
    for (const ch of DICTIONARIES['zh-Hant'][k]) assert.ok(!simp.has(ch), `zh-Hant ${k}：簡体字 ${ch}`);
    for (const ch of DICTIONARIES['zh-Hans'][k]) assert.ok(!trad.has(ch), `zh-Hans ${k}：繁体字 ${ch}`);
  }
  // 表が働く：両方の辞書の既存の文には、反対側の字が出る事がある（表が空振りでない）
  const hanAll = (lang) => Object.values(DICTIONARIES[lang]).filter((v) => typeof v === 'string').join('');
  assert.ok([...hanAll('zh-Hans')].some((c) => simp.has(c)) && [...hanAll('zh-Hant')].some((c) => trad.has(c)));
});

test('AW-01d：ja の文は、英字と仮名・漢字の間に空白を入れない（既存の多数に合わせる）。差し込みの前の空白は許す', () => {
  const SPACED = /[A-Za-z+]\s+[぀-ヿ一-鿿]|[぀-ヿ一-鿿]\s+[A-Za-z]/;
  assert.ok(SPACED.test('Pro+ で使えます') && SPACED.test('iPhone のアプリ') && !SPACED.test('Pro+で使えます') && !SPACED.test('未チェック {count}'), '検査が働く');
  for (const k of NEW_KEYS) assert.ok(!SPACED.test(String(DICTIONARIES.ja[k])), `ja ${k}：${DICTIONARIES.ja[k]}`);
});

// ─── 6. AW-01e：他の言語の文字体系の字が混ざらない（N-D07） ───────────────────────────────────────

test('AW-01e N-D07：ウィジェット・Watch・文字盤の文（射影の文と apple.*）に、その言語の文字体系でない字が混ざらない（ko に仮名・漢字、ja にハングル、en・es・fr・de・pt・id・vi・it に仮名・漢字・ハングル・タイ文字 など）', () => {
  const SCRIPTS = {
    kana: /[぀-ヿㇰ-ㇿｦ-ﾟ]/,
    han: /[㐀-䶿一-鿿豈-﫿]/,
    hangul: /[ᄀ-ᇿ㄰-㆏가-힯]/,
    thai: /[฀-๿]/,
  };
  // 許す文字体系。載っていない言語（en・es・fr・de・pt・id・vi・it）は、4つとも許さない
  const ALLOWED = { ja: ['kana', 'han'], ko: ['hangul'], 'zh-Hans': ['han'], 'zh-Hant': ['han'], th: ['thai'] };
  // 検査が働く（正規表現が目的の字に当たる・当たってはいけない字に当たらない）
  assert.ok(SCRIPTS.kana.test('アプリ') && SCRIPTS.kana.test('ひらがな') && !SCRIPTS.kana.test('同期'));
  assert.ok(SCRIPTS.han.test('同期') && !SCRIPTS.han.test('アプリ') && !SCRIPTS.han.test('앱을 열어') && !SCRIPTS.han.test('📷'));
  assert.ok(SCRIPTS.hangul.test('앱을 열어 동기화하세요') && !SCRIPTS.hangul.test('同期'));
  assert.ok(SCRIPTS.thai.test('โปรดอัปเดตแอป') && !SCRIPTS.thai.test('アプリ'));
  for (const lang of APP_LANGUAGES) assert.ok(lang in ALLOWED || ['en', 'es', 'fr', 'de', 'pt', 'id', 'vi', 'it'].includes(lang), `${lang} の許す文字体系を決める`);
  let checked = 0;
  for (const lang of APP_LANGUAGES) {
    const allowed = ALLOWED[lang] ?? [];
    for (const k of ALL_DICT_KEYS) {
      const text = String(DICTIONARIES[lang][k]);
      for (const [name, re] of Object.entries(SCRIPTS)) {
        if (!allowed.includes(name)) assert.ok(!re.test(text), `${lang} ${k}：${name} の字が混ざっている：${text}`);
      }
      checked++;
    }
  }
  assert.equal(checked, APP_LANGUAGES.length * ALL_DICT_KEYS.length);
  assert.ok(ALL_DICT_KEYS.length >= 25 && checked >= 13 * 25, `検査 ${checked}（${ALL_DICT_KEYS.length} 文 × ${APP_LANGUAGES.length} 言語）`);
});
