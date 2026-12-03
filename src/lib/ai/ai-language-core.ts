/**
 * Pro+ AI 翻訳の「自分の言語」（GX-09 U7・設計 §2-6・§4-6）。**純粋関数だけ**（react-native・expo・通信を import しない）。
 *
 * 自分の言語＝表示言語。相手の言語は一覧から選ぶ。中継（GX-10 の前）が受けるのは「片方が ja・もう片方が10言語」だけなので、
 * 表示言語が ja 以外で中継の10言語に入る利用者は**相手＝日本語だけ**を選べる。pt・id は中継の一覧に無いので使えない。
 * 画面（`ai-translate.tsx`）は `toAiWire` が null の時、既定の値で描き、送信と音声の開始の両方をアプリで止める
 * （中継の音声は `lang` の形と `lang !== 'ja'` しか見ないので、pt・id を渡すと受けてしまう）。
 *
 * **送る形は変えない**：`{ direction, partnerLang }`（本文の `source`・`target` と音声の `?direction=&lang=` の元）。
 */
import type { AppLanguage } from '@/i18n';

import { AI_PARTNER_LANGS, type AiDirection, type VoicePhase } from './ai-translation-core';

/** 中継が今受ける11言語（片方が ja・もう片方が AI_PARTNER_LANGS） */
export const AI_RELAY_LANGS_JA_PAIRS = ['ja', ...AI_PARTNER_LANGS] as const;

/**
 * 中継が受ける組の種類。GX-10 の前は `'ja_pairs'` の**固定値**（設定・通信で変えない）。
 * `'any_pair'` は GX-10 の後（U9）で使う：許可の一覧の2つ・同じでない
 */
export type AiRelayCaps = 'ja_pairs' | 'any_pair';
export const AI_RELAY_CAPS_NOW: AiRelayCaps = 'ja_pairs';

/** 利用者の選ぶ向き：自分 → 相手、相手 → 自分 */
export type AiWay = 'self_to_partner' | 'partner_to_self';
export const AI_WAYS: readonly AiWay[] = ['self_to_partner', 'partner_to_self'];

/** 表示言語のコード（そのまま） */
export function aiSelfLanguage(display: AppLanguage): string {
  return display;
}

/** 中継の11言語に入るか */
function inRelayLangs(code: string): boolean {
  return (AI_RELAY_LANGS_JA_PAIRS as readonly string[]).includes(code);
}

/** 相手の言語の選択肢（空＝使えない）。並びは今の `AI_PARTNER_LANGS` の並び */
export function aiPartnerChoices(self: string, caps: AiRelayCaps): readonly string[] {
  if (caps === 'any_pair') {
    return inRelayLangs(self) ? AI_RELAY_LANGS_JA_PAIRS.filter((l) => l !== self) : [];
  }
  if (self === 'ja') return AI_PARTNER_LANGS;
  return (AI_PARTNER_LANGS as readonly string[]).includes(self) ? ['ja'] : [];
}

/** 相手の初期値：自分が ja なら en（今と同じ）、それ以外は ja */
export function initialAiPartner(self: string): string {
  return self === 'ja' ? 'en' : 'ja';
}

/**
 * 画面が持つ相手の言語（選択の記憶）を、今の自分の言語に合わせて決める。選択肢に入っていればそのまま、
 * 入っていなければ（表示言語を切り替えた後など）初期値。選択肢が空（pt・id）でも初期値を返す（描くための値で、送らない）
 */
export function effectiveAiPartner(self: string, chosen: string, caps: AiRelayCaps = AI_RELAY_CAPS_NOW): string {
  return aiPartnerChoices(self, caps).includes(chosen) ? chosen : initialAiPartner(self);
}

/**
 * 中継へ送る形（`direction`・`partnerLang`）。送れない組は null：同じ言語どうし・自分が中継の一覧に無い（pt・id）・
 * 相手が選択肢に無い（GX-10 の前は日本語を含まない組）・向きが不明。
 */
export function toAiWire(self: string, partner: string, way: AiWay): { direction: AiDirection; partnerLang: string } | null {
  if (way !== 'self_to_partner' && way !== 'partner_to_self') return null;
  if (self === partner) return null;
  if (!aiPartnerChoices(self, AI_RELAY_CAPS_NOW).includes(partner)) return null;
  if (self === 'ja') {
    return { direction: way === 'self_to_partner' ? 'from_ja' : 'to_ja', partnerLang: partner };
  }
  // 自分が ja 以外（相手は ja）：自分 → ja は「相手の言語から ja へ」＝ to_ja・partnerLang は自分
  return { direction: way === 'self_to_partner' ? 'to_ja' : 'from_ja', partnerLang: self };
}

/** 向きのチップに出す「訳す元 → 訳す先」の言語コード（自分が ja 以外の時の表示用） */
export function aiWayPair(self: string, partner: string, way: AiWay): { source: string; target: string } {
  return way === 'self_to_partner' ? { source: self, target: partner } : { source: partner, target: self };
}

/** 音声の会話が動いている状態（つないでいる途中・動いている・再接続の途中）。終了中・終わった・エラーは動いていない */
const VOICE_RUNNING_PHASES: readonly VoicePhase[] = ['connecting', 'active', 'reconnecting'];

/**
 * 音声の会話の最中に、止めるべきか。**止める条件は2つだけ**：①自分の言語（表示言語）が、会話を始めた時の値から変わった
 * ②`aiBlocked` が真（pt・id などで送れない組になった）。向き・相手のチップを変えただけでは止めない
 * （チップは会話中は押せない今の動きのまま・表示 ja の動きを変えない）。会話が動いていない時は何もしない（`stop` を呼ぶ意味が無い）。
 * 理由：再接続は、その時の最新の direction・partner で open するため、自分の言語が変わると向きが黙って逆になる／使えないのに続く
 */
export function shouldStopVoiceOnLanguageChange(input: {
  phase: VoicePhase;
  /** 会話を始めた時の自分の言語（始めていない時は null） */
  startedSelf: string | null;
  /** 今の自分の言語 */
  self: string;
  blocked: boolean;
}): boolean {
  if (!VOICE_RUNNING_PHASES.includes(input.phase)) return false;
  if (input.blocked) return true;
  return input.startedSelf != null && input.startedSelf !== input.self;
}
