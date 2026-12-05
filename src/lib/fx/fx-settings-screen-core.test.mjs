/**
 * W-10c：同意の画面・為替の設定の画面の核（`fx-settings-screen-core.ts`）と、それを支える小さな部品（`instant-text-core`・`fxTextToString` の `{time}`）の試験。
 * 式を試験の中に写さず、核が返した文のキー・並び・押せるかを、表の定める値と突き合わせる。
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';

// `.ts` の読み込み（拡張子なしの import の解決）を登録する土台
import './fx-w09-kit.test.mjs';

const S = await import('./fx-settings-screen-core.ts');
const FS = await import('./fx-screen-core.ts');
const T = await import('./fx-trip-screen-core.ts');
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');
const { APP_LANGUAGES } = await import('../../i18n/i18n-core.ts');
const FXTEXT = await import('../../i18n/fx-text.ts');
const INSTANT = await import('../../utils/instant-text-core.ts');
const { FX_KEYS } = FS;

const PLANS = ['free', 'pro', 'pro_plus'];
const CONSENTS = ['none', 'present', 'old_version'];
const DEVICES = ['native', 'web_production', 'web_dev'];
const PERIODICS = [null, true, false];
const NOW = new Date('2026-12-05T03:00:00.000Z');
const keysOf = (lines) => lines.map((l) => l.key);

const consentInput = (over = {}) => ({ enabled: true, loaded: true, busy: false, plan: 'pro_plus', consent: 'none', device: 'native', periodicUpdate: null, chosenPeriodic: null, ...over });
const settingsInput = (over = {}) => ({ enabled: true, loaded: true, plan: 'pro_plus', consent: 'present', device: 'native', periodicUpdate: true, state: null, snapshot: null, now: NOW, ...over });

/* ───────────── 同意の画面 ───────────── */

test('同意の画面：入口を出せない・読み終えていない間は、何も出さない（画面は空）', () => {
  for (const over of [{ enabled: false }, { loaded: false }, { enabled: false, loaded: true, consent: 'present' }]) {
    const v = S.describeConsentScreen(consentInput(over));
    equal(v.available, false);
    equal(v.show, false);
    equal(v.already, false);
    deepEqual(v.lines, []);
    equal(v.accept.enabled, false, '押せない');
    equal(v.periodic.shown, false);
  }
});

test('同意の画面：同意が無い時は、題・本文・参考値・使い道・使い方の限りを順に出し、「同意する」を押せる。「同意しない」の文は別', () => {
  const v = S.describeConsentScreen(consentInput({ plan: 'pro', periodicUpdate: null }));
  equal(v.available, true);
  equal(v.show, true);
  equal(v.already, false);
  equal(v.reconsent, false);
  deepEqual(keysOf(v.lines), [FX_KEYS.consentTitle, FX_KEYS.consentBody, FX_KEYS.noticeReference, FX_KEYS.noticeUsage, FX_KEYS.noticeNoAdvice]);
  equal(v.accept.enabled, true);
  equal(v.accept.label.key, FX_KEYS.consentAccept);
  equal(v.decline.label.key, FX_KEYS.consentDecline);
  equal(v.periodic.shown, false, 'Pro は定期更新の選びを出さない');
});

test('同意の画面：版が古い時は再同意の一言を題の次に足す。同意が既にある時は題と「同意済みです」だけ（説明・ボタンを出さない）', () => {
  const re = S.describeConsentScreen(consentInput({ consent: 'old_version' }));
  equal(re.show, true);
  equal(re.reconsent, true);
  deepEqual(keysOf(re.lines).slice(0, 3), [FX_KEYS.consentTitle, FX_KEYS.consentUpdated, FX_KEYS.consentBody]);
  const already = S.describeConsentScreen(consentInput({ consent: 'present' }));
  equal(already.available, true);
  equal(already.already, true);
  equal(already.show, false);
  deepEqual(keysOf(already.lines), [FX_KEYS.consentTitle, FX_KEYS.consentAlready]);
});

test('同意の画面（必須 7）：保存してある定期更新の値が無い・読めない（null）時は既定の on を見せる。保存してある値があればそれ。選んだ値が先。Pro+ 以外は出さない', () => {
  const nul = S.describeConsentScreen(consentInput({ periodicUpdate: null }));
  equal(nul.periodic.shown, true);
  equal(nul.periodic.on, true, '既定の on');
  equal(nul.periodic.label.key, FX_KEYS.consentPeriodic);
  equal(S.describeConsentScreen(consentInput({ periodicUpdate: false })).periodic.on, false, '保存してある値 off');
  equal(S.describeConsentScreen(consentInput({ periodicUpdate: true })).periodic.on, true);
  equal(S.describeConsentScreen(consentInput({ periodicUpdate: true, chosenPeriodic: false })).periodic.on, false, '選んだ値が先');
  equal(S.describeConsentScreen(consentInput({ periodicUpdate: false, chosenPeriodic: true })).periodic.on, true);
  for (const plan of ['free', 'pro']) equal(S.describeConsentScreen(consentInput({ plan, periodicUpdate: null })).periodic.shown, false, plan);
});

test('同意の画面：書き込み中は「同意する」を押せない', () => {
  equal(S.describeConsentScreen(consentInput({ busy: true })).accept.enabled, false);
  equal(S.describeConsentScreen(consentInput({ busy: false })).accept.enabled, true);
});

test('同意の画面：「同意する」に渡す選び（Pro+ だけが値を渡す。Pro は同意だけ）', () => {
  deepEqual(S.consentSaveOptions(S.describeConsentScreen(consentInput({ plan: 'pro' }))), {});
  deepEqual(S.consentSaveOptions(S.describeConsentScreen(consentInput({ plan: 'pro_plus', periodicUpdate: null }))), { periodicUpdate: true });
  deepEqual(S.consentSaveOptions(S.describeConsentScreen(consentInput({ plan: 'pro_plus', periodicUpdate: null, chosenPeriodic: false }))), { periodicUpdate: false });
});

/* ───────────── 書き込みの結果の文 ───────────── */

test('書き込みの結果（必須 3・8・12）：同意の失敗は「保存できなかった」＋「遅れて反映される場合があります」。取り消しの失敗は none_until_restart。定期更新の失敗は専用の文。成功は文なし', () => {
  const cf = S.describeSettingsWrite('consent', { ok: false, reason: 'write_failed' });
  deepEqual(keysOf(cf.lines), [FX_KEYS.consentSaveFailed, FX_KEYS.consentMayApplyLater]);
  equal(cf.failure, true);
  equal(cf.mayApplyLater, true);
  equal(cf.done, false);
  equal(cf.consentAfter, 'unchanged');
  const rf = S.describeSettingsWrite('revoke', { ok: false, reason: 'write_failed' });
  deepEqual(keysOf(rf.lines), [FX_KEYS.consentRevokeFailed]);
  equal(rf.consentAfter, 'none_until_restart');
  equal(rf.mayApplyLater, false, '取り消しの失敗には「遅れて同意が効く」は足さない');
  const pf = S.describeSettingsWrite('periodic', { ok: false, reason: 'write_failed' });
  deepEqual(keysOf(pf.lines), [FX_KEYS.consentPeriodicSaveFailed]);
  equal(pf.mayApplyLater, false);
  for (const kind of ['consent', 'revoke', 'periodic']) {
    const ok_ = S.describeSettingsWrite(kind, { ok: true });
    deepEqual(ok_.lines, []);
    equal(ok_.failure, false);
    equal(ok_.done, true);
  }
  equal(S.describeSettingsWrite('consent', { ok: true }).consentAfter, 'given');
  equal(S.describeSettingsWrite('revoke', { ok: true }).consentAfter, 'none');
  const na = S.describeSettingsWrite('periodic', { ok: false, reason: 'not_allowed' });
  deepEqual(keysOf(na.lines), [FX_KEYS.resultNeedsPlan]);
  equal(na.done, false);
});

test('書き込みの結果（必須 10）：知らない理由（旧い periodic_write_failed を含む）は、同意の失敗として扱う（専用の枝を持たない）', () => {
  const v = S.describeSettingsWrite('consent', { ok: false, reason: 'periodic_write_failed' });
  equal(v.done, false);
  equal(v.failure, true);
  deepEqual(keysOf(v.lines), [FX_KEYS.consentSaveFailed]);
  equal(v.mayApplyLater, false, 'write_failed だけが「遅れて効く」の対象');
});

/* ───────────── 設定の画面 ───────────── */

test('設定の画面：入口を出せない・読み終えていない間は何も出さない', () => {
  for (const over of [{ enabled: false }, { loaded: false }]) {
    const v = S.describeSettingsScreen(settingsInput(over));
    equal(v.available, false);
    equal(v.autoFetch.shown, false);
    equal(v.periodic.shown, false);
    deepEqual(v.statusLines, []);
    deepEqual(v.notices, []);
    deepEqual(v.attribution, []);
    equal(v.revoke.shown, false);
  }
});

test('設定の画面：同意がある Pro+ は、自動取得 on・取り消しボタン・取り消しの説明・定期更新のスイッチ・参考値/使い道/使い方の限り・出典を出す', () => {
  const v = S.describeSettingsScreen(settingsInput());
  equal(v.available, true);
  equal(v.autoFetch.shown, true);
  equal(v.autoFetch.on, true);
  equal(v.autoFetch.label.key, FX_KEYS.settingsAutoFetch);
  equal(v.revoke.shown, true);
  equal(v.revoke.label.key, FX_KEYS.settingsRevoke);
  equal(v.revokeBody.key, FX_KEYS.settingsRevokeBody);
  equal(v.periodic.shown, true);
  equal(v.periodic.control, 'switch');
  equal(v.periodic.on, true);
  equal(v.periodic.label.key, FX_KEYS.settingsPeriodic);
  deepEqual(keysOf(v.notices), [FX_KEYS.noticeReference, FX_KEYS.noticeUsage, FX_KEYS.noticeNoAdvice]);
  ok(v.attribution.length >= 1, '出典を出す');
});

test('設定の画面（必須 7）：保存してある定期更新の値が読めない（null）時は、値を出さず（on は偽・スイッチなし）、操作もさせない。理由の一言を出す。次の自動更新の時刻も作らない', () => {
  const state = { lastAttemptAt: NOW.toISOString(), lastSuccessAt: NOW.toISOString(), lastError: null, consecutiveFailures: 0, nextAutoAttemptAt: new Date(NOW.getTime() + 6 * 3600e3).toISOString(), tripUpdateFailure: null };
  const snapshot = { provider: 'frankfurter', fetchedAt: NOW.toISOString(), receivedAt: NOW.toISOString() };
  const nul = S.describeSettingsScreen(settingsInput({ periodicUpdate: null, state, snapshot }));
  equal(nul.periodic.control, 'none');
  equal(nul.periodic.on, false);
  equal(nul.periodic.hint.key, FX_KEYS.settingsPeriodicUnknown);
  ok(!keysOf(nul.statusLines).includes(FX_KEYS.settingsNextAuto), '読めない値から「次の自動更新」を作らない');
  const on = S.describeSettingsScreen(settingsInput({ periodicUpdate: true, state, snapshot }));
  equal(on.periodic.control, 'switch');
  ok(keysOf(on.statusLines).includes(FX_KEYS.settingsNextAuto), '値が分かっている on の時は出す');
  const off = S.describeSettingsScreen(settingsInput({ periodicUpdate: false, state, snapshot }));
  equal(off.periodic.control, 'switch');
  equal(off.periodic.on, false);
});

test('設定の画面：Pro は定期更新を切り替えられない（スイッチなし・Pro+ だけの一言）。同意が無い時は取り消しボタン・定期更新を出さない', () => {
  const pro = S.describeSettingsScreen(settingsInput({ plan: 'pro' }));
  equal(pro.periodic.control, 'none');
  if (pro.periodic.shown) equal(pro.periodic.hint.key, FX_KEYS.settingsPeriodicProPlusOnly);
  const none = S.describeSettingsScreen(settingsInput({ consent: 'none' }));
  equal(none.autoFetch.on, false);
  equal(none.revoke.shown, false);
  equal(none.revokeBody, null);
  equal(none.periodic.control, 'none');
});

test('設定の画面：「自動で取得する」を on にする操作は書かない・同意の画面へ進む（同意の書き込み先は同意の画面だけ）。核は書き込みの関数を持たない', () => {
  const src = Object.keys(S);
  for (const name of src) ok(!/^(save|write|revoke|set)/.test(name), `核が書き込みの名前を持つ：${name}`);
});

/* ───────────── 辞書への入り ───────────── */

test('辞書：同意・設定の画面の文は13言語に同じ形で入り、差し込む {time}・{count} が各言語の文にも入っている。再取得の間隔の文は時刻つきと時刻なしの2つ', () => {
  equal(APP_LANGUAGES.length, 13);
  const withTime = ['fx.refetch.wait', 'fx.settings.lastFetch', 'fx.settings.nextAuto'];
  for (const lang of APP_LANGUAGES) {
    for (const k of S.FX_SETTINGS_SCREEN_KEYS) {
      ok(k in DICTIONARIES[lang], `${lang} に ${k} が無い`);
      equal(typeof DICTIONARIES[lang][k], typeof DICTIONARIES.ja[k], `${lang} ${k}：形`);
    }
    for (const k of withTime) ok(String(DICTIONARIES[lang][k]).includes('{time}'), `${lang} ${k} に {time} が無い`);
    ok(!String(DICTIONARIES[lang]['fx.refetch.waitGeneric']).includes('{time}'), `${lang} fx.refetch.waitGeneric は時刻なし`);
    // 単数・複数（「N 日前の値」）：en・es・fr・de・pt・it は one/other・それ以外は other だけ。どれも {count} を持つ
    const plural = DICTIONARIES[lang]['fx.switch.toAutoStale'];
    equal(typeof plural, 'object', `${lang} toAutoStale は複数形`);
    ok(plural.other.includes('{count}'), `${lang} toAutoStale.other に {count}`);
    const hasOne = ['en', 'es', 'fr', 'de', 'pt', 'it'].includes(lang);
    equal('one' in plural, hasOne, `${lang} toAutoStale の one の有無`);
    if (hasOne) ok(plural.one.includes('{count}') || plural.one.includes('1'), `${lang} toAutoStale.one`);
  }
  // 使い方の限り・出典に当たる文（HX-3）は ja にあり、他の言語にも違う文として入る（ja のコピーのまま残らない）
  for (const lang of APP_LANGUAGES.filter((l) => l !== 'ja')) {
    equal(DICTIONARIES[lang]['fx.notice.noAdvice'] === DICTIONARIES.ja['fx.notice.noAdvice'], false, `${lang} noAdvice が ja のまま`);
    equal(DICTIONARIES[lang]['fx.consent.title'] === DICTIONARIES.ja['fx.consent.title'], false, `${lang} consent.title が ja のまま`);
  }
});

test('辞書（必須 6）：fx.staleNotice.futureFetched は13言語に入っている（設計書の「辞書に無い」は古い記述）', () => {
  for (const lang of APP_LANGUAGES) ok(typeof DICTIONARIES[lang]['fx.staleNotice.futureFetched'] === 'string' && DICTIONARIES[lang]['fx.staleNotice.futureFetched'].length > 0, lang);
});

/* ───────────── 全部の組で、文のキーが辞書の対象の中にある（5c と同じ形） ───────────── */

test('文のキーの完全性：同意・設定の画面の核を全部の組（プラン・同意・端末・定期更新の値・書き込みの結果）で動かして、返ったキーが全部 13 言語の辞書の対象（旅行の画面の分と合わせた物）の中にある', () => {
  const allowed = new Set([...T.FX_TRIP_SCREEN_KEYS, ...S.FX_SETTINGS_SCREEN_KEYS]);
  const keys = new Set();
  const collect = (v) => {
    if (v === null || v === undefined) return;
    if (typeof v === 'string') { if (v.startsWith('fx.')) keys.add(v); return; }
    if (Array.isArray(v)) { v.forEach(collect); return; }
    if (typeof v === 'object') {
      if (typeof v.key === 'string' && v.key.startsWith('fx.')) keys.add(v.key);
      if (v.keyParams) for (const x of Object.values(v.keyParams)) collect(x);
      for (const [k, x] of Object.entries(v)) if (k !== 'params') collect(x);
    }
  };
  const state = { lastAttemptAt: NOW.toISOString(), lastSuccessAt: NOW.toISOString(), lastError: null, consecutiveFailures: 0, nextAutoAttemptAt: NOW.toISOString(), tripUpdateFailure: null };
  const stateFail = { ...state, lastSuccessAt: null, lastError: 'network', consecutiveFailures: 3 };
  for (const plan of PLANS) for (const consent of CONSENTS) for (const device of DEVICES) for (const periodicUpdate of PERIODICS) {
    for (const chosenPeriodic of [null, true, false]) for (const busy of [false, true]) collect(S.describeConsentScreen(consentInput({ plan, consent, device, periodicUpdate, chosenPeriodic, busy })));
    for (const st of [null, state, stateFail]) for (const snapshot of [null, { provider: 'frankfurter', fetchedAt: NOW.toISOString(), receivedAt: NOW.toISOString() }, { provider: 'ecb', fetchedAt: NOW.toISOString(), receivedAt: NOW.toISOString() }, { provider: 'x', fetchedAt: NOW.toISOString(), receivedAt: NOW.toISOString() }]) {
      collect(S.describeSettingsScreen(settingsInput({ plan, consent, device, periodicUpdate, state: st, snapshot })));
    }
  }
  for (const kind of ['consent', 'revoke', 'periodic']) for (const outcome of [{ ok: true }, { ok: false, reason: 'write_failed' }, { ok: false, reason: 'not_allowed' }, { ok: false, reason: 'unknown_x' }]) collect(S.describeSettingsWrite(kind, outcome));
  ok(keys.size >= 20, `集めたキー ${keys.size}`);
  const outside = [...keys].filter((k) => !allowed.has(k));
  deepEqual(outside, [], `辞書の対象に入っていないキー：${outside.join(' ')}`);
  for (const k of keys) for (const lang of APP_LANGUAGES) ok(k in DICTIONARIES[lang], `${lang} に ${k}`);
});

/* ───────────── instant-text-core・fxTextToString の {time} ───────────── */

test('instant-text-core：今日・昨日・それ以前の月日の3つに分けて、端末の書き方（24 時間・12 時間）の時刻つきで出す。読めない文字列はそのまま返す', () => {
  const t = (key, params) => `${key}|${JSON.stringify(params ?? {})}`;
  const base = { now: new Date('2026-12-05T03:00:00.000Z'), t, clock: '24h', language: 'ja', offsetAt: () => 540 };
  const today = INSTANT.formatInstantText('2026-12-05T01:30:00.000Z', base);
  ok(today.startsWith('itemDetail.savedAt.today|'), today);
  ok(today.includes('10:30'), `日本時間 10:30：${today}`);
  const yesterday = INSTANT.formatInstantText('2026-12-04T01:30:00.000Z', base);
  ok(yesterday.startsWith('itemDetail.savedAt.yesterday|'), yesterday);
  const older = INSTANT.formatInstantText('2026-11-20T01:30:00.000Z', base);
  ok(older.startsWith('itemDetail.savedAt.monthDay|'), older);
  equal(INSTANT.formatInstantText('これは日時ではない', base), 'これは日時ではない');
  // 12 時間制では午前・午後の書き方になる（24 時間の「10:30」とは別の文字列）
  const h12 = INSTANT.formatInstantText('2026-12-05T01:30:00.000Z', { ...base, clock: '12h' });
  ok(h12 !== today, `12 時間制は 24 時間制と別：${h12}`);
});

test('fxTextToString：{time} は formatInstant があれば端末の書き方にして差し込む。無い時は ISO のまま（文を壊さない）。{rate} は端末の小数点', () => {
  const t = (key, params) => {
    let s = String(DICTIONARIES.ja[key]);
    if (params) for (const [k, v] of Object.entries(params)) s = s.replace(`{${k}}`, String(v));
    return s;
  };
  const text = { key: 'fx.refetch.wait', params: { time: '2026-12-05T04:00:00.000Z' } };
  const plain = FXTEXT.fxTextToString(t, text, '.');
  ok(plain.includes('2026-12-05T04:00:00.000Z'), plain);
  const shown = FXTEXT.fxTextToString(t, text, '.', (iso) => `<<${iso}>>`);
  ok(shown.includes('<<2026-12-05T04:00:00.000Z>>'), shown);
  equal(FXTEXT.fxTextToString(t, { key: 'fx.consent.title' }, '.'), DICTIONARIES.ja['fx.consent.title']);
});
