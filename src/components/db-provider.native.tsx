// iOS / Android 用: expo-sqlite の SQLiteProvider でラップ
import Constants from 'expo-constants';
import { requireOptionalNativeModule } from 'expo';
import { SQLiteProvider, type SQLiteDatabase } from 'expo-sqlite';
import { Platform } from 'react-native';
import type { ReactNode } from 'react';

import { assignTripColorsOnStartup } from '@/db/queries/trip-color';
import { migrateDatabase } from '@/db/schema';
import { isV8Allowed, isV8VariantMismatch, readEmbeddedBundleId } from '@/db/v8-guard-core';

// HX-1-GUARD: merge の時に外す。v8（戻せない）へ進めるのは、鍵が2つとも合う時だけ（設計書 §8-3）。読めない・形が違う・例外の時は閉じる（版 7 のまま）。
// - SERVER_VARIANT（鍵①）：開発用クライアントでは開発サーバーが返す manifest の `extra.appVariant`（つなぐ先で変わる）。'dev-isolated' が要る
// - EMBEDDED_BUNDLE_ID（鍵②）：Build の時にアプリへ埋め込まれた app.config の `ios.bundleIdentifier`（`ExponentConstants.manifest`。開発サーバーの値で上書きされない）。
//   開発専用アプリの Bundle ID（com.estep.travelratecamera.dev）が要る
function loadEmbeddedBundleId(): string | null {
  try {
    return readEmbeddedBundleId(requireOptionalNativeModule('ExponentConstants'), Platform.OS);
  } catch {
    return null;
  }
}
const SERVER_VARIANT: unknown = Constants.expoConfig?.extra?.appVariant;
const EMBEDDED_BUNDLE_ID: string | null = loadEmbeddedBundleId();
const ALLOW_V8: boolean = isV8Allowed(SERVER_VARIANT, EMBEDDED_BUNDLE_ID);
if (__DEV__ && isV8VariantMismatch(SERVER_VARIANT, EMBEDDED_BUNDLE_ID)) {
  // 開発の時だけ・1回（モジュールの読み込み時）。正式の Bundle ID のアプリを開発専用の開発サーバーにつないでいる、またはその逆の可能性
  console.warn(
    `[HX-1 guard] 開発サーバーの appVariant（${String(SERVER_VARIANT)}）と、アプリに埋め込まれた Bundle ID（${String(EMBEDDED_BUNDLE_ID)}）の組が、開発専用アプリのものではない。SQLite v8 の移行は走らせない（版 7 のまま）。つなぐ先を確かめること。`,
  );
}
const onInit = async (db: SQLiteDatabase) => {
  await migrateDatabase(db, { allowV8: ALLOW_V8 });
  await assignTripColorsOnStartup(db); // 色の無い旅行への割り当て。移行の中では行を書き換えない（INV-04）ので後で。投げない
  if (__DEV__) {
    // 開発の時だけ・1回。Human が実機で版 8 になったかを Metro のログで見られるように（画面は変えない）
    try {
      const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
      console.info(`[HX-1 guard] DB の版 = ${String(row?.user_version)}・守り = ${ALLOW_V8 ? '開' : '閉'}`);
    } catch {
      console.info(`[HX-1 guard] DB の版 = 読めない・守り = ${ALLOW_V8 ? '開' : '閉'}`);
    }
  }
};

export function DbProvider({ children }: { children: ReactNode }) {
  return (
    <SQLiteProvider databaseName="travelrate.db" onInit={onInit}>
      {children}
    </SQLiteProvider>
  );
}
