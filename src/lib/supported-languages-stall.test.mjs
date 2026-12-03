/**
 * 端末の対応言語の読みが「返らない」時（GX-09 E2）。進行中の読みが一定の時間を超えて返っていなければ、次に画面を開いた時に読み直しを始める。
 * 古い読みが後から返っても、新しい読みの結果を上書きしない（世代）。読めた一覧は、後から返った失敗で捨てない。
 * 時刻は引数で渡す（偽の時計）。試験の出力は t.diagnostic だけ（標準出力へ直接書かない）。
 */
import { deepEqual, equal, notEqual, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';

globalThis.__DEV__ = false;
register('./proplus/ts-resolve-hook.mjs', import.meta.url);

const { createSupportedLanguagesStore, SUPPORTED_LANGUAGES_READ_STALL_MS } = await import('./supported-languages-store.ts');
const { shouldReloadSupportedLanguages } = await import('./translation-plan-core.ts');

const OK_ENV = { osSupported: true, supportedLanguages: ['ja', 'en', 'ko'] };
const OK_ENV_2 = { osSupported: true, supportedLanguages: ['en', 'fr'] };
const EMPTY_ENV = { osSupported: true, supportedLanguages: [] };

/** 呼ぶたびに、手で終わらせる読みを作る。resolve/reject を取り出せる */
function manualRead() {
  const calls = [];
  const read = () =>
    new Promise((resolve, reject) => {
      calls.push({ resolve, reject });
    });
  return { read, calls };
}
function clock(start = 1_000) {
  const state = { t: start };
  return { now: () => state.t, advance: (ms) => (state.t += ms), state };
}
const jaShould = (snapshot) => shouldReloadSupportedLanguages(snapshot, 'ja', false);
const tick = async () => {
  for (let i = 0; i < 6; i += 1) await new Promise((resolve) => setImmediate(resolve));
};

test('定数は1か所・10秒', () => {
  equal(SUPPORTED_LANGUAGES_READ_STALL_MS, 10_000);
  const source = readFileSync(new URL('./supported-languages-store.ts', import.meta.url), 'utf8');
  equal([...source.matchAll(/10_000|10000/g)].length, 1);
});

test('最初の読みが返らない：時間の前に開いても読み直さない（重ねない）・時間を過ぎて開くと読み直す', async () => {
  const fake = manualRead();
  const clk = clock();
  const store = createSupportedLanguagesStore(fake.read, clk.now);
  void store.load();
  equal(fake.calls.length, 1);
  clk.advance(SUPPORTED_LANGUAGES_READ_STALL_MS - 1);
  void store.reloadIfNeeded(jaShould);
  equal(fake.calls.length, 1, '10秒の1ミリ秒前は読み直さない');
  clk.advance(1);
  const second = store.reloadIfNeeded(jaShould);
  equal(fake.calls.length, 2, '10秒で読み直す');
  fake.calls[1].resolve(OK_ENV);
  const settled = await second;
  deepEqual(settled.supported, OK_ENV.supportedLanguages);
  equal(store.getSnapshot(), settled);
  // 読み直しの後はまた通常（読めた一覧がある時は読み直さない）
  void store.reloadIfNeeded(jaShould);
  equal(fake.calls.length, 2);
});

test('古い読みが後から成功で返っても、新しい読みの結果を上書きしない（世代）', async () => {
  const fake = manualRead();
  const clk = clock();
  const store = createSupportedLanguagesStore(fake.read, clk.now);
  void store.load();
  clk.advance(SUPPORTED_LANGUAGES_READ_STALL_MS);
  const second = store.reloadIfNeeded(jaShould);
  fake.calls[1].resolve(OK_ENV);
  await second;
  const snapshot = store.getSnapshot();
  let notified = 0;
  store.subscribe(() => {
    notified += 1;
  });
  fake.calls[0].resolve(OK_ENV_2);
  await tick();
  equal(store.getSnapshot(), snapshot, '参照も変わらない');
  deepEqual(store.getSnapshot().supported, OK_ENV.supportedLanguages);
  equal(notified, 0);
});

test('古い読みが後から失敗で返っても、新しい読みの結果（成功）を上書きしない', async () => {
  const fake = manualRead();
  const clk = clock();
  const store = createSupportedLanguagesStore(fake.read, clk.now);
  void store.load();
  clk.advance(SUPPORTED_LANGUAGES_READ_STALL_MS + 5);
  const second = store.reloadIfNeeded(jaShould);
  fake.calls[1].resolve(OK_ENV);
  await second;
  fake.calls[0].reject(new Error('late failure'));
  await tick();
  deepEqual(store.getSnapshot(), { ready: true, supported: OK_ENV.supportedLanguages, environment: OK_ENV });
});

test('古い読みが、新しい読みより先に返った場合（新しい読みはまだ）：古い結果を採らず、読み込みのまま', async () => {
  const fake = manualRead();
  const clk = clock();
  const store = createSupportedLanguagesStore(fake.read, clk.now);
  void store.load();
  clk.advance(SUPPORTED_LANGUAGES_READ_STALL_MS);
  const second = store.reloadIfNeeded(jaShould);
  fake.calls[0].resolve(OK_ENV_2);
  await tick();
  equal(store.getSnapshot().ready, false, '捨てた世代の結果は採らない');
  fake.calls[1].resolve(OK_ENV);
  await second;
  deepEqual(store.getSnapshot().supported, OK_ENV.supportedLanguages);
});

test('新しい読みも返らない時：さらに時間を過ぎれば、また読み直す（前の読みの後に重ねない）', async () => {
  const fake = manualRead();
  const clk = clock();
  const store = createSupportedLanguagesStore(fake.read, clk.now);
  void store.load();
  clk.advance(SUPPORTED_LANGUAGES_READ_STALL_MS);
  void store.reloadIfNeeded(jaShould);
  equal(fake.calls.length, 2);
  clk.advance(SUPPORTED_LANGUAGES_READ_STALL_MS - 1);
  void store.reloadIfNeeded(jaShould);
  equal(fake.calls.length, 2, '新しい読みの開始から数える');
  clk.advance(1);
  const third = store.reloadIfNeeded(jaShould);
  equal(fake.calls.length, 3);
  fake.calls[2].resolve(OK_ENV);
  await third;
  fake.calls[0].resolve(EMPTY_ENV);
  fake.calls[1].reject(new Error('x'));
  await tick();
  deepEqual(store.getSnapshot().supported, OK_ENV.supportedLanguages);
});

test('読めた一覧がある時：失敗・空の読み直しが返らなくても、読めた一覧は残る（読み直しは「失敗・空」の時だけ）', async () => {
  const clk = clock();
  const results = [OK_ENV];
  let n = 0;
  const hang = [];
  const store = createSupportedLanguagesStore(() => {
    n += 1;
    if (results.length > 0) return Promise.resolve(results.shift());
    return new Promise((resolve, reject) => hang.push({ resolve, reject }));
  }, clk.now);
  await store.load();
  const ok1 = store.getSnapshot();
  clk.advance(SUPPORTED_LANGUAGES_READ_STALL_MS * 3);
  await store.reloadIfNeeded(jaShould);
  equal(n, 1, '読めた一覧は読み直さない');
  equal(store.getSnapshot(), ok1);
});

test('失敗・空の読み直しが返らない：読めていない状態のまま（空の一覧）。時間を過ぎて開くと読み直して一覧が出る', async () => {
  const clk = clock();
  const scripted = [EMPTY_ENV, 'hang', OK_ENV];
  const hang = [];
  let n = 0;
  const store = createSupportedLanguagesStore(() => {
    const next = scripted[n];
    n += 1;
    if (next === 'hang') return new Promise((resolve, reject) => hang.push({ resolve, reject }));
    return Promise.resolve(next);
  }, clk.now);
  await store.load();
  equal(store.getSnapshot().supported, null);
  void store.reloadIfNeeded(jaShould);
  equal(n, 2, '空 → 開いたので読み直す（これが返らない）');
  clk.advance(SUPPORTED_LANGUAGES_READ_STALL_MS - 1);
  void store.reloadIfNeeded(jaShould);
  equal(n, 2);
  clk.advance(1);
  const third = store.reloadIfNeeded(jaShould);
  equal(n, 3);
  await third;
  deepEqual(store.getSnapshot().supported, OK_ENV.supportedLanguages);
  // 古い（返らなかった）読みが後から失敗で返っても、読めた一覧を捨てない
  hang[0].reject(new Error('late'));
  await tick();
  deepEqual(store.getSnapshot().supported, OK_ENV.supportedLanguages);
  // 古い読みが後から空で返っても同じ
  hang[0].resolve(EMPTY_ENV);
  await tick();
  deepEqual(store.getSnapshot().supported, OK_ENV.supportedLanguages);
});

test('読めた一覧を、同じ世代の後から返った失敗（読み取りの例外）で捨てない', async () => {
  // 読めた一覧がある状態で、何らかの経路で読みが失敗として返っても一覧は残る（防御）
  const clk = clock();
  const scripted = [OK_ENV];
  const store = createSupportedLanguagesStore(() => (scripted.length > 0 ? Promise.resolve(scripted.shift()) : Promise.reject(new Error('fail'))), clk.now);
  await store.load();
  const ok1 = store.getSnapshot();
  // 強制の読み直し（条件を常に真にする）が失敗しても、読めた一覧は残る
  const after = await store.reloadIfNeeded(() => true);
  equal(after, ok1);
  equal(store.getSnapshot(), ok1);
});

test('時計は引数（Date.now が既定）。時刻の注入なしでも動く', async () => {
  const store = createSupportedLanguagesStore(() => Promise.resolve(OK_ENV));
  const snapshot = await store.load();
  equal(snapshot.ready, true);
  notEqual(store.getSnapshot(), null);
  ok(true);
});

test('表示 ja の翻訳タブ・メインカメラの今の動き：普通に読めた時は読みの回数も通知も変わらない', async () => {
  let n = 0;
  const store = createSupportedLanguagesStore(() => {
    n += 1;
    return Promise.resolve(OK_ENV);
  });
  let notified = 0;
  store.subscribe(() => {
    notified += 1;
  });
  await Promise.all([store.load(), store.load(), store.reloadIfNeeded(jaShould)]);
  await store.reloadIfNeeded(jaShould);
  equal(n, 1);
  equal(notified, 1);
});

test('返らない読み直しの最中でも、読み直しが要らない画面（表示 ja 以外の正式の版）は、新しい読みを始めず今の状態を返す', async () => {
  const clk = clock();
  const hang = [];
  let n = 0;
  const store = createSupportedLanguagesStore(() => {
    n += 1;
    if (n === 1) return Promise.resolve(EMPTY_ENV);
    return new Promise((resolve, reject) => hang.push({ resolve, reject }));
  }, clk.now);
  await store.load();
  void store.reloadIfNeeded(jaShould);
  equal(n, 2);
  clk.advance(SUPPORTED_LANGUAGES_READ_STALL_MS * 2);
  // 返らない読みを待たない（待つと、変異で試験ごと止まる）：決まった形で返るかを、少し待って確かめる
  const enOpen = await Promise.race([
    store.reloadIfNeeded((snapshot) => shouldReloadSupportedLanguages(snapshot, 'en', false)),
    tick().then(() => 'まだ返らない'),
  ]);
  equal(n, 2, '読み直しが要らない画面は、返らない読みの後でも新しい読みを始めない');
  equal(enOpen, store.getSnapshot());
  // 読み直しが要る画面（ja）は始める
  void store.reloadIfNeeded(jaShould);
  equal(n, 3);
});

test('古い世代の読みが返っても、新しい読みの最中の印（reading）を戻さない：失敗 → 読み2が返らない → 時間で読み3 → 読み2が返る → 開く、で読みは3回のまま（重ねて読まない）', async () => {
  const clk = clock();
  const hang = [];
  let n = 0;
  const store = createSupportedLanguagesStore(() => {
    n += 1;
    if (n === 1) return Promise.reject(new Error('read 1 failed'));
    return new Promise((resolve, reject) => hang.push({ resolve, reject, n }));
  }, clk.now);
  await store.load();
  equal(store.getSnapshot().ready, true, '読み1の失敗');
  void store.reloadIfNeeded(jaShould);
  equal(n, 2, '開く → 読み2（返らない）');
  clk.advance(SUPPORTED_LANGUAGES_READ_STALL_MS);
  void store.reloadIfNeeded(jaShould);
  equal(n, 3, '時間が過ぎた → 読み3');
  // 古い読み2が返る（失敗でも空でも）
  hang[0].resolve(EMPTY_ENV);
  await tick();
  void store.reloadIfNeeded(jaShould);
  equal(n, 3, '読み3の最中は重ねて読まない（古い読みの終わりで「読み中」を戻さない）');
  hang[1].resolve(OK_ENV);
  await tick();
  deepEqual(store.getSnapshot().supported, OK_ENV.supportedLanguages);
  void store.reloadIfNeeded(jaShould);
  equal(n, 3, '読めた後は読み直さない');
});

test('時計が戻った（今 < 読みの開始）時は、返らないとみなして読み直す（待ち続けない）。単調な時計 monotonicNow が既定', async () => {
  const fake = manualRead();
  const clk = clock(100_000);
  const store = createSupportedLanguagesStore(fake.read, clk.now);
  void store.load();
  clk.advance(-50_000);
  void store.reloadIfNeeded(jaShould);
  equal(fake.calls.length, 2, '時計が戻った時は読み直す');
  clk.advance(SUPPORTED_LANGUAGES_READ_STALL_MS - 1);
  void store.reloadIfNeeded(jaShould);
  equal(fake.calls.length, 2, '戻った後の新しい開始から数える');
  const source = readFileSync(new URL('./supported-languages-store.ts', import.meta.url), 'utf8');
  ok(/now: \(\) => number = monotonicNow,/.test(source), '既定の時計は単調な時計');
  equal(/Date\.now/.test(source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')), false, '端末の時計を直接使わない');
});

test('単調な時計（monotonic-clock）：performance.now を使う（無ければ Date.now）。hasStalled は境界ちょうどと時計の戻りを「返らない」とみなす', async () => {
  const { monotonicNow, hasStalled } = await import('./monotonic-clock.ts');
  const a = monotonicNow();
  const b = monotonicNow();
  ok(Number.isFinite(a) && b >= a, '単調に進む');
  ok(Math.abs(a - performance.now()) < 5_000, 'performance.now の値（Date.now の値ではない）');
  const source = readFileSync(new URL('./monotonic-clock.ts', import.meta.url), 'utf8');
  ok(/performance\.now\(\)/.test(source));
  equal(hasStalled(1_000, 1_000 + SUPPORTED_LANGUAGES_READ_STALL_MS - 1, SUPPORTED_LANGUAGES_READ_STALL_MS), false);
  equal(hasStalled(1_000, 1_000 + SUPPORTED_LANGUAGES_READ_STALL_MS, SUPPORTED_LANGUAGES_READ_STALL_MS), true);
  equal(hasStalled(1_000, 999, SUPPORTED_LANGUAGES_READ_STALL_MS), true, '時計が戻った');
  equal(hasStalled(1_000, 1_000, SUPPORTED_LANGUAGES_READ_STALL_MS), false, '同じ時刻は返らないとみなさない');
});

test('既定の時計（第2引数なし）：performance.now で時間を数える。10秒の手前では読み直さず、10秒で読み直す（時計の差し替えの穴を塞ぐ）', async () => {
  const real = performance.now;
  let t = 5_000;
  performance.now = () => t;
  try {
    const fake = manualRead();
    const store = createSupportedLanguagesStore(fake.read);
    void store.load();
    t += SUPPORTED_LANGUAGES_READ_STALL_MS - 1;
    void store.reloadIfNeeded(jaShould);
    equal(fake.calls.length, 1, '手前では読み直さない');
    t += 1;
    void store.reloadIfNeeded(jaShould);
    equal(fake.calls.length, 2, '10秒で読み直す');
    t -= 20_000;
    void store.reloadIfNeeded(jaShould);
    equal(fake.calls.length, 3, '時計が戻った時も読み直す');
  } finally {
    performance.now = real;
  }
});
