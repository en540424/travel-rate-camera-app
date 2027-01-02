/**
 * 質問票 74（2026-12-25・えんさん「おすすめどおり」）の 1・2・3・5・6・8：画面の文。
 * 1（機種変更の案内）と 2（ヘルプの無料版と Pro の違い）は、Pro+ の入口が有効な Build だけ Pro+ を言う（公開版は今の文のまま）
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

import { h, host, load, render } from '../../tools/test-helpers/mini-render.mjs';

register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const { DICTIONARIES } = await import('../i18n/dict/index.ts');
const { createTranslator, APP_LANGUAGES } = await import('../i18n/i18n-core.ts');

const CLOSED = { SHOW_PRO: true, SHOW_PRO_PLUS: false, DEV_PRO_PLUS_PREVIEW: false, PRO_PLUS_QA: false };
const OPEN = [{ ...CLOSED, SHOW_PRO_PLUS: true }, { ...CLOSED, DEV_PRO_PLUS_PREVIEW: true }, { ...CLOSED, PRO_PLUS_QA: true }];

function stubs(flags, lang, presses) {
  const t = createTranslator(DICTIONARIES, lang);
  return {
    'react-native': {
      Alert: { alert: () => {} }, View: host('view'), ScrollView: host('scroll'), StyleSheet: { create: (s) => s },
      Pressable: ({ onPress, children }) => { presses.push(onPress); return h('pressable', null, typeof children === 'function' ? children({ pressed: false }) : children); },
    },
    '@/components/themed-text': { ThemedText: host('text') }, '@/components/ui/LineIcon': { LineIcon: () => null },
    '@/components/ui': { LineIcon: () => null, PrimaryButton: ({ title }) => h('button', null, title) },
    '@/config/feature-flags': flags,
    '@/config/limits': { FREE_LIMITS: { saves: 10, trips: 1 } },
    '@/i18n': { useT: () => t },
    '@/theme/tokens': { color: {}, radius: {}, shadow: {} },
    'expo-router': { router: {}, Redirect: () => null },
    '@/hooks/use-purchases': { usePurchases: () => ({ isRestoring: false, restore: async () => ({}) }) },
    '@/lib/plan-tier': { getPlanTier: () => 'free' },
  };
}

async function restoreText(flags, lang) {
  const screen = load('app/purchase-restore.tsx', stubs(flags, lang, [])).default;
  const r = await render(h(screen));
  const text = r.text();
  await r.unmount();
  return text.split('|');
}

/** 「無料版とProの違いは？」を開いた時の文 */
async function plansAnswer(flags, lang) {
  const presses = [];
  const screen = load('app/help.tsx', stubs(flags, lang, presses)).default;
  const r = await render(h(screen));
  const plans = presses[3];
  await r.act(() => plans());
  const text = r.text();
  await r.unmount();
  return text;
}

test('1 機種変更の案内：公開版（Pro+ の入口が閉じている）は今の文。入口が有効なら Pro・Pro+', async () => {
  for (const lang of APP_LANGUAGES) {
    const t = createTranslator(DICTIONARIES, lang);
    const closed = await restoreText(CLOSED, lang);
    ok(closed.includes(t('purchaseRestore.body')) && !closed.join().includes('Pro+'), lang);
    ok(t('purchaseRestore.bodyProPlus').includes('Pro+'), lang);
    for (const flags of OPEN) ok((await restoreText(flags, lang)).includes(t('purchaseRestore.bodyProPlus')), lang);
  }
  equal(createTranslator(DICTIONARIES, 'ja')('purchaseRestore.bodyProPlus'), '機種変更や再インストールの後でも、同じ Apple ID で購入した Pro・Pro+ を復元できます。');
});

test('2 ヘルプ「無料版とProの違いは？」：入口が有効な時だけ Pro+ の 1 文が足される', async () => {
  for (const lang of APP_LANGUAGES) {
    const t = createTranslator(DICTIONARIES, lang);
    const extra = t('help.faq.plans.proPlus');
    ok(extra.includes('Pro+'), lang);
    const base = t('help.faq.plans.a', { saves: 10, trips: 1 });
    const closed = await plansAnswer(CLOSED, lang);
    ok(closed.includes(base) && !closed.includes(extra), lang);
    for (const flags of OPEN) {
      const out = await plansAnswer(flags, lang);
      ok(out.includes(base) && out.includes(extra), lang);
    }
  }
});

test('3 設定の Pro+ のカード：「メモ」でなく「旅行メモ」（旅行メモの題と同じ語）', () => {
  for (const lang of APP_LANGUAGES) {
    const t = createTranslator(DICTIONARIES, lang);
    for (const key of ['currentPlan.proPlus.body', 'currentPlan.proPlus.bodyMonthly', 'currentPlan.proPlus.bodyAnnual']) {
      ok(t(key).toLowerCase().includes(t('proplus.notes.title').toLowerCase()), `${lang} ${key}`);
    }
  }
});

test('5 為替の「最新です」→「更新済みです」', () => {
  equal(createTranslator(DICTIONARIES, 'ja')('fx.state.fresh'), '更新済みです');
  equal(createTranslator(DICTIONARIES, 'en')('fx.state.fresh'), 'Updated');
});

const YEN_WORD = { ja: '円', en: 'yen', ko: '엔', 'zh-Hant': '日圓', 'zh-Hans': '日元', th: 'เยน', es: 'yen', fr: 'yen', de: 'Yen', pt: 'ien', id: 'yen', vi: 'yên', it: 'yen' };

test('6 使い方と「このアプリについて」：円と決めつけず「自分の通貨」', () => {
  for (const lang of APP_LANGUAGES) {
    const t = createTranslator(DICTIONARIES, lang);
    // pt の「ien」は別の語の中にも出る（bem・alguém 等）ので、語として見る
    const word = new RegExp(lang === 'pt' ? '\\bienes?\\b' : YEN_WORD[lang], 'i');
    for (const key of ['help.step2.title', 'help.step2.body', 'appInfo.tagline']) ok(!word.test(t(key)), `${lang} ${key}: ${t(key)}`);
  }
  const ja = createTranslator(DICTIONARIES, 'ja');
  deepEqual([ja('help.step2.title'), ja('help.step2.body'), ja('appInfo.tagline')], ['自分の通貨で確認', 'その場で自分の通貨に換算して表示します。', '撮って、自分の通貨で見て、賢く旅する。']);
});

const ON_DEVICE = { ja: '端末内', en: 'on-device', ko: '기기 내', 'zh-Hans': '设备', 'zh-Hant': '裝置', th: 'บนอุปกรณ์', es: 'dispositivo', fr: 'appareil', de: 'Gerät', pt: 'aparelho', id: 'perangkat', vi: 'thiết bị', it: 'dispositivo' };

test('8 AI 音声の「準備中」の文：音声入力を「端末内」と言い切らない（Apple のサーバーで処理される事がある）', () => {
  for (const lang of APP_LANGUAGES) {
    const text = createTranslator(DICTIONARIES, lang)('aiTranslate.voice.notReady');
    ok(!text.toLowerCase().includes(ON_DEVICE[lang].toLowerCase()), `${lang}: ${text}`);
  }
  equal(createTranslator(DICTIONARIES, 'ja')('aiTranslate.voice.notReady'), 'リアルタイム音声は提供開始の準備中です。翻訳タブの音声入力（無料）をお使いください。');
});
