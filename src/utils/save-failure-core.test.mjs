/**
 * B4・B5（W-05 独立検品の指摘）：保存の直前の確認（SF4）の拒否の扱い。
 * - 3つの保存の画面（ホーム〈ネイティブ・Web〉・換算の画面）で、拒否の時は汎用の「保存に失敗しました」でなく理由が分かる文
 * - Web のホームの保存に try/catch がある（拒否が未処理の reject にならない。入力を残す・成功扱いにしない）
 */
import { equal, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';

globalThis.__DEV__ = false;
register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const { isTripHomeChangedError, pickSaveFailureMessage } = await import('./save-failure-core.ts');
const { TripHomeCurrencyChangedError } = await import('../db/queries/trips-core.ts');
const { APP_LANGUAGES } = await import('../i18n/i18n-core.ts');

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const strip = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/.*$/gm, '');

test('SF4 の拒否（TripHomeCurrencyChangedError・code === trip_home_changed）だけが理由の文になる。それ以外は今までの汎用の文', () => {
  for (const reason of ['changed', 'missing']) {
    const e = new TripHomeCurrencyChangedError(reason);
    equal(isTripHomeChangedError(e), true);
    equal(pickSaveFailureMessage(e, 'generic', 'blocked'), 'blocked');
  }
  equal(pickSaveFailureMessage({ code: 'trip_home_changed' }, 'generic', 'blocked'), 'blocked');
  for (const other of [new Error('db'), null, undefined, 'trip_home_changed', 42, { code: 'other' }, { reason: 'changed' }]) {
    equal(isTripHomeChangedError(other), false, String(other));
    equal(pickSaveFailureMessage(other, 'generic', 'blocked'), 'generic', String(other));
  }
});

test('3つの保存の画面：失敗の文は pickSaveFailureMessage を通り、理由の文は homeCurrency.saveBlocked', () => {
  for (const [rel, generic] of [
    ['../app/(tabs)/index.tsx', 'home.alert.saveFailed.body'],
    ['../app/(tabs)/index.web.tsx', 'home.alert.saveFailed.body'],
    ['../app/(tabs)/converter.tsx', 'converter.alert.saveFailed.body'],
  ]) {
    const src = strip(read(rel));
    ok(
      src.includes(`pickSaveFailureMessage(e, t('${generic}'), t('homeCurrency.saveBlocked'))`),
      `${rel}：失敗の文が pickSaveFailureMessage を通らない`,
    );
  }
});

test('B4：Web のホームの保存は addEntry を try/catch で囲み、拒否で入力を消さず・成功扱いにしない', () => {
  const src = strip(read('../app/(tabs)/index.web.tsx'));
  const start = src.indexOf('async function handleSaveCandidate()');
  const body = src.slice(start, src.indexOf('\n  }\n', start));
  const iTry = body.indexOf('try {');
  const iAdd = body.indexOf('await addEntry(');
  const iCatch = body.indexOf('} catch (e) {');
  const iReset = body.indexOf("setNativeAmount('')");
  ok(iTry >= 0 && iTry < iAdd && iAdd < iCatch, 'addEntry が try の中にない');
  ok(iCatch < iReset, '入力のリセットが catch より前（拒否でも消える）');
  const catchBody = body.slice(iCatch, iReset);
  ok(/setSaveFailedMessage\(pickSaveFailureMessage\(/.test(catchBody) && /\breturn;/.test(catchBody), 'catch が失敗の文を出して return していない');
  ok(!/setNativeAmount\(''\)|setMemo\(''\)/.test(catchBody), 'catch で入力を消している');
  ok(/\{saveFailedMessage != null &&/.test(src), '失敗の文を描画していない');
});

test('辞書：homeCurrency.saveBlocked が13言語にある（空でない・「{」などの穴を持たない）', () => {
  const dir = '../i18n/dict/';
  equal(APP_LANGUAGES.length, 13);
  for (const lang of APP_LANGUAGES) {
    const src = read(`${dir}${lang}.ts`);
    const m = src.match(/'homeCurrency\.saveBlocked': '(.*)',\r?$/m);
    ok(m && m[1].length > 10, lang);
    ok(!/\{/.test(m[1]), `${lang}：穴を持たない文`);
  }
});
