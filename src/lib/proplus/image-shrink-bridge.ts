/**
 * 画像を小さくする部品（`expo-image-manipulator`）を探す所（`document-picker-bridge.ts` と同じ考え）。動く条件：iOS・Android で、native の module が在る事。
 * 欠ければ null（写真はそのまま保存する）。前の開発用アプリ・Web では読み込まないので、本体は条件が揃った後にだけ `require` する。
 */
import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';

import { imageCopyPath } from './attachments-file-core';
import type { ImageShrinkPort } from './attachments-shrink-core';

/** `expo-image-manipulator` の module の名前（iOS・Android の `Name(...)`） */
const NATIVE_MODULE = 'ExpoImageManipulator';

let cached: ImageShrinkPort | null | undefined;

/** 画像を小さくする道具（使えない環境では null）。1回だけ調べる */
export function imageShrinkBridge(): ImageShrinkPort | null {
  if (cached !== undefined) return cached;
  cached = null;
  try {
    if (Platform.OS !== 'ios' && Platform.OS !== 'android') return cached;
    if (!requireOptionalNativeModule(NATIVE_MODULE)) return cached;
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- 条件が揃った時だけ読み込む
    const { ImageManipulator, SaveFormat } = require('expo-image-manipulator') as typeof import('expo-image-manipulator');
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- 同上
    const fs = require('expo-file-system/legacy') as typeof import('expo-file-system/legacy');
    cached = {
      open(uri) {
        const context = ImageManipulator.manipulate(uri);
        return {
          async render(size) {
            if (size) context.resize(size);
            const image = await context.renderAsync();
            return {
              width: image.width,
              height: image.height,
              save: async (format, compress) => (await image.saveAsync({ format: format === 'png' ? SaveFormat.PNG : SaveFormat.JPEG, compress })).uri,
              release: () => image.release(),
            };
          },
          release: () => context.release(),
        };
      },
      async size(uri) {
        const info = await fs.getInfoAsync(uri);
        return info.exists && typeof info.size === 'number' ? info.size : null;
      },
      async discard(uri) {
        const copy = imageCopyPath(fs.cacheDirectory, uri);
        if (copy === null) return;
        try {
          await fs.deleteAsync(copy, { idempotent: true });
        } catch {
          // 残った物は、起動の片付けと全データの削除が消す
        }
      },
    };
  } catch {
    cached = null;
  }
  return cached;
}
