/**
 * 起動の読み込みの条件（H1）・設定の削除の行の出る条件（H6・S-1）・削除の失敗の文（S-2）・読み直し（S-5）。設計書 §5-3・§6-3・INV-23。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { V2 } from './proplus-v2-fixtures.mjs';
import { makeFaultEnv } from './proplus-fault-io.mjs';
import { readSource } from './proplus-static-sources.mjs';

const B = await import('./proplus-boot-core.ts');
const E = await import('./proplus-engine-core.ts');
const C = await import('./proplus-storage-core.ts');
const Perm = await import('./proplus-permissions-core.ts');
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');
const { createTranslator } = await import('../../i18n/i18n-core.ts');

const tJa = createTranslator(DICTIONARIES, 'ja');
const DOC = 'file:///var/mobile/Containers/Data/Application/0000-AAAA/Documents/';
const L = C.makeNativeLayout(DOC);
const ATT = L.attachmentsDir;
const ISO = '2026-12-01T00:00:00.000Z';
const note = (id, extra = {}) => ({ id, createdAt: ISO, updatedAt: ISO, deletedAt: null, tripId: 1, eventId: null, title: `N-${id}`, body: 'b', pinned: false, sortKey: 1, ...extra });
const J = (s) => JSON.stringify(s);
const stateB = { ...V2.EMPTY_PROPLUS_STATE_V2, notes: [note('n1')] };
const stripComments = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

function mkEngine(e, access = 'full') {
  const engine = E.createProPlusEngine({ io: e.io, kv: e.kv, layout: L, attachmentsEnabled: true, now: () => new Date(e.st.nowMs), newId: () => 'id', getT: () => tJa, hooks: {} });
  engine.setAccess(access);
  return engine;
}

// ─── H1：公開フラグが off の端末では、Pro+ のファイルを読まない・作らない・フォルダーを作らない ──────────────

test('H1：shouldLoadProPlusOnBoot は公開フラグが有効の時だけ真（全組）', () => {
  assert.equal(B.shouldLoadProPlusOnBoot({ flagEnabled: true }), true);
  assert.equal(B.shouldLoadProPlusOnBoot({ flagEnabled: false }), false);
  for (const bad of [undefined, null, 0, 1, 'true', {}]) assert.equal(B.shouldLoadProPlusOnBoot({ flagEnabled: bad }), false);
  // 画面から読み込む経路も同じ判定（フラグ off では idle でも読まない）。flag × status × reason の全組
  for (const flagEnabled of [true, false]) {
    for (const status of ['idle', 'loading', 'ready', 'blocked']) {
      for (const blockedReason of [null, 'invalid', 'newer_version', 'read_error']) {
        const expected = flagEnabled && (status === 'idle' || (status === 'blocked' && blockedReason === 'read_error'));
        assert.equal(B.shouldLoadOnScreenOpen({ flagEnabled, status, blockedReason }), expected, `${flagEnabled}/${status}/${blockedReason}`);
      }
    }
  }
});

test('H1（静的）：ProPlusBoot と useProPlusData の load は shouldLoadProPlusOnBoot / shouldLoadOnScreenOpen を通る。フラグの条件を外せない', () => {
  const hook = stripComments(readSource('src/hooks/use-proplus.ts'));
  const boot = hook.slice(hook.indexOf('export function ProPlusBoot'), hook.indexOf('export function useProPlusDataDelete'));
  assert.ok(/if \(shouldLoadProPlusOnBoot\(\{ flagEnabled: FLAGS\.flagEnabled \}\)\) void load\(\)/.test(boot), 'ProPlusBoot の load がフラグの判定を通っていない');
  assert.equal((boot.match(/\bload\(\)/g) ?? []).length, 1);
  assert.ok(/if \(shouldRunCleanupOnBoot\(\{ loadStatus: loadState, source \}\)\) void runCleanup\(\)/.test(boot));
  const data = hook.slice(hook.indexOf('export function useProPlusData'), hook.indexOf('export function useProPlusDataOnFocus'));
  assert.ok(/if \(shouldLoadOnScreenOpen\(\{ flagEnabled: FLAGS\.flagEnabled, status, blockedReason, saveUnknown \}\)\) void load\(\)/.test(data));
  assert.equal((data.match(/\bload\(\)/g) ?? []).length, 1);
  // 前に来るたびに読む形（旅行タブ）も同じ判定を通る。`load()` は 1 か所
  const onFocus = hook.slice(hook.indexOf('export function useProPlusDataOnFocus'));
  assert.ok(/const open = \{ flagEnabled: FLAGS\.flagEnabled, status: now\.status, blockedReason: now\.blockedReason, saveUnknown: now\.saveUnknown \};\s*if \(shouldLoadOnScreenOpen\(open\)\) void load\(\);/.test(onFocus));
  assert.equal((onFocus.match(/\bload\(\)/g) ?? []).length, 1);
  // 判定関数はフラグだけで決まる
  assert.ok(/return input\.flagEnabled === true;/.test(readSource('src/lib/proplus/proplus-boot-core.ts')));
});

test('H1：読み込みをしない端末（フラグ off）では、engine を作って権利を入れても、ファイル・kv の呼び出しが1回も無い（読まない・作らない・フォルダーを作らない）', async () => {
  const e = makeFaultEnv();
  const engine = mkEngine(e, 'hidden');
  engine.setAccess('full');
  engine.setAccess('hidden');
  engine.planNotifications({}, new Set()); // 終了した旅行の id（H-X25）は必須
  assert.equal(e.st.n, 0);
  // 読み込み前の書き込み系は止まっている（idle・loading は読み込み中として拒む）
  const r = await engine.apply((s) => ({ ok: true, state: s, value: null }));
  assert.equal(r.ok, false);
  assert.equal((await engine.runCleanup({ force: true })).ran, false);
  assert.equal(e.st.n, 0);
});

// ─── M-2 の判定 ────────────────────────────────────────────────────────────────────────

test('M-2：shouldRunCleanupOnBoot は読み込みが ok で出所が版 2 の本体の時だけ（全組）', () => {
  for (const loadStatus of ['loading', 'ok', 'empty', 'blocked']) {
    for (const source of ['v2', 'v2_tmp', 'v2_bak', 'v1', null]) {
      assert.equal(B.shouldRunCleanupOnBoot({ loadStatus, source }), loadStatus === 'ok' && source === 'v2', `${loadStatus}/${source}`);
    }
  }
});

// ─── H6・S-1：削除の行 ────────────────────────────────────────────────────────────────

const LOADS = [
  { status: 'loading' }, { status: 'ok' }, { status: 'empty' },
  { status: 'blocked', reason: 'invalid' }, { status: 'blocked', reason: 'read_error' }, { status: 'blocked', reason: 'newer_version' },
];

test('H6・S-1：削除の行は、アクセスが full・read_only（または upsell でファイルが残っている）で、(canDeleteAll の組か newer_version) で、(生きた行・blocked・残っているファイル・削除の途中) のどれかがある時だけ。全組', () => {
  let n = 0;
  for (const access of ['hidden', 'upsell', 'read_only', 'full']) {
    for (const loadStatus of LOADS) {
      for (const hasLiveData of [false, true]) {
        for (const filesPresent of [false, true]) {
          for (const deleteIncomplete of [false, true]) {
            const row = B.proPlusDataDeleteRow({ access, loadStatus, hasLiveData, filesPresent, deleteIncomplete });
            const tag = `${access}/${JSON.stringify(loadStatus)}/live=${hasLiveData}/files=${filesPresent}/incomplete=${deleteIncomplete}`;
            // 期待（仕様を別に書き下す）
            const openAccess = access === 'full' || access === 'read_only';
            const newer = loadStatus.status === 'blocked' && loadStatus.reason === 'newer_version';
            const deletable = loadStatus.status === 'ok' || loadStatus.status === 'empty' || (loadStatus.status === 'blocked' && loadStatus.reason !== 'newer_version');
            const something = hasLiveData || loadStatus.status === 'blocked' || filesPresent || deleteIncomplete;
            // 第2.4版：`upsell`（Pro+ でなく生きたデータが無い）でも、Pro+ のファイルか添付が残っている（または削除の途中）なら、削除できる読み込みの状態で出す。`hidden` は出さない
            const visible = (openAccess && (deletable || newer) && something) || (access === 'upsell' && (filesPresent || deleteIncomplete) && deletable);
            assert.equal(row.visible, visible, tag);
            assert.equal(row.press, !visible ? 'none' : newer ? 'newer_version' : 'confirm', tag);
            // canDeleteAllProPlusData と食い違わない：押して確認の画面を出す組は、権限の表で削除できる組（`upsell` はファイルが残っている時の追加だけ）
            if (row.press === 'confirm' && access !== 'upsell') assert.equal(Perm.canDeleteAllProPlusData(access, loadStatus), true, tag);
            if (row.press === 'confirm' && access === 'upsell') assert.equal(Perm.canDeleteAllProPlusData('read_only', loadStatus) && (filesPresent || deleteIncomplete), true, tag);
            // 読み込み中・hidden・新しい版の upsell は出さない／押せない
            if (loadStatus.status === 'loading' || access === 'hidden') assert.equal(row.visible, false, tag);
            if (access === 'upsell' && newer) assert.equal(row.visible, false, tag);
            n++;
          }
        }
      }
    }
  }
  assert.equal(n, 4 * 6 * 8);
  // S-1：生きた行が無くても、ファイルがあれば出す（全部が論理削除の人）。読めない人・削除の途中の人も
  assert.equal(B.proPlusDataDeleteRow({ access: 'full', loadStatus: { status: 'ok' }, hasLiveData: false, filesPresent: true, deleteIncomplete: false }).visible, true);
  assert.equal(B.proPlusDataDeleteRow({ access: 'full', loadStatus: { status: 'ok' }, hasLiveData: false, filesPresent: false, deleteIncomplete: false }).visible, false);
  // 全部が論理削除で Pro+ でない人（upsell）：ファイルが残っていれば出す。無ければ出さない。hidden（公開フラグ off）は残っていても出さない
  assert.equal(B.proPlusDataDeleteRow({ access: 'upsell', loadStatus: { status: 'ok' }, hasLiveData: false, filesPresent: true, deleteIncomplete: false }).visible, true);
  assert.equal(B.proPlusDataDeleteRow({ access: 'upsell', loadStatus: { status: 'ok' }, hasLiveData: false, filesPresent: false, deleteIncomplete: false }).visible, false);
  assert.equal(B.proPlusDataDeleteRow({ access: 'hidden', loadStatus: { status: 'ok' }, hasLiveData: false, filesPresent: true, deleteIncomplete: false }).visible, false);
  assert.equal(B.proPlusDataDeleteRow({ access: 'read_only', loadStatus: { status: 'blocked', reason: 'read_error' }, hasLiveData: false, filesPresent: false, deleteIncomplete: false }).visible, true);
});

test('H6（静的）：useProPlusDataDelete の visible は proPlusDataDeleteRow の値そのもの（行を常に出す・出さない形にできない）。失敗の文も deleteFailureMessageKey を通る', () => {
  const hook = stripComments(readSource('src/hooks/use-proplus.ts'));
  const body = hook.slice(hook.indexOf('export function useProPlusDataDelete'), hook.indexOf('export function useProPlusEntryVisible'));
  assert.ok(/const row = proPlusDataDeleteRow\(\{ access, loadStatus, hasLiveData: hasAnyProPlusData\(data\), filesPresent, deleteIncomplete \}\);/.test(body));
  assert.ok(/return \{ visible: row\.visible, run \};/.test(body));
  assert.ok(/t\(deleteFailureMessageKey\(r\.reason\)\)/.test(body));
  assert.equal(/\bvisible\s*=/.test(body), false);
  // 設定の画面は hook の visible で出す
  const settings = readSource('src/app/settings.tsx');
  assert.ok(/proPlusDelete\.visible && <SettingRow label=\{t\('proplus\.dataDelete\.row'\)\}/.test(settings));
});

test('S-1：残っているファイルの検出（engine.filesPresent）。論理削除だけの人・添付だけが残る人・読めない人・削除の途中の人・削除の後', async () => {
  const mk = (files) => { const e = makeFaultEnv(); for (const [p, t] of Object.entries(files)) e.put(p, t); return e; };
  // 全部が論理削除（生きた行は0）でも、ファイルがある
  let e = mk({ [L.v2.main]: J({ ...stateB, notes: [note('n1', { deletedAt: ISO })] }) });
  let engine = mkEngine(e);
  assert.equal(engine.getState().filesPresent, false);
  await engine.load();
  assert.equal(engine.getState().loadStatus.status, 'ok');
  assert.equal(engine.getState().filesPresent, true);
  // ファイルが無い
  e = mk({});
  engine = mkEngine(e);
  await engine.load();
  assert.equal(engine.getState().loadStatus.status, 'empty');
  assert.equal(engine.getState().filesPresent, false);
  // データのファイルは無く、添付のフォルダーに中身だけがある
  e = mk({ [`${ATT}orphan.jpg`]: 'X' });
  engine = mkEngine(e);
  await engine.load();
  assert.equal(engine.getState().loadStatus.status, 'empty');
  assert.equal(engine.getState().filesPresent, true);
  // 読めない時は「ある」とみなす
  e = mk({ [L.v2.main]: J(stateB) });
  e.st.sticky = [{ op: 'exists' }];
  engine = mkEngine(e);
  await engine.load();
  assert.equal(engine.getState().loadStatus.status, 'blocked');
  assert.equal(engine.getState().filesPresent, true);
  // 削除の後は無い・保存した後は有る
  e = mk({ [L.v2.main]: J(stateB), [`${ATT}a.jpg`]: 'X' });
  engine = mkEngine(e);
  await engine.load();
  assert.deepEqual(await engine.deleteAll({ confirmed: true }), { ok: true });
  assert.equal(engine.getState().filesPresent, false);
  assert.equal((await engine.apply((s) => ({ ok: true, state: { ...s, notes: [note('n2')] }, value: null }))).ok, true);
  assert.equal(engine.getState().filesPresent, true);
});

// ─── S-2：削除の失敗の文 ──────────────────────────────────────────────────────────────

test('S-2：削除の失敗は3つの文に分かれる（途中まで進んだ／始められなかった／今は削除できない）。13言語に辞書キーがあり、文は互いに違う', () => {
  const key = B.deleteFailureMessageKey;
  assert.equal(key('failed'), 'proplus.dataDelete.failed');
  assert.equal(key('marker_failed'), 'proplus.dataDelete.notStarted');
  assert.equal(key('not_allowed'), 'proplus.dataDelete.unavailable');
  assert.equal(key('not_confirmed'), 'proplus.dataDelete.unavailable');
  assert.equal(key('newer_version'), 'proplus.dataDelete.newerVersion');
  const langs = Object.keys(DICTIONARIES);
  assert.equal(langs.length, 13);
  for (const lang of langs) {
    const t = createTranslator(DICTIONARIES, lang);
    const texts = ['failed', 'notStarted', 'unavailable', 'newerVersion'].map((k) => DICTIONARIES[lang][`proplus.dataDelete.${k}`]);
    for (const x of texts) assert.ok(typeof x === 'string' && x.length > 0, `${lang}`);
    assert.equal(new Set(texts).size, 4, `${lang}: 文が重なっている`);
    void t;
  }
  // 「始められなかった」はデータがそのままと言い、「途中まで」は続きから削除すると言う
  assert.ok(tJa('proplus.dataDelete.notStarted').includes('そのまま'));
  assert.ok(tJa('proplus.dataDelete.failed').includes('続きから削除'));
});

test('S-2：engine の削除の結果の理由が文に結び付く。始められなかった（marker_failed）・途中まで（failed）・今は削除できない（読み込み中は not_allowed・新しい版は newer_version）', async () => {
  const mk = (files = {}) => { const e = makeFaultEnv(); for (const [p, t] of Object.entries(files)) e.put(p, t); return e; };
  const e = mk({ [L.v2.main]: J(stateB) });
  const engine = mkEngine(e);
  // 読み込み中
  assert.deepEqual(await engine.deleteAll({ confirmed: true }), { ok: false, reason: 'not_allowed' });
  await engine.load();
  e.resetCount();
  e.st.fault = { op: 'kv.set', mode: 'throw-before' };
  const r = await engine.deleteAll({ confirmed: true });
  assert.deepEqual(r, { ok: false, reason: 'marker_failed' });
  assert.equal(tJa(B.deleteFailureMessageKey(r.reason)), tJa('proplus.dataDelete.notStarted'));
  const e2 = mk({ [L.v2.main]: J({ ...stateB, version: 9 }) });
  const eng2 = mkEngine(e2);
  await eng2.load();
  assert.deepEqual(await eng2.deleteAll({ confirmed: true }), { ok: false, reason: 'newer_version' });
});

// ─── S-5：blocked(read_error) の読み直し ─────────────────────────────────────────────

test('S-5：blocked(read_error) は load の呼び直しで読み直せる。読み直しは読み取りだけで、blocked の間に何も書かない（失敗を続ける間は書き込みの呼び出しが0）', async () => {
  const e = makeFaultEnv();
  e.put(L.v2.main, J(stateB));
  e.put(`${ATT}a.jpg`, 'JPG');
  e.st.sticky = [{ op: 'readText', path: L.v2.main }];
  const engine = mkEngine(e);
  await engine.load();
  assert.equal(engine.getState().blockedReason, 'read_error');
  const before = e.snap();
  e.resetCount();
  const seen = [];
  const unsub = engine.subscribe(() => seen.push(engine.getState().status)); // 読み直しの途中の状態も見る（終わった後だけでなく）
  for (let i = 0; i < 3; i++) {
    await engine.load(); // 失敗が続く間
    assert.equal(engine.getState().blockedReason, 'read_error');
    assert.equal(engine.getState().loadStatus.status, 'blocked');
    assert.equal(engine.getState().status, 'blocked'); // 読み直しの間に「読み込み中」へ変えない（入口の判定が揺れない）
  }
  unsub();
  assert.equal(seen.includes('loading'), false, `途中の状態：${seen.join(',')}`);
  assert.equal(e.st.muts.length, 0);
  assert.deepEqual(e.snap(), before);
  // 直ったら読み込める
  e.st.sticky = [];
  await Promise.all([engine.load(), engine.load()]); // 重ね掛けは捨てる
  assert.deepEqual([engine.getState().status, engine.getState().loadStatus.status, engine.getState().source], ['ready', 'ok', 'v2']);
  assert.equal(engine.getState().data.notes.length, 1);
  assert.equal((await engine.apply((s) => ({ ok: true, state: { ...s, notes: [...s.notes, note('n2')] }, value: null }))).ok, true);
  // ok の後の load は何もしない
  e.resetCount();
  await engine.load();
  assert.equal(e.st.n, 0);
});

test('S-5：invalid・newer_version の blocked は load を呼び直しても読み直さない（呼び出しが0）。画面を開いた時の判定は read_error だけ', async () => {
  for (const [text, reason] of [['{x', 'invalid'], [J({ ...stateB, version: 9 }), 'newer_version']]) {
    const e = makeFaultEnv();
    e.put(L.v2.main, text);
    const engine = mkEngine(e);
    await engine.load();
    assert.equal(engine.getState().blockedReason, reason);
    e.resetCount();
    await engine.load();
    assert.equal(e.st.n, 0);
  }
  for (const status of ['idle', 'loading', 'ready', 'blocked']) {
    assert.equal(B.shouldLoadOnScreenOpen({ flagEnabled: true, status, blockedReason: status === 'blocked' ? 'invalid' : null }), status === 'idle');
  }
  // 静的：画面を開いた時の1回だけ読み直す（失敗の連打にならない）
  const hook = stripComments(readSource('src/hooks/use-proplus.ts'));
  const data = hook.slice(hook.indexOf('export function useProPlusData'));
  assert.ok(/if \(retried\.current\) return;/.test(data));
});
