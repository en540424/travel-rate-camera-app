/**
 * GX-18 G5「週の始まり」の検証（設計書 §4-6・§6-3・D10・M4）。
 *   (A) 日曜始まり（フラグが偽の今の本番＝`REGION_FORMAT.firstWeekday` が 0）の格子が、変更前の `buildCalendar`（`calendar/index.tsx`）と
 *       2000〜2040 年の全月で同じ（`day`・`dateKey`・`inMonth`）。端末のタイムゾーンを変えても（子プロセスの `TZ`）同じ
 *   (B) 月曜・土曜など7通りの週の始まり：先頭の曜日・日の欠け・マスの数・前後の月の埋め・曜日の列・曜日（0〜6）が各マスに付く
 *   (C) カレンダーの画面が持つ他の計算（選んだ日・今日の印・月をまたぐ移動・月の記録の割り当て）が、週の始まりを変えても壊れない
 *   (D) 静的：色は曜日で付ける（列の番号では付けない）。見出しとマスの両方。`buildCalendar` を持たない・`REGION_FORMAT.firstWeekday` を渡す
 */
import { deepEqual, equal, ok } from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { join } from 'node:path';
import { test } from 'node:test';

register('../lib/proplus/ts-resolve-hook.mjs', import.meta.url);
const L = await import('./locale-date-core.ts');
const H = await import('./history-date-core.ts');
const RC = await import('./region-format-core.ts');

const SRC = join(import.meta.dirname, '..');
const lf = (s) => s.replace(/\r\n/g, '\n');
const read = (...p) => lf(readFileSync(join(SRC, ...p), 'utf8'));
const code = (s) => lf(s).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

/** 変更前（a4abadf）の `buildCalendar`（`calendar/index.tsx`）の写し。`month` は 0 から */
function legacyBuildCalendar(year, month) {
  const firstDow = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const daysInPrev = new Date(year, month, 0).getDate();
  const cells = [];
  for (let i = firstDow - 1; i >= 0; i--) {
    const d = daysInPrev - i;
    cells.push({ day: d, dateKey: H.toDateKey(new Date(year, month - 1, d)), isCurrentMonth: false });
  }
  for (let d = 1; d <= daysInMonth; d++) {
    cells.push({ day: d, dateKey: H.toDateKey(new Date(year, month, d)), isCurrentMonth: true });
  }
  const trailing = cells.length % 7 === 0 ? 0 : 7 - (cells.length % 7);
  for (let d = 1; d <= trailing; d++) {
    cells.push({ day: d, dateKey: H.toDateKey(new Date(year, month + 1, d)), isCurrentMonth: false });
  }
  return cells;
}

const FIRST_WEEKDAYS = [0, 1, 2, 3, 4, 5, 6];

// ─── weekdayColumns ───────────────────────────────────────────────────────

test('weekdayColumns：[fw, fw+1, …] を7で割った余り。日曜 0・月曜 1・土曜 6。不正な値は日曜始まり', () => {
  deepEqual(L.weekdayColumns(0), [0, 1, 2, 3, 4, 5, 6]);
  deepEqual(L.weekdayColumns(1), [1, 2, 3, 4, 5, 6, 0]);
  deepEqual(L.weekdayColumns(6), [6, 0, 1, 2, 3, 4, 5]);
  for (const fw of FIRST_WEEKDAYS) {
    const cols = L.weekdayColumns(fw);
    equal(cols.length, 7);
    equal(cols[0], fw);
    deepEqual([...cols].sort(), [0, 1, 2, 3, 4, 5, 6], '7曜日が1回ずつ');
  }
  for (const bad of [-1, 7, 8, 1.5, NaN, Infinity, null, undefined, '1', {}, [], true]) {
    deepEqual(L.weekdayColumns(bad), [0, 1, 2, 3, 4, 5, 6], String(bad));
  }
});

// ─── (A) 日曜始まりは変更前と同じ ────────────────────────────────────────

/**
 * 正しい暦（UTC の日付だけで作る。端末のタイムゾーンに依らない）。独立検品の指摘（R1）：旧い式（真夜中の `new Date(y, m, d)`）は、
 * 真夜中に夏時間が切り替わる地域（Asia/Gaza の 2040-10・America/Recife の 2000-10 など）で同じ日を2回出して1日抜かすので、比べる相手にしない
 */
function utcCalendar(year, month0, firstWeekday) {
  const pad = (n) => String(n).padStart(2, '0');
  const first = new Date(Date.UTC(year, month0, 1)).getUTCDay();
  const lead = (first - firstWeekday + 7) % 7;
  const daysInMonth = new Date(Date.UTC(year, month0 + 1, 0)).getUTCDate();
  const total = Math.ceil((lead + daysInMonth) / 7) * 7;
  const cells = [];
  for (let i = 0; i < total; i++) {
    const t = new Date(Date.UTC(year, month0, 1 - lead + i));
    cells.push({
      day: t.getUTCDate(),
      dateKey: `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`,
      inMonth: t.getUTCMonth() === month0,
      weekday: t.getUTCDay(),
    });
  }
  return cells;
}

/**
 * 暦の日が丸ごと無い月（日付変更線の移動）。ここでは新しい式でも正しい暦にならない（正午の `Date` でも、存在しない日は翌日になるため）。
 * 設計書 §6-3 の例外の表。**この表に無い月が崩れたら不合格**（表が増えたら気づく）
 */
const MISSING_DAY_MONTHS = {
  // 2012-1 は格子の先頭に 2011-12 の日（12-30 が無い）が入る
  'Pacific/Apia': ['2011-12', '2012-1'],
  'Pacific/Fakaofo': ['2011-12', '2012-1'],
};

/** この試験を流しているタイムゾーン（TZ を変えて流した時の例外の表を引く） */
const THIS_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;

test('(A) 正しい暦（UTC で作る）と同じ：2000〜2040 年の全月（492か月）× 7通りの週の始まりで、day・dateKey・inMonth・weekday が同じ（この試験の実行のタイムゾーンで）', () => {
  let months = 0;
  let cells = 0;
  const bad = new Set();
  for (let year = 2000; year <= 2040; year++) {
    for (let month0 = 0; month0 < 12; month0++) {
      for (const fw of FIRST_WEEKDAYS) {
        const ref = utcCalendar(year, month0, fw);
        const now = L.buildMonthGrid(year, month0 + 1, fw);
        if (JSON.stringify(now) !== JSON.stringify(ref)) bad.add(`${year}-${month0 + 1}`);
        if (fw === 0) {
          months++;
          cells += now.length;
        }
      }
    }
  }
  // 崩れてよいのは、暦の日が丸ごと無い月（例外の表）だけ。表に無い月が崩れても、表の月が崩れなくても落ちる（完全一致）
  deepEqual([...bad], MISSING_DAY_MONTHS[THIS_ZONE] ?? [], `タイムゾーン ${THIS_ZONE} で暦が崩れる月（例外の表と完全に同じでなければならない）`);
  equal(months, 492);
  ok(cells > 17000);
});

test('(A) 日曜始まり：変更前の buildCalendar と、差の出ない範囲（2012〜2039 年の全月・336か月）で同じ（day・dateKey・inMonth）', (t) => {
  // 旧い式は真夜中から日付を作るので、真夜中に夏時間が切り替わる月（2000〜2011・2040 年の一部）では旧い式の側が崩れる。比べるのは差の出ない範囲だけ
  let months = 0;
  let cells = 0;
  for (let year = 2012; year <= 2039; year++) {
    for (let month0 = 0; month0 < 12; month0++) {
      const old = legacyBuildCalendar(year, month0);
      const now = L.buildMonthGrid(year, month0 + 1, 0);
      deepEqual(now.map((c) => ({ day: c.day, dateKey: c.dateKey, isCurrentMonth: c.inMonth })), old, `${year}-${month0 + 1}`);
      months++;
      cells += now.length;
    }
  }
  equal(months, 336);
  t.diagnostic(`日曜始まり：${months}か月・${cells}マスで変更前の buildCalendar と違い 0（2012〜2039年）`);
});

test('(A) 正しい暦と同じ（週の始まり7通り・マスの曜日を含む）は、端末のタイムゾーンを変えても同じ（子プロセスの TZ：夏時間が真夜中に切り替わる地域・UTC+14・日付変更線の移動を含む）', () => {
  const script = `
    import { register } from 'node:module';
    register(${JSON.stringify(new URL('../lib/proplus/ts-resolve-hook.mjs', import.meta.url).href)});
    const L = await import(${JSON.stringify(new URL('./locale-date-core.ts', import.meta.url).href)});
    const H = await import(${JSON.stringify(new URL('./history-date-core.ts', import.meta.url).href)});
    ${legacyBuildCalendar.toString().replace('function legacyBuildCalendar', 'function legacy')}
    ${utcCalendar.toString()}
    const bad = [];
    let months = 0, legacyDiff = 0, legacyMonths = 0, weekdayChecked = 0;
    for (let y = 2000; y <= 2040; y++) for (let m = 0; m < 12; m++) {
      let broken = false;
      for (let fw = 0; fw < 7; fw++) {
        const now = L.buildMonthGrid(y, m + 1, fw);
        if (JSON.stringify(now) !== JSON.stringify(utcCalendar(y, m, fw))) broken = true;
        if (now.every((c) => Number.isInteger(c.weekday))) weekdayChecked++;
      }
      if (broken) bad.push(y + '-' + (m + 1));
      months++;
      if (y >= 2012 && y <= 2039) {
        legacyMonths++;
        const a = JSON.stringify(legacy(y, m));
        const b = JSON.stringify(L.buildMonthGrid(y, m + 1, 0).map((c) => ({ day: c.day, dateKey: c.dateKey, isCurrentMonth: c.inMonth })));
        if (a !== b) legacyDiff++;
      }
    }
    console.log(JSON.stringify({ tz: process.env.TZ, bad, months, legacyDiff, legacyMonths, weekdayChecked }));
  `;
  const zones = [
    'Asia/Tokyo', 'America/Los_Angeles', 'Europe/Berlin', 'Pacific/Kiritimati', 'Pacific/Pago_Pago', 'America/Sao_Paulo', 'Pacific/Honolulu',
    'Asia/Gaza', 'America/Recife', 'Pacific/Apia', 'Pacific/Fakaofo',
  ];
  for (const tz of zones) {
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', script], { env: { ...process.env, TZ: tz }, encoding: 'utf8' });
    const last = r.stdout.trim().split('\n').pop();
    const out = JSON.parse(last);
    equal(out.tz, tz);
    equal(out.months, 492);
    equal(out.legacyMonths, 336);
    equal(out.weekdayChecked, 492 * 7, 'すべてのマスに曜日（整数）が付く');
    deepEqual(out.bad, MISSING_DAY_MONTHS[tz] ?? [], `${tz}: 正しい暦と違う月（暦の日が丸ごと無い月だけが例外）${r.stderr.slice(0, 300)}`);
    equal(out.legacyDiff, 0, `${tz}: 旧い式との違い（2012〜2039年）`);
  }
});

// ─── (B) 週の始まり7通り ─────────────────────────────────────────────────

test('(B) §4-6 の表：2026-02・2026-06・2026-08・2027-02 × 日曜・月曜・土曜の空きとマスの数', () => {
  const rows = [
    // [年, 月, 日曜(空き,マス), 月曜, 土曜]
    [2026, 2, [0, 28], [6, 35], [1, 35]],
    [2026, 6, [1, 35], [0, 35], [2, 35]],
    [2026, 8, [6, 42], [5, 42], [0, 35]],
    [2027, 2, [1, 35], [0, 28], [2, 35]],
  ];
  for (const [y, m, sun, mon, sat] of rows) {
    for (const [fw, [lead, total]] of [[0, sun], [1, mon], [6, sat]]) {
      const g = L.buildMonthGrid(y, m, fw);
      equal(g.length, total, `${y}-${m} fw=${fw} のマス`);
      equal(g.findIndex((c) => c.inMonth), lead, `${y}-${m} fw=${fw} の空き`);
    }
  }
});

test('(B) 全週の始まり × 2000〜2040 年の全月：先頭のマスの曜日＝firstWeekday・その月の日が全部ある・マスの数は7の倍数・前の月の空き／次の月の埋めは6以下・日が連続・曜日が順に巡る', (t) => {
  let checked = 0;
  const broken = new Set();
  for (const fw of FIRST_WEEKDAYS) {
    for (let year = 2000; year <= 2040; year++) {
      for (let month1 = 1; month1 <= 12; month1++) {
        try {
        const g = L.buildMonthGrid(year, month1, fw);
        const tag = `fw=${fw} ${year}-${month1}`;
        equal(g.length % 7, 0, `${tag}: 7の倍数`);
        equal(g[0].weekday, fw, `${tag}: 先頭の曜日`);
        const dim = new Date(year, month1, 0).getDate();
        const inMonth = g.filter((c) => c.inMonth);
        equal(inMonth.length, dim, `${tag}: その月の日が全部ある`);
        deepEqual(inMonth.map((c) => c.day), Array.from({ length: dim }, (_, i) => i + 1), `${tag}: 1日から順`);
        const lead = g.findIndex((c) => c.inMonth);
        const trail = g.length - 1 - g.map((c) => c.inMonth).lastIndexOf(true);
        ok(lead >= 0 && lead <= 6, `${tag}: 前の月の空き ${lead}`);
        ok(trail >= 0 && trail <= 6, `${tag}: 次の月の埋め ${trail}`);
        // 先頭の空きは前の月の日・末尾の埋めは次の月の日（inMonth が偽）
        for (const c of g.slice(0, lead)) ok(!c.inMonth);
        for (const c of g.slice(g.length - trail)) ok(!c.inMonth);
        // 全マスの日付が1日ずつ進む・曜日が fw から順に巡る・dateKey の曜日と weekday が合う
        for (let i = 0; i < g.length; i++) {
          equal(g[i].weekday, (fw + i) % 7, `${tag}[${i}]: 列の曜日`);
          const [y, m, d] = g[i].dateKey.split('-').map(Number);
          const date = new Date(y, m - 1, d, 12);
          equal(date.getDay(), g[i].weekday, `${tag}[${i}]: dateKey の曜日`);
          equal(date.getDate(), g[i].day, `${tag}[${i}]: day と dateKey`);
          if (i > 0) ok(g[i].dateKey > g[i - 1].dateKey, `${tag}[${i}]: 日が進む`);
        }
        checked++;
        } catch {
          broken.add(`${year}-${month1}`);
        }
      }
    }
  }
  // 性質が崩れてよいのは、暦の日が丸ごと無い月（例外の表）だけ。表に無い月が崩れても落ちる（完全一致）
  deepEqual([...broken].sort(), [...(MISSING_DAY_MONTHS[THIS_ZONE] ?? [])].sort(), `タイムゾーン ${THIS_ZONE} で性質が崩れる月`);
  t.diagnostic(`週の始まり7通り × 492か月 = ${checked} 通りの格子の性質を確認`);
});

test('(B) 各マスの weekday は日付そのものの曜日（日曜・土曜の色を曜日で付ける根拠）。前後の月のマスも同じ', () => {
  for (const fw of [1, 6]) {
    const g = L.buildMonthGrid(2026, 6, fw);
    const sundays = g.filter((c) => c.weekday === 0).map((c) => c.dateKey);
    const saturdays = g.filter((c) => c.weekday === 6).map((c) => c.dateKey);
    // 2026-06-07・14・21・28 が日曜、06-06・13・20・27 が土曜
    for (const d of ['2026-06-07', '2026-06-14', '2026-06-21', '2026-06-28']) ok(sundays.includes(d), `fw=${fw} ${d}`);
    for (const d of ['2026-06-06', '2026-06-13', '2026-06-20', '2026-06-27']) ok(saturdays.includes(d), `fw=${fw} ${d}`);
    // 列の番号では日曜にならない：月曜始まりの日曜は 6列目・土曜始まりの日曜は 1列目
    const col = (key) => g.findIndex((c) => c.dateKey === key) % 7;
    equal(col('2026-06-07'), fw === 1 ? 6 : 1);
    equal(col('2026-06-06'), fw === 1 ? 5 : 0);
  }
});

test('(B) 不正な週の始まりは日曜始まり（読めない時は日曜）', () => {
  const base = L.buildMonthGrid(2026, 6, 0);
  for (const bad of [-1, 7, 1.5, NaN, null, undefined, '1']) deepEqual(L.buildMonthGrid(2026, 6, bad), base, String(bad));
});

test('(B) normalizeFirstWeekday（端末の 1〜7）→ buildMonthGrid の先頭：1＝日曜・2＝月曜・7＝土曜。読めない時は日曜', () => {
  const cases = [[1, 0], [2, 1], [3, 2], [4, 3], [5, 4], [6, 5], [7, 6], [0, 0], [8, 0], [null, 0], [undefined, 0], ['2', 0]];
  for (const [device, want] of cases) {
    const fw = RC.normalizeFirstWeekday(device);
    equal(fw, want, String(device));
    equal(L.buildMonthGrid(2026, 6, fw)[0].weekday, want);
  }
});

// ─── (C) 画面のほかの計算が壊れない ──────────────────────────────────────

/** 画面と同じ計算：記録の日付キー → 行、選んだ日の行、今日の印、月の集計の接頭辞 */
function screenModel({ year, month0, fw, todayKey, selected, recordKeys }) {
  const cells = L.buildMonthGrid(year, month0 + 1, fw);
  const grouped = new Map();
  for (const k of recordKeys) grouped.set(k, (grouped.get(k) ?? 0) + 1);
  const prefix = `${year}-${String(month0 + 1).padStart(2, '0')}`;
  const monthRows = recordKeys.filter((k) => k.startsWith(prefix));
  const rows = [];
  for (let r = 0; r < cells.length / 7; r++) rows.push(cells.slice(r * 7, r * 7 + 7));
  return {
    cells,
    rows,
    todayCells: cells.filter((c) => c.dateKey === todayKey),
    selectedCells: cells.filter((c) => c.dateKey === selected),
    // hasEntries は表示月の日だけ（前後の月のはみ出しは出さない）
    entryDays: cells.filter((c) => (grouped.get(c.dateKey) ?? 0) > 0 && c.inMonth).map((c) => c.dateKey),
    monthRowCount: monthRows.length,
    // 週ごとの合計に当たる計算（各行の記録の件数。この画面は週の合計を持たないが、行ごとの集計が総和と合うことを確かめる）
    weekSums: rows.map((row) => row.reduce((n, c) => n + (c.inMonth ? (grouped.get(c.dateKey) ?? 0) : 0), 0)),
  };
}

test('(C) 週の始まりを変えても、今日の印・選んだ日・記録のある日・月の集計・週ごとの合計が壊れない（月曜始まり・土曜始まり・日曜始まり）', () => {
  const records = ['2026-06-01', '2026-06-01', '2026-06-06', '2026-06-07', '2026-06-15', '2026-06-30', '2026-05-31', '2026-07-01'];
  const base = screenModel({ year: 2026, month0: 5, fw: 0, todayKey: '2026-06-15', selected: '2026-06-07', recordKeys: records });
  for (const fw of [1, 6, 3]) {
    const m = screenModel({ year: 2026, month0: 5, fw, todayKey: '2026-06-15', selected: '2026-06-07', recordKeys: records });
    deepEqual(m.entryDays, base.entryDays, `fw=${fw}: 記録のある日（表示月の日だけ）`);
    equal(m.monthRowCount, base.monthRowCount, `fw=${fw}: 月の集計の件数`);
    equal(m.todayCells.length, 1, `fw=${fw}: 今日の印は1か所`);
    equal(m.todayCells[0].inMonth, true);
    equal(m.selectedCells.length, 1, `fw=${fw}: 選んだ日は1か所`);
    equal(m.selectedCells[0].dateKey, '2026-06-07');
    equal(m.weekSums.reduce((a, b) => a + b, 0), base.weekSums.reduce((a, b) => a + b, 0), `fw=${fw}: 週の合計の総和＝月の件数`);
    equal(m.weekSums.reduce((a, b) => a + b, 0), 6, '表示月の記録（6月の6件）');
    equal(m.rows.every((r) => r.length === 7), true);
  }
  // 前後の月のはみ出し（2026-05-31・2026-07-01 が格子に現れうる）に記録があっても、表示月の集計に入らない
  const mon = screenModel({ year: 2026, month0: 5, fw: 1, todayKey: '2026-06-15', selected: null, recordKeys: records });
  equal(mon.entryDays.includes('2026-05-31'), false);
  equal(mon.entryDays.includes('2026-07-01'), false);
});

test('(C) 月をまたぐ移動（前月・翌月・年またぎ）で、どの週の始まりでも格子が崩れない。今日が前後の月のはみ出しに現れても今日の印は表示月の日にだけ付く', () => {
  const step = (y, m0, d) => {
    let ny = y;
    let nm = m0 + d;
    if (nm < 0) { nm = 11; ny--; } else if (nm > 11) { nm = 0; ny++; }
    return [ny, nm];
  };
  for (const fw of FIRST_WEEKDAYS) {
    let [y, m0] = [2025, 10];
    for (let i = 0; i < 40; i++) {
      [y, m0] = step(y, m0, 1);
      const g = L.buildMonthGrid(y, m0 + 1, fw);
      equal(g.length % 7, 0);
      equal(g.filter((c) => c.inMonth).length, new Date(y, m0 + 1, 0).getDate());
      // 同じ dateKey が1つの格子に2回現れない（key={cell.dateKey} が重ならない）
      equal(new Set(g.map((c) => c.dateKey)).size, g.length, `fw=${fw} ${y}-${m0 + 1}: dateKey が重ならない`);
    }
    for (let i = 0; i < 40; i++) {
      [y, m0] = step(y, m0, -1);
      const g = L.buildMonthGrid(y, m0 + 1, fw);
      equal(new Set(g.map((c) => c.dateKey)).size, g.length);
    }
  }
  // 今日（2026-06-30）が7月の格子の前のはみ出しに現れる：今日の印は inMonth の時だけ（画面は !isSelected && 今日の印を cell.dateKey === todayKey で出す。前月のマスにも出てよいかは画面の今の動き）
  const july = L.buildMonthGrid(2026, 7, 1);
  ok(july.some((c) => c.dateKey === '2026-06-29' && !c.inMonth));
});

// ─── (D) 静的：画面 ───────────────────────────────────────────────────────

const cal = read('app', '(tabs)', '(records)', 'calendar', 'index.tsx');
const calCode = code(cal);

test('(D) 静的：calendar/index.tsx は buildCalendar を持たず、buildMonthGrid に REGION_FORMAT.firstWeekday を渡す。見出しは weekdayColumns の順', () => {
  ok(!/function buildCalendar\b|\bbuildCalendar\(/.test(calCode), 'buildCalendar を持たない');
  ok(/import \{ buildMonthGrid, type MonthCell, weekdayColumns \} from '@\/utils\/locale-date-core';/.test(calCode));
  ok(/import \{ REGION_FORMAT \} from '@\/i18n\/region-format';/.test(calCode));
  ok(calCode.includes('buildMonthGrid(displayYear, displayMonth + 1, REGION_FORMAT.firstWeekday)'));
  ok(calCode.includes('weekdayColumns(REGION_FORMAT.firstWeekday).map((weekday) =>'));
  ok(/t\(WEEKDAY_SHORT_KEYS\[weekday\]\)/.test(calCode), '見出しの文字は曜日の番号で引く');
  ok(!/WEEKDAY_SHORT_KEYS\.map\(/.test(calCode), '日曜始まりの並びを直に map しない');
});

/** `styles.sunday`・`styles.saturday` を含む行が、列の番号での比較を持たず `weekday` で比べているか。違反の行を返す */
export function weekdayColorViolations(src) {
  const bad = [];
  for (const line of code(src).split('\n')) {
    if (!/styles\.(sunday|saturday)/.test(line)) continue;
    if (/\b(i|colIdx|col|index|idx)\s*===\s*[06]\b/.test(line)) bad.push(`列の番号で色を付けている: ${line.trim()}`);
    if (!/weekday\s*===\s*[06]/.test(line)) bad.push(`曜日（weekday）で色を付けていない: ${line.trim()}`);
  }
  return bad;
}

test('(D) 静的：曜日の色は曜日で付ける。styles.sunday・styles.saturday を含む行（見出し2行・日付のマス2行）に列の番号の比較が無く、weekday の比較がある', () => {
  deepEqual(weekdayColorViolations(cal), []);
  const lines = calCode.split('\n').filter((l) => /styles\.(sunday|saturday)/.test(l));
  equal(lines.length, 4, '見出しの日曜・土曜と、日付のマスの日曜・土曜');
  ok(lines.some((l) => /cell\.weekday === 0 && styles\.sunday/.test(l)));
  ok(lines.some((l) => /cell\.weekday === 6 && styles\.saturday/.test(l)));
  ok(lines.some((l) => /^\s*weekday === 0 && styles\.sunday/.test(l)));
  ok(lines.some((l) => /^\s*weekday === 6 && styles\.saturday/.test(l)));
});

test('(D) 静的：列の番号で色を付ける書き換え・曜日の比べを落とす書き換えを検出する', () => {
  const mutations = [
    ['見出しを列の番号に戻す', cal.replace('weekdayColumns(REGION_FORMAT.firstWeekday).map((weekday) =>', 'weekdayColumns(REGION_FORMAT.firstWeekday).map((weekday, i) =>').replace(/weekday === 0 && styles\.sunday/, 'i === 0 && styles.sunday')],
    ['日付のマスを列の番号に戻す', cal.replace('cell.weekday === 0 && styles.sunday', 'colIdx === 0 && styles.sunday')],
    ['日付のマスの土曜を列の番号に戻す', cal.replace('cell.weekday === 6 && styles.saturday', 'colIdx === 6 && styles.saturday')],
    ['日付のマスの色の条件を落とす（常に日曜の色）', cal.replace('cell.weekday === 0 && styles.sunday', 'true && styles.sunday')],
  ];
  for (const [name, src] of mutations) {
    ok(src !== cal, `${name}: 書き換えが当たっている`);
    ok(weekdayColorViolations(src).length > 0, `${name}: 検出される`);
  }
});

test('(D) 静的：週の始まりは起動の時に決まる定数（REGION_FORMAT）から。画面の中で変えない・端末の値を直に読まない', () => {
  ok(!/expo-localization|getCalendars|firstWeekday\s*=[^=]/.test(calCode), '端末の値を画面から直に読まない・代入しない');
  const occurrences = calCode.match(/REGION_FORMAT\.firstWeekday/g) ?? [];
  equal(occurrences.length, 2, '格子と見出しの2か所だけ');
});
