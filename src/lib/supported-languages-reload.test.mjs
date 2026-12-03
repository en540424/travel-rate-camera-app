/**
 * 端末の対応言語の読み直し（GX-09 U4 の検品の中-1）。最初の読みが失敗した・一覧が空だった時、翻訳タブを開いた時に読み直す。
 * 入れ物（store）を偽の読み取りで実行し、判断（core の shouldReloadSupportedLanguages）と合わせて確かめる。
 * 試験の出力は t.diagnostic だけ（標準出力へ直接書かない：node 24 の test runner は、イベントの後に続く生の出力を読み違えて落ちる事がある）。
 */
import { deepEqual, equal, notEqual, ok } from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

globalThis.__DEV__ = false;
register('./proplus/ts-resolve-hook.mjs', import.meta.url);

const { createSupportedLanguagesStore } = await import('./supported-languages-store.ts');
const { shouldReloadSupportedLanguages, tabEnvironmentView, translationTargetState } = await import('./translation-plan-core.ts');

const OK_ENV = { osSupported: true, supportedLanguages: ['ja', 'en', 'ko'] };
const EMPTY_ENV = { osSupported: true, supportedLanguages: [] };
const OLD_OS_ENV = { osSupported: false, supportedLanguages: [] };

/** 読みの結果を順に返す偽の読み取り。値が Error なら reject。gate を渡すと、その Promise が済むまで読みを止める */
function fakeRead(results) {
  const calls = { n: 0 };
  const gates = [];
  const read = () => {
    const result = results[Math.min(calls.n, results.length - 1)];
    calls.n += 1;
    return new Promise((resolve, reject) => {
      const finish = () => (result instanceof Error ? reject(result) : resolve(result));
      const gate = gates.shift();
      if (gate) void gate.then(finish);
      else finish();
    });
  };
  return { read, calls, gates };
}

const jaShould = (snapshot) => shouldReloadSupportedLanguages(snapshot, 'ja', false);

test('読み取りの失敗 → 翻訳タブを開く → 読み直して成功 → 一覧が出る（通知も1回）', async () => {
  const fake = fakeRead([new Error('boom'), OK_ENV]);
  const store = createSupportedLanguagesStore(fake.read);
  await store.load();
  deepEqual(store.getSnapshot(), { ready: true, supported: null, environment: null });
  let notified = 0;
  store.subscribe(() => {
    notified += 1;
  });
  const after = await store.reloadIfNeeded(jaShould);
  equal(fake.calls.n, 2);
  deepEqual(after, { ready: true, supported: ['ja', 'en', 'ko'], environment: OK_ENV });
  equal(store.getSnapshot(), after);
  equal(notified, 1);
});

test('一覧が空（OS は対応・取得できず）→ 翻訳タブを開く → 読み直して成功 → 一覧が出る', async () => {
  const fake = fakeRead([EMPTY_ENV, OK_ENV]);
  const store = createSupportedLanguagesStore(fake.read);
  await store.load();
  deepEqual(store.getSnapshot().environment, EMPTY_ENV);
  equal(store.getSnapshot().supported, null);
  await store.reloadIfNeeded(jaShould);
  equal(fake.calls.n, 2);
  deepEqual(store.getSnapshot().supported, ['ja', 'en', 'ko']);
});

test('成功して一覧がある時は読み直さない（何度タブを開いても読みは1回）／OS が非対応の時も読み直さない（読み直しても変わらない）', async () => {
  const fake = fakeRead([OK_ENV, EMPTY_ENV]);
  const store = createSupportedLanguagesStore(fake.read);
  await store.load();
  const before = store.getSnapshot();
  for (let i = 0; i < 5; i += 1) await store.reloadIfNeeded(jaShould);
  equal(fake.calls.n, 1);
  equal(store.getSnapshot(), before);
  const os = fakeRead([OLD_OS_ENV, OK_ENV]);
  const osStore = createSupportedLanguagesStore(os.read);
  await osStore.load();
  for (let i = 0; i < 3; i += 1) await osStore.reloadIfNeeded(jaShould);
  equal(os.calls.n, 1);
  equal(osStore.getSnapshot().environment.osSupported, false);
});

test('読み込み中に重ねない：最初の読みの最中も、読み直しの最中も、読みは増えず同じ結果を待つ', async () => {
  const fake = fakeRead([EMPTY_ENV, OK_ENV]);
  let release;
  fake.gates.push(new Promise((resolve) => (release = resolve)));
  const store = createSupportedLanguagesStore(fake.read);
  const first = store.load();
  // 最初の読みの最中に開いても、読みは増えない（まだ ready でもない）
  const during = store.reloadIfNeeded(() => true);
  equal(during, first);
  equal(fake.calls.n, 1);
  release();
  await first;
  // 読み直しを始める。最中にもう一度開いても重ねない
  let release2;
  fake.gates.push(new Promise((resolve) => (release2 = resolve)));
  const reload = store.reloadIfNeeded(jaShould);
  equal(fake.calls.n, 2);
  const again = store.reloadIfNeeded(jaShould);
  const again2 = store.reloadIfNeeded(jaShould);
  equal(again, reload);
  equal(again2, reload);
  equal(fake.calls.n, 2, '読み直しの最中は重ねない');
  release2();
  await reload;
  equal(fake.calls.n, 2);
  deepEqual(store.getSnapshot().supported, ['ja', 'en', 'ko']);
});

test('読み直しの間も ready のまま（表示 ja は止まらない・決まった訳先は変わらない）。読み直しの結果が同じ失敗なら、状態の参照も通知も変えない', async () => {
  const fake = fakeRead([EMPTY_ENV, EMPTY_ENV, OK_ENV]);
  const store = createSupportedLanguagesStore(fake.read);
  await store.load();
  const before = store.getSnapshot();
  const stateBefore = translationTargetState('ja', before);
  let notified = 0;
  store.subscribe(() => {
    notified += 1;
  });
  let release;
  fake.gates.push(new Promise((resolve) => (release = resolve)));
  const reload = store.reloadIfNeeded(jaShould);
  // 読み直しの最中
  equal(store.getSnapshot(), before);
  equal(store.getSnapshot().ready, true);
  const stateDuring = translationTargetState('ja', store.getSnapshot());
  equal(stateDuring.decided, true);
  equal(stateDuring.target.language, 'ja');
  release();
  await reload;
  equal(store.getSnapshot(), before, '同じ失敗なら参照を変えない');
  equal(notified, 0);
  // 3回目の読み直しで成功。表示 ja の訳先は変わらない
  await store.reloadIfNeeded(jaShould);
  equal(notified, 1);
  const stateAfter = translationTargetState('ja', store.getSnapshot());
  deepEqual(stateAfter.target, stateBefore.target);
  equal(stateAfter.decided, true);
});

test('まだ読んでいない時は、読み直しの呼び出しが最初の読みになる（1回だけ）', async () => {
  const fake = fakeRead([OK_ENV]);
  const store = createSupportedLanguagesStore(fake.read);
  const a = store.reloadIfNeeded(jaShould);
  const b = store.load();
  equal(a, b);
  await a;
  equal(fake.calls.n, 1);
});

test('shouldReloadSupportedLanguages：読み込み前・一覧がある・OS 非対応は偽。失敗（環境が null）・一覧が空は真。ja 以外は開発の版だけ', () => {
  const loading = { ready: false, supported: null, environment: null };
  const failed = { ready: true, supported: null, environment: null };
  const empty = { ready: true, supported: null, environment: EMPTY_ENV };
  const okSnap = { ready: true, supported: ['ja', 'en'], environment: OK_ENV };
  const oldOs = { ready: true, supported: null, environment: OLD_OS_ENV };
  for (const dev of [false, true]) {
    equal(shouldReloadSupportedLanguages(loading, 'ja', dev), false);
    equal(shouldReloadSupportedLanguages(okSnap, 'ja', dev), false);
    equal(shouldReloadSupportedLanguages(oldOs, 'ja', dev), false);
    equal(shouldReloadSupportedLanguages(failed, 'ja', dev), true);
    equal(shouldReloadSupportedLanguages(empty, 'ja', dev), true);
  }
  // ja 以外：正式の版（devPreview 偽）では読み直さない（訳先が途中で変わる経路を作らない）。開発の版だけ読み直す
  for (const display of ['en', 'ko', 'zh-Hans', 'zh-Hant', 'fr']) {
    equal(shouldReloadSupportedLanguages(failed, display, false), false, display);
    equal(shouldReloadSupportedLanguages(empty, display, false), false, display);
    equal(shouldReloadSupportedLanguages(failed, display, true), true, display);
    equal(shouldReloadSupportedLanguages(empty, display, true), true, display);
    equal(shouldReloadSupportedLanguages(okSnap, display, true), false, display);
  }
});

test('tabEnvironmentView：読み込み前・読み取りの失敗は（null, null）＝まだ分からない。空の一覧は空のまま・OS 非対応は偽のまま', () => {
  deepEqual(tabEnvironmentView(null), { osSupported: null, supportedLanguages: null });
  deepEqual(tabEnvironmentView(EMPTY_ENV), { osSupported: true, supportedLanguages: [] });
  deepEqual(tabEnvironmentView(OLD_OS_ENV), { osSupported: false, supportedLanguages: [] });
  deepEqual(tabEnvironmentView(OK_ENV), { osSupported: true, supportedLanguages: ['ja', 'en', 'ko'] });
  notEqual(tabEnvironmentView(EMPTY_ENV).supportedLanguages, null);
  ok(tabEnvironmentView(OK_ENV).supportedLanguages.length === 3);
});
