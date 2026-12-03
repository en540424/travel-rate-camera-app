/**
 * 用語の統一の検査の中身（GX-17・2026-12-03）。React・RN・ファイル・辞書の読み込みに依存しない純粋な関数だけを置く。
 * 使い手：`scripts/i18n/check-glossary.mjs`（1言語の検査）と `src/i18n/i18n-glossary.test.mjs`（用語表のある言語の全部の検査）。
 *
 * 用語表（1言語ぶん。置き場は `src/i18n/glossary/<言語コード>.mjs`・形は `src/i18n/glossary/README.md`）：
 *   {
 *     terms: [ { ja: '履歴', allow: ['historial'] }, … ],   // ja の語（正規表現の文字列）と、訳に許す語
 *     except: { '履歴': { 'some.key': '理由' }, … },        // 用語（terms の ja の文字列）→ { キー: 理由 }。その用語だけ、そのキーは見ない
 *   }
 *   terms は `{ 'ja の語': ['許す訳語', …], … }` の形（オブジェクト）でも渡せる。
 *
 * 検査：ja の値が語を含むキーで、訳の値が許す訳語のどれかを含むか。含まなければ違反。
 *   - 訳語は部分一致。`ignoreCase`（既定 true）なら大文字・小文字を区別しない（en・es・fr・de などのラテン文字の言語）
 *   - 複数形の値は one・other などを改行でつないで1つの文字列として見る（どの形にあってもよい）
 *   - 例外のキーが今は例外でなくなっていたら（訳語を含むようになった・ja が語を含まなくなった・辞書にキーが無い）、
 *     「古い例外」として返す（直った例外を残さない）
 * 限界：語順・文法・意味は見ない（「訳語を含む」ことだけ）。短い語は別の語の一部にも当たる。
 */

/** 値（文字列または複数形の形）を、検査用に1つの文字列へ */
export function textOf(value) {
  if (typeof value === 'string') return value;
  if (value === null || typeof value !== 'object') return '';
  return [value.zero, value.one, value.two, value.few, value.many, value.other].filter((x) => typeof x === 'string').join('\n');
}

/** terms（配列またはオブジェクト）を `{ ja, allow }` の配列へ */
export function normalizeTerms(terms) {
  if (Array.isArray(terms)) return terms;
  if (terms && typeof terms === 'object') return Object.entries(terms).map(([ja, allow]) => ({ ja, allow }));
  return [];
}

/**
 * 用語表の形の検査。返り値は問題の文の配列（空なら正しい）。
 * 見るもの：terms が配列かオブジェクト・各用語の ja が正規表現として読める・allow が空でない文字列の配列・
 * 用語の重複なし・except の用語が terms にあり、キーが ja の辞書にあり、理由が空でない。
 */
export function validateGlossary(glossary, jaDict) {
  const problems = [];
  if (!glossary || typeof glossary !== 'object') return ['用語表がオブジェクトでない'];
  if (!Array.isArray(glossary.terms) && !(glossary.terms && typeof glossary.terms === 'object')) {
    return ['terms が配列（または { ja の語: [訳語…] } のオブジェクト）でない'];
  }
  const terms = normalizeTerms(glossary.terms);
  const seen = new Set();
  for (const [i, t] of terms.entries()) {
    const label = `terms[${i}]`;
    if (!t || typeof t.ja !== 'string' || t.ja === '') {
      problems.push(`${label}: ja（正規表現の文字列）が無い`);
      continue;
    }
    try {
      new RegExp(t.ja);
    } catch {
      problems.push(`${label}: ja が正規表現として読めない（${t.ja}）`);
    }
    if (seen.has(t.ja)) problems.push(`${label}: 用語「${t.ja}」が重複している`);
    seen.add(t.ja);
    if (!Array.isArray(t.allow) || t.allow.length === 0 || t.allow.some((w) => typeof w !== 'string' || w === '')) {
      problems.push(`${label}: 「${t.ja}」の allow（許す訳語）が空か、文字列でない`);
    }
  }
  const except = glossary.except ?? {};
  if (typeof except !== 'object' || Array.isArray(except)) {
    problems.push('except がオブジェクトでない');
    return problems;
  }
  for (const [term, keys] of Object.entries(except)) {
    if (!seen.has(term)) problems.push(`except の用語「${term}」が terms に無い`);
    if (!keys || typeof keys !== 'object' || Array.isArray(keys)) {
      problems.push(`except「${term}」が { キー: 理由 } でない`);
      continue;
    }
    for (const [key, reason] of Object.entries(keys)) {
      if (jaDict && !Object.hasOwn(jaDict, key)) problems.push(`except「${term}」のキーが辞書に無い: ${key}`);
      if (typeof reason !== 'string' || reason.trim() === '') problems.push(`except「${term}」の ${key}: 理由が空`);
    }
  }
  return problems;
}

/**
 * 1言語の検査。
 * @param {{ ja: Record<string, unknown>, dict: Record<string, unknown>, glossary: { terms: unknown, except?: Record<string, Record<string, string>> }, ignoreCase?: boolean }} input
 * @returns {{ violations: { term: string, key: string, allow: string[], ja: string, value: string }[], staleExceptions: { term: string, key: string, reason: string }[], problems: string[] }}
 *   violations：ja が語を含むのに、訳が許す訳語を1つも含まないキー／staleExceptions：今は例外が要らないキー／problems：用語表の形の問題
 */
export function checkGlossary({ ja, dict, glossary, ignoreCase = true }) {
  const problems = validateGlossary(glossary, ja);
  const violations = [];
  const staleExceptions = [];
  if (problems.length > 0) return { violations, staleExceptions, problems };
  const norm = (s) => (ignoreCase ? s.toLowerCase() : s);
  const keys = Object.keys(ja);
  for (const { ja: term, allow } of normalizeTerms(glossary.terms)) {
    const re = new RegExp(term);
    const exc = glossary.except?.[term] ?? {};
    const has = (key) => {
      const hay = norm(textOf(dict[key]));
      return allow.some((w) => hay.includes(norm(w)));
    };
    for (const key of keys) {
      const jaText = textOf(ja[key]);
      if (!re.test(jaText)) continue;
      if (Object.hasOwn(exc, key)) continue;
      if (!Object.hasOwn(dict, key)) {
        violations.push({ term, key, allow, ja: jaText, value: '' });
        continue;
      }
      if (!has(key)) violations.push({ term, key, allow, ja: jaText, value: textOf(dict[key]) });
    }
    for (const [key, reason] of Object.entries(exc)) {
      // 例外が要るのは「ja が語を含み、訳が訳語を含まない」時だけ。そうでなければ例外を外す
      const stillException = Object.hasOwn(ja, key) && re.test(textOf(ja[key])) && Object.hasOwn(dict, key) && !has(key);
      if (!stillException) staleExceptions.push({ term, key, reason });
    }
  }
  return { violations, staleExceptions, problems };
}

/** 結果を人が読む行へ（check-glossary.mjs の表示用） */
export function formatReport(lang, result) {
  const lines = [];
  for (const p of result.problems) lines.push(`[${lang}] 用語表の形: ${p}`);
  for (const v of result.violations) {
    lines.push(`[${lang}] 違反: ${v.key}（用語「${v.term}」）／許す訳語 ${v.allow.join(' | ')}／訳「${v.value.replace(/\n/g, ' / ')}」`);
  }
  for (const s of result.staleExceptions) lines.push(`[${lang}] 古い例外（外す）: ${s.key}（用語「${s.term}」）`);
  return lines;
}

/** 失敗とみなす件数（違反・古い例外・形の問題） */
export function failureCount(result) {
  return result.violations.length + result.staleExceptions.length + result.problems.length;
}
