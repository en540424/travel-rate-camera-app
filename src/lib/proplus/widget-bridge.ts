/**
 * ウィジェット・Watch との橋渡しを探す所（単位 AW-04）。本体は `widget-bridge-runtime.ts`。
 *
 * ■ 動く条件：iOS・native の module が在る・共有の場所（App Group）が在る。1つでも欠ければ `appleCompanion()` は null（読まない・書かない・購読しない）
 * ■ 起動の時に読む JS を増やさないため、本体は iOS で module が在ると分かった後にだけ `require` する
 */
import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';

import { APPLE_COMPANION_NATIVE } from '@/config/apple-companion';

import type { AppleCompanion, AppleCompanionNative } from './widget-bridge-runtime';

export type { AppleCompanion, AppleCompanionNative, CompanionDrainDeps, CompanionFacts } from './widget-bridge-runtime';

let cached: AppleCompanion | null | undefined;

/** 橋渡し（動かない環境では null）。1回だけ調べる */
export function appleCompanion(): AppleCompanion | null {
  if (cached !== undefined) return cached;
  cached = null;
  try {
    if (Platform.OS !== 'ios') return cached;
    const native = requireOptionalNativeModule<AppleCompanionNative>(APPLE_COMPANION_NATIVE.moduleName);
    if (!native) return cached;
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- 条件が揃った時だけ読み込む
    const runtime = require('./widget-bridge-runtime') as typeof import('./widget-bridge-runtime');
    cached = runtime.createAppleCompanion(native);
  } catch {
    cached = null;
  }
  return cached;
}
