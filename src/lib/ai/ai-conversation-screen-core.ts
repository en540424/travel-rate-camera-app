/**
 * PX-04 案B（A6）：会話の画面に出す文・ボタン・行を決める（純粋・`node --test` で検証。画面は返った物を描くだけ）。
 * 設計 `design/px04-a6-conversation-screen-design-2026-12.md` §2・§3。
 *
 * - 理由・知らせの値には全部、文がある（`Record` の型と試験で漏れを止める）
 * - 中継の残りは、接続中はこの接続の予約を引いた値。**今月の残りとして出さない**（`state.remainingMs`・`warnRemainingMs` の数は表示しない）
 * - 月の上限は、時間でも原価でも同じ終わり方をする。「使い切った」とは書かない
 */
import { getLanguageDisplayName } from '@/config/translation-language-names';
import type { MessageKey, TypedTranslator } from '@/i18n';

import {
  heard, type ConversationEndReason, type ConversationEntry, type ConversationIssue, type ConversationLimit, type ConversationLink,
  type ConversationListenRefusal, type ConversationNotice, type ConversationSide, type ConversationState,
} from './ai-conversation-core';
import { describeAiError, formatDurationMs, formatQuota, type AiErrorCode, type AiErrorInfo, type AiQuota } from './ai-translation-core';
import type { StrictStartFailure } from './ai-voice-recognition-core';

/** 始める前の端末内の認識の確認（null の側＝使える） */
export type ConversationAvailability = Record<ConversationSide, StrictStartFailure | null>;

export const END_REASON_KEYS: Record<ConversationEndReason, MessageKey> = {
  stopped: 'aiTranslation.closed.stopped',
  background: 'aiTranslation.closed.background',
  left: 'aiTranslation.closed.stopped',
  idle: 'aiTranslation.closed.idle',
  limit: 'aiTranslation.closed.limit',
  superseded: 'aiTranslation.closed.superseded',
  kill_switch: 'aiTranslation.closed.killSwitch',
  budget: 'aiTranslation.closed.killSwitch',
  relay_closed: 'aiTranslation.closed.default',
  error: 'aiTranslation.closed.default',
  // 終了の途中の期限で、待っていた訳が無い時（通信の文は接続の時間切れだけ）
  timeout: 'aiTranslation.closed.default',
  unavailable: 'aiTranslation.closed.default',
  resume_lost: 'aiTranslate.conv.end.resumeLost',
};

export const ISSUE_KEYS: Record<ConversationIssue, MessageKey> = {
  disabled: 'aiTranslate.voice.notReady',
  language_pair: 'aiTranslation.error.unsupportedLanguage',
  no_language_available: 'aiTranslate.conv.issue.noLanguage',
  // 翻訳の画面の音声入力と同じ文（マイクと音声認識のどちらを断られても）
  mic_denied: 'translation.speechError.permissionDenied',
  speech_unavailable: 'translation.speechError.serviceUnavailable',
  audio_unavailable: 'aiTranslation.voiceIssue.audioUnavailable',
  recognition_network: 'aiTranslate.conv.issue.recognitionNetwork',
  cannot_connect: 'aiTranslate.conv.issue.cannotConnect',
  // 端末はいつも今のアプリの同意の版を送る。断られるのは版が古い時か、中継の登録表が新しい版をまだ知らない時（中継を先に出す）。同意し直しでは通らない
  update_required: 'apple.newerVersion',
  busy_wait: 'aiTranslate.conv.issue.busyWait',
  permission_timeout: 'aiTranslate.conv.issue.permissionTimeout',
  last_reply_missing: 'aiTranslate.conv.issue.lastReplyMissing',
  languages_lost: 'aiTranslate.conv.issue.languagesLost',
};

export const NOTICE_KEYS: Record<ConversationNotice, MessageKey> = {
  no_speech: 'aiTranslate.conv.notice.noSpeech',
  mic_failed: 'aiTranslate.conv.notice.micFailed',
  interrupted: 'aiTranslate.conv.notice.interrupted',
  language_unavailable: 'aiTranslate.conv.notice.languageUnavailable',
  language_unverified: 'aiTranslate.conv.notice.languageUnverified',
  input_trimmed: 'aiTranslate.conv.notice.inputTrimmed',
  not_sent: 'aiTranslate.conv.notice.notSent',
  sent_before_switch: 'aiTranslate.conv.notice.sentBeforeSwitch',
};

export const REFUSAL_KEYS: Record<ConversationListenRefusal, MessageKey> = {
  not_active: 'aiTranslate.conv.refused.notActive',
  background: 'aiTranslate.conv.refused.background',
  language_unavailable: 'aiTranslate.conv.notice.languageUnavailable',
  translating: 'aiTranslate.conv.refused.translating',
  finishing_previous: 'aiTranslate.conv.refused.finishingPrevious',
};

/** 文は `{language}` を差し込む（`start_failed`・`cancelled` は言語に依らない） */
export const START_FAILURE_KEYS: Record<StrictStartFailure, MessageKey> = {
  platform_unsupported: 'aiTranslate.conv.language.unsupported',
  language_not_defined: 'aiTranslate.conv.language.unsupported',
  on_device_unsupported: 'aiTranslate.conv.language.unsupported',
  on_device_unverified: 'aiTranslate.conv.language.unverified',
  native_unavailable: 'aiTranslate.conv.language.unverified',
  start_failed: 'aiTranslate.conv.notice.micFailed',
  cancelled: 'aiTranslate.conv.notice.interrupted',
};

type Recovery = AiErrorInfo['recovery'] | 'open_settings';

const ISSUE_RECOVERY: Record<ConversationIssue, Recovery> = {
  disabled: 'use_device_translation', language_pair: 'use_device_translation', no_language_available: 'use_device_translation',
  mic_denied: 'open_settings', speech_unavailable: 'use_device_translation', audio_unavailable: 'use_device_translation', recognition_network: 'use_device_translation',
  cannot_connect: 'use_device_translation', update_required: 'use_device_translation', busy_wait: 'none',
  permission_timeout: 'none', last_reply_missing: 'none', languages_lost: 'use_device_translation',
};

const REASON_RECOVERY: Partial<Record<ConversationEndReason, Recovery>> = { kill_switch: 'use_device_translation', budget: 'use_device_translation' };

/**
 * 終わった後も同じ組の間は、会話で使えなくなった側を重ねる（始めるボタンも同じ判定）。
 * `fresh`＝終わった後に確かめ直した結果（それで使えれば外す）
 */
export function availabilityAfterEnd(checked: ConversationAvailability, state: ConversationState, pair: { self: string; partner: string }, fresh: boolean): ConversationAvailability {
  if (fresh || state.link !== 'ended' || state.languages.self !== pair.self || state.languages.partner !== pair.partner) return checked;
  return { self: checked.self ?? state.unavailable.self, partner: checked.partner ?? state.unavailable.partner };
}

/** もう一度押して話す事を求める知らせ：話すボタンが押せる段だけで出す */
const TALK_AGAIN_NOTICES: readonly ConversationNotice[] = ['no_speech', 'mic_failed', 'interrupted', 'sent_before_switch'];

/** 読み上げる知らせ（失敗・中断・使えない）。それ以外の知らせは画面の文だけ */
const FAILURE_NOTICES: readonly ConversationNotice[] = ['no_speech', 'mic_failed', 'interrupted', 'language_unavailable', 'language_unverified'];

/** 会話が動いている段（準備中を含む）。この間は向き・相手の言語を変えられず、訳文の読み上げを始めない */
export function isConversationLive(link: ConversationLink): link is Exclude<ConversationLink, 'idle' | 'ended'> {
  return link !== 'idle' && link !== 'ended';
}

/** 会話の最中に表示言語が変わった・使えない組になった：終える（`shouldStopVoiceOnLanguageChange` と同じ考え） */
export function shouldEndConversationOnLanguageChange(input: { link: ConversationLink; startedSelf: string | null; self: string; blocked: boolean }): boolean {
  // 終了中は閉じている途中なので何もしない
  if (!isConversationLive(input.link) || input.link === 'draining') return false;
  return input.blocked || (input.startedSelf !== null && input.startedSelf !== input.self);
}

/** 画面の上の残りの行。接続中は音声の残りを出さない（null＝行を出さない） */
export function conversationQuotaLine(quota: AiQuota, link: ConversationLink, t: TypedTranslator): string | null {
  if (!isConversationLive(link)) return formatQuota(quota, t);
  return quota.textRemaining === null ? null : formatQuota({ ...quota, voiceRemainingMs: null }, t);
}

function monthLimitText(periodEnd: string | null, trial: boolean, t: TypedTranslator): string {
  if (trial) return t('aiTranslate.conv.limit.trial');
  const d = periodEnd ? new Date(periodEnd) : null;
  return d && !Number.isNaN(d.getTime())
    ? t('aiTranslate.conv.limit.monthRenews', { month: d.getMonth() + 1, day: d.getDate() })
    : t('aiTranslate.conv.limit.month');
}

/** 会話で出す失敗の文。上限（`quota_exceeded`）は「使い切った」と書かない */
function errorText(code: AiErrorCode, periodEnd: string | null, trial: boolean, t: TypedTranslator): { message: string; recovery: Recovery } {
  if (code === 'quota_exceeded') return { message: monthLimitText(periodEnd, trial, t), recovery: 'use_device_translation' };
  return describeAiError(code, t);
}

function limitText(limit: ConversationLimit, periodEnd: string | null, trial: boolean, t: TypedTranslator): { message: string; recovery: Recovery } {
  const byKind: Record<ConversationLimit, { message: () => string; recovery: Recovery }> = {
    session: { message: () => t('aiTranslation.closed.sessionLimit'), recovery: 'none' },
    month: { message: () => monthLimitText(periodEnd, trial, t), recovery: 'use_device_translation' },
    other: { message: () => t('aiTranslation.closed.limit'), recovery: 'use_device_translation' },
  };
  return { message: byKind[limit].message(), recovery: byKind[limit].recovery };
}

/** 終わった理由の文。受け取れなかったつなぎ直し → 端末側の理由 → 失敗の種類 → 上限の種類 → 理由の順 */
export function describeConversationEnd(state: ConversationState, periodEnd: string | null, t: TypedTranslator, trial = false): { message: string; recovery: Recovery } | null {
  const end = state.end;
  if (!end) return null;
  if (end.reason === 'resume_lost') {
    // 「直前の発話は届いたか分からない」は、この会話の最後の発話が lost の時だけ
    const last = state.entries.at(-1);
    const lost = last?.status === 'lost' && last.id.startsWith(`${state.idPrefix}-`);
    return { message: t(lost ? END_REASON_KEYS.resume_lost : 'aiTranslation.error.resumeRejected'), recovery: 'none' };
  }
  if (end.issue) return { message: t(ISSUE_KEYS[end.issue], { app: t('app.name') }), recovery: ISSUE_RECOVERY[end.issue] };
  if (end.code) return errorText(end.code, periodEnd, trial, t);
  if (end.limit) return limitText(end.limit, periodEnd, trial, t);
  return { message: t(END_REASON_KEYS[end.reason]), recovery: REASON_RECOVERY[end.reason] ?? 'none' };
}

/** 通信の失敗で終わったか（接続できなかった・つなぎ直せなかった）。地域の断りと区別できない終わり方 */
export function isConnectionLoss(end: ConversationState['end']): boolean {
  return end !== null && (end.code === 'offline' || end.issue === 'cannot_connect');
}

export type ConversationRow = { id: string; pair: string; text: string; translation: string | null; status: string | null; speech: string | null };

export type ConversationView = {
  intro: string | null;
  /** 使う枠と今月の音声の残り（始める前と終わった後だけ） */
  usage: string[];
  /** 段の状態（接続中はこの回の残りも） */
  status: string | null;
  /** 読み上げる段の状態（残り時間を入れない） */
  statusSpoken: string | null;
  /** マイクが開いているか、訳の声が流れている（この間は知らせを読まない） */
  voiceBusy: boolean;
  /** 読み上げる失敗・止まった・許可が無いの知らせ（`voiceBusy` が外れてから読む） */
  failureSpoken: string | null;
  /** 聞いている・訳している・読み上げている */
  activity: string | null;
  /** 聞いている途中の文 */
  heard: string | null;
  notes: string[];
  /** 言語ごとの可否（確認中を含む） */
  languages: string[];
  talk: { side: ConversationSide; label: string; disabled: boolean }[];
  doneTalking: string | null;
  stopSpeech: string | null;
  start: { label: string; disabled: boolean } | null;
  end: { label: string; disabled: boolean } | null;
  /** 終わった理由。`endedByUser`＝自分で終えた・画面を離れた（失敗の色にしない） */
  error: string | null;
  endedByUser: boolean;
  /** 押した時だけ動く案内のボタン */
  recovery: { kind: 'translation' | 'restore' | 'retry' | 'settings'; label: string } | null;
  /** 新しい物が上 */
  rows: ConversationRow[];
};

export type ConversationViewInput = {
  state: ConversationState;
  /** null＝確認中 */
  availability: ConversationAvailability | null;
  /** 今の画面の選択（始める時に使う組） */
  self: string;
  partner: string;
  /** 公開のフラグか模擬の中継 */
  ready: boolean;
  usable: boolean;
  offered: boolean;
  blocked: boolean;
  consent: boolean | null;
  quota: AiQuota;
  /** 見本の認識を使っている */
  devSample: boolean;
  /** この回の終わりの後の照会で、今いる所が地域の外と分かった */
  regionRefused?: boolean;
  /** この回の後で、地域が使えるに戻った */
  regionBack?: boolean;
  /** この回の終わりの後の照会で、中継がこの端末の同意の版を受けないと分かった（つなぎ直しの断りは通信の失敗にしか見えない） */
  updateRefused?: boolean;
};

const PHASE_KEYS: Record<Exclude<ConversationLink, 'idle' | 'ended'>, MessageKey> = {
  preparing: 'aiTranslate.conv.phase.preparing',
  connecting: 'aiTranslate.voice.phase.connecting',
  active: 'aiTranslate.voice.phase.active',
  reconnecting: 'aiTranslate.voice.phase.reconnecting',
  draining: 'aiTranslate.voice.phase.draining',
};

function recoveryButton(recovery: Recovery, t: TypedTranslator): ConversationView['recovery'] {
  if (recovery === 'use_device_translation') return { kind: 'translation', label: t('aiTranslate.recovery.openTranslation') };
  if (recovery === 'open_settings') return { kind: 'settings', label: t('translation.openSettings') };
  if (recovery === 'restore_purchase') return { kind: 'restore', label: t('plan.restore') };
  if (recovery === 'retry' || recovery === 'retry_later') return { kind: 'retry', label: t('aiTranslate.recovery.retry') };
  return null;
}

function row(e: ConversationEntry, periodEnd: string | null, trial: boolean, t: TypedTranslator): ConversationRow {
  const status = e.status === 'translating' ? t('aiTranslate.text.translating')
    : e.status === 'lost' ? t('aiTranslate.conv.row.lost')
      // 発話ごとの断りは中継からだけ来る。同意の版の断りは、アプリの更新を案内する
      : e.status === 'failed' ? (e.error === 'consent_required' ? t(ISSUE_KEYS.update_required) : errorText(e.error ?? 'unknown', periodEnd, trial, t).message)
        : null;
  const speech = e.speech === 'no_voice' ? t('aiTranslate.conv.row.noVoice') : e.speech === 'failed' ? t('translation.tts.failed') : null;
  return {
    id: e.id,
    pair: t('aiTranslate.result.pair', { source: getLanguageDisplayName(e.source, t), target: getLanguageDisplayName(e.target, t) }),
    text: e.text, translation: e.translation, status, speech,
  };
}

export function buildConversationView(input: ConversationViewInput, t: TypedTranslator): ConversationView {
  const { state, availability, ready, blocked, quota } = input;
  const view: ConversationView = {
    intro: null, usage: [], status: null, statusSpoken: null, voiceBusy: false, failureSpoken: null, activity: null, heard: null, notes: [], languages: [], talk: [], doneTalking: null,
    stopSpeech: null, start: null, end: null, error: null, endedByUser: false, recovery: null, rows: [],
  };
  const live = isConversationLive(state.link);
  const periodEnd = state.periodEnd ?? quota.periodEnd;
  view.rows = [...state.entries].reverse().map((e) => row(e, periodEnd, quota.trial, t));
  // 偽の Build：準備中の文と、押せないボタンだけ
  if (!ready) {
    view.notes.push(t('aiTranslate.voice.notReady'));
    view.start = { label: t('aiTranslate.voice.start'), disabled: true };
    return view;
  }
  if (input.devSample) view.notes.push(t('aiTranslate.conv.devSample'));
  const languages = live ? state.languages : { self: input.self, partner: input.partner };
  const name = (side: ConversationSide) => getLanguageDisplayName(languages[side], t);
  const sides = ['self', 'partner'] as const;
  const unavailable: ConversationAvailability | null = live ? state.unavailable : availability;
  if (!blocked || live) {
    if (!unavailable) view.languages.push(t('aiTranslate.conv.language.checking'));
    else {
      for (const side of sides) {
        const why = unavailable[side];
        if (why !== null) view.languages.push(t(START_FAILURE_KEYS[why], { language: name(side) }));
        else if (!live) view.languages.push(t('aiTranslate.conv.language.ok', { language: name(side) }));
      }
    }
  }
  // 会話の外で、使えなかった側が確かめ直しで使えると分かったら、古い知らせは出さない
  const recovered = (state.notice === 'language_unavailable' || state.notice === 'language_unverified') && !live && availability !== null
    && !sides.some((side) => state.unavailable[side] !== null && availability[side] !== null);
  if (state.notice && !recovered && (state.link === 'active' || !TALK_AGAIN_NOTICES.includes(state.notice))) view.notes.push(t(NOTICE_KEYS[state.notice]));
  // 画面に出していない知らせは読まない
  if (state.notice !== null && FAILURE_NOTICES.includes(state.notice) && view.notes.includes(t(NOTICE_KEYS[state.notice]))) view.failureSpoken = t(NOTICE_KEYS[state.notice]);
  // 端末の中で文字にできない言語がある時は、音声入力の設定を案内する（質問票 77）。切かどうかは画面では分からないので、言い切らない文（今の依存 expo-speech-recognition の native は 102〈言語の部品が無い〉と 201〈音声入力が切〉を 1 つのコードにまとめる。
  // 自作の端末内認識の下書き `native-drafts/on-device-speech` の native は分けて返すが、組み込みの差分の JS が `language_not_supported` にまとめる）。
  // 設定で直らない理由（OS・言語の表）と、確かめられない時には出さない
  const hint = view.languages.length > 0 && unavailable !== null && sides.some((side) => unavailable[side] === 'on_device_unsupported')
    ? t('aiTranslate.conv.language.dictationHint') : null;
  if (hint !== null) {
    view.notes.push(hint);
    if (view.failureSpoken !== null) view.failureSpoken = `${view.failureSpoken} ${hint}`;
  }

  if (!isConversationLive(state.link)) {
    view.intro = t('aiTranslate.conv.intro');
    view.usage.push(t('aiTranslate.conv.usage'));
    if (quota.voiceRemainingMs !== null) view.usage.push(formatQuota({ ...quota, textRemaining: null }, t));
    const none = !blocked && availability !== null && availability.self !== null && availability.partner !== null;
    view.start = {
      label: t('aiTranslate.voice.start'),
      disabled: !input.usable || !input.offered || blocked || input.consent !== true || availability === null || none,
    };
    // 通信の失敗に見えた終わりが地域の断りだった時は地域の文（回数に触れない）。使える地域へ戻った後は、地域で使えないという文を残さない
    const refused = input.regionRefused === true && isConnectionLoss(state.end);
    const ended = input.regionBack === true && (refused || state.end?.code === 'region_unavailable') ? null
      : refused ? { message: t('aiTranslate.text.regionUnavailable'), recovery: 'use_device_translation' as const }
        : input.updateRefused === true && isConnectionLoss(state.end) ? { message: t(ISSUE_KEYS.update_required), recovery: ISSUE_RECOVERY.update_required }
        : describeConversationEnd(state, periodEnd, t, quota.trial);
    view.error = ended?.message ?? null;
    view.endedByUser = state.end?.reason === 'stopped' || state.end?.reason === 'left';
    if (ended) view.recovery = recoveryButton(ended.recovery, t);
    // 始められない理由（許可が無い 等）は、言語ごとの行が画面の文。終わった理由がある時はそちらだけ読む（2 つ同時に読まない）
    if (none && !view.error) view.failureSpoken = [...view.languages, ...(hint === null ? [] : [hint])].join(' ');
    // 「もう一度」は始めるのと同じ門：始められない時は出さない
    if (view.recovery?.kind === 'retry' && view.start.disabled) view.recovery = null;
    if (none && state.end?.issue !== 'no_language_available' && state.end?.issue !== 'languages_lost') view.notes.push(t('aiTranslate.conv.issue.noLanguage'));
    // 片側でも使えない時は、端末内の翻訳への案内を出す（押した時だけ移る）
    if (!view.recovery && !blocked && availability && sides.some((s) => availability[s] !== null)) view.recovery = recoveryButton('use_device_translation', t);
    return view;
  }

  const phase = t(PHASE_KEYS[state.link]);
  view.status = state.sessionRemainingMs !== null && state.link !== 'preparing' && state.link !== 'connecting'
    ? t('aiTranslate.voice.statusRemaining', { phase, remaining: formatDurationMs(state.sessionRemainingMs, t) })
    : t('aiTranslate.voice.status', { phase });
  view.statusSpoken = t('aiTranslate.voice.status', { phase });
  view.end = { label: t('aiTranslate.voice.stop'), disabled: state.link === 'draining' && state.closing === null };

  const turn = state.turn;
  view.voiceBusy = turn.kind === 'mic' || turn.kind === 'speaking';
  if (turn.kind === 'mic') {
    view.activity = t(turn.phase === 'stopping' ? 'aiTranslate.conv.activity.finishing' : turn.phase === 'starting' ? 'aiTranslate.conv.phase.preparing' : 'aiTranslate.voice.listening');
    view.heard = heard(turn.final, turn.interim).trim() || null;
    if (turn.phase !== 'stopping') view.doneTalking = t('aiTranslate.conv.done');
  } else if (turn.kind === 'translating') view.activity = t('aiTranslate.text.translating');
  else if (turn.kind === 'speaking') {
    view.activity = t('aiTranslate.conv.activity.speaking');
    view.stopSpeech = t('aiTranslate.voice.stopPlayback');
  }

  if (state.link === 'active' || state.link === 'reconnecting') {
    view.talk = sides.map((side) => ({
      side,
      label: t('aiTranslate.conv.talk', { language: name(side) }),
      // 聞いている側（止めている間を含む）は、押しても何も起きないので押せなくする
      disabled: state.link !== 'active' || state.unavailable[side] !== null || (turn.kind === 'mic' && turn.side === side),
    }));
  }
  if (state.provisional) view.notes.push(t('aiTranslate.voice.provisional'));
  // 体験の人の枠は月ごとではないので、「今月の」の文は出さない
  if (state.warnRemainingMs !== null && !quota.trial) view.notes.push(t('aiTranslate.conv.monthLow'));
  if (state.sessionEndingSoon) view.notes.push(t('aiTranslate.conv.sessionSoon'));
  // 断った理由は、まだ当てはまる間だけ
  const refused = state.listenRefused;
  const stillRefused = refused !== null && (
    refused === 'translating' ? turn.kind === 'translating'
      : refused === 'finishing_previous' ? turn.kind === 'mic' || turn.kind === 'translating'
        : refused === 'not_active' ? state.link !== 'active' : true
  );
  if (refused !== null && stillRefused) view.notes.push(t(REFUSAL_KEYS[refused]));
  return view;
}
