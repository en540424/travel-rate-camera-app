/**
 * 換算の表示の純粋関数（`conversion-display-core.ts`・GX-09 U1・設計書 §4-4・§4-5・§6-2・§6-3・§6-6）。
 *
 * 守ること：
 * - 「出す」と決まった組は、通貨・レート・丸め・書式がその旅行の物（予備の円のレートを円以外の基準通貨に使う組が 0）
 * - 基準通貨が円の旅行（今の利用者）は、今の式（下の「旧い式の写し」）と1文字も違わない。違うのはレート＝Infinity だけ（意図した変更）
 * - レートが無い（0・負・NaN・Infinity・null・undefined）時は額を出さず、レートの行も「¥NaN」にならず落ちない
 */
import { deepEqual, doesNotThrow, equal, ok } from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

globalThis.__DEV__ = false;
register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const core = await import('./conversion-display-core.ts');
const { CURRENCY_CODES, LEGACY_CURRENCY_CODES } = await import('../constants/currencies.ts');
const { convert } = await import('./currency.ts');
const { formatForeign, formatHomeAmount, formatJpy, formatRate, formatTripRate } = await import('./format.ts');
const { formatTranslationPrice } = await import('../components/live-text/translation-price-format.ts');
const { DICTIONARIES } = await import('../i18n/dict/index.ts');
const { APP_LANGUAGES, translate } = await import('../i18n/i18n-core.ts');

const { conversionText, conversionListTitle, smartCameraToggleLabels, planConversionDisplay, readDisplayHome, formatConversionAmount, formatConversionRateLine, shownConversion, smartCameraMode, smartCameraLabels } = core;

const ja = (key, params) => translate(DICTIONARIES, 'ja', key, params);
const JA_LABELS = { noConversion: ja('home.noConversion'), rateUnset: ja('converter.rateUnset') };
const SEVEN = [...LEGACY_CURRENCY_CODES];
const plan = (local, homeRaw, rate, rateAxis = 'trip', priceCurrency = local) =>
  planConversionDisplay({ local, homeRaw, rate, rateAxis }, priceCurrency);

/** レートの格子（正の値・0・負・NaN・Infinity・null・undefined） */
const RATES_BAD = [0, -1, -0.5, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, null, undefined, '150', {}];
const RATES_GOOD = [0.00073, 0.0073, 0.11, 4.5, 150, 175, 1370];
const AMOUNTS = [0, 0.5, 1, 12.5, 999.99, 1_000_000, Number.NaN, Number.POSITIVE_INFINITY, -1];

// ─── readDisplayHome ──────────────────────────────────────────────────────────

test('readDisplayHome：null・undefined は円、表にある文字列はそのまま、それ以外は読めない（null）', () => {
  equal(readDisplayHome(null), 'JPY');
  equal(readDisplayHome(undefined), 'JPY');
  for (const code of CURRENCY_CODES) equal(readDisplayHome(code), code);
  for (const v of ['', ' JPY', 'JPY ', 'jpy', 'usd', 'XYZ', 'toString', 0, 1, NaN, true, {}, [], ['JPY']]) {
    equal(readDisplayHome(v), null, String(v));
  }
});

// ─── §4-4 の入出力の表（上から最初に当たった物） ────────────────────────────────

test('§4-4 の表：文脈なしは hidden(no_context)', () => {
  for (const price of ['USD', 'JPY']) deepEqual(planConversionDisplay(null, price), { kind: 'hidden', reason: 'no_context' });
});

test('§4-4 の表：現地通貨が通貨の表に無い値は hidden(no_context)（落とさない・自分で決めた安全側）', () => {
  deepEqual(plan('XXX', 'JPY', 150, 'trip', 'XXX'), { kind: 'hidden', reason: 'no_context' });
});

test('§4-4 の表：基準通貨が読めない（空・小文字・空白つき・表に無い・数・オブジェクト）は hidden(unknown_home)', () => {
  for (const v of ['', 'usd', 'jpy', ' JPY', 'XYZ', 0, 1, {}, [], true]) {
    deepEqual(plan('USD', v, 150), { kind: 'hidden', reason: 'unknown_home' }, JSON.stringify(v));
    // 読めない値は、レートが不正でも・国内に見える現地通貨でも「読めない」が先
    deepEqual(plan('JPY', v, 0), { kind: 'hidden', reason: 'unknown_home' }, JSON.stringify(v));
  }
});

test('§4-4 の表：国内（L＝H）は hidden(domestic)。基準通貨が null・undefined の旅行なしは円として扱う', () => {
  for (const code of CURRENCY_CODES) deepEqual(plan(code, code, 150), { kind: 'hidden', reason: 'domestic' }, code);
  deepEqual(plan('JPY', undefined, 1), { kind: 'hidden', reason: 'domestic' });
  deepEqual(plan('JPY', null, 1), { kind: 'hidden', reason: 'domestic' });
  // 国内の判定は価格の通貨・レートの軸・レートより先
  deepEqual(plan('USD', 'USD', 0, 'jpy_table', 'EUR'), { kind: 'hidden', reason: 'domestic' });
});

test('§4-4 の表：価格の通貨が L と違う時は hidden(currency_mismatch)', () => {
  for (const price of CURRENCY_CODES) {
    if (price === 'USD') continue;
    deepEqual(plan('USD', 'JPY', 150, 'trip', price), { kind: 'hidden', reason: 'currency_mismatch' }, price);
  }
});

test('§4-4 の表：予備の円のレート（jpy_table）は H が円の時だけ。円以外は hidden(axis_mismatch)', () => {
  for (const local of CURRENCY_CODES) {
    for (const home of CURRENCY_CODES) {
      if (local === home) continue;
      const p = plan(local, home, 150, 'jpy_table');
      if (home === 'JPY') deepEqual(p, { kind: 'show', local, home, rate: 150 }, `${local}→${home}`);
      else deepEqual(p, { kind: 'hidden', reason: 'axis_mismatch' }, `${local}→${home}`);
    }
  }
  // 旅行なし（homeRaw が undefined）の H は円
  deepEqual(plan('USD', undefined, 150, 'jpy_table'), { kind: 'show', local: 'USD', home: 'JPY', rate: 150 });
});

test('§4-4 の表：レートが number でない・NaN・無限・0以下は no_rate（local・home は持つ・rate は持たない）', () => {
  for (const rate of RATES_BAD) {
    const p = plan('USD', 'JPY', rate);
    deepEqual(p, { kind: 'no_rate', local: 'USD', home: 'JPY' }, String(rate));
    ok(!('rate' in p));
  }
});

test('§4-4 の表：それ以外は show（通貨・基準通貨・レートはその旅行の物）', () => {
  deepEqual(plan('USD', 'JPY', 163), { kind: 'show', local: 'USD', home: 'JPY', rate: 163 });
  deepEqual(plan('KRW', 'USD', 0.00073), { kind: 'show', local: 'KRW', home: 'USD', rate: 0.00073 });
  deepEqual(plan('JPY', 'USD', 0.0066), { kind: 'show', local: 'JPY', home: 'USD', rate: 0.0066 });
  deepEqual(plan('USD', null, 163), { kind: 'show', local: 'USD', home: 'JPY', rate: 163 });
});

test('shownConversion：hidden は null、show・no_rate はそのまま', () => {
  equal(shownConversion({ kind: 'hidden', reason: 'domestic' }), null);
  const show = plan('USD', 'JPY', 1);
  equal(shownConversion(show), show);
  const noRate = plan('USD', 'JPY', 0);
  equal(shownConversion(noRate), noRate);
});

// ─── §6-3 の全組：旅行の L × 基準通貨の生の値 × レート ─────────────────────────────

const HOME_RAWS = ['JPY', undefined, null, '', ' JPY', 'jpy', 'XYZ', 0, {}, [], ...CURRENCY_CODES];

/** 設計書の順序を、関数とは別の書き方（先に「読める基準通貨」を決める）で書いた期待値 */
function expectedKind(local, homeRaw, rate, rateAxis, price) {
  const readable = homeRaw == null ? 'JPY' : CURRENCY_CODES.includes(homeRaw) ? homeRaw : null;
  if (readable == null) return 'unknown_home';
  if (readable === local) return 'domestic';
  if (price !== local) return 'currency_mismatch';
  if (rateAxis === 'jpy_table' && readable !== 'JPY') return 'axis_mismatch';
  return typeof rate === 'number' && Number.isFinite(rate) && rate > 0 ? 'show' : 'no_rate';
}

let SHOW_COMBINATIONS = 0;
let ALL_COMBINATIONS = 0;

test('§6-3 全組：33通貨の L × 基準通貨の生の値 × レート × 軸 × 価格の通貨が、期待の順序どおり。「出す」組は旅行の物', (t) => {
  for (const local of CURRENCY_CODES) {
    for (const homeRaw of HOME_RAWS) {
      for (const rate of [...RATES_BAD, ...RATES_GOOD]) {
        for (const rateAxis of ['trip', 'jpy_table']) {
          for (const price of [local, local === 'USD' ? 'EUR' : 'USD']) {
            ALL_COMBINATIONS += 1;
            const p = plan(local, homeRaw, rate, rateAxis, price);
            const kind = expectedKind(local, homeRaw, rate, rateAxis, price);
            const label = `${local}/${JSON.stringify(homeRaw)}/${String(rate)}/${rateAxis}/${price}`;
            if (kind === 'show') {
              SHOW_COMBINATIONS += 1;
              deepEqual(p, { kind: 'show', local, home: homeRaw ?? 'JPY', rate }, label);
              // 予備の円のレートを円以外の基準通貨に使わない
              if (rateAxis === 'jpy_table') equal(p.home, 'JPY', label);
              equal(price, local, label);
            } else if (kind === 'no_rate') {
              deepEqual(p, { kind: 'no_rate', local, home: homeRaw ?? 'JPY' }, label);
            } else {
              deepEqual(p, { kind: 'hidden', reason: kind }, label);
            }
          }
        }
      }
    }
  }
  equal(ALL_COMBINATIONS, CURRENCY_CODES.length * HOME_RAWS.length * (RATES_BAD.length + RATES_GOOD.length) * 2 * 2);
  ok(SHOW_COMBINATIONS > 0);
  t.diagnostic(`  全組 ${ALL_COMBINATIONS} 件（うち「出す」 ${SHOW_COMBINATIONS} 件）`);
});

test('§6-3 全組：予備の円のレート（jpy_table）を円以外の基準通貨に使う組は 33×33 で 0', () => {
  let used = 0;
  let pairs = 0;
  for (const local of CURRENCY_CODES) {
    for (const home of CURRENCY_CODES) {
      pairs += 1;
      const p = plan(local, home, 150, 'jpy_table');
      if (p.kind !== 'hidden' && p.home !== 'JPY') used += 1;
    }
  }
  equal(pairs, 33 * 33);
  equal(used, 0);
});

test('§6-3 全組：「出す」組の額は、必ずその旅行の「額×レート」を基準通貨の書式で書いた物（丸め・書式・通貨の取り違えが 0）', () => {
  let checked = 0;
  for (const local of CURRENCY_CODES) {
    for (const home of CURRENCY_CODES) {
      if (local === home) continue;
      for (const rate of RATES_GOOD) {
        const p = plan(local, home, rate);
        equal(p.kind, 'show');
        for (const amount of AMOUNTS) {
          const value = amount * rate;
          for (const requirePositive of [false, true]) {
            const got = formatConversionAmount(amount, p, { requirePositive });
            const label = `${local}→${home} ${rate} × ${amount} (${requirePositive})`;
            if (!Number.isFinite(value) || (requirePositive && !(value > 0))) equal(got, null, label);
            else equal(got, formatHomeAmount(value, home), label);
            checked += 1;
          }
        }
      }
    }
  }
  ok(checked > 40_000, String(checked));
});

test('丸め・桁：基準通貨が 0桁（KRW・VND）・2桁（USD）・小さいレートでも formatHomeAmount と同じ', () => {
  const cases = [
    ['USD', 'KRW', 1370, 12.5],
    ['JPY', 'KRW', 9.1, 1980],
    ['KRW', 'USD', 0.00073, 18000],
    ['JPY', 'USD', 0.0066, 1980],
    ['KRW', 'VND', 18.5, 12000],
    ['VND', 'USD', 0.00004, 150000],
    ['USD', 'EUR', 0.92, 12.99],
    ['KRW', 'JPY', 0.0073, 18000],
  ];
  for (const [local, home, rate, amount] of cases) {
    const p = plan(local, home, rate);
    equal(formatConversionAmount(amount, p, { requirePositive: false }), formatHomeAmount(amount * rate, home), `${local}→${home}`);
  }
  // 見本の文字列（書式の手書き）
  equal(formatConversionAmount(18000, plan('KRW', 'USD', 0.00073), { requirePositive: false }), '$13.14');
  equal(formatConversionAmount(12.5, plan('USD', 'KRW', 1370), { requirePositive: false }), '₩17,125');
  equal(formatConversionAmount(12.5, plan('USD', 'JPY', 163), { requirePositive: false }), '¥2,038');
});

test('formatConversionAmount：plan が show でなければ null（hidden・no_rate）', () => {
  equal(formatConversionAmount(12.5, plan('USD', 'USD', 150), { requirePositive: false }), null);
  equal(formatConversionAmount(12.5, plan('USD', 'JPY', 0), { requirePositive: false }), null);
  equal(formatConversionAmount(12.5, plan('USD', 'JPY', Number.NaN), { requirePositive: true }), null);
});

// ─── §6-6 レートが無い時 ──────────────────────────────────────────────────────

test('§6-6 no_rate：額は null、レートの行は「レート未設定」（「¥NaN」・undefined・例外にならない）', () => {
  for (const home of ['JPY', 'USD', 'KRW', 'EUR']) {
    for (const rate of RATES_BAD) {
      const p = plan('THB', home, rate);
      equal(p.kind, 'no_rate', `${home}/${String(rate)}`);
      equal(formatConversionAmount(12.5, p, { requirePositive: false }), null);
      let line;
      doesNotThrow(() => {
        line = formatConversionRateLine(p, JA_LABELS);
      }, `${home}/${String(rate)}`);
      equal(line, 'レート未設定');
      ok(!/NaN|undefined|Infinity/.test(line));
    }
  }
});

test('レートの行：hidden は null、show は旅行のレートの書式（基準通貨が円なら今のレートの行と同じ）', () => {
  equal(formatConversionRateLine(plan('USD', 'USD', 150), JA_LABELS), null);
  equal(formatConversionRateLine({ kind: 'hidden', reason: 'no_context' }, JA_LABELS), null);
  for (const local of CURRENCY_CODES) {
    for (const rate of RATES_GOOD) {
      equal(
        formatConversionRateLine(plan(local, 'JPY', rate), JA_LABELS),
        local === 'JPY' ? null : formatRate(rate, local, JA_LABELS),
        `${local} ${rate}`,
      );
    }
  }
  equal(formatConversionRateLine(plan('USD', 'JPY', 152.5), JA_LABELS), '1 USD = ¥152.50');
  for (const [local, home] of [['USD', 'KRW'], ['KRW', 'USD'], ['JPY', 'EUR'], ['THB', 'CHF']]) {
    const p = plan(local, home, 0.5);
    equal(formatConversionRateLine(p, JA_LABELS), formatTripRate(0.5, local, home, JA_LABELS), `${local}→${home}`);
  }
});

// ─── §6-2 日本語×円の前後比較（今の式の写し） ─────────────────────────────────────

/** HEAD（4f42394）の式を文字どおり写した物。今の関数は U1 で消えたので import せず、ここに凍結して持つ */
const OLD = {
  /** SmartCameraLayer.tsx の換算の行：rate は数（null なら行そのものが無い＝呼ぶ側）。表示される文字列 */
  smartCameraText(amount, rate) {
    const rateValue = rate ?? 0;
    const jpyAmount = rateValue > 0 ? convert(amount, rateValue, 'TO_JPY') : 0;
    const jpy = rateValue > 0 && Number.isFinite(jpyAmount) ? ja('smartCamera.approxJpy', { amount: formatJpy(jpyAmount) }) : null;
    return jpy ?? ja('converter.rateUnset');
  },
  /** translation.tsx の旧い換算（HEAD の「旅行の通貨・レート」を決める関数） */
  resolveTripConversion(trip) {
    if (trip == null || trip.base_currency === 'JPY') return null;
    const rate = trip.manual_rate;
    return { currency: trip.base_currency, rate: typeof rate === 'number' && Number.isFinite(rate) && rate > 0 ? rate : 0 };
  },
  /** translation-price-format.ts：formatTranslationPrice（「約」は直書きだった） */
  formatTranslationPrice(amount, conversion) {
    const jpyAmount = conversion.rate > 0 ? convert(amount, conversion.rate, 'TO_JPY') : 0;
    return {
      foreign: formatForeign(amount, conversion.currency),
      jpy: conversion.rate > 0 && Number.isFinite(jpyAmount) && jpyAmount > 0 ? `約${formatJpy(jpyAmount)}` : null,
    };
  },
  /** PhotoTranslationPanel.tsx：写真翻訳の（約¥…） */
  photoText(price) {
    return price.jpy != null ? ja('photoTranslation.price.jpyWrap', { jpy: price.jpy }) : ja('photoTranslation.price.noRate');
  },
  /** LiveTranslationCamera.tsx：レートの行（rate は正規化済みの値） */
  rateLine(conversion) {
    return formatRate(conversion.rate, conversion.currency, JA_LABELS);
  },
};

/** 旧い式で表示される文字列（円の旅行）と、新しい式で表示される文字列を、同じ入力で作る */
function newSmartCameraText(local, homeRaw, rate, amount, rateAxis = 'trip') {
  const shown = shownConversion(plan(local, homeRaw, rate, rateAxis));
  if (shown == null) return null; // 換算の行そのものが無い
  const home = formatConversionAmount(amount, shown, { requirePositive: false });
  return home != null ? ja('smartCamera.approxJpy', { amount: home }) : ja('converter.rateUnset');
}

const RATES_BEFORE_AFTER = [0, -1, Number.NaN, 0.0073, 0.11, 4.5, 150, 175, null, undefined]; // Infinity は入れない（別の試験）

test('§6-2 前後比較：スマートカメラの換算の行（7通貨×H＝円×レート×額）が今の式と1文字も違わない', () => {
  let n = 0;
  for (const local of SEVEN) {
    for (const rate of RATES_BEFORE_AFTER) {
      for (const amount of AMOUNTS) {
        const label = `${local} ${String(rate)} × ${amount}`;
        if (local === 'JPY') {
          // 国内：今は層そのものが出ない（JPY の訳元は null）。新しい式は換算の行を出さない
          equal(newSmartCameraText(local, 'JPY', rate, amount), null, label);
          continue;
        }
        equal(newSmartCameraText(local, 'JPY', rate, amount), OLD.smartCameraText(amount, rate), label);
        n += 1;
      }
    }
  }
  equal(n, 6 * RATES_BEFORE_AFTER.length * AMOUNTS.length);
});

test('§6-2 前後比較：旅行なしのスマートカメラ（予備の円のレート・H＝円）が今の式と同じ', () => {
  for (const local of SEVEN) {
    if (local === 'JPY') continue;
    for (const rate of RATES_BEFORE_AFTER) {
      for (const amount of AMOUNTS) {
        equal(newSmartCameraText(local, undefined, rate, amount, 'jpy_table'), OLD.smartCameraText(amount, rate), `${local} ${String(rate)} × ${amount}`);
      }
    }
  }
});

test('§6-2 前後比較：翻訳タブ（換算の出る・出ない／額／写真翻訳の（約¥…）／レートの行）が今の式と同じ', () => {
  let shownCount = 0;
  for (const local of SEVEN) {
    for (const rate of RATES_BEFORE_AFTER) {
      const oldConv = OLD.resolveTripConversion({ base_currency: local, manual_rate: rate });
      const conv = shownConversion(plan(local, 'JPY', rate));
      if (oldConv == null) {
        equal(conv, null, `${local} ${String(rate)}`);
        continue;
      }
      ok(conv != null, `${local} ${String(rate)}`);
      shownCount += 1;
      equal(conv.local, oldConv.currency);
      equal(formatConversionRateLine(conv, JA_LABELS), OLD.rateLine(oldConv), `レートの行 ${local} ${String(rate)}`);
      for (const amount of AMOUNTS) {
        const label = `${local} ${String(rate)} × ${amount}`;
        const before = OLD.formatTranslationPrice(amount, oldConv);
        const after = formatTranslationPrice(amount, conv, 'liveTranslation', ja);
        equal(after.foreign, before.foreign, label);
        // 「約」は辞書のキーで付く（純粋関数 conversionText が作る。部品は出すだけ）
        const afterJpy = after.home.resolved ? after.home.text : null;
        equal(afterJpy, before.jpy, label);
        equal(after.home.text, before.jpy ?? ja('converter.rateUnset'), label);
        // 写真翻訳の組み立て
        const afterPhoto = formatTranslationPrice(amount, conv, 'photo', ja);
        equal(afterPhoto.foreign, before.foreign, label);
        equal(afterPhoto.home.text, OLD.photoText(before), label);
      }
    }
  }
  ok(shownCount > 0);
});

test('§6-2 前後比較：写真翻訳の見本の文字列（「$12.50（約¥2,038）」・レート未設定の時の「（レート未設定）」）', () => {
  const conv = shownConversion(plan('USD', 'JPY', 163));
  const price = formatTranslationPrice(12.5, conv, 'photo', ja);
  equal(price.foreign, '$12.50');
  deepEqual(price.home, { text: '（約¥2,038）', resolved: true });
  deepEqual(formatTranslationPrice(12.5, conv, 'liveTranslation', ja).home, { text: '約¥2,038', resolved: true });
  const noRate = shownConversion(plan('USD', 'JPY', 0));
  deepEqual(formatTranslationPrice(12.5, noRate, 'photo', ja).home, { text: '（レート未設定）', resolved: false });
  deepEqual(formatTranslationPrice(12.5, noRate, 'liveTranslation', ja).home, { text: 'レート未設定', resolved: false });
});

test('§6-2 前後比較：翻訳タブは額が 0 以下になる時 null（スマートカメラは出す）という今の違いを残す', () => {
  const conv = shownConversion(plan('USD', 'JPY', 150));
  deepEqual(formatTranslationPrice(0, conv, 'liveTranslation', ja).home, { text: 'レート未設定', resolved: false });
  deepEqual(formatTranslationPrice(-1, conv, 'photo', ja).home, { text: '（レート未設定）', resolved: false });
  equal(formatConversionAmount(0, conv, { requirePositive: false }), '¥0');
  equal(formatConversionAmount(-1, conv, { requirePositive: false }), '¥-150');
  // スマートカメラの面は、0 も負も「有限なら出す」（今と同じ）
  deepEqual(conversionText(0, conv, 'smartCamera', ja), { text: '約¥0', resolved: true });
  deepEqual(conversionText(-1, conv, 'smartCamera', ja), { text: '約¥-150', resolved: true });
});

test('意図した変更（R-GX09-4）：レート＝Infinity は、今は「約¥0」・新は「レート未設定」。レートの行も落ちない', () => {
  const rate = Number.POSITIVE_INFINITY;
  equal(OLD.smartCameraText(12.5, rate), '約¥0');
  equal(newSmartCameraText('USD', 'JPY', rate, 12.5), 'レート未設定');
  const p = plan('USD', 'JPY', rate);
  deepEqual(p, { kind: 'no_rate', local: 'USD', home: 'JPY' });
  equal(formatConversionRateLine(p, JA_LABELS), 'レート未設定');
});

test('今の利用者の基準通貨（円）で、旅行の現地通貨が7通貨のとき：円の額は円の書式の関数と同じ文字列', () => {
  for (const local of SEVEN) {
    if (local === 'JPY') continue;
    for (const rate of RATES_GOOD) {
      for (const amount of [12.5, 999.99, 18000]) {
        const p = plan(local, 'JPY', rate);
        equal(formatConversionAmount(amount, p, { requirePositive: false }), formatJpy(convert(amount, rate, 'TO_JPY')));
      }
    }
  }
});

// ─── 旧い試験の移し：翻訳タブの旧い換算の関数の3つの試験と同じ意味 ───────────────────────────

test('（translation-price.test.mjs から移した3つ）外貨の旅行は通貨とレートを使う／レートが無ければ no_rate／国内・旅行なしは出さない', () => {
  deepEqual(shownConversion(plan('USD', 'JPY', 163)), { kind: 'show', local: 'USD', home: 'JPY', rate: 163 });
  for (const manual_rate of [0, null, undefined, Number.NaN, -1]) {
    equal(shownConversion(plan('EUR', 'JPY', manual_rate))?.kind, 'no_rate', String(manual_rate));
  }
  equal(shownConversion(plan('JPY', 'JPY', 1)), null);
  equal(shownConversion(planConversionDisplay(null, 'USD')), null);
});

// ─── §4-5 スマートカメラの形・文言のキー ─────────────────────────────────────────────

test('§4-5 smartCameraMode の表（4行）と、換算の種類 hidden・null の扱い', () => {
  equal(smartCameraMode({ translate: true, conversion: 'show' }), 'both');
  equal(smartCameraMode({ translate: true, conversion: 'no_rate' }), 'both');
  equal(smartCameraMode({ translate: true, conversion: 'hidden' }), 'translate');
  equal(smartCameraMode({ translate: true, conversion: null }), 'translate');
  equal(smartCameraMode({ translate: false, conversion: 'show' }), 'convert');
  equal(smartCameraMode({ translate: false, conversion: 'no_rate' }), 'convert');
  equal(smartCameraMode({ translate: false, conversion: 'hidden' }), 'off');
  equal(smartCameraMode({ translate: false, conversion: null }), 'off');
});

test('§4-5 smartCameraLabels：基準通貨が円の「翻訳＋換算」は今のキー、円以外は {currency}（通貨コード）入りの新しいキー、翻訳だけは通貨なし', () => {
  deepEqual(smartCameraLabels('both', 'JPY'), {
    a11y: 'smartCamera.toggle.a11y',
    on: 'smartCamera.toggle.on',
    off: 'smartCamera.toggle.off',
    hint: 'smartCamera.hint',
    params: {},
  });
  for (const home of CURRENCY_CODES.filter((c) => c !== 'JPY')) {
    deepEqual(smartCameraLabels('both', home), {
      a11y: 'smartCamera.toggle.a11y.home',
      on: 'smartCamera.toggle.on.home',
      off: 'smartCamera.toggle.off.home',
      hint: 'smartCamera.hint.home',
      params: { currency: home },
    });
  }
  for (const home of CURRENCY_CODES) {
    deepEqual(smartCameraLabels('translate', home), {
      a11y: 'smartCamera.toggle.a11y.translateOnly',
      on: 'smartCamera.toggle.on.translateOnly',
      off: 'smartCamera.toggle.off.translateOnly',
      hint: 'smartCamera.hint.translateOnly',
      params: {},
    });
  }
});

test('§4-5 smartCameraLabels：換算だけの形（convert）は専用の convertOnly キー。基準通貨が円でも {currency}（通貨コード）入りで、翻訳と換算の形の円のキーを使わない', () => {
  for (const home of CURRENCY_CODES) {
    deepEqual(smartCameraLabels('convert', home), {
      a11y: 'smartCamera.toggle.a11y.convertOnly',
      on: 'smartCamera.toggle.on.convertOnly',
      off: 'smartCamera.toggle.off.convertOnly',
      hint: 'smartCamera.hint.convertOnly',
      params: { currency: home },
    });
  }
  const usd = smartCameraLabels('convert', 'USD');
  equal(ja(usd.a11y, usd.params), 'かざしてUSD換算');
  equal(ja(usd.on, usd.params), 'USD換算 ON');
  equal(ja(usd.off, usd.params), 'USD換算 OFF');
  equal(ja(usd.hint, usd.params), '値札にかざすと、USD換算を表示します');
  const jpy = smartCameraLabels('convert', 'JPY');
  equal(ja(jpy.on, jpy.params), 'JPY換算 ON');
});

test('§4-5 日本語の文言：円は今のまま（1文字も変えない）、円以外は {currency} 換算、翻訳だけは換算を言わない', () => {
  const both = smartCameraLabels('both', 'JPY');
  equal(ja(both.a11y), 'かざして翻訳・円換算');
  equal(ja(both.on), '翻訳・円換算 ON');
  equal(ja(both.off), '翻訳・円換算 OFF');
  equal(ja(both.hint), '商品名や値札にかざすと、翻訳と円換算を表示します');
  const usd = smartCameraLabels('both', 'USD');
  equal(ja(usd.a11y, usd.params), 'かざして翻訳・USD換算');
  equal(ja(usd.on, usd.params), '翻訳・USD換算 ON');
  equal(ja(usd.off, usd.params), '翻訳・USD換算 OFF');
  equal(ja(usd.hint, usd.params), '商品名や値札にかざすと、翻訳とUSD換算を表示します');
  const only = smartCameraLabels('translate', 'USD');
  equal(ja(only.a11y), 'かざして翻訳');
  equal(ja(only.on), '翻訳 ON');
  equal(ja(only.off), '翻訳 OFF');
  equal(ja(only.hint), '商品名や値札にかざすと、翻訳を表示します');
  equal(ja('liveTranslation.list.prices'), '見えている価格（円換算）');
  equal(ja('liveTranslation.list.pricesHome', { currency: 'USD' }), '見えている価格（USD換算）');
});

test('新しいキー：13言語すべてにあり、{currency} を受けるキーは {currency} を含み、翻訳だけのキーは含まない', () => {
  const withCurrency = ['liveTranslation.list.pricesHome', 'smartCamera.toggle.a11y.home', 'smartCamera.toggle.on.home', 'smartCamera.toggle.off.home', 'smartCamera.hint.home',
    'smartCamera.toggle.a11y.convertOnly', 'smartCamera.toggle.on.convertOnly', 'smartCamera.toggle.off.convertOnly', 'smartCamera.hint.convertOnly'];
  const without = ['smartCamera.toggle.a11y.translateOnly', 'smartCamera.toggle.on.translateOnly', 'smartCamera.toggle.off.translateOnly', 'smartCamera.hint.translateOnly'];
  equal(APP_LANGUAGES.length, 13);
  for (const lang of APP_LANGUAGES) {
    const dict = DICTIONARIES[lang];
    for (const key of withCurrency) {
      ok(typeof dict[key] === 'string' && dict[key].includes('{currency}'), `${lang} ${key}`);
      // 補間に使う名前は currency だけ
      deepEqual([...dict[key].matchAll(/\{(\w+)\}/g)].map((m) => m[1]), ['currency'], `${lang} ${key}`);
    }
    for (const key of without) {
      ok(typeof dict[key] === 'string' && dict[key].length > 0 && !dict[key].includes('{'), `${lang} ${key}`);
    }
    equal(translate(DICTIONARIES, lang, 'smartCamera.toggle.on.home', { currency: 'USD' }).includes('USD'), true, lang);
  }
});

// ─── 表示の文字列（画面は組み立てず、conversionText の出力を出すだけ・検品 U1-1） ──────────────────

const SURFACES = ['smartCamera', 'liveTranslation', 'photo'];

test('conversionText：換算の表示を出さない（conversion が null）時は、どの面でも null（行ごと出さない）', () => {
  for (const surface of SURFACES) {
    equal(conversionText(12.5, null, surface, ja), null, surface);
    equal(conversionText(0, null, surface, ja), null, surface);
  }
});

test('conversionText 全組：33通貨の基準通貨 × 現地通貨(7) × レート × 額 × 面 × 13言語で、文は「辞書の包み」＋基準通貨の書式の額だけ（円の書式・「約」の直書きが混ざらない）', (t) => {
  let n = 0;
  for (const language of APP_LANGUAGES) {
    const tr = (key, params) => translate(DICTIONARIES, language, key, params);
    for (const home of CURRENCY_CODES) {
      for (const local of SEVEN) {
        if (local === home) continue;
        for (const rate of [0.0073, 150]) {
          const conv = shownConversion(plan(local, home, rate));
          ok(conv != null && conv.kind === 'show');
          for (const amount of AMOUNTS) {
            for (const surface of SURFACES) {
              n += 1;
              const value = amount * rate;
              const finite = Number.isFinite(value);
              const positive = surface === 'smartCamera' ? finite : finite && value > 0;
              const got = conversionText(amount, conv, surface, tr);
              let expected;
              if (positive) {
                const approx = tr('smartCamera.approxJpy', { amount: formatHomeAmount(value, home) });
                expected = { text: surface === 'photo' ? tr('photoTranslation.price.jpyWrap', { jpy: approx }) : approx, resolved: true };
              } else {
                expected = { text: tr(surface === 'photo' ? 'photoTranslation.price.noRate' : 'converter.rateUnset'), resolved: false };
              }
              deepEqual(got, expected, `${language} ${home}←${local} ${rate} × ${amount} ${surface}`);
            }
          }
        }
      }
    }
  }
  ok(n > 100_000, String(n));
  t.diagnostic(`conversionText 全組 ${n} 件`);
});

test('conversionText：no_rate（レート未設定）の面ごとの文。額は出さず、「¥NaN」にならない', () => {
  const none = shownConversion(plan('USD', 'JPY', 0));
  equal(none.kind, 'no_rate');
  deepEqual(conversionText(12.5, none, 'smartCamera', ja), { text: 'レート未設定', resolved: false });
  deepEqual(conversionText(12.5, none, 'liveTranslation', ja), { text: 'レート未設定', resolved: false });
  deepEqual(conversionText(12.5, none, 'photo', ja), { text: '（レート未設定）', resolved: false });
  for (const surface of SURFACES) for (const language of APP_LANGUAGES) {
    const text = conversionText(12.5, none, surface, (k, p) => translate(DICTIONARIES, language, k, p)).text;
    ok(!/NaN|Infinity|undefined/.test(text), `${language} ${surface}`);
  }
});

test('conversionText：日本語×円の見本（約¥2,038・（約¥2,038）・円以外の基準通貨は「約$…」で円の記号が出ない）', () => {
  const yen = shownConversion(plan('USD', 'JPY', 163));
  deepEqual(conversionText(12.5, yen, 'smartCamera', ja), { text: '約¥2,038', resolved: true });
  deepEqual(conversionText(12.5, yen, 'photo', ja), { text: '（約¥2,038）', resolved: true });
  const usd = shownConversion(plan('JPY', 'USD', 0.0065));
  const got = conversionText(1000, usd, 'smartCamera', ja);
  equal(got.text, `約${formatHomeAmount(6.5, 'USD')}`);
  ok(!got.text.includes('¥'));
});

test('conversionListTitle：基準通貨が円は今の見出し、円以外は {currency} 入り（通貨コードは部品に書かない）', () => {
  equal(conversionListTitle(shownConversion(plan('USD', 'JPY', 150)), ja), '見えている価格（円換算）');
  equal(conversionListTitle(shownConversion(plan('JPY', 'USD', 0.0065)), ja), '見えている価格（USD換算）');
  equal(conversionListTitle(shownConversion(plan('JPY', 'EUR', 0)), ja), '見えている価格（EUR換算）');
});

test('smartCameraToggleLabels：換算なし（null）は翻訳だけ、円は今のキー、円以外は {currency} 入り', () => {
  deepEqual(smartCameraToggleLabels(null), smartCameraLabels('translate', 'JPY'));
  deepEqual(smartCameraToggleLabels(shownConversion(plan('USD', 'JPY', 150))), smartCameraLabels('both', 'JPY'));
  deepEqual(smartCameraToggleLabels(shownConversion(plan('USD', 'JPY', 0))), smartCameraLabels('both', 'JPY'));
  deepEqual(smartCameraToggleLabels(shownConversion(plan('JPY', 'USD', 0.0065))), smartCameraLabels('both', 'USD'));
  deepEqual(smartCameraToggleLabels(shownConversion(plan('JPY', 'USD', 0.0065))).params, { currency: 'USD' });
  // 翻訳しない形（translate が偽）で換算がある時は専用の文言（convertOnly）。換算が無ければ層を出さない形なので翻訳だけの既定
  deepEqual(smartCameraToggleLabels(shownConversion(plan('USD', 'JPY', 150)), false), smartCameraLabels('convert', 'JPY'));
  deepEqual(smartCameraToggleLabels(shownConversion(plan('USD', 'JPY', 0)), false), smartCameraLabels('convert', 'JPY'));
  deepEqual(smartCameraToggleLabels(shownConversion(plan('JPY', 'USD', 0.0065)), false), smartCameraLabels('convert', 'USD'));
  deepEqual(smartCameraToggleLabels(null, false), smartCameraLabels('translate', 'JPY'));
});
