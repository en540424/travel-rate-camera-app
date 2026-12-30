/**
 * GX-18 G6「日付の並び・12／24時間」の検証（設計書 §2-7・§2-8・§4-6・§6-3・INV-GX18-03・INV-GX18-08）。
 *   (A) 日付の並び：`dateOrderOf` の表・`DATE_ORDER_KEY_ALIASES`・`resolveDateKey`・辞書13言語の `date.dmy.*`（英語以外は元のキーと同じ文字列）
 *   (B) 翻訳関数：**置き換えの表が空（フラグ無効）の時、全キー × 13言語の訳が変更前と1文字も変わらない**（総当たり）。`dmy` の時だけ7キーが変わる
 *   (C) 時刻：`formatClockTime`（24時間は今の形と1440通り同じ・12時間の境目・13言語の午前午後と並び）・`formatEventTimeLocal`（24時間は `formatEventTime` と同じ）
 *   (D) 静的：画面・保存・CSV・通知の時刻の計算へ表示用の文字列が入らない
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { register } from 'node:module';
import { join, relative } from 'node:path';
import { test } from 'node:test';

register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const L = await import('./locale-date-core.ts');
const { DICTIONARIES } = await import('../i18n/dict/index.ts');
const I = await import('../i18n/i18n-core.ts');
const T = await import('../lib/proplus/trip-events-core.ts');

const SRC = join(import.meta.dirname, '..');
const lf = (s) => s.replace(/\r\n/g, '\n');
const read = (...p) => lf(readFileSync(join(SRC, ...p), 'utf8'));
const code = (s) => lf(s).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const LANGS = I.APP_LANGUAGES;
const NBSP = ' ';

function listFiles(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...listFiles(p));
    else if (/\.(ts|tsx)$/.test(name) && !/\.test\./.test(name)) out.push(p);
  }
  return out;
}

// ─── (A) 日付の並び ──────────────────────────────────────────────────────

const MONTH_FIRST = ['US', 'PR', 'VI', 'UM', 'AS', 'GU', 'MP', 'MH', 'FM', 'PW', 'PH', 'CA', 'JP', 'KR', 'CN', 'TW'];
const DMY_REGIONS = ['GB', 'IE', 'AU', 'NZ', 'IN', 'SG', 'ZA', 'DE', 'FR', 'HK', 'SA', 'AE', 'BR', 'MX', 'ES', 'IT', 'NL', 'SE', 'PL', 'TR', 'EG', 'NG', 'KE', 'PK', 'ID', 'TH', 'VN', 'MY'];

test('(A) dateOrderOf：英語だけ地域で切り替える。月/日の16地域と、地域が読めない時は default・それ以外の地域は dmy', () => {
  deepEqual([...L.MONTH_FIRST_REGIONS].sort(), [...MONTH_FIRST].sort());
  for (const r of MONTH_FIRST) equal(L.dateOrderOf('en', r), 'default', `en ${r}`);
  for (const r of DMY_REGIONS) equal(L.dateOrderOf('en', r), 'dmy', `en ${r}`);
  for (const bad of [null, undefined, '', '  ']) equal(L.dateOrderOf('en', bad), 'default', `en ${JSON.stringify(bad)}`);
  // 小文字・前後の空白も同じ地域として読む
  equal(L.dateOrderOf('en', 'gb'), 'dmy');
  equal(L.dateOrderOf('en', 'us'), 'default');
  equal(L.dateOrderOf('en', ' GB '), 'dmy');
  // 英語以外は、どの地域でも default
  for (const lang of LANGS.filter((l) => l !== 'en')) {
    for (const r of [...MONTH_FIRST, ...DMY_REGIONS, null, '']) equal(L.dateOrderOf(lang, r), 'default', `${lang} ${r}`);
  }
  // §6-3 の見本
  const samples = [['ja', 'JP', 'default'], ['en', 'US', 'default'], ['en', 'GB', 'dmy'], ['en', 'IN', 'dmy'], ['en', 'AU', 'dmy'], ['de', 'DE', 'default'], ['fr', 'FR', 'default'], ['ko', 'KR', 'default'], ['zh-Hant', 'TW', 'default'], ['en', 'DE', 'dmy'], ['ja', 'US', 'default'], ['en', 'SA', 'dmy']];
  for (const [lang, region, want] of samples) equal(L.dateOrderOf(lang, region), want, `${lang} ${region}`);
});

const ALIAS_TABLE = {
  'date.monthDayShort': 'date.dmy.monthDayShort',
  'date.monthDayWeekday': 'date.dmy.monthDayWeekday',
  'date.yearMonthDayWeekday': 'date.dmy.yearMonthDayWeekday',
  'date.yearMonth': 'date.dmy.yearMonth',
  'history.date.monthDay': 'date.dmy.historyMonthDay',
  'itemDetail.savedAt.monthDay': 'date.dmy.savedAtMonthDay',
  'aiTranslation.quota.monthRenews': 'date.dmy.quotaMonthRenews',
};
const EN_DMY = {
  'date.dmy.monthDayShort': '{day}/{month}',
  'date.dmy.monthDayWeekday': '{weekday}, {day}/{month}',
  'date.dmy.yearMonthDayWeekday': '{weekday}, {day}/{month}/{year}',
  'date.dmy.yearMonth': '{month}/{year}',
  'date.dmy.historyMonthDay': '{day}/{month}',
  'date.dmy.savedAtMonthDay': '{day}/{month} {time}',
  'date.dmy.quotaMonthRenews': 'Remaining this month: {parts} (renews {day}/{month})',
};

test('(A) DATE_ORDER_KEY_ALIASES は設計書 §4-6 の7つだけ。resolveDateKey は default なら元のキー・dmy なら表にあれば置き換え', () => {
  deepEqual({ ...L.DATE_ORDER_KEY_ALIASES }, ALIAS_TABLE);
  for (const [from, to] of Object.entries(ALIAS_TABLE)) {
    equal(L.resolveDateKey(from, 'default'), from);
    equal(L.resolveDateKey(from, 'dmy'), to);
    equal(L.resolveDateKey(to, 'dmy'), to, '置き換え先は更に置き換えない');
  }
  for (const other of ['common.ok', 'date.today', 'history.date.today', 'itemDetail.savedAt.today', 'toString', '__proto__', 'hasOwnProperty']) {
    equal(L.resolveDateKey(other, 'dmy'), other, other);
    equal(L.resolveDateKey(other, 'default'), other, other);
  }
});

test('(A) 辞書13言語に date.dmy.* の7キー：英語は設計書の値・英語以外は元のキーと同じ文字列', () => {
  for (const lang of LANGS) {
    const d = DICTIONARIES[lang];
    for (const [from, to] of Object.entries(ALIAS_TABLE)) {
      ok(Object.hasOwn(d, to), `${lang}: ${to}`);
      if (lang === 'en') equal(d[to], EN_DMY[to], `en ${to}`);
      else deepEqual(d[to], d[from], `${lang}: ${to} は ${from} と同じ文`);
      equal(typeof d[to], 'string');
    }
  }
  // 英語の dmy は、元のキーと日と月の並びだけが違う（他の文字は同じ）
  const en = DICTIONARIES.en;
  for (const [from, to] of Object.entries(ALIAS_TABLE)) {
    const swap = (s) => s.replace('{year}/{month}/{day}', '{day}/{month}/{year}').replace('{month}/{day}', '{day}/{month}').replace(/\{year\}\/\{month\}(?!\/)/, '{month}/{year}');
    equal(en[to], swap(en[from]), `${to}`);
  }
});

// ─── (B) 翻訳関数 ────────────────────────────────────────────────────────

/** 変更前の `createTranslator`（`translate` を呼ぶだけ）の写し */
const legacyCreateTranslator = (dicts, language) => (key, params) => I.translate(dicts, language, key, params);

const PARAM_SETS = [
  undefined,
  {},
  { count: 0 },
  { count: 1 },
  { count: 2 },
  { count: 5 },
  { month: 6, day: 12, year: 2026, weekday: 'Fri', time: '15:05', parts: 'x', hour: 3, minute: '05', period: 'PM', amount: '¥1,000', start: 'a', end: 'b', example: '1', value: '2' },
];

test('(B) 置き換えの表が無い時（フラグ無効）：全キー × 13言語 × 7通りの引数で、訳が変更前と1文字も変わらない（createTranslator の第3引数なし・空・undefined）', (t) => {
  const keys = Object.keys(DICTIONARIES.ja);
  let n = 0;
  for (const lang of LANGS) {
    const base = legacyCreateTranslator(DICTIONARIES, lang);
    const variants = [I.createTranslator(DICTIONARIES, lang), I.createTranslator(DICTIONARIES, lang, undefined), I.createTranslator(DICTIONARIES, lang, {})];
    for (const key of [...keys, 'no.such.key', '', 'toString', '__proto__']) {
      for (const p of PARAM_SETS) {
        const want = base(key, p);
        for (const v of variants) {
          equal(v(key, p), want, `${lang} ${key}`);
          n++;
        }
      }
    }
  }
  t.diagnostic(`置き換えの表が無い翻訳関数：${n} 通り（${keys.length + 4}キー×${LANGS.length}言語×引数${PARAM_SETS.length}×3形）で変更前と違い 0`);
});

test('(B) dmy の表を渡した時：7キーだけが日/月の並びになる（英語）。他のキー・他の言語の値は変わらない', () => {
  const date = { month: 6, day: 12, year: 2026, weekday: 'Fri', time: '15:05', parts: 'AI 3' };
  const dmy = I.createTranslator(DICTIONARIES, 'en', L.DATE_ORDER_KEY_ALIASES);
  const plain = I.createTranslator(DICTIONARIES, 'en');
  const want = {
    'date.monthDayShort': ['6/12', '12/6'],
    'date.monthDayWeekday': ['Fri, 6/12', 'Fri, 12/6'],
    'date.yearMonthDayWeekday': ['Fri, 2026/6/12', 'Fri, 12/6/2026'],
    'date.yearMonth': ['2026/6', '6/2026'],
    'history.date.monthDay': ['6/12', '12/6'],
    'itemDetail.savedAt.monthDay': ['6/12 15:05', '12/6 15:05'],
    'aiTranslation.quota.monthRenews': ['Remaining this month: AI 3 (renews 6/12)', 'Remaining this month: AI 3 (renews 12/6)'],
  };
  for (const [key, [def, swapped]] of Object.entries(want)) {
    equal(plain(key, date), def, `既定 ${key}`);
    equal(dmy(key, date), swapped, `dmy ${key}`);
  }
  for (const key of Object.keys(DICTIONARIES.en).filter((k) => !(k in ALIAS_TABLE))) {
    for (const p of [undefined, date, { count: 1 }]) equal(dmy(key, p), plain(key, p), key);
  }
  // 英語以外：dmy の表を渡しても、同じ文字列（値が元のキーと同じ）
  for (const lang of LANGS.filter((l) => l !== 'en')) {
    const a = I.createTranslator(DICTIONARIES, lang, L.DATE_ORDER_KEY_ALIASES);
    const b = I.createTranslator(DICTIONARIES, lang);
    for (const key of Object.keys(DICTIONARIES.ja)) for (const p of [undefined, date, { count: 2 }]) equal(a(key, p), b(key, p), `${lang} ${key}`);
  }
});

test('(B) 静的：createTranslator は第3引数が無い時は translate を呼ぶだけ（変更前と同じ形）。i18n-core.ts は辞書・画面を import しない', () => {
  const core = code(read('i18n', 'i18n-core.ts'));
  ok(/export function createTranslator\(dicts: Dictionaries, language: AppLanguage, keyAlias\?: Readonly<Record<string, string>>\): Translator \{\n {2}if \(!keyAlias\) return \(key, params\) => translate\(dicts, language, key, params\);\n/.test(core));
  ok(core.includes('Object.hasOwn(keyAlias, key)'));
});

// ─── (C) 時刻 ────────────────────────────────────────────────────────────

const tOf = (lang) => I.createTranslator(DICTIONARIES, lang);
const two = (n) => String(n).padStart(2, '0');

test('(C) 24時間：今の `${HH}:${MM}` と 1440 通り（全13言語・どの言語でも）同じ', (t) => {
  let n = 0;
  for (const lang of LANGS) {
    const t = tOf(lang);
    for (let h = 0; h < 24; h++) {
      for (let m = 0; m < 60; m++) {
        const old = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`; // 変更前の式
        equal(L.formatClockTime(h, m, '24h', lang, t), old);
        n++;
      }
    }
  }
  t.diagnostic(`24時間：${n} 通り（1440×${LANGS.length}言語）で今の形と違い 0`);
});

// §4-6 の辞書の値（AI の案。母語話者の確認 H-X08 の対象）
const H12 = {
  ja: ['{period}{hour}:{minute}', '午前', '午後'],
  en: ['{hour}:{minute} {period}', 'AM', 'PM'],
  ko: ['{period} {hour}:{minute}', '오전', '오후'],
  'zh-Hans': ['{period}{hour}:{minute}', '上午', '下午'],
  'zh-Hant': ['{period}{hour}:{minute}', '上午', '下午'],
  th: ['{hour}:{minute} {period}', 'AM', 'PM'],
  es: ['{hour}:{minute} {period}', `a.${NBSP}m.`, `p.${NBSP}m.`],
  fr: ['{hour}:{minute} {period}', 'AM', 'PM'],
  de: ['{hour}:{minute} {period}', 'AM', 'PM'],
  pt: ['{hour}:{minute} {period}', 'AM', 'PM'],
  id: ['{hour}:{minute} {period}', 'AM', 'PM'],
  vi: ['{hour}:{minute} {period}', 'SA', 'CH'],
  it: ['{hour}:{minute} {period}', 'AM', 'PM'],
};

test('(C) 辞書13言語の time.h12・time.period.am・time.period.pm は §4-6 の表のとおり', () => {
  for (const lang of LANGS) {
    const [h12, am, pm] = H12[lang];
    equal(DICTIONARIES[lang]['time.h12'], h12, `${lang} time.h12`);
    equal(DICTIONARIES[lang]['time.period.am'], am, `${lang} am`);
    equal(DICTIONARIES[lang]['time.period.pm'], pm, `${lang} pm`);
    for (const ph of ['{hour}', '{minute}', '{period}']) ok(DICTIONARIES[lang]['time.h12'].includes(ph), `${lang} ${ph}`);
  }
});

test('(C) 12時間：境目 0:00・0:30・11:59・12:00・12:30・13:05・23:59 × 13言語（時は ja だけ 0〜11・他は 1〜12）', () => {
  const cases = [
    [0, 0], [0, 30], [11, 59], [12, 0], [12, 30], [13, 5], [23, 59], [1, 0], [9, 5], [15, 5], [22, 0],
  ];
  for (const lang of LANGS) {
    const [tpl, am, pm] = H12[lang];
    const t = tOf(lang);
    for (const [h, m] of cases) {
      const rest = h % 12;
      const hour = lang === 'ja' ? rest : rest === 0 ? 12 : rest;
      const want = tpl.replace('{hour}', String(hour)).replace('{minute}', two(m)).replace('{period}', h < 12 ? am : pm);
      equal(L.formatClockTime(h, m, '12h', lang, t), want, `${lang} ${h}:${two(m)}`);
    }
  }
  // 設計書 §4-6 の例
  const en = tOf('en');
  const cases2 = [[0, 0, '12:00 AM'], [12, 0, '12:00 PM'], [13, 5, '1:05 PM'], [11, 59, '11:59 AM'], [23, 59, '11:59 PM'], [12, 30, '12:30 PM'], [0, 30, '12:30 AM']];
  for (const [h, m, want] of cases2) equal(L.formatClockTime(h, m, '12h', 'en', en), want);
  equal(L.formatClockTime(15, 5, '12h', 'ja', tOf('ja')), '午後3:05');
  equal(L.formatClockTime(0, 30, '12h', 'ja', tOf('ja')), '午前0:30');
  equal(L.formatClockTime(12, 0, '12h', 'ja', tOf('ja')), '午後0:00');
  equal(L.formatClockTime(15, 5, '12h', 'ko', tOf('ko')), '오후 3:05');
  equal(L.formatClockTime(15, 5, '12h', 'zh-Hant', tOf('zh-Hant')), '下午3:05');
  equal(L.formatClockTime(9, 7, '12h', 'es', tOf('es')), `9:07 a.${NBSP}m.`);
  equal(L.formatClockTime(21, 7, '12h', 'vi', tOf('vi')), '9:07 CH');
});

test('(C) 12時間：AM は 0〜11 時・PM は 12〜23 時。分は0で埋めた2桁。時は 1〜12（ja は 0〜11）に収まる', () => {
  for (const lang of LANGS) {
    const t = tOf(lang);
    const [, am, pm] = H12[lang];
    for (let h = 0; h < 24; h++) {
      const s = L.formatClockTime(h, 7, '12h', lang, t);
      ok(s.includes(h < 12 ? am : pm), `${lang} ${h}: ${s}`);
      ok(!s.includes(h < 12 ? pm : am) || am === pm, `${lang} ${h}: ${s}`);
      ok(s.includes(':07'), `${lang} ${h}: 分が2桁`);
      const hourText = /(\d{1,2}):07/.exec(s)[1];
      const hour = Number(hourText);
      if (lang === 'ja') ok(hour >= 0 && hour <= 11, `${lang} ${h}: ${s}`);
      else ok(hour >= 1 && hour <= 12, `${lang} ${h}: ${s}`);
    }
  }
});

test('(C) 不正な時・分は --:--（画面を壊さない）。clock が読めない値なら24時間', () => {
  const t = tOf('en');
  for (const [h, m] of [[-1, 0], [24, 0], [0, 60], [0, -1], [1.5, 0], [0, 0.5], [NaN, 0], [0, NaN], [Infinity, 0], ['1', 0], [null, 0], [undefined, 0]]) {
    equal(L.formatClockTime(h, m, '24h', 'en', t), '--:--', `${h}:${m}`);
    equal(L.formatClockTime(h, m, '12h', 'en', t), '--:--', `${h}:${m} 12h`);
  }
  for (const odd of [undefined, null, '', 'x', 12, '24']) equal(L.formatClockTime(15, 5, odd, 'en', t), '15:05', String(odd));
});

test('(C) formatEventTimeLocal：24時間は formatEventTime と同じ文字（13言語 × 終日・開始のみ・同じ日・日をまたぐ・欠けた値）', () => {
  const events = [
    { startsLocal: '2026-06-12T10:00', endsLocal: '2026-06-12T11:30', allDay: false },
    { startsLocal: '2026-06-12T00:00', endsLocal: '2026-06-12T23:59', allDay: false },
    { startsLocal: '2026-06-12T10:00', endsLocal: null, allDay: false },
    { startsLocal: '2026-06-12T10:00', endsLocal: undefined, allDay: false },
    { startsLocal: '2026-06-12T10:00', endsLocal: '', allDay: false },
    { startsLocal: '2026-06-12T22:00', endsLocal: '2026-06-13T01:15', allDay: false },
    { startsLocal: '2026-12-31T22:00', endsLocal: '2027-01-01T01:15', allDay: false },
    { startsLocal: '2026-06-12', endsLocal: '2026-06-12', allDay: true },
    { startsLocal: '2026-06-12T09:05', endsLocal: '2026-06-12T09:05', allDay: false },
    { startsLocal: '2026-06-12Tab:cd', endsLocal: '2026-06-12Tef:gh', allDay: false },
    { startsLocal: 'x', endsLocal: 'y', allDay: false },
    { startsLocal: '', endsLocal: '', allDay: false },
  ];
  for (const lang of LANGS) {
    const t = tOf(lang);
    for (const e of events) {
      equal(L.formatEventTimeLocal(e, t, '24h', lang), T.formatEventTime(e, t), `${lang} ${JSON.stringify(e)}`);
    }
  }
});

test('(C) formatEventTimeLocal：12時間は開始・終了の時刻だけが12時間の形になる。日をまたぐ終了の月日の並びは辞書のまま', () => {
  const en = tOf('en');
  equal(L.formatEventTimeLocal({ startsLocal: '2026-06-12T15:05', endsLocal: '2026-06-12T16:30', allDay: false }, en, '12h', 'en'), T.formatEventTime({ startsLocal: '2026-06-12T15:05', endsLocal: '2026-06-12T16:30', allDay: false }, en).replace('15:05', '3:05 PM').replace('16:30', '4:30 PM'));
  equal(L.formatEventTimeLocal({ startsLocal: '2026-06-12T00:00', endsLocal: null, allDay: false }, en, '12h', 'en'), '12:00 AM');
  const span = L.formatEventTimeLocal({ startsLocal: '2026-06-12T22:00', endsLocal: '2026-06-13T01:15', allDay: false }, en, '12h', 'en');
  ok(span.includes('10:00 PM') && span.includes('1:15 AM') && span.includes('06/13'), span);
  equal(L.formatEventTimeLocal({ startsLocal: '2026-06-12', endsLocal: null, allDay: true }, en, '12h', 'en'), en('proplus.event.allDay'));
  // 壊れた値は元の切り出しのまま
  equal(L.formatEventTimeLocal({ startsLocal: '2026-06-12Tab:cd', endsLocal: null, allDay: false }, en, '12h', 'en'), 'ab:cd');
  const ja = tOf('ja');
  equal(L.formatEventTimeLocal({ startsLocal: '2026-06-12T15:05', endsLocal: null, allDay: false }, ja, '12h', 'ja'), '午後3:05');
});

// ─── (D) 静的：表示用の文字列が保存・CSV・通知の計算へ入らない ────────────────

test('(D) 静的：locale-date-core は画面・翻訳の入口だけが使う。db・csv・保存の値・Pro+ の時刻の計算・OCR・為替・翻訳の経路は import しない', () => {
  const users = listFiles(SRC)
    .filter((f) => /locale-date-core/.test(code(readFileSync(f, 'utf8'))))
    .map((f) => relative(SRC, f).replace(/\\/g, '/'))
    .sort();
  // 画面（履歴・記録の詳細・分析・カレンダー・Pro+ の予定）と翻訳の入口（i18n/index.ts）
  // W-10c：為替の文の `{time}`（今日 15:10）を作る表示用の核 utils/instant-text-core.ts も使う（記録の詳細の formatSavedAt と同じ部品。保存・計算へは入らない）
  // PP-09-A：旅程の確認の 1 行（予定の画面と同じ時刻の文を出す部品）
  // UX-02 U8b：旅行タブのしおり（表示だけ。しおりの画面 app/proplus/trip-hub.tsx と同じ 2 つの関数）
  // PP-01：Pro+ の旅行ホーム（表示だけ。同じ 2 つの関数と時刻の文）
  for (const u of users) ok(/^(app\/|i18n\/index\.ts$|utils\/instant-text-core\.ts$|components\/proplus\/itinerary-row\.tsx$|components\/proplus\/trip-tab-plus\.tsx$|components\/proplus\/plus-home\.tsx$)/.test(u), `想定外の import 元: ${u}`);
  for (const forbidden of [/^db\//, /csv/, /save-values/, /decimal-input/, /^lib\/proplus\//, /extract-prices/, /^lib\/fx\//, /translation/, /live-text/, /^lib\/ai\//]) {
    ok(!users.some((u) => forbidden.test(u)), `${forbidden} が locale-date-core を import している`);
  }
  // 逆向き：locale-date-core は何も import しない（型だけ）
  const core = code(read('utils', 'locale-date-core.ts'));
  const imports = [...core.matchAll(/^import (type )?[^\n]*from '([^']+)';$/gm)];
  for (const m of imports) ok(m[1] === 'type ', `値の import が無い: ${m[0]}`);
});

test('(D) 静的：画面の3か所（履歴・記録の詳細・分析）と Pro+ の予定は formatClockTime／formatEventTimeLocal を通し、時刻の文字を手で組まない', () => {
  const handBuilt = /String\((?:hours|minutes|h|m)\)\.padStart\(2, '0'\)\}:\$\{String/;
  for (const f of [['app', '(tabs)', '(records)', 'history', 'index.tsx'], ['app', '(tabs)', '(records)', 'history', 'item-detail.tsx'], ['app', '(tabs)', '(records)', 'analytics.tsx']]) {
    const src = code(read(...f));
    ok(!handBuilt.test(src), `${f.join('/')}: 時刻の文字を手で組まない`);
    ok(src.includes('formatClockTime('), `${f.join('/')}: formatClockTime を通す`);
    ok(src.includes('REGION_FORMAT.clock'), `${f.join('/')}: 起動の時に決まる定数 REGION_FORMAT.clock から`);
  }
  const sched = code(read('app', 'proplus', 'schedule.tsx'));
  ok(sched.includes('formatEventTimeLocal(e, t, REGION_FORMAT.clock, language)'));
  ok(!/\bformatEventTime\(/.test(sched), '予定の表示は formatEventTimeLocal');
  // R4：言語の引数は、画面の useAppLanguage() の値（変数 language）。文字列の固定（'ja' など）にしない（履歴・記録の詳細・分析・予定の4画面とも）
  const argsOf = (src, fn) => [...src.matchAll(new RegExp(fn + String.raw`\(([^;]*?)\)(?=[;,}<\s]|$)`, 'g'))].map((m) => m[1]);
  const clockScreens = [
    [['app', '(tabs)', '(records)', 'history', 'index.tsx'], 'formatClockTime', 3],
    [['app', '(tabs)', '(records)', 'history', 'item-detail.tsx'], 'formatClockTime', 3],
    [['app', '(tabs)', '(records)', 'analytics.tsx'], 'formatClockTime', 3],
    [['app', 'proplus', 'schedule.tsx'], 'formatEventTimeLocal', 3],
  ];
  for (const [f, fn, langIndex] of clockScreens) {
    const src = code(read(...f));
    const calls = argsOf(src, fn).filter((a) => !a.includes('function'));
    ok(calls.length >= 1, `${f.join('/')}: ${fn} の呼び出しが見つからない`);
    for (const a of calls) {
      const parts = a.split(',').map((x) => x.trim());
      equal(parts[langIndex], 'language', `${f.join('/')}: ${fn} の言語の引数は変数 language（${a}）`);
      ok(!/^['"`]/.test(parts[langIndex]), `${f.join('/')}: 言語を固定の文字列にしない`);
    }
    ok(/const language = useAppLanguage\(\);/.test(src) || /language: AppLanguage/.test(src), `${f.join('/')}: language は useAppLanguage() の値（または引数）`);
  }
  // 予定の表示の元の関数は trip-events-core にある（引数は、H-X56 で終わりの時刻帯を落とせない型になった）
  ok(code(read('lib', 'proplus', 'trip-events-core.ts')).includes('export function formatEventTime(e: TripEvent | EventTimes'));
});

test('(A) 表に無い地域（未知・存在しないコード・地域の番号）は、英語の画面で日/月（H-X82 ⑦・H-GX18-6 の案 a）。日付のキーは 7 つとも日/月のキーになる', () => {
  for (const r of ['ZZ', 'QQ', 'XX', '419', '001', '150', 'zz', ' ZZ ']) {
    equal(L.dateOrderOf('en', r), 'dmy', `en ${JSON.stringify(r)}`);
    equal(L.dateOrderOf('ja', r), 'default', `ja ${JSON.stringify(r)}`);
  }
  for (const [from, to] of Object.entries(L.DATE_ORDER_KEY_ALIASES)) equal(L.resolveDateKey(from, L.dateOrderOf('en', 'ZZ')), to, from);
});
