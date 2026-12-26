/**
 * 旅行の期間・日をまたぐ予定の終了の月日が、辞書（`date.monthDayShort`）の並びで出ること（GX-17）。
 *   - ja・en・ko・zh-Hans・zh-Hant の出力は、コードが `${月}/${日}` を直に組んでいた頃と1文字も変わらない
 *   - th・es・fr・de・pt・id・vi・it は、同じ画面の他の日付（`history.date.monthDay`）と月日の並びが同じ（日→月）
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const { DICTIONARIES } = await import('../i18n/dict/index.ts');
const { APP_LANGUAGES, createTranslator } = await import('../i18n/i18n-core.ts');
const { formatMonthDayShort, formatTripPeriod } = await import('./trip-period-core.ts');
const { formatEventTime } = await import('../lib/proplus/trip-events-core.ts');

const T = Object.fromEntries(APP_LANGUAGES.map((l) => [l, createTranslator(DICTIONARIES, l)]));
/** 置き換え前の直書き（settings.tsx・trip-created.tsx・trip-records.tsx の fmt と同じ） */
function oldPeriod(start, end, unset = null) {
  const fmt = (s) => {
    const [, m, d] = s.split('-');
    return m && d ? `${parseInt(m, 10)}/${parseInt(d, 10)}` : s;
  };
  if (start && end) return `${fmt(start)} – ${fmt(end)}`;
  if (start) return `${fmt(start)} –`;
  return unset;
}
/** 置き換え前の日をまたぐ予定の終了（trip-events-core.ts） */
const oldEventEnd = (endsLocal) => `${endsLocal.slice(5, 10).replace('-', '/')} ${endsLocal.slice(11, 16)}`;

const CASES = [
  ['2026-06-12', '2026-06-15'],
  ['2026-12-01', '2027-01-05'],
  ['2026-01-05', null],
  [null, null],
  [null, '2026-06-15'],
  ['2026-10-09', '2026-10-10'],
  ['2026-6', '2026-06-15'], // 月日が取れない文字列はそのまま（今までと同じ）
  ['', ''],
];

test('ja・en・ko・zh-Hans・zh-Hant：旅行の期間は直書きだった頃と1文字も同じ', () => {
  for (const lang of ['ja', 'en', 'ko', 'zh-Hans', 'zh-Hant']) {
    for (const [s, e] of CASES) equal(formatTripPeriod(s, e, T[lang]), oldPeriod(s, e), `${lang} ${s} ${e}`);
  }
  equal(formatTripPeriod('2026-06-12', '2026-06-15', T.ja), '6/12 – 6/15');
  equal(formatTripPeriod('2026-06-12', null, T.ja), '6/12 –');
  equal(formatTripPeriod(null, null, T.ja), null);
  equal(formatMonthDayShort('2026-06-12', T['zh-Hant']), '6/12');
});

test('日→月の言語（th・es・fr・pt・id・vi・it）と de：旅行の期間は日→月（de は「12.6.」）', () => {
  for (const lang of ['th', 'es', 'fr', 'pt', 'id', 'vi', 'it']) {
    equal(formatTripPeriod('2026-06-12', '2026-06-15', T[lang]), '12/6 – 15/6', lang);
    equal(formatTripPeriod('2026-06-12', null, T[lang]), '12/6 –', lang);
  }
  equal(formatTripPeriod('2026-06-12', '2026-06-15', T.de), '12.6. – 15.6.');
  equal(formatTripPeriod(null, null, T.de), null);
});

test('13言語：月日の並び（月が先か日が先か）は、同じ画面の他の日付（history.date.monthDay・date.monthDayWeekday）と同じ', () => {
  const order = (s) => {
    const m = s.indexOf('6');
    const d = s.indexOf('12');
    ok(m >= 0 && d >= 0, s);
    return m < d ? 'month-first' : 'day-first';
  };
  for (const lang of APP_LANGUAGES) {
    const short = formatMonthDayShort('2026-06-12', T[lang]);
    const long = T[lang]('history.date.monthDay', { month: 6, day: 12 });
    const withWeekday = T[lang]('date.monthDayWeekday', { month: 6, day: 12, weekday: 'X' });
    equal(order(short), order(long), `${lang}: ${short} と ${long}`);
    equal(order(short), order(withWeekday), `${lang}: ${short} と ${withWeekday}`);
    // 言語ごとの辞書のキーは補間名が月・日の両方
    ok(DICTIONARIES[lang]['date.monthDayShort'].includes('{month}') && DICTIONARIES[lang]['date.monthDayShort'].includes('{day}'), lang);
  }
});

test('日をまたぐ予定の終了（「06/15 11:30」）：ja・en・ko・zh-Hans・zh-Hant は直書きだった頃と同じ・0 埋めも同じ', () => {
  const ev = (endsLocal) => ({ startsLocal: '2026-11-21T10:00', endsLocal, allDay: false });
  for (const lang of ['ja', 'en', 'ko', 'zh-Hans', 'zh-Hant']) {
    for (const end of ['2026-11-22T01:00', '2026-12-01T23:30', '2027-01-05T00:00', '2026-06-15T11:30']) {
      const got = formatEventTime(ev(end), T[lang]);
      const expected = T[lang]('proplus.event.timeRange', { start: '10:00', end: oldEventEnd(end) });
      equal(got, expected, `${lang} ${end}`);
    }
  }
  equal(formatEventTime(ev('2026-11-22T01:00'), T.ja), '10:00〜11/22 01:00');
  equal(formatEventTime(ev('2026-06-15T11:30'), T.ja), '10:00〜06/15 11:30');
  // 同じ日なら時刻だけ・終了なしは開始だけ（言語に依らない）
  for (const lang of APP_LANGUAGES) {
    ok(formatEventTime(ev('2026-11-21T11:30'), T[lang]).includes('11:30'));
    equal(formatEventTime(ev(null), T[lang]), '10:00');
  }
});

test('日をまたぐ予定の終了：th・es・fr・pt・id・vi・it は日→月、de は「15.06.」', () => {
  const e = { startsLocal: '2026-11-21T10:00', endsLocal: '2026-06-15T11:30', allDay: false };
  for (const lang of ['th', 'es', 'fr', 'pt', 'id', 'vi', 'it']) {
    ok(formatEventTime(e, T[lang]).endsWith('15/06 11:30'), `${lang}: ${formatEventTime(e, T[lang])}`);
  }
  ok(formatEventTime(e, T.de).endsWith('15.06. 11:30'), formatEventTime(e, T.de));
});

test('画面が通る経路：期間の月日を直に組んでいない（現在の旅行のカード・trip-created・trip-records・trip-events-core）', async () => {
  const { readFileSync } = await import('node:fs');
  for (const f of ['src/components/domain/CurrentTripCard.tsx', 'src/app/trip-created.tsx', 'src/app/trip-records.tsx']) {
    const src = readFileSync(f, 'utf8');
    ok(src.includes('formatTripPeriod('), `${f}: formatTripPeriod を使っていない`);
    ok(!/parseInt\(m, 10\)\}\//.test(src), `${f}: 月/日を直に組んでいる`);
  }
  // 設定の画面は、期間の文をカードへ移した後も、月/日を直に組まない
  ok(!/parseInt\(m, 10\)\}\//.test(readFileSync('src/app/(tabs)/settings.tsx', 'utf8')), 'settings: 月/日を直に組んでいる');
  const core = readFileSync('src/lib/proplus/trip-events-core.ts', 'utf8');
  ok(core.includes("t('date.monthDayShort'") && !core.includes(".replace('-', '/')"), 'trip-events-core: 月日を直に組んでいる');
  deepEqual(Object.keys(DICTIONARIES).length, 13);
});
