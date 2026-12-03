/**
 * CSV の形式（`comma`・`semicolon`）の選びを端末へ保存する（GX-18 G7・設計書 §4-8）。
 *
 * `smart-camera-preferences.ts` と同じく `expo-sqlite/kv-store` を使う（アプリ本体のDB `travelrate.db`・`schema.ts`・migration には一切触れない）。
 * **公開フラグ（`enabled`）が偽の間は、読まない・書かない**（kv を1回も呼ばない＝今の本番と同じ）。
 * 壊れた値・知らない値は「未選択」（`null`）として扱う（`resolveCsvFormat` が端末の小数点で既定を決める）。読み書きに失敗しても書き出しは壊さない。
 */
import { Storage } from 'expo-sqlite/kv-store';

import type { CsvFormat } from './csv-export-core';

export const CSV_FORMAT_STORAGE_KEY = 'csv_format_v1';

/** 保存された値を、使える形式か未選択（`null`）にする（壊れた値・知らない値・文字列以外は未選択） */
export function parseSavedCsvFormat(raw: unknown): CsvFormat | null {
  return raw === 'comma' || raw === 'semicolon' ? raw : null;
}

/** 選びを読む。`enabled` が偽なら kv に触れず `null`。読めない時も `null` */
export async function loadCsvFormat(enabled: boolean): Promise<CsvFormat | null> {
  if (enabled !== true) return null;
  try {
    return parseSavedCsvFormat(await Storage.getItemAsync(CSV_FORMAT_STORAGE_KEY));
  } catch {
    return null;
  }
}

/** 選びを保存する。`enabled` が偽・形式が不正なら kv に触れない。保存できなくても、この起動中の画面の state には反映済み */
export async function saveCsvFormat(enabled: boolean, format: CsvFormat): Promise<void> {
  if (enabled !== true || parseSavedCsvFormat(format) == null) return;
  try {
    await Storage.setItemAsync(CSV_FORMAT_STORAGE_KEY, format);
  } catch {
    // 保存できなくても書き出しは続けられる
  }
}
