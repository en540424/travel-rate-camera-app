/**
 * 翻訳の案内の文（GX-09 U4 の残り・設計書 §2-5 の 6・7）の純粋関数。画面は下の関数で決めた物を出すだけ。
 *
 * - 端末が表示言語へ訳せず英語に切り替えた時の1行（`translation.target.fallback`）
 * - 「対応していません」を原因ごとに分ける（`unsupportedCause`）：訳元が無い・一覧が読めない→今のキー（訳元の名前）／
 *   訳先が無い→`unsupportedTarget`（訳先の名前）／両方あるのに組が不可→`unsupportedPair`
 * - **訳先が ja の時は原因に関係なく今のキーだけ**（表示 ja × 今の7通貨の文言を変えない）。legacy の計画も今のキーで、
 *   名前の引き方も今の式のまま（識別子をそのまま `getLanguageDisplayName` へ）
 *
 * 言語の名前は表示言語での名前（`getLanguageDisplayName`）。ここは言語のコードだけを返し、名前への変換は `noticeText` が行う。
 */
import { getLanguageDisplayName } from '@/config/translation-language-names';
import type { MessageKey, Params } from '@/i18n';
import { type TranslationPlan, fromDeviceIdentifier, unsupportedCause } from '@/lib/translation-plan-core';

export type NoticeKey =
  | 'liveTranslation.notice.unsupported'
  | 'liveTranslation.notice.unsupportedTarget'
  | 'liveTranslation.notice.unsupportedPair'
  | 'translation.target.fallback';

/** 案内の文の元。languages の値は言語のコード（名前でない）。キーは文の `{名前}` と同じ */
export type NoticeSpec = { key: NoticeKey; languages: Readonly<Record<string, string>> };

/** 案内の文を表示言語で作る。`t` は画面の `useT()`（言語の名前も同じ `t` で引く） */
export function noticeText(spec: NoticeSpec, t: (key: MessageKey, params?: Params) => string): string {
  const params: Record<string, string> = {};
  for (const [name, code] of Object.entries(spec.languages)) params[name] = getLanguageDisplayName(code, t);
  return t(spec.key, params);
}

/**
 * 可否の確認が `unsupported` を返した時の案内。`sourceId` は翻訳の呼び出しに渡した訳元の識別子。
 * legacy・計画が無い・訳先が ja の時は今のキーと、識別子をそのまま名前へ引く式。
 * 訳先が ja 以外の general は、原因（`unsupportedCause`）で文を分ける
 */
export function unsupportedNotice(plan: TranslationPlan | null, sourceId: string, supported: readonly string[] | null): NoticeSpec {
  const current: NoticeSpec = { key: 'liveTranslation.notice.unsupported', languages: { language: sourceId } };
  if (plan == null || plan.kind === 'legacy') return current;
  const source = fromDeviceIdentifier(sourceId);
  const named: NoticeSpec = { key: 'liveTranslation.notice.unsupported', languages: { language: source ?? sourceId } };
  if (plan.target === 'ja' || source == null) return named;
  const cause = unsupportedCause(source, plan.target, supported);
  if (cause === 'target') return { key: 'liveTranslation.notice.unsupportedTarget', languages: { language: plan.target } };
  if (cause === 'pair') return { key: 'liveTranslation.notice.unsupportedPair', languages: { source, target: plan.target } };
  return named;
}

/** 端末が表示言語も英語も持たず、翻訳の訳先が決まらない時の案内（訳先＝表示言語が無い）。表示 ja では起きない */
export function noTargetNotice(display: string): NoticeSpec {
  return { key: 'liveTranslation.notice.unsupportedTarget', languages: { language: display } };
}

/**
 * 英語へ切り替えた時の1行。表示言語（`fallbackFrom`）へ訳せず訳先が英語になった時だけ。翻訳しない形（plan が無い）・切り替えていない時は null。
 * 表示 ja は訳先が常に ja なので出ない
 */
export function fallbackNotice(plan: TranslationPlan | null, fallbackFrom: string | null): NoticeSpec | null {
  if (plan == null || fallbackFrom == null) return null;
  return { key: 'translation.target.fallback', languages: { language: fallbackFrom, fallback: plan.target } };
}

/**
 * 翻訳タブの1行。訳先が英語への切り替え（`target.fallbackFrom` がある）で、いま選ばれている訳先がその訳先のままの時だけ
 * （利用者が別の訳先を選んだら出さない）。表示 ja は fallbackFrom が常に null なので出ない
 */
export function tabFallbackNotice(
  target: { language: string; deviceId: string; fallbackFrom: string | null } | null,
  currentTarget: string | null,
): NoticeSpec | null {
  if (target == null || target.fallbackFrom == null || currentTarget == null) return null;
  if (currentTarget !== target.deviceId) return null;
  return { key: 'translation.target.fallback', languages: { language: target.fallbackFrom, fallback: target.language } };
}
