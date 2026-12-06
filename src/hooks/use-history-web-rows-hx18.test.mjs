/**
 * H-X18 の独立検品（中-2）：Web（localStorage）の記録の「読み込み → 書き換え → 書き戻し → 読み込み」で、保存時の時差・名前（#12・#13）と出所の4欄が落ちないことを、
 * **本物の関数を実行して**固定する試験。以前は2つのフックの欄の写しと `addEntry` の行の組み立てが、ソースの文字列の一致だけで守られていた。
 * 共有の純粋な部分は `use-history-web-rows-core.ts`（`storedHistoryRowFromJson`・`buildWebHistoryRow`・`togglePurchasedRows`・`entryDateRows`）。
 * 2つのフックの読み込み・書き戻し（`loadAll`・`persistAll`／`loadAllHistory`・`persistHistory`）は、フックのソースの関数を取り出して実行する（`extractFns`）。
 *
 *  W-1  読み込み：2欄を写す（有効な値・名前が NULL・出所なし・欄なしの旧い行・範囲外などの知らない値はそのまま）。旧い欄名 `purchase_date`
 *  W-2  読み込み → 購入の切り替え → 書き戻し → 読み込み（2つのフックとも）：2欄と出所の4欄が全行で同じ・NULL の行は NULL のまま（端末の時刻帯で補わない）・保存した JSON に2欄が残る
 *  W-3  保存の組み立て（`buildWebHistoryRow`）：`created_at`・`updated_at`・`purchased_at`・時差・名前が引数の1つの `Date` から・出所なしは現地の情報も NULL・出所の検査は投げる・名前が読めなくても保存できる
 *  W-4  書き換え（購入の切り替え・記録日の変更）：ほかの欄（時差・名前を含む）を変えない・対象でない行・存在しない id は変えない・入力を書き換えない
 *  W-5  静的：2つのフックは共有の関数を呼ぶだけ（2欄の写しをフックに持たない）・共有の部分は react-native・expo・localStorage を import しない・同期
 *
 * 確かめない範囲：hooks を React として動かすことはしない。`addEntry` の `insert` の中で `buildWebHistoryRow` に `new Date()` と `readDeviceTimeZoneName` を渡す配線と、
 * `togglePurchased`・`updateEntryDate` が共有の関数を呼ぶ配線は、ソースの文字列（W-5）で固定する（関数そのものの振る舞いは W-1〜W-4 が実行して固定する）。
 */
import { deepEqual, equal, ok, throws } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';

globalThis.__DEV__ = false;
register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const R = await import('./use-history-web-rows-core.ts');
const HC = await import('../utils/home-currency-core.ts');
const ts = (await import('typescript')).default;

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const strip = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/.*$/gm, '');

/** ソースのトップレベルの関数（`function name(` から行頭の `}` まで）を取り出し、型を消して実行できる形にする（`history-w07.test.mjs` と同じ） */
function extractFns(rel, names, env) {
  const src = read(rel);
  const parts = names.map((name) => {
    const m = src.match(new RegExp(`\\nfunction ${name}\\([\\s\\S]*?\\n\\}\\n`));
    ok(m, `${rel}: ${name} が見つからない`);
    return m[0];
  });
  const js = ts.transpileModule(parts.join('\n'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;
  const keys = Object.keys(env);
  return new Function(...keys, `${js}\nreturn { ${names.join(', ')} };`)(...keys.map((k) => env[k]));
}
function fakeStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return { getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)), map };
}

const KEY = 'travelrate:history';
/** 2つのフックの「読む・書く」の本物の関数（フックのソースから取り出す） */
const HOOKS = [
  [
    'use-history.web.ts',
    (ls) => {
      const f = extractFns('./use-history.web.ts', ['loadAll', 'persistAll'], { localStorage: ls, STORAGE_KEY: KEY, stripHomeCurrency: HC.stripHomeCurrency, storedHistoryRowFromJson: R.storedHistoryRowFromJson });
      return { load: f.loadAll, persist: f.persistAll };
    },
  ],
  [
    'use-all-history.web.ts',
    (ls) => {
      const f = extractFns('./use-all-history.web.ts', ['loadAllHistory', 'persistHistory'], { localStorage: ls, HISTORY_KEY: KEY, stripHomeCurrency: HC.stripHomeCurrency, storedHistoryRowFromJson: R.storedHistoryRowFromJson });
      return { load: f.loadAllHistory, persist: f.persistHistory };
    },
  ],
];

const FETCHED = '2026-12-04T01:00:00.000Z';
const PROV_KEYS = ['rate_source', 'rate_date', 'rate_provider', 'rate_fetched_at'];
const LOCAL_KEYS = ['created_utc_offset_min', 'created_time_zone'];
const AUTO = { source: 'auto', date: '2026-12-04', provider: 'frankfurter', fetchedAt: FETCHED };
const MANUAL = { source: 'manual', date: null, provider: null, fetchedAt: null };

const rowJson = (over = {}) => ({
  id: 1, currency: 'USD', foreign_amount: 10, jpy_amount: 1500, rate_used: 150, trip_id: 1, is_purchased: 0, purchased_at: null, updated_at: null,
  created_at: '2026-12-05 15:00:00', memo: null, image_uri: null, entry_date: null, category: null,
  rate_source: 'auto', rate_date: '2026-12-04', rate_provider: 'frankfurter', rate_fetched_at: FETCHED,
  created_utc_offset_min: 540, created_time_zone: 'Asia/Tokyo', ...over,
});

/** 保存の形のいろいろ（localStorage に入っている JSON）：東京の旅先で保存・ホノルルで名前が読めなかった・出所なし（NULL）・欄の無い旧い行・範囲外と知らない値 */
const STORED = [
  rowJson({ id: 1 }),
  rowJson({ id: 2, created_at: '2026-12-06 03:30:00', rate_source: 'manual', rate_date: null, rate_provider: null, rate_fetched_at: null, created_utc_offset_min: -600, created_time_zone: null }),
  rowJson({ id: 3, rate_source: null, rate_date: null, rate_provider: null, rate_fetched_at: null, created_utc_offset_min: null, created_time_zone: null }),
  { id: 4, currency: 'USD', foreign_amount: 1, jpy_amount: 150, rate_used: 150, trip_id: 1, created_at: '2026-12-01 00:00:00', purchase_date: '2026-12-02 09:00:00' },
  rowJson({ id: 5, rate_source: 'future-kind', rate_provider: 'new-provider', created_utc_offset_min: 99999, created_time_zone: '??' }),
];
/** 行ごとの、読み込んだ後の2欄の期待値（そのまま写す。欄が無い行は null） */
const WANT_LOCAL = [[540, 'Asia/Tokyo'], [-600, null], [null, null], [null, null], [99999, '??']];

/** 端末の時刻帯を一時的に替える（`process.env.TZ` は実行中に替えられる。node:test はファイルごとに別プロセス） */
async function withTz(zone, fn) {
  const before = process.env.TZ;
  process.env.TZ = zone;
  try {
    return await fn();
  } finally {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  }
}

/* ───────────── W-1 読み込み ───────────── */

test('W-1 読み込み（storedHistoryRowFromJson）：2欄と出所の4欄を写す（そのまま）・欄が無い旧い行は null・旧い欄名 purchase_date も読む', () => {
  const rows = STORED.map((r) => R.storedHistoryRowFromJson(r));
  for (const [i, [off, zone]] of WANT_LOCAL.entries()) {
    equal(rows[i].created_utc_offset_min, off, `id=${STORED[i].id} 時差`);
    equal(rows[i].created_time_zone, zone, `id=${STORED[i].id} 名前`);
  }
  for (const [i, r] of STORED.entries()) for (const k of PROV_KEYS) equal(rows[i][k], r[k] ?? null, `id=${r.id} ${k}`);
  equal(rows[3].purchased_at, '2026-12-02 09:00:00', '旧い欄名 purchase_date');
  // どの行も、キーが全部ある（書き戻しで欄が消えない）
  for (const r of rows) for (const k of [...PROV_KEYS, ...LOCAL_KEYS]) ok(k in r, `${r.id}: ${k}`);
  // 値は検査しない（範囲外の時差・知らない出所もそのまま写す。読む側が検査する）
  equal(rows[4].created_utc_offset_min, 99999);
  equal(rows[4].rate_source, 'future-kind');
  // 空のオブジェクト・欠けた欄：今までの既定値（形は壊れても落ちない）
  deepEqual(R.storedHistoryRowFromJson({}), {
    id: 0, currency: 'USD', foreign_amount: 0, jpy_amount: 0, rate_used: 0, trip_id: null, is_purchased: 0, purchased_at: null, updated_at: null, created_at: '', memo: null,
    image_uri: null, entry_date: null, category: null, rate_source: null, rate_date: null, rate_provider: null, rate_fetched_at: null, created_utc_offset_min: null, created_time_zone: null,
  });
});

/* ───────────── W-2 読み込み → 切り替え → 書き戻し → 読み込み ───────────── */

for (const [name, make] of HOOKS) {
  test(`W-2 ${name}：読み込み → 購入の切り替え → 書き戻し → 読み込みで、2欄と出所の4欄が全行で同じ。NULL の行は NULL のまま（端末の時刻帯で補わない）`, async () => {
    await withTz('America/New_York', async () => {
      const ls = fakeStorage({ [KEY]: JSON.stringify(STORED) });
      const h = make(ls);
      const loaded = h.load();
      for (const [i, [off, zone]] of WANT_LOCAL.entries()) {
        equal(loaded[i].created_utc_offset_min, off, `読み込み id=${loaded[i].id}`);
        equal(loaded[i].created_time_zone, zone);
      }

      // 全行を順に「購入」にして書き戻す（出所なしの行・旧い行も）。2欄と出所の4欄は変わらない
      const now = '2026-12-06 01:02:03';
      let current = loaded;
      for (const target of loaded) {
        h.persist(R.togglePurchasedRows(h.load(), target.id, 0, now));
        current = h.load();
        const after = current.find((r) => r.id === target.id);
        equal(after.is_purchased, 1);
        equal(after.purchased_at, now);
        for (const k of [...LOCAL_KEYS, ...PROV_KEYS]) equal(after[k], target[k], `id=${target.id} ${k}`);
      }
      // 全部を購入にした後も、全行の2欄・出所の4欄・金額・日付は最初と同じ（購入と更新日時の欄だけが違う）
      for (const [i, r] of current.entries()) {
        for (const k of [...LOCAL_KEYS, ...PROV_KEYS, 'created_at', 'foreign_amount', 'jpy_amount', 'rate_used', 'currency', 'trip_id', 'entry_date']) equal(r[k], loaded[i][k], `id=${r.id} ${k}`);
        equal(r.updated_at, now);
      }
      // 元に戻す（購入を外す）：購入の欄だけが戻る
      h.persist(R.togglePurchasedRows(h.load(), 3, 1, '2026-12-06 02:00:00'));
      const undone = h.load().find((r) => r.id === 3);
      equal(undone.is_purchased, 0);
      equal(undone.purchased_at, null);
      equal(undone.created_utc_offset_min, null, '出所なしの行は NULL のまま（ニューヨークの端末の時差で補わない）');
      equal(undone.created_time_zone, null);

      // 保存した JSON に2欄が残っている（NULL の行も null で）
      const stored = JSON.parse(ls.getItem(KEY));
      equal(stored.length, STORED.length);
      for (const [i, [off, zone]] of WANT_LOCAL.entries()) {
        const s = stored.find((r) => r.id === STORED[i].id);
        ok('created_utc_offset_min' in s && 'created_time_zone' in s, `id=${s.id}: 2欄の書き戻し`);
        equal(s.created_utc_offset_min, off);
        equal(s.created_time_zone, zone);
      }
      // 読み込み → 書き戻しをもう1周しても同じ
      const once = h.load();
      h.persist(once);
      deepEqual(h.load(), once);
    });
  });
}

test('W-2 保存 → 読み込み → 購入の切り替え → 読み込み：保存した行（出所あり・出所なし）の2欄が、切り替えの前後で同じ。東京で保存した後にホノルルの端末で切り替えても時差は +540 のまま', async () => {
  const at = new Date(Date.UTC(2026, 11, 5, 15, 0, 0));
  const withProv = await withTz('Asia/Tokyo', () => R.buildWebHistoryRow({ id: 11, currency: 'USD', foreignAmount: 10, jpyAmount: 1500, rateUsed: 150, tripId: 1, isPurchased: false, provenance: AUTO }, at, () => 'Asia/Tokyo'));
  const noProv = await withTz('Asia/Tokyo', () => R.buildWebHistoryRow({ id: 12, currency: 'USD', foreignAmount: 1, jpyAmount: 150, rateUsed: 150, tripId: 1, isPurchased: false }, at, () => 'Asia/Tokyo'));
  for (const [name, make] of HOOKS) {
    const ls = fakeStorage({});
    const h = make(ls);
    h.persist([noProv, withProv]); // 先頭が新しい（addEntry は先頭に足す）
    const first = h.load();
    deepEqual(first, [noProv, withProv], '書いて読んだ行が同じ（全欄）');
    await withTz('Pacific/Honolulu', async () => {
      // 帰国後・端末の時刻帯が変わった後に切り替える
      h.persist(R.togglePurchasedRows(h.load(), 11, 0, '2026-12-07 00:00:00'));
      h.persist(R.togglePurchasedRows(h.load(), 12, 0, '2026-12-07 00:00:00'));
    });
    const after = h.load();
    const a = after.find((r) => r.id === 11);
    const b = after.find((r) => r.id === 12);
    equal(a.created_utc_offset_min, 540, `${name}: 保存時の時差のまま`);
    equal(a.created_time_zone, 'Asia/Tokyo');
    equal(a.created_at, withProv.created_at);
    equal(b.created_utc_offset_min, null, `${name}: 出所なしの行は NULL のまま`);
    equal(b.created_time_zone, null);
  }
});

/* ───────────── W-3 保存の組み立て ───────────── */

const NEW = { id: 7, currency: 'USD', foreignAmount: 12.5, jpyAmount: 1876.5, rateUsed: 150.12, tripId: 3 };

test('W-3 保存の組み立て（buildWebHistoryRow）：created_at・updated_at・purchased_at・時差・名前が引数の1つの Date から（東京・ホノルル・ネパール）。時差は保存した瞬間の値', async () => {
  const at = new Date(Date.UTC(2026, 11, 5, 15, 0, 0));
  for (const [zone, min] of [['Asia/Tokyo', 540], ['Pacific/Honolulu', -600], ['Asia/Kathmandu', 345], ['UTC', 0]]) {
    await withTz(zone, async () => {
      const row = R.buildWebHistoryRow({ ...NEW, isPurchased: true, memo: 'm', imageUri: 'file:///p.jpg', category: 'food', provenance: AUTO }, at, () => zone);
      equal(row.created_at, '2026-12-05 15:00:00', zone);
      equal(row.updated_at, row.created_at);
      equal(row.purchased_at, row.created_at, '購入した記録は purchased_at も同じ瞬間');
      equal(row.created_utc_offset_min, min, zone);
      ok(Object.is(row.created_utc_offset_min, min), `${zone}: UTC の -0 を 0 にする`);
      equal(row.created_time_zone, zone);
      deepEqual([row.rate_source, row.rate_date, row.rate_provider, row.rate_fetched_at], ['auto', '2026-12-04', 'frankfurter', FETCHED]);
      deepEqual([row.id, row.currency, row.foreign_amount, row.jpy_amount, row.rate_used, row.trip_id, row.is_purchased, row.memo, row.image_uri, row.category, row.entry_date], [7, 'USD', 12.5, 1876.5, 150.12, 3, 1, 'm', 'file:///p.jpg', 'food', null]);
    });
  }
  // 候補（購入していない）は purchased_at が NULL・時差と名前は入る
  await withTz('Asia/Tokyo', () => {
    const row = R.buildWebHistoryRow({ ...NEW, isPurchased: false, provenance: MANUAL }, at, () => 'Asia/Tokyo');
    equal(row.is_purchased, 0);
    equal(row.purchased_at, null);
    equal(row.created_utc_offset_min, 540);
    equal(row.created_time_zone, 'Asia/Tokyo');
  });
});

test('W-3 保存の組み立て：現在の時計ではなく引数の Date の瞬間を使う（過去の瞬間・夏時間の切り替えの前後でも created_at と時差の組が同じ瞬間）', async () => {
  await withTz('America/New_York', () => {
    // 2026-03-08 07:00:00Z にニューヨークは標準時（−300）から夏時間（−240）へ
    const before = R.buildWebHistoryRow({ ...NEW, provenance: MANUAL }, new Date(Date.UTC(2026, 2, 8, 6, 59, 59, 999)), () => 'America/New_York');
    equal(before.created_at, '2026-03-08 06:59:59');
    equal(before.created_utc_offset_min, -300);
    const after = R.buildWebHistoryRow({ ...NEW, provenance: MANUAL }, new Date(Date.UTC(2026, 2, 8, 7, 0, 0, 1)), () => 'America/New_York');
    equal(after.created_at, '2026-03-08 07:00:00');
    equal(after.created_utc_offset_min, -240);
  });
});

test('W-3 出所なしの保存は現地の情報も NULL（出所の4欄も NULL）・今の規則で表示。名前が読めない・例外でも保存でき、時差は残る（`UTC` を補わない）', async () => {
  const at = new Date(Date.UTC(2026, 11, 5, 15, 0, 0));
  await withTz('Asia/Tokyo', () => {
    const noProv = R.buildWebHistoryRow({ ...NEW, isPurchased: true }, at, () => 'Asia/Tokyo');
    for (const k of [...PROV_KEYS, ...LOCAL_KEYS]) equal(noProv[k], null, k);
    equal(noProv.created_at, '2026-12-05 15:00:00');
    equal(noProv.purchased_at, noProv.created_at);
    // 名前だけが読めない：時差は残り、名前は null
    for (const reader of [() => undefined, () => null, () => '', () => 'not a zone!', () => 42, () => { throw new Error('no Intl'); }]) {
      const row = R.buildWebHistoryRow({ ...NEW, provenance: MANUAL }, at, reader);
      equal(row.created_utc_offset_min, 540);
      equal(row.created_time_zone, null, '`UTC` を補わない');
    }
  });
});

test('W-3 出所の検査：形が正しくなければ何も返さずに投げる（呼び手は書く前に呼ぶ）。時差が範囲外・小数の瞬間は時差だけ NULL で行は作る。行のキーは決まった20個', async () => {
  const at = new Date(Date.UTC(2026, 11, 5, 15, 0, 0));
  throws(() => R.buildWebHistoryRow({ ...NEW, provenance: { source: 'auto', date: null, provider: null, fetchedAt: null } }, at, () => 'Asia/Tokyo'), /rate date is invalid/);
  throws(() => R.buildWebHistoryRow({ ...NEW, rateUsed: 0, provenance: AUTO }, at, () => 'Asia/Tokyo'), /positive rate/);
  throws(() => R.buildWebHistoryRow({ ...NEW, provenance: { source: 'weird' } }, at, () => 'Asia/Tokyo'), /unknown/);
  for (const bad of [721, -841, 1.5, NaN, Infinity]) {
    const d = new Date(at);
    d.getTimezoneOffset = () => bad; // getTimezoneOffset は西が正：範囲外・小数・NaN
    const row = R.buildWebHistoryRow({ ...NEW, provenance: MANUAL }, d, () => 'Asia/Tokyo');
    equal(row.created_utc_offset_min, null, `getTimezoneOffset=${bad}`);
    equal(row.created_time_zone, 'Asia/Tokyo');
    equal(row.created_at, '2026-12-05 15:00:00');
  }
  const row = R.buildWebHistoryRow({ ...NEW, provenance: MANUAL }, at, () => 'Asia/Tokyo');
  deepEqual(Object.keys(row).sort(), [
    'category', 'created_at', 'created_time_zone', 'created_utc_offset_min', 'currency', 'entry_date', 'foreign_amount', 'id', 'image_uri', 'is_purchased', 'jpy_amount', 'memo',
    'purchased_at', 'rate_date', 'rate_fetched_at', 'rate_provider', 'rate_source', 'rate_used', 'trip_id', 'updated_at',
  ]);
});

/* ───────────── W-4 書き換え ───────────── */

test('W-4 購入の切り替え・記録日の変更：対象の行のほかの欄（時差・名前・出所を含む）を変えない・対象でない行と存在しない id は変えない・入力を書き換えない', () => {
  const rows = STORED.map((r) => Object.freeze(R.storedHistoryRowFromJson(r)));
  const frozen = Object.freeze([...rows]);
  const snapshot = JSON.stringify(frozen);
  const now = '2026-12-06 09:00:00';

  for (const target of rows) {
    const toggled = R.togglePurchasedRows(frozen, target.id, 0, now);
    equal(toggled.length, rows.length);
    for (const [i, r] of toggled.entries()) {
      if (rows[i].id !== target.id) {
        equal(r, rows[i], '対象でない行は同じ物');
        continue;
      }
      deepEqual({ ...r, is_purchased: target.is_purchased, purchased_at: target.purchased_at, updated_at: target.updated_at }, { ...target }, `id=${target.id}: 購入と更新日時のほかは同じ`);
      equal(r.is_purchased, 1);
      equal(r.purchased_at, now);
      equal(r.updated_at, now);
    }
    // 購入を外す
    const undone = R.togglePurchasedRows(toggled, target.id, 1, now).find((r) => r.id === target.id);
    equal(undone.is_purchased, 0);
    equal(undone.purchased_at, null);

    const dated = R.entryDateRows(frozen, target.id, '2026-12-01', now);
    for (const [i, r] of dated.entries()) {
      if (rows[i].id !== target.id) {
        equal(r, rows[i]);
        continue;
      }
      deepEqual({ ...r, entry_date: target.entry_date, updated_at: target.updated_at }, { ...target }, `id=${target.id}: 記録日と更新日時のほかは同じ（時差・名前を書き換えない）`);
      equal(r.entry_date, '2026-12-01');
      equal(r.updated_at, now);
      equal(r.created_utc_offset_min, target.created_utc_offset_min);
      equal(r.created_time_zone, target.created_time_zone);
      equal(r.created_at, target.created_at);
    }
    // 記録日を消す（null）
    equal(R.entryDateRows(dated, target.id, null, now).find((r) => r.id === target.id).entry_date, null);
  }
  // 存在しない id：全行が同じ物
  const none = R.togglePurchasedRows(frozen, 999, 0, now);
  none.forEach((r, i) => equal(r, rows[i]));
  R.entryDateRows(frozen, 999, '2026-12-01', now).forEach((r, i) => equal(r, rows[i]));
  equal(JSON.stringify(frozen), snapshot, '入力を書き換えない');
});

/* ───────────── W-5 静的 ───────────── */

test('W-5 静的：2つのフックは共有の関数を呼ぶだけ（2欄の写しをフックに持たない）・addEntry は書く前に行を組み立てる・共有の部分は react-native・expo・localStorage・非同期を持たない', () => {
  const web = strip(read('./use-history.web.ts'));
  const all = strip(read('./use-all-history.web.ts'));
  const core = strip(read('./use-history-web-rows-core.ts'));
  for (const [name, src] of [['use-history.web.ts', web], ['use-all-history.web.ts', all]]) {
    ok(src.includes('storedHistoryRowFromJson(r)'), `${name}: 読み込みは共有の関数`);
    ok(!/created_utc_offset_min|created_time_zone/.test(src), `${name}: 2欄の写しをフックに持たない（共有の関数だけ）`);
    ok(!/captureSaveTime\(|provenanceColumns\(/.test(src), `${name}: 保存の組み立てをフックに持たない`);
  }
  // 配線：addEntry は1つの Date と端末の時刻帯の名前の読み取りを渡し、書く（persistAll）の前に組み立てる（検査が先）
  equal((web.match(/buildWebHistoryRow\(/g) ?? []).length, 1);
  ok(/buildWebHistoryRow\(\s*\{[^}]*\},\s*new Date\(\),\s*readDeviceTimeZoneName,?\s*\)/.test(web), 'addEntry：1つの new Date() と readDeviceTimeZoneName を渡す');
  ok(web.indexOf('buildWebHistoryRow(') < web.indexOf('persistAll([entry, ...loadAll()])'), '組み立て（出所の検査）は書く前');
  ok(web.includes('persistAll(togglePurchasedRows(loadAll(), id, currentValue, now));'));
  ok(web.includes('persistAll(entryDateRows(loadAll(), id, entryDate, now));'));
  ok(all.includes('persistHistory(togglePurchasedRows(loadAllHistory(), id, currentValue, now));'));
  // 共有の部分：値の import は同じ層の純粋な2つだけ・DB・画面・保存先・非同期を持たない
  const raw = read('./use-history-web-rows-core.ts');
  const imports = [...raw.matchAll(/^import (?!type).* from '([^']+)'/gm)].map((m) => m[1]);
  deepEqual(imports, ['@/db/queries/history-local-time-core', '@/db/queries/history-provenance-core']);
  ok(!/react-native|from 'expo|localStorage|AsyncStorage|from 'react'/.test(core), 'react-native・expo・保存先を持たない');
  ok(!/\basync\b|\bawait\b/.test(core), '同期（保存の途中に await を作らない）');
  equal((core.match(/captureSaveTime\(/g) ?? []).length, 1, '1つの Date から作る箇所は1つ');
  ok(core.includes('const saved = captureSaveTime(at, readZone);') && core.includes('const now = saved.createdAt;'));
  ok(core.includes('created_utc_offset_min: cols === null ? null : saved.utcOffsetMin,') && core.includes('created_time_zone: cols === null ? null : saved.timeZone,'));
  ok(!/new Date\(/.test(core), '共有の部分は現在の時計を読まない（Date は引数）');
});
