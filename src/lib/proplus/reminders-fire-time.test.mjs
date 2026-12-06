/**
 * PP-03 リマインダーの「鳴る時刻」（W-16a の合格の線 1：相対・絶対の鳴る時刻、夏時間の境目を含む）。
 *
 * 期待値は **実装の式を写さず** 2通りで独立に作る：
 * (1) 手で導いた UTC の瞬間の表（夏時間に入る日・出る日の「存在しない1時間」「重なる1時間」・30分・45分ずれる時刻帯・日付の境目・月末・年末・うるう日）。リテラルの ISO 文字列。
 * (2) 時刻帯の「区間の表」（`Intl` で夏時間の切り替えの瞬間を6時間刻み＋二分探索で見つけ、区間ごとの UTC との差を持つ）から、壁時計の時刻を UTC の瞬間にする別のやり方の検算
 *     （重なる時刻は早い方・存在しない時刻は切り替えの前の差で読んで直後へ進める）。`localToDate` の候補を2つ作る式とは別の求め方。
 * 相対は「予定の開始（(1)(2)で求めた瞬間）− 量（分）」。「N 日前」は 1440N 分前（経過した時間）で、夏時間の切り替えをまたぐと前の日の同じ壁時計の時刻にならない（そのことも固定する）。
 *
 * 組の数（時刻帯 × 壁時計の時刻 × 量）は、最後の検査が数えて下限を確かめる。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { Reminders, V2 } from './proplus-v2-fixtures.mjs';

const S = await import('./reminders-screen-core.ts');
const { PROPLUS_LIMITS: LIM } = await import('../../config/proplus-limits.ts');

const T0 = '2026-11-01T00:00:00.000Z';
const EV = (id, startsLocal, tz, allDay = false) => ({
  id, tripId: 1, kind: 'other', title: id, startsLocal, endsLocal: null, tz, allDay, placeId: null, memo: '', createdAt: T0, updatedAt: T0, deletedAt: null,
});
const stateWith = (...events) => ({ events, listItems: [] });
const rel = (eventId, offsetMinutes) => ({ target: { type: 'event', eventId }, trigger: { kind: 'relative', offsetMinutes } });
const abs = (atLocal, tz) => ({ target: { type: 'none' }, trigger: { kind: 'absolute', atLocal, tz } });
const iso = (d) => (d === null ? null : d.toISOString());

/** 相対：予定（壁時計・時刻帯）の `offset` 分前 */
const relAt = (startsLocal, tz, offset) => iso(Reminders.reminderFireAt(stateWith(EV('e', startsLocal, tz)), rel('e', offset)));
const absAt = (atLocal, tz) => iso(Reminders.reminderFireAt(stateWith(), abs(atLocal, tz)));

// ─── (1) 手で導いた表 ──────────────────────────────────────────────────────────────

/** [名前, 予定の壁時計, 時刻帯, 量（分）, 期待する UTC の瞬間] */
const RELATIVE_TABLE = [
  // Europe/Paris 2026-03-29：01:00Z に CET(+1) → CEST(+2)。壁時計 02:00〜02:59 が存在しない
  ['Paris 春：開始の日の昼・30分前', '2026-03-29T10:00', 'Europe/Paris', 30, '2026-03-29T07:30:00.000Z'],
  ['Paris 春：切り替えの後の 03:30（01:30Z）の60分前＝00:30Z（壁時計 01:30 CET）', '2026-03-29T03:30', 'Europe/Paris', 60, '2026-03-29T00:30:00.000Z'],
  ['Paris 春：03:00（01:00Z）ちょうど', '2026-03-29T03:00', 'Europe/Paris', 0, '2026-03-29T01:00:00.000Z'],
  ['Paris 春：1日前（1440分）は前の日の同じ壁時計ではなく、経過24時間（09:00 CET）', '2026-03-29T10:00', 'Europe/Paris', 1440, '2026-03-28T08:00:00.000Z'],
  ['Paris 春：翌日の予定の1日前は切り替えをまたがない（10:00 CEST）', '2026-03-30T10:00', 'Europe/Paris', 1440, '2026-03-29T08:00:00.000Z'],
  ['Paris 春：存在しない 02:30 の予定は 03:30 CEST（01:30Z）として0分前', '2026-03-29T02:30', 'Europe/Paris', 0, '2026-03-29T01:30:00.000Z'],
  ['Paris 春：存在しない 02:30 の予定の60分前＝00:30Z', '2026-03-29T02:30', 'Europe/Paris', 60, '2026-03-29T00:30:00.000Z'],
  // Europe/Paris 2026-10-25：01:00Z に CEST(+2) → CET(+1)。壁時計 02:00〜02:59 が2回ある
  ['Paris 秋：重なる 02:30 の予定は早い方（CEST・00:30Z）として0分前', '2026-10-25T02:30', 'Europe/Paris', 0, '2026-10-25T00:30:00.000Z'],
  ['Paris 秋：重なる 02:30 の予定の30分前＝00:00Z', '2026-10-25T02:30', 'Europe/Paris', 30, '2026-10-25T00:00:00.000Z'],
  ['Paris 秋：03:00 CET（02:00Z）の60分前＝01:00Z（壁時計 02:00 CET）', '2026-10-25T03:00', 'Europe/Paris', 60, '2026-10-25T01:00:00.000Z'],
  ['Paris 秋：1日前は経過24時間（11:00 CEST）', '2026-10-25T10:00', 'Europe/Paris', 1440, '2026-10-24T09:00:00.000Z'],
  ['Paris 秋：最大の7日前（10080分）', '2026-10-26T02:00', 'Europe/Paris', 10080, '2026-10-19T01:00:00.000Z'],
  // America/New_York 2026-03-08（07:00Z に EST → EDT）・2026-11-01（06:00Z に EDT → EST）
  ['NY 春：1日前（08:00 EST）', '2026-03-08T09:00', 'America/New_York', 1440, '2026-03-07T13:00:00.000Z'],
  ['NY 春：03:00 EDT（07:00Z）の30分前＝06:30Z（01:30 EST）', '2026-03-08T03:00', 'America/New_York', 30, '2026-03-08T06:30:00.000Z'],
  ['NY 秋：2時間前', '2026-11-01T09:00', 'America/New_York', 120, '2026-11-01T12:00:00.000Z'],
  ['NY 秋：1日前（10:00 EDT）', '2026-11-01T09:00', 'America/New_York', 1440, '2026-10-31T14:00:00.000Z'],
  // 南半球：Australia/Sydney（2026-04-04 16:00Z に AEDT → AEST・2026-10-03 16:00Z に AEST → AEDT）
  ['Sydney 秋：3時間前', '2026-04-05T09:00', 'Australia/Sydney', 180, '2026-04-04T20:00:00.000Z'],
  ['Sydney 春：1日前', '2026-10-04T09:00', 'Australia/Sydney', 1440, '2026-10-02T22:00:00.000Z'],
  // 30分ずれる時刻帯：Australia/Lord_Howe（2026-10-03 15:30Z に +10:30 → +11）
  ['Lord_Howe 春：90分前', '2026-10-04T10:00', 'Australia/Lord_Howe', 90, '2026-10-03T21:30:00.000Z'],
  // 固定の時刻帯・日付の境目・月末・年末・うるう日
  ['Kolkata(+5:30)：年をまたぐ 30分前', '2027-01-01T00:10', 'Asia/Kolkata', 30, '2026-12-31T18:10:00.000Z'],
  ['Kolkata(+5:30)：1日前', '2027-01-01T00:10', 'Asia/Kolkata', 1440, '2026-12-30T18:40:00.000Z'],
  ['Kiritimati(+14)：年末・1時間前', '2026-12-31T23:30', 'Pacific/Kiritimati', 60, '2026-12-31T08:30:00.000Z'],
  ['Tokyo(+9)：月初の 00:30 の1時間前（月をまたぐ）', '2026-03-01T00:30', 'Asia/Tokyo', 60, '2026-02-28T14:30:00.000Z'],
  ['Tokyo(+9)：月初の 00:30 の1日前（2月28日）', '2026-03-01T00:30', 'Asia/Tokyo', 1440, '2026-02-27T15:30:00.000Z'],
  ['UTC：うるう年の3月1日の1日前＝2月29日', '2028-03-01T00:30', 'UTC', 1440, '2028-02-29T00:30:00.000Z'],
  ['UTC：うるう年の3月1日の2日前＝2月28日', '2028-03-01T00:30', 'UTC', 2880, '2028-02-28T00:30:00.000Z'],
  ['UTC：うるう年でない3月1日の1日前＝2月28日', '2027-03-01T00:30', 'UTC', 1440, '2027-02-28T00:30:00.000Z'],
  ['UTC：年初の1分前＝前の年の 23:59', '2027-01-01T00:00', 'UTC', 1, '2026-12-31T23:59:00.000Z'],
  ['UTC：年初の7日前（上限）', '2027-01-01T00:00', 'UTC', 10080, '2026-12-25T00:00:00.000Z'],
  ['New_York：年末の 23:59 の0分前（翌年の UTC）', '2026-12-31T23:59', 'America/New_York', 0, '2027-01-01T04:59:00.000Z'],
];

/** [名前, 壁時計, 時刻帯, 期待する UTC の瞬間] */
const ABSOLUTE_TABLE = [
  ['Paris 春：存在しない 02:00（切り替えの瞬間）は直後の 03:00 CEST', '2026-03-29T02:00', 'Europe/Paris', '2026-03-29T01:00:00.000Z'],
  ['Paris 春：存在しない 02:30 は 03:30 CEST', '2026-03-29T02:30', 'Europe/Paris', '2026-03-29T01:30:00.000Z'],
  ['Paris 春：01:59 は CET', '2026-03-29T01:59', 'Europe/Paris', '2026-03-29T00:59:00.000Z'],
  ['Paris 春：03:00 は CEST', '2026-03-29T03:00', 'Europe/Paris', '2026-03-29T01:00:00.000Z'],
  ['Paris 秋：重なる 02:30 は早い方（CEST）', '2026-10-25T02:30', 'Europe/Paris', '2026-10-25T00:30:00.000Z'],
  ['Paris 秋：01:59 は CEST', '2026-10-25T01:59', 'Europe/Paris', '2026-10-24T23:59:00.000Z'],
  ['Paris 秋：03:00 は CET', '2026-10-25T03:00', 'Europe/Paris', '2026-10-25T02:00:00.000Z'],
  ['NY 春：存在しない 02:30 は 03:30 EDT', '2026-03-08T02:30', 'America/New_York', '2026-03-08T07:30:00.000Z'],
  ['NY 春：01:59 は EST', '2026-03-08T01:59', 'America/New_York', '2026-03-08T06:59:00.000Z'],
  ['NY 秋：重なる 01:30 は早い方（EDT）', '2026-11-01T01:30', 'America/New_York', '2026-11-01T05:30:00.000Z'],
  ['NY 秋：02:00 は EST', '2026-11-01T02:00', 'America/New_York', '2026-11-01T07:00:00.000Z'],
  ['Sydney 秋：重なる 02:30 は早い方（AEDT）', '2026-04-05T02:30', 'Australia/Sydney', '2026-04-04T15:30:00.000Z'],
  ['Sydney 春：存在しない 02:30 は 03:30 AEDT', '2026-10-04T02:30', 'Australia/Sydney', '2026-10-03T16:30:00.000Z'],
  ['Lord_Howe 春：存在しない 02:15（30分の穴）は 02:45 LHDT', '2026-10-04T02:15', 'Australia/Lord_Howe', '2026-10-03T15:45:00.000Z'],
  ['Lord_Howe 秋：重なる 01:45（30分）は早い方（LHDT）', '2026-04-05T01:45', 'Australia/Lord_Howe', '2026-04-04T14:45:00.000Z'],
  ['London 春：存在しない 01:30 は 02:30 BST', '2026-03-29T01:30', 'Europe/London', '2026-03-29T01:30:00.000Z'],
  ['London 秋：重なる 01:30 は早い方（BST）', '2026-10-25T01:30', 'Europe/London', '2026-10-25T00:30:00.000Z'],
  ['St_Johns 春：存在しない 02:30 は 03:30 NDT（-2:30）', '2026-03-08T02:30', 'America/St_Johns', '2026-03-08T06:00:00.000Z'],
  ['St_Johns 秋：重なる 01:30 は早い方（NDT）', '2026-11-01T01:30', 'America/St_Johns', '2026-11-01T04:00:00.000Z'],
  ['Kathmandu(+5:45)：年末 23:59', '2026-12-31T23:59', 'Asia/Kathmandu', '2026-12-31T18:14:00.000Z'],
  ['Pago_Pago(-11)：年初 00:00', '2026-01-01T00:00', 'Pacific/Pago_Pago', '2026-01-01T11:00:00.000Z'],
  ['Tokyo：年初 00:00', '2026-01-01T00:00', 'Asia/Tokyo', '2025-12-31T15:00:00.000Z'],
  ['Sao_Paulo(-3)：月末 23:59（UTC では翌月）', '2026-04-30T23:59', 'America/Sao_Paulo', '2026-05-01T02:59:00.000Z'],
  ['Paris：うるう日 2028-02-29', '2028-02-29T12:00', 'Europe/Paris', '2028-02-29T11:00:00.000Z'],
  ['Apia：2011-12-30 は存在しない日（日付が飛んだ）。同じ壁時計の直後＝翌日の 10:00 +14', '2011-12-30T10:00', 'Pacific/Apia', '2011-12-30T20:00:00.000Z'],
  ['Apia：2011-12-29 は -10', '2011-12-29T10:00', 'Pacific/Apia', '2011-12-29T20:00:00.000Z'],
];

test('相対（手で導いた表）：予定の開始の N 分前の UTC の瞬間。夏時間に入る日・出る日・30分ずれる時刻帯・日付の境目・月末・年末・うるう日', () => {
  for (const [name, start, tz, offset, want] of RELATIVE_TABLE) assert.equal(relAt(start, tz, offset), want, name);
  assert.ok(RELATIVE_TABLE.length >= 30);
});

test('絶対（手で導いた表）：壁時計＋時刻帯の UTC の瞬間。存在しない時刻は直後へ・重なる時刻は早い方', () => {
  for (const [name, at, tz, want] of ABSOLUTE_TABLE) assert.equal(absAt(at, tz), want, name);
  assert.ok(ABSOLUTE_TABLE.length >= 26);
});

test('相対と絶対は同じ壁時計から同じ瞬間になる（予定の開始の0分前＝同じ壁時計の絶対）', () => {
  for (const [name, at, tz] of ABSOLUTE_TABLE) assert.equal(relAt(at, tz, 0), absAt(at, tz), name);
});

test('夏時間をまたぐ「1日前」は経過24時間：前の日の同じ壁時計にならない（設計書の offsetMinutes＝分前のとおり）', () => {
  // 春：Paris 2026-03-29 10:00 CEST の1日前＝3/28 09:00 CET（壁時計が1時間ずれる）
  const f = S.reminderFireView(stateWith(EV('e', '2026-03-29T10:00', 'Europe/Paris')), rel('e', 1440));
  assert.deepEqual([f.date, f.time, f.zone], ['2026-03-28', '09:00', 'Europe/Paris']);
  // 秋：Paris 2026-10-25 10:00 CET の1日前＝10/24 11:00 CEST
  const g = S.reminderFireView(stateWith(EV('e', '2026-10-25T10:00', 'Europe/Paris')), rel('e', 1440));
  assert.deepEqual([g.date, g.time], ['2026-10-24', '11:00']);
  // 切り替えをまたがなければ同じ壁時計
  const h = S.reminderFireView(stateWith(EV('e', '2026-03-31T10:00', 'Europe/Paris')), rel('e', 1440));
  assert.deepEqual([h.date, h.time], ['2026-03-30', '10:00']);
});

test('表示用の時刻（reminderFireView）：瞬間は核の reminderFireAt と同じ。壁時計は相対なら予定の時刻帯・絶対ならリマインダーの時刻帯', () => {
  const rows = [
    [stateWith(EV('e', '2026-12-20T19:00', 'Europe/Paris')), rel('e', 30), '2026-12-20T17:30:00.000Z', '2026-12-20', '18:30', 'Europe/Paris'],
    [stateWith(), abs('2026-12-20T09:00', 'Asia/Tokyo'), '2026-12-20T00:00:00.000Z', '2026-12-20', '09:00', 'Asia/Tokyo'],
    [stateWith(), abs('2026-03-29T02:30', 'Europe/Paris'), '2026-03-29T01:30:00.000Z', '2026-03-29', '03:30', 'Europe/Paris'],
    [stateWith(), abs('2026-10-25T02:30', 'Europe/Paris'), '2026-10-25T00:30:00.000Z', '2026-10-25', '02:30', 'Europe/Paris'],
    [stateWith(), abs('2026-10-04T02:15', 'Australia/Lord_Howe'), '2026-10-03T15:45:00.000Z', '2026-10-04', '02:45', 'Australia/Lord_Howe'],
  ];
  for (const [st, r, want, date, time, zone] of rows) {
    const v = S.reminderFireView(st, r);
    assert.deepEqual(v, { iso: want, zone, date, time });
    assert.equal(v.iso, iso(Reminders.reminderFireAt(st, r)));
  }
  // 対象が無い・消えた・時刻が不正なら null
  assert.equal(S.reminderFireView(stateWith(), rel('nope', 5)), null);
  assert.equal(S.reminderFireView(stateWith(), { target: { type: 'none' }, trigger: { kind: 'relative', offsetMinutes: 5 } }), null);
  assert.equal(S.reminderFireView(stateWith(), abs('2027-02-29T10:00', 'UTC')), null, '2027 年に 2/29 は無い');
  assert.equal(S.reminderFireView(stateWith(), abs('2026-02-30T10:00', 'UTC')), null);
  assert.equal(S.reminderFireView(stateWith(), abs('2026-12-20T10:00', 'Mars/Olympus')), null);
  assert.equal(S.reminderFireView(stateWith(), abs('2026-12-20T24:00', 'UTC')), null);
  assert.equal(S.reminderFireView(stateWith(), abs('2026-12-20 10:00', 'UTC')), null);
});

test('消えた予定・終日の予定（設計書に決めが無い：核の動きをそのまま写す）', () => {
  const dead = { ...EV('e', '2026-12-20T19:00', 'UTC'), deletedAt: '2026-12-01T00:00:00.000Z' };
  assert.equal(iso(Reminders.reminderFireAt(stateWith(dead), rel('e', 30))), null, '消えた予定の相対は鳴る時刻なし（行は残る）');
  assert.equal(S.reminderFireView(stateWith(dead), rel('e', 30)), null);
  // 終日の予定：核は当日の現地 0:00 − 量。画面の表示も同じ時刻（予約の側と割れない）
  const allDay = EV('d', '2026-12-20', 'Asia/Tokyo', true);
  assert.equal(iso(Reminders.reminderFireAt(stateWith(allDay), rel('d', 60))), '2026-12-19T14:00:00.000Z');
  const v = S.reminderFireView(stateWith(allDay), rel('d', 60));
  assert.deepEqual([v.iso, v.date, v.time, v.zone], ['2026-12-19T14:00:00.000Z', '2026-12-19', '23:00', 'Asia/Tokyo']);
});

// ─── (2) 時刻帯の区間の表による検算 ─────────────────────────────────────────────────

const fmtCache = new Map();
function offsetMs(ms, tz) {
  let f = fmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
    fmtCache.set(tz, f);
  }
  const p = {};
  for (const part of f.formatToParts(new Date(ms))) if (part.type !== 'literal') p[part.type] = Number(part.value);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ms / 1000) * 1000;
}

/** 区間 `[{ start, end, off }]`（ms）。`from`〜`to` を6時間刻みで見て、差が変わった所を秒まで二分探索する */
function buildSegments(tz, fromIso, toIso) {
  const from = Date.parse(fromIso);
  const to = Date.parse(toIso);
  const STEP = 6 * 3600_000;
  const segs = [];
  let start = from;
  let off = offsetMs(from, tz);
  for (let t = from + STEP; t <= to; t += STEP) {
    const o = offsetMs(t, tz);
    if (o === off) continue;
    let lo = t - STEP; // 差が off の側
    let hi = t; // 差が o の側
    while (hi - lo > 1000) {
      const mid = Math.floor((lo + hi) / 2000) * 1000;
      if (offsetMs(mid, tz) === off) lo = mid; else hi = mid;
    }
    segs.push({ start, end: hi, off });
    start = hi;
    off = o;
  }
  segs.push({ start, end: to + 1, off });
  return segs;
}

/** 壁時計（UTC として読んだ ms）→ 瞬間。重なる時刻は早い方・存在しない時刻は切り替えの前の差で読む（直後へ進む） */
function oracleInstant(segs, wall) {
  let best = null;
  for (const s of segs) {
    const c = wall - s.off;
    if (c >= s.start && c < s.end && (best === null || c < best)) best = c;
  }
  if (best !== null) return best;
  for (let i = 0; i + 1 < segs.length; i++) {
    if (wall - segs[i].off >= segs[i].end && wall - segs[i + 1].off < segs[i + 1].start) return wall - segs[i].off;
  }
  return null;
}

const wallMs = (local) => Date.UTC(+local.slice(0, 4), +local.slice(5, 7) - 1, +local.slice(8, 10), +local.slice(11, 13), +local.slice(14, 16));
const localOf = (ms) => new Date(ms).toISOString().slice(0, 16);

const ZONES = [
  'Europe/Paris', 'Europe/London', 'America/New_York', 'America/Los_Angeles', 'America/St_Johns', 'America/Sao_Paulo',
  'Australia/Sydney', 'Australia/Lord_Howe', 'Pacific/Auckland', 'Asia/Kolkata', 'Asia/Kathmandu', 'Asia/Tokyo', 'Pacific/Kiritimati', 'Pacific/Pago_Pago', 'UTC',
];
const OFFSETS = [0, 1, 30, 59, 60, 90, 120, 1440, 2880, 10080];

test('検算：全時刻帯 × 夏時間の切り替えの前後（15分刻み）× 日付の境目・月末・年末・うるう日 × 量 で、絶対・相対の瞬間が区間の表と一致する（組の数を数える）', (t) => {
  let absCount = 0;
  let relCount = 0;
  let gaps = 0;
  let overlaps = 0;
  for (const tz of ZONES) {
    const segs = buildSegments(tz, '2025-11-01T00:00:00Z', '2029-02-01T00:00:00Z');
    const walls = new Set();
    // 切り替えの前後 ±3時間（壁時計）を15分刻み
    for (let i = 1; i < segs.length; i++) {
      const b = segs[i].start;
      for (const off of [segs[i - 1].off, segs[i].off]) for (let d = -3 * 60; d <= 3 * 60; d += 15) walls.add(b + off + d * 60_000);
    }
    // 日付の境目・月末・年末・うるう日（00:00・00:10・12:00・23:30・23:59）
    for (const day of ['2026-01-01', '2026-02-28', '2026-03-01', '2026-04-30', '2026-12-31', '2027-01-01', '2027-02-28', '2027-03-01', '2028-02-28', '2028-02-29', '2028-03-01', '2028-12-31']) {
      for (const hm of ['00:00', '00:10', '12:00', '23:30', '23:59']) walls.add(wallMs(`${day}T${hm}`));
    }
    for (const w of walls) {
      const local = localOf(w);
      const want = oracleInstant(segs, w);
      assert.notEqual(want, null, `${tz} ${local}: 区間の表で求まる`);
      assert.equal(absAt(local, tz), new Date(want).toISOString(), `絶対 ${tz} ${local}`);
      absCount++;
      const inGap = !segs.some((s) => w - s.off >= s.start && w - s.off < s.end);
      if (inGap) gaps++;
      if (segs.filter((s) => w - s.off >= s.start && w - s.off < s.end).length > 1) overlaps++;
      for (const off of OFFSETS) {
        const got = relAt(local, tz, off);
        assert.equal(got, new Date(want - off * 60_000).toISOString(), `相対 ${tz} ${local} −${off}分`);
        relCount++;
      }
    }
  }
  assert.ok(absCount >= 2000, `絶対の組：${absCount}`);
  assert.ok(relCount >= 20000, `相対の組：${relCount}`);
  assert.ok(gaps >= 80 && overlaps >= 80, `存在しない時刻 ${gaps} 組・重なる時刻 ${overlaps} 組（夏時間のある時刻帯で、境目を実際に踏んでいる）`);
  t.diagnostic(`# 鳴る時刻の検査：絶対 ${absCount} 組・相対 ${relCount} 組（存在しない時刻 ${gaps}・重なる時刻 ${overlaps}）・手で導いた表 ${RELATIVE_TABLE.length + ABSOLUTE_TABLE.length} 組`);
});

test('検算：表示の壁時計（reminderFireView の date・time）は、区間の表で瞬間を壁時計に戻したものと一致する（相対・絶対）', () => {
  let n = 0;
  for (const tz of ['Europe/Paris', 'America/New_York', 'Australia/Lord_Howe', 'Asia/Kathmandu', 'Pacific/Kiritimati']) {
    const segs = buildSegments(tz, '2025-11-01T00:00:00Z', '2029-02-01T00:00:00Z');
    const wallOfInstant = (ms) => { const s = segs.find((x) => ms >= x.start && ms < x.end); return localOf(ms + s.off); };
    for (let i = 1; i < segs.length; i++) {
      const b = segs[i].start;
      for (const d of [-3 * 3600_000, -1800_000, 0, 1800_000, 3 * 3600_000]) {
        const startMs = b + d;
        const startLocal = wallOfInstant(startMs);
        for (const off of [0, 30, 60, 1440]) {
          const v = S.reminderFireView(stateWith(EV('e', startLocal, tz)), rel('e', off));
          const wantInstant = oracleInstant(segs, wallMs(startLocal)) - off * 60_000;
          const wantWall = wallOfInstant(wantInstant);
          assert.deepEqual([v.date, v.time], [wantWall.slice(0, 10), wantWall.slice(11, 16)], `${tz} ${startLocal} −${off}`);
          assert.equal(v.zone, tz);
          n++;
        }
      }
    }
  }
  assert.ok(n >= 200, `表示の組：${n}`);
});

test('量の単位：分・時間・日から分への換算と、設計書の上限（reminderOffsetMaxMinutes）からの単位ごとの上限。境目の ±1', () => {
  const MAX = LIM.reminderOffsetMaxMinutes; // 10080＝7日
  assert.equal(MAX, 10080);
  assert.deepEqual([S.offsetUnitMax('minute'), S.offsetUnitMax('hour'), S.offsetUnitMax('day')], [10080, 168, 7]);
  const ok = (text, unit, minutes) => assert.equal(S.offsetMinutesOf(text, unit), minutes, `${text} ${unit}`);
  ok('0', 'minute', 0); ok('1', 'minute', 1); ok('30', 'minute', 30); ok('10080', 'minute', 10080);
  ok('1', 'hour', 60); ok('2', 'hour', 120); ok('168', 'hour', 10080);
  ok('1', 'day', 1440); ok('7', 'day', 10080);
  ok('１２', 'minute', 12); ok(' 5 ', 'minute', 5);
  for (const [text, unit] of [['10081', 'minute'], ['169', 'hour'], ['8', 'day'], ['-1', 'minute'], ['1.5', 'hour'], ['', 'minute'], ['  ', 'day'], ['abc', 'minute'], ['1e3', 'minute'], ['０x1', 'minute'], ['9999999999', 'minute'], ['٣', 'minute']]) {
    assert.equal(S.offsetMinutesOf(text, unit), null, `${text} ${unit}`);
  }
  // 核の検査と一致：上限ちょうどは通り、+1 は offsetInvalid
  const c = { newId: () => 'r1', now: () => T0 };
  const ev = EV('e', '2026-12-20T19:00', 'UTC');
  const base = { ...V2.EMPTY_PROPLUS_STATE_V2, events: [ev] };
  for (const [minutes, pass] of [[10080, true], [10081, false], [0, true], [-1, false]]) {
    const r = Reminders.addReminder(base, { tripId: 1, ...rel('e', minutes), title: 't' }, c);
    assert.equal(r.ok, pass, String(minutes));
  }
});

test('量 ↔ 単位の往復：0〜10080 分の全部で、(量, 単位) から元の分に戻り、割り切れる一番大きい単位になる', () => {
  for (let m = 0; m <= LIM.reminderOffsetMaxMinutes; m++) {
    const { amount, unit } = S.offsetToAmount(m);
    assert.equal(S.offsetMinutesOf(String(amount), unit), m, String(m));
    const expectUnit = m > 0 && m % 1440 === 0 ? 'day' : m > 0 && m % 60 === 0 ? 'hour' : 'minute';
    assert.equal(unit, expectUnit, String(m));
  }
});

test('相対の量の見せ方（行）：0分前・N分前・N時間前・N日前', () => {
  const part = (m) => S.reminderTriggerPart({ kind: 'relative', offsetMinutes: m });
  assert.deepEqual(part(0), { key: 'proplus.reminders.row.atStart' });
  assert.deepEqual(part(30), { key: 'proplus.reminders.row.minutesBefore', params: { count: 30 } });
  assert.deepEqual(part(90), { key: 'proplus.reminders.row.minutesBefore', params: { count: 90 } });
  assert.deepEqual(part(120), { key: 'proplus.reminders.row.hoursBefore', params: { count: 2 } });
  assert.deepEqual(part(1440), { key: 'proplus.reminders.row.daysBefore', params: { count: 1 } });
  assert.deepEqual(part(10080), { key: 'proplus.reminders.row.daysBefore', params: { count: 7 } });
  assert.deepEqual(S.reminderTriggerPart({ kind: 'absolute', atLocal: '2026-12-20T09:00', tz: 'UTC' }), { key: 'proplus.reminders.row.absolute' });
});

test('wallClockIn：UTC の瞬間を時刻帯の壁時計へ。不正な時刻帯・時刻は null', () => {
  assert.deepEqual(S.wallClockIn(Date.parse('2026-03-29T01:30:00Z'), 'Europe/Paris'), { date: '2026-03-29', time: '03:30' });
  assert.deepEqual(S.wallClockIn(Date.parse('2026-12-31T18:14:00Z'), 'Asia/Kathmandu'), { date: '2026-12-31', time: '23:59' });
  assert.deepEqual(S.wallClockIn(Date.parse('2026-01-01T00:00:00Z'), 'UTC'), { date: '2026-01-01', time: '00:00' }, '0 時は 24 と出ない');
  assert.equal(S.wallClockIn(Number.NaN, 'UTC'), null);
  assert.equal(S.wallClockIn(0, 'No/Such'), null);
  assert.equal(S.wallClockIn(0, ''), null);
});

// ─── H-X25：終了した旅行のリマインダー。鳴る時刻と一覧の行は変えない（鳴らさないのは通知の計画と射影だけ。画面の表示は今回変えない） ───

test('H-X25：終了した旅行のリマインダーも、鳴る時刻（reminderFireAt）・鳴るかの判定（isReminderActive）・一覧の行の状態は今まで通り。通知の計画だけが除く', async () => {
  const N = await import('./proplus-notifications-core.ts');
  const now = new Date('2026-12-01T00:00:00.000Z');
  const ev = EV('e', '2026-12-05T10:00', 'Europe/Paris');
  let s = { ...V2.EMPTY_PROPLUS_STATE_V2, events: [ev] };
  const clk = { now: () => T0, newId: (() => { let n = 0; return () => `r${++n}`; })() };
  const added = Reminders.addReminder(s, { tripId: 1, ...rel('e', 30), title: 'to Louvre' }, clk);
  assert.equal(added.ok, true);
  s = added.state;
  const r = s.reminders[0];
  const fire = '2026-12-05T08:30:00.000Z'; // 10:00 CET の30分前
  assert.equal(iso(Reminders.reminderFireAt(s, r)), fire);
  assert.equal(Reminders.isReminderActive(s, r), true);
  const rows = S.buildReminderRows(s, 1, now);
  assert.deepEqual(rows.map((x) => [x.reminder.id, x.status, x.fire?.iso]), [[r.id, 'upcoming', fire]], '一覧の行：旅行が終了していても「これから鳴る」のまま（表示は変えない）');
  const plan = (endedTripIds) => N.planNotifications({ state: s, access: 'full', loadStatus: { status: 'ok' }, now, scheduled: {}, endedTripIds });
  assert.deepEqual(plan(new Set()).desired.map((d) => d.fireAt), [fire]);
  assert.deepEqual(plan(new Set([1])).desired, [], '通知の計画は、終了した旅行（1）のものを除く');
});
