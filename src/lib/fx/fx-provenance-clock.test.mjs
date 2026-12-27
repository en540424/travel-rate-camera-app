/**
 * 端末の時計が戻った時（保存した値の取得日時が、今より先）の、出所の行。日数の要る文（「{count} 日前」）を日数なしで出さない。
 * 日数はレートの日付で数え、それも無ければ「取得日時が端末の日時より先」の文にする。13 言語で、差し込みの記号が 1 つも残らない事を固定する
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

register('../proplus/ts-resolve-hook.mjs', import.meta.url);
const { describeTripProvenance, FX_KEYS } = await import('./fx-screen-core.ts');
const { describeProvenanceLines } = await import('./fx-trip-screen-core.ts');
const { describePicked } = await import('./fx-create-screen-core.ts');
const { APP_LANGUAGES, createTranslator } = await import('../../i18n/i18n-core.ts');
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');

const DAY = 86400e3;
const NOW = new Date('2026-12-27T03:00:00Z');
const ymd = (ms) => new Date(ms).toISOString().slice(0, 10);
/** `back`＝時計が戻った日数（取得日時が今より何日先か）・`rateAge`＝レートの日付が今より何日前か（負は先） */
const value = (back, rateAge) => ({ rate: 150, local: 'USD', home: 'JPY', date: ymd(NOW.getTime() - rateAge * DAY), provider: 'frankfurter', fetchedAt: new Date(NOW.getTime() + back * DAY).toISOString() });
const linesOf = (v, staleConfirmed, canFetch) => {
  const { resolved } = describeTripProvenance(
    { id: 1, base_currency: v.local, target_currency: v.home, manual_rate: 0, rate_mode: 'auto', auto_rate: v.rate, auto_rate_local: v.local, auto_rate_home: v.home, auto_rate_date: v.date, auto_rate_provider: v.provider, auto_rate_fetched_at: v.fetchedAt },
    { now: NOW, staleConfirmed },
  );
  return describeProvenanceLines(resolved, { now: NOW, staleConfirmed, canFetch });
};
const render = (language, line) => {
  const t = createTranslator(DICTIONARIES, language);
  const params = { ...line.params };
  for (const [name, key] of Object.entries(line.keyParams ?? {})) params[name] = t(key);
  return t(line.key, params);
};

test('時計が 1 日・30 日戻った × レートの日付が 1・6・10 日前／先：出所の行と作る画面の値の行に「{」が残らない（13 言語）', () => {
  let seen = 0;
  for (const back of [1, 30]) {
    for (const rateAge of [1, 6, 10, -1, -6, -10]) {
      for (const staleConfirmed of [false, true]) {
        for (const canFetch of [false, true]) {
          const v = value(back, rateAge);
          const all = [...linesOf(v, staleConfirmed, canFetch).lines];
          for (const failedRefetch of [false, true]) all.push(...describePicked({ value: v, outOfGuide: false, failedRefetch, useAuto: staleConfirmed, acceptedOld: staleConfirmed }, NOW));
          for (const language of APP_LANGUAGES) {
            for (const line of all) {
              const text = render(language, line);
              ok(!text.includes('{') && text !== line.key, `${back}/${rateAge}/${language}: ${text}`);
              seen += 1;
            }
          }
        }
      }
    }
  }
  ok(seen > 1000, `${seen}`);
});

test('古さの文：レートの日付が前ならその日数、日数が出せなければ「取得日時が先」の文。ボタンと使えるかの判定は変えない', () => {
  const notice = (r) => r.lines.filter((l) => l.key.startsWith('fx.staleNotice.'));
  // 時計が戻ったので needs_confirmation（取得日時が先）
  const old = linesOf(value(30, 10), false, true);
  deepEqual(notice(old).map((l) => [l.key, l.params]), [[FX_KEYS.noticeNeedsConfirmation, { count: 10 }]]);
  equal(old.showStaleUse, true);
  for (const rateAge of [0, -1, -10]) {
    const r = linesOf(value(30, rateAge), false, true);
    deepEqual(notice(r).map((l) => l.key), [FX_KEYS.noticeFutureFetched], `${rateAge}`);
    equal(r.showStaleUse, true, `${rateAge}`);
    equal(r.view.usable, false, `${rateAge}`);
  }
});
