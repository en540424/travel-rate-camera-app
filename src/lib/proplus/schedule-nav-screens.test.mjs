/**
 * PP-02 予定の画面の日付の切り替え・予定 ↔ 地図の導線：画面の静的な決まり（構文木で見る）。
 *  - 「すべて」の行の式を構文木で取り出して固定する（始まりの日の行へ渡す時刻の文と重なりの印は 8360130〈変更前〉と同じ式。描いた結果が同じ事は schedule-screen-run.test.mjs が見る）
 *  - 外から来る値（`useLocalSearchParams`）は、検査の関数（`paramKey`・`parsePlaceParam`・`buildScheduleView` の引数）にしか渡らない
 *  - 門（`navGate`）の引数は 2 つだけで、params を含まない
 *  - `router.push` へ渡すのは、固定の文字・固定の経路の組、または core が組んだ値（`internalHref(…)`）だけ（URL の連結・テンプレート文字列は無い）
 *  - 地図への導線は、門が開いている時だけ組む
 *  - 辞書の新しいキーは 13 言語すべてにある・画面に日本語の直書きが無い
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';
import ts from 'typescript';

register('./ts-resolve-hook.mjs', import.meta.url);
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');
const { APP_LANGUAGES, placeholdersOf } = await import('../../i18n/i18n-core.ts');

const screen = (name) => fs.readFileSync(new URL(`../../app/proplus/${name}.tsx`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const parse = (text, name) => ts.createSourceFile(name, text, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TSX);
const walk = (node, visit) => { visit(node); ts.forEachChild(node, (c) => walk(c, visit)); };
const squash = (s) => s.replace(/\s+/g, '');
const calleeName = (call) => (ts.isIdentifier(call.expression) ? call.expression.text : ts.isPropertyAccessExpression(call.expression) ? call.expression.getText() : '');

const SCREENS = ['schedule', 'map', 'event-edit', 'place-edit'];

// ─── 「すべて」の行の文字は変更前と同じ ───────────────────────────────────────────

// 8360130 の `schedule.tsx` の `<Row title={…} sub={…} />` の式の写し（独立に埋め込む）
const OLD_TITLE = "t('proplus.event.rowTitle', { time: formatEventTimeLocal(e, t, REGION_FORMAT.clock, language), title: e.title })";
const OLD_SUB = "joinSubParts([eventKindLabel(e.kind, t), placeName(e.placeId), timeZoneNote(e.tz, tz, t), overlapIds.has(e.id) ? t('proplus.schedule.overlapRow') : null], t)";
// 期待の変更の理由（H-X56 E3）：行の描き方を `eventRow(e, time, isTarget, overlapped)` にまとめた（途中の日の「続いている予定」の行と共通）。時刻の文と重なりの印は呼び出し側が渡す。
// 副の文の並びは、重なりの印を時刻帯の補足より前にした（行の副の文は 2 行で切れる。E3 の検品の中）。補足が無い予定の文は変更前と同じ。始まりの日の行が渡す値は下で固定する。時刻帯の補足は `eventZoneNote`（終わりの時刻帯が違う予定だけ文が変わる。それ以外は `timeZoneNote` と同じ文＝hx56-schedule.test.mjs）
// 題の欠けた保存の行でも `{title}` の記号を出さない（空の題）
const NEW_TITLE = "t('proplus.event.rowTitle', { time, title: e.title ?? '' })";
// PP-07 U3 で、重なりの印の後に添付の印（0 件は無し）を足した。PP-04 で、最後にメモの件数（0 件は無し）を足した
const NEW_SUB = "joinSubParts([eventKindLabel(e.kind, t), placeName(e.placeId), overlapped ? t('proplus.schedule.overlapRow') : null, mark ? t(mark.key, mark.params) : null, eventZoneNote(e, tz, t), noteMark ? t(noteMark.key, noteMark.params) : null], t)";
const START_DAY_ROW = "return eventRow(e, formatEventTimeLocal(e, t, REGION_FORMAT.clock, language), isTarget, overlapIds.has(e.id));";
const OLD_PLACE_NAME = "(id: string | null) => (id ? data.places.find((p) => p.id === id && p.deletedAt === null)?.name ?? null : null)";
const OLD_DAYS = "useMemo(() => (activeTrip ? groupEventsByDay(data.events, activeTrip.id) : []), [data.events, activeTrip])";
// 期待の変更の理由（H-X25 5-B B3b）：日の並びの元の旅行を、使用中の旅行（`activeTrip`）から「画面に出す旅行」（`shownTripId`＝経路の `tripId` があればその旅行・無ければ使用中の旅行）へ変えた。
// 並び（`groupEventsByDay` の結果をそのまま使う）・旅行が無い時は空、は変えていない（旧い式との違いは旅行の取り方だけ。b3b-opened-trip-nav.test.mjs が、経路が無い時の結果が同じことを実行で確かめる）
const NEW_DAYS = "useMemo(() => (shownTripId !== null ? groupEventsByDay(data.events, shownTripId) : []), [data.events, shownTripId])";
const OLD_EDIT_PUSH = "router.push({ pathname: '/proplus/event-edit', params: { id: e.id } })";

function initializerOf(sf, varName) {
  let found = null;
  walk(sf, (n) => { if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.name.text === varName && n.initializer) found = n.initializer.getText(sf); });
  return found;
}

test('「すべて」の行：始まりの日の行へ渡す時刻の文・重なりの印と、行を押した時の行き先の式は変更前（8360130）と同じ（PP-04 の仕様で、副の文の最後にメモの件数だけ足した）。並びは groupEventsByDay の結果のまま', () => {
  const text = screen('schedule');
  const sf = parse(text, 'schedule.tsx');
  assert.equal(squash(initializerOf(sf, 'title')), squash(NEW_TITLE));
  assert.equal(squash(initializerOf(sf, 'sub')), squash(NEW_SUB));
  assert.ok(squash(text).includes(squash(START_DAY_ROW)), '始まりの日の行：時刻の文と重なりの印は変更前と同じ式');
  assert.notEqual(squash(NEW_TITLE), squash(OLD_TITLE));
  assert.notEqual(squash(NEW_SUB), squash(OLD_SUB));
  assert.equal(squash(initializerOf(sf, 'placeName')), squash(OLD_PLACE_NAME));
  assert.equal(squash(initializerOf(sf, 'days')), squash(NEW_DAYS));
  assert.notEqual(squash(NEW_DAYS), squash(OLD_DAYS), 'OLD_DAYS は変更前の写し（B3b で旅行の取り方だけを変えた）');
  assert.ok(squash(text).includes(squash(`onPress={() => ${OLD_EDIT_PUSH}}`)), '行を押すと予定の編集へ（変更前と同じ）');
  // 一覧の元：「すべて」の時は渡された days そのもの（buildScheduleView の visibleDays）を回す。画面で並べ替え・絞り込みをしない
  assert.ok(text.includes('view.visibleDays.map((d) =>'));
  // 期待の変更の理由（PP-02 の日ごとの流れ）：始まりの日の行の式を `startRow` にまとめた（「すべて」と日ごとの流れで同じ行）。「すべて」は d.events の順のまま回す
  assert.ok(text.includes('const startRow = (e: TripEvent) => {'));
  assert.ok(text.includes('<View>{flow === null ? d.events.map(startRow) : flowBody}</View>'));
  for (const bad of ['.sort(', '.filter(', '.slice(', '.reverse(', '.toSorted(']) assert.equal(text.includes(bad), false, `画面で ${bad} を使わない`);
  // 日の見出しは formatDayLabel（core）を通す。画面に日付の手組み・toLocale は無い
  assert.ok(text.includes('formatDayLabel(d.date, t)'));
  assert.equal(/toLocale|Intl\.|getUTCDay|getDay\(|new Date\(/.test(text), false);
});

// ─── 外から来る値は検査を通ってからしか使わない ─────────────────────────────────────

test('params：useLocalSearchParams の結果は 1 つの変数 params で受け、params.date・params.event・params.place は検査の関数にしか渡さない', () => {
  for (const name of ['schedule', 'map']) {
    const sf = parse(screen(name), `${name}.tsx`);
    const decls = [];
    walk(sf, (n) => {
      if (ts.isCallExpression(n) && calleeName(n) === 'useLocalSearchParams') {
        assert.ok(ts.isVariableDeclaration(n.parent) && ts.isIdentifier(n.parent.name) && n.parent.name.text === 'params', `${name}: 結果は params で受ける（分割代入・そのまま渡すのは不可）`);
        decls.push(n);
      }
    });
    assert.equal(decls.length, 1, name);
    const uses = [];
    walk(sf, (n) => {
      if (ts.isIdentifier(n) && n.text === 'params' && !(ts.isVariableDeclaration(n.parent) && n.parent.name === n)) {
        // 予定の編集への遷移の `params: { id: e.id }` のようなプロパティ名は対象外
        if (ts.isPropertyAssignment(n.parent) && n.parent.name === n) return;
        // 期待の変更の理由（H-X25 5-B B3b）：開いている旅行の案内の文字 `t(banner.key, banner.params)` の `.params`（案内の差し込みの値。経路の引数ではない）は対象外
        if (ts.isPropertyAccessExpression(n.parent) && n.parent.name === n) return;
        if (ts.isShorthandPropertyAssignment(n.parent)) { uses.push({ ok: false, text: n.parent.getText(sf) }); return; }
        uses.push({ node: n });
      }
    });
    assert.ok(uses.length > 0, `${name}: params を使っている`);
    // 期待の変更の理由（H-X25 5-B B3b）：経路の引数 `tripId` を足した。`params.tripId` は `parseRouteTripId`（厳密に読む検査の関数）にだけ渡す（`route` が以後の旅行の元）
    const allowedKeys = name === 'schedule' ? ['date', 'event', 'tripId'] : ['place', 'tripId'];
    const ALLOWED_CALLS = ['paramKey', 'parsePlaceParam', 'buildScheduleView', 'parseRouteTripId'];
    for (const u of uses) {
      assert.ok(u.node, `${name}: ${u.text}`);
      const pa = u.node.parent;
      assert.ok(ts.isPropertyAccessExpression(pa) && pa.expression === u.node && allowedKeys.includes(pa.name.text), `${name}: params は params.${allowedKeys.join('|')} の形だけ（${pa.getText(sf)}）`);
      // 親：検査の関数の引数、または buildScheduleView の引数のオブジェクトの値
      const up = pa.parent;
      let ok = false;
      if (ts.isCallExpression(up) && ALLOWED_CALLS.includes(calleeName(up)) && up.arguments.includes(pa)) ok = true;
      if (ts.isPropertyAssignment(up) && ts.isObjectLiteralExpression(up.parent) && ts.isCallExpression(up.parent.parent) && calleeName(up.parent.parent) === 'buildScheduleView') ok = true;
      assert.ok(ok, `${name}: ${pa.getText(sf)} は検査の関数の外で使われている`);
    }
    // 検査を通さない別名（const x = params.date など）を作らない
    assert.equal(/=\s*params\./.test(screen(name)), false, `${name}: params の値を変数に取り出さない`);
  }
  // 予定の画面：検査の関数へ渡す値は date・event だけ（rawDate・rawEvent）
  const sched = screen('schedule');
  assert.ok(/rawDate: params\.date,\s*rawEvent: params\.event,/.test(sched));
  // 期待の変更の理由（B3b）：組の印へ画面に出す旅行を足した（旅行を変えて開き直した時に、前の旅行で選んだ日を使わない）。`tripId` は経路の引数を読む `parseRouteTripId(params.tripId)` の1か所だけ
  assert.ok(sched.includes('paramKey(params.date, params.event, shownTripId)'));
  assert.equal((sched.match(/params\.tripId/g) ?? []).length, 1);
  assert.ok(sched.includes('const route = parseRouteTripId(params.tripId);'));
  // 地図：place は parsePlaceParam だけ。期待の変更の理由（B3b）：検査に渡す旅行は、使用中の旅行ではなく画面に出す旅行（`shownTripId`）
  const map = screen('map');
  assert.equal((map.match(/params\.place/g) ?? []).length, 1);
  assert.ok(/parsePlaceParam\(params\.place, data\.places, shownTripId\)/.test(map));
  assert.equal((map.match(/params\.tripId/g) ?? []).length, 1);
  assert.ok(map.includes('const route = parseRouteTripId(params.tripId);'));
});

test('門：navGate の引数は access・blockedReason の 2 つだけ（params・date・event を含まない）。地図の側も同じ。閉じている時は検査の結果を使わない', () => {
  for (const name of ['schedule', 'map']) {
    const sf = parse(screen(name), `${name}.tsx`);
    const calls = [];
    walk(sf, (n) => { if (ts.isCallExpression(n) && calleeName(n) === 'navGate') calls.push(n); });
    assert.equal(calls.length, 1, name);
    assert.deepEqual(calls[0].arguments.map((a) => a.getText(sf)), ['access', 'blockedReason'], name);
  }
  // 予定の画面：buildScheduleView へ gate.open を渡す（閉じていれば core が params を使わない）
  assert.ok(/buildScheduleView\(\{\s*open: gate\.open,/.test(screen('schedule')));
  // 地図：門が開いている時だけ検査を呼ぶ
  assert.ok(/gate\.open \? parsePlaceParam\(/.test(screen('map')));
  // 予定の画面の地図への導線は、門が開いている時だけ組む
  // 期待の変更の理由（B3b）：核の関数を、経路の旅行を `tripId` で渡す `routeMapHref` にした（門が開いている時だけ組む点は同じ）
  assert.ok(/const mapHref = gate\.open && shownTripId !== null \? routeMapHref\(/.test(screen('schedule')));
});

// ─── 行き先は core が組んだ値だけ ─────────────────────────────────────────────────

test('router.push：引数は固定の文字・pathname が固定の文字の組・internalHref(core の値) だけ。URL の連結・テンプレート文字列を画面で作らない', () => {
  let internalHrefCalls = 0;
  for (const name of SCREENS) {
    const sf = parse(screen(name), `${name}.tsx`);
    walk(sf, (n) => {
      if (!(ts.isCallExpression(n) && /^router\.(push|replace)$/.test(calleeName(n)))) return;
      assert.equal(n.arguments.length, 1, `${name}: ${n.getText(sf)}`);
      const a = n.arguments[0];
      if (ts.isStringLiteral(a)) return;
      if (ts.isObjectLiteralExpression(a)) {
        const pathname = a.properties.find((p) => ts.isPropertyAssignment(p) && p.name.getText(sf) === 'pathname');
        assert.ok(pathname && ts.isStringLiteral(pathname.initializer), `${name}: pathname は固定の文字: ${a.getText(sf)}`);
        return;
      }
      if (ts.isCallExpression(a) && calleeName(a) === 'internalHref') {
        internalHrefCalls += 1;
        assert.equal(a.arguments.length, 1);
        const v = a.arguments[0];
        // core の返した値（変数・変数のプロパティ）だけ。文字列の連結・テンプレート・オブジェクトの組み立てはしない
        assert.ok(ts.isIdentifier(v) || ts.isPropertyAccessExpression(v), `${name}: internalHref の引数は core の値: ${v.getText(sf)}`);
        return;
      }
      assert.fail(`${name}: router の引数が想定外: ${n.getText(sf)}`);
    });
    // テンプレート文字列・文字の連結で経路を作らない（画面全体）
    walk(sf, (n) => {
      // H-X25 5-B（B2b）：フォームの `key` 属性だけは、`${id ?? 'new'}:${settledPin.key}` のテンプレート文字列でよい（フォームを作り直す鍵であって、経路ではない）。
      // 他の場所のテンプレート文字列は今まで通り禁止（経路・URL をここで作らない）
      const inFormKey = ts.isTemplateExpression(n) && n.parent && ts.isJsxExpression(n.parent) && n.parent.parent && ts.isJsxAttribute(n.parent.parent) && n.parent.parent.name.getText(sf) === 'key';
      if ((ts.isTemplateExpression(n) || ts.isNoSubstitutionTemplateLiteral(n)) && !inFormKey) assert.fail(`${name}: テンプレート文字列: ${n.getText(sf)}`);
      if (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.PlusToken && (ts.isStringLiteralLike(n.left) || ts.isStringLiteralLike(n.right))) assert.fail(`${name}: + の連結: ${n.getText(sf)}`);
    });
  }
  // 予定の画面・場所の画面・予定の編集・地図の 4 つで、導線は合わせて 4 か所（予定の画面→地図・予定の編集→地図・場所→予定の 2 通りは行の数だけ 1 か所）
  assert.equal(internalHrefCalls, 3, '予定→地図・予定の編集→地図・場所→予定');
  // core の返した値を使っている
  // 期待の変更の理由（B3b）：予定の画面の地図への導線は `routeMapHref`（`placeMapHref` に、経路で旅行を開いた時の `tripId` を足す）
  assert.ok(screen('schedule').includes('routeMapHref(e.placeId, data.places, route, shownTripId)'));
  // H-X25 5-B（B2b）：予定の編集の地図の導線は、フォームの旅行の場所を選ぶ。旧い期待（`activeTripId` だけ）に、旅行 `tripId` を足した形へ直した
  // （使用中の旅行は4つ目の引数で渡し、フォームの旅行が違う時だけ行き先に tripId を足す）。通しの独立監査 中-2：3つ目は固定した旅行 `openedTripId` でなく**フォームの旅行 `tripId`**
  // （既存の予定を `{ id }` だけで開くと `openedTripId` は使用中の旅行になり、終了した旅行の予定の「地図で開く」が出なかった）
  assert.ok(screen('event-edit').includes('placeMapHref(draft.placeId, data.places, tripId, activeTripId)'));
  assert.ok(screen('place-edit').includes('placeEventsSection('));
  assert.ok(screen('place-edit').includes('router.push(internalHref(r.href))'));
  // 画面に経路の文字を新しく書かない（予定の画面・地図・場所の画面の経路は core に置く）
  for (const name of ['schedule', 'event-edit']) assert.equal(/['"]\/proplus\/map['"]/.test(screen(name)), false, name);
  assert.equal(/['"]\/proplus\/schedule['"]/.test(screen('place-edit')), false);
});

// ─── 場所の画面の節・地図の選び ───────────────────────────────────────────────────

test('場所の画面：「この場所の予定」は 0 件なら出さない。件数は core の total・最大 5 件＋さらに n 件', () => {
  const text = screen('place-edit');
  assert.ok(/placeEvents\.total > 0 &&/.test(text), '0 件なら節ごと出さない');
  assert.ok(text.includes("t('proplus.place.events.title', { count: placeEvents.total })"));
  assert.ok(text.includes("t('proplus.place.events.more', { count: placeEvents.more })"));
  assert.ok(/placeEvents\.more > 0 &&/.test(text));
  // 場所自身の旅行の予定だけ（core の引数へ placeTripId〈場所の旅行〉と activeTripId を渡す。通しの独立監査 中-2：旧い期待は使用中の旅行だけ）・時刻の文字は既存の関数
  assert.ok(text.includes('activeTripId, placeTripId: tripId, t, timeOf: (e) => formatEventTimeLocal(e, t, REGION_FORMAT.clock, language)'));
});

test('地図：選ぶ id は検査を通った場所だけ。外から来た id が検査を通らなければ今までと同じ（選びなし）。座標のある場所だけ、その点のまわりの狭い範囲で開く（center）', () => {
  const text = screen('map');
  assert.ok(text.includes('const linkedPlaceId = linkedPlace ? linkedPlace.id : null;') || /linkedPlace\w*\s*=/.test(text));
  assert.ok(text.includes('center={linkedPlace && hasCoordinate(linkedPlace) ? { lat: linkedPlace.lat, lng: linkedPlace.lng } : null}'));
  assert.equal(/focus=/.test(text), false, '点を足すだけの focus ではなく center');
  // 位置情報の許可を求める経路は、画面の既存の locate（利用者が押した時だけ）以外に足していない
  assert.equal((text.match(/requestForegroundPermissionsAsync|getCurrentPositionAsync/g) ?? []).length, 0);
  assert.equal(/selectedId[^=]*=\s*params/.test(text), false);
});

// ─── 辞書 ────────────────────────────────────────────────────────────────────────

const NEW_KEYS = [
  'proplus.schedule.day.all', 'proplus.schedule.day.prev', 'proplus.schedule.day.next', 'proplus.schedule.day.empty',
  'proplus.schedule.target', 'proplus.schedule.openMap', 'proplus.schedule.openMap.a11y', 'proplus.place.events.title', 'proplus.place.events.more',
];

test('辞書：PP-02 の新しいキーは 13 言語すべてにあり、差し込みの名前が ja と同じ。画面で使うキーは辞書にある', () => {
  assert.equal(APP_LANGUAGES.length, 13);
  const sample = (v) => (typeof v === 'string' ? v : v.other ?? Object.values(v)[0]);
  for (const key of NEW_KEYS) {
    const ja = DICTIONARIES.ja[key];
    assert.ok(ja !== undefined, `ja に ${key} が無い`);
    for (const lang of APP_LANGUAGES) {
      const v = DICTIONARIES[lang][key];
      assert.ok(v !== undefined && sample(v) !== '', `${lang}: ${key}`);
      const forms = typeof v === 'string' ? [v] : Object.values(v);
      const jaForms = typeof ja === 'string' ? [ja] : Object.values(ja);
      const want = new Set(jaForms.flatMap((s) => [...placeholdersOf(s)]));
      for (const f of forms) assert.deepEqual(new Set(placeholdersOf(f)), want, `${lang}: ${key} の差し込み`);
    }
  }
  // 画面・core で使う proplus.schedule.* / proplus.place.events.* は全部辞書にある
  const used = new Set();
  for (const name of ['schedule', 'map', 'event-edit', 'place-edit']) for (const m of screen(name).matchAll(/t\('(proplus\.(?:schedule|place\.events)\.[A-Za-z0-9.]+)'/g)) used.add(m[1]);
  for (const k of used) assert.ok(DICTIONARIES.ja[k] !== undefined, k);
  for (const k of NEW_KEYS) assert.ok(used.has(k) || k === 'proplus.place.events.title' || k === 'proplus.place.events.more', `${k} が画面で使われていない`);
});

test('画面に日本語の直書きが無い（予定・地図・場所・予定の編集）', () => {
  for (const name of SCREENS) {
    const code = screen(name).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\{\/\*[\s\S]*?\*\/\}/g, '');
    const lines = code.split('\n').filter((l) => /[぀-ヿ一-鿿]/.test(l.replace(/\s\/\/.*$/, '')));
    assert.deepEqual(lines, [], name);
  }
});

// ─── 画面の配線の細部（変異で固定する） ─────────────────────────────────────────────

test('予定の画面：リンクで入り直したら前の操作の選びを使わない・目立たせる行は core の targetEventId・読み上げに印を足す', () => {
  const text = screen('schedule');
  assert.ok(text.includes('picked !== null && picked.key === key ? picked.selection : null'));
  assert.ok(text.includes('const isTarget = e.id === view.targetEventId;'));
  assert.ok(text.includes('highlighted={isTarget}'));
  // 期待の変更の理由（PP-09-B）：本体の読み上げの文は子の文字を隠すので、足した短いメモ（`note`。無ければ飛ばされる）も入れる
  assert.ok(text.includes("accessibilityLabel={isTarget ? joinSubParts([title, sub, note, t('proplus.schedule.target')], t) : undefined}"));
  assert.ok(text.includes('disabled={view.prev === null}') && text.includes('disabled={view.next === null}'));
  assert.ok(text.includes('if (view.prev !== null) choose(view.prev);') && text.includes('if (view.next !== null) choose(view.next);'));
  assert.ok(text.includes('setPicked({ key, selection });'));
  assert.ok(text.includes("view.dayList.map((date) => dayChip({ kind: 'day', date }, formatDayLabel(date, t)))"));
  assert.ok(text.includes("dayChip({ kind: 'all' }, t('proplus.schedule.day.all'))"));
  assert.ok(text.includes('view.emptyDay !== null ?') && text.includes("t('proplus.schedule.day.empty')"));
  // 今日は旅行の時刻帯（今に一番近い予定の時刻帯 → 端末）。時計を読むのは 3 か所（開いた時・画面に戻って来た時・背景から前面に戻った時）
  // 期待の変更の理由（2026-12-06 の検品・小2）：以前は 2 か所（背景から前面に戻った時を読まなかった）。3 つ目は下の「AppState」の検査が形を固定する
  // 期待の変更の理由（B3b）：旅行は画面に出す旅行（`shownTripId`）。終了した旅行は今日を決めない（`!span.ended` の時だけ求める）
  // 期待の変更の理由（PP-02）：時刻帯は日ごとの流れの要約にも渡すので、1 回だけ求めた `zone` を「今日」と要約の両方に使う
  assert.ok(text.includes('const zone = shownTripId !== null && !span.ended ? tripTimeZone({ events: data.events, tripId: shownTripId, nowMs, deviceTz: tz }) : null;'));
  assert.ok(text.includes('const today = zone === null ? null : todayInTimeZone(nowMs, zone);'));
  assert.equal((text.match(/Date\.now\(\)/g) ?? []).length, 3);
  assert.ok(text.includes('useState(() => Date.now())'));
});

const parseScreen = (name) => parse(screen(name), `${name}.tsx`);
const findCalls = (sf, name) => {
  const out = [];
  walk(sf, (n) => { if (ts.isCallExpression(n) && calleeName(n) === name) out.push(n); });
  return out;
};

test('予定の画面（検品の中2）：「今日」（tripTimeZone）は useMemo の中。依存は式の中で使う値の全部（予定・旅行・時計。端末の時刻帯は式の中で読む）。毎回の描画では求めない', () => {
  const sf = parseScreen('schedule');
  const memos = findCalls(sf, 'useMemo');
  const todayMemo = memos.filter((c) => c.arguments[0].getText(sf).includes('tripTimeZone('));
  assert.equal(todayMemo.length, 1, 'tripTimeZone を呼ぶ useMemo は 1 つ');
  const call = todayMemo[0];
  assert.ok(ts.isVariableDeclaration(call.parent) && call.parent.name.getText(sf) === '{ today, tz, dayToday }', '結果は today と、同じ時に読んだ端末の時刻帯（と、日ごとの流れへ渡す今日）');
  const deps = call.arguments[1];
  assert.ok(deps && ts.isArrayLiteralExpression(deps), '依存の配列がある（無いと毎回求め直す）');
  // 期待の変更の理由（B3b）：旅行は `shownTripId`・終了の印（`span.ended`）が入力に加わった（依存は式の中で使う値の全部のまま）
  // 期待の変更の理由（U8 の確認の検品・中A）：端末の時刻帯は依存でなく式の中で読む（描画の直下の `deviceTimeZone()` は React Compiler が最初の 1 回だけの計算にする）
  assert.deepEqual(deps.elements.map((e) => e.getText(sf)).sort(), ['data.events', 'nowMs', 'shownTripId', 'span.ended']);
  assert.equal(findCalls(sf, 'deviceTimeZone').length, 1);
  assert.ok(call.arguments[0].getText(sf).includes('deviceTimeZone()'));
  // tripTimeZone を呼ぶのは、この useMemo の中の 1 か所だけ
  assert.equal(findCalls(sf, 'tripTimeZone').length, 1);
  // 予定の増減でも変わらない他の memo の依存も固定（days は予定と旅行・overlaps は days）
  const byName = (v) => memos.find((c) => ts.isVariableDeclaration(c.parent) && c.parent.name.getText(sf) === v);
  assert.deepEqual(byName('days').arguments[1].elements.map((e) => e.getText(sf)).sort(), ['data.events', 'shownTripId']);
  assert.deepEqual(byName('overlaps').arguments[1].elements.map((e) => e.getText(sf)), ['days']);
});

test('予定の画面（検品の小1）：自動の選びは旅行と今日の組ごとに 1 回だけ覚える（読み込みが済んでから）。覚える・使う・決める式は core の値だけ', () => {
  const text = screen('schedule');
  assert.ok(text.includes('const { data, blockedReason, status, deleteIncomplete } = useProPlusData();'));
  // 期待の変更の理由（B3b）：組の印の旅行は画面に出す旅行（`shownTripId`）。`today` は終了した旅行で null（日付が組の印に入らない）
  assert.ok(text.includes('const autoKey = scheduleAutoKey(shownTripId, today);'));
  assert.ok(text.includes('auto: auto !== null && auto.key === autoKey ? auto.selection : null,'));
  assert.ok(text.includes("loaded: status === 'ready',"));
  assert.ok(text.includes('if (view.settle) setAuto({ key: autoKey, selection: view.auto });'));
  assert.ok(text.includes('today,\n    picked:'), 'core へ渡す今日は memo の結果');
  // 覚えるのは描画の途中の 1 か所だけ（effect や他の場所から setAuto しない）
  assert.equal((text.match(/setAuto\(/g) ?? []).length, 1);
  // チップへ送る：自動で選ばれた日（params・auto）だけ。送った印は「組の印＋その時のチップの位置」（revealedAt）：同じ組・同じ位置なら送り直さず、位置が違えば（日の並びに日が増えて右へずれた）送り直す。利用者が選んだ後は choose が送る
  assert.ok(text.includes("const revealKey = view.source === 'params' || view.source === 'auto' ? scheduleRevealKey(autoKey, key) : null;"));
  assert.ok(text.includes('const revealedAt = useRef<{ key: string; x: number } | null>(null);'));
  assert.ok(text.includes('if (done !== null && done.key === revealFor && done.x === x) return;'));
  assert.ok(text.includes('revealedAt.current = { key: revealFor, x };'));
  assert.ok(text.includes('if (revealKey !== null) revealAuto(shownChip, revealKey);'));
  assert.ok(text.includes('[revealKey, shownChip, revealAuto]'));
  assert.ok(text.includes('if (on && revealKey !== null) revealAuto(k, revealKey);'));
  assert.equal(text.includes('revealedFor'), false, '組の印だけで「送った」とする旧い印（位置が変わっても送り直さない）は無い');
  assert.equal(text.includes('shownInitial'), false, '最初の 1 回だけ送る旧い仕組み（読み込み中に使い切る）は無い');
});

test('予定の画面（検品の小2）：AppState は「change の購読で、active の時だけ時計を読み、effect の後片付けで外す」形だけ許す。タイマーは使わない', () => {
  // 変更の理由：以前は AppState を一切禁じていた（背景から戻った時に日付が変わっていても読み直さなかった）。許すのはこの形だけ
  const text = screen('schedule');
  assert.equal(/setInterval|setTimeout|requestAnimationFrame/.test(text), false);
  const sf = parseScreen('schedule');
  const idents = [];
  walk(sf, (n) => { if (ts.isIdentifier(n) && n.text === 'AppState') idents.push(n); });
  assert.equal(idents.length, 2, 'AppState は import と addEventListener の 2 か所だけ');
  const imp = sf.statements.find((s) => ts.isImportDeclaration(s) && s.moduleSpecifier.getText(sf) === "'react-native'");
  assert.ok(imp.importClause.namedBindings.elements.some((e) => e.name.text === 'AppState'));
  const adds = findCalls(sf, 'AppState.addEventListener');
  assert.equal(adds.length, 1);
  const add = adds[0];
  assert.equal(add.arguments[0].getText(sf), "'change'");
  // ハンドラー：`(next) => { if (next === 'active') setNowMs(Date.now()); }` だけ（active 以外では読まない・他のことをしない）
  const handler = add.arguments[1];
  assert.ok(ts.isArrowFunction(handler) && handler.parameters.length === 1 && ts.isBlock(handler.body) && handler.body.statements.length === 1);
  const only = handler.body.statements[0];
  assert.ok(ts.isIfStatement(only) && only.elseStatement === undefined);
  const arg = handler.parameters[0].name.getText(sf);
  assert.equal(only.expression.getText(sf), `${arg} === 'active'`);
  assert.equal(only.thenStatement.getText(sf), 'setNowMs(Date.now());');
  // useEffect の中：購読を変数 sub に受け、後片付けで sub.remove()。依存は空（1 回だけ購読する）
  assert.ok(ts.isVariableDeclaration(add.parent) && add.parent.name.getText(sf) === 'sub');
  const effect = findCalls(sf, 'useEffect').find((c) => c.arguments[0].getText(sf).includes('AppState'));
  assert.ok(effect, 'useEffect の中で購読する');
  const body = effect.arguments[0].body;
  assert.ok(ts.isBlock(body) && body.statements.length === 2);
  assert.equal(body.statements[1].getText(sf).replace(/\s+/g, ''), 'return()=>sub.remove();');
  assert.equal(effect.arguments[1].getText(sf), '[]');
});

test('予定の編集：地図への導線は、座標のある今の旅行の場所のときだけ（core が null なら出さない）', () => {
  const text = screen('event-edit');
  assert.ok(text.includes('{mapHref !== null && <GhostButton'), '導線は mapHref が null でない時だけ');
  assert.ok(text.includes('router.push(internalHref(mapHref))'));
  assert.ok(text.includes("t('proplus.schedule.openMap')"));
});

test('地図：外から来た場所の選びは、利用者の操作で選び直すと外れる（同じリンクの場所へ固定しない）', () => {
  const text = screen('map');
  assert.ok(text.includes('userSel.forLinked === linkedPlaceId ? userSel.id : linkedPlaceId'));
  assert.ok(/const linkedPlaceId = linkedPlace \? linkedPlace\.id : null;/.test(text));
});

test('LinkRow：本体と地図へのリンクは別々の押せる部品（入れ子にしない）。目立たせる行は選択の状態を読み上げに伝える。端の矢印は disabled を伝える', () => {
  const text = fs.readFileSync(new URL('../../components/proplus/proplus-ui.tsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const sf = parse(text, 'proplus-ui.tsx');
  let linkRow = null;
  let stepButton = null;
  walk(sf, (n) => {
    if (ts.isFunctionDeclaration(n) && n.name?.text === 'LinkRow') linkRow = n;
    if (ts.isFunctionDeclaration(n) && n.name?.text === 'StepButton') stepButton = n;
  });
  assert.ok(linkRow && stepButton);
  const isPressable = (n) => (ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) && n.tagName.getText(sf) === 'Pressable';
  const pressables = [];
  walk(linkRow, (n) => { if (isPressable(n)) pressables.push(n); });
  // 期待の変更の理由（PP-09-B）：本体の下の「地図で開く」（footer）を足して 3 つ。入れ子にしない決まりは同じ
  assert.equal(pressables.length, 3);
  for (const p of pressables) {
    // 押せる部品の子孫に、別の押せる部品が入っていない
    const el = ts.isJsxOpeningElement(p) ? p.parent : p;
    let nested = false;
    walk(el, (n) => { if (n !== p && isPressable(n)) nested = true; });
    assert.equal(nested, false, 'Pressable を入れ子にしない');
  }
  const body = linkRow.getText(sf);
  assert.ok(body.includes('accessibilityState={highlighted ? { selected: true } : undefined}'));
  assert.ok(body.includes('highlighted && styles.rowOn'));
  assert.ok(body.includes('{highlighted && badge ?'));
  assert.ok(body.includes('accessibilityLabel={accessibilityLabel}') && body.includes('accessibilityLabel={action.accessibilityLabel}'));
  assert.ok(body.includes('accessibilityLabel={footer.accessibilityLabel}'));
  const step = stepButton.getText(sf);
  assert.ok(step.includes('disabled={disabled}') && step.includes('accessibilityState={{ disabled }}') && step.includes('accessibilityRole="button"'));
});

test('訳（検品の指摘）：fr の「この場所の予定」は「à ce lieu」でなく用語表の lieu を使う言い回し・pt の「さらに n 件」は「a mais」でなく「mais n」', () => {
  const fr = DICTIONARIES.fr['proplus.place.events.title'];
  assert.equal(fr.one, '{count} événement dans ce lieu');
  assert.equal(fr.other, '{count} événements dans ce lieu');
  for (const s of [fr.one, fr.other]) assert.equal(s.includes('à ce lieu'), false);
  const pt = DICTIONARIES.pt['proplus.place.events.more'];
  assert.deepEqual(pt, { one: 'mais {count}', other: 'mais {count}' });
});

test('地図の部品：最初の表示範囲は core の mapCanvasRegion（center があればその点のまわり・現在地も取れたら両方が入る）。center が変わったら地図を作り直す。位置情報・通信を足していない', () => {
  const dir = '../../components/proplus/';
  const read = (f) => fs.readFileSync(new URL(dir + f, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const native = read('map-canvas.native.tsx');
  // 期待の変更の理由（2026-12-06 の検品・中1）：以前は `initialMapRegion(points, center)`（現在地が取れても場所の指定を優先＝「現在地」を押しても現在地が範囲に入らない）。
  // 点を集めるところから範囲を決めるところまでを core の `mapCanvasRegion` へ移し、部品は呼ぶだけにした（here を渡す）
  assert.ok(native.includes('const region = mapCanvasRegion({ pins, here, focus, center });'));
  assert.ok(native.includes("import { mapCanvasRegion } from '@/lib/proplus/places-core';"));
  assert.equal(/initialMapRegion|regionForPoints|regionAround/.test(native.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')), false, '部品は範囲を自分で決めない');
  assert.ok(native.includes("center ? `${center.lat.toFixed(5)},${center.lng.toFixed(5)}` : 'no-center'"), 'center が変わったら key が変わる');
  assert.ok(native.includes('draftPin, focus, center } = props;'));
  assert.ok(read('map-canvas.types.ts').includes('center?: { lat: number; lng: number } | null;'));
  for (const f of ['map-canvas.native.tsx', 'map-canvas.tsx', 'map-canvas-fallback.tsx', 'map-canvas.types.ts']) {
    assert.equal(/expo-location|requestForegroundPermissionsAsync|getCurrentPositionAsync|fetch\(|XMLHttpRequest|Linking/.test(read(f)), false, f);
  }
});
