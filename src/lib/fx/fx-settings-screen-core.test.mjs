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
// 使用中の旅行：既定は自動（定期更新が実際に動く条件）。手動・旅行なしは「次の自動更新」を出さない（小-B）
const AUTO_TRIP = { id: 1, base_currency: 'USD', target_currency: 'JPY', manual_rate: 0, rate_mode: 'auto', auto_rate: 150, auto_rate_local: 'USD', auto_rate_home: 'JPY', auto_rate_date: '2026-12-05', auto_rate_provider: 'frankfurter', auto_rate_fetched_at: new Date(NOW.getTime() - 3600e3).toISOString() };
const MANUAL_TRIP = { id: 1, base_currency: 'USD', target_currency: 'JPY', manual_rate: 150, rate_mode: null, auto_rate: null, auto_rate_local: null, auto_rate_home: null, auto_rate_date: null, auto_rate_provider: null, auto_rate_fetched_at: null };
const settingsInput = (over = {}) => ({ enabled: true, loaded: true, plan: 'pro_plus', consent: 'present', device: 'native', periodicUpdate: true, state: null, snapshot: null, now: NOW, activeTrip: AUTO_TRIP, revokeRetry: false, ...over });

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
  // 同意が既にあり、定期更新の値もある（Pro+）／Pro（定期更新の選びが無い）：「同意済みです」だけ
  for (const over of [{ plan: 'pro_plus', periodicUpdate: true }, { plan: 'pro_plus', periodicUpdate: false }, { plan: 'pro', periodicUpdate: null }]) {
    const a = S.describeConsentScreen(consentInput({ consent: 'present', ...over }));
    equal(a.already, true, JSON.stringify(over));
    equal(a.periodicSetup, false, JSON.stringify(over));
    deepEqual(a.attribution, []);
  }
  const already = S.describeConsentScreen(consentInput({ consent: 'present', periodicUpdate: true }));
  equal(already.available, true);
  equal(already.already, true);
  equal(already.show, false);
  deepEqual(keysOf(already.lines), [FX_KEYS.consentTitle, FX_KEYS.consentAlready]);
});

test('同意の画面（必須 7・2026-12-06：Pro+ の同意は常に明示の選び（H-X42 §3 の同意の管理））：Pro+ は、保存してある値の有無（null・true・false）・初めての同意・取り消しの後の再同意に依らず、定期更新を未選択（使う・使わない）から始める。既定の on のスイッチは無い。選んだ値が先。Pro・無料版は選びを出さない', () => {
  for (const periodicUpdate of [null, false, true]) {
    const v = S.describeConsentScreen(consentInput({ periodicUpdate }));
    const label = String(periodicUpdate);
    equal(v.periodic.shown, true, label);
    equal(v.periodic.label.key, FX_KEYS.consentPeriodic, label);
    equal(v.periodic.on, false, `未選択（on と見せない）：${label}`);
    ok(v.explicitPeriodic !== null, `明示の選び：${label}`);
    equal(v.explicitPeriodic.chosen, false, label);
    equal(v.accept.enabled, false, `選ぶまで押せない：${label}`);
  }
  equal(S.describeConsentScreen(consentInput({ periodicUpdate: true, chosenPeriodic: false })).periodic.on, false, '選んだ値が先');
  equal(S.describeConsentScreen(consentInput({ periodicUpdate: false, chosenPeriodic: true })).periodic.on, true);
  for (const plan of ['free', 'pro']) {
    const v = S.describeConsentScreen(consentInput({ plan, periodicUpdate: null }));
    equal(v.periodic.shown, false, plan);
    equal(v.explicitPeriodic, null, plan);
  }
});

test('同意の画面：書き込み中は「同意する」を押せない（Pro+ は選んだ後の話。選ぶ前は書き込み中でなくても押せない）（2026-12-06：Pro+ の同意は常に明示の選び（H-X42 §3 の同意の管理））', () => {
  equal(S.describeConsentScreen(consentInput({ plan: 'pro', busy: true })).accept.enabled, false);
  equal(S.describeConsentScreen(consentInput({ plan: 'pro', busy: false })).accept.enabled, true);
  equal(S.describeConsentScreen(consentInput({ chosenPeriodic: true, busy: true })).accept.enabled, false);
  equal(S.describeConsentScreen(consentInput({ chosenPeriodic: true, busy: false })).accept.enabled, true);
  equal(S.describeConsentScreen(consentInput({ busy: false })).accept.enabled, false, '2026-12-06：Pro+ の同意は常に明示の選び（H-X42 §3 の同意の管理）：選ぶ前は押せない');
});

test('同意の画面：「同意する」に渡す選び（Pro+ だけが、選んだ値を渡す。Pro は同意だけ）。選ぶまで「同意する」は押せないので、選んでいない値（既定の on）が書かれる道は無い（2026-12-06：Pro+ の同意は常に明示の選び（H-X42 §3 の同意の管理））', () => {
  deepEqual(S.consentSaveOptions(S.describeConsentScreen(consentInput({ plan: 'pro' }))), {});
  for (const chosen of [true, false]) deepEqual(S.consentSaveOptions(S.describeConsentScreen(consentInput({ plan: 'pro_plus', periodicUpdate: null, chosenPeriodic: chosen }))), { periodicUpdate: chosen });
  const unchosen = S.describeConsentScreen(consentInput({ plan: 'pro_plus', periodicUpdate: null }));
  equal(unchosen.accept.enabled, false, '2026-12-06：Pro+ の同意は常に明示の選び（H-X42 §3 の同意の管理）：未選択では押せない');
  ok(S.consentSaveOptions(unchosen).periodicUpdate !== true, '未選択のまま on を渡さない');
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
  // 小-8：定期更新の not_allowed（Pro+ でなくなった）は「定期更新は Pro+ だけ」。同意・取り消しの not_allowed は従来どおり「自動取得は Pro 以上」
  const na = S.describeSettingsWrite('periodic', { ok: false, reason: 'not_allowed' }, true);
  deepEqual(keysOf(na.lines), [FX_KEYS.settingsPeriodicProPlusOnly]);
  // Pro+ の門が閉じている間は、文を出さない（「Pro 以上」にも落とさない。質問票 74-7）
  deepEqual(S.describeSettingsWrite('periodic', { ok: false, reason: 'not_allowed' }).lines, []);
  equal(na.done, false);
  equal(na.failure, false);
  for (const kind of ['consent', 'revoke']) deepEqual(keysOf(S.describeSettingsWrite(kind, { ok: false, reason: 'not_allowed' }).lines), [FX_KEYS.resultNeedsPlan], kind);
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
  equal(nul.periodic.hint.key, FX_KEYS.settingsPeriodicUnset);
  ok(!keysOf(nul.statusLines).includes(FX_KEYS.settingsNextAuto), '読めない値から「次の自動更新」を作らない');
  const on = S.describeSettingsScreen(settingsInput({ periodicUpdate: true, state, snapshot }));
  equal(on.periodic.control, 'switch');
  ok(keysOf(on.statusLines).includes(FX_KEYS.settingsNextAuto), '値が分かっている on の時は出す');
  const off = S.describeSettingsScreen(settingsInput({ periodicUpdate: false, state, snapshot }));
  equal(off.periodic.control, 'switch');
  equal(off.periodic.on, false);
});

test('設定の画面：Pro は定期更新を切り替えられない（スイッチなし・Pro+ だけの一言）。同意が無い時は取り消しボタン・定期更新を出さない', () => {
  const pro = S.describeSettingsScreen(settingsInput({ plan: 'pro', proPlusOpen: true }));
  equal(pro.periodic.control, 'none');
  if (pro.periodic.shown) equal(pro.periodic.hint.key, FX_KEYS.settingsPeriodicProPlusOnly);
  for (const closed of [{}, { proPlusOpen: false }]) equal(S.describeSettingsScreen(settingsInput({ plan: 'pro', ...closed })).periodic.hint, null, JSON.stringify(closed));
  const none = S.describeSettingsScreen(settingsInput({ consent: 'none' }));
  equal(none.autoFetch.on, false);
  equal(none.revoke.shown, false);
  equal(none.revokeBody, null);
  equal(none.periodic.control, 'none');
  // 中-4 K15：スイッチを出さない時（同意が無い）は、保存してある値が on でも「on」と見せない（画面からは見えない値＝核の試験で固定する）
  equal(S.describeSettingsScreen(settingsInput({ consent: 'none', periodicUpdate: true })).periodic.on, false);
  equal(S.describeSettingsScreen(settingsInput({ plan: 'pro', periodicUpdate: true })).periodic.on, false);
  equal(S.describeSettingsScreen(settingsInput({ periodicUpdate: true })).periodic.on, true, 'スイッチがあれば保存してある値');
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

/* ───────────── W-10c 検品の対応（中-2・中-4・中-5・中-6・小-3・小-5・小-6・小-8） ───────────── */

const SCHED = await import('./fx-schedule-core.ts');
const CONFIG = await import('../../config/fx.ts');
const HOUR = 3600e3;
const at = (ms) => new Date(NOW.getTime() + ms).toISOString();
const stateOf = (over = {}) => ({ lastAttemptAt: null, lastSuccessAt: null, lastError: null, consecutiveFailures: 0, nextAutoAttemptAt: null, tripUpdateFailure: null, ...over });
const SNAP = { provider: 'frankfurter', fetchedAt: NOW.toISOString(), receivedAt: NOW.toISOString() };

test('同意の画面（中-5 a）：説明を出す時は出典（Frankfurter・ECB）を出す。同意済み・入口が出せない時は出さない', () => {
  for (const over of [{}, { plan: 'pro' }, { consent: 'old_version' }]) {
    const v = S.describeConsentScreen(consentInput(over));
    deepEqual(keysOf(v.attribution), [FX_KEYS.attributionFrankfurter, FX_KEYS.attributionEcb], JSON.stringify(over));
  }
  deepEqual(S.describeConsentScreen(consentInput({ enabled: false })).attribution, []);
  deepEqual(S.describeConsentScreen(consentInput({ consent: 'present', periodicUpdate: true })).attribution, []);
});

test('同意の画面（中-6 H-2）：同意は済んでいて定期更新が未設定の Pro+ は、説明と選び（未選択から）をもう一度出す。再同意の一言は出さない。Pro・値がある時は出さない', () => {
  const v = S.describeConsentScreen(consentInput({ consent: 'present', plan: 'pro_plus', periodicUpdate: null }));
  equal(v.show, true);
  equal(v.already, false);
  equal(v.periodicSetup, true);
  equal(v.reconsent, false);
  // 同意の画面をそのまま見せない（小-D）：題・説明は「定期更新の設定」。「同意しない」の代わりに「キャンセル」・「同意する」の代わりに「定期更新を設定する」
  deepEqual(keysOf(v.lines), [FX_KEYS.consentPeriodicTitle, FX_KEYS.consentPeriodicBody]);
  equal(v.accept.label.key, FX_KEYS.settingsPeriodicSetup);
  equal(v.decline.label.key, 'common.cancel');
  deepEqual(v.attribution, []);
  equal(v.periodic.shown, true);
  // Human の決定（2026-12-05）：「定期更新を設定する」も明示の選び＝未選択から始め、選ぶまで押せない
  equal(v.periodic.on, false, '未選択（既定の on にしない）');
  equal(v.explicitPeriodic.chosen, false);
  equal(v.accept.enabled, false, '選ぶまで押せない');
  const picked = S.describeConsentScreen(consentInput({ consent: 'present', periodicUpdate: null, chosenPeriodic: true }));
  equal(picked.accept.enabled, true);
  deepEqual(S.consentSaveOptions(picked), { periodicUpdate: true }, '同意と定期更新を1回で書く');
  equal(S.consentSaveOptions(S.describeConsentScreen(consentInput({ consent: 'present', periodicUpdate: null, chosenPeriodic: false }))).periodicUpdate, false, '選んだ値');
  for (const over of [{ plan: 'pro' }, { periodicUpdate: true }, { periodicUpdate: false }]) {
    equal(S.describeConsentScreen(consentInput({ consent: 'present', periodicUpdate: null, ...over })).periodicSetup, false, JSON.stringify(over));
  }
  // 同意が無い時・版が古い時は、従来どおり（periodicSetup ではない）
  for (const consent of ['none', 'old_version']) {
    const c = S.describeConsentScreen(consentInput({ consent, periodicUpdate: null }));
    equal(c.periodicSetup, false, consent);
    // 同意の画面のまま：「同意しない」・本文・出典
    equal(c.decline.label.key, FX_KEYS.consentDecline, consent);
    equal(c.accept.label.key, FX_KEYS.consentAccept, consent);
    ok(keysOf(c.lines).includes(FX_KEYS.consentBody), consent);
    equal(c.attribution.length, 2, consent);
  }
});

test('設定の画面（中-6 H-2）：定期更新が未設定（null）の Pro+ は「設定されていません」の一言と「定期更新を設定する」を出す（スイッチは出さない）。値がある・Pro・同意なしでは出さない', () => {
  const v = S.describeSettingsScreen(settingsInput({ periodicUpdate: null }));
  equal(v.periodic.control, 'none');
  equal(v.periodic.hint.key, FX_KEYS.settingsPeriodicUnset);
  equal(v.periodic.setup.shown, true);
  equal(v.periodic.setup.label.key, FX_KEYS.settingsPeriodicSetup);
  for (const over of [{ periodicUpdate: true }, { periodicUpdate: false }, { plan: 'pro' }, { consent: 'none' }]) {
    const w = S.describeSettingsScreen(settingsInput({ periodicUpdate: null, ...over, ...('periodicUpdate' in over ? {} : {}) }));
    equal(w.periodic.setup.shown, false, JSON.stringify(over));
    equal(w.periodic.setup.label, null);
  }
  equal(S.describeSettingsScreen(settingsInput({ enabled: false })).periodic.setup.shown, false);
});

test('設定の画面（中-4 K1〜K4・K6）：最後の取得・取得元・状態・プランの注・出典（Frankfurter と ECB の両方）の行を、状態に合わせて出す', () => {
  const ok_ = stateOf({ lastAttemptAt: at(-HOUR), lastSuccessAt: at(-HOUR) });
  const v = S.describeSettingsScreen(settingsInput({ state: ok_, snapshot: SNAP }));
  const last = v.statusLines.find((l) => l.key === FX_KEYS.settingsLastFetch);
  deepEqual(last.params, { time: at(-HOUR) }, '最後の取得：最後の成功の日時');
  const prov = v.statusLines.find((l) => l.key === FX_KEYS.settingsProvider);
  ok(typeof prov.keyParams.provider === 'string' && prov.keyParams.provider.startsWith('fx.'), '取得元は辞書のキー');
  ok(keysOf(v.statusLines).includes(FX_KEYS.settingsStatusOk), '状態：取得できている');
  // 取得元は出所ごとに違う
  const ecb = S.describeSettingsScreen(settingsInput({ state: ok_, snapshot: { ...SNAP, provider: 'ecb' } }));
  const provEcb = ecb.statusLines.find((l) => l.key === FX_KEYS.settingsProvider);
  ok(provEcb.keyParams.provider !== prov.keyParams.provider, '出所が違えば取得元の行も違う');
  // 状態：失敗が続く・一度も取れていない
  const failed = S.describeSettingsScreen(settingsInput({ state: stateOf({ lastError: 'network', consecutiveFailures: 2 }), snapshot: SNAP }));
  ok(keysOf(failed.statusLines).includes(FX_KEYS.settingsStatusFailed));
  const none = S.describeSettingsScreen(settingsInput({ state: stateOf(), snapshot: null }));
  ok(keysOf(none.statusLines).includes(FX_KEYS.settingsStatusNone));
  ok(!keysOf(none.statusLines).includes(FX_KEYS.settingsLastFetch), '一度も成功していなければ「最後の取得」の行は無い');
  ok(!keysOf(none.statusLines).includes(FX_KEYS.settingsProvider), 'スナップショットが無ければ取得元の行は無い');
  // 同意が無い・Pro は、この行を出さない
  for (const over of [{ consent: 'none' }, { plan: 'pro' }]) deepEqual(S.describeSettingsScreen(settingsInput({ state: ok_, snapshot: SNAP, ...over })).statusLines, [], JSON.stringify(over));
  // プランの注：Pro で定期更新の設定が残っている時
  equal(S.describeSettingsScreen(settingsInput({ plan: 'pro', periodicUpdate: true })).planNotice.key, FX_KEYS.settingsPeriodicStopped);
  equal(S.describeSettingsScreen(settingsInput({ plan: 'pro', periodicUpdate: false })).planNotice, null);
  equal(S.describeSettingsScreen(settingsInput({ plan: 'pro_plus' })).planNotice, null);
  // 出典：Frankfurter と ECB の両方（どちらの出所にも当たる）
  deepEqual(keysOf(v.attribution), [FX_KEYS.attributionFrankfurter, FX_KEYS.attributionEcb]);
  // 取り消しの説明
  equal(v.revokeBody.key, FX_KEYS.settingsRevokeBody);
});

test('設定の画面（小-6）：「次の自動更新」は定期更新が on の時の目安：最後の成功から12時間と失敗の後の間隔の遅い方。これから先の時刻だけ出す。過ぎた時刻・読めない値・時計が戻った跡は出さない', () => {
  const nextOf = (state, over = {}) => S.describeSettingsScreen(settingsInput({ state, snapshot: SNAP, ...over })).statusLines.find((l) => l.key === FX_KEYS.settingsNextAuto);
  const twelve = CONFIG.FX_SCHEDULE.periodicMinAgeMs;
  // 失敗の無い普通の状態：最後の成功の12時間後
  deepEqual(nextOf(stateOf({ lastSuccessAt: at(-3 * HOUR) })).params, { time: at(twelve - 3 * HOUR) });
  // 最後の成功が12時間以上前で、間隔の制限も無い：次に開いた時に試す（時刻は出さない）
  equal(nextOf(stateOf({ lastSuccessAt: at(-13 * HOUR) })), undefined);
  equal(nextOf(stateOf()), undefined, '一度も成功していなければ制限が無い');
  // 失敗の後：間隔の方が遅ければ間隔。12時間の方が遅ければ12時間
  deepEqual(nextOf(stateOf({ lastSuccessAt: at(-20 * HOUR), nextAutoAttemptAt: at(2 * HOUR), lastError: 'network', consecutiveFailures: 1 })).params, { time: at(2 * HOUR) });
  deepEqual(nextOf(stateOf({ lastSuccessAt: at(-1 * HOUR), nextAutoAttemptAt: at(2 * HOUR) })).params, { time: at(twelve - HOUR) });
  // 過ぎた間隔は出さない
  equal(nextOf(stateOf({ nextAutoAttemptAt: at(-HOUR), lastError: 'network', consecutiveFailures: 1 })), undefined);
  // 失敗の間隔の最大（24時間）より先は、時計が戻った跡として無視する
  equal(nextOf(stateOf({ nextAutoAttemptAt: at(30 * HOUR), lastError: 'network', consecutiveFailures: 1 })), undefined);
  // 未来の最後の成功（端末の時計のずれ）は制限にしない
  equal(nextOf(stateOf({ lastSuccessAt: at(5 * HOUR) })), undefined);
  // 読めない時刻
  equal(nextOf(stateOf({ lastSuccessAt: 'これは日時ではない', nextAutoAttemptAt: 'x' })), undefined);
  // 定期更新が off・未設定・状態なし・Pro・同意なし：出さない
  for (const over of [{ periodicUpdate: false }, { periodicUpdate: null }, { plan: 'pro' }, { consent: 'none' }]) equal(nextOf(stateOf({ lastSuccessAt: at(-HOUR) }), over), undefined, JSON.stringify(over));
  // 小-B：使用中の旅行が自動でない（手動・旅行なし）なら、定期更新は通信しないので出さない
  for (const activeTrip of [MANUAL_TRIP, null]) equal(nextOf(stateOf({ lastSuccessAt: at(-HOUR) }), { activeTrip }), undefined, activeTrip === null ? '旅行なし' : '手動の旅行');
  ok(nextOf(stateOf({ lastSuccessAt: at(-HOUR) }), { activeTrip: AUTO_TRIP }) !== undefined, '自動の旅行なら出す');
  equal(S.describeSettingsScreen(settingsInput({ state: null, snapshot: SNAP })).statusLines.find((l) => l.key === FX_KEYS.settingsNextAuto), undefined);
});

test('nextPeriodicAttemptAtMs（小-6）：自動の契機の `shouldFetch` と同じ規則（時計が戻った跡が無い範囲）。返した時刻の1ミリ秒前は通信しない・その時刻は通信してよい（制限が無ければ常に通信してよい）', () => {
  const consent = { version: CONFIG.FX_CONSENT_VERSION, acceptedAt: NOW.toISOString() };
  const ok_ = (state, now) => SCHED.shouldFetch('launch', { tier: 'pro_plus', settings: { consent, periodicUpdate: true }, state, snapshot: null, activeTripAuto: true, now: new Date(now) });
  const states = [
    stateOf(),
    stateOf({ lastSuccessAt: at(-3 * HOUR) }),
    stateOf({ lastSuccessAt: at(-13 * HOUR) }),
    stateOf({ lastSuccessAt: at(-20 * HOUR), nextAutoAttemptAt: at(2 * HOUR) }),
    stateOf({ lastSuccessAt: at(-1 * HOUR), nextAutoAttemptAt: at(2 * HOUR) }),
    stateOf({ nextAutoAttemptAt: at(-HOUR) }),
    stateOf({ nextAutoAttemptAt: at(30 * HOUR) }),
    stateOf({ lastSuccessAt: at(5 * HOUR) }),
    stateOf({ lastSuccessAt: 'x', nextAutoAttemptAt: 'y' }),
  ];
  let withTime = 0;
  for (const state of states) {
    const nowMs = NOW.getTime();
    const t = SCHED.nextPeriodicAttemptAtMs(state, nowMs);
    if (t === null) { equal(ok_(state, nowMs), true, `制限なし：${JSON.stringify(state)}`); continue; }
    if (t <= nowMs) { equal(ok_(state, nowMs), true, `過ぎている：${JSON.stringify(state)}`); continue; }
    withTime += 1;
    equal(ok_(state, t - 1), false, `1ms 前は通信しない：${JSON.stringify(state)}`);
    equal(ok_(state, t), true, `その時刻は通信してよい：${JSON.stringify(state)}`);
  }
  ok(withTime >= 3, `時刻が出る組が足りている：${withTime}`);
  equal(SCHED.nextPeriodicAttemptAtMs(stateOf(), Number.NaN), null, '今が不正なら null');
});

test('isSettingsNoticeStale（中-2・小-3）：最後の書き込みの文が、読み直した状態と食い違う時だけ消す（文は変えない）', () => {
  const base = (over = {}) => ({ kind: 'revoke', failure: true, periodicBefore: true, proPlusOnly: false, ...over });
  const now = (over = {}) => ({ consent: 'none', periodicUpdate: true, periodicControl: 'switch', consentUnreadable: false, ...over });
  // 取り消しの失敗：同意が「なし」のうちは出す。同意し直して「あり」になったら消す
  equal(S.isSettingsNoticeStale(base(), now({ consent: 'none' })), false);
  equal(S.isSettingsNoticeStale(base(), now({ consent: 'present' })), true);
  equal(S.isSettingsNoticeStale(base(), now({ consent: 'old_version' })), false);
  equal(S.isSettingsNoticeStale(base({ failure: false }), now({ consent: 'present' })), false, '失敗でない文（空）は食い違わない');
  // 定期更新の失敗：同意があり、値が書く前のまま
  const p = (over) => base({ kind: 'periodic', ...over });
  equal(S.isSettingsNoticeStale(p(), now({ consent: 'present', periodicUpdate: true })), false);
  equal(S.isSettingsNoticeStale(p(), now({ consent: 'present', periodicUpdate: false })), true, '値が変わった（遅れて書き込みが届いた・別の道で変わった）');
  equal(S.isSettingsNoticeStale(p(), now({ consent: 'present', periodicUpdate: null })), true, '値が読めなくなった');
  equal(S.isSettingsNoticeStale(p(), now({ consent: 'none', periodicUpdate: true })), true, '同意が無くなった');
  equal(S.isSettingsNoticeStale(p({ periodicBefore: false }), now({ consent: 'present', periodicUpdate: false })), false);
  // 「定期更新は Pro+ だけ」：Pro+ に戻って切り替えられるようになったら消す（値の変化は関係しない）
  const q = (over) => p({ failure: false, proPlusOnly: true, ...over });
  equal(S.isSettingsNoticeStale(q(), now({ consent: 'present', periodicControl: 'none' })), false);
  equal(S.isSettingsNoticeStale(q(), now({ consent: 'present', periodicControl: 'switch' })), true);
  equal(S.isSettingsNoticeStale(q(), now({ consent: 'none', periodicControl: 'none' })), true, '同意が無くなった');
  // 小-A：置き場が読めない時は、どの文も消さない（「読めない」を「同意なし」「値が変わった」と丸めない）
  for (const unreadable of [{ consent: 'none', periodicUpdate: null, periodicControl: 'none' }, { consent: 'present', periodicUpdate: null, periodicControl: 'none' }]) {
    for (const b of [base(), p(), p({ periodicBefore: false }), q()]) equal(S.isSettingsNoticeStale(b, now({ ...unreadable, consentUnreadable: true })), false, JSON.stringify([b, unreadable]));
  }
  // 読めている時は、同じ状態なら消す（読めない時だけの例外）
  equal(S.isSettingsNoticeStale(p(), now({ consent: 'none', periodicUpdate: null, periodicControl: 'none', consentUnreadable: false })), true);
});

test('設定の画面（小-E）：取り消しの失敗の文を出している間（revokeRetry）は、同意が無くても「同意を取り消す」を出し直す。それ以外で同意が無い時は出さない', () => {
  const retry = S.describeSettingsScreen(settingsInput({ consent: 'none', revokeRetry: true }));
  equal(retry.revoke.shown, true);
  equal(retry.revoke.label.key, FX_KEYS.settingsRevoke);
  equal(retry.autoFetch.on, false, '同意は読み直した結果のまま（このアプリが動いている間は同意なし）');
  equal(retry.revokeBody, null, '取り消しの説明は同意がある時だけ');
  equal(S.describeSettingsScreen(settingsInput({ consent: 'none', revokeRetry: false })).revoke.shown, false);
  equal(S.describeSettingsScreen(settingsInput({ consent: 'present', revokeRetry: false })).revoke.shown, true, '同意がある時は従来どおり');
  equal(S.describeSettingsScreen(settingsInput({ enabled: false, consent: 'none', revokeRetry: true })).revoke.shown, false, '入口が出せない間は出さない');
});

test('辞書（中-5 b・c）：ECB の出典の文は GX-14 §3 案1 の予備の文（ja は一字一句そのまま）。同意の本文は固定の同じアドレス・利用者を識別する値は送らない・IP アドレスが届く事を、13言語とも言う', () => {
  equal(DICTIONARIES.ja['fx.attribution.ecb'], '為替レート：欧州中央銀行（ECB）の参照レートをもとに、本アプリが計算した参考レートです。ECB の参照レートは ECB のウェブサイトで無料で入手できます。');
  for (const lang of APP_LANGUAGES) {
    const ecb = DICTIONARIES[lang]['fx.attribution.ecb'];
    ok(/ECB|BCE|EZB/.test(ecb), `${lang}：ECB を出典に挙げる`);
    ok(ecb.length >= 50, `${lang}：出典・加工した旨・無料で入手できる旨の長さがある：${ecb.length}`);
    // 小-C：GX-14 §3 案1 の予備の文は、ECB の名前（出典）・加工した旨・無料で入手できる旨の3つを言う。前の短い形（「為替データ：ECB の参照レート」＝ECB を1回だけ挙げる）に戻すと落ちる。
    // どの言語も、略称（ECB・BCE・EZB）を3回言う：出典の名前と、「ECB の参照レート」「ECB のウェブサイト」
    const acronym = lang === 'de' ? 'EZB' : ['es', 'fr', 'pt', 'it'].includes(lang) ? 'BCE' : 'ECB';
    ok(ecb.split(acronym).length - 1 >= 3, `${lang}：${acronym} を3回言う（出典・加工した旨・無料で入手できる旨）：${ecb}`);
    ok(!/^(Exchange rate data|為替データ|Datos|Données|Wechselkursdaten)/.test(ecb), `${lang}：前の短い形ではない`);
    const body = DICTIONARIES[lang]['fx.consent.body'];
    ok(body.includes('IP'), `${lang}：IP アドレスが届く事を言う`);
    ok(body.includes('Frankfurter'), `${lang}：通信先（中継または Frankfurter）を言う`);
  }
  ok(!DICTIONARIES.ja['fx.consent.body'].includes('通貨の組み合わせなどの情報'), '旧い「通貨の組み合わせなどを送る」は言わない');
});

test('辞書（小-5）：{time} は、文頭か「：」の後に置く（「今日 15:10」「Today 15:10」の形を、文の途中の「after」などの後に入れない）。13言語', () => {
  const OK = /(^|[:：]\s*)\{time\}/;
  for (const lang of APP_LANGUAGES) {
    for (const key of ['fx.refetch.wait', 'fx.settings.lastFetch', 'fx.settings.nextAuto']) {
      const text = String(DICTIONARIES[lang][key]);
      equal(text.split('{time}').length, 2, `${lang} ${key}：{time} は1つ`);
      ok(OK.test(text), `${lang} ${key}：{time} が文の途中にある：${text}`);
    }
  }
});
