/**
 * AW-10：Swift の共通の論理（`apple-shared/Logic`）と、写す道具の静的な試験。
 * 見るのは：定数・欄の名前・状態の名前・上限が TS の側と一致する・使ってはいけない道具が無い・置き場が `targets/` の外・写す道具・
 * 印の無い Build に入っていない事。**Swift のコンパイルと XCTest の実行は見ない**（この PC に道具が無い）。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { register } from 'node:module';
import { test } from 'node:test';

register('./ts-resolve-hook.mjs', import.meta.url);
const { APPLE_COMPANION, APPLE_COMPANION_NATIVE, APPLE_EXTERNAL_LINK } = await import('../../config/apple-companion.ts');
const P = await import('./apple-projection-core.ts');
const { WATCH_OP_KINDS } = await import('./proplus-watch-ops-core.ts');
const { EXTERNAL_ROUTES } = await import('../deep-link-core.ts');
const Sync = await import('../../../scripts/apple/sync-shared.mjs');

const ROOT = new URL('../../../', import.meta.url);
const read = (p) => fs.readFileSync(new URL(p, ROOT), 'utf8').replace(/\r\n/g, '\n');
const LOGIC = fs.readdirSync(new URL('apple-shared/Logic/', ROOT)).sort();
const stripped = (text) => text.split('\n').map((l) => l.replace(/(^|\s)\/\/.*$/, '')).join('\n');
const code = LOGIC.map((n) => stripped(read(`apple-shared/Logic/${n}`))).join('\n');

const constant = (name) => code.match(new RegExp(`static let ${name} = (.+)`))?.[1].trim();
/** `struct X … { … }` の中の `let`・`var` の名前（行の字下げ 4 の物だけ） */
function fields(struct) {
  const body = code.match(new RegExp(`\\nstruct ${struct}\\b[^\\n]*\\{\\n([\\s\\S]*?)\\n\\}`))?.[1];
  assert.ok(body, struct);
  return [...body.matchAll(/^ {4}(?:private\(set\) )?(?:let|var) (\w+):/gm)].map((m) => m[1]).sort();
}
/** `enum X: String … { case … }` の生の値 */
function cases(name) {
  const body = code.match(new RegExp(`\\nenum ${name}: String[^\\n]*\\{\\n([\\s\\S]*?)\\n\\}`))?.[1];
  assert.ok(body, name);
  return [...body.matchAll(/^ {4}case (\w+)(?: = "([^"]*)")?$/gm)].map((m) => m[2] ?? m[1]);
}
const fixture = (name) => JSON.parse(read(`apple-shared/fixtures/${name}.json`));
const keys = (o) => Object.keys(o).sort();

test('定数：版・大きさの上限・outbox の上限・opId の形・ファイル名が TS と同じ', () => {
  assert.equal(Number(constant('projectionVersion')), P.PROJECTION_VERSION);
  assert.equal(Number(constant('widgetMaxBytes')), APPLE_COMPANION.widgetMaxBytes);
  assert.equal(Number(constant('watchMaxBytes')), APPLE_COMPANION.watchMaxBytes);
  assert.equal(Number(constant('outboxMax')), APPLE_COMPANION_NATIVE.watchOpsLogMax);
  assert.equal(Number(constant('ackMax')), APPLE_COMPANION.watchMaxAck);
  assert.match(code, /ops\.prefix\(TabirateLimits\.ackMax\)/);
  assert.equal(constant('ackOpIdPattern'), JSON.stringify(APPLE_COMPANION.ackOpIdPattern));
  assert.equal(constant('widgetSnapshot'), JSON.stringify(APPLE_COMPANION_NATIVE.widgetFile));
  assert.equal(constant('opsDirectory'), JSON.stringify(APPLE_COMPANION_NATIVE.opsDir));
  assert.equal(Number(constant('validDaysMax')), APPLE_COMPANION.projectionMaxAgeDays);
  assert.equal(constant('validSlackSeconds'), '3600');
});

test('欄の名前：Swift の型と、TS が作った見本の欄が過不足なく同じ', () => {
  const w = fixture('widget-count-limits-ja');
  const c = fixture('watch-ack-ja');
  const full = fixture('widget-full-ja');
  const wc = fixture('watch-full-ja');
  assert.deepEqual(fields('TabirateWidgetSnapshot'), keys(w));
  assert.deepEqual(fields('TabirateWatchContext'), keys(c));
  const pairs = [
    ['TabirateEvent', full.events[0]], ['TabirateWatchEvent', wc.events[0]], ['TabirateReminder', full.reminders[0]],
    ['TabirateListItem', full.packing.items[0]], ['TabirateList', full.packing], ['TabirateTrimmed', full.trimmed], ['TabirateWatchTrimmed', wc.trimmed],
    ['TabirateDay', wc.days[0]], ['TabirateTotals', wc.totals], ['TabirateCount', wc.totals.packing], ['TabirateAck', c.ack[0]],
    ['TabirateToday', full.today], ['TabirateWatchOp', fixture('ops')[0]],
  ];
  for (const [struct, sample] of pairs) assert.deepEqual(fields(struct), keys(sample), struct);
  // 旅行は 1 つの型で両方を読む（ウィジェットは期間を持たない＝Optional）
  assert.deepEqual(fields('TabirateTrip'), keys(wc.trip));
  assert.match(code, /let startDate: String\?\n\s*let endDate: String\?/);
});

/** Swift の struct の宣言（欄の名前と型） */
const STRUCTS = Object.fromEntries([...code.matchAll(/\n(?:private )?struct (\w+)[^\n]*\{\n([\s\S]*?)\n\}/g)].map((m) => [
  m[1], [...m[2].matchAll(/^ {4}(?:private\(set\) )?(?:let|var) (\w+): ([^\n={]+?)(?: = .*)?$/gm)].map((x) => [x[1], x[2].trim()]),
]));
/** Codable の合成の決まり：無い・null は Optional だけ・Int は整数・知らない欄は無視。合わない所を返す */
function mismatch(value, type, at) {
  if (type.endsWith('?')) return value === undefined || value === null ? [] : mismatch(value, type.slice(0, -1), at);
  if (value === undefined || value === null) return [`${at}: ${value} だが ${type}`];
  if (type === 'String') return typeof value === 'string' ? [] : [`${at}: String でない`];
  if (type === 'Bool') return typeof value === 'boolean' ? [] : [`${at}: Bool でない`];
  if (type === 'Int') return Number.isSafeInteger(value) ? [] : [`${at}: Int でない`];
  if (type === '[String: String]') return Object.entries(value).flatMap(([k, x]) => mismatch(x, 'String', `${at}.${k}`));
  const element = type.match(/^\[(\w+)\]$/)?.[1];
  if (element) return Array.isArray(value) ? value.flatMap((x, i) => mismatch(x, element, `${at}[${i}]`)) : [`${at}: 配列でない`];
  assert.ok(STRUCTS[type], `知らない型 ${type}`);
  return STRUCTS[type].flatMap(([k, u]) => mismatch(value[k], u, `${at}.${k}`));
}

test('型：見本の全部が、Swift の struct の型と Optional のとおりに読める形', () => {
  for (const file of fs.readdirSync(new URL('apple-shared/fixtures/', ROOT))) {
    const name = file.replace(/\.json$/, '');
    if (/broken|newer|^cases$/.test(name)) continue;
    const value = fixture(name);
    const bad = name === 'ops'
      ? value.flatMap((o) => mismatch(o, 'TabirateWatchOp', name))
      : mismatch(value, name.startsWith('widget') ? 'TabirateWidgetSnapshot' : 'TabirateWatchContext', name);
    assert.deepEqual(bad.slice(0, 5), [], name);
  }
});

test('型：Optional の欄は、null の見本（または欄の無い見本）が在るものと決めた物だけ（Optional を外すと落ちる）', () => {
  const nulls = new Set();
  const walk = (value, type) => {
    const base = type.replace(/\?$/, '');
    const element = base.match(/^\[(\w+)\]$/)?.[1];
    if (element) { for (const x of value ?? []) walk(x, element); return; }
    for (const [k, u] of STRUCTS[base] ?? []) {
      if (value[k] === null || value[k] === undefined) nulls.add(`${base}.${k}`);
      else walk(value[k], u);
    }
  };
  for (const file of fs.readdirSync(new URL('apple-shared/fixtures/', ROOT))) {
    if (/^(widget|watch)-(?!broken|newer)/.test(file)) walk(fixture(file.replace(/\.json$/, '')), file.startsWith('widget') ? 'TabirateWidgetSnapshot' : 'TabirateWatchContext');
  }
  // `TabirateNextTime` は JSON の形でない（表示の計算の戻り）
  const optional = Object.entries(STRUCTS).filter(([s]) => s !== 'TabirateNextTime').flatMap(([s, list]) => list.filter(([, u]) => u.endsWith('?')).map(([k]) => `${s}.${k}`));
  assert.deepEqual([...nulls].sort(), optional.sort());
});

test('中身を読む関数は、`visible` が返す型だけを受ける（射影や読み取りの結果を直に受けない）', () => {
  const functions = [...code.matchAll(/func (\w+)(?:<[^>]*>)?\(([^)]*(?:\([^)]*\))?[^)]*)\)/g)].map((m) => ({ name: m[1], params: m[2] }));
  // 中身を返さない物：状態の判定・入口・entry の時刻・outbox の受け口・読み取り
  const allowed = ['state', 'visible', 'timelineDates', 'lockedMessage', 'receive', 'read', 'map'];
  // 射影の型を引数に取るジェネリック（`<T: TabirateProjection>`）は、中身を返さない決めた物だけ
  const generic = [...code.matchAll(/func (\w+)<[^>]*TabirateProjection[^>]*>/g)].map((m) => m[1]);
  assert.deepEqual(generic.sort(), ['lockedMessage', 'read', 'state', 'visible']);
  // 中身を引数に直に取る部品は `private` のまま
  for (const name of ['next', 'reminders', 'checked', 'done', 'uncheckedCount', 'applied', 'ordered']) {
    const declared = [...code.matchAll(new RegExp(`^ *([\\w ]*)func ${name}\\b`, 'gm'))];
    assert.ok(declared.length > 0, name);
    for (const m of declared) assert.match(m[1], /\bprivate\b/, name);
  }
  // 案内の文の鍵は、JS が locked の射影に入れる鍵と同じ
  for (const key of ['locked.upsell', 'locked.expired', 'locked.hidden']) {
    assert.ok(P.LABEL_KEYS.includes(key) && code.includes(`p.labels["${key}"]`), key);
  }
  for (const { name, params } of functions) {
    if (allowed.includes(name)) continue;
    assert.doesNotMatch(params, /(?<!TabirateVisible<)Tabirate(?:WidgetSnapshot|WatchContext|Read)\b|\[Tabirate(?:Watch)?Event\]/, name);
  }
  for (const name of ['nextEvent', 'todayEvents', 'todayReminders', 'dayKey', 'canAccept', 'overlay']) {
    const found = functions.filter((f) => f.name === name);
    assert.ok(found.length > 0, name);
    for (const f of found) assert.match(f.params, /TabirateVisible</, name);
  }
  assert.doesNotMatch(code, /(?<!private )static func (?:checked|done|uncheckedCount)\b/);
  assert.match(code, /fileprivate init\(value: T, now: Date\)/);
  assert.match(code, /guard case \.ok\(let p\) = read, state\(read, now: now\) == \.full else \{ return nil \}/);
});

test('名前：操作の種類・ack の結果・行き先の鍵と道・locked の理由', () => {
  assert.deepEqual(cases('TabirateOpKind'), [...WATCH_OP_KINDS]);
  assert.deepEqual(cases('TabirateAckResult').sort(), ['applied', 'missing', 'rejected_locked', 'stale']);
  assert.deepEqual(cases('TabirateRoute'), [...P.DEEP_LINK_KEYS]);
  const links = P.buildDeepLinks('prod');
  for (const key of P.DEEP_LINK_KEYS) {
    const swiftPath = code.match(new RegExp(`case \\.${key}: return "([^"]+)"`))?.[1];
    assert.equal(`${APPLE_EXTERNAL_LINK.schemes.prod}://x/${swiftPath}`, links[key], key);
    assert.ok(EXTERNAL_ROUTES.some((r) => r.path === swiftPath), key);
  }
  assert.match(code, /"\\\(scheme\):\/\/x\/\\\(route\.path\)"/);
  assert.match(code, /case "not_proplus": return \.upsell\n\s*case "expired_view_only": return \.readOnly/);
  const states = cases('TabirateDisplayState');
  for (const c of fixture('cases')) assert.ok(states.includes(c.state), c.state);
});

test('使ってはいけない道具が無い：Foundation だけ・通信・ログ・画面・ファイルの読み書き・強制の解除が無い', () => {
  assert.deepEqual([...new Set([...code.matchAll(/^import (\w+)/gm)].map((m) => m[1]))], ['Foundation']);
  assert.doesNotMatch(code, /URLSession|URLRequest|NSURLConnection|WCSession|UserDefaults|FileManager|FileHandle|contentsOf:|\.write\(to|print\(|NSLog|os_log|Logger\(|fatalError|try!|as!/);
  // 値の後ろの `!`（強制の解除）が無い
  assert.doesNotMatch(code, /[\w)\]]!(?!=)/);
});

test('XCTest は印が無いと空になる・見本は `cases.json` の全部が在る', () => {
  const tests = read('apple-shared/Tests/TabirateSharedTests.swift');
  const body = stripped(tests).trim();
  assert.ok(body.startsWith('#if TABIRATE_APPLE_TESTS\n') && body.endsWith('#endif'));
  const names = new Set([...fixture('cases').map((c) => c.file), ...[...tests.matchAll(/(?:fixture|widget|watch)\("([\w-]+)"\)/g)].map((m) => m[1])]);
  for (const name of names) assert.ok(fs.existsSync(new URL(`apple-shared/fixtures/${name}.json`, ROOT)), name);
});

test('共通の置き場は `targets/` の外（`targets/_shared` は本体と全部の target につながる）。中は Swift と JSON だけ', () => {
  assert.ok(!fs.existsSync(new URL('targets/_shared', ROOT)));
  for (const name of fs.readdirSync(new URL('apple-shared/', ROOT), { recursive: true })) {
    assert.match(String(name).replace(/\\/g, '/'), /^(Logic|Kit|Look|Tests|fixtures)($|\/[\w.-]+\.(swift|json)$)/);
  }
  // 型・lint・Metro・npm test の設定がこの置き場を指していない
  for (const file of ['tsconfig.json', 'eslint.config.js', 'metro.config.js', 'package.json']) assert.doesNotMatch(read(file), /apple-shared/, file);
});

test('写す道具：Logic・Kit・Look の .swift だけを `_shared` でない名前へ写し、中身は元と同じ。設定ファイルの無い所には書かない', (t) => {
  assert.deepEqual(Sync.existingPlaces(), ['targets/widgets', 'targets/watch', 'targets/watch-widgets', 'modules/apple-companion/tabirate-apple-companion/ios']);
  const more = ['Kit', 'Look'].flatMap((dir) => fs.readdirSync(new URL(`apple-shared/${dir}/`, ROOT)).sort());
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tabirate-sync-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  fs.cpSync(new URL('apple-shared/', ROOT), path.join(tmp, 'apple-shared'), { recursive: true });
  assert.deepEqual(Sync.syncShared(tmp), []);
  fs.mkdirSync(path.join(tmp, 'targets/watch/Shared'), { recursive: true });
  fs.writeFileSync(path.join(tmp, 'targets/watch/expo-target.config.js'), '');
  fs.writeFileSync(path.join(tmp, 'targets/watch/Shared/Old.swift'), '');
  const plan = Sync.syncShared(tmp);
  assert.deepEqual(plan.map((x) => x.to), [...LOGIC, ...more].map((n) => `targets/watch/Shared/${n}`));
  assert.deepEqual(fs.readdirSync(path.join(tmp, 'targets/watch/Shared')).sort(), [...LOGIC, ...more].sort());
  for (const { from, to } of plan) assert.ok(fs.readFileSync(from).equals(fs.readFileSync(path.join(tmp, to))), to);
  // 一致を見る関数：同じなら空・中身違い・足りない・余分を挙げる
  assert.deepEqual(Sync.diffShared(tmp), []);
  const [first, second] = plan.map((x) => x.to);
  fs.appendFileSync(path.join(tmp, first), ' ');
  fs.rmSync(path.join(tmp, second));
  fs.writeFileSync(path.join(tmp, 'targets/watch/Shared/Extra.swift'), '');
  assert.deepEqual(Sync.diffShared(tmp), [first, second, 'targets/watch/Shared/Extra.swift']);
  // 写す元が読めない時は、前の写しを消さない
  fs.rmSync(path.join(tmp, 'apple-shared/Logic'), { recursive: true });
  assert.throws(() => Sync.syncShared(tmp));
  assert.ok(fs.existsSync(path.join(tmp, first)));
  assert.notEqual(Sync.COPY_DIR_NAME, '_shared');
  // Tests・fixtures は写さない。橋渡しの部品には、見た目（SwiftUI）を写さない
  const dirs = (place) => Sync.SHARED_PLACES[place].dirs;
  for (const place of ['targets/widgets', 'targets/watch', 'targets/watch-widgets']) assert.deepEqual(dirs(place), ['apple-shared/Logic', 'apple-shared/Kit', 'apple-shared/Look']);
  assert.deepEqual(dirs('modules/apple-companion/tabirate-apple-companion/ios'), ['apple-shared/Logic', 'apple-shared/Kit']);
});

test('実物：写しは、元と同じ（違う時は node scripts/apple/sync-shared.mjs）', () => {
  assert.deepEqual(Sync.diffShared(), []);
});

test('公開用の設定の土台（app.json）には書かない（印の在る Build だけ：src/config/apple-targets-config.test.mjs）', () => {
  assert.doesNotMatch(read('app.json'), /apple-targets|appExtensions|application-groups|TABIRATE_APPLE|TabirateAppGroup/);
});
