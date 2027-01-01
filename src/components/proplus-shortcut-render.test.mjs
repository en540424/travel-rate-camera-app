/**
 * カレンダー・履歴の Pro+ のカードのボタン：題が 1 行に入らない時は省略せず、縦に並べる（本物の `useStackWhenWrapped`・`ThemedText`）。
 * 実際の折り返しは端末で決まるので、ここでは「2 行分の高さの知らせ」を渡す。高さは、部品が実際に持つ字の大きさと行の高さから出す。
 */
import { equal, ok } from 'node:assert/strict';
import { test } from 'node:test';

import { h, load, render } from '../../tools/test-helpers/mini-render.mjs';

async function card({ fontScale = 1 } = {}) {
  const texts = new Map();
  const rows = [];
  const buttons = new Map();
  const rn = {
    Pressable: ({ children, style }) => {
      const flat = Object.assign({}, ...[typeof style === 'function' ? style({ pressed: false }) : style].flat(9).filter(Boolean));
      const label = [children].flat()[0].props.children;
      buttons.set(label, flat);
      return h('p', null, children);
    },
    Text: (props) => {
      texts.set(props.children, { ...props, style: Object.assign({}, ...[props.style].flat(9).filter(Boolean)) });
      return h('t', null, props.children);
    },
    View: ({ children, style }) => {
      rows.push(Object.assign({}, ...[style].flat(9).filter(Boolean)));
      return h('v', null, children);
    },
    StyleSheet: { create: (x) => x },
    Platform: { OS: 'ios', select: (o) => o.ios ?? o.default },
    useWindowDimensions: () => ({ width: 320, height: 568, fontScale }),
  };
  const theme = load('theme/tokens.ts', { 'react-native': rn });
  const { ThemedText } = load('components/themed-text.tsx', { 'react-native': rn, '@/constants/theme': { Fonts: {} }, '@/hooks/use-theme': { useTheme: () => ({}) } });
  const { ProPlusShortcut } = load('components/proplus/proplus-shortcut.tsx', {
    'expo-router': { router: {} },
    'react-native': rn,
    '@/components/domain/ColorIcon': {},
    '@/components/domain/feature-icons': {},
    '@/components/themed-text': { ThemedText },
    '@/hooks/use-proplus': {},
    '@/hooks/use-stack-when-wrapped': load('hooks/use-stack-when-wrapped.ts', { 'react-native': rn, '@/theme/tokens': theme }),
    '@/i18n': {},
    '@/lib/proplus/places-core': {},
    '@/theme/tokens': theme,
  });
  const view = await render(h(ProPlusShortcut, { title: 't', body: 'b', actions: [{ label: 'Aggiungi un impegno', onPress() {} }, { label: 'Programma', onPress() {}, primary: true }] }));
  return {
    view,
    text: (label) => texts.get(label),
    button: (label) => buttons.get(label),
    /** ボタンの並び（いちばん新しい描画） */
    row: () => rows.filter((s) => s.gap === 8 && s.alignItems !== 'center').at(-1),
    layout: (label, lines) => view.act(async () => {
      const { style, onLayout } = texts.get(label);
      ok(onLayout, '高さの知らせを受けていない');
      onLayout({ nativeEvent: { layout: { height: style.lineHeight * fontScale * lines } } });
    }),
  };
}

for (const fontScale of [1, 1.35]) {
  test(`文字の大きさ ${fontScale}：入る時は横並びのまま。どれかが 2 行になったら縦に並べ、字は省略しない`, async () => {
    const c = await card({ fontScale });
    for (const label of ['Aggiungi un impegno', 'Programma']) {
      equal(c.text(label).numberOfLines, undefined, `${label} を省略する`);
      equal(c.button(label).flex, 1);
    }
    await c.layout('Aggiungi un impegno', 1);
    await c.layout('Programma', 1);
    equal(c.row().flexDirection, 'row');
    equal(c.button('Programma').flex, 1);
    await c.layout('Aggiungi un impegno', 2);
    equal(c.row().flexDirection, 'column');
    for (const label of ['Aggiungi un impegno', 'Programma']) {
      equal(c.button(label).flex, undefined, `${label}：縦では flex を外す`);
      equal(c.button(label).minHeight, 40);
    }
    await c.view.unmount();
  });
}
