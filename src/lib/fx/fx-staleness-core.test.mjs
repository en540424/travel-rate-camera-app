/**
 * `lib/fx/fx-staleness-core.ts`（古さの4状態・設計書 §4-8）の検証。
 * 境目の数値（36時間・5日・7日・14日）は、設定の値ではなく設計書の値をここに直接書いて固定する
 * （設定を変えたら、このテストが落ちて気づける）。**ちょうどは軽い方の状態**。
 */
import { equal, ok } from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

register('../proplus/ts-resolve-hook.mjs', import.meta.url);
const S = await import('./fx-staleness-core.ts');

const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;
const NOW = new Date('2026-12-03T12:00:00.000Z');
const TODAY = '2026-12-03';
const iso = (ms) => new Date(ms).toISOString();
const ago = (ms) => iso(NOW.getTime() - ms);

test('境目：36時間ちょうどは fresh・1ミリ秒超えると stale', () => {
  equal(S.fxStaleness(ago(36 * HOUR), TODAY, NOW), 'fresh');
  equal(S.fxStaleness(ago(36 * HOUR + 1), TODAY, NOW), 'stale');
  equal(S.fxStaleness(ago(36 * HOUR - 1), TODAY, NOW), 'fresh');
});

test('境目：7日ちょうどは stale・1ミリ秒超えると needs_confirmation', () => {
  equal(S.fxStaleness(ago(7 * DAY), TODAY, NOW), 'stale');
  equal(S.fxStaleness(ago(7 * DAY + 1), TODAY, NOW), 'needs_confirmation');
});

test('境目：14日ちょうどは needs_confirmation・1ミリ秒超えると unavailable', () => {
  equal(S.fxStaleness(ago(14 * DAY), TODAY, NOW), 'needs_confirmation');
  equal(S.fxStaleness(ago(14 * DAY + 1), TODAY, NOW), 'unavailable');
});

test('境目：レート日付が5日前（UTC の日付どうし）は fresh・6日前は stale（取得は今）', () => {
  equal(S.fxStaleness(ago(0), '2026-11-28', NOW), 'fresh'); // dateAge 5
  equal(S.fxStaleness(ago(0), '2026-11-27', NOW), 'stale'); // dateAge 6
  equal(S.fxStaleness(ago(0), TODAY, NOW), 'fresh');
});

test('レート日付の差は UTC の日付で数える（時刻に依らない）', () => {
  const justAfterMidnight = new Date('2026-12-03T00:00:01.000Z');
  equal(S.fxStaleness(iso(justAfterMidnight.getTime()), '2026-11-28', justAfterMidnight), 'fresh');
  const lateInDay = new Date('2026-12-03T23:59:59.000Z');
  equal(S.fxStaleness(iso(lateInDay.getTime()), '2026-11-28', lateInDay), 'fresh');
  equal(S.fxStaleness(iso(lateInDay.getTime()), '2026-11-27', lateInDay), 'stale');
});

test('重い方が先に決まる：取得が古ければレート日付が新しくても重い状態', () => {
  equal(S.fxStaleness(ago(8 * DAY), TODAY, NOW), 'needs_confirmation');
  equal(S.fxStaleness(ago(15 * DAY), TODAY, NOW), 'unavailable');
  // レート日付が古くても（5日超）取得が新しければ stale どまり（7日・14日は取得日時だけで決める）
  equal(S.fxStaleness(ago(1 * HOUR), '2026-11-01', NOW), 'stale');
});

test('値が無い・読めない時は unavailable', () => {
  for (const [fetchedAt, date] of [
    [null, TODAY],
    [undefined, TODAY],
    ['', TODAY],
    ['not a date', TODAY],
    ['2026-12-03', TODAY], // 日付だけ（時刻帯なし）
    ['2026-12-03T10:00:00', TODAY], // 時刻帯なし：端末の時刻帯で読まれるので受け付けない
    [ago(0), null],
    [ago(0), undefined],
    [ago(0), ''],
    [ago(0), '2026-02-30'], // 実在しない日付
    [ago(0), '2026-12-3'],
    [ago(0), 20261203],
  ]) {
    equal(S.fxStaleness(fetchedAt, date, NOW), 'unavailable', `${String(fetchedAt)} / ${String(date)}`);
  }
  equal(S.fxStaleness(ago(0), TODAY, new Date(NaN)), 'unavailable');
});

// 時計のずれの許容の幅：設定の値ではなく、決めた値（6時間）をここに直接書いて固定する（config/fx.test.mjs も同じ値を見る）
const TOLERANCE = 6 * HOUR;

test('未来の取得日時：幅（6時間）の内側は古さ 0 のまま fresh・ちょうどの幅も fresh・1ミリ秒でも超えたら needs_confirmation', () => {
  equal(S.fxStaleness(iso(NOW.getTime() + 1), TODAY, NOW), 'fresh');
  equal(S.fxStaleness(iso(NOW.getTime() + 1 * HOUR), TODAY, NOW), 'fresh');
  equal(S.fxStaleness(iso(NOW.getTime() + TOLERANCE - 1), TODAY, NOW), 'fresh');
  equal(S.fxStaleness(iso(NOW.getTime() + TOLERANCE), TODAY, NOW), 'fresh'); // 幅ちょうど
  equal(S.fxStaleness(iso(NOW.getTime() + TOLERANCE + 1), TODAY, NOW), 'needs_confirmation'); // 幅 + 1ms
  equal(S.fxStaleness(iso(NOW.getTime() + 3 * DAY), TODAY, NOW), 'needs_confirmation');
});

test('端末の時計を戻した時：保存済みの値は 1日・30日・365日 戻すと fresh のままにならない（needs_confirmation）', () => {
  const fetchedAt = ago(1 * HOUR); // 正しい時計で取った1時間前の値
  equal(S.fxStaleness(fetchedAt, TODAY, NOW), 'fresh');
  for (const back of [1 * DAY, 30 * DAY, 365 * DAY]) {
    const wrongNow = new Date(NOW.getTime() - back);
    equal(S.fxStaleness(fetchedAt, TODAY, wrongNow), 'needs_confirmation', `${back / DAY}日戻した`);
    // レート日付が戻した日の分に合っていても（取得日時だけが未来）同じ：取得日時の規則だけで needs_confirmation
    equal(S.fxStaleness(fetchedAt, wrongNow.toISOString().slice(0, 10), wrongNow), 'needs_confirmation', `${back / DAY}日戻した（日付が今日）`);
  }
  // 戻した幅が許容の内側（5時間）なら今までどおり fresh
  equal(S.fxStaleness(fetchedAt, TODAY, new Date(NOW.getTime() - 5 * HOUR)), 'fresh');
});

test('2099 年の取得日時（壊れた値）は、何年たっても fresh・stale にならない（今を 2030 年にしても同じ）', () => {
  for (const now of [NOW, new Date('2030-06-01T00:00:00.000Z'), new Date('2098-12-31T00:00:00.000Z')]) {
    const r = S.fxStaleness('2099-01-01T00:00:00Z', '2026-12-03', now);
    ok(r !== 'fresh' && r !== 'stale', `${now.toISOString()} → ${r}`);
  }
});

test('未来のレート日付：今日の翌日までは今までどおり・明後日以降は needs_confirmation', () => {
  equal(S.fxStaleness(ago(0), '2026-12-04', NOW), 'fresh'); // 翌日（許す日数ちょうど）
  equal(S.fxStaleness(ago(0), '2026-12-05', NOW), 'needs_confirmation'); // 明後日
  equal(S.fxStaleness(ago(0), '2099-01-01', NOW), 'needs_confirmation');
  // UTC の日付で数える：23:59:59 の翌日と、その翌日
  const late = new Date('2026-12-03T23:59:59.000Z');
  equal(S.fxStaleness(iso(late.getTime()), '2026-12-04', late), 'fresh');
  equal(S.fxStaleness(iso(late.getTime()), '2026-12-05', late), 'needs_confirmation');
  // 取得が新しい（2時間前）時の未来のレート日付は needs_confirmation。14日超の取得は unavailable が先（上から順）
  equal(S.fxStaleness(ago(2 * HOUR), '2026-12-05', NOW), 'needs_confirmation');
  equal(S.fxStaleness(ago(14 * DAY + 1), '2026-12-05', NOW), 'unavailable');
  equal(S.fxStaleness(ago(14 * DAY), '2026-12-05', NOW), 'needs_confirmation');
});

test('時刻帯つきの ISO（+09:00）も同じ瞬間として読む', () => {
  // 2026-12-03T12:00Z の36時間前 ＝ 2026-12-02T00:00Z ＝ 2026-12-02T09:00+09:00
  equal(S.fxStaleness('2026-12-02T09:00:00+09:00', TODAY, NOW), 'fresh');
  equal(S.fxStaleness('2026-12-02T08:59:59+09:00', TODAY, NOW), 'stale');
});

test('性質：取得が古くなるほど軽くはならない（単調）', () => {
  const rank = { fresh: 0, stale: 1, needs_confirmation: 2, unavailable: 3 };
  let prev = -1;
  for (let h = 0; h <= 24 * 20; h += 1) {
    const r = rank[S.fxStaleness(ago(h * HOUR), TODAY, NOW)];
    if (r < prev) throw new Error(`逆戻り：${h}時間`);
    prev = r;
  }
  equal(prev, 3);
});

test('日付の道具：ymdToUtcMs・isoInstantToMs・rateDateAgeDays', () => {
  equal(S.ymdToUtcMs('2026-02-30'), null);
  equal(S.ymdToUtcMs('2024-02-29'), Date.UTC(2024, 1, 29));
  equal(S.ymdToUtcMs('2026-13-01'), null);
  equal(S.ymdToUtcMs(null), null);
  equal(S.isoInstantToMs('2026-12-03T12:00:00Z'), NOW.getTime());
  equal(S.isoInstantToMs('2026-12-03T12:00:00.000Z'), NOW.getTime());
  equal(S.isoInstantToMs('2026-12-03 12:00:00Z'), null);
  equal(S.rateDateAgeDays('2026-12-04', NOW), -1);
  equal(S.rateDateAgeDays('2026-11-03', NOW), 30);
  equal(S.rateDateAgeDays('junk', NOW), null);
});
