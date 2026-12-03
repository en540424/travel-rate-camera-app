// iOS / Android 用: expo-sqlite の SQLiteProvider でラップ
import Constants from 'expo-constants';
import { requireOptionalNativeModule } from 'expo';
import { SQLiteProvider, type SQLiteDatabase } from 'expo-sqlite';
import type { ReactNode } from 'react';

import { migrateDatabase } from '@/db/schema';
import { isV8Allowed, isV8VariantMismatch, readEmbeddedAppVariant } from '@/db/v8-guard-core';

// HX-1-GUARD: merge の時に外す。v8（戻せない）へ進めるのは、開発専用アプリ（`extra.appVariant === 'dev-isolated'`）で、
// かつ Build に埋め込まれた値も 'dev-isolated' の時だけ（鍵が2つ）。読めない・形が違う・例外の時は閉じる（版 7 のまま）。設計書 §8-3。
// - SERVER_VARIANT：開発用クライアントでは開発サーバーが返す manifest の値（つなぐ先で変わる）
// - EMBEDDED_VARIANT：Build の時にアプリへ埋め込まれた app.config の値（`ExponentConstants.manifest`。開発サーバーの値で上書きされない）
function loadEmbeddedVariant(): unknown {
  try {
    return readEmbeddedAppVariant(requireOptionalNativeModule('ExponentConstants'));
  } catch {
    return undefined;
  }
}
const SERVER_VARIANT: unknown = Constants.expoConfig?.extra?.appVariant;
const EMBEDDED_VARIANT: unknown = loadEmbeddedVariant();
const ALLOW_V8: boolean = isV8Allowed(SERVER_VARIANT, EMBEDDED_VARIANT);
if (__DEV__ && isV8VariantMismatch(SERVER_VARIANT, EMBEDDED_VARIANT)) {
  // 開発の時だけ・1回（モジュールの読み込み時）。正式の Bundle ID のアプリを、開発専用の開発サーバーにつないでいる可能性
  console.warn(
    `[HX-1 guard] 開発サーバーの appVariant（${String(SERVER_VARIANT)}）と、アプリに埋め込まれた appVariant（${String(EMBEDDED_VARIANT)}）が違う。SQLite v8 の移行は走らせない（版 7 のまま）。つなぐ先を確かめること。`,
  );
}
const onInit = (db: SQLiteDatabase) => migrateDatabase(db, { allowV8: ALLOW_V8 });

export function DbProvider({ children }: { children: ReactNode }) {
  return (
    <SQLiteProvider databaseName="travelrate.db" onInit={onInit}>
      {children}
    </SQLiteProvider>
  );
}
