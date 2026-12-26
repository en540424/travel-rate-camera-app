/**
 * 旅行ごとの「現地の言語」の選択を端末へ保存する（GX-09 U8）。`smart-camera-preferences.ts`・`tts-voice-preferences.ts` と同じ
 * `expo-sqlite/kv-store`（アプリ本体の `travelrate.db`・`schema.ts`・migration には一切触れない）。キーは `translation_local_language_v1`、
 * 値は「旅行の id → 言語コード」の JSON。**言語のコードだけ**を保存する（翻訳の内容・原文は保存しない）。
 * 読み書きの判断・壊れた入れ物の読み方・失敗の握り方は `trip-local-language-core.ts`（node の試験で実行できる）。ここは kv を結ぶだけ。
 * 消す時（H-X32・Human 決定 2026-12-05）：旅行のアーカイブでは残す（元に戻せるため）。「この旅行の履歴をすべて削除」（記録だけを消す）・
 * 「Pro+のデータを削除」も旅行を残すので、選択を残す。**旅行の完全な削除**は `remove(tripId)` で該当の行だけを消す（HD-05。中身が壊れている時は、良い写しが在れば書き戻し、無ければキーごと消す）。
 * アプリの全データの削除は、置き場のキーごと消す（HD-06 の門。ここには足さない）。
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
