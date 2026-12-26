/**
 * AI翻訳の初回同意（送信先と送信内容の確認。App Review 5.1.2(i)）。同意したら端末内に記録する。
 * 既存の設定・DBとは別のファイルに置く（既存データに触れない）。
 */
import * as FileSystem from 'expo-file-system/legacy';

const FILE = `${FileSystem.documentDirectory ?? ''}proplus/ai-consent-v1.json`;
/** 状態を読む側（`ai-consents.ts`）へ */
export const AI_CONSENT_FILE = FILE;

// 2026-12-02：送信先を Anthropic（Claude）へ変えたので版を上げ、改めて同意を取る（v1 の同意は使わない）。
// この版はテキストの翻訳の要求の見出し `x-ai-consent-version` で中継へ送る（ai-gateway-client.ts）。中継は登録表
// （tabirate-ai-gateway の src/provider/registry.mjs の consent_versions）に無い版の要求を事業者の前に断る。
// 送り先の事業者を変えて版を上げる時は、中継の登録表にも新しい版を足す（足すまで新しい版のアプリは consent_required で止まる）。
// 会話は接続の断りを読めないので、始める前の残量の照会の `consent_versions.text` に版が無ければ始めない。中継を先に出す決まりは同じ
export const AI_CONSENT_VERSION = 2;

export async function hasAiConsent(): Promise<boolean> {
  try {
    const info = await FileSystem.getInfoAsync(FILE);
    if (!info.exists) return false;
    const raw = JSON.parse(await FileSystem.readAsStringAsync(FILE)) as { version?: number };
    return raw.version === AI_CONSENT_VERSION;
  } catch {
    return false;
  }
}

/** 同意の記録を消す。無ければ何もせず true。消せなければ false */
export async function deleteAiConsent(): Promise<boolean> {
  try {
    await FileSystem.deleteAsync(FILE, { idempotent: true });
    return true;
  } catch {
    return false;
  }
}

export async function saveAiConsent(): Promise<boolean> {
  try {
    const dir = FILE.slice(0, FILE.lastIndexOf('/') + 1);
    if (!(await FileSystem.getInfoAsync(dir)).exists) await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
    await FileSystem.writeAsStringAsync(FILE, JSON.stringify({ version: AI_CONSENT_VERSION, at: new Date().toISOString() }));
    return true;
  } catch {
    return false;
  }
}
