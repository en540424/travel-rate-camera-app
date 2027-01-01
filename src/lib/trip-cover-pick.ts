/** 旅行の表紙の写真を 1 枚選ぶ（iPhone の標準の画面。編集しない・許可は聞かない）。判断は `trip-cover-core.ts` */
import { launchImageLibraryAsync, type ImagePickerOptions } from 'expo-image-picker';

import { removePickedImageCopy } from '@/lib/proplus/attachment-share';
import { shrinkImage } from '@/lib/proplus/attachments-shrink-core';
import { imageShrinkBridge } from '@/lib/proplus/image-shrink-bridge';
import { pickCoverPhoto, planCoverShrink, type CoverPickOutcome } from '@/lib/trip-cover-core';
import { coverSourceSize } from '@/lib/trip-cover-files';

const OPTIONS: ImagePickerOptions = { mediaTypes: ['images'], allowsMultipleSelection: false, allowsEditing: false, quality: 1 };

export function pickTripCoverPhoto(): Promise<CoverPickOutcome> {
  const bridge = imageShrinkBridge();
  return pickCoverPhoto({
    pick: () => launchImageLibraryAsync(OPTIONS),
    shrink: async (source) => (bridge === null ? null : shrinkImage(bridge, source, planCoverShrink)),
    size: coverSourceSize,
    dropCopy: removePickedImageCopy,
  });
}
