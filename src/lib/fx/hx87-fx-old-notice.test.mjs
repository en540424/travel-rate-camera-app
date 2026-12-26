/** H-X87：返ってきた値が古い時の知らせ（取得日時の区切りは `FX_STALENESS.staleAfterMs`）。旅行へ書く値と条件は変えない */
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

register('../proplus/ts-resolve-hook.mjs', import.meta.url);
const S = await import('./fx-trip-screen-core.ts');
const { FX_STALENESS } = await import('../../config/fx.ts');
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');

const NOW = new Date('2026-12-25T00:00:00.000Z');
const ago = (ms) => new Date(NOW.getTime() - ms).toISOString();
const EDGE = FX_STALENESS.staleAfterMs;
const fetched = (fetchedAt) => ({ status: 'fetched', snapshot: { fetchedAt } });
const stored = (fetchedAt) => ({ status: 'skipped', reason: 'not_due', stored: { snapshot: { fetchedAt } } });

test('古い値の取得日時：区切りを越えた時だけ返す（取得の後・保存してある値の反映の両方）', () => {
  for (const make of [fetched, stored]) {
    assert.equal(S.oldFetchedAt(make(ago(EDGE + 1)), NOW), ago(EDGE + 1));
    assert.equal(S.oldFetchedAt(make(ago(EDGE)), NOW), null);
    assert.equal(S.oldFetchedAt(make(ago(0)), NOW), null);
    assert.equal(S.oldFetchedAt(make(ago(-EDGE * 2)), NOW), null, '先の日時は古くない');
    assert.equal(S.oldFetchedAt(make('壊れた値'), NOW), null);
  }
  assert.equal(S.oldFetchedAt({ status: 'skipped', reason: 'not_due' }, NOW), null);
  assert.equal(S.oldFetchedAt({ status: 'failed', state: {} }, NOW), null);
});

test('知らせ：反映した時だけ文が替わる（新しい値が無い・失敗の文は今までどおり）', () => {
  const at = ago(EDGE * 3);
  const read = (outcome) => S.describeRefetchNotice({ outcome, askConsent: false, noticeKey: null }, null, at);
  for (const outcome of ['updated', 'restored']) assert.deepEqual(read(outcome), { notice: { key: 'fx.result.appliedOld', params: { time: at } }, failure: false });
  for (const outcome of ['no_update', 'interrupted', 'apply_failed', 'fetch_failed', 'confirm', 'silent']) {
    assert.deepEqual(read(outcome), S.describeRefetchNotice({ outcome, askConsent: false, noticeKey: null }, null), outcome);
  }
  for (const [lang, dict] of Object.entries(DICTIONARIES)) assert.ok(dict['fx.result.appliedOld'].includes('{time}'), lang);
});
