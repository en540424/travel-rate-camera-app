/**
 * GX-09 U9b：**`AI_RELAY_CAPS_NOW` が `'any_pair'` の Build**（試験の中だけ。実際の定数は `'ja_pairs'` のまま）の通しの確認。
 * 読み込みフックで定数だけ差し替え、画面の式・本物の http の口（偽の fetch・偽の WebSocket）・hook の式を、その定数のまま動かす。
 * ①13 × 12 × 向き2＝312 通りで、本文（source・target）・冪等キーの元・音声の URL（日本語を含む組は旧形式・含まない組は新形式）
 * ②日本語を含む組のテキストの本体は、古い中継（2fc5fc8）の検査を通る形（表で固定）
 * ③一覧の外・同じ言語の組は送る前に止める・中継の断りの受け
 * 通信はしない。標準出力へ直接書かない（`t.diagnostic`）。
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';

import ts from 'typescript';

import { findAll, parseSource } from '../ts-source-helpers.mjs';

register('../proplus/ts-resolve-hook.mjs', import.meta.url);
register('./gateway-client-test-hook.mjs', import.meta.url);
register('./any-pair-build-test-hook.mjs', import.meta.url);
globalThis.__DEV__ = false;
const L = await import('./ai-language-core.ts');
const C = await import('./ai-translation-core.ts');
const { getAiGateway } = await import('./ai-gateway-client.ts');
const { APP_LANGUAGES } = await import('../../i18n/i18n-core.ts');

const DISPLAY = [...APP_LANGUAGES];
const SCREEN = parseSource(new URL('../../app/proplus/ai-translate.tsx', import.meta.url));
const HOOK = parseSource(new URL('../../hooks/use-voice-session.ts', import.meta.url));
const RELAY_ROOT = 'C:/Users/envie/tabirate-ai-gateway-claude';

function relayCommit() {
  try {
    return execFileSync('git', ['-C', RELAY_ROOT, 'rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim();
  } catch {
    return '不明';
  }
}

/** 構文木の断片を JS にして、名前の解決を `scope` の表だけにして評価する（知らない名前は例外） */
function compile(source, scope) {
  const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, alwaysStrict: false, noImplicitUseStrict: true } }).outputText;
  const proxy = new Proxy(scope, {
    has: (_o, key) => typeof key === 'string',
    get: (o, key) => {
      if (key === Symbol.unscopables) return undefined;
      if (key in o) return o[key];
      if (key in globalThis) return globalThis[key];
      throw new ReferenceError(`画面の式が、この試験の表に無い名前を使っている: ${String(key)}`);
    },
  });
  return new Function('scope', `with (scope) { return (${js.trim().replace(/;$/, '')}); }`)(proxy);
}

const statementOf = (name) => {
  const decl = findAll(SCREEN, (n) => ts.isVariableDeclaration(n) && n.name.getText() === name);
  assert.equal(decl.length, 1, name);
  return decl[0].parent.parent;
};

/** 描く時の式（画面と同じ文）を、本物の定数（この Build では any_pair）のまま実行する */
function derive(display, chosenPartner, way) {
  const names = ['self', 'uiPartner', 'partnerChoices', 'wire', 'direction', 'partner', 'aiBlocked', 'requestPair'];
  const body = names.map((n) => statementOf(n).getText()).join('\n');
  return compile(`function derive() { ${body}\n return { ${names.join(', ')} }; }`, {
    useAppLanguage: () => display,
    aiSelfLanguage: L.aiSelfLanguage,
    effectiveAiPartner: L.effectiveAiPartner,
    aiPartnerChoices: L.aiPartnerChoices,
    toAiWire: L.toAiWire,
    aiRequestPair: L.aiRequestPair,
    AI_RELAY_CAPS_NOW: L.AI_RELAY_CAPS_NOW,
    chosenPartner,
    way,
  })();
}

/** 画面が音声へ渡す target の式 */
function screenVoiceTarget(s) {
  const call = findAll(SCREEN, (n) => ts.isCallExpression(n) && n.expression.getText() === 'useVoiceSession')[0];
  const prop = call.arguments[0].properties.find((x) => x.name.getText() === 'target');
  return compile(prop.initializer.getText(), { wire: s.wire, aiVoiceTarget: L.aiVoiceTarget, AI_RELAY_CAPS_NOW: L.AI_RELAY_CAPS_NOW });
}

/** 送信の関数（画面の本体そのもの）を実行して、画面が作る要求・冪等キーの元を得る */
async function runTranslate(state, text = 'hello') {
  const fn = findAll(SCREEN, (n) => ts.isFunctionDeclaration(n) && n.name?.text === 'translate' || ts.isVariableDeclaration(n) && n.name.getText() === 'translate')[0];
  const requests = [];
  const keyRef = { current: null };
  const compiled = compile(fn.getText().replace(/^const translate =/, ''), {
    ...state,
    text,
    requestPair: state.pair ?? null,
    aiIdempotencyBody: L.aiIdempotencyBody,
    consent: true,
    t: (k) => k,
    validateTextRequest: () => [],
    Alert: { alert: () => {} },
    setError: () => {},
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
    gateway: { kind: 'real', translateText: async (req) => { requests.push(req); return { ok: true, translation: 'x' }; } },
  });
  await compiled();
  return { requests, keyRef };
}

const HOOK_OPEN_ARG = (() => {
  const calls = findAll(HOOK, (n) => ts.isCallExpression(n) && n.expression.getText() === 'gateway.openVoice');
  assert.equal(calls.length, 1);
  return calls[0].arguments[0].getText();
})();

function recordedGateway() {
  const log = { fetches: [], sockets: [] };
  globalThis.fetch = async (url, init) => {
    log.fetches.push({ url: String(url), headers: init?.headers, body: init?.body });
    return { status: 200, json: async () => ({ translation: 'ok', quota: { text_remaining: 1, text_limit: 2 } }) };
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

async function voiceUrlVia(gw, log, { direction, partnerLang, target }, resume = null) {
  const before = log.sockets.length;
  const opts = compile(`(${HOOK_OPEN_ARG})`, { direction, partnerLang, target, resume, aiGuardAnyPair: L.aiGuardAnyPair });
  const c = await gw.openVoice(opts, { onMessage() {}, onSocketLost() {} });
  assert.ok(!('error' in c));
  c.close();
  return { url: log.sockets[before].url, opts };
}

/**
 * 古い中継（commit `2fc5fc8`）の入口の手書きの写し。写した元：
 * - テキスト：`src/api/gateway.mjs` の 111 行目（形：TEXT_LANG・同じでない・片側が ja）と 113 行目（ja でない側が対応言語の表に入っているか＝`unsupported_language`）
 * - 対応言語の表：`src/api/languages.mjs` の `TEXT_PARTNER_LANGUAGES`（当時の10言語。pt・id・日本語以外の組は無い）
 * - 音声：`src/api/gateway.mjs` の 323-325 行目
 */
const TEXT_LANG = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;
const OLD_RELAY_PARTNERS = ['en', 'ko', 'zh-Hans', 'zh-Hant', 'th', 'vi', 'fr', 'de', 'es', 'it'];
/** 'ok'＝通る・'invalid_request'＝形の誤り（111 行目）・'unsupported_language'＝対応言語の表に無い（113 行目） */
const oldRelayText = (source, target) => {
  if (!TEXT_LANG.test(source) || !TEXT_LANG.test(target) || source === target || (source !== 'ja' && target !== 'ja')) return 'invalid_request';
  if (!OLD_RELAY_PARTNERS.includes(source === 'ja' ? target : source)) return 'unsupported_language';
  return 'ok';
};
const oldRelayReadsVoice = (params) => {
  const direction = params.get('direction');
  const lang = params.get('lang');
  return ['from_ja', 'to_ja'].includes(direction) && typeof lang === 'string' && /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(lang) && lang !== 'ja';
};

test("この Build の定数は 'any_pair'（読み込みフックが効いている）。実際のファイルは 'ja_pairs' のまま", () => {
  assert.equal(L.AI_RELAY_CAPS_NOW, 'any_pair');
  assert.match(readFileSync(new URL('./ai-language-core.ts', import.meta.url), 'utf8'), /AI_RELAY_CAPS_NOW: AiRelayCaps = 'ja_pairs';/);
  assert.equal(L.aiGuardAnyPair('fr'), 'fr', "既定の caps が any_pair の時は守りが通す");
});

test("any_pair の Build：13 × 12 × 向き2＝312 通りの全部で、画面が作る本文・冪等キーの元・音声の URL が、日本語を含む組は旧形式・含まない組は新形式になる", async (t) => {
  const { gw, log } = recordedGateway();
  let legacyN = 0;
  let newN = 0;
  const keys = new Set();
  for (const display of DISPLAY) {
    for (const partner of L.aiPartnerChoices(display, 'any_pair')) {
      for (const way of L.AI_WAYS) {
        const label = `${display}/${partner}/${way}`;
        const s = derive(display, partner, way);
        assert.equal(s.aiBlocked, false, `${label}：pt・id も止まらない`);
        assert.deepEqual(s.requestPair, { source: s.wire.source, target: s.wire.target }, label);
        // 本文：画面が作る要求 → 本物の口 → 本文のバイト列（source・target が組のとおり）
        const r = await runTranslate({ aiBlocked: s.aiBlocked, direction: s.direction, partner: s.partner, pair: s.requestPair });
        assert.equal(r.requests.length, 1, label);
        assert.deepEqual(r.requests[0].pair, s.requestPair, label);
        assert.equal(r.keyRef.current.body, `${s.requestPair.source}|${s.requestPair.target}|hello`, `${label}：冪等キーの元は source|target|text（音声の形とは別）`);
        keys.add(r.keyRef.current.body);
        assert.equal((await gw.translateText(r.requests[0], 'idem-1')).ok, true, label);
        assert.equal(log.fetches[log.fetches.length - 1].body, JSON.stringify({ text: 'hello', source: s.requestPair.source, target: s.requestPair.target }), label);
        // 前後に空白のある本文は、冪等キーの元・本文とも trim しない
        const rw = await runTranslate({ aiBlocked: s.aiBlocked, direction: s.direction, partner: s.partner, pair: s.requestPair }, ' a|b ');
        assert.equal(rw.keyRef.current.body, `${s.requestPair.source}|${s.requestPair.target}| a|b `, `${label}：空白つき`);
        assert.equal(rw.requests[0].text, ' a|b ', label);
        await gw.translateText(rw.requests[0], 'idem-w');
        assert.equal(JSON.parse(log.fetches[log.fetches.length - 1].body).text, ' a|b ', label);
        // 音声
        const v = await voiceUrlVia(gw, log, { direction: s.direction, partnerLang: s.partner, target: screenVoiceTarget(s) });
        const sp = new URL(v.url).searchParams;
        if (s.wire.source === 'ja' || s.wire.target === 'ja') {
          assert.deepEqual([...sp.keys()], ['direction', 'lang'], `${label}：旧形式だけ`);
          assert.equal(sp.get('direction'), s.wire.source === 'ja' ? 'from_ja' : 'to_ja', label);
          assert.equal(sp.get('lang'), s.wire.source === 'ja' ? s.wire.target : s.wire.source, label);
          assert.deepEqual(Object.keys(v.opts), ['direction', 'partnerLang', 'resume'], `${label}：訳す先を載せない`);
          assert.equal(oldRelayReadsVoice(sp), true, `${label}：古い中継が受ける`);
          legacyN += 1;
        } else {
          assert.deepEqual([...sp.keys()], ['target'], `${label}：新形式だけ`);
          assert.equal(sp.get('target'), s.wire.target, label);
          assert.deepEqual(Object.keys(v.opts), ['direction', 'partnerLang', 'target', 'resume'], label);
          newN += 1;
        }
        // 再接続（resume つき）も同じ規則：URL に再開の印は載らない
        const again = await voiceUrlVia(gw, log, { direction: s.direction, partnerLang: s.partner, target: screenVoiceTarget(s) }, { sessionId: 's1', resumeToken: 'tok' });
        assert.equal(again.url, v.url, `${label}：再接続の URL も同じ規則・トークンを載せない`);
      }
    }
  }
  assert.equal(legacyN, 48);
  assert.equal(newN, 264);
  assert.equal(keys.size, 156);
  t.diagnostic(`any_pair の Build：312 通り（旧形式 ${legacyN}・新形式 ${newN}）・順序つきの組 ${keys.size} 通りの冪等キーの元`);
});

test("any_pair の Build：日本語を含む組のテキストの本体は、古い中継（2fc5fc8）の検査の形（表で固定：24 組のうち 20 組は通る・ja ⇄ pt と ja ⇄ id の 4 組は unsupported_language）。日本語を含まない組は古い中継は元から断る", async () => {
  const { gw, log } = recordedGateway();
  const bodies = [];
  let oldOk = 0;
  let oldRefused = 0;
  for (const partner of C.AI_RELAY_LANGUAGES.filter((l) => l !== 'ja')) {
    for (const [source, target] of [['ja', partner], [partner, 'ja']]) {
      const s = derive(source === 'ja' ? 'ja' : source, source === 'ja' ? target : 'ja', 'self_to_partner');
      assert.deepEqual(s.requestPair, { source, target }, `${source}>${target}`);
      const r = await runTranslate({ aiBlocked: false, direction: s.direction, partner: s.partner, pair: s.requestPair });
      await gw.translateText(r.requests[0], 'k');
      const f = log.fetches[log.fetches.length - 1];
      // 本体の形：欄は text・source・target の3つだけ・この順（旧形式の今の本体と同じバイト列）
      assert.equal(f.body, JSON.stringify({ text: 'hello', source, target }), `${source}>${target}`);
      assert.deepEqual(Object.keys(JSON.parse(f.body)), ['text', 'source', 'target']);
      // 古い中継の検査：pt・id を除く 10 言語は通り、ja ⇄ pt・ja ⇄ id は 400 unsupported_language（古い中継の表に pt・id が無い）
      const oldResult = oldRelayText(source, target);
      assert.equal(oldResult, ['pt', 'id'].includes(partner) ? 'unsupported_language' : 'ok', `${source}>${target}：古い中継の検査`);
      oldOk += oldResult === 'ok' ? 1 : 0;
      oldRefused += oldResult === 'unsupported_language' ? 1 : 0;
      bodies.push(f.body);
    }
  }
  assert.equal(bodies.length, 24, 'ja ⇄ 12言語');
  assert.equal(new Set(bodies).size, 24);
  assert.equal(oldOk, 20, '24 組のうち 20 組は古い中継でも通る');
  assert.equal(oldRefused, 4, 'ja ⇄ pt・ja ⇄ id の 4 組は古い中継が unsupported_language で断る');
  // 日本語を含まない組は、古い中継は形の誤りとして断る（新しい中継だけが受ける）
  assert.equal(oldRelayText('en', 'fr'), 'invalid_request');
  assert.equal(oldRelayText('pt', 'id'), 'invalid_request');
});

test("any_pair の Build：組が一覧の外・同じ言語なら送らずに unsupported_language。中継の断り（400・422）の受け", async () => {
  const { gw, log } = recordedGateway();
  for (const pair of [{ source: 'en', target: 'en' }, { source: 'xx', target: 'ja' }, { source: 'ja', target: 'EN' }, { source: '__proto__', target: 'en' }, { source: 'zh', target: 'en' }, {}, { source: 'en' }, null]) {
    const before = log.fetches.length;
    const r = await gw.translateText({ text: 'a', direction: 'from_ja', partnerLang: 'en', pair }, 'k');
    assert.deepEqual({ ok: r.ok, code: r.code }, { ok: false, code: 'unsupported_language' }, JSON.stringify(pair));
    assert.equal(log.fetches.length, before, `${JSON.stringify(pair)}：送らない`);
  }
  // 訳す先が一覧の外：音声は組み立てられない（unknown）
  for (const target of ['xx', 'EN', '', 'zh']) {
    const c = await gw.openVoice({ direction: 'from_ja', partnerLang: 'en', target, resume: null }, { onMessage() {}, onSocketLost() {} });
    assert.deepEqual(c, { error: 'unknown' }, target);
  }
  const respond = (status, body) => { globalThis.fetch = async () => ({ status, json: async () => body }); };
  const req = { text: 'a', direction: 'from_ja', partnerLang: 'en', pair: { source: 'en', target: 'fr' } };
  respond(400, { error: 'unsupported_language' });
  assert.equal((await gw.translateText(req, 'k')).code, 'unsupported_language');
  respond(400, { error: 'invalid_request' });
  assert.equal((await gw.translateText(req, 'k')).code, 'unknown');
  respond(422, { error: 'translation_rejected', quota: { text_remaining: 5, text_limit: 100 } });
  const rejected = await gw.translateText(req, 'k');
  assert.equal(rejected.code, 'translation_rejected');
  assert.equal(rejected.quota.textRemaining, 5);
});

test('any_pair の Build：新しい中継の readVoiceParams が、画面と client を通った実際の URL 312 通りを全部受け、訳す先がアプリの意図と同じ（中継の repo が無い時は確かめていない旨を診断に出す）', async (t) => {
  const gatewayUrl = new URL(`file:///${RELAY_ROOT}/src/api/gateway.mjs`);
  if (!existsSync(gatewayUrl)) {
    t.diagnostic('【確かめていない】中継の repo が無いので、新しい中継の readVoiceParams での受け入れは確かめていない');
    t.skip('中継の repo が無い');
    return;
  }
  const R = await import(gatewayUrl.href);
  if (typeof R.readVoiceParams !== 'function') {
    t.diagnostic('【確かめていない】中継の枝が古い（readVoiceParams が無い）');
    t.skip('中継の枝が古い');
    return;
  }
  const { gw, log } = recordedGateway();
  let n = 0;
  for (const display of DISPLAY) for (const partner of L.aiPartnerChoices(display, 'any_pair')) for (const way of L.AI_WAYS) {
    const s = derive(display, partner, way);
    const v = await voiceUrlVia(gw, log, { direction: s.direction, partnerLang: s.partner, target: screenVoiceTarget(s) });
    const r = R.readVoiceParams(new URL(v.url).searchParams);
    assert.equal(r.ok, true, `${display}/${partner}/${way}`);
    assert.equal(r.target, s.wire.target, `${display}/${partner}/${way}：訳す先`);
    n += 1;
  }
  assert.equal(n, 312);
  t.diagnostic(`新しい中継（${relayCommit()}）の readVoiceParams が ${n} 通りを全部受けた`);
});
