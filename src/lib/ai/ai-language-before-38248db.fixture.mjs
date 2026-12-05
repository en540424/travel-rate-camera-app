// GX-09 U9 の突き合わせ用の固定：**変更前（`38248db`）のコードの写し**（型を除いた JS）。直さない。
// 写した元：src/lib/ai/ai-language-core.ts（U7・U7b）・ai-translation-core.ts の languagePair・textRequestIssues の相手の検査・
//          ai-gateway-client.ts の translateText の本文の組・voice-protocol-core.ts の voiceSocketUrl・ai-translate.tsx の冪等キーの元の式
// `'ja_pairs'`（今の Build）で、新しいコードが同じ値を返す事を ai-language-core.test.mjs が全組で確かめる。`'any_pair'` の古い動き（11言語）は写さない
export const AI_PARTNER_LANGS = ['en', 'ko', 'zh-Hans', 'zh-Hant', 'th', 'vi', 'fr', 'de', 'es', 'it'];

export function isSupportedPartnerLang(lang) {
  return AI_PARTNER_LANGS.includes(lang);
}

/** 変更前：相手の選択肢（ja_pairs） */
export function aiPartnerChoices(self) {
  if (self === 'ja') return AI_PARTNER_LANGS;
  return AI_PARTNER_LANGS.includes(self) ? ['ja'] : [];
}

export function initialAiPartner(self) {
  return self === 'ja' ? 'en' : 'ja';
}

export function effectiveAiPartner(self, chosen) {
  return aiPartnerChoices(self).includes(chosen) ? chosen : initialAiPartner(self);
}

/** 変更前：中継へ送る形 */
export function toAiWire(self, partner, way) {
  if (way !== 'self_to_partner' && way !== 'partner_to_self') return null;
  if (self === partner) return null;
  if (!aiPartnerChoices(self).includes(partner)) return null;
  if (self === 'ja') {
    return { direction: way === 'self_to_partner' ? 'from_ja' : 'to_ja', partnerLang: partner };
  }
  return { direction: way === 'self_to_partner' ? 'to_ja' : 'from_ja', partnerLang: self };
}

export function aiWayPair(self, partner, way) {
  return way === 'self_to_partner' ? { source: self, target: partner } : { source: partner, target: self };
}

/** 変更前：languagePair */
export function languagePair(req) {
  return req.direction === 'from_ja' ? { source: 'ja', target: req.partnerLang } : { source: req.partnerLang, target: 'ja' };
}

/** 変更前：ai-gateway-client.ts の translateText が本文に入れる source・target（検査なし） */
export function bodyLanguages(req) {
  return req.direction === 'from_ja' ? { source: 'ja', target: req.partnerLang } : { source: req.partnerLang, target: 'ja' };
}

/** 変更前：ai-translate.tsx の `const body = \`${direction}|${partner}|${text}\`;` */
export function idempotencyBody(direction, partner, text) {
  return `${direction}|${partner}|${text}`;
}

const LANG = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;

/** 変更前：voiceSocketUrl */
export function voiceSocketUrl(base, direction, partnerLang, { allowInsecure = false } = {}) {
  if (!LANG.test(partnerLang) || partnerLang === 'ja') return null;
  let u;
  try {
    u = new URL(base);
  } catch {
    return null;
  }
  if (u.protocol === 'https:') u.protocol = 'wss:';
  else if (u.protocol === 'http:' && allowInsecure) u.protocol = 'ws:';
  else return null;
  u.pathname = `${u.pathname.replace(/\/$/, '')}/v1/voice`;
  u.search = '';
  u.searchParams.set('direction', direction);
  u.searchParams.set('lang', partnerLang);
  return u.toString();
}

/** 変更前：textRequestIssues の相手の検査（問題があれば true） */
export function partnerIssue(partnerLang) {
  return !isSupportedPartnerLang(partnerLang);
}
