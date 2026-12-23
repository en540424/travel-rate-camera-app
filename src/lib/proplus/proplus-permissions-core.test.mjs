/**
 * Pro+ の権限の表（W-12。設計書 §6-2 の全セル・§6-3・INV-14・INV-24）。
 * 期待の表はこのテストの中に独立に書く（実装の表を import して比べない）。
 */
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

register('./ts-resolve-hook.mjs', import.meta.url);
const P = await import('./proplus-permissions-core.ts');
const { getProPlusAccess } = await import('./proplus-access-core.ts');
const Store = await import('./proplus-store-core.ts');

const ACCESS = ['hidden', 'upsell', 'read_only', 'full'];
const KINDS = ['place', 'event', 'note', 'packing', 'shopping', 'reminder', 'attachment', 'search', 'widget', 'watch', 'deleteAll', 'assistant'];

// §6-2 の表を「アクセス × データ」の4つの値の組で書く。[entry, view, edit, notify, deliver, delete]
const NONE = ['none', false, false, false, false, false];
const UP = ['upsell', false, false, false, false, false];
const f = (entry, view, edit, notify, deliver, del) => [entry, view, edit, notify, deliver, del];
const EXPECT = {
  hidden: Object.fromEntries(KINDS.map((k) => [k, NONE])),
  // AI への相談は、無料版・Pro に購入の案内も出さない（pp09 §3-7）
  upsell: { ...Object.fromEntries(KINDS.map((k) => [k, UP])), assistant: NONE },
  // 場所・予定・メモ・持ち物・買い物・添付：Pro+（full）は見る・作る・編集（チェック・足す・消す・カレンダー追加・記録として保存・前の旅行から写す を含む）
  full: {
    place: f('open', true, true, false, false, false),
    event: f('open', true, true, false, false, false),
    note: f('open', true, true, false, false, false),
    packing: f('open', true, true, false, false, false),
    shopping: f('open', true, true, false, false, false),
    reminder: f('open', true, true, true, false, false),    // 通知する
    attachment: f('open', true, true, false, false, false),
    search: f('open', true, false, false, false, false),    // 記録のメモ＋Pro+ の全データ（見る機能）
    widget: f('open', true, false, false, true, false),     // 中身を出す
    watch: f('open', true, false, false, true, false),      // 見る・チェックとその取り消し・完了とその取り消し
    deleteAll: f('open', true, false, false, false, true),  // PX-06
    assistant: f('open', true, false, false, false, false), // AI への相談（G7）。保存は元の種類の行が決める
  },
  // 失効後：見るだけ（チェックも不可・導線も出さない・通知しない・中身を出さない）。検索はできる。データの削除はできる
  read_only: {
    place: f('open', true, false, false, false, false),
    event: f('open', true, false, false, false, false),
    note: f('open', true, false, false, false, false),
    packing: f('open', true, false, false, false, false),
    shopping: f('open', true, false, false, false, false),
    reminder: f('open', true, false, false, false, false),
    attachment: f('open', true, false, false, false, false),
    search: f('open', true, false, false, false, false),
    widget: f('open', false, false, false, false, false),
    watch: f('open', false, false, false, false, false),
    deleteAll: f('open', true, false, false, false, true),
    assistant: NONE, // 閲覧のみには出さない
  },
};

test('§6-2 の全セル：アクセス4状態 × データの種類（48 セル）', () => {
  assert.deepEqual([...P.PROPLUS_DATA_KINDS].sort(), [...KINDS].sort());
  let cells = 0;
  for (const a of ACCESS) {
    for (const k of KINDS) {
      const c = P.proPlusCapability(a, k);
      assert.deepEqual([c.entry, c.view, c.edit, c.notify, c.deliver, c.delete], EXPECT[a][k], `${a} × ${k}`);
      cells++;
    }
  }
  assert.equal(cells, 48);
});

test('失効後（read_only）と full の差：書ける・通知・中身を出すは full だけ', () => {
  for (const k of KINDS) {
    const ro = P.proPlusCapability('read_only', k);
    assert.equal(ro.edit, false, k);
    assert.equal(ro.notify, false, k);
    assert.equal(ro.deliver, false, k);
  }
  assert.equal(P.proPlusCapability('full', 'reminder').notify, true);
  assert.equal(P.proPlusCapability('read_only', 'reminder').notify, false);
  assert.equal(P.proPlusCapability('read_only', 'search').view, true, '見るだけの機能なので検索はできる');
  assert.equal(P.proPlusCapability('read_only', 'deleteAll').delete, true, '自分のデータを消せる');
});

const LOADS = [
  { status: 'loading' }, { status: 'ok' }, { status: 'empty' },
  { status: 'blocked', reason: 'invalid' }, { status: 'blocked', reason: 'read_error' }, { status: 'blocked', reason: 'newer_version' },
];
const label = (l) => `${l.status}${l.reason ? `:${l.reason}` : ''}`;

test('INV-24・§6-3：書き込み（apply）が通るのは full × (ok・empty) だけ（4 × 6 の全組）', () => {
  for (const a of ACCESS) {
    for (const l of LOADS) {
      const expected = a === 'full' && (l.status === 'ok' || l.status === 'empty');
      assert.equal(P.canApplyProPlusOp(a, l), expected, `${a} × ${label(l)}`);
    }
  }
});

test('§6-3 の 5・PX-06：full・read_only で、ok・empty か blocked の invalid・read_error の時だけ。newer_version と読み込み中はできない（全組）', () => {
  for (const a of ACCESS) {
    for (const l of LOADS) {
      const loadOk = l.status === 'ok' || l.status === 'empty' || (l.status === 'blocked' && l.reason !== 'newer_version');
      const expected = (a === 'full' || a === 'read_only') && loadOk;
      assert.equal(P.canDeleteAllProPlusData(a, l), expected, `${a} × ${label(l)}`);
    }
  }
});

test('INV-14・§6-3 の 4：blocked の時は「データあり」とみなす（プラン × データの有無 × 読み込みの状態の全組）', () => {
  for (const flagEnabled of [false, true]) {
    for (const hasProPlus of [false, true]) {
      for (const hasData of [false, true]) {
        for (const l of LOADS) {
          const got = P.resolveProPlusAccess({ flagEnabled, hasProPlus, hasData, loadStatus: l });
          const treatedAsData = hasData || l.status === 'blocked';
          const expected = !flagEnabled ? 'hidden' : hasProPlus ? 'full' : treatedAsData ? 'read_only' : 'upsell';
          assert.equal(got, expected, `flag=${flagEnabled} proPlus=${hasProPlus} data=${hasData} ${label(l)}`);
        }
      }
    }
  }
  // 失効した人（Pro+ でない）で読み込みが blocked：upsell ではなく read_only（PX-06 の削除に届く）
  const a = P.resolveProPlusAccess({ flagEnabled: true, hasProPlus: false, hasData: false, loadStatus: { status: 'blocked', reason: 'invalid' } });
  assert.equal(a, 'read_only');
  assert.equal(P.canDeleteAllProPlusData(a, { status: 'blocked', reason: 'invalid' }), true);
  assert.equal(P.canDeleteAllProPlusData(a, { status: 'blocked', reason: 'newer_version' }), false);
  // 既存の判定は変えていない
  assert.equal(getProPlusAccess({ flagEnabled: true, hasProPlus: false, hasExistingData: false }), 'upsell');
});

test('INV-14：持ち物だけを持つ人が失効しても read_only（版 2 の hasAnyProPlusData を通す）', () => {
  const state = {
    version: 2, places: [], links: [], events: [], notes: [], reminders: [], attachments: [],
    listItems: [{ id: 'i', listKind: 'packing', tripId: 1, title: 't', deletedAt: null }],
  };
  const hasData = Store.hasAnyProPlusData(state);
  assert.equal(hasData, true);
  assert.equal(P.resolveProPlusAccess({ flagEnabled: true, hasProPlus: false, hasData, loadStatus: { status: 'ok' } }), 'read_only');
});

test('B-11：canDrainWatchOps（Watch の操作を取り込んで ops/ を消してよいか）は full × ok だけ true（4 × 6 の全組）。empty でも false（canApplyProPlusOp とは別）', () => {
  for (const a of ACCESS) {
    for (const l of LOADS) {
      assert.equal(P.canDrainWatchOps(a, l), a === 'full' && l.status === 'ok', `${a} × ${label(l)}`);
    }
  }
  assert.equal(P.canApplyProPlusOp('full', { status: 'empty' }), true, 'canApplyProPlusOp は変えない（empty でも書ける）');
  assert.equal(P.canDrainWatchOps('full', { status: 'empty' }), false);
});
