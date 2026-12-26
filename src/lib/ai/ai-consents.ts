/**
 * AI の 3 つの同意（翻訳・相談・旅程の読み取り）の状態を読み、取り消す（H-X87）。記録は同意ごとの別のファイルで、取り消しはそのファイルを消す。
 * 各機能は送る直前に記録を読むので、消した後は同意の画面から始まる
 */
import * as FileSystem from 'expo-file-system/legacy';

import { AI_ASSISTANT_CONSENT_FILE, AI_ASSISTANT_CONSENT_VERSION, deleteAiAssistantConsent } from './ai-assistant-consent';
import { AI_CONSENT_FILE, AI_CONSENT_VERSION, deleteAiConsent } from './ai-consent';
import { AI_ITINERARY_CONSENT_FILE, AI_ITINERARY_CONSENT_VERSION, deleteAiItineraryConsent } from './ai-itinerary-consent';

export const AI_CONSENT_KINDS = ['translate', 'assistant', 'itinerary'] as const;
export type AiConsentKind = (typeof AI_CONSENT_KINDS)[number];
/** `unknown`＝記録を読めなかった（「同意していない」とは言わない） */
export type AiConsentState = 'given' | 'none' | 'unknown';
export type AiConsentStates = Record<AiConsentKind, AiConsentState>;

const RECORDS = {
  translate: { file: AI_CONSENT_FILE, version: AI_CONSENT_VERSION, remove: deleteAiConsent },
  assistant: { file: AI_ASSISTANT_CONSENT_FILE, version: AI_ASSISTANT_CONSENT_VERSION, remove: deleteAiAssistantConsent },
  itinerary: { file: AI_ITINERARY_CONSENT_FILE, version: AI_ITINERARY_CONSENT_VERSION, remove: deleteAiItineraryConsent },
} as const;

/** 古い版の記録は、今は効かないので `none`（次に使う時に同意の画面が出る） */
async function readState(kind: AiConsentKind): Promise<AiConsentState> {
  const { file, version } = RECORDS[kind];
  try {
    if (!(await FileSystem.getInfoAsync(file)).exists) return 'none';
    const raw = JSON.parse(await FileSystem.readAsStringAsync(file)) as { version?: number };
    return raw.version === version ? 'given' : 'none';
  } catch {
    return 'unknown';
  }
}

export async function readAiConsentStates(): Promise<AiConsentStates> {
  const [translate, assistant, itinerary] = await Promise.all(AI_CONSENT_KINDS.map(readState));
  return { translate, assistant, itinerary };
}

/** 取り消す。消せなければ false（取り消したと出さない） */
export const revokeAiConsent = (kind: AiConsentKind): Promise<boolean> => RECORDS[kind].remove();
