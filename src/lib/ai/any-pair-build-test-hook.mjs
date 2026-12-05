// テスト専用：`AI_RELAY_CAPS_NOW` を 'any_pair' にした Build を、`node --test` の中だけで作る（Node の読み込みフック）。
// 実際のファイルは変えない（読み込む時の文字列だけを差し替える）。`ai-any-pair-build.test.mjs` だけが使う。
// これで client・hook・画面の式が、本物の定数の値（any_pair）のまま動く＝「定数を替えた後の Build」の動きを通しで確かめられる
const FROM = "export const AI_RELAY_CAPS_NOW: AiRelayCaps = 'ja_pairs';";
const TO = "export const AI_RELAY_CAPS_NOW: AiRelayCaps = 'any_pair';";

export async function load(url, context, next) {
  const result = await next(url, context);
  if (!url.endsWith('/src/lib/ai/ai-language-core.ts')) return result;
  const text = String(result.source);
  if (!text.includes(FROM)) throw new Error('AI_RELAY_CAPS_NOW declaration not found: the any_pair build swap does not apply');
  return { ...result, source: text.replace(FROM, TO) };
}
