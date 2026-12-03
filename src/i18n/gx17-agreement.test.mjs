/**
 * 数と語形の一致（GX-17 の検品での修正・2026-12-03）。
 *   C. 無料版の上限（FREE_LIMITS：旅行 1・保存 10）を入れた文で、「1 viajes」「1 Reisen」のような数と名詞の食い違いが無い
 *   D. 無料体験・お試し価格の文（proplus.intro.*）に、期間の文（1週間・2週間・1か月・3か月・1年）を入れても、
 *      「die ersten 1 Woche」「nei primi 2 settimane」「les 2 semaines initiaux」のような冠詞・形容詞との食い違いが無い
 * 数が1の時に名詞が複数形になる文を、辞書の値ではなく「実際に描画した結果」で機械的に見る。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

globalThis.__DEV__ = false; // limits.ts が読む feature-flags.ts のため（本番相当）
register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const { DICTIONARIES } = await import('./dict/index.ts');
const { APP_LANGUAGES, createTranslator } = await import('./i18n-core.ts');
const { FREE_LIMITS } = await import('../config/limits.ts');
const { describeIntroOffer } = await import('../lib/proplus/proplus-purchase-core.ts');

const T = Object.fromEntries(APP_LANGUAGES.map((l) => [l, createTranslator(DICTIONARIES, l)]));
const NEW_LANGS = ['zh-Hans', 'th', 'es', 'fr', 'de', 'pt', 'id', 'vi', 'it'];

// ── C. 無料版の上限 ────────────────────────────────────

/** 無料版の上限が入る文：[キー, 引数] */
const FREE_LIMIT_SENTENCES = [
  ['currentPlan.free.body', { saves: FREE_LIMITS.saves, trips: FREE_LIMITS.trips }],
  ['help.faq.plans.a', { saves: FREE_LIMITS.saves, trips: FREE_LIMITS.trips }],
  ['tripLimit.title', { limit: FREE_LIMITS.trips }],
  ['pro.feature.multiTrip.sub', { limit: FREE_LIMITS.trips }],
  ['proFeatures.free.trips', { limit: FREE_LIMITS.trips }],
  ['pro.feature.saves.sub', { limit: FREE_LIMITS.saves }],
  ['saveLimit.body', { limit: FREE_LIMITS.saves }],
  ['history.proBanner', { limit: FREE_LIMITS.saves }],
  ['proplus.compare.savesPerTrip', { limit: FREE_LIMITS.saves }],
];

/** 数 1 の直後に来ると文法が崩れる語（複数形の名詞・数に一致する形容詞・分詞）。言語ごと */
const PLURAL_AFTER_ONE = {
  es: ['viajes', 'registros', 'en curso'],
  pt: ['viagens', 'registros', 'em andamento'],
  it: ['viaggi', 'registrazioni', 'salvataggi', 'in corso'],
  de: ['Reisen', 'Einträge', 'aktive', 'aktiven', 'gleichzeitig', 'gespeicherte'],
  fr: ['voyages', 'enregistrements', 'actifs'],
  en: ['trips', 'saves', 'records'],
};

test('無料版の上限：実際の値（旅行 1・保存 10）で描画した文に、複数形との食い違いが無い（es・pt・it・de・fr・en）', () => {
  equal(FREE_LIMITS.trips, 1);
  equal(FREE_LIMITS.saves, 10);
  for (const [lang, words] of Object.entries(PLURAL_AFTER_ONE)) {
    for (const [key, params] of FREE_LIMIT_SENTENCES) {
      const text = T[lang](key, params);
      ok(!/\{[A-Za-z]+\}/.test(text), `${lang} ${key}: 補間が残っている ${text}`);
      // 「1」（10・1.5・1/ ではない独立した数字）の直後の語
      for (const m of text.matchAll(/(?<![\d.,/])1(?![\d.,/])\s+(\p{L}+(?:\s+\p{L}+)?)/gu)) {
        for (const w of words) ok(!m[1].startsWith(w), `${lang} ${key}: 「1 ${m[1]}」（数と語形が合わない）— ${text}`);
      }
    }
  }
});

test('無料版の上限：旅行の上限は、数に依らない言い方（「…は {trips} に限られる」）で書いてある（es・pt・it・de）', () => {
  // {trips}／旅行の {limit} の直後が、数に一致させる名詞・形容詞・分詞でないこと（今後 FREE_LIMITS.trips が 2 以上になっても、1 のままでも成り立つ）
  const keys = ['currentPlan.free.body', 'help.faq.plans.a', 'tripLimit.title', 'pro.feature.multiTrip.sub'];
  for (const lang of ['es', 'pt', 'it', 'de']) {
    for (const key of keys) {
      const raw = DICTIONARIES[lang][key];
      const tail = key.includes('tripLimit') || key.includes('multiTrip') ? /\{limit\}\s*([\p{L}]+)/u : /\{trips\}\s*([\p{L}]+)/u;
      const m = raw.match(tail);
      if (m) ok(!PLURAL_AFTER_ONE[lang].some((w) => m[1].startsWith(w.split(' ')[0])), `${lang} ${key}: 数の直後が名詞・形容詞（${m[0]}）`);
    }
  }
  // 直した4言語の文面（意味：無料版は同時に進行中の旅行が上限まで）
  ok(T.de('tripLimit.title', { limit: 1 }).includes('auf 1 begrenzt'));
  ok(T.it('tripLimit.title', { limit: 1 }).includes('limitato a 1'));
  ok(T.es('currentPlan.free.body', { saves: 10, trips: 1 }).includes('máximo 1.'));
});

// ── D. 無料体験・お試し価格の文 ─────────────────────────

/** [単位, 1回の期間の数, 回数]：1週間・2週間・1か月・3か月・1年（回数が2以上のものは、期間ごとに price の文にもなる） */
const SPANS = [
  ['WEEK', 1, 1, '1 week'],
  ['WEEK', 1, 2, '2 weeks'],
  ['MONTH', 1, 1, '1 month'],
  ['MONTH', 1, 3, '3 months'],
  ['YEAR', 1, 1, '1 year'],
];

/** 辞書の期間の語（単数形・複数形）。{count} を除いた語 */
function unitWords(lang) {
  const singular = new Set();
  const plural = new Set();
  for (const u of ['day', 'week', 'month', 'year']) {
    const v = DICTIONARIES[lang][`proplus.intro.span.${u}`];
    const strip = (s) => s.replace('{count}', '').trim();
    plural.add(strip(v.other));
    if (v.one) singular.add(strip(v.one));
  }
  return { singular, plural };
}

/** 描画した文の「数 + 期間の語」を取り出して、数と語形が合っているか見る（単数と複数が同形の語・語形が1つの言語は見ない） */
function mismatches(lang, text) {
  const { singular, plural } = unitWords(lang);
  if (singular.size === 0) return []; // 語形が1つだけの言語（ja・ko・zh・th・id・vi）は数で語が変わらない
  const onlyPlural = [...plural].filter((w) => !singular.has(w));
  const onlySingular = [...singular].filter((w) => !plural.has(w));
  const bad = [];
  for (const m of text.matchAll(/(?<![\d.,/])(\d+)\s+(\p{L}+)/gu)) {
    const n = Number(m[1]);
    if (n === 1 && onlyPlural.includes(m[2])) bad.push(m[0]);
    if (n !== 1 && onlySingular.includes(m[2])) bad.push(m[0]);
  }
  return bad;
}

const intro = (price, unit, units, cycles) => ({ price, priceString: price === 0 ? '¥0' : '¥120', periodUnit: unit, periodNumberOfUnits: units, cycles });

test('無料体験・お試し価格の文：13言語×5つの期間で、数と期間の語形が合う（「1 Wochen」「2 settimana」が出ない）', () => {
  let rendered = 0;
  for (const lang of APP_LANGUAGES) {
    for (const [unit, units, cycles, label] of SPANS) {
      const forms = [
        ['free', intro(0, unit, units, cycles)],
        ['paid', intro(120, unit, units, 1)],
        ...(cycles > 1 ? [['paidPerPeriod', intro(120, unit, units, cycles)]] : []),
      ];
      for (const [form, offer] of forms) {
        const text = describeIntroOffer(offer, T[lang]);
        ok(typeof text === 'string' && text.length > 20, `${lang} ${form} ${label}`);
        ok(!/\{[A-Za-z]+\}/.test(text), `${lang} ${form} ${label}: 補間が残っている ${text}`);
        deepEqual(mismatches(lang, text), [], `${lang} ${form} ${label}: ${text}`);
        // 期間の文（数に合った語形）がそのまま入っている
        const total = units * (form === 'paid' ? 1 : cycles);
        const unitKey = { WEEK: 'week', MONTH: 'month', YEAR: 'year' }[unit];
        ok(text.includes(T[lang](`proplus.intro.span.${unitKey}`, { count: total })), `${lang} ${form} ${label}: 期間の文が入っていない ${text}`);
        rendered++;
      }
    }
  }
  ok(rendered >= 13 * 5 * 2, `描画した数 ${rendered}`);
});

test('無料体験・お試し価格の文：期間の語の前後に、数と語形が合わなくなる冠詞・形容詞を置かない（de・fr・it）', () => {
  for (const [unit, units, cycles] of SPANS) {
    for (const offer of [intro(0, unit, units, cycles), intro(120, unit, units, 1), ...(cycles > 1 ? [intro(120, unit, units, cycles)] : [])]) {
      ok(!/\b(die|den|der) ersten\b/.test(describeIntroOffer(offer, T.de)), 'de: die ersten + 期間');
      ok(!/initiaux|initiales|premiers? /.test(describeIntroOffer(offer, T.fr)), 'fr: 期間 + initiaux');
      ok(!/\bnei primi\b|\bprimi\b/.test(describeIntroOffer(offer, T.it)), 'it: nei primi + 期間');
    }
  }
  // 直した3言語の実際の文（1週間／2週間の例）
  ok(describeIntroOffer(intro(0, 'WEEK', 1, 1), T.de).startsWith('Neue Abonnenten erhalten 1 Woche gratis'));
  ok(describeIntroOffer(intro(0, 'WEEK', 1, 2), T.de).startsWith('Neue Abonnenten erhalten 2 Wochen gratis'));
  ok(describeIntroOffer(intro(120, 'MONTH', 1, 3), T.fr).includes('par 1 mois, pour une durée totale de 3 mois'));
  ok(describeIntroOffer(intro(120, 'WEEK', 1, 2), T.it).includes('per una durata di 2 settimane'));
  ok(describeIntroOffer(intro(0, 'WEEK', 1, 2), T.it).includes('2 settimane gratis'));
});

test('無料体験・お試し価格の文：意味を保つ（無料の期間・お試しの価格・その後は通常の価格で自動更新／有料の期間へ）', () => {
  for (const lang of NEW_LANGS) {
    const free = describeIntroOffer(intro(0, 'MONTH', 1, 1), T[lang]);
    const paid = describeIntroOffer(intro(120, 'MONTH', 1, 1), T[lang]);
    const per = describeIntroOffer(intro(120, 'MONTH', 1, 3), T[lang]);
    ok(free.includes('1') && !free.includes('¥120'), `${lang} free`);
    ok(paid.includes('¥120') && per.includes('¥120'), `${lang} price`);
    ok(per.includes('3') && per.includes('1'), `${lang} paidPerPeriod: 期間ごとの数と全体の数`);
    // 3つとも、体験の対象かどうかの案内（note）で終わる
    const note = T[lang]('proplus.intro.note');
    for (const s of [free, paid, per]) ok(s.endsWith(note), `${lang}: note で終わらない`);
  }
});

// ── E・F. 言い方の強さ・全角記号 ─────────────────────────

test('AI翻訳の同意文：「匿名」と言わず、名前・連絡先を含まない識別子だと書く（es・fr）／18歳未満は ja と同じ強さ（id）', () => {
  const es = DICTIONARIES.es['aiTranslate.consent.body'];
  ok(es.includes('un código de usuario que no contiene nombre ni datos de contacto'));
  ok(!/anónim/i.test(es));
  const fr = DICTIONARIES.fr['aiTranslate.consent.body'];
  ok(fr.includes('un code utilisateur ne contenant ni nom ni coordonnées'));
  ok(!/anonym/i.test(fr));
  const id = DICTIONARIES.id['aiTranslate.consent.body'];
  ok(id.includes('harap baca penjelasan ini bersama orang tua atau wali terlebih dahulu sebelum memakai'));
  ok(!id.includes('sebaiknya'), 'id: 「sebaiknya（〜するのがよい）」は ja の「読んでから使ってください」より弱い');
  // 他の言語（de・it・pt・th・vi・zh-Hans）にも「匿名」と書いた文が無い（名前・連絡先を含まない、と書く）
  for (const l of ['de', 'it', 'pt', 'th', 'vi', 'zh-Hans']) ok(!/anonym|anonim|ẩn danh|匿名|นิรนาม/i.test(DICTIONARIES[l]['aiTranslate.consent.body']), l);
});

test('th・id：先頭の「＋」は半角の「+」（en・vi・es と同じ）。ラテン・タイ文字の言語の値に全角の記号が無い', () => {
  for (const l of ['th', 'id']) {
    ok(DICTIONARIES[l]['settings.hero.empty.create'].startsWith('+ '), l);
    ok(DICTIONARIES[l]['tripList.new'].startsWith('+ '), l);
  }
  for (const l of ['th', 'es', 'fr', 'de', 'pt', 'id', 'vi', 'it']) {
    for (const [k, v] of Object.entries(DICTIONARIES[l])) {
      const texts = typeof v === 'string' ? [v] : Object.values(v);
      for (const t of texts) ok(!/[！-～　-〿]/.test(t), `${l} ${k}: 全角の記号`);
    }
  }
});
