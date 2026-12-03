/**
 * 旅行ごとの「現地の言語」の選択を端末へ保存する（GX-09 U8）。`smart-camera-preferences.ts`・`tts-voice-preferences.ts` と同じ
 * `expo-sqlite/kv-store`（アプリ本体の `travelrate.db`・`schema.ts`・migration には一切触れない）。キーは `translation_local_language_v1`、
 * 値は「旅行の id → 言語コード」の JSON。**言語のコードだけ**を保存する（翻訳の内容・原文は保存しない）。
 * 読み書きの判断・壊れた入れ物の読み方・失敗の握り方は `trip-local-language-core.ts`（node の試験で実行できる）。ここは kv を結ぶだけ。
 * Web は置き場を作らない（`.web.ts` は何もしない。翻訳は iOS だけ）。
 */
import { Storage } from 'expo-sqlite/kv-store';

import { createTripLocalLanguageStore, LOCAL_LANGUAGE_STORAGE_KEY, type LocalLanguageKv } from '@/lib/trip-local-language-core';

const kv: LocalLanguageKv = {
  get: () => Storage.getItemAsync(LOCAL_LANGUAGE_STORAGE_KEY),
  set: (value) => Storage.setItemAsync(LOCAL_LANGUAGE_STORAGE_KEY, value),
  remove: async () => {
    await Storage.removeItemAsync(LOCAL_LANGUAGE_STORAGE_KEY);
  },
};

/** アプリの中で1つ（複数の画面が同じ選択を見る） */
export const tripLocalLanguageStore = createTripLocalLanguageStore(kv);
