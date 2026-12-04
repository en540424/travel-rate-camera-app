/**
 * GX-09 U7：AI 翻訳の「自分の言語」（設計 §2-6・§4-6）。
 * ①core の2つの表（13の表示言語 × 向き × 相手）を、core とは別の書き方の答え（手書きの表・languagePair の性質）で確かめる
 * ②画面（`ai-translate.tsx`）の構文木：送信の関数と音声の開始の関数の先頭が `aiBlocked` の早い return・送る形の行は不変
 * ③**実行**：画面の関数の本体（送信・音声の開始）と描く時の式を構文木から取り出して動かし、偽の中継の入口が呼ばれた回数を数える
 *   （wire が null の組は 0 回。null でない組は 1 回＝この試験の仕組みが本当に呼んでいる事の対照）
 * 通信はしない（偽の中継の入口だけ）。標準出力へ直接書かない（`t.diagnostic`）。
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';

import ts from 'typescript';

import { callsOf, declarationCount, findAll, jsxElements, norm, parseSource, variableInitializer } from '../ts-source-helpers.mjs';

register('../proplus/ts-resolve-hook.mjs', import.meta.url);
const L = await import('./ai-language-core.ts');
const C = await import('./ai-translation-core.ts');
const { DICTIONARIES } = await import('../../i18n/dict/index.ts');
const { APP_LANGUAGES, createTranslator } = await import('../../i18n/i18n-core.ts');

const SCREEN_URL = new URL('../../app/proplus/ai-translate.tsx', import.meta.url);
const SCREEN = parseSource(SCREEN_URL);
const TEN = ['en', 'ko', 'zh-Hans', 'zh-Hant', 'th', 'vi', 'fr', 'de', 'es', 'it'];
const ELEVEN = ['ja', ...TEN];
const DISPLAY = [...APP_LANGUAGES];
const PARTNER_PROBES = [...DISPLAY, 'xx', 'zh', ''];

// ─── ①core の表 ────────────────────────────────────────────────────────────────────────

test('表示言語は13で、中継の11言語と pt・id の関係が設計どおり', () => {
  assert.equal(DISPLAY.length, 13);
  assert.deepEqual([...L.AI_RELAY_LANGS_JA_PAIRS], ELEVEN);
  assert.deepEqual([...C.AI_PARTNER_LANGS], TEN);
  assert.deepEqual(DISPLAY.filter((d) => !ELEVEN.includes(d)).sort(), ['id', 'pt']);
  assert.equal(L.AI_RELAY_CAPS_NOW, 'ja_pairs', 'GX-10 の前は固定値');
});

test('aiSelfLanguage：表示言語のコードそのもの（13とも）', () => {
  for (const d of DISPLAY) assert.equal(L.aiSelfLanguage(d), d);
});

test('第1の表 aiPartnerChoices（ja_pairs）：ja は今の10（今の並び）・ja 以外の中継の10言語は [ja]・pt・id は空', () => {
  assert.deepEqual([...L.aiPartnerChoices('ja', 'ja_pairs')], TEN);
  for (const d of TEN) assert.deepEqual([...L.aiPartnerChoices(d, 'ja_pairs')], ['ja'], d);
  for (const d of ['pt', 'id']) assert.deepEqual([...L.aiPartnerChoices(d, 'ja_pairs')], [], d);
  // 13の表示言語を全部通す（上の3行の言い換えでなく、全体の件数）
  const sizes = DISPLAY.map((d) => L.aiPartnerChoices(d, 'ja_pairs').length);
  assert.equal(sizes.reduce((a, b) => a + b, 0), 10 + 10 * 1 + 0);
});

test('第1の表 aiPartnerChoices（any_pair・U9）：13言語のどれでも（pt・id も）自分を除いた12・中継の一覧と同じ並び', () => {
  for (const d of DISPLAY) {
    const got = L.aiPartnerChoices(d, 'any_pair');
    assert.equal(got.length, 12, d);
    assert.ok(!got.includes(d), `${d}：自分を含まない`);
    assert.deepEqual([...got], C.AI_RELAY_LANGUAGES.filter((x) => x !== d), d);
  }
  assert.deepEqual([...L.aiPartnerChoices('xx', 'any_pair')], [], '一覧に無い自分は空');
  assert.deepEqual([...L.aiPartnerChoices('', 'any_pair')], []);
});

/** 変更前の形（direction・partnerLang）だけを取り出す。toAiWire は U9 で source・target も返す */
const legacy = (w) => (w === null ? null : { direction: w.direction, partnerLang: w.partnerLang });

test('第2の表 toAiWire：設計の7行', () => {
  assert.deepEqual(legacy(L.toAiWire('ja', 'en', 'self_to_partner')), { direction: 'from_ja', partnerLang: 'en' });
  assert.deepEqual(legacy(L.toAiWire('ja', 'en', 'partner_to_self')), { direction: 'to_ja', partnerLang: 'en' });
  assert.deepEqual(legacy(L.toAiWire('en', 'ja', 'self_to_partner')), { direction: 'to_ja', partnerLang: 'en' });
  assert.deepEqual(legacy(L.toAiWire('en', 'ja', 'partner_to_self')), { direction: 'from_ja', partnerLang: 'en' });
  for (const way of L.AI_WAYS) {
    assert.equal(L.toAiWire('en', 'fr', way), null, 'GX-10 の前は日本語を含まない組は送れない');
    assert.equal(L.toAiWire('ja', 'ja', way), null);
    assert.equal(L.toAiWire('pt', 'ja', way), null);
  }
});

/** 手書きの答え（core の式を写さない）：self・partner・way の全部の組 */
function expectedWire(self, partner, way) {
  if (self === 'ja' && TEN.includes(partner)) return way === 'self_to_partner' ? { direction: 'from_ja', partnerLang: partner } : { direction: 'to_ja', partnerLang: partner };
  if (TEN.includes(self) && partner === 'ja') return way === 'self_to_partner' ? { direction: 'to_ja', partnerLang: self } : { direction: 'from_ja', partnerLang: self };
  return null;
}

test('第2の表 toAiWire：13の表示言語 × 相手の候補（13＋範囲外）× 向き2 の全部が手書きの答えと一致する', (t) => {
  let n = 0;
  let sent = 0;
  for (const self of DISPLAY) {
    for (const partner of PARTNER_PROBES) {
      for (const way of L.AI_WAYS) {
        assert.deepEqual(legacy(L.toAiWire(self, partner, way)), expectedWire(self, partner, way), `${self}/${partner}/${way}`);
        n += 1;
        if (L.toAiWire(self, partner, way) != null) sent += 1;
      }
    }
  }
  // 送れる組：ja×10相手×2向き＋10言語×(ja)×2向き
  assert.equal(sent, 10 * 2 + 10 * 2);
  t.diagnostic(`toAiWire：${n} 通り（送れる ${sent}）`);
});

test('toAiWire の性質：送れる組は languagePair の「訳す元・訳す先」が aiWayPair と一致し、片方が必ず ja（中継の条件）', () => {
  for (const self of DISPLAY) {
    for (const partner of L.aiPartnerChoices(self, 'ja_pairs')) {
      for (const way of L.AI_WAYS) {
        const wire = L.toAiWire(self, partner, way);
        assert.ok(wire, `${self}/${partner}/${way}`);
        const pair = C.languagePair(wire);
        assert.deepEqual(pair, L.aiWayPair(self, partner, way), `${self}/${partner}/${way}`);
        assert.ok(pair.source === 'ja' || pair.target === 'ja');
        assert.ok(C.isSupportedPartnerLang(wire.partnerLang), '中継が受ける相手の言語');
        // 「自分 → 相手」の時、訳す元は自分
        assert.equal(way === 'self_to_partner' ? pair.source : pair.target, self);
      }
    }
  }
});

test('toAiWire：不明な向き・同じ言語どうしは null（選択肢に入っていても）', () => {
  assert.equal(L.toAiWire('ja', 'en', 'sideways'), null);
  assert.equal(L.toAiWire('ja', 'en', undefined), null);
  for (const d of ELEVEN) for (const way of L.AI_WAYS) assert.equal(L.toAiWire(d, d, way), null, d);
});

test('表示 ja：今の画面の状態（direction 2 × 相手 10）と一対一で、今と同じ値を送る', () => {
  const old = [];
  for (const direction of ['from_ja', 'to_ja']) for (const partner of TEN) old.push(`${direction}|${partner}`);
  const now = [];
  for (const partner of L.aiPartnerChoices('ja', 'ja_pairs')) {
    for (const way of L.AI_WAYS) {
      const wire = L.toAiWire('ja', partner, way);
      now.push(`${wire.direction}|${wire.partnerLang}`);
      // 今の画面：「日本語 → 相手」は from_ja・「相手 → 日本語」は to_ja
      assert.equal(wire.direction, way === 'self_to_partner' ? 'from_ja' : 'to_ja');
    }
  }
  assert.deepEqual(now.sort(), old.sort());
  assert.equal(L.initialAiPartner('ja'), 'en', '初期の相手は今と同じ（en）');
  assert.deepEqual(legacy(L.toAiWire('ja', L.initialAiPartner('ja'), 'self_to_partner')), { direction: 'from_ja', partnerLang: 'en' }, '初期の向き・相手は今と同じ（from_ja・en）');
});

test('initialAiPartner・effectiveAiPartner：自分が ja なら en・それ以外は ja。選択が今の選択肢に無ければ初期値に戻す', () => {
  for (const d of DISPLAY) assert.equal(L.initialAiPartner(d), d === 'ja' ? 'en' : 'ja', d);
  // ja：選択肢（10）に入っていればそのまま
  for (const p of TEN) assert.equal(L.effectiveAiPartner('ja', p), p);
  // ja：入っていない（日本語自身・範囲外・pt）は en
  for (const p of ['ja', 'xx', 'pt', '']) assert.equal(L.effectiveAiPartner('ja', p), 'en', p);
  // ja 以外：いつでも ja（表示言語を ja から切り替えた後に前の選択が残らない）
  for (const d of DISPLAY.filter((x) => x !== 'ja')) for (const p of ['fr', 'ja', 'xx']) assert.equal(L.effectiveAiPartner(d, p), 'ja', `${d}/${p}`);
  // any_pair では選択が残る
  assert.equal(L.effectiveAiPartner('en', 'fr', 'any_pair'), 'fr');
  assert.equal(L.effectiveAiPartner('en', 'en', 'any_pair'), 'ja');
});

test('aiWayPair：自分 → 相手は（自分・相手）・相手 → 自分は（相手・自分）', () => {
  assert.deepEqual(L.aiWayPair('en', 'ja', 'self_to_partner'), { source: 'en', target: 'ja' });
  assert.deepEqual(L.aiWayPair('en', 'ja', 'partner_to_self'), { source: 'ja', target: 'en' });
  assert.deepEqual(L.aiWayPair('ja', 'ko', 'self_to_partner'), { source: 'ja', target: 'ko' });
});

test('core は純粋：react-native・expo・通信・async・await・Promise を使わない', () => {
  const sf = parseSource(new URL('./ai-language-core.ts', import.meta.url));
  const imports = findAll(sf, ts.isImportDeclaration).map((n) => n.moduleSpecifier.getText().slice(1, -1));
  assert.deepEqual(imports.sort(), ['./ai-translation-core', '@/i18n']);
  assert.ok(findAll(sf, ts.isImportDeclaration).filter((n) => n.moduleSpecifier.getText().includes('@/i18n')).every((n) => n.importClause.isTypeOnly), '@/i18n は型だけ');
  assert.equal(findAll(sf, (n) => n.kind === ts.SyntaxKind.AwaitExpression || n.kind === ts.SyntaxKind.AsyncKeyword).length, 0);
  assert.equal(findAll(sf, (n) => ts.isIdentifier(n) && ['fetch', 'Promise', 'setTimeout', 'WebSocket'].includes(n.text)).length, 0);
});

// ─── ②画面の構文木 ───────────────────────────────────────────────────────────────────────

const fnDecl = (root, name) => {
  const found = findAll(root, (n) => ts.isFunctionDeclaration(n) && n.name?.text === name);
  assert.equal(found.length, 1, `${name}：宣言は1つ`);
  return found[0];
};

test('画面：送信の関数と音声の開始の関数の先頭の文が `if (aiBlocked) return;`', () => {
  for (const name of ['translate', 'startVoice']) {
    const first = fnDecl(SCREEN, name).body.statements[0];
    assert.ok(ts.isIfStatement(first), `${name}：先頭は if`);
    assert.equal(norm(first.expression), 'aiBlocked', name);
    assert.ok(ts.isReturnStatement(first.thenStatement) && first.thenStatement.expression == null, `${name}：値なしの return`);
    assert.equal(first.elseStatement, undefined, name);
  }
});

test('画面：aiBlocked・wire・direction・partner の式は設計どおり（宣言は1つずつ）', () => {
  for (const name of ['wire', 'direction', 'partner', 'aiBlocked', 'self', 'uiPartner', 'partnerChoices']) assert.equal(declarationCount(SCREEN, name), 1, name);
  assert.equal(norm(variableInitializer(SCREEN, 'wire')), 'toAiWire(self, uiPartner, way)');
  assert.equal(norm(variableInitializer(SCREEN, 'direction')), "wire?.direction ?? 'from_ja'");
  assert.equal(norm(variableInitializer(SCREEN, 'partner')), "wire?.partnerLang ?? 'en'");
  assert.equal(norm(variableInitializer(SCREEN, 'aiBlocked')), 'wire == null');
  assert.equal(norm(variableInitializer(SCREEN, 'self')), 'aiSelfLanguage(useAppLanguage())');
  assert.equal(norm(variableInitializer(SCREEN, 'uiPartner')), 'effectiveAiPartner(self, chosenPartner)');
  assert.equal(norm(variableInitializer(SCREEN, 'partnerChoices')), 'aiPartnerChoices(self, AI_RELAY_CAPS_NOW)');
});

test('画面：送る形（要求・冪等キーの元・音声の引数）は今のまま。direction・partner は state でなく導いた値', () => {
  const translate = fnDecl(SCREEN, 'translate');
  const req = findAll(translate, (n) => ts.isVariableDeclaration(n) && n.name.getText() === 'req');
  assert.equal(req.length, 1);
  assert.equal(norm(req[0].initializer), '{ text, direction, partnerLang: partner, ...(requestPair ? { pair: requestPair } : {}) }');
  assert.equal(norm(variableInitializer(translate, 'body')), 'aiIdempotencyBody({ text, direction, partnerLang: partner, pair: requestPair })');
  const sessionCall = callsOf(SCREEN, 'useVoiceSession');
  assert.equal(sessionCall.length, 1);
  const props = sessionCall[0].arguments[0].properties.map((p) => p.name?.getText() ?? p.getText());
  assert.deepEqual(props.slice(0, 4), ['gateway', 'direction', 'partnerLang', 'voiceRegion']);
  // direction・partner を useState の戻りとして宣言していない
  assert.equal(findAll(SCREEN, (n) => ts.isArrayBindingPattern(n) && n.elements.some((e) => ['direction', 'partner'].includes(e.name?.getText()))).length, 0);
  assert.equal(findAll(SCREEN, (n) => ts.isIdentifier(n) && ['setDirection', 'setPartner', 'AI_PARTNER_LANGS'].includes(n.text)).length, 0, '古い state・固定の一覧を使わない');
});

test('画面：送信のボタンと音声の開始のボタンを aiBlocked で押せなくし、案内を出す', () => {
  const buttons = jsxElements(SCREEN, 'PrimaryButton');
  const send = buttons.filter((b) => b.attrs.get('title') === "t('aiTranslate.text.translate')");
  const start = buttons.filter((b) => b.attrs.get('title') === "t('aiTranslate.voice.start')");
  assert.equal(send.length, 1);
  assert.equal(start.length, 1);
  assert.equal(send[0].attrs.get('disabled'), '!usable || !textOffered || busy || n === 0 || aiBlocked');
  assert.equal(start[0].attrs.get('disabled'), '!usable || !offered || !voiceReady || aiBlocked');
  const notices = findAll(SCREEN, (n) => ts.isJsxExpression(n) && norm(n).startsWith('{aiBlocked &&') && norm(n).includes("t('aiTranslate.selfUnsupported')"));
  assert.equal(notices.length, 1);
  assert.match(norm(notices[0]), /^\{aiBlocked && <Notice>\{t\('aiTranslate\.selfUnsupported'\)\}<\/Notice>\}$/);
});

test('画面：向きのチップ。自分が ja の時は今のキー（fromJa・toJa）、それ以外は aiTranslate.result.pair に言語の名前', () => {
  const text = SCREEN.text;
  assert.equal(findAll(SCREEN, (n) => ts.isStringLiteral(n) && n.text === 'aiTranslate.direction.fromJa').length, 1);
  assert.equal(findAll(SCREEN, (n) => ts.isStringLiteral(n) && n.text === 'aiTranslate.direction.toJa').length, 1);
  assert.match(text, /\{self === 'ja' \? \(\s*<>\s*<Chip label=\{t\('aiTranslate\.direction\.fromJa'\)\} selected=\{way === 'self_to_partner'\}/);
  assert.match(text, /<Chip label=\{t\('aiTranslate\.direction\.toJa'\)\} selected=\{way === 'partner_to_self'\}/);
  assert.match(text, /t\('aiTranslate\.result\.pair', \{ source: getLanguageDisplayName\(pair\.source, t\), target: getLanguageDisplayName\(pair\.target, t\) \}\)/);
  assert.match(text, /partnerChoices\.map\(\(l\) => <Chip key=\{l\} label=\{getLanguageDisplayName\(l, t\)\} selected=\{uiPartner === l\}/);
  // 表示言語を切り替えても選択が残らないよう、描く値は effectiveAiPartner で決める
  assert.equal(callsOf(SCREEN, 'effectiveAiPartner').length, 1);
});

test('画面：自分の言語は表示言語（useAppLanguage）から。中継の入口の呼び方（gateway.translateText・session.start）は2か所だけ', () => {
  assert.equal(callsOf(SCREEN, 'useAppLanguage').length, 1);
  const relayCalls = findAll(SCREEN, (n) => ts.isCallExpression(n) && /^(gateway\.(translateText|openVoice)|session\.start)$/.test(n.expression.getText()));
  assert.deepEqual(relayCalls.map((n) => n.expression.getText()).sort(), ['gateway.translateText', 'session.start']);
  const inside = (call, fn) => call.pos >= fn.pos && call.end <= fn.end;
  const t1 = relayCalls.find((c) => c.expression.getText() === 'gateway.translateText');
  const t2 = relayCalls.find((c) => c.expression.getText() === 'session.start');
  assert.ok(inside(t1, fnDecl(SCREEN, 'translate')), 'translateText は translate の中だけ');
  assert.ok(inside(t2, fnDecl(SCREEN, 'startVoice')), 'session.start は startVoice の中だけ');
});

// ─── ③実行：画面の関数の本体と描く時の式を取り出して動かす ───────────────────────────────

/** 構文木の断片を JS にして、名前の解決を `scope` の表だけにして評価する（知らない名前・グローバルは例外にする＝依存が増えたら気づく） */
function compile(source, scope) {
  const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, alwaysStrict: false, noImplicitUseStrict: true } }).outputText;
  const proxy = new Proxy(scope, {
    has: (_o, key) => typeof key === 'string',
    get: (o, key) => {
      if (key === Symbol.unscopables) return undefined;
      if (key in o) return o[key];
      if (key in globalThis) return globalThis[key];
      throw new ReferenceError(`画面の関数が、この試験の表に無い名前を使っている: ${String(key)}`);
    },
  });
  return new Function('scope', `with (scope) { return (${js.trim().replace(/;$/, '')}); }`)(proxy);
}

const statementOf = (name) => {
  const decl = findAll(SCREEN, (n) => ts.isVariableDeclaration(n) && n.name.getText() === name);
  assert.equal(decl.length, 1, name);
  return decl[0].parent.parent; // VariableDeclarationList → VariableStatement
};

/** 描く時の式（画面と同じ文）を実行して、その表示言語・選択での値を得る */
function derive(display, chosenPartner, way, caps = L.AI_RELAY_CAPS_NOW) {
  const names = ['self', 'uiPartner', 'partnerChoices', 'wire', 'direction', 'partner', 'aiBlocked', 'requestPair'];
  const body = names.map((n) => statementOf(n).getText()).join('\n');
  const run = compile(`function derive() { ${body}\n return { ${names.join(', ')} }; }`, {
    useAppLanguage: () => display,
    aiSelfLanguage: L.aiSelfLanguage,
    // 画面は caps を渡さず core の既定値（AI_RELAY_CAPS_NOW）を使う。この試験は caps を差し替えるので同じ既定を明示して包む
    effectiveAiPartner: (self, chosen) => L.effectiveAiPartner(self, chosen, caps),
    aiPartnerChoices: L.aiPartnerChoices,
    toAiWire: (self, partner, way) => L.toAiWire(self, partner, way, caps),
    aiRequestPair: L.aiRequestPair,
    AI_RELAY_CAPS_NOW: caps,
    chosenPartner,
    way,
  });
  return run();
}

/** 送信の関数（画面の本体そのもの）を、偽の中継の入口で実行する */
async function runTranslate(state, { transform = (s) => s } = {}) {
  const fn = fnDecl(SCREEN, 'translate');
  const relay = { translateText: 0, requests: [] };
  const alerts = [];
  const errors = [];
  const keyRef = { current: null };
  const compiled = compile(transform(fn.getText()), {
    ...state,
    text: state.text ?? 'hello',
    requestPair: state.pair ?? null,
    aiIdempotencyBody: L.aiIdempotencyBody,
    consent: true,
    t: (k) => k,
    validateTextRequest: () => [],
    Alert: { alert: (...a) => alerts.push(a) },
    setError: (e) => errors.push(e),
    inFlightRef: { current: false },
    keyRef,
    newLocalId: () => 'key-1',
    stopSpeech: () => {},
    setBusy: () => {},
    setResult: () => {},
    setQuota: () => {},
    mergeQuota: (q) => q,
    keepIdempotencyKey: () => true,
    shouldRetryText: () => false,
    shouldRecheckService: () => false,
    refreshQuota: () => {},
    textRetryDelayMs: () => 0,
    gateway: {
      kind: 'real',
      translateText: async (req, key) => {
        relay.translateText += 1;
        relay.requests.push({ req, key });
        return { ok: true, translation: 'x' };
      },
    },
  });
  await compiled();
  return { relay, alerts, errors, keyRef };
}

/** 音声の開始の関数（画面の本体そのもの）を、偽の音声の入口で実行する */
function runStartVoice(state, { transform = (s) => s } = {}) {
  const fn = fnDecl(SCREEN, 'startVoice');
  const relay = { start: 0 };
  const errors = [];
  const startedSelfRef = state.startedSelfRef ?? { current: null };
  const compiled = compile(transform(fn.getText()), {
    self: 'ja',
    ...state,
    startedSelfRef,
    consent: true,
    setError: (e) => errors.push(e),
    stopSpeech: () => {},
    session: { start: () => { relay.start += 1; return Promise.resolve(); } },
  });
  compiled();
  return { relay, errors, startedSelfRef };
}

/** 手書きの答え：その表示言語・選択での「使う相手」 */
function expectedPartner(display, chosen) {
  if (display === 'ja') return TEN.includes(chosen) ? chosen : 'en';
  return 'ja';
}

test('実行：13の表示言語 × 相手の候補 × 向き2 の全部で、描く式の値が手書きの答えと一致し、blocked は pt・id の時だけ', (t) => {
  let blocked = 0;
  let open = 0;
  for (const display of DISPLAY) {
    for (const chosen of PARTNER_PROBES) {
      for (const way of L.AI_WAYS) {
        const s = derive(display, chosen, way);
        const label = `${display}/${chosen}/${way}`;
        assert.equal(s.self, display, label);
        assert.equal(s.uiPartner, expectedPartner(display, chosen), label);
        const wire = expectedWire(display, s.uiPartner, way);
        assert.deepEqual(legacy(s.wire), wire, label);
        assert.equal(s.requestPair, null, `${label}：今の Build は組を付けない`);
        assert.equal(s.aiBlocked, wire == null, label);
        assert.equal(s.aiBlocked, display === 'pt' || display === 'id', `${label}：止まるのは pt・id だけ（GX-10 の前）`);
        // wire が null の時は既定の値で描く（落とさない）
        assert.equal(s.direction, wire?.direction ?? 'from_ja', label);
        assert.equal(s.partner, wire?.partnerLang ?? 'en', label);
        if (s.aiBlocked) blocked += 1;
        else open += 1;
      }
    }
  }
  t.diagnostic(`描く式：止まる ${blocked} 通り・止まらない ${open} 通り`);
  assert.equal(blocked, 2 * PARTNER_PROBES.length * 2);
  assert.equal(open, 11 * PARTNER_PROBES.length * 2);
});

test('実行：wire が null の組（13 × 相手 × 向き）で、送信の関数も音声の開始の関数も中継の入口を 0 回しか呼ばない。null でない組は 1 回呼ぶ', async (t) => {
  let zero = 0;
  let one = 0;
  for (const display of DISPLAY) {
    for (const chosen of PARTNER_PROBES) {
      for (const way of L.AI_WAYS) {
        const s = derive(display, chosen, way);
        const label = `${display}/${chosen}/${way}`;
        const state = { aiBlocked: s.aiBlocked, direction: s.direction, partner: s.partner, pair: s.requestPair };
        const sent = await runTranslate(state);
        const started = runStartVoice(state);
        if (s.aiBlocked) {
          assert.equal(sent.relay.translateText, 0, `${label}：送信の関数は中継を呼ばない`);
          assert.equal(started.relay.start, 0, `${label}：音声の開始の関数は音声の入口を呼ばない`);
          assert.deepEqual(sent.errors, [], label);
          assert.deepEqual(sent.alerts, [], label);
          zero += 1;
        } else {
          assert.equal(sent.relay.translateText, 1, `${label}：対照＝止まらない組は1回送る`);
          assert.deepEqual(sent.relay.requests[0].req, { text: 'hello', direction: s.wire.direction, partnerLang: s.wire.partnerLang }, label);
          assert.equal(started.relay.start, 1, `${label}：対照＝止まらない組は音声を始める`);
          one += 1;
        }
      }
    }
  }
  t.diagnostic(`中継の入口の呼び出し：止まる ${zero} 通りは 0 回・止まらない ${one} 通りは 1 回`);
  assert.ok(zero > 0 && one > 0);
});

test('実行：表示 ja の初期状態（自分 → 相手・en）は今と同じ要求と冪等キーの元を送る', async () => {
  const s = derive('ja', L.initialAiPartner('ja'), 'self_to_partner');
  assert.equal(s.aiBlocked, false);
  const sent = await runTranslate({ aiBlocked: s.aiBlocked, direction: s.direction, partner: s.partner });
  assert.deepEqual(sent.relay.requests[0].req, { text: 'hello', direction: 'from_ja', partnerLang: 'en' });
  assert.equal(sent.relay.requests[0].key, 'key-1');
});

test('実行（この試験の仕組みの対照）：早い return を取り除いた関数は、止まる組でも中継を呼ぶ＝上の 0 回は本当に return が止めている', async () => {
  const state = { aiBlocked: true, direction: 'from_ja', partner: 'en' };
  const strip = (s) => s.replace('if (aiBlocked) return;', '');
  assert.notEqual(strip(fnDecl(SCREEN, 'translate').getText()), fnDecl(SCREEN, 'translate').getText(), '取り除く文が本体にある');
  assert.notEqual(strip(fnDecl(SCREEN, 'startVoice').getText()), fnDecl(SCREEN, 'startVoice').getText());
  assert.equal((await runTranslate(state, { transform: strip })).relay.translateText, 1);
  assert.equal(runStartVoice(state, { transform: strip }).relay.start, 1);
});

// ─── ④辞書 ──────────────────────────────────────────────────────────────────────────────

test('辞書：aiTranslate.selfUnsupported が13言語にあり、ja は設計の文・他は ja のままでなく・補間なし・事業者の名前なし', () => {
  const KEY = 'aiTranslate.selfUnsupported';
  const langs = Object.keys(DICTIONARIES);
  assert.equal(langs.length, 13);
  const ja = DICTIONARIES.ja[KEY];
  assert.equal(ja, 'この表示の言語には、AI翻訳がまだ対応していません。通常の翻訳（端末内・無料）をお使いください。');
  for (const lang of langs) {
    const v = DICTIONARIES[lang][KEY];
    assert.equal(typeof v, 'string', lang);
    assert.ok(v.length > 20, lang);
    assert.ok(!/\{\w+\}/.test(v), `${lang}：補間なし`);
    assert.ok(!/Anthropic|Claude/i.test(v), lang);
    if (lang !== 'ja') assert.notEqual(v, ja, `${lang}：ja のまま残さない`);
  }
  assert.equal(new Set(langs.map((l) => DICTIONARIES[l][KEY])).size, 13, '13言語とも別の文');
  // 画面が使う他のキーも13言語にある（向きのチップ・結果の見出し）
  for (const key of ['aiTranslate.result.pair', 'aiTranslate.direction.fromJa', 'aiTranslate.direction.toJa']) {
    for (const lang of langs) assert.equal(typeof DICTIONARIES[lang][key], 'string', `${lang} ${key}`);
  }
});

test('辞書：自分が ja 以外の向きのチップ（aiTranslate.result.pair に言語の名前）が、13言語の表示で「自分 → 相手」の形になる', async () => {
  const { createTranslator } = await import('../../i18n/i18n-core.ts');
  const { getLanguageDisplayName } = await import('../../config/translation-language-names.ts');
  for (const display of DISPLAY.filter((d) => ELEVEN.includes(d) && d !== 'ja')) {
    const t = createTranslator(DICTIONARIES, display);
    for (const way of L.AI_WAYS) {
      const pair = L.aiWayPair(display, 'ja', way);
      const label = t('aiTranslate.result.pair', { source: getLanguageDisplayName(pair.source, t), target: getLanguageDisplayName(pair.target, t) });
      assert.ok(label.includes(getLanguageDisplayName(display, t)), `${display}：自分の言語の名前が入る`);
      assert.ok(label.includes(getLanguageDisplayName('ja', t)), `${display}：日本語の名前が入る`);
      assert.ok(!/\{\w+\}/.test(label), `${display}：差し込み忘れなし`);
    }
  }
});

// ─── ⑤今の利用者・他の画面 ─────────────────────────────────────────────────────────────────

test('今の利用者：画面は Pro+ の入口（SHOW_PRO_PLUS）の後ろ。翻訳タブ・カメラ・写真翻訳は ai-language-core を使わない', () => {
  const importers = ['../../app/(tabs)/translation.tsx', '../../app/(tabs)/index.tsx', '../../hooks/use-photo-translation.ts', '../../components/live-text/LiveTranslationCamera.tsx', '../../components/live-text/SmartCameraLayer.tsx']
    .map((rel) => readFileSync(new URL(rel, import.meta.url), 'utf8'))
    .filter((s) => s.includes('ai-language-core'));
  assert.equal(importers.length, 0);
  const users = findAll(SCREEN, (n) => ts.isImportDeclaration(n) && n.moduleSpecifier.getText().includes('ai-language-core'));
  assert.equal(users.length, 1);
});

// ─── U7b：音声の会話の最中に表示言語が変わった時（検品の指摘）・チップの動き ────────────────────────────────

const PHASES = ['idle', 'connecting', 'active', 'draining', 'reconnecting', 'closed', 'error'];
const RUNNING = ['connecting', 'active', 'reconnecting'];

test('shouldStopVoiceOnLanguageChange：全組（状態7 × 始めた時の自分13＋null × 今の自分13 × aiBlocked 2）で、止めるのは「動いていて、blocked か自分の言語が変わった」時だけ', (t) => {
  let total = 0;
  let stops = 0;
  let sameLanguage = 0;
  for (const phase of PHASES) {
    for (const startedSelf of [...DISPLAY, null]) {
      for (const self of DISPLAY) {
        for (const blocked of [false, true]) {
          const got = L.shouldStopVoiceOnLanguageChange({ phase, startedSelf, self, blocked });
          const want = RUNNING.includes(phase) && (blocked || (startedSelf !== null && startedSelf !== self));
          assert.equal(got, want, `${phase}/${startedSelf}/${self}/${blocked}`);
          total += 1;
          if (got) stops += 1;
          // 自分の言語が変わらない組：blocked でない限り、どの状態でも絶対に止めない
          if (startedSelf === self && !blocked) {
            assert.equal(got, false, `変わらないのに止める: ${phase}/${self}`);
            sameLanguage += 1;
          }
        }
      }
    }
  }
  assert.equal(total, 7 * 14 * 13 * 2);
  assert.equal(sameLanguage, 7 * 13);
  t.diagnostic(`止める判定：${total} 通り・止める ${stops} 通り・自分の言語が変わらない（blocked でない）${sameLanguage} 通りは 0 回`);
});

test('shouldStopVoiceOnLanguageChange：設計の場面（ja→en・en→pt・チップだけ・動いていない・同じ値）', () => {
  const f = (o) => L.shouldStopVoiceOnLanguageChange({ phase: 'active', startedSelf: 'ja', self: 'ja', blocked: false, ...o });
  assert.equal(f({}), false, '同じ値');
  assert.equal(f({ self: 'en' }), true, 'ja → en');
  assert.equal(f({ startedSelf: 'en', self: 'pt', blocked: true }), true, 'en → pt');
  assert.equal(f({ phase: 'reconnecting', self: 'en' }), true, '再接続の途中でも');
  assert.equal(f({ phase: 'connecting', self: 'en' }), true, 'つないでいる途中でも');
  for (const phase of ['idle', 'draining', 'closed', 'error']) assert.equal(f({ phase, self: 'en', blocked: true }), false, `${phase}：動いていない`);
  assert.equal(f({ startedSelf: null, self: 'en' }), false, '始めていない（記録が無い）');
});

// 画面の effect を構文木から取り出し、React と同じ「依存の値が変わった時だけ走る」で動かす
function voiceStopEffect() {
  const effects = findAll(SCREEN, (n) => ts.isCallExpression(n) && n.expression.getText() === 'useEffect' && n.arguments[0].getText().includes('shouldStopVoiceOnLanguageChange'));
  assert.equal(effects.length, 1, '会話を止める effect は1つ');
  return effects[0];
}

function effectHarness(initial) {
  const call = voiceStopEffect();
  const state = { voice: { phase: 'idle' }, self: 'ja', aiBlocked: false, startedSelfRef: { current: null }, ...initial };
  const counts = { stop: 0, relayOpen: 0, relayTranslate: 0, effectRuns: 0 };
  const stopVoice = () => { counts.stop += 1; }; // React の useCallback と同じく、描画をまたいで同じ関数
  const scope = () => ({
    get voice() { return state.voice; }, get self() { return state.self; }, get aiBlocked() { return state.aiBlocked; },
    startedSelfRef: state.startedSelfRef,
    stopVoice,
    shouldStopVoiceOnLanguageChange: L.shouldStopVoiceOnLanguageChange,
  });
  let prevDeps = null;
  const render = (patch = {}) => {
    Object.assign(state, patch);
    const sc = scope();
    const deps = compile(call.arguments[1].getText(), sc);
    const changed = prevDeps === null || deps.length !== prevDeps.length || deps.some((d, i) => !Object.is(d, prevDeps[i]));
    prevDeps = deps;
    if (changed) {
      counts.effectRuns += 1;
      compile(call.arguments[0].getText(), sc)();
    }
  };
  /** 画面の startVoice（本物の本体）で会話を始める：始めた時の自分の言語が記録され、phase が進む */
  const begin = (phase = 'active') => {
    const started = runStartVoice({ aiBlocked: state.aiBlocked, self: state.self, startedSelfRef: state.startedSelfRef });
    assert.equal(started.relay.start, 1);
    render({ voice: { phase } });
  };
  return { state, counts, render, begin };
}

test('実行：画面の effect（構文木から取り出す）。表示 ja のまま向き・相手を変える → stop 0 回', () => {
  const h = effectHarness({});
  h.render();
  h.begin('active');
  // 向き・相手のチップを変えても（依存に入っていない・値も変わらない）止めない。同じ値での再描画も 0 回
  for (let i = 0; i < 3; i += 1) h.render({ way: 'partner_to_self', partner: 'ko' });
  h.render({ voice: { phase: 'active' } });
  h.render({ voice: { phase: 'reconnecting' } });
  h.render({ voice: { phase: 'active' } });
  assert.equal(h.counts.stop, 0);
  assert.ok(h.counts.effectRuns >= 3, 'effect 自体は走っている（試験の仕組みの確認）');
});

test('実行：画面の effect。ja → en で 1 回・en → pt で 1 回（止めた後の draining・closed では増えない）', () => {
  const a = effectHarness({});
  a.render();
  a.begin('active');
  a.render({ self: 'en' });
  assert.equal(a.counts.stop, 1, 'ja → en');
  a.render({ voice: { phase: 'draining' } });
  a.render({ voice: { phase: 'closed' } });
  a.render({ self: 'ja' });
  assert.equal(a.counts.stop, 1, '止めた後は増えない');

  const b = effectHarness({ self: 'en' });
  b.render();
  b.begin('active');
  b.render({ self: 'pt', aiBlocked: true });
  assert.equal(b.counts.stop, 1, 'en → pt');
  b.render({ voice: { phase: 'draining' } });
  assert.equal(b.counts.stop, 1);
});

test('実行：画面の effect。つないでいる途中・再接続の途中でも ja → en で 1 回。動いていない時（idle・closed・error・draining）に言語が変わっても 0 回', () => {
  for (const phase of ['connecting', 'reconnecting']) {
    const h = effectHarness({});
    h.render();
    h.begin(phase);
    h.render({ self: 'en' });
    assert.equal(h.counts.stop, 1, phase);
  }
  for (const phase of ['idle', 'closed', 'error', 'draining']) {
    const h = effectHarness({});
    h.render();
    h.begin('active'); // 一度始めた記録は残る（前の会話の記録）
    h.render({ voice: { phase } });
    h.render({ self: 'en' });
    h.render({ self: 'pt', aiBlocked: true });
    assert.equal(h.counts.stop, 0, phase);
  }
  // 一度も始めていない
  const never = effectHarness({});
  never.render();
  never.render({ self: 'en' });
  never.render({ self: 'pt', aiBlocked: true });
  assert.equal(never.counts.stop, 0);
});

test('実行：画面の effect。新しい会話は新しい自分の言語を基準にする（en で始めた会話は、en のままなら止めない）', () => {
  const h = effectHarness({});
  h.render();
  h.begin('active');
  h.render({ self: 'en' });
  assert.equal(h.counts.stop, 1);
  h.render({ voice: { phase: 'closed' } });
  h.begin('active'); // en で始め直す
  h.render({ voice: { phase: 'active' } });
  assert.equal(h.state.startedSelfRef.current, 'en');
  assert.equal(h.counts.stop, 1, 'en のまま → 増えない');
});

test('画面（構文木）：effect の依存は voice.phase・self・aiBlocked・stopVoice。startVoice が始めた時の自分の言語を記録する。use-voice-session.ts は変えない', () => {
  const call = voiceStopEffect();
  assert.equal(norm(call.arguments[1]), '[voice.phase, self, aiBlocked, stopVoice]');
  assert.equal(norm(variableInitializer(SCREEN, 'stopVoice')), 'session.stop');
  const statements = fnDecl(SCREEN, 'startVoice').body.statements.map(norm);
  const at = statements.indexOf('startedSelfRef.current = self;');
  assert.ok(at > 0, '記録する文がある');
  assert.equal(statements[at + 1], 'void session.start();', '記録は開始の直前');
  assert.ok(at > statements.indexOf('stopSpeech();'));
  assert.equal(findAll(SCREEN, (n) => ts.isBinaryExpression(n) && norm(n.left) === 'startedSelfRef.current').length, 1, '記録する所は startVoice の1か所だけ');
  assert.equal(norm(callsOf(SCREEN, 'shouldStopVoiceOnLanguageChange')[0].arguments[0]), '{ phase: voice.phase, startedSelf: startedSelfRef.current, self, blocked: aiBlocked }');
  // 向き・相手の変更では止めない：effect の依存に way・uiPartner・direction・partner を入れない
  const depNames = norm(call.arguments[1]);
  for (const n of ['way', 'uiPartner', 'direction', 'partner', 'chosenPartner']) assert.ok(!new RegExp(`[\\[ ,]${n}[,\\]]`).test(depNames), `依存に ${n} を入れない`);
});

// ─── 止めた後に再接続が走らない事：use-voice-session.ts の今の作りと、状態遷移の実行 ─────────────────────────────

const HOOK = parseSource(new URL('../../hooks/use-voice-session.ts', import.meta.url));

test('止めた後（stop）：状態遷移は、再接続の途中なら即 closed・動いていれば draining。その後どの事象でも reconnecting に戻らない（再開トークンがあっても）', () => {
  const EVENTS = [
    { type: 'socket_lost' }, { type: 'timeout' }, { type: 'stop' }, { type: 'playback', playing: false },
    { type: 'server', msg: { type: 'closed', reason: 'client_disconnected' } },
    { type: 'server', msg: { type: 'closed', reason: 'stopped' } },
    { type: 'server', msg: { type: 'draining' } },
    { type: 'server', msg: { type: 'session', session_id: 's', resume_token: 'r' } },
    { type: 'server', msg: { type: 'error', code: 'offline' } },
  ];
  let walked = 0;
  for (const phase of RUNNING) {
    const before = { ...C.VOICE_IDLE, phase, sessionId: 's', resumeToken: 'r', resumeCount: 1 };
    const stopped = C.voiceReducer(before, { type: 'stop' });
    assert.equal(stopped.phase, phase === 'reconnecting' ? 'closed' : 'draining', phase);
    if (phase === 'reconnecting') assert.equal(stopped.resumeToken, null, '再接続の途中で止めると再開トークンを捨てる');
    // 止めた後に、2つまでの事象の全部の並びを流しても reconnecting にならない
    for (const e1 of EVENTS) {
      const s1 = C.voiceReducer(stopped, e1);
      assert.notEqual(s1.phase, 'reconnecting', `${phase}→stop→${e1.type}`);
      for (const e2 of EVENTS) {
        assert.notEqual(C.voiceReducer(s1, e2).phase, 'reconnecting', `${phase}→stop→${e1.type}→${e2.type}`);
        walked += 1;
      }
    }
  }
  assert.ok(walked > 100);
});

test('止めた後：use-voice-session の再接続の timer は wanted が偽なら open しない（実行）。stop は wanted を偽にする（構文木）', () => {
  // 再接続の effect の setTimeout の関数を、そのまま取り出して動かす
  const effects = findAll(HOOK, (n) => ts.isCallExpression(n) && n.expression.getText() === 'useEffect' && n.getText().includes('resumeDelayMs'));
  assert.equal(effects.length, 1);
  const timeoutCalls = findAll(effects[0], (n) => ts.isCallExpression(n) && n.expression.getText() === 'setTimeout');
  assert.equal(timeoutCalls.length, 1);
  const run = (phase, wanted) => {
    let opens = 0;
    const fn = compile(timeoutCalls[0].arguments[0].getText(), {
      stateRef: { current: { phase, sessionId: 's', resumeToken: 'r', resumeCount: 1 } },
      wanted: { current: wanted },
      open: () => { opens += 1; return Promise.resolve(); },
    });
    fn();
    return opens;
  };
  assert.equal(run('reconnecting', true), 1, '対照：会話を続けたい間は open する（この試験の仕組みの確認）');
  assert.equal(run('reconnecting', false), 0, 'stop の後（wanted が偽）は open しない');
  for (const phase of ['closed', 'draining', 'error', 'idle']) assert.equal(run(phase, true), 0, `${phase} では open しない`);
  // stop は wanted を偽にしてから状態を進める
  const stop = findAll(HOOK, (n) => ts.isVariableDeclaration(n) && n.name.getText() === 'stop')[0];
  const body = findAll(stop.initializer, ts.isBlock)[0].statements.map(norm);
  assert.equal(body[0], 'wanted.current = false;');
  assert.equal(body[1], "dispatch({ type: 'stop' });");
  // 開く途中（open の await の後）に wanted が偽なら、その接続は使わず閉じる
  assert.ok(norm(HOOK).includes('if (!wanted.current) { c.close(); dispatch({ type: \'socket_lost\' }); return; }'));
});

// ─── 向きのチップ（検品の変異 S14）：押した時の動きと、会話中は押せない今の動き ───────────────────────────────

const chipsOfScreen = () => jsxElements(SCREEN, 'Chip');
const labelKey = (c) => c.attrs.get('label');

function pressChip(chip, { voiceActive, w }) {
  const calls = [];
  const fn = compile(chip.attrs.get('onPress'), {
    voiceActive,
    stopSpeech: () => calls.push(['stopSpeech']),
    setWay: (v) => calls.push(['setWay', v]),
    setUiPartner: (v) => calls.push(['setUiPartner', v]),
    w,
    l: w,
  });
  fn();
  return calls;
}

test('チップ：表示 ja の「日本語 → 相手」は self_to_partner（from_ja）・「相手 → 日本語」は partner_to_self（to_ja）。選択の表示も同じ向き', () => {
  const chips = chipsOfScreen();
  const from = chips.find((c) => labelKey(c) === "t('aiTranslate.direction.fromJa')");
  const to = chips.find((c) => labelKey(c) === "t('aiTranslate.direction.toJa')");
  assert.ok(from && to);
  assert.deepEqual(pressChip(from, { voiceActive: false }), [['stopSpeech'], ['setWay', 'self_to_partner']]);
  assert.deepEqual(pressChip(to, { voiceActive: false }), [['stopSpeech'], ['setWay', 'partner_to_self']]);
  // 押した向きが、表示 ja で送る direction になる（今の画面：日本語 → 相手＝from_ja）
  assert.equal(L.toAiWire('ja', 'en', 'self_to_partner').direction, 'from_ja');
  assert.equal(L.toAiWire('ja', 'en', 'partner_to_self').direction, 'to_ja');
  // 選択の表示：way がそのチップの向きの時だけ selected
  const sel = (c, way) => compile(c.attrs.get('selected'), { way });
  assert.equal(sel(from, 'self_to_partner'), true);
  assert.equal(sel(from, 'partner_to_self'), false);
  assert.equal(sel(to, 'partner_to_self'), true);
  assert.equal(sel(to, 'self_to_partner'), false);
});

test('チップ：会話の最中（つないでいる途中・動いている・再接続の途中・終了中）は、どのチップも押しても何も起きない。止まっている時は押せる（ed7a500 の動きのまま）', () => {
  const chips = chipsOfScreen();
  assert.equal(chips.length, 4, '向き2（ja）・向き（ja 以外・map）・相手');
  for (const chip of chips) {
    assert.deepEqual(pressChip(chip, { voiceActive: true, w: 'self_to_partner' }), [], '会話中は何も起きない');
    const idle = pressChip(chip, { voiceActive: false, w: 'self_to_partner' });
    assert.ok(idle.length === 2 && idle[0][0] === 'stopSpeech', '止まっている時は押せる');
  }
  // 会話中の判定は4つの状態（終了中を含む）
  assert.equal(norm(variableInitializer(SCREEN, 'voiceActive')), "voice.phase === 'active' || voice.phase === 'connecting' || voice.phase === 'reconnecting' || voice.phase === 'draining'");
  // 向き・相手の変更が会話に及ばない根拠：chip 以外に setWay・setUiPartner を呼ぶ所が無い
  const setters = findAll(SCREEN, (n) => ts.isCallExpression(n) && ['setWay', 'setUiPartner'].includes(n.expression.getText()));
  assert.equal(setters.length, 4, 'setWay ×3（ja のチップ2・ja 以外のチップ1）・setUiPartner ×1（相手のチップ）');
});

// ─── U9：AI 翻訳の任意の組・pt・id（アプリの側）。定数の後ろ：今の Build（'ja_pairs'）は 38248db と同じ ──────────────────────────────

register('./gateway-client-test-hook.mjs', import.meta.url);
globalThis.__DEV__ = false;
const B = await import('./ai-language-before-38248db.fixture.mjs');
const { getAiGateway } = await import('./ai-gateway-client.ts');
const { createMockGateway } = await import('./ai-gateway-mock.ts');
const V = await import('./voice-protocol-core.ts');
const BASE = 'https://relay.test';
const HOOK_OPEN_ARG = (() => {
  const calls = findAll(HOOK, (n) => ts.isCallExpression(n) && n.expression.getText() === 'gateway.openVoice');
  assert.equal(calls.length, 1, 'openVoice の呼び出しは1つ');
  return calls[0].arguments[0].getText();
})();

/** 本物の http の口に、偽の fetch・偽の WebSocket を差して、送る物（本文・ヘッダー・URL）を記録する */
function recordedGateway() {
  const log = { fetches: [], sockets: [] };
  globalThis.fetch = async (url, init) => {
    log.fetches.push({ url: String(url), method: init?.method, headers: init?.headers, body: init?.body });
    return { status: 200, json: async () => ({ translation: 'ok', quota: { text_remaining: 1, text_limit: 2, voice_remaining_ms: 3, voice_limit_ms: 4, period_end: '2026-12-31T00:00:00.000Z', trial: false } }) };
  };
  globalThis.WebSocket = class FakeWebSocket {
    static OPEN = 1;
    constructor(url, protocols, options) {
      log.sockets.push({ url, protocols, options });
      this.readyState = 0;
    }
    close() {}
    send() {}
  };
  return { gw: getAiGateway(), log };
}

/** 画面の openVoice の引数（フックの文をそのまま実行）で、音声の接続の URL を得る */
async function voiceUrlVia(gw, log, { direction, partnerLang, target }) {
  const before = log.sockets.length;
  const opts = compile(`(${HOOK_OPEN_ARG})`, { direction, partnerLang, target, resume: null, aiGuardAnyPair: L.aiGuardAnyPair });
  const c = await gw.openVoice(opts, { onMessage() {}, onSocketLost() {} });
  assert.ok(!('error' in c), '接続の組み立てまで進む');
  assert.equal(log.sockets.length, before + 1);
  c.close();
  return { url: log.sockets[before].url, opts };
}

/** 画面が音声（useVoiceSession）へ渡す `target` の式を、その表示言語・選択で実行して得る（U9b：日本語を含む組は undefined＝旧形式） */
function screenVoiceTarget(s, caps = L.AI_RELAY_CAPS_NOW) {
  const call = findAll(SCREEN, (n) => ts.isCallExpression(n) && n.expression.getText() === 'useVoiceSession')[0];
  const prop = call.arguments[0].properties.find((x) => x.name.getText() === 'target');
  return compile(prop.initializer.getText(), { wire: s.wire, aiVoiceTarget: L.aiVoiceTarget, AI_RELAY_CAPS_NOW: caps });
}

const PARTNER_JUNK = ['', 'xx', 'zh', 'EN', 'En', 'ZH-HANS', '__proto__', 'constructor', 'toString', ' en', 'en ', ['en'], null, undefined, 3, {}];

test('U9 定数：AiRelayCaps は \'ja_pairs\' の定数だけ（\'any_pair\' に替える時は Human の決めと一緒に、この試験・突き合わせの試験を見直す）', () => {
  // ▼ \'any_pair\' に替えるのは、中継の deploy と訳の質の確認の後に Human が決める別の単位。今の Build は \'ja_pairs\'
  assert.equal(L.AI_RELAY_CAPS_NOW, 'ja_pairs');
  const core = parseSource(new URL('./ai-language-core.ts', import.meta.url));
  const decls = findAll(core, (n) => ts.isVariableDeclaration(n) && n.name.getText() === 'AI_RELAY_CAPS_NOW');
  assert.equal(decls.length, 1);
  assert.equal(norm(decls[0].initializer), "'ja_pairs'");
  assert.ok(findAll(core, ts.isVariableStatement).find((n) => n.getText().includes('AI_RELAY_CAPS_NOW')).modifiers.some((m) => m.kind === ts.SyntaxKind.ExportKeyword));
  assert.ok(ts.isVariableDeclarationList(decls[0].parent) && (decls[0].parent.flags & ts.NodeFlags.Const) !== 0, 'const');
});

test('U9 定数：通信・設定・保存から caps を替えられない（静的）。\'any_pair\'・\'ja_pairs\' の文字列を書いてよいのは core だけ', () => {
  const core = readFileSync(new URL('./ai-language-core.ts', import.meta.url), 'utf8');
  // core は通信・設定・保存を import しない（型だけの @/i18n と同じ層の ai-translation-core だけ）
  const imports = findAll(parseSource(new URL('./ai-language-core.ts', import.meta.url)), ts.isImportDeclaration).map((n) => n.moduleSpecifier.getText().slice(1, -1)).sort();
  assert.deepEqual(imports, ['./ai-translation-core', '@/i18n']);
  assert.doesNotMatch(core, /process\.env|AsyncStorage|SecureStore|getItem|expo-constants|feature-flags|ai-gateway|fetch\(/);
  // src の本体（試験以外）で、'any_pair' を値として書いてよいのは core だけ。画面・クライアント・フックは AI_RELAY_CAPS_NOW を読むだけ
  const root = new URL('../../', import.meta.url);
  const hits = [];
  const walkDir = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const u = new URL(e.name + (e.isDirectory() ? '/' : ''), dir);
      if (e.isDirectory()) { if (!['node_modules'].includes(e.name)) walkDir(u); continue; }
      if (!/\.(ts|tsx)$/.test(e.name) || /\.test\./.test(e.name)) continue;
      // 文字列として書いてある所だけ（コメントは数えない）。**この検査は、連結（'any' + '_pair'）・型の変換・テンプレートでの組み立てなどの抜け道を見つけられない**。
      // 守りは別の1枚：client と hook は aiGuardAnyPair を通し、caps が 'any_pair' でない時は組・訳す先を捨てる（下の『守り』の試験が実行して確かめる）
      const lits = findAll(parseSource(u), (n) => (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) && n.text === 'any_pair');
      if (lits.length > 0) hits.push(u.pathname.split('/src/')[1]);
    }
  };
  walkDir(new URL('./', root));
  assert.deepEqual(hits, ['lib/ai/ai-language-core.ts']);
  // 画面は caps を AI_RELAY_CAPS_NOW でしか渡さない（渡さない呼び出しは core の既定値＝AI_RELAY_CAPS_NOW）
  const capsArgOf = (name, index) => findAll(SCREEN, (n) => ts.isCallExpression(n) && n.expression.getText() === name).map((c) => c.arguments[index]?.getText() ?? '(既定)');
  assert.deepEqual(capsArgOf('aiPartnerChoices', 1), ['AI_RELAY_CAPS_NOW']);
  assert.deepEqual(capsArgOf('aiRequestPair', 1), ['AI_RELAY_CAPS_NOW']);
  assert.deepEqual(capsArgOf('effectiveAiPartner', 2), ['(既定)']);
  assert.deepEqual(capsArgOf('toAiWire', 3), ['(既定)']);
  assert.equal(norm(variableInitializer(SCREEN, 'wire')), 'toAiWire(self, uiPartner, way)', 'toAiWire の既定の caps は AI_RELAY_CAPS_NOW');
  // 既定の caps が AI_RELAY_CAPS_NOW である事（core の宣言）
  const wireFn = findAll(parseSource(new URL('./ai-language-core.ts', import.meta.url)), (n) => ts.isFunctionDeclaration(n) && n.name?.text === 'toAiWire')[0];
  assert.equal(norm(wireFn.parameters[3].initializer), 'AI_RELAY_CAPS_NOW');
});

test("U9 'ja_pairs' の突き合わせ①：38248db の写し（fixture）と、13 × 覚えている相手（一覧に無い値・大文字小文字違い・自分と同じを含む）× 向き2 の全部で、選択肢・落とし先・送る形・止まる事が同じ", (t) => {
  const probes = [...DISPLAY, ...ELEVEN, ...PARTNER_JUNK.filter((x) => typeof x === 'string')];
  let n = 0;
  let sends = 0;
  const wirePairs = new Set();
  for (const self of DISPLAY) {
    assert.deepEqual([...L.aiPartnerChoices(self, 'ja_pairs')], [...B.aiPartnerChoices(self)], `choices ${self}`);
    assert.equal(L.initialAiPartner(self), B.initialAiPartner(self), `initial ${self}`);
    for (const chosen of probes) {
      assert.equal(L.effectiveAiPartner(self, chosen), B.effectiveAiPartner(self, chosen), `effective ${self}/${chosen}`);
      for (const way of ['self_to_partner', 'partner_to_self']) {
        const now = L.toAiWire(self, chosen, way);
        assert.deepEqual(legacy(now), B.toAiWire(self, chosen, way), `wire ${self}/${chosen}/${way}`);
        assert.equal(L.aiRequestPair(now, 'ja_pairs'), null, `ja_pairs は組を付けない ${self}/${chosen}/${way}`);
        if (now !== null) {
          sends += 1;
          // 訳す元・先も、変更前の組の決め方と同じ
          assert.deepEqual({ source: now.source, target: now.target }, B.languagePair(B.toAiWire(self, chosen, way)));
          wirePairs.add(`${now.source}>${now.target}`);
        }
        n += 1;
      }
    }
  }
  assert.equal(wirePairs.size, 20, '送れる組（source>target の別）は20通りだけ');
  t.diagnostic(`'ja_pairs' の突き合わせ①：${n} 通り・送れる ${sends} 通り・送る組（source>target の別）${wirePairs.size} 通り`);
});

test("U9 'ja_pairs' の突き合わせ②：画面を実行して作る要求・冪等キーの元・音声の URL・本文が、38248db の式と全組で同じ（13 × 相手 × 向き2。実際の http の口に偽の fetch・偽の WebSocket）", async (t) => {
  const { gw, log } = recordedGateway();
  const probes = [...DISPLAY, 'xx', 'EN', '__proto__'];
  let sent = 0;
  let blocked = 0;
  const bodies = new Set();
  const urls = new Set();
  for (const display of DISPLAY) {
    for (const chosen of probes) {
      for (const way of L.AI_WAYS) {
        const label = `${display}/${chosen}/${way}`;
        const s = derive(display, chosen, way);
        const before = B.toAiWire(display, B.effectiveAiPartner(display, chosen), way);
        assert.equal(s.aiBlocked, before === null, label);
        const state = { aiBlocked: s.aiBlocked, direction: s.direction, partner: s.partner, pair: s.requestPair };
        const calls0 = log.fetches.length;
        // 前後に空白のある本文（' a|b '）でも冪等キーの元・本文は変更前と同じ（trim しない）
        if (!s.aiBlocked) {
          for (const text of [' a|b ', '\tあ\n']) {
            const rr = await runTranslate({ ...state, text });
            assert.equal(rr.keyRef.current.body, B.idempotencyBody(before.direction, before.partnerLang, text), `${label}：空白つき ${JSON.stringify(text)}`);
            assert.equal(rr.relay.requests[0].req.text, text, label);
            const ff = await gw.translateText(rr.relay.requests[0].req, 'idem-w');
            assert.equal(ff.ok, true);
            const body = JSON.parse(log.fetches[log.fetches.length - 1].body);
            assert.equal(body.text, text, `${label}：本文も trim しない`);
          }
        }
        const r = await runTranslate(state);
        if (s.aiBlocked) {
          blocked += 1;
          assert.equal(r.relay.translateText, 0, label);
          assert.equal(log.fetches.length, calls0, label);
          continue;
        }
        sent += 1;
        // 画面が作る要求：変更前と同じ3つの欄だけ（組の欄が無い）
        const req = r.relay.requests[0].req;
        assert.deepEqual(req, { text: 'hello', direction: before.direction, partnerLang: before.partnerLang }, label);
        assert.equal('pair' in req, false, label);
        // 冪等キーの元（同じ入力で同じ文字列）
        assert.equal(r.keyRef.current.body, B.idempotencyBody(before.direction, before.partnerLang, 'hello'), label);
        // 本物の口へ通した本文・ヘッダー
        const res = await gw.translateText(req, 'idem-1');
        assert.equal(res.ok, true, label);
        const f = log.fetches[log.fetches.length - 1];
        const want = B.bodyLanguages(req);
        assert.deepEqual(JSON.parse(f.body), { text: 'hello', source: want.source, target: want.target }, label);
        assert.equal(f.body, JSON.stringify({ text: 'hello', source: want.source, target: want.target }), `${label}：本文のバイトが同じ（欄の順）`);
        assert.equal(f.headers['idempotency-key'], 'idem-1');
        assert.equal(f.url, `${BASE}/v1/text/translate`);
        bodies.add(`${want.source}>${want.target}`);
        // 音声の URL（画面の引数の式をそのまま実行）
        const v = await voiceUrlVia(gw, log, { direction: s.direction, partnerLang: s.partner, target: screenVoiceTarget(s) });
        assert.equal(v.url, B.voiceSocketUrl(BASE, before.direction, before.partnerLang, { allowInsecure: false }), label);
        assert.deepEqual(Object.keys(v.opts), ['direction', 'partnerLang', 'resume'], `${label}：openVoice の引数の欄が今と同じ`);
        const sp = new URL(v.url).searchParams;
        assert.deepEqual([...sp.keys()], ['direction', 'lang'], label);
        urls.add(v.url);
      }
    }
  }
  assert.equal(bodies.size, 20, '送る本文の組は20通りだけ');
  assert.equal(urls.size, 20, '音声の URL は20通りだけ');
  t.diagnostic(`'ja_pairs' の突き合わせ②：送る ${sent} 通り・止まる ${blocked} 通り・本文の組 ${bodies.size}・音声の URL ${urls.size}`);
});

test("U9 'ja_pairs' の突き合わせ③：変更前の languagePair・textRequestIssues・voiceSocketUrl と同じ（旧形式の要求の全部）", () => {
  const dirs = ['from_ja', 'to_ja'];
  const langs = [...DISPLAY, 'xx', 'EN', '', 'zh', 'fr-CA'];
  for (const direction of dirs) {
    for (const partnerLang of langs) {
      const req = { text: 'a', direction, partnerLang };
      assert.deepEqual(C.languagePair(req), B.languagePair(req));
      assert.deepEqual(C.textLanguagesOf(req), B.bodyLanguages(req));
      assert.equal(C.textRequestIssues(req).some((i) => i.key === 'aiTranslation.validate.partner'), B.partnerIssue(partnerLang), `${direction}/${partnerLang}`);
      for (const allowInsecure of [false, true]) {
        for (const base of ['https://gw.example', 'https://gw.example/base/', 'http://localhost:8787', 'not a url']) {
          assert.equal(V.voiceSocketUrl(base, direction, partnerLang, { allowInsecure }), B.voiceSocketUrl(base, direction, partnerLang, { allowInsecure }));
          assert.equal(V.voiceUrlFor(base, { direction, partnerLang }, { allowInsecure }), B.voiceSocketUrl(base, direction, partnerLang, { allowInsecure }), '訳す先が無ければ旧形式');
        }
      }
    }
  }
  // 冪等キーの元の式
  for (const direction of dirs) for (const partner of ['en', 'ko', 'zh-Hans']) for (const text of ['hi', 'あ|い', '']) {
    assert.equal(L.aiIdempotencyBody({ text, direction, partnerLang: partner }), B.idempotencyBody(direction, partner, text));
    assert.equal(L.aiIdempotencyBody({ text, direction, partnerLang: partner, pair: null }), B.idempotencyBody(direction, partner, text));
    assert.equal(L.aiIdempotencyBody({ text, direction, partnerLang: partner, pair: undefined }), B.idempotencyBody(direction, partner, text));
  }
});

// ─── 'any_pair' の表と動き（定数は替えない。画面の式・本物の口に caps の値を差して動かす） ──────────────────────────────

/** 突き合わせた中継の commit（読めなければ『不明』。診断の行に出す） */
function relayCommit() {
  try {
    return execFileSync('git', ['-C', 'C:/Users/envie/tabirate-ai-gateway-claude', 'rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim();
  } catch {
    return '不明';
  }
}

const relayFileUrl = new URL('file:///C:/Users/envie/tabirate-ai-gateway-claude/src/api/languages.mjs');

test("U9 'any_pair'：アプリの一覧（13言語）が中継の languages.mjs の一覧と完全に一致する（中継の repo が無い時は skip）", async (t) => {
  assert.deepEqual([...C.AI_RELAY_LANGUAGES].sort(), [...DISPLAY].sort(), '13の表示言語と同じ集合');
  assert.equal(new Set(C.AI_RELAY_LANGUAGES).size, 13);
  if (!existsSync(relayFileUrl)) {
    t.diagnostic('【確かめていない】中継の repo が無い（' + relayFileUrl.pathname + '）ので、中継の一覧との突き合わせはしていない');
    t.skip('中継の repo（tabirate-ai-gateway）が無い');
    return;
  }
  const R = await import(relayFileUrl.href);
  if (!Array.isArray(R.TEXT_LANGUAGES)) {
    t.diagnostic('【確かめていない】中継の枝が古い（TEXT_LANGUAGES が無い）ので、一覧との突き合わせはしていない');
    t.skip('中継の枝が古い');
    return;
  }
  t.diagnostic('中継の commit：' + relayCommit());
  assert.deepEqual([...C.AI_RELAY_LANGUAGES], [...R.TEXT_LANGUAGES], '並びまで同じ');
  assert.deepEqual([...C.AI_RELAY_LANGUAGES.slice(1)], [...R.TEXT_PARTNER_LANGUAGES]);
  for (const a of [...R.TEXT_LANGUAGES, 'xx', 'zh', 'EN']) {
    assert.equal(C.isAiRelayLanguage(a), R.isTextLanguage(a), a);
    for (const b of [...R.TEXT_LANGUAGES, 'xx']) assert.equal(C.isAiRelayPair({ source: a, target: b }), R.isTextLanguage(a) && R.isTextLanguage(b) && a !== b, `${a}>${b}`);
  }
  t.diagnostic('アプリの13言語＝中継の TEXT_LANGUAGES（並びも同じ）');
});

test("U9 'any_pair' の表：13 × 12 × 向き2＝312 の全部で、source・target が一覧の値・同じでない・どちらかが表示言語（自分→相手なら source が自分）", () => {
  let n = 0;
  for (const self of DISPLAY) {
    const choices = L.aiPartnerChoices(self, 'any_pair');
    assert.equal(choices.length, 12);
    for (const partner of choices) {
      for (const way of L.AI_WAYS) {
        const w = L.toAiWire(self, partner, way, 'any_pair');
        assert.ok(w, `${self}/${partner}/${way}`);
        assert.ok(C.isAiRelayLanguage(w.source) && C.isAiRelayLanguage(w.target), '一覧の値だけ');
        assert.notEqual(w.source, w.target);
        assert.ok(w.source === self || w.target === self, '自分がどちらかに入る');
        assert.ok(w.source === partner || w.target === partner);
        assert.equal(way === 'self_to_partner' ? w.source : w.target, self);
        assert.deepEqual(L.aiRequestPair(w, 'any_pair'), { source: w.source, target: w.target });
        assert.equal(L.aiRequestPair(w, 'ja_pairs'), null);
        // 片方が ja の組は、今の direction・partnerLang の決め方と同じ（音声の旧形式へ戻せる形）
        if (w.source === 'ja') assert.deepEqual(legacy(w), { direction: 'from_ja', partnerLang: w.target });
        else if (w.target === 'ja') assert.deepEqual(legacy(w), { direction: 'to_ja', partnerLang: w.source });
        n += 1;
      }
    }
  }
  assert.equal(n, 13 * 12 * 2);
});

test("U9 'any_pair'：覚えている相手の不正な値（空・配列・__proto__・大文字小文字違い・自分と同じ・null）で、一覧の外へ出ない・投げない・落とし先は ja（自分が ja なら en）", () => {
  for (const self of DISPLAY) {
    for (const chosen of [...PARTNER_JUNK, self]) {
      let e;
      assert.doesNotThrow(() => { e = L.effectiveAiPartner(self, chosen, 'any_pair'); }, `${self}/${String(chosen)}`);
      assert.ok(L.aiPartnerChoices(self, 'any_pair').includes(e), `${self}/${String(chosen)} → ${e}：選択肢の中`);
      assert.notEqual(e, self, '自分と同じにならない');
      assert.equal(e, L.initialAiPartner(self), `${self}/${String(chosen)}：落とし先`);
      for (const way of L.AI_WAYS) {
        let w;
        assert.doesNotThrow(() => { w = L.toAiWire(self, chosen, way, 'any_pair'); });
        assert.equal(w, null, `${self}/${String(chosen)}/${way}：不正な相手では組を作らない`);
      }
    }
    assert.equal(L.toAiWire(self, self, 'self_to_partner', 'any_pair'), null, '同じ言語の組は作れない');
    assert.equal(L.toAiWire(self, 'ja', 'sideways', 'any_pair'), null);
    // 有効な選択は残る
    for (const ok of L.aiPartnerChoices(self, 'any_pair')) assert.equal(L.effectiveAiPartner(self, ok, 'any_pair'), ok);
  }
  assert.equal(L.initialAiPartner('ja'), 'en');
  assert.equal(L.initialAiPartner('pt'), 'ja');
});

test("U9 'any_pair'：冪等キーの元は組と本文で決まる（同じ組・同じ本文は同じ・向きや相手が違えば別）。旧形式と混ざらない", () => {
  const same = (a, b) => L.aiIdempotencyBody(a) === L.aiIdempotencyBody(b);
  const base = { text: 'hi', direction: 'from_ja', partnerLang: 'en', pair: { source: 'en', target: 'fr' } };
  assert.equal(L.aiIdempotencyBody(base), 'en|fr|hi');
  // 前後に空白のある本文も、そのまま（trim しない。ja_pairs の式も同じ）
  assert.equal(L.aiIdempotencyBody({ ...base, text: ' a|b ' }), 'en|fr| a|b ');
  assert.equal(L.aiIdempotencyBody({ text: ' a|b ', direction: 'from_ja', partnerLang: 'en' }), 'from_ja|en| a|b ');
  assert.ok(same(base, { ...base }));
  assert.ok(!same(base, { ...base, pair: { source: 'fr', target: 'en' } }));
  assert.ok(!same(base, { ...base, text: 'ho' }));
  // 組が付いている時は direction・partnerLang を使わない
  assert.ok(same(base, { ...base, direction: 'to_ja', partnerLang: 'ko' }));
  assert.notEqual(L.aiIdempotencyBody({ ...base, pair: null }), L.aiIdempotencyBody(base));
});

test("U9 音声の URL（新形式）：?target= だけ・旧形式の鍵を一緒に送らない・一覧の外は null・https 以外は null", () => {
  const u = (t, base = BASE, flags) => V.voiceSocketUrlForTarget(base, t, flags);
  for (const t of C.AI_RELAY_LANGUAGES) {
    const url = u(t);
    assert.equal(url, `wss://relay.test/v1/voice?target=${encodeURIComponent(t)}`);
    assert.deepEqual([...new URL(url).searchParams.keys()], ['target']);
  }
  assert.equal(u('en', 'https://gw.example/base/'), 'wss://gw.example/base/v1/voice?target=en');
  assert.equal(u('en', 'http://localhost:8787'), null);
  assert.equal(u('en', 'http://localhost:8787', { allowInsecure: true }), 'ws://localhost:8787/v1/voice?target=en');
  assert.equal(u('en', 'not a url'), null);
  for (const bad of ['', 'xx', 'zh', 'EN', 'ZH-HANS', 'zh-hans', '__proto__', 'en ', undefined, null, 3, ['en']]) assert.equal(u(bad), null, String(bad));
  // 旧形式は訳す先が無い時だけ。訳す先があれば新形式（旧形式の direction・lang を足さない）
  assert.equal(V.voiceUrlFor(BASE, { direction: 'from_ja', partnerLang: 'en', target: 'fr' }), 'wss://relay.test/v1/voice?target=fr');
  assert.equal(V.voiceUrlFor(BASE, { direction: 'from_ja', partnerLang: 'en' }), 'wss://relay.test/v1/voice?direction=from_ja&lang=en');
});

test('U9 中継の断り方：unsupported_language・400 unknown・422 translation_rejected の受け（新しい符号を足していない・やり直す案内・再送しない・キーを新しくする）', async () => {
  const known = ['unsupported_language', 'translation_rejected', 'unknown'];
  for (const code of known.filter((c) => c !== 'unknown')) assert.equal(C.normalizeErrorCode(code), code, '語彙に入っている（足していない）');
  assert.equal(C.normalizeErrorCode('something_new'), 'unknown');
  const { gw } = recordedGateway();
  const respond = (status, body) => { globalThis.fetch = async () => ({ status, json: async () => body }); };
  const req = { text: 'a', direction: 'from_ja', partnerLang: 'en' };
  respond(400, { error: 'unsupported_language' });
  assert.equal((await gw.translateText(req, 'k')).code, 'unsupported_language');
  respond(400, { error: 'invalid_request' });
  assert.equal((await gw.translateText(req, 'k')).code, 'unknown', '形の誤り（400）は unknown');
  respond(422, { error: 'translation_rejected', quota: { text_remaining: 5, text_limit: 100 } });
  const rejected = await gw.translateText(req, 'k');
  assert.equal(rejected.code, 'translation_rejected');
  assert.equal(rejected.quota.textRemaining, 5, '回数は中継の値のまま（アプリは減らさない）');
  for (const code of known) {
    assert.equal(C.shouldRetryText(code, 0), false, `${code}：自動の再送をしない`);
    assert.equal(C.keepIdempotencyKey(code), false, `${code}：次は新しいキー`);
  }
  // 422 の案内：やり直し（言い換え・短く）と、通常の翻訳への案内。ja の文
  const ja = DICTIONARIES.ja;
  const d = C.describeAiError('translation_rejected', createTranslator(DICTIONARIES, 'ja'));
  assert.equal(d.recovery, 'use_device_translation');
  assert.match(d.message, /言い換えるか短くして試す/);
  assert.match(ja['aiTranslation.error.unsupportedLanguage'], /この言語の組み合わせはAI翻訳に対応していません/);
  // 13言語に文がある
  for (const lang of Object.keys(DICTIONARIES)) for (const key of ['aiTranslation.error.translationRejected', 'aiTranslation.error.unsupportedLanguage', 'aiTranslation.error.unknown']) assert.equal(typeof DICTIONARIES[lang][key], 'string', `${lang} ${key}`);
});

test('U9 同意・利用枠：pt・id の人にも同意の画面の文が13言語で出る。同意の欄・利用枠の表示の条件は自分の言語に依らない（今のまま）', () => {
  for (const lang of Object.keys(DICTIONARIES)) for (const key of ['aiTranslate.consent.title', 'aiTranslate.consent.body', 'aiTranslate.consent.agree']) {
    assert.equal(typeof DICTIONARIES[lang][key], 'string', `${lang} ${key}`);
    assert.ok(DICTIONARIES[lang][key].length > 3);
  }
  const exprs = findAll(SCREEN, (n) => ts.isJsxExpression(n) && norm(n).startsWith('{consent === false'));
  assert.equal(exprs.length, 1);
  assert.doesNotMatch(norm(exprs[0]), /self|aiBlocked|requestPair|uiPartner/, '同意の欄は自分の言語に依らない');
  const quotaText = findAll(SCREEN, (n) => ts.isJsxExpression(n) && norm(n).includes('formatQuota(quota, t)'));
  assert.equal(quotaText.length, 1);
  assert.doesNotMatch(norm(quotaText[0]), /self|aiBlocked|requestPair/);
  // 'any_pair' では pt・id でも案内（selfUnsupported）は出ない（止まらない）。今の Build では出る
  for (const d of ['pt', 'id']) {
    assert.equal(derive(d, 'ja', 'self_to_partner').aiBlocked, true, `${d}：今の Build では止まる`);
    assert.equal(derive(d, 'ja', 'self_to_partner', 'any_pair').aiBlocked, false, `${d}：'any_pair' では止まらない`);
  }
});

test("U9 U7b は両方の caps で効く：音声の最中に表示言語が変わったら止める（pt → id・ja → pt も。'any_pair' では aiBlocked が偽でも）", () => {
  for (const [from, to] of [['pt', 'id'], ['ja', 'pt'], ['en', 'fr'], ['id', 'ja']]) {
    for (const caps of ['ja_pairs', 'any_pair']) {
      const h = effectHarness({ self: from, aiBlocked: derive(from, 'ja', 'self_to_partner', caps).aiBlocked });
      if (h.state.aiBlocked) continue; // 今の Build の pt・id は会話を始められない（始める所の対照は上の 0 回の試験）
      h.render();
      h.begin('active');
      h.render({ self: to, aiBlocked: derive(to, 'ja', 'self_to_partner', caps).aiBlocked });
      assert.equal(h.counts.stop, 1, `${from}→${to}/${caps}`);
    }
  }
  // 'any_pair' で自分が変わらなければ止めない（pt のまま会話を続けられる）
  const h = effectHarness({ self: 'pt', aiBlocked: false });
  h.render();
  h.begin('active');
  h.render({ voice: { phase: 'active' } });
  h.render({ voice: { phase: 'reconnecting' } });
  h.render({ voice: { phase: 'active' } });
  assert.equal(h.counts.stop, 0);
});

test("U9 模擬の中継：組が付いた要求は新しい組で扱う（一覧の外・同じ言語は unsupported_language・同じキーで本文が違えば unknown）", async () => {
  const gw = createMockGateway();
  const ok = await gw.translateText({ text: 'hi', direction: 'from_ja', partnerLang: 'en', pair: { source: 'en', target: 'fr' } }, 'k1');
  assert.equal(ok.ok, true);
  assert.match(ok.translation, /^［模擬・fr］/);
  assert.equal((await gw.translateText({ text: 'hi', direction: 'from_ja', partnerLang: 'en', pair: { source: 'en', target: 'en' } }, 'k2')).code, 'unsupported_language');
  assert.equal((await gw.translateText({ text: 'hi', direction: 'from_ja', partnerLang: 'en', pair: { source: 'en', target: 'xx' } }, 'k3')).code, 'unsupported_language');
  assert.equal((await gw.translateText({ text: 'hi', direction: 'from_ja', partnerLang: 'en', pair: { source: 'en', target: 'it' } }, 'k1')).code, 'unknown', '同じキーで組が違う本文');
  assert.equal((await gw.translateText({ text: 'hi', direction: 'from_ja', partnerLang: 'en' }, 'k4')).ok, true, '今までの形');
});

test('U9 core の小さな関数：aiRequestPair（null・ja_pairs は null）・aiResultRequest（組が付く時だけ組を持つ）・textRequestIssues・languagePair・speechVoiceCode が組を見る', () => {
  assert.equal(L.aiRequestPair(null, 'any_pair'), null);
  assert.equal(L.aiRequestPair(null, 'ja_pairs'), null);
  assert.deepEqual(L.aiRequestPair(L.toAiWire('pt', 'id', 'self_to_partner', 'any_pair'), 'any_pair'), { source: 'pt', target: 'id' });
  assert.deepEqual(L.aiRequestPair(L.toAiWire('pt', 'id', 'partner_to_self', 'any_pair'), 'any_pair'), { source: 'id', target: 'pt' });
  assert.deepEqual(L.aiResultRequest({ direction: 'to_ja', partner: 'en' }), { direction: 'to_ja', partnerLang: 'en' });
  assert.deepEqual(Object.keys(L.aiResultRequest({ direction: 'to_ja', partner: 'en' })), ['direction', 'partnerLang'], '組が無い時は2つの欄だけ（今と同じ）');
  assert.deepEqual(L.aiResultRequest({ direction: 'from_ja', partner: 'fr', pair: { source: 'en', target: 'fr' } }), { direction: 'from_ja', partnerLang: 'fr', pair: { source: 'en', target: 'fr' } });
  // 検査：組が付いていれば組を検査する（日本語を含まない pt → id は通る・同じ言語・一覧外は通らない）。付いていなければ今までの検査
  const issues = (req) => C.textRequestIssues({ text: 'a', direction: 'from_ja', ...req }).map((i) => i.key);
  assert.deepEqual(issues({ partnerLang: 'id', pair: { source: 'pt', target: 'id' } }), []);
  assert.deepEqual(issues({ partnerLang: 'en', pair: { source: 'en', target: 'en' } }), ['aiTranslation.validate.partner']);
  assert.deepEqual(issues({ partnerLang: 'en', pair: { source: 'en', target: 'xx' } }), ['aiTranslation.validate.partner']);
  assert.deepEqual(issues({ partnerLang: 'id' }), ['aiTranslation.validate.partner'], '組が無ければ今までどおり pt・id は不可');
  assert.deepEqual(issues({ partnerLang: 'en' }), []);
  // languagePair・音声（読み上げ）の言語は組から
  assert.deepEqual(C.languagePair({ direction: 'from_ja', partnerLang: 'ko', pair: { source: 'en', target: 'fr' } }), { source: 'en', target: 'fr' });
  assert.equal(C.speechVoiceCode({ direction: 'from_ja', partnerLang: 'ko', pair: { source: 'en', target: 'fr' } }, false), 'fr');
  const sp = { direction: 'from_ja', partnerLang: 'ko', pair: { source: 'en', target: 'fr' } };
  assert.equal(C.speechForResult('訳', sp, false).language, 'fr', '読み上げの声は訳した先');
  assert.equal(C.speechForResult('訳', sp, true).language, 'en', '模擬は入力の言語');
  // 一覧の判定は完全一致
  for (const bad of ['EN', 'zh', 'ZH-HANS', 'zh-hans', '__proto__', '', ' en']) assert.equal(C.isAiRelayLanguage(bad), false, bad);
  assert.equal(C.isAiRelayPair({ source: 'ja', target: 'ja' }), false);
  assert.equal(C.isAiRelayPair({ source: 'ja' }), false);
  assert.equal(C.isAiRelayPair('ja>en'), false);
  assert.equal(C.isAiRelayPair({ source: 'ja', target: 'en' }), true);
});

test('U9 画面と hook の固定（静的）：音声の target・結果の組・要求の組・読み上げの組は、導いた値だけを使う。hook の open は target を依存に持つ', () => {
  const voiceCall = findAll(SCREEN, (n) => ts.isCallExpression(n) && n.expression.getText() === 'useVoiceSession')[0];
  assert.equal(norm(voiceCall.arguments[0].properties.find((p) => p.name.getText() === 'target')), 'target: aiVoiceTarget(wire, AI_RELAY_CAPS_NOW)');
  const setResults = findAll(SCREEN, (n) => ts.isCallExpression(n) && n.expression.getText() === 'setResult' && n.arguments[0]?.kind === ts.SyntaxKind.ObjectLiteralExpression);
  assert.equal(setResults.length, 1);
  assert.equal(norm(setResults[0].arguments[0]), '{ text: r.translation, source: text.trim(), direction, partner, ...(requestPair ? { pair: requestPair } : {}) }');
  // 結果から要求の形を作るのは aiResultRequest だけ（組を落とさない）。手で direction・partnerLang を組み立てない
  assert.equal(findAll(SCREEN, (n) => ts.isCallExpression(n) && n.expression.getText() === 'aiResultRequest').length, 4);
  assert.ok(!/result\.direction|result\.partner\b/.test(SCREEN.getText().replace(/aiResultRequest\(result\)/g, '')), '結果の direction・partner を直接読まない');
  assert.equal(norm(variableInitializer(SCREEN, 'requestPair')), 'aiRequestPair(wire, AI_RELAY_CAPS_NOW)');
  // hook：open の依存に target
  const open = findAll(HOOK, (n) => ts.isVariableDeclaration(n) && n.name.getText() === 'open')[0];
  assert.equal(norm(open.initializer.arguments[1]), '[gateway, direction, partnerLang, target, closeConn]');
  const openVoice = findAll(open, (n) => ts.isCallExpression(n) && n.expression.getText() === 'gateway.openVoice')[0];
  assert.equal(norm(openVoice.arguments[0]), '{ direction, partnerLang, ...(aiGuardAnyPair(target) !== undefined ? { target } : {}), resume }');
});

// ─── U9b：音声は日本語を含む組だけ旧形式（古い中継でも壊れない）・守りの1枚 ───────────────────────────────────────────

const MIX = (() => {
  const rows = [];
  for (const self of DISPLAY) for (const partner of L.aiPartnerChoices(self, 'any_pair')) for (const way of L.AI_WAYS) rows.push({ self, partner, way, wire: L.toAiWire(self, partner, way, 'any_pair') });
  return rows;
})();

test("U9b aiVoiceTarget：'any_pair' の 13 × 12 × 向き2＝312 通りで、日本語を含む組（48）は undefined＝旧形式・含まない組（264）は訳す先＝新形式。'ja_pairs' と wire なしは常に undefined", (t) => {
  let legacyCount = 0;
  let newCount = 0;
  for (const { self, partner, way, wire } of MIX) {
    const label = `${self}/${partner}/${way}`;
    const hasJa = wire.source === 'ja' || wire.target === 'ja';
    const got = L.aiVoiceTarget(wire, 'any_pair');
    if (hasJa) { assert.equal(got, undefined, label); legacyCount += 1; } else { assert.equal(got, wire.target, label); newCount += 1; }
    assert.equal(L.aiVoiceTarget(wire, 'ja_pairs'), undefined, label);
  }
  assert.equal(L.aiVoiceTarget(null, 'any_pair'), undefined);
  assert.equal(MIX.length, 312);
  assert.equal(legacyCount, 48, '日本語を含む組：自分が ja の 12 × 2 ＋ 相手が ja の 12 × 2');
  assert.equal(newCount, 264);
  t.diagnostic(`'any_pair' の音声：旧形式 ${legacyCount} 通り（ja ⇄ 12言語。pt・id を含む）・新形式 ${newCount} 通り`);
});

/** 古い中継（2fc5fc8 の gateway.mjs:323-325）の音声の入口の写し：direction・lang の旧形式だけを受ける（target は見ない＝無ければ 400） */
function oldRelayReadsVoice(params) {
  const direction = params.get('direction');
  const lang = params.get('lang');
  if (!['from_ja', 'to_ja'].includes(direction) || typeof lang !== 'string' || !/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(lang) || lang === 'ja') return null;
  return { direction, lang, target: direction === 'from_ja' ? lang : 'ja' };
}

test("U9b 音声の URL：'any_pair' の 312 通り＝日本語を含む組は旧形式（direction・lang）だけ・含まない組は新形式（target）だけ。古い中継は日本語を含む組を全部受ける・新しい中継（readVoiceParams）は全部受けて訳す先がアプリの意図と同じ", async (t) => {
  const relayGateway = new URL('file:///C:/Users/envie/tabirate-ai-gateway-claude/src/api/gateway.mjs');
  let R = null;
  if (existsSync(relayGateway)) {
    R = await import(relayGateway.href);
    if (typeof R.readVoiceParams !== 'function') R = null;
  }
  let legacyN = 0;
  let newN = 0;
  let relayChecked = 0;
  let oldRelayAccepted = 0;
  let oldRelayRefused = 0;
  for (const { self, partner, way, wire } of MIX) {
    const label = `${self}/${partner}/${way}`;
    const target = L.aiVoiceTarget(wire, 'any_pair');
    const url = V.voiceUrlFor(BASE, { direction: wire.direction, partnerLang: wire.partnerLang, target });
    const sp = new URL(url).searchParams;
    const hasJa = wire.source === 'ja' || wire.target === 'ja';
    if (hasJa) {
      assert.deepEqual([...sp.keys()], ['direction', 'lang'], `${label}：旧形式だけ`);
      assert.equal(sp.has('target'), false, label);
      const old = oldRelayReadsVoice(sp);
      assert.notEqual(old, null, `${label}：古い中継が受ける`);
      assert.equal(old.target, wire.target, `${label}：古い中継が導く訳す先がアプリの意図と同じ`);
      oldRelayAccepted += 1;
      legacyN += 1;
    } else {
      assert.deepEqual([...sp.keys()], ['target'], `${label}：新形式だけ`);
      assert.equal(sp.get('target'), wire.target, label);
      assert.equal(oldRelayReadsVoice(sp), null, `${label}：古い中継は断る（日本語を含まない組は古い中継では元から話せない）`);
      oldRelayRefused += 1;
      newN += 1;
    }
    if (R) {
      const r = R.readVoiceParams(sp);
      assert.equal(r.ok, true, `${label}：新しい中継が受ける`);
      assert.equal(r.target, wire.target, `${label}：新しい中継が導く訳す先がアプリの意図と同じ`);
      assert.equal(r.direction === null, !hasJa, `${label}：新旧の別`);
      relayChecked += 1;
    }
  }
  assert.equal(legacyN, 48);
  assert.equal(newN, 264);
  assert.equal(oldRelayAccepted, 48);
  assert.equal(oldRelayRefused, 264);
  if (R) t.diagnostic(`新しい中継（${relayCommit()}）の readVoiceParams：${relayChecked} 通りを全部受けた。旧形式 ${legacyN}・新形式 ${newN}。古い中継（2fc5fc8 の写し）は旧形式の ${oldRelayAccepted} 通りを全部受ける`);
  else t.diagnostic('【確かめていない】中継の repo が無い・または readVoiceParams が無いので、新しい中継での受け入れは確かめていない（古い中継の写しとの突き合わせだけ行った）');
});

test("U9b 守り aiGuardAnyPair：'ja_pairs' では組・訳す先を捨てる・'any_pair' では通す。client（本文・音声）と hook を通っても、'ja_pairs' の時に中継へ出る物は今と同じ", async (t) => {
  assert.equal(L.aiGuardAnyPair({ source: 'en', target: 'fr' }, 'ja_pairs'), undefined);
  assert.equal(L.aiGuardAnyPair('fr', 'ja_pairs'), undefined);
  assert.deepEqual(L.aiGuardAnyPair({ source: 'en', target: 'fr' }, 'any_pair'), { source: 'en', target: 'fr' });
  assert.equal(L.aiGuardAnyPair('fr', 'any_pair'), 'fr');
  assert.equal(L.aiGuardAnyPair(undefined, 'any_pair'), undefined);
  assert.equal(L.aiGuardAnyPair('fr'), undefined, '既定の caps は AI_RELAY_CAPS_NOW（今は ja_pairs）');
  const { gw, log } = recordedGateway();
  let n = 0;
  for (const source of C.AI_RELAY_LANGUAGES) for (const target of C.AI_RELAY_LANGUAGES) {
    // 本文：組（一覧の外・同じ言語も含む）を付けて呼んでも、付けない時と同じバイト列
    const pair = { source, target };
    for (const [direction, partnerLang] of [['from_ja', 'en'], ['to_ja', 'ko']]) {
      const plain = { text: ' a|b ', direction, partnerLang };
      await gw.translateText(plain, 'k1');
      const without = log.fetches[log.fetches.length - 1];
      await gw.translateText({ ...plain, pair }, 'k1');
      const withPair = log.fetches[log.fetches.length - 1];
      assert.equal(withPair.body, without.body, `${source}>${target}/${direction}`);
      assert.deepEqual(withPair.headers, without.headers);
      assert.equal(withPair.url, without.url);
      n += 1;
    }
    // 音声：訳す先を付けて接続の引数（hook の式）を通しても、旧形式のまま
    const v = await voiceUrlVia(gw, log, { direction: 'from_ja', partnerLang: 'fr', target });
    assert.equal(v.url, B.voiceSocketUrl(BASE, 'from_ja', 'fr', { allowInsecure: false }), `voice ${target}`);
    assert.deepEqual(Object.keys(v.opts), ['direction', 'partnerLang', 'resume'], 'hook の式も訳す先を載せない');
    // client に直接 target 付きの引数を渡しても同じ（client の守り）
    const before = log.sockets.length;
    const c = await gw.openVoice({ direction: 'to_ja', partnerLang: 'ko', target, resume: null }, { onMessage() {}, onSocketLost() {} });
    c.close();
    assert.equal(log.sockets[before].url, B.voiceSocketUrl(BASE, 'to_ja', 'ko', { allowInsecure: false }));
  }
  for (const bad of [{ source: 'en', target: 'en' }, { source: 'xx', target: 'ja' }, {}, null]) {
    const r = await gw.translateText({ text: 'a', direction: 'from_ja', partnerLang: 'en', pair: bad }, 'k2');
    assert.equal(r.ok, true, '今の Build は不正な組を付けられても今の要求のまま送る（組は捨てる）');
  }
  t.diagnostic(`守り：組を付けた ${n} 通りの本文と、訳す先を付けた ${C.AI_RELAY_LANGUAGES.length} 通りの音声が、付けない時と同じバイト列`);
});
