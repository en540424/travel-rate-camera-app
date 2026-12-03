/**
 * CSV の形式（`comma`・`semicolon`）の選びを端末へ保存する（GX-18 G7・設計書 §4-8）。
 *
 * `smart-camera-preferences.ts` と同じく `expo-sqlite/kv-store` を使う（アプリ本体のDB `travelrate.db`・`schema.ts`・migration には一切触れない）。
 * **公開フラグ（`enabled`）が偽の間は、読まない・書かない**（kv を1回も呼ばない＝今の本番と同じ）。
 * 壊れた値・知らない値は「未選択」（`null`）として扱う（`resolveCsvFormat` が端末の小数点で既定を決める）。読み書きに失敗しても書き出しは壊さない。
 */
import { Storage } from 'expo-sqlite/kv-store';

import { type CsvFormat, resolveCsvFormat } from './csv-export-core';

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

/**
 * 画面が持つ「CSV の形式の選び」（読み込み中・選んだ値・既定の決め方をまとめた物。画面は1つ作って使い回す）。
 *
 * - `enabled`（公開フラグ）が偽：`load()` は kv を読まず・`choose()` は何も保存せず、`current()`・`formatForExport()` は常に `comma`（今のバイト。待たない）
 * - 真：`load()` が kv の選びを非同期で読む。**書き出しの時（`formatForExport()`）に、読みが終わっていなければ読みの終わりを待ってから**形式を決める
 *   （読み終わる前に書き出しを押して、選んでいたのに既定の形式で書き出される窓を作らない）。
 *   読み込みの途中で利用者が選んだら、その選びを優先する（遅れて届いた保存済みの値で上書きしない）
 */
export type CsvFormatChoice = {
  load: () => Promise<void>;
  choose: (format: CsvFormat) => void;
  /** 今の形式（選び・保存済みの値・端末の小数点から決めた物。同期） */
  current: () => CsvFormat;
  /** 書き出しに使う形式。読み込み中なら読みの終わりを待つ（フラグが偽の時は待たず `comma`） */
  formatForExport: () => Promise<CsvFormat>;
};

export function createCsvFormatChoice(enabled: boolean, decimalSeparator: '.' | ',' | null): CsvFormatChoice {
  let saved: CsvFormat | null = null;
  let chosen = false;
  let pending: Promise<void> | null = null;
  const current = (): CsvFormat => resolveCsvFormat({ enabled, saved, decimalSeparator });
  return {
    load() {
      if (enabled !== true) return Promise.resolve();
      pending = loadCsvFormat(true).then((value) => {
        if (!chosen) saved = value;
      });
      return pending;
    },
    choose(format) {
      if (enabled !== true) return;
      chosen = true;
      saved = format;
      void saveCsvFormat(true, format);
    },
    current,
    async formatForExport() {
      if (enabled === true && pending) await pending;
      return current();
    },
  };
}
