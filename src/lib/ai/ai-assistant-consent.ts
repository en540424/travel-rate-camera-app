/**
 * AI への相談（PP-09）の初回同意の記録。翻訳・旅程の取り込みの同意とは別に取る（設計書 pp09 §5-6）：送る中身と目的が違う。
 * 記録は別のファイル。版も別で、要求の見出し `x-ai-assistant-consent-version` で中継へ送る。
 * 中継の登録表の `assistant_consent_versions` に無い版は `consent_required` で断られる。送り先の事業者を変える時は、3 つの版を全部上げる
 */
import * as FileSystem from 'expo-file-system/legacy';

const FILE = `${FileSystem.documentDirectory ?? ''}proplus/ai-assistant-consent-v1.json`;
/** 状態を読む側（`ai-consents.ts`）へ */
export const AI_ASSISTANT_CONSENT_FILE = FILE;

export const AI_ASSISTANT_CONSENT_VERSION = 1;

export async function hasAiAssistantConsent(): Promise<boolean> {
  try {
    const info = await FileSystem.getInfoAsync(FILE);
    if (!info.exists) return false;
    const raw = JSON.parse(await FileSystem.readAsStringAsync(FILE)) as { version?: number };
    return raw.version === AI_ASSISTANT_CONSENT_VERSION;
  } catch {
    return false;
  }
}

export async function saveAiAssistantConsent(): Promise<boolean> {
  try {
    const dir = FILE.slice(0, FILE.lastIndexOf('/') + 1);
    if (!(await FileSystem.getInfoAsync(dir)).exists) await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
    await FileSystem.writeAsStringAsync(FILE, JSON.stringify({ version: AI_ASSISTANT_CONSENT_VERSION, at: new Date().toISOString() }));
    return true;
  } catch {
    return false;
  }
}

/** 同意の記録を消す。無ければ何もせず true。消せなければ false */
export async function deleteAiAssistantConsent(): Promise<boolean> {
  try {
    await FileSystem.deleteAsync(FILE, { idempotent: true });
    return true;
  } catch {
    return false;
  }
}
