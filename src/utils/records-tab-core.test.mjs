/** UX-02 U5：記録タブの「前に出ている面」と「一覧へ戻す Stack の key」（純粋関数） */
import { deepEqual } from 'node:assert/strict';
import { test } from 'node:test';

import { RECORDS_FACES, RECORDS_ROUTE, recordsFront } from './records-tab-core.ts';

const KEY = 'records-1';
const tabs = (records) => ({ type: 'tab', index: 1, routes: [{ key: 'index-1', name: 'index' }, { key: KEY, name: RECORDS_ROUTE, ...(records ? { state: records } : {}) }] });
const stack = (names, key = 'stack-1') => ({ type: 'stack', key, index: names.length - 1, routes: names.map((name, i) => ({ key: `${name}-${i}`, name })) });
const faces = (front, state) => ({ type: 'tab', key: 'faces', index: RECORDS_FACES.indexOf(front), routes: RECORDS_FACES.map((name) => ({ key: name, name, ...(name === front && state ? { state } : {}) })) });
const history = { face: 'history', popKey: null };

test('まだ開いていない時は履歴', () => {
  deepEqual(RECORDS_FACES, ['history', 'calendar', 'analytics']);
  deepEqual(recordsFront(tabs(), KEY), history);
  deepEqual(recordsFront(undefined, KEY), history);
  deepEqual(recordsFront(tabs(faces('history')), 'other'), history);
});

test('アプリ丸ごとの state でも、記録の route を入れ子の中から探す', () => {
  const root = { type: 'stack', index: 0, routes: [{ key: 'root', name: '__root', state: { index: 0, routes: [{ key: 't', name: '(tabs)', state: tabs(faces('calendar', stack(['index', 'item-detail'], 'cal'))) }] } }] };
  deepEqual(recordsFront(root, KEY), { face: 'calendar', popKey: 'cal' });
});

test('面の一覧にいる時は、戻す Stack は無い', () => {
  for (const face of ['history', 'calendar']) deepEqual(recordsFront(tabs(faces(face, stack(['index']))), KEY), { face, popKey: null });
  deepEqual(recordsFront(tabs(faces('analytics')), KEY), { face: 'analytics', popKey: null });
});

test('詳細・編集を開いている時は、その面の Stack の key', () => {
  deepEqual(recordsFront(tabs(faces('calendar', stack(['index', 'item-detail'], 'cal'))), KEY), { face: 'calendar', popKey: 'cal' });
  deepEqual(recordsFront(tabs(faces('history', stack(['index', 'item-detail', 'item-edit'], 'his'))), KEY), { face: 'history', popKey: 'his' });
  // 詳細 1 枚だけ（直接の道で冷えた起動）は、戻る先が無い
  deepEqual(recordsFront(tabs(faces('history', stack(['item-detail']))), KEY), history);
});

test('壊れた state・知らない名前は、落ちずに履歴か key 無し', () => {
  deepEqual(recordsFront(tabs({ type: 'tab', index: 0, routes: [] }), KEY), history);
  deepEqual(recordsFront(tabs({ type: 'tab', index: 9, routes: [{ name: 'calendar' }] }), KEY), history);
  deepEqual(recordsFront(tabs({ type: 'tab', index: 0, routes: [{ name: 'unknown', state: stack(['index', 'x']) }] }), KEY), history);
  const noKey = { type: 'stack', index: 1, routes: [{ name: 'index' }, { name: 'item-detail' }] };
  deepEqual(recordsFront(tabs(faces('calendar', noKey)), KEY), { face: 'calendar', popKey: null });
  const notStack = { ...stack(['index', 'item-detail']), type: 'tab' };
  deepEqual(recordsFront(tabs(faces('calendar', notStack)), KEY), { face: 'calendar', popKey: null });
  // 起動の道から組んだ途中の state は index が無い（最後の route が前）
  deepEqual(recordsFront(tabs({ routes: [{ name: 'analytics' }] }), KEY), { face: 'analytics', popKey: null });
});
