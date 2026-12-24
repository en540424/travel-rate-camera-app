/**
 * Apple 連携の JS の部分（AW-01 射影の形の広げ・AW-02 外からの入口の表）の「変異テスト」。守りを1つずつ壊した版を作り、対応するテストが**落ちる**ことを確かめる
 * （落ちなければ、そのテストは守りを止めていない）。作りは `scripts/proplus-mutation-check.mjs` と同じ：変異ごとに `find` の文字列を `replace` に置き換えて
 * 該当のテストを流し、終わったら必ず元の中身へ戻す（戻した後に中身が同じかも確かめる）。git は使わない。
 *
 * 実行：
 *   node scripts/aw-mutation-check.mjs            全部流す（終了コード 0＝全部の変異が落ちた）
 *   node scripts/aw-mutation-check.mjs AW01       id が `AW01` で始まる変異だけ流す（`AW02` も同じ）
 *   node scripts/aw-mutation-check.mjs --check    ソースを書き換えず、全部の変異の `find` が今のソースに1か所だけあることを確かめる
 *
 * 変異の選び方：動きが変わらない変異（等しい変異）は入れない。入れた変異が生き残ったら、テストを足すか、届く別の変異に差し替える。
 * 流す時は1本ずつ順に（`proplus-mutation-check.mjs` と同時に流さない：同じ試験のファイルを読むため、結果が混ざる）。
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { guardCli, refuse } from './lib/mutation-cli-guard.mjs';

guardCli(import.meta.url);

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const T = 'src/lib/proplus';
const PROJ = `${T}/apple-projection-core.ts`;
const PROJT = `${T}/apple-projection-core.test.mjs`;
const CONFIG = 'src/config/apple-companion.ts';
const DEEP = 'src/lib/deep-link-core.ts';
const NI = 'src/app/+native-intent.tsx';
const DEEPT = 'src/lib/deep-link-core.test.mjs';
const LAB = `${T}/apple-labels-core.ts`;
const LABT = `${T}/apple-labels-core.test.mjs`;
const WOPS = `${T}/proplus-watch-ops-core.ts`;
const WOPST = `${T}/proplus-watch-ops-core.test.mjs`;
const BRIDGE = `${T}/widget-bridge-runtime.ts`;
const WINDOWT = `${T}/apple-watch-window.test.mjs`;
const DICT = (lang) => `src/i18n/dict/${lang}.ts`;

/** @type {{ id: string, file: string, find: string, replace: string, tests: string[] }[]} */
const MUTANTS = [
  // ─── AW-01：権限（INV-19・INV-23） ───
  { id: 'AW01-01 知らない access を full として扱う（中身を出さない側へ倒さない）', file: PROJ, find: "? (access as ProPlusAccess) : 'hidden';", replace: "? (access as ProPlusAccess) : 'full';", tests: [PROJT] },
  { id: 'AW01-02 full で blocked・読み込み中の時に空の射影を書く（前の射影を残さない）', file: PROJ, find: "if (mode === 'skip') return 'skip';", replace: "if (mode === 'skip') return 'empty';", tests: [PROJT] },
  { id: 'AW01-03 locked の外枠の locked を false にする', file: PROJ, find: "locked: true, lockedReason: reason === 'none' ? 'hidden' : reason,", replace: "locked: false, lockedReason: reason === 'none' ? 'hidden' : reason,", tests: [PROJT] },
  { id: "AW01-04 locked の validUntil を入れる（null にしない）", file: PROJ, find: "validUntil: null, access,\n    locked: true,", replace: "validUntil: projectionValidUntil(new Date(0)), access,\n    locked: true,", tests: [PROJT] },
  { id: 'AW01-05 ウィジェットの locked に旅行の名前を入れる', file: PROJ, find: "kind: 'widget', quickLaunch: true, trip: null, today: null,", replace: "kind: 'widget', quickLaunch: true, trip: input.trip ? { id: input.trip.id, name: input.trip.name } : null, today: null,", tests: [PROJT] },
  { id: "AW01-06 Watch の locked の ack を捨てる（rejected_locked を返せない）", file: PROJ, find: "ack: sanitizeAck(read(() => rec.ack)), totals: null,", replace: "ack: [], totals: null,", tests: [PROJT] },
  { id: 'AW01-07 Watch の empty で渡された state を使う', file: PROJ, find: "const state = mode === 'empty' ? EMPTY_PROPLUS_STATE_V2 : input.state;\n  const trip = mode === 'empty' ? null : input.trip;", replace: "const state = input.state;\n  const trip = mode === 'empty' ? null : input.trip;", tests: [PROJT] },
  { id: 'AW01-08 Watch の empty で旅行を出す', file: PROJ, find: "const trip = mode === 'empty' ? null : input.trip;", replace: "const trip = input.trip;", tests: [PROJT] },
  { id: 'AW01-09 empty を content として扱う', file: PROJ, find: "if (mode === 'locked' || !proPlusCapability(access, kind).deliver) return 'locked';\n  return mode;", replace: "if (mode === 'locked' || !proPlusCapability(access, kind).deliver) return 'locked';\n  return 'content';", tests: [PROJT] },
  { id: "AW01-10 locked の案内の文を引数つきで作る（件数などが入る道）", file: PROJ, find: "labels: pickLabels(read(() => rec.labels), keys),", replace: "labels: pickLabels(read(() => rec.labels), keys, Object.fromEntries(keys.map((k) => [k, { count: 1 }]))),", tests: [PROJT] },
  { id: 'AW01-11 locked の案内の文のキーを入れ替える（失効の案内を未契約の文にする）', file: PROJ, find: "not_proplus: 'locked.upsell', expired_view_only: 'locked.expired', hidden: 'locked.hidden',", replace: "not_proplus: 'locked.expired', expired_view_only: 'locked.upsell', hidden: 'locked.hidden',", tests: [PROJT] },
  // ─── AW-01：入れないもの・欄 ───
  { id: 'AW01-12 Watch の予定のメモの上限を300文字から増やす', file: CONFIG, find: "watchMemoMaxChars: 300,", replace: "watchMemoMaxChars: 400,", tests: [PROJT] },
  { id: 'AW01-13 Watch の予定へ場所のメモを入れる', file: PROJ, find: "placeName: e.placeId !== null ? (placeNames.get(e.placeId) ?? null) : null,", replace: "placeName: e.placeId !== null ? (placeNames.get(e.placeId) ?? null) : null, placeMemo: state.places.find((p) => p.id === e.placeId)?.memo ?? null,", tests: [PROJT] },
  { id: 'AW01-14 論理削除された場所の名前を Watch に出す', file: PROJ, find: "if (isLive(p) && typeof p.name === 'string') placeNames.set(", replace: "if (typeof p.name === 'string') placeNames.set(", tests: [PROJT] },
  { id: "AW01-15 持ち物の分類を訳さない", file: PROJ, find: "if (item.listKind === 'packing') {\n    const key = item.category;", replace: "if (item.listKind === 'never') {\n    const key = item.category;", tests: [PROJT] },
  // ─── AW-01：件数・並び・選び方 ───
  { id: "AW01-16 Watch の日付の一覧に、期間の外の予定を入れる", file: PROJ, find: "const inPeriod = rows.filter(inWindow)", replace: "const inPeriod = rows.filter(() => true)", tests: [PROJT] },
  { id: 'AW01-17 開始と終了が同じ日の旅行を「逆順」として捨てる', file: PROJ, find: "if (startDate && endDate && startDate > endDate) { startDate = null; endDate = null; }", replace: "if (startDate && endDate && startDate >= endDate) { startDate = null; endDate = null; }", tests: [PROJT] },
  { id: 'AW01-18 Watch の完了したリマインダーの範囲を今日の終わりで切らない', file: PROJ, find: "if (Number.isNaN(doneMs) || doneMs < dayStart || doneMs >= dayEnd) continue;", replace: "if (Number.isNaN(doneMs) || doneMs < dayStart) continue;", tests: [PROJT] },
  { id: 'AW01-19 今日の始まりちょうどのリマインダーを落とす', file: PROJ, find: "|| !fire || fire.getTime() < dayStart) continue;", replace: "|| !fire || fire.getTime() <= dayStart) continue;", tests: [PROJT] },
  { id: 'AW01-20 Watch のリマインダーを鳴る時刻の逆順にする', file: PROJ, find: "remRows.sort((a, b) => a.sortMs - b.sortMs || a.r.id.localeCompare(b.r.id))", replace: "remRows.sort((a, b) => b.sortMs - a.sortMs || a.r.id.localeCompare(b.r.id))", tests: [PROJT] },
  { id: 'AW01-21 持ち物・買い物でチェック済みを先に並べる', file: PROJ, find: "rows.filter((i) => isLive(i) && validId(i.id)).sort((a, b) => Number(a.checked) - Number(b.checked)", replace: "rows.filter((i) => isLive(i) && validId(i.id)).sort((a, b) => Number(b.checked) - Number(a.checked)", tests: [PROJT] },
  { id: 'AW01-22 id の長さの上限を1つ厳しくする（128文字ちょうどを落とす）', file: PROJ, find: "id.length <= APPLE_COMPANION.projIdMaxChars;", replace: "id.length < APPLE_COMPANION.projIdMaxChars;", tests: [PROJT] },
  { id: 'AW01-23 ウィジェットのリマインダーの id の長さを確かめない', file: PROJ, find: "base.reminders.filter((r) => validId(r.id)).map(", replace: "base.reminders.map(", tests: [PROJT] },
  { id: "AW01-24 切る文字数を1つ多くする（題名の上限が81文字になる）", file: PROJ, find: "const limit = max === Infinity ? Infinity : Math.max(0, Math.floor(Number.isFinite(max) ? max : 0));", replace: "const limit = (max === Infinity ? Infinity : Math.max(0, Math.floor(Number.isFinite(max) ? max : 0))) + 1;", tests: [PROJT] },
  { id: "AW01-25 ack の件数を先頭から数える（古い方を残す）", file: PROJ, find: "for (let i = ack.length - 1; i >= lowest && out.length < APPLE_COMPANION.watchMaxAck; i--) {", replace: "for (let i = 0; i < ack.length && out.length < APPLE_COMPANION.watchMaxAck; i++) {", tests: [PROJT] },
  { id: "AW01-26 ack の結果の語を確かめない", file: PROJ, find: "typeof result === 'string' && results.includes(result) ? {", replace: "typeof result === 'string' ? {", tests: [PROJT] },
  // ─── AW-01：links・labels ───
  { id: 'AW01-27 dev-isolated の scheme を使わない', file: PROJ, find: "return variant === 'dev-isolated' ? APPLE_EXTERNAL_LINK.schemes['dev-isolated'] : APPLE_EXTERNAL_LINK.schemes.prod;", replace: "return APPLE_EXTERNAL_LINK.schemes.prod;", tests: [PROJT] },
  { id: 'AW01-28 予定の link に形の合わない id を入れる', file: PROJ, find: "if (EVENT_ID_RE.test(eventId)) query.push(", replace: "if (true) query.push(", tests: [PROJT] },
  { id: 'AW01-29 予定の link に暦に無い日付を入れる', file: PROJ, find: "&& parseLocal(s, true) !== null;", replace: "&& true;", tests: [PROJT] },
  { id: "AW01-30 labels の継承した値を使う", file: PROJ, find: "const own = Object.prototype.hasOwnProperty.call(source, key) ? (source as Record<string, unknown>)[key] : undefined;", replace: "const own = (source as Record<string, unknown>)[key];", tests: [PROJT] },
  { id: 'AW01-31 labels の1つの文を切らない', file: PROJ, find: "return clipChars(typeof text === 'string' && text.length > 0 ? text : key, APPLE_COMPANION.labelMaxChars);", replace: "return typeof text === 'string' && text.length > 0 ? text : key;", tests: [PROJT] },
  { id: 'AW01-33 削った時に「一部だけ表示」の文を入れない（ウィジェット）', file: PROJ, find: "labels: trimmed || eventsCut ? { ...baseLabels, ...partial } : baseLabels,\n    kind: 'widget',", replace: "labels: baseLabels,\n    kind: 'widget',", tests: [PROJT] },
  { id: 'AW01-34 削った時に「一部だけ表示」の文を入れない（Watch）', file: PROJ, find: "labels: trimmed || eventsCut ? { ...baseLabels, ...partial } : baseLabels,\n      kind: 'watch',", replace: "labels: baseLabels,\n      kind: 'watch',", tests: [PROJT] },
  // ─── AW-01：大きさ ───
  { id: 'AW01-35 上限ちょうどを「収まらない」とする', file: PROJ, find: "if (projectionBytes(render(false)) <= max) return 'fits';", replace: "if (projectionBytes(render(false)) < max) return 'fits';", tests: [PROJT] },
  { id: "AW01-36 削った後の「収まる」を判定しない（1段目で止める）", file: PROJ, find: "    step();\n    if (fits()) return 'trimmed';", replace: "    step();\n    return 'trimmed';", tests: [PROJT] },
  { id: 'AW01-37 1段目：memo を100文字へ縮めない', file: PROJ, find: "() => { work.memoChars = Math.min(work.memoChars, APPLE_COMPANION.watchMemoTrimmedChars); },", replace: "() => { work.memoChars = Math.min(work.memoChars, APPLE_COMPANION.watchMemoMaxChars); },", tests: [PROJT] },
  { id: "AW01-38 2段目：今日の予定まで消す（Watch）", file: PROJ, find: "() => { work.events = work.events.filter((e) => Date.parse(e.startsAt) >= dayStart); },\n    () => { work.reminders = work.reminders.filter((r) => !r.done); },\n    () => {\n      work.packing = work.packing.filter", replace: "() => { work.events = work.events.filter((e) => Date.parse(e.startsAt) > dayStart); },\n    () => { work.reminders = work.reminders.filter((r) => !r.done); },\n    () => {\n      work.packing = work.packing.filter", tests: [PROJT] },
  { id: 'AW01-39 3段目：完了していないリマインダーを消す（Watch）', file: PROJ, find: "() => { work.reminders = work.reminders.filter((r) => !r.done); },\n    () => {\n      work.packing = work.packing.filter", replace: "() => { work.reminders = work.reminders.filter((r) => r.done); },\n    () => {\n      work.packing = work.packing.filter", tests: [PROJT] },
  { id: 'AW01-40 4段目：未チェックの項目を消す（Watch）', file: PROJ, find: "work.packing = work.packing.filter((i) => !i.checked);\n      work.shopping = work.shopping.filter((i) => !i.checked);", replace: "work.packing = work.packing.filter((i) => i.checked);\n      work.shopping = work.shopping.filter((i) => i.checked);", tests: [PROJT] },
  { id: 'AW01-41 4段目：チェック済みの項目を消さない（ウィジェット）', file: PROJ, find: "      work.packing = { ...work.packing, items: work.packing.items.filter((i) => !i.checked) };\n      work.shopping = { ...work.shopping, items: work.shopping.items.filter((i) => !i.checked) };", replace: "      work.packing = { ...work.packing };\n      work.shopping = { ...work.shopping };", tests: [PROJT] },
  { id: "AW01-42 最後の手段：持ち物と買い物を別々に削る（買い物だけを先に空にする。Watch）", file: PROJ, find: "    [\n      { get: () => work.packing, set: (rows) => { work.packing = rows; } },\n      { get: () => work.shopping, set: (rows) => { work.shopping = rows; } },\n    ],\n    [{ get: () => work.reminders, set: (rows) => { work.reminders = rows; } }],", replace: "    [{ get: () => work.shopping, set: (rows) => { work.shopping = rows; } }],\n    [{ get: () => work.packing, set: (rows) => { work.packing = rows; } }],\n    [{ get: () => work.reminders, set: (rows) => { work.reminders = rows; } }],", tests: [PROJT] },
  { id: "AW01-43 最後の手段：空にしても収まらない時に次の段へ進まない", file: PROJ, find: "if (!fits()) continue; // 空にしても収まらない：次の段へ", replace: "if (!fits()) break;", tests: [PROJT] },
  { id: "AW01-44 最後の手段：残す件数を1つ少なくする", file: PROJ, find: "    apply(keeps);\n    return 'trimmed';", replace: "    apply(keeps.map((k) => Math.max(0, k - 1)));\n    return 'trimmed';", tests: [PROJT] },
  { id: 'AW01-45 全部削っても収まらない時に書いてしまう', file: PROJ, find: "if (outcome === 'too_large') return { write: false, reason: 'too_large' };\n  return { write: true, snapshot: render(outcome === 'trimmed'), trimmed: outcome === 'trimmed' };\n}\n\n// ─── Watch", replace: "return { write: true, snapshot: render(outcome === 'trimmed'), trimmed: outcome === 'trimmed' };\n}\n\n// ─── Watch", tests: [PROJT] },
  { id: 'AW01-46 UTF-8 の長さ：4バイトの文字を3バイトと数える', file: PROJ, find: "      n += 4;\n      i++;", replace: "      n += 3;\n      i++;", tests: [PROJT] },
  { id: 'AW01-47 UTF-8 の長さ：半端なサロゲートを3バイトと数える', file: PROJ, find: "} else if (c >= 0xd800 && c <= 0xdfff) n += 6;", replace: "} else if (c >= 0xd800 && c <= 0xdfff) n += 3;", tests: [PROJT] },
  { id: 'AW01-48 Watch の memo の縮め先を設定の値にしない（300文字のまま）', file: CONFIG, find: "watchMemoTrimmedChars: 100,", replace: "watchMemoTrimmedChars: 300,", tests: [PROJT] },
  { id: 'AW01-49 ウィジェットの上限の値を変える（32KB → 64KB）', file: CONFIG, find: "widgetMaxBytes: 32 * 1024,", replace: "widgetMaxBytes: 64 * 1024,", tests: [PROJT] },
  // ─── AW-01：時刻 ───
  { id: "AW01-50 timelineHints：今と同じ時刻を入れる", file: PROJ, find: "Number.isFinite(ms) && ms > nowMs && ms < untilMs;", replace: "Number.isFinite(ms) && ms >= nowMs && ms < untilMs;", tests: [PROJT] },
  { id: "AW01-51 timelineHints：validUntil と同じ時刻の予定を入れる", file: PROJ, find: "Number.isFinite(ms) && ms > nowMs && ms < untilMs;", replace: "Number.isFinite(ms) && ms > nowMs && ms <= untilMs;", tests: [PROJT] },
  { id: "AW01-52 timelineHints：24個を超える（変わり目の分の枠を取らない）", file: PROJ, find: "APPLE_COMPANION.timelineHintsMax - 1 - required.length", replace: "APPLE_COMPANION.timelineHintsMax - 1", tests: [PROJT] },
  { id: "AW01-53 timelineHints：validUntil を残さない", file: PROJ, find: "return [...all, untilMs].map((ms) => new Date(ms).toISOString());", replace: "return [...all].map((ms) => new Date(ms).toISOString());", tests: [PROJT] },
  { id: "AW01-54 timelineHints：次の日付の変わり目でなく今日の 0:00 を入れる", file: PROJ, find: "localToDate(`${nextDate(localDateIn(nowMs, zone))}T00:00`, zone)?.getTime();", replace: "localToDate(`${localDateIn(nowMs, zone)}T00:00`, zone)?.getTime();", tests: [PROJT] },
  { id: "AW01-55 timelineHints：読めない時刻帯で落ちる（UTC へ倒さない）", file: PROJ, find: "const zone = typeof tz === 'string' && isValidTimeZone(tz) ? tz : 'UTC';", replace: "const zone = tz;", tests: [PROJT] },
  { id: "AW01-56 timelineHints：日付の境を引数の時刻帯でなく UTC で求める", file: PROJ, find: "localToDate(`${nextDate(localDateIn(nowMs, zone))}T00:00`, zone)?.getTime();", replace: "localToDate(`${nextDate(localDateIn(nowMs, 'UTC'))}T00:00`, 'UTC')?.getTime();", tests: [PROJT] },
  { id: 'AW01-57 リマインダーの時刻を 24:00 の形にする（h24）', file: PROJ, find: "timeZone: tz, hourCycle: 'h23', hour: '2-digit', minute: '2-digit' }", replace: "timeZone: tz, hourCycle: 'h24', hour: '2-digit', minute: '2-digit' }", tests: [PROJT] },
  { id: 'AW01-58 リマインダーの時刻を旅行先でなく UTC で出す', file: PROJ, find: "new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', hour: '2-digit', minute: '2-digit' })", replace: "new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', hourCycle: 'h23', hour: '2-digit', minute: '2-digit' })", tests: [PROJT] },
  { id: 'AW01-59 今日の日付を旅行先でなく UTC で決める（Watch）', file: PROJ, find: "const todayDate = localDateIn(nowMs, tz);", replace: "const todayDate = localDateIn(nowMs, 'UTC');", tests: [PROJT] },
  { id: 'AW01-60 validUntil を W-12 の式でなく固定の7日にする', file: PROJ, find: "const validUntil = projectionValidUntil(input.now, input.entitlementExpiresAt);\n  const dayLabel", replace: "const validUntil = new Date(input.now.getTime() + 7 * 86_400_000).toISOString();\n  const dayLabel", tests: [PROJT] },
  // ─── AW-01：純粋さ（静的な試験） ───
  { id: "AW01-61 時計の直読み（Date.now）を入れる", file: PROJ, find: "const nowMs = msOf(now);", replace: "const nowMs = Date.now() * 0 + (msOf(now) ?? 0);", tests: [PROJT] },
  { id: "AW01-62 react-native を取り込む", file: PROJ, find: "import { DEFAULT_LANGUAGE, isAppLanguage, type AppLanguage } from '@/i18n/i18n-core';", replace: "import { DEFAULT_LANGUAGE, isAppLanguage, type AppLanguage } from '@/i18n/i18n-core';\nimport type { PlatformOSType } from 'react-native';\ntype UnusedPlatform = PlatformOSType;", tests: [PROJT] },
  { id: 'AW01-63 実行環境の時刻帯に頼る読み方（getHours）を入れる', file: PROJ, find: "const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '00';", replace: "const get = (t: string) => (t === 'x' ? String(new Date(ms).getHours()) : parts.find((p) => p.type === t)?.value ?? '00');", tests: [PROJT] },
  // ─── AW-01b：独立検品の指摘の直し（件数 totals・trimmed・同じ割合の削り・60日の窓・全域・小さな直し・穴を塞ぐ変異） ───
  { id: "AW01-64 Watch：無効にしたリマインダーを入れる（R01-21）", file: PROJ, find: "if (!isLive(r) || !r.enabled || r.tripId !== trip.id || !validId(r.id)) continue;", replace: "if (!isLive(r) || r.tripId !== trip.id || !validId(r.id)) continue;", tests: [PROJT] },
  { id: "AW01-65 Watch：論理削除のリマインダーを入れる（R01-22）", file: PROJ, find: "if (!isLive(r) || !r.enabled || r.tripId !== trip.id || !validId(r.id)) continue;", replace: "if (!r.enabled || r.tripId !== trip.id || !validId(r.id)) continue;", tests: [PROJT] },
  { id: "AW01-66 Watch：論理削除のリストの項目を入れる（R01-24）", file: PROJ, find: "return rows.filter((i) => isLive(i) && validId(i.id)).sort(", replace: "return rows.filter((i) => validId(i.id)).sort(", tests: [PROJT] },
  { id: "AW01-67 最後の手段：二分探索で収まる件数を1つ少なく残す（R01-31）", file: PROJ, find: "      else hi = mid - 1;", replace: "      else hi = mid - 2;", tests: [PROJT] },
  { id: "AW01-68 大きさの既定の上限をウィジェットと Watch で入れ替える（R01-32）", file: PROJ, find: "kind === 'widget' ? APPLE_COMPANION.widgetMaxBytes : APPLE_COMPANION.watchMaxBytes;", replace: "kind === 'widget' ? APPLE_COMPANION.watchMaxBytes : APPLE_COMPANION.widgetMaxBytes;", tests: [PROJT] },
  { id: "AW01-69 Watch：対象の項目がチェック済み・消えたリマインダーも入れる（R01-35）", file: PROJ, find: "if (!isReminderActive(state, r) || !fire || fire.getTime() < dayStart) continue;", replace: "if (!fire || fire.getTime() < dayStart) continue;", tests: [PROJT] },
  { id: "AW01-70 locked でも大きさの上限を超えたら書かない（ウィジェット。R01-40）", file: PROJ, find: "      trimmed: { ...NONE_TRIMMED },\n    };\n    return { write: true, snapshot, trimmed: false };", replace: "      trimmed: { ...NONE_TRIMMED },\n    };\n    if (projectionBytes(snapshot) > sizeLimit(rec as AppleProjectionInput, 'widget')) return { write: false, reason: 'too_large' };\n    return { write: true, snapshot, trimmed: false };", tests: [PROJT] },
  { id: "AW01-71 locked でも大きさの上限を超えたら書かない（Watch。R01-40）", file: PROJ, find: "totals: null, trimmed: { ...NONE_TRIMMED, memo: false },\n    };\n    return { write: true, snapshot, trimmed: false };", replace: "totals: null, trimmed: { ...NONE_TRIMMED, memo: false },\n    };\n    if (projectionBytes(snapshot) > sizeLimit(rec as AppleProjectionInput, 'watch')) return { write: false, reason: 'too_large' };\n    return { write: true, snapshot, trimmed: false };", tests: [PROJT] },
  { id: "AW01-72 最後の手段：持ち物と買い物を別々に削る（ウィジェット。R01-30 の後継）", file: PROJ, find: "    [\n      { get: () => work.packing.items, set: (rows) => { work.packing = { ...work.packing, items: rows }; } },\n      { get: () => work.shopping.items, set: (rows) => { work.shopping = { ...work.shopping, items: rows }; } },\n    ],\n    [{ get: () => work.reminders, set: (rows) => { work.reminders = rows; } }],", replace: "    [{ get: () => work.shopping.items, set: (rows) => { work.shopping = { ...work.shopping, items: rows }; } }],\n    [{ get: () => work.packing.items, set: (rows) => { work.packing = { ...work.packing, items: rows }; } }],\n    [{ get: () => work.reminders, set: (rows) => { work.reminders = rows; } }],", tests: [PROJT] },
  { id: "AW01-73 最後の手段：割合の基準を短い方にする（長さの違うリストの割合がずれる）", file: PROJ, find: "const peak = Math.max(...all.map((a) => a.length));", replace: "const peak = Math.min(...all.map((a) => a.length));", tests: [PROJT] },
  { id: "AW01-74 最後の手段：割合を切り上げでなく切り捨てにする（短い方が先に空になる）", file: PROJ, find: "Math.floor((a.length * p + peak - 1) / peak)", replace: "Math.floor((a.length * p) / peak)", tests: [PROJT] },
  { id: "AW01-75 最後の手段：割合でそろえた後の余りを足さない", file: PROJ, find: "if (tail.length > 1 && lo > 0) {", replace: "if (false) {", tests: [PROJT] },
  { id: "AW01-76 最後の手段：全部空の時にも余りを足す（片方だけが残る）", file: PROJ, find: "if (tail.length > 1 && lo > 0) {", replace: "if (tail.length > 1) {", tests: [PROJT] },
  { id: "AW01-77 最後の手段：予定をリマインダーより先に削る（段の順の入れ替え。Watch）", file: PROJ, find: "    [\n      { get: () => work.packing, set: (rows) => { work.packing = rows; } },\n      { get: () => work.shopping, set: (rows) => { work.shopping = rows; } },\n    ],\n    [{ get: () => work.reminders, set: (rows) => { work.reminders = rows; } }],\n    [{ get: () => work.events, set: (rows) => { work.events = rows; } }],", replace: "    [\n      { get: () => work.packing, set: (rows) => { work.packing = rows; } },\n      { get: () => work.shopping, set: (rows) => { work.shopping = rows; } },\n    ],\n    [{ get: () => work.events, set: (rows) => { work.events = rows; } }],\n    [{ get: () => work.reminders, set: (rows) => { work.reminders = rows; } }],", tests: [PROJT] },
  { id: "AW01-123 最後の手段：予定をリマインダーより先に削る（段の順の入れ替え。ウィジェット）", file: PROJ, find: "    [\n      { get: () => work.packing.items, set: (rows) => { work.packing = { ...work.packing, items: rows }; } },\n      { get: () => work.shopping.items, set: (rows) => { work.shopping = { ...work.shopping, items: rows }; } },\n    ],\n    [{ get: () => work.reminders, set: (rows) => { work.reminders = rows; } }],\n    [{ get: () => work.events, set: (rows) => { work.events = rows; } }],", replace: "    [\n      { get: () => work.packing.items, set: (rows) => { work.packing = { ...work.packing, items: rows }; } },\n      { get: () => work.shopping.items, set: (rows) => { work.shopping = { ...work.shopping, items: rows }; } },\n    ],\n    [{ get: () => work.events, set: (rows) => { work.events = rows; } }],\n    [{ get: () => work.reminders, set: (rows) => { work.reminders = rows; } }],", tests: [PROJT] },
  { id: "AW01-78 totals：持ち物の全件数を件数の上限の後で数える", file: PROJ, find: "packing: { total: packingRows.length, unchecked: uncheckedOf(packingRows) },", replace: "packing: { total: work.packing.length, unchecked: uncheckedOf(packingRows) },", tests: [PROJT] },
  { id: "AW01-79 totals：買い物の未チェックの件数を全件にする", file: PROJ, find: "shopping: { total: shoppingRows.length, unchecked: uncheckedOf(shoppingRows) },", replace: "shopping: { total: shoppingRows.length, unchecked: shoppingRows.length },", tests: [PROJT] },
  { id: "AW01-80 totals：予定の全件数を件数の上限の後で数える", file: PROJ, find: "eventsTotal = inPeriod.length;", replace: "eventsTotal = Math.min(inPeriod.length, APPLE_COMPANION.watchMaxEvents);", tests: [PROJT] },
  { id: "AW01-81 totals：リマインダーの全件数を件数の上限の後で数える", file: PROJ, find: "    reminders: remRows.length,\n    packing:", replace: "    reminders: allReminders.length,\n    packing:", tests: [PROJT] },
  { id: "AW01-82 locked の Watch に件数 totals を入れる", file: PROJ, find: "totals: null, trimmed: { ...NONE_TRIMMED, memo: false },", replace: "totals: { events: 0, reminders: 0, packing: { total: 0, unchecked: 0 }, shopping: { total: 0, unchecked: 0 } }, trimmed: { ...NONE_TRIMMED, memo: false },", tests: [PROJT] },
  { id: "AW01-83 trimmed：削っていなくても持ち物を true にする（以下で判定）", file: PROJ, find: "packing: work.packing.length < before.packing, shopping: work.shopping.length < before.shopping,", replace: "packing: work.packing.length <= before.packing, shopping: work.shopping.length < before.shopping,", tests: [PROJT] },
  { id: "AW01-84 trimmed：memo を、縮め先に設定した時点で true にする（実際に縮んだかを見ない）", file: PROJ, find: "memo: events.some((e, i) => e.memo !== work.events[i].memo),", replace: "memo: work.memoChars < APPLE_COMPANION.watchMemoMaxChars,", tests: [PROJT] },
  { id: "AW01-85 trimmed：ウィジェットの予定を、削っていなくても true にする", file: PROJ, find: "events: eventsCut || work.events.length < before.events, reminders: work.reminders.length < before.reminders,\n      packing: work.packing.items.length", replace: "events: eventsCut || work.events.length <= before.events, reminders: work.reminders.length < before.reminders,\n      packing: work.packing.items.length", tests: [PROJT] },
  { id: "AW01-93 削った予定を指す eventId を残す（Watch・ウィジェットの両方）", file: PROJ, find: "return reminders.map((r) => (r.eventId !== null && !ids.has(r.eventId) ? { ...r, eventId: null } : r));", replace: "return reminders.map((r) => r);", tests: [PROJT] },
  { id: "AW01-94 ウィジェットで eventId を載っていない予定への物のまま出す", file: PROJ, find: "events: work.events, reminders: linkReminders(work.reminders, work.events), packing: work.packing, shopping: work.shopping,\n    timelineHints", replace: "events: work.events, reminders: work.reminders, packing: work.packing, shopping: work.shopping,\n    timelineHints", tests: [PROJT] },
  { id: "AW01-95 Watch で eventId を載っていない予定への物のまま出す", file: PROJ, find: "reminders: linkReminders(work.reminders, work.events), packing: work.packing, shopping: work.shopping, ack,", replace: "reminders: work.reminders, packing: work.packing, shopping: work.shopping, ack,", tests: [PROJT] },
  { id: "AW01-96 ack の opId の形を確かめない", file: PROJ, find: "typeof opId === 'string' && ACK_OP_ID_RE.test(opId) &&", replace: "typeof opId === 'string' &&", tests: [PROJT] },
  { id: "AW01-97 ack の opId の長さの上限を65にする", file: CONFIG, find: "ackOpIdPattern: '^[A-Za-z0-9_.:-]{1,64}$',", replace: "ackOpIdPattern: '^[A-Za-z0-9_.:-]{1,65}$',", tests: [PROJT] },
  { id: "AW01-98 ack の opId に空白を許す", file: CONFIG, find: "ackOpIdPattern: '^[A-Za-z0-9_.:-]{1,64}$',", replace: "ackOpIdPattern: '^[A-Za-z0-9_. :-]{1,64}$',", tests: [PROJT] },
  { id: "AW01-99 ack の opId に ASCII 以外の文字を許す", file: CONFIG, find: "ackOpIdPattern: '^[A-Za-z0-9_.:-]{1,64}$',", replace: "ackOpIdPattern: '^[^\\\\s\"\\\\\\\\]{1,64}$',", tests: [PROJT] },
  { id: "AW01-100 一覧に無い lang をそのまま出す", file: PROJ, find: "return isAppLanguage(lang) ? lang : DEFAULT_LANGUAGE;", replace: "return lang as AppLanguage;", tests: [PROJT] },
  { id: "AW01-101 一覧に無い variant をそのまま出す", file: PROJ, find: "return variant === 'dev-isolated' ? 'dev-isolated' : 'prod';", replace: "return variant as ProjectionVariant;", tests: [PROJT] },
  { id: "AW01-102 locked の lang を入力でなく固定にする", file: PROJ, find: "lang: safeLang(read(() => rec.lang)), variant,", replace: "lang: 'en', variant,", tests: [PROJT] },
  { id: "AW01-103 locked の variant を入力でなく固定にする", file: PROJ, find: "const variant = safeVariant(read(() => rec.variant));\n  return {", replace: "const variant = safeVariant(undefined);\n  return {", tests: [PROJT] },
  { id: "AW01-104 入力の読み取りの例外を握りつぶさない（labels・now・lang が投げると落ちる）", file: PROJ, find: "function read<T>(f: () => T): T | undefined {\n  try {\n    return f();\n  } catch {\n    return undefined;\n  }\n}", replace: "function read<T>(f: () => T): T | undefined {\n  return f();\n}", tests: [PROJT] },
  { id: "AW01-105 now が不正（NaN）でも通す", file: PROJ, find: "return typeof ms === 'number' && Number.isFinite(ms) ? ms : null;", replace: "return typeof ms === 'number' ? ms : null;", tests: [PROJT] },
  { id: "AW01-106 full で入力が壊れた時に例外を外へ出す（ウィジェット）", file: PROJ, find: "    return widgetContent(rec as AppleProjectionInput, access, mode);\n  } catch {\n    return { write: false, reason: 'invalid_input' };\n  }", replace: "    return widgetContent(rec as AppleProjectionInput, access, mode);\n  } catch (e) {\n    throw e;\n  }", tests: [PROJT] },
  { id: "AW01-107 full で入力が壊れた時に例外を外へ出す（Watch）", file: PROJ, find: "    return watchContent(rec as AppleWatchInput, access, mode);\n  } catch {\n    return { write: false, reason: 'invalid_input' };\n  }", replace: "    return watchContent(rec as AppleWatchInput, access, mode);\n  } catch (e) {\n    throw e;\n  }", tests: [PROJT] },
  { id: "AW01-108 full で loadStatus が読めない時に locked を書く（前の射影を残さない）", file: PROJ, find: "  } catch {\n    return 'skip';\n  }", replace: "  } catch {\n    return 'locked';\n  }", tests: [PROJT] },
  { id: "AW01-109 コールバックが投げた時の予定の時刻の代わりの文字を変える", file: PROJ, find: "timeText: textOr(() => input.formatEventTime({ startsLocal: e.startsLocal, endsLocal: e.endsLocal, allDay: e.allDay, tz: e.tz, endsTz: e.endsTz }), '', APPLE_COMPANION.labelMaxChars),", replace: "timeText: textOr(() => input.formatEventTime({ startsLocal: e.startsLocal, endsLocal: e.endsLocal, allDay: e.allDay, tz: e.tz, endsTz: e.endsTz }), 'x', APPLE_COMPANION.labelMaxChars),", tests: [PROJT] },
  { id: "AW01-110 clipChars：切った末尾の ZWJ を残す", file: PROJ, find: "if (isClusterExtender(next) || prev === 0x200d || isViramaJoin(prev, next)) { cut--; continue; }", replace: "if (isClusterExtender(next) || isViramaJoin(prev, next)) { cut--; continue; }", tests: [PROJT] },
  { id: "AW01-111 clipChars：連なりの続き（ZWJ・肌色・結合記号）の手前で切る", file: PROJ, find: "if (isClusterExtender(next) || prev === 0x200d || isViramaJoin(prev, next)) { cut--; continue; }", replace: "if (prev === 0x200d || isViramaJoin(prev, next)) { cut--; continue; }", tests: [PROJT] },
  { id: "AW01-112 clipChars：半端な国旗を残す（偶奇を逆にする）", file: PROJ, find: "if (run % 2 === 1) { cut--; continue; }", replace: "if (run % 2 === 0) { cut--; continue; }", tests: [PROJT] },
  { id: "AW01-113 clipChars：肌色の修飾を連なりの続きと見ない", file: PROJ, find: "|| (cp >= 0x1f3fb && cp <= 0x1f3ff) // 肌色の修飾", replace: "|| false // 肌色の修飾", tests: [PROJT] },
  { id: "AW01-114 clipChars：結合記号（U+0300 台）を連なりの続きと見ない", file: PROJ, find: "|| (cp >= 0x0300 && cp <= 0x036f) ||", replace: "|| false ||", tests: [PROJT] },
  { id: "AW01-115 clipChars：日本語の濁点（結合）を連なりの続きと見ない", file: PROJ, find: "|| cp === 0x3099 || cp === 0x309a ||", replace: "|| false ||", tests: [PROJT] },
  { id: "AW01-116 clipChars：タイ文字の結合を連なりの続きと見ない", file: PROJ, find: "|| cp === 0x0e31 || (cp >= 0x0e34 && cp <= 0x0e3a) || (cp >= 0x0e47 && cp <= 0x0e4e)", replace: "|| false", tests: [PROJT] },
  { id: "AW01-117 clipChars：ハングルの中声・終声を連なりの続きと見ない", file: PROJ, find: "|| (cp >= 0x1160 && cp <= 0x11ff) //", replace: "|| false //", tests: [PROJT] },
  { id: "AW01-118 clipChars：デーヴァナーガリーの結合を連なりの続きと見ない", file: PROJ, find: "|| (cp >= 0x0900 && cp <= 0x0903) || (cp >= 0x093a && cp <= 0x094f)", replace: "|| false", tests: [PROJT] },
  { id: "AW01-119 timelineHints：次の日付の変わり目を予定と同じ扱いにして切る（残さない）", file: PROJ, find: "    const all = [...required, ...picked].sort((a, b) => a - b);", replace: "    const all = [...picked].sort((a, b) => a - b);", tests: [PROJT] },
  { id: "AW01-120 timelineHints：並べ替えない（変わり目が予定の前に来る）", file: PROJ, find: "    const all = [...required, ...picked].sort((a, b) => a - b);", replace: "    const all = [...required, ...picked];", tests: [PROJT] },
  { id: "AW01-121 timelineHints：予定と変わり目が同じ時刻でも二重に入れる", file: PROJ, find: "    starts.delete(required[0] as number);\n", replace: "", tests: [PROJT] },
  { id: "AW01-122 timelineHints：枠の数を予定に使い切って validUntil の分を取らない", file: PROJ, find: "APPLE_COMPANION.timelineHintsMax - 1 - required.length); //", replace: "APPLE_COMPANION.timelineHintsMax - required.length); //", tests: [PROJT] },
  // ─── AW-01c：確認の検品の指摘の直し（窓・別の時刻帯・分類の訳・連なりの切り方・ack の行数・検品者の生き残り） ───
  { id: "AW01-126 窓に入れるか：端末の時刻帯での日付を見ない（予定の日付だけ）", file: PROJ, find: "daySet.has(dateOf(x)) || daySet.has(deviceDateOf(x))", replace: "daySet.has(dateOf(x))", tests: [PROJT] },
  { id: "AW01-127 窓に入れるか：予定の日付を見ない（端末の日付だけ）", file: PROJ, find: "daySet.has(dateOf(x)) || daySet.has(deviceDateOf(x))", replace: "daySet.has(deviceDateOf(x))", tests: [PROJT] },
  { id: "AW01-128 窓に入れるか：端末の日付を UTC で決める", file: PROJ, find: "daySet.has(deviceDateOf(x))", replace: "daySet.has(localDateIn(x.startMs, 'UTC'))", tests: [PROJT] },
  { id: "AW01-129 予定の200件：今日以降を予定の日付で決める（別の時刻帯の予定がずれる）", file: PROJ, find: "const upcoming = inPeriod.filter((x) => x.startMs >= dayStart).slice(0, APPLE_COMPANION.watchMaxEvents);", replace: "const upcoming = inPeriod.filter((x) => dateOf(x) >= todayDate).slice(0, APPLE_COMPANION.watchMaxEvents);", tests: [PROJT] },
  { id: "AW01-130 予定の200件：今日より前の足しを今日以降から取る", file: PROJ, find: "const past = inPeriod.filter((x) => x.startMs < dayStart)", replace: "const past = inPeriod.filter((x) => x.startMs >= dayStart)", tests: [PROJT] },
  { id: "AW01-131 Watch の2段目：今日より前を予定の日付で決める（別の時刻帯の便を捨てる）", file: PROJ, find: "() => { work.events = work.events.filter((e) => Date.parse(e.startsAt) >= dayStart); },\n    () => { work.reminders = work.reminders.filter((r) => !r.done); },\n    () => {\n      work.packing = work.packing.filter", replace: "() => { work.events = work.events.filter((e) => e.dateLocal >= todayDate); },\n    () => { work.reminders = work.reminders.filter((r) => !r.done); },\n    () => {\n      work.packing = work.packing.filter", tests: [PROJT] },
  { id: "AW01-132 ウィジェットの2段目：今日より前を予定の日付で決める（別の時刻帯の便を捨てる）", file: PROJ, find: "() => { work.events = work.events.filter((e) => Date.parse(e.startsAt) >= dayStart); },\n    () => { work.reminders = work.reminders.filter((r) => !r.done); },\n    () => {\n      work.packing = { ...work.packing", replace: "() => { work.events = work.events.filter((e) => e.dateLocal >= todayDate); },\n    () => { work.reminders = work.reminders.filter((r) => !r.done); },\n    () => {\n      work.packing = { ...work.packing", tests: [PROJT] },
  { id: "AW01-137 clipChars：上限が無限の時に空にする（旧）", file: PROJ, find: "const limit = max === Infinity ? Infinity : Math.max(", replace: "const limit = Math.max(", tests: [PROJT] },
  { id: "AW01-138 ack：見る行数の上限を見ない", file: PROJ, find: "const lowest = Math.max(0, ack.length - APPLE_COMPANION.watchAckScanMax);", replace: "const lowest = 0;", tests: [PROJT] },
  { id: "AW01-139 ack：見る行数を1行多くする", file: PROJ, find: "const lowest = Math.max(0, ack.length - APPLE_COMPANION.watchAckScanMax);", replace: "const lowest = Math.max(0, ack.length - APPLE_COMPANION.watchAckScanMax - 1);", tests: [PROJT] },
  { id: "AW01-140 ack：見る行数を1行少なくする", file: PROJ, find: "const lowest = Math.max(0, ack.length - APPLE_COMPANION.watchAckScanMax);", replace: "const lowest = Math.max(0, ack.length - APPLE_COMPANION.watchAckScanMax + 1);", tests: [PROJT] },
  { id: "AW01-141 設定：ack を見る行数の上限を大きくする", file: CONFIG, find: "watchAckScanMax: 1000,", replace: "watchAckScanMax: 1_000_000,", tests: [PROJT] },
  { id: "AW01-142 設定：ack を見る行数の上限を返す件数より小さくする", file: CONFIG, find: "watchAckScanMax: 1000,", replace: "watchAckScanMax: 10,", tests: [PROJT] },
  { id: "AW01-143 ウィジェット：最後の手段の余りを買い物から足す（P01-30w）", file: PROJ, find: "    [\n      { get: () => work.packing.items, set: (rows) => { work.packing = { ...work.packing, items: rows }; } },\n      { get: () => work.shopping.items, set: (rows) => { work.shopping = { ...work.shopping, items: rows }; } },\n    ],", replace: "    [\n      { get: () => work.shopping.items, set: (rows) => { work.shopping = { ...work.shopping, items: rows }; } },\n      { get: () => work.packing.items, set: (rows) => { work.packing = { ...work.packing, items: rows }; } },\n    ],", tests: [PROJT] },
  { id: "AW01-144 射影の link：年の範囲を見ない（N02-08）", file: PROJ, find: "if (linkDateOk(dateLocal)) query.push(`date=${dateLocal}`);", replace: "if (validDate(dateLocal)) query.push(`date=${dateLocal}`);", tests: [PROJT] },
  { id: "AW01-145 射影の link：年の下の境（N02-09）", file: PROJ, find: "return y >= APPLE_EXTERNAL_LINK.dateYearMin && y <= APPLE_EXTERNAL_LINK.dateYearMax;", replace: "return y > APPLE_EXTERNAL_LINK.dateYearMin && y <= APPLE_EXTERNAL_LINK.dateYearMax;", tests: [PROJT] },
  { id: "AW01-146 射影の link：年の上の境（N02-10）", file: PROJ, find: "return y >= APPLE_EXTERNAL_LINK.dateYearMin && y <= APPLE_EXTERNAL_LINK.dateYearMax;", replace: "return y >= APPLE_EXTERNAL_LINK.dateYearMin && y < APPLE_EXTERNAL_LINK.dateYearMax;", tests: [PROJT] },
  { id: "AW01-147 Watch：trimmed.packing が買い物を見る（N01-10）", file: PROJ, find: "packing: work.packing.length < before.packing, shopping: work.shopping.length < before.shopping,\n        memo:", replace: "packing: work.shopping.length < before.shopping, shopping: work.shopping.length < before.shopping,\n        memo:", tests: [PROJT] },
  { id: "AW01-148 Watch：trimmed.shopping が持ち物を見る", file: PROJ, find: "packing: work.packing.length < before.packing, shopping: work.shopping.length < before.shopping,\n        memo:", replace: "packing: work.packing.length < before.packing, shopping: work.packing.length < before.packing,\n        memo:", tests: [PROJT] },
  { id: "AW01-149 ウィジェット：trimmed.reminders がいつも false（N01-12）", file: PROJ, find: "events: eventsCut || work.events.length < before.events, reminders: work.reminders.length < before.reminders,\n      packing: work.packing.items.length", replace: "events: eventsCut || work.events.length < before.events, reminders: false,\n      packing: work.packing.items.length", tests: [PROJT] },
  { id: "AW01-150 ウィジェット：trimmed.shopping が持ち物を見る（N01-13）", file: PROJ, find: "packing: work.packing.items.length < before.packing, shopping: work.shopping.items.length < before.shopping,", replace: "packing: work.packing.items.length < before.packing, shopping: work.packing.items.length < before.packing,", tests: [PROJT] },
  { id: "AW01-151 ウィジェット：trimmed.packing が買い物を見る", file: PROJ, find: "packing: work.packing.items.length < before.packing, shopping: work.shopping.items.length < before.shopping,", replace: "packing: work.shopping.items.length < before.shopping, shopping: work.shopping.items.length < before.shopping,", tests: [PROJT] },
  { id: "AW01-152 時刻：上書きされた getTime を信じる（N01-38）", file: PROJ, find: "const ms = read(() => Date.prototype.getTime.call(d));", replace: "const ms = read(() => (d as Date).getTime());", tests: [PROJT] },
  { id: "AW01-153 full の壊れた入力の理由を load_not_ok にする（ウィジェット。N01-42）", file: PROJ, find: "return widgetContent(rec as AppleProjectionInput, access, mode);\n  } catch {\n    return { write: false, reason: 'invalid_input' };", replace: "return widgetContent(rec as AppleProjectionInput, access, mode);\n  } catch {\n    return { write: false, reason: 'load_not_ok' };", tests: [PROJT] },
  { id: "AW01-154 full の壊れた入力の理由を load_not_ok にする（Watch）", file: PROJ, find: "return watchContent(rec as AppleWatchInput, access, mode);\n  } catch {\n    return { write: false, reason: 'invalid_input' };", replace: "return watchContent(rec as AppleWatchInput, access, mode);\n  } catch {\n    return { write: false, reason: 'load_not_ok' };", tests: [PROJT] },
  { id: "AW01-155 切り方：結合する記号の範囲（U+20D0〜20FF）を連なりの続きと見ない", file: PROJ, find: "|| (cp >= 0x20d0 && cp <= 0x20ff)", replace: "|| false", tests: [PROJT] },
  { id: "AW01-156 切り方：肌色の修飾の範囲を1つ狭める（N01-54）", file: PROJ, find: "(cp >= 0x1f3fb && cp <= 0x1f3ff)", replace: "(cp >= 0x1f3fc && cp <= 0x1f3ff)", tests: [PROJT] },
  { id: "AW01-157 切り方：肌色の修飾の範囲を1つ広げる", file: PROJ, find: "(cp >= 0x1f3fb && cp <= 0x1f3ff)", replace: "(cp >= 0x1f3fa && cp <= 0x1f3ff)", tests: [PROJT] },
  { id: "AW01-158 切り方：タグ（旗の連なり）を見ない（N01-58）", file: PROJ, find: "    || (cp >= 0xe0020 && cp <= 0xe007f) // タグ（旗の連なり）\n", replace: "", tests: [PROJT] },
  // ─── AW-02：外からの入口の表（deep-link-core.ts）と +native-intent.tsx ───
  { id: "AW02-01 文字列でない入力を null にする（同じ値で返さない）", file: DEEP, find: "if (typeof path !== 'string') return path;", replace: "if (typeof path !== 'string') return null;", tests: [DEEPT] },
  { id: "AW02-02 `/x/` の後ろの始まりを1つ手前にする", file: DEEP, find: "if (path.startsWith('/x/')) {\n      start = 3;", replace: "if (path.startsWith('/x/')) {\n      start = 2;", tests: [DEEPT] },
  { id: "AW02-03 外の道でない入力を null にする", file: DEEP, find: "if (start < 0) return path;", replace: "if (start < 0) return null;", tests: [DEEPT] },
  { id: "AW02-04 長さの上限を「以上」にする（2048文字ちょうどを捨てる）", file: DEEP, find: "if (path.length > MAX_EXTERNAL_PATH_LENGTH) return null;", replace: "if (path.length >= MAX_EXTERNAL_PATH_LENGTH) return null;", tests: [DEEPT] },
  { id: "AW02-05 長さの上限を見ない", file: DEEP, find: "if (path.length > MAX_EXTERNAL_PATH_LENGTH) return null;", replace: "if (false) return null;", tests: [DEEPT] },
  { id: "AW02-06 長さの上限の値を変える", file: DEEP, find: "export const MAX_EXTERNAL_PATH_LENGTH = 2048;", replace: "export const MAX_EXTERNAL_PATH_LENGTH = 4096;", tests: [DEEPT] },
  { id: "AW02-07 scheme の大文字を許さない", file: DEEP, find: "OWN_SCHEMES.includes(m[1].toLowerCase())", replace: "OWN_SCHEMES.includes(m[1])", tests: [DEEPT] },
  { id: "AW02-08 どの scheme でも外の道として扱う", file: DEEP, find: "OWN_SCHEMES.includes(m[1].toLowerCase())", replace: "true", tests: [DEEPT] },
  { id: "AW02-09 scheme:///x/ の後ろの始まりをずらす", file: DEEP, find: "if (path.startsWith('/x/', k)) start = k + 3;", replace: "if (path.startsWith('/x/', k)) start = k + 2;", tests: [DEEPT] },
  { id: "AW02-10 scheme://x/ の後ろの始まりをずらす", file: DEEP, find: "else if (path.startsWith('x/', k)) start = k + 2;", replace: "else if (path.startsWith('x/', k)) start = k + 1;", tests: [DEEPT] },
  { id: "AW02-11 dev の scheme を認めない", file: DEEP, find: "[APPLE_EXTERNAL_LINK.schemes.prod, APPLE_EXTERNAL_LINK.schemes['dev-isolated']]", replace: "[APPLE_EXTERNAL_LINK.schemes.prod]", tests: [DEEPT] },
  { id: "AW02-12 ctx が無い時に Pro+ の画面へ行く（偽の時だけ止める）", file: DEEP, find: "if (route.proPlus && ctx?.proPlusEnabled !== true) return HOME_ROUTE;", replace: "if (route.proPlus && ctx?.proPlusEnabled === false) return HOME_ROUTE;", tests: [DEEPT] },
  { id: "AW02-13 Pro+ 不可の行き先をホームでなく null にする", file: DEEP, find: "if (route.proPlus && ctx?.proPlusEnabled !== true) return HOME_ROUTE;", replace: "if (route.proPlus && ctx?.proPlusEnabled !== true) return null;", tests: [DEEPT] },
  { id: "AW02-14 フラグを見ない", file: DEEP, find: "if (route.proPlus && ctx?.proPlusEnabled !== true) return HOME_ROUTE;", replace: "if (false && ctx?.proPlusEnabled !== true) return HOME_ROUTE;", tests: [DEEPT] },
  { id: "AW02-15 知らない外の道をホームへ送る", file: DEEP, find: "if (!route) return null;", replace: "if (!route) return HOME_ROUTE;", tests: [DEEPT] },
  { id: "AW02-16 ハッシュを捨てない", file: DEEP, find: "const noHash = hash >= 0 ? rest.slice(0, hash) : rest;", replace: "const noHash = rest;", tests: [DEEPT] },
  { id: "AW02-17 道の照合にクエリを含める", file: DEEP, find: "ROUTE_BY_PATH.get(q >= 0 ? noHash.slice(0, q) : noHash)", replace: "ROUTE_BY_PATH.get(noHash)", tests: [DEEPT] },
  { id: "AW02-18 クエリの組の数を制限しない", file: DEEP, find: ".split('&', MAX_QUERY_PAIRS)", replace: ".split('&')", tests: [DEEPT] },
  { id: "AW02-19 クエリの組の上限を33にする", file: DEEP, find: "const MAX_QUERY_PAIRS = 32;", replace: "const MAX_QUERY_PAIRS = 33;", tests: [DEEPT] },
  { id: "AW02-20 同じキーを後の値で上書きする", file: DEEP, find: "if (known === undefined || wanted.has(known)) continue;", replace: "if (known === undefined) continue;", tests: [DEEPT] },
  { id: "AW02-21 不正な値の後ろの同じキーを使う", file: DEEP, find: "else wanted.set(known, ''); // 形が合わない値は落とす（後ろの同じキーに入れ替えさせない）", replace: "else { /* 落とすだけ */ }", tests: [DEEPT] },
  { id: "AW02-22 値の形を検査しない", file: DEEP, find: "if (validValue(known, value)) wanted.set(known, value);", replace: "if (true) wanted.set(known, value);", tests: [DEEPT] },
  { id: "AW02-23 date：日が0を通す", file: DEEP, find: "d >= 1 && d <=", replace: "d >= 0 && d <=", tests: [DEEPT] },
  { id: "AW02-24 date：月が0を通す", file: DEEP, find: "return mo >= 1 && mo <= 12", replace: "return mo >= 0 && mo <= 12", tests: [DEEPT] },
  { id: "AW02-25 date：月が13を通す", file: DEEP, find: "return mo >= 1 && mo <= 12", replace: "return mo >= 1 && mo <= 13", tests: [DEEPT] },
  { id: "AW02-26 date：月の日数を1日多く見る", file: DEEP, find: "new Date(Date.UTC(y, mo, 0)).getUTCDate()", replace: "new Date(Date.UTC(y, mo + 1, 0)).getUTCDate()", tests: [DEEPT] },
  { id: "AW02-27 date：月末の日を通さない", file: DEEP, find: "d <= new Date(Date.UTC(y, mo, 0)).getUTCDate()", replace: "d < new Date(Date.UTC(y, mo, 0)).getUTCDate()", tests: [DEEPT] },
  { id: "AW02-28 date：後ろに余計な文字がある値を通す", file: DEEP, find: "/^(\\d{4})-(\\d{2})-(\\d{2})$/.exec(v)", replace: "/^(\\d{4})-(\\d{2})-(\\d{2})/.exec(v)", tests: [DEEPT] },
  { id: "AW02-29 list：daily を通さない", file: DEEP, find: "return v === 'trip' || v === 'daily';", replace: "return v === 'trip';", tests: [DEEPT] },
  { id: "AW02-30 list：何でも通す", file: DEEP, find: "return v === 'trip' || v === 'daily';", replace: "return v.length > 0;", tests: [DEEPT] },
  { id: "AW02-31 event：形を検査しない", file: DEEP, find: "if (key === 'event') return EVENT_ID_RE.test(v);", replace: "if (key === 'event') return v.length > 0;", tests: [DEEPT] },
  { id: "AW02-32 list を scope でなく list のまま渡す", file: DEEP, find: "query.push(key === 'list' ? `scope=${value}` : `${key}=${value}`)", replace: "query.push(`${key}=${value}`)", tests: [DEEPT] },
  { id: "AW02-33 固定のクエリ（kind）を落とす", file: DEEP, find: "const query: string[] = route.fixedQuery ? [route.fixedQuery] : [];", replace: "const query: string[] = [];", tests: [DEEPT] },
  { id: "AW02-34 値の無いキーも URL に入れる", file: DEEP, find: "if (value) query.push(", replace: "if (true) query.push(", tests: [DEEPT] },
  { id: "AW02-35 クエリの区切りを変える", file: DEEP, find: "`${route.to}?${query.join('&')}`", replace: "`${route.to}?${query.join(',')}`", tests: [DEEPT] },
  { id: "AW02-36 表：plans を Pro+ でなくする", file: DEEP, find: "{ path: 'plans', to: '/proplus/plans', fixedQuery: '', proPlus: true,", replace: "{ path: 'plans', to: '/proplus/plans', fixedQuery: '', proPlus: false,", tests: [DEEPT] },
  { id: "AW02-37 表：reminders を Pro+ でなくする", file: DEEP, find: "{ path: 'trip/reminders', to: '/proplus/reminders', fixedQuery: '', proPlus: true,", replace: "{ path: 'trip/reminders', to: '/proplus/reminders', fixedQuery: '', proPlus: false,", tests: [DEEPT] },
  { id: "AW02-38 表：translate の行き先を変える", file: DEEP, find: "{ path: 'translate', to: '/translation',", replace: "{ path: 'translate', to: '/',", tests: [DEEPT] },
  { id: "AW02-39 表：schedule の読めるキーから event を外す", file: DEEP, find: "query: ['date', 'event'] },", replace: "query: ['date'] },", tests: [DEEPT] },
  { id: "AW02-40 表：schedule のキーの並びを入れ替える（出力の順）", file: DEEP, find: "query: ['date', 'event'] },", replace: "query: ['event', 'date'] },", tests: [DEEPT] },
  { id: "AW02-41 表：packing でも list を読む", file: DEEP, find: "{ path: 'trip/packing', to: '/proplus/lists', fixedQuery: 'kind=packing', proPlus: true, query: [] },", replace: "{ path: 'trip/packing', to: '/proplus/lists', fixedQuery: 'kind=packing', proPlus: true, query: ['list'] },", tests: [DEEPT] },
  { id: "AW02-42 表：camera に未知の外の道を足す", file: DEEP, find: "  { path: 'camera', to: '/', fixedQuery: '', proPlus: false, query: [] },", replace: "  { path: 'camera', to: '/', fixedQuery: '', proPlus: false, query: [] },\n  { path: 'debug', to: '/proplus/index', fixedQuery: '', proPlus: false, query: [] },", tests: [DEEPT] },
  { id: "AW02-43 例外の時に入力でなく null を返す", file: DEEP, find: "  } catch {\n    return path;\n  }", replace: "  } catch {\n    return null;\n  }", tests: [DEEPT] },
  { id: "AW02-44 event の id の長さの上限を65にする", file: CONFIG, find: "eventIdPattern: '^[A-Za-z0-9_-]{1,64}$',", replace: "eventIdPattern: '^[A-Za-z0-9_-]{1,65}$',", tests: [DEEPT] },
  { id: "AW02-45 event の id に `.` を許す", file: CONFIG, find: "eventIdPattern: '^[A-Za-z0-9_-]{1,64}$',", replace: "eventIdPattern: '^[A-Za-z0-9_.-]{1,64}$',", tests: [DEEPT] },
  { id: "AW02-46 core が react-native を取り込む", file: DEEP, find: "import { APPLE_EXTERNAL_LINK } from '@/config/apple-companion';", replace: "import { APPLE_EXTERNAL_LINK } from '@/config/apple-companion';\nimport type { PlatformOSType } from 'react-native';\ntype UnusedPlatform = PlatformOSType;", tests: [DEEPT] },
  { id: "AW02-47 core が時計を直読みする", file: DEEP, find: "const MAX_QUERY_PAIRS = 32;", replace: "const MAX_QUERY_PAIRS = 32 + Math.floor(Date.now() * 0);", tests: [DEEPT] },
  { id: "AW02-48 入口：フラグの OR を AND にする（公開フラグと開発フラグ）", file: NI, find: "SHOW_PRO_PLUS || DEV_PRO_PLUS_PREVIEW || PRO_PLUS_QA", replace: "SHOW_PRO_PLUS && DEV_PRO_PLUS_PREVIEW || PRO_PLUS_QA", tests: [DEEPT] },
  { id: "AW02-49 入口：検証用の Build のフラグを見ない", file: NI, find: "SHOW_PRO_PLUS || DEV_PRO_PLUS_PREVIEW || PRO_PLUS_QA", replace: "SHOW_PRO_PLUS || DEV_PRO_PLUS_PREVIEW", tests: [DEEPT] },
  { id: "AW02-50 入口：開発の Build のフラグを見ない", file: NI, find: "SHOW_PRO_PLUS || DEV_PRO_PLUS_PREVIEW || PRO_PLUS_QA", replace: "SHOW_PRO_PLUS || PRO_PLUS_QA", tests: [DEEPT] },
  { id: "AW02-51 入口：Pro+ を常に許す", file: NI, find: "SHOW_PRO_PLUS || DEV_PRO_PLUS_PREVIEW || PRO_PLUS_QA", replace: "true", tests: [DEEPT] },
  { id: "AW02-52 入口：例外の時に null を返す", file: NI, find: "  } catch {\n    return path;\n  }", replace: "  } catch {\n    return null;\n  }", tests: [DEEPT] },
  { id: "AW02-53 入口：例外の時にホームへ送る", file: NI, find: "  } catch {\n    return path;\n  }", replace: "  } catch {\n    return '/';\n  }", tests: [DEEPT] },
  { id: "AW02-54 入口：null（知らない外の道）を入力に戻す", file: NI, find: "return resolveExternalPath(path, {", replace: "return resolveExternalPath(path, {} ) ?? path ?? resolveExternalPath(path, {", tests: [DEEPT] },
  { id: "AW02-55 入口：react-native を取り込む", file: NI, find: "import { resolveExternalPath } from '@/lib/deep-link-core';", replace: "import { resolveExternalPath } from '@/lib/deep-link-core';\nimport { Platform } from 'react-native';\nvoid Platform;", tests: [DEEPT] },
  { id: "AW02-56 入口：async にする", file: NI, find: "export function redirectSystemPath(", replace: "export async function redirectSystemPath(", tests: [DEEPT] },
  { id: "AW02-57 入口：余計な export を足す", file: NI, find: "export function redirectSystemPath(", replace: "export const DEBUG_NATIVE_INTENT = true;\nexport function redirectSystemPath(", tests: [DEEPT] },
  { id: "AW02-58 入口：core を通さず入力をそのまま返す", file: NI, find: "return resolveExternalPath(path, { proPlusEnabled: SHOW_PRO_PLUS || DEV_PRO_PLUS_PREVIEW || PRO_PLUS_QA });", replace: "return path;", tests: [DEEPT] },
  { id: "AW02-59 入口：core に渡す入力を小文字にする", file: NI, find: "return resolveExternalPath(path, {", replace: "return resolveExternalPath(path.toLowerCase(), {", tests: [DEEPT] },
  { id: "AW02-60 入口：try の外で core を呼ぶ（例外が外へ出る）", file: NI, find: "  try {\n    return resolveExternalPath(path, { proPlusEnabled: SHOW_PRO_PLUS || DEV_PRO_PLUS_PREVIEW || PRO_PLUS_QA });\n  } catch {\n    return path;\n  }", replace: "  return resolveExternalPath(path, { proPlusEnabled: SHOW_PRO_PLUS || DEV_PRO_PLUS_PREVIEW || PRO_PLUS_QA });", tests: [DEEPT] },
  // ─── AW-02b：検品の生き残り（R02-14・21・26・27・29・36）と、年の範囲 ───
  { id: "AW02-61 道の `//` を畳んでから照合する（検品 R02-14）", file: DEEP, find: "ROUTE_BY_PATH.get(q >= 0 ? noHash.slice(0, q) : noHash)", replace: "ROUTE_BY_PATH.get((q >= 0 ? noHash.slice(0, q) : noHash).replace(/\\/{2,}/g, '/'))", tests: [DEEPT] },
  { id: "AW02-62 date の検査を複数行（m）にする（検品 R02-21）", file: DEEP, find: "/^(\\d{4})-(\\d{2})-(\\d{2})$/.exec(v)", replace: "/^(\\d{4})-(\\d{2})-(\\d{2})$/m.exec(v)", tests: [DEEPT] },
  { id: "AW02-63 クエリのキーの空白を取る（検品 R02-26）", file: DEEP, find: "const key = pair.slice(0, eq);", replace: "const key = pair.slice(0, eq).trim();", tests: [DEEPT] },
  { id: "AW02-64 ハッシュを最後の # で切る（検品 R02-27）", file: DEEP, find: "const hash = rest.indexOf('#');", replace: "const hash = rest.lastIndexOf('#');", tests: [DEEPT] },
  { id: "AW02-65 キーと値を最後の = で切る（検品 R02-29）", file: DEEP, find: "const eq = pair.indexOf('=');", replace: "const eq = pair.lastIndexOf('=');", tests: [DEEPT] },
  { id: "AW02-66 入口：起動の時（initial）はフラグに依らず Pro+ を許す（検品 R02-36）", file: NI, find: "export function redirectSystemPath({ path }: { path: string; initial: boolean }): string | null {\n  try {\n    return resolveExternalPath(path, { proPlusEnabled: SHOW_PRO_PLUS", replace: "export function redirectSystemPath({ path, initial }: { path: string; initial: boolean }): string | null {\n  try {\n    return resolveExternalPath(path, { proPlusEnabled: initial || SHOW_PRO_PLUS", tests: [DEEPT] },
  { id: "AW02-67 入口：initial が偽の時だけフラグを見る（起動の時はホーム固定でなく素通し）", file: NI, find: "export function redirectSystemPath({ path }: { path: string; initial: boolean }): string | null {\n  try {\n    return resolveExternalPath(path, { proPlusEnabled: SHOW_PRO_PLUS || DEV_PRO_PLUS_PREVIEW || PRO_PLUS_QA });", replace: "export function redirectSystemPath({ path, initial }: { path: string; initial: boolean }): string | null {\n  try {\n    return initial ? path : resolveExternalPath(path, { proPlusEnabled: SHOW_PRO_PLUS || DEV_PRO_PLUS_PREVIEW || PRO_PLUS_QA });", tests: [DEEPT] },
  { id: "AW02-68 date の年の下限を1年下げる", file: DEEP, find: "if (y < APPLE_EXTERNAL_LINK.dateYearMin || y > APPLE_EXTERNAL_LINK.dateYearMax) return false;", replace: "if (y < APPLE_EXTERNAL_LINK.dateYearMin - 1 || y > APPLE_EXTERNAL_LINK.dateYearMax) return false;", tests: [DEEPT] },
  { id: "AW02-69 date の年の上限を1年上げる", file: DEEP, find: "if (y < APPLE_EXTERNAL_LINK.dateYearMin || y > APPLE_EXTERNAL_LINK.dateYearMax) return false;", replace: "if (y < APPLE_EXTERNAL_LINK.dateYearMin || y > APPLE_EXTERNAL_LINK.dateYearMax + 1) return false;", tests: [DEEPT] },
  { id: "AW02-70 date の年の範囲を見ない", file: DEEP, find: "if (y < APPLE_EXTERNAL_LINK.dateYearMin || y > APPLE_EXTERNAL_LINK.dateYearMax) return false;", replace: "if (false) return false;", tests: [DEEPT] },
  { id: "AW02-71 設定：年の下限の値を変える", file: CONFIG, find: "dateYearMin: 1970,", replace: "dateYearMin: 1900,", tests: [DEEPT] },
  { id: "AW02-72 設定：年の上限の値を変える", file: CONFIG, find: "dateYearMax: 2100,", replace: "dateYearMax: 9999,", tests: [DEEPT] },
  { id: "AW02-73 射影の予定の link：年の範囲を見ない（入口が落とす date を入れる）", file: PROJ, find: "return y >= APPLE_EXTERNAL_LINK.dateYearMin && y <= APPLE_EXTERNAL_LINK.dateYearMax;", replace: "return true;", tests: [DEEPT] },
  { id: "AW02-74 list：先頭が合えば通す（trip・daily で始まる値）", file: DEEP, find: "return v === 'trip' || v === 'daily';", replace: "return v.startsWith('trip') || v.startsWith('daily');", tests: [DEEPT] },
  { id: "AW02-75 event の検査を複数行（m）にする（落ちる試験が date・list にもあること）", file: DEEP, find: "const EVENT_ID_RE = new RegExp(APPLE_EXTERNAL_LINK.eventIdPattern);", replace: "const EVENT_ID_RE = new RegExp(APPLE_EXTERNAL_LINK.eventIdPattern, 'm');", tests: [DEEPT] },
  // ─── AW-03：ウィジェット・Watch・文字盤の文（apple-labels-core.ts と辞書の13言語） ───
  { id: "AW03-02 件数を0以上に直さない（負の件数がそのまま渡る）", file: LAB, find: "Math.max(0, Math.floor(n))", replace: "Math.floor(n)", tests: [LABT] },
  { id: "AW03-03 件数を整数に直さない（小数がそのまま渡る）", file: LAB, find: "Math.max(0, Math.floor(n))", replace: "Math.max(0, n)", tests: [LABT] },
  { id: "AW03-04 件数の有限を確かめない（NaN・無限が渡る）", file: LAB, find: "typeof n === 'number' && Number.isFinite(n) ?", replace: "typeof n === 'number' ?", tests: [LABT] },
  { id: "AW03-05 件数が無い時の既定を1にする", file: LAB, find: "Math.floor(n)) : 0;", replace: "Math.floor(n)) : 1;", tests: [LABT] },
  { id: "AW03-07 鍵の持ち主の確かめを in にする（toString などの継承された名前を鍵と取り違える）", file: LAB, find: "if (!Object.prototype.hasOwnProperty.call(LABEL_DICT_KEYS, key)) return key;", replace: "if (!(key in LABEL_DICT_KEYS)) return key;", tests: [LABT] },
  { id: "AW03-08 知らない鍵でも辞書を引く（鍵の名前を返さない）", file: LAB, find: "if (!Object.prototype.hasOwnProperty.call(LABEL_DICT_KEYS, key)) return key;", replace: "", tests: [LABT] },
  { id: "AW03-09 知らない鍵に空の文を返す", file: LAB, find: "hasOwnProperty.call(LABEL_DICT_KEYS, key)) return key;", replace: "hasOwnProperty.call(LABEL_DICT_KEYS, key)) return '';", tests: [LABT] },
  { id: "AW03-10 固定の文に引数を渡す（利用者の入力・件数が入る道）", file: LAB, find: ": t(dictKey);", replace: ": t(dictKey, params);", tests: [LABT] },
  { id: "AW03-11 件数を整えずに渡す", file: LAB, find: "t(dictKey, { count: countOf(params) })", replace: "t(dictKey, params)", tests: [LABT] },
  { id: "AW03-13 ネイティブの文の一覧から1つ落とす", file: LAB, find: "'apple.tripPrep', 'apple.lastSync', 'apple.editInApp',", replace: "'apple.tripPrep', 'apple.lastSync',", tests: [LABT] },
  { id: "AW03-14 ネイティブの文の一覧の並びを入れ替える", file: LAB, find: "'apple.inMinutes', 'apple.inHoursMinutes', 'apple.noSnapshot',", replace: "'apple.inHoursMinutes', 'apple.inMinutes', 'apple.noSnapshot',", tests: [LABT] },
  { id: "AW03-15 対応表：quick.camera を別の辞書のキーへ向ける", file: LAB, find: "  'quick.camera': 'tabs.camera',", replace: "  'quick.camera': 'tabs.history',", tests: [LABT] },
  { id: "AW03-16 対応表：quick.translate を別の辞書のキーへ向ける", file: LAB, find: "  'quick.translate': 'tabs.translation',", replace: "  'quick.translate': 'tabs.history',", tests: [LABT] },
  { id: "AW03-17 対応表：quick.history を別の辞書のキーへ向ける", file: LAB, find: "  'quick.history': 'tabs.history',", replace: "  'quick.history': 'tabs.calendar',", tests: [LABT] },
  { id: "AW03-18 対応表：quick.calendar を別の辞書のキーへ向ける", file: LAB, find: "  'quick.calendar': 'tabs.calendar',", replace: "  'quick.calendar': 'tabs.history',", tests: [LABT] },
  { id: "AW03-19 対応表：list.packing を別の辞書のキーへ向ける", file: LAB, find: "  'list.packing': 'proplus.lists.packing.title',", replace: "  'list.packing': 'tabs.history',", tests: [LABT] },
  { id: "AW03-20 対応表：list.shopping を別の辞書のキーへ向ける", file: LAB, find: "  'list.shopping': 'proplus.lists.shopping.title',", replace: "  'list.shopping': 'tabs.history',", tests: [LABT] },
  { id: "AW03-22 対応表：today.title を別の辞書のキーへ向ける", file: LAB, find: "  'today.title': 'proplus.companion.todayTitle',", replace: "  'today.title': 'tabs.history',", tests: [LABT] },
  { id: "AW03-23 対応表：today.next を別の辞書のキーへ向ける", file: LAB, find: "  'today.next': 'proplus.companion.nextEvent',", replace: "  'today.next': 'tabs.history',", tests: [LABT] },
  { id: "AW03-24 対応表：empty.events を別の辞書のキーへ向ける", file: LAB, find: "  'empty.events': 'proplus.companion.emptyEvents',", replace: "  'empty.events': 'tabs.history',", tests: [LABT] },
  { id: "AW03-25 対応表：empty.reminders を別の辞書のキーへ向ける", file: LAB, find: "  'empty.reminders': 'proplus.reminders.empty.title',", replace: "  'empty.reminders': 'tabs.history',", tests: [LABT] },
  { id: "AW03-26 対応表：empty.packing を別の辞書のキーへ向ける", file: LAB, find: "  'empty.packing': 'proplus.companion.emptyPacking',", replace: "  'empty.packing': 'tabs.history',", tests: [LABT] },
  { id: "AW03-27 対応表：empty.shopping を別の辞書のキーへ向ける", file: LAB, find: "  'empty.shopping': 'proplus.companion.emptyShopping',", replace: "  'empty.shopping': 'tabs.history',", tests: [LABT] },
  { id: "AW03-28 対応表：watch.today を別の辞書のキーへ向ける", file: LAB, find: "  'watch.today': 'date.today',", replace: "  'watch.today': 'tabs.history',", tests: [LABT] },
  { id: "AW03-29 対応表：watch.schedule を別の辞書のキーへ向ける", file: LAB, find: "  'watch.schedule': 'proplus.search.group.events',", replace: "  'watch.schedule': 'tabs.history',", tests: [LABT] },
  { id: "AW03-30 対応表：watch.reminders を別の辞書のキーへ向ける", file: LAB, find: "  'watch.reminders': 'proplus.reminders.title',", replace: "  'watch.reminders': 'tabs.history',", tests: [LABT] },
  { id: "AW03-31 対応表：watch.packing を別の辞書のキーへ向ける", file: LAB, find: "  'watch.packing': 'proplus.lists.packing.title',", replace: "  'watch.packing': 'tabs.history',", tests: [LABT] },
  { id: "AW03-32 対応表：watch.shopping を別の辞書のキーへ向ける", file: LAB, find: "  'watch.shopping': 'proplus.lists.shopping.title',", replace: "  'watch.shopping': 'tabs.history',", tests: [LABT] },
  { id: "AW03-33 対応表：locked.upsell を別の辞書のキーへ向ける", file: LAB, find: "  'locked.upsell': 'proplus.companion.lockedUpsell',", replace: "  'locked.upsell': 'tabs.history',", tests: [LABT] },
  { id: "AW03-34 対応表：locked.expired を別の辞書のキーへ向ける", file: LAB, find: "  'locked.expired': 'proplus.companion.lockedExpired',", replace: "  'locked.expired': 'tabs.history',", tests: [LABT] },
  { id: "AW03-35 対応表：locked.hidden を別の辞書のキーへ向ける", file: LAB, find: "  'locked.hidden': 'proplusPlans.badge.preparing',", replace: "  'locked.hidden': 'tabs.history',", tests: [LABT] },
  { id: "AW03-36 対応表：trimmed.partial を別の辞書のキーへ向ける", file: LAB, find: "  'trimmed.partial': 'proplus.companion.partial',", replace: "  'trimmed.partial': 'tabs.history',", tests: [LABT] },
  { id: "AW03-37 辞書（en）：英語の「今日の確認」を「今日」と同じ文にする", file: DICT("en"), find: "'proplus.companion.todayTitle': 'Today at a glance'", replace: "'proplus.companion.todayTitle': 'Today'", tests: [LABT] },
  { id: "AW03-38 辞書（ja）：日本語の「今日の確認」を「今日」にする", file: DICT("ja"), find: "'proplus.companion.todayTitle': '今日の確認'", replace: "'proplus.companion.todayTitle': '今日'", tests: [LABT] },
  { id: "AW03-39 辞書（th）：タイ語の「今日の確認」を「今日」と同じ文にする", file: DICT("th"), find: "'proplus.companion.todayTitle': 'เช็กวันนี้'", replace: "'proplus.companion.todayTitle': 'วันนี้'", tests: [LABT] },
  { id: "AW03-40 辞書（fr）：フランス語の「今日の確認」を「今日」と同じ文にする", file: DICT("fr"), find: "'proplus.companion.todayTitle': 'Point du jour'", replace: "'proplus.companion.todayTitle': 'Aujourd’hui'", tests: [LABT] },
  { id: "AW03-41 辞書（ja）：未チェックの文から件数を落とす", file: DICT("ja"), find: "'proplus.companion.uncheckedCount': '未チェック {count}'", replace: "'proplus.companion.uncheckedCount': '未チェック'", tests: [LABT] },
  { id: "AW03-42 辞書（en）：英語の「あと h 時間 m 分」の h と m を逆順にする", file: DICT("en"), find: "'apple.inHoursMinutes': 'in {h} h {m} min'", replace: "'apple.inHoursMinutes': 'in {m} min {h} h'", tests: [LABT] },
  { id: "AW03-43 辞書（ja）：「あと n 分」から n を落とす", file: DICT("ja"), find: "'apple.inMinutes': 'あと{count}分'", replace: "'apple.inMinutes': 'あと分'", tests: [LABT] },
  { id: "AW03-44 辞書（id）：インドネシア語の「あと n 分」から n を落とす", file: DICT("id"), find: "'apple.inMinutes': '{count} menit lagi'", replace: "'apple.inMinutes': 'menit lagi'", tests: [LABT] },
  { id: "AW03-45 辞書（vi）：ベトナム語の時間・分から m を落とす", file: DICT("vi"), find: "'apple.inHoursMinutes': 'còn {h} giờ {m} phút'", replace: "'apple.inHoursMinutes': 'còn {h} giờ phút'", tests: [LABT] },
  { id: "AW03-46 辞書（zh-Hans）：簡体字の時間・分から h を落とす", file: DICT("zh-Hans"), find: "'apple.inHoursMinutes': '还有 {h} 小时 {m} 分钟'", replace: "'apple.inHoursMinutes': '还有 小时 {m} 分钟'", tests: [LABT] },
  { id: "AW03-47 辞書（de）：ドイツ語の最終同期から時刻を落とす", file: DICT("de"), find: "'apple.lastSync': 'Letzte Synchronisierung {time}'", replace: "'apple.lastSync': 'Letzte Synchronisierung'", tests: [LABT] },
  { id: "AW03-48 辞書（th）：タイ語の最終同期から時刻を落とす", file: DICT("th"), find: "'apple.lastSync': 'ซิงค์ล่าสุด {time}'", replace: "'apple.lastSync': 'ซิงค์ล่าสุด'", tests: [LABT] },
  { id: "AW03-49 辞書（fr）：フランス語の空の文を幅の目安より長くする", file: DICT("fr"), find: "'proplus.companion.emptyEvents': 'Aucun événement aujourd’hui'", replace: "'proplus.companion.emptyEvents': 'Aucun événement n’est prévu pour aujourd’hui dans ce voyage'", tests: [LABT] },
  { id: "AW03-50 辞書（de）：ドイツ語の失効の案内を幅の目安より長くする", file: DICT("de"), find: "'proplus.companion.lockedExpired': 'Öffne die App für deine Pro+-Daten'", replace: "'proplus.companion.lockedExpired': 'Öffne die App, um deine Pro+-Daten auf diesem Gerät anzusehen und zu prüfen'", tests: [LABT] },
  { id: "AW03-51 辞書（ja）：日本語のタブ名「履歴」を「記録」にする（アプリの今の文とずれる）", file: DICT("ja"), find: "'tabs.history': '履歴'", replace: "'tabs.history': '記録'", tests: [LABT] },
  { id: "AW03-52 辞書（es）：スペイン語の「一部だけ表示」を空にする", file: DICT("es"), find: "'proplus.companion.partial': 'Vista parcial'", replace: "'proplus.companion.partial': ''", tests: [LABT] },
  { id: "AW03-53 辞書（en）：英語の「次の予定」を「予定」の見出しと同じ文にする", file: DICT("en"), find: "'proplus.companion.nextEvent': 'Next event'", replace: "'proplus.companion.nextEvent': 'Events'", tests: [LABT] },
  { id: "AW03-54 辞書（ja）：日本語の locked の案内に差し込みを残す", file: DICT("ja"), find: "'proplus.companion.lockedExpired': 'アプリでPro+のデータを見られます'", replace: "'proplus.companion.lockedExpired': 'アプリでPro+のデータを{count}見られます'", tests: [LABT] },
  { id: "AW03-55 辞書（en）：英語の locked の案内に利用者の入力が入りうる差し込みを足す", file: DICT("en"), find: "'proplus.companion.lockedUpsell': 'Available with Pro+'", replace: "'proplus.companion.lockedUpsell': 'Available with Pro+ {title}'", tests: [LABT] },
  { id: "AW03-56 辞書（ja）：日本語の「持ち物はまだありません」を変える（試作で決めた案とずれる）", file: DICT("ja"), find: "'proplus.companion.emptyPacking': '持ち物はまだありません'", replace: "'proplus.companion.emptyPacking': '持ち物はありません'", tests: [LABT] },
  { id: "AW03-57 辞書（en）：ネイティブの文を単数・複数の形にする（語形が数で変わらない約束）", file: DICT("en"), find: "'apple.noSnapshot': 'Open the app to sync'", replace: "'apple.noSnapshot': { one: 'Open the app to sync', other: 'Open the app to sync' }", tests: [LABT] },
  { id: "AW03-58 辞書（ko）：韓国語の「あと n 分」に余計な差し込みを足す", file: DICT("ko"), find: "'apple.inMinutes': '{count}분 후'", replace: "'apple.inMinutes': '{count}분 후 {time}'", tests: [LABT] },
  { id: "AW03-59 辞書（it）：イタリア語の未チェックの件数の名前を変える", file: DICT("it"), find: "'proplus.companion.uncheckedCount': '{count} da spuntare'", replace: "'proplus.companion.uncheckedCount': 'da spuntare {n}'", tests: [LABT] },
  // ─── AW-01d：窓の集合・リストごとの件数・切り方・試験の穴・17文の直し ───
  { id: "AW01D-01 窓：今日以降の期間の日を、今日でなく期間の始まりから数える", file: PROJ, find: "enumerateDays(todayDate > period.start ? todayDate : period.start, period.end, max)", replace: "enumerateDays(period.start, period.end, max)", tests: [PROJT] },
  { id: "AW01D-02 窓：期間の外の予定の日（今日以降）を候補に入れない", file: PROJ, find: "...upPeriod, ...extras.filter((d) => d >= todayDate)", replace: "...upPeriod", tests: [PROJT] },
  { id: "AW01D-03 窓：今日以降の先頭の数を1日少なくする", file: PROJ, find: "].sort().slice(0, max);\n  // 今日より前", replace: "].sort().slice(0, max - 1);\n  // 今日より前", tests: [PROJT] },
  { id: "AW01D-04 窓：今日の予定のある日（期間の外）を今日以降に入れない", file: PROJ, find: "...extras.filter((d) => d >= todayDate)", replace: "...extras.filter((d) => d > todayDate)", tests: [PROJT] },
  { id: "AW01D-05 窓：足りない分を足さない", file: PROJ, find: "return [...back, ...upcoming];", replace: "return upcoming;", tests: [PROJT] },
  { id: "AW01D-06 窓：足す前の日数の確認を外す（今日以降で60日いっぱいでも前を足す）", file: PROJ, find: "if (room <= 0) return upcoming;", replace: "", tests: [PROJT] },
  { id: "AW01D-07 窓：足す日数を max にする（60日を超える）", file: PROJ, find: ".sort().slice(-room);\n  return [...back", replace: ".sort().slice(-max);\n  return [...back", tests: [PROJT] },
  { id: "AW01D-08 窓：期間の中の今日より前の日を足さない", file: PROJ, find: "if (period && period.start < todayDate) {", replace: "if (false) {", tests: [PROJT] },
  { id: "AW01D-09 窓：終わった旅行の足し始めを終わりでなく昨日にする", file: PROJ, find: "const last = period.end < todayDate ? period.end : shiftDate(todayDate, -1);", replace: "const last = shiftDate(todayDate, -1);", tests: [PROJT] },
  { id: "AW01D-10 窓：期間の後ろに置いた予定の日を候補に入れない", file: PROJ, find: "period === null || d < period.start || d > period.end).sort();", replace: "period === null || d < period.start).sort();", tests: [PROJT] },
  { id: "AW01D-11 窓：期間の前に置いた予定の日を候補に入れない", file: PROJ, find: "period === null || d < period.start || d > period.end).sort();", replace: "period === null || d > period.end).sort();", tests: [PROJT] },
  { id: "AW01D-12 窓：期間が無い時の予定の日を候補に入れない", file: PROJ, find: "extras = [...new Set(eventDates)].filter((d) => period === null || d < period.start", replace: "extras = [...new Set(eventDates)].filter((d) => period !== null && d < period.start", tests: [PROJT] },
  { id: "AW01D-13 窓：今日より前の予定の日（期間の外）を足さない", file: PROJ, find: "[...new Set([...backPeriod, ...extras.filter((d) => d < todayDate)])]", replace: "[...new Set([...backPeriod])]", tests: [PROJT] },
  { id: "AW01D-14 窓：足す日数を新しい方でなく古い方から取る", file: PROJ, find: ".sort().slice(-room);\n  return [...back", replace: ".sort().slice(0, room);\n  return [...back", tests: [PROJT] },
  // AW01D-15（期間の向きの検査を外す）は同値：向きの逆の期間は enumerateDays・遡る道のどちらも空を返し、期間の外の予定の日は「d < start || d > end」で全部が候補に残るので、結果が変わらない（向きの検査は防御。試験 AW-01d 中-1「向きの逆の期間」は残す）
  { id: "AW01D-16 窓：窓に入れる条件を予定の日付だけにする（端末の日付を見ない）", file: PROJ, find: "daySet.has(dateOf(x)) || daySet.has(deviceDateOf(x))", replace: "daySet.has(dateOf(x))", tests: [PROJT] },
  { id: "AW01D-17 200件：今日より前を予定の日付で決める（W11）", file: PROJ, find: "inPeriod.filter((x) => x.startMs < dayStart)", replace: "inPeriod.filter((x) => dateOf(x) < todayDate)", tests: [PROJT] },
  { id: "AW01D-18 200件：今日の始まりちょうどを今日以降に入れない（W12）", file: PROJ, find: "inPeriod.filter((x) => x.startMs >= dayStart).slice(0,", replace: "inPeriod.filter((x) => x.startMs > dayStart).slice(0,", tests: [PROJT] },
  { id: "AW01D-19 200件：今日より前に今日の始まりちょうどを入れる（W12）", file: PROJ, find: "inPeriod.filter((x) => x.startMs < dayStart)", replace: "inPeriod.filter((x) => x.startMs <= dayStart)", tests: [PROJT] },
  { id: "AW01D-20 200件：今日以降を今の時刻で決める（W13）", file: PROJ, find: "inPeriod.filter((x) => x.startMs >= dayStart).slice(0,", replace: "inPeriod.filter((x) => x.startMs >= nowMs).slice(0,", tests: [PROJT] },
  { id: "AW01D-21 ウィジェットの段1：今日の始まりちょうどの予定を捨てる（W16）", file: PROJ, find: "() => { work.events = work.events.filter((e) => Date.parse(e.startsAt) >= dayStart); },\n    () => { work.reminders = work.reminders.filter((r) => !r.done); },\n    () => {\n      work.packing = { ...work.packing", replace: "() => { work.events = work.events.filter((e) => Date.parse(e.startsAt) > dayStart); },\n    () => { work.reminders = work.reminders.filter((r) => !r.done); },\n    () => {\n      work.packing = { ...work.packing", tests: [PROJT] },
  { id: "AW01D-22 設定：ack を見る行数の上限を999にする（A05）", file: CONFIG, find: "watchAckScanMax: 1000,", replace: "watchAckScanMax: 999,", tests: [PROJT] },
  { id: "AW01D-23 ウィジェット：持ち物の件数の文に買い物の件数を渡す", file: PROJ, find: "'list.packing.unchecked': { count: base.packing.unchecked }, 'list.shopping.unchecked': { count: base.shopping.unchecked },", replace: "'list.packing.unchecked': { count: base.shopping.unchecked }, 'list.shopping.unchecked': { count: base.shopping.unchecked },", tests: [PROJT] },
  { id: "AW01D-24 ウィジェット：買い物の件数の文に持ち物の件数を渡す", file: PROJ, find: "'list.packing.unchecked': { count: base.packing.unchecked }, 'list.shopping.unchecked': { count: base.shopping.unchecked },", replace: "'list.packing.unchecked': { count: base.packing.unchecked }, 'list.shopping.unchecked': { count: base.packing.unchecked },", tests: [PROJT] },
  { id: "AW01D-25 ウィジェット：持ち物の件数の文に合計を渡す", file: PROJ, find: "'list.packing.unchecked': { count: base.packing.unchecked }, 'list.shopping.unchecked': { count: base.shopping.unchecked },", replace: "'list.packing.unchecked': { count: base.packing.unchecked + base.shopping.unchecked }, 'list.shopping.unchecked': { count: base.shopping.unchecked },", tests: [PROJT] },
  { id: "AW01D-26 Watch：持ち物の件数の文に買い物の件数を渡す", file: PROJ, find: "'list.packing.unchecked': { count: totals.packing.unchecked }, 'list.shopping.unchecked': { count: totals.shopping.unchecked },", replace: "'list.packing.unchecked': { count: totals.shopping.unchecked }, 'list.shopping.unchecked': { count: totals.shopping.unchecked },", tests: [PROJT] },
  { id: "AW01D-27 Watch：買い物の件数の文に合計を渡す", file: PROJ, find: "'list.packing.unchecked': { count: totals.packing.unchecked }, 'list.shopping.unchecked': { count: totals.shopping.unchecked },", replace: "'list.packing.unchecked': { count: totals.packing.unchecked }, 'list.shopping.unchecked': { count: totals.packing.unchecked + totals.shopping.unchecked },", tests: [PROJT] },
  { id: "AW01D-28 鍵の一覧から買い物の件数の鍵を落とす", file: PROJ, find: "'list.packing.unchecked', 'list.shopping.unchecked', 'today.title', 'today.next',", replace: "'list.packing.unchecked', 'today.title', 'today.next',", tests: [PROJT] },
  { id: "AW01D-29 未チェックの鍵の一覧から持ち物の鍵を落とす（locked でない時に出ない）", file: PROJ, find: "const UNCHECKED_KEYS = ['list.packing.unchecked', 'list.shopping.unchecked']", replace: "const UNCHECKED_KEYS = ['list.shopping.unchecked']", tests: [PROJT] },
  { id: "AW01D-30 locked の鍵に未チェックの件数の鍵を入れる", file: PROJ, find: "return kind === 'widget' ? [...QUICK_KEYS, key, 'trimmed.partial'] : [key, 'trimmed.partial'];", replace: "return kind === 'widget' ? [...QUICK_KEYS, key, ...UNCHECKED_KEYS, 'trimmed.partial'] : [key, ...UNCHECKED_KEYS, 'trimmed.partial'];", tests: [PROJT] },
  { id: "AW01D-31 labels：件数の鍵から買い物を落とす", file: LAB, find: "['list.packing.unchecked', 'list.shopping.unchecked'];", replace: "['list.packing.unchecked'];", tests: [LABT] },
  { id: "AW01D-32 labels：件数の鍵から持ち物を落とす", file: LAB, find: "['list.packing.unchecked', 'list.shopping.unchecked'];", replace: "['list.shopping.unchecked'];", tests: [LABT] },
  { id: "AW01D-33 labels：件数の鍵と他の鍵の扱いを入れ替える", file: LAB, find: "return COUNT_KEYS.includes(key) ? t(dictKey", replace: "return !COUNT_KEYS.includes(key) ? t(dictKey", tests: [LABT] },
  { id: "AW01D-34 labels：件数が読めない時の代わりを1にする（params が投げる）", file: LAB, find: "} catch {\n    return 0;\n  }", replace: "} catch {\n    return 1;\n  }", tests: [LABT] },
  { id: "AW01D-35 labels：件数に他の引数も辞書へ渡す（L22）", file: LAB, find: "t(dictKey, { count: countOf(params) })", replace: "t(dictKey, { ...params, count: countOf(params) })", tests: [LABT] },
  { id: "AW01D-36 labels：持ち物の件数の文を別の辞書のキーへ向ける", file: LAB, find: "  'list.packing.unchecked': 'proplus.companion.uncheckedCount',", replace: "  'list.packing.unchecked': 'proplus.companion.partial',", tests: [LABT] },
  { id: "AW01D-37 labels：買い物の件数の文を別の辞書のキーへ向ける", file: LAB, find: "  'list.shopping.unchecked': 'proplus.companion.uncheckedCount',", replace: "  'list.shopping.unchecked': 'proplus.companion.partial',", tests: [LABT] },
  { id: "AW01D-38 分類の訳が投げたらそのまま投げる（full の射影が書かれない）", file: PROJ, find: "    return textOr(() => {\n      const text = categoryLabel ? categoryLabel(key) : key;\n      return typeof text === 'string' && text.length > 0 ? text : key;\n    }, key, APPLE_COMPANION.projCategoryMaxChars);", replace: "    return clipChars(categoryLabel ? categoryLabel(key) : key, APPLE_COMPANION.projCategoryMaxChars);", tests: [PROJT] },
  { id: "AW01D-39 分類の訳が空の文字を返した時にそのまま空を出す（キーへ倒さない）", file: PROJ, find: "text.length > 0 ? text : key;", replace: "true ? text : key;", tests: [PROJT] },
  { id: "AW01D-40 分類の訳が投げた時の代わりをキーでなく空にする", file: PROJ, find: "    }, key, APPLE_COMPANION.projCategoryMaxChars);", replace: "    }, '', APPLE_COMPANION.projCategoryMaxChars);", tests: [PROJT] },
  { id: "AW01D-41 clipChars：1つの連なりが上限より長い時に空にする", file: PROJ, find: "const head = cps.slice(0, limit);", replace: "const head = cps.slice(0, cut);", tests: [PROJT] },
  { id: "AW01D-42 clipChars：連なりを割る時に1つ少なく切る", file: PROJ, find: "const head = cps.slice(0, limit);", replace: "const head = cps.slice(0, Math.max(0, limit - 1));", tests: [PROJT] },
  { id: "AW01D-43 clipChars：割った時の末尾の ZWJ を落とさない", file: PROJ, find: "  while (head.length > 0 && head[head.length - 1].codePointAt(0) === 0x200d) head.pop();\n", replace: "", tests: [PROJT] },
  { id: "AW01D-44 clipChars：割った時の対の片方だけの国旗を落とさない", file: PROJ, find: "    again = run % 2 === 1;\n    if (again) head.pop();\n", replace: "    again = false;\n", tests: [PROJT] },
  { id: "AW01D-45 clipChars：切れる位置が見つかった時にも割る方へ進む", file: PROJ, find: "if (cut > 0) return cps.slice(0, cut).join('');", replace: "if (cut > 0 && cut < 0) return cps.slice(0, cut).join('');", tests: [PROJT] },
  { id: "AW01D-46 clipChars：ヴィラーマの直後を連なりと見ない", file: PROJ, find: "|| prev === 0x200d || isViramaJoin(prev, next)) { cut--; continue; }", replace: "|| prev === 0x200d) { cut--; continue; }", tests: [PROJT] },
  { id: "AW01D-47 clipChars：ヴィラーマの表からデーヴァナーガリーのヴィラーマを落とす", file: PROJ, find: "new Set([0x094d, 0x09cd,", replace: "new Set([0x0001, 0x09cd,", tests: [PROJT] },
  { id: "AW01D-48 clipChars：ヴィラーマの表からベンガルのヴィラーマを落とす", file: PROJ, find: "0x094d, 0x09cd, 0x0a4d,", replace: "0x094d, 0x0001, 0x0a4d,", tests: [PROJT] },
  { id: "AW01D-49 clipChars：ヴィラーマの表からグルムキーのヴィラーマを落とす", file: PROJ, find: "0x09cd, 0x0a4d, 0x0acd,", replace: "0x09cd, 0x0001, 0x0acd,", tests: [PROJT] },
  { id: "AW01D-50 clipChars：ヴィラーマの表からグジャラートのヴィラーマを落とす", file: PROJ, find: "0x0a4d, 0x0acd, 0x0b4d,", replace: "0x0a4d, 0x0001, 0x0b4d,", tests: [PROJT] },
  { id: "AW01D-51 clipChars：ヴィラーマの表からオリヤーのヴィラーマを落とす", file: PROJ, find: "0x0acd, 0x0b4d, 0x0c4d,", replace: "0x0acd, 0x0001, 0x0c4d,", tests: [PROJT] },
  { id: "AW01D-52 clipChars：ヴィラーマの表からテルグのヴィラーマを落とす", file: PROJ, find: "0x0b4d, 0x0c4d, 0x0ccd,", replace: "0x0b4d, 0x0001, 0x0ccd,", tests: [PROJT] },
  { id: "AW01D-53 clipChars：ヴィラーマの表からカンナダのヴィラーマを落とす", file: PROJ, find: "0x0c4d, 0x0ccd, 0x0d4d]", replace: "0x0c4d, 0x0001, 0x0d4d]", tests: [PROJT] },
  { id: "AW01D-54 clipChars：ヴィラーマの表からマラヤーラムのヴィラーマを落とす", file: PROJ, find: "0x0ccd, 0x0d4d]", replace: "0x0ccd, 0x0001]", tests: [PROJT] },
  { id: "AW01D-55 clipChars：ヴィラーマの後の範囲の上端を1つ狭める", file: PROJ, find: "next >= 0x0900 && next <= 0x0dff;", replace: "next >= 0x0900 && next <= 0x0dfe;", tests: [PROJT] },
  { id: "AW01D-56 clipChars：ヴィラーマの後の範囲の下端を広げる", file: PROJ, find: "next >= 0x0900 && next <= 0x0dff;", replace: "next >= 0x0800 && next <= 0x0dff;", tests: [PROJT] },
  { id: "AW01D-57 clipChars：ヴィラーマの後の範囲の上端を広げる", file: PROJ, find: "next >= 0x0900 && next <= 0x0dff;", replace: "next >= 0x0900 && next <= 0x0e00;", tests: [PROJT] },
  { id: "AW01D-58 clipChars：デーヴァナーガリーの声調記号・母音記号（続き）を連なりと見ない", file: PROJ, find: "|| (cp >= 0x0951 && cp <= 0x0957) || cp === 0x0962 || cp === 0x0963", replace: "|| false", tests: [PROJT] },
  { id: "AW01D-59 clipChars：タイ文字の SARA AM を連なりと見ない", file: PROJ, find: "|| cp === 0x0e33 //", replace: "|| false //", tests: [PROJT] },
  { id: "AW01D-60 clipChars：ラオ文字の結合を連なりと見ない", file: PROJ, find: "|| cp === 0x0eb1 || cp === 0x0eb3 || (cp >= 0x0eb4 && cp <= 0x0ebc) || (cp >= 0x0ec8 && cp <= 0x0ecd)", replace: "|| false", tests: [PROJT] },
  { id: "AW01D-61 clipChars：アラビア文字の母音記号を連なりと見ない", file: PROJ, find: "|| (cp >= 0x064b && cp <= 0x065f) || cp === 0x0670 || (cp >= 0x06d6 && cp <= 0x06dc) || (cp >= 0x06df && cp <= 0x06e4) || cp === 0x06e7 || cp === 0x06e8 || (cp >= 0x06ea && cp <= 0x06ed)", replace: "|| false", tests: [PROJT] },
  { id: "AW01D-62 clipChars：ヘブライ文字の点を連なりと見ない", file: PROJ, find: "|| (cp >= 0x0591 && cp <= 0x05bd) || cp === 0x05bf || cp === 0x05c1 || cp === 0x05c2 || cp === 0x05c4 || cp === 0x05c5 || cp === 0x05c7", replace: "|| false", tests: [PROJT] },
  { id: "AW01D-63 clipChars：ベンガル文字の結合を連なりと見ない", file: PROJ, find: "|| (cp >= 0x0981 && cp <= 0x0983) || cp === 0x09bc || (cp >= 0x09be && cp <= 0x09cd) || cp === 0x09d7 || cp === 0x09e2 || cp === 0x09e3", replace: "|| false", tests: [PROJT] },
  { id: "AW01D-64 clipChars：タミル文字の結合を連なりと見ない", file: PROJ, find: "|| cp === 0x0b82 || (cp >= 0x0bbe && cp <= 0x0bcd) || cp === 0x0bd7;", replace: "|| false;", tests: [PROJT] },
  { id: "AW01D-65 辞書（vi）：vi の未チェックの文を直す前（chọn）に戻す", file: DICT("vi"), find: "'proplus.companion.uncheckedCount': '{count} chưa đánh dấu'", replace: "'proplus.companion.uncheckedCount': '{count} chưa chọn'", tests: [LABT] },
  { id: "AW01D-66 辞書（fr）：最終同期を略した形（synchro）に戻す", file: DICT("fr"), find: "'apple.lastSync': 'Dernière synchronisation {time}'", replace: "'apple.lastSync': 'Dernière synchro {time}'", tests: [LABT] },
  { id: "AW01D-67 辞書（it）：最終同期を略した形（sync）に戻す", file: DICT("it"), find: "'apple.lastSync': 'Ultima sincronizzazione {time}'", replace: "'apple.lastSync': 'Ultimo sync {time}'", tests: [LABT] },
  { id: "AW01D-68 辞書（zh-Hant）：期限切れの案内を「更新」に戻す", file: DICT("zh-Hant"), find: "'apple.expired': '開啟 App 以重新整理'", replace: "'apple.expired': '開啟 App 以更新'", tests: [LABT] },
  { id: "AW01D-69 辞書（it）：失効の案内の di を落とす", file: DICT("it"), find: "vedere i dati di Pro+'", replace: "vedere i dati Pro+'", tests: [LABT] },
  { id: "AW01D-70 辞書（ja）：editInApp に空白を入れる", file: DICT("ja"), find: "'apple.editInApp': 'iPhoneのアプリで編集'", replace: "'apple.editInApp': 'iPhone のアプリで編集'", tests: [LABT] },
  { id: "AW01D-71 辞書（ja）：lockedUpsell に空白を入れる", file: DICT("ja"), find: "'proplus.companion.lockedUpsell': 'Pro+で使えます'", replace: "'proplus.companion.lockedUpsell': 'Pro+ で使えます'", tests: [LABT] },
  { id: "AW01D-72 辞書（en）：partial を直す前に戻す", file: DICT("en"), find: "'proplus.companion.partial': 'Showing some items'", replace: "'proplus.companion.partial': 'Only part is shown'", tests: [LABT] },
  { id: "AW01D-73 辞書（vi）：expired を英語のままにする（D08）", file: DICT("vi"), find: "'apple.expired': 'Mở ứng dụng để cập nhật'", replace: "'apple.expired': 'Open the app to refresh'", tests: [LABT] },
  { id: "AW01D-74 辞書（zh-Hant）：簡体字を入れる（D09）", file: DICT("zh-Hant"), find: "'apple.expired': '開啟 App 以重新整理'", replace: "'apple.expired': '开启 App 以重新整理'", tests: [LABT] },
  { id: "AW01D-75 辞書（zh-Hans）：繁体字を入れる", file: DICT("zh-Hans"), find: "'apple.noSnapshot': '打开 App 以同步'", replace: "'apple.noSnapshot': '開啟 App 以同步'", tests: [LABT] },
  { id: "AW01D-76 辞書（ko）：英語の語を残す", file: DICT("ko"), find: "'proplus.companion.nextEvent': '다음 일정'", replace: "'proplus.companion.nextEvent': 'Next 일정'", tests: [LABT] },
  { id: "AW01D-77 辞書（th）：英語の語を残す", file: DICT("th"), find: "'apple.newerVersion': 'โปรดอัปเดตแอป'", replace: "'apple.newerVersion': 'Please อัปเดตแอป'", tests: [LABT] },
  // ─── AW-01e：AW-01d 確認の検品の指摘の直し（新-2 の窓へ足す日・新-4 の clipChars の繰り返し・試験の穴 W12・W13・N-K02・N-K08・N-D07） ───
  { id: "AW01E-01 新-2：予定の日付が昨日で端末では今日の予定の日を、窓の候補へ足さない", file: PROJ, find: "      for (const x of rows) if (dateOf(x) < todayDate && x.startMs >= dayStart && !daySet.has(dateOf(x))) addedDates.add(deviceDateOf(x));\n", replace: "", tests: [PROJT] },
  { id: "AW01E-02 新-2：足す条件から「予定の日付が今日より前」を外す（遠い先の予定の端末の日付も足す）", file: PROJ, find: "if (dateOf(x) < todayDate && x.startMs >= dayStart && !daySet.has(dateOf(x))) addedDates.add", replace: "if (x.startMs >= dayStart && !daySet.has(dateOf(x))) addedDates.add", tests: [PROJT] },
  { id: "AW01E-03 新-2：今日の始まりちょうどに始まる予定の日を足さない（以上を超えるに）", file: PROJ, find: "x.startMs >= dayStart && !daySet.has(dateOf(x))) addedDates.add(", replace: "x.startMs > dayStart && !daySet.has(dateOf(x))) addedDates.add(", tests: [PROJT] },
  { id: "AW01E-04 新-2：足す条件の「今日の始まり以降」を今の時刻以降に変える", file: PROJ, find: "x.startMs >= dayStart && !daySet.has(dateOf(x))) addedDates.add(", replace: "x.startMs >= nowMs && !daySet.has(dateOf(x))) addedDates.add(", tests: [PROJT] },
  { id: "AW01E-05 新-2：足す日を、予定の端末の日付でなく今日にする", file: PROJ, find: "addedDates.add(deviceDateOf(x));", replace: "addedDates.add(todayDate);", tests: [PROJT] },
  { id: "AW01E-06 新-4：clipChars を1回だけ落とす形（国旗の片方を落とした後に手前の ZWJ をもう一度落とさない）に戻す", file: PROJ, find: "  for (let again = true; again; ) {", replace: "  for (let again = true, once = 0; again && once++ < 1; ) {", tests: [PROJT] },
  { id: "AW01E-07 新-4：clipChars で、対になった国旗（偶数）も落とす", file: PROJ, find: "    again = run % 2 === 1;", replace: "    again = run > 0;", tests: [PROJT] },
  { id: "AW01E-08 W12・W13：200件を超える時の「今日以降」と「今日より前」の判定を、両方同じ向きに変える（今日の始まりちょうどが今日より前に入る）", file: PROJ, find: "const upcoming = inPeriod.filter((x) => x.startMs >= dayStart).slice(0, APPLE_COMPANION.watchMaxEvents);\n      const past = inPeriod.filter((x) => x.startMs < dayStart).slice(", replace: "const upcoming = inPeriod.filter((x) => x.startMs > dayStart).slice(0, APPLE_COMPANION.watchMaxEvents);\n      const past = inPeriod.filter((x) => x.startMs <= dayStart).slice(", tests: [PROJT] },
  { id: "AW01E-09 W12・W13：200件を超える時の「今日以降」「今日より前」の両方を、今の時刻で決める", file: PROJ, find: "const upcoming = inPeriod.filter((x) => x.startMs >= dayStart).slice(0, APPLE_COMPANION.watchMaxEvents);\n      const past = inPeriod.filter((x) => x.startMs < dayStart).slice(", replace: "const upcoming = inPeriod.filter((x) => x.startMs >= nowMs).slice(0, APPLE_COMPANION.watchMaxEvents);\n      const past = inPeriod.filter((x) => x.startMs < nowMs).slice(", tests: [PROJT] },
  { id: "AW01E-10 N-K02：ウィジェットの買い物の件数の文に、チェック済みを含む全件数を渡す", file: PROJ, find: "{ count: base.shopping.unchecked }", replace: "{ count: base.shopping.total }", tests: [PROJT] },
  { id: "AW01E-11 N-K08：Watch の持ち物の件数を 250 で頭打ちにする", file: PROJ, find: "{ count: totals.packing.unchecked }", replace: "{ count: Math.min(totals.packing.unchecked, 250) }", tests: [PROJT] },
  { id: "AW01E-12 N-K08：Watch の買い物の件数を 250 で頭打ちにする", file: PROJ, find: "{ count: totals.shopping.unchecked }", replace: "{ count: Math.min(totals.shopping.unchecked, 250) }", tests: [PROJT] },
  { id: "AW01E-13 N-K08：ウィジェットの持ち物の件数を 250 で頭打ちにする", file: PROJ, find: "{ count: base.packing.unchecked }", replace: "{ count: Math.min(base.packing.unchecked, 250) }", tests: [PROJT] },
  { id: "AW01E-14 N-D07：辞書（ko）の apple.noSnapshot に漢字を混ぜる", file: DICT("ko"), find: "'apple.noSnapshot': '앱을 열어 동기화하세요'", replace: "'apple.noSnapshot': '앱을 열어 同期하세요'", tests: [LABT] },
  { id: "AW01E-15 N-D07：辞書（ko）の apple.expired に仮名を混ぜる", file: DICT("ko"), find: "'apple.expired': '앱을 열어 최신 상태로 만드세요'", replace: "'apple.expired': '앱을 열어 최신 じょうたい로 만드세요'", tests: [LABT] },
  { id: "AW01E-16 N-D07：辞書（ja）の apple.editInApp にハングルを混ぜる", file: DICT("ja"), find: "'apple.editInApp': 'iPhoneのアプリで編集'", replace: "'apple.editInApp': 'iPhoneの앱で編集'", tests: [LABT] },
  { id: "AW01E-17 N-D07：辞書（de）の apple.noSnapshot にタイ文字を混ぜる", file: DICT("de"), find: "'apple.noSnapshot': 'App öffnen zum Synchronisieren'", replace: "'apple.noSnapshot': 'App öffnen zum ซิงค์'", tests: [LABT] },
  { id: "AW01E-18 N-D07：辞書（en）の apple.noSnapshot に仮名を混ぜる", file: DICT("en"), find: "'apple.noSnapshot': 'Open the app to sync'", replace: "'apple.noSnapshot': 'Open the アプリ to sync'", tests: [LABT] },
  // ─── AW-01f：AW-01e 確認の検品の指摘の直し（小〜中-1 の足し方：予定の日付が窓に残る予定には足さない・小-2 の境） ───
  { id: "AW01F-01 小〜中-1：足す条件から「予定の日付が一度求めた窓に無い」を外す（予定の日付が窓に残る予定にも足す＝空の日が入り古い日を押し出す）", file: PROJ, find: " && !daySet.has(dateOf(x))) addedDates.add", replace: ") addedDates.add", tests: [PROJT] },
  { id: "AW01F-02 小-2：足す条件を「予定の日付が今日以前」にして、窓に残るかの確かめも外す（予定の日付が今日ちょうど・端末の日付が明日の予定の明日が空の日になる）", file: PROJ, find: "if (dateOf(x) < todayDate && x.startMs >= dayStart && !daySet.has(dateOf(x))) addedDates.add", replace: "if (dateOf(x) <= todayDate && x.startMs >= dayStart) addedDates.add", tests: [PROJT] },
  { id: "AW01F-03 小〜中-1：窓に残るかの確かめを、予定の日付でなく端末の日付で行う", file: PROJ, find: "!daySet.has(dateOf(x))) addedDates.add", replace: "!daySet.has(deviceDateOf(x))) addedDates.add", tests: [PROJT] },
  { id: "AW01F-04 小〜中-1：足す日が在っても窓を求め直さない（足す日が窓に入らず、ウィジェットが今日の予定として出す予定が Watch から消える）", file: PROJ, find: "if (addedDates.size === before) break;", replace: "if (true) break;", tests: [PROJT] },
  { id: "AW01F-05 小〜中-1：求め直す時に予定の日付を渡さず、足す日だけを渡す", file: PROJ, find: "[...dateLocals, ...addedDates]", replace: "[...addedDates]", tests: [PROJT] },
  { id: "AW01F-06 小〜中-1：求め直した後に、窓に入れるかの集合を更新しない", file: PROJ, find: "[...dateLocals, ...addedDates], APPLE_COMPANION.watchMaxDays);\n      daySet = new Set(dayList);\n", replace: "[...dateLocals, ...addedDates], APPLE_COMPANION.watchMaxDays);\n", tests: [PROJT] },
  { id: "AW01F-07 小-3：足す日を1日だけにする（予定の日付が今日より前の予定が2件とも窓に残らない時、2日目の予定が空の日に出ず消える）", file: PROJ, find: "[...dateLocals, ...addedDates]", replace: "[...dateLocals, ...[...addedDates].slice(0, 1)]", tests: [PROJT] },
  // ─── AW-01g：AW-01f 確認の検品の指摘の直し（A：足して窓が変わった後の確かめを繰り返す） ───
  { id: "AW01G-01 A：足す日を求める確かめの繰り返しを1回にする（二度目の窓で予定の日付が押し出された別の予定の端末の日付を足さない）", file: PROJ, find: "for (let round = 0; round < 2; round++) {", replace: "for (let round = 0; round < 1; round++) {", tests: [PROJT] },
  { id: "AW01G-02 A：二度目以降の確かめを、求め直した窓でなく一度目の窓で行う", file: PROJ, find: "x.startMs >= dayStart && !daySet.has(dateOf(x))) addedDates.add(", replace: "x.startMs >= dayStart && !new Set(watchWindowDays(todayDate, startDate, endDate, dateLocals, APPLE_COMPANION.watchMaxDays)).has(dateOf(x))) addedDates.add(", tests: [PROJT] },
  // ─── AW-10 の検品の直し ───
  { id: 'AW10-01 件数の上限で落ちた予定を trimmed に出さない（ウィジェット）', file: PROJ, find: "events: eventsCut || work.events.length < before.events, reminders: work.reminders.length < before.reminders,\n      packing: work.packing.items.length", replace: "events: work.events.length < before.events, reminders: work.reminders.length < before.reminders,\n      packing: work.packing.items.length", tests: [PROJT] },
  { id: 'AW10-02 落ちた予定の境目を validUntil ちょうどにする', file: PROJ, find: "e.start >= dayStart && e.start < lastDayEnd);", replace: "e.start >= dayStart && e.start < Date.parse(validUntil));", tests: [PROJT] },
  { id: 'AW10-03 件数の上限で落ちた予定を trimmed に出さない（Watch）', file: PROJ, find: "const eventsCut = eventsTotal > before.events;", replace: "const eventsCut = false;", tests: [PROJT] },
  { id: 'AW10-04 半端なサロゲートを残す', file: PROJ, find: "? wellFormed(clipRaw(s, max)) : '';", replace: "? clipRaw(s, max) : '';", tests: [PROJT] },
  { id: 'AW10-05 進んだ時計：同じ回の後の操作を勝たせない', file: WOPS, find: "return eff > field || (prev !== undefined && raw > prev && eff >= field);", replace: "return eff > field;", tests: [WOPST] },
  { id: 'AW10-06 進んだ時計：iPhone の値と同時刻の操作も当てる', file: WOPS, find: "(prev !== undefined && raw > prev && eff >= field)", replace: "(eff >= field)", tests: [WOPST] },
  { id: 'AW10-07 進んだ時計：同じ元の at を 2 度当てる', file: WOPS, find: "raw > prev && eff >= field", replace: "raw >= prev && eff >= field", tests: [WOPST] },
  { id: 'AW10-08 チェックで書いた欄を覚えない', file: WOPS, find: "written.set(`check:${cur.id}`, parsed);", replace: "written.size;", tests: [WOPST] },
  { id: 'AW10-09 完了で書いた欄を覚えない', file: WOPS, find: "written.set(`done:${cur.id}`, parsed);", replace: "written.size;", tests: [WOPST] },
  { id: 'AW10-10 全部 stale の回に読み直しを頼まない', file: BRIDGE, find: "reloadOwed = true;", replace: "reloadOwed = false;", tests: [WINDOWT] },
  { id: 'AW10-11 読み直しを毎回頼む（印を下ろさない）', file: BRIDGE, find: "        reloadOwed = false;\n        reload(prev, r.snapshot);\n      }", replace: "        reload(prev, r.snapshot);\n      }", tests: [WINDOWT] },
  { id: 'AW10-12 変わった回の後にも読み直しの借りを残す', file: BRIDGE, find: "    reloadOwed = false;\n    reload(prev, r.snapshot);\n  }", replace: "    reload(prev, r.snapshot);\n  }", tests: [WINDOWT] },
  { id: 'AW10-13 作った日より前の予定も落ちた物に数える', file: PROJ, find: "e.start >= dayStart && e.start < lastDayEnd);", replace: "e.start < lastDayEnd);", tests: [PROJT] },
  { id: 'AW10-14 落ちた物にほかの旅行・削除した予定も数える', file: PROJ, find: ".filter((e: TripEvent) => isLive(e) && e.tripId === base.trip!.id)\n    .map(", replace: ".filter((e: TripEvent) => Boolean(e))\n    .map(", tests: [PROJT] },
  { id: 'AW10-15 ウィジェットの upcoming を立てない', file: PROJ, find: "upcoming: work.events.filter((e) => Date.parse(e.startsAt) > nowMs).length < upcomingTotal,\n      events: eventsCut || work.events.length < before.events, reminders: work.reminders.length < before.reminders,\n      packing: work.packing.items.length", replace: "upcoming: false,\n      events: eventsCut || work.events.length < before.events, reminders: work.reminders.length < before.reminders,\n      packing: work.packing.items.length", tests: [PROJT] },
  { id: 'AW10-16 upcoming に始まった予定も数える（ウィジェット）', file: PROJ, find: "const upcomingTotal = tripStarts.filter((e) => e.start > nowMs).length;", replace: "const upcomingTotal = tripStarts.length;", tests: [PROJT] },
  { id: 'AW10-17 Watch の upcoming で日付の窓の外を数えない', file: PROJ, find: "upcomingTotal = rows.filter((x) => x.startMs > nowMs).length;", replace: "upcomingTotal = 0;", tests: [PROJT] },
  { id: 'AW10-18 Watch の upcoming に始まった予定も数える', file: PROJ, find: "upcomingTotal = rows.filter((x) => x.startMs > nowMs).length;", replace: "upcomingTotal = rows.length;", tests: [PROJT] },
  { id: 'AW10-19 laterReminderAt に今日の分も入れる', file: PROJ, find: ".filter((ms) => ms >= dayEnd && ms < lastDayEnd);", replace: ".filter((ms) => ms < lastDayEnd);", tests: [PROJT] },
  { id: 'AW10-20 laterReminderAt に期限の日より後も入れる', file: PROJ, find: ".filter((ms) => ms >= dayEnd && ms < lastDayEnd);", replace: ".filter((ms) => ms >= dayEnd);", tests: [PROJT] },
  { id: 'AW10-21 laterReminderAt を一番遅い物にする', file: PROJ, find: "new Date(Math.min(...later))", replace: "new Date(Math.max(...later))", tests: [PROJT] },
  { id: 'AW10-22 終了した旅行でも laterReminderAt を出す', file: PROJ, find: "base.trip === null || input.endedTripIds.has(base.trip.id) ? [] :", replace: "base.trip === null ? [] :", tests: [PROJT] },
  { id: 'AW10-23 期限の日を UTC の日付で求める', file: PROJ, find: "nextDate(localDateIn(Date.parse(validUntil), tz))", replace: "nextDate(validUntil.slice(0, 10))", tests: [PROJT] },
  { id: 'AW10-24 laterReminderAt に鳴らない物も数える', file: PROJ, find: ".filter((r) => r.tripId === base.trip!.id && isReminderActive(state, r))", replace: ".filter((r) => r.tripId === base.trip!.id)", tests: [PROJT] },
  { id: 'AW10-25 laterReminderAt にほかの旅行も数える', file: PROJ, find: ".filter((r) => r.tripId === base.trip!.id && isReminderActive(state, r))", replace: ".filter((r) => isReminderActive(state, r))", tests: [PROJT] },
];

const args = process.argv.slice(2);
const checkOnly = args.includes('--check');
const words = args.filter((a) => a !== '--check');
if (words.length > 1) refuse(`id の先頭の指定は 1 つだけ：${words.join(' ')}`);
const only = words[0];
if (only !== undefined && !MUTANTS.some((m) => m.id.startsWith(only))) refuse(`当たる変異が無い指定：${only}`);

let bad = 0;
let survived = 0;
let ran = 0;
for (const m of MUTANTS) {
  if (only && !m.id.startsWith(only)) continue;
  const p = path.join(ROOT, m.file);
  const orig = fs.readFileSync(p, 'utf8');
  const eol = orig.includes('\r\n') ? '\r\n' : '\n'; // 改行の形をファイルに合わせる
  const find = m.find.replace(/\n/g, eol);
  const replace = m.replace.replace(/\n/g, eol);
  const count = orig.split(find).length - 1;
  if (count !== 1) {
    console.log(`ERROR  ${m.id}: 変異の元の文字列が1か所に決まらない（${count}）`);
    bad++;
    continue;
  }
  if (find === replace) {
    console.log(`ERROR  ${m.id}: 置き換えが同じ（変異になっていない）`);
    bad++;
    continue;
  }
  if (checkOnly) continue;
  ran++;
  let failed = false;
  let invalid = false;
  let timedOut = false;
  try {
    fs.writeFileSync(p, orig.replace(find, () => replace));
    // 変異を入れた後も、構文として正しいこと（構文エラーで「落ちた」ことにしない＝見逃しを防ぐ）。型の検査は tsc の仕事
    if (/\.tsx?$/.test(m.file)) {
      const out = ts.transpileModule(fs.readFileSync(p, 'utf8'), { fileName: m.file, reportDiagnostics: true, compilerOptions: { jsx: ts.JsxEmit.Preserve, target: ts.ScriptTarget.ES2022 } });
      if ((out.diagnostics ?? []).length > 0) invalid = true;
    }
    if (!invalid) {
      const r = spawnSync(process.execPath, ['--test', ...m.tests], { cwd: ROOT, encoding: 'utf8', timeout: 240_000, maxBuffer: 1 << 28 });
      timedOut = r.error?.code === 'ETIMEDOUT';
      if (r.status === null && !timedOut) throw new Error(`試験が終わらなかった（${r.error?.code ?? r.signal}）。落ちた事にしない：${m.id}`);
      failed = (r.status !== 0 || timedOut) && !/SyntaxError/.test(`${r.stderr}${r.stdout}`);
    }
  } finally {
    fs.writeFileSync(p, orig);
  }
  if (fs.readFileSync(p, 'utf8') !== orig) throw new Error(`restore failed: ${m.file}`);
  if (invalid) { survived++; console.log(`INVALID  ${m.id}（変異を入れると構文エラー：変異の書き方を直す）`); continue; }
  if (!failed) survived++;
  console.log(`${failed ? 'killed ' : 'SURVIVED'} ${m.id}${timedOut ? '（時間切れ＝止まらない変異）' : ''}`);
}
const total = MUTANTS.filter((m) => !only || m.id.startsWith(only)).length;
if (checkOnly) console.log(`\n--check：変異 ${total} 件・元の文字列が決まらない・同じ置き換え ${bad} 件`);
else console.log(`\n変異 ${total} 件（流した ${ran} 件）・生き残り ${survived} 件・元の文字列の不備 ${bad} 件`);
process.exit(survived === 0 && bad === 0 ? 0 : 1);
