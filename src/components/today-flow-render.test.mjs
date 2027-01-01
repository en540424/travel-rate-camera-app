/**
 * 旅のしおりの「今日の流れ」の描画（`components/proplus/today-flow.tsx`）。部品は本物で、端末の部品と見た目の値だけを偽物にする。
 */
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

import { h, load, render } from '../../tools/test-helpers/mini-render.mjs';

register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const { featureColor } = await import('../theme/tokens.ts');
const flowCore = await import('../lib/proplus/screen-flow-core.ts');

const textOf = (node) => (node == null || typeof node === 'boolean' ? '' : Array.isArray(node) ? node.map(textOf).join('') : typeof node === 'object' ? textOf(node.props?.children) : String(node));

async function mount(flow) {
  const pushes = [];
  const pressables = [];
  const texts = [];
  const names = (prefix) => new Proxy({}, { get: (_, key) => `${prefix}.${String(key)}` });
  const button = (kind) => ({ title, onPress }) => { pressables.push({ name: title, onPress, kind }); return h('button', null, title, '\n'); };
  const { TodayFlowSection } = load('components/proplus/today-flow.tsx', {
    'expo-router': { router: { push: (x) => pushes.push(x) } },
    'react-native': {
      View: ({ children, accessible, accessibilityLabel }) => h('view', null, accessible ? `(読む:${accessibilityLabel ?? ''})` : '', children),
      Pressable: ({ children, onPress, accessibilityLabel, accessibilityRole, style }) => {
        pressables.push({ name: accessibilityLabel ?? textOf(children), onPress, role: accessibilityRole, style: [style].flat() });
        return h('btn', null, typeof children === 'function' ? children({ pressed: false }) : children);
      },
      StyleSheet: { create: (o) => o },
    },
    '@/components/themed-text': { ThemedText: ({ children, style }) => { texts.push({ text: textOf(children), style: Object.assign({}, ...[style].flat().filter(Boolean)) }); return h('text', null, children, '\n'); } },
    '@/components/ui/PrimaryButton': { PrimaryButton: button('primary') },
    '@/components/ui/SecondaryButton': { SecondaryButton: button('secondary') },
    '@/lib/proplus/screen-flow-core': flowCore,
    '@/theme/tokens': { color: names('color'), radius: names('radius'), spacing: names('spacing'), featureColor },
    '@/components/domain/ColorIcon': { ColorIcon: () => null },
    '@/components/domain/feature-icons': load('components/domain/feature-icons.ts'),
  });
  const app = await render(h(TodayFlowSection, { flow }));
  return {
    pushes, pressables, texts, text: () => app.text(),
    styleOf: (text) => texts.find((x) => x.text === text)?.style,
    tap: async (name) => { const p = pressables.find((x) => x.name === name); assert.ok(p, `押せる物が無い：${name}`); await app.act(p.onPress); },
  };
}

const to = (id) => ({ pathname: '/proplus/schedule', params: { date: '2026-12-08', event: id } });
const event = (id, state, sub = []) => ({ kind: 'event', id, state, time: `時${id}`, title: `題${id}`, sub, a11y: `読${id}`, href: to(id) });
const FLOW = {
  heading: '今日 12月8日（火）',
  byDay: { label: '日ごとに見る', a11y: null, href: { pathname: '/proplus/schedule', params: { date: '2026-12-08', tripId: '7' } } },
  rows: [
    { kind: 'continuing', id: 'c', time: '15:00まで', title: '題c', sub: '宿', a11y: '読c', href: to('c') },
    event('d', 'done', ['済み']),
    { kind: 'gap', key: 'd-n', text: '空き（2時間）' },
    { kind: 'nowLine', text: '今 13:20' },
    event('n', 'next'),
    event('l', 'later'),
    { kind: 'reminder', id: 'r', time: '20:00', title: '題r', sub: 'リマインダー', done: false, a11y: '読r', href: { pathname: '/proplus/reminders', params: { tripId: '7' } } },
  ],
  empty: null,
  remindersFailed: null,
  add: { label: '予定を足す', a11y: null, href: { pathname: '/proplus/event-edit', params: { tripId: '7', date: '2026-12-08' } } },
  paste: { label: '貼り付けて追加', a11y: null, href: { pathname: '/proplus/import', params: { tripId: '7' } } },
};

test('行は 1 つの押す物（読み上げの名前つき）・線と空きは読める文で押せない・押すと行き先へ', async () => {
  const s = await mount(FLOW);
  assert.deepEqual(s.pressables.map((p) => p.name), ['日ごとに見る ›', '読c', '読d', '読n', '読l', '読r', '予定を足す', '貼り付けて追加']);
  assert.ok(s.pressables.slice(0, 6).every((p) => p.role === 'button'));
  assert.ok(s.text().includes('(読む:今 13:20)') && s.text().includes('(読む:)|空き（2時間）'), s.text());
  for (const name of ['日ごとに見る ›', '読d', '読r', '予定を足す', '貼り付けて追加']) await s.tap(name);
  assert.deepEqual(s.pushes, [FLOW.byDay.href, to('d'), FLOW.rows.at(-1).href, FLOW.add.href, FLOW.paste.href]);
  assert.deepEqual(s.pressables.slice(-2).map((p) => p.kind), ['primary', 'secondary']);
});

test('見た目：済みは打ち消し線と薄い色・次は背景・これからの時刻は濃いティール。色は tokens の名前', async () => {
  const s = await mount(FLOW);
  assert.equal(s.styleOf('題d').textDecorationLine, 'line-through');
  assert.equal(s.styleOf('時d').color, 'color.body');
  assert.equal(s.styleOf('題n').textDecorationLine, undefined);
  assert.equal(s.styleOf('時n').color, 'color.primaryDark');
  assert.deepEqual([s.styleOf('題l').fontSize, s.styleOf('題l').fontWeight], [15, '700']);
  // 時刻の列は固定の幅にしない（12 時間の書式・長い言語が切れない）
  assert.equal(s.styleOf('時n').width, undefined);
  assert.equal(s.styleOf('今 13:20').color, 'color.danger');
  assert.equal(s.styleOf(FLOW.heading).color, featureColor.schedule.onSoft);
  const rowStyle = (name) => Object.assign({}, ...s.pressables.find((p) => p.name === name).style.flatMap((x) => (typeof x === 'function' ? [x({ pressed: false })].flat() : [x])).filter(Boolean));
  assert.equal(rowStyle('読n').backgroundColor, 'color.primarySoft2');
  assert.equal(rowStyle('読l').backgroundColor, undefined);
});

test('予定 0 件の日は文と 2 つのボタン。リマインダーが読めない時は 1 行', async () => {
  const s = await mount({ ...FLOW, rows: [], empty: '今日の予定はありません', remindersFailed: 'リマインダーを読めませんでした' });
  assert.ok(s.text().includes('今日の予定はありません') && s.text().includes('リマインダーを読めませんでした'), s.text());
  assert.deepEqual(s.pressables.map((p) => p.name), ['日ごとに見る ›', '予定を足す', '貼り付けて追加']);
});
