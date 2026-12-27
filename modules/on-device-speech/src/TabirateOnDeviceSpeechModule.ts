import { NativeModule, requireOptionalNativeModule } from 'expo';

import type { NativeSpeechEvents } from './TabirateOnDeviceSpeech.types';

declare class TabirateOnDeviceSpeechNativeModule extends NativeModule<NativeSpeechEvents> {
  canRecognizeOnDevice: (locale: string) => Promise<boolean>;
  start: (session: number, locale: string) => void;
  stop: (session: number) => void;
  abort: (session: number) => void;
  releaseAudioSession: () => void;
}

// native の無い Build では null（読み込みの時に投げない）。投げると、Metro（`guardedLoadModule`）は `import()` の失敗にせず致命的なエラーとして報告する
export default requireOptionalNativeModule<TabirateOnDeviceSpeechNativeModule>('TabirateOnDeviceSpeech');
