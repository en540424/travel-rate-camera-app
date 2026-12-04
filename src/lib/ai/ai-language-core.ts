/**
 * Pro+ AI 翻訳の「自分の言語」（GX-09 U7・設計 §2-6・§4-6）。**純粋関数だけ**（react-native・expo・通信を import しない）。
 *
 * 自分の言語＝表示言語。相手の言語は一覧から選ぶ。中継（GX-10 の前）が受けるのは「片方が ja・もう片方が10言語」だけなので、
 * 表示言語が ja 以外で中継の10言語に入る利用者は**相手＝日本語だけ**を選べる。pt・id は中継の一覧に無いので使えない。
 * 画面（`ai-translate.tsx`）は `toAiWire` が null の時、既定の値で描き、送信と音声の開始の両方をアプリで止める
 * （中継の音声は `lang` の形と `lang !== 'ja'` しか見ないので、pt・id を渡すと受けてしまう）。
 *
 * **`'ja_pairs'`（今の Build）の送る形は変えない**：`{ direction, partnerLang }`（本文の `source`・`target` と音声の `?direction=&lang=` の元）・
 * 冪等キーの元 `${direction}|${partnerLang}|${text}`。**`'any_pair'`（GX-09 U9・中継 GX-10 の deploy と訳の質の確認の後に Human が定数を替える）**の時だけ、
 * 組（`source`・`target`）をそのまま送り、音声は `?target=` の新形式、冪等キーの元は `${source}|${target}|${text}`。
 */
import type { AppLanguage } from '@/i18n';

import { AI_PARTNER_LANGS, AI_RELAY_LANGUAGES, type AiDirection, type AiPair, type VoicePhase } from './ai-translation-core';

/** 中継が今受ける11言語（片方が ja・もう片方が AI_PARTNER_LANGS） */
export const AI_RELAY_LANGS_JA_PAIRS = ['ja', ...AI_PARTNER_LANGS] as const;

/**
 * 中継が受ける組の種類。**`'ja_pairs'` の固定値**（設定・通信・保存で変えない。定数だけ）。
 * `'any_pair'`（許可の一覧〈13言語・`AI_RELAY_LANGUAGES`〉の2つ・同じでない）へ替えるのは、中継の deploy と訳の質の確認の後に **Human が決めて**、
 * この定数を書き換える別の単位（今回の U9 は `'any_pair'` の動きを作るだけで、替えない）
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

/** 相手の言語の選択肢（空＝使えない）。`'ja_pairs'` の並びは今の `AI_PARTNER_LANGS` の並び */
export function aiPartnerChoices(self: string, caps: AiRelayCaps): readonly string[] {
  if (caps === 'any_pair') {
    // 13言語（pt・id も）から自分を除いた12。一覧は中継の languages.mjs と同じ並び
    return (AI_RELAY_LANGUAGES as readonly string[]).includes(self) ? AI_RELAY_LANGUAGES.filter((l) => l !== self) : [];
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

/** 中継へ送る形。direction・partnerLang は今の形（`'ja_pairs'` の送る物の元）、source・target は訳す元・先 */
export type AiWire = { direction: AiDirection; partnerLang: string; source: string; target: string };

/**
 * 中継へ送る形。送れない組は null：同じ言語どうし・選択肢に無い相手（`'ja_pairs'` では pt・id と日本語を含まない組）・向きが不明。
 * direction・partnerLang は、片方が ja ならその向き（`'ja_pairs'` の今の値と同じ）。日本語を含まない組（`'any_pair'` だけ）は
 * 意味を持たない値（from_ja・target）で、**送る時は source・target（`aiRequestPair`）を使う**
 */
export function toAiWire(self: string, partner: string, way: AiWay, caps: AiRelayCaps = AI_RELAY_CAPS_NOW): AiWire | null {
  if (way !== 'self_to_partner' && way !== 'partner_to_self') return null;
  if (self === partner) return null;
  if (!aiPartnerChoices(self, caps).includes(partner)) return null;
  const { source, target } = aiWayPair(self, partner, way);
  if (source === 'ja') return { direction: 'from_ja', partnerLang: target, source, target };
  if (target === 'ja') return { direction: 'to_ja', partnerLang: source, source, target };
  return { direction: 'from_ja', partnerLang: target, source, target };
}

/**
 * 送る組（`TextTranslateRequest.pair`・音声の `target` の元）。**`'any_pair'` の時だけ**（`'ja_pairs'` では null＝今までの direction・partnerLang で送る）。
 * 組は `toAiWire` が検査を通した値だけ（一覧の中・同じでない）
 */
export function aiRequestPair(wire: AiWire | null, caps: AiRelayCaps): AiPair | null {
  if (caps !== 'any_pair' || wire === null) return null;
  return { source: wire.source, target: wire.target };
}

/** 訳した結果（画面の state）から、読み上げ・見出しに使う要求の形。組は付いている時だけ入れる（`'ja_pairs'` では今までの2つの欄だけ） */
export function aiResultRequest(r: { direction: AiDirection; partner: string; pair?: AiPair }): { direction: AiDirection; partnerLang: string; pair?: AiPair } {
  return { direction: r.direction, partnerLang: r.partner, ...(r.pair ? { pair: r.pair } : {}) };
}

/**
 * 音声の `?target=`（新形式）で接続する時の訳す先。**`'any_pair'` で、日本語を含まない組の時だけ**（それ以外は undefined＝旧形式 `?direction=&lang=`）。
 * 理由（U9b）：古い中継（本番の今・`2fc5fc8`）は `?target=` を全部 400 で断り、旧形式だけを受ける。新しい中継は旧形式も受ける。
 * 日本語を含む組は旧形式で接続すれば新旧どちらの中継でも壊れない。日本語を含まない組は新形式でしか表せない（新しい中継だけが受ける）。
 * 旧形式と新形式は一緒に送らない（中継が 400）。再接続（resume）も同じ規則（同じ `target` で `open` する）
 */
export function aiVoiceTarget(wire: AiWire | null, caps: AiRelayCaps): string | undefined {
  if (caps !== 'any_pair' || wire === null) return undefined;
  if (wire.source === 'ja' || wire.target === 'ja') return undefined;
  return wire.target;
}

/**
 * 守りの1枚（U9b）：`AI_RELAY_CAPS_NOW` が `'any_pair'` でない時は、渡された組（`pair`）・訳す先（`target`）を**捨てる**（undefined＝送らない）。
 * 画面が付けない限り `'ja_pairs'` では組も訳す先も付かないが、client（`translateText`・`openVoice`）と hook の両方がこの関数を通すので、
 * どこかが `'ja_pairs'` の時に付けて呼んでも、中継へ出る物は今の Build と同じ（旧形式・direction と partnerLang だけ）
 */
export function aiGuardAnyPair<T>(value: T | undefined, caps: AiRelayCaps = AI_RELAY_CAPS_NOW): T | undefined {
  return caps === 'any_pair' ? value : undefined;
}

/**
 * 同じ本文の再送の判定に使う文字列（冪等キーを新しくするかの元）。`'ja_pairs'`（組が無い）は今までの式 `${direction}|${partnerLang}|${text}` のまま、
 * `'any_pair'`（組が有る）は `${source}|${target}|${text}`（GX-10 設計 §5-4）
 */
export function aiIdempotencyBody(input: { text: string; direction: AiDirection; partnerLang: string; pair?: AiPair | null }): string {
  if (input.pair) return `${input.pair.source}|${input.pair.target}|${input.text}`;
  return `${input.direction}|${input.partnerLang}|${input.text}`;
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
