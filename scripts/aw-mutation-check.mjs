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

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const T = 'src/lib/proplus';
const PROJ = `${T}/apple-projection-core.ts`;
const PROJT = `${T}/apple-projection-core.test.mjs`;
const CONFIG = 'src/config/apple-companion.ts';
const DEEP = 'src/lib/deep-link-core.ts';
const NI = 'src/app/+native-intent.tsx';
const DEEPT = 'src/lib/deep-link-core.test.mjs';

/** @type {{ id: string, file: string, find: string, replace: string, tests: string[] }[]} */
const MUTANTS = [
  // ─── AW-01：権限（INV-19・INV-23） ───
  { id: 'AW01-01 知らない access を full として扱う（中身を出さない側へ倒さない）', file: PROJ, find: "? (access as ProPlusAccess) : 'hidden';", replace: "? (access as ProPlusAccess) : 'full';", tests: [PROJT] },
  { id: 'AW01-02 full で blocked・読み込み中の時に空の射影を書く（前の射影を残さない）', file: PROJ, find: "if (mode === 'skip') return 'skip';", replace: "if (mode === 'skip') return 'empty';", tests: [PROJT] },
  { id: 'AW01-03 locked の外枠の locked を false にする', file: PROJ, find: "locked: true, lockedReason: reason === 'none' ? 'hidden' : reason,", replace: "locked: false, lockedReason: reason === 'none' ? 'hidden' : reason,", tests: [PROJT] },
  { id: 'AW01-04 locked の validUntil を入れる（null にしない）', file: PROJ, find: "generatedAt: input.now.toISOString(), validUntil: null, access,", replace: "generatedAt: input.now.toISOString(), validUntil: projectionValidUntil(input.now), access,", tests: [PROJT] },
  { id: 'AW01-05 ウィジェットの locked に旅行の名前を入れる', file: PROJ, find: "kind: 'widget', quickLaunch: true, trip: null, today: null,", replace: "kind: 'widget', quickLaunch: true, trip: input.trip ? { id: input.trip.id, name: input.trip.name } : null, today: null,", tests: [PROJT] },
  { id: 'AW01-06 Watch の locked の ack を捨てる（rejected_locked を返せない）', file: PROJ, find: "reminders: [], packing: [], shopping: [], ack,\n    };", replace: "reminders: [], packing: [], shopping: [], ack: [],\n    };", tests: [PROJT] },
  { id: 'AW01-07 Watch の empty で渡された state を使う', file: PROJ, find: "const state = mode === 'empty' ? EMPTY_PROPLUS_STATE_V2 : input.state;\n  const trip = mode === 'empty' ? null : input.trip;", replace: "const state = input.state;\n  const trip = mode === 'empty' ? null : input.trip;", tests: [PROJT] },
  { id: 'AW01-08 Watch の empty で旅行を出す', file: PROJ, find: "const trip = mode === 'empty' ? null : input.trip;", replace: "const trip = input.trip;", tests: [PROJT] },
  { id: 'AW01-09 empty を content として扱う', file: PROJ, find: "if (mode === 'locked' || !proPlusCapability(access, kind).deliver) return 'locked';\n  return mode;", replace: "if (mode === 'locked' || !proPlusCapability(access, kind).deliver) return 'locked';\n  return 'content';", tests: [PROJT] },
  { id: 'AW01-10 locked の案内の文を引数つきで作る（件数などが入る道）', file: PROJ, find: "links: buildDeepLinks(input.variant), labels: pickLabels(input.labels, keys),", replace: "links: buildDeepLinks(input.variant), labels: pickLabels(input.labels, keys, { [key]: { count: 1 } }),", tests: [PROJT] },
  { id: 'AW01-11 locked の案内の文のキーを入れ替える（失効の案内を未契約の文にする）', file: PROJ, find: "not_proplus: 'locked.upsell', expired_view_only: 'locked.expired', hidden: 'locked.hidden',", replace: "not_proplus: 'locked.expired', expired_view_only: 'locked.upsell', hidden: 'locked.hidden',", tests: [PROJT] },
  // ─── AW-01：入れないもの・欄 ───
  { id: 'AW01-12 Watch の予定のメモの上限を300文字から増やす', file: CONFIG, find: "watchMemoMaxChars: 300,", replace: "watchMemoMaxChars: 400,", tests: [PROJT] },
  { id: 'AW01-13 Watch の予定へ場所のメモを入れる', file: PROJ, find: "placeName: e.placeId !== null ? (placeNames.get(e.placeId) ?? null) : null,", replace: "placeName: e.placeId !== null ? (placeNames.get(e.placeId) ?? null) : null, placeMemo: state.places.find((p) => p.id === e.placeId)?.memo ?? null,", tests: [PROJT] },
  { id: 'AW01-14 論理削除された場所の名前を Watch に出す', file: PROJ, find: "if (isLive(p) && typeof p.name === 'string') placeNames.set(", replace: "if (typeof p.name === 'string') placeNames.set(", tests: [PROJT] },
  { id: 'AW01-15 持ち物の分類を訳さない', file: PROJ, find: "if (item.listKind === 'packing') {\n    const text = categoryLabel", replace: "if (item.listKind === 'never') {\n    const text = categoryLabel", tests: [PROJT] },
  // ─── AW-01：件数・並び・選び方 ───
  { id: 'AW01-16 Watch の日付の一覧に、期間の外の予定を入れる', file: PROJ, find: "const inPeriod = rows.filter((x) => daySet.has(dateOf(x)))", replace: "const inPeriod = rows.filter(() => true)", tests: [PROJT] },
  { id: 'AW01-17 開始と終了が同じ日の旅行を「逆順」として捨てる', file: PROJ, find: "if (startDate && endDate && startDate > endDate) { startDate = null; endDate = null; }", replace: "if (startDate && endDate && startDate >= endDate) { startDate = null; endDate = null; }", tests: [PROJT] },
  { id: 'AW01-18 Watch の完了したリマインダーの範囲を今日の終わりで切らない', file: PROJ, find: "if (Number.isNaN(doneMs) || doneMs < dayStart || doneMs >= dayEnd) continue;", replace: "if (Number.isNaN(doneMs) || doneMs < dayStart) continue;", tests: [PROJT] },
  { id: 'AW01-19 今日の始まりちょうどのリマインダーを落とす', file: PROJ, find: "|| !fire || fire.getTime() < dayStart) continue;", replace: "|| !fire || fire.getTime() <= dayStart) continue;", tests: [PROJT] },
  { id: 'AW01-20 Watch のリマインダーを鳴る時刻の逆順にする', file: PROJ, find: "remRows.sort((a, b) => a.sortMs - b.sortMs || a.r.id.localeCompare(b.r.id))", replace: "remRows.sort((a, b) => b.sortMs - a.sortMs || a.r.id.localeCompare(b.r.id))", tests: [PROJT] },
  { id: 'AW01-21 持ち物・買い物でチェック済みを先に並べる', file: PROJ, find: "rows.filter((i) => isLive(i) && validId(i.id)).sort((a, b) => Number(a.checked) - Number(b.checked)", replace: "rows.filter((i) => isLive(i) && validId(i.id)).sort((a, b) => Number(b.checked) - Number(a.checked)", tests: [PROJT] },
  { id: 'AW01-22 id の長さの上限を1つ厳しくする（128文字ちょうどを落とす）', file: PROJ, find: "id.length <= APPLE_COMPANION.projIdMaxChars;", replace: "id.length < APPLE_COMPANION.projIdMaxChars;", tests: [PROJT] },
  { id: 'AW01-23 ウィジェットのリマインダーの id の長さを確かめない', file: PROJ, find: "base.reminders.filter((r) => validId(r.id)).map(", replace: "base.reminders.map(", tests: [PROJT] },
  { id: 'AW01-24 切る文字数を1つ多くする（題名の上限が81文字になる）', file: PROJ, find: "if (n >= max) break;", replace: "if (n > max) break;", tests: [PROJT] },
  { id: 'AW01-25 ack の件数を先頭から数える（古い方を残す）', file: PROJ, find: "return out.slice(-APPLE_COMPANION.watchMaxAck);", replace: "return out.slice(0, APPLE_COMPANION.watchMaxAck);", tests: [PROJT] },
  { id: 'AW01-26 ack の結果の語を確かめない', file: PROJ, find: "typeof a.result === 'string' && results.includes(a.result))", replace: "typeof a.result === 'string')", tests: [PROJT] },
  // ─── AW-01：links・labels ───
  { id: 'AW01-27 dev-isolated の scheme を使わない', file: PROJ, find: "return variant === 'dev-isolated' ? APPLE_EXTERNAL_LINK.schemes['dev-isolated'] : APPLE_EXTERNAL_LINK.schemes.prod;", replace: "return APPLE_EXTERNAL_LINK.schemes.prod;", tests: [PROJT] },
  { id: 'AW01-28 予定の link に形の合わない id を入れる', file: PROJ, find: "if (EVENT_ID_RE.test(eventId)) query.push(", replace: "if (true) query.push(", tests: [PROJT] },
  { id: 'AW01-29 予定の link に暦に無い日付を入れる', file: PROJ, find: "&& parseLocal(s, true) !== null;", replace: "&& true;", tests: [PROJT] },
  { id: 'AW01-30 labels の継承した値を使う', file: PROJ, find: "const own = Object.prototype.hasOwnProperty.call(source, key) ? source[key] : undefined;", replace: "const own = source[key];", tests: [PROJT] },
  { id: 'AW01-31 labels の1つの文を切らない', file: PROJ, find: "return clipChars(typeof text === 'string' && text.length > 0 ? text : key, APPLE_COMPANION.labelMaxChars);", replace: "return typeof text === 'string' && text.length > 0 ? text : key;", tests: [PROJT] },
  { id: 'AW01-32 未チェックの件数に持ち物だけを数える', file: PROJ, find: "{ count: base.packing.unchecked + base.shopping.unchecked }", replace: "{ count: base.packing.unchecked }", tests: [PROJT] },
  { id: 'AW01-33 削った時に「一部だけ表示」の文を入れない（ウィジェット）', file: PROJ, find: "labels: trimmed ? { ...baseLabels, ...partial } : baseLabels,\n    kind: 'widget',", replace: "labels: baseLabels,\n    kind: 'widget',", tests: [PROJT] },
  { id: 'AW01-34 削った時に「一部だけ表示」の文を入れない（Watch）', file: PROJ, find: "labels: trimmed ? { ...baseLabels, ...partial } : baseLabels,\n      kind: 'watch',", replace: "labels: baseLabels,\n      kind: 'watch',", tests: [PROJT] },
  // ─── AW-01：大きさ ───
  { id: 'AW01-35 上限ちょうどを「収まらない」とする', file: PROJ, find: "if (projectionBytes(render(false)) <= max) return 'fits';", replace: "if (projectionBytes(render(false)) < max) return 'fits';", tests: [PROJT] },
  { id: 'AW01-36 削った後の「収まる」を判定しない（1段目で止める）', file: PROJ, find: "    step();\n    if (projectionBytes(render(true)) <= max) return 'trimmed';", replace: "    step();\n    return 'trimmed';", tests: [PROJT] },
  { id: 'AW01-37 1段目：memo を100文字へ縮めない', file: PROJ, find: "() => { work.memoChars = Math.min(work.memoChars, APPLE_COMPANION.watchMemoTrimmedChars); },", replace: "() => { work.memoChars = Math.min(work.memoChars, APPLE_COMPANION.watchMemoMaxChars); },", tests: [PROJT] },
  { id: 'AW01-38 2段目：今日の予定まで消す（Watch）', file: PROJ, find: "() => { work.events = work.events.filter((e) => e.dateLocal >= todayDate); },\n    () => { work.reminders = work.reminders.filter((r) => !r.done); },\n    () => {\n      work.packing = work.packing.filter", replace: "() => { work.events = work.events.filter((e) => e.dateLocal > todayDate); },\n    () => { work.reminders = work.reminders.filter((r) => !r.done); },\n    () => {\n      work.packing = work.packing.filter", tests: [PROJT] },
  { id: 'AW01-39 3段目：完了していないリマインダーを消す（Watch）', file: PROJ, find: "() => { work.reminders = work.reminders.filter((r) => !r.done); },\n    () => {\n      work.packing = work.packing.filter", replace: "() => { work.reminders = work.reminders.filter((r) => r.done); },\n    () => {\n      work.packing = work.packing.filter", tests: [PROJT] },
  { id: 'AW01-40 4段目：未チェックの項目を消す（Watch）', file: PROJ, find: "work.packing = work.packing.filter((i) => !i.checked);\n      work.shopping = work.shopping.filter((i) => !i.checked);", replace: "work.packing = work.packing.filter((i) => i.checked);\n      work.shopping = work.shopping.filter((i) => i.checked);", tests: [PROJT] },
  { id: 'AW01-41 4段目：チェック済みの項目を消さない（ウィジェット）', file: PROJ, find: "      work.packing = { ...work.packing, items: work.packing.items.filter((i) => !i.checked) };\n      work.shopping = { ...work.shopping, items: work.shopping.items.filter((i) => !i.checked) };", replace: "      work.packing = { ...work.packing };\n      work.shopping = { ...work.shopping };", tests: [PROJT] },
  { id: 'AW01-42 最後の手段：買い物でなく持ち物から削る', file: PROJ, find: "    { get: () => work.shopping, set: (rows) => { work.shopping = rows; } },\n    { get: () => work.packing, set: (rows) => { work.packing = rows; } },", replace: "    { get: () => work.packing, set: (rows) => { work.packing = rows; } },\n    { get: () => work.shopping, set: (rows) => { work.shopping = rows; } },", tests: [PROJT] },
  { id: 'AW01-43 最後の手段：空にしても収まらない時に次の種類へ進まない', file: PROJ, find: "if (projectionBytes(render(true)) > max) continue; // 空にしても収まらない：次の種類へ", replace: "if (projectionBytes(render(true)) > max) break;", tests: [PROJT] },
  { id: 'AW01-44 最後の手段：残す件数を1つ少なくする', file: PROJ, find: "tail.set(all.slice(0, lo) as never[]);\n    return 'trimmed';", replace: "tail.set(all.slice(0, Math.max(0, lo - 1)) as never[]);\n    return 'trimmed';", tests: [PROJT] },
  { id: 'AW01-45 全部削っても収まらない時に書いてしまう', file: PROJ, find: "if (outcome === 'too_large') return { write: false, reason: 'too_large' };\n  return { write: true, snapshot: render(outcome === 'trimmed'), trimmed: outcome === 'trimmed' };\n}\n\n// ─── Watch", replace: "return { write: true, snapshot: render(outcome === 'trimmed'), trimmed: outcome === 'trimmed' };\n}\n\n// ─── Watch", tests: [PROJT] },
  { id: 'AW01-46 UTF-8 の長さ：4バイトの文字を3バイトと数える', file: PROJ, find: "      n += 4;\n      i++;", replace: "      n += 3;\n      i++;", tests: [PROJT] },
  { id: 'AW01-47 UTF-8 の長さ：半端なサロゲートを3バイトと数える', file: PROJ, find: "} else if (c >= 0xd800 && c <= 0xdfff) n += 6;", replace: "} else if (c >= 0xd800 && c <= 0xdfff) n += 3;", tests: [PROJT] },
  { id: 'AW01-48 Watch の memo の縮め先を設定の値にしない（300文字のまま）', file: CONFIG, find: "watchMemoTrimmedChars: 100,", replace: "watchMemoTrimmedChars: 300,", tests: [PROJT] },
  { id: 'AW01-49 ウィジェットの上限の値を変える（32KB → 64KB）', file: CONFIG, find: "widgetMaxBytes: 32 * 1024,", replace: "widgetMaxBytes: 64 * 1024,", tests: [PROJT] },
  // ─── AW-01：時刻 ───
  { id: 'AW01-50 timelineHints：今と同じ時刻を入れる', file: PROJ, find: "Number.isFinite(ms) && ms > nowMs && ms < untilMs) set.add(ms);", replace: "Number.isFinite(ms) && ms >= nowMs && ms < untilMs) set.add(ms);", tests: [PROJT] },
  { id: 'AW01-51 timelineHints：validUntil と同じ時刻の予定を入れる', file: PROJ, find: "Number.isFinite(ms) && ms > nowMs && ms < untilMs) set.add(ms);", replace: "Number.isFinite(ms) && ms > nowMs && ms <= untilMs) set.add(ms);", tests: [PROJT] },
  { id: 'AW01-52 timelineHints：24個を超える', file: PROJ, find: "Math.max(0, APPLE_COMPANION.timelineHintsMax - 1)", replace: "Math.max(0, APPLE_COMPANION.timelineHintsMax)", tests: [PROJT] },
  { id: 'AW01-53 timelineHints：validUntil を残さない', file: PROJ, find: "return [...sorted, untilMs].map((ms) => new Date(ms).toISOString());", replace: "return [...sorted].map((ms) => new Date(ms).toISOString());", tests: [PROJT] },
  { id: 'AW01-54 timelineHints：次の日付の変わり目でなく今日の 0:00 を入れる', file: PROJ, find: "consider(localToDate(`${nextDate(today)}T00:00`, zone)?.getTime());", replace: "consider(localToDate(`${today}T00:00`, zone)?.getTime());", tests: [PROJT] },
  { id: 'AW01-55 timelineHints：読めない時刻帯で落ちる（UTC へ倒さない）', file: PROJ, find: "const zone = isValidTimeZone(tz) ? tz : 'UTC';", replace: "const zone = tz;", tests: [PROJT] },
  { id: 'AW01-56 timelineHints：日付の境を引数の時刻帯でなく UTC で求める', file: PROJ, find: "const today = localDateIn(nowMs, zone);\n  consider(localToDate(`${nextDate(today)}T00:00`, zone)?.getTime());", replace: "const today = localDateIn(nowMs, 'UTC');\n  consider(localToDate(`${nextDate(today)}T00:00`, 'UTC')?.getTime());", tests: [PROJT] },
  { id: 'AW01-57 リマインダーの時刻を 24:00 の形にする（h24）', file: PROJ, find: "timeZone: tz, hourCycle: 'h23', hour: '2-digit', minute: '2-digit' }", replace: "timeZone: tz, hourCycle: 'h24', hour: '2-digit', minute: '2-digit' }", tests: [PROJT] },
  { id: 'AW01-58 リマインダーの時刻を旅行先でなく UTC で出す', file: PROJ, find: "new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', hour: '2-digit', minute: '2-digit' })", replace: "new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', hourCycle: 'h23', hour: '2-digit', minute: '2-digit' })", tests: [PROJT] },
  { id: 'AW01-59 今日の日付を旅行先でなく UTC で決める（Watch）', file: PROJ, find: "const todayDate = localDateIn(nowMs, tz);", replace: "const todayDate = localDateIn(nowMs, 'UTC');", tests: [PROJT] },
  { id: 'AW01-60 validUntil を W-12 の式でなく固定の7日にする', file: PROJ, find: "const validUntil = projectionValidUntil(input.now, input.entitlementExpiresAt);\n  const dayLabel", replace: "const validUntil = new Date(input.now.getTime() + 7 * 86_400_000).toISOString();\n  const dayLabel", tests: [PROJT] },
  // ─── AW-01：純粋さ（静的な試験） ───
  { id: 'AW01-61 時計の直読み（Date.now）を入れる', file: PROJ, find: "const nowMs = now.getTime();\n  const untilMs", replace: "const nowMs = Date.now() * 0 + now.getTime();\n  const untilMs", tests: [PROJT] },
  { id: 'AW01-62 react-native を取り込む', file: PROJ, find: "import type { AppLanguage } from '@/i18n/i18n-core';", replace: "import type { AppLanguage } from '@/i18n/i18n-core';\nimport type { PlatformOSType } from 'react-native';\ntype UnusedPlatform = PlatformOSType;", tests: [PROJT] },
  { id: 'AW01-63 実行環境の時刻帯に頼る読み方（getHours）を入れる', file: PROJ, find: "const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '00';", replace: "const get = (t: string) => (t === 'x' ? String(new Date(ms).getHours()) : parts.find((p) => p.type === t)?.value ?? '00');", tests: [PROJT] },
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
];

const args = process.argv.slice(2);
const checkOnly = args.includes('--check');
const only = args.find((a) => !a.startsWith('--'));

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
      const r = spawnSync(process.execPath, ['--test', ...m.tests], { cwd: ROOT, encoding: 'utf8', timeout: 240_000 });
      timedOut = r.error?.code === 'ETIMEDOUT';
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
