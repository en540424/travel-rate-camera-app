/**
 * Pro+ の購入画面の判定（2026-11-25）。StoreKit・RevenueCat の実通信は無く、判定の組み合わせだけを固定する。
 *
 * 1. 商品の取得状態：購入できない環境・読み込み中・取得失敗・未登録（準備中）・購入可を分け、未登録・失敗では押せない
 * 2. 購入ボタン：新規・アップグレード（即時）・期間の変更（次回の更新日）・契約中・下位への変更・契約不明
 * 3. 購入の結果：`resolveTierPurchaseOutcome`（目標＝pro_plus）と組み合わせ、Pro+ が付かなければ完了と見せない。
 *    期間の変更の success を「Pro+ が有効になりました」と見せない
 * 4. 復元：Pro+ だけを「Pro+ を復元」とし、Pro だけの復元は Pro+ と見せない
 * 5. 無料体験の文言は StoreKit の introPrice があった時だけ。使えない機能を「利用可」にしない
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

import { classifyPlanChange } from '../plan-change-core.ts';
import { resolveTierPurchaseOutcome } from '../revenuecat-purchase-core.ts';
import {
  availabilityMessage,
  describeIntroOffer,
  describePurchaseResult,
  describeRestoreResult,
  effectivePeriod,
  periodLabel,
  planActionFor,
  planComparison,
  proPlusFeatures,
  shownProPlusFeatures,
  weakerStatus,
  resolveProPlusAvailability,
  tierLabel,
} from './proplus-purchase-core.ts';

// 表示の文は翻訳関数を引数で受ける（GX-07）。辞書は拡張子なしの相対 import を使うので、テスト専用の解決フックを先に登録する。
// ja の翻訳関数で、置き換え前と同じ日本語の文になることを確かめる（t）。en では日本語が混ざらないことも確かめる（tEn）
register('./ts-resolve-hook.mjs', import.meta.url);
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');
const { createTranslator } = await import('../../i18n/i18n-core.ts');
const t = createTranslator(DICTIONARIES, 'ja');
const tEn = createTranslator(DICTIONARIES, 'en');

const base = { isConfigured: true, isInitialized: true, loadState: 'loaded', hasMonthly: true, hasAnnual: true };

test('商品の取得状態：環境・読み込み・失敗・未登録・購入可', () => {
  equal(resolveProPlusAvailability({ ...base, isInitialized: false }), 'loading');
  equal(resolveProPlusAvailability({ ...base, isConfigured: false }), 'store_unavailable');
  equal(resolveProPlusAvailability({ ...base, loadState: 'idle' }), 'loading');
  equal(resolveProPlusAvailability({ ...base, loadState: 'loading' }), 'loading');
  equal(resolveProPlusAvailability({ ...base, loadState: 'failed' }), 'fetch_failed');
  equal(resolveProPlusAvailability({ ...base, hasMonthly: false, hasAnnual: false }), 'not_registered');
  equal(resolveProPlusAvailability({ ...base, hasMonthly: false }), 'ready');
  equal(resolveProPlusAvailability(base), 'ready');
  ok(availabilityMessage('not_registered', t).includes('準備中'));
  ok(availabilityMessage('fetch_failed', t).includes('取得できません'));
  equal(availabilityMessage('ready', t), null);
});

test('期間の選択：選んだ期間の商品が無ければ、ある方へ寄せる', () => {
  equal(effectivePeriod('monthly', { monthly: true, annual: true }), 'monthly');
  equal(effectivePeriod('monthly', { monthly: false, annual: true }), 'annual');
  equal(effectivePeriod('annual', { monthly: true, annual: false }), 'monthly');
  equal(effectivePeriod('annual', { monthly: false, annual: false }), 'annual');
});

const NEW = { kind: 'new', timing: 'immediate' };
const args = (change, availability = 'ready', price = '¥X', period = 'monthly') => ({ change, availability, price, period, purchasing: false });

test('購入ボタン：未登録・取得失敗・購入できない環境・読み込み中は押せない（価格が無ければ押せない）', () => {
  for (const a of ['not_registered', 'fetch_failed', 'store_unavailable', 'loading']) {
    const action = planActionFor(args(NEW, a), t);
    equal(action.disabled, true, a);
    equal(action.kind, 'none', a);
  }
  equal(planActionFor(args(NEW, 'not_registered'), t).label, '準備中');
  equal(planActionFor(args(NEW, 'ready', null), t).disabled, true, '価格の表示値が無い');
  equal(planActionFor({ ...args(NEW), purchasing: true }, t).disabled, true, '購入中は押せない（二重購入の防止）');
});

test('購入ボタン：Free・Pro・Pro+ の契約と商品の組み合わせ（plan-change-core の判定と一緒に）', () => {
  const pm = { tier: 'pro', period: 'monthly' };
  const pa = { tier: 'pro', period: 'annual' };
  const ppm = { tier: 'pro_plus', period: 'monthly' };
  const ppa = { tier: 'pro_plus', period: 'annual' };
  const act = (tier, product, target) => planActionFor(args(classifyPlanChange(tier, product, target)), t);

  const free = act('free', null, ppm);
  deepEqual([free.kind, free.note], ['purchase', null]);
  ok(free.label.includes('購入する'));

  for (const current of [pm, pa]) {
    const up = act('pro', current, ppa);
    equal(up.kind, 'purchase');
    ok(up.label.includes('アップグレード'));
    ok(up.note.includes('すぐに'), 'アップグレードは即時');
  }

  const cross = act('pro_plus', ppm, ppa);
  equal(cross.kind, 'purchase');
  ok(cross.note.includes('次回の更新日'), '期間の変更は次回の更新日から');

  const same = act('pro_plus', ppa, ppa);
  deepEqual([same.kind, same.disabled], ['none', true]);

  const unknownPaid = act('pro_plus', null, ppa);
  equal(unknownPaid.kind, 'manage', '契約の商品が分からなければ推測せず管理画面へ');
  const unknownPro = act('pro', null, ppa);
  equal(unknownPro.kind, 'manage');

  const down = planActionFor(args(classifyPlanChange('pro_plus', ppa, pm)), t);
  equal(down.kind, 'manage', '下位への変更は管理画面へ');
  ok(down.note.includes('次回の更新日'));
});

test('購入の結果：Pro+ の Entitlement が付いた時だけ完了。Pro だけ残った・例外・オフラインは完了にしない', () => {
  const ppm = { tier: 'pro_plus', period: 'monthly' };
  const cases = [
    // [購入前, 例外, キャンセル, 購入後, 期待の結果, 期待の見せ方]
    ['free', false, false, 'pro_plus', 'success', 'complete'],
    ['pro', false, false, 'pro_plus', 'success', 'complete'],
    ['pro', false, false, 'pro', 'entitlement_missing', 'restore'], // Pro→Pro+ で pro_plus が付かない
    ['free', false, false, 'free', 'entitlement_missing', 'restore'],
    ['free', false, false, null, 'entitlement_missing', 'restore'], // 購入後の CustomerInfo が取れない
    ['free', true, false, 'pro_plus', 'success', 'complete'], // 例外の後に Apple 側で成立していた
    ['pro', true, false, 'pro', 'error', 'restore'],
    ['free', true, false, null, 'error', 'restore'], // オフライン・通信失敗
    ['pro_plus', true, false, 'pro_plus', 'error', 'restore'], // 既存の Pro+ を今回の成功と誤認しない
    ['free', true, true, 'free', 'cancelled', null],
  ];
  for (const [before, threw, cancelled, after, want, tone] of cases) {
    const status = resolveTierPurchaseOutcome({ threw, cancelled, tierBefore: before, tierAfter: after, targetTier: 'pro_plus' });
    equal(status, want, JSON.stringify([before, threw, cancelled, after]));
    const change = classifyPlanChange(before, before === 'free' ? null : ppm, ppm);
    const shown = describePurchaseResult(status, before === 'pro_plus' ? change : { kind: before === 'pro' ? 'upgrade' : 'new', timing: 'immediate' }, t);
    equal(shown?.tone ?? null, tone, JSON.stringify([before, threw, after]));
  }
});

test('期間の変更（Crossgrade）の success は「Pro+ が有効になりました」と見せない', () => {
  const shown = describePurchaseResult('success', { kind: 'crossgrade', timing: 'next_renewal' }, t);
  equal(shown.tone, 'info');
  ok(!shown.title.includes('有効になりました'));
  ok(shown.body.includes('次回の更新日'));
  equal(describePurchaseResult('success', NEW, t).title, 'Pro+が有効になりました');
  ok(describePurchaseResult('entitlement_missing', NEW, t).body.includes('もう一度購入せず'), '二重購入を促さない');
});

test('復元：Pro+ だけを Pro+ の復元とし、Pro だけ・無し・失敗を分ける', () => {
  equal(describeRestoreResult('success', 'pro_plus', t).tone, 'complete');
  const pro = describeRestoreResult('success', 'pro', t);
  equal(pro.tone, 'info');
  ok(pro.body.includes('Pro+の購入は見つかりませんでした'));
  ok(describeRestoreResult('success', 'free', t).title.includes('見つかりませんでした'));
  ok(describeRestoreResult('error', null, t).title.includes('確認できませんでした'));
  ok(describeRestoreResult('success', null, t).title.includes('確認できませんでした'), '復元後の状態が分からない時は Free と見せない');
});

test('無料体験の文言は StoreKit の introPrice がある時だけ', () => {
  equal(describeIntroOffer(null, t), null);
  equal(describeIntroOffer(undefined, t), null);
  const free7 = describeIntroOffer({ price: 0, priceString: '¥0', periodUnit: 'DAY', periodNumberOfUnits: 7, cycles: 1 }, t);
  ok(free7.includes('最初の7日が無料'));
  ok(free7.includes('対象外') && free7.includes('購入確認画面'), '対象かどうかを確かめずに「必ず無料」と書かない（S8）');
  ok(describeIntroOffer({ price: 0, priceString: '¥0', periodUnit: 'WEEK', periodNumberOfUnits: 1, cycles: 1 }, t).includes('最初の1週間が無料'));
  // PP-Q2：price は1回の請求の価格。3回続くなら「最初の3か月、1か月ごとに¥120」（総額¥120と読める「3か月が¥120」にしない）
  const paid3 = describeIntroOffer({ price: 120, priceString: '¥120', periodUnit: 'MONTH', periodNumberOfUnits: 1, cycles: 3 }, t);
  ok(paid3.includes('最初の3か月、1か月ごとに¥120'));
  ok(!paid3.includes('3か月が¥120'));
  // 1回だけ（前払いの体験価格・1回の割引）は総額＝その価格なので「最初の3か月が¥360」
  ok(describeIntroOffer({ price: 360, priceString: '¥360', periodUnit: 'MONTH', periodNumberOfUnits: 3, cycles: 1 }, t).includes('最初の3か月が¥360'));
  // 2週間ごとの割引が2回：期間は2週間・全体は4週間
  ok(describeIntroOffer({ price: 100, priceString: '¥100', periodUnit: 'WEEK', periodNumberOfUnits: 2, cycles: 2 }, t).includes('最初の4週間、2週間ごとに¥100'));
  // 4言語とも「全体の長さ」と「1回分の長さ」の位置が ja と同じ（Fable 監査 nit1：{span} と {period} の入れ替えを止める）
  const i3 = { price: 120, priceString: '¥120', periodUnit: 'MONTH', periodNumberOfUnits: 1, cycles: 3 };
  ok(describeIntroOffer(i3, tEn).includes('¥120 per 1 month for the first 3 months'));
  ok(describeIntroOffer(i3, createTranslator(DICTIONARIES, 'ko')).includes('처음 3개월 동안 1개월마다 ¥120'));
  ok(describeIntroOffer(i3, createTranslator(DICTIONARIES, 'zh-Hant')).includes('前 3 個月 每 1 個月 ¥120'));
  equal(describeIntroOffer({ price: 0, priceString: '¥0', periodUnit: 'FORTNIGHT', periodNumberOfUnits: 1, cycles: 1 }, t), null);
  equal(describeIntroOffer({ price: 0, priceString: '¥0', periodUnit: 'DAY', periodNumberOfUnits: 0, cycles: 1 }, t), null);
});

test('比較表の数値は FREE_LIMITS から。価格をコードに持たない', () => {
  const rows = planComparison({ saves: 10, trips: 1 }, t, 'available');
  equal(rows[0].free, '1旅行10件');
  equal(rows[1].free, '1件');
  ok(rows.every((r) => !/[¥円]|\d{3,}/.test(`${r.free}${r.pro}${r.proPlus}`)), '価格・枠の数値を書かない');
  ok(rows.filter((r) => r.pro === '—').every((r) => r.proPlus === '○'), 'Pro+ は Pro にない機能を含む');
  ok(rows.filter((r) => r.pro !== '—').every((r) => r.proPlus === r.pro), 'Pro+ は Pro の機能をすべて含む');
});

// 地図・予定と AI の間に並ぶ機能（質問票 78-3）。いつでも使える
const TOOL_KEYS = ['notes', 'packing', 'shopping', 'reminders', 'attachments', 'search'];
const BASE_OK = Array(2 + TOOL_KEYS.length).fill('available');

test('使えない機能を「利用可」にしない：中継が無ければ AI は準備中、音声は取り込み部品が無ければ準備中', () => {
  const none = proPlusFeatures({ aiGatewayConfigured: false, voiceReady: false }, t);
  deepEqual(none.map((f) => f.status), [...BASE_OK, 'preparing', 'preparing']);
  const textOnly = proPlusFeatures({ aiGatewayConfigured: true, voiceReady: false }, t);
  deepEqual(textOnly.map((f) => f.status), [...BASE_OK, 'available', 'preparing']);
  equal(proPlusFeatures({ aiGatewayConfigured: false, voiceReady: true }, t).at(-1).status, 'preparing', '中継が無ければ音声も準備中');
  // 開発の Build の模擬の中継（2026-12-02）：利用者に提供できる状態ではないので「開発用の模擬」。中継があれば模擬にしない
  deepEqual(proPlusFeatures({ aiGatewayConfigured: false, voiceReady: false, devMockGateway: true }, t).map((f) => f.status), [...BASE_OK, 'devMock', 'devMock']);
  deepEqual(proPlusFeatures({ aiGatewayConfigured: true, voiceReady: false, devMockGateway: true }, t).map((f) => f.status), [...BASE_OK, 'available', 'preparing']);
  deepEqual(['free', 'pro', 'pro_plus'].map((x) => tierLabel(x, t)), ['無料版', 'Pro', 'Pro+']);
});

// ── 翻訳関数を引数で受ける形にした後も、ja の文が置き換え前と1文字も違わないこと／他の言語に日本語が混ざらないこと（GX-07） ──

const BOTH = { kind: 'new', timing: 'immediate' };
const UP = { kind: 'upgrade', timing: 'immediate' };
const CROSS = { kind: 'crossgrade', timing: 'next_renewal' };
const DOWN = { kind: 'downgrade', timing: 'next_renewal' };
const UNKNOWN = { kind: 'unknown', timing: 'none' };
const SAME = { kind: 'same', timing: 'none' };
const act = (tr, change, period, availability = 'ready', price = '¥980') => planActionFor({ change, availability, price, period, purchasing: false }, tr);

test('ja の文：購入ボタン・取得状態の文が置き換え前と同じ（期間の単位は文全体の訳で付く）', () => {
  equal(availabilityMessage('store_unavailable', t), 'この端末・このBuildでは購入できません。');
  equal(availabilityMessage('fetch_failed', t), 'Pro+のプラン情報を取得できませんでした。通信状況を確認して、もう一度お試しください。');
  equal(availabilityMessage('not_registered', t), 'Pro+は現在準備中です。提供開始まで、もうしばらくお待ちください。');
  deepEqual(act(t, SAME, 'annual'), { kind: 'none', label: 'このプランを契約中です', note: null, disabled: true });
  deepEqual(act(t, DOWN, 'annual'), {
    kind: 'manage', label: 'サブスクリプションを管理', disabled: false,
    note: '下位のプランへの変更は、次回の更新日から切り替わります。App Storeのサブスクリプション管理から変更してください。',
  });
  deepEqual(act(t, UNKNOWN, 'annual'), {
    kind: 'manage', label: 'サブスクリプションを管理', disabled: false,
    note: '現在の契約の内容を確認できないため、App Storeのサブスクリプション管理から確認・変更してください。',
  });
  equal(act(t, BOTH, 'annual', 'loading').label, '読み込み中…');
  equal(act(t, BOTH, 'annual', 'not_registered').label, '準備中');
  equal(act(t, BOTH, 'annual', 'fetch_failed').label, '購入できません');
  equal(act(t, BOTH, 'annual', 'ready', null).label, '購入できません');
  equal(act(t, BOTH, 'annual').label, '¥980/年 で購入する');
  equal(act(t, BOTH, 'monthly').label, '¥980/月 で購入する');
  equal(act(t, BOTH, 'monthly').note, null);
  equal(act(t, UP, 'annual').label, '¥980/年 でPro+にアップグレード');
  equal(act(t, UP, 'monthly').label, '¥980/月 でPro+にアップグレード');
  equal(act(t, UP, 'monthly').note, '購入するとすぐにPro+へ切り替わります。Proの残りの期間の料金は、Appleの規定により日割りで返金されます。');
  equal(act(t, CROSS, 'annual').label, '¥980/年 に変更する');
  equal(act(t, CROSS, 'monthly').label, '¥980/月 に変更する');
  equal(act(t, CROSS, 'monthly').note, '期間の変更は、次回の更新日から切り替わります。それまでは今のプランのまま使えます。');
});

test('ja の文：購入・復元の結果が置き換え前と同じ', () => {
  deepEqual(describePurchaseResult('success', CROSS, t), { title: 'プランの変更を受け付けました', body: '次回の更新日から新しい期間に切り替わります。それまでは今のプランのまま使えます。', tone: 'info' });
  deepEqual(describePurchaseResult('success', BOTH, t), { title: 'Pro+が有効になりました', body: '買い物マップ・旅行の予定などのPro+の機能と、保存件数の無制限などのProの機能をすべて使えます。', tone: 'complete' });
  deepEqual(describePurchaseResult('entitlement_missing', BOTH, t), { title: 'Pro+の有効化を確認できませんでした', body: '購入手続きは受け付けられた可能性があります。もう一度購入せず、しばらく待ってから「購入を復元」をお試しください。', tone: 'restore' });
  deepEqual(describePurchaseResult('error', BOTH, t), { title: '購入を完了できませんでした', body: 'App Storeとの通信に問題が発生しました。しばらく待ってからもう一度お試しください。購入済みの場合は「購入を復元」をお試しください。', tone: 'restore' });
  equal(describePurchaseResult('cancelled', BOTH, t), null);
  deepEqual(describeRestoreResult('error', null, t), { title: '購入情報を確認できませんでした', body: '通信状況を確認して、時間をおいて再度お試しください。', tone: 'info' });
  deepEqual(describeRestoreResult('success', 'pro_plus', t), { title: 'Pro+を復元しました', body: 'Pro+の機能とProの機能を使えます。', tone: 'complete' });
  deepEqual(describeRestoreResult('success', 'pro', t), { title: 'Proの購入を復元しました', body: 'Pro+の購入は見つかりませんでした。Proの機能は使えます。', tone: 'info' });
  deepEqual(describeRestoreResult('success', 'free', t), { title: '復元できる購入が見つかりませんでした', body: '購入時と同じ Apple ID でサインインしているかご確認ください。', tone: 'info' });
});

test('ja の文：ラベル・無料体験・比較表・機能一覧が置き換え前と同じ', () => {
  deepEqual(['free', 'pro', 'pro_plus'].map((x) => tierLabel(x, t)), ['無料版', 'Pro', 'Pro+']);
  deepEqual([null, 'monthly', 'annual'].map((p) => periodLabel(p, t)), [null, '月額', '年額']);
  const note = '対象かどうかは、App Storeの購入確認画面に表示されます。';
  const intro = (price, priceString, periodUnit, n, cycles) => describeIntroOffer({ price, priceString, periodUnit, periodNumberOfUnits: n, cycles }, t);
  equal(intro(0, '¥0', 'DAY', 7, 1), `初めての方は最初の7日が無料です（以前に体験した方は対象外）。終了後は自動で有料の期間に切り替わります。${note}`);
  equal(intro(0, '¥0', 'WEEK', 1, 1), `初めての方は最初の1週間が無料です（以前に体験した方は対象外）。終了後は自動で有料の期間に切り替わります。${note}`);
  equal(intro(120, '¥120', 'MONTH', 1, 3), `初めての方は最初の3か月、1か月ごとに¥120です（以前に利用した方は対象外）。終了後は通常の価格で自動更新されます。${note}`);
  equal(intro(120, '¥120', 'MONTH', 1, 1), `初めての方は最初の1か月が¥120です（以前に利用した方は対象外）。終了後は通常の価格で自動更新されます。${note}`);
  equal(intro(0, '¥0', 'YEAR', 1, 0), `初めての方は最初の1年が無料です（以前に体験した方は対象外）。終了後は自動で有料の期間に切り替わります。${note}`);
  deepEqual(planComparison({ saves: 10, trips: 1 }, t, 'available'), [
    { label: '保存件数', free: '1旅行10件', pro: '無制限', proPlus: '無制限' },
    { label: '記録中の旅行', free: '1件', pro: '複数', proPlus: '複数' },
    { label: 'カテゴリー分析・CSV', free: '—', pro: '○', proPlus: '○' },
    { label: '買い物マップ', free: '—', pro: '—', proPlus: '○' },
    { label: '旅行の予定', free: '—', pro: '—', proPlus: '○' },
    ...['旅行メモ', '持ち物リスト', '買い物リスト', 'リマインダー', '添付', '横断検索'].map((label) => ({ label, free: '—', pro: '—', proPlus: '○' })),
    { label: 'AI翻訳', free: '—', pro: '—', proPlus: '○' },
  ]);
  deepEqual(proPlusFeatures({ aiGatewayConfigured: true, voiceReady: true }, t), [
    { key: 'map', label: '買い物マップ', sub: '気になったお店や買った場所を地図に残し、近い順に見られます。', status: 'available' },
    { key: 'schedule', label: '旅行の予定', sub: '旅行中の予定を日ごとに管理し、端末のカレンダーへ追加できます。', status: 'available' },
    { key: 'notes', label: '旅行メモ', sub: '旅行ごとのメモを書いて、予定にも結び付けられます。', status: 'available' },
    { key: 'packing', label: '持ち物リスト', sub: '持って行く物を、チェックしながら準備できます。', status: 'available' },
    { key: 'shopping', label: '買い物リスト', sub: '旅行で買う物と、ふだん買う物を書き留められます。', status: 'available' },
    { key: 'reminders', label: 'リマインダー', sub: '旅行のやることを、日時と一緒に控えておけます。', status: 'available' },
    { key: 'attachments', label: '添付', sub: '予定やメモに、画像・ファイル・リンクを付けられます。', status: 'available' },
    { key: 'search', label: '横断検索', sub: '予定・場所・メモ・リストなどを、まとめて探せます。', status: 'available' },
    { key: 'aiText', label: 'AIテキスト翻訳', sub: '長めの文章や会話文を、AIで自然な訳にします（毎月の利用枠あり）。', status: 'available' },
    { key: 'aiVoice', label: 'AIリアルタイム音声翻訳', sub: '話した言葉をその場で訳して読み上げます（毎月の利用枠あり）。', status: 'available' },
  ]);
});

test('en の翻訳関数でも日本語が混ざらない（購入・復元・体験・比較・機能の全文）', () => {
  const JA = /[぀-ヿ㐀-鿿]/;
  const all = [];
  for (const a of ['store_unavailable', 'loading', 'fetch_failed', 'not_registered', 'ready']) all.push(availabilityMessage(a, tEn));
  for (const change of [BOTH, UP, CROSS, DOWN, UNKNOWN, SAME]) {
    for (const period of ['monthly', 'annual']) for (const a of ['loading', 'not_registered', 'fetch_failed', 'ready']) {
      const r = act(tEn, change, period, a);
      all.push(r.label, r.note);
    }
  }
  for (const status of ['success', 'cancelled', 'entitlement_missing', 'error']) for (const change of [BOTH, CROSS]) {
    const r = describePurchaseResult(status, change, tEn);
    if (r) all.push(r.title, r.body);
  }
  for (const tier of [null, 'free', 'pro', 'pro_plus']) for (const st of ['success', 'error']) {
    const r = describeRestoreResult(st, tier, tEn);
    all.push(r.title, r.body);
  }
  for (const x of ['free', 'pro', 'pro_plus']) all.push(tierLabel(x, tEn));
  for (const p of ['monthly', 'annual']) all.push(periodLabel(p, tEn));
  for (const unit of ['DAY', 'WEEK', 'MONTH', 'YEAR']) for (const n of [1, 3]) for (const price of [0, 120]) {
    all.push(describeIntroOffer({ price, priceString: '$1.99', periodUnit: unit, periodNumberOfUnits: n, cycles: 1 }, tEn));
  }
  for (const r of planComparison({ saves: 10, trips: 1 }, tEn, 'available')) all.push(r.label, r.free, r.pro, r.proPlus);
  for (const f of proPlusFeatures({ aiGatewayConfigured: true, voiceReady: true }, tEn)) all.push(f.label, f.sub);
  for (const s of all.filter((x) => x !== null)) ok(!JA.test(s), `日本語が混ざっている: ${s}`);
  // 複数形：en は 1 だけ単数
  ok(describeIntroOffer({ price: 0, priceString: '$0', periodUnit: 'DAY', periodNumberOfUnits: 1, cycles: 1 }, tEn).includes('get 1 day free'));
  ok(describeIntroOffer({ price: 0, priceString: '$0', periodUnit: 'DAY', periodNumberOfUnits: 7, cycles: 1 }, tEn).includes('get 7 days free'));
  equal(planComparison({ saves: 10, trips: 1 }, tEn, 'available')[1].free, '1 trip');
  equal(planComparison({ saves: 10, trips: 2 }, tEn, 'available')[1].free, '2 trips');
  equal(act(tEn, BOTH, 'annual').label, 'Buy for ¥980/year');
});

test('比較表の AI 翻訳は機能一覧と同じ状態：提供できる時だけ ○、準備中・開発用の模擬は「準備中」（2026-12-02 Pro+ の総点検）', () => {
  const ai = (status) => planComparison({ saves: 10, trips: 1 }, t, status).at(-1);
  equal(ai('available').proPlus, '○');
  equal(ai('preparing').proPlus, '準備中');
  equal(ai('devMock').proPlus, '準備中');
  equal(ai('preparing').pro, '—');
  // 機能一覧の AI テキスト翻訳の状態から作れば、表と一覧が食い違わない
  for (const input of [
    { aiGatewayConfigured: false, voiceReady: false },
    { aiGatewayConfigured: false, voiceReady: false, devMockGateway: true },
    { aiGatewayConfigured: true, voiceReady: false },
  ]) {
    const features = proPlusFeatures(input, t);
    const text = features.find((f) => f.key === 'aiText');
    equal(ai(text.status).proPlus === '○', text.status === 'available', JSON.stringify(input));
  }
  // 他の行は状態によらず同じ。価格・枠の数値を書かない
  for (const status of ['available', 'preparing', 'devMock']) {
    const rows = planComparison({ saves: 10, trips: 1 }, t, status);
    deepEqual(rows.slice(0, -1), planComparison({ saves: 10, trips: 1 }, t, 'available').slice(0, -1));
    ok(rows.every((r) => !/[¥円$]|\d{3,}|月額|年額/.test(`${r.free}${r.pro}${r.proPlus}`)), status);
  }
});

test('公開用の Build では準備中の機能を出さない。開発用と検証用の Build は全部出す（中継の有無×音声の有無×Build・H-R2）', () => {
  const builds = { public: { devPreview: false, qa: false }, dev: { devPreview: true, qa: false }, qa: { devPreview: false, qa: true } };
  const base = ['map', 'schedule', ...TOOL_KEYS];
  const all = [...base, 'aiText', 'aiVoice'];
  const rowsBeforeAi = planComparison({ saves: 10, trips: 1 }, t, null).length;
  const AI = t('proplus.compare.aiTranslate');
  for (const [name, build] of Object.entries(builds)) {
    for (const aiGatewayConfigured of [false, true]) {
      for (const voiceReady of [false, true]) {
        const at = `${name} gateway=${aiGatewayConfigured} voice=${voiceReady}`;
        const features = proPlusFeatures({ aiGatewayConfigured, voiceReady, devMockGateway: build.devPreview }, t);
        const shown = shownProPlusFeatures(features, build, t);
        const rows = planComparison({ saves: 10, trips: 1 }, t, shown.ai?.status ?? null, shown.ai?.label);
        // 説明の文の出し分けの2つ：AI を出すのは公開用では中継がある時だけ。使えない行が出るのは開発用・検証用で全部は使えない時だけ
        equal(shown.hasVoice, name === 'public' ? aiGatewayConfigured && voiceReady : true, at);
        deepEqual([shown.hasAi, shown.hasPreparing], name === 'public' ? [aiGatewayConfigured, false] : [true, !(aiGatewayConfigured && voiceReady)], at);
        if (name !== 'public') {
          // 今までと同じ：4つ全部・行の名前は「AI翻訳」・状態はテキストと音声の弱い方
          deepEqual(shown.features, features, at);
          deepEqual(rows, planComparison({ saves: 10, trips: 1 }, t, weakerStatus(features.at(-2).status, features.at(-1).status)), at);
          continue;
        }
        const expected = !aiGatewayConfigured ? base : voiceReady ? all : [...base, 'aiText'];
        deepEqual(shown.features.map((f) => f.key), expected, at);
        deepEqual(rows.slice(rowsBeforeAi).map((r) => [r.label, r.proPlus]), !aiGatewayConfigured ? [] : [[voiceReady ? AI : t('proplus.feature.aiText.title'), '○']], at);
        equal(rows.length, rowsBeforeAi + (aiGatewayConfigured ? 1 : 0), at);
      }
    }
  }
});

test('出す機能の一覧は番号に頼らない：並びが変わっても鍵で AI の行を決める', () => {
  const features = proPlusFeatures({ aiGatewayConfigured: true, voiceReady: false }, t).reverse();
  const shown = shownProPlusFeatures(features, { devPreview: false, qa: false }, t);
  deepEqual(shown.features.map((f) => f.key), ['aiText', ...[...TOOL_KEYS].reverse(), 'schedule', 'map']);
  deepEqual(shown.ai, { label: t('proplus.feature.aiText.title'), status: 'available' });
});
